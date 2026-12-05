/**
 * Cloudflare Pages Functions — 실시간 이벤트 트래킹 (alias)
 * POST /api/track { id:"cv-001", event:"click" | "wish" | "unwish" }
 * 실제 집계는 ranking.js 와 같은 KV 키를 사용합니다.
 */
export { onRequestPost } from './ranking.js';
