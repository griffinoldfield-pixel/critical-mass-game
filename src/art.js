window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/art.js');
/* Original isometric geometry. Coordinates are floor tiles, with heights in world pixels. */
const ISO_X = 77, ISO_Y = 37;
const PALETTE = {
  white: ['#faf8ed', '#91a5ae', '#ccd8d6', '#536977'],
  light: ['#e3ebe9', '#798f9c', '#acbfc3', '#4c6270'],
  dark: ['#546976', '#233344', '#384c5b', '#1f303c'],
  base: ['#d4dedd', '#889da4', '#afbfbd', '#61787d'],
  metal: ['#b3c6ce', '#4e687b', '#809aa8', '#364f61'],
  black: ['#384e5b', '#142431', '#233643', '#142735'],
  copper: ['#ec9b58', '#8c452d', '#c76a36', '#693a2a'],
  lime: ['#c0ec62', '#648834', '#96be41', '#496922'],
  teal: ['#67e0c7', '#176e71', '#36ad9e', '#1b6364'],
  amber: ['#ffb653', '#ac4c29', '#ee782e', '#8e3f20'],
  purple: ['#d8b2fc', '#73509b', '#a477d5', '#52367c'],
  blue: ['#78dbfa', '#216697', '#3c9ecc', '#1c587b']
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
// Surface ducts also serve the passive seawater loop. Transport rings
// draw site power through their foundations. Show them on the schematic
// without adding a surface duct through the jumping platform.
function gridMember(b) {
  return (wired(b.type) && b.type !== 'intake') || isTransport(b);
}
function cableNetwork(buildings, schematic = false) {
  const nodes = schematic ? buildings.filter(gridMember) : buildings.filter(b => wired(b.type));
  const n = nodes.length;
  const starters = STARTERS.map(o => buildings.find(b => b.id === o.id && b.type === o.type));
  const original = !schematic && starters.every((b, i) => b && b.x === STARTERS[i].x && b.y === STARTERS[i].y);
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
/* A shared rail along the front of adjacent stores. Keep the short
   taps inside their own bay. Never put the rail through another machine
   or a turbine berth. The starter cable and remote runs stay intact. */
function storageRails(buildings, all = buildings) {
  const taken = occupied(all);
  const stores = new Set(buildings.filter(b => MACHINES[b.type].capacity).map(b => tileKey(b.x, b.y)));
  const at = ([x, y]) => tileKey(Math.floor(x), Math.floor(y));
  return cableNetwork(buildings).map(run => {
    if (run.length !== 2) return run;
    const [a, b] = run;
    if (!stores.has(at(a)) || !stores.has(at(b)) || Math.hypot(b[0]-a[0], b[1]-a[1]) !== 1) return run;
    const axis = a[0] === b[0] ? 0 : 1;
    const tap = (p, side) => {
      const v = p.slice();
      v[axis] += side * .78;
      return v;
    };
    for (const side of [1, -1]) {
      const u = tap(a, side), v = tap(b, side);
      if (!taken.has(at(u)) && !taken.has(at(v))) return [a, u, v, b];
    }
    return run;
  });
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
  impellerFace(ctx, x, y, z + 2, r, t, palette);
}
function impellerFace(ctx, x, y, z, r, t, palette) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z;
  oval(ctx, px, py, r, r * .45, '#162c40', '#bcd1d3', 1.2);
  // Swept impeller vanes in a recessed housing. One compound path per fan.
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = t + i * Math.PI / 3, c = Math.cos(a) * r, d = Math.sin(a) * r;
    ctx.moveTo(px + c * .12, py + d * .054);
    ctx.lineTo(px + c * .91 + d * .22, py + (d * .91 - c * .22) * .45);
    ctx.lineTo(px + c * .92 - d * .21, py + (d * .92 + c * .21) * .45);
    ctx.lineTo(px + c * .34 - d * .3, py + (d * .34 + c * .3) * .45);
    ctx.closePath();
  }
  ctx.fillStyle = PALETTE[palette][0]; ctx.fill();
  oval(ctx, px, py - 1, r * .26, r * .15, '#fbf6df', '#233a4e', 1.1);
  oval(ctx, px, py - 1, r * .115, r * .065, '#b46230');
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
  shade.addColorStop(0, '#182d4390'); shade.addColorStop(.68, '#213b5240'); shade.addColorStop(1, '#213b5200');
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
  if (wide) {
    // Lifting eyes and paired hazard flashes on the free ends of the skirt.
    for (let i = 0; i < 3; i++) {
      const a = p + .054 + i * .095;
      enamel(ctx, a, size - p, 3, .078, 6, i === 1 ? '#1a3447' : '#ff971c');
      enamel(ctx, size - p, a, 3, .078, 6, i === 1 ? '#1a3447' : '#ee7c18', true);
    }
  }
  // A dark plinth seam and a pair of lifting sockets anchor the machinery.
  enamel(ctx, p, size - p, 1, n, 2.5, '#344c59');
  enamel(ctx, size - p, p, 1, n, 2.5, '#243e4b', true);
  enamel(ctx, size - p - .16, size - p, 3, .12, z - 5, '#314854');
  enamel(ctx, size - p, size - p - .16, 3, .12, z - 5, '#223746', true);
  enamel(ctx, size - p - .14, size - p, 4, .08, z - 7, accent);
  enamel(ctx, size - p, size - p - .14, 4, .08, z - 7, accent, true);
  face(ctx, size * .35, size - p + .003, z - 3, size * .23, 2, '#637769');
  face(ctx, size * .39, size - p + .005, z - 2.6, size * .15, 1.4, accent);
}
function jacket(ctx, x, y, z, radius, colour, width) {
  ellipseStroke(ctx, (x - y) * ISO_X, (x + y) * ISO_Y - z, radius, radius * .45, colour, width, .04, Math.PI - .04);
}
// A thin decal on a vertical face, used for ribs, contacts and gauges.
function enamel(ctx, x, y, z, width, height, colour, right = false) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z, dx = width * ISO_X * (right ? -1 : 1), dy = width * ISO_Y;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + dx, py + dy);
  ctx.lineTo(px + dx, py + dy - height); ctx.lineTo(px, py - height); ctx.closePath();
  ctx.fillStyle = colour; ctx.fill();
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
  // The pair of enamelled yokes straddle a polished travelling ram.
  const trim = level === 3 ? '#a26864' : '#e36322';
  enamel(ctx, .155, .421, 22, .208, 44, '#823a24');
  enamel(ctx, .167, .422, 22, .168, 44, trim);
  enamel(ctx, .203, .423, 29, .061, 32, '#4a2d32');
  enamel(ctx, .209, .424, 32 + pulse * 13, .048, 11, '#ffde86');
  enamel(ctx, .87, .16, 15, .29, 49, level === 3 ? '#633d48' : '#9e3118', true);
  enamel(ctx, .871, .18, 17, .234, 47, trim, true);
  enamel(ctx, .872, .208, 21, .18, 12, '#3c2d35', true);
  for (let i = 0; i < 3; i++) enamel(ctx, .873, .224 + i * .054, 23, .029, 8, '#ffa34b', true);
  solid(ctx, .68, .17, .18, .27, 65, 5, 'metal');
  vents(ctx, .87, .22, 41, 4, .16, 'right');
  solid(ctx, .32, .23, .41, .17, 65, 9, 'metal');
  solid(ctx, .36, .25, .32, .13, 74, 4, 'white');
  enamel(ctx, .326, .401, 66, .4, 6, trim);
  plan(ctx, .39, .267, .25, .09, '#34495a', '#657982', 78.2);
  for (let i = 0; i < 4; i++) plan(ctx, .41 + .056 * i, .272, .03, .079, '#fba650', null, 78.3);
  cylinder(ctx, .52, .44, 34, 12, 17, 'dark');
  jacket(ctx, .52, .44, 40, 17, '#f08f37', 3.2);
  cylinder(ctx, .52, .44, 46, 17 + pulse * 3, 12, 'amber');
  jacket(ctx, .52, .44, 49, 12, '#693729', 3);
  jacket(ctx, .52, .44, 54 + pulse * 3, 12, pulse > .2 ? '#fff7ba' : '#ffbc51', 4);
  jacket(ctx, .52, .44, 59 + pulse * 3, 12, '#633525', 2.5);
  cylinder(ctx, .52, .44, 63 + pulse * 3, 6, 18, 'metal');
  rotor(ctx, .52, .44, 69 + pulse * 3, 10, spin * 4, 'copper');
  pipe(ctx, [[.83, .38, 48], [.91, .38, 48], [.91, .38, 20], [.91, .73, 20], [.75, .73, 20]], 'metal', 4.2);
  solid(ctx, .26, .68, .52, .15, 12, 25, 'white');
  solid(ctx, .39, .70, .29, .12, 37, 6, 'metal');
  enamel(ctx, .26, .831, 13, .52, 6, '#884123');
  enamel(ctx, .26, .832, 15, .52, 4, trim);
  enamel(ctx, .78, .681, 13, .15, 21, '#923a21', true);
  enamel(ctx, .78, .70, 17, .115, 16, trim, true);
  plan(ctx, .411, .713, .24, .09, '#412b2c', null, 43.2);
  plan(ctx, .436, .721, .188, .073, pulse > .2 ? '#fff8c6' : '#ff9643', null, 43.5);
  face(ctx, .43, .833, 22, .23, 9, '#3d5043', 'left', '#75887a');
  for (let i = 0; i < 4; i++) {
    enamel(ctx, .449 + i * .051, .837, 24, .034, 2.5 + i, pulse * 4 > i ? '#fff3a4' : '#e48539');
  }
  enamel(ctx, .285, .833, 14, .055, 21, '#da6123');
  light(ctx, .73, .84, 26, '#f2a474', .72 + .28 * pulse, 2.6);
  if (level) {
    cylinder(ctx, .52, .44, 63 + pulse * 3, 4, 19, level === 3 ? 'copper' : 'amber');
    // The upgrade collar covers the fan. Paint its opening last in both
    // views, keeping the part order used by the optional sprite sheets.
    impellerFace(ctx, .52, .44, 71 + pulse * 3, 12, spin * 4, 'copper');
    solid(ctx, .70, .58, .12, .11, 37, level >= 2 ? 13 : 6, 'metal');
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
  // The large bank has bus rails and a deeper green casing. The three
  // terminals are marked with the same charge as the front window.
  const shell = scalable ? '#087d6c' : '#719e20';
  const shellEdge = scalable ? '#105452' : '#466321';
  enamel(ctx, .79, .18, 28, .53, top - 27, shellEdge, true);
  enamel(ctx, .791, .204, 31, .48, top - 33, shell, true);
  enamel(ctx, .25, .70, top + 1, .51, 6, shell);
  enamel(ctx, .76, .21, top + 1, .49, 6, shellEdge, true);
  for (let i = 0; i < (scalable ? 4 : 2); i++) {
    const y = .224 + i * .104;
    enamel(ctx, .792, y, 33, .055, top - 37, '#253f40', true);
    enamel(ctx, .793, y, 35, .02, top - 41, '#e2f7ba', true);
  }
  plan(ctx, .277, .268, .445, .15, shellEdge, null, top + 8.1);
  plan(ctx, .29, .3, .414, .085, '#f9b757', null, top + 8.2);
  if (!scalable) {
    plan(ctx, .277, .49, .444, .151, shell, '#46592f', top + 8.1);
    for (let i = 0; i < 5; i++) plan(ctx, .303 + .079 * i, .513, .053, .1,
      fill * 5 > i ? '#dbff7d' : '#394e39', null, top + 8.3);
  }
  for (const x of [.34, .50, .66]) {
    cylinder(ctx, x, .35, top + 8, 7, 7.2, 'metal');
    cylinder(ctx, x, .35, top + 15, 2, 5, 'dark');
    light(ctx, x, .35, top + 17, '#c5ec80', fill > .02 ? .88 : .34, 2.25);
  }
  solid(ctx, .65, .40, .18, .37, 12, top * .55, 'metal');
  solid(ctx, .26, .70, .50, .10, 13, top - 15, 'white');
  enamel(ctx, .26, .801, 13, .50, top - 15, shell);
  enamel(ctx, .274, .802, 14, .455, top - 18, '#dce8d5');
  enamel(ctx, .29, .803, 14, .38, top - 18, '#273f43');
  enamel(ctx, .83, .402, 14, .36, top * .55 - 2, shellEdge, true);
  enamel(ctx, .83, .408, 14 + top * .55 - 10, .35, 7, shell, true);
  // The larger store has a second bank of cells above the same fill gauge.
  enamel(ctx, .32, .802, 17, .32, 4, '#354959');
  if (fill > 0) enamel(ctx, .32, .803, 17.6, .32 * Math.min(fill, 1), 2.8, '#b7ed49');
  if (scalable) {
    for (let i = 0; i < 5; i++) enamel(ctx, .329 + i * .062, .803, 47, .045, 8,
      fill * 5 > i ? '#729f22' : '#82959a');
  }
  face(ctx, .311, .804, 24, .34, 20, '#122e37', 'left', '#7fa58e');
  for (let i = 0; i < 5; i++) {
    const lit = clamp(fill * 5 - i, 0, 1);
    enamel(ctx, .325 + i * .064, .805, 26, .049, 16, '#38554c');
    if (lit > 0) {
      enamel(ctx, .325 + i * .064, .808, 26, .049, 16 * lit, '#b9f255');
      enamel(ctx, .325 + i * .064, .809, 25 + 16 * lit, .049, 1, '#f2ffc0');
    }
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
  enamel(ctx, .23, .72, 32, .56, 30, '#106963');
  enamel(ctx, .79, .20, 31, .52, 32, '#0c555f', true);
  enamel(ctx, .79, .22, 33, .48, 28, '#128881', true);
  enamel(ctx, .766, .228, 64, .46, 5, '#154f59', true);
  enamel(ctx, .256, .692, 64, .51, 5, '#39b4a6');
  plan(ctx, .296, .259, .419, .377, '#5ad4be', '#245c60', 72.2);
  rotor(ctx, .47, .41, 74, 14, spin * .64, 'teal');
  solid(ctx, .617, .28, .095, .16, 72, 4, 'metal');
  for (let i = 0; i < 3; i++) light(ctx, .666, .306 + i * .051, 77, '#98efdf', .55 + Math.sin(t * 2.5 + i) * .23, 1.6);
  vents(ctx, .792, .32, 39, 5, .29, 'right');
  solid(ctx, .30, .68, .42, .17, 12, 34, 'white');
  solid(ctx, .34, .70, .34, .11, 46, 4, 'metal');
  enamel(ctx, .303, .852, 13, .414, 32, '#157169');
  enamel(ctx, .323, .853, 15, .372, 28, '#102e42');
  enamel(ctx, .72, .681, 13, .169, 32, '#147971', true);
  enamel(ctx, .72, .71, 16, .103, 26, '#1a4853', true);
  for (let j = 0; j < 4; j++) enamel(ctx, .722, .723, 18 + j * 6, .078, 2, '#9ab8bb', true);
  face(ctx, .343, .855, 25, .33, 15, '#123340', 'left', '#698479');
  // The last movement sets the colour of the quote tape beneath the chart.
  const last = market ? market.length - 1 : 0;
  const tape = last && market[last] < market[last - 1] ? '#ff8b47' : '#53e7c0';
  enamel(ctx, .343, .855, 17, .33, 5, '#294453');
  for (let i = 0; i < 4; i++) enamel(ctx, .35 + i * .08, .856, 18,
    .055, 3, (Math.floor(t * 3) + i) % 4 ? tape : '#627d89');
  enamel(ctx, .254, .722, 51, .5, 10, '#16394b');
  // A second readout large enough to follow the last quote from above.
  const latest = market?.length ? clamp(market[last], 0, 1) : .9;
  for (let i = 0; i < 7; i++) enamel(ctx, .275 + .067 * i, .724, 53, .045, 6,
    latest * 7 > i ? tape : '#3c6271');
  if (market?.length) {
    let x = 0, y = 0;
    ctx.beginPath();
    for (let k = 0; k < market.length; k++) {
      const along = last ? .37 + k * .25 / last : .62, z = 27 + clamp(market[k], 0, 1) * 10;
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
  const wave = (Math.sin(spin * 5) + 1) / 2, angle = spin * (level === 2 ? 4.4 : 2.8);
  solid(ctx, .19, .22, .63, .55, 12, 16, 'dark');
  solid(ctx, .20, .24, .59, .49, 28, 19, 'white');
  pipe(ctx, [[.27, .24, 46], [.27, .15, 46], [.68, .15, 46], [.68, .15, 21], [.80, .15, 21]], 'copper', 4);
  cylinder(ctx, .47, .40, 44, 15, 24, 'metal');
  cylinder(ctx, .47, .40, 59, 11, 19, 'white');
  const belt = level === 2 ? '#1aa892' : level ? '#82b12d' : '#ec6d21';
  jacket(ctx, .47, .40, 50, 24, '#283c51', 9);
  jacket(ctx, .47, .40, 50, 24, belt, 6);
  jacket(ctx, .47, .40, 64, 19, belt, 7);
  // The notches rotate with the same shaft as the impeller.
  for (let i = 0; i < 10; i++) {
    const a = (angle + i * Math.PI / 5) % (Math.PI * 2);
    if (a >= 0 && a < Math.PI) ellipseStroke(ctx, .07 * ISO_X, .87 * ISO_Y - 64, 19, 8.55,
      '#fff4ce', 5, a, Math.min(Math.PI, a + .16));
  }
  rotor(ctx, .47, .40, 71, 16, angle, level === 2 ? 'teal' : level ? 'lime' : 'copper');
  solid(ctx, .63, .24, .16, .39, 12, 39, 'light');
  enamel(ctx, .79, .24, 14, .39, 36, '#394759', true);
  enamel(ctx, .79, .252, 17, .363, 33, belt, true);
  plan(ctx, .648, .267, .125, .33, belt, '#344c55', 51.2);
  vents(ctx, .795, .30, 30, 4, .21, 'right');
  solid(ctx, .24, .59, .47, .2, 12, 22, 'light');
  enamel(ctx, .24, .79, 14, .47, 18, '#304051');
  enamel(ctx, .24, .79, 14, .47, 6, belt);
  enamel(ctx, .71, .59, 14, .2, 18, belt, true);
  for (let i = 0; i < 4; i++) enamel(ctx, .254 + .056 * i, .791, 14, .025, 6, '#273b4a');
  solid(ctx, .28, .62, .38, .12, 34, 8 + wave * 10, 'white');
  enamel(ctx, .28, .74, 36 + wave * 10, .38, 5, level ? '#168d84' : '#de702b');
  for (let i = 0; i < 3; i++) enamel(ctx, .315 + i * .125, .741, 34, .055, 8 + wave * 10, '#2a4053');
  pipe(ctx, [[.25, .72, 20], [.16, .72, 20], [.16, .49, 20], [.16, .49, 34]], 'metal', 4);
  face(ctx, .32, .795, 22, .30, 7, '#193143');
  enamel(ctx, .333, .8, 23, .27 * wave, 5, '#ffcf68');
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
  enamel(ctx, .17, .57, 27, .42, 25, '#8550b3');
  enamel(ctx, .59, .18, 27, .39, 25, '#5f3c91', true);
  enamel(ctx, .19, .551, 53, .38, 5, '#bf98e4');
  enamel(ctx, .57, .20, 53, .35, 5, '#815eae', true);
  plan(ctx, .202, .216, .356, .312, '#47375e', null, 58.2);
  for (const [x, y] of [[.26, .27], [.44, .30], [.28, .45]]) {
    cylinder(ctx, x, y, 58, 5, 9.7, 'metal');
    cylinder(ctx, x, y, 63, 12, 6.7, 'purple');
    jacket(ctx, x, y, 69, 6.7, running ? '#ae48df' : '#8966ae', 8);
    jacket(ctx, x, y, 74, 6.7, '#50396c', 2);
    jacket(ctx, x, y, 65, 6.7, '#604296', 2);
    if (running) jacket(ctx, x, y, 70 + 3 * Math.sin(t * 3 + x * 17 + y * 11), 6.7, '#ffeaff', 2.8);
    cylinder(ctx, x, y, 75, 4, 8, 'white');
    oval(ctx, (x - y) * ISO_X, (x + y) * ISO_Y - 79, 5.4, 2.7, '#503675', '#a67ad9');
    light(ctx, x, y, 80, '#deacf4', running ? .60 + .36 * Math.sin(t * 3 + x * 11) : .49, 2.6);
  }
  enamel(ctx, .21, .571, 32, .33, 14, '#292e4b');
  for (let i = 0; i < 6; i++) enamel(ctx, .233 + i * .05, .572, 34,
    .03, running ? 6 + 4 * Math.sin(t * 3 + i) : 2, running ? '#d99aff' : '#8995a3');
  vents(ctx, .594, .29, 33, 4, .20, 'right');
  pipe(ctx, [[.60, .29, 25], [.65, .29, 25], [.65, .44, 25], [.57, .44, 25]], 'metal', 3);
  light(ctx, .65, .32, 28, '#86ded2', .75 + .17 * Math.sin(t * 3), 2);
  solid(ctx, .26, .57, .20, .13, LAB_DECK_HEIGHT, 10, 'light');
  solid(ctx, .24, .55, .24, .16, 22, 3, 'white');
  enamel(ctx, .26, .701, 14, .2, 6, '#5b3e7e');
  for (let i = 0; i < 3; i++) enamel(ctx, .274 + i * .064, .704, 15, .042, 4, '#b389dc');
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
  // The two bolted straps carry on down the side of the shield.
  enamel(ctx, .14, .841, 14, .70, h - 1, '#3d5464');
  enamel(ctx, .84, .16, 14, .68, h - 1, '#275262', true);
  for (let i = 0; i < 2; i++) {
    const y = .218 + .443 * i;
    plan(ctx, .183, y, .612, .109, '#254157', null, 16 + h);
    plan(ctx, .184, y + .014, .61, .076, '#f79a28', null, 16.2 + h);
    enamel(ctx, .84, y, 14, .108, h + 2, '#193741', true);
    enamel(ctx, .84, y + .014, 14, .076, h + 2, '#e78a1f', true);
    for (let j = 0; j < 2; j++) oval(ctx, (.24 + j * .49 - y - .054) * ISO_X,
      (.24 + j * .49 + y + .054) * ISO_Y - 16.5 - h, 2.4, 1.3, '#193741', '#f8db99');
  }
  enamel(ctx, .155, .844, 15 + rows * 9, .66, 5, '#fbb336');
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
  face(ctx, .84, .36, 13 + h * .35, .24, 14, '#ffc13e', 'right', '#203545');
  const [sx, sy] = floorPoint(.84, .48, 20 + h * .35);
  ctx.save();
  ctx.fillStyle = '#1e3041';
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + i * Math.PI * 2 / 3;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.arc(sx, sy, 4.7, a - .5, a + .5); ctx.closePath(); ctx.fill();
  }
  oval(ctx, sx, sy, .9, .9, '#f3f5ee');
  ctx.restore();
  // A low vent and a status lamp on the roof.
  vents(ctx, .84, .62, 15, 2, .16, 'right');
  solid(ctx, .36, .34, .22, .2, 16 + h, 4, 'metal');
  const hatchX = (.47 - .44) * ISO_X, hatchY = (.47 + .44) * ISO_Y - 20 - h;
  oval(ctx, hatchX, hatchY, 10, 5, '#263b4d', '#d8e3de', 1.5);
  if (fill > 0) ellipseStroke(ctx, hatchX, hatchY, 8, 4, fill >= .999 ? '#ffa136' : '#a9eb54',
    3, -Math.PI / 2, -Math.PI / 2 + Math.min(1, fill) * 2 * Math.PI);
  // The reader passes over filled compartments only. A full cabinet
  // keeps its amber warning and an empty cabinet stays still.
  if (lit > 0) {
    const scan = Math.floor(t * 1.7) % lit;
    enamel(ctx, .21 + (scan % 3) * .215, .84, 16 + Math.floor(scan / 3) * 9, .14, 2,
      fill >= .999 ? '#ed9736' : '#3d917c');
  }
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
  plan(ctx, .18, .20, .38, .40, '#95cd31', '#497129', 50.3);
  enamel(ctx, .14, .64, 36, .46, 9, '#80b719');
  enamel(ctx, .6, .16, 36, .48, 9, '#56820a', true);
  enamel(ctx, .14, .64, 13, .46, 5, '#304856');
  enamel(ctx, .60, .16, 13, .48, 5, '#193544', true);
  for (let i = 0; i < 4; i++) plan(ctx, .45, .26 + i * .07, .08, .035, '#304960', null, 50.6);
  solid(ctx, .24, .24, .18, .16, 50, 6, 'white');
  vents(ctx, .60, .24, 24, 3, .18, 'right');
  face(ctx, .18, .64, 12, .14, 22, '#425a70', 'left', '#1d3543');
  enamel(ctx, .20, .64, 25, .10, 6, active ? '#a2fcef' : '#75919e');
  enamel(ctx, .27, .64, 18, .035, 3, '#f8cd33');
  // A small sign with a trefoil on the front.
  face(ctx, .35, .64, 25, .18, 14, '#ffdb31', 'left', '#64411e');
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
  // Sealed sampling column with a narrow moving separator.
  ctx.fillStyle = '#183c4b'; ctx.fillRect(gx - 8, gy - 24, 16, 24);
  ctx.fillStyle = active ? '#009d86' : '#507384'; ctx.fillRect(gx - 6, gy - 23, 12, 22);
  paintedSleeve(ctx, .72, .70, 41, 9.5, '#46636d', 3);
  ctx.fillStyle = active ? '#67ffe2' : '#79939c'; ctx.fillRect(gx - 2, gy - 21, 4, 21);
  paintedSleeve(ctx, .72, .70, 21, 9.5, '#246d77', 3);
  light(ctx, .72, .70, 29, active ? '#8fd3c6' : '#c6cfc8', glow, 4.2);
  if (active) {
    // A faint band rising through the glass.
    const rise = (t * .45) % 1;
    ctx.save();
    ctx.globalAlpha *= .9 * Math.sin(rise * Math.PI);
    oval(ctx, gx, gy - rise * 24, 8.4, 3.6, null, '#c4fff4', 2.5);
    ctx.restore();
  }
  cylinder(ctx, .72, .70, 44, 3, 10.5, 'metal');
  oval(ctx, gx, gy - 29, 7.7, 3.1, '#17364d', '#bfd6db');
  oval(ctx, gx, gy - 29, 4.6, 1.9, active ? '#3bf8bb' : '#6b8c92');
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
// Follow both elliptical edges. A broad stroke would bulge at the silhouette.
function paintedSleeve(ctx, x, y, z, r, colour, h) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z;
  ctx.beginPath();
  ctx.ellipse(px, py + h * .5, r, r * .45, 0, 0, Math.PI);
  ctx.ellipse(px, py - h * .5, r, r * .45, 0, Math.PI, 0, true);
  ctx.closePath(); ctx.fillStyle = colour; ctx.fill();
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
  plan(ctx, .18, .18, .64, .22, '#ff9821', '#a7540e', 46.4);
  plan(ctx, .23, .20, .30, .18, '#22394b', null, 46.5);
  for (let i = 0; i < 4; i++) plan(ctx, .255 + i * .07, .22, .028, .14, '#9eb4be', null, 46.6);
  enamel(ctx, .14, .44, 30, .72, 11, '#e66c16');
  enamel(ctx, .86, .14, 34, .30, 8, '#bb4f0f', true);
  enamel(ctx, .14, .44, 12, .72, 5, '#283e50');
  face(ctx, .36, .44, 18, .28, 9, '#45514a', 'left', '#323c36');
  vents(ctx, .86, .20, 24, 2, .16, 'right');
  // The conveyor bed across the front, with its rollers.
  solid(ctx, .16, .52, .68, .26, 12, 8, 'metal');
  plan(ctx, .18, .55, .64, .20, '#142536', '#48544c', 20.2);
  enamel(ctx, .16, .78, 13, .68, 6, '#192f3f');
  for (let i = 0; i < 6; i++) enamel(ctx, .18 + i * .11, .78, 13, .057, 6, '#ffbf36');
  for (let i = 0; i < 6; i++) plan(ctx, .20 + i * .105, .56, .02, .18, '#7d8b82', null, 20.4);
  // Parts riding the belt: three small blocks, moving while it works.
  const shift = active ? (t * .12) % .21 : .08;
  for (let i = 0; i < 3; i++) {
    const x = .20 + i * .21 + shift;
    if (x > .74) continue;
    solid(ctx, x, .60, .08, .10, 20.4, 4, 'copper');
    plan(ctx, x, .60, .08, .10, '#ffb640', '#cf6315', 24.6);
  }
  // The gantry: two posts and a beam, with a carriage that travels.
  solid(ctx, .16, .50, .05, .05, 20, 30, 'metal');
  solid(ctx, .79, .50, .05, .05, 20, 30, 'metal');
  solid(ctx, .16, .50, .68, .05, 50, 4, 'metal');
  const travel = active ? .5 + .5 * Math.sin(t * 1.4) : .3;
  const cx = .20 + travel * .52;
  solid(ctx, cx, .48, .10, .09, 44, 8, 'dark');
  pipe(ctx, [[cx + .05, .53, 44], [cx + .05, .53, 30]], 'metal', 2);
  // The head reaches down towards the conveyor and retracts on each stroke.
  enamel(ctx, .16, .55, 50, .68, 4, '#ee9a28');
  enamel(ctx, cx, .57, 45, .1, 6, '#3c4b57');
  const lift = active ? .5 + .5 * Math.cos(t * 7) : 1;
  const tipX = (cx + .05 - .53) * ISO_X, tipY = (cx + .05 + .53) * ISO_Y - 26 - lift * 7;
  ctx.fillStyle = '#994723'; ctx.fillRect(tipX - 3, tipY - 10, 6, 11);
  oval(ctx, tipX, tipY, 3.6, 2, '#ffc05c', '#7b4425');
  if (active && lift < .30) {
    const flash = 1 - lift / .30;
    oval(ctx, tipX, tipY + 3, 6 + flash * 3, 4, '#ff902e70');
    oval(ctx, tipX, tipY + 3, 4 + flash, 2, '#fff3a3');
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const dx = (i - 2) * 5;
      ctx.moveTo(tipX + dx * .4, tipY);
      ctx.lineTo(tipX + dx * flash, tipY - (i % 2 ? 8 : 5) * flash);
    }
    ctx.strokeStyle = '#fff4b4'; ctx.lineWidth = 1.3; ctx.stroke();
  }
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
  plan(ctx, .155, .175, .33, .37, '#2373bd', '#204874', 46.2);
  impellerFace(ctx, .32, .36, 47, 11, active ? t * 3 : 0, 'blue');
  enamel(ctx, .12, .58, 34, .40, 8, '#2676c4');
  enamel(ctx, .52, .14, 34, .44, 8, '#174d9e', true);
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
    paintedSleeve(ctx, x, y, 20, 10, '#1970be', 7);
    paintedSleeve(ctx, x, y, 10 + height, 10, '#1054a2', 8);
    paintedSleeve(ctx, x, y, 13 + height, 10, '#22bcf6', 3);
    cylinder(ctx, x, y, 16 + height * .55, 3, 10.6, 'metal');
    cylinder(ctx, x, y, 16 + height, 3, 8, 'metal');
    paintedSleeve(ctx, x, y, 17 + height, 8, '#f49a32', 2.5);
    light(ctx, x, y, 19 + height, active ? '#8fcbf2' : '#c9cfc6', active ? .55 + .3 * Math.sin(t * 1.7 + i) : .4, 1.8);
    // A sight glass down the front of the tank, lit as high as the plant's
    // deuterium and tritium fill every tank between them (2.9.2).
    const gx = (x - y) * ISO_X - 3.2, low = (x + y) * ISO_Y - 19 + 4.3, high = (x + y) * ISO_Y - (13 + height) + 4.3;
    ctx.fillStyle = '#122944'; ctx.fillRect(gx - 2.3, high, 4.6, low - high);
    const lit = clamp(fill, 0, 1) * (low - high - 1);
    if (lit > .05) { ctx.fillStyle = '#3defef'; ctx.fillRect(gx - 1.4, low - .5 - lit, 2.8, lit); }
    if (active && lit > 3) oval(ctx, gx, low - 1.5 - ((t * .8 + i * .35) % 1) * (lit - 2), 1.1, 1.1, '#fff');
    ctx.fillStyle = '#526d80';
    for (let mark = 0; mark < 4; mark++) ctx.fillRect(gx + 2, low - 2 - mark * (low - high - 4) / 3, 3, 1.3);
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
  // Cast seams follow the waist of the shell, above the air intakes.
  ctx.beginPath();
  for (let i = -2; i < 3; i++) {
    const side = i * .39, front = Math.sqrt(1 - side * side) * .45;
    ctx.moveTo(px + side * 24, py + 6 + front * 24);
    ctx.lineTo(px + side * 18, py + 34 + front * 18);
    ctx.lineTo(px + side * 25, py + 76 + front * 25);
  }
  ctx.strokeStyle = '#47667a75'; ctx.lineWidth = 1.25; ctx.stroke();
  jacket(ctx, x, y, 92, 22.7, upgraded ? '#008cb2' : '#466880', 6);
  jacket(ctx, x, y, 98, 25, '#364858', 3);
  if (upgraded) {
    jacket(ctx, x, y, 84, 21, '#00b5cb', 3);
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI / 5;
      ellipseStroke(ctx, px, py + 3, 25, 11.25, '#ff882b', 4, a + .08, a + .37);
    }
  }
  jacket(ctx, x, y, 22, 26, '#253e50', 6);
  for (let i = 0; i < 8; i++) ellipseStroke(ctx, px, py + 82, 26, 11.7, '#afc3c7',
    7, i * Math.PI / 8 + .13, i * Math.PI / 8 + .21);
  oval(ctx, px, py, 19, 8.3, '#435b52', '#658078');
  oval(ctx, px, py + 1.5, 13, 5.2, upgraded ? '#9cbee0' : '#72988d');
  if (active) ellipseStroke(ctx, px, py + 1.5, 12, 4.9, '#cefbff', 2, t * 3, t * 3 + 2.1);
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
// Bolted access panels follow the taper of the pressure vessel. The small
// travelling reflection is driven by the shaft, including its coast to rest.
function pressureShell(ctx, x, y, z, height, radius, accent, plates, spin, active) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z, base = radius + 5;
  ctx.beginPath();
  for (let i = 1; i < plates; i++) {
    const a = i * Math.PI / plates, side = Math.cos(a), front = Math.sin(a) * .45;
    ctx.moveTo(px + side * radius, py + front * radius);
    ctx.lineTo(px + side * base, py + height + front * base);
  }
  ctx.strokeStyle = '#526e809c'; ctx.lineWidth = 1.5; ctx.stroke();
  jacket(ctx, x, y, z - height + 5, base - 1, '#354c61', 6);
  jacket(ctx, x, y, z - 7, radius + 1, PALETTE[accent][1], 6);
  jacket(ctx, x, y, z - 6, radius + 1, PALETTE[accent][2], 3);
  if (active) {
    const a = 1.45 + Math.sin(spin * 2) * 1.25;
    ellipseStroke(ctx, px, py + 7, radius + 1, (radius + 1) * .45, PALETTE[accent][0], 3, a, a + .22);
  }
}
// A maintenance gantry around the drive. The rim is split into enamel
// shields with recessed catches, so it still reads at the overview scale.
const CASINGS = [
  ['#005780', '#00a8e2', '#88edff'], ['#005660', '#00ad93', '#61ffdb'],
  ['#123e96', '#146ee5', '#56dfff'], ['#52229c', '#a343e6', '#f495ff']
];
function driveRim(ctx, x, y, z, radius, count, paint, active, spin) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z, ry = radius * .45;
  const step = 2 * Math.PI / count;
  ellipseStroke(ctx, px, py, radius, ry, '#1d3348', 8);
  for (let i = 0; i < count; i++) {
    const a = step * i, b = a + step;
    ellipseStroke(ctx, px, py, radius, ry, i % 3 ? paint[1] : '#ff9320', 5.6, a + .052, b - .052);
    const xx = px + Math.cos(a) * radius, yy = py + Math.sin(a) * ry;
    oval(ctx, xx, yy, 1.7, 1.15, '#e2f4f8');
  }
  if (active) {
    for (let i = 0; i < 3; i++) {
      const a = spin * .72 + i * Math.PI * 2 / 3;
      ellipseStroke(ctx, px, py, radius, ry, paint[2], 4.8, a, a + .46);
      ellipseStroke(ctx, px, py, radius, ry, '#f4ffff', 2.6, a + .28, a + .46);
    }
  }
}
function reactorArt(ctx, t, active, level, tier, spin = t, power = 1) {
  const upgraded = level > 0 || tier > 0;
  const accent = tier === 1 ? 'teal' : tier === 2 ? 'blue' : upgraded ? 'purple' : 'blue';
  const paint = CASINGS[tier], lamp = paint[2], steam = powerSteam(power);
  // Equipment apron, with an access path and pipe route to the cooler.
  plan(ctx, .2, .21, 1.60, 1.55, '#899fa8', '#486171', 15);
  plan(ctx, .21, .22, 1.58, 1.52, '#b3c3c7', '#e4f4eb', 15);
  for (let j = 0; j < 6; j++) {
    const n = .26 + j * .225;
    plan(ctx, 1.72, n, .084, .176, '#334f62', null, 15.3);
    plan(ctx, 1.742, n + .01, .04, .15, j % 2 ? '#fbb933' : '#6a8da3', null, 15.6);
  }
  coolingTower(ctx, .43, .41, t, active, upgraded, steam);
  coolingTower(ctx, 1.43, .39, t, active, upgraded, steam);
  if (tier >= 2) {
    coolingTower(ctx, .20, .75, t + .22, active, upgraded, steam);
    coolingTower(ctx, 1.72, .72, t + .42, active, upgraded, steam);
  }
  pipe(ctx, [[.42, .44, 35], [.42, .74, 35], [1.43, .74, 35], [1.43, .40, 35]], 'metal', 8);
  solid(ctx, .22, .82, 1.53, .93, 15, 17, 'dark');
  solid(ctx, .26, .85, 1.43, .85, 32, 23, 'white');
  enamel(ctx, .26, 1.7, 45, 1.43, 5, PALETTE[accent][2]);
  enamel(ctx, 1.69, .85, 45, .85, 5, PALETTE[accent][1], true);
  solid(ctx, .28, .86, 1.38, .79, 55, 8, 'light');
  // A left and right insulated return header above the turbine hall.
  enamel(ctx, .26, 1.70, 34, 1.43, 14, paint[0]);
  enamel(ctx, 1.69, .85, 34, .85, 15, paint[0], true);
  for (let k = 0; k < 8; k++) enamel(ctx, .285 + k * .173, 1.7, 37, .14, 8, active ? paint[2] : '#647887');
  cylinder(ctx, .95, 1.12, 63, 22, 47, 'metal');
  // Square ends keep narrow clips distinct from the rounded pipe elbows.
  ctx.lineCap = 'butt';
  jacket(ctx, .95, 1.12, 71, 47, '#17324a', 13);
  jacket(ctx, .95, 1.12, 71, 47, paint[1], 7);
  for (let k = 1; k < 10; k++) {
    const a = k * Math.PI / 10;
    ellipseStroke(ctx, -.17 * ISO_X, 2.07 * ISO_Y - 71, 47, 21.15, '#e3edef', 12, a - .036, a + .036);
  }
  cylinder(ctx, .95, 1.12, 85, upgraded ? 41 : 27, 41, 'white', 46);
  pressureShell(ctx, .95, 1.12, upgraded ? 126 : 112, upgraded ? 41 : 27, 41, accent, 5 + tier * 2, spin, active);
  if (tier >= 2) jacket(ctx, .95, 1.12, 105, 44, tier === 3 ? '#8340ae' : '#227bad', 4);
  cylinder(ctx, .95, 1.12, upgraded ? 126 : 112, 5, 38, accent);
  const top = upgraded ? 133 : 119;
  rotor(ctx, .95, 1.12, top, 29, spin * (upgraded ? 2.6 : 1.3), accent);
  driveRim(ctx, .95, 1.12, top + 2, 35, 8 + tier * 2, paint, active, spin);
  cylinder(ctx, .95, 1.12, top + 3, 8, 8, 'white');
  light(ctx, .95, 1.12, top + 12, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 5);
  for (const x of [.40, 1.50]) {
    pipe(ctx, [[x, .78, 40], [x, .91, 40], [x, .91, 74], [x, 1.16, 74], [x, 1.16, 59]], accent, 8);
    solid(ctx, x - .102, 1.43, .21, .22, 62, 18, 'light');
    cylinder(ctx, x, 1.54, 80, 8, 9, 'metal');
    jacket(ctx, x, 1.54, 84, 9, paint[0], 5);
    light(ctx, x, 1.54, 89, lamp, active ? .76 : .33, 4);
    enamel(ctx, x - .102, 1.65, 63, .21, 15, '#233d52');
    for (let i = 0; i < 3; i++) enamel(ctx, x - .08, 1.65, 64 + i * 5, .166, 3, i === 2 ? '#ffad29' : paint[1]);
  }
  solid(ctx, .49, 1.60, .93, .23, 15, 26, 'white');
  solid(ctx, .60, 1.64, .70, .15, 41, 8, 'metal');
  enamel(ctx, .49, 1.83, 16, .93, 6, paint[1]);
  face(ctx, .56, 1.835, 24, .78, 15, '#172e43', 'left', '#506781');
  for (let i = 0; i < 3; i++) enamel(ctx, .64 + i * .196, 1.79, 42, .137, 5, '#274159');
  const lit = powerLamps(active, power, 6);
  for (let i = 0; i < 6; i++) enamel(ctx, .598 + .12 * i, 1.84, 27, .093, 9, i < lit ? lamp : '#496276');
  vents(ctx, 1.696, 1.08, 39, 4, .44, 'right');
  // Coolant return pipes wrap the right wall. A service stair breaks up
  // the facade on the larger stations.
  if (tier >= 2) {
    enamel(ctx, 1.75, .86, 19, .87, 9, '#21384b', true);
    enamel(ctx, 1.75, .89, 22, .82, 4, '#fc9c27', true);
    for (let i = 0; i < 4; i++) enamel(ctx, 1.75, .95 + i * .20, 18, .04, 12, '#a1b8c0', true);
    safetyRail(ctx, 1.70, 1.18, 55, .48, true);
  }
  if (tier || upgraded) {
    for (const x of [.37, 1.49]) solid(ctx, x, .85, .17, .20, 83, 7 + tier * 3, accent);
  }
  if (tier === 3 || (tier > 0 && level)) {
    for (const x of [.25, 1.47]) {
      solid(ctx, x, 1.65, .20, .18, 15, 42, 'metal');
      solid(ctx, x + .02, 1.67, .16, .14, 57, 10, accent);
      enamel(ctx, x + .02, 1.83, 18, .16, 37, paint[0]);
      enamel(ctx, x + .055, 1.83, 20, .09, 33, paint[1]);
      for (let i = 0; i < 4; i++) enamel(ctx, x + .02, 1.83, 23 + i * 8, .16, 3, '#dae8eb');
      light(ctx, x + .10, 1.74, 68, lamp, active ? .85 : .18, 3.7);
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
  plan(ctx, x, y, w, d, '#167a99ef', '#4f93a0', z);
  for (let i = 0; i < 3; i++) {
    const row = y + d * ((i + .5) / 3), drift = Math.sin(t * 1.3 + i * 2.1) * w * .06;
    polyline(ctx, [floorPoint(x + w * .16 + drift, row, z), floorPoint(x + w * .46 + drift, row, z)], '#e9fbfaaa', 1);
    polyline(ctx, [floorPoint(x + w * .58 - drift, row + d * .1, z), floorPoint(x + w * .82 - drift, row + d * .1, z)], '#e9fbfa88', 1);
  }
}
function pumpRace(ctx, x, y, z, size, t) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z;
  for (let i = 0; i < 3; i++) {
    const a = t * 2 + i * 2.1;
    ellipseStroke(ctx, px, py, size, size * .45, '#a5f7f5', 1.8, a, a + 1.25);
  }
}
function tidalArt(ctx, t, active, level, sun, spin = t, power = 1, atSea = false) {
  if (atSea) {
    // Mount both feet below the access gantry on a pair of steel braces.
    for (const x of [-27,27]) {
      const y=10+x*.48;
      polyline(ctx,[[x+33,y-16],[x,y],[x,y+26]],'#263f50',7);
      polyline(ctx,[[x+33,y-17],[x,y-1],[x,y+24]],'#b7cdd3',3);
    }
    ctx.save(); ctx.translate(0,20);
    oval(ctx,0,24,49,15,'#07688394');
    ellipseStroke(ctx,1,25,51,15,'#85d7d6',2,.18,2.98);
    ellipseStroke(ctx,-1,24,50,14,'#c0f3e3',1.5,3.2,4.05);
  } else {
    // Keep the free-standing well for catalogue pictures and ghosts.
    ctx.beginPath(); ctx.moveTo(-55,25); ctx.lineTo(0,-1.5);
    ctx.lineTo(55,25); ctx.lineTo(0,51.5); ctx.closePath();
    ctx.fillStyle = '#13627c'; ctx.fill();
    ctx.strokeStyle = '#395263'; ctx.lineWidth = 2.5; ctx.stroke();
  }
  oval(ctx, 5, 26, 34, 10, '#093c60a8');
  if (active) pumpRace(ctx, .5, .5, 11, 39, t * .47);
  for (let side = -1; side < 2; side += 2) {
    const x = side * 28, y = 25 + side * 7;
    oval(ctx, x, y, 11, 5, '#496579', '#17354a', 1.3);
    oval(ctx, x, y - 2, 10, 4, '#e8ebe2', '#35516a');
    ctx.fillStyle = '#39536a'; ctx.fillRect(x - 5,y - 40,10,39);
    ctx.fillStyle = '#b3c9cc'; ctx.fillRect(x - 4,y - 40,6,39);
    ctx.fillStyle = '#e8f5ee'; ctx.fillRect(x - 3,y - 40,2,38);
    ctx.fillStyle = '#eba126'; ctx.fillRect(x - 5,y - 10,10,5);
    ctx.fillStyle = '#213f52'; ctx.fillRect(x - 6,y - 19,12,3);
    ctx.fillStyle = '#c6dbdc'; ctx.fillRect(x - 6,y - 20,12,1.4);
    oval(ctx, x, y - 39, 5.5, 2.4, '#c2d3d2', '#36536a', 1);
    oval(ctx, x - 5, y - 2.5, 1.3, 1, '#486174');
    oval(ctx, x + 5, y - 2.5, 1.3, 1, '#486174');
  }
  ctx.save(); ctx.translate(0, -11); ctx.transform(.82, .31, 0, 1, 0, 0);
  oval(ctx, 8, -5, 34, 34, '#364f63', '#14364c', 1.5);
  oval(ctx, 0, 0, 34, 34, level ? '#157ca3' : '#218481', '#163d51', 1.8);
  oval(ctx, 0, 0, 30, 30, '#0a415d', '#b0e5ea', 1.4);
  ellipseStroke(ctx, 8, -5, 34, 34, '#769ba9', 1.3, 3.6, 5.7);
  ellipseStroke(ctx, 0, 0, 25, 25, '#5a91a267', 1.1, 0, Math.PI * 2);
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    ellipseStroke(ctx, 0, 0, 32, 32, '#ff9913', 4.5, a + .16, a + .91);
    ellipseStroke(ctx, 0, 0, 32, 32, active ? '#21f4ed' : '#a8bfca', 3, a + 1, a + 1.94);
  }
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    oval(ctx, Math.cos(a) * 32, Math.sin(a) * 32, 1.2, 1.2, '#dbefe2', '#1a596e', .65);
  }
  ellipseStroke(ctx, 0, 0, 28, 28, '#256e85', 3.5, 0, Math.PI * 2);
  ctx.save(); ctx.rotate(spin * (level ? .83 : .65));
  for (let i = 0; i < 3; i++) {
    ctx.rotate(Math.PI * 2 / 3);
    ctx.beginPath(); ctx.moveTo(-2,-4);
    ctx.bezierCurveTo(-10,-16,-4,-24,6,-27);
    ctx.lineTo(13,-23); ctx.quadraticCurveTo(5,-16,4,-3);
    ctx.closePath(); ctx.fillStyle = '#65cced'; ctx.fill();
    ctx.strokeStyle = '#072e4b'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1,-5); ctx.lineTo(7,-24);
    ctx.quadraticCurveTo(-6,-21,-3,-7);
    ctx.fillStyle = '#2080c0'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-3,-21); ctx.quadraticCurveTo(1,-26,6,-27);
    ctx.lineTo(13,-23); ctx.lineTo(9,-18); ctx.closePath();
    ctx.fillStyle = '#ffbc37'; ctx.fill();
    ctx.beginPath(); ctx.moveTo(-3,-13); ctx.quadraticCurveTo(-1,-21,6,-24);
    ctx.strokeStyle = '#d0f1f6'; ctx.lineWidth = 1.15; ctx.stroke();
  }
  ctx.restore();
  oval(ctx, 0, 0, 8, 8, '#f3a222', '#123752', 1.6);
  oval(ctx, -1, -1, 5, 5, '#ffdc72', '#fff1ba', 1.1);
  oval(ctx, -1, -1, 2.4, 2.4, '#845b36', '#fff0b1', .9);
  ctx.restore();
  // The near edge of the service well cuts across the lower blades.
  // A transparent wash leaves the moving tips visible below the surface.
  const swell = active ? 1.65*Math.sin(t*1.9) : 0;
  ctx.save();
  ctx.beginPath(); ctx.moveTo(-26,7+swell);
  ctx.bezierCurveTo(-11,2+swell,6,14-swell,27,12+swell);
  ctx.lineTo(27,27); ctx.lineTo(7,36); ctx.lineTo(-26,26); ctx.closePath();
  ctx.fillStyle='#08758fb3'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-26,7+swell);
  ctx.bezierCurveTo(-11,2+swell,6,14-swell,27,12+swell);
  ctx.strokeStyle='#97efea'; ctx.lineWidth=1.9; ctx.stroke();
  ellipseStroke(ctx, 1, 23, 25, 6, '#53c6cb', 2, .3, 2.6);
  ellipseStroke(ctx, -2, 21, 22, 4, '#d6ffef', 1.3, 1.75, 2.84);
  ctx.restore();
  if (atSea) ctx.restore();
}

