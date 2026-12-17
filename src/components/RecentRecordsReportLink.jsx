/*
 * Modül sayfalarındaki listeler yalnız son kayıtları gösterir.
 * Tüm geçmiş, filtreler ve tarih aralığı Raporlar sayfasındadır;
 * bu buton ilgili raporu seçili olarak açar.
 */
function RecentRecordsReportLink({
  reportId,
  onOpenReport
}) {
  if (!onOpenReport) {
    return null
  }

  return (
    <button
      type="button"
      className="recent-report-link"
      onClick={() =>
        onOpenReport(
          reportId
        )
      }
    >
      Tümünü Raporlarda Gör →
    </button>
  )
}

export default RecentRecordsReportLink
