-- =====================================================================
-- 08 · Rol ve yetki düzeni (Kurucu Admin + personel kısıtlamaları)
-- =====================================================================
-- Tekrar çalıştırılabilir. Hiçbir kaydı silmez.
--
-- 1) Kurucu Admin: tek bir admin hesabı "kurucu" olarak işaretlenir.
--    Admin atama / adminliği kaldırma yalnız kurucuya açıktır. Kurucu
--    yetkisini başka bir admine devredebilir. İlk çalıştırmada en eski
--    admin kurucu yapılır.
-- 2) Finans tabloları yalnız admin: ek gelirler, giderler, öğretmen ve
--    personel ödemeleri, hakediş kayıtları. Personel öğrenci
--    tahsilatlarını (payments) kullanmaya devam eder.
-- 3) Paket, branş ve öğretmen kayıtlarını personel görür ama
--    ekleyemez / değiştiremez / silemez.
-- 4) Öğrenci ve öğretmen silme ile ayrılış hesaplaşması yalnız admin
--    (bu kontroller hakediş kayıtlarına bakar; personel o kayıtları
--    göremediği için yanlış karar verirdi).
-- 5) Öğretmen CV'leri yalnız admin; öğretmen fotoğraf / CV yükleme,
--    değiştirme ve silme yalnız admin. Fotoğraflar personele açık.
--
-- Çalıştırma sırası: 01 → 02 → 03 → 04 → 05 → 07 → 08 → 06
-- 08'den sonra manage-user Edge Function'ını da güncelleyin
-- (README: "Edge Function güncellemesi").
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1) Kurucu Admin
-- ---------------------------------------------------------------------

alter table public.user_roles
  add column if not exists is_owner boolean not null default false;

-- Kurucu her zaman admindir
alter table public.user_roles
  drop constraint if exists user_roles_owner_is_admin;
alter table public.user_roles
  add constraint user_roles_owner_is_admin
  check (not is_owner or role = 'admin');

-- En fazla bir kurucu
create unique index if not exists user_roles_single_owner_idx
  on public.user_roles ((true))
  where is_owner;

-- Kurucu yoksa en eski admini kurucu yap
update public.user_roles ur
set is_owner = true
where
  not exists (
    select 1 from public.user_roles o where o.is_owner
  )
  and ur.user_id = (
    select a.user_id
    from public.user_roles a
    where a.role = 'admin'
    order by a.created_at asc, a.user_id asc
    limit 1
  );

create or replace function private.is_current_user_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    where
      ur.user_id = (select auth.uid())
      and ur.role = 'admin'
      and ur.is_owner
  );
$$;

revoke all on function private.is_current_user_owner() from public, anon;
grant execute on function private.is_current_user_owner() to authenticated;

-- Edge Function bağlamına is_owner eklenir (dönüş tipi değiştiği için drop)
drop function if exists public.get_panel_admin_context();

