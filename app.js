// 발표 연습 코치 — 화면과 흐름
const A = window.Analyzer;
const SETTINGS_KEY = 'coach.settings';
const HISTORY_KEY = 'coach.history';
const $ = (id) => document.getElementById(id);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ───────── 저장소 ─────────
function loadJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch (e) {
    return fallback;
  }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 저장 불가 환경 */ }
}
let settings = { ...A.DEFAULTS, ...loadJSON(SETTINGS_KEY, {}) };
let history = loadJSON(HISTORY_KEY, []);

// ───────── 공통 UI ─────────
let toastTimer;
function toast(msg, ms = 2400) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function showTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  if (name === 'history') renderHistory();
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));

function markedHtml(text, lists) {
  return A.markText(text, lists).map((p) => (p.kind
    ? `<mark class="${p.kind}" title="${p.kind === 'filler' ? '간투사' : '습관어'}">${esc(p.text)}</mark>`
    : esc(p.text))).join('');
}

function renderGoals() {
  const kw = settings.keywords.length ? `핵심 키워드 ${settings.keywords.length}개` : '핵심 키워드 없음';
  $('goalSummary').innerHTML = [
    `⏱ 목표 ${mmss(settings.timeLimitSec * 1000)}`,
    `🗣 속도 ${settings.targetMin}~${settings.targetMax}자/분`,
    `⏸ 침묵 ${settings.pauseSec}초 이상 감지`,
    `🔑 ${kw}`,
  ].map((g) => `<span class="goal">${esc(g)}</span>`).join('');
}

// ───────── 연습 세션 ─────────
let session = null;
let listener = null;
let ticker = null;

function newSession(mode, sessionSettings, speed = 1) {
  return {
    mode,
    settings: sessionSettings,
    speed,
    startedAt: performance.now(),
    segments: [],
    marks: [],
    interim: '',
    segStart: null,
    lastSpeech: 0,
    warned: false,
    error: null,
    now() { return (performance.now() - this.startedAt) * this.speed; },
  };
}

function handleInterim(text) {
  if (!session) return;
  const t = session.now();
  if (text && session.segStart === null) session.segStart = t;
  if (text) session.lastSpeech = t;
  session.interim = text;
  renderTranscript();
}

function handleFinal(text) {
  if (!session || !text) return;
  const t = session.now();
  const prevEnd = session.segments.length ? session.segments[session.segments.length - 1].end : 0;
  // 중간 결과 없이 바로 확정된 경우: 보통 속도(분당 330자)로 말했다고 보고 시작 시각을 추정
  const estimated = t - (A.countChars(text) / 330) * 60000;
  const start = session.segStart ?? Math.max(prevEnd, estimated);
  session.segments.push({ text, start, end: Math.max(t, start + 1) });
  session.segStart = null;
  session.lastSpeech = t;
  renderTranscript();
  renderLiveFillers();
}

function startSession(mode) {
  if (session) return;
  if (mode === 'live' && !SpeechListener.isSupported()) {
    toast('이 브라우저는 음성 인식을 지원하지 않습니다. 크롬에서 열어 주세요.');
    return;
  }
  const isDemo = mode === 'demo';
  const sessionSettings = isDemo ? { ...settings, ...DEMO_SETTINGS } : { ...settings };
  session = newSession(mode, sessionSettings, isDemo ? 4 : 1);

  if (isDemo) {
    const script = DEMO_SCRIPT.map((s) => ({ ...s, dur: (A.countChars(s.text) / s.rate) * 60000 }));
    listener = new DemoListener({
      script,
      speed: session.speed,
      onInterim: handleInterim,
      onFinal: handleFinal,
      onSlide: nextSlide,
      onDone: () => stopSession(),
    });
  } else {
    listener = new SpeechListener({
      onInterim: handleInterim,
      onFinal: handleFinal,
      onError: (msg, fatal) => {
        toast(msg, 5000);
        if (fatal && session) {
          session.error = msg;
          stopSession();
        }
      },
    });
  }

  $('startView').hidden = true;
  $('reportView').hidden = true;
  $('liveView').hidden = false;
  $('recBadge').textContent = isDemo ? '▶ 체험 모드 (4배속 재생)' : '● 녹음 중';
  $('recBadge').classList.toggle('demo', isDemo);
  $('timerLimit').textContent = mmss(sessionSettings.timeLimitSec * 1000);
  const { targetMin: lo, targetMax: hi } = sessionSettings;
  const [gMin, gMax] = [lo - 150, hi + 150];
  $('gaugeBand').style.left = `${((lo - gMin) / (gMax - gMin)) * 100}%`;
  $('gaugeBand').style.width = `${((hi - lo) / (gMax - gMin)) * 100}%`;
  $('gaugeRange').textContent = `목표 ${lo}~${hi}`;
  $('gaugeNeedle').style.display = 'none';
  $('liveCpm').textContent = '–';
  $('liveSpeedMsg').textContent = '말을 시작해 주세요';
  $('liveSpeedMsg').className = 'stat-msg';
  renderTranscript();
  renderLiveFillers();
  listener.start();
  ticker = setInterval(tick, 250);
  tick();
}

