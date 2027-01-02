import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import { L, type Lang } from '../lib/lang'
import { BUSINESS_LABEL, BUSINESSES, type Business, type LinenCount } from '../lib/types'
import { parseISO, resortDay, resortToday, toISO } from '../lib/util'

/** The day of the next full count: 3 months after the last one. null = never counted. */
export const nextLinenCount = (counts: LinenCount[]) => {
  const last = counts.find(c => !c.cancelled_at)
  if (!last) return null
  const d = parseISO(resortDay(new Date(last.counted_at)))
  d.setMonth(d.getMonth() + 3)
  return toISO(d)
}

/** Reminder on the home page of reception and managers. It stays until the count is done. */
export default function LinenDue({ lang }: { lang: Lang }) {
  const { version } = useApp()
  const s = L[lang]
  const [due, setDue] = useState<{ b: Business; first: boolean }[]>([])
  useEffect(() => { api.listLinenCounts().then(c => setDue(BUSINESSES.flatMap(b => { const n = nextLinenCount(c.filter(x => x.business === b)); return !n || n <= resortToday() ? [{ b, first: !n }] : [] }))).catch(() => {}) }, [version])
  return <>{due.map(({ b, first }) => (
    <section key={b} className="card p-4 mb-4 !border-clay-500/50 flex items-center justify-between gap-3">
      <div className="min-w-0"><h2 className="text-xl font-semibold leading-tight">{BUSINESS_LABEL[b]}: {first ? s.linenFirst : s.linenDue}</h2><p className="text-sm text-stone-700/70">{s.linenHint}</p></div>
      <Link className="btn-accent shrink-0" to={`/office/laundry?view=linen${b === 'orea' ? '&of=orea' : ''}`}>{s.count}</Link>
    </section>
  ))}</>
}
