// Finds every thing in every scene with real touches, at several screen sizes.
// Each tap must find exactly the thing it aimed at, and the scene must end in "Level complete".
const { open, tapObject, LEVELS } = require('./lib');

const SIZES = [
  { width: 700, height: 370 }, // small phone in the club, beside its Close column
  { width: 852, height: 393 }, // whole screen
  { width: 1180, height: 820 }, // tablet
];

async function scene(level, viewport) {
  const { browser, page, errors } = await open(`?level=${level.id}`, viewport), bad = [];
  try {
    await page.waitForFunction(() => window.__game.state().ready, null, { timeout: 20000 });
    for (const [i, object] of level.objects.entries()) {
      await tapObject(page, object);
      const found = await page.evaluate(() => window.__game.state().found);
      if (found.length !== i + 1 || found[i] !== object.id) {
        bad.push(`${object.name}: found ${found[i] || 'nothing'}`);
        break;
      }
    }
    if (!bad.length) await page.waitForSelector('#complete:not([hidden])', { timeout: 5000 }).catch(() => bad.push('no "Level complete"'));
    bad.push(...errors);
  } catch (e) { bad.push(e.message.split('\n')[0]); }
  await browser.close();
  return bad;
}

(async () => {
  let failed = 0, taps = 0;
  const jobs = SIZES.flatMap((v) => LEVELS.map((l) => ({ v, l })));
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let job; (job = jobs.shift());) {
      const bad = await scene(job.l, job.v);
      taps += job.l.objects.length;
      if (bad.length) { failed++; console.log('FAIL', `${job.v.width}x${job.v.height}`, job.l.title, bad.slice(0, 3)); }
    }
  }));
  console.log(failed ? `solve: ${failed} scenes FAILED` : `solve: OK, ${taps} things found at ${SIZES.length} screen sizes`);
  process.exit(failed ? 1 : 0);
})();
