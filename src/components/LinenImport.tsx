import { useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { guess, inventoryDay, isTotal, quantity, readSheets, type Cell, type Mapping } from '../lib/sheet'
import type { LinenItem, LinenRow } from '../lib/types'
import { errMsg, resortToday } from '../lib/util'
import { useAction } from './TaskBits'
import { Field, Modal } from './ui'

const text = (c: Cell | undefined) => String(c ?? '').replace(/\s+/g, ' ').trim()
const key = (s: string) => s.toLowerCase()

/** An Excel list becomes the first count of the laundry stock. An empty quantity stays "not counted yet", never 0. */
export default function LinenImport({ linen, onClose, onSaved }: { linen: LinenItem[]; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const { busy, run } = useAction()
  const [rows, setRows] = useState<Cell[][] | null>(null)
  const [header, setHeader] = useState(-1)
  const [map, setMap] = useState<Mapping>({})
  const [day, setDay] = useState('')
  const [off, setOff] = useState(true)
  const open = async (f?: File) => {
    if (!f) return
    try {
      const r = (await readSheets(f)).map(s => s.rows).find(r => guess(r).map.name !== undefined)
      if (!r) throw new Error('No list found. The file needs a row of headings with Item and Quantity.')
      const g = guess(r), d = inventoryDay(r)
      setRows(r); setHeader(g.header); setMap(g.map); setDay(d && d <= resortToday() ? d : '')
    } catch (e) { toast(errMsg(e), 'err') }
  }
  const list = useMemo(() => {
    if (!rows || map.name === undefined || map.qty === undefined) return []
    const wash = (rows[header] ?? []).findIndex(h => /laundry|wash/i.test(text(h)))
    const seen = new Set<string>()
    return rows.slice(header + 1).flatMap((r): (LinenRow & { problem: string })[] => {
      const name = text(r[map.name!]), raw = r[map.qty!], qty = quantity(raw).n
      // A remark under the list has a name and nothing else
      if (!name || isTotal(name) || r.filter(c => text(c)).length < 2) return []
      const problem = name.length > 60 ? 'The name is longer than 60 letters' : seen.has(key(name)) ? 'This item is in the list twice' : text(raw) && (qty === null || !Number.isInteger(qty) || qty < 0 || qty > 9999) ? 'Check the quantity' : ''
      seen.add(key(name))
      return [{ name, name_ar: map.name_ar === undefined ? '' : text(r[map.name_ar]), qty, washed: wash < 0 || !/^(no|n|0|false|لا)$/i.test(text(r[wash])), problem }]
    })
  }, [rows, header, map])
  const bad = list.filter(l => l.problem).length, extra = linen.filter(i => !list.some(l => key(l.name) === key(i.name)))
  const heads = rows?.[header] ?? []
  return (
    <Modal title="Import the first count" onClose={onClose} wide>
      <div className="space-y-4 text-sm">
        <label className={`${rows ? 'btn-outline' : 'btn-accent'} w-full cursor-pointer`}>{rows ? 'Choose another file' : 'Choose the Excel file'}
          <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" onChange={e => { open(e.target.files?.[0]); e.target.value = '' }} /></label>
        {rows && <>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Day of the count"><input className="input" type="date" max={resortToday()} value={day} onChange={e => setDay(e.target.value)} /></Field>
            <Field label="Column with the quantity"><select className="input" value={map.qty ?? ''} onChange={e => setMap({ ...map, qty: e.target.value === '' ? undefined : Number(e.target.value) })}><option value="">Choose…</option>{heads.map((h, i) => text(h) && <option key={i} value={i}>{text(h)}</option>)}</select></Field>
          </div>
          <p>{list.length} items in the file{bad > 0 && <b className="text-red-700">, {bad} to correct in Excel first</b>}</p>
          <ul className="divide-y divide-sand-200 card px-3 max-h-[45vh] overflow-y-auto">{list.map((l, i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2 min-h-[44px]"><span className="min-w-0"><span className="font-medium break-words">{l.name}</span>
              <span className={`block text-xs ${l.problem ? 'text-red-700' : 'text-amber-900'}`}>{l.problem || [l.qty === null && 'No quantity: not counted yet', !l.washed && 'Never sent to the laundry'].filter(Boolean).join(' · ')}</span></span>
              <b className="tabular-nums shrink-0">{l.qty ?? '–'}</b></li>))}</ul>
          {extra.length > 0 && <label className="flex items-start gap-2 min-h-[36px]"><input type="checkbox" className="mt-1" checked={off} onChange={e => setOff(e.target.checked)} /><span>Switch off the {extra.length} items that are not in this file: {extra.map(i => i.name).join(', ')}</span></label>}
          <button className="btn-primary w-full !min-h-[48px]" disabled={busy || !day || bad > 0 || !list.some(l => l.qty !== null)} onClick={() => run(() => api.importLinen(list.map(({ problem: _p, ...l }) => l), day, off), onSaved)}>{busy ? 'Saving…' : !day ? 'Choose the day of the count' : `Import ${list.length} items`}</button>
        </>}
      </div>
    </Modal>
  )
}
