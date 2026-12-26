window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/world3d.js');
/* Critical Mass 3D: the plant floor, drawn in 3D by Godot.

   This file takes the place of powerworks/src/world.js and nothing else.
   Everything around it is the original game, loaded unchanged: the rules
   (data.js, sim.js and the rest) and the whole interface (ui.js and
   styles.css), so every panel, price, rule and save is the original's.

   What it keeps from world.js: the camera, the pointer (pan, zoom, pinch,
   pick, place, move a machine, pick Ruben up and throw him), the name tags
   and the floating words, all with the same names, so ui.js cannot tell
   the difference. What it changes: points go on the screen through a real
   3D view that can be turned in quarter turns, machines are picked by their
   models' boxes, and nothing is painted here except the floating words and
   sparks. The picture itself is Godot's: it asks CM3D.frame() each frame
   for the camera and what each machine is doing, and CM3D.scene() for the
   plant when it changes. The lab technicians are the original's drawings,
   painted here once into a sheet of poses that Godot stands up on the decks.

   The camera is the original's own: an orthographic view down at
   asin(37/77), 28.7 degrees, at 45 degrees round, so with no turn the plant
   lies exactly where the 2D game puts it. */
const canvas = document.querySelector('#world');
const ctx = canvas.getContext('2d');
const labelLayer = document.querySelector('#machine-labels');
const crewName = document.querySelector('#crew-name');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
// A finger, not a mouse: the same test styles.css makes for the touch hints.
const coarsePointer = matchMedia('(pointer: coarse)');
let width = 1, height = 1, pixelRatio = 1;
const camera = {x: 0, y: 0, z: 1, targetX: 0, targetY: 0, targetZ: 1};
const pointer = {x: 0, y: 0, inside: false, type: ''};
const down = new Map();
const tagButtons = new Map(), effects = [], builtAt = new Map();
let tappedTechnician = null;
let hoverId = null, lastSplit = -10, hoveredTile = null, placementTile = null, pinch = null, twist = 0, twisted = 0, twistTurns = 0;
/* Godot has drawn the plant and sent its models' boxes (CM3D.ready). Until
   then a press on the floor would act on machines the player cannot see. */
let viewReady = false;
let currentTime = 0, gestureDragged = false, lastEnergyActivity = -10;
let relocation = null;
let touchHold = null;
const TOUCH_HOLD = 350, TOUCH_SLOP = 10;
const spins = new Map(), landFrom = new Map(), leaving = [];
const LEAVE_TIME = .3, RING_TIME = .35;
let dashPhase = 0, dashRate = 8;
let ringId = null, ringStart = -10, lastSelected = null;
let viewS = 1, viewCx = 0, viewCy = 0;

/* The view. PITCH is the original's; one tile is UNIT screen pixels long at
   scale 1, and one world pixel of height (the models are a machine's height
   in data.js over 100 units tall) stands LIFT screen pixels. */
const PITCH = Math.asin(ISO_Y / ISO_X);
const UNIT = ISO_X * Math.SQRT2;
const HEIGHT_UNITS = 100;
const LIFT = UNIT * Math.cos(PITCH) / HEIGHT_UNITS;
/* Quarter turns. quarter is the turn the rules and the pointer use, at once;
   angle is the turn Godot draws, which eases after it. rotC and rotS are its
   cosine and sine, always exact. */
const turn = {quarter: 0, angle: 0};
let rotC = 1, rotS = 0;
const viewX = (x, y) => x * rotC - y * rotS, viewY = (x, y) => x * rotS + y * rotC;
/* The 2D game's floorPoint, turned: where a point is on the plant's picture
   before the camera's pan and zoom. ui.js uses it wherever it aims the camera. */
function viewPoint(x, y, z = 0) {
  const rx = viewX(x, y), ry = viewY(x, y);
  return [(rx - ry) * ISO_X, (rx + ry) * ISO_Y - z * LIFT];
}
const screenX = (x, y) => ((viewX(x, y) - viewY(x, y)) * ISO_X - camera.x) * viewS + viewCx;
const screenY = (x, y, z) => ((viewX(x, y) + viewY(x, y)) * ISO_Y - z * LIFT - camera.y) * viewS + viewCy;
function resetCamera(snap = false) {
  camera.targetX = 0; camera.targetY = 0; camera.targetZ = 1;
  if (snap) Object.assign(camera, {x: 0, y: 0, z: 1});
}
function baseScale() { return clamp(Math.min(width / 1100, height / 655), .53, 1.42); }
function scale() { return camera.z * baseScale(); }
const centreX = () => width <= 680 ? width * .44 : width * .392;
let hudHeight = 102;
const centreY = () => width <= 680 ? Math.max(height * .385, hudHeight + 140) : height * .543;
function center() { return [centreX(), centreY()]; }
function screen(x, y, z = 0) {
  const [px, py] = viewPoint(x, y, z), [cx, cy] = center(), s = scale();
  return [(px - camera.x) * s + cx, (py - camera.y) * s + cy];
}
/* The floor tile under a point on the screen, as in world.js, turned back. */
function world(x, y, out = []) {
  const cx = centreX(), cy = centreY(), s = scale();
  const a = ((x - cx) / s + camera.x) / ISO_X, b = ((y - cy) / s + camera.y) / ISO_Y;
  const rx = (b + a) / 2, ry = (b - a) / 2;
  out[0] = rx * rotC + ry * rotS; out[1] = -rx * rotS + ry * rotC;
  return out;
}
function moveCamera(dx, dy) {
  camera.targetX = clamp(camera.targetX + dx / scale(), -1.4e9, 1.4e9);
  camera.targetY = clamp(camera.targetY + dy / scale(), -6.75e8, 6.75e8);
}
function zoomBy(factor, x, y, immediate = false) {
  const [cx, cy] = center();
  const before = camera.targetZ, next = clamp(before * factor, .34, 2.55);
  const adjustment = (1 / before - 1 / next) / baseScale();
  camera.targetX = clamp(camera.targetX + (x - cx) * adjustment, -1.4e9, 1.4e9);
  camera.targetY = clamp(camera.targetY + (y - cy) * adjustment, -6.75e8, 6.75e8);
  camera.targetZ = next;
  if (immediate) Object.assign(camera, {x: camera.targetX, y: camera.targetY, z: next});
}
/* A quarter turn, round the point in the middle of the view, which stays
   where it is. -1 turns the plant one way, 1 the other. */
function turnView(direction) {
  // Not with Ruben or a machine in hand, or a finger on the plant: the floor
  // would swing round under the hand.
  if (rubenHand.pointerId !== null || relocation || (down.size === 1 && gestureDragged)) return;
  const focus = (px, py) => {
    const a = px / ISO_X, b = py / ISO_Y, rx = (b + a) / 2, ry = (b - a) / 2;
    return [rx * rotC + ry * rotS, -rx * rotS + ry * rotC];
  };
  const target = focus(camera.targetX, camera.targetY), now = focus(camera.x, camera.y);
  turn.quarter = (turn.quarter + direction + 4) % 4;
  rotC = [1, 0, -1, 0][turn.quarter]; rotS = [0, 1, 0, -1][turn.quarter];
  [camera.targetX, camera.targetY] = viewPoint(...target);
  [camera.x, camera.y] = viewPoint(...now);
  if (reduceMotion.matches) turn.angle = turn.quarter * 90;
  else {
    // The way round that is shortest from the angle on screen now.
    let goal = turn.quarter * 90;
    while (goal - turn.angle > 180) goal -= 360;
    while (goal - turn.angle < -180) goal += 360;
    turn.goal = goal;
  }
  for (const tag of tagButtons.values()) tag.hidden = true;
  hudStale = true;
}
turn.goal = 0;
const turning = () => Math.abs(turn.angle - turn.goal) > .5;
const TURN_SNAP = 12;
/* How many quarter turns a two-finger twist of `total` radians makes, the
   first at `first` radians and each after it a quarter further; negative
   the other way round. */
function twistCount(total, first) {
  const size = Math.abs(total);
  return size > first ? Math.sign(total) * (Math.floor((size - first) / (Math.PI / 2)) + 1) : 0;
}
/* The camera never wanders off into empty floor: the point in the middle of
   the view is drawn back, gently, to within 14 tiles of the plant's edge.
   Not while a finger or the mouse is dragging, so a pan is never fought. */
