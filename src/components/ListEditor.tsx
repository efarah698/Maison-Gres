import { useState, type ReactNode } from 'react'
import { useApp } from '../lib/app'
import { useAction } from './TaskBits'
import { Field, Modal } from './ui'

interface Row { id?: number; name: string; name_ar: string; active: boolean }

/** Admin and Manager edit a list: add, rename, switch off. Nothing is deleted, so the history keeps its names. */
export default function ListEditor<T extends Row>({ title, rows, blank, info, fields, check, start, onSave, onClose, onSaved }: {
  title: string; rows: T[]; blank: T; info?(r: T): string; /** Checked before saving: the message to show, or nothing. */
  check?(r: T): string | undefined
  fields?(r: T, set: (patch: Partial<T>) => void): ReactNode
  /** Open directly on this row. */
  start?: T; onSave(r: T): Promise<void>; onClose(): void; onSaved(): void
}) {
  const { toast } = useApp()
  const { busy, run } = useAction()
  const [f, setF] = useState<T | null>(start ?? null)
  const back = () => start ? onClose() : setF(null)
  const save = (e: React.FormEvent) => {
    e.preventDefault(); if (!f) return
    const wrong = check?.(f)
    if (wrong) return toast(wrong, 'err')
    run(() => onSave({ ...f, name: f.name.trim(), name_ar: f.name_ar.trim() }), () => { toast('Saved'); onSaved(); back() })
  }
  const set = (patch: Partial<T>) => setF(x => x && { ...x, ...patch })
  return (
    <Modal title={f ? (f.id ? 'Edit' : 'Add') : title} onClose={onClose}>
      {!f ? <>
        <ul className="divide-y divide-sand-200">{rows.map(r => (
          <li key={r.id}><button className={`w-full text-left py-2.5 min-h-[48px] ${r.active ? '' : 'opacity-50'}`} onClick={() => setF(r)}>
            <span className="text-sm font-medium">{r.name}{!r.active && ' (off)'}</span>{info && <span className="block text-xs text-stone-700/60">{info(r)}</span>}</button></li>
        ))}</ul>
        <button className="btn-accent w-full mt-3" onClick={() => setF(blank)}>+ Add</button>
      </> : (
        <form onSubmit={save} className="space-y-3">
          <Field label="Name"><input className="input" required maxLength={60} value={f.name} onChange={e => set({ name: e.target.value } as Partial<T>)} /></Field>
          <Field label="Name in Arabic"><input className="input" dir="rtl" maxLength={60} value={f.name_ar} onChange={e => set({ name_ar: e.target.value } as Partial<T>)} /></Field>
          {fields?.(f, set)}
          <label className="flex items-center gap-2 text-sm min-h-[36px]"><input type="checkbox" checked={f.active} onChange={e => set({ active: e.target.checked } as Partial<T>)} /> Active</label>
          <div className="flex justify-end gap-2"><button type="button" className="btn-ghost" onClick={back}>Cancel</button><button className="btn-primary" disabled={busy}>Save</button></div>
        </form>
      )}
    </Modal>
  )
}
