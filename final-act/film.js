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
    duration: Math.max(1000, Number(el.dataset.duration) || 8000),
    start: 0,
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

  timeTotal.textContent = formatTime(total);
  timeline.setAttribute('aria-valuemax', String(Math.round(total / 1000)));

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
    }

    window.requestAnimationFrame(frame);
  };

  /* ---------- procedural synth score ---------- */

  const audio = (() => {
    let ctx = null;
    let master = null;
    let filter = null;
    let delay = null;
    let delayGain = null;
    let muted = false;
    let running = false;
    let timer = 0;
    let suspendTimer = 0;
    let step = 0;
    let nextNoteTime = 0;
    let sceneIndex = 0;

    const roots = [38, 38, 45, 41, 34, 41, 43, 38, 36, 31, 33, 36, 29, 34, 36, 38];
    const tempos = [72, 88, 76, 70, 60, 66, 58, 62, 64, 58, 84, 92, 66, 72, 60, 64];
    const arp = [0, 7, 3, 10, 5, 12, 7, 3];

    const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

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

      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2400;
      filter.Q.value = 0.6;

      delay = ctx.createDelay(1);
      delay.delayTime.value = 0.32;
      delayGain = ctx.createGain();
      delayGain.gain.value = 0.24;

      filter.connect(master);
      filter.connect(delay);
      delay.connect(delayGain);
      delayGain.connect(master);
      master.connect(comp);
      comp.connect(ctx.destination);
    };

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

    const setPlaying = (next) => {
      running = next;
      if (!ctx) return;

      window.clearTimeout(suspendTimer);

      if (next) {
        if (ctx.state === 'suspended') ctx.resume();
        const t = ctx.currentTime;
        master.gain.cancelScheduledValues(t);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), t);
        master.gain.linearRampToValueAtTime(muted ? 0.0001 : 0.4, t + 0.35);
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
      master.gain.linearRampToValueAtTime(next ? 0.0001 : running ? 0.4 : 0.0001, t + 0.2);
    };

    const setScene = (index) => {
      sceneIndex = index;
      if (running) swell();
    };

    const stop = () => setPlaying(false);

    const restart = () => {
      step = 0;
      if (!ctx) return;
      setPlaying(true);
    };

    return { init, setPlaying, setMuted, setScene, stop, restart };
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

  buildParticles();
  buildChapters();
  updateMute();
  setScene(0);
  syncSceneAnimations(0);
  update();
  setPlaying(false, { silent: true });
  window.requestAnimationFrame(frame);
})();