let plantBox = null, plantBoxKey = 0;
function keepNearPlant(ease) {
  if (down.size || !state.buildings.length) return;
  const key = plantKey(state.buildings);
  if (key !== plantBoxKey || !plantBox) {
    plantBoxKey = key;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of state.buildings) {
      const n = MACHINES[b.type].size;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + n); y1 = Math.max(y1, b.y + n);
    }
    plantBox = [x0 - 14, y0 - 14, x1 + 14, y1 + 14];
  }
  const a = camera.targetX / ISO_X, b = camera.targetY / ISO_Y, rx = (b + a) / 2, ry = (b - a) / 2;
  const fx = rx * rotC + ry * rotS, fy = -rx * rotS + ry * rotC;
  const gx = clamp(fx, plantBox[0], plantBox[2]), gy = clamp(fy, plantBox[1], plantBox[3]);
  if (Math.abs(gx - fx) > .01 || Math.abs(gy - fy) > .01) {
    const [px, py] = viewPoint(fx + (gx - fx) * Math.min(1, ease * .6), fy + (gy - fy) * Math.min(1, ease * .6));
    camera.targetX = px; camera.targetY = py;
  }
}
/* F: the view slides to the selected machine. */
function focusSelected() {
  const b = state.buildings.find(item => item.id === selectedId);
  if (!b) return false;
  const half = MACHINES[b.type].size / 2;
  [camera.targetX, camera.targetY] = viewPoint(b.x + half, b.y + half, machineTop(b) * .4);
  return true;
}
function resize() {
  width = canvas.clientWidth; height = canvas.clientHeight;
  pixelRatio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(width * pixelRatio); canvas.height = Math.round(height * pixelRatio);
}

/* The machines' boxes, in tiles, from the models themselves: Godot sends
   them once it has loaded (CM3D.ready). Until then each machine is a box on
   its footprint as tall as data.js says. Each entry is a list of boxes,
   [x0, h0, y0, x1, h1, y1], from the middle of the footprint, h up. */
const modelBoxes = {};
function boxesOf(type) {
  let boxes = modelBoxes[type];
  if (!boxes) {
    const spec = MACHINES[type], half = spec.size / 2 - .04;
    boxes = modelBoxes[type] = [[-half, 0, -half, half, spec.height / HEIGHT_UNITS, half, 0]];
    boxes.fallback = true;
  }
  return boxes;
}
/* A box belongs to an upgrade stage (its seventh number) and is there only
   from that level on, as Godot shows it. */
const boxShown = (box, level) => !(box[6] > (level || 0));
/* How tall a machine stands, in world pixels: where its tag goes. */
function machineTop(b) {
  let top = 0;
  for (const box of boxesOf(b.type)) if (boxShown(box, b.level)) top = Math.max(top, box[4]);
  return top * HEIGHT_UNITS;
}
/* The ray under a point on the screen: the floor point there, and how far
   it moves across the floor for each unit it climbs towards the camera. */
const ray = {x: 0, y: 0, dx: 0, dy: 0};
function rayAt(px, py) {
  const [gx, gy] = world(px, py);
  // Climbing h units keeps the point on the same pixel if it moves k tiles
  // towards the camera along both turned axes.
  const k = UNIT * Math.cos(PITCH) / (2 * ISO_Y);
  ray.x = gx; ray.y = gy; ray.dx = k * rotC + k * rotS; ray.dy = -k * rotS + k * rotC;
  return ray;
}
/* Where along the ray (in units of height) it leaves a box on the camera's
   side, or -1 if it misses. Higher is nearer the camera. */
function rayBox(r, x0, h0, y0, x1, h1, y1) {
  let lo = h0, hi = h1;
  if (Math.abs(r.dx) < 1e-9) { if (r.x < x0 || r.x > x1) return -1; } else {
    let a = (x0 - r.x) / r.dx, b = (x1 - r.x) / r.dx;
    if (a > b) [a, b] = [b, a];
    lo = Math.max(lo, a); hi = Math.min(hi, b);
  }
  if (Math.abs(r.dy) < 1e-9) { if (r.y < y0 || r.y > y1) return -1; } else {
    let a = (y0 - r.y) / r.dy, b = (y1 - r.y) / r.dy;
    if (a > b) [a, b] = [b, a];
    lo = Math.max(lo, a); hi = Math.min(hi, b);
  }
  return hi >= lo ? hi : -1;
}
/* A hit on marine equipment can be below deck. Only -1 means a miss. */
function machineDepth(r, b) {
  const spec = MACHINES[b.type], cx = b.x + spec.size / 2, cy = b.y + spec.size / 2;
  let best = -1;
  for (const box of boxesOf(b.type)) {
    if (!boxShown(box, b.level)) continue;
    const h = rayBox(r, cx + box[0], box[1], cy + box[2], cx + box[3], box[4], cy + box[5]);
    if (h > best) best = h;
  }
  return best;
}
/* The machine under a point: the one the ray meets nearest the camera.
   Small machines among big ones are easier to hit: a machine whose own
   footprint is under the pointer wins over a taller one in front of it
   whose box only clips the ray at its very edge (within an eighth of a
   tile of empty air). */
let pickedDepth = -1;
function machineHit(px, py) {
  const r = rayAt(px, py);
  let best = null, bestH = -1;
  for (const b of state.buildings) {
    const h = machineDepth(r, b);
    if (h > bestH) { bestH = h; best = b; }
  }
  if (best) {
    const footprint = state.buildings.find(b => {
      const n = MACHINES[b.type].size;
      return r.x >= b.x && r.x < b.x + n && r.y >= b.y && r.y < b.y + n;
    });
    if (footprint && footprint !== best && machineDepth(r, footprint) > -1) {
      const n = MACHINES[best.type].size, cx = best.x + n / 2, cy = best.y + n / 2;
      // How far inside the front machine's boxes the ray passes: if only just, the footprint's machine wins.
      let inner = false;
      for (const box of boxesOf(best.type)) {
        if (!boxShown(box, best.level)) continue;
        const m = .12;
        if (rayBox(r, cx + box[0] + m, box[1], cy + box[2] + m, cx + box[3] - m, box[4], cy + box[5] - m) > -1) { inner = true; break; }
      }
      if (!inner) { best = footprint; bestH = machineDepth(r, footprint); }
    }
  }
  pickedDepth = bestH;
  return best;
}
const onPlantFloor = (x, y) => document.elementFromPoint(x, y) === canvas;
/* Where a new machine goes for a point on the screen: its footprint's middle
   under the pointer. Anchored by a corner, as the 2D game is, a big machine
   sits tiles away from the pointer once the view is turned, because the
   corner is then on another side of it. A 1x1 machine is on the tile under
   the pointer, as before. */
function placementAt(x, y) {
  const [wx, wy] = world(x, y), n = MACHINES[placement].size;
  return [Math.round(wx - n / 2), Math.round(wy - n / 2)];
}
function relocationTarget(x, y) {
  const [tileX, tileY] = world(x, y);
  return {...relocation.building, x: Math.round(tileX - relocation.grabX), y: Math.round(tileY - relocation.grabY)};
}
function cancelRelocation() {
  if (!relocation) return;
  relocation = null;
  document.querySelector('#move-note').hidden = true;
  canvas.classList.remove('moving');
}
// Clear only the rejection for the previous move. A separate grant or
// research message on the same card must stay visible.
let lastMoveIssue = '';
function retryMove() {
  if (!lastMoveIssue) return;
  const index = toastLines.indexOf(lastMoveIssue);
  lastMoveIssue = '';
  if (index < 0) return;
  const note = document.getElementById('toast');
  toastLines.splice(index, 1);
  note.children[index]?.remove();
  note.hidden = !toastLines.length;
  document.body.style.setProperty('--toast-height', note.offsetHeight + 'px');
}
function finishRelocation(x, y) {
  if (!onPlantFloor(x, y)) return;
  const building = relocation.building;
  const target = relocationTarget(x, y);
  if (target.x === building.x && target.y === building.y) return;
  const loss = isTower(building.type) ? coolingLossNote(building, target.x, target.y) : '';
  if (!relocateBuilding(building, target.x, target.y, occupancy)) {
    lastMoveIssue = validRelocation(building, target.x, target.y, occupancy);
    toast(lastMoveIssue);
    return;
  }
  machineLanded(building.id, 12);
  toast(machineName(building) + ' moved' + (loss ? ' · ' + loss : ''));
  saveGame();
}

