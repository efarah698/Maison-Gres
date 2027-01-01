import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { can, stockTeams, type MoveKind, type StockBarcode, type StockItem, type StockMove, type StockTeam } from '../lib/types'
import { errMsg, fmtDate, fmtDateTime, resortToday } from '../lib/util'
import ListEditor from './ListEditor'
import StockImport from './StockImport'
import StockLog from './StockLog'
import StockScan from './StockScan'
import { useAction, useStaffName } from './TaskBits'
import { Empty, Field, Modal } from './ui'

const isLow = (i: StockItem) => i.minimum > 0 && i.qty <= i.minimum
type Draft = Omit<StockItem, 'id' | 'qty' | 'counted_on'> & { id?: number; /** New items only. */ qty?: string; day?: string }
const draft = ({ qty: _q, counted_on: _c, ...i }: StockItem): Draft => i
const BLANK: Draft = { team: 'reception', name: '', name_ar: '', category: '', measure: 'pcs', minimum: 0, active: true }

/** What is in the store room. Reception and the kitchen each have their own list and record what comes in and goes out; the manager edits both. */
export default function Stock({ lang }: { lang: Lang }) {
  const { me, version, toast } = useApp()
  const s = L[lang]
  const edit = can(me?.role, 'edit')
  const [all, setItems] = useState<StockItem[] | null>(null)
  const teams = stockTeams(me)
  const [team, setTeam] = useState<StockTeam>(teams[0])
  const [find, setFind] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const [form, setForm] = useState<Draft | null>(null)
  const [importing, setImporting] = useState(false)
  const act = me?.role === 'staff' || edit
  const [scan, setScan] = useState<MoveKind | null>(null)
  const [log, setLog] = useState(false)
  const [codes, setCodes] = useState<StockBarcode[]>([])
  const [newCode, setNewCode] = useState('') // scanned, and the manager is adding the item it belongs to
  const load = useCallback(() => {
    api.listStock().then(setItems).catch(e => toast(errMsg(e), 'err'))
    api.listBarcodes().then(setCodes).catch(e => toast(errMsg(e), 'err'))
  }, [toast])
  useEffect(() => { load() }, [load, version])
  if (!all) return <Empty>…</Empty>
  const items = all.filter(i => i.team === team)
  const name = (i: StockItem) => (lang === 'ar' && i.name_ar) || i.name
  const low = items.filter(i => i.active && isLow(i)).length
  const shown = items.filter(i => (i.active || edit) && (!lowOnly || (i.active && isLow(i))) && `${i.name} ${i.name_ar}`.toLowerCase().includes(find.trim().toLowerCase()))
  const groups = [...new Set(shown.map(i => i.category))]
  const cur = items.find(i => i.id === open)
  const categories = [...new Set(items.map(i => i.category).filter(Boolean))]
  return (
    <div>
      {teams.length > 1 && <div className="grid grid-cols-2 gap-2 mb-4 md:max-w-sm">{teams.map(t => { const n = all.filter(i => i.team === t && i.active && isLow(i)).length; return <button key={t} aria-pressed={team === t} className={team === t ? 'btn-primary' : 'btn-outline'} onClick={() => setTeam(t)}>{s.stockOf[t]}{n > 0 && <span className="badge bg-red-100 text-red-800">{n}</span>}</button> })}</div>}
      {act && <div className="grid grid-cols-3 gap-2 mb-2 md:max-w-md">{(['out', 'in', 'count'] as const).map(k => <button key={k} className={`${k === 'out' ? 'btn-accent' : 'btn-primary'} !min-h-[60px] !px-2 flex-col !gap-0.5`} onClick={() => setScan(k)}><ScanIcon />{{ out: s.takeOut, in: s.putIn, count: s.count }[k]}</button>)}</div>}
      <div className="flex flex-wrap gap-2 mb-4"><button className="btn-outline flex-1 md:flex-none" onClick={() => setLog(true)}>{s.whoTook}</button>{act && teams.length > 0 && (edit || me?.teams.includes('kitchen')) && <Link className="btn-outline flex-1 md:flex-none" to="/office/accounting?add=facture">{s.facture}</Link>}</div>
      <div className="flex flex-wrap gap-2 mb-4">
        <input className="input flex-1 min-w-[10rem]" type="search" placeholder={s.search} aria-label={s.search} value={find} onChange={e => setFind(e.target.value)} />
        <button aria-pressed={lowOnly} className={lowOnly ? 'btn-primary' : 'btn-outline'} onClick={() => setLowOnly(!lowOnly)}>{s.lowOnly(low)}</button>
        {edit && <button className="btn-accent" onClick={() => { setNewCode(''); setForm({ ...BLANK, team, qty: '', day: resortToday() }) }}>+ Add item</button>}
        {edit && <button className="btn-outline" onClick={() => setImporting(true)}>Import from Excel</button>}
      </div>
      {shown.length === 0 && <div className="card"><Empty>{s.noItems}{edit && items.length === 0 && ' Add them one by one, or import your inventory from Excel.'}</Empty></div>}
      <div className="grid md:grid-cols-2 gap-4 items-start">
        {groups.map(g => (
          <section key={g} className="card p-4">
            <h2 className="text-xl font-semibold mb-1">{g || s.other}</h2>
            <ul className="divide-y divide-sand-200">{shown.filter(i => i.category === g).map(i => (
              <li key={i.id}><button className={`w-full flex items-center justify-between gap-3 py-2.5 min-h-[52px] text-start text-sm ${i.active ? '' : 'opacity-50'}`} onClick={() => i.active ? setOpen(i.id) : setForm(draft(i))}>
                <span className="min-w-0"><span className="font-medium break-words">{name(i)}{!i.active && ' (off)'}</span><span className="block text-xs text-stone-700/60">{i.counted_on ? `${s.counted} ${fmtDate(i.counted_on)}` : s.notCounted}{i.minimum > 0 && ` · ${s.minimum} ${i.minimum}`}</span></span>
                <span className="flex items-center gap-2 shrink-0">{i.active && isLow(i) && <span className="badge bg-red-100 text-red-800">{s.low}</span>}<span><b className="tabular-nums text-base">{i.qty}</b> {i.measure}</span></span>
              </button></li>
            ))}</ul>
          </section>
        ))}
      </div>
      {scan && <StockScan kind={scan} team={team} items={all} codes={codes} lang={lang} onClose={() => setScan(null)} onChanged={load} onNew={edit ? code => { setScan(null); setNewCode(code); setForm({ ...BLANK, team, qty: '', day: resortToday() }) } : undefined} />}
      {log && <StockLog team={team} items={all} lang={lang} onClose={() => setLog(false)} />}
      {cur && <Item i={cur} codes={codes.filter(c => c.item_id === cur.id)} title={name(cur)} lang={lang} onClose={() => setOpen(null)} onChanged={load} onEdit={edit ? () => { setOpen(null); setForm(draft(cur)) } : undefined} />}
      {form && <ListEditor title="" rows={[]} blank={BLANK} start={form} onSave={async ({ id, qty, day, ...i }) => {
          const row = { ...i, category: i.category.trim(), measure: i.measure.trim(), minimum: Number(i.minimum) || 0 }
          if (id || !i.active) return api.saveStockItem({ ...row, id })
          const first = { ...row, qty: qty?.trim() ? Number(qty) : null }
          if ((await api.importStock(i.team, day!, [first], false))[0].action !== 'add') throw new Error('This item is already on the list.')
          await api.importStock(i.team, day!, [first], true); setTeam(i.team)
          if (newCode) { // the item is saved either way; a barcode that fails is asked again at the next scan
            const key = (x: string) => x.trim().replace(/\s+/g, ' ').toLowerCase()
            try { await api.linkBarcode(newCode, (await api.listStock()).find(x => x.team === i.team && key(x.name) === key(i.name))!.id, 1, '') } catch (e) { toast(errMsg(e), 'err') }
          }
        }} check={i => !i.id && i.qty?.trim() && !(Number(i.qty) >= 0) ? s.badQty : undefined} onClose={() => setForm(null)} onSaved={load}
        fields={(i, set) => <>
          {!i.id && newCode && <p className="rounded-xl bg-sand-100 p-3 text-sm">Barcode <b className="tabular-nums">{newCode}</b> will be saved with this item, as 1 per scan.</p>}
          <Field label="Whose stock"><select className="input" value={i.team} onChange={e => set({ team: e.target.value as StockTeam })}><option value="reception">Reception</option><option value="kitchen">Kitchen</option></select></Field>
          <Field label="Group (e.g. Bathroom, Cleaning)"><input className="input" list="mg-stock-groups" maxLength={40} value={i.category} onChange={e => set({ category: e.target.value })} /></Field>
          <datalist id="mg-stock-groups">{categories.map(c => <option key={c} value={c} />)}</datalist>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Counted in"><input className="input" required maxLength={20} placeholder="pcs, kg, bottles" value={i.measure} onChange={e => set({ measure: e.target.value })} /></Field>
            <Field label="Alert at (0 = never)"><input className="input" type="number" inputMode="decimal" min={0} step="0.01" value={i.minimum} onChange={e => set({ minimum: e.target.value as unknown as number })} /></Field>
          </div>
          {!i.id && <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity counted"><input className="input" type="number" inputMode="decimal" min={0} step="0.01" value={i.qty ?? ''} onChange={e => set({ qty: e.target.value })} /></Field>
            <Field label="Inventory date"><input className="input" type="date" required max={resortToday()} value={i.day ?? ''} onChange={e => set({ day: e.target.value })} /></Field>
          </div>}
        </>} />}
      {importing && <StockImport team={team} onClose={() => setImporting(false)} onSaved={(t, finished) => { if (finished) setImporting(false); setTeam(t); load() }} />}
    </div>
  )
}

