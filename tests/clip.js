// Records a short clip of real play for the handoff: tests/out/clip.mp4.
//   node tests/clip.js
// The factory's clip.ts caps width at 480, which is too small for a landscape game, so this one records its own.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { serve, tapObject, LEVELS, OUT } = require('./lib');
const { chromium } = require('../../gameplay-labs/node_modules/playwright');

(async () => {
  const size = { width: 960, height: 486 };
  const url = await serve(), raw = path.join(OUT, 'clip-raw');
  fs.rmSync(raw, { recursive: true, force: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, recordVideo: { dir: raw, size } });
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForTimeout(1200);
  await page.tap('#play-button');
  await page.waitForTimeout(1200);
  await page.locator('.scene').first().tap();
  await page.waitForFunction(() => window.__game.state().ready);
  await page.waitForTimeout(1000);
  const objects = LEVELS[0].objects;
  for (const [i, object] of objects.entries()) {
    await tapObject(page, object);
    await page.waitForTimeout(i < 4 ? 1300 : 550);
  }
  await page.waitForTimeout(2500);
  const video = page.video();
  await context.close();
  await browser.close();
  const out = path.join(OUT, 'clip.mp4');
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-y', '-loglevel', 'error', '-i', await video.path(), '-an', '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p', '-crf', '26', '-movflags', '+faststart', out]);
  fs.rmSync(raw, { recursive: true, force: true });
  console.log(`clip: ${out} ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
})().catch((e) => { console.error(e); process.exit(1); });
