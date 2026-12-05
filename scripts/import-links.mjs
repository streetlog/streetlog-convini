#!/usr/bin/env node
/**
 * links-template.csv 의 쿠팡/네이버 링크를 public/assets/links.js 로 반영합니다. (STREETLOG CONVINI)
 *
 * 사용법 (사이트 폴더 안에서):
 *   node scripts/import-links.mjs
 *   node scripts/import-links.mjs --csv links-template.csv --out public/assets/links.js
 *
 * - id 기준으로 매칭합니다. country, name 은 사람이 보기 위한 열이라 수정해도 됩니다.
 * - URL 이 비어 있으면 그 상품의 버튼은 표시되지 않습니다.
 * - http(s) 가 아닌 값은 경고 후 건너뜁니다.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const csvPath = resolve(here, '..', arg('--csv', 'links-template.csv'));
const outPath = resolve(here, '..', arg('--out', 'public/assets/links.js'));

function parseCSV(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(v => v.trim() !== ''));
}

const rows = parseCSV(readFileSync(csvPath, 'utf8'));
if (!rows.length) { console.error('CSV가 비어 있습니다:', csvPath); process.exit(1); }
const head = rows[0].map(h => h.trim());
const col = name => head.indexOf(name);
const cId = col('id'), cCoupang = col('coupangUrl'), cNaver = col('naverUrl');
if (cId < 0 || cCoupang < 0 || cNaver < 0) {
  console.error('CSV 헤더에 id, coupangUrl, naverUrl 열이 필요합니다. 현재:', head.join(', '));
  process.exit(1);
}

const links = {};
let filled = 0, skipped = 0;
for (const r of rows.slice(1)) {
  const id = (r[cId] || '').trim();
  if (!/^cv-\d{3}$/.test(id)) { if (id) console.warn('  · 알 수 없는 id:', id); continue; }
  const c = (r[cCoupang] || '').trim();
  const n = (r[cNaver] || '').trim();
  const entry = {};
  for (const [key, val] of [['coupangUrl', c], ['naverUrl', n]]) {
    if (!val) continue;
    if (!/^https?:\/\//i.test(val)) { console.warn(`  · ${id} ${key}: http(s) 주소가 아니어서 건너뜁니다 →`, val); skipped++; continue; }
    entry[key] = val;
  }
  if (Object.keys(entry).length) { links[id] = entry; filled++; }
}

const body = `/* STREETLOG CONVINI — 제휴 링크 (자동 생성: scripts/import-links.mjs)
   원본: links-template.csv · 마지막 반영: ${new Date().toISOString()}
   직접 고치지 말고 CSV를 수정한 뒤 스크립트를 다시 실행하세요. */
window.STREETLOG_LINKS = ${JSON.stringify(links, null, 2)};
`;
writeFileSync(outPath, body, 'utf8');
console.log(`✓ ${filled}개 상품의 링크를 ${outPath} 에 반영했습니다.`);
if (skipped) console.log(`  (형식이 맞지 않아 건너뛴 URL ${skipped}개)`);
if (!filled) console.log('  링크가 아직 없어 모든 쿠팡/네이버 버튼이 숨겨진 상태입니다.');
