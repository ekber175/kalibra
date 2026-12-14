import type {
  ActivityLevel,
  BiologicalSex,
  EstimatedMicronutrients,
  PartialEstimatedMicronutrients,
} from "@/lib/types";

export type MicronutrientKey = keyof EstimatedMicronutrients;
export type MicronutrientUnit = "mg" | "g" | "mcg";
export type MicronutrientCategory = "minerals" | "vitamins_fiber";

export const MINERAL_KEYS: readonly MicronutrientKey[] = [
  "magnesium_mg",
  "iron_mg",
  "potassium_mg",
  "calcium_mg",
  "zinc_mg",
  "sodium_mg",
] as const;

export const VITAMIN_FIBER_KEYS: readonly MicronutrientKey[] = [
  "fiber_g",
  "vitamin_c_mg",
  "vitamin_b12_mcg",
  "folate_mcg",
] as const;

export const ALL_MICRONUTRIENT_KEYS: readonly MicronutrientKey[] = [
  ...MINERAL_KEYS,
  ...VITAMIN_FIBER_KEYS,
] as const;

export type AnthropometricProfile = {
  weight_kg?: number | null;
  height_cm?: number | null;
  age?: number | null;
  biological_sex?: BiologicalSex | string | null;
  activity_level?: ActivityLevel | string | null;
};

export type MicronutrientRDA = EstimatedMicronutrients & {
  estimatedTdeeKcal: number | null;
  usedDefaultProfile: boolean;
};

export type MicronutrientEducationEntry = {
  key: MicronutrientKey;
  category: MicronutrientCategory;
  label: string;
  unit: MicronutrientUnit;
  /** True olduğunda hedef günlük üst sınır (CDRR / UL) olarak yorumlanır (ör. Sodyum). */
  isUpperLimit?: boolean;
  shortDescription: string;
  lowIntakeInfo: string;
  optimalIntakeInfo: string;
  foodSources: readonly string[];
  clinicalDisclaimer: string;
  biochemistryNote?: string;
};

export const CLINICAL_CDSS_DISCLAIMER =
  "Bu değerler öğün görseli/kaydı üzerinden yapay zeka destekli tahmini besin alımını gösterir ve tıbbi tanı koymaz. Kesin mikro besin eksikliği değerlendirmesi ve takviye kararları yalnızca klinik biyokimya (kan tahlili) sonuçları ile hekim/diyetisyen muayenesi doğrultusunda verilmelidir.";

/**
 * HITL öğün analizi / kalibrasyon görünümleri için zorunlu CDSS uyarısı.
 */
export const MEAL_ESTIMATE_CDSS_DISCLAIMER =
  "Yapay zeka besin değerleri tahmini besin alımıdır ve klinik karar destek (CDSS) amaçlıdır; sistem tıbbi tanı koymaz. Kesin değerlendirme ve takviye kararları için biyokimya (kan tahlili) sonuçları ile uzman diyetisyen/hekim görüşü gereklidir.";

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

function normalizeSex(sex?: string | null): BiologicalSex {
  if (!sex) return "other";
  const normalized = sex.trim().toLowerCase();
  if (
    normalized === "female" ||
    normalized === "kadın" ||
    normalized === "kadin" ||
    normalized === "f"
  ) {
    return "female";
  }
  if (
    normalized === "male" ||
    normalized === "erkek" ||
    normalized === "m"
  ) {
    return "male";
  }
  return "other";
}

function normalizeActivity(level?: string | null): ActivityLevel {
  if (!level) return "moderate";
  const normalized = level.trim().toLowerCase();
  if (normalized in ACTIVITY_MULTIPLIERS) {
    return normalized as ActivityLevel;
  }
  if (normalized === "sedanter" || normalized === "dusuk") return "sedentary";
  if (normalized === "hafif") return "light";
  if (normalized === "orta") return "moderate";
  if (normalized === "aktif" || normalized === "yuksek") return "active";
  if (normalized === "cok_aktif" || normalized === "sporcu") {
    return "very_active";
  }
  return "moderate";
}

