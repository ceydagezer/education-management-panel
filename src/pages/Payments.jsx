import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import RecentRecordsReportLink from '../components/RecentRecordsReportLink'
import RequiredStar from '../components/RequiredStar'
import { queryClient } from '../lib/queryClient'

import {
  createPayment,
  deletePayment as deletePaymentFromDb,
  getPaymentMovementsPage,
  getOpenStudentSettlements,
  getPaymentsByStudentPackage,
  resolveStudentSettlement,
  updatePayment,
  updateStudentPackageNextPaymentDate
} from '../services/paymentService'

import {
  invalidateFinancePeriodTotalsCache
} from '../services/financeService'

import {
  matchesSearchQuery,
  normalizeSearchText
} from '../utils/textHelpers'

import {
  formatDate,
  formatPeriod,
  formatPrice,
  getDateKey,
  getTodayKey
} from '../utils/dateHelpers'

import {
  findCurrentDueRecord,
  getCollectedAmountForPeriod,
  getDueStatus,
  getPaymentAmount,
  getPaymentDate,
  getPaymentPeriod,
  getPaymentStudentPackageId
} from '../utils/paymentSchedule'


import {
  confirmDialog,
  notify,
  promptDialog
} from '../lib/feedback'
import FormModal from '../components/FormModal'
import ListSearch from '../components/ListSearch'
import { downloadPaymentReceipt } from '../lib/paymentReceipt'
import { t, getLocale, tc } from '../i18n'
const PAYMENT_QUERY_STALE_TIME = 30_000

// Finans'taki aylık toplamlar bir sonraki açılışta yeniden okunur
function refreshFinanceAfterPaymentChange() {
  invalidateFinancePeriodTotalsCache()
}

const getPaymentPackageQueryKey = (
  studentPackageId
) => [
  'payment-package-context',
  String(studentPackageId || '')
]

function getCachedPackagePayments(
  studentPackageId
) {
  const cleanId = String(
    studentPackageId || ''
  )

  if (!cleanId) {
    return null
  }

  const cached =
    queryClient.getQueryData(
      getPaymentPackageQueryKey(cleanId)
    )

  return Array.isArray(cached)
    ? cached
    : null
}

function setCachedPackagePayments(
  studentPackageId,
  payments
) {
  const cleanId = String(
    studentPackageId || ''
  )

  if (!cleanId) {
    return
  }

  queryClient.setQueryData(
    getPaymentPackageQueryKey(cleanId),
    Array.isArray(payments)
      ? payments
      : []
  )
}

/*
 * Tahsilat sayfasında BU AY alınan tahsilatlar gösterilir.
 * Önceki aylar ve filtreli listeler
 * Raporlar > Tahsilat Hareketleri raporundadır.
 */
const MONTH_MOVEMENT_PAGE_SIZE = 50
const MONTH_MOVEMENT_MAX_PAGES = 20

// Servis en fazla 50'lik sayfa döndürür; ayın tamamı sayfa sayfa toplanır
const getMonthMovements = async (
  startDate,
  endDate
) => {
  const rows = []

  for (
    let page = 1;
    page <= MONTH_MOVEMENT_MAX_PAGES;
    page++
  ) {
    const result =
      await getPaymentMovementsPage({
        page,
        pageSize:
          MONTH_MOVEMENT_PAGE_SIZE,
        filters: {
          startDate,
          endDate
        },
        sortOption: 'newest'
      })

    rows.push(...result.data)

    if (rows.length >= result.total || result.data.length === 0) {
      break
    }
  }

  return { data: rows }
}

// "2026-12-20" -> ["2026-12-01", "2026-12-31"]
const getMonthRange = (dateKey) => {
  const [year, month] = dateKey
    .split('-')
    .map(Number)

  const lastDay = new Date(
    year,
    month,
    0
  ).getDate()

  const monthPrefix = dateKey.slice(0, 8)

  return [
    `${monthPrefix}01`,
    `${monthPrefix}${String(lastDay).padStart(2, '0')}`
  ]
}

const PAYMENT_MOVEMENTS_QUERY_KEY = [
  'payment-movements',
  'recent'
]

const roundMoney = (value) => {
  const numericValue = Number(value)

  if (!Number.isFinite(numericValue)) {
    return 0
  }

  return Math.round(
    (numericValue + Number.EPSILON) * 100
  ) / 100
}

const moneyToCents = (value) =>
  Math.round(roundMoney(value) * 100)

