import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { cleanCode, isShopLabel } from '../lib/barcode'
import { L, type Lang } from '../lib/lang'
import type { MoveKind, StockBarcode, StockItem, StockTeam } from '../lib/types'
import { useAction, useStaffName } from './TaskBits'
import Camera from './Camera'
import { Modal } from './ui'

const round = (n: number) => Math.round(n * 100) / 100

/** Take out, add or count: scan the barcode or choose from the list, check the quantity, confirm. Then the next one. */
export default function StockScan({ kind, team, items, codes, lang, onClose, onChanged, onNew }: { kind: MoveKind; team: StockTeam; items: StockItem[]; codes: StockBarcode[]; lang: Lang; onClose(): void; onChanged(): void; onNew?(code: string): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [id, setId] = useState<number | null>(null)
  const [qty, setQty] = useState('1')
  const [code, setCode] = useState('') // not known yet
  const [pack, setPack] = useState('1')
  const [done, setDone] = useState<string[]>([])
  const [recent, setRecent] = useState<number[]>([])
  useEffect(() => { api.listStockLog(team).then(l => setRecent([...new Set(l.filter(m => m.kind === kind).map(m => m.item_id))].slice(0, 8))).catch(() => { /* only the order of the list */ }) }, [team, kind])
  const on = items.filter(i => i.active)
  const item = on.find(i => i.id === id)
  const name = (i: StockItem) => (lang === 'ar' && i.name_ar) || i.name
  const verb = { in: s.putIn, out: s.takeOut, count: s.count }[kind], counting = kind === 'count'
  const reset = () => { setId(null); setCode(''); setPack('1') }
  const choose = (i: StockItem, n = 1) => { setId(i.id); setQty(counting ? '' : String(n)) }

  const scanned = (c: string) => {
    const hits = codes.filter(b => b.code === c).map(b => ({ b, i: on.find(x => x.id === b.item_id) })).filter(h => h.i)
    const hit = hits.find(h => h.i!.team === team) ?? hits[0]
    if (hit) return choose(hit.i!, hit.b.pack)
    if (isShopLabel(c)) return toast(s.shopLabel, 'err')
    setCode(c)
  }
  const link = () => {
    const n = Number(pack)
    if (who.missing) return toast(s.needName, 'err')
    if (!(n > 0)) return toast(s.badQty, 'err')
    run(() => api.linkBarcode(code, id!, n, who.name), () => { setCode(''); setPack('1'); setQty(counting ? '' : String(n)); onChanged() })
  }
  const save = () => {
    const n = Number(qty)
    if (who.missing) return toast(s.needName, 'err')
    if (counting ? qty.trim() === '' || !(n >= 0) : !(n >= 0.01)) return toast(s.badQty, 'err')
    run(async () => {
      // On an error the list is loaded again: with a bad connection it may have been saved all the same
      try { await api.moveStock(item!.id, kind, n, '', who.name) } catch (e) { onChanged(); throw e }
    }, () => {
      const left = round(kind === 'in' ? item!.qty + n : item!.qty - n)
      setDone([counting ? `${name(item!)}: ${n} ${item!.measure}, ${s.countedDone}` : `${name(item!)}: ${kind === 'in' ? '+' : '−'}${n} ${item!.measure}, ${s.nowLeft(String(left))}`, ...done].slice(0, 5)); reset(); onChanged()
    })
  }
  return (
    <Modal title={`${verb}: ${s.stockOf[team]}`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        {kind === 'in' && <p className="rounded-xl bg-amber-100 text-amber-900 p-3">{s.hasFacture}</p>}
        {who.field(lang)}
        <Camera paused={!!item || !!code || busy} lang={lang} onCode={scanned} />

        {item && !code && <form className="space-y-4" onSubmit={e => { e.preventDefault(); save() }}>
          <div><h3 className="text-2xl font-semibold break-words">{name(item)}</h3><p className="text-stone-700/70">{counting ? s.countHint : `${item.qty} ${item.measure} ${s.inStock}`}{item.team !== team && ` · ${s.stockOf[item.team]}`}</p></div>
          <div className="flex items-stretch gap-2" dir="ltr">
            <button type="button" className="btn-outline !text-2xl w-16 !min-h-[56px]" aria-label="-1" disabled={Number(qty) <= (counting ? 0 : 1)} onClick={() => setQty(String(round(Number(qty) - 1)))}>−</button>
            <input className="input !text-2xl text-center flex-1 min-w-0" type="number" inputMode="decimal" min={0} step="0.01" aria-label={`${s.quantity} (${item.measure})`} value={qty} onChange={e => setQty(e.target.value)} />
            <button type="button" className="btn-outline !text-2xl w-16 !min-h-[56px]" aria-label="+1" onClick={() => setQty(String(round((Number(qty) || 0) + 1)))}>+</button>
          </div>
          <div className="flex gap-2"><button className="btn-accent flex-1 !min-h-[52px] !text-base" disabled={busy}>{busy ? s.sending : `${verb}: ${qty || '…'}`}</button><button type="button" className="btn-ghost" disabled={busy} onClick={reset}>{s.cancel}</button></div>
        </form>}

        {code && <div className="space-y-3">
          <p className="rounded-xl bg-amber-100 text-amber-900 p-3"><b>{s.newCode} <span dir="ltr" className="tabular-nums">{code}</span></b><span className="block">{s.whichItem}</span></p>
          {item ? <form className="space-y-3" onSubmit={e => { e.preventDefault(); link() }}>
            <div className="flex items-center justify-between gap-3"><h3 className="text-2xl font-semibold break-words">{name(item)}</h3><button type="button" className="btn-outline" onClick={() => setId(null)}>{s.change}</button></div>
            <label className="block"><span className="label">{s.oneScan} ({item.measure})</span><input className="input !text-xl" type="number" inputMode="decimal" min={0} step="0.01" value={pack} onChange={e => setPack(e.target.value)} /><span className="text-xs text-stone-700/70">{s.oneScanHint}</span></label>
            <div className="flex gap-2"><button className="btn-accent flex-1 !min-h-[52px]" disabled={busy}>{busy ? s.sending : s.remember}</button><button type="button" className="btn-ghost" disabled={busy} onClick={reset}>{s.cancel}</button></div>
          </form> : <>
            <Pick items={on.filter(i => i.team === team)} recent={[]} blind={counting} lang={lang} onPick={i => setId(i.id)} />
            <div className="flex gap-2">{onNew && <button className="btn-outline flex-1" onClick={() => onNew(code)}>{s.newItem}</button>}<button className="btn-ghost flex-1" onClick={reset}>{s.cancel}</button></div>
          </>}
        </div>}

        {!item && !code && <>
          {done.length > 0 && <ul aria-live="polite" className="rounded-xl bg-emerald-50 text-emerald-900 p-3 space-y-1">{done.map((d, i) => <li key={done.length - i} className={i ? 'opacity-60' : 'font-semibold'}>✓ {d}</li>)}</ul>}
          <div><h3 className="label">{s.orPick}</h3><Pick items={on.filter(i => i.team === team)} recent={recent} blind={counting} lang={lang} onPick={i => choose(i)} /></div>
          <Typed lang={lang} onCode={scanned} />
        </>}
      </div>
    </Modal>
  )
}

/** The items used last come first, so the usual bottle is one tap away. */
/** blind = counting: don't show what the app expects, so that people really count. */
function Pick({ items, recent, blind, lang, onPick }: { blind: boolean; items: StockItem[]; recent: number[]; lang: Lang; onPick(i: StockItem): void }) {
  const s = L[lang]
  const [find, setFind] = useState('')
  const rank = (i: StockItem) => { const r = recent.indexOf(i.id); return r < 0 ? 99 : r }
  const shown = items.filter(i => `${i.name} ${i.name_ar} ${i.category}`.toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
  return <>
    <input className="input mb-2" type="search" dir="auto" placeholder={s.search} aria-label={s.search} value={find} onChange={e => setFind(e.target.value)} />
    <ul className="card divide-y divide-sand-200 max-h-56 overflow-y-auto">{shown.length === 0 && <li className="p-3 text-stone-700/60">{s.noItems}</li>}{shown.map(i => (
      <li key={i.id}><button type="button" className="w-full flex items-center justify-between gap-3 px-3 py-2 min-h-[46px] text-start" onClick={() => onPick(i)}><span className="font-medium break-words min-w-0">{(lang === 'ar' && i.name_ar) || i.name}</span><span className="shrink-0 text-stone-700/70">{!blind && <b className="tabular-nums">{i.qty} </b>}{i.measure}</span></button></li>
    ))}</ul>
  </>
}

/** For a barcode the camera can't read: wet, torn or very small. */
function Typed({ lang, onCode }: { lang: Lang; onCode(code: string): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const [text, setText] = useState('')
  return <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); const c = cleanCode(text); if (c) { setText(''); onCode(c) } else toast(s.notCode, 'err') }}>
    <label className="block flex-1"><span className="label">{s.typeCode}</span><input className="input" dir="ltr" inputMode="numeric" autoComplete="off" maxLength={20} value={text} onChange={e => setText(e.target.value)} /></label>
    <button className="btn-outline" disabled={!text.trim()}>{s.find}</button>
  </form>
}
