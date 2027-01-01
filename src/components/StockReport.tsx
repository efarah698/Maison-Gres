import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { BUSINESS_LABEL, type Facture, type StockItem, type StockMove, type StockReportRow, type StockTeam } from '../lib/types'
import { download, errMsg, fmtDate, money, toCSV } from '../lib/util'
import { Empty, Stat } from './ui'

const r2 = (n: number) => Math.round(n * 100) / 100
const safe = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s) // typed text must not run as a formula in Excel

/** At the start + purchased - taken out = what should be there. The counts say what is really there. To compare with the POS. */
export default function StockReport({ from, to }: { from: string; to: string }) {
  const { settings, version, toast } = useApp()
  const cur = settings.currency
  const [data, setData] = useState<{ rows: StockReportRow[]; items: StockItem[]; taken: StockMove[]; factures: Facture[] } | null>(null)
  const [team, setTeam] = useState<StockTeam>('kitchen')
  const [group, setGroup] = useState('')
  const [quiet, setQuiet] = useState(false)
  useEffect(() => {
    let live = true
    Promise.all([api.stockReport(from, to), api.listStock(), api.listTaken(from, to), api.listFactures({ from, to })]).then(([rows, items, taken, factures]) => { if (live) setData({ rows, items, taken, factures }) }).catch(e => { if (live) toast(errMsg(e), 'err') })
    return () => { live = false }
  }, [from, to, version, toast])
  const mine = useMemo(() => new Map((data?.items ?? []).filter(i => i.team === team && (!group || i.category === group)).map(i => [i.id, i])), [data, team, group])
  if (!data) return <Empty>…</Empty>
  const groups = [...new Set(data.items.filter(i => i.team === team).map(i => i.category).filter(Boolean))].sort()
  const all = data.rows.filter(r => mine.has(r.item_id)).map(r => ({ ...r, i: mine.get(r.item_id)!, should: r2(r.opening + r.bought - r.taken) })).sort((a, b) => a.i.category.localeCompare(b.i.category) || a.i.name.localeCompare(b.i.name))
  const moved = all.filter(r => r.bought || r.taken || r.difference || r.spent), shown = quiet ? all : moved
  const short = all.filter(r => r.difference < 0)
  const factures = data.factures.filter(f => !f.cancelled)
  const people = new Map<string, Map<number, number>>()
  for (const m of data.taken) if (mine.has(m.item_id)) { const p = people.get(m.done_by_name) ?? new Map<number, number>(); p.set(m.item_id, r2((p.get(m.item_id) ?? 0) - m.change)); people.set(m.done_by_name, p) }
  const csv = () => download(`stock-${team}${group ? `-${group}` : ''}-${from}-to-${to}.csv`, toCSV(shown.map(r => ({ item: safe(r.i.name), group: safe(r.i.category), counted_in: safe(r.i.measure), at_the_start: r.opening, purchased: r.bought, taken_out: r.taken, should_be: r.should, really_there: r.closing, difference: r.counted_on ? r.difference : '', last_count: r.counted_on ?? '', cost_of_purchases: r.spent }))), 'text/csv')
  const H = ({ children }: { children: string }) => <th className="th !text-right !px-2">{children}</th>
  return (
    <div>
      <div className="flex flex-wrap items-end gap-2 mb-4 no-print">
        {(['kitchen', 'reception'] as const).map(t => <button key={t} aria-pressed={team === t} className={team === t ? 'btn-primary' : 'btn-outline'} onClick={() => { setTeam(t); setGroup('') }}>{t === 'kitchen' ? 'Kitchen and bar' : 'Reception'}</button>)}
        <select className="input !w-auto" aria-label="Group" value={group} onChange={e => setGroup(e.target.value)}><option value="">All groups</option>{groups.map(g => <option key={g}>{g}</option>)}</select>
        <button className="btn-outline" disabled={!shown.length} onClick={csv}>Export this table</button>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <Stat label="Purchases" value={money(all.reduce((n, r) => n + r.spent, 0), cur)} hint="Goods on factures, before tax and delivery lines" />
        <Stat label="Items taken out" value={all.filter(r => r.taken > 0).length} hint={`by ${people.size} ${people.size === 1 ? 'person' : 'people'}`} />
        <Stat label="Items missing" value={short.length} hint="Less than it should be at the count" alert={short.length > 0} />
        <Stat label="Not counted" value={moved.filter(r => !r.counted_on).length} hint="Moved, but no count in this period" />
      </div>
      <div className="card overflow-x-auto mb-2"><table className="w-full text-sm">
        <thead><tr><th className="th">Item</th><H>At the start</H><H>Purchased</H><H>Taken out</H><H>Should be</H><H>Really there</H><H>Difference</H><H>Cost</H></tr></thead>
        <tbody>{shown.length === 0 ? <tr><td className="td text-stone-700/60" colSpan={8}>Nothing moved in this period.</td></tr> : shown.map(r => (
          <tr key={r.item_id}><td className="td"><span className="font-medium">{r.i.name}</span><div className="text-xs text-stone-700/60">{r.i.measure}{r.i.category && ` · ${r.i.category}`}</div></td>
            {[r.opening, r.bought, r.taken, r.should].map((n, k) => <td key={k} className="td !px-2 text-right tabular-nums">{n || (k === 0 || k === 3 ? 0 : '–')}</td>)}
            <td className="td !px-2 text-right tabular-nums">{r.counted_on ? <>{r.closing}<div className="text-xs text-stone-700/60">{fmtDate(r.counted_on)}</div></> : <span className="text-xs text-stone-700/60">not counted</span>}</td>
            <td className={`td !px-2 text-right tabular-nums font-semibold ${r.difference < 0 ? 'text-red-700' : ''}`}>{!r.counted_on ? '' : r.difference > 0 ? `+${r.difference}` : r.difference < 0 ? `−${-r.difference}` : '0'}</td>
            <td className="td !px-2 text-right tabular-nums">{r.spent ? money(r.spent, cur) : '–'}</td></tr>
        ))}</tbody>
      </table></div>
      <p className="text-xs text-stone-700/60 mb-2">"Really there" is the last count plus what moved after it. Compare "Taken out" plus what is missing with the sales in your POS. The stock counts on the day a facture is entered; the cost counts on the date of the facture.</p>
      <label className="flex items-center gap-2 text-sm min-h-[36px] mb-5 no-print"><input type="checkbox" checked={quiet} onChange={e => setQuiet(e.target.checked)} /> Also show items that didn't move</label>

      <div className="grid md:grid-cols-2 gap-4 items-start">
        <section className="card p-4"><h2 className="text-xl font-semibold mb-1">Who took what</h2>
          {people.size === 0 && <p className="text-sm text-stone-700/60">Nothing was taken out.</p>}
          <ul className="divide-y divide-sand-200 text-sm">{[...people].sort((a, b) => b[1].size - a[1].size).map(([p, l]) => <li key={p} className="py-2"><b>{p}</b><p>{[...l].map(([id, n]) => `${n} ${mine.get(id)!.measure} ${mine.get(id)!.name}`).join(', ')}</p></li>)}</ul></section>
        <section className="card p-4"><h2 className="text-xl font-semibold mb-1">Factures ({factures.length})</h2>
          {factures.length === 0 && <p className="text-sm text-stone-700/60">No facture was imported.</p>}
          <ul className="divide-y divide-sand-200 text-sm">{factures.map(f => <li key={f.id} className="py-2"><details><summary className="cursor-pointer"><span className="inline-flex justify-between gap-3 w-[calc(100%-1.25rem)] align-top"><span className="min-w-0"><b dir="auto">{f.supplier}</b> {f.number}<span className="block text-xs text-stone-700/60">{fmtDate(f.day)} · {BUSINESS_LABEL[f.business]} · {f.created_by_name}</span></span><b className="tabular-nums shrink-0">{money(f.amount, cur)}</b></span></summary><FactureLines f={f} items={data.items} /></details></li>)}</ul></section>
      </div>
    </div>
  )
}

export function FactureLines({ f, items }: { f: Facture; items: StockItem[] }) {
  const { settings } = useApp()
  return <div className="text-sm">
    <ul className="divide-y divide-sand-200 mt-1">{f.lines.map((l, n) => { const i = items.find(x => x.id === l.item_id); return <li key={n} className="py-1.5 flex justify-between gap-3"><span className="min-w-0 break-words"><span dir="auto">{i?.name ?? l.text}</span>{l.qty !== null && <span className="block text-xs text-stone-700/60">+{l.qty} {i?.measure}</span>}</span><span dir="ltr" className="tabular-nums shrink-0">{money(l.amount, settings.currency)}</span></li> })}</ul>
    {f.rate !== 1 && <p className="text-xs text-stone-700/60">{f.total.toLocaleString('en-US')} {f.currency}, {f.rate.toLocaleString('en-US')} {f.currency} = 1 {settings.currency}</p>}
    {f.gap !== 0 && <p className="text-red-700">The lines don't add up to the total: {f.gap > 0 ? 'short by' : 'over by'} {Math.abs(f.gap).toLocaleString('en-US')} {f.currency}</p>}
  </div>
}
