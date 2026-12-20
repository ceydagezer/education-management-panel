import { supabase } from '../lib/supabase'
import { queryClient } from '../lib/queryClient'
import { fetchAllRows } from '../lib/supabasePaging'
import { invalidateTeacherEarningsCache } from './financeService'
import { t } from '../i18n'

const LESSON_OCCURRENCES_STALE_EVENT =
  'arti-akademi-lesson-occurrences-stale'

function notifyLessonOccurrencesStale() {
  if (typeof window === 'undefined') {
    return
  }

  window.dispatchEvent(
    new CustomEvent(
      LESSON_OCCURRENCES_STALE_EVENT
    )
  )
}

/*
 * Ders durumu değişince hakediş tutarları veritabanında hemen
 * güncellenir; ekrandaki önbellekler de eskimiş sayılır.
 * Finans RAM cache'i ve rapor sorguları bir sonraki açılışta yenilenir.
 */
function notifyLessonEarningsStale() {
  invalidateTeacherEarningsCache()

  queryClient.invalidateQueries({
    queryKey: ['reports']
  })
}

const lessonPlanSelect = `
  id,
  student_id,
  package_id,
  teacher_id,
  day,
  start_time,
  duration_minutes,
  status,
  note,
  is_makeup,
  related_lesson_id,
  is_active,
  group_id,
  lesson_type,
  group_name,
  capacity,
  created_at,
  updated_at,

  student:students (
    id,
    full_name
  ),

  package:packages (
    id,
    name,
    duration_minutes,

    specialty:specialties (
      id,
      name
    )
  ),

  teacher:teachers (
    id,
    full_name
  )
`

const lessonOccurrenceListSelect = `
  id,
  lesson_plan_id,
  student_id,
  package_id,
  teacher_id,
  lesson_date,
  day,
  start_time,
  duration_minutes,
  status,
  note,
  is_makeup,
  related_occurrence_id,
  is_active,
  created_at,
  updated_at
`

const lessonOccurrenceSelect = `
  id,
  lesson_plan_id,
  student_id,
  package_id,
  teacher_id,
  lesson_date,
  day,
  start_time,
  duration_minutes,
  status,
  note,
  is_makeup,
  related_occurrence_id,
  is_active,
  created_at,
  updated_at,

  student:students (
    id,
    full_name
  ),

  package:packages (
    id,
    name,
    duration_minutes,

    specialty:specialties (
      id,
      name
    )
  ),

  teacher:teachers (
    id,
    full_name
  )
`

function parseDurationMinutes(value) {
  const numericValue = Number(value)

  if (
    Number.isFinite(numericValue) &&
    numericValue > 0
  ) {
    return Math.round(numericValue)
  }

  const match = String(value || '')
    .match(/\d+/)

  if (!match) {
    return 60
  }

  return Number(match[0])
}

function normalizeTime(value) {
  const time = String(value || '').trim()

  if (!time) {
    return ''
  }

  return time.slice(0, 5)
}

function mapCommonLesson(row) {
  const durationMinutes = Number(
    row.duration_minutes || 60
  )

  return {
    id: row.id,

    studentId:
      row.student_id || '',

    studentName:
      row.student?.full_name || '',

    packageId:
      row.package_id || '',

    packageName:
      row.package?.name || '',

    instrument:
      row.package?.specialty?.name || '',

    duration:
      `${durationMinutes} dk`,

    durationMinutes,

    teacherId:
      row.teacher_id || '',

    teacher:
      row.teacher?.full_name || '',

    teacherName:
      row.teacher?.full_name || '',

    day:
      row.day || '',

    time:
      normalizeTime(row.start_time),

    status:
      row.status || 'Planlandı',

    note:
      row.note || '',

    isMakeup:
      row.is_makeup === true,

    isActive:
      row.is_active !== false,

    createdAt:
      row.created_at,

    updatedAt:
      row.updated_at
  }
}

