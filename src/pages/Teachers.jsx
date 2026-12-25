import { useEffect, useRef, useState } from 'react'

import {LoadingButton} from '../components/AsyncState'

import {createSpecialty} from '../services/catalogService'

import {
  createTeacher,
  deleteTeacher,
  getTeacherCvUrl,
  reactivateTeacher,
  setTeacherPassive,
  updateTeacher
} from '../services/teacherService'

import '../styles/teachers.css'

import {formatDate,getTodayKey} from '../utils/dateHelpers'

import {areIdsEqual,formatPhoneNumber,isValidMobilePhone,matchesSearchQuery,normalizeSearchText,normalizeStatusText,PHONE_INPUT_MAX_LENGTH} from '../utils/textHelpers'
import ListSearch from '../components/ListSearch'


import {
  alertDialog,
  confirmDialog,
  notify,
  promptDialog
} from '../lib/feedback'
import { t, getLocale, tc } from '../i18n'
const TEACHER_DRAFT_DISCARD_EVENT ='arti-akademi-discard-drafts'

let teacherFormDraftCache = null

const MAX_PHOTO_SIZE = 5 * 1024 * 1024
const MAX_CV_SIZE = 10 * 1024 * 1024
const ALLOWED_CV_EXTENSIONS = ['pdf']

const formatDateTime = (date = new Date()) =>date.toLocaleString(getLocale(), {day: '2-digit',month: 'long',year: 'numeric',hour: '2-digit',minute: '2-digit'})

const sanitizeFileName = (value) =>String(value || 'ogretmen').trim().toLocaleLowerCase('tr-TR').replaceAll('ç', 'c').replaceAll('ğ', 'g').replaceAll('ı', 'i').replaceAll('ö', 'o').replaceAll('ş', 's').replaceAll('ü', 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'ogretmen'

let pdfMakePromise = null
let pdfDocumentPromise = null

const getPdfMake = async () => {
  if (!pdfMakePromise) {
    pdfMakePromise = Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts')
    ]).then(
      ([
        pdfMakeModule,
        pdfFontsModule
      ]) => {
        const pdfMake =
          pdfMakeModule.default ||
          pdfMakeModule

        const pdfFonts =
          pdfFontsModule.default ||
          pdfFontsModule

        const virtualFonts =
          pdfFonts?.pdfMake?.vfs ||
          pdfFonts?.vfs ||
          pdfFonts

        if (
          typeof pdfMake
            .addVirtualFileSystem ===
          'function'
        ) {
          pdfMake.addVirtualFileSystem(
            virtualFonts
          )
        } else {
          pdfMake.vfs =
            virtualFonts
        }

        return pdfMake
      }
    )
  }

  return pdfMakePromise
}

const getPdfDocument = async () => {
  if (!pdfDocumentPromise) {
    pdfDocumentPromise =
      import('pdf-lib').then(
        (pdfLibModule) =>
          pdfLibModule.PDFDocument
      )
  }

  return pdfDocumentPromise
}

const getFileExtension = (value) =>
  String(value || '')
    .split('?')[0]
    .split('#')[0]
    .split('.')
    .pop()
    ?.toLocaleLowerCase('tr-TR') || ''

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error(t('Dosya okunamadı.')))
    reader.readAsDataURL(blob)
  })

const getPdfImage = async (value) => {
  if (typeof value !== 'string' || !value) {
    return null
  }

  if (value.startsWith('data:image/')) {
    return value
  }

  try {
    const response = await fetch(value)

    if (!response.ok) {
      throw new Error(t('Profil fotoğrafı alınamadı ({0}).', response.status))
    }

    const blob = await response.blob()

    if (!blob.type.startsWith('image/')) {
      throw new Error(t('Profil fotoğrafı geçerli bir görsel değil.'))
    }

    return await blobToDataUrl(blob)
  } catch (error) {
    console.warn('PDF profil fotoğrafı yükleme uyarısı:', error)
    return null
  }
}

const isTeacherCvPdf = (teacher) => {
  const fileName =
    teacher?.cvFileName ||
    teacher?.cvFile?.name ||
    teacher?.cvUrl ||
    ''

  return (
    teacher?.cvFile?.type === 'application/pdf' ||
    getFileExtension(fileName) === 'pdf'
  )
}

const getTeacherCvPdfBytes = async (teacher) => {
  if (!isTeacherCvPdf(teacher)) {
    return null
  }

  if (teacher.cvFile instanceof File) {
    return new Uint8Array(await teacher.cvFile.arrayBuffer())
  }

  const cvUrl =
    teacher.cvUrl ||
    await getTeacherCvUrl(teacher)

  if (!cvUrl) {
    return null
  }

  const response = await fetch(cvUrl)

  if (!response.ok) {
    throw new Error(t('CV dosyası alınamadı ({0}).', response.status))
  }

  return new Uint8Array(await response.arrayBuffer())
}

const createPdfBlob = async (
  documentDefinition
) => {
  const pdfMake =
    await getPdfMake()

  return new Promise(
    (resolve, reject) => {
      let completed = false

      const finish = (
        callback,
        value
      ) => {
        if (completed) {
          return
        }

        completed = true
        window.clearTimeout(
          timeoutId
        )
        callback(value)
      }

      const timeoutId =
        window.setTimeout(() => {
          finish(
            reject,
            new Error(
              t('PDF oluşturma işlemi zaman aşımına uğradı.')
            )
          )
        }, 30000)

      try {
        const result = pdfMake
          .createPdf(
            documentDefinition
          )
          .getBlob(
            (blob) =>
              finish(
                resolve,
                blob
              )
          )

        if (
          result &&
          typeof result.then ===
            'function'
        ) {
          result
            .then(
              (blob) =>
                finish(
                  resolve,
                  blob
                )
            )
            .catch(
              (error) =>
                finish(
                  reject,
                  error
                )
            )
        }
      } catch (error) {
        finish(
          reject,
          error
        )
      }
    }
  )
}

const mergePdfWithCv = async (
  teacherPdfBlob,
  cvPdfBytes
) => {
  if (!cvPdfBytes) {
    return teacherPdfBlob
  }

  const PDFDocument =
    await getPdfDocument()

  const mergedPdf =
    await PDFDocument.create()
  const teacherPdf = await PDFDocument.load(
    await teacherPdfBlob.arrayBuffer()
  )
  const cvPdf = await PDFDocument.load(cvPdfBytes)

  const teacherPages = await mergedPdf.copyPages(
    teacherPdf,
    teacherPdf.getPageIndices()
  )
  teacherPages.forEach((page) => mergedPdf.addPage(page))

  const cvPages = await mergedPdf.copyPages(
    cvPdf,
    cvPdf.getPageIndices()
  )
  cvPages.forEach((page) => mergedPdf.addPage(page))

  const mergedBytes = await mergedPdf.save()

  return new Blob([mergedBytes], {
    type: 'application/pdf'
  })
}

const downloadPdfBlob = (blob, fileName) => {
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = objectUrl
  link.download = fileName
  link.style.display = 'none'

  document.body.appendChild(link)
  link.click()
  link.remove()

  window.setTimeout(() => {
    URL.revokeObjectURL(objectUrl)
  }, 1500)
}

