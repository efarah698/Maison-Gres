import { createClient } from '@supabase/supabase-js'
import type { Api } from './api'
import type { Client, Payment, ReservationFull, Unit, UnitRate } from './types'
import { DEFAULT_EXTRA_BED_RATE, enrich } from './util'
import { DEFAULT_TEMPLATES } from './messaging'

export function supabaseApi(url: string, anonKey: string): Api {
  const sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (r: { data: any; error: unknown }): any => { if (r.error) throw r.error; return r.data }

  const api: Api = {
    mode: 'live',
    async getMe() {
      const { data: { session } } = await sb.auth.getSession()
      if (!session) return null
      const p = ok(await sb.from('profiles').select('id,email,full_name,role,active').eq('id', session.user.id).maybeSingle())
      if (!p || !p.active) { await sb.auth.signOut(); throw new Error('Your account is not active. Ask the IT Admin.') }
      return { id: p.id, email: p.email, full_name: p.full_name, role: p.role }
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') cb() })
      return () => data.subscription.unsubscribe()
    },
    async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })) },
    async signOut() { await sb.auth.signOut() },
    async changePassword(password) { ok(await sb.auth.updateUser({ password })) },

    async getSettings() {
      // select('*') + defaults keeps the app working even before migration 0005 is run
      const s = ok(await sb.from('settings').select('*').eq('id', 1).single())
      return { country_code: '961', welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye, ...s, extra_bed_rate: Number(s.extra_bed_rate ?? DEFAULT_EXTRA_BED_RATE) }
    },
    async saveSettings({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate }) {
      ok(await sb.from('settings').update({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate }).eq('id', 1))
    },
    async listUnits() { return ok(await sb.from('units').select('*').order('id')).map((u: Unit) => ({ ...u, nightly_rate: Number(u.nightly_rate) })) },
    async saveUnit(u) { ok(await sb.from('units').upsert(u)) },
    async listUnitRates() {
      return ok(await sb.from('unit_rates').select('id,unit_id,label,start_date,end_date,nightly_rate').order('start_date')).map((r: UnitRate) => ({ ...r, nightly_rate: Number(r.nightly_rate) }))
    },
    async saveUnitRate(r) {
      const { id, ...rest } = r
      if (id) ok(await sb.from('unit_rates').update(rest).eq('id', id)); else ok(await sb.from('unit_rates').insert(rest))
    },
    async deleteUnitRate(id) { ok(await sb.from('unit_rates').delete().eq('id', id)) },
    async setUnitRate(unitId, rate) { ok(await sb.rpc('set_unit_rate', { p_unit: unitId, p_rate: rate })) },

    async availability(from, to) {
      return ok(await sb.rpc('get_availability', { p_from: from, p_to: to }))
    },
    async listReservations(from, to) {
      let q = sb.from('reservations').select('*, client:clients(*), payments(*)').order('check_in')
      if (from) q = q.gte('check_out', from)
      if (to) q = q.lte('check_in', to)
      const rows = ok(await q) as (ReservationFull & { client: Client; payments: Payment[] })[]
      return rows.map(({ client, payments, ...r }) => enrich({ ...r, extra_beds: r.extra_beds ?? 0, rate_override: r.rate_override == null ? null : Number(r.rate_override) }, client, (payments || []).map((p: Payment) => ({ ...p, amount: Number(p.amount) }))))
    },
    async saveReservation(r) {
      const { id, ...rest } = r
      if (id) { ok(await sb.from('reservations').update(rest).eq('id', id)); return id }
      return ok(await sb.from('reservations').insert(rest).select('id').single()).id
    },
    async listClients() { return ok(await sb.from('clients').select('*').order('full_name')) },
    async saveClient(c) {
      const { id, ...rest } = c
      if (id) { ok(await sb.from('clients').update(rest).eq('id', id)); return id }
      return ok(await sb.from('clients').insert(rest).select('id').single()).id
    },
    async addPayment(p) { ok(await sb.from('payments').insert(p)) },
    async setStay(id, patch) { ok(await sb.from('reservations').update(patch).eq('id', id)) },
    async logMessage(m) { ok(await sb.from('guest_messages').insert(m)) },
    async deletePayment(id) { ok(await sb.from('payments').delete().eq('id', id)) },

    async listProfiles() { return ok(await sb.from('profiles').select('*').order('created_at')) },
    async updateProfile(id, patch) { ok(await sb.from('profiles').update(patch).eq('id', id)) },
    async createUser(u) {
      const { data, error } = await sb.functions.invoke('admin-users', { body: { action: 'create', ...u } })
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message)
      if (data?.error) throw new Error(data.error)
    },
    async resetPassword(user_id, password) {
      const { data, error } = await sb.functions.invoke('admin-users', { body: { action: 'reset_password', user_id, password } })
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message)
      if (data?.error) throw new Error(data.error)
    },
    async listAudit(limit = 300) {
      return ok(await sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(limit))
    },
    async exportAll() {
      const [units, clients, reservations, payments, settings] = await Promise.all([
        sb.from('units').select('*'), sb.from('clients').select('*'), sb.from('reservations').select('*'),
        sb.from('payments').select('*'), sb.from('settings').select('*')])
      return { exported_at: new Date().toISOString(), units: ok(units), clients: ok(clients), reservations: ok(reservations), payments: ok(payments), settings: ok(settings) }
    },

    async getFeedUrl() {
      const { data: { session } } = await sb.auth.getSession()
      if (!session) return null
      const row = ok(await sb.from('calendar_tokens').select('token').eq('user_id', session.user.id).maybeSingle())
      return row ? `${url}/functions/v1/ical?token=${row.token}` : null
    },
    async rotateFeed() {
      const { data: { session } } = await sb.auth.getSession()
      if (!session) throw new Error('Not signed in')
      await sb.from('calendar_tokens').delete().eq('user_id', session.user.id)
      const row = ok(await sb.from('calendar_tokens').insert({ user_id: session.user.id }).select('token').single())
      return `${url}/functions/v1/ical?token=${row.token}`
    },
  }
  return api
}
