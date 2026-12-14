/**
 * YALNIZCA SUNUCU TARAFI (Next.js App Router API Routes) — İstemci bileşenlerinden
 * asla import edilmemelidir.
 *
 * Gemini 3.8 Flash + kliniğe özel anonim (PII'sız) `ai_calibration_logs` few-shot
 * enjeksiyonu ile 10 klinik mikro besinli öğün analiz motoru.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AnalyzeMealAnalysis, MealType } from "@/lib/types";
import { MEAL_CONTEXT_OPTIONS } from "@/lib/personalization";
import { projectCalibrationLogRows, scrubFreeTextPii } from "@/lib/pii";

type RawCalibrationRow = Record<string, unknown>;

export type FormattedFewShotExample = {
  summaryLine: string;
};

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
export const MAX_IMAGE_BASE64_LENGTH = 5_000_000;
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MEAL_CONTEXT_LOOKUP = new Map<string, string>(
  MEAL_CONTEXT_OPTIONS.map((opt) => [opt.toLocaleLowerCase("tr-TR"), opt])
);

/**
 * `mealContext` alanını yalnızca izinli `MEAL_CONTEXT_OPTIONS` değerlerine
 * indirger; geçersiz/prompt-injection amaçlı değerler için `{ valid: false }` döner.
 */
export function validateMealContext(raw: unknown): {
  valid: boolean;
  value: string | null;
} {
  if (raw === undefined || raw === null) {
    return { valid: true, value: null };
  }
  if (typeof raw !== "string") {
    return { valid: false, value: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }
  const canonical = MEAL_CONTEXT_LOOKUP.get(trimmed.toLocaleLowerCase("tr-TR"));
  if (!canonical) {
    return { valid: false, value: null };
  }
  return { valid: true, value: canonical };
}

export function isAllowedImageMimeType(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    ALLOWED_IMAGE_MIME_TYPES.has(raw.trim().toLowerCase())
  );
}

const TRANSIENT_GEMINI_STATUSES = new Set([500, 502, 503, 504]);
const MAX_TRANSIENT_RETRIES = 2;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
export const VALID_MEAL_TYPES: readonly MealType[] = [
  "sabah",
  "öğle",
  "akşam",
  "ara",
];

export const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  required: [
    "dish_name",
    "portion_label",
    "ai_kcal_min",
    "ai_kcal_max",
    "ai_confidence_score",
    "ai_uncertainty_reason",
    "protein",
    "carbs",
    "fat",
    "estimated_micronutrients",
    "clinical_notes",
    "preliminary_comment",
    "allergy_alert",
  ],
  properties: {
    dish_name: { type: "STRING" },
    portion_label: { type: "STRING" },
    ai_kcal_min: { type: "NUMBER" },
    ai_kcal_max: { type: "NUMBER" },
    ai_confidence_score: { type: "NUMBER" },
    ai_uncertainty_reason: { type: "STRING" },
    protein: { type: "NUMBER" },
    carbs: { type: "NUMBER" },
    fat: { type: "NUMBER" },
    estimated_micronutrients: {
      type: "OBJECT",
      required: [
        "magnesium_mg",
        "iron_mg",
        "potassium_mg",
        "calcium_mg",
        "zinc_mg",
        "sodium_mg",
        "fiber_g",
        "vitamin_c_mg",
        "vitamin_b12_mcg",
        "folate_mcg",
      ],
      properties: {
        magnesium_mg: { type: "NUMBER" },
        iron_mg: { type: "NUMBER" },
        potassium_mg: { type: "NUMBER" },
        calcium_mg: { type: "NUMBER" },
        zinc_mg: { type: "NUMBER" },
        sodium_mg: { type: "NUMBER" },
        fiber_g: { type: "NUMBER" },
        vitamin_c_mg: { type: "NUMBER" },
        vitamin_b12_mcg: { type: "NUMBER" },
        folate_mcg: { type: "NUMBER" },
      },
    },
    clinical_notes: { type: "STRING" },
    preliminary_comment: { type: "STRING" },
    allergy_alert: { type: "STRING" },
  },
} as const;

