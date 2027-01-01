import { Navigate, NavLink, useParams } from 'react-router-dom'
import { useApp } from '../lib/app'
import { L, setLang, useLang } from '../lib/lang'
import { officeTabs, type OfficeTab } from '../lib/types'
import Accounting from '../components/Accounting'
import Stock from '../components/Stock'
import Laundry from '../components/Laundry'

/** Accounting, stock and laundry. Managers get tabs; staff reach their own pages from the menu, in English or Arabic. */
export default function Office() {
  const { me } = useApp()
  const [chosen] = useLang()
  const staff = me?.role === 'staff'
  const lang = staff ? chosen : 'en'
  const s = L[lang]
  const tabs = officeTabs(me)
  const tab = useParams().tab as OfficeTab | undefined
  if (!tab || !tabs.includes(tab)) return <Navigate to={`/office/${tabs[0]}`} replace />
  const Page = { accounting: Accounting, stock: Stock, laundry: Laundry }[tab]
  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className={staff ? 'max-w-xl mx-auto' : ''}>
      <div className="flex items-start justify-between gap-3 mb-4">
        <h1 className="text-3xl md:text-4xl font-semibold leading-tight">{s[staff && tab === 'accounting' ? 'expenses' : tab]}</h1>
        {staff && <button className="btn-outline shrink-0" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'عربي'}</button>}
      </div>
      {!staff && <div className="flex gap-1 mb-4 no-print">{tabs.map(t => <NavLink key={t} to={`/office/${t}`} className={({ isActive }) => `px-3 py-1.5 rounded-full text-sm ${isActive ? 'bg-stone-800 text-sand-50' : 'bg-white border border-sand-200'}`}>{s[t]}</NavLink>)}</div>}
      <Page lang={lang} />
    </div>
  )
}
