import { NextRequest, NextResponse } from "next/server";
import type {
  MealSuggestionDeficitItem,
  MealSuggestionsResponse,
  MealType,
  SafeMealSuggestion,
} from "@/lib/types";
import {
  filterSafeMealSuggestions,
  normalizeTurkishText,
} from "@/lib/allergen-guard";
import {
  DEFAULT_GEMINI_MODEL,
  isPlaceholderSecret,
  normalizeMealType,
} from "@/lib/gemini-meal-analyzer";
import {
  ALL_MICRONUTRIENT_KEYS,
  calculateMicronutrientRDA,
  MICRONUTRIENT_EDUCATION,
  sumDailyMicronutrients,
} from "@/lib/micronutrients";
import {
  getTodayIstanbulDateIso,
  normalizeStringArray,
} from "@/lib/personalization";
import { scrubClientNameFromText, scrubFreeTextPii } from "@/lib/pii";
import {
  PORTAL_MEAL_SELECT,
  projectPortalMeal,
  resolvePortalContextByCode,
} from "@/lib/client-portal-server";

// Next.js 16 cacheComponents modunda Route Handler'lar Node.js runtime'ında dinamik çalışır.
export const maxDuration = 60;

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";
const TOP_UP_TIME_BUDGET_MS = 40_000;
const TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);
const MAX_TRANSIENT_RETRIES = 2;

type MealSuggestionsRequestBody = {
  clinicCode?: string;
  clientId?: string;
  mealType?: string;
};

const SUGGESTIONS_RESPONSE_SCHEMA = {
  type: "OBJECT",
  required: ["suggestions"],
  properties: {
    suggestions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: [
          "dish_name",
          "portion_label",
          "ingredients",
          "preparation_note",
          "target_micronutrients",
          "estimated_calories",
          "protein",
          "carbs",
          "fat",
          "why_it_fits",
        ],
        properties: {
          dish_name: { type: "STRING" },
          portion_label: { type: "STRING" },
          ingredients: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
          preparation_note: { type: "STRING" },
          target_micronutrients: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
          estimated_calories: { type: "NUMBER" },
          protein: { type: "NUMBER" },
          carbs: { type: "NUMBER" },
          fat: { type: "NUMBER" },
          why_it_fits: { type: "STRING" },
        },
      },
    },
  },
} as const;

type MealShareBudget = {
  kcalMin: number;
  kcalMax: number;
  proteinTarget: number;
  carbsTarget: number;
  fatTarget: number;
  shareLabel: string;
};

/**
 * Günlük kalan kalori ve makro bütçesinden seçilen öğün zamanına uygun
 * gerçekçi tek-tabak payını hesaplar (ör. 2280 kcal kalmışken akşam tabağına
 * 2280 kcal yığmak yerine ~%35–45 bandında makul klinik porsiyon hedefler).
 */
