import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import '../styles/dashboard.css'
import FormModal from './FormModal'

import {
  getDashboardSummary,
  getDashboardReceivables,
  getDashboardLessonHealth
} from '../services/dashboardService'

import {
  getStudentPackageLessonUsage
} from '../services/studentService'

import {
  formatDate,
  formatPrice,
  getTodayKey
} from '../utils/dateHelpers'

import {
  getLessonStatusClass,
  normalizeLessonStatus,
  parseDurationMinutes,
  timeToMinutes
} from '../utils/lessonHelpers'

import {
  getAcademicYearUnmarkedLessonsQuery,
  getDashboardLessonPlanSnapshot
} from '../services/lessonService'

import {
  getTeacherEarningsSummary,
  prefetchFinanceOverview
} from '../services/financeService'

import {
  normalizeStatusText as normalizeText
} from '../utils/textHelpers'
import { t, getLocale } from '../i18n'

const UPCOMING_DAYS = 7
const GRACE_DAYS = 3

const EMPTY_DASHBOARD_SUMMARY = {
  activeStudentCount: 0,
  activeTeacherCount: 0,
  monthlyStudentIncome: 0,
  monthlyOtherIncome: 0,
  monthlyIncome: 0,
  totalIncome: 0,
  totalInstitutionExpense: 0,
  totalTeacherPaid: 0,
  totalExpense: 0,
  netCash: 0,
  totalOutstanding: 0,
  overdueCount: 0,
  upcomingCount: 0,
  teacherRemaining: 0,
  todayLessonCount: 0,
  completedLessonCount: 0
}

let dashboardViewCache = null

function getCurrentDashboardCacheKey() {
  const now = new Date()
  const dayName = now.toLocaleDateString(
    getLocale(),
    { weekday: 'long' }
  )

  return `${getTodayKey()}::${dayName}`
}

function getDashboardViewCache(cacheKey) {
  if (
    !dashboardViewCache ||
    dashboardViewCache.key !== cacheKey
  ) {
    return null
  }

  return dashboardViewCache.data
}

function setDashboardViewCache(cacheKey, data) {
  dashboardViewCache = {
    key: cacheKey,
    data,
    updatedAt: Date.now()
  }

  return data
}

