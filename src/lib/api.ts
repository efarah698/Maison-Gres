import type { GuestMessage, AuditEntry, Availability, Client, Me, Payment, Profile, Reservation, ReservationFull, Role, Settings, Task, TaskReport, TaskTemplate, Team, Unit } from './types'
import { supabaseApi } from './supabaseApi'
import { demoApi } from './demoApi'

export interface NewUser { email: string; password: string; full_name: string; role: Role; teams: Team[]; shared_login: boolean }

export interface Api {
  mode: 'demo' | 'live'
  getMe(): Promise<Me | null>
  onAuthChange(cb: () => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  changePassword(pw: string): Promise<void>

  getSettings(): Promise<Settings>
  saveSettings(s: Settings): Promise<void>
  listUnits(): Promise<Unit[]>
  saveUnit(u: Unit): Promise<void>
  /** Change only the nightly rate of one unit. Admin and Manager. */
  setUnitRate(unitId: number, rate: number): Promise<void>

  /** Dates, guest count, breakfast and staff note. Available to every role, including Viewer. */
  availability(from: string, to: string): Promise<Availability[]>
  /** Full bookings with client and payments. Admin, Manager, Auditor only. */
  listReservations(from?: string, to?: string): Promise<ReservationFull[]>
  saveReservation(r: Omit<Reservation, 'id'> & { id?: string }): Promise<string>
  listClients(): Promise<Client[]>
  saveClient(c: Omit<Client, 'id' | 'created_at'> & { id?: string }): Promise<string>
  /** IT Admin only. withBookings also deletes the client's bookings and payments. */
  deleteClient(id: string, withBookings: boolean): Promise<void>
  addPayment(p: Omit<Payment, 'id'>): Promise<void>
  /** Set or clear the check-in / check-out time. Admin and Manager only. */
  setStay(id: string, patch: { checked_in_at?: string | null; checked_out_at?: string | null }): Promise<void>
  logMessage(m: GuestMessage): Promise<void>
  deletePayment(id: string): Promise<void>

  listProfiles(): Promise<Profile[]>
  updateProfile(id: string, patch: Partial<Pick<Profile, 'role' | 'active' | 'full_name' | 'teams' | 'shared_login'>>): Promise<void>
  createUser(u: NewUser): Promise<void>
  resetPassword(userId: string, password: string): Promise<void>
  listAudit(limit?: number): Promise<AuditEntry[]>
  exportAll(): Promise<Record<string, unknown>>

  /** What had to be done and what was done. Staff get their own teams, last 7 days only. */
  listTasks(from: string, to: string): Promise<Task[]>
  /** Reception team only: names of today's guests, by booking id. Empty for everyone else. */
  guestNames(): Promise<Record<string, string>>
  completeTask(t: Task, r: TaskReport): Promise<void>
  /** Admin and Manager: put a ticked task back on the list. */
  reopenTask(t: Task): Promise<void>
  /** Short-lived link to a private photo, or null if it was removed (photos are kept 90 days). */
  taskPhotoUrl(path: string): Promise<string | null>
  /** Admin and Manager: delete photos older than 90 days. */
  cleanTaskPhotos(): Promise<void>
  listTaskTemplates(): Promise<TaskTemplate[]>
  saveTaskTemplate(t: Omit<TaskTemplate, 'id'> & { id?: number }): Promise<void>

  getFeedUrl(): Promise<string | null>
  rotateFeed(): Promise<string>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const api: Api = url && key ? supabaseApi(url, key) : demoApi()
