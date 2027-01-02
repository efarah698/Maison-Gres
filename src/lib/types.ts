export type Role = 'admin' | 'manager' | 'auditor' | 'viewer' | 'staff'
export type Team = 'housekeeping' | 'maintenance' | 'reception' | 'kitchen'
export type ResStatus = 'tentative' | 'confirmed' | 'cancelled'
export type PayStatus = 'paid' | 'partial' | 'unpaid'

/** Two businesses share the app. It is stored on the unit, never guessed from its name. */
export type Business = 'gres' | 'orea'
export const BUSINESSES: Business[] = ['gres', 'orea']
export const BUSINESS_LABEL: Record<Business, string> = { gres: 'Maison Gres', orea: 'Orea' }

export interface Unit { id: number; name: string; description: string; capacity: number; nightly_rate: number; active: boolean; business: Business }
export interface Client { id: string; full_name: string; phone: string; email: string; id_number: string; notes: string; created_at: string }
export interface Payment { id: string; reservation_id: string; amount: number; method: string; paid_at: string; note: string }
export interface Reservation {
  id: string; unit_id: number; client_id: string; check_in: string; check_out: string
  guests: number; extra_beds: number; rate_override?: number | null; total_amount: number; status: ResStatus; created_at?: string
  /** Private: Admin, Manager and Auditor only. */
  notes: string
  breakfast: boolean
  /** Shown to every role, Viewers included. */
  staff_note: string
  checked_in_at?: string | null; checked_out_at?: string | null
}
export interface ReservationFull extends Reservation {
  client: Client | null; payments: Payment[]; paid: number; balance: number; pay_status: PayStatus
}
/** What a Viewer is allowed to see: dates, guest count, breakfast and staff note. No client, no money. */
export interface Availability { id: string; unit_id: number; check_in: string; check_out: string; status: ResStatus; guests: number; breakfast: boolean; staff_note: string }
export interface Profile { id: string; email: string; full_name: string; role: Role; active: boolean; created_at: string; teams?: Team[]; shared_login?: boolean }
export interface AuditEntry {
  id: number; actor_email: string | null; action: string; table_name: string; record_id: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string
}
export interface Settings { resort_name: string; currency: string; country_code: string; welcome_template: string; goodbye_template: string; extra_bed_rate: number; receipt_required: boolean }
export interface GuestMessage { reservation_id: string; kind: 'welcome' | 'goodbye' | 'other'; channel: 'whatsapp_link' | 'whatsapp_api'; to_phone: string; body: string; status: string }
export interface Me { id: string; email: string; full_name: string; role: Role; teams: Team[]; shared_login: boolean }

export const ROLE_LABEL: Record<Role, string> = { admin: 'IT Admin', manager: 'Manager', auditor: 'Auditor', viewer: 'Viewer', staff: 'Staff' }

export type Perm = 'edit' | 'clients' | 'finance' | 'reports' | 'audit' | 'admin' | 'monitor' | 'tasks'
const PERMS: Record<Role, Perm[]> = {
  admin: ['edit', 'clients', 'finance', 'reports', 'audit', 'admin', 'monitor'],
  manager: ['edit', 'clients', 'finance', 'reports', 'monitor'],
  auditor: ['clients', 'finance', 'reports', 'audit', 'monitor'],
  viewer: [],
  staff: ['tasks'],
}
/** UI convenience only. The database (RLS) is what actually enforces these. */
export const can = (role: Role | undefined, p: Perm) => !!role && PERMS[role].includes(p)

