// Private iCal feed: GET /functions/v1/ical?token=<secret>
// Deploy with: supabase functions deploy ical --no-verify-jwt   (calendar apps cannot send a login)
import { createClient } from 'jsr:@supabase/supabase-js@2'

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const d = (s: string) => s.replace(/-/g, '')
const iso = (t: Date) => t.toISOString().slice(0, 10)
// RFC 5545: lines longer than 75 octets must be folded
const fold = (line: string) => {
  const out: string[] = []; let cur = ''
  for (const ch of line) { if (new TextEncoder().encode(cur + ch).length > 73) { out.push(cur); cur = ' ' + ch } else cur += ch }
  out.push(cur); return out.join('\r\n')
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token') ?? ''
  if (!/^[a-f0-9]{64}$/.test(token)) return new Response('Not found', { status: 404 })

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: tok } = await sb.from('calendar_tokens').select('user_id').eq('token', token).maybeSingle()
  if (!tok) return new Response('Not found', { status: 404 })
  const { data: prof } = await sb.from('profiles').select('role, active').eq('id', tok.user_id).maybeSingle()
  if (!prof?.active) return new Response('Not found', { status: 404 })
  const details = ['admin', 'manager', 'auditor'].includes(prof.role) // Everyone else gets "Booked" only, same as in the app

  const now = new Date()
  const from = iso(new Date(now.getTime() - 60 * 86400000))
  const to = iso(new Date(now.getTime() + 400 * 86400000))
  const [{ data: rows, error }, { data: settings }] = await Promise.all([
    sb.from('reservations')
      .select('id, unit_id, check_in, check_out, guests, extra_beds, total_amount, status, unit:units(name), client:clients(full_name, phone), payments(amount)')
      .neq('status', 'cancelled').gte('check_out', from).lte('check_in', to).order('check_in'),
    sb.from('settings').select('resort_name, currency').eq('id', 1).maybeSingle(),
  ])
  if (error) return new Response('Error', { status: 500 })
  const cur = settings?.currency ?? 'USD'
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Maison Gres//Reservations//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(settings?.resort_name ?? 'Maison Gres')}`, 'X-PUBLISHED-TTL:PT1H', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H']
  for (const r of rows ?? []) {
    // deno-lint-ignore no-explicit-any
    const x = r as any
    const unit = x.unit?.name ?? `Unit ${x.unit_id}`
    const paid = (x.payments ?? []).reduce((s: number, p: { amount: number }) => s + Number(p.amount), 0)
    const balance = Number(x.total_amount) - paid
    const tentative = x.status === 'tentative' ? ' (tentative)' : ''
    const summary = details ? `${unit}: ${x.client?.full_name ?? 'Guest'}${tentative}` : `${unit}: Booked${tentative}`
    const desc = details
      ? `Phone: ${x.client?.phone ?? ''}\nGuests: ${x.guests}${x.extra_beds ? ` + ${x.extra_beds} extra bed(s)` : ''}\nTotal: ${x.total_amount} ${cur}\nBalance due: ${balance.toFixed(2)} ${cur}`
      : `Check-in ${x.check_in}, check-out ${x.check_out}`
    lines.push('BEGIN:VEVENT', `UID:${x.id}@maison-gres`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d(x.check_in)}`, `DTEND;VALUE=DATE:${d(x.check_out)}`,
      `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(desc)}`, `STATUS:${x.status === 'tentative' ? 'TENTATIVE' : 'CONFIRMED'}`, 'TRANSP:TRANSPARENT',
      // 15h before midnight of check-in day = 09:00 the day before
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc('Tomorrow check-in: ' + summary)}`, 'TRIGGER:-PT15H', 'END:VALARM',
      'END:VEVENT')
  }
  lines.push('END:VCALENDAR')

  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'Content-Disposition': 'inline; filename="maison-gres.ics"' },
  })
})
