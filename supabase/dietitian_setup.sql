-- =====================================================
-- Diyetisyen Web Paneli Kurulumu (Multi-Tenant JWT Bağlama)
-- =====================================================
-- 1) Supabase Dashboard > Authentication > Users > "Add user"
--    ile diyetisyen hesabı oluşturun ("Auto Confirm User" işaretli).
-- 2) Aşağıdaki sorguda e-postayı kendi uzman hesabınızla değiştirip
--    çalıştırın. RLS politikaları `public.current_clinic_id()` üzerinden
--    JWT içindeki `app_metadata.clinic_id` değerini okur.

update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object(
       'clinic_id',
       (select id from public.clinics where access_code = 'BIRICIK-VIP')
     )
where email = 'uzman@ornek-klinik.com';

-- 3) Kullanıcı çıkış yapıp tekrar giriş yapmalıdır (yeni JWT için).
