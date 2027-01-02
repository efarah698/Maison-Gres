import { overpaid } from './util'
import { createClient } from '@supabase/supabase-js'
import type { Api } from './api'
import type { Facture, StockReportRow, StockBarcode, ImportResult, AccountEntry, Business, Laundry, LinenCount, LinenMove, LinenStock, StockItem, StockMove, Availability, Client, Collection, Payment, Problem, ReceptionGuest, ReservationFull, Task, Unit } from './types'
import { addDays, DEFAULT_EXTRA_BED_RATE, enrich, resortToday } from './util'
import { forgetPush } from './push'
import { DEFAULT_TEMPLATES } from './messaging'

export function supabaseApi(url: string, anonKey: string): Api {
  const sb = createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = (r: { data: any; error: unknown }): any => { if (r.error) throw r.error; return r.data }

  /** Supabase returns 1000 rows at most per call; a busy month has more. */
  async function all<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
    const out: T[] = []
    for (;;) {
      const page = ok(await sb.rpc(fn, args).range(out.length, out.length + 999)) as T[]
      out.push(...page)
      if (page.length < 1000) return out
    }
  }
  /** The same for a table: give the query, page by page. */
  async function pages<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
    const out: T[] = []
    for (;;) {
      const page = ok(await query(out.length, out.length + 999)) as T[]
      out.push(...page)
      if (page.length < 1000) return out
    }
  }
  /** Do something that may alert other people, then have the server send the phone alerts. Those must never block or fail the action. */
  async function act(fn: string, args: Record<string, unknown>) {
    ok(await sb.rpc(fn, args))
    sb.functions.invoke('push', { body: { action: 'send' } }).catch(() => {})
  }
  async function upload(photo: Blob | null, bucket = 'task-photos') {
    if (!photo) return null
    const { data: { session } } = await sb.auth.getSession()
    if (!session) throw new Error('Not signed in')
    const path = `${session.user.id}/${crypto.randomUUID()}.jpg`
    ok(await sb.storage.from(bucket).upload(path, photo, { contentType: 'image/jpeg' }))
    return path
  }
  const which = (t: Task) => ({ p_template: t.template_id, p_unit: t.unit_id, p_due: t.due })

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
    async signOut() {
      // This phone must stop getting alerts meant for the person who signs out
      const endpoint = await forgetPush().catch(() => null)
      if (endpoint) await sb.rpc('drop_push', { p_endpoint: endpoint })
      await sb.auth.signOut()
    },
    async changePassword(password) { ok(await sb.auth.updateUser({ password })) },

    async getSettings() {
      // select('*') + defaults keeps the app working even before migration 0005 is run
      // Viewers can't read this table (it holds a price), so they get no row and ask for the resort name only
      const s = ok(await sb.from('settings').select('*').eq('id', 1).maybeSingle())
        ?? { resort_name: ok(await sb.rpc('get_resort_name')) ?? 'Maison Gres', currency: 'USD', ...((await sb.rpc('get_office_settings')).data?.[0] ?? {}) }
      return { country_code: '961', receipt_required: true, welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye, ...s, extra_bed_rate: Number(s.extra_bed_rate ?? DEFAULT_EXTRA_BED_RATE) }
    },
    async saveSettings({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate, receipt_required }) {
      ok(await sb.from('settings').update({ resort_name, currency, country_code, welcome_template, goodbye_template, extra_bed_rate, receipt_required }).eq('id', 1))
    },
    async listUnits() {
      let rows = ok(await sb.from('units').select('*').order('id'))
      if (!rows.length) rows = ok(await sb.rpc('get_units_basic')) // Viewer: same units, without the rates
      return rows.map((u: Unit) => ({ ...u, nightly_rate: Number(u.nightly_rate ?? 0), business: u.business ?? 'gres' }))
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
      const tables = ['units', 'clients', 'reservations', 'payments', 'settings', 'guest_messages', 'profiles', 'task_templates', 'task_checks', 'problems', 'collections', 'account_categories', 'account_entries', 'stock_items', 'stock_moves', 'stock_barcodes', 'stock_aliases', 'factures', 'facture_lines', 'linen_items', 'laundry_batches', 'laundry_lines', 'linen_counts', 'linen_count_lines', 'linen_moves', 'audit_log'] as const
      const res = await Promise.all(tables.map(t => sb.from(t).select('*')))
      return { exported_at: new Date().toISOString(), ...Object.fromEntries(tables.map((t, i) => [t, ok(res[i])])) }
    },

    async listTasks(from, to) { return all<Task>('get_tasks', { p_from: from, p_to: to }) },
    async receptionGuests() {
      const rows = ok(await sb.rpc('get_reception_guests')) as (ReceptionGuest & { reservation_id: string })[]
      return Object.fromEntries(rows.map(({ reservation_id, ...g }) => [reservation_id, { ...g, remaining: Number(g.remaining), waiting: Number(g.waiting) }]))
    },
    async unitNotes() { return ok(await sb.rpc('get_unit_notes')) },
    async reportCollected(id, amount, note, name) { await act('report_collected', { p_reservation: id, p_amount: amount, p_note: note, p_name: name || null }) },
    async listCollections() {
      const rows = ok(await sb.from('collections').select('id, reservation_id, amount, note, collected_by_name, created_at, reservation:reservations(unit:units(name), client:clients(full_name))').eq('status', 'waiting').order('created_at'))
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return rows.map(({ reservation: r, ...k }: any): Collection => ({ ...k, amount: Number(k.amount), unit_name: r?.unit?.name ?? '', guest_name: r?.client?.full_name ?? '' }))
    },
    async recordCollection(id, method) { await act('handle_collection', { p_id: id, p_record: true, p_method: method }) },
    async refuseCollection(id, reason) { await act('handle_collection', { p_id: id, p_record: false, p_reason: reason }) },
    async completeTask(t, r) { await act('complete_task', { ...which(t), p_note: r.note, p_level: r.level, p_photo: await upload(r.photo), p_name: r.name || null, p_answer: r.answer ?? null }) },
    async approveWork(t, name) { await act('approve_work', { ...which(t), p_name: name || null }) },
    async sendBack(t, reason, name) { await act('send_back', { ...which(t), p_reason: reason, p_name: name || null }) },
    async listProblems() { return all<Problem>('get_problems', {}) },
    async reportProblem(p) { await act('report_problem', { p_text: p.description, p_unit: p.unit_id, p_place: p.place, p_template: p.template_id, p_photo: await upload(p.photo), p_name: p.name || null }) },
    async solveProblem(id, r) { await act('solve_problem', { p_id: id, p_note: r.note, p_photo: await upload(r.photo), p_name: r.name || null }) },
    async confirmProblem(id, good, note, name) { await act('confirm_problem', { p_id: id, p_ok: good, p_note: note, p_name: name || null }) },
    async listAlerts() { return ok(await sb.from('alerts').select('id, ref, title, body, created_at, read_at').order('id', { ascending: false }).limit(50)) },
    async readAlerts() { ok(await sb.rpc('read_alerts')) },
    async pushKey() { const { data, error } = await sb.functions.invoke('push', { body: { action: 'key' } }); return error ? null : data?.key ?? null },
    async savePush(p) { ok(await sb.rpc('save_push', { p_endpoint: p.endpoint, p_p256dh: p.p256dh, p_auth: p.auth })) },
    async taskPhotoUrl(path) { return (await sb.storage.from('task-photos').createSignedUrl(path, 600)).data?.signedUrl ?? null },
    async cleanTaskPhotos() {
      const old = ok(await sb.from('task_checks').select('photo_path').not('photo_path', 'is', null).lt('due', addDays(resortToday(), -90)).limit(200)) as Pick<Task, 'photo_path'>[]
      if (!old.length) return
      ok(await sb.storage.from('task-photos').remove(old.map(o => o.photo_path!)))
      ok(await sb.rpc('forget_old_photos'))
    },
    async listTaskTemplates() { return ok(await sb.from('task_templates').select('id,team,place,place_ar,title,title_ar,frequency,weekday,months,photo_required,asks_level,low_level,sort,active').order('team').order('sort').order('id')) },
    async saveTaskTemplate({ id, ...t }) {
      ok(id ? await sb.from('task_templates').update(t).eq('id', id) : await sb.from('task_templates').insert(t))
    },

    async listEntries(from, to) {
      const rows = await pages<AccountEntry>((a, b) => sb.from('account_entries').select('*').gte('day', from).lte('day', to).order('day', { ascending: false }).order('created_at', { ascending: false }).order('id').range(a, b))
      return rows.map(e => ({ ...e, amount: Number(e.amount) }))
    },
    async bookingIncome(from, to) {
      type Row = { id: string; reservation_id: string; paid_at: string; amount: number; note: string; r: { check_in: string; check_out: string; status: string; total_amount: number; u: { name: string; business: Business }; client: { full_name: string } | null; all: { amount: number }[] } }
      const rows = await pages<Row>((a, b) => sb.from('payments').select('id, reservation_id, paid_at, amount, note, r:reservations(check_in, check_out, status, total_amount, u:units(name, business), client:clients(full_name), all:payments(amount))').gte('paid_at', from).lte('paid_at', to).order('id').range(a, b))
      return rows.map(({ r, ...p }) => ({ ...p, amount: Number(p.amount), business: r.u.business, unit: r.u.name, guest: r.client?.full_name ?? '', check_in: r.check_in, check_out: r.check_out, cancelled: r.status === 'cancelled', total: Number(r.total_amount),
        over: overpaid(r.total_amount, r.all) }))
    },
    async addEntry(e) { ok(await sb.rpc('add_entry', { p_business: e.business, p_kind: e.kind, p_category: e.category_id, p_amount: e.amount, p_day: e.day, p_note: e.note, p_photo: await upload(e.photo, 'receipts'), p_name: e.name || null })) },
    async cancelEntry(id, reason, name) { ok(await sb.rpc('cancel_entry', { p_id: id, p_reason: reason, p_name: name || null })) },
    async receiptUrl(path) { return (await sb.storage.from('receipts').createSignedUrl(path, 600)).data?.signedUrl ?? null },
    async listCategories() { return ok(await sb.from('account_categories').select('*').order('id')) },
    async saveCategory({ id, kind, name, name_ar, kitchen, active }) {
      const row = { name, name_ar, kitchen, active }
      ok(id ? await sb.from('account_categories').update(row).eq('id', id) : await sb.from('account_categories').insert({ kind, ...row }))
    },
    async listStock() {
      const rows = ok(await sb.from('stock_items').select('*').order('category').order('name')) as StockItem[]
      return rows.map(i => ({ ...i, qty: Number(i.qty), minimum: Number(i.minimum) }))
    },
    async saveStockItem({ id, team, name, name_ar, category, measure, minimum, active }) {
      const row = { team, name, name_ar, category, measure, minimum, active }
      ok(id ? await sb.from('stock_items').update(row).eq('id', id) : await sb.from('stock_items').insert(row))
    },
    async importStock(team, day, rows, save) {
      const list = rows.map(({ name, name_ar, category, measure, minimum, qty }) => ({ name, name_ar, category, measure, minimum, qty }))
      const out: ImportResult[] = []
      for (let i = 0; i < list.length; i += 1000) { // one answer holds 1000 rows at most
        const part = ok(await sb.rpc('import_stock', { p_team: team, p_day: day, p_rows: list.slice(i, i + 1000), p_save: save })) as ImportResult[]
        out.push(...part.map(r => ({ ...r, n: r.n + i, had: r.had == null ? null : Number(r.had) })))
      }
      return out
    },
    async listMoves(itemId) {
      const rows = ok(await sb.from('stock_moves').select('*').eq('item_id', itemId).order('id', { ascending: false }).limit(50)) as StockMove[]
      return rows.map(m => ({ ...m, change: Number(m.change), balance: Number(m.balance) }))
    },
    async moveStock(itemId, kind, qty, note, name) { await act('move_stock', { p_item: itemId, p_kind: kind, p_qty: qty, p_note: note, p_name: name || null }) },
    async listStockLog(team) {
      const rows = ok(await sb.from('stock_moves').select('*, item:stock_items!inner(team)').eq('item.team', team).eq('imported', false).order('id', { ascending: false }).limit(200)) as StockMove[]
      return rows.map(m => ({ ...m, change: Number(m.change), balance: Number(m.balance) }))
    },
    async listBarcodes() { return (await pages<StockBarcode>((a, b) => sb.from('stock_barcodes').select('*').order('id').range(a, b))).map(b => ({ ...b, pack: Number(b.pack) })) },
    async linkBarcode(code, itemId, pack, name) { ok(await sb.rpc('link_barcode', { p_code: code, p_item: itemId, p_pack: pack, p_name: name || null })) },
    async unlinkBarcode(id) { ok(await sb.rpc('unlink_barcode', { p_id: id })) },
    async listAliases() { return pages((a, b) => sb.from('stock_aliases').select('*').order('team').order('key').range(a, b)) },
    async importFacture(f) {
      const lines = f.lines.map(({ new_item, ...l }) => ({ ...l, ...new_item }))
      return ok(await sb.rpc('import_facture', { p_business: f.business, p_category: f.category_id, p_supplier: f.supplier, p_number: f.number, p_day: f.day, p_total: f.total, p_currency: f.currency, p_rate: f.rate, p_lines: lines, p_photo: await upload(f.photo, 'receipts'), p_gap_ok: f.gap_ok, p_name: f.name || null }))
    },
    async listFactures(which) {
      type Row = Omit<Facture, 'day' | 'business' | 'amount' | 'created_by_name' | 'cancelled'> & { entry: { day: string; business: Business; amount: number; created_by_name: string; cancelled_at: string | null } }
      const rows = await pages<Row>((a, b) => {
        const q = sb.from('factures').select('*, entry:account_entries!inner(day, business, amount, created_by_name, cancelled_at), lines:facture_lines(id, text, item_id, qty, amount)')
        return ('entry' in which ? q.eq('entry_id', which.entry) : q.gte('entry.day', which.from).lte('entry.day', which.to)).order('id').order('id', { referencedTable: 'facture_lines' }).range(a, b)
      })
      return rows.map(({ entry: { cancelled_at, ...e }, ...f }) => ({ ...f, ...e, amount: Number(e.amount), total: Number(f.total), rate: Number(f.rate), gap: Number(f.gap), cancelled: !!cancelled_at, lines: f.lines.map(l => ({ ...l, qty: l.qty === null ? null : Number(l.qty), amount: Number(l.amount) })) })).sort((a, b) => b.day.localeCompare(a.day))
    },
    async stockReport(from, to) {
      const rows = await pages<StockReportRow>((a, b) => sb.rpc('get_stock_report', { p_from: from, p_to: to }).order('item_id').range(a, b))
      return rows.map(r => ({ ...r, opening: Number(r.opening), bought: Number(r.bought), spent: Number(r.spent), taken: Number(r.taken), difference: Number(r.difference), closing: Number(r.closing) }))
    },
    async listTaken(from, to) {
      const rows = await pages<StockMove>((a, b) => sb.from('stock_moves').select('*').eq('kind', 'out').gte('day', from).lte('day', to).order('id').range(a, b))
      return rows.map(m => ({ ...m, change: Number(m.change), balance: Number(m.balance) }))
    },
    async listLaundry() {
      const q = () => sb.from('laundry_batches').select('*, lines:laundry_lines(item_id, sent, returned)').order('sent_at', { ascending: false })
      const [open, closed] = await Promise.all([q().eq('status', 'out'), q().neq('status', 'out').limit(100)])
      return [...ok(open), ...ok(closed)] as Laundry[]
    },
    async listLinen() { return ok(await sb.from('linen_items').select('*').order('id')) },
    async saveLinen({ id, business, name, name_ar, active, washed }) {
      const row = { name, name_ar, active, washed }
      ok(id ? await sb.from('linen_items').update(row).eq('id', id) : await sb.from('linen_items').insert({ ...row, business }))
    },
    async sendLaundry(l) { ok(await sb.rpc('send_laundry', { p_lines: l.lines, p_unit: l.unit_id, p_note: l.note, p_name: l.name || null })) },
    async receiveLaundry(id, r) { await act('receive_laundry', { p_batch: id, p_lines: r.lines, p_close: r.close, p_note: r.note, p_name: r.name || null }) },
    async cancelLaundry(id, name) { ok(await sb.rpc('cancel_laundry', { p_batch: id, p_name: name || null })) },
    async linenStock() { return ok(await sb.rpc('get_linen_stock')) as LinenStock[] },
    async listLinenCounts() { return ok(await sb.from('linen_counts').select('*, lines:linen_count_lines(item_id, rooms, here, out, expected, added_by_name, added_at)').order('counted_at', { ascending: false }).limit(80)) as LinenCount[] },
    async listLinenMoves() { return ok(await sb.from('linen_moves').select('*').order('id', { ascending: false }).limit(50)) as LinenMove[] },
    async saveLinenCount(c) { await act('save_linen_count', { p_lines: c.lines, p_note: c.note, p_name: c.name || null }) },
    async countLinenItem(l, name) { await act('count_linen_item', { p_item: l.item, p_rooms: l.rooms, p_here: l.here, p_out: l.out, p_name: name || null }) },
    async cancelLinenCount(id, name) { ok(await sb.rpc('cancel_linen_count', { p_id: id, p_name: name || null })) },
    async importLinen(rows, day, off) { await act('import_linen', { p_rows: rows, p_day: day, p_off: off }) },
    async moveLinen(itemId, kind, qty, note, name) { await act('move_linen', { p_item: itemId, p_kind: kind, p_qty: qty, p_note: note, p_name: name || null }) },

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
