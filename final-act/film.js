/* ============================================================
   OUR FINAL ACT — playback engine, procedural score & effects
   ============================================================ */

'use strict';

(() => {
  const film = document.getElementById('film');
  const stage = document.getElementById('stage');
  const startScreen = document.getElementById('startScreen');
  const startBtn = document.getElementById('startBtn');
  const endScreen = document.getElementById('endScreen');
  const replayBtn = document.getElementById('replayBtn');

  const playBtn = document.getElementById('playBtn');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const muteBtn = document.getElementById('muteBtn');
  const fsBtn = document.getElementById('fsBtn');
  const menuBtn = document.getElementById('menuBtn');
  const closeMenu = document.getElementById('closeMenu');
  const chapterDrawer = document.getElementById('chapterDrawer');
  const drawerScrim = document.getElementById('drawerScrim');
  const chapterList = document.getElementById('chapterList');

  const timeline = document.getElementById('timeline');
  const timelineFill = document.getElementById('timelineFill');
  const timelineKnob = document.getElementById('timelineKnob');
  const timeNow = document.getElementById('timeNow');
  const timeTotal = document.getElementById('timeTotal');
  const sceneLabel = document.getElementById('sceneLabel');
  const actLabel = document.getElementById('actLabel');
  const toast = document.getElementById('toast');

  const sceneEls = Array.from(document.querySelectorAll('.scene'));

  /* ---------- helpers ---------- */

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const rand = (min, max) => min + Math.random() * (max - min);
  const pad = (n) => String(n).padStart(2, '0');

  const formatTime = (ms) => {
    const total = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(total / 60)}:${pad(total % 60)}`;
  };

  const formatShort = (ms) => {
    const total = Math.max(1, Math.round(ms / 1000));
    return `${Math.floor(total / 60)}:${pad(total % 60)}`;
  };

  const parseCue = (value) => {
    const seconds = parseFloat(value);
    return Number.isFinite(seconds) ? seconds * 1000 : 0;
  };

  /* ---------- scene data ---------- */

  const scenes = sceneEls.map((el, index) => ({
    el,
    index,
    title: el.dataset.title || `Scene ${index + 1}`,
    act: el.dataset.act || '',
    cue: el.dataset.cue || '',
    duration: Math.max(1000, Number(el.dataset.duration) || 8000),
    start: 0,
    world: null,
    subs: Array.from(el.querySelectorAll('.subs p')).map((p) => ({
      el: p,
      at: parseCue(p.style.getPropertyValue('--at')),
      len: parseCue(p.style.getPropertyValue('--len')),
      on: false,
    })),
  }));

  let total = 0;
  scenes.forEach((scene) => {
    scene.start = total;
    total += scene.duration;
  });

  const lastIndex = scenes.length - 1;
  const indexAt = (ms) => {
    if (ms >= total) return lastIndex;
    for (let i = lastIndex; i >= 0; i -= 1) {
      if (ms >= scenes[i].start) return i;
    }
    return 0;
  };

  /* ---------- state ---------- */

  let currentTime = 0;
  let activeIndex = -1;
  let playing = false;
  let started = false;
  let ended = false;
  let scrubbing = false;
  let wasPlaying = false;
  let lastFrame = 0;
  let idleTimer = 0;
  let toastTimer = 0;
  let lastAudioIndex = -1;
  let lastAudioLocal = -1;

  timeTotal.textContent = formatTime(total);
  timeline.setAttribute('aria-valuemax', String(Math.round(total / 1000)));

  /* ---------- 3D scene rigs ---------- */

  // Move every scene layer (except subtitles) into a 3D camera world.
  const wrapSceneWorlds = () => {
    scenes.forEach((scene) => {
      const world = document.createElement('div');
      world.className = 'scene-world';
      const subs = [];
      Array.from(scene.el.children).forEach((child) => {
        if (child.classList.contains('subs') || child.classList.contains('caption')) subs.push(child);
        else world.appendChild(child);
      });
      scene.el.insertBefore(world, subs[0] || null);
      subs.forEach((sub) => scene.el.appendChild(sub));
      scene.world = world;
    });
  };

  const reduceQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reduceMotion = Boolean(reduceQuery && reduceQuery.matches);
  if (reduceQuery && reduceQuery.addEventListener) {
    reduceQuery.addEventListener('change', (event) => {
      reduceMotion = event.matches;
    });
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  film.addEventListener('pointermove', (event) => {
    if (reduceMotion) return;
    const rect = film.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.tx = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    pointer.ty = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
  }, { passive: true });

  film.addEventListener('pointerleave', () => {
    pointer.tx = 0;
    pointer.ty = 0;
  });

  const updateCamera = (scene, local) => {
    if (!scene || !scene.world) return;
    pointer.x += (pointer.tx - pointer.x) * 0.075;
    pointer.y += (pointer.ty - pointer.y) * 0.075;

    if (reduceMotion) {
      scene.world.style.transform = 'translate3d(0, 0, -20px) scale(1.05)';
      return;
    }

    const p = clamp(local / scene.duration, 0, 1);
    const orbit = Math.sin(p * Math.PI * 1.2);
    const dolly = -18 + p * 22;
    const tx = pointer.x * -18;
    const ty = pointer.y * -10;
    const ry = orbit * 1.6 + pointer.x * 2.2;
    const rx = Math.cos(p * Math.PI * 0.9) * 0.8 - pointer.y * 1.6;

    scene.world.style.transform =
      `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, ${dolly.toFixed(2)}px) ` +
      `rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg) scale(1.055)`;
  };

  /* ---------- particles & stars ---------- */

  const buildParticles = () => {
    document.querySelectorAll('.particles').forEach((host) => {
      const count = clamp(Number(host.dataset.count) || 20, 0, 90);
      const kind = host.dataset.kind || 'ember';
      for (let i = 0; i < count; i += 1) {
        const span = document.createElement('span');
        const size = rand(0.1, kind === 'ash' ? 0.38 : 0.44);
        span.style.setProperty('--x', `${rand(0, 100).toFixed(2)}%`);
        span.style.setProperty(
          '--y',
          kind === 'ember' || kind === 'spark'
            ? `${rand(58, 102).toFixed(2)}%`
            : `${rand(-14, 34).toFixed(2)}%`
        );
        span.style.setProperty('--s', `${size.toFixed(2)}em`);
        span.style.setProperty('--d', `${rand(7, 17).toFixed(1)}s`);
        span.style.setProperty('--dl', `${rand(0, 9).toFixed(1)}s`);
        span.style.setProperty('--dx', `${rand(-9, 9).toFixed(1)}em`);
        span.style.setProperty('--rise', `${rand(16, 46).toFixed(1)}em`);
        span.style.setProperty('--rot', `${rand(-420, 420).toFixed(0)}deg`);
        host.appendChild(span);
      }
    });

    document.querySelectorAll('.title-stars').forEach((host) => {
      for (let i = 0; i < 90; i += 1) {
        const star = document.createElement('span');
        star.style.setProperty('--x', `${rand(0, 100).toFixed(2)}%`);
        star.style.setProperty('--y', `${rand(0, 100).toFixed(2)}%`);
        star.style.setProperty('--s', `${rand(0.05, 0.18).toFixed(2)}em`);
        star.style.setProperty('--d', `${rand(1.8, 5).toFixed(1)}s`);
        star.style.setProperty('--dl', `${rand(-5, 4).toFixed(1)}s`);
        host.appendChild(star);
      }
    });
  };

  /* ---------- chapter list ---------- */

  const chapterButtons = [];

  const buildChapters = () => {
    scenes.forEach((scene) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chapter-item';
      button.dataset.index = String(scene.index);
      button.setAttribute('aria-label', `Play chapter: ${scene.title}`);

      const num = document.createElement('span');
      num.className = 'ch-num';
      num.textContent = pad(scene.index + 1);

      const mid = document.createElement('span');
      const title = document.createElement('span');
      title.className = 'ch-title';
      title.textContent = scene.title;
      const act = document.createElement('span');
      act.className = 'ch-act';
      act.textContent = scene.act;
      mid.append(title, act);

      const dur = document.createElement('span');
      dur.className = 'ch-dur';
      dur.textContent = formatShort(scene.duration);

      button.append(num, mid, dur);
      chapterList.appendChild(button);
      chapterButtons.push(button);
    });
  };

  /* ---------- toast ---------- */

  const showToast = (message) => {
    toast.textContent = message;
    toast.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1700);
  };

  /* ---------- scene switching ---------- */

  const syncSceneAnimations = (localMs) => {
    const scene = scenes[activeIndex];
    if (!scene) return;
    let animations = [];
    try {
      animations = scene.el.getAnimations({ subtree: true });
    } catch (error) {
      return;
    }
    animations.forEach((animation) => {
      try {
        animation.currentTime = localMs;
      } catch (error) {
        /* animation may not be ready yet */
      }
    });
  };

  const setScene = (index) => {
    if (index === activeIndex) return;
    if (activeIndex >= 0) {
      scenes[activeIndex].el.classList.remove('active');
      scenes[activeIndex].subs.forEach((sub) => {
        sub.el.classList.remove('on');
        sub.on = false;
      });
    }

    activeIndex = index;
    const scene = scenes[index];
    scene.el.classList.add('active');

    actLabel.textContent = (scene.act || 'Our Final Act').toUpperCase();
    sceneLabel.textContent = scene.title;

    chapterButtons.forEach((button, i) => {
      button.classList.toggle('current', i === index);
    });

    if (started && playing) audio.setScene(index);
  };

  /* ---------- rendering ---------- */

  const updateC4 = (scene, local) => {
    const timer = scene.el.querySelector('#c4Timer');
    if (!timer) return;
    const countdown = Number(timer.dataset.countdown) || 10;
    const remaining = Math.max(0, Math.ceil(countdown - local / 1000));
    const text = `00:${pad(remaining)}`;
    if (timer.textContent !== text) timer.textContent = text;
    timer.classList.toggle('danger', remaining <= 3);
  };

  const update = () => {
    const index = indexAt(currentTime);
    if (index !== activeIndex) setScene(index);

    const scene = scenes[index];
    const local = clamp(currentTime - scene.start, 0, scene.duration);

    scene.subs.forEach((sub) => {
      const on = local >= sub.at && local < sub.at + sub.len;
      if (on !== sub.on) {
        sub.on = on;
        sub.el.classList.toggle('on', on);
      }
    });

    updateC4(scene, local);

    const percent = total > 0 ? (currentTime / total) * 100 : 0;
    timelineFill.style.width = `${percent}%`;
    timelineKnob.style.left = `${percent}%`;
    timeline.setAttribute('aria-valuenow', String(Math.round(currentTime / 1000)));
    timeline.setAttribute('aria-valuetext', `${formatTime(currentTime)} of ${formatTime(total)}`);
    timeNow.textContent = formatTime(currentTime);

    updateCamera(scene, local);

    const audioActive = playing && started && !ended;
    const audioJumped =
      index !== lastAudioIndex ||
      lastAudioLocal < 0 ||
      local < lastAudioLocal - 40 ||
      local > lastAudioLocal + 400;
    audio.sync(index, local, audioActive, audioJumped);
    lastAudioIndex = index;
    lastAudioLocal = local;
  };

  /* ---------- transport ---------- */

  const updatePlayButton = () => {
    playBtn.textContent = playing ? '❚❚' : '▶';
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  };

  const wakeHud = () => {
    film.classList.remove('hud-idle');
    window.clearTimeout(idleTimer);
    if (started && playing) {
      idleTimer = window.setTimeout(() => film.classList.add('hud-idle'), 3400);
    }
  };

  const setPlaying = (next, options = {}) => {
    if (next && ended) {
      replayFilm();
      return;
    }
    playing = next;
    film.classList.toggle('is-paused', !next);
    updatePlayButton();
    if (!options.silent) audio.setPlaying(next && started && !ended);
    if (next) wakeHud();
    else film.classList.remove('hud-idle');
  };

  const finishFilm = () => {
    ended = true;
    playing = false;
    updatePlayButton();
    film.classList.add('is-paused', 'ended');
    film.classList.remove('hud-idle');
    audio.stop();
    endScreen.hidden = false;
    endScreen.focus?.();
  };

  const seekTo = (ms, options = {}) => {
    const target = clamp(ms, 0, total);
    currentTime = target;

    if (ended && target < total) {
      ended = false;
      endScreen.hidden = true;
      film.classList.remove('ended');
    }

    const index = indexAt(target);
    const local = target - scenes[index].start;
    if (index !== activeIndex) setScene(index);

    syncSceneAnimations(local);

    window.requestAnimationFrame(() => {
      if (activeIndex !== index) return;
      syncSceneAnimations(clamp(currentTime - scenes[index].start, 0, scenes[index].duration));
    });

    update();

    if (target >= total && started) finishFilm();
    else if (options.resume && started && !ended) setPlaying(true);
  };

  const replayFilm = () => {
    endScreen.hidden = true;
    film.classList.remove('ended');
    ended = false;
    started = true;
    film.classList.add('started');
    currentTime = 0;
    setScene(0);
    syncSceneAnimations(0);
    update();
    audio.restart();
    setPlaying(true);
    showToast('REPLAYING');
  };

  const goToScene = (index, autoplay = true) => {
    const target = clamp(index, 0, lastIndex);
    seekTo(scenes[target].start);
    if (autoplay && !playing) setPlaying(true);
  };

  const stepScene = (direction) => {
    if (!started) {
      startFilm();
      return;
    }
    const scene = scenes[activeIndex] || scenes[0];
    const local = currentTime - scene.start;
    let target = activeIndex + direction;
    if (direction < 0 && local > 2200) target = activeIndex;
    if (target < 0) target = 0;
    if (target > lastIndex) {
      seekTo(total);
      return;
    }
    seekTo(scenes[target].start);
    if (!playing) setPlaying(true);
  };

  const startFilm = () => {
    if (started) return;
    started = true;
    film.classList.add('started');
    audio.init();
    audio.setScene(0);
    seekTo(0);
    setPlaying(true);
    showToast('SOUND ON · SPACE TO PAUSE');
  };

  /* ---------- frame loop ---------- */

  const frame = (now) => {
    if (!lastFrame) lastFrame = now;
    const delta = Math.min(120, now - lastFrame);
    lastFrame = now;

    if (playing && started && !ended) {
      currentTime = Math.min(total, currentTime + delta);
      update();
      if (currentTime >= total) finishFilm();
    } else if (activeIndex >= 0 && !ended) {
      const scene = scenes[activeIndex];
      updateCamera(scene, clamp(currentTime - scene.start, 0, scene.duration));
    }

    window.requestAnimationFrame(frame);
  };

  /* ---------- procedural score, sound design & ambience ---------- */

  const audio = (() => {
    let ctx = null;
    let master = null;
    let musicBus = null;
    let sfxBus = null;
    let filter = null;
    let delay = null;
    let delayGain = null;
    let noiseBuffer = null;
    let muted = false;
    let running = false;
    let timer = 0;
    let suspendTimer = 0;
    let step = 0;
    let nextNoteTime = 0;
    let sceneIndex = 0;

    let sfxScene = -1;
    let sfxLocal = 0;
    let sfxActive = false;
    let ambience = [];
    let ambienceScene = -1;

    const roots = [38, 38, 45, 41, 34, 41, 43, 38, 36, 31, 33, 36, 29, 34, 36, 38];
    const tempos = [72, 88, 76, 70, 60, 66, 58, 62, 64, 58, 84, 92, 66, 72, 60, 64];
    const arp = [0, 7, 3, 10, 5, 12, 7, 3];

    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
    const safeFreq = (v) => clamp(v, 20, 16000);

    /* ----- graph ----- */

    const init = () => {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;

      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.0001;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 24;
      comp.ratio.value = 4;
      comp.attack.value = 0.02;
      comp.release.value = 0.3;

      musicBus = ctx.createGain();
      musicBus.gain.value = 0.42;

      sfxBus = ctx.createGain();
      sfxBus.gain.value = 0.86;

      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2400;
      filter.Q.value = 0.6;

      delay = ctx.createDelay(1);
      delay.delayTime.value = 0.32;
      delayGain = ctx.createGain();
      delayGain.gain.value = 0.24;

      filter.connect(musicBus);
      filter.connect(delay);
      delay.connect(delayGain);
      delayGain.connect(musicBus);
      musicBus.connect(master);
      sfxBus.connect(master);
      master.connect(comp);
      comp.connect(ctx.destination);

      const length = Math.floor(ctx.sampleRate * 2);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    };

    /* ----- score voices ----- */

    const note = (frequency, time, duration, type = 'sine', gain = 0.1) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, time);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(gain, time + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, time + duration);
      osc.connect(g);
      g.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.05);
    };

    const schedule = () => {
      if (!ctx || !running) return;

      if (nextNoteTime < ctx.currentTime - 0.5) {
        nextNoteTime = ctx.currentTime + 0.05;
      }

      const horizon = ctx.currentTime + 0.22;
      let guard = 0;

      while (nextNoteTime < horizon && guard < 32) {
        const bpm = tempos[sceneIndex] || 72;
        const stepDur = 60 / bpm / 4;
        const root = roots[sceneIndex] ?? 38;
        const beat = step % 16;

        if (beat % 4 === 0) {
          note(midi(root - 12), nextNoteTime, stepDur * 3.4, 'sine', 0.16);
        }

        if (beat % 2 === 0) {
          const n = arp[(step / 2) % arp.length];
          note(midi(root + n), nextNoteTime, stepDur * 1.4, 'triangle', 0.05);
        }

        if (beat === 0) {
          [0, 3, 7].forEach((iv) => {
            note(midi(root + 12 + iv), nextNoteTime, stepDur * 15, 'sine', 0.028);
          });
        }

        if (beat === 8) {
          note(midi(root + 24), nextNoteTime, stepDur * 4, 'sine', 0.018);
        }

        nextNoteTime += stepDur;
        step += 1;
        guard += 1;
      }
    };

    const swell = () => {
      if (!ctx || !running) return;
      const t = ctx.currentTime;
      const root = roots[sceneIndex] ?? 38;

      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midi(root - 12), t);
      osc.frequency.exponentialRampToValueAtTime(midi(root), t + 1.4);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(180, t);
      lp.frequency.linearRampToValueAtTime(720, t + 1.2);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2);

      osc.connect(lp);
      lp.connect(g);
      g.connect(filter);
      osc.start(t);
      osc.stop(t + 2.1);
    };

    /* ----- sound-effect voices ----- */

    const routeOut = (node, pan = 0) => {
      if (pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = clamp(pan, -1, 1);
        node.connect(p);
        p.connect(sfxBus);
      } else {
        node.connect(sfxBus);
      }
    };

    const tone = (time, options) => {
      if (!ctx) return;
      const {
        type = 'sine',
        from = 440,
        to = from,
        dur = 0.2,
        gain = 0.2,
        attack = 0.008,
        pan = 0,
        curve = 'exp',
      } = options;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(safeFreq(from), time);
      if (to !== from) {
        if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(safeFreq(to), time + dur);
        else osc.frequency.linearRampToValueAtTime(safeFreq(to), time + dur);
      }
      const peak = Math.max(0.0002, gain);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(peak, time + Math.min(attack, dur * 0.45));
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      osc.connect(g);
      routeOut(g, pan);
      osc.start(time);
      osc.stop(time + dur + 0.06);
    };

    const noise = (time, options) => {
      if (!ctx || !noiseBuffer) return;
      const {
        dur = 0.4,
        gain = 0.3,
        type = 'bandpass',
        from = 1000,
        to = from,
        q = 1,
        attack = 0.005,
        pan = 0,
        rate = 1,
      } = options;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      src.playbackRate.value = rate;
      const filt = ctx.createBiquadFilter();
      filt.type = type;
      filt.Q.value = q;
      filt.frequency.setValueAtTime(safeFreq(from), time);
      if (to !== from) filt.frequency.exponentialRampToValueAtTime(safeFreq(to), time + dur);
      const g = ctx.createGain();
      const peak = Math.max(0.0002, gain);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(peak, time + Math.min(attack, dur * 0.5));
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(filt);
      filt.connect(g);
      routeOut(g, pan);
      src.start(time, Math.random() * 1.4);
      src.stop(time + dur + 0.08);
    };

    const sfx = {
      boom(time, gain = 0.9, freq = 64, dur = 1.8) {
        tone(time, { type: 'sine', from: freq * 1.8, to: freq * 0.5, dur, gain, attack: 0.006 });
        tone(time, { type: 'triangle', from: freq, to: freq * 0.45, dur: dur * 0.8, gain: gain * 0.35, attack: 0.01 });
        noise(time, { dur: Math.min(1.2, dur * 0.6), gain: gain * 0.5, type: 'lowpass', from: 900, to: 90, q: 0.6, attack: 0.004 });
      },
      chime(time, index = 0, gain = 0.32) {
        const notes = [164.81, 155.56, 146.83, 130.81, 123.47, 110];
        const base = notes[index % notes.length];
        const partials = [
          [1, 1, 3.2],
          [2.01, 0.45, 2.2],
          [2.99, 0.3, 1.7],
          [4.16, 0.18, 1.2],
          [5.43, 0.1, 0.9],
        ];
        partials.forEach(([ratio, amp, dur]) => {
          tone(time, { type: 'sine', from: base * ratio, dur, gain: gain * amp, attack: 0.004 });
        });
        tone(time, { type: 'sine', from: base * 0.5, to: base * 0.25, dur: 1.6, gain: gain * 0.55, attack: 0.008 });
        noise(time, { dur: 0.25, gain: gain * 0.18, type: 'bandpass', from: 1800, to: 700, q: 1.4, attack: 0.004 });
      },
      bell(time, freq = 880, gain = 0.16) {
        tone(time, { type: 'sine', from: freq, dur: 1.6, gain, attack: 0.004 });
        tone(time, { type: 'sine', from: freq * 2.01, dur: 1.1, gain: gain * 0.4, attack: 0.004 });
        tone(time, { type: 'triangle', from: freq * 0.5, dur: 0.5, gain: gain * 0.25, attack: 0.004 });
      },
      shimmer(time, gain = 0.16) {
        [1, 1.25, 1.5, 2].forEach((ratio, i) => {
          tone(time + i * 0.06, { type: 'sine', from: 880 * ratio, dur: 1.2, gain: gain / (i + 1.5), attack: 0.02 });
        });
      },
      riser(time, dur = 2, gain = 0.28) {
        tone(time, { type: 'sawtooth', from: 60, to: 420, dur, gain, attack: dur * 0.35 });
        noise(time, { dur, gain: gain * 0.7, type: 'bandpass', from: 220, to: 2600, q: 0.9, attack: dur * 0.6 });
      },
      whoosh(time, dur = 1.2, gain = 0.36, dir = 'up', pan = 0) {
        const up = dir !== 'down';
        noise(time, {
          dur,
          gain,
          type: 'bandpass',
          from: up ? 180 : 2400,
          to: up ? 2400 : 160,
          q: 0.9,
          attack: up ? dur * 0.55 : 0.03,
          pan,
        });
        tone(time, {
          type: 'sine',
          from: up ? 90 : 260,
          to: up ? 300 : 70,
          dur: dur * 0.8,
          gain: gain * 0.25,
          attack: dur * 0.3,
          pan,
        });
      },
      thunder(time, gain = 0.55, pan = 0) {
        noise(time, { dur: 0.22, gain: gain * 0.8, type: 'highpass', from: 1400, to: 500, q: 0.5, attack: 0.003, pan });
        noise(time + 0.03, { dur: 2.4, gain, type: 'lowpass', from: 420, to: 55, q: 0.7, attack: 0.02, pan });
        tone(time + 0.02, { type: 'sine', from: 72, to: 30, dur: 1.9, gain: gain * 0.8, attack: 0.02, pan });
      },
      energy(time, dur = 0.9, gain = 0.32, base = 420, up = true, pan = 0) {
        tone(time, {
          type: 'sawtooth',
          from: up ? base : base * 2.4,
          to: up ? base * 2.6 : base,
          dur,
          gain: gain * 0.5,
          attack: 0.02,
          pan,
        });
        tone(time, {
          type: 'square',
          from: up ? base * 1.5 : base * 3,
          to: up ? base * 3.6 : base * 1.2,
          dur: dur * 0.8,
          gain: gain * 0.18,
          attack: 0.02,
          pan,
        });
        noise(time, {
          dur,
          gain: gain * 0.7,
          type: 'bandpass',
          from: up ? 600 : 2600,
          to: up ? 3200 : 500,
          q: 1.1,
          attack: 0.03,
          pan,
        });
      },
      beam(time, dur = 2.2, gain = 0.28, pan = 0) {
        tone(time, { type: 'sawtooth', from: 140, to: 520, dur: dur * 0.4, gain: gain * 0.5, attack: 0.05, pan });
        tone(time + dur * 0.25, { type: 'sine', from: 620, to: 880, dur: dur * 0.6, gain: gain * 0.4, attack: 0.08, pan });
        noise(time, { dur, gain: gain * 0.75, type: 'bandpass', from: 900, to: 2600, q: 1.4, attack: dur * 0.2, pan });
      },
      crack(time, gain = 0.4, pan = 0) {
        noise(time, { dur: 0.2, gain, type: 'bandpass', from: 2200, to: 380, q: 1.2, attack: 0.002, pan });
        tone(time, { type: 'sawtooth', from: 180, to: 45, dur: 0.35, gain: gain * 0.4, attack: 0.004, pan });
        noise(time + 0.04, { dur: 0.5, gain: gain * 0.25, type: 'lowpass', from: 500, to: 90, q: 0.5, attack: 0.01, pan });
      },
      crackle(time, dur = 0.5, gain = 0.16, pan = 0) {
        for (let i = 0; i < 6; i += 1) {
          noise(time + rand(0, dur), {
            dur: rand(0.02, 0.08),
            gain: gain * rand(0.4, 1),
            type: 'highpass',
            from: rand(1200, 3200),
            q: 0.6,
            attack: 0.002,
            pan: pan + rand(-0.2, 0.2),
          });
        }
      },
      gunshot(time, pan = 0, gain = 0.34) {
        noise(time, { dur: 0.16, gain, type: 'bandpass', from: 1900, to: 420, q: 0.6, attack: 0.001, pan });
        noise(time, { dur: 0.42, gain: gain * 0.3, type: 'lowpass', from: 700, to: 110, q: 0.5, attack: 0.002, pan });
        tone(time, { type: 'square', from: 190, to: 60, dur: 0.12, gain: gain * 0.35, attack: 0.002, pan });
      },
      explosion(time, gain = 0.8, pan = 0) {
        tone(time, { type: 'sine', from: 96, to: 26, dur: 2.2, gain, attack: 0.006, pan });
        noise(time, { dur: 2.6, gain, type: 'lowpass', from: 2600, to: 45, q: 0.6, attack: 0.008, pan });
        noise(time, { dur: 0.35, gain: gain * 0.7, type: 'highpass', from: 1800, to: 500, q: 0.5, attack: 0.002, pan });
        for (let i = 0; i < 4; i += 1) {
          noise(time + rand(0.25, 1.5), {
            dur: rand(0.08, 0.2),
            gain: gain * 0.18,
            type: 'bandpass',
            from: rand(600, 2200),
            q: 1,
            attack: 0.003,
            pan: pan + rand(-0.35, 0.35),
          });
        }
      },
      beep(time, freq = 980, dur = 0.08, gain = 0.2) {
        tone(time, { type: 'square', from: freq, dur, gain, attack: 0.003 });
        tone(time, { type: 'sine', from: freq * 1.5, dur: dur * 0.7, gain: gain * 0.3, attack: 0.003 });
      },
      thwack(time, gain = 0.6) {
        noise(time, { dur: 0.12, gain, type: 'bandpass', from: 1400, to: 500, q: 1.1, attack: 0.001 });
        noise(time, { dur: 0.5, gain: gain * 0.55, type: 'lowpass', from: 420, to: 80, q: 0.7, attack: 0.004 });
        tone(time, { type: 'sine', from: 150, to: 48, dur: 0.32, gain: gain * 0.7, attack: 0.003 });
      },
      roar(time, dur = 2.4, gain = 0.45, pan = 0) {
        if (!ctx) return;
        const g = ctx.createGain();
        const shaper = ctx.createWaveShaper();
        const curve = new Float32Array(256);
        for (let i = 0; i < 256; i += 1) {
          const x = (i / 127.5) - 1;
          curve[i] = Math.tanh(x * 3.2);
        }
        shaper.curve = curve;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(240, time);
        lp.frequency.linearRampToValueAtTime(760, time + dur * 0.35);
        lp.frequency.linearRampToValueAtTime(220, time + dur);
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(gain, time + dur * 0.22);
        g.gain.setValueAtTime(gain, time + dur * 0.55);
        g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
        [46, 58.5, 77].forEach((f, i) => {
          const osc = ctx.createOscillator();
          osc.type = i === 2 ? 'square' : 'sawtooth';
          osc.frequency.setValueAtTime(f, time);
          osc.frequency.linearRampToValueAtTime(f * (i === 2 ? 1.5 : 0.78), time + dur);
          const lfo = ctx.createOscillator();
          const lfoGain = ctx.createGain();
          lfo.frequency.value = 7 + i * 2.3;
          lfoGain.gain.value = 5 + i * 2;
          lfo.connect(lfoGain);
          lfoGain.connect(osc.frequency);
          lfo.start(time);
          lfo.stop(time + dur + 0.1);
          const og = ctx.createGain();
          og.gain.value = i === 2 ? 0.18 : 0.45;
          osc.connect(og);
          og.connect(shaper);
          osc.start(time);
          osc.stop(time + dur + 0.1);
        });
        shaper.connect(lp);
        lp.connect(g);
        routeOut(g, pan);
        noise(time, { dur, gain: gain * 0.6, type: 'bandpass', from: 260, to: 620, q: 0.8, attack: dur * 0.2, pan });
      },
      growl(time, dur = 1.6, gain = 0.3, pan = 0) {
        tone(time, { type: 'sawtooth', from: 70, to: 42, dur, gain, attack: dur * 0.3, pan });
        noise(time, { dur, gain: gain * 0.5, type: 'lowpass', from: 380, to: 120, q: 0.7, attack: dur * 0.3, pan });
      },
      heartbeat(time, gain = 0.35) {
        tone(time, { type: 'sine', from: 64, to: 42, dur: 0.22, gain, attack: 0.01 });
        tone(time + 0.19, { type: 'sine', from: 56, to: 38, dur: 0.26, gain: gain * 0.7, attack: 0.01 });
      },
      hum(time, dur = 1.4, gain = 0.2, freq = 58) {
        tone(time, { type: 'sawtooth', from: freq, to: freq * 1.02, dur, gain, attack: 0.15 });
        tone(time, { type: 'sine', from: freq * 2, dur, gain: gain * 0.4, attack: 0.2 });
      },
      staticBurst(time, dur = 0.4, gain = 0.16) {
        if (!ctx || !noiseBuffer) return;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2100;
        bp.Q.value = 0.7;
        const g = ctx.createGain();
        const steps = Math.max(3, Math.floor(dur / 0.055));
        for (let i = 0; i < steps; i += 1) {
          const at = time + (i / steps) * dur;
          g.gain.setValueAtTime(i === 0 ? gain * 0.6 : rand(0.12, 1) * gain, at);
        }
        g.gain.setValueAtTime(0.0001, time + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(sfxBus);
        src.start(time, Math.random() * 1.2);
        src.stop(time + dur + 0.05);
        tone(time, { type: 'sine', from: 1200, to: 1800, dur: 0.09, gain: gain * 0.3, attack: 0.005 });
      },
    };

    /* ----- cue sheet: [localMs, effect, ...args] ----- */

    const CUES = {
      title: [
        [0, 'boom', 0.9, 58, 2.2],
        [0, 'riser', 2.6, 0.26],
        [500, 'shimmer', 0.2],
        [1700, 'boom', 0.55, 48, 1.6],
        [1800, 'bell', 523.25, 0.12],
        [5200, 'bell', 659.25, 0.1],
        [7600, 'whoosh', 1.4, 0.2, 'up'],
      ],
      hawkins: [
        [600, 'bell', 1318.5, 0.1],
        [1600, 'bell', 1318.5, 0.08],
        [3000, 'bell', 1568, 0.09],
        [4300, 'bell', 1318.5, 0.08],
        [6000, 'bell', 1174.7, 0.08],
        [7600, 'whoosh', 1.6, 0.18, 'up'],
        [9500, 'chime', 0, 0.14],
      ],
      basement: [
        [500, 'crackle', 0.8, 0.2],
        [1200, 'riser', 1.3, 0.18],
        [2400, 'crackle', 0.5, 0.16],
        [3600, 'beep', 220, 0.06, 0.1],
        [5200, 'crackle', 0.7, 0.2],
        [6400, 'riser', 1.1, 0.16],
        [8200, 'crackle', 0.5, 0.16],
        [9800, 'crackle', 0.8, 0.2],
        [11000, 'boom', 0.35, 55, 1.2],
      ],
      woods: [
        [300, 'chime', 0, 0.36],
        [1600, 'chime', 1, 0.36],
        [2900, 'chime', 2, 0.36],
        [4200, 'chime', 3, 0.4],
        [6800, 'whoosh', 1.4, 0.24, 'down'],
        [9000, 'growl', 1.8, 0.22],
        [11500, 'boom', 0.45, 46, 1.8],
      ],
      act2: [
        [0, 'boom', 0.9, 52, 2.2],
        [0, 'riser', 2.0, 0.22],
        [1800, 'growl', 1.6, 0.28],
        [3600, 'boom', 0.6, 42, 1.8],
        [5200, 'chime', 4, 0.22],
      ],
      curse: [
        [700, 'chime', 0, 0.34],
        [700, 'crack', 0.3, -0.5],
        [1500, 'whoosh', 1.0, 0.2, 'down', -0.5],
        [2100, 'heartbeat', 0.28],
        [3500, 'heartbeat', 0.28],
        [4900, 'chime', 1, 0.34],
        [4900, 'crack', 0.32, 0],
        [4900, 'whoosh', 1.0, 0.2, 'down', 0],
        [6200, 'heartbeat', 0.3],
        [7600, 'heartbeat', 0.28],
        [9100, 'chime', 2, 0.36],
        [9100, 'crack', 0.34, 0.5],
        [9100, 'whoosh', 1.1, 0.22, 'down', 0.5],
        [10500, 'heartbeat', 0.3],
        [11800, 'heartbeat', 0.28],
        [13200, 'boom', 0.5, 44, 1.8],
        [15000, 'riser', 1.6, 0.24],
      ],
      cemetery: [
        [300, 'heartbeat', 0.26],
        [600, 'chime', 0, 0.34],
        [1200, 'thunder', 0.5, -0.3],
        [1200, 'crack', 0.34, 0.4],
        [1200, 'whoosh', 1.2, 0.2, 'down'],
        [1900, 'chime', 1, 0.34],
        [2100, 'crack', 0.32, 0.5],
        [2100, 'energy', 1.0, 0.22, 520, false, -0.4],
        [3000, 'crack', 0.34, 0.6],
        [3200, 'chime', 2, 0.36],
        [3300, 'energy', 0.9, 0.22, 480, true, -0.4],
        [3900, 'crack', 0.34, 0.4],
        [4700, 'chime', 3, 0.4],
        [5400, 'energy', 1.0, 0.22, 540, false, -0.4],
        [7200, 'heartbeat', 0.3],
        [7200, 'riser', 1.4, 0.2],
        [7600, 'energy', 1.0, 0.24, 460, true, -0.4],
        [8600, 'thunder', 0.55, 0.2],
        [9600, 'energy', 1.0, 0.24, 520, false, -0.4],
        [11200, 'energy', 1.6, 0.34, 380, true, -0.4],
        [11200, 'boom', 0.45, 60, 1.4],
        [13200, 'energy', 1.1, 0.24, 560, true, -0.4],
        [16000, 'thunder', 0.5, 0.1],
        [16800, 'riser', 1.2, 0.2],
      ],
      gate: [
        [400, 'crack', 0.32, -0.5],
        [900, 'crack', 0.34, 0.5],
        [1400, 'crack', 0.36, -0.2],
        [1600, 'riser', 2.2, 0.26],
        [1900, 'crack', 0.38, 0.2],
        [2000, 'boom', 0.7, 50, 2.2],
        [2600, 'growl', 2.8, 0.34],
        [4200, 'whoosh', 2.0, 0.3, 'up'],
        [6000, 'heartbeat', 0.28],
        [7200, 'energy', 1.4, 0.26, 300, true],
        [8600, 'boom', 0.5, 44, 1.8],
      ],
      upside: [
        [600, 'thunder', 0.55, -0.2],
        [1800, 'growl', 2.2, 0.26],
        [3200, 'whoosh', 2.2, 0.24, 'down', 0.2],
        [5000, 'heartbeat', 0.28],
        [6200, 'thunder', 0.5, 0.3],
        [8000, 'riser', 2.0, 0.24],
        [10400, 'energy', 2.4, 0.4, 360, true],
        [10400, 'boom', 0.55, 54, 1.6],
        [11800, 'thunder', 0.55, 0.2],
      ],
      wormhole: [
        [0, 'whoosh', 2.2, 0.5, 'up'],
        [0, 'riser', 2.6, 0.3],
        [900, 'energy', 0.8, 0.2, 240, true, -0.3],
        [1900, 'energy', 0.8, 0.2, 280, true, 0.3],
        [2900, 'energy', 0.8, 0.2, 320, true, -0.2],
        [3900, 'energy', 0.8, 0.22, 360, true, 0.2],
        [4900, 'energy', 0.9, 0.24, 420, true],
        [5600, 'boom', 0.85, 48, 2.2],
        [5600, 'whoosh', 1.4, 0.34, 'down'],
        [6400, 'thunder', 0.5, -0.2],
        [7600, 'growl', 2.6, 0.34],
        [10000, 'boom', 0.45, 44, 1.8],
        [11800, 'riser', 1.8, 0.22],
      ],
      battle: [
        [300, 'thunder', 0.45, -0.3],
        [1200, 'roar', 2.4, 0.42],
        [4200, 'thunder', 0.45, 0.25],
        [5800, 'roar', 2.2, 0.36],
        [7000, 'explosion', 0.62, -0.3],
        [7700, 'explosion', 0.58, 0.35],
        [8400, 'thunder', 0.45, -0.15],
        [8500, 'explosion', 0.62, -0.15],
        [9300, 'explosion', 0.55, 0.2],
        [10100, 'explosion', 0.5, 0],
        [11200, 'roar', 2.8, 0.46],
        [12600, 'thunder', 0.45, 0.3],
        [14500, 'growl', 1.4, 0.24],
      ],
      clash: [
        [600, 'energy', 1.2, 0.3, 420, true, -0.4],
        [1400, 'energy', 1.4, 0.36, 360, true, -0.2],
        [2000, 'thunder', 0.45, 0.3],
        [3200, 'energy', 1.2, 0.28, 480, false, -0.3],
        [4400, 'roar', 2.2, 0.34],
        [6200, 'energy', 1.6, 0.36, 400, true, 0.2],
        [6200, 'boom', 0.4, 58, 1.2],
        [7400, 'thunder', 0.45, 0.2],
        [8800, 'whoosh', 0.9, 0.36, 'up', 0.4],
        [10300, 'thwack', 0.7],
        [10300, 'boom', 0.55, 46, 1.8],
        [11400, 'roar', 3.0, 0.5],
        [11400, 'growl', 3.0, 0.34],
        [12800, 'thunder', 0.4, 0.2],
        [13200, 'explosion', 0.55, 0.1],
      ],
      lab: [
        [0, 'hum', 2.6, 0.2, 56],
        [0, 'beep', 980, 0.08, 0.2],
        [1400, 'bell', 392, 0.1],
        [2400, 'hum', 2.2, 0.16, 62],
        [5000, 'energy', 1.4, 0.16, 220, true],
        [7000, 'riser', 3.0, 0.28],
        [10000, 'explosion', 1.0, 0],
        [10000, 'boom', 0.9, 40, 2.8],
        [10050, 'crackle', 1.6, 0.24],
        [12600, 'whoosh', 1.4, 0.18, 'down'],
        [14500, 'shimmer', 0.14],
      ],
      later: [
        [1200, 'staticBurst', 0.6, 0.14],
        [2200, 'staticBurst', 1.0, 0.18],
        [3300, 'staticBurst', 0.7, 0.16],
        [4400, 'staticBurst', 1.1, 0.18],
        [5600, 'staticBurst', 0.6, 0.15],
        [6500, 'staticBurst', 0.5, 0.16],
        [7000, 'beep', 880, 0.12, 0.18],
        [8600, 'bell', 392, 0.12],
        [10600, 'shimmer', 0.14],
        [12000, 'bell', 523.25, 0.1],
      ],
      void: [
        [300, 'heartbeat', 0.22],
        [1000, 'whoosh', 2.6, 0.34, 'up'],
        [1100, 'energy', 2.4, 0.24, 300, true],
        [2500, 'shimmer', 0.2],
        [3800, 'bell', 392, 0.14],
        [5200, 'bell', 523.25, 0.12],
        [7400, 'whoosh', 1.6, 0.28, 'up'],
        [7600, 'shimmer', 0.22],
        [9000, 'chime', 5, 0.22],
        [11400, 'bell', 659.25, 0.14],
        [11400, 'shimmer', 0.18],
        [13000, 'whoosh', 1.6, 0.2, 'up'],
      ],
      credits: [
        [0, 'boom', 0.7, 52, 2.0],
        [0, 'riser', 2.0, 0.26],
        [1000, 'shimmer', 0.18],
        [2500, 'chime', 4, 0.24],
        [15000, 'shimmer', 0.2],
        [15800, 'boom', 0.45, 46, 2.2],
      ],
    };

    for (let t = 1000; t <= 6500; t += 1000) CUES.lab.push([t, 'beep', 980, 0.08, 0.2]);
    [7000, 7250, 7500, 7750, 8000, 8200, 8400, 8600, 8780, 8940, 9080, 9220, 9350, 9470, 9580, 9680]
      .forEach((t, i) => CUES.lab.push([t, 'beep', 1180, 0.07, 0.24 + i * 0.008]));

    const gunPans = [-0.55, -0.25, 0.25, 0.55];
    for (let t = 350, i = 0; t <= 9800; t += 430, i += 1) {
      CUES.battle.push([t, 'gunshot', gunPans[i % gunPans.length], 0.3]);
    }

    const creditNotes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25, 880, 1046.5, 1318.5, 1046.5, 783.99, 659.25];
    creditNotes.forEach((freq, i) => CUES.credits.push([1500 + i * 1050, 'bell', freq, 0.12]));

    Object.keys(CUES).forEach((key) => CUES[key].sort((a, b) => a[0] - b[0]));

    const fireCues = (cueName, fromMs, toMs) => {
      if (!ctx) return;
      const list = CUES[cueName];
      if (!list) return;
      const now = ctx.currentTime;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        const at = item[0];
        if (at <= fromMs) continue;
        if (at > toMs) break;
        const fn = sfx[item[1]];
        if (!fn) continue;
        const delay = Math.max(0, (at - toMs) / 1000);
        try {
          fn(now + delay, ...item.slice(2));
        } catch (error) {
          /* keep playback alive if a single voice fails */
        }
      }
    };

    /* ----- ambience beds ----- */

    const stopAmbience = () => {
      ambience.forEach((node) => node.stop());
      ambience = [];
      ambienceScene = -1;
    };

    const startAmbience = (cue) => {
      stopAmbience();
      if (!ctx || !noiseBuffer) return;
      const nodes = [];
      const keep = (node) => {
        nodes.push(node);
        return node;
      };
      const bed = (options) => {
        const {
          type = 'bandpass',
          freq = 500,
          freqEnd = freq,
          q = 0.7,
          gain = 0.06,
          lfoRate = 0.12,
          lfoDepth = 0.4,
          rate = 1,
          ramp = 20,
        } = options;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        src.playbackRate.value = rate;
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.Q.value = q;
        f.frequency.setValueAtTime(safeFreq(freq), ctx.currentTime);
        if (freqEnd !== freq) f.frequency.linearRampToValueAtTime(safeFreq(freqEnd), ctx.currentTime + ramp);
        const g = ctx.createGain();
        g.gain.value = gain;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = lfoRate;
        const lg = ctx.createGain();
        lg.gain.value = gain * lfoDepth;
        lfo.connect(lg);
        lg.connect(g.gain);
        src.connect(f);
        f.connect(g);
        g.connect(sfxBus);
        src.start();
        lfo.start();
        keep({
          stop: () => {
            try {
              src.stop();
              lfo.stop();
            } catch (error) {
              /* already stopped */
            }
          },
        });
      };
      const drone = (options) => {
        const { freq = 48, gain = 0.06, detune = 0, type = 'sine' } = options;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        osc.detune.value = detune;
        const g = ctx.createGain();
        g.gain.value = gain;
        osc.connect(g);
        g.connect(sfxBus);
        osc.start();
        keep({
          stop: () => {
            try {
              osc.stop();
            } catch (error) {
              /* already stopped */
            }
          },
        });
      };

      switch (cue) {
        case 'title':
          bed({ freq: 320, q: 0.6, gain: 0.05, lfoRate: 0.08, lfoDepth: 0.5 });
          drone({ freq: 36.7, gain: 0.06 });
          break;
        case 'hawkins':
          bed({ freq: 520, q: 0.5, gain: 0.045, lfoRate: 0.15, lfoDepth: 0.6 });
          break;
        case 'basement':
          drone({ freq: 60, gain: 0.04, type: 'sawtooth', detune: -4 });
          bed({ type: 'lowpass', freq: 180, q: 0.4, gain: 0.05, lfoRate: 0.3, lfoDepth: 0.3 });
          break;
        case 'woods':
          bed({ freq: 460, q: 0.6, gain: 0.055, lfoRate: 0.11, lfoDepth: 0.6 });
          drone({ freq: 41.2, gain: 0.05 });
          break;
        case 'act2':
          bed({ type: 'lowpass', freq: 220, q: 0.5, gain: 0.07, lfoRate: 0.2, lfoDepth: 0.5 });
          drone({ freq: 38, gain: 0.06 });
          break;
        case 'curse':
          bed({ type: 'lowpass', freq: 160, q: 0.6, gain: 0.07, lfoRate: 0.25, lfoDepth: 0.5 });
          drone({ freq: 43.6, gain: 0.05 });
          break;
        case 'cemetery':
          bed({ freq: 420, q: 0.5, gain: 0.055, lfoRate: 0.13, lfoDepth: 0.6 });
          drone({ freq: 36.7, gain: 0.06 });
          break;
        case 'gate':
          bed({ freq: 380, q: 0.5, gain: 0.07, lfoRate: 0.17, lfoDepth: 0.7 });
          drone({ freq: 34, gain: 0.07 });
          break;
        case 'upside':
          bed({ freq: 340, q: 0.5, gain: 0.075, lfoRate: 0.14, lfoDepth: 0.7 });
          drone({ freq: 32.7, gain: 0.07 });
          break;
        case 'wormhole':
          bed({ freq: 380, freqEnd: 1400, q: 0.9, gain: 0.1, lfoRate: 0.6, lfoDepth: 0.6, ramp: 10 });
          drone({ freq: 55, gain: 0.05, type: 'sawtooth' });
          break;
        case 'battle':
          bed({ freq: 520, q: 0.5, gain: 0.075, lfoRate: 0.3, lfoDepth: 0.7 });
          drone({ freq: 36, gain: 0.06 });
          break;
        case 'clash':
          bed({ freq: 280, q: 0.8, gain: 0.07, lfoRate: 0.5, lfoDepth: 0.6 });
          drone({ freq: 46, gain: 0.05 });
          break;
        case 'lab':
          drone({ freq: 60, gain: 0.045, type: 'sawtooth', detune: -6 });
          bed({ type: 'lowpass', freq: 260, q: 0.5, gain: 0.06, lfoRate: 0.2, lfoDepth: 0.4 });
          break;
        case 'later':
          bed({ freq: 600, q: 0.4, gain: 0.035, lfoRate: 0.09, lfoDepth: 0.5 });
          break;
        case 'void':
          bed({ type: 'lowpass', freq: 200, q: 0.6, gain: 0.06, lfoRate: 0.1, lfoDepth: 0.6 });
          drone({ freq: 36.7, gain: 0.06 });
          bed({ type: 'highpass', freq: 1800, q: 0.5, gain: 0.02, lfoRate: 0.2, lfoDepth: 0.8 });
          break;
        case 'credits':
          drone({ freq: 49, gain: 0.035 });
          break;
        default:
          break;
      }
      ambience = nodes;
      ambienceScene = sceneIndex;
    };

    /* ----- scene sync & transport ----- */

    const sync = (index, local, active, jump) => {
      if (!ctx) return;
      const cue = scenes[index] ? scenes[index].cue : '';
      const sceneChanged = index !== sfxScene;

      if (jump || sceneChanged) {
        if (sceneChanged) stopAmbience();
        sfxScene = index;
        sfxLocal = local;
        sfxActive = active;
        if (active) {
          if (local < 150) fireCues(cue, -1, local);
          if (ambienceScene !== index) startAmbience(cue);
        }
        return;
      }

      if (active && !sfxActive) {
        if (local < 150) fireCues(cue, -1, local);
        if (ambienceScene !== index) startAmbience(cue);
      } else if (active) {
        if (local > sfxLocal && local - sfxLocal < 450) fireCues(cue, sfxLocal, local);
        if (ambienceScene !== index) startAmbience(cue);
      }

      sfxLocal = local;
      sfxActive = active;
    };

    const setPlaying = (next) => {
      running = next;
      if (!ctx) return;

      window.clearTimeout(suspendTimer);

      if (next) {
        if (ctx.state === 'suspended') ctx.resume();
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(muted ? 0.0001 : 1, t + 0.35);
        nextNoteTime = t + 0.08;
        if (!timer) timer = window.setInterval(schedule, 80);
      } else {
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(0.0001, t + 0.2);
        window.clearInterval(timer);
        timer = 0;
        suspendTimer = window.setTimeout(() => {
          if (!running && ctx && ctx.state === 'running') ctx.suspend();
        }, 450);
      }
    };

    const setMuted = (next) => {
      muted = next;
      if (!ctx) return;
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
      master.gain.linearRampToValueAtTime(next ? 0.0001 : running ? 1 : 0.0001, t + 0.2);
    };

    const setScene = (index) => {
      sceneIndex = index;
      if (running) swell();
    };

    const stop = () => {
      setPlaying(false);
      stopAmbience();
      sfxActive = false;
      sfxScene = -1;
    };

    const restart = () => {
      step = 0;
      if (!ctx) return;
      setPlaying(true);
    };

    return { init, setPlaying, setMuted, setScene, stop, restart, sync };
  })();

  /* ---------- UI: mute & fullscreen ---------- */

  let muted = false;

  const updateMute = () => {
    muteBtn.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
    muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
  };

  muteBtn.addEventListener('click', () => {
    muted = !muted;
    audio.setMuted(muted);
    updateMute();
    showToast(muted ? 'SOUND MUTED' : 'SOUND ON');
  });

  const toggleFullscreen = () => {
    const page = document.querySelector('.page');
    if (!document.fullscreenElement) {
      const request = page.requestFullscreen || page.webkitRequestFullscreen;
      if (request) {
        const result = request.call(page);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document);
    }
  };

  document.addEventListener('fullscreenchange', () => {
    fsBtn.textContent = document.fullscreenElement ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
  });

  fsBtn.addEventListener('click', toggleFullscreen);

  /* ---------- UI: chapter drawer ---------- */

  let drawerOpen = false;
  let closeTimer = 0;

  const openChapters = () => {
    if (drawerOpen) return;
    drawerOpen = true;
    window.clearTimeout(closeTimer);
    chapterDrawer.hidden = false;
    drawerScrim.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    window.requestAnimationFrame(() => {
      chapterDrawer.classList.add('open');
      drawerScrim.classList.add('open');
    });
  };

  const closeChapters = () => {
    if (!drawerOpen) return;
    drawerOpen = false;
    chapterDrawer.classList.remove('open');
    drawerScrim.classList.remove('open');
    menuBtn.setAttribute('aria-expanded', 'false');
    closeTimer = window.setTimeout(() => {
      if (!drawerOpen) {
        chapterDrawer.hidden = true;
        drawerScrim.hidden = true;
      }
    }, 380);
  };

  const toggleChapters = () => (drawerOpen ? closeChapters() : openChapters());

  menuBtn.addEventListener('click', toggleChapters);
  closeMenu.addEventListener('click', closeChapters);
  drawerScrim.addEventListener('click', closeChapters);

  chapterList.addEventListener('click', (event) => {
    const button = event.target.closest('.chapter-item');
    if (!button) return;
    const index = Number(button.dataset.index);
    closeChapters();
    if (!started) startFilm();
    goToScene(index, true);
  });

  /* ---------- timeline scrubbing ---------- */

  const ratioFrom = (event) => {
    const rect = timeline.getBoundingClientRect();
    return clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
  };

  timeline.addEventListener('pointerdown', (event) => {
    if (typeof event.button === 'number' && event.button !== 0) return;
    scrubbing = true;
    wasPlaying = playing;
    if (playing) setPlaying(false);
    try {
      timeline.setPointerCapture(event.pointerId);
    } catch (error) {
      /* pointer capture is best-effort */
    }
    seekTo(ratioFrom(event) * total);
    event.preventDefault();
  });

  timeline.addEventListener('pointermove', (event) => {
    if (!scrubbing) return;
    seekTo(ratioFrom(event) * total);
  });

  const endScrub = (event) => {
    if (!scrubbing) return;
    scrubbing = false;
    try {
      if (timeline.hasPointerCapture(event.pointerId)) {
        timeline.releasePointerCapture(event.pointerId);
      }
    } catch (error) {
      /* ignore */
    }
    if (wasPlaying && !ended) setPlaying(true);
  };

  timeline.addEventListener('pointerup', endScrub);
  timeline.addEventListener('pointercancel', endScrub);

  timeline.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      event.stopPropagation();
      seekTo(currentTime + (event.key === 'ArrowLeft' ? -5000 : 5000));
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      seekTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      seekTo(total);
    }
  });

  /* ---------- transport buttons ---------- */

  startBtn.addEventListener('click', startFilm);
  replayBtn.addEventListener('click', replayFilm);

  playBtn.addEventListener('click', () => {
    if (!started) {
      startFilm();
      return;
    }
    setPlaying(!playing);
  });

  prevBtn.addEventListener('click', () => stepScene(-1));
  nextBtn.addEventListener('click', () => stepScene(1));

  /* ---------- keyboard shortcuts ---------- */

  document.addEventListener('keydown', (event) => {
    const target = event.target;
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) {
      return;
    }

    wakeHud();

    if (event.code === 'Space' || event.key === ' ') {
      if (target && target.closest && target.closest('button')) return;
      event.preventDefault();
      if (!started) startFilm();
      else setPlaying(!playing);
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      seekTo(currentTime - 5000);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      seekTo(currentTime + 5000);
    } else if (event.key === 'Home') {
      event.preventDefault();
      seekTo(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      seekTo(total);
    } else if (event.key === 'm' || event.key === 'M') {
      muteBtn.click();
    } else if (event.key === 'f' || event.key === 'F') {
      toggleFullscreen();
    } else if (event.key === 'c' || event.key === 'C') {
      toggleChapters();
    } else if (event.key === 'Escape') {
      closeChapters();
    }
  });

  /* ---------- idle HUD & visibility ---------- */

  document.addEventListener('mousemove', wakeHud, { passive: true });
  document.addEventListener('pointerdown', wakeHud, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) setPlaying(false);
  });

  /* ---------- boot ---------- */

  wrapSceneWorlds();
  buildParticles();
  buildChapters();
  updateMute();
  setScene(0);
  syncSceneAnimations(0);
  update();
  setPlaying(false, { silent: true });
  window.requestAnimationFrame(frame);
})();
