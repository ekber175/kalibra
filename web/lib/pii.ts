/**
 * KVKK / PII koruma yardımcıları.
 *
 * `ai_calibration_logs` tablosu yalnızca anonim kalibrasyon metrikleri içermelidir.
 * Veritabanı şeması ne olursa olsun, uygulama katmanında bu tablodan okunan her
 * satır aşağıdaki izinli alan listesine (allowlist) indirgenir; danışanı
 * tanımlayabilecek hiçbir alan (client_id, full_name, email, phone, image_url,
 * photo_url vb.) bellekte tutulmaz, few-shot prompt'una veya UI'a aktarılmaz.
 */

export const CALIBRATION_LOG_ALLOWED_KEYS = [
  "id",
  "clinic_id",
  "created_at",
  "meal_type",
  // Anonim yemek etiketi
  "dish_category",
  "dish_name",
  "food_category",
  "dish_label",
  "meal_label",
  "portion_label",
  "portion_estimate",
  // AI ilk tahmin
  "ai_midpoint_kcal",
  "ai_kcal_mid",
  "ai_kcal_min",
  "ai_kcal_max",
  "ai_estimated_kcal",
  "ai_initial_kcal",
  "ai_calories",
  "ai_kcal",
  "original_calories",
  "ai_confidence_score",
  // Uzman kalibrasyonu
  "clinician_ground_truth_kcal",
  "clinician_kcal",
  "clinician_macros",
  "calibrated_kcal",
  "expert_kcal",
  "dietitian_kcal",
  "final_calories",
  "approved_calories",
  "final_kcal",
  // Sapma metrikleri
  "error_delta_pct",
  "delta_kcal",
  "kcal_delta",
  "calorie_delta",
  "error_kcal",
  "delta_pct",
  "delta_percent",
  "delta_percentage",
  "deviation_pct",
  "error_pct",
  // Serbest metin notlar (scrubFreeTextPii ile maskelenir)
  "clinician_note",
  "calibration_note",
  "correction_note",
  "reason",
  "notes",
] as const;

const ALLOWED_KEY_SET: ReadonlySet<string> = new Set(
  CALIBRATION_LOG_ALLOWED_KEYS
);

const FREE_TEXT_KEYS: ReadonlySet<string> = new Set([
  "clinician_note",
  "calibration_note",
  "correction_note",
  "reason",
  "notes",
  "dish_category",
  "dish_name",
  "food_category",
  "dish_label",
  "meal_label",
  "portion_label",
  "portion_estimate",
]);

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
// TC Kimlik No (11 hane) ve telefon numaraları (+90 / 0 5xx ... / 10+ hane)
const TC_ID_RE = /\b[1-9]\d{10}\b/g;
const PHONE_RE = /(?:\+?\d[\d\s().-]{8,}\d)/g;

export const MAX_CLINICAL_NOTE_LENGTH = 280;

/**
 * Serbest metindeki olası PII kalıplarını (e-posta, URL, telefon, TC kimlik no)
 * maskeler ve uzunluğu sınırlar. Diyetisyen yanlışlıkla danışan bilgisi yazsa
 * bile bu bilgi anonim kalibrasyon günlüğüne veya LLM prompt'una sızmaz.
 */
export function scrubFreeTextPii(
  value: string | null | undefined,
  maxLength = MAX_CLINICAL_NOTE_LENGTH
): string | null {
  if (typeof value !== "string") return null;
  const scrubbed = value
    .replace(EMAIL_RE, "[e-posta gizlendi]")
    .replace(URL_RE, "[bağlantı gizlendi]")
    .replace(TC_ID_RE, "[kimlik no gizlendi]")
    .replace(PHONE_RE, (match) =>
      match.replace(/\D/g, "").length >= 10 ? "[telefon gizlendi]" : match
    )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength)
    .trim();
  return scrubbed.length > 0 ? scrubbed : null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function foldTurkishChar(ch: string): string {
  switch (ch) {
    case "İ":
    case "I":
    case "ı":
    case "i":
      return "[iİIı]";
    case "Ş":
    case "ş":
    case "S":
    case "s":
      return "[sSşŞ]";
    case "Ğ":
    case "ğ":
    case "G":
    case "g":
      return "[gGğĞ]";
    case "Ü":
    case "ü":
    case "U":
    case "u":
      return "[uUüÜ]";
    case "Ö":
    case "ö":
    case "O":
    case "o":
      return "[oOöÖ]";
    case "Ç":
    case "ç":
    case "C":
    case "c":
      return "[cCçÇ]";
    default:
      return escapeRegExp(ch);
  }
}

/**
 * Danışanın kendi ad/soyad parçalarını serbest metinden (ör. weekly_focus_note)
 * maskeler; böylece uzman yanlışlıkla "Zeynep Hanım..." yazsa dahi dış LLM
 * API'sine danışan adı gitmez.
 */
export function scrubClientNameFromText(
  value: string | null | undefined,
  fullName: string | null | undefined
): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  if (typeof fullName !== "string" || !fullName.trim()) {
    return value.trim();
  }

  const tokens = fullName
    .trim()
    .split(/[\s,.-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  if (tokens.length === 0) return value.trim();

  let masked = value;
  for (const token of tokens) {
    const pattern = [...token].map(foldTurkishChar).join("");
    const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${pattern}(?=[\\p{L}'’\\s.,;:!?-]|$)`, "giu");
    masked = masked.replace(regex, "[danışan]");
  }

  const normalized = masked.replace(/\s+/g, " ").trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * `ai_calibration_logs` satırını yalnızca izinli anonim alanlara indirger ve
 * serbest metin alanlarını PII maskesinden geçirir.
 */
export function projectCalibrationLogRow(
  row: unknown
): Record<string, unknown> | null {
  if (!row || typeof row !== "object" || Array.isArray(row)) return null;
  const source = row as Record<string, unknown>;
  const projected: Record<string, unknown> = {};

  for (const key of Object.keys(source)) {
    if (!ALLOWED_KEY_SET.has(key)) continue;
    const val = source[key];
    if (FREE_TEXT_KEYS.has(key)) {
      const clean = scrubFreeTextPii(typeof val === "string" ? val : null);
      if (clean !== null) projected[key] = clean;
    } else {
      projected[key] = val;
    }
  }

  return projected;
}

export function projectCalibrationLogRows(
  rows: unknown
): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return [];
  const out: Record<string, unknown>[] = [];
  for (const row of rows) {
    const projected = projectCalibrationLogRow(row);
    if (projected) out.push(projected);
  }
  return out;
}
