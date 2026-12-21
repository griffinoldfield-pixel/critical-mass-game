window.CM_RELEASE && window.CM_RELEASE.check('5f25d1be94', 'src/art.js');
/* Original isometric geometry. Coordinates are floor tiles, with heights in world pixels. */
const ISO_X = 77, ISO_Y = 37;
const PALETTE = {
  white: ['#f5f6f0', '#aeb8af', '#ccd3cb', '#79867c'],
  light: ['#e0e6dd', '#98a69c', '#b7c3b8', '#728078'],
  dark: ['#56645a', '#333f37', '#465348', '#344139'],
  base: ['#d3dcd0', '#a1aea1', '#b5c1b4', '#89988a'],
  metal: ['#a9b8ad', '#66776b', '#8b9e90', '#5f7064'],
  black: ['#39483f', '#202d26', '#2f3d34', '#29362e'],
  copper: ['#c68455', '#885539', '#a46744', '#744e37'],
  lime: ['#d8f394', '#8bac54', '#b0ce6b', '#718e47'],
  teal: ['#a0ded0', '#528e82', '#76b8ae', '#477d73'],
  amber: ['#ffc398', '#b46a4a', '#dd8b63', '#9c603f'],
  purple: ['#e6c6f4', '#9471ad', '#be9ad5', '#826099'],
  blue: ['#b1e7f3', '#518e9c', '#79bbc9', '#457787']
};
function floorPoint(x, y, z = 0) { return [(x - y) * ISO_X, (x + y) * ISO_Y - z]; }
/* The electrical network drawn under the machines (2.4). Visual only: it
   changes nothing in the simulation. Every machine that makes, stores, sells
   or uses electricity is joined by a spanning tree: each machine is wired to
   the nearest part of the network already built, so there are no loops and
   no wire between every pair, and storage banks and exchanges, as hubs, are
   preferred. Each link runs along the tile axes with a single bend, bending
   whichever way leaves more of it in sight. The starting three keep
   their original hand-laid cable while they stand where they started. */
