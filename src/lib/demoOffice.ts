import type { Api } from './api'
import type { Client, Facture, StockAlias, StockBarcode, ImportResult, Business, Reservation, Settings, StockTeam, AccountCategory, AccountEntry, EntryKind, Laundry, LinenItem, LinenCount, LinenMove, Me, Payment, Role, StockItem, StockMove, Team, Unit } from './types'
import { overpaid, addDays, resortDay, resortToday } from './util'

export type OfficeApi = Pick<Api, 'listEntries' | 'bookingIncome' | 'addEntry' | 'cancelEntry' | 'receiptUrl' | 'listCategories' | 'saveCategory' | 'listStock' | 'saveStockItem' | 'importStock' | 'listMoves' | 'moveStock' | 'listStockLog' | 'listBarcodes' | 'linkBarcode' | 'unlinkBarcode' | 'listAliases' | 'importFacture' | 'listFactures' | 'stockReport' | 'listTaken'
  | 'listLaundry' | 'listLinen' | 'saveLinen' | 'sendLaundry' | 'receiveLaundry' | 'cancelLaundry' | 'linenStock' | 'listLinenCounts' | 'listLinenMoves' | 'saveLinenCount' | 'cancelLinenCount' | 'moveLinen' | 'importLinen' | 'countLinenItem'>
interface Ctx {
  db: { payments: Payment[]; clients: Client[]; units: Unit[]; reservations: Reservation[] }; settings(): Settings; me(): Me; need(...r: Role[]): void; delay<T>(v: T): Promise<T>
  log(action: string, table: string, id: string, before: unknown, after: unknown): void
  who(name?: string): string; boss(): boolean; inTeam(...t: Team[]): boolean; url(b: Blob | null): string | null
  tell(roles: Role[], teams: Team[], ref: string, title: string, body: string): void; settle(ref: string): void
}

