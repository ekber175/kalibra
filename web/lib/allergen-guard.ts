/**
 * Deterministik Alerjen & Beslenme Kısıtı Kalkanı (Sunucu Tarafı Güvenlik Katmanı)
 *
 * Yapay zeka çıktıları tek başına güvenilir kabul edilmez; her önerinin başlığı,
 * malzeme listesi ve not/tarif metni Türkçe karakter normalizasyonu ile katı
 * yasaklı bileşen sözlüklerinden geçirilir. Tek bir eşleşme dahi yakalanırsa
 * aday tamamen elenir.
 */

export type MealSuggestionCandidate = {
  dish_name: string;
  portion_label?: string | null;
  ingredients: string[];
  preparation_note?: string | null;
  target_micronutrients?: string[];
  estimated_calories: number;
  protein: number;
  carbs: number;
  fat: number;
  why_it_fits?: string | null;
};

export type AllergenRule = {
  sourceLabel: string;
  term: string;
  exactWordOnly?: boolean;
};

export type FilteredMealSuggestionsResult<T extends MealSuggestionCandidate> = {
  safeSuggestions: T[];
  blockedCount: number;
  blockedReasons: Array<{
    dish_name: string;
    matchedRule: string;
    matchedTerm: string;
  }>;
  activeRulesSummary: string[];
};

// Kısa (<=3 harfli) hassas kökler için yanlış pozitifleri önleyen kontrollü
// Türkçe çekim/yapım eki listesi (ör. "sutsuz" ve "etsiz" hariç tutulur).
const SAFE_SHORT_EXACT_STEMS: Record<string, readonly string[]> = {
  un: ["un", "unu", "unun", "una", "unlu", "undan", "unla", "unlar"],
  et: ["et", "eti", "etin", "ete", "etli", "etten", "etinden", "etle", "etiyle", "etini", "etler"],
  ton: ["ton", "tonu", "tonun", "tonlu", "tonla"],
  lor: ["lor", "loru", "lorun", "lorlu", "lorla", "lordan"],
  bal: ["bal", "bali", "balin", "bala", "balli", "baldan", "balla"],
  sut: ["sut", "sutu", "sutun", "sute", "sutlu", "sutten", "sutle", "sutunu", "sutunden"],
};

// Serbest girilen 3 harfli özel alerjiler (ör. "muz", "nar", "dut", "cay") için
// kontrollü Türkçe ek deseni (alakasız kelimelerle çakışmayı önler).
const SHORT_CUSTOM_SUFFIX_PATTERN =
  "(?:lu|li|la|le|luk|lik|lar|ler|dan|den|tan|ten|in|un|i|u|a|e|yi|yu|ya|ye|ini|unu|ina|una|si|su|sini|sunu|im|um)?";

const DAIRY_TERMS = [
  "sut",
  "yogurt",
  "peynir",
  "kasar",
  "lor",
  "kefir",
  "ayran",
  "cacik",
  "krema",
  "tereyag",
  "tereyagi",
  "kaymak",
  "labne",
  "mozzarella",
  "parmesan",
  "ricotta",
  "whey",
  "kazein",
  "sut tozu",
  "cheddar",
  "tulum",
  "hellim",
  "ezine",
  "beyaz peynir",
  "suzme yogurt",
  "mascarpone",
  "besamel",
] as const;

const GLUTEN_TERMS = [
  "bugday",
  "arpa",
  "cavdar",
  "un",
  "ekmek",
  "makarna",
  "bulgur",
  "irmik",
  "eriste",
  "kuskus",
  "sehriye",
  "borek",
  "pide",
  "lavas",
  "simit",
  "galeta",
  "kraker",
  "yufka",
  "tarhana",
  "soya sosu",
  "seitan",
  "spagetti",
  "penne",
  "lazanya",
  "manti",
  "gozleme",
  "bazlama",
  "sandvic",
  "tost",
] as const;

const NUT_TERMS = [
  "fistik",
  "findik",
  "ceviz",
  "badem",
  "kaju",
  "antep",
  "pikan",
  "kestane",
  "fistik ezmesi",
  "badem sutu",
  "yer fistigi",
  "cam fistigi",
  "kuruyemis",
  "pesto",
  "marzipan",
  "pralin",
] as const;

