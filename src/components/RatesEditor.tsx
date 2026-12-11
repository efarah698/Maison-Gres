import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { errMsg, money } from '../lib/util'
import { Modal } from './ui'

/** Nightly rate of every unit on one screen. Admin and Manager. Only changed rows are saved. */
export default function RatesEditor({ onClose, onlyUnit }: { onClose(): void; onlyUnit?: number }) {
  const { units, settings, refresh, toast } = useApp()
  const list = units.filter(u => onlyUnit ? u.id === onlyUnit : u.active)
  const [rates, setRates] = useState<Record<number, string>>(() => Object.fromEntries(list.map(u => [u.id, String(u.nightly_rate)])))
  const [busy, setBusy] = useState(false)
  const changed = list.filter(u => rates[u.id] !== '' && Number(rates[u.id]) !== u.nightly_rate)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (list.some(u => rates[u.id] === '' || !(Number(rates[u.id]) >= 0))) return toast('Every rate must be a number, 0 or more.', 'err')
    if (!changed.length) return onClose()
    setBusy(true)
    try {
      for (const u of changed) await api.setUnitRate(u.id, Number(rates[u.id]))
      await refresh()
      toast(`${changed.length} rate${changed.length === 1 ? '' : 's'} updated`)
      onClose()
    } catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }

  return (
    <Modal title={onlyUnit ? 'Nightly rate' : 'Nightly rates'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <ul className="divide-y divide-sand-200 card">
          {list.map(u => (
            <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-sm min-w-0"><b>{u.name}</b><span className="block text-xs text-stone-700/60">now {money(u.nightly_rate, settings.currency)} / night</span></span>
              <input type="number" inputMode="decimal" min={0} step="0.01" className={`input !w-28 text-right ${Number(rates[u.id]) !== u.nightly_rate ? 'ring-2 ring-clay-500' : ''}`}
                value={rates[u.id]} onChange={e => setRates(s => ({ ...s, [u.id]: e.target.value }))} aria-label={`${u.name} nightly rate`} />
            </li>
          ))}
        </ul>
        <p className="text-xs text-stone-700/70">New rates apply to new bookings. Existing bookings keep the total they were saved with; open one and tap "Use this price" to reprice it.</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Done'}</button>
        </div>
      </form>
    </Modal>
  )
}
