import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { can, type ReservationFull } from '../lib/types'
import { buildICS, download, errMsg, fmtDate, fmtDateLong, money, nights, today, waLink } from '../lib/util'
import { Field, Modal, PayBadge, StatusBadge } from './ui'
import Collections from './Collections'
import StayPanel from './StayPanel'
import { BreakfastBadge, StaffNote } from './StayInfo'

interface Props { r: ReservationFull; onClose(): void; onEdit(): void; onChanged(): void }

export default function ReservationDetail({ r: opened, onClose, onEdit, onChanged }: Props) {
  const { me, units, settings, toast, bump } = useApp()
  const [r, setR] = useState(opened)
  const edit = can(me?.role, 'edit')
  const cur = settings.currency
  const unit = units.find(u => u.id === r.unit_id)
  const [pay, setPay] = useState({ amount: r.balance > 0 ? String(r.balance) : '', method: 'cash', paid_at: today(), note: '' })
  const [busy, setBusy] = useState(false)
  const c = r.client

  // After recording what reception collected, stay on the booking: the next step is the check-in
  async function reload() {
    bump()
    const now = (await api.listReservations(r.check_in, r.check_in).catch(() => [])).find(x => x.id === r.id)
    if (now) { setR(now); setPay(s => ({ ...s, amount: now.balance > 0 ? String(now.balance) : '' })) }
  }
  async function addPayment(e: React.FormEvent) {
    e.preventDefault(); if (!Number(pay.amount)) return
    setBusy(true)
    try { await api.addPayment({ reservation_id: r.id, ...pay, amount: Number(pay.amount) }); toast('Payment recorded'); onChanged() }
    catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }
  async function removePayment(id: string) {
    if (!confirm('Delete this payment? It stays in the audit log.')) return
    try { await api.deletePayment(id); toast('Payment deleted'); onChanged() } catch (err) { toast(errMsg(err), 'err') }
  }
  async function cancel() {
    if (!confirm('Cancel this reservation? The dates become free again.')) return
    const { client, payments, paid, balance, pay_status, ...base } = r
    try { await api.saveReservation({ ...base, status: 'cancelled' }); toast('Reservation cancelled'); onChanged() } catch (err) { toast(errMsg(err), 'err') }
  }
  function ics() {
    const text = buildICS([{ uid: r.id, start: r.check_in, end: r.check_out, summary: `${unit?.name}: ${c?.full_name}`,
      description: `Phone: ${c?.phone}\nGuests: ${r.guests}${r.extra_beds ? ` + ${r.extra_beds} extra bed(s)` : ''}\nTotal: ${money(r.total_amount, cur)}\nBalance: ${money(r.balance, cur)}` }])
    download(`reservation-${r.check_in}-${(c?.full_name || 'guest').replace(/\s+/g, '-')}.ics`, text, 'text/calendar')
  }

  return (
    <Modal title={c?.full_name || 'Reservation'} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2 items-center"><StatusBadge s={r.status} /><PayBadge s={r.pay_status} /><BreakfastBadge yes={r.breakfast} /><span className="text-sm text-stone-700/70">{unit?.name}</span></div>

        {edit && <Collections only={r.id} onChanged={reload} />}
        <StayPanel r={r} />

        {c && (
          <div className="flex flex-wrap gap-2">
            {c.phone && <a className="btn-outline" href={`tel:${c.phone.replace(/\s/g, '')}`}>📞 Call {c.phone}</a>}
            {c.phone && <a className="btn-outline" href={waLink(c.phone, settings.country_code)} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
            {c.email && <a className="btn-outline" href={`mailto:${c.email}`}>✉️ Email</a>}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="card p-3"><dt className="label">Check-in</dt><dd className="font-medium">{fmtDateLong(r.check_in)}</dd></div>
          <div className="card p-3"><dt className="label">Check-out</dt><dd className="font-medium">{fmtDateLong(r.check_out)}</dd></div>
          <div className="card p-3"><dt className="label">Nights / guests</dt><dd className="font-medium">{nights(r.check_in, r.check_out)} nights · {r.guests} guests</dd>
            {r.extra_beds > 0 && <dd className="text-xs text-clay-600">+ {r.extra_beds} extra bed{r.extra_beds === 1 ? '' : 's'}</dd>}</div>
          <div className="card p-3"><dt className="label">Total</dt><dd className="font-medium tabular-nums">{money(r.total_amount, cur)}</dd>
            {r.rate_override != null && <dd className="text-xs text-clay-600">special price {money(r.rate_override, cur)}/night</dd>}</div>
          <div className="card p-3"><dt className="label">Paid</dt><dd className="font-medium tabular-nums text-emerald-700">{money(r.paid, cur)}</dd></div>
          <div className="card p-3"><dt className="label">Balance</dt><dd className={`font-medium tabular-nums ${r.balance > 0 ? 'text-red-700' : ''}`}>{money(r.balance, cur)}</dd></div>
        </dl>
        <StaffNote text={r.staff_note} />
        {(r.notes || c?.notes) && <p className="text-sm bg-sand-100 rounded-xl p-3"><b>Private:</b> {r.notes}{r.notes && c?.notes ? ' · ' : ''}{c?.notes}</p>}

        <div>
          <h3 className="text-lg font-semibold mb-2">Payments</h3>
          {r.payments.length === 0 ? <p className="text-sm text-stone-700/60">No payments yet.</p> : (
            <ul className="divide-y divide-sand-200 card">
              {r.payments.map(p => (
                <li key={p.id} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span>{fmtDate(p.paid_at)} · {p.method}{p.note && ` · ${p.note}`}</span>
                  <span className="flex items-center gap-2 tabular-nums">{money(p.amount, cur)}
                    {edit && <button className="text-red-600 text-xs" onClick={() => removePayment(p.id)}>Delete</button>}</span>
                </li>
              ))}
            </ul>
          )}
          {edit && r.status !== 'cancelled' && (
            <form onSubmit={addPayment} className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 items-end">
              <Field label="Amount"><input type="number" step="0.01" className="input" value={pay.amount} onChange={e => setPay(s => ({ ...s, amount: e.target.value }))} /></Field>
              <Field label="Method"><select className="input" value={pay.method} onChange={e => setPay(s => ({ ...s, method: e.target.value }))}>
                {['cash', 'card', 'transfer', 'whish', 'other'].map(m => <option key={m}>{m}</option>)}</select></Field>
              <Field label="Date"><input type="date" className="input" value={pay.paid_at} onChange={e => setPay(s => ({ ...s, paid_at: e.target.value }))} /></Field>
              <button className="btn-accent" disabled={busy}>Record payment</button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-sand-200">
          <button className="btn-outline" onClick={ics}>Add to my calendar (.ics)</button>
          {edit && r.status !== 'cancelled' && <button className="btn-danger" onClick={cancel}>Cancel booking</button>}
          {edit && <button className="btn-primary" onClick={onEdit}>Edit</button>}
        </div>
      </div>
    </Modal>
  )
}
