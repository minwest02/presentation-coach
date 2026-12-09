# 브라우저 시나리오 테스트 (Playwright). 실행: pip install playwright && playwright install chromium
#   python tests/browser/coach_demo.py
# 마이크 대신 가짜 음성 인식 객체를 넣어 실제 연습 흐름을 재현한다.
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
from playwright.sync_api import sync_playwright
URL = (ROOT / "index.html").as_uri()
SCRIPT = """발표를 시작하겠습니다. 어 이번 프로젝트는 발표 연습 코치입니다.
혼자 발표를 연습하면 이제 내가 얼마나 빠른지, 어떤 말버릇이 있는지 알기 어렵습니다.
그래서 음성 인식으로 발표를 받아 적고 말 속도와 군말을 분석하는 웹앱을 만들었습니다."""
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1280, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(URL)
    pg.screenshot(path=str(SHOTS / "coach_start.png"))
    pg.click("#demoBtn")
    pg.wait_for_timeout(9000)
    pg.screenshot(path=str(SHOTS / "coach_demo_live.png"))
    pg.wait_for_selector(".score-ring", timeout=30000)
    pg.wait_for_timeout(500)
    print("demo score:", pg.inner_text(".score-ring b"))
    print("metrics:", pg.locator(".metric").all_inner_texts())
    print("tips:", pg.locator(".tips li").all_inner_texts())
    print("history rows (should be 0):", pg.locator("#historyRows tr").count())
    pg.screenshot(path=str(SHOTS / "coach_demo_report.png"), full_page=True)
    pg.click("[data-tab=script]"); pg.fill("#scriptInput", SCRIPT); pg.click("#scriptBtn")
    print("script:", pg.locator(".estimate").all_inner_texts(), pg.inner_text(".fit"))
    pg.screenshot(path=str(SHOTS / "coach_script.png"), full_page=True)
    b.close()
print("errors:", errors)
