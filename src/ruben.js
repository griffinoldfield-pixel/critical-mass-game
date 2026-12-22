window.CM_RELEASE && window.CM_RELEASE.check('51afc49fc0', 'src/ruben.js');
/* Ruben. One person on the mainland floor who crawls about on his hands and
   knees, bumps into the machinery, sometimes falls over, gets up and tries
   again, occasionally into the same thing. He does nothing for the plant,
   has no effect on any number, and is not saved: he is simply there.

   The logic is plain functions over one small object so it can be tested
   without the screen. Positions are floor tiles, like everything else. */
const RUBEN = {
  name: 'Ruben', note: 'Facility wanderer. Not particularly useful.',
  radius: .2,          // how close to a machine he can get, in tiles
  speed: .42,          // tiles a second at an ordinary pace
  range: 7.5,          // how far he strays from the starting machines
  homeX: .5, homeY: .5,
  height: 15,          // for placing his label, in world pixels
  skin: '#e2b897', hair: '#5d4334', top: '#bdbdb2', topShade: '#9c9d92', trousers: '#6e7872', trousersFar: '#56605b'
};
/* How a bump plays out, in seconds: down, lying there, back up. */
const RUBEN_FALL = {down: .13, fallen: .55, jolt: .22, up: .35};
/* Picking him up and throwing him. Floor distances in tiles, heights in
   world pixels, like the machines. He hurts nothing and nothing hurts him. */
const RUBEN_THROW = {
  lift: 20,            // how high he is held
  follow: 22,          // how quickly he catches up with the hand, per second
  maxSpeed: 8,         // tiles a second: the hardest fling there is
  gentle: 1.5,         // let go slower than this and he is simply dropped
  fast: 5.5,           // faster than this he spins more and bounces once
  gravity: 900,        // world pixels a second squared
  restitution: .45,    // how much of his speed a machine hands back
  friction: 5,         // tiles a second squared, sliding along the floor
  fence: RUBEN.range + 3, // he never ends up further from home than this
  lie: .8, lieMore: .8 // seconds flat out after a proper landing
};

/* The machine whose footprint, widened by pad, holds this point. Plain
   loops, no allocation: this runs every frame. */
function rubenHit(buildings, x, y, pad) {
  for (const b of buildings) {
    const size = MACHINES[b.type].size;
    if (x > b.x - pad && x < b.x + size + pad && y > b.y - pad && y < b.y + size + pad) return b;
  }
  return null;
}
/* If something has been built on top of him, put him on the nearest clear
   spot. Searches outwards ring by ring from where he is. */
function rubenUnstick(r, buildings) {
  if (!rubenHit(buildings, r.x, r.y, RUBEN.radius)) return false;
  const ox = Math.floor(r.x), oy = Math.floor(r.y);
  for (let ring = 0; ring < 60; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = ox + dx + .5, y = oy + dy + .5;
        if (!rubenHit(buildings, x, y, RUBEN.radius)) {
          r.x = x; r.y = y;
          return true;
        }
      }
    }
  }
  return false;
}
function freshRuben(buildings, random = Math.random) {
  const r = {
    x: RUBEN.homeX, y: 3.5, heading: random() * Math.PI * 2, pace: 1, facing: 1,
    mode: 'crawl', timer: 2 + random() * 4, phase: 0, fall: 0, fallAmount: 0, fallTime: 0,
    lastHit: -1, hits: 0, fluster: 0, bumps: 0, falls: 0, pauses: 0, repeats: 0, look: 0,
    // Being carried and thrown.
    z: 0, vx: 0, vy: 0, vz: 0, tx: 0, ty: 0, spin: 0, angle: 0, tilt: 0, thrown: 0, bounces: 0, struck: 0,
    grabs: 0, throws: 0, knocks: 0, landings: 0,
    // Roped by Jimmy: how fast he is being ridden, 0 to 1.
    gallop: 0
  };
  rubenUnstick(r, buildings);
  return r;
}
function turnToward(from, to) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}
/* How far over he is during a bump: 0 upright, fallAmount fully over. */
function rubenFallShape(r) {
  const hold = r.fallAmount > .5 ? RUBEN_FALL.fallen : RUBEN_FALL.jolt;
  const t = r.fallTime;
  if (t < RUBEN_FALL.down) return r.fallAmount * Math.sin(t / RUBEN_FALL.down * Math.PI / 2);
  if (t < RUBEN_FALL.down + hold) return r.fallAmount;
  const up = (t - RUBEN_FALL.down - hold) / RUBEN_FALL.up;
  return up >= 1 ? 0 : r.fallAmount * (1 - up * up);
}
function rubenBumpLength(r) {
  return RUBEN_FALL.down + (r.fallAmount > .5 ? RUBEN_FALL.fallen : RUBEN_FALL.jolt) + RUBEN_FALL.up;
}
/* Moving him by (dx, dy) without going into a machine or past the fence,
   in small steps so nothing thin can be jumped through. Each axis is tried
   on its own, so he slides along a wall. Returns 1 if x was stopped, 2 if
   y was, 3 for both. */
