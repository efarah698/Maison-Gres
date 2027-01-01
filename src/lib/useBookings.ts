import { useEffect, useState } from 'react'
import { api } from './api'
import { useApp } from './app'
import { can, type Availability, type ReservationFull } from './types'
import { errMsg } from './util'

/** Viewers only get dates, guest count, breakfast and staff note (availability); every other role gets full bookings. */
export function useBookings(from: string, to: string) {
  const { me, version, toast } = useApp()
  const full = can(me?.role, 'clients')
  const [rows, setRows] = useState<(Availability | ReservationFull)[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true)
    const p = full ? api.listReservations(from, to).then(r => r.filter(x => x.status !== 'cancelled')) : api.availability(from, to)
    p.then(r => live && setRows(r)).catch(e => toast(errMsg(e), 'err')).finally(() => live && setLoading(false))
    return () => { live = false }
  }, [from, to, full, version, toast])
  return { rows, full, loading }
}
export const isFull = (r: Availability | ReservationFull): r is ReservationFull => 'client' in r
