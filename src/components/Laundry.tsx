import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { BUSINESS_LABEL, BUSINESSES, can, type Business, type Laundry as Batch, type LinenItem } from '../lib/types'
import { errMsg, fmtDateTime, nights, resortDay, resortToday } from '../lib/util'
import { useSearchParams } from 'react-router-dom'
import LinenStock from './LinenStock'
import ListEditor from './ListEditor'
import { Box, useAction, useStaffName } from './TaskBits'
import { Empty, Modal } from './ui'

const BADGE = { out: 'bg-amber-100 text-amber-900', back: 'bg-emerald-100 text-emerald-800', missing: 'bg-red-100 text-red-800', cancelled: 'bg-sand-200 text-stone-700' }
const SLOW = 3 // days out before it shows in red
const age = (b: Batch) => Math.max(0, nights(resortDay(new Date(b.sent_at)), resortToday()))

/** Two parts: what goes out to be washed, and everything the resort owns. */
export default function Laundry({ lang }: { lang: Lang }) {
  const [params, setParams] = useSearchParams()
  const stock = params.get('view') === 'linen', biz: Business = params.get('of') === 'orea' ? 'orea' : 'gres', s = L[lang]
  const go = (v: boolean, b: Business) => setParams({ ...(v && { view: 'linen' }), ...(b === 'orea' && { of: b }) }, { replace: true })
  return (
    <div>
      <div role="group" aria-label={s.whose} className="grid grid-cols-2 gap-1 p-1 mb-3 rounded-2xl bg-sand-200 md:max-w-sm">{BUSINESSES.map(b => <button key={b} aria-pressed={biz === b} className={`rounded-xl min-h-[44px] text-sm font-semibold ${biz === b ? 'bg-white shadow-sm' : 'text-stone-700/70'}`} onClick={() => go(stock, b)}>{BUSINESS_LABEL[b]}</button>)}</div>
      <div className="grid grid-cols-2 gap-2 mb-4 md:max-w-sm">{[false, true].map(v => <button key={String(v)} aria-pressed={stock === v} className={stock === v ? 'btn-primary' : 'btn-outline'} onClick={() => go(v, biz)}>{v ? s.linenStock : s.washing}</button>)}</div>
      {stock ? <LinenStock key={biz} biz={biz} lang={lang} /> : <Washing key={biz} biz={biz} lang={lang} />}
    </div>
  )
}