/* Floating words and sparks, on the see-through canvas over Godot's. */
const EFFECT_FONT = "700 13px 'IBM Plex Mono', 'SFMono-Regular', Consolas, monospace";
const tagHeight = () => width <= 680 ? 19 : 26;
function tagShowing(id) {
  const tag = tagButtons.get(id);
  return tag !== undefined && !tag.hidden;
}
let overlayDirty = false;
function drawEffects(t, dt) {
  if (overlayDirty) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); overlayDirty = false; }
  if (!effects.length) return;
  overlayDirty = true;
  ctx.save();
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i], age = t - e.start, f = age / e.duration;
    if (f >= 1) { effects.splice(i, 1); continue; }
    if (e.text) continue;
    ctx.globalAlpha = Math.min(1, (1 - f) * 2.4);
    const x = screenX(e.x, e.y) + e.vx * age * viewS, y = screenY(e.x, e.y, e.z) + (e.vy * age + 40 * age * age) * viewS;
    const r = Math.max(.6, e.r * (1 - .35 * f) * viewS);
    ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.font = EFFECT_FONT;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = '#f9fbf2';
  const still = reduceMotion.matches, settle = still ? 1 : 1 - Math.exp(-dt * 12), rise = still ? 0 : 28;
  for (let i = 0; i < effects.length; i++) {
    const e = effects[i];
    if (!e.text) continue;
    const f = (t - e.start) / e.duration;
    e.lift += ((tagShowing(e.id) ? tagHeight() + 4 : 6) - e.lift) * settle;
    const x = screenX(e.x, e.y), y = screenY(e.x, e.y, e.top) - e.lift - rise * f;
    ctx.globalAlpha = Math.min(1, (1 - f) * 2.4);
    ctx.strokeText(e.text, x, y);
    ctx.fillStyle = e.color; ctx.fillText(e.text, x, y);
  }
  ctx.restore();
}
const SPARKS = ['#e1edb2', '#eba36c', '#f7faf0'], DUST_SPARKS = ['#c9cfc6', '#9aa59b', '#7d887e', '#b3bcb1'];
function pop(building, text, color, count = 10, palette = null) {
  if (!building || !MACHINES[building.type]) return;
  const spec = MACHINES[building.type], size = spec.size, x = building.x + size * .5, y = building.y + size * .5;
  if (text) effects.push({text, color, x, y, id: building.id, top: machineTop(building) + 12,
    lift: tagShowing(building.id) ? tagHeight() + 4 : 6, start: currentTime, duration: 1.38});
  if (reduceMotion.matches) return;
  for (let i = 0; i < count; i++) {
    effects.push({x, y, color: palette ? palette[i % palette.length] : i % 4 === 3 ? color : SPARKS[i % 4], z: machineTop(building) * .55, start: currentTime,
      duration: .43 + Math.random() * .45, vx: (Math.random() - .5) * 106, vy: -26 - Math.random() * 77, r: 1.15 + Math.random() * 1.75});
  }
}
/* Hooks for ui.js, as in world.js. */
/* Each floor keeps its own turn, as ui.js keeps each floor's camera: the
   camera it saved is in that turn's coordinates. showWorld calls
   resetWorldMotion after changing floor and before putting the camera back. */
const floorTurns = {};
let turnFloor = null;
function restoreFloorTurn() {
  if (turnFloor !== null) floorTurns[turnFloor] = turn.quarter;
  turnFloor = state.world;
  document.body.classList.toggle('offshore', turnFloor === 'seren');
  turn.quarter = floorTurns[state.world] ?? 0;
  rotC = [1, 0, -1, 0][turn.quarter]; rotS = [0, 1, 0, -1][turn.quarter];
  turn.goal = turn.angle = turn.quarter * 90;
}
/* An arrow key's step while placing, turned so that it moves the ghost the
   same way on screen in any turn (ui.js asks for it when it exists). */
