# 제휴 링크 넣는 법 (STREETLOG CONVINI)

상품 69개의 쿠팡 파트너스·네이버 쇼핑 커넥트 링크를 넣는 파일입니다.

## 순서

1. `links-template.csv` 를 엽니다. 열은 `id, store, category, name, local, coupangUrl, naverUrl`.
2. 링크가 있는 상품의 `coupangUrl`, `naverUrl` 칸에 주소를 넣습니다. (`https://` 로 시작)
3. 터미널에서:

```bash
node scripts/import-links.mjs
```

4. `public/assets/links.js` 가 새로 만들어지고, 사이트를 새로고침하면 카드와 상세 모달에 버튼이 나타납니다.

## 규칙

- **id 로 매칭합니다.** `store`, `category`, `name`, `local` 은 사람이 보기 위한 열이라 고쳐도 됩니다.
- URL이 비어 있으면 그 상품의 버튼은 **표시되지 않습니다.** (빈 버튼을 만들지 않습니다)
- 쿠팡만 넣으면 쿠팡 버튼만, 네이버만 넣으면 네이버 버튼만 나옵니다.
- `http(s)://` 가 아닌 값은 경고 후 건너뜁니다.
- 링크 클릭은 랭킹에 +2점으로 집계됩니다 (`data-buy` 속성).

## 배포 후

`links.js` 는 정적 파일이라 KV 없이도 동작합니다. 링크를 바꾸면 `node scripts/import-links.mjs` 실행 후 커밋·푸시하면 됩니다.

## 참고

- 쿠팡 파트너스: 상품 페이지의 `링크 생성` 으로 만든 짧은 링크(`https://link.coupang.com/a/...`)를 넣으면 됩니다.
- 네이버 쇼핑 커넥트: `https://shoppingconnect.naver.com/...` 형태의 링크.
- 같은 상품이라도 판매처·옵션이 여러 개일 수 있습니다. 가격이 비슷한 기본 옵션을 고르세요.
