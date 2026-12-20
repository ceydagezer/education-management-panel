import PreferenceControls from './PreferenceControls'
import { t } from '../i18n'

function Login({
  email,
  password,
  setEmail,
  setPassword,
  handleLogin,
  loginError,
  loginLoading
}) {
  return (
    <div className="login-page">
      <div className="login-card">
        <PreferenceControls variant="compact" />

        <div className="login-brand">
          <div className="login-brand-text">
            <h1>
              {t('Eğitim Yönetim Paneli')}
            </h1>

            <p>
              {t('Yönetim paneline giriş yapınız.')}
            </p>
          </div>
        </div>

        <form
          onSubmit={handleLogin}
          className="login-form"
        >
          <label htmlFor="login-email">
            {t('E-posta')}
          </label>

          <input
            id="login-email"
            type="email"
            placeholder={t('ornek@kurum.com')}
            value={email}
            onChange={(event) =>
              setEmail(event.target.value)
            }
            autoComplete="email"
            required
            disabled={loginLoading}
          />

          <label htmlFor="login-password">
            {t('Şifre')}
          </label>

          <input
            id="login-password"
            type="password"
            placeholder={t('Şifrenizi giriniz')}
            value={password}
            onChange={(event) =>
              setPassword(event.target.value)
            }
            autoComplete="current-password"
            required
            disabled={loginLoading}
          />

          {loginError && (
            <div
              className="login-error"
              role="alert"
              aria-live="polite"
            >
              {loginError}
            </div>
          )}

          <button
            type="submit"
            disabled={loginLoading}
          >
            {loginLoading
              ? t('Giriş yapılıyor...')
              : t('Giriş Yap')}
          </button>
        </form>

        <span className="login-authorized-note">
          {t('Bu panel yalnızca yetkili kullanıcılar içindir.')}
        </span>
      </div>
    </div>
  )
}

export default Login