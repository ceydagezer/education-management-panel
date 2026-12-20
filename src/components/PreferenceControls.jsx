import { useState } from 'react'

import {
  Languages,
  Moon,
  Sun
} from 'lucide-react'

import {
  getTheme,
  setTheme
} from '../utils/theme'
import {
  changeLanguage,
  getLanguage,
  t
} from '../i18n'

/*
 * Görünüm tercihleri: açık / koyu tema ve dil.
 *
 * variant="sidebar": kenar çubuğunda menü öğesi görünümünde
 * variant="compact": giriş ekranında küçük düğmeler
 *
 * Dil değişimi sayfayı yeniden yüklediği için onLanguageChange
 * verilirse (kaydedilmemiş değişiklik uyarısı) önce o çağrılır.
 */
function PreferenceControls({
  variant = 'sidebar',
  collapsed = false,
  onLanguageChange
}) {
  const [theme, setThemeState] =
    useState(getTheme)

  const nextTheme =
    theme === 'dark'
      ? 'light'
      : 'dark'

  const themeLabel =
    nextTheme === 'dark'
      ? t('Koyu Tema')
      : t('Açık Tema')

  const ThemeIcon =
    nextTheme === 'dark'
      ? Moon
      : Sun

  const nextLanguage =
    getLanguage() === 'en'
      ? 'tr'
      : 'en'

  // Dil adı her zaman kendi dilinde gösterilir
  const languageLabel =
    nextLanguage === 'en'
      ? 'English'
      : 'Türkçe'

  const toggleLanguage = () => {
    const apply = () =>
      changeLanguage(
        nextLanguage
      )

    if (onLanguageChange) {
      onLanguageChange(apply)
    } else {
      apply()
    }
  }

  const toggleTheme = () => {
    setTheme(nextTheme)
    setThemeState(nextTheme)
  }

  if (variant === 'compact') {
    return (
      <div className="preference-controls-compact">
        <button
          type="button"
          onClick={toggleTheme}
          title={themeLabel}
          aria-label={themeLabel}
        >
          <ThemeIcon
            size={16}
            strokeWidth={2}
          />
        </button>

        <button
          type="button"
          onClick={toggleLanguage}
          title={languageLabel}
          aria-label={languageLabel}
        >
          <Languages
            size={16}
            strokeWidth={2}
          />

          <span>
            {nextLanguage.toUpperCase()}
          </span>
        </button>
      </div>
    )
  }

  return (
    <div className="preference-controls">
      <button
        type="button"
        className="nav-item preference-button"
        onClick={toggleTheme}
        title={
          collapsed
            ? themeLabel
            : undefined
        }
        aria-label={themeLabel}
      >
        <ThemeIcon
          className="nav-icon"
          size={20}
          strokeWidth={2}
        />

        <span className="nav-label">
          {themeLabel}
        </span>
      </button>

      <button
        type="button"
        className="nav-item preference-button"
        onClick={toggleLanguage}
        title={
          collapsed
            ? languageLabel
            : undefined
        }
        aria-label={languageLabel}
      >
        <Languages
          className="nav-icon"
          size={20}
          strokeWidth={2}
        />

        <span className="nav-label">
          {languageLabel}
        </span>
      </button>
    </div>
  )
}

export default PreferenceControls
