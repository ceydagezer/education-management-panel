-- =====================================================================
-- 02_post_dump_migrations.sql — Dökümden sonraki son değişiklikler
-- =====================================================================
-- 01_schema.sql (supabase/schema.sql) 8 Ekim 2026'dan önce alınmış bir
-- yedektir. Teslim sürümünün arayüzü ondan sonra yapılan şu değişikliklere
-- ihtiyaç duyar; dosyalar supabase/migrations klasöründen birebir alındı:
--
--   20261006  Tahsilat iptali, ödeme denetim kaydı, hakediş anlık kayıtları
--             (dökümde eksik olan: fazladan tablo yetkilerinin kaldırılması
--             ve tahsilatın kalıcı silinmesinin kapatılması)
--   20261008  Öğretmene fazla ödemenin görünmesi (pano özeti, hakediş view)
--   20261009  Öğretmeni güvenli silme (teachers.is_deleted, delete_teacher_safely)
--   20261010  Öğrenci silme: ödenmemiş bakiye / iade kontrolü
--
-- Supabase SQL Editor komutları ayrı ayrı çalıştırabildiği için orijinal
-- dosyalardaki begin/commit satırları çıkarıldı. Tüm komutlar tekrar
-- çalıştırılabilir (create or replace / if not exists); hakediş anlık
-- kayıtları yeniden hesaplanır, çoğalmaz.
--
-- 01_schema.sql'den SONRA çalıştırın. Örnek veriler yüklü bir projede de
-- güvenle çalışır.
-- =====================================================================


-- #####################################################################
-- 20261006_earning_snapshots_and_payment_audit.sql
-- #####################################################################

-- 2026-10-06
-- 1) Hakediş geçmişe dönük değişmesin (ders anındaki ücret ve yüzde sabitlenir)
-- 2) Paket ücreti / ders sayısı değişince geçmiş dersler yeniden fiyatlanmasın
-- 3) Aylık üst sınır: bir öğrenci paketinde ayda en fazla "paketteki ders
--    sayısı" kadar ders hakedişe girer
-- 6) Tahsilatlar kalıcı silinemez; iptal edilir ve her değişiklik loglanır
--
-- 20261005_backdated_group_lesson_participants.sql dosyasından SONRA çalıştırın.
--
-- ÖNEMLİ: Mevcut "Yapıldı" dersler bu migration çalıştığı andaki ücret ve
-- yüzdeyle sabitlenir. Bundan sonra öğretmen yüzdesi, anlaşma ücreti veya
-- paket ders sayısı değişirse yalnız yeni işaretlenen dersler etkilenir.
-- ============================================================
-- A) DERS HAKEDİŞ ANLIK GÖRÜNTÜSÜ (snapshot)
-- ============================================================

create table if not exists public.lesson_earning_snapshots (
  id uuid primary key default gen_random_uuid(),

  lesson_id uuid not null
    references public.lesson_occurrences(id)
    on delete cascade,

  -- Grup dersinde lesson_plan_students.id; bireysel derste null
  participant_id uuid,

  student_id uuid not null,
  student_package_id uuid,
  package_id uuid,

  agreed_price numeric not null default 0,
  lesson_count integer not null default 1,
  unit_price numeric not null default 0,
  commission_rate numeric not null default 0,

  created_at timestamptz not null default now()
);

create unique index if not exists lesson_earning_snapshots_lesson_participant_key
  on public.lesson_earning_snapshots (
    lesson_id,
    coalesce(participant_id, '00000000-0000-0000-0000-000000000000'::uuid)
  );

create index if not exists lesson_earning_snapshots_package_idx
  on public.lesson_earning_snapshots (student_package_id);

alter table public.lesson_earning_snapshots
  enable row level security;

revoke all on table public.lesson_earning_snapshots
  from anon, authenticated;

grant select on table public.lesson_earning_snapshots
  to authenticated;

drop policy if exists "lesson_earning_snapshots_select"
  on public.lesson_earning_snapshots;

create policy "lesson_earning_snapshots_select"
  on public.lesson_earning_snapshots
  for select
  to authenticated
  using (true);

/*
 * Bir dersin hakediş satırlarını o anki ücret ve yüzdeyle yeniden yazar.
 * Ders yapılmadıysa (veya pasifse) satırlar silinir.
 * Katılımcı kuralları 20261005 migration'ıyla aynıdır.
 */
