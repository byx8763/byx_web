// Passwords are forwarded only to Supabase Auth and are never logged or stored.
// Every attempt (success or failure, existing account or not) is written to public.login_events for the admin's login records page.
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};

function clientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded || request.headers.get('cf-connecting-ip') || request.headers.get('x-real-ip') || '';
  return /^[0-9a-fA-F:.]{2,64}$/.test(ip) ? ip : null;
}

function serverKey(): string {
  try { const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); if (keys.default) return keys.default; } catch { /* fall back */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

// Recording must never block or break the login itself.
async function record(url: string, email: string, success: boolean, ip: string | null, authError: string) {
  const key = serverKey();
  if (!key) return;
  const rest = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json' };
  try {
    const lookup = await fetch(`${url}/rest/v1/accounts?select=disabled&email=eq.${encodeURIComponent(email)}`, { headers: rest, signal: AbortSignal.timeout(3000) });
    const rows = lookup.ok ? await lookup.json() : [];
    const exists = Array.isArray(rows) && rows.length > 0;
    const detail = success ? '' : !exists ? '帳號不存在' : rows[0].disabled || /banned/i.test(authError) ? '帳號已停用' : '密碼錯誤';
    await fetch(`${url}/rest/v1/login_events`, {
      method: 'POST', headers: { ...rest, Prefer: 'return=minimal' }, signal: AbortSignal.timeout(3000),
      body: JSON.stringify({ email, account_exists: exists, channel: 'supabase', ip, success, detail }),
    });
  } catch { /* ignore */ }
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });
  try {
    const { email: rawEmail, password } = await request.json();
    if (typeof rawEmail !== 'string' || typeof password !== 'string' || !rawEmail || !password || rawEmail.length > 320 || password.length > 1024) {
      return new Response(JSON.stringify({ error: 'Invalid credentials' }), { status: 400, headers });
    }
    const email = rawEmail.trim().toLowerCase();
    const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}');
    const key = keys.default || Deno.env.get('SUPABASE_ANON_KEY');
    const url = Deno.env.get('SUPABASE_URL');
    if (!key || !url) return new Response(JSON.stringify({ error: 'Service unavailable' }), { status: 503, headers });
    const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: key },
      body: JSON.stringify({ email, password }),
    });
    const session = await response.json();
    // Only real answers from Supabase Auth are recorded; its own outages (5xx) are not login attempts.
    if (response.status < 500) await record(url, email, response.ok, clientIp(request), String(session?.error_code || session?.msg || ''));
    if (!response.ok) return new Response(JSON.stringify({ error: '登入失敗，請確認帳號和密碼。' }), { status: response.status, headers });
    return new Response(JSON.stringify({ key, access_token: session.access_token, refresh_token: session.refresh_token }), { status: 200, headers });
  } catch {
    return new Response(JSON.stringify({ error: '登入服務暫時無法使用。' }), { status: 500, headers });
  }
});
