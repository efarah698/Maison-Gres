import { toWhatsAppNumber } from './messaging'
import type { PayStatus, Payment, Reservation, ReservationFull, Client } from './types'

/** Price of one extra bed for one night until the admin changes it in Settings. */
export const DEFAULT_EXTRA_BED_RATE = 25

/** Suggested total: (unit rate + extra beds x bed rate) x nights. */
export const stayPrice = (n: number, nightlyRate: number, extraBeds: number, bedRate: number) => {
  const room = n * nightlyRate, beds = n * extraBeds * bedRate
  return { room, beds, total: room + beds }
}

export const toISO = (d: Date) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
export const parseISO = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const today = () => toISO(new Date())
/** The resort's working day: Beirut time, ending at 4 AM. Same rule as resort_day() in the database. */
export const resortDay = (d: Date) => new Date(d.getTime() - 4 * 3600000).toLocaleDateString('en-CA', { timeZone: 'Asia/Beirut' })
export const resortToday = () => resortDay(new Date())
export const addDays = (s: string, n: number) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d) }
export const nights = (ci: string, co: string) => Math.round((parseISO(co).getTime() - parseISO(ci).getTime()) / 86400000)
export const fmtDate = (s: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  parseISO(s).toLocaleDateString('en-GB', opts)
export const fmtDateLong = (s: string) => fmtDate(s, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
export const fmtDateTime = (s: string) => new Date(s).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export const money = (n: number, currency = 'USD') => {
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n) }
  catch { return `${n.toFixed(2)} ${currency}` }
}

export const payStatus = (total: number, paid: number): PayStatus =>
  paid >= total - 0.005 && total > 0 ? 'paid' : paid > 0.005 ? 'partial' : total <= 0 ? 'paid' : 'unpaid'

export function enrich(r: Reservation, client: Client | null, payments: Payment[]): ReservationFull {
  const paid = payments.reduce((s, p) => s + Number(p.amount), 0)
  const total = Number(r.total_amount)
  return { ...r, total_amount: total, client, payments, paid, balance: total - paid, pay_status: payStatus(total, paid) }
}

/** check_out is exclusive: a guest leaving on the 5th frees the 5th for the next guest. */
export const occupiesDay = (r: { check_in: string; check_out: string }, day: string) => r.check_in <= day && day < r.check_out
export const overlaps = (a: { check_in: string; check_out: string }, b: { check_in: string; check_out: string }) =>
  a.check_in < b.check_out && b.check_in < a.check_out

export const PAY_STYLE: Record<PayStatus, { label: string; cell: string; badge: string; dot: string }> = {
  paid: { label: 'Paid', cell: 'bg-emerald-500 text-white', badge: 'bg-emerald-100 text-emerald-800', dot: 'bg-emerald-500' },
  partial: { label: 'Partial', cell: 'bg-amber-400 text-stone-900', badge: 'bg-amber-100 text-amber-800', dot: 'bg-amber-400' },
  unpaid: { label: 'Unpaid', cell: 'bg-red-500 text-white', badge: 'bg-red-100 text-red-800', dot: 'bg-red-500' },
}

export const digits = (s: string) => s.replace(/[^\d]/g, '')
export const waLink = (phone: string, cc = '961') => `https://wa.me/${toWhatsAppNumber(phone, cc) ?? digits(phone)}`

export function download(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function toCSV(rows: Record<string, unknown>[]) {
  if (!rows.length) return ''
  const cols = Object.keys(rows[0])
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return '\uFEFF' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\r\n')
}

// ---------- iCalendar (.ics) ----------
const icsEsc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const icsDate = (s: string) => s.replace(/-/g, '')
export interface IcsEvent { uid: string; start: string; end: string; summary: string; description: string }
/** All-day events with a reminder at 09:00 the day before check-in (-PT15H from midnight). */
export function buildICS(events: IcsEvent[], calName = 'Maison Gres') {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Maison Gres//Reservations//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(calName)}`]
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@maison-gres`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.start)}`, `DTEND;VALUE=DATE:${icsDate(e.end)}`,
      `SUMMARY:${icsEsc(e.summary)}`, `DESCRIPTION:${icsEsc(e.description)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Tomorrow: ' + e.summary)}`, 'TRIGGER:-PT15H', 'END:VALARM',
      'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.join('\r\n')
}

export const errMsg = (e: unknown) => {
  const m = (e as { message?: string; code?: string })
  if (m?.code === '23P01' || /no_overlap|exclusion/i.test(m?.message || '')) return 'This unit is already booked for some of those dates.'
  if (m?.code === '23505' && /stock_items_once/.test(m?.message || '')) return 'This item is already on the list.'
  if (m?.code === '42501' || /row-level security|permission denied/i.test(m?.message || '')) return 'Your role is not allowed to do that.'
  return m?.message || String(e)
}

/** How much more than the total was paid. 0 = not more. */
export const overpaid = (total: number, payments: { amount: number }[]) => Math.max(0, Math.round((payments.reduce((t, p) => t + Number(p.amount), 0) - Number(total)) * 100) / 100)
