-- =====================================================================
-- 03_auth_storage.sql — Auth trigger'ı ve Storage yapılandırması
-- =====================================================================
-- Bu parçalar pg_dump şema dökümünde yer almaz (auth ve storage
-- şemaları Supabase'e aittir). Depodaki koddan çıkarılarak yeniden
-- oluşturulmuştur. 01 ve 02'den SONRA çalıştırın.
-- =====================================================================
-- ---------------------------------------------------------------------
-- 1) Yeni Auth kullanıcısı -> public.profiles + public.user_roles
--    public.handle_new_user() (01_schema.sql) yeni kullanıcı için
--    profil satırı ve varsayılan 'staff' rolü oluşturur. Onu
--    auth.users tablosuna bağlayan trigger dökümde yoktur.
-- ---------------------------------------------------------------------

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
after insert
on auth.users
for each row
execute function public.handle_new_user();


-- ---------------------------------------------------------------------
-- 2) Öğretmen dosyaları için özel (private) bucket'lar
--    Sınırlar src/services/teacherService.js ile aynıdır:
--    fotoğraf: JPEG/PNG/WebP, en fazla 5 MB
--    CV: yalnızca PDF, en fazla 10 MB
--    Dosya yolu: <teacher_id>/<önek>-<zaman>.<uzantı>
-- ---------------------------------------------------------------------

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values
  (
    'teacher-photos',
    'teacher-photos',
    false,
    5 * 1024 * 1024,
    array['image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'teacher-cvs',
    'teacher-cvs',
    false,
    10 * 1024 * 1024,
    array['application/pdf']
  )
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;


-- ---------------------------------------------------------------------
-- 3) Storage erişim politikaları
--    Orijinal projedeki storage politikaları depoda bulunmuyor.
--    Panelin iş tablolarındaki erişim modeliyle aynı kural uygulanır:
--    giriş yapmış panel kullanıcıları okuyabilir, yükleyebilir ve
--    silebilir; anonim erişim yoktur. Dosyalar imzalı URL ile açılır.
-- ---------------------------------------------------------------------

drop policy if exists "Panel users can read teacher files" on storage.objects;
drop policy if exists "Panel users can upload teacher files" on storage.objects;
drop policy if exists "Panel users can update teacher files" on storage.objects;
drop policy if exists "Panel users can delete teacher files" on storage.objects;

create policy "Panel users can read teacher files"
on storage.objects
for select
to authenticated
using (bucket_id in ('teacher-photos', 'teacher-cvs'));

create policy "Panel users can upload teacher files"
on storage.objects
for insert
to authenticated
with check (bucket_id in ('teacher-photos', 'teacher-cvs'));

create policy "Panel users can update teacher files"
on storage.objects
for update
to authenticated
using (bucket_id in ('teacher-photos', 'teacher-cvs'))
with check (bucket_id in ('teacher-photos', 'teacher-cvs'));

create policy "Panel users can delete teacher files"
on storage.objects
for delete
to authenticated
using (bucket_id in ('teacher-photos', 'teacher-cvs'));
