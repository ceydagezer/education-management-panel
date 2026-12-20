import '../styles/AsyncState.css'
import { t } from '../i18n'

export function LoadingState({
  text = t('Yükleniyor...')
}) {
  return (
    <div
      className="async-state"
      role="status"
      aria-live="polite"
    >
      <div className="async-spinner" />
      <p>{text}</p>
    </div>
  )
}

export function ErrorState({
  title = t('Bir hata oluştu'),
  message = t('İşlem tamamlanamadı.'),
  onRetry
}) {
  return (
    <div
      className="async-state async-error-state"
      role="alert"
    >
      <div className="async-state-icon">!</div>
      <h3>{title}</h3>
      <p>{message}</p>

      {typeof onRetry === 'function' && (
        <button
          type="button"
          className="async-retry-button"
          onClick={onRetry}
        >
          {t('Tekrar Dene')}
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  title = t('Henüz kayıt bulunmuyor'),
  message = t('Yeni bir kayıt ekleyerek başlayabilirsiniz.'),
  actionText,
  onAction
}) {
  return (
    <div className="async-state async-empty-state">
      <div className="async-state-icon">—</div>
      <h3>{title}</h3>
      <p>{message}</p>

      {actionText &&
        typeof onAction === 'function' && (
          <button
            type="button"
            className="async-action-button"
            onClick={onAction}
          >
            {actionText}
          </button>
        )}
    </div>
  )
}

export function LoadingButton({
  loading = false,
  loadingText = t('İşleniyor...'),
  disabled,
  children,
  className = '',
  ...buttonProps
}) {
  return (
    <button
      {...buttonProps}
      className={`async-loading-button ${className}`.trim()}
      disabled={loading || disabled}
      aria-busy={loading}
    >
      {loading && (
        <span className="async-button-spinner" />
      )}

      <span>
        {loading ? loadingText : children}
      </span>
    </button>
  )
}