create function public.get_panel_admin_context()
returns table(user_id uuid, role text, is_admin boolean, is_owner boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() as user_id,
    ur.role,
    (ur.role = 'admin') as is_admin,
    (ur.role = 'admin' and ur.is_owner) as is_owner
  from public.user_roles ur
  where ur.user_id = auth.uid();
$$;

revoke all on function public.get_panel_admin_context() from public, anon;
grant execute on function public.get_panel_admin_context() to authenticated;

comment on function public.get_panel_admin_context() is
  'Edge Function kullanıcı yönetimi için auth.uid() tabanlı kullanıcı / admin / kurucu bağlamı.';

-- Rol değiştirme: admin rolüne dokunan her değişiklik yalnız kurucu
create or replace function public.set_panel_user_role_safely(
  p_user_id uuid,
  p_role text
)
returns table(user_id uuid, role text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_user_id uuid;
  v_current_user_role text;
  v_target_role text;
  v_target_is_owner boolean;
begin
  v_current_user_id := auth.uid();

  if v_current_user_id is null then
    raise exception 'Oturum doğrulanamadı.'
      using errcode = '42501';
  end if;

  select ur.role
  into v_current_user_role
  from public.user_roles ur
  where ur.user_id = v_current_user_id;

  if v_current_user_role is distinct from 'admin' then
    raise exception 'Bu işlem için admin yetkisi gereklidir.'
      using errcode = '42501';
  end if;

  if p_role not in ('admin', 'staff') then
    raise exception 'Geçersiz kullanıcı rolü.'
      using errcode = '22023';
  end if;

  select ur.role, ur.is_owner
  into v_target_role, v_target_is_owner
  from public.user_roles ur
  where ur.user_id = p_user_id;

  if v_target_role is null then
    raise exception 'Kullanıcı rolü bulunamadı.'
      using errcode = 'P0002';
  end if;

  if p_user_id = v_current_user_id then
    raise exception 'Kendi rolünüzü değiştiremezsiniz.'
      using errcode = '42501';
  end if;

  if v_target_is_owner then
    raise exception 'Kurucu adminin rolü değiştirilemez. Önce kurucu yetkisi devredilmelidir.'
      using errcode = '42501';
  end if;

  -- Admin atamak ya da adminliği kaldırmak yalnız kurucunun yetkisinde
  if
    (p_role = 'admin' or v_target_role = 'admin')
    and not private.is_current_user_owner()
  then
    raise exception 'Admin atama ve adminliği kaldırma yalnız kurucu admin tarafından yapılabilir.'
      using errcode = '42501';
  end if;

  update public.user_roles ur
  set role = p_role
  where ur.user_id = p_user_id;

  return query
  select p_user_id, p_role;
end;
$$;

revoke all on function public.set_panel_user_role_safely(uuid, text) from public, anon;
grant execute on function public.set_panel_user_role_safely(uuid, text) to authenticated;

comment on function public.set_panel_user_role_safely(uuid, text) is
  'Rol değiştirme. Admin atama / kaldırma yalnız kurucu; kimse kendi rolünü ve kurucunun rolünü değiştiremez.';

-- Kurucu yetkisini başka bir admine devret
create or replace function public.transfer_panel_ownership(p_user_id uuid)
returns table(user_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_user_id uuid := auth.uid();
  v_target_role text;
begin
  if not private.is_current_user_owner() then
    raise exception 'Kurucu yetkisini yalnız kurucu admin devredebilir.'
      using errcode = '42501';
  end if;

  if p_user_id = v_current_user_id then
    raise exception 'Kurucu yetkisi zaten sizde.'
      using errcode = '22023';
  end if;

  select ur.role
  into v_target_role
  from public.user_roles ur
  where ur.user_id = p_user_id;

  if v_target_role is distinct from 'admin' then
    raise exception 'Kurucu yetkisi yalnız bir admine devredilebilir.'
      using errcode = '22023';
  end if;

  -- Tek kurucu kuralı (benzersiz indeks) için önce kendi işaretini kaldır
  update public.user_roles ur
  set is_owner = false
  where ur.user_id = v_current_user_id;

  update public.user_roles ur
  set is_owner = true
  where ur.user_id = p_user_id;

  return query select p_user_id;
end;
$$;

revoke all on function public.transfer_panel_ownership(uuid) from public, anon;
grant execute on function public.transfer_panel_ownership(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 2) Finans tabloları yalnız admin
-- ---------------------------------------------------------------------

drop policy if exists "Authenticated users can manage other incomes" on public.other_incomes;
drop policy if exists other_incomes_admin_all on public.other_incomes;
create policy other_incomes_admin_all
  on public.other_incomes for all to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

drop policy if exists "Authenticated users can manage expenses" on public.expenses;
drop policy if exists expenses_admin_all on public.expenses;
create policy expenses_admin_all
  on public.expenses for all to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

drop policy if exists "Authenticated users can manage teacher payments" on public.teacher_payments;
drop policy if exists teacher_payments_admin_all on public.teacher_payments;
create policy teacher_payments_admin_all
  on public.teacher_payments for all to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

drop policy if exists "Authenticated users can read staff payments" on public.staff_payments;
drop policy if exists "Authenticated users can insert staff payments" on public.staff_payments;
drop policy if exists "Authenticated users can update staff payments" on public.staff_payments;
drop policy if exists "Authenticated users can delete staff payments" on public.staff_payments;
drop policy if exists staff_payments_admin_all on public.staff_payments;
create policy staff_payments_admin_all
  on public.staff_payments for all to authenticated
  using ((select private.is_current_user_admin()))
  with check ((select private.is_current_user_admin()));

-- Hakediş kayıtları ders işaretlenince tetikleyiciyle (security definer)
-- yazılır; personel ders işaretlemeye devam edebilir, yalnız okuyamaz.
drop policy if exists lesson_earning_snapshots_select on public.lesson_earning_snapshots;
create policy lesson_earning_snapshots_select
  on public.lesson_earning_snapshots for select to authenticated
  using ((select private.is_current_user_admin()));

-- Bu görünüm tablo kurallarını atlıyordu; artık çağıranın yetkisiyle
alter view public.teacher_earning_lessons_view set (security_invoker = true);


-- ---------------------------------------------------------------------
-- 3) Paket, branş, öğretmen: personel görür, değiştiremez
-- ---------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'packages', 'specialties', 'teachers', 'teacher_specialties'
  ]
  loop
    execute format(
      'drop policy if exists "Authenticated users have full access" on public.%I',
      v_table
    );

    execute format('drop policy if exists %I on public.%I', v_table || '_read', v_table);
    execute format('drop policy if exists %I on public.%I', v_table || '_admin_insert', v_table);
    execute format('drop policy if exists %I on public.%I', v_table || '_admin_update', v_table);
    execute format('drop policy if exists %I on public.%I', v_table || '_admin_delete', v_table);

    execute format(
      'create policy %I on public.%I for select to authenticated using (true)',
      v_table || '_read', v_table
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select private.is_current_user_admin()))',
      v_table || '_admin_insert', v_table
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select private.is_current_user_admin())) with check ((select private.is_current_user_admin()))',
      v_table || '_admin_update', v_table
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select private.is_current_user_admin()))',
      v_table || '_admin_delete', v_table
    );
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- 4) Silme ve ayrılış hesaplaşması yalnız admin
-- ---------------------------------------------------------------------
-- Fonksiyon gövdeleri değiştirilmeden başlarına admin kontrolü eklenir
-- (işaretli olanlar atlanır; tekrar çalıştırılabilir).
--
-- Kontrol, gövdenin ("AS" satırından sonra) ilk "begin" kelimesinin
-- hemen ardına eklenir. Satır sonu (CRLF/LF), girinti ve büyük/küçük
-- harf farkından etkilenmez; PL/pgSQL'de ilk "begin" bloğun başıdır.

