import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import type { MoveKind, StockItem, StockMove, StockTeam } from '../lib/types'
import { errMsg, fmtDate, resortDay } from '../lib/util'
import { Empty, Modal } from './ui'

/** Who took what, and when: every item of one stock together, latest first. */
export default function StockLog({ team, items, lang, onClose }: { team: StockTeam; items: StockItem[]; lang: Lang; onClose(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const [moves, setMoves] = useState<StockMove[] | null>(null)
  const [kind, setKind] = useState<MoveKind | null>('out')
  useEffect(() => { api.listStockLog(team).then(setMoves).catch(e => { toast(errMsg(e), 'err'); setMoves([]) }) }, [team, toast])
  const KIND = { in: s.bought, out: s.used, count: s.count }
  const shown = (moves ?? []).filter(m => !kind || m.kind === kind)
  const day = (m: StockMove) => resortDay(new Date(m.done_at))
  return (
    <Modal title={`${s.whoTook}: ${s.stockOf[team]}`} onClose={onClose}>
      <div className="flex flex-wrap gap-1 mb-3">{([['out', s.used], ['in', s.bought], ['count', s.count], [null, s.everything]] as [MoveKind | null, string][]).map(([k, l]) => <button key={l} aria-pressed={kind === k} onClick={() => setKind(k)} className={`px-3 py-2 rounded-full text-sm ${kind === k ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{l}</button>)}</div>
      {!moves ? <Empty>…</Empty> : !shown.length ? <Empty>{s.noMoves}</Empty> : [...new Set(shown.map(day))].map(d => (
        <section key={d} className="mb-3">
          <h3 className="text-sm font-semibold font-sans text-stone-700/70">{fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          <ul className="divide-y divide-sand-200 text-sm">{shown.filter(m => day(m) === d).map(m => {
            const i = items.find(x => x.id === m.item_id)
            return <li key={m.id} className="py-2 flex justify-between gap-3">
              <span className="min-w-0"><b className="break-words">{(lang === 'ar' && i?.name_ar) || i?.name}</b>{!kind && ` · ${KIND[m.kind]}`}{m.note && <span dir="auto" className="block break-words">{m.note}</span>}<span className="block text-xs text-stone-700/60">{m.done_by_name}, {new Date(m.done_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Beirut' })}</span></span>
              <span className="shrink-0 text-end"><b dir="ltr" className="tabular-nums">{m.kind === 'count' ? `= ${m.balance}` : `${m.change > 0 ? '+' : '−'}${Math.abs(m.change)}`}</b> {i?.measure}<span className="block text-xs text-stone-700/60">{s.nowLeft(String(m.balance))}</span></span>
            </li>
          })}</ul>
        </section>
      ))}
      {moves && moves.length >= 200 && <p className="text-xs text-stone-700/60">{s.last200}</p>}
    </Modal>
  )
}
