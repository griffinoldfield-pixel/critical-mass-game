window.CM_RELEASE && window.CM_RELEASE.check('aade61188d', 'src/sprites.js');
/* The 2.5D trial (2.9.2): some machines drawn from Blender renders instead
   of the canvas drawing, to compare the two. Off unless switched on in
   Settings, or with ?art=rendered in the address.

   powerworks-25d/record.js writes down every part art.js draws for a
   machine (boxes, drums, pipes, louvres, bolts, fans), in order, and
   powerworks-25d/build.py rebuilds those parts in Blender from the same
   numbers and renders them from this game's own angle into sprites/.
   While a machine is drawn here, each of those parts asks spriteStep()
   first: a part baked into a picture is skipped, the first part of each
   picture draws the picture instead, fans draw a frame of their turn, and
   everything else (decals, lights, steam, glows) is drawn as before, in
   the original order. If a machine ever draws differently from what was
   recorded, the rest of it is drawn the old way, so nothing goes missing. */
const SPRITE_TRIAL = {on: false, ready: false, failed: false, k: 3, machines: {}, sheets: {}, misses: 0, asked: 0};
let spriteRun = null;
const SPRITE_TURN = Math.PI / 3;

function spriteTrialWanted() {
  try { if (/[?&]art=rendered\b/.test(location.search)) return true; } catch { /* no location */ }
  return game?.settings?.rendered === true;
}
/* Loads sprites/sprites.json and its atlases once. Calls done(ok) when
   every picture is in, or when it cannot be. */
function spriteTrialLoad(done = () => {}) {
  if (SPRITE_TRIAL.ready) { done(true); return; }
  if (SPRITE_TRIAL.loading) { SPRITE_TRIAL.loading.push(done); return; }
  SPRITE_TRIAL.loading = [done];
  const finish = ok => {
    SPRITE_TRIAL.ready = ok; SPRITE_TRIAL.failed = !ok;
    const waiting = SPRITE_TRIAL.loading; SPRITE_TRIAL.loading = null;
    for (const fn of waiting) fn(ok);
  };
  let manifest;
  // ?sprites=folder picks another set of renders, to compare styles.
  // The website's classic page sits a folder below them (3.0.0-beta.2).
  let base = typeof window !== 'undefined' && window.CRITICAL_MASS_SPRITES || 'sprites/';
  try { const m = /[?&]sprites=([a-z0-9-]+)/.exec(location.search); if (m) base = m[1] + '/'; } catch { /* no location */ }
  fetch(base + 'sprites.json').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(m => {
    manifest = m;
    SPRITE_TRIAL.k = m.k || 3;
    const types = Object.keys(m.machines || {});
    return Promise.all(types.map(type => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve([type, img]);
      img.onerror = reject;
      img.src = base + m.machines[type].atlas;
    })));
  }).then(sheets => {
    for (const [type, img] of sheets) { SPRITE_TRIAL.sheets[type] = img; SPRITE_TRIAL.machines[type] = manifest.machines[type]; }
    finish(true);
  }).catch(() => finish(false));
}
/* Called by drawMachine() before it draws anything. */
function spriteBegin(building) {
  spriteRun = null;
  if (!SPRITE_TRIAL.on || !SPRITE_TRIAL.ready) return;
  const machine = SPRITE_TRIAL.machines[building.type];
  const items = machine?.variants[building.level || 0];
  if (items) spriteRun = {items, i: 0, sheet: SPRITE_TRIAL.sheets[building.type], k: SPRITE_TRIAL.k};
}
/* Called by drawMachine() when it has finished. A machine that drew fewer
   parts than were recorded has changed since the renders were made. */
function spriteEnd() {
  if (spriteRun && spriteRun.i !== spriteRun.items.length) SPRITE_TRIAL.misses++;
  spriteRun = null;
}
function spriteBlit(ctx, run, rect, box, rise = 0) {
  ctx.drawImage(run.sheet, rect[0], rect[1], rect[2], rect[3], box[0], box[1] - rise, box[2] / run.k, box[3] / run.k);
}
/* args is the part's own arguments object: args[0] is the canvas. True
   when the part has been dealt with and must not draw itself. */
function spriteStep(ctx, name, args) {
  const run = spriteRun, item = run.items[run.i++];
  if (!item || item.p !== name) { SPRITE_TRIAL.misses++; spriteRun = null; return false; }
  if (item.k === 'skip') return true;
  if (item.k === 'layer') { spriteBlit(ctx, run, item.rect, item.box); return true; }
  if (item.k === 'shift') { spriteBlit(ctx, run, item.rect, item.box, args[item.zi + 1] - item.z); return true; }
  if (item.k === 'rotor') {
    const turn = ((args[5] % SPRITE_TURN) + SPRITE_TURN) % SPRITE_TURN;
    const frame = item.frames[Math.round(turn / SPRITE_TURN * item.frames.length) % item.frames.length];
    spriteBlit(ctx, run, frame.rect, frame.box, args[3] - item.z);
    return true;
  }
  if (item.k === 'frames') {
    let best = item.frames[0], bestGap = Infinity;
    for (const frame of item.frames) {
      let gap = 0;
      for (let j = 0; j < frame.a.length; j++) if (typeof frame.a[j] === 'number') gap += Math.abs(frame.a[j] - args[j + 1]);
      if (gap < bestGap) { best = frame; bestGap = gap; }
    }
    spriteBlit(ctx, run, best.rect, best.box);
    return true;
  }
  SPRITE_TRIAL.misses++;
  spriteRun = null;
  return false;
}
/* Switches the trial on or off, loading the pictures the first time. */
function setSpriteTrial(on, done = () => {}) {
  const asked = ++SPRITE_TRIAL.asked;
  if (!on) { SPRITE_TRIAL.on = false; done(true); return; }
  // A later switch (unticked while loading) wins over this one.
  spriteTrialLoad(ok => { if (asked !== SPRITE_TRIAL.asked) return; SPRITE_TRIAL.on = ok; done(ok); });
}
