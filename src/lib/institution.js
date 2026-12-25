import { t } from '../i18n'
import { getSettings } from '../services/settingsService'

/*
 * Kurum bilgileri: makbuz ve belgelerin başlığında kullanılır.
 * Ayarlar sayfasından gelir; kurum adı boşsa genel ad kullanılır.
 */
export function getInstitutionInfo() {
  const settings = getSettings()

  return {
    name: settings.institutionName || t('Eğitim Yönetimi'),
    phone: settings.phone,
    address: settings.address
  }
}