function computeMealShareBudget(
  mealType: MealType,
  remaining: { calories: number; protein: number; carbs: number; fat: number }
): MealShareBudget {
  const bands: Record<
    MealType,
    { minRatio: number; maxRatio: number; capMin: number; capMax: number; label: string }
  > = {
    sabah: {
      minRatio: 0.25,
      maxRatio: 0.35,
      capMin: 300,
      capMax: 650,
      label: "Sabah öğünü (~%25–35 pay)",
    },
    öğle: {
      minRatio: 0.35,
      maxRatio: 0.45,
      capMin: 400,
      capMax: 850,
      label: "Öğle ana öğünü (~%35–45 pay)",
    },
    akşam: {
      minRatio: 0.35,
      maxRatio: 0.45,
      capMin: 400,
      capMax: 850,
      label: "Akşam ana öğünü (~%35–45 pay)",
    },
    ara: {
      minRatio: 0.15,
      maxRatio: 0.2,
      capMin: 150,
      capMax: 380,
      label: "Ara öğün (~%15–20 pay)",
    },
  };

  const cfg = bands[mealType];
  const midRatio = (cfg.minRatio + cfg.maxRatio) / 2;

  if (remaining.calories <= 100) {
    return {
      kcalMin: 150,
      kcalMax: 300,
      proteinTarget: Math.max(12, remaining.protein),
      carbsTarget: Math.max(15, remaining.carbs),
      fatTarget: Math.max(5, remaining.fat),
      shareLabel: `${cfg.label} (günlük hedefe ulaşıldığı için hafif seçenek)`,
    };
  }

  const rawMin = Math.round(remaining.calories * cfg.minRatio);
  const rawMax = Math.round(remaining.calories * cfg.maxRatio);

  const kcalMax = Math.min(remaining.calories, Math.max(cfg.capMin, Math.min(cfg.capMax, rawMax)));
  const kcalMin = Math.max(
    120,
    Math.min(kcalMax - 50, Math.max(Math.min(cfg.capMin, remaining.calories), Math.min(cfg.capMax - 100, rawMin)))
  );

  const proteinTarget = Math.max(
    mealType === "ara" ? 10 : 25,
    Math.min(
      Math.max(remaining.protein, mealType === "ara" ? 15 : 30),
      Math.round(remaining.protein * midRatio)
    )
  );
  const carbsTarget = Math.max(
    15,
    Math.min(Math.max(remaining.carbs, 25), Math.round(remaining.carbs * midRatio))
  );
  const fatTarget = Math.max(
    5,
    Math.min(Math.max(remaining.fat, 10), Math.round(remaining.fat * midRatio))
  );

  return {
    kcalMin: Math.round(kcalMin / 10) * 10,
    kcalMax: Math.round(kcalMax / 10) * 10,
    proteinTarget,
    carbsTarget,
    fatTarget,
    shareLabel: cfg.label,
  };
}

function toSafeInt(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num);
}

function pickString(
  row: Record<string, unknown>,
  keys: readonly string[]
): string {
  for (const key of keys) {
    const val = row[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return "";
}

function pickNumber(
  row: Record<string, unknown>,
  keys: readonly string[],
  fallback: number
): number {
  for (const key of keys) {
    if (key in row && row[key] !== null && row[key] !== undefined) {
      const parsed = toSafeInt(row[key], -1);
      if (parsed >= 0) return parsed;
    }
  }
  return fallback;
}

function sanitizeSuggestion(raw: unknown): SafeMealSuggestion | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const dishName = pickString(row, ["dish_name", "name", "title", "meal_name"]);
  if (!dishName) return null;

  const rawIngredients = Array.isArray(row.ingredients)
    ? row.ingredients
    : Array.isArray(row.malzemeler)
      ? row.malzemeler
      : [];

  const ingredients = rawIngredients
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim())
    .slice(0, 14);

  const rawMicros = Array.isArray(row.target_micronutrients)
    ? row.target_micronutrients
    : Array.isArray(row.micronutrients)
      ? row.micronutrients
      : [];

  const targetMicronutrients = rawMicros
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .map((x) => x.trim())
    .slice(0, 4);

  return {
    dish_name: dishName.slice(0, 140),
    portion_label:
      pickString(row, ["portion_label", "portion", "serving_size"]).slice(
        0,
        110
      ) || "1 porsiyon",
    ingredients,
    preparation_note:
      pickString(row, [
        "preparation_note",
        "preparation",
        "instructions",
        "notes",
      ]).slice(0, 320) || "Pratik olarak hazırlanıp servis edilebilir.",
    target_micronutrients: targetMicronutrients,
    estimated_calories: Math.min(
      3500,
      pickNumber(row, ["estimated_calories", "calories", "kcal"], 400)
    ),
    protein: Math.min(250, pickNumber(row, ["protein", "protein_g"], 20)),
    carbs: Math.min(400, pickNumber(row, ["carbs", "carbs_g", "carbohydrates"], 35)),
    fat: Math.min(180, pickNumber(row, ["fat", "fat_g"], 12)),
    why_it_fits:
      pickString(row, [
        "why_it_fits",
        "reason",
        "rationale",
        "clinical_reason",
      ]).slice(0, 320) ||
      "Günlük kalan makro ve mikro besin hedeflerinizi destekler.",
  };
}

/**
 * Markdown kod bloklarını (` ```json ... ``` `) temizler ve olası çevre metin
 * veya kök anahtar sapmalarına karşı dayanıklı JSON ayrıştırması yapar.
 */
