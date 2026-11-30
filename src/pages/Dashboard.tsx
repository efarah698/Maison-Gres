import { Link } from 'react-router-dom'
import { useApp } from '../lib/app'
import { isFull, useBookings } from '../lib/useBookings'
import { addDays, fmtDate, occupiesDay, PAY_STYLE, today } from '../lib/util'
import { PageHeader, Stat } from '../components/ui'

export default function Dashboard() {
  const { units, me } = useApp()
  const t = today(), tomorrow = addDays(t, 1)
  const { rows, full, loading } = useBookings(addDays(t, -1), addDays(t, 120))
  const active = units.filter(u => u.active)
  const occupied = active.filter(u => rows.some(r => r.unit_id === u.id && occupiesDay(r, t))).length
  const arrivalsTomorrow = rows.filter(r => r.check_in === tomorrow)
  const arrivalsToday = rows.filter(r => r.check_in === t)
  const departuresToday = rows.filter(r => r.check_out === t)
  const unitName = (id: number) => units.find(u => u.id === id)?.name || `Unit ${id}`
  const who = (r: (typeof rows)[number]) => (isFull(r) ? r.client?.full_name : 'Booked') || 'Guest'

  return (
    <div>
      <PageHeader title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}${me?.full_name ? ', ' + me.full_name.split(' ')[0] : ''}`}
        sub={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Stat label="Occupied tonight" value={`${occupied} / ${active.length}`} />
        <Stat label="Arrivals today" value={arrivalsToday.length} />
        <Stat label="Departures today" value={departuresToday.length} />
        <Stat label="Arrivals tomorrow" value={arrivalsTomorrow.length} />
      </div>

      {arrivalsTomorrow.length > 0 && (
        <div className="card p-4 mb-5 border-clay-500/30 bg-gradient-to-r from-white to-sand-50">
          <div className="text-xs uppercase tracking-wide text-clay-600 font-semibold mb-2">Tomorrow</div>
          <ul className="space-y-1 text-sm">
            {arrivalsTomorrow.map(r => (
              <li key={r.id}><b>{unitName(r.unit_id)}</b>: {who(r)} arrives, staying until {fmtDate(r.check_out)}
                {isFull(r) && r.balance > 0 && <span className="text-red-700"> · balance due</span>}</li>
            ))}
          </ul>
        </div>
      )}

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
                {cur ? (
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
    </div>
  )
}