function nextSlide() {
  if (!session) return;
  session.marks.push(session.now());
  renderTranscript();
  tick(); // 구간 표시를 다음 타이머까지 기다리지 않고 바로 갱신
  toast(`슬라이드 ${session.marks.length + 1}`, 900);
}

function tick() {
  if (!session) return;
  const s = session.settings;
  const now = session.now();
  const limit = s.timeLimitSec * 1000;
  const ratio = now / limit;

  // 타이머
  $('timerNow').textContent = mmss(now);
  const timerBox = $('timerNow').parentElement;
  timerBox.classList.toggle('warn', ratio >= 0.9 && ratio < 1);
  timerBox.classList.toggle('over', ratio >= 1);
  const fill = $('timebarFill');
  fill.style.width = `${Math.min(100, ratio * 100)}%`;
  fill.className = ratio >= 1 ? 'over' : ratio >= 0.9 ? 'warn' : '';
  if (!session.warned && limit - now <= 30000 && limit > 60000) {
    session.warned = true;
    toast('⏰ 30초 남았습니다. 마무리를 준비하세요!', 3000);
  }

  // 실시간 속도 게이지
  const live = A.windowCpm(session.segments, session.interim, now);
  if (live > 0) {
    $('liveCpm').textContent = live;
    const [gMin, gMax] = [s.targetMin - 150, s.targetMax + 150];
    const needle = $('gaugeNeedle');
    needle.style.display = 'block';
    needle.style.left = `calc(${Math.max(0, Math.min(1, (live - gMin) / (gMax - gMin))) * 100}% - 2px)`;
    const v = A.speedVerdict(live, s.targetMin, s.targetMax);
    const msg = { good: '좋은 속도예요 👍', fast: '조금 천천히! 🐢', slow: '조금 더 힘 있게 💪' }[v] || '';
    $('liveSpeedMsg').textContent = msg;
    $('liveSpeedMsg').className = `stat-msg ${v}`;
  }

  // 현재 구간
  const lastMark = session.marks.length ? session.marks[session.marks.length - 1] : 0;
  $('liveSection').textContent = `슬라이드 ${session.marks.length + 1}`;
  $('liveSectionTime').textContent = `이 구간 ${mmss(now - lastMark)}`;

  // 침묵 알림
  const silentMs = now - session.lastSpeech;
  const silent = session.lastSpeech > 0 && !session.interim && silentMs >= s.pauseSec * 1000;
  $('silenceAlert').hidden = !silent;
  if (silent) $('silenceText').textContent = `${Math.floor(silentMs / 1000)}초째 말이 없어요. 슬라이드를 넘기거나 다음 문장을 이어 가세요.`;
}