function parseSuggestionsJson(rawText: string): SafeMealSuggestion[] | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const tryParse = (str: string): unknown => {
    try {
      return JSON.parse(str);
    } catch {
      return null;
    }
  };

  let parsed = tryParse(cleaned);

  if (parsed === null) {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = tryParse(cleaned.slice(firstBrace, lastBrace + 1));
    }
  }

  if (parsed === null) {
    const firstBracket = cleaned.indexOf("[");
    const lastBracket = cleaned.lastIndexOf("]");
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      parsed = tryParse(cleaned.slice(firstBracket, lastBracket + 1));
    }
  }

  if (parsed === null) return null;

  let list: unknown[] = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (typeof parsed === "object") {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.suggestions)) list = obj.suggestions;
    else if (Array.isArray(obj.meals)) list = obj.meals;
    else if (Array.isArray(obj.recommendations)) list = obj.recommendations;
    else if (Array.isArray(obj.items)) list = obj.items;
  }

  return list
    .map(sanitizeSuggestion)
    .filter((item): item is SafeMealSuggestion => item !== null);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type GeminiCallOutcome =
  | {
      ok: true;
      suggestions: SafeMealSuggestion[];
      durationMs: number;
      usedThinkingFallback: boolean;
      retriesUsed: number;
    }
  | {
      ok: false;
      status: number;
      upstreamStatus?: number;
      error: string;
      details?: string;
    };

