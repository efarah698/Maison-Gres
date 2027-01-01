import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { renderTemplate, toWhatsAppNumber, waUrl, type MessageKind } from '../lib/messaging'
import { can, type ReservationFull } from '../lib/types'
import { addDays, errMsg, fmtDate, fmtDateTime, money, resortToday, today } from '../lib/util'
import { groupWork } from '../lib/work'

/** Check in / check out a guest, then send the welcome or goodbye message on WhatsApp in one tap. */
export default function StayPanel({ r }: { r: ReservationFull }) {
  const { me, units, settings, toast, bump } = useApp()
  const edit = can(me?.role, 'edit')
  const [inAt, setInAt] = useState(r.checked_in_at || null)
  const [outAt, setOutAt] = useState(r.checked_out_at || null)
  const [msg, setMsg] = useState<{ kind: MessageKind; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [warn, setWarn] = useState(false)
  const [dirty, setDirty] = useState(false)
  const unit = units.find(u => u.id === r.unit_id)
  const number = r.client?.phone ? toWhatsAppNumber(r.client.phone, settings.country_code || '961') : null
  const t = today()
  // Is the cleaning of this unit finished and approved? Looks a week back, for a check-out that was never cleaned.
  useEffect(() => {
    if (!edit || inAt) return
    const d = resortToday()
    api.listTasks(addDays(d, -6), d).then(l => setDirty(groupWork(l.filter(x => x.unit_id === r.unit_id && x.team === 'housekeeping' && x.frequency !== 'stay')).some(w => !w.approved))).catch(() => {})
  }, [edit, inAt, r.unit_id])
  const warnings = [
    r.check_in > t && `This booking starts ${fmtDate(r.check_in)}, not today.`,
    dirty && 'The cleaning of this unit is not approved yet.',
    r.balance > 0.005 && `${money(r.balance, settings.currency)} is still unpaid.`,
  ].filter(Boolean) as string[]
  if (r.status === 'cancelled') return null

  const compose = (kind: MessageKind) =>
    setMsg({ kind, text: renderTemplate(kind === 'welcome' ? settings.welcome_template : settings.goodbye_template, { ...r, client: r.client }, unit, settings) })

  async function act(patch: { checked_in_at?: string | null; checked_out_at?: string | null }, after?: MessageKind) {
    setBusy(true)
    try {
      await api.setStay(r.id, patch)
      if ('checked_in_at' in patch) setInAt(patch.checked_in_at ?? null)
      if ('checked_out_at' in patch) setOutAt(patch.checked_out_at ?? null)
      bump()
      if (after) { compose(after); toast(after === 'welcome' ? 'Checked in' : 'Checked out') } else setMsg(null)
    } catch (e) { toast(errMsg(e), 'err') } finally { setBusy(false) }
  }
  const checkIn = () => {
    if (warnings.length && !warn) return setWarn(true)
    setWarn(false)
    act({ checked_in_at: new Date().toISOString() }, 'welcome')
  }
  const logSend = () => {
    if (!msg || !number) return
    api.logMessage({ reservation_id: r.id, kind: msg.kind, channel: 'whatsapp_link', to_phone: number, body: msg.text, status: 'opened' }).catch(() => {})
  }

  const state = outAt ? 'out' : inAt ? 'in' : 'none'
  return (
    <div className={`rounded-2xl p-4 border ${state === 'in' ? 'bg-emerald-50 border-emerald-200' : state === 'out' ? 'bg-sand-100 border-sand-200' : 'bg-white border-sand-200'}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          {state === 'none' && <><b>Not checked in yet</b><div className="text-xs text-stone-700/70">Arrival {fmtDate(r.check_in, { weekday: 'short', day: 'numeric', month: 'short' })}</div></>}
          {state === 'in' && <><b className="text-emerald-800">● In house</b><div className="text-xs text-stone-700/70">Checked in {fmtDateTime(inAt!)}</div></>}
          {state === 'out' && <><b>Checked out</b><div className="text-xs text-stone-700/70">{fmtDateTime(outAt!)}</div></>}
        </div>
        {edit && (
          <div className="flex flex-wrap gap-2">
            {state === 'none' && !warn && <button className="btn-accent" disabled={busy} onClick={checkIn}>Check in</button>}
            {state === 'in' && <button className="btn-primary" disabled={busy} onClick={() => act({ checked_out_at: new Date().toISOString() }, 'goodbye')}>Check out</button>}
            {state !== 'none' && !msg && <button className="btn-outline" onClick={() => compose(state === 'in' ? 'welcome' : 'goodbye')}>{state === 'in' ? 'Welcome message' : 'Goodbye message'}</button>}
          </div>
        )}
      </div>

      {warn && state === 'none' && (
        <div className="mt-3 rounded-xl bg-amber-100 text-amber-900 p-3 text-sm space-y-2" role="alert">
          <ul className="list-disc pl-5">{warnings.map(w => <li key={w}>{w}</li>)}</ul>
          <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy} onClick={checkIn}>Check in anyway</button><button className="btn-ghost" onClick={() => setWarn(false)}>Not now</button></div>
        </div>
      )}

      {edit && msg && (
        <div className="mt-3 space-y-2">
          <textarea className="input !text-sm" rows={4} value={msg.text} onChange={e => setMsg({ ...msg, text: e.target.value })} aria-label="Message" />
          {number ? (
            <div className="flex flex-wrap items-center gap-2">
              <a className="btn !bg-[#25D366] !text-white hover:!bg-[#1ebe5b]" href={waUrl(number, msg.text)} target="_blank" rel="noreferrer" onClick={logSend}>
                <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3Z" /></svg>
                Send on WhatsApp
              </a>
              <span className="text-xs text-stone-700/60">to +{number}. WhatsApp opens with the text ready; tap Send.</span>
              <button className="btn-ghost !min-h-0 !py-1 text-xs ml-auto" onClick={() => setMsg(null)}>Skip</button>
            </div>
          ) : <p className="text-sm text-red-700">No valid phone number for this client. Add one in Clients, then press "{msg.kind === 'welcome' ? 'Welcome' : 'Goodbye'} message".</p>}
        </div>
      )}

      {edit && state !== 'none' && !msg && (
        <button className="text-xs text-stone-700/60 underline mt-2" disabled={busy}
          onClick={() => confirm(state === 'out' ? 'Undo check-out?' : 'Undo check-in?') && act(state === 'out' ? { checked_out_at: null } : { checked_in_at: null })}>
          Undo {state === 'out' ? 'check-out' : 'check-in'}
        </button>
      )}
    </div>
  )
}
