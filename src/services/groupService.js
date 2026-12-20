import { supabase } from '../lib/supabase'
import { t } from '../i18n'

const lessonGroupSelect = `
  id,
  name,
  specialty_id,
  default_teacher_id,
  default_duration_minutes,
  capacity,
  is_active,
  created_at,
  updated_at,

  specialty:specialties (
    id,
    name
  ),

  default_teacher:teachers (
    id,
    full_name
  )
`

function normalizePositiveInteger(
  value,
  fallback
) {
  const numericValue = Number(value)

  if (
    Number.isInteger(numericValue) &&
    numericValue > 0
  ) {
    return numericValue
  }

  return fallback
}

function mapLessonGroupFromDb(row) {
  return {
    id: row.id,

    name:
      row.name || '',

    specialtyId:
      row.specialty_id || '',

    specialtyName:
      row.specialty?.name || '',

    defaultTeacherId:
      row.default_teacher_id || '',

    defaultTeacherName:
      row.default_teacher?.full_name || '',

    defaultDurationMinutes:
      Number(
        row.default_duration_minutes ||
        60
      ),

    capacity:
      Number(
        row.capacity || 1
      ),

    isActive:
      row.is_active !== false,

    createdAt:
      row.created_at || null,

    updatedAt:
      row.updated_at || null
  }
}

function validateLessonGroupInput(
  form
) {
  const name = String(
    form?.name || ''
  ).trim()

  const specialtyId = String(
    form?.specialtyId || ''
  ).trim()

  const defaultTeacherId = String(
    form?.defaultTeacherId || ''
  ).trim()

  const defaultDurationMinutes =
    normalizePositiveInteger(
      form?.defaultDurationMinutes,
      60
    )

  const capacity =
    normalizePositiveInteger(
      form?.capacity,
      6
    )

  if (!name) {
    throw new Error(
      t('Grup adı girilmelidir.')
    )
  }

  if (!specialtyId) {
    throw new Error(
      t('Grubun branşı seçilmelidir.')
    )
  }

  return {
    name,
    specialty_id:
      specialtyId,
    default_teacher_id:
      defaultTeacherId || null,
    default_duration_minutes:
      defaultDurationMinutes,
    capacity,
    is_active:
      form?.isActive !== false
  }
}

export async function getLessonGroups({
  includeInactive = false
} = {}) {
  let query = supabase
    .from('lesson_groups')
    .select(lessonGroupSelect)
    .order('name')

  if (!includeInactive) {
    query = query.eq(
      'is_active',
      true
    )
  }

  const {
    data,
    error
  } = await query

  if (error) {
    throw new Error(
      t('Ders grupları alınamadı: {0}', error.message)
    )
  }

  return (data || []).map(
    mapLessonGroupFromDb
  )
}


