/**
 * Danışan kişiselleştirme sabitleri, öğün bağlamı seçenekleri ve hızlı
 * diyetisyen notu şablonları.
 */

export const PRIMARY_GOAL_OPTIONS = [
  "Yağ Yakımı",
  "Kas Kazanımı",
  "Kilo Koruma",
  "Glisemik Denge",
  "Sağlıklı Beslenme",
] as const;

export const ALLERGY_PRESETS = [
  "Laktoz / Süt",
  "Gluten",
  "Kuruyemiş / Fıstık",
  "Yumurta",
  "Deniz Ürünleri",
  "Soya",
  "Susam",
] as const;

export const DIETARY_TAG_PRESETS = [
  "Vejetaryen",
  "Vegan",
  "İnsülin Direnci",
  "Düşük Sodyum",
  "Yüksek Protein",
  "Akdeniz Tipi",
] as const;

export const MEAL_CONTEXT_OPTIONS = [
  "Ev Yemeği",
  "Dışarıda",
  "Antrenman Sonrası",
  "Hızlı / Pratik",
] as const;

export const CLINICIAN_NOTE_TEMPLATES = [
  "Dengeli ve temiz tabak",
  "Porsiyonu bir miktar küçültelim",
  "Yanına yeşillik / lif ekleyelim",
  "Protein oranını biraz artıralım",
  "Sos ve tuz tüketimine dikkat edelim",
] as const;

export const DEFAULT_DAILY_WATER_GOAL_ML = 2500;

/** Canlı demo kırılmasını önlemek için silinmeye karşı korunan ana BIRICIK-VIP demo danışanı */
export const PROTECTED_DEMO_CLIENT_ID = "b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e";

export function isProtectedDemoClient(clientId?: string | null): boolean {
  return (
    typeof clientId === "string" &&
    clientId.trim().toLowerCase() === PROTECTED_DEMO_CLIENT_ID
  );
}

export function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

/**
 * Türkiye (Europe/Istanbul) takvim gününe göre `YYYY-MM-DD` döner; böylece
 * sunucu (UTC) ile istemci arasında gece yarısı tarih kayması yaşanmaz.
 */
export function getTodayIstanbulDateIso(now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
