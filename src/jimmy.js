window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/jimmy.js');
/* Jimmy. A cowboy who turns up on the mainland every five minutes, ropes
   Ruben with a lasso, rides him flat out round the plant for a minute, gets
   off, walks behind a building and is gone. Like Ruben he changes nothing
   about the plant and is not saved.

   Plain functions over one small object, so it can be tested without the
   screen. Positions are floor tiles. He finds his way about on a grid of
   whole tiles round the plant, searched breadth first; the grid and the
   search are allocated once, here, never in the frame loop. */
const JIMMY = {
  name: 'Jimmy', note: 'Tames Ruben. Nobody knows where he comes from.',
  every: 300,        // seconds from the start of one visit to the next
  ride: 60,          // seconds on Ruben's back
  walk: 1.15,        // tiles a second on foot
  gallop: 2.7,       // tiles a second with Ruben under him
  reach: 2.4,        // how close he gets before swinging the lasso
  swing: 1.3, throw: .35, hop: .45, fade: .45, fall: .45, dazed: 1.1, // seconds
  lost: 45,          // seconds he will spend after Ruben before giving up
  retry: 10,         // seconds before trying again when there is no way in
  cover: 75,         // the shortest machine he will hide behind, in world pixels
  saddle: 9,         // how high Ruben's back is, in world pixels
  height: 31,        // for placing his label
  skin: '#d9a982', hat: '#8a5a33', hatTop: '#a06c41', band: '#4b3222', shirt: '#b8483d', shirtShade: '#8f3830',
  tuck: .29,         // from the middle of a hideout tile in to the machine's back corner
  scarf: '#e2c15a', jeans: '#4f6b8f', jeansFar: '#3e5573', boots: '#5a3b26', rope: '#c9a66b'
};

/* The floor as whole tiles, from -12 to 13 each way round Ruben's home. */
const JIMMY_GRID = 26, JIMMY_MIN = -12;
const jimmyWall = new Uint8Array(JIMMY_GRID * JIMMY_GRID);
const jimmyDist = new Int16Array(JIMMY_GRID * JIMMY_GRID);
const jimmyNext = new Int16Array(JIMMY_GRID * JIMMY_GRID);
const jimmyQueue = new Int16Array(JIMMY_GRID * JIMMY_GRID);
function jimmyCell(x, y) {
  const cx = Math.floor(x) - JIMMY_MIN, cy = Math.floor(y) - JIMMY_MIN;
  return cx < 0 || cy < 0 || cx >= JIMMY_GRID || cy >= JIMMY_GRID ? -1 : cy * JIMMY_GRID + cx;
}
const jimmyCellX = cell => cell % JIMMY_GRID + JIMMY_MIN + .5;
const jimmyCellY = cell => Math.floor(cell / JIMMY_GRID) + JIMMY_MIN + .5;
/* Machines and the fence round the plant are walls. */
function jimmyFloor(buildings) {
  const edge = RUBEN_THROW.fence - .6;
  for (let cell = 0; cell < jimmyWall.length; cell++) {
    const dx = jimmyCellX(cell) - RUBEN.homeX, dy = jimmyCellY(cell) - RUBEN.homeY;
    jimmyWall[cell] = dx * dx + dy * dy > edge * edge ? 1 : 0;
  }
  for (const b of buildings) {
    const size = MACHINES[b.type].size;
    for (let x = b.x; x < b.x + size; x++) for (let y = b.y; y < b.y + size; y++) {
      const cell = jimmyCell(x + .5, y + .5);
      if (cell >= 0) jimmyWall[cell] = 1;
    }
  }
}
/* Every tile that can be walked to from (x, y): how many steps away it is,
   and the next tile on the way back. Returns the starting tile, or -1. */
