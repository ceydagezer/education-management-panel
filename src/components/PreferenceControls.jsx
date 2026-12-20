import { useState } from 'react'

import {
  Moon,
  Sun
} from 'lucide-react'

import {
  getTheme,
  setTheme
} from '../utils/theme'

/*
 * Görünüm tercihleri (açık / koyu tema).
 *
 * variant="sidebar": kenar çubuğunda menü öğesi görünümünde
 * variant="compact": giriş ekranında küçük düğme
 */
function PreferenceControls({
  variant = 'sidebar',
  collapsed = false
}) {
  const [theme, setThemeState] =
    useState(getTheme)

  const nextTheme =
    theme === 'dark'
      ? 'light'
      : 'dark'

  const themeLabel =
    nextTheme === 'dark'
      ? 'Koyu Tema'
      : 'Açık Tema'

  const ThemeIcon =
    nextTheme === 'dark'
      ? Moon
      : Sun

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
    </div>
  )
}

export default PreferenceControls
