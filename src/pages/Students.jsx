import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import RequiredStar from '../components/RequiredStar'

import {
  LoadingButton
} from '../components/AsyncState'

import {
  createStudent,
  deleteStudent,
  getStudentById,
  getStudentListCounts,
  getStudentsPage,
  extendStudentPackage,
  reactivateStudent,
  getStudentSettlementPreview,
  setStudentPassiveWithSettlement,
  settleStudentPackages,
  updateStudent
} from '../services/studentService'

import {
  getPaymentsByStudentPackage
} from '../services/paymentService'

import '../styles/students.css'

import {
  addMonthsToDate,
  formatDate,
  formatPrice,
  getTodayKey
} from '../utils/dateHelpers'

import {
  getPaymentAmount,
  getPaymentDate,
  getPaymentPeriod
} from '../utils/paymentSchedule'

import {
  areIdsEqual,
  formatPhoneNumber,
  isCompletePhoneNumber,
  isValidMobilePhone,
  normalizeStatusText,
  PHONE_INPUT_MAX_LENGTH
} from '../utils/textHelpers'


import {
  alertDialog,
  confirmDialog,
  notify,
  promptDialog
} from '../lib/feedback'
import { t, getLocale, tc } from '../i18n'
const createStudentPackageId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }

  return `student-package-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 9)}`
}

const PHONE_FIELD_NAMES = new Set([
  'phone',
  'guardian1Phone',
  'guardian2Phone'
])