const ScanIcon = () => <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden><path d="M3 8V5a1 1 0 0 1 1-1h3M17 4h3a1 1 0 0 1 1 1v3M21 16v3a1 1 0 0 1-1 1h-3M7 20H4a1 1 0 0 1-1-1v-3M7 8v8M10.5 8v8M13.5 8v8M17 8v8" /></svg>

function Item({ i, codes, title, lang, onClose, onChanged, onEdit }: { i: StockItem; codes: StockBarcode[]; title: string; lang: Lang; onClose(): void; onChanged(): void; onEdit?(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const act = me?.role === 'staff' || can(me?.role, 'edit')
  const [kind, setKind] = useState<MoveKind>('out')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const [moves, setMoves] = useState<StockMove[] | null>(null)
  const load = useCallback(() => { api.listMoves(i.id).then(setMoves).catch(e => toast(errMsg(e), 'err')) }, [i.id, toast])
  useEffect(() => { load() }, [load])
  const KIND = { in: s.bought, out: s.used, count: s.count }
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(qty)
    if (who.missing) return toast(s.needName, 'err')
    if (qty.trim() === '' || !(n >= 0) || (n === 0 && kind !== 'count')) return toast(s.badQty, 'err')
    run(() => api.moveStock(i.id, kind, n, note, who.name), () => { toast(s.saved); setQty(''); setNote(''); onChanged(); load() })
  }
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className={`rounded-xl p-3 ${isLow(i) ? 'bg-red-100 text-red-800' : 'bg-sand-100'}`}><b className="text-2xl tabular-nums">{i.qty}</b> {i.measure} {s.inStock}{i.counted_on && ` · ${s.counted} ${fmtDate(i.counted_on, { day: 'numeric', month: 'short', year: 'numeric' })}`}{i.minimum > 0 && ` · ${s.minimum} ${i.minimum}`}</p>
        {act && <form onSubmit={send} className="space-y-3">
          {who.field(lang)}
          <div className="grid grid-cols-3 gap-1">{(['out', 'in', 'count'] as const).map(k => <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'btn-primary' : 'btn-outline'} onClick={() => setKind(k)}>{KIND[k]}</button>)}</div>
          <label className="block"><span className="label">{kind === 'count' ? s.realQty : s.quantity} ({i.measure})</span><input className="input !text-xl" type="number" inputMode="decimal" min={0} step="0.01" value={qty} onChange={e => setQty(e.target.value)} /></label>
          <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
          <button className="btn-accent w-full !min-h-[48px]" disabled={busy}>{busy ? s.sending : `${KIND[kind]}: ${s.send}`}</button>
        </form>}
        {onEdit && <button className="btn-outline w-full" onClick={onEdit}>Edit item</button>}
        {codes.length > 0 && <div><h3 className="text-lg font-semibold">{s.codes}</h3>
          <ul className="divide-y divide-sand-200">{codes.map(c => <li key={c.id} className="py-1.5 flex items-center justify-between gap-3"><span><span dir="ltr" className="tabular-nums">{c.code}</span><span className="block text-xs text-stone-700/60">{s.oneIs(c.pack)} {i.measure} · {c.added_by_name}</span></span>{onEdit && <button className="btn-danger" disabled={busy} onClick={() => run(() => api.unlinkBarcode(c.id), () => { toast(s.saved); onChanged() })}>{s.remove}</button>}</li>)}</ul></div>}
        <div><h3 className="text-lg font-semibold">{s.history}</h3>
          {moves?.length === 0 && <p className="text-stone-700/60">{s.noMoves}</p>}
          <ul className="divide-y divide-sand-200">{moves?.map(m => (
            <li key={m.id} className="py-2 flex justify-between gap-3"><span className="min-w-0">{KIND[m.kind]}{m.note && <span dir="auto" className="break-words">: {m.note}</span>}<span className="block text-xs text-stone-700/60">{m.imported && `${fmtDate(m.day, { day: 'numeric', month: 'short', year: 'numeric' })} · `}{m.done_by_name}, {fmtDateTime(m.done_at)}</span></span>
              <span dir="ltr" className="tabular-nums shrink-0 text-end"><b>{m.change > 0 ? '+' : m.change < 0 ? '−' : ''}{Math.abs(m.change)}</b><span className="block text-xs text-stone-700/60">= {m.balance}</span></span></li>
          ))}</ul></div>
      </div>
    </Modal>
  )
}
