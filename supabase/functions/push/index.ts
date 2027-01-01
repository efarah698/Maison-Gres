// Sends waiting alerts to phones (Web Push). The app calls it right after something happens.
// Deploy with: supabase functions deploy push      (leave JWT verification ON)
// No setup: the key pair is made on first use and kept in the push_keys table, which only this function can read.
import { createClient } from 'jsr:@supabase/supabase-js@2'

// --- web push: RFC 8291 (encryption) and RFC 8292 (VAPID), with the built-in Web Crypto only ---
type Sub = { endpoint: string; p256dh: string; auth: string }
type Keys = { public_key: string; private_jwk: JsonWebKey }
const enc = new TextEncoder()
const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const join = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o }

export async function newKeys(): Promise<Keys> {
  const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  return { public_key: b64(await crypto.subtle.exportKey('raw', k.publicKey)), private_jwk: await crypto.subtle.exportKey('jwk', k.privateKey) }
}
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8))
}
export async function pushRequest(sub: Sub, message: string, keys: Keys, subject: string): Promise<RequestInit> {
  const theirs = unb64(sub.p256dh)
  const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const minePub = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))
  const peer = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: peer }, mine.privateKey, 256))
  const ikm = await hkdf(unb64(sub.auth), shared, join(enc.encode('WebPush: info\0'), theirs, minePub), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, join(enc.encode(message), new Uint8Array([2]))))

  const claims = { aud: new URL(sub.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }
  const unsigned = `${b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${b64(enc.encode(JSON.stringify(claims)))}`
  const signKey = await crypto.subtle.importKey('jwk', keys.private_jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signKey, enc.encode(unsigned)))
  return {
    method: 'POST',
    headers: { Authorization: `vapid t=${unsigned}.${sig}, k=${keys.public_key}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' },
    body: join(salt, new Uint8Array([0, 0, 16, 0, minePub.length]), minePub, body),
  }
}
// Only real phone and browser push services: a saved address must never make this server call anything else
export const allowedHost = (endpoint: string) => {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname) } catch { return false }
}
// --- end web push ---

const origin = Deno.env.get('ALLOWED_ORIGIN')
const cors = { 'Access-Control-Allow-Origin': origin ?? '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: { user } } = await db.auth.getUser(jwt)
  if (!user) return json({ error: 'Not signed in' }, 401)
  const { data: caller } = await db.from('profiles').select('active').eq('id', user.id).maybeSingle()
  if (!caller?.active) return json({ error: 'Not allowed' }, 403)

  let { data: keys } = await db.from('push_keys').select('public_key, private_jwk').eq('id', 1).maybeSingle()
  if (!keys) {
    await db.from('push_keys').upsert({ id: 1, ...(await newKeys()) }, { onConflict: 'id', ignoreDuplicates: true })
    keys = (await db.from('push_keys').select('public_key, private_jwk').eq('id', 1).single()).data
  }
  if (!keys) return json({ error: 'No push key' }, 500)
  const body = await req.json().catch(() => ({}))
  if (body.action === 'key') return json({ key: keys.public_key })

  // Claim the waiting alerts first, so two calls at once never send the same one twice
  const { data: alerts, error } = await db.from('alerts').update({ pushed_at: new Date().toISOString() })
    .is('pushed_at', null).is('read_at', null).gt('created_at', new Date(Date.now() - 3600000).toISOString()).select('user_id, ref, title, body')
  if (error) return json({ error: error.message }, 500)
  if (!alerts?.length) return json({ sent: 0 })
  const users = [...new Set(alerts.map((a) => a.user_id))]
  const [{ data: subs }, { data: active }] = await Promise.all([
    db.from('push_subscriptions').select('endpoint, user_id, p256dh, auth').in('user_id', users),
    db.from('profiles').select('id').eq('active', true).in('id', users),
  ])
  const ok = new Set((active ?? []).map((p) => p.id))
  const subject = origin?.startsWith('https://') ? origin : url
  let sent = 0
  await Promise.all(alerts.flatMap((a) => (subs ?? []).filter((s) => s.user_id === a.user_id && ok.has(s.user_id) && allowedHost(s.endpoint)).map(async (s) => {
    try {
      const r = await fetch(s.endpoint, { ...(await pushRequest(s, JSON.stringify({ title: a.title, body: a.body, ref: a.ref }), keys!, subject)), signal: AbortSignal.timeout(10000) })
      if (r.status === 404 || r.status === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint) // app removed from that phone
      else if (r.ok) sent++
      else console.error('push refused', r.status, (await r.text()).slice(0, 200))
    } catch (e) { console.error('push failed', String(e)) }
  })))
  return json({ sent })
})