function Students({
  students = [],
  setStudents,
  lessonPlans = [],
  packages = [],
  teachers = [],
  setLessonPlans,
  unsavedChanges,
  onUnsavedChangesChange,
  requestUnsavedAction,
  // Pasife alma (ayrılış hesaplaşması), hesap kapatma ve silme yalnız admin
  isAdmin = false
}) {
  const queryClient = useQueryClient()

  const [studentView, setStudentView] = useState('list')
  const [selectedStudent, setSelectedStudent] = useState(null)
  const [editingSection, setEditingSection] = useState(null)
  const [editForm, setEditForm] = useState(null)

  const emptyStudentForm = {
    tcNo: '',
    fullName: '',
    gender: '',
    birthDate: '',
    registerDate: '',
    phone: '',
    email: '',
    address: '',
    guardian1Id: '',
    guardian1Name: '',
    guardian1Relationship: '',
    guardian1Phone: '',
    guardian1Email: '',
    guardian1Address: '',
    guardian1SameAddress: false,
    guardian1IsPrimary: true,
    guardian1Notes: '',
    guardian2Id: '',
    guardian2Name: '',
    guardian2Relationship: '',
    guardian2Phone: '',
    guardian2Email: '',
    guardian2Address: '',
    guardian2SameAddress: false,
    guardian2IsPrimary: false,
    guardian2Notes: '',
    packageIds: [],
    enrolledPackages: [],
    lessonPlans: [],
    notes: '',
    isActive: true,
    status: 'Aktif',
    passiveDate: '',
    passiveReason: '',
    isArchived: false,
    archivedAt: '',
    archiveReason: '',
    retentionReviewDate: '',
    retentionStatus: 'Aktif Kayıt',
    isAnonymized: false,
    anonymizedAt: '',
    reactivatedAt: ''
  }

  const emptyPackageDraft = {
    packageId: '',
    teacherId: '',
    agreedPrice: '',
    firstPaymentDate: '',
    nextPaymentDate: ''
  }

  const [studentForm, setStudentForm] = useState(emptyStudentForm)
  const [packageDraft, setPackageDraft] = useState(emptyPackageDraft)
  const [editPackageDraft, setEditPackageDraft] =
    useState(emptyPackageDraft)

  /*
   * Yeni öğrenci formundaki paket düzenleme kimliği ile
   * kayıtlı öğrencinin paket düzenleme kimliği birbirinden ayrıldı.
   * Böylece bir öğrenciye birden fazla paket eklenebilir ve
   * yalnızca seçilen paket satırı güncellenebilir.
   */
  const [packageEditingId, setPackageEditingId] = useState(null)
  const [editPackageEditingId, setEditPackageEditingId] =
    useState(null)

  /*
   * Paket formu başlangıçta kapalıdır.
   * Kullanıcı yalnızca "Düzenle" veya "+ Yeni Paket Ekle"
   * butonuna bastığında ilgili form açılır.
   */
  const [packageEditorOpen, setPackageEditorOpen] =
    useState(false)
  const [editPackageEditorOpen, setEditPackageEditorOpen] =
    useState(false)

  const [statusFilter, setStatusFilter] = useState('active')

  const [
    studentListSearch,
    setStudentListSearch
  ] = useState('')

  const [
    studentListPackageId,
    setStudentListPackageId
  ] = useState('')

  const [
    studentListTeacherId,
    setStudentListTeacherId
  ] = useState('')

  const [
    studentListSort,
    setStudentListSort
  ] = useState('newest')

  const [
    studentListPage,
    setStudentListPage
  ] = useState(1)

  const [
    studentListPageSize,
    setStudentListPageSize
  ] = useState(10)

  const [
    studentListReloadKey,
    setStudentListReloadKey
  ] = useState(0)

  const [
    debouncedStudentListSearch,
    setDebouncedStudentListSearch
  ] = useState('')
  const [isCreatingPdf, setIsCreatingPdf] = useState(false)
  const [isSavingStudent, setIsSavingStudent] = useState(false)
  const [changingStudentStatus, setChangingStudentStatus] = useState(false)
  const [settlementModal, setSettlementModal] = useState(null)
  const [isSavingEdit, setIsSavingEdit] = useState(false)

  const [
    extendingPackageId,
    setExtendingPackageId
  ] = useState('')

  /*
   * ÖĞRENCİ EKRANI KAYDEDİLMEMİŞ DEĞİŞİKLİK TAKİBİ
   *
   * Aynı ekranda birbirinden bağımsız dört taslak bulunabilir:
   * - Yeni öğrenci formu
   * - Yeni öğrenci formundaki paket düzenleyici
   * - Kayıtlı öğrenci detay düzenlemesi
   * - Detay ekranındaki paket düzenleyici
   *
   * Ref kullanıldığı için ardışık işlemlerde eski state değeriyle
   * yanlış uyarı üretme riski oluşmaz.
   */
  const dirtyFlagsRef = useRef({
    studentForm: false,
    packageDraft: false,
    editForm: false,
    editPackageDraft: false
  })

  const publishUnsavedState = (dirtyFlags) => {
    const hasUnsavedChanges =
      Object.values(dirtyFlags).some(Boolean)

    if (hasUnsavedChanges) {
      if (unsavedChanges?.markDirty) {
        unsavedChanges.markDirty()
      } else if (
        typeof onUnsavedChangesChange === 'function'
      ) {
        onUnsavedChangesChange(true)
      }

      return
    }

    if (unsavedChanges?.markClean) {
      unsavedChanges.markClean()
    } else if (
      typeof onUnsavedChangesChange === 'function'
    ) {
      onUnsavedChangesChange(false)
    }
  }

  const updateDirtyFlags = (updates) => {
    const nextFlags = {
      ...dirtyFlagsRef.current,
      ...updates
    }

    dirtyFlagsRef.current = nextFlags
    publishUnsavedState(nextFlags)
  }

  const clearAllDirtyFlags = () => {
    const cleanFlags = {
      studentForm: false,
      packageDraft: false,
      editForm: false,
      editPackageDraft: false
    }

    dirtyFlagsRef.current = cleanFlags
    publishUnsavedState(cleanFlags)
  }

  const getUnsavedActionRequester = () =>
    unsavedChanges?.requestAction ||
    requestUnsavedAction

  /*
   * Sayfa veya ana görünüm değişikliği bütün öğrenci taslaklarını
   * etkileyebileceği için tüm dirty bilgileri temizlenir.
   */
  const runProtectedPageAction = (action) => {
    const hasUnsavedChanges =
      Object.values(dirtyFlagsRef.current).some(Boolean)

    if (!hasUnsavedChanges) {
      action()
      return
    }

    const requestAction =
      getUnsavedActionRequester()

    if (typeof requestAction === 'function') {
      requestAction(() => {
        clearAllDirtyFlags()
        action()
      })
      return
    }

    action()
  }

  /*
   * Yalnızca belirtilen alt taslakları kapatır.
   * Örneğin paket formu kapatıldığında ana öğrenci formunda
   * yapılmış değişiklikler kaybolmadığı için dirty kalmaya devam eder.
   */
  const runProtectedDraftAction = (
    draftKeys,
    action
  ) => {
    const keys = Array.isArray(draftKeys)
      ? draftKeys
      : [draftKeys]

    const hasTargetDraftChanges = keys.some(
      (key) => dirtyFlagsRef.current[key]
    )

    if (!hasTargetDraftChanges) {
      action()
      return
    }

    const requestAction =
      getUnsavedActionRequester()

    const discardTargetDrafts = () => {
      const updates = {}

      keys.forEach((key) => {
        updates[key] = false
      })

      updateDirtyFlags(updates)
      action()
    }

    if (typeof requestAction === 'function') {
      requestAction(discardTargetDrafts)
      return
    }

    discardTargetDrafts()
  }

  const activeTeachers = teachers.filter(
    (teacher) =>
      teacher.isActive !== false &&
      normalizeStatusText(teacher.status) !== 'pasif'
  )

  const getTeacherName = (teacher) =>
    teacher?.fullName || teacher?.name || ''

  const isStudentAnonymized = (student) =>
    student?.isAnonymized === true ||
    normalizeStatusText(student?.retentionStatus) ===
      'anonimleştirildi'

  /*
   * Arşiv aşaması kaldırıldı; eski "Arşiv" durumundaki kayıtlar
   * pasif öğrenci olarak ele alınır.
   */
  const isStudentActive = (student) =>
    student?.isActive !== false &&
    normalizeStatusText(student?.status) !== 'pasif' &&
    normalizeStatusText(student?.status) !== 'arşiv' &&
    student?.isArchived !== true

  const isStudentPassive = (student) =>
    !isStudentActive(student) && !isStudentAnonymized(student)

  const getPassiveDate = (student) =>
    student?.passiveDate || student?.archivedAt || ''

  const getStudentStatusLabel = (student) => {
    if (isStudentAnonymized(student)) {
      return 'Silinmiş'
    }

    if (isStudentPassive(student)) {
      return 'Pasif'
    }

    return 'Aktif'
  }

  const getStudentStatusClass = (student) => {
    if (isStudentAnonymized(student)) {
      return 'anonymized'
    }

    if (isStudentPassive(student)) {
      return 'passive'
    }

    return 'active'
  }

  const getStudentLessons = (student) =>
    lessonPlans.filter(
      (lesson) =>
        areIdsEqual(lesson.studentId, student.id) ||
        normalizeStatusText(lesson.studentName) ===
          normalizeStatusText(student.fullName)
    )

  /*
   * Öğrenci listesi TanStack Query ile sayfa/filtre bazında cache'lenir.
   * Sayfadan çıkıp geri dönüldüğünde son gerçek veri anında gösterilir;
   * veri stale ise arka planda sessizce yenilenir.
   */
  useEffect(() => {
    const timeoutId = window.setTimeout(
      () => {
        setDebouncedStudentListSearch(
          studentListSearch
        )
      },
      studentListSearch.trim()
        ? 350
        : 0
    )

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [studentListSearch])

  const studentListQuery = useQuery({
    queryKey: [
      'students',
      'list',
      {
        page: studentListPage,
        pageSize: studentListPageSize,
        status: statusFilter,
        searchText:
          debouncedStudentListSearch,
        packageId:
          studentListPackageId,
        teacherId:
          studentListTeacherId,
        sortOption:
          studentListSort
      }
    ],
    queryFn: () =>
      getStudentsPage({
        page: studentListPage,
        pageSize: studentListPageSize,
        status: statusFilter,
        searchText:
          debouncedStudentListSearch,
        packageId:
          studentListPackageId,
        teacherId:
          studentListTeacherId,
        sortOption:
          studentListSort
      }),
    enabled: studentView === 'list',
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false
  })

  const studentListCountsQuery = useQuery({
    queryKey: [
      'students',
      'counts'
    ],
    queryFn: getStudentListCounts,
    enabled: studentView === 'list',
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false
  })

  /*
   * Mevcut mutation akışlarını değiştirmeden koruyoruz.
   * studentListReloadKey arttığında aynı cache anahtarları stale olur;
   * eldeki veri kaybolmadan arka planda güncel kayıt çekilir.
   */
  useEffect(() => {
    if (studentListReloadKey === 0) {
      return
    }

    queryClient.invalidateQueries({
      queryKey: ['students']
    })
  }, [
    studentListReloadKey,
    queryClient
  ])

  const studentListRows =
    studentListQuery.data?.data ?? []

  const studentListTotal =
    Number(
      studentListQuery.data?.total ?? 0
    )

  const studentListCounts =
    studentListCountsQuery.data ?? {
      active: 0,
      passive: 0,
      all: 0
    }

  const studentListLoading =
    (
      studentListQuery.isPending &&
      !studentListQuery.data
    ) ||
    (
      studentListCountsQuery.isPending &&
      !studentListCountsQuery.data
    )

  const studentListError = (() => {
    if (studentListQuery.data) {
      return ''
    }

    const error =
      studentListQuery.error

    if (!error) {
      return ''
    }

    const isOffline =
      typeof navigator !== 'undefined' &&
      !navigator.onLine

    const errorMessage =
      String(
        error?.message || ''
      ).toLocaleLowerCase('tr-TR')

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

    return isOffline
      ? t('İnternet bağlantısı bulunamadı. Öğrenci listesi yüklenemedi.')
      : isNetworkError
        ? t('Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyiniz.')
        : t('Öğrenci listesi şu anda yüklenemedi.')
  })()

  /*
   * Silme/filtre değişimi sonrası mevcut sayfa artık yoksa
   * son geçerli sayfaya dön.
   */
  useEffect(() => {
    if (!studentListQuery.data) {
      return
    }

    const totalPages =
      Math.max(
        1,
        Math.ceil(
          studentListTotal /
            studentListPageSize
        )
      )

    if (
      studentListPage >
      totalPages
    ) {
      setStudentListPage(
        totalPages
      )
    }
  }, [
    studentListQuery.data,
    studentListTotal,
    studentListPage,
    studentListPageSize
  ])

  const studentListTotalPages =
    Math.max(
      1,
      Math.ceil(
        studentListTotal /
          studentListPageSize
      )
    )

  const studentListFirstRecord =
    studentListTotal === 0
      ? 0
      : (
          studentListPage -
          1
        ) *
          studentListPageSize +
        1

  const studentListLastRecord =
    Math.min(
      studentListPage *
        studentListPageSize,
      studentListTotal
    )

  const studentListPageItems =
    useMemo(() => {
      if (
        studentListTotalPages <= 7
      ) {
        return Array.from(
          {
            length:
              studentListTotalPages
          },
          (_, index) =>
            index + 1
        )
      }

      const items = [1]

      const startPage =
        Math.max(
          2,
          studentListPage - 1
        )

      const endPage =
        Math.min(
          studentListTotalPages - 1,
          studentListPage + 1
        )

      if (startPage > 2) {
        items.push(
          'start-ellipsis'
        )
      }

      for (
        let pageNumber =
          startPage;
        pageNumber <= endPage;
        pageNumber += 1
      ) {
        items.push(
          pageNumber
        )
      }

      if (
        endPage <
        studentListTotalPages - 1
      ) {
        items.push(
          'end-ellipsis'
        )
      }

      items.push(
        studentListTotalPages
      )

      return items
    }, [
      studentListPage,
      studentListTotalPages
    ])

  const changeStudentStatusFilter =
    (nextStatus) => {
      setStatusFilter(nextStatus)
      setStudentListPage(1)
    }

  const clearStudentListFilters =
    () => {
      setStudentListSearch('')
      setStudentListPackageId('')
      setStudentListTeacherId('')
      setStudentListSort('newest')
      setStudentListPage(1)
    }

  const isPackageActive = (item) =>
    item?.isActive !== false &&
    normalizeStatusText(item?.status) !== 'sonlandırıldı' &&
    normalizeStatusText(item?.status) !== 'pasif'

  const normalizeStudentPackages = (student) => {
    if (
      Array.isArray(student?.enrolledPackages) &&
      student.enrolledPackages.length > 0
    ) {
      return student.enrolledPackages.map((item, index) => {
        const teacherName =
          item.defaultTeacherName ||
          item.teacherName ||
          (typeof item.teacher === 'string'
            ? item.teacher
            : getTeacherName(item.teacher))

        const firstPaymentDate =
          item.firstPaymentDate ||
          item.nextPaymentDate ||
          item.dueDate ||
          ''

        const nextPaymentDate =
          item.nextPaymentDate ||
          firstPaymentDate

        const status =
          item.status ||
          (item.isActive === false ? 'Sonlandırıldı' : 'Aktif')

        const active =
          item.isActive !== false &&
          normalizeStatusText(status) !== 'sonlandırıldı' &&
          normalizeStatusText(status) !== 'pasif'

        return {
          ...item,
          studentPackageId: String(
            item.studentPackageId ||
              item.enrollmentId ||
              item.assignmentId ||
              `${student.id || 'student'}-${item.packageId || item.id}-${index}`
          ),
          packageId: item.packageId ?? item.id ?? '',
          packageName: item.packageName || item.name || 'Tanımsız Paket',
          instrument: item.instrument || item.branch || '',
          lessonDuration: item.lessonDuration || item.duration || '',
          lessonCount: Number(item.lessonCount || 0),
          monthlyFee: Number(
            item.agreedPrice ??
              item.monthlyFee ??
              item.totalPrice ??
              item.packagePrice ??
              0
          ),
          agreedPrice: Number(
            item.agreedPrice ??
              item.monthlyFee ??
              item.totalPrice ??
              item.packagePrice ??
              0
          ),
          teacherId:
            item.defaultTeacherId ||
            item.teacherId ||
            item.teacher?.id ||
            '',
          defaultTeacherId:
            item.defaultTeacherId ||
            item.teacherId ||
            item.teacher?.id ||
            '',
          teacherName,
          defaultTeacherName: teacherName,
          teacher: teacherName,
          paymentPeriod: item.paymentPeriod || 'Aylık',
          paymentDay:
            item.paymentDay ||
            (firstPaymentDate
              ? Number(String(firstPaymentDate).slice(8, 10))
              : ''),
          firstPaymentDate,
          nextPaymentDate,
          status: active ? 'Aktif' : 'Sonlandırıldı',
          isActive: active,
          endedAt: item.endedAt || '',
          endReason: item.endReason || ''
        }
      })
    }

    if (student?.packageId) {
      const teacherName =
        student.defaultTeacherName ||
        student.teacherName ||
        (typeof student.teacher === 'string'
          ? student.teacher
          : getTeacherName(student.teacher))

      const firstPaymentDate =
        student.firstPaymentDate ||
        student.nextPaymentDate ||
        ''

      const nextPaymentDate =
        student.nextPaymentDate ||
        firstPaymentDate

      return [
        {
          studentPackageId: String(
            student.studentPackageId ||
              `${student.id}-${student.packageId}`
          ),
          packageId: student.packageId,
          packageName: student.packageName || 'Tanımsız Paket',
          instrument: student.instrument || '',
          lessonDuration: student.lessonDuration || '',
          lessonCount: Number(student.lessonCount || 0),
          totalLessonCount: Number(
            student.totalLessonCount ??
            student.lessonCount ??
            0
          ),
          usedLessonCount: Number(
            student.usedLessonCount || 0
          ),
          remainingLessonCount: Number(
            student.remainingLessonCount ??
            student.totalLessonCount ??
            student.lessonCount ??
            0
          ),
          lessonRightsStatus:
            student.lessonRightsStatus ||
            'Devam Ediyor',
          monthlyFee: Number(
            student.agreedPrice ?? student.monthlyFee ?? 0
          ),
          agreedPrice: Number(
            student.agreedPrice ?? student.monthlyFee ?? 0
          ),
          teacherId:
            student.defaultTeacherId ||
            student.teacherId ||
            '',
          defaultTeacherId:
            student.defaultTeacherId ||
            student.teacherId ||
            '',
          teacherName,
          defaultTeacherName: teacherName,
          teacher: teacherName,
          paymentPeriod: student.paymentPeriod || 'Aylık',
          paymentDay:
            student.paymentDay ||
            (firstPaymentDate
              ? Number(String(firstPaymentDate).slice(8, 10))
              : ''),
          firstPaymentDate,
          nextPaymentDate,
          status: 'Aktif',
          isActive: true,
          endedAt: '',
          endReason: ''
        }
      ]
    }

    return []
  }

  const getActiveStudentPackages = (student) =>
    normalizeStudentPackages(student).filter(isPackageActive)

  const getPackageIds = (items) =>
    items
      .filter(isPackageActive)
      .map((item) => item.packageId)

  const syncLegacyFields = (studentData, enrolledPackages) => {
    const firstPackage =
      enrolledPackages.find(isPackageActive) ||
      enrolledPackages[0]

    return {
      ...studentData,
      enrolledPackages,
      packageIds: getPackageIds(enrolledPackages),
      packageId: firstPackage?.packageId || '',
      packageName: firstPackage?.packageName || '',
      instrument: firstPackage?.instrument || '',
      lessonDuration: firstPackage?.lessonDuration || '',
      lessonCount: firstPackage?.lessonCount || '',
      monthlyFee: firstPackage?.monthlyFee || '',
      agreedPrice: firstPackage?.agreedPrice || '',
      teacherId: firstPackage?.teacherId || '',
      defaultTeacherId: firstPackage?.defaultTeacherId || '',
      teacherName: firstPackage?.teacherName || '',
      defaultTeacherName: firstPackage?.defaultTeacherName || '',
      teacher: firstPackage?.teacher || '',
      paymentDay: firstPackage?.paymentDay || '',
      firstPaymentDate: firstPackage?.firstPaymentDate || '',
      nextPaymentDate: firstPackage?.nextPaymentDate || ''
    }
  }

  const getPackageSummary = (
    packageItem,
    teacher,
    draft,
    existingItem = null
  ) => {
    const teacherName = getTeacherName(teacher)
    const firstPaymentDate = draft.firstPaymentDate
    const nextPaymentDate =
      draft.nextPaymentDate || firstPaymentDate
    const agreedPrice = Number(
      draft.agreedPrice || packageItem.totalPrice || 0
    )

    return {
      ...(existingItem || {}),
      studentPackageId:
        existingItem?.studentPackageId ||
        createStudentPackageId(),
      packageId: packageItem.id,
      packageName: packageItem.name,
      instrument: packageItem.instrument,
      lessonDuration:
        packageItem.duration ||
        packageItem.lessonDuration ||
        '',
      lessonCount: Number(packageItem.lessonCount || 0),
      monthlyFee: agreedPrice,
      agreedPrice,
      teacherId: teacher.id,
      defaultTeacherId: teacher.id,
      teacherName,
      defaultTeacherName: teacherName,
      teacher: teacherName,
      paymentPeriod: existingItem?.paymentPeriod || 'Aylık',
      paymentDay: Number(String(firstPaymentDate).slice(8, 10)),
      firstPaymentDate,
      nextPaymentDate,
      status: existingItem?.status || 'Aktif',
      isActive: existingItem
        ? isPackageActive(existingItem)
        : true,
      endedAt: existingItem?.endedAt || '',
      endReason: existingItem?.endReason || ''
    }
  }

  const getPackagesText = (student) => {
    const activeItems = getActiveStudentPackages(student)
    const items = activeItems.length
      ? activeItems
      : normalizeStudentPackages(student)

    return items.length
      ? items.map((item) => item.packageName).join(', ')
      : '-'
  }

  /*
   * Ana öğrenci listesinde uzun paket adları yerine
   * yalnızca öğrencinin eğitim aldığı enstrümanlar gösterilir.
   * Paket ayrıntıları öğrenci detay ekranında korunur.
   */
  const getInstrumentsText = (student) => {
    if (student?.instrumentsText) {
      return student.instrumentsText
    }

    const activeItems = getActiveStudentPackages(student)
    const items = activeItems.length
      ? activeItems
      : normalizeStudentPackages(student)

    const instruments = [
      ...new Set(
        items
          .map((item) => item.instrument)
          .filter(Boolean)
      )
    ]

    return instruments.length
      ? instruments.join(', ')
      : '-'
  }

  const getTeachersText = (student) => {
    if (student?.teachersText) {
      return student.teachersText
    }

    const activeItems = getActiveStudentPackages(student)
    const items = activeItems.length
      ? activeItems
      : normalizeStudentPackages(student)

    const names = [
      ...new Set(
        items
          .map(
            (item) =>
              item.defaultTeacherName ||
              item.teacherName ||
              item.teacher
          )
          .filter(Boolean)
      )
    ]

    return names.length ? names.join(', ') : '-'
  }

  const getTotalFee = (student) =>
    student?.totalFee !== undefined
      ? Number(student.totalFee || 0)
      : getActiveStudentPackages(student).reduce(
      (total, item) =>
        total + Number(item.agreedPrice || item.monthlyFee || 0),
      0
    )

  const getNearestPaymentDate = (student) => {
    if (student?.nearestPaymentDate) {
      return student.nearestPaymentDate
    }

    const dates = getActiveStudentPackages(student)
      .map((item) => item.nextPaymentDate)
      .filter(Boolean)
      .sort()

    return dates[0] || ''
  }

  const handleStudentChange = (event) => {
    const {
      name,
      value,
      type,
      checked
    } = event.target

    updateDirtyFlags({
      studentForm: true
    })

    setStudentForm((current) => ({
      ...current,
      [name]:
        type === 'checkbox'
          ? checked
          : PHONE_FIELD_NAMES.has(name)
            ? formatPhoneNumber(value)
            : value
    }))
  }

  const handleEditChange = (event) => {
    const {
      name,
      value,
      type,
      checked
    } = event.target

    updateDirtyFlags({
      editForm: true
    })

    setEditForm((current) => ({
      ...current,
      [name]:
        type === 'checkbox'
          ? checked
          : PHONE_FIELD_NAMES.has(name)
            ? formatPhoneNumber(value)
            : value
    }))
  }

  const getPackageById = (packageId) =>
    packages.find((item) =>
      areIdsEqual(item.id, packageId)
    )

  const getTeacherById = (teacherId) =>
    teachers.find((item) =>
      areIdsEqual(item.id, teacherId)
    )

  const updatePackageDraftField = (
    setDraft,
    fieldName,
    value
  ) => {
    updateDirtyFlags({
      [setDraft === setEditPackageDraft
        ? 'editPackageDraft'
        : 'packageDraft']: true
    })

    setDraft((current) => {
      if (fieldName === 'packageId') {
        const selectedPackage = getPackageById(value)

        return {
          ...current,
          packageId: value,
          agreedPrice: selectedPackage
            ? String(
                selectedPackage.totalPrice ??
                  selectedPackage.monthlyFee ??
                  ''
              )
            : ''
        }
      }

      /*
       * Sonraki ödeme tarihi, ilk ödemeden 1 ay sonrası olarak önerilir.
       * Kullanıcı tarihi elle değiştirdiyse dokunulmaz.
       */
      if (fieldName === 'firstPaymentDate') {
        const previousSuggestion =
          current.firstPaymentDate
            ? addMonthsToDate(current.firstPaymentDate, 1)
            : ''

        const shouldMoveNextPayment =
          !current.nextPaymentDate ||
          current.nextPaymentDate === current.firstPaymentDate ||
          current.nextPaymentDate === previousSuggestion

        return {
          ...current,
          firstPaymentDate: value,
          nextPaymentDate: shouldMoveNextPayment
            ? (value ? addMonthsToDate(value, 1) : '')
            : current.nextPaymentDate
        }
      }

      return {
        ...current,
        [fieldName]: value
      }
    })
  }

  const validatePackageDraft = (draft) => {
    if (!draft.packageId) {
      notify(t('Paket seçiniz.'))
      return false
    }

    if (!draft.teacherId) {
      notify(t('Bu paket için varsayılan öğretmen seçiniz.'))
      return false
    }

    const agreedPrice = Number(
      draft.agreedPrice
    )

    if (
      draft.agreedPrice === '' ||
      !Number.isFinite(agreedPrice) ||
      agreedPrice <= 0
    ) {
      notify(t('Geçerli bir paket ücreti giriniz.'))
      return false
    }

    if (!draft.firstPaymentDate) {
      notify(t('İlk ödeme tarihini seçiniz.'))
      return false
    }

    if (!draft.nextPaymentDate) {
      notify(t('Sonraki ödeme tarihini seçiniz.'))
      return false
    }

    return true
  }

  const savePackageToForm = ({
    draft,
    target,
    setTarget,
    resetDraft,
    editingId,
    setEditingId,
    setEditorOpen
  }) => {
    if (!validatePackageDraft(draft)) return

    const selectedPackage = getPackageById(draft.packageId)
    const selectedTeacher = getTeacherById(draft.teacherId)

    if (!selectedPackage || !selectedTeacher) {
      notify(t('Paket veya öğretmen kaydı bulunamadı.'))
      return
    }

    const currentPackages = normalizeStudentPackages(target)
    const currentEditingItem = editingId
      ? currentPackages.find(
          (item) =>
            String(item.studentPackageId) ===
            String(editingId)
        )
      : null

    const duplicateActivePackage = currentPackages.some(
      (item) =>
        String(item.studentPackageId) !== String(editingId) &&
        String(item.packageId) === String(selectedPackage.id) &&
        isPackageActive(item)
    )

    if (duplicateActivePackage) {
      notify(
        t('Bu paket öğrenciye aktif olarak zaten tanımlanmış. Mevcut satırı düzenleyebilir veya sonlandırdıktan sonra yeni kayıt oluşturabilirsiniz.')
      )
      return
    }

    const packageRecord = getPackageSummary(
      selectedPackage,
      selectedTeacher,
      draft,
      currentEditingItem
    )

    const updatedPackages = currentEditingItem
      ? currentPackages.map((item) =>
          String(item.studentPackageId) === String(editingId)
            ? packageRecord
            : item
        )
      : [...currentPackages, packageRecord]

    setTarget((current) =>
      syncLegacyFields(current, updatedPackages)
    )

    if (setTarget === setEditForm) {
      updateDirtyFlags({
        editForm: true,
        editPackageDraft: false
      })
    } else {
      updateDirtyFlags({
        studentForm: true,
        packageDraft: false
      })
    }

    resetDraft(emptyPackageDraft)
    setEditingId(null)
    setEditorOpen(false)
  }

  const getPackageDraftKey = (setDraft) =>
    setDraft === setEditPackageDraft
      ? 'editPackageDraft'
      : 'packageDraft'

  const performStartPackageEdit = (
    item,
    setDraft,
    setEditingId,
    setEditorOpen
  ) => {
    setDraft({
      packageId: String(item.packageId || ''),
      teacherId: String(
        item.defaultTeacherId ||
          item.teacherId ||
          ''
      ),
      agreedPrice: String(
        item.agreedPrice ??
          item.monthlyFee ??
          ''
      ),
      firstPaymentDate: item.firstPaymentDate || '',
      nextPaymentDate:
        item.nextPaymentDate ||
        item.firstPaymentDate ||
        ''
    })

    setEditingId(item.studentPackageId)
    setEditorOpen(true)

    updateDirtyFlags({
      [getPackageDraftKey(setDraft)]: false
    })
  }

  const startPackageEdit = (
    item,
    setDraft,
    setEditingId,
    setEditorOpen
  ) => {
    runProtectedDraftAction(
      getPackageDraftKey(setDraft),
      () =>
        performStartPackageEdit(
          item,
          setDraft,
          setEditingId,
          setEditorOpen
        )
    )
  }

  const performOpenNewPackageEditor = (
    resetDraft,
    setEditingId,
    setEditorOpen
  ) => {
    resetDraft(emptyPackageDraft)
    setEditingId(null)
    setEditorOpen(true)

    updateDirtyFlags({
      [getPackageDraftKey(resetDraft)]: false
    })
  }

  const openNewPackageEditor = (
    resetDraft,
    setEditingId,
    setEditorOpen
  ) => {
    runProtectedDraftAction(
      getPackageDraftKey(resetDraft),
      () =>
        performOpenNewPackageEditor(
          resetDraft,
          setEditingId,
          setEditorOpen
        )
    )
  }

  const performCancelPackageEdit = (
    resetDraft,
    setEditingId,
    setEditorOpen
  ) => {
    resetDraft(emptyPackageDraft)
    setEditingId(null)
    setEditorOpen(false)

    updateDirtyFlags({
      [getPackageDraftKey(resetDraft)]: false
    })
  }

  const cancelPackageEdit = (
    resetDraft,
    setEditingId,
    setEditorOpen
  ) => {
    runProtectedDraftAction(
      getPackageDraftKey(resetDraft),
      () =>
        performCancelPackageEdit(
          resetDraft,
          setEditingId,
          setEditorOpen
        )
    )
  }

  /*
   * Bu işlem yalnızca henüz kaydedilmemiş yeni öğrenci formunda kullanılır.
   * Kayıtlı öğrencilerde geçmiş bağlantıları korumak için paket silinmez,
   * sonlandırılır.
   */
  const removeUnsavedPackageFromForm = async (
    target,
    setTarget,
    studentPackageId
  ) => {
    const isConfirmed = await confirmDialog(
      t('Bu paket henüz öğrenci kaydı oluşturulmadan kaldırılacak. Devam etmek istiyor musunuz?')
    )

    if (!isConfirmed) return

    const updatedPackages = normalizeStudentPackages(target).filter(
      (item) =>
        String(item.studentPackageId) !==
        String(studentPackageId)
    )

    setTarget((current) =>
      syncLegacyFields(current, updatedPackages)
    )

    updateDirtyFlags({
      studentForm: true
    })

    if (
      String(packageEditingId) ===
      String(studentPackageId)
    ) {
      performCancelPackageEdit(
        setPackageDraft,
        setPackageEditingId,
        setPackageEditorOpen
      )
    }
  }


  const handleExtendStudentPackage =
    async (packageItem) => {
      if (
        !selectedStudent ||
        extendingPackageId
      ) {
        return
      }

      if (!isPackageActive(packageItem)) {
        notify(
          t('Sonlandırılmış paket uzatılamaz.')
        )
        return
      }

      const currentTotal =
        Number(
          packageItem.totalLessonCount ??
          packageItem.lessonCount ??
          0
        )

      const defaultExtension =
        Number(
          packageItem.lessonCount ||
          1
        )

      const inputValue =
        await promptDialog({
          title: t('{0} paketine ders ekle', packageItem.packageName),
          message: t('Mevcut toplam ders hakkı: {0}', currentTotal),
          label: t('Eklenecek ders sayısı'),
          inputType: 'number',
          min: 1,
          defaultValue: String(defaultExtension),
          hint: t('Önerilen: {0} ders (paketteki ders sayısı)', defaultExtension),
          confirmText: t('Dersleri Ekle'),
          validate: (value) =>
            Number.isInteger(Number(value)) && Number(value) > 0
              ? ''
              : 'Pozitif bir tam sayı giriniz.'
        })

      if (inputValue === null) {
        return
      }

      const lessonCountToAdd =
        Number(inputValue)

      if (
        !Number.isInteger(
          lessonCountToAdd
        ) ||
        lessonCountToAdd <= 0
      ) {
        notify(
          t('Eklenecek ders sayısı pozitif bir tam sayı olmalıdır.')
        )
        return
      }

      setExtendingPackageId(
        packageItem.studentPackageId
      )

      try {
        const updatedStudent =
          await extendStudentPackage(
            packageItem.studentPackageId,
            lessonCountToAdd
          )

        setStudents((current) =>
          current.map((student) =>
            areIdsEqual(
              student.id,
              updatedStudent.id
            )
              ? updatedStudent
              : student
          )
        )

        setSelectedStudent(
          updatedStudent
        )

        setEditForm({
          ...updatedStudent
        })

        setStudentListReloadKey(
          (current) =>
            current + 1
        )
      } catch (error) {
        console.error(
          'Paket uzatma hatası:',
          error
        )

        notify(
          error instanceof Error
            ? error.message
            : t('Paket uzatılamadı.')
        )
      } finally {
        setExtendingPackageId('')
      }
    }

  const togglePackageStatusInForm = async (
    target,
    setTarget,
    studentPackageId
  ) => {
    const currentPackages = normalizeStudentPackages(target)
    const selectedPackage = currentPackages.find(
      (item) =>
        String(item.studentPackageId) ===
        String(studentPackageId)
    )

    if (!selectedPackage) return

    if (isPackageActive(selectedPackage)) {
      const reason = await promptDialog({
        title: t('{0} sonlandırılacak', selectedPackage.packageName),
        message: t('Paket geçmiş kayıtlarda korunur; yeni ders ve tahsilat girilemez.'),
        label: t('Sonlandırma nedeni'),
        defaultValue: 'Paket tamamlandı',
        confirmText: t('Paketi Sonlandır'),
        tone: 'danger'
      })

      if (reason === null) return

      const updatedPackages = currentPackages.map((item) =>
        String(item.studentPackageId) ===
        String(studentPackageId)
          ? {
              ...item,
              isActive: false,
              status: 'Sonlandırıldı',
              endedAt: getTodayKey(),
              endReason:
                reason.trim() || 'Belirtilmedi'
            }
          : item
      )

      setTarget((current) =>
        syncLegacyFields(current, updatedPackages)
      )

      updateDirtyFlags({
        editForm: true
      })

      if (
        String(editPackageEditingId) ===
        String(studentPackageId)
      ) {
        performCancelPackageEdit(
          setEditPackageDraft,
          setEditPackageEditingId,
          setEditPackageEditorOpen
        )
      }

      return
    }

    const duplicateActivePackage = currentPackages.some(
      (item) =>
        String(item.studentPackageId) !==
          String(studentPackageId) &&
        String(item.packageId) ===
          String(selectedPackage.packageId) &&
        isPackageActive(item)
    )

    if (duplicateActivePackage) {
      notify(
        t('Aynı paket için başka bir aktif kayıt bulunduğundan bu kayıt yeniden aktifleştirilemez.')
      )
      return
    }

    const confirmActivation = await confirmDialog(
      t('{0} paketini yeniden aktifleştirmek istiyor musunuz?', selectedPackage.packageName)
    )

    if (!confirmActivation) return

    const updatedPackages = currentPackages.map((item) =>
      String(item.studentPackageId) ===
      String(studentPackageId)
        ? {
            ...item,
            isActive: true,
            status: 'Aktif',
            endedAt: '',
            endReason: ''
          }
        : item
    )

    setTarget((current) =>
      syncLegacyFields(current, updatedPackages)
    )

    updateDirtyFlags({
      editForm: true
    })
  }

  const validateStudentData = (data, requirePaymentDates = true) => {
    const enrolledPackages = normalizeStudentPackages(data)
    const activePackages =
      enrolledPackages.filter(isPackageActive)

    if (!String(data.tcNo || '').trim()) {
      notify(t('TC Kimlik No zorunludur.'))
      return false
    }

    if (!/^[0-9]{11}$/.test(String(data.tcNo).trim())) {
      notify(t('TC Kimlik No 11 haneli olmalıdır.'))
      return false
    }

    if (!String(data.fullName || '').trim()) {
      notify(t('Ad soyad zorunludur.'))
      return false
    }

    if (!String(data.registerDate || '').trim()) {
      notify(t('Kayıt tarihi zorunludur.'))
      return false
    }

    if (!String(data.phone || '').trim()) {
      notify(t('Cep telefonu zorunludur.'))
      return false
    }

    if (!isValidMobilePhone(data.phone)) {
      notify(t('Cep telefonu 05xx xxx xx xx biçiminde 11 haneli olmalıdır.'))
      return false
    }

    if (
      ['guardian1Phone', 'guardian2Phone'].some(
        (field) =>
          String(data[field] || '').trim() &&
          !isCompletePhoneNumber(data[field])
      )
    ) {
      notify(t('Veli telefonu 0 ile başlayan 11 haneli olmalıdır.'))
      return false
    }

    if (!enrolledPackages.length) {
      notify(t('En az bir paket eklemelisiniz.'))
      return false
    }

    if (
      isStudentActive(data) &&
      !activePackages.length
    ) {
      notify(t('Aktif öğrencinin en az bir aktif paketi bulunmalıdır.'))
      return false
    }

    if (
      activePackages.some(
        (item) =>
          !item.teacherId &&
          !String(item.teacherName || item.teacher || '').trim()
      )
    ) {
      notify(t('Her paket için öğretmen seçilmelidir.'))
      return false
    }

    if (
      requirePaymentDates &&
      activePackages.some((item) => !item.nextPaymentDate)
    ) {
      notify(t('Her paket için ödeme tarihi seçilmelidir.'))
      return false
    }

    return true
  }

  const handleStudentSubmit = async (event) => {
    event.preventDefault()

    if (isSavingStudent) {
      return
    }

    if (!validateStudentData(studentForm, true)) {
      return
    }

    setIsSavingStudent(true)

    try {
      const savedStudent =
        await createStudent(studentForm)

      notify.success(t('Öğrenci kaydedildi.'))

      setStudents((current) => [
        savedStudent,
        ...current
      ])

      setStudentListPage(1)
      setStudentListReloadKey(
        (current) => current + 1
      )

      setStudentForm(emptyStudentForm)
      setPackageDraft(emptyPackageDraft)
      setPackageEditingId(null)
      setPackageEditorOpen(false)

      clearAllDirtyFlags()
      setStudentView('list')
    } catch (error) {
      console.error(
        'Öğrenci kaydetme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğrenci kaydedilemedi.')
      )
    } finally {
      setIsSavingStudent(false)
    }
  }

  const performShowStudentDetail = (student) => {
    const normalizedStudent = syncLegacyFields(
      student,
      normalizeStudentPackages(student)
    )

    clearAllDirtyFlags()
    setSelectedStudent(normalizedStudent)
    setEditForm({ ...normalizedStudent })
    setEditingSection(null)
    setEditPackageDraft(emptyPackageDraft)
    setEditPackageEditingId(null)
    setEditPackageEditorOpen(false)
    setStudentView('detail')
  }

  const showStudentDetail = (student) => {
    runProtectedPageAction(
      async () => {
        try {
          const fullStudent =
            await queryClient.fetchQuery({
              queryKey: [
                'students',
                'detail',
                String(student.id)
              ],
              queryFn: () =>
                getStudentById(
                  student.id
                )
            })

          performShowStudentDetail(
            fullStudent
          )
        } catch (error) {
          console.error(
            'Öğrenci detayı alınamadı:',
            error
          )

          notify(
            error instanceof Error
              ? error.message
              : t('Öğrenci detayı alınamadı.')
          )
        }
      }
    )
  }

  const performStartEditSection = (sectionName) => {
    setEditingSection(sectionName)
    setEditForm({
      ...selectedStudent,
      phone: formatPhoneNumber(selectedStudent.phone),
      guardian1Phone: formatPhoneNumber(selectedStudent.guardian1Phone),
      guardian2Phone: formatPhoneNumber(selectedStudent.guardian2Phone),
      enrolledPackages:
        normalizeStudentPackages(selectedStudent)
    })

    setEditPackageDraft(emptyPackageDraft)
    setEditPackageEditingId(null)
    setEditPackageEditorOpen(false)

    updateDirtyFlags({
      editForm: false,
      editPackageDraft: false
    })
  }

  const startEditSection = (sectionName) => {
    if (editingSection === sectionName) {
      return
    }

    runProtectedDraftAction(
      ['editForm', 'editPackageDraft'],
      () => performStartEditSection(sectionName)
    )
  }

  const performCancelEdit = () => {
    setEditingSection(null)
    setEditForm({ ...selectedStudent })
    setEditPackageDraft(emptyPackageDraft)
    setEditPackageEditingId(null)
    setEditPackageEditorOpen(false)

    updateDirtyFlags({
      editForm: false,
      editPackageDraft: false
    })
  }

  const cancelEdit = () => {
    runProtectedDraftAction(
      ['editForm', 'editPackageDraft'],
      performCancelEdit
    )
  }

  const saveEdit = async () => {
    if (!selectedStudent || isSavingEdit) {
      return
    }

    if (
      !validateStudentData(
        editForm,
        editingSection === 'education'
      )
    ) {
      return
    }

    setIsSavingEdit(true)

    try {
      const savedStudent =
        await updateStudent(
          selectedStudent.id,
          editForm
        )

      notify.success(t('Öğrenci bilgileri güncellendi.'))

      setStudents((current) =>
        current.map((student) =>
          areIdsEqual(
            student.id,
            selectedStudent.id
          )
            ? savedStudent
            : student
        )
      )

      setSelectedStudent(savedStudent)
      setEditForm(savedStudent)
      setStudentListReloadKey(
        (current) => current + 1
      )
      setEditingSection(null)
      setEditPackageDraft(emptyPackageDraft)
      setEditPackageEditingId(null)
      setEditPackageEditorOpen(false)

      updateDirtyFlags({
        editForm: false,
        editPackageDraft: false
      })
    } catch (error) {
      console.error(
        'Öğrenci güncelleme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğrenci güncellenemedi.')
      )
    } finally {
      setIsSavingEdit(false)
    }
  }

  const returnToStudentList = () => {
    runProtectedPageAction(() => {
      setStudentForm(emptyStudentForm)
      setPackageDraft(emptyPackageDraft)
      setPackageEditingId(null)
      setPackageEditorOpen(false)
      setSelectedStudent(null)
      setEditForm(null)
      setEditingSection(null)
      setEditPackageDraft(emptyPackageDraft)
      setEditPackageEditingId(null)
      setEditPackageEditorOpen(false)
      clearAllDirtyFlags()
      setStudentView('list')
    })
  }

  const openNewStudentForm = () => {
    runProtectedPageAction(() => {
      setStudentForm(emptyStudentForm)
      setPackageDraft(emptyPackageDraft)
      setPackageEditingId(null)
      setPackageEditorOpen(false)
      clearAllDirtyFlags()
      setStudentView('form')
    })
  }

  const runAfterDiscardingDetailDraft = (action) => {
    runProtectedDraftAction(
      ['editForm', 'editPackageDraft'],
      () => {
        performCancelEdit()
        action()
      }
    )
  }

  const updateSelectedStudentState = (updatedStudent) => {
    setSelectedStudent(updatedStudent)
    setEditForm({ ...updatedStudent })
  }

  const saveStudentLifecycleUpdate = (updatedStudent) => {
    setStudents((current) =>
      current.map((student) =>
        areIdsEqual(student.id, updatedStudent.id)
          ? updatedStudent
          : student
      )
    )

    updateSelectedStudentState(updatedStudent)
    setEditingSection(null)
    setStudentListReloadKey(
      (current) => current + 1
    )
  }

  const hasOpenStudentPackages = (student) =>
    (student?.enrolledPackages || []).some(
      (item) => item.isActive !== false
    )

  const getSettlementBalance = (row) =>
    Math.round(
      (Number(row.amount || 0) -
        Number(row.paidAmount || 0)) *
        100
    ) / 100

  const openSettlementModal = async (mode) => {
    if (!selectedStudent || changingStudentStatus) {
      return
    }

    setSettlementModal({
      mode,
      studentId: selectedStudent.id,
      studentName: selectedStudent.fullName,
      reason: '',
      rows: [],
      loading: true,
      saving: false,
      error: ''
    })

    try {
      const preview =
        await getStudentSettlementPreview(
          selectedStudent.id
        )

      setSettlementModal((current) =>
        current
          ? {
              ...current,
              loading: false,
              rows: preview.map((row) => ({
                ...row,
                amount: String(
                  row.suggestedAmount
                ),
                note: ''
              }))
            }
          : current
      )
    } catch (error) {
      setSettlementModal((current) =>
        current
          ? {
              ...current,
              loading: false,
              error:
                error instanceof Error
                  ? error.message
                  : 'Paket hesap bilgileri alınamadı.'
            }
          : current
      )
    }
  }

  const closeSettlementModal = () => {
    if (settlementModal?.saving) {
      return
    }

    setSettlementModal(null)
  }

  const updateSettlementRow = (
    studentPackageId,
    field,
    value
  ) => {
    setSettlementModal((current) =>
      current
        ? {
            ...current,
            rows: current.rows.map((row) =>
              row.studentPackageId ===
              studentPackageId
                ? {
                    ...row,
                    [field]: value
                  }
                : row
            )
          }
        : current
    )
  }

  const submitSettlement = async () => {
    if (!settlementModal || settlementModal.saving) {
      return
    }

    const isPassiveMode =
      settlementModal.mode === 'passive'

    const cleanReason =
      settlementModal.reason.trim()

    if (isPassiveMode && !cleanReason) {
      notify(t('Pasife alma nedenini yazınız.'))
      return
    }

    const invalidRow =
      settlementModal.rows.find(
        (row) =>
          String(row.amount).trim() === '' ||
          !Number.isFinite(Number(row.amount)) ||
          Number(row.amount) < 0
      )

    if (invalidRow) {
      notify(
        t('{0} için alınması gereken toplam tutarı giriniz.', invalidRow.packageName)
      )
      return
    }

    setSettlementModal((current) => ({
      ...current,
      saving: true
    }))
    setChangingStudentStatus(true)

    try {
      const updatedStudent = isPassiveMode
        ? await setStudentPassiveWithSettlement(
            settlementModal.studentId,
            cleanReason,
            getTodayKey(),
            settlementModal.rows
          )
        : await settleStudentPackages(
            settlementModal.studentId,
            settlementModal.rows
          )

      notify.success(isPassiveMode ? t('Öğrenci pasife alındı.') : t('Hesap kapatma kaydedildi.'))

      saveStudentLifecycleUpdate(
        updatedStudent
      )

      queryClient.invalidateQueries({
        queryKey: ['student-settlements']
      })

      if (isPassiveMode) {
        if (
          typeof setLessonPlans ===
          'function'
        ) {
          setLessonPlans((current) =>
            current.filter(
              (lesson) =>
                !areIdsEqual(
                  lesson.studentId,
                  settlementModal.studentId
                )
            )
          )
        }

        if (
          typeof window !==
          'undefined'
        ) {
          window.dispatchEvent(
            new CustomEvent(
              'arti-akademi-lesson-occurrences-stale'
            )
          )
        }
      }

      setSettlementModal(null)
    } catch (error) {
      console.error(
        'Hesap kapatma hatası:',
        error
      )

      setSettlementModal((current) =>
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
          : t('İşlem tamamlanamadı.')
      )
    } finally {
      setChangingStudentStatus(false)
    }
  }

  const handleToggleStudentStatus = async () => {
    if (!selectedStudent || changingStudentStatus) {
      return
    }

    if (isStudentActive(selectedStudent)) {
      await openSettlementModal('passive')
      return
    }

    const confirmActivation = await confirmDialog(
      t('{0} adlı öğrenciyi yeniden aktifleştirmek istediğinize emin misiniz?', selectedStudent.fullName)
    )

    if (!confirmActivation) {
      return
    }

    setChangingStudentStatus(true)

    try {
      const updatedStudent =
        await reactivateStudent(
          selectedStudent.id,
          getTodayKey()
        )

      notify.success(t('Öğrenci yeniden aktif edildi.'))

      saveStudentLifecycleUpdate(
        updatedStudent
      )
    } catch (error) {
      console.error(
        'Öğrenci aktifleştirme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğrenci aktifleştirilemedi.')
      )
    } finally {
      setChangingStudentStatus(false)
    }
  }

  const handleDeleteStudent = async () => {
    if (
      !selectedStudent ||
      changingStudentStatus
    ) {
      return
    }

    if (!isStudentPassive(selectedStudent)) {
      notify(
        t('Yalnızca pasif öğrenciler silinebilir. Önce öğrenciyi pasife alınız.')
      )
      return
    }

    const studentName = String(
      selectedStudent.fullName || ''
    ).trim()

    const typedName = await promptDialog({
      title: `${studentName} silinecek`,
      message:
        t('Kişisel bilgiler (TC, telefon, adres, veli bilgileri) kalıcı olarak silinir ve öğrenci hiçbir listede görünmez. Geçmiş tahsilat ve dersler raporlar bozulmasın diye "Silinmiş Öğrenci" adıyla korunur.\n\nBu işlem geri alınamaz.'),
      label: t('Onaylamak için öğrencinin adını yazın'),
      placeholder: studentName,
      confirmText: t('Öğrenciyi Sil'),
      tone: 'danger',
      validate: (value) =>
        normalizeStatusText(value) === normalizeStatusText(studentName)
          ? ''
          : 'Yazılan ad öğrencinin adıyla eşleşmiyor.'
    })

    if (typedName === null) {
      return
    }

    if (
      normalizeStatusText(typedName) !==
      normalizeStatusText(studentName)
    ) {
      notify(
        t('Yazılan ad öğrencinin adıyla eşleşmiyor. Silme işlemi yapılmadı.')
      )
      return
    }

    setChangingStudentStatus(true)

    try {
      const { result } =
        await deleteStudent(
          selectedStudent.id
        )

      if (result === 'anonymized') {
        const updatedStudent =
          await getStudentById(
            selectedStudent.id
          )

        setStudents((current) =>
          current.map((student) =>
            areIdsEqual(
              student.id,
              updatedStudent.id
            )
              ? updatedStudent
              : student
          )
        )
      } else {
        setStudents((current) =>
          current.filter(
            (student) =>
              !areIdsEqual(
                student.id,
                selectedStudent.id
              )
          )
        )
      }

      setStudentListReloadKey(
        (current) => current + 1
      )
      setSelectedStudent(null)
      setEditForm(null)
      setEditingSection(null)
      clearAllDirtyFlags()
      setStudentView('list')

      notify.success(
        result === 'anonymized'
          ? t('{0} silindi. Geçmiş tahsilat ve ders kayıtları raporlarda "Silinmiş Öğrenci" olarak korunuyor.', studentName)
          : t('{0} tüm kayıtlarıyla birlikte silindi.', studentName)
      )
    } catch (error) {
      if (error?.isBlocked) {
        await alertDialog({
          title: t('Öğrenci silinemez'),
          message: error.message
        })
        return
      }

      console.error(
        'Öğrenci silme hatası:',
        error
      )

      notify(
        error instanceof Error
          ? error.message
          : t('Öğrenci silinemedi.')
      )
    } finally {
      setChangingStudentStatus(false)
    }
  }

  const exportStudentsToExcel = async () => {
    const activeStudentsForExcel =
      students
        .filter(
          (student) =>
            isStudentActive(student) &&
            !isStudentAnonymized(student)
        )
        .sort((first, second) =>
          String(
            first.fullName || ''
          ).localeCompare(
            String(
              second.fullName || ''
            ),
            'tr-TR'
          )
        )

    if (
      activeStudentsForExcel.length === 0
    ) {
      notify(
        t('Excel’e aktarılacak aktif öğrenci bulunmamaktadır.')
      )
      return
    }

    try {
      /*
       * ExcelJS yalnızca düğmeye basıldığında yüklenir.
       * Çıktı, günlük kullanım için sade bir aktif öğrenci
       * listesi olarak hazırlanır.
       */
      const excelModule =
        await import('exceljs')

      const ExcelJS =
        excelModule.default ||
        excelModule

      const workbook =
        new ExcelJS.Workbook()

      workbook.creator =
        t('Eğitim Yönetim Paneli')

      workbook.company =
        t('Eğitim Yönetim Paneli')

      workbook.subject =
        t('Aktif Öğrenci Listesi')

      workbook.created =
        new Date()

      const worksheet =
        workbook.addWorksheet(
          t('Aktif Öğrenci Listesi'),
          {
            properties: {
              defaultRowHeight: 22
            },
            pageSetup: {
              paperSize: 9,
              orientation: 'portrait',
              fitToPage: true,
              fitToWidth: 1,
              fitToHeight: 0,
              margins: {
                left: 0.4,
                right: 0.4,
                top: 0.5,
                bottom: 0.5,
                header: 0.2,
                footer: 0.2
              }
            }
          }
        )

      worksheet.columns = [
        {
          key: 'fullName',
          width: 34
        },
        {
          key: 'gender',
          width: 14
        },
        {
          key: 'phone',
          width: 22
        }
      ]

      worksheet.mergeCells('A1:C1')

      const titleCell =
        worksheet.getCell('A1')

      titleCell.value =
        t('EĞİTİM YÖNETİM PANELİ - AKTİF ÖĞRENCİ LİSTESİ')

      titleCell.font = {
        name: 'Calibri',
        size: 14,
        bold: true,
        color: {
          argb: 'FF111827'
        }
      }

      titleCell.alignment = {
        horizontal: 'left',
        vertical: 'middle'
      }

      worksheet.getRow(1).height = 26

      worksheet.mergeCells('A2:C2')

      const infoCell =
        worksheet.getCell('A2')

      infoCell.value =
        t('Oluşturulma tarihi: {0}  •  Aktif öğrenci: {1}', new Date().toLocaleDateString(
          getLocale()
        ), activeStudentsForExcel.length)

      infoCell.font = {
        name: 'Calibri',
        size: 10,
        italic: true,
        color: {
          argb: 'FF475569'
        }
      }

      infoCell.alignment = {
        horizontal: 'left',
        vertical: 'middle'
      }

      worksheet.getRow(2).height = 24

      const headerRow =
        worksheet.getRow(4)

      headerRow.values = [
        'Ad Soyad',
        'Cinsiyet',
        'Telefon'
      ]

      headerRow.height = 28

      headerRow.eachCell(
        (cell) => {
          cell.font = {
            name: 'Calibri',
            size: 10,
            bold: true,
            color: {
              argb: 'FF111827'
            }
          }

          cell.alignment = {
            horizontal: 'left',
            vertical: 'middle'
          }

          cell.border = {
            bottom: {
              style: 'thin',
              color: {
                argb: 'FF9CA3AF'
              }
            }
          }
        }
      )

      activeStudentsForExcel.forEach(
        (student, index) => {
          const row =
            worksheet.addRow({
              fullName:
                student.fullName ||
                student.name ||
                '-',
              gender:
                student.gender ||
                '-',
              phone:
                student.phone ||
                '-'
            })

          row.height = 25

          row.eachCell(
            {
              includeEmpty: true
            },
            (cell) => {
              cell.font = {
                name: 'Calibri',
                size: 11,
                color: {
                  argb: 'FF334155'
                }
              }

              cell.alignment = {
                vertical: 'middle'
              }

              cell.border = {
                bottom: {
                  style: 'hair',
                  color: {
                    argb: 'FFD1D5DB'
                  }
                }
              }
            }
          )
        }
      )

      worksheet.headerFooter.oddFooter =
        '&L' + t('Eğitim Yönetim Paneli') +
        '&C' + t('Sayfa') + ' &P / &N' +
        '&R' + t('Aktif Öğrenci Listesi')

      const buffer =
        await workbook.xlsx.writeBuffer()

      const blob =
        new Blob(
          [buffer],
          {
            type:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          }
        )

      const url =
        URL.createObjectURL(blob)

      const link =
        document.createElement('a')

      link.href = url
      link.download =
        `aktif-ogrenci-listesi-${getTodayKey()}.xlsx`

      document.body.appendChild(link)
      link.click()
      link.remove()

      window.setTimeout(
        () =>
          URL.revokeObjectURL(url),
        100
      )
    } catch (error) {
      console.error(
        'Aktif öğrenci Excel dosyası oluşturulamadı:',
        error
      )

      notify(
        t('Excel dosyası oluşturulamadı. ExcelJS paketinin kurulu olduğundan emin olun.')
      )
    }
  }

  const handleCreateStudentPdf = async () => {
    if (!selectedStudent) {
      notify(t('PDF oluşturulacak öğrenci bulunamadı.'))
      return
    }

    if (editingSection) {
      notify(
        t('PDF oluşturmadan önce açık olan düzenlemeyi kaydedin veya iptal edin.')
      )
      return
    }

    setIsCreatingPdf(true)

    try {
      /*
       * PDF kütüphanesi yalnızca kullanıcı PDF düğmesine bastığında yüklenir.
       * Bu sayede öğrenci ekranının ilk açılışı gereksiz yere yavaşlamaz.
       */
      const [pdfMakeModule, pdfFontsModule] = await Promise.all([
        import('pdfmake/build/pdfmake.js'),
        import('pdfmake/build/vfs_fonts.js')
      ])

      const pdfMake = pdfMakeModule.default || pdfMakeModule
      const pdfFonts = pdfFontsModule.default || pdfFontsModule

      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(pdfFonts)
      } else if (pdfFonts?.pdfMake?.vfs) {
        pdfMake.vfs = pdfFonts.pdfMake.vfs
      } else if (pdfFonts?.vfs) {
        pdfMake.vfs = pdfFonts.vfs
      }

      const safeText = (value) => {
        const text = String(value ?? '').trim()
        return text || '-'
      }

      const studentPackages = normalizeStudentPackages(
        selectedStudent
      )

      /*
       * Öğrenci listesi artık bütün tahsilatları bellekte tutmuyor.
       * PDF hazırlanırken öğrencinin her paketine ait aktif
       * tahsilatlar doğrudan veritabanından alınır.
       */
      const studentPackageIds =
        studentPackages
          .map(
            (packageItem) =>
              packageItem.studentPackageId ??
              packageItem.enrollmentId ??
              packageItem.assignmentId ??
              ''
          )
          .map(
            (studentPackageId) =>
              String(
                studentPackageId || ''
              ).trim()
          )
          .filter(Boolean)

      const paymentGroups =
        await Promise.all(
          studentPackageIds.map(
            (studentPackageId) =>
              getPaymentsByStudentPackage(
                studentPackageId
              )
          )
        )

      const paymentMap =
        new Map()

      paymentGroups
        .flat()
        .forEach((payment) => {
          const paymentKey =
            payment?.id
              ? String(payment.id)
              : [
                  getPaymentDate(payment),
                  getPaymentPeriod(payment),
                  getPaymentAmount(payment),
                  payment?.referenceNumber || ''
                ].join('-')

          paymentMap.set(
            paymentKey,
            payment
          )
        })

      const studentPayments =
        Array.from(
          paymentMap.values()
        ).sort(
          (first, second) =>
            String(
              getPaymentDate(second)
            ).localeCompare(
              String(
                getPaymentDate(first)
              )
            )
        )

      const dayOrder = {
        Pazartesi: 1,
        Salı: 2,
        Çarşamba: 3,
        Perşembe: 4,
        Cuma: 5,
        Cumartesi: 6,
        Pazar: 7
      }

      const studentLessons = getStudentLessons(
        selectedStudent
      ).sort((first, second) => {
        const dayDifference =
          (dayOrder[first.day] || 99) -
          (dayOrder[second.day] || 99)

        if (dayDifference !== 0) {
          return dayDifference
        }

        return String(first.time || '').localeCompare(
          String(second.time || '')
        )
      })

      const totalCollected = studentPayments.reduce(
        (total, payment) =>
          total + getPaymentAmount(payment),
        0
      )

      const generatedAt = new Date().toLocaleString(getLocale(), {
        dateStyle: 'long',
        timeStyle: 'short'
      })

      const activePackageCount = studentPackages.filter(
        isPackageActive
      ).length

      const statusLabel = getStudentStatusLabel(selectedStudent)
      const statusIsActive = statusLabel === 'Aktif'

      const fieldCell = (label, value, options = {}) => ({
        stack: [
          {
            text: String(label || '').toLocaleUpperCase(getLocale()),
            style: 'fieldLabel'
          },
          {
            text: safeText(value),
            style: 'fieldValue',
            margin: [0, 3, 0, 0]
          }
        ],
        fillColor: options.fillColor || '#F8FAFC',
        margin: [10, 5, 10, 5],
        ...(options.colSpan ? { colSpan: options.colSpan } : {})
      })

      const informationGrid = (rows) => ({
        table: {
          widths: ['*', '*'],
          body: rows
        },
        layout: {
          hLineColor: () => '#DDE7EF',
          vLineColor: () => '#DDE7EF',
          hLineWidth: () => 0.6,
          vLineWidth: () => 0.6,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0
        }
      })

      const sectionHeading = (title) => ({
        table: {
          widths: [4, '*'],
          body: [
            [
              {
                text: '',
                fillColor: '#14B8A6'
              },
              {
                text: title,
                style: 'sectionTitle',
                margin: [8, 1, 0, 1]
              }
            ]
          ]
        },
        layout: 'noBorders',
        margin: [0, 0, 0, 7]
      })

      const compactSection = (
        title,
        content,
        unbreakable = true
      ) => ({
        stack: [sectionHeading(title), content],
        margin: [0, 9, 0, 0],
        unbreakable
      })

      const metricCell = (label, value, accent = false) => ({
        stack: [
          {
            text: label,
            style: 'metricLabel',
            alignment: 'center'
          },
          {
            text: value,
            style: accent ? 'metricValueAccent' : 'metricValue',
            alignment: 'center',
            margin: [0, 4, 0, 0]
          }
        ],
        fillColor: accent ? '#ECFDF5' : '#F8FAFC',
        margin: [8, 7, 8, 7]
      })

      const tableHeaderCell = (value) => ({
        text: value,
        style: 'tableHeader',
        fillColor: '#E8F3F5',
        margin: [0, 1, 0, 1]
      })

      const tableBodyCell = (value, options = {}) => ({
        text: safeText(value),
        style: options.style || 'tableCell',
        alignment: options.alignment || 'left',
        color: options.color,
        bold: options.bold,
        fillColor: options.fillColor,
        margin: options.margin
      })

      const titledTable = ({
        title,
        headers,
        rows,
        widths
      }) => ({
        margin: [0, 9, 0, 0],
        table: {
          headerRows: 2,
          dontBreakRows: true,
          keepWithHeaderRows: 1,
          widths,
          body: [
            [
              {
                text: title,
                colSpan: headers.length,
                style: 'tableSectionTitle',
                fillColor: '#F0FDFA',
                margin: [8, 5, 8, 5]
              },
              ...Array.from(
                { length: headers.length - 1 },
                () => ({})
              )
            ],
            headers.map(tableHeaderCell),
            ...rows
          ]
        },
        layout: {
          hLineColor: () => '#DDE7EF',
          vLineColor: () => '#DDE7EF',
          hLineWidth: () => 0.55,
          vLineWidth: () => 0.55,
          paddingLeft: () => 6,
          paddingRight: () => 6,
          paddingTop: () => 5,
          paddingBottom: () => 5
        }
      })

      const packageRows = studentPackages.map((packageItem) => [
        {
          stack: [
            {
              text: safeText(packageItem.packageName),
              style: 'tablePrimaryText'
            },
            {
              text: [
                safeText(packageItem.instrument),
                packageItem.lessonCount
                  ? t(' · {0} ders', packageItem.lessonCount)
                  : '',
                packageItem.lessonDuration
                  ? t(' · {0} dk', packageItem.lessonDuration)
                  : ''
              ],
              style: 'tableSecondaryText',
              margin: [0, 2, 0, 0]
            }
          ]
        },
        tableBodyCell(
          packageItem.defaultTeacherName ||
            packageItem.teacherName ||
            packageItem.teacher
        ),
        tableBodyCell(
          `₺${formatPrice(
            packageItem.agreedPrice ?? packageItem.monthlyFee
          )}`,
          {
            alignment: 'right',
            bold: true
          }
        ),
        tableBodyCell(formatDate(packageItem.firstPaymentDate), {
          alignment: 'center'
        }),
        tableBodyCell(formatDate(packageItem.nextPaymentDate), {
          alignment: 'center'
        }),
        tableBodyCell(
          isPackageActive(packageItem)
            ? t('Aktif')
            : t('Sonlandırıldı'),
          {
            alignment: 'center',
            bold: true,
            color: isPackageActive(packageItem)
              ? '#15803D'
              : '#B45309',
            fillColor: isPackageActive(packageItem)
              ? '#ECFDF5'
              : '#FFFBEB'
          }
        )
      ])

      const paymentRows = studentPayments.map((payment) => [
        tableBodyCell(formatDate(getPaymentDate(payment)), {
          alignment: 'center'
        }),
        tableBodyCell(payment.packageName),
        tableBodyCell(
          (() => {
            const period = getPaymentPeriod(payment)

            if (!/^\d{4}-\d{2}$/.test(period)) {
              return '-'
            }

            const [year, month] = period
              .split('-')
              .map(Number)

            return new Date(
              year,
              month - 1,
              1
            ).toLocaleDateString(getLocale(), {
              month: 'long',
              year: 'numeric'
            })
          })()
        ),
        tableBodyCell(payment.paymentMethod),
        tableBodyCell(payment.referenceNumber),
        tableBodyCell(
          `₺${formatPrice(getPaymentAmount(payment))}`,
          {
            alignment: 'right',
            bold: true,
            color: '#0F766E'
          }
        )
      ])

      const lessonRows = studentLessons.map((lesson) => [
        tableBodyCell(lesson.day),
        tableBodyCell(lesson.time, { alignment: 'center' }),
        {
          stack: [
            {
              text: safeText(lesson.packageName),
              style: 'tablePrimaryText'
            },
            {
              text: safeText(lesson.instrument),
              style: 'tableSecondaryText',
              margin: [0, 2, 0, 0]
            }
          ]
        },
        tableBodyCell(lesson.teacherName || lesson.teacher),
        tableBodyCell(
          lesson.duration || lesson.lessonDuration,
          { alignment: 'center' }
        )
      ])

      const documentDefinition = {
        pageSize: 'A4',
        pageMargins: [36, 66, 36, 42],

        header: (currentPage) => ({
          margin: [36, 18, 36, 0],
          stack: [
            {
              columns: [
                {
                  width: '*',
                  stack: [
                    {
                      text: t('EĞİTİM YÖNETİM PANELİ'),
                      color: '#0F766E',
                      bold: true,
                      fontSize: 12
                    },
                    {
                      text: t('ÖĞRENCİ BİLGİ FORMU'),
                      color: '#64748B',
                      fontSize: 7,
                      characterSpacing: 0.4,
                      margin: [0, 2, 0, 0]
                    }
                  ]
                },
                {
                  width: 190,
                  alignment: 'right',
                  stack: [
                    {
                      text: t('ÖĞRENCİ BİLGİ FORMU'),
                      color: '#334155',
                      bold: true,
                      fontSize: 8.5
                    },
                    {
                      text: t('Belge no: OG-{0} · Sayfa {1}', safeText(
                        selectedStudent.id
                      ), currentPage),
                      color: '#94A3B8',
                      fontSize: 7,
                      margin: [0, 2, 0, 0]
                    }
                  ]
                }
              ]
            },
            {
              canvas: [
                {
                  type: 'line',
                  x1: 0,
                  y1: 7,
                  x2: 523,
                  y2: 7,
                  lineWidth: 1.4,
                  lineColor: '#14B8A6'
                }
              ]
            }
          ]
        }),

        footer: (currentPage, pageCount) => ({
          margin: [36, 0, 36, 15],
          columns: [
            {
              text: t('Kurum içi kullanım içindir. Bu belge kişisel veri içerebilir.'),
              color: '#94A3B8',
              fontSize: 7
            },
            {
              text: `${currentPage} / ${pageCount}`,
              color: '#64748B',
              alignment: 'right',
              fontSize: 7.5
            }
          ]
        }),

        content: [
          {
            table: {
              widths: [5, '*', 112],
              body: [
                [
                  {
                    text: '',
                    fillColor: '#14B8A6'
                  },
                  {
                    stack: [
                      {
                        text: safeText(selectedStudent.fullName),
                        style: 'studentName'
                      },
                      {
                        text: t('Kayıt tarihi: {0} · Belge oluşturma: {1}', formatDate(
                          selectedStudent.registerDate
                        ), generatedAt),
                        style: 'studentMeta',
                        margin: [0, 4, 0, 0]
                      }
                    ],
                    fillColor: '#F8FAFC',
                    margin: [14, 8, 10, 8]
                  },
                  {
                    stack: [
                      {
                        text: t('KAYIT DURUMU'),
                        style: 'statusLabel',
                        alignment: 'center'
                      },
                      {
                        text: t(statusLabel),
                        style: statusIsActive
                          ? 'statusValueActive'
                          : 'statusValuePassive',
                        alignment: 'center',
                        margin: [0, 5, 0, 0]
                      }
                    ],
                    fillColor: statusIsActive
                      ? '#ECFDF5'
                      : '#FFF7ED',
                    margin: [8, 8, 8, 8]
                  }
                ]
              ]
            },
            layout: 'noBorders'
          },

          compactSection(
            t('Öğrenci Bilgileri'),
            informationGrid([
              [
                fieldCell(t('TC Kimlik No'), selectedStudent.tcNo),
                fieldCell(t('Ad Soyad'), selectedStudent.fullName)
              ],
              [
                fieldCell(t('Cinsiyet'), selectedStudent.gender),
                fieldCell(
                  t('Doğum Tarihi'),
                  formatDate(selectedStudent.birthDate)
                )
              ],
              [
                fieldCell(
                  t('Kayıt Tarihi'),
                  formatDate(selectedStudent.registerDate)
                ),
                fieldCell(t('Cep Telefonu'), selectedStudent.phone)
              ],
              [
                fieldCell(t('E-posta'), selectedStudent.email),
                fieldCell(t('Durum'), statusLabel)
              ],
              [
                fieldCell(t('Adres'), selectedStudent.address, {
                  colSpan: 2,
                  fillColor: '#FFFFFF'
                }),
                {}
              ]
            ])
          ),

          compactSection(
            t('Veli Bilgileri'),
            informationGrid([
              [
                fieldCell(
                  t('1. Veli'),
                  selectedStudent.guardian1Name
                ),
                fieldCell(
                  t('Yakınlık'),
                  selectedStudent.guardian1Relationship
                )
              ],
              [
                fieldCell(
                  t('Telefon'),
                  selectedStudent.guardian1Phone
                ),
                fieldCell(
                  t('E-posta'),
                  selectedStudent.guardian1Email
                )
              ],
              [
                fieldCell(
                  t('2. Veli'),
                  selectedStudent.guardian2Name
                ),
                fieldCell(
                  t('Yakınlık'),
                  selectedStudent.guardian2Relationship
                )
              ],
              [
                fieldCell(
                  t('Telefon'),
                  selectedStudent.guardian2Phone
                ),
                fieldCell(
                  t('E-posta'),
                  selectedStudent.guardian2Email
                )
              ]
            ])
          ),

          compactSection(
            t('Paket ve Ödeme Özeti'),
            {
              table: {
                widths: ['*', '*', '*'],
                body: [
                  [
                    metricCell(
                      t('Aktif Paket'),
                      String(activePackageCount)
                    ),
                    metricCell(
                      t('Aylık Toplam Ücret'),
                      `₺${formatPrice(
                        getTotalFee(selectedStudent)
                      )}`,
                      true
                    ),
                    metricCell(
                      t('Toplam Tahsilat'),
                      `₺${formatPrice(totalCollected)}`
                    )
                  ]
                ]
              },
              layout: {
                hLineColor: () => '#DDE7EF',
                vLineColor: () => '#DDE7EF',
                hLineWidth: () => 0.6,
                vLineWidth: () => 0.6,
                paddingLeft: () => 0,
                paddingRight: () => 0,
                paddingTop: () => 0,
                paddingBottom: () => 0
              }
            }
          ),

          packageRows.length
            ? titledTable({
                title: t('Paket Ayrıntıları'),
                headers: [
                  'Paket / Ders',
                  'Öğretmen',
                  'Ücret',
                  'İlk Ödeme',
                  'Sonraki',
                  'Durum'
                ],
                widths: ['*', 78, 55, 61, 61, 52],
                rows: packageRows
              })
            : compactSection(
                t('Paket Ayrıntıları'),
                {
                  text: t('Bu öğrenci için paket kaydı bulunmamaktadır.'),
                  style: 'emptyText'
                }
              ),

          ...(
            paymentRows.length
              ? [
                  titledTable({
                    title: t('Tahsilat Geçmişi'),
                    headers: [
                      'Tarih',
                      'Paket',
                      'Dönem',
                      'Yöntem',
                      'Dekont No',
                      'Tutar'
                    ],
                    widths: [58, '*', 72, 66, 64, 58],
                    rows: paymentRows
                  })
                ]
              : []
          ),

          lessonRows.length
            ? titledTable({
                title: t('Ders Planları'),
                headers: [
                  'Gün',
                  'Saat',
                  'Paket / Ders',
                  'Öğretmen',
                  'Süre'
                ],
                widths: [58, 42, '*', 82, 44],
                rows: lessonRows
              })
            : compactSection(
                t('Ders Planları'),
                {
                  text: t('Bu öğrenci için ders planı bulunmamaktadır.'),
                  style: 'emptyText'
                }
              ),

          compactSection(
            t('Notlar'),
            {
              table: {
                widths: ['*'],
                body: [
                  [
                    {
                      text: safeText(selectedStudent.notes),
                      style: 'noteText',
                      fillColor: '#F8FAFC',
                      margin: [10, 8, 10, 8]
                    }
                  ]
                ]
              },
              layout: {
                hLineColor: () => '#DDE7EF',
                vLineColor: () => '#DDE7EF',
                hLineWidth: () => 0.6,
                vLineWidth: () => 0.6,
                paddingLeft: () => 0,
                paddingRight: () => 0,
                paddingTop: () => 0,
                paddingBottom: () => 0
              }
            }
          )
        ],

        styles: {
          studentName: {
            color: '#0F172A',
            bold: true,
            fontSize: 18
          },
          studentMeta: {
            color: '#64748B',
            fontSize: 7.8
          },
          statusLabel: {
            color: '#64748B',
            bold: true,
            fontSize: 7
          },
          statusValueActive: {
            color: '#15803D',
            bold: true,
            fontSize: 10.5
          },
          statusValuePassive: {
            color: '#B45309',
            bold: true,
            fontSize: 10.5
          },
          sectionTitle: {
            color: '#0F172A',
            bold: true,
            fontSize: 11.5
          },
          fieldLabel: {
            color: '#64748B',
            bold: true,
            fontSize: 7,
            characterSpacing: 0.25
          },
          fieldValue: {
            color: '#1E293B',
            fontSize: 9
          },
          metricLabel: {
            color: '#64748B',
            bold: true,
            fontSize: 7.5
          },
          metricValue: {
            color: '#0F172A',
            bold: true,
            fontSize: 12.5
          },
          metricValueAccent: {
            color: '#0F766E',
            bold: true,
            fontSize: 12.5
          },
          tableSectionTitle: {
            color: '#0F766E',
            bold: true,
            fontSize: 10.5
          },
          tableHeader: {
            color: '#334155',
            bold: true,
            fontSize: 7.2
          },
          tableCell: {
            color: '#334155',
            fontSize: 7.4,
            lineHeight: 1.15
          },
          tablePrimaryText: {
            color: '#1E293B',
            bold: true,
            fontSize: 7.5
          },
          tableSecondaryText: {
            color: '#64748B',
            fontSize: 6.7
          },
          noteText: {
            color: '#334155',
            fontSize: 8.5,
            lineHeight: 1.3
          },
          emptyText: {
            color: '#64748B',
            italics: true,
            fontSize: 8.5,
            fillColor: '#F8FAFC',
            margin: [10, 8, 10, 8]
          }
        },

        defaultStyle: {
          font: 'Roboto',
          fontSize: 8.5,
          color: '#334155'
        }
      }

      const fileName = String(
        selectedStudent.fullName || 'ogrenci'
      )
        .toLocaleLowerCase('tr-TR')
        .replaceAll('ç', 'c')
        .replaceAll('ğ', 'g')
        .replaceAll('ı', 'i')
        .replaceAll('ö', 'o')
        .replaceAll('ş', 's')
        .replaceAll('ü', 'u')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')

      pdfMake
        .createPdf(documentDefinition)
        .download(`${fileName || 'ogrenci'}-bilgi-formu.pdf`)
    } catch (error) {
      console.error('Öğrenci PDF oluşturma hatası:', error)
      notify(
        t('PDF oluşturulamadı. Proje klasöründe "npm install pdfmake" komutunu çalıştırdığınızdan emin olun.')
      )
    } finally {
      setIsCreatingPdf(false)
    }
  }
  const renderSectionButtons = (sectionName) => {
    if (
      selectedStudent &&
      isStudentAnonymized(selectedStudent)
    ) {
      return null
    }

    if (editingSection === sectionName) {
      return (
        <div className="edit-actions">
          <button
            className="cancel-button"
            type="button"
            onClick={cancelEdit}
            disabled={isSavingEdit}
          >
            {tc('düğme', 'İptal')}
          </button>

          <LoadingButton
            className="save-button"
            type="button"
            loading={isSavingEdit}
            loadingText={t('Kaydediliyor...')}
            onClick={saveEdit}
          >
            {t('Kaydet')}
          </LoadingButton>
        </div>
      )
    }

    return (
      <button
        className="edit-section-button"
        type="button"
        onClick={() => startEditSection(sectionName)}
      >
        {t('✏️ Düzenle')}
      </button>
    )
  }

  const renderTeacherOptions = (selectedTeacherId = '') => {
    const selectedTeacher = teachers.find(
      (teacher) =>
        String(teacher.id) === String(selectedTeacherId)
    )

    const selectedTeacherIsInactive =
      selectedTeacher &&
      !activeTeachers.some(
        (teacher) =>
          String(teacher.id) ===
          String(selectedTeacher.id)
      )

    return (
      <>
        {selectedTeacherIsInactive && (
          <option
            value={selectedTeacher.id}
            disabled
          >
            {getTeacherName(selectedTeacher)}
            {t(' (Pasif öğretmen)')}
          </option>
        )}

        {activeTeachers.map((teacher) => (
          <option key={teacher.id} value={teacher.id}>
            {getTeacherName(teacher)}
          </option>
        ))}
      </>
    )
  }

  const renderPackageOptions = (selectedPackageId = '') => {
    const activePackages = packages.filter(
      (item) =>
        item.isActive !== false &&
        normalizeStatusText(item.status) !== 'pasif'
    )

    const selectedPackage = packages.find(
      (item) =>
        String(item.id) === String(selectedPackageId)
    )

    const selectedPackageIsInactive =
      selectedPackage &&
      !activePackages.some(
        (item) =>
          String(item.id) ===
          String(selectedPackage.id)
      )

    return (
      <>
        {selectedPackageIsInactive && (
          <option
            value={selectedPackage.id}
            disabled
          >
            {selectedPackage.name}
            {t(' (Pasif paket)')}
          </option>
        )}

        {activePackages.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </>
    )
  }

  const renderPackageDraftFields = ({
    draft,
    setDraft,
    submitHandler,
    isEditing,
    cancelHandler
  }) => (
    <div className="package-editor-panel full-width">
      <div className="package-editor-header">
        <div>
          <span className="package-editor-eyebrow">
            {isEditing ? t('Paket Düzenleme') : t('Yeni Paket')}
          </span>
          <h3>
            {isEditing
              ? t('Mevcut Paketi Düzenle')
              : t('Yeni Paket Ekle')}
          </h3>
          <p>
            {isEditing
              ? t('Seçilen paketin öğretmen, ücret ve ödeme tarihi bilgilerini güncelleyin.')
              : t('Öğrenciye tanımlanacak yeni paket ve ödeme bilgilerini girin.')}
          </p>
        </div>

        <button
          type="button"
          className="package-editor-close-button"
          onClick={cancelHandler}
          aria-label={t('Paket formunu kapat')}
        >
          ×
        </button>
      </div>

      <div className="form-grid package-editor-grid">
        <div className="form-group">
          <label>
            {t('Paket Seçimi')}{' '}<RequiredStar />
          </label>
          <select
            value={draft.packageId}
            onChange={(event) =>
              updatePackageDraftField(
                setDraft,
                'packageId',
                event.target.value
              )
            }
          >
            <option value="">{t('Paket seçiniz')}</option>
            {renderPackageOptions(draft.packageId)}
          </select>
        </div>

        <div className="form-group">
          <label>
            {t('Varsayılan Paket Öğretmeni')}{' '}<RequiredStar />
          </label>
          <select
            value={draft.teacherId}
            onChange={(event) =>
              updatePackageDraftField(
                setDraft,
                'teacherId',
                event.target.value
              )
            }
          >
            <option value="">{t('Öğretmen seçiniz')}</option>
            {renderTeacherOptions(draft.teacherId)}
          </select>
        </div>

        <div className="form-group">
          <label>
            {t('Anlaşılan Paket Ücreti')}{' '}<RequiredStar />
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={draft.agreedPrice}
            onChange={(event) =>
              updatePackageDraftField(
                setDraft,
                'agreedPrice',
                event.target.value
              )
            }
            placeholder={t('Paket seçilince otomatik gelir')}
          autoComplete="off"
          />
        </div>

        <div className="form-group">
          <label>
            {t('İlk Ödeme Tarihi')}{' '}<RequiredStar />
          </label>
          <input
            type="date"
            value={draft.firstPaymentDate}
            onChange={(event) =>
              updatePackageDraftField(
                setDraft,
                'firstPaymentDate',
                event.target.value
              )
            }
          autoComplete="off"
          />
        </div>

        <div className="form-group">
          <label>
            {t('Sonraki Ödeme Tarihi')}{' '}<RequiredStar />
          </label>
          <input
            type="date"
            value={draft.nextPaymentDate}
            onChange={(event) =>
              updatePackageDraftField(
                setDraft,
                'nextPaymentDate',
                event.target.value
              )
            }
          autoComplete="off"
          />
        </div>

        <div className="package-teacher-info full-width">
          {t('Buradaki öğretmen paketin varsayılan öğretmenidir. Yalnızca belirli bir ders için yapılacak geçici öğretmen değişikliği Ders Programı ekranından gerçekleştirilir.')}
        </div>

        <div className="package-editor-footer full-width">
          <button
            type="button"
            className="cancel-button package-edit-cancel-button"
            onClick={cancelHandler}
          >
            {tc('düğme', 'İptal')}
          </button>

          <button
            type="button"
            className="primary-button package-add-button"
            onClick={submitHandler}
          >
            {isEditing
              ? t('Değişiklikleri Kaydet')
              : t('Paketi Kaydet')}
          </button>
        </div>
      </div>
    </div>
  )

  const renderPackageTable = (
    items,
    {
      onEdit = null,
      onExtend = null,
      onRemove = null,
      onToggleStatus = null
    } = {}
  ) => {
    if (!items.length) {
      return (
        <div className="empty-detail-box">
          {t('Henüz paket eklenmedi.')}
        </div>
      )
    }

    const hasActions =
      Boolean(onEdit) ||
      Boolean(onExtend) ||
      Boolean(onRemove) ||
      Boolean(onToggleStatus)

    return (
      <div className="payment-table-wrapper">
        <table className="lesson-table package-selection-table package-management-table">
          <thead>
            <tr>
              <th>{t('Paket')}</th>
              <th>{t('Varsayılan Öğretmen')}</th>
              <th>{t('Anlaşılan Ücret')}</th>
              <th>{t('İlk Ödeme')}</th>
              <th>{t('Ödeme Günü')}</th>
              <th>{t('Sonraki Ödeme')}</th>
              <th>{t('Ders Hakkı')}</th>
              <th>{t('Durum')}</th>
              {hasActions && <th>{t('İşlem')}</th>}
            </tr>
          </thead>

          <tbody>
            {items.map((item) => {
              const active = isPackageActive(item)

              const totalLessonCount =
                Number(
                  item.totalLessonCount ??
                  item.lessonCount ??
                  0
                )

              const usedLessonCount =
                Number(
                  item.usedLessonCount || 0
                )

              const remainingLessonCount =
                Math.max(
                  Number(
                    item.remainingLessonCount ??
                    (
                      totalLessonCount -
                      usedLessonCount
                    )
                  ),
                  0
                )

              const lessonRightsStatus =
                item.lessonRightsStatus ||
                (
                  remainingLessonCount === 0
                    ? 'Ders Hakkı Bitti'
                    : remainingLessonCount === 1
                      ? 'Bitmek Üzere'
                      : 'Devam Ediyor'
                )

              const lessonRightsClass =
                remainingLessonCount === 0
                  ? 'ended'
                  : remainingLessonCount === 1
                    ? 'warning'
                    : 'active'

              return (
                <tr
                  key={item.studentPackageId}
                  className={
                    active
                      ? 'package-row-active'
                      : 'package-row-ended'
                  }
                >
                  <td>
                    <div className="package-table-main">
                      <strong>{item.packageName}</strong>
                      <small>
                        {item.instrument || t('Ders bilgisi yok')}
                        {item.lessonCount
                          ? t(' • {0} ders', item.lessonCount)
                          : ''}
                      </small>
                    </div>
                  </td>

                  <td>
                    {item.defaultTeacherName ||
                      item.teacherName ||
                      item.teacher ||
                      '-'}
                  </td>

                  <td>
                    ₺{formatPrice(
                      item.agreedPrice ||
                        item.monthlyFee
                    )}
                  </td>

                  <td>
                    {formatDate(item.firstPaymentDate)}
                  </td>

                  <td>
                    {item.paymentDay
                      ? t('Her ayın {0}. günü', item.paymentDay)
                      : '-'}
                  </td>

                  <td>
                    {formatDate(item.nextPaymentDate)}
                  </td>

                  <td>
                    <div className="package-lesson-rights">
                      <strong>
                        {usedLessonCount}/{totalLessonCount}
                      </strong>

                      <span>
                        {t('{0} ders kaldı', remainingLessonCount)}
                      </span>

                      <small
                        className={`package-lesson-rights-badge ${lessonRightsClass}`}
                      >
                        {lessonRightsStatus}
                      </small>
                    </div>
                  </td>

                  <td>
                    <span
                      className={`package-status-badge ${
                        active ? 'active' : 'ended'
                      }`}
                    >
                      {active
                        ? t('Aktif')
                        : t('Sonlandırıldı')}
                    </span>

                    {!active && item.endedAt && (
                      <small className="package-ended-date">
                        {formatDate(item.endedAt)}
                      </small>
                    )}
                  </td>

                  {hasActions && (
                    <td>
                      <div className="package-row-actions">
                        {onEdit && active && (
                          <button
                            className="package-edit-button"
                            type="button"
                            onClick={() => onEdit(item)}
                          >
                            {t('Düzenle')}
                          </button>
                        )}

                        {onExtend && active && (
                          <button
                            className="package-extend-button"
                            type="button"
                            onClick={() =>
                              onExtend(item)
                            }
                            disabled={
                              areIdsEqual(
                                extendingPackageId,
                                item.studentPackageId
                              )
                            }
                          >
                            {areIdsEqual(
                              extendingPackageId,
                              item.studentPackageId
                            )
                              ? t('Uzatılıyor...')
                              : t('Uzat')}
                          </button>
                        )}

                        {onRemove && (
                          <button
                            className="delete-button"
                            type="button"
                            onClick={() =>
                              onRemove(
                                item.studentPackageId
                              )
                            }
                          >
                            {t('Kaldır')}
                          </button>
                        )}

                        {onToggleStatus && (
                          <button
                            className={
                              active
                                ? 'package-end-button'
                                : 'package-reactivate-button'
                            }
                            type="button"
                            onClick={() =>
                              onToggleStatus(
                                item.studentPackageId
                              )
                            }
                          >
                            {active
                              ? t('Sonlandır')
                              : t('Aktifleştir')}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }

  const renderStudentForm = () => (
    <div className="dashboard-shell">
      <section className="page-card">
        <div>
          <span className="page-badge">{t('Öğrenci Kayıt')}</span>
          <h1>{t('Yeni Öğrenci Ekle')}</h1>
          <p>{t('Öğrenci, paket, öğretmen ve ödeme tarihi bilgilerini kaydedin.')}</p>
        </div>
        <button
          className="manage-button"
          type="button"
          onClick={returnToStudentList}
        
            disabled={isSavingStudent}
          >
          {t('Listeye Dön')}
        </button>
      </section>

      <form onSubmit={handleStudentSubmit} className="student-form-card" autoComplete="off">
        <div className="form-section">
          <h2>{t('Öğrenci Bilgileri')}</h2>
          <div className="form-grid">
            <div className="form-group">
              <label>{t('TC Kimlik No')}{' '}<RequiredStar /></label>
              <input
                name="tcNo"
                value={studentForm.tcNo}
                onChange={handleStudentChange}
                maxLength="11"
              autoComplete="off"
              inputMode="numeric"
              />
            </div>
            <div className="form-group">
              <label>{t('Ad Soyad')}{' '}<RequiredStar /></label>
              <input
                name="fullName"
                value={studentForm.fullName}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
            <div className="form-group">
              <label>{t('Cinsiyet')}</label>
              <select
                name="gender"
                value={studentForm.gender}
                onChange={handleStudentChange}
              >
                <option value="">{t('Seçiniz')}</option>
                <option value="Kadın">{t('Kadın')}</option>
                <option value="Erkek">{t('Erkek')}</option>
              </select>
            </div>
            <div className="form-group">
              <label>{t('Doğum Tarihi')}</label>
              <input
                type="date"
                name="birthDate"
                value={studentForm.birthDate}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
            <div className="form-group">
              <label>{t('Kayıt Tarihi')}{' '}<RequiredStar /></label>
              <input
                type="date"
                name="registerDate"
                value={studentForm.registerDate}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
            <div className="form-group">
              <label>{t('Cep Telefonu')}{' '}<RequiredStar /></label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={PHONE_INPUT_MAX_LENGTH}
                placeholder={t('05xx xxx xx xx')}
                name="phone"
                value={studentForm.phone}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
            <div className="form-group">
              <label>{t('E-posta')}</label>
              <input
                type="email"
                name="email"
                value={studentForm.email}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
            <div className="form-group full-width">
              <label>{t('Adres')}</label>
              <textarea
                name="address"
                value={studentForm.address}
                onChange={handleStudentChange}
              />
            </div>
          </div>
        </div>

        <div className="form-section">
          <h2>{t('Veli Bilgileri')}</h2>
          <p className="package-section-description">
            {t('Veli anne veya baba olmak zorunda değildir. Dede, teyze, vasi ya da başka bir yakın da eklenebilir.')}
          </p>

          <div className="form-grid">
            <div className="form-group full-width">
              <h3>{t('1. Veli')}</h3>
            </div>

            <div className="form-group">
              <label>{t('Ad Soyad')}</label>
              <input
                name="guardian1Name"
                value={studentForm.guardian1Name}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label>{t('Yakınlık Derecesi')}</label>
              <select
                name="guardian1Relationship"
                value={studentForm.guardian1Relationship}
                onChange={handleStudentChange}
              >
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Anne">{t('Anne')}</option>
                  <option value="Baba">{t('Baba')}</option>
                  <option value="Dede">{t('Dede')}</option>
                  <option value="Nine">{t('Nine')}</option>
                  <option value="Teyze">{t('Teyze')}</option>
                  <option value="Dayı">{t('Dayı')}</option>
                  <option value="Hala">{t('Hala')}</option>
                  <option value="Amca">{t('Amca')}</option>
                  <option value="Abla">{t('Abla')}</option>
                  <option value="Ağabey">{t('Ağabey')}</option>
                  <option value="Vasi">{t('Vasi')}</option>
                  <option value="Diğer">{t('Diğer')}</option>
              </select>
            </div>

            <div className="form-group">
              <label>{t('Telefon')}</label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={PHONE_INPUT_MAX_LENGTH}
                placeholder={t('05xx xxx xx xx')}
                name="guardian1Phone"
                value={studentForm.guardian1Phone}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label>{t('E-posta')}</label>
              <input
                type="email"
                name="guardian1Email"
                value={studentForm.guardian1Email}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group full-width">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  name="guardian1SameAddress"
                  checked={studentForm.guardian1SameAddress}
                  onChange={handleStudentChange}
                autoComplete="off"
                />
                {t('Öğrenciyle aynı adreste yaşıyor')}
              </label>
            </div>

            {!studentForm.guardian1SameAddress && (
              <div className="form-group full-width">
                <label>{t('Veli Adresi')}</label>
                <textarea
                  name="guardian1Address"
                  value={studentForm.guardian1Address}
                  onChange={handleStudentChange}
                />
              </div>
            )}

            <div className="form-group">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  name="guardian1IsPrimary"
                  checked={studentForm.guardian1IsPrimary}
                  onChange={handleStudentChange}
                autoComplete="off"
                />
                {t('Birincil iletişim kişisi')}
              </label>
            </div>

            <div className="form-group">
              <label>{t('Not')}</label>
              <input
                name="guardian1Notes"
                value={studentForm.guardian1Notes}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group full-width">
              <h3>{t('2. Veli')}{' '}<small>{t('(İsteğe bağlı)')}</small></h3>
            </div>

            <div className="form-group">
              <label>{t('Ad Soyad')}</label>
              <input
                name="guardian2Name"
                value={studentForm.guardian2Name}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label>{t('Yakınlık Derecesi')}</label>
              <select
                name="guardian2Relationship"
                value={studentForm.guardian2Relationship}
                onChange={handleStudentChange}
              >
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Anne">{t('Anne')}</option>
                  <option value="Baba">{t('Baba')}</option>
                  <option value="Dede">{t('Dede')}</option>
                  <option value="Nine">{t('Nine')}</option>
                  <option value="Teyze">{t('Teyze')}</option>
                  <option value="Dayı">{t('Dayı')}</option>
                  <option value="Hala">{t('Hala')}</option>
                  <option value="Amca">{t('Amca')}</option>
                  <option value="Abla">{t('Abla')}</option>
                  <option value="Ağabey">{t('Ağabey')}</option>
                  <option value="Vasi">{t('Vasi')}</option>
                  <option value="Diğer">{t('Diğer')}</option>
              </select>
            </div>

            <div className="form-group">
              <label>{t('Telefon')}</label>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={PHONE_INPUT_MAX_LENGTH}
                placeholder={t('05xx xxx xx xx')}
                name="guardian2Phone"
                value={studentForm.guardian2Phone}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label>{t('E-posta')}</label>
              <input
                type="email"
                name="guardian2Email"
                value={studentForm.guardian2Email}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>

            <div className="form-group full-width">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  name="guardian2SameAddress"
                  checked={studentForm.guardian2SameAddress}
                  onChange={handleStudentChange}
                autoComplete="off"
                />
                {t('Öğrenciyle aynı adreste yaşıyor')}
              </label>
            </div>

            {!studentForm.guardian2SameAddress && (
              <div className="form-group full-width">
                <label>{t('Veli Adresi')}</label>
                <textarea
                  name="guardian2Address"
                  value={studentForm.guardian2Address}
                  onChange={handleStudentChange}
                />
              </div>
            )}

            <div className="form-group">
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  name="guardian2IsPrimary"
                  checked={studentForm.guardian2IsPrimary}
                  onChange={handleStudentChange}
                autoComplete="off"
                />
                {t('Birincil iletişim kişisi')}
              </label>
            </div>

            <div className="form-group">
              <label>{t('Not')}</label>
              <input
                name="guardian2Notes"
                value={studentForm.guardian2Notes}
                onChange={handleStudentChange}
              autoComplete="off"
              />
            </div>
          </div>
        </div>

        <div className="form-section">
          <div className="package-section-header">
            <div>
              <h2>{t('Paket ve Ödeme Bilgileri')}</h2>
              <p className="package-section-description">
                {t('Öğrenciye paket eklemek için aşağıdaki düğmeyi kullanın.')}
              </p>
            </div>

            {!packageEditorOpen && (
              <div className="package-add-button-row">
                <button
                  type="button"
                  className="primary-button package-new-button"
                  onClick={() =>
                    openNewPackageEditor(
                      setPackageDraft,
                      setPackageEditingId,
                      setPackageEditorOpen
                    )
                  }
                >
                  {t('+ Paket Ekle')}
                </button>
              </div>
            )}
          </div>

          <div className="package-management-area">
            {packageEditorOpen &&
              renderPackageDraftFields({
                draft: packageDraft,
                setDraft: setPackageDraft,
                submitHandler: () =>
                  savePackageToForm({
                    draft: packageDraft,
                    target: studentForm,
                    setTarget: setStudentForm,
                    resetDraft: setPackageDraft,
                    editingId: packageEditingId,
                    setEditingId: setPackageEditingId,
                    setEditorOpen: setPackageEditorOpen
                  }),
                isEditing: Boolean(packageEditingId),
                cancelHandler: () =>
                  cancelPackageEdit(
                    setPackageDraft,
                    setPackageEditingId,
                    setPackageEditorOpen
                  )
              })}

            {normalizeStudentPackages(studentForm).length > 0 && (
              <div className="package-list-block">
                <div className="package-list-heading">
                  <div>
                    <h3>{t('Kayıtlı Paketler ve Ödeme Tarihleri')}</h3>
                    <p>
                      {t('Eklenen paketleri buradan düzenleyebilir veya öğrenci kaydedilmeden önce kaldırabilirsiniz.')}
                    </p>
                  </div>

                  <span className="package-count-badge">
                    {t('{0} paket', normalizeStudentPackages(studentForm).length)}
                  </span>
                </div>

                {renderPackageTable(
                  normalizeStudentPackages(studentForm),
                  {
                    onEdit: (item) =>
                      startPackageEdit(
                        item,
                        setPackageDraft,
                        setPackageEditingId,
                        setPackageEditorOpen
                      ),
                    onRemove: (id) =>
                      removeUnsavedPackageFromForm(
                        studentForm,
                        setStudentForm,
                        id
                      )
                  }
                )}
              </div>
            )}

            <div className="form-grid package-bottom-grid">
              {normalizeStudentPackages(studentForm).length > 0 && (
                <div className="form-group">
                  <label>{t('Aylık Toplam Ücret')}</label>
                  <input
                    value={`₺${formatPrice(getTotalFee(studentForm))}`}
                    readOnly
                  autoComplete="off"
                  />
                </div>
              )}

              <div className="form-group full-width">
                <label>{t('Notlar')}</label>
                <textarea
                  name="notes"
                  value={studentForm.notes}
                  onChange={handleStudentChange}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="cancel-button"
            onClick={returnToStudentList}
          >
            {tc('düğme', 'İptal')}
          </button>
          <LoadingButton
            type="submit"
            className="save-button"
            loading={isSavingStudent}
            loadingText={t('Kaydediliyor...')}
          >
            {t('Öğrenciyi Kaydet')}
          </LoadingButton>
        </div>
      </form>
    </div>
  )

  const renderStudentDetail = () => {
    if (!selectedStudent || !editForm) return null

    const studentLessons = lessonPlans
      .filter(
        (lesson) =>
          String(lesson.studentId) === String(selectedStudent.id) ||
          String(lesson.studentName || '')
            .trim()
            .toLocaleLowerCase('tr-TR') ===
            String(selectedStudent.fullName || '')
              .trim()
              .toLocaleLowerCase('tr-TR')
      )
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))

    return (
      <div className="dashboard-shell">
        <section className="page-card">
          <div>
            <div className="student-detail-title-row">
              <span className="page-badge">{t('Öğrenci Detay')}</span>
              <span
                className={`student-status-badge ${getStudentStatusClass(
                  selectedStudent
                )}`}
              >
                {getStudentStatusLabel(selectedStudent)}
              </span>
            </div>
            <h1>{selectedStudent.fullName}</h1>
            <p>{t('Öğrenci, paket, ödeme tarihi ve ders planı bilgileri.')}</p>
          </div>
          <div className="detail-actions student-detail-actions">
            <button
              className="manage-button"
              type="button"
              onClick={returnToStudentList}
            >
              {t('Geri Dön')}
            </button>

            {isAdmin && !isStudentAnonymized(selectedStudent) && (
              <button
                className={`student-status-action-button ${
                  isStudentActive(selectedStudent)
                    ? 'deactivate'
                    : 'activate'
                }`}
                type="button"
                onClick={() =>
                  runAfterDiscardingDetailDraft(
                    handleToggleStudentStatus
                  )
                }
              >
                {isStudentActive(selectedStudent)
                  ? t('Pasife Al')
                  : t('Yeniden Aktifleştir')}
              </button>
            )}

            {isAdmin &&
              isStudentPassive(selectedStudent) &&
              hasOpenStudentPackages(selectedStudent) && (
                <button
                  className="student-status-action-button archive"
                  type="button"
                  disabled={changingStudentStatus}
                  onClick={() =>
                    runAfterDiscardingDetailDraft(() =>
                      openSettlementModal('settle')
                    )
                  }
                >
                  {t('Hesabı Kapat')}
                </button>
              )}

            {isAdmin &&
              isStudentPassive(selectedStudent) &&
              !hasOpenStudentPackages(selectedStudent) && (
              <button
                className="student-permanent-delete-button"
                type="button"
                disabled={changingStudentStatus}
                onClick={() =>
                  runAfterDiscardingDetailDraft(
                    handleDeleteStudent
                  )
                }
              >
                {changingStudentStatus
                  ? t('İşleniyor...')
                  : t('Öğrenciyi Sil')}
              </button>
            )}

            <button
              className="pdf-button"
              type="button"
              onClick={handleCreateStudentPdf}
              disabled={isCreatingPdf}
            >
              {isCreatingPdf
                ? t('PDF Hazırlanıyor...')
                : t('PDF Oluştur')}
            </button>
          </div>
        </section>

        {settlementModal && (
          <div
            className="payment-edit-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) {
                closeSettlementModal()
              }
            }}
          >
            <div
              className="payment-edit-modal settlement-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="settlement-modal-title"
            >
              <div className="payment-edit-modal-heading">
                <div>
                  <span>
                    {settlementModal.mode === 'passive'
                      ? t('Pasife Al ve Hesabı Kapat')
                      : t('Hesabı Kapat')}
                  </span>
                  <h2 id="settlement-modal-title">
                    {settlementModal.studentName}
                  </h2>
                  <p>
                    {t('Açık paketler sonlandırılır ve aylık ödeme takvimi durur. Yapılan derslerin ödenmemiş kısmı alacak olarak kalır, yapılmayan dersler borçtan ve hakedişten düşer.')}
                  </p>
                </div>

                <button
                  type="button"
                  className="payment-modal-close-button"
                  onClick={closeSettlementModal}
                  aria-label={t('Pencereyi kapat')}
                >
                  ×
                </button>
              </div>

              {settlementModal.mode === 'passive' && (
                <div className="form-group">
                  <label>
                    {t('Pasife Alma Nedeni')}{' '}<RequiredStar />
                  </label>
                  <input
                    value={settlementModal.reason}
                    onChange={(event) =>
                      setSettlementModal((current) => ({
                        ...current,
                        reason: event.target.value
                      }))
                    }
                    placeholder={t('Örn. Öğrenci kursu bıraktı')}
                    autoFocus
                  />
                </div>
              )}

              {settlementModal.loading && (
                <p className="settlement-modal-info">
                  {t('Paket bilgileri hesaplanıyor...')}
                </p>
              )}

              {settlementModal.error && (
                <p className="settlement-modal-error">
                  {settlementModal.error}
                </p>
              )}

              {!settlementModal.loading &&
                !settlementModal.error &&
                settlementModal.rows.length === 0 && (
                  <p className="settlement-modal-info">
                    {t('Öğrencinin açık paketi yok.')}
                  </p>
                )}

              {settlementModal.rows.map((row) => {
                const balance =
                  getSettlementBalance(row)

                return (
                  <div
                    key={row.studentPackageId}
                    className="settlement-package-card"
                  >
                    <div className="settlement-package-title">
                      <strong>{row.packageName}</strong>
                      {row.teacherName && (
                        <small>{row.teacherName}</small>
                      )}
                    </div>

                    <div className="settlement-package-facts">
                      <div>
                        <span>{t('Yapılan ders')}</span>
                        <b>
                          {row.completedLessonCount}
                          {row.totalLessonCount > 0
                            ? ` / ${row.totalLessonCount}`
                            : ''}
                        </b>
                      </div>
                      <div>
                        <span>{t('Ders başı ücret')}</span>
                        <b>₺{formatPrice(row.unitPrice)}</b>
                      </div>
                      <div>
                        <span>{t('Şimdiye kadar ödenen')}</span>
                        <b>₺{formatPrice(row.paidAmount)}</b>
                      </div>
                      <div>
                        <span>{t('Önerilen toplam')}</span>
                        <b>₺{formatPrice(row.suggestedAmount)}</b>
                      </div>
                    </div>

                    <div className="payment-edit-modal-grid">
                      <div className="form-group">
                        <label>
                          {t('Alınması Gereken Toplam')}{' '}<RequiredStar />
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={row.amount}
                          onChange={(event) =>
                            updateSettlementRow(
                              row.studentPackageId,
                              'amount',
                              event.target.value
                            )
                          }
                        />
                      </div>

                      <div className="form-group">
                        <label>{t('Not')}</label>
                        <input
                          value={row.note}
                          onChange={(event) =>
                            updateSettlementRow(
                              row.studentPackageId,
                              'note',
                              event.target.value
                            )
                          }
                          placeholder={t('İsteğe bağlı')}
                        />
                      </div>
                    </div>

                    <p
                      className={`settlement-balance ${
                        balance > 0
                          ? 'receivable'
                          : balance < 0
                          ? 'refund'
                          : 'closed'
                      }`}
                    >
                      {balance > 0
                        ? t('Öğrenciden alınacak: ₺{0}', formatPrice(balance))
                        : balance < 0
                        ? t('Öğrenciye iade edilecek: ₺{0}', formatPrice(-balance))
                        : t('Hesap kapalı, alacak veya iade yok.')}
                    </p>
                  </div>
                )
              })}

              <div className="payment-edit-modal-actions">
                <button
                  type="button"
                  className="cancel-button"
                  onClick={closeSettlementModal}
                  disabled={settlementModal.saving}
                >
                  {t('Vazgeç')}
                </button>

                <button
                  type="button"
                  className="save-button"
                  onClick={submitSettlement}
                  disabled={
                    settlementModal.loading ||
                    settlementModal.saving ||
                    Boolean(settlementModal.error)
                  }
                >
                  {settlementModal.saving
                    ? t('Kaydediliyor...')
                    : settlementModal.mode === 'passive'
                    ? t('Pasife Al')
                    : t('Hesabı Kapat')}
                </button>
              </div>
            </div>
          </div>
        )}

        {!isStudentActive(selectedStudent) && (
          <section
            className={`student-lifecycle-summary ${getStudentStatusClass(
              selectedStudent
            )}`}
          >
            <div>
              <span>
                {isStudentAnonymized(selectedStudent)
                  ? t('Silinmiş Öğrenci Kaydı')
                  : t('Pasif Öğrenci Kaydı')}
              </span>

              <strong>
                {isStudentAnonymized(selectedStudent)
                  ? t('Kişisel bilgiler silindi; geçmiş ders ve tahsilat kayıtları isimsiz olarak korunuyor.')
                  : selectedStudent.passiveReason ||
                    selectedStudent.archiveReason ||
                    t('Durum nedeni belirtilmedi.')}
              </strong>

              {isStudentPassive(selectedStudent) && (
                <small>
                  {t('Öğrenciyi yeniden aktifleştirebilir veya kalıcı olarak silebilirsiniz.')}
                </small>
              )}
            </div>

            <div className="student-lifecycle-dates">
              {getPassiveDate(selectedStudent) && (
                <small>
                  {t('Pasife alma:')}{' '}<b>{formatDate(
                    getPassiveDate(selectedStudent)
                  )}</b>
                </small>
              )}

              {selectedStudent.anonymizedAt && (
                <small>
                  {t('Silinme:')}{' '}<b>{formatDate(
                    selectedStudent.anonymizedAt
                  )}</b>
                </small>
              )}
            </div>
          </section>
        )}

        <section className="detail-card">
          <div className="detail-section">
            <div className="section-title-row">
              <h2>{t('Öğrenci Bilgileri')}</h2>
              {renderSectionButtons('student')}
            </div>

            {editingSection === 'student' ? (
              <div className="form-grid">
                <div className="form-group">
                  <label>{t('TC Kimlik No')}{' '}<RequiredStar /></label>
                  <input
                    name="tcNo"
                    value={editForm.tcNo}
                    onChange={handleEditChange}
                    maxLength="11"
                  autoComplete="off"
                  inputMode="numeric"
                  />
                </div>
                <div className="form-group">
                  <label>{t('Ad Soyad')}{' '}<RequiredStar /></label>
                  <input
                    name="fullName"
                    value={editForm.fullName}
                    onChange={handleEditChange}
                  autoComplete="off"
                  />
                </div>
                <div className="form-group">
                  <label>{t('Kayıt Tarihi')}{' '}<RequiredStar /></label>
                  <input
                    type="date"
                    name="registerDate"
                    value={editForm.registerDate}
                    onChange={handleEditChange}
                  autoComplete="off"
                  />
                </div>
                <div className="form-group">
                  <label>{t('Cep Telefonu')}{' '}<RequiredStar /></label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={PHONE_INPUT_MAX_LENGTH}
                    placeholder={t('05xx xxx xx xx')}
                    name="phone"
                    value={editForm.phone}
                    onChange={handleEditChange}
                  autoComplete="off"
                  />
                </div>
                <div className="form-group">
                  <label>{t('E-posta')}</label>
                  <input
                    type="email"
                    name="email"
                    value={editForm.email}
                    onChange={handleEditChange}
                  autoComplete="off"
                  />
                </div>
                <div className="form-group full-width">
                  <label>{t('Adres')}</label>
                  <textarea
                    name="address"
                    value={editForm.address}
                    onChange={handleEditChange}
                  />
                </div>
              </div>
            ) : (
              <div className="detail-grid">
                <p><strong>{t('TC Kimlik No:')}</strong> {selectedStudent.tcNo || '-'}</p>
                <p><strong>{t('Ad Soyad:')}</strong> {selectedStudent.fullName || '-'}</p>
                <p><strong>{t('Kayıt Tarihi:')}</strong> {formatDate(selectedStudent.registerDate)}</p>
                <p><strong>{t('Cep Telefonu:')}</strong> {selectedStudent.phone || '-'}</p>
                <p><strong>{t('E-posta:')}</strong> {selectedStudent.email || '-'}</p>
                <p className="full-width"><strong>{t('Adres:')}</strong> {selectedStudent.address || '-'}</p>
              </div>
            )}
          </div>

          <div className="detail-section">
            <div className="section-title-row">
              <h2>{t('Veli Bilgileri')}</h2>
              {renderSectionButtons('parent')}
            </div>

                        {editingSection === 'parent' ? (
              <div className="form-grid">
                <div className="form-group full-width">
                  <h3>{t('1. Veli')}</h3>
                </div>
                <div className="form-group">
                  <label>{t('Ad Soyad')}</label>
                  <input name="guardian1Name" value={editForm.guardian1Name || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group">
                  <label>{t('Yakınlık Derecesi')}</label>
                  <select name="guardian1Relationship" value={editForm.guardian1Relationship || ''} onChange={handleEditChange}>
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Anne">{t('Anne')}</option>
                  <option value="Baba">{t('Baba')}</option>
                  <option value="Dede">{t('Dede')}</option>
                  <option value="Nine">{t('Nine')}</option>
                  <option value="Teyze">{t('Teyze')}</option>
                  <option value="Dayı">{t('Dayı')}</option>
                  <option value="Hala">{t('Hala')}</option>
                  <option value="Amca">{t('Amca')}</option>
                  <option value="Abla">{t('Abla')}</option>
                  <option value="Ağabey">{t('Ağabey')}</option>
                  <option value="Vasi">{t('Vasi')}</option>
                  <option value="Diğer">{t('Diğer')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>{t('Telefon')}</label>
                  <input type="tel" inputMode="numeric" maxLength={PHONE_INPUT_MAX_LENGTH} placeholder={t('05xx xxx xx xx')} name="guardian1Phone" value={editForm.guardian1Phone || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group">
                  <label>{t('E-posta')}</label>
                  <input type="email" name="guardian1Email" value={editForm.guardian1Email || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group full-width">
                  <label className="checkbox-label">
                    <input type="checkbox" name="guardian1SameAddress" checked={editForm.guardian1SameAddress === true} onChange={handleEditChange} />
                    {t('Öğrenciyle aynı adreste yaşıyor')}
                  </label>
                </div>
                {!editForm.guardian1SameAddress && (
                  <div className="form-group full-width">
                    <label>{t('Veli Adresi')}</label>
                    <textarea name="guardian1Address" value={editForm.guardian1Address || ''} onChange={handleEditChange} />
                  </div>
                )}
                <div className="form-group">
                  <label className="checkbox-label">
                    <input type="checkbox" name="guardian1IsPrimary" checked={editForm.guardian1IsPrimary === true} onChange={handleEditChange} />
                    {t('Birincil iletişim kişisi')}
                  </label>
                </div>
                <div className="form-group">
                  <label>{t('Not')}</label>
                  <input name="guardian1Notes" value={editForm.guardian1Notes || ''} onChange={handleEditChange} />
                </div>

                <div className="form-group full-width">
                  <h3>{t('2. Veli')}{' '}<small>{t('(İsteğe bağlı)')}</small></h3>
                </div>
                <div className="form-group">
                  <label>{t('Ad Soyad')}</label>
                  <input name="guardian2Name" value={editForm.guardian2Name || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group">
                  <label>{t('Yakınlık Derecesi')}</label>
                  <select name="guardian2Relationship" value={editForm.guardian2Relationship || ''} onChange={handleEditChange}>
                  <option value="">{t('Seçiniz')}</option>
                  <option value="Anne">{t('Anne')}</option>
                  <option value="Baba">{t('Baba')}</option>
                  <option value="Dede">{t('Dede')}</option>
                  <option value="Nine">{t('Nine')}</option>
                  <option value="Teyze">{t('Teyze')}</option>
                  <option value="Dayı">{t('Dayı')}</option>
                  <option value="Hala">{t('Hala')}</option>
                  <option value="Amca">{t('Amca')}</option>
                  <option value="Abla">{t('Abla')}</option>
                  <option value="Ağabey">{t('Ağabey')}</option>
                  <option value="Vasi">{t('Vasi')}</option>
                  <option value="Diğer">{t('Diğer')}</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>{t('Telefon')}</label>
                  <input type="tel" inputMode="numeric" maxLength={PHONE_INPUT_MAX_LENGTH} placeholder={t('05xx xxx xx xx')} name="guardian2Phone" value={editForm.guardian2Phone || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group">
                  <label>{t('E-posta')}</label>
                  <input type="email" name="guardian2Email" value={editForm.guardian2Email || ''} onChange={handleEditChange} />
                </div>
                <div className="form-group full-width">
                  <label className="checkbox-label">
                    <input type="checkbox" name="guardian2SameAddress" checked={editForm.guardian2SameAddress === true} onChange={handleEditChange} />
                    {t('Öğrenciyle aynı adreste yaşıyor')}
                  </label>
                </div>
                {!editForm.guardian2SameAddress && (
                  <div className="form-group full-width">
                    <label>{t('Veli Adresi')}</label>
                    <textarea name="guardian2Address" value={editForm.guardian2Address || ''} onChange={handleEditChange} />
                  </div>
                )}
                <div className="form-group">
                  <label className="checkbox-label">
                    <input type="checkbox" name="guardian2IsPrimary" checked={editForm.guardian2IsPrimary === true} onChange={handleEditChange} />
                    {t('Birincil iletişim kişisi')}
                  </label>
                </div>
                <div className="form-group">
                  <label>{t('Not')}</label>
                  <input name="guardian2Notes" value={editForm.guardian2Notes || ''} onChange={handleEditChange} />
                </div>
              </div>
            ) : (
              <div className="detail-grid">
                <p><strong>{t('1. Veli:')}</strong> {selectedStudent.guardian1Name || '-'}</p>
                <p><strong>{t('Yakınlık:')}</strong> {selectedStudent.guardian1Relationship || '-'}</p>
                <p><strong>{t('Telefon:')}</strong> {selectedStudent.guardian1Phone || '-'}</p>
                <p><strong>{t('E-posta:')}</strong> {selectedStudent.guardian1Email || '-'}</p>
                <p className="full-width"><strong>{t('Adres:')}</strong> {selectedStudent.guardian1SameAddress ? selectedStudent.address || '-' : selectedStudent.guardian1Address || '-'}</p>
                <p><strong>{t('Birincil İletişim:')}</strong> {selectedStudent.guardian1IsPrimary ? t('Evet') : t('Hayır')}</p>
                <p><strong>{t('Not:')}</strong> {selectedStudent.guardian1Notes || '-'}</p>

                <p className="full-width"><strong>{t('2. Veli')}</strong></p>
                <p><strong>{t('Ad Soyad:')}</strong> {selectedStudent.guardian2Name || '-'}</p>
                <p><strong>{t('Yakınlık:')}</strong> {selectedStudent.guardian2Relationship || '-'}</p>
                <p><strong>{t('Telefon:')}</strong> {selectedStudent.guardian2Phone || '-'}</p>
                <p><strong>{t('E-posta:')}</strong> {selectedStudent.guardian2Email || '-'}</p>
                <p className="full-width"><strong>{t('Adres:')}</strong> {selectedStudent.guardian2SameAddress ? selectedStudent.address || '-' : selectedStudent.guardian2Address || '-'}</p>
                <p><strong>{t('Birincil İletişim:')}</strong> {selectedStudent.guardian2IsPrimary ? t('Evet') : t('Hayır')}</p>
                <p><strong>{t('Not:')}</strong> {selectedStudent.guardian2Notes || '-'}</p>
              </div>
            )}
          </div>

          <div className="detail-section">
            <div className="section-title-row">
              <h2>{t('Paket ve Ödeme Bilgileri')}</h2>
              {renderSectionButtons('education')}
            </div>

            {editingSection === 'education' ? (
              <div className="package-management-area">
                {!editPackageEditorOpen && (
                  <div className="package-inline-add-row">
                    <button
                      type="button"
                      className="primary-button package-new-button"
                      onClick={() =>
                        openNewPackageEditor(
                          setEditPackageDraft,
                          setEditPackageEditingId,
                          setEditPackageEditorOpen
                        )
                      }
                    >
                      {t('+ Paket Ekle')}
                    </button>
                  </div>
                )}

                {editPackageEditorOpen &&
                  renderPackageDraftFields({
                    draft: editPackageDraft,
                    setDraft: setEditPackageDraft,
                    submitHandler: () =>
                      savePackageToForm({
                        draft: editPackageDraft,
                        target: editForm,
                        setTarget: setEditForm,
                        resetDraft: setEditPackageDraft,
                        editingId: editPackageEditingId,
                        setEditingId: setEditPackageEditingId,
                        setEditorOpen: setEditPackageEditorOpen
                      }),
                    isEditing: Boolean(editPackageEditingId),
                    cancelHandler: () =>
                      cancelPackageEdit(
                        setEditPackageDraft,
                        setEditPackageEditingId,
                        setEditPackageEditorOpen
                      )
                  })}

                {normalizeStudentPackages(editForm).length > 0 && (
                  <div className="package-list-block">
                    <div className="package-list-heading">
                      <div>
                        <h3>{t('Kayıtlı Paketler ve Ödeme Tarihleri')}</h3>
                        <p>
                          {t('Düzenlemek istediğiniz paketi seçebilir, sonlandırabilir veya yeniden aktifleştirebilirsiniz.')}
                        </p>
                      </div>

                      <span className="package-count-badge">
                        {t('{0} paket', normalizeStudentPackages(editForm).length)}
                      </span>
                    </div>

                    {renderPackageTable(
                      normalizeStudentPackages(editForm),
                      {
                        onEdit: (item) =>
                          startPackageEdit(
                            item,
                            setEditPackageDraft,
                            setEditPackageEditingId,
                            setEditPackageEditorOpen
                          ),
                        onExtend:
                          handleExtendStudentPackage,
                        onToggleStatus: (id) =>
                          togglePackageStatusInForm(
                            editForm,
                            setEditForm,
                            id
                          )
                      }
                    )}
                  </div>
                )}

                <div className="form-grid package-bottom-grid">
                  <div className="form-group full-width">
                    <label>{t('Notlar')}</label>
                    <textarea
                      name="notes"
                      value={editForm.notes}
                      onChange={handleEditChange}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <>
                {renderPackageTable(
                  normalizeStudentPackages(selectedStudent),
                  {
                    onExtend:
                      handleExtendStudentPackage
                  }
                )}
                <div className="detail-grid" style={{ marginTop: '18px' }}>
                  <p><strong>{t('Aylık Toplam Ücret:')}</strong> ₺{formatPrice(getTotalFee(selectedStudent))}</p>
                  <p><strong>{t('Notlar:')}</strong> {selectedStudent.notes || '-'}</p>
                </div>
              </>
            )}
          </div>

          <div className="detail-section">
            <div className="lesson-plan-header">
              <h2>{t('Ders Planları')}</h2>
            </div>

            {studentLessons.length ? (
              <div className="payment-table-wrapper">
                <table className="lesson-table">
                  <thead>
                    <tr>
                      <th>{t('Gün')}</th>
                      <th>{t('Saat')}</th>
                      <th>{t('Paket')}</th>
                      <th>{t('Ders')}</th>
                      <th>{t('Öğretmen')}</th>
                      <th>{t('Süre')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {studentLessons.map((plan) => (
                      <tr key={plan.id}>
                        <td>{t(plan.day)}</td>
                        <td>{plan.time}</td>
                        <td>{plan.packageName || '-'}</td>
                        <td>{plan.instrument || '-'}</td>
                        <td>{plan.teacherName || plan.teacher || '-'}</td>
                        <td>{plan.duration || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-detail-box">
                {t('Bu öğrenci için henüz ders planı eklenmedi.')}
              </div>
            )}
          </div>
        </section>
      </div>
    )
  }

  const renderStudentList = () => (
    <div className="dashboard-shell">
      <section className="page-card">
        <div>
          <span className="page-badge">{t('Öğrenci Yönetimi')}</span>
          <h1>{t('Öğrenciler')}</h1>
          <p>{t('Öğrenci kayıtlarını, paketlerini ve ödeme tarihlerini yönetin.')}</p>
        </div>
        <div className="student-actions">
          <button
            className="excel-button"
            type="button"
            onClick={exportStudentsToExcel}
          >
            {t('Aktif Öğrenci Listesi')}
          </button>
          <button
            className="primary-button"
            type="button"
            onClick={openNewStudentForm}
          >
            {t('+ Yeni Öğrenci Ekle')}
          </button>
        </div>
      </section>

      <section className="student-table-card">
        <div className="table-head student-list-header">
          <div>
            <h2>{t('Öğrenci Listesi')}</h2>
            <p>{t('Kayıtlı öğrenciler ve temel bilgileri')}</p>
          </div>
          <button className="lesson-count" type="button">
            {studentListLoading
              ? t('— öğrenci')
              : t('{0} öğrenci', studentListTotal)}
          </button>
        </div>

        <div className="student-status-toolbar">
          <div className="student-status-filters" role="group" aria-label={t('Öğrenci durum filtresi')}>
            <button
              type="button"
              className={`student-filter-button ${
                statusFilter === 'active' ? 'selected' : ''
              }`}
              onClick={() => changeStudentStatusFilter('active')}
            >
              {t('Aktif')}
              <span>
                {studentListLoading
                  ? '—'
                  : studentListCounts.active}
              </span>
            </button>

            <button
              type="button"
              className={`student-filter-button ${
                statusFilter === 'passive' ? 'selected' : ''
              }`}
              onClick={() => changeStudentStatusFilter('passive')}
            >
              {t('Pasif')}
              <span>
                {studentListLoading
                  ? '—'
                  : studentListCounts.passive}
              </span>
            </button>

            <button
              type="button"
              className={`student-filter-button ${
                statusFilter === 'all' ? 'selected' : ''
              }`}
              onClick={() => changeStudentStatusFilter('all')}
            >
              {t('Tümü')}
              <span>
                {studentListLoading
                  ? '—'
                  : studentListCounts.all}
              </span>
            </button>
          </div>

          <p>
            {t('Öğrenciyi silmek için önce pasife alın; pasif öğrencinin detay sayfasından silebilirsiniz. Geçmiş tahsilat ve dersler raporlarda isimsiz olarak korunur.')}
          </p>
        </div>

        <div className="student-list-query-panel">
          <div className="student-list-query-grid">
            <div className="form-group">
              <label>
                {t('Öğrenci Ara')}
              </label>
              <input
                value={
                  studentListSearch
                }
                onChange={(event) => {
                  setStudentListSearch(
                    event.target.value
                  )
                  setStudentListPage(1)
                }}
                placeholder={t('Ad, TC, telefon veya e-posta')}
              autoComplete="off"
              />
            </div>

            <div className="form-group">
              <label>{t('Paket')}</label>
              <select
                value={
                  studentListPackageId
                }
                onChange={(event) => {
                  setStudentListPackageId(
                    event.target.value
                  )
                  setStudentListPage(1)
                }}
              >
                <option value="">
                  {t('Tüm paketler')}
                </option>
                {packages.map(
                  (packageItem) => (
                    <option
                      key={packageItem.id}
                      value={packageItem.id}
                    >
                      {packageItem.name}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="form-group">
              <label>{t('Öğretmen')}</label>
              <select
                value={
                  studentListTeacherId
                }
                onChange={(event) => {
                  setStudentListTeacherId(
                    event.target.value
                  )
                  setStudentListPage(1)
                }}
              >
                <option value="">
                  {t('Tüm öğretmenler')}
                </option>
                {teachers.map(
                  (teacher) => (
                    <option
                      key={teacher.id}
                      value={teacher.id}
                    >
                      {getTeacherName(
                        teacher
                      )}
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="form-group">
              <label>{t('Sırala')}</label>
              <select
                value={studentListSort}
                onChange={(event) => {
                  setStudentListSort(
                    event.target.value
                  )
                  setStudentListPage(1)
                }}
              >
                <option value="newest">
                  {t('En yeni kayıt')}
                </option>
                <option value="oldest">
                  {t('En eski kayıt')}
                </option>
                <option value="nameAsc">
                  {t('Ad Soyad A-Z')}
                </option>
                <option value="nameDesc">
                  {t('Ad Soyad Z-A')}
                </option>
                <option value="paymentAsc">
                  {t('Ödeme tarihi yakın')}
                </option>
                <option value="paymentDesc">
                  {t('Ödeme tarihi uzak')}
                </option>
              </select>
            </div>
          </div>

          <div className="student-list-query-actions">
            <div className="student-page-size-box">
              <label>
                {t('Sayfa başına')}
              </label>
              <select
                value={
                  studentListPageSize
                }
                onChange={(event) => {
                  setStudentListPageSize(
                    Number(
                      event.target.value
                    )
                  )
                  setStudentListPage(1)
                }}
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
              </select>
            </div>

            <button
              type="button"
              className="cancel-button"
              onClick={
                clearStudentListFilters
              }
            >
              {t('Filtreleri Temizle')}
            </button>
          </div>
        </div>

        <div className="payment-table-wrapper">
          <table className="lesson-table">
            <thead>
              <tr>
                <th>{t('TC Kimlik No')}</th>
                <th>{t('Ad Soyad')}</th>
                <th>{t('Kurslar')}</th>
                <th>{t('Öğretmenler')}</th>
                <th>{t('Aylık Ücret')}</th>
                <th>{t('Sonraki Ödeme')}</th>
                <th>{t('Telefon')}</th>
                <th>{t('Durum')}</th>
                <th>{t('İşlem')}</th>
              </tr>
            </thead>
            <tbody>
              {studentListLoading ? (
                <tr>
                  <td colSpan="9" className="empty-table">
                    {t('Öğrenci listesi yükleniyor...')}
                  </td>
                </tr>
              ) : studentListError ? (
                <tr>
                  <td colSpan="9" className="empty-table">
                    {studentListError}
                  </td>
                </tr>
              ) : studentListRows.length ? (
                studentListRows.map((student) => (
                  <tr key={student.id}>
                    <td>{student.tcNo || '-'}</td>
                    <td>{student.fullName}</td>
                    <td>{getInstrumentsText(student)}</td>
                    <td>{getTeachersText(student)}</td>
                    <td>₺{formatPrice(getTotalFee(student))}</td>
                    <td>{formatDate(getNearestPaymentDate(student))}</td>
                    <td>{student.phone || '-'}</td>
                    <td>
                      <span
                        className={`student-status-badge ${getStudentStatusClass(
                          student
                        )}`}
                      >
                        {getStudentStatusLabel(student)}
                      </span>
                    </td>
                    <td>
                      <button
                        className="detail-button"
                        type="button"
                        onClick={() => showStudentDetail(student)}
                      >
                        {t('Detay')}
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan="9" className="empty-table">
                    {t('Kayıtlı öğrenci bulunmamaktadır.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="student-list-pagination">
          <div className="student-list-pagination-summary">
            {studentListLoading
              ? t('Öğrenci listesi yükleniyor...')
              : studentListTotal === 0
                ? t('Gösterilecek kayıt yok')
                : t('{0}–{1} / {2} öğrenci', studentListFirstRecord, studentListLastRecord, studentListTotal)}
          </div>

          <div className="student-list-pagination-controls">
            <button
              type="button"
              className="student-page-button"
              onClick={() =>
                setStudentListPage(
                  (current) =>
                    Math.max(
                      1,
                      current - 1
                    )
                )
              }
              disabled={
                studentListPage === 1 ||
                studentListLoading
              }
            >
              {t('Önceki')}
            </button>

            {studentListPageItems.map(
              (item) =>
                typeof item === 'number' ? (
                  <button
                    key={item}
                    type="button"
                    className={`student-page-button ${
                      studentListPage ===
                      item
                        ? 'active'
                        : ''
                    }`}
                    onClick={() =>
                      setStudentListPage(
                        item
                      )
                    }
                    disabled={
                      studentListLoading
                    }
                  >
                    {item}
                  </button>
                ) : (
                  <span
                    key={item}
                    className="student-page-ellipsis"
                  >
                    …
                  </span>
                )
            )}

            <button
              type="button"
              className="student-page-button"
              onClick={() =>
                setStudentListPage(
                  (current) =>
                    Math.min(
                      studentListTotalPages,
                      current + 1
                    )
                )
              }
              disabled={
                studentListPage ===
                  studentListTotalPages ||
                studentListLoading ||
                studentListTotal === 0
              }
            >
              {t('Sonraki')}
            </button>
          </div>
        </div>
      </section>
    </div>
  )

  if (studentView === 'form') return renderStudentForm()
  if (studentView === 'detail') return renderStudentDetail()
  return renderStudentList()
}

export default Students
