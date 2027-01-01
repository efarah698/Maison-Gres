import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { guess, inventoryDay, isTotal, quantity, readSheets, type Cell, type Field as Col, type Mapping, type Sheet } from '../lib/sheet'
import type { ImportResult, StockRow, StockTeam } from '../lib/types'
import { errMsg, resortToday } from '../lib/util'
import { useAction } from './TaskBits'
import { Field, Modal } from './ui'

const COLS: [Col, string][] = [['name', 'Item name'], ['qty', 'Quantity'], ['measure', 'Counted in (pcs, kg)'], ['category', 'Group'], ['minimum', 'Minimum'], ['name_ar', 'Name in Arabic']]
interface Line extends StockRow { line: number; merged: number; problem: string }
const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

/** One line per item. The same item on several rows (one per room, for example) is added together. */
function toLines(rows: Cell[][], header: number, map: Mapping, group: string): Line[] {
  const out = new Map<string, Line>()
  const at = (r: Cell[], f: Col) => map[f] === undefined ? null : r[map[f]!] ?? null
  const str = (c: Cell) => String(c ?? '').replace(/\s+/g, ' ').trim()
  rows.forEach((r, i) => {
    const name = str(at(r, 'name'))
    if (i <= header || !name || isTotal(name)) return
    const raw = at(r, 'qty'), q = quantity(raw), min = quantity(at(r, 'minimum')).n
    const l: Line = { line: i + 1, merged: 1, name, name_ar: str(at(r, 'name_ar')).slice(0, 80), category: (str(at(r, 'category')) || group).slice(0, 40), measure: (str(at(r, 'measure')) || q.measure).slice(0, 20), minimum: min !== null && min >= 0 ? min : null, qty: q.n,
      problem: name.length > 80 ? 'The name is too long' : q.n !== null && (q.n < 0 || q.n > 1000000) ? 'Check the quantity' : q.n === null && str(raw) ? `"${str(raw).slice(0, 30)}" is not a quantity` : '' }
    const same = out.get(key(name))
    if (!same) { out.set(key(name), l); return }
    same.merged++
    if (l.problem || same.problem) same.problem ||= `Row ${l.line}: ${l.problem}`
    else if (key(l.measure) !== key(same.measure)) same.problem = `On several rows, counted in "${same.measure || '?'}" and "${l.measure || '?'}"`
    else { if (l.qty !== null) same.qty = Math.round(((same.qty ?? 0) + l.qty) * 100) / 100; same.minimum ??= l.minimum; same.category ||= l.category; same.name_ar ||= l.name_ar }
  })
  return [...out.values()]
}

