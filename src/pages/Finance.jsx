import { useEffect, useMemo, useState } from 'react'
import RequiredStar from '../components/RequiredStar'
import FormModal from '../components/FormModal'
import StaffPaymentsPanel from '../components/StaffPaymentsPanel'
import RecentRecordsReportLink from '../components/RecentRecordsReportLink'
import '../styles/finance.css'


import {
  cancelExpense as cancelExpenseFromDb,
  cancelTeacherPayment as cancelTeacherPaymentFromDb,
  cancelOtherIncome,
  createExpense,
  createOtherIncome,
  createTeacherPayment,
  getFinanceIncomePage,
  getExpensesPage,
  getTeacherEarningsSummary,
  getTeacherEarningLessons,
  getTeacherPaymentsPage,
  getFinanceOverviewCache,
  getFinancePeriodTotals,
  getCachedFinancePeriodTotals,
  getMonthDateRange,
  getPeriodRows
} from '../services/financeService'
import {
  formatPeriodLabel,
  getSalaryPeriod
} from '../services/staffService'

import {
  formatDate,
  formatPrice,
  getTodayKey
} from '../utils/dateHelpers'


import {
  matchesSearchQuery
} from '../utils/textHelpers'


import {
  confirmDialog,
  notify
} from '../lib/feedback'
import { t, tc } from '../i18n'
const incomeCategories = [
  'Kayıt Ücreti',
  'Materyal / Enstrüman Satışı',
  'Etkinlik / Atölye Geliri',
  'Salon / Stüdyo Kiralama',
  'Sponsorluk / Destek',
  'İade / Geri Ödeme',
  'Diğer'
]

const expenseCategories = [
  'Kira',
  'Elektrik / Su / Doğalgaz',
  'İnternet / Telefon',
  'Temizlik',
  'Kırtasiye',
  'Bakım / Onarım',
  'Enstrüman / Ekipman',
  'Yazılım / Abonelik',
  'Reklam / Tanıtım',
  'Vergi / Resmî Ödeme',
  'Etkinlik Gideri',
  'Ulaşım',
  'Diğer'
]

const paymentMethods = [
  'Nakit',
  'Havale / EFT',
  'Kredi Kartı',
  'Banka Kartı'
]

/*
 * Finans sayfası seçilen ayı gösterir (açılışta bu ay): üst kartlar,
 * gelir / gider özetleri ve sekmelerdeki listeler o aya aittir.
 * Bekleyen öğretmen hakedişi döneme bağlı değildir, güncel borçtur.
 * Başka tarih aralıkları ve ayrıntılı filtreler Raporlar sayfasındadır.
 */

