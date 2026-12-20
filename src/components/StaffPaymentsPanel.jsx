import {
  useEffect,
  useState
} from 'react'

import StaffPaymentModal
  from './StaffPaymentModal'

import { formatPeriodLabel } from '../services/staffService'

import RecentRecordsReportLink
  from './RecentRecordsReportLink'

import ListSearch from './ListSearch'

import { matchesSearchQuery } from '../utils/textHelpers'

import {
  cancelStaffPayment,
  getPeriodRows,
  getStaffPaymentsPage
} from '../services/financeService'

import {
  formatDate,
  formatPrice
} from '../utils/dateHelpers'


import {
  confirmDialog,
  notify
} from '../lib/feedback'
import { t } from '../i18n'
/*
 * Panelde Finans sayfasında seçili ayın personel ödemeleri
 * gösterilir. Diğer dönemler ve filtreler Raporlar > Personel
 * Ödemeleri raporundadır.
 */
function StaffPaymentsPanel({
  periodRange,
  periodLabel,
  onChanged = () => {},
  onOpenReport
}) {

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

  // Personel adı, görev veya ödeme türüyle arama
  const [search, setSearch] =
    useState('')

  useEffect(() => {
    let mounted = true

    const loadRecentPayments =
        async () => {
          setLoading(true)
          setError('')

          try {
            const result = await getPeriodRows(
              getStaffPaymentsPage,
              periodRange
            )

            if (!mounted) {
              return
            }

            setRows(result)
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
    periodRange
  ])

  const visibleRows = rows.filter(
    (payment) =>
      matchesSearchQuery(
        [
          payment.staffName,
          payment.roleTitle,
          payment.paymentType
        ],
        search
      )
  )

  // Seçili ayda iptal edilmemiş ödemelerin toplamı
  const periodTotal = rows.reduce(
    (total, payment) =>
      total + Number(payment.amount || 0),
    0
  )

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

      <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {loading
                ? t('{0} personel ödemeleri.', periodLabel)
                : t('{0} personel ödemeleri: {1} kayıt, toplam ₺{2}. Diğer dönemler için Personel Ödemeleri raporunu kullanın.', periodLabel, rows.length, formatPrice(periodTotal))}
            </p>

            <RecentRecordsReportLink
              reportId="staff-payments"
              onOpenReport={onOpenReport}
            />
          </div>

          <ListSearch
            label={t('Personel Ara')}
            value={search}
            onChange={setSearch}
            placeholder={t('Personel adı, görev veya ödeme türü')}
            resultText={
              search.trim()
                ? t('{0} sonuç · ₺{1}', visibleRows.length, formatPrice(
                    visibleRows.reduce(
                      (total, payment) =>
                        total + Number(payment.amount || 0),
                      0
                    )
                  ))
                : ''
            }
          />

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
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {rows.length > 0
                        ? t('Aramaya uyan personel ödemesi bulunamadı.')
                        : t('Bu dönemde personel ödemesi bulunmamaktadır.')}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(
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

    </section>
  )
}

export default StaffPaymentsPanel