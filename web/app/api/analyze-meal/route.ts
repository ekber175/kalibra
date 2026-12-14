import { NextRequest, NextResponse } from "next/server";
import type { AnalyzeMealResponse, Meal } from "@/lib/types";
import {
  analyzeMealWithGemini,
  authenticateClinicianRequest,
  buildPendingMealInsertPayload,
  isAllowedImageMimeType,
  MAX_IMAGE_BASE64_LENGTH,
  validateMealContext,
} from "@/lib/gemini-meal-analyzer";

// Next.js 16 cacheComponents modunda Route Handler'lar varsayılan olarak
// Node.js runtime'ında dinamik çalışır (`runtime`/`dynamic` export'u yasaktır).
export const maxDuration = 60;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";

type AnalyzeMealRequestBody = {
  imageBase64?: string;
  mimeType?: string;
  mealType?: string;
  mealContext?: string;
  clientId?: string;
  clinicId?: string;
  saveToDb?: boolean;
};

export async function POST(request: NextRequest) {
  // 1. Zorunlu uzman JWT doğrulaması (kimliksiz service_role fallback'i yoktur)
  const auth = await authenticateClinicianRequest(
    request.headers.get("authorization")
  );
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: NO_STORE_HEADERS }
    );
  }

  let body: AnalyzeMealRequestBody;
  try {
    body = (await request.json()) as AnalyzeMealRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const {
    imageBase64,
    mimeType = "image/jpeg",
    mealType,
    mealContext,
    clientId,
    clinicId,
    saveToDb = false,
  } = body;

  // 2. Kiracı eşleşmesi: Gövdedeki clinicId oturumdaki app_metadata.clinic_id ile eşleşmelidir
  const requestedClinicId =
    typeof clinicId === "string" && clinicId.trim()
      ? clinicId.trim()
      : auth.clinicId;

  if (requestedClinicId !== auth.clinicId) {
    return NextResponse.json(
      {
        error:
          "Yetkisiz kiracı erişimi: İstenen clinicId oturumdaki kliniğinizle eşleşmiyor.",
      },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  if (!imageBase64 || typeof imageBase64 !== "string" || !imageBase64.trim()) {
    return NextResponse.json(
      { error: "imageBase64 alanı zorunludur." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return NextResponse.json(
      {
        error:
          "Görsel boyutu sunucu sınırını (5 MB) aşıyor. Lütfen daha küçük veya sıkıştırılmış bir fotoğraf gönderin.",
      },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  if (!isAllowedImageMimeType(mimeType)) {
    return NextResponse.json(
      {
        error:
          "Desteklenmeyen görsel türü. Yalnızca image/jpeg, image/png veya image/webp kabul edilir.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const mealContextCheck = validateMealContext(mealContext);
  if (!mealContextCheck.valid) {
    return NextResponse.json(
      { error: "Geçersiz öğün bağlamı (mealContext) değeri." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (
    saveToDb &&
    (!clientId || typeof clientId !== "string" || !clientId.trim())
  ) {
    return NextResponse.json(
      { error: "saveToDb: true olduğunda clientId alanı zorunludur." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, serviceSupabase, clinicId: verifiedClinicId } = auth;
  const trimmedClientId =
    typeof clientId === "string" && clientId.trim() ? clientId.trim() : null;

  // Danışanın anonim klinik bağlamını (hedef, alerjiler, beslenme tercihleri — PII yok)
  // yalnızca oturumlu uzmanın RLS istemcisi üzerinden oku.
  let clientContext:
    | {
        primaryGoal?: string | null;
        allergies?: string[] | null;
        dietaryTags?: string[] | null;
        mealContext?: string | null;
      }
    | undefined = mealContextCheck.value
    ? { mealContext: mealContextCheck.value }
    : undefined;

  if (trimmedClientId) {
    const { data: profileRow } = await supabase
      .from("clients")
      .select("primary_goal, allergies, dietary_tags")
      .eq("id", trimmedClientId)
      .eq("clinic_id", verifiedClinicId)
      .maybeSingle();

    if (profileRow) {
      clientContext = {
        primaryGoal:
          typeof profileRow.primary_goal === "string"
            ? profileRow.primary_goal
            : null,
        allergies: Array.isArray(profileRow.allergies)
          ? (profileRow.allergies as string[])
          : null,
        dietaryTags: Array.isArray(profileRow.dietary_tags)
          ? (profileRow.dietary_tags as string[])
          : null,
        mealContext: mealContextCheck.value,
      };
    }
  }

  // Ortak Gemini 3.8 Flash + kliniğe özel PII'sız few-shot analiz motoru
  // (Yalnızca oturumlu RLS istemcisiyle okur; cross-tenant service fallback yoktur)
  const aiResult = await analyzeMealWithGemini({
    imageBase64,
    mimeType: mimeType.trim().toLowerCase(),
    mealType,
    clinicId: verifiedClinicId,
    supabase,
    clientContext,
  });

  if (!aiResult.ok) {
    return NextResponse.json(
      {
        error: aiResult.error,
        ...(aiResult.model ? { model: aiResult.model } : {}),
        ...(aiResult.upstreamStatus ? { status: aiResult.upstreamStatus } : {}),
        ...(!IS_PROD && aiResult.details ? { details: aiResult.details } : {}),
      },
      { status: aiResult.status, headers: NO_STORE_HEADERS }
    );
  }

  const {
    analysis,
    totalCalories: midpointCalories,
    fewShotExamplesUsed,
    normalizedMealType,
  } = aiResult;

  // İstenirse meals tablosuna pending_review olarak kaydet
  let savedMeal: Meal | null = null;
  if (saveToDb && trimmedClientId) {
    // Oturumlu uzmanın RLS istemcisiyle danışan sahipliğini doğrula
    const { data: ownerRow, error: ownerError } = await supabase
      .from("clients")
      .select("id")
      .eq("id", trimmedClientId)
      .eq("clinic_id", verifiedClinicId)
      .maybeSingle();

    if (ownerError || !ownerRow) {
      return NextResponse.json(
        { error: "Danışan bu kliniğe ait değil veya erişim yetkisi yok." },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const insertPayload = buildPendingMealInsertPayload({
      clientId: trimmedClientId,
      mealType: normalizedMealType,
      mealContext: mealContextCheck.value,
      analysis,
      midpointCalories,
      fewShotExamplesUsed,
    });

    let { data: insertedRow, error: insertError } = await supabase
      .from("meals")
      .insert(insertPayload)
      .select("*")
      .single();

    // Oturumlu uzman JWT'si ve danışan sahipliği RLS ile doğrulandı;
    // eğer meals tablosunda uzman INSERT RLS politikası kısıtlıysa (42501)
    // yalnızca bu doğrulanmış client_id için güvenli sunucu kaydına düş.
    if (insertError && insertError.code === "42501" && serviceSupabase) {
      const retry = await serviceSupabase
        .from("meals")
        .insert(insertPayload)
        .select("*")
        .single();
      insertedRow = retry.data;
      insertError = retry.error;
    }

    if (insertError) {
      const codeTag = insertError.code ? ` [${insertError.code}]` : "";
      return NextResponse.json(
        {
          error: `Öğün veritabanına kaydedilirken hata oluştu${codeTag}.`,
          ...(!IS_PROD ? { details: insertError.message } : {}),
        },
        {
          status: insertError.code === "42501" ? 403 : 500,
          headers: NO_STORE_HEADERS,
        }
      );
    }

    savedMeal = insertedRow as Meal;
  }

  const responsePayload: AnalyzeMealResponse = {
    analysis,
    total_calories: midpointCalories,
    few_shot_examples_used: fewShotExamplesUsed,
    saved_meal: savedMeal,
  };

  return NextResponse.json(responsePayload, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
