import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { can, type Client, type ReservationFull } from '../lib/types'
import { download, errMsg, fmtDate, money, toCSV, waLink } from '../lib/util'
import ClientForm from '../components/ClientForm'
import DeleteClient from '../components/DeleteClient'
import { Empty, PageHeader, PayBadge, StatusBadge } from '../components/ui'

export default function Clients() {
  const { me, settings, units, version, bump, toast } = useApp()
  const [clients, setClients] = useState<Client[]>([])
  const [res, setRes] = useState<ReservationFull[]>([])
  const [q, setQ] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const [form, setForm] = useState<{ client?: Client } | null>(null)
  const [del, setDel] = useState<Client | null>(null)
  const cur = settings.currency
  useEffect(() => { Promise.all([api.listClients(), api.listReservations()]).then(([c, r]) => { setClients(c); setRes(r) }).catch(e => toast(errMsg(e), 'err')) }, [version, toast])

  const rows = useMemo(() => clients.map(c => {
    const stays = res.filter(r => r.client_id === c.id && r.status !== 'cancelled')
    return { c, stays, value: stays.reduce((s, r) => s + r.total_amount, 0), balance: stays.reduce((s, r) => s + r.balance, 0),
      last: stays.map(s => s.check_in).sort().pop() }
  }).filter(x => !q || `${x.c.full_name} ${x.c.phone} ${x.c.email}`.toLowerCase().includes(q.toLowerCase())), [clients, res, q])

  const exportCsv = () => download('clients.csv', toCSV(rows.map(x => ({ name: x.c.full_name, phone: x.c.phone, email: x.c.email,
    stays: x.stays.length, lifetime_value: x.value, outstanding: x.balance, last_stay: x.last || '' }))), 'text/csv')

  return (
    <div>
      <PageHeader title="Clients" sub={`${clients.length} clients`} actions={<>
        <button className="btn-outline" onClick={exportCsv}>Export CSV</button>
        {can(me?.role, 'edit') && <button className="btn-accent" onClick={() => setForm({})}>+ New client</button>}</>} />
      <input className="input mb-4" placeholder="Search by name, phone or email" value={q} onChange={e => setQ(e.target.value)} />
      {rows.length === 0 ? <Empty>No clients found.</Empty> : (
        <ul className="space-y-2">
          {rows.map(({ c, stays, value, balance, last }) => (
            <li key={c.id} className="card">
              <button className="w-full text-left p-4 flex flex-wrap items-center justify-between gap-3" onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                <div>
                  <div className="font-medium">{c.full_name}</div>
                  <div className="text-xs text-stone-700/70">{c.phone}{c.email && ` · ${c.email}`}</div>
                </div>
                <div className="flex gap-4 text-sm tabular-nums">
                  <div className="text-right"><div className="text-xs text-stone-700/60">Stays</div>{stays.length}</div>
                  <div className="text-right"><div className="text-xs text-stone-700/60">Lifetime</div>{money(value, cur)}</div>
                  <div className="text-right"><div className="text-xs text-stone-700/60">Owes</div><span className={balance > 0 ? 'text-red-700' : ''}>{money(balance, cur)}</span></div>
                  <div className="text-right hidden sm:block"><div className="text-xs text-stone-700/60">Last stay</div>{last ? fmtDate(last) : '—'}</div>
                </div>
              </button>
              {openId === c.id && (
                <div className="border-t border-sand-200 p-4 space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {c.phone && <a className="btn-outline" href={`tel:${c.phone.replace(/\s/g, '')}`}>📞 Call</a>}
                    {c.phone && <a className="btn-outline" href={waLink(c.phone, settings.country_code)} target="_blank" rel="noreferrer">💬 WhatsApp</a>}
                    {can(me?.role, 'edit') && <button className="btn-outline" onClick={() => setForm({ client: c })}>Edit</button>}
                    {can(me?.role, 'admin') && <button className="btn-danger ml-auto" onClick={() => setDel(c)}>Delete client</button>}
                  </div>
                  {c.notes && <p className="text-sm bg-sand-100 rounded-xl p-3">{c.notes}</p>}
                  {c.id_number && <p className="text-xs text-stone-700/70">ID / passport: {c.id_number}</p>}
                  <div className="overflow-x-auto"><table className="w-full text-sm">
                    <thead><tr><th className="th">Unit</th><th className="th">Dates</th><th className="th">Status</th><th className="th text-right">Total</th><th className="th">Payment</th></tr></thead>
                    <tbody>{res.filter(r => r.client_id === c.id).sort((a, b) => b.check_in.localeCompare(a.check_in)).map(r => (
                      <tr key={r.id}><td className="td">{units.find(u => u.id === r.unit_id)?.name}</td><td className="td">{fmtDate(r.check_in)} → {fmtDate(r.check_out)}</td>
                        <td className="td"><StatusBadge s={r.status} /></td><td className="td text-right tabular-nums">{money(r.total_amount, cur)}</td><td className="td"><PayBadge s={r.pay_status} /></td></tr>
                    ))}</tbody>
                  </table></div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {del && <DeleteClient client={del} bookings={res.filter(r => r.client_id === del.id)} onClose={() => setDel(null)} onDone={() => { setDel(null); setOpenId(null); bump() }} />}
      {form && <ClientForm client={form.client} onClose={() => setForm(null)} onSaved={() => { setForm(null); bump() }} />}
    </div>
  )
}
