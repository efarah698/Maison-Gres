import { createClient } from '@supabase/supabase-js'
import type { Api } from './api'
import type { Availability, Client, Payment, ReservationFull, Task, Unit } from './types'
import { addDays, DEFAULT_EXTRA_BED_RATE, enrich, resortToday } from './util'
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
      const p = ok(await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle())
      if (!p || !p.active) { await sb.auth.signOut(); throw new Error('Your account is not active. Ask the IT Admin.') }
      return { id: p.id, email: p.email, full_name: p.full_name, role: p.role, teams: p.teams ?? [], shared_login: p.shared_login ?? false }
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
      // Viewers can't read this table (it holds a price), so they get no row and ask for the resort name only
      const s = ok(await sb.from('settings').select('*').eq('id', 1).maybeSingle())
        ?? { resort_name: ok(await sb.rpc('get_resort_name')) ?? 'Maison Gres', currency: 'USD' }
      return { country_code: '961', welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye, ...s, extra_bed_rate: Number(s.extra_bed_rate ?? DEFAULT_EXTRA_BED_RATE) }
    },
    async saveSettings({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate }) {
      ok(await sb.from('settings').update({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate }).eq('id', 1))
    },
    async listUnits() {
      let rows = ok(await sb.from('units').select('*').order('id'))
      if (!rows.length) rows = ok(await sb.rpc('get_units_basic')) // Viewer: same units, without the rates
      return rows.map((u: Unit) => ({ ...u, nightly_rate: Number(u.nightly_rate ?? 0) }))
    },
    async saveUnit(u) { ok(await sb.from('units').upsert(u)) },
    async setUnitRate(unitId, rate) { ok(await sb.rpc('set_unit_rate', { p_unit: unitId, p_rate: rate })) },

    async availability(from, to) {
      const rows = ok(await sb.rpc('get_availability', { p_from: from, p_to: to })) as Availability[]
      return rows.map(r => ({ ...r, guests: r.guests ?? 1, breakfast: r.breakfast ?? false, staff_note: r.staff_note ?? '' }))
    },
    async listReservations(from, to) {
      let q = sb.from('reservations').select('*, client:clients(*), payments(*)').order('check_in')
      if (from) q = q.gte('check_out', from)
      if (to) q = q.lte('check_in', to)
      const rows = ok(await q) as (ReservationFull & { client: Client; payments: Payment[] })[]
      return rows.map(({ client, payments, ...r }) => enrich({ ...r, extra_beds: r.extra_beds ?? 0, breakfast: r.breakfast ?? false, staff_note: r.staff_note ?? '', rate_override: r.rate_override == null ? null : Number(r.rate_override) }, client, (payments || []).map((p: Payment) => ({ ...p, amount: Number(p.amount) }))))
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
    async deleteClient(id, withBookings) { ok(await sb.rpc('delete_client', { p_client: id, p_with_bookings: withBookings })) },
    async addPayment(p) { ok(await sb.from('payments').insert(p)) },
    async setStay(id, patch) { ok(await sb.from('reservations').update(patch).eq('id', id)) },
    async logMessage(m) { ok(await sb.from('guest_messages').insert(m)) },
    async deletePayment(id) { ok(await sb.from('payments').delete().eq('id', id)) },

    async listProfiles() { return ok(await sb.from('profiles').select('*').order('created_at')) },
    async updateProfile(id, patch) { ok(await sb.from('profiles').update(patch).eq('id', id)) },
    async createUser(u) {
      // The deployed admin-users function doesn't know the Staff role: create with the weakest role, then set it
      const staff = u.role === 'staff'
      const { teams, shared_login, ...account } = u
      const { data, error } = await sb.functions.invoke('admin-users', { body: { action: 'create', ...account, role: staff ? 'viewer' : u.role } })
      if (error) throw new Error((await error.context?.json?.().catch(() => null))?.error || error.message)
      if (data?.error) throw new Error(data.error)
      if (staff) await api.updateProfile(data.id, { role: 'staff', teams, shared_login })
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
      const tables = ['units', 'clients', 'reservations', 'payments', 'settings', 'guest_messages', 'profiles', 'task_templates', 'task_checks', 'audit_log'] as const
      const res = await Promise.all(tables.map(t => sb.from(t).select('*')))
      return { exported_at: new Date().toISOString(), ...Object.fromEntries(tables.map((t, i) => [t, ok(res[i])])) }
    },

    async listTasks(from, to) {
      // Supabase returns 1000 rows at most per call; a busy month has more
      const out: Task[] = []
      for (;;) {
        const page = ok(await sb.rpc('get_tasks', { p_from: from, p_to: to }).range(out.length, out.length + 999)) as Task[]
        out.push(...page)
        if (page.length < 1000) return out
      }
    },
    async guestNames() {
      const rows = ok(await sb.rpc('get_guest_names')) as { reservation_id: string; guest_name: string }[]
      return Object.fromEntries(rows.map(r => [r.reservation_id, r.guest_name]))
    },
    async completeTask(t, r) {
      let path: string | null = null
      if (r.photo) {
        const { data: { session } } = await sb.auth.getSession()
        if (!session) throw new Error('Not signed in')
        path = `${session.user.id}/${crypto.randomUUID()}.jpg`
        ok(await sb.storage.from('task-photos').upload(path, r.photo, { contentType: 'image/jpeg' }))
      }
      ok(await sb.rpc('complete_task', { p_template: t.template_id, p_unit: t.unit_id, p_due: t.due, p_status: r.status, p_note: r.note, p_level: r.level, p_photo: path, p_name: r.name || null }))
    },
    async reopenTask(t) { ok(await sb.rpc('reopen_task', { p_template: t.template_id, p_unit: t.unit_id, p_due: t.due })) },
    async taskPhotoUrl(path) { return (await sb.storage.from('task-photos').createSignedUrl(path, 600)).data?.signedUrl ?? null },
    async cleanTaskPhotos() {
      const old = ok(await sb.from('task_checks').select('photo_path').not('photo_path', 'is', null).lt('due', addDays(resortToday(), -90)).limit(200)) as Pick<Task, 'photo_path'>[]
      if (!old.length) return
      ok(await sb.storage.from('task-photos').remove(old.map(o => o.photo_path!)))
      ok(await sb.rpc('forget_old_photos'))
    },
    async listTaskTemplates() { return ok(await sb.from('task_templates').select('id,team,title,title_ar,frequency,weekday,months,photo_required,asks_level,sort,active').order('team').order('sort').order('id')) },
    async saveTaskTemplate({ id, ...t }) {
      ok(id ? await sb.from('task_templates').update(t).eq('id', id) : await sb.from('task_templates').insert(t))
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
