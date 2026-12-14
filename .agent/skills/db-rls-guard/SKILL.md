---
name: db-rls-guard
description: >-
  Supabase PostgreSQL şeması, multi-tenant RLS politikaları, RPC fonksiyonları
  (current_clinic_id, get_clinic_by_code, calibrate_meal), anon erişim kısıtları
  ve KVKK/PII uyumluluğu için kullanılır. SQL, migration, RLS veya veritabanı
  güvenliği görevlerinde bu skill'i aktive et.
---

# DB & RLS Guard

## Amaç
Çok kiracılı (multi-tenant) Supabase veritabanında veri izolasyonunu, `anon` erişim sınırlarını ve KVKK/PII kurallarını korumak.

## Zorunlu Kurallar

### 1. Multi-Tenant Kimlik ve RLS
- `dietitians` tablosu **YOKTUR** ve oluşturulmayacaktır.
- Diyetisyen kimliği `auth.users.raw_app_meta_data ->> 'clinic_id'` içindedir.
- Tüm kiracı izolasyonlu RLS politikaları `public.current_clinic_id()` fonksiyonunu kullanmalıdır.
- Her yeni tabloda `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` zorunludur.
- Kiracılar arası veri sızıntısına yol açacak geniş `USING (true)` politikaları **YASAKTIR**.

### 2. `calibrate_meal` RPC Kullanımı
- Diyetisyenin AI tahminini onaylaması veya kalibre etmesi doğrudan istemciden ham `UPDATE/INSERT` yerine **`public.calibrate_meal(...)` RPC** üzerinden yürütülür.
- RPC içinde:
  - Çağıran kullanıcının `public.current_clinic_id()` ile öğünün bağlı olduğu danışanın `clinic_id` değeri eşleştirilmelidir (yetkisiz kiracı erişimi reddedilir).
  - `meals` kaydındaki HITL/kalibrasyon alanları güncellenir.
  - `ai_calibration_logs` tablosuna **PII olmadan** anonim kalibrasyon kaydı (ör. `clinic_id`, yemek/kategori bilgisi, AI tahmini, uzman düzeltmesi, sapma/delta metrikleri) eklenir.
- `SECURITY DEFINER` kullanılan tüm RPC'lerde `SET search_path = public` zorunludur.

### 3. `anon` Erişim Kısıtı
- `anon` rolü doğrudan `clinics`, `clients`, `meals` veya `ai_calibration_logs` tablolarına genel okuma/yazma yapamaz.
- Mobil girişte klinik markası doğrulaması yalnızca `public.get_clinic_by_code(p_code text)` RPC'si üzerinden yapılır (`REVOKE ALL ... FROM public; GRANT EXECUTE ... TO anon, authenticated;`).
- Geliştirme/Demo amaçlı geçici `anon` politikaları varsa yalnızca sabit demo danışan ID'si (`b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e`) ile sınırlandırılmalı, asla genel tabloya açılmamalıdır.

### 4. `ai_calibration_logs` PII Yasağı (KVKK)
- `ai_calibration_logs` tablosunda **ASLA** şu kolonlar veya veriler bulunamaz:
  - `full_name`, `name` (kişi adı), `email`, `phone`, `client_id`, `user_id` (danışan), `image_url`, `photo_url`.
- Tablo yalnızca kliniğe özel (`clinic_id`) dinamik few-shot kalibrasyonu ve model sapma analizi için anonim yemek/besin değerlerini saklar.

## Doğrulama Kontrol Listesi
- [ ] Tüm tablolarda RLS etkin mi?
- [ ] Politikalar `public.current_clinic_id()` kullanıyor mu?
- [ ] `dietitians` tablosuna herhangi bir referans yok mu?
- [ ] `calibrate_meal` RPC'si kiracı sahipliğini doğruluyor ve `ai_calibration_logs`'a PII yazmıyor mu?
- [ ] `anon` rolüne yalnızca gerekli RPC (`get_clinic_by_code`) veya kapsamı dar demo policy mi açık?
- [ ] Değişiklik sonrası `docs/ARCHITECTURE_STATE.md` güncellendi mi?
