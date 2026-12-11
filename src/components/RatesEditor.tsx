import { useState } from 'react'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { UnitRate } from '../lib/types'
import { addDays, errMsg, fmtDate, money, today } from '../lib/util'
import { Field, Modal } from './ui'

/**
 * Prices, managed by Admin and Manager:
 *  1. the normal price per night of each unit
 *  2. season prices: from date X to date Y a unit costs something else
 * A price typed on a booking still beats both.
 */
export default function RatesEditor({ onClose, onlyUnit }: { onClose(): void; onlyUnit?: number }) {
  const { units, rates, settings, refresh, toast } = useApp()
  const cur = settings.currency
  const list = units.filter(u => onlyUnit ? u.id === onlyUnit : u.active)
  const [tab, setTab] = useState<'normal' | 'seasons'>('normal')
  const [busy, setBusy] = useState(false)
  const name = (id: number) => units.find(u => u.id === id)?.name || `Unit ${id}`

  // ---- normal prices
  const [normal, setNormal] = useState<Record<number, string>>(() => Object.fromEntries(list.map(u => [u.id, String(u.nightly_rate)])))
  const changed = list.filter(u => normal[u.id] !== '' && Number(normal[u.id]) !== u.nightly_rate)
  async function saveNormal(e: React.FormEvent) {
    e.preventDefault()
    if (list.some(u => normal[u.id] === '' || !(Number(normal[u.id]) >= 0))) return toast('Every price must be a number, 0 or more.', 'err')
    if (!changed.length) return onClose()
    setBusy(true)
    try {
      for (const u of changed) await api.setUnitRate(u.id, Number(normal[u.id]))
      await refresh(); toast(`${changed.length} price${changed.length === 1 ? '' : 's'} updated`); onClose()
    } catch (err) { toast(errMsg(err), 'err') } finally { setBusy(false) }
  }

  // ---- seasons
  const t = today()
  const seasons = rates.filter(r => list.some(u => u.id === r.unit_id) && r.end_date >= t)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.unit_id - b.unit_id)
  const [adding, setAdding] = useState(false)
  const [season, setSeason] = useState({ label: '', start_date: t, end_date: addDays(t, 7) })
  const [seasonPrices, setSeasonPrices] = useState<Record<number, string>>({})
  async function addSeason(e: React.FormEvent) {
    e.preventDefault()
    const rows = list.filter(u => seasonPrices[u.id] !== undefined && seasonPrices[u.id] !== '')
    if (season.end_date < season.start_date) return toast('The last night must be on or after the first night.', 'err')
    if (!rows.length) return toast('Type a price for at least one unit.', 'err')
    if (rows.some(u => !(Number(seasonPrices[u.id]) >= 0))) return toast('Prices must be numbers, 0 or more.', 'err')
    setBusy(true)
    try {
      for (const u of rows) await api.saveUnitRate({ unit_id: u.id, ...season, label: season.label.trim(), nightly_rate: Number(seasonPrices[u.id]) })
      await refresh(); toast(`Season saved for ${rows.length} unit${rows.length === 1 ? '' : 's'}`)
      setAdding(false); setSeasonPrices({}); setSeason({ label: '', start_date: t, end_date: addDays(t, 7) })
    } catch (err) { toast(errMsg(err), 'err'); await refresh() } finally { setBusy(false) }
  }
  async function updateSeason(r: UnitRate, price: string) {
    if (price === '' || !(Number(price) >= 0) || Number(price) === r.nightly_rate) return
    try { await api.saveUnitRate({ ...r, nightly_rate: Number(price) }); await refresh(); toast('Price updated') } catch (err) { toast(errMsg(err), 'err') }
  }
  async function removeSeason(r: UnitRate) {
    if (!confirm(`Delete the ${r.label || 'season'} price for ${name(r.unit_id)}? Those nights go back to the normal price.`)) return
    try { await api.deleteUnitRate(r.id); await refresh(); toast('Season price deleted') } catch (err) { toast(errMsg(err), 'err') }
  }

  return (
    <Modal title={onlyUnit ? `Prices · ${name(onlyUnit)}` : 'Unit prices'} onClose={onClose} wide>
      <div className="flex gap-1 mb-4 text-sm">
        {([['normal', 'Normal price'], ['seasons', `Season prices${seasons.length ? ` (${seasons.length})` : ''}`]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex-1 rounded-lg py-2 ${tab === k ? 'bg-stone-800 text-sand-50' : 'bg-sand-100'}`}>{l}</button>
        ))}
      </div>

      {tab === 'normal' && (
        <form onSubmit={saveNormal} className="space-y-3">
          <p className="text-sm text-stone-700/80">The price per night when no season applies.</p>
          <ul className="divide-y divide-sand-200 card">
            {list.map(u => (
              <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="text-sm min-w-0"><b>{u.name}</b><span className="block text-xs text-stone-700/60">now {money(u.nightly_rate, cur)} / night</span></span>
                <input type="number" inputMode="decimal" min={0} step="0.01" className={`input !w-28 text-right ${Number(normal[u.id]) !== u.nightly_rate ? 'ring-2 ring-clay-500' : ''}`}
                  value={normal[u.id]} onChange={e => setNormal(s => ({ ...s, [u.id]: e.target.value }))} aria-label={`${u.name} normal price`} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-stone-700/70">Changes apply to new bookings. Bookings already made keep their saved total.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Done'}</button>
          </div>
        </form>
      )}

      {tab === 'seasons' && (
        <div className="space-y-4">
          <p className="text-sm text-stone-700/80">A different price for certain dates, for example Christmas or summer weekends. Bookings on those nights use it automatically.</p>
          {seasons.length === 0 ? <p className="text-sm text-stone-700/60 text-center py-3">No season prices yet.</p> : (
            <ul className="divide-y divide-sand-200 card">
              {seasons.map(r => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm min-w-0"><b>{r.label || 'Season'}</b> · {name(r.unit_id)}
                    <span className="block text-xs text-stone-700/60">nights {fmtDate(r.start_date)} to {fmtDate(r.end_date, { day: 'numeric', month: 'short', year: 'numeric' })} · normal {money(units.find(u => u.id === r.unit_id)?.nightly_rate || 0, cur)}</span></span>
                  <span className="flex items-center gap-2">
                    <input type="number" inputMode="decimal" min={0} step="0.01" className="input !w-24 text-right" defaultValue={r.nightly_rate}
                      onBlur={e => updateSeason(r, e.target.value)} aria-label="Season price" />
                    <button type="button" className="text-red-600 text-xs" onClick={() => removeSeason(r)}>Delete</button>
                  </span>
                </li>
              ))}
            </ul>
          )}

          {!adding ? <button type="button" className="btn-accent w-full" onClick={() => setAdding(true)}>+ Add season price</button> : (
            <form onSubmit={addSeason} className="card p-3 space-y-3">
              <Field label="Name (optional)"><input className="input" placeholder="e.g. Christmas, Summer" value={season.label} onChange={e => setSeason(s => ({ ...s, label: e.target.value }))} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="First night"><input type="date" className="input" required value={season.start_date}
                  onChange={e => { const v = e.target.value; setSeason(s => ({ ...s, start_date: v, end_date: s.end_date < v ? v : s.end_date })) }} /></Field>
                <Field label="Last night"><input type="date" className="input" required min={season.start_date} value={season.end_date} onChange={e => setSeason(s => ({ ...s, end_date: e.target.value }))} /></Field>
              </div>
              <p className="text-xs text-stone-700/70 -mt-1">"Last night" is the last night that costs this price. Example: 20 Dec to 5 Jan means a guest leaving on 6 Jan pays the season price every night.</p>
              <div>
                <div className="flex items-center justify-between mb-1"><span className="label !mb-0">Price per night ({cur}). Leave a unit empty to skip it.</span>
                  <button type="button" className="text-xs text-clay-600 underline" onClick={() => setSeasonPrices(Object.fromEntries(list.map(u => [u.id, String(u.nightly_rate)])))}>Fill with normal prices</button></div>
                <ul className="divide-y divide-sand-200 border border-sand-200 rounded-xl">
                  {list.map(u => (
                    <li key={u.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                      <span className="text-sm">{u.name} <span className="text-xs text-stone-700/60">normal {money(u.nightly_rate, cur)}</span></span>
                      <input type="number" inputMode="decimal" min={0} step="0.01" className="input !w-24 text-right" value={seasonPrices[u.id] ?? ''}
                        onChange={e => setSeasonPrices(s => ({ ...s, [u.id]: e.target.value }))} aria-label={`${u.name} season price`} />
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
                <button className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save season'}</button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  )
}
