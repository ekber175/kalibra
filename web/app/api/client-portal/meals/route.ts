import { NextRequest, NextResponse } from "next/server";
import {
  normalizeMealType,
  validateMealContext,
} from "@/lib/gemini-meal-analyzer";
import {
  PORTAL_MEAL_SELECT,
  projectPortalMeal,
  resolvePortalContextByCode,
} from "@/lib/client-portal-server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";

type ManualMealCreateBody = {
  clinicCode?: string;
  clientId?: string;
  dishName?: string;
  portionLabel?: string;
  mealType?: string;
  mealContext?: string;
  calories?: number | string;
  protein?: number | string | null;
  carbs?: number | string | null;
  fat?: number | string | null;
};

type DeleteMealBody = {
  clinicCode?: string;
  clientId?: string;
  mealId?: string;
};

function parseNonNegativeInt(
  value: number | string | null | undefined,
  fallback = 0
): number | null {
  if (value === null || value === undefined || value === "") return fallback;
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num);
}

/**
 * POST /api/client-portal/meals
 *
 * Danışan portalından manuel öğün kaydı ekler (`review_status = 'pending_review'`).
 * Yalnızca sunucu tarafında `clinicCode` + `clientId` kiracı sahipliğini doğrular.
 */
export async function POST(request: NextRequest) {
  let body: ManualMealCreateBody;
  try {
    body = (await request.json()) as ManualMealCreateBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const dishName =
    typeof body.dishName === "string" ? body.dishName.trim() : "";
  if (dishName.length < 2 || dishName.length > 160) {
    return NextResponse.json(
      { error: "Yemek adı en az 2, en fazla 160 karakter olmalıdır." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const calories = parseNonNegativeInt(body.calories, -1);
  if (calories === null || calories < 0 || calories > 10000) {
    return NextResponse.json(
      { error: "Tahmini kalori 0–10000 kcal arasında geçerli bir sayı olmalıdır." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const protein = parseNonNegativeInt(body.protein, 0);
  const carbs = parseNonNegativeInt(body.carbs, 0);
  const fat = parseNonNegativeInt(body.fat, 0);

  if (
    protein === null ||
    protein > 1000 ||
    carbs === null ||
    carbs > 1500 ||
    fat === null ||
    fat > 500
  ) {
    return NextResponse.json(
      { error: "Protein, karbonhidrat ve yağ değerleri geçerli pozitif sayılar olmalıdır." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const context = await resolvePortalContextByCode(body.clinicCode, {
    clientId: body.clientId,
    strictClientId: Boolean(body.clientId),
  });

  if (!context.ok) {
    return NextResponse.json(
      { error: context.error },
      { status: context.status, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, client } = context;
  const mealType = normalizeMealType(body.mealType);
  const portionLabel =
    typeof body.portionLabel === "string" && body.portionLabel.trim()
      ? body.portionLabel.trim().slice(0, 120)
      : "1 porsiyon (manuel kayıt)";

  const manualNote =
    "Danışan tarafından manuel olarak kaydedildi; diyetisyen onayı ile kesinleşecektir.";

  const mealContextCheck = validateMealContext(body.mealContext);
  if (!mealContextCheck.valid) {
    return NextResponse.json(
      { error: "Geçersiz öğün bağlamı (mealContext) değeri." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  const mealContext = mealContextCheck.value;

  const insertPayload = {
    client_id: client.id,
    meal_type: mealType,
    meal_context: mealContext,
    total_calories: calories,
    protein,
    carbs,
    fat,
    review_status: "pending_review",
    ai_analysis_raw: {
      dish_name: dishName,
      portion_label: portionLabel,
      portion_estimate: portionLabel,
      notes: manualNote,
      clinical_notes: manualNote,
      ai_initial_kcal: calories,
    },
  };

  const { data: insertedRow, error: insertError } = await supabase
    .from("meals")
    .insert(insertPayload)
    .select(PORTAL_MEAL_SELECT)
    .single();

  if (insertError || !insertedRow) {
    return NextResponse.json(
      {
        error: "Manuel öğün kaydedilemedi. Lütfen tekrar deneyin.",
        ...(!IS_PROD && insertError?.message
          ? { details: insertError.message }
          : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const meal = projectPortalMeal(
    insertedRow as unknown as Record<string, unknown>
  );

  return NextResponse.json(
    { meal },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

/**
 * DELETE /api/client-portal/meals
 *
 * `mealId`, `clinicCode` (ve varsa `clientId`) doğrulaması yaparak yalnızca ilgili
 * kliniğin ilgili danışanına ait öğünü sunucu tarafında güvenli şekilde siler.
 */
export async function DELETE(request: NextRequest) {
  let body: DeleteMealBody = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as DeleteMealBody;
    }
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const mealId = (
    body.mealId ??
    request.nextUrl.searchParams.get("mealId") ??
    ""
  ).trim();
  const clinicCode =
    body.clinicCode ?? request.nextUrl.searchParams.get("clinicCode");
  const clientId =
    body.clientId ?? request.nextUrl.searchParams.get("clientId");

  if (!mealId) {
    return NextResponse.json(
      { error: "Silinecek öğün kimliği (mealId) zorunludur." },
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

  const { supabase, client } = context;

  const { data: deletedRows, error: deleteError } = await supabase
    .from("meals")
    .delete()
    .eq("id", mealId)
    .eq("client_id", client.id)
    .select("id");

  if (deleteError) {
    return NextResponse.json(
      {
        error: "Öğün silinirken bir hata oluştu.",
        ...(!IS_PROD && deleteError.message
          ? { details: deleteError.message }
          : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
    return NextResponse.json(
      { error: "Silinecek öğün bulunamadı veya bu danışana ait değil." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { deleted: true, mealId },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