const starterCable = [[.5, 1.23], [.5, .48], [-.5, .48], [-.5, -.48], [.5, -.48], [.5, .16], [2.5, .16], [2.5, -.48]];
const CABLE_HUBS = ['battery', 'storage', 'exchange'];
function wired(type) {
  const spec = MACHINES[type];
  return !!spec && (['manual', 'auto', 'battery', 'storage', 'exchange', 'isotope', 'intake', 'fuelproc', 'fabricator', 'tokamak', 'fusionplant'].includes(type) ||
    isReactor(type) || isTower(type) || spec.kind === 'renewable');
}
function cableNetwork(buildings) {
  const nodes = buildings.filter(b => wired(b.type)), n = nodes.length;
  const starters = STARTERS.map(o => buildings.find(b => b.id === o.id && b.type === o.type));
  const original = starters.every((b, i) => b && b.x === STARTERS[i].x && b.y === STARTERS[i].y);
  const cables = original ? [starterCable.map(p => p.slice())] : [];
  if (n < 2) return cables;
  const centre = b => [b.x + MACHINES[b.type].size / 2, b.y + MACHINES[b.type].size / 2];
  const centres = nodes.map(centre), hub = nodes.map(b => CABLE_HUBS.includes(b.type));
  const map = occupied(buildings);
  // How badly a straight run from p to q is hidden: tiles of other machines
  // it passes under count double, and a tile with any machine standing just
  // in front of it on screen (further along x or y) counts once, because
  // the machine's body covers it.
  const hidden = (p, q, skip1, skip2) => {
    let count = 0;
    const steps = Math.ceil(Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]));
    for (let i = 1; i < steps; i++) {
      const f = i / steps, x = Math.floor(p[0] + (q[0] - p[0]) * f), y = Math.floor(p[1] + (q[1] - p[1]) * f);
      const id = map.get(tileKey(x, y));
      if (id === skip1 || id === skip2) continue;
      if (id !== undefined) { count += 2; continue; }
      const ahead = [map.get(tileKey(x + 1, y)), map.get(tileKey(x, y + 1)), map.get(tileKey(x + 1, y + 1))];
      if (ahead.some(other => other !== undefined)) count++;
    }
    return count;
  };
  const route = (i, j) => {
    const a = centres[i], b = centres[j];
    if (Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9) return [a.slice(), b.slice()];
    const across = [b[0], a[1]], down = [a[0], b[1]], ia = nodes[i].id, ib = nodes[j].id;
    const first = hidden(a, across, ia, ib) + hidden(across, b, ia, ib), second = hidden(a, down, ia, ib) + hidden(down, b, ia, ib);
    return [a.slice(), first <= second ? across : down, b.slice()];
  };
  const inTree = new Uint8Array(n), best = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1);
  const weight = (i, j) => Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]) * (hub[i] || hub[j] ? .7 : 1);
  const join = i => {
    inTree[i] = 1;
    for (let j = 0; j < n; j++) if (!inTree[j]) { const w = weight(i, j); if (w < best[j]) { best[j] = w; from[j] = i; } }
  };
  if (original) for (const b of starters) join(nodes.indexOf(b));
  else join(0);
  for (;;) {
    let next = -1;
    for (let j = 0; j < n; j++) if (!inTree[j] && (next < 0 || best[j] < best[next])) next = j;
    if (next < 0) break;
    // Each run goes the way the electricity does (2.9.2): out of a machine
    // that makes it, into one that uses it. The same bend either way round.
    const run = route(from[next], next);
    if (cableSource(nodes[next].type)) run.reverse();
    cables.push(run);
    join(next);
  }
  return cables;
}
/* Machines that make electricity, so that their cables carry it away from them. */
function cableSource(type) {
  return ['manual', 'auto', 'tokamak', 'fusionplant'].includes(type) || isReactor(type) || MACHINES[type]?.kind === 'renewable';
}
function polygon(ctx, points, fill, stroke, width = .8) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = width; ctx.strokeStyle = stroke; ctx.stroke(); }
}
function polyline(ctx, points, color, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function plan(ctx, x, y, w, d, fill, stroke, z = 0) {
  polygon(ctx, [floorPoint(x, y, z), floorPoint(x + w, y, z), floorPoint(x + w, y + d, z), floorPoint(x, y + d, z)], fill, stroke);
}
function solid(ctx, x, y, w, d, z, h, palette = 'white') {
  if (spriteRun && spriteStep(ctx, 'solid', arguments)) return;
  const [top, right, left, border] = PALETTE[palette];
  const a = floorPoint(x, y, z + h), b = floorPoint(x + w, y, z + h);
  const c = floorPoint(x + w, y + d, z + h), e = floorPoint(x, y + d, z + h);
  const bb = floorPoint(x + w, y, z), cc = floorPoint(x + w, y + d, z), ee = floorPoint(x, y + d, z);
  polygon(ctx, [e, c, cc, ee], left, border);
  polygon(ctx, [b, c, cc, bb], right, border);
  polygon(ctx, [a, b, c, e], top, border);
  polyline(ctx, [e, a, b], '#fff9', .85);
}
function oval(ctx, x, y, rx, ry, fill, stroke, width = .65) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
function cylinder(ctx, x, y, z, h, r, palette = 'white', lowerR = r) {
  if (spriteRun && spriteStep(ctx, 'cylinder', arguments)) return;
  const [top, right, left, edge] = PALETTE[palette];
  const [px, py] = floorPoint(x, y, z + h);
  const topY = r * .45, lowY = lowerR * .45;
  const gradient = ctx.createLinearGradient(px - r, py, px + r, py);
  gradient.addColorStop(0, left);
  gradient.addColorStop(.37, top);
  gradient.addColorStop(1, right);
  ctx.beginPath();
  ctx.moveTo(px - r, py);
  ctx.lineTo(px - lowerR, py + h);
  ctx.ellipse(px, py + h, lowerR, lowY, 0, Math.PI, 0, true);
  ctx.lineTo(px + r, py);
  ctx.ellipse(px, py, r, topY, 0, 0, Math.PI);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = .75;
  ctx.stroke();
  oval(ctx, px, py, r, topY, top, edge);
  polyline(ctx, [[px - r * .45, py + topY * .9], [px - lowerR * .43, py + h + lowY * .85]], '#fffa', .75);
}
function rotor(ctx, x, y, z, r, t, palette = 'metal') {
  if (spriteRun && spriteStep(ctx, 'rotor', arguments)) return;
  cylinder(ctx, x, y, z - 4, 6, r + 3, 'dark');
  const [px, py] = floorPoint(x, y, z + 2);
  oval(ctx, px, py, r, r * .45, PALETTE[palette][1], '#26382c');
  for (let i = 0; i < 6; i++) {
    const a = t + i * Math.PI / 3, b = a + .31;
    polygon(ctx, [[px, py], [px + Math.cos(a) * (r - 1), py + Math.sin(a) * (r - 1) * .45],
      [px + Math.cos(b) * (r - 1), py + Math.sin(b) * (r - 1) * .45]], PALETTE[palette][0]);
  }
  oval(ctx, px, py, r * .19, r * .10, '#e2e9df', '#47564b');
}
function pipe(ctx, points, type = 'metal', width = 6) {
  if (spriteRun && spriteStep(ctx, 'pipe', arguments)) return;
  const p = points.map(v => floorPoint(...v));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  polyline(ctx, p, PALETTE[type][3], width + 2);
  polyline(ctx, p, PALETTE[type][1], width);
  polyline(ctx, p.map(([x, y]) => [x - .6, y - width * .19]), PALETTE[type][0], width * .37);
}
function floorBolts(ctx, positions, z) {
  if (spriteRun && spriteStep(ctx, 'floorBolts', arguments)) return;
  for (const [x, y] of positions) {
    const [px, py] = floorPoint(x, y, z);
    oval(ctx, px, py, 2.9, 1.45, '#697b6d', '#d9e1d6', .6);
    polyline(ctx, [[px - 1.1, py - .15], [px + 1, py + .3]], '#dfe7dc', .65);
  }
}
function face(ctx, x, y, z, w, h, color, side = 'left', stroke = null) {
  const dx = side === 'left' ? w : 0, dy = side === 'left' ? 0 : w;
  polygon(ctx, [floorPoint(x, y, z), floorPoint(x + dx, y + dy, z),
    floorPoint(x + dx, y + dy, z + h), floorPoint(x, y, z + h)], color, stroke);
}
function vents(ctx, x, y, z, count, length, side = 'left') {
  if (spriteRun && spriteStep(ctx, 'vents', arguments)) return;
  face(ctx, x, y, z - 3, length + .035, count * 3 + 5, '#87978f', side, '#74857a');
  for (let i = 0; i < count; i++) {
    face(ctx, x + (side === 'left' ? .015 : 0), y + (side === 'right' ? .015 : 0), z + i * 3, length, 1.25, '#374a40', side);
  }
}
function light(ctx, x, y, z, color, intensity = 1, r = 3.5) {
  const [px, py] = floorPoint(x, y, z);
  ctx.save();
  ctx.globalAlpha *= intensity;
  oval(ctx, px, py, r * 1.8, r * 1.05, color + '21');
  oval(ctx, px, py, r, r * .58, color, '#506451', .48);
  oval(ctx, px - .4, py - .4, r * .48, r * .28, '#fff9');
  ctx.restore();
}
/* The soft shadow under a machine, on the ground: drawn before a machine
   dropping in or sinking away is moved, so it stays put (2.9.2). */
function machineShadow(ctx, size, strength = 1) {
  if (strength <= 0) return;
  const [sx, sy] = floorPoint(size * .58, size * .56);
  const radius = size * 75;
  ctx.save();
  ctx.translate(sx + 7, sy + 10);
  ctx.scale(1, .40);
  ctx.globalAlpha *= Math.min(1, strength);
  const shade = ctx.createRadialGradient(0, 0, 4, 0, 0, radius);
  shade.addColorStop(0, '#3247365e'); shade.addColorStop(.68, '#3b50412a'); shade.addColorStop(1, '#3b504100');
  oval(ctx, 0, 0, radius, radius, shade);
  ctx.restore();
}
function machineryBase(ctx, size, accent, selected, hovered) {
  const wide = size > 1;
  const p = wide ? .075 : .055, n = size - p * 2;
  plan(ctx, -.04, -.04, size + .08, size + .08, selected ? '#d3e5b599' : hovered ? '#e7edd7aa' : '#d4ddd137', selected ? '#849e62' : hovered ? '#a1b78b' : '#aebcad55');
  solid(ctx, p, p, n, n, 1, wide ? 10 : 7, 'base');
  solid(ctx, p + .06, p + .06, n - .12, n - .12, wide ? 11 : 8, 4, 'light');
  plan(ctx, p + .08, p + .08, n - .16, n - .16, null, '#c4cec0', wide ? 15 : 12);
  floorBolts(ctx, [[p + .10, p + .10], [size - p - .10, p + .10], [p + .10, size - p - .10], [size - p - .10, size - p - .10]], wide ? 15.5 : 12.5);
  const z = wide ? 12 : 9;
  face(ctx, size * .35, size - p + .003, z - 3, size * .23, 2, '#637769');
  face(ctx, size * .39, size - p + .005, z - 2.6, size * .15, 1.4, accent);
}
/* `spin` is how far the machine's rotors have turned, at 1 a second when it
   runs at its usual speed (world.js eases it; a still picture passes the
   time). Each rotor turns spin times its own speed. */
function manualArt(ctx, t, pulse, level, spin = t) {
  solid(ctx, .23, .25, .61, .49, 12, 13, 'dark');
  solid(ctx, .29, .30, .49, .39, 25, 12, 'light');
  pipe(ctx, [[.22, .33, 15], [.14, .33, 15], [.14, .33, 56], [.14, .56, 56], [.29, .56, 56]], 'copper', 5);
  solid(ctx, .15, .14, .22, .28, 12, 57, 'white');
  solid(ctx, .16, .15, .20, .25, 69, 5, 'light');
  solid(ctx, .20, .19, .13, .14, 74, 9, 'dark');
  cylinder(ctx, .260, .258, 83, 5, 7, 'metal');
  light(ctx, .260, .258, 89, '#f3ae86', .80 + .2 * pulse, 3);
  solid(ctx, .67, .16, .20, .29, 12, 53, 'white');
  solid(ctx, .68, .17, .18, .27, 65, 5, 'metal');
  vents(ctx, .87, .22, 41, 4, .16, 'right');
  solid(ctx, .32, .23, .41, .17, 65, 9, 'metal');
  solid(ctx, .36, .25, .32, .13, 74, 4, 'white');
  cylinder(ctx, .52, .44, 34, 12, 17, 'dark');
  cylinder(ctx, .52, .44, 46, 17 + pulse * 3, 12, 'amber');
  cylinder(ctx, .52, .44, 63 + pulse * 3, 6, 18, 'metal');
  rotor(ctx, .52, .44, 69 + pulse * 3, 10, spin * 4, 'copper');
  pipe(ctx, [[.83, .38, 48], [.91, .38, 48], [.91, .38, 20], [.91, .73, 20], [.75, .73, 20]], 'metal', 4.2);
  solid(ctx, .26, .68, .52, .15, 12, 25, 'white');
  solid(ctx, .39, .70, .29, .12, 37, 6, 'metal');
  face(ctx, .43, .833, 22, .23, 9, '#3d5043', 'left', '#75887a');
  face(ctx, .455, .837, 26, .14, 2, '#df986b');
  light(ctx, .73, .84, 26, '#f2a474', .72 + .28 * pulse, 2.6);
  if (level) {
    cylinder(ctx, .52, .44, 63 + pulse * 3, 4, 19, level === 3 ? 'purple' : 'amber');
    solid(ctx, .70, .58, .12, .11, 37, level >= 2 ? 13 : 6, level === 3 ? 'purple' : 'metal');
    light(ctx, .76, .63, level >= 2 ? 51 : 44, '#f9c78e', .68 + pulse * .3, 3);
  }
  if (pulse > .08) {
    ctx.save(); ctx.globalAlpha *= pulse * .62;
    light(ctx, .52, .49, 57, '#ffc085', 1, 15);
    ctx.restore();
  }
}
function storageArt(ctx, t, fill, scalable, level) {
  const top = scalable ? 60 : 52;
  pipe(ctx, [[.14, .78, 15], [.14, .22, 15], [.14, .22, 46], [.24, .22, 46]], 'metal', 4);
  solid(ctx, .19, .15, .63, .62, 12, 15, 'dark');
  solid(ctx, .22, .18, .57, .53, 27, top - 26, 'white');
  solid(ctx, .25, .21, .51, .49, top + 1, 7, 'light');
  for (const x of [.34, .50, .66]) {
    cylinder(ctx, x, .35, top + 8, 7, 7.2, 'metal');
    cylinder(ctx, x, .35, top + 15, 2, 5, 'dark');
    light(ctx, x, .35, top + 17, '#c5ec80', fill > .02 ? .88 : .34, 2.25);
  }
  solid(ctx, .65, .40, .18, .37, 12, top * .55, 'metal');
  solid(ctx, .26, .70, .50, .10, 13, top - 15, 'white');
  face(ctx, .32, .802, 25, .32, 19, '#4b6150', 'left', '#6c8270');
  for (let i = 0; i < 5; i++) {
    const lit = clamp(fill * 5 - i, 0, 1);
    face(ctx, .344 + i * .057, .805, 28, .038, 12, lit > .1 ? '#a7cf63' : '#607864');
    if (lit > 0) face(ctx, .344 + i * .057, .808, 28, .038, 12 * lit, '#d8f89c');
  }
  vents(ctx, .824, .47, 21, 4, .21, 'right');
  light(ctx, .73, .81, 28, '#c9e587', .57 + Math.sin(t * 3) * .19, 2.2);
  for (let i = 0; i < level; i++) solid(ctx, .26 + i * .16, .49, .115, .16, top + 8, 3, 'lime');
}
/* The exchange's screen shows `market` (2.9.2): the price over the last 25
   seconds from 0 (the lowest it can be) to 1, as the panel charts it, with
   the newest price lit; with none, as in the build menu, a fixed trace.
   Plain canvas drawing only, so the 2.5D trial's renders still fit. */
function exchangeArt(ctx, t, level, spin = t, market = null) {
  solid(ctx, .21, .17, .60, .60, 12, 19, 'dark');
  solid(ctx, .23, .20, .56, .52, 31, 32, 'white');
  solid(ctx, .256, .227, .51, .465, 63, 6, 'light');
  solid(ctx, .283, .246, .45, .411, 69, 3, 'white');
  rotor(ctx, .47, .41, 74, 14, spin * .64, 'teal');
  solid(ctx, .617, .28, .095, .16, 72, 4, 'metal');
  for (let i = 0; i < 3; i++) light(ctx, .666, .306 + i * .051, 77, '#98efdf', .55 + Math.sin(t * 2.5 + i) * .23, 1.6);
  vents(ctx, .792, .32, 39, 5, .29, 'right');
  solid(ctx, .30, .68, .42, .17, 12, 34, 'white');
  solid(ctx, .34, .70, .34, .11, 46, 4, 'metal');
  face(ctx, .343, .855, 25, .33, 15, '#314e49', 'left', '#698479');
  if (market) {
    let x = 0, y = 0;
    ctx.beginPath();
    for (let k = 0; k < market.length; k++) {
      const along = .37 + k * .25 / (market.length - 1), z = 27 + clamp(market[k], 0, 1) * 10;
      x = (along - .857) * ISO_X; y = (along + .857) * ISO_Y - z;
      if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = '#a2ecce'; ctx.lineWidth = 1.45; ctx.stroke();
    oval(ctx, x, y, 1.9, 1.9, '#effff6', '#62c7a2', .5);
  } else {
    polyline(ctx, [[.37, 29], [.41, 30], [.45, 28], [.51, 34], [.55, 32], [.62, 36]].map(([x, z]) => floorPoint(x, .857, z)), '#a2ecce', 1.45);
  }
  pipe(ctx, [[.78, .73, 23], [.9, .73, 23], [.9, .58, 23], [.9, .58, 15]], 'teal', 3.8);
  for (let i = 0; i < level; i++) {
    solid(ctx, .22 + i * .14, .24, .102, .14, 40, 8, 'teal');
    light(ctx, .27 + i * .14, .30, 49, '#afffe0', .65, 1.9);
  }
}
function automaticArt(ctx, t, active, level, spin = t) {
  // The piston rides on the rotor's turn, so it slows to a stop with it.
  const wave = (Math.sin(spin * 5) + 1) / 2;
  solid(ctx, .19, .22, .63, .55, 12, 16, 'dark');
  solid(ctx, .20, .24, .59, .49, 28, 19, 'white');
  pipe(ctx, [[.27, .24, 46], [.27, .15, 46], [.68, .15, 46], [.68, .15, 21], [.80, .15, 21]], 'copper', 4);
  cylinder(ctx, .47, .40, 44, 15, 24, 'metal');
  cylinder(ctx, .47, .40, 59, 11, 19, 'white');
  rotor(ctx, .47, .40, 71, 16, spin * (level === 2 ? 4.4 : 2.8), level === 2 ? 'teal' : level ? 'lime' : 'copper');
  solid(ctx, .63, .24, .16, .39, 12, 39, 'light');
  vents(ctx, .795, .30, 30, 4, .21, 'right');
  solid(ctx, .24, .59, .47, .2, 12, 22, 'light');
  solid(ctx, .28, .62, .38, .12, 34, 8 + wave * 10, 'white');
  pipe(ctx, [[.25, .72, 20], [.16, .72, 20], [.16, .49, 20], [.16, .49, 34]], 'metal', 4);
  face(ctx, .34, .795, 22, .27, 6, '#5d6d62');
  face(ctx, .36, .8, 24, .23 * wave, 1.8, '#f5bc86');
  light(ctx, .70, .79, 26, level ? '#d6f286' : '#f5b171', active ? .55 + wave * .45 : .42, 3);
  if (level === 2) {
    pipe(ctx, [[.25, .63, 45], [.25, .63, 57], [.43, .63, 57], [.43, .54, 57]], 'teal', 5);
    solid(ctx, .61, .39, .20, .18, 52, 6, 'teal');
    light(ctx, .72, .48, 59, '#b0f5dc', active ? .85 : .33, 3);
  }
}
const LAB_DECK_HEIGHT = 12;
const TECHNICIAN_HEIGHT = 27;
const LAB_TECHNICIANS = [
  {name: 'Griffin', badge: '#4c9587', skin: '#dcb195', hair: '#4a3d37', facing: -1, offset: 0, workTime: 3.2,
    route: [[.68, .25], [.84, .22], [.87, .36], [.76, .45]]},
  {name: 'Aramis', badge: '#936aaa', skin: '#a66e50', hair: '#322b32', facing: -1, offset: 3.5, workTime: 2.7,
    route: [[.72, .63], [.80, .63], [.87, .76], [.78, .89]]},
  {name: 'Gerbert', badge: '#b67643', skin: '#efc4a4', hair: '#88513a', facing: 1, offset: 5.9, workTime: 3.5,
    route: [[.32, .79], [.24, .86], [.39, .89], [.49, .82]]}
];
/* Where the technicians are. With no research project (`idle`, 2.9.2) they
   stand at their benches with their arms down and nothing in hand. */
function labCrew(time, still, idle = false) {
  return LAB_TECHNICIANS.map((technician, index) => labCrewMember(time, still, idle, index, {}))
    .sort((a, b) => a.x + a.y - b.x - b.y);
}
/* One technician, written into `out` so that the 3D floor can fill the same
   objects every frame instead of making new ones. dx and dy are the way
   they walk, in lab tiles (0 at the bench), for the 3D's turned views. */
function labCrewMember(time, still, idle, index, out) {
  const technician = LAB_TECHNICIANS[index], {route, workTime} = technician;
  const walkTime = 4.8;
  const phase = still ? 0 : (time + technician.offset) % (workTime + walkTime);
  out.technician = technician; out.index = index;
  if (idle || phase < workTime) {
    out.x = route[0][0]; out.y = route[0][1]; out.dx = 0; out.dy = 0;
    out.facing = technician.facing; out.step = 0; out.walking = false; out.idle = idle;
    out.gesture = idle ? 0 : still ? .55 : .45 + .45 * Math.sin(phase * (index === 1 ? 10 : 3.8));
    return out;
  }
  const progress = (phase - workTime) / walkTime * route.length;
  const segment = Math.floor(progress);
  const [x0, y0] = route[segment], [x1, y1] = route[(segment + 1) % route.length];
  const fraction = progress - segment;
  out.x = lerp(x0, x1, fraction); out.y = lerp(y0, y1, fraction); out.dx = x1 - x0; out.dy = y1 - y0;
  out.facing = Math.sign((x1 - y1) - (x0 - y0)) || technician.facing;
  out.step = Math.sin((phase - workTime) * Math.PI * 3.4); out.walking = true; out.idle = false; out.gesture = 0;
  return out;
}
function technicianArt(ctx, {technician, index, x, y, facing, step, walking, gesture, idle}, shadow = true) {
  const [px, py] = floorPoint(x, y, LAB_DECK_HEIGHT);
  // The 3D floor draws the shadow itself, flat on the deck.
  if (shadow) oval(ctx, px + 1, py + 1, 6, 2.3, '#35473a37');
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(facing, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const bob = walking ? Math.abs(step) * 1.1 : 0;
  ctx.translate(0, -bob);
  for (const side of [-1, 1]) {
    const toe = side * (1.5 + step * 2.9), foot = bob - Math.max(0, side * step) * 1.7;
    polyline(ctx, [[side * 2, -8], [toe, foot - 1.1]], side === 1 ? '#526367' : '#75878a', 2.8);
    polyline(ctx, [[toe - 1, foot], [toe + 1.7, foot + .15]], '#343f43', 1.8);
  }
  polyline(ctx, [[-3.5, -17], [-4.7, -13], [-4 - step * 2.1, -10]], '#81958d', 2.7);
  polygon(ctx, [[-3.5, -19], [3.4, -19], [4.8, -9], [1.1, -7.7], [-4.8, -9.3]], '#f4f6ef', '#627b73');
  polygon(ctx, [[-3.5, -18.4], [-.7, -16.4], [-.5, -8.2], [-4.4, -9.5]], '#bbcfc7');
  polyline(ctx, [[.25, -17.3], [.8, -10]], '#b1c5bc', .65);
  polygon(ctx, [[1.1, -15.9], [3.1, -15.9], [3.1, -14.2], [1.1, -14.2]], technician.badge);
  // Idle, the arm hangs straight down at the side.
  const handX = idle ? 3.9 : walking ? 4.1 + step * 1.8 : 5.7 + gesture * 2.3;
  const handY = idle ? -8.6 : walking ? -10.5 : -12.5 - gesture * 4;
  polyline(ctx, [[3, -17.7], [idle ? 4.1 : 4.8, -14], [handX, handY]], '#748c82', 3.1);
  polyline(ctx, [[3, -17.7], [idle ? 4.1 : 4.8, -14], [handX, handY]], '#e8f0e8', 2);
  oval(ctx, handX, handY, 1.25, 1.2, technician.skin);
  if (!walking && !idle) {
    if (index === 0) {
      polyline(ctx, [[handX, handY - .6], [handX + 3.4, handY - 2.3]], '#4b6b65', 1.35);
      oval(ctx, handX + 3.6, handY - 2.4, .9, .95, '#77ddc8');
    } else if (index === 1) {
      polygon(ctx, [[handX - .8, handY - 1], [handX + 3.2, handY - 3], [handX + 3.6, handY + 1.1], [handX - .4, handY + 2.6]], '#798b86', '#4e605a', .55);
      polyline(ctx, [[handX + .4, handY - .4], [handX + 2.5, handY - 1.5]], '#ebefe7', .65);
    } else {
      polygon(ctx, [[handX + .1, handY - 3.5], [handX + 2, handY - 3.5], [handX + 2, handY - 2],
        [handX + 3.7, handY + .6], [handX - 1.4, handY + .6], [handX + .1, handY - 2]], '#b38dd0', '#6c5c85', .55);
    }
  }
  oval(ctx, .8, -22.2, 4, 4.2, technician.skin, '#765d50', .65);
  polygon(ctx, [[-3.4, -23.8], [-2.3, -26.4], [.5, -27.1], [3.8, -25.6], [4.5, -23.8],
    [1.6, -24.4], [-.3, -23.2], [-1.9, -20.2], [-3.2, -21.5]], technician.hair);
  oval(ctx, 3.1, -22.1, .48, .55, '#353433');
  ctx.restore();
}
function labArt(ctx, t, running, crew, level) {
  plan(ctx, .18, .13, .68, .72, '#d7ddd45e', '#aebbae', LAB_DECK_HEIGHT);
  solid(ctx, .15, .16, .46, .44, LAB_DECK_HEIGHT, 14, 'dark');
  solid(ctx, .17, .18, .42, .39, 26, 27, 'white');
  solid(ctx, .19, .20, .38, .35, 53, 5, 'light');
  for (const [x, y] of [[.26, .27], [.44, .30], [.28, .45]]) {
    cylinder(ctx, x, y, 58, 5, 9.7, 'metal');
    cylinder(ctx, x, y, 63, 12, 6.7, 'purple');
    cylinder(ctx, x, y, 75, 4, 8, 'white');
    light(ctx, x, y, 80, '#deacf4', running ? .60 + .36 * Math.sin(t * 3 + x * 11) : .49, 2.6);
  }
  vents(ctx, .594, .29, 33, 4, .20, 'right');
  pipe(ctx, [[.60, .29, 25], [.65, .29, 25], [.65, .44, 25], [.57, .44, 25]], 'metal', 3);
  light(ctx, .65, .32, 28, '#86ded2', .75 + .17 * Math.sin(t * 3), 2);
  solid(ctx, .26, .57, .20, .13, LAB_DECK_HEIGHT, 10, 'light');
  solid(ctx, .24, .55, .24, .16, 22, 3, 'white');
  for (const x of [.287, .36, .421]) {
    cylinder(ctx, x, .62, 25, 4, 2.6, 'purple');
    light(ctx, x, .62, 29, '#e3bdf3', .64, 1.4);
  }
  solid(ctx, .54, .51, .13, .18, LAB_DECK_HEIGHT, 12, 'light');
  solid(ctx, .52, .49, .16, .22, 24, 3, 'white');
  plan(ctx, .548, .515, .102, .143, '#40504f', '#617773', 27.2);
  for (let i = 0; i < 3; i++) light(ctx, .60, .545 + i * .035, 28, '#caa7ef', .65 + .30 * Math.sin(t * 2.8 - i), 1.35);
  if (level) {
    solid(ctx, .26, .14, .28, .13, 32, 11 + level * 3, 'purple');
    for (let i = 0; i < level; i++) light(ctx, .33 + i * .115, .21, 45 + level * 3, '#e4d4ff', .77, 2.8);
  }
  for (const technician of crew) technicianArt(ctx, technician);
}
/* The isotope storage facility (2.4): a squat shielded block of sealed
   compartments, a row more at each stage, with a small lamp on each that
   lights as the plant's store fills, a trefoil plate on the side and a thin
   hazard band round the plinth. */
function isotopeStoreArt(ctx, t, level, fill) {
  const rows = 1 + Math.min(level, 3), h = 10 + rows * 9;
  solid(ctx, .10, .12, .78, .76, 10, 3, 'base');
  // The hazard band: amber with dark ticks, on both visible sides.
  face(ctx, .10, .88, 10, .78, 2, '#d9b55a', 'left');
  face(ctx, .88, .12, 10, .76, 2, '#d9b55a', 'right');
  for (let i = 0; i < 6; i++) {
    face(ctx, .14 + i * .125, .88, 10, .05, 2, '#5d5a4c', 'left');
    face(ctx, .88, .16 + i * .12, 10, .05, 2, '#5d5a4c', 'right');
  }
  solid(ctx, .14, .16, .70, .68, 13, h, 'white');
  solid(ctx, .18, .20, .62, .60, 13 + h, 3, 'light');
  // Compartments on the front: three to a row, each with its lamp.
  const lit = Math.round(clamp(fill, 0, 1) * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 3; c++) {
      const x = .19 + c * .215, z = 15 + r * 9;
      face(ctx, x, .84, z, .19, 7, '#e4e9e1', 'left', '#a3aea5');
      face(ctx, x + .03, .84, z + 2.6, .07, 1.4, '#6f7d74', 'left');
      const n = r * 3 + c;
      light(ctx, x + .15, .84, z + 4.4, n < lit ? '#7fcf8c' : '#c9cfc6', n < lit ? 1 : .6, 1.7);
    }
  }
  // A trefoil plate on the right side.
  face(ctx, .84, .36, 15 + h * .35, .24, 10, '#f3f5ee', 'right', '#aab4ab');
  const [sx, sy] = floorPoint(.84, .48, 20 + h * .35);
  ctx.save();
  ctx.fillStyle = '#5d6b63';
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + i * Math.PI * 2 / 3;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 3, a - .5, a + .5); ctx.closePath(); ctx.fill();
  }
  oval(ctx, sx, sy, .9, .9, '#f3f5ee');
  ctx.restore();
  // A low vent and a status lamp on the roof.
  vents(ctx, .84, .62, 15, 2, .16, 'right');
  solid(ctx, .36, .34, .22, .2, 16 + h, 4, 'metal');
  light(ctx, .66, .30, 18 + h, fill >= .999 ? '#e8a35f' : '#9ed7a6', .85, 1.9);
}
/* A production line's roof lamp (2.9.2): its own colour while it works,
   amber and slowly pulsing while it is set running but held up (store full,
   inputs missing, tanks at target, no Flux or no electricity), grey when
   switched off. */
