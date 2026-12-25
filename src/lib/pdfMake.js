/*
 * pdfmake yalnız PDF istendiğinde yüklenir (sayfaların ilk açılışı
 * yavaşlamasın). Varsayılan Roboto yazı tipi Türkçe karakterleri destekler.
 */
let pdfMakePromise = null

export function loadPdfMake() {
  if (!pdfMakePromise) {
    pdfMakePromise = Promise.all([
      import('pdfmake/build/pdfmake'),
      import('pdfmake/build/vfs_fonts')
    ]).then(([pdfMakeModule, pdfFontsModule]) => {
      const pdfMake = pdfMakeModule.default || pdfMakeModule
      const pdfFonts = pdfFontsModule.default || pdfFontsModule
      const virtualFonts =
        pdfFonts?.pdfMake?.vfs ||
        pdfFonts?.vfs ||
        pdfFonts

      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(virtualFonts)
      } else {
        pdfMake.vfs = virtualFonts
      }

      return pdfMake
    })

    // Yükleme başarısız olursa bir sonraki denemede tekrar denensin
    pdfMakePromise.catch(() => {
      pdfMakePromise = null
    })
  }

  return pdfMakePromise
}

// "Ada Yıldırım" -> "ada-yildirim" (dosya adları için)
export function toFileSlug(value) {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .replaceAll('ç', 'c')
    .replaceAll('ğ', 'g')
    .replaceAll('ı', 'i')
    .replaceAll('ö', 'o')
    .replaceAll('ş', 's')
    .replaceAll('ü', 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}
