/**
 * Cloudflare Pages Functions — 찜 코드 공유
 * POST  /api/wishlist  { action:"save", ids:[...] }  -> { ok:true, code:"SL-XXXXXX" }
 * GET   /api/wishlist?code=SL-XXXXXX                 -> { ok:true, ids:[...] }
 * KV(WISHLIST_KV)가 없으면 { ok:false, fallback:true } — 프런트가 로컬 코드(CV1…)로 대체합니다.
 */
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TTL = 60 * 60 * 24 * 180;

function newCode() {
  let out = '';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  for (let i = 0; i < 6; i++) out += ALPHABET[buf[i] % ALPHABET.length];
  return 'SL-' + out;
}

const keyOf = code => 'convini:wish:v1:' + code;

export async function onRequestGet(context) {
  const { request, env } = context;
  if (!env || !env.WISHLIST_KV) return json({ ok: false, fallback: true });

  const code = (new URL(request.url).searchParams.get('code') || '').trim().toUpperCase();
  if (!/^SL-[A-Z2-9]{6}$/.test(code)) return json({ ok: false, error: 'bad_code' }, 400);

  try {
    const v = await env.WISHLIST_KV.get(keyOf(code), 'json');
    if (!v || !Array.isArray(v.ids)) return json({ ok: false, error: 'not_found' }, 404);
    return json({ ok: true, code, ids: v.ids, savedAt: v.savedAt || null });
  } catch (e) {
    return json({ ok: false, fallback: true });
  }
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env || !env.WISHLIST_KV) return json({ ok: false, fallback: true });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad_json' }, 400); }
  if (!body || body.action !== 'save') return json({ ok: false, error: 'bad_action' }, 400);

  let ids = Array.isArray(body.ids) ? body.ids.filter(x => typeof x === 'string' && /^cv-\d{3}$/.test(x)) : [];
  ids = Array.from(new Set(ids)).slice(0, 400);
  if (!ids.length) return json({ ok: false, error: 'empty' }, 400);

  for (let i = 0; i < 5; i++) {
    const code = newCode();
    try {
      const exists = await env.WISHLIST_KV.get(keyOf(code));
      if (exists) continue;
      await env.WISHLIST_KV.put(keyOf(code), JSON.stringify({ ids, savedAt: Date.now() }), { expirationTtl: TTL });
      return json({ ok: true, code, count: ids.length });
    } catch (e) {
      return json({ ok: false, error: 'kv_write_failed' }, 500);
    }
  }
  return json({ ok: false, error: 'code_generation_failed' }, 500);
}
