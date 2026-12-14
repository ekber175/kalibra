import { supabase } from "@/lib/supabase";
import type {
  CalibrateMealInput,
  CalibrationLogRecord,
  ClinicCalibrationMetrics,
  Meal,
  ReviewStatus,
} from "@/lib/types";
import { getTodayIstanbulDateIso } from "@/lib/personalization";
import { projectCalibrationLogRows, scrubFreeTextPii } from "@/lib/pii";

type UnknownRecord = Record<string, unknown>;

const AI_KCAL_KEYS = [
  "ai_midpoint_kcal",
  "ai_kcal_mid",
  "ai_estimated_kcal",
  "ai_initial_kcal",
  "ai_calories",
  "ai_kcal",
  "original_calories",
] as const;

const CLINICIAN_KCAL_KEYS = [
  "clinician_ground_truth_kcal",
  "clinician_kcal",
  "calibrated_kcal",
  "expert_kcal",
  "dietitian_kcal",
  "final_calories",
  "approved_calories",
  "final_kcal",
] as const;

const DELTA_KCAL_KEYS = [
  "delta_kcal",
  "kcal_delta",
  "calorie_delta",
  "error_kcal",
] as const;

const DELTA_PCT_KEYS = [
  "error_delta_pct",
  "delta_pct",
  "delta_percent",
  "delta_percentage",
  "deviation_pct",
  "error_pct",
] as const;

const DISH_CATEGORY_KEYS = [
  "dish_category",
  "dish_name",
  "food_category",
  "dish_label",
  "meal_label",
] as const;

const PORTION_LABEL_KEYS = ["portion_label", "portion_estimate"] as const;