create or replace function private.refresh_lesson_earning_snapshot(
  p_lesson_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_lesson record;
begin
  delete from public.lesson_earning_snapshots les
  where les.lesson_id = p_lesson_id;

  select
    lo.id,
    lo.student_id,
    lo.package_id,
    lo.teacher_id,
    lo.lesson_plan_id,
    lo.lesson_date,
    lo.status,
    lo.is_active,
    lp.lesson_type,
    lp.created_at as plan_created_at,
    coalesce(t.commission_rate, 0)::numeric as commission_rate
  into v_lesson
  from public.lesson_occurrences lo
  left join public.lesson_plans lp
    on lp.id = lo.lesson_plan_id
  left join public.teachers t
    on t.id = lo.teacher_id
  where lo.id = p_lesson_id;

  if not found
    or v_lesson.is_active is distinct from true
    or v_lesson.status not in ('Yapıldı', 'Telafi yapıldı')
  then
    return;
  end if;

  -- Grup dersi: dersin tarihinde grupta olan her katılımcı
  if v_lesson.lesson_type = 'group' then
    insert into public.lesson_earning_snapshots (
      lesson_id,
      participant_id,
      student_id,
      student_package_id,
      package_id,
      agreed_price,
      lesson_count,
      unit_price,
      commission_rate
    )
    select
      v_lesson.id,
      lps.id,
      lps.student_id,
      lps.student_package_id,
      coalesce(sp.package_id, v_lesson.package_id),
      coalesce(sp.agreed_price, p.total_price, 0),
      greatest(coalesce(p.lesson_count::integer, 1), 1),
      coalesce(sp.agreed_price, p.total_price, 0) /
        greatest(coalesce(p.lesson_count::integer, 1), 1)::numeric,
      v_lesson.commission_rate
    from public.lesson_plan_students lps
    left join public.student_packages sp
      on sp.id = lps.student_package_id
    left join public.packages p
      on p.id = coalesce(sp.package_id, v_lesson.package_id)
    where
      lps.lesson_plan_id = v_lesson.lesson_plan_id
      and (
        v_lesson.lesson_date is null
        or lps.joined_at is null
        or lps.joined_at::date <= greatest(
          v_lesson.lesson_date,
          coalesce(
            v_lesson.plan_created_at::date,
            v_lesson.lesson_date
          )
        )
      )
      and (
        lps.is_active = true
        or v_lesson.lesson_date is null
        or lps.updated_at::date >= v_lesson.lesson_date
      );

    if found then
      return;
    end if;
  end if;

  -- Bireysel ders (ve katılımcı kaydı bulunamayan eski grup dersleri)
  insert into public.lesson_earning_snapshots (
    lesson_id,
    participant_id,
    student_id,
    student_package_id,
    package_id,
    agreed_price,
    lesson_count,
    unit_price,
    commission_rate
  )
  select
    v_lesson.id,
    null,
    v_lesson.student_id,
    selected_sp.id,
    v_lesson.package_id,
    coalesce(selected_sp.agreed_price, p.total_price, 0),
    greatest(coalesce(p.lesson_count::integer, 1), 1),
    coalesce(selected_sp.agreed_price, p.total_price, 0) /
      greatest(coalesce(p.lesson_count::integer, 1), 1)::numeric,
    v_lesson.commission_rate
  from (select 1) as one_row
  left join lateral (
    select
      sp.id,
      sp.agreed_price
    from public.student_packages sp
    where
      sp.student_id = v_lesson.student_id
      and sp.package_id = v_lesson.package_id
    order by
      case
        when coalesce(sp.is_active, true) = true then 0
        else 1
      end,
      sp.created_at desc
    limit 1
  ) selected_sp on true
  left join public.packages p
    on p.id = v_lesson.package_id
  where v_lesson.student_id is not null;
end;
$function$;

revoke all on function private.refresh_lesson_earning_snapshot(uuid)
  from public, anon, authenticated;

/*
 * Ders yapıldı/yapılmadı durumuna geçince veya dersin kendisi
 * (öğretmen, öğrenci, paket, tarih) değişince snapshot yenilenir.
 * Yalnız "Yapıldı" -> "Telafi yapıldı" gibi tamamlanmış durumlar
 * arası geçişte ücret yeniden hesaplanmaz.
 */
create or replace function private.lesson_occurrence_earning_snapshot_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE'
    and old.status in ('Yapıldı', 'Telafi yapıldı')
    and new.status in ('Yapıldı', 'Telafi yapıldı')
    and old.is_active is not distinct from new.is_active
    and old.teacher_id is not distinct from new.teacher_id
    and old.student_id is not distinct from new.student_id
    and old.package_id is not distinct from new.package_id
    and old.lesson_plan_id is not distinct from new.lesson_plan_id
    and old.lesson_date is not distinct from new.lesson_date
  then
    return new;
  end if;

  perform private.refresh_lesson_earning_snapshot(new.id);

  return new;
end;
$function$;

revoke all on function private.lesson_occurrence_earning_snapshot_trigger()
  from public, anon, authenticated;

drop trigger if exists lesson_occurrence_earning_snapshot
  on public.lesson_occurrences;

create trigger lesson_occurrence_earning_snapshot
  after insert or update
  on public.lesson_occurrences
  for each row
  execute function private.lesson_occurrence_earning_snapshot_trigger();

-- Mevcut yapılmış dersler bugünkü değerlerle sabitlenir.
do $backfill$
declare
  v_lesson_id uuid;
begin
  for v_lesson_id in
    select lo.id
    from public.lesson_occurrences lo
    where
      lo.is_active = true
      and lo.status in ('Yapıldı', 'Telafi yapıldı')
  loop
    perform private.refresh_lesson_earning_snapshot(v_lesson_id);
  end loop;
end;
$backfill$;

/*
 * Hakediş görünümü artık snapshot'tan okunur.
 * Kolonlar aynı sırada korunur; yeni kolonlar sona eklenir.
 *
 * Aylık üst sınır: aynı öğrenci paketi için takvim ayı içinde tarih/saat
 * sırasıyla ilk "paket ders sayısı" kadar ders hakedişe girer. Fazlası
 * listede görünür (is_over_package_limit = true) ama ücret eklemez.
 * Önceki bir ders iptal edilirse sıradaki ders otomatik olarak sınır
 * içine girer.
 */
create or replace view public.teacher_earning_lessons_view as
with snap as (
  select
    les.*,
    lo.teacher_id,
    lo.day,
    lo.start_time,
    lo.status,
    lo.created_at as lesson_created_at,
    lo.updated_at as lesson_updated_at,
    lo.lesson_date,
    lp.group_id,
    lp.group_name,
    row_number() over (
      partition by
        coalesce(
          les.student_package_id::text,
          les.student_id::text || ':' || coalesce(les.package_id::text, '')
        ),
        date_trunc('month', lo.lesson_date)
      order by
        lo.lesson_date,
        lo.start_time,
        lo.created_at,
        les.lesson_id
    ) as month_sequence
  from public.lesson_earning_snapshots les
  join public.lesson_occurrences lo
    on lo.id = les.lesson_id
  left join public.lesson_plans lp
    on lp.id = lo.lesson_plan_id
  where
    lo.is_active = true
    and lo.status = any (array['Yapıldı'::text, 'Telafi yapıldı'::text])
),

limited as (
  select
    snap.*,
    (
      snap.lesson_date is not null
      and snap.month_sequence > snap.lesson_count
    ) as is_over_limit
  from snap
)

select
  l.lesson_id,
  l.teacher_id,
  t.full_name as teacher_name,
  l.student_id,
  s.full_name as student_name,
  l.student_package_id,
  l.package_id,
  p.name as package_name,
  coalesce(spec.name, ''::text) as instrument,
  l.day,
  l.start_time,
  l.status,
  l.agreed_price,
  l.lesson_count,
  case
    when l.is_over_limit then 0::numeric
    else l.unit_price
  end as unit_price,
  l.commission_rate,
  case
    when l.is_over_limit then 0::numeric
    else l.unit_price * (l.commission_rate / 100::numeric)
  end as teacher_earning,
  l.lesson_created_at as created_at,
  l.lesson_updated_at as updated_at,
  l.lesson_date,
  l.group_id,
  l.group_name,
  case
    when l.participant_id is null then l.lesson_id::text
    else l.lesson_id::text || ':' || l.participant_id::text
  end as earning_row_id,
  l.is_over_limit as is_over_package_limit,
  l.unit_price as full_unit_price
from limited l
join public.teachers t
  on t.id = l.teacher_id
join public.students s
  on s.id = l.student_id
left join public.packages p
  on p.id = l.package_id
left join public.specialties spec
  on spec.id = p.specialty_id;


-- ============================================================
-- B) TAHSİLAT: KALICI SİLME YOK, İPTAL + DEĞİŞİKLİK LOGU
-- ============================================================