function turnedStep([dx, dy]) {
  return [Math.round(dx * rotC + dy * rotS), Math.round(-dx * rotS + dy * rotC)];
}
// The menus change immediately. Until Godot draws the destination, cover
// the previous site with the new floor's grid and ignore blind presses.
// A later switch, even back to this same site, cancels the old reveal.
let floorChange = 0;
function resetWorldMotion() {
  if (state.world !== turnFloor) {
    if (viewReady && turnFloor !== null && typeof requestAnimationFrame === 'function') {
      canvas.dataset.nextFloor = state.world;
      floorChange++;
      if (overlayDirty) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    restoreFloorTurn();
  }
  touchHold = null;
  for (const p of down.values()) p.grab = null;
  spins.clear(); landFrom.clear();
  leaving.length = 0;
  dashPhase = 0; dashRate = 8;
  ringId = null; ringStart = -10;
  sceneVersion++;
}
function machineLeaving(building) {
  if (!building || !MACHINES[building.type] || reduceMotion.matches) return;
  const copy = {...building, leavingAt: currentTime};
  leaving.push(copy);
  pop(copy, '', '#8d978c', 9, DUST_SPARKS);
}
function machineLanded(id, amplitude = 8) {
  builtAt.set(id, currentTime);
  landFrom.set(id, amplitude);
}

/* Ruben and Jimmy, moved by the original ruben.js and jimmy.js. They are
   picked by a small box round each, the same ray as the machines. */
let ruben = null, jimmy = null, rubenHovered = false, jimmyHovered = false;
// Only the new Mainland sends these offsets. The existing flat export
// leaves both at zero. Never put them into the jump or save data.
let rubenGround = 0, jimmyGround = 0;
const figureHeight = figure => (figure.z || 0) + (figure === ruben ? rubenGround : jimmyGround);
const rubenHand = {pointerId: null, offsetX: 0, offsetY: 0};
const rubenOnScreen = {x: 0, y: 0, ruben: true}, jimmyOnScreen = {x: 0, y: 0, jimmy: true};
function figureDepth(r, figure, tall) {
  if (!figure) return -1;
  const z = figureHeight(figure) / HEIGHT_UNITS, w = .28;
  return rayBox(r, figure.x - w, z, figure.y - w, figure.x + w, z + tall, figure.y + w);
}
const rubenTall = () => (RUBEN.height + 4) / HEIGHT_UNITS * 1.6, jimmyTall = () => (JIMMY.height + 4) / HEIGHT_UNITS * 1.4;
function rubenUnder(x, y) {
  if (!ruben || state.world !== 'mainland') return false;
  const r = rayAt(x, y), h = figureDepth(r, ruben, rubenTall());
  if (h < 0) {
    // Never smaller than a fingertip, however far out the view is.
    const [sx, sy] = screen(ruben.x, ruben.y, figureHeight(ruben));
    return Math.abs(x - sx) <= 9 && y >= sy - 16 && y <= sy + 5 && machineHit(x, y) === null;
  }
  machineHit(x, y);
  return h >= pickedDepth;
}
function jimmyUnder(x, y) {
  if (!jimmy || state.world !== 'mainland' || jimmy.mode === 'away' || (jimmy.fade ?? 1) < .5) return false;
  const r = rayAt(x, y), h = figureDepth(r, jimmy, jimmyTall());
  if (h < 0) return false;
  machineHit(x, y);
  return h >= pickedDepth;
}
function rubenTarget(x, y) {
  const [tx, ty] = world(x, y + (RUBEN_THROW.lift + rubenGround * LIFT) * scale());
  return [tx + rubenHand.offsetX, ty + rubenHand.offsetY];
}
function letGoOfRuben(drop = false) {
  if (rubenHand.pointerId === null) return;
  rubenHand.pointerId = null;
  canvas.classList.remove('holding');
  if (!ruben) return;
  if (drop) { ruben.vx = 0; ruben.vy = 0; }
  releaseRuben(ruben);
  if (reduceMotion.matches) settleRuben(ruben, state.buildings);
}
function settleRubenNow() {
  letGoOfRuben(true);
  sendJimmyAway(jimmy);
  // Always the mainland in the game: after Legacy, state can still be the old floor.
  if (ruben) settleRuben(ruben, game.worlds.mainland.buildings);
}
function updateCrewName(figure) {
  const visible = figure && figure.x >= 0 && figure.x <= width && figure.y >= 0 && figure.y <= height;
  crewName.hidden = !visible;
  if (!visible) return;
  if (figure.ruben || figure.jimmy) {
    const who = figure.ruben ? RUBEN : JIMMY;
    if (crewName.dataset.who !== who.name) {
      crewName.innerHTML = '<strong>' + who.name + '</strong><small>' + who.note + '</small>';
      crewName.dataset.who = who.name;
    }
  } else if (crewName.dataset.who !== figure.technician.name) {
    // A technician has a name and no note, as in world.js.
    crewName.dataset.who = figure.technician.name;
    setText('crew-name', figure.technician.name);
  }
  const tall = figure.ruben ? rubenTall() : figure.jimmy ? jimmyTall() : (TECHNICIAN_HEIGHT + 3) / HEIGHT_UNITS;
  crewName.style.left = clamp(figure.x, 35, width - 35) + 'px';
  crewName.style.top = Math.max(width <= 680 ? 129 : 98, figure.y - tall * HEIGHT_UNITS * LIFT * scale() - 5) + 'px';
}

/* The lab technicians, as the 2D draws them (art.js), stood up in 3D. Each
   is the original's drawing on an upright card on its lab's deck, which
   Godot turns to face the camera; the machines in front of a card hide it
   as they hide each other, so no figure shows through a wall. The page
   paints every pose once into one sheet (crewAtlas), and each frame says
   where each technician is and which pose they are in (crewRows). Godot
   draws them all as one MultiMesh, and their shadows as another.
   The sheet: a row per technician, a column per pose. A cell is CREW_CELL
   world pixels with the feet at CREW_FOOT, painted CREW_SHEET_SCALE times
   over so the figures stay sharp when zoomed in. Poses: idle at the bench,
   five steps of the hand at work, nine of the stride. */
const CREW_CELL = [24, 34], CREW_FOOT = [9, 30], CREW_SHEET_SCALE = 5;
const CREW_GESTURES = 5, CREW_STRIDES = 9, CREW_POSES = 1 + CREW_GESTURES + CREW_STRIDES;
function crewPoseIndex(p) {
  if (p.idle) return 0;
  if (!p.walking) return 1 + Math.round(clamp(p.gesture / .9, 0, 1) * (CREW_GESTURES - 1));
  return 1 + CREW_GESTURES + Math.round(clamp((p.step + 1) / 2, 0, 1) * (CREW_STRIDES - 1));
}
let crewSheet = null;
function crewAtlas() {
  if (crewSheet !== null) return crewSheet;
  crewSheet = '';
  const sheet = document.createElement('canvas'), k = CREW_SHEET_SCALE;
  sheet.width = CREW_POSES * CREW_CELL[0] * k; sheet.height = LAB_TECHNICIANS.length * CREW_CELL[1] * k;
  const g = sheet.getContext('2d');
  if (!g || typeof sheet.toDataURL !== 'function') return crewSheet;
  const pose = {x: 0, y: 0, facing: 1};
  for (let index = 0; index < LAB_TECHNICIANS.length; index++) {
    for (let cell = 0; cell < CREW_POSES; cell++) {
      const stride = cell - 1 - CREW_GESTURES;
      pose.technician = LAB_TECHNICIANS[index]; pose.index = index;
      pose.idle = cell === 0; pose.walking = stride >= 0;
      pose.gesture = cell > 0 && !pose.walking ? (cell - 1) / (CREW_GESTURES - 1) * .9 : 0;
      pose.step = pose.walking ? stride / (CREW_STRIDES - 1) * 2 - 1 : 0;
      // technicianArt stands them at floorPoint(0, 0, LAB_DECK_HEIGHT), so
      // the deck's height is added back to put the feet on CREW_FOOT.
      g.setTransform(k, 0, 0, k, (cell * CREW_CELL[0] + CREW_FOOT[0]) * k, (index * CREW_CELL[1] + CREW_FOOT[1] + LAB_DECK_HEIGHT) * k);
      technicianArt(g, pose, false);
    }
  }
  const png = sheet.toDataURL('image/png');
  // px: tiles a world pixel spans across the screen and upwards, so the
  // figures are as wide as in 2D and as tall as the models' own heights.
  crewSheet = JSON.stringify({png: png.slice(png.indexOf(',') + 1), cols: CREW_POSES, rows: LAB_TECHNICIANS.length,
    cell: CREW_CELL, foot: CREW_FOOT, px: [1 / UNIT, 1 / HEIGHT_UNITS]});
  return crewSheet;
}
/* This frame's technicians, nearest the camera last. The objects are kept
   and filled in again each frame; crewCount says how many are in use. */
const crewOnScreen = [], crewRows = [];
let crewCount = 0, visibleTechnician = null, crewTaken = false;
const technicianSlot = () => ({x: 0, y: 0, wx: 0, wy: 0, h: 0, depth: 0, labId: 0, index: 0, technician: null,
  cell: 0, facing: 1, alpha: 1, pose: {}});
const crewRound = v => Math.round(v * 1000) / 1000;
function collectCrew(t, still) {
  crewCount = 0; crewRows.length = 0;
  // Not while a machine is being placed or moved, as in world.js.
  if (look3d.preview) return;
  const idle = !state.projects.length, swing = turn.angle * Math.PI / 180, c = Math.cos(swing), s = Math.sin(swing);
  const cull = !turning();
  for (const b of state.buildings) {
    if (b.type !== 'lab') continue;
    if (cull) {
      const x = screenX(b.x + .5, b.y + .5), y = screenY(b.x + .5, b.y + .5, LAB_DECK_HEIGHT);
      if (x < -80 || x > width + 80 || y < -40 || y > height + 120) continue;
    }
    // A lab just built drops in with its crew on board, as machineState lands it.
    let rise = 0, alpha = 1;
    const built = builtAt.get(b.id);
    if (built !== undefined) {
      const age = clamp((t - built) / .42, 0, 1), from = landFrom.get(b.id) ?? 22;
      rise = still ? 0 : from * (1 - age) ** 2;
      alpha = 1 - .52 * (1 - age) * Math.min(1, from / 22);
    }
    for (let index = 0; index < LAB_TECHNICIANS.length; index++) {
      const f = crewOnScreen[crewCount] || (crewOnScreen[crewCount] = technicianSlot());
      const p = labCrewMember(t + b.id * .73, still, idle, index, f.pose);
      f.wx = b.x + p.x; f.wy = b.y + p.y; f.h = (LAB_DECK_HEIGHT + rise) / HEIGHT_UNITS;
      f.x = screenX(f.wx, f.wy); f.y = screenY(f.wx, f.wy, LAB_DECK_HEIGHT + rise);
      f.labId = b.id; f.index = index; f.technician = p.technician; f.alpha = alpha;
      // They face the way they walk, or at the bench the lab's middle, on
      // the screen as it is drawn now (in the unturned view this is exactly
      // the 2D's facing). The eased angle keeps them right during a turn.
      const dx = p.walking ? p.dx : .5 - p.x, dy = p.walking ? p.dy : .5 - p.y;
      f.facing = Math.sign((dx * c - dy * s) - (dx * s + dy * c)) || p.facing;
      f.depth = (f.wx * c - f.wy * s) + (f.wx * s + f.wy * c);
      f.cell = index * CREW_POSES + crewPoseIndex(p);
      // Further back first, so that one in front is drawn over one behind.
      let i = crewCount++;
      while (i > 0 && crewOnScreen[i - 1].depth > f.depth) { crewOnScreen[i] = crewOnScreen[i - 1]; i--; }
      crewOnScreen[i] = f;
    }
  }
  for (let i = 0; i < crewCount; i++) {
    const f = crewOnScreen[i];
    crewRows.push(crewRound(f.wx), crewRound(f.h), crewRound(f.wy), f.cell, f.facing, crewRound(f.alpha));
  }
}
/* The technician under a point on the screen, if no machine stands in front
   of them there: a box round each, about 14 screen pixels wide and as tall
   as they are, met by the same ray as the machines. */
function technicianUnder(x, y) {
  if (!crewCount) return null;
  const r = rayAt(x, y), w = Math.max(7, 5 / viewS) / (2 * ISO_X), tall = (TECHNICIAN_HEIGHT + 3) / HEIGHT_UNITS;
  let best = null, bestH = -1;
  for (let i = 0; i < crewCount; i++) {
    const f = crewOnScreen[i];
    const h = rayBox(r, f.wx - w, f.h, f.wy - w, f.wx + w, f.h + tall, f.wy + w);
    if (h > bestH) { bestH = h; best = f; }
  }
  if (!best) return null;
  machineHit(x, y);
  // Godot stands each card a little towards the camera (CREW_LEAN in
  // main.gd), so feet just in front of their own deck still count.
  return bestH + .03 >= pickedDepth ? best : null;
}
function tappedFigure() {
  for (let i = 0; i < crewCount; i++) {
    const f = crewOnScreen[i];
    if (f.labId === tappedTechnician.labId && f.index === tappedTechnician.index) return f;
  }
  return null;
}

/* Name tags, as world.js writes them: only what changed. */
const visibleTags = new Set();
const overHud = [document.querySelector('#world-switch'), document.querySelector('.site-label')].filter(Boolean)
  .map(node => ({node, left: 0, top: 0, right: 0, bottom: 0}));
let hudStale = true;
if (typeof ResizeObserver === 'function') {
  const watch = new ResizeObserver(() => { hudStale = true; });
  for (const box of overHud) watch.observe(box.node);
}
addEventListener('resize', () => { hudStale = true; });
function underHud(x, y, characters) {
  if (hudStale) {
    hudStale = false;
    for (const box of overHud) {
      const r = box.node.hidden ? null : box.node.getBoundingClientRect();
      box.left = r ? r.left : 0; box.right = r ? r.right : 0; box.top = r ? r.top : 0; box.bottom = r ? r.bottom : 0;
    }
  }
  const half = width <= 680 ? characters * 2.45 + 11 : characters * 3.05 + 16, top = y - tagHeight();
  for (let i = 0; i < overHud.length; i++) {
    const box = overHud[i];
    if (box.right > box.left && box.bottom > box.top && x + half > box.left && x - half < box.right && y > box.top && top < box.bottom) return true;
  }
  return false;
}
function updateTags() {
  visibleTags.clear();
  // At the finished plant overview, a starter tag would hide its neighbour.
  // Keep hovered and selected tags and restore all three when zoomed in.
  const overview = viewing === 'end' && (width <= 680 ? viewS < .6 : camera.z < .84);
  if (!placement && !relocation && !turning()) for (const b of state.buildings) {
    if ((overview || b.id > 3) && b.id !== selectedId && b.id !== hoverId) continue;
    const spec = MACHINES[b.type], cx = b.x + spec.size * .5, cy = b.y + spec.size * .5;
    const offset = b.type === 'manual' && width > 680 && b.id === 1 ? 18 : 0;
    const x = screenX(cx, cy) - offset, y = screenY(cx, cy, machineTop(b) + 12);
    if (x < 32 || x > width - 32 || y < (width <= 680 ? 124 : 96) || y > height - 65) continue;
    const name = machineName(b), label = b.type === 'reactor' && b.level ? 'Experimental MK-II' : spec.tag;
    if (underHud(x, y, label.length)) continue;
    visibleTags.add(b.id);
    let tag = tagButtons.get(b.id);
    if (!tag) {
      tag = document.createElement('button');
      tag.className = 'machine-tag';
      tag.style.setProperty('--tag-color', spec.color);
      tag.innerHTML = '<span class="tag-dot"></span><span></span>';
      tag.addEventListener('click', () => openMachine(b.id));
      tag.machineId = b.id;
      labelLayer.appendChild(tag);
      tagButtons.set(b.id, tag);
    }
    if (tag.shownName !== name || tag.shownLabel !== label) {
      tag.shownName = name; tag.shownLabel = label;
      tag.title = name;
      tag.setAttribute('aria-label', 'Open ' + name);
      tag.lastElementChild.textContent = label;
    }
    if (tag.shownOffset !== offset) {
      tag.shownOffset = offset;
      tag.style.setProperty('--stem', offset + 'px');
    }
    if (tag.shownX !== x) { tag.shownX = x; tag.style.left = x + 'px'; }
    if (tag.shownY !== y) { tag.shownY = y; tag.style.top = (y - 70) + 'px'; }
    const chosen = b.id === selectedId;
    if (tag.shownActive !== chosen) { tag.shownActive = chosen; tag.classList.toggle('active', chosen); }
  }
  for (const tag of tagButtons.values()) {
    const hide = !visibleTags.has(tag.machineId);
    if (tag.hidden !== hide) tag.hidden = hide;
  }
}

/* What Godot draws, as world.js would have drawn it. Kept between frames
   and filled in again; Godot reads it as JSON through CM3D.frame(). */
let sceneVersion = 1, sceneKey = 0, sceneFloor = null;
function plantKey(buildings) {
  let h = buildings.length | 0;
  for (const b of buildings) h = (Math.imul(h ^ (b.id * 73856093 ^ b.x * 19349663 ^ b.y * 83492791 ^ (b.level || 0) * 2654435761), 16777619) + 1) | 0;
  return h;
}
const look3d = {preview: null, previewIssue: '', reach: null, hoverTile: null, ring: null, hold: null, flowing: false, fill: 0};
// Retain the renderer's exact rounding at halfway values. Ordinary
// animation samples need no conversion to decimal text and back.
function draw3(value) {
  const scaled = value * 1000;
  return scaled - Math.floor(scaled) === .5 ? +value.toFixed(3) : Math.round(scaled) / 1000;
}
function draw2(value) {
  const scaled = value * 100;
  return scaled - Math.floor(scaled) === .5 ? +value.toFixed(2) : Math.round(scaled) / 100;
}
function machineState(b, t, still, step, spinEase, active, fill, reuse = false) {
  const spec = MACHINES[b.type], reactor = isReactor(b.type), fusion = isFusion(b), transport = isTransport(b);
  const gone = b.leavingAt !== undefined;
  const env = state.env, wind = env ? env.wind : 12, windFactor = env ? env.windFactor : 1;
  const pulse = !still && b.type === 'manual' ? Math.max(0, 1 - (t - lastSplit) / .54) : 0;
  const working = gone ? false : isTower(b.type) ? (state.coolingSupply ?? 1) > 0 && reactorsInRange(state, b) > 0 :
    isLine(b) ? b.status === 'running' && !b.hold && (b.supply ?? 1) > 0 :
    transport ? transportOnline(b) && (b.type === 'teleporter' || siteConnected(game, state.world)) :
    fusion ? tokamakLive(b) :
    b.type === 'lab' ? state.projects.length > 0 :
    b.type === 'exchange' || b.type === 'observatory' ? true :
    b.type === 'solar' ? active && daylight(state, spec) > 0 :
    b.type === 'wind' ? active && windFactor > 0 : active && !(reactor && b.shutdown);
  const power = reactor ? (b.power ?? 1) : 1;
  const target = b.type === 'manual' ? .155 + .845 * pulse : b.type === 'exchange' ? 1 : !working ? 0 :
    reactor ? power * reactorMode(b).output : b.type === 'wind' ? clamp(wind / 12, .5, 1.5) : 1;
  let spin = spins.get(b.id);
  if (spin === undefined) {
    spin = {rate: target, phase: b.id * .27, row: []};
    spins.set(b.id, spin);
  }
  else if (!gone) { spin.rate += (target - spin.rate) * spinEase; spin.phase += step * spin.rate; }
  // How brightly its lights burn, 0 to 1, as the 2D art lights them.
  const glow = gone ? 0 : reactor ? (b.shutdown ? 0 : clamp((b.heat ?? 20) / 100, .15, 1)) :
    fusion ? clamp((b.plasma || 0) * 1.2, 0, 1) :
    transport ? (transportOnline(b) ? 1 : (b.charge || 0) / spec.charge * .5) :
    b.status !== undefined ? (working ? 1 : 0) : b.type === 'manual' ? Math.max(.12, pulse) : working ? 1 : .15;
  const status = reactor && !b.shutdown ? reactorStatus(b) : '';
  const heat = !reactor ? 0 : b.shutdown ? 4 : status === 'Stable' ? 1 : status === 'Hot' ? 2 : 3;
  const store = transport ? (b.charge || 0) / spec.charge : spec.capacity ? fill : b.type === 'isostore' ? isotopeStock(state.materials) / Math.max(1, isotopeCapacity(state)) :
    b.type === 'fuelproc' ? fuelStock(state.fuel) / Math.max(1, fuelCapacity(state)) : 0;
  const progress = b.status === undefined || b.status === 'idle' ? -1 : b.type === 'isotope' ? b.progress / isotopeBatchEnergy(b.recipe) :
    b.type === 'fuelproc' ? b.progress / fuelBatchEnergy(state, b.recipe) : b.type === 'fabricator' ? b.progress / componentBatchEnergy(b.recipe) : -1;
  let age = 1, from = 22;
  const buildTime = gone ? undefined : builtAt.get(b.id);
  if (buildTime !== undefined) {
    age = clamp((t - buildTime) / .42, 0, 1);
    from = landFrom.get(b.id) ?? 22;
    if (age >= 1) { builtAt.delete(b.id); landFrom.delete(b.id); }
  }
  const drop = Math.min(1, from / 22), away = gone ? clamp((t - b.leavingAt) / LEAVE_TIME, 0, 1) : 0;
  const rise = still ? 0 : gone ? -8 * away : from * (1 - age) ** 2;
  const alpha = gone ? 1 - away : 1 - .52 * (1 - age) * drop;
  const flags = (working ? 1 : 0) | (!gone && b.id === selectedId ? 2 : 0) | (!gone && b.id === hoverId ? 4 : 0) |
    (!gone && isLine(b) && b.status === 'running' && !working ? 8 : 0) | (reactor && b.shutdown ? 16 : 0) |
    (fusion && (b.plasma || 0) > .02 ? 32 : 0) | (b.wear > .5 ? 64 : 0) | (fusion && !gone && tokamakState(b) === 'unstable' ? 128 : 0) | (b.type === 'solar' ? Math.round(clamp(daylight(state, spec), 0, 1) * 15) << 8 : 0) |
    (fusion && b.status === 'starting' ? 4096 : 0) |
    (fusion && b.mods?.magnets ? 8192 : 0) | (fusion && b.mods?.heating ? 16384 : 0) |
    (fusion && (b.mods?.injection || b.mods?.fuel) ? 32768 : 0);
  // Only the frame writer consumes the row immediately. A caller taking
  // two snapshots of one machine must be able to compare them afterwards.
  const row = reuse ? spin.row : [];
  row[0] = gone ? -b.id : b.id;
  row[1] = draw3(spin.phase); row[2] = draw3(glow); row[3] = heat;
  row[4] = draw3(clamp(store, 0, 1)); row[5] = draw3(clamp(progress, -1, 1));
  row[6] = draw3(rise / HEIGHT_UNITS); row[7] = draw3(alpha);
  row[8] = flags; row[9] = draw2(fusion ? b.stability ?? 1 : 0);
  return row;
}
const frameRows = [], tileBuffer = [];
function renderWorld(t, dt) {
  if (turnFloor === null) turnFloor = state.world;
  const still = reduceMotion.matches, step = still ? 0 : dt;
  const ease = still ? 1 : 1 - Math.exp(-dt * 14);
  camera.x = lerp(camera.x, camera.targetX, ease); camera.y = lerp(camera.y, camera.targetY, ease); camera.z = lerp(camera.z, camera.targetZ, ease);
  turn.angle = still ? turn.goal : lerp(turn.angle, turn.goal, 1 - Math.exp(-dt * 11));
  if (!turning()) { turn.goal = turn.quarter * 90; turn.angle = turn.goal; }
  viewS = scale(); viewCx = centreX(); viewCy = centreY();
  keepNearPlant(ease);
  const fill = state.energy / totalCapacity(state), active = fill < .9999;
  for (let i = leaving.length - 1; i >= 0; i--) {
    const gone = leaving[i];
    if (t - gone.leavingAt < LEAVE_TIME && t >= gone.leavingAt) continue;
    leaving.splice(i, 1);
    spins.delete(gone.id);
  }
  if (selectedId !== lastSelected) {
    if (selectedId !== null && !still) { ringId = selectedId; ringStart = t; }
    lastSelected = selectedId;
  }
  const spinEase = 1 - Math.exp(-step * 4);
  const hoveredMachine = pointer.inside && !placement && !down.size && !turning() ? machineHit(pointer.x, pointer.y) : null;
  hoverId = hoveredMachine?.id ?? null;
  canvas.classList.toggle('machine-hover', hoverId !== null);
  if (pointer.inside) {
    hoveredTile = world(pointer.x, pointer.y, tileBuffer);
    hoveredTile[0] = Math.floor(hoveredTile[0]); hoveredTile[1] = Math.floor(hoveredTile[1]);
    if (placement && !down.size) placementTile = placementAt(pointer.x, pointer.y);
  }
  const flowing = currentTime - lastEnergyActivity < 1.1 || (active && totalOutput(state) > 0);
  dashRate += ((flowing ? 23 : 8) - dashRate) * spinEase;
  dashPhase = (dashPhase + step * dashRate) % 31;
  const preview = relocation ? relocationTarget(pointer.x, pointer.y) :
    placementTile && placement ? {id: 0, type: placement, x: placementTile[0], y: placementTile[1], level: 0} : null;
  look3d.preview = preview; look3d.previewIssue = '';
  if (preview) {
    if (relocation) {
      const issue = onPlantFloor(pointer.x, pointer.y) ? validRelocation(relocation.building, preview.x, preview.y, occupancy) : 'Release over the plant floor';
      look3d.previewIssue = issue;
      setText('move-note', issue || ('Release to move ' + machineName(preview)));
    } else {
      const spec = MACHINES[placement], issue = validPlacement(state, placement, preview.x, preview.y, occupancy);
      look3d.previewIssue = issue;
      setText('placement-text', issue || ((coarsePointer.matches ? 'Tap' : 'Click') + ' a free tile for the ' + spec.name.toLowerCase() + ' · ' + money(constructionPrice(state, placement), 0)));
    }
  }
  let reach = preview && isTower(preview.type) ? preview : null;
  if (!reach && selectedId !== null) for (const b of state.buildings) if (b.id === selectedId && isTower(b.type)) reach = b;
  look3d.reach = reach;
  look3d.hoverTile = hoveredTile && pointer.inside && !placement && !down.size && !hoverId && !turning() ? hoveredTile : null;
  look3d.ring = null;
  if (ringId !== null) {
    const f = (t - ringStart) / RING_TIME;
    if (f < 0 || f >= 1 || ringId !== selectedId) ringId = null;
    else look3d.ring = [ringId, +f.toFixed(3)];
  }
  look3d.hold = null;
  if (touchHold !== null && touchHold.grab && !gestureDragged && !relocation && performance.now() - touchHold.time >= TOUCH_HOLD) {
    if (!touchHold.ready) {
      touchHold.ready = true;
      if (navigator.userActivation?.hasBeenActive && navigator.vibrate) navigator.vibrate(10);
    }
    look3d.hold = touchHold.grab.building.id;
  }
  look3d.flowing = flowing; look3d.fill = fill;
  // Ruben and Jimmy, on the mainland, as world.js moves them.
  if (state.world === 'mainland') {
    if (!ruben) ruben = freshRuben(state.buildings);
    if (rubenHand.pointerId !== null) holdRuben(ruben, state.buildings, ...rubenTarget(pointer.x, pointer.y), dt);
    stepRuben(ruben, state.buildings, still ? 0 : dt);
    if (!jimmy) jimmy = freshJimmy();
    stepJimmy(jimmy, ruben, state.buildings, still ? 0 : dt);
  }
  collectCrew(t, still);
  // Who is under the pointer, before the machines' rows and tags are
  // written: a machine behind Ruben or Jimmy is then not marked hovered for
  // Godot, nor its tag shown. A technician comes first, as in world.js, and
  // leaves their lab hovered, as the 2D does.
  visibleTechnician = null;
  if (!placement && !down.size && !turning()) {
    if (tappedTechnician) visibleTechnician = tappedFigure();
    else if (pointer.inside && pointer.type !== 'touch') visibleTechnician = technicianUnder(pointer.x, pointer.y);
  }
  const looking = !visibleTechnician && !placement && !relocation && !down.size && pointer.inside && pointer.type !== 'touch' && !turning();
  rubenHovered = looking && rubenUnder(pointer.x, pointer.y);
  jimmyHovered = looking && !rubenHovered && jimmyUnder(pointer.x, pointer.y);
  if (rubenHovered || jimmyHovered) { hoverId = null; canvas.classList.remove('machine-hover'); }
  canvas.classList.toggle('ruben-hover', rubenHovered);
  // The machines, as Godot is to show them.
  let count = 0;
  for (const b of state.buildings) frameRows[count++] = machineState(b, t, still, step, spinEase, active, fill, true);
  for (const b of leaving) frameRows[count++] = machineState(b, t, still, step, spinEase, active, fill, true);
  frameRows.length = count;
  const key = plantKey(state.buildings) ^ (leaving.length * 7919);
  if (key !== sceneKey || sceneFloor !== state) { sceneKey = key; sceneFloor = state; sceneVersion++; }
  drawEffects(t, dt);
  updateTags();
  if (ruben) {
    rubenOnScreen.x = screenX(ruben.x, ruben.y);
    rubenOnScreen.y = screenY(ruben.x, ruben.y, figureHeight(ruben));
  }
  if (jimmy) {
    jimmyOnScreen.x = screenX(jimmy.x, jimmy.y);
    jimmyOnScreen.y = screenY(jimmy.x, jimmy.y, figureHeight(jimmy));
  }
  updateCrewName(rubenHovered ? rubenOnScreen : jimmyHovered ? jimmyOnScreen : visibleTechnician);
  frames++;
}
let frames = 0;

/* The pointer, as world.js has it. */
function updatePointer(e) { Object.assign(pointer, {x: e.clientX, y: e.clientY, inside: true, type: e.pointerType}); }
canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 && e.button !== 1) return;
  e.preventDefault(); updatePointer(e);
  // Before Godot has drawn the plant there is nothing to see to press on.
  if (!viewReady || canvas.dataset.nextFloor) return;
  // While the view is still swinging round, what is under the pointer on
  // screen is not yet where the rules have it. Nearly round (within 12
  // degrees), the turn is finished at once and the press goes ahead, so a
  // click soon after Q or E is not lost; earlier than that it is ignored,
  // as the picture is still too far from what the press would pick.
  if (turning() && !down.size) {
    if (Math.abs(turn.goal - turn.angle) > TURN_SNAP) return;
    turn.angle = turn.goal;
  }
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (!down.size) { gestureDragged = false; tappedTechnician = null; }
  const building = !down.size && !placement && e.button === 0 && !turning() ? machineHit(e.clientX, e.clientY) : null;
  if (!down.size && !placement && e.button === 0 && rubenUnder(e.clientX, e.clientY)) {
    const [hx, hy] = world(e.clientX, e.clientY + (RUBEN_THROW.lift + rubenGround * LIFT) * scale());
    rubenHand.offsetX = ruben.x - hx; rubenHand.offsetY = ruben.y - hy;
    rubenHand.pointerId = e.pointerId;
    grabRuben(ruben, ruben.x, ruben.y);
    closeAll();
    canvas.classList.add('holding');
    down.set(e.pointerId, {x: e.clientX, y: e.clientY, firstX: e.clientX, firstY: e.clientY, button: e.button, grab: null, ruben: true});
    canvas.setPointerCapture(e.pointerId);
    return;
  }
  let grab = null;
  if (building) {
    const [tileX, tileY] = world(e.clientX, e.clientY);
    grab = {building, grabX: tileX - building.x, grabY: tileY - building.y};
  }
  down.set(e.pointerId, {x: e.clientX, y: e.clientY, firstX: e.clientX, firstY: e.clientY, button: e.button,
    grab, touch: e.pointerType === 'touch', time: e.timeStamp});
  touchHold = grab && e.pointerType === 'touch' && !placement && down.size === 1 ? down.get(e.pointerId) : null;
  canvas.setPointerCapture(e.pointerId);
  if (down.size === 2) {
    touchHold = null;
    letGoOfRuben(true);
    const [a, b] = [...down.values()];
    a.ruben = b.ruben = false;
    pinch = Math.hypot(a.x - b.x, a.y - b.y);
    twist = Math.atan2(b.y - a.y, b.x - a.x); twisted = 0; twistTurns = 0;
    gestureDragged = true;
    cancelRelocation();
    a.grab = b.grab = null;
  }
});
canvas.addEventListener('pointermove', e => {
  updatePointer(e);
  if (e.pointerType !== 'touch') tappedTechnician = null;
  const p = down.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (p.ruben) { gestureDragged = true; return; }
  if (down.size === 2) {
    const [a, b] = [...down.values()], next = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinch > 2 && next > 2) zoomBy(next / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2, true);
    pinch = next;
    // Two fingers turned a quarter of the way round turn the view a quarter.
    // twisted is how far they have turned since they went down, twistTurns
    // the quarter turns that has made. The first comes early, at about 34
    // degrees, so it feels quick, and each one after it a full quarter
    // later, so the view never turns further than the fingers (it used to
    // turn about twice as far). Turned back, the view turns back about 17
    // degrees short of where it turned, so fingers held near that point
    // cannot flick it to and fro.
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    let change = angle - twist;
    if (change > Math.PI) change -= 2 * Math.PI;
    if (change < -Math.PI) change += 2 * Math.PI;
    twist = angle; twisted += change;
    const ahead = twistCount(twisted, .6), back = twistCount(twisted, .3);
    while (twistTurns < Math.min(ahead, back)) { turnView(1); twistTurns++; }
    while (twistTurns > Math.max(ahead, back)) { turnView(-1); twistTurns--; }
    return;
  }
  if (!gestureDragged && Math.hypot(p.x - p.firstX, p.y - p.firstY) > (p.touch ? TOUCH_SLOP : 5)) {
    gestureDragged = true;
    if (p.grab && !placement && (!p.touch || e.timeStamp - p.time >= TOUCH_HOLD)) {
      closeAll();
      retryMove();
      relocation = p.grab;
      setText('move-note', 'Release to move ' + machineName(relocation.building));
      document.querySelector('#move-note').hidden = false;
      canvas.classList.add('moving');
      return;
    }
    p.grab = null;
    // The ground stays under the pointer: the whole way from where it went down.
    moveCamera(p.firstX - p.x, p.firstY - p.y);
    camera.x = camera.targetX; camera.y = camera.targetY;
  } else if (gestureDragged && !p.grab) {
    moveCamera(-dx, -dy);
    camera.x = camera.targetX; camera.y = camera.targetY;
  }
  canvas.classList.toggle('dragging', gestureDragged && !p.grab);
});
function pointerEnd(e) {
  const p = down.get(e.pointerId);
  if (!p) return;
  down.delete(e.pointerId);
  if (touchHold === p) touchHold = null;
  pinch = null;
  if (p.ruben) {
    if (rubenHand.pointerId === e.pointerId) letGoOfRuben(e.type !== 'pointerup');
    return;
  }
  if (down.size) return;
  canvas.classList.remove('dragging');
  if (relocation) {
    if (e.type === 'pointerup') finishRelocation(e.clientX, e.clientY);
    cancelRelocation();
    return;
  }
  if (gestureDragged || e.type !== 'pointerup' || p.button !== 0) return;
  if (placement) {
    placementTile = placementAt(e.clientX, e.clientY);
    finishPlacement();
    return;
  }
  // A tap on a technician shows their name until the next touch, as in world.js.
  if (e.pointerType === 'touch') {
    const figure = technicianUnder(e.clientX, e.clientY);
    if (figure) { tappedTechnician = {labId: figure.labId, index: figure.index}; return; }
  }
  const building = machineHit(e.clientX, e.clientY);
  if (building) openMachine(building.id);
  else closeAll();
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('lostpointercapture', pointerEnd);
canvas.addEventListener('pointerleave', () => { if (!down.size) pointer.inside = false; });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  const amount = e.deltaY * (e.deltaMode === 1 ? 13 : e.deltaMode === 2 ? 250 : 1);
  zoomBy(Math.exp(-clamp(amount, -900, 900) * .0015), e.clientX, e.clientY);
}, {passive: false});
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  if (relocation) cancelRelocation();
  else if (placement) cancelPlacement();
});
addEventListener('resize', resize);
/* Q and E turn the view, as do the two buttons added to the map controls. */
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.matches?.('input, textarea')) return;
  const key = e.key.toLowerCase();
  if (key === 'q' || key === 'e') { e.preventDefault(); turnView(key === 'q' ? -1 : 1); }
  if (key === 'f' && focusSelected()) e.preventDefault();
});

