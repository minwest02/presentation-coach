// 분석 모듈 단위 테스트 — 실행: node tests/analyzer.test.js
// 기대값은 손으로 센 값이다.
const assert = require('node:assert/strict');
const A = require('../analyzer.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.log(`  ✗ ${name}\n    ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('글자 수와 속도');
test('공백·문장부호는 세지 않는다', () => {
  assert.equal(A.countChars('안녕하세요, 박민서입니다!'), 11); // 안녕하세요(5) + 박민서입니다(6)
});
test('숫자와 영문자는 센다', () => {
  assert.equal(A.countChars('AI 발표 5분'), 6); // A I 발 표 5 분
});
test('분당 글자 수: 30초에 150자 → 300자/분', () => {
  assert.equal(A.cpm(150, 30000), 300);
});
test('시간이 0이면 속도 0', () => {
  assert.equal(A.cpm(100, 0), 0);
});

console.log('\n군말·습관어');
test('간투사와 습관어를 구분해 센다', () => {
  const r = A.countFillers('어 오늘은 이제 음 약간 긴장되네요 어');
  assert.deepEqual(r.fillers, { 어: 2, 음: 1 });
  assert.deepEqual(r.habits, { 이제: 1, 약간: 1 });
  assert.equal(r.fillerTotal, 3);
  assert.equal(r.habitTotal, 2);
});
test('늘여 말한 "어어어", 문장부호 붙은 "음,"도 센다', () => {
  const r = A.countFillers('어어어 그게요 음, 그러니까');
  assert.deepEqual(r.fillers, { 어: 1, 음: 1 });
  assert.deepEqual(r.habits, { 그러니까: 1 });
});
test('단어 안에 들어 있는 글자는 군말이 아니다 ("어디", "음악", "이제야")', () => {
  const r = A.countFillers('어디서 음악을 이제야 들었어요');
  assert.equal(r.fillerTotal + r.habitTotal, 0);
});
test('지시어 "그", "저"는 기본 목록에서 세지 않는다', () => {
  assert.equal(A.countFillers('그 사람이 저 건물에').fillerTotal, 0);
});
test('강조 표시용 조각은 공백을 보존한다', () => {
  const parts = A.markText('어 안녕  하세요');
  assert.equal(parts.map((p) => p.text).join(''), '어 안녕  하세요');
  assert.equal(parts[0].kind, 'filler');
});

console.log('\n침묵·구간·키워드');
const segs = [
  { text: '안녕하세요 박민서입니다', start: 0, end: 3000 },       // 11자
  { text: '발표 연습 코치를 소개합니다', start: 3500, end: 7000 }, // 12자
  { text: '감사합니다', start: 11000, end: 12000 },               // 5자, 앞에 4초 침묵
];
test('3초 이상 비면 긴 침묵으로 기록', () => {
  const p = A.detectPauses(segs, 3000);
  assert.equal(p.length, 1);
  assert.deepEqual(p[0], { at: 7000, duration: 4000 });
});
test('슬라이드 넘김으로 구간 나누기', () => {
  const sec = A.sectionStats(segs, [6000], 12000);
  assert.equal(sec.length, 2);
  assert.equal(sec[0].chars, 23); // 첫 두 덩어리 (가운데 시점 1.5초, 5.25초)
  assert.equal(sec[1].chars, 5);
  assert.equal(sec[0].cpm, 230); // 23자 / 6초
  assert.equal(sec[1].cpm, 50);  // 5자 / 6초
});
test('키워드는 띄어쓰기가 달라도 찾는다', () => {
  const r = A.keywordCheck('음성인식으로 말 속도를 잽니다', ['음성 인식', '말속도', '군말']);
  assert.deepEqual(r.hit, ['음성 인식', '말속도']);
  assert.deepEqual(r.missed, ['군말']);
});
test('최근 20초 속도: 시작 3초 전에는 0', () => {
  assert.equal(A.windowCpm([], '안녕하세요', 2000), 0);
});
test('최근 20초 속도: 20초 동안 100자 → 300자/분', () => {
  const s = [{ text: '가'.repeat(100), start: 10000, end: 30000 }];
  assert.equal(A.windowCpm(s, '', 30000), 300);
});

test('조음 속도: 쉬는 시간을 뺀 말하는 동안의 속도', () => {
  // 말한 시간 3초 + 3.5초 + 1초 = 7.5초, 28자 → 224자/분 (구간 전체 12초면 140자/분)
  assert.equal(A.articulationCpm(segs), 224);
  const sec = A.sectionStats(segs, [6000], 12000);
  assert.equal(sec[0].artCpm, 212); // 23자 / 6.5초 = 212.3
});

console.log('\n종합 분석');
test('목표 범위 안·군말 없음·시간 적당·키워드 모두 → 100점', () => {
  // 4분 동안 1,320자 = 330자/분
  const session = { segments: [{ text: '가'.repeat(1320), start: 0, end: 240000 }], marks: [], durationMs: 240000 };
  const r = A.analyze(session, { ...A.DEFAULTS, keywords: ['가가'] });
  assert.equal(r.cpm, 330);
  assert.equal(r.speedVerdict, 'good');
  assert.equal(r.score.total, 100);
});
test('빠르고 시간을 넘기면 감점과 조언', () => {
  // 6분 동안 2,700자 = 450자/분, 목표 5분보다 60초 초과
  const session = { segments: [{ text: '가'.repeat(2700), start: 0, end: 360000 }], marks: [], durationMs: 360000 };
  const r = A.analyze(session);
  assert.equal(r.cpm, 450);
  assert.equal(r.speedVerdict, 'fast');
  assert.equal(r.score.speed, 16);  // 30 - (450-380)/50*10 = 16
  assert.equal(r.score.time, 15);   // 25 - 60초/6초 = 15
  assert.ok(r.tips.some((t) => t.includes('빠른 편')));
  assert.ok(r.tips.some((t) => t.includes('1분 00초 길었습니다')));
});
test('키워드가 없으면 80점 만점을 100점으로 환산', () => {
  const session = { segments: [{ text: '가'.repeat(1320), start: 0, end: 240000 }], marks: [], durationMs: 240000 };
  const r = A.analyze(session);
  assert.equal(r.score.keywords, null);
  assert.equal(r.score.total, 100);
});

test('빠르게 말하지만 쉬는 시간이 길면 조음 속도로 알려 준다', () => {
  // 1분 동안 400자/분 속도로 말한 4덩어리(각 7.5초, 50자) 사이에 긴 휴지 → 평균 200자/분
  const segments = [0, 15000, 30000, 45000].map((st) => ({ text: '가'.repeat(50), start: st, end: st + 7500 }));
  const r = A.analyze({ segments, marks: [], durationMs: 60000 });
  assert.equal(r.cpm, 200);
  assert.equal(r.articulationCpm, 400);
  assert.ok(r.tips.some((x) => x.includes('말하는 순간에는 빠릅니다')));
});

console.log('\n원고 분석');
test('1,650자 원고: 보통 속도(330자/분)로 5분 → 딱 맞음', () => {
  const r = A.predictScript('가'.repeat(1650));
  assert.equal(r.estimates[1].rate, 330);
  assert.equal(Math.round(r.estimates[1].ms / 1000), 300);
  assert.equal(r.fit, 'ok');
  assert.equal(r.idealChars, 1650);
});
test('1,800자 원고: 보통 속도로는 넘지만 빠르게 하면 들어옴 → tight', () => {
  assert.equal(A.predictScript('가'.repeat(1800)).fit, 'tight'); // 330자/분 5분 27초, 380자/분 4분 44초
});
test('2,000자 원고: 빠르게 말해도 5분 초과 → over', () => {
  assert.equal(A.predictScript('가'.repeat(2000)).fit, 'over'); // 380자/분이어도 5분 16초
});

console.log(`\n${passed}개 통과${process.exitCode ? ' · 실패 있음' : ' · 모두 통과'}`);
