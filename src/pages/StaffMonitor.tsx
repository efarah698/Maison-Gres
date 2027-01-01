import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { can, TEAM_LABEL, TEAMS, type Problem, type Task, type TaskState } from '../lib/types'
import { addDays, errMsg, fmtDate, fmtDateTime, resortDay, resortToday } from '../lib/util'
import { groupWork, isDone, needsCheck, taskKey } from '../lib/work'
import { Empty, Modal, PageHeader, Stat } from '../components/ui'
import Collections from '../components/Collections'
import { ProblemsPanel } from '../components/Problems'
import Review from '../components/Review'
import { Reason, TaskPhoto, useAction } from '../components/TaskBits'
import TaskTemplates from '../components/TaskTemplates'

const STATE: Record<TaskState, { label: string; badge: string }> = {
  todo: { label: 'Not done yet', badge: 'bg-sand-200 text-stone-700' },
  late: { label: 'Late', badge: 'bg-red-100 text-red-800' },
  missed: { label: 'Missed', badge: 'bg-red-600 text-white' },
  done: { label: 'Done', badge: 'bg-emerald-100 text-emerald-800' },
  done_late: { label: 'Done late', badge: 'bg-amber-100 text-amber-900' },
  redo: { label: 'Sent back', badge: 'bg-amber-400 text-stone-900' },
}
const look = (t: Task) => t.answer === null ? STATE[t.state] : t.answer ? { label: 'Served', badge: STATE.done.badge } : { label: 'Not served', badge: STATE.late.badge }
const key = taskKey
const HISTORY = 30