// A raised span in front of a tidal row can hide all the water and the
// lower blades. Follow the service huts at the back of the row if all
// three legs have room. Leave tight crossings to the subsea cable cutouts.
function offshoreRoutes(buildings, runs) {
  const bays = buildings.filter(b => ['tidal', 'intake', 'floating'].includes(b.type));
  const turbines = bays.filter(b => b.type === 'tidal');
  if (!turbines.length) return runs;
  function clear(x, y, u, v) {
    return bays.every(b => {
      const n = MACHINES[b.type].size;
      return Math.max(x,u) < b.x-.22 || Math.min(x,u) > b.x+n+.22 ||
        Math.max(y,v) < b.y-.22 || Math.min(y,v) > b.y+n+.22;
    });
  }
  return runs.map(run => {
    if (run.length > 3) return run; // The original hand-laid starter cable.
    const [x,y] = run[0], [u,v] = run[run.length-1];
    if (Math.abs(u-x) < 2) return run;
    const front = run[1][1] === y ? y : v;
    let rear = front;
    for (const b of turbines) {
      if (b.x >= Math.min(x,u) && b.x+1 <= Math.max(x,u) &&
          front >= b.y+1 && front < b.y+2) rear = Math.min(rear,b.y-.5);
    }
    if (rear === front || !clear(x,y,x,rear) || !clear(x,rear,u,rear) || !clear(u,rear,u,v)) return run;
    const path = [run[0]];
    if (y !== rear) path.push([x,rear]);
    if (v !== rear) path.push([u,rear]);
    path.push(run[run.length-1]);
    return path;
  });
}

