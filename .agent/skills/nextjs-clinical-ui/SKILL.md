---
name: nextjs-clinical-ui
description: >-
  Next.js diyetisyen klinik paneli UI geliştirme kuralları: mevcut paneli bozmadan
  HITL kalibrasyon kartı, sapma (delta %) metriği, antropometrik RDA bazlı animasyonlu
  mikro besin halkaları, kanıta dayalı eğitim çekmecesi ve Demo Mode uyumu.
---

# Next.js Clinical UI

## Amaç
`/web` içindeki mevcut diyetisyen panelini (`app/page.tsx`, `components/MealList.tsx`, `components/TargetsModal.tsx`) bozmadan HITL kalibrasyon ve mikro besin karar destek bileşenlerini eklemek.

## 1. Mevcut Paneli Koruma ve Demo Mode
- Mevcut giriş akışı, klinik marka renkleri (`primary_color`, `secondary_color`), danışan listesi, hedef güncelleme modalı ve Demo Mode davranışı kırılmamalıdır.
- Yeni alanlar (`ai_kcal_min`, `ai_kcal_max`, `ai_confidence_score`, `ai_uncertainty_reason`, `estimated_micronutrients`, antropometrik kolonlar) geriye dönük uyumlu (`nullable` / opsiyonel) işlenmeli; eski öğün kayıtlarında UI çökmemelidir.
- İstemci bileşenlerinde (`"use client"`) asla `SUPABASE_SERVICE_ROLE_KEY` veya `GEMINI_API_KEY` kullanılmaz.

## 2. HITL Kalibrasyon Kartı ve Sapma (Delta %) Metriği
- Öğün kartlarında AI tahmini ile birlikte:
  - Kalori aralığı (`ai_kcal_min` – `ai_kcal_max` kcal),
  - Güven skoru rozeti (`ai_confidence_score`) ve varsa belirsizlik nedeni (`ai_uncertainty_reason`),
  - Onay / Kalibre Et (HITL) aksiyon alanı gösterilir.
- Diyetisyen değeri düzenleyip onayladığında doğrudan tablo update yerine **`calibrate_meal` RPC** çağrılır (Demo Mode'da lokal state/simülasyon güvenli şekilde ele alınır).
- **Sapma (Delta %) Metriği:** AI ilk tahmini ile diyetisyenin onayladığı kalibre değer arasındaki yüzde sapma (`((calibrated - ai_initial) / ai_initial) * 100`) görsel rozet veya özet metrik olarak gösterilir.

## 3. Antropometrik RDA Bazlı Animasyonlu Mikro Besin Halkaları
- Danışanın antropometrik bilgilerine (cinsiyet, yaş vb. `clients` kolonları; eksikse yetişkin varsayılan referans değerleri) göre günlük referans alım (RDA) hedefleri hesaplanır.
- 4 temel mikro besin için animasyonlu dairesel ilerleme halkaları (SVG progress rings) sunulur:
  - **Magnezyum** (`magnesium_mg`)
  - **Demir** (`iron_mg`)
  - **Potasyum** (`potassium_mg`)
  - **Lif / Posa** (`fiber_g`)
- Günlük toplamlar, seçili güne ait öğünlerin `estimated_micronutrients` değerlerinden toplanır ve RDA yüzdesi olarak gösterilir.

## 4. Tıklanabilir Kanıta Dayalı Eğitim Çekmecesi (CDSS Uyarılı)
- Her mikro besin halkasına tıklandığında yan çekmece (drawer) veya modal açılır.
- Çekmece içeriği:
  - İlgili mikro besinin fizyolojik rolü ve günlük RDA bağlamı,
  - Kanıta dayalı besin kaynakları ve emilim/biyoyararlanım notları (ör. Demir + C vitamini),
  - **Zorunlu CDSS & Biyokimya Uyarısı:** Gösterilen değerlerin görsel/metin tabanlı tahmini alım olduğu, **tıbbi tanı koymadığı** ve eksiklik/takviye kararlarının mutlaka klinik **biyokimya (kan tahlili)** sonuçları ve uzman hekim/diyetisyen değerlendirmesiyle verilmesi gerektiği açıkça yazılmalıdır.

## 5. Doğrulama
- `web/lib/types.ts` tipleri güncel ve TypeScript strict uyumlu olmalıdır.
- Her değişiklik sonrası `/web` dizininde `npm run build` çalıştırılıp 0 hata ile geçmelidir.
