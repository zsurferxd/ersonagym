import { useId, useState } from 'react'
import { t } from '../utils/i18n'

export function LoginPage({ onSignIn, lang = 'id' }) {
  const usernameId = useId()
  const passwordId = useId()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!username.trim() || !password) {
      setError('Username dan password wajib diisi.')
      return
    }
    setError('')
    setSubmitting(true)
    try {
      await onSignIn(username.trim(), password)
    } catch (err) {
      setError(err.message || 'Gagal masuk. Periksa kembali username dan password.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 flex flex-col items-center gap-4 overflow-y-auto overscroll-y-none bg-canvas px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(1rem+env(safe-area-inset-top))]">
      <main className="mt-auto w-full max-w-md shrink-0">
        <div className="rounded-lg border border-border-subtle bg-surface overflow-hidden shadow-xs">
          <div className="bg-abyssal px-6 py-5 text-white border-b border-abyssal-soft">
            <div className="flex items-center justify-between gap-3">
              <span className="text-lg font-extrabold tracking-[0.16em] uppercase">
                COSTA GYM
              </span>
              <span className="rounded bg-abyssal-soft px-2 py-0.5 font-mono text-[11px] font-medium text-slate-200 border border-white/10">
                ADMIN PORTAL
              </span>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4 p-4 sm:space-y-5 sm:p-6">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-abyssal">
                {t(lang, 'loginTitle')}
              </h1>
              <p className="text-sm text-ink-muted mt-1">{t(lang, 'loginSubtitle')}</p>
            </div>

            {error ? (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-signal-danger"
              >
                {error}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor={usernameId} className="block text-xs font-semibold text-abyssal">
                {t(lang, 'username')}
              </label>
              <input
                id={usernameId}
                type="text"
                name="username"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Username"
                className="w-full min-h-11 rounded-md border border-border-subtle bg-surface px-3 text-base text-abyssal focus:border-brand-primary sm:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-semibold text-abyssal">
                {t(lang, 'password')}
              </label>
              <div className="relative">
                <input
                  id={passwordId}
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full min-h-11 rounded-md border border-border-subtle bg-surface pl-3 pr-12 text-base text-abyssal focus:border-brand-primary sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={t(lang, showPassword ? 'hidePassword' : 'showPassword')}
                  aria-pressed={showPassword}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:text-abyssal"
                >
                  <svg className="h-5 w-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M1.8 10S4.8 4.8 10 4.8 18.2 10 18.2 10 15.2 15.2 10 15.2 1.8 10 1.8 10Z" />
                    <circle cx="10" cy="10" r="2.6" />
                    {showPassword ? <path d="M3 3l14 14" /> : null}
                  </svg>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[46px] rounded-md bg-brand-primary px-4 text-sm font-semibold text-white hover:bg-brand-primary-hover transition-colors disabled:opacity-60"
            >
              {submitting ? t(lang, 'signingIn') : t(lang, 'signIn')}
            </button>
          </form>
        </div>
      </main>

      <footer className="mb-auto shrink-0 text-center text-xs text-ink-muted">
        <p>Sistem Operasional Costa Gym</p>
        <p>
          Dikembangkan oleh{' '}
          <a href="https://ersona.site" className="inline-flex min-h-11 items-center font-semibold text-brand-primary-hover underline hover:text-abyssal">
            ersona.site
          </a>
        </p>
      </footer>
    </div>
  )
}