const WAITING_LAMP = '#e8a35f';
function statusLamp(ctx, x, y, z, t, active, waiting, color, on) {
  light(ctx, x, y, z, active ? color : waiting ? WAITING_LAMP : '#c9cfc6', active ? on : waiting ? .55 + .3 * Math.sin(t * 2) : .5, 2.1);
}
/* The isotope laboratory: a pale shielded housing with a small glass
   containment chamber beside it. Working, the chamber glows softly and a
   faint band rises through it; selected, a thin bar shows the batch. */
function isotopeArt(ctx, t, active, progress, selected, waiting = false) {
  // Housing, its roof and a service door.
  solid(ctx, .14, .16, .46, .48, 12, 34, 'white');
  solid(ctx, .16, .18, .42, .44, 46, 4, 'light');
  solid(ctx, .24, .24, .18, .16, 50, 6, 'white');
  vents(ctx, .60, .24, 24, 3, .18, 'right');
  face(ctx, .20, .64, 12, .12, 20, '#d9dfd6', 'left', '#aeb8af');
  // A small sign with a trefoil on the front.
  face(ctx, .36, .64, 26, .16, 12, '#f3f5ee', 'left', '#aab4ab');
  const [sx, sy] = floorPoint(.44, .64, 32);
  ctx.save();
  ctx.fillStyle = '#5d6b63';
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + i * Math.PI * 2 / 3;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 3.6, a - .5, a + .5); ctx.closePath(); ctx.fill();
  }
  oval(ctx, sx, sy, 1.1, 1.1, '#f3f5ee'); oval(ctx, sx, sy, .6, .6, '#5d6b63');
  ctx.restore();
  // The containment chamber: plinth, glass, cap, and a pipe to the housing.
  solid(ctx, .58, .56, .28, .28, 12, 6, 'light');
  pipe(ctx, [[.60, .52, 30], [.68, .62, 30]], 'metal', 3);
  const glow = active ? .55 + .3 * Math.sin(t * 2.4) : .16;
  const [gx, gy] = floorPoint(.72, .70, 18);
  ctx.save();
  ctx.globalAlpha *= .55;
  cylinder(ctx, .72, .70, 18, 26, 9.5, 'white');
  ctx.restore();
  light(ctx, .72, .70, 29, active ? '#8fd3c6' : '#c6cfc8', glow, 4.2);
  if (active) {
    // A faint band rising through the glass.
    const rise = (t * .45) % 1;
    ctx.save();
    ctx.globalAlpha *= .45 * Math.sin(rise * Math.PI);
    oval(ctx, gx, gy - rise * 24, 8.4, 3.6, null, '#7cc4b6', 1);
    ctx.restore();
  }
  cylinder(ctx, .72, .70, 44, 3, 10.5, 'metal');
  // A status lamp on the roof.
  statusLamp(ctx, .30, .30, 57, t, active, waiting, '#9ed7a6', .85);
  // Batch progress, only while selected.
  if (selected && progress >= 0) {
    const [bx, by] = floorPoint(.4, .4, 76);
    ctx.save();
    ctx.fillStyle = '#dfe5dccc'; ctx.fillRect(bx - 15, by, 30, 4);
    ctx.fillStyle = '#6f9a72'; ctx.fillRect(bx - 15, by, 30 * clamp(progress, 0, 1), 4);
    ctx.strokeStyle = '#9aa89c'; ctx.lineWidth = .6; ctx.strokeRect(bx - 15, by, 30, 4);
    ctx.restore();
  }
}
/* The materials processor (2.6): a small production line, told apart from
   the laboratories by its shape: a low press housing at the back, an open
   conveyor across the front carrying finished parts, and a gantry above it
   whose carriage travels to and fro while it works. Amber lamps, not green
   or blue. Selected, a thin bar shows the batch. */
