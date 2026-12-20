import { useCallback, useEffect, useMemo, useState } from 'react'

import FormModal from '../components/FormModal'
import RequiredStar from '../components/RequiredStar'
import StaffPaymentModal from '../components/StaffPaymentModal'
import {
  STAFF_ROLE_SUGGESTIONS,
  createStaffMember,
  formatPeriodLabel,
  getSalaryPeriod,
  getSalaryTotalsForPeriod,
  getStaffMembers,
  setStaffMemberActive,
  updateStaffMember
} from '../services/staffService'
import { formatDate, formatPrice, getTodayKey } from '../utils/dateHelpers'
import {
  PHONE_INPUT_MAX_LENGTH,
  formatPhoneNumber
} from '../utils/textHelpers'
import { confirmDialog, notify } from '../lib/feedback'
import { t, tc } from '../i18n'
import '../styles/staff.css'

const EMPTY_MEMBER_FORM = {
  fullName: '',
  roleTitle: '',
  phone: '',
  email: '',
  startDate: '',
  monthlySalary: '',
  salaryDay: '',
  note: ''
}

const memberToForm = (member) => ({
  fullName: member.fullName,
  roleTitle: member.roleTitle,
  phone: formatPhoneNumber(member.phone),
  email: member.email,
  startDate: member.startDate,
  monthlySalary:
    member.monthlySalary === null ? '' : String(member.monthlySalary),
  salaryDay: member.salaryDay === null ? '' : String(member.salaryDay),
  note: member.note
})

/*
 * Bu ayki maaş durumu: maaş tanımlı değilse gösterilmez.
 */
const getSalaryStatus = (member, paid) => {
  if (!member.monthlySalary) {
    return { key: 'none', label: '—' }
  }

  if (paid >= member.monthlySalary) {
    return { key: 'paid', label: t('Ödendi') }
  }

  if (paid > 0) {
    return {
      key: 'partial',
      label: t('Kısmi · kalan ₺{0}', formatPrice(member.monthlySalary - paid))
    }
  }

  return { key: 'unpaid', label: t('Ödenmedi') }
}

/*
 * Personeller (yalnız admin). Öğretmenler dışındaki kurum çalışanları
 * bir kez tanımlanır; maaş ödemeleri buradan veya Finans'tan, personel
 * seçilerek girilir.
 */
