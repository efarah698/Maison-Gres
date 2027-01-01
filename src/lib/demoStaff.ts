import type { Api } from './api'
import type { Alert, Client, Collection, Me, Payment, Problem, Profile, Reservation, Role, Settings, Task, TaskTemplate, Team, Unit } from './types'
import { addDays, parseISO, resortDay, resortToday } from './util'
import { demoOffice, type OfficeApi } from './demoOffice'
import { needsCheck, waitingWork, workKey } from './work'

interface Ctx {
  db: { units: Unit[]; clients: Client[]; reservations: Reservation[]; payments: Payment[]; profiles: Profile[] }
  me(): Me; need(...r: Role[]): void; delay<T>(v: T): Promise<T>; settings(): Settings
  log(action: string, table: string, id: string, before: unknown, after: unknown): void
}
type StaffApi = Pick<Api, 'listTasks' | 'completeTask' | 'unitNotes' | 'approveWork' | 'sendBack' | 'receptionGuests' | 'reportCollected' | 'listCollections' | 'recordCollection' | 'refuseCollection'
  | 'listProblems' | 'reportProblem' | 'solveProblem' | 'confirmProblem' | 'listAlerts' | 'readAlerts' | 'pushKey' | 'savePush' | 'taskPhotoUrl' | 'cleanTaskPhotos' | 'listTaskTemplates' | 'saveTaskTemplate'> & OfficeApi
type Check = Pick<Task, 'note' | 'level' | 'photo_path' | 'done_by_name' | 'done_at' | 'approved_by_name' | 'approved_at' | 'answer'> & { status: 'done' | 'redo'; by: string }

const winter = [11, 12, 1, 2, 3]
function templates(): TaskTemplate[] {
  const T = (team: Team, title: string, title_ar: string, frequency: TaskTemplate['frequency'], sort: number, x: Partial<TaskTemplate> = {}): TaskTemplate =>
    ({ id: 0, team, place: '', place_ar: '', title, title_ar, frequency, sort, weekday: 1, months: null, photo_required: false, asks_level: false, low_level: 30, active: true, ...x })
  const wc = { place: 'Public restroom', place_ar: 'الحمام العام' }
  return [
    T('housekeeping', 'Toilets and bathrooms cleaned', 'تنظيف الحمامات والتواليت', 'checkout', 10),
    T('housekeeping', 'Bedrooms: sheets changed, beds made', 'غرف النوم: تغيير الشراشف وترتيب الأسرّة', 'checkout', 20),
    T('housekeeping', 'Floors, kitchen and bins', 'الأرض والمطبخ والنفايات', 'checkout', 30),
    T('housekeeping', 'Unit ready (photo)', 'الوحدة جاهزة (صورة)', 'checkout', 40, { photo_required: true }),
    T('housekeeping', 'Toilets and bathrooms checked', 'فحص الحمامات والتواليت', 'stay', 50),
    T('housekeeping', 'Bedrooms tidied', 'ترتيب غرف النوم', 'stay', 60),
    T('housekeeping', 'Firewood for the fireplace', 'حطب للشمينيه', 'arrival', 70, { months: winter }),
    T('housekeeping', 'Firewood refilled', 'تعبئة الحطب', 'stay', 80, { months: winter }),
    T('housekeeping', 'Toilets and sinks cleaned', 'تنظيف التواليت والمغاسل', 'daily', 110, wc),
    T('housekeeping', 'Paper and soap refilled', 'تعبئة الورق والصابون', 'daily', 120, wc),
    T('housekeeping', 'Restroom ready (photo)', 'الحمام جاهز (صورة)', 'daily', 130, { ...wc, photo_required: true }),
    T('maintenance', 'Mezout level (photo of the gauge)', 'مستوى المازوت (صورة العدّاد)', 'weekly', 10, { photo_required: true, asks_level: true }),
    T('maintenance', 'Water tank level (photo)', 'مستوى خزان المياه (صورة)', 'weekly', 15, { photo_required: true, asks_level: true }),
    T('maintenance', 'Pools check', 'فحص المسابح', 'daily', 20, { months: [5, 6, 7, 8, 9, 10], photo_required: true }),
    T('maintenance', 'Pools check (winter)', 'فحص المسابح (شتاء)', 'weekly', 30, { months: [11, 12, 1, 2, 3, 4], photo_required: true }),
    T('maintenance', 'Gardens and plants watered', 'سقاية الجناين والزرع', 'daily', 40, { months: [6, 7, 8, 9] }),
    T('reception', "Keys and welcome ready for today's arrivals", 'تجهيز المفاتيح والاستقبال لوصول اليوم', 'daily', 10),
    T('reception', 'Keys collected from departures', 'استلام المفاتيح من المغادرين', 'daily', 20),
    T('kitchen', 'Breakfast served', 'تقديم الفطور', 'breakfast', 10),
    T('kitchen', 'Kitchen cleaned at closing (photo)', 'تنظيف المطبخ عند الإقفال (صورة)', 'daily', 30, { photo_required: true }),
    T('kitchen', 'Count the liquor: open Stock, press Count, scan each bottle', 'جرد المشروبات الكحولية: افتح المخزون، اضغط جرد، وامسح كل صنف', 'weekly', 85),
    ...(['reception', 'kitchen'] as const).map(t => T(t, 'Count all the stock: open Stock, press Count', 'جرد كل المخزون: افتح المخزون واضغط جرد', 'monthly', 90)),
    // Weekly tasks fall on today's weekday, so the demo's maintenance page is never empty
  ].map((t, i) => ({ ...t, id: i + 1, weekday: parseISO(resortToday()).getDay() }))
}

