import { useEffect, useId, useRef } from 'react'
import { t } from '../i18n'
import '../styles/modal.css'

/*
 * Sayfa formlarının açıldığı ortak pencere.
 *
 * Esc, arka plana tıklama ve × düğmesi onClose çağırır; kayıt sürerken
 * closeDisabled ile kapatma engellenir. Kaydedilmemiş değişiklik
 * kontrolü gerekiyorsa onClose içinde yapılır (pencere kendisi
 * formu sıfırlamaz).
 *
 * size: "medium" (varsayılan) | "large"
 */
function FormModal({
  eyebrow,
  title,
  description,
  onClose,
  closeDisabled = false,
  size = 'medium',
  className = '',
  children
}) {
  const titleId = useId()
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !closeDisabled
      ) {
        onCloseRef.current?.()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [closeDisabled])

  // Pencere açıkken arkadaki sayfa kaymasın
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [])

  return (
    <div
      className="form-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          !closeDisabled
        ) {
          onClose?.()
        }
      }}
    >
      <div
        className={`form-modal form-modal-${size} ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="form-modal-heading">
          <div>
            {eyebrow && <span>{eyebrow}</span>}
            <h2 id={titleId}>{title}</h2>
            {description && <p>{description}</p>}
          </div>

          <button
            type="button"
            className="form-modal-close"
            onClick={onClose}
            disabled={closeDisabled}
            aria-label={t('Pencereyi kapat')}
          >
            ×
          </button>
        </div>

        <div className="form-modal-body">
          {children}
        </div>
      </div>
    </div>
  )
}

export default FormModal
