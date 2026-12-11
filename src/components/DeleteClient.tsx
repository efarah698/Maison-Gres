import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { Client, ReservationFull } from '../lib/types'
import { errMsg, fmtDate, money } from '../lib/util'
import { Modal } from './ui'

/** IT Admin only. Deletes a client, and optionally their bookings and payments. */
export default function DeleteClient({ client, bookings, onClose, onDone }: { client: Client; bookings: ReservationFull[]; onClose(): void; onDone(): void }) {
  const { settings, toast } = useApp()
  const [alsoBookings, setAlsoBookings] = useState(false)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const paid = bookings.reduce((s, r) => s + r.paid, 0)
  const has = bookings.length > 0
  const ready = (!has || alsoBookings) && typed.trim().toUpperCase() === 'DELETE'

  async function go() {
    setBusy(true)
    try { await api.deleteClient(client.id, alsoBookings); toast(`${client.full_name} deleted`); onDone() }
    catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }

  return (
    <Modal title="Delete client" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p>Delete <b>{client.full_name}</b>{client.phone && ` (${client.phone})`}? It disappears from the app for everyone. The audit log keeps a copy of what was deleted.</p>
        {has ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-3 space-y-2">
            <p className="text-red-800"><b>This client has {bookings.length} booking{bookings.length === 1 ? '' : 's'}</b>{paid > 0 && <> with <b>{money(paid, settings.currency)}</b> of payments recorded</>}. They will be deleted too, and will be gone from the reports.</p>
            <ul className="text-xs text-red-800/80 list-disc pl-4">{bookings.slice(0, 5).map(r => <li key={r.id}>{fmtDate(r.check_in)} → {fmtDate(r.check_out)} · {money(r.total_amount, settings.currency)} · {r.status}</li>)}
              {bookings.length > 5 && <li>and {bookings.length - 5} more</li>}</ul>
            <label className="flex items-center gap-2 text-red-900"><input type="checkbox" checked={alsoBookings} onChange={e => setAlsoBookings(e.target.checked)} /> Also delete their bookings and payments</label>
            <p className="text-xs text-red-800/80">Is this a real guest? Then don't delete. Edit the name or add a note instead.</p>
          </div>
        ) : <p className="text-stone-700/70">No bookings. Safe to delete.</p>}
        <label className="block"><span className="label">Type DELETE to confirm</span>
          <input className="input" value={typed} onChange={e => setTyped(e.target.value)} autoCapitalize="characters" /></label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-danger" disabled={!ready || busy} onClick={go}>{busy ? 'Deleting…' : 'Delete client'}</button>
        </div>
      </div>
    </Modal>
  )
}
