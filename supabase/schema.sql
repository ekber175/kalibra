-- =====================================================
-- Biricik Beslenme Kliniği — Çok Kiracılı (Multi-Tenant)
-- Klinik Beslenme & HITL AI Kalibrasyon Şeması (KVKK Uyumlu)
-- =====================================================
-- Mimari Kurallar:
--   1. `dietitians` tablosu YOKTUR; diyetisyenin `clinic_id`
--      bilgisi `auth.users.raw_app_meta_data` içinde tutulur.
--   2. Tüm RLS politikaları `public.current_clinic_id()` üzerinden çalışır.
--   3. `anon` rolünün tüm tablolara doğrudan erişimi kapalıdır (42501).
--   4. `ai_calibration_logs` tablosunda ASLA PII kolonu bulunmaz.
-- =====================================================

create extension if not exists "pgcrypto";

-- ---------- 1. TABLOLAR ----------

create table if not exists public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  access_code text not null unique,
  logo_url text,
  primary_color text not null default '#0F5132'
    check (primary_color ~* '^#[0-9a-f]{6}$'),
  secondary_color text not null default '#144D36'
    check (secondary_color ~* '^#[0-9a-f]{6}$'),
  max_clients int not null default 50,
  created_at timestamptz not null default now()
);

create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  full_name text not null,
  email text,
  target_calories int,
  target_protein int,
  target_carbs int,
  target_fat int,
  age int,
  biological_sex text check (biological_sex in ('female', 'male', 'other')),
  height_cm numeric(5,1),
  weight_kg numeric(5,1),
  activity_level text check (
    activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active')
  ),
  primary_goal text,
  allergies text[] not null default '{}'::text[],
  dietary_tags text[] not null default '{}'::text[],
  weekly_focus_note text,
  target_weight_kg numeric(5,1),
  daily_water_goal_ml int not null default 2500,
  created_at timestamptz not null default now()
);

create table if not exists public.meals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  image_url text,
  ai_analysis_raw jsonb,
  total_calories int,
  protein int,
  carbs int,
  fat int,
  meal_type text not null check (meal_type in ('sabah', 'öğle', 'akşam', 'ara')),
  meal_context text,
  ai_kcal_min int,
  ai_kcal_max int,
  ai_confidence_score numeric(4,2),
  ai_uncertainty_reason text,
  estimated_micronutrients jsonb,
  review_status text not null default 'pending_review'
    check (review_status in ('pending_review', 'verified', 'approved', 'calibrated')),
  clinician_kcal int,
  clinician_macros jsonb,
  clinician_note text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- KVKK: Bu tabloda client_id, full_name, email, phone veya image_url KESİNLİKLE yoktur.
create table if not exists public.ai_calibration_logs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  dish_category text not null default 'Öğün',
  portion_label text not null default '1 standart porsiyon',
  ai_midpoint_kcal int,
  clinician_ground_truth_kcal int not null,
  error_delta_pct numeric(6,2),
  clinician_note text,
  created_at timestamptz not null default now()
);

create table if not exists public.client_weight_logs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  weight_kg numeric(5,1) not null check (weight_kg between 20 and 350),
  note text,
  logged_at timestamptz not null default now()
);

create table if not exists public.client_water_logs (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  log_date date not null,
  amount_ml int not null default 0 check (amount_ml between 0 and 12000),
  updated_at timestamptz not null default now(),
  unique (clinic_id, client_id, log_date)
);

create index if not exists idx_clients_clinic_id on public.clients(clinic_id);
create index if not exists idx_meals_client_id on public.meals(client_id);
create index if not exists idx_meals_created_at on public.meals(created_at desc);
create index if not exists idx_cal_logs_clinic_created on public.ai_calibration_logs(clinic_id, created_at desc);
create index if not exists idx_weight_logs_client_logged on public.client_weight_logs(client_id, logged_at asc);
create index if not exists idx_water_logs_client_date on public.client_water_logs(client_id, log_date desc);

-- ---------- 2. ANON ERİŞİM KISITI (42501) & RLS ----------

revoke all on table public.clinics from anon;
revoke all on table public.clients from anon;
revoke all on table public.meals from anon;
revoke all on table public.ai_calibration_logs from anon;
revoke all on table public.client_weight_logs from anon;
revoke all on table public.client_water_logs from anon;