/** Remote control room: what staff did today, what is late or missed, by whom and when. */
export default function StaffMonitor() {
  const { me, toast, bump } = useApp()
  const edit = can(me?.role, 'edit')
  const now = resortToday()
  const [tab, setTab] = useState<'day' | 'setup'>('day')
  const [day, setDay] = useState(now)
  const [rows, setRows] = useState<Task[] | null>(null)
  const [open, setOpen] = useState<Task | null>(null)
  const [minimums, setMinimums] = useState<Record<number, number>>({}) // % per task, for the mezout and water tiles
  const [problems, setProblems] = useState<Problem[]>([])

  const load = useCallback(() => {
    const d = resortToday()
    api.listProblems().then(setProblems).catch(e => toast(errMsg(e), 'err'))
    api.listTaskTemplates().then(l => setMinimums(Object.fromEntries(l.map(t => [t.id, t.low_level])))).catch(e => toast(errMsg(e), 'err'))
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
  // Late and sent-back work stays here until it is done or closed. Missed: yesterday's, so it is seen once.
  const attention = all.filter(t => t.state === 'redo' || t.state === 'late' || (t.answer === false && t.due === now) || (t.state === 'missed' && t.due === addDays(now, -1)))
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
        {edit && <Collections onChanged={() => { bump(); load() }} />}
        {edit && <Review tasks={all} lang="en" onChanged={load} />}
        <ProblemsPanel problems={problems} lang="en" onChanged={load} />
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
          <Stat label={day === now ? 'Not done yet' : 'Not done'} value={today.filter(t => ['todo', 'late', 'missed', 'redo'].includes(t.state)).length} />
          <Stat label="Waiting for approval" value={groupWork(today).filter(w => w.finished && !w.approved).length} />
          {levels.map(({ id, title, read: [a, b] }) => <Stat key={id} label={title} value={a ? `${a.level}%` : '–'} alert={!!a && minimums[id] > 0 && a.level! <= minimums[id]} hint={a ? `${minimums[id] > 0 && a.level! <= minimums[id] ? `Low, minimum ${minimums[id]}%. ` : ''}${fmtDate(a.due)}${b ? `, was ${b.level}% on ${fmtDate(b.due)}` : ''}` : 'No reading yet'} />)}
        </div>

        <div className="grid md:grid-cols-2 gap-4 items-start mb-5">
          {TEAMS.map(team => {
            const list = today.filter(t => t.team === team)
            // One block per unit or place; general tasks come last, without a heading
            const blocks = [...new Set(list.map(t => t.unit_name || t.place))].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b, 'en', { numeric: true }))
            return (
              <section key={team} className="card p-4">
                <div className="flex items-baseline justify-between gap-3"><h2 className="text-xl font-semibold">{TEAM_LABEL[team]}</h2><span className="text-sm tabular-nums">{list.filter(isDone).length} / {list.length}</span></div>
                {list.length === 0 && <p className="text-sm text-stone-700/60 mt-1">Nothing due this day.</p>}
                {blocks.map(u => {
                  const mine = list.filter(t => (t.unit_name || t.place) === u)
                  return (
                    <div key={u} className="mt-2">
                      {u && <div className="flex justify-between text-sm font-medium bg-sand-100 rounded-lg px-2.5 py-1.5"><span>{u}</span><span>{mine.every(t => t.approved_at) ? '✓ Approved' : mine.every(isDone) ? (needsCheck(mine[0]) ? 'To approve' : '✓ Finished') : `${mine.filter(isDone).length} / ${mine.length}`}</span></div>}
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
            <thead><tr>{['Team', 'On time', 'Late', 'Missed', 'Sent back'].map(h => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody>{TEAMS.map(team => {
              const l = week.filter(t => t.team === team), n = (s: TaskState[]) => l.filter(t => s.includes(t.state)).length
              return <tr key={team}><td className="td font-medium">{TEAM_LABEL[team]}</td><td className="td tabular-nums">{l.length ? `${Math.round(n(['done']) / l.length * 100)}% (${n(['done'])} of ${l.length})` : '–'}</td>
                <td className="td tabular-nums">{n(['late', 'done_late'])}</td><td className="td tabular-nums">{n(['missed'])}</td><td className="td tabular-nums">{n(['redo'])}</td></tr>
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
        <span className="text-sm min-w-0">{withDay && <b>{t.unit_name || t.place || TEAM_LABEL[t.team]}: </b>}{t.title}{t.level !== null && ` · ${t.level}%`}{t.photo_path && ' 📷'}
          <span className="block text-xs text-stone-700/60 break-words">{withDay && `Due ${fmtDate(t.due)}`}{withDay && t.done_at && ' · '}{t.done_at && `${t.done_by_name}, ${fmtDateTime(t.done_at)}`}{t.approved_at && ` · approved by ${t.approved_by_name}`}{t.note && ` · ${t.note}`}</span></span>
        <span className={`badge shrink-0 ${look(t).badge}`}>{look(t).label}</span>
      </button>
    </li>
  )
}

function Detail({ t, edit, onClose, onChanged }: { t: Task; edit: boolean; onClose(): void; onChanged(): void }) {
  const { toast } = useApp()
  const { busy, run } = useAction()
  const [bad, setBad] = useState(false)
  return (
    <Modal title={t.unit_name || t.place || TEAM_LABEL[t.team]} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between gap-3"><p className="font-medium text-base">{t.title}</p><span className={`badge shrink-0 ${look(t).badge}`}>{look(t).label}</span></div>
        <p>Due {fmtDate(t.due, { weekday: 'long', day: 'numeric', month: 'long' })}{t.done_at && <><br />Done by <b>{t.done_by_name}</b>, {fmtDateTime(t.done_at)}</>}{t.approved_at && <><br />Approved by <b>{t.approved_by_name}</b>, {fmtDateTime(t.approved_at)}</>}</p>
        {t.level !== null && <p>Level: <b>{t.level}%</b></p>}
        {t.note && <p dir="auto" className="bg-sand-100 rounded-xl p-3 whitespace-pre-wrap break-words">{t.note}</p>}
        <TaskPhoto path={t.photo_path} lang="en" />
        {edit && isDone(t) && t.answer === null && (bad ? <Reason label="What is not good?" send="Send back to the team" busy={busy} lang="en" onCancel={() => setBad(false)} onSend={r => run(() => api.sendBack(t, r, ''), () => { toast('Sent back'); onChanged() })} />
          : <button className="btn-outline" onClick={() => setBad(true)}>Not good, send back</button>)}
      </div>
    </Modal>
  )
}
