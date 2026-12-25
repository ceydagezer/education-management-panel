
import { useEffect, useState } from 'react'
import PreferenceControls from './PreferenceControls'

import {
  Home,
  Users,
  GraduationCap,
  Briefcase,
  Layers,
  CalendarDays,
  ClipboardCheck,
  Package,
  CreditCard,
  Wallet,
  BarChart3,
  UserCog,
  Settings as SettingsIcon,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react'
import { t } from '../i18n'
import { getSettings } from '../services/settingsService'

const menuItems = [
  {
    id: 'dashboard',
    label: t('Ana Sayfa'),
    icon: Home
  },
  {
    id: 'students',
    label: t('Öğrenciler'),
    icon: Users
  },
  {
    id: 'teachers',
    label: t('Öğretmenler'),
    icon: GraduationCap
  },
  {
    // Maaş bilgisi içerir: yalnız admin
    id: 'staff',
    label: t('Personeller'),
    icon: Briefcase,
    adminOnly: true
  },
  {
    id: 'lesson-groups',
    label: t('Ders Grupları'),
    icon: Layers
  },
  {
    id: 'schedule',
    label: t('Ders Programı'),
    icon: CalendarDays
  },
  {
    id: 'lesson-status',
    label: t('Ders Durum Takibi'),
    icon: ClipboardCheck
  },
  {
    id: 'packages',
    label: t('Paketler'),
    icon: Package
  },
  {
    id: 'payments',
    label: t('Öğrenci Tahsilatları'),
    icon: CreditCard
  },
  {
    id: 'finance',
    label: t('Finans'),
    icon: Wallet,
    adminOnly: true
  },
  {
    id: 'reports',
    label: t('Raporlar'),
    icon: BarChart3,
    adminOnly: true
  }
]

const adminMenuItem = {
  id: 'user-management',
  label: t('Kullanıcı Yönetimi'),
  icon: UserCog
}

const settingsMenuItem = {
  id: 'settings',
  label: t('Ayarlar'),
  icon: SettingsIcon
}

const COLLAPSE_STORAGE_KEY =
  'arti-akademi-sidebar-collapsed'

const readCollapsedPreference = () => {
  try {
    return (
      localStorage.getItem(
        COLLAPSE_STORAGE_KEY
      ) === 'true'
    )
  } catch {
    return false
  }
}

/*
 * Bilgisayarda menü yazılarıyla birlikte açık durur; istenirse
 * simge görünümüne küçültülür (tercih hatırlanır).
 * Telefonda üstte ince bir çubuk ve ☰ düğmesiyle açılan
 * kayan menü kullanılır.
 */
function Sidebar({
  activePage,
  handleMenuClick,
  handleLogout,
  isAdmin = false,
  onLanguageChange
}) {
  const [collapsed, setCollapsed] =
    useState(readCollapsedPreference)

  const [mobileOpen, setMobileOpen] =
    useState(false)

  const visibleMenuItems = isAdmin
    ? [...menuItems, adminMenuItem, settingsMenuItem]
    : menuItems.filter((item) => !item.adminOnly)

  // Ayarlar'da kurum adı girildiyse başlıkta o görünür
  const institutionName =
    getSettings().institutionName || t('Eğitim Yönetimi')

  const activeItem =
    visibleMenuItems.find(
      (item) => item.id === activePage
    )

  useEffect(() => {
    try {
      localStorage.setItem(
        COLLAPSE_STORAGE_KEY,
        String(collapsed)
      )
    } catch {
      // Tarayıcı depolaması kapalıysa tercih yalnız bu oturumda kalır.
    }
  }, [collapsed])

  useEffect(() => {
    if (!mobileOpen) {
      return undefined
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setMobileOpen(false)
      }
    }

    const previousOverflow =
      document.body.style.overflow

    document.body.style.overflow = 'hidden'
    document.addEventListener(
      'keydown',
      handleKeyDown
    )

    return () => {
      document.body.style.overflow =
        previousOverflow
      document.removeEventListener(
        'keydown',
        handleKeyDown
      )
    }
  }, [mobileOpen])

  const selectItem = (itemId) => {
    setMobileOpen(false)
    handleMenuClick(itemId)
  }

  return (
    <>
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-button"
          onClick={() => setMobileOpen(true)}
          aria-label={t('Menüyü aç')}
          aria-expanded={mobileOpen}
        >
          <Menu size={22} strokeWidth={2.2} />
        </button>

        <div className="mobile-topbar-title">
          <span
            className="mobile-topbar-mark"
            aria-hidden="true"
          >
            <GraduationCap
              size={18}
              strokeWidth={2}
            />
          </span>
          <span>
            {activeItem?.label || t('Eğitim Yönetimi')}
          </span>
        </div>
      </header>

      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          role="presentation"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        className={`sidebar ${
          collapsed ? 'collapsed' : ''
        } ${mobileOpen ? 'mobile-open' : ''}`}
        aria-label={t('Ana menü')}
      >
        <div className="brand">
          <div
            className="brand-mark"
            aria-hidden="true"
          >
            <GraduationCap
              size={24}
              strokeWidth={2}
            />
          </div>

          <div className="brand-text">
            <h2 title={institutionName}>{institutionName}</h2>
            <p>{t('Yönetici Paneli')}</p>
          </div>

          <button
            type="button"
            className="sidebar-close-button"
            onClick={() => setMobileOpen(false)}
            aria-label={t('Menüyü kapat')}
          >
            <X size={20} />
          </button>
        </div>

        <button
          type="button"
          className="sidebar-collapse-button"
          onClick={() =>
            setCollapsed((current) => !current)
          }
          title={
            collapsed
              ? t('Menüyü genişlet')
              : t('Menüyü daralt')
          }
          aria-label={
            collapsed
              ? t('Menüyü genişlet')
              : t('Menüyü daralt')
          }
        >
          {collapsed ? (
            <PanelLeftOpen size={18} />
          ) : (
            <>
              <PanelLeftClose size={18} />
              <span>{t('Menüyü daralt')}</span>
            </>
          )}
        </button>

        <nav className="sidebar-nav">
          {visibleMenuItems.map((item) => {
            const Icon = item.icon
            const isActive =
              activePage === item.id

            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${
                  isActive ? 'active' : ''
                }`}
                onClick={() =>
                  selectItem(item.id)
                }
                title={
                  collapsed
                    ? item.label
                    : undefined
                }
                aria-current={
                  isActive ? 'page' : undefined
                }
              >
                <Icon
                  className="nav-icon"
                  size={20}
                  strokeWidth={2}
                />

                <span className="nav-label">
                  {item.label}
                </span>
              </button>
            )
          })}
        </nav>

        <PreferenceControls
          collapsed={collapsed}
          onLanguageChange={
            onLanguageChange
          }
        />

        <button
          type="button"
          className="logout-button"
          onClick={handleLogout}
          title={
            collapsed
              ? t('Çıkış Yap')
              : undefined
          }
        >
          <LogOut
            className="logout-icon"
            size={20}
            strokeWidth={2}
          />

          <span className="logout-label">
            {t('Çıkış Yap')}
          </span>
        </button>
      </aside>
    </>
  )
}

export default Sidebar