export function isPlaceholderSecret(value?: string | null): boolean {
  if (!value || !value.trim()) return true;
  const v = value.trim().toLowerCase();
  return (
    v.startsWith("your_") ||
    v.startsWith("<") ||
    v.includes("placeholder") ||
    v.includes("changeme") ||
    v.includes("replace_me") ||
    v.includes("buraya") ||
    v.includes("yapistir") ||
    v.includes("yapıştır") ||
    v.includes("giriniz") ||
    v === "xxx"
  );
}

export type AuthenticatedClinicianResult =
  | {
      ok: true;
      supabase: SupabaseClient;
      serviceSupabase: SupabaseClient | null;
      userId: string;
      clinicId: string;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      error: string;
    };

/**
 * Yalnızca sunucu tarafında geçerli SUPABASE_SERVICE_ROLE_KEY ile admin istemcisi
 * döndürür. Anahtar eksik veya yer tutucu ise `null` döner.
 */
export function createServiceSupabaseClient(): SupabaseClient | null {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const rawServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !rawServiceKey || isPlaceholderSecret(rawServiceKey)) {
    return null;
  }

  return createClient(supabaseUrl, rawServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * `Authorization: Bearer <jwt>` başlığını zorunlu kılar, token'ı Supabase Auth
 * (`auth.getUser(token)`) üzerinden kriptografik olarak doğrular ve oturumdaki
 * `app_metadata.clinic_id` değerini döndürür. Kimliksiz `service_role` fallback'i
 * KESİNLİKLE yoktur.
 */
export async function authenticateClinicianRequest(
  authHeader: string | null
): Promise<AuthenticatedClinicianResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !publishableKey) {
    return {
      ok: false,
      status: 503,
      error:
        "Sunucu yapılandırması eksik: Supabase bağlantı değişkenleri tanımlı değil.",
    };
  }

  const trimmedHeader = authHeader?.trim() ?? "";
  if (!trimmedHeader.toLowerCase().startsWith("bearer ")) {
    return {
      ok: false,
      status: 401,
      error:
        "Yetkilendirme gereklidir. Geçerli bir uzman oturumu (Authorization: Bearer) ile istek gönderin.",
    };
  }

  const token = trimmedHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      error: "Yetkilendirme belirteci (Bearer token) boş olamaz.",
    };
  }

  const bearerClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: userData, error: userErr } =
    await bearerClient.auth.getUser(token);

  if (userErr || !userData?.user) {
    return {
      ok: false,
      status: 401,
      error:
        "Geçersiz veya süresi dolmuş uzman oturumu. Lütfen tekrar giriş yapın.",
    };
  }

  const rawClinicId = userData.user.app_metadata?.clinic_id;
  const clinicId =
    typeof rawClinicId === "string" ? rawClinicId.trim() : "";

  if (!clinicId) {
    return {
      ok: false,
      status: 403,
      error:
        "Oturumdaki kullanıcı hesabında geçerli bir klinik (app_metadata.clinic_id) tanımlı değil.",
    };
  }

  return {
    ok: true,
    supabase: bearerClient,
    serviceSupabase: createServiceSupabaseClient(),
    userId: userData.user.id,
    clinicId,
  };
}

