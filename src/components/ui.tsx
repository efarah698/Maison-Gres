import { useEffect, type ReactNode } from 'react'
import type { PayStatus, ResStatus } from '../lib/types'
import { PAY_STYLE } from '../lib/util'

export function Modal({ title, onClose, children, wide }: { title: string; onClose(): void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k); document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-40 flex items-end md:items-center justify-center bg-stone-900/40 backdrop-blur-[2px]" onClick={onClose}>
      <div className={`bg-sand-50 w-full ${wide ? 'md:max-w-3xl' : 'md:max-w-lg'} max-h-[92vh] overflow-y-auto rounded-t-3xl md:rounded-3xl shadow-xl`}
        onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sticky top-0 bg-sand-50/95 backdrop-blur px-5 pt-4 pb-3 flex items-center justify-between border-b border-sand-200">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <button className="btn-ghost !px-3 text-2xl leading-none" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">{children}</div>
      </div>
    </div>
  )
}

export const PayBadge = ({ s }: { s: PayStatus }) => <span className={`badge ${PAY_STYLE[s].badge}`}>{PAY_STYLE[s].label}</span>
export const StatusBadge = ({ s }: { s: ResStatus }) => (
  <span className={`badge ${s === 'confirmed' ? 'bg-sand-200 text-stone-800' : s === 'tentative' ? 'bg-blue-100 text-blue-800' : 'bg-stone-200 text-stone-700 line-through'}`}>
    {s[0].toUpperCase() + s.slice(1)}
  </span>
)

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="label">{label}</span>{children}</label>
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <div><h1 className="text-3xl md:text-4xl font-semibold leading-tight">{title}</h1>{sub && <p className="text-sm text-stone-700/70 mt-1">{sub}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2 no-print">{actions}</div>}
    </div>
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="text-center text-sm text-stone-700/60 py-10">{children}</div>

export function Stat({ label, value, hint, alert }: { label: string; value: ReactNode; hint?: string; alert?: boolean }) {
  return (
    <div className={`card px-4 py-3 ${alert ? '!border-red-300 !bg-red-50' : ''}`}>
      <div className="text-xs uppercase tracking-wide text-stone-700/60">{label}</div>
      <div className={`text-2xl font-semibold mt-0.5 tabular-nums ${alert ? 'text-red-700' : ''}`}>{value}</div>
      {hint && <div className="text-xs text-stone-700/60 mt-0.5">{hint}</div>}
    </div>
  )
}
