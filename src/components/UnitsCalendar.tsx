import { useMemo, useState } from 'react'
import { useApp } from '../lib/app'
import { isFull, useBookings } from '../lib/useBookings'
import { can, type Availability, type ReservationFull } from '../lib/types'
import { addDays, nights, PAY_STYLE, parseISO, today } from '../lib/util'
import { StayInfoModal } from './StayInfo'
import ReservationForm from './ReservationForm'
import ReservationDetail from './ReservationDetail'

type Row = Availability | ReservationFull
const RANGES = [7, 14, 30] as const

const initials = (name?: string) => (name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('') || '•'
const isWeekend = (d: string) => { const w = parseISO(d).getDay(); return w === 0 || w === 6 }

/**
 * All units on one sheet: units are rows, days are columns, each stay is a bar.
 * The check-out day stays free (a bar covers the nights only). Cancelled bookings are not shown.
 */
export default function UnitsCalendar() {
  const { units, me, bump } = useApp()
  const edit = can(me?.role, 'edit')
  const t = today()
  const [start, setStart] = useState(t)
  const [len, setLen] = useState<number>(7)
  const end = addDays(start, len) // exclusive
  const days = useMemo(() => Array.from({ length: len }, (_, i) => addDays(start, i)), [start, len])
  const { rows, full, loading } = useBookings(start, end)
  const active = units.filter(u => u.active)
  const [open, setOpen] = useState<ReservationFull | null>(null)
  const [info, setInfo] = useState<Availability | null>(null)
  const [editing, setEditing] = useState<ReservationFull | null>(null)
  const [book, setBook] = useState<{ unitId: number; day: string } | null>(null)

  const col = (d: string) => Math.max(0, Math.min(len, nights(start, d))) // 0..len
  const who = (r: Row) => (isFull(r) ? r.client?.full_name : '') || ''
  const color = (r: Row) => r.status === 'tentative'
    ? 'bg-blue-100 text-blue-900 border border-dashed border-blue-400'
    : full && isFull(r) ? PAY_STYLE[r.pay_status].cell : 'bg-stone-700 text-sand-50'
  const freeOn = (d: string) => active.filter(u => !rows.some(r => r.unit_id === u.id && r.check_in <= d && d < r.check_out)).length
  const cellW = len <= 7 ? 'minmax(44px,1fr)' : len <= 14 ? 'minmax(40px,1fr)' : '36px'
  const grid = { gridTemplateColumns: `repeat(${len}, ${cellW})` }
  const shift = (n: number) => setStart(s => addDays(s, n))
  const title = `${parseISO(start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${parseISO(addDays(end, -1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`

  return (
    <div>
      {/* controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1">
          <button className="btn-ghost !px-3" onClick={() => shift(-len)} aria-label="Previous">‹</button>
          <button className={`rounded-full px-3 py-1 text-xs ${start === t ? 'bg-stone-800 text-sand-50' : 'bg-sand-100 hover:bg-sand-200'}`} onClick={() => setStart(t)}>Today</button>
          <button className="btn-ghost !px-3" onClick={() => shift(len)} aria-label="Next">›</button>
          <span className="text-sm font-medium ml-1">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" className="input !w-auto !py-1 text-sm" value={start} onChange={e => e.target.value && setStart(e.target.value)} aria-label="Jump to date" />
          <div className="flex gap-1 text-xs">
            {RANGES.map(n => <button key={n} onClick={() => setLen(n)} className={`rounded-lg px-2.5 py-1 ${len === n ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{n === 7 ? 'Week' : n === 14 ? '2 weeks' : 'Month'}</button>)}
          </div>
        </div>
      </div>

      {/* sheet */}
      <div className="overflow-x-auto -mx-4 px-4 md:mx-0 md:px-0">
        <div className="inline-grid min-w-full" style={{ gridTemplateColumns: 'minmax(96px,auto) 1fr' }}>
          {/* header */}
          <div className="sticky left-0 z-20 bg-white" />
          <div className="grid" style={grid}>
            {days.map(d => {
              const dt = parseISO(d)
              return (
                <div key={d} className={`text-center py-1.5 text-[11px] leading-tight ${isWeekend(d) ? 'bg-sand-100' : ''} ${d === t ? 'text-clay-600 font-semibold' : 'text-stone-700/70'}`}>
                  {len <= 14 && <div>{dt.toLocaleDateString('en-GB', { weekday: 'short' })}</div>}
                  <div className={`mx-auto mt-0.5 w-6 h-6 grid place-items-center rounded-full text-xs ${d === t ? 'bg-clay-500 text-white' : ''}`}>{dt.getDate()}</div>
                  {(dt.getDate() === 1 || d === start) && <div className="text-[10px] uppercase">{dt.toLocaleDateString('en-GB', { month: 'short' })}</div>}
                </div>
              )
            })}
          </div>

          {/* one row per unit */}
          {active.map(u => {
            const mine = rows.filter(r => r.unit_id === u.id && r.check_out > start && r.check_in < end)
            return [
              <div key={`n${u.id}`} className="sticky left-0 z-20 bg-white pr-2 border-t border-sand-200 flex items-center min-h-[44px]">
                <span className="text-sm font-medium leading-tight line-clamp-2 max-w-[110px] md:max-w-[160px]" title={u.name}>{u.name}</span>
              </div>,
              <div key={`r${u.id}`} className="grid border-t border-sand-200 relative" style={grid}>
                {days.map((d, i) => {
                  const bg = `min-h-[44px] ${isWeekend(d) ? 'bg-sand-100' : ''} ${d === t ? 'bg-clay-500/10' : ''}`
                  const taken = mine.some(r => r.check_in <= d && d < r.check_out)
                  return taken || !edit
                    ? <div key={d} style={{ gridRow: 1, gridColumn: i + 1 }} className={bg} />
                    : <button key={d} type="button" style={{ gridRow: 1, gridColumn: i + 1 }} onClick={() => setBook({ unitId: u.id, day: d })}
                        aria-label={`${u.name}, ${d}: free, tap to book`} className={`${bg} hover:bg-emerald-50 group`}>
                        <span className="opacity-0 group-hover:opacity-100 text-emerald-700 text-lg leading-none">+</span>
                      </button>
                })}
                {mine.map(r => {
                  const a = col(r.check_in), b = col(r.check_out)
                  const clipL = r.check_in < start, clipR = r.check_out > end
                  const span = b - a
                  const name = who(r)
                  const label = !isFull(r) ? `${r.guests}${span >= 3 && len <= 14 ? ` guest${r.guests === 1 ? '' : 's'}` : ''}${r.breakfast ? ' ☕' : ''}` : !name ? (span >= 3 ? 'Booked' : '') : span >= 3 && len <= 14 ? name : initials(name)
                  return (
                    <button key={r.id} type="button" style={{ gridRow: 1, gridColumn: `${a + 1} / ${b + 1}` }}
                      onClick={() => isFull(r) ? setOpen(r) : setInfo(r)}
                      title={`${name || 'Booked'} · ${r.check_in} → ${r.check_out}${r.status === 'tentative' ? ' · on hold' : ''}`}
                      className={`z-10 my-1.5 ${clipL ? 'ml-0 rounded-l-none' : 'ml-1 rounded-l-lg'} ${clipR ? 'mr-0 rounded-r-none' : 'mr-1 rounded-r-lg'} px-1.5 text-xs font-semibold truncate text-left shadow-sm disabled:cursor-default ${color(r)}`}>
                      {label}
                    </button>
                  )
                })}
              </div>,
            ]
          })}

          {/* free count per day */}
          <div className="sticky left-0 z-20 bg-white pr-2 border-t-2 border-sand-300 flex items-center text-xs text-stone-700/70 min-h-[32px]">Free units</div>
          <div className="grid border-t-2 border-sand-300" style={grid}>
            {days.map(d => {
              const f = freeOn(d)
              return <div key={d} className={`text-center text-xs py-1.5 tabular-nums ${isWeekend(d) ? 'bg-sand-100' : ''} ${f === 0 ? 'text-red-700 font-semibold' : 'text-emerald-700'}`}>{loading ? '…' : f}</div>
            })}
          </div>
        </div>
      </div>

      {/* legend */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-stone-700/80">
        {full ? (['paid', 'partial', 'unpaid'] as const).map(s => <span key={s} className="flex items-center gap-1.5"><i className={`w-3 h-3 rounded ${PAY_STYLE[s].dot}`} />{PAY_STYLE[s].label}</span>)
          : <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-stone-700" />Booked</span>}
        <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-blue-100 border border-dashed border-blue-400" />On hold</span>
        {!full && <span>Number = guests, ☕ = breakfast. Tap a stay to see its notes.</span>}
        <span>Check-out day stays free for the next guest.{edit && ' Tap an empty square to book.'}</span>
      </div>

      {info && <StayInfoModal r={info} unit={units.find(u => u.id === info.unit_id)?.name || `Unit ${info.unit_id}`} onClose={() => setInfo(null)} />}
      {book && <ReservationForm unitId={book.unitId} checkIn={book.day} checkOut={addDays(book.day, 1)} onClose={() => setBook(null)} onSaved={() => { setBook(null); bump() }} />}
      {open && <ReservationDetail r={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); bump() }} onEdit={() => { setEditing(open); setOpen(null) }} />}
      {editing && <ReservationForm unitId={editing.unit_id} existing={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); bump() }} />}
    </div>
  )
}