function readStringField(
  row: RawCalibrationRow,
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

function readNumberField(
  row: RawCalibrationRow,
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

/**
 * `ai_calibration_logs` tablosundan yalnızca ilgili `clinicId`'ye ait en son 5
 * ANONİM kalibrasyon kaydını çeker. PII hiçbir koşulda okunmaz/enjekte edilmez.
 */
export async function fetchClinicFewShotExamples(
  supabase: SupabaseClient | null,
  clinicId: string
): Promise<FormattedFewShotExample[]> {
  if (!supabase || !clinicId) return [];

  try {
    const { data, error } = await supabase
      .from("ai_calibration_logs")
      .select("*")
      .eq("clinic_id", clinicId)
      .order("created_at", { ascending: false })
      .limit(5);

    if (error || !Array.isArray(data) || data.length === 0) {
      return [];
    }

    // KVKK: Satırlar yalnızca izinli anonim alanlara indirgenir; serbest metin
    // notlar PII maskesinden geçirilir (prompt'a PII sızmaz).
    const safeRows = projectCalibrationLogRows(data);
    const formatted: FormattedFewShotExample[] = [];

    for (const rawRow of safeRows as RawCalibrationRow[]) {
      const dish =
        readStringField(rawRow, [
          "dish_category",
          "dish_name",
          "food_category",
          "dish_label",
          "meal_label",
        ]) ?? "Öğün";
      const portion = readStringField(rawRow, [
        "portion_label",
        "portion_estimate",
      ]);

      const aiKcal = readNumberField(rawRow, [
        "ai_midpoint_kcal",
        "ai_kcal_mid",
        "ai_estimated_kcal",
        "ai_initial_kcal",
        "ai_calories",
        "original_calories",
      ]);
      const expertKcal = readNumberField(rawRow, [
        "clinician_ground_truth_kcal",
        "clinician_kcal",
        "calibrated_kcal",
        "expert_kcal",
        "dietitian_kcal",
        "final_calories",
        "approved_calories",
      ]);
      const deltaKcal =
        readNumberField(rawRow, ["delta_kcal", "kcal_delta"]) ??
        (aiKcal !== null && expertKcal !== null ? aiKcal - expertKcal : null);
      const note = readStringField(rawRow, [
        "clinician_note",
        "calibration_note",
        "correction_note",
        "reason",
        "notes",
      ]);

      if (expertKcal === null && deltaKcal === null) continue;

      const label = portion ? `${dish} (${portion})` : dish;
      let line = `- ${label}: `;

      if (deltaKcal !== null && expertKcal !== null) {
        const roundedDelta = Math.round(deltaKcal);
        if (roundedDelta > 0) {
          line += `Model +${roundedDelta} kcal fazla tahmin etti, uzman ${Math.round(expertKcal)} kcal olarak kalibre etti.`;
        } else if (roundedDelta < 0) {
          line += `Model ${roundedDelta} kcal eksik tahmin etti, uzman ${Math.round(expertKcal)} kcal olarak kalibre etti.`;
        } else {
          line += `Model tahmini (${Math.round(expertKcal)} kcal) uzman tarafından doğrudan onaylandı.`;
        }
      } else if (expertKcal !== null) {
        line += `Uzman ${Math.round(expertKcal)} kcal olarak kalibre etti.`;
      }

      if (note) {
        line += ` Uzman notu: ${note}`;
      }

      formatted.push({ summaryLine: line });
    }

    return formatted;
  } catch {
    return [];
  }
}

export type AnonymizedClientContext = {
  /** PII içermez: yalnızca anonim klinik beslenme profili */
  primaryGoal?: string | null;
  allergies?: string[] | null;
  dietaryTags?: string[] | null;
  mealContext?: string | null;
};

export function buildSystemInstruction(
  fewShotExamples: FormattedFewShotExample[],
  clientContext?: AnonymizedClientContext
): string {
  const basePrompt = [
    "Sen bir Çok Kiracılı Klinik Beslenme Karar Destek Sistemi (CDSS) için çalışan uzman görsel besin analiz motorusun.",
    "Görevin: Verilen öğün fotoğrafını Türk ve dünya mutfağı porsiyon standartlarına göre analiz edip, kesinlikle istenen JSON şemasında dürüst bir kalori aralığı, makro besinler ve 10 klinik mikro besin tahmini üretmektir.",
    "Klinik Dürüstlük Kuralları:",
    "1. Tek bir kesin kalori yerine gerçekçi bir aralık (ai_kcal_min ve ai_kcal_max) ver. Görünmeyen yağ, sos, tabak derinliği veya karışık yemeklerde aralığı genişlet ve ai_confidence_score değerini (0.00-1.00) buna göre düşür.",
    "2. ai_uncertainty_reason alanını her zaman kısa, anlaşılır Türkçe ve klinik dürüstlükle doldur (ör. 'Zeytinyağı miktarı ve tabak derinliği görselden net seçilemiyor').",
    "3. Tıbbi tanı koyma, hastalık teşhisi veya ilaç/takviye reçetesi önerme. clinical_notes yalnızca beslenme porsiyon/denge gözlemi içersin.",
    "4. estimated_micronutrients içinde 6 mineral (magnesium_mg, iron_mg, potassium_mg, calcium_mg, zinc_mg, sodium_mg) ve 4 vitamin/lif (fiber_g, vitamin_c_mg, vitamin_b12_mcg, folate_mcg) için porsiyona uygun, gerçekçi sayısal tahminler üret.",
    "5. preliminary_comment alanına danışana yönelik samimi, motive edici ama tıbbi tanı koymayan 1–2 cümlelik kısa bir Türkçe ön yorum yaz (hedefi, beslenme tercihleri ve öğün bağlamıyla uyumlu olsun).",
    "6. allergy_alert alanını yalnızca aşağıda listelenen kayıtlı alerjilerden biriyle olası içerik çakışması görüyorsan kısa ve net Türkçe bir uyarı cümlesiyle doldur (ör. 'Kayıtlı Laktoz / Süt alerjiniz nedeniyle tabaktaki yoğurt/peynir içeriğine dikkat ediniz'); olası alerjen yoksa boş string ('') bırak.",
  ];

  const goal = scrubFreeTextPii(clientContext?.primaryGoal, 80);
  const allergies = (clientContext?.allergies ?? [])
    .map((a) => scrubFreeTextPii(a, 60))
    .filter((a): a is string => Boolean(a));
  const dietaryTags = (clientContext?.dietaryTags ?? [])
    .map((t) => scrubFreeTextPii(t, 60))
    .filter((t): t is string => Boolean(t));
  const mealCtxCheck = validateMealContext(clientContext?.mealContext);
  const mealCtx = mealCtxCheck.valid ? mealCtxCheck.value : null;

  if (goal || allergies.length > 0 || dietaryTags.length > 0 || mealCtx) {
    basePrompt.push(
      "",
      "ANONİM DANIŞAN PROFİL BAĞLAMI (Kişisel kimlik bilgisi içermez):"
    );
    if (goal) basePrompt.push(`- Ana Hedef: ${goal}`);
    if (allergies.length > 0) {
      basePrompt.push(`- Kesin Alerjiler: ${allergies.join(", ")}`);
    }
    if (dietaryTags.length > 0) {
      basePrompt.push(
        `- Beslenme Tercihi / Hassasiyetler: ${dietaryTags.join(", ")}`
      );
    }
    if (mealCtx) {
      basePrompt.push(`- Öğün Bağlamı: ${mealCtx}`);
    }
  }

  if (fewShotExamples.length > 0) {
    basePrompt.push(
      "",
      "BU KLİNİĞİN ÖNCEKİ UZMAN KALİBRASYONLARI (Few-Shot):",
      "Aşağıdaki anonim uzman düzeltmelerini referans alarak benzer yemeklerde bu kliniğin porsiyon ve kalori kalibrasyonuna uyum sağla:",
      ...fewShotExamples.map((ex) => ex.summaryLine)
    );
  }

  return basePrompt.join("\n");
}

export function normalizeMealType(raw?: string): MealType {
  if (!raw) return "öğle";
  const normalized = raw.trim().toLowerCase();
  if ((VALID_MEAL_TYPES as readonly string[]).includes(normalized)) {
    return normalized as MealType;
  }
  if (normalized === "ogle") return "öğle";
  if (normalized === "aksam") return "akşam";
  return "öğle";
}

export function stripDataUrlPrefix(base64: string): string {
  const commaIdx = base64.indexOf(",");
  if (base64.startsWith("data:") && commaIdx !== -1) {
    return base64.slice(commaIdx + 1).trim();
  }
  return base64.trim();
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

export function sanitizeAnalysis(
  raw: Record<string, unknown>
): AnalyzeMealAnalysis {
  const minRaw = Math.round(toSafeNumber(raw.ai_kcal_min, 0));
  const maxRaw = Math.round(toSafeNumber(raw.ai_kcal_max, minRaw));
  const ai_kcal_min = Math.min(minRaw, maxRaw);
  const ai_kcal_max = Math.max(minRaw, maxRaw);

  const confidenceRaw = toSafeNumber(raw.ai_confidence_score, 0.7);
  const ai_confidence_score =
    Math.round(Math.min(1, Math.max(0, confidenceRaw)) * 100) / 100;

  const microRaw =
    raw.estimated_micronutrients &&
    typeof raw.estimated_micronutrients === "object"
      ? (raw.estimated_micronutrients as Record<string, unknown>)
      : {};

  const clinicalNotes =
    typeof raw.clinical_notes === "string" && raw.clinical_notes.trim()
      ? raw.clinical_notes.trim()
      : "Bu değerlendirme görsel tahmine dayalıdır ve diyetisyen onayı ile kesinleştirilmelidir.";

  const preliminaryComment =
    typeof raw.preliminary_comment === "string" &&
    raw.preliminary_comment.trim()
      ? raw.preliminary_comment.trim()
      : clinicalNotes;

  const rawAllergy =
    typeof raw.allergy_alert === "string" ? raw.allergy_alert.trim() : "";
  const lowerAllergy = rawAllergy.toLocaleLowerCase("tr-TR");
  const allergyAlert =
    rawAllergy &&
    lowerAllergy !== "yok" &&
    lowerAllergy !== "none" &&
    lowerAllergy !== "null" &&
    lowerAllergy !== "-"
      ? rawAllergy
      : null;

  return {
    dish_name:
      typeof raw.dish_name === "string" && raw.dish_name.trim()
        ? raw.dish_name.trim()
        : "Tanımlanamayan Öğün",
    portion_label:
      typeof raw.portion_label === "string" && raw.portion_label.trim()
        ? raw.portion_label.trim()
        : "1 standart porsiyon",
    ai_kcal_min,
    ai_kcal_max,
    ai_confidence_score,
    ai_uncertainty_reason:
      typeof raw.ai_uncertainty_reason === "string" &&
      raw.ai_uncertainty_reason.trim()
        ? raw.ai_uncertainty_reason.trim()
        : "Görsel açısı ve eklenen yağ miktarına bağlı standart tahmin belirsizliği.",
    protein: Math.round(toSafeNumber(raw.protein, 0) * 10) / 10,
    carbs: Math.round(toSafeNumber(raw.carbs, 0) * 10) / 10,
    fat: Math.round(toSafeNumber(raw.fat, 0) * 10) / 10,
    estimated_micronutrients: {
      magnesium_mg:
        Math.round(toSafeNumber(microRaw.magnesium_mg, 0) * 10) / 10,
      iron_mg: Math.round(toSafeNumber(microRaw.iron_mg, 0) * 10) / 10,
      potassium_mg:
        Math.round(toSafeNumber(microRaw.potassium_mg, 0) * 10) / 10,
      calcium_mg: Math.round(toSafeNumber(microRaw.calcium_mg, 0) * 10) / 10,
      zinc_mg: Math.round(toSafeNumber(microRaw.zinc_mg, 0) * 10) / 10,
      sodium_mg: Math.round(toSafeNumber(microRaw.sodium_mg, 0) * 10) / 10,
      fiber_g: Math.round(toSafeNumber(microRaw.fiber_g, 0) * 10) / 10,
      vitamin_c_mg:
        Math.round(toSafeNumber(microRaw.vitamin_c_mg, 0) * 10) / 10,
      vitamin_b12_mcg:
        Math.round(toSafeNumber(microRaw.vitamin_b12_mcg, 0) * 10) / 10,
      folate_mcg: Math.round(toSafeNumber(microRaw.folate_mcg, 0) * 10) / 10,
    },
    clinical_notes: clinicalNotes,
    preliminary_comment: preliminaryComment,
    allergy_alert: allergyAlert,
  };
}

export type AnalyzeWithGeminiInput = {
  imageBase64: string;
  mimeType?: string;
  mealType?: string;
  clinicId: string;
  supabase: SupabaseClient | null;
  /** PII içermez: hedef, alerjiler, beslenme tercihleri ve öğün bağlamı */
  clientContext?: AnonymizedClientContext;
};

export type AnalyzeWithGeminiResult =
  | {
      ok: true;
      analysis: AnalyzeMealAnalysis;
      totalCalories: number;
      fewShotExamplesUsed: number;
      normalizedMealType: MealType;
      model: string;
    }
  | {
      ok: false;
      error: string;
      status: number;
      model?: string;
      upstreamStatus?: number;
      details?: string;
    };

/**
 * Ortak Gemini 3.8 Flash + kliniğe özel anonim few-shot öğün analiz motoru.
 * Hem klinik uzman simülatörü hem danışan portalı bu modülü kullanır.
 */
export async function analyzeMealWithGemini(
  input: AnalyzeWithGeminiInput
): Promise<AnalyzeWithGeminiResult> {
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey || isPlaceholderSecret(geminiApiKey)) {
    return {
      ok: false,
      error:
        "Sunucu yapılandırma hatası: Geçerli GEMINI_API_KEY ortam değişkeni tanımlı değil.",
      status: 503,
    };
  }

  const isDev = process.env.NODE_ENV !== "production";
  const totalStartMs = performance.now();

  const normalizedMealType = normalizeMealType(input.mealType);
  const mimeType =
    typeof input.mimeType === "string" && input.mimeType.trim()
      ? input.mimeType.trim()
      : "image/jpeg";

  // 1. Kliniğe özel son 5 anonim kalibrasyon kaydını çek (yalnızca oturumlu RLS / doğrulanmış istemci)
  const fewShotStartMs = performance.now();
  const fewShotExamples = await fetchClinicFewShotExamples(
    input.supabase,
    input.clinicId
  );
  const fewShotMs = Math.round(performance.now() - fewShotStartMs);

  const systemInstruction = buildSystemInstruction(
    fewShotExamples,
    input.clientContext
  );
  const cleanedBase64 = stripDataUrlPrefix(input.imageBase64);

  // 2. Gemini structured JSON çağrısı (varsayılan: gemini-3.8-flash)
  // Yapay fetch zaman aşımı uygulanmaz; düşünme gecikmesini düşürmek için
  // thinkingBudget: 0 denenir, API 400 dönerse standart isteğe otomatik düşülür.
  const geminiModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    geminiModel
  )}:generateContent`;

  const baseGenerationConfig = {
    temperature: 0.2,
    responseMimeType: "application/json",
    responseSchema: GEMINI_RESPONSE_SCHEMA,
  };

  const buildGeminiPayload = (includeThinkingConfig: boolean) => ({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Öğün tipi: ${normalizedMealType}. Bu öğün fotoğrafını analiz et ve yalnızca istenen JSON şemasıyla yanıt ver.`,
          },
          {
            inlineData: {
              mimeType,
              data: cleanedBase64,
            },
          },
        ],
      },
    ],
    generationConfig: includeThinkingConfig
      ? {
          ...baseGenerationConfig,
          thinkingConfig: { thinkingBudget: 0 },
        }
      : baseGenerationConfig,
  });

  const geminiStartMs = performance.now();
  let useThinkingConfig = true;
  let usedThinkingFallback = false;
  let retriesUsed = 0;
  let geminiRawText: string | null = null;

  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    try {
      let geminiRes = await fetch(geminiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiApiKey,
        },
        body: JSON.stringify(buildGeminiPayload(useThinkingConfig)),
      });

      // Model thinkingConfig alanını desteklemiyor ve 400 dönüyorsa standart
      // payload ile otomatik tekrar dene (akışı asla kırma).
      if (!geminiRes.ok && geminiRes.status === 400 && useThinkingConfig) {
        useThinkingConfig = false;
        usedThinkingFallback = true;
        geminiRes = await fetch(geminiEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiApiKey,
          },
          body: JSON.stringify(buildGeminiPayload(false)),
        });
      }

      if (!geminiRes.ok) {
        const errorText = await geminiRes.text();
        if (isDev) {
          console.warn(
            `[analyze-meal] model=${geminiModel} attempt=${attempt + 1} status=${geminiRes.status} ms=${Math.round(
              performance.now() - geminiStartMs
            )} body=${errorText.slice(0, 240)}`
          );
        }

        // Geçici yoğunluk / 5xx hatalarında kısa geri çekilme ile tekrar dene
        if (
          TRANSIENT_GEMINI_STATUSES.has(geminiRes.status) &&
          attempt < MAX_TRANSIENT_RETRIES
        ) {
          retriesUsed += 1;
          await sleep(1500 * (attempt + 1));
          continue;
        }

        const friendlyError =
          geminiRes.status === 429
            ? "Gemini API kullanım kotası geçici olarak doldu (429). Lütfen kısa bir süre sonra tekrar deneyin."
            : geminiRes.status === 503
              ? `Gemini (${geminiModel}) şu anda geçici yoğunluk yaşıyor (503). Lütfen birkaç saniye sonra tekrar deneyin.`
              : geminiRes.status === 401 || geminiRes.status === 403
                ? "Gemini API anahtarı geçersiz veya yetkisiz. Sunucu GEMINI_API_KEY ayarını kontrol edin."
                : `Gemini (${geminiModel}) analiz isteği başarısız oldu.`;
        return {
          ok: false,
          error: friendlyError,
          model: geminiModel,
          upstreamStatus: geminiRes.status,
          details: errorText.slice(0, 500),
          status:
            geminiRes.status === 429
              ? 429
              : geminiRes.status === 503
                ? 503
                : 502,
        };
      }

      const geminiMs = Math.round(performance.now() - geminiStartMs);
      const totalMs = Math.round(performance.now() - totalStartMs);
      if (isDev) {
        console.info(
          `[analyze-meal] model=${geminiModel} fewShot=${fewShotMs}ms gemini=${geminiMs}ms total=${totalMs}ms retries=${retriesUsed}${usedThinkingFallback ? " thinkingFallback=true" : ""}`
        );
      }

      const geminiJson = (await geminiRes.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };

      const textPart = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!textPart) {
        return {
          ok: false,
          error: `Gemini (${geminiModel}) boş yanıt döndürdü.`,
          model: geminiModel,
          status: 502,
        };
      }
      geminiRawText = textPart;
      break;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Bilinmeyen ağ hatası";
      if (isDev) {
        console.warn(
          `[analyze-meal] model=${geminiModel} attempt=${attempt + 1} networkErr=${message}`
        );
      }
      if (attempt < MAX_TRANSIENT_RETRIES) {
        retriesUsed += 1;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      const geminiMs = Math.round(performance.now() - geminiStartMs);
      const totalMs = Math.round(performance.now() - totalStartMs);
      if (isDev) {
        console.info(
          `[analyze-meal] model=${geminiModel} fewShot=${fewShotMs}ms gemini=${geminiMs}ms total=${totalMs}ms retries=${retriesUsed} error=network`
        );
      }
      return {
        ok: false,
        error: "Gemini API bağlantısında hata oluştu.",
        details: message,
        model: geminiModel,
        status: 502,
      };
    }
  }

  if (!geminiRawText) {
    return {
      ok: false,
      error: `Gemini (${geminiModel}) yanıt veremedi. Lütfen tekrar deneyin.`,
      model: geminiModel,
      status: 503,
    };
  }

  let parsedRaw: Record<string, unknown>;
  try {
    parsedRaw = JSON.parse(geminiRawText) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      error: "Gemini yanıtı geçerli JSON formatında ayrıştırılamadı.",
      model: geminiModel,
      status: 502,
    };
  }

  const analysis = sanitizeAnalysis(parsedRaw);
  const totalCalories = Math.round(
    (analysis.ai_kcal_min + analysis.ai_kcal_max) / 2
  );

  return {
    ok: true,
    analysis,
    totalCalories,
    fewShotExamplesUsed: fewShotExamples.length,
    normalizedMealType,
    model: geminiModel,
  };
}