function jimmyFlood(buildings, x, y) {
  jimmyFloor(buildings);
  jimmyDist.fill(-1);
  const start = jimmyCell(x, y);
  if (start < 0) return -1;
  jimmyDist[start] = 0; jimmyNext[start] = start;
  let head = 0, tail = 0;
  jimmyQueue[tail++] = start;
  while (head < tail) {
    const cell = jimmyQueue[head++], cx = cell % JIMMY_GRID, cy = (cell - cx) / JIMMY_GRID;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= JIMMY_GRID || ny >= JIMMY_GRID) continue;
      const next = ny * JIMMY_GRID + nx;
      if (jimmyWall[next] || jimmyDist[next] >= 0) continue;
      jimmyDist[next] = jimmyDist[cell] + 1; jimmyNext[next] = cell;
      jimmyQueue[tail++] = next;
    }
  }
  return start;
}
/* After a flood: the way from tile `cell` back to where it began. */
function jimmyRouteBack(j, cell) {
  j.pathLength = 0; j.pathAt = 0; j.stuck = 0;
  if (cell < 0 || jimmyDist[cell] < 0) return false;
  while (jimmyNext[cell] !== cell) { cell = jimmyNext[cell]; j.path[j.pathLength++] = cell; }
  return true;
}
/* After a flood: the way from where it began out to tile `cell`. */
function jimmyRouteOut(j, cell) {
  j.pathLength = 0; j.pathAt = 0; j.stuck = 0;
  if (cell < 0 || jimmyDist[cell] < 0) return false;
  const length = jimmyDist[cell];
  for (let i = length - 1; i >= 0; i--) { j.path[i] = cell; cell = jimmyNext[cell]; }
  j.pathLength = length;
  return true;
}
/* After a flood: a tile straight behind a tall machine, between lo and hi
   steps away. One at random, or -1. Pressed up against the machine's back
   corner (JIMMY.tuck further in) he is hidden by it completely: from the
   middle of the tile his hat shows over the top, as the machines are drawn
   a little inside their tiles. */
function jimmyHideout(buildings, lo, hi, random, avoid = -1) {
  let chosen = -1, count = 0;
  for (const b of buildings) {
    if (MACHINES[b.type].height < JIMMY.cover) continue;
    const cell = jimmyCell(b.x - .5, b.y - .5), d = cell < 0 ? -1 : jimmyDist[cell];
    if (d < lo || d > hi || cell === avoid) continue;
    if (random() * ++count < 1) chosen = cell;
  }
  return chosen;
}
/* After a flood: any open tile between lo and hi steps away, or -1. */
function jimmyOpenFloor(lo, hi, random) {
  let chosen = -1, count = 0;
  for (let cell = 0; cell < jimmyDist.length; cell++) {
    const d = jimmyDist[cell];
    if (d < lo || d > hi) continue;
    if (random() * ++count < 1) chosen = cell;
  }
  return chosen;
}
/* Ruben on the floor and his own man: crawling, stopped, or fallen over. */
function rubenFree(r) { return r.mode === 'crawl' || r.mode === 'pause' || r.mode === 'bump' || r.mode === 'down'; }

function freshJimmy() {
  return {
    mode: 'away', wait: JIMMY.every, timer: 0, route: 0, stuck: 0,
    x: 0, y: 0, z: 0, heading: 0, facing: 1, step: 0, phase: 0, fade: 0, angle: 0, rope: 0, speed: 0,
    fromX: 0, fromY: 0, toX: 0, toY: 0, ropeX: 0, ropeY: 0,
    path: new Int16Array(JIMMY_GRID * JIMMY_GRID), pathLength: 0, pathAt: 0, hideout: -1, hidden: false,
    // What he has been up to, for the tests.
    visits: 0, catches: 0, rides: 0, riding: 0, falls: 0, gone: 0, hiddenGone: 0, giveUps: 0
  };
}
/* One step along his path for `who`: Jimmy on foot, or Ruben with Jimmy on
   his back. Turns at most `turn` radians a second and slows for sharp
   bends. Machines stop him as they stop Ruben. True once at the end. */
