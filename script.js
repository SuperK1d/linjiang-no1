/* =========================================================
   临江市第一中学 · 校园网站历史存档
   Scroll narrative, procedural audio, and quiet little wrong things.
   ========================================================= */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const body = document.body;
  const root = document.documentElement;

  /* -------------------------------------------------------
     0. State
     ------------------------------------------------------- */
  const state = {
    started: false,
    stage: 0,
    activeSection: "home",
    maxScroll: 0,
    scrollGestures: 0,
    startedAt: 0,
    endingTriggered: false,
    soundOn: false,
    modalOpen: false
  };

  const flags = {
    welcome: false,
    newsLate: false,
    noticeLate: false,
    campusWatch: false,
    historyDeep: false,
    descentPhase: -1,
    finalePhase: -1,
    finaleFlash: false
  };

  const sectionEls = [
    ["home", $("#home")],
    ["news", $("#news")],
    ["notices", $("#notices")],
    ["campus", $("#campus")],
    ["history", $("#history")],
    ["descent", $("#descent")],
    ["finale", $("#finale")]
  ].filter(([, el]) => el);

  if (history.scrollRestoration) {
    try { history.scrollRestoration = "manual"; } catch (_) {}
  }

  body.dataset.stage = "0";
  const descent = $("#descent");
  const finale = $("#finale");
  if (descent) descent.dataset.phase = "0";
  if (finale) finale.dataset.phase = "0";

  /* -------------------------------------------------------
     1. Small UI utilities
     ------------------------------------------------------- */
  const toastEl = $("#toast");
  const toastTextEl = $("#toastText");
  const toastClose = $("#toastClose");
  let toastActive = false;
  let toastTimer = 0;

  function queueToast(text, duration = 5600) {
    if (!text || !toastEl) return;
    // Only one small system notice is visible at a time. A newer event
    // replaces the old line instead of leaving a backlog over the archive.
    const actualDuration = window.innerWidth <= 720 ? Math.min(duration, 4300) : duration;
    toastTextEl.textContent = text;
    toastEl.classList.add("is-visible");
    toastActive = true;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => dismissToast(), actualDuration);
  }

  function dismissToast() {
    if (!toastActive) return;
    clearTimeout(toastTimer);
    toastEl.classList.remove("is-visible");
    toastActive = false;
  }

  if (toastClose) {
    toastClose.addEventListener("click", dismissToast);
  }

  function clearToasts() {
    toastActive = false;
    clearTimeout(toastTimer);
    if (toastEl) toastEl.classList.remove("is-visible");
  }

  const flashEl = $("#fxFlash");
  function flashScreen(red = false, duration = 480) {
    if (!flashEl || prefersReducedMotion) return;
    flashEl.classList.remove("is-flashing", "is-red");
    // restart the keyframe
    void flashEl.offsetWidth;
    if (red) flashEl.classList.add("is-red");
    flashEl.classList.add("is-flashing");
    window.setTimeout(() => flashEl.classList.remove("is-flashing", "is-red"), duration);
  }

  function setText(el, text) {
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
  }

  function formatClock(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds));
    const m = String(Math.floor(secs / 60)).padStart(2, "0");
    const s = String(secs % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function safeGet(el, prop, fallback = "") {
    return el && el[prop] != null ? el[prop] : fallback;
  }

  /* -------------------------------------------------------
     2. Procedural soundscape
     ------------------------------------------------------- */
  class Soundscape {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.droneGain = null;
      this.airGain = null;
      this.whineGain = null;
      this.heartbeatTimer = 0;
      this.heartbeatOn = false;
      this.stage = 0;
      this.enabled = false;
      this.settled = false;
      this.suspendedByPage = false;
      this.pendingSuspend = 0;
    }

    init() {
      if (this.ctx) return true;
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;

      try {
        const ctx = new AudioCtor();
        this.ctx = ctx;

        const master = ctx.createGain();
        master.gain.value = 0.0001;
        master.connect(ctx.destination);
        this.master = master;

        // low, almost-sub-audible building hum
        const droneGain = ctx.createGain();
        droneGain.gain.value = 0.0001;
        droneGain.connect(master);
        this.droneGain = droneGain;

        const droneFilter = ctx.createBiquadFilter();
        droneFilter.type = "lowpass";
        droneFilter.frequency.value = 190;
        droneFilter.Q.value = 0.7;
        droneFilter.connect(droneGain);

        const oscA = ctx.createOscillator();
        oscA.type = "sine";
        oscA.frequency.value = 42.5;
        oscA.connect(droneFilter);
        oscA.start();

        const oscB = ctx.createOscillator();
        oscB.type = "triangle";
        oscB.frequency.value = 63.1;
        const oscBGain = ctx.createGain();
        oscBGain.gain.value = 0.24;
        oscB.connect(oscBGain).connect(droneFilter);
        oscB.start();

        const droneLfo = ctx.createOscillator();
        droneLfo.type = "sine";
        droneLfo.frequency.value = 0.045;
        const droneLfoGain = ctx.createGain();
        droneLfoGain.gain.value = 0.22;
        droneLfo.connect(droneLfoGain).connect(droneFilter.detune);
        droneLfo.start();

        // room air / distant tape hiss
        const noiseBuffer = this.makeNoiseBuffer(4);
        const air = ctx.createBufferSource();
        air.buffer = noiseBuffer;
        air.loop = true;
        const airFilter = ctx.createBiquadFilter();
        airFilter.type = "lowpass";
        airFilter.frequency.value = 420;
        const airGain = ctx.createGain();
        airGain.gain.value = 0.0001;
        air.connect(airFilter).connect(airGain).connect(master);
        air.start();
        this.airGain = airGain;

        // thin high tone for the last few chapters
        const whine = ctx.createOscillator();
        whine.type = "sine";
        whine.frequency.value = 1290;
        const whineGain = ctx.createGain();
        whineGain.gain.value = 0.0001;
        whine.connect(whineGain).connect(master);
        whine.start();
        this.whineGain = whineGain;

        return true;
      } catch (err) {
        this.ctx = null;
        return false;
      }
    }

    makeNoiseBuffer(seconds) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.92 + white * 0.08;
        data[i] = last * 2.4;
      }
      return buffer;
    }

    async enable() {
      if (!this.ctx && !this.init()) return false;
      const ctx = this.ctx;
      if (!ctx) return false;
      try { await ctx.resume(); } catch (_) {}
      clearTimeout(this.pendingSuspend);
      this.enabled = true;
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setTargetAtTime(0.62, ctx.currentTime, 0.4);
      this.updateLayers();
      return true;
    }

    disable() {
      if (!this.ctx) return;
      this.enabled = false;
      const ctx = this.ctx;
      this.master.gain.cancelScheduledValues(ctx.currentTime);
      this.master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25);
      clearTimeout(this.pendingSuspend);
      this.pendingSuspend = window.setTimeout(() => {
        if (!this.enabled && this.ctx) {
          try { this.ctx.suspend(); } catch (_) {}
        }
      }, 750);
      this.stopHeartbeat();
    }

    setStage(stage) {
      this.stage = stage;
      this.updateLayers();
    }

    updateLayers() {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const on = this.enabled;
      const s = this.stage;
      const drone = on ? 0.032 + s * 0.005 : 0.0001;
      const air = on ? 0.025 + s * 0.007 : 0.0001;
      const whine = on && s >= 3 ? (s >= 5 ? 0.0075 : 0.0035) : 0.0001;
      this.droneGain.gain.setTargetAtTime(drone, t, 1.1);
      this.airGain.gain.setTargetAtTime(air, t, 1.2);
      this.whineGain.gain.setTargetAtTime(whine, t, 1.4);
      if (on && s >= 4 && !this.settled) this.startHeartbeat();
      else this.stopHeartbeat();
    }

    settle() {
      this.settled = true;
      this.stopHeartbeat();
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      this.droneGain.gain.setTargetAtTime(0.018, t, 2);
      this.airGain.gain.setTargetAtTime(0.01, t, 2);
      this.whineGain.gain.setTargetAtTime(0.0001, t, 2);
    }

    startHeartbeat() {
      if (!this.ctx || this.heartbeatOn) return;
      this.heartbeatOn = true;
      const interval = this.stage >= 5 ? 1080 : 1450;
      this.heartbeatTimer = window.setInterval(() => {
        if (!this.enabled || !this.ctx || document.hidden) return;
        this.thump(0);
        this.thump(0.17);
      }, interval);
    }

    stopHeartbeat() {
      this.heartbeatOn = false;
      clearInterval(this.heartbeatTimer);
    }

    thump(delay) {
      if (!this.ctx || !this.master) return;
      const ctx = this.ctx;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(64, t);
      osc.frequency.exponentialRampToValueAtTime(35, t + 0.2);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain).connect(this.master);
      osc.start(t);
      osc.stop(t + 0.34);
    }

    stageCue(stage) {
      if (!this.enabled || !this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const noise = ctx.createBufferSource();
      noise.buffer = this.makeNoiseBuffer(1.4);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(stage >= 4 ? 170 : 310, t);
      filter.frequency.exponentialRampToValueAtTime(stage >= 4 ? 60 : 160, t + 1.1);
      filter.Q.value = 0.7;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.05, t + 0.4);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
      noise.connect(filter).connect(gain).connect(this.master);
      noise.start(t);
      noise.stop(t + 1.4);
    }

    whisper() {
      if (!this.enabled || !this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(2.1);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(900, t);
      bp.frequency.exponentialRampToValueAtTime(260, t + 2);
      bp.Q.value = 2.2;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.036, t + 1.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.1);
      src.connect(bp).connect(gain).connect(this.master);
      src.start(t);
      src.stop(t + 2.2);
    }

    jumpSting() {
      if (!this.enabled || !this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;

      // short, sharp tape-burst
      const noise = ctx.createBufferSource();
      noise.buffer = this.makeNoiseBuffer(1.1);
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = "highpass";
      noiseFilter.frequency.value = 980;
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, t);
      noiseGain.gain.linearRampToValueAtTime(0.19, t + 0.012);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      noise.connect(noiseFilter).connect(noiseGain).connect(this.master);
      noise.start(t);
      noise.stop(t + 0.65);

      // low impact
      const hit = ctx.createOscillator();
      hit.type = "sawtooth";
      hit.frequency.setValueAtTime(230, t);
      hit.frequency.exponentialRampToValueAtTime(48, t + 0.34);
      const hitFilter = ctx.createBiquadFilter();
      hitFilter.type = "lowpass";
      hitFilter.frequency.value = 720;
      hitFilter.Q.value = 1.1;
      const hitGain = ctx.createGain();
      hitGain.gain.setValueAtTime(0.0001, t);
      hitGain.gain.linearRampToValueAtTime(0.14, t + 0.015);
      hitGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
      hit.connect(hitFilter).connect(hitGain).connect(this.master);
      hit.start(t);
      hit.stop(t + 0.5);
    }

    finalSting() {
      if (!this.enabled || !this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;

      const src = ctx.createBufferSource();
      src.buffer = this.makeNoiseBuffer(2.4);
      const bp = ctx.createBiquadFilter();
      bp.type = "highpass";
      bp.frequency.value = 900;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.21, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      src.connect(bp).connect(gain).connect(this.master);
      src.start(t);
      src.stop(t + 0.9);

      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = "sine";
      boom.frequency.setValueAtTime(62, t);
      boom.frequency.exponentialRampToValueAtTime(24, t + 1.3);
      boomGain.gain.setValueAtTime(0.0001, t);
      boomGain.gain.linearRampToValueAtTime(0.22, t + 0.04);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      boom.connect(boomGain).connect(this.master);
      boom.start(t);
      boom.stop(t + 1.7);
    }

    pageHidden() {
      this.stopHeartbeat();
      if (this.ctx && this.enabled) {
        try { this.ctx.suspend(); } catch (_) {}
        this.suspendedByPage = true;
      }
    }

    pageVisible() {
      if (this.ctx && this.enabled && this.suspendedByPage) {
        try { this.ctx.resume(); } catch (_) {}
        this.suspendedByPage = false;
        this.updateLayers();
      }
    }
  }

  const audio = new Soundscape();

  const soundToggle = $("#soundToggle");
  const soundLabel = $("#soundLabel");

  function updateSoundButton(on) {
    if (!soundToggle || !soundLabel) return;
    state.soundOn = on;
    soundToggle.classList.toggle("is-on", on);
    soundToggle.setAttribute("aria-pressed", String(on));
    soundToggle.setAttribute("aria-label", on ? "关闭声音" : "开启声音");
    soundLabel.textContent = on ? "声音：开" : "声音：关";
  }

  async function toggleSound(forceOn) {
    const wantOn = typeof forceOn === "boolean" ? forceOn : !state.soundOn;
    if (!wantOn) {
      audio.disable();
      updateSoundButton(false);
      return;
    }
    const ok = await audio.enable();
    updateSoundButton(ok);
    if (!ok) queueToast("当前浏览器无法播放声音。请使用最新版浏览器浏览。");
  }

  if (soundToggle) {
    soundToggle.addEventListener("click", () => toggleSound());
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) audio.pageHidden();
    else audio.pageVisible();
  });

  /* -------------------------------------------------------
     3. Entry
     ------------------------------------------------------- */
  const entryScreen = $("#entryScreen");
  const siteRoot = $("#siteRoot");
  const enterSound = $("#enterSound");
  const enterMute = $("#enterMute");

  function beginSite(withSound) {
    if (state.started) return;
    state.started = true;
    state.startedAt = Date.now();

    if (withSound) {
      audio.enable().then((ok) => {
        updateSoundButton(ok);
        if (ok) audio.setStage(0);
      });
    }

    body.classList.add("started");
    body.classList.remove("is-locked");
    document.activeElement?.blur?.();
    if (entryScreen) {
      entryScreen.setAttribute("aria-hidden", "true");
      window.setTimeout(() => {
        entryScreen.style.display = "none";
        entryScreen.setAttribute("inert", "");
      }, 900);
    }
    if (siteRoot) {
      siteRoot.setAttribute("aria-hidden", "false");
      siteRoot.inert = false;
    }
    const main = $("#main");
    if (main) {
      main.setAttribute("tabindex", "-1");
      window.setTimeout(() => main.focus({ preventScroll: true }), 500);
    }

    window.scrollTo({ top: 0, behavior: "auto" });
    requestAnimationFrame(() => {
      updateScene(true);
    });

  }

  enterSound?.addEventListener("click", () => beginSite(true));
  enterMute?.addEventListener("click", () => beginSite(false));

  /* -------------------------------------------------------
     4. Scroll-state helpers
     ------------------------------------------------------- */
  function getActiveSection() {
    const probe = window.scrollY + window.innerHeight * 0.44;
    let active = "home";
    // Read live positions: revealing the correction card and the ghost
    // timeline entry changes the document height while the reader is inside it.
    for (const [name, section] of sectionEls) {
      if (!section) continue;
      const top = section.getBoundingClientRect().top + window.scrollY;
      if (top <= probe) active = name;
    }
    return active;
  }

  function sectionProgress(el) {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return clamp((window.innerHeight - rect.top) / (rect.height + window.innerHeight), 0, 1);
  }

  function stickyProgress(el) {
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const distance = el.offsetHeight - window.innerHeight;
    if (distance <= 0) return 0;
    return clamp((-rect.top) / distance, 0, 1);
  }

  /* -------------------------------------------------------
     5. Stage look and copy changes
     ------------------------------------------------------- */
  const el = {
    ghostBar: $("#ghostBar"),
    ghostSection: $("#ghostSection"),
    ghostClockTime: $(".ghost-clock__time"),
    headerDate: $("#headerDate"),
    headerTime: $("#headerTime"),
    weatherText: $("#weatherText"),
    examCountdown: $("#examCountdown"),
    heroCountdown: $("#heroCountdown"),
    onlineCount: $("#onlineCount"),
    footerOnline: $("#footerOnline"),
    sideOnline: $("#sideOnline"),
    noticeOnline: $("#noticeOnline"),
    unknownVisitors: $("#unknownVisitors"),
    leftStudents: $("#leftStudents"),
    visitorCount: $("#visitorCount"),
    navNews: $("#navNews"),
    navNotices: $("#navNotices"),
    navCampus: $("#navCampus"),
    navContact: $("#navContact"),
    searchInput: $("#searchInput"),
    backTopLabel: $("#backTopLabel"),
    articleTitle: $("#newsPageTitle"),
    articleHeadline: $(".article-header h1"),
    articleTail: $("#articleTail"),
    articleCorrection: $("#articleCorrection"),
    sidePhotoCaption: $("#sidePhotoCaption"),
    parentLetter: $("#parentLetter"),
    noticeTip: $("#noticeTip p"),
    systemBanner: $("#systemBanner"),
    mapNote: $("#mapNote"),
    historyPage: $("#history"),
    campusPage: $("#campus"),
    campusPageTitle: $("#campusPageTitle"),
    galleryKicker: $("#galleryKicker"),
    galleryTitle: $("#galleryTitle"),
    galleryDesc: $("#galleryDesc"),
    galleryStatus: $("#galleryStatus"),
    floorNumber: $("#floorNumber"),
    descentSteps: $("#descentSteps"),
    endDuration: $("#endDuration"),
    endScrollCount: $("#endScrollCount"),
    finaleClock: $("#finaleClock")
  };

  const stageTitles = [
    "临江市第一中学",
    "临江市第一中学 · 校园新闻",
    "临江市第一中学 · 通知公告",
    "临江市第一中学 · 校园风光",
    "临江市第一中学 · 校园网存档",
    "临江市第一中学"
  ];

  function propagateOnline(n) {
    [el.onlineCount, el.footerOnline, el.sideOnline, el.noticeOnline].forEach((node) => {
      if (node) node.textContent = n;
    });
  }

  function applyStage(stage, isInitial = false) {
    const s = clamp(stage, 0, 5);
    body.dataset.stage = String(s);

    const labels = {
      news: ["校园新闻", "校园旧闻", "校园旧闻", "校园旧闻", "校园旧闻", "校园旧闻"],
      notices: ["通知公告", "通知公告", "未读通知", "未读通知", "41 条未读", "41 条未读"],
      campus: ["校园风光", "校园风光", "校园风光", "监控回放", "监控回放", "监控回放"],
      contact: ["联系我们", "联系我们", "联系我们", "找到我们", "找到我们", "找到我们"]
    };

    setText(el.navNews, labels.news[s]);
    setText(el.navNotices, labels.notices[s]);
    setText(el.navCampus, labels.campus[s]);
    setText(el.navContact, labels.contact[s]);

    if (s === 0) {
      if (el.weatherText) el.weatherText.innerHTML = '<i class="weather-icon">☁</i> 临江 多云 17℃';
      setText(el.examCountdown, "264");
      setText(el.heroCountdown, "264");
      propagateOnline(0);
      setText(el.unknownVisitors, "0");
      setText(el.leftStudents, "0");
    } else if (s === 1) {
      propagateOnline(1);
    } else if (s === 2) {
      if (el.weatherText) el.weatherText.innerHTML = '<i class="weather-icon">☁</i> 临江 停电 17℃';
      setText(el.examCountdown, "41");
      setText(el.heroCountdown, "41");
      propagateOnline(1);
      setText(el.unknownVisitors, "0");
      setText(el.leftStudents, "1");
      setText(el.articleTitle, "校园旧闻");
      document.title = stageTitles[2];
    } else if (s === 3) {
      if (el.weatherText) el.weatherText.innerHTML = '<i class="weather-icon">☁</i> 楼道 17℃';
      setText(el.examCountdown, "00");
      propagateOnline(41);
      setText(el.unknownVisitors, "1");
      setText(el.leftStudents, "1");
      setText(el.articleTitle, "校园旧闻");
      setText(el.backTopLabel, "回到首页");
      document.title = stageTitles[3];
    } else if (s >= 4) {
      if (el.weatherText) el.weatherText.innerHTML = '<i class="weather-icon">☁</i> 临江 有雾 17℃';
      setText(el.examCountdown, "—");
      setText(el.heroCountdown, "—");
      propagateOnline(41);
      setText(el.unknownVisitors, "1");
      setText(el.leftStudents, "—");
      setText(el.headerDate, "2019年9月17日 星期二");
      setText(el.backTopLabel, "回不去了");
      setText(el.visitorCount, "0041");
      if (el.searchInput) el.searchInput.placeholder = "搜索已归档页面…";
      document.title = stageTitles[4];
    }

    if (s >= 3 && el.ghostBar) el.ghostBar.classList.add("is-corrupt");
    if (s < 3 && el.ghostBar) el.ghostBar.classList.remove("is-corrupt");

    if (el.searchInput && s >= 4) el.searchInput.placeholder = "你在找谁？";
    if (el.articleHeadline && flags.newsLate && !el.articleHeadline.textContent.includes("未完成")) {
      el.articleHeadline.textContent = "我校举行2019年秋季应急疏散演练（未完成）";
    }

    if (!isInitial) {
      audio.setStage(s);
      if (s >= 1) audio.stageCue(s);
    }

    // intensity of the fixed analog film overlay
    const decay = [0.015, 0.055, 0.11, 0.2, 0.3, 0.4][s];
    const scan = [0, 0, 0.025, 0.08, 0.13, 0.2][s];
    const grain = [0.028, 0.035, 0.045, 0.052, 0.065, 0.075][s];
    root.style.setProperty("--decay", String(decay));
    root.style.setProperty("--scan", String(scan));
    root.style.setProperty("--grain-opacity", String(grain));

    if (!isInitial && s > 0) {
      if (s === 2) {
        flashScreen(false, 500);
      } else if (s >= 3) {
        flashScreen(true, 430);
      }
    }
  }

  function advanceStage(nextStage) {
    if (nextStage <= state.stage) return;
    state.stage = nextStage;
    applyStage(state.stage);
  }

  /* -------------------------------------------------------
     6. Local corruption triggers
     ------------------------------------------------------- */
  function triggerNewsLate() {
    if (flags.newsLate) return;
    flags.newsLate = true;
    if (el.articleCorrection) el.articleCorrection.hidden = false;
    if (el.articleHeadline) el.articleHeadline.textContent = "我校举行2019年秋季应急疏散演练（未完成）";
    if (el.articleTail) {
      el.articleTail.textContent = "【后续】截至发稿时，未到达集合点的1名学生已返回班级。但该班当日考勤记录显示：无缺席。";
    }
    if (el.sidePhotoCaption) {
      el.sidePhotoCaption.textContent = "拍摄于 2019年9月17日 17:41　合影人数：42";
    }
    $$("[data-article-read]").forEach((node) => { node.textContent = "2037"; });
    const articleState = $(".article-state");
    if (articleState) {
      articleState.textContent = "疏散演练结束后，各班有序返回教室。校园恢复正常教学秩序。";
    }
    advanceStage(2);
    queueToast("页面内容与存档记录存在 1 处出入。", 6200);
  }

  function triggerNoticeLate() {
    if (flags.noticeLate) return;
    flags.noticeLate = true;

    const noticeRows = $$(".notice-row");
    const evening = noticeRows.find((row) => row.dataset.notice === "evening");
    const blackout = noticeRows.find((row) => row.dataset.notice === "blackout");
    const maintenance = noticeRows.find((row) => row.dataset.notice === "maintenance");
    if (evening) {
      const title = evening.querySelector(".col-title");
      if (title) title.childNodes[title.childNodes.length - 1].textContent = "关于高三年级晚自习不再结束的通知";
    }
    if (blackout) {
      const title = blackout.querySelector(".col-title");
      if (title) title.textContent = "关于四号教学楼不存在的说明";
    }
    if (maintenance) {
      const title = maintenance.querySelector(".col-title");
      if (title) title.textContent = "请不要在 17:41 关闭本页面";
    }

    const letter = el.parentLetter;
    if (letter) {
      const bodyP = letter.querySelector(".letter-body");
      const replyP = letter.querySelector(".letter-reply");
      if (bodyP) {
        bodyP.textContent = "校长您好，我是高三（3）班学生家长。孩子说晚自习结束后就回家，但到现在还没有消息。电话能打通，接电话的人说她在四楼。可她说，四楼还有一间教室亮着。";
      }
      if (replyP) {
        replyP.textContent = "校方回复：我校高三年级共有三个教学班。已确认四号教学楼于2009年拆除，请家长不要相信网络传言。";
      }
    }
    if (el.noticeTip) {
      el.noticeTip.textContent = "校园网提醒：您正在阅读的通知尚未发布。发布日期：2019-09-17 17:41。";
    }
    if (el.systemBanner) {
      const title = el.systemBanner.querySelector(".system-banner__left p");
      const location = el.systemBanner.querySelector(".system-banner__right");
      if (title) title.innerHTML = "校园网运行状态：<b>异常</b>";
      if (location) location.innerHTML = "检测到校内访问 · 访问位置：<b>四号教学楼 4F 走廊</b>";
    }
    if (typeof noticeContent !== "undefined") {
      noticeContent.evening.title = "关于高三年级晚自习不再结束的通知";
      noticeContent.evening.body = `
        <p>高三年级各班：</p>
        <p>经学校研究决定，自9月17日起，高三年级晚自习不再结束。请各班班主任提醒学生留在原位，不要离开教室。</p>
        <p>晚自习结束后，请保持照明设备开启。如发现四号教学楼四层仍有灯光，请勿前往查看，也不要抬头。</p>
        <p>特此通知。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`;
      noticeContent.blackout.title = "关于四号教学楼不存在的说明";
      noticeContent.blackout.body = `
        <p>经核查，我校从未建设四号教学楼。学校现有教学楼三栋，最高为三层。</p>
        <p>2019年9月17日17时41分起，有师生反映四号教学楼四层仍有照明。该建筑已于2009年拆除，不具备供电条件。</p>
        <p>请广大师生及家长不要前往青槐路44号老校区旧址。如已在四楼，请保持安静，等待灯灭。</p>
        <p class="notice-sign">临江市第一中学 总务处<br>2019年9月17日</p>`;
      noticeContent.maintenance.title = "请不要在 17:41 关闭本页面";
      noticeContent.maintenance.body = `
        <p>校园网用户：</p>
        <p>本页面正在从 2019 年 9 月 17 日 17:41:09 的备份中恢复。恢复过程尚未结束。</p>
        <p>请在恢复完成前保持浏览器开启。不要刷新，不要关闭，也不要让屏幕熄灭。</p>
        <p>如果您看到了这条通知，说明您已经被计入访问人数。</p>
        <p class="notice-sign">临江市第一中学 信息中心<br>2019年9月17日</p>`;
      if (currentNoticeKey && ["evening", "blackout", "maintenance"].includes(currentNoticeKey)) {
        selectNotice(currentNoticeKey);
      }
    }
    setText(el.unknownVisitors, "1");
    setText(el.noticeOnline, "1");
    advanceStage(3);
    flashScreen(false, 380);
    queueToast("检测到 1 位未登记访客。", 6200);
  }

  function triggerCampusWatch() {
    if (flags.campusWatch) return;
    flags.campusWatch = true;
    el.campusPage?.classList.add("is-watch");
    setText(el.campusPageTitle, "校园监控");
    setText($("#campusBannerKicker"), "SECURITY FOOTAGE / 2019-09-17");
    setText($("#campusBannerNote"), "内部监控网络 · 未经许可禁止访问");
    setText($("#campusCrumb"), "校园监控");
    setText(el.galleryKicker, "SECURITY FOOTAGE / INTERNAL USE ONLY");
    setText(el.galleryTitle, "监控回放");
    setText(el.galleryDesc, "四号教学楼监控信号于 2019-09-17 17:41 中断。以下为系统自动备份的 41 分钟影像。观看时请保持安静。");
    if (el.galleryStatus) el.galleryStatus.innerHTML = "<i></i> 信号已接入";
    setText(el.navCampus, "监控回放");
    advanceStage(4);
    queueToast("监控服务已重新连接。正在播放 2019-09-17 的备份影像。", 6500);
    audio.whisper();
  }

  function triggerHistoryDeep() {
    if (flags.historyDeep) return;
    flags.historyDeep = true;
    el.historyPage?.classList.add("is-deep");
    if (el.mapNote) {
      el.mapNote.textContent = "图例：红色虚线区域为老校区旧址。4号教学楼于2009年拆除，但今日仍有用电记录。";
    }
    setText(el.navContact, "找到我们");
    advanceStage(4);
    queueToast("校史档案：检测到一条未登记的建筑物记录。", 6800);
    flashScreen(false, 340);
    audio.whisper();
  }

  /* -------------------------------------------------------
     7. Descent + finale
     ------------------------------------------------------- */
  function updateDescent() {
    if (!descent) return;
    const p = stickyProgress(descent);
    let phase = 0;
    if (p >= 0.78) phase = 3;
    else if (p >= 0.53) phase = 2;
    else if (p >= 0.27) phase = 1;

    if (phase !== Number(descent.dataset.phase)) {
      descent.dataset.phase = String(phase);
      if (phase !== flags.descentPhase) {
        flags.descentPhase = phase;
        if (phase === 1) audio.stageCue(4);
        if (phase === 2) audio.whisper();
        if (phase === 3) flashScreen(false, 280);
      }
    }

    if (phase >= 2) advanceStage(5);
    if (el.descentSteps) {
      const steps = 41 + Math.round(p * 164);
      setText(el.descentSteps, String(steps));
    }
    if (el.floorNumber) {
      // It never becomes a different floor.
      const floor = p > 0.7 ? "4F" : "4F";
      if (el.floorNumber.textContent !== floor) el.floorNumber.textContent = floor;
    }
  }

  let faceHoldTimer = 0;
  function updateFinale() {
    if (!finale || state.endingTriggered) return;
    const p = stickyProgress(finale);
    let phase = 0;
    if (p >= 0.72) phase = 4;
    else if (p >= 0.54) phase = 3;
    else if (p >= 0.36) phase = 2;
    else if (p >= 0.16) phase = 1;

    if (phase !== Number(finale.dataset.phase)) {
      finale.dataset.phase = String(phase);
      if (phase !== flags.finalePhase) {
        flags.finalePhase = phase;
        if (phase === 2) {
          audio.whisper();
        } else if (phase === 3) {
          audio.stageCue(5);
        } else if (phase === 4) {
          // Hard cut: no cross-fade, no warning. The face is already in the
          // DOM; adding is-jumpscare only supplies the snap and impact.
          if (!flags.finaleFlash) {
            flags.finaleFlash = true;
            finale.classList.add("is-jumpscare");
            const finalFlash = $("#finaleFlash");
            if (finalFlash && !prefersReducedMotion) {
              finalFlash.classList.remove("is-flashing");
              finalFlash.classList.add("is-jump");
              window.setTimeout(() => finalFlash.classList.remove("is-jump"), 420);
            }
            window.setTimeout(() => finale.classList.remove("is-jumpscare"), 420);
            audio.jumpSting();
          }
        }
      }

      if (phase === 4) {
        clearTimeout(faceHoldTimer);
        // If the visitor just sits there staring, the page eventually
        // decides it has been looked at enough.
        faceHoldTimer = window.setTimeout(() => triggerEnding(), 11000);
      } else {
        clearTimeout(faceHoldTimer);
      }
    }

    if (el.finaleClock) {
      if (phase >= 3) {
        const times = ["17:41:09", "17:41:09", "17:41:41", "17:4▓:09", "17:41:09"];
        setText(el.finaleClock, times[Math.floor(Math.random() * times.length)]);
      } else {
        setText(el.finaleClock, "17:41:09");
      }
    }

    if (p >= 0.855) triggerEnding();
    if (state.activeSection === "finale") advanceStage(5);
  }

  function triggerEnding() {
    if (state.endingTriggered) return;
    state.endingTriggered = true;
    clearTimeout(faceHoldTimer);
    if (!finale) return;

    finale.dataset.phase = "5";
    const finalFlash = $("#finaleFlash");
    if (finalFlash && !prefersReducedMotion) {
      finalFlash.classList.add("is-flashing");
    }
    audio.finalSting();

    // First the face and camera cut out, then the quiet archival end-card remains.
    window.setTimeout(() => {
      finale.classList.add("is-cut");
    }, prefersReducedMotion ? 30 : 520);

    window.setTimeout(() => {
      finale.classList.add("is-ended");
      body.classList.add("finished");
      body.style.overflow = "hidden";
      audio.settle();
      const endPanel = $("#finaleEnd");
      if (endPanel) endPanel.setAttribute("aria-hidden", "false");
      if (el.ghostBar) el.ghostBar.classList.remove("is-visible");
      if (el.backTopLabel) el.backTopLabel.textContent = "回不去了";
      const seconds = Math.max(0, (Date.now() - state.startedAt) / 1000);
      if (el.endDuration) el.endDuration.textContent = formatClock(seconds);
      let gestures = state.scrollGestures;
      if (gestures === 0) {
        gestures = Math.max(1, Math.round(state.maxScroll / Math.max(480, window.innerHeight * 0.8)));
      }
      if (el.endScrollCount) el.endScrollCount.textContent = String(gestures);
      document.title = "页面已关闭 · 临江市第一中学";
      const modal = $("#evidenceModal");
      if (modal && !modal.hidden) closeModal();
      const restart = $("#restartBtn");
      if (restart) window.setTimeout(() => restart.focus({ preventScroll: true }), 100);
    }, prefersReducedMotion ? 500 : 1700);
  }

  /* -------------------------------------------------------
     8. Ghost navigation / scroll chrome
     ------------------------------------------------------- */
  function ghostLabelFor(section) {
    if (section === "home") return "首页";
    if (section === "news") return state.stage >= 2 ? "校园旧闻" : "校园新闻";
    if (section === "notices") return state.stage >= 3 ? "未读通知" : "通知公告";
    if (section === "campus") return flags.campusWatch ? "校园监控" : "校园风光";
    if (section === "history") return flags.historyDeep ? "历史沿革 → 四号教学楼" : "历史沿革";
    if (section === "descent") return "四号教学楼 4F";
    if (section === "finale") return "高三（3）班";
    return "首页";
  }

  function updateChrome() {
    const y = window.scrollY;
    const active = state.activeSection;

    if (el.ghostBar) {
      const visible = state.started && !state.endingTriggered && y > 380 &&
        active !== "descent" && active !== "finale" && !document.body.classList.contains("finished");
      el.ghostBar.classList.toggle("is-visible", visible);
      el.ghostBar.setAttribute("aria-hidden", String(!visible));
    }
    setText(el.ghostSection, ghostLabelFor(active));

    const topButton = $("#backTop");
    if (topButton) {
      topButton.classList.toggle("is-visible", state.started && y > 680 && !state.endingTriggered);
    }

    const navLinks = $$(".main-nav a");
    navLinks.forEach((a) => {
      const href = a.getAttribute("href");
      const activeLink =
        (active === "home" && href === "#home") ||
        (active === "news" && href === "#news") ||
        (active === "notices" && href === "#notices") ||
        (active === "campus" && href === "#campus") ||
        (active === "history" && href === "#history");
      a.classList.toggle("is-active", Boolean(activeLink));
    });

    if (el.visitorCount && state.stage < 4) {
      const visitors = 40572 + Math.floor(y / 320);
      setText(el.visitorCount, String(visitors));
    }
  }

  /* -------------------------------------------------------
     9. Main scroll update
     ------------------------------------------------------- */
  let updateQueued = false;
  let lastUpdateAt = 0;

  function updateScene(force = false) {
    if (!state.started) return;
    updateQueued = false;
    state.maxScroll = Math.max(state.maxScroll, window.scrollY);
    state.activeSection = getActiveSection();

    const active = state.activeSection;
    if (active === "news") advanceStage(1);
    if (active === "notices") advanceStage(2);
    if (active === "campus") advanceStage(3);
    if (active === "history") advanceStage(4);
    if (active === "descent" || active === "finale") advanceStage(5);

    const news = $("#news");
    const notices = $("#notices");

    if (news && !flags.newsLate && sectionProgress(news) > 0.53) {
      triggerNewsLate();
    }
    if (notices && !flags.noticeLate && sectionProgress(notices) > 0.52) {
      triggerNoticeLate();
    }
    if (el.campusPage && !flags.campusWatch && sectionProgress(el.campusPage) > 0.2) {
      triggerCampusWatch();
    }
    if (el.historyPage && !flags.historyDeep && sectionProgress(el.historyPage) > 0.34) {
      triggerHistoryDeep();
    }

    if (el.campusPage && flags.campusWatch) {
      // Leave a little bloom of corruption in the page after the transformation.
      const cp = sectionProgress(el.campusPage);
      if (cp > 0.74) el.campusPage.classList.add("is-deep");
    }
    if (el.historyPage && flags.historyDeep) {
      const hp = sectionProgress(el.historyPage);
      if (hp > 0.72) el.historyPage.classList.add("is-ending");
    }

    if ((active === "descent" || active === "finale") && !flags.enteredDeep) {
      flags.enteredDeep = true;
      clearToasts();
    }

    updateDescent();
    updateFinale();
    updateChrome();

    const progress = window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const readBar = $("#readProgress span");
    if (readBar) readBar.style.width = `${clamp(progress, 0, 1) * 100}%`;

    // Ambient grain / late-stage atmosphere.
    if (state.stage >= 3) {
      const extraScan = active === "descent" || active === "finale" ? 0.07 : 0;
      const p = active === "descent" ? stickyProgress(descent) : active === "finale" ? stickyProgress(finale) : 0;
      root.style.setProperty("--scan", String(Math.min(0.3, (state.stage >= 5 ? 0.15 : 0.08) + p * 0.08 + extraScan)));
    }

    lastUpdateAt = performance.now();
    if (force) {
      // make sure first-frame CSS states are visible
      body.classList.add("js-ready");
    }
  }

  function queueUpdate() {
    if (updateQueued) return;
    updateQueued = true;
    requestAnimationFrame(() => updateScene());
  }

  window.addEventListener("scroll", () => {
    if (!state.started) return;
    queueUpdate();
  }, { passive: true });

  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      queueUpdate();
    }, 180);
  }, { passive: true });

  /* wheel / touch gesture counter for the ending statistics */
  let lastWheelAt = 0;
  window.addEventListener("wheel", (e) => {
    if (!state.started) return;
    const now = performance.now();
    if (e.deltaY > 4 && now - lastWheelAt > 520) {
      state.scrollGestures += 1;
      lastWheelAt = now;
    }
  }, { passive: true });

  let touchStartY = 0;
  let lastTouchAt = 0;
  window.addEventListener("touchstart", (e) => {
    if (!state.started || !e.touches?.[0]) return;
    touchStartY = e.touches[0].clientY;
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (!state.started || !e.touches?.[0]) return;
    const now = performance.now();
    if (touchStartY - e.touches[0].clientY > 40 && now - lastTouchAt > 900) {
      state.scrollGestures += 1;
      lastTouchAt = now;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  /* -------------------------------------------------------
     10. Navigation / dead links / search
     ------------------------------------------------------- */
  const backTop = $("#backTop");
  backTop?.addEventListener("click", (e) => {
    e.preventDefault();
    if (state.stage >= 4) flashScreen(false, 250);
    window.scrollTo({ top: 0, behavior: state.stage >= 3 ? "auto" : "smooth" });
    queueToast(state.stage >= 4 ? "首页已经不是您离开时的样子了。" : "正在返回首页…", 3600);
  });

  document.addEventListener("click", (e) => {
    const dead = e.target.closest("[data-dead]");
    if (!dead) return;
    e.preventDefault();
    const name = dead.getAttribute("data-dead") || "该栏目";
    const messages = state.stage >= 3
      ? [`${name}：页面不存在或已被归档。`, "该页面尚未被访问记录收录。"]
      : [`${name}：该栏目正在维护中，请稍后再试。`, "页面加载失败。错误代码：17-41。"];
    queueToast(messages[Math.floor(Math.random() * messages.length)], 4200);
    if (state.stage >= 2) flashScreen(false, 200);
  });

  const searchForm = $("#searchForm");
  const searchInput = $("#searchInput");
  searchForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = safeGet(searchInput, "value", "").trim();
    if (!q) {
      searchInput?.focus();
      queueToast("请输入搜索关键词。");
      return;
    }
    if (/四楼|四号|四班|17.?41|41/i.test(q)) {
      queueToast(`正在搜索“${q}”…`, 1800);
      window.setTimeout(() => {
        queueToast("搜索结果：1 条。该结果位于四号教学楼 4F。", 6200);
        flashScreen(state.stage >= 3, 320);
        audio.whisper();
      }, 1900);
    } else {
      queueToast(`未找到与“${q}”相关的结果。本站搜索索引建立于 2019-09-17 17:41:09 之前。`, 5600);
    }
  });

  /* keep navigation anchored to sections but update ghost chrome immediately */
  $$(".main-nav a").forEach((link) => {
    link.addEventListener("click", () => {
      window.setTimeout(() => queueUpdate(), 80);
    });
  });

  /* -------------------------------------------------------
     11. Evidence modal
     ------------------------------------------------------- */
  const evidenceData = {
    ceremony: {
      image: "assets/news-ceremony.svg",
      title: "2019年秋季开学典礼",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 2 日。启智礼堂。",
      meta: "档案编号：LJYZ-PH-0209"
    },
    sports: {
      image: "assets/news-sports.svg",
      title: "第41届田径运动会",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 12 日。画面中外圈跑道未安排比赛项目。",
      meta: "档案编号：LJYZ-PH-0341"
    },
    class: {
      image: "assets/news-class.svg",
      title: "高三（3）班 · 晚自习",
      kicker: "校园影像 / 存档",
      caption: "拍摄于 2019 年 9 月 15 日。后排靠窗座位在学籍名单中无对应姓名。",
      meta: "档案编号：LJYZ-PH-0917"
    },
    gate: {
      image: "assets/campus-gate.svg",
      title: "校园正门",
      kicker: "校园影像 / 校园风光",
      caption: "拍摄于 2019 年 9 月 17 日 17:41。校门内侧第 41 块地砖上有折返脚印。",
      meta: "档案编号：LJYZ-PH-0041"
    },
    science: {
      image: "assets/news-science.svg",
      title: "第十九届校园科技节",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 10 日。照片中所有时钟均停在 17:41。",
      meta: "档案编号：LJYZ-PH-0107"
    },
    corridor: {
      image: "assets/cctv-corridor.svg",
      title: "四号教学楼 · 四层走廊",
      kicker: "历史档案 / 未公开影像",
      caption: "拍摄于 2009 年四号楼拆除前。原始文件名：DSC_0041_不要回头.jpg",
      meta: "文件状态：已损坏",
      dark: true
    },
    evacuation: {
      image: "assets/news-class.svg",
      title: "应急疏散演练现场",
      kicker: "新闻配图 / 2019-09-17",
      caption: "拍摄于 2019-09-17 17:41:09。画面中应有 41 人，实际拍摄到 42 人。",
      meta: "原始文件已损坏 / 可用帧数 1",
      dark: true
    },
    classphoto: {
      image: "assets/class-photo.svg",
      title: "高三（3）班全体师生合影",
      kicker: "班级合影 / 档案室扫描件",
      caption: "拍摄于 2019-09-17 17:41。合影人数 42，学籍在册 41。第 42 人站在最后一排。",
      meta: "扫描件编号：LJYZ-CLASS-03-41",
      dark: true
    }
  };

  const feedData = [
    {
      image: "assets/campus-gate.svg",
      title: "CAM 01 / 校园正门",
      kicker: "监控回放 / 外网备份",
      caption: "17:41:12 — 画面中仅有 1 人。该人员未在 17:42 之后的任何摄像机中出现。",
      meta: "录像编号：CAM01-20190917-1741"
    },
    {
      image: "assets/cctv-field.svg",
      title: "CAM 02 / 操场",
      kicker: "监控回放 / 外网备份",
      caption: "检测到 8 个静止目标。全部面向四号教学楼四层。麦克风未采集到呼吸声。",
      meta: "录像编号：CAM02-20190917-1742"
    },
    {
      image: "assets/cctv-corridor.svg",
      title: "CAM 03 / 四号教学楼 4F 走廊",
      kicker: "监控回放 / 外网备份",
      caption: "本段画面重复播放 41 次。每播放一次，走廊尽头的人就靠近一点。目前距离摄像机 3 米。",
      meta: "录像编号：CAM03-20190917-1741 / 循环"
    },
    {
      image: "assets/news-class.svg",
      title: "CAM 04 / 高三（3）班",
      kicker: "监控回放 / 外网备份",
      caption: "教室内人数：41。学籍系统人数：40。请核对后排靠窗座位。",
      meta: "录像编号：CAM04-20190917-1741"
    }
  ];

  const modal = $("#evidenceModal");
  const modalImage = $("#evidenceImage");
  const modalTitle = $("#evidenceTitle");
  const modalKicker = $("#evidenceKicker");
  const modalCaption = $("#evidenceCaption");
  const modalMeta = $("#evidenceMeta");
  const modalStamp = $("#evidenceStamp");
  const modalClose = $("#evidenceClose");
  let lastFocused = null;

  function openModal({ image, title, kicker, caption, meta, stamp = "2019-09-17 17:41:09", cctv = false, dark = false }) {
    if (!modal) return;
    lastFocused = document.activeElement;
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    if (modalImage) {
      modalImage.src = image || "assets/campus-gate.svg";
      modalImage.alt = title || "影像资料";
    }
    setText(modalKicker, kicker || "影像资料 / 校园电视台");
    setText(modalTitle, title || "影像资料");
    setText(modalCaption, caption || "");
    setText(modalMeta, meta || "");
    setText(modalStamp, stamp);
    modal.classList.toggle("is-cctv", Boolean(cctv));
    modal.classList.toggle("is-dark", Boolean(dark || cctv));
    body.classList.add("modal-open");
    state.modalOpen = true;
    modalClose?.focus({ preventScroll: true });
  }

  function closeModal() {
    if (!modal || modal.hidden) return;
    const active = document.activeElement;
    if (active && modal.contains(active)) active.blur?.();
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    body.classList.remove("modal-open");
    state.modalOpen = false;
    if (lastFocused && typeof lastFocused.focus === "function") {
      lastFocused.focus({ preventScroll: true });
    }
  }

  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-evidence]");
    if (trigger) {
      const key = trigger.getAttribute("data-evidence");
      const data = evidenceData[key];
      if (data) {
        e.preventDefault();
        openModal(data);
      }
      return;
    }

    const feed = e.target.closest("[data-feed]");
    if (feed) {
      e.preventDefault();
      if (!flags.campusWatch) triggerCampusWatch();
      const idx = Number(feed.getAttribute("data-feed"));
      const data = feedData[idx] || feedData[0];
      openModal({ ...data, cctv: true, dark: true });
    }
  });

  modalClose?.addEventListener("click", closeModal);
  $$("[data-close-modal]").forEach((node) => node.addEventListener("click", closeModal));

  $("#restartBtn")?.addEventListener("click", () => {
    body.classList.remove("finished");
    body.style.overflow = "";
    window.location.reload();
  });

  document.addEventListener("keydown", (e) => {
    if (!state.modalOpen) return;
    if (e.key === "Escape") {
      closeModal();
      return;
    }
    if (e.key === "Tab" && modal) {
      const focusable = $$("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])", modal)
        .filter((node) => !node.hasAttribute("disabled") && node.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* -------------------------------------------------------
     12. Notices interactions
     ------------------------------------------------------- */
  const noticeContent = {
    holiday: {
      dept: "办公室",
      title: "关于2019年国庆节放假安排的通知",
      date: "2019-09-16",
      reads: "1,204",
      body: `
        <p>各部门、各年级：</p>
        <p>根据国家法定节假日安排，结合学校实际，现将2019年国庆节放假安排通知如下：10月1日至10月7日放假调休，共7天。10月8日（星期二）正常上课。</p>
        <p>放假期间，请各部门做好安全值班工作，遇有突发事件及时报告。高三年级补课安排由教务处另行通知。</p>
        <p>请全体同学注意出行安全，按时返校。</p>
        <p class="notice-sign">临江市第一中学 办公室<br>2019年9月16日</p>`
    },
    evening: {
      dept: "教务处",
      title: "关于调整高三年级晚自习时间的通知",
      date: "2019-09-17",
      reads: "2036",
      body: `
        <p>高三年级各班：</p>
        <p>经学校研究决定，自9月17日起，高三年级晚自习结束时间调整为21:30。请各班班主任提醒学生按时离校，注意交通安全。</p>
        <p>晚自习结束后，请关闭教室门窗及照明设备。如发现四号教学楼四层仍有灯光，请勿前往查看，并及时联系总务处。</p>
        <p>特此通知。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`
    },
    drill: {
      dept: "保卫科",
      title: "关于开展校园消防安全疏散演练的通知",
      date: "2019-09-15",
      reads: "1,842",
      body: `
        <p>各年级、各班：</p>
        <p>为进一步提高师生应急避险能力，学校定于9月17日17:41开展校园消防安全疏散演练。请各班提前熟悉疏散路线，服从现场指挥。</p>
        <p>演练期间请保持安静，不得乘坐电梯，不得返回教室取物。</p>
        <p>如听到有人在队伍后方叫你的名字，请不要回头。</p>
        <p class="notice-sign">临江市第一中学 保卫科<br>2019年9月15日</p>`
    },
    grant: {
      dept: "政教处",
      title: "关于2019年秋季国家助学金申报工作的通知",
      date: "2019-09-12",
      reads: "963",
      body: `
        <p>各位家长、同学：</p>
        <p>2019年秋季国家助学金申报工作现已开始。请符合条件的同学于9月20日前向班主任提交申请材料，逾期不再受理。</p>
        <p>学校将按照公开、公平、公正的原则组织评审，并将结果在校内公示。</p>
        <p class="notice-sign">临江市第一中学 政教处<br>2019年9月12日</p>`
    },
    blackout: {
      dept: "总务处",
      title: "关于四号教学楼临时停电的情况说明",
      date: "2019-09-17",
      reads: "41",
      body: `
        <p>9月17日下午17时41分，四号教学楼因线路故障临时停电。总务处立即组织人员抢修，于18时22分恢复供电。</p>
        <p>停电期间，楼内照明及监控系统短暂中断。经核查，未发生人员受伤，亦未影响正常教学秩序。</p>
        <p>请广大师生及家长不信谣、不传谣。</p>
        <p class="notice-sign">临江市第一中学 总务处<br>2019年9月17日</p>`
    },
    maintenance: {
      dept: "信息中心",
      title: "关于国庆假期校园网维护的通知",
      date: "2019-09-30",
      reads: "0",
      body: `
        <p>为保障校园网稳定运行，信息中心计划于国庆假期进行服务器维护。维护期间，校园网站及监控系统将暂停访问。</p>
        <p>如您在 17:41 之后仍能打开本页面，请立即关闭浏览器，并通知信息中心。</p>
        <p>请勿尝试刷新。请勿尝试关闭本页面。</p>
        <p class="notice-sign">临江市第一中学 信息中心<br>2019年9月30日</p>`
    },
    empty: {
      dept: "—",
      title: "（此条记录无标题）",
      date: "2019-09-17",
      reads: "—",
      body: `
        <p>该通知没有正文。</p>
        <p>但系统显示，它已经被您阅读。</p>
        <p class="notice-sign">记录人：您<br>2019年9月17日</p>`
    }
  };

  const modalNoticeBody = $("#noticeDetailBody");
  const modalNoticeTitle = $("#noticeDetailTitle");
  const modalNoticeDept = $("#noticeDetailDept");
  const modalNoticeDate = $("#noticeDetailDate");
  const modalNoticeReads = $("#noticeDetailReads");
  const modalNoticeTrack = $("#noticeTrack");
  let currentNoticeKey = "evening";

  function selectNotice(key) {
    const data = noticeContent[key];
    if (!data) return;
    currentNoticeKey = key;
    $$(".notice-row").forEach((row) => row.classList.toggle("is-selected", row.dataset.notice === key));
    setText(modalNoticeTitle, data.title);
    setText(modalNoticeDept, data.dept);
    setText(modalNoticeDate, data.date);
    setText(modalNoticeReads, data.reads);
    if (modalNoticeBody) modalNoticeBody.innerHTML = data.body;
    if (modalNoticeTrack) {
      modalNoticeTrack.textContent = `该通知已被阅读 ${data.reads} 次，其中校外访问 1 次。`;
    }
    if (key === "empty" || key === "maintenance" || state.stage >= 3) {
      flashScreen(false, 180);
    }
  }

  $$(".notice-row").forEach((row) => {
    row.addEventListener("click", () => selectNotice(row.dataset.notice));
  });

  /* -------------------------------------------------------
     13. Counter animation / reveals
     ------------------------------------------------------- */
  const counters = $$(".stat strong[data-count]");
  const counterObserver = "IntersectionObserver" in window
    ? new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting || entry.target.dataset.counted) return;
          entry.target.dataset.counted = "1";
          animateCount(entry.target);
        });
      }, { threshold: 0.7 })
    : null;

  function animateCount(node) {
    const target = Number(node.dataset.count || 0);
    if (!Number.isFinite(target) || target <= 0) return;
    if (prefersReducedMotion) {
      node.textContent = target.toLocaleString("zh-CN");
      return;
    }
    const start = performance.now();
    const duration = 1100;
    const raw = node.textContent;
    const pad = raw.includes(",") ? 0 : 0;
    function frame(now) {
      const t = clamp((now - start) / duration, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(target * eased);
      node.textContent = value.toLocaleString("zh-CN").padStart(pad, "0");
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  counters.forEach((node) => {
    if (counterObserver) counterObserver.observe(node);
    else node.textContent = Number(node.dataset.count || 0).toLocaleString("zh-CN");
  });

  /* small section reveal */
  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-revealed");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: "0px 0px -5% 0px" });
    $$(".timeline-item, .news-card, .duty-note, .mailbox-letter, .article-sidebar .side-panel").forEach((node) => {
      revealObserver.observe(node);
    });
  }

  /* duplicate the ticker exactly for a seamless loop */
  const tickerTrack = $(".ticker__track");
  if (tickerTrack) {
    const original = tickerTrack.innerHTML;
    tickerTrack.innerHTML = original + original;
  }

  /* -------------------------------------------------------
     14. Little ambient wrongness (tiny, slow, easy to miss)
     ------------------------------------------------------- */
  const headerTime = $("#headerTime");
  let timeFlickerTimer = 0;
  function startTimeFlicker() {
    if (timeFlickerTimer) return;
    const fixed = ["17:41", "17:41", "17:41", "17:4?", "17:41", "17:14"];
    timeFlickerTimer = window.setInterval(() => {
      if (!state.started) return;
      if (state.stage >= 3 && el.ghostClockTime && Math.random() < 0.5) {
        el.ghostClockTime.textContent = ["17:41:09", "17:41:41", "17:4▓:09", "17:41:09"][Math.floor(Math.random() * 4)];
        window.setTimeout(() => {
          if (el.ghostClockTime) el.ghostClockTime.textContent = "17:41:09";
        }, 180);
      }
      if (state.stage >= 2 && headerTime && Math.random() < 0.35) {
        headerTime.textContent = fixed[Math.floor(Math.random() * fixed.length)];
        window.setTimeout(() => { if (headerTime) headerTime.textContent = "17:41"; }, 220);
      }
    }, 3300);
  }

  // A single, low-level glitch on a title after the campus page is reached.
  let ambientGlitchTimer = 0;
  function scheduleAmbientGlitch() {
    clearTimeout(ambientGlitchTimer);
    const delay = 7000 + Math.random() * 9000;
    ambientGlitchTimer = window.setTimeout(() => {
      if (state.started && state.stage >= 3 && !state.endingTriggered && !document.hidden) {
        const candidates = [
          $(".gallery-title"),
          $("#campusPageTitle"),
          $(".article-header h1"),
          $(".timeline-head h2"),
          $("#ghostSection")
        ].filter(Boolean);
        const target = candidates[Math.floor(Math.random() * candidates.length)];
        if (target) {
          target.classList.add("glitch-text", "is-glitching");
          if (!target.dataset.text) target.dataset.text = target.textContent;
          window.setTimeout(() => target.classList.remove("is-glitching"), 360);
        }
        if (state.stage >= 4 && Math.random() < 0.3) {
          flashScreen(Math.random() < 0.4, 220);
        }
      }
      scheduleAmbientGlitch();
    }, delay);
  }

  /* -------------------------------------------------------
     15. Boot
     ------------------------------------------------------- */
  function boot() {
    applyStage(0, true);
    updateSoundButton(false);
    startTimeFlicker();
    scheduleAmbientGlitch();
    // Set the initial gallery imagery in its normal state.
    if (el.campusPage) el.campusPage.classList.remove("is-watch");
    // Site is invisible behind the entry screen; initialise layers but keep audio off.
    requestAnimationFrame(() => {
      updateChrome();
    });

    window.addEventListener("beforeunload", () => {
      audio.disable();
    });
  }

  boot();
})();
