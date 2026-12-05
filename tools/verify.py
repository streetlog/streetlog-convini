#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""STREETLOG CONVINI — 로컬 전체 동작 검증 (HTTP 서버 + headless Chrome)
   KV 없는 배포와 같은 응답(fallback)으로 기본 동작을 확인하고,
   KV가 있는 배포를 흉내 낸 응답으로 랭킹·찜 코드도 확인합니다.
"""
import io, os, json, threading, urllib.request
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

from PIL import Image

SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(SITE, "public")
SHOTS = os.path.abspath(os.path.join(SITE, "..", "verify"))
PORT = 8788
BASE = f"http://127.0.0.1:{PORT}/"
EXE = "/workspace/.cache/chs/chrome-headless-shell-linux64/chrome-headless-shell"
LD = ":".join([
    "/workspace/.cache/debs/x/usr/lib/x86_64-linux-gnu",
    "/workspace/.cache/debs/x/lib/x86_64-linux-gnu",
    "/workspace/.cache/libs/usr/lib/x86_64-linux-gnu",
])
report = {"checks": [], "failures": [], "console_errors": [], "failed_requests": []}
DATA = None


def load_data():
    global DATA
    src = open(os.path.join(PUBLIC, "assets", "data.js"), encoding="utf-8").read()
    body = src[src.index("{"):]
    DATA = json.loads(body.rstrip().rstrip(";"))
    return DATA


def check(name, cond, detail=""):
    report["checks"].append({"name": name, "ok": bool(cond), "detail": str(detail)[:300]})
    if not cond:
        report["failures"].append(name + (" — " + str(detail) if detail else ""))
        print("FAIL:", name, "|", detail)
    else:
        print("ok  :", name)


def serve():
    class Quiet(SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=PUBLIC, **k)
        def log_message(self, *a, **k):
            pass
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Quiet)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def launch(p, width=1280, height=900, links=None, api=None):
    browser = p.chromium.launch(headless=True, executable_path=EXE,
                                args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
                                env={**os.environ, "LD_LIBRARY_PATH": LD})
    ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1, locale="ko-KR")
    ctx.route("**/api/**", api or (lambda route: route.fulfill(
        status=200, content_type="application/json", body='{"ok":false,"fallback":true}')))
    ctx.route("**/favicon.ico", lambda route: route.fulfill(status=204, body=""))
    if links is not None:
        ctx.route("**/assets/links.js", lambda route: route.fulfill(
            status=200, content_type="application/javascript",
            body="window.STREETLOG_LINKS = " + json.dumps(links, ensure_ascii=False) + ";"))
    page = ctx.new_page()
    page.on("requestfailed", lambda r: report["failed_requests"].append(r.url + " :: " + str(r.failure)))
    page.on("console", lambda m: report["console_errors"].append(m.type + ": " + m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: report["console_errors"].append("pageerror: " + str(e)))
    return browser, ctx, page


def overflow(page):
    return page.evaluate("Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth")


def shot_full(page, name):
    """뷰포트 단위로 나눠 찍어 이어붙입니다(전체 페이지 캡처가 이미지 요청을 몰아치는 문제 회피)."""
    vp = page.viewport_size or {"width": 1280, "height": 900}
    page.evaluate(
        "() => { document.querySelectorAll('*').forEach(el => {"
        " if (getComputedStyle(el).position === 'sticky') { el.setAttribute('data-shot-sticky', '1'); el.style.position = 'static'; } }); }")
    page.wait_for_timeout(150)
    h = int(page.evaluate("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)"))
    canvas = Image.new("RGB", (vp["width"], h), "white")
    y = 0
    while True:
        pos = min(y, max(0, h - vp["height"]))
        page.evaluate(f"window.scrollTo(0, {pos})")
        wait_images(page)
        page.wait_for_timeout(120)
        tile = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        canvas.paste(tile, (0, pos))
        if pos + vp["height"] >= h:
            break
        y += vp["height"]
    page.evaluate("window.scrollTo(0, 0)")
    page.evaluate(
        "() => { document.querySelectorAll('[data-shot-sticky]').forEach(el => {"
        " el.style.position = ''; el.removeAttribute('data-shot-sticky'); }); }")
    page.wait_for_timeout(250)
    canvas.save(os.path.join(SHOTS, name))


def wait_images(page):
    try:
        page.wait_for_function(
            "() => Array.from(document.images).filter(i => { const r = i.getBoundingClientRect();"
            " return r.bottom > -240 && r.top < window.innerHeight + 240; }).every(i => i.complete)",
            timeout=20000)
    except Exception:
        pass
    page.wait_for_timeout(200)


def phase_images():
    data = load_data()
    rows = [(it["id"], it.get("img")) for it in data["items"]]
    check("데이터: 상품 65종 이상", len(rows) >= 65, len(rows))
    check("데이터: 5개 매장 그룹", len({it["store"] for it in data["items"]}) == 5,
          sorted({it["store"] for it in data["items"]}))
    check("데이터: 8개 카테고리", set(data["categories"]) <= {it["cat"] for it in data["items"]},
          sorted({it["cat"] for it in data["items"]}))
    check("데이터: PB·한정판 태그", any(it["pb"] for it in data["items"]) and any(it["limited"] for it in data["items"]),
          (sum(it["pb"] for it in data["items"]), sum(it["limited"] for it in data["items"])))
    missing = [i for i, img in rows if not img]
    check("데이터: 이미지 경로 누락 없음", not missing, missing[:6])
    bad, loaded = [], 0
    for iid, img in rows:
        try:
            with urllib.request.urlopen(BASE + img, timeout=15) as r:
                payload = r.read()
                im = Image.open(io.BytesIO(payload))
                if r.status == 200 and r.headers.get("Content-Type", "").startswith("image/") \
                        and im.size == (800, 800) and im.mode == "RGBA":
                    loaded += 1
                else:
                    bad.append((iid, r.status, im.size, im.mode))
        except Exception as e:
            bad.append((iid, "ERR", str(e)[:60]))
    check(f"이미지: {len(rows)}장 전부 200 OK · 800×800 RGBA", not bad, bad[:8])
    print("     images ok:", loaded, "/", len(rows))


def phase_desktop(p):
    browser, ctx, page = launch(p)
    page.goto(BASE, wait_until="load")
    page.wait_for_timeout(1500)
    page.wait_for_selector(".rb-row")
    first_tick = page.locator(".rb-name").first.inner_text()

    check("홈: 브랜드", "STREETLOG" in page.locator(".wordmark").inner_text().replace("\n", " "),
          page.locator(".wordmark").inner_text().replace("\n", " "))
    check("홈: 제목", "일본 편의점" in page.locator("h1").inner_text(), page.locator("h1").inner_text())
    check("홈: 상단 버튼 3개(검색·찜·안내)", page.locator(".head-actions .icon-btn").count() == 3,
          page.locator(".head-actions .icon-btn").count())
    check("홈: 표지 카드 없음", page.locator(".cover").count() == 0, page.locator(".cover").count())
    check("홈: 히어로 1단", page.evaluate("getComputedStyle(document.querySelector('.hero')).display") == "block",
          page.evaluate("getComputedStyle(document.querySelector('.hero')).display"))
    lede_text = page.locator(".hero-lede").inner_text().replace("\n", " ")
    lines = page.locator(".hero-lede .lede-line")
    check("홈: 히어로 부제 3줄 구성", lines.count() == 3, lines.count())
    check("홈: 히어로 부제 블록 줄바꿈", page.evaluate(
        "() => Array.from(document.querySelectorAll('.hero-lede .lede-line')).map(e => getComputedStyle(e).display).join(',')"
    ) == "block,block,block")
    check("홈: 히어로 부제 고정 숫자 없음", "69가지" not in lede_text and "69" not in lede_text, lede_text[:120])
    check("홈: 히어로 부제 인기 아이템 문구", "고민 없이 고를 수 있게 인기 아이템만 쏙 추렸어요" in lede_text, lede_text[:120])
    check("홈: 히어로 부제 가격 변동 안내", "매장과 시기에 따라 가격·구성은 변동될 수 있습니다" in lede_text, lede_text[-120:])
    check("홈: 히어로 부제 리드 문구", "여행지에서 하루에도 몇 번씩 들르게 되는 편의점" in lede_text, lede_text[:120])
    check("홈: 히어로 구문구 제거", "세븐일레븐부터 미니스톱까지" not in lede_text, lede_text[:120])
    label = page.locator(".rb-title").inner_text().replace("\n", " ").strip()
    check("홈: 랭킹 제목", label == "실시간 베스트 Top 10", label)
    check("홈: 실시간 랭킹 보드 10줄", page.locator("#rankBoard .rb-row").count() == 10, page.locator("#rankBoard .rb-row").count())
    rank_nums = page.eval_on_selector_all("#rankBoard .rb-rank", "els => els.map(e => e.textContent.trim()).join(',')")
    check("홈: 랭킹 번호 01~10", rank_nums == ",".join(f"{i:02d}" for i in range(1, 11)), rank_nums)
    rank_stores = page.eval_on_selector_all("#rankBoard .rb-store", "els => els.map(e => e.textContent.trim())")
    check("홈: 랭킹 Top 10 매장별 균형", len(set(rank_stores)) >= 3
          and max(sum(1 for s in rank_stores if s.startswith(b)) for b in ("7-ELEVEN", "FAMILYMART", "LAWSON", "MINISTOP")) <= 4,
          rank_stores)
    check("홈: 랭킹 이름·매장 잘림 없음", page.evaluate(
        "() => Array.from(document.querySelectorAll('#rankBoard .rb-row')).filter(r => {"
        " const n = r.querySelector('.rb-name'), s = r.querySelector('.rb-store');"
        " return n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1; }).length"
    ) == 0)
    check("홈: 랭킹 기준 시각", "실시간 집계" in page.locator("#rankTime").inner_text(), page.locator("#rankTime").inner_text())
    check("홈: 필터 칩 한 줄 고정", page.evaluate(
        "() => ['#storeChips','#catChips'].every(sel => getComputedStyle(document.querySelector(sel)).flexWrap === 'nowrap')"))
    chip_tops = page.evaluate(
        "() => ['#storeChips','#catChips'].map(sel => new Set(Array.from(document.querySelectorAll(sel + ' .chip')).map(c => Math.round(c.getBoundingClientRect().top))).size)")
    check("홈: 필터 칩 줄바꿈 없음", chip_tops == [1, 1], chip_tops)
    check("홈: 카드 24개(1페이지)", page.locator(".card").count() == 24, page.locator(".card").count())
    check("홈: 가로 스크롤 없음", overflow(page) <= 1, overflow(page))
    check("홈: 수익화 고지", "수수료를 제공받습니다" in page.content())
    check("홈: 인스타 콘텐츠 3개", page.locator(".insta-card").count() == 3, page.locator(".insta-card").count())
    check("홈: 인스타 링크", page.locator('.insta-card[href*="instagram.com/streetlog.kr"]').count() == 3)
    check("홈: 매장 칩 6개", page.locator("#storeChips .chip").count() == 6, page.locator("#storeChips .chip").count())
    check("홈: 카테고리 칩 9개", page.locator("#catChips .chip").count() == 9, page.locator("#catChips .chip").count())
    check("홈: PB·한정판 체크박스", page.locator("#pbChip").count() == 1 and page.locator("#ltdChip").count() == 1)
    wait_images(page)
    page.screenshot(path=os.path.join(SHOTS, "desktop-home.png"))

    # 매장 필터
    page.locator("#storeChips [data-store='로손']").click()
    page.wait_for_timeout(400)
    check("필터: 로손 17개", page.locator(".card").count() == 17, page.locator(".card").count())
    check("필터: 결과 수 표기", "17" in page.locator("#resultsCount").inner_text(), page.locator("#resultsCount").inner_text())
    page.locator("#pbChip").click()
    page.wait_for_timeout(350)
    pb_only = page.locator(".card").count()
    check("필터: PB", pb_only == 7, pb_only)
    check("필터: PB 카드에 배지", page.locator(".card .flag.pb").count() == pb_only, page.locator(".card .flag.pb").count())
    page.evaluate("() => { const el = document.querySelector('#gridWrap'); const y = el.getBoundingClientRect().top + window.scrollY - 190; window.scrollTo(0, y); }")
    page.wait_for_timeout(500)
    wait_images(page)
    page.screenshot(path=os.path.join(SHOTS, "desktop-filter.png"))
    page.locator("#filterReset").click()
    page.wait_for_timeout(300)
    page.locator("#ltdChip").click()
    page.wait_for_timeout(350)
    check("필터: 한정판 6개", page.locator(".card").count() == 6, page.locator(".card").count())
    check("필터: 한정판 배지", page.locator(".card .flag.ltd").count() == 6, page.locator(".card .flag.ltd").count())
    page.locator("#filterReset").click()
    page.wait_for_timeout(300)
    check("필터: 초기화", page.locator(".card").count() == 24, page.locator(".card").count())

    # 카테고리
    page.locator("#catChips [data-cat='간편식']").click()
    page.wait_for_timeout(350)
    check("카테고리: 간편식", page.locator(".card").count() == 23, page.locator(".card").count())
    page.locator("#filterReset").click()
    page.wait_for_timeout(300)

    # 리스트 검색
    page.locator("#listSearch").fill("딸기우유")
    page.wait_for_timeout(400)
    check("리스트 검색: 딸기우유 포함", page.locator(".card").count() >= 1 and "딸기우유" in page.content(),
          page.locator(".card").count())
    page.locator("#filterReset").click()
    page.wait_for_timeout(300)

    # 더 보기
    page.locator("#moreBtn").click()
    page.wait_for_timeout(400)
    check("더 보기: 48개", page.locator(".card").count() == 48, page.locator(".card").count())

    # 상품 상세
    page.locator(".card").first.click()
    page.wait_for_selector("#itemOverlay:not([hidden])")
    page.wait_for_timeout(500)
    check("상세: 열림", page.locator("#itemOverlay").is_visible())
    check("상세: 제목", len(page.locator(".item-title").inner_text()) > 1, page.locator(".item-title").inner_text())
    check("상세: 일본어명", len(page.locator(".item-local").inner_text()) > 1, page.locator(".item-local").inner_text())
    check("상세: 팁", "BUYING TIP" in page.locator(".item-tip").inner_text())
    check("상세: 가격/확인 문구", page.locator(".item-price").count() == 1, page.locator(".item-price").inner_text().replace("\n", " "))
    check("상세: 출처 링크", page.locator(".item-src a").count() == 1)
    page.screenshot(path=os.path.join(SHOTS, "desktop-item.png"))
    page.locator("#itemOverlay [data-wish]").click()
    page.wait_for_timeout(400)
    check("상세: 찜 담기", page.locator("#wishCount").inner_text().strip() == "1", page.locator("#wishCount").inner_text())
    page.locator("[data-close-item]").click()
    page.wait_for_timeout(300)
    check("상세: 닫힘", not page.locator("#itemOverlay").is_visible())

    # 검색 오버레이
    page.keyboard.press("/")
    page.wait_for_selector("#searchOverlay:not([hidden])")
    page.locator("#searchInput").fill("타마고")
    page.wait_for_timeout(500)
    check("검색: 결과", page.locator("#searchResults [data-open-item]").count() >= 1, page.locator("#searchResults [data-open-item]").count())
    page.screenshot(path=os.path.join(SHOTS, "desktop-search.png"))
    page.locator("#searchResults [data-open-item]").first.click()
    page.wait_for_timeout(500)
    check("검색: 결과 클릭 → 상세", page.locator("#itemOverlay").is_visible())
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)

    # 랭킹 드로어
    page.locator("[data-open-rank]").first.click()
    page.wait_for_selector("#rankOverlay:not([hidden])")
    page.wait_for_timeout(500)
    check("랭킹: TOP 10", page.locator(".rank-item").count() == 10, page.locator(".rank-item").count())
    check("랭킹: 제목", "실시간 베스트 Top 10" in page.locator("#rankTitle").inner_text(), page.locator("#rankTitle").inner_text())
    page.screenshot(path=os.path.join(SHOTS, "desktop-ranking.png"))
    page.locator("[data-close-rank]").click()
    page.wait_for_timeout(300)

    # 찜 목록 + 코드
    page.locator("[data-open-wish]").first.click()
    page.wait_for_selector("#wishOverlay:not([hidden])")
    page.wait_for_timeout(400)
    check("찜: 1행", page.locator(".wish-row").count() == 1, page.locator(".wish-row").count())
    page.locator("#issueBtn").click()
    page.wait_for_timeout(900)
    code = page.locator("#codeBox").get_attribute("data-code")
    check("찜 코드: 발급", bool(code) and (code.startswith("CV1") or code.startswith("CV2") or code.startswith("SL-")), code)
    check("찜 코드: 공유 버튼", page.locator("#shareBtn").is_visible())
    page.screenshot(path=os.path.join(SHOTS, "desktop-wishlist.png"))

    # 안내
    page.locator("[data-close-wish]").first.click()
    page.wait_for_timeout(200)
    page.locator("[data-open-info]").first.click()
    page.wait_for_timeout(300)
    check("안내: 열림", page.locator("#infoOverlay").is_visible())
    check("안내: 수익화 고지", "제휴 링크" in page.locator(".info-body").inner_text())
    page.locator("[data-close-info]").first.click()
    page.wait_for_timeout(200)

    check("데스크톱: 콘솔 에러 없음", len(report["console_errors"]) == 0, report["console_errors"][:5])
    browser.close()
    return code, first_tick


def phase_code(code):
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser, ctx, page = launch(p)
        page.goto(BASE + "#wishlist=" + code, wait_until="load")
        page.wait_for_timeout(1400)
        check("코드 불러오기: 1개 복원", page.locator(".wish-row").count() == 1, page.locator(".wish-row").count())
        check("코드 불러오기: 헤더 1", page.locator("#wishCount").inner_text().strip() == "1", page.locator("#wishCount").inner_text())
        browser.close()


def phase_affiliate():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser, ctx, page = launch(p, links={
            "cv-001": {"coupangUrl": "https://link.coupang.com/a/test", "naverUrl": "https://shoppingconnect.naver.com/test"},
        })
        page.goto(BASE, wait_until="load")
        page.wait_for_selector(".card")
        page.wait_for_timeout(600)
        check("제휴: 링크 있는 카드만 버튼", page.locator(".buy-coupang").count() == 1 and page.locator(".buy-naver").count() == 1,
              (page.locator(".buy-coupang").count(), page.locator(".buy-naver").count()))
        check("제휴: 빈 링크는 숨김", page.locator(".card").nth(1).locator(".buy").count() == 0)
        page.locator('.card[data-open-item="cv-001"]').click()
        page.wait_for_timeout(400)
        check("제휴: 상세 모달 버튼", page.locator("#itemBody .buy-coupang").count() == 1
              and page.locator("#itemBody .buy-naver").count() == 1)
        browser.close()


def phase_server_api():
    """KV가 연결된 배포와 같은 응답일 때의 클라이언트 동작."""
    from playwright.sync_api import sync_playwright
    data = load_data()
    ids = [it["id"] for it in data["items"][:10]]
    payload = {"ok": True, "updatedAt": 1764741000000,
               "items": [{"id": i, "rank": n + 1, "score": 900 - n * 10, "delta": (1 if n == 0 else 0)} for n, i in enumerate(ids)]}

    def handler(route):
        req = route.request
        url = req.url
        if "/api/ranking" in url and req.method == "GET":
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(payload))
        if "/api/ranking" in url:
            return route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
        if "/api/wishlist" in url and req.method == "GET":
            return route.fulfill(status=200, content_type="application/json",
                                 body='{"ok":true,"code":"SL-ABC234","ids":["%s","%s"]}' % (ids[1], ids[2]))
        if "/api/wishlist" in url:
            return route.fulfill(status=200, content_type="application/json",
                                 body='{"ok":true,"code":"SL-ABC234","count":1}')
        return route.fulfill(status=404, body="")

    with sync_playwright() as p:
        browser, ctx, page = launch(p, api=handler)
        page.goto(BASE, wait_until="load")
        page.wait_for_selector(".rb-row")
        page.wait_for_timeout(800)
        name = page.evaluate("window.STREETLOG_CONVINI.byId['%s'].name" % ids[0])
        check("서버 랭킹: 1위 반영", page.locator(".rb-name").first.inner_text() == name,
              page.locator(".rb-name").first.inner_text())
        check("서버 랭킹: 등락 표시", page.locator(".rb-move").first.inner_text().startswith("▲"))
        page.locator(".card").first.click()
        page.wait_for_timeout(300)
        page.locator("#itemOverlay [data-wish]").click()
        page.wait_for_timeout(300)
        page.keyboard.press("Escape")
        page.locator("[data-open-wish]").first.click()
        page.wait_for_timeout(500)
        page.locator("#issueBtn").click()
        page.wait_for_timeout(900)
        check("서버 찜 코드: SL-XXXXXX", page.locator("#codeBox").inner_text().strip() == "SL-ABC234",
              page.locator("#codeBox").inner_text())
        page.locator("#loadInput").fill("SL-ABC234")
        page.locator("#loadBtn").click()
        page.wait_for_timeout(900)
        check("서버 코드: 불러오기", page.locator(".wish-row").count() >= 2, page.locator(".wish-row").count())
        browser.close()


def phase_mobile():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        browser, ctx, page = launch(p, 390, 844)
        page.goto(BASE, wait_until="load")
        page.wait_for_timeout(1500)
        wait_images(page)
        check("모바일: 카드 24개", page.locator(".card").count() == 24, page.locator(".card").count())
        check("모바일: 가로 스크롤 없음", overflow(page) <= 1, overflow(page))
        check("모바일: 카드 2열", page.locator(".grid").evaluate(
            "el => getComputedStyle(el).gridTemplateColumns.split(' ').length") == 2)
        vis = page.evaluate("() => Array.from(document.querySelectorAll('#rankBoard .rb-row')).filter(r => r.offsetParent !== null).length")
        check("모바일: 랭킹 1~5위 즉시 노출", vis == 5, vis)
        check("모바일: 랭킹 이름 잘림 없음", page.evaluate(
            "() => Array.from(document.querySelectorAll('#rankBoard .rb-row')).filter(r => {"
            " const n = r.querySelector('.rb-name'), s = r.querySelector('.rb-store');"
            " return n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1; }).length"
        ) == 0)
        check("모바일: 랭킹 번호 크기", page.evaluate(
            "() => parseFloat(getComputedStyle(document.querySelector('#rankBoard .rb-rank')).fontSize)") >= 18,
            page.evaluate("() => getComputedStyle(document.querySelector('#rankBoard .rb-rank')).fontSize"))
        page.locator("#ranking").screenshot(path=os.path.join(SHOTS, "mobile-ranking.png"))
        page.locator("#rankToggle").click()
        page.wait_for_timeout(400)
        vis2 = page.evaluate("() => Array.from(document.querySelectorAll('#rankBoard .rb-row')).filter(r => r.offsetParent !== null).length")
        check("모바일: 전체 순위 펼침", vis2 == 10, vis2)
        check("모바일: 펼침 버튼 상태", page.locator("#rankToggle").get_attribute("aria-expanded") == "true")
        page.locator("#ranking").screenshot(path=os.path.join(SHOTS, "mobile-ranking-open.png"))
        page.locator("#rankToggle").click()
        page.wait_for_timeout(300)
        chips = page.evaluate(
            "() => ['#storeChips','#catChips'].map(sel => { const el = document.querySelector(sel);"
            " const tops = new Set(Array.from(el.querySelectorAll('.chip')).map(c => Math.round(c.getBoundingClientRect().top)));"
            " return {wrap: getComputedStyle(el).flexWrap, scroll: el.scrollWidth > el.clientWidth + 2, rows: tops.size, h: Math.round(el.getBoundingClientRect().height)}; })")
        check("모바일: 매장 칩 한 줄·가로 스크롤", chips[0]["wrap"] == "nowrap" and chips[0]["rows"] == 1 and chips[0]["scroll"] and chips[0]["h"] <= 36, chips[0])
        check("모바일: 카테고리 칩 한 줄·가로 스크롤", chips[1]["wrap"] == "nowrap" and chips[1]["rows"] == 1 and chips[1]["scroll"] and chips[1]["h"] <= 36, chips[1])
        page.screenshot(path=os.path.join(SHOTS, "mobile-home.png"))
        page.evaluate("() => { const el = document.querySelector('#feed'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70); }")
        page.wait_for_timeout(400)
        page.locator(".filter-bar").screenshot(path=os.path.join(SHOTS, "mobile-filter.png"))
        page.locator("#storeChips [data-store='로손']").click()
        page.wait_for_timeout(400)
        chips2 = page.evaluate(
            "() => { const el = document.querySelector('#storeChips');"
            " return {rows: new Set(Array.from(el.querySelectorAll('.chip')).map(c => Math.round(c.getBoundingClientRect().top))).size,"
            " active: el.querySelector('.chip.active') ? el.querySelector('.chip.active').textContent.trim() : ''}; }")
        check("모바일: 매장 선택 후에도 한 줄", chips2["rows"] == 1 and chips2["active"].startswith("로손"), chips2)
        page.locator("#filterReset").click()
        page.wait_for_timeout(300)
        page.locator(".card").first.click()
        page.wait_for_timeout(600)
        check("모바일: 상세 열림", page.locator("#itemOverlay").is_visible())
        check("모바일: 상세 스크롤 없음", overflow(page) <= 1, overflow(page))
        iw = page.evaluate("() => { const r = document.querySelector('#itemOverlay .item-panel').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), window.innerWidth]; }")
        check("모바일: 상세 패널 화면 안에", iw[0] >= 0 and iw[1] <= iw[2], iw)
        page.screenshot(path=os.path.join(SHOTS, "mobile-item.png"))
        page.locator("[data-close-item]").click()
        page.wait_for_timeout(300)
        page.locator("[data-open-wish]").first.click()
        page.wait_for_timeout(400)
        check("모바일: 찜 패널", page.locator("#wishOverlay").is_visible())
        check("모바일: 찜 스크롤 없음", overflow(page) <= 1, overflow(page))
        pw = page.evaluate("() => { const r = document.querySelector('#wishOverlay .wish-panel').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), window.innerWidth]; }")
        check("모바일: 찜 패널 화면 안에", pw[0] >= 0 and pw[1] <= pw[2], pw)
        page.screenshot(path=os.path.join(SHOTS, "mobile-wishlist.png"))
        page.locator("[data-close-wish]").first.click()
        page.wait_for_timeout(200)
        page.locator("[data-open-search]").click()
        page.wait_for_selector("#searchOverlay:not([hidden])")
        page.locator("#searchInput").fill("가라아게")
        page.wait_for_timeout(500)
        check("모바일: 검색 결과", page.locator("#searchResults [data-open-item]").count() >= 1)
        page.keyboard.press("Escape")
        page.wait_for_timeout(200)
        check("모바일: 콘솔 에러 없음", len([e for e in report["console_errors"] if "pageerror" in e]) == 0,
              [e for e in report["console_errors"] if "pageerror" in e][:3])
        browser.close()


def main():
    from playwright.sync_api import sync_playwright
    os.makedirs(SHOTS, exist_ok=True)
    httpd = serve()
    phase_images()
    with sync_playwright() as p:
        code, first_tick = phase_desktop(p)
    phase_code(code)
    phase_affiliate()
    phase_server_api()
    phase_mobile()
    httpd.shutdown()
    report["summary"] = {"checks": len(report["checks"]), "failures": len(report["failures"]),
                         "console_errors": len(report["console_errors"]),
                         "failed_requests": len(report["failed_requests"])}
    with open(os.path.join(SHOTS, "verification-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
    print(json.dumps(report["summary"], ensure_ascii=False))
    print("FAILURES:", report["failures"])
    print("CONSOLE:", report["console_errors"][:5])
    print("REQFAIL:", report["failed_requests"][:5])


if __name__ == "__main__":
    main()
