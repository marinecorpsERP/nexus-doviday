// Міст «Реєстр ГО» → «Доповіді»: лічильник для пункту меню в Реєстрі.
// Перевіряє токен користувача Реєстру (проєкт GO-reestr), бере його пошту і повертає ЛИШЕ цифри з dv_badge(email).
// Жодних персональних даних назад не віддає. JWT перевіряємо самі (токен з іншого проєкту), тому verify_jwt = false.
const REESTR_URL = 'https://pbvlnjcutnehjcqimubz.supabase.co';
const REESTR_KEY = 'sb_publishable_toshCx7qTQ5KVNatDo69hQ_9Sn8W1pU'; // публічний ключ Реєстру (він і так у коді сайту)
const ORIGINS = ['https://goodrv-dot.github.io'];
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SRK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const cache = new Map<string, { email: string; exp: number }>();

function cors(origin: string | null) {
  const o = origin && ORIGINS.includes(origin) ? origin : ORIGINS[0];
  return { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
}
const json = (body: unknown, status: number, h: Record<string, string>) => new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req) => {
  const h = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const tok = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!tok || tok.length > 4000) return json({ visible: false, error: 'no_token' }, 401, h);
  try {
    let email = '';
    const c = cache.get(tok);
    if (c && c.exp > Date.now()) email = c.email;
    else {
      const r = await fetch(REESTR_URL + '/auth/v1/user', { headers: { apikey: REESTR_KEY, Authorization: 'Bearer ' + tok } });
      if (!r.ok) return json({ visible: false, error: 'bad_token' }, 401, h);
      const u = await r.json();
      email = String(u?.email || '').trim().toLowerCase();
      if (!email) return json({ visible: false }, 200, h);
      if (cache.size > 500) cache.clear();
      cache.set(tok, { email, exp: Date.now() + 5 * 60 * 1000 });
    }
    const r2 = await fetch(URL_ + '/rest/v1/rpc/dv_badge', {
      method: 'POST',
      headers: { apikey: SRK, Authorization: 'Bearer ' + SRK, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_email: email }),
    });
    if (!r2.ok) return json({ visible: false, error: 'erp' }, 502, h);
    const rows = await r2.json();
    const b = (Array.isArray(rows) ? rows[0] : rows) || {};
    return json({ visible: !!b.visible, open_today: b.open_today | 0, overdue: b.overdue | 0, missing: b.missing | 0 }, 200, h);
  } catch (_e) {
    return json({ visible: false, error: 'fail' }, 500, h);
  }
});
