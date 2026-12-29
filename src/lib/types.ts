export type Role = 'admin' | 'manager' | 'auditor' | 'viewer'
export type ResStatus = 'tentative' | 'confirmed' | 'cancelled'
export type PayStatus = 'paid' | 'partial' | 'unpaid'

export interface Unit { id: number; name: string; description: string; capacity: number; nightly_rate: number; active: boolean }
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
export interface Profile { id: string; email: string; full_name: string; role: Role; active: boolean; created_at: string }
export interface AuditEntry {
  id: number; actor_email: string | null; action: string; table_name: string; record_id: string
  before: Record<string, unknown> | null; after: Record<string, unknown> | null; created_at: string
}
export interface Settings { resort_name: string; currency: string; country_code: string; welcome_template: string; goodbye_template: string; extra_bed_rate: number }
export interface GuestMessage { reservation_id: string; kind: 'welcome' | 'goodbye' | 'other'; channel: 'whatsapp_link' | 'whatsapp_api'; to_phone: string; body: string; status: string }
export interface Me { id: string; email: string; full_name: string; role: Role }

export const ROLE_LABEL: Record<Role, string> = { admin: 'IT Admin', manager: 'Manager', auditor: 'Auditor', viewer: 'Viewer' }

export type Perm = 'edit' | 'clients' | 'finance' | 'reports' | 'audit' | 'admin'
const PERMS: Record<Role, Perm[]> = {
  admin: ['edit', 'clients', 'finance', 'reports', 'audit', 'admin'],
  manager: ['edit', 'clients', 'finance', 'reports'],
  auditor: ['clients', 'finance', 'reports', 'audit'],
  viewer: [],
}
/** UI convenience only. The database (RLS) is what actually enforces these. */
export const can = (role: Role | undefined, p: Perm) => !!role && PERMS[role].includes(p)
