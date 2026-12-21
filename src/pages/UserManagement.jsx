import {
  useCallback,
  useEffect,
  useMemo,
  useState
} from 'react'

import {
  createPanelUser,
  deletePanelUser,
  getManagedUsers,
  resetPanelUserPassword,
  setPanelUserRole,
  transferPanelOwnership
} from '../services/userManagementService'


import { confirmDialog } from '../lib/feedback'
import '../styles/UserManagement.css'
import FormModal from '../components/FormModal'
import { t, getLocale } from '../i18n'

const PASSWORD_LENGTH = 14
const LOWERCASE = 'abcdefghijkmnopqrstuvwxyz'
const UPPERCASE = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
const SYMBOLS = '!@#$%*-_'
const ALL_PASSWORD_CHARS =
  LOWERCASE +
  UPPERCASE +
  DIGITS +
  SYMBOLS

function randomIndex(max) {
  const values = new Uint32Array(1)
  crypto.getRandomValues(values)
  return values[0] % max
}

function pickRandom(source) {
  return source[randomIndex(source.length)]
}

function generateStrongPassword() {
  const chars = [
    pickRandom(LOWERCASE),
    pickRandom(UPPERCASE),
    pickRandom(DIGITS),
    pickRandom(SYMBOLS)
  ]

  while (chars.length < PASSWORD_LENGTH) {
    chars.push(
      pickRandom(ALL_PASSWORD_CHARS)
    )
  }

  for (
    let index = chars.length - 1;
    index > 0;
    index -= 1
  ) {
    const swapIndex =
      randomIndex(index + 1)

    const current = chars[index]
    chars[index] = chars[swapIndex]
    chars[swapIndex] = current
  }

  return chars.join('')
}

const formatDateTime = (value) => {
  if (!value) return '-'

  const date = new Date(value)

  if (
    Number.isNaN(date.getTime())
  ) {
    return '-'
  }

  return new Intl.DateTimeFormat(
    getLocale(),
    {
      dateStyle: 'short',
      timeStyle: 'short'
    }
  ).format(date)
}