/** The staff part of the demo: same rules as migrations 0010 and 0011, kept in memory. */
export function demoStaff({ db, me, need, log, delay, settings }: Ctx): StaffApi {
  const list = templates()
  const checks = new Map<string, Check>()
  const problems: Problem[] = []
  const solvers = new Map<string, string>()
  const collections: (Collection & { waiting: boolean })[] = []
  const alerts: (Alert & { user: string; ref: string })[] = []
  let n = 0
  const id = () => `d${++n}`
  const iso = (ms = Date.now()) => new Date(ms).toISOString()
  const key = (t: Pick<Task, 'template_id' | 'unit_id' | 'due'>) => `${t.template_id}|${t.unit_id}|${t.due}`
  const boss = () => me().role === 'admin' || me().role === 'manager'
  const inTeam = (...t: Team[]) => me().role === 'staff' && me().teams.some(x => t.includes(x))
  const who = (name = '') => (name ? `${name} (${me().full_name})` : me().full_name)
  const deny = (ok: boolean) => { if (!ok) throw new Error('Your role is not allowed to do that.') }
  const reviewer = () => deny(boss() || inTeam('reception'))
  const url = (b: Blob | null) => (b ? URL.createObjectURL(b) : null)
  const settle = (ref: string) => { for (const a of alerts) if (a.ref === ref && !a.read_at) a.read_at = iso() }
  const tell = (roles: Role[], teams: Team[], ref: string, title: string, body: string) => {
    for (const p of db.profiles) if (p.active && p.id !== me().id && (roles.includes(p.role) || (p.role === 'staff' && p.teams?.some(t => teams.includes(t)))))
      alerts.unshift({ id: ++n, user: p.id, ref, title, body, created_at: iso(), read_at: null })
  }
  const label = (t: Task) => t.unit_name || t.place || t.title

  function tasks(from: string, to: string): Task[] {
    const now = resortToday(), out: Task[] = []
    for (let d = to < now ? to : now; d >= from; d = addDays(d, -1)) for (const t of list) {
      if (!t.active || (t.months && !t.months.includes(Number(d.slice(5, 7))))) continue
      const site = t.frequency === 'daily' || (t.frequency === 'weekly' && parseISO(d).getDay() === t.weekday) || (t.frequency === 'monthly' && d.endsWith('-01'))
      const ids = site ? [null] : [...new Set(db.reservations.filter(r => r.status === 'confirmed' && (
        (t.frequency === 'checkout' && r.check_out === d) || (t.frequency === 'arrival' && r.check_in === d) || (t.frequency === 'stay' && r.check_in < d && d < r.check_out) || (t.frequency === 'breakfast' && r.breakfast && r.check_in < d && d <= r.check_out))).map(r => r.unit_id))].sort()
      for (const unit_id of ids) {
        const c = checks.get(key({ template_id: t.id, unit_id, due: d }))
        const until = ['daily', 'stay', 'breakfast'].includes(t.frequency) ? d : addDays(d, 6)
        const state: Task['state'] = c ? (c.status === 'redo' ? 'redo' : resortDay(new Date(c.done_at!)) > d ? 'done_late' : 'done') : d === now ? 'todo' : until >= now ? 'late' : 'missed'
        out.push({ template_id: t.id, team: t.team, place: t.place, place_ar: t.place_ar, title: t.title, title_ar: t.title_ar, frequency: t.frequency, unit_id, unit_name: db.units.find(u => u.id === unit_id)?.name ?? null, due: d,
          photo_required: t.photo_required, asks_level: t.asks_level, sort: t.sort, state, note: c?.note ?? '', level: c?.level ?? null, photo_path: c?.photo_path ?? null, done_by_name: c?.done_by_name ?? null, done_at: c?.done_at ?? null,
          done_by_me: c?.by === me().id, approved_by_name: c?.approved_by_name ?? null, approved_at: c?.approved_at ?? null, answer: c?.answer ?? null })
      }
    }
    return out
  }
  const group = (t: Task) => tasks(t.due, t.due).filter(x => workKey(x) === workKey(t))
  const balance = (rid: string) => { const r = db.reservations.find(x => x.id === rid)!; return Math.max(0, r.total_amount - db.payments.filter(p => p.reservation_id === rid).reduce((s, p) => s + p.amount, 0)) }
  const waiting = (rid: string) => collections.filter(k => k.waiting && k.reservation_id === rid).reduce((s, k) => s + k.amount, 0)
  const unitOf = (rid: string) => db.units.find(u => u.id === db.reservations.find(r => r.id === rid)?.unit_id)?.name ?? ''

  // ---- two weeks of made-up history, and a day in progress
  const WHO: Record<Team, string> = { housekeeping: 'Rana', maintenance: 'Georges', reception: 'Maya', kitchen: 'Sami' }
  const BY: Record<Team, string> = { housekeeping: 'u-cleaning', maintenance: 'u-maintenance', reception: 'u-reception', kitchen: 'u-kitchen' }
  const now = resortToday(), today = Date.now()
  const unitsToday = [...new Set(tasks(now, now).filter(t => t.unit_id !== null && needsCheck(t)).map(t => t.unit_id))]
  let k = 0
  for (const t of tasks(addDays(now, -30), now)) {
    k = (k * 31 + 17) % 101
    const live = t.due === now
    // Today: the first unit is finished and waits for its second check, the second is approved, the third is half done
    const pos = unitsToday.indexOf(t.unit_id)
    if (live && t.frequency === 'breakfast' ? t.unit_id !== 1 : live ? (t.unit_id === null ? needsCheck(t) || k > 45 : pos > 2 || (pos === 2 && t.sort !== 50)) : k > 95 && !t.asks_level) continue
    const at = live ? today - (40 - t.sort / 10) * 60000 : parseISO(t.due).getTime() + (10 + k % 7) * 3600000
    const weeks = Math.round((parseISO(now).getTime() - parseISO(t.due).getTime()) / (7 * 86400000))
    const ok = needsCheck(t) && (!live || pos === 1)
    checks.set(key(t), { status: 'done', by: BY[t.team], note: '', level: t.asks_level ? (t.title.startsWith('Mezout') ? 35 + weeks * 15 : 80 - weeks * 5) : null, photo_path: null, done_by_name: WHO[t.team], done_at: iso(at),
      approved_by_name: ok ? (k % 3 ? 'Maya' : 'Front desk manager') : null, approved_at: ok ? iso(at + 25 * 60000) : null, answer: t.frequency === 'breakfast' ? live || k > 4 : null })
  }
  const P = (days: number, unit_id: number | null, place: string, description: string, by: string, x: Partial<Problem> = {}) =>
    problems.push({ id: id(), unit_id, unit_name: db.units.find(u => u.id === unit_id)?.name ?? null, place, task: null, description, photo_path: null, reported_by_name: by, created_at: iso(today - days * 86400000 - 7200000), status: 'open',
      solved_by_name: null, solved_at: null, solved_note: '', solved_photo_path: null, confirmed_by_name: null, confirmed_at: null, reopened: 0, reopen_note: '', mine: false, solved_by_me: false, ...x })
  P(0, 3, '', 'Water leak under the bathroom sink.', 'Rana')
  P(1, null, 'Pool', 'Pool light is not working.', 'Maya', { status: 'solved', solved_by_name: 'Georges', solved_at: iso(today - 5400000), solved_note: 'Changed the lamp.' })
  P(12, 5, '', 'Heater makes a loud noise.', 'Rana', { status: 'confirmed', solved_by_name: 'Georges', solved_at: iso(today - 11 * 86400000), solved_note: 'Cleaned the fan.', confirmed_by_name: 'Maya', confirmed_at: iso(today - 11 * 86400000 + 3600000) })
  P(20, null, 'Kitchen', 'Fridge door does not close.', 'Sami', { status: 'confirmed', solved_by_name: 'Georges', solved_at: iso(today - 17 * 86400000), solved_note: 'New door seal.', confirmed_by_name: 'Front desk manager', confirmed_at: iso(today - 17 * 86400000 + 7200000), reopened: 1, reopen_note: 'Still opens by itself. (Front desk manager)' })
  const seedAlert = (user: string, title: string, body: string, min: number) => alerts.push({ id: ++n, user, ref: '', title, body, created_at: iso(today - min * 60000), read_at: null })
  for (const w of waitingWork(tasks(now, now))) for (const u of ['u-reception', 'u-manager', 'u-admin']) { seedAlert(u, `${label(w.first)}: cleaning finished`, 'By Rana. Please check and approve.', 30); alerts[alerts.length - 1].ref = workKey(w.first) }
  for (const u of ['u-reception', 'u-manager', 'u-admin']) seedAlert(u, 'Problem solved, please check', 'Pool light is not working. (by Georges)', 90)
  for (const u of ['u-maintenance', 'u-manager', 'u-admin']) seedAlert(u, `${db.units[2].name}: new problem`, 'Water leak under the bathroom sink. (Rana)', 120)

  return {
    ...demoOffice({ db, settings, me, need, delay, log, who, boss, inTeam, url, tell, settle }),
    async listTasks(from, to) {
      need('admin', 'manager', 'auditor', 'staff')
      if (me().role !== 'staff') return delay(tasks(from, to))
      const mine: Team[] = inTeam('reception') ? [...me().teams, 'housekeeping', 'maintenance'] : me().teams
      return delay(tasks([from, addDays(resortToday(), -6)].sort()[1], to).filter(t => mine.includes(t.team)))
    },
    async completeTask(t, r) {
      need('admin', 'manager', 'staff'); deny(boss() || inTeam(t.team))
      const old = checks.get(key(t))
      const ask = t.frequency === 'breakfast'
      if (ask && r.answer === undefined) throw new Error('Answer yes or no.')
      if (old?.status === 'done' && !(ask && t.due === resortToday())) throw new Error('This task is already done.')
      checks.set(key(t), { status: 'done', by: me().id, note: r.note.trim(), level: r.level, photo_path: url(r.photo), done_by_name: who(r.name), done_at: iso(), approved_by_name: boss() ? who() : null, approved_at: boss() ? iso() : null, answer: ask ? r.answer! : null })
      // Same rule as level_alert() in migration 0014
      const min = list.find(x => x.id === t.template_id)!.low_level, ref = ['level', t.template_id, t.unit_id].filter(x => x !== null).join('|')
      if (t.asks_level && r.level !== null && ![...checks].some(([k, c]) => c.level !== null && c.status === 'done' && k.startsWith(`${t.template_id}|${t.unit_id}|`) && k.split('|')[2] > t.due)) {
        settle(ref)
        if (min > 0 && r.level <= min) tell(['manager', 'admin'], [], ref, `${[t.unit_name, t.title.replace(/\s*\(.*\)$/, '')].filter(Boolean).join(': ')} is low: ${r.level}%`, `Your minimum is ${min}%. Time to refill. Read by ${who(r.name)}.`)
      }
      const w = waitingWork(group(t))[0]
      if (w) tell(['manager', 'admin'], ['reception'], workKey(t), `${label(t)}: ${t.team === 'housekeeping' ? 'cleaning finished' : 'maintenance done'}`, `By ${who(r.name)}. Please check and approve.`)
    },
    async approveWork(t, name) {
      reviewer()
      const g = group(t)
      if (!waitingWork(g).length) throw new Error('Already approved, or not finished yet.')
      if (!boss() && g.some(x => x.done_by_me && !x.approved_at)) throw new Error('You did this work yourself. Someone else must check it.')
      for (const x of g) { const c = checks.get(key(x))!; if (!c.approved_at) { c.approved_at = iso(); c.approved_by_name = who(name) } }
      settle(workKey(t))
      if (!boss()) tell(['manager', 'admin'], [], '', `${label(t)}: ${t.team === 'housekeeping' ? 'cleaning' : 'maintenance'} approved`, `Checked by ${who(name)}.`)
    },
    async sendBack(t, reason, name) {
      reviewer(); if (!reason.trim()) throw new Error('Write what is not good.')
      const c = checks.get(key(t))
      if (c?.status !== 'done' || (!boss() && c.approved_at)) throw new Error('This task was already approved or sent back.')
      log('update', 'task_checks', `${t.title} ${t.due}`, c, { ...c, status: 'redo', note: reason })
      checks.set(key(t), { ...c, status: 'redo', note: `${reason.trim()} (${who(name)})`, approved_at: null, approved_by_name: null })
      settle(workKey(t)); tell([], [t.team], '', `${label(t)}: please do again`, `${t.title}. ${reason.trim()}`)
    },

    async receptionGuests() {
      if (!inTeam('reception')) return {}
      const d = resortToday()
      return delay(Object.fromEntries(db.reservations.filter(r => r.status === 'confirmed' && r.check_in <= d && d <= r.check_out).map(r => [r.id,
        { guest_name: db.clients.find(c => c.id === r.client_id)?.full_name ?? '', remaining: balance(r.id), waiting: waiting(r.id), currency: settings().currency, extra_beds: r.extra_beds }])))
    },
    async unitNotes() {
      if (!inTeam('housekeeping')) return []
      const d = resortToday()
      return delay(db.reservations.filter(r => r.status === 'confirmed' && r.check_in <= d && d < r.check_out && (r.extra_beds > 0 || r.staff_note))
        .map(r => ({ unit_id: r.unit_id, unit_name: unitOf(r.id), extra_beds: r.extra_beds, note: r.staff_note })).sort((a, b) => a.unit_id - b.unit_id))
    },
    async reportCollected(rid, amount, note, name) {
      deny(inTeam('reception'))
      if (!(amount > 0) || amount > balance(rid) - waiting(rid)) throw new Error('The amount must be between 0 and what is left to pay.')
      const r = db.reservations.find(x => x.id === rid)!
      collections.push({ id: id(), reservation_id: rid, unit_name: unitOf(rid), guest_name: db.clients.find(c => c.id === r.client_id)?.full_name ?? '', amount, note: note.trim(), collected_by_name: who(name), created_at: iso(), waiting: true })
      tell(['manager', 'admin'], [], `money|${rid}`, `${unitOf(rid)}: payment collected`, `${amount} ${settings().currency} by ${who(name)}. Record it, then check the guest in.${note.trim() && ` Note: ${note.trim()}`}`)
    },
    async listCollections() { need('admin', 'manager', 'auditor'); return delay(collections.filter(c => c.waiting)) },
    async recordCollection(cid, method) {
      need('admin', 'manager'); const c = collections.find(x => x.id === cid && x.waiting); if (!c) throw new Error('This payment was already handled.')
      if (c.amount > balance(c.reservation_id)) throw new Error('This is more than the guest still owes. Was the payment already recorded on the booking?')
      const row: Payment = { id: id(), reservation_id: c.reservation_id, amount: c.amount, method, paid_at: resortToday(), note: ['Collected by ' + c.collected_by_name, c.note].filter(Boolean).join('. ') }
      db.payments.push(row); log('insert', 'payments', row.id, null, row); c.waiting = false; settle(`money|${c.reservation_id}`)
    },
    async refuseCollection(cid, reason) {
      need('admin', 'manager'); if (!reason.trim()) throw new Error('Write the reason.')
      const c = collections.find(x => x.id === cid && x.waiting); if (!c) throw new Error('This payment was already handled.')
      c.waiting = false; settle(`money|${c.reservation_id}`); tell([], ['reception'], '', `${c.unit_name}: payment not recorded`, `${reason.trim()} (${who()})`)
    },

    async listProblems() {
      const all = problems.map(p => ({ ...p, mine: p.mine || p.reported_by_name === me().full_name, solved_by_me: (solvers.get(p.id) ?? p.solved_by_name) === (solvers.has(p.id) ? me().id : me().full_name) }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
      if (me().role !== 'staff') return delay(me().role === 'viewer' ? [] : all)
      return delay(all.filter(p => (p.status !== 'confirmed' || p.confirmed_at! > iso(Date.now() - 7 * 86400000)) && (p.mine || inTeam('maintenance', 'reception'))))
    },
    async reportProblem(p) {
      need('admin', 'manager', 'staff'); if (!p.description.trim()) throw new Error('Describe the problem.')
      const unit_name = db.units.find(u => u.id === p.unit_id)?.name ?? null
      problems.push({ id: id(), unit_id: p.unit_id, unit_name, place: p.place.trim(), task: list.find(t => t.id === p.template_id)?.title ?? null, description: p.description.trim(), photo_path: url(p.photo), reported_by_name: who(p.name), created_at: iso(), status: 'open',
        solved_by_name: null, solved_at: null, solved_note: '', solved_photo_path: null, confirmed_by_name: null, confirmed_at: null, reopened: 0, reopen_note: '', mine: false, solved_by_me: false })
      tell(['manager', 'admin'], ['maintenance'], `problem|${problems[problems.length - 1].id}`, `${unit_name || p.place.trim() || 'Resort'}: new problem`, `${p.description.trim()} (${who(p.name)})`)
    },
    async solveProblem(pid, r) {
      const p = problems.find(x => x.id === pid)!; deny(boss() || inTeam('maintenance') || p.reported_by_name === me().full_name)
      if (p.status !== 'open') throw new Error('This problem is already solved.')
      Object.assign(p, { status: boss() ? 'confirmed' : 'solved', solved_by_name: who(r.name), solved_at: iso(), solved_note: r.note.trim(), solved_photo_path: url(r.photo) ?? p.solved_photo_path, ...(boss() ? { confirmed_by_name: who(), confirmed_at: iso() } : {}) })
      solvers.set(pid, me().id); settle(`problem|${pid}`)
      if (!boss()) tell(['manager', 'admin'], ['reception'], `solved|${pid}`, 'Problem solved, please check', `${p.description} (by ${who(r.name)})`)
    },
    async confirmProblem(pid, good, note, name) {
      reviewer(); const p = problems.find(x => x.id === pid)!
      if (p.status !== 'solved') throw new Error('This problem is not waiting for a check.')
      if (!boss() && solvers.get(pid) === me().id) throw new Error('You did this work yourself. Someone else must check it.')
      settle(`solved|${pid}`)
      if (good) {
        Object.assign(p, { status: 'confirmed', confirmed_by_name: who(name), confirmed_at: iso() })
        if (!boss()) tell(['manager', 'admin'], [], '', 'Problem fixed and checked', `${p.description} (checked by ${who(name)})`)
      } else {
        if (!note.trim()) throw new Error('Write what is not good.')
        Object.assign(p, { status: 'open', reopened: p.reopened + 1, reopen_note: `${note.trim()} (${who(name)})` })
        tell([], ['maintenance'], `problem|${pid}`, 'Problem not fixed yet', `${p.description}. ${note.trim()}`)
      }
    },

    async listAlerts() { return delay(alerts.filter(a => a.user === me().id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(({ id, ref, title, body, created_at, read_at }) => ({ id, ref, title, body, created_at, read_at }))) },
    async readAlerts() { for (const a of alerts) if (a.user === me().id && !a.read_at) a.read_at = iso() },
    async pushKey() { return null },
    async savePush() { /* no phone alerts in the demo */ },
    async taskPhotoUrl(path) { return path },
    async cleanTaskPhotos() { /* nothing stored in the demo */ },
    async listTaskTemplates() { need('admin', 'manager', 'auditor'); return delay(list) },
    async saveTaskTemplate(t) {
      need('admin', 'manager'); const i = list.findIndex(x => x.id === t.id)
      if (i >= 0) list[i] = { ...t, id: list[i].id }; else list.push({ ...t, id: list.length + 1 })
    },
  }
}