function Payments({
  paymentRequest = null,
  students = [],
  setStudents = () => {},
  unsavedChanges,
  onOpenReport
}) {
  const today = getTodayKey()
  const [monthStart, monthEnd] =
    getMonthRange(today)

  /*
   * Ayrılan öğrencilerin kapanmamış alacak / iade kayıtları.
   */
  const settlementsQuery = useQuery({
    queryKey: ['student-settlements'],
    queryFn: getOpenStudentSettlements,
    staleTime: PAYMENT_QUERY_STALE_TIME,
    refetchOnWindowFocus: false
  })

  const openSettlements =
    settlementsQuery.data ?? []

  const [settlementPayment, setSettlementPayment] =
    useState(null)

  const [resolvingSettlementId, setResolvingSettlementId] =
    useState(null)

  const refreshSettlements = () =>
    queryClient.invalidateQueries({
      queryKey: ['student-settlements']
    })

  const openSettlementPayment = (settlement) => {
    setSettlementPayment({
      settlement,
      amount: String(settlement.balance),
      paymentDate: today,
      paymentMethod: '',
      referenceNumber: '',
      note: 'Ayrılan öğrenci kalan alacak tahsilatı',
      saving: false
    })
  }

  const updateSettlementPaymentField = (event) => {
    const { name, value } = event.target

    setSettlementPayment((current) => ({
      ...current,
      [name]: value
    }))
  }

  const saveSettlementPayment = async () => {
    if (!settlementPayment || settlementPayment.saving) {
      return
    }

    const { settlement } = settlementPayment
    const amount = roundMoney(settlementPayment.amount)

    if (amount <= 0) {
      notify(t('Tahsilat tutarı 0’dan büyük olmalıdır.'))
      return
    }

    if (moneyToCents(amount) > moneyToCents(settlement.balance)) {
      notify(
        t('En fazla ₺{0} tahsil edilebilir.', formatPrice(settlement.balance))
      )
      return
    }

    if (!settlementPayment.paymentDate) {
      notify(t('Tahsilat tarihi seçiniz.'))
      return
    }

    if (!settlementPayment.paymentMethod) {
      notify(t('Ödeme yöntemi seçiniz.'))
      return
    }

    setSettlementPayment((current) => ({
      ...current,
      saving: true
    }))

    try {
      await createPayment({
        studentId: settlement.studentId,
        studentPackageId: settlement.studentPackageId,
        packageId: settlement.packageId,
        teacherId: settlement.teacherId,
        amount,
        paymentPeriod:
          settlementPayment.paymentDate.slice(0, 7),
        dueDate: null,
        paymentDate: settlementPayment.paymentDate,
        paymentMethod: settlementPayment.paymentMethod,
        referenceNumber: settlementPayment.referenceNumber,
        note: settlementPayment.note
      })

      notify.success(t('Tahsilat kaydedildi.'))

      setSettlementPayment(null)
      refreshSettlements()
      queryClient.invalidateQueries({
        queryKey: ['payment-movements']
      })
      refreshFinanceAfterPaymentChange()
    } catch (error) {
      console.error(
        'Ayrılan öğrenci tahsilat hatası:',
        error
      )

      setSettlementPayment((current) =>
        current
          ? {
              ...current,
              saving: false
            }
          : current
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Tahsilat kaydedilemedi.')
      )
    }
  }

  const handleResolveSettlement = async (
    settlement,
    resolution
  ) => {
    if (resolvingSettlementId) {
      return
    }

    const message =
      resolution === 'Vazgeçildi'
        ? t('{0} adlı öğrencinin ₺{1} tutarındaki alacağından vazgeçilecek. Bu tutar artık alacak olarak görünmeyecek. Devam edilsin mi?', settlement.studentName, formatPrice(
            settlement.balance
          ))
        : t('{0} adlı öğrenciye ₺{1} iade yapıldığı kaydedilecek. Devam edilsin mi?', settlement.studentName, formatPrice(
            -settlement.balance
          ))

    if (!await confirmDialog(message)) {
      return
    }

    setResolvingSettlementId(
      settlement.studentPackageId
    )

    try {
      await resolveStudentSettlement(
        settlement.studentPackageId,
        resolution
      )

      notify.success(t('Hesap kaydı kapatıldı.'))

      refreshSettlements()
    } catch (error) {
      console.error(
        'Hesap kaydı kapatma hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Hesap kaydı kapatılamadı.')
      )
    } finally {
      setResolvingSettlementId(null)
    }
  }

  const activeStudents =
    useMemo(
      () =>
        students.filter(
          (student) => {
            const normalizedStatus =
              String(
                student?.status || ''
              )
                .trim()
                .toLocaleLowerCase(
                  'tr-TR'
                )

            return (
              student?.isActive !==
                false &&
              student?.isArchived !==
                true &&
              student?.isAnonymized !==
                true &&
              normalizedStatus !==
                'pasif' &&
              normalizedStatus !==
                'arşiv'
            )
          }
        ),
      [students]
    )

  const emptyPaymentForm =
    useMemo(
      () => ({
        studentId: '',
        studentPackageId: '',
        amount: '',
        paymentDate: today,
        paymentMethod: '',
        referenceNumber: '',
        note: ''
      }),
      [today]
    )

  // Ana Sayfa'dan "Tahsilat Al" ile gelindiyse öğrenci ve paket seçili
  const [paymentForm, setPaymentForm] =
    useState(() =>
      paymentRequest
        ? {
            ...emptyPaymentForm,
            studentId: paymentRequest.studentId,
            studentPackageId: paymentRequest.studentPackageId,
            amount: paymentRequest.amount || ''
          }
        : emptyPaymentForm
    )

  /*
   * Öğrenci seçimi: uzun açılır liste yerine ad veya TC ile arama.
   * null iken kutuda seçili öğrencinin adı görünür.
   */
  const [studentQuery, setStudentQuery] =
    useState(null)
  const [showStudentResults, setShowStudentResults] =
    useState(false)
  const studentSearchRef = useRef(null)

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (
        studentSearchRef.current &&
        !studentSearchRef.current.contains(event.target)
      ) {
        setShowStudentResults(false)
        setStudentQuery(null)
      }
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setShowStudentResults(false)
        setStudentQuery(null)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [])

  const [payments, setPayments] =
    useState([])

  const [
    paymentContextLoading,
    setPaymentContextLoading
  ] = useState(false)

  const [
    paymentContextError,
    setPaymentContextError
  ] = useState('')

  const [
    paymentContextReloadKey,
    setPaymentContextReloadKey
  ] = useState(0)

  const [
    paymentContextReadyPackageId,
    setPaymentContextReadyPackageId
  ] = useState('')

  const [movementPayments, setMovementPayments] =
    useState([])
  const [movementLoading, setMovementLoading] =
    useState(true)
  const [movementError, setMovementError] =
    useState('')
  const [movementReloadKey, setMovementReloadKey] =
    useState(0)

  // Bu ayın tahsilatlarında öğrenci (veya paket) adıyla arama
  const [movementSearch, setMovementSearch] =
    useState('')

  const visibleMovementPayments = movementPayments.filter(
    (payment) =>
      matchesSearchQuery(
        [payment.studentName, payment.packageName],
        movementSearch
      )
  )

  const [editingPaymentId, setEditingPaymentId] =
    useState(null)
  const [editForm, setEditForm] = useState(null)

  const [
    expandedPaymentId,
    setExpandedPaymentId
  ] = useState(null)

  // Yeni tahsilat formu açılır pencerede gösterilir
  const [isPaymentModalOpen, setIsPaymentModalOpen] =
    useState(() => Boolean(paymentRequest))

  const [isSavingPayment, setIsSavingPayment] =
    useState(false)

  const [updatingPaymentId, setUpdatingPaymentId] =
    useState(null)

  const [deletingPaymentId, setDeletingPaymentId] =
    useState(null)

  const [receiptPaymentId, setReceiptPaymentId] =
    useState(null)

  // Tahsilat makbuzu (PDF) indirilir
  const printReceipt = async (payment) => {
    if (receiptPaymentId) {
      return
    }

    setReceiptPaymentId(payment.id)

    try {
      await downloadPaymentReceipt({
        id: payment.id,
        studentName: payment.studentName,
        packageName: payment.packageName,
        periodText: formatPeriod(getPaymentPeriod(payment)),
        paymentDate: getPaymentDate(payment),
        paymentMethod: payment.paymentMethod,
        referenceNumber: payment.referenceNumber,
        note: payment.note,
        amount: getPaymentAmount(payment),
        packagePrice: payment.packagePrice,
        remainingAmount: payment.remainingAmount
      })
    } catch (error) {
      console.error('Makbuz oluşturulamadı:', error)
      notify(t('Makbuz oluşturulamadı.'))
    } finally {
      setReceiptPaymentId(null)
    }
  }

  /*
   * Aynı sayfada iki farklı taslak bulunabilir:
   * 1) Yeni tahsilat formu
   * 2) Tablo içindeki tahsilat düzenleme formu
   */
  const [
    paymentFormHasUnsavedChanges,
    setPaymentFormHasUnsavedChanges
  ] = useState(false)

  const [
    editFormHasUnsavedChanges,
    setEditFormHasUnsavedChanges
  ] = useState(false)

  const syncUnsavedChanges = (
    nextPaymentFormDirty,
    nextEditFormDirty
  ) => {
    if (
      nextPaymentFormDirty ||
      nextEditFormDirty
    ) {
      unsavedChanges?.markDirty?.()
      return
    }

    unsavedChanges?.markClean?.()
  }

  const updatePaymentFormDirty = (isDirty) => {
    setPaymentFormHasUnsavedChanges(isDirty)
    syncUnsavedChanges(
      isDirty,
      editFormHasUnsavedChanges
    )
  }

  const updateEditFormDirty = (isDirty) => {
    setEditFormHasUnsavedChanges(isDirty)
    syncUnsavedChanges(
      paymentFormHasUnsavedChanges,
      isDirty
    )
  }

  /*
   * Sadece tablo içi düzenleme kapatılırken kullanılır.
   * Üstteki yeni tahsilat taslağı varsa uyarı durumu korunur.
   */
  const runProtectedEditAction = (action) => {
    if (!editFormHasUnsavedChanges) {
      action()
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(() => {
        setEditFormHasUnsavedChanges(false)

        if (paymentFormHasUnsavedChanges) {
          unsavedChanges?.markDirty?.()
        } else {
          unsavedChanges?.markClean?.()
        }

        action()
      })
      return
    }

    action()
  }

  useEffect(() => {
    if (
      !paymentForm.studentId
    ) {
      return
    }

    const selectedStudentIsActive =
      activeStudents.some(
        (student) =>
          String(student.id) ===
          String(
            paymentForm.studentId
          )
      )

    if (
      !selectedStudentIsActive
    ) {
      setPaymentForm(
        emptyPaymentForm
      )
      setPayments([])
      setPaymentContextError('')
    }
  }, [
    activeStudents,
    emptyPaymentForm,
    paymentForm.studentId
  ])

  useEffect(() => {
    let isMounted = true

    const queryKey = [
      ...PAYMENT_MOVEMENTS_QUERY_KEY,
      monthStart
    ]

    const cachedResult =
      queryClient.getQueryData(queryKey)
    const hasCachedResult = Boolean(
      cachedResult &&
      Array.isArray(cachedResult.data)
    )

    if (hasCachedResult) {
      setMovementPayments(
        cachedResult.data
      )
      setMovementLoading(false)
    } else {
      setMovementLoading(true)
    }

    setMovementError('')

    const loadRecentMovements =
      async () => {
        try {
          const result =
            await queryClient.fetchQuery({
              queryKey,
              queryFn: () =>
                getMonthMovements(
                  monthStart,
                  monthEnd
                ),
              staleTime:
                PAYMENT_QUERY_STALE_TIME
            })

          if (!isMounted) {
            return
          }

          setMovementPayments(
            result.data
          )
        } catch (error) {
          console.error(
            'Tahsilat hareketleri alınamadı:',
            error
          )

          if (
            isMounted &&
            !hasCachedResult
          ) {
            const isOffline =
              typeof navigator !==
                'undefined' &&
              !navigator.onLine

            const errorMessage =
              String(
                error?.message || ''
              ).toLocaleLowerCase(
                'tr-TR'
              )

            const isNetworkError =
              errorMessage.includes(
                'failed to fetch'
              ) ||
              errorMessage.includes(
                'network'
              ) ||
              errorMessage.includes(
                'fetch'
              )

            setMovementError(
              isOffline
                ? t('İnternet bağlantısı bulunamadı. Tahsilat hareketleri yüklenemedi.')
                : isNetworkError
                  ? t('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyiniz.')
                  : t('Tahsilat hareketleri şu anda yüklenemedi.')
            )
          }
        } finally {
          if (isMounted) {
            setMovementLoading(false)
          }
        }
      }

    loadRecentMovements()

    return () => {
      isMounted = false
    }
  }, [
    movementReloadKey,
    monthStart,
    monthEnd
  ])

  const normalizeStudentPackages = (student) => {
    if (
      Array.isArray(student?.enrolledPackages) &&
      student.enrolledPackages.length > 0
    ) {
      return student.enrolledPackages.map(
        (packageItem, index) => {
          const packageId =
            packageItem.packageId ??
            packageItem.id ??
            `package-${index}`

          const studentPackageId =
            packageItem.studentPackageId ??
            packageItem.enrollmentId ??
            packageItem.assignmentId ??
            `${student.id}-${packageId}-${index}`

          const firstPaymentDate = getDateKey(
            packageItem.firstPaymentDate ??
              packageItem.nextPaymentDate ??
              packageItem.dueDate ??
              ''
          )

          const paymentDay = Number(
            packageItem.paymentDay ||
              (firstPaymentDate
                ? firstPaymentDate.slice(8, 10)
                : 1)
          )

          const teacherName =
            packageItem.teacherName ??
            (typeof packageItem.teacher === 'string'
              ? packageItem.teacher
              : packageItem.teacher?.fullName ??
                packageItem.teacher?.name ??
                '')

          return {
            ...packageItem,
            studentPackageId: String(studentPackageId),
            packageId: String(packageId),
            packageName:
              packageItem.packageName ??
              packageItem.name ??
              'Tanımsız Paket',
            instrument:
              packageItem.instrument ??
              packageItem.branch ??
              '',
            teacherId:
              packageItem.teacherId ??
              packageItem.defaultTeacherId ??
              packageItem.teacher?.id ??
              '',
            teacher: teacherName,
            teacherName,
            lessonDuration:
              packageItem.lessonDuration ??
              packageItem.duration ??
              '',
            lessonCount:
              packageItem.lessonCount ?? 0,
            agreedPrice: Number(
              packageItem.agreedPrice ??
                packageItem.monthlyFee ??
                packageItem.totalPrice ??
                packageItem.packagePrice ??
                0
            ),
            monthlyFee: Number(
              packageItem.monthlyFee ??
                packageItem.agreedPrice ??
                packageItem.totalPrice ??
                packageItem.packagePrice ??
                0
            ),
            paymentDay,
            firstPaymentDate,
            nextPaymentDate: getDateKey(
              packageItem.nextPaymentDate ??
                firstPaymentDate
            )
          }
        }
      )
    }

    if (student?.packageId) {
      const firstPaymentDate = getDateKey(
        student.firstPaymentDate ??
          student.nextPaymentDate ??
          ''
      )

      const teacherName =
        student.teacherName ??
        (typeof student.teacher === 'string'
          ? student.teacher
          : '')

      return [
        {
          studentPackageId: String(
            student.studentPackageId ??
              `${student.id}-${student.packageId}`
          ),
          packageId: String(student.packageId),
          packageName:
            student.packageName || 'Tanımsız Paket',
          instrument: student.instrument || '',
          teacherId:
            student.teacherId ??
            student.defaultTeacherId ??
            '',
          teacher: teacherName,
          teacherName,
          lessonDuration:
            student.lessonDuration || '',
          lessonCount: student.lessonCount || 0,
          agreedPrice: Number(
            student.agreedPrice ??
              student.monthlyFee ??
              student.totalPrice ??
              0
          ),
          monthlyFee: Number(
            student.monthlyFee ??
              student.agreedPrice ??
              student.totalPrice ??
              0
          ),
          paymentDay: Number(
            student.paymentDay ||
              (firstPaymentDate
                ? firstPaymentDate.slice(8, 10)
                : 1)
          ),
          firstPaymentDate,
          nextPaymentDate: getDateKey(
            student.nextPaymentDate ?? firstPaymentDate
          )
        }
      ]
    }

    return []
  }

  const studentPackageRecords = useMemo(
    () =>
      students.flatMap((student) =>
        normalizeStudentPackages(student).map(
          (packageItem) => ({
            ...packageItem,
            studentId: String(student.id),
            studentName: student.fullName || student.name || 'Öğrenci'
          })
        )
      ),
    [students]
  )

  const packageFinancialRecords = useMemo(
    () => {
      if (!paymentForm.studentPackageId) {
        return []
      }

      return studentPackageRecords
        .filter(
          (packageRecord) =>
            String(
              packageRecord.studentPackageId
            ) ===
            String(
              paymentForm.studentPackageId
            )
        )
        .map((packageRecord) => {
          const dueRecord =
            findCurrentDueRecord(
              packageRecord,
              payments
            )

          const dueStatus =
            getDueStatus({
              dueDate:
                dueRecord.dueDate,
              expectedAmount:
                dueRecord.expectedAmount,
              collectedAmount:
                dueRecord.collectedAmount,
              todayKey: today
            })

          return {
            ...packageRecord,
            ...dueRecord,
            dueStatus
          }
        })
    },
    [
      studentPackageRecords,
      paymentForm.studentPackageId,
      payments,
      today
    ]
  )

  const selectedStudent = students.find(
    (student) =>
      String(student.id) ===
      String(paymentForm.studentId)
  )

  const selectedStudentPackages = selectedStudent
    ? normalizeStudentPackages(selectedStudent)
    : []

  const selectedStudentPackage =
    selectedStudentPackages.find(
      (packageItem) =>
        String(packageItem.studentPackageId) ===
        String(paymentForm.studentPackageId)
    )

  useEffect(() => {
    const studentPackageId =
      paymentForm.studentPackageId

    if (!studentPackageId) {
      setPayments([])
      setPaymentContextReadyPackageId('')
      setPaymentContextError('')
      setPaymentContextLoading(false)
      return undefined
    }

    let isMounted = true

    const cachedPayments =
      getCachedPackagePayments(
        studentPackageId
      )

    if (cachedPayments) {
      setPayments(cachedPayments)
      setPaymentContextReadyPackageId(
        String(studentPackageId)
      )
      setPaymentContextLoading(false)
    } else {
      setPaymentContextReadyPackageId('')
      setPaymentContextLoading(true)
    }

    const loadSelectedPackagePayments =
      async () => {
        setPaymentContextError('')

        try {
          const result =
            await queryClient.fetchQuery({
              queryKey:
                getPaymentPackageQueryKey(
                  studentPackageId
                ),
              queryFn: () =>
                getPaymentsByStudentPackage(
                  studentPackageId
                ),
              staleTime:
                PAYMENT_QUERY_STALE_TIME
            })

          if (isMounted) {
            setCachedPackagePayments(
              studentPackageId,
              result
            )
            setPayments(result)
            setPaymentContextReadyPackageId(
              String(studentPackageId)
            )
          }
        } catch (error) {
          console.error(
            'Seçilen paket tahsilatları alınamadı:',
            error
          )

          if (isMounted) {
            const isOffline =
              typeof navigator !==
                'undefined' &&
              !navigator.onLine

            const errorMessage =
              String(
                error?.message || ''
              ).toLocaleLowerCase(
                'tr-TR'
              )

            const isNetworkError =
              errorMessage.includes(
                'failed to fetch'
              ) ||
              errorMessage.includes(
                'network'
              ) ||
              errorMessage.includes(
                'fetch'
              )

            if (!cachedPayments) {
              setPayments([])
              setPaymentContextReadyPackageId('')
            }

            setPaymentContextError(
              isOffline
                ? t('İnternet bağlantısı bulunamadı. Paket tahsilatları yüklenemedi.')
                : isNetworkError
                  ? t('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyiniz.')
                  : t('Seçilen paketin tahsilatları şu anda yüklenemedi.')
            )
          }
        } finally {
          if (isMounted) {
            setPaymentContextLoading(false)
          }
        }
      }

    loadSelectedPackagePayments()

    return () => {
      isMounted = false
    }
  }, [
    paymentForm.studentPackageId,
    paymentContextReloadKey
  ])

  const selectedPackageRecord =
    packageFinancialRecords.find(
      (record) =>
        String(record.studentPackageId) ===
        String(paymentForm.studentPackageId)
    )

  const selectedPackagePrice = roundMoney(
    selectedPackageRecord?.expectedAmount || 0
  )
  const selectedCollectedAmount = roundMoney(
    selectedPackageRecord?.collectedAmount || 0
  )
  const selectedRemainingDebt = roundMoney(
    selectedPackageRecord?.remainingAmount || 0
  )
  const enteredAmount = roundMoney(
    paymentForm.amount || 0
  )
  const remainingAfterPayment = roundMoney(
    Math.max(
      0,
      selectedRemainingDebt - enteredAmount
    )
  )

  const updateStoredNextPaymentDate = async (
    studentPackageId,
    updatedPayments
  ) => {
    const currentPackage = studentPackageRecords.find(
      (item) =>
        String(item.studentPackageId) ===
        String(studentPackageId)
    )

    if (!currentPackage) {
      return
    }

    const nextDueRecord = findCurrentDueRecord(
      currentPackage,
      updatedPayments
    )

    await updateStudentPackageNextPaymentDate(
      studentPackageId,
      nextDueRecord.dueDate
    )

    setStudents((currentStudents) =>
      currentStudents.map((student) => {
        const enrolledPackages = Array.isArray(
          student.enrolledPackages
        )
          ? student.enrolledPackages
          : []

        let matchedFirstPackage = false

        const updatedPackages = enrolledPackages.map(
          (packageItem, index) => {
            const normalizedId = String(
              packageItem.studentPackageId ??
                packageItem.enrollmentId ??
                packageItem.assignmentId ??
                `${student.id}-${
                  packageItem.packageId ??
                  packageItem.id
                }-${index}`
            )

            if (
              normalizedId !== String(studentPackageId)
            ) {
              return packageItem
            }

            if (index === 0) {
              matchedFirstPackage = true
            }

            return {
              ...packageItem,
              nextPaymentDate: nextDueRecord.dueDate,
              paymentDay: currentPackage.paymentDay,
              firstPaymentDate:
                packageItem.firstPaymentDate ||
                currentPackage.firstPaymentDate
            }
          }
        )

        const legacyId = String(
          student.studentPackageId ??
            `${student.id}-${student.packageId}`
        )

        const legacyMatches =
          legacyId === String(studentPackageId)

        if (
          !updatedPackages.some(
            (item, index) =>
              String(
                item.studentPackageId ??
                  item.enrollmentId ??
                  item.assignmentId ??
                  `${student.id}-${
                    item.packageId ?? item.id
                  }-${index}`
              ) === String(studentPackageId)
          ) &&
          !legacyMatches
        ) {
          return student
        }

        return {
          ...student,
          enrolledPackages: updatedPackages,
          ...(matchedFirstPackage || legacyMatches
            ? {
                nextPaymentDate:
                  nextDueRecord.dueDate,
                paymentDay:
                  currentPackage.paymentDay,
                firstPaymentDate:
                  student.firstPaymentDate ||
                  currentPackage.firstPaymentDate
              }
            : {})
        }
      })
    )
  }

  const handlePaymentChange = (event) => {
    const { name, value } = event.target

    updatePaymentFormDirty(true)

    if (name === 'studentId') {
      setPaymentForm((current) => ({
        ...current,
        studentId: value,
        studentPackageId: '',
        amount: ''
      }))
      return
    }

    if (name === 'studentPackageId') {
      setPaymentForm((current) => ({
        ...current,
        studentPackageId: value,
        amount: ''
      }))
      return
    }

    setPaymentForm((current) => ({
      ...current,
      [name]: value
    }))
  }

  const selectedPaymentStudent =
    activeStudents.find(
      (student) =>
        String(student.id) ===
        String(paymentForm.studentId)
    )

  const studentSearchValue =
    studentQuery ??
    selectedPaymentStudent?.fullName ??
    ''

  const normalizedStudentQuery =
    normalizeSearchText(studentQuery || '')

  const studentResults = normalizedStudentQuery
    ? activeStudents
        .filter((student) =>
          normalizeSearchText(
            [student.fullName, student.name, student.tcNo]
              .filter(Boolean)
              .join(' ')
          ).includes(normalizedStudentQuery)
        )
        .slice(0, 8)
    : []

  const validatePaymentForm = () => {
    if (!paymentForm.studentId) {
      notify(t('Öğrenci seçiniz.'))
      return false
    }

    if (!paymentForm.studentPackageId) {
      notify(t('Öğrenci paketi seçiniz.'))
      return false
    }

    if (!selectedStudentPackage || !selectedPackageRecord) {
      notify(t('Seçilen öğrenci paketi bulunamadı.'))
      return false
    }

    if (!selectedPackageRecord.dueDate) {
      notify(
        t('Bu paket için ödeme tarihi tanımlanmamıştır. Öğrenci detayından ödeme tarihi ekleyiniz.')
      )
      return false
    }

    if (selectedPackagePrice <= 0) {
      notify(t('Paketin aylık ücreti geçerli değildir.'))
      return false
    }

    if (selectedRemainingDebt <= 0) {
      notify(t('Bu döneme ait kalan ödeme bulunmamaktadır.'))
      return false
    }

    if (
      !paymentForm.amount ||
      !Number.isFinite(enteredAmount) ||
      enteredAmount <= 0
    ) {
      notify(t('Alınan tutar 0’dan büyük olmalıdır.'))
      return false
    }

    if (
      moneyToCents(enteredAmount) >
      moneyToCents(selectedRemainingDebt)
    ) {
      notify(
        t('Bu dönem için en fazla ₺{0} tahsil edilebilir.', formatPrice(
          selectedRemainingDebt
        ))
      )
      return false
    }

    if (!paymentForm.paymentDate) {
      notify(t('Tahsilat tarihi seçiniz.'))
      return false
    }

    if (!paymentForm.paymentMethod) {
      notify(t('Ödeme yöntemi seçiniz.'))
      return false
    }

    return true
  }

  const handlePaymentSubmit = async (event) => {
    event.preventDefault()

    if (isSavingPayment) {
      return
    }

    if (!validatePaymentForm()) {
      return
    }

    setIsSavingPayment(true)

    try {
      const savedPayment =
        await createPayment({
          studentId:
            selectedStudent.id,
          studentPackageId:
            selectedStudentPackage.studentPackageId,
          packageId:
            selectedStudentPackage.packageId,
          teacherId:
            selectedStudentPackage.teacherId || null,
          amount:
            enteredAmount,
          paymentPeriod:
            selectedPackageRecord.period,
          dueDate:
            selectedPackageRecord.dueDate,
          paymentDate:
            paymentForm.paymentDate,
          paymentMethod:
            paymentForm.paymentMethod,
          referenceNumber:
            paymentForm.referenceNumber,
          note:
            paymentForm.note
        })

      notify.success(t('Tahsilat kaydedildi.'))

      const updatedPayments = [
        ...payments,
        savedPayment
      ]

      setCachedPackagePayments(
        selectedStudentPackage.studentPackageId,
        updatedPayments
      )
      setPayments(updatedPayments)
      setPaymentContextReadyPackageId(
        String(
          selectedStudentPackage.studentPackageId
        )
      )
      queryClient.invalidateQueries({
        queryKey: ['payment-movements']
      })
      setMovementReloadKey(
        (current) => current + 1
      )

      setPaymentContextReloadKey(
        (current) => current + 1
      )

      await updateStoredNextPaymentDate(
        selectedStudentPackage.studentPackageId,
        updatedPayments
      )

      refreshFinanceAfterPaymentChange()

      setPaymentForm((current) => ({
        ...emptyPaymentForm,
        studentId: current.studentId,
        studentPackageId:
          current.studentPackageId,
        paymentDate: today
      }))

      updatePaymentFormDirty(false)
      setIsPaymentModalOpen(false)
    } catch (error) {
      console.error(
        'Tahsilat kaydetme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Tahsilat kaydedilemedi.')
      )
    } finally {
      setIsSavingPayment(false)
    }
  }

  const togglePaymentDetails = (paymentId) => {
    setExpandedPaymentId((current) =>
      String(current) === String(paymentId)
        ? null
        : paymentId
    )
  }

  const formatDateTime = (value) => {
    if (!value) {
      return '-'
    }

    const date = new Date(value)

    if (Number.isNaN(date.getTime())) {
      return '-'
    }

    return date.toLocaleString(getLocale(), {
      dateStyle: 'short',
      timeStyle: 'short'
    })
  }

  const performStartEditPayment = (payment) => {
    setEditingPaymentId(payment.id)
    setEditForm({
      amount: getPaymentAmount(payment),
      paymentDate: getPaymentDate(payment),
      paymentMethod: payment.paymentMethod || '',
      referenceNumber:
        payment.referenceNumber || '',
      note: payment.note || ''
    })

    updateEditFormDirty(false)
  }

  const startEditPayment = (payment) => {
    if (String(editingPaymentId) === String(payment.id)) {
      return
    }

    runProtectedEditAction(() =>
      performStartEditPayment(payment)
    )
  }

  const performCancelEditPayment = () => {
    setEditingPaymentId(null)
    setEditForm(null)
    updateEditFormDirty(false)
  }

  const cancelEditPayment = () => {
    runProtectedEditAction(
      performCancelEditPayment
    )
  }

  const handleEditChange = (event) => {
    const { name, value } = event.target

    updateEditFormDirty(true)

    setEditForm((current) => ({
      ...current,
      [name]: value
    }))
  }

  const saveEditPayment = async (payment) => {
    if (
      String(updatingPaymentId) ===
      String(payment.id)
    ) {
      return
    }

    const amount = Number(editForm.amount)
    const studentPackageId =
      getPaymentStudentPackageId(payment)
    const period = getPaymentPeriod(payment)

    if (
      !editForm.amount ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      notify(t('Alınan tutar 0’dan büyük olmalıdır.'))
      return
    }

    if (!editForm.paymentDate) {
      notify(t('Tahsilat tarihi seçiniz.'))
      return
    }

    if (!editForm.paymentMethod) {
      notify(t('Ödeme yöntemi seçiniz.'))
      return
    }

    const packageRecord = studentPackageRecords.find(
      (item) =>
        String(item.studentPackageId) ===
        String(studentPackageId)
    )

    const expectedAmount = Number(
      packageRecord?.monthlyFee ??
        packageRecord?.agreedPrice ??
        payment.packagePrice ??
        0
    )

    const otherCollectedAmount =
      getCollectedAmountForPeriod(
        studentPackageId,
        period,
        payments,
        payment.id
      )

    const maximumAllowed = Math.max(
      0,
      expectedAmount - otherCollectedAmount
    )

    if (amount > maximumAllowed) {
      notify(
        t('Bu dönem için en fazla ₺{0} girilebilir.', formatPrice(
          maximumAllowed
        ))
      )
      return
    }

    setUpdatingPaymentId(payment.id)

    try {
      const savedPayment =
        await updatePayment(
          payment.id,
          {
            amount,
            paymentDate:
              editForm.paymentDate,
            paymentMethod:
              editForm.paymentMethod,
            referenceNumber:
              editForm.referenceNumber,
            note:
              editForm.note
          }
        )

      notify.success(t('Tahsilat güncellendi.'))

      const updatedPayments = payments.map(
        (item) =>
          String(item.id) ===
          String(payment.id)
            ? savedPayment
            : item
      )

      setCachedPackagePayments(
        studentPackageId,
        updatedPayments
      )
      setPayments(updatedPayments)
      setPaymentContextReadyPackageId(
        String(studentPackageId)
      )
      queryClient.invalidateQueries({
        queryKey: ['payment-movements']
      })
      setMovementReloadKey(
        (current) => current + 1
      )

      setPaymentContextReloadKey(
        (current) => current + 1
      )

      await updateStoredNextPaymentDate(
        studentPackageId,
        updatedPayments
      )

      refreshFinanceAfterPaymentChange()

      performCancelEditPayment()
    } catch (error) {
      console.error(
        'Tahsilat güncelleme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Tahsilat güncellenemedi.')
      )
    } finally {
      setUpdatingPaymentId(null)
    }
  }

  const deletePayment = async (payment) => {
    if (
      String(deletingPaymentId) ===
      String(payment.id)
    ) {
      return
    }

    const reason = await promptDialog({
      title: t('Tahsilat iptal edilecek'),
      message:
        t('Kayıt silinmez; kim tarafından ve ne zaman iptal edildiği saklanır. İptal edilen tahsilat toplamlardan düşer.'),
      label: t('İptal nedeni (isteğe bağlı)'),
      placeholder: t('Ör. Yanlış tutar girildi'),
      multiline: true,
      confirmText: t('Tahsilatı İptal Et'),
      tone: 'danger'
    })

    if (reason === null) {
      return
    }

    setDeletingPaymentId(payment.id)

    try {
      await deletePaymentFromDb(
        payment.id,
        reason
      )

      notify.success(t('Tahsilat iptal edildi.'))

      const updatedPayments = payments.filter(
        (item) =>
          String(item.id) !==
          String(payment.id)
      )

      setCachedPackagePayments(
        getPaymentStudentPackageId(payment),
        updatedPayments
      )
      setPayments(updatedPayments)
      setPaymentContextReadyPackageId(
        String(
          getPaymentStudentPackageId(payment)
        )
      )
      queryClient.invalidateQueries({
        queryKey: ['payment-movements']
      })
      setMovementReloadKey(
        (current) => current + 1
      )

      setPaymentContextReloadKey(
        (current) => current + 1
      )

      await updateStoredNextPaymentDate(
        getPaymentStudentPackageId(payment),
        updatedPayments
      )

      refreshFinanceAfterPaymentChange()
    } catch (error) {
      console.error(
        'Tahsilat iptal hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Tahsilat iptal edilemedi.')
      )
    } finally {
      setDeletingPaymentId(null)
    }
  }

  /*
   * Finansal özet artık yalnızca seçilen öğrenci-paket
   * kaydı üzerinden hesaplanmaktadır. Tüm öğrencilerin
   * tahsilat geçmişi bu ekran açılırken yüklenmez.
   */

  const editingPayment =
    movementPayments.find(
      (payment) =>
        String(payment.id) ===
        String(editingPaymentId)
    ) ?? null

  const paymentMetricLoading =
    Boolean(
      paymentForm.studentPackageId
    ) &&
    String(
      paymentContextReadyPackageId
    ) !==
      String(
        paymentForm.studentPackageId
      )

  const renderValueSkeleton = (
    width = '4rem'
  ) => (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width,
        height: '0.9em',
        borderRadius: '999px',
        background:
          'rgba(148, 163, 184, 0.28)',
        verticalAlign: 'middle'
      }}
    />
  )

  const renderPackageCurrency = (
    value
  ) =>
    paymentMetricLoading
      ? renderValueSkeleton('5.8rem')
      : `₺${formatPrice(value)}`

  const renderPackageCount = (
    value
  ) =>
    paymentMetricLoading
      ? renderValueSkeleton('2.8rem')
      : value

  return (
    <div className="dashboard-shell">
      <section className="page-card">
        <div>
          <span className="page-badge">
            {t('Tahsilat Yönetimi')}
          </span>
          <h1>{t('Öğrenci Tahsilatları')}</h1>
          <p>
            {t('Öğrenci ödemelerini kaydedin, bu ay alınan tahsilatları ve tüm ödeme hareketlerini görüntüleyin.')}
          </p>
        </div>
      </section>

      {(openSettlements.length > 0 ||
        settlementsQuery.isError) && (
        <section className="lesson-table-card settlement-list-card">
          <div className="settlement-list-heading">
            <div>
              <h2>{t('Ayrılan Öğrenci Hesapları')}</h2>
              <p>
                {t('Pasife alınan öğrencilerden kalan alacaklar ve yapılacak iadeler. Kapanmadan öğrenci silinemez.')}
              </p>
            </div>
          </div>

          {settlementsQuery.isError ? (
            <p className="settlement-list-error">
              {settlementsQuery.error?.message ||
                t('Ayrılan öğrenci hesapları alınamadı.')}
            </p>
          ) : (
            <div className="settlement-table-wrap">
              <table className="settlement-table">
                <thead>
                  <tr>
                    <th>{t('Öğrenci')}</th>
                    <th>{t('Paket')}</th>
                    <th>{t('Alınması Gereken')}</th>
                    <th>{t('Ödenen')}</th>
                    <th>{t('Durum')}</th>
                    <th aria-label={t('İşlemler')} />
                  </tr>
                </thead>
                <tbody>
                  {openSettlements.map((settlement) => {
                    const isReceivable =
                      settlement.balance > 0
                    const isBusy =
                      resolvingSettlementId ===
                      settlement.studentPackageId

                    return (
                      <tr key={settlement.studentPackageId}>
                        <td>
                          <strong>{settlement.studentName}</strong>
                          {settlement.settledAt && (
                            <small>
                              {t('Ayrılış: {0}', formatDate(settlement.settledAt))}
                            </small>
                          )}
                        </td>
                        <td>
                          {settlement.packageName}
                          {settlement.settlementNote && (
                            <small>{settlement.settlementNote}</small>
                          )}
                        </td>
                        <td>₺{formatPrice(settlement.settlementAmount)}</td>
                        <td>₺{formatPrice(settlement.paidAmount)}</td>
                        <td>
                          <span
                            className={`settlement-status ${
                              isReceivable ? 'receivable' : 'refund'
                            }`}
                          >
                            {isReceivable
                              ? t('Alacak ₺{0}', formatPrice(settlement.balance))
                              : t('İade ₺{0}', formatPrice(-settlement.balance))}
                          </span>
                        </td>
                        <td>
                          <div className="settlement-actions">
                            {isReceivable ? (
                              <>
                                <button
                                  type="button"
                                  className="save-button"
                                  onClick={() =>
                                    openSettlementPayment(settlement)
                                  }
                                  disabled={isBusy}
                                >
                                  {t('Tahsil Et')}
                                </button>
                                <button
                                  type="button"
                                  className="cancel-button"
                                  onClick={() =>
                                    handleResolveSettlement(
                                      settlement,
                                      'Vazgeçildi'
                                    )
                                  }
                                  disabled={isBusy}
                                >
                                  {t('Alacaktan Vazgeç')}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="save-button"
                                onClick={() =>
                                  handleResolveSettlement(
                                    settlement,
                                    'İade edildi'
                                  )
                                }
                                disabled={isBusy}
                              >
                                {t('İade Yapıldı')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {settlementPayment && (
        <div
          className="payment-edit-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target === event.currentTarget &&
              !settlementPayment.saving
            ) {
              setSettlementPayment(null)
            }
          }}
        >
          <div
            className="payment-edit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="settlement-payment-title"
          >
            <div className="payment-edit-modal-heading">
              <div>
                <span>{t('Kalan Alacak Tahsilatı')}</span>
                <h2 id="settlement-payment-title">
                  {settlementPayment.settlement.studentName}
                </h2>
                <p>
                  {settlementPayment.settlement.packageName}
                  {t(' · Kalan alacak ₺')}
                  {formatPrice(
                    settlementPayment.settlement.balance
                  )}
                </p>
              </div>

              <button
                type="button"
                className="payment-modal-close-button"
                onClick={() => setSettlementPayment(null)}
                disabled={settlementPayment.saving}
                aria-label={t('Pencereyi kapat')}
              >
                ×
              </button>
            </div>

            <div className="payment-edit-modal-grid">
              <div className="form-group">
                <label>
                  {t('Alınan Tutar')}{' '}<RequiredStar />
                </label>
                <input
                  type="number"
                  name="amount"
                  value={settlementPayment.amount}
                  onChange={updateSettlementPaymentField}
                  min="0.01"
                  step="0.01"
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Tahsilat Tarihi')}{' '}<RequiredStar />
                </label>
                <input
                  type="date"
                  name="paymentDate"
                  value={settlementPayment.paymentDate}
                  onChange={updateSettlementPaymentField}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Ödeme Yöntemi')}{' '}<RequiredStar />
                </label>
                <select
                  name="paymentMethod"
                  value={settlementPayment.paymentMethod}
                  onChange={updateSettlementPaymentField}
                >
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Nakit">{t('Nakit')}</option>
                  <option value="Havale / EFT">{t('Havale / EFT')}</option>
                  <option value="Kredi Kartı">{t('Kredi Kartı')}</option>
                  <option value="Banka Kartı">{t('Banka Kartı')}</option>
                </select>
              </div>

              <div className="form-group">
                <label>{t('Dekont / İşlem Numarası')}</label>
                <input
                  name="referenceNumber"
                  value={settlementPayment.referenceNumber}
                  onChange={updateSettlementPaymentField}
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group full-width">
                <label>{t('Not')}</label>
                <textarea
                  name="note"
                  value={settlementPayment.note}
                  onChange={updateSettlementPaymentField}
                />
              </div>
            </div>

            <div className="payment-edit-modal-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={() => setSettlementPayment(null)}
                disabled={settlementPayment.saving}
              >
                {tc('düğme', 'İptal')}
              </button>

              <button
                type="button"
                className="save-button"
                onClick={saveSettlementPayment}
                disabled={settlementPayment.saving}
              >
                {settlementPayment.saving
                  ? t('Kaydediliyor...')
                  : t('Tahsilatı Kaydet')}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="lesson-table-card payment-list-card">
            <div className="table-head payment-list-head">
              <div>
                <h2>{t('Bu Ayın Tahsilatları')}</h2>
                <p className="recent-records-note">
                  {t('Bu ay alınan tahsilatlar. Önceki aylar için Raporlar sayfasını kullanın.')}
                </p>
              </div>

              <div className="payment-list-actions">
                <RecentRecordsReportLink
                  reportId="payment-movements"
                  onOpenReport={
                    onOpenReport
                  }
                />

                <button
                  type="button"
                  className="save-button"
                  onClick={() => setIsPaymentModalOpen(true)}
                >
                  {t('+ Yeni Tahsilat Ekle')}
                </button>
              </div>
            </div>

            <ListSearch
              label={t('Öğrenci Ara')}
              value={movementSearch}
              onChange={setMovementSearch}
              placeholder={t('Öğrenci veya paket adı')}
              resultText={
                movementSearch.trim()
                  ? t('{0} sonuç', visibleMovementPayments.length)
                  : ''
              }
            />

            <div className="payment-table-wrapper">
              <table className="lesson-table payment-table payment-movements-table">
                <thead>
                  <tr>
                    <th>{t('Öğrenci')}</th>
                    <th>{t('Paket / Dönem')}</th>
                    <th>{t('Ödeme Özeti')}</th>
                    <th>{t('Tahsilat Tarihi')}</th>
                    <th>{t('Ödeme Yöntemi')}</th>
                    <th>{t('Durum')}</th>
                    <th>{t('İşlem')}</th>
                  </tr>
                </thead>

                <tbody>
                  {movementLoading ? (
                    <tr>
                      <td
                        colSpan="7"
                        className="empty-table"
                      >
                        {t('Tahsilat hareketleri yükleniyor...')}
                      </td>
                    </tr>
                  ) : movementError ? (
                    <tr>
                      <td
                        colSpan="7"
                        className="empty-table"
                      >
                        {movementError}
                      </td>
                    </tr>
                  ) : visibleMovementPayments.length === 0 ? (
                    <tr>
                      <td
                        colSpan="7"
                        className="empty-table"
                      >
                        {movementPayments.length > 0
                          ? t('Aramaya uyan tahsilat bulunamadı.')
                          : t('Bu ay alınan tahsilat bulunmamaktadır.')}
                      </td>
                    </tr>
                  ) : (
                    visibleMovementPayments.map((payment) => {
                      const status =
                        payment.collectionStatus ===
                        'Tamamlandı'
                          ? {
                              label: t('Tamamlandı'),
                              className: 'paid'
                            }
                          : {
                              label: t('Kısmi Ödeme'),
                              className: 'partial'
                            }

                      return (
                        <Fragment key={payment.id}>
                          <tr>
                          <td>{payment.studentName}</td>
                          <td>
                            <div className="payment-package-period">
                              <strong>
                                {payment.packageName}
                              </strong>
                              <small>
                                {formatPeriod(
                                  getPaymentPeriod(payment)
                                )}
                              </small>
                            </div>
                          </td>

                          <td>
                            <div className="payment-amount-summary">
                              <span>
                                <small>{t('Beklenen')}</small>
                                <strong>
                                  ₺{formatPrice(
                                    payment.packagePrice
                                  )}
                                </strong>
                              </span>

                              <span>
                                <small>{t('Alınan')}</small>
                                <strong>
                                  ₺{formatPrice(
                                    getPaymentAmount(payment)
                                  )}
                                </strong>
                              </span>

                              <span>
                                <small>{t('Güncel Kalan')}</small>
                                <strong>
                                  ₺{formatPrice(
                                    payment.remainingAmount
                                  )}
                                </strong>
                              </span>
                            </div>
                          </td>

                          <td>
                            {formatDate(
                              getPaymentDate(payment)
                            )}
                          </td>

                          <td>
                            {t(payment.paymentMethod) || '-'}
                          </td>

                          <td>
                            <span
                              className={`payment-status ${status.className}`}
                            >
                              {status.label}
                            </span>
                          </td>
                          <td>
                            <div className="payment-action-row">
                              <button
                                type="button"
                                className="detail-mini-button"
                                onClick={() =>
                                  togglePaymentDetails(payment.id)
                                }
                              >
                                {String(expandedPaymentId) ===
                                String(payment.id)
                                  ? t('Kapat')
                                  : t('Detay')}
                              </button>

                              <button
                                type="button"
                                className="detail-mini-button"
                                onClick={() =>
                                  printReceipt(payment)
                                }
                                disabled={
                                  String(receiptPaymentId) ===
                                  String(payment.id)
                                }
                              >
                                {String(receiptPaymentId) ===
                                String(payment.id)
                                  ? t('Hazırlanıyor...')
                                  : t('Makbuz')}
                              </button>

                              <button
                                type="button"
                                className="edit-mini-button"
                                onClick={() =>
                                  startEditPayment(payment)
                                }
                              >
                                {t('Düzenle')}
                              </button>

                              <button
                                type="button"
                                className="delete-button"
                                onClick={() =>
                                  deletePayment(payment)
                                }
                                disabled={
                                  String(deletingPaymentId) ===
                                  String(payment.id)
                                }
                              >
                                {String(deletingPaymentId) ===
                                String(payment.id)
                                  ? t('İptal ediliyor...')
                                  : t('İptal Et')}
                              </button>
                            </div>
                          </td>
                        </tr>

                        {String(expandedPaymentId) ===
                          String(payment.id) && (
                          <tr className="payment-detail-row">
                            <td colSpan="7">
                              <div className="payment-detail-panel">
                                <div>
                                  <small>{t('Dekont / İşlem No')}</small>
                                  <strong>
                                    {payment.referenceNumber || '-'}
                                  </strong>
                                </div>

                                <div>
                                  <small>{t('Öğretmen')}</small>
                                  <strong>
                                    {payment.teacherName || '-'}
                                  </strong>
                                </div>

                                <div>
                                  <small>{t('Oluşturulma')}</small>
                                  <strong>
                                    {formatDateTime(payment.createdAt)}
                                  </strong>
                                </div>

                                <div>
                                  <small>{t('Son Güncelleme')}</small>
                                  <strong>
                                    {formatDateTime(payment.updatedAt)}
                                  </strong>
                                </div>

                                <div className="payment-detail-note">
                                  <small>{t('Not')}</small>
                                  <strong>
                                    {payment.note || '-'}
                                  </strong>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

          </section>
      {isPaymentModalOpen && (
        <FormModal
          eyebrow={t('Tahsilat Yönetimi')}
          title={t('Yeni Tahsilat Kaydı')}
          description={t('Tahsilatı öğrencinin açık olan aylık ödeme dönemine kaydedin.')}
          onClose={() => setIsPaymentModalOpen(false)}
          closeDisabled={isSavingPayment}
          size="large"
        >
      <div className="payment-metric-grid payment-modal-metrics">
        <div className="payment-metric-card blue">
          <span>{t('Bu Dönem Beklenen')}</span>
          <h3>
            {renderPackageCurrency(
              selectedPackagePrice
            )}
          </h3>
        </div>

        <div className="payment-metric-card green">
          <span>{t('Bu Dönem Tahsil Edilen')}</span>
          <h3>
            {renderPackageCurrency(
              selectedCollectedAmount
            )}
          </h3>
        </div>

        <div className="payment-metric-card red">
          <span>{t('Bu Dönem Kalan')}</span>
          <h3>
            {renderPackageCurrency(
              selectedRemainingDebt
            )}
          </h3>
        </div>

        <div className="payment-metric-card gray">
          <span>{t('Kritik Gecikme')}</span>
          <h3>
            {renderPackageCount(
              selectedPackageRecord
                ?.dueStatus
                ?.filterValue ===
                'Gecikti'
                ? 1
                : 0
            )}
          </h3>
        </div>
      </div>

      <div className="payment-form-card form-modal-content">

        <form onSubmit={handlePaymentSubmit}>
          <div className="form-grid">
            <div className="form-group">
              <label>
                {t('Öğrenci')}{' '}<RequiredStar />
              </label>
<div
                className="schedule-student-filter-group payment-student-search"
                ref={studentSearchRef}
              >
                <div className="schedule-student-search-control">
                  <span
                    className="schedule-student-search-icon"
                    aria-hidden="true"
                  >
                    <svg viewBox="0 0 24 24">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-4-4" />
                    </svg>
                  </span>

                  <input
                    type="text"
                    value={studentSearchValue}
                    onChange={(event) => {
                      setStudentQuery(event.target.value)
                      setShowStudentResults(true)

                      if (paymentForm.studentId) {
                        handlePaymentChange({
                          target: {
                            name: 'studentId',
                            value: ''
                          }
                        })
                      }
                    }}
                    onFocus={() => {
                      if (studentQuery) {
                        setShowStudentResults(true)
                      }
                    }}
                    placeholder={t('Ad veya TC yazarak ara')}
                    autoComplete="off"
                    role="combobox"
                    aria-expanded={showStudentResults}
                    aria-controls="payment-student-results"
                  />

                  {studentSearchValue && (
                    <button
                      type="button"
                      className="schedule-student-search-clear"
                      onClick={() => {
                        setStudentQuery(null)
                        setShowStudentResults(false)
                        handlePaymentChange({
                          target: {
                            name: 'studentId',
                            value: ''
                          }
                        })
                      }}
                      aria-label={t('Seçili öğrenciyi temizle')}
                    >
                      ×
                    </button>
                  )}
                </div>

                {showStudentResults &&
                  normalizedStudentQuery && (
                  <div
                    id="payment-student-results"
                    className="schedule-student-search-results"
                    role="listbox"
                  >
                    {studentResults.length > 0 ? (
                      studentResults.map((student) => (
                        <button
                          type="button"
                          className="schedule-student-search-result"
                          key={student.id}
                          role="option"
                          aria-selected={false}
                          onClick={() => {
                            handlePaymentChange({
                              target: {
                                name: 'studentId',
                                value: String(student.id)
                              }
                            })
                            setStudentQuery(null)
                            setShowStudentResults(false)
                          }}
                        >
                          <span className="schedule-student-result-avatar">
                            {String(student.fullName || '?')
                              .charAt(0)
                              .toLocaleUpperCase('tr-TR')}
                          </span>

                          <span className="schedule-student-result-content">
                            <strong>{student.fullName}</strong>
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="schedule-student-search-empty">
                        {t('Eşleşen aktif öğrenci bulunamadı.')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="form-group">
              <label>
                {t('Öğrenci Paketi')}{' '}<RequiredStar />
              </label>
              <select
                name="studentPackageId"
                value={
                  paymentForm.studentPackageId
                }
                onChange={handlePaymentChange}
                disabled={!paymentForm.studentId}
              >
                <option value="">
                  {t('Paket seçiniz')}
                </option>
                {selectedStudentPackages.map(
                  (packageItem) => (
                    <option
                      key={
                        packageItem.studentPackageId
                      }
                      value={
                        packageItem.studentPackageId
                      }
                    >
                      {packageItem.packageName}
                      {packageItem.teacher
                        ? ` - ${packageItem.teacher}`
                        : ''}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>

          {paymentContextLoading &&
            paymentForm.studentPackageId && (
              <div
                className="finance-empty-warning"
                role="status"
              >
                {t('Seçilen paketin tahsilat bilgileri yükleniyor...')}
              </div>
            )}

          {paymentContextError && (
            <div
              className="finance-empty-warning"
              role="alert"
            >
              {paymentContextError}
            </div>
          )}

          {!paymentContextLoading &&
            selectedPackageRecord && (
            <div className="selected-payment-package">
              <div className="selected-package-heading">
                <div>
                  <span>{t('Seçilen Öğrenci Paketi')}</span>
                  <h3>
                    {selectedPackageRecord.packageName}
                  </h3>
                  <p>
                    {selectedPackageRecord.teacher ||
                      t('Öğretmen belirtilmemiş')}
                    {' · '}
                    {formatPeriod(
                      selectedPackageRecord.period
                    )}
                    {t(' · Son ödeme: ')}
                    {formatDate(
                      selectedPackageRecord.dueDate
                    )}
                  </p>
                </div>

                <span
                  className={`payment-status ${selectedPackageRecord.dueStatus.className}`}
                >
                  {selectedPackageRecord.dueStatus.label}
                </span>
              </div>

              <div className="selected-package-finance-grid">
                <div className="selected-package-finance-item">
                  <small>{t('Aylık Ücret')}</small>
                  <strong>
                    ₺{formatPrice(selectedPackagePrice)}
                  </strong>
                </div>
                <div className="selected-package-finance-item">
                  <small>{t('Bu Dönem Ödenen')}</small>
                  <strong>
                    ₺{formatPrice(selectedCollectedAmount)}
                  </strong>
                </div>
                <div className="selected-package-finance-item remaining">
                  <small>{t('Bu Dönem Kalan')}</small>
                  <strong>
                    ₺{formatPrice(selectedRemainingDebt)}
                  </strong>
                </div>
              </div>

              <small className="payment-due-detail">
                {selectedPackageRecord.dueStatus.detail}
              </small>
            </div>
          )}

          <div className="form-grid payment-entry-grid">
            <div className="form-group">
              <label>
                {t('Alınan Tutar')}{' '}<RequiredStar />
              </label>
              <input
                type="number"
                name="amount"
                value={paymentForm.amount}
                onChange={handlePaymentChange}
                placeholder={t('Örn: 2000')}
                min="0.01"
                max={
                  selectedRemainingDebt > 0
                    ? selectedRemainingDebt.toFixed(2)
                    : undefined
                }
                step="0.01"
                disabled={!selectedPackageRecord}
              />
              {selectedPackageRecord &&
                enteredAmount > 0 && (
                  <small className="payment-field-help">
                    {t('Bu işlemden sonra dönem borcu:')}
                    {' ₺'}
                    {formatPrice(
                      remainingAfterPayment
                    )}
                  </small>
                )}
            </div>

            <div className="form-group">
              <label>
                {t('Tahsilat Tarihi')}{' '}<RequiredStar />
              </label>
              <input
                type="date"
                name="paymentDate"
                value={paymentForm.paymentDate}
                onChange={handlePaymentChange}
              />
            </div>

            <div className="form-group">
              <label>
                {t('Ödeme Yöntemi')}{' '}<RequiredStar />
              </label>
              <select
                name="paymentMethod"
                value={paymentForm.paymentMethod}
                onChange={handlePaymentChange}
              >
                <option value="">{t('Seçiniz')}</option>
                <option value="Nakit">{t('Nakit')}</option>
                <option value="Havale / EFT">
                  {t('Havale / EFT')}
                </option>
                <option value="Kredi Kartı">
                  {t('Kredi Kartı')}
                </option>
                <option value="Banka Kartı">
                  {t('Banka Kartı')}
                </option>
              </select>
            </div>

            <div className="form-group">
              <label>{t('İşlem / Dekont Numarası')}</label>
              <input
                name="referenceNumber"
                value={
                  paymentForm.referenceNumber
                }
                onChange={handlePaymentChange}
                placeholder={t('İsteğe bağlı')}
              />
            </div>

            <div className="form-group full-width">
              <label>{t('Not')}</label>
              <textarea
                name="note"
                value={paymentForm.note}
                onChange={handlePaymentChange}
                placeholder={t('Tahsilat ile ilgili açıklama')}
              />
            </div>
          </div>

          <div className="form-actions payment-form-actions">
            <button
              type="submit"
              className="save-button"
              disabled={
                !selectedPackageRecord ||
                isSavingPayment
              }
            >
              {isSavingPayment
                ? t('Kaydediliyor...')
                : t('Tahsilatı Kaydet')}
            </button>
          </div>
        </form>
      </div>
        </FormModal>
      )}

      {editingPaymentId &&
        editForm &&
        editingPayment && (
        <div
          className="payment-edit-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              cancelEditPayment()
            }
          }}
        >
          <div
            className="payment-edit-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-edit-title"
          >
            <div className="payment-edit-modal-heading">
              <div>
                <span>{t('Tahsilat Düzenle')}</span>
                <h2 id="payment-edit-title">
                  {editingPayment.studentName}
                </h2>
                <p>
                  {editingPayment.packageName}
                  {' · '}
                  {formatPeriod(
                    getPaymentPeriod(editingPayment)
                  )}
                </p>
              </div>

              <button
                type="button"
                className="payment-modal-close-button"
                onClick={cancelEditPayment}
                aria-label={t('Düzenleme penceresini kapat')}
              >
                ×
              </button>
            </div>

            <div className="payment-edit-modal-grid">
              <div className="form-group">
                <label>{t('Alınan Tutar')}</label>
                <input
                  type="number"
                  name="amount"
                  value={editForm.amount}
                  onChange={handleEditChange}
                  min="0.01"
                  step="0.01"
                />
              </div>

              <div className="form-group">
                <label>{t('Tahsilat Tarihi')}</label>
                <input
                  type="date"
                  name="paymentDate"
                  value={editForm.paymentDate}
                  onChange={handleEditChange}
                />
              </div>

              <div className="form-group">
                <label>{t('Ödeme Yöntemi')}</label>
                <select
                  name="paymentMethod"
                  value={editForm.paymentMethod}
                  onChange={handleEditChange}
                >
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Nakit">{t('Nakit')}</option>
                  <option value="Havale / EFT">{t('Havale / EFT')}</option>
                  <option value="Kredi Kartı">{t('Kredi Kartı')}</option>
                  <option value="Banka Kartı">{t('Banka Kartı')}</option>
                </select>
              </div>

              <div className="form-group">
                <label>{t('Dekont / İşlem Numarası')}</label>
                <input
                  name="referenceNumber"
                  value={editForm.referenceNumber}
                  onChange={handleEditChange}
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group full-width">
                <label>{t('Not')}</label>
                <textarea
                  name="note"
                  value={editForm.note}
                  onChange={handleEditChange}
                  placeholder={t('Tahsilatla ilgili açıklama')}
                />
              </div>
            </div>

            <div className="payment-edit-modal-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={cancelEditPayment}
              >
                {tc('düğme', 'İptal')}
              </button>

              <button
                type="button"
                className="save-button"
                onClick={() =>
                  saveEditPayment(editingPayment)
                }
                disabled={
                  String(updatingPaymentId) ===
                  String(editingPayment.id)
                }
              >
                {String(updatingPaymentId) ===
                String(editingPayment.id)
                  ? t('Kaydediliyor...')
                  : t('Değişiklikleri Kaydet')}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

export default Payments