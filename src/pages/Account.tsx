import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { ROLE_LABEL } from '../lib/types'
import { errMsg } from '../lib/util'
import { Field, PageHeader } from '../components/ui'

export default function Account() {
  const { me, toast } = useApp()
  const [pw, setPw] = useState('')
  const [feed, setFeed] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (me?.role !== 'staff') api.getFeedUrl().then(setFeed).catch(() => {}) }, [])

  async function changePw(e: React.FormEvent) {
    e.preventDefault()
    if (pw.length < 8) return toast('Use at least 8 characters.', 'err')
    try { await api.changePassword(pw); setPw(''); toast('Password changed') } catch (err) { toast(errMsg(err), 'err') }
  }
  async function rotate() {
    if (feed && !confirm('Make a new link? The old one stops working, so you must re-subscribe on your phone.')) return
    try { setFeed(await api.rotateFeed()); toast('New calendar link ready') } catch (err) { toast(errMsg(err), 'err') }
  }
  const webcal = feed?.replace(/^https:/, 'webcal:')
  const copy = async () => { if (feed) { await navigator.clipboard.writeText(feed); setCopied(true); setTimeout(() => setCopied(false), 2000) } }

  return (
    <div className="max-w-2xl">
      <PageHeader title="Account" sub={`${me?.full_name || me?.email} · ${me && ROLE_LABEL[me.role]}`} />
      {me?.role !== 'staff' && <div className="card p-5 mb-4 space-y-3">
        <h2 className="text-2xl font-semibold">Phone calendar & reminders</h2>
        <p className="text-sm text-stone-700/80">Subscribe once and every booking appears in your phone's calendar, with an alert at 9:00 AM the day before each check-in. New bookings show up automatically.</p>
        {feed ? (
          <>
            <div className="flex gap-2"><input readOnly className="input font-mono text-xs" value={feed} onFocus={e => e.target.select()} /><button className="btn-outline" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
            <div className="flex flex-wrap gap-2">
              <a className="btn-primary" href={webcal}>Subscribe on iPhone</a>
              <a className="btn-outline" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal || '')}`} target="_blank" rel="noreferrer">Add to Google Calendar</a>
              <button className="btn-ghost" onClick={rotate}>Make a new link</button>
            </div>
            <details className="text-sm text-stone-700/80"><summary className="cursor-pointer font-medium">Setup tips (read this once)</summary>
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li><b>iPhone:</b> tap "Subscribe on iPhone", then on the Subscription screen turn <b>Remove Alerts OFF</b>. If you leave it on, iOS deletes the day-before reminders.</li>
                <li><b>Google Calendar / Android:</b> Google refreshes subscribed calendars only every 8 to 24 hours and ignores reminders inside the feed. In Google Calendar settings, open this calendar and add a default all-day notification "1 day before at 9:00".</li>
                <li>This link is a password. Anyone with it can read the bookings it shows. If it leaks, press "Make a new link".</li>
              </ul></details>
          </>
        ) : <button className="btn-primary" onClick={rotate}>Create my calendar link</button>}
      </div>}
      <form onSubmit={changePw} className="card p-5 space-y-3">
        <h2 className="text-2xl font-semibold">Change password</h2>
        <Field label="New password"><input type="password" autoComplete="new-password" className="input" value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <div className="flex gap-2"><button className="btn-primary">Update password</button><button type="button" className="btn-ghost" onClick={() => api.signOut()}>Sign out</button></div>
      </form>
    </div>
  )
}
