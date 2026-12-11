import type { Api } from './api'
import { DEFAULT_TEMPLATES } from './messaging'
import type { UnitRate, AuditEntry, Client, Me, Payment, Profile, Reservation, Role, Settings, Unit } from './types'
import { parseISO, addDays, enrich, nights, overlaps, today, DEFAULT_EXTRA_BED_RATE } from './util'

/** In-memory sample data so the app can be explored without a backend. Nothing is saved. */
export interface DemoApi extends Api { setRole(r: Role): void }

const uid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6)
let seed = 7
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)]

const UNIT_NAMES = ['Olive', 'Cedar', 'Fig', 'Jasmine', 'Laurel', 'Myrtle', 'Pine', 'Sage', 'Thyme']
const NAMES = ['Rami Haddad', 'Nour Khalil', 'Sarah Mitchell', 'Karim Aoun', 'Lina Saad', 'Jad Nassar', 'Maya Fares',
  'Omar Zein', 'Claire Dubois', 'Elie Matar', 'Rita Gemayel', 'Tom Becker', 'Yasmine Chahine', 'Hadi Salameh', 'Ana Costa']

function seedData() {
  const units: Unit[] = UNIT_NAMES.map((n, i) => ({
    id: i + 1, name: `Unit ${i + 1} · ${n}`, description: i < 3 ? 'Garden studio' : i < 7 ? 'One-bedroom chalet' : 'Family villa',
    capacity: i < 3 ? 2 : i < 7 ? 4 : 6, nightly_rate: i < 3 ? 90 : i < 7 ? 140 : 220, active: true,
  }))
  const clients: Client[] = NAMES.map((n, i) => ({
    id: uid(), full_name: n, phone: `+961 ${70 + (i % 9)} ${String(100000 + i * 7919).slice(0, 3)} ${String(200 + i * 37).slice(0, 3)}`,
    email: n.toLowerCase().replace(' ', '.') + '@example.com', id_number: '', notes: i === 2 ? 'Prefers a quiet unit, late check-in.' : '',
    created_at: new Date(Date.now() - (60 - i) * 86400000).toISOString(),
  }))
  const reservations: Reservation[] = []
  const payments: Payment[] = []
  const t = today()
  for (const u of units) {
    let d = addDays(t, -50 + Math.floor(rnd() * 6))
    while (d < addDays(t, 75)) {
      d = addDays(d, rnd() < 0.25 ? 0 : 1 + Math.floor(rnd() * 8))
      const n = 2 + Math.floor(rnd() * 5)
      const co = addDays(d, n)
      const c = pick(clients)
      const beds = u.capacity >= 4 && rnd() < 0.2 ? 1 : 0
      const total = n * (u.nightly_rate + beds * DEFAULT_EXTRA_BED_RATE)
      const status = rnd() < 0.07 ? 'tentative' : 'confirmed'
      const r: Reservation = { id: uid(), unit_id: u.id, client_id: c.id, check_in: d, check_out: co, guests: 1 + Math.floor(rnd() * u.capacity) + beds, extra_beds: beds,
        total_amount: total, status, notes: '', created_at: new Date().toISOString(),
        checked_in_at: d < t ? new Date(parseISO(d).getTime() + 15 * 3600000).toISOString() : null,
        checked_out_at: co < t ? new Date(parseISO(co).getTime() + 11 * 3600000).toISOString() : null }
      reservations.push(r)
      const past = co <= t
      const x = rnd()
      const paidShare = past ? (x < 0.85 ? 1 : 0.5) : x < 0.35 ? 1 : x < 0.75 ? 0.3 : 0
      if (paidShare > 0) {
        payments.push({ id: uid(), reservation_id: r.id, amount: Math.round(total * paidShare), method: pick(['cash', 'card', 'transfer', 'whish']),
          paid_at: addDays(d, past ? 0 : -7), note: paidShare < 1 ? 'Deposit' : '' })
      }
      d = co
    }
  }
  const profiles: Profile[] = [
    { id: 'u-admin', email: 'elias@maison-gres.test', full_name: 'Elias (IT Admin)', role: 'admin', active: true, created_at: new Date().toISOString() },
    { id: 'u-manager', email: 'manager@maison-gres.test', full_name: 'Front desk manager', role: 'manager', active: true, created_at: new Date().toISOString() },
    { id: 'u-auditor', email: 'accountant@maison-gres.test', full_name: 'Accountant', role: 'auditor', active: true, created_at: new Date().toISOString() },
    { id: 'u-viewer', email: 'housekeeping@maison-gres.test', full_name: 'Housekeeping', role: 'viewer', active: true, created_at: new Date().toISOString() },
  ]
  // Demo season: higher prices over Christmas / New Year.
  const y = Number(t.slice(0, 4)) - (t.slice(5) < '01-06' ? 1 : 0)
  const unitRates: UnitRate[] = units.map(u => ({ id: uid(), unit_id: u.id, label: 'Christmas & New Year', start_date: `${y}-12-20`, end_date: `${y + 1}-01-05`, nightly_rate: Math.round(u.nightly_rate * 1.4) }))
  return { units, clients, reservations, payments, profiles, unitRates }
}