/* The plant, for Godot: the machines and the cables. Asked for only when
   sceneVersion has changed. */
function sceneJson() {
  // A scene may be requested between showWorld and the next renderWorld.
  // Wait for the packet whose machine rows also belong to the new site.
  if (canvas.dataset.nextFloor && sceneFloor === state) {
    const change = floorChange;
    requestAnimationFrame(() => {
      if (change === floorChange) delete canvas.dataset.nextFloor;
    });
  }
  // Feed the raised trays from dry machines only. The sea units have
  // subsea cables, so a turbine cannot steal the only route to a deck.
  const dry = state.world === 'seren' ? state.buildings.filter(b =>
    !['tidal', 'intake', 'floating'].includes(b.type)) : state.buildings;
  const cables = storageRails(dry, state.buildings);
  return JSON.stringify({
    version: sceneVersion, site: state.world, look: WORLDS[state.world].look,
    buildings: state.buildings.map(b => [b.id, b.type, b.x, b.y, MACHINES[b.type].size, b.level || 0]),
    leaving: leaving.map(b => [-b.id, b.type, b.x, b.y, MACHINES[b.type].size, b.level || 0]),
    cables: state.world === 'seren' ? offshoreRoutes(state.buildings,cables) : cables
  });
}
// Godot requests a string. Reuse the working rows up to that boundary.
// Never attach these render buffers to a building or a saved plant.
const frameFocus = [], frameGhost = [], frameReach = [], frameRuben = [], frameJimmy = [];
const framePacket = {v: 0, cam: [], b: frameRows, ghost: null, reach: null, tile: null, ring: null, hold: null,
  flow: [], weather: [], ruben: null, jimmy: null, held: 0, crew: crewRows, gfx: '', grid: 0, tune: null, still: 0};