function readStringField(
  row: UnknownRecord,
  keys: readonly string[]
): string | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function readNumericField(
  row: UnknownRecord,
  keys: readonly string[]
): number | null {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
    if (typeof val === "string" && val.trim() !== "") {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function getAiMidpointKcal(meal: Meal): number | null {
  const min =
    typeof meal.ai_kcal_min === "number" && Number.isFinite(meal.ai_kcal_min)
      ? meal.ai_kcal_min
      : null;
  const max =
    typeof meal.ai_kcal_max === "number" && Number.isFinite(meal.ai_kcal_max)
      ? meal.ai_kcal_max
      : null;

  if (min !== null && max !== null) {
    return Math.round((min + max) / 2);
  }
  if (min !== null) return Math.round(min);
  if (max !== null) return Math.round(max);

  const rawInitial = meal.ai_analysis_raw?.ai_initial_kcal;
  if (typeof rawInitial === "number" && Number.isFinite(rawInitial)) {
    return Math.round(rawInitial);
  }

  if (
    typeof meal.total_calories === "number" &&
    Number.isFinite(meal.total_calories)
  ) {
    return Math.round(meal.total_calories);
  }

  return null;
}

export function getEffectiveMealKcal(meal: Meal): number {
  if (
    typeof meal.clinician_kcal === "number" &&
    Number.isFinite(meal.clinician_kcal)
  ) {
    return Math.round(meal.clinician_kcal);
  }
  if (
    typeof meal.total_calories === "number" &&
    Number.isFinite(meal.total_calories)
  ) {
    return Math.round(meal.total_calories);
  }
  return getAiMidpointKcal(meal) ?? 0;
}

/**
 * Uzman kalibrasyonu sonrası `clinician_macros` değerlerini önceliklendirir;
 * yoksa ham `protein / carbs / fat` (veya portal `macros`) alanına düşer.
 */
export function getEffectiveMealMacros(
  meal: Meal & {
    macros?: { protein?: number | null; carbs?: number | null; fat?: number | null } | null;
  }
): { protein: number; carbs: number; fat: number } {
  const cm = meal.clinician_macros;
  const pick = (a: unknown, b: unknown, c: unknown): number => {
    for (const val of [a, b, c]) {
      if (typeof val === "number" && Number.isFinite(val)) {
        return Math.round(val);
      }
      if (typeof val === "string" && val.trim() !== "") {
        const parsed = Number(val);
        if (Number.isFinite(parsed)) return Math.round(parsed);
      }
    }
    return 0;
  };
  return {
    protein: pick(cm?.protein, meal.macros?.protein, meal.protein),
    carbs: pick(cm?.carbs, meal.macros?.carbs, meal.carbs),
    fat: pick(cm?.fat, meal.macros?.fat, meal.fat),
  };
}

export function calculateDeltaPercent(
  aiInitial: number | null,
  calibratedKcal: number | null
): number | null {
  if (
    aiInitial === null ||
    calibratedKcal === null ||
    !Number.isFinite(aiInitial) ||
    !Number.isFinite(calibratedKcal) ||
    aiInitial <= 0
  ) {
    return null;
  }
  return Math.round(((calibratedKcal - aiInitial) / aiInitial) * 1000) / 10;
}

export function normalizeConfidencePercent(
  score?: number | null
): number | null {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  if (score <= 1 && score >= 0) {
    return Math.round(score * 100);
  }
  return Math.round(Math.min(100, Math.max(0, score)));
}

export function getConfidenceBadgeMeta(percent: number): {
  label: string;
  tier: "high" | "medium" | "low";
  badgeClass: string;
  dotClass: string;
} {
  if (percent >= 85) {
    return {
      label: `%${percent} Güven — Yüksek`,
      tier: "high",
      badgeClass:
        "border-emerald-200 bg-emerald-50 text-emerald-800",
      dotClass: "bg-emerald-500",
    };
  }
  if (percent >= 70) {
    return {
      label: `%${percent} Güven — Orta`,
      tier: "medium",
      badgeClass:
        "border-amber-200 bg-amber-50 text-amber-800",
      dotClass: "bg-amber-500",
    };
  }
  return {
    label: `%${percent} Güven — Düşük`,
    tier: "low",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-800",
    dotClass: "bg-rose-500",
  };
}

export function normalizeReviewStatus(status?: string | null): ReviewStatus {
  const normalized = (status ?? "").trim().toLowerCase();
  if (normalized === "verified") return "verified";
  if (normalized === "approved") return "approved";
  if (normalized === "calibrated") return "calibrated";
  return "pending_review";
}

export function getReviewStatusMeta(status?: string | null): {
  status: ReviewStatus;
  label: string;
  badgeClass: string;
} {
  const normalized = normalizeReviewStatus(status);
  if (normalized === "verified" || normalized === "approved") {
    return {
      status: normalized,
      label: "Onaylandı",
      badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    };
  }
  if (normalized === "calibrated") {
    return {
      status: "calibrated",
      label: "Uzman Kalibre Etti",
      badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    };
  }
  return {
    status: "pending_review",
    label: "Uzman Onayı Bekliyor",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  };
}

export function getMealDayIsoKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  return getTodayIstanbulDateIso(d);
}

export function isTodayIso(iso: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  return getTodayIstanbulDateIso(d) === getTodayIstanbulDateIso();
}

export function formatDayLabel(iso: string): string {
  if (isTodayIso(iso)) return "Bugün";
  return new Date(iso).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    weekday: "long",
  });
}

