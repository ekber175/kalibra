import { NextRequest, NextResponse } from "next/server";
import type { ClientPortalAnalyzeResponse } from "@/lib/types";
import {
  analyzeMealWithGemini,
  buildPendingMealInsertPayload,
  isAllowedImageMimeType,
  MAX_IMAGE_BASE64_LENGTH,
  validateMealContext,
} from "@/lib/gemini-meal-analyzer";
import {
  PORTAL_MEAL_SELECT,
  projectPortalMeal,
  resolvePortalContextByCode,
} from "@/lib/client-portal-server";

// Next.js 16 cacheComponents modunda Route Handler'lar varsayılan olarak
// Node.js runtime'ında dinamik çalışır.
export const maxDuration = 60;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";

type ClientPortalAnalyzeBody = {
  imageBase64?: string;
  mimeType?: string;
  mealType?: string;
  mealContext?: string;
  clinicCode?: string;
  clientId?: string;
};

/**
 * POST /api/client-portal/analyze-meal
 *
 * Danışan portalından gelen yemek fotoğrafını, `mealType` ve `clinicCode`
 * bilgisini doğrular; ortak Gemini 3.8 Flash + kliniğe özel anonim few-shot
 * analiz motorunu çalıştırır ve sonucu `meals` tablosuna
 * `review_status = 'pending_review'` olarak kaydeder.
 */
export async function POST(request: NextRequest) {
  let body: ClientPortalAnalyzeBody;
  try {
    body = (await request.json()) as ClientPortalAnalyzeBody;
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
    clinicCode,
    clientId,
  } = body;

  if (!imageBase64 || typeof imageBase64 !== "string" || !imageBase64.trim()) {
    return NextResponse.json(
      { error: "Yemek fotoğrafı verisi (imageBase64) zorunludur." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return NextResponse.json(
      {
        error:
          "Fotoğraf boyutu sunucu sınırını (5 MB) aşıyor. Lütfen daha küçük veya sıkıştırılmış bir fotoğraf seçin.",
      },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  if (!isAllowedImageMimeType(mimeType)) {
    return NextResponse.json(
      {
        error:
          "Desteklenmeyen fotoğraf formatı. Yalnızca JPEG, PNG veya WebP yüklenebilir.",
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

  const context = await resolvePortalContextByCode(clinicCode, {
    clientId,
    strictClientId: Boolean(clientId),
  });
  if (!context.ok) {
    return NextResponse.json(
      { error: context.error },
      { status: context.status, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, clinic, client } = context;

  // Ortak Gemini 3.8 Flash + kliniğe özel PII'sız few-shot + anonim hedef/alerji bağlamı
  const aiResult = await analyzeMealWithGemini({
    imageBase64,
    mimeType: mimeType.trim().toLowerCase(),
    mealType,
    clinicId: clinic.id,
    supabase,
    clientContext: {
      primaryGoal: client.primary_goal,
      allergies: client.allergies,
      dietaryTags: client.dietary_tags,
      mealContext: mealContextCheck.value,
    },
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
    totalCalories,
    fewShotExamplesUsed,
    normalizedMealType,
  } = aiResult;

  const insertPayload = buildPendingMealInsertPayload({
    clientId: client.id,
    mealType: normalizedMealType,
    mealContext: mealContextCheck.value,
    analysis,
    midpointCalories: totalCalories,
    fewShotExamplesUsed,
  });

  const { data: insertedRow, error: insertError } = await supabase
    .from("meals")
    .insert(insertPayload)
    .select(PORTAL_MEAL_SELECT)
    .single();

  if (insertError || !insertedRow) {
    return NextResponse.json(
      {
        error: "Öğün kaydı oluşturulamadı. Lütfen tekrar deneyin.",
        ...(!IS_PROD && insertError?.message
          ? { details: insertError.message }
          : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const portalMeal = projectPortalMeal(
    insertedRow as unknown as Record<string, unknown>
  );

  const responsePayload: ClientPortalAnalyzeResponse = {
    analysis,
    total_calories: totalCalories,
    few_shot_examples_used: fewShotExamplesUsed,
    meal: portalMeal,
  };

  return NextResponse.json(responsePayload, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