// "2026-12" -> "2027-01" (offset: +1)
function shiftMonthKey(monthKey, offset) {
  const [year, month] = monthKey.split('-').map(Number)
  const date = new Date(year, month - 1 + offset, 1)

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function Finance({
  teachers = [],
  unsavedChanges,
  onOpenReport,
  isAdmin = false,
  // Ana Sayfa'dan "Ödeme Yap": ödeme penceresi bu öğretmen seçili açılır
  teacherPaymentRequest = null
}) {
  const today = getTodayKey()

  /*
   * Finans özetleri sayfalar arası geçişte kaybolmasın.
   * financeService modülündeki RAM cache uygulama oturumu boyunca
   * son başarılı değerleri tutar. Cache yoksa ilk açılışta skeleton,
   * cache varsa eski değer anında gösterilip gerektiğinde arkada yenilenir.
   */
  const initialOverviewCache =
    useMemo(
      () => getFinanceOverviewCache(),
      []
    )

  const FINANCE_CACHE_FRESH_MS = 30_000

  const financeTabs = [
    'overview',
    'incomes',
    'expenses',
    'teacher-payments',
    'staff-payments'
  ]

  const [storedActiveTab, setActiveTab] = useState(() => {
    const savedTab = localStorage.getItem(
      'arti-akademi-finance-active-tab'
    )

    return financeTabs.includes(savedTab)
      ? savedTab
      : 'overview'
  })
  useEffect(() => {
    localStorage.setItem(
      'arti-akademi-finance-active-tab',
      storedActiveTab
    )
  }, [storedActiveTab])

  /*
   * Personel ödemeleri maaş bilgisi içerir: yalnız admin. Rol henüz
   * yüklenmemişken kayıtlı sekme silinmesin diye yalnız ekranda
   * genel bakışa düşülür.
   */
  const activeTab =
    !isAdmin &&
    storedActiveTab === 'staff-payments'
      ? 'overview'
      : storedActiveTab

  // Seçili ay: her açılışta bu ay
  const currentMonthKey = today.slice(0, 7)
  const [periodMonth, setPeriodMonth] =
    useState(currentMonthKey)

  const periodRange = useMemo(
    () => getMonthDateRange(`${periodMonth}-01`),
    [periodMonth]
  )

  const periodLabel = formatPeriodLabel(
    getSalaryPeriod(`${periodMonth}-01`).label
  )

  const isCurrentPeriod =
    periodMonth === currentMonthKey

  const [periodTotals, setPeriodTotals] =
    useState(() =>
      getCachedFinancePeriodTotals(periodRange)
    )

  const [
    periodTotalsLoading,
    setPeriodTotalsLoading
  ] = useState(
    () => !getCachedFinancePeriodTotals(periodRange)
  )


  const [showIncomeForm, setShowIncomeForm] = useState(false)
  const [showExpenseForm, setShowExpenseForm] = useState(false)
  const [showTeacherPaymentForm, setShowTeacherPaymentForm] = useState(
    () => Boolean(teacherPaymentRequest)
  )
  const [showTeacherLessonDetails, setShowTeacherLessonDetails] =
    useState(false)

  const [incomeRows, setIncomeRows] =
    useState([])
  const [incomeLoading, setIncomeLoading] =
    useState(true)
  const [incomeError, setIncomeError] =
    useState('')
  const [incomeReloadKey, setIncomeReloadKey] =
    useState(0)
  const [expenseRows, setExpenseRows] =
    useState([])
  const [
    expenseLoading,
    setExpenseLoading
  ] = useState(true)
  const [expenseError, setExpenseError] =
    useState('')
  const [
    expenseReloadKey,
    setExpenseReloadKey
  ] = useState(0)
  const [teacherSearch, setTeacherSearch] =
    useState('')

  const [
    teacherSummaries,
    setTeacherSummaries
  ] = useState(
    () =>
      initialOverviewCache.teacherSummaries || []
  )

  const [
    teacherEarningsLoading,
    setTeacherEarningsLoading
  ] = useState(
    () => !initialOverviewCache.teacherSummaries
  )

  const [
    ,
    setTeacherEarningsError
  ] = useState('')

  const [
    teacherEarningsReloadKey,
    setTeacherEarningsReloadKey
  ] = useState(0)

  const [
    teacherLessonLoading,
    setTeacherLessonLoading
  ] = useState(false)


  const [
    teacherHistoryRows,
    setTeacherHistoryRows
  ] = useState([])


  const [
    teacherHistoryLoading,
    setTeacherHistoryLoading
  ] = useState(true)

  const [
    teacherHistoryError,
    setTeacherHistoryError
  ] = useState('')

  const [
    teacherHistoryReloadKey,
    setTeacherHistoryReloadKey
  ] = useState(0)


  const [
    staffPaymentReloadKey,
    setStaffPaymentReloadKey
  ] = useState(0)


  /*
   * Seçili ayın toplamları. Önbellekte varsa hemen gösterilir,
   * ardından sessizce yenilenir. Kayıt ekleme / iptal sonrası
   * ilgili yeniden yükleme anahtarı değişince tekrar okunur.
   */
  useEffect(() => {
    let isMounted = true

    const cachedValue =
      getCachedFinancePeriodTotals(periodRange)

    if (cachedValue) {
      setPeriodTotals(cachedValue)
      setPeriodTotalsLoading(false)
    } else {
      setPeriodTotals(null)
      setPeriodTotalsLoading(true)
    }

    getFinancePeriodTotals(periodRange)
      .then((result) => {
        if (isMounted) {
          setPeriodTotals(result)
        }
      })
      .catch((error) => {
        console.error(
          'Dönem özeti alınamadı:',
          error
        )
      })
      .finally(() => {
        if (isMounted) {
          setPeriodTotalsLoading(false)
        }
      })

    return () => {
      isMounted = false
    }
  }, [
    periodRange,
    incomeReloadKey,
    expenseReloadKey,
    teacherHistoryReloadKey,
    staffPaymentReloadKey
  ])

  useEffect(() => {
    if (activeTab !== 'incomes') {
      return undefined
    }

    let isMounted = true

    const loadRecentIncomes = async () => {
        setIncomeLoading(true)
        setIncomeError('')

        try {
          const rows = await getPeriodRows(
            getFinanceIncomePage,
            periodRange
          )

          if (!isMounted) return

          setIncomeRows(rows)
        } catch (error) {
          console.error(
            'Gelir listesi alınamadı:',
            error
          )

          if (isMounted) {
            setIncomeError(
              error instanceof Error
                ? error.message
                : t('Gelir listesi alınamadı.')
            )
          }
        } finally {
          if (isMounted) {
            setIncomeLoading(false)
          }
        }
      }

    loadRecentIncomes()

    return () => {
      isMounted = false
    }
  }, [
    activeTab,
    incomeReloadKey,
    periodRange
  ])



  useEffect(() => {
    if (activeTab !== 'expenses') {
      return undefined
    }

    let isMounted = true

    const loadRecentExpenses =
        async () => {
          setExpenseLoading(true)
          setExpenseError('')

          try {
            const rows = await getPeriodRows(
              getExpensesPage,
              periodRange
            )

            if (!isMounted) {
              return
            }

            setExpenseRows(rows)
          } catch (error) {
            console.error(
              'Gider listesi alınamadı:',
              error
            )

            if (isMounted) {
              setExpenseError(
                error instanceof Error
                  ? error.message
                  : t('Gider listesi alınamadı.')
              )
            }
          } finally {
            if (isMounted) {
              setExpenseLoading(false)
            }
          }
        }

    loadRecentExpenses()

    return () => {
      isMounted = false
    }
  }, [
    activeTab,
    expenseReloadKey,
    periodRange
  ])



  useEffect(() => {
    let isMounted = true

    const loadTeacherEarnings =
      async () => {
        const cache = getFinanceOverviewCache()
        const cachedValue =
          cache.teacherSummaries
        const cacheAge =
          Date.now() -
          Number(
            cache.updatedAt
              ?.teacherSummaries || 0
          )
        const cacheIsFresh =
          Array.isArray(cachedValue) &&
          cacheAge <=
            FINANCE_CACHE_FRESH_MS

        setTeacherEarningsError('')

        if (Array.isArray(cachedValue)) {
          setTeacherSummaries(cachedValue)
          setTeacherEarningsLoading(false)
        } else {
          setTeacherEarningsLoading(true)
        }

        if (
          teacherEarningsReloadKey === 0 &&
          cacheIsFresh
        ) {
          return
        }

        try {
          const result =
            await getTeacherEarningsSummary()

          if (isMounted) {
            setTeacherSummaries(
              result
            )
          }
        } catch (error) {
          console.error(
            'Öğretmen hakedişleri alınamadı:',
            error
          )

          if (isMounted) {
            setTeacherEarningsError(
              error instanceof Error
                ? error.message
                : t('Öğretmen hakedişleri alınamadı.')
            )
          }
        } finally {
          if (isMounted) {
            setTeacherEarningsLoading(
              false
            )
          }
        }
      }

    loadTeacherEarnings()

    return () => {
      isMounted = false
    }
  }, [teacherEarningsReloadKey])


useEffect(() => {
    if (
      activeTab !==
      'teacher-payments'
    ) {
      return undefined
    }

    let isMounted = true

    const loadRecentTeacherPayments =
        async () => {
          setTeacherHistoryLoading(
            true
          )
          setTeacherHistoryError('')

          try {
            const rows = await getPeriodRows(
              getTeacherPaymentsPage,
              periodRange
            )

            if (!isMounted) {
              return
            }

            setTeacherHistoryRows(rows)
          } catch (error) {
            console.error(
              'Öğretmen ödeme geçmişi alınamadı:',
              error
            )

            if (isMounted) {
              setTeacherHistoryError(
                error instanceof Error
                  ? error.message
                  : t('Öğretmen ödeme geçmişi alınamadı.')
              )
            }
          } finally {
            if (isMounted) {
              setTeacherHistoryLoading(
                false
              )
            }
          }
        }

    loadRecentTeacherPayments()

    return () => {
      isMounted = false
    }
  }, [
    activeTab,
    teacherHistoryReloadKey,
    periodRange
  ])

  const [isSavingIncome, setIsSavingIncome] =
    useState(false)

  const [isSavingExpense, setIsSavingExpense] =
    useState(false)

  const [isSavingTeacherPayment, setIsSavingTeacherPayment] =
    useState(false)

  const [cancellingIncomeId, setCancellingIncomeId] =
    useState(null)

  const [
    cancellingTeacherPaymentId,
    setCancellingTeacherPaymentId
  ] = useState(null)

  const [cancellingExpenseId, setCancellingExpenseId] =
    useState(null)

  const [incomeForm, setIncomeForm] = useState({
    title: '',
    category: '',
    amount: '',
    date: today,
    paymentMethod: '',
    relatedParty: '',
    documentNumber: '',
    note: ''
  })

  const [expenseForm, setExpenseForm] = useState({
    title: '',
    category: '',
    amount: '',
    date: today,
    paymentMethod: '',
    payee: '',
    documentNumber: '',
    note: ''
  })

  const [teacherPaymentForm, setTeacherPaymentForm] = useState({
    teacherId: teacherPaymentRequest?.teacherId || '',
    amount: '',
    paymentDate: today,
    paymentMethod: '',
    referenceNumber: '',
    note: ''
  })

  /*
   * Finans ekranında birbirinden bağımsız üç taslak vardır:
   * ek gelir, gider ve öğretmen ödemesi.
   */
  const [incomeDraftDirty, setIncomeDraftDirty] =
    useState(false)

  const [expenseDraftDirty, setExpenseDraftDirty] =
    useState(false)

  const [
    teacherPaymentDraftDirty,
    setTeacherPaymentDraftDirty
  ] = useState(false)

  const hasFinanceDraftChanges =
    incomeDraftDirty ||
    expenseDraftDirty ||
    teacherPaymentDraftDirty

  const syncGlobalFinanceDirty = (
    nextIncomeDirty,
    nextExpenseDirty,
    nextTeacherPaymentDirty
  ) => {
    if (
      nextIncomeDirty ||
      nextExpenseDirty ||
      nextTeacherPaymentDirty
    ) {
      unsavedChanges?.markDirty?.()
      return
    }

    unsavedChanges?.markClean?.()
  }

  const updateIncomeDraftDirty = (isDirty) => {
    setIncomeDraftDirty(isDirty)
    syncGlobalFinanceDirty(
      isDirty,
      expenseDraftDirty,
      teacherPaymentDraftDirty
    )
  }

  const updateExpenseDraftDirty = (isDirty) => {
    setExpenseDraftDirty(isDirty)
    syncGlobalFinanceDirty(
      incomeDraftDirty,
      isDirty,
      teacherPaymentDraftDirty
    )
  }

  const updateTeacherPaymentDraftDirty = (
    isDirty
  ) => {
    setTeacherPaymentDraftDirty(isDirty)
    syncGlobalFinanceDirty(
      incomeDraftDirty,
      expenseDraftDirty,
      isDirty
    )
  }

  const runProtectedFinanceAction = (action) => {
    if (!hasFinanceDraftChanges) {
      action()
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(action)
      return
    }

    action()
  }

  const getTeacherName = (teacher) =>
    teacher?.fullName ??
    teacher?.name ??
    ''

  const getTeacherBranch = (teacher) =>
    teacher?.branch || '-'

  const filteredTeacherSummaries = teacherSummaries.filter(
    (summary) =>
      matchesSearchQuery(
        [
          getTeacherName(summary.teacher),
          getTeacherBranch(summary.teacher)
        ],
        teacherSearch
      )
  )

  // Seçili ayın tutarları; alınamadıysa null ("—" gösterilir)
  const getPeriodValue = (key) =>
    periodTotals ? periodTotals[key] : null

  const totalStudentIncome =
    getPeriodValue('studentIncome')

  const totalOtherIncome =
    getPeriodValue('otherIncome')

  const totalIncome =
    getPeriodValue('totalIncome')

  const totalInstitutionExpenses =
    getPeriodValue('institutionExpense')

  const totalTeacherEarning =
    getPeriodValue('teacherEarning')

  const totalTeacherPaid =
    getPeriodValue('teacherPaid')

  /*
   * Fazla ödenen öğretmenin eksi bakiyesi, diğer öğretmenlere olan
   * borcu düşürmesin diye yalnız alacaklı öğretmenler toplanır.
   */
  const totalTeacherRemaining =
    teacherSummaries.reduce(
      (total, summary) =>
        total +
        Math.max(
          0,
          Number(
            summary.remainingPayment || 0
          )
        ),
      0
    )

  const getTeacherEarningStatusInfo = (summary) => {
    const remaining = Number(summary?.remainingPayment || 0)

    if (remaining < 0) {
      return { label: t('Fazla Ödendi'), className: 'overpaid' }
    }

    if (
      Number(summary?.totalEarning || 0) > 0 &&
      remaining <= 0
    ) {
      return { label: t('Ödendi'), className: 'paid' }
    }

    if (Number(summary?.totalPaid || 0) > 0) {
      return { label: t('Kısmi Ödendi'), className: 'partial' }
    }

    return { label: t('Bekliyor'), className: 'pending' }
  }

  const totalCompletedLessonCount =
    getPeriodValue('teacherLessonCount')

  const totalStaffPaid =
    getPeriodValue('staffPaid')

  const totalExpense = periodTotals
    ? totalInstitutionExpenses +
      totalTeacherPaid +
      totalStaffPaid
    : null

  const netResult = periodTotals
    ? totalIncome - totalExpense
    : null

  const selectedTeacherSummary = teacherSummaries.find(
    (summary) =>
      String(summary.teacher.id) ===
      String(teacherPaymentForm.teacherId)
  )

  const selectedTeacherRemaining = Number(
    selectedTeacherSummary?.remainingPayment || 0
  )

  const teacherPaymentAmount = Number(
    teacherPaymentForm.amount || 0
  )

  const remainingAfterTeacherPayment = Math.max(
    0,
    selectedTeacherRemaining - teacherPaymentAmount
  )

  const resetIncomeForm = () =>
    setIncomeForm({
      title: '',
      category: '',
      amount: '',
      date: today,
      paymentMethod: '',
      relatedParty: '',
      documentNumber: '',
      note: ''
    })

  const resetExpenseForm = () =>
    setExpenseForm({
      title: '',
      category: '',
      amount: '',
      date: today,
      paymentMethod: '',
      payee: '',
      documentNumber: '',
      note: ''
    })

  const resetTeacherPaymentForm = () =>
    setTeacherPaymentForm({
      teacherId: '',
      amount: '',
      paymentDate: today,
      paymentMethod: '',
      referenceNumber: '',
      note: ''
    })

  const handleIncomeFormChange = (
    fieldName,
    value
  ) => {
    updateIncomeDraftDirty(true)

    setIncomeForm((current) => ({
      ...current,
      [fieldName]: value
    }))
  }

  const handleExpenseFormChange = (
    fieldName,
    value
  ) => {
    updateExpenseDraftDirty(true)

    setExpenseForm((current) => ({
      ...current,
      [fieldName]: value
    }))
  }

  const handleTeacherPaymentFormChange = (
    fieldName,
    value
  ) => {
    updateTeacherPaymentDraftDirty(true)

    setTeacherPaymentForm((current) => ({
      ...current,
      [fieldName]: value
    }))
  }

  const handleTeacherSelectionChange = (value) => {
    updateTeacherPaymentDraftDirty(true)

    setTeacherPaymentForm((current) => ({
      ...current,
      teacherId: value,
      amount: ''
    }))

    setShowTeacherLessonDetails(false)
  }

  const toggleTeacherLessonDetails =
    async () => {
      if (!selectedTeacherSummary) {
        return
      }

      if (showTeacherLessonDetails) {
        setShowTeacherLessonDetails(false)
        return
      }

      if (
        selectedTeacherSummary
          .completedLessons
          .length > 0
      ) {
        setShowTeacherLessonDetails(true)
        return
      }

      setTeacherLessonLoading(true)

      try {
        const lessonRows =
          await getTeacherEarningLessons(
            selectedTeacherSummary
              .teacher.id
          )

        setTeacherSummaries(
          (current) =>
            current.map(
              (summary) =>
                String(
                  summary.teacher.id
                ) ===
                String(
                  selectedTeacherSummary
                    .teacher.id
                )
                  ? {
                      ...summary,
                      completedLessons:
                        lessonRows
                    }
                  : summary
            )
        )

        setShowTeacherLessonDetails(true)
      } catch (error) {
        console.error(
          'Öğretmen hakediş dersleri alınamadı:',
          error
        )

        notify(
          error instanceof Error
            ? error.message
            : t('Öğretmen hakediş dersleri alınamadı.')
        )
      } finally {
        setTeacherLessonLoading(false)
      }
    }

  const applyRemainingTeacherPayment = () => {
    updateTeacherPaymentDraftDirty(true)

    setTeacherPaymentForm((current) => ({
      ...current,
      amount: String(selectedTeacherRemaining)
    }))
  }

  const performCloseIncomeForm = () => {
    resetIncomeForm()
    setShowIncomeForm(false)
    updateIncomeDraftDirty(false)
  }

  const closeIncomeForm = () => {
    if (!incomeDraftDirty) {
      performCloseIncomeForm()
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(
        performCloseIncomeForm
      )
      return
    }

    performCloseIncomeForm()
  }

  const toggleIncomeForm = () => {
    if (showIncomeForm) {
      closeIncomeForm()
      return
    }

    resetIncomeForm()
    updateIncomeDraftDirty(false)
    setShowIncomeForm(true)
  }

  const performCloseExpenseForm = () => {
    resetExpenseForm()
    setShowExpenseForm(false)
    updateExpenseDraftDirty(false)
  }

  const closeExpenseForm = () => {
    if (!expenseDraftDirty) {
      performCloseExpenseForm()
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(
        performCloseExpenseForm
      )
      return
    }

    performCloseExpenseForm()
  }

  const toggleExpenseForm = () => {
    if (showExpenseForm) {
      closeExpenseForm()
      return
    }

    resetExpenseForm()
    updateExpenseDraftDirty(false)
    setShowExpenseForm(true)
  }

  const performCloseTeacherPaymentForm = () => {
    resetTeacherPaymentForm()
    setShowTeacherPaymentForm(false)
    setShowTeacherLessonDetails(false)
    updateTeacherPaymentDraftDirty(false)
  }

  const closeTeacherPaymentForm = () => {
    if (!teacherPaymentDraftDirty) {
      performCloseTeacherPaymentForm()
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(
        performCloseTeacherPaymentForm
      )
      return
    }

    performCloseTeacherPaymentForm()
  }

  const toggleTeacherPaymentForm = () => {
    if (showTeacherPaymentForm) {
      closeTeacherPaymentForm()
      return
    }

    resetTeacherPaymentForm()
    updateTeacherPaymentDraftDirty(false)
    setShowTeacherLessonDetails(false)
    setShowTeacherPaymentForm(true)
  }

  const discardAllFinanceDrafts = () => {
    resetIncomeForm()
    resetExpenseForm()
    resetTeacherPaymentForm()

    setShowIncomeForm(false)
    setShowExpenseForm(false)
    setShowTeacherPaymentForm(false)
    setShowTeacherLessonDetails(false)

    setIncomeDraftDirty(false)
    setExpenseDraftDirty(false)
    setTeacherPaymentDraftDirty(false)
    unsavedChanges?.markClean?.()
  }

  const changeFinanceTab = (nextTab) => {
    if (nextTab === activeTab) {
      return
    }

    runProtectedFinanceAction(() => {
      discardAllFinanceDrafts()
      setActiveTab(nextTab)
    })
  }

  const saveIncome = async (event) => {
    event.preventDefault()

    if (isSavingIncome) {
      return
    }

    if (!incomeForm.title.trim()) {
      notify(t('Gelir başlığı zorunludur.'))
      return
    }

    if (!incomeForm.category) {
      notify(t('Gelir kategorisi seçiniz.'))
      return
    }

    const incomeAmount = Number(incomeForm.amount)

    if (!Number.isFinite(incomeAmount) || incomeAmount <= 0) {
      notify(t('Gelir tutarı 0’dan büyük olmalıdır.'))
      return
    }

    if (!incomeForm.date) {
      notify(t('Gelir tarihi seçiniz.'))
      return
    }

    setIsSavingIncome(true)

    try {
      await createOtherIncome({
        ...incomeForm,
        title: incomeForm.title.trim(),
        amount: incomeAmount,
        relatedParty: incomeForm.relatedParty.trim(),
        documentNumber: incomeForm.documentNumber.trim(),
        note: incomeForm.note.trim()
      })

      notify.success(t('Ek gelir kaydedildi.'))


      setIncomeReloadKey(
        (current) => current + 1
      )

      performCloseIncomeForm()
    } catch (error) {
      console.error(
        'Ek gelir kaydetme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Ek gelir kaydedilemedi.')
      )
    } finally {
      setIsSavingIncome(false)
    }
  }

  const saveExpense = async (event) => {
    event.preventDefault()

    if (isSavingExpense) {
      return
    }

    if (!expenseForm.title.trim()) {
      notify(t('Gider başlığı zorunludur.'))
      return
    }

    if (!expenseForm.category) {
      notify(t('Gider kategorisi seçiniz.'))
      return
    }

    const rawExpenseAmount = Number(expenseForm.amount)
    const expenseAmount = Number.isFinite(rawExpenseAmount)
      ? Math.round((rawExpenseAmount + Number.EPSILON) * 100) / 100
      : NaN

    if (!Number.isFinite(expenseAmount) || expenseAmount <= 0) {
      notify(t('Gider tutarı 0’dan büyük olmalıdır.'))
      return
    }

    if (!expenseForm.date) {
      notify(t('Gider tarihi seçiniz.'))
      return
    }

    setIsSavingExpense(true)

    try {
      const savedExpense = await createExpense({
        ...expenseForm,
        title: expenseForm.title.trim(),
        amount: expenseAmount,
        payee: expenseForm.payee.trim(),
        documentNumber: expenseForm.documentNumber.trim(),
        note: expenseForm.note.trim()
      })

      notify.success(t('Gider kaydedildi.'))


      /*
       * Kaydedilen gider seçili aya aitse listede hemen görünsün;
       * ardından liste ve dönem toplamları sunucudan yeniden okunur.
       */
      const savedExpenseDate =
        String(savedExpense.date || '').slice(0, 10)

      if (
        savedExpenseDate >= periodRange.startDate &&
        savedExpenseDate <= periodRange.endDate
      ) {
        setExpenseRows((current) => [
          savedExpense,
          ...current.filter(
            (expense) =>
              String(expense.id) !== String(savedExpense.id)
          )
        ])
      }

      setExpenseReloadKey(
        (current) => current + 1
      )

      performCloseExpenseForm()
    } catch (error) {
      console.error(
        'Gider kaydetme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Gider kaydedilemedi.')
      )
    } finally {
      setIsSavingExpense(false)
    }
  }

  const saveTeacherPayment = async (event) => {
    event.preventDefault()

    if (isSavingTeacherPayment) {
      return
    }

    if (!teacherPaymentForm.teacherId) {
      notify(t('Öğretmen seçiniz.'))
      return
    }

    const amount = Number(teacherPaymentForm.amount)

    if (!Number.isFinite(amount) || amount <= 0) {
      notify(t('Ödeme tutarı 0’dan büyük olmalıdır.'))
      return
    }

    if (selectedTeacherRemaining < 0) {
      notify(
        t('Bu öğretmene hakedişinden ₺{0} fazla ödenmiş. Yeni ödeme yapılamaz; fazla tutar sonraki derslerin hakedişinden düşülecektir.', formatPrice(
          Math.abs(selectedTeacherRemaining)
        ))
      )
      return
    }

    if (selectedTeacherRemaining === 0) {
      notify(t('Seçilen öğretmenin bekleyen hakedişi bulunmamaktadır.'))
      return
    }

    if (amount > selectedTeacherRemaining) {
      notify(
        t('Ödeme tutarı bekleyen hakediş olan ₺{0} tutarını aşamaz.', formatPrice(
          selectedTeacherRemaining
        ))
      )
      return
    }

    if (!teacherPaymentForm.paymentDate) {
      notify(t('Ödeme tarihi seçiniz.'))
      return
    }

    if (!teacherPaymentForm.paymentMethod) {
      notify(t('Ödeme yöntemi seçiniz.'))
      return
    }

    const teacher = teachers.find(
      (item) =>
        String(item.id) === String(teacherPaymentForm.teacherId)
    )

    if (!teacher) {
      notify(t('Seçilen öğretmen bulunamadı.'))
      return
    }

    setIsSavingTeacherPayment(true)

    try {
      await createTeacherPayment({
        teacherId: teacher.id,
        amount,
        paymentDate: teacherPaymentForm.paymentDate,
        paymentMethod: teacherPaymentForm.paymentMethod,
        referenceNumber:
          teacherPaymentForm.referenceNumber.trim(),
        note: teacherPaymentForm.note.trim()
      })

      notify.success(t('Öğretmen ödemesi kaydedildi.'))
      setTeacherHistoryReloadKey(
        (current) => current + 1
      )

      setTeacherEarningsReloadKey(
        (current) => current + 1
      )

      performCloseTeacherPaymentForm()
    } catch (error) {
      console.error(
        'Öğretmen ödemesi kaydetme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğretmen ödemesi kaydedilemedi.')
      )
    } finally {
      setIsSavingTeacherPayment(false)
    }
  }

  const cancelIncome = async (incomeId) => {
    if (
      String(cancellingIncomeId) ===
      String(incomeId)
    ) {
      return
    }

    if (!await confirmDialog(t('Bu ek gelir kaydını iptal etmek istediğinize emin misiniz?'))) {
      return
    }

    setCancellingIncomeId(incomeId)

    try {
      await cancelOtherIncome(incomeId)

      notify.success(t('Ek gelir kaydı iptal edildi.'))


      setIncomeReloadKey(
        (current) => current + 1
      )
    } catch (error) {
      console.error(
        'Ek gelir iptal etme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Ek gelir iptal edilemedi.')
      )
    } finally {
      setCancellingIncomeId(null)
    }
  }

  const cancelExpense = async (expenseId) => {
    if (
      String(cancellingExpenseId) ===
      String(expenseId)
    ) {
      return
    }

    if (!await confirmDialog(t('Bu gider kaydını iptal etmek istediğinize emin misiniz?'))) {
      return
    }

    setCancellingExpenseId(expenseId)

    try {
      await cancelExpenseFromDb(expenseId)

      notify.success(t('Gider kaydı iptal edildi.'))


      setExpenseReloadKey(
        (current) => current + 1
      )
    } catch (error) {
      console.error(
        'Gider iptal etme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Gider iptal edilemedi.')
      )
    } finally {
      setCancellingExpenseId(null)
    }
  }

  // Yanlış girilen öğretmen ödemesi iptal edilir; hakediş yeniden hesaplanır
  const cancelTeacherPayment = async (payment) => {
    if (
      String(cancellingTeacherPaymentId) ===
      String(payment.id)
    ) {
      return
    }

    if (
      !await confirmDialog(
        t('{0} için girilen ₺{1} tutarındaki öğretmen ödemesi iptal edilecek. Devam edilsin mi?', payment.teacherName, formatPrice(payment.amount))
      )
    ) {
      return
    }

    setCancellingTeacherPaymentId(payment.id)

    try {
      await cancelTeacherPaymentFromDb(payment.id)

      notify.success(t('Öğretmen ödemesi iptal edildi.'))

      setTeacherHistoryReloadKey(
        (current) => current + 1
      )

      setTeacherEarningsReloadKey(
        (current) => current + 1
      )
    } catch (error) {
      console.error(
        'Öğretmen ödemesi iptal hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğretmen ödemesi iptal edilemedi.')
      )
    } finally {
      setCancellingTeacherPaymentId(null)
    }
  }

  const financeSummaryLoading =
    periodTotalsLoading

  const renderValueSkeleton = (
    width = '5.5rem'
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

  const renderCurrencyValue = (
    value,
    isLoading = financeSummaryLoading
  ) =>
    isLoading
      ? renderValueSkeleton('5.8rem')
      : value === null
        ? '—'
        : `₺${formatPrice(value)}`

  const renderCountValue = (
    value,
    isLoading = financeSummaryLoading
  ) =>
    isLoading
      ? renderValueSkeleton('2.8rem')
      : value === null
        ? '—'
        : value

  const renderTopMetrics = () => (
    <section className="finance-metric-grid">
      <div className="finance-metric-card income">
        <span>{t('{0} Geliri', periodLabel)}</span>
        <strong>{renderCurrencyValue(totalIncome)}</strong>
        <small>
          {t('Öğrenci tahsilatları ve diğer gelirler.')}
        </small>
      </div>

      <div className="finance-metric-card expense">
        <span>{t('{0} Gideri', periodLabel)}</span>
        <strong>{renderCurrencyValue(totalExpense)}</strong>
        <small>{t('Kurum giderleri, öğretmen ve personel ödemeleri.')}</small>
      </div>

      <div className="finance-metric-card net">
        <span>{t('{0} Net Sonuç', periodLabel)}</span>
        <strong>{renderCurrencyValue(netResult)}</strong>
        <small>{t('Ayın geliri − ayın gideri')}</small>
      </div>

      <div className="finance-metric-card teacher">
        <span>{t('Bekleyen Öğretmen Hakedişi')}</span>
        <strong>
          {renderCurrencyValue(
            totalTeacherRemaining,
            teacherEarningsLoading
          )}
        </strong>
        <small>{t('Güncel toplam borç; seçili aya bağlı değildir.')}</small>
      </div>
    </section>
  )

  const renderOverview = () => (
    <div className="finance-overview-layout">
      <section className="finance-overview-card">
        <div className="finance-section-heading">
          <div>
            <h2>{t('Gelir Özeti')}</h2>
            <p>{t('{0} — kuruma giren tutarların kaynak dağılımı', periodLabel)}</p>
          </div>
        </div>

        <div className="finance-summary-row">
          <span>{t('Öğrenci Tahsilatları')}</span>
          <strong>
            {renderCurrencyValue(totalStudentIncome)}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Diğer Gelirler')}</span>
          <strong>
            {renderCurrencyValue(totalOtherIncome)}
          </strong>
        </div>

        <div className="finance-summary-row total">
          <span>{t('Toplam Gelir')}</span>
          <strong>{renderCurrencyValue(totalIncome)}</strong>
        </div>
      </section>

      <section className="finance-overview-card">
        <div className="finance-section-heading">
          <div>
            <h2>{t('Gider Özeti')}</h2>
            <p>{t('{0} — gerçekleşen kurum, öğretmen ve personel ödemeleri', periodLabel)}</p>
          </div>
        </div>

        <div className="finance-summary-row">
          <span>{t('Kurum Giderleri')}</span>
          <strong>
            {renderCurrencyValue(totalInstitutionExpenses)}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Öğretmenlere Ödenen')}</span>
          <strong>
            {renderCurrencyValue(totalTeacherPaid)}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Personele Ödenen')}</span>
          <strong>
            {renderCurrencyValue(totalStaffPaid)}
          </strong>
        </div>

        <div className="finance-summary-row total">
          <span>{t('Toplam Gider')}</span>
          <strong>{renderCurrencyValue(totalExpense)}</strong>
        </div>
      </section>

      <section className="finance-overview-card finance-overview-wide">
        <div className="finance-section-heading">
          <div>
            <h2>{t('Öğretmen Hakediş Durumu')}</h2>
            <p>
              {t('{0} içinde yapılan derslerden oluşan ve o ay ödenen hakedişler. Bekleyen hakediş güncel toplam borçtur.', periodLabel)}
            </p>
          </div>
        </div>

        <div className="finance-teacher-summary-grid">
          <div className="finance-teacher-summary-item">
            <span>{t('{0} Oluşan Hakediş', periodLabel)}</span>
            <strong>
              {renderCurrencyValue(totalTeacherEarning)}
            </strong>
          </div>

          <div className="finance-teacher-summary-item paid">
            <span>{t('{0} Ödenen', periodLabel)}</span>
            <strong>
              {renderCurrencyValue(totalTeacherPaid)}
            </strong>
          </div>

          <div className="finance-teacher-summary-item pending">
            <span>{t('Bekleyen Hakediş (Güncel)')}</span>
            <strong>
              {renderCurrencyValue(
                totalTeacherRemaining,
                teacherEarningsLoading
              )}
            </strong>
          </div>

          <div className="finance-teacher-summary-item lessons">
            <span>{t('{0} Yapılan Ders', periodLabel)}</span>
            <strong>
              {renderCountValue(totalCompletedLessonCount)}
            </strong>
          </div>
        </div>
      </section>
    </div>
  )

  const renderIncomes = () => (
    <section className="finance-table-card">
      <div className="finance-section-heading">
        <div>
          <h2>{t('Gelirler')}</h2>
          <p>
            {t('Öğrenci tahsilatları otomatik olarak, diğer gelirler manuel olarak listelenir.')}
          </p>
        </div>

        <button
          type="button"
          className="finance-primary-button"
          onClick={toggleIncomeForm}
        >
          {t('+ Ek Gelir Ekle')}
        </button>
      </div>

      {showIncomeForm && (
        <FormModal
          eyebrow={t('Gelirler')}
          title={t('Yeni Ek Gelir')}
          description={t('Öğrenci tahsilatı dışındaki gelirleri kaydedin.')}
          onClose={closeIncomeForm}
          closeDisabled={isSavingIncome}
        >
          <form className="finance-entry-form form-modal-content" onSubmit={saveIncome}>

            <div className="form-grid">
              <div className="form-group">
                <label>
                  {t('Gelir Başlığı')}{' '}<RequiredStar />
                </label>
                <input
                  name="title"
                  value={incomeForm.title}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'title',
                      event.target.value
                    )
                  }
                  placeholder={t('Örn: Yaz atölyesi geliri')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Kategori')}{' '}<RequiredStar />
                </label>
                <select
                  value={incomeForm.category}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'category',
                      event.target.value
                    )
                  }
                >
                  <option value="">{t('Kategori seçiniz')}</option>
                  {incomeCategories.map((category) => (
                    <option key={category} value={category}>
                      {t(category)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Tutar')}{' '}<RequiredStar />
                </label>
                <input
                  type="number"
                  value={incomeForm.amount}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'amount',
                      event.target.value
                    )
                  }
                  min="0.01"
                  step="0.01"
                  placeholder={t('Örn: 5000')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Tarih')}{' '}<RequiredStar />
                </label>
                <input
                  type="date"
                  value={incomeForm.date}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'date',
                      event.target.value
                    )
                  }
                />
              </div>

              <div className="form-group">
                <label>{t('Ödeme Yöntemi')}</label>
                <select
                  value={incomeForm.paymentMethod}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'paymentMethod',
                      event.target.value
                    )
                  }
                >
                  <option value="">{t('Seçiniz')}</option>
                  {paymentMethods.map((method) => (
                    <option key={method} value={method}>
                      {t(method)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>{t('İlgili Kişi / Kurum')}</label>
                <input
                  value={incomeForm.relatedParty}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'relatedParty',
                      event.target.value
                    )
                  }
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group">
                <label>{t('Dekont / Belge Numarası')}</label>
                <input
                  value={incomeForm.documentNumber}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'documentNumber',
                      event.target.value
                    )
                  }
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group full-width">
                <label>{t('Not')}</label>
                <textarea
                  value={incomeForm.note}
                  onChange={(event) =>
                    handleIncomeFormChange(
                      'note',
                      event.target.value
                    )
                  }
                  placeholder={t('Gelirle ilgili açıklama')}
                />
              </div>
            </div>

            <div className="form-actions finance-form-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={closeIncomeForm}
              >
                {tc('düğme', 'İptal')}
              </button>
              <button
                type="submit"
                className="save-button"
                disabled={isSavingIncome}
              >
                {isSavingIncome
                  ? t('Kaydediliyor...')
                  : t('Geliri Kaydet')}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {t('{0} gelirleri ({1} kayıt). Diğer dönemler ve ayrıntılı filtreler için Gelir-Gider raporunu kullanın.', periodLabel, incomeLoading ? '…' : incomeRows.length)}
            </p>

            <RecentRecordsReportLink
              reportId="income-expense"
              onOpenReport={onOpenReport}
            />
          </div>

          <div className="finance-table-wrapper">
            <table className="lesson-table finance-table finance-income-table">
              <thead>
                <tr>
                  <th>{t('Tarih')}</th>
                  <th>{t('Gelir Başlığı')}</th>
                  <th>{t('Kategori')}</th>
                  <th>{t('Kaynak')}</th>
                  <th>{t('İlgili Kişi / Kurum')}</th>
                  <th>{t('Ödeme Yöntemi')}</th>
                  <th>{t('Tutar')}</th>
                  <th>{t('İşlem')}</th>
                </tr>
              </thead>
              <tbody>
                {incomeLoading ? (
                  <tr>
                    <td colSpan="8" className="empty-table">
                      {t('Gelir kayıtları yükleniyor...')}
                    </td>
                  </tr>
                ) : incomeError ? (
                  <tr>
                    <td colSpan="8" className="empty-table">
                      {incomeError}
                    </td>
                  </tr>
                ) : incomeRows.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="empty-table">
                      {t('Bu dönemde gelir kaydı bulunmamaktadır.')}
                    </td>
                  </tr>
                ) : (
                  incomeRows.map((income) => (
                    <tr key={income.id}>
                      <td>{formatDate(income.date)}</td>
                      <td>{income.title}</td>
                      <td>{t(income.category)}</td>
                      <td>
                        <span
                          className={
                            income.sourceType ===
                            'student-payment'
                              ? 'finance-source-badge automatic'
                              : 'finance-source-badge manual'
                          }
                        >
                          {t(income.sourceLabel)}
                        </span>
                      </td>
                      <td>{income.relatedParty || '-'}</td>
                      <td>{t(income.paymentMethod) || '-'}</td>
                      <td>₺{formatPrice(income.amount)}</td>
                      <td>
                        {income.sourceType ===
                        'student-payment' ? (
                          <span className="finance-readonly-label">
                            {t('Tahsilatlardan gelir')}
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="cancel-mini-button"
                            onClick={() =>
                              cancelIncome(income.sourceId)
                            }
                            disabled={
                              String(cancellingIncomeId) ===
                              String(income.sourceId)
                            }
                          >
                            {String(cancellingIncomeId) ===
                            String(income.sourceId)
                              ? t('İptal Ediliyor...')
                              : t('İptal Et')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
      </>

    </section>
  )

  const renderExpenses = () => (
    <section className="finance-table-card">
      <div className="finance-section-heading">
        <div>
          <h2>{t('Giderler')}</h2>
          <p>{t('Kuruma ait harcamaları kategori bazlı kaydedin ve takip edin.')}</p>
        </div>

        <button
          type="button"
          className="finance-primary-button"
          onClick={toggleExpenseForm}
        >
          {t('+ Gider Ekle')}
        </button>
      </div>

      {showExpenseForm && (
        <FormModal
          eyebrow={t('Giderler')}
          title={t('Yeni Gider')}
          description={t('Kuruma ait gerçekleşen bir harcamayı kaydedin.')}
          onClose={closeExpenseForm}
          closeDisabled={isSavingExpense}
        >
          <form className="finance-entry-form form-modal-content" onSubmit={saveExpense}>

            <div className="form-grid">
              <div className="form-group">
                <label>
                  {t('Gider Başlığı')}{' '}<RequiredStar />
                </label>
                <input
                  value={expenseForm.title}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'title',
                      event.target.value
                    )
                  }
                  placeholder={t('Örn: Temmuz elektrik faturası')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Kategori')}{' '}<RequiredStar />
                </label>
                <select
                  value={expenseForm.category}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'category',
                      event.target.value
                    )
                  }
                >
                  <option value="">{t('Kategori seçiniz')}</option>
                  {expenseCategories.map((category) => (
                    <option key={category} value={category}>
                      {t(category)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Tutar')}{' '}<RequiredStar />
                </label>
                <input
                  type="number"
                  value={expenseForm.amount}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'amount',
                      event.target.value
                    )
                  }
                  min="0.01"
                  step="0.01"
                  placeholder={t('Örn: 1500')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Tarih')}{' '}<RequiredStar />
                </label>
                <input
                  type="date"
                  value={expenseForm.date}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'date',
                      event.target.value
                    )
                  }
                />
              </div>

              <div className="form-group">
                <label>{t('Ödeme Yöntemi')}</label>
                <select
                  value={expenseForm.paymentMethod}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'paymentMethod',
                      event.target.value
                    )
                  }
                >
                  <option value="">{t('Seçiniz')}</option>
                  {paymentMethods.map((method) => (
                    <option key={method} value={method}>
                      {t(method)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>{t('Ödenen Kişi / Firma')}</label>
                <input
                  value={expenseForm.payee}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'payee',
                      event.target.value
                    )
                  }
                  placeholder={t('Örn: Elektrik firması')}
                />
              </div>

              <div className="form-group">
                <label>{t('Fatura / Belge Numarası')}</label>
                <input
                  value={expenseForm.documentNumber}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'documentNumber',
                      event.target.value
                    )
                  }
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group full-width">
                <label>{t('Not')}</label>
                <textarea
                  value={expenseForm.note}
                  onChange={(event) =>
                    handleExpenseFormChange(
                      'note',
                      event.target.value
                    )
                  }
                  placeholder={t('Giderle ilgili açıklama')}
                />
              </div>
            </div>

            <div className="form-actions finance-form-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={closeExpenseForm}
              >
                {tc('düğme', 'İptal')}
              </button>
              <button
                type="submit"
                className="save-button"
                disabled={isSavingExpense}
              >
                {isSavingExpense
                  ? t('Kaydediliyor...')
                  : t('Gideri Kaydet')}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {t('{0} giderleri ({1} kayıt). Diğer dönemler ve ayrıntılı filtreler için Gelir-Gider raporunu kullanın.', periodLabel, expenseLoading ? '…' : expenseRows.length)}
            </p>

            <RecentRecordsReportLink
              reportId="income-expense"
              onOpenReport={onOpenReport}
            />
          </div>

          <div className="finance-table-wrapper">
            <table className="lesson-table finance-table finance-expense-table">
              <thead>
                <tr>
                  <th>{t('Tarih')}</th>
                  <th>{t('Gider Başlığı')}</th>
                  <th>{t('Kategori')}</th>
                  <th>{t('Ödenen Kişi / Firma')}</th>
                  <th>{t('Ödeme Yöntemi')}</th>
                  <th>{t('Belge No')}</th>
                  <th>{t('Tutar')}</th>
                  <th>{t('İşlem')}</th>
                </tr>
              </thead>
              <tbody>
                {expenseLoading ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {t('Gider kayıtları yükleniyor...')}
                    </td>
                  </tr>
                ) : expenseError ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {expenseError}
                    </td>
                  </tr>
                ) : expenseRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan="8"
                      className="empty-table"
                    >
                      {t('Bu dönemde gider kaydı bulunmamaktadır.')}
                    </td>
                  </tr>
                ) : (
                  expenseRows.map(
                    (expense) => (
                      <tr key={expense.id}>
                        <td>
                          {formatDate(
                            expense.date
                          )}
                        </td>
                        <td>
                          {expense.title}
                        </td>
                        <td>
                          {t(expense.category)}
                        </td>
                        <td>
                          {expense.payee || '-'}
                        </td>
                        <td>
                          {t(expense.paymentMethod) ||
                            '-'}
                        </td>
                        <td>
                          {expense.documentNumber ||
                            '-'}
                        </td>
                        <td>
                          ₺
                          {formatPrice(
                            expense.amount
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="cancel-mini-button"
                            onClick={() =>
                              cancelExpense(
                                expense.id
                              )
                            }
                            disabled={
                              String(
                                cancellingExpenseId
                              ) ===
                              String(expense.id)
                            }
                          >
                            {String(
                              cancellingExpenseId
                            ) ===
                            String(expense.id)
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

  const renderTeacherPayments = () => (
    <>
      <section className="finance-teacher-metric-grid">
        <div className="finance-teacher-metric-card">
          <span>{t('{0} Oluşan Hakediş', periodLabel)}</span>
          <strong>
            {renderCurrencyValue(totalTeacherEarning)}
          </strong>
        </div>

        <div className="finance-teacher-metric-card paid">
          <span>{t('{0} Ödenen', periodLabel)}</span>
          <strong>
            {renderCurrencyValue(totalTeacherPaid)}
          </strong>
        </div>

        <div className="finance-teacher-metric-card pending">
          <span>{t('Bekleyen Hakediş (Güncel)')}</span>
          <strong>
            {renderCurrencyValue(
              totalTeacherRemaining,
              teacherEarningsLoading
            )}
          </strong>
        </div>

        <div className="finance-teacher-metric-card lessons">
          <span>{t('{0} Yapılan Ders', periodLabel)}</span>
          <strong>
            {renderCountValue(totalCompletedLessonCount)}
          </strong>
        </div>
      </section>

      <section className="finance-table-card finance-teacher-current-card">
        <div className="finance-section-heading">
          <div>
            <span className="finance-section-kicker">
              {t('Güncel Durum')}
            </span>
            <h2>{t('Öğretmen Hakediş Durumu')}</h2>
            <p>
              {t('Yapılan derslere göre oluşan toplam hakedişleri, ödenen ve bekleyen tutarları görüntüleyin.')}
            </p>
          </div>

          <button
            type="button"
            className="finance-primary-button"
            onClick={toggleTeacherPaymentForm}
          >
            {t('+ Öğretmen Ödemesi Yap')}
          </button>
        </div>

        {showTeacherPaymentForm && (
          <FormModal
            eyebrow={t('Öğretmen Ödemeleri')}
            title={t('Yeni Öğretmen Ödemesi')}
            description={t('Öğretmeni seçin; hakediş bilgileri sistem tarafından otomatik gösterilir.')}
            onClose={closeTeacherPaymentForm}
            closeDisabled={isSavingTeacherPayment}
            size="large"
          >
            <form className="finance-entry-form form-modal-content" onSubmit={saveTeacherPayment}>

              <div className="form-grid">
                <div className="form-group full-width">
                  <label>
                    {t('Öğretmen')}{' '}<RequiredStar />
                  </label>
                  <select
                    value={teacherPaymentForm.teacherId}
                    onChange={(event) =>
                      handleTeacherSelectionChange(
                        event.target.value
                      )
                    }
                  >
                    <option value="">{t('Öğretmen seçiniz')}</option>
                    {teachers.map((teacher) => {
                      const summary = teacherSummaries.find(
                        (item) =>
                          String(item.teacher.id) === String(teacher.id)
                      )

                      return (
                        <option key={teacher.id} value={teacher.id}>
                          {getTeacherName(teacher)}
                          {getTeacherBranch(teacher) !== '-'
                            ? ` - ${getTeacherBranch(teacher)}`
                            : ''}
                          {Number(summary?.remainingPayment || 0) < 0
                            ? t(' — Fazla ödeme ₺{0}', formatPrice(
                                Math.abs(summary.remainingPayment)
                              ))
                            : t(' — Bekleyen ₺{0}', formatPrice(
                                summary?.remainingPayment || 0
                              ))}
                        </option>
                      )
                    })}
                  </select>
                </div>
              </div>

              {teachers.length === 0 && (
                <div className="finance-empty-warning">
                  {t('Öğretmen listesi boş. App.jsx içinde Finance bileşenine {0} gönderildiğinden emin olun.', 'teachers={teachers}')}
                </div>
              )}

              {selectedTeacherSummary && (
                <div className="teacher-payment-summary">
                  <div className="teacher-payment-summary-head">
                    <div>
                      <span>{t('Hakediş Özeti')}</span>
                      <h4>{getTeacherName(selectedTeacherSummary.teacher)}</h4>
                      <p>
                        {getTeacherBranch(selectedTeacherSummary.teacher)}
                        {' · %'}
                        {t('{0} hakediş', selectedTeacherSummary.commissionRate)}
                      </p>
                    </div>

                    <span
                      className={`finance-status ${
                        getTeacherEarningStatusInfo(selectedTeacherSummary)
                          .className
                      }`}
                    >
                      {getTeacherEarningStatusInfo(selectedTeacherSummary)
                        .label}
                    </span>
                  </div>

                  <div className="teacher-payment-summary-grid compact">
                    <div className="teacher-payment-summary-item">
                      <small>{t('Toplam Hakediş')}</small>
                      <strong>
                        ₺{formatPrice(selectedTeacherSummary.totalEarning)}
                      </strong>
                    </div>

                    <div className="teacher-payment-summary-item paid">
                      <small>{t('Daha Önce Ödenen')}</small>
                      <strong>
                        ₺{formatPrice(selectedTeacherSummary.totalPaid)}
                      </strong>
                    </div>

                    {selectedTeacherSummary.remainingPayment < 0 ? (
                      <div className="teacher-payment-summary-item overpaid">
                        <small>{t('Fazla Ödeme')}</small>
                        <strong>
                          -₺{formatPrice(
                            Math.abs(selectedTeacherSummary.remainingPayment)
                          )}
                        </strong>
                      </div>
                    ) : (
                      <div className="teacher-payment-summary-item pending">
                        <small>{t('Kalan Hakediş')}</small>
                        <strong>
                          ₺{formatPrice(selectedTeacherSummary.remainingPayment)}
                        </strong>
                      </div>
                    )}
                  </div>

                  <div className="teacher-payment-summary-footer">
                    <span>
                      {t('{0} hakedişe esas yapılan ders', selectedTeacherSummary.completedLessonCount)}
                    </span>

                    {selectedTeacherSummary.completedLessons.length > 0 && (
                      <button
                        type="button"
                        className="teacher-package-toggle"
                              disabled={
                                teacherLessonLoading
                              }
                        onClick={
                                toggleTeacherLessonDetails
                              }
                      >
                        {showTeacherLessonDetails
                          ? t('Ders Detaylarını Gizle')
                          : t('Ders Detaylarını Görüntüle')}
                      </button>
                    )}
                  </div>

                  {showTeacherLessonDetails &&
                    selectedTeacherSummary.completedLessons.length > 0 && (
                      <div className="teacher-package-list">
                        <div className="teacher-package-list-grid">
                          {selectedTeacherSummary.completedLessons.map(
                            (lessonRecord) => (
                              <div
                                className="teacher-package-list-item"
                                key={lessonRecord.earningRecordId}
                              >
                                <div>
                                  <strong>
                                    {lessonRecord.instrument ||
                                      lessonRecord.packageName}
                                  </strong>
                                  <small>
                                    {lessonRecord.studentName}
                                    {' · '}
                                    {lessonRecord.packageName}
                                    {lessonRecord.lessonDate
                                      ? ` · ${formatDate(
                                          String(
                                            lessonRecord.lessonDate
                                          ).slice(0, 10)
                                        )}`
                                      : lessonRecord.day
                                        ? ` · ${lessonRecord.day}`
                                        : ''}
                                    {lessonRecord.time
                                      ? ` ${lessonRecord.time}`
                                      : ''}
                                  </small>
                                </div>

                                <div className="teacher-package-amounts">
                                  <span>
                                    {t('Ders bedeli: ₺{0}', formatPrice(
                                      lessonRecord.unitPrice
                                    ))}
                                  </span>
                                  <span>
                                    {t('Öğretmen hakedişi: ₺{0}', formatPrice(
                                      lessonRecord.teacherEarning
                                    ))}
                                  </span>
                                </div>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}

                  {selectedTeacherSummary.completedLessons.length === 0 && (
                    <div className="finance-empty-warning compact">
                      {t('Bu öğretmenin henüz "Yapıldı" veya "Telafi yapıldı" durumunda bir dersi bulunmamaktadır.')}
                    </div>
                  )}
                </div>
              )}

              <div className="form-grid teacher-payment-entry-grid">
                <div className="form-group finance-payment-amount-group">
                  <label>
                    {t('Ödenen Tutar')}{' '}<RequiredStar />
                  </label>

                  <input
                    type="number"
                    value={teacherPaymentForm.amount}
                    onChange={(event) =>
                      handleTeacherPaymentFormChange(
                        'amount',
                        event.target.value
                      )
                    }
                    min="0.01"
                    max={selectedTeacherRemaining || undefined}
                    step="0.01"
                    placeholder={t('Örn: 2500')}
                    disabled={!selectedTeacherSummary}
                  />

                  {selectedTeacherSummary && (
                    <div className="finance-payment-quick-row">
                      <small className="finance-payment-remaining-note">
                        {teacherPaymentAmount > 0
                          ? t('Bu ödeme sonrasında kalan hakediş: ₺{0}', formatPrice(
                              remainingAfterTeacherPayment
                            ))
                          : t('Kaydedilebilecek en yüksek tutar: ₺{0}', formatPrice(
                              selectedTeacherRemaining
                            ))}
                      </small>

                      {selectedTeacherRemaining > 0 && (
                        <button
                          type="button"
                          className="finance-fill-remaining-button"
                          onClick={
                            applyRemainingTeacherPayment
                          }
                        >
                          {t('Kalan Tutarı Uygula')}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label>
                    {t('Ödeme Tarihi')}{' '}<RequiredStar />
                  </label>
                  <input
                    type="date"
                    value={teacherPaymentForm.paymentDate}
                    onChange={(event) =>
                      handleTeacherPaymentFormChange(
                        'paymentDate',
                        event.target.value
                      )
                    }
                  />
                </div>

                <div className="form-group">
                  <label>
                    {t('Ödeme Yöntemi')}{' '}<RequiredStar />
                  </label>
                  <select
                    value={teacherPaymentForm.paymentMethod}
                    onChange={(event) =>
                      handleTeacherPaymentFormChange(
                        'paymentMethod',
                        event.target.value
                      )
                    }
                  >
                    <option value="">{t('Seçiniz')}</option>
                    {paymentMethods
                      .filter((method) => method !== 'Kredi Kartı')
                      .map((method) => (
                        <option key={method} value={method}>
                          {t(method)}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>{t('İşlem / Dekont Numarası')}</label>
                  <input
                    value={teacherPaymentForm.referenceNumber}
                    onChange={(event) =>
                      handleTeacherPaymentFormChange(
                        'referenceNumber',
                        event.target.value
                      )
                    }
                    placeholder={t('İsteğe bağlı')}
                  />
                </div>

                <div className="form-group full-width">
                  <label>{t('Not')}</label>
                  <textarea
                    value={teacherPaymentForm.note}
                    onChange={(event) =>
                      handleTeacherPaymentFormChange(
                        'note',
                        event.target.value
                      )
                    }
                    placeholder={t('Öğretmen ödemesiyle ilgili açıklama')}
                  />
                </div>
              </div>

              <div className="form-actions finance-form-actions">
                <button
                  type="button"
                  className="cancel-button"
                  onClick={closeTeacherPaymentForm}
                >
                  {tc('düğme', 'İptal')}
                </button>
                <button
                  type="submit"
                  className="save-button"
                  disabled={
                    !selectedTeacherSummary ||
                    selectedTeacherRemaining <= 0 ||
                    isSavingTeacherPayment
                  }
                >
                  {isSavingTeacherPayment
                    ? t('Kaydediliyor...')
                    : t('Ödemeyi Kaydet')}
                </button>
              </div>
            </form>
          </FormModal>
        )}

        <div className="finance-subsection-heading">
          <div>
            <h3>{t('Güncel Hakediş Özeti')}</h3>
            <p>
              {t('Her öğretmenin mevcut hakediş ve ödeme durumunu toplu olarak inceleyin.')}
            </p>
          </div>
        </div>

        <div className="finance-list-controls">
          <div className="finance-search-box">
            <label>{t('Öğretmen Ara')}</label>
            <input
              value={teacherSearch}
              onChange={(event) => setTeacherSearch(event.target.value)}
              placeholder={t('Öğretmen adı veya branş ara')}
            />
          </div>
          <span className="finance-record-count">
            {t('{0} öğretmen', filteredTeacherSummaries.length)}
          </span>
        </div>

        <div className="finance-table-wrapper">
          <table className="lesson-table finance-table finance-teacher-earnings-table">
            <thead>
              <tr>
                <th>{t('Öğretmen')}</th>
                <th>{t('Branş')}</th>
                <th>{t('Hakediş Oranı')}</th>
                <th>{t('Yapılan Ders')}</th>
                <th>{t('Ders Tutarı')}</th>
                <th>{t('Toplam Hakediş')}</th>
                <th>{t('Ödenen')}</th>
                <th>{t('Bekleyen')}</th>
                <th>{t('Durum')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredTeacherSummaries.length === 0 ? (
                <tr>
                  <td colSpan="9" className="empty-table">
                    {t('Öğretmen hakediş kaydı bulunmamaktadır.')}
                  </td>
                </tr>
              ) : (
                filteredTeacherSummaries.map((summary) => {
                  const {
                    label: status,
                    className: statusClass
                  } = getTeacherEarningStatusInfo(summary)

                  return (
                    <tr key={summary.teacher.id}>
                      <td>{getTeacherName(summary.teacher)}</td>
                      <td>{getTeacherBranch(summary.teacher)}</td>
                      <td>%{summary.commissionRate}</td>
                      <td>{summary.completedLessonCount}</td>
                      <td>₺{formatPrice(summary.totalLessonAmount)}</td>
                      <td>₺{formatPrice(summary.totalEarning)}</td>
                      <td>₺{formatPrice(summary.totalPaid)}</td>
                      <td
                        className={
                          summary.remainingPayment < 0
                            ? 'finance-overpaid-amount'
                            : undefined
                        }
                      >
                        {summary.remainingPayment < 0
                          ? `-₺${formatPrice(
                              Math.abs(summary.remainingPayment)
                            )}`
                          : `₺${formatPrice(summary.remainingPayment)}`}
                      </td>
                      <td>
                        <span className={`finance-status ${statusClass}`}>
                          {t(status)}
                        </span>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        </section>

      <>
          <section className="finance-table-card finance-payment-history finance-teacher-history-card">
              <div className="finance-section-heading finance-history-heading">
                <div>
                  <span className="finance-section-kicker">
                    {t('İşlem Geçmişi')}
                  </span>
                  <h2>{t('{0} Öğretmen Ödemeleri', periodLabel)}</h2>
                  <p>
                    {t('Seçili ayda yapılan öğretmen ödemeleri. Diğer dönemler için Öğretmen Ödemeleri raporunu kullanın.')}
                  </p>
                </div>

                <RecentRecordsReportLink
                  reportId="teacher-payments"
                  onOpenReport={onOpenReport}
                />
              </div>

              <div className="finance-table-wrapper">
                <table className="lesson-table finance-table finance-teacher-history-table">
                  <thead>
                    <tr>
                      <th>{t('Tarih')}</th>
                      <th>{t('Öğretmen')}</th>
                      <th>{t('Ödeme Yöntemi')}</th>
                      <th>{t('Dekont No')}</th>
                      <th>{t('Tutar')}</th>
                      <th>{t('İşlem')}</th>
                    </tr>
                  </thead>

                  <tbody>
                    {teacherHistoryLoading ? (
                      <tr>
                        <td
                          colSpan="6"
                          className="empty-table"
                        >
                          {t('Öğretmen ödeme geçmişi yükleniyor...')}
                        </td>
                      </tr>
                    ) : teacherHistoryError ? (
                      <tr>
                        <td
                          colSpan="6"
                          className="empty-table"
                        >
                          {teacherHistoryError}
                        </td>
                      </tr>
                    ) : teacherHistoryRows.length ===
                      0 ? (
                      <tr>
                        <td
                          colSpan="6"
                          className="empty-table"
                        >
                          {t('Bu dönemde öğretmen ödemesi bulunmamaktadır.')}
                        </td>
                      </tr>
                    ) : (
                      teacherHistoryRows.map(
                        (payment) => (
                          <tr key={payment.id}>
                            <td>
                              {formatDate(
                                payment.paymentDate
                              )}
                            </td>
                            <td>
                              {payment.teacherName}
                            </td>
                            <td>
                              {t(payment.paymentMethod) ||
                                '-'}
                            </td>
                            <td>
                              {payment.referenceNumber ||
                                '-'}
                            </td>
                            <td>
                              ₺
                              {formatPrice(
                                payment.amount
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="cancel-mini-button"
                                onClick={() =>
                                  cancelTeacherPayment(payment)
                                }
                                disabled={
                                  String(cancellingTeacherPaymentId) ===
                                  String(payment.id)
                                }
                              >
                                {String(cancellingTeacherPaymentId) ===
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

          </section>
      </>
    </>
  )

  return (
    <div className="dashboard-shell">
      <section className="page-card finance-page-header">
        <div>
          <span className="page-badge">{t('Finans Yönetimi')}</span>
          <h1>{t('Finans')}</h1>
          <p>
            {t('Öğrenci tahsilatlarını, ek gelirleri, kurum giderlerini, öğretmen ve personel ödemelerini tek alandan takip edin.')}
          </p>
        </div>

        <div
          className="finance-period-picker"
          role="group"
          aria-label={t('Dönem')}
        >
          <span className="finance-period-caption">
            {t('Dönem')}
          </span>

          <div className="finance-period-controls">
            <button
              type="button"
              className="finance-period-arrow"
              onClick={() =>
                setPeriodMonth((current) =>
                  shiftMonthKey(current, -1)
                )
              }
              aria-label={t('Önceki ay')}
              title={t('Önceki ay')}
            >
              ‹
            </button>

            <strong>{periodLabel}</strong>

            <button
              type="button"
              className="finance-period-arrow"
              onClick={() =>
                setPeriodMonth((current) =>
                  shiftMonthKey(current, 1)
                )
              }
              disabled={isCurrentPeriod}
              aria-label={t('Sonraki ay')}
              title={t('Sonraki ay')}
            >
              ›
            </button>
          </div>

          {!isCurrentPeriod && (
            <button
              type="button"
              className="finance-period-reset"
              onClick={() =>
                setPeriodMonth(currentMonthKey)
              }
            >
              {t('Bu Aya Dön')}
            </button>
          )}
        </div>
      </section>

      {renderTopMetrics()}

      <nav className="finance-tabs">
        <button
          type="button"
          className={activeTab === 'overview' ? 'active' : ''}
          onClick={() =>
            changeFinanceTab('overview')
          }
        >
          {t('Genel Bakış')}
        </button>
        <button
          type="button"
          className={activeTab === 'incomes' ? 'active' : ''}
          onClick={() =>
            changeFinanceTab('incomes')
          }
        >
          {t('Gelirler')}
        </button>
        <button
          type="button"
          className={activeTab === 'expenses' ? 'active' : ''}
          onClick={() =>
            changeFinanceTab('expenses')
          }
        >
          {t('Giderler')}
        </button>
        <button
          type="button"
          className={activeTab === 'teacher-payments' ? 'active' : ''}
          onClick={() =>
            changeFinanceTab('teacher-payments')
          }
        >
          {t('Öğretmen Ödemeleri')}
        </button>

        {isAdmin && (
        <button
          type="button"
          className={activeTab === 'staff-payments' ? 'active' : ''}
          onClick={() =>
            changeFinanceTab('staff-payments')
          }
        >
          {t('Personel Ödemeleri')}
        </button>
        )}
      </nav>

      {activeTab === 'overview' && renderOverview()}
      {activeTab === 'incomes' && renderIncomes()}
      {activeTab === 'expenses' && renderExpenses()}
      {activeTab === 'teacher-payments' && renderTeacherPayments()}

      {activeTab === 'staff-payments' && (
        <StaffPaymentsPanel
          periodRange={periodRange}
          periodLabel={periodLabel}
          onOpenReport={onOpenReport}
          onChanged={() =>
            setStaffPaymentReloadKey(
              (current) =>
                current + 1
            )
          }
        />
      )}
    </div>
  )
}

export default Finance