function estimateTdee(
  weightKg: number | null,
  heightCm: number | null,
  age: number | null,
  sex: BiologicalSex,
  activity: ActivityLevel
): number | null {
  if (
    weightKg === null ||
    heightCm === null ||
    age === null ||
    weightKg <= 0 ||
    heightCm <= 0 ||
    age <= 0
  ) {
    return null;
  }

  // Mifflin-St Jeor denklemi
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  const bmr =
    sex === "male" ? base + 5 : sex === "female" ? base - 161 : base - 78;

  return Math.max(1200, Math.round(bmr * ACTIVITY_MULTIPLIERS[activity]));
}

/**
 * Danışanın antropometrik profiline (yaş, cinsiyet, kilo, boy, aktivite) göre
 * 10 klinik mikro besin göstergesi (6 Mineral + 4 Vitamin & Lif) için kanıta
 * dayalı günlük referans alım (RDA / AI / CDRR) hedeflerini hesaplar.
 * Eksik alanlarda güvenli yetişkin referans değerlerine düşer.
 */
export function calculateMicronutrientRDA(
  profile?: AnthropometricProfile | null
): MicronutrientRDA {
  const weightKg =
    typeof profile?.weight_kg === "number" && Number.isFinite(profile.weight_kg)
      ? profile.weight_kg
      : null;
  const heightCm =
    typeof profile?.height_cm === "number" && Number.isFinite(profile.height_cm)
      ? profile.height_cm
      : null;
  const age =
    typeof profile?.age === "number" && Number.isFinite(profile.age)
      ? profile.age
      : null;

  const sex = normalizeSex(profile?.biological_sex);
  const activity = normalizeActivity(profile?.activity_level);
  const resolvedAge = age ?? 30;
  const usedDefaultProfile =
    weightKg === null || heightCm === null || age === null || sex === "other";

  // 1. Magnezyum (NIH/IOM & TÜBER RDA)
  let magnesium = 360;
  if (sex === "male") {
    if (resolvedAge < 19) magnesium = 410;
    else if (resolvedAge <= 30) magnesium = 400;
    else magnesium = 420;
  } else if (sex === "female") {
    if (resolvedAge < 19) magnesium = 360;
    else if (resolvedAge <= 30) magnesium = 310;
    else magnesium = 320;
  }
  if (activity === "active" || activity === "very_active") {
    magnesium = Math.round(magnesium * 1.1);
  }

  // 2. Demir (NIH/IOM & TÜBER RDA)
  let iron = 13;
  if (sex === "male") {
    iron = resolvedAge < 19 ? 11 : 8;
  } else if (sex === "female") {
    if (resolvedAge < 19) iron = 15;
    else if (resolvedAge <= 50) iron = 18;
    else iron = 8;
  }
  if (activity === "very_active") {
    iron = Math.round(iron * 1.15);
  }

  // 3. Potasyum (NASEM 2019 AI + aktivite ter kaybı ayarı)
  let potassium = 3000;
  if (sex === "male") {
    potassium = resolvedAge < 19 ? 3000 : 3400;
  } else if (sex === "female") {
    potassium = resolvedAge < 19 ? 2300 : 2600;
  }
  if (activity === "moderate") {
    potassium += 200;
  } else if (activity === "active" || activity === "very_active") {
    potassium += 400;
  }

  // 4. Kalsiyum (NIH/IOM & TÜBER RDA)
  let calcium = 1000;
  if (resolvedAge < 19) {
    calcium = 1300;
  } else if (resolvedAge > 70) {
    calcium = 1200;
  } else if (resolvedAge >= 51) {
    calcium = sex === "female" ? 1200 : sex === "male" ? 1000 : 1100;
  }
  if (activity === "very_active" && calcium < 1200) {
    calcium += 100;
  }

  // 5. Çinko (NIH/IOM & TÜBER RDA)
  let zinc = 9.5;
  if (sex === "male") {
    zinc = 11;
  } else if (sex === "female") {
    zinc = resolvedAge < 19 ? 9 : 8;
  }
  if (activity === "active" || activity === "very_active") {
    zinc = Math.round((zinc + 1) * 10) / 10;
  }

  // 6. Sodyum (WHO 2000 mg & NASEM CDRR 2300 mg üst sınır)
  let sodium = 2300;
  if (resolvedAge >= 51 || activity === "sedentary") {
    sodium = 2000;
  } else if (activity === "very_active") {
    sodium = 2500;
  }

  // 7. Diyet Lifi (14 g / 1000 kcal TDEE veya yaş/cinsiyet AI)
  const estimatedTdeeKcal = estimateTdee(
    weightKg,
    heightCm,
    age,
    sex,
    activity
  );

  let fiber: number;
  if (estimatedTdeeKcal !== null) {
    fiber = Math.round((estimatedTdeeKcal / 1000) * 14);
    fiber = Math.min(45, Math.max(20, fiber));
  } else if (sex === "male") {
    fiber = resolvedAge >= 51 ? 30 : 38;
  } else if (sex === "female") {
    fiber = resolvedAge >= 51 ? 21 : 25;
  } else {
    fiber = 28;
  }

  // 8. C Vitamini (NIH/IOM & TÜBER RDA + yoğun egzersiz oksidatif desteği)
  let vitaminC = 85;
  if (sex === "male") {
    vitaminC = resolvedAge < 19 ? 75 : 90;
  } else if (sex === "female") {
    vitaminC = resolvedAge < 19 ? 65 : 75;
  }
  if (activity === "active" || activity === "very_active") {
    vitaminC += 15;
  }

  // 9. B12 Vitamini (NIH/IOM & TÜBER yetişkin RDA: 2.4 mcg)
  const vitaminB12 =
    activity === "very_active" || (weightKg !== null && weightKg >= 95)
      ? 2.6
      : 2.4;

  // 10. Folat / B9 (NIH/IOM & TÜBER yetişkin RDA: 400 mcg DFE)
  const folate = 400;

  return {
    magnesium_mg: magnesium,
    iron_mg: iron,
    potassium_mg: potassium,
    calcium_mg: calcium,
    zinc_mg: zinc,
    sodium_mg: sodium,
    fiber_g: fiber,
    vitamin_c_mg: vitaminC,
    vitamin_b12_mcg: vitaminB12,
    folate_mcg: folate,
    estimatedTdeeKcal,
    usedDefaultProfile,
  };
}