export function demoApi(): DemoApi {
  const db = seedData()
  let settings: Settings = { resort_name: 'Maison Gres', currency: 'USD', country_code: '961', welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye, extra_bed_rate: DEFAULT_EXTRA_BED_RATE }
  const audit: AuditEntry[] = []
  let role: Role = 'admin'
  let signedIn = true
  const listeners = new Set<() => void>()
  const me = (): Me => { const p = db.profiles.find(p => p.role === role)!; return { id: p.id, email: p.email, full_name: p.full_name, role } }
  const delay = <T,>(v: T) => new Promise<T>(r => setTimeout(() => r(structuredClone(v)), 120))
  const log = (action: string, table: string, id: string, before: unknown, after: unknown) =>
    audit.unshift({ id: audit.length + 1, actor_email: me().email, action, table_name: table, record_id: String(id),
      before: before ? structuredClone(before) as Record<string, unknown> : null, after: after ? structuredClone(after) as Record<string, unknown> : null, created_at: new Date().toISOString() })
  const need = (...roles: Role[]) => { if (!roles.includes(role)) throw new Error('Your role is not allowed to do that.') }

  return {
    mode: 'demo',
    setRole(r) { role = r; listeners.forEach(f => f()) },
    async getMe() { return signedIn ? me() : null },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
    async signIn() { signedIn = true; listeners.forEach(f => f()) },
    async signOut() { signedIn = false; listeners.forEach(f => f()) },
    async changePassword() { await delay(0) },

    async getSettings() { return delay(settings) },
    async saveSettings(s) { need('admin'); log('update', 'settings', '1', settings, s); settings = { ...s } },
    async listUnits() { return delay(db.units) },
    async saveUnit(u) {
      need('admin'); const i = db.units.findIndex(x => x.id === u.id)
      log(i >= 0 ? 'update' : 'insert', 'units', String(u.id), i >= 0 ? db.units[i] : null, u)
      if (i >= 0) db.units[i] = { ...u }; else db.units.push({ ...u })
    },
    async listUnitRates() { need('admin', 'manager', 'auditor'); return delay([...db.unitRates].sort((a, b) => a.start_date.localeCompare(b.start_date))) },
    async saveUnitRate(r) {
      need('admin', 'manager')
      if (r.end_date < r.start_date) throw new Error('The end date must be on or after the start date.')
      if (db.unitRates.some(x => x.id !== r.id && x.unit_id === r.unit_id && x.start_date <= r.end_date && r.start_date <= x.end_date))
        throw new Error('no_rate_overlap')
      if (r.id) { const i = db.unitRates.findIndex(x => x.id === r.id); log('update', 'unit_rates', r.id, db.unitRates[i], r); db.unitRates[i] = { ...r, id: r.id } }
      else { const row = { ...r, id: uid() }; db.unitRates.push(row); log('insert', 'unit_rates', row.id, null, row) }
    },
    async deleteUnitRate(id) {
      need('admin', 'manager'); const i = db.unitRates.findIndex(x => x.id === id)
      log('delete', 'unit_rates', id, db.unitRates[i], null); db.unitRates.splice(i, 1)
    },
    async setUnitRate(unitId, rate) {
      need('admin', 'manager'); if (!(rate >= 0)) throw new Error('Rate must be 0 or more.')
      const u = db.units.find(x => x.id === unitId); if (!u) throw new Error('Unit not found')
      const next = { ...u, nightly_rate: Math.round(rate * 100) / 100 }
      log('update', 'units', String(unitId), u, next); Object.assign(u, next)
    },

    async availability(from, to) {
      return delay(db.reservations.filter(r => r.status !== 'cancelled' && r.check_out >= from && r.check_in <= to)
        .map(({ id, unit_id, check_in, check_out, status }) => ({ id, unit_id, check_in, check_out, status })))
    },
    async listReservations(from, to) {
      need('admin', 'manager', 'auditor')
      const rows = db.reservations.filter(r => (!from || r.check_out >= from) && (!to || r.check_in <= to))
        .sort((a, b) => a.check_in.localeCompare(b.check_in))
      return delay(rows.map(r => enrich(r, db.clients.find(c => c.id === r.client_id) || null, db.payments.filter(p => p.reservation_id === r.id))))
    },
    async saveReservation(r) {
      need('admin', 'manager')
      if (nights(r.check_in, r.check_out) < 1) throw new Error('Check-out must be after check-in.')
      if (r.status !== 'cancelled' && db.reservations.some(x => x.id !== r.id && x.unit_id === r.unit_id && x.status !== 'cancelled' && overlaps(x, r)))
        throw new Error('This unit is already booked for some of those dates.')
      if (r.id) {
        const i = db.reservations.findIndex(x => x.id === r.id)
        log('update', 'reservations', r.id, db.reservations[i], r)
        db.reservations[i] = { ...db.reservations[i], ...r, id: r.id }
        return r.id
      }
      const id = uid(); const row = { ...r, id, created_at: new Date().toISOString() }
      db.reservations.push(row); log('insert', 'reservations', id, null, row); return id
    },
    async listClients() { need('admin', 'manager', 'auditor'); return delay([...db.clients].sort((a, b) => a.full_name.localeCompare(b.full_name))) },
    async saveClient(c) {
      need('admin', 'manager')
      if (c.id) {
        const i = db.clients.findIndex(x => x.id === c.id); log('update', 'clients', c.id, db.clients[i], c)
        db.clients[i] = { ...db.clients[i], ...c, id: c.id }; return c.id
      }
      const id = uid(); const row = { ...c, id, created_at: new Date().toISOString() }
      db.clients.push(row); log('insert', 'clients', id, null, row); return id
    },
    async addPayment(p) { need('admin', 'manager'); const row = { ...p, id: uid() }; db.payments.push(row); log('insert', 'payments', row.id, null, row) },
    async setStay(id, patch) {
      need('admin', 'manager'); const r = db.reservations.find(x => x.id === id)!
      const next = { ...r, ...patch }
      if (next.checked_out_at && !next.checked_in_at) throw new Error('Check the guest in first.')
      log('update', 'reservations', id, r, next); Object.assign(r, patch)
    },
    async logMessage(m) { need('admin', 'manager'); log('insert', 'guest_messages', uid(), null, m) },
    async deletePayment(id) {
      need('admin', 'manager'); const i = db.payments.findIndex(p => p.id === id)
      log('delete', 'payments', id, db.payments[i], null); db.payments.splice(i, 1)
    },

    async listProfiles() { need('admin', 'auditor'); return delay(db.profiles) },
    async updateProfile(id, patch) {
      need('admin'); const p = db.profiles.find(x => x.id === id)!
      const next = { ...p, ...patch }
      if (p.role === 'admin' && (next.role !== 'admin' || !next.active) && !db.profiles.some(x => x.id !== id && x.role === 'admin' && x.active))
        throw new Error('Cannot remove the last active IT Admin.')
      log('update', 'profiles', id, p, next); Object.assign(p, patch)
    },
    async createUser(u) {
      need('admin'); if (u.password.length < 8) throw new Error('Password must be at least 8 characters.')
      const row: Profile = { id: uid(), email: u.email, full_name: u.full_name, role: u.role, active: true, created_at: new Date().toISOString() }
      db.profiles.push(row); log('insert', 'profiles', row.id, null, row)
    },
    async resetPassword() { need('admin') },
    async listAudit() { need('admin', 'auditor'); return delay(audit) },
    async exportAll() { need('admin'); return delay({ exported_at: new Date().toISOString(), ...db, settings }) },

    async getFeedUrl() { return 'https://YOUR-PROJECT.supabase.co/functions/v1/ical?token=demo-token-shown-after-setup' },
    async rotateFeed() { return 'https://YOUR-PROJECT.supabase.co/functions/v1/ical?token=demo-token-' + uid() },
  }
}
