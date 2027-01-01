import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppProvider, useApp } from './lib/app'
import { can, officeTabs, type Perm } from './lib/types'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import UnitPage from './pages/UnitPage'
import Clients from './pages/Clients'
import Reports from './pages/Reports'
import Admin from './pages/Admin'
import Account from './pages/Account'
import MyTasks from './pages/MyTasks'
import Office from './pages/Office'
import StaffMonitor from './pages/StaffMonitor'

function Guard({ perm, any, children }: { perm?: Perm; any?: Perm[]; children: JSX.Element }) {
  const { me } = useApp()
  const ok = perm ? can(me?.role, perm) : any ? any.some(p => can(me?.role, p)) : true
  return ok ? children : <Navigate to="/" replace />
}

function Routed() {
  const { me } = useApp()
  if (!me) return <Login />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={can(me.role, 'tasks') ? <MyTasks key={me.id} /> : <Dashboard />} />
        <Route path="unit/:id" element={can(me.role, 'tasks') ? <Navigate to="/" replace /> : <UnitPage />} />
        <Route path="staff" element={<Guard perm="monitor"><StaffMonitor /></Guard>} />
        {officeTabs(me).length > 0 && <Route path="office/:tab?" element={<Office key={me.id} />} />}
        <Route path="clients" element={<Guard perm="clients"><Clients /></Guard>} />
        <Route path="reports" element={<Guard perm="reports"><Reports /></Guard>} />
        <Route path="admin" element={<Guard any={['admin', 'audit']}><Admin /></Guard>} />
        <Route path="account" element={<Account />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return <HashRouter><AppProvider><Routed /></AppProvider></HashRouter>
}