function jimmyFollow(j, who, buildings, speed, turn, dt) {
  if (j.pathAt >= j.pathLength) return true;
  const cell = j.path[j.pathAt], last = j.pathAt === j.pathLength - 1;
  const dx = jimmyCellX(cell) - who.x, dy = jimmyCellY(cell) - who.y, far = Math.hypot(dx, dy);
  if (far < (last ? .06 : .32)) { j.pathAt++; return j.pathAt >= j.pathLength; }
  const diff = turnToward(j.heading, Math.atan2(dy, dx));
  j.heading += clamp(diff, -turn * dt, turn * dt);
  const pace = speed * Math.max(.35, Math.cos(Math.min(Math.abs(diff), Math.PI / 2)));
  const move = Math.min(pace * dt, far), x0 = who.x, y0 = who.y;
  rubenMove(who, buildings, Math.cos(j.heading) * move, Math.sin(j.heading) * move);
  const moved = Math.hypot(who.x - x0, who.y - y0);
  j.stuck = moved < move * .25 ? j.stuck + dt : 0;
  j.step += moved * 7;
  const across = who.x - x0 - (who.y - y0);
  if (Math.abs(across) > moved * .1 && moved > 1e-5) who.facing = Math.sign(across);
  return false;
}
function jimmyFace(j, x, y) {
  const across = x - j.x - (y - j.y);
  if (Math.abs(across) > .05) j.facing = Math.sign(across);
}
/* In from behind a machine some way from Ruben. */
function jimmyArrive(j, r, buildings, random) {
  const origin = jimmyFlood(buildings, r.x, r.y);
  let cell = origin < 0 ? -1 : jimmyHideout(buildings, 4, 10, random);
  if (cell < 0 && origin >= 0) cell = jimmyHideout(buildings, 2, 30, random);
  const tuck = cell >= 0 ? JIMMY.tuck : 0;
  if (cell < 0 && origin >= 0) cell = jimmyOpenFloor(4, 9, random);
  if (cell < 0) { j.wait = JIMMY.retry; return false; }
  j.x = jimmyCellX(cell) + tuck; j.y = jimmyCellY(cell) + tuck; j.z = 0;
  jimmyRouteBack(j, cell);
  j.mode = 'enter'; j.timer = 0; j.route = 1; j.fade = 0; j.angle = 0; j.rope = 0; j.speed = 0;
  j.wait = JIMMY.every; j.visits++;
  j.heading = Math.atan2(r.y - j.y, r.x - j.x);
  jimmyFace(j, r.x, r.y);
  return true;
}
/* Off to a tall machine, to vanish behind it. */
function jimmyLeave(j, buildings, random) {
  j.mode = 'leave'; j.timer = 0; j.rope = 0; j.angle = 0; j.z = 0; j.speed = 0;
  rubenUnstick(j, buildings);
  const origin = jimmyFlood(buildings, j.x, j.y);
  let cell = jimmyHideout(buildings, 3, 14, random);
  if (cell < 0) cell = jimmyHideout(buildings, 1, 60, random);
  j.hidden = cell >= 0;
  if (cell < 0) cell = jimmyOpenFloor(5, 12, random);
  if (cell < 0) cell = origin;
  j.hideout = cell;
  jimmyRouteOut(j, cell);
}
/* Grabbed out from under him: off he falls, lies there a moment, and goes. */
function jimmyThrown(j, buildings) {
  j.mode = 'fall'; j.timer = 0; j.z = JIMMY.saddle; j.rope = 0; j.speed = 0; j.falls++;
  rubenUnstick(j, buildings);
}
/* Leaving the mainland: he is gone, and comes back in a while. */
function sendJimmyAway(j) {
  if (!j || j.mode === 'away') return;
  j.mode = 'away'; j.fade = 0; j.rope = 0;
  j.wait = Math.max(j.wait, 60);
}

/* One step of Jimmy's visit. Runs after stepRuben, so with Ruben under him
   he decides where Ruben goes. */
