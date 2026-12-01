import type { ReservationFull, Settings, Unit } from './types'
import { fmtDate, money, nights } from './util'

export type MessageKind = 'welcome' | 'goodbye'

export const DEFAULT_TEMPLATES: Record<MessageKind, string> = {
  welcome: 'Welcome to {resort}, {first_name}! You are in {unit} until {checkout}. If you need anything at all, just reply to this message. Enjoy your stay.',
  goodbye: 'Thank you for staying with us at {resort}, {first_name}. It was a pleasure having you. We hope to welcome you back soon. Safe travels!',
}
export const PLACEHOLDERS = ['{name}', '{first_name}', '{unit}', '{checkin}', '{checkout}', '{nights}', '{resort}', '{balance}']

export function renderTemplate(tpl: string, r: ReservationFull, unit: Unit | undefined, s: Settings) {
  const name = r.client?.full_name?.trim() || 'there'
  const vals: Record<string, string> = {
    name, first_name: name.split(/\s+/)[0], unit: unit?.name || `Unit ${r.unit_id}`,
    checkin: fmtDate(r.check_in, { weekday: 'long', day: 'numeric', month: 'long' }),
    checkout: fmtDate(r.check_out, { weekday: 'long', day: 'numeric', month: 'long' }),
    nights: String(nights(r.check_in, r.check_out)), resort: s.resort_name, balance: money(r.balance, s.currency),
  }
  return tpl.replace(/\{(\w+)\}/g, (m, k) => vals[k] ?? m)
}

/**
 * Turns whatever was typed into an international number WhatsApp accepts (digits only, no +).
 * "+961 71 123 456", "0096171123456", "71 123 456", "03 123 456" → "96171123456" / "9613123456".
 * Numbers typed with + or 00 are kept as international; anything else is treated as local and gets the country code.
 */
export function toWhatsAppNumber(raw: string, countryCode = '961') {
  const t = raw.trim()
  let d = t.replace(/\D/g, '')
  if (!d) return null
  if (t.startsWith('+')) { /* already international */ }
  else if (d.startsWith('00')) d = d.slice(2)
  else if (d.startsWith(countryCode) && d.length > countryCode.length + 6) { /* typed with country code, no + */ }
  else d = countryCode + d.replace(/^0+/, '')
  return d.length >= 8 && d.length <= 15 ? d : null
}

export const waUrl = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`

