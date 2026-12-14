---
name: qa-security-reviewer
description: >-
  Çapraz model denetim, güvenlik taraması ve hata ayıklama protokolü. Değiştirilen
  dosyaları salt denetçi gözüyle incelemek, gizli anahtar sızıntısı, PII kontrolü,
  TypeScript/build doğrulaması ve CDSS uyarı metni denetimi yapmak için kullanılır.
---

# QA & Security Reviewer

## Amaç
Değiştirilen dosyaları salt denetçi gözüyle incelemek, tespit edilen her güvenlik/tip/uyum hatasını **doğrudan düzeltmek** ve kısa, net bir QA raporu sunmak.

## Zorunlu 4 Denetim Maddesi

### (a) İstemcide Gizli Anahtar Kaçağı Taraması
- `/mobile`, `/web/components`, `/web/app` (API route'ları hariç `"use client"` dosyaları) ve `NEXT_PUBLIC_*` ortam değişkenlerinde aşağıdakileri tara:
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `GEMINI_API_KEY`
  - Sabit kodlanmış API anahtarları (`AIza...`, `eyJ...` service_role JWT)
  - Doğrudan istemciden `generativelanguage.googleapis.com` çağrısı
- Herhangi bir sızıntı tespit edilirse derhal kaldır/sunucu tarafına taşı.

### (b) `ai_calibration_logs` İçinde PII Kontrolü
- SQL dosyaları, RPC'ler (`calibrate_meal`), API route'ları ve TypeScript tiplerinde `ai_calibration_logs` tablosuna yazılan veya bu tablodan okunan alanları kontrol et.
- `full_name`, `email`, `phone`, `client_id`, `image_url`, `photo_url` veya danışanı tanımlayabilecek herhangi bir PII alanının bulunmadığını doğrula.
- `dietitians` tablosuna yanlış referans olup olmadığını ve RLS'nin `public.current_clinic_id()` kullandığını kontrol et.

### (c) TypeScript Strict/Tip ve `npm run build` Kontrolü
- Değiştirilen `/web` dosyalarında `any` kaçaklarını, eksik nullable kontrollerini (eski öğün/danışan kayıtlarıyla geriye dönük uyumluluk) ve `web/lib/types.ts` tutarlılığını incele.
- `/web` dizininde `npm run build` çalıştır ve hatasız geçtiğini doğrula. Hata varsa doğrudan düzeltip tekrar build al.

### (d) Klinik Karar Destek (CDSS) Uyarı Metni Kontrolü
- Mikro besin halkaları, eğitim çekmecesi ve HITL öğün analiz görünümlerinde:
  - Sistemin **tıbbi tanı koymadığı**,
  - Değerlerin tahmini besin alımı olduğu,
  - Kesin değerlendirme ve takviye kararları için **biyokimya (kan tahlili)** ve uzman görüşünün gerektiği
  uyarı metninin açıkça yer aldığını doğrula. Eksikse doğrudan ekle.

## Çıktı Formatı (Kısa QA Raporu)
Denetim ve düzeltmeler bittikten sonra aşağıdaki formatta kısa bir rapor ver:

```markdown
### QA & Güvenlik Raporu
- **(a) Gizli Anahtar Taraması:** PASS / DÜZELTİLDİ (kısa not)
- **(b) PII & RLS Kontrolü (`ai_calibration_logs`):** PASS / DÜZELTİLDİ (kısa not)
- **(c) TypeScript & `npm run build`:** PASS / DÜZELTİLDİ (kısa not)
- **(d) CDSS / Biyokimya Uyarısı:** PASS / DÜZELTİLDİ (kısa not)
- **Düzeltilen Dosyalar:** (varsa liste)
```
