# CLAUDE.md — 발표 연습 코치

## Project Overview
마이크로 발표를 연습하면 브라우저 음성 인식(Web Speech API, ko-KR)이 받아 적고,
말 속도·조음 속도·군말·침묵·구간 시간·핵심 키워드를 분석해 리포트와 회차별 기록을 보여 주는 웹앱.

## Commands
- 실행: 크롬에서 `index.html` 열기 (GitHub Pages의 https 주소 권장)
- 단위 테스트: `node tests/analyzer.test.js`
- 브라우저 테스트: `python tests/browser/coach_live.py` (Playwright 필요)

## Architecture
- `analyzer.js` — 화면과 분리된 순수 분석 함수 (브라우저 `window.Analyzer`, Node `require`)
- `speech.js` — `SpeechListener`(실제 음성 인식, 자동 재시작) · `DemoListener`(체험 모드 재생)
- `demo-data.js` — 체험 모드 샘플 발표
- `app.js` — 세션 상태, 연습 화면, 리포트, 기록, 원고 분석, 설정, canvas 차트
- `docs/` — PRD, AI 협업 기록, 스크린샷

## Rules
- 분석 로직은 반드시 `analyzer.js`에 두고 테스트를 먼저 추가한다. 테스트 기대값은 손으로 다시 계산해서 확인한다
- 속도 단위는 '공백·문장부호 제외 글자 수/분'. 말 속도(휴지 포함)와 조음 속도(휴지 제외)를 구분한다
- 군말은 단어 단위 정확 일치로만 센다 (부분 문자열 금지). '그', '저'는 기본 목록에 넣지 않는다
- 말 속도 기준값은 자료마다 다르므로 '정답'처럼 표시하지 말고 조정 가능한 참고값으로 안내한다
- 사용자 텍스트는 `esc()` 후 innerHTML에 넣는다
- 체험 모드 결과는 기록에 저장하지 않는다
