---
trigger: always_on
description: Çoklu-model orkestrasyon anayasası, değişmez mimari/güvenlik kuralları ve skill yönlendirme tablosu.
---

# Orkestrasyon Anayasası (Always-On)

## 1. Platform Konumlandırması
**Çok Kiracılı (Multi-Tenant) Klinik Beslenme & Human-in-the-Loop (HITL) AI Kalibrasyon Altyapısı.**
Bu platform tıbbi tanı koymaz; diyetisyenlere ve danışanlara yönelik **Klinik Karar Destek Sistemi (CDSS)** olarak çalışır.

## 2. Değişmez Kurallar (Kırmızı Çizgiler)
Aşağıdaki kurallar hiçbir koşulda ihlal edilemez:

1. **Multi-Tenant Kimlik ve RLS Modeli:** `dietitians` tablosu **YOKTUR**. Diyetisyenin `clinic_id` bilgisi `auth.users.raw_app_meta_data` içinde tutulur; tüm RLS politikaları `public.current_clinic_id()` fonksiyonu üzerinden okur.
2. **Gizli Anahtar İzolasyonu:** `SUPABASE_SERVICE_ROLE_KEY` ve `GEMINI_API_KEY` **ASLA** `/mobile` dizinine, istemci bileşenlerine (`"use client"`) veya `NEXT_PUBLIC_*` ortam değişkenlerine yazılamaz. Yalnızca sunucu tarafı Next.js API route'larında kullanılır.
3. **KVKK & PII Yasağı (`ai_calibration_logs`):** `ai_calibration_logs` tablosuna **ASLA** PII (ad, soyad, e-posta, `client_id`, telefon, fotoğraf URL vb.) yazılamaz. Yalnızca anonimleştirilmiş kalibrasyon metrikleri ve klinik kapsamlı (`clinic_id`) öğün düzeltme kayıtları tutulur.
4. **Durum Senkronizasyonu:** Her görevin başında `docs/ARCHITECTURE_STATE.md` dosyasını oku; görev sonunda yapılan değişiklikleri ve aktif faz durumunu `docs/ARCHITECTURE_STATE.md` içine işle.
5. **Web Derleme Zorunluluğu:** `/web` altında yapılan her kod değişikliğinden sonra `/web` dizininde `npm run build` çalıştırılmalı ve hatasız tamamlanmalıdır.

## 3. Çoklu-Model Orkestrasyon Akışı
1. **Başlangıç:** `docs/ARCHITECTURE_STATE.md` dosyasını oku ve aktif faz bağlamını yükle.
2. **Yönlendirme:** Aşağıdaki tablodan görev alanına uyan skill dosyasını oku ve kurallarını uygula.
3. **Uygulama:** Yalnızca ilgili alanın kontratlarına sadık kalarak değişiklik yap.
4. **Denetim:** Kritik/çok dosyalı değişikliklerde veya teslim öncesi `.agent/skills/qa-security-reviewer/SKILL.md` protokolüyle denetim yap ve bulguları düzelt.
5. **Kapanış:** `docs/ARCHITECTURE_STATE.md` dosyasını güncelle; web değişikliği varsa `npm run build` sonucunu doğrula.

## 4. Skill Yönlendirme Tablosu

| Görev Alanı | Hedef Skill |
| :--- | :--- |
| SQL / RLS / RPC / KVKK | `.agent/skills/db-rls-guard/SKILL.md` |
| Gemini Proxy / HITL Prompt / Few-Shot / Mikro Besin | `.agent/skills/hitl-ai-pipeline/SKILL.md` |
| Next.js Klinik Panel / HITL UI / Mikro Besin Halkaları / Demo Mode | `.agent/skills/nextjs-clinical-ui/SKILL.md` |
| Flutter Mobil İstemci | `.agent/skills/flutter-sync-client/SKILL.md` |
| Çapraz Model Denetim & Hata Ayıklama | `.agent/skills/qa-security-reviewer/SKILL.md` |
