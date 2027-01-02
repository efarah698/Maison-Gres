import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { pushState, turnOnPush, type PushState } from '../lib/push'
import type { Alert } from '../lib/types'
import { can } from '../lib/types'
import { errMsg, fmtDateTime } from '../lib/util'
import BookingById from './BookingById'
import { Empty, Modal } from './ui'

const PUSH_TEXT: Record<PushState, string> = {
  on: 'Alerts are on for this phone.', off: 'Get these alerts on this phone, even when the app is closed.',
  blocked: 'Alerts are blocked. Open your phone settings, find this app or browser, and allow notifications.',
  install: 'To get alerts on an iPhone: in Safari tap Share, then "Add to Home Screen". Open the app from there and come back here.',
  none: 'Phone alerts are not available here. New alerts still show on this bell.',
}

/** Bell with what happened: work to check, approvals, problems, payments collected. */
export default function Alerts() {
  const { me, toast, bump } = useApp()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const boss = can(me?.role, 'edit')
  const booking = boss ? params.get('booking') : null // also how a phone alert opens a booking
  const [list, setList] = useState<Alert[]>([])
  const [open, setOpen] = useState(false)
  const [push, setPush] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { api.listAlerts().then(setList).catch(() => {}) }, [])
  useEffect(() => {
    load(); pushState().then(setPush).catch(() => setPush('none'))
    const again = () => { if (document.visibilityState === 'visible') load() }
    const tick = setInterval(again, 45000)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', again) }
  }, [load])
  const unread = list.filter(a => !a.read_at).length
  // Mark as read on closing, so the new ones stay highlighted while the list is open
  const close = () => { setOpen(false); if (unread) api.readAlerts().then(load).catch(() => {}) }
  const go = (a: Alert) => { close(); nav(a.ref.startsWith('laundry|linen|') ? '/office/laundry?view=linen' : /^(stock|laundry)\|/.test(a.ref) ? `/office/${a.ref.split('|')[0]}` : a.ref.startsWith('money|') && boss ? `/?booking=${a.ref.slice(6)}` : boss ? '/staff' : '/') }
  async function turnOn() {
    setBusy(true)
    try { await turnOnPush(); setPush('on'); toast('Alerts are on') } catch (e) { toast(errMsg(e), 'err'); pushState().then(setPush) } finally { setBusy(false) }
  }
  return <>
    {booking && <div className="text-stone-900"><BookingById key={booking} id={booking} on={params.get('on')} onClose={() => setParams({}, { replace: true })} /></div>}
    <button className="relative grid place-items-center w-11 h-11 rounded-full hover:bg-white/10" onClick={() => { load(); bump(); setOpen(true) }} aria-label={`Alerts, ${unread} new`}>
      <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0" /></svg>
      {unread > 0 && <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-clay-500 text-white text-[11px] font-semibold">{unread > 9 ? '9+' : unread}</span>}
    </button>
    {open && (
      <div className="text-stone-900"><Modal title="Alerts" onClose={close}>
        {push && <div className={`rounded-xl p-3 mb-4 text-sm flex flex-wrap items-center justify-between gap-2 ${push === 'on' ? 'bg-emerald-50' : 'bg-sand-100'}`}><span className="flex-1 min-w-[12rem]">{PUSH_TEXT[push]}</span>{push === 'off' && <button className="btn-accent" disabled={busy} onClick={turnOn}>Turn on</button>}</div>}
        {list.length === 0 ? <Empty>No alerts yet.</Empty> : (
          <ul className="divide-y divide-sand-200 text-sm">{list.map(a => (
            <li key={a.id}><button className="w-full text-start py-3 flex gap-3" onClick={() => go(a)}><i className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${a.read_at ? 'bg-transparent' : 'bg-clay-500'}`} />
              <div className="min-w-0"><div className={a.read_at ? '' : 'font-semibold'}>{a.title}</div><div dir="auto" className="text-stone-700/80 break-words">{a.body}</div><div className="text-xs text-stone-700/60">{fmtDateTime(a.created_at)}</div></div></button></li>
          ))}</ul>
        )}
      </Modal></div>
    )}
  </>
}
