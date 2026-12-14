-- =====================================================
-- Canlı Klinik RPC & Uzman Hesabı Eşitleme Betiği
-- =====================================================
-- Not: `anon` rolüne tablo üzerinde SELECT/INSERT politikası ASLA açılmaz.
-- Eski geçici geliştirme politikaları varsa bu betik onları temizler.

-- 1) Anonim kullanıcı için yalnızca klinik marka doğrulama RPC'si
create or replace function public.get_clinic_by_code(p_code text)
returns table (id uuid, name text, logo_url text, primary_color text, secondary_color text)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.logo_url, c.primary_color, c.secondary_color
  from public.clinics c
  where upper(trim(c.access_code)) = upper(trim(p_code))
$$;
revoke all on function public.get_clinic_by_code(text) from public;
grant execute on function public.get_clinic_by_code(text) to anon, authenticated;

-- 2) Diyetisyen hesabını aktif kliniğe bağla (kendi uzman e-postanızla güncelleyin)
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object(
       'clinic_id',
       (select id from public.clinics where access_code = 'BIRICIK-VIP')
     )
where email = 'uzman@ornek-klinik.com';

-- 3) Eski anon geliştirme politikalarını kaldır (42501 izolasyonunu koru)
drop policy if exists "dev_anon_insert_demo_meals" on public.meals;
drop policy if exists "dev_anon_select_demo_meals" on public.meals;
drop policy if exists "dev_anon_select_demo_client" on public.clients;

-- 4) Doğrulama sorgusu
select 'clinic' as tip, c.id::text as id, c.name as ad from public.clinics c
union all
select 'client', cl.id::text, cl.full_name from public.clients cl
union all
select 'dietitian_clinic_id', (u.raw_app_meta_data ->> 'clinic_id'), u.email
from auth.users u where u.email = 'uzman@ornek-klinik.com';
