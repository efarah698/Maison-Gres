import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { isShopLabel } from '../lib/barcode'
import { L, type Lang } from '../lib/lang'
import type { StockBarcode, StockItem } from '../lib/types'
import Camera from './Camera'
import { useAction, useStaffName } from './TaskBits'
import { Modal } from './ui'

/** After a facture: the items that have no barcode yet, new ones first. Scan each once, or leave it (fruit has none). */
export default function AskCodes({ items, fresh, codes, lang, onClose }: { items: StockItem[]; fresh: number[]; codes: StockBarcode[]; lang: Lang; onClose(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [cur, setCur] = useState<StockItem | null>(null)
  const [code, setCode] = useState('')
  const [pack, setPack] = useState('1')
  const [done, setDone] = useState<Record<number, string>>({})
  const [camera, setCamera] = useState(false) // once on, it stays on: see Camera
  const name = (i: StockItem) => (lang === 'ar' && i.name_ar) || i.name
  const scanned = (c: string) => {
    if (isShopLabel(c)) return toast(s.shopLabel, 'err')
    const other = codes.find(b => b.code === c)
    if (other || Object.values(done).includes(c)) return toast(s.codeTaken, 'err')
    setCode(c); setPack('1')
  }
  const save = () => {
    if (who.missing) return toast(s.needName, 'err')
    if (!(Number(pack) > 0)) return toast(s.badQty, 'err')
    run(() => api.linkBarcode(code, cur!.id, Number(pack), who.name), () => { setDone({ ...done, [cur!.id]: code }); setCur(null); setCode('') })
  }
  return (
    <Modal title={s.addCodes} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="rounded-xl bg-emerald-50 text-emerald-900 p-3">✓ {s.factureSaved}</p>
        <p>{s.addCodesHint}</p>
        {who.field(lang)}
        {cur && <h3 className="text-2xl font-semibold break-words">{name(cur)}</h3>}
        {camera && <Camera paused={!cur || !!code} lang={lang} onCode={scanned} />}
        {cur && code && <form className="space-y-3" onSubmit={e => { e.preventDefault(); save() }}>
          <p>{s.codes}: <b dir="ltr" className="tabular-nums">{code}</b></p>
          <label className="block"><span className="label">{s.oneScan} ({cur.measure})</span><input className="input !text-xl" type="number" inputMode="decimal" min={0} step="0.01" value={pack} onChange={e => setPack(e.target.value)} /><span className="text-xs text-stone-700/70">{s.oneScanHint}</span></label>
          <button className="btn-accent w-full !min-h-[52px]" disabled={busy}>{busy ? s.sending : s.remember}</button>
        </form>}
        {cur ? <button className="btn-ghost w-full" onClick={() => { setCur(null); setCode('') }}>{s.cancel}</button> : <>
          <ul className="card divide-y divide-sand-200">{items.map(i => <li key={i.id} className="flex items-center justify-between gap-3 px-3 py-2 min-h-[52px]">
            <span className="min-w-0 break-words"><b>{name(i)}</b>{fresh.includes(i.id) && <span className="badge bg-amber-100 text-amber-900 ms-2">{s.isNew}</span>}</span>
            {done[i.id] ? <span dir="ltr" className="text-emerald-800 tabular-nums">✓ {done[i.id]}</span> : <button className="btn-outline shrink-0" onClick={() => { setCur(i); setCamera(true) }}>{s.scanIt}</button>}
          </li>)}</ul>
          <button className="btn-primary w-full !min-h-[48px]" onClick={onClose}>{s.finish}</button>
        </>}
      </div>
    </Modal>
  )
}