function rubenBlocked(buildings, r, x, y) {
  // The fence stops only moves further out, so he can always come back in.
  const fx = x - RUBEN.homeX, fy = y - RUBEN.homeY, ox = r.x - RUBEN.homeX, oy = r.y - RUBEN.homeY;
  const far = fx * fx + fy * fy;
  return (far > RUBEN_THROW.fence * RUBEN_THROW.fence && far > ox * ox + oy * oy) || !!rubenHit(buildings, x, y, RUBEN.radius);
}
function rubenMove(r, buildings, dx, dy) {
  let stopped = 0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / .08));
  const sx = dx / steps, sy = dy / steps;
  for (let i = 0; i < steps; i++) {
    if (!(stopped & 1) && sx) { if (rubenBlocked(buildings, r, r.x + sx, r.y)) stopped |= 1; else r.x += sx; }
    if (!(stopped & 2) && sy) { if (rubenBlocked(buildings, r, r.x, r.y + sy)) stopped |= 2; else r.y += sy; }
  }
  return stopped;
}
function rubenHeld(r) { return r.mode === 'held'; }
function rubenAirborne(r) { return r.mode === 'held' || r.mode === 'air'; }
/* Picked up. (tx, ty) is the floor point the hand is over. */
function grabRuben(r, tx, ty) {
  r.mode = 'held'; r.tx = tx; r.ty = ty;
  r.vx = 0; r.vy = 0; r.vz = 0; r.spin = 0; r.angle = 0; r.tilt = 0; r.fall = 0; r.bounces = 0;
  r.grabs++;
}
/* Carried: he follows the hand a fraction behind, lifted off the floor,
   tilting the way he is being swung. The hand's speed is remembered,
   smoothed over a few hundredths of a second, for the throw. */
function holdRuben(r, buildings, tx, ty, dt) {
  if (r.mode !== 'held' || dt <= 0) return;
  const smooth = 1 - Math.exp(-dt / .06);
  r.vx += ((tx - r.tx) / dt - r.vx) * smooth;
  r.vy += ((ty - r.ty) / dt - r.vy) * smooth;
  r.tx = tx; r.ty = ty;
  r.z += (RUBEN_THROW.lift - r.z) * Math.min(1, dt * 14);
  const follow = 1 - Math.exp(-dt * RUBEN_THROW.follow);
  rubenMove(r, buildings, (tx - r.x) * follow, (ty - r.y) * follow);
  // Across the screen is x - y; that is the way he swings.
  const across = r.vx - r.vy;
  r.tilt += (clamp(across * .09, -.7, .7) - r.tilt) * Math.min(1, dt * 10);
  r.phase += dt * (6 + Math.min(14, Math.hypot(r.vx, r.vy) * 3));
  if (Math.abs(across) > .4) r.facing = Math.sign(across);
}
/* Let go. How fast the hand was moving decides what happens: a drop and a
   stumble, a throw that ends in a slide, or a hard one that spins more and
   bounces once. Nothing faster than maxSpeed. */