/** Sheets and towels sent out to be washed, counted again when they come back. */
function Washing({ biz, lang }: { biz: Business; lang: Lang }) {
  const { me, units, version, toast } = useApp()
  const s = L[lang]
  const edit = can(me?.role, 'edit'), act = edit || me?.role === 'staff'
  const [every, setList] = useState<Batch[] | null>(null)
  const [linen, setLinen] = useState<LinenItem[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [setup, setSetup] = useState(false)
  const load = useCallback(() => { Promise.all([api.listLaundry(), api.listLinen()]).then(([l, i]) => { setLinen(i); setList(l) }).catch(e => toast(errMsg(e), 'err')) }, [toast])
  useEffect(() => { load() }, [load, version])
  if (!every) return <Empty>…</Empty>
  const list = every.filter(b => !b.business || b.business === biz) // an old trip can hold linen of both
  const item = (id: number) => { const i = linen.find(x => x.id === id); return (lang === 'ar' && i?.name_ar) || i?.name || '?' }
  const where = (b: Batch) => units.find(u => u.id === b.unit_id)?.name ?? s.severalUnits
  const words = (b: Batch, n: (l: Batch['lines'][number]) => number) => b.lines.filter(l => n(l) > 0).map(l => `${n(l)} ${item(l.item_id)}`).join(', ')
  const left = (l: Batch['lines'][number]) => l.sent - l.returned
  const out = list.filter(b => b.status === 'out'), missing = list.filter(b => b.status === 'missing'), rest = list.filter(b => b.status === 'back' || b.status === 'cancelled')
  const cur = list.find(b => b.id === open)
  const row = (b: Batch) => (
    <li key={b.id}><button className="w-full flex items-center justify-between gap-3 py-2.5 min-h-[52px] text-start text-sm" onClick={() => setOpen(b.id)}>
      <span className="min-w-0"><b>{where(b)}</b><span className="block break-words">{words(b, b.status === 'back' || b.status === 'cancelled' ? l => l.sent : left)}</span>{b.note && <span dir="auto" className="block break-words text-stone-700/70">{b.note}</span>}<span className="block text-xs text-stone-700/60">{b.sent_by_name}, {fmtDateTime(b.sent_at)}</span></span>
      <span className={`badge shrink-0 ${b.status === 'out' && age(b) >= SLOW ? BADGE.missing : BADGE[b.status]}`}>{b.status === 'out' ? s.outSince(age(b)) : b.status === 'cancelled' ? s.cancelled : s[b.status]}</span>
    </button></li>
  )
  return (
    <div>
      <div className="flex gap-2 mb-4">{act && <button className="btn-accent flex-1 md:flex-none !min-h-[48px]" onClick={() => setAdding(true)}>{s.sendLaundry}</button>}{edit && <button className="btn-outline" onClick={() => setSetup(true)}>Edit list</button>}</div>
      <Box title={`${s.outNow}${out.length ? ` (${out.length})` : ''}`}>{out.length === 0 ? <p className="text-sm text-stone-700/60 mt-1">{s.nothingOut}</p> : <ul className="divide-y divide-sand-200">{out.map(row)}</ul>}</Box>
      {missing.length > 0 && <Box title={`${s.missing} (${missing.length})`} tone="!border-red-200"><ul className="divide-y divide-sand-200">{missing.map(row)}</ul></Box>}
      <Box title={s.history}>{rest.length === 0 ? <p className="text-sm text-stone-700/60 mt-1">{s.noHistory}</p> : <ul className="divide-y divide-sand-200">{rest.map(row)}</ul>}</Box>
      {adding && <SendForm biz={biz} linen={linen.filter(i => i.business === biz && i.active && i.washed !== false)} item={item} lang={lang} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); toast(s.saved); load() }} />}
      {cur && <Detail b={cur} title={where(cur)} item={item} act={act} lang={lang} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); toast(s.saved); load() }} />}
      {setup && <ListEditor<Omit<LinenItem, 'id'> & { id?: number }> title={`Laundry list, ${BUSINESS_LABEL[biz]}`} rows={linen.filter(i => i.business === biz)} blank={{ business: biz, name: '', name_ar: '', active: true, washed: true }} info={i => i.washed === false ? 'Counted, never sent to the laundry' : ''} onSave={i => api.saveLinen(i)}
        fields={(i, set) => <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={i.washed !== false} onChange={e => set({ washed: e.target.checked })} /> Goes to the laundry</label>} onClose={() => setSetup(false)} onSaved={load} />}
    </div>
  )
}

/** A number with minus and plus, easy to tap. */
function Count({ label, hint, value, max = 999, onChange }: { label: string; hint?: string; value: number; max?: number; onChange(n: number): void }) {
  const set = (n: number) => onChange(Math.max(0, Math.min(max, Math.trunc(n) || 0)))
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-sm font-medium min-w-0 break-words">{label}{hint && <span className="text-stone-700/60 font-normal"> {hint}</span>}</span>
      <span dir="ltr" className="flex items-center gap-1 shrink-0">
        <button type="button" className="btn-outline !px-0 w-11 text-lg" aria-label={`${label} -1`} onClick={() => set(value - 1)}>−</button>
        <input className="input !w-16 text-center tabular-nums" type="number" inputMode="numeric" min={0} max={max} aria-label={label} value={value || ''} placeholder="0" onChange={e => set(Number(e.target.value))} />
        <button type="button" className="btn-outline !px-0 w-11 text-lg" aria-label={`${label} +1`} onClick={() => set(value + 1)}>+</button>
      </span>
    </div>
  )
}
const toLines = (n: Record<number, number>) => Object.entries(n).filter(([, q]) => q > 0).map(([item, qty]) => ({ item: Number(item), qty }))

