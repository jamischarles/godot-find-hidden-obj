// Shared by the tests: a small file server, a touch-screen page at the club's phone size, and aiming.
const fs = require('fs'), http = require('http'), path = require('path');
const { chromium } = require('../../gameplay-labs/node_modules/playwright');

const ROOT = path.join(__dirname, '../game'), OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const scope = {};
new Function('window', fs.readFileSync(path.join(ROOT, 'levels.js'), 'utf8'))(scope);
const LEVELS = scope.MM_LEVELS;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2' };

function serve() {
  return new Promise((done) => {
    const server = http.createServer((req, res) => {
      const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
      if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    }).listen(0, '127.0.0.1', () => { server.unref(); done(`http://127.0.0.1:${server.address().port}/`); });
  });
}

const PHONE = { width: 750, height: 380 };
async function open(query = '', { insets, ...viewport } = PHONE) {
  const url = await serve();
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('requestfailed', (r) => errors.push(`failed: ${r.url()}`));
  if (insets) await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.goto(url + query);
  return { browser, context, page, url, errors };
}

function inside(shape, x, y) {
  let hit = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [ax, ay] = shape[j], [bx, by] = shape[i];
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}
function edge(shape, x, y) {
  let best = Infinity;
  shape.forEach(([ax, ay], i) => {
    const [bx, by] = shape[(i + 1) % shape.length], dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  });
  return best;
}
const box = (s) => ({
  l: Math.min(...s.map((p) => p[0])), r: Math.max(...s.map((p) => p[0])),
  t: Math.min(...s.map((p) => p[1])), b: Math.max(...s.map((p) => p[1])),
});
/** Where a person would aim: the middle of the thickest part of the shape. */
function aim(object) {
  const { l, r, t, b } = box(object.shape);
  let best = { d: -1 };
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
    const x = l + ((r - l) * i) / 40, y = t + ((b - t) * j) / 40;
    if (inside(object.shape, x, y)) { const d = edge(object.shape, x, y); if (d > best.d) best = { x, y, d }; }
  }
  return best;
}
/** What an iPhone reports around the notch and the home bar, so the page lays itself out as it does there. */
const IPHONE = { width: 874, height: 402, insets: { left: 62, right: 62, bottom: 20 } };

/** Bring an object into view, then tap it with a real touch. */
async function tapObject(page, object, zoom) {
  const p = aim(object);
  const spot = await page.evaluate(({ x, y, zoom }) => {
    const g = window.__game;
    g.look(x, y, zoom || g.state().fillZoom);
    const c = g.state().camera, r = document.getElementById('view').getBoundingClientRect();
    return { x: r.left + (x - c.x) * c.zoom, y: r.top + (y - c.y) * c.zoom };
  }, { ...p, zoom });
  await page.touchscreen.tap(spot.x, spot.y);
  return spot;
}
module.exports = { open, serve, tapObject, aim, inside, edge, box, LEVELS, OUT, ROOT, PHONE, IPHONE };