function crewRow(r, row) {
  if (!r) return null;
  row[0] = draw3(r.x); row[1] = draw3(r.y); row[2] = draw3((r.z || 0) / HEIGHT_UNITS);
  row[3] = draw3(r.heading || 0); row[4] = r.mode || ''; row[5] = draw3(r.phase || 0);
  row[6] = draw2(r.gallop || 0); row[7] = draw3(r.step || 0); row[8] = draw2(r.fade ?? 1);
  row[9] = draw3(r.rope || 0);
  return row;
}
function frameJson() {
  const env = state.env, p = look3d.preview, reach = look3d.reach, out = framePacket;
  const {cam, weather, flow} = out;
  world(viewCx, viewCy, frameFocus);
  out.v = sceneVersion;
  cam[0] = +frameFocus[0].toFixed(4); cam[1] = +frameFocus[1].toFixed(4);
  cam[2] = +(viewS * UNIT).toFixed(4); cam[3] = draw3(45 + turn.angle);
  cam[4] = Math.round(viewCx); cam[5] = Math.round(viewCy); cam[6] = width; cam[7] = height;
  if (p) {
    frameGhost[0] = p.type; frameGhost[1] = p.x; frameGhost[2] = p.y; frameGhost[3] = look3d.previewIssue ? 0 : 1;
    frameGhost[4] = relocation ? relocation.building.id : 0;
    frameGhost[5] = relocation ? relocation.building.level || 0 : 0;
  }
  if (reach) {
    frameReach[0] = reach.x; frameReach[1] = reach.y; frameReach[2] = ECONOMY.reactorHeat.coolingRadius;
  }
  out.ghost = p ? frameGhost : null; out.reach = reach ? frameReach : null;
  out.tile = look3d.hoverTile; out.ring = look3d.ring; out.hold = look3d.hold;
  flow[0] = look3d.flowing ? 1 : 0; flow[1] = draw3(dashPhase / 31); flow[2] = draw3(clamp(look3d.fill, 0, 1));
  weather[0] = env?.phase || 'calm'; weather[1] = env?.kind || ''; weather[2] = draw3(env?.intensity || 0);
  weather[3] = +(env?.wind ?? 12).toFixed(1); weather[4] = draw2(env?.waves || 0);
  weather[5] = +(env?.temp ?? 15).toFixed(1); weather[6] = draw3(state.dust || 0);
  weather[7] = draw3(env ? daylight(state, MACHINES.solar) : 1); weather[8] = env?.severity || 0;
  out.ruben = state.world === 'mainland' ? crewRow(ruben, frameRuben) : null;
  out.jimmy = state.world === 'mainland' && jimmy && jimmy.mode !== 'away' ? crewRow(jimmy, frameJimmy) : null;
  out.held = rubenHand.pointerId !== null ? 1 : 0;
  out.gfx = graphicsLevel(); out.grid = placement || relocation || !buildMenu.hidden ? 1 : 0;
  out.tune = window.tune3d || null; out.still = reduceMotion.matches ? 1 : 0;
  return JSON.stringify(out);
}
/* The construction menu's pictures come from the same renderer as the
   floor. On a new renderer build Godot produces a fresh set in batches.
   Until a picture arrives, the original's drawing stands in. */
