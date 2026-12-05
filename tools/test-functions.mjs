/**
 * Cloudflare Pages Functions 로컬 단위 테스트 (KV는 메모리 Map으로 대체)
 *   node tools/test-functions.mjs
 */
import * as ranking from '../functions/api/ranking.js';
import * as wishlist from '../functions/api/wishlist.js';
import * as track from '../functions/api/track.js';
import { BASE } from '../functions/_lib/seed.js';

let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('ok  :', name); }
  else { fail++; console.log('FAIL:', name, detail); }
};
const body = async res => await res.json();

function makeKV() {
  const m = new Map();
  return {
    async get(k, type) { const v = m.get(k); if (v == null) return null; return type === 'json' ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, v); },
    _map: m,
  };
}

const ids = Object.keys(BASE);
const env = { WISHLIST_KV: makeKV() };
const getRanking = async e => body(await ranking.onRequestGet({ request: new Request('https://x/api/ranking'), env: e }));
const postRanking = async (id, event, e = env) => body(await ranking.onRequestPost({
  request: new Request('https://x/api/ranking', { method: 'POST', body: JSON.stringify({ id, event }) }), env: e,
}));

// ---------- seed
{
  check('seed: 상품 69종', ids.length === 69, ids.length);
  check('seed: cv-XXX 형식', ids.every(id => /^cv-\d{3}$/.test(id)), ids.filter(id => !/^cv-\d{3}$/.test(id)));
  check('seed: 기본 점수 범위', ids.every(id => BASE[id] > 0 && BASE[id] <= 1000), [Math.min(...Object.values(BASE)), Math.max(...Object.values(BASE))]);
}

// ---------- KV 없음
{
  const j = await body(await ranking.onRequestGet({ request: new Request('https://x/api/ranking'), env: {} }));
  check('KV 없음: ranking GET fallback', j.ok === false && j.fallback === true, JSON.stringify(j));
  const w = await body(await wishlist.onRequestPost({
    request: new Request('https://x/api/wishlist', { method: 'POST', body: JSON.stringify({ action: 'save', ids: ['cv-001'] }) }), env: {},
  }));
  check('KV 없음: wishlist POST fallback', w.ok === false && w.fallback === true, JSON.stringify(w));
}

// ---------- 랭킹
{
  const j = await getRanking(env);
  check('ranking GET: ok + TOP 10', j.ok && j.items.length === 10, j.items && j.items.length);
  check('ranking GET: total 69', j.total === 69, j.total);
  check('ranking GET: rank 1..10', j.items.map(x => x.rank).join(',') === '1,2,3,4,5,6,7,8,9,10', j.items.map(x => x.rank));
  check('ranking GET: 점수 내림차순', j.items.every((x, i) => i === 0 || j.items[i - 1].score >= x.score), j.items.map(x => x.score));

  const a = await postRanking('cv-001', 'click');
  const b = await postRanking('cv-001', 'click');
  check('ranking POST: 클릭 +2', a.ok && b.score === a.score + 2, JSON.stringify([a, b]));
  const w = await postRanking('cv-002', 'wish');
  check('ranking POST: 찜 +1', w.ok && w.score === BASE['cv-002'] + 1, JSON.stringify(w));
  const u = await postRanking('cv-002', 'unwish');
  check('ranking POST: 찜 취소 -1', u.ok && u.score === BASE['cv-002'], JSON.stringify(u));
  const u2 = await postRanking('cv-003', 'unwish');
  check('ranking POST: 음수 방지', u2.ok && u2.score === BASE['cv-003'], u2.score);

  const after = await getRanking(env);
  check('ranking GET: 클릭 반영', after.items.some(x => x.id === 'cv-001'), after.items.map(x => x.id).slice(0, 3));
  check('ranking GET: updatedAt', typeof after.updatedAt === 'number');

  const bad = await ranking.onRequestPost({ request: new Request('https://x/api/ranking', { method: 'POST', body: JSON.stringify({ id: 'zz-999', event: 'click' }) }), env });
  check('ranking POST: 없는 상품 400', bad.status === 400, bad.status);
  const bad2 = await ranking.onRequestPost({ request: new Request('https://x/api/ranking', { method: 'POST', body: JSON.stringify({ id: 'cv-001', event: 'hack' }) }), env });
  check('ranking POST: 잘못된 이벤트 400', bad2.status === 400, bad2.status);
  const bad3 = await ranking.onRequestPost({ request: new Request('https://x/api/ranking', { method: 'POST', body: 'not-json' }), env });
  check('ranking POST: 잘못된 JSON 400', bad3.status === 400, bad3.status);
  check('track 별칭: onRequestPost 존재', typeof track.onRequestPost === 'function');
}

// ---------- 찜 코드
{
  const wanted = ['cv-001', 'cv-030', 'cv-090'];
  const saved = await body(await wishlist.onRequestPost({
    request: new Request('https://x/api/wishlist', { method: 'POST', body: JSON.stringify({ action: 'save', ids: wanted }) }), env,
  }));
  check('wishlist: 코드 발급', saved.ok && /^SL-[A-Z2-9]{6}$/.test(saved.code), JSON.stringify(saved));
  check('wishlist: 개수', saved.count === 3, saved.count);

  const got = await body(await wishlist.onRequestGet({ request: new Request('https://x/api/wishlist?code=' + saved.code), env }));
  check('wishlist: 코드로 복원', got.ok && JSON.stringify(got.ids) === JSON.stringify(wanted), JSON.stringify(got));

  const dup = await body(await wishlist.onRequestPost({
    request: new Request('https://x/api/wishlist', { method: 'POST', body: JSON.stringify({ action: 'save', ids: ['cv-001', 'cv-001', 'cv-002'] }) }), env,
  }));
  const dupGot = await body(await wishlist.onRequestGet({ request: new Request('https://x/api/wishlist?code=' + dup.code), env }));
  check('wishlist: 중복 제거', dupGot.ids.length === 2, dupGot.ids);

  const badCode = await wishlist.onRequestGet({ request: new Request('https://x/api/wishlist?code=SL-XXXXXX'), env });
  check('wishlist: 없는 코드 404', badCode.status === 404, badCode.status);
  const badFormat = await wishlist.onRequestGet({ request: new Request('https://x/api/wishlist?code=hello'), env });
  check('wishlist: 형식 오류 400', badFormat.status === 400, badFormat.status);
  const empty = await wishlist.onRequestPost({ request: new Request('https://x/api/wishlist', { method: 'POST', body: JSON.stringify({ action: 'save', ids: [] }) }), env });
  check('wishlist: 빈 목록 400', empty.status === 400, empty.status);
  const foreign = await wishlist.onRequestPost({ request: new Request('https://x/api/wishlist', { method: 'POST', body: JSON.stringify({ action: 'save', ids: ['jp-001'] }) }), env });
  check('wishlist: 다른 사이트 id 거부', foreign.status === 400, foreign.status);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
