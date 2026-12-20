import { supabase } from '../lib/supabase'
import { getLocale, t } from '../i18n'

/*
 * Personel kartları (supabase/setup/07_staff_members.sql).
 * Maaş bilgisi içerdiği için veritabanında yalnız admin okuyup yazabilir.
 */

// Görev alanında öneri olarak gösterilir; serbest yazılabilir
export const STAFF_ROLE_SUGGESTIONS = [
  'Kurum Müdürü',
  'Müdür Yardımcısı',
  'Sekreter',
  'Muhasebe',
  'Halkla İlişkiler',
  'Temizlik Görevlisi',
  'Güvenlik Görevlisi',
  'Mutfak / Çay Ocağı',
  'Şoför'
]

// Ödeme dönemi mevcut kayıtlarla aynı biçimde Türkçe tutulur: "Aralık 2026"
const PERIOD_MONTH_NAMES = [
  'Ocak',
  'Şubat',
  'Mart',
  'Nisan',
  'Mayıs',
  'Haziran',
  'Temmuz',
  'Ağustos',
  'Eylül',
  'Ekim',
  'Kasım',
  'Aralık'
]

// "2026-12-20" -> { label: "Aralık 2026", start: "2026-12-01", end: "2026-12-31" }
export function getSalaryPeriod(dateKey) {
  const [year, month] = String(dateKey)
    .split('-')
    .map(Number)

  const lastDay = new Date(year, month, 0).getDate()
  const prefix = String(dateKey).slice(0, 8)

  return {
    label: `${PERIOD_MONTH_NAMES[month - 1]} ${year}`,
    start: `${prefix}01`,
    end: `${prefix}${String(lastDay).padStart(2, '0')}`
  }
}

/*
 * Kayıtlı Türkçe dönemi seçili dile göre gösterir:
 * "Aralık 2026" -> "December 2026" (İngilizce). Tanınmayan dönem
 * (elle yazılmış serbest metin) olduğu gibi döner.
 */
export function formatPeriodLabel(label) {
  const match = String(label || '').trim().match(/^(\S+)\s+(\d{4})$/)

  if (!match) return label

  const monthIndex = PERIOD_MONTH_NAMES.findIndex(
    (name) =>
      name.toLocaleLowerCase('tr-TR') ===
      match[1].toLocaleLowerCase('tr-TR')
  )

  if (monthIndex < 0) return label

  return new Date(Number(match[2]), monthIndex, 1).toLocaleDateString(
    getLocale(),
    { month: 'long', year: 'numeric' }
  )
}

const staffMemberSelect = `
  id,
  full_name,
  role_title,
  phone,
  email,
  start_date,
  monthly_salary,
  salary_day,
  note,
  is_active,
  created_at,
  updated_at
`