export const TEAMS: Team[] = ['housekeeping', 'maintenance', 'reception', 'kitchen']
export const TEAM_LABEL: Record<Team, string> = { housekeeping: 'Cleaning', maintenance: 'Maintenance', reception: 'Reception', kitchen: 'Kitchen' }
export type Frequency = 'daily' | 'weekly' | 'monthly' | 'checkout' | 'arrival' | 'stay' | 'breakfast'
export interface TaskTemplate {
  id: number; team: Team
  /** Somewhere that is not a unit, such as the public restroom. Empty = a general task. */
  place: string; place_ar: string
  title: string; title_ar: string; frequency: Frequency
  /** Weekly only, 0 = Sunday. */
  weekday: number
  /** null = all year. */
  months: number[] | null
  photo_required: boolean; asks_level: boolean
  /** With asks_level: alert the manager and IT Admin at or below this %. 0 = no alert. */
  low_level: number
  sort: number; active: boolean
}
/** late = still possible to do. missed = closed without being done. redo = sent back after the second check. */
export type TaskState = 'todo' | 'late' | 'missed' | 'redo' | 'done' | 'done_late'
export interface Task {
  template_id: number; team: Team; place: string; place_ar: string; title: string; title_ar: string; frequency: Frequency
  unit_id: number | null; unit_name: string | null; due: string
  photo_required: boolean; asks_level: boolean; sort: number
  state: TaskState; note: string; level: number | null; photo_path: string | null; done_by_name: string | null; done_at: string | null
  done_by_me: boolean; approved_by_name: string | null; approved_at: string | null
  /** Breakfast only: served, yes or no. */
  answer: boolean | null
}
export interface TaskReport { note: string; level: number | null; photo: Blob | null; name: string; answer?: boolean }
/** What cleaning needs to know about a unit in use today. */
export interface UnitNote { unit_id: number; unit_name: string; extra_beds: number; note: string }
/** open -> solved (maintenance) -> confirmed (reception or manager) */
export interface Problem {
  id: string; unit_id: number | null; unit_name: string | null; place: string; task: string | null; description: string; photo_path: string | null
  reported_by_name: string; created_at: string; status: 'open' | 'solved' | 'confirmed'
  solved_by_name: string | null; solved_at: string | null; solved_note: string; solved_photo_path: string | null
  confirmed_by_name: string | null; confirmed_at: string | null; reopened: number; reopen_note: string
  /** Reported by me / solved by me. */
  mine: boolean; solved_by_me: boolean
}
export interface NewProblem { description: string; unit_id: number | null; place: string; template_id: number | null; photo: Blob | null; name: string }
/** ref says what it is about, e.g. 'money|<booking id>'. */
export interface Alert { id: number; ref: string; title: string; body: string; created_at: string; read_at: string | null }
/** What reception sees of a booking: never the total or the nightly price. waiting = collected, not recorded by the manager yet. */
export interface ReceptionGuest { guest_name: string; remaining: number; waiting: number; currency: string; extra_beds: number }
/** Money reception took, until the manager records it as a payment. */
export interface Collection { id: string; reservation_id: string; unit_name: string; guest_name: string; amount: number; note: string; collected_by_name: string; created_at: string }

// ---------- Office: accounting, stock, laundry ----------
export type OfficeTab = 'accounting' | 'stock' | 'laundry'
/** Admin, Manager and Auditor get all three. Kitchen: expenses and its own stock. Reception: laundry and its own stock. The database enforces the same. */
export const officeTabs = (me: Pick<Me, 'role' | 'teams'> | null): OfficeTab[] =>
  !me ? [] : can(me.role, 'monitor') ? ['accounting', 'stock', 'laundry'] : me.role !== 'staff' ? []
    : [...(me.teams.includes('kitchen') ? ['accounting' as const] : []), ...(me.teams.includes('reception') ? ['laundry' as const] : []), ...(stockTeams(me).length ? ['stock' as const] : [])]
export type StockTeam = 'reception' | 'kitchen'
export const stockTeams = (me: Pick<Me, 'role' | 'teams'> | null) => (['reception', 'kitchen'] as StockTeam[]).filter(t => me?.role !== 'staff' || me.teams.includes(t))
export type EntryKind = 'income' | 'expense'
/** kitchen = the kitchen team may use it. */
export interface AccountCategory { id: number; kind: EntryKind; name: string; name_ar: string; kitchen: boolean; active: boolean }
/** Cancelled entries stay visible and don't count. team 'kitchen' = added by the kitchen, '' = by a manager or admin. */
export interface AccountEntry {
  id: string; business: Business; kind: EntryKind; category_id: number; amount: number; day: string; note: string; photo_path: string | null; team: '' | 'kitchen'
  created_by: string | null; created_by_name: string; created_at: string; cancelled_at: string | null; cancelled_by_name: string | null; cancel_reason: string
}
export interface NewEntry { business: Business; kind: EntryKind; category_id: number; amount: number; day: string; note: string; photo: Blob | null; name: string }
/** minimum: alert when the quantity falls to this. 0 = no alert. */
export interface StockItem { id: number; team: StockTeam; name: string; name_ar: string; category: string; measure: string; minimum: number; qty: number; active: boolean
  /** Day of the last inventory or count. */
  counted_on: string | null }