function stepJimmy(j, r, buildings, dt, random = Math.random) {
  if (dt <= 0) return;
  j.phase += dt;
  j.wait -= dt;
  if (j.mode === 'away') {
    if (j.wait <= 0 && rubenFree(r)) jimmyArrive(j, r, buildings, random);
    return;
  }
  j.timer += dt;
  if (j.mode !== 'ride' && j.mode !== 'mount' && j.mode !== 'dismount') rubenUnstick(j, buildings);

  if (j.mode === 'enter') {
    // Out from behind the machine, after Ruben.
    j.fade = Math.min(1, j.fade + dt / JIMMY.fade);
    if (j.timer > JIMMY.lost) { j.giveUps++; jimmyLeave(j, buildings, random); return; }
    if (j.fade >= 1 && rubenFree(r) && Math.hypot(r.x - j.x, r.y - j.y) < JIMMY.reach) {
      j.mode = 'swing'; j.timer = 0; jimmyFace(j, r.x, r.y);
      return;
    }
    j.route -= dt;
    if (j.route <= 0 || j.stuck > .6) {
      j.route = 1;
      jimmyFlood(buildings, r.x, r.y);
      jimmyRouteBack(j, jimmyCell(j.x, j.y));
    }
    jimmyFollow(j, j, buildings, JIMMY.walk, 40, dt);
    return;
  }
  if (j.mode === 'swing') {
    // The loop goes round over his head until Ruben is there for the taking.
    jimmyFace(j, r.x, r.y);
    if (j.timer > JIMMY.lost) { j.giveUps++; jimmyLeave(j, buildings, random); return; }
    if (j.timer < JIMMY.swing || !rubenFree(r)) return;
    if (Math.hypot(r.x - j.x, r.y - j.y) > JIMMY.reach + 1) { j.mode = 'enter'; j.timer = 0; j.route = 0; return; }
    j.mode = 'throw'; j.timer = 0; j.rope = 0;
    return;
  }
  if (j.mode === 'throw') {
    jimmyFace(j, r.x, r.y);
    j.rope = Math.min(1, j.timer / JIMMY.throw);
    if (!rubenFree(r)) { j.mode = 'swing'; j.timer = 0; j.rope = 0; return; }  // missed
    if (j.rope < 1) return;
    // Caught.
    r.mode = 'roped'; r.gallop = 0; r.fall = 0; r.fallTime = 0; r.angle = 0; r.vx = 0; r.vy = 0;
    j.catches++;
    j.mode = 'reel'; j.timer = 0; j.route = 0;
    return;
  }
  if (r.mode !== 'roped' && (j.mode === 'reel' || j.mode === 'mount')) {
    // Someone took Ruben off him before he was on: he lets go and leaves.
    jimmyLeave(j, buildings, random);
    return;
  }
  if (j.mode === 'reel') {
    // Up the rope to Ruben.
    jimmyFace(j, r.x, r.y);
    const dx = r.x - j.x, dy = r.y - j.y, far = Math.hypot(dx, dy);
    if (far < .4 || j.timer > 8) { j.mode = 'mount'; j.timer = 0; j.fromX = j.x; j.fromY = j.y; return; }
    j.route -= dt;
    if (j.route <= 0 || j.stuck > .6) {
      j.route = 1;
      jimmyFlood(buildings, r.x, r.y);
      jimmyRouteBack(j, jimmyCell(j.x, j.y));
    }
    if (j.pathAt < j.pathLength) jimmyFollow(j, j, buildings, JIMMY.walk, 40, dt);
    else {
      const move = Math.min(far, JIMMY.walk * dt);
      rubenMove(j, buildings, dx / far * move, dy / far * move);
      j.step += move * 7;
    }
    return;
  }
  if (j.mode === 'mount') {
    const t = Math.min(1, j.timer / JIMMY.hop);
    j.x = lerp(j.fromX, r.x, t); j.y = lerp(j.fromY, r.y, t);
    j.z = Math.sin(t * Math.PI) * 12 + t * JIMMY.saddle;
    if (t < 1) return;
    j.mode = 'ride'; j.timer = 0; j.speed = 0; j.pathLength = 0; j.pathAt = 0; j.rides++;
    j.heading = r.heading;
    return;
  }
  if (j.mode === 'ride') {
    if (r.mode !== 'roped') { jimmyThrown(j, buildings); return; }
    if (j.timer >= JIMMY.ride) {
      // Whoa. Off on whichever side has room.
      j.mode = 'dismount'; j.timer = 0; j.fromX = r.x; j.fromY = r.y; j.toX = r.x; j.toY = r.y;
      r.gallop = 0;
      for (const side of [1, -1, 2, -2]) {
        const a = j.heading + side * Math.PI / 2, x = r.x + Math.cos(a) * .75, y = r.y + Math.sin(a) * .75;
        if (!rubenBlocked(buildings, r, x, y)) { j.toX = x; j.toY = y; break; }
      }
      return;
    }
    j.riding += dt;
    // Up to a gallop, and down again at the end.
    j.speed = Math.min(JIMMY.gallop, j.speed + dt * 3, .3 + (JIMMY.ride - j.timer) * 2);
    if (j.pathAt >= j.pathLength || j.stuck > .5) {
      jimmyFlood(buildings, r.x, r.y);
      jimmyRouteOut(j, jimmyOpenFloor(5, 16, random));
    }
    jimmyFollow(j, r, buildings, j.speed, 7, dt);
    j.x = r.x; j.y = r.y; j.z = JIMMY.saddle; j.facing = r.facing;
    r.heading = j.heading;
    r.gallop = j.speed / JIMMY.gallop;
    r.phase += dt * (4 + 14 * r.gallop);
    return;
  }
  if (j.mode === 'dismount') {
    const t = Math.min(1, j.timer / JIMMY.hop);
    j.x = lerp(j.fromX, j.toX, t); j.y = lerp(j.fromY, j.toY, t);
    j.z = (1 - t) * JIMMY.saddle + Math.sin(t * Math.PI) * 10;
    if (t < 1) return;
    if (r.mode === 'roped') {
      // Ruben is done in: flat out and seeing stars, then back to crawling.
      r.mode = 'down'; r.timer = 1.6; r.fall = 1; r.fallAmount = 1; r.gallop = 0;
    }
    jimmyLeave(j, buildings, random);
    return;
  }
  if (j.mode === 'fall') {
    const t = Math.min(1, j.timer / JIMMY.fall);
    j.z = JIMMY.saddle * (1 - t * t) + Math.sin(t * Math.PI) * 6;
    j.angle = -1.45 * t;
    if (t >= 1) { j.mode = 'dazed'; j.timer = 0; j.z = 0; }
    return;
  }
  if (j.mode === 'dazed') {
    if (j.timer >= JIMMY.dazed) jimmyLeave(j, buildings, random);
    return;
  }
  if (j.mode === 'leave') {
    j.fade = Math.min(1, j.fade + dt / JIMMY.fade);
    if (j.pathAt < j.pathLength && j.timer < JIMMY.lost) {
      if (j.stuck > .8) {
        jimmyFlood(buildings, j.x, j.y);
        if (!jimmyRouteOut(j, j.hideout)) { jimmyLeave(j, buildings, random); return; }
      }
      jimmyFollow(j, j, buildings, JIMMY.walk, 40, dt);
      return;
    }
    if (j.hidden && j.fade >= 1 && j.timer < JIMMY.lost) {
      // The last step, in against the machine's back corner.
      const dx = jimmyCellX(j.hideout) + JIMMY.tuck - j.x, dy = jimmyCellY(j.hideout) + JIMMY.tuck - j.y, far = Math.hypot(dx, dy);
      if (far > .02) {
        const move = Math.min(far, JIMMY.walk * dt);
        rubenMove(j, buildings, dx / far * move, dy / far * move);
        j.step += move * 7;
        if (move > 1e-4) jimmyFace(j, j.x + dx, j.y + dy);
        j.stuck = 0;
        if (Math.hypot(jimmyCellX(j.hideout) + JIMMY.tuck - j.x, jimmyCellY(j.hideout) + JIMMY.tuck - j.y) > .02) return;
      }
    }
    // There: behind the machine, and gone.
    j.fade -= dt / JIMMY.fade * 2;
    if (j.fade > 0) return;
    j.mode = 'away'; j.fade = 0; j.gone++;
    if (j.hidden && Math.hypot(j.x - jimmyCellX(j.hideout) - JIMMY.tuck, j.y - jimmyCellY(j.hideout) - JIMMY.tuck) < .05) j.hiddenGone++;
  }
}

