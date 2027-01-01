import { useEffect, useRef, useState } from 'react'
import { useApp } from '../lib/app'
import { loadReader, readBarcode, readPhoto } from '../lib/barcode'
import { L, type Lang } from '../lib/lang'

type State = 'starting' | 'on' | 'denied' | 'failed'

/**
 * Live barcode camera. It stays on screen, and the stream stays open, while "paused": an iPhone may ask for permission
 * again each time a Home Screen app opens the camera, and can show a black picture after many restarts.
 * Whenever it doesn't work, a photo with the phone's own camera does the same job.
 */
export default function Camera({ paused, lang, onCode }: { paused: boolean; lang: Lang; onCode(code: string): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const video = useRef<HTMLVideoElement>(null)
  const live = useRef({ paused, onCode })
  live.current = { paused, onCode }
  const track = useRef<MediaStreamTrack | null>(null)
  const [state, setState] = useState<State>('starting')
  const [torch, setTorch] = useState<boolean | null>(null) // null = this phone has no light we can use
  const [reading, setReading] = useState(false)
  const [round, setRound] = useState(0)

  useEffect(() => {
    let gone = false, stream: MediaStream | null = null, timer = 0, watchdog = 0
    const canvas = document.createElement('canvas')
    let before = '', last = '', lastSeen = 0
    const stop = () => { clearTimeout(timer); clearTimeout(watchdog); stream?.getTracks().forEach(t => t.stop()); stream = null; track.current = null; setTorch(null) }
    const look = async () => {
      const v = video.current
      if (gone || !stream || !v) return
      const mine = stream
      if (!live.current.paused && v.readyState >= 2 && v.videoWidth) {
        // Read only what the person sees in the frame
        const shape = v.clientWidth / v.clientHeight || 4 / 3
        const w = Math.min(v.videoWidth, v.videoHeight * shape), h = w / shape, k = Math.min(1, 1280 / w)
        canvas.width = Math.round(w * k); canvas.height = Math.round(h * k)
        const c = canvas.getContext('2d', { willReadFrequently: true })!
        c.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, canvas.width, canvas.height)
        try {
          const code = await readBarcode(c.getImageData(0, 0, canvas.width, canvas.height))
          if (gone || stream !== mine) return
          const now = Date.now(), held = code === last && now - lastSeen < 1500 // the bottle that was just scanned is still in front of the camera
          if (held) lastSeen = now
          if (code && code === before && !held && !live.current.paused) { last = code; lastSeen = now; before = ''; live.current.onCode(code) } // twice the same, to be sure
          else before = code ?? ''
        } catch { if (!gone) { stop(); setState('failed') } return }
      } else if (live.current.paused) lastSeen = Date.now()
      timer = window.setTimeout(look, 80)
    }
    const start = async () => {
      if (gone || stream || document.visibilityState !== 'visible') return
      setState('starting')
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera')
        const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        if (gone || stream || document.visibilityState !== 'visible') { got.getTracks().forEach(t => t.stop()); return }
        stream = got
        const t = got.getVideoTracks()[0]
        track.current = t
        if ((t.getCapabilities?.() as { torch?: boolean } | undefined)?.torch) setTorch(false)
        const v = video.current!
        const failed = () => { if (!gone && stream === got) { stop(); setState('failed') } }
        t.onended = failed
        v.onplaying = () => { if (!gone && stream === got) { clearTimeout(watchdog); setState('on') } }
        watchdog = window.setTimeout(failed, 7000)
        v.srcObject = got
        v.play().catch(() => { /* the watchdog decides */ })
        await loadReader()
        look()
      } catch (e) {
        if (gone) return
        stop(); setState((e as Error)?.name === 'NotAllowedError' ? 'denied' : 'failed')
      }
    }
    const seen = () => { if (document.visibilityState === 'visible') start(); else stop() }
    start()
    document.addEventListener('visibilitychange', seen)
    return () => { gone = true; stop(); document.removeEventListener('visibilitychange', seen) }
  }, [round])

  const light = () => { const on = !torch; track.current?.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] }).then(() => setTorch(on)).catch(() => setTorch(null)) }
  const photo = async (f?: File) => {
    if (!f) return
    setReading(true)
    try { const code = await readPhoto(f); if (code) onCode(code); else toast(s.noCode, 'err') } catch { toast(s.badPhoto, 'err') } finally { setReading(false) }
  }
  const broken = state === 'denied' || state === 'failed'
  return (
    <div>
      <div className={`relative w-full rounded-2xl overflow-hidden bg-stone-900 ${broken ? 'hidden' : paused ? 'h-24' : 'h-52'}`}>
        <video ref={video} className="absolute inset-0 w-full h-full object-cover" muted playsInline autoPlay aria-label={s.aimCode} />
        {paused ? <div className="absolute inset-0 bg-stone-900/60" /> : <>
          <div className="absolute inset-x-8 inset-y-10 border-2 border-white/80 rounded-xl pointer-events-none" />
          <p className="absolute bottom-0 inset-x-0 text-center text-white text-sm py-2 bg-gradient-to-t from-stone-900/80">{state === 'on' ? s.aimCode : s.camStarting}</p>
          {torch !== null && <button type="button" aria-pressed={torch} className={`absolute top-2 end-2 rounded-full px-3 min-h-[40px] text-sm ${torch ? 'bg-white text-stone-900' : 'bg-stone-900/60 text-white'}`} onClick={light}>{s.light}</button>}
        </>}
      </div>
      {broken && !paused && <div className="rounded-xl bg-amber-100 text-amber-900 p-3 space-y-3 text-sm">
        <p>{s[state === 'denied' ? 'camDenied' : 'camFailed']}</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="btn-accent cursor-pointer">{reading ? '…' : s.photoCode}<input type="file" accept="image/*" capture="environment" className="sr-only" disabled={reading} onChange={e => { photo(e.target.files?.[0]); e.target.value = '' }} /></label>
          <button type="button" className="btn-outline" onClick={() => setRound(round + 1)}>{s.again}</button>
        </div>
      </div>}
    </div>
  )
}
