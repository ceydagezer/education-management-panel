import { loadPdfMake, toFileSlug } from './pdfMake'
import { getInstitutionInfo } from './institution'
import { formatDate } from '../utils/dateHelpers'
import { amountToTurkishWords } from '../utils/numberToWords'
import { t } from '../i18n'

/*
 * Tahsilat makbuzu: yaygın matbu makbuz düzeni. A4 sayfada iki nüsha
 * (kurum / veli) ve aralarında kesme çizgisi. Her nüshada makbuz no ve
 * tarih kutusu, ödeyen, açıklama-tutar tablosu, "Yalnız:" (tutarın
 * yazıyla yazılışı), ödeme şekli kutucukları ve imza alanları vardır.
 * Veliye verilen bilgi belgesidir; fatura yerine geçmez.
 */
const PAYMENT_METHODS = ['Nakit', 'Havale / EFT', 'Kredi Kartı', 'Banka Kartı']
const INK = '#1d2733'
const MUTED = '#5d6672'
const ACCENT = '#26456b'
const RULE = '#b9b3a6'
const PAGE_WIDTH = 595.28
const MARGIN = 30
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2

// Makbuz no: tahsilat tarihi + kayıt kimliğinin başı
export function getReceiptNumber(payment) {
  const datePart = String(payment.paymentDate || '').replaceAll('-', '')
  const idPart = String(payment.id || '').replace(/-/g, '').slice(0, 6).toUpperCase()
  return `${datePart}-${idPart}`
}

// Makbuzda kuruş her zaman iki hane: ₺4.250,50
const money = (value) =>
  `₺${Number(value || 0).toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`

function checkbox(checked) {
  return {
    canvas: [
      { type: 'rect', x: 0, y: 1, w: 8, h: 8, lineWidth: 0.7, lineColor: INK },
      ...(checked
        ? [
            { type: 'line', x1: 1.5, y1: 2.5, x2: 6.5, y2: 7.5, lineWidth: 1, lineColor: INK },
            { type: 'line', x1: 6.5, y1: 2.5, x2: 1.5, y2: 7.5, lineWidth: 1, lineColor: INK }
          ]
        : [])
    ],
    width: 12
  }
}

const thinBorders = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => RULE,
  vLineColor: () => RULE,
  paddingLeft: () => 6,
  paddingRight: () => 6,
  paddingTop: () => 4,
  paddingBottom: () => 4
}

