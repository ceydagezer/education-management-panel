/*
 * Tema üretici
 *
 * src/styles altındaki (ve src/*.css) temel stilleri okur, renk
 * içeren her bildirim için iki tema üretir:
 *
 *   dark-theme.css   :root[data-theme='dark']
 *     Ton (hue) korunur, açıklık tersine çevrilir: beyaz yüzeyler koyu
 *     laciverte, koyu yazılar açık griye döner. Gölgeler ve yarı
 *     saydam koyu katmanlar koyu kalır.
 *
 *   light-theme.css  :root[data-theme='light']
 *     Kâğıt tonlu açık tema: beyaz yüzeyler tek bir sıcak kâğıt tonunda
 *     birleşir, yazılar mürekkep laciverdine döner.
 *
 * Her iki tema da önce "akademik palet"ten (sınırlı, sakin renkler) ve
 * "sade yapı"dan (küçük köşeler, gölgesiz kartlar, düz renkler) geçer.
 * Sayfa yerleşimine özgü elle yazılmış düzeltmeler academic.css içindedir.
 *
 * Temel stillerde bir renk değiştiğinde ya da yeni stil eklendiğinde:
 *   npm run theme:generate
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
)

// Renkleri korunacak seçiciler (ör. logo zemini beyaz kalmalı)
const PRESERVED_SELECTOR = /logo(?!ut)/i

const COLOR_PROPERTIES = /^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline))?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(-color)?|column-rule(-color)?|scrollbar-color|--[\w-]+)$/

const COLOR_PATTERN = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|\b(white|black)\b/g
const HAS_COLOR = new RegExp(COLOR_PATTERN.source)

// Nötr beyaz/griler koyu temada lacivert-gri (slate) tona çekilir
const SURFACE_HUE = 217 / 360

/* ---------- CSS ayrıştırma ---------- */

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

// Bir blok içeriğini { type, prelude, body } düğümlerine ayırır.
function parseBlocks(css) {
  const nodes = []
  let i = 0
  let start = 0

  while (i < css.length) {
    const char = css[i]

    if (char === '"' || char === "'") {
      const end = css.indexOf(char, i + 1)
      i = end < 0 ? css.length : end + 1
      continue
    }

    if (char === ';' && css.slice(start, i).trim().startsWith('@')) {
      // @import, @charset gibi bloksuz kurallar
      start = i + 1
      i++
      continue
    }

    if (char === '{') {
      const prelude = css.slice(start, i).trim()
      let depth = 1
      let j = i + 1

      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth++
        else if (css[j] === '}') depth--
        j++
      }

      nodes.push({
        prelude,
        body: css.slice(i + 1, j - 1)
      })

      i = j
      start = j
      continue
    }

    i++
  }

  return nodes
}

function parseDeclarations(body) {
  const declarations = []
  let depth = 0
  let current = ''

  for (const char of body) {
    if (char === '(') depth++
    if (char === ')') depth--

    if (char === ';' && depth === 0) {
      declarations.push(current)
      current = ''
    } else {
      current += char
    }
  }

  declarations.push(current)

  return declarations
    .map((declaration) => {
      const index = declaration.indexOf(':')

      if (index < 0) return null

      return {
        property: declaration.slice(0, index).trim().toLowerCase(),
        value: declaration.slice(index + 1).trim()
      }
    })
    .filter((declaration) => declaration && declaration.value)
}

/* ---------- Renk dönüşümü ---------- */

function parseColor(text) {
  const lower = text.toLowerCase()

  if (lower === 'white') return [255, 255, 255, 1]
  if (lower === 'black') return [0, 0, 0, 1]

  if (lower.startsWith('#')) {
    let hex = lower.slice(1)

    if (hex.length === 3 || hex.length === 4) {
      hex = hex.split('').map((c) => c + c).join('')
    }

    if (hex.length !== 6 && hex.length !== 8) return null

    const alpha = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1

    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      alpha
    ]
  }

  const match = lower.match(/rgba?\(([^)]*)\)/)

  if (!match) return null

  const parts = match[1].split(/[\s,/]+/).filter(Boolean)

  const channels = parts.slice(0, 3).map((part) =>
    part.endsWith('%') ? (parseFloat(part) * 255) / 100 : parseFloat(part)
  )

  const alphaPart = parts[3]
  const alpha =
    alphaPart === undefined
      ? 1
      : alphaPart.endsWith('%')
        ? parseFloat(alphaPart) / 100
        : parseFloat(alphaPart)

  return channels.some(Number.isNaN) ? null : [...channels, alpha]
}

