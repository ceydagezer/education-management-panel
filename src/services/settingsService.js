import { supabase } from '../lib/supabase'
import { t } from '../i18n'

/*
 * Kurum ayarları (supabase/setup/10_institution_settings.sql).
 * Uygulama açılışında bir kez okunur ve bellekte tutulur; ödeme
 * tolerans süresi, makbuz başlığı gibi yerler getSettings() ile
 * eşzamanlı okur. Tablo yoksa (10 çalıştırılmadıysa) varsayılanlar
 * kullanılır.
 */
export const DEFAULT_SETTINGS = {
  institutionName: '',
  phone: '',
  address: '',
  graceDays: 3,
  upcomingDays: 7,
  academicYearStartMonth: 9
}

let currentSettings = { ...DEFAULT_SETTINGS }
let settingsTableMissing = false

function mapSettingsFromDb(row) {
  return {
    institutionName: row.institution_name || '',
    phone: row.phone || '',
    address: row.address || '',
    graceDays: Number(row.grace_days ?? DEFAULT_SETTINGS.graceDays),
    upcomingDays: Number(row.upcoming_days ?? DEFAULT_SETTINGS.upcomingDays),
    academicYearStartMonth: Number(
      row.academic_year_start_month ?? DEFAULT_SETTINGS.academicYearStartMonth
    )
  }
}

function isMissingTableError(error) {
  const code = String(error?.code || '')
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /institution_settings/.test(String(error?.message || ''))
  )
}

export function getSettings() {
  return currentSettings
}

export function isSettingsTableMissing() {
  return settingsTableMissing
}

export async function loadSettings() {
  const { data, error } = await supabase
    .from('institution_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle()

  if (error) {
    settingsTableMissing = isMissingTableError(error)

    if (!settingsTableMissing) {
      console.error('Kurum ayarları alınamadı:', error)
    }

    return currentSettings
  }

  settingsTableMissing = false
  currentSettings = data
    ? mapSettingsFromDb(data)
    : { ...DEFAULT_SETTINGS }

  return currentSettings
}

export async function saveSettings(form) {
  const graceDays = Number(form.graceDays)
  const upcomingDays = Number(form.upcomingDays)
  const startMonth = Number(form.academicYearStartMonth)
  const institutionName = String(form.institutionName || '').trim()

  if (institutionName.length > 120) {
    throw new Error(t('Kurum adı en fazla 120 karakter olabilir.'))
  }

  if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 30) {
    throw new Error(t('Tolerans süresi 0 ile 30 gün arasında olmalıdır.'))
  }

  if (!Number.isInteger(upcomingDays) || upcomingDays < 1 || upcomingDays > 60) {
    throw new Error(t('Yaklaşan tahsilat süresi 1 ile 60 gün arasında olmalıdır.'))
  }

  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new Error(t('Eğitim yılı başlangıç ayı seçiniz.'))
  }

  const { data, error } = await supabase
    .from('institution_settings')
    .update({
      institution_name: institutionName,
      phone: String(form.phone || '').trim(),
      address: String(form.address || '').trim(),
      grace_days: graceDays,
      upcoming_days: upcomingDays,
      academic_year_start_month: startMonth
    })
    .eq('id', 1)
    .select('*')
    .maybeSingle()

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error(t('Kurum ayarları için veritabanı güncellemesi (10_institution_settings.sql) henüz çalıştırılmamış.'))
    }

    throw new Error(error.message || t('Ayarlar kaydedilemedi.'))
  }

  if (!data) {
    throw new Error(t('Bu işlem için admin yetkisi gereklidir.'))
  }

  currentSettings = mapSettingsFromDb(data)
  return currentSettings
}
