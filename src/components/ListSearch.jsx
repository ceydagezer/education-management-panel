import { t } from '../i18n'
import '../styles/listSearch.css'

/*
 * Listelerin üstündeki arama kutusu. Filtreleme sayfada yapılır
 * (matchesSearchQuery); bu bileşen yalnız alanı ve sonuç sayısını
 * gösterir.
 */
function ListSearch({
  label,
  value,
  onChange,
  placeholder,
  resultText = '',
  className = ''
}) {
  return (
    <div className={`list-search ${className}`.trim()}>
      <label className="list-search-field">
        <span>{label}</span>

        <span className="list-search-control">
          <input
            type="search"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            autoComplete="off"
          />

          {value && (
            <button
              type="button"
              className="list-search-clear"
              onClick={() => onChange('')}
              aria-label={t('Aramayı temizle')}
              title={t('Aramayı temizle')}
            >
              ×
            </button>
          )}
        </span>
      </label>

      {resultText && (
        <span className="list-search-count">
          {resultText}
        </span>
      )}
    </div>
  )
}

export default ListSearch