function releaseRuben(r) {
  if (r.mode !== 'held') return;
  let speed = Math.hypot(r.vx, r.vy);
  if (speed > RUBEN_THROW.maxSpeed) {
    r.vx *= RUBEN_THROW.maxSpeed / speed; r.vy *= RUBEN_THROW.maxSpeed / speed;
    speed = RUBEN_THROW.maxSpeed;
  }
  r.mode = 'air'; r.bounces = 0; r.angle = r.tilt; r.thrown = speed; r.struck = 0;
  if (speed < RUBEN_THROW.gentle) {
    r.vx *= .4; r.vy *= .4; r.vz = 0; r.spin = 0;
    return;
  }
  r.throws++;
  r.vz = 90 + speed * 28;
  const way = r.vx - r.vy >= 0 ? 1 : -1;
  r.spin = way * (3 + speed * (speed > RUBEN_THROW.fast ? 2.1 : 1.3));
  r.facing = way;
}
/* Back on his knees at once, wherever he is: for leaving the floor while
   he is in the air or in a hand. */
function settleRuben(r, buildings) {
  if (r.mode === 'crawl' || r.mode === 'pause' || r.mode === 'bump') return;
  r.mode = 'crawl'; r.timer = 1 + Math.random() * 2;
  r.z = 0; r.vx = 0; r.vy = 0; r.vz = 0; r.spin = 0; r.angle = 0; r.tilt = 0; r.fall = 0;
  rubenUnstick(r, buildings);
}
function rubenKnock(r, stopped, random) {
  if (stopped & 1) r.vx = -r.vx * RUBEN_THROW.restitution;
  if (stopped & 2) r.vy = -r.vy * RUBEN_THROW.restitution;
  r.spin = -r.spin * .6 + (random() - .5) * 6;
  r.knocks++; r.bumps++; r.struck++;
}
/* In the air: gravity, machines as walls, and the landing. */
function stepFlight(r, buildings, dt, random) {
  r.vz -= RUBEN_THROW.gravity * dt;
  r.z += r.vz * dt;
  const stopped = rubenMove(r, buildings, r.vx * dt, r.vy * dt);
  if (stopped) rubenKnock(r, stopped, random);
  r.angle += r.spin * dt;
  r.phase += dt * 16;
  if (r.z > 0) return;
  r.z = 0;
  // A hard landing bounces, once.
  if (r.thrown > RUBEN_THROW.fast && r.bounces === 0 && r.vz < -200) {
    r.vz = -r.vz * .32; r.vx *= .7; r.vy *= .7; r.spin *= .7; r.bounces++;
    return;
  }
  r.vz = 0; r.landings++;
  if (r.thrown < RUBEN_THROW.gentle) {
    // Dropped: a stumble, or a proper fall if he hit something on the way.
    r.angle = 0; r.vx = 0; r.vy = 0;
    r.mode = 'bump'; r.fallTime = 0; r.fall = 0;
    r.fallAmount = r.struck && random() < .5 ? 1 : .28;
    if (r.fallAmount > .5) r.falls++;
    return;
  }
  r.mode = 'slide';
}
/* Sliding, or rolling if he landed fast, until he stops flat out. */
function stepSlide(r, buildings, dt, random) {
  const speed = Math.hypot(r.vx, r.vy), slower = Math.max(0, speed - RUBEN_THROW.friction * dt);
  if (speed > 0) { r.vx *= slower / speed; r.vy *= slower / speed; }
  const stopped = rubenMove(r, buildings, r.vx * dt, r.vy * dt);
  if (stopped) rubenKnock(r, stopped, random);
  r.fall = 1; r.fallAmount = 1; r.fallTime = RUBEN_FALL.down;
  if (slower > 2.5) r.angle += r.spin * dt * slower / Math.max(slower, 4);
  else {
    // Come to rest the right way up.
    r.angle = Math.atan2(Math.sin(r.angle), Math.cos(r.angle));
    r.angle -= r.angle * Math.min(1, dt * 8);
  }
  if (slower > .05) return;
  r.vx = 0; r.vy = 0; r.angle = 0; r.spin = 0;
  r.mode = 'down'; r.timer = RUBEN_THROW.lie + random() * RUBEN_THROW.lieMore;
  r.falls++;
}
/* One step of Ruben's day. */
function stepRuben(r, buildings, dt, random = Math.random) {
  // Out of a machine built on top of him even when nothing moves (reduced
  // motion steps him with dt 0): he would otherwise stay inside it.
  rubenUnstick(r, buildings);
  if (dt <= 0) return;
  // In a hand, or on Jimmy's rope: someone else is moving him.
  if (r.mode === 'held' || r.mode === 'roped') return;
  if (r.mode === 'air' || r.mode === 'slide') {
    // Small steps, so a long frame cannot carry him far in one go.
    let left = dt;
    while (left > 0 && (r.mode === 'air' || r.mode === 'slide')) {
      const step = Math.min(left, 1 / 120);
      if (r.mode === 'air') stepFlight(r, buildings, step, random);
      else stepSlide(r, buildings, step, random);
      left -= step;
    }
    return;
  }
  if (r.mode === 'down') {
    // Flat out and seeing stars, then up via the end of an ordinary fall.
    r.fall = 1; r.phase += dt * 3;
    r.timer -= dt;
    if (r.timer > 0) return;
    r.mode = 'bump'; r.fallAmount = 1; r.fallTime = RUBEN_FALL.down + RUBEN_FALL.fallen;
    r.hits = 3; // and he turns away from wherever he landed
    return;
  }
  r.fluster = Math.max(0, r.fluster - dt * .25);
  r.look = Math.sin(r.phase * .35);

  if (r.mode === 'bump') {
    r.fallTime += dt;
    r.fall = rubenFallShape(r);
    if (r.fallTime < rubenBumpLength(r)) return;
    r.mode = 'crawl'; r.fall = 0; r.timer = 1.5 + random() * 4.5;
    if (r.hits >= 3 || r.fluster > 4) {
      // Enough of that one: turn right round.
      r.heading += Math.PI + (random() - .5) * .8;
      r.hits = 0; r.fluster = 0;
    } else if (random() < .35) {
      // Barely turns at all, so the same machine is usually next.
      r.heading += (random() - .5) * .6;
    } else {
      r.heading += (random() < .5 ? -1 : 1) * (1.6 + random() * 1.4);
    }
    return;
  }

  r.timer -= dt;
  if (r.mode === 'pause') {
    r.phase += dt * 1.2;
    if (r.timer <= 0) {
      r.mode = 'crawl'; r.timer = 2 + random() * 5;
      r.heading += (random() - .5) * 2.2;
    }
    return;
  }
  if (r.timer <= 0) {
    r.mode = 'pause'; r.timer = .7 + random() * 1.6; r.pauses++;
    return;
  }

  // An unpredictable pace and a wandering line.
  r.pace += (.5 + random() * 1.0 - r.pace) * Math.min(1, dt * 1.5);
  r.heading += (random() - .5) * dt * 1.8;
  const hx = RUBEN.homeX - r.x, hy = RUBEN.homeY - r.y;
  if (hx * hx + hy * hy > RUBEN.range * RUBEN.range) r.heading += turnToward(r.heading, Math.atan2(hy, hx)) * Math.min(1, dt * 2);

  const dx = Math.cos(r.heading), dy = Math.sin(r.heading);
  const move = RUBEN.speed * r.pace * dt;
  const hit = rubenHit(buildings, r.x + dx * move, r.y + dy * move, RUBEN.radius);
  if (hit) {
    // Bump. Knocked back a little if there is room, then over he goes.
    if (!rubenHit(buildings, r.x - dx * .06, r.y - dy * .06, RUBEN.radius)) { r.x -= dx * .06; r.y -= dy * .06; }
    if (hit.id === r.lastHit) { r.hits++; r.repeats++; } else r.hits = 1;
    r.lastHit = hit.id; r.bumps++; r.fluster += 1;
    r.mode = 'bump'; r.fallTime = 0; r.fall = 0;
    r.fallAmount = random() < .55 ? 1 : .28;
    if (r.fallAmount > .5) r.falls++;
    return;
  }
  r.x += dx * move; r.y += dy * move;
  r.phase += dt * 7.5 * r.pace;
  const across = dx - dy;
  if (Math.abs(across) > .05) r.facing = Math.sign(across);
}

