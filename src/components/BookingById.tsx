import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useApp } from '../lib/app'
import type { ReservationFull } from '../lib/types'
import { addDays, errMsg, resortToday } from '../lib/util'
import ReservationDetail from './ReservationDetail'

/** Opens one booking from an alert or a collected payment, wherever you are in the app. */
export default function BookingById({ id, on, onClose }: { id: string; on?: string | null; onClose(): void }) {
  const { toast, bump } = useApp()
  const nav = useNavigate()
  const [r, setR] = useState<ReservationFull | null>(null)
  useEffect(() => {
    const d = resortToday() // on = the check-in day, when the booking can be an old or a future one
    api.listReservations(on || addDays(d, -90), on || d).then(l => { const x = l.find(b => b.id === id); if (x) setR(x); else { toast('This booking was not found.', 'err'); onClose() } }).catch(e => { toast(errMsg(e), 'err'); onClose() })
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  return r && <ReservationDetail r={r} onClose={() => { onClose(); bump() }} onChanged={() => { onClose(); bump() }} onEdit={() => nav(`/unit/${r.unit_id}`)} />
}