function mapLessonPlanFromDb(row) {
  const lessonType =
    row.lesson_type === 'group'
      ? 'group'
      : 'individual'

  return {
    ...mapCommonLesson(row),

    groupId:
      row.group_id || '',

    lessonType,

    isGroupLesson:
      lessonType === 'group',

    groupName:
      row.group_name || '',

    capacity:
      row.capacity === null ||
      row.capacity === undefined
        ? null
        : Number(row.capacity),

    relatedLessonId:
      row.related_lesson_id || null
  }
}

function mapLessonOccurrenceFromDb(row) {
  return {
    ...mapCommonLesson(row),

    lessonPlanId:
      row.lesson_plan_id || null,

    lessonDate:
      row.lesson_date || '',

    relatedLessonId:
      row.related_occurrence_id || null,

    relatedOccurrenceId:
      row.related_occurrence_id || null
  }
}

function validateLessonInput(form) {
  const studentId = String(
    form.studentId || ''
  ).trim()

  const packageId = String(
    form.packageId || ''
  ).trim()

  const teacherId = String(
    form.teacherId || ''
  ).trim()

  const day = String(
    form.day || ''
  ).trim()

  const time = normalizeTime(
    form.time
  )

  if (!studentId) {
    throw new Error(
      t('Öğrenci seçilmelidir.')
    )
  }

  if (!packageId) {
    throw new Error(
      t('Paket seçilmelidir.')
    )
  }

  if (!teacherId) {
    throw new Error(
      t('Öğretmen seçilmelidir.')
    )
  }

  if (!day) {
    throw new Error(
      t('Ders günü seçilmelidir.')
    )
  }

  if (!time) {
    throw new Error(
      t('Ders saati seçilmelidir.')
    )
  }

  return {
    student_id: studentId,
    package_id: packageId,
    teacher_id: teacherId,
    day,
    start_time: `${time}:00`,
    duration_minutes:
      parseDurationMinutes(
        form.duration ||
        form.durationMinutes
      ),
    status:
      String(
        form.status || 'Planlandı'
      ).trim(),
    note:
      String(form.note || '').trim() ||
      null,
    is_makeup:
      form.isMakeup === true,
    is_active: true
  }
}

export async function getLessonPlans() {
  const { data, error } = await supabase
    .from('lesson_plans')
    .select(lessonPlanSelect)
    .eq('is_active', true)
    .order('day')
    .order('start_time')

  if (error) {
    throw new Error(
      t('Ders programı alınamadı: {0}', error.message)
    )
  }

  return (data || []).map(
    mapLessonPlanFromDb
  )
}


/*
 * Dashboard ana ekranda bütün aktif ders planlarını yüklemez.
 * Bu sorgu yalnız bugünün tablo satırlarını ilişkili adlarla getirir.
 * Çakışma ve bekleyen telafi sayıları dashboardService içindeki
 * getDashboardLessonHealth() ile veritabanında hesaplanır.
 */
