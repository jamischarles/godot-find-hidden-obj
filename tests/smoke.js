// Everything around the finding: fingers, sound, saving, moving between scenes, and the page staying still.
const { open, tapObject, LEVELS, IPHONE } = require('./lib');

let bad = 0;
const check = (ok, text, extra = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', text, ok ? '' : extra); };
const state = (page) => page.evaluate(() => window.__game.state());
const ready = (page) => page.waitForFunction(() => window.__game.state().ready, null, { timeout: 20000 });
const wait = (page, ms) => page.waitForTimeout(ms);
const near = (a, b, by) => Math.abs(a - b) <= by;

/** Move real fingers along paths: [[from, to], ...]. */
async function drag(page, paths, { steps = 12, hold = 0, pause = 12 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const points = (t) => paths.map(([a, b], id) => ({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i / steps) });
    await wait(page, pause);
  }
  if (hold) await wait(page, hold);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function fingers() {
  const { browser, page, errors } = await open('?level=1');
  check((await state(page)).ready === false, 'the opening move plays');
  await ready(page);
  let s = await state(page);
  check(near(s.camera.zoom, s.fillZoom, 0.001), 'the opening move ends with the picture filling the view');

  await page.evaluate(() => window.__game.look(1000, 1000, 0.8));
  let a = await state(page);
  await drag(page, [[[400, 200], [300, 150]]], { hold: 150, steps: 50, pause: 4 });
  let b = await state(page);
  // The first 12 px decide whether it is a tap or a drag, so the picture may trail by that much and one step.
  check(near((b.camera.x - a.camera.x) * a.camera.zoom, 100, 14) && near((b.camera.y - a.camera.y) * a.camera.zoom, 50, 14),
    'a drag moves the picture with the finger', JSON.stringify([a.camera, b.camera]));
  check(b.found.length === 0, 'a drag finds nothing');
  await wait(page, 200);
  check(near((await state(page)).camera.x, b.camera.x, 0.5), 'the picture stays put after a held drag');

  await drag(page, [[[450, 200], [350, 200]]], { steps: 6, pause: 8 });
  a = await state(page); await wait(page, 400); b = await state(page);
  check(b.camera.x - a.camera.x > 10, 'a flick glides on', String(b.camera.x - a.camera.x));
  await wait(page, 1200);

  // Pinch away from the middle: the point between the fingers must stay between them.
  await page.evaluate(() => window.__game.look(1000, 1000, 0.4)); // the closest view here is 0.75
  a = await state(page);
  const left = await page.evaluate(() => document.getElementById('view').getBoundingClientRect().left);
  const mid = [450, 120], under = (c) => [c.x + (mid[0] - left) / c.zoom, c.y + mid[1] / c.zoom];
  await drag(page, [[[430, 120], [370, 120]], [[470, 120], [530, 120]]], { hold: 100 });
  b = await state(page);
  check(b.camera.zoom > a.camera.zoom * 1.5, 'a pinch zooms in', `${a.camera.zoom} to ${b.camera.zoom}`);
  const [p, q] = [under(a.camera), under(b.camera)];
  check(near(p[0], q[0], 12) && near(p[1], q[1], 12), 'a pinch zooms on the fingers', JSON.stringify([p, q]));
  check(b.found.length === 0, 'a pinch finds nothing');
  await drag(page, [[[300, 120], [440, 120]], [[600, 120], [460, 120]]], { hold: 100 });
  b = await state(page);
  check(b.camera.zoom >= b.minZoom - 1e-6, 'a pinch out stops at the whole picture');

  // Things found as fast as someone can tap.
  await page.evaluate(() => window.__game.restart());
  await ready(page);
  for (const o of LEVELS[0].objects.slice(0, 5)) await tapObject(page, o);
  await wait(page, 1600);
  const list = await page.$$eval('#items li', (all) => all.map((li) => [li.dataset.id, li.className, li.offsetHeight]));
  check(list.length === 12 && list.slice(-5).every((r) => r[1].includes('away')) && list.slice(0, 7).every((r) => !r[1]),
    'five quick finds all move to the end of the list', JSON.stringify(list));
  check(list.every((r) => r[2] > 70), 'no list row stays squashed');
  await page.evaluate(() => window.__game.restart());
  await ready(page);
  check((await state(page)).found.length === 0, 'restart starts the scene again');
  await wait(page, 8000);
  s = await state(page);
  check(s.ready && s.found.length === 0, 'waiting does nothing bad');
  check(!errors.length, 'no errors (fingers)', errors.join('; '));
  await browser.close();
}

async function progress() {
  const { browser, page, errors, url } = await open();
  const still = () => page.evaluate(() => [scrollX, scrollY, visualViewport.scale, String(getSelection())].join());
  await page.touchscreen.tap(...await middle(page, '#play-button'));
  await wait(page, 1200);
  const top = await page.$eval('.scene', (el) => { const r = el.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  check(top[0] >= 0 && top[1] <= top[2], 'Play brings the first scene fully into view', JSON.stringify(top));
  for (const [width, height] of [[667, 375], [750, 380], [852, 393], [932, 430]]) {
    await page.setViewportSize({ width, height });
    await page.$eval('.scene', (el) => el.scrollIntoView());
    const peek = await page.$$eval('.scene', (all) => innerHeight - all[2].getBoundingClientRect().top);
    check(peek >= 25, `a third scene peeks in at ${width}x${height}`, String(peek));
  }
  await page.setViewportSize({ width: 750, height: 380 });
  await page.$eval('.scene', (el) => el.scrollIntoView());
  await page.touchscreen.tap(...await middle(page, '.scene'));
  await ready(page);
  check((await state(page)).level === '01', 'tapping a scene opens it');
  // Tapping a list picture answers at once and looks different the whole time it moves.
  await page.touchscreen.tap(...await middle(page, '#items li'));
  const moves = await page.$eval('#items li img', (img) => {
    const [a] = img.getAnimations();
    if (!a) return [];
    a.pause();
    const rest = img.offsetWidth;
    const seen = [40, 96, 144, 240, 336, 400].map((t) => { a.currentTime = t; return img.getBoundingClientRect().width / rest; });
    a.finish();
    return seen;
  });
  check(moves.length === 6 && moves.every((m) => m > 1.03), 'a tapped list picture visibly moves', JSON.stringify(moves));
  const [one, two] = LEVELS[0].objects;
  await tapObject(page, one); await tapObject(page, two);
  await wait(page, 200);
  check((await state(page)).sound === 'running', 'sound is on after a tap');

  await page.touchscreen.tap(...await middle(page, '#pause-button'));
  await wait(page, 100);
  check((await state(page)).paused, 'the pause button pauses');
  const small = await page.$$eval('#pause-button, #pause button:not([hidden])', (all) => all  // layout size: a pressed button is drawn smaller
    .filter((b) => b.offsetWidth < 44 || b.offsetHeight < 44).length);
  check(!small, 'buttons are at least 44 px');
  check(await page.$$eval('.leave', (all) => all.every((b) => b.hidden)), 'no Exit on the web, where there is nothing to leave to');
  await page.touchscreen.tap(...await middle(page, '#pause .mute'));
  await wait(page, 100);
  check((await state(page)).saved.muted === true, 'the sound button mutes');
  await page.touchscreen.tap(...await middle(page, '#resume-button'));
  await wait(page, 100);
  check(!(await state(page)).paused, 'Resume carries on');
  await page.touchscreen.tap(...await middle(page, '#pause-button'));
  await wait(page, 100);
  await page.touchscreen.tap(...await page.$eval('#pause', (p) => { const r = p.getBoundingClientRect(); return [r.x + r.width / 2, r.bottom - 12]; }));
  await wait(page, 100);
  const after = await state(page);
  check(!after.paused && after.found.length === 2, 'a tap beside the pause card carries on and finds nothing', JSON.stringify(after.found));
  const count = () => page.$eval('#count', (el) => el.innerText.replace(/\s+/g, ' '));
  const ticks = () => page.$$eval('#items li.found', (all) => all.length);
  check(await count() === '2 of 12' && await ticks() === 2, 'the count and the list show what is found');
  await page.reload();
  let s = await state(page);
  check(s.screen === 'home' && s.saved.muted, 'mute survives a reload');
  await page.$eval('.scene', (el) => el.click());
  await ready(page);
  check((await state(page)).found.length === 0 && await count() === '0 of 12' && await ticks() === 0, 'a scene left by closing the game starts again');
  await tapObject(page, one);
  check((await state(page)).found.length === 1, 'the same thing can be found again');
  check(await page.$eval('#level .mute', (b) => b.getAttribute('aria-pressed')) === 'false', 'the sound button shows muted');
  await page.touchscreen.tap(...await middle(page, '#pause-button'));
  await wait(page, 100);
  await page.touchscreen.tap(...await middle(page, '#home-button'));
  await wait(page, 200);
  check((await state(page)).screen === 'home' && !(await state(page)).paused, 'Scenes on the pause card goes home');
  check(await page.$eval('.scene span', (el) => el.textContent) === 'Museum', 'the scene list shows only the title');
  await page.$eval('.scene', (el) => el.click());
  await ready(page);
  check((await state(page)).found.length === 0 && await count() === '0 of 12' && await ticks() === 0, 'a scene left through Scenes starts again');
  // A save from an older version, with a half-done scene in it.
  await page.evaluate(() => localStorage.setItem('matchy-match:v1', JSON.stringify({ done: ['03'], found: { '01': ['x', 'y'] }, muted: true })));
  await page.reload();
  s = await state(page);
  check(s.saved.done.join() === '03' && s.saved.muted && !s.saved.found, 'an older save keeps its ticks and mute');

  // The original's Next button broke after scene 9.
  await page.evaluate(() => document.querySelectorAll('.scene')[8].click());
  for (const id of [8, 9]) {
    await ready(page);
    check((await state(page)).level === LEVELS[id].id, `scene ${id + 1} opens`);
    for (const o of LEVELS[id].objects) await tapObject(page, o);
    await page.waitForSelector('#complete:not([hidden])', { timeout: 5000 });
    await wait(page, 600);
    check(await page.$eval('#next-button', (b) => b.textContent) === (id === 9 ? 'Home' : 'Next'), `scene ${id + 1} offers the right button`);
    await page.touchscreen.tap(...await middle(page, '#next-button'));
    await wait(page, 300);
  }
  s = await state(page);
  check(s.screen === 'home' && s.saved.done.join() === '03,09,10', 'after the last scene the game goes home');
  await page.reload();
  check(await page.$$eval('.scene.done', (all) => all.length) === 3, 'finished scenes keep their tick after a reload');
  await page.evaluate(() => document.querySelectorAll('.scene')[9].click());
  await ready(page);
  check((await state(page)).found.length === 0, 'a finished scene can be played again');
  check(await still() === '0,0,1,', 'the page never scrolled, zoomed or selected', await still());

  const css = await page.evaluate(() => { const c = getComputedStyle(document.body); return [c.userSelect, getComputedStyle(document.documentElement).touchAction]; });
  check(css.join() === 'none,none', 'iPhones cannot select or zoom', css.join());
  check(!errors.length, 'no errors (progress)', errors.join('; '));
  await browser.close();
}
async function middle(page, selector) {
  const r = await (await page.$(selector)).boundingBox();
  return [r.x + r.width / 2, r.y + r.height / 2];
}

/** An iPhone with a notch: nothing cut off, nothing wasted, and a way to see the whole picture. */
async function notch() {
  const { browser, page, errors, url } = await open('', IPHONE);
  const { width, height, insets } = IPHONE;
  for (const id of ['1', '2', '3', '5']) {
    await page.goto(`${url}?level=${id}`);
    await ready(page);
    let s = await state(page);
    const seen = await page.evaluate(() => {
      const box = (el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom }; };
      return { strip: box(document.querySelector('.strip')), view: box(document.getElementById('view')), rail: box(document.querySelector('.rail')),
        controls: [...document.querySelectorAll('#pause-button, .count, #map')].map(box) };
    });
    check(seen.strip.left === 0 && near(seen.strip.right, seen.view.left, 0.5) && near(seen.view.right, seen.rail.left, 0.5) && near(seen.rail.right, width, 0.5),
      `scene ${id} runs from edge to edge`, JSON.stringify(seen));
    check(seen.strip.right <= insets.left + 0.5 && seen.rail.right - seen.rail.left <= 100, `scene ${id}'s rails are thin`, JSON.stringify([seen.strip, seen.rail]));
    // The strip shares its column with the camera, which sits in the middle of the short side: keep that part empty.
    const camera = { top: height * 0.31, bottom: height * 0.69 };
    check(seen.controls.every((r) => r.left >= 0 && r.right <= seen.strip.right && r.top >= 0 && r.bottom <= height - insets.bottom + 0.5 && (r.bottom <= camera.top || r.top >= camera.bottom))
      && seen.controls.every((r, i, all) => !i || r.top >= all[i - 1].bottom), `scene ${id} keeps its controls clear of the notch and of each other`, JSON.stringify(seen.controls));
    // At rest, and after a scroll to anywhere, the list shows whole things only.
    for (const at of [0, 130, 9999]) {
      await page.$eval('#items', (el, top) => { el.scrollTop = top; }, at);
      await wait(page, 500);
      const cut = await page.$eval('#items', (el) => {
        const box = el.getBoundingClientRect();
        return [...el.children].map((li) => li.getBoundingClientRect())
          .filter((r) => (r.top < box.top - 1 && r.bottom > box.top + 1) || (r.top < box.bottom - 1 && r.bottom > box.bottom + 1)).length;
      });
      check(cut === 0, `scene ${id}'s list shows whole things at ${at}`, String(cut));
    }
    await page.touchscreen.tap(...await middle(page, '#map'));
    await wait(page, 600);
    s = await state(page);
    check(near(s.camera.zoom, s.minZoom, 0.001) && s.view.w / s.camera.zoom >= LEVELS[id - 1].width - 1 && s.view.h / s.camera.zoom >= LEVELS[id - 1].height - 1,
      `the little map shows the whole of scene ${id}`, JSON.stringify(s.camera));
    await tapObject(page, LEVELS[id - 1].objects[0], s.minZoom);
    check((await state(page)).found.length === 1, `things can be found in the whole view of scene ${id}`);
    await page.touchscreen.tap(...await middle(page, '#map'));
    await wait(page, 600);
    s = await state(page);
    check(near(s.camera.zoom, s.fillZoom, 0.001), `the little map zooms back into scene ${id}`);
  }
  check(!errors.length, 'no errors (notch)', errors.join('; '));
  await browser.close();
}

/** Held the other way round, the camera is on the right, and so is the strip. */
async function flipped() {
  const { browser, page, errors } = await open('?level=2', { ...IPHONE, insets: { left: 0, right: 62, bottom: 20 } });
  await ready(page);
  const [strip, view, rail] = await page.evaluate(() => ['.strip', '#view', '.rail'].map((q) => { const { left, right } = document.querySelector(q).getBoundingClientRect(); return [left, right]; }));
  check(rail[0] === 0 && near(rail[1], view[0], 0.5) && near(view[1], strip[0], 0.5) && near(strip[1], IPHONE.width, 0.5), 'the strip follows the camera to the right', JSON.stringify([strip, view, rail]));
  await tapObject(page, LEVELS[1].objects[0]);
  check((await state(page)).found.length === 1, 'things can be found with the strip on the right');
  check(!errors.length, 'no errors (flipped)', errors.join('; '));
  await browser.close();
}

/** In the club, the game offers its own way out: on the cover and on the pause card. */
async function leaving() {
  const { browser, page, url, errors } = await open();
  await page.addInitScript(() => { window.left = 0; window.__twExit = () => { window.left++; }; });
  await page.goto(url);
  await page.touchscreen.tap(...await middle(page, '.cover .leave'));
  await wait(page, 100);
  check(await page.evaluate(() => window.left) === 1, 'Exit on the cover leaves the game');
  await page.goto(`${url}?level=1`);
  await ready(page);
  await page.touchscreen.tap(...await middle(page, '#pause-button'));
  await wait(page, 100);
  await page.touchscreen.tap(...await middle(page, '#pause .leave'));
  await wait(page, 100);
  check(await page.evaluate(() => window.left) === 1, 'Exit on the pause card leaves the game');
  check(!errors.length, 'no errors (leaving)', errors.join('; '));
  await browser.close();
}

async function turned() {
  // The club checks that a game starts in portrait, and a phone can be turned while playing.
  const { browser, page, errors } = await open('?level=2', { width: 393, height: 852 });
  await ready(page);
  await tapObject(page, LEVELS[1].objects[0]);
  await page.setViewportSize({ width: 750, height: 380 });
  await wait(page, 300);
  await tapObject(page, LEVELS[1].objects[1]);
  const s = await state(page);
  check(s.found.length === 2 && s.view.h === 380, 'turning the phone keeps the game working', JSON.stringify(s.view));
  check(!errors.length, 'no errors (turned)', errors.join('; '));
  await browser.close();
}

(async () => {
  await Promise.all([fingers(), progress(), turned(), notch(), flipped(), leaving()].map((p) => p.catch((e) => check(false, 'the test itself ran', e.message))));
  console.log(bad ? `smoke: ${bad} FAILED` : 'smoke: OK');
  process.exit(bad ? 1 : 0);
})();
