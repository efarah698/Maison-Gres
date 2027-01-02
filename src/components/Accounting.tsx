import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { type BookingPayment, BUSINESS_LABEL, BUSINESSES, can, type AccountCategory, type AccountEntry, type Business, type EntryKind, type Facture, type StockItem } from '../lib/types'
import { download, errMsg, fmtDate, fmtDateTime, money, resortDay, resortToday, toCSV, toISO } from '../lib/util'
import FactureImport from './FactureImport'
import ListEditor from './ListEditor'
import { FactureLines } from './StockReport'
import { PhotoInput, Reason, TaskPhoto, useAction, useStaffName } from './TaskBits'
import { Empty, Modal } from './ui'

const sum = (l: AccountEntry[]) => l.reduce((n, e) => n + e.amount, 0)
const safe = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s) // typed text must not run as a formula in Excel

const BIZ: Record<Business, string> = { gres: 'bg-sand-200 text-stone-800', orea: 'bg-blue-100 text-blue-800' }

/** Income and expenses. Managers see everything, for each business; the kitchen sees only the expenses it added, without totals. */
export default function Accounting({ lang }: { lang: Lang }) {
  const { me, settings, version, toast } = useApp()
  const s = L[lang], cur = settings.currency
  const full = can(me?.role, 'monitor'), edit = can(me?.role, 'edit')
  const now = resortToday()
  const [period, setPeriod] = useState(now.slice(0, 7)) // '2027-01' or '2027'
  const [rows, setRows] = useState<AccountEntry[] | null>(null)
  const [paid, setPaid] = useState<BookingPayment[]>([])
  const [cats, setCats] = useState<AccountCategory[]>([])
  const [add, setAdd] = useState<EntryKind | null>(null)
  const [facture, setFacture] = useState(false)
  const [params, setParams] = useSearchParams()
  // "+ Add a bill" on the home page lands here with the form open
  useEffect(() => { if (params.get('add') === 'facture') { if (edit || me?.role === 'staff') setFacture(true); setParams({}, { replace: true }) } }, [params, setParams, edit, me])
  useEffect(() => { if (params.get('add') === 'bill') { if (edit) setAdd('expense'); setParams({}, { replace: true }) } }, [params, setParams, edit])
  const [biz, setBiz] = useState<Business | null>(null) // null = both
  const [open, setOpen] = useState<AccountEntry | null>(null)
  const [setup, setSetup] = useState(false)
  const year = period.length === 4
  const from = year ? `${period}-01-01` : `${period}-01`
  const to = year ? `${period}-12-31` : toISO(new Date(Number(period.slice(0, 4)), Number(period.slice(5)), 0))

  const load = useCallback(() => {
    let live = true // a slow answer for another month must not replace this one
    Promise.all([api.listEntries(from, to), api.listCategories(), full ? api.bookingIncome(from, to) : []])
      .then(([e, c, b]) => { if (live) { setRows(e); setCats(c); setPaid(b) } }).catch(e => { if (live) toast(errMsg(e), 'err') })
    return () => { live = false }
  }, [from, to, full, toast])
  useEffect(() => load(), [load, version])

  const move = (by: number) => { setRows(null); setPeriod(year ? String(Number(period) + by) : toISO(new Date(Number(period.slice(0, 4)), Number(period.slice(5)) - 1 + by, 1)).slice(0, 7)) }
  const catName = (id: number) => { const c = cats.find(x => x.id === id); return (lang === 'ar' && c?.name_ar) || c?.name || s.other }
  const booked: Record<Business, number> = { gres: 0, orea: 0 }
  for (const p of paid) booked[p.business] = Math.round((booked[p.business] + p.amount) * 100) / 100
  const payments = paid.filter(p => !biz || p.business === biz).sort((a, b) => b.paid_at.localeCompare(a.paid_at))
  const all = (rows ?? []).filter(e => !e.cancelled_at)
  const list = (rows ?? []).filter(e => !biz || e.business === biz), counted = all.filter(e => !biz || e.business === biz)
  const inc = counted.filter(e => e.kind === 'income'), exp = counted.filter(e => e.kind === 'expense')
  const of = (b: Business, kind: EntryKind) => sum(all.filter(e => e.business === b && e.kind === kind)) + (kind === 'income' ? booked[b] : 0)
  const cols = BUSINESSES.map(b => ({ name: BUSINESS_LABEL[b], inc: of(b, 'income'), exp: of(b, 'expense') }))
  const total = { name: 'Both', inc: cols[0].inc + cols[1].inc, exp: cols[0].exp + cols[1].exp }
  const bookedShown = biz ? booked[biz] : booked.gres + booked.orea
  const byCat = (l: AccountEntry[]) => [...new Set(l.map(e => e.category_id))].map(id => ({ name: catName(id), total: sum(l.filter(e => e.category_id === id)) })).sort((a, b) => b.total - a.total)
  const days = [...new Set(list.map(e => e.day))]
  const csv = () => download(`accounting-${biz ?? 'both'}-${period}.csv`, toCSV([
    ...payments.map(p => ({ date: p.paid_at, business: BUSINESS_LABEL[p.business], type: 'income', category: 'Booking payment', amount: p.amount, note: safe(`${p.unit}, ${p.guest}, ${p.check_in} to ${p.check_out}`), added_by: '', status: p.cancelled ? 'booking cancelled' : p.over > 0 ? `paid ${p.over} more than the total` : '' })),
    ...list.map(e => ({ date: e.day, business: BUSINESS_LABEL[e.business], type: e.kind, category: safe(catName(e.category_id)), amount: e.amount, note: safe(e.note), added_by: safe(e.created_by_name), status: e.cancelled_at ? `cancelled: ${e.cancel_reason}` : '' })),
  ]), 'text/csv')

  return (
    <div>
      {!full && <p className="text-sm text-stone-700/70 -mt-2 mb-4">{s.kitchenOnly}</p>}
      {(edit || !full) && <div className="grid grid-cols-2 gap-2 mb-4 md:max-w-sm no-print"><button className={`btn-accent !min-h-[48px] ${edit ? '' : 'col-span-2'}`} onClick={() => setAdd('expense')}>{s.addExpense}</button>{edit && <button className="btn-primary !min-h-[48px]" onClick={() => setAdd('income')}>{s.addIncome}</button>}<button className="btn-outline col-span-2 !min-h-[48px]" onClick={() => setFacture(true)}>{s.addFacture}</button></div>}
      <div className="flex flex-wrap items-center gap-1 mb-4">
        <button className="btn-ghost !px-3 rtl:-scale-x-100 no-print" aria-label="Previous" onClick={() => move(-1)}>‹</button>
        <b className="text-sm min-w-[8rem] text-center">{year ? period : new Date(from + 'T12:00').toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', { month: 'long', year: 'numeric' })}</b>
        <button className="btn-ghost !px-3 rtl:-scale-x-100 no-print" aria-label="Next" disabled={to >= now} onClick={() => move(1)}>›</button>
        {full && <div className="flex flex-wrap gap-1 no-print">
          <button className="btn-ghost" onClick={() => { setRows(null); setPeriod(year ? (period === now.slice(0, 4) ? now.slice(0, 7) : `${period}-01`) : period.slice(0, 4)) }}>{year ? 'By month' : 'Whole year'}</button>
          <button className="btn-outline" disabled={!rows} onClick={csv}>Export CSV</button>
          {edit && <button className="btn-outline" onClick={() => setSetup(true)}>Categories</button>}
        </div>}
      </div>

      {rows === null ? <Empty>…</Empty> : <>
        {full && <>
          <div className="card mb-4 overflow-x-auto"><table className="w-full text-xs sm:text-sm">
            <thead><tr><th className="th !px-2"></th>{[...cols, total].map(c => <th key={c.name} className="th !text-right !px-2">{c.name}</th>)}</tr></thead>
            <tbody>
              <tr><td className="td !px-2">Income</td>{[...cols, total].map(c => <td key={c.name} className="td !px-2 text-right tabular-nums">{money(c.inc, cur)}</td>)}</tr>
              <tr><td className="td !px-2">Expenses</td>{[...cols, total].map(c => <td key={c.name} className="td !px-2 text-right tabular-nums">{money(c.exp, cur)}</td>)}</tr>
              <tr className="font-semibold"><td className="td !px-2">Profit</td>{[...cols, total].map(c => <td key={c.name} className={`td !px-2 text-right tabular-nums ${c.inc < c.exp ? 'text-red-700' : 'text-emerald-800'}`}>{money(c.inc - c.exp, cur)}</td>)}</tr>
            </tbody>
          </table></div>
          <p className="text-xs text-stone-700/60 -mt-2 mb-4">Booking payments count on the day they were recorded as paid, under the business of the unit.</p>
          <div className="flex gap-1 mb-4 no-print">{([[null, 'Both'], ...BUSINESSES.map(b => [b, BUSINESS_LABEL[b]])] as [Business | null, string][]).map(([b, l]) => <button key={l} aria-pressed={biz === b} onClick={() => setBiz(b)} className={`px-3 py-1.5 rounded-full text-sm ${biz === b ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{l}</button>)}</div>
          <div className="grid md:grid-cols-2 gap-4 items-start mb-4">
            {([['Income', [{ name: 'Booking payments (automatic)', total: bookedShown }, ...byCat(inc)]], ['Expenses', byCat(exp)]] as const).map(([title, l]) => (
              <section key={title} className="card p-4"><h2 className="text-xl font-semibold mb-1">{title}</h2>
                {l.length === 0 && <p className="text-sm text-stone-700/60">{s.noEntries}</p>}
                <ul className="divide-y divide-sand-200 text-sm">{l.map((c, i) => <li key={i} className="flex justify-between gap-3 py-2"><span>{c.name}</span><span className="tabular-nums">{money(c.total, cur)}</span></li>)}</ul>
              </section>
            ))}
          </div>
        </>}
        {full && payments.length > 0 && <details className="card px-4 py-3 mb-4">
          <summary className="cursor-pointer font-medium min-h-[32px]">Booking payments, one by one ({payments.length}): {money(bookedShown, cur)}</summary>
          <ul className="divide-y divide-sand-200 mt-2">{payments.map(p => {
            const body = <><span className="min-w-0"><b>{p.unit}</b> <span className={`badge ${BIZ[p.business]}`}>{BUSINESS_LABEL[p.business]}</span><span dir="auto" className="block break-words">{p.guest}</span><span className="block text-xs text-stone-700/60">Stay {fmtDate(p.check_in)} to {fmtDate(p.check_out)} · booking total {money(p.total, cur)} · paid {fmtDate(p.paid_at)}{p.note && ` · ${p.note}`}</span>
              {p.over > 0 && !p.cancelled && <span className="block text-xs text-red-700">This booking was paid {money(p.over, cur)} more than its total</span>}{p.cancelled && <span className="block text-xs text-red-700">The booking is cancelled, the payment still counts. Delete it if the money was returned.</span>}</span>
              <span dir="ltr" className="tabular-nums font-semibold shrink-0">{money(p.amount, cur)}</span></>
            const row = 'w-full flex items-center justify-between gap-3 py-2.5 min-h-[48px] text-start text-sm'
            return <li key={p.id}>{edit ? <button className={row} onClick={() => setParams({ booking: p.reservation_id, on: p.check_in })}>{body}</button> : <div className={row}>{body}</div>}</li>
          })}</ul>
        </details>}
        {list.length === 0 ? <div className="card"><Empty>{s.noEntries}</Empty></div> : days.map(d => (
          <section key={d} className="card px-4 py-3 mb-3">
            <h2 className="text-sm font-semibold font-sans text-stone-700/70">{new Date(d + 'T12:00').toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
            <ul className="divide-y divide-sand-200">{list.filter(e => e.day === d).map(e => (
              <li key={e.id}><button className="w-full flex items-center justify-between gap-3 py-2.5 min-h-[48px] text-start text-sm" onClick={() => setOpen(e)}>
                <span className={`min-w-0 ${e.cancelled_at ? 'opacity-60' : ''}`}><b>{catName(e.category_id)}</b> <span className={`badge ${BIZ[e.business]}`}>{BUSINESS_LABEL[e.business]}</span>{e.photo_path && ' 📷'}{e.note && <span dir="auto" className="block break-words">{e.note}</span>}<span className="block text-xs text-stone-700/60">{e.created_by_name}{e.cancelled_at && ` · ${s.cancelled}`}</span></span>
                <span dir="ltr" className={`tabular-nums font-semibold shrink-0 ${e.cancelled_at ? 'line-through opacity-60' : e.kind === 'income' ? 'text-emerald-800' : ''}`}>{e.kind === 'income' ? '+' : '−'} {money(e.amount, cur)}</span>
              </button></li>
            ))}</ul>
          </section>
        ))}
      </>}

      {add && <EntryForm kind={add} cats={cats.filter(c => c.kind === add && c.active)} lang={lang} onClose={() => setAdd(null)} onSaved={day => { setAdd(null); toast(s.saved); if (!day.startsWith(period)) { setRows(null); setPeriod(day.slice(0, 7)) } else load() }} />}
      {facture && <FactureImport cats={cats} lang={lang} onClose={() => setFacture(false)} onSaved={day => { setFacture(false); if (!day.startsWith(period)) { setRows(null); setPeriod(day.slice(0, 7)) } else load() }} />}
      {open && <EntryDetail e={open} category={catName(open.category_id)} lang={lang} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); toast(s.saved); load() }} />}
      {setup && <ListEditor<Omit<AccountCategory, 'id'> & { id?: number }> title="Categories" rows={cats} blank={{ kind: 'expense', name: '', name_ar: '', kitchen: false, active: true }} info={c => `${c.kind === 'income' ? 'Income' : 'Expense'}${c.kitchen ? ' · the kitchen can use it' : ''}`}
        fields={(c, set) => <>
          {!c.id && <label className="block"><span className="label">Type</span><select className="input" value={c.kind} onChange={e => set({ kind: e.target.value as EntryKind })}><option value="expense">Expense</option><option value="income">Income</option></select></label>}
          {c.kind === 'expense' && <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={c.kitchen} onChange={e => set({ kitchen: e.target.checked })} /> The kitchen team can see and use it</label>}
        </>} onSave={c => api.saveCategory({ ...c, kitchen: c.kind === 'expense' && c.kitchen })} onClose={() => setSetup(false)} onSaved={load} />}
    </div>
  )
}

function EntryForm({ kind, cats, lang, onClose, onSaved }: { kind: EntryKind; cats: AccountCategory[]; lang: Lang; onClose(): void; onSaved(day: string): void }) {
  const { me, settings, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const must = me?.role === 'staff' && settings.receipt_required
  const [biz, setBiz] = useState<Business | null>(null) // no default: a wrong guess would file the bill under the wrong business
  const [amount, setAmount] = useState('')
  const [cat, setCat] = useState('')
  const [day, setDay] = useState(resortToday())
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (!biz) return toast(s.needBusiness, 'err')
    if (!(Number(amount) >= 0.01)) return toast(s.badAmount, 'err')
    if (!cat) return toast(s.badCategory, 'err')
    if (must && !photo) return toast(s.needReceipt, 'err')
    run(() => api.addEntry({ business: biz, kind, category_id: Number(cat), amount: Number(amount), day, note, photo, name: who.name }), () => onSaved(day))
  }
  return (
    <Modal title={s[kind]} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {who.field(lang)}
        <div><span className="label">{s.business}</span><div className="grid grid-cols-2 gap-2">{BUSINESSES.map(b => <button key={b} type="button" aria-pressed={biz === b} className={`${biz === b ? 'btn-primary' : 'btn-outline'} !min-h-[48px]`} onClick={() => setBiz(b)}>{biz === b && '✓ '}{BUSINESS_LABEL[b]}</button>)}</div></div>
        <label className="block"><span className="label">{s.money} ({settings.currency})</span><input className="input !text-xl" type="number" inputMode="decimal" step="0.01" min={0} value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="block"><span className="label">{s.category}</span><select className="input" value={cat} onChange={e => setCat(e.target.value)}><option value="">{s.choose}</option>{cats.map(c => <option key={c.id} value={c.id}>{(lang === 'ar' && c.name_ar) || c.name}</option>)}</select></label>
        <label className="block"><span className="label">{s.date}</span><input className="input" type="date" required max={resortToday()} value={day} onChange={e => setDay(e.target.value)} /></label>
        <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div><span className="label">{s.receipt}</span><PhotoInput photo={photo} onPhoto={setPhoto} must={must} lang={lang} /></div>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function EntryDetail({ e, category, lang, onClose, onChanged }: { e: AccountEntry; category: string; lang: Lang; onClose(): void; onChanged(): void }) {
  const { me, settings, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [no, setNo] = useState(false)
  const [fac, setFac] = useState<{ f: Facture; items: StockItem[] } | null>(null)
  useEffect(() => { if (e.kind === 'expense') api.listFactures({ entry: e.id }).then(async ([f]) => { if (f) setFac({ f, items: await api.listStock() }) }).catch(() => { /* the expense itself is shown */ }) }, [e.id, e.kind])
  const mayCancel = !e.cancelled_at && (can(me?.role, 'edit') || (me?.role === 'staff' && e.created_by === me.id && resortDay(new Date(e.created_at)) === resortToday()))
  return (
    <Modal title={category} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-baseline justify-between gap-3"><span>{s[e.kind]} · {BUSINESS_LABEL[e.business]} · {fmtDate(e.day, { day: 'numeric', month: 'long', year: 'numeric' })}</span><b className={`text-xl tabular-nums ${e.cancelled_at ? 'line-through opacity-60' : ''}`}>{money(e.amount, settings.currency)}</b></div>
        {e.note && <p dir="auto" className="bg-sand-100 rounded-xl p-3 break-words">{e.note}</p>}
        <p>{s.addedBy} <b>{e.created_by_name}</b>, {fmtDateTime(e.created_at)}</p>
        {e.cancelled_at && <p dir="auto" className="bg-red-100 text-red-800 rounded-xl p-3 break-words"><b>{s.cancelled}</b>: {e.cancel_reason} ({e.cancelled_by_name}, {fmtDateTime(e.cancelled_at)})</p>}
        {fac && <div><h3 className="text-lg font-semibold">{s.lines}</h3><FactureLines f={fac.f} items={fac.items} /></div>}
        <TaskPhoto path={e.photo_path} lang={lang} load={api.receiptUrl} />
        {mayCancel && (no ? <>{fac && <p className="rounded-xl bg-amber-100 text-amber-900 p-3">{s.cancelsStock}</p>}{who.field(lang)}<Reason label={s.whyCancel} send={s.cancelEntry} busy={busy} lang={lang} onCancel={() => setNo(false)} onSend={r => who.missing ? toast(s.needName, 'err') : run(() => api.cancelEntry(e.id, r, who.name), onChanged)} /></>
          : <button className="btn-danger w-full" onClick={() => setNo(true)}>{s.cancelEntry}</button>)}
      </div>
    </Modal>
  )
}