alter table public.clinics enable row level security;
alter table public.clients enable row level security;
alter table public.meals enable row level security;
alter table public.ai_calibration_logs enable row level security;
alter table public.client_weight_logs enable row level security;
alter table public.client_water_logs enable row level security;

create or replace function public.current_clinic_id()
returns uuid
language sql
stable
as $$
  select nullif(auth.jwt() -> 'app_metadata' ->> 'clinic_id', '')::uuid
$$;

-- CLINICS: Diyetisyen yalnızca kendi kliniğini okur/günceller
drop policy if exists "clinic_staff_select" on public.clinics;
create policy "clinic_staff_select" on public.clinics
  for select to authenticated
  using (id = public.current_clinic_id());

drop policy if exists "clinic_staff_update" on public.clinics;
create policy "clinic_staff_update" on public.clinics
  for update to authenticated
  using (id = public.current_clinic_id())
  with check (id = public.current_clinic_id());

-- CLIENTS: Diyetisyen yalnızca kendi kliniğinin danışanlarını yönetir
drop policy if exists "staff_all_clients" on public.clients;
create policy "staff_all_clients" on public.clients
  for all to authenticated
  using (clinic_id = public.current_clinic_id())
  with check (clinic_id = public.current_clinic_id());

-- MEALS: Diyetisyen kendi kliniğinin danışan öğünlerini okur/ekler/günceller/siler
drop policy if exists "staff_all_meals" on public.meals;
create policy "staff_all_meals" on public.meals
  for all to authenticated
  using (
    client_id in (
      select id from public.clients where clinic_id = public.current_clinic_id()
    )
  )
  with check (
    client_id in (
      select id from public.clients where clinic_id = public.current_clinic_id()
    )
  );

-- AI_CALIBRATION_LOGS: Diyetisyen yalnızca kendi kliniğinin anonim kayıtlarını okur
drop policy if exists "staff_select_calibration_logs" on public.ai_calibration_logs;
create policy "staff_select_calibration_logs" on public.ai_calibration_logs
  for select to authenticated
  using (clinic_id = public.current_clinic_id());

-- CLIENT_WEIGHT_LOGS: Diyetisyen yalnızca kendi kliniğinin tartımlarını yönetir
drop policy if exists "staff_all_weight_logs" on public.client_weight_logs;
create policy "staff_all_weight_logs" on public.client_weight_logs
  for all to authenticated
  using (clinic_id = public.current_clinic_id())
  with check (clinic_id = public.current_clinic_id());

-- CLIENT_WATER_LOGS: Diyetisyen yalnızca kendi kliniğinin su kayıtlarını yönetir
drop policy if exists "staff_all_water_logs" on public.client_water_logs;
create policy "staff_all_water_logs" on public.client_water_logs
  for all to authenticated
  using (clinic_id = public.current_clinic_id())
  with check (clinic_id = public.current_clinic_id());

-- ---------- 3. GÜVENLİ RPC FONKSİYONLARI ----------

-- Mobil/Portal davet kodu doğrulama RPC'si (tabloyu anon'a açmadan)
create or replace function public.get_clinic_by_code(p_code text)
returns table (
  id uuid,
  name text,
  logo_url text,
  primary_color text,
  secondary_color text
)
language sql
stable
security definer
set search_path = public
as $$
  select c.id, c.name, c.logo_url, c.primary_color, c.secondary_color
  from public.clinics c
  where upper(trim(c.access_code)) = upper(trim(p_code))
$$;

revoke all on function public.get_clinic_by_code(text) from public;
grant execute on function public.get_clinic_by_code(text) to anon, authenticated;