/* Where his lasso hand is, in world pixels relative to his feet, facing
   right. */
function jimmyHand(j) {
  if (j.mode === 'throw') return [6.5, -21];
  if (j.mode === 'reel') return [5.8, -16.5];
  return [3, -28.5];
}
/* The rope from his hand to Ruben's neck, flying out, or taut. */
function jimmyRope(ctx, j, r) {
  if (j.mode !== 'throw' && j.mode !== 'reel') return;
  const [px, py] = floorPoint(j.x, j.y, 0), [hx, hy] = jimmyHand(j);
  const [rx, ry] = floorPoint(r.x, r.y, 0);
  const sx = px + hx * j.facing, sy = py - j.z + hy;
  const ex = lerp(sx, rx + 5 * r.facing, j.rope), ey = lerp(sy, ry - r.z - 10.5, j.rope);
  const lift = j.mode === 'throw' ? 16 * Math.sin(j.rope * Math.PI) : -3;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo((sx + ex) / 2, (sy + ey) / 2 - lift, ex, ey);
  ctx.strokeStyle = JIMMY.rope; ctx.lineWidth = 1.1; ctx.stroke();
  const loop = j.mode === 'throw' ? lerp(5, 2.6, j.rope) : 2.6;
  oval(ctx, ex, ey, loop, loop * .45, '', JIMMY.rope, 1.1);
}
/* His head and hat, at (x, y) the middle of his face. */
function jimmyHead(ctx, x, y) {
  oval(ctx, x, y, 3.8, 4, JIMMY.skin, '#765d50', .6);
  oval(ctx, x + 2.4, y + .2, .45, .55, '#353433');
  polyline(ctx, [[x + 1.2, y + 2.2], [x + 2.8, y + 2]], '#8b5e45', .6);
  oval(ctx, x - .2, y - 3.1, 7, 1.9, JIMMY.hat, JIMMY.band, .6);
  polygon(ctx, [[x - 3.4, y - 3.3], [x - 2.8, y - 7.6], [x - .3, y - 6.6], [x + 2.3, y - 7.6], [x + 3, y - 3.3]], JIMMY.hatTop, JIMMY.band, .6);
  polyline(ctx, [[x - 3.3, y - 4.3], [x + 2.9, y - 4.3]], JIMMY.band, 1.1);
}
/* The loop going round over his head. */
function jimmyLoop(ctx, j, hx, hy) {
  const a = j.phase * 11;
  const cx = hx + Math.cos(a) * 3.2 - 1, cy = hy - 3.5 + Math.sin(a) * .9;
  polyline(ctx, [[hx, hy], [cx + Math.cos(a) * 5.5, cy + Math.sin(a) * 1.8]], JIMMY.rope, 1);
  oval(ctx, cx, cy, 6.5, 2.1, '', JIMMY.rope, 1.1);
}
/* Jimmy on foot: side on like the technicians, a little taller, in a hat. */
function jimmyArt(ctx, j, r, hovered = false) {
  if (j.mode === 'away' || j.mode === 'ride') return;
  ctx.save();
  ctx.globalAlpha = clamp(j.fade, 0, 1);
  const [px, py] = floorPoint(j.x, j.y, 0);
  if (hovered) oval(ctx, px + 1, py + 1, 11, 4, '', '#5f7d6aaa', 1);
  const shadow = 1 / (1 + j.z / 35);
  oval(ctx, px + 1, py + 1, 6.5 * shadow, 2.4 * shadow, '#35473a37');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  jimmyRope(ctx, j, r);
  ctx.translate(px, py - j.z);
  if (j.angle) { ctx.rotate(j.angle * j.facing); }
  ctx.scale(j.facing, 1);
  const walking = j.mode === 'enter' || j.mode === 'leave' || j.mode === 'reel';
  const airborne = j.mode === 'mount' || j.mode === 'dismount' || j.mode === 'fall';
  const step = walking ? Math.sin(j.step) : airborne ? .6 : 0, bob = walking ? Math.abs(step) * 1.1 : 0;
  ctx.translate(0, -bob);
  // Legs and boots, far one first.
  for (const side of [-1, 1]) {
    const toe = side * (1.5 + step * 3), foot = bob - Math.max(0, side * step) * 1.7;
    polyline(ctx, [[side * 1.8, -9.5], [toe, foot - 1.6]], side === 1 ? JIMMY.jeans : JIMMY.jeansFar, 2.9);
    polyline(ctx, [[toe - .6, foot - 1.4], [toe - .8, foot], [toe + 2, foot + .1]], JIMMY.boots, 2.1);
  }
  // Far arm, then the shirt, belt and neckerchief.
  polyline(ctx, [[-3, -18.5], [-4.4, -14.5], [-3.6 - step * 2, -11.2]], JIMMY.shirtShade, 2.6);
  if (walking || j.mode === 'dazed') oval(ctx, -4.2, -12.2, 2.4, 2.7, '', JIMMY.rope, 1);  // the coil
  polygon(ctx, [[-3.3, -20.2], [3.3, -20.2], [4.2, -9.6], [-4.2, -9.6]], JIMMY.shirt, '#6e2a24', .6);
  polyline(ctx, [[-1.2, -19.6], [-.6, -10.6]], JIMMY.shirtShade, .7);
  polyline(ctx, [[1.4, -19.6], [1.9, -10.6]], JIMMY.shirtShade, .7);
  polyline(ctx, [[-4.2, -10.4], [4.2, -10.4]], '#3b2a1f', 1.4);
  oval(ctx, .6, -10.4, .8, .7, '#d9c17a');
  polygon(ctx, [[-1.6, -20.4], [2.8, -20.4], [1, -17.6]], JIMMY.scarf);
  // Near arm: the lasso arm.
  const [hx, hy] = jimmyHand(j);
  if (j.mode === 'swing') {
    polyline(ctx, [[2.6, -19], [4.4, -23.5], [hx, hy]], JIMMY.shirt, 2.7);
    oval(ctx, hx, hy, 1.2, 1.2, JIMMY.skin);
    jimmyLoop(ctx, j, hx, hy);
  } else if (j.mode === 'throw' || j.mode === 'reel') {
    polyline(ctx, [[2.6, -19], [4.6, -18], [hx, hy]], JIMMY.shirt, 2.7);
    oval(ctx, hx, hy, 1.2, 1.2, JIMMY.skin);
  } else {
    const ax = airborne ? 6 : 3.6 + step * 2, ay = airborne ? -21 : -11.2;
    polyline(ctx, [[2.6, -19], [4, -14.8], [ax, ay]], JIMMY.shirt, 2.7);
    oval(ctx, ax, ay, 1.2, 1.2, JIMMY.skin);
  }
  jimmyHead(ctx, 1, -24.6);
  if (j.mode === 'dazed') for (let i = 0; i < 3; i++) {
    const a = j.phase * 4 + i * 2.1;
    oval(ctx, 1 + Math.cos(a) * 4.5, -32 + Math.sin(a) * 1.5, .9, .9, '#e8c55a');
  }
  ctx.restore();
}
/* Jimmy riding: drawn straight after Ruben, in Ruben's own frame, sitting
   astride his back with the rope to his neck in one hand and the loop going
   round over his head with the other. */
