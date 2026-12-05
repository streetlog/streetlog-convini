# STREETLOG CONVINI — 일본 편의점 도감

`@streetlog.kr` 팔로워용 단독 웹사이트입니다. 세븐일레븐·패밀리마트·로손·미니스톱과 편의점 어디에나 있는 브랜드 상품 **69가지**를 사진·일본어 이름·가격·구매 팁과 함께 정리했습니다.

- 디자인: `streetlog-shopping` 과 같은 Cobalt Navy(`#1D4ED8`) 에디토리얼 시스템
- 기능: 매장/카테고리 필터, PB·한정판 필터, 상품 상세 모달, 통합 검색, 실시간 주문 베스트 TOP 10, 찜 목록 + 찜 코드(`SL-XXXXXX`) 공유, 인스타 콘텐츠 섹션
- 수익화: `links.js` 에 URL을 채우면 카드·상세에 쿠팡/네이버 버튼이 나타납니다.

## 배포 상태 (2026-12-05)

- 라이브: <https://streetlog-convini.pages.dev> (Cloudflare Pages 프로젝트 `streetlog-convini`, 프로덕션 브랜치 `main`)
- 저장소: <https://github.com/streetlog/streetlog-convini> (Public)
- KV: `streetlog-convini-kv` — `WISHLIST_KV` 로 바인딩(`wrangler.toml`, id `7cbbd9af7a674baaa641e50a5d3b4364`)
- 이 프로젝트는 Git 자동 배포가 연결되어 있지 않습니다. 수정 후 반영은 아래처럼 직접 배포합니다.

```bash
cd site
npx wrangler pages deploy public --project-name streetlog-convini --branch main
```

## 폴더 구조

```
site/
  public/                 # Cloudflare Pages 출력 폴더 (wrangler.toml: pages_build_output_dir)
    index.html
    _headers
    assets/
      data.js             # 상품 데이터 (tools/make_site_data.py 로 생성)
      links.js            # 제휴 링크 (links-template.csv → scripts/import-links.mjs)
      app.js, styles.css
      fonts/Baskervville-VF.ttf
    images/convini/       # 상품 누끼 PNG 69장 (800×800 RGBA)
  functions/
    _lib/seed.js          # 랭킹 기본 점수 (생성 파일)
    api/ranking.js        # GET TOP 10 / POST 이벤트 집계
    api/track.js          # ranking POST 별칭
    api/wishlist.js       # 찜 코드 저장·조회 (SL-XXXXXX)
  scripts/import-links.mjs
  tools/test-functions.mjs
  tools/verify.py
  links-template.csv
  wrangler.toml
tools/                    # 제작 파이프라인 (배포 대상 아님)
  crawl.py                # 편의점 공식 상품 목록 수집
  build_catalog.py        # 상품 선정 + 원본 이미지 다운로드 → raw/items.json
  cutout.py               # rembg 누끼 → 800×800 PNG + 콘택트시트
  make_site_data.py       # items.json → data.js, seed.js
verify/                   # 검증 스크린샷, verification-report.json
```

## 로컬에서 보기

```bash
cd site/public && python3 -m http.server 8080
# http://localhost:8080
```

정적 서버에는 Functions가 없으므로 랭킹은 로컬 집계로, 찜 코드는 `CV1…` 로컬 코드로 동작합니다(배포 후 KV를 연결하면 서버 코드로 바뀝니다).

## 배포 (Cloudflare Pages)

1. 이 `site/` 폴더를 GitHub 저장소로 올립니다(예: `streetlog/convini-guide`).
2. Cloudflare Pages → **Create project** → 저장소 선택.
   - Framework preset: **None**
   - Build command: *(비움)*
   - Build output directory: **public**
3. 실시간 랭킹·찜 코드 공유를 쓰려면 **Settings → Functions → KV namespace bindings** 에서
   `WISHLIST_KV` 를 연결합니다. 연결 후 `wrangler.toml` 의 `[[kv_namespaces]]` 주석을 풀고 id를 채웁니다.
4. 프로젝트 이름을 `streetlog-convini` 로 만들면 `https://streetlog-convini.pages.dev` 가 됩니다.

KV가 없어도 사이트는 정상 동작합니다(로컬 랭킹·로컬 찜 코드). 침묵 실패 없이 `{"ok":false,"fallback":true}` 로 응답하고 프런트가 대체합니다.

## 상품 추가·수정

1. `tools/crawl.py` — 편의점 공식 상품 목록을 다시 받습니다(`raw/candidates.json`).
2. `tools/build_catalog.py` — `P` 목록에 상품을 추가/수정합니다. 형식:
   `(id, 매장, 카테고리 페이지, 코드, 카테고리, 한글명, 일본어명, 설명, 팁, {pb/limited})`
   id는 반드시 `cv-###` 형식이어야 합니다(찜 코드 검증과 맞물림).
3. `python3 tools/build_catalog.py && python3 tools/cutout.py && python3 tools/make_site_data.py`
4. `cd site && python3 tools/verify.py` 로 확인합니다.

가격은 확인된 값만 넣고, 확인되지 않으면 `None` 으로 두세요. 화면에는 “매장 가격 확인”으로 표시됩니다.

## 제휴 링크 넣기

`links-template.csv` 의 `coupangUrl`, `naverUrl` 열을 채운 뒤:

```bash
node scripts/import-links.mjs
```

URL이 비어 있는 상품은 버튼이 표시되지 않습니다. 자세한 규칙은 `LINK_GUIDE.md`.

## 검증

```bash
cd site
node tools/test-functions.mjs     # Functions 단위 테스트 (KV 메모리 대체)
python3 tools/verify.py           # 브라우저·이미지 전체 검증 + ../verify/*.png
```

`verify.py` 는 콘솔 에러 0, 실패 요청 0, 이미지 69장 전부 200 OK·800×800 RGBA, 필터·검색·상세 모달·찜·찜 코드·랭킹·모바일 2열까지 확인합니다.

## 데이터 출처와 주의

- 상품명·가격·설명: 각 사 공식 상품 페이지(세븐일레븐, 패밀리마트, 로손, 미니스톱, 메이지, 닛신) 기준.
- 사진: 공식 상품 이미지를 배경 제거해 사용했습니다. 재배포 시 각 사 이미지 이용 조건을 확인하세요.
- 가격은 확인 시점(2026-12-04)의 일본 매장 기준이며, 지역·시기·점포에 따라 달라집니다. 한정 상품은 판매가 끝났을 수 있습니다.
- 상품 정보에 정답은 없습니다. 바뀐 내용을 발견하면 `data.js` 가 아니라 `tools/build_catalog.py` 의 해당 항목을 고쳐 다시 생성하세요.
