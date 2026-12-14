---
name: flutter-sync-client
description: >-
  Flutter mobil istemcisi (/mobile) geliştirme kuralları: doğrudan Gemini çağrısı
  yerine Next.js /api/analyze-meal proxy'sine bağlanma, gizli anahtar yasağı ve
  kalori aralığı ile HITL onay rozetlerinin gösterimi.
---

# Flutter Sync Client

## Amaç
`/mobile` altındaki Flutter danışan uygulamasını güvenli sunucu proxy'si (`/api/analyze-meal`) ile senkronize etmek ve HITL kalibrasyon/aralık verilerini kullanıcıya şeffaf biçimde sunmak.

## 1. Doğrudan Gemini Çağrısı Yasağı & Proxy Entegrasyonu
- Mobil uygulama **ASLA** doğrudan Gemini API'ye bağlanmaz ve içinde `GEMINI_API_KEY` veya `SUPABASE_SERVICE_ROLE_KEY` bulundurmaz.
- `mobile/lib/services/nutrition_ai_service.dart` yalnızca Next.js backend'in **`POST /api/analyze-meal`** endpoint'ine istek atar (base URL yapılandırılabilir ortam/sabit üzerinden okunur).
- İstek gövdesinde görsel/metin verisi, `clinic_id` ve `meal_type` gönderilir; dönen yapısal JSON doğrudan `Meal` modeline parse edilir.

## 2. Model Senkronizasyonu (`mobile/lib/models/meal.dart`)
- `Meal` modeli backend ve Supabase şemasıyla uyumlu şekilde şu HITL & mikro besin alanlarını opsiyonel/nullable olarak desteklemelidir:
  - `aiKcalMin` (`ai_kcal_min`)
  - `aiKcalMax` (`ai_kcal_max`)
  - `aiConfidenceScore` (`ai_confidence_score`)
  - `aiUncertaintyReason` (`ai_uncertainty_reason`)
  - `isCalibrated` / `calibrationStatus` (diyetisyen onay durumu)
  - `estimatedMicronutrients` (`magnesium_mg`, `iron_mg`, `potassium_mg`, `fiber_g`)
- Eski kayıtlarda bu alanlar `null` gelse dahi parse hatası oluşmamalıdır.

## 3. Aralık ve Onay Rozetleri (UI)
- Öğün kartlarında tek bir kesin sayı yanılsaması yerine, varsa **kalori aralığı** (`ai_kcal_min – ai_kcal_max kcal`) gösterilir.
- **HITL Onay Rozetleri:**
  - Henüz diyetisyen tarafından incelenmemiş öğünlerde: *"AI Tahmini · Diyetisyen Onayı Bekliyor"* rozeti (düşük güvende belirsizlik ipucuyla).
  - Diyetisyen tarafından `calibrate_meal` ile onaylanmış/kalibre edilmiş öğünlerde: *"Diyetisyen Onaylı"* rozeti ve kalibre edilmiş nihai değer.
- Klinik marka renkleri (`primary_color`, `secondary_color`) ile uyumlu temiz görsel hiyerarşi korunur.

## 4. Doğrulama
- `/mobile` içinde `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` veya doğrudan `generativelanguage.googleapis.com` referansı kalmadığı doğrulanır.
- Mümkünse `/mobile` içinde `flutter analyze` çalıştırılır.