const EGG_TERMS = [
  "yumurta",
  "omlet",
  "menemen",
  "mayonez",
  "sahanda",
  "cilbir",
  "frittata",
  "pose yumurta",
] as const;

const SEAFOOD_TERMS = [
  "balik",
  "somon",
  "ton",
  "levrek",
  "cipura",
  "hamsi",
  "istavrit",
  "karides",
  "kalamar",
  "midye",
  "ahtapot",
  "sardalya",
  "uskumru",
  "alabalik",
  "palamut",
  "lufer",
  "mezgit",
  "barbunya baligi",
  "deniz urun",
  "surimi",
  "istiridye",
] as const;

const SOY_TERMS = [
  "soya",
  "tofu",
  "edamame",
  "tempeh",
  "miso",
  "soya sosu",
  "soya sutu",
] as const;

const SESAME_TERMS = [
  "susam",
  "tahin",
  "helva",
  "humus",
  "tahini",
  "susam yagi",
] as const;

const MEAT_POULTRY_TERMS = [
  "et",
  "kiyma",
  "dana",
  "kuzu",
  "kofte",
  "biftek",
  "antrikot",
  "bonfile",
  "kusbasi",
  "sucuk",
  "salam",
  "sosis",
  "pastirma",
  "kavurma",
  "tavuk",
  "hindi",
  "ordek",
  "kaz",
  "jambon",
  "bacon",
  "kebap",
  "doner",
  "iskender",
  "ciger",
  "kokorec",
  "jelatin",
  "piliç",
  "pilic",
  "kemik suyu",
  "ilik suyu",
  "ilikli kemik suyu",
  "kuyruk yagi",
  "ic yagi",
] as const;

const HONEY_TERMS = ["bal", "propolis", "ari sutu"] as const;

/**
 * Türkçe karakterleri (`ı/i, İ/i, ş/s, ğ/g, ü/u, ö/o, ç/c`) ASCII tabana
 * indirger, noktalama işaretlerini boşlukla değiştirir ve boşlukları sıkıştırır.
 */
