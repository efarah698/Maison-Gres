import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { TEAM_LABEL, TEAMS, type Frequency, type TaskTemplate, type Team } from '../lib/types'
import { errMsg } from '../lib/util'
import { Field, Modal } from './ui'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const FREQ: Record<Frequency, string> = {
  daily: 'Every day', weekly: 'Every week', monthly: 'Every month, on the 1st', checkout: 'Each unit, on check-out day', arrival: 'Each unit, on arrival day', stay: 'Each occupied unit, every day of the stay', breakfast: 'Yes or No for each unit with breakfast, every morning',
}
type Draft = Omit<TaskTemplate, 'id'> & { id?: number }
const when = (t: Draft) => `${t.frequency === 'weekly' ? `Every ${DAYS[t.weekday]}` : FREQ[t.frequency]}${t.months ? ` · ${[...t.months].sort((a, b) => a - b).map(m => MONTHS[m - 1]).join(', ')}` : ''}${t.photo_required ? ' · photo' : ''}${t.asks_level ? ` · level %${t.low_level ? `, alert at ${t.low_level}%` : ', no alert'}` : ''}`

/** Admin and Manager decide what each team must check, and when. */
export default function TaskTemplates({ onSaved }: { onSaved(): void }) {
  const { toast } = useApp()
  const [list, setList] = useState<TaskTemplate[]>([])
  const [f, setF] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => api.listTaskTemplates().then(setList).catch(e => toast(errMsg(e), 'err'))
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const add = (team: Team, place = '', place_ar = '') => setF({ team, place, place_ar, title: '', title_ar: '', frequency: 'daily', weekday: 1, months: null, photo_required: false, asks_level: false, low_level: 30, sort: 100, active: true })
  const site = f?.frequency === 'daily' || f?.frequency === 'weekly' || f?.frequency === 'monthly'
  const places = [...new Map(list.filter(t => t.place).map(t => [t.place, t.place_ar]))]
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!f) return
    setBusy(true)
    try { await api.saveTaskTemplate({ ...f, low_level: f.asks_level ? f.low_level : 30, title: f.title.trim(), title_ar: f.title_ar.trim(), ...(site ? { place: f.place.trim(), place_ar: f.place_ar.trim() } : { place: '', place_ar: '' }), months: f.months?.length ? f.months : null }); toast('Saved'); setF(null); load(); onSaved() }
    catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }
  const month = (m: number) => f && setF({ ...f, months: f.months?.includes(m) ? f.months.filter(x => x !== m) : [...(f.months ?? []), m] })
  return (
    <div className="grid md:grid-cols-2 gap-4 items-start">
      {TEAMS.map(team => (
        <section key={team} className="card p-4">
          <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">{TEAM_LABEL[team]}</h2><button className="btn-ghost" onClick={() => add(team)}>+ Add task</button></div>
          {['', ...new Set(list.filter(t => t.team === team && t.place).map(t => t.place))].map(place => <div key={place}>
            {place && <div className="flex items-center justify-between mt-2 text-sm font-medium bg-sand-100 rounded-lg pl-2.5"><span>{place}</span><button className="btn-ghost !py-1" onClick={() => add(team, place, places.find(p => p[0] === place)?.[1])}>+ Add check</button></div>}
          <ul className="divide-y divide-sand-200">
            {list.filter(t => t.team === team && t.place === place).map(t => (
              <li key={t.id}><button className={`w-full text-left py-2.5 min-h-[48px] ${t.active ? '' : 'opacity-50'}`} onClick={() => setF({ ...t })}>
                <span className="text-sm font-medium">{t.title}{!t.active && ' (off)'}</span><span className="block text-xs text-stone-700/60">{when(t)}</span></button></li>
            ))}
          </ul></div>)}
        </section>
      ))}
      {f && (
        <Modal title={f.id ? 'Edit task' : 'Add task'} onClose={() => setF(null)}>
          <form onSubmit={save} className="space-y-3">
            <Field label="Task"><input className="input" required maxLength={120} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Task in Arabic"><input className="input" dir="rtl" maxLength={120} value={f.title_ar} onChange={e => setF({ ...f, title_ar: e.target.value })} /></Field>
            <Field label="Team"><select className="input" value={f.team} onChange={e => setF({ ...f, team: e.target.value as Team, frequency: f.frequency === 'breakfast' ? 'daily' : f.frequency })}>{TEAMS.map(t => <option key={t} value={t}>{TEAM_LABEL[t]}</option>)}</select></Field>
            <Field label="When"><select className="input" value={f.frequency} onChange={e => setF({ ...f, frequency: e.target.value as Frequency })}>{(Object.keys(FREQ) as Frequency[]).filter(k => k !== 'breakfast' || f.team === 'kitchen').map(k => <option key={k} value={k}>{FREQ[k]}</option>)}</select></Field>
            {site && <>
              <Field label="Place, if not a unit (e.g. Public restroom). Leave empty for a general task"><input className="input" list="mg-places" maxLength={60} value={f.place} onChange={e => setF({ ...f, place: e.target.value, place_ar: places.find(p => p[0] === e.target.value)?.[1] ?? f.place_ar })} /></Field>
              <datalist id="mg-places">{places.map(([p]) => <option key={p} value={p} />)}</datalist>
              {f.place && <Field label="Place in Arabic"><input className="input" dir="rtl" maxLength={60} value={f.place_ar} onChange={e => setF({ ...f, place_ar: e.target.value })} /></Field>}
            </>}
            {f.frequency === 'weekly' && <Field label="Day"><select className="input" value={f.weekday} onChange={e => setF({ ...f, weekday: Number(e.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></Field>}
            <div><span className="label">Months (none selected = all year)</span>
              <div className="flex flex-wrap gap-1">{MONTHS.map((m, i) => <button key={m} type="button" aria-pressed={!!f.months?.includes(i + 1)} onClick={() => month(i + 1)} className={`rounded-lg px-2.5 py-1.5 text-xs ${f.months?.includes(i + 1) ? 'bg-stone-800 text-sand-50' : 'bg-sand-200'}`}>{m}</button>)}</div></div>
            <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={f.photo_required} onChange={e => setF({ ...f, photo_required: e.target.checked })} /> A photo is required</label>
            <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={f.asks_level} onChange={e => setF({ ...f, asks_level: e.target.checked })} /> Ask for a level from 0 to 100% (mezout, water)</label>
            {f.asks_level && <Field label="Alert the manager and IT Admin at or below this % (0 = no alert)"><input className="input" type="number" inputMode="numeric" required min={0} max={100} step={1} value={Number.isNaN(f.low_level) ? '' : f.low_level} onChange={e => setF({ ...f, low_level: e.target.valueAsNumber })} /></Field>}
            <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} /> Active</label>
            <p className="text-xs text-stone-700/70">Changing when a task is due, or switching it off, applies from today. Finished work stays in the history, but earlier missed days of this task no longer show.</p>
            <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={() => setF(null)}>Cancel</button><button className="btn-primary" disabled={busy}>Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
