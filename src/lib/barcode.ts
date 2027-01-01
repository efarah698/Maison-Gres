import type { ReaderOptions } from 'zxing-wasm/reader'

/**
 * Safari on iPhone has no barcode reader of its own, so the app brings one (zxing, about 1 MB).
 * It is served from our own site, downloaded the first time someone scans, and then kept on the phone.
 * Pictures are read on the phone and never leave it.
 */
// Product barcodes only. Bottles also carry QR codes and tax stamps, which are different on every bottle.
const FORMATS: ReaderOptions['formats'] = ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'ITF14']
let reader: Promise<typeof import('zxing-wasm/reader')> | null = null
export const loadReader = () => reader ??= (async () => {
  const [lib, wasm] = await Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')])
  lib.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => path.endsWith('.wasm') ? wasm.default : prefix + path } })
  return lib
})().catch(e => { reader = null; throw e })

export async function readBarcode(img: ImageData, hard = false): Promise<string | null> {
  const lib = await loadReader()
  const found = await lib.readBarcodes(img, { formats: FORMATS, tryHarder: hard, tryRotate: true, tryInvert: false, tryDownscale: hard, maxNumberOfSymbols: 1 })
  return found.length ? cleanCode(found[0].text) : null
}

/** Digits only. A 12-digit American code is the same as the 13-digit one with a 0 in front; both must find the same item. null = not a product barcode. */
export function cleanCode(text: string): string | null {
  const d = text.replace(/[\s-]/g, '')
  if (!/^\d{8,14}$/.test(d)) return null
  const code = d.length === 12 ? `0${d}` : d
  if (code.length < 13) return code.length === 8 ? code : null
  // The last digit checks the others, so a typing mistake is caught
  const sum = [...code].reverse().reduce((n, c, i) => n + Number(c) * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0 ? code : null
}

/** Shops print 2… codes on what they weigh: the price or weight is inside, so the number is different every time. */
export const isShopLabel = (code: string) => code.length === 13 && /^(2|02)/.test(code)

/** A photo taken with the phone's own camera, for when the live camera doesn't start. */
export async function readPhoto(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    for (const max of [1600, 2600]) {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
      const x = c.getContext('2d')!
      x.drawImage(img, 0, 0, c.width, c.height)
      const code = await readBarcode(x.getImageData(0, 0, c.width, c.height), true)
      if (code) return code
    }
    return null
  } finally { URL.revokeObjectURL(url) }
}