/** One item to import. qty null = add it without counting. */
export interface StockRow { name: string; name_ar: string; category: string; measure: string; minimum: number | null; qty: number | null }
/** add, update: done. same: nothing to change. newer: counted or used in the app since. measure: counted in something else in the app. */
export interface ImportResult { n: number; action: 'add' | 'update' | 'same' | 'newer' | 'measure'; had: number | null }
export type MoveKind = 'in' | 'out' | 'count'
export interface StockMove { id: number; item_id: number; kind: MoveKind; change: number; balance: number; note: string; done_by_name: string; done_at: string; day: string; imported: boolean }
/** pack = how much one scan is, in the item's own measure: 1 for a bottle, 12 for a case of 12. */
export interface StockBarcode { id: number; code: string; item_id: number; pack: number; added_by_name: string; added_at: string }
export interface StockAlias { team: StockTeam; key: string; item_id: number }
/** item = a stock item we have. new_item = add it. Neither = not stock: delivery, tax, a discount (negative). Amount in the currency of the facture. */
export interface NewFactureLine { text: string; amount: number; qty?: number; item?: number; new_item?: { team: StockTeam; name: string; measure: string; category: string } }
export interface NewFacture { business: Business; category_id: number; supplier: string; number: string; day: string; total: number; currency: string; /** How much of that currency is 1 of ours. */ rate: number; lines: NewFactureLine[]; photo: Blob | null; /** Save although the lines don't add up to the total. */ gap_ok: boolean; name: string }
export interface Facture {
  id: string; entry_id: string; supplier: string; number: string; currency: string; total: number; rate: number; gap: number
  day: string; business: Business; amount: number; created_by_name: string; cancelled: boolean
  lines: { text: string; item_id: number | null; qty: number | null; amount: number }[]
}
/** opening + bought - taken = what should be there. difference = what the counts corrected. counted_on null = not counted in this period. spent = from factures. */
export interface StockReportRow { item_id: number; opening: number; bought: number; spent: number; taken: number; difference: number; closing: number; counted_on: string | null }
/** A payment recorded on a booking, which Office counts as income. over = the booking has been paid this much more than its total. */
export interface BookingPayment { id: string; reservation_id: string; paid_at: string; amount: number; note: string; business: Business; unit: string; guest: string; check_in: string; check_out: string; cancelled: boolean; total: number; over: number }
export interface LinenItem { id: number; business: Business; name: string; name_ar: string; active: boolean; /** false = counted, but never sent to the laundry. */ washed: boolean }
export interface LaundryLine { item_id: number; sent: number; returned: number }
/** owned = last count + bought - thrown away. null = never counted. */
export interface LinenStock { item_id: number; owned: number | null; at_laundry: number }
/** expected = what should have been there. null = the first count of this item. */
export interface LinenCountLine { item_id: number; rooms: number; here: number; out: number; expected: number | null; /** Counted later than the rest. */ added_by_name?: string | null; added_at?: string | null }
export interface LinenCount { id: string; business: Business; note: string; counted_by_name: string; counted_at: string; cancelled_at: string | null; cancelled_by_name: string | null; /** From Excel: only the totals are known. */ imported: boolean; lines: LinenCountLine[] }
export interface LinenRow { business: Business; name: string; name_ar: string; qty: number | null; washed: boolean }
export interface LinenMove { id: number; item_id: number; kind: 'in' | 'out'; qty: number; note: string; done_by_name: string; done_at: string }
/** missing = closed, but some pieces never came back. */
export interface Laundry {
  /** null = an old trip that may hold linen of both. */
  business: Business | null
  id: string; unit_id: number | null; note: string; status: 'out' | 'back' | 'missing' | 'cancelled'; sent_by: string | null; sent_by_name: string; sent_at: string
  closed_by_name: string | null; closed_at: string | null; close_note: string; lines: LaundryLine[]
}