const getSpecialtyId = (specialty) =>typeof specialty === 'string'? specialty: specialty?.id ?? specialty?.name ?? ''

const getSpecialtyName = (specialty) =>typeof specialty === 'string'? specialty: specialty?.name ?? ''

const getSpecialtyNames = (specialties = []) =>(Array.isArray(specialties) ? specialties : []).map(getSpecialtyName).filter(Boolean)

const getSpecialtyText = (teacher) => {const names = getSpecialtyNames(teacher?.specialties)

if (names.length > 0) {return names.join(', ')}

return teacher?.branch || '-'}

// isAdmin: personel öğretmenleri iletişim bilgileriyle görür; hakediş oranı, ödeme günü ve değişiklik yalnız admin
function Teachers({teachers = [],setTeachers,specialties = [],setSpecialties,teachersLoading = false,unsavedChanges,isAdmin = false}) {const createEmptyForm = () => ({fullName: '',phone: '',email: '',birthDate: '',gender: '',specialties: [],isActive: true,photo: '',photoFile: null,photoPath: '',removePhoto: false,cvFile: null,cvFileName: '',cvFilePath: '',cvUrl: '',removeCv: false,commissionRate: 50,paymentDay: '',notes: ''})

const [showForm, setShowForm] = useState(() =>Boolean(teacherFormDraftCache?.showForm))

const [editingTeacherId,setEditingTeacherId] = useState(() =>teacherFormDraftCache?.editingTeacherId ??null)

const [teacherForm,setTeacherForm] = useState(() =>teacherFormDraftCache?.teacherForm ??createEmptyForm())

const [newSpecialty,setNewSpecialty] = useState(() =>teacherFormDraftCache?.newSpecialty ??'')
const [isCvDragActive, setIsCvDragActive] = useState(false)
const [teacherStatusFilter, setTeacherStatusFilter] = useState('active')
// Ad, uzmanlık, telefon veya e-postayla arama
const [teacherSearch, setTeacherSearch] = useState('')
const [creatingTeacherPdfId, setCreatingTeacherPdfId] = useState(null)
const [openingTeacherCvId, setOpeningTeacherCvId] = useState(null)

const [isSavingTeacher, setIsSavingTeacher] = useState(false)
const [isSavingSpecialty, setIsSavingSpecialty] = useState(false)
const [changingTeacherStatusId, setChangingTeacherStatusId] = useState(null)
const [actionError, setActionError] = useState('')

const photoInputRef = useRef(null)
const cvInputRef = useRef(null)

/*

Form açıkken girilen veriler geçici bellekte tutulur.

Böylece ortak uyarı penceresi açılıp kapandığında veya

bileşen yeniden oluşturulduğunda form kaybolmaz.*/
useEffect(() => {if (!showForm) {return}

teacherFormDraftCache = {

  showForm,
  editingTeacherId,
  teacherForm,
  newSpecialty
}

}, [showForm,editingTeacherId,teacherForm,newSpecialty])

/*

Kullanıcı "Kaydetmeden Çık" seçtiğinde App.jsx

bu olayı yayınlar ve öğretmen taslağı temizlenir.*/
useEffect(() => {const clearTeacherDraft = () => {teacherFormDraftCache = null}

window.addEventListener(

  TEACHER_DRAFT_DISCARD_EVENT,
  clearTeacherDraft
)

return () => {
  window.removeEventListener(
    TEACHER_DRAFT_DISCARD_EVENT,
    clearTeacherDraft
  )
}

}, [])

/*

Kaydedilmemiş değişiklik yoksa işlem doğrudan

çalışır. Değişiklik varsa App.jsx içindeki ortak

uyarı penceresi açılır.*/
const runProtectedAction = (action) => {if (unsavedChanges?.requestAction) {unsavedChanges.requestAction(action)
return}

action()

}

const paymentDayOptions = Array.from({ length: 31 },(_, index) => index + 1)

const handleTeacherChange = (event) => {const { name, value } = event.target

setActionError('')
unsavedChanges?.markDirty?.()

setTeacherForm((current) => ({
  ...current,
  [name]: name === 'phone' ? formatPhoneNumber(value) : value
}))

}

const handleSpecialtyToggle = (specialty) => {setActionError('')
unsavedChanges?.markDirty?.()

const specialtyId = String(
  getSpecialtyId(specialty)
)

setTeacherForm((current) => {
  const alreadySelected =
    current.specialties.some(
      (item) =>
        String(item) === specialtyId
    )

  return {
    ...current,
    specialties: alreadySelected
      ? current.specialties.filter(
          (item) =>
            String(item) !== specialtyId
        )
      : [
          ...current.specialties,
          specialtyId
        ]
  }
})

}

const handleNewSpecialtyChange = (event) => {setActionError('')
unsavedChanges?.markDirty?.()
setNewSpecialty(event.target.value)}

const handleAddSpecialty = async () => {const value = newSpecialty.trim()

if (!value) {
  notify(t('Uzmanlık adı giriniz.'))
  return
}

const normalizedValue =
  normalizeSearchText(value)

const existingSpecialty = specialties.find(
  (item) =>
    normalizeSearchText(
      getSpecialtyName(item)
    ) === normalizedValue
)

if (existingSpecialty) {
  const existingId = String(
    getSpecialtyId(existingSpecialty)
  )

  setTeacherForm((current) => ({
    ...current,
    specialties: current.specialties.includes(existingId)
      ? current.specialties
      : [
          ...current.specialties,
          existingId
        ]
  }))

  setNewSpecialty('')
  return
}

setIsSavingSpecialty(true)
setActionError('')

try {
  const savedSpecialty =
    await createSpecialty(value)

  notify.success(t('Branş eklendi.'))

  setSpecialties((current) => [
    ...current,
    savedSpecialty
  ])

  setTeacherForm((current) => ({
    ...current,
    specialties: [
      ...current.specialties,
      String(savedSpecialty.id)
    ]
  }))

  setNewSpecialty('')
  unsavedChanges?.markDirty?.()
} catch (error) {
  console.error(
    'Uzmanlık ekleme hatası:',
    error
  )

  setActionError(
    error instanceof Error
      ? error.message
      : t('Uzmanlık eklenemedi.')
  )
} finally {
  setIsSavingSpecialty(false)
}

}

const handlePhotoChange = (event) => {const file = event.target.files?.[0]

if (!file) {
  return
}

if (!file.type.startsWith('image/')) {
  notify(t('Lütfen geçerli bir görsel dosyası seçiniz.'))
  event.target.value = ''
  return
}

if (file.size > MAX_PHOTO_SIZE) {
  notify(t('Profil fotoğrafı en fazla 5 MB olabilir.'))
  event.target.value = ''
  return
}

unsavedChanges?.markDirty?.()

const reader = new FileReader()

reader.onloadend = () => {
  setTeacherForm((current) => ({
    ...current,
    photo: String(reader.result || ''),
    photoFile: file,
    removePhoto: false
  }))
}

reader.readAsDataURL(file)

}

const removePhoto = () => {unsavedChanges?.markDirty?.()

setTeacherForm((current) => ({
  ...current,
  photo: '',
  photoFile: null,
  removePhoto: true
}))

if (photoInputRef.current) {
  photoInputRef.current.value = ''
}

}

const validateCvFile = (file) => {const extension = file.name.split('.').pop()?.toLocaleLowerCase('tr-TR')

if (
  !extension ||
  !ALLOWED_CV_EXTENSIONS.includes(extension)
) {
  notify(t('CV dosyası PDF formatında olmalıdır.'))
  return false
}

if (file.size > MAX_CV_SIZE) {
  notify(t('CV dosyası en fazla 10 MB olabilir.'))
  return false
}

return true

}

const saveCvFileToForm = (file) => {if (!validateCvFile(file)) {return}

unsavedChanges?.markDirty?.()

setTeacherForm((current) => ({
  ...current,
  cvFile: file,
  cvFileName: file.name,
  removeCv: false
}))

}

const handleCvChange = (event) => {const file = event.target.files?.[0]

if (!file) {
  return
}

saveCvFileToForm(file)

}

const handleCvDragOver = (event) => {event.preventDefault()
setIsCvDragActive(true)}

const handleCvDragLeave = (event) => {event.preventDefault()
setIsCvDragActive(false)}

const handleCvDrop = (event) => {event.preventDefault()
setIsCvDragActive(false)

const file = event.dataTransfer.files?.[0]

if (!file) {
  return
}

saveCvFileToForm(file)

}

const removeCvFile = (event) => {event?.preventDefault()
event?.stopPropagation()

unsavedChanges?.markDirty?.()

setTeacherForm((current) => ({
  ...current,
  cvFile: null,
  cvFileName: '',
  cvFilePath: '',
  cvUrl: '',
  removeCv: true
}))

if (cvInputRef.current) {
  cvInputRef.current.value = ''
}

}

const performOpenAddForm = () => {teacherFormDraftCache = null
unsavedChanges?.markClean?.()

setActionError('')
setTeacherForm(createEmptyForm())
setNewSpecialty('')
setEditingTeacherId(null)
setIsCvDragActive(false)
setShowForm(true)

}

const openAddForm = () => {runProtectedAction(performOpenAddForm)}

const performOpenEditForm = (teacher) => {teacherFormDraftCache = null
unsavedChanges?.markClean?.()

setActionError('')
setTeacherForm({
  fullName: teacher.fullName || '',
  phone: formatPhoneNumber(teacher.phone),
  email: teacher.email || '',
  birthDate: teacher.birthDate || '',
  gender: teacher.gender || '',
  specialties:
    Array.isArray(teacher.specialties) &&
    teacher.specialties.length > 0
      ? teacher.specialties
          .map(getSpecialtyId)
          .filter(Boolean)
          .map(String)
      : teacher.branch
        ? [String(teacher.branch)]
        : [],
  isActive:
    teacher.isActive !== undefined
      ? teacher.isActive
      : teacher.status !== 'Pasif',
  photo:
    teacher.photo ||
    teacher.profilePhotoUrl ||
    '',
  photoFile: null,
  photoPath:
    teacher.photoPath ||
    teacher.profilePhotoPath ||
    '',
  removePhoto: false,
  cvFile: null,
  cvFileName:
    teacher.cvFileName || '',
  cvFilePath:
    teacher.cvFilePath || '',
  cvUrl:
    teacher.cvUrl || '',
  removeCv: false,
  commissionRate:
    teacher.commissionRate !== undefined
      ? teacher.commissionRate
      : 50,
  paymentDay:
    teacher.paymentDay ??
    teacher.teacherPaymentDay ??
    '',
  notes: teacher.notes || ''
})

setEditingTeacherId(teacher.id)
setNewSpecialty('')
setIsCvDragActive(false)
setShowForm(true)

}

const openEditForm = (teacher) => {runProtectedAction(() =>performOpenEditForm(teacher))}

const performCloseForm = () => {teacherFormDraftCache = null
unsavedChanges?.markClean?.()

setActionError('')
setTeacherForm(createEmptyForm())
setNewSpecialty('')
setEditingTeacherId(null)
setIsCvDragActive(false)
setShowForm(false)

}

const closeForm = () => {if (isSavingTeacher ||isSavingSpecialty) {return}

runProtectedAction(performCloseForm)

}

const saveTeacher = async (event) => {event.preventDefault()

if (!teacherForm.fullName.trim()) {
  notify(t('Ad soyad zorunludur.'))
  return
}

if (!teacherForm.phone.trim()) {
  notify(t('Telefon zorunludur.'))
  return
}

if (!isValidMobilePhone(teacherForm.phone)) {
  notify(t('Telefon 05xx xxx xx xx biçiminde 11 haneli olmalıdır.'))
  return
}

if (!teacherForm.email.trim()) {
  notify(t('E-posta zorunludur.'))
  return
}

if (!teacherForm.birthDate) {
  notify(t('Doğum tarihi zorunludur.'))
  return
}

if (!teacherForm.gender) {
  notify(t('Cinsiyet zorunludur.'))
  return
}

if (teacherForm.specialties.length === 0) {
  notify(t('En az bir uzmanlık seçiniz.'))
  return
}

const commissionRate = Number(
  teacherForm.commissionRate
)

if (
  !Number.isFinite(commissionRate) ||
  commissionRate < 0 ||
  commissionRate > 100
) {
  notify(
    t('Hakediş yüzdesi 0 ile 100 arasında olmalıdır.')
  )
  return
}

const paymentDay = Number(
  teacherForm.paymentDay
)

if (
  !Number.isInteger(paymentDay) ||
  paymentDay < 1 ||
  paymentDay > 31
) {
  notify(t('Aylık ödeme gününü seçiniz.'))
  return
}

setIsSavingTeacher(true)
setActionError('')

try {
  const savedTeacher =
    editingTeacherId
      ? await updateTeacher(
          editingTeacherId,
          teacherForm
        )
      : await createTeacher(
          teacherForm
        )

      notify.success(editingTeacherId ? t('Öğretmen bilgileri güncellendi.') : t('Öğretmen kaydedildi.'))

  setTeachers((current) => {
    if (editingTeacherId) {
      return current.map((teacher) =>
        areIdsEqual(
          teacher.id,
          editingTeacherId
        )
          ? savedTeacher
          : teacher
      )
    }

    return [
      savedTeacher,
      ...current
    ]
  })

  unsavedChanges?.markClean?.()
  performCloseForm()
} catch (error) {
  console.error(
    'Öğretmen kaydetme hatası:',
    error
  )

  setActionError(
    error instanceof Error
      ? error.message
      : t('Öğretmen kaydedilemedi.')
  )
} finally {
  setIsSavingTeacher(false)
}

}

const changeTeacherStatus = async (teacher) => {const isCurrentlyActive =teacher.isActive !== false &&normalizeStatusText(teacher.status) !== 'pasif'

setActionError('')

if (isCurrentlyActive) {
  const passiveReason = await promptDialog({
    title: t('{0} pasife alınacak', teacher.fullName),
    message: t('Geçmiş ders, paket ve ödeme kayıtları korunacaktır.'),
    label: t('Pasife alma nedeni'),
    defaultValue: teacher.passiveReason || '',
    required: true,
    confirmText: t('Pasife Al'),
    tone: 'danger'
  })

  if (passiveReason === null) {
    return
  }

  setChangingTeacherStatusId(
    teacher.id
  )

  try {
    const updatedTeacher =
      await setTeacherPassive(
        teacher.id,
        passiveReason,
        getTodayKey()
      )

    notify.success(t('Öğretmen pasife alındı.'))

    setTeachers((current) =>
      current.map((item) =>
        areIdsEqual(
          item.id,
          teacher.id
        )
          ? updatedTeacher
          : item
      )
    )
  } catch (error) {
    console.error(
      'Öğretmen pasife alma hatası:',
      error
    )

    setActionError(
      error instanceof Error
        ? error.message
        : t('Öğretmen pasife alınamadı.')
    )
  } finally {
    setChangingTeacherStatusId(
      null
    )
  }

  return
}

const isConfirmed = await confirmDialog(
  t('{0} yeniden aktif öğretmen olarak işaretlensin mi?', teacher.fullName)
)

if (!isConfirmed) {
  return
}

setChangingTeacherStatusId(
  teacher.id
)

try {
  const updatedTeacher =
    await reactivateTeacher(
      teacher.id,
      getTodayKey()
    )

  notify.success(t('Öğretmen yeniden aktif edildi.'))

  setTeachers((current) =>
    current.map((item) =>
      areIdsEqual(
        item.id,
        teacher.id
      )
        ? updatedTeacher
        : item
    )
  )
} catch (error) {
  console.error(
    'Öğretmen aktifleştirme hatası:',
    error
  )

  setActionError(
    error instanceof Error
      ? error.message
      : t('Öğretmen aktifleştirilemedi.')
  )
} finally {
  setChangingTeacherStatusId(
    null
  )
}

}

const removeTeacher = async (teacher) => {
  setActionError('')

  const isConfirmed = await confirmDialog({
    title: `${teacher.fullName} silinecek`,
    message:
      t('Öğretmen yalnızca hakedişi tamamen ödendiyse silinebilir. Ders veya ödeme geçmişi varsa kişisel bilgileri (telefon, e-posta, fotoğraf, CV) silinir ve öğretmen listelerden kalkar; geçmiş ders ve ödeme kayıtları raporlarda adıyla korunur. Bu işlem geri alınamaz.'),
    confirmText: t('Evet, Sil'),
    tone: 'danger'
  })

  if (!isConfirmed) {
    return
  }

  setChangingTeacherStatusId(
    teacher.id
  )

  try {
    await deleteTeacher(teacher.id)

    notify.success(t('Öğretmen silindi.'))

    setTeachers((current) =>
      current.filter(
        (item) =>
          !areIdsEqual(
            item.id,
            teacher.id
          )
      )
    )
  } catch (error) {
    if (error?.isBlocked) {
      await alertDialog({
        title: t('Öğretmen silinemez'),
        message: error.message
      })
      return
    }

    console.error(
      'Öğretmen silme hatası:',
      error
    )

    setActionError(
      error instanceof Error
        ? error.message
        : t('Öğretmen silinemedi.')
    )
  } finally {
    setChangingTeacherStatusId(
      null
    )
  }
}

const openCvFile = async (teacher) => {
  if (!teacher) {
    return
  }

  if (teacher.cvFile instanceof File) {
    const localCvUrl = URL.createObjectURL(
      teacher.cvFile
    )

    window.open(
      localCvUrl,
      '_blank',
      'noopener,noreferrer'
    )

    setTimeout(() => {
      URL.revokeObjectURL(localCvUrl)
    }, 1000)

    return
  }

  if (
    !teacher.cvUrl &&
    !teacher.cvFilePath
  ) {
    return
  }

  setOpeningTeacherCvId(
    teacher.id
  )
  setActionError('')

  /*
   * Async signed URL isteği popup engeline takılmasın diye
   * pencereyi doğrudan kullanıcı tıklaması sırasında açıyoruz.
   */
  const previewWindow =
    window.open(
      'about:blank',
      '_blank'
    )

  if (previewWindow) {
    previewWindow.opener = null
    previewWindow.document.title =
      t('CV yükleniyor...')
  }

  try {
    const cvUrl =
      teacher.cvUrl ||
      await getTeacherCvUrl(
        teacher
      )

    if (!cvUrl) {
      throw new Error(
        t('CV dosyasına erişim bağlantısı oluşturulamadı.')
      )
    }

    if (!teacher.cvUrl) {
      setTeachers((current) =>
        current.map((item) =>
          areIdsEqual(
            item.id,
            teacher.id
          )
            ? {
                ...item,
                cvUrl
              }
            : item
        )
      )
    }

    if (previewWindow) {
      previewWindow.location.replace(
        cvUrl
      )
    } else {
      window.open(
        cvUrl,
        '_blank',
        'noopener,noreferrer'
      )
    }
  } catch (error) {
    if (
      previewWindow &&
      !previewWindow.closed
    ) {
      previewWindow.close()
    }

    console.error(
      'CV görüntüleme hatası:',
      error
    )

    setActionError(
      error instanceof Error
        ? error.message
        : t('CV dosyası görüntülenemedi.')
    )
  } finally {
    setOpeningTeacherCvId(
      null
    )
  }
}

const getTeacherPaymentDay = (teacher) =>teacher.paymentDay ??teacher.teacherPaymentDay ??''

const isTeacherActive = (teacher) =>teacher.isActive !== false &&normalizeStatusText(teacher.status) !== 'pasif'

const activeTeacherCount = teachers.filter(isTeacherActive).length

const passiveTeacherCount =teachers.length - activeTeacherCount

const filteredTeachers = teachers.filter((teacher) => {
  const matchesStatus =
    teacherStatusFilter === 'active'
      ? isTeacherActive(teacher)
      : teacherStatusFilter === 'passive'
        ? !isTeacherActive(teacher)
        : true

  return (
    matchesStatus &&
    matchesSearchQuery(
      [
        teacher.fullName || teacher.name,
        getSpecialtyText(teacher),
        teacher.phone,
        teacher.email
      ],
      teacherSearch
    )
  )
})

const createTeacherPdf = async (teacher) => {if (!teacher) {return}

setCreatingTeacherPdfId(teacher.id)

try {
  const paymentDay = getTeacherPaymentDay(teacher)
  const isActive = isTeacherActive(teacher)
  const statusText = isActive ? t('Aktif') : t('Pasif')
  const specialtyText =
    getSpecialtyText(teacher)
  const cvText =
    teacher.cvFileName ||
    (teacher.cvFile || teacher.cvUrl || teacher.cvFilePath
      ? t('CV dosyası mevcut')
      : t('CV bulunmuyor'))
  const teacherPhoto = await getPdfImage(
    teacher.photo || teacher.profilePhotoUrl || ''
  )
  const initials = String(teacher.fullName || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || '?'

  const labelCell = (label) => ({
    text: label,
    bold: true,
    color: '#475569',
    fillColor: '#F8FAFC',
    margin: [8, 7, 8, 7]
  })

  const valueCell = (value) => ({
    text: String(value || '-'),
    color: '#0F172A',
    margin: [8, 7, 8, 7]
  })

  const infoTableLayout = {
    hLineColor: () => '#DCE6EE',
    vLineColor: () => '#DCE6EE',
    hLineWidth: () => 0.8,
    vLineWidth: () => 0.8,
    paddingLeft: () => 0,
    paddingRight: () => 0,
    paddingTop: () => 0,
    paddingBottom: () => 0
  }

  const profileVisual = teacherPhoto
    ? {
        image: teacherPhoto,
        width: 72,
        height: 72,
        fit: [72, 72],
        alignment: 'center',
        margin: [0, 0, 0, 0]
      }
    : {
        table: {
          widths: [72],
          heights: [72],
          body: [
            [
              {
                text: initials,
                alignment: 'center',
                color: '#0F766E',
                fillColor: '#CCFBF1',
                bold: true,
                fontSize: 22,
                margin: [0, 24, 0, 0]
              }
            ]
          ]
        },
        layout: {
          hLineColor: () => '#99F6E4',
          vLineColor: () => '#99F6E4',
          hLineWidth: () => 1,
          vLineWidth: () => 1,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0
        }
      }

  const documentDefinition = {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 48],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 9.3,
      color: '#334155',
      lineHeight: 1.2
    },
    footer: (currentPage, pageCount) => ({
      margin: [40, 10, 40, 0],
      columns: [
        {
          text: t('Eğitim Yönetim Paneli - Kurum içi öğretmen bilgi formu'),
          color: '#94A3B8',
          fontSize: 7.5
        },
        {
          text: `${currentPage} / ${pageCount}`,
          alignment: 'right',
          color: '#94A3B8',
          fontSize: 7.5
        }
      ]
    }),
    content: [
      {
        columns: [
          {
            stack: [
              {
                text: t('EĞİTİM YÖNETİM PANELİ'),
                color: '#0F766E',
                bold: true,
                fontSize: 10
              },
              {
                text: t('ÖĞRETMEN BİLGİ FORMU'),
                bold: true,
                fontSize: 18,
                color: '#0F172A',
                margin: [0, 4, 0, 2]
              },
              {
                text: t('Kurum içi öğretmen kayıt özeti'),
                color: '#64748B',
                fontSize: 8.5
              }
            ]
          },
          {
            width: 150,
            stack: [
              {
                text: t('Belge Oluşturma Tarihi'),
                alignment: 'right',
                color: '#64748B',
                fontSize: 8
              },
              {
                text: formatDateTime(),
                alignment: 'right',
                bold: true,
                color: '#0F172A',
                fontSize: 9,
                margin: [0, 3, 0, 0]
              }
            ]
          }
        ],
        margin: [0, 0, 0, 9]
      },
      {
        canvas: [
          {
            type: 'line',
            x1: 0,
            y1: 0,
            x2: 515,
            y2: 0,
            lineWidth: 2,
            lineColor: '#14B8A6'
          }
        ],
        margin: [0, 0, 0, 13]
      },
      {
        table: {
          widths: [86, '*', 84],
          body: [
            [
              {
                ...profileVisual,
                margin: [7, 7, 7, 7]
              },
              {
                stack: [
                  {
                    text: teacher.fullName || '-',
                    bold: true,
                    color: '#0F172A',
                    fontSize: 17,
                    margin: [0, 8, 0, 5]
                  },
                  {
                    text: specialtyText,
                    color: '#475569',
                    fontSize: 9.5,
                    margin: [0, 0, 0, 4]
                  },
                  {
                    text: teacher.email || '-',
                    color: '#64748B',
                    fontSize: 8.5
                  }
                ],
                margin: [4, 0, 4, 0]
              },
              {
                text: statusText,
                alignment: 'center',
                bold: true,
                color: isActive ? '#15803D' : '#B45309',
                fillColor: isActive ? '#DCFCE7' : '#FEF3C7',
                margin: [8, 8, 8, 8]
              }
            ]
          ]
        },
        layout: {
          fillColor: (rowIndex, node, columnIndex) =>
            columnIndex === 1 ? '#F8FAFC' : null,
          hLineColor: () => '#DCE6EE',
          vLineColor: () => '#DCE6EE',
          hLineWidth: () => 0.8,
          vLineWidth: () => 0.8,
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0
        },
        margin: [0, 0, 0, 14]
      },
      {
        text: t('Kişisel ve İletişim Bilgileri'),
        style: 'sectionTitle'
      },
      {
        table: {
          widths: [94, '*', 94, '*'],
          body: [
            [
              labelCell(t('Telefon')),
              valueCell(teacher.phone),
              labelCell(t('E-posta')),
              valueCell(teacher.email)
            ],
            [
              labelCell(t('Doğum Tarihi')),
              valueCell(formatDate(teacher.birthDate)),
              labelCell(t('Cinsiyet')),
              valueCell(teacher.gender)
            ]
          ]
        },
        layout: infoTableLayout,
        margin: [0, 0, 0, 13]
      },
      {
        text: t('Mesleki ve Finansal Bilgiler'),
        style: 'sectionTitle'
      },
      {
        table: {
          widths: [104, '*', 104, '*'],
          body: [
            [
              labelCell(t('Uzmanlıklar')),
              {
                ...valueCell(specialtyText),
                colSpan: 3
              },
              {},
              {}
            ],
            [
              labelCell(t('Hakediş Oranı')),
              valueCell(`%${Number(teacher.commissionRate || 0)}`),
              labelCell(t('Aylık Ödeme Günü')),
              valueCell(
                paymentDay
                  ? `Her ayın ${paymentDay}. günü`
                  : 'Tanımlı değil'
              )
            ],
            [
              labelCell(t('CV / Belge')),
              {
                ...valueCell(cvText),
                colSpan: 3
              },
              {},
              {}
            ]
          ]
        },
        layout: infoTableLayout,
        margin: [0, 0, 0, 13]
      },
      ...(!isActive
        ? [
            {
              text: t('Pasif Kayıt Bilgileri'),
              style: 'sectionTitle'
            },
            {
              table: {
                widths: [104, '*', 104, '*'],
                body: [
                  [
                    labelCell(t('Pasife Alma Tarihi')),
                    valueCell(formatDate(teacher.passiveDate)),
                    labelCell(t('Pasife Alma Nedeni')),
                    valueCell(teacher.passiveReason)
                  ]
                ]
              },
              layout: infoTableLayout,
              margin: [0, 0, 0, 13]
            }
          ]
        : []),
      {
        text: t('Açıklama / Not'),
        style: 'sectionTitle'
      },
      {
        table: {
          widths: ['*'],
          body: [
            [
              {
                text: teacher.notes || t('Not bulunmamaktadır.'),
                color: teacher.notes ? '#334155' : '#94A3B8',
                italics: !teacher.notes,
                margin: [9, 9, 9, 9]
              }
            ]
          ]
        },
        layout: infoTableLayout
      },
      {
        text:
          t('Bu belge kurum içi kullanım amacıyla oluşturulmuştur. Kişisel verileri yalnızca yetkili kişilerle paylaşınız.'),
        color: '#94A3B8',
        fontSize: 7.5,
        alignment: 'center',
        margin: [0, 16, 0, 0]
      }
    ],
    styles: {
      sectionTitle: {
        bold: true,
        fontSize: 11,
        color: '#0F172A',
        margin: [0, 0, 0, 6]
      }
    }
  }

  const fileName =
    `${sanitizeFileName(teacher.fullName)}-ogretmen-bilgi-formu.pdf`

  const teacherPdfBlob = await createPdfBlob(documentDefinition)

  let finalPdfBlob = teacherPdfBlob
  let cvCouldNotBeAdded = false

  if (isTeacherCvPdf(teacher)) {
    try {
      const cvPdfBytes = await getTeacherCvPdfBytes(teacher)

      if (cvPdfBytes) {
        finalPdfBlob = await mergePdfWithCv(
          teacherPdfBlob,
          cvPdfBytes
        )
      } else {
        cvCouldNotBeAdded = true
      }
    } catch (cvError) {
      console.error('CV PDF birleştirme hatası:', cvError)
      cvCouldNotBeAdded = true
    }
  }

  downloadPdfBlob(finalPdfBlob, fileName)

  if (cvCouldNotBeAdded) {
    notify(
      t('Öğretmen bilgi formu indirildi ancak CV PDF dosyası belgeye eklenemedi. CV bağlantısını ve Storage erişimini kontrol ediniz.')
    )
  } else if (
    (teacher.cvFile || teacher.cvUrl || teacher.cvFilePath || teacher.cvFileName) &&
    !isTeacherCvPdf(teacher)
  ) {
    notify(
      t('Öğretmen bilgi formu indirildi ancak mevcut CV dosyası PDF formatında olmadığı için belgeye eklenemedi. CV dosyasını PDF olarak yeniden yükleyiniz.')
    )
  }
} catch (error) {
  console.error('Öğretmen PDF oluşturma hatası:', error)
  notify(
    error instanceof Error
      ? t('PDF oluşturulamadı: {0}', error.message)
      : t('PDF oluşturulamadı. Sayfayı yenileyip tekrar deneyiniz.')
  )
} finally {
  setCreatingTeacherPdfId(null)
}

}

