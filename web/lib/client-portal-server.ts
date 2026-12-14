/**
 * YALNIZCA SUNUCU TARAFI — Danışan Portalı güvenli kiracı/danışan çözümleyici
 * ve PII-izole yanıt projeksiyon yardımcıları.
 *
 * `anon` RLS kuralları kesinlikle gevşetilmez; bu modül yalnızca sunucu tarafında
 * geçerli `SUPABASE_SERVICE_ROLE_KEY` kullanarak doğrulanmış klinik koduna ait
 * dar kapsamlı verileri okur/yazar.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ClientPortalClinic,
  ClientPortalClientSummary,
  ClientPortalMeal,
  ClientPortalProfile,
  MealType,
  PartialEstimatedMicronutrients,
} from "@/lib/types";
import {
  DEFAULT_DAILY_WATER_GOAL_ML,
  normalizeStringArray,
} from "@/lib/personalization";
import { createServiceSupabaseClient } from "@/lib/gemini-meal-analyzer";

const CLINIC_CODE_PATTERN = /^[A-Za-z0-9_-]{2,48}$/;

export const PORTAL_MEAL_SELECT =
  "id, client_id, meal_type, meal_context, review_status, total_calories, clinician_kcal, clinician_macros, protein, carbs, fat, ai_kcal_min, ai_kcal_max, ai_confidence_score, ai_uncertainty_reason, estimated_micronutrients, clinician_note, verified_at, ai_analysis_raw, created_at";

type UnknownRow = Record<string, unknown>;

function asTrimmedString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function normalizePortalMealType(raw: unknown): MealType {
  const val = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (val === "sabah" || val === "öğle" || val === "akşam" || val === "ara") {
    return val;
  }
  if (val === "ogle") return "öğle";
  if (val === "aksam") return "akşam";
  return "öğle";
}

function escapeIlikeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * Yalnızca izinli (PII'sız) öğün alanlarını danışan portalı formatına yansıtır.
 * Fotoğraf URL'leri veya iç sistem alanları dışarı aktarılmaz.
 */
