import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, setLang, TEAM_NAME, useLang, type Lang } from '../lib/lang'
import type { Availability, Problem, ReceptionGuest, Task, UnitNote } from '../lib/types'
import { addDays, errMsg, fmtDate, money, resortDay, resortToday } from '../lib/util'
import { isDone, needsCheck, taskKey } from '../lib/work'
import { Empty, Modal } from '../components/ui'
import { PhotoInput, useAction, useStaffName } from '../components/TaskBits'
import { ProblemsPanel, ReportProblem } from '../components/Problems'
import LinenDue from '../components/LinenDue'
import Review from '../components/Review'

const label = (t: Task, lang: Lang) => (lang === 'ar' && t.title_ar) || t.title

/** What a staff member sees: their own checklist, big buttons, English or Arabic. Reception also checks the other teams' work. */
export default function MyTasks() {
  const { me, units, toast } = useApp()
  const [lang] = useLang()
  const s = L[lang]
  const [all, setAll] = useState<Task[] | null>(null)
  const [stays, setStays] = useState<Availability[]>([])
  const [guestInfo, setGuestInfo] = useState<Record<string, ReceptionGuest>>({})
  const [problems, setProblems] = useState<Problem[]>([])
  const reception = !!me?.teams.includes('reception')
  const cleaning = !!me?.teams.includes('housekeeping')
  const [notes, setNotes] = useState<UnitNote[]>([])
  const kitchen = !!me?.teams.includes('kitchen')
  const [open, setOpen] = useState<{ t: Task; kind: 'done' | 'problem' } | null>(null)
  const [meal, setMeal] = useState<{ t: Task; yes: boolean } | null>(null)
  const [pay, setPay] = useState<{ id: string; unit: string; g: ReceptionGuest } | null>(null)
  const day = resortToday()

  const load = useCallback(() => {
    const d = resortToday(), fail = (e: unknown) => toast(errMsg(e), 'err')
    api.listTasks(addDays(d, -6), d).then(setAll).catch(fail)
    api.listProblems().then(setProblems).catch(fail)
    if (kitchen || reception) api.availability(d, d).then(setStays).catch(fail)
    if (cleaning) api.unitNotes().then(setNotes).catch(fail)
    if (reception) api.receptionGuests().then(setGuestInfo).catch(fail)
  }, [toast, reception, kitchen, cleaning])
  useEffect(() => {
    load()
    const again = () => { if (document.visibilityState === 'visible') load() }
    const tick = setInterval(again, 60000)
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', again) }
  }, [load])

  const tasks = (all ?? []).filter(t => me?.teams.includes(t.team))
  const todo = tasks.filter(t => t.state === 'todo' || t.state === 'late' || t.state === 'redo')
    .sort((a, b) => (a.unit_id ?? 99) - (b.unit_id ?? 99) || a.place.localeCompare(b.place) || a.due.localeCompare(b.due) || a.sort - b.sort)
  const finished = tasks.filter(t => (t.state === 'done' && t.due === day) || (t.state === 'done_late' && resortDay(new Date(t.done_at!)) === day))
  const groups = new Map<string, Task[]>()
  for (const t of todo) if (t.frequency !== 'breakfast') { const g = t.unit_name || (t.unit_id !== null ? `Unit ${t.unit_id}` : (lang === 'ar' && t.place_ar) || t.place || TEAM_NAME[lang][t.team]); groups.set(g, [...(groups.get(g) ?? []), t]) }
  // Breakfast is answered in the guest list, unit by unit
  const meals = tasks.filter(t => t.frequency === 'breakfast' && t.due === day)
  const guests = stays.filter(r => (r.status === 'confirmed' || (r.breakfast && meals.some(t => t.unit_id === r.unit_id))) && r.check_in <= day && day <= r.check_out).sort((a, b) => a.unit_id - b.unit_id)
  // Breakfast is for guests who slept here last night: departures count, today's arrivals don't
  const fed = guests.filter(r => r.breakfast && r.check_in < day)
  const fedTomorrow = guests.filter(r => r.breakfast && r.check_out > day)
  // Cleaning sees what a unit needs, not who is in it. Reception already has it in the guest list.
  const showNotes = cleaning && !reception
  const otherNotes = showNotes ? notes.filter(n => !todo.some(t => t.unit_id === n.unit_id)) : []
  const unitName = (id: number) => units.find(u => u.id === id)?.name || `Unit ${id}`

  const guestList = guests.length > 0 && (
    <section className="card p-4 mb-4">
      <h2 className="text-xl font-semibold mb-1">{s.today}</h2>
      {kitchen && (
        <dl className="grid grid-cols-2 gap-2 my-2 text-sm">
          {([[s.thisMorning, fed], [s.tomorrow, fedTomorrow]] as const).map(([l, r]) => (
            <div key={l} className="bg-amber-100 text-amber-900 rounded-xl px-3 py-2"><dt className="text-xs">{l}</dt><dd className="font-semibold">{s.fed(r.reduce((n, x) => n + x.guests, 0), r.length)}</dd></div>
          ))}
        </dl>
      )}
      <ul className="divide-y divide-sand-200 text-sm">
        {guests.map(r => {
          const g = guestInfo[r.id], left = g ? g.remaining - g.waiting : 0
          return (
            <li key={r.id} className="py-2.5 space-y-1">
              <div className="flex justify-between gap-3"><b>{unitName(r.unit_id)}</b><span className={`badge shrink-0 ${r.check_in === day ? 'bg-emerald-100 text-emerald-800' : r.check_out === day ? 'bg-clay-500 text-white' : 'bg-sand-200 text-stone-700'}`}>{r.check_in === day ? s.arriving : r.check_out === day ? s.leaving : s.staying}</span></div>
              {g && <p dir="auto" className="font-medium break-words">{g.guest_name}</p>}
              <div className="text-stone-700/80">{s.guests(r.guests)} · {r.breakfast ? s.breakfast : s.noBreakfast}{r.breakfast && r.check_in === day && ` (${s.fromTomorrow})`}{g && ` · ${s.extraBeds(g.extra_beds)}`}</div>
              {r.staff_note && <p dir="auto" className="bg-sand-100 rounded-lg px-2.5 py-1.5 break-words">{r.staff_note}</p>}
              {r.breakfast && r.check_in < day && meals.filter(t => t.unit_id === r.unit_id).map(t => <Meal key={taskKey(t)} t={t} lang={lang} onSaved={() => { toast(s.saved); load() }} onAsk={yes => setMeal({ t, yes })} />)}
              {g && g.waiting > 0 && <p className="text-amber-900 bg-amber-100 rounded-lg px-2.5 py-1.5">{s.collected}: <b>{money(g.waiting, g.currency)}</b></p>}
              {g && left > 0.005 && <div className="flex items-center justify-between gap-3 pt-1"><span className="text-red-700">{s.toPay}: <b className="tabular-nums">{money(left, g.currency)}</b></span><button className="btn-outline" onClick={() => setPay({ id: r.id, unit: unitName(r.unit_id), g })}>{s.takeMoney}</button></div>}
              {g && g.remaining <= 0.005 && <p className="text-emerald-800">{s.paid}</p>}
            </li>
          )
        })}
      </ul>
    </section>
  )

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="max-w-xl mx-auto">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-3xl font-semibold leading-tight">{s.hello} {me?.full_name.split(' ')[0]}</h1>
          <p className="text-sm text-stone-700/70 mt-1">{new Date(day + 'T12:00').toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}{all && ` · ${s.left(todo.length)}`}</p>
        </div>
        <button className="btn-outline shrink-0" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'عربي'}</button>
      </div>

      {me?.teams.length === 0 && <div className="card p-4 mb-4 text-sm">{s.noTeam}</div>}
      {reception && all && <Review tasks={all} lang={lang} onChanged={load} />}
      {reception && <LinenDue lang={lang} />}
      {(kitchen || reception) && guestList}
      {all && todo.length === 0 && me?.teams.length !== 0 && <div className="card mb-4"><Empty>{s.empty}</Empty></div>}

      {[...groups].map(([g, list]) => (
        <section key={g} className="card p-4 mb-4">
          <h2 className="text-xl font-semibold mb-1">{g}</h2>
          {showNotes && notes.filter(n => n.unit_id === list[0].unit_id).map((n, i) => <UnitNotes key={i} n={n} lang={lang} />)}
          <ul className="divide-y divide-sand-200">
            {list.map(t => (
              <li key={taskKey(t)} className="py-3">
                <div className="font-medium">{label(t, lang)}</div>
                <div className="flex flex-wrap gap-2 mt-1">
                  {t.state === 'late' && <span className="badge bg-red-100 text-red-800">{s.late} · {s.since} {fmtDate(t.due)}</span>}
                  {t.photo_required && <span className="badge bg-sand-200 text-stone-700">{s.photo}</span>}
                </div>
                {t.state === 'redo' && <p dir="auto" className="mt-1 text-sm bg-red-100 text-red-800 rounded-lg px-2.5 py-1.5 break-words"><b>{s.redo}:</b> {t.note}</p>}
                <div className="flex gap-2 mt-3">
                  <button className="btn-accent flex-1 !min-h-[48px] !text-base" onClick={() => setOpen({ t, kind: 'done' })}>✓ {s.done}</button>
                  <button className="btn-outline !min-h-[48px]" onClick={() => setOpen({ t, kind: 'problem' })}>{s.problem}</button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <ProblemsPanel problems={problems} lang={lang} onChanged={load} />
      {otherNotes.length > 0 && (
        <section className="card p-4 mb-4">
          <h2 className="text-xl font-semibold mb-1">{s.unitNotes}</h2>
          <ul className="divide-y divide-sand-200 text-sm">{otherNotes.map((n, i) => <li key={i} className="py-2.5 space-y-1"><b>{n.unit_name}</b><UnitNotes n={n} lang={lang} /></li>)}</ul>
        </section>
      )}

      {finished.length > 0 && (
        <details className="card p-4 mb-4 text-sm">
          <summary className="cursor-pointer font-medium">{s.finished} ({finished.length})</summary>
          <ul className="mt-2 space-y-1.5">{finished.map(t => <li key={taskKey(t)}>✓ {(t.unit_name || t.place) && <b>{t.unit_name || (lang === 'ar' && t.place_ar) || t.place}: </b>}{label(t, lang)}{t.answer !== null && `: ${t.answer ? s.yes : s.no}`}
            {needsCheck(t) && <span className={`block text-xs ${t.approved_at ? 'text-emerald-800' : 'text-stone-700/60'}`}>{t.approved_at ? `${s.approvedBy} ${t.approved_by_name}` : s.waitingCheck}</span>}</li>)}</ul>
        </details>
      )}

      {open?.kind === 'done' && <Tick t={open.t} lang={lang} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast(s.saved); load() }} />}
      {open?.kind === 'problem' && <ReportProblem task={open.t} lang={lang} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); load() }} />}
      {meal && <MealForm {...meal} lang={lang} onClose={() => setMeal(null)} onSaved={() => { setMeal(null); toast(s.saved); load() }} />}
      {pay && <Collect {...pay} lang={lang} onClose={() => setPay(null)} onSaved={() => { setPay(null); toast(s.saved); load() }} />}
    </div>
  )
}