function intakeArt(ctx, t, active, level, sun, spin = t) {
  solid(ctx, .15, .15, .70, .40, 12, 20, 'dark');
  solid(ctx, .17, .17, .66, .36, 32, 16, 'white');
  enamel(ctx, .17, .53, 32, .66, 10, '#007dc5');
  enamel(ctx, .83, .17, 43, .36, 5, '#0063ab', true);
  for (let i = 0; i < 6; i++) enamel(ctx, .85, .17 + i * .06, 15, .025, 14, '#55788e', true);
  for (const x of [.33, .63]) {
    cylinder(ctx, x, .35, 48, 12, 13, 'blue');
    paintedSleeve(ctx, x, .35, 53, 13, '#0069a6', 6);
    rotor(ctx, x, .35, 62, 9, spin * 3.4, 'blue');
  }
  vents(ctx, .83, .22, 34, 3, .26, 'right');
  solid(ctx, .15, .60, .70, .26, 12, 6, 'metal');
  water(ctx, .19, .63, .62, .20, 18.5, t);
  for (let i = 0; i < 7; i++) enamel(ctx, .21 + .087 * i, .86, 13, .042, 4, '#112d45');
  if (active) {
    pumpRace(ctx, .33, .72, 19, 10, -t);
    pumpRace(ctx, .63, .72, 19, 10, -t);
  }
  for (const x of [.33, .63]) pipe(ctx, [[x, .50, 40], [x, .70, 40], [x, .70, 20]], 'blue', 7);
  for (const x of [.33, .63]) {
    paintedSleeve(ctx, x, .70, 34, 4.5, '#ffb02c', 4);
    paintedSleeve(ctx, x, .70, 21, 5, '#244f67', 4);
    if (active) paintedSleeve(ctx, x, .70, 30 - t * 12 % 7, 3.7, '#99ffff', 2);
  }
  pipe(ctx, [[.17, .44, 24], [.09, .44, 24], [.09, .80, 24], [.09, .80, 14]], 'metal', 4);
  light(ctx, .48, .545, 50, '#a8e4f6', active ? .7 + Math.sin(t * 2.4) * .25 : .3, 2.6);
}
function floatingArt(ctx, t, active, level, sun, spin = t, power = 1) {
  const accent = level ? 'teal' : 'blue', lamp = PALETTE[accent][0];
  water(ctx, .08, .08, 1.84, 1.84, 13.5, t);
  solid(ctx, .22, .30, 1.56, 1.36, 14, 13, 'dark');
  solid(ctx, .26, .34, 1.48, 1.28, 27, 6, 'white');
  cylinder(ctx, .30, .38, 33, 7, 4, 'copper');
  // Waterline, gangway windows and a pair of life rings on the pontoon.
  enamel(ctx, .22, 1.66, 16, 1.56, 4, '#da5929');
  enamel(ctx, 1.78, .30, 16, 1.36, 4, '#b04726', true);
  for (let i = 0; i < 7; i++) enamel(ctx, .36 + i * .18, 1.66, 22, .09, 3, '#92bbc7');
  for (let i = 0; i < 2; i++) {
    const x = .46 + i * 1.04, px = (x - 1.66) * ISO_X, py = (x + 1.66) * ISO_Y - 25;
    oval(ctx, px, py, 5, 6, null, '#fff5d9', 3);
    ellipseStroke(ctx, px, py, 5, 6, '#ee5826', 3, .5, 2.5);
    ellipseStroke(ctx, px, py, 5, 6, '#ee5826', 3, 3.6, 5.6);
  }
  solid(ctx, 1.30, .42, .36, .40, 33, 46, 'white');
  solid(ctx, 1.33, .45, .30, .34, 79, 7, 'metal');
  enamel(ctx, 1.30, .82, 68, .36, 10, '#009391');
  enamel(ctx, 1.66, .42, 68, .40, 10, '#006373', true);
  enamel(ctx, 1.66, .42, 36, .40, 7, '#e75b22', true);
  for (let i = 0; i < 4; i++) enamel(ctx, 1.66, .46 + i * .09, 56, .054, 9, active ? '#78cbe0' : '#406678', true);
  face(ctx, 1.34, .823, 60, .28, 9, '#35505c', 'left', '#7390a0');
  cylinder(ctx, 1.48, .62, 86, 22, 4, 'metal');
  light(ctx, 1.48, .62, 110, lamp, .8, 3);
  cylinder(ctx, .40, .52, 33, 44, 10, 'metal');
  paintedSleeve(ctx, .40, .52, 68, 10, '#ef551f', 7);
  paintedSleeve(ctx, .40, .52, 59, 10, '#ffeacb', 5);
  steam(ctx, .40, .52, 79, t, active, powerSteam(power));
  cylinder(ctx, .84, .98, 33, 32, 45, 'white');
  paintedSleeve(ctx, .84, .98, 41, 45, '#335b77', 4);
  paintedSleeve(ctx, .84, .98, 56, 45, level ? '#008e87' : '#1879b4', 11);
  for (let i = 0; i < 10; i++) ellipseStroke(ctx, -.14 * ISO_X, 1.82 * ISO_Y - 56, 45, 20.25,
    '#275170', 12, .125 + i * .315, .17 + i * .315);
  if (active) {
    const a = 1.35 + Math.sin(spin * 2) * 1.1;
    ellipseStroke(ctx, (.84 - .98) * ISO_X, (.84 + .98) * ISO_Y - 56, 45, 20.25, '#c7ffff', 3, a, a + .35);
  }
  cylinder(ctx, .84, .98, 65, 11, 39, 'light', 45);
  cylinder(ctx, .84, .98, 76, 9, 29, 'white', 39);
  cylinder(ctx, .84, .98, 85, 6, 16, accent, 29);
  paintedSleeve(ctx, .84, .98, 79, 34, '#63828f', 2);
  oval(ctx, -.14 * ISO_X, 1.82 * ISO_Y - 91, 12, 5.4, '#124c60', '#b1e2e9', 1.6);
  light(ctx, .84, .98, 93, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 4.5);
  pipe(ctx, [[1.24, .98, 46], [1.52, .98, 46], [1.52, 1.34, 46]], accent, 7);
  if (level) pipe(ctx, [[.84, 1.38, 46], [.84, 1.52, 46], [1.40, 1.52, 46]], accent, 7);
  solid(ctx, 1.34, 1.26, .36, .32, 33, 24, 'light');
  enamel(ctx, 1.34, 1.58, 48, .36, 9, '#079690');
  enamel(ctx, 1.70, 1.26, 48, .32, 9, '#066875', true);
  for (let i = 0; i < 4; i++) enamel(ctx, 1.38 + .075 * i, 1.58, 36, .04, 10, '#294451');
  rotor(ctx, 1.52, 1.42, 61, 13, spin * 3, accent);
  solid(ctx, .34, 1.30, .46, .26, 33, 16, 'white');
  plan(ctx, .36, 1.33, .42, .20, '#0c9b9a', '#225167', 49.3);
  face(ctx, .37, 1.563, 37, .40, 8, '#354e48', 'left', '#728d81');
  const lit = powerLamps(active, power, 5);
  for (let i = 0; i < 5; i++) face(ctx, .39 + .075 * i, 1.566, 39.5, .045, 3, i < lit ? '#a1e6e4' : '#6f897b');
  for (const [x, y] of [[1.66, 1.58], [.30, 1.58]]) cylinder(ctx, x, y, 33, 7, 4, 'copper');
}
/* The blades turn with the wind (world.js sets their rate) and coast to a
   stop when the storm is too strong for them (2.9.2). */