function renderTranscript() {
  const box = $('liveTranscript');
  if (!session) return;
  const lists = session.settings;
  const marks = [...session.marks];
  let html = '<span class="divider">── 슬라이드 1 ──</span>';
  let slide = 1;
  session.segments.forEach((seg) => {
    while (marks.length && (seg.start + seg.end) / 2 >= marks[0]) {
      marks.shift();
      slide += 1;
      html += `<span class="divider">── 슬라이드 ${slide} ──</span>`;
    }
    html += `${markedHtml(seg.text, lists)} `;
  });
  while (marks.length) {
    marks.shift();
    slide += 1;
    html += `<span class="divider">── 슬라이드 ${slide} ──</span>`;
  }
  if (session.interim) html += `<span class="interim">${esc(session.interim)}</span>`;
  if (!session.segments.length && !session.interim) {
    html += `<span class="placeholder">${session.mode === 'demo' ? '샘플 발표를 재생합니다…' : '말하면 여기에 받아쓰기가 표시됩니다. (마이크 권한을 허용해 주세요)'}</span>`;
  }
  box.innerHTML = html;
  box.scrollTop = box.scrollHeight;
}

function renderLiveFillers() {
  if (!session) return;
  const text = session.segments.map((s) => s.text).join(' ');
  const f = A.countFillers(text, session.settings);
  $('liveFillers').textContent = f.fillerTotal + f.habitTotal;
  $('liveFillerChips').innerHTML = [
    ...Object.entries(f.fillers).map(([w, n]) => `<span class="chip filler">${esc(w)} ${n}</span>`),
    ...Object.entries(f.habits).map(([w, n]) => `<span class="chip habit">${esc(w)} ${n}</span>`),
  ].join('');
}

function stopSession() {
  if (!session) return;
  listener.stop();
  clearInterval(ticker);
  const s = session;
  if (s.interim) handleFinal(s.interim); // 확정되기 전에 끝난 말도 포함
  const durationMs = s.now();
  session = null;
  listener = null;

  const report = A.analyze({ segments: s.segments, marks: s.marks, durationMs }, s.settings);
  const saved = s.mode === 'live' && report.chars > 0 && durationMs >= 5000;
  if (saved) {
    history.push({
      id: Date.now().toString(36),
      date: new Date().toISOString(),
      durationMs,
      timeLimitSec: s.settings.timeLimitSec,
      cpm: report.cpm,
      targetMin: s.settings.targetMin,
      targetMax: s.settings.targetMax,
      fillerPerMin: report.fillerPerMin,
      fillers: report.fillerTotal + report.habitTotal,
      pauses: report.pauses.length,
      score: report.score.total,
    });
    saveJSON(HISTORY_KEY, history);
  }
  $('liveView').hidden = true;
  $('silenceAlert').hidden = true;
  renderReport(report, s, saved);
}