export function projectPortalMeal(raw: UnknownRow): ClientPortalMeal {
  const rawAnalysis =
    raw.ai_analysis_raw &&
    typeof raw.ai_analysis_raw === "object" &&
    !Array.isArray(raw.ai_analysis_raw)
      ? (raw.ai_analysis_raw as UnknownRow)
      : null;

  const dishName =
    asTrimmedString(rawAnalysis?.dish_name) ?? "Kayıtlı Öğün";
  const portionLabel =
    asTrimmedString(rawAnalysis?.portion_label) ??
    asTrimmedString(rawAnalysis?.portion_estimate) ??
    null;
  const clinicalNotes =
    asTrimmedString(rawAnalysis?.clinical_notes) ??
    asTrimmedString(rawAnalysis?.notes) ??
    null;
  const preliminaryComment =
    asTrimmedString(rawAnalysis?.preliminary_comment) ?? clinicalNotes;
  const allergyAlert = asTrimmedString(rawAnalysis?.allergy_alert);
  const clinicianNote =
    asTrimmedString(raw.clinician_note) ??
    asTrimmedString(rawAnalysis?.clinician_note) ??
    null;

  const aiInitialKcal = asNullableNumber(rawAnalysis?.ai_initial_kcal);
  const fewShotUsed = asNullableNumber(rawAnalysis?.few_shot_examples_used);

  const rawClinicianMacros =
    raw.clinician_macros &&
    typeof raw.clinician_macros === "object" &&
    !Array.isArray(raw.clinician_macros)
      ? (raw.clinician_macros as UnknownRow)
      : null;

  const protein = Math.round(
    asNullableNumber(rawClinicianMacros?.protein) ??
      asNullableNumber(raw.protein) ??
      0
  );
  const carbs = Math.round(
    asNullableNumber(rawClinicianMacros?.carbs) ??
      asNullableNumber(raw.carbs) ??
      0
  );
  const fat = Math.round(
    asNullableNumber(rawClinicianMacros?.fat) ?? asNullableNumber(raw.fat) ?? 0
  );
  const confidenceScore = asNullableNumber(raw.ai_confidence_score);
  const uncertaintyReason = asTrimmedString(raw.ai_uncertainty_reason);

  const estimatedMicronutrients =
    raw.estimated_micronutrients &&
    typeof raw.estimated_micronutrients === "object" &&
    !Array.isArray(raw.estimated_micronutrients)
      ? (raw.estimated_micronutrients as PartialEstimatedMicronutrients)
      : null;

  return {
    id: String(raw.id ?? ""),
    client_id: String(raw.client_id ?? ""),
    image_url: null,
    meal_type: normalizePortalMealType(raw.meal_type),
    meal_context: asTrimmedString(raw.meal_context),
    review_status: asTrimmedString(raw.review_status) ?? "pending_review",
    total_calories: asNullableNumber(raw.total_calories),
    clinician_kcal: asNullableNumber(raw.clinician_kcal),
    ai_kcal_min: asNullableNumber(raw.ai_kcal_min),
    ai_kcal_max: asNullableNumber(raw.ai_kcal_max),
    ai_confidence_score: confidenceScore,
    confidence_score: confidenceScore,
    ai_uncertainty_reason: uncertaintyReason,
    uncertainty_reason: uncertaintyReason,
    protein,
    carbs,
    fat,
    macros: {
      protein,
      carbs,
      fat,
    },
    estimated_micronutrients: estimatedMicronutrients,
    clinician_note: clinicianNote,
    calibrated_at:
      asTrimmedString(raw.verified_at) ?? asTrimmedString(raw.calibrated_at),
    created_at:
      asTrimmedString(raw.created_at) ?? new Date().toISOString(),
    dish_name: dishName,
    portion_label: portionLabel,
    clinical_notes: clinicalNotes,
    preliminary_comment: preliminaryComment,
    allergy_alert: allergyAlert,
    ai_analysis_raw: {
      dish_name: dishName,
      portion_label: portionLabel ?? undefined,
      clinical_notes: clinicalNotes ?? undefined,
      preliminary_comment: preliminaryComment ?? undefined,
      allergy_alert: allergyAlert ?? null,
      clinician_note: clinicianNote ?? undefined,
      ai_initial_kcal: aiInitialKcal ?? undefined,
      few_shot_examples_used: fewShotUsed ?? undefined,
    },
  };
}

export type ResolvePortalContextResult =
  | {
      ok: true;
      supabase: SupabaseClient;
      clinic: ClientPortalClinic;
      client: ClientPortalProfile;
      clients: ClientPortalClientSummary[];
    }
  | {
      ok: false;
      status: number;
      error: string;
    };

export type ResolvePortalContextOptions = {
  clientId?: string | null;
  /** True olduğunda açıkça gönderilen `clientId` kliniğe ait değilse hata döner. */
  strictClientId?: boolean;
};

/**
 * Klinik davet kodunu doğrular (`trim` + büyük/küçük harf duyarsız) ve
 * yalnızca o kliniğin white-label marka bilgilerini, aktif danışan profilini
 * (`clientId` verilmişse ve kliniğe aitse onu, yoksa ilk danışanı) ve PII'sız
 * danışan özet listesini (`[{ id, full_name }]`) döndürür.
 */