function sanitizeLessonGroupStudentSearch(value) {
  return String(value || '')
    .replace(/[,%()*_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export async function searchLessonGroupStudents(
  searchText,
  {
    limit = 8
  } = {}
) {
  const cleanSearch =
    sanitizeLessonGroupStudentSearch(
      searchText
    )

  if (cleanSearch.length < 2) {
    return []
  }

  const safeLimit = Math.min(
    Math.max(
      Number(limit) || 8,
      1
    ),
    20
  )

  const searchPattern =
    `*${cleanSearch}*`

  const {
    data,
    error
  } = await supabase
    .from('students')
    .select(`
      id,
      full_name,
      tc_no,
      status,
      is_active,
      is_archived
    `)
    .eq('is_active', true)
    .or(
      [
        `and(is_archived.eq.false,full_name.ilike.${searchPattern})`,
        `and(is_archived.is.null,full_name.ilike.${searchPattern})`,
        `and(is_archived.eq.false,tc_no.ilike.${searchPattern})`,
        `and(is_archived.is.null,tc_no.ilike.${searchPattern})`
      ].join(',')
    )
    .order('full_name')
    .limit(safeLimit)

  if (error) {
    throw new Error(
      t('Öğrenci araması yapılamadı: {0}', error.message)
    )
  }

  return (data || [])
    .filter(
      (row) =>
        row.is_active !== false &&
        row.is_archived !== true &&
        String(row.status || '')
          .trim()
          .toLocaleLowerCase('tr-TR') !==
          'pasif'
    )
    .map((row) => ({
      id: row.id,
      fullName:
        row.full_name || '',
      tcNo:
        row.tc_no || '',
      status:
        row.status || '',
      isActive:
        row.is_active !== false,
      isArchived:
        row.is_archived === true
    }))
}

export async function getLessonGroupStudentPackages(
  studentId
) {
  const cleanStudentId = String(
    studentId || ''
  ).trim()

  if (!cleanStudentId) {
    return []
  }

  const {
    data,
    error
  } = await supabase
    .from('student_packages')
    .select(`
      id,
      student_id,
      package_id,
      status,
      is_active,
      created_at,

      package:packages (
        id,
        name,

        specialty:specialties (
          id,
          name
        )
      )
    `)
    .eq('student_id', cleanStudentId)
    .eq('is_active', true)
    .order(
      'created_at',
      {
        ascending: false
      }
    )

  if (error) {
    throw new Error(
      t('Öğrenci paketleri alınamadı: {0}', error.message)
    )
  }

  return (data || [])
    .filter(
      (row) =>
        row.is_active !== false &&
        String(row.status || '')
          .trim()
          .toLocaleLowerCase('tr-TR') !==
          'sonlandırıldı'
    )
    .map((row) => ({
      studentPackageId:
        row.id || '',
      studentId:
        row.student_id || '',
      packageId:
        row.package_id || '',
      packageName:
        row.package?.name ||
        'Tanımsız Paket',
      specialtyName:
        row.package?.specialty?.name || '',
      status:
        row.status || '',
      isActive:
        row.is_active !== false
    }))
}

export async function createLessonGroup(
  form
) {
  const row =
    validateLessonGroupInput(
      form
    )

  const {
    data,
    error
  } = await supabase
    .from('lesson_groups')
    .insert(row)
    .select(lessonGroupSelect)
    .single()

  if (error) {
    throw new Error(
      t('Ders grubu kaydedilemedi: {0}', error.message)
    )
  }

  return mapLessonGroupFromDb(
    data
  )
}

export async function updateLessonGroup(
  groupId,
  form
) {
  const cleanGroupId = String(
    groupId || ''
  ).trim()

  if (!cleanGroupId) {
    throw new Error(
      t('Ders grubu kimliği bulunamadı.')
    )
  }

  const row =
    validateLessonGroupInput(
      form
    )

  const {
    data: currentGroup,
    error: currentGroupError
  } = await supabase
    .from('lesson_groups')
    .select('id, specialty_id')
    .eq('id', cleanGroupId)
    .single()

  if (currentGroupError || !currentGroup) {
    throw new Error(
      t('Ders grubu bulunamadı.')
    )
  }

  const {
    count: activeMemberCount,
    error: memberCountError
  } = await supabase
    .from('lesson_group_students')
    .select('id', {
      count: 'exact',
      head: true
    })
    .eq('group_id', cleanGroupId)
    .eq('is_active', true)

  if (memberCountError) {
    throw new Error(
      t('Grup öğrencileri kontrol edilemedi: {0}', memberCountError.message)
    )
  }

  if (row.capacity < (activeMemberCount || 0)) {
    throw new Error(
      t('Kontenjan, gruptaki öğrenci sayısından ({0}) az olamaz.', activeMemberCount)
    )
  }

  if (
    (activeMemberCount || 0) > 0 &&
    String(currentGroup.specialty_id) !==
      String(row.specialty_id)
  ) {
    throw new Error(
      t('Grupta öğrenci varken branş değiştirilemez. Önce öğrencileri gruptan çıkarınız.')
    )
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_groups')
    .update({
      ...row,
      updated_at:
        new Date().toISOString()
    })
    .eq(
      'id',
      cleanGroupId
    )
    .select(lessonGroupSelect)
    .single()

  if (error) {
    throw new Error(
      t('Ders grubu güncellenemedi: {0}', error.message)
    )
  }

  return mapLessonGroupFromDb(
    data
  )
}

/*
 * Grubu kalıcı olarak siler. Gruba bağlı ders planı
 * (geçmiş dahil) varsa ders ve kazanç kayıtları bozulmasın
 * diye silmeye izin verilmez; bu durumda grup pasife alınmalıdır.
 * Grup üyelikleri veritabanında ON DELETE CASCADE ile silinir.
 */
export async function deleteLessonGroup(
  groupId
) {
  const cleanGroupId = String(
    groupId || ''
  ).trim()

  if (!cleanGroupId) {
    throw new Error(
      t('Ders grubu kimliği bulunamadı.')
    )
  }

  const {
    count: lessonPlanCount,
    error: lessonPlanError
  } = await supabase
    .from('lesson_plans')
    .select('id', {
      count: 'exact',
      head: true
    })
    .eq('group_id', cleanGroupId)

  if (lessonPlanError) {
    throw new Error(
      t('Grubun ders planları kontrol edilemedi: {0}', lessonPlanError.message)
    )
  }

  if ((lessonPlanCount || 0) > 0) {
    const blockedError = new Error(
      t('Bu grubun ders programında kayıtlı dersleri var. Ders geçmişi korunması için grup silinemez; bunun yerine grubu pasif yapabilirsiniz.')
    )

    blockedError.isBlocked = true
    throw blockedError
  }

  const {
    error
  } = await supabase
    .from('lesson_groups')
    .delete()
    .eq('id', cleanGroupId)

  if (error) {
    throw new Error(
      t('Ders grubu silinemedi: {0}', error.message)
    )
  }
}

export async function setLessonGroupActive(
  groupId,
  isActive
) {
  const cleanGroupId = String(
    groupId || ''
  ).trim()

  if (!cleanGroupId) {
    throw new Error(
      t('Ders grubu kimliği bulunamadı.')
    )
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_groups')
    .update({
      is_active:
        isActive === true,
      updated_at:
        new Date().toISOString()
    })
    .eq(
      'id',
      cleanGroupId
    )
    .select(lessonGroupSelect)
    .single()

  if (error) {
    throw new Error(
      t('Ders grubu durumu güncellenemedi: {0}', error.message)
    )
  }

  return mapLessonGroupFromDb(
    data
  )
}

function mapLessonGroupStudentFromDb(row) {
  return {
    id: row.id,

    groupId:
      row.group_id || '',

    studentId:
      row.student_id || '',

    studentPackageId:
      row.student_package_id || '',

    studentName:
      row.student?.full_name || '',

    studentTcNo:
      row.student?.tc_no || '',

    studentPhone:
      row.student?.phone || '',

    packageId:
      row.student_package?.package_id || '',

    packageName:
      row.student_package?.package?.name || '',

    packagePrice:
      Number(
        row.student_package?.agreed_price || 0
      ),

    paymentPeriod:
      row.student_package?.payment_period || '',

    specialtyName:
      row.student_package?.package?.specialty?.name || '',

    joinedAt:
      row.joined_at || null,

    leftAt:
      row.left_at || null,

    isActive:
      row.is_active !== false,

    createdAt:
      row.created_at || null,

    updatedAt:
      row.updated_at || null
  }
}

const lessonGroupStudentSelect = `
  id,
  group_id,
  student_id,
  student_package_id,
  joined_at,
  left_at,
  is_active,
  created_at,
  updated_at,

  student:students (
    id,
    full_name,
    tc_no,
    phone
  ),

  student_package:student_packages (
    id,
    package_id,
    agreed_price,
    payment_period,

    package:packages (
      id,
      name,

      specialty:specialties (
        id,
        name
      )
    )
  )
`

export async function getLessonGroupStudents(
  groupId
) {
  const cleanGroupId = String(
    groupId || ''
  ).trim()

  if (!cleanGroupId) {
    return []
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_group_students')
    .select(lessonGroupStudentSelect)
    .eq('group_id', cleanGroupId)
    .eq('is_active', true)
    .order('joined_at')

  if (error) {
    throw new Error(
      t('Grup öğrencileri alınamadı: {0}', error.message)
    )
  }

  return (data || []).map(
    mapLessonGroupStudentFromDb
  )
}

export async function addStudentToLessonGroup({
  groupId,
  studentId,
  studentPackageId
}) {
  const cleanGroupId = String(
    groupId || ''
  ).trim()

  const cleanStudentId = String(
    studentId || ''
  ).trim()

  const cleanStudentPackageId = String(
    studentPackageId || ''
  ).trim()

  if (!cleanGroupId) {
    throw new Error(
      t('Ders grubu seçilmelidir.')
    )
  }

  if (!cleanStudentId) {
    throw new Error(
      t('Öğrenci seçilmelidir.')
    )
  }

  if (!cleanStudentPackageId) {
    throw new Error(
      t('Öğrencinin paketi seçilmelidir.')
    )
  }

  const {
    data: packageRecord,
    error: packageError
  } = await supabase
    .from('student_packages')
    .select('id, student_id, is_active')
    .eq('id', cleanStudentPackageId)
    .eq('student_id', cleanStudentId)
    .single()

  if (packageError || !packageRecord) {
    throw new Error(
      t('Seçilen paket bu öğrenciye ait değildir.')
    )
  }

  if (packageRecord.is_active === false) {
    throw new Error(
      t('Sonlandırılmış paket gruba bağlanamaz.')
    )
  }

  const {
    data: existingRecord,
    error: existingError
  } = await supabase
    .from('lesson_group_students')
    .select('id, is_active')
    .eq('group_id', cleanGroupId)
    .eq('student_id', cleanStudentId)
    .maybeSingle()

  if (existingError) {
    throw new Error(
      t('Grup üyeliği kontrol edilemedi: {0}', existingError.message)
    )
  }

  let query

  if (existingRecord) {
    if (existingRecord.is_active !== false) {
      throw new Error(
        t('Bu öğrenci zaten gruba kayıtlıdır.')
      )
    }

    query = supabase
      .from('lesson_group_students')
      .update({
        student_package_id:
          cleanStudentPackageId,
        joined_at:
          new Date().toISOString(),
        left_at: null,
        is_active: true,
        updated_at:
          new Date().toISOString()
      })
      .eq('id', existingRecord.id)
  } else {
    query = supabase
      .from('lesson_group_students')
      .insert({
        group_id:
          cleanGroupId,
        student_id:
          cleanStudentId,
        student_package_id:
          cleanStudentPackageId,
        is_active: true
      })
  }

  const {
    data,
    error
  } = await query
    .select(lessonGroupStudentSelect)
    .single()

  if (error) {
    throw new Error(
      t('Öğrenci gruba eklenemedi: {0}', error.message)
    )
  }

  return mapLessonGroupStudentFromDb(
    data
  )
}

export async function removeStudentFromLessonGroup(
  membershipId
) {
  const cleanMembershipId = String(
    membershipId || ''
  ).trim()

  if (!cleanMembershipId) {
    throw new Error(
      t('Grup üyeliği bulunamadı.')
    )
  }

  const {
    data,
    error
  } = await supabase
    .from('lesson_group_students')
    .update({
      is_active: false,
      left_at:
        new Date().toISOString(),
      updated_at:
        new Date().toISOString()
    })
    .eq('id', cleanMembershipId)
    .select(lessonGroupStudentSelect)
    .single()

  if (error) {
    throw new Error(
      t('Öğrenci gruptan çıkarılamadı: {0}', error.message)
    )
  }

  return mapLessonGroupStudentFromDb(
    data
  )
}
