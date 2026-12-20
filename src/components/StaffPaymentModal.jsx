import { useEffect, useMemo, useState } from 'react'

import FormModal from './FormModal'
import RequiredStar from './RequiredStar'
import { createStaffPayment } from '../services/financeService'
import {
  formatPeriodLabel,
  getSalaryPeriod,
  getSalaryTotalsForPeriod,
  getStaffMembers
} from '../services/staffService'
import { formatPrice, getTodayKey } from '../utils/dateHelpers'
import { confirmDialog, notify } from '../lib/feedback'
import { t, tc } from '../i18n'

const STAFF_PAYMENT_TYPES = [
  'Maaş',
  'Avans',
  'Prim',
  'Fazla Mesai',
  'Yol / Yemek',
  'Diğer'
]

const PAYMENT_METHODS = [
  'Nakit',
  'Havale / EFT',
  'Kredi Kartı',
  'Banka Kartı'
]

/*
 * Personel ödemesi penceresi. Personel listeden seçilir; ad ve görev
 * karttan gelir. "Maaş" seçilince dönem bu ay, tutar da bu ay kalan
 * maaş olarak doldurulur (elle değiştirilebilir).
 *
 * Personeller sayfasındaki "Maaş Öde" ve Finans > Personel Ödemeleri
 * aynı pencereyi kullanır.
 */