function mapStaffMemberFromDb(row) {
  return {
    id: row.id,
    fullName: row.full_name || '',
    roleTitle: row.role_title || '',
    phone: row.phone || '',
    email: row.email || '',
    startDate: row.start_date || '',
    monthlySalary:
      row.monthly_salary === null ||
      row.monthly_salary === undefined
        ? null
        : Number(row.monthly_salary),
    salaryDay: row.salary_day ?? null,
    note: row.note || '',
    isActive: row.is_active !== false,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function cleanOptionalText(value) {
  const cleanValue = String(value ?? '').trim()
  return cleanValue || null
}

// Tablo yoksa (07 çalıştırılmamış) anlaşılır mesaj
function getStaffErrorMessage(error, fallbackMessage) {
  const code = String(error?.code || '')
  const message = String(error?.message || '')

  if (code === '23505') {
    return t('Bu ad ve görevle kayıtlı aktif bir personel zaten var.')
  }

  if (code === '42501') {
    return t('Bu işlem için admin yetkisi gereklidir.')
  }

  // Tablo / sütun bulunamadı
  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42703' ||
    (/staff_member/.test(message) &&
      /does not exist|could not find|schema cache/i.test(message))
  ) {
    return t('Personel kartları için veritabanı güncellemesi (07_staff_members.sql) henüz çalıştırılmamış.')
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return t('İnternet bağlantısı bulunamadı. Bağlantınızı kontrol edip tekrar deneyiniz.')
  }

  return fallbackMessage
}

function buildStaffMemberRow(form) {
  const fullName = String(form.fullName || '').trim()
  const roleTitle = String(form.roleTitle || '').trim()

  if (!fullName) {
    throw new Error(t('Personel adı zorunludur.'))
  }

  if (!roleTitle) {
    throw new Error(t('Personelin görevi zorunludur.'))
  }

  const salaryText = String(form.monthlySalary ?? '').trim()
  const monthlySalary = salaryText === '' ? null : Number(salaryText)

  if (
    monthlySalary !== null &&
    (!Number.isFinite(monthlySalary) || monthlySalary < 0)
  ) {
    throw new Error(t('Aylık maaş 0 veya daha büyük olmalıdır.'))
  }

  const dayText = String(form.salaryDay ?? '').trim()
  const salaryDay = dayText === '' ? null : Number(dayText)

  if (
    salaryDay !== null &&
    (!Number.isInteger(salaryDay) || salaryDay < 1 || salaryDay > 31)
  ) {
    throw new Error(t('Maaş günü 1 ile 31 arasında olmalıdır.'))
  }

  const phone = cleanOptionalText(form.phone)

  if (phone && !/^0\d{10}$/.test(phone.replace(/\s/g, ''))) {
    throw new Error(t('Telefon 05xx xxx xx xx biçiminde 11 haneli olmalıdır.'))
  }

  return {
    full_name: fullName,
    role_title: roleTitle,
    phone: phone ? phone.replace(/\s/g, '') : null,
    email: cleanOptionalText(form.email),
    start_date: cleanOptionalText(form.startDate),
    monthly_salary: monthlySalary,
    salary_day: salaryDay,
    note: cleanOptionalText(form.note)
  }
}

export async function getStaffMembers() {
  const { data, error } = await supabase
    .from('staff_members')
    .select(staffMemberSelect)
    .order('is_active', { ascending: false })
    .order('full_name', { ascending: true })

  if (error) {
    throw new Error(
      getStaffErrorMessage(error, t('Personel listesi alınamadı.'))
    )
  }

  return (data || []).map(mapStaffMemberFromDb)
}

export async function createStaffMember(form) {
  const row = buildStaffMemberRow(form)

  const { data, error } = await supabase
    .from('staff_members')
    .insert({ ...row, is_active: true })
    .select(staffMemberSelect)
    .single()

  if (error) {
    throw new Error(
      getStaffErrorMessage(error, t('Personel kaydedilemedi.'))
    )
  }

  return mapStaffMemberFromDb(data)
}

export async function updateStaffMember(id, form) {
  const row = buildStaffMemberRow(form)

  const { data, error } = await supabase
    .from('staff_members')
    .update(row)
    .eq('id', id)
    .select(staffMemberSelect)
    .single()

  if (error) {
    throw new Error(
      getStaffErrorMessage(error, t('Personel bilgileri güncellenemedi.'))
    )
  }

  return mapStaffMemberFromDb(data)
}

export async function setStaffMemberActive(id, isActive) {
  const { data, error } = await supabase
    .from('staff_members')
    .update({ is_active: isActive })
    .eq('id', id)
    .select(staffMemberSelect)
    .single()

  if (error) {
    throw new Error(
      getStaffErrorMessage(error, t('Personel durumu güncellenemedi.'))
    )
  }

  return mapStaffMemberFromDb(data)
}

/*
 * Seçilen ay için personel başına ödenen maaş toplamı.
 * Dönemi yazılmış maaş ödemeleri dönem adına, dönemi boş olanlar
 * ödeme tarihine göre o aya sayılır. İptal edilenler sayılmaz.
 * Sonuç: { [staffMemberId]: toplam }
 */
export async function getSalaryTotalsForPeriod(period) {
  const { data, error } = await supabase
    .from('staff_payments')
    .select('staff_member_id, amount')
    .eq('status', 'Aktif')
    .eq('payment_type', 'Maaş')
    .not('staff_member_id', 'is', null)
    .or(
      `payment_period.eq."${period.label}",` +
      `and(payment_period.is.null,payment_date.gte.${period.start},payment_date.lte.${period.end})`
    )

  if (error) {
    throw new Error(
      getStaffErrorMessage(error, t('Maaş ödemeleri alınamadı.'))
    )
  }

  return (data || []).reduce((totals, row) => {
    const key = String(row.staff_member_id)
    totals[key] = (totals[key] || 0) + Number(row.amount || 0)
    return totals
  }, {})
}
