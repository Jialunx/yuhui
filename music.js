// 背景音乐：用 Web Audio 现场合成的环境音（慢和弦铺底 + 偶尔几声风铃），不用音频文件，没有版权问题。
// 默认开；浏览器规定第一次触摸后才能出声。开关存在 localStorage，嵌在首页里的 3D 小窗不出声。
(function () {
  const KEY = 'yuhui.music';
  const embedded = window.top !== window;
  let ctx = null, master = null, wet = null, timer = null, on = false, started = false;
  const pref = () => localStorage.getItem(KEY) !== 'off';
  const buttons = [];

  // 和弦（MIDI）：D 大调里的 Dmaj9 → Bm9 → Gmaj9 → Asus，慢、亮、不抢戏
  const CHORDS = [
    [50, 57, 61, 64, 66], [47, 54, 57, 61, 62], [43, 50, 54, 57, 59], [45, 52, 57, 59, 62],
  ];
  const BELL = [69, 71, 73, 76, 78, 81, 83, 85];       // D 大调五声，高八度
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const CHORD_S = 11;

  function impulse(sec) {
    const n = ctx.sampleRate * sec, b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    }
    return b;
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    const verb = ctx.createConvolver(); verb.buffer = impulse(5);
    wet = ctx.createGain(); wet.gain.value = 0.55;
    master.connect(comp); comp.connect(ctx.destination);
    wet.connect(verb); verb.connect(comp);
  }

  function pad(notes, t0, dur) {
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 0.4;
    f.frequency.setValueAtTime(500, t0); f.frequency.linearRampToValueAtTime(1100, t0 + dur / 2); f.frequency.linearRampToValueAtTime(600, t0 + dur + 5);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 4); g.gain.setValueAtTime(0.05, t0 + dur); g.gain.linearRampToValueAtTime(0, t0 + dur + 5);
    f.connect(g); g.connect(master); g.connect(wet);
    for (const m of notes) for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(m); o.detune.value = det;
      o.connect(f); o.start(t0); o.stop(t0 + dur + 5.2);
    }
    const b = ctx.createOscillator(), bg = ctx.createGain();     // 低音
    b.type = 'sine'; b.frequency.value = hz(notes[0] - 12);
    bg.gain.setValueAtTime(0, t0); bg.gain.linearRampToValueAtTime(0.07, t0 + 3); bg.gain.setValueAtTime(0.07, t0 + dur); bg.gain.linearRampToValueAtTime(0, t0 + dur + 4);
    b.connect(bg); bg.connect(master); b.start(t0); b.stop(t0 + dur + 4.2);
  }

  function bell(t) {
    const m = BELL[Math.floor(Math.random() * BELL.length)];
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = hz(m); o2.type = 'sine'; o2.frequency.value = hz(m) * 2.01;
    const v = 0.018 + Math.random() * 0.02;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
    o.connect(g); o2.connect(g); g.connect(wet); g.connect(master);
    o.start(t); o2.start(t); o.stop(t + 3.6); o2.stop(t + 3.6);
  }

  let nextChord = 0, ci = 0, nextBell = 0;
  function schedule() {
    const now = ctx.currentTime;
    while (nextChord < now + 2) { pad(CHORDS[ci % CHORDS.length], nextChord, CHORD_S); ci++; nextChord += CHORD_S; }
    while (nextBell < now + 2) { if (Math.random() < 0.7) bell(nextBell); nextBell += 1.6 + Math.random() * 3.2; }
  }

  function start() {
    if (embedded) return;
    if (!ctx) build();
    ctx.resume();
    if (!started) { nextChord = nextBell = ctx.currentTime + 0.1; started = true; }
    clearInterval(timer); schedule(); timer = setInterval(schedule, 500);
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 3);
    on = true; paint();
  }
  function stop() {
    on = false; paint();
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setValueAtTime(master.gain.value, ctx.currentTime);
    master.gain.linearRampToValueAtTime(0, ctx.currentTime + 1.2);
    clearInterval(timer);
    setTimeout(() => { if (!on) ctx.suspend(); }, 1400);
  }
  function paint() {
    const st = ctx ? on : pref();          // 还没出声前，按偏好显示
    for (const b of buttons) {
      b.classList.toggle('off', !st);
      b.setAttribute('aria-pressed', st);
      b.title = st ? '关闭声音' : '打开声音';
    }
  }

  // 第一次触摸时按偏好开始（浏览器只允许用户操作后出声）
  function firstTouch(e) {
    if (e && buttons.some(b => b.contains(e.target))) return;     // 点的就是开关：交给开关自己处理
    removeEventListener('pointerup', firstTouch, true); removeEventListener('keydown', firstTouch, true);
    if (pref() && !on) start();
  }
  if (!embedded) { addEventListener('pointerup', firstTouch, true); addEventListener('keydown', firstTouch, true); }
  else {                                   // 首页里的 3D 小窗：触摸转给外层页面（同源，用户操作会传到外层）
    const kick = () => { try { window.top.YuhuiMusic && window.top.YuhuiMusic.kick(); } catch (e) {} };
    addEventListener('pointerup', kick, true);
  }
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) { clearInterval(timer); ctx.suspend(); }
    else if (on) { ctx.resume(); nextChord = Math.max(nextChord, ctx.currentTime); nextBell = Math.max(nextBell, ctx.currentTime); timer = setInterval(schedule, 500); }
  });

  // —— 按键反馈：轻柔的"嗒"一声 + 系统触感（App 里）。声音跟着喇叭开关，触感一直有 ——
  let lastTick = 0;
  function feedback(kind) {
    const h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.haptic;
    if (h) h.postMessage(kind);
    if (!ctx || !on || ctx.state !== 'running') return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    if (kind === 'tick') {                                   // 拖滑块：很轻的一下
      o.type = 'sine'; o.frequency.value = 1900;
      g.gain.setValueAtTime(0.025, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    } else {                                                 // 按键：圆润的"嗒"
      o.type = 'sine'; o.frequency.setValueAtTime(1250, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.06);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    }
    o.connect(g); g.connect(ctx.destination); g.connect(wet); o.start(t); o.stop(t + 0.15);
  }
  const TAPPABLE = 'button, a[href], [role="button"], [role="menuitem"], select, input[type="date"], .day, .tile, label';
  function onTap(e) {
    const el = e.target.closest && e.target.closest(TAPPABLE);
    if (!el || el.classList.contains('music')) return;
    send('tap');
  }
  function onSlide(e) {
    if (e.target.type !== 'range') return;
    const now = performance.now(); if (now - lastTick < 45) return; lastTick = now;
    send('tick');
  }
  function send(kind) {
    if (embedded) { try { window.top.YuhuiMusic && window.top.YuhuiMusic.feedback(kind); } catch (e) {} }
    else feedback(kind);
  }
  addEventListener('click', onTap, true);
  addEventListener('input', onSlide, true);

  window.YuhuiMusic = {
    feedback,
    kick: () => firstTouch(),
    state: () => ({ on, ctx: ctx && ctx.state, gain: master && +master.gain.value.toFixed(2) }),
    button(el) {
      if (embedded) { el.hidden = true; return; }
      buttons.push(el); paint();
      el.addEventListener('click', e => {
        e.stopPropagation();
        removeEventListener('pointerup', firstTouch, true);
        if (on) { feedback('tap'); stop(); localStorage.setItem(KEY, 'off'); } else { localStorage.setItem(KEY, 'on'); start(); feedback('tap'); }
      });
    },
  };
})();
