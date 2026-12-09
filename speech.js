/**
 * 음성 인식 연결 — 브라우저의 Web Speech API(SpeechRecognition)를 감싼다.
 * 크롬에서는 음성이 구글 음성 인식 서버로 전송되어 텍스트로 바뀐다.
 *
 * 콜백: onInterim(text)  아직 확정되지 않은 말
 *       onFinal(text)    확정된 말 한 덩어리
 *       onError(message, fatal)
 */
class SpeechListener {
  static isSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  constructor({ lang = 'ko-KR', onInterim, onFinal, onError }) {
    this.lang = lang;
    this.onInterim = onInterim || (() => {});
    this.onFinal = onFinal || (() => {});
    this.onError = onError || (() => {});
    this.active = false;
    this.rec = null;
    this.restartCount = 0;
  }

  start() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      this.onError('이 브라우저는 음성 인식을 지원하지 않습니다. 크롬(Chrome)에서 열어 주세요.', true);
      return;
    }
    this.active = true;
    this.rec = new SR();
    this.rec.lang = this.lang;
    this.rec.continuous = true;       // 한 문장으로 끝내지 않고 계속 듣기
    this.rec.interimResults = true;   // 말하는 중간 결과도 받기 (실시간 표시)
    this.rec.maxAlternatives = 1;

    this.rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (!text) continue;
        if (result.isFinal) this.onFinal(text);
        else interim += (interim ? ' ' : '') + text;
      }
      this.onInterim(interim);
    };

    // 크롬은 몇 초 동안 조용하거나 일정 시간이 지나면 스스로 인식을 끝낸다.
    // 연습 중이라면 바로 다시 시작해서 끊기지 않게 한다.
    this.rec.onend = () => {
      if (!this.active) return;
      this.restartCount += 1;
      setTimeout(() => {
        if (!this.active) return;
        try { this.rec.start(); } catch (e) { /* 이미 시작된 경우 무시 */ }
      }, 150);
    };

    this.rec.onerror = (event) => {
      const messages = {
        'not-allowed': '마이크 권한이 거부되었습니다. 주소창 왼쪽의 아이콘에서 마이크를 허용해 주세요.',
        'service-not-allowed': '이 페이지에서는 음성 인식을 쓸 수 없습니다. https 주소나 파일로 연 크롬에서 시도해 주세요.',
        'audio-capture': '마이크를 찾을 수 없습니다. 마이크 연결을 확인해 주세요.',
        network: '음성 인식 서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.',
        'language-not-supported': '한국어 음성 인식을 지원하지 않는 환경입니다.',
      };
      // no-speech(한동안 말이 없음)와 aborted(재시작 과정)는 정상 흐름이라 무시
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      const fatal = event.error !== 'network';
      if (fatal) this.active = false;
      this.onError(messages[event.error] || `음성 인식 오류: ${event.error}`, fatal);
    };

    try {
      this.rec.start();
    } catch (e) {
      this.active = false;
      this.onError('음성 인식을 시작하지 못했습니다. 페이지를 새로고침해 주세요.', true);
    }
  }

  stop() {
    this.active = false;
    if (this.rec) {
      try { this.rec.stop(); } catch (e) { /* 무시 */ }
    }
  }
}

/**
 * 체험 모드 — 마이크 없이 샘플 발표를 '말하는 것처럼' 재생한다.
 * 시연 중 네트워크나 마이크 문제가 생겨도 기능을 보여 줄 수 있게 만든 것.
 * script: [{ text, gap(앞 덩어리와의 간격 ms), dur(말하는 시간 ms), slide(true면 이 덩어리 전에 슬라이드 넘김) }]
 * 시간은 '발표 시간' 기준이고, speed배 빠르게 재생한다.
 */
class DemoListener {
  constructor({ script, speed = 4, onInterim, onFinal, onSlide, onDone }) {
    Object.assign(this, { script, speed, onInterim, onFinal, onSlide, onDone });
    this.timers = [];
    this.active = false;
  }

  start() {
    this.active = true;
    let t = 0;
    const later = (virtualMs, fn) => {
      this.timers.push(setTimeout(() => { if (this.active) fn(); }, virtualMs / this.speed));
    };
    this.script.forEach((seg) => {
      t += seg.gap;
      if (seg.slide) later(t - 200, () => this.onSlide());
      const words = seg.text.split(' ');
      words.forEach((_, i) => {
        later(t + (seg.dur * i) / words.length, () => this.onInterim(words.slice(0, i + 1).join(' ')));
      });
      t += seg.dur;
      later(t, () => { this.onInterim(''); this.onFinal(seg.text); });
    });
    later(t + 800, () => this.onDone());
  }

  stop() {
    this.active = false;
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
}