async function callGeminiSuggestions(params: {
  geminiApiKey: string;
  geminiModel: string;
  systemInstruction: string;
  userPrompt: string;
  isDev: boolean;
  tag: string;
}): Promise<GeminiCallOutcome> {
  const {
    geminiApiKey,
    geminiModel,
    systemInstruction,
    userPrompt,
    isDev,
    tag,
  } = params;

  const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    geminiModel
  )}:generateContent`;

  const baseGenerationConfig = {
    temperature: 0.4,
    maxOutputTokens: 4096,
    responseMimeType: "application/json",
    responseSchema: SUGGESTIONS_RESPONSE_SCHEMA,
  };

  const buildPayload = (includeThinkingConfig: boolean) => ({
    systemInstruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig: includeThinkingConfig
      ? {
          ...baseGenerationConfig,
          thinkingConfig: { thinkingBudget: 0 },
        }
      : baseGenerationConfig,
  });

  const startMs = performance.now();
  let useThinkingConfig = true;
  let usedThinkingFallback = false;
  let retriesUsed = 0;

  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    try {
      let geminiRes = await fetch(geminiEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": geminiApiKey,
        },
        body: JSON.stringify(buildPayload(useThinkingConfig)),
      });

      // Model thinkingConfig alanını kabul etmeyip 400 dönüyorsa standart
      // payload ile otomatik tekrar dene (gemini-meal-analyzer.ts deseniyle birebir)
      if (!geminiRes.ok && geminiRes.status === 400 && useThinkingConfig) {
        useThinkingConfig = false;
        usedThinkingFallback = true;
        geminiRes = await fetch(geminiEndpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiApiKey,
          },
          body: JSON.stringify(buildPayload(false)),
        });
      }

      if (!geminiRes.ok) {
        const errorText = await geminiRes.text();
        if (isDev) {
          console.warn(
            `[meal-suggestions:${tag}] model=${geminiModel} attempt=${attempt + 1} status=${geminiRes.status} ms=${Math.round(
              performance.now() - startMs
            )} body=${errorText.slice(0, 260)}`
          );
        }

        // Geçici yoğunluk / 503-500-504 hatalarında kısa geri çekilme ile tekrar dene
        if (
          TRANSIENT_STATUSES.has(geminiRes.status) &&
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
                : `Öğün önerisi alınamadı (Gemini ${geminiModel}, HTTP ${geminiRes.status}).`;

        return {
          ok: false,
          status:
            geminiRes.status === 429
              ? 429
              : geminiRes.status === 503
                ? 503
                : 502,
          upstreamStatus: geminiRes.status,
          error: friendlyError,
          details: errorText.slice(0, 400),
        };
      }

      const geminiJson = (await geminiRes.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
        }>;
      };

      const parts = geminiJson.candidates?.[0]?.content?.parts ?? [];
      const textPart = parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim();

      if (!textPart) {
        if (isDev) {
          console.warn(
            `[meal-suggestions:${tag}] model=${geminiModel} boş yanıt, finishReason=${geminiJson.candidates?.[0]?.finishReason ?? "unknown"}`
          );
        }
        return {
          ok: false,
          status: 502,
          error: `Gemini (${geminiModel}) boş öneri yanıtı döndürdü. Lütfen tekrar deneyin.`,
        };
      }

      const parsedSuggestions = parseSuggestionsJson(textPart);
      if (!parsedSuggestions || parsedSuggestions.length === 0) {
        if (isDev) {
          console.warn(
            `[meal-suggestions:${tag}] JSON ayrıştırılamadı (finishReason=${geminiJson.candidates?.[0]?.finishReason ?? "unknown"}): ${textPart.slice(0, 260)}`
          );
        }
        return {
          ok: false,
          status: 502,
          error: "AI öneri yanıtı geçerli JSON formatında ayrıştırılamadı. Lütfen tekrar deneyin.",
        };
      }

      const durationMs = Math.round(performance.now() - startMs);
      if (isDev) {
        console.info(
          `[meal-suggestions:${tag}] model=${geminiModel} ok count=${parsedSuggestions.length} ms=${durationMs} retries=${retriesUsed}${usedThinkingFallback ? " thinkingFallback=true" : ""}`
        );
      }

      return {
        ok: true,
        suggestions: parsedSuggestions,
        durationMs,
        usedThinkingFallback,
        retriesUsed,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Ağ hatası";
      if (isDev) {
        console.warn(
          `[meal-suggestions:${tag}] model=${geminiModel} attempt=${attempt + 1} networkErr=${msg}`
        );
      }
      if (attempt < MAX_TRANSIENT_RETRIES) {
        retriesUsed += 1;
        await sleep(1500 * (attempt + 1));
        continue;
      }
      return {
        ok: false,
        status: 502,
        error: "Gemini API bağlantısında hata oluştu. İnternet bağlantınızı kontrol edip tekrar deneyin.",
        details: msg,
      };
    }
  }

  return {
    ok: false,
    status: 503,
    error: `Gemini (${geminiModel}) yanıt veremedi. Lütfen tekrar deneyin.`,
  };
}

/**
 * POST /api/client-portal/meal-suggestions
 *
 * Çift katmanlı alerji-güvenli "Ne Yesem?" öneri motoru:
 * 1. Danışanın alerjileri, beslenme tercihleri, hedefleri, haftalık odak notu ve
 *    bugünkü öğünleri doğrudan sunucuda Supabase'den okunur.
 * 2. Seçilen öğün zamanına uygun gerçekçi makro payı ve en düşük 3 mikro besin
 *    açığı hesaplanıp Gemini 3.8 Flash'a (PII/ad-soyad olmadan) gönderilir.
 * 3. Deterministik `filterSafeMealSuggestions` kalkanı son kapı olarak çalışır;
 *    3'ten az güvenli öneri kalırsa en fazla 1 ek tamamlama denemesi yapılır.
 */
export async function POST(request: NextRequest) {
  const requestStartMs = performance.now();
  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey || isPlaceholderSecret(geminiApiKey)) {
    return NextResponse.json(
      {
        error:
          "Sunucu yapılandırma hatası: Geçerli GEMINI_API_KEY ortam değişkeni tanımlı değil.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  let body: MealSuggestionsRequestBody;
  try {
    body = (await request.json()) as MealSuggestionsRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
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
  const todayDateIso = getTodayIstanbulDateIso();
  const isDev = process.env.NODE_ENV !== "production";

  // Bugünkü öğünleri sunucudan çek
  const { data: recentMealRows, error: mealsErr } = await supabase
    .from("meals")
    .select(PORTAL_MEAL_SELECT)
    .eq("client_id", client.id)
    .order("created_at", { ascending: false })
    .limit(40);

  if (mealsErr) {
    return NextResponse.json(
      { error: "Günlük öğün özeti okunamadı." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const allRecentMeals = Array.isArray(recentMealRows)
    ? recentMealRows.map((row) =>
        projectPortalMeal(row as unknown as Record<string, unknown>)
      )
    : [];

  const todayMeals = allRecentMeals.filter(
    (m) => getTodayIstanbulDateIso(new Date(m.created_at)) === todayDateIso
  );

  // Kalan günlük kalori & makro hedefleri
  const consumedCalories = todayMeals.reduce(
    (sum, m) => sum + Math.round(m.clinician_kcal ?? m.total_calories ?? 0),
    0
  );
  const consumedProtein = todayMeals.reduce(
    (sum, m) => sum + Math.round(m.macros?.protein ?? m.protein ?? 0),
    0
  );
  const consumedCarbs = todayMeals.reduce(
    (sum, m) => sum + Math.round(m.macros?.carbs ?? m.carbs ?? 0),
    0
  );
  const consumedFat = todayMeals.reduce(
    (sum, m) => sum + Math.round(m.macros?.fat ?? m.fat ?? 0),
    0
  );

  const targetCalories = Math.round(client.target_calories ?? 2000);
  const targetProtein = Math.round(client.target_protein ?? 120);
  const targetCarbs = Math.round(client.target_carbs ?? 220);
  const targetFat = Math.round(client.target_fat ?? 65);

  const remainingTargets = {
    calories: Math.max(0, targetCalories - consumedCalories),
    protein: Math.max(0, targetProtein - consumedProtein),
    carbs: Math.max(0, targetCarbs - consumedCarbs),
    fat: Math.max(0, targetFat - consumedFat),
  };

  const mealShare = computeMealShareBudget(mealType, remainingTargets);

  // Bugün yenilen öğün isimleri (tekrar önerilmemesi için — PII ve danışan adı maskelenir)
  const eatenTodayNames = [
    ...new Set(
      todayMeals
        .map((m) =>
          scrubClientNameFromText(
            scrubFreeTextPii(m.dish_name, 100),
            client.full_name
          )
        )
        .filter((n): n is string => Boolean(n && n.length > 0))
    ),
  ].slice(0, 8);

  // Antropometrik RDA'ya göre bugünkü en düşük 3 mikro besin açığı (Sodyum üst sınır olduğundan hariç)
  const rda = calculateMicronutrientRDA(client);
  const dailyMicros = sumDailyMicronutrients(
    todayMeals.map((m) => m.estimated_micronutrients)
  );

  const deficitCandidates: MealSuggestionDeficitItem[] = ALL_MICRONUTRIENT_KEYS
    .filter((key) => !MICRONUTRIENT_EDUCATION[key].isUpperLimit)
    .map((key) => {
      const edu = MICRONUTRIENT_EDUCATION[key];
      const intake = Math.round(dailyMicros[key] * 10) / 10;
      const target = rda[key];
      const percent = target > 0 ? Math.round((intake / target) * 100) : 100;
      return {
        key,
        label: edu.label,
        unit: edu.unit,
        intake,
        target,
        percent,
      };
    })
    .sort((a, b) => a.percent - b.percent);

  const lowestMicronutrients = deficitCandidates.slice(0, 3);
  const activeAllergies = normalizeStringArray(client.allergies);
  const activeDietaryTags = normalizeStringArray(client.dietary_tags);
  const sanitizedFocusNote = scrubClientNameFromText(
    scrubFreeTextPii(client.weekly_focus_note, 260),
    client.full_name
  );

  const systemInstruction = [
    "Sen bir Klinik Beslenme Karar Destek Sistemi (CDSS) için çalışan, alerji-duyarlı ve kişiselleştirilmiş Türk mutfağı beslenme planlama asistanısın.",
    "Görevin: Verilen anonim canlı beslenme verilerine göre, birbirinden farklı yaklaşımlara sahip (1. yüksek proteinli ızgara/fırın ana tabak, 2. baklagil/tahıl tabanlı doyurucu tencere veya kase yemeği, 3. 10 dakikada hazırlanan pratik/hafif alternatif + 4. ekstra güvenli yedek seçenek) TAM 4 özgün ve uygulanabilir Türk mutfağı öğün adayı üretmektir.",
    "KRİTİK GÜVENLİK VE KİŞİSELLEŞTİRME KURALLARI:",
    "1. KESİNLİKLE yasaklı alerjenlerden veya bunların gizli türevlerinden (ör. laktoz/süt varsa yoğurt/peynir/ayran/tereyağı/krema; gluten varsa ekmek/bulgur/makarna/un/lavaş/soya sosu; susam varsa tahin/humus; vegan ise tüm hayvansal ürünler ve bal; özel yazılan her alerjen dahil) HİÇBİRİNİ başlıkta, malzeme listesinde veya hazırlanış notunda KULLANMA.",
    "2. Alerjiye takılabilecek 'glutensiz ekmek' veya 'laktozsuz yoğurt' gibi riskli ifadeler yerine doğal olarak güvenli bütün besinler seç.",
    "3. Her öneride malzeme listesi net gramaj/ev ölçüsüyle (ör. '180 g ızgara hindi göğsü', '1 su bardağı haşlanmış yeşil mercimek', '100 g taze ıspanak') yazılmalıdır.",
    "4. Her öneride en düşük kalan 3 mikro besin açığından EN AZ İKİSİNİ doğrudan destekleyen somut malzemeler kullan ve bunları `target_micronutrients` dizisinde belirt.",
    "5. `why_it_fits` alanına (1–2 cümle) danışanın gerçek sayısal verilerine doğrudan atıf yapan klinik gerekçe yaz (ör. 'Kalan 152g protein ihtiyacınızın 44g'ını karşılarken, %9'da kalan lif ve %16'da kalan folat açığınızı yeşil mercimek ve ıspanakla destekler.'). Genel geçer/klişe ifadeler yazma.",
    "6. Bugün daha önce yenilen öğünleri ASLA tekrar önerme. Tıbbi tanı koyma veya takviye/ilaç reçetesi önerme.",
  ].join("\n");

  const basePromptLines = [
    `Seçilen Öğün Zamanı: ${mealType} — ${mealShare.shareLabel}`,
    `Bu Tek Öğün İçin Hedeflenen Gerçekçi Pay: ${mealShare.kcalMin}–${mealShare.kcalMax} kcal | ~${mealShare.proteinTarget}g Protein | ~${mealShare.carbsTarget}g Karbonhidrat | ~${mealShare.fatTarget}g Yağ`,
    `Bugün Kalan Toplam Günlük Bütçe (tüm gün için): ${remainingTargets.calories} kcal | Protein ${remainingTargets.protein}g | Karbonhidrat ${remainingTargets.carbs}g | Yağ ${remainingTargets.fat}g`,
    `Bugün En Düşük Kalan 3 Mikro Besin Açığı: ${lowestMicronutrients
      .map((m) => `${m.label} (%${m.percent}, ${m.intake}/${m.target} ${m.unit})`)
      .join(" | ")}`,
    `Ana Klinik Hedef: ${client.primary_goal ?? "Dengeli ve Sağlıklı Beslenme"}`,
    activeAllergies.length > 0
      ? `KESİN YASAKLI ALERJENLER (ASLA İÇERMEMELİ): ${activeAllergies.join(", ")}`
      : "Kayıtlı kesin alerji yok.",
    activeDietaryTags.length > 0
      ? `Beslenme Tercihi / Klinik Hassasiyetler: ${activeDietaryTags.join(", ")}`
      : "Özel beslenme kısıtı yok.",
    sanitizedFocusNote
      ? `Diyetisyenin Haftalık Odak Notu: ${sanitizedFocusNote}`
      : "Haftalık özel odak notu girilmemiş.",
    eatenTodayNames.length > 0
      ? `Bugün Zaten Yenilen Öğünler (TEKRAR ÖNERME): ${eatenTodayNames.join(" | ")}`
      : "Bugün henüz kaydedilmiş öğün yok.",
    "Yalnızca istenen JSON şemasında 4 farklı yaklaşımda, ölçülü malzemeli ve bu danışanın sayısal verilerine özel Türk mutfağı öğün adayı üret.",
  ];

  const geminiModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  const firstCall = await callGeminiSuggestions({
    geminiApiKey,
    geminiModel,
    systemInstruction,
    userPrompt: basePromptLines.join("\n"),
    isDev,
    tag: "primary",
  });

  if (!firstCall.ok) {
    return NextResponse.json(
      {
        error: firstCall.error,
        model: geminiModel,
        ...(firstCall.upstreamStatus
          ? { upstream_status: firstCall.upstreamStatus }
          : {}),
        ...(!IS_PROD && firstCall.details ? { details: firstCall.details } : {}),
      },
      { status: firstCall.status, headers: NO_STORE_HEADERS }
    );
  }

  // 2. KATMAN: Deterministik Sunucu Alerjen & Beslenme Kısıtı Kalkanı
  const firstFiltered = filterSafeMealSuggestions(
    firstCall.suggestions,
    activeAllergies,
    activeDietaryTags
  );

  let safeSuggestions = [...firstFiltered.safeSuggestions];
  let totalBlockedCount = firstFiltered.blockedCount;

  // Eğer deterministik alerjen filtresi yüzünden 3'ten az güvenli öneri kaldıysa
  // ve Vercel 60sn sınırını aşmamak için süre bütçesi (<40sn) elveriyorsa
  // en fazla 1 ek tamamlama denemesi yap.
  if (
    safeSuggestions.length < 3 &&
    firstFiltered.blockedCount > 0 &&
    performance.now() - requestStartMs < TOP_UP_TIME_BUDGET_MS
  ) {
    const missingCount = 3 - safeSuggestions.length;
    const blockedTerms = [
      ...new Set(firstFiltered.blockedReasons.map((r) => r.matchedTerm)),
    ];
    const existingNames = safeSuggestions.map((s) => s.dish_name);

    const topUpPrompt = [
      ...basePromptLines.slice(0, -1),
      `ÖNCEKİ DENEMEDE GÜVENLİK FİLTRESİNE TAKILAN BİLEŞENLER (KESİNLİKLE KULLANMA): ${blockedTerms.join(", ")}`,
      existingNames.length > 0
        ? `HALİHAZIRDA SEÇİLEN ÖNERİLER (TEKRAR ETME): ${existingNames.join(" | ")}`
        : "",
      `Bu kısıtlara %100 uyarak TAM ${missingCount + 1} adet yeni, tamamen güvenli ve farklı öğün adayı üret.`,
    ]
      .filter(Boolean)
      .join("\n");

    const topUpCall = await callGeminiSuggestions({
      geminiApiKey,
      geminiModel,
      systemInstruction,
      userPrompt: topUpPrompt,
      isDev,
      tag: "allergen-topup",
    });

    if (topUpCall.ok) {
      const topUpFiltered = filterSafeMealSuggestions(
        topUpCall.suggestions,
        activeAllergies,
        activeDietaryTags
      );
      totalBlockedCount += topUpFiltered.blockedCount;

      const seenNames = new Set(
        safeSuggestions.map((s) => normalizeTurkishText(s.dish_name))
      );
      for (const candidate of topUpFiltered.safeSuggestions) {
        const key = normalizeTurkishText(candidate.dish_name);
        if (!seenNames.has(key)) {
          seenNames.add(key);
          safeSuggestions.push(candidate);
        }
      }
    }
  }

  safeSuggestions = safeSuggestions.slice(0, 3);

  const emptySafeMessage =
    safeSuggestions.length === 0
      ? "Alerji ve beslenme kısıtlarınız kapsamında otomatik adayların tamamı güvenlik filtresine takıldı. Risk almamak adına diyetisyeninizle özel menü planlayın."
      : null;

  const responsePayload: MealSuggestionsResponse = {
    meal_type: mealType,
    suggestions: safeSuggestions,
    blocked_count: totalBlockedCount,
    active_allergies: activeAllergies,
    active_dietary_tags: activeDietaryTags,
    active_shield_rules: firstFiltered.activeRulesSummary,
    remaining_targets: remainingTargets,
    lowest_micronutrients: lowestMicronutrients,
    empty_safe_message: emptySafeMessage,
  };

  return NextResponse.json(responsePayload, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