return (<div className="dashboard-shell"><section className="page-card"><div><span className="page-badge">{t('Öğretmen Yönetimi')}</span>

      <h1>{t('Öğretmenler')}</h1>

      <p>
        {isAdmin
          ? t('Öğretmen bilgilerini, uzmanlıklarını, hakediş yüzdelerini ve ödeme günlerini yönetin.')
          : t('Öğretmenlerin iletişim bilgilerini ve uzmanlıklarını görüntüleyin.')}
      </p>
    </div>

    {isAdmin && (
    <div className="teacher-page-actions">
      <button
        className="manage-button"
        type="button"
        onClick={openAddForm}
        disabled={
          isSavingTeacher ||
          teachersLoading
        }
      >
        {t('+ Öğretmen Ekle')}
      </button>
    </div>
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
    <section className="student-form-card teacher-form-card">
      <div className="section-title-row">
        <h2>
          {editingTeacherId
            ? t('Öğretmen Düzenle')
            : t('Yeni Öğretmen Ekle')}
        </h2>

        <button
          className="edit-section-button"
          type="button"
          onClick={closeForm}
          disabled={
            isSavingTeacher ||
            isSavingSpecialty
          }
        >
          {t('Kapat')}
        </button>
      </div>

      <form onSubmit={saveTeacher} autoComplete="off">
        <div className="teacher-form-top">
          <aside className="teacher-photo-section">
            <span className="teacher-photo-label">
              {t('Profil Fotoğrafı')}
            </span>

            <label className="teacher-photo-upload">
              {teacherForm.photo ? (
                <img
                  className="teacher-photo-large-preview"
                  src={teacherForm.photo}
                  alt={t('Öğretmen profil önizlemesi')}
                />
              ) : (
                <span className="teacher-default-photo-icon">
                  <svg
                    viewBox="0 0 160 160"
                    aria-hidden="true"
                  >
                    <circle cx="80" cy="80" r="58" />
                    <circle
                      cx="80"
                      cy="63"
                      r="23"
                      fill="#f8fafc"
                    />
                    <path
                      d="M38 126c5-25 23-39 42-39s37 14 42 39"
                      fill="#f8fafc"
                    />
                  </svg>
                </span>
              )}

              <span className="teacher-photo-plus">
                +
              </span>

              <input
                ref={photoInputRef}
                className="hidden-file-input"
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                disabled={isSavingTeacher}
              />
            </label>

            <p className="teacher-photo-help">
              {t('Fotoğraf eklemek veya değiştirmek için alana tıklayın.')}
            </p>

            {teacherForm.photo && (
              <button
                className="teacher-photo-remove"
                type="button"
                onClick={removePhoto}
              >
                {t('Fotoğrafı Kaldır')}
              </button>
            )}

            <div
              className={`teacher-current-status ${
                teacherForm.isActive !== false
                  ? 'active'
                  : 'passive'
              }`}
            >
              <span />
              <div>
                <strong>
                  {teacherForm.isActive !== false
                    ? t('Aktif öğretmen')
                    : t('Pasif öğretmen')}
                </strong>
                <small>
                  {t('Durum değişikliği öğretmen listesinden yapılır.')}
                </small>
              </div>
            </div>
          </aside>

          <div className="teacher-form-content">
            <div className="form-grid">
              <div className="form-group">
                <label>
                  {t('Ad Soyad')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <input
                  autoComplete="off"
                  name="fullName"
                  value={teacherForm.fullName}
                  onChange={handleTeacherChange}
                  placeholder={t('Örn: Meral Hoca')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Telefon')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <input
                  autoComplete="off"
                  type="tel"
                  inputMode="numeric"
                  maxLength={PHONE_INPUT_MAX_LENGTH}
                  name="phone"
                  value={teacherForm.phone}
                  onChange={handleTeacherChange}
                  placeholder={t('05xx xxx xx xx')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('E-posta')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <input
                  autoComplete="off"
                  type="email"
                  name="email"
                  value={teacherForm.email}
                  onChange={handleTeacherChange}
                  placeholder={t('ornek@mail.com')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Doğum Tarihi')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <input
                  autoComplete="off"
                  type="date"
                  name="birthDate"
                  value={teacherForm.birthDate}
                  onChange={handleTeacherChange}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Cinsiyet')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <select
                  name="gender"
                  value={teacherForm.gender}
                  onChange={handleTeacherChange}
                >
                  <option value="">
                    {t('Seçiniz')}
                  </option>
                  <option value="Kadın">
                    {t('Kadın')}
                  </option>
                  <option value="Erkek">
                    {t('Erkek')}
                  </option>
                </select>
              </div>

              <div className="form-group">
                <label>
                  {t('Hakediş Yüzdesi (%)')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <input
                  autoComplete="off"
                  type="number"
                  name="commissionRate"
                  value={
                    teacherForm.commissionRate
                  }
                  onChange={handleTeacherChange}
                  min="0"
                  max="100"
                  step="1"
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Aylık Ödeme Günü')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <select
                  name="paymentDay"
                  value={teacherForm.paymentDay}
                  onChange={handleTeacherChange}
                >
                  <option value="">
                    {t('Ödeme günü seçiniz')}
                  </option>

                  {paymentDayOptions.map((day) => (
                    <option
                      key={day}
                      value={day}
                    >
                      {t('Her ayın {0}. günü', day)}
                    </option>
                  ))}
                </select>

                <small className="field-help-text">
                  {t('29, 30 veya 31 seçilirse kısa aylarda ayın son günü kullanılır.')}
                </small>
              </div>

              <div className="form-group full-width">
                <label>
                  {t('Uzmanlıklar')}
                  <span className="required-star">
                    *
                  </span>
                </label>

                <div className="specialty-grid">
                  {specialties.map((specialty) => {
                    const specialtyId = String(
                      getSpecialtyId(specialty)
                    )
                    const specialtyName =
                      getSpecialtyName(specialty)
                    const isSelected =
                      teacherForm.specialties.some(
                        (item) =>
                          String(item) ===
                          specialtyId
                      )

                    return (
                      <label
                        className={`specialty-item ${
                          isSelected
                            ? 'selected'
                            : ''
                        }`}
                        key={specialtyId}
                      >
                        <input
                          autoComplete="off"
                          type="checkbox"
                          checked={isSelected}
                          onChange={() =>
                            handleSpecialtyToggle(
                              specialty
                            )
                          }
                        />
                        {specialtyName}
                      </label>
                    )
                  })}
                </div>

                <div className="specialty-add-row specialty-add-row-bottom">
                  <input
                    autoComplete="off"
                    value={newSpecialty}
                    onChange={
                      handleNewSpecialtyChange
                    }
                    placeholder={t('Yeni uzmanlık ekle, örn: Solfej')}
                  />

                  <LoadingButton
                    type="button"
                    loading={isSavingSpecialty}
                    loadingText={t('Ekleniyor...')}
                    disabled={isSavingTeacher}
                    onClick={handleAddSpecialty}
                  >
                    {t('+ Ekle')}
                  </LoadingButton>
                </div>
              </div>

              <div className="form-group full-width">
                <label>{t('Açıklama / Not')}</label>

                <textarea
                  autoComplete="off"
                  name="notes"
                  value={teacherForm.notes}
                  onChange={handleTeacherChange}
                  placeholder={t('Öğretmenin deneyimleri, çalışma düzeni veya diğer notlar')}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="teacher-commission-box package-calculation-box">
          <div>
            <span>
              {t('Hakediş ve Ödeme Bilgisi')}
            </span>

            <p>
              {t('Hakediş, öğretmene bağlı öğrenci paketlerinin toplam ücreti üzerinden belirlenen yüzdeye göre hesaplanır.')}
            </p>
          </div>

          <div className="package-calculation-grid teacher-payment-summary-grid">
            <div className="package-calculation-item">
              <small>{t('Öğretmen Payı')}</small>
              <strong>
                %{teacherForm.commissionRate || 0}
              </strong>
            </div>

            <div className="package-calculation-item">
              <small>{t('Kuruma Kalan')}</small>
              <strong>
                %
                {100 -
                  Number(
                    teacherForm.commissionRate ||
                      0
                  )}
              </strong>
            </div>

            <div className="package-calculation-item">
              <small>{t('Ödeme Günü')}</small>
              <strong>
                {teacherForm.paymentDay
                  ? t('Ayın {0}. günü', teacherForm.paymentDay)
                  : t('Seçilmedi')}
              </strong>
            </div>
          </div>
        </div>

        <div className="teacher-cv-section">
          <label>{t('CV / Belge')}</label>

          <label
            className={`teacher-cv-dropzone ${
              isCvDragActive
                ? 'teacher-cv-dropzone-active'
                : ''
            }`}
            onDragOver={handleCvDragOver}
            onDragLeave={handleCvDragLeave}
            onDrop={handleCvDrop}
          >
            {teacherForm.cvFileName ? (
              <div className="teacher-cv-selected">
                <span className="teacher-cv-file-icon">
                  CV
                </span>

                <div className="teacher-cv-file-info">
                  <strong>
                    {teacherForm.cvFileName}
                  </strong>
                  <span>
                    {t('Dosya seçildi. Değiştirmek için alana tekrar tıklayın.')}
                  </span>
                </div>

                <button
                  className="teacher-cv-remove"
                  type="button"
                  onClick={removeCvFile}
                >
                  {t('Kaldır')}
                </button>
              </div>
            ) : (
              <div className="teacher-cv-empty">
                <span className="teacher-upload-icon">
                  <svg
                    viewBox="0 0 32 32"
                    aria-hidden="true"
                  >
                    <path d="M16 22V7" />
                    <path d="m10 13 6-6 6 6" />
                    <path d="M7 23v3h18v-3" />
                  </svg>
                </span>

                <div>
                  <strong>
                    {t('CV dosyasını buraya sürükleyin')}
                  </strong>
                  <p>
                    {t('veya dosya seçmek için tıklayın')}
                  </p>
                  <small>
                    {t('PDF · En fazla 10 MB')}
                  </small>
                </div>
              </div>
            )}

            <input
              ref={cvInputRef}
              className="hidden-file-input"
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleCvChange}
              disabled={isSavingTeacher}
            />
          </label>
        </div>

        <div className="form-actions">
          <button
            className="cancel-button"
            type="button"
            onClick={closeForm}
            disabled={
              isSavingTeacher ||
              isSavingSpecialty
            }
          >
            {tc('düğme', 'İptal')}
          </button>

          <LoadingButton
            className="save-button"
            type="submit"
            loading={isSavingTeacher}
            loadingText={
              editingTeacherId
                ? t('Güncelleniyor...')
                : t('Kaydediliyor...')
            }
            disabled={isSavingSpecialty}
          >
            {editingTeacherId
              ? t('Güncelle')
              : t('Kaydet')}
          </LoadingButton>
        </div>
      </form>
    </section>
  )}

  <section className="lesson-table-card">
    <div className="table-head">
      <div>
        <h2>{t('Öğretmen Listesi')}</h2>

        <p>
          {isAdmin
            ? t('Kayıtlı öğretmenler, uzmanlıklar, hakediş oranları ve ödeme günleri')
            : t('Kayıtlı öğretmenler ve uzmanlıkları')}
        </p>
      </div>

      <button
        className="lesson-count"
        type="button"
      >
        {teachersLoading
          ? t('— öğretmen')
          : t('{0} öğretmen', filteredTeachers.length)}
      </button>
    </div>

    <ListSearch
      label={t('Öğretmen Ara')}
      value={teacherSearch}
      onChange={setTeacherSearch}
      placeholder={t('Ad, uzmanlık, telefon veya e-posta')}
      resultText={
        teacherSearch.trim()
          ? t('{0} sonuç', filteredTeachers.length)
          : ''
      }
    />

    <div className="teacher-status-filter-bar">
      <button
        type="button"
        className={`teacher-status-filter-button ${
          teacherStatusFilter === 'active'
            ? 'selected'
            : ''
        }`}
        onClick={() =>
          setTeacherStatusFilter('active')
        }
      >
        {t('Aktif (')}
        {teachersLoading
          ? '—'
          : activeTeacherCount}
        )
      </button>

      <button
        type="button"
        className={`teacher-status-filter-button ${
          teacherStatusFilter === 'passive'
            ? 'selected'
            : ''
        }`}
        onClick={() =>
          setTeacherStatusFilter('passive')
        }
      >
        {t('Pasif (')}
        {teachersLoading
          ? '—'
          : passiveTeacherCount}
        )
      </button>

      <button
        type="button"
        className={`teacher-status-filter-button ${
          teacherStatusFilter === 'all'
            ? 'selected'
            : ''
        }`}
        onClick={() =>
          setTeacherStatusFilter('all')
        }
      >
        {t('Tümü (')}
        {teachersLoading
          ? '—'
          : teachers.length}
        )
      </button>
    </div>

    <div className="payment-table-wrapper">
      <table
        className={`lesson-table teacher-list-table ${
          isAdmin ? '' : 'staff-view'
        }`}
      >
        <thead>
          <tr>
            <th>{t('Öğretmen')}</th>
            <th>{t('Telefon')}</th>
            <th>{t('E-posta')}</th>
            <th>{t('Uzmanlıklar')}</th>
            {isAdmin && <th>{t('CV / Belge')}</th>}
            {isAdmin && <th>{t('Hakediş')}</th>}
            {isAdmin && <th>{t('Ödeme Günü')}</th>}
            <th>{t('Durum')}</th>
            {isAdmin && <th>{t('İşlem')}</th>}
          </tr>
        </thead>

        <tbody>
          {teachersLoading ? (
            <tr>
              <td
                className="empty-table"
                colSpan={isAdmin ? 9 : 5}
              >
                {t('Öğretmenler yükleniyor...')}
              </td>
            </tr>
          ) : filteredTeachers.length > 0 ? (
            filteredTeachers.map((teacher) => {
              const paymentDay =
                getTeacherPaymentDay(teacher)

              return (
                <tr key={teacher.id}>
                  <td>
                    <div className="teacher-table-user">
                      <div className="teacher-table-photo">
                        {teacher.photo ||
                        teacher.profilePhotoUrl ? (
                          <img
                            src={
                              teacher.photo ||
                              teacher.profilePhotoUrl
                            }
                            alt={teacher.fullName}
                          />
                        ) : (
                          <span>
                            {teacher.fullName
                              ?.charAt(0)
                              ?.toUpperCase() ||
                              '?'}
                          </span>
                        )}
                      </div>

                      <strong>
                        {teacher.fullName}
                      </strong>
                    </div>
                  </td>

                  <td className="teacher-phone-cell">
                    {teacher.phone || '-'}
                  </td>

                  <td className="teacher-email-cell">
                    {teacher.email || '-'}
                  </td>

                  <td>
                    {getSpecialtyText(teacher)}
                  </td>

                  {isAdmin && (
                  <td>
                    {teacher.cvUrl ||
                    teacher.cvFile ||
                    teacher.cvFilePath ? (
                      <button
                        className="detail-button"
                        type="button"
                        onClick={() =>
                          openCvFile(teacher)
                        }
                        disabled={areIdsEqual(
                          openingTeacherCvId,
                          teacher.id
                        )}
                      >
                        {areIdsEqual(
                          openingTeacherCvId,
                          teacher.id
                        )
                          ? t('Açılıyor...')
                          : t('CV Görüntüle')}
                      </button>
                    ) : (
                      teacher.cvFileName || '-'
                    )}
                  </td>
                  )}

                  {isAdmin && (
                  <td>
                    %{teacher.commissionRate || 0}
                  </td>
                  )}

                  {isAdmin && (
                  <td>
                    {paymentDay
                      ? t('Her ayın {0}. günü', paymentDay)
                      : t('Tanımlı değil')}
                  </td>
                  )}

                  <td>
                    <div className="teacher-status-cell">
                      <span
                        className={`status-badge ${
                          isTeacherActive(teacher)
                            ? 'paid'
                            : 'pending'
                        }`}
                      >
                        {isTeacherActive(teacher)
                          ? t('Aktif')
                          : t('Pasif')}
                      </span>

                      {/* Tarih ayrı satırda; uzun neden iki satırda kısalır, tamamı ipucunda */}
                      {!isTeacherActive(teacher) && (
                        <small className="teacher-passive-note">
                          <span>
                            {teacher.passiveDate
                              ? formatDate(teacher.passiveDate)
                              : t('Tarih yok')}
                          </span>
                          {teacher.passiveReason && (
                            <span
                              className="teacher-passive-reason"
                              title={teacher.passiveReason}
                            >
                              {teacher.passiveReason}
                            </span>
                          )}
                        </small>
                      )}
                    </div>
                  </td>

                  {isAdmin && (
                  <td>
                    <div className="table-actions teacher-table-actions">
                      <button
                        className="teacher-pdf-button"
                        type="button"
                        onClick={() =>
                          createTeacherPdf(teacher)
                        }
                        disabled={
                          areIdsEqual(
                            creatingTeacherPdfId,
                            teacher.id
                          )
                        }
                      >
                        {areIdsEqual(
                          creatingTeacherPdfId,
                          teacher.id
                        )
                          ? t('Hazırlanıyor...')
                          : 'PDF'}
                      </button>

                      <button
                        className="detail-button"
                        type="button"
                        disabled={areIdsEqual(
                          changingTeacherStatusId,
                          teacher.id
                        )}
                        onClick={() =>
                          openEditForm(teacher)
                        }
                      >
                        {t('Düzenle')}
                      </button>

                      <LoadingButton
                        className={
                          isTeacherActive(teacher)
                            ? 'teacher-passive-button'
                            : 'teacher-reactivate-button'
                        }
                        type="button"
                        loading={areIdsEqual(
                          changingTeacherStatusId,
                          teacher.id
                        )}
                        loadingText={t('İşleniyor...')}
                        disabled={isSavingTeacher}
                        onClick={() =>
                          changeTeacherStatus(
                            teacher
                          )
                        }
                      >
                        {isTeacherActive(teacher)
                          ? t('Pasife Al')
                          : t('Aktifleştir')}
                      </LoadingButton>

                      {!isTeacherActive(teacher) && (
                        <button
                          className="teacher-delete-button"
                          type="button"
                          disabled={
                            isSavingTeacher ||
                            areIdsEqual(
                              changingTeacherStatusId,
                              teacher.id
                            )
                          }
                          onClick={() =>
                            removeTeacher(teacher)
                          }
                        >
                          {t('Sil')}
                        </button>
                      )}
                    </div>
                  </td>
                  )}
                </tr>
              )
            })
          ) : (
            <tr>
              <td
                className="empty-table"
                colSpan={isAdmin ? 9 : 5}
              >
                {teacherSearch.trim()
                  ? t('Aramaya uyan öğretmen bulunamadı.')
                  : t('Seçili duruma uygun öğretmen kaydı bulunmamaktadır.')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  </section>
</div>

)}

export default Teachers