export function normalizeTurkishText(input: string): string {
  if (!input) return "";
  return input
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .replace(/Ş/g, "s")
    .replace(/ş/g, "s")
    .replace(/Ğ/g, "g")
    .replace(/ğ/g, "g")
    .replace(/Ü/g, "u")
    .replace(/ü/g, "u")
    .replace(/Ö/g, "o")
    .replace(/ö/g, "o")
    .replace(/Ç/g, "c")
    .replace(/ç/g, "c")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Türkçe ünsüz yumuşaması (k→ğ/g, p→b, t→d) yaşayan besin adları için
 * yumuşamış kök varyantlarını üretir (ör. ekmek→ekmeg, balik→balig,
 * findik→findig, fistik→fistig, cilek→cileg, tavuk→tavug, yogurt→yogurd).
 */
function buildSoftenedVariants(normalizedTerm: string): string[] {
  const variants: string[] = [];
  if (normalizedTerm.length <= 3) return variants;

  const words = normalizedTerm.split(" ");
  const lastWord = words[words.length - 1] ?? "";
  if (lastWord.length <= 3) return variants;

  const prefix = words.length > 1 ? `${words.slice(0, -1).join(" ")} ` : "";

  if (lastWord.endsWith("k")) {
    variants.push(`${prefix}${lastWord.slice(0, -1)}g`);
  } else if (lastWord.endsWith("p")) {
    variants.push(`${prefix}${lastWord.slice(0, -1)}b`);
  } else if (
    lastWord === "yogurt" ||
    lastWord.endsWith("urt") ||
    lastWord.endsWith("ut") ||
    lastWord === "simit"
  ) {
    variants.push(`${prefix}${lastWord.slice(0, -1)}d`);
  }

  return variants;
}

function addTerms(
  rules: AllergenRule[],
  seen: Set<string>,
  sourceLabel: string,
  terms: readonly string[]
) {
  for (const rawTerm of terms) {
    const normalized = normalizeTurkishText(rawTerm);
    if (!normalized) continue;

    const expanded = [normalized, ...buildSoftenedVariants(normalized)];
    for (const term of expanded) {
      const dedupeKey = `${sourceLabel}|${term}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      rules.push({
        sourceLabel,
        term,
        exactWordOnly: term.length <= 3,
      });
    }
  }
}

/**
 * Danışanın `allergies` ve `dietary_tags` dizilerinden deterministik kural
 * listesini oluşturur.
 */
export function buildAllergenRules(
  allergies?: readonly string[] | null,
  dietaryTags?: readonly string[] | null
): { rules: AllergenRule[]; activeRulesSummary: string[] } {
  const rules: AllergenRule[] = [];
  const seen = new Set<string>();
  const summarySet = new Set<string>();

  for (const rawAllergy of allergies ?? []) {
    if (typeof rawAllergy !== "string" || !rawAllergy.trim()) continue;
    const label = rawAllergy.trim();
    const norm = normalizeTurkishText(label);
    if (!norm) continue;
    summarySet.add(label);

    let matchedPreset = false;

    if (
      norm.includes("laktoz") ||
      norm.includes("sut") ||
      norm.includes("dairy") ||
      norm.includes("kazein")
    ) {
      addTerms(rules, seen, label, DAIRY_TERMS);
      matchedPreset = true;
    }

    if (
      norm.includes("gluten") ||
      norm.includes("colyak") ||
      norm.includes("bugday")
    ) {
      addTerms(rules, seen, label, GLUTEN_TERMS);
      matchedPreset = true;
    }

    if (
      norm.includes("kuruyemis") ||
      norm.includes("fistik") ||
      norm.includes("findik") ||
      norm.includes("ceviz") ||
      norm.includes("badem") ||
      norm.includes("nut")
    ) {
      addTerms(rules, seen, label, NUT_TERMS);
      matchedPreset = true;
    }

    if (norm.includes("yumurta") || norm.includes("egg")) {
      addTerms(rules, seen, label, EGG_TERMS);
      matchedPreset = true;
    }

    if (
      norm.includes("deniz") ||
      norm.includes("balik") ||
      norm.includes("seafood") ||
      norm.includes("kabuklu")
    ) {
      addTerms(rules, seen, label, SEAFOOD_TERMS);
      matchedPreset = true;
    }

    if (norm.includes("soya") || norm.includes("soy")) {
      addTerms(rules, seen, label, SOY_TERMS);
      matchedPreset = true;
    }

    if (norm.includes("susam") || norm.includes("tahin") || norm.includes("sesame")) {
      addTerms(rules, seen, label, SESAME_TERMS);
      matchedPreset = true;
    }

    // Serbest metinle eklenen özel alerjiler (ör. "Kivi", "Çilek", "Domates")
    // veya kategori parçaları her zaman birebir kurala eklenir.
    if (!matchedPreset) {
      const parts = label
        .split(/[,/;]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      addTerms(rules, seen, label, parts.length > 0 ? parts : [label]);
    } else {
      const parts = label
        .split(/[,/;]+/)
        .map((p) => p.trim())
        .filter((p) => normalizeTurkishText(p).length >= 3);
      addTerms(rules, seen, label, parts);
    }
  }

  for (const rawTag of dietaryTags ?? []) {
    if (typeof rawTag !== "string" || !rawTag.trim()) continue;
    const label = rawTag.trim();
    const norm = normalizeTurkishText(label);
    if (!norm) continue;

    if (norm.includes("vegan")) {
      summarySet.add("Vegan");
      addTerms(rules, seen, "Vegan", MEAT_POULTRY_TERMS);
      addTerms(rules, seen, "Vegan", SEAFOOD_TERMS);
      addTerms(rules, seen, "Vegan", DAIRY_TERMS);
      addTerms(rules, seen, "Vegan", EGG_TERMS);
      addTerms(rules, seen, "Vegan", HONEY_TERMS);
    } else if (norm.includes("vejetaryen") || norm.includes("vegetarian")) {
      summarySet.add("Vejetaryen");
      addTerms(rules, seen, "Vejetaryen", MEAT_POULTRY_TERMS);
      addTerms(rules, seen, "Vejetaryen", SEAFOOD_TERMS);
    }
  }

  return { rules, activeRulesSummary: [...summarySet] };
}

function textMatchesRule(normalizedText: string, rule: AllergenRule): boolean {
  if (!normalizedText || !rule.term) return false;

  const padded = ` ${normalizedText} `;
  const customStems = SAFE_SHORT_EXACT_STEMS[rule.term];
  if (customStems) {
    return customStems.some((stem) => padded.includes(` ${stem} `));
  }

  if (rule.exactWordOnly) {
    // 1-2 harfli terimler tam kelime eşleşmesi ister; 3 harfli özel alerjiler
    // (ör. "muz", "nar", "dut") Türkçe yapım/çekim ekleriyle (muzlu, narlı, dutlu)
    // ve yumuşama varyantlarıyla (dudu) birlikte yakalanır.
    if (rule.term.length === 3) {
      const stems = [escapeRegex(rule.term)];
      if (rule.term.endsWith("t")) {
        stems.push(escapeRegex(`${rule.term.slice(0, -1)}d`));
      } else if (rule.term.endsWith("k")) {
        stems.push(escapeRegex(`${rule.term.slice(0, -1)}g`));
      } else if (rule.term.endsWith("p")) {
        stems.push(escapeRegex(`${rule.term.slice(0, -1)}b`));
      }
      const shortInflectedRegex = new RegExp(
        `(^|\\s)(?:${stems.join("|")})${SHORT_CUSTOM_SUFFIX_PATTERN}(?=\\s|$)`
      );
      return shortInflectedRegex.test(normalizedText);
    }

    const exactRegex = new RegExp(`(^|\\s)${escapeRegex(rule.term)}(\\s|$)`);
    return exactRegex.test(normalizedText);
  }

  // Türkçe yapım/çekim eklerini (ör. "yogurtlu", "kivili", "peynirli", "bulgurlu")
  // yakalamak için kelime başı eşleşmesi kullanılır.
  const prefixRegex = new RegExp(`(^|\\s)${escapeRegex(rule.term)}`);
  return prefixRegex.test(normalizedText);
}

/**
 * Aday öğün önerilerini deterministik alerjen ve beslenme kısıtı filtresinden
 * geçirir. Başlık, malzeme listesi ve not/tarif metninde tek bir yasaklı
 * eşleşme bile bulunursa o öneri tamamen elenir.
 */
export function filterSafeMealSuggestions<T extends MealSuggestionCandidate>(
  suggestions: readonly T[],
  allergies?: readonly string[] | null,
  dietaryTags?: readonly string[] | null
): FilteredMealSuggestionsResult<T> {
  const { rules, activeRulesSummary } = buildAllergenRules(
    allergies,
    dietaryTags
  );

  if (!Array.isArray(suggestions) || suggestions.length === 0) {
    return {
      safeSuggestions: [],
      blockedCount: 0,
      blockedReasons: [],
      activeRulesSummary,
    };
  }

  if (rules.length === 0) {
    return {
      safeSuggestions: [...suggestions],
      blockedCount: 0,
      blockedReasons: [],
      activeRulesSummary,
    };
  }

  const safeSuggestions: T[] = [];
  const blockedReasons: Array<{
    dish_name: string;
    matchedRule: string;
    matchedTerm: string;
  }> = [];

  for (const candidate of suggestions) {
    // `why_it_fits` açıklama metni hariç tutulur; böylece model
    // "yoğurt içermez" gibi güvenli açıklama yazdığında false-positive eleme olmaz.
    // Başlık, porsiyon, malzeme listesi ve tarif/hazırlanış notu eksiksiz taranır.
    const combinedRaw = [
      candidate.dish_name,
      candidate.portion_label ?? "",
      ...(Array.isArray(candidate.ingredients) ? candidate.ingredients : []),
      candidate.preparation_note ?? "",
    ].join(" ");

    const normalizedCorpus = normalizeTurkishText(combinedRaw);
    const violation = rules.find((rule) =>
      textMatchesRule(normalizedCorpus, rule)
    );

    if (violation) {
      blockedReasons.push({
        dish_name: candidate.dish_name,
        matchedRule: violation.sourceLabel,
        matchedTerm: violation.term,
      });
    } else {
      safeSuggestions.push(candidate);
    }
  }

  return {
    safeSuggestions,
    blockedCount: blockedReasons.length,
    blockedReasons,
    activeRulesSummary,
  };
}
