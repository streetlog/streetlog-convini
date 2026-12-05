/**
 * Cloudflare Pages Functions — 편의점 도감 랭킹 (실시간 주문 베스트 TOP 10)
 * KV 바인딩: WISHLIST_KV (Pages > Settings > Functions > KV namespace bindings)
 * KV가 없으면 { ok:false, fallback:true } 를 돌려주고, 프런트가 로컬 집계로 대체합니다.
 */
import { BASE } from '../_lib/seed.js';

const KEY = 'convini:v1:counts';
const SNAP = 'convini:v1:snapshot';
const SNAP_TTL_MS = 10 * 60 * 1000;
const EVENTS = { click: 2, wish: 1, unwish: -1 };

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function ranked(counts) {
  return Object.keys(BASE).map(id => {
    const c = counts[id] || {};
    const score = (BASE[id] || 0) + (Number(c.c) || 0) * 2 + (Number(c.w) || 0);
    return { id, score };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

async function readSnapshot(env) {
  try {
    const v = await env.WISHLIST_KV.get(SNAP, 'json');
    return v && typeof v === 'object' ? v : null;
  } catch (e) { return null; }
}
async function writeSnapshot(env, ranks) {
  try { await env.WISHLIST_KV.put(SNAP, JSON.stringify({ ranks, ts: Date.now() })); } catch (e) { }
}

export async function onRequestGet(context) {
  const { env } = context;
  if (!env || !env.WISHLIST_KV) return json({ ok: false, fallback: true });

  let counts = {};
  try {
    counts = (await env.WISHLIST_KV.get(KEY, 'json')) || {};
  } catch (e) {
    return json({ ok: false, fallback: true });
  }

  const full = ranked(counts);
  const top = full.slice(0, 10);

  let snap = await readSnapshot(env);
  const ranks = {};
  full.forEach((row, i) => { ranks[row.id] = i + 1; });
  if (!snap) {
    await writeSnapshot(env, ranks);
    snap = { ranks, ts: Date.now() };
  } else if (Date.now() - (snap.ts || 0) > SNAP_TTL_MS) {
    await writeSnapshot(env, ranks);
  }

  const items = top.map((row, i) => ({
    id: row.id, rank: i + 1, score: row.score,
    delta: snap.ranks[row.id] ? snap.ranks[row.id] - (i + 1) : 0,
  }));

  return json({ ok: true, updatedAt: counts.__updatedAt || Date.now(), total: full.length, items });
}

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!env || !env.WISHLIST_KV) return json({ ok: false, fallback: true });

  let body;
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'bad_json' }, 400); }

  const id = String(body && body.id || '');
  const event = String(body && body.event || '');
  if (!BASE[id]) return json({ ok: false, error: 'unknown_item' }, 400);
  if (!(event in EVENTS)) return json({ ok: false, error: 'unknown_event' }, 400);

  let counts = {};
  try { counts = (await env.WISHLIST_KV.get(KEY, 'json')) || {}; } catch (e) { counts = {}; }
  const row = counts[id] || { c: 0, w: 0 };
  if (event === 'click') row.c = (Number(row.c) || 0) + 1;
  if (event === 'wish') row.w = (Number(row.w) || 0) + 1;
  if (event === 'unwish') row.w = Math.max(0, (Number(row.w) || 0) - 1);
  counts[id] = row;
  counts.__updatedAt = Date.now();

  try { await env.WISHLIST_KV.put(KEY, JSON.stringify(counts)); }
  catch (e) { return json({ ok: false, error: 'kv_write_failed' }, 500); }
  return json({ ok: true, id, event, score: (BASE[id] || 0) + row.c * 2 + row.w });
}