function rgbToHsl(r, g, b) {
  r /= 255
  g /= 255
  b /= 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2

  if (max === min) return [0, 0, l]

  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)

  let h

  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4

  return [h / 6, s, l]
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }

  const hue = (p, q, t) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q

  return [
    Math.round(hue(p, q, h + 1 / 3) * 255),
    Math.round(hue(p, q, h) * 255),
    Math.round(hue(p, q, h - 1 / 3) * 255)
  ]
}

function formatColor([r, g, b], alpha) {
  if (alpha < 1) {
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`
  }

  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

const clamp = (value) => Math.max(0, Math.min(1, value))

/* ---------- Akademik palet ----------
 * Temel stillerdeki çok sayıda canlı renk (camgöbeği, turkuaz, limon,
 * mor...) her iki temadan önce sınırlı bir palete indirilir:
 *   mavi / turkuaz / camgöbeği / çivit -> Oxford laciverti (ana vurgu)
 *   yeşil / limon                      -> adaçayı yeşili (olumlu durum)
 *   kırmızı / pembe                    -> kiremit (uyarı, silme)
 *   turuncu / sarı                     -> hardal (bekleyen, dikkat)
 *   mor                                -> mürdüm
 * Açık renkli rozet zeminleri neredeyse nötre çekilir; gri yüzeyler
 * kâğıt tonuna, siyaha yakın yazılar mürekkep laciverdine döner.
 */

const ACADEMIC_FAMILIES = [
  // [başlangıç, bitiş, hedef ton, en yüksek doygunluk]
  [345, 360, 6, 0.5],
  [0, 18, 6, 0.5],
  [18, 62, 38, 0.55],
  [62, 155, 142, 0.36],
  [155, 255, 214, 0.42],
  [255, 345, 300, 0.2]
]

function academicHsl(h, s, l) {
  const degrees = h * 360

  // Nötrler: kâğıt (açık) ve mürekkep (koyu)
  if (s < 0.14 || (s < 0.4 && l > 0.955)) {
    if (l >= 0.9) return [40 / 360, Math.min(0.22, 0.1 + s * 0.3), l]
    if (l <= 0.32) return [216 / 360, 0.3, Math.max(l, 0.13)]
    return [215 / 360, Math.min(s, 0.09), l]
  }

  const [, , hue, maxSaturation] = ACADEMIC_FAMILIES.find(
    ([from, to]) => degrees >= from && degrees < to
  )

  // Rozet / seçili satır zeminleri: hafif renkli kâğıt.
  // Ana vurgu (lacivert) neredeyse nötre iner; durum renkleri seçilebilir kalır.
  if (l >= 0.84) {
    const tint = hue === 214 ? 0.3 : 0.55
    return [hue / 360, Math.min(s * tint, 0.4), Math.max(l, 0.92)]
  }

  // Kenarlıklar
  if (l >= 0.62) {
    return [hue / 360, Math.min(s * 0.5, 0.25), l]
  }

  // Vurgu renkleri: koyulaşır ve sakinleşir (mürekkep etkisi)
  if (l >= 0.28) {
    return [hue / 360, Math.min(s, maxSaturation), 0.27 + (l - 0.28) * 0.35]
  }

  return [hue / 360, Math.min(s, maxSaturation), l]
}

function academicColor(text) {
  const color = parseColor(text)

  if (!color) return null

  const [r, g, b, alpha] = color
  const [h, s, l] = rgbToHsl(r, g, b)

  return [...academicHsl(h, s, l), alpha]
}

/* ---------- Sade yapı ----------
 * Katman hissini azaltmak için her iki temada da:
 *  - köşe yuvarlaklıkları küçülür (20px -> 10px gibi)
 *  - kart gölgeleri kalkar; yalnız açılır pencere / menü gibi gerçekten
 *    üstte duran öğelerde hafif gölge kalır, odak halkaları korunur
 *  - renk geçişli (gradient) zeminler düz renge döner
 */

const FLOATING_SELECTOR =
  /modal|dialog|dropdown|popover|popup|menu|toast|tooltip|suggest|autocomplete|results|feedback|notification/i

function flattenRadius(value) {
  return value.replace(/(\d+(?:\.\d+)?)px/g, (match, number) => {
    const size = parseFloat(number)

    if (size >= 99) return match
    if (size >= 18) return '10px'
    if (size >= 13) return '8px'
    if (size >= 9) return '6px'

    return match
  })
}

function firstGradientColor(value) {
  const match = value.match(/(?:repeating-)?(?:linear|radial|conic)-gradient\(([\s\S]*)\)/)

  if (!match) return null

  const color = match[1].match(COLOR_PATTERN)

  return color ? color[0] : null
}

function transformStructure(property, value, selector) {
  if (property === 'border-radius' || /^border-.*-radius$/.test(property)) {
    const flattened = flattenRadius(value)
    return flattened === value ? null : flattened
  }

  if (property === 'box-shadow' && HAS_COLOR.test(value)) {
    // Odak halkası (0 0 0 Npx) korunur
    if (/(^|,)\s*(inset\s+)?0(px)?\s+0(px)?\s+0(px)?\s+\d/.test(value)) return value

    if (FLOATING_SELECTOR.test(selector)) {
      return '0 12px 32px rgba(20, 24, 31, 0.14)'
    }

    return 'none'
  }

  if ((property === 'background' || property === 'background-image') && /gradient\(/.test(value)) {
    const color = firstGradientColor(value)

    if (!color) return null

    return property === 'background-image' ? 'none' : color
  }

  if (property === 'transform' && /translateY\(-\d/.test(value) && /:hover/.test(selector)) {
    // Üzerine gelince yukarı kalkan kartlar sabit kalır
    return 'none'
  }

  return null
}

/* ---------- Koyu tema ---------- */

function mapDarkLightness(l, s) {
  // Açık yüzeyler: beyaz kart en açık koyu yüzey, sayfa zemini biraz daha koyu
  if (l >= 0.96 || (l >= 0.93 && s <= 0.25)) {
    return [0.105 + ((l - 0.93) / 0.07) * 0.06, Math.min(s, 0.3)]
  }

  // Açık renkli rozet / vurgu zeminleri
  if (l >= 0.85 && s > 0.25) {
    return [0.2 + (1 - l) * 0.5, Math.min(s, 0.55)]
  }

  // Kenarlıklar ve açık griler
  if (l >= 0.6) {
    return [0.25 + (0.91 - l), s]
  }

  // Orta tonlar ve koyu yazılar
  return [0.96 - 0.62 * l, s]
}

function convertDarkColor(text, property) {
  const color = parseColor(text)

  if (!color) return text

  const [r, g, b, alpha] = color
  const [h, s, l] = rgbToHsl(r, g, b)

  // Gölgeler koyu kalır
  if (property.includes('shadow')) {
    return `rgba(0, 0, 0, ${Number(Math.min(0.6, alpha * 2 + 0.1).toFixed(3))})`
  }

  // Yarı saydam koyu katmanlar (modal arka planı vb.) olduğu gibi kalır
  if (alpha < 1 && l < 0.3) {
    return text
  }

  if (alpha === 0) return text

  const [newL, newS] = mapDarkLightness(l, s)

  const isNeutralSurface = s < 0.12 && l >= 0.6

  return formatColor(
    hslToRgb(
      isNeutralSurface ? SURFACE_HUE : h,
      isNeutralSurface ? 0.14 : newS,
      clamp(newL)
    ),
    alpha
  )
}

/* ---------- Yumuşak açık tema ----------
 * Göz yorgunluğunu azaltmak için:
 *  - saf beyaz yüzeyler kırık beyaza, sayfa zemini bir ton koyuya çekilir
 *    (kartlar zeminden yine ayrışır, parlama azalır)
 *  - açık renkli rozet/vurgu zeminlerinin doygunluğu düşürülür
 *  - canlı vurgu renkleri (mavi, yeşil, kırmızı...) biraz sakinleştirilir
 *  - siyaha yakın yazılar bir ton yumuşatılır
 * Gölgeler ve yarı saydam katmanlar olduğu gibi kalır.
 */

function convertPaperLightColor(text, property) {
  const color = academicColor(text)

  if (!color) return text

  const [h, s, l, alpha] = color

  if (alpha === 0) return text

  // Yarı saydam katmanlar ve gölgeler yalnız palete uyarlanır
  if (property.includes('shadow') || alpha < 0.5) {
    return formatColor(hslToRgb(h, s, l), alpha)
  }

  // Açık kenarlıklar: kâğıt üzerinde görünür ince çizgi
  if (property.startsWith('border') || property.startsWith('outline')) {
    if (l >= 0.84 && s <= 0.3) {
      return formatColor(hslToRgb(40 / 360, 0.2, 0.86), alpha)
    }
  }

  // Beyaz ve beyaza yakın tüm yüzeyler aynı kâğıt tonu: katman sayısı azalır
  if (l >= 0.955 && s <= 0.3) {
    return formatColor(hslToRgb(42 / 360, 0.33, 0.982), alpha)
  }

  // Açık griler (ara zeminler): sıcak, çok hafif
  if (l >= 0.9 && s <= 0.3) {
    return formatColor(hslToRgb(40 / 360, 0.18, Math.max(l, 0.94)), alpha)
  }

  // Siyaha yakın yazılar: mürekkep, tam siyah değil
  if (l < 0.2) {
    return formatColor(hslToRgb(h, s, 0.16), alpha)
  }

  return formatColor(hslToRgb(h, s, l), alpha)
}

function convertAcademicDarkColor(text, property) {
  const color = academicColor(text)

  if (!color) return text

  const [h, s, l, alpha] = color

  return convertDarkColor(formatColor(hslToRgb(h, s, l), alpha), property)
}

/* ---------- Temalar ---------- */

const THEMES = [
  {
    name: 'dark',
    label: 'Koyu tema',
    file: 'dark-theme.css',
    convert: convertAcademicDarkColor
  },
  {
    name: 'light',
    label: 'Kâğıt tonlu açık tema',
    file: 'light-theme.css',
    convert: convertPaperLightColor
  }
]

const GENERATED_FILES = new Set([...THEMES.map((theme) => theme.file), 'academic.css'])

function convertValue(value, property, convert) {
  return value.replace(COLOR_PATTERN, (match) => convertColor(match, property, convert))
}

function convertColor(match, property, convert) {
  return convert(match, property)
}

/* ---------- Seçici ---------- */

function scopeSelector(selector, themeName) {
  const root = `:root[data-theme='${themeName}']`

  return selector
    .split(/,(?![^(]*\))/)
    .map((part) => part.trim())
    .filter((part) => part && !PRESERVED_SELECTOR.test(part))
    .map((part) => {
      if (part.startsWith(':root')) return root + part.slice(5)
      if (/^html\b/.test(part)) return `html[data-theme='${themeName}']` + part.slice(4)
      return `${root} ${part}`
    })
    .join(',\n')
}

/* ---------- Üretim ---------- */

function convertRules(nodes, theme, indent = '') {
  let output = ''

  for (const node of nodes) {
    if (node.prelude.startsWith('@media') || node.prelude.startsWith('@supports')) {
      const inner = convertRules(parseBlocks(node.body), theme, indent + '  ')

      if (inner.trim()) {
        output += `${indent}${node.prelude} {\n${inner}${indent}}\n\n`
      }

      continue
    }

    // @keyframes, @font-face vb. kapsamlanamaz
    if (node.prelude.startsWith('@')) continue

    const selector = scopeSelector(node.prelude, theme.name)

    if (!selector) continue

    const declarations = parseDeclarations(node.body)
      .map(({ property, value }) => {
        const structured = transformStructure(property, value, node.prelude)
        const base = structured ?? value

        return {
          property,
          value,
          converted:
            COLOR_PROPERTIES.test(property) && HAS_COLOR.test(base)
              ? convertValue(base, property, theme.convert)
              : base
        }
      })
      // Değişmeyen bildirimleri yazmaya gerek yok
      .filter(({ value, converted }) => value !== converted)
      .map(({ property, converted }) => `${indent}  ${property}: ${converted};`)

    if (declarations.length === 0) continue

    const scoped = selector
      .split('\n')
      .map((line) => indent + line)
      .join('\n')

    output += `${scoped} {\n${declarations.join('\n')}\n${indent}}\n\n`
  }

  return output
}

function collectStyleFiles() {
  const stylesDir = path.join(projectRoot, 'src', 'styles')

  const styleFiles = fs
    .readdirSync(stylesDir)
    .filter((name) => name.endsWith('.css') && !GENERATED_FILES.has(name))
    .sort()
    .map((name) => path.join(stylesDir, name))

  const rootFiles = ['App.css', 'index.css']
    .map((name) => path.join(projectRoot, 'src', name))
    .filter((file) => fs.existsSync(file))

  return [...rootFiles, ...styleFiles]
}

const sources = collectStyleFiles().map((file) => ({
  label: path.relative(path.join(projectRoot, 'src'), file).replace(/\\/g, '/'),
  nodes: parseBlocks(stripComments(fs.readFileSync(file, 'utf8')))
}))

for (const theme of THEMES) {
  let output = `/*
 * BU DOSYA OTOMATİK ÜRETİLİR — ELLE DÜZENLEMEYİN.
 * ${theme.label}. Kaynak: scripts/generate-themes.mjs
 * Yeniden üretmek için: npm run theme:generate
 */

:root[data-theme='${theme.name}'] {
  color-scheme: ${theme.name};
}

`

  for (const source of sources) {
    const rules = convertRules(source.nodes, theme)

    if (rules.trim()) {
      output += `/* ${source.label} */\n\n${rules}`
    }
  }

  const outputFile = path.join(projectRoot, 'src', 'styles', theme.file)

  fs.writeFileSync(outputFile, output.trimEnd() + '\n')

  console.log(`${theme.label} yazıldı: ${path.relative(projectRoot, outputFile)}`)
}
