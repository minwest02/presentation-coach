# 브라우저 시나리오 테스트 (Playwright). 실행: pip install playwright && playwright install chromium
#   python tests/browser/coach_live.py
# 마이크 대신 가짜 음성 인식 객체를 넣어 실제 연습 흐름을 재현한다.
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "screenshots"
SHOTS.mkdir(parents=True, exist_ok=True)
# 가짜 음성 인식으로 실제 연습 흐름을 재현하는 브라우저 테스트
import sys, json
from playwright.sync_api import sync_playwright
URL = (ROOT / "index.html").as_uri()
FAKE = """
class FakeRec {
  constructor(){ this.onresult=null; this.onend=null; this.onerror=null; window.__recs=(window.__recs||0)+1; }
  start(){ window.__rec=this; window.__starts=(window.__starts||0)+1; }
  stop(){ window.__stopped=true; }
}
window.webkitSpeechRecognition = FakeRec; window.SpeechRecognition = FakeRec;
window.__say = (text, final) => {
  const r = [{transcript: text}]; r.isFinal = final;
  window.__rec.onresult({resultIndex: 0, results: [r]});
};
"""
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 1280, "height": 900})
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
    pg.add_init_script(FAKE)
    pg.goto(URL)
    # 설정: 목표 1분, 키워드
    pg.click("[data-tab=settings]")
    pg.fill("#setTime", "1"); pg.fill("#setKeywords", "음성 인식, 군말, 한계"); pg.click("#settingsForm button[type=submit]")
    pg.click("[data-tab=practice]")
    print("goals:", pg.inner_text("#goalSummary").replace("\n", " | "))
    pg.click("#startBtn")
    def say(t, wait=1500):
        words = t.split(" ")
        for i in range(1, len(words)+1):
            pg.evaluate("([t]) => window.__say(t, false)", [" ".join(words[:i])]); pg.wait_for_timeout(wait // len(words))
        pg.evaluate("([t]) => window.__say(t, true)", [t])
    say("안녕하세요 어 발표 연습 코치를 소개합니다", 2500)
    say("음성 인식으로 말을 이제 받아 적습니다", 2000)
    pg.keyboard.press("Space")
    say("어 군말도 약간 세어 줍니다", 1500)
    pg.wait_for_timeout(3500)   # 침묵 3초 이상
    print("silence:", pg.is_visible("#silenceAlert"), pg.inner_text("#silenceText") if pg.is_visible("#silenceAlert") else "")
    # 크롬처럼 인식이 스스로 끝나면 자동 재시작되는지
    pg.evaluate("window.__rec.onend()"); pg.wait_for_timeout(400)
    print("restarts:", pg.evaluate("window.__starts"))
    say("감사합니다", 800)
    print("live cpm:", pg.inner_text("#liveCpm"), "| fillers:", pg.inner_text("#liveFillers"), "| section:", pg.inner_text("#liveSection"))
    pg.screenshot(path=str(SHOTS / "coach_live.png"))
    pg.click("#stopBtn"); pg.wait_for_timeout(500)
    print("report score:", pg.inner_text(".score-ring b"))
    print("tips:", pg.locator(".tips li").all_inner_texts())
    print("kw:", pg.locator(".chip.hit, .chip.miss").all_inner_texts())
    pg.screenshot(path=str(SHOTS / "coach_report.png"), full_page=True)
    pg.click("[data-act=history]"); pg.wait_for_timeout(300)
    print("history rows:", pg.locator("#historyRows tr").count())
    b.close()
print("errors:", errors)
