import {
  useEffect,
  useMemo,
  useState
} from 'react'

import RequiredStar
  from './RequiredStar'

import RecentRecordsReportLink
  from './RecentRecordsReportLink'

import {
  cancelStaffPayment,
  createStaffPayment,
  getStaffPaymentsPage
} from '../services/financeService'

import {
  formatDate,
  formatPrice,
  getTodayKey
} from '../utils/dateHelpers'


import {
  confirmDialog,
  notify
} from '../lib/feedback'
const paymentTypes = [
  'Maaş',
  'Avans',
  'Prim',
  'Fazla Mesai',
  'Yol / Yemek',
  'Diğer'
]

const paymentMethods = [
  'Nakit',
  'Havale / EFT',
  'Kredi Kartı',
  'Banka Kartı'
]

/*
 * Panelde yalnız BUGÜN yapılan personel ödemeleri gösterilir;
 * bugün ödeme yoksa liste hiç görünmez. Tarih aralığı ve
 * filtrelerle tüm kayıtlar Raporlar > Personel Ödemeleri
 * raporundadır.
 */
const TODAY_RECORD_LIMIT = 50

function StaffPaymentsPanel({
  onChanged = () => {},
  unsavedChanges,
  onOpenReport
}) {
  const today = getTodayKey()

  const emptyForm = useMemo(
    () => ({
      staffName: '',
      roleTitle: '',
      paymentType: '',
      paymentPeriod: '',
      amount: '',
      paymentDate: today,
      paymentMethod: '',
      referenceNumber: '',
      note: ''
    }),
    [today]
  )

  const [showForm, setShowForm] =
    useState(false)

  const [form, setForm] =
    useState(emptyForm)

  const [formDirty, setFormDirty] =
    useState(false)

  const [isSaving, setIsSaving] =
    useState(false)

  const [
    cancellingId,
    setCancellingId
  ] = useState(null)

  const [rows, setRows] =
    useState([])

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [reloadKey, setReloadKey] =
    useState(0)

  useEffect(() => {
    let mounted = true

    const loadRecentPayments =
        async () => {
          setLoading(true)
          setError('')

          try {
            const result =
              await getStaffPaymentsPage({
                page: 1,
                pageSize:
                  TODAY_RECORD_LIMIT,
                startDate:
                  today,
                endDate:
                  today,
                sortOption:
                  'newest'
              })

            if (!mounted) {
              return
            }

            setRows(result.data)
          } catch (loadError) {
            console.error(
              'Personel ödemeleri alınamadı:',
              loadError
            )

            if (mounted) {
              setError(
                loadError instanceof Error
                  ? loadError.message
                  : 'Personel ödemeleri alınamadı.'
              )
            }
          } finally {
            if (mounted) {
              setLoading(false)
            }
          }
        }

    loadRecentPayments()

    return () => {
      mounted = false
    }
  }, [
    reloadKey,
    today
  ])

  const updateDirty = (dirty) => {
    setFormDirty(dirty)

    if (dirty) {
      unsavedChanges?.markDirty?.()
    } else {
      unsavedChanges?.markClean?.()
    }
  }

  const changeForm = (
    fieldName,
    value
  ) => {
    updateDirty(true)

    setForm((current) => ({
      ...current,
      [fieldName]: value
    }))
  }

  const performCloseForm = () => {
    setForm(emptyForm)
    setShowForm(false)
    updateDirty(false)
  }

  const closeForm = () => {
    if (
      formDirty &&
      unsavedChanges?.requestAction
    ) {
      unsavedChanges.requestAction(
        performCloseForm
      )
      return
    }

    performCloseForm()
  }

  const toggleForm = () => {
    if (showForm) {
      closeForm()
      return
    }

    setForm(emptyForm)
    updateDirty(false)
    setShowForm(true)
  }

  const savePayment = async (
    event
  ) => {
    event.preventDefault()

    if (isSaving) {
      return
    }

    const amount =
      Number(form.amount)

    if (!form.staffName.trim()) {
      notify(
        'Personel adı zorunludur.'
      )
      return
    }

    if (!form.roleTitle.trim()) {
      notify(
        'Personelin görevi zorunludur.'
      )
      return
    }

    if (!form.paymentType) {
      notify(
        'Ödeme türü seçiniz.'
      )
      return
    }

    if (
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      notify(
        'Ödeme tutarı 0’dan büyük olmalıdır.'
      )
      return
    }

    if (!form.paymentDate) {
      notify(
        'Ödeme tarihi seçiniz.'
      )
      return
    }

    if (!form.paymentMethod) {
      notify(
        'Ödeme yöntemi seçiniz.'
      )
      return
    }

    setIsSaving(true)

    try {
      await createStaffPayment({
        ...form,
        staffName:
          form.staffName.trim(),
        roleTitle:
          form.roleTitle.trim(),
        amount,
        paymentPeriod:
          form.paymentPeriod.trim(),
        referenceNumber:
          form.referenceNumber.trim(),
        note:
          form.note.trim()
      })

      notify.success('Personel ödemesi kaydedildi.')

      setReloadKey(
        (current) =>
          current + 1
      )

      onChanged()
      performCloseForm()
    } catch (saveError) {
      console.error(
        'Personel ödemesi kaydedilemedi:',
        saveError
      )

      notify(
        saveError instanceof Error
          ? saveError.message
          : 'Personel ödemesi kaydedilemedi.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  const cancelPayment =
    async (payment) => {
      if (
        String(cancellingId) ===
        String(payment.id)
      ) {
        return
      }

      const confirmed =
        await confirmDialog(
          `${payment.staffName} için girilen ${payment.paymentType.toLocaleLowerCase('tr-TR')} ödemesi iptal edilecek. Devam edilsin mi?`
        )

      if (!confirmed) {
        return
      }

      setCancellingId(
        payment.id
      )

      try {
        await cancelStaffPayment(
          payment.id
        )

        notify.success('Personel ödemesi iptal edildi.')

        setRows((current) =>
          current.filter(
            (item) =>
              String(item.id) !==
              String(payment.id)
          )
        )

        setReloadKey(
          (current) =>
            current + 1
        )

        onChanged()
      } catch (cancelError) {
        console.error(
          'Personel ödemesi iptal edilemedi:',
          cancelError
        )

        notify(
          cancelError instanceof Error
            ? cancelError.message
            : 'Personel ödemesi iptal edilemedi.'
        )
      } finally {
        setCancellingId(null)
      }
    }

  return (
    <section className="finance-table-card">
      <div className="finance-section-heading">
        <div>
          <span className="finance-section-kicker">
            Personel Giderleri
          </span>

          <h2>Personel Ödemeleri</h2>

          <p>
            Maaş, avans, prim, fazla mesai ve diğer personel
            ödemelerini kaydedin.
          </p>
        </div>

        <button
          type="button"
          className="finance-primary-button"
          onClick={toggleForm}
        >
          + Personel Ödemesi Ekle
        </button>
      </div>

      {showForm && (
        <form
          className="finance-entry-form"
          onSubmit={savePayment}
        >
          <div className="finance-entry-form-heading">
            <h3>Yeni Personel Ödemesi</h3>
            <p>
              Personele yapılan gerçekleşmiş ödemeyi kaydedin.
            </p>
          </div>

          <div className="form-grid">
            <div className="form-group">
              <label>
                Personel Adı <RequiredStar />
              </label>

              <input
                value={form.staffName}
                onChange={(event) =>
                  changeForm(
                    'staffName',
                    event.target.value
                  )
                }
                placeholder="Örn: Meltem Yılmaz"
              />
            </div>

            <div className="form-group">
              <label>
                Görevi <RequiredStar />
              </label>

              <input
                value={form.roleTitle}
                onChange={(event) =>
                  changeForm(
                    'roleTitle',
                    event.target.value
                  )
                }
                placeholder="Örn: Sekreter"
              />
            </div>

            <div className="form-group">
              <label>
                Ödeme Türü <RequiredStar />
              </label>

              <select
                value={form.paymentType}
                onChange={(event) =>
                  changeForm(
                    'paymentType',
                    event.target.value
                  )
                }
              >
                <option value="">
                  Ödeme türü seçiniz
                </option>

                {paymentTypes.map(
                  (type) => (
                    <option
                      key={type}
                      value={type}
                    >
                      {type}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="form-group">
              <label>Dönem</label>

              <input
                value={form.paymentPeriod}
                onChange={(event) =>
                  changeForm(
                    'paymentPeriod',
                    event.target.value
                  )
                }
                placeholder="Örn: Ağustos 2026"
              />
            </div>

            <div className="form-group">
              <label>
                Tutar <RequiredStar />
              </label>

              <input
                type="number"
                value={form.amount}
                onChange={(event) =>
                  changeForm(
                    'amount',
                    event.target.value
                  )
                }
                min="0.01"
                step="0.01"
                placeholder="Örn: 25000"
              />
            </div>

            <div className="form-group">
              <label>
                Ödeme Tarihi <RequiredStar />
              </label>

              <input
                type="date"
                value={form.paymentDate}
                onChange={(event) =>
                  changeForm(
                    'paymentDate',
                    event.target.value
                  )
                }
              />
            </div>

            <div className="form-group">
              <label>
                Ödeme Yöntemi <RequiredStar />
              </label>

              <select
                value={form.paymentMethod}
                onChange={(event) =>
                  changeForm(
                    'paymentMethod',
                    event.target.value
                  )
                }
              >
                <option value="">
                  Seçiniz
                </option>

                {paymentMethods.map(
                  (method) => (
                    <option
                      key={method}
                      value={method}
                    >
                      {method}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="form-group">
              <label>
                Dekont / İşlem Numarası
              </label>

              <input
                value={form.referenceNumber}
                onChange={(event) =>
                  changeForm(
                    'referenceNumber',
                    event.target.value
                  )
                }
                placeholder="İsteğe bağlı"
              />
            </div>

            <div className="form-group full-width">
              <label>Not</label>

              <textarea
                value={form.note}
                onChange={(event) =>
                  changeForm(
                    'note',
                    event.target.value
                  )
                }
                placeholder="Ödemeyle ilgili açıklama"
              />
            </div>
          </div>

          <div className="form-actions finance-form-actions">
            <button
              type="button"
              className="cancel-button"
              onClick={closeForm}
            >
              İptal
            </button>

            <button
              type="submit"
              className="save-button"
              disabled={isSaving}
            >
              {isSaving
                ? 'Kaydediliyor...'
                : 'Ödemeyi Kaydet'}
            </button>
          </div>
        </form>
      )}

      {(error || rows.length > 0) && (
        <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              Bugün yapılan personel ödemeleri. Diğer tüm kayıtlar için
              Personel Ödemeleri raporunu kullanın.
            </p>

            <RecentRecordsReportLink
              reportId="staff-payments"
              onOpenReport={onOpenReport}
            />
          </div>

          <div className="payment-table-wrapper">
            <table className="lesson-table finance-data-table">
              <thead>
                <tr>
                  <th>Personel</th>
                  <th>Görev</th>
                  <th>Ödeme Türü</th>
                  <th>Dönem</th>
                  <th>Tutar</th>
                  <th>Ödeme Tarihi</th>
                  <th>Yöntem</th>
                  <th>İşlem</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      Personel ödemeleri yükleniyor...
                    </td>
                  </tr>
                ) : error ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {error}
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      Personel ödeme kaydı bulunmamaktadır.
                    </td>
                  </tr>
                ) : (
                  rows.map(
                    (payment) => (
                      <tr key={payment.id}>
                        <td>
                          <strong>
                            {payment.staffName}
                          </strong>
                        </td>

                        <td>
                          {payment.roleTitle}
                        </td>

                        <td>
                          {payment.paymentType}
                        </td>

                        <td>
                          {payment.paymentPeriod || '-'}
                        </td>

                        <td>
                          <strong>
                            ₺{formatPrice(
                              payment.amount
                            )}
                          </strong>
                        </td>

                        <td>
                          {formatDate(
                            payment.paymentDate
                          )}
                        </td>

                        <td>
                          {payment.paymentMethod}
                        </td>

                        <td>
                          <button
                            type="button"
                            className="delete-button"
                            onClick={() =>
                              cancelPayment(
                                payment
                              )
                            }
                            disabled={
                              String(cancellingId) ===
                              String(payment.id)
                            }
                          >
                            {String(cancellingId) ===
                            String(payment.id)
                              ? 'İptal Ediliyor...'
                              : 'İptal Et'}
                          </button>
                        </td>
                      </tr>
                    )
                  )
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

    </section>
  )
}

export default StaffPaymentsPanel