# 브라우저 시나리오 테스트 (Playwright). 실행: pip install playwright && playwright install chromium
#   python tests/browser/coach_edge.py
# 마이크 대신 가짜 음성 인식 객체를 넣어 실제 연습 흐름을 재현한다.
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
from playwright.sync_api import sync_playwright
FAKE = open(Path(__file__).with_name("coach_live.py"), encoding="utf-8").read().split('FAKE = """')[1].split('"""')[0]
URL = (ROOT / "index.html").as_uri()
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1280, "height": 900}); pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.add_init_script(FAKE); pg.goto(URL); pg.click("#startBtn")
    pg.click("#nextSlideBtn"); pg.keyboard.press("Space"); pg.wait_for_timeout(200)
    print("after button+space:", pg.inner_text("#liveSection"), "(expect 슬라이드 3)")
    # 마이크 권한 거부
    pg.evaluate("window.__rec.onerror({error: 'not-allowed'})"); pg.wait_for_timeout(300)
    print("denied ->", pg.is_visible("#reportView"), pg.inner_text("#reportView h2"))
    # 미지원 브라우저
    pg2 = b.new_page(viewport={"width": 390, "height": 844}); pg2.on("pageerror", lambda e: errors.append(str(e)))
    pg2.add_init_script("delete window.SpeechRecognition; delete window.webkitSpeechRecognition; window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;")
    pg2.goto(URL)
    print("unsupported notice:", pg2.is_visible("#unsupported"), "start disabled:", pg2.is_disabled("#startBtn"))
    pg2.click("#demoBtn"); pg2.wait_for_timeout(6000)
    pg2.screenshot(path=str(SHOTS / "coach_mobile.png"), full_page=True)
    b.close()
print("errors:", errors)
