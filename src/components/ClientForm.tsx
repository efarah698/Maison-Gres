import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { Client } from '../lib/types'
import { errMsg } from '../lib/util'
import { Field, Modal } from './ui'

export default function ClientForm({ client, onClose, onSaved }: { client?: Client; onClose(): void; onSaved(): void }) {
  const { toast } = useApp()
  const [f, setF] = useState({ full_name: client?.full_name || '', phone: client?.phone || '', email: client?.email || '', id_number: client?.id_number || '', notes: client?.notes || '' })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF(s => ({ ...s, [k]: e.target.value }))
  async function save(e: React.FormEvent) {
    e.preventDefault()
    try { await api.saveClient({ id: client?.id, ...f }); toast('Client saved'); onSaved() } catch (err) { toast(errMsg(err), 'err') }
  }
  return (
    <Modal title={client ? 'Edit client' : 'New client'} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Full name *"><input className="input" required value={f.full_name} onChange={set('full_name')} /></Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Phone"><input className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        </div>
        <Field label="ID / passport (optional)"><input className="input" value={f.id_number} onChange={set('id_number')} /></Field>
        <Field label="Notes"><textarea className="input" rows={3} value={f.notes} onChange={set('notes')} /></Field>
        <div className="flex justify-end gap-2 pt-2"><button type="button" className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary">Save</button></div>
      </form>
    </Modal>
  )
}
