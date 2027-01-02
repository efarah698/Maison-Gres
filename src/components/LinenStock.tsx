import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { BUSINESS_LABEL, can, type Business, type LinenCount, type LinenItem, type LinenMove, type LinenStock as Owned } from '../lib/types'
import { errMsg, fmtDate, fmtDateTime, resortToday } from '../lib/util'
import { nextLinenCount } from './LinenDue'
import LinenImport from './LinenImport'
import { Box, useAction, useStaffName } from './TaskBits'
import { Empty, Modal } from './ui'

const total = (l: LinenCount['lines'][number]) => l.rooms + l.here + l.out
const diff = (l: LinenCount['lines'][number]) => l.expected === null ? 0 : total(l) - l.expected
const signed = (n: number) => n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0'

/** Every sheet and towel the resort owns, with a full count every 3 months. */
export default function LinenStock({ biz, lang }: { biz: Business; lang: Lang }) {
  const { me, version, toast, bump } = useApp()
  const s = L[lang]
  const act = can(me?.role, 'edit') || me?.role === 'staff'
  const [data, setData] = useState<{ linen: LinenItem[]; stock: Owned[]; counts: LinenCount[]; moves: LinenMove[] } | null>(null)
  const [open, setOpen] = useState<'count' | 'move' | 'import' | LinenItem | LinenCount | null>(null)
  const load = useCallback(() => Promise.all([api.listLinen(), api.linenStock(), api.listLinenCounts(), api.listLinenMoves()])
    .then(([linen, stock, counts, moves]) => setData({ linen, stock, counts, moves })).catch(e => toast(errMsg(e), 'err')), [toast])
  useEffect(() => { load() }, [load, version])
  if (!data) return <Empty>…</Empty>
  const { stock } = data, linen = data.linen.filter(i => i.business === biz)
  const counts = data.counts.filter(c => c.business === biz), moves = data.moves.filter(m => linen.some(i => i.id === m.item_id))
  const item = (id: number) => { const i = linen.find(x => x.id === id); return (lang === 'ar' && i?.name_ar) || i?.name || '?' }
  const active = linen.filter(i => i.active), of = (id: number) => stock.find(x => x.item_id === id)
  const next = nextLinenCount(counts), due = !next || next <= resortToday()
  const saved = () => { setOpen(null); toast(s.saved); load(); bump() }
  return (
    <div>
      <div className={`card p-4 mb-4 ${due ? '!border-clay-500/50' : ''}`}>
        <h2 className="text-xl font-semibold leading-tight">{!next ? s.linenFirst : due ? s.linenDue : `${s.nextCount}: ${fmtDate(next, { day: 'numeric', month: 'long', year: 'numeric' })}`}</h2>
        <p className="text-sm text-stone-700/70">{s.linenHint}</p>
        {!next && can(me?.role, 'edit') && <button className="btn-accent w-full md:w-auto !min-h-[48px] mt-3" onClick={() => setOpen('import')}>Import the first count from Excel</button>}
        {act && active.length > 0 && <div className="flex flex-wrap gap-2 mt-3">
          <button className={`${due ? 'btn-accent' : 'btn-outline'} flex-1 md:flex-none !min-h-[48px]`} onClick={() => setOpen('count')}>{s.countAll}</button>
          {next && <button className="btn-outline flex-1 md:flex-none !min-h-[48px]" onClick={() => setOpen('move')}>{s.boughtOrGone}</button>}</div>}
      </div>
      <Box title={`${s.linenStock}: ${BUSINESS_LABEL[biz]}`}>
        {active.length === 0 ? <Empty>{s.noItems}</Empty> : <ul className="divide-y divide-sand-200">{active.map(i => { const o = of(i.id); return (
          <li key={i.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0"><span className="font-medium break-words">{item(i.id)}</span>{!!o?.at_laundry && <span className="block text-xs text-stone-700/60">{s.atLaundry(o.at_laundry)}</span>}</span>
            {o?.owned == null ? <span className="flex items-center gap-2 shrink-0 text-xs text-stone-700/60">{s.notCounted}{act && next && <button className="btn-outline" aria-label={`${s.count}: ${item(i.id)}`} onClick={() => setOpen(i)}>{s.count}</button>}</span> : <b className="tabular-nums text-base shrink-0">{o.owned}</b>}
          </li>) })}</ul>}
      </Box>
      <Box title={s.pastCounts}>{counts.length === 0 ? <p className="text-sm text-stone-700/60 mt-1">{s.noHistory}</p> : <ul className="divide-y divide-sand-200">{counts.map(c => {
        const lost = c.lines.reduce((t, l) => t + Math.max(0, -diff(l)), 0), first = c.lines.every(l => l.expected === null)
        return <li key={c.id}><button className="w-full flex items-center justify-between gap-3 py-2.5 min-h-[52px] text-start text-sm" onClick={() => setOpen(c)}>
          <span><b>{fmtDateTime(c.counted_at)}</b><span className="block text-xs text-stone-700/60">{c.counted_by_name}</span></span>
          <span className={`badge shrink-0 ${c.cancelled_at || first ? 'bg-sand-200 text-stone-700' : lost ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}`}>{c.cancelled_at ? s.cancelled : first ? s.firstCount : lost ? s.nMissing(lost) : s.nothingMissing}</span></button></li> })}</ul>}</Box>
      {moves.length > 0 && <Box title={s.boughtOrGone}><ul className="divide-y divide-sand-200 text-sm">{moves.map(m => (
        <li key={m.id} className="py-2 flex justify-between gap-3"><span className="min-w-0">{m.kind === 'in' ? s.bought : s.thrown}: {item(m.item_id)}{m.note && <span dir="auto" className="block break-words text-stone-700/70">{m.note}</span>}<span className="block text-xs text-stone-700/60">{m.done_by_name}, {fmtDateTime(m.done_at)}</span></span><b dir="ltr" className="tabular-nums shrink-0">{signed(m.kind === 'in' ? m.qty : -m.qty)}</b></li>))}</ul></Box>}
      {open === 'count' && <CountForm linen={active} onSend={c => api.saveLinenCount(c)} title={`${s.countAll}: ${BUSINESS_LABEL[biz]}`} out={id => of(id)?.at_laundry ?? 0} item={item} lang={lang} onRefresh={load} onClose={() => setOpen(null)} onSaved={saved} />}
      {open === 'import' && <LinenImport linen={data.linen.filter(i => i.active)} biz={biz} onClose={() => setOpen(null)} onSaved={saved} />}
      {open === 'move' && <MoveForm title={`${s.boughtOrGone}: ${BUSINESS_LABEL[biz]}`} linen={active} item={item} lang={lang} onClose={() => setOpen(null)} onSaved={saved} />}
      {open && typeof open === 'object' && 'washed' in open && <CountForm linen={[open]} one onSend={c => api.countLinenItem(c.lines[0], c.name)} title={item(open.id)} out={id => of(id)?.at_laundry ?? 0} item={item} lang={lang} onRefresh={load} onClose={() => setOpen(null)} onSaved={saved} />}
      {open && typeof open === 'object' && 'lines' in open && <Detail c={open} item={item} latest={counts.find(c => !c.cancelled_at)?.id === open.id} lang={lang} onClose={() => setOpen(null)} onChanged={saved} />}
    </div>
  )
}

const isQty = (v?: string) => !!v && /^\d{1,4}$/.test(v)
type Numbers = Record<string, string> // "rooms-3": "12"

/** Counting takes a while, so the numbers are kept on the phone until they are sent. */
function CountForm({ linen, one, title, onSend, out, item, lang, onRefresh, onClose, onSaved }: { linen: LinenItem[]; /** Only one item, which has no number yet. */ one?: boolean; title: string; onSend(c: Parameters<typeof api.saveLinenCount>[0]): Promise<void>; out(id: number): number; item(id: number): string; lang: Lang; onRefresh(): Promise<unknown>; onClose(): void; onSaved(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const key = `mg-linen-count-${linen[0]?.business}-${me?.id}${one ? `-${linen[0].id}` : ''}`
  const [n, setN] = useState<Numbers>(() => { try { return JSON.parse(localStorage.getItem(key) || '{}') } catch { return {} } })
  const [note, setNote] = useState('')
  const set = (k: string, v: string) => { const x = { ...n, [k]: v }; setN(x); try { localStorage.setItem(key, JSON.stringify(x)) } catch { /* private mode */ } }
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (linen.some(i => !isQty(n[`rooms-${i.id}`]) || !isQty(n[`here-${i.id}`]))) return toast(s.countAllItems, 'err')
    run(async () => {
      try { await onSend({ lines: linen.map(i => ({ item: i.id, rooms: Number(n[`rooms-${i.id}`]), here: Number(n[`here-${i.id}`]), out: out(i.id) })), note, name: who.name }) }
      catch (x) { await onRefresh(); throw x } // laundry may have moved: show the new numbers
      try { localStorage.removeItem(key) } catch { /* private mode */ }
    }, onSaved)
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={send} className="space-y-4 text-sm" noValidate>
        {!one && <p className="text-stone-700/70">{s.countAllItems} {s.keptDraft}</p>}
        {who.field(lang)}
        {linen.map(i => (
          <fieldset key={i.id} className="rounded-xl bg-sand-100 p-3">
            <legend className="sr-only">{item(i.id)}</legend><p className="font-semibold mb-2" aria-hidden>{item(i.id)}</p>
            <div className="grid grid-cols-2 gap-3 items-end">{([['rooms', s.inUnits], ['here', s.inStore]] as const).map(([k, l]) => (
              <label key={k} className="block"><span className="label">{l}</span><input className="input text-center !text-lg tabular-nums" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={4} aria-label={`${item(i.id)}: ${l}`} value={n[`${k}-${i.id}`] ?? ''} onChange={e => set(`${k}-${i.id}`, e.target.value.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, ''))} /></label>))}</div>
            {out(i.id) > 0 && <p className="mt-2 text-stone-700/70">{s.atLaundryCol}: <b>{out(i.id)}</b></p>}
          </fieldset>
        ))}
        {!one && <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>}
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function MoveForm({ title, linen, item, lang, onClose, onSaved }: { title: string; linen: LinenItem[]; item(id: number): string; lang: Lang; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [kind, setKind] = useState<'in' | 'out'>('in')
  const [id, setId] = useState('')
  const [qty, setQty] = useState('')
  const [note, setNote] = useState('')
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (!id) return toast(s.choose, 'err')
    if (!(Number.isInteger(Number(qty)) && Number(qty) > 0)) return toast(s.writeQty, 'err')
    run(() => api.moveLinen(Number(id), kind, Number(qty), note, who.name), onSaved)
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {who.field(lang)}
        <div className="grid grid-cols-2 gap-2">{(['in', 'out'] as const).map(k => <button key={k} type="button" aria-pressed={kind === k} className={kind === k ? 'btn-primary' : 'btn-outline'} onClick={() => setKind(k)}>{k === 'in' ? s.bought : s.thrown}</button>)}</div>
        <label className="block"><span className="label">{s.item}</span><select className="input" value={id} onChange={e => setId(e.target.value)}><option value="">{s.choose}</option>{linen.map(i => <option key={i.id} value={i.id}>{item(i.id)}</option>)}</select></label>
        <label className="block"><span className="label">{s.quantity}</span><input className="input !text-xl" type="number" inputMode="numeric" min={1} max={9999} value={qty} onChange={e => setQty(e.target.value)} /></label>
        <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function Detail({ c, item, latest, lang, onClose, onChanged }: { c: LinenCount; item(id: number): string; latest: boolean; lang: Lang; onClose(): void; onChanged(): void }) {
  const { me } = useApp()
  const s = L[lang]
  const { busy, run } = useAction()
  return (
    <Modal title={`${s.linenStock}: ${BUSINESS_LABEL[c.business]}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p><b>{c.counted_by_name}</b>, {fmtDateTime(c.counted_at)}{c.imported && ' · Excel'}{c.cancelled_at && <><br />{s.cancelled}: {c.cancelled_by_name}, {fmtDateTime(c.cancelled_at)}</>}</p>
        {c.note && <p dir="auto" className="bg-sand-100 rounded-xl p-3 break-words">{c.note}</p>}
        <table className="w-full"><thead><tr><th className="th !px-0"></th>{(c.imported ? [s.total] : [s.unitsCol, s.storeCol, s.laundryCol, s.total, s.diff]).map(h => <th key={h} className="th !px-1 !text-end !text-[10px] !tracking-normal">{h}</th>)}</tr></thead>
          <tbody>{[...c.lines].sort((a, b) => a.item_id - b.item_id).map(l => <tr key={l.item_id}><td className="td !px-0 !whitespace-normal">{item(l.item_id)}{l.added_at && <span className="block text-xs text-stone-700/60">{l.added_by_name}, {fmtDateTime(l.added_at)}</span>}</td>{!c.imported && [l.rooms, l.here, l.out].map((q, k) => <td key={k} className="td !px-1 text-end tabular-nums">{q}</td>)}<td className="td !px-1 text-end tabular-nums font-semibold">{total(l)}</td>
            {!c.imported && <td dir="ltr" className={`td !px-1 text-end tabular-nums font-semibold ${diff(l) < 0 ? 'text-red-700' : ''}`}>{l.expected === null ? '·' : signed(diff(l))}</td>}</tr>)}</tbody></table>
        {latest && can(me?.role, 'edit') && <button className="btn-danger w-full" disabled={busy} onClick={() => confirm('Cancel this count? The numbers go back to the count before.') && run(() => api.cancelLinenCount(c.id, ''), onChanged)}>{s.cancelCount}</button>}
      </div>
    </Modal>
  )
}
