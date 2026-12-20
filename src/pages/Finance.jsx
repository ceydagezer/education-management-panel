import { useEffect, useMemo, useState } from 'react'
import RequiredStar from '../components/RequiredStar'
import FormModal from '../components/FormModal'
import StaffPaymentsPanel from '../components/StaffPaymentsPanel'
import RecentRecordsReportLink from '../components/RecentRecordsReportLink'
import '../styles/finance.css'


import {
  cancelExpense as cancelExpenseFromDb,
  cancelOtherIncome,
  createExpense,
  createOtherIncome,
  createTeacherPayment,
  getFinanceIncomePage,
  getFinanceIncomeSummary,
  getExpensesPage,
  getFinanceExpenseSummary,
  getTeacherEarningsSummary,
  getTeacherEarningLessons,
  getTeacherPaymentsPage,
  getStaffPaymentSummary,
  getFinanceOverviewCache
} from '../services/financeService'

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
 * Finans sekmelerindeki listeler yalnız BUGÜN yapılan işlemleri
 * gösterir; bugün işlem yoksa liste hiç görünmez. Tarih aralığı,
 * filtre ve sayfalama Raporlar sayfasındadır.
 */
const TODAY_RECORD_LIMIT = 50

function Finance({
  teachers = [],
  setOtherIncomes = () => {},
  setExpenses = () => {},
  unsavedChanges,
  onOpenReport,
  isAdmin = false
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


  const [showIncomeForm, setShowIncomeForm] = useState(false)
  const [showExpenseForm, setShowExpenseForm] = useState(false)
  const [showTeacherPaymentForm, setShowTeacherPaymentForm] = useState(false)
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
  const [incomeSummary, setIncomeSummary] =
    useState(
      () =>
        initialOverviewCache.incomeSummary || {
          studentIncome: 0,
          otherIncome: 0,
          totalIncome: 0,
          recordCount: 0
        }
    )
  const [
    incomeSummaryLoading,
    setIncomeSummaryLoading
  ] = useState(
    () => !initialOverviewCache.incomeSummary
  )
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
  const [
    expenseSummary,
    setExpenseSummary
  ] = useState(
    () =>
      initialOverviewCache.expenseSummary || {
        totalExpense: 0,
        recordCount: 0
      }
  )
  const [
    expenseSummaryLoading,
    setExpenseSummaryLoading
  ] = useState(
    () => !initialOverviewCache.expenseSummary
  )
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
    staffPaymentSummary,
    setStaffPaymentSummary
  ] = useState(
    () =>
      initialOverviewCache.staffPaymentSummary || {
        totalPaid: 0,
        recordCount: 0
      }
  )

  const [
    staffPaymentSummaryLoading,
    setStaffPaymentSummaryLoading
  ] = useState(
    () => !initialOverviewCache.staffPaymentSummary
  )

  const [
    staffPaymentReloadKey,
    setStaffPaymentReloadKey
  ] = useState(0)


  useEffect(() => {
    let isMounted = true

    const loadStaffPaymentSummary =
      async () => {
        const cache = getFinanceOverviewCache()
        const cachedValue =
          cache.staffPaymentSummary
        const cacheAge =
          Date.now() -
          Number(
            cache.updatedAt
              ?.staffPaymentSummary || 0
          )
        const cacheIsFresh =
          Boolean(cachedValue) &&
          cacheAge <=
            FINANCE_CACHE_FRESH_MS

        if (cachedValue) {
          setStaffPaymentSummary(cachedValue)
          setStaffPaymentSummaryLoading(false)
        } else {
          setStaffPaymentSummaryLoading(true)
        }

        if (
          staffPaymentReloadKey === 0 &&
          cacheIsFresh
        ) {
          return
        }

        try {
          const result =
            await getStaffPaymentSummary()

          if (isMounted) {
            setStaffPaymentSummary(
              result
            )
          }
        } catch (error) {
          console.error(
            'Personel ödeme özeti alınamadı:',
            error
          )
        } finally {
          if (isMounted) {
            setStaffPaymentSummaryLoading(
              false
            )
          }
        }
      }

    loadStaffPaymentSummary()

    return () => {
      isMounted = false
    }
  }, [staffPaymentReloadKey])

  useEffect(() => {
    let isMounted = true

    const loadIncomeSummary = async () => {
      const cache = getFinanceOverviewCache()
      const cachedValue =
        cache.incomeSummary
      const cacheAge =
        Date.now() -
        Number(
          cache.updatedAt?.incomeSummary || 0
        )
      const cacheIsFresh =
        Boolean(cachedValue) &&
        cacheAge <=
          FINANCE_CACHE_FRESH_MS

      if (cachedValue) {
        setIncomeSummary(cachedValue)
        setIncomeSummaryLoading(false)
      } else {
        setIncomeSummaryLoading(true)
      }

      if (
        incomeReloadKey === 0 &&
        cacheIsFresh
      ) {
        return
      }

      try {
        const result =
          await getFinanceIncomeSummary()

        if (isMounted) {
          setIncomeSummary(result)
        }
      } catch (error) {
        console.error(
          'Gelir özeti alınamadı:',
          error
        )
      } finally {
        if (isMounted) {
          setIncomeSummaryLoading(false)
        }
      }
    }

    loadIncomeSummary()

    return () => {
      isMounted = false
    }
  }, [incomeReloadKey])

  useEffect(() => {
    if (activeTab !== 'incomes') {
      return undefined
    }

    let isMounted = true

    const loadRecentIncomes = async () => {
        setIncomeLoading(true)
        setIncomeError('')

        try {
          const result =
            await getFinanceIncomePage({
              page: 1,
              pageSize: TODAY_RECORD_LIMIT,
              startDate: today,
              endDate: today,
              sortOption: 'newest'
            })

          if (!isMounted) return

          setIncomeRows(result.data)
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
    today
  ])


  useEffect(() => {
    let isMounted = true

    const loadExpenseSummary =
      async () => {
        const cache = getFinanceOverviewCache()
        const cachedValue =
          cache.expenseSummary
        const cacheAge =
          Date.now() -
          Number(
            cache.updatedAt?.expenseSummary || 0
          )
        const cacheIsFresh =
          Boolean(cachedValue) &&
          cacheAge <=
            FINANCE_CACHE_FRESH_MS

        /*
         * Normal sayfa açılışında cache varsa rakamı anında gösteririz.
         * Ancak gider ekleme/iptal sonrası zorunlu yenilemede cache artık
         * eski değeri temsil edebilir. Bu durumda ekrandaki güncel/optimistik
         * değeri eski cache ile geri ezmeyiz; sunucudan yeni özeti sessizce alırız.
         */
        if (expenseReloadKey === 0) {
          if (cachedValue) {
            setExpenseSummary(cachedValue)
            setExpenseSummaryLoading(false)
          } else {
            setExpenseSummaryLoading(true)
          }
        } else {
          setExpenseSummaryLoading(false)
        }

        if (
          expenseReloadKey === 0 &&
          cacheIsFresh
        ) {
          return
        }

        try {
          const result =
            await getFinanceExpenseSummary()

          if (isMounted) {
            setExpenseSummary(result)
          }
        } catch (error) {
          console.error(
            'Gider özeti alınamadı:',
            error
          )
        } finally {
          if (isMounted) {
            setExpenseSummaryLoading(false)
          }
        }
      }

    loadExpenseSummary()

    return () => {
      isMounted = false
    }
  }, [expenseReloadKey])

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
            const result =
              await getExpensesPage({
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

            if (!isMounted) {
              return
            }

            setExpenseRows(
              result.data
            )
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
    today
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
            const result =
              await getTeacherPaymentsPage(
                {
                  page: 1,
                  pageSize:
                    TODAY_RECORD_LIMIT,
                  startDate:
                    today,
                  endDate:
                    today,
                  sortOption:
                    'newest'
                }
              )

            if (!isMounted) {
              return
            }

            setTeacherHistoryRows(
              result.data
            )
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
    today
  ])

  const [isSavingIncome, setIsSavingIncome] =
    useState(false)

  const [isSavingExpense, setIsSavingExpense] =
    useState(false)

  const [isSavingTeacherPayment, setIsSavingTeacherPayment] =
    useState(false)

  const [cancellingIncomeId, setCancellingIncomeId] =
    useState(null)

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
    teacherId: '',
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

  const totalStudentIncome =
    incomeSummary.studentIncome

  const totalOtherIncome =
    incomeSummary.otherIncome

  const totalIncome =
    incomeSummary.totalIncome

  const totalInstitutionExpenses =
    expenseSummary.totalExpense

  const totalTeacherEarning =
    teacherSummaries.reduce(
      (total, summary) =>
        total +
        Number(
          summary.totalEarning || 0
        ),
      0
    )

  const totalTeacherPaid =
    teacherSummaries.reduce(
      (total, summary) =>
        total +
        Number(
          summary.totalPaid || 0
        ),
      0
    )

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
    teacherSummaries.reduce(
      (total, summary) =>
        total +
        Number(
          summary.completedLessonCount || 0
        ),
      0
    )

  const totalStaffPaid =
    Number(
      staffPaymentSummary.totalPaid || 0
    )

  const totalExpense =
    totalInstitutionExpenses +
    totalTeacherPaid +
    totalStaffPaid

  const netCash =
    totalIncome -
    totalExpense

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
      const savedIncome = await createOtherIncome({
        ...incomeForm,
        title: incomeForm.title.trim(),
        amount: incomeAmount,
        relatedParty: incomeForm.relatedParty.trim(),
        documentNumber: incomeForm.documentNumber.trim(),
        note: incomeForm.note.trim()
      })

      notify.success(t('Ek gelir kaydedildi.'))

      setOtherIncomes((current) => [
        ...current,
        savedIncome
      ])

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

      setExpenses((current) => [
        ...current,
        savedExpense
      ])

      /*
       * Kullanıcı kaydettiği gideri anında görsün:
       * - üst özet tutarını optimistik olarak güncelle,
       * - yeni kaydı tablo state'ine hemen ekle,
       * - aktif filtreleri temizle (aksi halde yeni kayıt filtreye uymuyorsa
       *   kayıt başarıyla kaydedildiği halde tabloda görünmüyordu),
       * - ardından server-side liste ve özet sessizce yeniden doğrulansın.
       */
      setExpenseSummary((current) => ({
        totalExpense:
          Math.round(
            (Number(current.totalExpense || 0) +
              Number(savedExpense.amount || 0) +
              Number.EPSILON) *
              100
          ) / 100,
        recordCount:
          Number(current.recordCount || 0) + 1
      }))
      setExpenseSummaryLoading(false)

      if (
        String(savedExpense.date || '').slice(0, 10) ===
        today
      ) {
        setExpenseRows((current) => [
          savedExpense,
          ...current.filter(
            (expense) =>
              String(expense.id) !== String(savedExpense.id)
          )
        ].slice(0, TODAY_RECORD_LIMIT))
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
      const cancelledIncome =
        await cancelOtherIncome(incomeId)

      notify.success(t('Ek gelir kaydı iptal edildi.'))

      setOtherIncomes((current) =>
        current.map((income) =>
          String(income.id) === String(incomeId)
            ? cancelledIncome
            : income
        )
      )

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
      const cancelledExpense =
        await cancelExpenseFromDb(expenseId)

      notify.success(t('Gider kaydı iptal edildi.'))

      setExpenses((current) =>
        current.map((expense) =>
          String(expense.id) === String(expenseId)
            ? cancelledExpense
            : expense
        )
      )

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

  const financeSummaryLoading =
    incomeSummaryLoading ||
    expenseSummaryLoading ||
    teacherEarningsLoading ||
    staffPaymentSummaryLoading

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
      : `₺${formatPrice(value)}`

  const renderCountValue = (
    value,
    isLoading = financeSummaryLoading
  ) =>
    isLoading
      ? renderValueSkeleton('2.8rem')
      : value

  const renderTopMetrics = () => (
    <section className="finance-metric-grid">
      <div className="finance-metric-card income">
        <span>{t('Toplam Gelir')}</span>
        <strong>{renderCurrencyValue(totalIncome)}</strong>
        <small>
          {t('Öğrenci tahsilatları otomatik, diğer gelirler manuel olarak eklenir.')}
        </small>
      </div>

      <div className="finance-metric-card expense">
        <span>{t('Toplam Gider')}</span>
        <strong>{renderCurrencyValue(totalExpense)}</strong>
        <small>{t('Kurum giderleri, öğretmen ve personel ödemeleri.')}</small>
      </div>

      <div className="finance-metric-card net">
        <span>{t('Net Nakit')}</span>
        <strong>{renderCurrencyValue(netCash)}</strong>
        <small>{t('Toplam gelir − gerçekleşen giderler')}</small>
      </div>

      <div className="finance-metric-card teacher">
        <span>{t('Bekleyen Öğretmen Hakedişi')}</span>
        <strong>
          {renderCurrencyValue(totalTeacherRemaining)}
        </strong>
        <small>{t('Hak edilmiş ancak henüz ödenmemiş tutar.')}</small>
      </div>
    </section>
  )

  const renderOverview = () => (
    <div className="finance-overview-layout">
      <section className="finance-overview-card">
        <div className="finance-section-heading">
          <div>
            <h2>{t('Gelir Özeti')}</h2>
            <p>{t('Kuruma giren tutarların kaynak dağılımı')}</p>
          </div>
        </div>

        <div className="finance-summary-row">
          <span>{t('Öğrenci Tahsilatları')}</span>
          <strong>
            {renderCurrencyValue(
              totalStudentIncome,
              incomeSummaryLoading
            )}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Diğer Gelirler')}</span>
          <strong>
            {renderCurrencyValue(
              totalOtherIncome,
              incomeSummaryLoading
            )}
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
            <p>{t('Gerçekleşen kurum ve öğretmen ödemeleri')}</p>
          </div>
        </div>

        <div className="finance-summary-row">
          <span>{t('Kurum Giderleri')}</span>
          <strong>
            {renderCurrencyValue(
              totalInstitutionExpenses,
              expenseSummaryLoading
            )}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Öğretmenlere Ödenen')}</span>
          <strong>
            {renderCurrencyValue(
              totalTeacherPaid,
              teacherEarningsLoading
            )}
          </strong>
        </div>

        <div className="finance-summary-row">
          <span>{t('Personele Ödenen')}</span>
          <strong>
            {renderCurrencyValue(
              totalStaffPaid,
              staffPaymentSummaryLoading
            )}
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
              {t('Yalnızca yapılan ve tamamlanan telafi dersleri, paket ders bedeli ve öğretmen yüzdesine göre hesaplanır.')}
            </p>
          </div>
        </div>

        <div className="finance-teacher-summary-grid">
          <div className="finance-teacher-summary-item">
            <span>{t('Tahakkuk Eden Hakediş')}</span>
            <strong>
              {renderCurrencyValue(
                totalTeacherEarning,
                teacherEarningsLoading
              )}
            </strong>
          </div>

          <div className="finance-teacher-summary-item paid">
            <span>{t('Ödenen Hakediş')}</span>
            <strong>
            {renderCurrencyValue(
              totalTeacherPaid,
              teacherEarningsLoading
            )}
          </strong>
          </div>

          <div className="finance-teacher-summary-item pending">
            <span>{t('Bekleyen Hakediş')}</span>
            <strong>
          {renderCurrencyValue(totalTeacherRemaining)}
        </strong>
          </div>

          <div className="finance-teacher-summary-item lessons">
            <span>{t('Hakedişe Esas Yapılan Ders')}</span>
            <strong>
              {renderCountValue(
                totalCompletedLessonCount,
                teacherEarningsLoading
              )}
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

{(incomeError || incomeRows.length > 0) && (
  <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {t('Bugün kaydedilen gelirler. Diğer tüm kayıtlar için Gelir-Gider raporunu kullanın.')}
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
                      {t('Gelir kaydı bulunmamaktadır.')}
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
)}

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

{(expenseError || expenseRows.length > 0) && (
  <>
          <div className="finance-list-controls finance-recent-records-row">
            <p className="recent-records-note">
              {t('Bugün kaydedilen giderler. Diğer tüm kayıtlar için Gelir-Gider raporunu kullanın.')}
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
                      {t('Gider kaydı bulunmamaktadır.')}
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
)}

    </section>
  )

  const renderTeacherPayments = () => (
    <>
      <section className="finance-teacher-metric-grid">
        <div className="finance-teacher-metric-card">
          <span>{t('Tahakkuk Eden Hakediş')}</span>
          <strong>
              {renderCurrencyValue(
                totalTeacherEarning,
                teacherEarningsLoading
              )}
            </strong>
        </div>

        <div className="finance-teacher-metric-card paid">
          <span>{t('Ödenen Tutar')}</span>
          <strong>
            {renderCurrencyValue(
              totalTeacherPaid,
              teacherEarningsLoading
            )}
          </strong>
        </div>

        <div className="finance-teacher-metric-card pending">
          <span>{t('Bekleyen Hakediş')}</span>
          <strong>
          {renderCurrencyValue(totalTeacherRemaining)}
        </strong>
        </div>

        <div className="finance-teacher-metric-card lessons">
          <span>{t('Hakedişe Esas Yapılan Ders')}</span>
          <strong>
              {renderCountValue(
                totalCompletedLessonCount,
                teacherEarningsLoading
              )}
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

      {(teacherHistoryError || teacherHistoryRows.length > 0) && (
        <>
          <section className="finance-table-card finance-payment-history finance-teacher-history-card">
              <div className="finance-section-heading finance-history-heading">
                <div>
                  <span className="finance-section-kicker">
                    {t('İşlem Geçmişi')}
                  </span>
                  <h2>{t('Bugünkü Öğretmen Ödemeleri')}</h2>
                  <p>
                    {t('Bugün yapılan öğretmen ödemeleri. Diğer tüm kayıtlar için Öğretmen Ödemeleri raporunu kullanın.')}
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
                    </tr>
                  </thead>

                  <tbody>
                    {teacherHistoryLoading ? (
                      <tr>
                        <td
                          colSpan="5"
                          className="empty-table"
                        >
                          {t('Öğretmen ödeme geçmişi yükleniyor...')}
                        </td>
                      </tr>
                    ) : teacherHistoryError ? (
                      <tr>
                        <td
                          colSpan="5"
                          className="empty-table"
                        >
                          {teacherHistoryError}
                        </td>
                      </tr>
                    ) : teacherHistoryRows.length ===
                      0 ? (
                      <tr>
                        <td
                          colSpan="5"
                          className="empty-table"
                        >
                          {t('Öğretmen ödeme kaydı bulunmamaktadır.')}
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
                          </tr>
                        )
                      )
                    )}
                  </tbody>
                </table>
              </div>

          </section>
        </>
      )}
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