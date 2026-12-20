import en from './en.json'

/*
 * =========================================================
 * DİL DESTEĞİ
 * =========================================================
 *
 * Arayüz metinleri kaynak kodda Türkçe yazılır ve t() ile
 * sarılır. Türkçe metnin kendisi çeviri anahtarıdır; İngilizce
 * karşılıkları en.json içindedir. Karşılığı olmayan metin
 * (ör. öğrenci adı gibi veri) olduğu gibi gösterilir.
 *
 * Değişken içeren metinlerde {0}, {1} yer tutucuları kullanılır:
 *   t('{0} kayıt', total)
 *
 * Dil seçimi tarayıcıda saklanır. Modül düzeyindeki sabitler
 * (menü, rapor başlıkları vb.) açılışta çevrildiği için dil
 * değiştirildiğinde sayfa yeniden yüklenir.
 */

const LANGUAGE_STORAGE_KEY =
  'arti-akademi-language'

export const SUPPORTED_LANGUAGES = [
  'tr',
  'en'
]

const dictionaries = {
  en
}

const locales = {
  tr: 'tr-TR',
  en: 'en-GB'
}

function readSavedLanguage() {
  try {
    const savedLanguage =
      localStorage.getItem(
        LANGUAGE_STORAGE_KEY
      )

    return SUPPORTED_LANGUAGES.includes(
      savedLanguage
    )
      ? savedLanguage
      : 'tr'
  } catch {
    return 'tr'
  }
}

let currentLanguage =
  readSavedLanguage()

if (typeof document !== 'undefined') {
  document.documentElement.lang =
    currentLanguage
}

export const getLanguage = () =>
  currentLanguage

/*
 * Tarih ve sayı biçimlendirmesinde kullanılacak yerel ayar.
 * Metin karşılaştırma / küçük harfe çevirme işlemleri
 * Türkçe veriler için 'tr-TR' kullanmaya devam eder.
 */
export const getLocale = () =>
  locales[currentLanguage] ||
  locales.tr

export function changeLanguage(
  language
) {
  if (
    !SUPPORTED_LANGUAGES.includes(
      language
    ) ||
    language === currentLanguage
  ) {
    return
  }

  try {
    localStorage.setItem(
      LANGUAGE_STORAGE_KEY,
      language
    )
  } catch {
    // Saklanamazsa yalnız bu oturum için değişir.
  }

  currentLanguage = language
  window.location.reload()
}

export function t(
  text,
  ...values
) {
  if (typeof text !== 'string') {
    return text
  }

  const dictionary =
    dictionaries[currentLanguage]

  let result =
    dictionary?.[text] ??
    text

  if (values.length > 0) {
    result = result.replace(
      /\{(\d+)\}/g,
      (match, index) => {
        const value =
          values[Number(index)]

        return value === undefined ||
          value === null
          ? ''
          : String(value)
      }
    )
  }

  return result
}

/*
 * Aynı Türkçe metnin bağlama göre farklı karşılığı olduğunda kullanılır.
 * Örn. "İptal" düğmede "Cancel", durum olarak "Cancelled" olmalıdır:
 *   tc('düğme', 'İptal')  -> en.json'daki "düğme::İptal" anahtarı
 * Bağlamlı karşılık yoksa t(text) ile aynı davranır; Türkçede metnin
 * kendisi gösterilir.
 */
export function tc(
  context,
  text,
  ...values
) {
  const dictionary =
    dictionaries[currentLanguage]

  const contextual =
    dictionary?.[`${context}::${text}`]

  return contextual
    ? t(contextual, ...values)
    : t(text, ...values)
}
