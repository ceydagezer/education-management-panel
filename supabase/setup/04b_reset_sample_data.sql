-- =====================================================================
-- 04b_reset_sample_data.sql — Örnek verileri temizleme
-- =====================================================================
-- 04_seed.sql yarım kaldıysa veya örnek verileri baştan yüklemek
-- istiyorsanız bunu çalıştırın, ardından 04_seed.sql'i yeniden çalıştırın.
--
-- DİKKAT: Aşağıdaki iş tablolarındaki TÜM kayıtları siler (öğrenciler,
-- öğretmenler, paketler, dersler, tahsilatlar, finans kayıtları).
-- Yalnızca örnek veri içeren, yeni kurulmuş bir projede kullanın.
-- Panel kullanıcıları (Auth), profiller ve roller silinmez.
-- =====================================================================

truncate table
  public.lesson_earning_snapshots,
  public.lesson_plan_students,
  public.lesson_group_students,
  public.lesson_occurrences,
  public.lesson_plans,
  public.lesson_groups,
  public.payment_audit_log,
  public.payments,
  public.student_guardians,
  public.student_packages,
  public.students,
  public.teacher_payments,
  public.teacher_specialties,
  public.teachers,
  public.packages,
  public.specialties,
  public.staff_payments,
  public.expenses,
  public.other_incomes
restart identity
cascade;

drop schema if exists seed_tmp cascade;

-- Kontrol: hepsi 0 olmalı
select
  (select count(*) from public.students) as ogrenci,
  (select count(*) from public.teachers) as ogretmen,
  (select count(*) from public.packages) as paket,
  (select count(*) from public.payments) as tahsilat,
  (select count(*) from public.lesson_occurrences) as ders_kaydi;
