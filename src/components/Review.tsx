import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, TEAM_NAME, type Lang } from '../lib/lang'
import type { Task } from '../lib/types'
import { fmtDate, fmtDateTime, resortToday } from '../lib/util'
import { taskKey, waitingWork, type Work } from '../lib/work'
import { Modal } from './ui'
import { Box, Reason, TaskPhoto, useAction, useStaffName } from './TaskBits'

const name = (t: Task, lang: Lang) => t.unit_name || (lang === 'ar' && t.place_ar) || t.place || (lang === 'ar' && t.title_ar) || t.title
const title = (t: Task, lang: Lang) => (lang === 'ar' && t.title_ar) || t.title

/** Second check of finished cleaning and maintenance. One approval is enough: reception, manager or admin. */
export default function Review({ tasks, lang, onChanged }: { tasks: Task[]; lang: Lang; onChanged(): void }) {
  const s = L[lang]
  const [open, setOpen] = useState<string | null>(null)
  const list = waitingWork(tasks)
  const cur = list.find(w => w.key === open)
  if (!list.length) return null
  return (
    <Box title={`${s.toCheck} (${list.length})`} hint={s.toCheckHint} tone="!border-clay-500/50">
      <ul className="divide-y divide-sand-200 mt-1">{list.map(w => (
        <li key={w.key} className="py-2.5 flex items-center justify-between gap-3">
          <div className="text-sm min-w-0"><b>{name(w.first, lang)}</b><span className="block text-xs text-stone-700/60">{TEAM_NAME[lang][w.first.team]} · {[...new Set(w.tasks.map(t => t.done_by_name))].join(', ')}{w.first.due !== resortToday() && ` · ${fmtDate(w.first.due)}`}</span></div>
          <button className="btn-accent shrink-0" onClick={() => setOpen(w.key)}>{s.check}</button>
        </li>
      ))}</ul>
      {cur && <Check w={cur} lang={lang} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); onChanged() }} />}
    </Box>
  )
}

function Check({ w, lang, onClose, onChanged }: { w: Work; lang: Lang; onClose(): void; onChanged(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  // Someone in two teams can't approve their own work. The database refuses it too.
  const own = me?.role === 'staff' && w.tasks.some(t => t.done_by_me && !t.approved_at)
  const who = useStaffName()
  const { busy, run } = useAction()
  const [bad, setBad] = useState<string | null>(null)
  const go = (f: () => Promise<void>, msg: string) => who.missing ? toast(s.needName, 'err') : run(f, () => { toast(msg); onChanged() })
  return (
    <Modal title={name(w.first, lang)} onClose={onClose}>
      <div className="space-y-4">
        {who.field(lang)}
        <ul className="divide-y divide-sand-200">{w.tasks.map(t => (
          <li key={taskKey(t)} className="py-3 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="text-sm"><div className="font-medium">{title(t, lang)}{t.level !== null && ` · ${t.level}%`}</div><div className="text-xs text-stone-700/60">{s.doneBy} {t.done_by_name}, {t.done_at && fmtDateTime(t.done_at)}</div></div>
              {!t.approved_at && bad !== taskKey(t) && <button className="btn-outline !px-3 shrink-0" onClick={() => setBad(taskKey(t))}>{s.notGood}</button>}
            </div>
            {t.note && <p dir="auto" className="text-sm bg-sand-100 rounded-xl p-2.5 break-words">{t.note}</p>}
            <TaskPhoto path={t.photo_path} lang={lang} />
            {bad === taskKey(t) && <Reason label={s.whyNot} send={s.sendBack} busy={busy} lang={lang} onCancel={() => setBad(null)} onSend={r => go(() => api.sendBack(t, r, who.name), s.sentBack)} />}
          </li>
        ))}</ul>
        {!bad && own && <p className="rounded-xl bg-amber-100 text-amber-900 p-3 text-sm">{s.ownWork}</p>}
        {!bad && !own && <button className="btn-primary w-full !min-h-[52px] !text-base" disabled={busy} onClick={() => go(() => api.approveWork(w.first, who.name), s.approved)}>✓ {s.approve}</button>}
      </div>
    </Modal>
  )
}
