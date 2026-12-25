import { useState } from 'react'

import {
  getSettings,
  isSettingsTableMissing,
  saveSettings
} from '../services/settingsService'
import { notify } from '../lib/feedback'
import { getLocale, t } from '../i18n'
import '../styles/settings.css'

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1)

const toForm = (settings) => ({
  institutionName: settings.institutionName,
  phone: settings.phone,
  address: settings.address,
  graceDays: String(settings.graceDays),
  upcomingDays: String(settings.upcomingDays),
  academicYearStartMonth: String(settings.academicYearStartMonth)
})

/*
 * Kurum ayarları (yalnız admin). Kurum bilgileri makbuzlarda,
 * tahsilat süreleri Ana Sayfa ve Tahsilatlar'da, eğitim yılı
 * başlangıcı işaretlenmemiş ders kontrolünde kullanılır.
 */
function Settings({ onSaved = () => {} }) {
  const [form, setForm] = useState(() => toForm(getSettings()))
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  const tableMissing = isSettingsTableMissing()

  const changeField = (event) => {
    const { name, value } = event.target
    setDirty(true)
    setForm((current) => ({ ...current, [name]: value }))
  }

  const monthName = (month) =>
    new Date(2026, month - 1, 1).toLocaleDateString(getLocale(), { month: 'long' })

  const submit = async (event) => {
    event.preventDefault()

    if (saving) {
      return
    }

    setSaving(true)

    try {
      const saved = await saveSettings(form)
      setForm(toForm(saved))
      setDirty(false)
      notify.success(t('Ayarlar kaydedildi.'))
      onSaved(saved)
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : t('Ayarlar kaydedilemedi.')
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="dashboard-shell settings-page">
      <section className="page-card">
        <div>
          <span className="page-badge">{t('Kurum Ayarları')}</span>
          <h1>{t('Ayarlar')}</h1>
          <p>
            {t('Kurum bilgilerini ve tahsilat kurallarını kurumunuza göre ayarlayın.')}
          </p>
        </div>
      </section>

      {tableMissing && (
        <div className="finance-empty-warning" role="alert">
          {t('Kurum ayarları için veritabanı güncellemesi (10_institution_settings.sql) henüz çalıştırılmamış. Şimdilik varsayılan değerler kullanılıyor.')}
        </div>
      )}

      <form className="settings-form" onSubmit={submit}>
        <section className="settings-section">
          <div className="settings-section-head">
            <h2>{t('Kurum Bilgileri')}</h2>
            <p>{t('Tahsilat makbuzu ve belgelerin başlığında görünür. Kurum adı boşsa "Eğitim Yönetimi" yazar.')}</p>
          </div>

          <div className="settings-grid">
            <label className="form-group settings-wide">
              <span>{t('Kurum Adı')}</span>
              <input
                name="institutionName"
                value={form.institutionName}
                onChange={changeField}
                maxLength={120}
                placeholder={t('Örn. Artı Akademi Müzik ve Sanat Kursu')}
              />
            </label>

            <label className="form-group">
              <span>{t('Telefon')}</span>
              <input
                name="phone"
                value={form.phone}
                onChange={changeField}
                placeholder={t('Örn. 0212 000 00 00')}
              />
            </label>

            <label className="form-group settings-wide">
              <span>{t('Adres')}</span>
              <textarea
                name="address"
                value={form.address}
                onChange={changeField}
                rows={2}
              />
            </label>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-head">
            <h2>{t('Tahsilat Kuralları')}</h2>
            <p>{t('Son ödeme tarihinden sonra kaç gün beklendikten sonra tahsilatın "kritik gecikmiş" sayılacağını ve kaç gün önceden "yaklaşan" olarak gösterileceğini belirler.')}</p>
          </div>

          <div className="settings-grid">
            <label className="form-group">
              <span>{t('Tolerans Süresi (gün)')}</span>
              <input
                type="number"
                name="graceDays"
                min="0"
                max="30"
                value={form.graceDays}
                onChange={changeField}
              />
              <small>{t('Bu süreyi geçen tahsilat Ana Sayfa\'da kritik uyarı olur.')}</small>
            </label>

            <label className="form-group">
              <span>{t('Yaklaşan Tahsilat (gün)')}</span>
              <input
                type="number"
                name="upcomingDays"
                min="1"
                max="60"
                value={form.upcomingDays}
                onChange={changeField}
              />
              <small>{t('Son ödeme tarihine bu kadar gün kala listelenir.')}</small>
            </label>
          </div>
        </section>

        <section className="settings-section">
          <div className="settings-section-head">
            <h2>{t('Eğitim Yılı')}</h2>
            <p>{t('İşaretlenmemiş ders kontrolü eğitim yılının başından itibaren yapılır.')}</p>
          </div>

          <div className="settings-grid">
            <label className="form-group">
              <span>{t('Başlangıç Ayı')}</span>
              <select
                name="academicYearStartMonth"
                value={form.academicYearStartMonth}
                onChange={changeField}
              >
                {MONTHS.map((month) => (
                  <option key={month} value={month}>
                    {monthName(month)}
                  </option>
                ))}
              </select>
              <small>{t('Eğitim yılı seçilen ayın 1\'inde başlar.')}</small>
            </label>
          </div>
        </section>

        <div className="settings-actions">
          <button
            type="submit"
            className="save-button"
            disabled={saving || !dirty || tableMissing}
          >
            {saving ? t('Kaydediliyor...') : t('Ayarları Kaydet')}
          </button>
        </div>
      </form>
    </div>
  )
}

export default Settings
