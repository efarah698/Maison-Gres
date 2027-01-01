import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { shrinkPhoto } from '../lib/photo'
import { errMsg } from '../lib/util'

const NAME_KEY = 'mg-staff-name'

/** On a shared phone staff type their name; it is remembered. On a personal login it is always ''. */
export function useStaffName() {
  const { me } = useApp()
  const shared = !!me?.shared_login
  const [name, set] = useState(() => { try { return localStorage.getItem(NAME_KEY) ?? '' } catch { return '' } })
  const setName = (v: string) => { set(v); try { localStorage.setItem(NAME_KEY, v.trim()) } catch { /* private mode */ } }
  return { shared, name: shared ? name.trim() : '', missing: shared && !name.trim(), field: (lang: Lang) => shared ? <label className="block"><span className="label">{L[lang].yourName}</span><input className="input" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label> : null }
}

/** Runs an action once, shows the error, and keeps the buttons off meanwhile. */
export function useAction() {
  const { toast } = useApp()
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<void>, done: () => void) => { setBusy(true); try { await f(); done() } catch (e) { toast(errMsg(e), 'err') } finally { setBusy(false) } }
  return { busy, run }
}

export function PhotoInput({ photo, onPhoto, must, lang, library }: { photo: Blob | null; onPhoto(b: Blob): void; must?: boolean; lang: Lang; /** Also allow a photo taken earlier. */ library?: boolean }) {
  const { toast } = useApp()
  const s = L[lang]
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { if (!photo) return setUrl(null); const u = URL.createObjectURL(photo); setUrl(u); return () => URL.revokeObjectURL(u) }, [photo])
  return <>
    {url && <img src={url} alt="" className="w-full max-h-64 object-contain rounded-xl bg-sand-100" />}
    <label className={`${must && !photo ? 'btn-accent' : 'btn-outline'} w-full cursor-pointer`}>
      {photo ? s.retake : must ? s.takePhoto : s.addPhoto}
      <input type="file" accept="image/*" capture={library ? undefined : 'environment'} className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) shrinkPhoto(f).then(onPhoto).catch(() => toast(s.badPhoto, 'err')) }} />
    </label>
  </>
}

export function TaskPhoto({ path, lang, load = api.taskPhotoUrl }: { path: string | null; lang: Lang; load?(path: string): Promise<string | null> }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => { if (path) load(path).then(setUrl).catch(() => setUrl(null)) }, [path, load])
  if (!path) return null
  return url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={L[lang].openPhoto} className="w-full max-h-80 object-contain rounded-xl bg-sand-100" /></a>
    : <p className="text-sm text-stone-700/60">{url === undefined ? '…' : L[lang].photoGone}</p>
}

/** A reason box with a send button, used wherever something is refused. */
export function Reason({ label, send, busy, lang, onSend, onCancel }: { label: string; send: string; busy: boolean; lang: Lang; onSend(text: string): void; onCancel(): void }) {
  const [text, setText] = useState('')
  return (
    <form className="space-y-2 rounded-xl bg-sand-100 p-3" onSubmit={e => { e.preventDefault(); if (text.trim()) onSend(text.trim()) }}>
      <label className="block"><span className="label">{label}</span><textarea className="input" dir="auto" rows={2} maxLength={300} autoFocus value={text} onChange={e => setText(e.target.value)} /></label>
      <div className="flex gap-2"><button className="btn-primary flex-1" disabled={busy || !text.trim()}>{send}</button><button type="button" className="btn-ghost" onClick={onCancel}>{L[lang].cancel}</button></div>
    </form>
  )
}
export const Box = ({ title, hint, action, tone = '', children }: { title: ReactNode; hint?: string; action?: ReactNode; tone?: string; children: ReactNode }) => (
  <section className={`card p-4 mb-4 ${tone}`}>
    <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold">{title}</h2>{action}</div>
    {hint && <p className="text-sm text-stone-700/70">{hint}</p>}
    {children}
  </section>
)