function windArt(ctx, t, active, level, sun, spin = t) {
  solid(ctx, .30, .30, .40, .40, 12, 9, 'metal');
  cylinder(ctx, .50, .50, 21, 118, 4.2, 'white', 8.5);
  paintedSleeve(ctx, .50, .50, 29, 8.2, '#1b7491', 9);
  paintedSleeve(ctx, .50, .50, 116, 5, '#ee6a2f', 5);
  paintedSleeve(ctx, .50, .50, 126, 4.6, '#ef5218', 9);
  paintedSleeve(ctx, .50, .50, 43, 7.6, '#1e9fc8', 13);
  solid(ctx, .41, .43, .22, .13, 139, 9, 'light');
  enamel(ctx, .63, .43, 140, .13, 7, '#14769d', true);
  const [hx, hy] = floorPoint(.52, .57, 143.5), reach = level ? 56 : 46;
  const turn = .4 + spin * (level ? 1.5 : 1.9);
  for (let i = 0; i < 3; i++) {
    const a = turn + i * Math.PI * 2 / 3, across = Math.cos(a), up = Math.sin(a);
    // Broad shoulder, swept trailing edge and orange outer tip.
    const dx = across * reach * .71, dy = up * reach, sx = -up * .71, sy = across;
    ctx.beginPath(); ctx.moveTo(hx + sx * 2, hy + sy * 2);
    ctx.lineTo(hx + dx * .28 + sx * 4.6, hy + dy * .28 + sy * 4.6);
    ctx.lineTo(hx + dx + sx, hy + dy + sy);
    ctx.lineTo(hx + dx - sx * 2, hy + dy - sy * 2);
    ctx.lineTo(hx + dx * .27 - sx * 3, hy + dy * .27 - sy * 3);
    ctx.lineTo(hx - sx * 2, hy - sy * 2); ctx.closePath();
    ctx.fillStyle = '#fffbed'; ctx.fill();
    ctx.strokeStyle = '#4f687b'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + dx * .78, hy + dy * .78); ctx.lineTo(hx + dx * .98, hy + dy * .98);
    ctx.strokeStyle = '#f14e14'; ctx.lineWidth = 3.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(hx + dx * .18, hy + dy * .18); ctx.lineTo(hx + dx * .32, hy + dy * .32);
    ctx.strokeStyle = '#118cbb'; ctx.lineWidth = 4; ctx.stroke();
  }
  oval(ctx, hx, hy, 5, 5, '#f3f6ea', '#496077', 1.3);
  oval(ctx, hx - 1, hy - 1, 2.4, 2.4, '#e95c24');
  solid(ctx, .58, .62, .22, .20, 12, 20, 'white');
  plan(ctx, .58, .62, .22, .20, '#1694c1', '#204961', 32.3);
  enamel(ctx, .80, .62, 15, .20, 5, '#245873', true);
  face(ctx, .60, .823, 20, .18, 7, '#3d5043', 'left', '#75887a');
  light(ctx, .69, .72, 35, '#e6f0f2', active ? .75 : .3, 2.6);
}
function solarArt(ctx, t, active, level, sun = 1) {
  const glow = clamp((sun - .4) / 1.2, 0, 1);
  const glass = `rgb(${Math.round(20 + glow * 6)},${Math.round(44 + glow * 55)},${Math.round(94 + glow * 104)})`;
  for (let row = 0; row < 4; row++) {
    const y = .22 + row * .40, lean = level ? 24 + Math.sin(t * .2) * 3 : 19;
    for (const x of [.34, .98, 1.62]) polyline(ctx, [floorPoint(x, y + .05, 14), floorPoint(x, y + .05, 14 + lean * .8)], '#7a887c', 2);
    const corners = [floorPoint(.20, y, 16 + lean), floorPoint(1.76, y, 16 + lean), floorPoint(1.76, y + .27, 15), floorPoint(.20, y + .27, 15)];
    enamel(ctx, .20, y + .27, 11, 1.56, 4, '#192f45');
    polygon(ctx, corners, glass, '#82c7fe', 1.8);
    polyline(ctx, [corners[1], corners[2]], '#e78528', 2.5);
    // Horizontal collector strips and a narrow moving sky reflection.
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const along = i / 4;
      ctx.moveTo(corners[0][0] - .27 * ISO_X * along, lerp(corners[0][1], corners[3][1], along));
      ctx.lineTo(corners[1][0] - .27 * ISO_X * along, lerp(corners[1][1], corners[2][1], along));
    }
    ctx.strokeStyle = '#99c5ee80'; ctx.lineWidth = .85; ctx.stroke();
    if (glow > 0 && active) {
      const f = .5 + .39 * Math.sin(t * .27 - .13 * row);
      ctx.beginPath();
      ctx.moveTo(lerp(corners[0][0], corners[1][0], f), lerp(corners[0][1], corners[1][1], f));
      ctx.lineTo(lerp(corners[3][0], corners[2][0], f + .06), lerp(corners[3][1], corners[2][1], f + .06));
      ctx.lineWidth = 7; ctx.strokeStyle = glow > .5 ? '#93deff73' : '#99d4ff33'; ctx.stroke();
    }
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
  paintedSleeve(ctx, .47, .50, 36, 31, '#7841b8', 10);
  paintedSleeve(ctx, .47, .50, 17, 31, '#442367', 6);
  for (let i = 0; i < 7; i++) ellipseStroke(ctx, -.03 * ISO_X, .97 * ISO_Y - 25, 31, 14,
    '#294355', 8, .18 + i * .425, .40 + i * .425);
  if (active) for (let i = 0; i < 7; i++) ellipseStroke(ctx, -.03 * ISO_X, .97 * ISO_Y - 25, 31, 14,
    Math.sin(t * 2 + i) > .36 ? '#53e2ed' : '#4585b5', 4, .21 + i * .425, .37 + i * .425);
  cylinder(ctx, .47, .50, 42, 5, 33, 'metal');
  cylinder(ctx, .47, .50, 47, 11, 29, 'white', 32);
  cylinder(ctx, .47, .50, 58, 10, 22, 'light', 29);
  cylinder(ctx, .47, .50, 68, 7, 13, 'white', 22);
  paintedSleeve(ctx, .47, .50, 51, 31, '#9558d5', 5);
  const [px, py] = floorPoint(.47, .50, 75), turn = active ? Math.sin(t * .33) * 7 : 0;
  polygon(ctx, [[px + turn - 5, py - 1], [px + turn + 5, py - 1], [px + turn * 1.6 + 9, py + 31], [px + turn * 1.6 - 5, py + 33]], '#33423a', '#71847a', .7);
  polyline(ctx, [[px + turn, py + 16], [px + turn * 2.2 + 12, py - 8]], '#4b5a50', 5);
  polyline(ctx, [[px + turn, py + 16], [px + turn * 2.2 + 12, py - 8]], '#a9b8ad', 2);
  const lens = px + turn * 2.2 + 12;
  oval(ctx, lens, py - 8, 7.5, 5.4, '#16284d', '#be7739', 2);
  oval(ctx, lens, py - 8, 4.9, 3.3, '#409dd2');
  oval(ctx, lens - 2, py - 9, 2.4, 1.4, '#c4ffff');
  light(ctx, .73, .27, 40, '#d8b4f0', active ? .6 + Math.sin(t * 2) * .25 : .35, 2.6);
  solid(ctx, .58, .70, .24, .14, 12, 16, 'white');
  plan(ctx, .58, .70, .24, .14, '#7d52c2', '#443473', 28.1);
  face(ctx, .60, .843, 18, .20, 7, '#463a52', 'left', '#8d7ba0');
}
function gasArt(ctx, t, active, level, sun, spin = t, power = 1) {
  const accent = level ? 'amber' : 'copper', lamp = level ? '#ffd0a0' : '#f3b58a';
  for (const x of [.52, 2.28]) {
    solid(ctx, x - .16, .34, .36, .36, 15, 70, 'white');
    enamel(ctx, x + .20, .34, 68, .36, 15, '#c75616', true);
    enamel(ctx, x - .16, .70, 68, .36, 15, '#f67b18');
    for (let i = 0; i < 5; i++) enamel(ctx, x + .20, .38 + i * .06, 26, .035, 35, '#345266', true);
    rotor(ctx, x + .02, .52, 91, 15, spin * 3.2, 'metal');
  }
  solid(ctx, .42, .78, 2.16, 1.36, 15, 30, 'dark');
  solid(ctx, .47, .83, 2.06, 1.26, 45, 46, 'white');
  enamel(ctx, .47, 2.09, 74, 2.06, 10, '#273c4a');
  for (let i = 0; i < 11; i++) enamel(ctx, .50 + i * .185, 2.09, 75, .145, 8,
    active ? '#f9ad5e' : '#7a8f99');
  enamel(ctx, .47, 2.09, 58, 2.06, 5, '#bf5929');
  enamel(ctx, 2.53, .83, 74, 1.26, 12, '#b6400f', true);
  enamel(ctx, 2.53, .83, 48, 1.26, 5, '#f7791d', true);
  enamel(ctx, 2.58, .78, 18, 1.36, 6, '#d44c11', true);
  for (let i = 0; i < 8; i++) enamel(ctx, 2.58, .80 + i * .17, 26, .06, 15, '#46657a', true);
  solid(ctx, .51, .87, 1.98, 1.18, 91, 8, 'light');
  plan(ctx, .55, .91, 1.90, 1.10, '#e86b20', '#70331e', 99.1);
  plan(ctx, .63, .99, 1.74, .94, '#687c85', '#543e2f', 99.2);
  for (let i = 0; i < 7; i++) plan(ctx, 1.10 + i * .117, 1.88, .055, .12, '#282e38', null, 99.4);
  for (const [x, y] of [[.72, 1.02], [2.28, 1.02]]) {
    cylinder(ctx, x, y, 99, 26, 15, accent);
    cylinder(ctx, x, y, 125, 5, 17, 'metal');
    impellerFace(ctx, x, y, 130.5, 13, spin * 2.6, 'amber');
  }
  cylinder(ctx, 1.50, 1.44, 99, 16, 58, 'metal');
  cylinder(ctx, 1.50, 1.44, 115, 30, 52, 'white', 57);
  pressureShell(ctx, 1.50, 1.44, 145, 30, 52, accent, 11, spin, active);
  cylinder(ctx, 1.50, 1.44, 145, 12, 40, accent, 52);
  cylinder(ctx, 1.50, 1.44, 157, 6, 24, 'white', 40);
  rotor(ctx, 1.50, 1.44, 166, 19, spin * (level ? 3 : 1.8), accent);
  light(ctx, 1.50, 1.44, 173, lamp, active ? .66 + Math.sin(t * 4) * .3 : .35, 5);
  for (const x of [.72, 2.28]) pipe(ctx, [[x, 1.10, 112], [x, 1.44, 112], [x < 1.5 ? 1.02 : 1.98, 1.44, 112]], accent, 9);
  vents(ctx, 2.535, 1.10, 58, 5, .62, 'right');
  for (const x of [.50, 1.96]) {
    solid(ctx, x, 2.18, .54, .46, 15, 52, 'white');
    enamel(ctx, x, 2.64, 54, .54, 13, '#ec6616');
    enamel(ctx, x + .54, 2.18, 54, .46, 13, '#b23e14', true);
    enamel(ctx, x, 2.64, 20, .54, 30, '#2a4653');
    enamel(ctx, x + .54, 2.18, 18, .46, 9, '#395165', true);
    for (let i = 0; i < 6; i++) enamel(ctx, x + .027, 2.64, 22 + i * 4.5, .48, 2, '#799aa4');
    for (let i = 0; i < 3; i++) enamel(ctx, x + .54, 2.24 + i * .13, 30, .057, 21, '#50717b', true);
    solid(ctx, x + .03, 2.21, .48, .40, 67, 6, 'metal');
    rotor(ctx, x + .27, 2.41, 78, 17, spin * 3.6, 'metal');
    pipe(ctx, [[x + .27, 2.02, 60], [x + .27, 2.18, 60]], accent, 8);
  }
  solid(ctx, 1.14, 2.30, .72, .36, 15, 26, 'white');
  solid(ctx, 1.19, 2.33, .62, .30, 41, 6, 'metal');
  plan(ctx, 1.23, 2.36, .54, .24, '#f78d1b', '#883c17', 47.3);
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
  paintedSleeve(ctx, .44, .42, 90, 22.4, level >= 2 ? '#00938c' : '#167baa', 9);
  paintedSleeve(ctx, .44, .42, 32, 24.3, level >= 2 ? '#05968b' : '#167baa', 5);
  paintedSleeve(ctx, .44, .42, 100, 26, '#f17c2a', 3);
  if (level >= 2) light(ctx, .44, .42, 66, '#a8ecea', active ? .6 + Math.sin(t * 2) * .2 : .3, 2.4);
  pipe(ctx, [[.44, .62, 22], [.44, .78, 22], [.58, .78, 22]], level >= 2 ? 'teal' : 'metal', 5);
  solid(ctx, .58, .64, .28, .22, 12, 18, 'light');
  plan(ctx, .58, .64, .28, .22, '#069ca2', '#284e60', 30.2);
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
const PLASMA_RGB = {starting: '104,150,255', stable: '145,52,255', unstable: '255,39,148', shutdown: '150,152,176'};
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
function solenoidWindings(ctx, px, py, r, height, turns) {
  for (let i = 0; i < turns; i++) {
    const y = py - 4 - i * (height - 8) / (turns - 1);
    ellipseStroke(ctx, px, y, r, r * .45, '#7c3b23', 4.5, 0, Math.PI);
    ellipseStroke(ctx, px, y - 1, r, r * .45, '#f39b52', 2.4, 0, Math.PI);
  }
  ctx.fillStyle = '#e0e7e3';
  ctx.fillRect(px - r * .68, py - height + r * .36, r * .18, height);
  ctx.fillStyle = '#586f81';
  ctx.fillRect(px + r * .53, py - height + r * .36, r * .18, height);
}
function coilClamps(ctx, c, size, base, count, magnets) {
  // Copper laminations and a ceramic strip on each field magnet.
  const x = c.x - size, y = c.y + size;
  enamel(ctx, x, y, base, size * 2, count * 7, '#773c26');
  for (let i = 0; i < count; i++) enamel(ctx, x, y, base + i * 7 + 1.5, size * 2, 3.6,
    magnets ? '#00ddff' : '#ff9625');
  enamel(ctx, c.x + size, c.y - size * .5, base, size * .7, count * 7, magnets ? '#083f94' : '#a3381e', true);
  enamel(ctx, c.x + size, c.y + size * .28, base, size * .66, count * 7, magnets ? '#147be5' : '#ff7318', true);
  enamel(ctx, x, y, base + count * 7 + 1, size * 2, 4, '#263955');
}
/* The plasma as a ring of light, radius rx on screen, line widths times w. */
function plasmaRing(ctx, px, py, rx, t, plasma, stability, phase, w) {
  const p = clamp(plasma, 0, 1), ry = rx * .48;
  // The vacuum chamber and radial shield tiles remain visible when cold.
  ellipseStroke(ctx, px, py, rx, ry, '#0c1330', 19 * w);
  const segments = w > 1 ? 16 : 12, arc = 2 * Math.PI / segments;
  for (let i = 0; i < segments; i++) {
    const a = arc * i;
    ellipseStroke(ctx, px, py, rx + 10 * w, ry + 4.8 * w, i % 2 ? '#8299ac' : '#e4eff0',
      3.2 * w, a + .045, a + arc - .045);
  }
  if (!phase || phase === 'offline' || plasma <= .005) return;
  let glow = phase === 'starting' ? .25 + .6 * p : phase === 'shutdown' ? p * 1.4 : .45 + .5 * p * (.6 + .4 * stability);
  if (phase === 'unstable') glow *= .62 + .38 * Math.sin(t * 23) * Math.sin(t * 7.3);
  else if (phase === 'stable') glow *= .93 + .07 * Math.sin(t * 2.1);
  ctx.save();
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow * .20), 23 * w);
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow * .45), 14 * w);
  ellipseStroke(ctx, px, py, rx, ry, plasmaTint(phase, glow), 11 * w);
  if (phase === 'stable' || phase === 'unstable') {
    const colour = phase === 'stable' ? '#48ecff' : '#ffac45';
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * .4 - t * .63;
      ellipseStroke(ctx, px, py, rx - w * 6, ry - w * 3, colour, 3.6 * w, a, a + .76);
      ellipseStroke(ctx, px, py, rx + w * 6, ry + w * 3, '#ff7bdb', 3.6 * w, -a, -a + .59);
    }
  }
  if (phase !== 'shutdown') {
    ctx.save(); ctx.globalAlpha *= clamp(glow, 0, 1);
    ellipseStroke(ctx, px, py, rx, ry, '#ffeaff', 1.8 * w);
    // During ignition a narrow pre-heating arc grows with actual plasma.
    if (phase === 'starting') ellipseStroke(ctx, px, py, rx - 5 * w, ry - 2.4 * w,
      '#8cceff', 2 * w, t * 2, t * 2 + 2 * Math.PI * p);
    ctx.restore();
  }
  if (phase === 'stable' || phase === 'unstable') {
    const a = t * (phase === 'stable' ? 1.25 : 3.1);
    const packets = w > 1 ? 3 : 2;
    const flare = phase === 'stable' ? '#e79aff' : '#ff8bde';
    ellipseStroke(ctx, px, py, rx + 4 * w, ry + 2 * w, flare, 2 * w, -a, -a + 1.6);
    ellipseStroke(ctx, px, py, rx, ry, flare, 5 * w, a, a + .9);
    if (w > 1) ellipseStroke(ctx, px, py, rx, ry, flare, 3 * w, a + Math.PI, a + Math.PI + .7);
    for (let i = 0; i < packets; i++) {
      const angle = a + i * Math.PI * 2 / packets;
      ellipseStroke(ctx, px, py, rx - 5 * w, ry - 2.4 * w, plasmaTint(phase, glow), 2.8 * w, angle - .7, angle);
      const x = px + rx * Math.cos(angle), y = py + ry * Math.sin(angle);
      oval(ctx, x, y, 9 * w, 6 * w, plasmaTint(phase, glow * .52));
      ellipseStroke(ctx, px, py, rx, ry, '#fff3ff', 2.8 * w, angle - .7, angle);
      oval(ctx, x, y, 4 * w, 2.6 * w, '#fff8fe');
    }
  }
  ctx.restore();
}
// An armoured jacket around the vacuum chamber. The deck stays coloured
// when cold. Only the running field lights the recessed viewing ports.
function vacuumJacket(ctx, centre, z, r, live, t, phase) {
  ctx.lineCap = 'butt';
  const py = centre * 2 * ISO_Y - z, n = centre === 2 ? 12 : 8;
  const trim = centre === 2 ? '#7027c4' : '#2355c3';
  ellipseStroke(ctx, 0, py, r, r * .45, '#182449', 24, .01, Math.PI - .01);
  ellipseStroke(ctx, 0, py + 11, r, r * .45, '#ff901c', 3.5, .01, Math.PI - .01);
  for (let i = 0; i < n; i++) {
    const a = (i + .055) * Math.PI / n, b = (i + .945) * Math.PI / n;
    ellipseStroke(ctx, 0, py, r, r * .45, trim, 18, a, b);
    ellipseStroke(ctx, 0, py - 2, r, r * .45, '#162344', 10, a + .025, b - .025);
    if (live) {
      const crest = Math.sin(t * 3.6 + i * .94);
      ellipseStroke(ctx, 0, py - 2, r, r * .45, phase === 'unstable' ? '#ff5daa' :
        (crest > .62 ? '#f1ffff' : crest > -.15 ? '#37ecff' : '#2885f5'), 6, a + .038, b - .038);
    }
  }
}
function tokamakCoil(ctx, c, magnets) {
  solid(ctx, c.x - .06, c.y - .06, .12, .12, 24, 50, 'metal');
  solid(ctx, c.x - .065, c.y - .065, .13, .13, 74, 4, magnets ? 'blue' : 'light');
  coilClamps(ctx, c, .06, 34, 5, magnets);
}
// The late buildings share a set of bolted deck plates. A dark recess
// under each assembly and a bright lip separate its outline from the deck.
function serviceDeck(ctx, half, z, radius) {
  const py = half * 2 * ISO_Y - z;
  oval(ctx, 0, py + 2, radius, radius * .48, '#526e7e38', '#435f72', 2.6);
  ellipseStroke(ctx, 0, py, radius, radius * .48, '#f3f9f6', 1.6);
  ellipseStroke(ctx, 0, py, radius - 8, (radius - 8) * .48, '#556f80', 2.1);
  const arc = Math.PI / 8;
  ctx.beginPath();
  for (let k = 0; k < 16; k++) {
    const c = Math.cos(arc * k), d = Math.sin(arc * k) * .48;
    ctx.moveTo(c * (radius - 24), py + d * (radius - 24));
    ctx.lineTo(c * radius, py + d * radius);
  }
  ctx.lineWidth = 1.6; ctx.strokeStyle = '#5b7586'; ctx.stroke();
  for (let k = 0; k < 8; k++) {
    const angle = arc * (k * 2 + .14);
    ellipseStroke(ctx, 0, py, radius - 4, (radius - 4) * .48, '#fcbb45', 3.5, angle, angle + .20);
    const x = Math.cos(angle + .44) * (radius - 4), y = py + Math.sin(angle + .44) * (radius - 4) * .48;
    oval(ctx, x, y, 2, 1.2, '#344c5b', '#eef6f5');
  }
}
// An outboard safety rail. Feet land on the deck, with the top rail in gold.
function safetyRail(ctx, x, y, z, span, right = false) {
  const px = (x - y) * ISO_X, py = (x + y) * ISO_Y - z;
  const dx = span * ISO_X * (right ? -1 : 1), dy = span * ISO_Y;
  ctx.beginPath();
  ctx.moveTo(px, py - 6); ctx.lineTo(px + dx, py + dy - 6);
  for (let i = 0; i <= 3; i++) {
    const bx = px + i * dx / 3, by = py + i * dy / 3;
    ctx.moveTo(bx, by); ctx.lineTo(bx, by - 13);
  }
  ctx.strokeStyle = '#385469'; ctx.lineWidth = 2.2; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(px, py - 13); ctx.lineTo(px + dx, py + dy - 13);
  ctx.strokeStyle = '#805027'; ctx.lineWidth = 3.4; ctx.stroke();
  ctx.strokeStyle = '#ffc445'; ctx.lineWidth = 2; ctx.stroke();
}
// Shallow roof cassette with a fan in a dark surround, slots and an access seam.
function exhaustRoof(ctx, x, y, z, width, depth, t, running, accent) {
  const fanX = x + depth * .5, fanY = y + depth * .5;
  const r = depth * 35;
  plan(ctx, x + .02, y + .02, width - .04, depth - .04, '#9eb2bd', '#506474', z + .5);
  const step = (width - depth - .05) / 6;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const slot = x + depth + step * (i + .3);
    const px = (slot - y - depth * .18) * ISO_X, py = (slot + y + depth * .18) * ISO_Y - z - 1;
    ctx.moveTo(px, py); ctx.lineTo(px - depth * .64 * ISO_X, py + depth * .64 * ISO_Y);
  }
  ctx.strokeStyle = '#344d64'; ctx.lineWidth = Math.min(3.2, step * 55); ctx.stroke();
  rotor(ctx, fanX, fanY, z + 4, r, running ? t * 2.8 : 0, accent);
}
// A ribbed heat exchanger panel with a pair of painted corner guards.
function heatExchanger(ctx, x, y, z, width, height, right = false) {
  enamel(ctx, x, y, z, width, height, '#283e54', right);
  const n = Math.max(3, Math.floor(width * 11));
  for (let i = 0; i < n; i++) {
    const f = (i + .22) * width / n;
    enamel(ctx, right ? x : x + f, right ? y + f : y, z + 1.5, width / n * .45, height - 3,
      i === 0 || i === n - 1 ? '#dca14d' : '#91a9b8', right);
  }
}
function tokamakArt(ctx, t, mods, plasma, stability, phase) {
  const centre = TOKAMAK_CENTRE, depth = centre * 2;
  // Plinth and deck.
  solid(ctx, .2, .2, 2.6, 2.6, 15, 9, 'dark');
  solid(ctx, .26, .26, 2.48, 2.48, 24, 5, 'light');
  const live = phase === 'stable' || phase === 'unstable';
  serviceDeck(ctx, centre, 29, 115);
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
  exhaustRoof(ctx, 2.05, .39, 63, .56, .34, t, live, 'purple');
  heatExchanger(ctx, 2.08, .76, 36, .48, 17);
  vents(ctx, 2.64, .42, 44, 3, .3, 'right');
  // Coils behind the vessel's middle, then the vessel, then the rest.
  let i = 0;
  for (; i < TOKAMAK_COILS.length && TOKAMAK_COILS[i].x + TOKAMAK_COILS[i].y < depth; i++) tokamakCoil(ctx, TOKAMAK_COILS[i], mods?.magnets);
  cylinder(ctx, centre, centre, 29, 10, 74, 'metal', 76);
  cylinder(ctx, centre, centre, 39, 34, 70, 'white', 74);
  vacuumJacket(ctx, centre, 56, 72, live, t, phase);
  const [px, py] = floorPoint(centre, centre, 73);
  oval(ctx, px, py, 70, 33.6, '#e8ece6', '#9aa79c');
  oval(ctx, px, py, 57, 27.4, '#39434a', '#58646a');
  ellipseStroke(ctx, px, py, 66, 31.68, '#313e6e', 6);
  ellipseStroke(ctx, px, py, 66, 31.68, live ? '#c050ff' : '#576790', 3);
  plasmaRing(ctx, px, py, 44, t, plasma, stability, phase, 1);
  oval(ctx, px, py, 30, 14.4, '#cfd6cf', '#8e9b91');
  // The central solenoid.
  cylinder(ctx, centre, centre, 73, 34, 15, 'metal');
  solenoidWindings(ctx, px, py, 15, 34, 6);
  cylinder(ctx, centre, centre, 107, 5, 17, 'white');
  const lamp = phase === 'stable' ? '#56faff' : phase === 'starting' ? '#8fb6ff' : phase === 'unstable' ? '#e28be8' : '#c9cfc6';
  oval(ctx, px, py - 39, 13, 5.85, '#222955', '#596594', 2);
  if (live) ellipseStroke(ctx, px, py - 39, 10, 4.50, '#47edff', 3, t * 1.8, t * 1.8 + 4.9);
  light(ctx, centre, centre, 115, lamp, phase && phase !== 'offline' && phase !== 'shutdown' ? .7 + .25 * Math.sin(t * 3) : .4, 4);
  for (; i < TOKAMAK_COILS.length; i++) tokamakCoil(ctx, TOKAMAK_COILS[i], mods?.magnets);
  // The heating beam line, on the right, longer with Improved plasma heating.
  solid(ctx, 2.38, 1.28, .38, .44, 24, 34, 'white');
  solid(ctx, 2.41, 1.31, .32, .38, 58, 4, 'metal');
  heatExchanger(ctx, 2.76, 1.34, 32, .32, 20, true);
  enamel(ctx, 2.4, 1.72, 48, .34, 6, mods?.heating ? '#9c64da' : '#57788f');
  pipe(ctx, TOKAMAK_BEAM, mods?.heating ? 'purple' : 'metal', 7);
  if (mods?.heating) {
    solid(ctx, 2.42, 2.0, .3, .34, 24, 28, 'white');
    pipe(ctx, TOKAMAK_BEAM_2, 'purple', 6);
  }
  // Fuel injectors on the left, doubled by Fuel injection optimisation.
  pipe(ctx, TOKAMAK_INJECTOR, mods?.injection ? 'teal' : 'metal', 4);
  if (mods?.injection) pipe(ctx, TOKAMAK_INJECTOR_2, 'teal', 4);
  cylinder(ctx, .42, 1.62, 29, 22, 9, 'light');
  jacket(ctx, .42, 1.62, 36, 9, '#247884', 3);
  jacket(ctx, .42, 1.62, 46, 9, '#247884', 3);
  safetyRail(ctx, .38, 2.69, 29, .57);
  safetyRail(ctx, 2.68, 1.97, 29, .66, true);
  // The control desk on the front edge, lamps lit by state.
  solid(ctx, 1.08, 2.5, .86, .24, 24, 16, 'white');
  exhaustRoof(ctx, 1.08, 2.5, 40, .86, .24, t + .6, live, 'purple');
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
  coilClamps(ctx, c, .08, 40, 6, magnets);
}
function fusionPlantArt(ctx, t, mods, plasma, stability, phase) {
  const centre = FUSION_CENTRE, live = phase === 'stable' || phase === 'unstable';
  solid(ctx, .15, .15, 3.7, 3.7, 15, 10, 'dark');
  solid(ctx, .22, .22, 3.56, 3.56, 25, 5, 'light');
  serviceDeck(ctx, centre, 30, 157);
  if (live) {
    const [gx, gy] = floorPoint(centre, centre, 30);
    oval(ctx, gx, gy, 170, 81, plasmaTint(phase, .06 + .06 * stability));
  }
  // Behind: two cooling towers, steaming while the plasma burns, and a switch house.
  coolingTower(ctx, .62, .66, t, live, true);
  coolingTower(ctx, 1.55, .42, t + .3, live, true);
  solid(ctx, 2.55, .32, 1.05, .62, 30, 40, 'white');
  solid(ctx, 2.59, .36, .97, .54, 70, 5, 'metal');
  exhaustRoof(ctx, 2.59, .36, 75, .97, .54, t, live, 'purple');
  heatExchanger(ctx, 2.62, .94, 36, .57, 25);
  enamel(ctx, 3.25, .94, 31, .28, 29, '#426177');
  enamel(ctx, 3.28, .94, 31, .22, 26, '#aabfcc');
  enamel(ctx, 3.31, .94, 49, .16, 6, '#1e3e54');
  enamel(ctx, 2.56, .94, 61, 1.03, 9, '#702ac8');
  enamel(ctx, 3.6, .32, 61, .62, 9, '#421c82', true);
  safetyRail(ctx, 2.64, .91, 70, .90);
  vents(ctx, 3.6, .4, 52, 4, .46, 'right');
  // The containment ring, then the coils behind the vessel's middle.
  cylinder(ctx, centre, centre, 30, 18, 118, 'light', 122);
  jacket(ctx, centre, centre, 36, 121, '#324862', 6);
  jacket(ctx, centre, centre, 39, 120, '#bd743d', 2);
  let i = 0;
  for (; i < FUSION_COILS.length && FUSION_COILS[i].x + FUSION_COILS[i].y < centre * 2; i++) fusionCoil(ctx, FUSION_COILS[i], mods?.magnets);
  cylinder(ctx, centre, centre, 36, 12, 100, 'metal', 103);
  cylinder(ctx, centre, centre, 48, 40, 95, 'white', 99);
  vacuumJacket(ctx, centre, 71, 97, live, t, phase);
  const [px, py] = floorPoint(centre, centre, 88);
  oval(ctx, px, py, 95, 45.6, '#e8ece6', '#9aa79c');
  oval(ctx, px, py, 79, 37.9, '#353f47', '#56626a');
  ellipseStroke(ctx, px, py, 91, 43.68, '#313e6e', 6);
  ellipseStroke(ctx, px, py, 91, 43.68, live ? '#c050ff' : '#576790', 3);
  plasmaRing(ctx, px, py, 61, t, plasma, stability, phase, 1.35);
  oval(ctx, px, py, 41, 19.7, '#cfd6cf', '#8e9b91');
  cylinder(ctx, centre, centre, 88, 46, 21, 'metal');
  solenoidWindings(ctx, px, py, 21, 46, 8);
  cylinder(ctx, centre, centre, 134, 6, 23, 'white');
  const lamp = phase === 'stable' ? '#56faff' : phase === 'starting' ? '#8fb6ff' : phase === 'unstable' ? '#e28be8' : '#c9cfc6';
  oval(ctx, px, py - 52, 19, 8.55, '#222955', '#596594', 2);
  if (live) ellipseStroke(ctx, px, py - 52, 16, 7.20, '#47edff', 3, t * 1.8, t * 1.8 + 4.9);
  light(ctx, centre, centre, 143, lamp, phase && phase !== 'offline' && phase !== 'shutdown' ? .7 + .25 * Math.sin(t * 3) : .4, 5);
  for (; i < FUSION_COILS.length; i++) fusionCoil(ctx, FUSION_COILS[i], mods?.magnets);
  // Heating beam lines, right and left; purple with Advanced plasma heating.
  for (let k = 0; k < FUSION_BEAMS.length; k++) {
    const [x, y] = FUSION_BEAMS[k];
    solid(ctx, x - .2, y - .2, .42, .42, 30, 30, 'white');
    heatExchanger(ctx, x + .22, y - .13, 35, .28, 19, true);
    enamel(ctx, x - .17, y + .22, 34, .36, 4, mods?.heating ? '#8c4abb' : '#426c81');
    plan(ctx, x - .13, y - .13, .28, .28, '#7e94a7', '#495b73', 60.3);
    light(ctx, x, y, 61, live ? '#caa2ff' : '#78929f', live ? .8 + .2 * Math.sin(t * 4 + k) : .55, 5);
    pipe(ctx, FUSION_BEAM_LINES[k], mods?.heating ? 'purple' : 'metal', 8);
  }
  // Fuel lines from the back corner, teal with the Optimised fuel cycle.
  pipe(ctx, FUSION_FUEL_LINE, mods?.fuel ? 'teal' : 'metal', 5);
  cylinder(ctx, .45, 1.5, 30, 26, 11, 'light');
  jacket(ctx, .45, 1.5, 37, 11, '#247884', 4);
  jacket(ctx, .45, 1.5, 49, 11, '#247884', 4);
  safetyRail(ctx, 1.78, 3.67, 30, .82);
  safetyRail(ctx, 3.69, 2.28, 30, .94, true);
  // Transformer yard and busbars to the grid.
  for (const [x, y] of FUSION_TRANSFORMERS) {
    solid(ctx, x, y, .5, .34, 30, 24, 'metal');
    for (let slot = 0; slot < 6; slot++) enamel(ctx, x + .035 + slot * .077, y + .34, 34, .042, 16, '#253f58');
    for (const dx of FUSION_BUSHINGS) cylinder(ctx, x + dx, y + .17, 54, 10, 3, 'white');
  }
  pipe(ctx, FUSION_BUSBARS[0], 'copper', 6);
  pipe(ctx, FUSION_BUSBARS[1], 'copper', 6);
  // The control building with its lamp row.
  solid(ctx, .45, 3.05, 1.2, .52, 30, 26, 'white');
  solid(ctx, .49, 3.09, 1.12, .44, 56, 4, 'metal');
  exhaustRoof(ctx, .49, 3.09, 60, 1.12, .44, t + .6, live, 'purple');
  heatExchanger(ctx, 1.65, 3.12, 34, .37, 17, true);
  enamel(ctx, .45, 3.57, 45, 1.20, 10, '#702ac8');
  enamel(ctx, .45, 3.57, 52, 1.20, 3, '#db81ff');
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
   blue-white field inside it while it is online. The larger coils and
   the remote coils draw their fields in opposite directions. */
const PORTAL_BLUE = Array.from({length: 21}, (_, i) => 'rgba(150,198,255,' + i / 20 + ')');
const PORTAL_WHITE = Array.from({length: 21}, (_, i) => 'rgba(236,246,255,' + i / 20 + ')');
const portalTint = (alpha, white = false) => (white ? PORTAL_WHITE : PORTAL_BLUE)[Math.round(clamp(alpha, 0, 1) * 20)];
// A cradle on the centre plinth, with two diagonal braces that meet
// the ring at the lower quadrants and two ties back to the pylons.
function portalCradle(ctx, cy, r, w, active) {
  const plate = cy + r + 4 * w, post = r + 23 * w;
  oval(ctx, 0, plate + 4 * w, 52 * w, 11 * w, '#2339526e');
  for (let side = -1; side <= 1; side += 2) {
    ctx.beginPath();
    ctx.moveTo(side * (r + 2 * w), cy); ctx.lineTo(side * post, cy);
    ctx.moveTo(side * 28 * w, plate + 3 * w); ctx.lineTo(side * r * .65, cy + r * .76);
    ctx.strokeStyle = '#223d54'; ctx.lineWidth = 15 * w; ctx.stroke();
    ctx.strokeStyle = '#8098a8'; ctx.lineWidth = 11 * w; ctx.stroke();
    ctx.strokeStyle = '#d0e1e4'; ctx.lineWidth = 3 * w; ctx.stroke();
  }
  ctx.fillStyle = '#273e55'; ctx.fillRect(-40 * w, plate, 80 * w, 10 * w);
  ctx.fillStyle = '#718c9b'; ctx.fillRect(-40 * w, plate + w, 80 * w, 3 * w);
  ctx.fillStyle = active ? '#59f7ff' : '#688092'; ctx.fillRect(-20 * w, plate + 5 * w, 40 * w, 2.8 * w);
  for (let i = 0; i < 4; i++) {
    const x = (i < 2 ? -1 : 1) * (26 + 9 * (i % 2)) * w;
    oval(ctx, x, plate + 5 * w, 2.3 * w, 2.3 * w, '#e7973b', '#152e44');
  }
}
function portalSpill(ctx, py, w, t) {
  // Soft reflection across the deck and the lower lip of the ring.
  ctx.save(); ctx.translate(0, py); ctx.scale(w, w * .4);
  const spread = ctx.createRadialGradient(0, 0, 5, 0, 0, 122);
  spread.addColorStop(0, '#91ffffec'); spread.addColorStop(.54, '#33c9fb75'); spread.addColorStop(1, '#1377ef00');
  ctx.globalAlpha *= .84 + .16 * Math.sin(t * 3);
  oval(ctx, 0, 0, 122, 122, spread);
  ctx.restore();
}
function portalRing(ctx, cx, cy, r, t, active, charge, w) {
  ctx.save();
  ctx.lineCap = 'butt';
  const bore = r - 8 * w;
  portalCradle(ctx, cy, r, w, active);
  ellipseStroke(ctx, cx + 4 * w, cy - 3 * w, r, r, '#24394e', 16 * w);
  oval(ctx, cx, cy, r, r, active ? '#123b79' : '#18293c');
  if (active) {
    // Nested rings recede into the field. A different flow direction
    // distinguishes the central machine from its smaller remote terminal.
    const direction = w < 1 ? -1 : 1;
    const coreX = cx + 8 * w, coreY = cy - 8 * w;
    const field = ctx.createRadialGradient(coreX, coreY, 2 * w, cx, cy, bore);
    field.addColorStop(0, '#f0ffff'); field.addColorStop(.15, '#79fcff');
    field.addColorStop(.34, w < 1 ? '#00d9ad' : '#00b7ff');
    field.addColorStop(.64, w < 1 ? '#006777' : '#2438cb');
    field.addColorStop(.88, w < 1 ? '#07334b' : '#260e69'); field.addColorStop(1, '#1ecce5');
    oval(ctx, cx, cy, bore, bore, field);
    for (let i = 0; i < 4; i++) {
      // Fine, curved filaments stream from the throat to the outer frame.
      const a = i * Math.PI / 2 + t * .8 * direction;
      const c = Math.cos(a) * bore, d = Math.sin(a) * bore;
      const bend = direction * (.64 + .10 * Math.sin(t * 2 + i));
      ctx.beginPath(); ctx.moveTo(coreX, coreY);
      ctx.bezierCurveTo(coreX - c * .32 + d * .15, coreY - d * .32 - c * .15,
        cx + c * .46 + d * bend, cy + d * .46 - c * bend, cx + c * .94, cy + d * .94);
      ctx.strokeStyle = '#3eeeff4d'; ctx.lineWidth = 7 * w; ctx.stroke();
      ctx.strokeStyle = '#ccffffc7'; ctx.lineWidth = 1.6 * w; ctx.stroke();
    }
    // Bright flecks rotate down the throat on the same side as the field.
    // They recede towards the offset vanishing point without random noise.
    for (let i = 0; i < 16; i++) {
      const age = (i * .618 + t * .36) % 1;
      const angle = i * 2.4 + age * 4 * direction;
      const orbit = bore * (.90 - .79 * age);
      const x = cx + age * 8 * w + orbit * Math.cos(angle);
      const y = cy - age * 8 * w + orbit * Math.sin(angle);
      const radius = w * (1.6 + Math.sin(age * Math.PI) * 1.6);
      oval(ctx, x, y, radius, radius, i % 3 ? '#83fdff' : '#ffc679');
    }
    for (let i = 0; i < 5; i++) {
      const motion = (i + t * 1.55 * direction) / 5, f = motion - Math.floor(motion);
      const offset = (1 - f) * 8 * w, rr = bore * (.12 + f * .85);
      const glow = Math.sin(f * Math.PI);
      ellipseStroke(ctx, cx + offset, cy - offset, rr, rr, portalTint(glow * .55), 2 * w);
    }
    for (let i = 0; i < 6; i++) {
      const a = t * direction * (i % 2 ? 1.7 : 1.25) + i * Math.PI / 3;
      const rr = bore * (i % 2 ? .68 : .88);
      ellipseStroke(ctx, cx, cy, rr, rr, portalTint(.8, true), (i % 2 ? 2 : 3) * w, a, a + .78);
      oval(ctx, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 2.6 * w, 2.6 * w, '#ebffff');
    }
    // A small, dark throat gives the pale spiral a readable centre.
    oval(ctx, coreX, coreY, 11 * w, 11 * w, w < 1 ? '#086b78' : '#155196', '#a4ffff', 1.3 * w);
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const angle = (i * .28 + t * 1.4) * direction;
      const radius = (.55 + i * .28) * w;
      const x = coreX + Math.cos(angle) * radius, y = coreY + Math.sin(angle) * radius;
      if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    }
    ctx.strokeStyle = '#dcffff'; ctx.lineWidth = 1.65 * w; ctx.stroke();
  } else {
    // Closed iris. An energising machine shows its charge on the bezel only.
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + bore * Math.cos(angle), cy + bore * Math.sin(angle));
      ctx.lineTo(cx + bore * .28 * Math.cos(angle + 1), cy + bore * .28 * Math.sin(angle + 1));
      ctx.strokeStyle = '#425871'; ctx.lineWidth = 2 * w; ctx.stroke();
    }
    oval(ctx, cx, cy, bore * .3, bore * .3, '#101e2e', '#526b7c', 3 * w);
  }
  ellipseStroke(ctx, cx, cy, r, r, '#dae2de', 15 * w);
  ellipseStroke(ctx, cx, cy, r, r, '#354d63', 9 * w);
  ellipseStroke(ctx, cx, cy, r + 7 * w, r + 7 * w, '#22374f', 3 * w);
  // Keyed copper locking dogs outside the twelve charge segments.
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    ellipseStroke(ctx, cx, cy, r + 8 * w, r + 8 * w, '#273353', 8 * w, a - .106, a + .106);
    ellipseStroke(ctx, cx, cy, r + 8 * w, r + 8 * w, i % 3 ? '#f38829' : '#ffbb25', 5 * w, a - .08, a + .08);
  }
  ellipseStroke(ctx, cx, cy, r + 6 * w, r + 6 * w, '#fcfff9', 1.5 * w, Math.PI, Math.PI * 1.83);
  if (active) ellipseStroke(ctx, cx, cy, r - 4 * w, r - 4 * w, '#caffff', 1.6 * w, .25, 2.89);
  ellipseStroke(ctx, cx, cy, bore, bore, active ? '#70f6ff' : '#678599', 2.8 * w);
  const lit = active ? 12 : Math.floor(clamp(charge, 0, 1) * 12 + 1e-9);
  for (let i = 0; i < 12; i++) {
    const a = i / 12 * Math.PI * 2 - Math.PI / 2;
    const glow = i < lit ? (active ? .8 + .2 * Math.sin(t * 3 + i) : .85) : 0;
    ellipseStroke(ctx, cx, cy, r, r, glow ? (active ? '#34e7fc' : '#60acff') : '#687e90', 7 * w, a + .09, a + .43);
    if (glow) ellipseStroke(ctx, cx, cy, r, r, portalTint(glow, true), 3 * w, a + .09, a + .43);
    const bx = cx + Math.cos(a) * r, by = cy + Math.sin(a) * r;
    oval(ctx, bx, by, 5.2 * w, 5.2 * w, i % 3 ? '#c7d5d8' : '#f19345', '#263c55', w);
    oval(ctx, bx, by, 2.25 * w, 2.25 * w, '#294052');
  }
  ctx.restore();
}
function portalPylon(ctx, x, y, z, h, t, active, charge) {
  solid(ctx, x, y, .2, .2, z, h, 'white');
  solid(ctx, x - .02, y - .02, .24, .24, z + h, 5, 'metal');
  vents(ctx, x + .2, y + .03, z + h * .45, 4, .14, 'right');
  enamel(ctx, x, y + .2, z, .2, h, '#17386a');
  enamel(ctx, x + .2, y, z + h * .61, .20, h * .22, '#105bcb', true);
  enamel(ctx, x + .034, y + .2, z + 8, .132, h - 16, '#0d1a39');
  for (let i = 0; i < 6; i++) {
    const length = (h - 20) / 6;
    const colour = active ? (Math.floor(t * 5) % 6 === i ? '#fffce3' : '#36d5eb') :
      i < Math.floor(charge * 6) ? '#68abff' : '#526679';
    enamel(ctx, x + .06, y + .2, z + 10 + i * length, .08, length - 4, colour);
  }
  enamel(ctx, x + .2, y, z + 6, .2, 14, '#ff7620', true);
  enamel(ctx, x + .2, y, z + h - 18, .2, 12, '#ff7620', true);
  enamel(ctx, x + .2, y + .02, z + 20, .15, h * .45 - 24, '#516b81', true);
  enamel(ctx, x + .2, y + .04, z + 22, .08, h * .45 - 28, '#a8b8c3', true);
  if (active) enamel(ctx, x + .012, y + .2, z + 5, .017, h - 10, '#81ffff');
  jacket(ctx, x + .1, y + .1, z + h + 6, 6, '#26394c', 2);
}
function teleporterArt(ctx, t, active, charge) {
  solid(ctx, .15, .15, 2.7, 2.7, 15, 8, 'dark');
  solid(ctx, .22, .22, 2.56, 2.56, 23, 4, 'light');
  serviceDeck(ctx, 1.5, 27, 122);
  enamel(ctx, .15, 2.85, 16, 2.7, 6, '#1253ac');
  enamel(ctx, 2.85, .15, 16, 2.7, 6, '#123d8b', true);
  for (let i = 0; i < 9; i++) {
    const along = .26 + .28 * i;
    const led = active && i === Math.floor(t * 5) % 9 ? '#f2ffff' : active ? '#36e9ff' : '#7791a3';
    enamel(ctx, along, 2.85, 17, .15, 4, led);
    enamel(ctx, 2.85, along, 17, .15, 4, led, true);
  }
  // Capacitor banks behind, and their conduits to the pylons.
  for (const [x, y] of TELEPORTER_BANKS) {
    cylinder(ctx, x, y, 27, 30, 11, 'white');
    jacket(ctx, x, y, 34, 11, '#cc753d', 4);
    jacket(ctx, x, y, 47, 11, '#cc753d', 4);
    cylinder(ctx, x, y, 57, 3, 9, 'metal');
    jacket(ctx, x, y, 41, 11, active ? '#108aec' : '#37547b', 9);
    light(ctx, x, y, 61, active ? '#35ffff' : '#516878', active ? .9 : .45, 6);
  }
  pipe(ctx, TELEPORTER_CONDUITS[0], active ? 'blue' : 'metal', 6);
  pipe(ctx, TELEPORTER_CONDUITS[1], active ? 'blue' : 'metal', 6);
  if (active) portalSpill(ctx, 3 * ISO_Y - 28, 1, t);
  // The ring stands between two pylons on a cradle.
  solid(ctx, 1.05, 1.05, .9, .9, 27, 10, 'metal');
  enamel(ctx, 1.07, 1.95, 30, .86, 4, '#374d64');
  enamel(ctx, 1.95, 1.07, 30, .86, 4, '#263a51', true);
  for (let i = 0; i < 5; i++) {
    enamel(ctx, 1.10 + i * .165, 1.95, 30, .085, 4, '#ffc14d');
    enamel(ctx, 1.95, 1.1 + i * .165, 30, .085, 4, '#e89f32', true);
  }
  portalRing(ctx, 0, 3 * ISO_Y - 112, 72, t, active, charge, 1);
  portalPylon(ctx, .78, 2.02, 27, 116, t, active, charge);
  portalPylon(ctx, 2.02, .78, 27, 116, t, active, charge);
  light(ctx, .88, 2.12, 150, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4) : .35, 4);
  light(ctx, 2.12, .88, 150, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4 + 1) : .35, 4);
  // The control desk on the front edge.
  solid(ctx, 1.1, 2.42, .8, .24, 27, 15, 'white');
  exhaustRoof(ctx, 1.1, 2.42, 42, .8, .24, t, active, 'blue');
  safetyRail(ctx, .44, 2.7, 27, .56);
  safetyRail(ctx, 2.7, .44, 27, .56, true);
  safetyRail(ctx, 2.7, 1.64, 27, .89, true);
  face(ctx, 1.14, 2.662, 30, .72, 8, '#34405a', 'left', '#7b8296');
  for (let k = 0; k < 5; k++) face(ctx, 1.18 + .13 * k, 2.666, 33, .08, 3, k < (active ? 5 : Math.round(charge * 5)) ? '#9fd0ff' : '#6f7488');
}
function terminalArt(ctx, t, active, charge) {
  solid(ctx, .12, .12, 1.76, 1.76, 12, 7, 'dark');
  solid(ctx, .18, .18, 1.64, 1.64, 19, 4, 'light');
  serviceDeck(ctx, 1, 23, 76);
  cylinder(ctx, 1.6, .38, 23, 22, 9, 'white');
  jacket(ctx, 1.6, .38, 29, 9, '#d17637', 3);
  jacket(ctx, 1.6, .38, 39, 9, '#d17637', 3);
  pipe(ctx, TERMINAL_CONDUIT, active ? 'blue' : 'metal', 5);
  if (active) portalSpill(ctx, 2 * ISO_Y - 24, .68, t);
  solid(ctx, .72, .72, .56, .56, 23, 7, 'metal');
  portalRing(ctx, 0, 2 * ISO_Y - 78, 47, t, active, charge, .7);
  portalPylon(ctx, .45, 1.35, 23, 80, t, active, charge);
  portalPylon(ctx, 1.35, .45, 23, 80, t, active, charge);
  light(ctx, .55, 1.45, 108, active ? '#bfe0ff' : '#c9cfc6', active ? .7 + .25 * Math.sin(t * 2.4) : .35, 3.4);
  safetyRail(ctx, 1.74, 1.12, 23, .56, true);
  solid(ctx, .73, 1.49, .6, .23, 23, 13, 'white');
  exhaustRoof(ctx, .73, 1.49, 36, .6, .23, t, active, 'blue');
  heatExchanger(ctx, .765, 1.72, 25, .53, 9);
}
const TELEPORTER_BANKS = [[.45, 2.45], [2.45, .45]];
const TELEPORTER_CONDUITS = [[[.50, 2.38, 34], [.9, 1.95, 34], [1.1, 1.75, 34]], [[2.38, .50, 34], [1.95, .9, 34], [1.75, 1.1, 34]]];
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
  const installed = opts.installed && !SPRITE_TRIAL.on;
  if (installed && type==='tidal') {
    oval(ctx,5,36,43,12,'#04365750');
  } else if (installed) {
    // A short cast shadow goes from the actual foot of the casing. A
    // centred shadow below the old plinth made unmounted machines float.
    const n = spec.size, start = n === 1 ? .16 : .12, end = n-start;
    const dx = Math.min(spec.height*.21,32);
    ctx.save();
    ctx.globalAlpha *= opts.shadow ?? 1;
    ctx.translate(0,-10);
    const q = (end-start)*ISO_X, mid = n*ISO_Y;
    ctx.beginPath(); ctx.moveTo(-q,mid);
    ctx.lineTo(0,start*ISO_Y*2); ctx.lineTo(q+dx,mid+3);
    ctx.lineTo(dx,end*ISO_Y*2+5); ctx.lineTo(0,end*ISO_Y*2+3); ctx.closePath();
    ctx.fillStyle='#20394548'; ctx.fill();
    ctx.restore();
  } else machineShadow(ctx, spec.size, opts.shadow ?? 1);
  if (opts.rise) ctx.translate(0, -opts.rise);
  const t = (opts.time || 0) + building.id * .27;
  // How far the rotors have turned (world.js keeps it); a still picture uses the time.
  const spin = opts.spin ?? t, power = opts.power ?? 1;
  spriteBegin(building);
  if (opts.installed && !spriteRun) {
    // A fitted machine sits on the common deck. Leave the independent
    // plinths in the catalogue, trial renders and placement ghosts.
    const n = spec.size;
    if (opts.selected || opts.hovered) {
      plan(ctx,-.04,-.04,n+.08,n+.08,opts.selected?'#d6fa97ca':'#fffffcc4',opts.selected?'#365a25':'#79916b',11);
    }
    if (n===1) {
      // Short mounting runners. Clear space for the personnel on a lab.
      if (type!=='lab' && type!=='tidal') {
        for(let i=0;i<2;i++) {
          const u=.185+i*.48;
          solid(ctx,u,.105,.115,.78,9,3,'dark');
          enamel(ctx,u,.887,10,.115,1.7,spec.color);
        }
      }
    } else {
      plan(ctx,.11,.11,n-.22,n-.22,'#425b6626','#93a59f',12);
      for (let i=0; i<3; i++) {
        plan(ctx,.12+i*.11,n-.17,.09,.08,i===1?'#233545':'#ff981c',null,13);
        plan(ctx,n-.17,.12+i*.11,.08,.09,i===1?'#233545':'#ff981c',null,13);
      }
    }
  } else machineryBase(ctx, spec.size, spec.color, opts.selected, opts.hovered);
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
  if (WORLD_ART[type]) WORLD_ART[type](ctx, t, opts.active, level, opts.sun, spin, power, installed);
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
