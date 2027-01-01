import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { BUSINESS_LABEL, BUSINESSES, can, ROLE_LABEL, TEAM_LABEL, TEAMS, type AuditEntry, type Business, type Profile, type Role, type Team, type Unit } from '../lib/types'
import { download, errMsg, fmtDateTime } from '../lib/util'
import { Field, Modal, PageHeader } from '../components/ui'
import TaskTemplates from '../components/TaskTemplates'
import { DEFAULT_TEMPLATES, PLACEHOLDERS, toWhatsAppNumber } from '../lib/messaging'

type Tab = 'users' | 'units' | 'checklists' | 'audit' | 'settings'

export default function Admin() {
  const { me } = useApp()
  const isAdmin = can(me?.role, 'admin')
  const tabs: [Tab, string][] = isAdmin ? [['users', 'Users & roles'], ['units', 'Units'], ['checklists', 'Checklists'], ['audit', 'Audit log'], ['settings', 'Settings & backup']] : [['audit', 'Audit log']]
  const [tab, setTab] = useState<Tab>(tabs[0][0])
  return (
    <div>
      <PageHeader title={isAdmin ? 'Admin portal' : 'Audit log'} sub={isAdmin ? 'IT Admin only' : 'Every change, who made it and when'} />
      {tabs.length > 1 && (
        <div className="flex gap-1 overflow-x-auto mb-4">
          {tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-full text-sm whitespace-nowrap ${tab === k ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{l}</button>)}
        </div>
      )}
      {tab === 'users' && <Users />}
      {tab === 'units' && <Units />}
      {tab === 'checklists' && <TaskTemplates onSaved={() => {}} />}
      {tab === 'audit' && <Audit />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  )
}

const ROLE_HELP: Record<Role, string> = {
  admin: 'Everything the Manager can do, with the same alerts, plus users, units and settings.',
  manager: 'Bookings, clients, payments, reports, staff, accounting, stock and laundry.',
  auditor: 'Read-only: all data, financials and the audit log.',
  viewer: 'Occupied units, number of guests, breakfast and staff notes. No names, no money.',
  staff: 'Only their own checklists, nothing else for Maintenance. Cleaning also sees the notes per unit, Kitchen the breakfast list and its stock, and it enters the expenses (never income or profit). Reception also does laundry and its stock, and is the only team that sees guest names and what is left to pay.',
}

function TeamPicker({ teams, shared, onChange }: { teams: Team[]; shared: boolean; onChange(teams: Team[], shared: boolean): void }) {
  return (
    <div className="w-full flex flex-wrap items-center gap-2 text-sm">
      {TEAMS.map(t => {
        const on = teams.includes(t)
        return <button key={t} type="button" aria-pressed={on} onClick={() => onChange(on ? teams.filter(x => x !== t) : [...teams, t], shared)}
          className={`rounded-full px-3 py-1.5 ${on ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-300'}`}>{on && '✓ '}{TEAM_LABEL[t]}</button>
      })}
      <label className="flex items-center gap-2 min-h-[36px]"><input type="checkbox" checked={shared} onChange={e => onChange(teams, e.target.checked)} /> Shared phone (asks who did each task)</label>
      {teams.length === 0 && <span className="text-red-700">Choose at least one team, or their list stays empty.</span>}
    </div>
  )
}

function Users() {
  const { me, toast } = useApp()
  const [list, setList] = useState<Profile[]>([])
  const [adding, setAdding] = useState(false)
  const [reset, setReset] = useState<Profile | null>(null)
  const load = () => api.listProfiles().then(setList).catch(e => toast(errMsg(e), 'err'))
  useEffect(() => { load() }, [])
  const update = async (p: Profile, patch: Partial<Profile>) => {
    try { await api.updateProfile(p.id, patch); toast('Saved'); load() } catch (e) { toast(errMsg(e), 'err') }
  }
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center"><p className="text-sm text-stone-700/70">{list.length} users. Open sign-up is off: only you can add people.</p>
        <button className="btn-accent" onClick={() => setAdding(true)}>+ Add user</button></div>
      <div className="grid gap-2">
        {list.map(p => (
          <div key={p.id} className={`card p-4 flex flex-wrap items-center justify-between gap-3 ${!p.active ? 'opacity-60' : ''}`}>
            <div><div className="font-medium">{p.full_name || p.email}{p.id === me?.id && <span className="text-xs text-stone-700/60"> (you)</span>}</div><div className="text-xs text-stone-700/70">{p.email}</div></div>
            <div className="flex flex-wrap items-center gap-2">
              <select className="input !w-auto !py-1.5" value={p.role} onChange={e => update(p, { role: e.target.value as Role })} title={ROLE_HELP[p.role]}>
                {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
              <button className="btn-outline !py-1.5" onClick={() => setReset(p)}>Reset password</button>
              <button className={p.active ? 'btn-danger !py-1.5' : 'btn-outline !py-1.5'} onClick={() => update(p, { active: !p.active })}>{p.active ? 'Deactivate' : 'Reactivate'}</button>
            </div>
            {p.role === 'staff' && <TeamPicker teams={p.teams ?? []} shared={p.shared_login ?? false} onChange={(teams, shared_login) => update(p, { teams, shared_login })} />}
          </div>
        ))}
      </div>
      <div className="card p-4 text-sm"><h3 className="text-lg font-semibold mb-2">What each role can do</h3>
        <ul className="space-y-1">{(Object.keys(ROLE_HELP) as Role[]).map(r => <li key={r}><b>{ROLE_LABEL[r]}:</b> {ROLE_HELP[r]}</li>)}</ul></div>
      {adding && <AddUser onClose={() => setAdding(false)} onDone={() => { setAdding(false); load() }} />}
      {reset && <ResetPw p={reset} onClose={() => setReset(null)} />}
    </div>
  )
}

function AddUser({ onClose, onDone }: { onClose(): void; onDone(): void }) {
  const { toast } = useApp()
  const [f, setF] = useState({ email: '', full_name: '', role: 'manager' as Role, password: genPw(), teams: [] as Team[], shared_login: false })
  const [busy, setBusy] = useState(false)
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true)
    try { await api.createUser(f); toast(`User created. Give them their temporary password.`); onDone() } catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }
  return (
    <Modal title="Add user" onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Full name"><input className="input" required value={f.full_name} onChange={e => setF(s => ({ ...s, full_name: e.target.value }))} /></Field>
        <Field label="Email (their login)"><input className="input" type="email" required value={f.email} onChange={e => setF(s => ({ ...s, email: e.target.value }))} /></Field>
        <Field label="Role"><select className="input" value={f.role} onChange={e => setF(s => ({ ...s, role: e.target.value as Role }))}>
          {(Object.keys(ROLE_LABEL) as Role[]).map(r => <option key={r} value={r}>{ROLE_LABEL[r]}: {ROLE_HELP[r]}</option>)}</select></Field>
        {f.role === 'staff' && <TeamPicker teams={f.teams} shared={f.shared_login} onChange={(teams, shared_login) => setF(s => ({ ...s, teams, shared_login }))} />}
        <Field label="Temporary password"><input className="input font-mono" required minLength={8} value={f.password} onChange={e => setF(s => ({ ...s, password: e.target.value }))} /></Field>
        <p className="text-xs text-stone-700/70">Copy this password and send it to them privately. They should change it under Account after first login.</p>
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy}>Create user</button></div>
      </form>
    </Modal>
  )
}