function fabricatorArt(ctx, t, active, progress, selected, waiting = false) {
  // The press housing at the back, with a dark intake slot.
  solid(ctx, .14, .14, .72, .30, 12, 30, 'light');
  solid(ctx, .16, .16, .68, .26, 42, 4, 'white');
  face(ctx, .36, .44, 18, .28, 9, '#45514a', 'left', '#323c36');
  vents(ctx, .86, .20, 24, 2, .16, 'right');
  // The conveyor bed across the front, with its rollers.
  solid(ctx, .16, .52, .68, .26, 12, 8, 'metal');
  plan(ctx, .18, .55, .64, .20, '#5d6a62', '#48544c', 20.2);
  for (let i = 0; i < 6; i++) plan(ctx, .20 + i * .105, .56, .02, .18, '#7d8b82', null, 20.4);
  // Parts riding the belt: three small blocks, moving while it works.
  const shift = active ? (t * .12) % .21 : .08;
  for (let i = 0; i < 3; i++) {
    const x = .20 + i * .21 + shift;
    if (x > .74) continue;
    solid(ctx, x, .60, .08, .10, 20.4, 4, 'copper');
  }
  // The gantry: two posts and a beam, with a carriage that travels.
  solid(ctx, .16, .50, .05, .05, 20, 30, 'metal');
  solid(ctx, .79, .50, .05, .05, 20, 30, 'metal');
  solid(ctx, .16, .50, .68, .05, 50, 4, 'metal');
  const travel = active ? .5 + .5 * Math.sin(t * 1.4) : .3;
  const cx = .20 + travel * .52;
  solid(ctx, cx, .48, .10, .09, 44, 8, 'dark');
  pipe(ctx, [[cx + .05, .53, 44], [cx + .05, .53, 30]], 'metal', 2);
  // Amber lamps on the housing: lit while it works.
  for (let i = 0; i < 3; i++) light(ctx, .24 + i * .06, .44, 36, active ? '#f2b45d' : '#c9cfc6', active ? .55 + .35 * Math.sin(t * 2.6 + i) : .4, 1.9);
  statusLamp(ctx, .70, .26, 47, t, active, waiting, '#f2b45d', .9);
  if (selected && progress >= 0) {
    const [bx, by] = floorPoint(.4, .4, 70);
    ctx.save();
    ctx.fillStyle = '#dfe5dccc'; ctx.fillRect(bx - 15, by, 30, 4);
    ctx.fillStyle = '#b98a4a'; ctx.fillRect(bx - 15, by, 30 * clamp(progress, 0, 1), 4);
    ctx.strokeStyle = '#9aa89c'; ctx.lineWidth = .6; ctx.strokeRect(bx - 15, by, 30, 4);
    ctx.restore();
  }
}
/* The fusion fuel processor (2.5): a compact processing block with a
   shielded cylinder tank beside it, a second and third tank at higher tank
   stages, pipework between them, and small blue lamps that step along while
   it works. Selected, a thin bar shows the batch. */
function fuelProcessorArt(ctx, t, active, progress, selected, level, waiting = false, fill = .56) {
  // The processing block, its roof and a vent.
  solid(ctx, .12, .14, .40, .44, 12, 30, 'white');
  solid(ctx, .14, .16, .36, .40, 42, 4, 'light');
  vents(ctx, .52, .22, 22, 3, .16, 'right');
  face(ctx, .16, .58, 14, .14, 18, '#d9dfd6', 'left', '#aeb8af');
  // A row of blue lamps on a dark panel on the front: they step along while it works.
  face(ctx, .30, .58, 29, .20, 9, '#3f4c55', 'left', '#2d383f');
  for (let i = 0; i < 4; i++) {
    const on = active ? .5 + .5 * Math.max(0, Math.sin(t * 3.2 - i * .9)) : .3;
    light(ctx, .33 + i * .045, .58, 33.5, active ? '#8fd0ff' : '#9aa6ad', on, 2.1);
  }
  // Tanks: one at MK-I, two from MK-II, three at MK-IV, each shielded with a
  // dark band and capped in metal.
  const tanks = level >= 3 ? 3 : level >= 1 ? 2 : 1, height = 30 + Math.min(level, 3) * 5;
  const spots = [[.72, .70], [.72, .34], [.40, .78]];
  // Pipework from the block to each tank, behind the tanks.
  pipe(ctx, [[.50, .48, 26], [.64, .62, 26]], 'metal', 3);
  if (tanks > 1) pipe(ctx, [[.50, .30, 30], [.64, .32, 30]], 'metal', 3);
  if (tanks > 2) pipe(ctx, [[.34, .58, 22], [.38, .70, 22]], 'metal', 3);
  for (let i = 0; i < tanks; i++) {
    const [x, y] = spots[i];
    cylinder(ctx, x, y, 12, 4, 11.5, 'metal');
    cylinder(ctx, x, y, 16, height, 10, 'white');
    cylinder(ctx, x, y, 16 + height * .55, 3, 10.6, 'metal');
    cylinder(ctx, x, y, 16 + height, 3, 8, 'metal');
    light(ctx, x, y, 19 + height, active ? '#8fcbf2' : '#c9cfc6', active ? .55 + .3 * Math.sin(t * 1.7 + i) : .4, 1.8);
    // A sight glass down the front of the tank, lit as high as the plant's
    // deuterium and tritium fill every tank between them (2.9.2).
    const gx = (x - y) * ISO_X - 3.2, low = (x + y) * ISO_Y - 19 + 4.3, high = (x + y) * ISO_Y - (13 + height) + 4.3;
    ctx.fillStyle = '#33424c'; ctx.fillRect(gx - 1.35, high, 2.7, low - high);
    const lit = clamp(fill, 0, 1) * (low - high - 1);
    if (lit > .05) { ctx.fillStyle = '#8fcbf2'; ctx.fillRect(gx - .8, low - .5 - lit, 1.6, lit); }
  }
  // A status lamp on the roof.
  statusLamp(ctx, .26, .28, 49, t, active, waiting, '#7fc4ef', .9);
  if (selected && progress >= 0) {
    const [bx, by] = floorPoint(.4, .4, 74);
    ctx.save();
    ctx.fillStyle = '#dfe5dccc'; ctx.fillRect(bx - 15, by, 30, 4);
    ctx.fillStyle = '#5f86a8'; ctx.fillRect(bx - 15, by, 30 * clamp(progress, 0, 1), 4);
    ctx.strokeStyle = '#9aa89c'; ctx.lineWidth = .6; ctx.strokeRect(bx - 15, by, 30, 4);
    ctx.restore();
  }
}
// Steam at 21 strengths, made once, so a frame makes no colour strings.
const STEAM_TINTS = Array.from({length: 21}, (_, i) => 'rgba(252,255,253,' + i / 20 + ')');
const steamTint = alpha => STEAM_TINTS[Math.round(clamp(alpha, 0, 1) * 20)];
/* `strength` scales the steam: a reactor's power (2.9.2). */
function coolingTower(ctx, x, y, t, active, upgraded, strength = 1) {
  cylinder(ctx, x, y, 16, 12, 26, 'metal');
  cylinder(ctx, x, y, 28, 42, 18, 'white', 25);
  cylinder(ctx, x, y, 70, 28, 24, 'light', 18);
  cylinder(ctx, x, y, 98, 5, 26, 'white');
  const [px, py] = floorPoint(x, y, 104);
  oval(ctx, px, py, 19, 8.3, '#435b52', '#658078');
  oval(ctx, px, py + 1.5, 13, 5.2, upgraded ? '#9cbee0' : '#72988d');
  if (!active) return;
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const stage = (t * .6 + i * .25 + x) % 1;
    oval(ctx, px + Math.sin(stage * 5 + i) * (3 + 8 * stage), py - stage * 37,
      4 + stage * 12, 2 + stage * 7, steamTint(.64 * Math.sin(stage * Math.PI) * strength));
  }
  ctx.restore();
}
/* How many of a reactor's row of `count` lamps are lit (2.9.2): one for each
   sixth of its power range up to 150% on a row of six (one at 25%, four at
   100%), none while it makes nothing. */
