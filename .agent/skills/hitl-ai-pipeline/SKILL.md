---
name: hitl-ai-pipeline
description: >-
  Next.js sunucu tarafı /web/app/api/analyze-meal/route.ts proxy kontratı,
  Gemini 3.8 Flash structured JSON çıktısı (kalori aralığı, güven skoru, belirsizlik
  nedeni, mikro besinler) ve ai_calibration_logs üzerinden kliniğe özel dinamik
  few-shot enjeksiyonu için kullanılır.
---

# HITL AI Pipeline

## Amaç
Mobil ve web istemcilerinin öğün analizlerini güvenli sunucu proxy'si (`/web/app/api/analyze-meal/route.ts`) üzerinden Gemini 3.8 Flash ile yapısal JSON olarak üretmek ve kliniğe özel anonim kalibrasyon geçmişini dinamik few-shot olarak enjekte etmek.

## 1. Endpoint ve Güvenlik Kontratı
- **Yol:** `/web/app/api/analyze-meal/route.ts` (Next.js App Router, yalnızca sunucu tarafı).
- **Gizli Anahtarlar:** `GEMINI_API_KEY` ve `SUPABASE_SERVICE_ROLE_KEY` yalnızca `process.env` üzerinden bu sunucu rotasında okunur; asla istemci yanıtına veya `NEXT_PUBLIC_*` değişkenlerine sızdırılmaz.
- **Girdi Doğrulama:** İstek gövdesinde görsel (base64 / MIME type) veya metin açıklaması, `clinic_id` (veya oturumdan çözülen kiracı kimliği) ve isteğe bağlı `meal_type` doğrulanır.

## 2. Gemini 3.8 Flash Structured JSON Şeması
Model olarak varsayılan `gemini-3.8-flash` (`process.env.GEMINI_MODEL` ile geçersiz kılınabilir) kullanılır ve `responseMimeType: "application/json"` (+ `responseSchema`) ile deterministik yapısal çıktı zorlanır. Yanıt aşağıdaki alanları içermelidir:

```json
{
  "dish_name": "string",
  "portion_estimate": "string",
  "total_calories": 0,
  "protein": 0,
  "carbs": 0,
  "fat": 0,
  "ai_kcal_min": 0,
  "ai_kcal_max": 0,
  "ai_confidence_score": 0.0,
  "ai_uncertainty_reason": "string | null",
  "estimated_micronutrients": {
    "magnesium_mg": 0,
    "iron_mg": 0,
    "potassium_mg": 0,
    "fiber_g": 0
  },
  "notes": "string | null"
}
```

### Şema Kuralları
- `ai_kcal_min <= total_calories <= ai_kcal_max` tutarlılığı korunmalıdır.
- `ai_confidence_score` `0.0` ile `1.0` arasında (veya sistemin belirlediği standart ölçekte) olmalıdır.
- Düşük güven skorunda (`< 0.75`) `ai_uncertainty_reason` mutlaka anlaşılır Türkçe bir gerekçe içermelidir (ör. "Sos/yağ miktarı görselden net seçilemiyor", "Tabak derinliği belirsiz").
- `estimated_micronutrients` objesi her zaman `magnesium_mg`, `iron_mg`, `potassium_mg` ve `fiber_g` sayısal alanlarını içermelidir.
- Prompt, tıbbi tanı koymama (CDSS) ilkesini korumalıdır.

## 3. Dinamik Few-Shot Enjeksiyonu (`ai_calibration_logs`)
- Analiz öncesinde, sunucu tarafında yalnızca ilgili `clinic_id`'ye ait en güncel anonim `ai_calibration_logs` kayıtları çekilir (ör. son 5-10 yüksek sapmalı veya son onaylı kayıt).
- Çekilen kayıtlar **PII içermez**; yalnızca yemek/porsiyon özeti, AI'ın önceki tahmini ve diyetisyenin kalibre ettiği değerler prompt içine few-shot örnekleri olarak enjekte edilir.
- Amaç: Kliniğin porsiyon standardına ve yerel mutfak kalibrasyonuna göre modelin sapmasını zamanla düşürmek.
- `ai_calibration_logs` boşsa veya sorgu hata verirse analiz kırılmamalı, sıfır-örnek (zero-shot) fallback ile devam edilmelidir.

## 4. Doğrulama Kontrol Listesi
- [ ] `GEMINI_API_KEY` ve `SUPABASE_SERVICE_ROLE_KEY` yalnızca sunucu dosyasında mı?
- [ ] Gemini yanıtı JSON şemasına ve TypeScript tiplerine (`web/lib/types.ts`) tam uyumlu mu?
- [ ] Few-shot sorgusu `clinic_id` ile izole ve PII'sız mı?
- [ ] `/web` içinde `npm run build` hatasız tamamlandı mı?
