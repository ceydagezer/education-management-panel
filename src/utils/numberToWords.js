/*
 * Tutarı Türkçe yazıya çevirir (makbuzlardaki "Yalnız:" satırı).
 * 4250.5 -> "Dört Bin İki Yüz Elli Türk Lirası Elli Kuruş"
 * Türkçe kuralı: "Bir Bin" değil "Bin", "Bir Yüz" değil "Yüz".
 */
const ONES = ['', 'Bir', 'İki', 'Üç', 'Dört', 'Beş', 'Altı', 'Yedi', 'Sekiz', 'Dokuz']
const TENS = ['', 'On', 'Yirmi', 'Otuz', 'Kırk', 'Elli', 'Altmış', 'Yetmiş', 'Seksen', 'Doksan']
const SCALES = ['', 'Bin', 'Milyon', 'Milyar']

function threeDigitsToWords(value) {
  const hundreds = Math.floor(value / 100)
  const tens = Math.floor((value % 100) / 10)
  const ones = value % 10
  const words = []

  if (hundreds > 0) {
    if (hundreds > 1) words.push(ONES[hundreds])
    words.push('Yüz')
  }

  if (tens > 0) words.push(TENS[tens])
  if (ones > 0) words.push(ONES[ones])

  return words
}

export function integerToTurkishWords(value) {
  let remaining = Math.floor(Math.abs(Number(value) || 0))

  if (remaining === 0) {
    return 'Sıfır'
  }

  const groups = []

  while (remaining > 0) {
    groups.push(remaining % 1000)
    remaining = Math.floor(remaining / 1000)
  }

  const words = []

  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index]

    if (group === 0) continue

    // "Bin" için "Bir Bin" denmez
    if (!(index === 1 && group === 1)) {
      words.push(...threeDigitsToWords(group))
    }

    if (SCALES[index]) words.push(SCALES[index])
  }

  return words.join(' ')
}

export function amountToTurkishWords(amount) {
  const safeAmount = Math.round(Math.abs(Number(amount) || 0) * 100)
  const lira = Math.floor(safeAmount / 100)
  const kurus = safeAmount % 100

  const liraText = `${integerToTurkishWords(lira)} Türk Lirası`

  return kurus > 0
    ? `${liraText} ${integerToTurkishWords(kurus)} Kuruş`
    : liraText
}
