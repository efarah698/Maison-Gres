import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { COLUMNS, instruction, itemKey, readFacture, sameUnit, similar, TEMPLATE } from '../lib/facture'
import { L, type Lang } from '../lib/lang'
import { csv, readSheets, type Cell } from '../lib/sheet'
import { BUSINESS_LABEL, BUSINESSES, can, stockTeams, type AccountCategory, type Business, type StockAlias, type StockBarcode, type StockItem, type StockTeam } from '../lib/types'
import { download, errMsg, money, resortToday } from '../lib/util'
import AskCodes from './AskCodes'
import { PhotoInput, useAction, useStaffName } from './TaskBits'
import { Modal } from './ui'

/** goes: '' = not decided, 'none' = not stock, 'new:kitchen' = a new item, '12' = that item. qty is in the measure of the item. */
interface Line { text: string; name: string; unit: string; pieces: number | null; how: string; goes: string; qty: string; amount: string; category: string; maybe: StockItem[] }
const num = (s: string) => s.trim() === '' ? NaN : Number(s)
const r2 = (n: number) => Math.round(n * 100) / 100

/** A facture file becomes one expense and its stock. Every line is shown and can be corrected before anything is saved. */
export default function FactureImport({ cats, lang, onClose, onSaved }: { cats: AccountCategory[]; lang: Lang; onClose(): void; onSaved(day: string): void }) {
  const { me, settings, toast } = useApp()
  const s = L[lang], cur = settings.currency
  const who = useStaffName()
  const { busy, run } = useAction()
  const staff = me?.role === 'staff', must = staff && settings.receipt_required
  const teams = stockTeams(me)
  const [items, setItems] = useState<StockItem[] | null>(null)
  const [aliases, setAliases] = useState<StockAlias[]>([])
  const [team, setTeam] = useState<StockTeam>(teams.includes('kitchen') ? 'kitchen' : teams[0])
  const [paste, setPaste] = useState('')
  const [lines, setLines] = useState<Line[] | null>(null)
  const [supplier, setSupplier] = useState(''), [number, setNumber] = useState(''), [day, setDay] = useState(''), [total, setTotal] = useState(''), [money_, setMoney] = useState(''), [rate, setRate] = useState('')
  const [biz, setBiz] = useState<Business | null>(null)
  const [cat, setCat] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [gapOk, setGapOk] = useState(false)
  const [twin, setTwin] = useState(false) // an expense of the same amount on that day: maybe this bill, added by hand
  const [ask, setAsk] = useState<{ items: StockItem[]; fresh: number[]; codes: StockBarcode[] } | null>(null)
  const instr = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { Promise.all([api.listStock(), api.listAliases()]).then(([i, a]) => { setItems(i.filter(x => x.active)); setAliases(a) }).catch(e => toast(errMsg(e), 'err')) }, [toast])

  const sum = useMemo(() => r2((lines ?? []).reduce((t, l) => t + (num(l.amount) || 0), 0)), [lines])
  const gap = r2(num(total) - sum), off = Number.isFinite(gap) && Math.abs(gap) > Math.max(0.05, num(total) * 0.0005)
  const foreign = !!money_ && money_ !== cur, k = foreign ? num(rate) : 1, cost = r2(num(total) / k)
  useEffect(() => {
    setTwin(false)
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !(cost > 0)) return
    let live = true
    api.listEntries(day, day).then(l => { if (live) setTwin(l.some(e => !e.cancelled_at && e.kind === 'expense' && Math.abs(e.amount - cost) < 0.01)) }).catch(() => { /* only a hint */ })
    return () => { live = false }
  }, [day, cost])

  /** Point a line at an item. If it is counted in something else than the facture says, the person writes the quantity. */
  const aim = (l: Line, goes: string): Line => {
    const i = items!.find(x => String(x.id) === goes)
    return { ...l, goes, qty: l.pieces === null || (i && !sameUnit(l.unit, i.measure)) ? '' : String(r2(l.pieces)) }
  }
  const use = (rows: Cell[][]) => {
    const f = readFacture(rows)
    setSupplier(f.supplier); setNumber(f.number); setDay(f.day); setTotal(f.total === null ? '' : String(f.total)); setMoney(f.currency); setRate(''); setGapOk(false)
    setLines(f.lines.map(l => {
      const line: Line = { text: l.text, name: l.item, unit: l.unit, pieces: l.cases === null ? null : l.cases * l.pack, how: l.cases !== null && l.pack !== 1 ? `${l.cases} × ${l.pack}` : '', goes: '', qty: '', amount: l.amount === null ? '' : String(l.amount), category: '', maybe: [] }
      if (!l.stock) return { ...line, goes: 'none' }
      const mine = [...items!].sort((a, b) => Number(b.team === team) - Number(a.team === team))
      const hit = mine.find(i => itemKey(i.name) === itemKey(l.item)) ?? mine.find(i => aliases.some(a => a.item_id === i.id && a.key === itemKey(l.text)))
      if (hit) return aim(line, String(hit.id))
      const maybe = similar(l.item, mine)
      return maybe.length ? { ...line, maybe } : aim(line, `new:${team}`)
    }))
  }
  const open = async (read: () => Promise<Cell[][][]>) => {
    try {
      const sheets = await read()
      use(sheets.find(r => r.some(x => x.some(c => /line.?total/i.test(String(c ?? ''))))) ?? sheets[0] ?? [])
    } catch (e) { toast(errMsg(e), 'err') }
  }
  const pasted = () => open(async () => {
    const all = paste.split(/\r?\n/), from = all.findIndex(l => /line_total/i.test(l) && /quantity/i.test(l)), end = all.findIndex((l, i) => i > from && l.trim().startsWith('```')) // Claude may write around it
    return [csv(all.slice(Math.max(0, from), end < 0 ? undefined : end).join('\n'))]
  })
  const copy = async () => {
    const t = instruction(items!)
    try { await navigator.clipboard.writeText(t); toast(s.copied) } catch { if (instr.current) { instr.current.hidden = false; instr.current.value = t; instr.current.select() } }
  }
  const set = (n: number, p: Partial<Line>) => setLines(lines!.map((l, i) => i === n ? { ...l, ...p } : l))
  const wrong = (l: Line) => !Number.isFinite(num(l.amount)) ? s.needAmount : l.goes === 'none' ? '' : !l.goes ? s.needItem : !(num(l.qty) > 0) ? s.badQty : l.goes.startsWith('new:') && !l.name.trim() ? s.needItemName : ''
  const bad = (lines ?? []).filter(wrong).length
  const send = () => {
    const no = who.missing ? s.needName : !supplier.trim() ? s.needSupplier : !day ? s.needDate : !(num(total) > 0) ? s.badAmount : foreign && !(k > 0) ? s.needRate : bad ? s.linesLeft(bad) : off && !gapOk ? s.sumWrong : !biz ? s.needBusiness : !cat ? s.badCategory : must && !photo ? s.needReceipt : ''
    if (no) return toast(no, 'err')
    run(async () => {
      const touched = await api.importFacture({ business: biz!, category_id: Number(cat), supplier, number, day, total: num(total), currency: money_, rate: k, photo, gap_ok: gapOk, name: who.name,
        lines: lines!.map(l => ({ text: l.text, amount: num(l.amount), ...(l.goes === 'none' ? {} : { qty: num(l.qty), ...(l.goes.startsWith('new:') ? { new_item: { team: l.goes.slice(4) as StockTeam, name: l.name.trim(), measure: l.unit || 'pcs', category: l.category.trim() } } : { item: Number(l.goes) }) }) })) })
      toast(s.factureSaved)
      // Saved. From here on nothing may look like a failure of the import.
      try {
        const [all, codes] = await Promise.all([api.listStock(), api.listBarcodes()])
        const ids = [...new Set(touched.map(t => t.item_id))].filter(id => !codes.some(c => c.item_id === id)), fresh = touched.filter(t => t.is_new).map(t => t.item_id)
        const list = all.filter(i => ids.includes(i.id)).sort((a, b) => Number(fresh.includes(b.id)) - Number(fresh.includes(a.id)))
        if (list.length) return setAsk({ items: list, fresh, codes })
      } catch { /* the next scan asks for it */ }
      onSaved(day)
    }, () => {})
  }

  if (ask) return <AskCodes {...ask} lang={lang} onClose={() => onSaved(day)} />
  const groups = [...new Set((items ?? []).map(i => i.category).filter(Boolean))]
  return (
    <Modal title={s.facture} onClose={onClose} wide>
      {!items ? <p className="text-sm">…</p> : !lines ? <div className="space-y-5 text-sm">
        <section className="space-y-2"><h3 className="text-lg font-semibold">1. {s.step1}</h3><p className="text-stone-700/80">{s.step1Hint}</p>
          <button className="btn-primary w-full !min-h-[48px]" onClick={copy}>{s.copyInstr}</button><textarea ref={instr} hidden readOnly rows={5} className="input !text-xs" aria-label={s.copyInstr} />
          <p className="text-xs text-stone-700/60">{s.instrNames}</p></section>
        <section className="space-y-2"><h3 className="text-lg font-semibold">2. {s.step2}</h3>
          <label className="btn-accent w-full !min-h-[48px] cursor-pointer">{s.chooseFile}<input type="file" accept=".csv,.xlsx,text/csv,text/plain,text/comma-separated-values,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={e => { const f = e.target.files?.[0]; if (f) open(async () => (await readSheets(f)).map(x => x.rows)); e.target.value = '' }} /></label>
          <label className="block"><span className="label">{s.orPaste}</span><textarea className="input !text-xs font-mono" dir="ltr" rows={4} placeholder={COLUMNS.slice(0, 4).join(',') + ',…'} value={paste} onChange={e => setPaste(e.target.value)} /></label>
          {paste.trim() && <button className="btn-primary w-full" onClick={pasted}>{s.continue}</button>}</section>
        <button className="btn-ghost w-full" onClick={() => download('facture-template.csv', '\uFEFF' + TEMPLATE, 'text/csv')}>{s.template}</button>
      </div> : <form className="space-y-5 text-sm" onSubmit={e => { e.preventDefault(); send() }}>
        <p className="rounded-xl bg-amber-100 text-amber-900 p-3">{s.checkPaper}</p>
        {who.field(lang)}
        <div className="grid grid-cols-2 gap-3">
          <label className="block col-span-2 sm:col-span-1"><span className="label">{s.supplier}</span><input className="input" dir="auto" maxLength={100} value={supplier} onChange={e => setSupplier(e.target.value)} /></label>
          <label className="block"><span className="label">{s.factureNo}</span><input className="input" dir="auto" maxLength={40} value={number} onChange={e => setNumber(e.target.value)} /></label>
          <label className="block"><span className="label">{s.date}</span><input className="input" type="date" max={resortToday()} value={day} onChange={e => setDay(e.target.value)} /></label>
          <label className="block"><span className="label">{s.factureTotal} ({money_ || cur})</span><input className="input" type="number" inputMode="decimal" step="0.01" min={0} value={total} onChange={e => { setTotal(e.target.value); setGapOk(false) }} /></label>
          {foreign && <label className="block"><span className="label">{s.rate(cur, money_)}</span><input className="input" type="number" inputMode="decimal" step="any" min={0} value={rate} onChange={e => setRate(e.target.value)} />{cost > 0 && <span className="text-xs text-stone-700/70">= {money(cost, cur)}</span>}</label>}
        </div>
        {!number.trim() && <p className="text-amber-900">{s.noNumber}</p>}
        {twin && <p className="rounded-xl bg-red-100 text-red-800 p-3">{s.sameExpense(money(cost, cur))}</p>}
        {teams.length > 1 && <div><span className="label">{s.newGoTo}</span><div className="grid grid-cols-2 gap-2">{teams.map(t => <button key={t} type="button" aria-pressed={team === t} className={team === t ? 'btn-primary' : 'btn-outline'} onClick={() => { setTeam(t); setLines(lines.map(l => l.goes.startsWith('new:') ? { ...l, goes: `new:${t}` } : l)) }}>{s.stockOf[t]}</button>)}</div></div>}

        <ul className="space-y-3">{lines.map((l, n) => {
          const item = items.find(i => String(i.id) === l.goes), fresh = l.goes.startsWith('new:'), no = wrong(l)
          return <li key={n} className={`card p-3 space-y-2 ${no ? '!border-red-300' : ''}`}>
            <div className="flex justify-between gap-3"><b dir="auto" className="break-words min-w-0">{n + 1}. {l.text}</b>{l.how && <span dir="ltr" className="shrink-0 tabular-nums">{l.how}</span>}</div>
            <select className="input" aria-label={`${s.item} ${n + 1}`} value={l.goes} onChange={e => set(n, aim(l, e.target.value))}>
              <option value="">{l.maybe.length ? s.whichOne : s.choose}</option>
              {l.maybe.length > 0 && <optgroup label={s.looksLike}>{l.maybe.map(i => <option key={i.id} value={i.id}>{i.name} ({i.measure})</option>)}</optgroup>}
              {teams.map(t => <option key={t} value={`new:${t}`}>+ {s.newItemIn(s.stockOf[t])}</option>)}
              <option value="none">{s.notStock}</option>
              {teams.map(t => <optgroup key={t} label={s.stockOf[t]}>{items.filter(i => i.team === t && !l.maybe.includes(i)).map(i => <option key={i.id} value={i.id}>{i.name} ({i.measure})</option>)}</optgroup>)}
            </select>
            {fresh && <div className="grid grid-cols-2 gap-2">
              <label className="block col-span-2"><span className="label">{s.itemName}</span><input className="input" dir="auto" maxLength={80} value={l.name} onChange={e => set(n, { name: e.target.value })} /></label>
              <label className="block"><span className="label">{s.countedIn}</span><input className="input" maxLength={20} placeholder="pcs" value={l.unit} onChange={e => set(n, { unit: e.target.value })} /></label>
              <label className="block"><span className="label">{s.group}</span><input className="input" list="mg-facture-groups" maxLength={40} value={l.category} onChange={e => set(n, { category: e.target.value })} /></label>
            </div>}
            {item && !sameUnit(l.unit, item.measure) && <p className="text-amber-900">{s.otherUnit(l.pieces === null ? '?' : String(l.pieces), l.unit, item.measure)}</p>}
            <div className="grid grid-cols-2 gap-2">
              {l.goes && l.goes !== 'none' ? <label className="block"><span className="label">{s.addsToStock} ({item?.measure ?? (l.unit || 'pcs')})</span><input className="input" type="number" inputMode="decimal" step="0.01" min={0} value={l.qty} onChange={e => set(n, { qty: e.target.value })} /></label> : <span />}
              <label className="block"><span className="label">{s.money} ({money_ || cur})</span><input className="input" type="number" inputMode="decimal" step="0.01" value={l.amount} onChange={e => { set(n, { amount: e.target.value }); setGapOk(false) }} /></label>
            </div>
            {no && <p className="text-red-700">{no}</p>}
          </li>
        })}</ul>
        <datalist id="mg-facture-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>

        <div className={`rounded-xl p-3 ${off ? 'bg-red-100 text-red-800' : 'bg-emerald-50 text-emerald-900'}`}>
          <p>{s.linesSum}: <b dir="ltr" className="tabular-nums">{sum.toLocaleString('en-US')}</b> · {s.factureTotal}: <b dir="ltr" className="tabular-nums">{Number.isFinite(num(total)) ? num(total).toLocaleString('en-US') : '?'}</b> {money_ || cur} {!off && '✓'}</p>
          {off && <><p>{s.sumHint(gap.toLocaleString('en-US'))}</p><label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={gapOk} onChange={e => setGapOk(e.target.checked)} /> {s.saveAnyway}</label></>}
        </div>
        <div><span className="label">{s.business}</span><div className="grid grid-cols-2 gap-2">{BUSINESSES.map(b => <button key={b} type="button" aria-pressed={biz === b} className={`${biz === b ? 'btn-primary' : 'btn-outline'} !min-h-[48px]`} onClick={() => setBiz(b)}>{biz === b && '✓ '}{BUSINESS_LABEL[b]}</button>)}</div></div>
        <label className="block"><span className="label">{s.category}</span><select className="input" value={cat} onChange={e => setCat(e.target.value)}><option value="">{s.choose}</option>{cats.filter(c => c.kind === 'expense' && c.active && (can(me?.role, 'edit') || c.kitchen)).map(c => <option key={c.id} value={c.id}>{(lang === 'ar' && c.name_ar) || c.name}</option>)}</select></label>
        <div><span className="label">{s.receipt}</span><PhotoInput photo={photo} onPhoto={setPhoto} must={must} lang={lang} library /></div>
        <div className="flex gap-2"><button className="btn-accent flex-1 !min-h-[52px]" disabled={busy}>{busy ? s.sending : s.saveFacture}</button><button type="button" className="btn-ghost" disabled={busy} onClick={() => setLines(null)}>{s.backStep}</button></div>
      </form>}
    </Modal>
  )
}