// ───────── 리포트 ─────────
function renderReport(r, s, saved) {
  const view = $('reportView');
  view.hidden = false;
  const verdictText = { good: '목표 범위 안', fast: '빠름', slow: '느림', none: '측정 안 됨' }[r.speedVerdict];
  const fillerRows = [
    ...Object.entries(r.fillers).map(([w, n]) => ['간투사', w, n]),
    ...Object.entries(r.habits).map(([w, n]) => ['습관어', w, n]),
  ].sort((a, b) => b[2] - a[2]);
  const kwTotal = r.keywords.hit.length + r.keywords.missed.length;

  let banner = '';
  if (s.mode === 'demo') banner = '<div class="demo-banner">▶ 체험 모드 결과입니다 (샘플 발표, 목표 1분 15초 기준). 기록에는 저장되지 않아요.</div>';
  if (s.error) banner += `<div class="notice warn">⚠️ ${esc(s.error)}</div>`;
  if (s.mode === 'live' && !saved && r.chars > 0) banner += '<div class="demo-banner">ℹ️ 5초보다 짧은 연습은 기록에 저장하지 않아요.</div>';
  if (!r.chars) {
    view.innerHTML = `${banner}<div class="card start-card"><h2>인식된 말이 없습니다</h2>
      <p class="muted">마이크 권한과 연결을 확인하고 다시 시도해 주세요. 크롬 주소창 왼쪽 아이콘에서 마이크를 허용할 수 있어요.</p>
      <div class="report-actions"><button type="button" class="btn primary" data-act="again">다시 연습</button></div></div>`;
    bindReportActions(view);
    return;
  }

  view.innerHTML = `
    ${banner}
    <div class="card">
      <div class="report-top">
        <div class="score-ring" style="--p:${r.score.total}"><div><b>${r.score.total}</b><span class="muted">/ 100점</span></div></div>
        <div>
          <h2>연습 리포트 ${saved ? `<span class="muted small">· ${history.length}회차 저장됨</span>` : ''}</h2>
          <div class="subscores">
            <div class="subscore"><span>말 속도</span><b>${r.score.speed} <small class="muted">/ 30</small></b></div>
            <div class="subscore"><span>군말</span><b>${r.score.fillers} <small class="muted">/ 25</small></b></div>
            <div class="subscore"><span>시간</span><b>${r.score.time} <small class="muted">/ 25</small></b></div>
            <div class="subscore"><span>키워드</span><b>${r.score.keywords === null ? '–' : `${r.score.keywords} <small class="muted">/ 20</small>`}</b></div>
          </div>
          <div class="metrics">
            <div class="metric"><span>발표 시간</span><b>${mmss(r.durationMs)}</b><span>목표 ${mmss(s.settings.timeLimitSec * 1000)}</span></div>
            <div class="metric"><span>평균 속도 (쉬는 시간 포함)</span><b>${r.cpm}자/분</b><span>${verdictText} · 말하는 동안 ${r.articulationCpm}자/분</span></div>
            <div class="metric"><span>군말·습관어</span><b>${r.fillerTotal + r.habitTotal}번</b><span>1분당 ${r.fillerPerMin}번</span></div>
            <div class="metric"><span>긴 침묵</span><b>${r.pauses.length}번</b><span>${s.settings.pauseSec}초 이상</span></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <h3>💡 코치의 조언</h3>
      <ul class="tips">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>

    <div class="report-grid">
      <div class="card">
        <h3>구간별 속도 <span class="muted small">진한 막대 = 쉬는 시간 포함 · 연한 막대 = 말하는 동안 · 띠 = 목표</span></h3>
        <canvas id="sectionChart" height="220"></canvas>
      </div>
      <div class="card">
        <h3>말버릇</h3>
        ${fillerRows.length
    ? `<table class="filler-table">${fillerRows.map(([k, w, n]) => `<tr><td><span class="chip ${k === '간투사' ? 'filler' : 'habit'}">${k}</span> ${esc(w)}</td><td>${n}번</td></tr>`).join('')}</table>`
    : '<p class="muted">받아 적힌 군말이 없습니다.</p>'}
        <h3 style="margin-top:18px">핵심 키워드 ${kwTotal ? `<span class="muted small">${r.keywords.hit.length}/${kwTotal}</span>` : ''}</h3>
        ${kwTotal
    ? `<div class="chips">${r.keywords.hit.map((k) => `<span class="chip hit">✓ ${esc(k)}</span>`).join('')}${r.keywords.missed.map((k) => `<span class="chip miss">✗ ${esc(k)}</span>`).join('')}</div>`
    : '<p class="muted small">설정에서 꼭 말해야 할 키워드를 등록하면 빠뜨린 내용을 알려 드려요.</p>'}
      </div>
    </div>

    <div class="card" style="margin-top:18px">
      <h3>받아쓰기 <span class="muted small"><mark class="filler">간투사</mark> <mark class="habit">습관어</mark></span></h3>
      <div class="transcript" style="margin-top:0">${reportTranscriptHtml(r, s)}</div>
      <div class="limit-note">ℹ️ 음성 인식은 "어", "음" 같은 짧은 소리를 받아 적지 않고 생략하는 경우가 많아서 실제 간투사 수는 더 많을 수 있습니다.
        속도는 받아 적힌 글자 수 기준이라 인식이 빠뜨린 말만큼 낮게 나올 수 있어요.</div>
    </div>

    <div class="report-actions">
      <button type="button" class="btn primary" data-act="again">다시 연습</button>
      <button type="button" class="btn" data-act="history">연습 기록 보기</button>
    </div>`;
  bindReportActions(view);
  drawSectionChart($('sectionChart'), r.sections, s.settings);
}