do $$
declare
  v_function record;
  v_definition text;
  v_split integer;
  v_head text;
  v_body text;
  v_guard constant text :=
    E'\n  /* 08: yalnız admin */\n'
    || E'  if not (select private.is_current_user_admin()) then\n'
    || E'    raise exception ''Bu işlem için admin yetkisi gereklidir.'' using errcode = ''42501'';\n'
    || E'  end if;\n';
begin
  for v_function in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where
      n.nspname = 'public'
      and p.proname in (
        'delete_teacher_safely',
        'delete_student_safely',
        'set_student_passive_with_settlement',
        'settle_student_packages'
      )
  loop
    v_definition := pg_get_functiondef(v_function.oid);

    if position('/* 08: yalnız admin */' in v_definition) > 0 then
      continue;
    end if;

    -- pg_get_functiondef gövdeyi her zaman yeni bir satırdaki "AS $..." ile başlatır
    v_split := position(E'\nAS ' in v_definition);

    if v_split = 0 then
      raise exception '% tanımında gövde başlangıcı bulunamadı; elle kontrol edin.', v_function.proname;
    end if;

    v_head := left(v_definition, v_split);
    v_body := substr(v_definition, v_split + 1);

    -- PL/pgSQL değilse (begin yok) atlanır; 06'nın 14. satırı EKSİK gösterir
    if v_body !~* '\mbegin\M' then
      raise notice '% gövdesinde "begin" yok, admin kontrolü eklenemedi.', v_function.proname;
      continue;
    end if;

    -- Bayraksız regexp_replace yalnız ilk eşleşmeyi değiştirir
    v_body := regexp_replace(v_body, '(\mbegin\M)', '\1' || v_guard, 'i');

    execute v_head || v_body;
  end loop;
end;
$$;


-- ---------------------------------------------------------------------
-- 5) Öğretmen dosyaları (Storage): CV yalnız admin
-- ---------------------------------------------------------------------
-- CV dosya yolu veritabanında tutulur; açmak için her seferinde
-- imzalı adres üretilir. Okuma kuralı admin olmayanı reddettiği için
-- personel CV'ye bağlantıyla da ulaşamaz.

drop policy if exists "Panel users can read teacher files" on storage.objects;
drop policy if exists "Panel users can upload teacher files" on storage.objects;
drop policy if exists "Panel users can update teacher files" on storage.objects;
drop policy if exists "Panel users can delete teacher files" on storage.objects;
drop policy if exists teacher_photos_read on storage.objects;
drop policy if exists teacher_cvs_admin_read on storage.objects;
drop policy if exists teacher_files_admin_insert on storage.objects;
drop policy if exists teacher_files_admin_update on storage.objects;
drop policy if exists teacher_files_admin_delete on storage.objects;

create policy teacher_photos_read
  on storage.objects for select to authenticated
  using (bucket_id = 'teacher-photos');

create policy teacher_cvs_admin_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'teacher-cvs'
    and (select private.is_current_user_admin())
  );

create policy teacher_files_admin_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('teacher-photos', 'teacher-cvs')
    and (select private.is_current_user_admin())
  );

create policy teacher_files_admin_update
  on storage.objects for update to authenticated
  using (
    bucket_id in ('teacher-photos', 'teacher-cvs')
    and (select private.is_current_user_admin())
  )
  with check (
    bucket_id in ('teacher-photos', 'teacher-cvs')
    and (select private.is_current_user_admin())
  );

create policy teacher_files_admin_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('teacher-photos', 'teacher-cvs')
    and (select private.is_current_user_admin())
  );


-- ---------------------------------------------------------------------
-- Sonuç
-- ---------------------------------------------------------------------

select
  (select count(*) from public.user_roles where is_owner) as kurucu_sayisi,
  (select u.email from public.user_roles ur join auth.users u on u.id = ur.user_id where ur.is_owner) as kurucu,
  (
    select count(*)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and position('/* 08: yalnız admin */' in pg_get_functiondef(p.oid)) > 0
  ) as admin_korumali_fonksiyon;
