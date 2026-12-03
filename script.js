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
    secondGaze: false,
    historyDeep: false,
    finalePhase: -1,
    finaleFlash: false
  };

  const sectionEls = [
    ["home", $("#home")],
    ["news", $("#news")],
    ["notices", $("#notices")],
    ["campus", $("#campus")],
    ["history", $("#history")],
    ["finale", $("#finale")]
  ].filter(([, el]) => el);

  if (history.scrollRestoration) {
    try { history.scrollRestoration = "manual"; } catch (_) {}
  }

  body.dataset.stage = "0";
  const finale = $("#finale");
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
  function flashScreen() {
    // The archive has no screen flashes while browsing. Transitions are carried
    // by the copy, the scroll and the audio instead.
    if (flashEl) flashEl.classList.remove("is-flashing", "is-red");
  }

  function campusSwitchFlash() {
    // One intentional exception: the hard cut from the photo gallery into the
    // surveillance feed. Neutral light, never red.
    if (!flashEl || prefersReducedMotion) return;
    flashEl.classList.remove("is-flashing", "is-red");
    void flashEl.offsetWidth;
    flashEl.classList.add("is-flashing");
    window.setTimeout(() => flashEl.classList.remove("is-flashing", "is-red"), 520);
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

      // Everything is compressed together so the sting hits hard without
      // turning into a clipped, painful mess.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 10;
      comp.ratio.value = 8;
      comp.attack.value = 0.002;
      comp.release.value = 0.25;
      comp.connect(this.master);

      // 1. the first crack: a high, dry tape transient
      const crack = ctx.createBufferSource();
      crack.buffer = this.makeNoiseBuffer(0.8);
      const crackFilter = ctx.createBiquadFilter();
      crackFilter.type = "highpass";
      crackFilter.frequency.value = 1500;
      const crackGain = ctx.createGain();
      crackGain.gain.setValueAtTime(0.0001, t);
      crackGain.gain.linearRampToValueAtTime(0.3, t + 0.008);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      crack.connect(crackFilter).connect(crackGain).connect(comp);
      crack.start(t);
      crack.stop(t + 0.28);

      // 2. low body: a saw impact that drops into the floor
      const hit = ctx.createOscillator();
      hit.type = "sawtooth";
      hit.frequency.setValueAtTime(210, t);
      hit.frequency.exponentialRampToValueAtTime(38, t + 0.4);
      const hitFilter = ctx.createBiquadFilter();
      hitFilter.type = "lowpass";
      hitFilter.frequency.value = 540;
      hitFilter.Q.value = 1.1;
      const hitGain = ctx.createGain();
      hitGain.gain.setValueAtTime(0.0001, t);
      hitGain.gain.linearRampToValueAtTime(0.2, t + 0.012);
      hitGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      hit.connect(hitFilter).connect(hitGain).connect(comp);
      hit.start(t);
      hit.stop(t + 0.95);

      // 3. sub drop, felt more than heard
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(92, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + 1.4);
      subGain.gain.setValueAtTime(0.0001, t);
      subGain.gain.linearRampToValueAtTime(0.18, t + 0.03);
      subGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      sub.connect(subGain).connect(comp);
      sub.start(t);
      sub.stop(t + 1.55);

      // 4. a distorted, human-adjacent scream: two detuned saws, a fast
      //    vibrato and a soft overdrive
      const scream = ctx.createOscillator();
      scream.type = "sawtooth";
      scream.frequency.setValueAtTime(760, t);
      scream.frequency.exponentialRampToValueAtTime(340, t + 0.8);
      const screamB = ctx.createOscillator();
      screamB.type = "sawtooth";
      screamB.frequency.setValueAtTime(1140, t);
      screamB.frequency.exponentialRampToValueAtTime(505, t + 0.72);
      screamB.detune.value = 11;

      const vibrato = ctx.createOscillator();
      vibrato.type = "sine";
      vibrato.frequency.value = 21;
      const vibratoGain = ctx.createGain();
      vibratoGain.gain.value = 72;
      vibrato.connect(vibratoGain);
      vibratoGain.connect(scream.frequency);
      vibratoGain.connect(screamB.frequency);

      const screamMix = ctx.createGain();
      screamMix.gain.value = 0.5;
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i += 1) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * 5.5);
      }
      shaper.curve = curve;
      shaper.oversample = "2x";
      const screamFilter = ctx.createBiquadFilter();
      screamFilter.type = "bandpass";
      screamFilter.frequency.value = 760;
      screamFilter.Q.value = 1.2;
      const screamGain = ctx.createGain();
      screamGain.gain.setValueAtTime(0.0001, t);
      screamGain.gain.linearRampToValueAtTime(0.14, t + 0.018);
      screamGain.gain.setValueAtTime(0.12, t + 0.35);
      screamGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
      scream.connect(screamMix);
      screamB.connect(screamMix);
      screamMix.connect(shaper).connect(screamFilter).connect(screamGain).connect(comp);
      scream.start(t);
      screamB.start(t);
      vibrato.start(t);
      scream.stop(t + 1.0);
      screamB.stop(t + 1.0);
      vibrato.stop(t + 1.0);

      // 5. a thin metallic cluster, like the room itself ringing
      [1830, 2210, 2680].forEach((freq, index) => {
        const ring = ctx.createOscillator();
        const ringGain = ctx.createGain();
        ring.type = index === 1 ? "triangle" : "sine";
        ring.frequency.setValueAtTime(freq, t);
        ring.frequency.exponentialRampToValueAtTime(freq * 0.86, t + 0.45);
        ringGain.gain.setValueAtTime(0.0001, t);
        ringGain.gain.linearRampToValueAtTime(0.032 / (index + 1), t + 0.01);
        ringGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        ring.connect(ringGain).connect(comp);
        ring.start(t);
        ring.stop(t + 0.6);
      });

      // 6. a long, descending tape tail so the scare does not simply stop
      const tail = ctx.createBufferSource();
      tail.buffer = this.makeNoiseBuffer(1.8);
      const tailFilter = ctx.createBiquadFilter();
      tailFilter.type = "bandpass";
      tailFilter.frequency.setValueAtTime(1500, t + 0.12);
      tailFilter.frequency.exponentialRampToValueAtTime(170, t + 1.7);
      tailFilter.Q.value = 0.8;
      const tailGain = ctx.createGain();
      tailGain.gain.setValueAtTime(0.0001, t + 0.12);
      tailGain.gain.linearRampToValueAtTime(0.1, t + 0.2);
      tailGain.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
      tail.connect(tailFilter).connect(tailGain).connect(comp);
      tail.start(t + 0.12);
      tail.stop(t + 1.9);

      // 7. a second, quieter impact half a beat later
      const second = ctx.createOscillator();
      const secondGain = ctx.createGain();
      second.type = "sine";
      second.frequency.setValueAtTime(74, t + 0.11);
      second.frequency.exponentialRampToValueAtTime(30, t + 0.55);
      secondGain.gain.setValueAtTime(0.0001, t + 0.11);
      secondGain.gain.linearRampToValueAtTime(0.12, t + 0.125);
      secondGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
      second.connect(secondGain).connect(comp);
      second.start(t + 0.11);
      second.stop(t + 0.75);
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
    noticeOnline: $("#noticeOnline"),
    unknownVisitors: $("#unknownVisitors"),
    visitorCount: $("#visitorCount"),
    navNews: $("#navNews"),
    navNotices: $("#navNotices"),
    navCampus: $("#navCampus"),
    navContact: $("#navContact"),
    searchInput: $("#searchInput"),
    articleTitle: $("#newsPageTitle"),
    articleHeadline: $(".article-header h1"),
    articleTail: $("#articleTail"),
    articleCorrection: $("#articleCorrection"),
    sidePhotoCaption: $("#sidePhotoCaption"),
    articlePhotoCaption: $("#articlePhotoCaption"),
    newsGaze: $("#newsGaze"),
    newsAttendance: $("#newsAttendance"),
    parentLetter: $("#parentLetter"),
    noticeTip: $("#noticeTip"),
    systemBanner: $("#systemBanner"),
    systemStatus: $("#systemStatus"),
    gazeCount: $("#gazeCount"),
    historyPage: $("#history"),
    archiveBridge: $("#archiveBridge"),
    incidentReport: $("#incidentReport"),
    campusPage: $("#campus"),
    campusPageTitle: $("#campusPageTitle"),
    galleryKicker: $("#galleryKicker"),
    galleryTitle: $("#galleryTitle"),
    galleryDesc: $("#galleryDesc"),
    galleryStatus: $("#galleryStatus"),
    endDuration: $("#endDuration"),
    endScrollCount: $("#endScrollCount"),
    finaleClock: $("#finaleClock")
  };

  const stageTitles = [
    "临江市第一中学",
    "临江市第一中学 · 校园新闻",
    "临江市第一中学 · 通知公告",
    "临江市第一中学 · 校园影像",
    "临江市第一中学 · 学校概况",
    "临江市第一中学"
  ];

  function propagateOnline(n) {
    [el.onlineCount, el.footerOnline, el.noticeOnline].forEach((node) => {
      if (node) node.textContent = n;
    });
  }

  function applyStage(stage, isInitial = false) {
    const s = clamp(stage, 0, 5);
    body.dataset.stage = String(s);

    // Keep the public face of the site calm. The wrongness is in the copy,
    // the records and the images, not in a noisy navigation bar.
    if (s === 0) {
      propagateOnline(0);
      setText(el.unknownVisitors, "0");
      setText(el.newsGaze, "0");
      setText(el.newsAttendance, "41 / 41");
    } else if (s >= 1) {
      propagateOnline(1);
      document.title = stageTitles[Math.min(4, s)];
    }

    if (s >= 3) {
      if (el.ghostBar) el.ghostBar.classList.add("is-corrupt");
      setText(el.newsAttendance, "41 / 40");
      setText(el.newsGaze, "1");
      setText(el.gazeCount, "1");
      setText(el.unknownVisitors, "1");
      setText(el.systemStatus, "异常");
    }
    if (s >= 4) {
      if (el.searchInput) el.searchInput.placeholder = "搜索已归档页面…";
      if (el.campusPageTitle && flags.campusWatch) setText(el.campusPageTitle, "校园监控");
    }

    if (!isInitial) {
      audio.setStage(s);
      if (s >= 1) audio.stageCue(s);
    }

    const decay = [0.015, 0.045, 0.09, 0.16, 0.25, 0.36][s];
    const scan = [0, 0, 0.018, 0.05, 0.1, 0.16][s];
    const grain = [0.028, 0.034, 0.042, 0.052, 0.062, 0.072][s];
    root.style.setProperty("--decay", String(decay));
    root.style.setProperty("--scan", String(scan));
    root.style.setProperty("--grain-opacity", String(grain));

    if (!isInitial && s > 0) {
      if (s === 2) flashScreen(false, 420);
      else if (s >= 3) flashScreen(false, 330);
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
    if (el.articleTail) {
      el.articleTail.textContent = "【后续】经核实，当晚高三（2）班共40名学生安全离校。";
    }
    if (el.sidePhotoCaption) {
      el.sidePhotoCaption.textContent = "拍摄于 2019-09-17 17:41　画面中可见 40 人";
    }
    if (el.articlePhotoCaption) {
      el.articlePhotoCaption.textContent = "高三（2）班晚自习现场 / 拍摄于 17:41，画面中可见 40 人";
    }
    setText(el.newsGaze, "1");
    setText(el.newsAttendance, "41 / 40");
    const articleState = $(".article-state");
    if (articleState) {
      articleState.textContent = "观摩活动结束后，各班有序返回自习状态。高三（2）班的灯一直亮到很晚。";
    }
    advanceStage(2);
    flashScreen(false, 240);
    queueToast("原始考勤记录已补入：应到41人，实到40人。", 4200);
  }

  function setNoticeRowTitle(key, text) {
    const row = $$(".notice-row").find((item) => item.dataset.notice === key);
    if (!row) return;
    const title = row.querySelector(".col-title");
    if (!title) return;
    const pin = title.querySelector(".notice-pin");
    title.textContent = text;
    if (pin) title.prepend(pin);
  }

  function triggerNoticeLate() {
    if (flags.noticeLate) return;
    flags.noticeLate = true;

    setNoticeRowTitle("inspection", "关于9月17日晚自习纪律检查结果的通报（修订）");
    setNoticeRowTitle("statement", "关于网传我校学生意外情况的说明（第二次）");

    const letter = el.parentLetter;
    if (letter) {
      const replyP = letter.querySelector(".letter-reply");
      if (replyP) {
        replyP.textContent = "校方回复：经核实，陆陈浩同学已于17时41分被带离教室，目前由家长陪同。学校正积极配合家长处理后续事宜，请家长不要传播未经核实的信息。";
      }
    }
    setText(el.noticeTip, "校园网提醒：本页通知存在 2 条修订记录，原始版本已被替换。");
    setText(el.systemStatus, "异常");
    setText(el.gazeCount, "1");
    const systemDetail = $("#systemDetail");
    if (systemDetail) {
      systemDetail.innerHTML = '课堂抬头率监测已接入 · 当前检测到 <b id="gazeCount">1</b> 次抬头';
      el.gazeCount = $("#gazeCount");
    }
    setText(el.unknownVisitors, "1");
    setText(el.noticeOnline, "1");

    if (typeof noticeContent !== "undefined") {
      noticeContent.inspection.title = "关于9月17日晚自习纪律检查结果的通报（修订）";
      noticeContent.inspection.body = `
        <p>9月17日晚自习期间，教务处对各班课堂抬头情况进行了检查。现将结果通报如下：</p>
        <p>一、高三（2）班应到41人，实到41人，课堂抬头率0.00%，提出表扬，并授予本月“零抬头示范班”称号。</p>
        <p>二、检查期间，高三（2）班陆陈浩同学累计抬头3次，经值周教师提醒仍未改正，影响课堂秩序。现取消其本月评优资格，并安排至教室后排反省。</p>
        <p>三、请其他同学引以为戒，继续保持低头专注。</p>
        <p class="notice-revision">修订记录：陆陈浩同学于17时41分离开教室后，未再返回。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`;
      noticeContent.statement.title = "关于网传我校学生意外情况的说明（第二次）";
      noticeContent.statement.body = `
        <p>9月17日晚，有网民在社交平台发布“临江一中一名学生因被老师批评后坠楼”等信息。经核实，上述消息不实。</p>
        <p>一、我校高三年级当天晚自习秩序正常，全体学生均已安全离校，无人员伤亡，无人员失踪。</p>
        <p>二、学校高度重视学生心理健康，已安排心理教师对相关班级开展疏导。</p>
        <p>三、请广大师生和家长不信谣、不传谣，共同维护校园稳定。对恶意传播不实信息者，学校保留追究法律责任的权利。</p>
        <p class="notice-revision">修订记录：对外说明中“全体学生均已安全离校”一句为统一口径。内部情况另行归档。</p>
        <p class="notice-sign">临江市第一中学<br>2019年9月17日</p>`;
      if (currentNoticeKey && ["inspection", "statement"].includes(currentNoticeKey)) {
        selectNotice(currentNoticeKey);
      }
    }

    advanceStage(3);
    const firstGazeAlert = $("#gazeAlertFirst");
    if (firstGazeAlert) firstGazeAlert.hidden = false;
    queueToast("系统记录：检测到第 1 次抬头。", 5200);
  }

  function triggerCampusWatch() {
    if (flags.campusWatch) return;
    flags.campusWatch = true;
    el.campusPage?.classList.add("is-watch");
    setText(el.campusPageTitle, "校园监控");
    setText($("#campusBannerKicker"), "SECURITY FOOTAGE / 2019-09-17");
    setText($("#campusBannerNote"), "内部监控 · 未经许可禁止访问");
    setText($("#campusCrumb"), "校园监控");
    setText(el.galleryKicker, "SECURITY FOOTAGE / CLASS 2");
    setText(el.galleryTitle, "监控回放");
    setText(el.galleryDesc, "高三（2）班晚自习监控。原始录像已损坏，系统仅保留 2019-09-17 17:41:09 的一帧静帧。");
    if (el.galleryStatus) el.galleryStatus.innerHTML = "<i></i> 信号已接入";
    setText(el.navCampus, "校园监控");
    advanceStage(4);
    campusSwitchFlash();
    queueToast("监控服务已连接。正在读取 2019-09-17 的备份影像。", 4400);
    audio.whisper();
  }

  function triggerSecondGaze() {
    if (flags.secondGaze) return;
    flags.secondGaze = true;
    const alert = $("#gazeAlert");
    if (alert) alert.hidden = false;
    queueToast("系统记录：检测到第 2 次抬头。", 4600);
    audio.whisper();
  }

  function triggerHistoryDeep() {
    if (flags.historyDeep) return;
    flags.historyDeep = true;
    el.historyPage?.classList.add("is-deep");
    setText(el.navContact, "联系我们");
    advanceStage(4);
    if (!flags.secondGaze) triggerSecondGaze();
    queueToast("档案室：检索到一份未公开的内部说明。", 4400);
    audio.whisper();
  }

  /* -------------------------------------------------------
     7. Finale
     ------------------------------------------------------- */
  let faceHoldTimer = 0;
  function updateFinale() {
    if (!finale || state.endingTriggered) return;
    const p = stickyProgress(finale);
    const playback = clamp(p, 0, 1);
    const guideFill = $("#finaleGuideFill");
    const guideTime = $("#finaleGuideTime");
    if (guideFill) guideFill.style.width = `${playback * 100}%`;
    if (guideTime) {
      const elapsed = Math.min(41, Math.floor(playback * 41));
      setText(guideTime, `00:${String(elapsed).padStart(2, "0")}`);
    }
    const camera = $("#finaleCamera");
    if (camera && !prefersReducedMotion) {
      camera.style.setProperty("--cam-scale", (1 + playback * 0.06).toFixed(4));
      camera.style.setProperty("--cam-x", `${((playback - 0.5) * 1.2).toFixed(3)}%`);
      camera.style.setProperty("--cam-y", `${(playback * 0.8).toFixed(3)}%`);
    }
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
    if (section === "news") return "校园新闻";
    if (section === "notices") return "通知公告";
    if (section === "campus") return flags.campusWatch ? "校园监控" : "校园影像";
    if (section === "history") return flags.historyDeep ? "专注教育档案" : "学校概况";
    if (section === "finale") return "高三（2）班";
    return "首页";
  }

  function updateChrome() {
    const y = window.scrollY;
    const active = state.activeSection;

    if (el.ghostBar) {
      const visible = state.started && !state.endingTriggered && y > 380 &&
        active !== "finale" && !document.body.classList.contains("finished");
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
    if (active === "finale") advanceStage(5);

    const news = $("#news");
    const notices = $("#notices");

    if (news && !flags.newsLate && sectionProgress(news) > 0.48) {
      triggerNewsLate();
    }
    if (notices && !flags.noticeLate && sectionProgress(notices) > 0.5) {
      triggerNoticeLate();
    }
    if (el.campusPage && !flags.campusWatch && sectionProgress(el.campusPage) > 0.48) {
      triggerCampusWatch();
    }
    if (el.campusPage && flags.campusWatch && !flags.secondGaze && sectionProgress(el.campusPage) > 0.55) {
      triggerSecondGaze();
    }
    if (el.historyPage && !flags.historyDeep && sectionProgress(el.historyPage) > 0.4) {
      triggerHistoryDeep();
    }

    if (el.historyPage && flags.historyDeep) {
      const hp = sectionProgress(el.historyPage);
      if (hp > 0.74) el.historyPage.classList.add("is-ending");
    }

    if (active === "finale" && !flags.enteredDeep) {
      flags.enteredDeep = true;
      clearToasts();
    }

    updateFinale();
    updateChrome();

    const progress = window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const readBar = $("#readProgress span");
    if (readBar) readBar.style.width = `${clamp(progress, 0, 1) * 100}%`;

    // Ambient grain / late-stage atmosphere.
    if (state.stage >= 3) {
      const extraScan = active === "finale" ? 0.07 : 0;
      const p = active === "finale" ? stickyProgress(finale) : 0;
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
    window.scrollTo({ top: 0, behavior: state.stage >= 3 ? "auto" : "smooth" });
    queueToast("正在返回首页。", 2600);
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

  /* This is a linear archive. Do not let the facade's navigation jump the
     reader past the story; allow them to move back to pages they have read. */
  const storyOrder = ["home", "news", "notices", "campus", "history", "finale"];
  document.addEventListener("click", (e) => {
    const anchor = e.target.closest("a[href^='#']");
    if (!anchor) return;
    if (anchor.id === "backTop" || anchor.hasAttribute("data-dead") || anchor.hasAttribute("data-evidence")) return;
    const hash = anchor.getAttribute("href");
    if (!hash || hash.length < 2) return;
    const target = document.getElementById(hash.slice(1));
    if (!target) return;
    const targetSectionEl = target.closest("[data-section]");
    const targetSection = targetSectionEl?.dataset.section || (target.id === "homeFooter" ? "home" : null);
    if (!targetSection) return;
    const targetIndex = storyOrder.indexOf(targetSection);
    const currentIndex = storyOrder.indexOf(state.activeSection);
    if (targetIndex > currentIndex) {
      e.preventDefault();
      queueToast("该页面正在从历史存档中读取。请按时间顺序向下浏览。", 4000);
    }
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
    if (/抬头|陆陈浩|高三.?2班|17.?41|41/i.test(q)) {
      queueToast(`正在搜索“${q}”…`, 1700);
      window.setTimeout(() => {
        queueToast("搜索结果：1 条。记录状态：已归档，未公开。", 6200);
        flashScreen(false, 260);
        audio.whisper();
      }, 1800);
    } else {
      queueToast(`未找到与“${q}”相关的结果。本站搜索索引建立于 2019-09-17 17:41:09 之前。`, 5600);
    }
  });

  /* -------------------------------------------------------
     11. Evidence modal
     ------------------------------------------------------- */
  const evidenceData = {
    classroom: {
      image: "assets/photos/hero-classroom.webp",
      title: "高三（2）班 · 晚自习",
      kicker: "档案照片 / 校园电视台",
      caption: "拍摄于 2019-09-17 17:41。系统记录应到41人，画面中可见40人。",
      meta: "档案编号：LJYZ-PH-20190917-41"
    },
    corridor: {
      image: "assets/photos/corridor.webp",
      title: "教学楼走廊 · 放学后",
      kicker: "校园影像 / 2019-09-17",
      caption: "拍摄于 2019 年 9 月 17 日 17:32。走廊内没有学生。",
      meta: "档案编号：LJYZ-PH-20190917-32"
    },
    desks: {
      image: "assets/photos/desk-detail.webp",
      title: "高三（2）班 · 最后一排",
      kicker: "档案照片 / 校园电视台",
      caption: "座位表：最后一排靠窗为陆陈浩。拍摄时桌面为空。",
      meta: "档案编号：LJYZ-PH-20190917-41B"
    },
    chairs: {
      image: "assets/photos/chairs-stacked.webp",
      title: "高三（2）班 · 晚自习前",
      kicker: "档案照片 / 校园电视台",
      caption: "拍摄于 2019-09-17 17:41。椅子倒扣在桌面上，教室里没有人。",
      meta: "档案编号：LJYZ-PH-20190917-40"
    },
    emptyRoom: {
      image: "assets/photos/empty-classroom-b.webp",
      title: "教室 · 午后",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 16 日。午休结束后，教室里还没有人回来。",
      meta: "档案编号：LJYZ-PH-20190916-27"
    },
    reading: {
      image: "assets/photos/morning-reading.webp",
      title: "高三（2）班 · 早读",
      kicker: "档案照片 / 校园电视台",
      caption: "拍摄于 2019-09-17 07:40。全校统一站立早读，声音要盖过隔壁班。",
      meta: "档案编号：LJYZ-PH-20190917-0740"
    },
    library: {
      image: "assets/photos/library.webp",
      title: "图书馆 · 午后",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 16 日。九月新书上架，靠窗的位置已经坐满。",
      meta: "档案编号：LJYZ-PH-20190916-12"
    },
    sports: {
      image: "assets/photos/sports.webp",
      title: "操场 · 放学后",
      kicker: "校园影像 / 校园电视台",
      caption: "拍摄于 2019 年 9 月 17 日。第41届秋季运动会的报名表贴在体育组门口。",
      meta: "档案编号：LJYZ-PH-20190917-08"
    },
    cctv: {
      image: "assets/photos/hero-classroom.webp",
      title: "CAM 02 / 高三（2）班",
      kicker: "监控回放 / 校园网内部存档",
      caption: "2019-09-17 17:41:09。原始录像已损坏，仅保留一帧静帧。系统记录与画面不一致。",
      meta: "录像编号：CAM02-20190917-1741 / 可用帧数 1",
      dark: true,
      cctv: true
    }
  };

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
      modalImage.src = image || "assets/photos/hero-classroom.webp";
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
    if (!trigger) return;
    const key = trigger.getAttribute("data-evidence");
    const data = evidenceData[key];
    if (data) {
      e.preventDefault();
      openModal(data);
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
    reading: {
      dept: "教务处",
      title: "关于高三年级“激情早读”量化评比结果的通报",
      date: "2019-09-17",
      reads: "1,508",
      body: `
        <p>高三年级各班：</p>
        <p>本周“激情早读”评比活动圆满结束。各班同学精神饱满、站姿端正、声音洪亮，充分展现了一中学子昂扬向上的精神风貌。现将评比结果通报如下：</p>
        <p>一、高三（2）班以97.6分获本周第一名，特提出表扬。</p>
        <p>二、高三（7）班、高三（9）班声音整齐度不足，分别扣除量化分2分，并于明早提前10分钟到班加练。</p>
        <p>三、个别同学在早读期间打哈欠、低头、翻看课外书，已由班主任谈话提醒。希望同学们珍惜每一分钟，把声音放出来，把精神提起来。</p>
        <p>早读不是走过场，而是唤醒一天的第一声号角。请各班继续保持“站直、抬头、大声”的良好状态。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`
    },
    running: {
      dept: "体育组",
      title: "关于高三年级“激情跑操”评比细则的通知",
      date: "2019-09-17",
      reads: "1,244",
      body: `
        <p>高三年级各班：</p>
        <p>为进一步增强班级凝聚力，展现高三学子昂扬斗志，学校决定开展“激情跑操”评比。现将细则通知如下：</p>
        <p>一、集合快速安静，30秒内到位，迟到一人扣1分。</p>
        <p>二、步伐整齐，口号响亮。口号不响亮扣2分；步伐不齐的班级，当日加跑一圈。</p>
        <p>三、班主任须跟跑，不得骑车、撑伞或站在阴凉处。</p>
        <p>四、因身体原因不能参加者，须持校医证明并由家长签字；无故掉队者，课后加练两圈。</p>
        <p>五、评比结果每日公示。连续三日末位的班级，全班利用午休时间加练。</p>
        <p>让每一步都踏出青春的节拍，让每一声口号都喊出一中的气势。</p>
        <p class="notice-sign">临江市第一中学 体育组<br>2019年9月17日</p>`
    },
    silent: {
      dept: "德育处",
      title: "关于开展“无声课间”专项治理的通知",
      date: "2019-09-17",
      reads: "1,396",
      body: `
        <p>各年级、各班：</p>
        <p>为营造安静有序的校园环境，经研究，决定开展“无声课间”专项治理。现将有关事项通知如下：</p>
        <p>一、课间不得在走廊追逐、喧哗、聚集；提倡用眼神、手势交流。</p>
        <p>二、每层楼设文明监督员，记录课间音量；班级周排名末位，取消本周流动红旗。</p>
        <p>三、课间不得在教室外吃东西、看手机、大声说笑。需要交流的，请到指定谈话区，控制音量。</p>
        <p>四、预备铃响后，必须立即回班，保持坐姿，静候老师。</p>
        <p>安静是一种修养，也是一种力量。请同学们从每一个课间做起，让安静成为一中的习惯。</p>
        <p class="notice-sign">临江市第一中学 德育处<br>2019年9月17日</p>`
    },
    appearance: {
      dept: "德育处",
      title: "关于学生仪容仪表检查的通知",
      date: "2019-09-16",
      reads: "973",
      body: `
        <p>各年级、各班：</p>
        <p>为进一步规范学生仪容仪表，展现青少年健康向上的精神面貌，学校将开展仪容仪表专项检查。具体要求如下：</p>
        <p>一、统一穿校服，不得改裤脚、涂鸦或佩戴饰品。</p>
        <p>二、男生留寸头，女生短发或马尾，刘海不过眉；不染发、不美甲、不化妆。</p>
        <p>三、检查不合格者，由学校统一安排理发，费用自理；情节严重者全校通报。</p>
        <p>四、请家长配合学校管理，不要以“个性”“审美”为由干涉。</p>
        <p>清爽的形象，是青春最好的名片。请各班于本周五前完成自查。</p>
        <p class="notice-sign">临江市第一中学 德育处<br>2019年9月16日</p>`
    },
    dining: {
      dept: "总务处",
      title: "关于“文明就餐”专项检查的通报",
      date: "2019-09-16",
      reads: "1,102",
      body: `
        <p>各年级、各班：</p>
        <p>本周“文明就餐”专项检查结果通报如下：</p>
        <p>一、就餐时间统一为15分钟。排队时提倡背诵英语单词，做到“手中有书、口中有词”。</p>
        <p>二、剩余饭菜称重。班级人均浪费超过50克，通报批评并扣除量化分2分。</p>
        <p>三、就餐期间不得交谈、不得使用手机、不得离开指定区域。</p>
        <p>四、请各班生活委员站在餐盘回收处，记录本班就餐情况。</p>
        <p>让每一粒粮食都体现一中学子的修养，让每一分钟都发挥它的价值。</p>
        <p class="notice-sign">临江市第一中学 总务处<br>2019年9月16日</p>`
    },
    parents: {
      dept: "高三年级组",
      title: "关于高三年级家长开放日的通知",
      date: "2019-09-15",
      reads: "687",
      body: `
        <p>高三年级各位家长：</p>
        <p>为增进家校沟通，学校定于9月20日举行高三年级家长开放日。现将有关事项通知如下：</p>
        <p>一、家长可进班听课，但请勿与孩子对视、招手或传递物品，以免影响课堂秩序。</p>
        <p>二、请将手机调至静音并统一存放，配合学校拍摄宣传素材。</p>
        <p>三、开放日期间，家长不得进入教师办公室、食堂后厨或学生宿舍。</p>
        <p>四、请家长在离校前填写《开放日反馈表》，对学校管理提出宝贵意见。</p>
        <p>家校携手，共同守护孩子们的专注时光。</p>
        <p class="notice-sign">临江市第一中学 高三年级组<br>2019年9月15日</p>`
    },
    relief: {
      dept: "高三年级组",
      title: "关于高三年级“减压”活动的通知",
      date: "2019-09-17",
      reads: "1,012",
      body: `
        <p>高三年级各班：</p>
        <p>为帮助同学们缓解备考压力，学校决定开展“轻松备考”主题活动。现将安排通知如下：</p>
        <p>一、本周三下午的社团活动暂停，统一在教室观看励志影片。</p>
        <p>二、观影后撰写800字观后感，于次日早读前交班主任。</p>
        <p>三、晚自习延长至22:30，增加一节限时训练。</p>
        <p>四、请各班以“我减压，我快乐”为主题制作黑板报，周五进行检查评比。</p>
        <p>轻装上阵，才能跑得更远。请同学们调整心态，全力以赴。</p>
        <p class="notice-sign">临江市第一中学 高三年级组<br>2019年9月17日</p>`
    },
    sports: {
      dept: "体育组",
      title: "关于举办第41届秋季田径运动会的通知",
      date: "2019-09-17",
      reads: "1,326",
      body: `
        <p>各年级、各班：</p>
        <p>为全面展示我校学生精神风貌，学校定于2019年10月12日至13日举行第41届秋季田径运动会。现将有关事项通知如下：</p>
        <p>一、比赛地点：学校田径场。</p>
        <p>二、报名时间：9月18日至9月24日，以班级为单位报体育组。</p>
        <p>三、开幕式于10月12日上午8:00举行，请各班提前20分钟到场。</p>
        <p>四、请各班做好安全教育和后勤保障工作，合理安排训练时间。</p>
        <p class="notice-sign">临江市第一中学 体育组<br>2019年9月17日</p>`
    },
    cafeteria: {
      dept: "总务处",
      title: "关于校园食堂二楼新窗口试营业的通知",
      date: "2019-09-16",
      reads: "1,108",
      body: `
        <p>各位师生：</p>
        <p>为丰富校园餐饮，食堂二楼“面食窗口”将于9月18日试营业，供应牛肉面、番茄鸡蛋面、馄饨等。</p>
        <p>试营业时间：每日11:30—13:00，17:00—18:30。</p>
        <p>请师生有序排队，按需取餐，杜绝浪费。试营业期间欢迎提出意见。</p>
        <p class="notice-sign">临江市第一中学 总务处<br>2019年9月16日</p>`
    },
    library: {
      dept: "图书馆",
      title: "关于图书馆九月新书上架的通知",
      date: "2019-09-15",
      reads: "864",
      body: `
        <p>各位读者：</p>
        <p>九月新书已上架，包括《乡土中国》《平凡的世界》《时间简史》《人类简史》等，共计126册，欢迎师生借阅。</p>
        <p>开放时间：周一至周五 8:00—21:00；周六 9:00—17:00。</p>
        <p>请爱护图书，按时归还。需要续借的同学可在借阅台办理。</p>
        <p class="notice-sign">临江市第一中学 图书馆<br>2019年9月15日</p>`
    },
    policy: {
      dept: "教务处",
      title: "关于开展“课堂抬头率”专项治理的通知",
      date: "2019-09-17",
      reads: "2,037",
      body: `
        <p>高三年级各班、各班主任：</p>
        <p>为进一步提升晚自习专注度，减少无关动作对学习效率的影响，经学校研究，决定在全校开展“课堂抬头率”专项治理。现将有关事项通知如下：</p>
        <p>一、晚自习期间，学生除翻书、书写外，不得抬头、转头、看钟表或与他人对视。</p>
        <p>二、课堂抬头率纳入班级量化考核。抬头一次扣班级量化分1分；同一晚自习抬头3次及以上者，全校通报，并安排至教室后排反省。</p>
        <p>三、各班设“低头监督员”一名，负责记录异常抬头情况，每日放学前报教务处。</p>
        <p>四、本通知自2019年9月17日起执行。</p>
        <p>请各班认真组织学习，确保人人知晓、人人遵守。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`
    },
    inspection: {
      dept: "教务处",
      title: "关于9月17日晚自习纪律检查结果的通报",
      date: "2019-09-17",
      reads: "41",
      body: `
        <p>9月17日晚自习期间，教务处对各班课堂抬头情况进行了检查。现将结果通报如下：</p>
        <p>一、高三（2）班应到41人，实到41人，课堂抬头率0.00%，提出表扬，并授予本月“零抬头示范班”称号。</p>
        <p>二、检查期间，高三（2）班陆陈浩同学累计抬头3次，经值周教师提醒仍未改正，影响课堂秩序。现取消其本月评优资格，并安排至教室后排反省。</p>
        <p>三、请其他同学引以为戒，继续保持低头专注。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`
    },
    statement: {
      dept: "办公室",
      title: "关于网传我校学生意外情况的说明",
      date: "2019-09-17",
      reads: "2,037",
      body: `
        <p>9月17日晚，有网民在社交平台发布“临江一中一名学生因被老师批评后坠楼”等信息。经核实，上述消息不实。</p>
        <p>一、我校高三年级当天晚自习秩序正常，全体学生均已安全离校，无人员伤亡，无人员失踪。</p>
        <p>二、学校高度重视学生心理健康，已安排心理教师对相关班级开展疏导。</p>
        <p>三、请广大师生和家长不信谣、不传谣，共同维护校园稳定。对恶意传播不实信息者，学校保留追究法律责任的权利。</p>
        <p class="notice-sign">临江市第一中学<br>2019年9月17日</p>`
    },
    schedule: {
      dept: "教务处",
      title: "关于调整高三年级晚自习时间的通知",
      date: "2019-09-17",
      reads: "1,806",
      body: `
        <p>高三年级各班：</p>
        <p>经学校研究决定，自9月17日起，高三年级晚自习结束时间调整为21:30。请各班班主任提醒学生按时离校，注意交通安全。</p>
        <p>晚自习结束后，请关闭教室门窗及照明设备。离开教室时，请保持低头，不要在走廊内停留。</p>
        <p>特此通知。</p>
        <p class="notice-sign">临江市第一中学 教务处<br>2019年9月17日</p>`
    },
    maintenance: {
      dept: "信息中心",
      title: "关于国庆假期校园网维护的通知",
      date: "2019-09-30",
      reads: "0",
      body: `
        <p>为保障校园网稳定运行，信息中心计划于国庆假期进行服务器维护。维护期间，校园网站及监控系统将暂停访问。</p>
        <p>本页面的存档快照生成于2019年9月17日17:41:09。如您在快照生成之后仍能打开本页面，请勿刷新，也不要关闭窗口。</p>
        <p>请保持当前页面开启，等待维护完成。</p>
        <p class="notice-sign">临江市第一中学 信息中心<br>2019年9月30日</p>`
    }
  };

  const modalNoticeBody = $("#noticeDetailBody");
  const modalNoticeTitle = $("#noticeDetailTitle");
  const modalNoticeDept = $("#noticeDetailDept");
  const modalNoticeDate = $("#noticeDetailDate");
  const modalNoticeReads = $("#noticeDetailReads");
  const modalNoticeTrack = $("#noticeTrack");
  let currentNoticeKey = "reading";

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
  selectNotice("reading");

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
  function initDeferredImages() {
    const deferred = $$("img[data-src]");
    if (!deferred.length) return;
    const reveal = (image) => {
      const src = image.getAttribute("data-src");
      if (!src) return;
      image.removeAttribute("data-src");
      image.loading = "eager";
      image.src = src;
    };
    if (!("IntersectionObserver" in window)) {
      deferred.forEach(reveal);
      return;
    }
    const observer = new IntersectionObserver((entries, instance) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        reveal(entry.target);
        instance.unobserve(entry.target);
      });
    }, { root: null, rootMargin: "80px 0px", threshold: 0.01 });
    deferred.forEach((image) => observer.observe(image));
  }

  function boot() {
    initDeferredImages();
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
