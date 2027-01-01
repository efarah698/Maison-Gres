import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { Collection } from '../lib/types'
import { errMsg, fmtDateTime, money } from '../lib/util'
import { Box, Reason, useAction } from './TaskBits'

/** Money reception took. It becomes a payment only when the manager or admin records it. only = just this booking, inside its window. */
export default function Collections({ only, onChanged }: { only?: string; onChanged(): void }) {
  const { version, toast } = useApp()
  const nav = useNavigate()
  const [list, setList] = useState<Collection[]>([])
  const load = useCallback(() => { api.listCollections().then(l => setList(only ? l.filter(c => c.reservation_id === only) : l)).catch(e => toast(errMsg(e), 'err')) }, [toast, only])
  useEffect(() => { load() }, [load, version])
  if (!list.length) return null
  return (
    <Box title={`Payment${list.length === 1 ? '' : 's'} to record (${list.length})`} hint={only ? 'Reception took this money. Record it once you have it, then check the guest in.' : 'Reception took this money.'} tone="!border-clay-500/50">
      <ul className="divide-y divide-sand-200 mt-1">{list.map(c => <Item key={c.id} c={c} onDone={() => { load(); onChanged() }} onOpen={only ? undefined : () => nav(`/?booking=${c.reservation_id}`)} />)}</ul>
    </Box>
  )
}

function Item({ c, onDone, onOpen }: { c: Collection; onDone(): void; onOpen?(): void }) {
  const { settings, toast } = useApp()
  const { busy, run } = useAction()
  const [no, setNo] = useState(false)
  const [method, setMethod] = useState('cash')
  const done = (msg: string) => () => { toast(msg); onDone() }
  return (
    <li className="py-3 space-y-2 text-sm">
      <div className="flex justify-between gap-3"><span><b>{c.unit_name}</b>: {c.guest_name}<span className="block text-xs text-stone-700/60">{c.collected_by_name}, {fmtDateTime(c.created_at)}</span></span><b className="tabular-nums">{money(c.amount, settings.currency)}</b></div>
      {c.note && <p dir="auto" className="bg-sand-100 rounded-lg px-2.5 py-1.5 break-words">{c.note}</p>}
      {onOpen ? <button className="btn-primary" onClick={onOpen}>Open booking</button>
        : no ? <Reason label="Why not?" send="Send to reception" busy={busy} lang="en" onCancel={() => setNo(false)} onSend={r => run(() => api.refuseCollection(c.id, r), done('Reception was told'))} />
          : <div className="flex flex-wrap gap-2">
            <select className="input !w-auto" aria-label="Payment method" value={method} onChange={e => setMethod(e.target.value)}>{['cash', 'card', 'transfer', 'whish', 'other'].map(m => <option key={m}>{m}</option>)}</select>
            <button className="btn-primary" disabled={busy} onClick={() => run(() => api.recordCollection(c.id, method), done('Payment recorded'))}>Record {money(c.amount, settings.currency)}</button>
            <button className="btn-ghost" onClick={() => setNo(true)}>Not received or already recorded</button>
          </div>}
    </li>
  )
}