/** Accounting, stock and laundry in the demo: same rules as migration 0012, kept in memory. */
export function demoOffice({ db, settings, me, need, delay, log, who, boss, inTeam, url, tell, settle }: Ctx): OfficeApi {
  const NO = 'Your role is not allowed to do that.'
  const sees = (t: Team) => boss() || me().role === 'auditor' || inTeam(t)
  const acts = (t: Team) => { if (!boss() && !inTeam(t)) throw new Error(NO) }
  const now = resortToday(), at = (days: number, h = 10) => new Date(Date.now() - days * 86400000 - h * 360000).toISOString()
  let n = 0
  const id = () => `o${++n}`

  const cats: AccountCategory[] = ([
    ['expense', 'Food and drinks', 'مأكولات ومشروبات', true],
    ['expense', 'Kitchen supplies', 'لوازم المطبخ', true],
    ['expense', 'Cooking gas', 'غاز المطبخ', true],
    ['expense', 'Maintenance and repairs', 'صيانة وتصليحات', true],
    ['expense', 'Mezout', 'مازوت', true],
    ['expense', 'Electricity and generator', 'كهرباء ومولّد', true],
    ['expense', 'Water', 'مياه', true],
    ['expense', 'Internet and phone', 'إنترنت وهاتف', true],
    ['expense', 'Cleaning supplies', 'مواد تنظيف', true],
    ['expense', 'Laundry', 'غسيل', true],
    ['expense', 'Other expense', 'مصاريف أخرى', true],
    ['expense', 'Salaries', 'رواتب', false],
    ['income', 'Meals and drinks sold', 'مبيع وجبات ومشروبات', false],
    ['income', 'Events', 'مناسبات', false],
    ['income', 'Other income', 'مداخيل أخرى', false],
  ] as [EntryKind, string, string, boolean][]).map(([kind, name, name_ar, kitchen], i) => ({ id: i + 1, kind, name, name_ar, kitchen, active: true }))
  const entries: AccountEntry[] = []
  const E = (days: number, business: Business, cat: string, amount: number, note: string, kitchen = true, x: Partial<AccountEntry> = {}) => { const c = cats.find(k => k.name === cat)!; entries.push({
    id: id(), business, kind: c.kind, category_id: c.id, amount, day: addDays(now, -days), note, photo_path: null, team: kitchen ? 'kitchen' : '', created_by: kitchen ? 'u-kitchen' : 'u-manager',
    created_by_name: kitchen ? 'Sami' : 'Front desk manager', created_at: at(days), cancelled_at: null, cancelled_by_name: null, cancel_reason: '', ...x }) }
  for (let m = 0; m < 3; m++) {
    const d = m * 30
    E(d, 'gres', 'Food and drinks', 64.5, 'Vegetables, eggs and bread'); E(d, 'orea', 'Electricity and generator', 110, 'Electricity bill'); E(d, 'gres', 'Electricity and generator', 190, 'Electricity bill'); E(d, 'gres', 'Meals and drinks sold', 85, 'Dinner, table of 5', false)
    E(d + 1, 'gres', 'Food and drinks', 38, 'Cheese and labneh'); E(d + 2, 'gres', 'Cooking gas', 24, '2 gas bottles'); E(d + 3, 'gres', 'Mezout', 420, '500 liters'); E(d + 3, 'orea', 'Mezout', 170, '200 liters')
    E(d + 5, 'orea', 'Maintenance and repairs', 75, 'Plumber, Orea 2'); E(d + 8, 'gres', 'Salaries', 1200, 'Two salaries', false); E(d + 8, 'orea', 'Salaries', 500, '', false)
  }
  E(1, 'gres', 'Food and drinks', 380, 'Cheese and labneh', true, { cancelled_at: at(1, 9), cancelled_by_name: 'Sami', cancel_reason: 'Typed 380 instead of 38' })

  const stock: StockItem[] = ([
    ['reception', 'Toilet paper', 'ورق تواليت', 'Bathroom', 'rolls', 24, 60],
    ['reception', 'Soap', 'صابون', 'Bathroom', 'pcs', 20, 14],
    ['reception', 'Shampoo', 'شامبو', 'Bathroom', 'pcs', 20, 45],
    ['reception', 'Floor cleaner', 'منظّف أرض', 'Cleaning', 'bottles', 3, 7],
    ['reception', 'Bleach', 'كلور', 'Cleaning', 'bottles', 3, 3],
    ['reception', 'Garbage bags', 'أكياس نفايات', 'Cleaning', 'rolls', 5, 11],
    ['reception', 'Laundry detergent', 'مسحوق غسيل', 'Cleaning', 'kg', 5, 12.5],
    ['reception', 'Drinking water', 'مياه شرب', 'Guests', 'packs', 6, 18],
    ['reception', 'Firewood', 'حطب', 'Guests', 'bags', 10, 32],
    ['reception', 'Light bulbs', 'لمبات', 'Maintenance', 'pcs', 5, 9],
    ['kitchen', 'Coffee', 'قهوة', 'Breakfast', 'kg', 2, 4.5],
    ['kitchen', 'Tea', 'شاي', 'Breakfast', 'boxes', 2, 5],
    ['kitchen', 'Sugar', 'سكّر', 'Breakfast', 'kg', 3, 8],
    ['kitchen', 'Eggs', 'بيض', 'Fresh', 'pcs', 30, 24],
    ['kitchen', 'Milk', 'حليب', 'Fresh', 'liters', 6, 10],
    ['kitchen', 'Labneh and cheese', 'لبنة وجبنة', 'Fresh', 'kg', 2, 3],
    ['kitchen', 'Olive oil', 'زيت زيتون', 'Cooking', 'liters', 3, 4],
    ['kitchen', 'Whisky 70 cl', 'ويسكي 70 سل', 'Bar', 'bottles', 3, 12],
    ['kitchen', 'Arak 1 L', 'عرق 1 ل', 'Bar', 'bottles', 3, 9],
    ['kitchen', 'Gas bottles', 'قوارير غاز', 'Cooking', 'pcs', 1, 2],
  ] as [StockTeam, string, string, string, string, number, number][]).map(([team, name, name_ar, category, measure, minimum, qty], i) => ({ id: i + 1, team, name, name_ar, category, measure, minimum, qty, active: true, counted_on: addDays(now, -20) }))
  const moves: StockMove[] = []
  const barcodes: StockBarcode[] = [{ id: 1, code: '5000000000012', item_id: stock.find(s => s.name.startsWith('Whisky'))!.id, pack: 1, added_by_name: 'Sami', added_at: at(3) }]
  for (const s of stock) {
    const buy = s.minimum * 2
    moves.push({ id: ++n, item_id: s.id, kind: 'count', change: s.qty + 6 - buy, balance: s.qty + 6 - buy, note: 'First count', done_by_name: 'Front desk manager', done_at: at(20), day: addDays(now, -20), imported: false })
    moves.push({ id: ++n, item_id: s.id, kind: 'in', change: buy, balance: s.qty + 6, note: '', done_by_name: s.team === 'kitchen' ? 'Sami' : 'Maya', done_at: at(6), day: addDays(now, -6), imported: false }, { id: ++n, item_id: s.id, kind: 'out', change: -6, balance: s.qty, note: '', done_by_name: s.team === 'kitchen' ? 'Sami' : 'Maya', done_at: at(1), day: addDays(now, -1), imported: false })
  }

  const linen: LinenItem[] = [['Bed sheets', 'شراشف'], ['Duvet covers', 'أغطية لحاف'], ['Pillow cases', 'أوجه مخدّات'], ['Bath towels', 'مناشف حمّام'], ['Hand towels', 'مناشف يد'], ['Blankets', 'حرامات'], ['Bathrobes', 'أرواب حمّام']]
    .map(([name, name_ar], i) => ({ id: i + 1, business: 'gres', name, name_ar, active: true, washed: true }))
  linen.push(...linen.map(i => ({ ...i, id: i.id + 7, business: 'orea' as const })))
  const bizName = (b: Business) => b === 'orea' ? 'Orea' : 'Maison Gres'
  const batches: Laundry[] = []
  const B = (days: number, unit_id: number | null, lines: [number, number, number][], x: Partial<Laundry> = {}) => batches.push({
    id: id(), business: unit_id !== null && unit_id >= 7 ? 'orea' : 'gres', unit_id, note: '', status: 'out', sent_by: 'u-reception', sent_by_name: 'Maya', sent_at: at(days), closed_by_name: null, closed_at: null, close_note: '', lines: lines.map(([item_id, sent, returned]) => ({ item_id, sent, returned })), ...x })
  B(0, 2, [[1, 4, 0], [3, 4, 0], [4, 6, 0]])
  B(4, null, [[1, 10, 10], [4, 12, 8]], { note: 'Units 4, 5 and 6' })
  B(7, 7, [[8, 6, 6], [11, 8, 6]], { status: 'missing', closed_by_name: 'Maya', closed_at: at(5), close_note: 'Laundry shop is looking for them' })
  B(9, 1, [[1, 2, 2], [3, 2, 2], [4, 4, 4]], { status: 'back', closed_by_name: 'Maya', closed_at: at(8) })
  tell(['manager'], [], 'stock|2', 'Soap: running low', '14 pcs left (minimum 20). Recorded by Maya.')

  const save = <T extends { id: number }>(list: T[], table: string, row: Omit<T, 'id'> & { id?: number }) => {
    need('admin', 'manager')
    const i = list.findIndex(x => x.id === row.id), next = { ...list[i], ...row, id: row.id ?? list.length + 1 } as T
    log(i >= 0 ? 'update' : 'insert', table, String(next.id), list[i] ?? null, next)
    if (i >= 0) list[i] = next; else list.push(next)
  }
  const same = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()
  const batch = (bid: string) => batches.find(b => b.id === bid)!

  // Laundry stock: counted a bit more than 3 months ago, so the next count is due
  const counts: LinenCount[] = (['gres', 'orea'] as const).map((business, o) => ({ id: id(), business, note: '', counted_by_name: 'Maya', counted_at: at(o ? 30 : 96), imported: false, cancelled_at: null, cancelled_by_name: null,
    lines: linen.filter(i => i.business === business).map((i, k) => ({ item_id: i.id, rooms: [36, 18, 36, 36, 36, 18, 12][k] ?? 0, here: [30, 14, 28, 34, 30, 10, 6][k] ?? 0, out: [6, 0, 8, 10, 6, 0, 0][k] ?? 0, expected: null })) }))
  const linenMoves: LinenMove[] = [{ id: ++n, item_id: 4, kind: 'in', qty: 12, note: 'New white towels', done_by_name: 'Front desk manager', done_at: at(40) }, { id: ++n, item_id: 1, kind: 'out', qty: 2, note: 'Torn', done_by_name: 'Maya', done_at: at(20) }]
  const lastCount = (b?: Business) => counts.filter(c => !c.cancelled_at && (!b || c.business === b)).sort((a, b) => b.counted_at.localeCompare(a.counted_at))
  const owned = (item: number) => {
    const c = lastCount().find(x => x.lines.some(l => l.item_id === item)); if (!c) return null
    const l = c.lines.find(x => x.item_id === item)!
    return linenMoves.filter(m => m.item_id === item && m.done_at > c.counted_at).reduce((t, m) => t + (m.kind === 'in' ? m.qty : -m.qty), l.rooms + l.here + l.out)
  }
  const atLaundry = (item: number) => batches.filter(b => b.status === 'out').flatMap(b => b.lines).filter(l => l.item_id === item).reduce((t, l) => t + l.sent - l.returned, 0)

  // Factures: one expense + its stock, as in migration 0016
  const aliases: StockAlias[] = [], factures: Facture[] = [], brought = new Map<string, { item: number; added: number; last: number }[]>()
  const fkey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').replace(/^(no|nb|n)?0*/, '')
  const r2 = (x: number) => Math.round(x * 100) / 100

  const api: OfficeApi = {
    async listEntries(from, to) {
      if (!sees('kitchen')) return []
      return delay(entries.filter(e => e.day >= from && e.day <= to && (e.team === 'kitchen' || me().role !== 'staff')).sort((a, b) => b.day.localeCompare(a.day) || b.created_at.localeCompare(a.created_at)))
    },
    async bookingIncome(from, to) {
      need('admin', 'manager', 'auditor')
      return delay(db.payments.filter(p => p.paid_at >= from && p.paid_at <= to).map(p => {
        const r = db.reservations.find(r => r.id === p.reservation_id)!, u = db.units.find(u => u.id === r.unit_id)!
        return { id: p.id, reservation_id: r.id, paid_at: p.paid_at, amount: p.amount, note: p.note, business: u.business, unit: u.name, guest: db.clients.find(c => c.id === r.client_id)?.full_name ?? '', check_in: r.check_in, check_out: r.check_out, cancelled: r.status === 'cancelled', total: r.total_amount, over: overpaid(r.total_amount, db.payments.filter(x => x.reservation_id === r.id)) }
      }))
    },
    async addEntry(e) {
      acts('kitchen')
      if (!boss() && e.kind !== 'expense') throw new Error('Only the manager can add income.')
      if (!boss() && !e.photo && settings().receipt_required) throw new Error('Take a photo of the bill first.')
      if (!cats.some(c => c.id === e.category_id && c.kind === e.kind && c.active && (boss() || c.kitchen))) throw new Error('Choose a category.')
      if (!(e.amount > 0)) throw new Error('Check the amount.')
      if (e.day > resortToday()) throw new Error("The date can't be in the future.")
      if (!boss() && e.day < addDays(resortToday(), -31)) throw new Error('This date is too old. Ask the manager to add it.')
      const row: AccountEntry = { id: id(), business: e.business, kind: e.kind, category_id: e.category_id, amount: Math.round(e.amount * 100) / 100, day: e.day, note: e.note.trim(), photo_path: url(e.photo), team: boss() ? '' : 'kitchen', created_by: me().id, created_by_name: who(e.name), created_at: new Date().toISOString(), cancelled_at: null, cancelled_by_name: null, cancel_reason: '' }
      entries.push(row); log('insert', 'account_entries', row.id, null, row)
    },
    async cancelEntry(eid, reason, name) {
      const e = entries.find(x => x.id === eid)!
      if (!boss() && !(inTeam('kitchen') && e.created_by === me().id)) throw new Error(NO)
      if (e.cancelled_at) throw new Error('This entry is already cancelled.')
      if (!boss() && resortDay(new Date(e.created_at)) !== resortToday()) throw new Error('Only the manager can cancel an entry from another day.')
      const before = { ...e }
      Object.assign(e, { cancelled_at: new Date().toISOString(), cancelled_by_name: who(name), cancel_reason: reason.trim() })
      const f = factures.find(x => x.entry_id === eid)
      if (f) { f.cancelled = true
        for (const b of brought.get(f.id) ?? []) {
          const i = stock.find(x => x.id === b.item)!, back = Math.min(b.added, i.qty)
          if (back <= 0 || moves.some(m => m.item_id === i.id && m.kind === 'count' && m.id > b.last)) continue
          i.qty = r2(i.qty - back); moves.push({ id: ++n, item_id: i.id, kind: 'in', change: -back, balance: i.qty, note: 'Facture cancelled', done_by_name: who(name), done_at: new Date().toISOString(), day: resortToday(), imported: false })
        }
      }
      log('update', 'account_entries', eid, before, e)
    },
    async receiptUrl(path) { return path },
    async listCategories() { return delay(sees('kitchen') ? cats.filter(c => c.kitchen || me().role !== 'staff') : []) },
    async saveCategory(c) { save(cats, 'account_categories', c) },

    async listStock() { return delay([...stock].filter(i => sees(i.team)).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))) },
    async saveStockItem(i) { if (stock.some(x => x.id !== i.id && x.team === i.team && same(x.name, i.name))) throw new Error('This item is already on the list.'); save(stock, 'stock_items', { qty: 0, counted_on: null, ...stock.find(x => x.id === i.id), ...i }) },
    async importStock(team, day, rows, keep) {
      need('admin', 'manager')
      if (!day || day > resortToday()) throw new Error("The date can't be in the future.")
      return delay(rows.map((r, k): ImportResult => {
        const i = stock.find(x => x.team === team && same(x.name, r.name)), had = i?.qty ?? null
        const action = !i ? 'add' : r.measure && !same(r.measure, i.measure) ? 'measure' : r.qty === null ? 'same'
          : moves.some(m => m.item_id === i.id && (m.day > day || (m.day === day && !m.imported))) ? 'newer' : r.qty === i.qty && i.counted_on === day ? 'same' : 'update'
        if (keep && (action === 'add' || action === 'update')) {
          const item = i ?? { id: stock.length + 1, team, name: r.name.trim(), name_ar: r.name_ar, category: r.category, measure: r.measure || 'pcs', minimum: r.minimum ?? 0, qty: 0, active: true, counted_on: null }
          if (!i) { stock.push(item); log('insert', 'stock_items', String(item.id), null, item) }
          if (r.qty !== null) {
            moves.push({ id: ++n, item_id: item.id, kind: 'count', change: Math.round((r.qty - item.qty) * 100) / 100, balance: r.qty, note: 'Inventory', done_by_name: who(), done_at: new Date().toISOString(), day, imported: true })
            item.qty = r.qty; item.counted_on = day
          }
        }
        return { n: k, action, had }
      }))
    },
    async listMoves(itemId) { return delay(sees(stock.find(i => i.id === itemId)!.team) ? moves.filter(m => m.item_id === itemId).sort((a, b) => b.id - a.id) : []) },
    async moveStock(itemId, kind, qty, note, name) {
      const i = stock.find(x => x.id === itemId)!; acts(i.team)
      if (!(qty >= 0) || (qty === 0 && kind !== 'count')) throw new Error('Check the quantity.')
      if (kind === 'out' && qty > i.qty) throw new Error(`The app shows only ${i.qty} ${i.measure}. If that is wrong, use Count.`)
      const old = i.qty
      i.qty = Math.round((kind === 'in' ? old + qty : kind === 'out' ? old - qty : qty) * 100) / 100
      moves.push({ id: ++n, item_id: itemId, kind, change: Math.round((i.qty - old) * 100) / 100, balance: i.qty, note: note.trim(), done_by_name: who(name), done_at: new Date().toISOString(), day: resortToday(), imported: false })
      if (kind === 'count') i.counted_on = resortToday()
      if (i.minimum > 0 && i.qty <= i.minimum && old > i.minimum) tell(['manager', 'admin'], [], `stock|${i.id}`, `${i.name}: running low`, `${i.qty} ${i.measure} left (minimum ${i.minimum}). Recorded by ${who(name)}.`)
      else if (i.qty > i.minimum) settle(`stock|${i.id}`)
    },

    async listStockLog(team) { return delay(sees(team) ? moves.filter(m => !m.imported && stock.find(i => i.id === m.item_id)!.team === team).sort((a, b) => b.done_at.localeCompare(a.done_at)).slice(0, 200) : []) },
    async listBarcodes() { return delay(barcodes.filter(b => sees(stock.find(i => i.id === b.item_id)!.team)).map(b => ({ ...b }))) },
    async linkBarcode(code, itemId, pack, name) {
      const i = stock.find(x => x.id === itemId)!; acts(i.team)
      if (!/^\d{8,14}$/.test(code)) throw new Error('This is not a product barcode.')
      if (!(pack > 0 && pack <= 10000)) throw new Error('Check the quantity.')
      const old = barcodes.findIndex(b => b.code === code && stock.find(x => x.id === b.item_id)!.team === i.team), other = stock.find(x => x.id === barcodes[old]?.item_id)
      if (other?.active) throw new Error(`This barcode already belongs to ${other.name}.`)
      if (old >= 0) barcodes.splice(old, 1)
      barcodes.push({ id: ++n + 100, code, item_id: itemId, pack, added_by_name: who(name), added_at: new Date().toISOString() })
    },
    async unlinkBarcode(bid) { need('admin', 'manager'); barcodes.splice(barcodes.findIndex(b => b.id === bid), 1) },

    async listAliases() { return delay(aliases.filter(a => sees(a.team))) },
    async importFacture(f) {
      acts('kitchen')
      const no = fkey(f.number), twin = factures.find(x => !x.cancelled && ((no && fkey(x.number) === no && (same(x.supplier, f.supplier) || x.total === f.total)) || ((!no || !fkey(x.number)) && same(x.supplier, f.supplier) && x.total === f.total && x.day === f.day)))
      if (twin) throw new Error(`This facture is already in the app: ${twin.supplier} ${twin.number} of ${twin.day.split('-').reverse().join('/')}, added by ${twin.created_by_name}.`)
      const sum = f.lines.reduce((t, l) => t + l.amount, 0), gap = r2(f.total - sum), off = Math.abs(gap) > Math.max(0.05, f.total * 0.0005)
      if (off && !f.gap_ok) throw new Error(`The lines add up to ${sum.toFixed(2)}, but the facture says ${f.total.toFixed(2)}.`)
      f.lines.forEach((l, k) => {
        if ((l.item || l.new_item) && !(l.qty! > 0)) throw new Error(`Line ${k + 1}: check the quantity.`)
        acts(l.new_item?.team ?? stock.find(i => i.id === l.item)?.team ?? 'kitchen')
        if (l.new_item && stock.some(i => i.team === l.new_item!.team && same(i.name, l.new_item!.name))) throw new Error(`${l.new_item.name} is already on the stock list. Choose it from the list.`)
      })
      await api.addEntry({ business: f.business, kind: 'expense', category_id: f.category_id, amount: r2(f.total / f.rate), day: f.day, note: f.supplier + (f.number && `, facture ${f.number}`), photo: f.photo, name: f.name })
      const e = entries[entries.length - 1], fid = id(), out: { item_id: number; is_new: boolean }[] = [], got: { item: number; added: number; last: number }[] = []
      for (const l of f.lines) {
        let item = l.item, is_new = false
        if (l.new_item) {
          item = stock.find(i => i.team === l.new_item!.team && same(i.name, l.new_item!.name))?.id
          if (!item) { item = stock.length + 1; is_new = true; stock.push({ id: item, name_ar: '', minimum: 0, qty: 0, active: true, counted_on: null, ...l.new_item, measure: l.new_item.measure || 'pcs' }) }
        }
        if (!item) continue
        await api.moveStock(item, 'in', l.qty!, f.supplier + (f.number && `, facture ${f.number}`), f.name)
        got.push({ item, added: l.qty!, last: n }); out.push({ item_id: item, is_new }); l.item = item
        const k = l.text.trim().replace(/\s+/g, ' ').toLowerCase(), team = stock.find(i => i.id === item)!.team, a = aliases.find(x => x.team === team && x.key === k)
        if (a) a.item_id = item; else if (k) aliases.push({ team, key: k, item_id: item })
      }
      brought.set(fid, got)
      factures.push({ id: fid, entry_id: e.id, supplier: f.supplier, number: f.number, currency: f.currency, total: f.total, rate: f.rate, gap: off ? gap : 0, day: f.day, business: f.business, amount: e.amount, created_by_name: e.created_by_name, cancelled: false, lines: f.lines.map(l => ({ text: l.text, item_id: l.item ?? null, qty: l.item ? l.qty! : null, amount: r2(l.amount / f.rate) })) })
      return delay(out)
    },
    async listFactures(w) { return delay(factures.filter(f => 'entry' in w ? f.entry_id === w.entry : f.day >= w.from && f.day <= w.to).reverse()) },
    async stockReport(from, to) {
      need('admin', 'manager', 'auditor')
      return delay(stock.map(i => {
        const l = moves.filter(m => m.item_id === i.id && m.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id), first = l[0]?.kind === 'count' ? l[0] : null
        const add = (f: (m: StockMove) => boolean) => r2(l.filter(f).reduce((t, m) => t + m.change, 0)), now = (m: StockMove) => m.day >= from && m !== first
        return { item_id: i.id, opening: add(m => m.day < from || m === first), bought: add(m => now(m) && m.kind === 'in'), taken: -add(m => now(m) && m.kind === 'out') || 0, difference: add(m => now(m) && m.kind === 'count'), closing: add(() => true),
          spent: r2(factures.filter(f => !f.cancelled && f.day >= from && f.day <= to).flatMap(f => f.lines).filter(x => x.item_id === i.id).reduce((t, x) => t + x.amount, 0)), counted_on: l.filter(m => m.kind === 'count' && m.day >= from).pop()?.day ?? null }
      }))
    },
    async listTaken(from, to) { return delay(moves.filter(m => m.kind === 'out' && m.day >= from && m.day <= to)) },

    async listLaundry() { return delay(sees('reception') ? [...batches].sort((a, b) => b.sent_at.localeCompare(a.sent_at)) : []) },
    async listLinen() { return delay(sees('reception') ? linen : []) },
    async saveLinen(i) { save(linen, 'linen_items', i) },
    async sendLaundry(l) {
      acts('reception'); const lines = l.lines.filter(x => x.qty > 0); if (!lines.length) throw new Error('Write how many pieces.')
      const business = linen.find(i => i.id === lines[0].item)!.business
      batches.push({ id: id(), business, unit_id: l.unit_id, note: l.note.trim(), status: 'out', sent_by: me().id, sent_by_name: who(l.name), sent_at: new Date().toISOString(), closed_by_name: null, closed_at: null, close_note: '', lines: lines.map(x => ({ item_id: x.item, sent: x.qty, returned: 0 })) })
    },
    async receiveLaundry(bid, r) {
      acts('reception'); const b = batch(bid)
      const got = r.lines.reduce((s, l) => s + l.qty, 0)
      if (b.status !== 'out' && b.status !== 'missing') throw new Error('This laundry is already closed. Refresh the page.')
      if (r.lines.some(l => { const x = b.lines.find(y => y.item_id === l.item); return l.qty < 0 || l.qty > (x ? x.sent - x.returned : 0) })) throw new Error('More pieces came back than were sent. Check the numbers.')
      if (!got && !(r.close && b.status === 'out')) throw new Error('Write how many pieces.')
      for (const l of r.lines) b.lines.find(y => y.item_id === l.item)!.returned += l.qty
      const left = b.lines.filter(x => x.sent > x.returned), first = b.status === 'out'
      b.status = !left.length ? 'back' : r.close || !first ? 'missing' : 'out'
      if (b.status !== 'out') { b.closed_at = new Date().toISOString(); b.closed_by_name = who(r.name) }
      b.close_note = r.note.trim() || b.close_note
      if (!left.length) settle(`laundry|${bid}`)
      else if (r.close && first) { const u = db.units.find(x => x.id === b.unit_id)?.name; tell(['manager', 'admin'], [], `laundry|${bid}`, u ? `${u}: laundry missing` : b.business ? `${bizName(b.business)}: laundry missing` : 'Laundry missing', `${left.map(x => `${x.sent - x.returned} ${linen.find(i => i.id === x.item_id)!.name}`).join(', ')}. Recorded by ${who(r.name)}.`) }
    },
    async cancelLaundry(bid, name) {
      const b = batch(bid)
      if (!boss() && !(inTeam('reception') && b.sent_by === me().id && resortDay(new Date(b.sent_at)) === resortToday())) throw new Error('Only the manager can cancel this.')
      if (b.status !== 'out' || b.lines.some(l => l.returned > 0)) throw new Error("Some pieces already came back, so this can't be cancelled.")
      Object.assign(b, { status: 'cancelled', closed_at: new Date().toISOString(), closed_by_name: who(name) })
    },

    async linenStock() { return delay(sees('reception') ? linen.map(i => ({ item_id: i.id, owned: owned(i.id), at_laundry: atLaundry(i.id) })) : []) },
    async listLinenCounts() { return delay(sees('reception') ? [...counts].sort((a, b) => b.counted_at.localeCompare(a.counted_at)) : []) },
    async listLinenMoves() { return delay(sees('reception') ? [...linenMoves].sort((a, b) => b.id - a.id) : []) },
    async saveLinenCount({ lines, note, name }) {
      acts('reception')
      const business = linen.find(i => i.id === lines[0]?.item)!.business, on = linen.filter(i => i.active && i.business === business), line = (i: number) => lines.find(l => l.item === i)
      if (on.some(i => !line(i.id))) throw new Error('Count every item. Write 0 if there is none.')
      if (lines.some(l => ![l.rooms, l.here].every(q => Number.isInteger(q) && q >= 0 && q <= 9999))) throw new Error('Check the quantity.')
      if (on.some(i => line(i.id)!.out !== atLaundry(i.id))) throw new Error('Laundry went out or came back while you were counting. Check your numbers, then send again.')
      const c: LinenCount = { id: id(), business, note: note.trim(), counted_by_name: who(name), counted_at: new Date().toISOString(), imported: false, cancelled_at: null, cancelled_by_name: null,
        lines: on.map(i => ({ item_id: i.id, rooms: line(i.id)!.rooms, here: line(i.id)!.here, out: atLaundry(i.id), expected: owned(i.id) })) }
      counts.push(c)
      const gap = (sign: number) => c.lines.filter(l => l.expected !== null).map(l => ({ l, d: sign * (l.rooms + l.here + l.out - l.expected!) })).filter(x => x.d > 0)
      const text = (g: ReturnType<typeof gap>) => g.map(x => `${x.d} ${linen.find(i => i.id === x.l.item_id)!.name}`).join(', ')
      const short = gap(-1), more = gap(1), lost = short.reduce((t, x) => t + x.d, 0)
      tell(['manager', 'admin'], [], `laundry|linen|${c.id}`, `${bizName(business)}: ` + (lost ? `laundry stock counted, ${lost} missing` : c.lines.every(l => l.expected === null) ? 'first count of the laundry stock done' : 'laundry stock counted, nothing missing'),
        [short.length && `Missing: ${text(short)}`, more.length && `More than expected: ${text(more)}`, `Counted by ${c.counted_by_name}.`].filter(Boolean).join('. '))
    },
    async countLinenItem(l, name) {
      acts('reception'); const i = linen.find(x => x.id === l.item)!, c = lastCount(i.business)[0]
      if (!c) throw new Error('Count everything first.')
      if (owned(l.item) !== null) throw new Error('This item already has a number. Refresh the page.')
      if (l.out !== atLaundry(l.item)) throw new Error('Laundry went out or came back while you were counting. Check your numbers, then send again.')
      c.lines.push({ item_id: l.item, rooms: l.rooms, here: l.here, out: l.out, expected: null, added_by_name: who(name), added_at: new Date().toISOString() })
      tell(['manager', 'admin'], [], `laundry|linen|${c.id}`, `${bizName(i.business)}, counted for the first time: ${i.name}`, `${l.rooms + l.here + l.out} pieces. Counted by ${who(name)}.`)
    },
    async cancelLinenCount(cid, name) {
      if (!boss()) throw new Error('Only the manager can cancel this.')
      const c = lastCount(counts.find(x => x.id === cid)?.business)[0]; if (c?.id !== cid) throw new Error('Only the latest count can be cancelled.')
      Object.assign(c, { cancelled_at: new Date().toISOString(), cancelled_by_name: who(name) }); settle(`laundry|linen|${cid}`)
    },
    async importLinen(rows, day, off) {
      if (!boss()) throw new Error(NO)
      const used = new Set<number>(), all = [...new Set(rows.map(r => r.business))]
      for (const b of all) if (lastCount(b).length) throw new Error(`The laundry stock of ${bizName(b)} was already counted. Import is only for the first count: cancel the old one first.`)
      for (const business of all) {
        const c: LinenCount = { id: id(), business, note: '', counted_by_name: who(), counted_at: day === resortToday() ? new Date().toISOString() : `${day}T10:00:00.000Z`, cancelled_at: null, cancelled_by_name: null, imported: true, lines: [] }
        for (const r of rows.filter(r => r.business === business)) {
          let i = linen.find(x => x.business === business && x.name.toLowerCase() === r.name.toLowerCase())
          if (i) Object.assign(i, { active: true, washed: r.washed, name: r.name, name_ar: r.name_ar || i.name_ar })
          else { i = { id: Math.max(0, ...linen.map(x => x.id)) + 1, business, name: r.name, name_ar: r.name_ar, active: true, washed: r.washed }; linen.push(i) }
          used.add(i.id)
          if (r.qty !== null) c.lines.push({ item_id: i.id, rooms: 0, here: r.qty, out: 0, expected: null })
        }
        if (!c.lines.length) continue
        counts.push(c)
        tell(['manager', 'admin'], [], `laundry|linen|${c.id}`, `${bizName(business)}: first count of the laundry stock done`, `Imported from Excel by ${who()}.`)
      }
      if (off) for (const i of linen) if (all.includes(i.business) && !used.has(i.id)) i.active = false
    },
    async moveLinen(item, kind, qty, note, name) {
      acts('reception'); const has = owned(item)
      if (!Number.isInteger(qty) || qty < 1 || qty > 9999) throw new Error('Check the quantity.')
      if (has === null) throw new Error('Count this item first.')
      if (kind === 'out' && qty > has) throw new Error(`The app shows only ${has}. If that is wrong, do a new count.`)
      linenMoves.push({ id: ++n, item_id: item, kind, qty, note: note.trim(), done_by_name: who(name), done_at: new Date().toISOString() })
      if (kind === 'out') tell(['manager', 'admin'], [], 'laundry|linen|out', `${bizName(linen.find(i => i.id === item)!.business)}, thrown away: ${qty} ${linen.find(i => i.id === item)!.name}`, `${note.trim() ? note.trim() + '. ' : ''}Recorded by ${who(name)}.`)
    },
  }
  return api
}