function SendForm({ biz, linen, item, lang, onClose, onSaved }: { biz: Business; linen: LinenItem[]; item(id: number): string; lang: Lang; onClose(): void; onSaved(): void }) {
  const { units, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [n, setN] = useState<Record<number, number>>({})
  const [unit, setUnit] = useState('')
  const [note, setNote] = useState('')
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const lines = toLines(n)
    if (who.missing) return toast(s.needName, 'err')
    if (!lines.length) return toast(s.writeQty, 'err')
    run(() => api.sendLaundry({ unit_id: Number(unit) || null, note, lines, name: who.name }), onSaved)
  }
  return (
    <Modal title={`${s.sendLaundry.replace('+ ', '')}: ${BUSINESS_LABEL[biz]}`} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {who.field(lang)}
        <label className="block"><span className="label">{s.fromUnit}</span><select className="input" value={unit} onChange={e => setUnit(e.target.value)}><option value="">{s.severalUnits}</option>{units.filter(u => u.active && u.business === biz).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <div>{linen.map(i => <Count key={i.id} label={item(i.id)} value={n[i.id] ?? 0} onChange={q => setN({ ...n, [i.id]: q })} />)}</div>
        <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function Detail({ b, title, item, act, lang, onClose, onChanged }: { b: Batch; title: string; item(id: number): string; act: boolean; lang: Lang; onClose(): void; onChanged(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const open = b.lines.filter(l => l.sent > l.returned)
  const [n, setN] = useState<Record<number, number>>({})
  const [close, setClose] = useState(false)
  const [note, setNote] = useState('')
  const got = open.reduce((t, l) => t + (n[l.item_id] ?? 0), 0), all = open.reduce((t, l) => t + l.sent - l.returned, 0)
  const receive = act && (b.status === 'out' || b.status === 'missing')
  const mayCancel = b.status === 'out' && b.lines.every(l => l.returned === 0) && (can(me?.role, 'edit') || (me?.role === 'staff' && b.sent_by === me.id && age(b) === 0))
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (!got && !close) return toast(s.writeQty, 'err')
    run(() => api.receiveLaundry(b.id, { lines: toLines(n), close: close && got < all, note, name: who.name }), onChanged)
  }
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p>{s.sentBy} <b>{b.sent_by_name}</b>, {fmtDateTime(b.sent_at)}{b.status !== 'cancelled' && b.closed_at && <><br />{s.receivedBy} <b>{b.closed_by_name}</b>, {fmtDateTime(b.closed_at)}</>}</p>
        {[b.note, b.close_note].filter(Boolean).map((t, i) => <p key={i} dir="auto" className="bg-sand-100 rounded-xl p-3 break-words">{t}</p>)}
        <table className="w-full"><thead><tr><th className="th !px-0"></th><th className="th !text-end">{s.sentCol}</th><th className="th !text-end !pe-0">{s.back}</th></tr></thead>
          <tbody>{b.lines.map(l => <tr key={l.item_id}><td className="td !px-0 !whitespace-normal">{item(l.item_id)}</td><td className="td text-end tabular-nums">{l.sent}</td><td className={`td !pe-0 text-end tabular-nums ${b.status === 'missing' && l.returned < l.sent ? 'text-red-700 font-semibold' : ''}`}>{l.returned}</td></tr>)}</tbody></table>
        {receive && <form onSubmit={send} className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h3 className="text-lg font-semibold">{b.status === 'missing' ? s.found : s.countBack}</h3><button type="button" className="btn-outline" onClick={() => setN(Object.fromEntries(open.map(l => [l.item_id, l.sent - l.returned])))}>{s.allBack}</button></div>
          {who.field(lang)}
          <div>{open.map(l => <Count key={l.item_id} label={item(l.item_id)} hint={s.ofSent(l.sent - l.returned)} max={l.sent - l.returned} value={n[l.item_id] ?? 0} onChange={q => setN({ ...n, [l.item_id]: q })} />)}</div>
          {b.status === 'out' && got < all && <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={close} onChange={e => setClose(e.target.checked)} /> {s.closeMissing}</label>}
          <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
          <button className="btn-primary w-full !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button>
        </form>}
        {mayCancel && <button className="btn-danger w-full" disabled={busy} onClick={() => who.missing ? toast(s.needName, 'err') : run(() => api.cancelLaundry(b.id, who.name), onChanged)}>{s.cancelLaundry}</button>}
      </div>
    </Modal>
  )
}