function Dashboard({
  students = [],
  teachers = [],
  onNavigate = () => {},
  onCollectPayment = () => {},
  onPayTeacher = () => {},
  // Personel finans rakamlarını görmez (Bu Ay Gelir, öğretmen hakedişi)
  isAdmin = false
}) {
  /*
   * Bugünkü ders programı: çok derste kart uzamasın diye yalnız şu an
   * süren ve sıradaki dersler (en fazla 6) gösterilir. Liste her
   * dakika güncellenir.
   */
  const [nowMinutes, setNowMinutes] = useState(() => {
    const now = new Date()
    return now.getHours() * 60 + now.getMinutes()
  })

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = new Date()
      setNowMinutes(now.getHours() * 60 + now.getMinutes())
    }, 60_000)

    return () => window.clearInterval(intervalId)
  }, [])

  // "Kritik gecikmiş tahsilat" uyarısına tıklayınca açılan liste
  const [showOverdueList, setShowOverdueList] =
    useState(false)

  // "Bekleyen öğretmen hakedişi" uyarısı: öğretmen bazında liste
  const [showTeacherDebtList, setShowTeacherDebtList] =
    useState(false)
  const [teacherDebtRows, setTeacherDebtRows] =
    useState(null)
  const [teacherDebtError, setTeacherDebtError] =
    useState('')

  useEffect(() => {
    if (!showTeacherDebtList) {
      return undefined
    }

    let isMounted = true

    setTeacherDebtError('')

    getTeacherEarningsSummary()
      .then((summaries) => {
        if (!isMounted) return

        setTeacherDebtRows(
          summaries
            .filter(
              (summary) =>
                Number(summary.remainingPayment || 0) > 0
            )
            .sort(
              (a, b) =>
                Number(b.remainingPayment || 0) -
                Number(a.remainingPayment || 0)
            )
        )
      })
      .catch((error) => {
        if (!isMounted) return

        setTeacherDebtError(
          error instanceof Error
            ? error.message
            : t('Öğretmen hakedişleri alınamadı.')
        )
      })

    return () => {
      isMounted = false
    }
  }, [showTeacherDebtList])

  /*
   * Alacak listesi hızlı açılış için ilk 30 kayıtla gelir. Gecikmiş
   * kayıt daha fazlaysa tam liste arka planda bir kez daha istenir.
   */
  const [fullOverdueRecords, setFullOverdueRecords] =
    useState(null)

  const initialDashboardCache =
    getDashboardViewCache(
      getCurrentDashboardCacheKey()
    )

  const [dashboardSummary, setDashboardSummary] =
    useState(
      () =>
        initialDashboardCache?.summary ||
        EMPTY_DASHBOARD_SUMMARY
    )

  const [
    receivableRecords,
    setReceivableRecords
  ] = useState(
    () => initialDashboardCache?.receivables || []
  )

  const [
    packageLessonUsage,
    setPackageLessonUsage
  ] = useState(
    () =>
      initialDashboardCache?.packageLessonUsage || []
  )


  const [
    dashboardLessonSnapshot,
    setDashboardLessonSnapshot
  ] = useState(
    () =>
      initialDashboardCache?.lessonSnapshot || {
        todayLessons: [],
        waitingMakeupCount: 0,
        conflictCount: 0
      }
  )

  const [
    dashboardLoading,
    setDashboardLoading
  ] = useState(
    () => !initialDashboardCache
  )

  const [
    dashboardError,
    setDashboardError
  ] = useState('')

  const now = new Date()
  const todayKey = getTodayKey()

  const currentDayName =
    now.toLocaleDateString(getLocale(), {
      weekday: 'long'
    })

  const dashboardCacheKey =
    `${todayKey}::${currentDayName}`

  /*
   * Eğitim yılı başından (1 Eylül) bu yana ders programına göre
   * yapılması gereken ama "Yapıldı" / "İptal edildi" olarak
   * işaretlenmemiş dersler. Ders Durum Takibi ile aynı sorgu (cache)
   * kullanılır; orada ders işaretlenince bu sayı da güncellenir.
   */
  const unmarkedLessonsQuery = useQuery(
    getAcademicYearUnmarkedLessonsQuery(
      todayKey
    )
  )

  const unmarkedLessonCount =
    unmarkedLessonsQuery.data?.length || 0

  const formattedToday =
    now.toLocaleDateString(getLocale(), {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    })

  useEffect(() => {
    let isMounted = true

    const loadDashboardData =
      async () => {
        const cachedData =
          getDashboardViewCache(
            dashboardCacheKey
          )

        if (cachedData) {
          setDashboardSummary(cachedData.summary)
          setReceivableRecords(cachedData.receivables)
          setPackageLessonUsage(
            cachedData.packageLessonUsage
          )
          setDashboardLessonSnapshot(
            cachedData.lessonSnapshot
          )
          setDashboardLoading(false)
        } else {
          setDashboardLoading(true)
        }

        setDashboardError('')

        try {
          const [
            summaryResult,
            receivableResult,
            packageLessonUsageResult,
            lessonSnapshotResult,
            lessonHealthResult
          ] = await Promise.all([
            getDashboardSummary({
              todayKey,
              currentDayName,
              upcomingDays:
                UPCOMING_DAYS,
              graceDays:
                GRACE_DAYS
            }),
            getDashboardReceivables({
              todayKey,
              upcomingDays:
                UPCOMING_DAYS,
              graceDays:
                GRACE_DAYS,
              limit: 30
            }),
            getStudentPackageLessonUsage(),
            getDashboardLessonPlanSnapshot({
              currentDayName
            }),
            getDashboardLessonHealth()
          ])

          if (!isMounted) {
            return
          }

          const nextDashboardData =
            setDashboardViewCache(
              dashboardCacheKey,
              {
                summary: summaryResult,
                receivables: receivableResult,
                packageLessonUsage:
                  packageLessonUsageResult,
                lessonSnapshot: {
                  todayLessons:
                    lessonSnapshotResult.todayLessons || [],
                  waitingMakeupCount:
                    lessonHealthResult.waitingMakeupCount || 0,
                  conflictCount:
                    lessonHealthResult.conflictCount || 0
                }
              }
            )

          setDashboardSummary(
            nextDashboardData.summary
          )
          setReceivableRecords(
            nextDashboardData.receivables
          )
          setPackageLessonUsage(
            nextDashboardData.packageLessonUsage
          )
          setDashboardLessonSnapshot(
            nextDashboardData.lessonSnapshot
          )
        } catch (error) {
          console.error(
            'Dashboard özetleri alınamadı:',
            error
          )

          if (isMounted) {
            const isOffline =
              typeof navigator !==
                'undefined' &&
              !navigator.onLine

            setDashboardError(
              isOffline
                ? t('İnternet bağlantısı bulunamadı. Dashboard verileri yüklenemedi.')
                : t('Dashboard verileri şu anda yüklenemedi.')
            )
          }
        } finally {
          if (isMounted) {
            setDashboardLoading(false)
          }
        }
      }

    loadDashboardData()

    return () => {
      isMounted = false
    }
  }, [
    todayKey,
    currentDayName,
    dashboardCacheKey
  ])

  /*
   * Dashboard görünürken Finans özetlerini tarayıcı boşta kaldığında
   * önceden al. Finans sayfasına geçildiğinde rakamlar RAM cache'den
   * anında gösterilir; bu prefetch Dashboard'un kendi yüklenmesini bloklamaz.
   */
  useEffect(() => {
    // Finans yalnız admine açık; personel için önceden alınmaz
    if (!isAdmin) {
      return undefined
    }

    let cancelled = false
    let idleId = null
    let timeoutId = null

    const runPrefetch = () => {
      if (cancelled) {
        return
      }

      prefetchFinanceOverview().catch(() => {
        // Prefetch yardımcı bir optimizasyondur.
        // Finans sayfası açıldığında normal yükleme tekrar denenir.
      })
    }

    if (
      typeof window !== 'undefined' &&
      typeof window.requestIdleCallback ===
        'function'
    ) {
      idleId = window.requestIdleCallback(
        runPrefetch,
        {
          timeout: 1500
        }
      )
    } else if (typeof window !== 'undefined') {
      timeoutId = window.setTimeout(
        runPrefetch,
        700
      )
    }

    return () => {
      cancelled = true

      if (
        idleId !== null &&
        typeof window.cancelIdleCallback ===
          'function'
      ) {
        window.cancelIdleCallback(idleId)
      }

      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }
    }
  }, [isAdmin])

  const getTeacherName = (teacher) =>
    teacher?.fullName ??
    teacher?.name ??
    ''

  const getStudentName = (student) =>
    student?.fullName ??
    student?.name ??
    ''

  const packageFinancialRecords =
    receivableRecords

  const activeStudentCount =
    dashboardSummary.activeStudentCount

  const activeTeacherCount =
    dashboardSummary.activeTeacherCount

  const monthlyIncome =
    dashboardSummary.monthlyIncome

  const totalOutstanding =
    dashboardSummary.totalOutstanding

  const todayLessons =
    dashboardLessonSnapshot.todayLessons

  const TODAY_VISIBLE_LESSON_LIMIT = 6

  const todayLessonRows = todayLessons
    .map((lesson) => {
      const start = timeToMinutes(lesson.time)
      const end =
        start === null
          ? null
          : start + parseDurationMinutes(lesson.duration)

      return {
        lesson,
        start,
        isOngoing:
          start !== null &&
          start <= nowMinutes &&
          nowMinutes < end,
        isPast: end !== null && end <= nowMinutes
      }
    })
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0))

  const pastTodayLessonCount =
    todayLessonRows.filter((row) => row.isPast).length

  const remainingTodayLessons =
    todayLessonRows.filter((row) => !row.isPast)

  const visibleTodayLessons =
    remainingTodayLessons.slice(0, TODAY_VISIBLE_LESSON_LIMIT)

  const hiddenTodayLessonCount =
    remainingTodayLessons.length - visibleTodayLessons.length

  const upcomingReceivables =
    packageFinancialRecords
      .filter(
        (record) =>
          record.receivableStatus ===
          'Yaklaşıyor'
      )
      .slice(0, 4)

  const loadedOverdueRecords =
    packageFinancialRecords.filter(
      (record) =>
        record.receivableStatus ===
        'Gecikmiş'
    )

  /*
   * Gecikmiş sayısı özetten gelir: özet tüm paketleri vade tarihine
   * göre sayar, 30 sınırı yoktur.
   */
  const overdueCount = Math.max(
    Number(dashboardSummary.overdueCount || 0),
    loadedOverdueRecords.length
  )

  const overdueListIsPartial =
    overdueCount > loadedOverdueRecords.length

  const criticalOverdueRecords =
    overdueListIsPartial
      ? fullOverdueRecords || []
      : loadedOverdueRecords

  const overdueRecordsLoading =
    overdueListIsPartial && !fullOverdueRecords

  useEffect(() => {
    if (
      dashboardLoading ||
      !overdueListIsPartial ||
      fullOverdueRecords
    ) {
      return undefined
    }

    let isMounted = true

    // Gecikmişler listede en başta gelir: ilk overdueCount satır yeter
    getDashboardReceivables({
      todayKey,
      upcomingDays: UPCOMING_DAYS,
      graceDays: GRACE_DAYS,
      limit: overdueCount
    })
      .then((records) => {
        if (isMounted) {
          setFullOverdueRecords(
            records.filter(
              (record) =>
                record.receivableStatus ===
                'Gecikmiş'
            )
          )
        }
      })
      .catch((error) => {
        console.error(
          'Gecikmiş tahsilat listesi alınamadı:',
          error
        )
      })

    return () => {
      isMounted = false
    }
  }, [
    dashboardLoading,
    overdueListIsPartial,
    fullOverdueRecords,
    overdueCount,
    todayKey
  ])

  const missingPaymentDates =
    packageFinancialRecords.filter(
      (record) =>
        record.receivableStatus ===
        'Tarih Eksik'
    )

  const waitingMakeupLessonCount =
    Number(
      dashboardLessonSnapshot.waitingMakeupCount || 0
    )

  const lessonConflictCount =
    Number(
      dashboardLessonSnapshot.conflictCount || 0
    )

  const missingTeacherAssignments =
    packageFinancialRecords.filter(
      (record) =>
        !record.teacherId &&
        !record.teacherName
    )

  const invalidPriceAssignments =
    packageFinancialRecords.filter(
      (record) =>
        Number(
          record.monthlyFee || 0
        ) <= 0
    )

  const missingContactStudents =
    students.filter(
      (student) => {
        const isActive =
          student.isActive !== false &&
          normalizeText(
            student.status
          ) !== 'pasif'

        const isArchived =
          student.isArchived === true ||
          normalizeText(
            student.status
          ) === 'arşiv'

        const isAnonymized =
          student.isAnonymized === true ||
          normalizeText(
            student.retentionStatus
          ) === 'anonimleştirildi'

        const hasPhone =
          String(
            student.phone || ''
          ).trim() !== ''

        return (
          isActive &&
          !isArchived &&
          !isAnonymized &&
          !hasPhone
        )
      }
    )

  const totalTeacherRemaining =
    dashboardSummary.teacherRemaining

  const totalCompletedEarningLessonCount =
    dashboardSummary.completedLessonCount ||
    0

  const packagesWithOneLessonLeft =
    packageLessonUsage.filter(
      (item) =>
        item.remainingLessonCount === 1
    )

  const packagesWithNoLessonLeft =
    packageLessonUsage.filter(
      (item) =>
        item.remainingLessonCount === 0
    )

  const alerts = []

  packagesWithNoLessonLeft.forEach(
    (item) => {
      alerts.push({
        id:
          `package-finished-${item.studentPackageId}`,
        type: 'danger',
        title:
          t('{0} · Ders hakkı bitti', item.studentName),
        description:
          t('{0} paketinde {1}/{2} ders tamamlandı. Paketi uzatın, güncelleyin veya sonlandırın.', item.packageName, item.usedLessonCount, item.totalLessonCount),
        page: 'students',
        studentId:
          item.studentId,
        studentPackageId:
          item.studentPackageId
      })
    }
  )

  packagesWithOneLessonLeft.forEach(
    (item) => {
      alerts.push({
        id:
          `package-nearly-finished-${item.studentPackageId}`,
        type: 'warning',
        title:
          t('{0} · 1 ders kaldı', item.studentName),
        description:
          t('{0} paketinde {1}/{2} ders tamamlandı.', item.packageName, item.usedLessonCount, item.totalLessonCount),
        page: 'students',
        studentId:
          item.studentId,
        studentPackageId:
          item.studentPackageId
      })
    }
  )

  if (overdueCount > 0) {
    const overdueTotal =
      criticalOverdueRecords.reduce(
        (
          total,
          record
        ) =>
          total +
          Number(
            record.remainingDebt ||
              0
          ),
        0
      )

    alerts.push({
      id: 'overdue-payments',
      type: 'danger',
      title: t('{0} kritik gecikmiş tahsilat', overdueCount),
      // Tam liste gelmeden eksik toplam gösterilmez
      description: overdueRecordsLoading
        ? t('3 günlük toleransı geçen alacaklar; toplam tutar hesaplanıyor...')
        : t('3 günlük toleransı geçen toplam ₺{0} tutarında alacak bulunuyor.', formatPrice(
            overdueTotal
          )),
      page: 'payments',
      // Sayfaya gitmek yerine kimlerin geciktiğini listeler
      opensOverdueList: true
    })
  }

  if (
    missingPaymentDates.length >
    0
  ) {
    alerts.push({
      id: 'missing-payment-date',
      type: 'warning',
      title: t('{0} pakette ödeme tarihi eksik', missingPaymentDates.length),
      description:
        t('Yaklaşan ve geciken tahsilatların hesaplanabilmesi için tarih eklenmeli.'),
      page: 'students'
    })
  }

  if (unmarkedLessonCount > 0) {
    alerts.push({
      id: 'unmarked-lessons',
      type: 'warning',
      title: t('{0} geçmiş ders işaretlenmemiş', unmarkedLessonCount),
      description:
        t('1 Eylül\'den bu yana "Yapıldı" veya "İptal edildi" olarak işaretlenmemiş dersler var. İşaretlenmeyen dersler öğretmen hakedişine girmez. Ders Durum Takibi > Aylık Kontrol bölümünden işaretleyin.'),
      page: 'lesson-status'
    })
  }

  if (
    waitingMakeupLessonCount >
    0
  ) {
    alerts.push({
      id: 'makeup-lessons',
      type: 'warning',
      title: t('{0} bekleyen telafi dersi', waitingMakeupLessonCount),
      description:
        t('Planlanmış ancak henüz tamamlanmamış telafi dersleri var.'),
      page: 'lesson-status'
    })
  }

  if (lessonConflictCount > 0) {
    alerts.push({
      id: 'lesson-conflicts',
      type: 'danger',
      title: t('{0} ders çakışması', lessonConflictCount),
      description:
        t('Aynı öğrenci veya öğretmen aynı gün ve saate atanmış.'),
      page: 'schedule'
    })
  }

  if (
    missingTeacherAssignments.length >
    0
  ) {
    alerts.push({
      id: 'missing-teacher',
      type: 'warning',
      title: t('{0} pakette öğretmen eksik', missingTeacherAssignments.length),
      description:
        t('Öğrenci paketlerine öğretmen ataması yapılması gerekiyor.'),
      page: 'students'
    })
  }

  if (
    invalidPriceAssignments.length >
    0
  ) {
    alerts.push({
      id: 'invalid-price',
      type: 'warning',
      title: t('{0} pakette ücret eksik', invalidPriceAssignments.length),
      description:
        t('Ücreti sıfır veya boş olan öğrenci paketleri bulunuyor.'),
      page: 'students'
    })
  }

  if (
    isAdmin &&
    totalTeacherRemaining >
    0
  ) {
    alerts.push({
      id: 'teacher-payment',
      type: 'info',
      title:
        t('Bekleyen öğretmen hakedişi'),
      description: t('{0} tamamlanan dersten oluşan, ödenmesi beklenen toplam tutar ₺{1}.', totalCompletedEarningLessonCount, formatPrice(
        totalTeacherRemaining
      )),
      page: 'finance',
      // Sayfaya gitmek yerine öğretmen bazında listeler
      opensTeacherDebtList: true
    })
  }

  if (
    missingContactStudents.length >
    0
  ) {
    alerts.push({
      id: 'missing-contact',
      type: 'info',
      title: t('{0} öğrencide iletişim bilgisi eksik', missingContactStudents.length),
      description:
        t('Öğrencinin telefon bilgisi tamamlanmalı.'),
      page: 'students'
    })
  }

  const visibleAlerts =
    alerts.slice(0, 5)

  const findTeacherNameForLesson =
    (lesson) => {
      if (lesson.teacherName) {
        return lesson.teacherName
      }

      if (
        typeof lesson.teacher ===
        'string'
      ) {
        return lesson.teacher
      }

      const teacher =
        teachers.find(
          (item) =>
            String(item.id) ===
            String(
              lesson.teacherId
            )
        )

      return (
        getTeacherName(
          teacher
        ) || '-'
      )
    }

  const findStudentNameForLesson =
    (lesson) => {
      if (lesson.studentName) {
        return lesson.studentName
      }

      const student =
        students.find(
          (item) =>
            String(item.id) ===
            String(
              lesson.studentId
            )
        )

      return (
        getStudentName(
          student
        ) || '-'
      )
    }

  const getReceivableStatusText =
    (record) => {
      if (
        record.daysUntilDue ===
        null
      ) {
        return t('Tarih tanımlı değil')
      }

      if (
        record.daysUntilDue >
        0
      ) {
        return t('{0} gün kaldı · {1}', record.daysUntilDue, formatDate(
          record.dueDate
        ))
      }

      if (
        record.daysUntilDue ===
        0
      ) {
        return t('Bugün ödenecek · {0}', formatDate(
          record.dueDate
        ))
      }

      return t('Tolerans süresinde · {0} gün gecikti', record.daysLate)
    }

  const getReceivableStatusClass =
    (record) => {
      if (
        record.daysUntilDue ===
        0
      ) {
        return 'due-today'
      }

      if (
        record.daysLate > 0
      ) {
        return 'grace'
      }

      return 'upcoming'
    }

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

  const renderMetricValue = (
    value,
    {
      currency = false
    } = {}
  ) => {
    if (dashboardLoading) {
      return renderValueSkeleton(
        currency ? '5.8rem' : '2.8rem'
      )
    }

    if (currency) {
      return `₺${formatPrice(
        value
      )}`
    }

    return value
  }

  return (
    <div className="dashboard-home">
      <section className="dashboard-home-header">
        <div>
          <span className="dashboard-home-badge">
            {t('Kontrol Paneli')}
          </span>

          <h1>{t('Yönetici Paneli')}</h1>

          <p>
            {t('Öğrenci, öğretmen, ders programı ve finans süreçlerinin güncel özeti.')}
          </p>
        </div>

        <div className="dashboard-home-date">
          <strong>
            {currentDayName}
          </strong>

          <span>
            {formattedToday}
          </span>
        </div>
      </section>

      {dashboardError && (
        <div
          className="dashboard-home-error"
          role="alert"
        >
          {dashboardError}
        </div>
      )}

      <section
        className={`dashboard-home-metrics ${
          isAdmin ? '' : 'staff-view'
        }`}
      >
        <button
          type="button"
          className="dashboard-home-metric green"
          onClick={() =>
            onNavigate(
              'students'
            )
          }
        >
          <div>
            <span>
              {t('Aktif Öğrenci')}
            </span>

            <strong>
              {renderMetricValue(
                activeStudentCount
              )}
            </strong>

            <small>
              {t('Öğrenciler sayfasından')}
            </small>
          </div>

          <div className="dashboard-home-metric-icon">
            ✓
          </div>
        </button>

        <button
          type="button"
          className="dashboard-home-metric blue"
          onClick={() =>
            onNavigate(
              'teachers'
            )
          }
        >
          <div>
            <span>
              {t('Aktif Öğretmen')}
            </span>

            <strong>
              {renderMetricValue(
                activeTeacherCount
              )}
            </strong>

            <small>
              {t('Öğretmenler sayfasından')}
            </small>
          </div>

          <div className="dashboard-home-metric-icon">
            ♪
          </div>
        </button>

        {isAdmin && (
        <button
          type="button"
          className="dashboard-home-metric cyan"
          onClick={() =>
            onNavigate(
              'finance'
            )
          }
        >
          <div>
            <span>
              {t('Bu Ay Gelir')}
            </span>

            <strong>
              {renderMetricValue(
                monthlyIncome,
                {
                  currency: true
                }
              )}
            </strong>

            <small>
              {t('Tahsilatlar ve ek gelirler')}
            </small>
          </div>

          <div className="dashboard-home-metric-icon">
            ₺
          </div>
        </button>
        )}

        <button
          type="button"
          className="dashboard-home-metric red"
          onClick={() =>
            onNavigate(
              'payments'
            )
          }
        >
          <div>
            <span>
              {t('Bekleyen Tahsilat')}
            </span>

            <strong>
              {renderMetricValue(
                totalOutstanding,
                {
                  currency: true
                }
              )}
            </strong>

            <small>
              {t('Açık aylık ödeme dönemleri')}
            </small>
          </div>

          <div className="dashboard-home-metric-icon">
            !
          </div>
        </button>
      </section>

      <section className="dashboard-home-card dashboard-home-lessons">
        <div className="dashboard-home-section-heading">
          <div>
            <h2>
              {t('Bugünkü Ders Programı')}
            </h2>

            <p>
              {t('Şu an süren ve sıradaki dersler')}
            </p>
          </div>

          <button
            type="button"
            className="dashboard-home-count-button"
            onClick={() =>
              onNavigate(
                'schedule'
              )
            }
          >
            {dashboardLoading
              ? renderValueSkeleton('4.5rem')
              : pastTodayLessonCount > 0
                ? t('{0} ders · {1} bitti', todayLessons.length, pastTodayLessonCount)
                : t('{0} ders', todayLessons.length)}
          </button>
        </div>

        <div className="dashboard-home-table-wrapper">
          <table className="dashboard-home-table">
            <thead>
              <tr>
                <th>{t('Saat')}</th>
                <th>{t('Ders')}</th>
                <th>{t('Öğretmen')}</th>
                <th>{t('Öğrenci')}</th>
                <th>
                  {t('Sınıf / Lokasyon')}
                </th>
                <th>{t('Süre')}</th>
                <th>{t('Durum')}</th>
              </tr>
            </thead>

            <tbody>
              {dashboardLoading ? (
                <tr>
                  <td
                    colSpan="7"
                    className="dashboard-home-empty-table"
                  >
                    {t('Dashboard verileri yükleniyor...')}
                  </td>
                </tr>
              ) : visibleTodayLessons.length >
                0 ? (
                visibleTodayLessons.map(
                  ({ lesson, isOngoing }) => (
                    <tr
                      key={
                        lesson.id
                      }
                      className={
                        isOngoing
                          ? 'dashboard-home-lesson-now'
                          : ''
                      }
                    >
                      <td className="dashboard-home-time-cell">
                        {isOngoing && (
                          <span className="dashboard-home-now-badge">
                            {t('Şimdi')}
                          </span>
                        )}
                        {lesson.time ||
                          '-'}
                      </td>

                      <td>
                        <strong className="dashboard-home-table-title">
                          {lesson.packageName ||
                            lesson.instrument ||
                            lesson.lessonName ||
                            t('Ders')}
                        </strong>
                      </td>

                      <td>
                        {findTeacherNameForLesson(
                          lesson
                        )}
                      </td>

                      <td>
                        {findStudentNameForLesson(
                          lesson
                        )}
                      </td>

                      <td>
                        {lesson.location ||
                          lesson.classroom ||
                          '-'}
                      </td>

                      <td>
                        {lesson.duration ||
                          '-'}
                      </td>

                      <td>
                        <span
                          className={getLessonStatusClass(
                            lesson.status,
                            'dashboard-home-status'
                          )}
                        >
                          {normalizeLessonStatus(
                            lesson.status
                          )}
                        </span>
                      </td>
                    </tr>
                  )
                )
              ) : (
                <tr>
                  <td
                    colSpan="7"
                    className="dashboard-home-empty-table"
                  >
                    {todayLessons.length > 0
                      ? t('Bugünkü derslerin hepsi tamamlandı.')
                      : t('Bugün için kayıtlı ders bulunmamaktadır.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!dashboardLoading && todayLessons.length > 0 && (
          <div className="dashboard-home-lessons-footer">
            <span>
              {hiddenTodayLessonCount > 0
                ? t('Bugün {0} ders daha var.', hiddenTodayLessonCount)
                : ''}
            </span>

            <button
              type="button"
              className="recent-report-link"
              onClick={() => onNavigate('schedule')}
            >
              {t('Tümünü Ders Programı\'nda gör →')}
            </button>
          </div>
        )}
      </section>

      <section className="dashboard-home-bottom-grid">
        <div className="dashboard-home-card dashboard-home-small-panel">
          <div className="dashboard-home-section-heading compact">
            <div>
              <h2>
                {t('Yaklaşan Tahsilatlar')}
              </h2>

              <p>
                {t('7 gün içindeki ve tolerans süresindeki ödemeler')}
              </p>
            </div>

            <button
              type="button"
              className="dashboard-home-panel-count"
              onClick={() =>
                onNavigate(
                  'payments'
                )
              }
            >
              {dashboardLoading
                ? renderValueSkeleton('2.2rem')
                : upcomingReceivables.length}
            </button>
          </div>

          <div className="dashboard-home-panel-content">
            {dashboardLoading ? (
              <div className="dashboard-home-empty-panel">
                {t('Tahsilat verileri yükleniyor...')}
              </div>
            ) : upcomingReceivables.length >
              0 ? (
              upcomingReceivables.map(
                (record) => (
                  <button
                    type="button"
                    className="dashboard-home-receivable-item"
                    key={
                      record.studentPackageId
                    }
                    onClick={() =>
                      onNavigate(
                        'payments'
                      )
                    }
                  >
                    <div>
                      <strong>
                        {record.studentName}
                      </strong>

                      <span>
                        {record.packageName}
                      </span>

                      <small
                        className={getReceivableStatusClass(
                          record
                        )}
                      >
                        {getReceivableStatusText(
                          record
                        )}
                      </small>
                    </div>

                    <b>
                      ₺
                      {formatPrice(
                        record.remainingDebt
                      )}
                    </b>
                  </button>
                )
              )
            ) : (
              <div className="dashboard-home-empty-panel">
                {t('Önümüzdeki 7 gün içinde yaklaşan tahsilat bulunmamaktadır.')}
              </div>
            )}
          </div>
        </div>

        <div className="dashboard-home-card dashboard-home-small-panel">
          <div className="dashboard-home-section-heading compact">
            <div>
              <h2>
                {t('Önemli Uyarılar')}
              </h2>

              <p>
                {t('Takip edilmesi gereken kritik kayıtlar')}
              </p>
            </div>

            <span className="dashboard-home-panel-count static">
              {dashboardLoading
                ? renderValueSkeleton('2.2rem')
                : alerts.length}
            </span>
          </div>

          <div className="dashboard-home-panel-content">
            {dashboardLoading ? (
              <div className="dashboard-home-empty-panel">
                {t('Uyarılar kontrol ediliyor...')}
              </div>
            ) : visibleAlerts.length >
              0 ? (
              visibleAlerts.map(
                (alertItem) => (
                  <button
                    type="button"
                    className="dashboard-home-alert-item"
                    key={
                      alertItem.id
                    }
                    onClick={() =>
                      alertItem.opensOverdueList
                        ? setShowOverdueList(true)
                        : alertItem.opensTeacherDebtList
                          ? setShowTeacherDebtList(true)
                          : onNavigate(
                              alertItem.page
                            )
                    }
                  >
                    <span
                      className={`dashboard-home-alert-dot ${alertItem.type}`}
                    />

                    <div>
                      <strong>
                        {alertItem.title}
                      </strong>

                      <span>
                        {alertItem.description}
                      </span>
                    </div>

                    <b>›</b>
                  </button>
                )
              )
            ) : (
              <div className="dashboard-home-success-panel">
                <span>✓</span>

                <div>
                  <strong>
                    {t('Kritik uyarı bulunmuyor')}
                  </strong>

                  <p>
                    {t('Tüm temel kayıtlar şu anda düzenli görünüyor.')}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {showTeacherDebtList && (
        <FormModal
          eyebrow={t('Önemli Uyarılar')}
          title={t('Bekleyen Öğretmen Hakedişleri')}
          description={t('Yapılan derslerden oluşan ve henüz ödenmemiş tutarlar; en yüksek bekleyen üstte.')}
          onClose={() => setShowTeacherDebtList(false)}
          size="large"
        >
          <div className="dashboard-overdue-table-wrap">
            <table className="lesson-table dashboard-overdue-table">
              <thead>
                <tr>
                  <th>{t('Öğretmen')}</th>
                  <th>{t('Yapılan Ders')}</th>
                  <th>{t('Toplam Hakediş')}</th>
                  <th>{t('Ödenen')}</th>
                  <th>{t('Bekleyen')}</th>
                  <th>{t('İşlem')}</th>
                </tr>
              </thead>

              <tbody>
                {teacherDebtError ? (
                  <tr>
                    <td colSpan="6" className="empty-table">
                      {teacherDebtError}
                    </td>
                  </tr>
                ) : !teacherDebtRows ? (
                  <tr>
                    <td colSpan="6" className="empty-table">
                      {t('Öğretmen hakedişleri yükleniyor...')}
                    </td>
                  </tr>
                ) : teacherDebtRows.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="empty-table">
                      {t('Bekleyen öğretmen hakedişi kalmadı.')}
                    </td>
                  </tr>
                ) : (
                  teacherDebtRows.map((summary) => (
                    <tr key={summary.teacher.id}>
                      <td>
                        <strong>
                          {summary.teacher.fullName ||
                            summary.teacher.name}
                        </strong>
                        {summary.teacher.branch && (
                          <small>{summary.teacher.branch}</small>
                        )}
                      </td>
                      <td>{summary.completedLessonCount}</td>
                      <td>₺{formatPrice(summary.totalEarning)}</td>
                      <td>₺{formatPrice(summary.totalPaid)}</td>
                      <td>
                        <strong className="dashboard-overdue-late">
                          ₺{formatPrice(summary.remainingPayment)}
                        </strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="save-button dashboard-overdue-collect"
                          onClick={() => {
                            setShowTeacherDebtList(false)
                            onPayTeacher(summary.teacher.id)
                          }}
                        >
                          {t('Ödeme Yap')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="form-actions dashboard-overdue-actions">
            <button
              type="button"
              className="cancel-button"
              onClick={() => setShowTeacherDebtList(false)}
            >
              {t('Kapat')}
            </button>
          </div>
        </FormModal>
      )}

      {showOverdueList && (
        <FormModal
          eyebrow={t('Önemli Uyarılar')}
          title={t('Kritik Gecikmiş Tahsilatlar')}
          description={t('Son ödeme tarihinden itibaren 3 günlük toleransı geçen alacaklar; en eski tarihli üstte.')}
          onClose={() => setShowOverdueList(false)}
          size="large"
        >
          <div className="dashboard-overdue-table-wrap">
            <table className="lesson-table dashboard-overdue-table">
              <thead>
                <tr>
                  <th>{t('Öğrenci')}</th>
                  <th>{t('Paket')}</th>
                  <th>{t('Vade Tarihi')}</th>
                  <th>{t('Gecikme')}</th>
                  <th>{t('Kalan Borç')}</th>
                  <th>{t('İşlem')}</th>
                </tr>
              </thead>

              <tbody>
                {overdueRecordsLoading ? (
                  <tr>
                    <td colSpan="6" className="empty-table">
                      {t('Gecikmiş tahsilatlar yükleniyor...')}
                    </td>
                  </tr>
                ) : criticalOverdueRecords.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="empty-table">
                      {t('Gecikmiş tahsilat kalmadı.')}
                    </td>
                  </tr>
                ) : (
                  criticalOverdueRecords.map((record) => (
                    <tr key={record.studentPackageId}>
                      <td>
                        <strong>{record.studentName}</strong>
                      </td>
                      <td>
                        {record.packageName}
                        {record.teacherName && (
                          <small>{record.teacherName}</small>
                        )}
                      </td>
                      <td>
                        {record.dueDate
                          ? formatDate(record.dueDate)
                          : '—'}
                      </td>
                      <td className="dashboard-overdue-late">
                        {t('{0} gün', record.daysLate)}
                      </td>
                      <td>
                        <strong>
                          ₺{formatPrice(record.remainingDebt)}
                        </strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="save-button dashboard-overdue-collect"
                          onClick={() => {
                            setShowOverdueList(false)
                            onCollectPayment(record)
                          }}
                        >
                          {t('Tahsilat Al')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="form-actions dashboard-overdue-actions">
            <button
              type="button"
              className="cancel-button"
              onClick={() => setShowOverdueList(false)}
            >
              {t('Kapat')}
            </button>

            <button
              type="button"
              className="save-button"
              onClick={() => {
                setShowOverdueList(false)
                onNavigate('payments')
              }}
            >
              {t('Tahsilat Sayfasına Git')}
            </button>
          </div>
        </FormModal>
      )}
    </div>
  )
}

export default Dashboard