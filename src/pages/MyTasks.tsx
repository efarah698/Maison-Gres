import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, setLang, TEAM_NAME, useLang, type Lang } from '../lib/lang'
import { shrinkPhoto } from '../lib/photo'
import type { Availability, Task } from '../lib/types'
import { addDays, errMsg, fmtDate, resortDay, resortToday } from '../lib/util'
import { Empty, Modal } from '../components/ui'

const NAME_KEY = 'mg-staff-name'
const id = (t: Task) => `${t.template_id}|${t.unit_id}|${t.due}`
const label = (t: Task, lang: Lang) => (lang === 'ar' && t.title_ar) || t.title

/** What a staff member sees: their own checklist, big buttons, Arabic or English. */
export default function MyTasks() {
  const { me, units, toast } = useApp()
  const [lang] = useLang()
  const s = L[lang]
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [stays, setStays] = useState<Availability[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const reception = !!me?.teams.includes('reception')
  const [open, setOpen] = useState<{ t: Task; kind: 'done' | 'problem' } | null>(null)
  const day = resortToday()

  const load = useCallback(() => {
    const d = resortToday()
    api.listTasks(addDays(d, -6), d).then(setTasks).catch(e => toast(errMsg(e), 'err'))
    api.availability(d, d).then(setStays).catch(() => {})
    if (reception) api.guestNames().then(setNames).catch(e => toast(errMsg(e), 'err'))
  }, [toast, reception])
  useEffect(() => {
    load()
    const again = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', again)
    return () => document.removeEventListener('visibilitychange', again)
  }, [load])

  const todo = (tasks ?? []).filter(t => t.state === 'todo' || t.state === 'late' || (t.state === 'problem' && t.due === day))
    .sort((a, b) => (a.unit_id ?? 0) - (b.unit_id ?? 0) || a.due.localeCompare(b.due) || a.sort - b.sort)
  const left = todo.filter(t => t.state !== 'problem').length
  const finished = (tasks ?? []).filter(t => (t.state === 'done' && t.due === day) || (t.state === 'done_late' && resortDay(new Date(t.done_at!)) === day))
  const groups = new Map<string, Task[]>()
  for (const t of todo) { const g = t.unit_id === null ? TEAM_NAME[lang][t.team] : t.unit_name || `Unit ${t.unit_id}`; groups.set(g, [...(groups.get(g) ?? []), t]) }
  const guests = stays.filter(r => r.status === 'confirmed' && r.check_in <= day && day <= r.check_out).sort((a, b) => a.unit_id - b.unit_id)

  // Breakfast is for guests who slept here last night: departures count, today's arrivals don't
  const kitchen = !!me?.teams.includes('kitchen')
  const fed = guests.filter(r => r.breakfast && r.check_in < day)
  const fedTomorrow = guests.filter(r => r.breakfast && r.check_out > day)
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
            {guests.map(r => (
              <li key={r.id} className="py-2.5">
                <div className="flex justify-between gap-3"><b>{units.find(u => u.id === r.unit_id)?.name || `Unit ${r.unit_id}`}</b>
                  <span>{r.check_in === day ? s.arriving : r.check_out === day ? s.leaving : s.staying} · {s.guests(r.guests)}{r.breakfast ? ` · ${s.breakfast}` : kitchen ? ` · ${s.noBreakfast}` : ''}</span></div>
                {names[r.id] && <p dir="auto" className="font-medium break-words">{names[r.id]}</p>}
                {r.staff_note && <p dir="auto" className="mt-1 text-stone-700/80 break-words">{r.staff_note}</p>}
              </li>
            ))}
          </ul>
        </section>
  )

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="max-w-xl mx-auto">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h1 className="text-3xl font-semibold leading-tight">{s.hello} {me?.full_name.split(' ')[0]}</h1>
          <p className="text-sm text-stone-700/70 mt-1">{new Date(day + 'T12:00').toLocaleDateString(lang === 'ar' ? 'ar-LB' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}{tasks && ` · ${s.left(left)}`}</p>
        </div>
        <button className="btn-outline shrink-0" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'عربي'}</button>
      </div>

      {me?.teams.length === 0 && <div className="card p-4 mb-4 text-sm">{s.noTeam}</div>}
      {(kitchen || reception) && guestList}
      {tasks && todo.length === 0 && me?.teams.length !== 0 && <div className="card mb-4"><Empty>{s.empty}</Empty></div>}

      {[...groups].map(([g, list]) => (
        <section key={g} className="card p-4 mb-4">
          <h2 className="text-xl font-semibold mb-1">{g}</h2>
          <ul className="divide-y divide-sand-200">
            {list.map(t => (
              <li key={id(t)} className="py-3">
                <div className="font-medium">{label(t, lang)}</div>
                <div className="flex flex-wrap gap-2 mt-1">
                  {t.state === 'late' && <span className="badge bg-red-100 text-red-800">{s.late} · {s.since} {fmtDate(t.due)}</span>}
                  {t.state === 'problem' && <span className="badge bg-amber-100 text-amber-900">{s.problem}: {t.note}</span>}
                  {t.photo_required && <span className="badge bg-sand-200 text-stone-700">{s.photo}</span>}
                </div>
                <div className="flex gap-2 mt-3">
                  <button className="btn-accent flex-1 !min-h-[48px] !text-base" onClick={() => setOpen({ t, kind: 'done' })}>✓ {s.done}</button>
                  {t.state !== 'problem' && <button className="btn-outline !min-h-[48px]" onClick={() => setOpen({ t, kind: 'problem' })}>{s.problem}</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {!kitchen && !reception && guestList}

      {finished.length > 0 && (
        <details className="card p-4 mb-4 text-sm">
          <summary className="cursor-pointer font-medium">{s.finished} ({finished.length})</summary>
          <ul className="mt-2 space-y-1.5">{finished.map(t => <li key={id(t)}>✓ {t.unit_name && <b>{t.unit_name}: </b>}{label(t, lang)}</li>)}</ul>
        </details>
      )}

      {open && <Report {...open} lang={lang} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); toast(s.saved); load() }} />}
    </div>
  )
}

function Report({ t, kind, lang, onClose, onSaved }: { t: Task; kind: 'done' | 'problem'; lang: Lang; onClose(): void; onSaved(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [level, setLevel] = useState('')
  const [note, setNote] = useState('')
  const [name, setName] = useState(() => { try { return localStorage.getItem(NAME_KEY) ?? '' } catch { return '' } })
  const [busy, setBusy] = useState(false)
  const done = kind === 'done'
  const must = done && t.photo_required

  async function pick(f?: File) {
    if (!f) return
    setBusy(true)
    try { const blob = await shrinkPhoto(f); if (photo) URL.revokeObjectURL(photo.url); setPhoto({ blob, url: URL.createObjectURL(blob) }) }
    catch { toast(s.badPhoto, 'err') } finally { setBusy(false) }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault()
    const n = level.trim() === '' ? null : Number(level)
    if (me?.shared_login && !name.trim()) return toast(s.needName, 'err')
    if (must && !photo) return toast(s.needPhoto, 'err')
    if (done && t.asks_level && (n === null || !Number.isInteger(n) || n < 0 || n > 100)) return toast(s.needLevel, 'err')
    if (!done && !note.trim()) return toast(s.needNote, 'err')
    setBusy(true)
    try {
      if (me?.shared_login) try { localStorage.setItem(NAME_KEY, name.trim()) } catch { /* private mode */ }
      await api.completeTask(t, { status: kind, note, level: done && t.asks_level ? n : null, photo: photo?.blob ?? null, name: me?.shared_login ? name.trim() : '' })
      onSaved()
    } catch (err) { toast(errMsg(err), 'err'); setBusy(false) }
  }
  return (
    <Modal title={done ? s.markDone : s.report} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        <p className="font-medium">{t.unit_name && `${t.unit_name}: `}{label(t, lang)}</p>
        {me?.shared_login && <label className="block"><span className="label">{s.yourName}</span><input className="input" maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>}
        {photo && <img src={photo.url} alt="" className="w-full max-h-64 object-contain rounded-xl bg-sand-100" />}
        <label className={`${must && !photo ? 'btn-accent' : 'btn-outline'} w-full cursor-pointer`}>
          {photo ? s.retake : must ? s.takePhoto : s.addPhoto}
          <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => pick(e.target.files?.[0])} />
        </label>
        {done && t.asks_level && <label className="block"><span className="label">{s.level}</span><input className="input" type="number" inputMode="numeric" min={0} max={100} value={level} onChange={e => setLevel(e.target.value)} /></label>}
        <label className="block"><span className="label">{done ? s.note : s.whatsWrong}</span><textarea className="input" dir="auto" rows={done ? 2 : 3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}