const powerLamps = (active, power, count) => active ? clamp(Math.round(power / 1.5 * count), 1, count) : 0;
// Steam with a reactor's power: as before at 100%, thinner below, thicker above.
const powerSteam = power => .55 + .45 * power;
function reactorArt(ctx, t, active, level, tier, spin = t, power = 1) {
  const upgraded = level > 0 || tier > 0;
  const accent = tier === 1 ? 'teal' : tier === 2 ? 'blue' : upgraded ? 'purple' : 'blue';
  const lamp = PALETTE[accent][0], steam = powerSteam(power);
  coolingTower(ctx, .43, .41, t, active, upgraded, steam);
  coolingTower(ctx, 1.43, .39, t, active, upgraded, steam);
  if (tier >= 2) {
    coolingTower(ctx, .20, .75, t + .22, active, upgraded, steam);
    coolingTower(ctx, 1.72, .72, t + .42, active, upgraded, steam);
  }
  pipe(ctx, [[.42, .44, 35], [.42, .74, 35], [1.43, .74, 35], [1.43, .40, 35]], 'metal', 8);
  solid(ctx, .22, .82, 1.53, .93, 15, 17, 'dark');
  solid(ctx, .26, .85, 1.43, .85, 32, 23, 'white');
  solid(ctx, .28, .86, 1.38, .79, 55, 8, 'light');
  cylinder(ctx, .95, 1.12, 63, 22, 47, 'metal');
  cylinder(ctx, .95, 1.12, 85, upgraded ? 41 : 27, 41, 'white', 46);
  cylinder(ctx, .95, 1.12, upgraded ? 126 : 112, 5, 38, accent);
  const top = upgraded ? 133 : 119;
  rotor(ctx, .95, 1.12, top, 29, spin * (upgraded ? 2.6 : 1.3), accent);
  cylinder(ctx, .95, 1.12, top + 3, 8, 8, 'white');
  light(ctx, .95, 1.12, top + 12, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 5);
  for (const x of [.40, 1.50]) {
    pipe(ctx, [[x, .78, 40], [x, .91, 40], [x, .91, 74], [x, 1.16, 74], [x, 1.16, 59]], accent, 8);
    solid(ctx, x - .102, 1.43, .21, .22, 62, 18, 'light');
    cylinder(ctx, x, 1.54, 80, 8, 9, 'metal');
    light(ctx, x, 1.54, 89, lamp, active ? .76 : .33, 4);
  }
  solid(ctx, .49, 1.60, .93, .23, 15, 26, 'white');
  solid(ctx, .60, 1.64, .70, .15, 41, 8, 'metal');
  face(ctx, .61, 1.835, 26, .66, 10, '#354e48', 'left', '#728d81');
  const lit = powerLamps(active, power, 6);
  for (let i = 0; i < 6; i++) face(ctx, .652 + .091 * i, 1.84, 29, .050, 3, i < lit ? (upgraded ? '#dd9bef' : '#a1e6e4') : '#6f897b');
  vents(ctx, 1.696, 1.08, 39, 4, .44, 'right');
  if (tier || upgraded) {
    for (const x of [.37, 1.49]) solid(ctx, x, .85, .17, .20, 83, 7 + tier * 3, accent);
  }
  if (tier === 3 || (tier > 0 && level)) {
    for (const x of [.25, 1.47]) {
      solid(ctx, x, 1.65, .20, .18, 15, 42, 'metal');
      solid(ctx, x + .02, 1.67, .16, .14, 57, 10, accent);
      light(ctx, x + .10, 1.74, 68, lamp, .8, 3.7);
    }
  }
}
/* Machines that belong to the other floors. Same kit of parts as the rest:
   boxes, drums, rotors and pipes, drawn back to front. */
function steam(ctx, x, y, z, t, active, strength = 1) {
  if (!active) return;
  const [px, py] = floorPoint(x, y, z);
  for (let i = 0; i < 3; i++) {
    const stage = (t * .5 + i / 3 + x) % 1;
    oval(ctx, px + Math.sin(stage * 5 + i) * (2 + 6 * stage), py - stage * 30,
      3 + stage * 9, 2 + stage * 5, steamTint(.6 * Math.sin(stage * Math.PI) * strength));
  }
}
function water(ctx, x, y, w, d, z, t) {
  plan(ctx, x, y, w, d, '#8fcfd6c8', '#4f93a0', z);
  for (let i = 0; i < 3; i++) {
    const row = y + d * ((i + .5) / 3), drift = Math.sin(t * 1.3 + i * 2.1) * w * .06;
    polyline(ctx, [floorPoint(x + w * .16 + drift, row, z), floorPoint(x + w * .46 + drift, row, z)], '#e9fbfaaa', 1);
    polyline(ctx, [floorPoint(x + w * .58 - drift, row + d * .1, z), floorPoint(x + w * .82 - drift, row + d * .1, z)], '#e9fbfa88', 1);
  }
}
function tidalArt(ctx, t, active, level, sun, spin = t) {
  const accent = level ? 'blue' : 'teal';
  solid(ctx, .13, .13, .74, .74, 12, 7, 'metal');
  water(ctx, .18, .18, .64, .64, 19.5, t);
  solid(ctx, .17, .17, .19, .19, 12, 32, 'light');
  vents(ctx, .36, .21, 26, 3, .12, 'right');
  cylinder(ctx, .52, .50, 19, 26, 11, 'white', 14);
  cylinder(ctx, .52, .50, 45, 13, 18, 'dark');
  cylinder(ctx, .52, .50, 58, 6, 21, accent);
  rotor(ctx, .52, .50, 68, 17, spin * (level ? 3.1 : 2.1), accent);
  pipe(ctx, [[.52, .50, 50], [.80, .50, 50], [.80, .50, 22]], accent, 4.5);
  solid(ctx, .66, .68, .19, .17, 12, 24, 'white');
  face(ctx, .68, .853, 22, .15, 8, '#35525a', 'left', '#6b8a90');
  light(ctx, .755, .765, 39, '#9ff0f0', active ? .6 + Math.sin(t * 3) * .3 : .3, 2.8);
}
function intakeArt(ctx, t, active, level, sun, spin = t) {
  solid(ctx, .15, .15, .70, .40, 12, 20, 'dark');
  solid(ctx, .17, .17, .66, .36, 32, 16, 'white');
  for (const x of [.33, .63]) {
    cylinder(ctx, x, .35, 48, 12, 13, 'blue');
    rotor(ctx, x, .35, 62, 9, spin * 3.4, 'blue');
  }
  vents(ctx, .83, .22, 34, 3, .26, 'right');
  solid(ctx, .15, .60, .70, .26, 12, 6, 'metal');
  water(ctx, .19, .63, .62, .20, 18.5, t);
  for (const x of [.33, .63]) pipe(ctx, [[x, .50, 40], [x, .70, 40], [x, .70, 20]], 'blue', 7);
  pipe(ctx, [[.17, .44, 24], [.09, .44, 24], [.09, .80, 24], [.09, .80, 14]], 'metal', 4);
  light(ctx, .48, .545, 50, '#a8e4f6', active ? .7 + Math.sin(t * 2.4) * .25 : .3, 2.6);
}
function floatingArt(ctx, t, active, level, sun, spin = t, power = 1) {
  const accent = level ? 'teal' : 'blue', lamp = PALETTE[accent][0];
  water(ctx, .08, .08, 1.84, 1.84, 13.5, t);
  solid(ctx, .22, .30, 1.56, 1.36, 14, 13, 'dark');
  solid(ctx, .26, .34, 1.48, 1.28, 27, 6, 'white');
  solid(ctx, 1.30, .42, .36, .40, 33, 46, 'white');
  solid(ctx, 1.33, .45, .30, .34, 79, 7, 'metal');
  face(ctx, 1.34, .823, 60, .28, 9, '#35505c', 'left', '#7390a0');
  cylinder(ctx, 1.48, .62, 86, 22, 4, 'metal');
  light(ctx, 1.48, .62, 110, lamp, .8, 3);
  cylinder(ctx, .40, .52, 33, 44, 10, 'metal');
  steam(ctx, .40, .52, 79, t, active, powerSteam(power));
  cylinder(ctx, .84, .98, 33, 32, 45, 'white');
  cylinder(ctx, .84, .98, 65, 11, 39, 'light', 45);
  cylinder(ctx, .84, .98, 76, 9, 29, 'white', 39);
  cylinder(ctx, .84, .98, 85, 6, 16, accent, 29);
  light(ctx, .84, .98, 93, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 4.5);
  pipe(ctx, [[1.24, .98, 46], [1.52, .98, 46], [1.52, 1.34, 46]], accent, 7);
  if (level) pipe(ctx, [[.84, 1.38, 46], [.84, 1.52, 46], [1.40, 1.52, 46]], accent, 7);
  solid(ctx, 1.34, 1.26, .36, .32, 33, 24, 'light');
  rotor(ctx, 1.52, 1.42, 61, 13, spin * 3, accent);
  solid(ctx, .34, 1.30, .46, .26, 33, 16, 'white');
  face(ctx, .37, 1.563, 37, .40, 8, '#354e48', 'left', '#728d81');
  const lit = powerLamps(active, power, 5);
  for (let i = 0; i < 5; i++) face(ctx, .39 + .075 * i, 1.566, 39.5, .045, 3, i < lit ? '#a1e6e4' : '#6f897b');
  for (const [x, y] of [[.30, .38], [1.66, 1.58], [.30, 1.58]]) cylinder(ctx, x, y, 33, 7, 4, 'copper');
}
/* The blades turn with the wind (world.js sets their rate) and coast to a
   stop when the storm is too strong for them (2.9.2). */
