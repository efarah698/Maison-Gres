import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import { DEFAULT_TEMPLATES } from './messaging'
import { can, type Me, type Settings, type Unit, type UnitRate } from './types'
import { DEFAULT_EXTRA_BED_RATE, errMsg } from './util'

interface Ctx {
  me: Me | null; settings: Settings; units: Unit[]
  /** Seasonal prices. Empty for Viewer (no money). */
  rates: UnitRate[]
  refresh(): Promise<void>; toast(msg: string, kind?: 'ok' | 'err'): void
  /** Bumps whenever bookings change, so pages re-fetch. */
  version: number; bump(): void
}
const AppCtx = createContext<Ctx>(null as unknown as Ctx)
export const useApp = () => useContext(AppCtx)

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [settings, setSettings] = useState<Settings>({ resort_name: 'Maison Gres', currency: 'USD', country_code: '961', welcome_template: DEFAULT_TEMPLATES.welcome, goodbye_template: DEFAULT_TEMPLATES.goodbye, extra_bed_rate: DEFAULT_EXTRA_BED_RATE })
  const [units, setUnits] = useState<Unit[]>([])
  const [rates, setRates] = useState<UnitRate[]>([])
  const [toastMsg, setToast] = useState<{ msg: string; kind: 'ok' | 'err' } | null>(null)
  const [version, setVersion] = useState(0)
  const [fatal, setFatal] = useState<string | null>(null)

  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind }); setTimeout(() => setToast(null), 3500)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const m = await api.getMe()
      setMe(m)
      if (m) {
        const [s, u, r] = await Promise.all([api.getSettings(), api.listUnits(),
          // Before migration 0007 the table doesn't exist: just no seasons.
          can(m.role, 'finance') ? api.listUnitRates().catch(() => [] as UnitRate[]) : Promise.resolve([] as UnitRate[])])
        setSettings(s); setUnits(u); setRates(r)
      }
      setFatal(null)
    } catch (e) { setMe(null); setFatal(errMsg(e)) }
    finally { setLoading(false); setVersion(v => v + 1) }
  }, [])

  useEffect(() => { refresh(); return api.onAuthChange(() => { refresh() }) }, [refresh])
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') setVersion(v => v + 1) }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  if (loading) return <div className="min-h-screen grid place-items-center text-stone-700/60">Loading…</div>
  return (
    <AppCtx.Provider value={{ me, settings, units, rates, refresh, toast, version, bump: () => setVersion(v => v + 1) }}>
      {fatal && !me && <div className="bg-red-50 text-red-800 text-sm p-3 text-center">{fatal}</div>}
      {children}
      {toastMsg && (
        <div className={`fixed z-50 left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 px-4 py-3 rounded-xl shadow-lg text-sm max-w-[90vw] ${toastMsg.kind === 'ok' ? 'bg-stone-800 text-sand-50' : 'bg-red-600 text-white'}`}>
          {toastMsg.msg}
        </div>
      )}
    </AppCtx.Provider>
  )
}
