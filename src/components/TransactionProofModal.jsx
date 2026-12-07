import { useEffect, useId, useRef, useState } from 'react'
import { posRepo } from '../repositories/posRepo'
import { t } from '../utils/i18n'
import { useHistoryBack } from '../utils/useHistoryBack'
import { QrisProofUpload } from './QrisProofUpload'
import { QrisProofViewer } from './QrisProofViewer'

export function TransactionProofModal({ transaction, lang, onClose, onRefresh }) {
  const titleId = useId()
  const dialogRef = useRef(null)
  const [proof, setProof] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const title = `${t(lang, 'qrisModalTitle')} (${transaction.receiptNo})`

  useHistoryBack(true, onClose, 'transaction-proof')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return undefined
    dialog.showModal()
    return () => dialog.close()
  }, [])

  const handleSave = async (event) => {
    event.preventDefault()
    if (saving || !proof) return
    setSaving(true)
    setError('')
    try {
      await posRepo.attachQrisProof(transaction.id, proof)
    } catch (err) {
      setError(err.message || 'Gagal mengunggah bukti pembayaran.')
      setSaving(false)
      return
    }
    onClose()
    await onRefresh()
  }

  if (transaction.qrisProofUrl) {
    return <QrisProofViewer src={transaction.qrisProofUrl} title={title} onClose={onClose} />
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!saving) onClose()
      }}
      onClick={(event) => {
        if (!saving && event.target === event.currentTarget) onClose()
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-lg border border-border-subtle bg-surface p-0 text-abyssal shadow-xl backdrop:bg-abyssal/50"
    >
      <div className="space-y-4 p-4 sm:p-5">
        <h3 id={titleId} className="border-b border-border-subtle pb-3 text-base font-bold">
          {title}
        </h3>
        <form onSubmit={handleSave} className="space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <QrisProofUpload
              label={t(lang, 'uploadQrisPhoto')}
              value={proof}
              onChange={setProof}
              lang={lang}
              idPrefix="modal-tx-qris"
            />
            {error ? <p role="alert" className="text-xs font-medium text-signal-danger">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-11 rounded-md border border-border-subtle px-4 text-xs font-semibold hover:bg-surface-muted disabled:opacity-60"
              >
                {t(lang, 'cancel')}
              </button>
              <button
                type="submit"
                disabled={!proof}
                className="min-h-11 rounded-md bg-brand-primary px-4 text-xs font-semibold text-white hover:bg-brand-primary-hover disabled:opacity-60"
              >
                {saving ? t(lang, 'saving') : t(lang, 'saveProof')}
              </button>
            </div>
          </fieldset>
        </form>
      </div>
    </dialog>
  )
}