function reportTranscriptHtml(r, s) {
  const marks = [...s.marks];
  let html = '';
  let slide = 1;
  html += '<span class="divider">── 슬라이드 1 ──</span>';
  s.segments.forEach((seg) => {
    while (marks.length && (seg.start + seg.end) / 2 >= marks[0]) {
      marks.shift();
      slide += 1;
      html += `<span class="divider">── 슬라이드 ${slide} ──</span>`;
    }
    html += `${markedHtml(seg.text, s.settings)} `;
  });
  return html;
}

function bindReportActions(view) {
  view.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.act === 'again') {
      view.hidden = true;
      $('startView').hidden = false;
    } else {
      showTab('history');
    }
  }));
}

// ───────── 차트 (canvas, 외부 라이브러리 없음) ─────────
function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = Number(canvas.getAttribute('height'));
  canvas.style.height = `${h}px`;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = '12px system-ui, sans-serif';
  return { ctx, w, h };
}

function drawAxes(ctx, w, h, pad, max, step) {
  ctx.strokeStyle = '#eceef4';
  ctx.fillStyle = '#8a90a2';
  ctx.textAlign = 'right';
  for (let v = 0; v <= max; v += step) {
    const y = pad.top + (h - pad.top - pad.bottom) * (1 - v / max);
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w - pad.right, y); ctx.stroke();
    ctx.fillText(v, pad.left - 6, y + 4);
  }
}

function drawBand(ctx, w, h, pad, max, lo, hi) {
  const plotH = h - pad.top - pad.bottom;
  const y1 = pad.top + plotH * (1 - Math.min(hi, max) / max);
  const y2 = pad.top + plotH * (1 - lo / max);
  ctx.fillStyle = 'rgba(22, 163, 74, .12)';
  ctx.fillRect(pad.left, y1, w - pad.left - pad.right, y2 - y1);
}

function niceMax(v, step) {
  return Math.max(step, Math.ceil(v / step) * step);
}

/** 눈금이 4~6개 정도가 되도록 1·2·5 단위로 간격을 고른다 */
function niceStep(max, minStep) {
  const raw = Math.max(minStep, max / 5);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const unit = [1, 2, 5, 10].find((m) => m * pow >= raw) * pow;
  return Math.max(minStep, unit);
}

function drawSectionChart(canvas, sections, s) {
  if (!canvas) return;
  const { ctx, w, h } = setupCanvas(canvas);
  const pad = { top: 18, right: 10, bottom: 38, left: 40 };
  const max = niceMax(Math.max(s.targetMax + 50, ...sections.map((x) => Math.max(x.cpm, x.artCpm))), 100);
  drawAxes(ctx, w, h, pad, max, 100);
  drawBand(ctx, w, h, pad, max, s.targetMin, s.targetMax);
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const group = plotW / sections.length;
  const barW = Math.min(40, group * 0.3);
  const bar = (x, value, color) => {
    const bh = (value / max) * plotH;
    ctx.fillStyle = color;
    ctx.fillRect(x, pad.top + plotH - bh, barW, bh);
    ctx.fillStyle = '#1d2130';
    ctx.textAlign = 'center';
    ctx.fillText(value, x + barW / 2, pad.top + plotH - bh - 5);
  };
  sections.forEach((sec, i) => {
    const cx = pad.left + group * i + group / 2;
    const v = A.speedVerdict(sec.cpm, s.targetMin, s.targetMax);
    bar(cx - barW - 2, sec.cpm, { good: '#16a34a', fast: '#dc2626', slow: '#d97706', none: '#c4c7d2' }[v]);
    bar(cx + 2, sec.artCpm, '#b8b2f5');
    ctx.fillStyle = '#6b7183';
    ctx.textAlign = 'center';
    ctx.fillText(`슬라이드 ${sec.index}`, cx, h - 20);
    ctx.fillText(mmss(sec.durationMs), cx, h - 5);
  });
}