function jimmyRiderArt(ctx, j, r) {
  if (j.mode !== 'ride') return;
  const [px, py] = floorPoint(r.x, r.y, 0);
  ctx.save();
  ctx.translate(px, py - (r.z || 0));
  ctx.scale(r.facing, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const bob = Math.abs(Math.sin(r.phase)) * .7 + Math.abs(Math.sin(r.phase)) * r.gallop * 1.2;
  const lean = r.gallop * 1.6;
  const hip = [-1.5, -10.6 - bob];
  // Far leg, down Ruben's far side.
  polyline(ctx, [hip, [1.6, -8 - bob], [.8, -4.6 - bob]], JIMMY.jeansFar, 2.6);
  // Body, leaning forward at speed.
  polygon(ctx, [[-3.6, -11 - bob], [1, -11 - bob], [1.6 + lean, -20.6 - bob], [-2.6 + lean, -20.6 - bob]], JIMMY.shirt, '#6e2a24', .6);
  polyline(ctx, [[-3.4, -11.6 - bob], [1, -11.6 - bob]], '#3b2a1f', 1.3);
  polygon(ctx, [[-1.6 + lean, -20.8 - bob], [2.4 + lean, -20.8 - bob], [.8 + lean, -18.2 - bob]], JIMMY.scarf);
  // The reins: one hand forward, the rope down to Ruben's neck.
  const hand = [4.2 + lean, -14.5 - bob];
  polyline(ctx, [[1 + lean, -19 - bob], [2.8 + lean, -16 - bob], hand], JIMMY.shirtShade, 2.4);
  polyline(ctx, [hand, [5.4, -10.2 - bob * .5]], JIMMY.rope, 1);
  oval(ctx, 5.4, -10.2 - bob * .5, 1.6, .8, '', JIMMY.rope, 1);
  oval(ctx, hand[0], hand[1], 1.1, 1.1, JIMMY.skin);
  // Near leg, with the boot hanging by Ruben's side.
  polyline(ctx, [hip, [2, -7.6 - bob], [1, -4 - bob]], JIMMY.jeans, 2.9);
  polyline(ctx, [[.6, -4.6 - bob], [.4, -3.2 - bob], [2.8, -3.1 - bob]], JIMMY.boots, 2.1);
  // The other arm up, the loop going round.
  const top = [-1.2 + lean * .6, -29 - bob];
  polyline(ctx, [[-1.6 + lean, -19.2 - bob], [-2.2 + lean, -23.5 - bob], top], JIMMY.shirt, 2.7);
  oval(ctx, top[0], top[1], 1.2, 1.2, JIMMY.skin);
  jimmyLoop(ctx, j, top[0], top[1]);
  jimmyHead(ctx, .4 + lean, -24.8 - bob);
  ctx.restore();
}
