import { useCallback, useEffect, useState } from 'react'
import { MemberCard } from '../components/MemberCard'
import { memberRepo } from '../repositories/memberRepo'

export function PublicMemberCardPage({ cardToken }) {
  const [member, setMember] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadCard = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await memberRepo.getPublicCardByToken(cardToken)
      setMember(data)
    } catch (err) {
      setError(err.message || 'Gagal memuat kartu member.')
    } finally {
      setLoading(false)
    }
  }, [cardToken])

  useEffect(() => {
    let active = true
    memberRepo
      .getPublicCardByToken(cardToken)
      .then((data) => {
        if (!active) return
        setMember(data)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setError(err.message || 'Gagal memuat kartu member.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [cardToken])

  return (
    <main className="min-h-dvh bg-canvas flex flex-col items-center justify-center px-3 py-5 sm:px-4 sm:py-8">
      <div className="w-full max-w-[360px]">
        {loading ? (
          <div className="rounded-lg border border-border-subtle bg-surface p-8 text-center text-sm font-medium text-ink-muted">
            Memuat kartu member Costa Gym...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-border-subtle bg-surface p-6 text-center space-y-3">
            <h1 className="text-base font-bold text-abyssal">COSTA GYM</h1>
            <p className="text-sm text-signal-danger">{error}</p>
            <button
              type="button"
              onClick={loadCard}
              className="min-h-[44px] rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover"
            >
              Coba Lagi
            </button>
          </div>
        ) : !member ? (
          <div className="rounded-lg border border-border-subtle bg-surface p-6 text-center space-y-2">
            <h1 className="text-base font-bold tracking-[0.14em] uppercase text-abyssal">
              COSTA GYM
            </h1>
            <p className="text-sm font-semibold text-abyssal">Kartu Member Tidak Ditemukan</p>
            <p className="text-xs text-ink-muted">
              Periksa kembali tautan kartu member Anda atau hubungi meja resepsionis Costa Gym.
            </p>
          </div>
        ) : (
          <MemberCard member={member} lang="id" />
        )}
      </div>
    </main>
  )
}
