-- =====================================================================
-- 07_staff_members.sql — Personel kartları
-- =====================================================================
-- Personeller bir kez tanımlanır (ad soyad, görev, maaş, maaş günü);
-- personel ödemeleri bu karta bağlanır. Ödemelerdeki ad ve görev o
-- anki hâliyle saklanmaya devam eder, eski raporlar değişmez.
--
-- Erişim: personel kartları (maaş, telefon) yalnız admin kullanıcılara
-- açıktır. staff_payments tablosunun mevcut erişim kuralları
-- değiştirilmez; Finans ve Ana Sayfa toplamları herkes için doğru kalır.
--
-- Mevcut ödemelerdeki kişiler (ad + görev) otomatik olarak personel
-- kartına dönüştürülür ve ödemeleri bu kartlara bağlanır. Hiçbir kayıt
-- silinmez.
--
-- Tekrar çalıştırılabilir; SQL Editor komutları ayrı ayrı çalıştırsa da
-- her komut kendi başına güvenlidir.
-- =====================================================================

create table if not exists public.staff_members (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  role_title text not null,
  phone text,
  email text,
  start_date date,
  monthly_salary numeric(12,2),
  salary_day smallint,
  note text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_members_full_name_check
    check (btrim(full_name) <> ''),
  constraint staff_members_role_title_check
    check (btrim(role_title) <> ''),
  constraint staff_members_monthly_salary_check
    check (monthly_salary is null or monthly_salary >= 0),
  constraint staff_members_salary_day_check
    check (salary_day is null or salary_day between 1 and 31)
);

comment on table public.staff_members is
  'Kurum personeli (öğretmenler hariç). Maaş bilgisi içerdiği için yalnız admin erişir.';

-- Aynı ad ve görevle ikinci aktif kart açılmasın
create unique index if not exists staff_members_active_name_role_uidx
  on public.staff_members (lower(btrim(full_name)), lower(btrim(role_title)))
  where is_active;

drop trigger if exists staff_members_set_updated_at on public.staff_members;

create trigger staff_members_set_updated_at
  before update on public.staff_members
  for each row execute function public.set_updated_at();

alter table public.staff_members enable row level security;

revoke all on table public.staff_members from anon;
revoke all on table public.staff_members from authenticated;
-- Silme yok: ayrılan personel pasife alınır, geçmiş ödemeleri bağlı kalır
grant select, insert, update on table public.staff_members to authenticated;
grant all on table public.staff_members to service_role;

drop policy if exists staff_members_admin_select on public.staff_members;
create policy staff_members_admin_select
  on public.staff_members for select to authenticated
  using ((select private.is_current_user_admin()));

drop policy if exists staff_members_admin_insert on public.staff_members;
create policy staff_members_admin_insert
  on public.staff_members for insert to authenticated
  with check ((select private.is_current_user_admin()));

drop policy if exists staff_members_admin_update on public.staff_members;
create policy staff_members_admin_update
  on public.staff_members for update to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

-- Ödeme -> personel kartı bağlantısı (eski kayıtlar için boş olabilir)
alter table public.staff_payments
  add column if not exists staff_member_id uuid
    references public.staff_members (id) on delete set null;

create index if not exists staff_payments_staff_member_idx
  on public.staff_payments (staff_member_id);

-- Mevcut ödemelerdeki kişilerden personel kartı oluştur.
-- Maaş ve maaş günü, kişinin en son aktif "Maaş" ödemesinden alınır.
insert into public.staff_members (
  full_name,
  role_title,
  start_date,
  monthly_salary,
  salary_day
)
select
  people.full_name,
  people.role_title,
  people.first_payment_date,
  last_salary.amount,
  extract(day from last_salary.payment_date)::smallint
from (
  select
    min(btrim(sp.staff_name)) as full_name,
    min(btrim(sp.role_title)) as role_title,
    lower(btrim(sp.staff_name)) as name_key,
    lower(btrim(sp.role_title)) as role_key,
    min(sp.payment_date) as first_payment_date
  from public.staff_payments sp
  group by lower(btrim(sp.staff_name)), lower(btrim(sp.role_title))
) people
left join lateral (
  select sp.amount, sp.payment_date
  from public.staff_payments sp
  where lower(btrim(sp.staff_name)) = people.name_key
    and lower(btrim(sp.role_title)) = people.role_key
    and sp.payment_type = 'Maaş'
    and sp.status = 'Aktif'
  order by sp.payment_date desc, sp.created_at desc
  limit 1
) last_salary on true
where not exists (
  select 1
  from public.staff_members m
  where lower(btrim(m.full_name)) = people.name_key
    and lower(btrim(m.role_title)) = people.role_key
);

update public.staff_payments sp
set staff_member_id = m.id
from public.staff_members m
where sp.staff_member_id is null
  and lower(btrim(m.full_name)) = lower(btrim(sp.staff_name))
  and lower(btrim(m.role_title)) = lower(btrim(sp.role_title));

-- Sonuç
select
  (select count(*) from public.staff_members) as personel_karti,
  (select count(*) from public.staff_payments where staff_member_id is not null) as bagli_odeme,
  (select count(*) from public.staff_payments where staff_member_id is null) as bagsiz_odeme;
