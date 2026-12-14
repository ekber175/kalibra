# Kalibra — Multi-Tenant Klinik Beslenme & HITL Kalibrasyon Platformu (Demo: Biricik Beslenme Kliniği)

**Çok kiracılı (Multi-Tenant) B2B2C Klinik Beslenme Karar Destek Sistemi (CDSS)** ve **Human-in-the-Loop (HITL) AI Kalibrasyon Altyapısı**.

> **Canlı Demo:** [https://kalibra-ochre.vercel.app/](https://kalibra-ochre.vercel.app/)  
> **Klinik Davet Kodu (Danışan Portalı):** `BIRICIK-VIP`

---

## Ekran Görüntüleri

### Klinik Uzmanı Paneli (HITL Kalibrasyon & Danışan Yönetimi)
![Kalibra Klinik Uzmanı Paneli](docs/screenshots/klinik-panel.png)

### Danışan Portalı & Alerji-Güvenli "Ne Yesem?"
![Kalibra Danışan Portalı](docs/screenshots/danisan-portal.png)

### Antetli A4 Klinik Özet Raporu (PDF)
![Kalibra Klinik Özet Raporu](docs/screenshots/klinik-rapor.png)

---

## 1. Mimari Özet

Platform, tek bir PostgreSQL / Next.js omurgası üzerinde iki canlı senkronize deneyimi birleştirir:

- **Klinik Uzmanı Paneli (`/`):** Diyetisyenin çok kiracılı RLS kapsamındaki danışanlarını yönettiği, yapay zekâ öğün tahminlerini `calibrate_meal` RPC'si üzerinden onaylayıp kalibre ettiği, 10 klinik mikro besini ve KVKK izolasyon telemetrisini izlediği çalışma alanı.
- **Danışan Portalı (`/danisan?code=BIRICIK-VIP`):** Danışanın klinik davet koduyla giriş yaparak tabak fotoğrafını AI ile analiz ettirdiği, manuel öğün/su/tartım eklediği, çift katmanlı alerji-güvenli **"Ne Yesem?"** önerileri aldığı ve diyetisyeninin kalibrasyon notlarını anlık takip ettiği mobil öncelikli arayüz.
- **Çift Kapılı Rol Seçim Ekranı (`/login`):** Oturumsuz açılışta tek tıkla **Demo Uzman Paneli** (`POST /api/demo-login`) veya **`BIRICIK-VIP` Danışan Portalı** arasında geçiş sağlar.

### Teknoloji Yığını
- **Web & Sunucu Proxy:** Next.js `16.5.1` (App Router, TypeScript, Tailwind CSS v4)
- **Veritabanı & Kimlik Doğrulama:** Supabase PostgreSQL + Multi-Tenant RLS + `SECURITY DEFINER` RPC'ler
- **Görsel & Planlama AI:** Google Gemini 3.8 Flash (Structured JSON Schema)
- **Mobil İstemci İskeleti:** Flutter (`/mobile`, anahtarsız sunucu proxy entegrasyonu)
- **Mühendislik Yönetişimi:** Kök dizindeki `.agent/` klasörü, geliştirme ve güvenlik denetimi sürecinde kullanılan AI destekli mühendislik kurallarını (multi-tenant RLS, KVKK/PII ve QA protokolleri) belgelemek amacıyla tutulmaktadır.

---

## 2. Temel Teknik Yetenekler

### Görsel Öğün Analizi & HITL Few-Shot Öğrenme Döngüsü
- **Belirsizlik Farkındalığı:** Gemini 3.8 Flash, tek bir kesin sayı yerine dürüst bir kalori aralığı (`ai_kcal_min` – `ai_kcal_max`), güven skoru (`0.00–1.00`), belirsizlik gerekçesi ve 10 mikro besin tahmini üretir.
- **Kliniğe Özel PII'sız Few-Shot:** Her analiz öncesinde sunucuda yalnızca ilgili kliniğin (`clinic_id`) son 5 anonim `ai_calibration_logs` düzeltmesi prompt'a enjekte edilerek model sapması (MAE / Delta %) zamanla azaltılır.
- **Dayanıklılık & İstemci Optimizasyonu:** İstemci tarafında HTML5 Canvas sıkıştırma (`768px`, JPEG `0.75`), 4 aşamalı asimptotik ilerleme çubuğu + isteğe bağlı manuel iptal, sunucu tarafında `maxDuration = 60`, `thinkingConfig` `400` fallback ve geçici `500/502/503/504` hatalarında otomatik geri çekilmeli retry mekanizması.

### 10 Klinik Mikro Besin & CDSS Sınırları
- **Antropometrik RDA Motoru (`web/lib/micronutrients.ts`):** Danışanın yaş, biyolojik cinsiyet, boy, kilo ve aktivite düzeyine (Mifflin-St Jeor TDEE dahil) göre **6 Mineral** (*Magnezyum, Demir, Potasyum, Kalsiyum, Çinko, Sodyum üst sınır takibi*) ve **4 Vitamin & Lif** (*Diyet Lifi, C Vitamini, B12, Folat*) hedeflerini dinamik hesaplar.
- **Kanıta Dayalı Eğitim & Biyokimya Sınır Notu:** Her mikro besin halkası tıklanabilir 3 bloklu klinik bilgi kartı açar; sistemin tıbbi tanı koymadığı ve kesin değerlendirmenin kan tahlili (biyokimya) ile hekim/diyetisyen tarafından yapılması gerektiği açıkça belirtilir.

### Çift Katmanlı Alerji-Güvenli "Ne Yesem?" Motoru
- **Sunucu Tarafı Hesaplama (`POST /api/client-portal/meal-suggestions`):** Danışanın alerjileri, beslenme tercihleri, kalan günlük makro bütçesinden öğün payı, bugünkü en düşük 3 mikro besin açığı, bugün yediği öğünler ve haftalık odak notu doğrudan sunucudan okunur (PII/ad-soyad modele gönderilmez).
- **Deterministik Alerjen Kalkanı (`web/lib/allergen-guard.ts`):** Türkçe karakter normalizasyonu (`ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c`), ünsüz yumuşaması kök genişletmesi (`ekmek→ekmeg`, `yoğurt→yogurd`, `balık→balig`, `fındık→findig`, `çilek→cileg`), 3 harfli özel alerji ek eşleşmesi (`muzlu`, `narlı`, `dutlu`) ve `Vegan`/`Vejetaryen` kuralları (`kemik suyu`, `ilik suyu` dahil) her adayın başlık, porsiyon, malzeme listesi ve hazırlanış metninde taranır; tek eşleşmede dahi aday elenir (`why_it_fits` açıklama metni false-positive önlemek için hariç tutulur).

### Tam Danışan Yönetimi, Takip & A4 PDF Klinik Özet Raporu
- **Danışan CRUD & Kişiselleştirme:** Antropometrik profil, tek tık Mifflin-St Jeor hedef hesaplayıcı, ana hedef, hızlı + özel alerji etiketleri, beslenme tercihleri, hedef kilo, su hedefi ve haftalık odak notu.
- **İki Yönlü Canlı Senkronizasyon:** Ekstra kütüphanesiz SVG **Kilo & Hedef İlerleme Grafiği**, `+250/-250 ml` günlük su takibi, fotoğraflı + manuel öğün ekleme ve onaylı öğün silme.
- **Antetli PDF Klinik Raporu (`ClinicSummaryReportModal.tsx`):** `@media print` (`print-color-adjust: exact`) ile **Biricik Beslenme Kliniği** antetli A4 klinik karne (profil, alerjiler, beslenme/su uyumu, SVG kilo grafiği, 10 mikro besin tablosu, son 8 öğün + uzman notları ve CDSS/KVKK alt bilgisi).

---

## 3. Güvenlik & KVKK Mimarisi

- **Multi-Tenant Kimlik & RLS:** `dietitians` tablosu yoktur; diyetisyenin `clinic_id` kimliği `auth.users.raw_app_meta_data` içinde tutulur ve tüm RLS politikaları `public.current_clinic_id()` fonksiyonu üzerinden kiracı izolasyonu uygular.
- **Anon Erişim Kısıtı:** `anon` rolünün `clinics`, `clients`, `meals`, `ai_calibration_logs`, `client_weight_logs` ve `client_water_logs` tablolarına doğrudan erişimi **`42501 permission denied`** ile kapalıdır. Danışan portalı yalnızca sunucu tarafı Next.js API Route Handler'ları üzerinden dar kapsamlı, PII-izole projeksiyonla çalışır.
- **PII'sız Telemetri & KVKK Unutulma Hakkı:** `ai_calibration_logs` tablosunda `client_id`, `full_name`, `email`, `phone`, `image_url` kolonları bulunmaz; serbest metin notlar `web/lib/pii.ts` ile maskelenir. Danışan silindiğinde kişisel profil/öğün/kilo/su kayıtları temizlenirken kliniğin anonim kalibrasyon hafızası korunur.
- **Gizli Anahtar & API Sertleştirmesi:** `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` ve demo uzman bilgileri yalnızca sunucu tarafı API rotalarında okunur; istemci bileşenlerinde veya `NEXT_PUBLIC_*` değişkenlerinde yer almaz. `POST /api/analyze-meal` geçerli uzman Bearer JWT (`auth.getUser`) + `app_metadata.clinic_id` eşleşmesini zorunlu kılar; tüm AI rotaları görsel boyutu (`≤ 5 MB`), `mimeType` ve `mealContext` beyaz listesiyle korunur ve üretim ortamında ham sunucu hata ayrıntıları gizlenir.

### Canlı RLS & KVKK Doğrulama Komutu
```bash
cd web
node scripts/verify-rls-isolation.mjs
```
Betik; **Test 1 (Anon `42501` İzolasyonu)**, **Test 2 (Cross-Tenant İzolasyonu)** ve **Test 3 (PII-Free `ai_calibration_logs` Şema Kontrolü)** denetimlerini canlı Supabase projesi üzerinde çalıştırır.

---

## 4. Yerel Kurulum & Vercel Yayına Hazırlık

### Gereksinimler
- Node.js `20+` ve `npm`
- Supabase projesi (RLS politikaları ve RPC'ler aktif)
- Google Gemini API anahtarı (`GEMINI_API_KEY`)

### Yerel Çalıştırma
```bash
cd web
cp .env.example .env.local
# .env.local içine kendi Supabase, Gemini ve Demo Uzman değerlerinizi girin

npm install
npm run dev
```
Uygulama `http://localhost:3000` adresinde açılır (`/login` → Rol Seçim Kapısı).

### Ortam Değişkenleri (`web/.env.example`)
| Değişken | Kapsam | Açıklama |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | İstemci + Sunucu | Supabase proje URL'si |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | İstemci + Sunucu | Supabase publishable/anon anahtarı |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | İstemci + Sunucu | Geriye dönük anon anahtar uyumu |
| `SUPABASE_SERVICE_ROLE_KEY` | Yalnızca Sunucu | Danışan portalı ve sunucu işlemleri |
| `GEMINI_API_KEY` | Yalnızca Sunucu | Gemini 3.8 Flash API anahtarı |
| `GEMINI_MODEL` | Yalnızca Sunucu | Opsiyonel model geçersiz kılma (varsayılan: `gemini-3.8-flash`) |
| `DEMO_CLINICIAN_EMAIL` | Yalnızca Sunucu | Tek tık demo uzman oturumu e-postası |
| `DEMO_CLINICIAN_PASSWORD` | Yalnızca Sunucu | Tek tık demo uzman oturumu şifresi |

### Vercel Dağıtım Notu
- Vercel proje ayarlarında **Root Directory** alanını **`web`** olarak seçin.
- Yukarıdaki tüm ortam değişkenlerini Vercel **Environment Variables** bölümüne ekleyin.
- Gemini kullanan 3 sunucu rotası (`analyze-meal`, `client-portal/analyze-meal`, `client-portal/meal-suggestions`) `export const maxDuration = 60;` ve tüm 8 API rotası `Cache-Control: no-store` ile yapılandırılmıştır.
- Canlı demo dağıtımı: [https://kalibra-ochre.vercel.app/](https://kalibra-ochre.vercel.app/)

---

## 5. Bilinen Mimari Sınırlar & v1.1 Yol Haritası

Bu sürüm (v1.0) çok kiracılı çekirdek güvenliği, HITL kalibrasyon döngüsünü ve çift katmanlı alerjen kalkanını kanıtlayan canlı bir portföy/pilot uygulamasıdır. Gerçek klinik ölçeğinde (30+ aktif danışan) ticari SaaS dönüşümü için planlanan v1.1 hamleleri:

1. **İstisna Tabanlı Klinik Onay Kuyruğu (Exception Triage Inbox):** Tüm danışanların bekleyen öğünlerini tek bir merkezî gelen kutusunda toplayıp `%85+` güvenli ve alerjisiz öğünleri tek tıkla toplu onaylama; diyetisyenin vaktini yalnızca düşük güvenli veya alerji uyarılı tabaklara odaklama.
2. **Signed-URL WebP Thumbnail Saklama:** Danışanın yüklediği tabak fotoğrafının sıkıştırılmış (~40 KB WebP, 30 gün TTL) önizlemesini Supabase Storage'da özel (signed URL) olarak saklayıp diyetisyenin kalibrasyon modalında gerçek tabağı görerek karar vermesini sağlama.
3. **Bireysel Danışan Magic-Link / PIN İzolasyonu:** Mevcut Danışan Portalı üst barındaki **"Demo Geçiş Modu"** seçicisi yalnızca canlı sunum kolaylığı içindir; üretim sürümünde paylaşımlı klinik kodu yalnızca ilk kayıt kapısı olarak kullanılacak, her danışan kendi imzalı benzersiz bağlantısıyla (`/danisan/t/<token>`) yalnızca kendi profiline erişecektir.
4. **Diyetisyen Kontrollü "Farkındalık Modu" & Kopma Radarı:** Yeme davranışı hassasiyeti olan danışanlarda kalori/tartı rakamlarını gizleyip porsiyon dengesi + uzman geri bildirimini öne çıkaran sakin mod ve 3+ gün öğün girmeyen danışanlar için kopma riski erken uyarısı.