function ResetPw({ p, onClose }: { p: Profile; onClose(): void }) {
  const { toast } = useApp()
  const [pw, setPw] = useState(genPw())
  async function save(e: React.FormEvent) {
    e.preventDefault()
    try { await api.resetPassword(p.id, pw); toast('Password reset'); onClose() } catch (err) { toast(errMsg(err), 'err') }
  }
  return (
    <Modal title={`Reset password`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <p className="text-sm">New temporary password for <b>{p.email}</b>:</p>
        <input className="input font-mono" minLength={8} value={pw} onChange={e => setPw(e.target.value)} />
        <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary">Reset</button></div>
      </form>
    </Modal>
  )
}

function genPw() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const b = crypto.getRandomValues(new Uint32Array(12))
  return Array.from(b, x => a[x % a.length]).join('')
}

function Units() {
  const { units, refresh, toast, settings } = useApp()
  const [edit, setEdit] = useState<Unit | null>(null)
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!edit) return
    try { await api.saveUnit({ ...edit, capacity: Number(edit.capacity), nightly_rate: Number(edit.nightly_rate) }); toast('Unit saved'); setEdit(null); refresh() } catch (err) { toast(errMsg(err), 'err') }
  }
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {units.map(u => (
        <button key={u.id} onClick={() => setEdit({ ...u })} className={`card p-4 text-left hover:shadow-md ${!u.active ? 'opacity-60' : ''}`}>
          <div className="font-serif text-xl">{u.name}</div>
          <div className="text-xs text-stone-700/70">{u.description} · sleeps {u.capacity} · {u.nightly_rate} {settings.currency}/night · {BUSINESS_LABEL[u.business]}{!u.active && ' · inactive'}</div>
        </button>
      ))}
      {edit && (
        <Modal title="Edit unit" onClose={() => setEdit(null)}>
          <form onSubmit={save} className="space-y-3">
            <Field label="Name"><input className="input" required value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Description"><input className="input" value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sleeps"><input type="number" min={1} className="input" value={edit.capacity} onChange={e => setEdit({ ...edit, capacity: Number(e.target.value) })} /></Field>
              <Field label={`Nightly rate (${settings.currency})`}><input type="number" min={0} step="0.01" className="input" value={edit.nightly_rate} onChange={e => setEdit({ ...edit, nightly_rate: Number(e.target.value) })} /></Field>
            </div>
            <Field label="Business (its booking payments count as income there, past ones too)"><select className="input" value={edit.business} onChange={e => setEdit({ ...edit, business: e.target.value as Business })}>{BUSINESSES.map(b => <option key={b} value={b}>{BUSINESS_LABEL[b]}</option>)}</select></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={e => setEdit({ ...edit, active: e.target.checked })} /> Active (shown on the dashboard and bookable)</label>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary">Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}

function Audit() {
  const { toast, version } = useApp()
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [table, setTable] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  useEffect(() => { api.listAudit().then(setRows).catch(e => toast(errMsg(e), 'err')) }, [version, toast])
  const shown = rows.filter(r => !table || r.table_name === table)
  const diff = (r: AuditEntry) => {
    const keys = new Set([...Object.keys(r.before || {}), ...Object.keys(r.after || {})])
    return [...keys].filter(k => JSON.stringify(r.before?.[k]) !== JSON.stringify(r.after?.[k]))
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <select className="input !w-auto" value={table} onChange={e => setTable(e.target.value)}>
          <option value="">All tables</option>{['reservations', 'payments', 'clients', 'units', 'profiles', 'settings', 'task_checks', 'task_templates', 'problems', 'collections', 'account_entries', 'account_categories', 'stock_items', 'laundry_batches', 'linen_items', 'linen_counts', 'linen_moves'].map(t => <option key={t}>{t}</option>)}
        </select>
        <span className="text-xs text-stone-700/60">Written by the database itself. Nobody, including the IT Admin, can edit or delete entries from the app.</span>
      </div>
      {shown.length === 0 ? <p className="text-sm text-stone-700/60 py-6 text-center">No changes recorded yet. {rows.length === 0 && 'In the demo, make a booking or payment and it appears here.'}</p> : (
        <div className="card divide-y divide-sand-200">
          {shown.map(r => (
            <div key={r.id} className="p-3 text-sm">
              <button className="w-full text-left flex flex-wrap gap-x-3 gap-y-1 items-center" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="text-xs text-stone-700/60 tabular-nums w-40">{fmtDateTime(r.created_at)}</span>
                <span className={`badge ${r.action === 'delete' ? 'bg-red-100 text-red-800' : r.action === 'insert' ? 'bg-emerald-100 text-emerald-800' : 'bg-sand-200'}`}>{r.action}</span>
                <span className="font-medium">{r.table_name}</span>
                <span className="text-stone-700/70">{r.actor_email || 'system'}</span>
                {r.action === 'update' && <span className="text-xs text-stone-700/60">changed: {diff(r).join(', ')}</span>}
              </button>
              {open === r.id && <pre className="mt-2 text-xs bg-sand-100 rounded-xl p-3 overflow-x-auto">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SettingsTab() {
  const { settings, refresh, toast } = useApp()
  const [s, setS] = useState(settings)
  async function save(e: React.FormEvent) {
    e.preventDefault()
    try { await api.saveSettings({ ...s, currency: s.currency.toUpperCase(), extra_bed_rate: Number(s.extra_bed_rate) || 0 }); toast('Settings saved'); refresh() } catch (err) { toast(errMsg(err), 'err') }
  }
  async function backup() {
    try { const data = await api.exportAll(); download(`maison-gres-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json') }
    catch (err) { toast(errMsg(err), 'err') }
  }
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <form onSubmit={save} className="card p-4 space-y-3">
        <h3 className="text-xl font-semibold">Settings</h3>
        <Field label="Resort name"><input className="input" value={s.resort_name} onChange={e => setS({ ...s, resort_name: e.target.value })} /></Field>
        <Field label="Currency (ISO code, e.g. USD, EUR, LBP)"><input className="input uppercase" maxLength={3} value={s.currency} onChange={e => setS({ ...s, currency: e.target.value })} /></Field>
        <Field label="Default country code for phone numbers"><input className="input" inputMode="numeric" maxLength={4} value={s.country_code} onChange={e => setS({ ...s, country_code: e.target.value.replace(/\D/g, '') })} /></Field>
        <p className="text-xs text-stone-700/70 -mt-2">Numbers typed without + get this code. Example: "71 123 456" becomes +{toWhatsAppNumber('71 123 456', s.country_code || '961')}.</p>
        <Field label={`Extra bed, price per bed per night (${s.currency})`}><input className="input" type="number" min={0} step="0.01" value={s.extra_bed_rate} onChange={e => setS({ ...s, extra_bed_rate: Number(e.target.value) })} /></Field>
        <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={s.receipt_required} onChange={e => setS({ ...s, receipt_required: e.target.checked })} /> Staff must photograph the bill of every expense</label>
        <button className="btn-primary">Save settings</button>
      </form>
      <form onSubmit={save} className="card p-4 space-y-3 md:col-span-2">
        <h3 className="text-xl font-semibold">WhatsApp messages</h3>
        <p className="text-sm text-stone-700/80">Sent when you press Check in and Check out. You can still edit the text before sending. Placeholders: {PLACEHOLDERS.map(p => <code key={p} className="mx-0.5 rounded bg-sand-100 px-1 text-xs">{p}</code>)}</p>
        <div className="grid md:grid-cols-2 gap-3">
          <Field label="Welcome (check-in)"><textarea className="input" rows={5} value={s.welcome_template} onChange={e => setS({ ...s, welcome_template: e.target.value })} /></Field>
          <Field label="Goodbye (check-out)"><textarea className="input" rows={5} value={s.goodbye_template} onChange={e => setS({ ...s, goodbye_template: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary">Save messages</button>
          <button type="button" className="btn-ghost" onClick={() => setS({ ...s, welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye })}>Reset to default text</button>
        </div>
      </form>
      <div className="card p-4 space-y-3">
        <h3 className="text-xl font-semibold">Backup</h3>
        <p className="text-sm text-stone-700/80">Downloads everything (units, clients, bookings, payments, messages, users, audit log) as one file. The nightly automatic backup is the main safety net; this is an extra copy you can keep on your PC or a USB stick.</p>
        <button className="btn-outline" onClick={backup}>Download full backup</button>
      </div>
    </div>
  )
}
