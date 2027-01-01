import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { can, type Problem, type Task } from '../lib/types'
import { fmtDateTime } from '../lib/util'
import { Modal } from './ui'
import { Box, PhotoInput, Reason, TaskPhoto, useAction, useStaffName } from './TaskBits'

const BADGE = { open: 'bg-red-100 text-red-800', solved: 'bg-amber-100 text-amber-900', confirmed: 'bg-emerald-100 text-emerald-800' }
const state = (p: Problem, lang: Lang) => ({ open: L[lang].open, solved: L[lang].solved, confirmed: L[lang].fixed })[p.status]

/** Problems: reported by anyone, solved by maintenance, checked by reception or the manager. Nothing is ever deleted. */
export function ProblemsPanel({ problems, lang, history, onChanged }: { problems: Problem[]; lang: Lang; history?: boolean; onChanged(): void }) {
  const { me } = useApp()
  const s = L[lang]
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const list = history ? problems : problems.filter(p => p.status !== 'confirmed')
  const cur = problems.find(p => p.id === open)
  const canReport = me?.role === 'staff' || can(me?.role, 'edit')
  return (
    <Box title={history ? 'History' : `${s.problems}${list.length ? ` (${list.length})` : ''}`} action={canReport && !history && <button className="btn-outline" onClick={() => setAdding(true)}>+ {s.newProblem}</button>}>
      {list.length === 0 && <p className="text-sm text-stone-700/60 mt-2">{history ? 'No problems reported in this period.' : s.noProblems}</p>}
      <ul className="divide-y divide-sand-200">{list.map(p => (
        <li key={p.id}><button className="w-full flex items-center justify-between gap-3 py-2.5 min-h-[48px] text-start" onClick={() => setOpen(p.id)}>
          <span className="text-sm min-w-0"><b>{p.unit_name || p.place || s.site}: </b><span dir="auto" className="break-words">{p.description}</span>
            <span className="block text-xs text-stone-700/60">{p.reported_by_name}, {fmtDateTime(p.created_at)}{history && p.solved_at && ` · ${s.solvedBy} ${p.solved_by_name}, ${fmtDateTime(p.solved_at)}`}{p.status === 'open' && p.reopened > 0 && ` · ${s.stillOpen}`}</span></span>
          <span className={`badge shrink-0 ${BADGE[p.status]}`}>{state(p, lang)}</span>
        </button></li>
      ))}</ul>
      {cur && <Detail p={cur} lang={lang} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); onChanged() }} />}
      {adding && <ReportProblem lang={lang} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); onChanged() }} />}
    </Box>
  )
}

function Detail({ p, lang, onClose, onChanged }: { p: Problem; lang: Lang; onClose(): void; onChanged(): void }) {
  const { me, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [note, setNote] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [bad, setBad] = useState(false)
  const boss = can(me?.role, 'edit'), team = me?.teams ?? []
  const solve = p.status === 'open' && (boss || team.includes('maintenance') || (me?.role === 'staff' && p.mine))
  const check = p.status === 'solved' && (boss || (team.includes('reception') && !p.solved_by_me))
  const go = (f: () => Promise<void>) => who.missing ? toast(s.needName, 'err') : run(f, () => { toast(s.saved); onChanged() })
  return (
    <Modal title={p.unit_name || p.place || s.site} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between gap-3"><p dir="auto" className="text-base font-medium break-words min-w-0">{p.description}</p><span className={`badge shrink-0 ${BADGE[p.status]}`}>{state(p, lang)}</span></div>
        {p.task && <p className="text-stone-700/70">{p.task}</p>}
        <ul className="space-y-1">
          <li>{s.reportedBy} <b>{p.reported_by_name}</b>, {fmtDateTime(p.created_at)}</li>
          {p.reopen_note && <li dir="auto" className="text-red-700">{s.stillOpen}: {p.reopen_note}</li>}
          {p.solved_at && <li>{s.solvedBy} <b>{p.solved_by_name}</b>, {fmtDateTime(p.solved_at)}{p.solved_note && `: ${p.solved_note}`}</li>}
          {p.confirmed_at && <li>{s.checkedBy} <b>{p.confirmed_by_name}</b>, {fmtDateTime(p.confirmed_at)}</li>}
        </ul>
        <TaskPhoto path={p.photo_path} lang={lang} /><TaskPhoto path={p.solved_photo_path} lang={lang} />
        {(solve || check) && who.field(lang)}
        {solve && <>
          <label className="block"><span className="label">{s.whatDone}</span><textarea className="input" dir="auto" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
          <PhotoInput photo={photo} onPhoto={setPhoto} lang={lang} />
          <button className="btn-primary w-full !min-h-[48px]" disabled={busy} onClick={() => go(() => api.solveProblem(p.id, { note, photo, name: who.name }))}>✓ {s.markSolved}</button>
        </>}
        {check && (bad ? <Reason label={s.whyNot} send={s.notFixed} busy={busy} lang={lang} onCancel={() => setBad(false)} onSend={r => go(() => api.confirmProblem(p.id, false, r, who.name))} />
          : <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy} onClick={() => go(() => api.confirmProblem(p.id, true, '', who.name))}>✓ {s.fixedOk}</button><button className="btn-outline !min-h-[48px]" onClick={() => setBad(true)}>{s.notFixed}</button></div>)}
      </div>
    </Modal>
  )
}

/** From a task, the place is already known. Otherwise the person picks a unit, a place or nothing. */
export function ReportProblem({ task, lang, onClose, onSaved }: { task?: Task; lang: Lang; onClose(): void; onSaved(): void }) {
  const { units, toast } = useApp()
  const s = L[lang]
  const who = useStaffName()
  const { busy, run } = useAction()
  const [where, setWhere] = useState('')
  const [place, setPlace] = useState('')
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<Blob | null>(null)
  useEffect(() => { if (where !== 'other') setPlace('') }, [where])
  const send = (e: React.FormEvent) => {
    e.preventDefault()
    if (who.missing) return toast(s.needName, 'err')
    if (!text.trim()) return toast(s.needNote, 'err')
    run(() => api.reportProblem({ description: text, unit_id: task ? task.unit_id : Number(where) || null, place: task ? task.place : place, template_id: task?.template_id ?? null, photo, name: who.name }), () => { toast(s.saved); onSaved() })
  }
  return (
    <Modal title={s.newProblem} onClose={onClose}>
      <form onSubmit={send} className="space-y-4">
        {who.field(lang)}
        {task ? <p className="font-medium">{task.unit_name || (lang === 'ar' && task.place_ar) || task.place || (lang === 'ar' && task.title_ar) || task.title}</p> : <>
          <label className="block"><span className="label">{s.where}</span><select className="input" value={where} onChange={e => setWhere(e.target.value)}>
            <option value="">{s.wholeResort}</option>{units.filter(u => u.active).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}<option value="other">{s.otherPlace}</option></select></label>
          {where === 'other' && <label className="block"><span className="label">{s.placeName}</span><input className="input" dir="auto" required maxLength={60} value={place} onChange={e => setPlace(e.target.value)} /></label>}
        </>}
        <label className="block"><span className="label">{s.whatsWrong}</span><textarea className="input" dir="auto" rows={3} maxLength={500} value={text} onChange={e => setText(e.target.value)} /></label>
        <PhotoInput photo={photo} onPhoto={setPhoto} lang={lang} />
        <div className="flex gap-2"><button className="btn-primary flex-1 !min-h-[48px]" disabled={busy}>{busy ? s.sending : s.send}</button><button type="button" className="btn-ghost" onClick={onClose}>{s.cancel}</button></div>
      </form>
    </Modal>
  )
}