function UnitNotes({ n, lang }: { n: UnitNote; lang: Lang }) {
  return (
    <div className="flex flex-wrap gap-1.5 text-sm my-1">
      {n.extra_beds > 0 && <span className="bg-amber-100 text-amber-900 rounded-lg px-2.5 py-1.5 font-medium">{L[lang].extraBeds(n.extra_beds)}</span>}
      {n.note && <span dir="auto" className="bg-sand-100 rounded-lg px-2.5 py-1.5 break-words min-w-0">{n.note}</span>}
    </div>
  )
}

/** "Breakfast served?" Yes is one tap. No asks why. A wrong answer can be changed until the day closes. */
function Meal({ t, lang, onSaved, onAsk }: { t: Task; lang: Lang; onSaved(): void; onAsk(yes: boolean): void }) {
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [edit, setEdit] = useState(false)
  if (isDone(t) && !edit) return (
    <div className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-1 ${t.answer ? 'bg-emerald-50 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
      <span className="min-w-0 break-words">{t.answer ? `✓ ${s.served}` : s.notServed}{t.note && `: ${t.note}`}</span><button className="underline text-xs min-h-[36px] shrink-0" onClick={() => setEdit(true)}>{s.change}</button>
    </div>
  )
  const yes = () => who.shared || t.photo_required ? onAsk(true) : run(() => api.completeTask(t, { note: '', level: null, photo: null, name: '', answer: true }), () => { setEdit(false); onSaved() })
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="flex-1 font-medium">{label(t, lang)}{lang === 'ar' ? '؟' : '?'}</span>
      <button className="btn-accent !min-h-[44px]" disabled={busy} onClick={yes}>{s.yes}</button>
      <button className="btn-outline !min-h-[44px]" disabled={busy} onClick={() => { setEdit(false); onAsk(false) }}>{s.no}</button>
    </div>
  )
}

