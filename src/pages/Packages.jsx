import {
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react'

import {
  LoadingButton
} from '../components/AsyncState'

import {
  createPackage,
  createSpecialty,
  setPackageActiveStatus,
  updatePackage
} from '../services/catalogService'

import {
  formatPrice
} from '../utils/dateHelpers'

import {
  areIdsEqual,
  matchesSearchQuery,
  normalizeSearchText,
  normalizeStatusText
} from '../utils/textHelpers'


import {
  confirmDialog,
  notify
} from '../lib/feedback'
import FormModal from '../components/FormModal'
import ListSearch from '../components/ListSearch'
import { t, tc } from '../i18n'
const PACKAGE_DRAFT_KEY =
  'arti-akademi-package-draft'

const EMPTY_PACKAGE_FORM = {
  name: '',
  specialtyId: '',
  instrument: '',
  duration: '60 dk',
  lessonCount: 1,
  totalPrice: ''
}

const getSpecialtyId = (specialty) =>
  typeof specialty === 'string'
    ? specialty
    : specialty?.id ?? specialty?.name ?? ''

const getSpecialtyName = (specialty) =>
  typeof specialty === 'string'
    ? specialty
    : specialty?.name ?? ''

const formatSpecialtyName = (value) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('tr-TR')
    .replace(
      /(^|\s)([a-zçğıöşü])/g,
      (_, space, letter) =>
        `${space}${letter.toLocaleUpperCase(
          'tr-TR'
        )}`
    )

function Packages({
  packages = [],
  setPackages = () => {},
  specialties = [],
  setSpecialties = () => {},
  packagesLoading = false,
  unsavedChanges,
  // Personel paketleri görür, ekleyemez / değiştiremez (veritabanında da)
  isAdmin = false
}) {
  const unsavedChangesRef =
    useRef(unsavedChanges)

  useEffect(() => {
    unsavedChangesRef.current =
      unsavedChanges
  }, [unsavedChanges])

  const [showForm, setShowForm] =
    useState(false)

  const [
    editingPackageId,
    setEditingPackageId
  ] = useState(null)

  const [packageForm, setPackageForm] =
    useState(EMPTY_PACKAGE_FORM)

  const [isSaving, setIsSaving] =
    useState(false)

  const [
    deletingPackageId,
    setDeletingPackageId
  ] = useState(null)

  const [actionError, setActionError] =
    useState('')

  const [
    specialtyInput,
    setSpecialtyInput
  ] = useState('')

  const [
    isSavingSpecialty,
    setIsSavingSpecialty
  ] = useState(false)

  const runProtectedAction = (action) => {
    if (unsavedChanges?.requestAction) {
      unsavedChanges.requestAction(action)
      return
    }

    action()
  }

  const specialtyOptions = useMemo(
    () =>
      specialties
        .filter(
          (specialty) =>
            specialty?.isActive !== false
        )
        .map((specialty) => ({
          id: String(
            getSpecialtyId(specialty)
          ),
          name:
            getSpecialtyName(specialty)
        }))
        .filter(
          (specialty) =>
            specialty.id &&
            specialty.name
        )
        .sort((a, b) =>
          a.name.localeCompare(
            b.name,
            'tr-TR'
          )
        ),
    [specialties]
  )

  const exactSpecialtyMatch =
    useMemo(() => {
      const normalizedInput =
        normalizeSearchText(
          specialtyInput
        )

      if (!normalizedInput) {
        return null
      }

      return (
        specialtyOptions.find(
          (specialty) =>
            normalizeSearchText(
              specialty.name
            ) === normalizedInput
        ) ?? null
      )
    }, [
      specialtyInput,
      specialtyOptions
    ])

  const canCreateSpecialty =
    specialtyInput.trim() !== '' &&
    !exactSpecialtyMatch

  useEffect(() => {
    try {
      const savedDraft =
        sessionStorage.getItem(
          PACKAGE_DRAFT_KEY
        )

      if (!savedDraft) {
        return
      }

      const parsedDraft =
        JSON.parse(savedDraft)

      if (!parsedDraft?.packageForm) {
        return
      }

      const restoredForm = {
        ...EMPTY_PACKAGE_FORM,
        ...parsedDraft.packageForm
      }

      setPackageForm(restoredForm)
      setSpecialtyInput(
        restoredForm.instrument || ''
      )

      setEditingPackageId(
        parsedDraft.editingPackageId ??
          null
      )

      setShowForm(true)
      unsavedChangesRef.current
        ?.markDirty?.()
    } catch (error) {
      console.error(
        'Paket taslağı okunamadı:',
        error
      )

      sessionStorage.removeItem(
        PACKAGE_DRAFT_KEY
      )
    }
  }, [])

  useEffect(() => {
    if (!showForm) {
      return
    }

    try {
      sessionStorage.setItem(
        PACKAGE_DRAFT_KEY,
        JSON.stringify({
          packageForm,
          editingPackageId
        })
      )
    } catch (error) {
      console.error(
        'Paket taslağı kaydedilemedi:',
        error
      )
    }
  }, [
    showForm,
    packageForm,
    editingPackageId
  ])

  const clearPackageDraft = () => {
    sessionStorage.removeItem(
      PACKAGE_DRAFT_KEY
    )
  }

  const calculateUnitPrice = (
    totalPrice,
    lessonCount
  ) => {
    const price = Number(totalPrice)
    const count = Number(lessonCount)

    if (
      !Number.isFinite(price) ||
      !Number.isFinite(count) ||
      price <= 0 ||
      count <= 0
    ) {
      return 0
    }

    return price / count
  }

  const selectSpecialty = (
    specialty
  ) => {
    if (!specialty) {
      setPackageForm((current) => ({
        ...current,
        specialtyId: '',
        instrument:
          specialtyInput.trim()
      }))

      return
    }

    setSpecialtyInput(
      specialty.name
    )

    setPackageForm((current) => ({
      ...current,
      specialtyId:
        specialty.id,
      instrument:
        specialty.name
    }))
  }

  const handleSpecialtyInputChange = (
    event
  ) => {
    const value = event.target.value

    setSpecialtyInput(value)
    setActionError('')
    unsavedChanges?.markDirty?.()

    const matchedSpecialty =
      specialtyOptions.find(
        (specialty) =>
          normalizeSearchText(
            specialty.name
          ) ===
          normalizeSearchText(
            value
          )
      )

    if (matchedSpecialty) {
      selectSpecialty(
        matchedSpecialty
      )
      return
    }

    setPackageForm((current) => ({
      ...current,
      specialtyId: '',
      instrument: value
    }))
  }

  const handleSpecialtyBlur = () => {
    if (exactSpecialtyMatch) {
      selectSpecialty(
        exactSpecialtyMatch
      )
    }
  }

  const saveNewSpecialty = async () => {
    const formattedName =
      formatSpecialtyName(
        specialtyInput
      )

    if (!formattedName) {
      setActionError(
        t('Branş adı boş bırakılamaz.')
      )
      return
    }

    const existingSpecialty =
      specialtyOptions.find(
        (specialty) =>
          normalizeSearchText(
            specialty.name
          ) ===
          normalizeSearchText(
            formattedName
          )
      )

    if (existingSpecialty) {
      selectSpecialty(
        existingSpecialty
      )
      return
    }

    setIsSavingSpecialty(true)
    setActionError('')

    try {
      const savedSpecialty =
        await createSpecialty(
          formattedName
        )

      notify.success(t('Branş eklendi.'))

      setSpecialties((current) => [
        ...current,
        savedSpecialty
      ])

      setSpecialtyInput(
        savedSpecialty.name
      )

      setPackageForm((current) => ({
        ...current,
        specialtyId: String(
          savedSpecialty.id
        ),
        instrument:
          savedSpecialty.name
      }))

      unsavedChanges?.markDirty?.()
    } catch (error) {
      console.error(
        'Branş kaydetme hatası:',
        error
      )

      setActionError(
        error instanceof Error
          ? error.message
          : t('Branş kaydedilemedi.')
      )
    } finally {
      setIsSavingSpecialty(false)
    }
  }

  const handlePackageChange = (event) => {
    const { name, value } = event.target

    setActionError('')
    unsavedChanges?.markDirty?.()

    setPackageForm((current) => ({
      ...current,
      [name]: value
    }))
  }

  const performOpenAddForm = () => {
    unsavedChanges?.markClean?.()
    clearPackageDraft()

    setPackageForm(EMPTY_PACKAGE_FORM)
    setSpecialtyInput('')
    setEditingPackageId(null)
    setActionError('')
    setShowForm(true)
  }

  const openAddForm = () => {
    runProtectedAction(
      performOpenAddForm
    )
  }

  const performOpenEditForm = (item) => {
    unsavedChanges?.markClean?.()
    clearPackageDraft()

    const matchedSpecialty =
      specialties.find((specialty) =>
        areIdsEqual(
          getSpecialtyId(specialty),
          item.specialtyId ??
            item.specialty_id
        ) ||
        normalizeSearchText(
          getSpecialtyName(specialty)
        ) ===
          normalizeSearchText(
            item.instrument
          )
      )

    const instrumentName =
      item.instrument ||
      getSpecialtyName(
        matchedSpecialty
      ) ||
      ''

    setPackageForm({
      name: item.name || '',
      specialtyId: String(
        item.specialtyId ??
          item.specialty_id ??
          getSpecialtyId(
            matchedSpecialty
          ) ??
          ''
      ),
      instrument:
        instrumentName,
      duration:
        item.duration ||
        `${
          item.durationMinutes || 60
        } dk`,
      lessonCount:
        item.lessonCount !== undefined
          ? item.lessonCount
          : 1,
      totalPrice:
        item.totalPrice !== undefined
          ? item.totalPrice
          : ''
    })

    setSpecialtyInput(
      instrumentName
    )

    setEditingPackageId(item.id)
    setActionError('')
    setShowForm(true)
  }

  const openEditForm = (item) => {
    runProtectedAction(() =>
      performOpenEditForm(item)
    )
  }

  const performCloseForm = () => {
    unsavedChanges?.markClean?.()
    clearPackageDraft()

    setPackageForm(EMPTY_PACKAGE_FORM)
    setSpecialtyInput('')
    setEditingPackageId(null)
    setActionError('')
    setShowForm(false)
  }

  const closeForm = () => {
    if (
      isSaving ||
      isSavingSpecialty
    ) {
      return
    }

    runProtectedAction(
      performCloseForm
    )
  }

  const validateForm = () => {
    const trimmedName =
      packageForm.name.trim()

    const lessonCount = Number(
      packageForm.lessonCount
    )

    const totalPrice = Number(
      packageForm.totalPrice
    )

    if (!trimmedName) {
      notify(t('Paket adı zorunludur.'))
      return null
    }

    if (
      !packageForm.specialtyId
    ) {
      notify(
        t('Listeden bir branş seçin veya yazdığınız yeni branşı önce kaydedin.')
      )
      return null
    }

    if (
      !Number.isInteger(lessonCount) ||
      lessonCount < 1
    ) {
      notify(
        t('Paket içindeki ders sayısı 1 veya daha büyük bir tam sayı olmalıdır.')
      )
      return null
    }

    if (
      !Number.isFinite(totalPrice) ||
      totalPrice <= 0
    ) {
      notify(
        t('Paket ücreti 0’dan büyük olmalıdır.')
      )
      return null
    }

    const sameNamePackages =
      packages.filter(
        (item) =>
          !areIdsEqual(
            item.id,
            editingPackageId
          ) &&
          normalizeSearchText(
            item.name
          ) ===
            normalizeSearchText(
              trimmedName
            )
      )

    const activeDuplicate =
      sameNamePackages.find(
        (item) =>
          item.isActive !== false &&
          normalizeStatusText(
            item.status
          ) !== 'pasif'
      )

    if (activeDuplicate) {
      notify(
        t('Bu paket adıyla aktif bir kayıt bulunmaktadır.')
      )
      return null
    }

    const archivedMatch =
      sameNamePackages.find(
        (item) =>
          item.isActive === false ||
          normalizeStatusText(
            item.status
          ) === 'pasif'
      ) ?? null

    return {
      formData: {
        ...packageForm,
        name: trimmedName,
        lessonCount,
        totalPrice
      },
      archivedMatch
    }
  }

  const savePackage = async (event) => {
    event.preventDefault()

    const validationResult =
      validateForm()

    if (!validationResult) {
      return
    }

    const {
      formData,
      archivedMatch
    } = validationResult

    if (
      !editingPackageId &&
      archivedMatch
    ) {
      const shouldRestore =
        await confirmDialog(
          t('{0} adlı paket daha önce silinmiş. Yeni bilgilerle geri yüklensin mi?', archivedMatch.name)
        )

      if (!shouldRestore) {
        return
      }
    }

    setIsSaving(true)
    setActionError('')

    try {
      let savedPackage

      if (editingPackageId) {
        savedPackage =
          await updatePackage(
            editingPackageId,
            formData
          )
      } else if (archivedMatch) {
        await updatePackage(
          archivedMatch.id,
          formData
        )

        savedPackage =
          await setPackageActiveStatus(
            archivedMatch.id,
            true
          )
      } else {
        savedPackage =
          await createPackage(
            formData
          )
      }

      notify.success(editingPackageId ? t('Paket güncellendi.') : t('Paket kaydedildi.'))

      setPackages((current) => {
        const targetId =
          editingPackageId ??
          archivedMatch?.id

        if (targetId) {
          return current.map((item) =>
            areIdsEqual(
              item.id,
              targetId
            )
              ? savedPackage
              : item
          )
        }

        return [
          savedPackage,
          ...current
        ]
      })

      unsavedChanges?.markClean?.()
      performCloseForm()
    } catch (error) {
      console.error(
        'Paket kaydetme hatası:',
        error
      )

      setActionError(
        error instanceof Error
          ? error.message
          : t('Paket kaydedilemedi.')
      )
    } finally {
      setIsSaving(false)
    }
  }

  const deletePackage = async (
    packageItem
  ) => {
    const isConfirmed = await confirmDialog(
      t('{0} paketini silmek istediğinize emin misiniz? Paket geçmiş kayıtlarda kullanılıyorsa veritabanından tamamen kaldırılmayacak, arşivlenecektir.', packageItem.name)
    )

    if (!isConfirmed) {
      return
    }

    setDeletingPackageId(
      packageItem.id
    )
    setActionError('')

    try {
      await setPackageActiveStatus(
        packageItem.id,
        false
      )

      notify.success(t('Paket durumu güncellendi.'))

      setPackages((current) =>
        current.map((item) =>
          areIdsEqual(
            item.id,
            packageItem.id
          )
            ? {
                ...item,
                isActive: false,
                status: 'Pasif'
              }
            : item
        )
      )
    } catch (error) {
      console.error(
        'Paket silme hatası:',
        error
      )

      setActionError(
        error instanceof Error
          ? error.message
          : t('Paket silinemedi.')
      )
    } finally {
      setDeletingPackageId(null)
    }
  }

  const activePackages = packages.filter(
    (item) =>
      item.isActive !== false &&
      normalizeStatusText(
        item.status
      ) !== 'pasif'
  )

  // Paket adı (ve branş) ile arama
  const [packageSearch, setPackageSearch] =
    useState('')

  const visiblePackages = activePackages.filter(
    (item) =>
      matchesSearchQuery(
        [item.name, item.instrument],
        packageSearch
      )
  )

  const unitPrice =
    calculateUnitPrice(
      packageForm.totalPrice,
      packageForm.lessonCount
    )

  return (
    <div className="dashboard-shell">
      <section className="page-card">
        <div>
          <span className="page-badge">
            {t('Paket Yönetimi')}
          </span>

          <h1>{t('Ders Paketleri')}</h1>

          <p>
            {t('Ders paketlerini branş, ders süresi, ders sayısı ve ücret bilgileriyle yönetin.')}
          </p>
        </div>

        {isAdmin && (
        <button
          className="manage-button"
          type="button"
          onClick={openAddForm}
          disabled={isSaving}
        >
          {t('+ Paket Ekle')}
        </button>
        )}
      </section>

      {actionError && (
        <div
          className="finance-empty-warning"
          role="alert"
        >
          {actionError}
        </div>
      )}

      {showForm && (
        <FormModal
          eyebrow={t('Paket Yönetimi')}
          title={
            editingPackageId
              ? t('Paket Düzenle')
              : t('Yeni Paket Ekle')
          }
          onClose={closeForm}
          closeDisabled={
            isSaving ||
            isSavingSpecialty
          }
          size="large"
        >
        <div className="student-form-card package-form-card form-modal-content">
          <form
            className="package-form"
            autoComplete="off"
            onSubmit={savePackage}
          >
            <div className="form-grid">
              <div className="form-group">
                <label>{t('Paket Adı')}</label>

                <input
                  autoComplete="off"
                  name="name"
                  value={packageForm.name}
                  onChange={handlePackageChange}
                  placeholder={t('Örn: Aylık Gitar Özel Ders')}
                  disabled={isSaving}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Branş')}
                </label>

                <div className="specialty-inline-row">
                  <input
                    autoComplete="off"
                    list="package-specialty-options"
                    value={specialtyInput}
                    onChange={
                      handleSpecialtyInputChange
                    }
                    onBlur={
                      handleSpecialtyBlur
                    }
                    placeholder={t('Branş ara veya yaz')}
                    disabled={
                      isSaving ||
                      isSavingSpecialty
                    }
                  />

                  <datalist id="package-specialty-options">
                    {specialtyOptions.map(
                      (specialty) => (
                        <option
                          key={specialty.id}
                          value={
                            specialty.name
                          }
                        />
                      )
                    )}
                  </datalist>

                  {canCreateSpecialty && (
                    <LoadingButton
                      type="button"
                      className="edit-section-button specialty-add-button"
                      loading={
                        isSavingSpecialty
                      }
                      loadingText={t('Ekleniyor...')}
                      disabled={isSaving}
                      onClick={
                        saveNewSpecialty
                      }
                    >
                      {t('+ “{0}” Ekle', formatSpecialtyName(
                        specialtyInput
                      ))}
                    </LoadingButton>
                  )}
                </div>

                {exactSpecialtyMatch && (
                  <small className="field-help-text">
                    {t('Mevcut branş seçildi: {0}', exactSpecialtyMatch.name)}
                  </small>
                )}

                {!exactSpecialtyMatch &&
                  specialtyInput.trim() && (
                    <small className="field-help-text">
                      {t('Bu branş henüz kayıtlı değil. Ekle düğmesine basarak kaydedin.')}
                    </small>
                  )}

                {!specialtyInput.trim() &&
                  specialtyOptions.length ===
                    0 && (
                  <small className="field-help-text">
                    {t('Henüz branş tanımlanmadı. Branş adını yazarak ekleyebilirsiniz.')}
                  </small>
                )}
              </div>

              <div className="form-group">
                <label>
                  {t('Bir Dersin Süresi')}
                </label>

                <select
                  name="duration"
                  value={
                    packageForm.duration
                  }
                  onChange={
                    handlePackageChange
                  }
                  disabled={isSaving}
                >
                  <option value="30 dk">
                    {t('30 dakika')}
                  </option>
                  <option value="45 dk">
                    {t('45 dakika')}
                  </option>
                  <option value="60 dk">
                    {t('60 dakika')}
                  </option>
                  <option value="90 dk">
                    {t('90 dakika')}
                  </option>
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Paket İçindeki Ders Sayısı')}
                </label>

                <input
                  autoComplete="off"
                  type="number"
                  name="lessonCount"
                  value={
                    packageForm.lessonCount
                  }
                  onChange={
                    handlePackageChange
                  }
                  min="1"
                  step="1"
                  placeholder={t('Örn: 4')}
                  disabled={isSaving}
                />
              </div>

              <div className="form-group">
                <label>{t('Paket Ücreti')}</label>

                <input
                  autoComplete="off"
                  type="number"
                  name="totalPrice"
                  value={
                    packageForm.totalPrice
                  }
                  onChange={
                    handlePackageChange
                  }
                  placeholder={t('Örn: 4000')}
                  min="1"
                  step="0.01"
                  disabled={isSaving}
                />
              </div>

              <div className="form-group">
                <label>{t('Durum')}</label>

                <input
                  value={
                    editingPackageId
                      ? t('Durum listeden değiştirilir')
                      : t('Yeni paket aktif oluşturulur')
                  }
                  readOnly
                />
              </div>

              <div className="form-group full-width">
                <div className="package-calculation-box">
                  <div className="package-summary-description">
                    <span>
                      {t('Paket Özeti')}
                    </span>

                    <p>
                      {t('Paket içeriği ve birim ders ücreti, girilen bilgilere göre otomatik hesaplanır.')}
                    </p>
                  </div>

                  <div className="package-calculation-grid package-summary-grid">
                    <div className="package-calculation-item">
                      <small>
                        {t('Toplam Ders')}
                      </small>

                      <strong>
                        {Number(
                          packageForm.lessonCount ||
                            0
                        )}{' '}
                        ders
                      </strong>
                    </div>

                    <div className="package-calculation-item">
                      <small>
                        {t('Bir Dersin Süresi')}
                      </small>

                      <strong>
                        {packageForm.duration ||
                          '60 dk'}
                      </strong>
                    </div>

                    <div className="package-calculation-item">
                      <small>
                        {t('Paket Ücreti')}
                      </small>

                      <strong>
                        ₺
                        {formatPrice(
                          packageForm.totalPrice
                        )}
                      </strong>
                    </div>

                    <div className="package-calculation-item">
                      <small>
                        {t('Birim Ders Ücreti')}
                      </small>

                      <strong>
                        ₺
                        {formatPrice(
                          unitPrice
                        )}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="form-actions package-form-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={closeForm}
                disabled={
                  isSaving ||
                  isSavingSpecialty
                }
              >
                {tc('düğme', 'İptal')}
              </button>

              <LoadingButton
                type="submit"
                className="save-button"
                loading={isSaving}
                loadingText={
                  editingPackageId
                    ? t('Güncelleniyor...')
                    : t('Kaydediliyor...')
                }
                disabled={
                  isSavingSpecialty
                }
              >
                {editingPackageId
                  ? t('Güncelle')
                  : t('Kaydet')}
              </LoadingButton>
            </div>
          </form>
        </div>
        </FormModal>
      )}

      <section className="lesson-table-card">
        <div className="table-head">
          <div>
            <h2>{t('Paket Listesi')}</h2>

            <p>
              {t('Tanımlı ders paketleri ve paket ücret bilgileri')}
            </p>
          </div>

          <button
            className="lesson-count"
            type="button"
          >
            {packagesLoading
              ? t('— paket')
              : t('{0} paket', activePackages.length)}
          </button>
        </div>

        <ListSearch
          label={t('Paket Ara')}
          value={packageSearch}
          onChange={setPackageSearch}
          placeholder={t('Paket adı veya branş')}
          resultText={
            packageSearch.trim()
              ? t('{0} sonuç', visiblePackages.length)
              : ''
          }
        />

        <table className="lesson-table package-list-table">
          <thead>
            <tr>
              <th>{t('Paket Adı')}</th>
              <th>{t('Branş')}</th>
              <th>{t('Bir Dersin Süresi')}</th>
              <th>{t('Ders Sayısı')}</th>
              <th>{t('Paket Ücreti')}</th>
              <th>{t('Birim Ders Ücreti')}</th>
              <th>{t('Durum')}</th>
              {isAdmin && <th>{t('İşlem')}</th>}
            </tr>
          </thead>

          <tbody>
            {packagesLoading ? (
              <tr>
                <td
                  colSpan={isAdmin ? 8 : 7}
                  className="empty-table"
                >
                  {t('Paketler yükleniyor...')}
                </td>
              </tr>
            ) : visiblePackages.length > 0 ? (
              visiblePackages.map((item) => {
                const isDeleting =
                  areIdsEqual(
                    deletingPackageId,
                    item.id
                  )

                return (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>
                      {item.instrument || '-'}
                    </td>
                    <td>
                      {item.duration ||
                        '60 dk'}
                    </td>
                    <td>
                      {item.lessonCount}
                    </td>
                    <td>
                      ₺
                      {formatPrice(
                        item.totalPrice
                      )}
                    </td>
                    <td>
                      ₺
                      {formatPrice(
                        item.unitPrice !==
                          undefined
                          ? item.unitPrice
                          : calculateUnitPrice(
                              item.totalPrice,
                              item.lessonCount
                            )
                      )}
                    </td>
                    <td>
                      <span className="status-badge paid">
                        {t('Aktif')}
                      </span>
                    </td>
                    {isAdmin && (
                    <td>
                      <div className="table-actions">
                        <button
                          className="detail-button"
                          type="button"
                          onClick={() =>
                            openEditForm(item)
                          }
                          disabled={
                            isDeleting ||
                            isSaving
                          }
                        >
                          {t('Düzenle')}
                        </button>

                        <LoadingButton
                          className="delete-button"
                          type="button"
                          loading={isDeleting}
                          loadingText={t('Siliniyor...')}
                          disabled={isSaving}
                          onClick={() =>
                            deletePackage(item)
                          }
                        >
                          {t('Sil')}
                        </LoadingButton>
                      </div>
                    </td>
                    )}
                  </tr>
                )
              })
            ) : (
              <tr>
                <td
                  colSpan={isAdmin ? 8 : 7}
                  className="empty-table"
                >
                  {activePackages.length > 0
                    ? t('Aramaya uyan paket bulunamadı.')
                    : t('Henüz paket tanımlanmadı.')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  )
}

export default Packages