const thumbs = {};
const miniature2d = miniature;
window.miniature = function (target, type) {
  const picture = thumbs[type];
  if (!picture || !picture.complete || !picture.naturalWidth) { miniature2d(target, type); return; }
  target.width = 132; target.height = 118;
  const g = target.getContext('2d');
  g.clearRect(0, 0, 132, 118);
  g.drawImage(picture, 0, 0, 132, 118);
};
let thumbsWaiting = 0, thumbsSettled = 0;
// This shortcut is only for the disposable finished plant. Changing a
// sample restarts the weather, keeping any construction in this preview.
function openGobiPreview() {
  if (viewing !== 'end' || !keepsNoSave || !game.worlds.corran) return;
  showWorld('corran');
  if (width < 940 || height < 750) game.settings.tracker = false;
  stageWeather(state, 'dust', 1);
  const note = document.querySelector('#stage-note');
  if (note.querySelector('#gobi-weather')) return;
  const menu = document.createElement('select');
  menu.id = 'gobi-weather';
  menu.setAttribute('aria-label', 'Change weather on the Gobi Desert preview');
  menu.add(new Option('Gobi weather', ''));
  menu.options[0].disabled = true;
  menu.add(new Option('Clear', 'clear'));
  for (const kind of Object.keys(GOBI_SAMPLES)) {
    const name = ENVIRONMENT.floors.corran.hazards[kind].name.toLowerCase();
    ENVIRONMENT.severities.forEach((s, i) => menu.add(new Option(s.name + ' ' + name, kind + ':' + i)));
  }
  menu.selectedIndex = 0;
  // Native menu navigation must not also turn the view or place a machine.
  menu.addEventListener('keydown', event => event.stopPropagation());
  menu.addEventListener('blur', () => { menu.selectedIndex = 0; });
  menu.addEventListener('change', () => {
    const [kind, severity] = menu.value.split(':');
    if (state.world !== 'corran') switchWorld('corran');
    stageWeather(state, kind, Number(severity));
    renderSwitcher();
    if (document.activeElement !== menu) menu.selectedIndex = 0;
  });
  note.querySelector('span').textContent = 'Nothing here is saved.';
  note.prepend(menu);
  renderSwitcher();
  if (width > 680) {
    zoomBy(Math.min(1, (width - 300) / (890 * baseScale())), ...center(), true);
    moveCamera(-width * .165, -height * .025);
  } else {
    // A wrapped site list changes the free space. Fit the actual machine
    // bounds once on entry and leave the player's subsequent zoom alone.
    const top = document.querySelector('#world-switch').getBoundingClientRect().bottom;
    const bottom = note.getBoundingClientRect().top - 38; // folded tracker and gap
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const b of state.buildings) {
      const n = MACHINES[b.type].size;
      x0 = Math.min(x0, viewPoint(b.x, b.y + n)[0]);
      x1 = Math.max(x1, viewPoint(b.x + n, b.y)[0]);
      y0 = Math.min(y0, viewPoint(b.x, b.y, machineTop(b))[1]);
      y1 = Math.max(y1, viewPoint(b.x + n, b.y + n)[1]);
    }
    const fit = Math.min((width - 32) / (x1 - x0), (bottom - top - 8) / (y1 - y0));
    zoomBy(fit / scale(), ...center(), true);
    camera.targetX = (x0 + x1) / 2;
    camera.targetY = (y0 + y1) / 2;
    moveCamera(centreX() - width / 2, centreY() - (top + bottom) / 2);
  }
  camera.x = camera.targetX; camera.y = camera.targetY;
}

/* What Godot calls. */
window.CM3D = {
  usePictures() {
    const source = document.getElementById('construction-pictures');
    if (!source || (viewing && new URLSearchParams(location.search).has('renderIcons'))) return false;
    try {
      const pictures = JSON.parse(source.textContent);
      const types = Object.keys(MACHINES);
      if (!types.every(type => pictures[type]?.startsWith('iVBOR'))) return false;
      for (const type of types) window.CM3D.thumb(type, pictures[type]);
      return true;
    } catch { return false; }
  },
  thumb(type, base64) {
    const picture = new Image();
    thumbsWaiting++;
    picture.onload = picture.onerror = () => {
      thumbsWaiting--;
      // Once the pictures stop coming, the cache goes and an open construction
      // menu is drawn again, once and quietly.
      clearTimeout(thumbsSettled);
      thumbsSettled = setTimeout(() => {
        if (thumbsWaiting > 0 || typeof previewCache === 'undefined') return;
        previewCache.clear();
        const list = document.querySelector('#construction-list');
        if (!buildMenu.hidden && list) { list.dataset.revealed = ''; updateBuild(); }
      }, 250);
    };
    picture.src = 'data:image/png;base64,' + base64;
    thumbs[type] = picture;
  },
  crewGround(r, j) {
    rubenGround = r * HEIGHT_UNITS;
    jimmyGround = j * HEIGHT_UNITS;
  },
  frame: frameJson,
  scene: sceneJson,
  version: () => sceneVersion,
  /* The models' boxes, once Godot has them: {type: [[x0, h0, y0, x1, h1, y1], ...]}. */
  ready(json) {
    try {
      const boxes = JSON.parse(json);
      for (const [type, list] of Object.entries(boxes)) if (Array.isArray(list) && list.length) modelBoxes[type] = list;
    } catch (error) { console.error('CM3D.ready', error); }
    const preview = window.location?.search && viewing === 'end' && keepsNoSave && new URLSearchParams(location.search).get('site');
    if (preview === 'corran') openGobiPreview();
    // The private offshore shortcut opens only the disposable end plant.
    // Leave the left side clear for the site list and keep the whole row
    // and the fusion platform in view. No camera changes on a real save.
    if (preview === 'seren') {
      showWorld('seren');
      if (width < 940 || height < 750) game.settings.tracker = false;
      if (width > 680) {
        zoomBy(width < 950 ? .78 : .91, ...center(), true);
        moveCamera(-width * (width < 1150 ? .23 : .199), height * .018);
      } else {
        zoomBy(Math.min(1.15, width / (1520 * baseScale() * camera.z)), ...center(), true);
        [camera.targetX, camera.targetY] = viewPoint(2.5, -.4, 20);
        moveCamera(-.06 * width, centreY() - (height + hudHeight) / 2);
      }
      camera.x = camera.targetX; camera.y = camera.targetY;
    }
    viewReady = true;
    document.body.classList.add('world-ready');
    worldReady();
  },
  graphics: () => graphicsLevel(),
  /* The technicians' sheet of poses, as JSON with the PNG in base64. Godot
     asks once, and says with crewTaken whether it could use it. */
  crewAtlas,
  crewTaken(ok) { crewTaken = !!ok; },
  turn: direction => turnView(direction),
  quarter: () => turn.quarter,
  hit: (x, y) => machineHit(x, y)?.id ?? 0,
  tile: (x, y) => world(x, y).map(Math.floor),
  at: (x, y, z) => screen(x, y, z),
  frames: () => frames
};