function UserManagement({
  currentUserId = ''
}) {
  const [users, setUsers] =
    useState([])
  const [loading, setLoading] =
    useState(true)
  const [error, setError] =
    useState('')

  const [
    createForm,
    setCreateForm
  ] = useState({
    fullName: '',
    email: '',
    password: '',
    role: 'staff'
  })

  const [
    showCreatePassword,
    setShowCreatePassword
  ] = useState(false)

  // Kullanıcı oluşturma formu açılır pencerede gösterilir
  const [
    isCreateModalOpen,
    setIsCreateModalOpen
  ] = useState(false)

  const [
    createLoading,
    setCreateLoading
  ] = useState(false)

  const [
    createError,
    setCreateError
  ] = useState('')

  const [
    createdCredential,
    setCreatedCredential
  ] = useState(null)

  const [
    actionMessage,
    setActionMessage
  ] = useState('')

  const [
    actionError,
    setActionError
  ] = useState('')

  const [
    roleLoadingUserId,
    setRoleLoadingUserId
  ] = useState('')

  const [
    deleteLoadingUserId,
    setDeleteLoadingUserId
  ] = useState('')

  const [
    resetUser,
    setResetUser
  ] = useState(null)

  const [
    resetPassword,
    setResetPassword
  ] = useState('')

  const [
    resetPasswordAgain,
    setResetPasswordAgain
  ] = useState('')

  const [
    showResetPassword,
    setShowResetPassword
  ] = useState(false)

  const [
    resetLoading,
    setResetLoading
  ] = useState(false)

  const loadUsers =
    useCallback(async () => {
      setLoading(true)
      setError('')

      try {
        const result =
          await getManagedUsers()

        setUsers(result)
      } catch (loadError) {
        console.error(
          'Kullanıcı listesi alınamadı:',
          loadError
        )

        setError(
          loadError?.message ||
            t('Kullanıcı listesi alınamadı.')
        )
      } finally {
        setLoading(false)
      }
    }, [])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  const adminCount =
    useMemo(
      () =>
        users.filter(
          (user) =>
            user.role === 'admin'
        ).length,
      [users]
    )

  const staffCount =
    users.length - adminCount

  // 08 çalıştırıldıysa her satırda isOwner true/false gelir
  const hasOwnerModel = users.some(
    (user) => user.isOwner !== null && user.isOwner !== undefined
  )

  const currentUserIsOwner = users.some(
    (user) =>
      user.isOwner === true &&
      String(user.id) === String(currentUserId)
  )

  const handleCreateFieldChange =
    (event) => {
      const {
        name,
        value
      } = event.target

      setCreateForm(
        (current) => ({
          ...current,
          [name]: value
        })
      )

      setCreateError('')
      setCreatedCredential(null)
    }

  const generateCreatePassword =
    () => {
      setCreateForm(
        (current) => ({
          ...current,
          password:
            generateStrongPassword()
        })
      )

      setShowCreatePassword(true)
      setCreateError('')
      setCreatedCredential(null)
    }

  const copyText =
    async (text) => {
      try {
        await navigator.clipboard
          .writeText(text)

        setActionError('')
        setActionMessage(
          t('Panoya kopyalandı.')
        )
      } catch {
        setActionMessage('')
        setActionError(
          t('Panoya kopyalanamadı.')
        )
      }
    }

  const handleCreateUser =
    async (event) => {
      event.preventDefault()

      if (createLoading) return

      setCreateLoading(true)
      setCreateError('')
      setCreatedCredential(null)
      setActionError('')
      setActionMessage('')

      const credential = {
        fullName:
          createForm.fullName.trim(),
        email:
          createForm.email
            .trim()
            .toLowerCase(),
        password:
          createForm.password,
        role:
          createForm.role
      }

      try {
        await createPanelUser(
          credential
        )

        setCreatedCredential(
          credential
        )

        setCreateForm({
          fullName: '',
          email: '',
          password: '',
          role: 'staff'
        })

        setShowCreatePassword(false)
        setIsCreateModalOpen(false)
        await loadUsers()
      } catch (requestError) {
        console.error(
          'Kullanıcı oluşturulamadı:',
          requestError
        )

        setCreateError(
          requestError?.message ||
            t('Kullanıcı oluşturulamadı.')
        )
      } finally {
        setCreateLoading(false)
      }
    }

  const handleChangeRole =
    async (user) => {
      if (roleLoadingUserId) {
        return
      }

      const nextRole =
        user.role === 'admin'
          ? 'staff'
          : 'admin'

      const label =
        nextRole === 'admin'
          ? 'admin'
          : 'personel'

      if (
        !await confirmDialog(
          t('{0} kullanıcısını {1} yapmak istediğinize emin misiniz?', user.fullName || user.email, label)
        )
      ) {
        return
      }

      setRoleLoadingUserId(user.id)
      setActionError('')
      setActionMessage('')

      try {
        const result =
          await setPanelUserRole(
            user.id,
            nextRole
          )

        setActionMessage(
          result?.message ||
            t('Kullanıcı rolü güncellendi.')
        )

        await loadUsers()
      } catch (roleError) {
        console.error(
          'Kullanıcı rolü değiştirilemedi:',
          roleError
        )

        setActionError(
          roleError?.message ||
            t('Kullanıcı rolü değiştirilemedi.')
        )
      } finally {
        setRoleLoadingUserId('')
      }
    }

  const handleTransferOwnership =
    async (user) => {
      if (roleLoadingUserId) {
        return
      }

      if (
        !await confirmDialog(
          t('Kurucu yetkisi {0} kullanıcısına devredilecek. Bundan sonra admin atama ve adminliği kaldırma onda olacak; siz admin olarak kalacaksınız. Devam edilsin mi?', user.fullName || user.email)
        )
      ) {
        return
      }

      setRoleLoadingUserId(user.id)
      setActionError('')
      setActionMessage('')

      try {
        const result =
          await transferPanelOwnership(user.id)

        setActionMessage(result.message)
        await loadUsers()
      } catch (transferError) {
        setActionError(
          transferError?.message ||
            t('Kurucu yetkisi devredilemedi.')
        )
      } finally {
        setRoleLoadingUserId('')
      }
    }

  const handleDeleteUser =
    async (user) => {
      if (deleteLoadingUserId) {
        return
      }

      if (user.role === 'admin') {
        setActionMessage('')
        setActionError(
          t('Admin kullanıcı doğrudan silinemez. Önce Personel Yap işlemini kullanınız.')
        )
        return
      }

      const userLabel =
        user.fullName ||
        user.email ||
        t('Bu kullanıcı')

      const confirmed =
        await confirmDialog(
          t('{0} hesabı kalıcı olarak silinecek ve artık sisteme giriş yapamayacak. Devam edilsin mi?', userLabel)
        )

      if (!confirmed) {
        return
      }

      setDeleteLoadingUserId(user.id)
      setActionError('')
      setActionMessage('')

      try {
        const result =
          await deletePanelUser(
            user.id
          )

        setActionMessage(
          result?.message ||
            t('Kullanıcı sistemden silindi.')
        )

        await loadUsers()
      } catch (deleteError) {
        console.error(
          'Kullanıcı silinemedi:',
          deleteError
        )

        setActionError(
          deleteError?.message ||
            t('Kullanıcı silinemedi.')
        )
      } finally {
        setDeleteLoadingUserId('')
      }
    }

  const openResetPassword =
    (user) => {
      setResetUser(user)
      setResetPassword('')
      setResetPasswordAgain('')
      setShowResetPassword(false)
      setActionError('')
      setActionMessage('')
    }

  const closeResetPassword =
    () => {
      if (resetLoading) return

      setResetUser(null)
      setResetPassword('')
      setResetPasswordAgain('')
      setShowResetPassword(false)
    }

  const generateResetPassword =
    () => {
      const password =
        generateStrongPassword()

      setResetPassword(password)
      setResetPasswordAgain(password)
      setShowResetPassword(true)
      setActionError('')
      setActionMessage('')
    }

  const handleResetPassword =
    async (event) => {
      event.preventDefault()

      if (
        !resetUser ||
        resetLoading
      ) {
        return
      }

      if (
        resetPassword !==
        resetPasswordAgain
      ) {
        setActionError(
          t('Yeni şifreler birbiriyle aynı olmalıdır.')
        )
        return
      }

      if (
        !await confirmDialog(
          t('{0} kullanıcısının mevcut şifresi geçersiz olacak ve yeni şifre kaydedilecek. Devam edilsin mi?', resetUser.fullName || resetUser.email)
        )
      ) {
        return
      }

      setResetLoading(true)
      setActionError('')
      setActionMessage('')

      const passwordToShare =
        resetPassword

      try {
        const result =
          await resetPanelUserPassword(
            resetUser.id,
            passwordToShare
          )

        setActionMessage(
          result?.message ||
            t('Kullanıcının şifresi yenilendi.')
        )

        setCreatedCredential({
          fullName:
            resetUser.fullName,
          email:
            resetUser.email,
          password:
            passwordToShare,
          role:
            resetUser.role,
          isPasswordReset: true
        })

        setResetUser(null)
        setResetPassword('')
        setResetPasswordAgain('')
        setShowResetPassword(false)
      } catch (resetError) {
        console.error(
          'Şifre yenilenemedi:',
          resetError
        )

        setActionError(
          resetError?.message ||
            t('Şifre yenilenemedi.')
        )
      } finally {
        setResetLoading(false)
      }
    }

  return (
    <div className="user-management-page">
      <div className="user-management-header">
        <div>
          <h1>{t('Kullanıcı Yönetimi')}</h1>
          <p>
            {t('Panel kullanıcılarını oluşturun, rollerini yönetin ve gerektiğinde yeni şifre belirleyin.')}
          </p>
        </div>
      </div>

      <div className="user-management-summary">
        <div className="user-summary-card">
          <span>{t('Toplam Kullanıcı')}</span>
          <strong>{users.length}</strong>
        </div>

        <div className="user-summary-card">
          <span>{t('Admin')}</span>
          <strong>{adminCount}</strong>
        </div>

        <div className="user-summary-card">
          <span>{t('Personel')}</span>
          <strong>{staffCount}</strong>
        </div>
      </div>

      {actionMessage && (
        <div className="user-message user-message-success user-global-message">
          {actionMessage}
        </div>
      )}

      {actionError && (
        <div className="user-message user-message-error user-global-message">
          {actionError}
        </div>
      )}

      <section className="user-management-card">
        <div className="user-card-heading user-list-heading">
          <div>
            <h2>{t('Panel Kullanıcıları')}</h2>
            <p>
              {t('Adminler kullanıcı yönetimini yapabilir; personel diğer iş modüllerini kullanır.')}
            </p>
          </div>

          <div className="user-list-actions">
            <button
              type="button"
              className="user-secondary-button"
              onClick={loadUsers}
              disabled={loading}
            >
              {t('Yenile')}
            </button>

            <button
              type="button"
              className="user-primary-button"
              onClick={() => {
                setCreateError('')
                setIsCreateModalOpen(true)
              }}
            >
              {t('+ Kullanıcı Ekle')}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="user-list-state">
            {t('Kullanıcılar yükleniyor...')}
          </div>
        ) : error ? (
          <div className="user-list-state user-list-error">
            <p>{error}</p>
            <button
              type="button"
              className="user-secondary-button"
              onClick={loadUsers}
            >
              {t('Tekrar Dene')}
            </button>
          </div>
        ) : users.length === 0 ? (
          <div className="user-list-state">
            {t('Henüz kullanıcı bulunmuyor.')}
          </div>
        ) : (
          <div className="user-table-wrap">
            <table className="user-management-table">
              <thead>
                <tr>
                  <th>{t('Ad Soyad')}</th>
                  <th>{t('E-posta')}</th>
                  <th>{t('Rol')}</th>
                  <th>{t('Kayıt Tarihi')}</th>
                  <th>{t('İşlemler')}</th>
                </tr>
              </thead>

              <tbody>
                {users.map((user) => {
                  // Admin kendi rolünü değiştiremez (veritabanı da reddeder)
                  const isSelf =
                    Boolean(currentUserId) &&
                    String(user.id) === String(currentUserId)

                  /*
                   * Kurucu admin (08): admin atama / kaldırma, admin
                   * şifresi ve kurucu devri yalnız kurucuda. 08
                   * çalıştırılmadıysa (hasOwnerModel false) eski davranış.
                   */
                  const canManageAdmins =
                    !hasOwnerModel || currentUserIsOwner

                  const canChangeRole =
                    !isSelf &&
                    !user.isOwner &&
                    canManageAdmins

                  const canResetPassword =
                    isSelf ||
                    user.role !== 'admin' ||
                    canManageAdmins

                  const canTransferOwnership =
                    hasOwnerModel &&
                    currentUserIsOwner &&
                    !isSelf &&
                    user.role === 'admin'

                  return (
                  <tr key={user.id}>
                    <td>
                      {user.fullName || '-'}
                      {isSelf && (
                        <span className="user-self-badge">
                          {t('Siz')}
                        </span>
                      )}
                    </td>
                    <td>
                      {user.email || '-'}
                    </td>
                    <td>
                      <span
                        className={`user-role-badge ${
                          user.role === 'admin'
                            ? 'admin'
                            : 'staff'
                        }`}
                      >
                        {user.isOwner
                          ? t('Kurucu Admin')
                          : user.role === 'admin'
                            ? t('Admin')
                            : t('Personel')}
                      </span>
                    </td>
                    <td>
                      {formatDateTime(user.createdAt)}
                    </td>
                    <td>
                      <div className="user-row-actions">
                        {canResetPassword ? (
                        <button
                          type="button"
                          className="user-secondary-button"
                          onClick={() =>
                            openResetPassword(user)
                          }
                        >
                          {t('Yeni Şifre')}
                        </button>
                        ) : (
                          <span className="user-action-slot" />
                        )}

                        {!canChangeRole ? (
                          <span className="user-action-slot" />
                        ) : (
                        <button
                          type="button"
                          className="user-secondary-button"
                          disabled={
                            roleLoadingUserId === user.id
                          }
                          onClick={() =>
                            handleChangeRole(user)
                          }
                        >
                          {roleLoadingUserId === user.id
                            ? t('Kaydediliyor...')
                            : user.role === 'admin'
                              ? t('Personel Yap')
                              : t('Admin Yap')}
                        </button>
                        )}

                        {canTransferOwnership ? (
                          <button
                            type="button"
                            className="user-secondary-button"
                            disabled={
                              roleLoadingUserId === user.id
                            }
                            onClick={() =>
                              handleTransferOwnership(user)
                            }
                          >
                            {t('Kurucu Yap')}
                          </button>
                        ) : user.role !== 'admin' ? (
                          <button
                            type="button"
                            className="user-danger-button"
                            disabled={
                              deleteLoadingUserId === user.id
                            }
                            onClick={() =>
                              handleDeleteUser(user)
                            }
                          >
                            {deleteLoadingUserId === user.id
                              ? t('Siliniyor...')
                              : t('Kullanıcıyı Sil')}
                          </button>
                        ) : (
                          <span className="user-action-slot" />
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

      {isCreateModalOpen && (
        <FormModal
          eyebrow={t('Kullanıcı Yönetimi')}
          title={t('Kullanıcı Oluştur')}
          description={t('Şifreyi siz belirleyebilir veya güvenli rastgele şifre oluşturabilirsiniz. Şifre daha sonra görüntülenemez; unutulursa admin yeni şifre belirler.')}
          onClose={() => setIsCreateModalOpen(false)}
          closeDisabled={createLoading}
        >
        <form
          className="user-create-form"
          onSubmit={handleCreateUser}
        >
          <label>
            <span>{t('Ad Soyad *')}</span>
            <input
              type="text"
              name="fullName"
              value={createForm.fullName}
              onChange={handleCreateFieldChange}
              maxLength={120}
              required
              autoComplete="off"
              placeholder={t('Örn. Ad Soyad')}
            />
          </label>

          <label>
            <span>{t('E-posta *')}</span>
            <input
              type="email"
              name="email"
              value={createForm.email}
              onChange={handleCreateFieldChange}
              required
              autoComplete="off"
              placeholder={t('ornek@firma.com')}
            />
          </label>

          <label>
            <span>{t('Rol *')}</span>
            <select
              name="role"
              value={createForm.role}
              onChange={handleCreateFieldChange}
            >
              <option value="staff">
                {t('Personel')}
              </option>
              {(!hasOwnerModel || currentUserIsOwner) && (
              <option value="admin">
                {t('Admin')}
              </option>
              )}
            </select>
          </label>

          <label className="user-password-field">
            <span>{t('İlk Şifre *')}</span>

            <div className="user-password-input-row">
              <input
                type={
                  showCreatePassword
                    ? 'text'
                    : 'password'
                }
                name="password"
                value={createForm.password}
                onChange={handleCreateFieldChange}
                required
                minLength={10}
                autoComplete="new-password"
                placeholder={t('En az 10 karakter')}
              />

              <button
                type="button"
                className="user-secondary-button"
                onClick={() =>
                  setShowCreatePassword(
                    (current) =>
                      !current
                  )
                }
              >
                {showCreatePassword
                  ? t('Gizle')
                  : t('Göster')}
              </button>
            </div>
          </label>

          <div className="user-create-actions">
            <button
              type="button"
              className="user-secondary-button"
              onClick={generateCreatePassword}
            >
              {t('Rastgele Şifre Oluştur')}
            </button>

            <button
              type="submit"
              className="user-primary-button"
              disabled={createLoading}
            >
              {createLoading
                ? t('Oluşturuluyor...')
                : t('Kullanıcı Oluştur')}
            </button>
          </div>
        </form>

        {createError && (
          <div className="user-message user-message-error">
            {createError}
          </div>
        )}
        </FormModal>
      )}

        {createdCredential && (
          <FormModal
            eyebrow={t('Giriş Bilgileri')}
            title={
              createdCredential.isPasswordReset
                ? t('Yeni giriş bilgileri hazır')
                : t('Kullanıcı oluşturuldu')
            }
            description={t('Bu şifreyi kullanıcıya güvenli şekilde iletin. Sistem eski şifreyi daha sonra göstermez.')}
            onClose={() => setCreatedCredential(null)}
          >
          <div className="user-credential-box form-modal-content">

            <div className="user-credential-grid">
              <span>{t('E-posta')}</span>
              <code>
                {createdCredential.email}
              </code>

              <span>{t('Şifre')}</span>
              <code>
                {createdCredential.password}
              </code>
            </div>

            <div className="user-credential-actions">
              <button
                type="button"
                className="user-secondary-button"
                onClick={() =>
                  copyText(createdCredential.email)
                }
              >
                {t('E-postayı Kopyala')}
              </button>

              <button
                type="button"
                className="user-secondary-button"
                onClick={() =>
                  copyText(createdCredential.password)
                }
              >
                {t('Şifreyi Kopyala')}
              </button>

              <button
                type="button"
                className="user-secondary-button"
                onClick={() =>
                  setCreatedCredential(null)
                }
              >
                {t('Kapat')}
              </button>
            </div>
          </div>
          </FormModal>
        )}

      {resetUser && (
        <div
          className="user-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (
              event.target ===
              event.currentTarget
            ) {
              closeResetPassword()
            }
          }}
        >
          <div
            className="user-password-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-password-modal-title"
          >
            <div className="user-password-modal-heading">
              <div>
                <h2 id="user-password-modal-title">
                  {t('Yeni Şifre Belirle')}
                </h2>
                <p>
                  {resetUser.fullName ||
                    resetUser.email}
                </p>
              </div>

              <button
                type="button"
                className="user-modal-close"
                onClick={closeResetPassword}
                disabled={resetLoading}
                aria-label={t('Kapat')}
              >
                ×
              </button>
            </div>

            <form
              className="user-reset-form"
              onSubmit={handleResetPassword}
            >
              <label>
                <span>{t('Yeni Şifre *')}</span>
                <input
                  type={
                    showResetPassword
                      ? 'text'
                      : 'password'
                  }
                  value={resetPassword}
                  onChange={(event) =>
                    setResetPassword(
                      event.target.value
                    )
                  }
                  required
                  minLength={10}
                  autoComplete="new-password"
                />
              </label>

              <label>
                <span>
                  {t('Yeni Şifre Tekrar *')}
                </span>
                <input
                  type={
                    showResetPassword
                      ? 'text'
                      : 'password'
                  }
                  value={resetPasswordAgain}
                  onChange={(event) =>
                    setResetPasswordAgain(
                      event.target.value
                    )
                  }
                  required
                  minLength={10}
                  autoComplete="new-password"
                />
              </label>

              <div className="user-reset-options">
                <button
                  type="button"
                  className="user-secondary-button"
                  onClick={generateResetPassword}
                >
                  {t('Rastgele Şifre Oluştur')}
                </button>

                <button
                  type="button"
                  className="user-secondary-button"
                  onClick={() =>
                    setShowResetPassword(
                      (current) =>
                        !current
                    )
                  }
                >
                  {showResetPassword
                    ? t('Şifreyi Gizle')
                    : t('Şifreyi Göster')}
                </button>
              </div>

              <div className="user-modal-actions">
                <button
                  type="button"
                  className="user-secondary-button"
                  onClick={closeResetPassword}
                  disabled={resetLoading}
                >
                  {t('Vazgeç')}
                </button>

                <button
                  type="submit"
                  className="user-primary-button"
                  disabled={resetLoading}
                >
                  {resetLoading
                    ? t('Kaydediliyor...')
                    : t('Yeni Şifreyi Kaydet')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}

export default UserManagement
