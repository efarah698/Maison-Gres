import { useEffect, useState } from 'react'

type BIPEvent = Event & { prompt(): Promise<void> }
const KEY = 'mg-install-hint-dismissed'
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** On a phone browser tab (not installed yet), explain how to install the app to the home screen. */
export default function InstallHint() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
  const mobile = /android|iphone|ipad|ipod/i.test(navigator.userAgent)
  const [hidden, setHidden] = useState(read)
  const [evt, setEvt] = useState<BIPEvent | null>(null)
  useEffect(() => {
    const h = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent) }
    window.addEventListener('beforeinstallprompt', h)
    return () => window.removeEventListener('beforeinstallprompt', h)
  }, [])
  if (standalone || !mobile || hidden) return null
  const close = () => { setHidden(true); try { localStorage.setItem(KEY, '1') } catch { /* private mode */ } }
  return (
    <div className="no-print md:hidden mx-4 mt-3 rounded-2xl bg-white border border-sand-200 p-3 flex items-center gap-3 text-sm shadow-sm">
      <img src="icon-192.png" alt="" className="w-10 h-10 rounded-xl" />
      <div className="flex-1 leading-snug">
        <b>Install Maison Gres</b>
        <div className="text-stone-700/70 text-xs">
          {ios ? <>In Safari tap <b>Share</b> ⬆︎ then <b>Add to Home Screen</b>.</> : evt ? 'Full screen, own icon, opens like an app.' : <>Tap <b>⋮</b> then <b>Install app</b>.</>}
        </div>
      </div>
      {evt && <button className="btn-primary !px-3" onClick={async () => { await evt.prompt(); setEvt(null) }}>Install</button>}
      <button className="btn-ghost !px-2 text-lg" onClick={close} aria-label="Dismiss">×</button>
    </div>
  )
}
