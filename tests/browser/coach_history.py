# 브라우저 시나리오 테스트 (Playwright). 실행: pip install playwright && playwright install chromium
#   python tests/browser/coach_history.py
# 마이크 대신 가짜 음성 인식 객체를 넣어 실제 연습 흐름을 재현한다.
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
# 가짜 음성 입력으로 3회 연습 → 기록 탭 확인 (테스트 데이터)
from playwright.sync_api import sync_playwright
FAKE = open(Path(__file__).with_name("coach_live.py"), encoding="utf-8").read().split('FAKE = """')[1].split('"""')[0]
URL = (ROOT / "index.html").as_uri()
RUNS = [
  ["어 안녕하세요 어 이번 발표는 음 이제 발표 연습 코치입니다", "어 약간 이제 말이 빠르고 음 뭔가 군말이 많습니다", "이제 막 어 연습을 시작했습니다", "어 그래서 음 시간이 이제 부족합니다", "감사합니다"],
  ["안녕하세요 이번 발표는 어 발표 연습 코치입니다", "말 속도와 이제 군말을 분석합니다", "두 번째 연습입니다", "음 슬라이드마다 시간을 약간 확인했습니다", "감사합니다"],
  ["안녕하세요 이번 발표는 발표 연습 코치입니다", "말 속도와 군말 그리고 시간 배분을 분석합니다", "세 번째 연습이라 훨씬 편해졌습니다", "슬라이드마다 시간을 확인하면서 연습했습니다", "들어 주셔서 감사합니다"],
]
RATE = [430, 380, 330]   # 회차가 지날수록 차분해지는 연습
GAP = [300, 500, 700]
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1280, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.add_init_script(FAKE); pg.goto(URL)
    pg.click("[data-tab=settings]"); pg.fill("#setTime", "1"); pg.click("#settingsForm button[type=submit]"); pg.click("[data-tab=practice]")
    for run_i, run in enumerate(RUNS):
        pg.click("#startBtn")
        for t in run:
            words = t.split(" ")
            chars = len([c for c in t if c != ' '])
            per_word = int(chars / RATE[run_i] * 60000 / len(words))   # 실제 말하는 속도에 맞춘 간격
            for i in range(1, len(words)+1):
                pg.evaluate("([t]) => window.__say(t, false)", [" ".join(words[:i])]); pg.wait_for_timeout(per_word)
            pg.evaluate("([t]) => window.__say(t, true)", [t]); pg.wait_for_timeout(GAP[run_i])
        pg.click("#stopBtn"); pg.wait_for_timeout(300)
        print("score", pg.inner_text(".score-ring b"))
        pg.click("[data-act=again]")
    pg.click("[data-tab=history]"); pg.wait_for_timeout(400)
    print(pg.locator("#historyRows tr").all_inner_texts())
    pg.screenshot(path=str(SHOTS / "coach_history.png"), full_page=True)
    b.close()
print("errors:", errors)
