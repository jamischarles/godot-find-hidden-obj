// Static checks on the level data: no browser. Fails on anything that would make a thing unfindable or unfair.
const fs = require('fs'), path = require('path');
const { LEVELS, ROOT, inside, edge, box, aim } = require('./lib');

// The smallest club phone view: 700x370 less the strip and the list.
const VIEW = { w: 700 - 56 - 96, h: 370 };
const TAP_RADIUS = 56, MIN_TAP = 20;
let bad = 0;
const fail = (text) => { bad++; console.log('FAIL', text); };
const area = (s) => Math.abs(s.reduce((sum, [x, y], i) => {
  const [nx, ny] = s[(i + 1) % s.length]; return sum + x * ny - nx * y;
}, 0) / 2);
const reachTo = (s, x, y) => (inside(s, x, y) ? 0 : edge(s, x, y));
const winner = (objects, x, y, reach) => objects
  .map((o) => ({ o, d: reachTo(o.shape, x, y) })).filter((h) => h.d <= reach)
  .sort((a, b) => a.d - b.d || area(a.o.shape) - area(b.o.shape))[0]?.o;

if (LEVELS.length !== 10) fail(`expected 10 scenes, got ${LEVELS.length}`);
const total = LEVELS.reduce((n, l) => n + l.objects.length, 0);
if (total !== 136) fail(`expected 136 things, got ${total}`);

for (const l of LEVELS) {
  const zoom = Math.max(VIEW.w / l.width, VIEW.h / l.height), reach = Math.max(TAP_RADIUS, MIN_TAP / zoom);
  let smallest = { size: Infinity }, stolen = [];
  for (const file of [l.image, l.thumb, ...l.objects.map((o) => o.picture)]) {
    if (!fs.existsSync(path.join(ROOT, file))) fail(`${l.title}: missing ${file}`);
  }
  if (new Set(l.objects.map((o) => o.id)).size !== l.objects.length) fail(`${l.title}: repeated id`);
  for (const o of l.objects) {
    const b = box(o.shape);
    if (b.l < -5 || b.t < -5 || b.r > l.width + 5 || b.b > l.height + 5) {
      fail(`${l.title} / ${o.name}: shape leaves the picture (${[b.l, b.t, b.r, b.b].map(Math.round)} in ${l.width}x${l.height})`);
    }
    const p = aim(o), size = Math.min(b.r - b.l, b.b - b.t) * zoom;
    if (size < smallest.size) smallest = { size, name: o.name };
    const got = winner(l.objects, p.x, p.y, reach);
    if (got !== o) fail(`${l.title} / ${o.name}: a tap on its middle finds ${got?.name}`);
    // How much of it answers to something else while both are unfound?
    let own = 0, all = 0;
    for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
      const x = b.l + ((b.r - b.l) * i) / 20, y = b.t + ((b.b - b.t) * j) / 20;
      if (!inside(o.shape, x, y)) continue;
      all++; if (winner(l.objects, x, y, reach) === o) own++;
    }
    if (own / all < 0.95) stolen.push(`${o.name} ${Math.round((100 * own) / all)}%`);
    if (own / all < 0.6) fail(`${l.title} / ${o.name}: only ${Math.round((100 * own) / all)}% of it finds it`);
  }
  // How much of the picture finds something: a high number means blind tapping wins.
  let hits = 0;
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) {
    if (winner(l.objects, ((i + 0.5) * l.width) / 60, ((j + 0.5) * l.height) / 60, reach)) hits++;
  }
  console.log(`${l.id} ${l.title.padEnd(15)} ${String(l.objects.length).padStart(2)} things | smallest at full view ${smallest.size.toFixed(0)}px (${smallest.name}) | blind tap hits ${((100 * hits) / 3600).toFixed(0)}%${stolen.length ? ` | shared: ${stolen.join(', ')}` : ''}`);
}
console.log(bad ? `lint: ${bad} FAILED` : 'lint: OK');
process.exit(bad ? 1 : 0);
