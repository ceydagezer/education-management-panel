-- =====================================================================
-- 04_seed.sql — Tamamen kurgusal örnek veriler
-- =====================================================================
-- Kişi adları, telefonlar, e-postalar ve TC numaraları uydurmadır.
--   * E-postalar ayrılmış example.com alan adını kullanır.
--   * Telefonlar 0555 000 .. .. biçimindedir.
--   * TC numaralarının son hanesi bilerek yanlış hesaplanmıştır; bu
--     nedenle hiçbir gerçek kişiye ait olamazlar (uygulama yalnızca
--     11 hane kontrolü yapar).
--
-- Tüm tarihler betiğin çalıştırıldığı güne (current_date) göre
-- hesaplanır; böylece panelde gecikmiş, yaklaşan ve ödenmiş
-- tahsilatlar, geçmiş dersler ve hakedişler anlamlı görünür.
--
-- NASIL ÇALIŞIR
--   Bütün kurulum TEK bir DO komutudur. PostgreSQL tek bir komutu
--   bölünmez bir işlem (transaction) olarak çalıştırır: herhangi bir
--   adımda hata olursa hiçbir kayıt yazılmaz. Supabase SQL Editor'ün
--   komutları nasıl gönderdiğinden bağımsızdır; yardımcı fonksiyon ve
--   tablolar aynı komutun içinde geçici (pg_temp) olarak oluşturulur
--   ve işlem bitince kaybolur.
--
--   Başlangıçta öğrenci, ders, tahsilat ve finans tablolarının boş
--   olduğu kontrol edilir; doluysa hangi tabloların dolu olduğu
--   yazılır ve hiçbir şey değiştirilmez (önce 04b_reset_sample_data.sql
--   çalıştırılmalıdır). Önceki yarım kalmış bir denemeden kalan branş,
--   öğretmen ve paket kayıtları ise atlanır.
--
--   Tablolar, RLS politikaları ve kullanıcı hesapları değiştirilmez;
--   yalnızca kayıt eklenir. Ders kayıtları eklenirken mevcut trigger'lar
--   hakediş anlık kayıtlarını ve tahsilat denetim kayıtlarını
--   otomatik oluşturur.
--
-- 01-03'ten SONRA çalıştırın.
-- =====================================================================

do $seed$
declare
  v_filled_tables text;
