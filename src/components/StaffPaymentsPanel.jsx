import {
  useEffect,
  useState
} from 'react'

import StaffPaymentModal
  from './StaffPaymentModal'

import { formatPeriodLabel } from '../services/staffService'

import RecentRecordsReportLink
  from './RecentRecordsReportLink'

import {
  cancelStaffPayment,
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
import { t } from '../i18n'
/*
 * Panelde yalnız BUGÜN yapılan personel ödemeleri gösterilir;
 * bugün ödeme yoksa liste hiç görünmez. Tarih aralığı ve
 * filtrelerle tüm kayıtlar Raporlar > Personel Ödemeleri
 * raporundadır.
 */
const TODAY_RECORD_LIMIT = 50

function StaffPaymentsPanel({
  onChanged = () => {},
  onOpenReport
}) {
  const today = getTodayKey()

  // Personel listeden seçilerek ödeme girilir (StaffPaymentModal)
  const [showPaymentModal, setShowPaymentModal] =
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
                  : t('Personel ödemeleri alınamadı.')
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
          t('{0} için girilen {1} ödemesi iptal edilecek. Devam edilsin mi?', payment.staffName, payment.paymentType.toLocaleLowerCase('tr-TR'))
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

        notify.success(t('Personel ödemesi iptal edildi.'))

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
            : t('Personel ödemesi iptal edilemedi.')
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
            {t('Personel Giderleri')}
          </span>

          <h2>{t('Personel Ödemeleri')}</h2>

          <p>
            {t('Maaş, avans, prim, fazla mesai ve diğer personel ödemelerini kaydedin.')}
          </p>
        </div>

        <button
          type="button"
          className="finance-primary-button"
          onClick={() =>
            setShowPaymentModal(true)
          }
        >
          {t('+ Personel Ödemesi Ekle')}
        </button>
      </div>

      {showPaymentModal && (
        <StaffPaymentModal
          onClose={() =>
            setShowPaymentModal(false)
          }
          onSaved={() => {
            setReloadKey(
              (current) =>
                current + 1
            )

            onChanged()
          }}
        />
      )}

      {(error || rows.length > 0) && (
        <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {t('Bugün yapılan personel ödemeleri. Diğer tüm kayıtlar için Personel Ödemeleri raporunu kullanın.')}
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
                  <th>{t('Personel')}</th>
                  <th>{t('Görev')}</th>
                  <th>{t('Ödeme Türü')}</th>
                  <th>{t('Dönem')}</th>
                  <th>{t('Tutar')}</th>
                  <th>{t('Ödeme Tarihi')}</th>
                  <th>{t('Yöntem')}</th>
                  <th>{t('İşlem')}</th>
                </tr>
              </thead>

              <tbody>
                {loading ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {t('Personel ödemeleri yükleniyor...')}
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
                      {t('Personel ödeme kaydı bulunmamaktadır.')}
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
                          {t(payment.paymentType)}
                        </td>

                        <td>
                          {payment.paymentPeriod
                            ? formatPeriodLabel(payment.paymentPeriod)
                            : '-'}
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
                          {t(payment.paymentMethod)}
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
                              ? t('İptal Ediliyor...')
                              : t('İptal Et')}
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