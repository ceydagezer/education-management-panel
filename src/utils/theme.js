/*
 * AÇIK / KOYU TEMA
 *
 * Seçilen tema <html data-theme="..."> özniteliğiyle uygulanır;
 * koyu renkler src/styles/dark-theme.css içindedir.
 * Kullanıcı seçim yapmadıysa işletim sisteminin tercihi kullanılır.
 * index.html içindeki küçük betik aynı kuralı sayfa açılmadan
 * önce uygular, böylece koyu temada beyaz ekran yanıp sönmez.
 */

const THEME_STORAGE_KEY =
  'arti-akademi-theme'

const THEMES = [
  'light',
  'dark'
]

function getSystemTheme() {
  try {
    return window.matchMedia(
      '(prefers-color-scheme: dark)'
    ).matches
      ? 'dark'
      : 'light'
  } catch {
    return 'light'
  }
}

export function getTheme() {
  const appliedTheme =
    document.documentElement.dataset.theme

  if (THEMES.includes(appliedTheme)) {
    return appliedTheme
  }

  try {
    const savedTheme =
      localStorage.getItem(
        THEME_STORAGE_KEY
      )

    if (THEMES.includes(savedTheme)) {
      return savedTheme
    }
  } catch {
    // Tarayıcı depolaması kapalıysa sistem tercihi kullanılır.
  }

  return getSystemTheme()
}

export function setTheme(theme) {
  if (!THEMES.includes(theme)) {
    return
  }

  document.documentElement.dataset.theme =
    theme

  try {
    localStorage.setItem(
      THEME_STORAGE_KEY,
      theme
    )
  } catch {
    // Saklanamazsa yalnız bu oturum için geçerli olur.
  }
}