begin
  -- -------------------------------------------------------------------
  -- Ön kontrol: örnek veri yalnızca boş iş tablolarına yüklenir
  -- -------------------------------------------------------------------
  select string_agg(table_name || ' (' || row_count || ')', ', ')
  into v_filled_tables
  from (
    values
      ('students', (select count(*) from public.students)),
      ('student_guardians', (select count(*) from public.student_guardians)),
      ('student_packages', (select count(*) from public.student_packages)),
      ('payments', (select count(*) from public.payments)),
      ('lesson_groups', (select count(*) from public.lesson_groups)),
      ('lesson_group_students', (select count(*) from public.lesson_group_students)),
      ('lesson_plans', (select count(*) from public.lesson_plans)),
      ('lesson_plan_students', (select count(*) from public.lesson_plan_students)),
      ('lesson_occurrences', (select count(*) from public.lesson_occurrences)),
      ('teacher_payments', (select count(*) from public.teacher_payments)),
      ('staff_payments', (select count(*) from public.staff_payments)),
      ('expenses', (select count(*) from public.expenses)),
      ('other_incomes', (select count(*) from public.other_incomes))
  ) as counts(table_name, row_count)
  where row_count > 0;

  if v_filled_tables is not null then
    raise exception
      'Örnek veriler yüklenmedi; şu tablolarda kayıt var: %. Önce 04b_reset_sample_data.sql dosyasını çalıştırın.',
      v_filled_tables;
  end if;

  -- Önceki sürümün denemelerinden kalmış olabilecek yardımcı şema
  drop schema if exists seed_tmp cascade;

  -- ---------------------------------------------------------------------
  -- Yardımcı fonksiyonlar (bu komutun oturumunda geçici)
  -- ---------------------------------------------------------------------

  -- Ayın p_day. günü; ay daha kısaysa ayın son günü
  -- (uygulamadaki createDueDate ile aynı kural)
  create or replace function pg_temp.due_on(
    p_month date,
    p_day integer
  )
  returns date
  language sql
  immutable
  as $$
    select
      date_trunc('month', p_month)::date
      + least(
          p_day,
          extract(
            day from (
              date_trunc('month', p_month)
              + interval '1 month - 1 day'
            )
          )::integer
        )
      - 1
  $$;

  -- Geçersiz kontrol haneli, 11 haneli kurgusal TC numarası
  create or replace function pg_temp.fake_tc(
    p_number integer
  )
  returns text
  language plpgsql
  immutable
  as $$
  declare
    v_body text := '9' || lpad(p_number::text, 9, '0');
    v_sum integer := 0;
    v_index integer;
  begin
    for v_index in 1..10 loop
      v_sum := v_sum + substr(v_body, v_index, 1)::integer;
    end loop;

    -- Gerçek algoritmada 11. hane = toplam mod 10; bilerek +1
    return v_body || ((v_sum + 1) % 10)::text;
  end;
  $$;

  -- "Aralık 2026" biçiminde dönem adı (sunucu dil ayarından bağımsız)
  create or replace function pg_temp.month_label(
    p_date date
  )
  returns text
  language sql
  immutable
  as $$
    select
      (array['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
             'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'])[extract(month from p_date)::integer]
      || ' ' || extract(year from p_date)::integer
  $$;

  -- Haftanın günü adı -> ISO gün numarası (Pazartesi = 1)
  create or replace function pg_temp.day_number(
    p_day text
  )
  returns integer
  language sql
  immutable
  as $$
    select array_position(
      array['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'],
      p_day
    )
  $$;


  -- ---------------------------------------------------------------------
  -- 1) Branşlar
  -- ---------------------------------------------------------------------

  insert into public.specialties (id, name)
  values
    ('a0000000-0000-4000-8000-000000000001', 'Gitar'),
    ('a0000000-0000-4000-8000-000000000002', 'Piyano'),
    ('a0000000-0000-4000-8000-000000000003', 'Keman'),
    ('a0000000-0000-4000-8000-000000000004', 'Bateri'),
    ('a0000000-0000-4000-8000-000000000005', 'Şan'),
    ('a0000000-0000-4000-8000-000000000006', 'Robotik Kodlama')
  on conflict do nothing;


  -- ---------------------------------------------------------------------
  -- 2) Öğretmenler
  -- ---------------------------------------------------------------------

  insert into public.teachers (
    id, full_name, phone, email, birth_date, gender,
    commission_rate, payment_day, notes,
    status, is_active, passive_date, passive_reason
  )
  values
    ('b0000000-0000-4000-8000-000000000001', 'Elif Aksoy', '0555 000 10 01', 'elif.aksoy@example.com', '1990-04-12', 'Kadın', 45, 5, 'Klasik ve akustik gitar. Hafta içi öğleden sonra müsait.', 'Aktif', true, null, null),
    ('b0000000-0000-4000-8000-000000000002', 'Burak Şen', '0555 000 10 02', 'burak.sen@example.com', '1987-09-03', 'Erkek', 50, 10, 'Konservatuvar mezunu piyanist.', 'Aktif', true, null, null),
    ('b0000000-0000-4000-8000-000000000003', 'Zeynep Kılıç', '0555 000 10 03', 'zeynep.kilic@example.com', '1993-01-25', 'Kadın', 50, 5, 'Keman ve şan dersleri.', 'Aktif', true, null, null),
    ('b0000000-0000-4000-8000-000000000004', 'Mert Doğan', '0555 000 10 04', 'mert.dogan@example.com', '1991-11-08', 'Erkek', 40, 15, null, 'Aktif', true, null, null),
    ('b0000000-0000-4000-8000-000000000005', 'Selin Arslan', '0555 000 10 05', 'selin.arslan@example.com', '1995-06-30', 'Kadın', 45, 10, 'Robotik kodlama ve temel algoritma eğitimi.', 'Aktif', true, null, null),
    ('b0000000-0000-4000-8000-000000000006', 'Kaan Yurt', '0555 000 10 06', 'kaan.yurt@example.com', '1989-02-17', 'Erkek', 45, 5, null, 'Pasif', false, current_date - 75, 'Başka bir şehre taşındı.')
  on conflict do nothing;

  insert into public.teacher_specialties (teacher_id, specialty_id)
  values
    ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001'),
    ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002'),
    ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000003'),
    ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000005'),
    ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000004'),
    ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000006'),
    ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000001')
  on conflict do nothing;


  -- ---------------------------------------------------------------------
  -- 3) Paketler (birim ücret = toplam ücret / ders sayısı)
  -- ---------------------------------------------------------------------

  insert into public.packages (
    id, name, specialty_id, duration_minutes, lesson_count, total_price, unit_price
  )
  values
    ('c0000000-0000-4000-8000-000000000001', 'Aylık Gitar Özel Ders', 'a0000000-0000-4000-8000-000000000001', 45, 4, 4000, 1000),
    ('c0000000-0000-4000-8000-000000000002', 'Aylık Piyano Özel Ders', 'a0000000-0000-4000-8000-000000000002', 45, 4, 4400, 1100),
    ('c0000000-0000-4000-8000-000000000003', 'Aylık Keman Özel Ders', 'a0000000-0000-4000-8000-000000000003', 45, 4, 4200, 1050),
    ('c0000000-0000-4000-8000-000000000004', 'Aylık Bateri Özel Ders', 'a0000000-0000-4000-8000-000000000004', 45, 4, 4000, 1000),
    ('c0000000-0000-4000-8000-000000000005', 'Aylık Şan Özel Ders', 'a0000000-0000-4000-8000-000000000005', 45, 4, 3800, 950),
    ('c0000000-0000-4000-8000-000000000006', 'Robotik Kodlama Grup', 'a0000000-0000-4000-8000-000000000006', 60, 4, 3000, 750),
    ('c0000000-0000-4000-8000-000000000007', 'Gitar Grup Dersi', 'a0000000-0000-4000-8000-000000000001', 60, 4, 2500, 625)
  on conflict do nothing;


  -- ---------------------------------------------------------------------
  -- 4) Öğrenciler ve velileri
  -- ---------------------------------------------------------------------

  drop table if exists pg_temp.seed_students;

  create temp table seed_students (
    no integer primary key,
    full_name text,
    gender text,
    age_years integer,
    registered_days_ago integer,
    guardian_name text,
    guardian_relationship text,
    second_guardian_name text,
    second_guardian_relationship text
  ) on commit drop;

  insert into pg_temp.seed_students
  values
    (1,  'Ada Yıldırım',     'Kadın', 9,  190, 'Derya Yıldırım',  'Anne',  'Onur Yıldırım',  'Baba'),
    (2,  'Deniz Korkmaz',    'Erkek', 12, 175, 'Serkan Korkmaz',  'Baba',  null, null),
    (3,  'Ece Toprak',       'Kadın', 14, 160, 'Gamze Toprak',    'Anne',  null, null),
    (4,  'Efe Güneş',        'Erkek', 10, 150, 'Pınar Güneş',     'Anne',  'Tolga Güneş',    'Baba'),
    (5,  'Defne Çelik',      'Kadın', 8,  140, 'Aylin Çelik',     'Anne',  null, null),
    (6,  'Arda Özkan',       'Erkek', 15, 135, 'Murat Özkan',     'Baba',  null, null),
    (7,  'Lina Aydın',       'Kadın', 11, 120, 'Sevgi Aydın',     'Anne',  null, null),
    (8,  'Kerem Bulut',      'Erkek', 13, 115, 'Nur Bulut',       'Anne',  'Hakan Bulut',    'Baba'),
    (9,  'Mira Kaya',        'Kadın', 7,  110, 'Ebru Kaya',       'Anne',  null, null),
    (10, 'Alp Erdem',        'Erkek', 9,  100, 'Hülya Erdem',     'Anne',  null, null),
    (11, 'Nehir Polat',      'Kadın', 12, 95,  'Fatih Polat',     'Baba',  null, null),
    (12, 'Can Tekin',        'Erkek', 16, 90,  'Gülşen Tekin',    'Anne',  null, null),
    (13, 'Zehra Uçar',       'Kadın', 10, 80,  'Leyla Uçar',      'Teyze', null, null),
    (14, 'Ozan Yalçın',      'Erkek', 11, 70,  'Banu Yalçın',     'Anne',  null, null),
    (15, 'İpek Demirtaş',    'Kadın', 13, 60,  'Okan Demirtaş',   'Baba',  null, null),
    (16, 'Mert Akın',        'Erkek', 8,  45,  'Esra Akın',       'Anne',  'Yusuf Akın',     'Dede'),
    (17, 'Duru Şahin',       'Kadın', 9,  20,  'Selma Şahin',     'Anne',  null, null),
    (18, 'Emir Koç',         'Erkek', 12, 10,  'Cemile Koç',      'Anne',  null, null),
    (19, 'Asya Yurtsever',   'Kadın', 11, 230, 'Kemal Yurtsever', 'Baba',  null, null),
    (20, 'Berk Aslan',       'Erkek', 14, 420, 'Nilay Aslan',     'Anne',  null, null);

  insert into public.students (
    id, tc_no, full_name, gender, birth_date, register_date,
    phone, email, address, notes,
    status, is_active, passive_date, passive_reason,
    is_archived, archived_at, archive_reason,
    retention_review_date, retention_status
  )
  select
    ('d0000000-0000-4000-8000-' || lpad(s.no::text, 12, '0'))::uuid,
    pg_temp.fake_tc(s.no),
    s.full_name,
    s.gender,
    (current_date - make_interval(years => s.age_years, days => s.no * 11))::date,
    current_date - s.registered_days_ago,
    '0555 000 20 ' || lpad(s.no::text, 2, '0'),
    null,
    'Örnek Mah. Deneme Sok. No: ' || s.no || ' Kadıköy / İstanbul',
    null,
    case s.no
      when 19 then 'Pasif'
      when 20 then 'Arşiv'
      else 'Aktif'
    end,
    s.no < 19,
    case s.no
      when 19 then current_date - 40
      when 20 then current_date - 230
    end,
    case s.no
      when 19 then 'Ailesi başka bir şehre taşındı.'
      when 20 then 'Dersleri sonlandırdı.'
    end,
    s.no = 20,
    case when s.no = 20 then current_date - 30 end,
    case when s.no = 20 then 'Pasif kayıt saklama süresi için arşive taşındı.' end,
    case when s.no = 20 then (current_date - 30 + interval '2 years')::date end,
    case when s.no = 20 then 'Saklama Süresi Devam Ediyor' else 'Aktif Kayıt' end
  from pg_temp.seed_students s;

  insert into public.student_guardians (
    student_id, full_name, relationship, phone, email,
    same_address_as_student, is_primary, sort_order
  )
  select
    ('d0000000-0000-4000-8000-' || lpad(s.no::text, 12, '0'))::uuid,
    s.guardian_name,
    s.guardian_relationship,
    '0555 000 30 ' || lpad(s.no::text, 2, '0'),
    'veli' || s.no || '@example.com',
    true,
    true,
    1
  from pg_temp.seed_students s
  union all
  select
    ('d0000000-0000-4000-8000-' || lpad(s.no::text, 12, '0'))::uuid,
    s.second_guardian_name,
    s.second_guardian_relationship,
    '0555 000 40 ' || lpad(s.no::text, 2, '0'),
    null,
    true,
    false,
    2
  from pg_temp.seed_students s
  where s.second_guardian_name is not null;


  -- ---------------------------------------------------------------------
  -- 5) Öğrenci paketleri ve tahsilatlar
  --    scenario:
  --      paid     -> vadesi gelmiş tüm dönemler ödendi
  --      overdue  -> son vadesi gelen dönem ödenmedi
  --      partial  -> son vadesi gelen dönem yarım ödendi
  --      upcoming -> ilk ödeme önümüzdeki günlerde (henüz tahsilat yok)
  --    next_payment_date, uygulamadaki kural gibi ödenmemiş ilk dönemin
  --    vade tarihidir.
  -- ---------------------------------------------------------------------

  drop table if exists pg_temp.seed_student_packages;

  create temp table seed_student_packages (
    student_no integer,
    package_id uuid,
    teacher_id uuid,
    agreed_price numeric(12,2),
    payment_day integer,
    months_back integer,
    scenario text,
    is_group boolean,
    student_package_id uuid,
    first_payment_date date,
    next_payment_date date
  ) on commit drop;

  insert into pg_temp.seed_student_packages (
    student_no, package_id, teacher_id, agreed_price,
    payment_day, months_back, scenario, is_group
  )
  values
    (1,  'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 4400, 5,  5, 'paid',     false),
    (1,  'c0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 3000, 5,  4, 'paid',     true),
    (2,  'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 4000, 10, 5, 'overdue',  false),
    (3,  'c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 4200, 15, 5, 'paid',     false),
    (3,  'c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000003', 3600, 15, 3, 'paid',     false),
    (4,  'c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004', 4000, 20, 4, 'partial',  false),
    (4,  'c0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 3000, 20, 4, 'paid',     true),
    (5,  'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 4400, 1,  4, 'paid',     false),
    (6,  'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 3800, 25, 4, 'paid',     false),
    (6,  'c0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001', 2500, 25, 3, 'paid',     true),
    (7,  'c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 4200, 3,  3, 'overdue',  false),
    (8,  'c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004', 4000, 12, 3, 'paid',     false),
    (8,  'c0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 3000, 12, 3, 'paid',     true),
    (9,  'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 4400, 8,  3, 'paid',     false),
    (10, 'c0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001', 2500, 8,  3, 'partial',  true),
    (11, 'c0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000003', 3800, 18, 3, 'paid',     false),
    (11, 'c0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 3000, 18, 3, 'paid',     true),
    (12, 'c0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004', 4000, 28, 3, 'paid',     false),
    (13, 'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 4000, 14, 2, 'paid',     false),
    (14, 'c0000000-0000-4000-8000-000000000007', 'b0000000-0000-4000-8000-000000000001', 2500, 6,  2, 'overdue',  true),
    (15, 'c0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 4200, 22, 2, 'paid',     false),
    (16, 'c0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 3000, 11, 1, 'paid',     true),
    (17, 'c0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 4400, 0,  0, 'upcoming', false),
    (18, 'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 4000, 0,  0, 'upcoming', false);

  declare
    v_row record;
    v_first date;
    v_due date;
    v_due_dates date[];
    v_paid_count integer;
    v_index integer;
    v_sp_id uuid;
    v_student_id uuid;
  begin
    for v_row in
      select *
      from pg_temp.seed_student_packages
      order by student_no, package_id
    loop
      v_student_id :=
        ('d0000000-0000-4000-8000-' || lpad(v_row.student_no::text, 12, '0'))::uuid;

      -- "upcoming": ilk ödeme 2-5 gün sonra
      if v_row.scenario = 'upcoming' then
        v_first := current_date + (2 + v_row.student_no % 4);
        v_row.payment_day := extract(day from v_first)::integer;
      else
        v_first := pg_temp.due_on(
          (date_trunc('month', current_date) - make_interval(months => v_row.months_back))::date,
          v_row.payment_day
        );
      end if;

      -- Bugüne kadar vadesi gelmiş dönemler
      v_due_dates := array[]::date[];
      v_due := v_first;
      while v_due <= current_date loop
        v_due_dates := v_due_dates || v_due;
        v_due := pg_temp.due_on((v_due + interval '1 month')::date, v_row.payment_day);
      end loop;

      v_paid_count := case v_row.scenario
        when 'paid' then coalesce(array_length(v_due_dates, 1), 0)
        when 'upcoming' then 0
        else greatest(coalesce(array_length(v_due_dates, 1), 0) - 1, 0)
      end;

      insert into public.student_packages (
        student_id, package_id, default_teacher_id, agreed_price,
        payment_period, payment_day, first_payment_date, next_payment_date,
        total_lesson_count
      )
      values (
        v_student_id,
        v_row.package_id,
        v_row.teacher_id,
        v_row.agreed_price,
        'Aylık',
        v_row.payment_day,
        v_first,
        -- ödenmemiş ilk dönemin vadesi
        case
          when v_paid_count < coalesce(array_length(v_due_dates, 1), 0)
            then v_due_dates[v_paid_count + 1]
          else v_due
        end,
        4 * greatest(v_paid_count + 1, 2)
      )
      returning id into v_sp_id;

      update pg_temp.seed_student_packages
      set
        student_package_id = v_sp_id,
        first_payment_date = v_first
      where student_no = v_row.student_no
        and package_id = v_row.package_id;

      -- Tam ödenen dönemler
      for v_index in 1..v_paid_count loop
        insert into public.payments (
          student_id, student_package_id, package_id, teacher_id,
          amount, payment_period, due_date, payment_date,
          payment_method, reference_number, note
        )
        values (
          v_student_id,
          v_sp_id,
          v_row.package_id,
          v_row.teacher_id,
          v_row.agreed_price,
          to_char(v_due_dates[v_index], 'YYYY-MM'),
          v_due_dates[v_index],
          least(v_due_dates[v_index] - (v_index % 3), current_date),
          (array['Nakit', 'Havale / EFT', 'Kredi Kartı', 'Banka Kartı'])[1 + (v_row.student_no + v_index) % 4],
          case when (v_row.student_no + v_index) % 4 = 1
            then 'DK-' || to_char(v_due_dates[v_index], 'YYYYMM') || '-' || lpad(v_row.student_no::text, 3, '0')
          end,
          null
        );
      end loop;

      -- Kısmi ödeme
      if v_row.scenario = 'partial' and v_paid_count < coalesce(array_length(v_due_dates, 1), 0) then
        insert into public.payments (
          student_id, student_package_id, package_id, teacher_id,
          amount, payment_period, due_date, payment_date,
          payment_method, reference_number, note
        )
        values (
          v_student_id,
          v_sp_id,
          v_row.package_id,
          v_row.teacher_id,
          round(v_row.agreed_price / 2, 2),
          to_char(v_due_dates[v_paid_count + 1], 'YYYY-MM'),
          v_due_dates[v_paid_count + 1],
          least(v_due_dates[v_paid_count + 1], current_date),
          'Nakit',
          null,
          'Kalan tutar ay sonunda ödenecek.'
        );
      end if;
    end loop;
  end;

  -- Pasif öğrencinin sonlandırılmış paketi ve eski tahsilatları
  declare
    v_sp_id uuid;
    v_first date := pg_temp.due_on((date_trunc('month', current_date) - interval '5 months')::date, 7);
  begin
    insert into public.student_packages (
      student_id, package_id, default_teacher_id, agreed_price,
      payment_period, payment_day, first_payment_date, next_payment_date,
      status, is_active, ended_at, end_reason, total_lesson_count
    )
    values (
      'd0000000-0000-4000-8000-000000000019',
      'c0000000-0000-4000-8000-000000000004',
      'b0000000-0000-4000-8000-000000000004',
      4000, 'Aylık', 7, v_first,
      pg_temp.due_on((v_first + interval '4 months')::date, 7),
      'Sonlandırıldı', false, current_date - 40, 'Öğrenci kaydını dondurdu.', 16
    )
    returning id into v_sp_id;

    insert into public.payments (
      student_id, student_package_id, package_id, teacher_id,
      amount, payment_period, due_date, payment_date, payment_method
    )
    select
      'd0000000-0000-4000-8000-000000000019',
      v_sp_id,
      'c0000000-0000-4000-8000-000000000004',
      'b0000000-0000-4000-8000-000000000004',
      4000,
      to_char(d, 'YYYY-MM'),
      d,
      d,
      'Havale / EFT'
    from (
      select pg_temp.due_on((v_first + make_interval(months => n))::date, 7) as d
      from generate_series(0, 3) as n
    ) due_dates;
  end;


  -- ---------------------------------------------------------------------
  -- 6) Ders grupları ve üyeleri
  -- ---------------------------------------------------------------------

  insert into public.lesson_groups (
    id, name, specialty_id, default_teacher_id, default_duration_minutes, capacity
  )
  values
    ('e0000000-0000-4000-8000-000000000001', 'Robotik Kodlama Başlangıç', 'a0000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000005', 60, 6),
    ('e0000000-0000-4000-8000-000000000002', 'Gitar Grup Temel', 'a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 60, 5);

  insert into public.lesson_group_students (group_id, student_id, student_package_id)
  select
    case sp.package_id
      when 'c0000000-0000-4000-8000-000000000006' then 'e0000000-0000-4000-8000-000000000001'::uuid
      else 'e0000000-0000-4000-8000-000000000002'::uuid
    end,
    ('d0000000-0000-4000-8000-' || lpad(sp.student_no::text, 12, '0'))::uuid,
    sp.student_package_id
  from pg_temp.seed_student_packages sp
  where sp.is_group;


  -- ---------------------------------------------------------------------
  -- 7) Haftalık ders planları
  --    Bireysel: her öğretmenin hafta içi 15:00-18:00 saatlerine sırayla
  --    yerleştirilir (öğretmen ve öğrenci için çakışma olmaz).
  --    Grup: Cumartesi; ilk katılımcı lesson_plans.student_id alanında,
  --    tüm katılımcılar lesson_plan_students tablosunda (uygulamayla aynı).
  --    lesson_plans trigger'ı her plan için tarihsiz bir ders kaydı açar.
  -- ---------------------------------------------------------------------

  declare
    v_row record;
    v_days text[] := array['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'];
    v_times text[] := array['15:00', '16:00', '17:00', '18:00'];
    v_slot integer;
    v_day text;
    v_time time;
    v_student_id uuid;
  begin
    for v_row in
      select
        sp.*,
        p.duration_minutes
      from pg_temp.seed_student_packages sp
      join public.packages p
        on p.id = sp.package_id
      where not sp.is_group
      order by sp.teacher_id, sp.student_no
    loop
      v_student_id :=
        ('d0000000-0000-4000-8000-' || lpad(v_row.student_no::text, 12, '0'))::uuid;

      select count(*)
      into v_slot
      from public.lesson_plans lp
      where lp.teacher_id = v_row.teacher_id;

      loop
        v_day := v_days[1 + v_slot % 5];
        v_time := v_times[1 + (v_slot / 5) % 4]::time;

        exit when not exists (
          select 1
          from public.lesson_plans lp
          where lp.is_active
            and lp.day = v_day
            and lp.start_time = v_time
            and (lp.student_id = v_student_id or lp.teacher_id = v_row.teacher_id)
        );

        v_slot := v_slot + 1;
      end loop;

      insert into public.lesson_plans (
        student_id, package_id, teacher_id, day, start_time,
        duration_minutes, status, lesson_type
      )
      values (
        v_student_id,
        v_row.package_id,
        v_row.teacher_id,
        v_day,
        v_time,
        v_row.duration_minutes,
        'Planlandı',
        'individual'
      );
    end loop;
  end;

  declare
    v_group record;
    v_plan_id uuid;
  begin
    for v_group in
      select
        g.id,
        g.name,
        g.default_teacher_id,
        g.default_duration_minutes,
        g.capacity,
        case g.id
          when 'e0000000-0000-4000-8000-000000000001' then '10:00'::time
          else '12:00'::time
        end as start_time,
        (
          select lgs.student_id
          from public.lesson_group_students lgs
          where lgs.group_id = g.id
          order by lgs.student_id
          limit 1
        ) as first_student_id,
        (
          select sp.package_id
          from public.lesson_group_students lgs
          join public.student_packages sp
            on sp.id = lgs.student_package_id
          where lgs.group_id = g.id
          order by lgs.student_id
          limit 1
        ) as package_id
      from public.lesson_groups g
    loop
      insert into public.lesson_plans (
        student_id, package_id, teacher_id, day, start_time,
        duration_minutes, status, lesson_type, group_id, group_name, capacity
      )
      values (
        v_group.first_student_id,
        v_group.package_id,
        v_group.default_teacher_id,
        'Cumartesi',
        v_group.start_time,
        v_group.default_duration_minutes,
        'Planlandı',
        'group',
        v_group.id,
        v_group.name,
        v_group.capacity
      )
      returning id into v_plan_id;

      insert into public.lesson_plan_students (
        lesson_plan_id, student_id, student_package_id
      )
      select
        v_plan_id,
        lgs.student_id,
        lgs.student_package_id
      from public.lesson_group_students lgs
      where lgs.group_id = v_group.id;
    end loop;
  end;


  -- ---------------------------------------------------------------------
  -- 8) Geçmiş dersler (son 6 hafta + bu haftanın geçmiş günleri)
  --    Çoğu "Yapıldı"; bazıları "İptal edildi" ve bireysel iptallerin
  --    telafisi iki gün sonra "Telafi yapıldı" olarak işlenir.
  --    Hakediş anlık kayıtlarını trigger otomatik oluşturur.
  -- ---------------------------------------------------------------------

  declare
    v_plan record;
    v_week integer;
    v_date date;
    v_status text;
    v_occurrence_id uuid;
  begin
    for v_plan in
      select
        lp.*,
        s.register_date
      from public.lesson_plans lp
      join public.students s
        on s.id = lp.student_id
      where lp.is_active
    loop
      for v_week in 0..6 loop
        v_date :=
          date_trunc('week', current_date)::date
          - 7 * v_week
          + pg_temp.day_number(v_plan.day)
          - 1;

        continue when v_date >= current_date or v_date < v_plan.register_date;

        v_status := case
          when abs(hashtext(v_plan.id::text || v_week::text)) % 9 = 0
            then 'İptal edildi'
          else 'Yapıldı'
        end;

        insert into public.lesson_occurrences (
          lesson_plan_id, student_id, package_id, teacher_id,
          lesson_date, day, start_time, duration_minutes, status, note
        )
        values (
          v_plan.id,
          v_plan.student_id,
          v_plan.package_id,
          v_plan.teacher_id,
          v_date,
          v_plan.day,
          v_plan.start_time,
          v_plan.duration_minutes,
          v_status,
          case when v_status = 'İptal edildi' then 'Öğrenci hastalık nedeniyle katılamadı.' end
        )
        returning id into v_occurrence_id;

        -- Bireysel iptal edilen dersin telafisi
        if v_status = 'İptal edildi'
          and v_plan.lesson_type = 'individual'
          and v_date + 2 < current_date
        then
          insert into public.lesson_occurrences (
            lesson_plan_id, student_id, package_id, teacher_id,
            lesson_date, day, start_time, duration_minutes, status,
            note, is_makeup, related_occurrence_id
          )
          values (
            null,
            v_plan.student_id,
            v_plan.package_id,
            v_plan.teacher_id,
            v_date + 2,
            (array['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'])[extract(isodow from v_date + 2)::integer],
            '19:00',
            v_plan.duration_minutes,
            'Telafi yapıldı',
            'İptal edilen dersin telafisi.',
            true,
            v_occurrence_id
          );
        end if;
      end loop;
    end loop;
  end;

  -- Bu hafta için planlanmış (henüz yapılmamış) bir telafi dersi
  insert into public.lesson_occurrences (
    lesson_plan_id, student_id, package_id, teacher_id,
    lesson_date, day, start_time, duration_minutes, status,
    note, is_makeup
  )
  select
    null,
    'd0000000-0000-4000-8000-000000000002',
    'c0000000-0000-4000-8000-000000000001',
    'b0000000-0000-4000-8000-000000000001',
    d,
    (array['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'])[extract(isodow from d)::integer],
    '19:00',
    45,
    'Telafi yapılacak',
    'Geçen haftaki dersin telafisi.',
    true
  from (
    -- bu haftanın içinde kalır (uygulama yalnız içinde bulunulan haftayı gösterir)
    select least(
      greatest(current_date + 1, date_trunc('week', current_date)::date + 4),
      date_trunc('week', current_date)::date + 6
    ) as d
  ) target;


  -- ---------------------------------------------------------------------
  -- 9) Öğretmen ödemeleri (oluşan hakedişin bir kısmı ödenmiş)
  -- ---------------------------------------------------------------------

  insert into public.teacher_payments (
    teacher_id, amount, payment_date, payment_method, reference_number, note
  )
  select
    summary.teacher_id,
    round(summary.total_earning * 0.6, -1),
    current_date - 12,
    'Havale / EFT',
    'OGR-' || to_char(current_date - 12, 'YYYYMMDD') || '-' || right(summary.teacher_id::text, 2),
    'Önceki dönem hakediş ödemesi.'
  from public.teacher_earnings_summary_view summary
  where summary.total_earning >= 100;


  -- ---------------------------------------------------------------------
  -- 10) Personel ödemeleri, giderler ve ek gelirler (son 3 ay)
  -- ---------------------------------------------------------------------

  insert into public.staff_payments (
    staff_name, role_title, payment_type, payment_period,
    amount, payment_date, payment_method, reference_number, note
  )
  select
    staff.name,
    staff.role_title,
    'Maaş',
    pg_temp.month_label(month_start),
    staff.salary,
    pg_temp.due_on(month_start, 5),
    'Havale / EFT',
    'MAAS-' || to_char(month_start, 'YYYYMM') || '-' || staff.code,
    null
  from (
    values
      ('Ayten Koç', 'Sekreter', 26000::numeric, 'AK'),
      ('Hasan Öztürk', 'Temizlik Görevlisi', 22000::numeric, 'HO')
  ) as staff(name, role_title, salary, code)
  cross join (
    select (date_trunc('month', current_date) - make_interval(months => n))::date as month_start
    from generate_series(0, 2) as n
  ) months
  where pg_temp.due_on(month_start, 5) <= current_date;

  insert into public.staff_payments (
    staff_name, role_title, payment_type, payment_period,
    amount, payment_date, payment_method, note
  )
  values
    ('Ayten Koç', 'Sekreter', 'Avans', null, 3000, current_date - 20, 'Nakit', 'Maaştan düşülecek.'),
    ('Hasan Öztürk', 'Temizlik Görevlisi', 'Yol / Yemek', null, 1500, current_date - 8, 'Nakit', null),
    ('Ayten Koç', 'Sekreter', 'Prim', null, 2000, current_date - 45, 'Havale / EFT', 'Yaz atölyesi organizasyonu.');

  insert into public.expenses (
    title, category, amount, date, payment_method, payee, document_number, note
  )
  select
    e.title || ' - ' || pg_temp.month_label(month_start),
    e.category,
    e.amount,
    pg_temp.due_on(month_start, e.day),
    e.method,
    e.payee,
    'FT-' || to_char(month_start, 'YYYYMM') || '-' || e.code,
    null
  from (
    values
      ('Kira', 'Kira', 35000::numeric, 1, 'Havale / EFT', 'Örnek Gayrimenkul Ltd.', 'KR'),
      ('Elektrik faturası', 'Elektrik / Su / Doğalgaz', 2650::numeric, 12, 'Kredi Kartı', 'Örnek Enerji A.Ş.', 'EL'),
      ('Su faturası', 'Elektrik / Su / Doğalgaz', 480::numeric, 14, 'Kredi Kartı', 'Örnek Su İdaresi', 'SU'),
      ('İnternet aboneliği', 'İnternet / Telefon', 750::numeric, 9, 'Kredi Kartı', 'Örnek Telekom', 'IN'),
      ('Panel ve ofis yazılımları', 'Yazılım / Abonelik', 600::numeric, 3, 'Kredi Kartı', 'Örnek Yazılım', 'YZ')
  ) as e(title, category, amount, day, method, payee, code)
  cross join (
    select (date_trunc('month', current_date) - make_interval(months => n))::date as month_start
    from generate_series(0, 2) as n
  ) months
  where pg_temp.due_on(month_start, e.day) <= current_date;

  insert into public.expenses (
    title, category, amount, date, payment_method, payee, document_number, note
  )
  values
    ('Gitar teli ve pena seti', 'Enstrüman / Ekipman', 1850, current_date - 33, 'Nakit', 'Örnek Müzik Market', null, null),
    ('Robotik set yedek parçaları', 'Enstrüman / Ekipman', 4200, current_date - 51, 'Kredi Kartı', 'Örnek Elektronik', 'FT-RB-0042', null),
    ('Kırtasiye ve fotokopi', 'Kırtasiye', 690, current_date - 17, 'Nakit', 'Örnek Kırtasiye', null, null),
    ('Sosyal medya reklamı', 'Reklam / Tanıtım', 2500, current_date - 26, 'Kredi Kartı', 'Örnek Reklam Ajansı', null, 'Yeni dönem kayıt kampanyası.'),
    ('Klima bakımı', 'Bakım / Onarım', 1200, current_date - 61, 'Nakit', 'Örnek Teknik Servis', null, null);

  insert into public.other_incomes (
    title, category, amount, date, payment_method, related_party, document_number, note
  )
  values
    ('Yeni kayıt ücreti', 'Kayıt Ücreti', 750, current_date - 20, 'Nakit', 'Duru Şahin velisi', null, null),
    ('Yeni kayıt ücreti', 'Kayıt Ücreti', 750, current_date - 10, 'Kredi Kartı', 'Emir Koç velisi', null, null),
    ('Yaz atölyesi katılım ücretleri', 'Etkinlik / Atölye Geliri', 9600, current_date - 48, 'Havale / EFT', 'Atölye katılımcıları', 'ATL-2026-01', '8 katılımcı'),
    ('Metot kitabı satışı', 'Materyal / Enstrüman Satışı', 1350, current_date - 14, 'Nakit', null, null, null),
    ('Salon kiralama', 'Salon / Stüdyo Kiralama', 3000, current_date - 38, 'Havale / EFT', 'Örnek Koro Derneği', 'SK-0007', 'Hafta sonu prova.');

  -- Bu oturuma ait geçici yardımcı fonksiyonları temizle
  drop function if exists pg_temp.due_on(date, integer);
  drop function if exists pg_temp.fake_tc(integer);
  drop function if exists pg_temp.month_label(date);
  drop function if exists pg_temp.day_number(text);
end;
$seed$;


-- Kontrol: tablo başına kayıt sayıları (yalnızca okur)
select 'specialties' as tablo, count(*) from public.specialties
union all select 'teachers', count(*) from public.teachers
union all select 'packages', count(*) from public.packages
union all select 'students', count(*) from public.students
union all select 'student_guardians', count(*) from public.student_guardians
union all select 'student_packages', count(*) from public.student_packages
union all select 'payments', count(*) from public.payments
union all select 'lesson_groups', count(*) from public.lesson_groups
union all select 'lesson_plans', count(*) from public.lesson_plans
union all select 'lesson_occurrences', count(*) from public.lesson_occurrences
union all select 'lesson_earning_snapshots', count(*) from public.lesson_earning_snapshots
union all select 'teacher_payments', count(*) from public.teacher_payments
union all select 'staff_payments', count(*) from public.staff_payments
union all select 'expenses', count(*) from public.expenses
union all select 'other_incomes', count(*) from public.other_incomes;