function buildCopy(payment, copyLabel) {
  const institution = getInstitutionInfo()
  const receiptNumber = getReceiptNumber(payment)
  const methodKey = String(payment.paymentMethod || '').trim()

  const header = {
    columns: [
      {
        width: '*',
        stack: [
          { text: institution.name, fontSize: 14, bold: true, color: INK },
          ...(institution.address ? [{ text: institution.address, fontSize: 8, color: MUTED }] : []),
          ...(institution.phone ? [{ text: `${t('Tel')}: ${institution.phone}`, fontSize: 8, color: MUTED }] : [])
        ]
      },
      {
        width: 190,
        table: {
          widths: [70, '*'],
          body: [
            [
              { text: t('TAHSİLAT MAKBUZU'), colSpan: 2, alignment: 'center', bold: true, fontSize: 11, color: '#ffffff', fillColor: ACCENT, characterSpacing: 0.8 },
              {}
            ],
            [{ text: t('Makbuz No'), fontSize: 8, color: MUTED }, { text: receiptNumber, fontSize: 9, bold: true }],
            [{ text: t('Tarih'), fontSize: 8, color: MUTED }, { text: formatDate(payment.paymentDate), fontSize: 9, bold: true }]
          ]
        },
        layout: thinBorders
      }
    ]
  }

  const payer = {
    margin: [0, 10, 0, 0],
    table: {
      widths: [70, '*'],
      body: [
        [{ text: t('Ödeyen / Öğrenci'), fontSize: 8, color: MUTED }, { text: payment.studentName || '-', fontSize: 10, bold: true }]
      ]
    },
    layout: thinBorders
  }

  const items = {
    margin: [0, 8, 0, 0],
    table: {
      headerRows: 1,
      widths: ['*', 90, 80],
      body: [
        [
          { text: t('Açıklama'), fontSize: 8, bold: true, color: MUTED, fillColor: '#f3f1eb' },
          { text: t('Dönem'), fontSize: 8, bold: true, color: MUTED, fillColor: '#f3f1eb' },
          { text: t('Tutar'), fontSize: 8, bold: true, color: MUTED, fillColor: '#f3f1eb', alignment: 'right' }
        ],
        [
          { text: `${payment.packageName || '-'} — ${t('ders ücreti')}`, fontSize: 9.5 },
          { text: payment.periodText || '-', fontSize: 9.5 },
          { text: money(payment.amount), fontSize: 9.5, alignment: 'right' }
        ],
        [
          { text: t('TOPLAM'), colSpan: 2, alignment: 'right', bold: true, fontSize: 9.5 },
          {},
          { text: money(payment.amount), bold: true, fontSize: 11, alignment: 'right' }
        ]
      ]
    },
    layout: thinBorders
  }

  const inWords = {
    margin: [0, 6, 0, 0],
    text: [
      { text: `${t('Yalnız')}: `, bold: true, fontSize: 9 },
      { text: `#${amountToTurkishWords(payment.amount)}#`, italics: true, fontSize: 9 }
    ]
  }

  const methods = {
    margin: [0, 8, 0, 0],
    columns: [
      { text: `${t('Ödeme Şekli')}:`, width: 70, fontSize: 8.5, color: MUTED },
      ...PAYMENT_METHODS.flatMap((method) => [
        checkbox(method === methodKey),
        { text: t(method), width: 'auto', fontSize: 8.5, margin: [0, 0, 14, 0] }
      ])
    ]
  }

  const details = [
    ...(payment.referenceNumber ? [`${t('Dekont / İşlem No')}: ${payment.referenceNumber}`] : []),
    ...(payment.packagePrice ? [`${t('Dönem ücreti')}: ${money(payment.packagePrice)}`] : []),
    `${t('Dönem için kalan')}: ${money(payment.remainingAmount)}`
  ]

  const info = {
    margin: [0, 5, 0, 0],
    text: details.join('   ·   '),
    fontSize: 8,
    color: MUTED
  }

  const note = payment.note
    ? [{ margin: [0, 3, 0, 0], text: `${t('Not')}: ${payment.note}`, fontSize: 8, color: MUTED }]
    : []

  const signatureBox = (title, hint) => ({
    width: '*',
    table: {
      widths: ['*'],
      heights: [12, 38],
      body: [
        [{ text: title, fontSize: 8, bold: true, color: MUTED }],
        [{ text: hint, fontSize: 7, color: '#9aa2ac', alignment: 'center', margin: [0, 26, 0, 0] }]
      ]
    },
    layout: thinBorders
  })

  const signatures = {
    margin: [0, 10, 0, 0],
    columnGap: 16,
    columns: [
      signatureBox(t('Ödeyen'), t('Ad Soyad / İmza')),
      signatureBox(t('Tahsil Eden'), t('Kaşe / İmza'))
    ]
  }

  const footer = {
    margin: [0, 6, 0, 0],
    columns: [
      { text: t('Bu belge tahsilat bilgisi içindir; fatura yerine geçmez.'), fontSize: 7, italics: true, color: MUTED },
      { text: copyLabel, width: 'auto', fontSize: 7.5, bold: true, color: ACCENT, characterSpacing: 0.6 }
    ]
  }

  // Nüsha dış çerçevesi
  return {
    table: {
      widths: ['*'],
      body: [[{
        stack: [header, payer, items, inWords, methods, info, ...note, signatures, footer],
        margin: [8, 8, 8, 6]
      }]]
    },
    layout: {
      hLineWidth: () => 1,
      vLineWidth: () => 1,
      hLineColor: () => ACCENT,
      vLineColor: () => ACCENT
    }
  }
}

const cutLine = {
  margin: [0, 14, 0, 14],
  columns: [
    { canvas: [{ type: 'line', x1: 0, y1: 5, x2: CONTENT_WIDTH / 2 - 40, y2: 5, lineWidth: 0.6, dash: { length: 4, space: 3 }, lineColor: '#9aa2ac' }] },
    { text: t('kesiniz'), width: 'auto', fontSize: 7, color: '#9aa2ac', margin: [6, 0, 6, 0] },
    { canvas: [{ type: 'line', x1: 0, y1: 5, x2: CONTENT_WIDTH / 2 - 40, y2: 5, lineWidth: 0.6, dash: { length: 4, space: 3 }, lineColor: '#9aa2ac' }] }
  ]
}

export function buildReceiptDocument(payment) {
  return {
    pageSize: 'A4',
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: `${t('Tahsilat Makbuzu')} ${getReceiptNumber(payment)}` },
    content: [
      buildCopy(payment, t('KURUM NÜSHASI')),
      cutLine,
      buildCopy(payment, t('VELİ NÜSHASI'))
    ],
    defaultStyle: { font: 'Roboto', color: INK }
  }
}

export async function downloadPaymentReceipt(payment) {
  const pdfMake = await loadPdfMake()
  const fileName = `makbuz-${toFileSlug(payment.studentName) || 'tahsilat'}-${getReceiptNumber(payment)}.pdf`
  await pdfMake.createPdf(buildReceiptDocument(payment)).download(fileName)
}
