import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { Client, ReservationFull, ResStatus } from '../lib/types'
import { addDays, errMsg, money, nights, stayPrice, today } from '../lib/util'
import { Field, Modal } from './ui'

interface Props { unitId: number; checkIn?: string; checkOut?: string; existing?: ReservationFull; onClose(): void; onSaved(): void }

export default function ReservationForm({ unitId, checkIn, checkOut, existing, onClose, onSaved }: Props) {
  const { units, settings, toast } = useApp()
  const [clients, setClients] = useState<Client[]>([])
  const [clientId, setClientId] = useState(existing?.client_id || '')
  const [search, setSearch] = useState(existing?.client?.full_name || '')
  const [newClient, setNewClient] = useState({ full_name: '', phone: '', email: '', id_number: '' })
  const [mode, setMode] = useState<'existing' | 'new'>(existing ? 'existing' : 'new')
  const [f, setF] = useState({
    unit_id: existing?.unit_id || unitId,
    check_in: existing?.check_in || checkIn || today(),
    check_out: existing?.check_out || checkOut || addDays(checkIn || today(), 2),
    guests: existing?.guests || 2,
    extra_beds: existing?.extra_beds || 0,
    status: (existing?.status || 'confirmed') as ResStatus,
    notes: existing?.notes || '',
    breakfast: existing?.breakfast || false,
    staff_note: existing?.staff_note || '',
  })
  const unit = units.find(u => u.id === Number(f.unit_id))
  const n = Math.max(0, nights(f.check_in, f.check_out))
  const bedRate = settings.extra_bed_rate
  // Price per night typed by the manager for this booking only. Empty = the unit's usual price.
  const [rateStr, setRateStr] = useState(existing?.rate_override != null ? String(existing.rate_override) : '')
  const override = rateStr === '' ? null : Number(rateStr)
  const nightly = override ?? (unit?.nightly_rate || 0)
  const price = stayPrice(n, nightly, f.extra_beds, bedRate)
  const suggested = price.total
  // New booking: the total follows the price until someone types their own amount.
  // Editing: keep the saved total (it may have a discount) unless asked to recalculate.
  const [total, setTotal] = useState<string>(existing ? String(existing.total_amount) : '')
  const manual = total !== ''
  const breakdown = `${n} night${n === 1 ? '' : 's'} × ${money(nightly, settings.currency)}${override != null ? ' (special)' : ''}`
    + (f.extra_beds ? ` + ${f.extra_beds} extra bed${f.extra_beds === 1 ? '' : 's'} × ${n} × ${money(bedRate, settings.currency)}` : '')
  const [deposit, setDeposit] = useState('')
  const [method, setMethod] = useState('cash')
  const [saving, setSaving] = useState(false)

  useEffect(() => { api.listClients().then(c => { setClients(c); if (!existing && c.length) setMode('existing') }).catch(() => {}) }, [existing])
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? clients.filter(c => c.full_name.toLowerCase().includes(q) || c.phone.includes(q)).slice(0, 6) : []
  }, [search, clients])

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (n < 1) return toast('Check-out must be after check-in.', 'err')
    if (mode === 'existing' && !clientId) return toast('Pick a client from the list, or add a new one.', 'err')
    if (mode === 'new' && !newClient.full_name.trim()) return toast('Client name is required.', 'err')
    if (override != null && !(override >= 0)) return toast('Price per night must be a number, 0 or more.', 'err')
    setSaving(true)
    try {
      const cid = mode === 'existing' ? clientId : await api.saveClient({ ...newClient, notes: '' })
      const amount = total === '' ? suggested : Number(total)
      const id = await api.saveReservation({ id: existing?.id, ...f, unit_id: Number(f.unit_id), guests: Number(f.guests), extra_beds: Number(f.extra_beds), rate_override: override, client_id: cid, total_amount: amount })
      if (Number(deposit) > 0) await api.addPayment({ reservation_id: id, amount: Number(deposit), method, paid_at: today(), note: 'Deposit' })
      toast(existing ? 'Reservation updated' : 'Reservation created')
      onSaved()
    } catch (err) { toast(errMsg(err), 'err') } finally { setSaving(false) }
  }

  return (
    <Modal title={existing ? 'Edit reservation' : 'New reservation'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Unit">
          <select className="input" value={f.unit_id} onChange={e => set('unit_id', Number(e.target.value))}>
            {units.filter(u => u.active || u.id === f.unit_id).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Check-in"><input type="date" className="input" value={f.check_in} required
            onChange={e => { const v = e.target.value; setF(s => ({ ...s, check_in: v, check_out: s.check_out <= v ? addDays(v, 1) : s.check_out })) }} /></Field>
          <Field label="Check-out"><input type="date" className="input" value={f.check_out} min={addDays(f.check_in, 1)} required onChange={e => set('check_out', e.target.value)} /></Field>
        </div>
        <p className="text-xs text-stone-700/70 -mt-2">{n} night{n === 1 ? '' : 's'}. The check-out day stays free for the next guest.</p>

        <div className="rounded-2xl border border-sand-200 bg-white p-3 space-y-3">
          <div className="flex gap-1 text-sm">
            {(['existing', 'new'] as const).map(m => (
              <button type="button" key={m} onClick={() => setMode(m)}
                className={`flex-1 rounded-lg py-1.5 ${mode === m ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{m === 'existing' ? 'Existing client' : 'New client'}</button>
            ))}
          </div>
          {mode === 'existing' ? (
            <div>
              <input className="input" placeholder="Search name or phone" value={search} onChange={e => { setSearch(e.target.value); setClientId('') }} />
              {clientId ? <p className="text-xs text-emerald-700 mt-1">Selected ✓</p> : matches.length > 0 && (
                <ul className="mt-1 border border-sand-200 rounded-xl divide-y divide-sand-200 overflow-hidden">
                  {matches.map(c => (
                    <li key={c.id}><button type="button" className="w-full text-left px-3 py-2 text-sm hover:bg-sand-50" onClick={() => { setClientId(c.id); setSearch(c.full_name) }}>
                      {c.full_name} <span className="text-stone-700/60">{c.phone}</span></button></li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Full name *"><input className="input" value={newClient.full_name} onChange={e => setNewClient(s => ({ ...s, full_name: e.target.value }))} /></Field>
              <Field label="Phone"><input className="input" type="tel" value={newClient.phone} onChange={e => setNewClient(s => ({ ...s, phone: e.target.value }))} placeholder="+961 …" /></Field>
              <Field label="Email"><input className="input" type="email" value={newClient.email} onChange={e => setNewClient(s => ({ ...s, email: e.target.value }))} /></Field>
              <Field label="ID / passport (optional)"><input className="input" value={newClient.id_number} onChange={e => setNewClient(s => ({ ...s, id_number: e.target.value }))} /></Field>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Guests"><input type="number" min={1} max={(unit?.capacity || 20) + f.extra_beds} className="input" value={f.guests} onChange={e => set('guests', Number(e.target.value))} /></Field>
          <Field label="Status">
            <select className="input" value={f.status} onChange={e => set('status', e.target.value as ResStatus)}>
              <option value="confirmed">Confirmed</option><option value="tentative">Tentative (on hold)</option>
              {existing && <option value="cancelled">Cancelled</option>}
            </select>
          </Field>
        </div>
        <div className="rounded-2xl border border-sand-200 bg-white p-3 flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Breakfast included?</span>
          <div className="flex gap-1 text-sm">
            {([false, true] as const).map(yes => (
              <button type="button" key={String(yes)} aria-pressed={f.breakfast === yes} onClick={() => set('breakfast', yes)}
                className={`rounded-lg px-4 py-1.5 ${f.breakfast === yes ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{yes ? 'Yes' : 'No'}</button>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-sand-200 bg-white p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">Extra bed?</span>
            <div className="flex gap-1 text-sm">
              {([false, true] as const).map(yes => (
                <button type="button" key={String(yes)} onClick={() => set('extra_beds', yes ? Math.max(1, f.extra_beds) : 0)}
                  className={`rounded-lg px-4 py-1.5 ${(f.extra_beds > 0) === yes ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{yes ? 'Yes' : 'No'}</button>
              ))}
            </div>
          </div>
          {f.extra_beds > 0 && (
            <Field label={`How many? (${money(bedRate, settings.currency)} per bed, per night)`}>
              <select className="input" value={f.extra_beds} onChange={e => set('extra_beds', Number(e.target.value))}>
                {[1, 2, 3, 4, 5, 6].map(k => <option key={k} value={k}>{k} extra bed{k === 1 ? '' : 's'} · {money(k * bedRate * n, settings.currency)} for {n} night{n === 1 ? '' : 's'}</option>)}
              </select>
            </Field>
          )}
        </div>
        <Field label={`Price per night (${settings.currency})`}>
          <input type="number" inputMode="decimal" step="0.01" min={0} className="input" value={rateStr} placeholder={`${unit?.nightly_rate ?? ''} (unit's usual price)`}
            onChange={e => { setRateStr(e.target.value); setTotal('') }} />
        </Field>
        <p className="-mt-2 text-xs text-stone-700/70">
          {override == null ? <>Leave empty to use the unit's usual price. Type a price to charge this guest something else.</>
            : <>Special price for this booking only. <button type="button" className="text-clay-600 underline" onClick={() => { setRateStr(''); setTotal('') }}>Back to usual price</button></>}
        </p>
        <Field label={`Total (${settings.currency})`}>
          <input type="number" step="0.01" min={0} className="input" value={total} placeholder={String(suggested)} onChange={e => setTotal(e.target.value)} />
        </Field>
        <div className="-mt-2 text-xs text-stone-700/70 flex flex-wrap items-center gap-x-2">
          <span>Price: {breakdown} = <b>{money(suggested, settings.currency)}</b>{!manual && ' (used as total)'}</span>
          {manual && Number(total) !== suggested && <button type="button" className="text-clay-600 underline" onClick={() => setTotal('')}>Use this price</button>}
        </div>
        {!existing && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Deposit received now"><input type="number" step="0.01" min={0} className="input" value={deposit} onChange={e => setDeposit(e.target.value)} placeholder="0" /></Field>
            <Field label="Method"><select className="input" value={method} onChange={e => setMethod(e.target.value)}>
              {['cash', 'card', 'transfer', 'whish', 'other'].map(m => <option key={m}>{m}</option>)}</select></Field>
          </div>
        )}
        <Field label="Special note for staff"><textarea className="input" rows={2} maxLength={500} value={f.staff_note} placeholder="e.g. late arrival, baby cot, allergy" onChange={e => set('staff_note', e.target.value)} /></Field>
        <p className="-mt-2 text-xs text-stone-700/70">Viewers can read this. Don't write guest names, phone numbers or prices here.</p>
        <Field label="Private notes (Viewers can't see)"><textarea className="input" rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
        <div className="flex gap-2 justify-end pt-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save reservation'}</button>
        </div>
      </form>
    </Modal>
  )
}
