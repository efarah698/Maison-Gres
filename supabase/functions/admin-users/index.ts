// Admin-only user management. Needs the service-role key, which lives ONLY here on the server.
// Deploy with: supabase functions deploy admin-users
import { createClient } from 'jsr:@supabase/supabase-js@2'

const ROLES = ['admin', 'manager', 'auditor', 'viewer']
const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  // Who is calling? Verify their JWT, then check they are an active IT Admin.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: { user } } = await admin.auth.getUser(jwt)
  if (!user) return json({ error: 'Not signed in' }, 401)
  const { data: caller } = await admin.from('profiles').select('role, active').eq('id', user.id).maybeSingle()
  if (!caller?.active || caller.role !== 'admin') return json({ error: 'IT Admin only' }, 403)

  const body = await req.json().catch(() => ({}))
  if (body.action === 'create') {
    const email = String(body.email ?? '').trim().toLowerCase()
    const password = String(body.password ?? '')
    const role = String(body.role ?? 'viewer')
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: 'Invalid email' }, 400)
    if (password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
    if (!ROLES.includes(role)) return json({ error: 'Invalid role' }, 400)
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: body.full_name ?? '' } })
    if (error) return json({ error: error.message }, 400)
    // The signup trigger made a 'viewer' profile; set the requested role. Done with the service key, so log it explicitly.
    await admin.from('profiles').update({ role, full_name: body.full_name ?? '' }).eq('id', data.user.id)
    await admin.from('audit_log').insert({ actor_id: user.id, actor_email: user.email, action: 'create_user', table_name: 'profiles', record_id: data.user.id, after: { email, role } })
    return json({ ok: true, id: data.user.id })
  }
  if (body.action === 'reset_password') {
    const password = String(body.password ?? '')
    if (password.length < 8) return json({ error: 'Password must be at least 8 characters' }, 400)
    const { error } = await admin.auth.admin.updateUserById(String(body.user_id), { password })
    if (error) return json({ error: error.message }, 400)
    await admin.from('audit_log').insert({ actor_id: user.id, actor_email: user.email, action: 'reset_password', table_name: 'profiles', record_id: String(body.user_id) })
    return json({ ok: true })
  }
  return json({ error: 'Unknown action' }, 400)
})
