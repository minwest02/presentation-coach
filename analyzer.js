/**
 * 발표 연습 코치 — 분석 모듈 (화면과 분리된 순수 함수)
 * 브라우저에서는 window.Analyzer, Node.js에서는 require('./analyzer.js')로 사용한다.
 *
 * 시간 단위는 모두 밀리초(ms), 연습 시작 시점이 0이다.
 * segment = { text, start, end }  : 음성 인식이 확정한 한 덩어리 (start = 말하기 시작, end = 확정 시각)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Analyzer = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const DEFAULTS = {
    timeLimitSec: 300,          // 목표 발표 시간 (5분)
    targetMin: 280,             // 목표 말 속도 하한 (글자/분) — 자료마다 기준이 달라 사용자가 조정
    targetMax: 380,             // 목표 말 속도 상한
    pauseSec: 3,                // 이 시간 이상 말이 없으면 '긴 침묵'
    // 간투사: 의미 없이 끼워 넣는 소리. '그', '저'는 지시어로도 쓰여 기본 목록에서 뺐다.
    fillerWords: ['어', '음', '아', '에', '엄', '으', '흠'],
    // 습관어: 뜻은 있지만 버릇처럼 반복하기 쉬운 말
    habitWords: ['이제', '약간', '뭔가', '그러니까', '막', '사실', '좀', '일단'],
    keywords: [],
  };

  const PUNCT = /[.,!?~…·"'“”‘’()[\]{}:;]/g;
  const COUNTABLE = /[가-힣0-9A-Za-z]/g;

  /** 공백과 문장부호를 뺀 글자 수 (한글 음절, 숫자, 영문자) */
  function countChars(text) {
    return ((text || '').match(COUNTABLE) || []).length;
  }

  /** 분당 글자 수 (CPM) */
  function cpm(chars, ms) {
    return ms > 0 ? Math.round(chars / (ms / 60000)) : 0;
  }

  function cleanToken(token) {
    return token.replace(PUNCT, '');
  }

  /** "어어어" → "어", "음음" → "음" : 늘여 말한 간투사를 하나로 */
  function collapseRepeats(token) {
    return token.replace(/(.)\1+/g, '$1');
  }

  function classify(token, lists) {
    const t = cleanToken(token);
    if (!t) return null;
    if (lists.fillerWords.includes(t) || lists.fillerWords.includes(collapseRepeats(t))) return 'filler';
    if (lists.habitWords.includes(t)) return 'habit';
    return null;
  }

  /**
   * 텍스트를 화면 강조용 조각으로 나눈다. 공백도 그대로 보존한다.
   * @returns {{text: string, kind: 'filler'|'habit'|null}[]}
   */
  function markText(text, lists = DEFAULTS) {
    return (text || '').split(/(\s+)/).filter((p) => p !== '').map((part) => ({
      text: part,
      kind: /^\s+$/.test(part) ? null : classify(part, lists),
    }));
  }

  /** 간투사와 습관어 개수 */
  function countFillers(text, lists = DEFAULTS) {
    const fillers = {};
    const habits = {};
    markText(text, lists).forEach(({ text: tok, kind }) => {
      if (!kind) return;
      const key = kind === 'filler' ? collapseRepeats(cleanToken(tok)) : cleanToken(tok);
      const bucket = kind === 'filler' ? fillers : habits;
      bucket[key] = (bucket[key] || 0) + 1;
    });
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    return { fillers, habits, fillerTotal: sum(fillers), habitTotal: sum(habits) };
  }

  /**
   * 조음 속도: 쉬는 시간을 빼고 '말하는 동안'만의 속도.
   * (말 속도 = 쉬는 시간 포함 전체 평균, 조음 속도 = 휴지 제외. 이나라 외(2017) 한국어 발화 속도 연구의 구분을 따름)
   */
  function articulationCpm(segments) {
    const speakingMs = segments.reduce((a, s) => a + Math.max(0, s.end - s.start), 0);
    return cpm(countChars(segments.map((s) => s.text).join(' ')), speakingMs);
  }

  /** 앞 덩어리가 끝나고 다음 덩어리를 시작하기까지 thresholdMs 이상 비면 '긴 침묵' */
  function detectPauses(segments, thresholdMs) {
    const pauses = [];
    for (let i = 1; i < segments.length; i += 1) {
      const gap = segments[i].start - segments[i - 1].end;
      if (gap >= thresholdMs) pauses.push({ at: segments[i - 1].end, duration: gap });
    }
    return pauses;
  }

  /** 최근 windowMs 동안의 말 속도 (실시간 게이지용). 아직 확정되지 않은 말(interim)도 포함 */
  function windowCpm(segments, interimText, now, windowMs = 20000) {
    const from = Math.max(0, now - windowMs);
    const span = now - from;
    if (span < 3000) return 0; // 시작 직후 3초는 값이 크게 흔들려서 표시하지 않음
    let chars = countChars(interimText);
    segments.forEach((s) => {
      if (s.end <= from) return;
      const dur = Math.max(1, s.end - s.start);
      const inside = Math.min(s.end, now) - Math.max(s.start, from);
      chars += countChars(s.text) * Math.max(0, Math.min(1, inside / dur));
    });
    return cpm(chars, span);
  }

  /** 슬라이드 넘김 시각(marks)으로 구간을 나누고 구간별 시간과 속도를 계산 */
  function sectionStats(segments, marks, endMs) {
    const bounds = [0, ...marks.filter((m) => m > 0 && m < endMs).sort((a, b) => a - b), endMs];
    const sections = [];
    for (let i = 0; i < bounds.length - 1; i += 1) {
      const from = bounds[i];
      const to = bounds[i + 1];
      // 덩어리의 가운데 시점이 속한 구간에 넣는다
      const inside = segments.filter((s) => {
        const mid = (s.start + s.end) / 2;
        return mid >= from && (mid < to || (i === bounds.length - 2 && mid <= to));
      });
      const chars = countChars(inside.map((s) => s.text).join(' '));
      sections.push({
        index: i + 1, from, to, durationMs: to - from, chars,
        cpm: cpm(chars, to - from),            // 쉬는 시간 포함
        artCpm: articulationCpm(inside),       // 말하는 동안만
      });
    }
    return sections;
  }

  function normalizeForSearch(text) {
    return (text || '').replace(/\s+/g, '').replace(PUNCT, '').toLowerCase();
  }

  /** 핵심 키워드를 말했는지 확인 (띄어쓰기 차이는 무시) */
  function keywordCheck(text, keywords) {
    const hay = normalizeForSearch(text);
    const hit = [];
    const missed = [];
    keywords.map((k) => k.trim()).filter(Boolean).forEach((k) => {
      (hay.includes(normalizeForSearch(k)) ? hit : missed).push(k);
    });
    return { hit, missed };
  }

  function speedVerdict(value, min, max) {
    if (value === 0) return 'none';
    if (value < min) return 'slow';
    if (value > max) return 'fast';
    return 'good';
  }

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const fmtTime = (ms) => {
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, '0')}초`;
  };

  /**
   * 연습 한 번을 분석해 리포트를 만든다.
   * @param {{segments: object[], marks: number[], durationMs: number}} session
   * @param {object} settings DEFAULTS와 같은 모양
   */
  function analyze(session, settings = DEFAULTS) {
    const s = { ...DEFAULTS, ...settings };
    const segments = session.segments || [];
    const durationMs = session.durationMs;
    const transcript = segments.map((x) => x.text).join(' ');
    const chars = countChars(transcript);
    const overallCpm = cpm(chars, durationMs);
    const artCpm = articulationCpm(segments);
    const minutes = durationMs / 60000;
    const f = countFillers(transcript, s);
    const fillerPerMin = minutes > 0 ? (f.fillerTotal + f.habitTotal) / minutes : 0;
    const pauses = detectPauses(segments, s.pauseSec * 1000);
    const sections = sectionStats(segments, session.marks || [], durationMs);
    const kw = keywordCheck(transcript, s.keywords || []);
    const limitMs = s.timeLimitSec * 1000;
    const overtimeMs = Math.max(0, durationMs - limitMs);
    const verdict = speedVerdict(overallCpm, s.targetMin, s.targetMax);

    // ── 점수 (100점) ── 속도 30 · 군말 25 · 시간 25 · 키워드 20
    let speedScore = 30;
    if (verdict === 'slow') speedScore = 30 - ((s.targetMin - overallCpm) / 50) * 10;
    if (verdict === 'fast') speedScore = 30 - ((overallCpm - s.targetMax) / 50) * 10;
    if (verdict === 'none') speedScore = 0;
    const fillerScore = 25 - fillerPerMin * 3;
    let timeScore = 25;
    if (overtimeMs > 0) timeScore = 25 - overtimeMs / 6000;               // 6초 넘길 때마다 1점
    else if (durationMs < limitMs * 0.8) timeScore = 25 - ((limitMs * 0.8 - durationMs) / limitMs) * 50;
    const hasKeywords = kw.hit.length + kw.missed.length > 0;
    const keywordScore = hasKeywords ? (kw.hit.length / (kw.hit.length + kw.missed.length)) * 20 : null;

    const parts = {
      speed: Math.round(clamp(speedScore, 0, 30)),
      fillers: Math.round(clamp(fillerScore, 0, 25)),
      time: Math.round(clamp(timeScore, 0, 25)),
      keywords: keywordScore === null ? null : Math.round(keywordScore),
    };
    const earned = parts.speed + parts.fillers + parts.time + (parts.keywords || 0);
    const total = hasKeywords ? earned : Math.round((earned / 80) * 100);

    // ── 조언 ──
    const tips = [];
    if (verdict === 'fast') tips.push(`말이 빠른 편입니다 (분당 ${overallCpm}자, 목표 ${s.targetMin}~${s.targetMax}자). 문장 끝에서 한 박자 쉬어 보세요.`);
    if (verdict === 'slow' && artCpm >= s.targetMin) tips.push(`평균 속도가 느린 편이지만 (분당 ${overallCpm}자) 말하는 동안의 속도는 적당합니다 (분당 ${artCpm}자). 문장 사이 쉬는 시간이 길었던 것이 원인이에요.`);
    else if (verdict === 'slow') tips.push(`말이 느린 편입니다 (분당 ${overallCpm}자, 목표 ${s.targetMin}~${s.targetMax}자). 문장 사이 쉬는 시간을 줄이고 조금 더 힘 있게 말해 보세요.`);
    if (verdict === 'good') tips.push(`말 속도가 목표 범위 안에 있습니다 (분당 ${overallCpm}자). 👍`);
    if (verdict !== 'fast' && artCpm > s.targetMax) {
      tips.push(`평균은 괜찮아 보여도 말하는 순간에는 빠릅니다 (쉬는 시간 빼면 분당 ${artCpm}자). 쉬는 시간이 길어 평균이 낮아진 것이니, 쉬는 곳을 줄이기보다 문장을 천천히 말해 보세요.`);
    }
    const fastest = sections.filter((x) => x.durationMs >= 5000).sort((a, b) => b.artCpm - a.artCpm)[0];
    if (sections.length > 1 && fastest && fastest.artCpm > s.targetMax) {
      tips.push(`${fastest.index}번째 구간에서 말이 가장 빨랐습니다 (말하는 동안 분당 ${fastest.artCpm}자). 이 부분을 천천히 연습해 보세요.`);
    }
    const topHabits = Object.entries({ ...f.fillers, ...f.habits }).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (topHabits.length) {
      tips.push(`자주 나온 말버릇: ${topHabits.map(([w, n]) => `'${w}' ${n}번`).join(', ')}. 말하기 전에 잠깐 멈추는 것으로 바꿔 보세요.`);
    } else if (chars > 0) {
      tips.push('받아 적힌 군말이 없습니다. (음성 인식이 "어", "음"을 생략했을 수도 있어요)');
    }
    if (overtimeMs > 0) tips.push(`목표 시간보다 ${fmtTime(overtimeMs)} 길었습니다. 가장 긴 구간의 설명을 줄여 보세요.`);
    else if (durationMs < limitMs * 0.8) tips.push(`목표 시간의 ${Math.round((durationMs / limitMs) * 100)}%만 사용했습니다. 시연이나 예시를 더 넣을 여유가 있어요.`);
    if (pauses.length) {
      const longest = Math.max(...pauses.map((p) => p.duration));
      tips.push(`${s.pauseSec}초 이상 말이 끊긴 곳이 ${pauses.length}번 있었습니다 (가장 긴 침묵 ${(longest / 1000).toFixed(1)}초).`);
    }
    if (kw.missed.length) tips.push(`빠뜨린 핵심 키워드: ${kw.missed.join(', ')}`);

    return {
      durationMs,
      transcript,
      chars,
      cpm: overallCpm,
      articulationCpm: artCpm,
      speedVerdict: verdict,
      ...f,
      fillerPerMin: Math.round(fillerPerMin * 10) / 10,
      pauses,
      sections,
      keywords: kw,
      overtimeMs,
      score: { total: clamp(total, 0, 100), ...parts },
      tips,
    };
  }

  /** 원고를 붙여 넣었을 때 예상 발표 시간 */
  function predictScript(text, settings = DEFAULTS) {
    const s = { ...DEFAULTS, ...settings };
    const chars = countChars(text);
    const mid = Math.round((s.targetMin + s.targetMax) / 2);
    const at = (rate) => (rate > 0 ? (chars / rate) * 60000 : 0);
    const estimates = [
      { label: '느리게', rate: s.targetMin, ms: at(s.targetMin) },
      { label: '보통', rate: mid, ms: at(mid) },
      { label: '빠르게', rate: s.targetMax, ms: at(s.targetMax) },
    ];
    const limitMs = s.timeLimitSec * 1000;
    let fit = 'ok';
    if (at(s.targetMax) > limitMs) fit = 'over';       // 빠르게 말해도 넘침
    else if (at(mid) > limitMs) fit = 'tight';         // 보통 속도로는 넘침
    else if (at(s.targetMin) < limitMs * 0.6) fit = 'short';
    const idealChars = Math.round((mid * s.timeLimitSec) / 60);
    return { chars, estimates, fit, idealChars, ...countFillers(text, s), keywords: keywordCheck(text, s.keywords || []) };
  }

  return {
    DEFAULTS, countChars, cpm, articulationCpm, markText, countFillers, detectPauses, windowCpm,
    sectionStats, keywordCheck, speedVerdict, analyze, predictScript, fmtTime,
  };
}));
