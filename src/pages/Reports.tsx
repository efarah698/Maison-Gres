import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { Problem, ReservationFull } from '../lib/types'
import { addDays, download, errMsg, fmtDate, money, nights, PAY_STYLE, resortDay, toCSV, toISO } from '../lib/util'
import { PageHeader, PayBadge, Stat } from '../components/ui'
import StockReport from '../components/StockReport'
import { ProblemsPanel } from '../components/Problems'

type Tab = 'occupancy' | 'financial' | 'clients' | 'movements' | 'problems' | 'stock'
const TABS: [Tab, string][] = [['occupancy', 'Occupancy'], ['financial', 'Financial'], ['clients', 'Client list'], ['movements', 'Arrivals & departures'], ['problems', 'Problems'], ['stock', 'Stock and purchases']]

const monthStart = (d = new Date()) => toISO(new Date(d.getFullYear(), d.getMonth(), 1))
const monthEnd = (d = new Date()) => toISO(new Date(d.getFullYear(), d.getMonth() + 1, 0))

/** Nights of a stay that fall inside [from, to] (to inclusive). */
function nightsIn(r: { check_in: string; check_out: string }, from: string, to: string) {
  const s = r.check_in > from ? r.check_in : from
  const e = r.check_out < addDays(to, 1) ? r.check_out : addDays(to, 1)
  return Math.max(0, nights(s, e))
}