function StaffPaymentModal({
  initialMemberId = '',
  initialPaymentType = '',
  onClose,
  onSaved = () => {}
}) {
  const today = getTodayKey()
  const currentPeriod = useMemo(
    () => getSalaryPeriod(today),
    [today]
  )

  const [members, setMembers] = useState([])
  const [salaryTotals, setSalaryTotals] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [form, setForm] = useState({
    staffMemberId: initialMemberId,
    paymentType: initialPaymentType,
    paymentPeriod:
      initialPaymentType === 'Maaş'
        ? currentPeriod.label
        : '',
    amount: '',
    paymentDate: today,
    paymentMethod: '',
    referenceNumber: '',
    note: ''
  })

  // Tutar elle yazıldıysa otomatik doldurma bir daha üzerine yazmaz
  const [amountTouched, setAmountTouched] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let mounted = true

    Promise.all([
      getStaffMembers(),
      getSalaryTotalsForPeriod(currentPeriod)
    ])
      .then(([memberList, totals]) => {
        if (!mounted) return
        setMembers(memberList.filter((member) => member.isActive))
        setSalaryTotals(totals)
      })
      .catch((error) => {
        if (!mounted) return
        setLoadError(
          error instanceof Error
            ? error.message
            : t('Personel listesi alınamadı.')
        )
      })
      .finally(() => {
        if (mounted) setLoading(false)
      })

    return () => {
      mounted = false
    }
  }, [currentPeriod])

  const selectedMember = members.find(
    (member) => String(member.id) === String(form.staffMemberId)
  )

  const salaryInfo = useMemo(() => {
    if (
      !selectedMember ||
      form.paymentType !== 'Maaş' ||
      !selectedMember.monthlySalary
    ) {
      return null
    }

    const paid = salaryTotals[String(selectedMember.id)] || 0

    return {
      salary: selectedMember.monthlySalary,
      paid,
      remaining: Math.max(selectedMember.monthlySalary - paid, 0)
    }
  }, [selectedMember, form.paymentType, salaryTotals])

  // Maaş seçiliyken tutarı bu ay kalan maaşla doldur
  useEffect(() => {
    if (amountTouched || !salaryInfo) return

    setForm((current) => ({
      ...current,
      amount:
        salaryInfo.remaining > 0
          ? String(salaryInfo.remaining)
          : ''
    }))
  }, [salaryInfo, amountTouched])

  const changeField = (field, value) => {
    setDirty(true)

    setForm((current) => {
      const next = { ...current, [field]: value }

      if (field === 'paymentType') {
        if (value === 'Maaş' && !current.paymentPeriod) {
          next.paymentPeriod = currentPeriod.label
        }

        if (value !== 'Maaş' && !amountTouched) {
          next.amount = ''
        }
      }

      return next
    })
  }

  const requestClose = async () => {
    if (isSaving) return

    if (dirty) {
      const confirmed = await confirmDialog(
        t('Girdiğiniz bilgiler kaydedilmedi. Pencere kapatılsın mı?')
      )

      if (!confirmed) return
    }

    onClose()
  }

  const savePayment = async (event) => {
    event.preventDefault()

    if (isSaving) return

    if (!selectedMember) {
      notify(t('Personel seçiniz.'))
      return
    }

    if (!form.paymentType) {
      notify(t('Ödeme türü seçiniz.'))
      return
    }

    const amount = Number(form.amount)

    if (!Number.isFinite(amount) || amount <= 0) {
      notify(t('Ödeme tutarı 0’dan büyük olmalıdır.'))
      return
    }

    if (!form.paymentDate) {
      notify(t('Ödeme tarihi seçiniz.'))
      return
    }

    if (!form.paymentMethod) {
      notify(t('Ödeme yöntemi seçiniz.'))
      return
    }

    if (
      salaryInfo &&
      form.paymentPeriod.trim() === currentPeriod.label &&
      amount > salaryInfo.remaining
    ) {
      const confirmed = await confirmDialog(
        t('Bu tutar {0} adlı personelin bu ay kalan maaşından (₺{1}) fazla. Yine de kaydedilsin mi?', selectedMember.fullName, formatPrice(salaryInfo.remaining))
      )

      if (!confirmed) return
    }

    setIsSaving(true)

    try {
      const saved = await createStaffPayment({
        staffMemberId: selectedMember.id,
        staffName: selectedMember.fullName,
        roleTitle: selectedMember.roleTitle,
        paymentType: form.paymentType,
        paymentPeriod: form.paymentPeriod.trim(),
        amount,
        paymentDate: form.paymentDate,
        paymentMethod: form.paymentMethod,
        referenceNumber: form.referenceNumber.trim(),
        note: form.note.trim()
      })

      notify.success(t('Personel ödemesi kaydedildi.'))
      onSaved(saved)
      onClose()
    } catch (error) {
      console.error('Personel ödemesi kaydedilemedi:', error)

      notify(
        error instanceof Error
          ? error.message
          : t('Personel ödemesi kaydedilemedi.')
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <FormModal
      eyebrow={t('Personel Giderleri')}
      title={t('Personel Ödemesi')}
      description={t('Personele yapılan gerçekleşmiş ödemeyi kaydedin.')}
      onClose={requestClose}
      closeDisabled={isSaving}
    >
      {loadError ? (
        <p className="staff-modal-message error">{loadError}</p>
      ) : (
        <form
          className="staff-payment-form"
          onSubmit={savePayment}
        >
          <div className="form-grid">
            <div className="form-group full-width">
              <label>
                {t('Personel')}{' '}<RequiredStar />
              </label>

              <select
                value={form.staffMemberId}
                onChange={(event) =>
                  changeField('staffMemberId', event.target.value)
                }
                disabled={loading}
              >
                <option value="">
                  {loading
                    ? t('Personeller yükleniyor...')
                    : t('Personel seçiniz')}
                </option>

                {members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName} — {member.roleTitle}
                  </option>
                ))}
              </select>

              {!loading && members.length === 0 && (
                <small className="staff-field-hint">
                  {t('Kayıtlı aktif personel yok. Önce Personeller sayfasından personel ekleyin.')}
                </small>
              )}
            </div>

            <div className="form-group">
              <label>
                {t('Ödeme Türü')}{' '}<RequiredStar />
              </label>

              <select
                value={form.paymentType}
                onChange={(event) =>
                  changeField('paymentType', event.target.value)
                }
              >
                <option value="">{t('Ödeme türü seçiniz')}</option>
                {STAFF_PAYMENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(type)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>{t('Dönem')}</label>
              <input
                value={form.paymentPeriod}
                onChange={(event) =>
                  changeField('paymentPeriod', event.target.value)
                }
                placeholder={t('Örn: Ağustos 2026')}
              />
            </div>

            {salaryInfo && (
              <div className="staff-salary-info full-width">
                <span>
                  {t('Aylık maaş')}
                  <strong>₺{formatPrice(salaryInfo.salary)}</strong>
                </span>
                <span>
                  {t('{0} ödenen', formatPeriodLabel(currentPeriod.label))}
                  <strong>₺{formatPrice(salaryInfo.paid)}</strong>
                </span>
                <span>
                  {t('Kalan')}
                  <strong>₺{formatPrice(salaryInfo.remaining)}</strong>
                </span>
              </div>
            )}

            <div className="form-group">
              <label>
                {t('Tutar')}{' '}<RequiredStar />
              </label>
              <input
                type="number"
                value={form.amount}
                onChange={(event) => {
                  setAmountTouched(true)
                  changeField('amount', event.target.value)
                }}
                min="0.01"
                step="0.01"
                placeholder={t('Örn: 25000')}
              />
            </div>

            <div className="form-group">
              <label>
                {t('Ödeme Tarihi')}{' '}<RequiredStar />
              </label>
              <input
                type="date"
                value={form.paymentDate}
                onChange={(event) =>
                  changeField('paymentDate', event.target.value)
                }
              />
            </div>

            <div className="form-group">
              <label>
                {t('Ödeme Yöntemi')}{' '}<RequiredStar />
              </label>
              <select
                value={form.paymentMethod}
                onChange={(event) =>
                  changeField('paymentMethod', event.target.value)
                }
              >
                <option value="">{t('Seçiniz')}</option>
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {t(method)}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label>{t('Dekont / İşlem Numarası')}</label>
              <input
                value={form.referenceNumber}
                onChange={(event) =>
                  changeField('referenceNumber', event.target.value)
                }
                placeholder={t('İsteğe bağlı')}
              />
            </div>

            <div className="form-group full-width">
              <label>{t('Not')}</label>
              <textarea
                value={form.note}
                onChange={(event) =>
                  changeField('note', event.target.value)
                }
                placeholder={t('İsteğe bağlı')}
                rows={2}
              />
            </div>
          </div>

          <div className="form-actions staff-form-actions">
            <button
              type="button"
              className="cancel-button"
              onClick={requestClose}
              disabled={isSaving}
            >
              {tc('düğme', 'İptal')}
            </button>

            <button
              type="submit"
              className="save-button"
              disabled={isSaving || loading}
            >
              {isSaving ? t('Kaydediliyor...') : t('Ödemeyi Kaydet')}
            </button>
          </div>
        </form>
      )}
    </FormModal>
  )
}

export default StaffPaymentModal
