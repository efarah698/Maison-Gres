import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApp } from '../lib/app'
import { isFull, useBookings } from '../lib/useBookings'
import { can, type Availability, type ReservationFull } from '../lib/types'
import { addDays, fmtDate, money, occupiesDay, PAY_STYLE, toISO, today } from '../lib/util'
import ReservationDetail from '../components/ReservationDetail'
import ReservationForm from '../components/ReservationForm'
import RatesEditor from '../components/RatesEditor'
import { StayInfoModal, StayLine } from '../components/StayInfo'
import { Empty, PayBadge, StatusBadge } from '../components/ui'

const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function UnitPage() {
  const { id } = useParams()
  const unitId = Number(id)
  const { units, me, settings, bump } = useApp()
  const unit = units.find(u => u.id === unitId)
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const first = toISO(month)
  const last = toISO(new Date(month.getFullYear(), month.getMonth() + 1, 0))
  const { rows: all, full } = useBookings(addDays(first, -7), addDays(last, 90))
  const rows = useMemo(() => all.filter(r => r.unit_id === unitId), [all, unitId])
  const edit = can(me?.role, 'edit')
  const [open, setOpen] = useState<ReservationFull | null>(null)
  const [info, setInfo] = useState<Availability | null>(null)
  const [form, setForm] = useState<{ checkIn?: string; existing?: ReservationFull } | null>(null)
  const [rateOpen, setRateOpen] = useState(false)
  const t = today()

  const cells = useMemo(() => {
    const lead = (month.getDay() + 6) % 7
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    const out: (string | null)[] = Array(lead).fill(null)
    for (let d = 1; d <= days; d++) out.push(toISO(new Date(month.getFullYear(), month.getMonth(), d)))
    while (out.length % 7) out.push(null)
    return out
  }, [month])

  if (!unit) return <Empty>Unit not found. <Link className="underline" to="/">Back</Link></Empty>

  const clickDay = (day: string) => {
    const r = rows.find(x => occupiesDay(x, day))
    if (r) { if (isFull(r)) setOpen(r); else setInfo(r) }
    else if (edit) setForm({ checkIn: day })
  }
  const upcoming = rows.filter(r => r.check_out > t).sort((a, b) => a.check_in.localeCompare(b.check_in)).slice(0, 8)
  const done = () => { setForm(null); setOpen(null); bump() }

  return (
    <div>
      <Link to="/" className="text-sm text-stone-700/70 hover:underline no-print">← All units</Link>
      <div className="flex flex-wrap items-end justify-between gap-3 mt-1 mb-5">
        <div>
          <h1 className="text-3xl md:text-4xl font-semibold">{unit.name}</h1>
          <p className="text-sm text-stone-700/70">{unit.description} · sleeps {unit.capacity}{full && ` · ${money(unit.nightly_rate, settings.currency)}/night`}
            {edit && <button className="ml-2 text-clay-600 underline no-print" onClick={() => setRateOpen(true)}>Change rate</button>}</p>
        </div>
        {edit && <button className="btn-accent" onClick={() => setForm({})}>+ New reservation</button>}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-5">
        <div className="card p-3 md:p-5">
          <div className="flex items-center justify-between mb-3">
            <button className="btn-ghost !px-3" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month">‹</button>
            <div className="text-center">
              <div className="font-serif text-2xl">{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</div>
              <button className="text-xs text-clay-600" onClick={() => { const d = new Date(); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }}>Today</button>
            </div>
            <button className="btn-ghost !px-3" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month">›</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] uppercase tracking-wide text-stone-700/50 mb-1">{WEEK.map(w => <div key={w}>{w}</div>)}</div>
          <div className="grid grid-cols-7 gap-1">
            {cells.map((day, i) => {
              if (!day) return <div key={i} />
              const r = rows.find(x => occupiesDay(x, day))
              const start = r && r.check_in === day
              const style = !r ? 'bg-sand-50 hover:bg-sand-200 text-stone-800'
                : full && isFull(r) ? PAY_STYLE[r.pay_status].cell : 'bg-stone-700 text-sand-50'
              const tentative = r && r.status === 'tentative'
              return (
                <button key={day} onClick={() => clickDay(day)} disabled={!r && !edit}
                  title={r ? (isFull(r) ? `${r.client?.full_name} · ${PAY_STYLE[r.pay_status].label}` : 'Booked') : 'Free'}
                  className={`relative aspect-square md:aspect-[4/3] rounded-lg text-left p-1 md:p-1.5 transition disabled:cursor-default ${style} ${tentative ? 'opacity-60 [background-image:repeating-linear-gradient(45deg,transparent,transparent_4px,rgba(255,255,255,.35)_4px,rgba(255,255,255,.35)_8px)]' : ''} ${day === t ? 'ring-2 ring-clay-500 ring-offset-1' : ''} ${start ? 'shadow-[inset_4px_0_0_rgba(0,0,0,.28)]' : ''}`}>
                  <span className={`text-xs md:text-sm font-medium ${day < t ? 'opacity-60' : ''}`}>{Number(day.slice(8))}</span>
                  {start && r && <span className="hidden md:block text-[10px] leading-tight truncate mt-0.5">{isFull(r) ? r.client?.full_name : 'Booked'}</span>}
                </button>
              )
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-4 text-xs text-stone-700/80">
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-sand-50 border border-sand-300" />Free</span>
            {full ? (['paid', 'partial', 'unpaid'] as const).map(s => <span key={s} className="flex items-center gap-1.5"><i className={`w-3 h-3 rounded ${PAY_STYLE[s].dot}`} />{PAY_STYLE[s].label}</span>)
              : <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-stone-700" />Booked</span>}
            <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded bg-stone-400 opacity-60" />Striped = tentative</span>
          </div>
          {!edit && !full && <p className="text-xs text-stone-700/60 mt-2">Tap a booked day to see the number of guests, breakfast and notes.</p>}
        </div>

        <div className="card p-4">
          <h2 className="text-xl font-semibold mb-3">Upcoming</h2>
          {upcoming.length === 0 ? <p className="text-sm text-stone-700/60">Nothing booked yet.</p> : (
            <ul className="space-y-2">
              {upcoming.map(r => (
                <li key={r.id}>
                  <button onClick={() => isFull(r) ? setOpen(r) : setInfo(r)} className="w-full text-left rounded-xl border border-sand-200 hover:bg-sand-50 p-3">
                    <div className="flex justify-between gap-2 text-sm">{isFull(r) ? <b>{r.client?.full_name}</b> : <StayLine r={r} />}{isFull(r) && <PayBadge s={r.pay_status} />}</div>
                    <div className="text-xs text-stone-700/70 mt-0.5 flex gap-2 items-center">{fmtDate(r.check_in)} → {fmtDate(r.check_out)}
                      {r.status === 'tentative' && <StatusBadge s="tentative" />}
                      {isFull(r) && r.balance > 0 && <span className="text-red-700">due {money(r.balance, settings.currency)}</span>}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {info && <StayInfoModal r={info} unit={units.find(u => u.id === info.unit_id)?.name || `Unit ${info.unit_id}`} onClose={() => setInfo(null)} />}
      {open && <ReservationDetail r={open} onClose={() => setOpen(null)} onChanged={done} onEdit={() => { setForm({ existing: open }); setOpen(null) }} />}
      {rateOpen && <RatesEditor onlyUnit={unitId} onClose={() => setRateOpen(false)} />}
      {form && <ReservationForm unitId={unitId} checkIn={form.checkIn} existing={form.existing} onClose={() => setForm(null)} onSaved={done} />}
    </div>
  )
}