export default function Reports() {
  const { units, settings, version, toast } = useApp()
  const cur = settings.currency
  const [tab, setTab] = useState<Tab>('occupancy')
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(monthEnd())
  const [all, setAll] = useState<ReservationFull[]>([])
  const [problems, setProblems] = useState<Problem[]>([])
  const loadProblems = useCallback(() => { api.listProblems().then(setProblems).catch(e => toast(errMsg(e), 'err')) }, [toast])
  useEffect(() => { if (tab === 'problems') loadProblems() }, [tab, version, loadProblems])
  useEffect(() => { api.listReservations().then(setAll).catch(e => toast(errMsg(e), 'err')) }, [version, toast])

  const live = useMemo(() => all.filter(r => r.status !== 'cancelled'), [all])
  const inRange = useMemo(() => live.filter(r => r.check_in <= to && r.check_out > from), [live, from, to])
  const days = nights(from, addDays(to, 1))
  const active = units.filter(u => u.active)

  const occ = active.map(u => {
    const n = inRange.filter(r => r.unit_id === u.id).reduce((s, r) => s + nightsIn(r, from, to), 0)
    return { unit: u.name, booked_nights: n, available_nights: days, occupancy_pct: days ? Math.round((n / days) * 1000) / 10 : 0 }
  })
  const occTotal = occ.reduce((s, o) => s + o.booked_nights, 0)
  const occPct = days && active.length ? (occTotal / (days * active.length)) * 100 : 0

  // Revenue is spread evenly over the nights of each stay, so a stay crossing months is split correctly.
  const revenue = inRange.reduce((s, r) => s + (r.total_amount / Math.max(1, nights(r.check_in, r.check_out))) * nightsIn(r, from, to), 0)
  const collected = live.flatMap(r => r.payments).filter(p => p.paid_at >= from && p.paid_at <= to).reduce((s, p) => s + p.amount, 0)
  const outstanding = inRange.reduce((s, r) => s + Math.max(0, r.balance), 0)

  const months = useMemo(() => {
    const out: string[] = []; let d = new Date(from.slice(0, 7) + '-01T00:00')
    while (toISO(d) <= to && out.length < 36) { out.push(toISO(d).slice(0, 7)); d = new Date(d.getFullYear(), d.getMonth() + 1, 1) }
    return out
  }, [from, to])
  const perUnitMonth = active.map(u => {
    const row: Record<string, string | number> = { unit: u.name }
    for (const m of months) {
      const ms = m + '-01', me = monthEnd(new Date(ms + 'T00:00'))
      const f = ms < from ? from : ms, t = me > to ? to : me
      row[m] = Math.round(live.filter(r => r.unit_id === u.id).reduce((s, r) => s + (r.total_amount / Math.max(1, nights(r.check_in, r.check_out))) * nightsIn(r, f, t), 0))
    }
    return row
  })
  const balances = inRange.filter(r => r.balance > 0.005).sort((a, b) => b.balance - a.balance)

  const clientRows = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; email: string; stays: number; nights: number; total: number; paid: number }>()
    for (const r of inRange) {
      const k = r.client_id; const x = map.get(k) || { name: r.client?.full_name || '', phone: r.client?.phone || '', email: r.client?.email || '', stays: 0, nights: 0, total: 0, paid: 0 }
      x.stays++; x.nights += nights(r.check_in, r.check_out); x.total += r.total_amount; x.paid += r.paid; map.set(k, x)
    }
    return [...map.values()].sort((a, b) => b.total - a.total)
  }, [inRange])

  const moves = [...inRange.filter(r => r.check_in >= from).map(r => ({ r, kind: 'Arrival', date: r.check_in })),
    ...inRange.filter(r => r.check_out <= addDays(to, 1) && r.check_out >= from).map(r => ({ r, kind: 'Departure', date: r.check_out }))]
    .filter(m => m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind))
  const probs = problems.filter(p => { const d = resortDay(new Date(p.created_at)); return d >= from && d <= to })
  const hours = probs.filter(p => p.solved_at).map(p => (new Date(p.solved_at!).getTime() - new Date(p.created_at).getTime()) / 3600000)
  const avg = hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null
  const safe = (s: string | null) => (s && /^[=+\-@]/.test(s) ? `'${s}` : s ?? '') // staff text must not run as a formula in Excel
  const unitName = (id: number) => units.find(u => u.id === id)?.name || ''

  function exportCsv() {
    const name = `${tab}-${from}-to-${to}.csv`
    const rows: Record<string, unknown>[] =
      tab === 'occupancy' ? occ
        : tab === 'financial' ? perUnitMonth
          : tab === 'clients' ? clientRows.map(c => ({ ...c, balance: c.total - c.paid }))
            : tab === 'problems' ? probs.map(p => ({ reported: p.created_at.slice(0, 16).replace('T', ' '), where: safe(p.unit_name || p.place || 'Resort'), problem: safe(p.description), reported_by: safe(p.reported_by_name), status: p.status, solved: p.solved_at?.slice(0, 16).replace('T', ' ') ?? '', solved_by: safe(p.solved_by_name), what_was_done: safe(p.solved_note), checked_by: safe(p.confirmed_by_name), times_reopened: p.reopened }))
            : moves.map(m => ({ date: m.date, type: m.kind, unit: unitName(m.r.unit_id), client: m.r.client?.full_name, phone: m.r.client?.phone, balance: m.r.balance }))
    download(name, toCSV(rows), 'text/csv')
  }
  const preset = (f: string, t: string) => { setFrom(f); setTo(t) }
  const now = new Date()

  return (
    <div>
      <PageHeader title="Reports" sub={`${fmtDate(from, { day: 'numeric', month: 'short', year: 'numeric' })} to ${fmtDate(to, { day: 'numeric', month: 'short', year: 'numeric' })}`}
        actions={<>{tab !== 'stock' && <button className="btn-outline" onClick={exportCsv}>Export CSV</button>}<button className="btn-outline" onClick={() => window.print()}>Print / PDF</button></>} />

      <div className="card p-3 mb-4 no-print flex flex-wrap items-end gap-3">
        <label><span className="label">From</span><input type="date" className="input" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label><span className="label">To</span><input type="date" className="input" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
        <div className="flex flex-wrap gap-1">
          <button className="btn-ghost !py-1.5" onClick={() => preset(monthStart(), monthEnd())}>This month</button>
          <button className="btn-ghost !py-1.5" onClick={() => { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); preset(monthStart(d), monthEnd(d)) }}>Last month</button>
          <button className="btn-ghost !py-1.5" onClick={() => preset(`${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`)}>This year</button>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto mb-4 no-print">
        {TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-full text-sm whitespace-nowrap ${tab === k ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{l}</button>)}
      </div>

      {tab === 'occupancy' && (<>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
          <Stat label="Overall occupancy" value={`${occPct.toFixed(1)}%`} />
          <Stat label="Nights booked" value={occTotal} hint={`of ${days * active.length} available`} />
          <Stat label="Bookings" value={inRange.length} />
        </div>
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="th">Unit</th><th className="th text-right">Nights</th><th className="th w-1/2">Occupancy</th></tr></thead>
          <tbody>{occ.map(o => (
            <tr key={o.unit}><td className="td">{o.unit}</td><td className="td text-right tabular-nums">{o.booked_nights} / {days}</td>
              <td className="td"><div className="flex items-center gap-2"><div className="flex-1 h-2 rounded-full bg-sand-200"><div className="h-2 rounded-full bg-clay-500" style={{ width: `${Math.min(100, o.occupancy_pct)}%` }} /></div><span className="tabular-nums w-12 text-right">{o.occupancy_pct}%</span></div></td></tr>
          ))}</tbody>
        </table></div>
      </>)}

      {tab === 'financial' && (<>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <Stat label="Revenue earned" value={money(revenue, cur)} hint="Nights in period" />
          <Stat label="Cash collected" value={money(collected, cur)} hint="Payments dated in period" />
          <Stat label="Outstanding" value={<span className="text-red-700">{money(outstanding, cur)}</span>} hint="Unpaid on these stays" />
          <Stat label="Avg. per night" value={money(occTotal ? revenue / occTotal : 0, cur)} />
        </div>
        <h2 className="text-xl font-semibold mb-2">Revenue per unit per month</h2>
        <div className="card overflow-x-auto mb-5"><table className="w-full text-sm">
          <thead><tr><th className="th">Unit</th>{months.map(m => <th key={m} className="th text-right">{new Date(m + '-01T00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}</th>)}</tr></thead>
          <tbody>{perUnitMonth.map(r => <tr key={String(r.unit)}><td className="td">{r.unit}</td>{months.map(m => <td key={m} className="td text-right tabular-nums">{money(Number(r[m]), cur)}</td>)}</tr>)}</tbody>
        </table></div>
        <h2 className="text-xl font-semibold mb-2">Outstanding balances</h2>
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="th">Client</th><th className="th">Unit</th><th className="th">Dates</th><th className="th">Status</th><th className="th text-right">Balance</th></tr></thead>
          <tbody>{balances.length === 0 ? <tr><td className="td text-stone-700/60" colSpan={5}>Everything is paid.</td></tr> : balances.map(r => (
            <tr key={r.id}><td className="td">{r.client?.full_name}<div className="text-xs text-stone-700/60">{r.client?.phone}</div></td><td className="td">{unitName(r.unit_id)}</td>
              <td className="td">{fmtDate(r.check_in)} → {fmtDate(r.check_out)}</td><td className="td"><PayBadge s={r.pay_status} /></td><td className="td text-right tabular-nums text-red-700">{money(r.balance, cur)}</td></tr>
          ))}</tbody>
        </table></div>
      </>)}

      {tab === 'clients' && (
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="th">Client</th><th className="th">Phone</th><th className="th text-right">Stays</th><th className="th text-right">Nights</th><th className="th text-right">Total</th><th className="th text-right">Paid</th><th className="th text-right">Balance</th></tr></thead>
          <tbody>{clientRows.map(c => (
            <tr key={c.name + c.phone}><td className="td">{c.name}<div className="text-xs text-stone-700/60">{c.email}</div></td><td className="td">{c.phone}</td>
              <td className="td text-right">{c.stays}</td><td className="td text-right">{c.nights}</td><td className="td text-right tabular-nums">{money(c.total, cur)}</td>
              <td className="td text-right tabular-nums">{money(c.paid, cur)}</td><td className={`td text-right tabular-nums ${c.total - c.paid > 0 ? 'text-red-700' : ''}`}>{money(c.total - c.paid, cur)}</td></tr>
          ))}</tbody>
        </table></div>
      )}

      {tab === 'problems' && (<>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <Stat label="Reported" value={probs.length} />
          <Stat label="Still open" value={probs.filter(p => p.status === 'open').length} />
          <Stat label="Fixed and checked" value={probs.filter(p => p.status === 'confirmed').length} />
          <Stat label="Average time to solve" value={avg === null ? '–' : avg < 48 ? `${Math.round(avg)} h` : `${Math.round(avg / 24)} days`} />
        </div>
        <ProblemsPanel problems={probs} lang="en" history onChanged={loadProblems} />
      </>)}

      {tab === 'stock' && <StockReport from={from} to={to} />}

      {tab === 'movements' && (
        <div className="card overflow-x-auto"><table className="w-full text-sm">
          <thead><tr><th className="th">Date</th><th className="th">Type</th><th className="th">Unit</th><th className="th">Client</th><th className="th">Payment</th></tr></thead>
          <tbody>{moves.map(m => (
            <tr key={m.kind + m.r.id}><td className="td">{fmtDate(m.date, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
              <td className="td"><span className={`badge ${m.kind === 'Arrival' ? 'bg-emerald-100 text-emerald-800' : 'bg-sand-200 text-stone-800'}`}>{m.kind}</span></td>
              <td className="td">{unitName(m.r.unit_id)}</td><td className="td">{m.r.client?.full_name}<div className="text-xs text-stone-700/60">{m.r.client?.phone}</div></td>
              <td className="td"><span className="flex items-center gap-1.5"><i className={`w-2 h-2 rounded-full ${PAY_STYLE[m.r.pay_status].dot}`} />{m.r.balance > 0 ? `due ${money(m.r.balance, cur)}` : 'paid'}</span></td></tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  )
}
