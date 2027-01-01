import { api } from './api'

/** install = iPhone, which only allows alerts once the app is on the home screen. */
export type PushState = 'on' | 'off' | 'blocked' | 'install' | 'none'
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const current = async () => (supported() ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null) ?? null

export async function pushState(): Promise<PushState> {
  if (api.mode === 'demo') return 'none'
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  if (!supported()) return /iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone ? 'install' : 'none'
  if (Notification.permission === 'denied') return 'blocked'
  return (await current()) ? 'on' : 'off'
}

/** Call from a tap: phones only show the permission question after one. */
export async function turnOnPush() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Alerts are blocked. Allow notifications for this app in your phone settings.')
  const key = await api.pushKey()
  if (!key) throw new Error('Phone alerts are not set up on the server yet. Tell the IT Admin.')
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('Reload the app, then try again.')
  const applicationServerKey = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  await (await reg.pushManager.getSubscription())?.unsubscribe()
  const sub = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })).toJSON()
  await api.savePush({ endpoint: sub.endpoint!, p256dh: sub.keys!.p256dh, auth: sub.keys!.auth })
}

/** Turns alerts off on this phone and returns the address to remove from the server. */
export async function forgetPush() {
  const sub = await current()
  if (!sub) return null
  await sub.unsubscribe()
  return sub.endpoint
}