export async function resolvePortalContextByCode(
  rawCode?: string | null,
  options?: ResolvePortalContextOptions
): Promise<ResolvePortalContextResult> {
  const trimmedCode = typeof rawCode === "string" ? rawCode.trim() : "";

  if (!trimmedCode) {
    return {
      ok: false,
      status: 400,
      error: "Klinik davet kodu gereklidir (ör. BIRICIK-VIP).",
    };
  }

  if (!CLINIC_CODE_PATTERN.test(trimmedCode)) {
    return {
      ok: false,
      status: 404,
      error:
        "Geçersiz klinik davet kodu. Lütfen kliniğinizden aldığınız kodu kontrol edin.",
    };
  }

  const supabase = createServiceSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      error:
        "Danışan portalı sunucu yapılandırması eksik: Geçerli SUPABASE_SERVICE_ROLE_KEY tanımlı değil.",
    };
  }

  const escapedCode = escapeIlikeLiteral(trimmedCode);
  const { data: clinicRows, error: clinicError } = await supabase
    .from("clinics")
    .select("id, name, access_code, logo_url, primary_color, secondary_color")
    .ilike("access_code", escapedCode)
    .limit(5);

  if (clinicError) {
    return {
      ok: false,
      status: 500,
      error: "Klinik davet kodu doğrulanırken sunucu hatası oluştu.",
    };
  }

  const normalizedUpper = trimmedCode.toUpperCase();
  const matchedClinic = (clinicRows ?? []).find(
    (row) =>
      typeof row.access_code === "string" &&
      row.access_code.trim().toUpperCase() === normalizedUpper
  );

  if (!matchedClinic) {
    return {
      ok: false,
      status: 404,
      error: `"${trimmedCode}" davet koduna ait klinik bulunamadı. Lütfen kodu kontrol edip tekrar deneyin.`,
    };
  }

  const clinic: ClientPortalClinic = {
    id: String(matchedClinic.id),
    name: String(matchedClinic.name),
    access_code: String(matchedClinic.access_code),
    logo_url: asTrimmedString(matchedClinic.logo_url),
    primary_color: asTrimmedString(matchedClinic.primary_color) ?? "#0F5132",
    secondary_color:
      asTrimmedString(matchedClinic.secondary_color) ?? "#144D36",
  };

  // E-posta ve özel PII alanları sorguya dahil edilmez
  const { data: clientRows, error: clientError } = await supabase
    .from("clients")
    .select(
      "id, full_name, target_calories, target_protein, target_carbs, target_fat, weight_kg, height_cm, age, biological_sex, activity_level, primary_goal, allergies, dietary_tags, weekly_focus_note, target_weight_kg, daily_water_goal_ml"
    )
    .eq("clinic_id", clinic.id)
    .order("full_name", { ascending: true });

  if (clientError) {
    return {
      ok: false,
      status: 500,
      error: "Danışan profili yüklenirken sunucu hatası oluştu.",
    };
  }

  const list = Array.isArray(clientRows) ? clientRows : [];
  if (list.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "Bu klinik için aktif danışan profili bulunamadı.",
    };
  }

  const requestedClientId =
    typeof options?.clientId === "string" ? options.clientId.trim() : "";

  let activeClientRow = list[0];
  if (requestedClientId) {
    const matchedClient = list.find((c) => String(c.id) === requestedClientId);
    if (matchedClient) {
      activeClientRow = matchedClient;
    } else if (options?.strictClientId) {
      return {
        ok: false,
        status: 403,
        error: "Seçilen danışan bu kliniğe ait değil veya bulunamadı.",
      };
    }
  }

  const clients: ClientPortalClientSummary[] = list.map((c) => ({
    id: String(c.id),
    full_name: String(c.full_name ?? "Danışan"),
  }));

  const client: ClientPortalProfile = {
    id: String(activeClientRow.id),
    full_name: String(activeClientRow.full_name ?? "Danışan"),
    target_calories: asNullableNumber(activeClientRow.target_calories),
    target_protein: asNullableNumber(activeClientRow.target_protein),
    target_carbs: asNullableNumber(activeClientRow.target_carbs),
    target_fat: asNullableNumber(activeClientRow.target_fat),
    weight_kg: asNullableNumber(activeClientRow.weight_kg),
    height_cm: asNullableNumber(activeClientRow.height_cm),
    age: asNullableNumber(activeClientRow.age),
    biological_sex: asTrimmedString(activeClientRow.biological_sex),
    activity_level: asTrimmedString(activeClientRow.activity_level),
    primary_goal: asTrimmedString(activeClientRow.primary_goal),
    allergies: normalizeStringArray(activeClientRow.allergies),
    dietary_tags: normalizeStringArray(activeClientRow.dietary_tags),
    weekly_focus_note: asTrimmedString(activeClientRow.weekly_focus_note),
    target_weight_kg: asNullableNumber(activeClientRow.target_weight_kg),
    daily_water_goal_ml:
      asNullableNumber(activeClientRow.daily_water_goal_ml) ??
      DEFAULT_DAILY_WATER_GOAL_ML,
  };

  return {
    ok: true,
    supabase,
    clinic,
    client,
    clients,
  };
}