export function formatShortDayTab(iso: string): string {
  if (isTodayIso(iso)) return "Bugün";
  return new Date(iso).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

/**
 * ai_calibration_logs anonim satırlarından MAE (kcal) ve ortalama sapma (%)
 * hesaplar. Hiçbir PII alanına erişmez.
 */
export function parseCalibrationLogMetrics(
  logs: UnknownRecord[],
  pendingReviewCount: number,
  fallbackCalibratedCount = 0
): ClinicCalibrationMetrics {
  const absDeltaPcts: number[] = [];
  const signedDeltaPcts: number[] = [];
  const absMaeKcals: number[] = [];

  for (const row of logs) {
    const aiKcal = readNumericField(row, AI_KCAL_KEYS);
    const clinicianKcal = readNumericField(row, CLINICIAN_KCAL_KEYS);
    const rawDeltaKcal = readNumericField(row, DELTA_KCAL_KEYS);
    const rawDeltaPct = readNumericField(row, DELTA_PCT_KEYS);

    let deltaKcal: number | null = rawDeltaKcal;
    if (deltaKcal === null && aiKcal !== null && clinicianKcal !== null) {
      deltaKcal = clinicianKcal - aiKcal;
    }

    let deltaPct: number | null = rawDeltaPct;
    if (deltaPct === null && aiKcal !== null && aiKcal > 0) {
      if (clinicianKcal !== null) {
        deltaPct = ((clinicianKcal - aiKcal) / aiKcal) * 100;
      } else if (deltaKcal !== null) {
        deltaPct = (deltaKcal / aiKcal) * 100;
      }
    }

    if (deltaKcal !== null && Number.isFinite(deltaKcal)) {
      absMaeKcals.push(Math.abs(deltaKcal));
    }
    if (deltaPct !== null && Number.isFinite(deltaPct)) {
      absDeltaPcts.push(Math.abs(deltaPct));
      signedDeltaPcts.push(deltaPct);
    }
  }

  const avgDeltaPercent =
    absDeltaPcts.length > 0
      ? Math.round(
          (absDeltaPcts.reduce((a, b) => a + b, 0) / absDeltaPcts.length) * 10
        ) / 10
      : null;

  const avgSignedDeltaPercent =
    signedDeltaPcts.length > 0
      ? Math.round(
          (signedDeltaPcts.reduce((a, b) => a + b, 0) /
            signedDeltaPcts.length) *
            10
        ) / 10
      : null;

  const avgMaeKcal =
    absMaeKcals.length > 0
      ? Math.round(
          absMaeKcals.reduce((a, b) => a + b, 0) / absMaeKcals.length
        )
      : null;

  const calibratedCount =
    logs.length > 0 ? logs.length : fallbackCalibratedCount;

  return {
    avgDeltaPercent,
    avgSignedDeltaPercent,
    avgMaeKcal,
    calibratedCount,
    pendingReviewCount,
    sampleSize: absDeltaPcts.length || absMaeKcals.length,
  };
}

/**
 * Kliniğin anonim ai_calibration_logs kayıtlarını ve onay bekleyen öğün
 * sayısını güvenli şekilde çeker (RLS + clinic_id kapsamlı, PII yok).
 */
export async function fetchClinicCalibrationSummary(
  clinicId: string,
  clientIds: string[]
): Promise<ClinicCalibrationMetrics> {
  const [logsRes, mealsRes] = await Promise.all([
    supabase
      .from("ai_calibration_logs")
      .select("*")
      .eq("clinic_id", clinicId)
      .order("created_at", { ascending: false })
      .limit(200),
    clientIds.length > 0
      ? supabase
          .from("meals")
          .select("id, review_status")
          .in("client_id", clientIds)
          .limit(1000)
      : Promise.resolve({
          data: [] as Array<{ id: string; review_status?: string | null }>,
          error: null,
        }),
  ]);

  // KVKK: Yalnızca izinli anonim metrik alanları bellekte tutulur.
  const rawLogs = projectCalibrationLogRows(logsRes.data);

  let pendingReviewCount = 0;
  let fallbackCalibratedCount = 0;

  if (Array.isArray(mealsRes.data)) {
    for (const row of mealsRes.data as Array<{
      id: string;
      review_status?: string | null;
    }>) {
      const st = normalizeReviewStatus(row.review_status);
      if (st === "pending_review") {
        pendingReviewCount += 1;
      } else {
        fallbackCalibratedCount += 1;
      }
    }
  }

  return parseCalibrationLogMetrics(
    rawLogs,
    pendingReviewCount,
    fallbackCalibratedCount
  );
}

/**
 * KVKK & İzolasyon Denetimi modalı için kliniğin son anonim `ai_calibration_logs`
 * kayıtlarını çeker. Tüm satırlar `projectCalibrationLogRows` allowlist'inden geçer.
 */
export async function fetchRecentCalibrationLogs(
  clinicId: string,
  limit = 20
): Promise<{ logs: CalibrationLogRecord[]; error: string | null }> {
  try {
    const { data, error } = await supabase
      .from("ai_calibration_logs")
      .select("*")
      .eq("clinic_id", clinicId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      const code = error.code ? ` [${error.code}]` : "";
      return {
        logs: [],
        error: `Kalibrasyon telemetrisi okunamadı${code}: ${error.message}`,
      };
    }

    const safeRows = projectCalibrationLogRows(data);
    const logs: CalibrationLogRecord[] = safeRows.map((row, idx) => {
      const aiMid = readNumericField(row, AI_KCAL_KEYS);
      const clinicianTruth = readNumericField(row, CLINICIAN_KCAL_KEYS);
      const rawDeltaPct = readNumericField(row, DELTA_PCT_KEYS);
      const computedDeltaPct =
        rawDeltaPct !== null
          ? Math.round(rawDeltaPct * 10) / 10
          : calculateDeltaPercent(aiMid, clinicianTruth);

      return {
        id:
          typeof row.id === "string" && row.id.trim().length > 0
            ? row.id
            : `log-${idx}`,
        clinic_id:
          typeof row.clinic_id === "string" && row.clinic_id.trim().length > 0
            ? row.clinic_id
            : clinicId,
        dish_category: readStringField(row, DISH_CATEGORY_KEYS) ?? "Öğün",
        portion_label: readStringField(row, PORTION_LABEL_KEYS) ?? "1 porsiyon",
        ai_midpoint_kcal: aiMid !== null ? Math.round(aiMid) : null,
        clinician_ground_truth_kcal:
          clinicianTruth !== null ? Math.round(clinicianTruth) : null,
        error_delta_pct: computedDeltaPct,
        created_at:
          typeof row.created_at === "string" ? row.created_at : "",
      };
    });

    return { logs, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    return {
      logs: [],
      error: `Kalibrasyon telemetrisi okunamadı: ${message}`,
    };
  }
}

export type CalibrateMealResult =
  | { ok: true; updatedMeal: Meal }
  | { ok: false; error: string; code?: string | null };

function toSafeInteger(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value) : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }
  return null;
}

