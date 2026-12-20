import {
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import {
  useQuery,
  useQueryClient
} from '@tanstack/react-query'

import FormModal from '../components/FormModal'
import ListSearch from '../components/ListSearch'
import { matchesSearchQuery } from '../utils/textHelpers'

import {
  addStudentToLessonGroup,
  createLessonGroup,
  deleteLessonGroup,
  getLessonGroups,
  getLessonGroupStudentPackages,
  getLessonGroupStudents,
  removeStudentFromLessonGroup,
  searchLessonGroupStudents,
  setLessonGroupActive,
  updateLessonGroup
} from '../services/groupService'

import '../styles/lessonGroups.css'


import {
  alertDialog,
  confirmDialog,
  notify
} from '../lib/feedback'
import { t, tc, getLocale } from '../i18n'
const normalizeText = (value) =>
  String(value || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ')
    .trim()

const formatMoney = (value) =>
  `₺${Number(value || 0).toLocaleString(getLocale(), {
    maximumFractionDigits: 2
  })}`

const LESSON_GROUPS_LIST_KEY = [
  'lesson-groups',
  'list',
  {
    includeInactive: true
  }
]

const sortGroupsByName = (items) =>
  [...items].sort((first, second) =>
    first.name.localeCompare(
      second.name,
      'tr'
    )
  )

/*
 * Grup seçili değilken ya da öğrenciler henüz yüklenmemişken her
 * çizimde yeni bir [] üretmek, ona bağlı useMemo/useEffect zincirini
 * her çizimde yeniden çalıştırıp sonsuz güncelleme döngüsüne yol
 * açıyordu. Boş liste için tek, sabit bir dizi kullanılır.
 */
const EMPTY_GROUP_STUDENTS = []

function LessonGroups({
  specialties = [],
  teachers = [],
  unsavedChanges
}) {
  const queryClient = useQueryClient()
  const emptyForm = {
    name: '',
    specialtyId: '',
    defaultTeacherId: '',
    defaultDurationMinutes: 60,
    capacity: 6,
    isActive: true
  }

  const [form, setForm] =
    useState(emptyForm)

  const [saving, setSaving] =
    useState(false)

  const [
    editingGroupId,
    setEditingGroupId
  ] = useState('')

  const [
    deletingGroupId,
    setDeletingGroupId
  ] = useState('')

  const nameInputRef = useRef(null)

  // Grup ekleme / düzenleme penceresi
  const [
    isGroupModalOpen,
    setIsGroupModalOpen
  ] = useState(false)

  // Pencere açılınca Grup Adı alanına odaklan
  useEffect(() => {
    if (!isGroupModalOpen) {
      return undefined
    }

    const frameId = window.requestAnimationFrame(() => {
      nameInputRef.current?.focus()
    })

    return () => {
      window.cancelAnimationFrame(frameId)
    }
  }, [isGroupModalOpen])

  const [
    selectedGroupId,
    setSelectedGroupId
  ] = useState('')

  const [
    studentSearch,
    setStudentSearch
  ] = useState('')

  const [
    studentResults,
    setStudentResults
  ] = useState([])

  const [
    studentSearchLoading,
    setStudentSearchLoading
  ] = useState(false)

  const [
    studentSearchError,
    setStudentSearchError
  ] = useState('')

  const [
    selectedStudentPackages,
    setSelectedStudentPackages
  ] = useState([])

  const [
    studentPackagesLoading,
    setStudentPackagesLoading
  ] = useState(false)

  const [
    studentPackagesError,
    setStudentPackagesError
  ] = useState('')

  const [
    selectedStudentId,
    setSelectedStudentId
  ] = useState('')

  const [
    selectedStudentPackageId,
    setSelectedStudentPackageId
  ] = useState('')

  const [
    addingStudent,
    setAddingStudent
  ] = useState(false)

  const [
    removingMembershipId,
    setRemovingMembershipId
  ] = useState('')

  const lessonGroupsQuery = useQuery({
    queryKey: [
      'lesson-groups',
      'list',
      {
        includeInactive: true
      }
    ],
    queryFn: () =>
      getLessonGroups({
        includeInactive: true
      })
  })

  const groups =
    lessonGroupsQuery.data ?? []

  // Grup adı, branş veya öğretmenle arama
  const [groupSearch, setGroupSearch] =
    useState('')

  const visibleGroups = groups.filter(
    (group) =>
      matchesSearchQuery(
        [
          group.name,
          group.specialtyName,
          group.defaultTeacherName
        ],
        groupSearch
      )
  )

  const loading =
    lessonGroupsQuery.isPending &&
    !lessonGroupsQuery.data

  const error =
    !lessonGroupsQuery.data &&
    lessonGroupsQuery.error
      ? (
          lessonGroupsQuery.error instanceof Error
            ? lessonGroupsQuery.error.message
            : t('Ders grupları alınamadı.')
        )
      : ''

  const groupStudentsQuery = useQuery({
    queryKey: [
      'lesson-groups',
      'students',
      String(selectedGroupId || '')
    ],
    queryFn: () =>
      getLessonGroupStudents(
        selectedGroupId
      ),
    enabled: Boolean(selectedGroupId)
  })

  const groupStudents =
    selectedGroupId
      ? (groupStudentsQuery.data ?? EMPTY_GROUP_STUDENTS)
      : EMPTY_GROUP_STUDENTS

  const groupStudentsLoading =
    Boolean(selectedGroupId) &&
    groupStudentsQuery.isPending &&
    !groupStudentsQuery.data

  const groupStudentsError =
    selectedGroupId &&
    !groupStudentsQuery.data &&
    groupStudentsQuery.error
      ? (
          groupStudentsQuery.error instanceof Error
            ? groupStudentsQuery.error.message
            : t('Grup öğrencileri alınamadı.')
        )
      : ''

  const selectedGroup =
    groups.find(
      (group) =>
        String(group.id) ===
        String(selectedGroupId)
    ) || null

  const groupPackageTotal =
    groupStudents.reduce(
      (total, membership) =>
        total +
        (Number(membership.packagePrice) || 0),
      0
    )

  const compatiblePackages =
    selectedGroup
      ? selectedStudentPackages.filter(
          (item) =>
            normalizeText(
              item.specialtyName
            ) ===
            normalizeText(
              selectedGroup.specialtyName
            )
        )
      : []

  const existingStudentIds =
    useMemo(
      () =>
        new Set(
          groupStudents.map(
            (item) =>
              String(item.studentId)
          )
        ),
      [groupStudents]
    )

  const normalizedSearch =
    normalizeText(studentSearch)

  useEffect(() => {
    if (
      !selectedGroupId ||
      selectedStudentId ||
      normalizedSearch.length < 2
    ) {
      setStudentResults([])
      setStudentSearchLoading(false)
      setStudentSearchError('')
      return undefined
    }

    let isMounted = true

    const timeoutId =
      window.setTimeout(
        async () => {
          setStudentSearchLoading(true)
          setStudentSearchError('')

          try {
            const result =
              await searchLessonGroupStudents(
                studentSearch,
                {
                  limit: 12
                }
              )

            if (!isMounted) {
              return
            }

            setStudentResults(
              result
                .filter(
                  (student) =>
                    !existingStudentIds.has(
                      String(student.id)
                    )
                )
                .slice(0, 8)
            )
          } catch (searchError) {
            console.error(
              'Öğrenci araması yapılamadı:',
              searchError
            )

            if (isMounted) {
              setStudentResults([])
              setStudentSearchError(
                searchError instanceof Error
                  ? searchError.message
                  : t('Öğrenci araması yapılamadı.')
              )
            }
          } finally {
            if (isMounted) {
              setStudentSearchLoading(false)
            }
          }
        },
        250
      )

    return () => {
      isMounted = false
      window.clearTimeout(timeoutId)
    }
  }, [
    selectedGroupId,
    selectedStudentId,
    normalizedSearch,
    studentSearch,
    existingStudentIds
  ])

  useEffect(() => {
    if (!selectedStudentId) {
      setSelectedStudentPackages([])
      setStudentPackagesLoading(false)
      setStudentPackagesError('')
      return undefined
    }

    let isMounted = true

    const loadStudentPackages = async () => {
      setStudentPackagesLoading(true)
      setStudentPackagesError('')

      try {
        const result =
          await getLessonGroupStudentPackages(
            selectedStudentId
          )

        if (isMounted) {
          setSelectedStudentPackages(
            result
          )
        }
      } catch (packageError) {
        console.error(
          'Öğrenci paketleri alınamadı:',
          packageError
        )

        if (isMounted) {
          setSelectedStudentPackages([])
          setStudentPackagesError(
            packageError instanceof Error
              ? packageError.message
              : t('Öğrenci paketleri alınamadı.')
          )
        }
      } finally {
        if (isMounted) {
          setStudentPackagesLoading(false)
        }
      }
    }

    loadStudentPackages()

    return () => {
      isMounted = false
    }
  }, [selectedStudentId])

  const handleChange = (event) => {
    const {
      name,
      value,
      type,
      checked
    } = event.target

    unsavedChanges?.markDirty?.()

    setForm((current) => ({
      ...current,
      [name]:
        type === 'checkbox'
          ? checked
          : value
    }))
  }

  const resetForm = () => {
    setForm(emptyForm)
    setEditingGroupId('')
    unsavedChanges?.markClean?.()
  }

  const closeGroupModal = () => {
    resetForm()
    setIsGroupModalOpen(false)
  }

  // Kaydedilmemiş değişiklik varsa önce onay istenir
  const requestCloseGroupModal = () => {
    if (saving) {
      return
    }

    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(closeGroupModal)
      return
    }

    closeGroupModal()
  }

  const openNewGroupModal = () => {
    resetForm()
    setIsGroupModalOpen(true)
  }

  const startEditGroup = (group) => {
    setEditingGroupId(group.id)
    setForm({
      name: group.name,
      specialtyId: group.specialtyId,
      defaultTeacherId: group.defaultTeacherId,
      defaultDurationMinutes: group.defaultDurationMinutes,
      capacity: group.capacity,
      isActive: group.isActive
    })
    setIsGroupModalOpen(true)
  }

  const deleteGroup = async (group) => {
    if (deletingGroupId) {
      return
    }

    const confirmed =
      await confirmDialog(
        t('"{0}" grubunu kalıcı olarak silmek istediğinize emin misiniz? Gruptaki öğrenci bağlantıları da kaldırılır.', group.name)
      )

    if (!confirmed) {
      return
    }

    setDeletingGroupId(group.id)

    try {
      await deleteLessonGroup(group.id)

      notify.success(t('Ders grubu silindi.'))

      queryClient.setQueryData(
        LESSON_GROUPS_LIST_KEY,
        (current = []) =>
          current.filter(
            (item) => item.id !== group.id
          )
      )

      queryClient.removeQueries({
        queryKey: [
          'lesson-groups',
          'students',
          String(group.id)
        ]
      })

      if (String(selectedGroupId) === String(group.id)) {
        setSelectedGroupId('')
      }

      if (String(editingGroupId) === String(group.id)) {
        closeGroupModal()
      }
    } catch (deleteError) {
      if (deleteError?.isBlocked) {
        await alertDialog({
          title: t('Grup silinemez'),
          message: deleteError.message
        })
        return
      }

      console.error(
        'Ders grubu silinemedi:',
        deleteError
      )

      notify(
        deleteError instanceof Error
          ? deleteError.message
          : t('Ders grubu silinemedi.')
      )
    } finally {
      setDeletingGroupId('')
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (saving) {
      return
    }

    setSaving(true)

    try {
      if (editingGroupId) {
        const updatedGroup =
          await updateLessonGroup(
            editingGroupId,
            form
          )

        notify.success(t('Ders grubu güncellendi.'))

        queryClient.setQueryData(
          LESSON_GROUPS_LIST_KEY,
          (current = []) =>
            sortGroupsByName(
              current.map((item) =>
                item.id === updatedGroup.id
                  ? updatedGroup
                  : item
              )
            )
        )
      } else {
        const savedGroup =
          await createLessonGroup(form)

        notify.success(t('Ders grubu kaydedildi.'))

        queryClient.setQueryData(
          LESSON_GROUPS_LIST_KEY,
          (current = []) =>
            sortGroupsByName([
              ...current,
              savedGroup
            ])
        )
      }

      closeGroupModal()
    } catch (saveError) {
      console.error(
        'Ders grubu kaydedilemedi:',
        saveError
      )

      notify(
        saveError instanceof Error
          ? saveError.message
          : t('Ders grubu kaydedilemedi.')
      )
    } finally {
      setSaving(false)
    }
  }

  const toggleGroupStatus = async (
    group
  ) => {
    try {
      const updatedGroup =
        await setLessonGroupActive(
          group.id,
          !group.isActive
        )

      notify.success(group.isActive ? t('Grup pasife alındı.') : t('Grup yeniden aktif edildi.'))

      queryClient.setQueryData(
        LESSON_GROUPS_LIST_KEY,
        (current = []) =>
          current.map((item) =>
            item.id === group.id
              ? updatedGroup
              : item
          )
      )
    } catch (statusError) {
      console.error(
        'Grup durumu güncellenemedi:',
        statusError
      )

      notify(
        statusError instanceof Error
          ? statusError.message
          : t('Grup durumu güncellenemedi.')
      )
    }
  }

  const openStudentManager = (
    group
  ) => {
    setSelectedGroupId(group.id)
    setStudentSearch('')
    setStudentResults([])
    setStudentSearchError('')
    setSelectedStudentId('')
    setSelectedStudentPackages([])
    setStudentPackagesError('')
    setSelectedStudentPackageId('')
  }

  const selectStudent = (
    student
  ) => {
    setSelectedStudentId(student.id)
    setStudentSearch(
      student.fullName ||
      student.name ||
      ''
    )
    setStudentResults([])
    setStudentSearchError('')
    setSelectedStudentPackages([])
    setStudentPackagesError('')
    setSelectedStudentPackageId('')
  }

  const addStudent = async () => {
    if (!selectedGroup) {
      return
    }

    if (!selectedStudentId) {
      notify(t('Öğrenci seçilmelidir.'))
      return
    }

    if (!selectedStudentPackageId) {
      notify(
        t('Öğrencinin gruba uygun paketi seçilmelidir.')
      )
      return
    }

    if (
      groupStudents.length >=
      selectedGroup.capacity
    ) {
      notify(
        t('Grubun kontenjanı dolmuştur.')
      )
      return
    }

    setAddingStudent(true)

    try {
      const savedMembership =
        await addStudentToLessonGroup({
          groupId:
            selectedGroup.id,
          studentId:
            selectedStudentId,
          studentPackageId:
            selectedStudentPackageId
        })

      notify.success(t('Öğrenci gruba eklendi.'))

      queryClient.setQueryData(
        [
          'lesson-groups',
          'students',
          String(selectedGroup.id)
        ],
        (current = []) => [
          ...current,
          savedMembership
        ]
      )

      setStudentSearch('')
      setStudentResults([])
      setStudentSearchError('')
        setSelectedStudentId('')
      setSelectedStudentPackages([])
      setStudentPackagesError('')
      setSelectedStudentPackageId('')
    } catch (addError) {
      console.error(
        'Öğrenci gruba eklenemedi:',
        addError
      )

      notify(
        addError instanceof Error
          ? addError.message
          : t('Öğrenci gruba eklenemedi.')
      )
    } finally {
      setAddingStudent(false)
    }
  }

  const removeStudent = async (
    membership
  ) => {
    const confirmed =
      await confirmDialog(
        t('{0} adlı öğrenciyi gruptan çıkarmak istediğinize emin misiniz?', membership.studentName)
      )

    if (!confirmed) {
      return
    }

    setRemovingMembershipId(
      membership.id
    )

    try {
      await removeStudentFromLessonGroup(
        membership.id
      )

      notify.success(t('Öğrenci gruptan çıkarıldı.'))

      queryClient.setQueryData(
        [
          'lesson-groups',
          'students',
          String(selectedGroupId)
        ],
        (current = []) =>
          current.filter(
            (item) =>
              item.id !==
              membership.id
          )
      )
    } catch (removeError) {
      console.error(
        'Öğrenci gruptan çıkarılamadı:',
        removeError
      )

      notify(
        removeError instanceof Error
          ? removeError.message
          : t('Öğrenci gruptan çıkarılamadı.')
      )
    } finally {
      setRemovingMembershipId('')
    }
  }

  return (
    <div className="dashboard-shell lesson-groups-page">
      <section className="page-card">
        <div>
          <span className="page-badge">
            {t('Grup Yönetimi')}
          </span>

          <h1>{t('Ders Grupları')}</h1>

          <p>
            {t('Kalıcı ders gruplarını oluşturun, öğrencileri ve paket bağlantılarını yönetin.')}
          </p>
        </div>
      </section>

      {isGroupModalOpen && (
        <FormModal
          eyebrow={t('Grup Yönetimi')}
          title={
            editingGroupId
              ? t('Grubu Düzenle')
              : t('Yeni Grup Oluştur')
          }
          description={
            editingGroupId
              ? t('Grup bilgilerini güncelleyip kaydedin.')
              : t('Önce grubun temel bilgilerini kaydedin.')
          }
          onClose={requestCloseGroupModal}
          closeDisabled={saving}
        >
          <form
            className="lesson-group-form"
            onSubmit={handleSubmit}
            autoComplete="off"
          >
            <div className="lesson-group-form-grid">
              <div className="form-group">
                <label>{t('Grup Adı')}</label>

                <input
                  ref={nameInputRef}
                  autoComplete="off"
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder={t('Örn. Başlangıç Gitar Grubu')}
                  required
                />
              </div>

              <div className="form-group">
                <label>{t('Branş')}</label>

                <select
                  name="specialtyId"
                  value={form.specialtyId}
                  onChange={handleChange}
                  required
                >
                  <option value="">
                    {t('Branş seçiniz')}
                  </option>

                  {specialties.map(
                    (specialty) => (
                      <option
                        key={specialty.id}
                        value={specialty.id}
                      >
                        {specialty.name}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Varsayılan Öğretmen')}
                </label>

                <select
                  name="defaultTeacherId"
                  value={form.defaultTeacherId}
                  onChange={handleChange}
                >
                  <option value="">
                    {t('Öğretmen seçilmedi')}
                  </option>

                  {teachers
                    .filter(
                      (teacher) =>
                        teacher.isActive !== false
                    )
                    .map((teacher) => (
                      <option
                        key={teacher.id}
                        value={teacher.id}
                      >
                        {teacher.fullName ||
                          teacher.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Varsayılan Süre')}
                </label>

                <div className="lesson-group-number-field">
                  <input
                    autoComplete="off"
                    type="number"
                    name="defaultDurationMinutes"
                    min="1"
                    value={form.defaultDurationMinutes}
                    onChange={handleChange}
                    required
                  />
                  <span>dk</span>
                </div>
              </div>

              <div className="form-group">
                <label>{t('Kontenjan')}</label>

                <input
                  autoComplete="off"
                  type="number"
                  name="capacity"
                  min="1"
                  value={form.capacity}
                  onChange={handleChange}
                  required
                />
              </div>

              <div className="form-group lesson-group-checkbox-field">
                <label className="lesson-group-checkbox">
                  <input
                    type="checkbox"
                    name="isActive"
                    checked={form.isActive}
                    onChange={handleChange}
                  />
                  <span>{t('Aktif grup')}</span>
                </label>
              </div>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={requestCloseGroupModal}
                disabled={saving}
              >
                {tc('düğme', 'İptal')}
              </button>

              <button
                type="submit"
                className="save-button"
                disabled={saving}
              >
                {saving
                  ? t('Kaydediliyor...')
                  : editingGroupId
                    ? t('Değişiklikleri Kaydet')
                    : t('Grubu Kaydet')}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      <section className="lesson-table-card">
        <div className="table-head">
          <div>
            <h2>{t('Kayıtlı Gruplar')}</h2>

            <p>
              {t('Grup bilgileri ve öğrenci kontenjanları.')}
            </p>
          </div>

          <div className="lesson-group-list-actions">
            <span className="lesson-count">
              {t('{0} grup', groups.length)}
            </span>

            <button
              type="button"
              className="save-button"
              onClick={openNewGroupModal}
            >
              {t('+ Yeni Grup Oluştur')}
            </button>
          </div>
        </div>

        {!loading && !error && groups.length > 0 && (
          <ListSearch
            label={t('Grup Ara')}
            value={groupSearch}
            onChange={setGroupSearch}
            placeholder={t('Grup adı, branş veya öğretmen')}
            resultText={
              groupSearch.trim()
                ? t('{0} sonuç', visibleGroups.length)
                : ''
            }
          />
        )}

        {loading ? (
          <div className="lesson-group-empty">
            {t('Gruplar yükleniyor...')}
          </div>
        ) : error ? (
          <div className="lesson-group-empty">
            {error}
          </div>
        ) : groups.length === 0 ? (
          <div className="lesson-group-empty">
            {t('Henüz ders grubu oluşturulmadı.')}
          </div>
        ) : visibleGroups.length === 0 ? (
          <div className="lesson-group-empty">
            {t('Aramaya uyan grup bulunamadı.')}
          </div>
        ) : (
          <div className="lesson-group-table-wrap">
            <table className="lesson-table lesson-group-table">
              <thead>
                <tr>
                  <th className="lesson-group-name-column">
                    {t('Grup Adı')}
                  </th>
                  <th className="lesson-group-specialty-column">
                    {t('Branş')}
                  </th>
                  <th className="lesson-group-teacher-column">
                    {t('Varsayılan Öğretmen')}
                  </th>
                  <th className="lesson-group-duration-column">
                    {t('Süre')}
                  </th>
                  <th className="lesson-group-capacity-column">
                    {t('Kontenjan')}
                  </th>
                  <th className="lesson-group-status-column">
                    {t('Durum')}
                  </th>
                  <th className="lesson-group-actions-column">
                    {t('İşlem')}
                  </th>
                </tr>
              </thead>

              <tbody>
                {visibleGroups.map((group) => (
                  <tr
                    key={group.id}
                    className={
                      String(editingGroupId) ===
                      String(group.id)
                        ? 'is-editing'
                        : undefined
                    }
                  >
                    <td className="lesson-group-name-column">
                      <span
                        className="lesson-group-name-text"
                        title={group.name}
                      >
                        {group.name}
                      </span>
                    </td>

                    <td className="lesson-group-specialty-column">
                      <span className="lesson-group-cell-text">
                        {group.specialtyName || '—'}
                      </span>
                    </td>

                    <td className="lesson-group-teacher-column">
                      <span
                        className="lesson-group-cell-text"
                        title={
                          group.defaultTeacherName ||
                          t('Atanmadı')
                        }
                      >
                        {group.defaultTeacherName || '—'}
                      </span>
                    </td>

                    <td className="lesson-group-duration-column">
                      <span className="lesson-group-duration-pill">
                        {t('{0} dk', group.defaultDurationMinutes)}
                      </span>
                    </td>

                    <td className="lesson-group-capacity-column">
                      <span className="lesson-group-capacity-pill">
                        {group.capacity}
                      </span>
                    </td>

                    <td className="lesson-group-status-column">
                      <span
                        className={`lesson-group-status ${
                          group.isActive
                            ? 'active'
                            : 'passive'
                        }`}
                      >
                        {group.isActive
                          ? t('Aktif')
                          : t('Pasif')}
                      </span>
                    </td>

                    <td className="lesson-group-actions-column">
                      <div className="lesson-group-row-actions">
                        <button
                          type="button"
                          className="lesson-group-manage-button"
                          onClick={() =>
                            openStudentManager(
                              group
                            )
                          }
                        >
                          {t('Öğrencileri Yönet')}
                        </button>

                        <button
                          type="button"
                          className="cancel-button"
                          onClick={() =>
                            toggleGroupStatus(
                              group
                            )
                          }
                        >
                          {group.isActive
                            ? t('Pasif Yap')
                            : t('Aktif Yap')}
                        </button>

                        <button
                          type="button"
                          className="lesson-group-edit-button"
                          onClick={() =>
                            startEditGroup(group)
                          }
                        >
                          {t('Düzenle')}
                        </button>

                        <button
                          type="button"
                          className="lesson-group-delete-button"
                          onClick={() =>
                            deleteGroup(group)
                          }
                          disabled={
                            deletingGroupId === group.id
                          }
                        >
                          {deletingGroupId === group.id
                            ? t('Siliniyor...')
                            : t('Sil')}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedGroup && (
        <div
          className="lesson-group-detail-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedGroupId('')
            }
          }}
        >
          <aside
            className="lesson-group-detail-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lesson-group-detail-title"
          >
            <div className="lesson-group-detail-head">
              <div>
                <span className="lesson-group-detail-badge">
                  {t('Grup Detayı')}
                </span>

                <h2 id="lesson-group-detail-title">
                  {selectedGroup.name}
                </h2>

                <p>
                  {selectedGroup.specialtyName}
                  {' · '}
                  {t('{0}/{1} öğrenci', groupStudents.length, selectedGroup.capacity)}
                </p>
              </div>

              <button
                type="button"
                className="lesson-group-detail-close"
                onClick={() => setSelectedGroupId('')}
                aria-label={t('Grup detayını kapat')}
              >
                ×
              </button>
            </div>

            <div className="lesson-group-detail-summary">
              <div>
                <span>{t('Varsayılan öğretmen')}</span>
                <strong>
                  {selectedGroup.defaultTeacherName || t('Atanmadı')}
                </strong>
              </div>

              <div>
                <span>{t('Ders süresi')}</span>
                <strong>
                  {t('{0} dk', selectedGroup.defaultDurationMinutes)}
                </strong>
              </div>

              <div>
                <span>{t('Kontenjan')}</span>
                <strong>
                  {groupStudents.length}/{selectedGroup.capacity}
                </strong>
              </div>

              <div>
                <span>{t('Paket ücretleri toplamı')}</span>
                <strong>
                  {formatMoney(groupPackageTotal)}
                </strong>
              </div>
            </div>

            <div className="lesson-group-detail-body">
              <section className="lesson-group-detail-section">
                <div className="lesson-group-detail-section-head">
                  <div>
                    <h3>{t('Öğrenciler')}</h3>
                    <p>{t('Gruba kayıtlı öğrenciler ve paketleri.')}</p>
                  </div>

                  <span className="lesson-group-count-badge">
                    {t('{0} öğrenci', groupStudents.length)}
                  </span>
                </div>

                {groupStudentsLoading ? (
                  <div className="lesson-group-empty">
                    {t('Grup öğrencileri yükleniyor...')}
                  </div>
                ) : groupStudentsError ? (
                  <div className="lesson-group-empty">
                    {groupStudentsError}
                  </div>
                ) : groupStudents.length === 0 ? (
                  <div className="lesson-group-empty compact">
                    {t('Bu gruba henüz öğrenci eklenmedi.')}
                  </div>
                ) : (
                  <div className="lesson-group-member-list">
                    {groupStudents.map((membership) => (
                      <article
                        key={membership.id}
                        className="lesson-group-member-card"
                      >
                        <div className="lesson-group-member-avatar">
                          {membership.studentName
                            .charAt(0)
                            .toLocaleUpperCase('tr-TR') || '?'}
                        </div>

                        <div className="lesson-group-member-info">
                          <strong>{membership.studentName}</strong>
                          <span>
                            {membership.packageName || t('Paket bilgisi yok')}
                            {membership.packagePrice > 0 &&
                              ` · ${formatMoney(membership.packagePrice)}${
                                membership.paymentPeriod
                                  ? ` / ${membership.paymentPeriod}`
                                  : ''
                              }`}
                          </span>
                          <small>
                            {membership.studentTcNo
                              ? t('TC: {0}', membership.studentTcNo)
                              : membership.studentPhone || ''}
                          </small>
                        </div>

                        <button
                          type="button"
                          className="lesson-group-remove-button"
                          onClick={() => removeStudent(membership)}
                          disabled={removingMembershipId === membership.id}
                        >
                          {removingMembershipId === membership.id
                            ? t('Çıkarılıyor...')
                            : t('Gruptan Çıkar')}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="lesson-group-detail-section add-student-section">
                <div className="lesson-group-detail-section-head">
                  <div>
                    <h3>{t('Öğrenci Ekle')}</h3>
                    <p>{t('Ad veya TC ile öğrenciyi bulun.')}</p>
                  </div>
                </div>

                <div className="lesson-group-add-student">
                  <div className="lesson-group-search-area">
                    <label>{t('Öğrenci Ara')}</label>

                    <input
                      value={studentSearch}
                      onChange={(event) => {
                        setStudentSearch(event.target.value)
                        setStudentResults([])
                        setStudentSearchError('')
                        setSelectedStudentId('')
                        setSelectedStudentPackages([])
                        setStudentPackagesError('')
                        setSelectedStudentPackageId('')
                      }}
                      placeholder={t('Ad veya TC ile ara')}
                    />

                    {normalizedSearch.length >= 2 &&
                      !selectedStudentId && (
                      <div className="lesson-group-search-results">
                        {studentSearchLoading ? (
                          <div className="lesson-group-no-result">
                            {t('Öğrenciler aranıyor...')}
                          </div>
                        ) : studentSearchError ? (
                          <div className="lesson-group-no-result">
                            {studentSearchError}
                          </div>
                        ) : studentResults.length > 0 ? (
                          studentResults.map((student) => (
                            <button
                              type="button"
                              key={student.id}
                              onClick={() => selectStudent(student)}
                            >
                              <strong>
                                {student.fullName || student.name}
                              </strong>
                              <span>
                                {student.tcNo
                                  ? t('TC: {0}', student.tcNo)
                                  : t('TC bilgisi yok')}
                              </span>
                            </button>
                          ))
                        ) : (
                          <div className="lesson-group-no-result">
                            {t('Eşleşen öğrenci bulunamadı.')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="form-group">
                    <label>{t('Öğrencinin Uygun Paketi')}</label>

                    <select
                      value={selectedStudentPackageId}
                      onChange={(event) =>
                        setSelectedStudentPackageId(event.target.value)
                      }
                      disabled={
                        !selectedStudentId ||
                        studentPackagesLoading
                      }
                    >
                      <option value="">
                        {!selectedStudentId
                          ? t('Önce öğrenci seçiniz')
                          : studentPackagesLoading
                            ? t('Paketler yükleniyor...')
                            : compatiblePackages.length > 0
                              ? t('Paket seçiniz')
                              : t('Uygun aktif paket bulunamadı')}
                      </option>

                      {compatiblePackages.map((item) => (
                        <option
                          key={item.studentPackageId}
                          value={item.studentPackageId}
                        >
                          {item.packageName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    className="save-button lesson-group-add-button"
                    onClick={addStudent}
                    disabled={addingStudent || !selectedStudentPackageId}
                  >
                    {addingStudent ? t('Ekleniyor...') : t('Gruba Ekle')}
                  </button>
                </div>

                {selectedStudentId &&
                  !studentPackagesLoading &&
                  studentPackagesError && (
                  <div className="lesson-group-warning">
                    {studentPackagesError}
                  </div>
                )}

                {selectedStudentId &&
                  !studentPackagesLoading &&
                  !studentPackagesError &&
                  compatiblePackages.length === 0 && (
                  <div className="lesson-group-warning">
                    {t('Seçilen öğrencinin bu grubun branşına uygun aktif paketi bulunmuyor.')}
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

export default LessonGroups