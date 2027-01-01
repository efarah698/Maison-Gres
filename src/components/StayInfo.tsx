import type { Availability } from '../lib/types'
import { fmtDate, fmtDateLong } from '../lib/util'
import { Modal, StatusBadge } from './ui'

type Info = Pick<Availability, 'guests' | 'breakfast'>
export const guestsLabel = (n: number) => `${n} guest${n === 1 ? '' : 's'}`

export const BreakfastBadge = ({ yes }: { yes: boolean }) =>
  <span className={`badge ${yes ? 'bg-amber-100 text-amber-900' : 'bg-sand-200 text-stone-700'}`}>{yes ? 'Breakfast' : 'No breakfast'}</span>

/** "2 guests" + breakfast badge, on one line. */
export const StayLine = ({ r }: { r: Info }) =>
  <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{guestsLabel(r.guests)}</span><BreakfastBadge yes={r.breakfast} /></span>

/** Special note for staff. Shows nothing when empty. */
export const StaffNote = ({ text }: { text?: string }) =>
  text ? <p className="text-sm bg-sand-100 rounded-xl p-3 whitespace-pre-wrap break-words"><b>Note:</b> {text}</p> : null

/** What a Viewer sees when they tap a booked stay: no guest details, no money. */
export function StayInfoModal({ r, unit, onClose }: { r: Availability; unit: string; onClose(): void }) {
  return (
    <Modal title={unit} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge s={r.status} /><StayLine r={r} /></div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="card p-3"><dt className="label">Check-in</dt><dd className="font-medium">{fmtDateLong(r.check_in)}</dd></div>
          <div className="card p-3"><dt className="label">Check-out</dt><dd className="font-medium">{fmtDateLong(r.check_out)}</dd></div>
        </dl>
        {r.staff_note ? <StaffNote text={r.staff_note} /> : <p className="text-sm text-stone-700/60">No special notes.</p>}
      </div>
    </Modal>
  )
}

/** The Viewer's list for today: every unit with guests in it, arriving or leaving. */
export function TodaySheet({ rows, unitName, t, loading }: { rows: Availability[]; unitName(id: number): string; t: string; loading: boolean }) {
  const list = rows.filter(r => r.check_in <= t && t <= r.check_out)
    .sort((a, b) => a.unit_id - b.unit_id || a.check_in.localeCompare(b.check_in))
  // Breakfast is served to guests who slept here last night, so today's arrivals don't count and today's departures do.
  const morning = list.filter(r => r.breakfast && r.check_in < t)
  const count = morning.reduce((s, r) => s + r.guests, 0)
  return (
    <div className="card p-4 mb-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <div className="text-xs uppercase tracking-wide text-clay-600 font-semibold">Today</div>
        {!loading && <div className="text-sm">Breakfast this morning: <b>{count === 0 ? 'none' : `${guestsLabel(count)} in ${morning.length} unit${morning.length === 1 ? '' : 's'}`}</b></div>}
      </div>
      {loading ? <p className="text-sm text-stone-700/60">Loading…</p> : list.length === 0 ? <p className="text-sm text-stone-700/60">No guests today.</p> : (
        <ul className="divide-y divide-sand-200">
          {list.map(r => (
            <li key={r.id} className="py-3 space-y-2 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1"><b>{unitName(r.unit_id)}</b><StayLine r={r} /></div>
                <span className={`badge shrink-0 ${r.check_in === t ? 'bg-emerald-100 text-emerald-800' : r.check_out === t ? 'bg-clay-500 text-white' : 'bg-stone-800 text-sand-50'}`}>
                  {r.check_in === t ? 'Arriving' : r.check_out === t ? 'Leaving' : `Until ${fmtDate(r.check_out)}`}</span>
              </div>
              {r.status === 'tentative' && <StatusBadge s="tentative" />}
              <StaffNote text={r.staff_note} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
