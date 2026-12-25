import { t } from '../i18n'

/*
 * Kurum bilgileri: makbuz ve belgelerin başlığında kullanılır.
 * Ayarlar sayfası kurulana kadar varsayılanlar döner.
 */
export function getInstitutionInfo() {
  return {
    name: t('Eğitim Yönetimi'),
    phone: '',
    address: ''
  }
}