function windArt(ctx, t, active, level, sun, spin = t) {
  solid(ctx, .30, .30, .40, .40, 12, 9, 'metal');
  cylinder(ctx, .50, .50, 21, 118, 4.2, 'white', 8.5);
  solid(ctx, .41, .43, .22, .13, 139, 9, 'light');
  const [hx, hy] = floorPoint(.52, .57, 143.5), reach = level ? 56 : 46;
  const turn = .4 + spin * (level ? 1.5 : 1.9);
  for (let i = 0; i < 3; i++) {
    const a = turn + i * Math.PI * 2 / 3, across = Math.cos(a), up = Math.sin(a);
    const tip = [hx + across * reach * .62, hy + up * reach];
    const side = [-up * 3.4 * .62, across * 3.4];
    polygon(ctx, [[hx + side[0], hy + side[1]], [hx - side[0], hy - side[1]], tip], '#f5f6f0', '#8a988d', .7);
  }
  oval(ctx, hx, hy, 4.2, 4.2, '#e0e6dd', '#728078');
  solid(ctx, .58, .62, .22, .20, 12, 20, 'white');
  face(ctx, .60, .823, 20, .18, 7, '#3d5043', 'left', '#75887a');
  light(ctx, .69, .72, 35, '#e6f0f2', active ? .75 : .3, 2.6);
}
function solarArt(ctx, t, active, level, sun = 1) {
  const glow = clamp((sun - .4) / 1.2, 0, 1);
  const glass = `rgb(${Math.round(42 + glow * 34)},${Math.round(66 + glow * 48)},${Math.round(98 + glow * 62)})`;
  for (let row = 0; row < 4; row++) {
    const y = .22 + row * .40, lean = level ? 24 + Math.sin(t * .2) * 3 : 19;
    for (const x of [.34, .98, 1.62]) polyline(ctx, [floorPoint(x, y + .05, 14), floorPoint(x, y + .05, 14 + lean * .8)], '#7a887c', 2);
    const corners = [floorPoint(.20, y, 16 + lean), floorPoint(1.76, y, 16 + lean), floorPoint(1.76, y + .27, 15), floorPoint(.20, y + .27, 15)];
    polygon(ctx, corners, glass, '#c9d6dc', 1);
    for (let i = 1; i < 6; i++) {
      const f = i / 6;
      polyline(ctx, [[lerp(corners[0][0], corners[1][0], f), lerp(corners[0][1], corners[1][1], f)],
        [lerp(corners[3][0], corners[2][0], f), lerp(corners[3][1], corners[2][1], f)]], '#b9c8d255', .7);
    }
    polyline(ctx, [corners[0], corners[1]], '#ffffff' + (glow > .5 ? 'cc' : '55'), 1.1);
  }
  solid(ctx, 1.62, 1.66, .24, .22, 15, 24, 'white');
  vents(ctx, 1.862, 1.70, 24, 3, .14, 'right');
  light(ctx, 1.74, 1.77, 42, '#ffd27a', active ? .35 + glow * .6 : .25, 3);
}
function observatoryArt(ctx, t, active) {
  solid(ctx, .62, .16, .22, .22, 12, 26, 'light');
  cylinder(ctx, .47, .50, 12, 30, 31, 'white');
  cylinder(ctx, .47, .50, 42, 5, 33, 'metal');
  cylinder(ctx, .47, .50, 47, 11, 29, 'white', 32);
  cylinder(ctx, .47, .50, 58, 10, 22, 'light', 29);
  cylinder(ctx, .47, .50, 68, 7, 13, 'white', 22);
  const [px, py] = floorPoint(.47, .50, 75), turn = Math.sin(t * .15) * 6;
  polygon(ctx, [[px + turn - 5, py - 1], [px + turn + 5, py - 1], [px + turn * 1.6 + 9, py + 31], [px + turn * 1.6 - 5, py + 33]], '#33423a', '#71847a', .7);
  polyline(ctx, [[px + turn, py + 16], [px + turn * 2.2 + 12, py - 8]], '#4b5a50', 5);
  polyline(ctx, [[px + turn, py + 16], [px + turn * 2.2 + 12, py - 8]], '#a9b8ad', 2);
  light(ctx, .73, .27, 40, '#d8b4f0', active ? .6 + Math.sin(t * 2) * .25 : .35, 2.6);
  solid(ctx, .58, .70, .24, .14, 12, 16, 'white');
  face(ctx, .60, .843, 18, .20, 7, '#463a52', 'left', '#8d7ba0');
}
function gasArt(ctx, t, active, level, sun, spin = t, power = 1) {
  const accent = level ? 'amber' : 'copper', lamp = level ? '#ffd0a0' : '#f3b58a';
  for (const x of [.52, 2.28]) {
    solid(ctx, x - .16, .34, .36, .36, 15, 70, 'white');
    rotor(ctx, x + .02, .52, 91, 15, spin * 3.2, 'metal');
  }
  solid(ctx, .42, .78, 2.16, 1.36, 15, 30, 'dark');
  solid(ctx, .47, .83, 2.06, 1.26, 45, 46, 'white');
  solid(ctx, .51, .87, 1.98, 1.18, 91, 8, 'light');
  for (const [x, y] of [[.72, 1.02], [2.28, 1.02]]) {
    cylinder(ctx, x, y, 99, 26, 15, accent);
    cylinder(ctx, x, y, 125, 5, 17, 'metal');
  }
  cylinder(ctx, 1.50, 1.44, 99, 16, 58, 'metal');
  cylinder(ctx, 1.50, 1.44, 115, 30, 52, 'white', 57);
  cylinder(ctx, 1.50, 1.44, 145, 12, 40, accent, 52);
  cylinder(ctx, 1.50, 1.44, 157, 6, 24, 'white', 40);
  rotor(ctx, 1.50, 1.44, 166, 19, spin * (level ? 3 : 1.8), accent);
  light(ctx, 1.50, 1.44, 173, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 5);
  for (const x of [.72, 2.28]) pipe(ctx, [[x, 1.10, 112], [x, 1.44, 112], [x < 1.5 ? 1.02 : 1.98, 1.44, 112]], accent, 9);
  vents(ctx, 2.535, 1.10, 58, 5, .62, 'right');
  for (const x of [.50, 1.96]) {
    solid(ctx, x, 2.18, .54, .46, 15, 52, 'white');
    solid(ctx, x + .03, 2.21, .48, .40, 67, 6, 'metal');
    rotor(ctx, x + .27, 2.41, 78, 17, spin * 3.6, 'metal');
    pipe(ctx, [[x + .27, 2.02, 60], [x + .27, 2.18, 60]], accent, 8);
  }
  solid(ctx, 1.14, 2.30, .72, .36, 15, 26, 'white');
  solid(ctx, 1.19, 2.33, .62, .30, 41, 6, 'metal');
  face(ctx, 1.18, 2.663, 22, .64, 10, '#4e3b33', 'left', '#9a7f70');
  const lit = powerLamps(active, power, 7);
  for (let i = 0; i < 7; i++) face(ctx, 1.21 + .083 * i, 2.666, 25, .048, 3, i < lit ? lamp : '#7c6a60');
}
/* The standalone cooling tower: the same waisted shell the reactors carry,
   on its own pad with a pump house. MK-II adds a fan deck behind it, MK-III
   a second fan, blue water and a lit band. Steam rises while it runs. */
function towerArt(ctx, t, active, level, sun, spin = t) {
  const accent = level >= 2 ? 'teal' : 'metal';
  if (level >= 1) {
    solid(ctx, .62, .14, .26, .26, 12, 24, 'white');
    solid(ctx, .64, .16, .22, .22, 36, 4, 'light');
    rotor(ctx, .75, .27, 42, 10, spin * 4.2, accent);
  }
  if (level >= 2) {
    solid(ctx, .14, .62, .24, .24, 12, 22, 'white');
    solid(ctx, .16, .64, .20, .20, 34, 4, 'light');
    rotor(ctx, .26, .74, 40, 9, spin * 4.6 + 1, accent);
  }
  coolingTower(ctx, .44, .42, t, active, level >= 2);
  if (level >= 2) light(ctx, .44, .42, 66, '#a8ecea', active ? .6 + Math.sin(t * 2) * .2 : .3, 2.4);
  pipe(ctx, [[.44, .62, 22], [.44, .78, 22], [.58, .78, 22]], level >= 2 ? 'teal' : 'metal', 5);
  solid(ctx, .58, .64, .28, .22, 12, 18, 'light');
  vents(ctx, .86, .67, 15, 3, .16, 'right');
  face(ctx, .61, .86, 16, .16, 7, '#3d5043', 'left', '#75887a');
  light(ctx, .80, .75, 32, level >= 2 ? '#a8ecea' : '#cfe8e6', active ? .75 : .3, 2.4);
}
/* The experimental tokamak (2.7): a pale-grey vacuum vessel on a deep
   plinth, ringed by twelve toroidal field coils, with the central solenoid
   rising through the middle, a heating beam line on one side and cryogenic
   tanks behind. The plasma shows as a ring of light round the vessel's top:
   blue and growing while it starts, violet with a slow travelling bright
   spot while stable, flickering magenta while unstable, a fading grey once
   shut down, nothing at all offline. Every colour is made once, here. */
