/**
 * Converts an uploaded image File (JPG/PNG/etc.) into a compressed WebP Data URL
 * using an offscreen HTML5 Canvas prior to uploading to Cloudflare R2.
 */
export function convertImageToWebP(file, maxWidth = 960, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('File harus berupa gambar.'))
      return
    }

    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'))
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1
        const width = Math.round(img.width * scale)
        const height = Math.round(img.height * scale)

        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, width, height)

        const webpDataUrl = canvas.toDataURL('image/webp', quality)
        if (!webpDataUrl.startsWith('data:image/webp')) {
          reject(new Error('Browser ini tidak mendukung ekspor WebP.'))
          return
        }
        resolve(webpDataUrl)
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}