/** Excel to stock: choose the file, check every line, then save. */
export default function StockImport({ team: first, onClose, onSaved }: { team: StockTeam; onClose(): void; onSaved(team: StockTeam, finished: boolean): void }) {
  const { toast } = useApp()
  const { busy, run } = useAction()
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [pick, setPick] = useState(0)
  const [team, setTeam] = useState(first)
  const [day, setDay] = useState('') // no default: the date of the inventory is not the date of the import
  const [header, setHeader] = useState(-1)
  const [map, setMap] = useState<Mapping>({})
  const [off, setOff] = useState<Set<string>>(new Set())
  const [done, setDone] = useState<number[]>([])
  const [plan, setPlan] = useState<Map<string, ImportResult> | null>(null)

  const rows = sheets[pick]?.rows ?? []
  const lines = useMemo(() => toLines(rows, header, map, sheets.length > 1 ? sheets[pick].name : ''), [rows, header, map, sheets, pick])
  const ready = map.name !== undefined && map.qty !== undefined
  const good = useMemo(() => ready ? lines.filter(l => !l.problem) : [], [lines, ready])
  // Ask the database what each line would do, without saving
  useEffect(() => {
    setPlan(null)
    if (!day || day > resortToday() || !good.length) return
    let live = true
    api.importStock(team, day, good, false).then(r => { if (live) setPlan(new Map(r.map(x => [key(good[x.n].name), x]))) }).catch(e => { if (live) toast(errMsg(e), 'err') })
    return () => { live = false }
  }, [good, team, day, toast])

  const use = (s: Sheet[], i: number) => { const g = guess(s[i]?.rows ?? []); setSheets(s); setPick(i); setHeader(g.header); setMap(g.map); setOff(new Set())
    const d = inventoryDay(s[i]?.rows ?? []), n = s[i]?.name ?? ''
    if (d && d <= resortToday()) setDay(d)
    // A suggestion from the sheet's name; the person sees it and can change it
    if (/non.?food|amenit|clean|recep|linen|bath/i.test(n)) setTeam('reception'); else if (/kitchen|bar|food|drink/i.test(n)) setTeam('kitchen')
  }
  const open = async (f?: File) => {
    if (!f) return
    try {
      const s = (await readSheets(f)).filter(x => x.rows.some(r => r.some(c => c !== null && c !== '')))
      if (!s.length) throw new Error('This file is empty.')
      setDone([]); use(s, 0)
    } catch (e) { toast(errMsg(e), 'err') }
  }
  const does = (l: Line) => l.problem ? undefined : plan?.get(key(l.name))
  const changes = good.filter(l => !off.has(key(l.name)) && ['add', 'update'].includes(does(l)?.action ?? ''))
  const look = (l: Line): [string, string] => {
    const p = does(l)
    if (l.problem) return [l.problem, 'text-red-700']
    if (!p) return ['', '']
    if (p.action === 'add') return l.qty === null ? ['New, no quantity in the file', 'text-amber-900'] : !l.measure ? ['New, no unit in the file: it will be counted in pcs', 'text-amber-900'] : ['New', 'text-emerald-800']
    if (p.action === 'update') return [`Now ${p.had} in the app`, 'text-amber-900']
    if (p.action === 'same') return ['Already in the app', 'text-stone-700/60']
    return [p.action === 'newer' ? `Kept at ${p.had}: counted or used in the app on this date or later` : 'The app counts this item in something else. Change it there first', 'text-red-700']
  }
  const width = Math.max(0, ...rows.slice(0, 50).map(r => r.length))
  const colName = (i: number) => (header >= 0 && String(rows[header]?.[i] ?? '').trim()) || `Column ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`
  const save = () => run(async () => {
    const saved = await api.importStock(team, day, changes, true)
    toast(`${saved.filter(d => d.action === 'add').length} items added, ${saved.filter(d => d.action === 'update').length} updated`)
  }, () => {
    const now = [...done, pick], next = sheets.findIndex((_, i) => !now.includes(i))
    onSaved(team, next < 0)
    if (next >= 0) { setDone(now); use(sheets, next) } // the file has more sheets: go on with the next one
  })

  return (
    <Modal title="Import from Excel" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <label className={`${sheets.length ? 'btn-outline' : 'btn-accent'} w-full cursor-pointer`}>{sheets.length ? 'Choose another file' : 'Choose the Excel file'}
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" onChange={e => { open(e.target.files?.[0]); e.target.value = '' }} /></label>
        {!sheets.length ? <p className="text-stone-700/70">Excel (.xlsx) or CSV. Two columns are enough: the item and the quantity. Nothing is saved until you have checked the list.</p> : <>
          <div className="grid sm:grid-cols-3 gap-3">
            {sheets.length > 1 && <Field label="Sheet"><select className="input" value={pick} onChange={e => use(sheets, Number(e.target.value))}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}{done.includes(i) && ' ✓'}</option>)}</select></Field>}
            <Field label="Whose stock"><select className="input" value={team} onChange={e => setTeam(e.target.value as StockTeam)}><option value="reception">Reception</option><option value="kitchen">Kitchen</option></select></Field>
            <Field label="Inventory date"><input className="input" type="date" max={resortToday()} value={day} onChange={e => setDay(e.target.value)} /></Field>
          </div>
          <details className="rounded-xl bg-sand-100 p-3" open={!ready}>
            <summary className="cursor-pointer font-medium">Which column is what</summary>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mt-3">
              <Field label="Headings are on row"><select className="input" value={header} onChange={e => setHeader(Number(e.target.value))}><option value={-1}>No headings</option>{rows.slice(0, 20).map((_, i) => <option key={i} value={i}>{i + 1}</option>)}</select></Field>
              {COLS.map(([f, l]) => <Field key={f} label={l}><select className="input" value={map[f] ?? ''} onChange={e => setMap({ ...map, [f]: e.target.value === '' ? undefined : Number(e.target.value) })}><option value="">{f === 'name' || f === 'qty' ? 'Choose…' : 'Not in the file'}</option>{Array.from({ length: width }, (_, i) => <option key={i} value={i}>{colName(i)}</option>)}</select></Field>)}
            </div>
          </details>
          {ready && !day && <p className="rounded-xl bg-amber-100 text-amber-900 p-3">Choose the inventory date: the day the items were counted.</p>}
          {ready && <>
            <p>{lines.length} items in the file{lines.some(l => l.problem) && `, ${lines.filter(l => l.problem).length} with a problem (not imported)`}. Untick what you don't want.</p>
            <ul className="divide-y divide-sand-200 card px-3 max-h-[45vh] overflow-y-auto">{lines.map(l => {
              const k = key(l.name), [note, tone] = look(l), can = !l.problem && (!plan || ['add', 'update'].includes(does(l)?.action ?? ''))
              return <li key={k}><label className="flex items-center gap-3 py-2 min-h-[44px]">
                <input type="checkbox" disabled={!can} checked={can && !off.has(k)} onChange={() => setOff(o => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n })} />
                <span className="flex-1 min-w-0"><span dir="auto" className="font-medium break-words">{l.name}</span>{l.category && <span className="text-stone-700/60"> · {l.category}</span>}
                  <span className={`block text-xs ${tone}`}>{note}{l.merged > 1 && !l.problem && `${note && ' · '}${l.merged} rows added together`}</span></span>
                <span className="shrink-0 text-end"><b className="tabular-nums">{l.qty ?? '–'}</b> {l.measure}</span>
              </label></li>
            })}</ul>
          </>}
          <button className="btn-primary w-full !min-h-[48px]" disabled={busy || !plan || !changes.length} onClick={save}>{busy ? 'Saving…' : plan && !changes.length ? 'Nothing to import' : `Import ${plan ? changes.length : ''} items`}</button>
        </>}
      </div>
    </Modal>
  )
}
