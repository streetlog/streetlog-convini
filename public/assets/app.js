/* ============================================================================
   STREETLOG CONVINI — app
   ============================================================================ */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     COPY — 문구를 바꿀 때 이 블록만 고치면 됩니다.
     ------------------------------------------------------------------ */
  const COPY = {
    rankingLabel: '실시간 베스트 Top 10',
    rankingLive: '실시간 집계',
    rankingSub: '쿠팡·네이버 링크 클릭 +2점, 찜 +1점으로 실시간 집계됩니다.',
    heroTitle: '일본 편의점<br><em>도감</em>',
    heroLead: '여행지에서 하루에도 몇 번씩 문을 열게 되는 식당, 편의점.',
    heroBody: '세븐일레븐·패밀리마트·로손·미니스톱에서 꼭 사야 할 <strong>69가지</strong>를 실물 사진과 일본어 이름, 구매 팁으로 골랐습니다.',
    heroNote: '가격과 구성은 매장과 시기에 따라 변동될 수 있습니다.',
    feedTitle: '상품 둘러보기',
    feedSide: '매장과 카테고리를 좁혀 보세요. 사진을 누르면 상세 설명이 열립니다.',
    instaTitle: '추천 인스타그램 콘텐츠',
    instaSide: '더 자세한 컷과 영상은 @streetlog.kr 에서 이어집니다.',
  };

  /* ------------------------------ data ------------------------------ */
  const D = window.STREETLOG_DATA;
  const LINKS = window.STREETLOG_LINKS || {};
  const items = D.items.map(it => Object.assign({}, it, {
    coupangUrl: (LINKS[it.id] && LINKS[it.id].coupangUrl) || it.coupangUrl || '',
    naverUrl: (LINKS[it.id] && LINKS[it.id].naverUrl) || it.naverUrl || '',
  }));
  const byId = {};
  items.forEach(it => { byId[it.id] = it; });
  const TOTAL = items.length;
  const CAT_ALL = '전체';
  const STORE_ALL = '전체';
  const STORE_EN = {};
  D.stores.forEach(s => { STORE_EN[s.name] = s.en; });

  /* ------------------------------ utils ------------------------------ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = it => it.price ? '¥' + Number(it.price).toLocaleString('ko-KR') : '';
  const priceNone = () => '매장 가격 확인';
  const nowHM = d => new Date(d || Date.now()).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  const pageUrl = () => location.origin + location.pathname;

  function iconHeart() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-9.6A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 3.3c0 5-7.5 9.6-7.5 9.6Z"></path></svg>'; }
  function iconExt() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8"></path><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"></path></svg>'; }
  function iconArrow() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15M13 6l6 6-6 6"></path></svg>'; }
  function iconCheck() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"></path></svg>'; }

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function api(path, body) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(path, body ? {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal,
      } : { signal: ctrl.signal, headers: { accept: 'application/json' } });
      clearTimeout(timer);
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return null;
      return await res.json();
    } catch (e) { return null; }
  }

  /* ------------------------------ storage ------------------------------ */
  const K_WISH = 'streetlog.convini.wish.v1';
  const K_RANK = 'streetlog.convini.rank.v1';

  function readJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function writeJSON(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { } }

  let wishlist = readJSON(K_WISH, []);
  if (!Array.isArray(wishlist)) wishlist = [];
  wishlist = wishlist.filter(id => byId[id]);
  const isWished = id => wishlist.indexOf(id) >= 0;

  function persistWish() { writeJSON(K_WISH, wishlist); updateWishCount(); }
  function updateWishCount() {
    const el = $('#wishCount');
    if (!el) return;
    el.textContent = wishlist.length;
    el.hidden = wishlist.length === 0;
  }
  function toggleWish(id) {
    const idx = wishlist.indexOf(id);
    if (idx >= 0) {
      wishlist.splice(idx, 1);
      persistWish(); track(id, 'unwish'); toast('찜 목록에서 뺐어요');
    } else {
      wishlist.unshift(id);
      persistWish(); track(id, 'wish'); toast('찜 목록에 담았어요');
    }
    syncHearts(id);
    if (!$('#wishOverlay').hidden) renderWishBody();
    refreshRankingsSoon();
  }
  function syncHearts(id) {
    $$('[data-wish="' + id + '"]').forEach(btn => {
      const on = isWished(id);
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', on ? '찜 해제' : '찜하기');
    });
  }

  /* ------------------------------ ranking ------------------------------ */
  let events = readJSON(K_RANK, {});
  if (!events || typeof events !== 'object') events = {};

  function bumpLocal(id, event) {
    const e = events[id] || (events[id] = { click: 0, wish: 0 });
    if (event === 'click') e.click = (e.click || 0) + 1;
    if (event === 'wish') e.wish = (e.wish || 0) + 1;
    if (event === 'unwish') e.wish = Math.max(0, (e.wish || 0) - 1);
    writeJSON(K_RANK, events);
  }
  function track(id, event) {
    bumpLocal(id, event);
    api('/api/ranking', { id, event });
    refreshRankingsSoon();
  }

  function localRank() {
    const scored = items.map(it => {
      const e = events[it.id] || {};
      return { id: it.id, score: (it.base || 0) + (e.click || 0) * 2 + (e.wish || 0) };
    }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    return scored.slice(0, 10).map((s, i) => ({ id: s.id, score: s.score, rank: i + 1, delta: 0 }));
  }

  async function fetchRanking() {
    const r = await api('/api/ranking');
    if (r && r.ok && Array.isArray(r.items) && r.items.length) return { items: r.items, updatedAt: r.updatedAt || Date.now(), live: true };
    return { items: localRank(), updatedAt: Date.now(), live: false };
  }

  function storeEn(it) { return STORE_EN[it.store] || it.store; }

  function boardRowHTML(r) {
    const it = byId[r.id];
    if (!it) return '';
    const arrow = r.delta > 0 ? '▲' + r.delta : (r.delta < 0 ? '▼' + Math.abs(r.delta) : '');
    return '<button class="rb-row" type="button" data-open-item="' + it.id + '">' +
      '<span class="rb-rank">' + String(r.rank || 0).padStart(2, '0') + '</span>' +
      '<span class="rb-thumb"><img src="' + it.img + '" alt="" loading="lazy"></span>' +
      '<span class="rb-info"><span class="rb-name">' + esc(it.name) + '</span>' +
      '<span class="rb-store">' + esc(storeEn(it)) + (arrow ? '<em class="rb-move">' + arrow + '</em>' : '') + '</span></span>' +
      '</button>';
  }
  function rankItemHTML(r) {
    const it = byId[r.id];
    if (!it) return '';
    const cls = r.delta > 0 ? 'up' : (r.delta < 0 ? 'down' : '');
    const arrow = r.delta > 0 ? '▲' + r.delta : (r.delta < 0 ? '▼' + Math.abs(r.delta) : '—');
    return '<button class="rank-item" type="button" data-open-item="' + it.id + '">' +
      '<span class="rk-rank">' + String(r.rank || 0).padStart(2, '0') + '</span>' +
      '<span class="rk-thumb"><img src="' + it.img + '" alt="" loading="lazy"></span>' +
      '<span><span class="rk-name">' + esc(it.name) + '</span><span class="rk-sub">' + esc(it.store) + ' · ' + esc(it.cat) + '</span></span>' +
      '<span class="rk-score"><b>' + (r.score || 0) + '</b><span>SCORE</span><span class="rk-delta ' + cls + '">' + arrow + '</span></span>' +
      '</button>';
  }

  let rankData = null;
  async function paintRankings() {
    const data = await fetchRanking();
    rankData = data;
    const board = $('#rankBoard');
    const time = $('#rankTime');
    if (board) board.innerHTML = data.items.map(boardRowHTML).join('');
    if (time) time.textContent = COPY.rankingLive + ' · ' + nowHM(data.updatedAt);
    if (!$('#rankOverlay').hidden) paintDrawer();
  }
  let refreshTimer = null;
  function refreshRankingsSoon() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(paintRankings, 450);
  }
  function paintDrawer() {
    const host = $('#rankList');
    if (!host) return;
    if (!rankData) { host.innerHTML = '<div class="rank-empty">순위를 불러오는 중입니다…</div>'; return; }
    host.innerHTML = rankData.items.map(rankItemHTML).join('') ||
      '<div class="rank-empty">아직 집계된 주문이 없습니다.</div>';
  }

  /* ------------------------------ wishlist codes ------------------------------ */
  function encodeLocalCode(ids) {
    const idx = ids.map(id => items.findIndex(it => it.id === id)).filter(n => n >= 0).sort((a, b) => a - b);
    const compact = 'CV2' + idx.map(n => n.toString(36).padStart(2, '0')).join('');
    const bytes = new Uint8Array(Math.ceil(TOTAL / 8));
    ids.forEach(id => {
      const it = byId[id];
      if (!it) return;
      const idx = items.indexOf(it);
      bytes[idx >> 3] |= 1 << (idx & 7);
    });
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    const bitmap = 'CV1' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    return compact.length <= bitmap.length ? compact : bitmap;
  }
  function decodeLocalCode(code) {
    try {
      if (code.indexOf('CV2') === 0) {
        const body = code.slice(3);
        if (!/^[0-9a-z]+$/.test(body) || body.length % 2) return null;
        const out = [];
        for (let i = 0; i < body.length; i += 2) {
          const n = parseInt(body.slice(i, i + 2), 36);
          if (!items[n]) return null;
          out.push(items[n].id);
        }
        return Array.from(new Set(out));
      }
      const raw = code.slice(3).replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(raw + '='.repeat((4 - raw.length % 4) % 4));
      const out = [];
      for (let i = 0; i < TOTAL; i++) {
        if (bin.charCodeAt(i >> 3) & (1 << (i & 7))) out.push(items[i].id);
      }
      return out;
    } catch (e) { return null; }
  }

  async function issueCode() {
    if (!wishlist.length) { toast('찜한 상품이 없어요'); return; }
    const btn = $('#issueBtn');
    if (btn) { btn.disabled = true; btn.textContent = '발급 중…'; }
    let code = null, server = false;
    const r = await api('/api/wishlist', { action: 'save', ids: wishlist });
    if (r && r.ok && r.code) { code = r.code; server = true; }
    if (!code) code = encodeLocalCode(wishlist);
    const box = $('#codeBox');
    const share = $('#shareBtn');
    if (box) {
      box.textContent = code;
      box.classList.remove('empty-code');
      box.classList.toggle('long', code.length > 12);
      box.title = code;
      box.setAttribute('data-code', code);
    }
    if (share) share.hidden = false;
    if (btn) { btn.disabled = false; btn.textContent = '새 코드 발급'; }
    toast(server ? '찜 코드를 발급했어요' : '이 기기에서 쓸 수 있는 찜 코드를 만들었어요');
  }
  async function copyCode() {
    const box = $('#codeBox');
    const code = box && box.getAttribute('data-code');
    if (!code) { toast('먼저 찜 코드를 발급해 주세요'); return; }
    try { await navigator.clipboard.writeText(code); toast('찜 코드를 복사했어요'); }
    catch (e) {
      const r = document.createRange(); r.selectNodeContents(box);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      toast('코드를 선택했어요. 복사해 주세요');
    }
  }
  async function shareCode() {
    const box = $('#codeBox');
    const code = box && box.getAttribute('data-code');
    if (!code) { toast('먼저 찜 코드를 발급해 주세요'); return; }
    const url = pageUrl() + '#wishlist=' + encodeURIComponent(code);
    if (navigator.share) {
      try { await navigator.share({ title: 'STREETLOG 일본 편의점 도감', text: '내 찜 목록 코드: ' + code, url }); } catch (e) { }
    } else {
      try { await navigator.clipboard.writeText(url); toast('공유 링크를 복사했어요'); } catch (e) { toast('코드: ' + code); }
    }
  }
  async function loadCode(code) {
    code = (code || '').trim();
    if (!code) { toast('찜 코드를 입력해 주세요'); return 0; }
    let ids = null;
    if (/^CV[12]/.test(code)) ids = decodeLocalCode(code);
    else {
      const r = await api('/api/wishlist?code=' + encodeURIComponent(code));
      if (r && r.ok && Array.isArray(r.ids)) ids = r.ids;
    }
    if (!ids) { toast('코드를 확인해 주세요'); return 0; }
    ids = ids.filter(id => byId[id]);
    let added = 0;
    ids.slice().reverse().forEach(id => { if (!isWished(id)) { wishlist.unshift(id); added++; } });
    persistWish();
    if (added) {
      ids.forEach(syncHearts);
      renderWishBody();
      toast(added + '개를 찜 목록에 담았어요');
      refreshRankingsSoon();
    } else toast('이미 모두 담겨 있어요');
    return added;
  }

  /* ------------------------------ state ------------------------------ */
  const state = { store: STORE_ALL, cat: CAT_ALL, pb: false, ltd: false, q: '', limit: 24 };

  function filtered() {
    let list = items.slice();
    if (state.store !== STORE_ALL) list = list.filter(it => it.store === state.store);
    if (state.cat !== CAT_ALL) list = list.filter(it => it.cat === state.cat);
    if (state.pb) list = list.filter(it => it.pb);
    if (state.ltd) list = list.filter(it => it.limited);
    const q = state.q.trim().toLowerCase();
    if (q) {
      list = list.filter(it => (it.name + ' ' + it.local + ' ' + it.memo + ' ' + it.store + ' ' + it.cat + ' ' + it.tip).toLowerCase().indexOf(q) >= 0);
    }
    return list;
  }

  /* ------------------------------ render ------------------------------ */
  function renderShell() {
    const insta = D.insta.map(c =>
      '<a class="insta-card ' + esc(c.tone || '') + '" href="' + esc(c.url) + '" target="_blank" rel="noopener">' +
      '<span class="ig-ghost" aria-hidden="true">IG</span>' +
      '<div class="ig-top"><span class="ig-tag">' + esc(c.tag) + '</span><span class="ig-handle">@streetlog.kr</span></div>' +
      '<div><h3>' + esc(c.title) + '</h3><p>' + esc(c.desc) + '</p>' +
      '<span class="ig-arrow">VIEW ON INSTAGRAM' + iconArrow() + '</span></div>' +
      '</a>').join('');

    $('#app').innerHTML =
      '<section class="home">' +
      '<div class="wrap"><div class="hero">' +
      '<div class="hero-copy"><p class="eyebrow">Streetlog Convini — ' + esc(D.meta.updated.slice(0, 4)) + '</p>' +
      '<h1>' + COPY.heroTitle + '</h1>' +
      '<p class="hero-lede">' +
      '<span class="lede-line lede-lead">' + COPY.heroLead + '</span>' +
      '<span class="lede-line lede-body">' + COPY.heroBody + '</span>' +
      '<span class="lede-line lede-note">' + COPY.heroNote + '</span>' +
      '</p>' +
      '<p class="disclosure">' + esc(D.meta.disclosure) + '</p>' +
      '<div class="hero-steps">' +
      '<div><b>01</b><span>매장 고르기</span></div>' +
      '<div><b>02</b><span>사진으로 확인</span></div>' +
      '<div><b>03</b><span>찜하고 공유</span></div>' +
      '</div></div></div></div>' +

      '<section class="rankboard" id="ranking" aria-labelledby="rankBoardTitle">' +
      '<div class="wrap">' +
      '<div class="rb-head">' +
      '<div><p class="eyebrow">Live ranking</p>' +
      '<h2 class="rb-title" id="rankBoardTitle"><span class="live-dot" aria-hidden="true"></span>실시간 베스트 <em>Top 10</em></h2></div>' +
      '<div class="rb-side"><span class="rb-time" id="rankTime">' + COPY.rankingLive + '</span>' +
      '<button class="rb-all" type="button" data-open-rank="all">전체 순위</button></div>' +
      '</div>' +
      '<div class="rb-grid" id="rankBoard"></div>' +
      '<button class="rb-toggle" type="button" id="rankToggle" aria-expanded="false" aria-controls="rankBoard">6~10위 더 보기</button>' +
      '<p class="rb-note">' + esc(COPY.rankingSub) + '</p>' +
      '</div></section>' +

      '<section class="feed" id="feed"><div class="wrap">' +
      '<div class="sec-head"><div><p class="eyebrow">Browse the shelves</p><h2 class="sec-title">' + COPY.feedTitle + '</h2></div>' +
      '<p class="sec-side">' + esc(COPY.feedSide) + '</p></div>' +
      '<div class="filter-bar"><div class="wrap filter-in">' +
      '<div class="filter-row"><span class="filter-label">STORE</span><div class="chips" id="storeChips"></div>' +
      '<button class="chip chip-check" type="button" id="pbChip" aria-pressed="false"><span class="box">' + iconCheck() + '</span>PB</button>' +
      '<button class="chip chip-check" type="button" id="ltdChip" aria-pressed="false"><span class="box">' + iconCheck() + '</span>한정판</button>' +
      '<label class="filter-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.6-3.6"></path></svg>' +
      '<input id="listSearch" type="search" placeholder="이 도감에서 검색" autocomplete="off" aria-label="이 도감에서 검색"></label>' +
      '</div>' +
      '<div class="filter-row"><span class="filter-label">TYPE</span><div class="chips" id="catChips"></div>' +
      '<button class="filter-clear" type="button" id="filterReset" hidden>초기화</button></div>' +
      '</div></div>' +
      '<div class="results-head"><p class="results-count" id="resultsCount"></p>' +
      '<p class="results-note">사진을 누르면 상세 설명이 열립니다 · 가격은 일본 매장 기준</p></div>' +
      '<div id="gridWrap"></div><div class="more-wrap" id="moreWrap"></div>' +
      '</div><div class="feed-end"></div></section>' +

      '<section class="insta-sec" id="instagram"><div class="wrap">' +
      '<div class="sec-head"><div><p class="eyebrow">From the feed</p><h2 class="sec-title">' + COPY.instaTitle + '</h2></div>' +
      '<p class="sec-side">' + COPY.instaSide + '</p></div>' +
      '<div class="insta-grid">' + insta + '</div></div></section>';

    $('#footDisclosure').textContent = D.meta.disclosure;
    $('#footCopy').textContent = D.meta.copyright;
    $('#infoMeta').textContent = '업데이트 ' + D.meta.updated + ' · 상품 ' + TOTAL + '종 · @streetlog.kr';

    renderFilters();
    renderGrid();
    updateWishCount();
    paintRankings();
  }

  function syncChipHint(el) {
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    const overflowing = max > 2;
    el.classList.toggle('has-more', overflowing && el.scrollLeft < max - 2);
    el.classList.toggle('has-prev', overflowing && el.scrollLeft > 2);
  }
  function syncChipHints() {
    ['#storeChips', '#catChips'].forEach(sel => {
      const el = $(sel);
      if (!el) return;
      if (!el._hintBound) {
        el._hintBound = true;
        el.addEventListener('scroll', () => syncChipHint(el), { passive: true });
      }
      syncChipHint(el);
    });
  }

  function renderFilters() {
    $('#storeChips').innerHTML = D.stores.map(s => {
      const n = s.id === 'all' ? TOTAL : items.filter(it => it.store === s.name).length;
      const label = s.id === 'all' ? '전체' : s.name;
      return '<button class="chip' + (state.store === (s.id === 'all' ? STORE_ALL : s.name) ? ' active' : '') +
        '" type="button" data-store="' + esc(s.id === 'all' ? STORE_ALL : s.name) + '">' + esc(label) +
        '<span class="n">' + n + '</span></button>';
    }).join('');
    $('#catChips').innerHTML = [CAT_ALL].concat(D.categories).map(c => {
      const n = c === CAT_ALL ? TOTAL : items.filter(it => it.cat === c).length;
      return '<button class="chip' + (state.cat === c ? ' active' : '') + '" type="button" data-cat="' + esc(c) + '">' +
        esc(c) + '<span class="n">' + n + '</span></button>';
    }).join('');
    $('#pbChip').classList.toggle('active', state.pb);
    $('#pbChip').setAttribute('aria-pressed', state.pb ? 'true' : 'false');
    $('#ltdChip').classList.toggle('active', state.ltd);
    $('#ltdChip').setAttribute('aria-pressed', state.ltd ? 'true' : 'false');
    const reset = $('#filterReset');
    if (reset) reset.hidden = !(state.store !== STORE_ALL || state.cat !== CAT_ALL || state.pb || state.ltd || state.q);
    syncChipHints();
  }

  function buyHTML(it, cls) {
    if (!it.coupangUrl && !it.naverUrl) return '';
    return '<div class="' + (cls || 'card-buy') + '">' +
      (it.coupangUrl ? '<a class="buy buy-coupang" href="' + esc(it.coupangUrl) + '" target="_blank" rel="noopener sponsored" data-buy="coupang" data-id="' + it.id + '">쿠팡' + iconExt() + '</a>' : '') +
      (it.naverUrl ? '<a class="buy buy-naver" href="' + esc(it.naverUrl) + '" target="_blank" rel="noopener sponsored" data-buy="naver" data-id="' + it.id + '">네이버' + iconExt() + '</a>' : '') +
      '</div>';
  }

  function cardHTML(it) {
    const on = isWished(it.id);
    const price = money(it);
    const flags = (it.pb ? '<span class="flag pb">PB</span>' : '') + (it.limited ? '<span class="flag ltd">한정판</span>' : '');
    return '<article class="card" data-open-item="' + it.id + '" role="button" tabindex="0" aria-label="' + esc(it.name) + ' 상세 보기">' +
      '<div class="card-media">' +
      '<img src="' + it.img + '" alt="' + esc(it.name) + '" loading="lazy" decoding="async">' +
      '<span class="card-no">' + String(it.seq).padStart(3, '0') + '</span>' +
      (flags ? '<span class="card-flags">' + flags + '</span>' : '') +
      '<button class="heart' + (on ? ' on' : '') + '" type="button" data-wish="' + it.id + '" aria-pressed="' + on + '" aria-label="' + (on ? '찜 해제' : '찜하기') + '">' + iconHeart() + '</button>' +
      '</div>' +
      '<div class="card-body">' +
      '<p class="card-store">' + esc(it.store) + '<span class="dot"></span><span class="cat">' + esc(it.cat) + '</span></p>' +
      '<h3 class="card-name">' + esc(it.name) + '</h3>' +
      '<p class="card-local">' + esc(it.local) + '</p>' +
      '<p class="card-memo">' + esc(it.memo) + '</p>' +
      '<div class="card-meta">' + (price ? '<span class="card-price">' + price + '<small>' + esc(it.pricenote || '세금 포함') + '</small></span>' : '<span class="card-price none">' + priceNone() + '</span>') +
      '<span class="tag">' + esc(it.cat) + '</span></div>' + buyHTML(it) +
      '</div></article>';
  }

  function renderGrid() {
    const list = filtered();
    const shown = list.slice(0, state.limit);
    const wrap = $('#gridWrap');
    if (!wrap) return;
    wrap.innerHTML = shown.length
      ? '<div class="grid">' + shown.map(cardHTML).join('') + '</div>'
      : '<div class="empty"><p class="em-eyebrow">NO ITEMS</p><h3>조건에 맞는 상품이 없어요</h3><p>필터를 초기화하거나 다른 검색어로 찾아보세요.</p></div>';
    const count = $('#resultsCount');
    if (count) {
      const tags = [state.store !== STORE_ALL ? state.store : '', state.cat !== CAT_ALL ? state.cat : '',
        state.pb ? 'PB' : '', state.ltd ? '한정판' : ''].filter(Boolean).join(' · ');
      count.innerHTML = '<b>' + list.length + '</b> ITEMS' + (tags ? ' · ' + esc(tags) : '');
    }
    const more = $('#moreWrap');
    if (more) {
      more.innerHTML = list.length > state.limit
        ? '<button class="more-btn" type="button" id="moreBtn">더 보기 <span>' + shown.length + ' / ' + list.length + '</span></button>'
        : (list.length ? '<p style="font-size:10.5px;letter-spacing:.14em;color:var(--sub-2)">END OF LIST — ' + list.length + ' ITEMS</p>' : '');
    }
    renderFilters();
    updateWishCount();
  }

  /* ------------------------------ item detail ------------------------------ */
  let lastFocus = null;

  function openItem(id) {
    const it = byId[id];
    if (!it) return;
    lastFocus = document.activeElement;
    $('#itemMedia').innerHTML = '<span class="im-no">' + String(it.seq).padStart(3, '0') + ' / ' + String(TOTAL).padStart(3, '0') + '</span>' +
      '<img src="' + it.img + '" alt="' + esc(it.name) + '">';
    const on = isWished(it.id);
    const price = money(it);
    $('#itemBody').innerHTML =
      '<div class="item-store"><span class="badge-store">' + esc(it.store) + '</span><span class="badge-cat">' + esc(it.cat) + '</span></div>' +
      '<h2 class="item-title" id="itemTitle">' + esc(it.name) + '</h2>' +
      '<p class="item-local">' + esc(it.local) + '</p>' +
      '<div class="item-tags">' + (it.pb ? '<span class="flag pb">PB · 편의점 자체 브랜드</span>' : '') + (it.limited ? '<span class="flag ltd">한정판</span>' : '') + '</div>' +
      '<p class="item-memo">' + esc(it.memo) + '</p>' +
      '<div class="item-tip"><b>BUYING TIP</b>' + esc(it.tip) + '</div>' +
      '<div class="item-price' + (price ? '' : ' none') + '">' + (price ? '<b>' + price + '</b><span>일본 매장 기준 · ' + esc(it.pricenote || '세금 포함') + '</span>' : '<b>매장 가격 확인</b><span>매장·시기별로 다릅니다</span>') + '</div>' +
      '<div class="item-actions">' +
      '<button class="btn ' + (on ? 'btn-cobalt' : '') + '" type="button" data-wish="' + it.id + '" aria-pressed="' + on + '">' + iconHeart() + (on ? '찜 해제' : '찜 목록에 담기') + '</button>' +
      (it.coupangUrl ? '<a class="buy buy-coupang" href="' + esc(it.coupangUrl) + '" target="_blank" rel="noopener sponsored" data-buy="coupang" data-id="' + it.id + '">쿠팡에서 보기' + iconExt() + '</a>' : '') +
      (it.naverUrl ? '<a class="buy buy-naver" href="' + esc(it.naverUrl) + '" target="_blank" rel="noopener sponsored" data-buy="naver" data-id="' + it.id + '">네이버에서 보기' + iconExt() + '</a>' : '') +
      '</div>' +
      '<p class="item-src">상품 정보 출처 · <a href="' + esc(it.src) + '" target="_blank" rel="noopener">공식 상품 페이지</a></p>';
    $('#itemOverlay').hidden = false;
    document.body.classList.add('lock');
    localStorage.setItem('streetlog.convini.lastitem', it.id);
  }
  function closeItem() {
    $('#itemOverlay').hidden = true;
    if ($('#searchOverlay').hidden && $('#rankOverlay').hidden && $('#wishOverlay').hidden && $('#infoOverlay').hidden) document.body.classList.remove('lock');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  /* ------------------------------ search ------------------------------ */
  function openSearch() {
    $('#searchOverlay').hidden = false;
    document.body.classList.add('lock');
    const input = $('#searchInput');
    input.value = '';
    renderSearch('');
    setTimeout(() => input.focus(), 30);
  }
  function closeSearch() {
    $('#searchOverlay').hidden = true;
    if ($('#rankOverlay').hidden && $('#wishOverlay').hidden && $('#infoOverlay').hidden) document.body.classList.remove('lock');
  }
  function searchPool(q) {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return items.map(it => {
      const hay = (it.name + ' ' + it.local + ' ' + it.memo + ' ' + it.store + ' ' + it.cat + ' ' + it.tip).toLowerCase();
      const name = (it.name + ' ' + it.local).toLowerCase();
      return { it, score: name.indexOf(s) === 0 ? 3 : (name.indexOf(s) > -1 ? 2 : (hay.indexOf(s) > -1 ? 1 : 0)) };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || (a.it.seq - b.it.seq)).map(x => x.it);
  }
  function renderSearch(q) {
    const host = $('#searchResults');
    const s = q.trim();
    if (!s) {
      host.innerHTML = '<div class="suggest-wrap"><p class="suggest-title">TRENDING SEARCHES</p><div class="suggest-chips">' +
        ['타마고 산도', '파미치키', '가라아게쿤', '모치 식감 롤', '오뎅', '푸딩', '딸기우유', '우동', 'PB', '한정판'].map(t =>
          '<button class="chip" type="button" data-suggest="' + t + '">' + t + '</button>').join('') + '</div></div>';
      return;
    }
    const found = searchPool(s);
    if (!found.length) {
      host.innerHTML = '<div class="sr-empty">‘' + esc(s) + '’에 맞는 상품이 없습니다.<br>상품명이나 일본어 이름, 매장 이름으로 다시 찾아보세요.</div>';
      return;
    }
    host.innerHTML = '<div class="sr-group"><div class="sr-group-head"><span>SEARCH RESULTS</span><span>' + found.length + ' ITEMS</span></div>' +
      found.slice(0, 20).map(it =>
        '<button class="sr-item" type="button" data-open-item="' + it.id + '">' +
        '<span class="sr-thumb"><img src="' + it.img + '" alt="" loading="lazy"></span>' +
        '<span class="sr-info"><span class="sr-name">' + esc(it.name) + '</span><span class="sr-sub">' + esc(it.store) + ' · ' + esc(it.cat) + ' · ' + esc(it.local) + '</span></span>' +
        '<span class="sr-cat">' + esc(STORE_EN[it.store] || '') + '</span></button>').join('') +
      (found.length > 20 ? '<p style="padding:12px 22px;font-size:10.5px;color:var(--sub-2)">상위 20개만 표시했습니다. 검색어를 좁혀 보세요.</p>' : '') +
      '</div>';
  }

  /* ------------------------------ wishlist panel ------------------------------ */
  function openWish() {
    $('#wishOverlay').hidden = false;
    document.body.classList.add('lock');
    renderWishBody();
  }
  function closeWish() {
    $('#wishOverlay').hidden = true;
    if ($('#searchOverlay').hidden && $('#rankOverlay').hidden && $('#infoOverlay').hidden) document.body.classList.remove('lock');
  }
  function wishRowHTML(it) {
    const price = money(it);
    return '<div class="wish-row" id="wish-' + it.id + '">' +
      '<div class="wish-thumb"><img src="' + it.img + '" alt="' + esc(it.name) + '" loading="lazy"></div>' +
      '<div class="wish-info"><p class="w-store">' + esc(it.store) + ' · ' + esc(it.cat) + '</p>' +
      '<h3>' + esc(it.name) + '</h3><p class="w-local">' + esc(it.local) + '</p>' +
      '<p class="w-memo">' + esc(it.memo) + '</p></div>' +
      '<div class="wish-actions">' + (price ? '<span class="wish-price">' + price + '</span>' : '') +
      '<button class="btn btn-sm" type="button" data-open-item="' + it.id + '">보기</button>' +
      '<button class="wish-remove" type="button" data-wish="' + it.id + '" aria-label="찜 해제"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M8 7l1 13h6l1-13"></path></svg></button>' +
      '</div></div>';
  }
  function renderWishBody() {
    const host = $('#wishBody');
    if (!host) return;
    const list = wishlist.map(id => byId[id]).filter(Boolean);
    if (!list.length) {
      host.innerHTML = '<div class="wish-empty"><p class="big">아직 담은 상품이 없어요.</p><p>도감에서 하트를 눌러 찜해 보세요. 찜한 상품은 실시간 순위에도 반영됩니다.</p>' +
        '<button class="btn btn-cobalt" type="button" data-close-wish>상품 둘러보기</button></div>';
      return;
    }
    host.innerHTML = '<div class="wish-list">' + list.map(wishRowHTML).join('') + '</div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:16px 0 4px;flex-wrap:wrap">' +
      '<span style="font-size:11px;color:var(--sub)">' + list.length + '개 찜함 · 찜 코드로 저장할 수 있어요</span>' +
      '<button class="btn btn-ghost btn-sm" type="button" id="clearWish">찜 목록 비우기</button></div>';
    updateWishCount();
  }

  /* ------------------------------ info ------------------------------ */
  function openInfo() { $('#infoOverlay').hidden = false; document.body.classList.add('lock'); }
  function closeInfo() {
    $('#infoOverlay').hidden = true;
    if ($('#searchOverlay').hidden && $('#rankOverlay').hidden && $('#wishOverlay').hidden) document.body.classList.remove('lock');
  }

  /* ------------------------------ events ------------------------------ */
  document.addEventListener('click', function (e) {
    const t = e.target;

    const wish = t.closest('[data-wish]');
    if (wish) { e.preventDefault(); e.stopPropagation(); toggleWish(wish.getAttribute('data-wish')); return; }

    const buy = t.closest('[data-buy]');
    if (buy) { const id = buy.getAttribute('data-id'); if (id) track(id, 'click'); return; }

    const store = t.closest('[data-store]');
    if (store) {
      state.store = store.getAttribute('data-store'); state.limit = 24; renderGrid(); return;
    }
    const cat = t.closest('[data-cat]');
    if (cat) { state.cat = cat.getAttribute('data-cat'); state.limit = 24; renderGrid(); return; }
    if (t.closest('#pbChip')) { state.pb = !state.pb; state.limit = 24; renderGrid(); return; }
    if (t.closest('#ltdChip')) { state.ltd = !state.ltd; state.limit = 24; renderGrid(); return; }
    if (t.closest('#filterReset')) {
      state.store = STORE_ALL; state.cat = CAT_ALL; state.pb = false; state.ltd = false; state.q = ''; state.limit = 24;
      const s = $('#listSearch'); if (s) s.value = '';
      renderGrid(); return;
    }
    if (t.closest('#moreBtn')) { state.limit += 24; renderGrid(); return; }
    if (t.closest('#rankToggle')) {
      const btn = t.closest('#rankToggle');
      const open = $('#ranking').classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      btn.textContent = open ? '6~10위 접기' : '6~10위 더 보기';
      return;
    }

    const open = t.closest('[data-open-item]');
    if (open) {
      if (t.closest('#wishOverlay')) closeWish();
      if (t.closest('#searchOverlay')) closeSearch();
      openItem(open.getAttribute('data-open-item')); return;
    }
    if (t.closest('[data-open-rank]')) {
      const host = $('#rankOverlay'); host.hidden = false; document.body.classList.add('lock');
      paintDrawer(); if (!rankData) paintRankings(); return;
    }
    if (t.closest('[data-open-search]')) { openSearch(); return; }
    if (t.closest('[data-open-wish]')) { openWish(); return; }
    if (t.closest('[data-open-info]')) { openInfo(); return; }

    if (t.closest('[data-close-search]') || (t.id === 'searchOverlay' && t === e.target)) { closeSearch(); return; }
    if (t.closest('[data-close-rank]') || (t.id === 'rankOverlay' && t === e.target)) { $('#rankOverlay').hidden = true; document.body.classList.remove('lock'); return; }
    if (t.closest('[data-close-item]') || (t.id === 'itemOverlay' && t === e.target)) { closeItem(); return; }
    if (t.closest('[data-close-wish]') || (t.id === 'wishOverlay' && t === e.target)) { closeWish(); return; }
    if (t.closest('[data-close-info]') || (t.id === 'infoOverlay' && t === e.target)) { closeInfo(); return; }

    if (t.closest('#rankToWish')) { $('#rankOverlay').hidden = true; openWish(); return; }
    if (t.closest('[data-suggest]')) {
      const q = t.getAttribute('data-suggest');
      $('#searchInput').value = q; renderSearch(q); $('#searchInput').focus(); return;
    }
    if (t.closest('#issueBtn')) { issueCode(); return; }
    if (t.closest('#copyBtn')) { copyCode(); return; }
    if (t.closest('#shareBtn')) { shareCode(); return; }
    if (t.closest('#loadBtn')) { loadCode($('#loadInput').value); return; }
    if (t.closest('#clearWish')) {
      if (wishlist.length && confirm('찜 목록을 모두 비울까요? 이 기기에서만 삭제되며 되돌릴 수 없습니다.')) {
        wishlist = []; persistWish(); renderWishBody(); toast('찜 목록을 비웠어요');
      }
      return;
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (!$('#itemOverlay').hidden) { closeItem(); return; }
      if (!$('#searchOverlay').hidden) { closeSearch(); return; }
      if (!$('#rankOverlay').hidden) { $('#rankOverlay').hidden = true; document.body.classList.remove('lock'); return; }
      if (!$('#wishOverlay').hidden) { closeWish(); return; }
      if (!$('#infoOverlay').hidden) { closeInfo(); return; }
    }
    if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) { e.preventDefault(); openSearch(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('card')) {
      e.preventDefault(); openItem(e.target.getAttribute('data-open-item'));
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target.id === 'searchInput') renderSearch(e.target.value);
    if (e.target.id === 'listSearch') { state.q = e.target.value; state.limit = 24; renderGrid(); }
  });

  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'searchInput' && e.key === 'Enter') {
      const first = document.querySelector('#searchResults [data-open-item]');
      if (first) { e.preventDefault(); openItem(first.getAttribute('data-open-item')); }
    }
    if (e.target.id === 'loadInput' && e.key === 'Enter') { e.preventDefault(); loadCode(e.target.value); }
  });

  /* ------------------------------ boot ------------------------------ */
  renderShell();

  // 공유 링크(#wishlist=CODE)로 들어오면 찜 목록을 자동으로 불러옵니다.
  const m = location.hash.match(/^#wishlist=(.+)$/);
  if (m) {
    setTimeout(() => {
      openWish();
      const input = $('#loadInput');
      if (input) input.value = decodeURIComponent(m[1]);
      loadCode(decodeURIComponent(m[1]));
    }, 200);
  }

  setInterval(function () { if (!document.hidden) paintRankings(); }, 60000);

  window.addEventListener('resize', syncChipHints);

  window.addEventListener('storage', function (e) {
    if (e.key === K_WISH) {
      wishlist = readJSON(K_WISH, []).filter(id => byId[id]);
      updateWishCount();
      if (!$('#wishOverlay').hidden) renderWishBody();
      renderGrid();
    }
  });

  window.STREETLOG_CONVINI = { items, byId, wishlist: () => wishlist.slice(), state, encodeLocalCode, decodeLocalCode, COPY };
})();
