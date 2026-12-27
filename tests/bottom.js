// The end of the scene list, scrolled all the way down. Usage: node tests/bottom.js
const { open, OUT, IPHONE } = require('./lib.js');
(async () => {
  const { browser, page, url } = await open('', IPHONE);
  await page.goto(url);
  await page.locator('#play-button').tap();
  await page.waitForTimeout(900);
  await page.$eval('#home', (el) => { el.style.scrollBehavior = 'auto'; el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(500);
  const gap = await page.evaluate(() => innerHeight - [...document.querySelectorAll('.scene')].pop().getBoundingClientRect().bottom);
  console.log('space under the last scene:', Math.round(gap));
  await page.screenshot({ path: `${OUT}/${process.argv[2] || 'bottom'}.png` });
  await browser.close();
})();