function formatSupabaseRpcError(error: {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
}): string {
  const codeTag = error.code ? `[${error.code}] ` : "";
  const message =
    error.message && error.message.trim().length > 0
      ? error.message.trim()
      : "Bilinmeyen Supabase RPC hatası";
  const details =
    error.details && error.details.trim().length > 0
      ? ` (${error.details.trim()})`
      : "";
  return `Kalibrasyon kaydedilemedi: ${codeTag}${message}${details}`;
}

/**
 * Diyetisyenin klinik kalori/makro onay ve kalibrasyonunu doğrudan tablo
 * update yerine Supabase `calibrate_meal` RPC'si üzerinden işler.
 *
 * Canlı PostgreSQL RPC imzası:
 *   calibrate_meal(
 *     p_meal_id uuid,
 *     p_clinician_kcal integer,
 *     p_clinician_macros jsonb,
 *     p_clinician_note text,
 *     p_dish_category text,
 *     p_portion_label text
 *   )
 */
export async function calibrateMealViaRpc(
  input: CalibrateMealInput
): Promise<CalibrateMealResult> {
  const mealId = typeof input.meal?.id === "string" ? input.meal.id.trim() : "";
  if (!mealId) {
    return {
      ok: false,
      error: "Kalibrasyon kaydedilemedi: Geçersiz öğün kimliği (p_meal_id).",
      code: "INVALID_MEAL_ID",
    };
  }

  const clinicianKcal = toSafeInteger(input.clinicianKcal);
  const protein = toSafeInteger(input.protein);
  const carbs = toSafeInteger(input.carbs);
  const fat = toSafeInteger(input.fat);

  if (
    clinicianKcal === null ||
    clinicianKcal < 0 ||
    clinicianKcal > 10000
  ) {
    return {
      ok: false,
      error:
        "Kalibrasyon kaydedilemedi: Geçerli bir tam sayı kalori değeri (0–10000 kcal) girin.",
      code: "INVALID_KCAL",
    };
  }

  if (
    protein === null ||
    protein < 0 ||
    carbs === null ||
    carbs < 0 ||
    fat === null ||
    fat < 0
  ) {
    return {
      ok: false,
      error:
        "Kalibrasyon kaydedilemedi: Protein, karbonhidrat ve yağ değerleri 0 veya pozitif tam sayı olmalıdır.",
      code: "INVALID_MACROS",
    };
  }

  const aiMid = getAiMidpointKcal(input.meal);
  const currentMacros = getEffectiveMealMacros(input.meal);
  const unchangedCalories = aiMid !== null && clinicianKcal === aiMid;
  const unchangedMacros =
    protein === currentMacros.protein &&
    carbs === currentMacros.carbs &&
    fat === currentMacros.fat;
  const nextStatus: ReviewStatus =
    unchangedCalories && unchangedMacros ? "verified" : "calibrated";

  // KVKK: Serbest metin alanlarındaki olası PII (e-posta, telefon, TC no, URL)
  // `calibrate_meal` -> `ai_calibration_logs` yazımından önce maskelenir.
  const sanitizedNote = scrubFreeTextPii(input.note) ?? null;

  const rawDishCategory =
    input.dishCategory ??
    (typeof input.meal.ai_analysis_raw?.dish_name === "string"
      ? input.meal.ai_analysis_raw.dish_name
      : null) ??
    input.meal.meal_type ??
    "Öğün";
  const dishCategory = scrubFreeTextPii(rawDishCategory, 120) ?? "Öğün";

  const rawPortionLabel =
    input.portionLabel ??
    (typeof input.meal.ai_analysis_raw?.portion_label === "string"
      ? input.meal.ai_analysis_raw.portion_label
      : null) ??
    (typeof input.meal.ai_analysis_raw?.portion_estimate === "string"
      ? input.meal.ai_analysis_raw.portion_estimate
      : null) ??
    "1 standart porsiyon";
  const portionLabel =
    scrubFreeTextPii(rawPortionLabel, 120) ?? "1 standart porsiyon";

  const rpcPayload = {
    p_meal_id: mealId,
    p_clinician_kcal: clinicianKcal,
    p_clinician_macros: {
      protein,
      carbs,
      fat,
    },
    p_clinician_note: sanitizedNote,
    p_dish_category: dishCategory,
    p_portion_label: portionLabel,
  };

  const { data, error } = await supabase.rpc("calibrate_meal", rpcPayload);

  if (error) {
    return {
      ok: false,
      error: formatSupabaseRpcError(error),
      code: error.code ?? null,
    };
  }

  const returnedObj =
    Array.isArray(data) && data.length > 0 && typeof data[0] === "object"
      ? (data[0] as Record<string, unknown>)
      : data && typeof data === "object"
        ? (data as Record<string, unknown>)
        : null;

  const returnedReviewStatus =
    typeof returnedObj?.review_status === "string"
      ? returnedObj.review_status
      : typeof returnedObj?.status === "string"
        ? returnedObj.status
        : null;

  const resolvedReviewStatus: ReviewStatus = returnedReviewStatus
    ? normalizeReviewStatus(returnedReviewStatus)
    : nextStatus;

  const updatedMeal: Meal = {
    ...input.meal,
    id: input.meal.id,
    client_id: input.meal.client_id,
    total_calories: clinicianKcal,
    clinician_kcal: clinicianKcal,
    clinician_macros: { protein, carbs, fat },
    protein,
    carbs,
    fat,
    review_status: resolvedReviewStatus,
    clinician_note: sanitizedNote ?? input.meal.clinician_note ?? null,
    verified_at: new Date().toISOString(),
    calibrated_at: new Date().toISOString(),
    ai_analysis_raw: {
      ...(input.meal.ai_analysis_raw ?? {}),
      dish_name: input.meal.ai_analysis_raw?.dish_name ?? dishCategory,
      portion_label:
        input.meal.ai_analysis_raw?.portion_label ?? portionLabel,
      clinician_note:
        sanitizedNote ?? input.meal.ai_analysis_raw?.clinician_note,
      ai_initial_kcal:
        input.meal.ai_analysis_raw?.ai_initial_kcal ?? aiMid ?? undefined,
    },
  };

  return { ok: true, updatedMeal };
}