const PLASMA_RGB = {starting: '104,150,255', stable: '134,116,255', unstable: '204,104,228', shutdown: '150,152,176'};
const PLASMA_TINTS = {};
for (const [key, rgb] of Object.entries(PLASMA_RGB)) PLASMA_TINTS[key] = Array.from({length: 21}, (_, i) => 'rgba(' + rgb + ',' + i / 20 + ')');
const plasmaTint = (key, alpha) => PLASMA_TINTS[key][Math.round(clamp(alpha, 0, 1) * 20)];
const TOKAMAK_CENTRE = 1.5, COIL_RADIUS = .74;
const TOKAMAK_COILS = Array.from({length: 12}, (_, i) => {
  const a = i / 12 * Math.PI * 2;
  return {x: TOKAMAK_CENTRE + Math.cos(a) * COIL_RADIUS, y: TOKAMAK_CENTRE + Math.sin(a) * COIL_RADIUS};
}).sort((p, q) => (p.x + p.y) - (q.x + q.y));
// Fixed positions, made once so drawing a frame makes no new arrays.
const TOKAMAK_TANKS = [[.55, .48], [.95, .38]];
const FUSION_BEAMS = [[3.42, 1.7], [1.7, 3.42]], FUSION_BEAM_LINES = [[[3.42, 1.7, 52], [3.05, 1.85, 52]], [[1.7, 3.42, 52], [1.85, 3.05, 52]]];
const FUSION_TRANSFORMERS = [[3.02, 2.62], [3.02, 3.12]], FUSION_BUSHINGS = [.12, .25, .38];
const FUSION_BUSBARS = [[[2.78, 2.62, 66], [3.14, 2.62, 66], [3.14, 2.79, 64]], [[2.62, 2.8, 62], [2.62, 3.29, 62], [3.14, 3.29, 64]]];
const FUSION_FUEL_LINE = [[.5, 1.5, 40], [.95, 1.55, 40]];
const TOKAMAK_BEAM = [[2.38, 1.5, 44], [2.16, 1.5, 44]], TOKAMAK_BEAM_2 = [[2.42, 2.17, 40], [2.12, 2.06, 40]];
const TOKAMAK_INJECTOR = [[.5, 1.62, 44], [.82, 1.62, 44]], TOKAMAK_INJECTOR_2 = [[.5, 1.32, 50], [.8, 1.36, 50]];
function ellipseStroke(ctx, x, y, rx, ry, color, width, from = 0, to = Math.PI * 2) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, from, to);
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
/* The plasma as a ring of light, radius rx on screen, line widths times w. */
function plasmaRing(ctx, px, py, rx, t, plasma, stability, phase, w) {
  if (!phase || phase === 'offline' || plasma <= .005) return;
  const p = clamp(plasma, 0, 1), ry = rx * .48;
  let glow = phase === 'starting' ? .25 + .6 * p : phase === 'shutdown' ? p * 1.4 : .45 + .5 * p * (.6 + .4 * stability);
  if (phase === 'unstable') glow *= .62 + .38 * Math.sin(t * 23) * Math.sin(t * 7.3);
  else if (phase === 'stable') glow *= .93 + .07 * Math.sin(t * 2.1);
  ctx.save();
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow * .32), 15 * w);
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow * .85), 5.5 * w);
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow * .55 + .2), 1.6 * w);
  if (phase === 'stable' || phase === 'unstable') {
    const a = t * (phase === 'stable' ? 1.25 : 3.1);
    ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, Math.min(1, glow + .25)), 4 * w, a, a + .9);
    if (w > 1) ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, Math.min(1, glow + .1)), 3 * w, a + Math.PI, a + Math.PI + .7);
  }
  ctx.restore();
}
function tokamakCoil(ctx, c, magnets) {
  solid(ctx, c.x - .06, c.y - .06, .12, .12, 24, 50, 'metal');
  solid(ctx, c.x - .065, c.y - .065, .13, .13, 74, 4, magnets ? 'blue' : 'light');
}
function tokamakArt(ctx, t, mods, plasma, stability, phase) {
  const centre = TOKAMAK_CENTRE, depth = centre * 2;
  // Plinth and deck.
  solid(ctx, .2, .2, 2.6, 2.6, 15, 9, 'dark');
  solid(ctx, .26, .26, 2.48, 2.48, 24, 5, 'light');
  // A soft glow on the deck while plasma burns.
  if (phase === 'stable' || phase === 'unstable') {
    const [gx, gy] = floorPoint(centre, centre, 29);
    oval(ctx, gx, gy, 124, 58, plasmaTint(phase, .06 + .06 * stability));
  }
  // Cryogenic tanks and the power block behind the vessel.
  for (const [x, y] of TOKAMAK_TANKS) {
    cylinder(ctx, x, y, 29, 34, 10, 'white');
    cylinder(ctx, x, y, 63, 3, 8, 'metal');
  }
  solid(ctx, 2.02, .36, .62, .4, 29, 30, 'white');
  solid(ctx, 2.05, .39, .56, .34, 59, 4, 'metal');
  vents(ctx, 2.64, .42, 44, 3, .3, 'right');
  // Coils behind the vessel's middle, then the vessel, then the rest.
  let i = 0;
  for (; i < TOKAMAK_COILS.length && TOKAMAK_COILS[i].x + TOKAMAK_COILS[i].y < depth; i++) tokamakCoil(ctx, TOKAMAK_COILS[i], mods?.magnets);
  cylinder(ctx, centre, centre, 29, 10, 74, 'metal', 76);
  cylinder(ctx, centre, centre, 39, 34, 70, 'white', 74);
  const [px, py] = floorPoint(centre, centre, 73);
  oval(ctx, px, py, 70, 33.6, '#e8ece6', '#9aa79c');
  oval(ctx, px, py, 57, 27.4, '#39434a', '#58646a');
  plasmaRing(ctx, px, py, 44, t, plasma, stability, phase, 1);
  oval(ctx, px, py, 30, 14.4, '#cfd6cf', '#8e9b91');
  // The central solenoid.
  cylinder(ctx, centre, centre, 73, 34, 15, 'metal');
  cylinder(ctx, centre, centre, 107, 5, 17, 'white');
  const lamp = phase === 'stable' ? '#a99cff' : phase === 'starting' ? '#8fb6ff' : phase === 'unstable' ? '#e28be8' : '#c9cfc6';
  light(ctx, centre, centre, 115, lamp, phase && phase !== 'offline' && phase !== 'shutdown' ? .7 + .25 * Math.sin(t * 3) : .4, 4);
  for (; i < TOKAMAK_COILS.length; i++) tokamakCoil(ctx, TOKAMAK_COILS[i], mods?.magnets);
  // The heating beam line, on the right, longer with Improved plasma heating.
  solid(ctx, 2.38, 1.28, .38, .44, 24, 34, 'white');
  solid(ctx, 2.41, 1.31, .32, .38, 58, 4, 'metal');
  pipe(ctx, TOKAMAK_BEAM, mods?.heating ? 'purple' : 'metal', 7);
  if (mods?.heating) {
    solid(ctx, 2.42, 2.0, .3, .34, 24, 28, 'white');
    pipe(ctx, TOKAMAK_BEAM_2, 'purple', 6);
  }
  // Fuel injectors on the left, doubled by Fuel injection optimisation.
  pipe(ctx, TOKAMAK_INJECTOR, mods?.injection ? 'teal' : 'metal', 4);
  if (mods?.injection) pipe(ctx, TOKAMAK_INJECTOR_2, 'teal', 4);
  cylinder(ctx, .42, 1.62, 29, 22, 9, 'light');
  // The control desk on the front edge, lamps lit by state.
  solid(ctx, 1.08, 2.5, .86, .24, 24, 16, 'white');
  face(ctx, 1.12, 2.742, 28, .76, 8, '#373a52', 'left', '#7b7f96');
  for (let k = 0; k < 6; k++) {
    const on = phase === 'stable' || (phase === 'starting' && k < 1 + p6(plasma)) || (phase === 'unstable' && (k % 2 === 0 || Math.sin(t * 9) > 0));
    face(ctx, 1.16 + .12 * k, 2.746, 31, .07, 3, on ? lamp : '#6f7488');
  }
}
const p6 = plasma => Math.floor(clamp(plasma, 0, 1) * 5);
/* The commercial fusion reactor (2.8): the same parts at industrial scale.
   A four-by-four plinth; a low containment ring round a larger vessel with
   sixteen field coils and the central solenoid; two cooling towers and a
   switch house behind; a transformer yard joined by copper busbars and a
   control building in front, whose lamps chase while the plasma is stable.
   The plasma ring has two travelling bright spots. */
const FUSION_CENTRE = 2, FUSION_COILS = Array.from({length: 16}, (_, i) => {
  const a = i / 16 * Math.PI * 2;
  return {x: FUSION_CENTRE + Math.cos(a) * 1.06, y: FUSION_CENTRE + Math.sin(a) * 1.06};
}).sort((p, q) => (p.x + p.y) - (q.x + q.y));
function fusionCoil(ctx, c, magnets) {
  solid(ctx, c.x - .08, c.y - .08, .16, .16, 30, 60, 'metal');
  solid(ctx, c.x - .085, c.y - .085, .17, .17, 90, 5, magnets ? 'blue' : 'light');
}
function fusionPlantArt(ctx, t, mods, plasma, stability, phase) {
  const centre = FUSION_CENTRE, live = phase === 'stable' || phase === 'unstable';
  solid(ctx, .15, .15, 3.7, 3.7, 15, 10, 'dark');
  solid(ctx, .22, .22, 3.56, 3.56, 25, 5, 'light');
  if (live) {
    const [gx, gy] = floorPoint(centre, centre, 30);
    oval(ctx, gx, gy, 170, 81, plasmaTint(phase, .06 + .06 * stability));
  }
  // Behind: two cooling towers, steaming while the plasma burns, and a switch house.
  coolingTower(ctx, .62, .66, t, live, true);
  coolingTower(ctx, 1.55, .42, t + .3, live, true);
  solid(ctx, 2.55, .32, 1.05, .62, 30, 40, 'white');
  solid(ctx, 2.59, .36, .97, .54, 70, 5, 'metal');
  vents(ctx, 3.6, .4, 52, 4, .46, 'right');
  // The containment ring, then the coils behind the vessel's middle.
  cylinder(ctx, centre, centre, 30, 18, 118, 'light', 122);
  let i = 0;
  for (; i < FUSION_COILS.length && FUSION_COILS[i].x + FUSION_COILS[i].y < centre * 2; i++) fusionCoil(ctx, FUSION_COILS[i], mods?.magnets);
  cylinder(ctx, centre, centre, 36, 12, 100, 'metal', 103);
  cylinder(ctx, centre, centre, 48, 40, 95, 'white', 99);
  const [px, py] = floorPoint(centre, centre, 88);
  oval(ctx, px, py, 95, 45.6, '#e8ece6', '#9aa79c');
  oval(ctx, px, py, 79, 37.9, '#353f47', '#56626a');
  plasmaRing(ctx, px, py, 61, t, plasma, stability, phase, 1.35);
  oval(ctx, px, py, 41, 19.7, '#cfd6cf', '#8e9b91');
  cylinder(ctx, centre, centre, 88, 46, 21, 'metal');
  cylinder(ctx, centre, centre, 134, 6, 23, 'white');
  const lamp = phase === 'stable' ? '#a99cff' : phase === 'starting' ? '#8fb6ff' : phase === 'unstable' ? '#e28be8' : '#c9cfc6';
  light(ctx, centre, centre, 143, lamp, phase && phase !== 'offline' && phase !== 'shutdown' ? .7 + .25 * Math.sin(t * 3) : .4, 5);
  for (; i < FUSION_COILS.length; i++) fusionCoil(ctx, FUSION_COILS[i], mods?.magnets);
  // Heating beam lines, right and left; purple with Advanced plasma heating.
  for (let k = 0; k < FUSION_BEAMS.length; k++) {
    const [x, y] = FUSION_BEAMS[k];
    solid(ctx, x - .2, y - .2, .42, .42, 30, 30, 'white');
    pipe(ctx, FUSION_BEAM_LINES[k], mods?.heating ? 'purple' : 'metal', 8);
  }
  // Fuel lines from the back corner, teal with the Optimised fuel cycle.
  pipe(ctx, FUSION_FUEL_LINE, mods?.fuel ? 'teal' : 'metal', 5);
  cylinder(ctx, .45, 1.5, 30, 26, 11, 'light');
  // Transformer yard and busbars to the grid.
  for (const [x, y] of FUSION_TRANSFORMERS) {
    solid(ctx, x, y, .5, .34, 30, 24, 'metal');
    for (const dx of FUSION_BUSHINGS) cylinder(ctx, x + dx, y + .17, 54, 10, 3, 'white');
  }
  pipe(ctx, FUSION_BUSBARS[0], 'copper', 6);
  pipe(ctx, FUSION_BUSBARS[1], 'copper', 6);
  // The control building with its lamp row.
  solid(ctx, .45, 3.05, 1.2, .52, 30, 26, 'white');
  solid(ctx, .49, 3.09, 1.12, .44, 56, 4, 'metal');
  face(ctx, .52, 3.572, 33, 1.06, 9, '#373a52', 'left', '#7b7f96');
  const chase = Math.floor(t * 5) % 10;
  for (let k = 0; k < 10; k++) {
    const on = phase === 'stable' ? k !== chase : phase === 'starting' ? k < 1 + Math.floor(clamp(plasma, 0, 1) * 9) :
      phase === 'unstable' && (k % 2 === 0 || Math.sin(t * 9) > 0);
    face(ctx, .56 + .1 * k, 3.576, 36, .06, 3, on ? lamp : '#6f7488');
  }
}

/* Teleportation (2.9): a ring standing on its plinth, seen face on, with
   twelve coil segments that light one by one as it is energised and a
   blue-white field inside it while it is online. Drawn with arithmetic and
   arcs only, and colours made once, so a frame makes nothing new. */