/* Drawn side on, like the technicians, but on hands and knees: hips at the
   back, shoulders at the front, knees and hands on the floor, the far
   limbs a shade darker. When he falls he rolls back onto his bottom with
   his hands up. */
function rubenArt(ctx, r, hovered = false) {
  const [px, py] = floorPoint(r.x, r.y, 0);
  const z = r.z || 0, up = r.mode === 'held' || r.mode === 'air';
  const crawling = r.mode === 'crawl' || (r.mode === 'roped' && r.gallop > 0);
  // Off the floor his limbs hang and kick.
  const s = crawling || up ? Math.sin(r.phase) : 0, dangle = up ? 2.4 : 0;
  // The hint that he can be picked up: a faint ring round him.
  if (hovered) oval(ctx, px + 1, py + 1, 13, 4.4, '', '#5f7d6aaa', 1);
  const shadow = 1 / (1 + z / 35);
  oval(ctx, px + 1, py + 1, 9 * shadow, 2.6 * shadow, '#35473a37');
  ctx.save();
  ctx.translate(px, py - z);
  // Swinging in the hand, or tumbling through the air or along the floor.
  const turn = r.mode === 'held' ? r.tilt + Math.sin(r.phase * .7) * .09 : r.angle || 0;
  if (turn) { ctx.translate(0, -8); ctx.rotate(turn); ctx.translate(0, 8); }
  ctx.scale(r.facing, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (r.fall) { ctx.translate(-7, 0); ctx.rotate(-r.fall * 1.15); ctx.translate(7, 0); }
  const bob = crawling ? Math.abs(s) * .7 : 0;
  const hip = [-5.5, -8.4 - bob], shoulder = [4, -9.2 - bob];
  const flail = r.fall > .5 ? Math.sin(r.fallTime * 26) * 1.4 : 0;
  // Far side first.
  polyline(ctx, [hip, [-4.2 + s * 1.5, -.9 + dangle], [-9.6 + s * 1.2, -1.4 + dangle * 1.4]], RUBEN.trousersFar, 2.6);
  polyline(ctx, [shoulder, [4.8 - s * 1.7 + flail, -.6 + dangle * 1.2]], RUBEN.topShade, 2.4);
  oval(ctx, 4.8 - s * 1.7 + flail, -.5 + dangle * 1.2, 1.1, .9, RUBEN.skin);
  // Body: trousers at the back, a plain top at the front.
  polyline(ctx, [hip, [-1.2, -8.9 - bob]], RUBEN.trousers, 5.2);
  polyline(ctx, [[-1.6, -8.9 - bob], shoulder], RUBEN.top, 5.6);
  polyline(ctx, [[-1.2, -10.9 - bob], [3.2, -11.4 - bob]], '#d4d4cb', 1);
  // Near side.
  polyline(ctx, [hip, [-4.2 - s * 1.5, -.4 + dangle], [-9.4 - s * 1.2, -.9 + dangle * 1.4]], RUBEN.trousers, 2.8);
  polyline(ctx, [[-9.4 - s * 1.2, -.9 + dangle * 1.4], [-10.6 - s * 1.2, -1.3 + dangle * 1.4]], '#3a4440', 1.9);
  polyline(ctx, [shoulder, [5.2 + s * 1.7 - flail, dangle * 1.2]], RUBEN.top, 2.7);
  oval(ctx, 5.2 + s * 1.7 - flail, .1 + dangle * 1.2, 1.2, 1, RUBEN.skin);
  // Head, a little forward of the shoulders, looking about when he stops.
  const look = r.mode === 'pause' ? r.look * 1.2 : 0;
  const head = [7.6 + look * .4, -11.4 - bob + Math.abs(look) * .5];
  oval(ctx, head[0], head[1], 3.5, 3.6, RUBEN.skin, '#765d50', .6);
  polygon(ctx, [[head[0] - 3.4, head[1] - .6], [head[0] - 2.6, head[1] - 3.1], [head[0], head[1] - 3.9],
    [head[0] + 3, head[1] - 2.8], [head[0] + 2.2, head[1] - 1.6], [head[0] - .2, head[1] - 1.9], [head[0] - 1.8, head[1] + .9]], RUBEN.hair);
  oval(ctx, head[0] + 2.2, head[1] + .1, .45, .5, '#353433');
  // Seeing stars, flat out after a throw.
  if (r.mode === 'down') for (let i = 0; i < 3; i++) {
    const a = r.phase * 2.2 + i * 2.1;
    oval(ctx, head[0] + Math.cos(a) * 4.5, head[1] - 5 + Math.sin(a) * 1.6, .9, .9, '#e8c55a');
  }
  ctx.restore();
}