export async function getDashboardLessonPlanSnapshot({
  currentDayName = ''
} = {}) {
  const cleanDayName = String(
    currentDayName || ''
  ).trim()

  if (!cleanDayName) {
    return {
      todayLessons: []
    }
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_plans')
    .select(lessonPlanSelect)
    .eq('is_active', true)
    .eq('day', cleanDayName)
    .order('start_time')

  if (error) {
    throw new Error(
      t('Bugünkü ders programı alınamadı: {0}', error.message)
    )
  }

  return {
    todayLessons: (data || []).map(
      mapLessonPlanFromDb
    )
  }
}

export async function getLessonPlanStudents() {
  const {
    data,
    error
  } = await supabase
    .from('lesson_plan_students')
    .select(`
      id,
      lesson_plan_id,
      student_id,
      student_package_id,
      joined_at,
      is_active,
      created_at,
      updated_at
    `)
    .eq('is_active', true)
    .order('created_at')

  if (error) {
    throw new Error(
      t('Ders öğrencileri alınamadı: {0}', error.message)
    )
  }

  return (data || []).map(
    (row) => ({
      id: row.id,
      lessonPlanId:
        row.lesson_plan_id || '',
      studentId:
        row.student_id || '',
      studentPackageId:
        row.student_package_id || '',
      joinedAt:
        row.joined_at || null,
      isActive:
        row.is_active !== false,
      createdAt:
        row.created_at || null,
      updatedAt:
        row.updated_at || null
    })
  )
}

function formatLocalDateKey(date) {
  const year = date.getFullYear()
  const month = String(
    date.getMonth() + 1
  ).padStart(2, '0')
  const day = String(
    date.getDate()
  ).padStart(2, '0')

  return `${year}-${month}-${day}`
}

function getCurrentWeekRange() {
  const today = new Date()
  const monday = new Date(today)
  const dayOfWeek =
    monday.getDay() || 7

  monday.setHours(12, 0, 0, 0)
  monday.setDate(
    monday.getDate() -
      dayOfWeek +
      1
  )

  const sunday = new Date(monday)
  sunday.setDate(
    monday.getDate() + 6
  )

  return {
    startDate:
      formatLocalDateKey(monday),
    endDate:
      formatLocalDateKey(sunday)
  }
}

export async function getLessonOccurrences() {
  const {
    startDate,
    endDate
  } = getCurrentWeekRange()

  /*
   * Haftalık Ders Durumu ekranı yalnız seçili (şimdilik mevcut)
   * haftanın occurrence kayıtlarına ihtiyaç duyar. Geçmiş kayıtlar
   * aşağıdaki getLessonHistoryPage() ile zaten server-side
   * sayfalanır; burada tüm geçmişi tarayıcıya indirmeyiz.
   */
  const [
    weekResult,
    legacyMakeupResult
  ] = await Promise.all([
    supabase
      .from('lesson_occurrences')
      .select(lessonOccurrenceListSelect)
      .eq('is_active', true)
      .gte('lesson_date', startDate)
      .lte('lesson_date', endDate)
      .order('day')
      .order('start_time')
      .order('created_at'),

    /*
     * Tarihi olmayan eski telafi/test kayıtlarının geçiş sürecinde
     * görünmeye devam etmesi için küçük ve kontrollü bir üst sınır.
     */
    supabase
      .from('lesson_occurrences')
      .select(lessonOccurrenceListSelect)
      .eq('is_active', true)
      .eq('is_makeup', true)
      .is('lesson_date', null)
      .order('created_at', {
        ascending: false
      })
      .limit(100)
  ])

  if (weekResult.error) {
    throw new Error(
      t('Bu haftanın ders durumları alınamadı: {0}', weekResult.error.message)
    )
  }

  if (legacyMakeupResult.error) {
    throw new Error(
      t('Eski telafi kayıtları alınamadı: {0}', legacyMakeupResult.error.message)
    )
  }

  const rowsById = new Map()

  ;[
    ...(weekResult.data || []),
    ...(legacyMakeupResult.data || [])
  ].forEach((row) => {
    if (row?.id) {
      rowsById.set(
        String(row.id),
        row
      )
    }
  })

  return Array.from(
    rowsById.values()
  ).map(
    mapLessonOccurrenceFromDb
  )
}


export async function getLessonHistoryPage({
  page = 1,
  pageSize = 10,
  teacherId = '',
  studentId = '',
  status = 'all',
  startDate = '',
  endDate = '',
  sortOption = 'newest'
} = {}) {
  const safePage = Math.max(
    1,
    Number(page) || 1
  )

  const allowedPageSizes = [
    10,
    25,
    50
  ]

  const requestedPageSize =
    Number(pageSize)

  const safePageSize =
    allowedPageSizes.includes(
      requestedPageSize
    )
      ? requestedPageSize
      : 10

  const from =
    (safePage - 1) *
    safePageSize

  const to =
    from +
    safePageSize -
    1

  const historyStatuses = [
    'Yapıldı',
    'Telafi yapıldı',
    'İptal edildi'
  ]

  let query = supabase
    .from('lesson_occurrences')
    .select(
      lessonOccurrenceSelect,
      {
        count: 'exact'
      }
    )
    .in(
      'status',
      historyStatuses
    )

  if (teacherId) {
    query = query.eq(
      'teacher_id',
      teacherId
    )
  }

  if (studentId) {
    query = query.eq(
      'student_id',
      studentId
    )
  }

  if (
    status &&
    status !== 'all'
  ) {
    if (
      !historyStatuses.includes(
        status
      )
    ) {
      return {
        data: [],
        total: 0,
        page: safePage,
        pageSize: safePageSize
      }
    }

    query = query.eq(
      'status',
      status
    )
  }

  if (startDate) {
    query = query.gte(
      'lesson_date',
      startDate
    )
  }

  if (endDate) {
    query = query.lte(
      'lesson_date',
      endDate
    )
  }

  const ascending =
    sortOption === 'oldest'

  query = query
    .order(
      'lesson_date',
      {
        ascending,
        nullsFirst: false
      }
    )
    .order(
      'created_at',
      {
        ascending
      }
    )
    .range(from, to)

  const {
    data,
    error,
    count
  } = await query

  if (error) {
    throw new Error(
      t('Ders geçmişi alınamadı: {0}', error.message)
    )
  }

  return {
    data: (data || []).map(
      mapLessonOccurrenceFromDb
    ),
    total: Number(count || 0),
    page: safePage,
    pageSize: safePageSize
  }
}

export async function createLessonPlan(
  form
) {
  const row = {
    ...validateLessonInput(form),
    related_lesson_id:
      form.relatedLessonId || null
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_plans')
    .insert(row)
    .select(lessonPlanSelect)
    .single()

  if (error) {
    if (
      error.code === '23505' ||
      error.message
        .toLocaleLowerCase('tr-TR')
        .includes('duplicate')
    ) {
      throw new Error(
        t('Seçilen gün ve saatte öğrenci veya öğretmen için başka bir aktif ders bulunmaktadır.')
      )
    }

    throw new Error(
      t('Ders planı kaydedilemedi: {0}', error.message)
    )
  }

  const savedLesson =
    mapLessonPlanFromDb(data)

  notifyLessonOccurrencesStale()

  return savedLesson
}

function normalizeGroupParticipants(
  participants
) {
  if (!Array.isArray(participants)) {
    return []
  }

  const uniqueParticipants = new Map()

  participants.forEach((participant) => {
    const studentId = String(
      participant?.studentId || ''
    ).trim()

    const packageId = String(
      participant?.packageId || ''
    ).trim()

    const studentPackageId = String(
      participant?.studentPackageId || ''
    ).trim()

    if (
      !studentId ||
      !packageId ||
      !studentPackageId
    ) {
      return
    }

    uniqueParticipants.set(
      studentId,
      {
        studentId,
        packageId,
        studentPackageId
      }
    )
  })

  return Array.from(
    uniqueParticipants.values()
  )
}

export async function createGroupLessonPlan(
  form
) {
  const teacherId = String(
    form?.teacherId || ''
  ).trim()

  const day = String(
    form?.day || ''
  ).trim()

  const time = normalizeTime(
    form?.time
  )

  const groupName = String(
    form?.groupName || ''
  ).trim()

  const durationMinutes =
    parseDurationMinutes(
      form?.duration ||
      form?.durationMinutes
    )

  const participants =
    normalizeGroupParticipants(
      form?.participants
    )

  const requestedCapacity = Number(
    form?.capacity
  )

  const capacity =
    Number.isInteger(
      requestedCapacity
    ) &&
    requestedCapacity > 0
      ? requestedCapacity
      : participants.length

  if (!groupName) {
    throw new Error(
      t('Grup adı girilmelidir.')
    )
  }

  if (!teacherId) {
    throw new Error(
      t('Öğretmen seçilmelidir.')
    )
  }

  if (!day) {
    throw new Error(
      t('Ders günü seçilmelidir.')
    )
  }

  if (!time) {
    throw new Error(
      t('Ders saati seçilmelidir.')
    )
  }

  if (participants.length === 0) {
    throw new Error(
      t('Grup dersine en az bir öğrenci eklenmelidir.')
    )
  }

  if (
    capacity <
    participants.length
  ) {
    throw new Error(
      t('Kontenjan, seçilen öğrenci sayısından az olamaz.')
    )
  }

  const primaryParticipant =
    participants[0]

  /*
   * Mevcut bireysel ders yapısının ve eski ekranların
   * bozulmaması için grup dersinin ilk öğrencisi,
   * lesson_plans tablosundaki eski student_id ve
   * package_id alanlarında da tutulur.
   *
   * Grubun gerçek ve eksiksiz katılımcı listesi
   * lesson_plan_students tablosundadır.
   */
  const lessonPlanRow = {
    student_id:
      primaryParticipant.studentId,

    package_id:
      primaryParticipant.packageId,

    teacher_id:
      teacherId,

    day,

    start_time:
      `${time}:00`,

    duration_minutes:
      durationMinutes,

    status:
      String(
        form?.status ||
        'Planlandı'
      ).trim(),

    note:
      String(
        form?.note || ''
      ).trim() || null,

    is_makeup:
      false,

    related_lesson_id:
      null,

    is_active:
      true,

    group_id:
      String(
        form?.groupId || ''
      ).trim() || null,

    lesson_type:
      'group',

    group_name:
      groupName,

    capacity
  }

  const {
    data: createdPlan,
    error: lessonPlanError
  } = await supabase
    .from('lesson_plans')
    .insert(lessonPlanRow)
    .select(`
      id,
      student_id,
      package_id,
      teacher_id,
      day,
      start_time,
      duration_minutes,
      status,
      note,
      is_makeup,
      related_lesson_id,
      is_active,
      group_id,
      lesson_type,
      group_name,
      capacity,
      created_at,
      updated_at
    `)
    .single()

  if (lessonPlanError) {
    if (
      lessonPlanError.code ===
        '23505' ||
      String(
        lessonPlanError.message || ''
      )
        .toLocaleLowerCase('tr-TR')
        .includes('duplicate')
    ) {
      throw new Error(
        t('Seçilen gün ve saatte öğretmen veya öğrencilerden biri için başka bir aktif ders bulunmaktadır.')
      )
    }

    throw new Error(
      t('Grup dersi kaydedilemedi: {0}', lessonPlanError.message)
    )
  }

  const participantRows =
    participants.map(
      (participant) => ({
        lesson_plan_id:
          createdPlan.id,

        student_id:
          participant.studentId,

        student_package_id:
          participant.studentPackageId,

        is_active:
          true
      })
    )

  const {
    data: createdParticipants,
    error: participantsError
  } = await supabase
    .from('lesson_plan_students')
    .insert(participantRows)
    .select(`
      id,
      lesson_plan_id,
      student_id,
      student_package_id,
      joined_at,
      is_active,
      created_at,
      updated_at
    `)

  if (participantsError) {
    /*
     * Katılımcılar kaydedilemezse yarım bir grup dersi
     * bırakmamak için yeni oluşturulan plan geri silinir.
     */
    await supabase
      .from('lesson_plans')
      .delete()
      .eq(
        'id',
        createdPlan.id
      )

    throw new Error(
      t('Grup öğrencileri kaydedilemedi: {0}', participantsError.message)
    )
  }

  notifyLessonOccurrencesStale()

  return {
    id:
      createdPlan.id,

    teacherId:
      createdPlan.teacher_id || '',

    day:
      createdPlan.day || '',

    time:
      normalizeTime(
        createdPlan.start_time
      ),

    duration:
      `${Number(
        createdPlan.duration_minutes ||
        60
      )} dk`,

    durationMinutes:
      Number(
        createdPlan.duration_minutes ||
        60
      ),

    status:
      createdPlan.status ||
      'Planlandı',

    note:
      createdPlan.note || '',

    isMakeup:
      false,

    isActive:
      createdPlan.is_active !==
      false,

    groupId:
      createdPlan.group_id || '',

    lessonType:
      'group',

    isGroupLesson:
      true,

    groupName:
      createdPlan.group_name ||
      groupName,

    capacity:
      Number(
        createdPlan.capacity ||
        capacity
      ),

    studentId:
      primaryParticipant.studentId,

    packageId:
      primaryParticipant.packageId,

    participants:
      (createdParticipants || []).map(
        (participant) => ({
          id:
            participant.id,

          lessonPlanId:
            participant.lesson_plan_id,

          studentId:
            participant.student_id,

          studentPackageId:
            participant.student_package_id,

          joinedAt:
            participant.joined_at ||
            null,

          isActive:
            participant.is_active !==
            false,

          createdAt:
            participant.created_at ||
            null,

          updatedAt:
            participant.updated_at ||
            null
        })
      ),

    studentIds:
      participants.map(
        (participant) =>
          participant.studentId
      ),

    studentCount:
      participants.length,

    createdAt:
      createdPlan.created_at,

    updatedAt:
      createdPlan.updated_at
  }
}

export async function createLessonOccurrence(
  form
) {
  const row = {
    ...validateLessonInput(form),
    lesson_plan_id:
      form.lessonPlanId || null,
    lesson_date:
      form.lessonDate || null,
    related_occurrence_id:
      form.relatedOccurrenceId ||
      form.relatedLessonId ||
      null
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_occurrences')
    .insert(row)
    .select(lessonOccurrenceSelect)
    .single()

  if (error) {
    // lesson_occurrences_plan_date_key: aynı plana aynı gün ikinci kayıt
    if (error.code === '23505') {
      throw new Error(
        t('Bu ders için seçilen tarihte zaten bir kayıt var. Takvimde o güne tıklayarak mevcut dersi işaretleyiniz.')
      )
    }

    throw new Error(
      t('Ders durum kaydı oluşturulamadı: {0}', error.message)
    )
  }

  notifyLessonEarningsStale()

  return mapLessonOccurrenceFromDb(data)
}

export async function deleteLessonPlan(
  lessonId
) {
  const cleanLessonId = String(
    lessonId || ''
  ).trim()

  if (!cleanLessonId) {
    throw new Error(
      t('Ders planı kimliği bulunamadı.')
    )
  }

  const {
    data,
    error
  } = await supabase.rpc(
    'delete_lesson_plan_safely',
    {
      p_lesson_plan_id:
        cleanLessonId
    }
  )

  if (error) {
    throw new Error(
      t('Ders planı silinemedi: {0}', error.message)
    )
  }

  notifyLessonOccurrencesStale()

  notifyLessonEarningsStale()

  return data?.[0] || data || null
}

export async function deleteLessonOccurrence(
  occurrenceId
) {
  if (!occurrenceId) {
    throw new Error(
      t('Ders durum kaydı kimliği bulunamadı.')
    )
  }

  const { error } = await supabase
    .from('lesson_occurrences')
    .delete()
    .eq('id', occurrenceId)

  if (error) {
    throw new Error(
      t('Ders durum kaydı silinemedi: {0}', error.message)
    )
  }

  notifyLessonEarningsStale()
}

export async function updateLessonOccurrenceStatus(
  occurrenceId,
  status
) {
  if (!occurrenceId) {
    throw new Error(
      t('Ders durum kaydı kimliği bulunamadı.')
    )
  }

  const cleanStatus = String(
    status || ''
  ).trim()

  if (!cleanStatus) {
    throw new Error(
      t('Ders durumu bulunamadı.')
    )
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_occurrences')
    .update({
      status: cleanStatus
    })
    .eq('id', occurrenceId)
    .select(lessonOccurrenceSelect)
    .single()

  if (error) {
    throw new Error(
      t('Ders durumu güncellenemedi: {0}', error.message)
    )
  }

  notifyLessonEarningsStale()

  return mapLessonOccurrenceFromDb(data)
}
/*
 * İŞARETLENMEMİŞ DERSLER
 *
 * Ders programındaki her aktif plan her hafta tekrar eder. Haftalık
 * Ders Durumu ekranı yalnız bu haftayı gösterdiği için, geçmiş günlerde
 * "Yapıldı" / "İptal edildi" olarak işaretlenmemiş dersler ekrandan
 * kaybolur ve hakedişe girmez.
 *
 * Bu fonksiyon verilen tarih aralığında (bugünden önceki günler),
 * planın oluşturulduğu tarihten sonra düşen ve henüz sonuçlandırılmamış
 * her dersi listeler.
 */
const WEEKDAY_NAMES = [
  'Pazar',
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi'
]

function addDaysToDateKeyLocal(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00`)
  date.setDate(date.getDate() + days)

  return formatLocalDateKey(date)
}

export async function getUnmarkedLessons({
  startDate,
  endDate
}) {
  const todayKey = formatLocalDateKey(new Date())
  const yesterdayKey = addDaysToDateKeyLocal(todayKey, -1)

  const rangeEnd =
    endDate && endDate < yesterdayKey
      ? endDate
      : yesterdayKey

  if (!startDate || startDate > rangeEnd) {
    return []
  }

  const [
    lessonPlans,
    occurrenceResult
  ] = await Promise.all([
    getLessonPlans(),
    fetchAllRows(() =>
      supabase
        .from('lesson_occurrences')
        .select('id, lesson_plan_id, lesson_date, status')
        .eq('is_active', true)
        .eq('is_makeup', false)
        .not('lesson_plan_id', 'is', null)
        .gte('lesson_date', startDate)
        .lte('lesson_date', rangeEnd)
        .order('id')
    )
  ])

  if (occurrenceResult.error) {
    throw new Error(
      t('Ders kayıtları alınamadı: {0}', occurrenceResult.error.message)
    )
  }

  /*
   * "Planlandı" durumundaki kayıt (ör. "Geri al" yapılmış ders)
   * sonuçlanmamış sayılır; işaretlenince bu kayıt güncellenir.
   */
  const occurrenceByPlanAndDate = new Map(
    (occurrenceResult.data || []).map((row) => [
      `${row.lesson_plan_id}-${row.lesson_date}`,
      row
    ])
  )

  const unmarkedLessons = []

  lessonPlans
    .filter((plan) => plan.isActive !== false)
    .forEach((plan) => {
      const planStart = String(
        plan.createdAt || ''
      ).slice(0, 10)

      let dateKey =
        planStart && planStart > startDate
          ? planStart
          : startDate

      while (dateKey <= rangeEnd) {
        const weekdayName =
          WEEKDAY_NAMES[
            new Date(`${dateKey}T12:00:00`).getDay()
          ]

        if (weekdayName === plan.day) {
          const occurrence =
            occurrenceByPlanAndDate.get(
              `${plan.id}-${dateKey}`
            )

          if (
            !occurrence ||
            occurrence.status === 'Planlandı'
          ) {
            unmarkedLessons.push({
              ...plan,
              key: `${plan.id}-${dateKey}`,
              lessonPlanId: plan.id,
              occurrenceId: occurrence?.id || '',
              lessonDate: dateKey,
              status: 'Planlandı'
            })
          }

          dateKey = addDaysToDateKeyLocal(dateKey, 7)
        } else {
          dateKey = addDaysToDateKeyLocal(dateKey, 1)
        }
      }
    })

  return unmarkedLessons.sort(
    (first, second) =>
      first.lessonDate.localeCompare(second.lessonDate) ||
      String(first.time).localeCompare(String(second.time))
  )
}

/*
 * Eğitim yılı 1 Eylül'de başlar. İşaretlenmemiş ders kontrolü bu
 * tarihten itibaren yapılır (Eylül–Ağustos).
 */
export function getAcademicYearStartDate(todayKey) {
  const year = Number(String(todayKey).slice(0, 4))
  const month = Number(String(todayKey).slice(5, 7))

  return `${month >= 9 ? year : year - 1}-09-01`
}

export const UNMARKED_LESSONS_QUERY_ROOT = [
  'unmarked-lessons'
]

/*
 * Ders Durum Takibi ve Dashboard aynı sorguyu (aynı cache) kullanır.
 */
export function getAcademicYearUnmarkedLessonsQuery(todayKey) {
  const startDate =
    getAcademicYearStartDate(todayKey)

  return {
    queryKey: [
      ...UNMARKED_LESSONS_QUERY_ROOT,
      'academic-year',
      startDate,
      todayKey
    ],
    queryFn: () =>
      getUnmarkedLessons({
        startDate,
        endDate: todayKey
      }),
    staleTime: 60_000,
    refetchOnWindowFocus: false
  }
}

/*
 * AYLIK DERS TAKVİMİ
 *
 * Verilen tarih aralığındaki her günün dersleri:
 * - Ders programındaki planların o güne düşen tekrarları
 *   (işaretlendiyse kaydın durumu, işaretlenmediyse "Planlandı"),
 * - Telafi dersleri,
 * - Planı sonradan silinmiş (ör. öğrencisi pasife alınmış) ama
 *   o tarihte işaretlenmiş dersler.
 */
export async function getLessonCalendar({
  startDate,
  endDate
}) {
  if (!startDate || !endDate || startDate > endDate) {
    return []
  }

  const [
    lessonPlans,
    occurrenceResult
  ] = await Promise.all([
    getLessonPlans(),
    supabase
      .from('lesson_occurrences')
      .select(lessonOccurrenceSelect)
      .eq('is_active', true)
      .gte('lesson_date', startDate)
      .lte('lesson_date', endDate)
  ])

  if (occurrenceResult.error) {
    throw new Error(
      t('Ders kayıtları alınamadı: {0}', occurrenceResult.error.message)
    )
  }

  const occurrences = (
    occurrenceResult.data || []
  ).map(mapLessonOccurrenceFromDb)

  const activePlans = lessonPlans.filter(
    (plan) => plan.isActive !== false
  )

  const activePlanIds = new Set(
    activePlans.map((plan) => String(plan.id))
  )

  const regularOccurrenceByPlanAndDate = new Map(
    occurrences
      .filter(
        (occurrence) =>
          !occurrence.isMakeup &&
          occurrence.lessonPlanId
      )
      .map((occurrence) => [
        `${occurrence.lessonPlanId}-${occurrence.lessonDate}`,
        occurrence
      ])
  )

  const calendarLessons = []

  /*
   * Plan tekrarına eşleşen kayıtlar. Eşleşmeyen kayıtlar (ör. sonradan
   * eklenen geçmiş tarihli grup dersi) aşağıda ayrıca listelenir.
   */
  const matchedOccurrenceIds = new Set()

  activePlans.forEach((plan) => {
    const planStart = String(
      plan.createdAt || ''
    ).slice(0, 10)

    let dateKey =
      planStart && planStart > startDate
        ? planStart
        : startDate

    while (dateKey <= endDate) {
      const weekdayName =
        WEEKDAY_NAMES[
          new Date(`${dateKey}T12:00:00`).getDay()
        ]

      if (weekdayName !== plan.day) {
        dateKey = addDaysToDateKeyLocal(dateKey, 1)
        continue
      }

      const occurrence =
        regularOccurrenceByPlanAndDate.get(
          `${plan.id}-${dateKey}`
        )

      if (occurrence) {
        matchedOccurrenceIds.add(String(occurrence.id))
      }

      calendarLessons.push({
        ...plan,
        key: `${plan.id}-${dateKey}`,
        lessonPlanId: plan.id,
        occurrenceId: occurrence?.id || '',
        lessonDate: dateKey,
        status: occurrence?.status || 'Planlandı',
        note: occurrence?.note || plan.note || '',
        isMakeup: false
      })

      dateKey = addDaysToDateKeyLocal(dateKey, 7)
    }
  })

  occurrences.forEach((occurrence) => {
    const belongsToActivePlan =
      !occurrence.isMakeup &&
      occurrence.lessonPlanId &&
      activePlanIds.has(
        String(occurrence.lessonPlanId)
      )

    if (
      belongsToActivePlan &&
      matchedOccurrenceIds.has(String(occurrence.id))
    ) {
      return
    }

    const plan = belongsToActivePlan
      ? activePlans.find((item) =>
          String(item.id) ===
          String(occurrence.lessonPlanId)
        )
      : null

    calendarLessons.push({
      // Grup bilgisi (ad, katılımcılar) plandan gelir.
      ...(plan || {}),
      ...occurrence,
      key: `occurrence-${occurrence.id}`,
      occurrenceId: occurrence.id
    })
  })

  return calendarLessons.sort(
    (first, second) =>
      first.lessonDate.localeCompare(second.lessonDate) ||
      String(first.time).localeCompare(String(second.time))
  )
}