function drawHistoryChart(canvas, values, opts) {
  const { ctx, w, h } = setupCanvas(canvas);
  const pad = { top: 18, right: 14, bottom: 26, left: 40 };
  const top = Math.max(opts.minMax || 0, ...values);
  const step = niceStep(top, opts.step);
  const max = niceMax(top, step);
  drawAxes(ctx, w, h, pad, max, step);
  if (opts.band) drawBand(ctx, w, h, pad, max, opts.band[0], opts.band[1]);
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const inset = 28; // 첫·마지막 점의 숫자가 축 글자와 겹치지 않게
  const xAt = (i) => pad.left + (values.length === 1 ? plotW / 2 : inset + ((plotW - inset * 2) * i) / (values.length - 1));
  const yAt = (v) => pad.top + plotH * (1 - v / max);
  if (opts.type === 'bar') {
    const bw = Math.min(36, (plotW / values.length) * 0.5);
    values.forEach((v, i) => {
      const x = values.length === 1 ? xAt(0) : pad.left + (plotW / values.length) * (i + 0.5);
      ctx.fillStyle = opts.color;
      ctx.fillRect(x - bw / 2, yAt(v), bw, pad.top + plotH - yAt(v));
      ctx.fillStyle = '#1d2130'; ctx.textAlign = 'center';
      ctx.fillText(v, x, yAt(v) - 5);
      ctx.fillStyle = '#6b7183';
      ctx.fillText(`${i + 1}회`, x, h - 8);
    });
    return;
  }
  ctx.strokeStyle = opts.color; ctx.lineWidth = 2.5;
  ctx.beginPath();
  values.forEach((v, i) => (i ? ctx.lineTo(xAt(i), yAt(v)) : ctx.moveTo(xAt(i), yAt(v))));
  ctx.stroke();
  values.forEach((v, i) => {
    ctx.fillStyle = opts.color;
    ctx.beginPath(); ctx.arc(xAt(i), yAt(v), 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d2130'; ctx.textAlign = 'center';
    ctx.fillText(v, xAt(i), yAt(v) - 9);
    ctx.fillStyle = '#6b7183';
    ctx.fillText(`${i + 1}회`, xAt(i), h - 8);
  });
}

// ───────── 연습 기록 ─────────
function renderHistory() {
  const has = history.length > 0;
  $('historyEmpty').hidden = has;
  $('historyBody').hidden = !has;
  if (!has) return;
  const last = history[history.length - 1];
  drawHistoryChart($('historyCpmChart'), history.map((x) => x.cpm),
    { step: 100, color: '#5b4bdb', band: [last.targetMin, last.targetMax], minMax: last.targetMax + 50 });
  drawHistoryChart($('historyFillerChart'), history.map((x) => x.fillerPerMin),
    { step: 2, color: '#f59e0b', type: 'bar', minMax: 4 });
  $('historyRows').innerHTML = history.map((x, i) => {
    const d = new Date(x.date);
    return `<tr><td>${i + 1}회</td><td>${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</td>
      <td>${mmss(x.durationMs)} / ${mmss(x.timeLimitSec * 1000)}</td><td>${x.cpm}자/분</td><td>${x.fillerPerMin}</td><td>${x.pauses}번</td><td><b>${x.score}</b></td></tr>`;
  }).reverse().join('');
}
$('clearHistoryBtn').addEventListener('click', () => {
  if (!history.length) return;
  history = [];
  saveJSON(HISTORY_KEY, history);
  renderHistory();
  toast('연습 기록을 지웠습니다');
});

// ───────── 원고 분석 ─────────
$('scriptInput').addEventListener('input', () => {
  $('scriptCount').textContent = `${A.countChars($('scriptInput').value).toLocaleString()}자 (공백·문장부호 제외)`;
});
$('scriptBtn').addEventListener('click', () => {
  const text = $('scriptInput').value;
  const out = $('scriptResult');
  if (!A.countChars(text)) { toast('원고를 먼저 붙여 넣어 주세요'); return; }
  const r = A.predictScript(text, settings);
  const limit = settings.timeLimitSec * 1000;
  const fitMsg = {
    ok: `✅ 목표 시간(${mmss(limit)})에 알맞은 분량입니다.`,
    tight: `⚠️ 보통 속도로 읽으면 목표 시간(${mmss(limit)})을 넘습니다. 약 ${(r.chars - r.idealChars).toLocaleString()}자를 줄이면 여유가 생겨요.`,
    over: `⛔ 빠르게 읽어도 목표 시간(${mmss(limit)})을 넘습니다. 약 ${(r.chars - r.idealChars).toLocaleString()}자를 줄여야 해요.`,
    short: `ℹ️ 목표 시간(${mmss(limit)})에 비해 원고가 짧습니다. 예시나 시연 설명을 더 넣을 수 있어요.`,
  }[r.fit];
  const kwTotal = r.keywords.hit.length + r.keywords.missed.length;
  out.innerHTML = `
    <div class="card">
      <h3>예상 발표 시간 <span class="muted small">${r.chars.toLocaleString()}자 · 목표 시간에 맞는 분량 약 ${r.idealChars.toLocaleString()}자</span></h3>
      <div class="estimates">${r.estimates.map((e) => `<div class="estimate ${e.ms > limit ? 'over' : ''}"><span class="muted small">${e.label} (${e.rate}자/분)</span><b>${mmss(e.ms)}</b></div>`).join('')}</div>
      <div class="fit ${r.fit}">${fitMsg}</div>
    </div>
    <div class="card">
      <h3>원고 속 말버릇 <span class="muted small">간투사 ${r.fillerTotal} · 습관어 ${r.habitTotal}</span></h3>
      ${kwTotal ? `<div class="chips" style="margin-bottom:12px">${r.keywords.hit.map((k) => `<span class="chip hit">✓ ${esc(k)}</span>`).join('')}${r.keywords.missed.map((k) => `<span class="chip miss">✗ ${esc(k)}</span>`).join('')}</div>` : ''}
      <div class="script-preview">${markedHtml(text, settings)}</div>
    </div>`;
});

// ───────── 설정 ─────────
const toList = (v) => [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))];
function fillSettings(s) {
  $('setTime').value = s.timeLimitSec / 60;
  $('setPause').value = s.pauseSec;
  $('setMin').value = s.targetMin;
  $('setMax').value = s.targetMax;
  $('setKeywords').value = s.keywords.join(', ');
  $('setFillers').value = s.fillerWords.join(', ');
  $('setHabits').value = s.habitWords.join(', ');
}
$('settingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const min = Number($('setMin').value);
  const max = Number($('setMax').value);
  const time = Number($('setTime').value);
  const pause = Number($('setPause').value);
  if (!(min > 0 && max > min)) { toast('속도 상한은 하한보다 커야 합니다'); return; }
  if (!(time > 0) || !(pause > 0)) { toast('시간 값을 확인해 주세요'); return; }
  settings = {
    ...settings,
    timeLimitSec: Math.round(time * 60),
    pauseSec: pause,
    targetMin: min,
    targetMax: max,
    keywords: toList($('setKeywords').value),
    fillerWords: toList($('setFillers').value),
    habitWords: toList($('setHabits').value),
  };
  saveJSON(SETTINGS_KEY, settings);
  renderGoals();
  toast('설정을 저장했습니다');
});
$('resetSettingsBtn').addEventListener('click', () => fillSettings({ ...A.DEFAULTS, keywords: settings.keywords }));

// ───────── 시작 ─────────
$('startBtn').addEventListener('click', () => startSession('live'));
$('demoBtn').addEventListener('click', () => startSession('demo'));
$('stopBtn').addEventListener('click', stopSession);
$('nextSlideBtn').addEventListener('click', (e) => {
  e.currentTarget.blur(); // 버튼에 포커스가 남으면 Space가 클릭으로도 처리되어 두 번 넘어가는 것을 방지
  nextSlide();
});
document.addEventListener('keydown', (e) => {
  if (!session || ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (e.code === 'Space' || e.key === 'ArrowRight' || e.key === 'PageDown') {
    e.preventDefault();
    nextSlide();
  } else if (e.key === 'Escape') {
    stopSession();
  }
});
window.addEventListener('resize', () => { if (!$('tab-history').hidden) renderHistory(); });

if (!SpeechListener.isSupported()) {
  $('unsupported').hidden = false;
  $('startBtn').disabled = true;
}
fillSettings(settings);
renderGoals();
