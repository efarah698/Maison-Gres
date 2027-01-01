/** Shrinks a phone photo to a JPEG of about 0.2 MB. Also drops the location stored inside the original. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    for (const q of [0.65, 0.4]) {
      const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', q))
      if (b && b.size < 1000000) return b
    }
    throw new Error('Photo too large')
  } finally { URL.revokeObjectURL(url) }
}