/*
 * Güvenlik kontrolü: tahsilat toplayan bir view iptal edilen
 * (is_active = false) kayıtları da sayıyorsa iptal edilen tahsilat
 * rakamlara karışır. Böyle bir view varsa migration durur.
 */
do $check$
declare
  v_views text;
begin
  select string_agg(v.viewname, ', ')
  into v_views
  from pg_views v
  where
    v.schemaname = 'public'
    and v.definition ~* '\mpayments\M'
    and v.definition !~* 'is_active';

  if v_views is not null then
    raise exception
      'Şu view(lar) tahsilatları is_active filtresi olmadan okuyor: %. Bu mesajı geliştiriciye iletin; migration uygulanmadı.',
      v_views;
  end if;
end;
$check$;

alter table public.payments
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid,
  add column if not exists cancel_reason text;

create table if not exists public.payment_audit_log (
  id bigint generated always as identity primary key,
  payment_id uuid not null,
  action text not null
    check (action in ('insert', 'update', 'cancel', 'delete')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create index if not exists payment_audit_log_payment_idx
  on public.payment_audit_log (payment_id, changed_at desc);

alter table public.payment_audit_log
  enable row level security;

revoke all on table public.payment_audit_log
  from anon, authenticated;

grant select on table public.payment_audit_log
  to authenticated;

drop policy if exists "payment_audit_log_select_admin"
  on public.payment_audit_log;

-- Log yalnız admin tarafından okunur; kimse elle yazamaz/silemez.
create policy "payment_audit_log_select_admin"
  on public.payment_audit_log
  for select
  to authenticated
  using ((select private.is_current_user_admin()));

create or replace function private.payment_audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    insert into public.payment_audit_log (
      payment_id, action, new_data, changed_by
    )
    values (
      new.id, 'insert', to_jsonb(new), auth.uid()
    );

    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_action := case
      when old.is_active is distinct from false
        and new.is_active = false
        then 'cancel'
      else 'update'
    end;

    insert into public.payment_audit_log (
      payment_id, action, old_data, new_data, changed_by
    )
    values (
      new.id, v_action, to_jsonb(old), to_jsonb(new), auth.uid()
    );

    return new;
  end if;

  insert into public.payment_audit_log (
    payment_id, action, old_data, changed_by
  )
  values (
    old.id, 'delete', to_jsonb(old), auth.uid()
  );

  return old;
end;
$function$;

revoke all on function private.payment_audit_trigger()
  from public, anon, authenticated;

drop trigger if exists payment_audit
  on public.payments;

create trigger payment_audit
  after insert or update or delete
  on public.payments
  for each row
  execute function private.payment_audit_trigger();

-- Tarayıcıdan tahsilat kalıcı olarak silinemez (yalnız iptal).
revoke delete on table public.payments
  from anon, authenticated;

/*
 * Tahsilat iptali: kaydı silmez, pasife alır; kim/ne zaman/neden
 * bilgisi tutulur.
 */
create or replace function public.cancel_payment(
  p_payment_id uuid,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Oturum bulunamadı.'
      using errcode = '42501';
  end if;

  update public.payments p
  set
    is_active = false,
    cancelled_at = now(),
    cancelled_by = auth.uid(),
    cancel_reason = nullif(trim(coalesce(p_reason, '')), '')
  where
    p.id = p_payment_id
    and p.is_active is distinct from false;

  if not found then
    raise exception 'Tahsilat bulunamadı veya zaten iptal edilmiş.'
      using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.cancel_payment(uuid, text)
  from public, anon;

grant execute on function public.cancel_payment(uuid, text)
  to authenticated;


-- #####################################################################
-- 20261008_show_teacher_overpayment.sql
-- #####################################################################

-- 2026-10-08
-- Öğretmene fazla ödeme görünür hale gelir.
--
-- * teacher_earnings_summary_view.remaining_payment artık 0'da kesilmez:
--   öğretmene hakedişinden fazla ödendiyse değer eksi olur
--   (ör. -500 = öğretmene 500 TL fazla ödendi).
-- * get_dashboard_summary.teacher_remaining öğretmen bazında hesaplanır:
--   önceden tüm öğretmenlerin toplamından hesaplandığı için bir öğretmene
--   yapılan fazla ödeme, diğer öğretmenlere olan borcu düşürüyordu.
--   Artık yalnız alacaklı öğretmenlerin kalanları toplanır.
--
-- Fonksiyon ve view gövdesi canlı veritabanının yedeğinden
-- (supabase/schema.sql) alınmıştır; yalnız yukarıdaki satırlar değişir.
-- Tekrar çalıştırılabilirlik: 20261009 bu view'a teacher_is_deleted kolonu
-- ekler. Dosya ikinci kez çalıştırıldığında aşağıdaki CREATE OR REPLACE kolon
-- düşüremeyeceği için view önce kaldırılır (bağımlı nesnesi yoktur); okuma
-- yetkisi oluşturulduktan sonra yeniden verilir.
drop view if exists public.teacher_earnings_summary_view;

CREATE OR REPLACE VIEW public.teacher_earnings_summary_view WITH (security_invoker = true) AS
 WITH lesson_totals AS (
         SELECT tel.teacher_id,
            count(DISTINCT tel.lesson_id) AS completed_lesson_count,
            COALESCE(sum(tel.unit_price), (0)::numeric) AS total_lesson_amount,
            COALESCE(sum(tel.teacher_earning), (0)::numeric) AS total_earning
           FROM public.teacher_earning_lessons_view tel
          GROUP BY tel.teacher_id
        ), payment_totals AS (
         SELECT tp.teacher_id,
            COALESCE(sum(tp.amount), (0)::numeric) AS total_paid
           FROM public.teacher_payments tp
          WHERE (tp.status = 'Aktif'::text)
          GROUP BY tp.teacher_id
        ), teacher_branches AS (
         SELECT ts.teacher_id,
            string_agg(DISTINCT spec.name, ', '::text ORDER BY spec.name) AS branch
           FROM (public.teacher_specialties ts
             JOIN public.specialties spec ON ((spec.id = ts.specialty_id)))
          GROUP BY ts.teacher_id
        )
 SELECT t.id AS teacher_id,
    t.full_name AS teacher_name,
    COALESCE(tb.branch, ''::text) AS branch,
    COALESCE(t.commission_rate, (0)::numeric) AS commission_rate,
    t.is_active AS teacher_is_active,
    t.status AS teacher_status,
    COALESCE(lt.completed_lesson_count, (0)::bigint) AS completed_lesson_count,
    COALESCE(lt.total_lesson_amount, (0)::numeric) AS total_lesson_amount,
    COALESCE(lt.total_earning, (0)::numeric) AS total_earning,
    COALESCE(pt.total_paid, (0)::numeric) AS total_paid,
    (COALESCE(lt.total_earning, (0)::numeric) - COALESCE(pt.total_paid, (0)::numeric)) AS remaining_payment
   FROM (((public.teachers t
     LEFT JOIN lesson_totals lt ON ((lt.teacher_id = t.id)))
     LEFT JOIN payment_totals pt ON ((pt.teacher_id = t.id)))
     LEFT JOIN teacher_branches tb ON ((tb.teacher_id = t.id)));

-- Okuma yetkisi (view yeniden oluşturulduğunda kaybolmasın diye açıkça verilir)
grant select on table public.teacher_earnings_summary_view to authenticated;
grant select on table public.teacher_earnings_summary_view to service_role;


CREATE OR REPLACE FUNCTION public.get_dashboard_summary(p_today date, p_current_day text, p_upcoming_days integer DEFAULT 7, p_grace_days integer DEFAULT 3) RETURNS TABLE(active_student_count bigint, active_teacher_count bigint, monthly_student_income numeric, monthly_other_income numeric, monthly_income numeric, total_income numeric, total_institution_expense numeric, total_teacher_paid numeric, total_expense numeric, net_cash numeric, total_outstanding numeric, overdue_count bigint, upcoming_count bigint, teacher_remaining numeric, completed_lesson_count bigint, today_lesson_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  with
  student_income as (
    select
      coalesce(
        sum(
          case
            when
              pay.is_active = true
              and date_trunc('month', pay.payment_date) =
                  date_trunc('month', p_today)
              then pay.amount
            else 0
          end
        ),
        0
      )::numeric as monthly_amount,
      coalesce(
        sum(
          case
            when pay.is_active = true
              then pay.amount
            else 0
          end
        ),
        0
      )::numeric as total_amount
    from public.payments pay
  ),

  other_income as (
    select
      coalesce(
        sum(
          case
            when
              oi.status = 'Aktif'
              and date_trunc('month', oi.date) =
                  date_trunc('month', p_today)
              then oi.amount
            else 0
          end
        ),
        0
      )::numeric as monthly_amount,
      coalesce(
        sum(
          case
            when oi.status = 'Aktif'
              then oi.amount
            else 0
          end
        ),
        0
      )::numeric as total_amount
    from public.other_incomes oi
  ),

  institution_expense as (
    select
      coalesce(
        sum(
          case
            when e.status = 'Aktif'
              then e.amount
            else 0
          end
        ),
        0
      )::numeric as total_amount
    from public.expenses e
  ),

  teacher_paid as (
    select
      coalesce(
        sum(
          case
            when tp.status = 'Aktif'
              then tp.amount
            else 0
          end
        ),
        0
      )::numeric as total_amount
    from public.teacher_payments tp
  ),

  staff_paid as (
    select
      coalesce(
        sum(
          case
            when spay.status = 'Aktif'
              then spay.amount
            else 0
          end
        ),
        0
      )::numeric as total_amount
    from public.staff_payments spay
  ),

  receivables as (
    select *
    from public.get_dashboard_receivables(
      p_today,
      p_upcoming_days,
      p_grace_days,
      100000
    )
  ),

  /*
   * Hakediş, Finans ekranıyla aynı kaynaktan hesaplanır:
   * yapılan dersler (lesson_occurrences), grup derslerinde her
   * katılımcının kendi paket ücreti.
   */
  teacher_earning as (
    select
      coalesce(
        sum(tel.teacher_earning),
        0
      )::numeric as total_amount,
      count(distinct tel.lesson_id)::bigint as lesson_count,
      /*
       * Kalan hakediş öğretmen bazında toplanır: bir öğretmene yapılan
       * fazla ödeme, diğer öğretmenlere olan borcu gizlememeli.
       */
      (
        select coalesce(
          sum(greatest(tes.remaining_payment, 0)),
          0
        )
        from public.teacher_earnings_summary_view tes
      )::numeric as remaining_amount
    from public.teacher_earning_lessons_view tel
  )

  select
    (
      select count(*)
      from public.students s
      where
        coalesce(s.is_active, true) = true
        and coalesce(s.status, 'Aktif') not in ('Pasif', 'Arşiv')
    )::bigint,

    (
      select count(*)
      from public.teachers t
      where
        coalesce(t.is_active, true) = true
        and coalesce(t.status, 'Aktif') <> 'Pasif'
    )::bigint,

    si.monthly_amount,
    oi.monthly_amount,

    (
      si.monthly_amount +
      oi.monthly_amount
    )::numeric,

    (
      si.total_amount +
      oi.total_amount
    )::numeric,

    ie.total_amount,
    tp.total_amount,

    (
      ie.total_amount +
      tp.total_amount +
      stp.total_amount
    )::numeric,

    (
      si.total_amount +
      oi.total_amount -
      ie.total_amount -
      tp.total_amount -
      stp.total_amount
    )::numeric,

    coalesce(
      (
        select sum(r.remaining_debt)
        from receivables r
      ),
      0
    )::numeric,

    (
      select count(*)
      from receivables r
      where r.receivable_status = 'Gecikmiş'
    )::bigint,

    (
      select count(*)
      from receivables r
      where r.receivable_status = 'Yaklaşıyor'
    )::bigint,

    te.remaining_amount,

    te.lesson_count,

    (
      select count(*)
      from public.lesson_plans lp
      where
        lp.is_active = true
        and lower(lp.day) = lower(p_current_day)
    )::bigint

  from student_income si
  cross join other_income oi
  cross join institution_expense ie
  cross join teacher_paid tp
  cross join staff_paid stp
  cross join teacher_earning te;
$$;


-- #####################################################################
-- 20261009_teacher_safe_delete.sql
-- #####################################################################

-- 2026-10-09
-- Öğretmen silme: Aktif → Pasif → Sil
--
-- * Yalnız pasif öğretmen silinebilir.
-- * Ders programında aktif dersi veya aktif öğrenci paketi olan
--   öğretmen silinemez (önce başka öğretmene aktarılmalı).
-- * Hakedişi tamamen ödenmemiş (veya fazla ödeme yapılmış) öğretmen
--   silinemez.
-- * Ders / ödeme geçmişi yoksa kayıt tamamen silinir.
-- * Geçmişi varsa kişisel verileri (telefon, e-posta, fotoğraf, CV...)
--   temizlenir ve öğretmen listelerden kalkar; adı geçmiş ders ve
--   ödeme kayıtlarında kalır, böylece hakediş ve gider rakamları bozulmaz.
alter table public.teachers
  add column if not exists is_deleted boolean not null default false,
  add column if not exists deleted_at timestamptz;

/*
 * Hakediş özetine silinme bilgisi eklenir (yeni kolon en sonda).
 * Gövde 20261008_show_teacher_overpayment.sql ile aynıdır.
 */
CREATE OR REPLACE VIEW public.teacher_earnings_summary_view WITH (security_invoker = true) AS
 WITH lesson_totals AS (
         SELECT tel.teacher_id,
            count(DISTINCT tel.lesson_id) AS completed_lesson_count,
            COALESCE(sum(tel.unit_price), (0)::numeric) AS total_lesson_amount,
            COALESCE(sum(tel.teacher_earning), (0)::numeric) AS total_earning
           FROM public.teacher_earning_lessons_view tel
          GROUP BY tel.teacher_id
        ), payment_totals AS (
         SELECT tp.teacher_id,
            COALESCE(sum(tp.amount), (0)::numeric) AS total_paid
           FROM public.teacher_payments tp
          WHERE (tp.status = 'Aktif'::text)
          GROUP BY tp.teacher_id
        ), teacher_branches AS (
         SELECT ts.teacher_id,
            string_agg(DISTINCT spec.name, ', '::text ORDER BY spec.name) AS branch
           FROM (public.teacher_specialties ts
             JOIN public.specialties spec ON ((spec.id = ts.specialty_id)))
          GROUP BY ts.teacher_id
        )
 SELECT t.id AS teacher_id,
    t.full_name AS teacher_name,
    COALESCE(tb.branch, ''::text) AS branch,
    COALESCE(t.commission_rate, (0)::numeric) AS commission_rate,
    t.is_active AS teacher_is_active,
    t.status AS teacher_status,
    COALESCE(lt.completed_lesson_count, (0)::bigint) AS completed_lesson_count,
    COALESCE(lt.total_lesson_amount, (0)::numeric) AS total_lesson_amount,
    COALESCE(lt.total_earning, (0)::numeric) AS total_earning,
    COALESCE(pt.total_paid, (0)::numeric) AS total_paid,
    (COALESCE(lt.total_earning, (0)::numeric) - COALESCE(pt.total_paid, (0)::numeric)) AS remaining_payment,
    t.is_deleted AS teacher_is_deleted
   FROM (((public.teachers t
     LEFT JOIN lesson_totals lt ON ((lt.teacher_id = t.id)))
     LEFT JOIN payment_totals pt ON ((pt.teacher_id = t.id)))
     LEFT JOIN teacher_branches tb ON ((tb.teacher_id = t.id)));

-- Okuma yetkisi (view yeniden oluşturulduğunda kaybolmasın diye açıkça verilir)
grant select on table public.teacher_earnings_summary_view to authenticated;
grant select on table public.teacher_earnings_summary_view to service_role;


drop function if exists public.delete_teacher_safely(uuid);

create function public.delete_teacher_safely(
  p_teacher_id uuid
)
returns table(
  result text,
  photo_path text,
  cv_file_path text
)
language plpgsql
set search_path = ''
as $function$
declare
  v_teacher record;
  v_remaining numeric := 0;
  v_active_plan_count bigint := 0;
  v_active_package_count bigint := 0;
  v_has_history boolean := false;
begin
  select
    t.id,
    t.is_active,
    t.is_deleted,
    t.photo_path,
    t.cv_file_path
  into v_teacher
  from public.teachers t
  where t.id = p_teacher_id
  for update;

  if not found then
    raise exception
      'Öğretmen bulunamadı.'
      using errcode = 'P0002';
  end if;

  if v_teacher.is_deleted then
    raise exception
      'Bu öğretmen zaten silinmiş.'
      using errcode = '22023';
  end if;

  if v_teacher.is_active is distinct from false then
    raise exception
      'Yalnızca pasif öğretmenler silinebilir. Önce öğretmeni pasife alınız.'
      using errcode = '22023';
  end if;

  select count(*)
  into v_active_plan_count
  from public.lesson_plans lp
  where
    lp.teacher_id = p_teacher_id
    and lp.is_active = true;

  if v_active_plan_count > 0 then
    raise exception
      'Öğretmenin ders programında % aktif dersi var. Önce bu dersleri silin veya başka bir öğretmene aktarın.',
      v_active_plan_count
      using errcode = '22023';
  end if;

  select count(*)
  into v_active_package_count
  from public.student_packages sp
  where
    sp.default_teacher_id = p_teacher_id
    and sp.is_active = true;

  if v_active_package_count > 0 then
    raise exception
      'Öğretmen % aktif öğrenci paketinde atanmış öğretmen olarak görünüyor. Önce bu paketlere başka bir öğretmen atayın.',
      v_active_package_count
      using errcode = '22023';
  end if;

  select coalesce(tes.remaining_payment, 0)
  into v_remaining
  from public.teacher_earnings_summary_view tes
  where tes.teacher_id = p_teacher_id;

  v_remaining := coalesce(v_remaining, 0);

  if v_remaining > 0 then
    raise exception
      'Öğretmenin % TL ödenmemiş hakedişi var. Hakediş tamamen ödenmeden öğretmen silinemez.',
      round(v_remaining, 2)
      using errcode = '22023';
  end if;

  if v_remaining < 0 then
    raise exception
      'Öğretmene hakedişinden % TL fazla ödeme yapılmış. Bu fark kapatılmadan öğretmen silinemez.',
      round(abs(v_remaining), 2)
      using errcode = '22023';
  end if;

  select
    exists (
      select 1 from public.lesson_occurrences lo
      where lo.teacher_id = p_teacher_id
    )
    or exists (
      select 1 from public.lesson_plans lp
      where lp.teacher_id = p_teacher_id
    )
    or exists (
      select 1 from public.student_packages sp
      where sp.default_teacher_id = p_teacher_id
    )
    or exists (
      select 1 from public.teacher_payments tp
      where tp.teacher_id = p_teacher_id
    )
    or exists (
      select 1 from public.payments pay
      where pay.teacher_id = p_teacher_id
    )
  into v_has_history;

  /*
   * Geçmişi olmayan kayıt: tamamen sil.
   * teacher_specialties CASCADE ile, lesson_groups.default_teacher_id
   * SET NULL ile temizlenir. Beklenmeyen bir FK çıkarsa
   * kişisel veri temizliğine düşülür.
   */
  if not v_has_history then
    begin
      delete from public.teachers t
      where t.id = p_teacher_id;

      return query
      select
        'deleted'::text,
        v_teacher.photo_path,
        v_teacher.cv_file_path;

      return;
    exception
      when foreign_key_violation then
        null;
    end;
  end if;

  /*
   * Geçmişi olan kayıt: kişisel verileri sil, adı ve rakamları koru.
   * Branşlar raporlarda görünmeye devam etsin diye silinmez.
   */
  update public.lesson_groups lg
  set default_teacher_id = null
  where lg.default_teacher_id = p_teacher_id;

  update public.teachers t
  set
    phone = null,
    email = null,
    birth_date = null,
    gender = null,
    notes = null,
    photo_path = null,
    cv_file_path = null,
    cv_file_name = null,
    payment_day = null,
    is_active = false,
    status = 'Pasif',
    is_deleted = true,
    deleted_at = now()
  where t.id = p_teacher_id;

  return query
  select
    'anonymized'::text,
    v_teacher.photo_path,
    v_teacher.cv_file_path;
end;
$function$;

revoke all on function public.delete_teacher_safely(uuid)
from public, anon;

grant execute on function public.delete_teacher_safely(uuid)
to authenticated;

comment on function public.delete_teacher_safely(uuid) is
'Pasif ve hakedişi tamamen ödenmiş öğretmeni siler. Geçmişi yoksa kalıcı siler; varsa kişisel verilerini temizleyip listelerden kaldırır, geçmiş ders ve ödeme kayıtlarını korur.';


-- #####################################################################
-- 20261010_student_delete_requires_settled_balance.sql
-- #####################################################################

-- 2026-10-10
-- Öğrenci silme: alacak / iade kapanmadan silinemez
--
-- Neden: 20261003_student_package_settlement.sql bu kontrolleri
-- delete_student_safely fonksiyonuna eklemişti; ancak ardından çalışan
-- 20261003_simplify_student_lifecycle_delete.sql fonksiyonu baştan
-- oluşturduğu için kontroller canlı veritabanında kaybolmuştu.
--
-- Silme artık şu durumlarda engellenir:
-- 1. Öğrencinin açık (aktif) paketi var.
-- 2. Hesabı kapatılmış bir pakette kapanmamış alacak veya iade var
--    (get_open_student_settlements).
-- 3. Hesabı hiç kapatılmadan sonlandırılmış bir pakette yapılan
--    derslerin tutarı alınan tahsilattan fazla (ödenmemiş ders).
--
-- Fonksiyonun geri kalanı (silme / anonimleştirme) canlı sürümle aynıdır.
create or replace function public.delete_student_safely(
  p_student_id uuid
)
returns table(
  result text,
  payment_count bigint,
  lesson_occurrence_count bigint
)
language plpgsql
set search_path = ''
as $function$
declare
  v_student record;
  v_payment_count bigint := 0;
  v_lesson_occurrence_count bigint := 0;
  v_anonymous_tc_no text;
  v_unpaid_amount numeric := 0;
begin
  select
    s.id,
    s.is_active,
    coalesce(s.is_anonymized, false) as is_anonymized
  into v_student
  from public.students s
  where s.id = p_student_id
  for update;

  if not found then
    raise exception
      'Öğrenci bulunamadı.'
      using errcode = 'P0002';
  end if;

  if v_student.is_anonymized then
    raise exception
      'Bu öğrenci zaten silinmiş.'
      using errcode = '22023';
  end if;

  if v_student.is_active is distinct from false then
    raise exception
      'Yalnızca pasif öğrenciler silinebilir. Önce öğrenciyi pasife alınız.'
      using errcode = '22023';
  end if;

  -- 1. Açık paket
  if exists (
    select 1
    from public.student_packages sp
    where
      sp.student_id = p_student_id
      and sp.is_active = true
  ) then
    raise exception
      'Öğrencinin açık paketleri var. Silmeden önce "Hesabı Kapat" ile paketlerini kapatınız.'
      using errcode = '22023';
  end if;

  -- 2. Hesabı kapatılmış ama alacak / iadesi kapanmamış paket
  if exists (
    select 1
    from public.get_open_student_settlements() os
    where os.student_id = p_student_id
  ) then
    raise exception
      'Öğrencinin kapanmamış alacak veya iade kaydı var. Tahsilatlar sayfasındaki "Ayrılan Öğrenci Hesapları" bölümünden kapatınız.'
      using errcode = '22023';
  end if;

  -- 3. Hesabı kapatılmadan sonlandırılmış pakette ödenmemiş ders
  select coalesce(sum(greatest(x.lesson_amount - x.paid_amount, 0)), 0)
  into v_unpaid_amount
  from (
    select
      sp.id,
      coalesce((
        select sum(tel.unit_price)
        from public.teacher_earning_lessons_view tel
        where tel.student_package_id = sp.id
      ), 0) as lesson_amount,
      coalesce((
        select sum(p.amount)
        from public.payments p
        where
          p.student_package_id = sp.id
          and p.is_active = true
      ), 0) as paid_amount
    from public.student_packages sp
    where
      sp.student_id = p_student_id
      and sp.settlement_amount is null
  ) x;

  if v_unpaid_amount > 0.009 then
    raise exception
      'Öğrencinin ödenmemiş % TL ders tutarı var. Alacak tahsil edilmeden veya hesabı kapatılmadan öğrenci silinemez.',
      round(v_unpaid_amount, 2)
      using errcode = '22023';
  end if;

  select count(*)
  into v_payment_count
  from public.payments p
  where p.student_id = p_student_id;

  select count(*)
  into v_lesson_occurrence_count
  from public.lesson_occurrences lo
  where lo.student_id = p_student_id;

  /*
   * Geçmişi olmayan kayıt: tamamen sil.
   * Beklenmeyen bir bağlantı (FK) çıkarsa alt işlem geri alınır ve
   * anonimleştirmeye düşülür; böylece silme işlemi hiçbir zaman yarım kalmaz.
   */
  if v_payment_count = 0 and v_lesson_occurrence_count = 0 then
    begin
      delete from public.lesson_plan_students lps
      where lps.student_id = p_student_id;

      delete from public.lesson_group_students lgs
      where lgs.student_id = p_student_id;

      delete from public.lesson_plans lp
      where lp.student_id = p_student_id;

      delete from public.student_packages sp
      where sp.student_id = p_student_id;

      delete from public.student_guardians sg
      where sg.student_id = p_student_id;

      delete from public.students s
      where s.id = p_student_id;

      return query
      select
        'deleted'::text,
        v_payment_count,
        v_lesson_occurrence_count;

      return;
    exception
      when foreign_key_violation then
        null;
    end;
  end if;

  /*
   * Geçmişi olan kayıt: kişisel verileri sil, rakamları koru.
   */
  v_anonymous_tc_no := left(
    regexp_replace(p_student_id::text, '[^0-9]', '', 'g') ||
      '00000000000',
    11
  );

  while exists (
    select 1
    from public.students s
    where
      s.tc_no = v_anonymous_tc_no
      and s.id <> p_student_id
  ) loop
    v_anonymous_tc_no := lpad(
      floor(random() * 100000000000)::bigint::text,
      11,
      '0'
    );
  end loop;

  delete from public.student_guardians sg
  where sg.student_id = p_student_id;

  update public.lesson_plan_students lps
  set
    is_active = false,
    updated_at = now()
  where
    lps.student_id = p_student_id
    and lps.is_active = true;

  update public.lesson_group_students lgs
  set
    is_active = false,
    left_at = coalesce(lgs.left_at, now()),
    updated_at = now()
  where
    lgs.student_id = p_student_id
    and lgs.is_active = true;

  update public.student_packages sp
  set
    is_active = false,
    status = 'Sonlandırıldı',
    ended_at = coalesce(sp.ended_at, current_date),
    end_reason = coalesce(sp.end_reason, 'Öğrenci silindi')
  where
    sp.student_id = p_student_id
    and sp.is_active = true;

  update public.students s
  set
    tc_no = v_anonymous_tc_no,
    full_name =
      'Silinmiş Öğrenci #' || left(p_student_id::text, 8),
    gender = null,
    birth_date = null,
    phone = null,
    email = null,
    address = null,
    mother_name = null,
    mother_phone = null,
    father_name = null,
    father_phone = null,
    notes = null,
    passive_reason = null,
    is_active = false,
    status = 'Pasif',
    is_archived = false,
    archived_at = null,
    archive_reason = null,
    retention_review_date = null,
    retention_status = 'Anonimleştirildi',
    is_anonymized = true,
    anonymized_at = current_date
  where s.id = p_student_id;

  return query
  select
    'anonymized'::text,
    v_payment_count,
    v_lesson_occurrence_count;
end;
$function$;

revoke all on function public.delete_student_safely(uuid)
from public, anon;

grant execute on function public.delete_student_safely(uuid)
to authenticated;

comment on function public.delete_student_safely(uuid) is
'Pasif ve alacağı kapanmış öğrenciyi siler. Tahsilat ve ders geçmişi yoksa tüm bağlı kayıtlarıyla kalıcı siler; varsa kişisel verileri anonimleştirip öğrenciyi listelerden kaldırır, geçmiş finans ve ders kayıtlarını isimsiz korur.';
