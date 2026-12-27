(() => {
  'use strict';

  const CONFIG = {
    stageWidth: 2000,     // the original's stage; sizes below marked "stage" scale with the screen
    tapRadius: 56,        // picture px a tap may miss a thing by
    minTapRadius: 20,     // ...and never less than this many screen px
    dragSlop: 12,         // screen px a finger may wander and still count as a tap
    maxZoom: 2,           // stage px per picture px
    minZoomRange: 2.2,    // every picture can be zoomed in at least this much
    panTime: 1500, zoomOutTime: 1500,
    popTime: 550, popScale: 1.5,
    ringTime: 320, ringSize: 34,
    glide: 0.94,          // speed kept per 60th of a second after a flick
    flyTime: 900, winDelay: 1500,
    fitTime: 350,         // the little map's zoom out and back
    itemHeight: 76, itemGap: 12, itemEdge: 10,  // the list, in screen px; things grow so that only whole ones show
    volume: 0.32,
  };
  const SAVE_KEY = 'matchy-match:v1';
  const LEVELS = window.MM_LEVELS;
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const ease = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  // ---------- Saved progress ----------
  // ?level=03 opens one scene for testing and saves nothing.
  const testLevel = new URLSearchParams(location.search).get('level');
  const saved = { done: [], found: {}, muted: false };
  if (!testLevel) {
    try { Object.assign(saved, JSON.parse(localStorage.getItem(SAVE_KEY))); } catch { /* start fresh */ }
  }
  function save() {
    if (testLevel) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch { /* private mode: play on, unsaved */ }
  }

  // ---------- Sound ----------
  const sound = (() => {
    let ctx, out;
    // Phones only let sound start from a finished touch, and can stop it at any time, so wake it on each one.
    function wake() {
      if (document.hidden) return;
      if (!ctx) {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        ctx = new Context();
        out = ctx.createGain();
        out.gain.value = saved.muted ? 0 : CONFIG.volume;
        out.connect(ctx.destination);
        const silence = ctx.createBufferSource();
        silence.buffer = ctx.createBuffer(1, 1, 22050);
        silence.connect(out);
        silence.start();
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    }
    for (const type of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(type, wake, true);
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend().catch(() => {}); else wake();
    });
    // A soft wooden bar: a sine with a quiet, short overtone.
    function note(semitones, delay, length = 0.7, level = 1) {
      if (!ctx || ctx.state === 'closed') return;
      const start = ctx.currentTime + delay;
      for (const [ratio, gain, fade] of [[1, level, length], [4, level * 0.18, length * 0.25]]) {
        const osc = ctx.createOscillator(), env = ctx.createGain();
        osc.frequency.value = 392 * 2 ** (semitones / 12) * ratio;
        env.gain.setValueAtTime(0, start);
        env.gain.linearRampToValueAtTime(gain, start + 0.008);
        env.gain.exponentialRampToValueAtTime(0.001, start + fade);
        osc.connect(env).connect(out);
        osc.start(start);
        osc.stop(start + fade + 0.05);
      }
    }
    const scale = [0, 2, 4, 7, 9];
    return {
      found(count) {
        const step = (count - 1) % scale.length;
        note(scale[step], 0, 0.6, 0.8);
        note(scale[step] + 7, 0.09, 0.8, 0.7);
      },
      win() {
        [0, 4, 7, 12, 16].forEach((n, i) => note(n, i * 0.11, 1.1, 0.7));
        [0, 7, 12].forEach((n) => note(n, 0.62, 1.8, 0.45));
      },
      nudge() { note(-12, 0, 0.18, 0.5); note(-10, 0.09, 0.18, 0.4); },
      apply() { if (out) out.gain.setTargetAtTime(saved.muted ? 0 : CONFIG.volume, ctx.currentTime, 0.02); },
      get state() { return ctx ? ctx.state : 'none'; },
    };
  })();

  function showMute() {
    for (const b of document.querySelectorAll('.mute')) b.setAttribute('aria-pressed', String(!saved.muted));
  }

  // ---------- Run state ----------
  const canvas = $('view'), pen = canvas.getContext('2d');
  let level = null, picture = null, found = [], won = false, paused = false;
  const camera = { x: 0, y: 0, zoom: 1 };  // picture point at the view's top left, screen px per picture px
  const view = { w: 0, h: 0, dpr: 1 };
  let intro = null, glide = null, fit = null, dirty = true, winTimer = 0;
  let pops = [], rings = [];

  const unit = () => innerWidth / CONFIG.stageWidth;
  const fillZoom = () => Math.max(view.w / level.width, view.h / level.height);  // no empty space: where a scene opens
  const minZoom = () => Math.min(view.w / level.width, view.h / level.height);   // the whole picture, nothing cut off
  const maxZoom = () => Math.max(CONFIG.maxZoom * unit(), fillZoom() * CONFIG.minZoomRange);
  /** Where the view starts along one side: inside the picture, or centred on it when all of it shows. */
  const place = (at, size, seen) => (seen >= size ? (size - seen) / 2 : clamp(at, 0, size - seen));

  function placeCamera(x, y, zoom) {
    camera.zoom = clamp(zoom, minZoom(), maxZoom());
    camera.x = place(x, level.width, view.w / camera.zoom);
    camera.y = place(y, level.height, view.h / camera.zoom);
    dirty = true;
    showMap();
  }
  /** Zoom so the picture point under (sx, sy) stays there. */
  function zoomAt(sx, sy, zoom) {
    const px = camera.x + sx / camera.zoom, py = camera.y + sy / camera.zoom;
    const z = clamp(zoom, minZoom(), maxZoom());
    placeCamera(px - sx / z, py - sy / z, z);
  }

  /** The strip goes on the phone camera's side. A phone that reports the same room on both sides is asked which way it is held. */
  function placeRails() {
    const style = getComputedStyle(document.documentElement);
    const room = (side) => parseFloat(style.getPropertyValue(`--${side}`)) || 0;
    const left = room('left'), right = room('right');
    const turned = window.orientation === -90 || screen.orientation?.type === 'landscape-secondary';
    const side = right > left || (right && right === left && turned) ? 'right' : 'left';
    $('level').dataset.camera = side;
    $('level').style.setProperty('--camera', `${side === 'left' ? left : right}px`);
    $('level').style.setProperty('--far', `${side === 'left' ? right : left}px`);
  }

  function resize() {
    if (!level) return;
    placeRails();
    const cx = camera.x + view.w / camera.zoom / 2, cy = camera.y + view.h / camera.zoom / 2;
    const old = view.w ? camera.zoom / fillZoom() : 1;
    const box = canvas.getBoundingClientRect();
    view.w = box.width; view.h = box.height;
    view.dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(view.w * view.dpr);
    canvas.height = Math.round(view.h * view.dpr);
    if (!view.w) return;
    const z = clamp(fillZoom() * old, minZoom(), maxZoom());
    placeCamera(cx - view.w / z / 2, cy - view.h / z / 2, z);
    sizeItems();
    showThumb();
  }

  // ---------- The little map: the whole picture, with a frame round the part on screen ----------
  const map = $('map'), mapFrame = map.querySelector('i');
  function showMap() {
    const part = (at, size, seen) => [clamp(at / size, 0, 1), Math.min(1, seen / size)];
    const [left, width] = part(camera.x, level.width, view.w / camera.zoom);
    const [top, height] = part(camera.y, level.height, view.h / camera.zoom);
    Object.assign(mapFrame.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${width * 100}%`, height: `${height * 100}%` });
    const whole = width > 0.995 && height > 0.995;
    map.setAttribute('aria-label', whole ? 'Zoom in' : 'Show the whole picture');
  }
  /** Out to the whole picture, or back in to fill the screen. */
  function toggleFit() {
    if (won || paused || !picture) return;
    endIntro();
    glide = null;
    const to = camera.zoom > minZoom() * 1.01 ? minZoom() : fillZoom();
    fit = { start: performance.now(), from: camera.zoom, to, x: camera.x + view.w / camera.zoom / 2, y: camera.y + view.h / camera.zoom / 2 };
  }
  function moveFit(now) {
    const k = clamp((now - fit.start) / CONFIG.fitTime, 0, 1), z = fit.from + (fit.to - fit.from) * ease(k);
    placeCamera(fit.x - view.w / z / 2, fit.y - view.h / z / 2, z);
    if (k === 1) fit = null;
  }
  map.addEventListener('click', toggleFit);

  // ---------- Finding things ----------
  function centre(shape) {
    const xs = shape.map((p) => p[0]), ys = shape.map((p) => p[1]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  function area(shape) {
    let sum = 0;
    shape.forEach(([x, y], i) => { const [nx, ny] = shape[(i + 1) % shape.length]; sum += x * ny - nx * y; });
    return Math.abs(sum / 2);
  }
  /** Distance from a point to a shape, 0 inside it. */
  function distance(shape, x, y) {
    let inside = false, best = Infinity;
    for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
      const [ax, ay] = shape[j], [bx, by] = shape[i];
      if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      const dx = bx - ax, dy = by - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
    }
    return inside ? 0 : best;
  }
  /** The unfound thing at a picture point: the closest one in reach, or the smallest if several are under the finger. */
  function thingAt(x, y) {
    const reach = Math.max(CONFIG.tapRadius, CONFIG.minTapRadius / camera.zoom);
    return level.objects
      .filter((o) => !found.includes(o.id))
      .map((o) => ({ o, d: distance(o.shape, x, y) }))
      .filter((hit) => hit.d <= reach)
      .sort((a, b) => a.d - b.d || area(a.o.shape) - area(b.o.shape))[0]?.o;
  }

  function tap(sx, sy) {
    const x = camera.x + sx / camera.zoom, y = camera.y + sy / camera.zoom;
    rings.push({ x, y, start: performance.now() });
    dirty = true;
    const thing = thingAt(x, y);
    if (thing) find(thing);
  }

  function find(thing) {
    found.push(thing.id);
    pops.push({ thing, start: performance.now() });
    won = found.length === level.objects.length;
    if (won) {
      if (!saved.done.includes(level.id)) saved.done.push(level.id);
      delete saved.found[level.id];
    } else saved.found[level.id] = found.slice();
    save();
    sound.found(found.length);
    tickItem(thing.id);
    showCount().animate([{ scale: 1 }, { scale: 1.5 }, { scale: 1 }], { duration: 350, easing: 'ease-out' });
    if (won) winTimer = setTimeout(showWin, CONFIG.winDelay);
  }

  function showWin() {
    $('level').classList.add('won');
    $('complete').hidden = false;
    $('next-button').textContent = LEVELS.indexOf(level) === LEVELS.length - 1 ? 'Home' : 'Next';
    sound.win();
  }

  /** "4 of 12" beside the picture: how far along this scene is. */
  function showCount() {
    const big = document.createElement('b');
    big.textContent = found.length;
    $('count').replaceChildren(big, `of ${level.objects.length}`);
    return big;
  }

  // ---------- The list on the right ----------
  const items = $('items'), thumb = document.querySelector('.thumb');
  function showThumb() {
    const all = items.scrollHeight, seen = items.clientHeight;
    thumb.hidden = all <= seen + 1;
    thumb.style.height = `${(seen / all) * seen}px`;
    thumb.style.transform = `translateY(${(items.scrollTop / all) * seen}px)`;
  }
  items.addEventListener('scroll', showThumb, { passive: true });
  /** As many things as fit, each a little taller, so the last one in sight is never cut in half. */
  function sizeItems() {
    const { itemHeight, itemGap, itemEdge } = CONFIG, style = getComputedStyle(items);
    const wanted = Math.max(itemHeight, 200 * unit());
    const room = items.clientHeight - itemEdge - parseFloat(style.paddingBottom) + itemGap;
    const count = Math.max(1, Math.floor(room / (wanted + itemGap)));
    items.style.setProperty('--item', `${room / count - itemGap}px`);
  }

  function fillItems() {
    const waiting = level.objects.filter((o) => !found.includes(o.id));
    const gone = level.objects.filter((o) => found.includes(o.id));
    items.replaceChildren(...[...waiting, ...gone].map((o) => {
      const li = document.createElement('li'), img = new Image();
      img.src = o.picture;
      img.alt = o.name;
      li.dataset.id = o.id;
      if (gone.includes(o)) li.className = 'found away';
      li.append(img);
      return li;
    }));
    items.scrollTop = 0;
    showThumb();
  }

  async function tickItem(id) {
    const li = [...items.children].find((el) => el.dataset.id === id);
    const top = li.offsetTop, bottom = top + li.offsetHeight;
    if (top < items.scrollTop) items.scrollTop = top - 10;
    else if (bottom > items.scrollTop + items.clientHeight) items.scrollTop = bottom - items.clientHeight + 10;
    li.classList.add('found');
    const drop = items.scrollTop + items.clientHeight - li.offsetTop;
    li.style.zIndex = 2;
    await li.animate([{ transform: 'none' }, { transform: 'none', offset: 0.35 }, { transform: `translateY(${drop}px) scale(0)` }],
      { duration: CONFIG.flyTime, easing: 'cubic-bezier(.5,-.3,.7,1)', fill: 'forwards' }).finished.catch(() => {});
    if (!li.isConnected) return;
    const height = li.offsetHeight;
    await li.animate([{ height: `${height}px`, marginBottom: '12px' }, { height: '0px', marginBottom: '0px' }],
      { duration: 180, easing: 'ease-out' }).finished.catch(() => {});
    if (!li.isConnected) return;
    li.getAnimations().forEach((a) => a.cancel());
    li.style.zIndex = '';
    li.classList.add('away');
    items.append(li);
    showThumb();
  }
  // The list only shows what to look for. A wiggle says "seen you" without giving anything away.
  items.addEventListener('click', (e) => {
    const img = e.target.closest('li')?.querySelector('img');
    if (!img) return;
    // It grows as it rocks, so it looks touched even at the moments it swings through upright.
    const grow = [1, 1.14, 1.18, 1.14, 1.08, 1];
    img.animate(['0deg', '-12deg', '12deg', '-8deg', '8deg', '0deg'].map((rotate, i) => ({ rotate, scale: grow[i] })), { duration: 480 });
    sound.nudge();
  });

  // ---------- Fingers ----------
  const fingers = new Map();
  let tapping = false, last = null, speed = null;
  const at = (e) => { const box = canvas.getBoundingClientRect(); return { x: e.clientX - box.left, y: e.clientY - box.top }; };
  function grip() {
    const [a, b] = [...fingers.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) } : { ...a, spread: 0 };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button || won || paused || !picture) return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, at(e));
    glide = null; fit = null;
    speed = { x: 0, y: 0, time: performance.now() };
    tapping = fingers.size === 1 && !intro ? at(e) : false;
    endIntro();
    last = grip();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, at(e));
    const now = grip();
    if (tapping && Math.hypot(now.x - tapping.x, now.y - tapping.y) <= CONFIG.dragSlop) return;
    if (tapping) { tapping = false; last = now; return; }
    const dx = now.x - last.x, dy = now.y - last.y;
    placeCamera(camera.x - dx / camera.zoom, camera.y - dy / camera.zoom, camera.zoom);
    if (now.spread && last.spread) zoomAt(now.x, now.y, camera.zoom * (now.spread / last.spread));
    const time = performance.now(), gap = Math.max(1, time - speed.time);
    speed = { x: speed.x * 0.6 + (dx / gap) * 0.4, y: speed.y * 0.6 + (dy / gap) * 0.4, time };
    last = now;
  });
  function lift(e) {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) { tapping = false; last = grip(); speed = { x: 0, y: 0, time: performance.now() }; return; }
    if (e.type === 'pointerup' && tapping) tap(tapping.x, tapping.y);
    else if (e.type === 'pointerup' && performance.now() - speed.time < 60) glide = { x: speed.x, y: speed.y };
    tapping = false;
  }
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (won || paused || !picture) return;
    endIntro();
    fit = null;
    const p = at(e);
    if (e.ctrlKey) zoomAt(p.x, p.y, camera.zoom * Math.exp(-e.deltaY * 0.01));
    else placeCamera(camera.x + e.deltaX / camera.zoom, camera.y + e.deltaY / camera.zoom, camera.zoom);
  }, { passive: false });

  // The page itself must never scroll, select or zoom. Lists keep their own scrolling.
  const own = (e) => e.target.closest?.('.scroll, button');
  for (const type of ['touchstart', 'touchmove', 'touchend']) {
    document.addEventListener(type, (e) => {
      if (e.cancelable && (!own(e) || e.touches.length > 1)) e.preventDefault();
    }, { passive: false });
  }
  for (const type of ['selectstart', 'dragstart', 'contextmenu', 'gesturestart', 'dblclick']) {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  }

  // ---------- Opening move: across the picture from the bottom right, then back to fill the screen ----------
  function startIntro() {
    const zoom = clamp(Math.max(unit(), fillZoom() * 1.3), minZoom(), maxZoom());
    intro = { start: performance.now(), zoom };
    placeCamera(level.width, level.height, zoom);
    $('level').classList.add('intro');
  }
  function endIntro() {
    if (!intro) return;
    intro = null;
    $('level').classList.remove('intro');
  }
  function moveIntro(now) {
    const t = now - intro.start, z = intro.zoom;
    if (t < CONFIG.panTime) {
      const left = 1 - ease(t / CONFIG.panTime);
      placeCamera((level.width - view.w / z) * left, (level.height - view.h / z) * left, z);
      return;
    }
    $('level').classList.remove('intro');
    const k = Math.min(1, (t - CONFIG.panTime) / CONFIG.zoomOutTime);
    placeCamera(0, 0, z + (fillZoom() - z) * ease(k));
    if (k === 1) endIntro();
  }

  // ---------- Drawing ----------
  function trace(shape) {
    pen.beginPath();
    for (const [x, y] of shape) pen.lineTo(x, y);
    pen.closePath();
  }
  // Round a picture that is smaller than the view: its own colours, blurred by stretching a tiny copy.
  const haze = document.createElement('canvas');
  function mixHaze() {
    haze.width = 12; haze.height = 8;
    const tiny = haze.getContext('2d');
    tiny.imageSmoothingQuality = 'high';
    tiny.drawImage(picture, 0, 0, 12, 8);
    tiny.fillStyle = 'rgba(255,248,240,.45)';
    tiny.fillRect(0, 0, 12, 8);
  }
  function draw(now) {
    const { x, y, zoom } = camera, d = view.dpr, set = (s) => pen.setTransform(s, 0, 0, s, 0, 0);
    set(d);
    pen.imageSmoothingQuality = 'high';
    if (x < 0 || y < 0) pen.drawImage(haze, 0.5, 0.5, 11, 7, 0, 0, view.w, view.h);
    const px = Math.max(0, x), py = Math.max(0, y);
    const sw = Math.min(level.width - px, view.w / zoom), sh = Math.min(level.height - py, view.h / zoom);
    pen.drawImage(picture, px, py, sw, sh, (px - x) * zoom, (py - y) * zoom, sw * zoom, sh * zoom);

    const world = () => pen.setTransform(d * zoom, 0, 0, d * zoom, -x * d * zoom, -y * d * zoom);
    world();
    const moving = new Set(pops.map((p) => p.thing.id));
    pen.fillStyle = 'rgba(70,70,70,.74)';
    for (const o of level.objects) if (found.includes(o.id) && !moving.has(o.id)) { trace(o.shape); pen.fill(); }
    // A thing just found jumps out of the picture, then settles back greyed.
    for (const { thing, start } of pops) {
      const t = clamp((now - start) / CONFIG.popTime, 0, 1);
      const [cx, cy] = centre(thing.shape), s = 1 + (CONFIG.popScale - 1) * Math.sin(Math.PI * t);
      pen.save();
      pen.translate(cx, cy); pen.scale(s, s); pen.translate(-cx, -cy);
      trace(thing.shape);
      pen.lineJoin = 'round';
      pen.lineWidth = 8 / zoom / s; pen.strokeStyle = `rgba(255,255,255,${1 - t})`; pen.stroke();
      pen.save(); pen.clip(); pen.drawImage(picture, 0, 0); pen.restore();
      pen.fillStyle = `rgba(70,70,70,${0.74 * t})`; pen.fill();
      pen.restore();
    }
    pops = pops.filter((p) => now - p.start < CONFIG.popTime);

    set(d);
    for (const ring of rings) {
      const t = clamp((now - ring.start) / CONFIG.ringTime, 0, 1), grow = 1 - (1 - t) ** 3;
      pen.beginPath();
      pen.arc((ring.x - x) * zoom, (ring.y - y) * zoom, CONFIG.ringSize * (0.35 + 0.65 * grow), 0, 7);
      pen.fillStyle = `rgba(166,26,219,${0.4 * (1 - t * t)})`; pen.fill();
      pen.lineWidth = 3; pen.strokeStyle = `rgba(255,255,255,${0.9 * (1 - t * t)})`; pen.stroke();
    }
    rings = rings.filter((r) => now - r.start < CONFIG.ringTime);
  }

  let before = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const steps = Math.min(4, (now - before) / (1000 / 60)), gap = now - before;
    before = now;
    if (!level || !picture || !view.w) return;
    if (intro) moveIntro(now);
    if (fit) moveFit(now);
    if (glide) {
      placeCamera(camera.x - (glide.x * gap) / camera.zoom, camera.y - (glide.y * gap) / camera.zoom, camera.zoom);
      glide.x *= CONFIG.glide ** steps; glide.y *= CONFIG.glide ** steps;
      if (Math.hypot(glide.x, glide.y) < 0.02) glide = null;
    }
    if (dirty || pops.length || rings.length) { dirty = pops.length + rings.length > 0; draw(now); }
  }

  // ---------- Screens ----------
  function pause(on) {
    paused = on;
    $('pause').hidden = !on;
    if (on) { glide = null; tapping = false; fingers.clear(); }
  }

  async function openLevel(next, fresh = false) {
    clearTimeout(winTimer);
    pause(false);
    level = next; picture = null; won = false;
    pops = []; rings = []; glide = null; intro = null; fit = null;
    fingers.clear();
    // A scene left half done carries on; a finished one starts again.
    const kept = fresh ? [] : saved.found[level.id] || [];
    found = kept.filter((id) => level.objects.some((o) => o.id === id));
    if (fresh) delete saved.found[level.id];
    $('home').hidden = true;
    $('level').hidden = false;
    $('level').className = 'screen intro';
    $('complete').hidden = true;
    canvas.setAttribute('aria-label', `${level.title}. Find the things in the list.`);
    map.querySelector('img').src = level.thumb;
    map.style.aspectRatio = `${level.width} / ${level.height}`;
    fillItems();
    showCount();
    view.w = 0;
    resize();
    pen.clearRect(0, 0, canvas.width, canvas.height);
    const img = new Image();
    img.src = level.image;
    try { await img.decode(); } catch { /* drawn once it loads */ }
    if (level !== next) return;
    picture = img;
    mixHaze();
    startIntro();
  }

  function goHome() {
    clearTimeout(winTimer);
    pause(false);
    const from = level;
    level = null; picture = null;
    $('level').hidden = true;
    $('home').hidden = false;
    fillScenes();
    if (from) {
      // Come back to the scene you left, or to the next one if you finished it.
      const i = LEVELS.indexOf(from);
      showScene(LEVELS[won ? Math.min(i + 1, LEVELS.length - 1) : i], 'instant');
    }
  }
  function showScene(l, behavior) {
    $('scenes').children[LEVELS.indexOf(l)].scrollIntoView({ block: 'start', behavior });
  }
  function fillScenes() {
    const list = $('scenes');
    if (!list.children.length) {
      list.append(...LEVELS.map((l) => {
        const button = document.createElement('button'), img = new Image(), name = document.createElement('span');
        button.className = 'scene';
        img.src = l.thumb;
        img.alt = '';
        name.textContent = l.title;
        button.append(img, name);
        button.addEventListener('click', () => openLevel(l));
        return button;
      }));
    }
    LEVELS.forEach((l, i) => {
      const started = saved.found[l.id]?.length;
      list.children[i].classList.toggle('done', saved.done.includes(l.id));
      list.children[i].querySelector('span').textContent = started ? `${l.title} · ${started} of ${l.objects.length}` : l.title;
    });
  }

  $('play-button').addEventListener('click', () => showScene(LEVELS.find((l) => !saved.done.includes(l.id)) || LEVELS[0], 'smooth'));
  $('pause-button').addEventListener('click', () => { if (!won) pause(true); });
  $('resume-button').addEventListener('click', () => pause(false));
  // pointerup, not click: the touch guard cancels touches outside buttons and lists, and then no click comes.
  $('pause').addEventListener('pointerup', (e) => { if (e.target === $('pause')) pause(false); });
  $('home-button').addEventListener('click', goHome);
  // The club gives the game a way out. On the web there is nothing to leave to, so no button.
  for (const b of document.querySelectorAll('.leave')) {
    b.hidden = !window.__twExit;
    b.addEventListener('click', () => window.__twExit());
  }
  $('next-button').addEventListener('click', () => {
    const next = LEVELS[LEVELS.indexOf(level) + 1];
    if (next) openLevel(next); else goHome();
  });
  for (const b of document.querySelectorAll('.mute')) {
    b.addEventListener('click', () => { saved.muted = !saved.muted; save(); showMute(); sound.apply(); });
  }
  addEventListener('resize', resize);
  addEventListener('orientationchange', resize);

  // Read by the tests. Shows no interface.
  window.__game = {
    state: () => ({
      screen: level ? 'level' : 'home', level: level?.id, found: found.slice(), total: level?.objects.length,
      ready: Boolean(picture) && !intro, paused, camera: { ...camera }, view: { ...view },
      minZoom: level && minZoom(), fillZoom: level && fillZoom(), maxZoom: level && maxZoom(), saved: structuredClone(saved), sound: sound.state,
    }),
    get score() { return found.length; },
    get over() { return won; },
    restart: () => level && openLevel(level, true),
    look: (x, y, zoom) => { endIntro(); glide = null; fit = null; placeCamera(x - view.w / zoom / 2, y - view.h / zoom / 2, zoom); },
    CONFIG,
  };

  showMute();
  fillScenes();
  const start = testLevel && LEVELS.find((l) => Number(l.id) === Number(testLevel));
  if (start) openLevel(start);
  requestAnimationFrame(frame);
})();