function toFiniteNonNegative(value: unknown): number {
  const num =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export const ZERO_MICRONUTRIENTS: EstimatedMicronutrients = {
  magnesium_mg: 0,
  iron_mg: 0,
  potassium_mg: 0,
  calcium_mg: 0,
  zinc_mg: 0,
  sodium_mg: 0,
  fiber_g: 0,
  vitamin_c_mg: 0,
  vitamin_b12_mcg: 0,
  folate_mcg: 0,
};

/**
 * Günlük mikro besin toplamı. Eski öğün kayıtlarında `estimated_micronutrients`
 * null, yalnızca eski 4 alanı taşıyan, eksik anahtarlı veya string sayılı
 * olabilir; eksik olan yeni 6 alan dahil tüm geçersiz değerler güvenle 0 kabul edilir.
 */
export function sumDailyMicronutrients(
  items: Array<PartialEstimatedMicronutrients | null | undefined>
): EstimatedMicronutrients {
  return items.reduce<EstimatedMicronutrients>(
    (acc, current) => {
      if (!current || typeof current !== "object" || Array.isArray(current)) {
        return acc;
      }
      const row = current as Record<string, unknown>;
      return {
        magnesium_mg: acc.magnesium_mg + toFiniteNonNegative(row.magnesium_mg),
        iron_mg: acc.iron_mg + toFiniteNonNegative(row.iron_mg),
        potassium_mg: acc.potassium_mg + toFiniteNonNegative(row.potassium_mg),
        calcium_mg: acc.calcium_mg + toFiniteNonNegative(row.calcium_mg),
        zinc_mg: acc.zinc_mg + toFiniteNonNegative(row.zinc_mg),
        sodium_mg: acc.sodium_mg + toFiniteNonNegative(row.sodium_mg),
        fiber_g: acc.fiber_g + toFiniteNonNegative(row.fiber_g),
        vitamin_c_mg: acc.vitamin_c_mg + toFiniteNonNegative(row.vitamin_c_mg),
        vitamin_b12_mcg:
          acc.vitamin_b12_mcg + toFiniteNonNegative(row.vitamin_b12_mcg),
        folate_mcg: acc.folate_mcg + toFiniteNonNegative(row.folate_mcg),
      };
    },
    { ...ZERO_MICRONUTRIENTS }
  );
}

/**
 * 10 klinik mikro besinin her biri için tıklanabilir bilgi kartında gösterilecek
 * kanıta dayalı, tanı koymayan Türkçe klinik bilgilendirme sözlüğü.
 */
export const MICRONUTRIENT_EDUCATION: Record<
  MicronutrientKey,
  MicronutrientEducationEntry
> = {
  magnesium_mg: {
    key: "magnesium_mg",
    category: "minerals",
    label: "Magnezyum",
    unit: "mg",
    shortDescription:
      "300'den fazla enzimatik reaksiyonda, enerji metabolizmasında ve kas-sinir iletiminde görev alan temel mineraldir.",
    lowIntakeInfo:
      "Diyetle magnezyum alımının uzun süre referans değerlerin altında kalması enerji metabolizması, nöromüsküler gevşeme ve glukoz regülasyonu süreçlerini olumsuz etkileyebilir. Öğünlere koyu yeşil yapraklı sebzeler, kabak çekirdeği, çiğ badem, tam tahıllar ve baklagiller eklemek günlük alımı doğal yoldan destekler.",
    optimalIntakeInfo:
      "Referans aralığa yakın magnezyum alımı; normal kas fonksiyonu, sinir sistemi dengesi, insülin duyarlılığı ve uyku kalitesi için fizyolojik destek sağlar. İşlenmemiş bitkisel besin çeşitliliği emilimi destekler.",
    foodSources: [
      "Kabak çekirdeği ve çiğ badem",
      "Ispanak, pazı gibi koyu yeşil yapraklılar",
      "Kuru fasulye, mercimek, nohut",
      "Yulaf, kinoa ve tam buğday ürünleri",
    ],
    clinicalDisclaimer: CLINICAL_CDSS_DISCLAIMER,
    biochemistryNote:
      "Serum magnezyum düzeyi vücut depolarının küçük bir kısmını yansıtır; klinik değerlendirme ve takviye gereksinimi mutlaka hekim tarafından belirlenmelidir.",
  },
  iron_mg: {
    key: "iron_mg",
    category: "minerals",
    label: "Demir",
    unit: "mg",
    shortDescription:
      "Hemoglobin sentezi, dokulara oksijen taşınması ve hücresel enerji üretimi için kritik bir eser elementtir.",
    lowIntakeInfo:
      "Tahmini diyet demir alımının sürekli hedefin altında seyretmesi, özellikle üreme çağındaki bireylerde ve dayanıklılık sporcularında demir depolarının azalmasına zemin hazırlayabilir. Bitkisel (non-hem) demir kaynaklarını C vitamini içeren besinlerle birlikte tüketmek ve öğünle eş zamanlı çay-kahve tüketimini sınırlamak emilimi artırır.",
    optimalIntakeInfo:
      "Yeterli demir alımı oksijen taşıma kapasitesini, bilişsel performansı, egzersiz dayanıklılığını ve bağışıklık yanıtını destekler. Hayvansal (hem) ve bitkisel (non-hem) kaynakların dengeli kombinasyonu biyoyararlanımı optimize eder.",
    foodSources: [
      "Yağsız kırmızı et, hindi ve yumurta",
      "Kırmızı/yeşil mercimek ve nohut",
      "Ispanak ve pekmez (ölçülü porsiyonda)",
      "C vitamini eşliğinde tüketilen tam tahıllar",
    ],
    clinicalDisclaimer:
      `${CLINICAL_CDSS_DISCLAIMER} Demir takviyesi asla yalnızca diyet tahminiyle başlanmamalı; serum ferritin, hemoglobin ve transferrin satürasyonu gibi biyokimya parametreleri hekim tarafından değerlendirilmelidir.`,
    biochemistryNote:
      "Demir takviyesi yalnızca diyet tahminiyle başlanmamalı; serum ferritin, hemoglobin, tam kan sayımı ve transferrin satürasyonu hekim tarafından değerlendirilmelidir.",
  },
  potassium_mg: {
    key: "potassium_mg",
    category: "minerals",
    label: "Potasyum",
    unit: "mg",
    shortDescription:
      "Hücre içi sıvı-elektrolit dengesi, kan basıncı regülasyonu ve normal kas kasılması için temel elektrolittir.",
    lowIntakeInfo:
      "Sebze, meyve ve baklagil tüketimi düşük öğün planlarında potasyum alımı referans değerlerin altında kalabilir; bu durum özellikle yüksek sodyumlu beslenmeyle birleştiğinde kan basıncı ve kas-elektrolit dengesini zorlayabilir.",
    optimalIntakeInfo:
      "Referans düzeyde potasyum alımı kalp-damar sağlığını, sodyum-potasyum dengesini ve egzersiz sonrası kas toparlanmasını destekler. Taze sebze ve meyveler en güvenli potasyum kaynaklarıdır.",
    foodSources: [
      "Avokado, muz ve kayısı",
      "Fırınlanmış patates ve tatlı patates",
      "Ispanak, brokoli ve domates",
      "Kuru baklagiller ve yoğurt",
    ],
    clinicalDisclaimer:
      `${CLINICAL_CDSS_DISCLAIMER} Kronik böbrek hastalığı veya elektrolit dengesini etkileyen ilaç kullanımında potasyum hedefleri mutlaka serum potasyum testi ve uzman hekim onayıyla uyarlanmalıdır.`,
    biochemistryNote:
      "Kronik böbrek hastalığı veya potasyum tutucu ilaç kullanımında hedefler mutlaka serum potasyum / eGFR sonuçları ve uzman hekim onayıyla uyarlanmalıdır.",
  },
  calcium_mg: {
    key: "calcium_mg",
    category: "minerals",
    label: "Kalsiyum",
    unit: "mg",
    shortDescription:
      "Kemik ve diş mineralizasyonu, kas kasılması, sinir iletimi ve damar tonusu için temel yapısal mineraldir.",
    lowIntakeInfo:
      "Süt ürünleri veya kalsiyumdan zengin bitkisel kaynakların yetersiz tüketilmesi uzun vadede kemik mineral yoğunluğu üzerinde olumsuz etki oluşturabilir; özellikle 50 yaş üzeri bireylerde ve yoğun antrenman yapanlarda D vitaminiyle birlikte izlenmelidir.",
    optimalIntakeInfo:
      "Günlük referans düzeye yakın kalsiyum alımı iskelet bütünlüğünü, normal kas-sinir fonksiyonunu ve enzimatik sinyal iletimini destekler. Gün içine yayılmış porsiyonlar emilim verimini artırır.",
    foodSources: [
      "Yoğurt, kefir ve az tuzlu peynirler",
      "Susam, tahin ve badem",
      "Brokoli, roka ve kara lahana",
      "Kılçıklı küçük balıklar (sardalya/hamsi) ve zenginleştirilmiş bitkisel sütler",
    ],
    clinicalDisclaimer: CLINICAL_CDSS_DISCLAIMER,
    biochemistryNote:
      "Kalsiyum dengesi D vitamini (25-OH-D), parathormon (PTH) ve albümin düzeltilmiş serum kalsiyum ile birlikte hekim tarafından değerlendirilmelidir.",
  },
  zinc_mg: {
    key: "zinc_mg",
    category: "minerals",
    label: "Çinko",
    unit: "mg",
    shortDescription:
      "Bağışıklık yanıtı, protein ve DNA sentezi, yara iyileşmesi ve antioksidan savunma için zorunlu eser elementtir.",
    lowIntakeInfo:
      "Düşük proteinli veya tamamen rafine tahıllara dayalı öğün düzenlerinde çinko alımı ve biyoyararlanımı azalabilir. Uzun süreli yetersiz alım bağışıklık direnci, doku onarımı ve tat alma hassasiyeti üzerinde olumsuz etki yaratabilir.",
    optimalIntakeInfo:
      "Referans düzeyde çinko alımı hücresel yenilenmeyi, immün fonksiyonu, hormon metabolizmasını ve cilt/saç dokusu bütünlüğünü destekler. Baklagil ve tahılların ıslatılıp fermente edilmesi fitat kaynaklı emilim engelini azaltır.",
    foodSources: [
      "Kabak çekirdeği, kaju ve susam",
      "Yağsız kırmızı et, hindi ve deniz ürünleri",
      "Nohut, mercimek ve kuru fasulye",
      "Yumurta ve tam tahıllı ekşi mayalı ekmek",
    ],
    clinicalDisclaimer: CLINICAL_CDSS_DISCLAIMER,
    biochemistryNote:
      "Yüksek doz kontrolsüz çinko takviyesi bakır emilimini baskılayabilir; eksiklik şüphesinde serum çinko ve klinik öykü hekimce değerlendirilmelidir.",
  },
  sodium_mg: {
    key: "sodium_mg",
    category: "minerals",
    label: "Sodyum",
    unit: "mg",
    isUpperLimit: true,
    shortDescription:
      "Hücre dışı sıvı hacmi ve sinir iletimi için gereklidir; ancak günlük referans değer üst sınır (CDRR/WHO limiti) olarak takip edilir.",
    lowIntakeInfo:
      "Sodyum alımının düzenli olarak günlük üst sınırın (2000–2300 mg) üzerinde seyretmesi kan basıncı artışı, sıvı retansiyonu ve kardiyovasküler yük riskini yükseltebilir. Öte yandan yoğun terleme veya çok kısıtlı diyetlerde aşırı düşük alım da elektrolit dengesizliğine yol açabilir.",
    optimalIntakeInfo:
      "Günlük üst sınırın altında ve potasyumla dengeli tutulan sodyum alımı normal kan basıncını, hücresel hidrasyonu ve damar sağlığını destekler. Baharatlar, limon ve taze otlarla lezzetlendirme ek tuz ihtiyacını azaltır.",
    foodSources: [
      "Gizli kaynaklar: salça, turşu, zeytin, hazır soslar ve işlenmiş etler",
      "Ekmek ve peynir çeşitleri (az tuzlu alternatifler tercih edilmeli)",
      "Dengeleyici yaklaşım: taze sebzeler, baharatlar, limon ve sarımsak",
    ],
    clinicalDisclaimer:
      `${CLINICAL_CDSS_DISCLAIMER} Hipertansiyon, kalp yetersizliği, böbrek hastalığı veya dayanıklılık sporu durumlarında bireysel sodyum limiti mutlaka hekim/diyetisyen tarafından belirlenmelidir.`,
    biochemistryNote:
      "Görsel analiz eklenen masa tuzunu ve gizli sos sodyumunu kesin ölçemez; kan basıncı ve serum sodyum/böbrek fonksiyonları hekimce takip edilmelidir.",
  },
  fiber_g: {
    key: "fiber_g",
    category: "vitamins_fiber",
    label: "Diyet Lifi",
    unit: "g",
    shortDescription:
      "Bağırsak mikrobiyotası, glisemik yanıt kontrolü, tokluk süresi ve lipid profili üzerinde kanıtlanmış etkilere sahip sindirilemeyen karbonhidratlardır.",
    lowIntakeInfo:
      "Diyet lifi alımının süreklilikle hedefin altında kalması öğün sonrası tokluk süresini kısaltabilir, glisemik dalgalanmaları artırabilir ve bağırsak hareketliliğini yavaşlatabilir. Lif alımını kademeli artırmak ve yeterli su tüketmek gastrointestinal konforu korur.",
    optimalIntakeInfo:
      "Çözünür (yulaf, elma, baklagil) ve çözünmez (tam tahıl, sebze kabukları) liflerin dengeli alımı kan şekeri dalgalanmalarını yumuşatır, LDL kolesterol yönetimine katkı sunar ve mikrobiyota çeşitliliğini destekler.",
    foodSources: [
      "Mercimek, nohut, barbunya ve kuru fasulye",
      "Yulaf ezmesi, chia ve keten tohumu",
      "Brokoli, enginar, havuç ve yeşillikler",
      "Kabuklu elma, armut ve orman meyveleri",
    ],
    clinicalDisclaimer: CLINICAL_CDSS_DISCLAIMER,
    biochemistryNote:
      "İnflamatuvar bağırsak hastalığı alevlenmeleri veya özel gastrointestinal protokollerde lif miktarı ve tipi uzman diyetisyen/hekimce bireyselleştirilmelidir.",
  },
  vitamin_c_mg: {
    key: "vitamin_c_mg",
    category: "vitamins_fiber",
    label: "C Vitamini",
    unit: "mg",
    shortDescription:
      "Kollajen sentezi, antioksidan savunma, bağışıklık hücre fonksiyonu ve bitkisel demir emilimi için temel suda çözünen vitamindir.",
    lowIntakeInfo:
      "Taze sebze ve meyve çeşitliliği sınırlı beslenme örüntülerinde C vitamini alımı düşük kalabilir; bu durum antioksidan kapasiteyi, kollajen onarımını ve öğündeki bitkisel (non-hem) demirin emilim verimini azaltabilir.",
    optimalIntakeInfo:
      "Referans düzeyde C vitamini alımı bağışıklık sistemini, damar/cilt bağ dokusu sentezini ve demir biyoyararlanımını destekler. Isıya ve beklemeye duyarlı olduğundan taze ve çiğ tüketim kayıpları en aza indirir.",
    foodSources: [
      "Kırmızı/yeşil kapya biber ve maydanoz",
      "Kivi, portakal, mandalina ve çilek",
      "Brokoli, karnabahar ve brüksel lahanası",
      "Taze limon suyu (baklagil ve salatalarda)",
    ],
    clinicalDisclaimer: CLINICAL_CDSS_DISCLAIMER,
    biochemistryNote:
      "Pişirme ve bekleme süresi C vitamini içeriğini değiştirebilir; böbrek taşı öyküsü olan bireylerde yüksek doz takviye hekim onayı olmadan kullanılmamalıdır.",
  },
  vitamin_b12_mcg: {
    key: "vitamin_b12_mcg",
    category: "vitamins_fiber",
    label: "B12 Vitamini",
    unit: "mcg",
    shortDescription:
      "Miyelin kılıfı ve sinir sistemi sağlığı, kırmızı kan hücresi üretimi ve DNA metilasyonu için elzem vitamindir.",
    lowIntakeInfo:
      "Hayvansal kaynaklı besinlerin düşük veya hiç tüketilmediği planlarda (veya 50 yaş üzeri/mide asidi baskılayıcı ilaç kullanımında) B12 yetersizliği riski artar; uzun vadede hematolojik ve nörolojik bulgular gelişebilir.",
    optimalIntakeInfo:
      "Yeterli B12 alımı normal eritrosit oluşumunu, sinir iletim bütünlüğünü, enerji metabolizmasını ve homosistein dengesini destekler. Bitkisel ağırlıklı beslenen danışanlarda zenginleştirilmiş kaynaklar ve laboratuvar izlemi önemlidir.",
    foodSources: [
      "Balık (somon, sardalya, ton) ve deniz ürünleri",
      "Yağsız kırmızı et ve kümes hayvanları",
      "Yumurta, süt, yoğurt ve peynir",
      "B12 ile zenginleştirilmiş besin mayası / bitkisel içecekler",
    ],
    clinicalDisclaimer:
      `${CLINICAL_CDSS_DISCLAIMER} B12 durumu yalnızca diyet alımıyla değil, emilim faktörleri nedeniyle serum B12, holotranskobalamin, folat ve tam kan sayımı ile hekimce değerlendirilmelidir.`,
    biochemistryNote:
      "Özellikle vegan/vejetaryen beslenme, metformin veya PPI kullanımında serum B12 ve tam kan sayımı kontrolü hekim tarafından yapılmalıdır.",
  },
  folate_mcg: {
    key: "folate_mcg",
    category: "vitamins_fiber",
    label: "Folat (B9)",
    unit: "mcg",
    shortDescription:
      "Hücre bölünmesi, DNA/RNA sentezi, amino asit metabolizması ve eritropoez süreçlerinde kritik rol oynayan B grubu vitaminidir.",
    lowIntakeInfo:
      "Koyu yeşil yapraklı sebze ve baklagil alımının düşük olduğu beslenme düzenlerinde folat alımı referans değerlerin altında kalabilir; uzun süreli yetersizlik hücre yenilenmesi, homosistein dengesi ve hematolojik parametreleri etkileyebilir.",
    optimalIntakeInfo:
      "Yeterli folat alımı B12 ile sinerjik çalışarak normal kan hücresi üretimini, doku onarımını ve sağlıklı hücresel metabolizmayı destekler. Sebzeleri buharda veya kısa sürede pişirmek folat kaybını azaltır.",
    foodSources: [
      "Ispanak, roka, marul ve kuşkonmaz",
      "Kırmızı mercimek, nohut ve börülce",
      "Avokado ve portakal",
      "Tam tahıllar ve yumurta",
    ],
    clinicalDisclaimer:
      `${CLINICAL_CDSS_DISCLAIMER} Gebelik planlayan veya yüksek riskli bireylerde folik asit desteği ve dozu mutlaka hekim tarafından serum folat/B12 değerleriyle birlikte planlanmalıdır.`,
    biochemistryNote:
      "Yüksek folat alımı B12 eksikliğine bağlı hematolojik bulguları maskeleyebilir; takviye öncesi serum folat ve B12 birlikte değerlendirilmelidir.",
  },
};
