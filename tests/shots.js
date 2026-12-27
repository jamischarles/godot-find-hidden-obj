// Screenshots of every screen at phone size, to look at. Usage: node tests/shots.js [width height], or "iphone" for one with a notch
const { open, tapObject, OUT, LEVELS, IPHONE } = require('./lib.js');
(async () => {
  const [w, h] = process.argv.slice(2).map(Number);
  const size = process.argv[2] === 'iphone' ? IPHONE : w ? { width: w, height: h } : undefined;
  const { browser, page, url } = await open('', size);
  // As the club shows it, with a way out.
  await page.addInitScript(() => { window.__twExit = () => {}; });
  await page.goto(url);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/home.png` });
  await page.locator('#play-button').tap();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/scenes.png` });
  for (const level of LEVELS) {
    await page.goto(`${url}?level=${level.id}`);
    await page.waitForFunction(() => window.__game.state().ready);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/level-${level.id}.png` });
    await page.locator('#map').tap();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/whole-${level.id}.png` });
  }
  // A scene left half done: the scene list, then the same scene opened again.
  await page.goto(url);
  await page.$eval('.scene', (el) => el.click());
  await page.waitForFunction(() => window.__game.state().ready);
  for (const object of LEVELS[0].objects.slice(0, 4)) await tapObject(page, object);
  await page.locator('#pause-button').tap();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/pause.png` });
  await page.locator('#home-button').tap();
  await page.locator('#play-button').tap();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/left.png` });
  await page.locator('.scene').first().tap();
  await page.waitForFunction(() => window.__game.state().ready);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/again.png` });
  await page.goto(`${url}?level=1`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/intro.png` });
  await page.waitForFunction(() => window.__game.state().ready);
  for (const [i, object] of LEVELS[0].objects.entries()) {
    await tapObject(page, object);
    if (i === 2) { await page.waitForTimeout(180); await page.screenshot({ path: `${OUT}/found.png` }); }
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(2300);
  await page.screenshot({ path: `${OUT}/complete.png` });
  await browser.close();
})();
