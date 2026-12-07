import { useEffect, useId, useState } from 'react'
import { canDirectDeleteHistory } from '../repositories/authRepo'
import { trashRepo } from '../repositories/trashRepo'
import { formatRupiah } from '../utils/formatters'

function DeleteOrRequestDialog({ item, profile, onClose, onSuccess }) {
  const inputId = useId()
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !submitting) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [submitting, onClose])

  const isOwner = profile?.role === 'owner'
  const canDirectDelete =
    typeof item.directDeleteOverride === 'boolean'
      ? item.directDeleteOverride
      : canDirectDeleteHistory(profile, item.occurredAt)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      if (isOwner && canDirectDelete) {
        await trashRepo.ownerSoftDelete({
          targetType: item.targetType,
          targetId: item.targetId,
          reason: reason.trim() || 'Dihapus langsung oleh Owner',
        })
        onSuccess('Data dipindahkan ke Tong Sampah (otomatis bersih dalam 3 bulan).')
      } else if (canDirectDelete) {
        await trashRepo.staffSoftDeleteRecent({
          targetType: item.targetType,
          targetId: item.targetId,
          reason: reason.trim(),
        })
        onSuccess('Data berhasil dihapus dan dipindahkan ke Tong Sampah.')
      } else {
        await trashRepo.createDeleteRequest({
          targetType: item.targetType,
          targetId: item.targetId,
          targetSummary: item.summary,
          targetAmount: item.amount,
          reason,
        })
        onSuccess('Permintaan hapus terkirim ke Owner untuk ditinjau di tab Data.')
      }
      onClose()
    } catch (err) {
      setError(err.message || 'Gagal memproses permintaan.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Tutup"
        onClick={submitting ? undefined : onClose}
        className="fixed inset-0 bg-abyssal/50 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${inputId}-title`}
        className="relative z-10 w-full max-w-md rounded-lg border border-border-subtle bg-surface p-5 shadow-xl space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-border-subtle pb-3">
          <div>
            <h3 id={`${inputId}-title`} className="text-base font-bold text-abyssal">
              {canDirectDelete
                ? item.isNewMemberTx
                  ? 'Hapus Transaksi & Member'
                  : 'Pindahkan ke Tong Sampah'
                : 'Ajukan Hapus Riwayat'}
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              {item.isMembershipTx
                ? canDirectDelete
                  ? item.isNewMemberTx
                    ? 'Transaksi pendaftaran ini dan data member terkait akan dihapus.'
                    : 'Transaksi perpanjangan akan dihapus dan masa aktif member disesuaikan.'
                  : 'Penghapusan transaksi ini memerlukan persetujuan Owner.'
                : isOwner
                  ? 'Laporan keuangan otomatis menyesuaikan dan data dapat dipulihkan dari Tong Sampah.'
                  : canDirectDelete
                    ? 'Data dipindahkan ke Tong Sampah dan dapat dipulihkan oleh Owner.'
                    : 'Batas hapus langsung 1 jam sudah lewat. Penghapusan harus disetujui Owner.'}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup"
            className="min-h-[34px] min-w-[34px] rounded border border-border-subtle text-sm font-bold text-ink-muted"
          >
            ×
          </button>
        </div>

        <div className="rounded-md border border-border-subtle bg-canvas p-3 text-xs space-y-1">
          <p className="font-semibold text-abyssal">{item.summary}</p>
          {item.amount > 0 ? (
            <p className="font-mono font-bold text-abyssal">{formatRupiah(item.amount)}</p>
          ) : null}
          {item.recordedByName ? (
            <p className="text-ink-muted">Dicatat oleh: {item.recordedByName}</p>
          ) : null}
        </div>

        {error ? (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-signal-danger">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor={inputId} className="block text-xs font-semibold text-abyssal mb-1">
              {canDirectDelete ? 'Catatan Penghapusan (Opsional)' : 'Alasan / Catatan Penghapusan (Wajib)'}
            </label>
            <input
              id={inputId}
              type="text"
              required={!canDirectDelete}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: salah catat jumlah atau input ganda"
              className="w-full min-h-[40px] rounded-md border border-border-subtle bg-surface px-3 text-sm text-abyssal"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[40px] rounded-md border border-border-subtle px-4 text-xs font-semibold text-abyssal"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={`min-h-[40px] rounded-md px-4 text-xs font-semibold text-white disabled:opacity-60 ${
                canDirectDelete
                  ? 'bg-signal-danger hover:opacity-90'
                  : 'bg-brand-primary hover:bg-brand-primary-hover'
              }`}
            >
              {submitting
                ? 'Memproses...'
                : canDirectDelete
                  ? 'Hapus ke Tong Sampah'
                  : 'Kirim Permintaan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/**
 * Unified dialog for soft-deleting history (Owner -> Tong Sampah)
 * or submitting a deletion request with a reason note (Staff -> Owner approval).
 */
export function DeleteOrRequestModal({
  item,
  profile,
  onClose,
  onSuccess,
}) {
  if (!item) return null

  return (
    <DeleteOrRequestDialog
      key={`${item.targetType}-${item.targetId}-${item.occurredAt || ''}`}
      item={item}
      profile={profile}
      onClose={onClose}
      onSuccess={onSuccess}
    />
  )
}
