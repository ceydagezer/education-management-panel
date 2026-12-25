-- =====================================================================
-- 10 · Kurum ayarları
-- =====================================================================
-- Tekrar çalıştırılabilir. Hiçbir kaydı silmez.
--
-- Tek satırlık ayar tablosu (id = 1):
--   - kurum adı, telefon, adres (makbuz ve belgelerin başlığı),
--   - tahsilat tolerans süresi ve "yaklaşan tahsilat" süresi (gün),
--   - eğitim yılının başladığı ay (işaretlenmemiş ders kontrolü).
-- Giriş yapan herkes okur; yalnız admin değiştirir.
--
-- Çalıştırma sırası: ... → 09 → 10 → 06
-- =====================================================================

create table if not exists public.institution_settings (
  id smallint primary key default 1,
  institution_name text not null default '',
  phone text not null default '',
  address text not null default '',
  grace_days integer not null default 3,
  upcoming_days integer not null default 7,
  academic_year_start_month integer not null default 9,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint institution_settings_single_row check (id = 1),
  constraint institution_settings_grace_days check (grace_days between 0 and 30),
  constraint institution_settings_upcoming_days check (upcoming_days between 1 and 60),
  constraint institution_settings_start_month check (academic_year_start_month between 1 and 12),
  constraint institution_settings_name_length check (char_length(institution_name) <= 120)
);

insert into public.institution_settings (id)
values (1)
on conflict (id) do nothing;

drop trigger if exists institution_settings_set_updated_at on public.institution_settings;
create trigger institution_settings_set_updated_at
  before update on public.institution_settings
  for each row execute function public.set_updated_at();

alter table public.institution_settings enable row level security;

revoke all on table public.institution_settings from anon;
revoke all on table public.institution_settings from authenticated;
grant select, update on table public.institution_settings to authenticated;
grant all on table public.institution_settings to service_role;

drop policy if exists institution_settings_read on public.institution_settings;
create policy institution_settings_read
  on public.institution_settings for select to authenticated
  using (true);

drop policy if exists institution_settings_admin_update on public.institution_settings;
create policy institution_settings_admin_update
  on public.institution_settings for update to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

select * from public.institution_settings;
