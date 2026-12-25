-- =====================================================================
-- 09 · "Öğrenci gelmedi" ders durumu
-- =====================================================================
-- Tekrar çalıştırılabilir. Hiçbir kaydı silmez.
--
-- Öğrenci haber vermeden gelmezse ders yanar:
--   - öğrencinin paket hakkından düşer (kullanılan ders sayılır),
--   - öğretmen hakedişine girer (ders yapılmış gibi ücretlendirilir).
-- Haber verilen iptal için mevcut "Telafi yapılacak", telafisiz iptal
-- için "İptal edildi" kullanılmaya devam eder.
--
-- Değişen yerler: hakediş kaydını yazan tetikleyici ve fonksiyon,
-- teacher_earning_lessons_view, kullanılan ders sayacı ve ders planı /
-- öğrenci pasife alma fonksiyonlarındaki "korunan geçmiş" sayaçları.
-- Bu fonksiyonlar "Planlandı" ve "Telafi yapılacak" dışındaki dersleri
-- zaten silmediği için yeni durumdaki kayıtlar her zaman korunur.
--
-- Çalıştırma sırası: ... → 08 → 09 → 06
-- =====================================================================


-- 1) Fonksiyonlar: "yapıldı" sayılan her listede 'Telafi yapıldı'nın
--    yanına 'Öğrenci gelmedi' eklenir. Metin biçiminden (CRLF/LF,
--    girinti) bağımsızdır; zaten ekliyse atlanır.
do $$
declare
  v_function record;
  v_definition text;
  v_updated integer := 0;
begin
  for v_function in
    select p.oid, n.nspname, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where
      (n.nspname = 'public' and p.proname in (
        'get_dashboard_student_package_lesson_usage',
        'delete_lesson_plan_safely',
        'set_student_passive_safely'
      ))
      or (n.nspname = 'private' and p.proname in (
        'refresh_lesson_earning_snapshot',
        'lesson_occurrence_earning_snapshot_trigger'
      ))
  loop
    v_definition := pg_get_functiondef(v_function.oid);

    if position('''Öğrenci gelmedi''' in v_definition) > 0 then
      continue;
    end if;

    if position('''Telafi yapıldı''' in v_definition) = 0 then
      raise notice '%.%: "Telafi yapıldı" bulunamadı, atlandı.',
        v_function.nspname, v_function.proname;
      continue;
    end if;

    -- Büyük harfli 'Telafi Yapıldı' varyantına dokunulmaz (case-sensitive)
    v_definition := replace(
      v_definition,
      '''Telafi yapıldı''',
      '''Telafi yapıldı'', ''Öğrenci gelmedi'''
    );

    execute v_definition;
    v_updated := v_updated + 1;
  end loop;

  raise notice '09: % fonksiyon güncellendi.', v_updated;
end;
$$;


-- 2) Hakediş görünümü: aynı sütunlarla yeniden tanımlanır
do $$
declare
  v_definition text;
begin
  v_definition := pg_get_viewdef('public.teacher_earning_lessons_view'::regclass);

  if position('''Öğrenci gelmedi''' in v_definition) > 0 then
    return;
  end if;

  v_definition := replace(
    v_definition,
    '''Telafi yapıldı''::text',
    '''Telafi yapıldı''::text, ''Öğrenci gelmedi''::text'
  );

  execute 'create or replace view public.teacher_earning_lessons_view '
    || 'with (security_invoker = true) as ' || v_definition;
end;
$$;


-- 3) Daha önce "Öğrenci gelmedi" işaretlenmiş ders varsa hakediş kaydı
--    oluşturulur (dosya ilk kez çalıştığında genelde hiç yoktur)
do $$
declare
  v_lesson record;
begin
  for v_lesson in
    select lo.id
    from public.lesson_occurrences lo
    where lo.status = 'Öğrenci gelmedi'
      and lo.is_active
      and not exists (
        select 1 from public.lesson_earning_snapshots les
        where les.lesson_id = lo.id
      )
  loop
    perform private.refresh_lesson_earning_snapshot(v_lesson.id);
  end loop;
end;
$$;


-- Sonuç
select
  (
    select count(*)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.prokind = 'f'
      and (
        (n.nspname = 'public' and p.proname in (
          'get_dashboard_student_package_lesson_usage',
          'delete_lesson_plan_safely',
          'set_student_passive_safely'))
        or (n.nspname = 'private' and p.proname in (
          'refresh_lesson_earning_snapshot',
          'lesson_occurrence_earning_snapshot_trigger'))
      )
      and position('''Öğrenci gelmedi''' in pg_get_functiondef(p.oid)) > 0
  ) as guncellenen_fonksiyon,
  position(
    '''Öğrenci gelmedi'''
    in pg_get_viewdef('public.teacher_earning_lessons_view'::regclass)
  ) > 0 as hakedis_gorunumu;
