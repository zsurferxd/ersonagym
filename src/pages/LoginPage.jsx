import { useId, useState } from 'react'
import { t } from '../utils/i18n'

export function LoginPage({ onSignIn, lang, onToggleLang }) {
  const usernameId = useId()
  const passwordId = useId()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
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
    <div className="min-h-screen bg-canvas flex flex-col justify-between px-4 py-8">
      <div className="flex justify-end max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onToggleLang}
          className="min-h-[36px] rounded border border-border-subtle bg-surface px-3 text-xs font-semibold text-ink-muted hover:text-abyssal hover:bg-surface-muted transition-colors"
        >
          {lang === 'id' ? 'Bahasa: ID' : 'Language: EN'}
        </button>
      </div>

      <main className="w-full max-w-md mx-auto">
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

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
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
                autoFocus
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="owner / kasir"
                className="w-full min-h-[44px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal focus:border-brand-primary focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor={passwordId} className="block text-xs font-semibold text-abyssal">
                {t(lang, 'password')}
              </label>
              <input
                id={passwordId}
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password"
                className="w-full min-h-[44px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal focus:border-brand-primary focus:outline-none"
              />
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

      <footer className="max-w-md w-full mx-auto text-center text-xs text-ink-muted">
        Costa Gym Operations System
      </footer>
    </div>
  )
}