-- HITL Klinik Öğün Onay & Kalibrasyon RPC'si (PII'sız telemetri yazar)
create or replace function public.calibrate_meal(
  p_meal_id uuid,
  p_clinician_kcal integer,
  p_clinician_macros jsonb,
  p_clinician_note text default null,
  p_dish_category text default 'Öğün',
  p_portion_label text default '1 standart porsiyon'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clinic_id uuid := public.current_clinic_id();
  v_meal public.meals%rowtype;
  v_owner_clinic_id uuid;
  v_ai_mid int;
  v_delta_pct numeric(6,2);
  v_status text;
  v_protein int;
  v_carbs int;
  v_fat int;
begin
  if v_clinic_id is null then
    raise exception 'Yetkisiz erişim: clinic_id bulunamadı' using errcode = '42501';
  end if;

  select m.*, cl.clinic_id
    into v_meal, v_owner_clinic_id
  from public.meals m
  join public.clients cl on cl.id = m.client_id
  where m.id = p_meal_id;

  if not found or v_owner_clinic_id <> v_clinic_id then
    raise exception 'Öğün bulunamadı veya bu kliniğe ait değil' using errcode = '42501';
  end if;

  v_ai_mid := coalesce(
    case
      when v_meal.ai_kcal_min is not null and v_meal.ai_kcal_max is not null
        then round((v_meal.ai_kcal_min + v_meal.ai_kcal_max) / 2.0)::int
      else null
    end,
    v_meal.total_calories
  );

  v_protein := coalesce((p_clinician_macros ->> 'protein')::int, v_meal.protein, 0);
  v_carbs := coalesce((p_clinician_macros ->> 'carbs')::int, v_meal.carbs, 0);
  v_fat := coalesce((p_clinician_macros ->> 'fat')::int, v_meal.fat, 0);

  if v_ai_mid is not null and v_ai_mid > 0 then
    v_delta_pct := round(((p_clinician_kcal - v_ai_mid)::numeric / v_ai_mid::numeric) * 100, 2);
  else
    v_delta_pct := 0;
  end if;

  if v_ai_mid is not null
     and p_clinician_kcal = v_ai_mid
     and v_protein = coalesce(v_meal.protein, 0)
     and v_carbs = coalesce(v_meal.carbs, 0)
     and v_fat = coalesce(v_meal.fat, 0) then
    v_status := 'verified';
  else
    v_status := 'calibrated';
  end if;

  update public.meals
  set
    total_calories = p_clinician_kcal,
    clinician_kcal = p_clinician_kcal,
    clinician_macros = jsonb_build_object('protein', v_protein, 'carbs', v_carbs, 'fat', v_fat),
    protein = v_protein,
    carbs = v_carbs,
    fat = v_fat,
    clinician_note = p_clinician_note,
    review_status = v_status,
    verified_at = now()
  where id = p_meal_id;

  insert into public.ai_calibration_logs (
    clinic_id,
    dish_category,
    portion_label,
    ai_midpoint_kcal,
    clinician_ground_truth_kcal,
    error_delta_pct,
    clinician_note
  ) values (
    v_clinic_id,
    coalesce(nullif(trim(p_dish_category), ''), 'Öğün'),
    coalesce(nullif(trim(p_portion_label), ''), '1 standart porsiyon'),
    v_ai_mid,
    p_clinician_kcal,
    v_delta_pct,
    p_clinician_note
  );

  return jsonb_build_object(
    'meal_id', p_meal_id,
    'review_status', v_status,
    'clinician_kcal', p_clinician_kcal,
    'error_delta_pct', v_delta_pct
  );
end;
$$;

revoke all on function public.calibrate_meal(uuid, integer, jsonb, text, text, text) from public;
grant execute on function public.calibrate_meal(uuid, integer, jsonb, text, text, text) to authenticated;

-- ---------- 4. max_clients KOTASI ----------

create or replace function public.enforce_max_clients()
returns trigger
language plpgsql
as $$
declare
  cnt int;
  lim int;
begin
  select max_clients into lim from public.clinics where id = new.clinic_id;
  select count(*) into cnt from public.clients where clinic_id = new.clinic_id;
  if cnt >= lim then
    raise exception 'Klinik danışan limiti (%) doldu', lim;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_max_clients on public.clients;
create trigger trg_enforce_max_clients
  before insert on public.clients
  for each row execute function public.enforce_max_clients();

-- ---------- 5. ÖRNEK KLİNİK & DEMO DANIŞAN VERİSİ ----------

insert into public.clinics (id, name, access_code, primary_color, secondary_color, max_clients)
values (
  'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
  'Biricik Beslenme Kliniği',
  'BIRICIK-VIP',
  '#0F5132',
  '#144D36',
  50
)
on conflict (access_code) do nothing;

insert into public.clients (
  id, clinic_id, full_name, email, target_calories, target_protein, target_carbs, target_fat,
  age, biological_sex, height_cm, weight_kg, activity_level, primary_goal, daily_water_goal_ml
)
values (
  'b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e',
  'a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d',
  'Demo Danışan',
  'danisan@ornek-klinik.com',
  2000,
  125,
  220,
  65,
  30,
  'female',
  168.0,
  66.5,
  'moderate',
  'Sağlıklı Beslenme',
  2500
)
on conflict (id) do nothing;
