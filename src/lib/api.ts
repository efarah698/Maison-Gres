import type { BookingPayment, Facture, NewFacture, StockAlias, StockReportRow, StockBarcode, ImportResult, StockRow, StockTeam, Business, AccountCategory, AccountEntry, Laundry, LinenItem, LinenCount, LinenMove, LinenRow, LinenStock, MoveKind, NewEntry, StockItem, StockMove, Alert, Collection, NewProblem, Problem, ReceptionGuest, GuestMessage, AuditEntry, Availability, Client, Me, Payment, Profile, Reservation, ReservationFull, Role, Settings, Task, TaskReport, TaskTemplate, Team, Unit, UnitNote } from './types'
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
  /** Reception team only: today's guests by booking id. Empty for everyone else. */
  receptionGuests(): Promise<Record<string, ReceptionGuest>>
  /** Cleaning team only: extra beds and notes per unit. Empty for everyone else. */
  unitNotes(): Promise<UnitNote[]>
  /** Reception: "I took this money". The manager then records it as a payment, or refuses it with a reason. */
  reportCollected(reservationId: string, amount: number, note: string, name: string): Promise<void>
  listCollections(): Promise<Collection[]>
  recordCollection(id: string, method: string): Promise<void>
  refuseCollection(id: string, reason: string): Promise<void>
  completeTask(t: Task, r: TaskReport): Promise<void>
  /** Second check. Approves the whole unit or place this task belongs to. Reception, Manager or Admin. */
  approveWork(t: Task, name: string): Promise<void>
  /** Second check, not good: the task goes back to the team with a reason. */
  sendBack(t: Task, reason: string, name: string): Promise<void>
  listProblems(): Promise<Problem[]>
  reportProblem(p: NewProblem): Promise<void>
  solveProblem(id: string, r: { note: string; photo: Blob | null; name: string }): Promise<void>
  /** good = false reopens the problem; note then says why. */
  confirmProblem(id: string, good: boolean, note: string, name: string): Promise<void>
  listAlerts(): Promise<Alert[]>
  readAlerts(): Promise<void>
  /** Public key for phone alerts, or null when they aren't available (demo, or the push function isn't deployed). */
  pushKey(): Promise<string | null>
  savePush(s: { endpoint: string; p256dh: string; auth: string }): Promise<void>
  /** Short-lived link to a private photo, or null if it was removed (photos are kept 90 days). */
  taskPhotoUrl(path: string): Promise<string | null>
  /** Admin and Manager: delete photos older than 90 days. */
  cleanTaskPhotos(): Promise<void>
  listTaskTemplates(): Promise<TaskTemplate[]>
  saveTaskTemplate(t: Omit<TaskTemplate, 'id'> & { id?: number }): Promise<void>

  /** Income and expenses between two days. The kitchen gets only the expenses the kitchen added. */
  listEntries(from: string, to: string): Promise<AccountEntry[]>
  /** What guests paid between two days, refunds deducted, by the business of the unit. Admin, Manager, Auditor only. */
  bookingIncome(from: string, to: string): Promise<BookingPayment[]>
  addEntry(e: NewEntry): Promise<void>
  cancelEntry(id: string, reason: string, name: string): Promise<void>
  receiptUrl(path: string): Promise<string | null>
  listCategories(): Promise<AccountCategory[]>
  saveCategory(c: Omit<AccountCategory, 'id'> & { id?: number }): Promise<void>
  listStock(): Promise<StockItem[]>
  /** The quantity is never saved here: it changes only through moveStock. */
  saveStockItem(i: Omit<StockItem, 'id' | 'qty' | 'counted_on'> & { id?: number }): Promise<void>
  /** An inventory, or one new item with its quantity. save = false only says what would happen. Admin and Manager. */
  importStock(team: StockTeam, day: string, rows: StockRow[], save: boolean): Promise<ImportResult[]>
  /** Latest first. */
  listMoves(itemId: number): Promise<StockMove[]>
  /** in = bought, out = used, count = the quantity really there now. */
  moveStock(itemId: number, kind: MoveKind, qty: number, note: string, name: string): Promise<void>
  /** Who took or added what in one stock: the last 200, without imports. Latest first. */
  listStockLog(team: StockTeam): Promise<StockMove[]>
  /** Of every item this person may see. */
  listBarcodes(): Promise<StockBarcode[]>
  /** The first scan of a new barcode says which item it is. */
  linkBarcode(code: string, itemId: number, pack: number, name: string): Promise<void>
  /** Admin and Manager. The next scan asks again. */
  unlinkBarcode(id: number): Promise<void>
  /** How suppliers write our items, learned from earlier factures. */
  listAliases(): Promise<StockAlias[]>
  /** The expense and its stock in one step. Returns the items it touched. Kitchen, Admin and Manager. */
  importFacture(f: NewFacture): Promise<{ item_id: number; is_new: boolean }[]>
  /** Factures dated between two days, or the one of an expense. */
  listFactures(which: { from: string; to: string } | { entry: string }): Promise<Facture[]>
  /** Admin, Manager, Auditor. */
  stockReport(from: string, to: string): Promise<StockReportRow[]>
  listTaken(from: string, to: string): Promise<StockMove[]>
  /** Everything not back yet, and the last 100 finished ones. */
  listLaundry(): Promise<Laundry[]>
  listLinen(): Promise<LinenItem[]>
  saveLinen(i: Omit<LinenItem, 'id'> & { id?: number }): Promise<void>
  sendLaundry(l: { unit_id: number | null; note: string; lines: { item: number; qty: number }[]; name: string }): Promise<void>
  /** close = nothing more is coming, the rest is missing. */
  receiveLaundry(id: string, r: { lines: { item: number; qty: number }[]; close: boolean; note: string; name: string }): Promise<void>
  cancelLaundry(id: string, name: string): Promise<void>
  /** What the resort owns of each item, and what is at the laundry now. */
  linenStock(): Promise<LinenStock[]>
  /** Latest first. */
  listLinenCounts(): Promise<LinenCount[]>
  listLinenMoves(): Promise<LinenMove[]>
  /** Every active item. out = what the screen showed at the laundry. */
  saveLinenCount(c: { lines: { item: number; rooms: number; here: number; out: number }[]; note: string; name: string }): Promise<void>
  /** The first number of an item that has none. It joins the latest count. */
  countLinenItem(l: { item: number; rooms: number; here: number; out: number }, name: string): Promise<void>
  cancelLinenCount(id: string, name: string): Promise<void>
  /** The first count, from Excel. off = switch off the items that are not in the list. Admin and Manager. */
  importLinen(rows: LinenRow[], day: string, off: boolean): Promise<void>
  /** in = bought, out = thrown away. */
  moveLinen(itemId: number, kind: 'in' | 'out', qty: number, note: string, name: string): Promise<void>

  getFeedUrl(): Promise<string | null>
  rotateFeed(): Promise<string>
}

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const api: Api = url && key ? supabaseApi(url, key) : demoApi()
