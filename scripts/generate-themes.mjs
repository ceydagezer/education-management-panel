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
 *     Göz yormayan açık tema: parlak beyazlar kırık beyaza çekilir,
 *     canlı renklerin doygunluğu ve yazı kontrastı bir ton yumuşar.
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
      isNeutralSurface ? 0.28 : newS,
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

function mapSoftLight(l, s) {
  // Beyaz kartlar ve sayfa zemini
  if (l >= 0.97) {
    return [0.945 + (l - 0.97) * (0.04 / 0.03), Math.min(s, 0.2)]
  }

  // Açık renkli zeminler (rozetler, seçili satırlar, bilgi kutuları)
  if (l >= 0.85) {
    return [l - 0.015, s * 0.8]
  }

  // Kenarlıklar ve açık griler olduğu gibi
  if (l >= 0.6) {
    return [l, s * 0.9]
  }

  // Vurgu renkleri: doygunluk biraz düşer
  if (l >= 0.3) {
    return [l, s > 0.5 ? s * 0.82 : s]
  }

  // Koyu yazılar: bir ton açılır
  return [l + 0.05, s * 0.9]
}

function convertSoftLightColor(text, property) {
  const color = parseColor(text)

  if (!color) return text

  const [r, g, b, alpha] = color

  if (property.includes('shadow') || alpha === 0 || alpha < 0.5) {
    return text
  }

  const [h, s, l] = rgbToHsl(r, g, b)
  const [newL, newS] = mapSoftLight(l, s)

  return formatColor(hslToRgb(h, clamp(newS), clamp(newL)), alpha)
}

/* ---------- Temalar ---------- */

const THEMES = [
  {
    name: 'dark',
    label: 'Koyu tema',
    file: 'dark-theme.css',
    convert: convertDarkColor
  },
  {
    name: 'light',
    label: 'Yumuşak açık tema',
    file: 'light-theme.css',
    convert: convertSoftLightColor
  }
]

const GENERATED_FILES = new Set(THEMES.map((theme) => theme.file))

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
      .filter(({ property, value }) =>
        COLOR_PROPERTIES.test(property) && HAS_COLOR.test(value)
      )
      .map(({ property, value }) => ({
        property,
        value,
        converted: convertValue(value, property, theme.convert)
      }))
      // Değişmeyen renkleri yazmaya gerek yok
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
