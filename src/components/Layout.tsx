import { NavLink, Outlet } from 'react-router-dom'
import { api } from '../lib/api'
import type { DemoApi } from '../lib/demoApi'
import { useApp } from '../lib/app'
import Alerts from './Alerts'
import InstallHint from './InstallHint'
import { L, TEAM_NAME, useLang } from '../lib/lang'
import { can, officeTabs, ROLE_LABEL } from '../lib/types'

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)
const ICONS = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  clients: 'M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M22 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8',
  reports: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  admin: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  staff: 'M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10',
  accounting: 'M3 7a2 2 0 0 1 2-2h14v4M3 7v11a2 2 0 0 0 2 2h16V9H5a2 2 0 0 1-2-2M17 14.5h.01',
  stock: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  laundry: 'M5 3h14v18H5zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8M8 6h.01M11 6h.01',
  me: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
}

export default function Layout() {
  const { me, settings } = useApp()
  const role = me?.role
  const [lang] = useLang()
  const staff = role === 'staff'
  const items = [
    { to: '/', label: staff ? L[lang].tasks : 'Units', icon: staff ? ICONS.staff : ICONS.home, show: true },
    { to: '/staff', label: 'Staff', icon: ICONS.staff, show: can(role, 'monitor') },
    ...(staff ? officeTabs(me) : []).map(t => ({ to: `/office/${t}`, label: L[lang][t === 'accounting' ? 'expenses' : t], icon: ICONS[t], show: true })),
    { to: '/office', label: 'Office', icon: ICONS.accounting, show: can(role, 'monitor') },
    { to: '/clients', label: 'Clients', icon: ICONS.clients, show: can(role, 'clients') },
    { to: '/reports', label: 'Reports', icon: ICONS.reports, show: can(role, 'reports') },
    { to: '/admin', label: role === 'auditor' ? 'Audit' : 'Admin', icon: ICONS.admin, show: can(role, 'admin') || can(role, 'audit') },
    { to: '/account', label: staff ? L[lang].account : 'Account', icon: ICONS.me, show: true },
  ].filter(i => i.show)

  return (
    <div className="min-h-[100dvh] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      {api.mode === 'demo' && (
        <div className="no-print bg-clay-600 text-white text-xs px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <span><b>Demo mode</b>: sample data, nothing is saved. View as:</span>
          <div className="flex flex-wrap justify-center gap-1">
            {(api as DemoApi).users().map(u => (
              <button key={u.id} onClick={() => (api as DemoApi).setUser(u.id)}
                className={`rounded-full px-2.5 py-0.5 ${me?.id === u.id ? 'bg-white text-clay-700 font-semibold' : 'bg-white/15 hover:bg-white/25'}`}>{u.label}</button>
            ))}
          </div>
        </div>
      )}
      <header className="no-print sticky top-0 z-30 bg-stone-800 text-sand-100 pt-[env(safe-area-inset-top)]">
        <div className="max-w-6xl mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] h-14 flex items-center justify-between gap-4">
          <NavLink to="/" className="flex items-baseline gap-2">
            <span className="font-serif text-2xl tracking-wide">{settings.resort_name}</span>
          </NavLink>
          <nav className="hidden md:flex gap-1">
            {items.map(i => (
              <NavLink key={i.to} to={i.to} end={i.to === '/'}
                className={({ isActive }) => `px-3 py-1.5 rounded-lg text-sm ${isActive ? 'bg-sand-100 text-stone-900' : 'hover:bg-white/10'}`}>{i.label}</NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {(staff || can(role, 'edit')) && <Alerts key={me!.id} />}
          <span className="text-xs bg-white/10 rounded-full px-2.5 py-1 whitespace-nowrap">{staff && me?.teams.length ? me.teams.map(t => TEAM_NAME[lang][t]).join(', ') : role && ROLE_LABEL[role]}</span>
          </div>
        </div>
      </header>
      <InstallHint />
      <main className="max-w-6xl mx-auto pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] py-5 md:py-6"><Outlet /></main>
      <nav className="no-print md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-sand-200 grid pb-[env(safe-area-inset-bottom)]"
        style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
        {items.map(i => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'}
            className={({ isActive }) => `flex flex-col items-center justify-center gap-1 min-h-[56px] text-[11px] font-medium ${isActive ? 'text-clay-600' : 'text-stone-700/60'}`}>
            <Icon d={i.icon} />{i.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
