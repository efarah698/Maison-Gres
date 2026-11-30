import { useState } from 'react'
import { api } from '../lib/api'
import { errMsg } from '../lib/util'

export default function Login() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api.signIn(email.trim(), pw) } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  return (
    <div className="min-h-screen grid place-items-center px-4 bg-stone-800">
      <form onSubmit={submit} className="w-full max-w-sm bg-sand-50 rounded-3xl p-7 shadow-2xl space-y-4">
        <div className="text-center">
          <h1 className="text-4xl font-semibold">Maison Gres</h1>
          <p className="text-sm text-stone-700/70 mt-1">Reservations</p>
        </div>
        <label className="block"><span className="label">Email</span><input className="input" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">Password</span><input className="input" type="password" autoComplete="current-password" required value={pw} onChange={e => setPw(e.target.value)} /></label>
        {err && <p className="text-sm text-red-700">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-xs text-center text-stone-700/60">Accounts are created by the IT Admin. Forgot your password? Ask the IT Admin to reset it.</p>
      </form>
    </div>
  )
}