function StaffMembers() {
  const today = getTodayKey()
  const period = useMemo(() => getSalaryPeriod(today), [today])

  const [members, setMembers] = useState([])
  const [salaryTotals, setSalaryTotals] = useState({})
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [statusFilter, setStatusFilter] = useState('active')
  const [searchText, setSearchText] = useState('')

  // null: kapalı, 'new': yeni personel, nesne: düzenlenen personel
  const [editing, setEditing] = useState(null)
  const [memberForm, setMemberForm] = useState(EMPTY_MEMBER_FORM)
  const [formDirty, setFormDirty] = useState(false)
  const [isSavingMember, setIsSavingMember] = useState(false)

  const [paymentTarget, setPaymentTarget] = useState(null)
  const [togglingId, setTogglingId] = useState(null)

  const loadData = useCallback(async () => {
    setLoadError('')

    try {
      const [memberList, totals] = await Promise.all([
        getStaffMembers(),
        getSalaryTotalsForPeriod(period)
      ])

      setMembers(memberList)
      setSalaryTotals(totals)
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : t('Personel listesi alınamadı.')
      )
    } finally {
      setLoading(false)
    }
  }, [period])

  useEffect(() => {
    loadData()
  }, [loadData])

  const activeCount = members.filter((member) => member.isActive).length

  const visibleMembers = useMemo(() => {
    const search = searchText.trim().toLocaleLowerCase('tr-TR')

    return members.filter((member) => {
      if (statusFilter === 'active' && !member.isActive) return false
      if (statusFilter === 'inactive' && member.isActive) return false

      if (!search) return true

      return [member.fullName, member.roleTitle, member.phone]
        .join(' ')
        .toLocaleLowerCase('tr-TR')
        .includes(search)
    })
  }, [members, statusFilter, searchText])

  const unpaidCount = members.filter((member) => {
    if (!member.isActive || !member.monthlySalary) return false
    return (salaryTotals[String(member.id)] || 0) < member.monthlySalary
  }).length

  const monthlyPayroll = members
    .filter((member) => member.isActive)
    .reduce((total, member) => total + (member.monthlySalary || 0), 0)

  const roleSuggestions = useMemo(() => {
    const roles = new Set(STAFF_ROLE_SUGGESTIONS)
    members.forEach((member) => roles.add(member.roleTitle))
    return [...roles].sort((a, b) => a.localeCompare(b, 'tr'))
  }, [members])

  const openNewForm = () => {
    setMemberForm(EMPTY_MEMBER_FORM)
    setFormDirty(false)
    setEditing('new')
  }

  const openEditForm = (member) => {
    setMemberForm(memberToForm(member))
    setFormDirty(false)
    setEditing(member)
  }

  const closeMemberForm = async () => {
    if (isSavingMember) return

    if (formDirty) {
      const confirmed = await confirmDialog(
        t('Girdiğiniz bilgiler kaydedilmedi. Pencere kapatılsın mı?')
      )

      if (!confirmed) return
    }

    setEditing(null)
  }

  const changeMemberField = (field, value) => {
    setFormDirty(true)
    setMemberForm((current) => ({ ...current, [field]: value }))
  }

  const saveMember = async (event) => {
    event.preventDefault()

    if (isSavingMember) return

    setIsSavingMember(true)

    try {
      if (editing === 'new') {
        const created = await createStaffMember(memberForm)
        setMembers((current) => [...current, created])
        notify.success(t('Personel kaydedildi.'))
      } else {
        const updated = await updateStaffMember(editing.id, memberForm)
        setMembers((current) =>
          current.map((member) =>
            member.id === updated.id ? updated : member
          )
        )
        notify.success(t('Personel bilgileri güncellendi.'))
      }

      setEditing(null)
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : t('Personel kaydedilemedi.')
      )
    } finally {
      setIsSavingMember(false)
    }
  }

  const toggleActive = async (member) => {
    if (togglingId) return

    if (member.isActive) {
      const confirmed = await confirmDialog(
        t('{0} pasife alınacak. Geçmiş ödemeleri raporlarda korunur; yeni ödeme girilemez. Devam edilsin mi?', member.fullName)
      )

      if (!confirmed) return
    }

    setTogglingId(member.id)

    try {
      const updated = await setStaffMemberActive(member.id, !member.isActive)

      setMembers((current) =>
        current.map((item) => (item.id === updated.id ? updated : item))
      )

      notify.success(
        updated.isActive
          ? t('Personel yeniden aktif edildi.')
          : t('Personel pasife alındı.')
      )
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : t('Personel durumu güncellenemedi.')
      )
    } finally {
      setTogglingId(null)
    }
  }

  return (
    <div className="dashboard-shell">
      <section className="page-card">
        <div>
          <span className="page-badge">{t('Personel Yönetimi')}</span>
          <h1>{t('Personeller')}</h1>
          <p>
            {t('Öğretmenler dışındaki kurum çalışanlarını görevleri ve maaş bilgileriyle tanımlayın; aylık maaş ödemelerini tek tıkla kaydedin.')}
          </p>
        </div>
      </section>

      <section className="staff-summary">
        <div>
          <span>{t('Aktif Personel')}</span>
          <strong>{loading ? '—' : activeCount}</strong>
        </div>
        <div>
          <span>{t('Aylık Maaş Toplamı')}</span>
          <strong>{loading ? '—' : `₺${formatPrice(monthlyPayroll)}`}</strong>
        </div>
        <div>
          <span>{t('{0} maaşı bekleyen', formatPeriodLabel(period.label))}</span>
          <strong className={unpaidCount > 0 ? 'attention' : ''}>
            {loading ? '—' : unpaidCount}
          </strong>
        </div>
      </section>

      <section className="lesson-table-card staff-list-card">
        <div className="table-head">
          <div>
            <h2>{t('Personel Listesi')}</h2>
            <p>{t('Maaş durumu {0} dönemine göre gösterilir.', formatPeriodLabel(period.label))}</p>
          </div>

          <div className="staff-list-actions">
            <button
              type="button"
              className="cancel-button"
              onClick={() => setPaymentTarget({ memberId: '', paymentType: '' })}
            >
              {t('+ Diğer Ödeme')}
            </button>

            <button
              type="button"
              className="save-button"
              onClick={openNewForm}
            >
              {t('+ Personel Ekle')}
            </button>
          </div>
        </div>

        <div className="staff-filters">
          <div className="form-group">
            <label htmlFor="staff-search">{t('Personel Ara')}</label>
            <input
              id="staff-search"
              type="text"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={t('Ad, görev veya telefon')}
              autoComplete="off"
            />
          </div>

          <div className="form-group">
            <label htmlFor="staff-status">{t('Durum')}</label>
            <select
              id="staff-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="active">{t('Aktif')}</option>
              <option value="inactive">{t('Pasif')}</option>
              <option value="all">{t('Tümü')}</option>
            </select>
          </div>
        </div>

        <div className="staff-table-wrapper">
          <table className="lesson-table staff-table">
            <thead>
              <tr>
                <th>{t('Ad Soyad')}</th>
                <th>{t('Görev')}</th>
                <th>{t('Telefon')}</th>
                <th>{t('İşe Başlama')}</th>
                <th>{t('Aylık Maaş')}</th>
                <th>{t('Maaş Günü')}</th>
                <th>{t('{0} Maaşı', formatPeriodLabel(period.label))}</th>
                <th>{t('İşlem')}</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" className="empty-table">
                    {t('Personeller yükleniyor...')}
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan="8" className="empty-table">
                    {loadError}
                  </td>
                </tr>
              ) : visibleMembers.length === 0 ? (
                <tr>
                  <td colSpan="8" className="empty-table">
                    {members.length === 0
                      ? t('Henüz personel eklenmemiş. "+ Personel Ekle" ile başlayın.')
                      : t('Bu filtreye uyan personel yok.')}
                  </td>
                </tr>
              ) : (
                visibleMembers.map((member) => {
                  const paid = salaryTotals[String(member.id)] || 0
                  const status = getSalaryStatus(member, paid)
                  const canPaySalary =
                    member.isActive &&
                    member.monthlySalary > 0 &&
                    paid < member.monthlySalary

                  return (
                    <tr
                      key={member.id}
                      className={member.isActive ? '' : 'staff-row-inactive'}
                    >
                      <td>
                        <strong className="staff-name">{member.fullName}</strong>
                        {!member.isActive && (
                          <span className="staff-inactive-badge">{t('Pasif')}</span>
                        )}
                      </td>
                      <td>{member.roleTitle}</td>
                      <td>{member.phone ? formatPhoneNumber(member.phone) : '—'}</td>
                      <td>{member.startDate ? formatDate(member.startDate) : '—'}</td>
                      <td>
                        {member.monthlySalary
                          ? `₺${formatPrice(member.monthlySalary)}`
                          : '—'}
                      </td>
                      <td>{member.salaryDay || '—'}</td>
                      <td>
                        {member.isActive ? (
                          <span className={`staff-salary-status ${status.key}`}>
                            {status.label}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <div className="staff-row-actions">
                          {canPaySalary && (
                            <button
                              type="button"
                              className="save-button"
                              onClick={() =>
                                setPaymentTarget({
                                  memberId: member.id,
                                  paymentType: 'Maaş'
                                })
                              }
                            >
                              {t('Maaş Öde')}
                            </button>
                          )}

                          <button
                            type="button"
                            className="detail-button"
                            onClick={() => openEditForm(member)}
                          >
                            {t('Düzenle')}
                          </button>

                          <button
                            type="button"
                            className="cancel-button"
                            disabled={togglingId === member.id}
                            onClick={() => toggleActive(member)}
                          >
                            {member.isActive ? t('Pasife Al') : t('Aktif Et')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <FormModal
          eyebrow={t('Personel Yönetimi')}
          title={editing === 'new' ? t('Yeni Personel') : t('Personeli Düzenle')}
          description={t('Ödemelerde ad ve görev buradan alınır; maaş ve maaş günü "Maaş Öde" tutarını belirler.')}
          onClose={closeMemberForm}
          closeDisabled={isSavingMember}
        >
          <form className="staff-member-form" onSubmit={saveMember}>
            <div className="form-grid">
              <div className="form-group">
                <label>
                  {t('Ad Soyad')}{' '}<RequiredStar />
                </label>
                <input
                  value={memberForm.fullName}
                  onChange={(event) => changeMemberField('fullName', event.target.value)}
                  maxLength={120}
                  autoComplete="off"
                  placeholder={t('Örn: Meltem Yılmaz')}
                />
              </div>

              <div className="form-group">
                <label>
                  {t('Görev')}{' '}<RequiredStar />
                </label>
                <input
                  value={memberForm.roleTitle}
                  onChange={(event) => changeMemberField('roleTitle', event.target.value)}
                  list="staff-role-suggestions"
                  maxLength={80}
                  autoComplete="off"
                  placeholder={t('Örn: Sekreter')}
                />
                <datalist id="staff-role-suggestions">
                  {roleSuggestions.map((role) => (
                    <option key={role} value={role} />
                  ))}
                </datalist>
              </div>

              <div className="form-group">
                <label>{t('Telefon')}</label>
                <input
                  value={memberForm.phone}
                  onChange={(event) =>
                    changeMemberField('phone', formatPhoneNumber(event.target.value))
                  }
                  maxLength={PHONE_INPUT_MAX_LENGTH}
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="05xx xxx xx xx"
                />
              </div>

              <div className="form-group">
                <label>{t('E-posta')}</label>
                <input
                  type="email"
                  value={memberForm.email}
                  onChange={(event) => changeMemberField('email', event.target.value)}
                  autoComplete="off"
                  placeholder={t('İsteğe bağlı')}
                />
              </div>

              <div className="form-group">
                <label>{t('İşe Başlama Tarihi')}</label>
                <input
                  type="date"
                  value={memberForm.startDate}
                  onChange={(event) => changeMemberField('startDate', event.target.value)}
                />
              </div>

              <div className="form-group">
                <label>{t('Aylık Maaş (₺)')}</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={memberForm.monthlySalary}
                  onChange={(event) => changeMemberField('monthlySalary', event.target.value)}
                  placeholder={t('Örn: 25000')}
                />
              </div>

              <div className="form-group">
                <label>{t('Maaş Günü')}</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  step="1"
                  value={memberForm.salaryDay}
                  onChange={(event) => changeMemberField('salaryDay', event.target.value)}
                  placeholder={t('Ayın kaçı, örn: 5')}
                />
              </div>

              <div className="form-group full-width">
                <label>{t('Not')}</label>
                <textarea
                  rows={2}
                  value={memberForm.note}
                  onChange={(event) => changeMemberField('note', event.target.value)}
                  placeholder={t('İsteğe bağlı')}
                />
              </div>
            </div>

            <div className="form-actions staff-form-actions">
              <button
                type="button"
                className="cancel-button"
                onClick={closeMemberForm}
                disabled={isSavingMember}
              >
                {tc('düğme', 'İptal')}
              </button>

              <button
                type="submit"
                className="save-button"
                disabled={isSavingMember}
              >
                {isSavingMember
                  ? t('Kaydediliyor...')
                  : editing === 'new'
                    ? t('Kaydet')
                    : t('Güncelle')}
              </button>
            </div>
          </form>
        </FormModal>
      )}

      {paymentTarget && (
        <StaffPaymentModal
          initialMemberId={paymentTarget.memberId}
          initialPaymentType={paymentTarget.paymentType}
          onClose={() => setPaymentTarget(null)}
          onSaved={loadData}
        />
      )}
    </div>
  )
}

export default StaffMembers
