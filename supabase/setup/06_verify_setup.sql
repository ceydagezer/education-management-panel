-- =====================================================================
-- 06_verify_setup.sql — Kurulum kontrol listesi
-- =====================================================================
-- Tüm adımlardan sonra çalıştırın. Her satırın "durum" sütunu TAMAM
-- olmalıdır. EKSİK olan satır hangi dosyanın yeniden çalıştırılması
-- gerektiğini "dosya" sütununda gösterir. Hiçbir şeyi değiştirmez.
-- =====================================================================

with checks(sira, kontrol, dosya, ok, detay) as (
  values
    (1, 'İş tabloları (21)', '01_schema.sql',
      (select count(*) from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE'
          and table_name in (
            'expenses','other_incomes','packages','payments','students',
            'staff_payments','teacher_payments','teachers',
            'lesson_earning_snapshots','lesson_group_students','lesson_groups',
            'lesson_occurrences','lesson_plan_students','lesson_plans',
            'payment_audit_log','specialties','student_packages','profiles',
            'student_guardians','teacher_specialties','user_roles')) = 21,
      (select count(*) from information_schema.tables
        where table_schema = 'public' and table_type = 'BASE TABLE')::text || ' tablo'),

    (2, 'Rapor view''ları (11)', '01_schema.sql',
      (select count(*) from information_schema.views where table_schema = 'public') >= 11,
      (select count(*) from information_schema.views where table_schema = 'public')::text || ' view'),

    (3, 'Pano RPC''si get_dashboard_summary', '01_schema.sql',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'get_dashboard_summary'),
      null),

    (4, 'Ders planı → ders kaydı trigger''ı', '01_schema.sql',
      exists (select 1 from pg_trigger where tgname = 'lesson_plan_create_occurrence_trigger'),
      null),

    (5, 'Öğretmen güvenli silme (delete_teacher_safely, teachers.is_deleted)', '02_post_dump_migrations.sql',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'delete_teacher_safely')
        and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'teachers' and column_name = 'is_deleted'),
      null),

    (6, 'Tahsilat silinmez, iptal edilir (cancel_payment)', '02_post_dump_migrations.sql',
      exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'cancel_payment')
        and not has_table_privilege('authenticated', 'public.payments', 'DELETE'),
      null),

    (7, 'Yeni kullanıcı → profil/rol trigger''ı', '03_auth_storage.sql',
      exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
              join pg_namespace n on n.oid = c.relnamespace
              where n.nspname = 'auth' and c.relname = 'users'
                and t.tgname = 'on_auth_user_created'),
      null),

    (8, 'Storage bucket''ları (2, özel)', '03_auth_storage.sql',
      (select count(*) from storage.buckets
        where id in ('teacher-photos', 'teacher-cvs') and public = false) = 2,
      (select string_agg(id, ', ') from storage.buckets)),

    -- 03'ün 4 kuralı ya da 08'den sonra yerlerine gelen 5 kural
    (9, 'Storage politikaları', '03_auth_storage.sql',
      (select count(*) from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and policyname like 'Panel users can % teacher files') = 4
      or (select count(*) from pg_policies
        where schemaname = 'storage' and tablename = 'objects'
          and policyname in ('teacher_photos_read', 'teacher_cvs_admin_read',
                             'teacher_files_admin_insert', 'teacher_files_admin_update',
                             'teacher_files_admin_delete')) = 5,
      null),

    (10, 'Örnek veriler', '04b_reset_sample_data.sql + 04_seed.sql',
      (select count(*) from public.students) = 20
        and (select count(*) from public.teachers) = 6
        and (select count(*) from public.packages) = 7
        and (select count(*) from public.expenses) = 20
        and (select count(*) from public.other_incomes) = 5
        and (select count(*) from public.staff_payments) = 9
        and (select count(*) from public.teacher_payments) <= 5,
      (select count(*) from public.students)::text || ' öğrenci, '
        || (select count(*) from public.expenses)::text || ' gider, '
        || (select count(*) from public.staff_payments)::text || ' personel ödemesi'),

    (11, 'Seed yardımcı şeması temizlendi', '04_seed.sql',
      not exists (select 1 from pg_namespace where nspname = 'seed_tmp'),
      null),

    (12, 'En az bir admin kullanıcı', '05_make_admin.sql',
      exists (select 1 from public.user_roles where role = 'admin'),
      (select string_agg(u.email || ' (' || r.role || ')', ', ')
         from auth.users u left join public.user_roles r on r.user_id = u.id)),

    (13, 'Personel kartları (yalnız admin) ve ödeme bağlantısı', '07_staff_members.sql',
      to_regclass('public.staff_members') is not null
        and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'staff_payments'
                      and column_name = 'staff_member_id')
        and (select count(*) from pg_policies
              where schemaname = 'public' and tablename = 'staff_members'
                and policyname like 'staff_members_admin_%') = 3,
      case when to_regclass('public.staff_members') is not null
        then (select count(*) from public.staff_members)::text || ' personel' end),

    (14, 'Kurucu admin ve personel kısıtlamaları', '08_roles_permissions.sql',
      exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'user_roles'
                and column_name = 'is_owner')
        and (select count(*) from pg_policies
              where schemaname = 'public'
                and policyname in ('other_incomes_admin_all', 'expenses_admin_all',
                                   'teacher_payments_admin_all', 'staff_payments_admin_all',
                                   'packages_admin_insert', 'teachers_admin_update')) = 6
        and exists (select 1 from pg_policies
                    where schemaname = 'storage' and tablename = 'objects'
                      and policyname = 'teacher_cvs_admin_read')
        and (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prokind = 'f'
                and p.proname in ('delete_teacher_safely', 'delete_student_safely',
                                  'set_student_passive_with_settlement', 'settle_student_packages')
                and position('/* 08: yalnız admin */' in pg_get_functiondef(p.oid)) > 0) = 4,
      null),

    (15, '"Öğrenci gelmedi" durumu hakediş ve paket hakkında', '09_no_show_status.sql',
      position('''Öğrenci gelmedi''' in pg_get_viewdef('public.teacher_earning_lessons_view'::regclass)) > 0
        and position('''Öğrenci gelmedi''' in pg_get_functiondef('private.refresh_lesson_earning_snapshot'::regproc)) > 0
        and position('''Öğrenci gelmedi''' in pg_get_functiondef('public.get_dashboard_student_package_lesson_usage'::regproc)) > 0,
      null),

    (16, 'Kurum ayarları (yalnız admin değiştirir)', '10_institution_settings.sql',
      to_regclass('public.institution_settings') is not null
        and exists (select 1 from pg_policies
                    where schemaname = 'public' and tablename = 'institution_settings'
                      and policyname = 'institution_settings_admin_update'),
      null)
)
select
  sira,
  kontrol,
  case when ok then 'TAMAM' else 'EKSİK' end as durum,
  case when ok then '' else dosya end as dosya,
  coalesce(detay, '') as detay
from checks
order by sira;