const PORTAL_BLUE = Array.from({length: 21}, (_, i) => 'rgba(150,198,255,' + i / 20 + ')');
const PORTAL_WHITE = Array.from({length: 21}, (_, i) => 'rgba(236,246,255,' + i / 20 + ')');
const portalTint = (alpha, white = false) => (white ? PORTAL_WHITE : PORTAL_BLUE)[Math.round(clamp(alpha, 0, 1) * 20)];
function portalRing(ctx, cx, cy, r, t, active, charge, w) {
  ctx.save();
  ctx.lineCap = 'butt';
  // The back of the frame, for depth.
  ellipseStroke(ctx, cx + 4 * w, cy - 3 * w, r, r, '#5f7064', 13 * w);
  // Inside: a dark aperture, or the field.
  oval(ctx, cx, cy, r - 6 * w, r - 6 * w, active ? '#cfe0f2' : '#34413f');
  if (active) {
    for (let k = 0; k < 4; k++) {
      const f = 1 - k * .22, pulse = .9 + .1 * Math.sin(t * 2.3 + k);
      oval(ctx, cx, cy, (r - 8 * w) * f, (r - 8 * w) * f, portalTint((.16 + k * .13) * pulse, k > 1));
    }
    for (let k = 0; k < 3; k++) {
      const a = t * (1.3 + k * .45) + k * 2.1, rr = (r - 12 * w) * (.5 + .2 * k);
      ellipseStroke(ctx, cx, cy, rr, rr, portalTint(.75, true), 2.2 * w, a, a + 1.25);
    }
  } else {
    ellipseStroke(ctx, cx, cy, r - 15 * w, r - 15 * w, '#46545a', 1);
    ellipseStroke(ctx, cx, cy, r - 30 * w, r - 30 * w, '#46545a', 1);
  }
  // The frame and its coil segments.
  ellipseStroke(ctx, cx, cy, r, r, '#aeb8af', 13 * w);
  ellipseStroke(ctx, cx, cy, r + 6.5 * w, r + 6.5 * w, '#79867c', 1.1 * w);
  ellipseStroke(ctx, cx, cy, r - 6.5 * w, r - 6.5 * w, '#79867c', 1.1 * w);
  ellipseStroke(ctx, cx, cy, r + 2 * w, r + 2 * w, '#f5f6f0', 3.5 * w, Math.PI * 1.05, Math.PI * 1.65);
  const lit = active ? 12 : Math.floor(clamp(charge, 0, 1) * 12 + 1e-9);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2 - Math.PI / 2;
    const glow = i < lit ? (active ? .8 + .2 * Math.sin(t * 3 + i) : .85) : 0;
    ellipseStroke(ctx, cx, cy, r, r, glow ? portalTint(glow, active) : '#66776b', 5 * w, a + .1, a + .38);
  }
  ctx.restore();
}
function portalPylon(ctx, x, y, z, h) {
  solid(ctx, x, y, .2, .2, z, h, 'white');
  solid(ctx, x - .02, y - .02, .24, .24, z + h, 5, 'metal');
  vents(ctx, x + .2, y + .03, z + h * .45, 4, .14, 'right');
}
function teleporterArt(ctx, t, active, charge) {
  solid(ctx, .15, .15, 2.7, 2.7, 15, 8, 'dark');
  solid(ctx, .22, .22, 2.56, 2.56, 23, 4, 'light');
  // Capacitor banks behind, and their conduits to the pylons.
  for (const [x, y] of TELEPORTER_BANKS) { cylinder(ctx, x, y, 27, 30, 11, 'white'); cylinder(ctx, x, y, 57, 3, 9, 'metal'); }
  pipe(ctx, TELEPORTER_CONDUITS[0], active ? 'blue' : 'metal', 6);
  pipe(ctx, TELEPORTER_CONDUITS[1], active ? 'blue' : 'metal', 6);
  if (active) { const [gx, gy] = floorPoint(1.5, 1.5, 28); oval(ctx, gx, gy, 118, 54, portalTint(.16)); }
  // The ring stands between two pylons on a cradle.
  solid(ctx, 1.05, 1.05, .9, .9, 27, 10, 'metal');
  portalRing(ctx, 0, 3 * ISO_Y - 112, 72, t, active, charge, 1);
  portalPylon(ctx, .78, 2.02, 27, 116);
  portalPylon(ctx, 2.02, .78, 27, 116);
  light(ctx, .88, 2.12, 150, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4) : .35, 4);
  light(ctx, 2.12, .88, 150, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4 + 1) : .35, 4);
  // The control desk on the front edge.
  solid(ctx, 1.1, 2.42, .8, .24, 27, 15, 'white');
  face(ctx, 1.14, 2.662, 30, .72, 8, '#34405a', 'left', '#7b8296');
  for (let k = 0; k < 5; k++) face(ctx, 1.18 + .13 * k, 2.666, 33, .08, 3, k < (active ? 5 : Math.round(charge * 5)) ? '#9fd0ff' : '#6f7488');
}
function terminalArt(ctx, t, active, charge) {
  solid(ctx, .12, .12, 1.76, 1.76, 12, 7, 'dark');
  solid(ctx, .18, .18, 1.64, 1.64, 19, 4, 'light');
  cylinder(ctx, 1.6, .38, 23, 22, 9, 'white');
  pipe(ctx, TERMINAL_CONDUIT, active ? 'blue' : 'metal', 5);
  if (active) { const [gx, gy] = floorPoint(1, 1, 24); oval(ctx, gx, gy, 76, 35, portalTint(.16)); }
  solid(ctx, .72, .72, .56, .56, 23, 7, 'metal');
  portalRing(ctx, 0, 2 * ISO_Y - 78, 47, t, active, charge, .7);
  portalPylon(ctx, .45, 1.35, 23, 80);
  portalPylon(ctx, 1.35, .45, 23, 80);
  light(ctx, .55, 1.45, 108, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4) : .35, 3.4);
}
const TELEPORTER_BANKS = [[.45, 2.45], [2.45, .45]];
const TELEPORTER_CONDUITS = [[[.55, 2.3, 34], [.9, 1.95, 34], [1.1, 1.75, 34]], [[2.3, .55, 34], [1.95, .9, 34], [1.75, 1.1, 34]]];
const TERMINAL_CONDUIT = [[1.55, .45, 30], [1.25, .75, 30]];
const WORLD_ART = {tower: towerArt, tidal: tidalArt, intake: intakeArt, floating: floatingArt, wind: windArt, solar: solarArt,
  observatory: observatoryArt, gas: gasArt};
function drawMachine(ctx, building, opts = {}) {
  const spec = MACHINES[building.type];
  const {x, y, level, type} = building;
  const [px, py] = floorPoint(x, y);
  ctx.save();
  ctx.translate(px, py);
  ctx.globalAlpha *= opts.alpha ?? 1;
  // The shadow first, on the ground, whatever height the machine is drawn at.
  machineShadow(ctx, spec.size, opts.shadow ?? 1);
  if (opts.rise) ctx.translate(0, -opts.rise);
  const t = (opts.time || 0) + building.id * .27;
  // How far the rotors have turned (world.js keeps it); a still picture uses the time.
  const spin = opts.spin ?? t, power = opts.power ?? 1;
  spriteBegin(building);
  machineryBase(ctx, spec.size, spec.color, opts.selected, opts.hovered);
  if (type === 'manual') manualArt(ctx, t, opts.pulse || 0, level, spin);
  if (type === 'battery' || type === 'storage') storageArt(ctx, t, opts.fill || 0, type === 'storage', level);
  if (type === 'exchange') exchangeArt(ctx, t, level, spin, opts.market || null);
  if (type === 'auto') automaticArt(ctx, t, opts.active, level, spin);
  if (type === 'lab') labArt(ctx, t, opts.research, opts.crew || [], level);
  if (type === 'isotope') isotopeArt(ctx, t, opts.active, opts.progress ?? -1, opts.selected, !!opts.waiting);
  if (type === 'isostore') isotopeStoreArt(ctx, t, level, opts.store || 0);
  if (type === 'fabricator') fabricatorArt(ctx, t, opts.active, opts.progress ?? -1, opts.selected, !!opts.waiting);
  if (type === 'fuelproc') fuelProcessorArt(ctx, t, opts.active, opts.progress ?? -1, opts.selected, level, !!opts.waiting, opts.store ?? .56);
  if (type === 'tokamak') tokamakArt(ctx, t, building.mods, opts.plasma ?? (opts.active ? .7 : 0), opts.stability ?? 1, opts.plasmaState ?? (opts.active ? 'stable' : 'offline'));
  if (type === 'fusionplant') fusionPlantArt(ctx, t, building.mods, opts.plasma ?? (opts.active ? .8 : 0), opts.stability ?? 1, opts.plasmaState ?? (opts.active ? 'stable' : 'offline'));
  if (WORLD_ART[type]) WORLD_ART[type](ctx, t, opts.active, level, opts.sun, spin, power);
  if (type === 'teleporter') teleporterArt(ctx, t, opts.active, opts.charge ?? (opts.active ? 1 : 0));
  if (type === 'terminal') terminalArt(ctx, t, opts.active, opts.charge ?? (opts.active ? 1 : 0));
  if (spec.reactorTier !== undefined) {
    ctx.save();
    ctx.scale(spec.size / 2, spec.size / 2 * (spec.reactorTier === 0 ? .80 : .92));
    reactorArt(ctx, t, opts.active, level, spec.reactorTier, spin, power);
    ctx.restore();
  }
  spriteEnd();
  if (opts.heat >= ECONOMY.reactorHeat.hot || opts.shutdown) reactorGlow(ctx, spec, opts.heat, t, opts.shutdown);
  ctx.restore();
}
/* A hot reactor gets a faint warm glow over its core, stronger and slowly
   pulsing as it nears shutdown. A shut-down one gets a cold grey wash
   instead. Kept quiet on purpose: a tint, not an alarm. */
function reactorGlow(ctx, spec, heat, t, shutdown) {
  const limits = ECONOMY.reactorHeat;
  const [px, py] = floorPoint(spec.size / 2, spec.size / 2, spec.height * .5);
  const radius = spec.size * 58;
  ctx.save();
  if (shutdown) {
    ctx.globalAlpha *= .3;
    ctx.translate(px, py); ctx.scale(1, .62);
    oval(ctx, 0, 0, radius * .9, radius * .9, '#8d9a96');
    ctx.restore();
    return;
  }
  const strength = clamp((heat - limits.hot) / (limits.shutdown - limits.hot), 0, 1);
  const pulse = heat >= limits.overheating ? .82 + .18 * Math.sin(t * 3.2) : 1;
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  glow.addColorStop(0, `rgba(242,112,58,${(.16 + .4 * strength) * pulse})`);
  glow.addColorStop(.55, `rgba(238,140,80,${(.07 + .2 * strength) * pulse})`);
  glow.addColorStop(1, 'rgba(238,140,80,0)');
  ctx.translate(px, py); ctx.scale(1, .62);
  oval(ctx, 0, 0, radius, radius, glow);
  ctx.restore();
}
function miniature(canvas, type) {
  const ctx = canvas.getContext('2d');
  const spec = MACHINES[type];
  canvas.width = 132; canvas.height = 118;
  ctx.clearRect(0, 0, 132, 118);
  const tall = spec.size === 1 && spec.height > 130;
  ctx.translate(66, tall ? 92 : spec.size > 1 ? 59 : 65);
  const s = tall ? .5 : spec.size > 1 ? .76 / spec.size : .68;
  ctx.scale(s, s);
  drawMachine(ctx, {id: 0, type, x: 0, y: 0, level: 0}, {time: 1.2, active: true, fill: .56});
}
