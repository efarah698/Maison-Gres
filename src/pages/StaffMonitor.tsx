import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { can, TEAM_LABEL, TEAMS, type Task, type TaskState } from '../lib/types'
import { addDays, errMsg, fmtDate, fmtDateTime, resortDay, resortToday } from '../lib/util'
import { Empty, Modal, PageHeader, Stat } from '../components/ui'
import TaskTemplates from '../components/TaskTemplates'

const STATE: Record<TaskState, { label: string; badge: string }> = {
  todo: { label: 'Not done yet', badge: 'bg-sand-200 text-stone-700' },
  late: { label: 'Late', badge: 'bg-red-100 text-red-800' },
  missed: { label: 'Missed', badge: 'bg-red-600 text-white' },
  done: { label: 'Done', badge: 'bg-emerald-100 text-emerald-800' },
  done_late: { label: 'Done late', badge: 'bg-amber-100 text-amber-900' },
  problem: { label: 'Problem', badge: 'bg-amber-400 text-stone-900' },
}
const isDone = (t: Task) => t.state === 'done' || t.state === 'done_late'
const key = (t: Task) => `${t.template_id}|${t.unit_id}|${t.due}`
const HISTORY = 30

/** Remote control room: what staff did today, what is late or missed, by whom and when. */
export default function StaffMonitor() {
  const { me, toast } = useApp()
  const edit = can(me?.role, 'edit')
  const now = resortToday()
  const [tab, setTab] = useState<'day' | 'setup'>('day')
  const [day, setDay] = useState(now)
  const [rows, setRows] = useState<Task[] | null>(null)
  const [open, setOpen] = useState<Task | null>(null)

  const load = useCallback(() => {
    const d = resortToday()
    return api.listTasks(addDays(d, -HISTORY), d).then(setRows).catch(e => toast(errMsg(e), 'err'))
  }, [toast])
  useEffect(() => {
    load()
    const tick = setInterval(() => { if (document.visibilityState === 'visible') load() }, 60000)
    const again = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', again)
    return () => { clearInterval(tick); document.removeEventListener('visibilitychange', again) }
  }, [load])
  useEffect(() => { if (edit) api.cleanTaskPhotos().catch(() => {}) }, [edit])

  const all = rows ?? []
  // Overdue work counts on the day it was due and also shows on the day it was finally done
  const today = all.filter(t => t.due === day || (t.state === 'done_late' && resortDay(new Date(t.done_at!)) === day))
  const done = today.filter(isDone).length
  // Problems stay here until someone solves them, late work until it is done or closed. Missed: yesterday's, so it is seen once.
  const attention = all.filter(t => t.state === 'problem' || t.state === 'late' || (t.state === 'missed' && t.due === addDays(now, -1)))
  const week = all.filter(t => t.due > addDays(now, -8) && t.due < now)
  // One tile per task that asks for a level (mezout, water tank), newest reading first
  const levels = [...new Set(all.filter(t => t.asks_level || t.level !== null).map(t => t.template_id))].sort((a, b) => a - b)
    .map(id => { const l = all.filter(t => t.template_id === id); return { id, title: l[0].title.replace(/\s*\(.*\)$/, ''), read: l.filter(t => t.level !== null) } })

  return (
    <div>
      <PageHeader title="Staff" sub="What was done, by whom and when. Refreshes every minute." />
      {edit && (
        <div className="flex gap-1 mb-4">
          {([['day', 'Monitoring'], ['setup', 'Checklists']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-full text-sm ${tab === k ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{l}</button>)}
        </div>
      )}
      {tab === 'setup' ? <TaskTemplates onSaved={load} /> : rows === null ? <Empty>Loading…</Empty> : <>
        {attention.length > 0 && (
          <section className="card p-4 mb-5 !border-red-200">
            <h2 className="text-xl font-semibold mb-1">Needs your attention ({attention.length})</h2>
            <ul className="divide-y divide-sand-200">{attention.map(t => <Row key={key(t)} t={t} withDay onOpen={setOpen} />)}</ul>
          </section>
        )}

        <div className="flex flex-wrap items-center gap-1 mb-3">
          <button className="btn-ghost !px-3" aria-label="Previous day" disabled={day <= addDays(now, -HISTORY)} onClick={() => setDay(addDays(day, -1))}>‹</button>
          <b className="text-sm min-w-[8.5rem] text-center">{day === now ? 'Today, ' : ''}{fmtDate(day, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
          <button className="btn-ghost !px-3" aria-label="Next day" disabled={day >= now} onClick={() => setDay(addDays(day, 1))}>›</button>
          {day !== now && <button className="btn-ghost" onClick={() => setDay(now)}>Today</button>}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
          <Stat label="Done" value={`${done} / ${today.length}`} />
          <Stat label={day === now ? 'Not done yet' : 'Not done'} value={today.filter(t => ['todo', 'late', 'missed'].includes(t.state)).length} />
          <Stat label="Problems" value={today.filter(t => t.state === 'problem').length} />
          {levels.map(({ id, title, read: [a, b] }) => <Stat key={id} label={title} value={a ? `${a.level}%` : '–'} hint={a ? `${fmtDate(a.due)}${b ? `, was ${b.level}% on ${fmtDate(b.due)}` : ''}` : 'No reading yet'} />)}
        </div>

        <div className="grid md:grid-cols-2 gap-4 items-start mb-5">
          {TEAMS.map(team => {
            const list = today.filter(t => t.team === team)
            const units = [...new Set(list.map(t => t.unit_id))].sort((a, b) => (a ?? 0) - (b ?? 0))
            return (
              <section key={team} className="card p-4">
                <div className="flex items-baseline justify-between gap-3"><h2 className="text-xl font-semibold">{TEAM_LABEL[team]}</h2><span className="text-sm tabular-nums">{list.filter(isDone).length} / {list.length}</span></div>
                {list.length === 0 && <p className="text-sm text-stone-700/60 mt-1">Nothing due this day.</p>}
                {units.map(u => {
                  const mine = list.filter(t => t.unit_id === u)
                  return (
                    <div key={u ?? 0} className="mt-2">
                      {u !== null && <div className="flex justify-between text-sm font-medium bg-sand-100 rounded-lg px-2.5 py-1.5"><span>{mine[0].unit_name}</span><span>{mine.every(isDone) ? '✓ Finished' : `${mine.filter(isDone).length} / ${mine.length}`}</span></div>}
                      <ul className="divide-y divide-sand-200">{mine.map(t => <Row key={key(t)} t={t} withDay={t.due !== day} onOpen={setOpen} />)}</ul>
                    </div>
                  )
                })}
              </section>
            )
          })}
        </div>

        <section className="card p-4 overflow-x-auto">
          <h2 className="text-xl font-semibold">Last 7 days</h2>
          <table className="w-full text-sm mt-2">
            <thead><tr>{['Team', 'On time', 'Late', 'Missed', 'Problems'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{TEAMS.map(team => {
              const l = week.filter(t => t.team === team), n = (s: TaskState[]) => l.filter(t => s.includes(t.state)).length
              return <tr key={team}><td className="td font-medium">{TEAM_LABEL[team]}</td><td className="td tabular-nums">{l.length ? `${Math.round(n(['done']) / l.length * 100)}% (${n(['done'])} of ${l.length})` : '–'}</td>
                <td className="td tabular-nums">{n(['late', 'done_late'])}</td><td className="td tabular-nums">{n(['missed'])}</td><td className="td tabular-nums">{n(['problem'])}</td></tr>
            })}</tbody>
          </table>
        </section>
      </>}
      {open && <Detail t={open} edit={edit} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); load() }} />}
    </div>
  )
}

function Row({ t, withDay, onOpen }: { t: Task; withDay?: boolean; onOpen(t: Task): void }) {
  return (
    <li>
      <button className="w-full flex items-center justify-between gap-3 py-2.5 text-left min-h-[48px]" onClick={() => onOpen(t)}>
        <span className="text-sm min-w-0">{withDay && <b>{t.unit_name || TEAM_LABEL[t.team]}: </b>}{t.title}{t.level !== null && ` · ${t.level}%`}{t.photo_path && ' 📷'}
          <span className="block text-xs text-stone-700/60 break-words">{withDay && `Due ${fmtDate(t.due)}`}{withDay && t.done_at && ' · '}{t.done_at && `${t.done_by_name}, ${fmtDateTime(t.done_at)}`}{t.note && ` · ${t.note}`}</span></span>
        <span className={`badge shrink-0 ${STATE[t.state].badge}`}>{STATE[t.state].label}</span>
      </button>
    </li>
  )
}

function Detail({ t, edit, onClose, onChanged }: { t: Task; edit: boolean; onClose(): void; onChanged(): void }) {
  const { toast } = useApp()
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (t.photo_path) api.taskPhotoUrl(t.photo_path).then(setUrl).catch(() => setUrl(null)) }, [t.photo_path])
  const act = async (f: () => Promise<void>, msg: string) => { setBusy(true); try { await f(); toast(msg); onChanged() } catch (e) { toast(errMsg(e), 'err'); setBusy(false) } }
  return (
    <Modal title={t.unit_name || TEAM_LABEL[t.team]} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between gap-3"><p className="font-medium text-base">{t.title}</p><span className={`badge shrink-0 ${STATE[t.state].badge}`}>{STATE[t.state].label}</span></div>
        <p>Due {fmtDate(t.due, { weekday: 'long', day: 'numeric', month: 'long' })}{t.done_at && <><br />{t.state === 'problem' ? 'Reported' : 'Done'} by <b>{t.done_by_name}</b>, {fmtDateTime(t.done_at)}</>}</p>
        {t.level !== null && <p>Level: <b>{t.level}%</b></p>}
        {t.note && <p dir="auto" className="bg-sand-100 rounded-xl p-3 whitespace-pre-wrap break-words">{t.note}</p>}
        {t.photo_path && (url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={`Photo: ${t.title}`} className="w-full rounded-xl" /></a> : <p className="text-stone-700/60">{url === undefined ? 'Loading photo…' : 'The photo is no longer available. Photos are kept for 90 days.'}</p>)}
        {edit && t.done_at && (
          <div className="flex flex-wrap gap-2">
            {t.state === 'problem' && <button className="btn-primary" disabled={busy} onClick={() => act(() => api.completeTask(t, { status: 'done', note: '', level: null, photo: null, name: '' }), 'Marked as solved')}>Mark as solved</button>}
            {isDone(t) && <button className="btn-outline" disabled={busy} onClick={() => confirm('Remove this tick? The task goes back to not done.') && act(() => api.reopenTask(t), 'Tick removed')}>Not good, remove the tick</button>}
          </div>
        )}
      </div>
    </Modal>
  )
}