function MealForm({ t, yes, lang, onClose, onSaved }: { t: Task; yes: boolean; lang: Lang; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (yes && t.photo_required && !photo) return toast(s.needPhoto, 'err')
    run(() => api.completeTask(t, { note, level: null, photo, name: who.name, answer: yes }), onSaved)
  }
  return (
    <Modal title={`${t.unit_name}: ${yes ? s.served : s.notServed}`} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {who.field(lang)}
        {yes && t.photo_required && <PhotoInput photo={photo} onPhoto={setPhoto} must lang={lang} />}
        <label className="block"><span className="label">{yes ? s.note : s.whyNotServed}</span><input className="input" dir="auto" maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function Tick({ t, lang, onClose, onSaved }: { t: Task; lang: Lang; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [level, setLevel] = useState('')
  const [note, setNote] = useState('')
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const n = level.trim() === '' ? null : Number(level)
    if (who.missing) return toast(s.needName, 'err')
    if (t.photo_required && !photo) return toast(s.needPhoto, 'err')
    if (t.asks_level && (n === null || !Number.isInteger(n) || n < 0 || n > 100)) return toast(s.needLevel, 'err')
    run(() => api.completeTask(t, { note, level: t.asks_level ? n : null, photo, name: who.name }), onSaved)
  }
  return (
    <Modal title={s.markDone} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        <p className="font-medium">{t.unit_name && `${t.unit_name}: `}{label(t, lang)}</p>
        {who.field(lang)}
        <PhotoInput photo={photo} onPhoto={setPhoto} must={t.photo_required} lang={lang} />
        {t.asks_level && <label className="block"><span className="label">{s.level}</span><input className="input" type="number" inputMode="numeric" min={0} max={100} value={level} onChange={e => setLevel(e.target.value)} /></label>}
        <label className="block"><span className="label">{s.note}</span><textarea className="input" dir="auto" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}

function Collect({ id, unit, g, lang, onClose, onSaved }: { id: string; unit: string; g: ReceptionGuest; lang: Lang; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const left = Math.round((g.remaining - g.waiting) * 100) / 100
  const [amount, setAmount] = useState(String(left))
  const [note, setNote] = useState('')
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(amount)
    if (who.missing) return toast(s.needName, 'err')
    if (!(n > 0) || n > left) return toast(s.badAmount, 'err')
    run(() => api.reportCollected(id, n, note, who.name), onSaved)
  }
  return (
    <Modal title={s.takeMoney} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        <p className="font-medium">{unit}: {g.guest_name}</p>
        {who.field(lang)}
        <label className="block"><span className="label">{s.amount} ({g.currency})</span><input className="input" type="number" inputMode="decimal" step="0.01" min={0} max={left} value={amount} onChange={e => setAmount(e.target.value)} /></label>
        <label className="block"><span className="label">{s.note}</span><input className="input" dir="auto" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
        <p className="text-sm text-stone-700/70">{s.moneyHint}</p>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}
