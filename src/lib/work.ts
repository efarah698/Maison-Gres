import type { Task } from './types'

/** Work that is checked and approved as one piece: a unit or place for the day. A general task is its own piece. Same rule as work_rows() in the database. */
export interface Work { key: string; tasks: Task[]; first: Task; finished: boolean; approved: boolean }
export const isDone = (t: Task) => t.state === 'done' || t.state === 'done_late'
export const needsCheck = (t: Task) => t.team === 'housekeeping' || t.team === 'maintenance'
export const taskKey = (t: Task) => `${t.template_id}|${t.unit_id}|${t.due}`
export const workKey = (t: Task) => `${t.team}|${t.unit_id ?? (t.place || `t${t.template_id}`)}|${t.due}`

export function groupWork(tasks: Task[]): Work[] {
  const m = new Map<string, Task[]>()
  for (const t of tasks) if (needsCheck(t)) m.set(workKey(t), [...(m.get(workKey(t)) ?? []), t])
  return [...m].map(([key, l]) => ({ key, tasks: l, first: l[0], finished: l.every(isDone), approved: l.every(t => !!t.approved_at) }))
}
export const waitingWork = (tasks: Task[]) => groupWork(tasks).filter(w => w.finished && !w.approved)