export function buildPendingMealInsertPayload(params: {
  clientId: string;
  mealType: MealType;
  mealContext?: string | null;
  analysis: AnalyzeMealAnalysis;
  midpointCalories: number;
  fewShotExamplesUsed: number;
}) {
  const {
    clientId,
    mealType,
    mealContext,
    analysis,
    midpointCalories,
    fewShotExamplesUsed,
  } = params;

  return {
    client_id: clientId,
    meal_type: mealType,
    meal_context:
      typeof mealContext === "string" && mealContext.trim()
        ? mealContext.trim().slice(0, 80)
        : null,
    total_calories: midpointCalories,
    protein: Math.round(analysis.protein),
    carbs: Math.round(analysis.carbs),
    fat: Math.round(analysis.fat),
    ai_kcal_min: analysis.ai_kcal_min,
    ai_kcal_max: analysis.ai_kcal_max,
    ai_confidence_score: analysis.ai_confidence_score,
    ai_uncertainty_reason: analysis.ai_uncertainty_reason,
    estimated_micronutrients: analysis.estimated_micronutrients,
    review_status: "pending_review",
    ai_analysis_raw: {
      dish_name: analysis.dish_name,
      portion_estimate: analysis.portion_label,
      portion_label: analysis.portion_label,
      notes: analysis.clinical_notes,
      clinical_notes: analysis.clinical_notes,
      preliminary_comment:
        analysis.preliminary_comment ?? analysis.clinical_notes,
      allergy_alert: analysis.allergy_alert ?? null,
      ai_initial_kcal: midpointCalories,
      few_shot_examples_used: fewShotExamplesUsed,
    },
  };
}
