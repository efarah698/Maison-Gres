import { useState } from 'react'
import { useApp } from '../lib/app'
import { isFull, useBookings } from '../lib/useBookings'
import { can, type ReservationFull } from '../lib/types'
import { addDays, fmtDate, fmtDateLong, money, overlaps, stayPrice, today } from '../lib/util'
import ReservationForm from './ReservationForm'
import ReservationDetail from './ReservationDetail'

type Show = 'all' | 'free' | 'booked'

/** Pick a date (and optionally a number of nights) and see which units are free and which are reserved. */
export default function DateAvailability() {
  const { units, rates, settings, me, bump } = useApp()
  const money_ = can(me?.role, 'finance')
  const edit = can(me?.role, 'edit')
  const t = today()
  const [day, setDay] = useState(t)
  const [n, setN] = useState(1)
  const [show, setShow] = useState<Show>('all')
  const [book, setBook] = useState<number | null>(null)
  const [open, setOpen] = useState<ReservationFull | null>(null)
  const [editing, setEditing] = useState<ReservationFull | null>(null)
  const end = addDays(day, n) // exclusive, like check_out
  const { rows, full, loading } = useBookings(day, end)
  const stay = { check_in: day, check_out: end }

  const list = units.filter(u => u.active).map(u => {
    const hits = rows.filter(r => r.unit_id === u.id && overlaps(r, stay)).sort((a, b) => a.check_in.localeCompare(b.check_in))
    return { u, hits }
  })
  const freeCount = list.filter(x => !x.hits.length).length
  const shown = list.filter(x => show === 'all' || (show === 'free' ? !x.hits.length : x.hits.length > 0))
  const who = (r: (typeof rows)[number]) => (isFull(r) ? r.client?.full_name : 'Booked') || 'Guest'
  const chip = (label: string, v: string) => (
    <button type="button" key={label} onClick={() => setDay(v)} className={`rounded-full px-3 py-1 text-xs ${day === v ? 'bg-stone-800 text-sand-50' : 'bg-sand-100 hover:bg-sand-200'}`}>{label}</button>
  )

  return (
    <div className="card p-4 mb-5">
      <div className="text-xs uppercase tracking-wide text-clay-600 font-semibold mb-3">Check a date</div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block"><span className="label">Date</span>
          <input type="date" className="input !w-auto" value={day} onChange={e => e.target.value && setDay(e.target.value)} /></label>
        <label className="block"><span className="label">Nights</span>
          <select className="input !w-auto" value={n} onChange={e => setN(Number(e.target.value))}>
            {Array.from({ length: 14 }, (_, i) => i + 1).map(k => <option key={k} value={k}>{k}</option>)}
          </select></label>
        <div className="flex flex-wrap gap-1 pb-1">{chip('Today', t)}{chip('Tomorrow', addDays(t, 1))}{chip('This Saturday', addDays(t, (6 - new Date().getDay() + 7) % 7))}</div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mt-4 mb-2">
        <p className="text-sm">
          <b>{fmtDateLong(day)}</b>{n > 1 && <> to {fmtDateLong(end)} ({n} nights)</>}:{' '}
          {loading ? '…' : <><span className="text-emerald-700 font-semibold">{freeCount} available</span> · <span className="font-semibold">{list.length - freeCount} reserved</span></>}
        </p>
        <div className="flex gap-1 text-xs">
          {([['all', 'All'], ['free', 'Available'], ['booked', 'Reserved']] as [Show, string][]).map(([k, l]) => (
            <button type="button" key={k} onClick={() => setShow(k)} className={`rounded-lg px-2.5 py-1 ${show === k ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{l}</button>
          ))}
        </div>
      </div>

      <ul className="divide-y divide-sand-200">
        {shown.map(({ u, hits }) => (
          <li key={u.id} className="flex items-center justify-between gap-3 py-2.5 min-h-[52px]">
            <div className="text-sm min-w-0">
              <b>{u.name}</b>
              {hits.length === 0 ? <span className="block text-xs text-stone-700/60">Free{n > 1 ? ' for all nights' : ''}{money_ && (() => {
                const p = stayPrice(u, rates, day, end, 0, 0)
                return ` · ${n > 1 ? `${money(p.total, settings.currency)} total` : `${money(p.total, settings.currency)}/night`}${p.groups.some(g => g.label) ? ` (${p.groups.find(g => g.label)?.label})` : ''}`
              })()}</span> : hits.map(r => (
                <button type="button" key={r.id} disabled={!isFull(r)} onClick={() => isFull(r) && setOpen(r)}
                  className="block text-left text-xs text-stone-700/80 disabled:cursor-default">
                  {who(r)}: {fmtDate(r.check_in)} → {fmtDate(r.check_out)}{r.status === 'tentative' && <span className="text-blue-700"> · on hold</span>}
                </button>
              ))}
            </div>
            {hits.length === 0
              ? (edit ? <button type="button" className="badge bg-emerald-100 text-emerald-800 shrink-0" onClick={() => setBook(u.id)}>Available · Book →</button>
                : <span className="badge bg-emerald-100 text-emerald-800 shrink-0">Available</span>)
              : <span className={`badge shrink-0 ${hits.every(r => r.status === 'tentative') ? 'bg-blue-100 text-blue-800' : 'bg-stone-800 text-sand-50'}`}>
                  {hits.every(r => r.status === 'tentative') ? 'On hold' : 'Reserved'}</span>}
          </li>
        ))}
        {!loading && shown.length === 0 && <li className="py-4 text-sm text-center text-stone-700/60">{show === 'free' ? 'Nothing available on these dates.' : 'Nothing reserved on these dates.'}</li>}
      </ul>
      {!full && <p className="text-xs text-stone-700/60 mt-2">Your role sees availability only.</p>}

      {book !== null && <ReservationForm unitId={book} checkIn={day} checkOut={end} onClose={() => setBook(null)} onSaved={() => { setBook(null); bump() }} />}
      {open && <ReservationDetail r={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); bump() }} onEdit={() => { setEditing(open); setOpen(null) }} />}
      {editing && <ReservationForm unitId={editing.unit_id} existing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump() }} />}
    </div>
  )
}
