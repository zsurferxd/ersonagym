import { useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { convertImageToWebP } from '../utils/imageConverter'

export default function QrisProofUpload({ value, onChange, inputId = 'qris-upload' }) {
  const [converting, setConverting] = useState(false)
  const [error, setError] = useState('')

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')
    setConverting(true)
    try {
      const webpUrl = await convertImageToWebP(file)
      onChange(webpUrl)
    } catch (err) {
      setError(err.message || 'Gagal memproses gambar.')
    } finally {
      setConverting(false)
    }
  }

  return (
    <div className="rounded-lg border border-[#E4E4E7] bg-[#FBFBFA] p-3">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-medium text-[#121512]">
          Bukti Pembayaran QRIS
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-xs font-medium text-[#52525B] hover:text-[#121512]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Hapus
          </button>
        )}
      </div>

      {value ? (
        <div className="mt-2 flex items-center gap-3">
          <img
            src={value}
            alt="Bukti transfer QRIS"
            className="h-16 w-16 rounded-md border border-[#E4E4E7] object-cover"
          />
          <span className="text-xs text-[#52525B]">Foto bukti tersimpan</span>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className="mt-2 flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#D4D4D8] bg-white px-3 text-xs font-medium text-[#52525B] hover:border-[#A84805] hover:text-[#121512]"
        >
          <ImagePlus className="h-4 w-4 text-[#A84805]" aria-hidden="true" />
          <span>{converting ? 'Memproses foto...' : 'Unggah Foto Bukti QRIS'}</span>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      )}

      {error && <p className="mt-1.5 text-xs text-red-700">{error}</p>}
    </div>
  )
}
