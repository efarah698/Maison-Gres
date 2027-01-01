import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ReservationDetail from '../components/ReservationDetail'
import type { ReservationFull } from '../lib/types'
import { useApp } from '../lib/app'
import { isFull, useBookings } from '../lib/useBookings'
import { addDays, fmtDate, occupiesDay, PAY_STYLE, today } from '../lib/util'
import { PageHeader, Stat } from '../components/ui'
import DateAvailability from '../components/DateAvailability'
import UnitsCalendar from '../components/UnitsCalendar'
import { guestsLabel, StaffNote, StayLine, TodaySheet } from '../components/StayInfo'
import Collections from '../components/Collections'
import RatesEditor from '../components/RatesEditor'
import LinenDue from '../components/LinenDue'
import { can } from '../lib/types'

export default function Dashboard() {
  const { units, me, bump } = useApp()
  const nav = useNavigate()
  const [open, setOpen] = useState<ReservationFull | null>(null)
  const [rates, setRates] = useState(false)
  const [view, setView] = useState<'calendar' | 'date'>('calendar')
  const t = today(), tomorrow = addDays(t, 1)
  const { rows, full, loading } = useBookings(addDays(t, -1), addDays(t, 120))
  const active = units.filter(u => u.active)
  const occupied = active.filter(u => rows.some(r => r.unit_id === u.id && occupiesDay(r, t))).length
  const arrivalsTomorrow = rows.filter(r => r.check_in === tomorrow)
  const arrivalsToday = rows.filter(r => r.check_in === t)
  const departuresToday = rows.filter(r => r.check_out === t)
  const unitName = (id: number) => units.find(u => u.id === id)?.name || `Unit ${id}`
  const who = (r: (typeof rows)[number]) => (isFull(r) ? r.client?.full_name : guestsLabel(r.guests)) || 'Guest'

  return (
    <div>
      <PageHeader title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}${me?.full_name ? ', ' + me.full_name.split(' ')[0] : ''}`}
        sub={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        actions={can(me?.role, 'edit') ? <><Link className="btn-accent" to="/office/accounting?add=bill">+ Add a bill</Link><button className="btn-outline" onClick={() => setRates(true)}>Nightly rates</button></> : undefined} />
      {can(me?.role, 'edit') && <LinenDue lang="en" />}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="Occupied tonight" value={`${occupied} / ${active.length}`} />
        <Stat label="Arrivals today" value={arrivalsToday.length} />
        <Stat label="Departures today" value={departuresToday.length} />
        <Stat label="Arrivals tomorrow" value={arrivalsTomorrow.length} />
      </div>

      {can(me?.role, 'edit') && <Collections onChanged={bump} />}
      {!full && <TodaySheet rows={rows} unitName={unitName} t={t} loading={loading} />}

      {full && arrivalsToday.length + departuresToday.length > 0 && (
        <div className="card p-4 mb-5">
          <div className="text-xs uppercase tracking-wide text-clay-600 font-semibold mb-2">Today</div>
          <ul className="divide-y divide-sand-200">
            {[...arrivalsToday.map(r => ({ r, kind: 'in' as const })), ...departuresToday.map(r => ({ r, kind: 'out' as const }))].map(({ r, kind }) => {
              if (!isFull(r)) return null
              const done = kind === 'in' ? !!r.checked_in_at : !!r.checked_out_at
              return (
                <li key={kind + r.id}>
                  <button className="w-full flex items-center justify-between gap-3 py-2.5 text-left min-h-[52px]" onClick={() => setOpen(r)}>
                    <span className="text-sm min-w-0"><b>{unitName(r.unit_id)}</b>: {r.client?.full_name}
                      <span className="block text-xs text-stone-700/60">{kind === 'in' ? 'Arriving today' : 'Leaving today'}{r.balance > 0 ? ' · balance due' : ''}</span></span>
                    <span className={`badge shrink-0 ${done ? 'bg-emerald-100 text-emerald-800' : kind === 'in' ? 'bg-clay-500 text-white' : 'bg-stone-800 text-sand-50'}`}>
                      {done ? (kind === 'in' ? 'Checked in ✓' : 'Checked out ✓') : kind === 'in' ? 'Check in →' : 'Check out →'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {arrivalsTomorrow.length > 0 && (
        <div className="card p-4 mb-5 border-clay-500/30 bg-gradient-to-r from-white to-sand-50">
          <div className="text-xs uppercase tracking-wide text-clay-600 font-semibold mb-2">Tomorrow</div>
          <ul className="space-y-1 text-sm">
            {arrivalsTomorrow.map(r => (
              <li key={r.id}><b>{unitName(r.unit_id)}</b>: {who(r)} {isFull(r) || r.guests === 1 ? 'arrives' : 'arrive'}, staying until {fmtDate(r.check_out)}
                {isFull(r) ? r.balance > 0 && <span className="text-red-700"> · balance due</span> : <> · {r.breakfast ? 'breakfast' : 'no breakfast'}{r.staff_note && ` · ${r.staff_note}`}</>}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="card p-4 mb-5">
        <div className="flex gap-1 mb-4 text-sm">
          {([['calendar', 'Calendar'], ['date', 'Check a date']] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setView(k)} className={`flex-1 sm:flex-none sm:px-5 rounded-lg py-1.5 ${view === k ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{l}</button>
          ))}
        </div>
        {view === 'calendar' ? <UnitsCalendar /> : <DateAvailability />}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {active.map(u => {
          const cur = rows.find(r => r.unit_id === u.id && occupiesDay(r, t))
          const next = rows.filter(r => r.unit_id === u.id && r.check_in > t).sort((a, b) => a.check_in.localeCompare(b.check_in))[0]
          return (
            <Link key={u.id} to={`/unit/${u.id}`} className="card p-4 hover:border-stone-700/40 hover:shadow-md transition group">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-semibold leading-tight group-hover:text-clay-600">{u.name}</h2>
                  <p className="text-xs text-stone-700/60">{u.description} · sleeps {u.capacity}</p>
                </div>
                <span className={`badge ${cur ? 'bg-stone-800 text-sand-50' : 'bg-emerald-100 text-emerald-800'}`}>{loading ? '…' : cur ? 'Occupied' : 'Free'}</span>
              </div>
              <div className="mt-4 text-sm space-y-1">
                {cur && !isFull(cur) ? <div className="space-y-2"><StayLine r={cur} /><div>Until {fmtDate(cur.check_out)}</div><StaffNote text={cur.staff_note} /></div> : cur ? (
                  <div className="flex items-center gap-2">
                    {full && isFull(cur) && <span className={`w-2 h-2 rounded-full ${PAY_STYLE[cur.pay_status].dot}`} />}
                    <span>{who(cur)}, until {fmtDate(cur.check_out)}</span>
                  </div>
                ) : <div className="text-stone-700/60">Available tonight</div>}
                <div className="text-stone-700/70">{next ? <>Next: {fmtDate(next.check_in)}{full ? ` · ${who(next)}` : ''}</> : 'No upcoming bookings'}</div>
              </div>
            </Link>
          )
        })}
      </div>
      {rates && <RatesEditor onClose={() => setRates(false)} />}
      {open && <ReservationDetail r={open} onClose={() => { setOpen(null); bump() }} onChanged={() => { setOpen(null); bump() }} onEdit={() => nav(`/unit/${open.unit_id}`)} />}
    </div>
  )
}
