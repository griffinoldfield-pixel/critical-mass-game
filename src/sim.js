window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/sim.js');
/* Economy simulation and save migration. See balance.js for progression values. */
const STARTERS = [
  {id: 1, type: 'manual', x: 0, y: 1, level: 0},
  {id: 2, type: 'battery', x: -1, y: -1, level: 0},
  {id: 3, type: 'exchange', x: 2, y: -1, level: 0}
];
const SAVE_KEY = 'critical-mass-powerworks.v1';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const lerp = (a, b, t) => a + (b - a) * t;
const tiles = (x, y, size) => Array.from({length: size * size}, (_, i) => [x + i % size, y + Math.floor(i / size)]);
const tileKey = (x, y) => `${x},${y}`;
/* One plant floor. A floor on its own is a whole game, which is what the
   tests use; linkGame() swaps the bank, the technologies, the legacy and the
   settings for the ones every floor shares. */
function freshState(world = 'mainland') {
  return {
    world, energy: 0, time: 0, nextId: 4, lastAutoSale: 0, splitCount: 0,
    buildings: STARTERS.map(b => ({...b})), discovered: world === 'mainland' ? ['auto'] : [], projects: [], autoSell: true,
    bank: {flux: 0, earned: 0}, done: [], settings: {volume: .30, mute: false},
    legacy: freshLegacy(), links: 0, peers: [], discoveries: {}, discoveryClock: 0, materials: freshMaterials(), fuel: freshFuel(), components: freshComponents(), componentUpgrades: freshComponentUpgrades(),
    milestones: freshMilestones(), fusionStats: freshFusionStats(), fusionExperiments: freshFusionExperiments(), fuelStore: freshFuelStore(),
    // Weather and maintenance (2.9), on the floors that have weather.
    weather: ENVIRONMENT.floors[world] ? freshWeather(weatherSeed({}, world)) : null, env: null, dust: 0, protect: freshProtection(),
    autoService: true, serviceClock: 0, maintenance: 0, network: freshNetwork()
  };
}
function freshLegacy() { return {points: 0, total: 0, resets: 0, rank: 0, past: 0, perks: {}}; }
function freshGame() {
  return linkGame({
    current: 'mainland', worlds: {mainland: freshState()}, bank: {flux: 0, earned: 0}, done: [],
    legacy: freshLegacy(), library: {}, settings: {volume: .30, mute: false}, discoveries: {}, ventures: freshVentures(),
    programme: freshProgramme(), projects: [], materials: freshMaterials(), firstSteps: [], market: freshMarket(), isotopeOrders: freshIsotopeOrders(), fuel: freshFuel(),
    components: freshComponents(), componentUpgrades: freshComponentUpgrades(), milestones: freshMilestones(),
    fusionStats: freshFusionStats(), fusionExperiments: freshFusionExperiments(), fuelStore: freshFuelStore(), network: freshNetwork()
  });
}
/* Which floors a machine can stand on: `world` names one, `worlds` several
   (2.9), and neither means any. */
function machineAllowed(spec, id) { return spec.worlds ? spec.worlds.includes(id) : !spec.world || spec.world === id; }
/* A site's name in a sentence: 'the Gobi Desert', 'Dogger Park'. */
const cap = text => text[0].toUpperCase() + text.slice(1);
const siteName = id => (WORLDS[id].article || '') + WORLDS[id].name;
const machinePlaces = spec => (spec.worlds || [spec.world]).map(siteName).join(' or ');
function worldOpen(game, id) { return !WORLDS[id].tech || game.done.includes(WORLDS[id].tech); }
/* Opens any floor whose technology is done and points every floor at the
   shared bank, technologies, legacy and settings. Safe to call at any time. */
function linkGame(game) {
  for (const id of Object.keys(WORLDS)) if (worldOpen(game, id) && !game.worlds[id]) {
    const floor = game.worlds[id] = freshState(id);
    // Each floor's weather has its own seed, from the plant's (2.9).
    if (floor.weather) floor.weather = freshWeather(weatherSeed(game, id), floor.time);
  }
  if (!game.network) game.network = freshNetwork();
  const open = Object.keys(WORLDS).filter(id => game.worlds[id]);
  for (const id of open) {
    const floor = game.worlds[id];
    floor.world = id; floor.bank = game.bank; floor.done = game.done;
    floor.settings = game.settings; floor.legacy = game.legacy; floor.discoveries = game.discoveries;
    floor.programme = game.programme; floor.projects = game.projects; floor.materials = game.materials; floor.fuel = game.fuel;
    floor.components = game.components; floor.componentUpgrades = game.componentUpgrades; floor.milestones = game.milestones; floor.fusionStats = game.fusionStats;
    if (!game.fusionExperiments) game.fusionExperiments = freshFusionExperiments();
    floor.fusionExperiments = game.fusionExperiments;
    if (!game.fuelStore) game.fuelStore = freshFuelStore();
    floor.fuelStore = game.fuelStore;
    floor.network = game.network;
    if (floor.weather && !floor.env) weatherUpdate(floor);
    // Every fusion reactor reads the plant's experiment results (2.8.1).
    for (const b of floor.buildings) if (isFusion(b)) b.science = game.fusionExperiments.levels;
    floor.links = open.length - 1;
    floor.peers = open.filter(other => other !== id).map(other => game.worlds[other]);
  }
  if (!game.worlds[game.current]) game.current = 'mainland';
  return game;
}
function occupied(buildings) {
  const map = new Map();
  for (const b of buildings) {
    for (const [x, y] of tiles(b.x, b.y, MACHINES[b.type].size)) map.set(tileKey(x, y), b.id);
  }
  return map;
}
function done(state, key) { return state.done.includes(key); }
/* Everything that multiplies a stat on one floor: technologies, the floor's
   own character, machines that lift their neighbours, other floors being
   open, legacy points and legacy perks. */
function technologyFactor(state, stat) {
  let factor = WORLDS[state.world].boost[stat] ?? 1;
  for (const key of state.done) factor *= TECH[key]?.boost?.[stat] ?? 1;
  // A cooling loop or an observatory lifts its floor less as it wears (2.9).
  for (const b of state.buildings) if (MACHINES[b.type].aura) factor *= auraFactor(b, stat);
  if (stat === 'output') factor *= 1 + ECONOMY.worldLinkBonus * state.links;
  if (stat === 'output' || stat === 'sales' || stat === 'research') factor *= 1 + ECONOMY.legacyPointBonus * state.legacy.total;
  // Research precision (2.6): levels bought with precision components, added together.
  if (stat === 'research') factor *= 1 + RESEARCH_PRECISION.step * (state.componentUpgrades?.precision || 0);
  for (const key in state.legacy.perks) {
    const boost = PERKS[key]?.boost?.[stat];
    if (boost) factor *= boost ** state.legacy.perks[key];
  }
  return factor * discoveryFactor(state.discoveries, stat) * programmeFactor(state.programme, stat);
}
/* What the collected discoveries add to one stat: their shares summed,
   as a multiplier. Read from the collection every time, never stored, so
   it cannot be applied twice. */
function discoveryFactor(collection, stat) {
  if (!collection) return 1;
  let share = 0;
  for (const id in collection) share += DISCOVERIES[id]?.bonus?.[stat] ?? 0;
  return Math.max(0, 1 + share);
}
function machineUpgrades(spec) { return spec.capacity ? ECONOMY.batteryUpgrades : spec.upgrades || []; }
function equipmentFactor(building, stat) {
  return machineUpgrades(MACHINES[building.type]).slice(0, building.level)
    .reduce((factor, stage) => factor * (stage[stat] ?? 1), 1);
}
function manualProfile(state) {
  const manual = state.buildings.find(b => b.type === 'manual');
  const target = equipmentFactor(manual, 'target') * technologyFactor(state, 'target');
  return {
    output: equipmentFactor(manual, 'manual') * technologyFactor(state, 'manual') * technologyFactor(state, 'output'),
    period: ECONOMY.timingPeriod * equipmentFactor(manual, 'period'),
    good: ECONOMY.goodWidth * target,
    perfect: ECONOMY.perfectWidth * target
  };
}
function splitYield(state, tier, profile = manualProfile(state)) {
  return ECONOMY.manualYields[tier] * profile.output * floorShare(state);
}
function machineCapacity(building) {
  const spec = MACHINES[building.type];
  return spec.capacity ? ECONOMY.batteryUpgrades.slice(0, building.level).reduce((sum, stage) => sum + stage.capacity, spec.capacity) : 0;
}
function capacityMultiplier(state) {
  return technologyFactor(state, 'storage');
}
function totalCapacity(state) {
  return Math.round(state.buildings
    .filter(b => MACHINES[b.type].capacity)
    .reduce((n, b) => n + machineCapacity(b), 0) * capacityMultiplier(state));
}
function machineKind(type) { return MACHINES[type].kind || (type === 'auto' ? 'auto' : 'reactor'); }
/* A machine with a cycle follows the sun: its rate is the average over a day. */
function daylight(state, spec) {
  return spec.cycle ? 1 + .6 * Math.sin(state.time * 2 * Math.PI / spec.cycle) : 1;
}
function nuclearFactor(state, type) {
  let factor = 1;
  if (type === 'large' || type === 'advanced') factor = PERKS.nLicences.factors[perkLevel(state, 'nLicences')];
  else if (type === 'fusionplant') factor = perkLevel(state, 'nDesign') ? PERKS.nDesign.factor : 1;
  else return 1;
  return perkLevel(state, 'nChief') ? factor * PERKS.nChief.factor : factor;
}
function machineOutput(state, building, global = technologyFactor(state, 'output'),
  kind = technologyFactor(state, machineKind(building.type))) {
  const spec = MACHINES[building.type];
  // A tokamak's output is worked out from its plasma each step, bonuses included.
  if (spec.fusion) return building.gross || 0;
  if (!spec.rate) return 0;
  const base = spec.upgrades?.[building.level - 1]?.rate ?? spec.rate;
  const site = (spec.kind === 'renewable' || building.type === 'floating') && perkLevel(state, 'lHarbour') ? PERKS.lHarbour.factor : 1;
  return base * site * nuclearFactor(state, building.type) * global * kind * daylight(state, spec) * reactorFactor(building) * weatherOutput(state, building);
}

/* Reactor heat and power. Every reactor has its own power level, core
   temperature and shutdown state, kept on the building itself. */
function isReactor(type) {
  const spec = MACHINES[type];
  return !!spec && (spec.reactorTier !== undefined || spec.kind === 'reactor');
}
/* What a reactor's power level does to its output: nothing for any other
   machine, nothing at all when it is shut down. */
function reactorFactor(building) {
  if (!isReactor(building.type)) return 1;
  return building.shutdown ? 0 : (building.power ?? 1) * reactorMode(building).output * reactorEfficiency(building.heat ?? ECONOMY.reactorHeat.ambient) *
    (building.enhanced ? FITTINGS.enhancement.output : 1);
}
/* Reactor shielding (2.6) scales the heat a reactor makes, as a mode does. */
const fittedHeat = building => building.shielded ? FITTINGS.shielding.heat : 1;
/* The reactor's operating mode; anything unknown, or none, is Standard. */
function reactorMode(building) {
  return ECONOMY.reactorModes[building.mode] || ECONOMY.reactorModes.standard;
}
function setReactorMode(building, mode) {
  if (!isReactor(building.type) || !Object.hasOwn(ECONOMY.reactorModes, mode)) return false;
  building.mode = mode;
  return true;
}
/* The share of its output a reactor delivers at this temperature. */
function reactorEfficiency(heat) {
  const points = ECONOMY.reactorHeat.efficiency;
  if (heat <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (heat <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + (y1 - y0) * (heat - x0) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}
/* Cooling towers. A tower works out of its own floor's storage: it draws
   electricity whenever a reactor is in range, and cools in proportion to
   how much of that draw it actually got. */
function isTower(type) { return !!MACHINES[type]?.cooling; }
/* Cooling strength and draw at the tower's current level. */
function towerStats(building) {
  const spec = MACHINES[building.type];
  return spec.upgrades?.[building.level - 1] ?? spec;
}
/* Within the radius of the nearest tile of the reactor's footprint,
   counting diagonals as one step. */
function towerReaches(tower, reactor) {
  const size = MACHINES[reactor.type].size, radius = ECONOMY.reactorHeat.coolingRadius;
  const dx = Math.max(reactor.x - tower.x, 0, tower.x - (reactor.x + size - 1));
  const dy = Math.max(reactor.y - tower.y, 0, tower.y - (reactor.y + size - 1));
  return Math.max(dx, dy) <= radius;
}
function reactorsInRange(state, tower) {
  let count = 0;
  for (const b of state.buildings) if (isReactor(b.type) && towerReaches(tower, b)) count++;
  return count;
}
/* E/s the floor's towers want: only towers with a reactor in range run. */
function coolingDemand(state) {
  let demand = 0;
  for (const b of state.buildings) if (isTower(b.type) && reactorsInRange(state, b)) demand += towerStats(b).draw;
  return demand;
}
/* E/s the towers actually drew in the last step. */
function coolingDraw(state) { return coolingDemand(state) * (state.coolingSupply ?? 1); }
/* What reaches storage: production less what the towers and tokamaks draw. */
function netOutput(state) { return totalOutput(state) - coolingDraw(state) - tokamakDraw(state) - transportDraw(state); }
const coolingShares = [];
const strongestFirst = (a, b) => b - a;
function reactorCooling(state, reactor) {
  // Hot air cools less and cold air more (2.9); a worn tower cools less.
  const heat = ECONOMY.reactorHeat, supply = (state.coolingSupply ?? 1) * technologyFactor(state, 'cooling') * envOf(state).coolingFactor;
  coolingShares.length = 0;
  for (const b of state.buildings) if (isTower(b.type) && towerReaches(b, reactor)) coolingShares.push(towerStats(b).cooling * supply * wearFactor(b));
  coolingShares.sort(strongestFirst);
  let total = 0, weight = 1;
  for (const share of coolingShares) { total += share * weight; weight *= heat.coolingFalloff; }
  return Math.min(total, heat.maxCooling);
}
function towersCooling(state, reactor) {
  let count = 0;
  for (const b of state.buildings) if (isTower(b.type) && towerReaches(b, reactor)) count++;
  return count;
}
/* Where a reactor's temperature is heading now, cooling included. */
function reactorTargetHeat(state, building) {
  const heat = ECONOMY.reactorHeat;
  if (building.shutdown) return heat.ambient;
  return Math.max(heat.ambient, reactorRestingHeat(building.power ?? 1, technologyFactor(state, 'heat') * reactorMode(building).heat * fittedHeat(building)) - reactorCooling(state, building) + weatherHeat(state));
}
/* rest + rise × power², with the rise, the part the reactor makes, scaled
   by heatFactor (discoveries that reduce heat). */
function reactorRestingHeat(power, heatFactor = 1) {
  const heat = ECONOMY.reactorHeat;
  return heat.rest + heat.rise * power * power * heatFactor;
}
function newReactorFields(building) {
  if (isReactor(building.type)) Object.assign(building, {power: 1, heat: ECONOMY.reactorHeat.ambient, shutdown: false, mode: 'standard',
    controller: false, auto: false, target: ECONOMY.reactorControl.defaultTarget});
  return building;
}
function setReactorPower(building, power) {
  const heat = ECONOMY.reactorHeat;
  if (!isReactor(building.type) || typeof power !== 'number' || !Number.isFinite(power)) return false;
  building.power = clamp(Math.round(power / heat.powerStep) * heat.powerStep, heat.minPower, heat.maxPower);
  building.power = Math.round(building.power * 100) / 100;
  return true;
}
/* Moves one reactor's temperature on by dt seconds. Exact for any dt, so a
   long offline step lands where a run of short ones would. Returns true on
   the step it shuts down. */
function reactorHeatStep(building, dt, cooling = 0, heatFactor = 1) {
  const heat = ECONOMY.reactorHeat;
  const now = building.heat ?? heat.ambient;
  const target = building.shutdown ? heat.ambient : Math.max(heat.ambient, reactorRestingHeat(building.power ?? 1, heatFactor * reactorMode(building).heat * fittedHeat(building)) - cooling);
  const seconds = target > now ? heat.warmSeconds : heat.coolSeconds;
  building.heat = target + (now - target) * Math.exp(-dt / seconds);
  if (!building.shutdown && building.heat >= heat.shutdown) {
    building.heat = heat.shutdown;
    building.shutdown = true;
    return true;
  }
  building.heat = clamp(building.heat, 0, heat.shutdown);
  return false;
}
/* Automatic reactor control. See reactorControl in data.js. */
function controllerCost(building) {
  const c = ECONOMY.reactorControl;
  return Math.max(c.minCost, Math.round(MACHINES[building.type].cost * c.costShare / 10) * 10);
}
function controllerBlocker(state, building) {
  if (!isReactor(building.type)) return 'Only for reactors';
  if (building.controller) return 'Already fitted';
  if (!done(state, ECONOMY.reactorControl.tech)) return 'Requires ' + TECH[ECONOMY.reactorControl.tech].name;
  if (state.bank.flux < controllerCost(building)) return 'Needs ' + Math.ceil(controllerCost(building) - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function buyController(state, building) {
  if (controllerBlocker(state, building)) return false;
  state.bank.flux -= controllerCost(building);
  building.controller = true; building.auto = true; building.controlClock = 0;
  return true;
}
function setReactorTarget(building, target) {
  const c = ECONOMY.reactorControl;
  if (!isReactor(building.type) || typeof target !== 'number' || !Number.isFinite(target)) return false;
  building.target = clamp(Math.round(target), c.minTarget, c.maxTarget);
  return true;
}
function setReactorAuto(building, on) {
  if (!isReactor(building.type) || !building.controller) return false;
  building.auto = !!on; building.controlClock = 0;
  return true;
}
/* The power that would rest at the target with the cooling, mode and
   heat bonuses this reactor has now. */
function controlPower(state, building, heatFactor = technologyFactor(state, 'heat')) {
  const heat = ECONOMY.reactorHeat;
  const room = building.target - heat.rest + reactorCooling(state, building) - weatherHeat(state);
  if (room <= 0) return heat.minPower;
  return Math.sqrt(room / (heat.rise * heatFactor * reactorMode(building).heat * fittedHeat(building)));
}
function controlReactor(state, building, dt, heatFactor) {
  const heat = ECONOMY.reactorHeat, c = ECONOMY.reactorControl;
  if (building.shutdown) { building.controlStatus = 'Cooling after shutdown'; building.controlClock = 0; return; }
  building.controlClock = (building.controlClock || 0) + dt;
  const now = building.heat ?? heat.ambient, power = building.power ?? 1;
  // The highest step that rests at or below the target.
  const want = clamp(Math.floor(controlPower(state, building, heatFactor) / heat.powerStep + 1e-9) * heat.powerStep, heat.minPower, heat.maxPower);
  const hot = now >= heat.overheating;
  const direction = hot && power > heat.minPower ? -1 : want > power + 1e-9 ? 1 : want < power - 1e-9 ? -1 : 0;
  building.controlStatus = direction > 0 ? 'Increasing output' : direction < 0 ? 'Reducing output' : 'Holding temperature';
  while (direction && building.controlClock >= c.interval) {
    building.controlClock -= c.interval;
    setReactorPower(building, (building.power ?? 1) + direction * heat.powerStep);
    const p = building.power;
    if (direction > 0 ? p >= want - 1e-9 : (!hot || p <= heat.minPower) && p <= want + 1e-9) break;
  }
  if (!direction) building.controlClock = Math.min(building.controlClock, c.interval);
}
function reactorStatus(building) {
  const heat = ECONOMY.reactorHeat, now = building.heat ?? heat.ambient;
  if (building.shutdown) return now < heat.restartBelow ? 'Shut down · ready to restart' : 'Shut down';
  return now >= heat.overheating ? 'Overheating' : now >= heat.hot ? 'Hot' : 'Stable';
}
function canRestartReactor(building) {
  return isReactor(building.type) && !!building.shutdown && (building.heat ?? 0) < ECONOMY.reactorHeat.restartBelow;
}
function restartReactor(building) {
  if (!canRestartReactor(building)) return false;
  building.shutdown = false;
  return true;
}
function totalOutput(state) {
  const global = technologyFactor(state, 'output'), auto = technologyFactor(state, 'auto');
  const reactor = technologyFactor(state, 'reactor'), renewable = technologyFactor(state, 'renewable');
  let total = 0;
  for (const b of state.buildings) {
    if (MACHINES[b.type].fusion) { total += b.gross || 0; continue; }
    if (!MACHINES[b.type].rate) continue;
    const kind = machineKind(b.type);
    total += machineOutput(state, b, global, kind === 'auto' ? auto : kind === 'reactor' ? reactor : renewable);
  }
  return total;
}
function labCount(state) { return state.buildings.filter(b => b.type === 'lab').length; }
/* Every floor in the network, starting with this one. */
function networkFloors(state) { return [state, ...(state.peers || [])]; }
function networkLabs(state) { return networkFloors(state).reduce((n, floor) => n + labCount(floor), 0); }
/* The network's speed: each floor's labs at that floor's own rate, so a
   floor's research bonus helps only the labs standing on it. */
function networkSpeed(state) { return networkFloors(state).reduce((sum, floor) => sum + researchSpeed(floor), 0); }
/* How fast one project moves with n running (the speed is shared). */
function projectSpeed(state, running = state.projects.length) { return networkSpeed(state) / Math.max(1, running); }
function researchSlots(state) {
  const labs = networkLabs(state);
  return ECONOMY.researchSlots.reduce((slots, [need, n]) => labs >= need ? n : slots, 0);
}
function runningProject(state, key) { return state.projects.find(project => project.key === key); }
/* A floor's own labs: the part of the network standing on it. */
function researchSpeed(state, extraLabs = 0) {
  let count = extraLabs, bestLevel = 0;
  for (const b of state.buildings) if (b.type === 'lab') {
    count++;
    bestLevel = Math.max(bestLevel, b.level);
  }
  if (!count) return 0;
  const teamwork = ECONOMY.labSpeedExtra * (1 - ECONOMY.labSpeedDecay ** (count - 1));
  return (1 + teamwork + bestLevel * ECONOMY.equipmentSpeedPerLevel) * technologyFactor(state, 'research');
}
function marketPrice(time) {
  const {base, waves} = ECONOMY.price;
  return waves.reduce((price, [amplitude, period]) => price + amplitude * Math.sin(time / period), base);
}
function saleMultiplier(state) {
  return technologyFactor(state, 'sales') * equipmentFactor(state.buildings.find(b => b.type === 'exchange'), 'sale');
}
function exportLimit(state, key) {
  return (TECH[key]?.exportRate || 0) * PERKS.lPermits.factors[perkLevel(state, 'lPermits')];
}
function automaticSaleRate(state) {
  if (!done(state, 'selling')) {
    if (!state.buildings.some(b => MACHINES[b.type].rate)) return 0;
    const floor = state.buildings.some(b => b.type === 'auto' && b.level >= 1) ? ECONOMY.meteredOrderRate : ECONOMY.standingOrderRate;
    return Math.max(floor, Math.min(ECONOMY.standingOrderCap, totalOutput(state)));
  }
  let best = 0;
  for (const key of state.done) if (TECH[key]?.exportRate) best = Math.max(best, exportLimit(state, key));
  return best;
}
function gainEnergy(state, amount) {
  const accepted = clamp(amount, 0, totalCapacity(state) - state.energy);
  state.energy += accepted;
  if (state.programme) state.programme.produced += accepted;
  return accepted;
}
const saleScratch = {amount: 0, proceeds: 0};
function sellEnergy(state, fraction, priceFactor = 1, out = null) {
  const amount = state.energy * fraction;
  const proceeds = amount * marketPrice(state.time) * saleMultiplier(state) * priceFactor;
  state.energy = Math.max(0, state.energy - amount);
  state.bank.flux += proceeds;
  state.bank.earned += proceeds;
  if (state.programme) state.programme.sold = (state.programme.sold || 0) + amount;
  if (out) { out.amount = amount; out.proceeds = proceeds; return out; }
  return {amount, proceeds};
}
function advanceState(state, dt, callbacks = {}) {
  state.time += dt;
  // This floor's weather at its new time (2.9), before anything reads it.
  weatherUpdate(state, callbacks, callbacks.ledger);
  const heatFactor = technologyFactor(state, 'heat');
  let pushed = false;
  for (const b of state.buildings) {
    if (isReactor(b.type) && b.controller && b.auto) controlReactor(state, b, dt, heatFactor);
    // The weather's heat (2.9) counts as cooling taken away, or added in the cold.
    if (isReactor(b.type) && reactorHeatStep(b, dt, reactorCooling(state, b) - weatherHeat(state), heatFactor)) callbacks.shutdown?.(b, state);
    if (isReactor(b.type) && !b.shutdown && (b.power ?? 1) >= PROGRAMME_PUSH) pushed = true;
  }
  // The longest unbroken spell this run with a reactor at 125% or more.
  if (state.programme) {
    state.pushedFor = pushed ? (state.pushedFor || 0) + dt : 0;
    if (state.pushedFor > state.programme.sustain) state.programme.sustain = state.pushedFor;
  }
  // Offline, every flow of electricity is scaled by productionShare; at
  // the controls it is 1. ledger, when given, adds up what happened.
  const share = callbacks.productionShare ?? 1, ledger = callbacks.ledger;
  // Fusion plasmas first, so this step's fusion is generated with the rest.
  // A fusion reactor pays its own draw from its own output first (2.8); only
  // the rest of its output goes to storage, so a small store cannot starve a
  // reactor that makes more than it uses, at any step size.
  tokamakStep(state, dt, share, ledger, callbacks);
  fusionExperimentStep(state, dt, share, ledger, callbacks);
  // Storage full between sales (2.8.2): before, whatever did not fit was
  // thrown away, so storage, not the export line, capped what a floor
  // sold. Now the sale happens at once, from storage and this step's
  // output together, for the time since the last one, and only what still
  // does not fit is lost. Never more than the export rate allows.
  // What does not fit is held aside until the machines below have drawn,
  // then sold with storage (review fix): selling first starved them.
  const incoming = Math.max(0, (totalOutput(state) - fusionOwnUse(state)) * dt * share);
  const fits = Math.min(incoming, Math.max(0, totalCapacity(state) - state.energy));
  const spill = state.autoSell ? incoming - fits : 0;
  const made = gainEnergy(state, fits);
  if (ledger) ledger.produced += made;
  // Cooling towers draw from storage after this step's production is in it,
  // so the draw is counted once. Short of it, they cool in proportion.
  const demand = coolingDemand(state);
  if (demand > 0) {
    const wanted = demand * dt * share;
    state.coolingSupply = Math.min(1, state.energy / wanted);
    state.energy = Math.max(0, state.energy - wanted * state.coolingSupply);
    if (ledger) ledger.drawn += wanted * state.coolingSupply;
  } else state.coolingSupply = 1;
  // Tokamak heating, magnets and auxiliaries next.
  tokamakDrawStep(state, dt, share, ledger);
  // Teleportation standby (2.9) next: the fields stay up before production lines run.
  transportStep(state, dt, share, ledger);
  // Isotope laboratories draw next, from what is left, before any export.
  isotopeStep(state, dt, share, ledger);
  // Fusion fuel processors next, from what is left.
  fuelStep(state, dt, share, ledger);
  // Materials processors next, from what is left.
  componentStep(state, dt, share, ledger);
  // Energising a teleporter or terminal (2.9) last of all, from what is left.
  transportChargeStep(state, dt, share, ledger);
  // Wear, settling dust and automatic maintenance (2.9). The weather does
  // not care whether you are there: a site run from afar wears in full
  // (2.9.1); only time away runs it at the offline share.
  environmentStep(state, dt, callbacks.weatherShare ?? share, ledger);
  // The research network: this floor's labs push every running project
  // on by their share, so the floors together give the network's speed,
  // split evenly between the projects. Offline the share is scaled here,
  // once, for this floor's labs only.
  const projects = state.projects;
  const push = projects.length ? researchSpeed(state) * dt * (callbacks.researchShare ?? 1) / projects.length : 0;
  if (push > 0) {
    for (let i = projects.length - 1; i >= 0; i--) {
      projects[i].remaining -= push / researchTimeFactor(state, projects[i].key);
      if (projects[i].remaining > 0) continue;
      const key = projects[i].key;
      projects.splice(i, 1);
      if (!state.done.includes(key)) state.done.push(key);
      callbacks.complete?.(key);
      if (callbacks.discovery) {
        const found = rollDiscovery(state.discoveries, DISCOVERY.chance.research, callbacks.random);
        if (found) callbacks.discovery(found, state);
      }
    }
  }
  // Running reactors turn up discoveries on a clock, one check a minute
  // for each floor. Only when callbacks.discovery is given: never offline.
  if (callbacks.discovery) {
    let running = false;
    for (const b of state.buildings) if (isReactor(b.type) && !b.shutdown) { running = true; break; }
    if (running) {
      state.discoveryClock = (state.discoveryClock || 0) + dt;
      while (state.discoveryClock >= DISCOVERY.reactorInterval) {
        state.discoveryClock -= DISCOVERY.reactorInterval;
        const found = rollDiscovery(state.discoveries, DISCOVERY.chance.reactor, callbacks.random);
        if (found) callbacks.discovery(found, state);
      }
    }
  }
  if (spill > 0) {
    state.energy += spill;
    if (state.energy > totalCapacity(state)) autoSale(state, Math.min(ECONOMY.autoSaleInterval, state.time - state.lastAutoSale), ledger, callbacks, true);
    // Only this step's surplus can be lost; stock already above capacity is kept.
    const lost = Math.min(spill, Math.max(0, state.energy - totalCapacity(state)));
    state.energy -= lost;
    if (state.programme) state.programme.produced += spill - lost;
    if (ledger) ledger.produced += spill - lost;
  }
  if (state.autoSell && state.time - state.lastAutoSale >= ECONOMY.autoSaleInterval) autoSale(state, ECONOMY.autoSaleInterval, ledger, callbacks);
}
/* The automatic sale: up to the export rate for `seconds`, from storage. */
/* quiet: a sale made every step while storage overflows is told to the
   screen once an interval, added up, not every frame (review fix). */
function autoSale(state, seconds, ledger, callbacks, quiet = false) {
  const rate = automaticSaleRate(state);
  state.lastAutoSale = state.time;
  if (rate > 0 && state.energy > 0 && seconds > 0) {
    const fraction = Math.min(1, rate * seconds / state.energy);
    const priceFactor = done(state, 'selling') ? 1 : ECONOMY.standingOrderPrice;
    if (!quiet) {
      const sale = sellEnergy(state, fraction, priceFactor);
      if (ledger) { ledger.sold += sale.amount; ledger.flux += sale.proceeds; }
      callbacks.sale?.(sale);
      return;
    }
    const before = state.bank.flux, sold = state.energy * fraction;
    sellEnergy(state, fraction, priceFactor, saleScratch);
    const proceeds = state.bank.flux - before;
    if (ledger) { ledger.sold += sold; ledger.flux += proceeds; }
    const r = state.saleReport || (state.saleReport = {amount: 0, proceeds: 0, at: state.time});
    r.amount += sold; r.proceeds += proceeds;
    if (state.time - r.at >= ECONOMY.autoSaleInterval) { callbacks.sale?.(r); r.amount = 0; r.proceeds = 0; r.at = state.time; }
  }
}
/* Time away for one floor: at most idleLimitHours, electricity at
   offlineProduction, research at offlineResearch, no discovery checks.
   shares can be given to run it at another rate (the tests compare).
   Returns what happened. */
function advanceIdle(state, seconds, shares = {}) {
  let remaining = clamp(seconds, 0, ECONOMY.idleLimitHours * 3600);
  const ledger = {seconds: remaining, produced: 0, drawn: 0, sold: 0, flux: 0};
  const callbacks = {ledger, productionShare: shares.production ?? ECONOMY.offlineProduction,
    researchShare: shares.research ?? ECONOMY.offlineResearch};
  while (remaining > 0) {
    const step = Math.min(remaining, ECONOMY.autoSaleInterval);
    advanceState(state, step, callbacks);
    remaining -= step;
  }
  return ledger;
}
/* A fixed order can span several processors on a site. A different
   recipe already paid for counts towards the machine's stopping point,
   but finishing it makes none of the ordered part. */
function offlineBatchOrders(lines) {
  const orders = [];
  for (const {floor, b, before} of lines) {
    const site = floor.world, key = b.next || b.recipe;
    let order = orders.find(o => o.site === site && o.key === key);
    if (!order) {
      order = {site, key, done: 0, left: 0, pending: []};
      orders.push(order);
    }
    const left = b.batchesLeft - (b.next ? 1 : 0);
    order.done += before - left;
    order.left += left;
    if (!left) continue;
    // Stock may have changed on another floor since this line last ran.
    const inputs = componentInputs(floor, b.recipe);
    const missing = fabricatorHold(floor, b) ? Object.keys(inputs).filter(k => inputStock(floor, k)[k] < inputs[k]) : [];
    const first = b.next ? b.recipe : null;
    const add = (status, count) => {
      const same = order.pending.find(p => p.status === status && p.first === first);
      if (same) same.left += count;
      else order.pending.push({status, first, missing, left: count});
    };
    if (b.status === 'paused') add('paused', left);
    else if (missing.length) add('inputs', left);
    else if (!b.hold && b.supply === 0) add('power', left);
    else {
      const running = !first && b.progress > 0 ? 1 : 0;
      if (running) add('running', running);
      if (left > running) add('queued', left - running);
    }
  }
  return orders;
}
/* Time away for the whole plant, every floor, and what to tell the
   player about it. */
function offlineProgress(game, seconds, shares = {}) {
  const projects = game.projects.map(project => ({key: project.key, before: 1 - project.remaining / TECH[project.key].time}));
  const summary = {away: Math.max(0, seconds), counted: 0, produced: 0, drawn: 0, sold: 0, flux: 0, research: projects, isotopes: {}, isotopeEnergy: 0,
    fuel: {}, fuelEnergy: 0, fuelFlux: 0, components: {}, componentEnergy: 0, componentInputs: {}, orders: {},
    fusion: 0, fusionDrawn: 0, fusionStorage: 0, netFlux: 0, orderFlux: 0, fusionFuel: {}, milestones: [], experiments: [], hazards: {}, maintenance: 0, transport: 0, efficiency: shares.production ?? ECONOMY.offlineProduction, researchEfficiency: shares.research ?? ECONOMY.offlineResearch};
  // Every floor steps through the same slice of time before the next slice,
  // and the isotope orders run between slices, so isotopes made on any floor,
  // the shared storage and the orders' sales all happen in the order they
  // would have with the game open.
  const floors = [game.worlds.mainland, ...game.worlds.mainland.peers];
  const lines = [];
  for (const floor of floors) for (const b of floor.buildings) {
    if (b.type === 'fabricator' && b.batchesLeft) lines.push({floor, b, before: b.batchesLeft - (b.next ? 1 : 0)});
  }
  let remaining = clamp(seconds, 0, ECONOMY.idleLimitHours * 3600);
  summary.counted = remaining;
  // Anything dated while away (a fusion milestone) is dated when it
  // happened: the save's time plus the plant time gone by (2.8.2), so the
  // result depends on the save, not on the clock at return.
  // A catch-up in the middle of a session (a hidden tab) passes its own `from`.
  const start = shares.from ?? (validQuantity(game.savedAt) ? game.savedAt : Date.now() - remaining * 1000);
  let elapsed = 0;
  const now = () => Math.round(start + elapsed * 1000);
  const runs = floors.map(floor => {
    const ledger = {seconds: remaining, produced: 0, drawn: 0, sold: 0, flux: 0};
    return {floor, ledger, callbacks: {ledger, now, productionShare: shares.production ?? ECONOMY.offlineProduction,
      researchShare: shares.research ?? ECONOMY.offlineResearch}};
  });
  while (remaining > 0) {
    const step = Math.min(remaining, ECONOMY.autoSaleInterval);
    elapsed += step;
    for (const run of runs) advanceState(run.floor, step, run.callbacks);
    summary.orderFlux += runIsotopeOrders(game, summary);
    // Journeys continue while away. Location still affects service bills,
    // but every site produces at the offline share.
    const arrived = journeyStep(game, step);
    if (arrived) summary.arrived = arrived;
    remaining -= step;
  }
  for (const {ledger} of runs) {
    for (const key of ['produced', 'drawn', 'sold', 'flux']) summary[key] += ledger[key];
    summary.isotopeEnergy += ledger.isotopeEnergy || 0;
    for (const [key, n] of Object.entries(ledger.isotopes || {})) summary.isotopes[key] = (summary.isotopes[key] || 0) + n;
    summary.fuelEnergy += ledger.fuelEnergy || 0; summary.fuelFlux += ledger.fuelFlux || 0;
    for (const [key, n] of Object.entries(ledger.fuel || {})) summary.fuel[key] = (summary.fuel[key] || 0) + n;
    summary.componentEnergy += ledger.componentEnergy || 0;
    for (const [key, n] of Object.entries(ledger.components || {})) summary.components[key] = (summary.components[key] || 0) + n;
    for (const [key, n] of Object.entries(ledger.componentInputs || {})) summary.componentInputs[key] = (summary.componentInputs[key] || 0) + n;
    summary.fusionStorage += ledger.fusionStorage || 0;
    summary.fusion += ledger.fusion || 0; summary.fusionDrawn += ledger.fusionDrawn || 0;
    for (const [key, n] of Object.entries(ledger.fusionFuel || {})) summary.fusionFuel[key] = (summary.fusionFuel[key] || 0) + n;
    summary.milestones.push(...(ledger.milestones || []));
    summary.experiments.push(...(ledger.experiments || []));
    // Weather while away (2.9): hazards begun, by floor and kind, and what
    // automatic maintenance and teleportation took.
    for (const [key, n] of Object.entries(ledger.hazards || {})) summary.hazards[key] = (summary.hazards[key] || 0) + n;
    summary.maintenance += ledger.maintenance || 0; summary.transport += ledger.transport || 0;
  }
  summary.batchOrders = offlineBatchOrders(lines);
  summary.netFlux = summary.flux + summary.orderFlux - summary.fuelFlux - summary.maintenance;
  for (const project of projects) {
    const still = game.projects.find(p => p.key === project.key);
    project.done = !still;
    project.after = still ? 1 - still.remaining / TECH[project.key].time : 1;
  }
  // A floor whose technology finished while away opens now, with no time of its own.
  linkGame(game);
  return summary;
}
function inConstructionRange(x, y) {
  return Number.isSafeInteger(x) && Number.isSafeInteger(y) && Math.max(Math.abs(x), Math.abs(y)) <= 10000000;
}
function footprintBlocked(x, y, size, map, ownId) {
  return tiles(x, y, size).some(([tx, ty]) => {
    const occupant = map.get(tileKey(tx, ty));
    return occupant !== undefined && occupant !== ownId;
  });
}
// Read shared bills without changing the catalog or allocating during play.
function pricePerk(type) {
  return type === 'fusionplant' ? 'nHeritage' : type === 'teleporter' || type === 'terminal' ? 'lNetwork' : '';
}
function constructionPrice(state, type) {
  const discount = pricePerk(type);
  const cost = MACHINES[type].cost;
  return discount ? Math.round(cost * PERKS[discount].price[perkLevel(state, discount)]) : cost;
}
function scaledParts(base, amount, whole) {
  if (amount === whole) return base;
  const bill = {};
  for (const key in base) bill[key] = Math.ceil(base[key] * amount / whole);
  return bill;
}
const partsBills = {};
for (const type in MACHINES) {
  const base = MACHINES[type].parts, discount = PERKS[pricePerk(type)];
  if (base) partsBills[type] = PERKS.mStandard.percent.map(percent => {
    const standard = scaledParts(base, percent, PERKS.mStandard.percent[0]);
    return discount ? discount.parts.map(n => scaledParts(standard, n, discount.parts[0])) : [standard];
  });
}
function constructionParts(state, type) {
  const discount = pricePerk(type);
  return partsBills[type]?.[perkLevel(state, 'mStandard')][discount ? perkLevel(state, discount) : 0];
}
// Commercial production raises throughput and power together. Stored progress
// remains the energy already paid, even if the research completes mid-batch.
function productionSpeed(state) {
  const scale = done(state, 'commercialFusion') ? TECH.commercialFusion.factorySpeed : 1;
  const assembly = done(state, 'quantumTransport') ? TECH.quantumTransport.factorySpeed : 1;
  const parallel = done(state, 'teleportField') ? TECH.teleportField.factorySpeed : 1;
  return parallel * scale * assembly * PERKS.mTooling.factors[perkLevel(state, 'mTooling')];
}
function productionRate(state, recipe) {
  return recipe.rate * productionSpeed(state);
}
function productionTime(state, recipe) {
  return recipe.time / productionSpeed(state);
}
function machineLimit(state, type) {
  const extra = (type === 'fabricator' || type === 'isotope') && perkLevel(state, 'mLine') ? PERKS.mLine.extra : 0;
  return MACHINES[type].limit + extra;
}
function unlockedSlots(state, type) {
  return Object.entries(MACHINES[type].extraSlots || {}).reduce(
    (n, [key, slots]) => n + (done(state, key) ? slots : 0), machineLimit(state, type));
}
function constructionBlocker(state, type) {
  const spec = Object.hasOwn(MACHINES, type) ? MACHINES[type] : null;
  if (!spec?.cost) return 'Building unavailable';
  if (!machineAllowed(spec, state.world)) return 'Only built on ' + machinePlaces(spec);
  if (spec.tech && !done(state, spec.tech)) return 'Requires ' + TECH[spec.tech].name;
  if (spec.needsReactor && !state.buildings.some(b => isReactor(b.type))) return 'Build a reactor on this floor first';
  if (spec.needs && !state.buildings.some(b => b.type === spec.needs)) return 'Build the ' + MACHINES[spec.needs].name.toLowerCase() + ' first';
  for (const key of spec.milestones || []) if (!state.milestones?.[key]) return 'Needs the ' + FUSION_MILESTONES[key].name + ' milestone';
  const parts = constructionParts(state, type);
  if (parts && !hasParts(state, parts)) return 'Needs ' + partsShort(state, parts);
  const expansions = Object.entries(spec.extraSlots || {});
  const limit = unlockedSlots(state, type);
  const count = state.buildings.filter(b => b.type === type).length;
  if (count < limit) return '';
  const next = expansions.find(([key]) => !done(state, key));
  return 'All ' + limit + ' slots in use' + (next ? ' · Research ' + TECH[next[0]].name : '');
}
function discoverConstruction(state, type) {
  const spec = MACHINES[type];
  if (!machineAllowed(spec, state.world)) return false;
  if (state.discovered.includes(type)) return true;
  const hasBuilding = state.buildings.some(b => b.type === type);
  const closeToBuying = state.bank.flux >= constructionPrice(state, type) * ECONOMY.constructionRevealFraction &&
    (!spec.tech || done(state, spec.tech)) && (!spec.needs || state.buildings.some(b => b.type === spec.needs)) &&
    (!spec.needsReactor || state.buildings.some(b => isReactor(b.type)));
  if (!hasBuilding && !closeToBuying) return false;
  state.discovered.push(type);
  return true;
}
function validPlacement(state, type, x, y, map = occupied(state.buildings)) {
  const blocker = constructionBlocker(state, type);
  if (blocker) return blocker;
  const spec = MACHINES[type];
  if (!inConstructionRange(x, y)) return 'Outside construction range';
  if (state.bank.flux < constructionPrice(state, type)) return 'Insufficient Flux';
  return footprintBlocked(x, y, spec.size, map) ? 'Tiles occupied' : '';
}
function construct(state, type, x, y, map) {
  if (validPlacement(state, type, x, y, map)) return null;
  const building = newTransportFields(newTokamakFields(newFabricatorFields(newFuelFields(newIsotopeFields(newReactorFields({id: state.nextId++, type, x, y, level: 0, purchasedAt: state.time, paidFlux: constructionPrice(state, type)}))))));
  state.bank.flux -= building.paidFlux;
  // Components are taken once, here, and not given back by dismantling.
  if (MACHINES[type].parts) takeParts(state, constructionParts(state, type));
  if (isFusion(building) && state.fusionExperiments) building.science = state.fusionExperiments.levels;
  state.buildings.push(building);
  discoverConstruction(state, type);
  return building;
}
function validRelocation(building, x, y, map) {
  if (!inConstructionRange(x, y)) return 'Outside construction range';
  return footprintBlocked(x, y, MACHINES[building.type].size, map, building.id) ? 'Tiles occupied' : '';
}
function relocateBuilding(building, x, y, map) {
  if (validRelocation(building, x, y, map)) return false;
  const size = MACHINES[building.type].size;
  for (const [tx, ty] of tiles(building.x, building.y, size)) map.delete(tileKey(tx, ty));
  building.x = x;
  building.y = y;
  for (const [tx, ty] of tiles(x, y, size)) map.set(tileKey(tx, ty), building.id);
  return true;
}
function upgradeInfo(state, building) {
  return machineUpgrades(MACHINES[building.type])[building.level] || null;
}
function upgradeBuilding(state, building) {
  const upgrade = upgradeInfo(state, building);
  if (!upgrade || state.bank.flux < upgrade.cost || (upgrade.tech && !done(state, upgrade.tech))) return false;
  state.bank.flux -= upgrade.cost;
  if (MACHINES[building.type].cost) building.paidFlux = buildingInvestment(building) + upgrade.cost;
  building.level++;
  return true;
}
function buildingInvestment(building) {
  const spec = MACHINES[building.type];
  return building.paidFlux ?? machineUpgrades(spec).slice(0, building.level)
    .reduce((sum, stage) => sum + stage.cost, spec.cost);
}
function dismantleQuote(state, building) {
  if (!MACHINES[building.type].cost) return null;
  const age = building.purchasedAt === undefined ? null : state.time - building.purchasedAt;
  const fraction = age === null ? ECONOMY.minimumRefund :
    lerp(1, ECONOMY.minimumRefund, clamp(age / ECONOMY.refundDepreciationSeconds, 0, 1));
  const amount = Math.round(buildingInvestment(building) * fraction * 100) / 100;
  return {amount, fraction, age};
}
function dismantleBuilding(state, id) {
  const index = state.buildings.findIndex(b => b.id === id);
  if (index < 0) return null;
  const building = state.buildings[index], refund = dismantleQuote(state, building);
  if (!refund) return null;
  // A materials processor mid-batch gives its materials back, as Stop does.
  if (building.type === 'fabricator' && building.status !== 'idle' && building.progress > 0) moveInputs(state, building.recipe, 1);
  state.buildings.splice(index, 1);
  state.bank.flux += refund.amount;
  return refund;
}
function researchStatus(state, key) {
  const tech = TECH[key];
  if (done(state, key)) return 'done';
  if (runningProject(state, key)) return 'running';
  return tech.pre.every(p => done(state, p)) ? 'available' : 'locked';
}
function visibleTech(state, key) {
  const t = TECH[key];
  return !!runningProject(state, key) || done(state, key) ||
    t.pre.every(p => done(state, p) || TECH[p].pre.every(ancestor => done(state, ancestor)));
}
function siteSurvey(key) { return key === 'highland' || key === 'marine'; }
function fundedResearch(key) {
  return TECH[key].flux >= PERKS.rGrants.minimum && !siteSurvey(key);
}
function researchPrice(state, key) {
  if (siteSurvey(key) && perkLevel(state, 'lCharters')) return TECH[key].flux * PERKS.lCharters.factor;
  const scale = fundedResearch(key) ? PERKS.rGrants.price[perkLevel(state, 'rGrants')] : 1;
  return Math.round(TECH[key].flux * scale);
}
// Remaining work stays in the original units. Buying a perk during a
// project changes its speed without changing the saved fraction complete.
function researchTimeFactor(state, key) {
  if (siteSurvey(key) && perkLevel(state, 'lCharters')) return PERKS.lCharters.factor;
  return fundedResearch(key) && perkLevel(state, 'rMethods') ? PERKS.rMethods.duration : 1;
}
function researchETA(state, key, work, running = state.projects.length) {
  return work * researchTimeFactor(state, key) / Math.max(1e-9, projectSpeed(state, running));
}
function startResearch(state, key) {
  if (!Object.hasOwn(TECH, key) || !networkLabs(state) || state.projects.length >= researchSlots(state) ||
    researchStatus(state, key) !== 'available') return false;
  const tech = TECH[key], price = researchPrice(state, key);
  if (state.bank.flux < price) return false;
  state.bank.flux -= price;
  state.projects.push({key, remaining: tech.time});
  return true;
}
/* Scientific discoveries: the rolls. See DISCOVERIES in data.js. */
const RARITY_ORDER = Object.keys(RARITIES);
const DISCOVERY_IDS = Object.keys(DISCOVERIES);
/* A rarity for a number from 0 up to 1, by weight. */
function pickRarity(u) {
  const total = RARITY_ORDER.reduce((sum, key) => sum + RARITIES[key].weight, 0);
  let at = u * total;
  for (const key of RARITY_ORDER) {
    at -= RARITIES[key].weight;
    if (at < 0) return key;
  }
  return RARITY_ORDER[RARITY_ORDER.length - 1];
}
/* One check. Returns the id of what was found, already added to the
   collection with today's date, or null. */
function rollDiscovery(collection, chance, random = Math.random, now = Date.now()) {
  if (!(random() < chance)) return null;
  const rarity = pickRarity(random());
  const open = DISCOVERY_IDS.filter(id => DISCOVERIES[id].rarity === rarity && !collection[id]);
  if (!open.length) return null;
  const id = open[Math.min(open.length - 1, Math.floor(random() * open.length))];
  collection[id] = {at: now};
  return id;
}
/* A hand split is a check only if the last eligible one was at least
   manualCooldown seconds ago, so clicking fast earns nothing extra. */
function manualDiscovery(game, clock, random = Math.random) {
  if (game.manualCheckAt !== undefined && clock - game.manualCheckAt < DISCOVERY.manualCooldown) return null;
  game.manualCheckAt = clock;
  return rollDiscovery(game.discoveries, DISCOVERY.chance.manual, random);
}
function discoveryProgress(collection) {
  let found = 0;
  for (const id of DISCOVERY_IDS) if (collection[id]) found++;
  return {found, total: DISCOVERY_IDS.length};
}
function discoveryPermanent(id) { return !!RARITIES[DISCOVERIES[id]?.rarity]?.permanent; }
const BONUS_WORDS = {manual: 'Hand splitting', output: 'Electricity production', storage: 'Storage capacity',
  reactor: 'Reactor production', heat: 'Reactor heat', research: 'Research speed', cooling: 'Cooling tower effectiveness',
  sales: 'Electricity sale price'};
/* The bonus in words: "Reactor production +30%". */
function discoveryBonusText(id) {
  return Object.entries(DISCOVERIES[id].bonus).map(([stat, share]) =>
    BONUS_WORDS[stat] + ' ' + (share < 0 ? '\u2212' : '+') + Math.round(Math.abs(share) * 100) + '%').join(' · ');
}
/* The words for the notice when something is found. */
function discoveryNotice(id) {
  const item = DISCOVERIES[id];
  return {heading: 'SCIENTIFIC DISCOVERY', name: item.name, rarity: RARITIES[item.rarity].name.toUpperCase(),
    colour: RARITIES[item.rarity].colour, line: discoveryBonusText(id),
    keep: discoveryPermanent(id) ? 'Permanent through Scientific Legacy.' : 'Resets with Scientific Legacy.'};
}

/* Isotope laboratories (2.0). Each one makes one recipe at a time from its
   own floor's storage; the stock of isotopes is the whole plant's.

   The order inside one step of advanceState, the same at the controls and
   while away: (1) reactors and controllers set their temperatures, (2)
   machines generate into storage, up to its capacity, (3) cooling towers
   draw, (4) isotope laboratories draw, one after another in the order they
   were built, (5) research, (6) automatic exports sell from what is left.
   Each step only takes what is in storage, so electricity is used once
   and storage never goes below zero. Away, (2), (3) and (4) all run at the
   same reduced share, so a batch costs the same electricity either way
   and only takes four times as long. */
const ISOTOPE_KEYS = Object.keys(ISOTOPES);
function freshMaterials() {
  const stock = {};
  for (const key of ISOTOPE_KEYS) stock[key] = 0;
  return stock;
}
const isotopeBatchEnergy = key => ISOTOPES[key].rate * ISOTOPES[key].time;
function newIsotopeFields(building) {
  // repeat: Continuous (true) or Single batch (false). next: the recipe to
  // change to once the batch in hand is done (2.4), or null.
  if (building.type === 'isotope') Object.assign(building, {recipe: ISOTOPE_KEYS[0], status: 'idle', progress: 0, repeat: true, next: null});
  return building;
}
/* Isotope storage (2.4). One store for the whole plant: the laboratories'
   own racks plus every storage facility on every floor. */
function storeCapacity(building) {
  const spec = MACHINES[building.type];
  return machineUpgrades(spec)[building.level - 1]?.store ?? spec.store ?? 0;
}
function isotopeCapacity(state) {
  let capacity = ISOTOPE_SHELF;
  for (const b of state.buildings) if (b.type === 'isostore') capacity += storeCapacity(b);
  for (const floor of state.peers) for (const b of floor.buildings) if (b.type === 'isostore') capacity += storeCapacity(b);
  return capacity;
}
function isotopeStock(materials) {
  let units = 0;
  for (const key of ISOTOPE_KEYS) units += materials[key];
  return units;
}
/* Room is promised to a batch from its first kilowatt-hour: units of every
   batch under way (running or paused) on every floor, except `except`'s. */
function floorReserved(buildings, except) {
  let units = 0;
  for (const b of buildings) {
    if (b.type === 'isotope' && b !== except && b.status !== 'idle' && b.progress > 0) units += ISOTOPES[b.recipe].units;
  }
  return units;
}
function isotopeReserved(state, except) {
  let units = floorReserved(state.buildings, except);
  for (const floor of state.peers) units += floorReserved(floor.buildings, except);
  return units;
}
/* A batch may begin only if, once every batch already under way is stored,
   its units still fit. So laboratories finishing together never overfill
   the store, and none draws electricity it could not store the result of.
   A save holding more than fits keeps it all; nothing new begins. */
const isotopeRoom = (state, building) => {
  if (building.progress > 0) return true;
  const key = building.recipe, units = ISOTOPES[key].units;
  const after = isotopeStock(state.materials) + isotopeReserved(state, building) + units, capacity = isotopeCapacity(state);
  return after <= capacity || after - isotopeFreedBy(state, key, units) <= capacity || isotopeWanted(state, key);
};
/* Whether processors waiting to begin are short of `key`, counting what is
   in stock and what batches of it already under way will bring. The 2.8.2
   rule above counts only the units a waiting processor takes, not the
   laboratory's batch: a module takes 4 Mo-99 but a batch is 10, so in a
   store kept full by laboratories making other isotopes, the 4 and 6 unit
   batches always took the room freed first and the Mo-99 batch never fitted
   (beta review LG1). A laboratory making what a waiting processor lacks may
   therefore begin even in a full store, until stock and batches under way
   cover what they wait for: the store runs over by about a batch of what is
   wanted, taken out again as the processors begin, as 2.8.2 allows, and the
   laboratories over-making the other isotopes still wait. Not only while
   the store is at most full: a store already past full (a batch let in for
   a processor that then found another input short) jammed for good that
   way. With no processor waiting nothing changes. */
function isotopeWanted(state, key) {
  let demand = 0, coming = state.materials[key];
  for (let f = -1; f < state.peers.length; f++) {
    const floor = f < 0 ? state : state.peers[f];
    for (const b of floor.buildings) {
      if (b.type === 'fabricator' && b.status === 'running' && b.progress <= 0) demand += componentInputs(floor, b.recipe)[key] || 0;
      else if (b.type === 'isotope' && b.recipe === key && b.status !== 'idle' && b.progress > 0) coming += ISOTOPES[key].units;
    }
  }
  return demand > coming;
}
/* Isotope units that materials processors waiting for `key` would take out
   of the store the moment a batch of `units` of it lands (2.8.2). Without
   this a store full of the other inputs could never take the one isotope
   that unblocks them: the laboratory waited for room only those processors
   could free. Counting it lets the store run over by at most one batch,
   for the step before they take their inputs. Each input is promised once. */
const freedScratch = {};
function isotopeFreedBy(state, key, units) {
  for (const k of ISOTOPE_KEYS) freedScratch[k] = state.materials[k];
  for (const k of COMPONENT_KEYS) freedScratch[k] = state.components[k];
  freedScratch[key] += units;
  let freed = 0;
  for (let f = -1; f < state.peers.length; f++) {
    const floor = f < 0 ? state : state.peers[f];
    if (floor.energy <= 0) continue; // its processors cannot begin now
    for (const b of floor.buildings) {
      if (b.type !== 'fabricator' || b.status !== 'running' || b.progress > 0) continue;
      const inputs = componentInputs(floor, b.recipe);
      if (!inputs[key]) continue;
      let ok = true;
      for (const input in inputs) {
        if (freedScratch[input] < inputs[input]) { ok = false; break; }
      }
      if (!ok) continue;
      for (const input in inputs) { freedScratch[input] -= inputs[input]; if (Object.hasOwn(ISOTOPES, input)) freed += inputs[input]; }
    }
  }
  return freed;
}
/* Why a running laboratory is not making anything right now, or ''. */
function isotopeHold(state, building) {
  if (building.status !== 'running') return '';
  if (ISOTOPES[building.recipe].needsReactor && !state.buildings.some(b => isReactor(b.type) && !b.shutdown)) return 'reactor';
  if (!isotopeRoom(state, building)) return 'storage';
  return '';
}
/* Choosing a recipe. With no batch in hand (idle, or running or paused but
   not yet begun, which is how a laboratory waiting for a reactor or for
   room sits), it is the recipe at once, so its reactor need is judged
   against the new recipe. With a batch begun, that batch is finished and
   stored first and the new recipe comes next; choosing the current one
   again cancels the change. (2.8: before, a laboratory waiting for a
   reactor before its first kilowatt-hour only queued the change, and the
   batch it was waiting to begin never began, so it stayed stuck.) */
function selectIsotope(building, key) {
  if (building.type !== 'isotope' || !Object.hasOwn(ISOTOPES, key)) return false;
  if (building.status === 'idle' || building.progress <= 0) {
    if (building.recipe === key && !building.next) return false;
    building.recipe = key; building.next = null; return true;
  }
  const next = key === building.recipe ? null : key;
  if (next === building.next) return false;
  building.next = next;
  return true;
}
/* The recipe the laboratory will make once its current batch is done. */
const isotopeNext = building => building.next || building.recipe;
function startIsotope(building, key = building.recipe) {
  if (building.type !== 'isotope' || building.status !== 'idle' || !Object.hasOwn(ISOTOPES, key)) return false;
  building.recipe = key; building.next = null;
  building.status = 'running'; building.progress = 0;
  return true;
}
function pauseIsotope(building) {
  if (building.status !== 'running') return false;
  building.status = 'paused';
  return true;
}
function resumeIsotope(building) {
  if (building.status !== 'paused') return false;
  building.status = 'running';
  return true;
}
/* Stopping throws the batch away: the electricity it used is not refunded.
   A recipe chosen for next becomes the one selected. */
function stopIsotope(building) {
  if (building.type !== 'isotope' || building.status === 'idle') return false;
  building.status = 'idle'; building.progress = 0; building.supply = 1;
  if (building.next) { building.recipe = building.next; building.next = null; }
  return true;
}
function setIsotopeRepeat(building, on) {
  if (building.type !== 'isotope') return false;
  building.repeat = !!on;
  return true;
}
/* One step for every laboratory on a floor. A laboratory wants its rate
   for the step (times the share while away); it takes what storage holds,
   up to that, and its batch moves on by exactly the electricity it took.
   Short of electricity it slows in proportion and goes on when there is
   more. `supply` is the share it got, for the panel. */
function isotopeStep(state, dt, share = 1, ledger) {
  for (const b of state.buildings) {
    if (b.type !== 'isotope') continue;
    // A change queued while no batch was in hand (saves from before 2.8 can
    // hold one) applies now: there is nothing to finish first.
    if (b.next && b.progress <= 0) { b.recipe = b.next; b.next = null; }
    b.hold = isotopeHold(state, b);
    if (b.status !== 'running' || b.hold) { b.supply = b.status === 'running' ? 0 : 1; continue; }
    const key = b.recipe, recipe = ISOTOPES[key], batch = isotopeBatchEnergy(key);
    let budget = productionRate(state, recipe) * dt * share;
    const wanted = budget;
    let got = 0;
    while (budget > 1e-12) {
      // A new batch in the same step waits for room like any other.
      if (!isotopeRoom(state, b)) { b.hold = 'storage'; break; }
      const take = Math.min(budget, batch - b.progress, Math.max(0, state.energy));
      state.energy -= take; b.progress += take; budget -= take; got += take;
      if (ledger) ledger.isotopeEnergy = (ledger.isotopeEnergy || 0) + take;
      if (b.progress < batch - 1e-7) break;
      // A batch is done: into the stock, then the recipe chosen for next,
      // then again (Continuous) or stop (Single batch).
      b.progress = 0;
      state.materials[b.recipe] += recipe.units;
      if (ledger) { ledger.isotopes = ledger.isotopes || {}; ledger.isotopes[b.recipe] = (ledger.isotopes[b.recipe] || 0) + recipe.units; }
      if (b.next) { b.recipe = b.next; b.next = null; }
      if (!b.repeat) { b.status = 'idle'; break; }
      // The next batch may be a different recipe, with its own rate and size.
      if (b.recipe !== key) break;
    }
    b.supply = b.status !== 'running' || wanted <= 0 ? 1 : Math.min(1, got / wanted);
  }
}
/* Fusion fuel (2.5). Deuterium and tritium, in grams, in one stock for the
   whole plant (game.fuel, linked to every floor as floor.fuel), apart from
   the isotopes and with its own capacity: FUEL_BASE plus the tanks of every
   processor on every floor. A processor works like an isotope laboratory:
   a recipe, Single batch or Continuous, a recipe chosen mid-batch waits for
   the batch in hand, and room is promised to a batch before it begins. It
   also pays its recipe's Flux when a batch begins, and tritium needs a
   running fission reactor on the same floor. */
const FUEL_KEYS = Object.keys(FUELS);
function freshFuel() {
  const stock = {};
  for (const key of FUEL_KEYS) stock[key] = 0;
  return stock;
}
function newFuelFields(building) {
  if (building.type === 'fuelproc') Object.assign(building, {recipe: FUEL_KEYS[0], status: 'idle', progress: 0, repeat: true, next: null});
  return building;
}
/* What a recipe costs on this floor: Superconducting magnets cut the draw
   (and so the electricity a batch needs); Commercial fusion systems speed
   it up (same electricity, sooner). Given a processor, Advanced tritium
   processing on it (2.8.1) speeds its tritium the same way. */
const fuelBoost = (b, key) => b?.advanced && key === 'tritium' ? ADVANCED_TRITIUM.speed : 1;
const fuelRate = (state, key, b) => FUELS[key].rate * technologyFactor(state, 'fuelDraw') * technologyFactor(state, 'fuelSpeed') * fuelBoost(b, key);
const fuelTime = (state, key, b) => FUELS[key].time / technologyFactor(state, 'fuelSpeed') / fuelBoost(b, key);
const fuelBatchEnergy = (state, key) => fuelRate(state, key) * fuelTime(state, key);
/* Flux a gram of a fusion fuel costs to make on a floor (beta, display
   only): the batch's Flux plus its electricity at the floor's average sale
   price, which is what that electricity would otherwise have earned. */
const fuelGramCost = (state, key) => (FUELS[key].flux + fuelBatchEnergy(state, key) * ECONOMY.price.base * saleMultiplier(state)) / FUELS[key].units;
function fuelCapacity(state) {
  let capacity = FUEL_BASE;
  for (const b of state.buildings) if (b.type === 'fuelproc') capacity += storeCapacity(b);
  for (const floor of state.peers) for (const b of floor.buildings) if (b.type === 'fuelproc') capacity += storeCapacity(b);
  return capacity;
}
function fuelStock(fuel) {
  let grams = 0;
  for (const key of FUEL_KEYS) grams += fuel[key];
  return grams;
}
/* Grams of one fuel in batches already begun, anywhere in the plant. */
function fuelReservedOf(state, key, except) {
  let grams = 0;
  for (const b of state.buildings) if (b.type === 'fuelproc' && b !== except && b.status !== 'idle' && b.progress > 0 && b.recipe === key) grams += FUELS[key].units;
  for (const floor of state.peers) for (const b of floor.buildings)
    if (b.type === 'fuelproc' && b !== except && b.status !== 'idle' && b.progress > 0 && b.recipe === key) grams += FUELS[key].units;
  return grams;
}
/* Fuel storage reservations (2.8.2): the plant-wide setting, shared by
   every floor like the fuel itself. `reserve` is grams per fuel, used only
   with AUTO-BALANCE off. */
function freshFuelStore() {
  const reserve = {};
  for (const key of FUEL_KEYS) reserve[key] = 0;
  return {auto: true, reserve};
}
/* Grams an hour each fuel is being burnt by the plant's live fusion
   reactors, every floor, written into `out`. */
function fuelBurnRates(state, out = {}) {
  for (const key of FUEL_KEYS) out[key] = 0;
  addFuelBurn(state.buildings, out, true);
  for (const floor of state.peers) addFuelBurn(floor.buildings, out, true);
  return out;
}
/* Adds each fusion reactor's grams an hour: what it burns now (live), or
   what its machine burns at full burn (every one standing). */
function addFuelBurn(buildings, out, live) {
  for (const b of buildings) {
    if (!isFusion(b) || live && !tokamakLive(b)) continue;
    for (const key of TOKAMAK_FUELS) out[key] += live ? tokamakFuelRate(b, key) : plasmaSpec(b).fuel[key];
  }
}
/* The grams reserved for each fuel now, written into `out`. AUTO-BALANCE:
   FUEL_RESERVE.auto of the tanks, split as the reactors burn the fuels
   (or, with none burning, as the fusion machines standing would, or as a
   commercial reactor would). Manual: the player's grams, scaled down
   together if the tanks have shrunk below them. Whole grams. */
function fuelReserves(state, out = {}) {
  const capacity = fuelCapacity(state), store = state.fuelStore;
  if (!store?.auto) {
    let sum = 0;
    for (const key of FUEL_KEYS) sum += store?.reserve[key] || 0;
    const scale = sum > capacity ? capacity / sum : 1;
    for (const key of FUEL_KEYS) {
      let batches = 0;
      for (const k of FUEL_KEYS) if (k !== key) batches += FUELS[k].units;
      out[key] = Math.floor(Math.min((store?.reserve[key] || 0) * scale, Math.max(0, capacity - batches)));
    }
    return out;
  }
  fuelBurnRates(state, out);
  let total = 0;
  for (const key of FUEL_KEYS) total += out[key];
  if (total <= 0) {
    addFuelBurn(state.buildings, out, false);
    for (const floor of state.peers) addFuelBurn(floor.buildings, out, false);
    for (const key of FUEL_KEYS) total += out[key];
    if (total <= 0) for (const key of FUEL_KEYS) { out[key] = FUSION_PLANT.fuel[key]; total += out[key]; }
  }
  for (const key of FUEL_KEYS) out[key] = Math.floor(capacity * FUEL_RESERVE.auto * out[key] / total);
  return out;
}
/* Whether a processor may begin a batch: 'storage' if the tanks would
   overflow, 'reserved' if the batch would need room reserved for the other
   fuel, '' if it fits. Batches already begun elsewhere count as made, so
   several processors can never promise the same room twice. A batch
   already begun always finishes: room was found for it when it began.
   With nothing reserved this is just the tanks' own limit. */
const fuelReserveScratch = {};
function fuelSpace(state, building) {
  if (building.progress > 0) return '';
  const key = building.recipe, capacity = fuelCapacity(state), units = FUELS[key].units;
  const reserves = fuelReserves(state, fuelReserveScratch);
  let all = units, needed = units;
  for (const k of FUEL_KEYS) {
    const used = state.fuel[k] + fuelReservedOf(state, k, building);
    all += used;
    needed += k === key ? used : Math.max(used, reserves[k], FUELS[k].units);
  }
  if (all > capacity + 1e-9) return 'storage';
  if (needed > capacity + 1e-9) return 'reserved';
  return '';
}
/* AUTO-BALANCE on or off. Turning it off keeps the reservations it had
   made, as the starting manual setting, so nothing moves. */
function setFuelAuto(state, on) {
  const store = state.fuelStore;
  if (!!on === store.auto) return false;
  if (!on) fuelReserves(state, store.reserve);
  store.auto = !!on;
  return true;
}
/* A manual reservation in grams, 0 to what the other fuel leaves of the
   tanks. Never touches the fuel in stock: a fuel above what it may now hold
   keeps every gram, and only its processors wait. */
const fuelReserveMost = (state, key) => {
  let others = 0;
  for (const k of FUEL_KEYS) if (k !== key) others += Math.max(state.fuelStore.reserve[k], FUELS[k].units);
  return Math.floor(Math.max(0, fuelCapacity(state) - others));
};
function setFuelReserve(state, key, grams) {
  const store = state.fuelStore;
  if (store.auto || !Object.hasOwn(FUELS, key) || !validQuantity(grams)) return false;
  const value = Math.floor(Math.min(grams, fuelReserveMost(state, key)));
  // Asking for more never gives less, as it could once the tanks had shrunk.
  if (value === store.reserve[key] || grams > store.reserve[key] && value < store.reserve[key]) return false;
  store.reserve[key] = value;
  return true;
}
/* A processor with a stock target (2.8.1) begins no batch while the plant
   holds that many grams of its fuel or more. null: no target. */
const fuelAtTarget = (state, building) => building.progress <= 0 && building.target != null && state.fuel[building.recipe] >= building.target;
const reactorRunning = state => state.buildings.some(b => isReactor(b.type) && !b.shutdown);
/* Why a running processor is not making anything now: 'reactor', 'target'
   (the stock it keeps up to is there), 'storage' (the tanks are full),
   'reserved' (the room left is reserved for the other fuel), 'flux'
   (cannot pay for the next batch), or ''. */
function fuelHold(state, building) {
  if (building.status !== 'running') return '';
  if (FUELS[building.recipe].needsReactor && !reactorRunning(state)) return 'reactor';
  if (fuelAtTarget(state, building)) return 'target';
  const space = fuelSpace(state, building);
  if (space) return space;
  if (building.progress <= 0 && state.bank.flux < FUELS[building.recipe].flux) return 'flux';
  return '';
}
const isLine = building => building.type === 'isotope' || building.type === 'fuelproc' || building.type === 'fabricator';
const lineRecipes = building => building.type === 'fuelproc' ? FUELS : ISOTOPES;
function selectFuel(building, key) {
  if (building.type !== 'fuelproc' || !Object.hasOwn(FUELS, key)) return false;
  // Nothing drawn or paid yet (idle, or waiting before its first kilowatt-hour):
  // there is no batch in hand, so the choice applies at once.
  if (building.status === 'idle' || building.progress <= 0) { setFuelRecipe(building, key); building.next = null; return true; }
  const next = key === building.recipe ? null : key;
  if (next === building.next) return false;
  building.next = next;
  return true;
}
/* A stock target belongs to the fuel it was set for (2.8.1): changing the
   fuel drops it. */
function setFuelRecipe(building, key) {
  if (key !== building.recipe) building.target = null;
  building.recipe = key;
}
function startFuel(building, key = building.recipe) {
  if (building.type !== 'fuelproc' || building.status !== 'idle' || !Object.hasOwn(FUELS, key)) return false;
  setFuelRecipe(building, key); building.next = null;
  building.status = 'running'; building.progress = 0;
  return true;
}
/* Stopping throws the batch away: neither its electricity nor its Flux is
   refunded. A recipe chosen for next becomes the one selected. */
function stopFuel(building) {
  if (building.type !== 'fuelproc' || building.status === 'idle') return false;
  building.status = 'idle'; building.progress = 0; building.supply = 1;
  if (building.next) { setFuelRecipe(building, building.next); building.next = null; }
  return true;
}
/* Grams to keep the plant's stock of this processor's fuel up to, or null
   for none (until the tanks are full, as before 2.8.1). */
function setFuelTarget(building, grams) {
  if (building.type !== 'fuelproc') return false;
  if (grams === null) { if (building.target == null) return false; building.target = null; return true; }
  if (!validQuantity(grams) || grams > 1e6 || grams === building.target) return false;
  building.target = grams;
  return true;
}
/* How long the stock lasts, in seconds of burn, counting whole batches.
   Lines are sorted by their next delivery. A final batch extends cover
   only if it arrives in time, without resetting any line's clock. */
function fuelBatchCover(lines, cover, batch, short) {
  const period = lines[0].period;
  if (lines.every(line => line.period === period)) {
    // The order repeats each cycle. Just before delivery i, the margin
    // shrinks by 'loss' every cycle. Jump straight to its first miss.
    const loss = period - lines.length * batch;
    let deliveries = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const margin = cover + i * batch - lines[i].due + 1e-9;
      if (margin < 0) return cover + i * batch;
      if (short) deliveries = Math.min(deliveries, i + lines.length * (1 + Math.floor(margin / loss)));
    }
    return short ? cover + deliveries * batch : null;
  }
  // Unequal clocks can overtake one another. Count deliveries reachable
  // with the stock so far. Each line's continuous output overstates its
  // deliveries by at most due / period of a batch, even at a boundary.
  let lag = 0, loss = 1;
  for (const line of lines) {
    lag += batch * line.due / line.period;
    loss -= batch / line.period;
  }
  let until = short ? Math.max(cover, (cover - lag) / loss) : cover;
  // Bound work per display update for almost balanced, drifting clocks.
  for (let pass = 0; pass < 4096; pass++) {
    if (!short && cover - lag >= loss * until) return null;
    let delivered = 0;
    for (const line of lines) if (line.due <= until + 1e-9)
      delivered += 1 + Math.floor((until + 1e-9 - line.due) / line.period);
    const next = cover + delivered * batch;
    if (next <= until + 1e-9) return next;
    until = next;
  }
  // Keep the sustained-rate estimate for an unresolved distant shortage.
  return short ? Math.max(until, cover / loss) : null;
}
/* When burn exceeds repeat production, a stock target can still leave
   processors idle for hours. Follow starts and deliveries in seconds of
   burn. A delivery delays any start still waiting for the stock to fall,
   but never stops work already paid for. */
function fuelTargetCover(active, waiting, finals, f, units) {
  const seconds = 3600 / f.burnt, batch = units * seconds;
  let cover = f.stock * seconds;
  const lines = active.concat(waiting);
  for (const line of waiting) line.due = null;
  let now = 0, i = 0, lowest = Infinity;
  for (const line of lines) {
    line.limit *= seconds;
    lowest = Math.min(lowest, line.limit);
  }
  finals.sort((a, b) => a - b);
  // Bound work on almost balanced plants, as in fuelBatchCover.
  for (let pass = 0; pass < 4096; pass++) {
    let next = finals[i] ?? Infinity;
    for (const line of lines) next = Math.min(next, line.due ?? Math.max(now, cover - line.limit));
    if (next > cover + 1e-9) return cover;
    now = next;
    while (finals[i] === now) { cover += batch; i++; }
    for (const line of lines) if (line.due === now) { cover += batch; line.due = null; }
    for (const line of lines) if (line.due == null && cover - line.limit <= now + 1e-9) line.due = now + line.period;
    // Even one extra delivery per line cannot lift stock back to a target.
    // Below that point the ordinary repeating clocks are exact.
    if (i === finals.length && cover - now + lines.length * batch < lowest) {
      for (const line of lines) line.due -= now;
      return now + fuelBatchCover(lines.sort((a, b) => a.due - b.due), cover - now, batch, true);
    }
  }
  return now + (cover - now) * f.burnt / (f.burnt - f.steady);
}
/* The plant's fuel figures for MATERIALS (2.8.2): every floor, grams and
   grams an hour. Per fuel:
   stock, reserved (grams kept for it now), targets (stock targets set by
     processors on it), processors (how many are set to it and running);
   made: what processors are making now, at the electricity they get;
   most: what every processor set to it could make, never held, at full power;
   steady: repeat production once the stock falls, including processors
     held only by a stock target, full tanks or a reservation, which go on
     by themselves. Paused ones, ones waiting for Flux or a fission reactor,
     and ones on the other fuel are left out: they need the player;
   burnt: what live fusion reactors burn now; net: made - burnt;
   short: burnt is more than `steady`, so the stock falls for good;
   nextBatch: seconds to the first active delivery, or null if none is due.
   gap: even the earliest delivery is too late, or a later gap interrupts an
     otherwise sustainable supply.
   runsOut: seconds to that gap or estimated depletion at the sustained
     rate, or null when neither is expected. firstShortage names the fuel
     expected to run out first across all live reactors.
   holds: how many processors each reason holds; begun: grams in batches
     already begun.
   Plus capacity, used (stock and batches begun), free (room nobody has
   reserved) and auto. Fusion controllers ease off as fuel runs low, so
   estimates assume the present burn and power supply continue.
   Every rate is at its floor's share (2.9.1), as fuelStep and feedTokamak
   run them: a processor or reactor on a site you are not at makes and
   burns at the remote efficiency. Before, the forecast counted them in
   full, so with you away it could say the stock was rising while it fell,
   or the reverse (beta review BAL-1). fuelReserves stays unscaled: it
   uses the burn's proportions only. */
function fuelStats(game) {
  const floors = Object.values(game.worlds), main = game.worlds[game.current] || floors[0];
  const capacity = fuelCapacity(main), reserves = fuelReserves(main);
  const out = {capacity, used: 0, free: capacity, active: 0, auto: !!game.fuelStore?.auto, fuels: {}, firstShortage: null};
  const lastBatches = {}, lines = {}, repeatRate = {}, restartAt = {}, held = {};
  for (const key of FUEL_KEYS) {
    lastBatches[key] = []; lines[key] = []; repeatRate[key] = 0; held[key] = [];
    // Even if all other stock burns away, a new batch must leave room
    // for the other fuel's reservation. A target can mask this second hold.
    restartAt[key] = capacity - FUELS[key].units;
    for (const k of FUEL_KEYS) if (k !== key) restartAt[key] -= Math.max(reserves[k], FUELS[k].units);
    out.fuels[key] = {stock: game.fuel[key], reserved: reserves[key], targets: [], processors: 0, made: 0, most: 0, steady: 0,
      burnt: 0, net: 0, short: false, runsOut: null, nextBatch: null, gap: false, holds: {}, begun: 0, waiting: 0};
  }
  for (const floor of floors) {
    const share = floorShare(floor);
    for (const b of floor.buildings) if (isFusion(b) && tokamakLive(b)) for (const key of TOKAMAK_FUELS) out.fuels[key].burnt += tokamakFuelRate(b, key) * share;
  }
  for (const floor of floors) for (const b of floor.buildings) {
    if (b.type !== 'fuelproc' || b.status === 'idle') continue;
    const f = out.fuels[b.recipe], full = FUELS[b.recipe].units * 3600 / fuelTime(floor, b.recipe, b) * floorShare(floor);
    if (b.target != null) f.targets.push(b.target);
    if (b.progress > 0) f.begun += FUELS[b.recipe].units;
    if (b.status !== 'running') { f.holds.paused = (f.holds.paused || 0) + 1; continue; }
    f.processors++; f.most += full;
    const hold = fuelHold(floor, b), limit = Math.min(b.target ?? Infinity, restartAt[b.recipe]);
    // If the next batch cannot start until the tank is empty, only an
    // already paid batch can arrive in time to keep the plasma running.
    const repeating = b.repeat && !b.next && limit > 1e-9;
    if (hold) f.holds[hold] = (f.holds[hold] || 0) + 1;
    if (!hold) {
      const supply = clamp(b.supply ?? 1, 0, 1);
      if (!supply) continue;
      out.active++;
      f.made += full * supply;
      const remaining = Math.max(0, fuelBatchEnergy(floor, b.recipe) - b.progress);
      const seconds = remaining / (fuelRate(floor, b.recipe, b) * floorShare(floor) * supply);
      if (f.nextBatch == null || seconds < f.nextBatch) f.nextBatch = seconds;
      if (repeating) {
        const rate = full * supply;
        lines[b.recipe].push({due: seconds, period: FUELS[b.recipe].units * 3600 / rate, limit});
        repeatRate[b.recipe] += rate;
        f.steady += rate;
      }
      else lastBatches[b.recipe].push(seconds);
    } else if (repeating && (hold === 'target' || hold === 'storage' || hold === 'reserved')) {
      if (hold === 'target') f.steady += full;
      else f.waiting += full;
      if (f.burnt) {
        // At best the stock falls at today's burn until the line can
        // start. Other deliveries can delay that start but never hasten it.
        const wait = Math.max(0, f.stock - limit) * 3600 / f.burnt;
        const period = FUELS[b.recipe].units * 3600 / full;
        held[b.recipe].push({due: wait + period, period, limit});
      }
    }
  }
  for (const key of FUEL_KEYS) {
    const f = out.fuels[key];
    out.used += f.stock + f.begun;
    // Waiting for room is steady supply only if room comes before the stock
    // is gone: a batch must fit while some is still left.
    let others = 0;
    for (const k of FUEL_KEYS) if (k !== key) others += Math.max(out.fuels[k].stock + out.fuels[k].begun, reserves[k], FUELS[k].units);
    if (capacity - others - FUELS[key].units - f.begun > 1e-9) f.steady += f.waiting;
    f.net = f.made - f.burnt;
    f.short = f.burnt > f.steady + 1e-9;
    if (!f.burnt) continue;
    const stockSeconds = f.stock * 3600 / f.burnt;
    f.gap = f.nextBatch != null && stockSeconds + 1e-9 < f.nextBatch;
    // No batch in flight. Even a line that resumes automatically needs
    // time to finish a whole batch before the tank runs dry.
    const waiting = held[key];
    if (!f.made && f.steady > 0 && waiting.every(line => line.due > stockSeconds + 1e-9)) f.gap = true;
    if (f.gap) f.runsOut = stockSeconds;
    else if (f.short && f.steady > 0 && f.targets.length && !f.waiting) {
      f.runsOut = fuelTargetCover(lines[key], waiting, lastBatches[key], f, FUELS[key].units);
    } else if (!f.made && f.short && f.steady > 0 && waiting.length === 1) {
      // Below a single line's target, burn outpaces every following
      // delivery. The first wait counts once, then the batches repeat.
      f.runsOut = fuelBatchCover(waiting, stockSeconds, FUELS[key].units * 3600 / f.burnt, true);
    } else if (f.steady > 0 && f.steady === repeatRate[key]) {
      const batch = FUELS[key].units * 3600 / f.burnt;
      const repeats = lines[key].sort((a, b) => a.due - b.due);
      const finals = lastBatches[key].sort((a, b) => a - b);
      let cover = stockSeconds;
      for (let i = 0; ; i++) {
        f.runsOut = fuelBatchCover(repeats, cover, batch, f.short);
        if (f.runsOut == null || i === finals.length || finals[i] > f.runsOut + 1e-9) break;
        cover += batch;
      }
      if (!f.short && f.runsOut != null) f.gap = true;
    } else if (f.short) {
      // Multiple lines can delay one another. Keep the sustained estimate
      // until all repeating lines have a delivery time.
      const secondsPerGram = 3600 / (f.burnt - f.steady);
      f.runsOut = f.stock * secondsPerGram;
      // Credit a single batch or a final batch before switching recipe
      // only once, and only if the plant can last until it arrives.
      for (const due of lastBatches[key].sort((a, b) => a - b)) {
        if (due > f.runsOut + 1e-9) break;
        f.runsOut += FUELS[key].units * secondsPerGram;
      }
    }
    if (f.runsOut != null && (!out.firstShortage || f.runsOut < out.fuels[out.firstShortage].runsOut)) out.firstShortage = key;
  }
  // Room nobody has reserved: the tanks less each fuel's stock or its reservation, whichever is more.
  let claimed = out.used;
  for (const key of FUEL_KEYS) claimed += Math.max(0, reserves[key] - out.fuels[key].stock - out.fuels[key].begun);
  out.free = Math.max(0, capacity - claimed);
  return out;
}
/* Advanced tritium processing (2.8.1): what stops it being fitted, or ''. */
function advancedTritiumBlocker(state, b) {
  if (b?.type !== 'fuelproc') return 'Only for fusion fuel processors';
  if (b.advanced) return 'Already fitted';
  for (const key of ADVANCED_TRITIUM.tech) if (!done(state, key)) return 'Requires ' + TECH[key].name;
  const short = partsShort(state, ADVANCED_TRITIUM.parts);
  if (short) return 'Needs ' + short;
  if (state.bank.flux < ADVANCED_TRITIUM.flux) return 'Needs ' + Math.ceil(ADVANCED_TRITIUM.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function fitAdvancedTritium(state, b) {
  if (advancedTritiumBlocker(state, b)) return false;
  takeParts(state, ADVANCED_TRITIUM.parts);
  state.bank.flux -= ADVANCED_TRITIUM.flux;
  b.advanced = true;
  return true;
}
function setFuelRepeat(building, on) {
  if (building.type !== 'fuelproc') return false;
  building.repeat = !!on;
  return true;
}
/* One step for every processor on a floor, exactly as isotopeStep, plus the
   Flux paid as each batch begins (never twice: progress above nought means
   paid, and that is saved). */
function fuelStep(state, dt, share = 1, ledger) {
  for (const b of state.buildings) {
    if (b.type !== 'fuelproc') continue;
    b.hold = fuelHold(state, b);
    if (b.status !== 'running' || b.hold) { b.supply = b.status === 'running' ? 0 : 1; continue; }
    const key = b.recipe, recipe = FUELS[key], batch = fuelBatchEnergy(state, key);
    let budget = fuelRate(state, key, b) * dt * share;
    const wanted = budget;
    let got = 0;
    while (budget > 1e-12) {
      // Checked before every batch, not only at the step's start, since
      // Continuous rolls straight on into the next.
      if (fuelAtTarget(state, b)) { b.hold = 'target'; break; }
      const space = fuelSpace(state, b);
      if (space) { b.hold = space; break; }
      if (b.progress <= 0) {
        // Nothing to draw this step: do not pay for a batch that cannot start.
        if (state.energy <= 0) break;
        if (state.bank.flux < recipe.flux) { b.hold = 'flux'; break; }
        state.bank.flux -= recipe.flux;
        if (ledger) ledger.fuelFlux = (ledger.fuelFlux || 0) + recipe.flux;
      }
      const take = Math.min(budget, Math.max(0, batch - b.progress), Math.max(0, state.energy));
      state.energy -= take; b.progress += take; budget -= take; got += take;
      if (ledger) ledger.fuelEnergy = (ledger.fuelEnergy || 0) + take;
      // A paid batch that has drawn nothing yet still counts as begun.
      if (b.progress <= 0) b.progress = 1e-9;
      if (b.progress < batch - 1e-7) break;
      b.progress = 0;
      state.fuel[b.recipe] += recipe.units;
      if (ledger) { ledger.fuel = ledger.fuel || {}; ledger.fuel[b.recipe] = (ledger.fuel[b.recipe] || 0) + recipe.units; }
      if (b.next) { setFuelRecipe(b, b.next); b.next = null; }
      if (!b.repeat) { b.status = 'idle'; break; }
      if (b.recipe !== key) break;
    }
    b.supply = b.status !== 'running' || wanted <= 0 ? 1 : Math.min(1, got / wanted);
  }
}
/* Takes fuel from the plant's stock, all or nothing, never below nought.
   Fusion reactors burn fuel in their own way (feedTokamak); this is for
   anything that needs a fixed amount. */
function takeFuel(game, key, grams) {
  if (!Object.hasOwn(FUELS, key) || !Number.isFinite(grams) || grams < 0 || game.fuel[key] < grams) return false;
  game.fuel[key] -= grams;
  return true;
}
/* Manufacturing (2.6). Components in one stock for the whole plant
   (game.components, linked as floor.components), with no limit. A materials
   processor works like an isotope laboratory, and takes its recipe's inputs
   from the plant's stocks of isotopes (and components) as each batch begins:
   then they are committed, out of the stock, where no sell order can reach
   them. Progress above nought means the inputs were taken, and that is
   saved, so they are never taken twice. Stopping gives them back. */
const COMPONENT_KEYS = Object.keys(COMPONENTS);
function freshComponents() {
  const stock = {};
  for (const key of COMPONENT_KEYS) stock[key] = 0;
  return stock;
}
function freshComponentUpgrades() { return {precision: 0}; }
function newFabricatorFields(building) {
  if (building.type === 'fabricator') Object.assign(building, {recipe: COMPONENT_KEYS[0], status: 'idle', progress: 0, repeat: true, next: null, batchesLeft: 0});
  return building;
}
const componentBatchEnergy = key => COMPONENTS[key].rate * COMPONENTS[key].time;
/* The stock an input comes from: an isotope or a component. */
const inputStock = (state, key) => Object.hasOwn(ISOTOPES, key) ? state.materials : state.components;
const simplerModule = {...COMPONENTS.modules.inputs, precision: PERKS.rTheory.precision};
function componentInputs(state, key) {
  return key === 'modules' && perkLevel(state, 'rTheory') ? simplerModule : COMPONENTS[key].inputs;
}
function componentYield(state, key) {
  return key === 'precision' && perkLevel(state, 'rChemistry') ? PERKS.rChemistry.units : COMPONENTS[key].units;
}
function hasInputs(state, key) {
  const inputs = componentInputs(state, key);
  for (const input in inputs) if (inputStock(state, input)[input] < inputs[input]) return false;
  return true;
}
function moveInputs(state, key, sign) {
  const inputs = componentInputs(state, key);
  for (const input in inputs) inputStock(state, input)[input] += sign * inputs[input];
}
/* Units of an isotope that processors on any floor are waiting to begin a
   batch with: running, not yet begun, and their recipe needs it. */
function processorDemand(game, key) {
  let units = 0;
  for (const id in game.worlds) {
    for (const b of game.worlds[id].buildings) {
      if (b.type === 'fabricator' && b.status === 'running' && b.progress <= 0) units += componentInputs(game, b.recipe)[key] || 0;
    }
  }
  return units;
}
/* Why a running processor is not making anything now: 'inputs' or ''. */
function fabricatorHold(state, building) {
  if (building.status !== 'running') return '';
  if (building.progress <= 0 && !hasInputs(state, building.recipe)) return 'inputs';
  return '';
}
function selectComponent(building, key) {
  if (building.type !== 'fabricator' || !Object.hasOwn(COMPONENTS, key)) return false;
  // A manual recipe change ends a finite order after the paid batch.
  if (building.batchesLeft) {
    if (key === (building.next || building.recipe)) return false;
    building.batchesLeft = 0;
  }
  // Nothing taken yet: no batch in hand, so the choice applies at once.
  if (building.status === 'idle' || building.progress <= 0) { building.recipe = key; building.next = null; return true; }
  const next = key === building.recipe ? null : key;
  if (next === building.next) return false;
  building.next = next;
  return true;
}
function startComponent(building, key = building.recipe) {
  if (building.type !== 'fabricator' || building.status !== 'idle' || !Object.hasOwn(COMPONENTS, key)) return false;
  building.recipe = key; building.next = null;
  building.status = 'running'; building.progress = 0;
  return true;
}
/* Stopping throws the batch's electricity away but gives its inputs back.
   Isotopes go back even past the isotope store's capacity, like any stock
   above it: kept, and no new laboratory batch begins until there is room. */
function stopComponent(state, building) {
  if (building.type !== 'fabricator' || building.status === 'idle') return false;
  if (building.progress > 0) moveInputs(state, building.recipe, 1);
  building.batchesLeft = 0;
  building.status = 'idle'; building.progress = 0; building.supply = 1;
  if (building.next) { building.recipe = building.next; building.next = null; }
  return true;
}
function setComponentRepeat(building, on) {
  if (building.type !== 'fabricator') return false;
  building.batchesLeft = 0;
  building.repeat = !!on;
  return true;
}
/* One step for every processor on a floor, as isotopeStep, with the inputs
   taken as each batch begins. A processor short of inputs waits, drawing
   nothing, and begins by itself when they are there. */
function componentStep(state, dt, share = 1, ledger) {
  for (const b of state.buildings) {
    if (b.type !== 'fabricator') continue;
    b.hold = fabricatorHold(state, b);
    if (b.status !== 'running' || b.hold) { b.supply = b.status === 'running' ? 0 : 1; continue; }
    const key = b.recipe, recipe = COMPONENTS[key], batch = componentBatchEnergy(key);
    let budget = productionRate(state, recipe) * dt * share;
    const wanted = budget;
    let got = 0;
    while (budget > 1e-12) {
      if (b.progress <= 0) {
        // Take nothing for a batch that cannot draw anything this step.
        if (state.energy <= 0) break;
        if (!hasInputs(state, b.recipe)) { b.hold = 'inputs'; break; }
        moveInputs(state, b.recipe, -1);
        if (ledger) {
          const used = ledger.componentInputs || (ledger.componentInputs = {});
          const inputs = componentInputs(state, b.recipe);
          for (const input in inputs) used[input] = (used[input] || 0) + inputs[input];
        }
      }
      const take = Math.min(budget, Math.max(0, batch - b.progress), Math.max(0, state.energy));
      state.energy -= take; b.progress += take; budget -= take; got += take;
      if (ledger) ledger.componentEnergy = (ledger.componentEnergy || 0) + take;
      if (b.progress <= 0) b.progress = 1e-9;
      if (b.progress < batch - 1e-7) break;
      b.progress = 0;
      const units = componentYield(state, b.recipe);
      state.components[b.recipe] += units;
      if (ledger) { ledger.components = ledger.components || {}; ledger.components[b.recipe] = (ledger.components[b.recipe] || 0) + units; }
      if (b.next) { b.recipe = b.next; b.next = null; }
      if (b.batchesLeft) b.batchesLeft--;
      if (!b.repeat && !b.batchesLeft) { b.status = 'idle'; break; }
      if (b.recipe !== key) break;
    }
    b.supply = b.status !== 'running' || wanted <= 0 ? 1 : Math.min(1, got / wanted);
  }
}
/* '1 more shielding panel', '3 more shielding panels'. */
const componentShort = (key, n) => n + ' more ' + (n === 1 ? COMPONENTS[key].one : COMPONENTS[key].name.toLowerCase());
/* Fittings on one fission reactor, paid for in components and Flux. */
function fittingCost(building, kind) {
  const fit = FITTINGS[kind];
  return {component: fit.component, count: fit.count, flux: Math.max(fit.minFlux, Math.round(MACHINES[building.type].cost * fit.fluxShare / 100) * 100)};
}
function fittingBlocker(state, building, kind) {
  const fit = FITTINGS[kind];
  if (!fit) return 'Unknown fitting';
  if (!isReactor(building.type)) return 'Only for reactors';
  if (building[fit.field]) return 'Already fitted';
  if (!done(state, 'materialProcessing')) return 'Requires ' + TECH.materialProcessing.name;
  const cost = fittingCost(building, kind);
  if (state.components[cost.component] < cost.count) return 'Needs ' + componentShort(cost.component, cost.count - state.components[cost.component]);
  if (state.bank.flux < cost.flux) return 'Needs ' + Math.ceil(cost.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function fitReactor(state, building, kind) {
  if (fittingBlocker(state, building, kind)) return false;
  const cost = fittingCost(building, kind);
  state.components[cost.component] -= cost.count; state.bank.flux -= cost.flux;
  building[FITTINGS[kind].field] = true;
  return true;
}
/* Research precision: the next level's price, or null at the top. */
const precisionNext = state => RESEARCH_PRECISION.levels[state.componentUpgrades.precision] || null;
function precisionBlocker(state) {
  const next = precisionNext(state);
  if (!next) return 'At the highest level';
  if (!done(state, 'materialProcessing')) return 'Requires ' + TECH.materialProcessing.name;
  if (state.components.precision < next.count) return 'Needs ' + componentShort('precision', next.count - state.components.precision);
  if (state.bank.flux < next.flux) return 'Needs ' + Math.ceil(next.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function buyPrecision(state) {
  if (precisionBlocker(state)) return false;
  const next = precisionNext(state);
  state.components.precision -= next.count; state.bank.flux -= next.flux;
  state.componentUpgrades.precision++;
  return true;
}
/* Fusion reactors: the experimental tokamak (2.7) and the commercial fusion
   reactor (2.8). One plasma model for both, read from the machine's own
   numbers (PLASMA in data.js; see TOKAMAK there for the model). Kept on the
   building: status ('offline', 'starting', 'running' or 'shutdown'), the
   two settings, the plasma's temperature and stability, the share of its
   electricity it got last step (supply), what it made last step (gross,
   burn), the clocks that count spells of trouble and of success, and the
   reason for the last shutdown. Fuel is taken from the plant's store
   exactly, to the fraction of a gram (2.8; until then whole grams were
   drawn into the machine's injectors first). A fusion reactor is not a
   fission reactor: no core temperature, no cooling towers, no fittings. */
const isFusion = building => Object.hasOwn(PLASMA, building.type);
const isTokamak = building => building.type === 'tokamak';
const plasmaSpec = building => PLASMA[building.type];
const TOKAMAK_FUELS = ['deuterium', 'tritium'];
function freshMilestones() { return {sustained: null, positive: null}; }
/* Fusion figures for the future (2.8): electricity fusion made and drew
   this run and over every run, and the longest unbroken spell this run with
   the plant's fusion net above nothing, so later objectives can ask for
   sustained fusion power. Recorded only; nothing reads them yet. */
function freshFusionStats(lifetime = 0) { return {made: 0, drawn: 0, lifetime, longest: 0}; }
function newTokamakFields(building) {
  if (!isFusion(building)) return building;
  const p = plasmaSpec(building), mods = {};
  for (const key of Object.keys(PLASMA_UPGRADES[building.type])) mods[key] = false;
  // A commercial reactor comes with its plasma controller, switched on.
  const built = !!p.priorities;
  Object.assign(building, {status: 'offline', heating: p.defaultHeating, confinement: p.defaultConfinement,
    plasma: 0, stability: 0, supply: 1, gross: 0, burn: 0, fuelShare: 1, quench: 0, clock: 0, stableFor: 0, positiveFor: 0,
    reason: '', controller: built, auto: built, controlClock: 0, calmFor: 0, mods});
  if (built) building.priority = 'balanced';
  return building;
}
const tokamakLive = building => building.status === 'starting' || building.status === 'running';
/* The product of one effect over the upgrades fitted, and over the plant's
   fusion experiment results (2.8.1), linked to every fusion reactor as
   `science`. Fields: heating, magnetDraw, confinement, fuel, stability. */
function upgradeEffect(b, field) {
  const ups = PLASMA_UPGRADES[b.type];
  let factor = 1;
  for (const key in ups) if (b.mods[key]) factor *= ups[key][field] ?? 1;
  return factor * experimentFactor(b.science, field);
}
/* Electricity asked for, in E/s, part by part. Nothing unless the plasma is starting or running. */
const heatingDrawAt = (b, heating) => plasmaSpec(b).heating * heating * upgradeEffect(b, 'heating');
const magnetDrawAt = (b, confinement) => plasmaSpec(b).magnets * confinement * upgradeEffect(b, 'magnetDraw');
const tokamakHeatingDraw = b => tokamakLive(b) ? heatingDrawAt(b, b.heating) : 0;
const tokamakMagnetDraw = b => tokamakLive(b) ? magnetDrawAt(b, b.confinement) : 0;
const tokamakAuxiliaryDraw = b => tokamakLive(b) ? plasmaSpec(b).auxiliary : 0;
const tokamakInput = b => tokamakHeatingDraw(b) + tokamakMagnetDraw(b) + tokamakAuxiliaryDraw(b);
/* What it drew last step, after any shortage, and the floor's total. */
const tokamakDrawn = b => tokamakInput(b) * (b.supply ?? 1);
function tokamakDraw(state) {
  let draw = 0;
  for (const b of state.buildings) if (isFusion(b)) draw += tokamakDrawn(b);
  return draw;
}
/* Net electricity, E/s: what it makes less everything it asks for. */
const tokamakNet = b => (b.gross || 0) - tokamakInput(b);
const confinementNeed = (plasma, p = TOKAMAK) => p.need[0] + p.need[1] * plasma * plasma;
const confinementFactor = b => upgradeEffect(b, 'confinement');
/* The confinement the plasma actually feels: the setting, scaled by the
   electricity the magnets got and by any confinement upgrade. */
const effectiveConfinement = (b, supply = b.supply ?? 1) => Math.min(1, b.confinement * supply * confinementFactor(b));
function stabilityTarget(plasma, confinement, p = TOKAMAK) {
  const margin = confinement - confinementNeed(plasma, p);
  return margin >= 0 ? Math.min(1, p.over + p.overSlope * margin) : Math.max(0, p.over - p.underSlope * -margin);
}
function burnRate(plasma, p = TOKAMAK) {
  return plasma < p.ignition ? 0 : ((plasma - p.ignition) / (1 - p.ignition)) ** p.burnPower;
}
const fuelFactor = b => upgradeEffect(b, 'fuel');
/* Grams an hour of one fuel at a given burn and plasma temperature. A
   commercial plasma lets more fuel escape unburnt the hotter it runs
   (`waste`); the experimental tokamak's waste is nought. */
const tokamakFuelRate = (b, key, burn = b.burn, plasma = b.plasma) =>
  plasmaSpec(b).fuel[key] * burn * (1 + plasmaSpec(b).waste * plasma * plasma) * fuelFactor(b);
/* The settled state for the current settings with full electricity: what
   the panel shows as where the plasma is heading. */
function tokamakForecast(state, b, out = {}, heating = b.heating, confinement = b.confinement) {
  const p = plasmaSpec(b), plasma = heating;
  const stability = Math.min(1, stabilityTarget(plasma, Math.min(1, confinement * confinementFactor(b)), p) * upgradeEffect(b, 'stability')), burn = burnRate(plasma, p);
  out.plasma = plasma; out.stability = stability; out.burn = burn;
  out.gross = p.gross * nuclearFactor(state, b.type) * burn * stability * technologyFactor(state, 'output');
  out.input = heatingDrawAt(b, heating) + magnetDrawAt(b, confinement) + p.auxiliary;
  out.net = out.gross - out.input;
  out.tritium = tokamakFuelRate(b, 'tritium', burn, plasma);
  out.deuterium = tokamakFuelRate(b, 'deuterium', burn, plasma);
  return out;
}
/* The best settled net a fusion reactor could make on its floor, over
   every heating and confinement step at which its plasma is stable (2.8.2).
   -Infinity if no setting is stable. */
const bestNetScratch = {};
function tokamakBestNet(state, b) {
  const p = plasmaSpec(b), steps = Math.round(1 / p.step);
  let best = -Infinity;
  for (let i = Math.ceil(p.ignition / p.step - 1e-9); i <= steps; i++) for (let j = 0; j <= steps; j++) {
    tokamakForecast(state, b, bestNetScratch, i * p.step, j * p.step);
    if (bestNetScratch.burn > 0 && bestNetScratch.stability >= p.stableAt && bestNetScratch.net > best) best = bestNetScratch.net;
  }
  return best;
}
/* What to say when no stable setting can make more than the reactor draws
   on its floor, as on a first run's Mainland or Gobi Desert with no upgrades:
   the upgrades not yet fitted, and that more output on the floor helps.
   '' when some setting nets above nought. */
function netPositiveAdvice(state, b) {
  if (tokamakBestNet(state, b) > 0) return '';
  const missing = Object.entries(PLASMA_UPGRADES[b.type]).filter(([key, up]) => !b.mods[key] && up.field !== 'fuel' && !up.fuel).map(([, up]) => up.name);
  return 'No stable setting nets above nought on ' + siteName(state.world) + ' yet: ' +
    (missing.length ? 'fit ' + missing.join(' or ') + ', or ' : '') +
    (state.world === 'seren' ? 'build seawater cooling loops here, which lift fusion output.' : 'build on Dogger Park, whose seawater cooling loops lift fusion output.');
}
/* Flux an hour a fusion reactor's fuel costs to make at a burn, priced on
   its own floor (beta: the panel showed electricity only, so a tokamak
   could look profitable in green while its fuel cost more). */
function tokamakFuelCost(state, b, burn = b.burn, plasma = b.plasma) {
  let cost = 0;
  for (const key of TOKAMAK_FUELS) cost += tokamakFuelRate(b, key, burn, plasma) * fuelGramCost(state, key);
  return cost;
}
/* Hours the fuel in stock would last at a burn. Infinity with no burn. */
function tokamakFuelHours(state, b, burn = b.burn, plasma = b.plasma) {
  let hours = Infinity;
  for (const key of TOKAMAK_FUELS) {
    const rate = tokamakFuelRate(b, key, burn, plasma);
    if (rate > 0) hours = Math.min(hours, state.fuel[key] / rate);
  }
  return hours;
}
/* Burns `seconds` of fuel at the reactor's present rates, straight from the
   plant's store. Returns the share of what was wanted that there was fuel
   for, the same for both fuels, so one never burns without the other, and
   the store never goes below nought. */
function feedTokamak(state, b, seconds, ledger) {
  let share = 1;
  for (const key of TOKAMAK_FUELS) {
    const need = tokamakFuelRate(b, key) / 3600 * seconds;
    if (need > 0) share = Math.min(share, state.fuel[key] / need);
  }
  share = clamp(share, 0, 1);
  for (const key of TOKAMAK_FUELS) {
    const used = tokamakFuelRate(b, key) / 3600 * seconds * share;
    state.fuel[key] = state.fuel[key] - used < 1e-9 ? 0 : state.fuel[key] - used;
    if (ledger && used > 0) { const burnt = ledger.fusionFuel || (ledger.fusionFuel = {}); burnt[key] = (burnt[key] || 0) + used; }
  }
  return share;
}
const missingTokamakFuel = state => TOKAMAK_FUELS.find(key => state.fuel[key] < 1e-9);
/* Why a fusion reactor cannot be started now, or ''. */
function tokamakStartBlocker(state, b) {
  if (!isFusion(b)) return 'Not a fusion reactor';
  if (tokamakLive(b)) return 'Already running';
  if (b.status === 'shutdown' && b.plasma >= plasmaSpec(b).restartBelow) return 'The last plasma is still dispersing';
  const missing = missingTokamakFuel(state);
  if (missing) return 'Needs ' + FUELS[missing].name.toLowerCase() + ' in stock';
  return '';
}
function startTokamak(state, b) {
  if (tokamakStartBlocker(state, b)) return false;
  // A commercial controller starts every plasma at Economy, so the start
  // asks the floor for less before fusion carries it, and climbs from there.
  const p = plasmaSpec(b);
  if (p.priorities && b.auto) {
    b.heating = Math.min(b.heating, p.priorities.economy.heating);
    b.confinement = Math.max(b.confinement, controlConfinement(b, b.heating, p.priorities.economy.margin));
  }
  Object.assign(b, {status: 'starting', clock: 0, quench: 0, stableFor: 0, positiveFor: 0, reason: '', supply: 1, calmFor: 0, retries: 0});
  return true;
}
/* A safe shutdown: the plasma is let go, output and fuel stop at once, and
   the reason is kept for the panel. */
function shutdownTokamak(b, reason) {
  if (!tokamakLive(b)) return false;
  Object.assign(b, {status: 'shutdown', reason, waited: 0, quench: 0, clock: 0, stableFor: 0, positiveFor: 0, gross: 0, burn: 0, fuelShare: 1, supply: 1});
  return true;
}
const stopTokamak = b => isFusion(b) && shutdownTokamak(b, 'operator');
const tokamakSetting = (value, p = TOKAMAK) => clamp(Math.round(value / p.step) * p.step, 0, 1);
function setTokamakHeating(b, value) {
  if (!isFusion(b) || typeof value !== 'number' || !Number.isFinite(value)) return false;
  b.heating = Math.round(tokamakSetting(value, plasmaSpec(b)) * 100) / 100;
  return true;
}
function setTokamakConfinement(b, value) {
  if (!isFusion(b) || typeof value !== 'number' || !Number.isFinite(value)) return false;
  b.confinement = Math.round(tokamakSetting(value, plasmaSpec(b)) * 100) / 100;
  return true;
}
/* One step of every fusion plasma on a floor, before the generators fill
   storage, so this step's fusion is counted with them. The electricity it
   asks for is taken afterwards, in tokamakDrawStep. Exact for any dt. */
function tokamakStep(state, dt, share = 1, ledger, callbacks = {}) {
  let output = -1;
  const science = state.fusionExperiments?.levels;
  for (const b of state.buildings) {
    if (!isFusion(b)) continue;
    if (science) b.science = science;
    const t = plasmaSpec(b);
    if (!tokamakLive(b)) {
      b.plasma *= Math.exp(-dt / t.coolSeconds);
      b.stability *= Math.exp(-dt / t.settleSeconds);
      if (b.plasma < 1e-4) b.plasma = 0;
      b.gross = 0; b.burn = 0; b.fuelShare = 1;
      // A commercial controller starts again after a shortage it did not choose.
      if (t.priorities && b.auto && b.status === 'shutdown') {
        b.waited = (b.waited || 0) + dt;
        if (fusionRecovered(state, b)) { const retries = (b.retries || 0) + 1; startTokamak(state, b); b.retries = retries; }
      }
      continue;
    }
    if (b.controller && b.auto) (t.priorities ? controlFusionPlant(state, b, dt) : controlTokamak(b, dt));
    if (output < 0) output = technologyFactor(state, 'output');
    const supply = b.supply ?? 1, heading = b.heating * supply;
    b.plasma = heading + (b.plasma - heading) * Math.exp(-dt / (heading > b.plasma ? t.warmSeconds : t.coolSeconds));
    const settle = Math.min(1, stabilityTarget(b.plasma, effectiveConfinement(b, supply), t) * upgradeEffect(b, 'stability'));
    b.stability = settle + (b.stability - settle) * Math.exp(-dt / t.settleSeconds);
    b.burn = burnRate(b.plasma, t);
    b.fuelShare = b.burn > 0 ? feedTokamak(state, b, dt * share, ledger) : 1;
    b.gross = t.gross * nuclearFactor(state, b.type) * b.burn * b.stability * b.fuelShare * output;
    if (b.status === 'starting') {
      b.clock += dt;
      if (b.plasma >= t.ignition && b.plasma >= .9 * heading) { b.status = 'running'; b.clock = 0; }
      else if (b.clock >= t.startLimit) {
        shutdownTokamak(b, supply < .5 ? 'electricity' : 'ignition');
        callbacks.tokamak?.(b, state, 'shutdown');
      }
      continue;
    }
    // Out of fuel: the plasma goes out at once, safely.
    if (b.burn > 0 && b.fuelShare <= 0) {
      shutdownTokamak(b, state.fuel.tritium < 1e-9 ? 'fuel-tritium' : 'fuel-deuterium');
      callbacks.tokamak?.(b, state, 'shutdown');
      continue;
    }
    const cold = b.plasma < t.ignition, wild = b.stability < t.disruptBelow;
    b.quench = cold || wild ? b.quench + dt : 0;
    if (b.quench >= t.quenchSeconds) {
      shutdownTokamak(b, cold ? (supply < .9 ? 'electricity' : 'cold') : (supply < .9 ? 'electricity' : 'unstable'));
      callbacks.tokamak?.(b, state, 'shutdown');
      continue;
    }
    b.stableFor = !cold && b.stability >= t.stableAt && b.fuelShare >= .999 ? b.stableFor + dt : 0;
    b.positiveFor = tokamakNet(b) > 0 ? b.positiveFor + dt : 0;
    // Ten minutes stable and an automatic restart has worked: no more waiting.
    if (b.retries && b.stableFor >= 600) b.retries = 0;
    for (const key in FUSION_MILESTONES) {
      const counted = key === 'sustained' ? b.stableFor : b.positiveFor;
      if (state.milestones && !state.milestones[key] && counted >= FUSION_MILESTONES[key].seconds) {
        state.milestones[key] = {at: callbacks.now ? callbacks.now() : Date.now()};
        if (ledger) (ledger.milestones || (ledger.milestones = [])).push(key);
        callbacks.milestone?.(key, b, state);
      }
    }
  }
}
/* The part of each fusion reactor's output that goes straight to its own
   heating, magnets and auxiliaries, E/s, and the floor's total. */
function fusionOwnUse(state) {
  let own = 0;
  for (const b of state.buildings) {
    if (!isFusion(b)) continue;
    b.own = Math.min(b.gross || 0, tokamakInput(b));
    own += b.own;
  }
  return own;
}
/* What every fusion reactor on the floor still needs once its own output
   has paid what it can, taken from storage after the generators and the
   cooling towers. Short of it, every reactor gets the same share of what it
   needs from storage, and next step its plasma feels heating and
   confinement scaled by the share of its whole draw it got. Offline every
   part of this is at the same share as every other flow of electricity, so
   a reactor losing electricity loses it at a quarter of the rate, never
   gains. Here too what fusion made and drew is counted, after any shutdown
   this step, so nothing is counted that never happened. */
function tokamakDrawStep(state, dt, share = 1, ledger) {
  let need = 0, net = 0, any = false;
  for (const b of state.buildings) if (isFusion(b)) need += (tokamakInput(b) - (b.own || 0)) * dt * share;
  const got = need > 0 ? Math.min(1, Math.max(0, state.energy) / need) : 1;
  if (need > 0) state.energy = Math.max(0, state.energy - need * got);
  if (ledger && need > 0) ledger.fusionStorage = (ledger.fusionStorage || 0) + need * got;
  for (const b of state.buildings) {
    if (!isFusion(b)) continue;
    const input = tokamakInput(b), own = Math.min(b.own || 0, input);
    b.supply = input > 0 ? (own + (input - own) * got) / input : 1;
    if (tokamakLive(b)) { any = true; net += tokamakNet(b); }
    const made = (b.gross || 0) * dt * share, drawn = input * b.supply * dt * share;
    if (ledger) { ledger.fusion = (ledger.fusion || 0) + made; ledger.fusionDrawn = (ledger.fusionDrawn || 0) + drawn; }
    if (state.fusionStats) { state.fusionStats.made += made; state.fusionStats.lifetime += made; state.fusionStats.drawn += drawn; }
  }
  // The longest unbroken spell this run with one floor's fusion net above
  // nothing. The spell in hand is saved with the floor (2.8).
  state.fusionSpell = any && net > 0 ? (state.fusionSpell || 0) + dt : 0;
  if (state.fusionStats && state.fusionSpell > state.fusionStats.longest) state.fusionStats.longest = state.fusionSpell;
}
/* The experimental tokamak's basic plasma controller. Steps confinement
   towards what the plasma at the heating set point needs, plus a margin,
   one step every interval; steps heating down when it got too little
   electricity or when even full confinement would not be enough. Moving
   confinement by hand switches it off; heating is the set point and stays
   the player's. */
const controlNeed = b => (confinementNeed(b.heating, TOKAMAK) + TOKAMAK.controller.margin) / confinementFactor(b);
function controlTokamak(b, dt) {
  const t = TOKAMAK, c = t.controller, step = t.step;
  b.controlClock = (b.controlClock || 0) + dt;
  // What confinement the heating needs, and whether the magnets can give
  // it, follow the heating, so both are worked out again after every move.
  // The supply reading is this step's only, so it earns one cut at most
  // (2.8.2: a long offline step used to make up to three on one reading).
  const short = (b.supply ?? 1) < .95;
  let cut = false;
  while (b.controlClock >= c.interval) {
    b.controlClock -= c.interval;
    const want = Math.min(1, Math.ceil(controlNeed(b) / step - 1e-9) * step), limit = controlNeed(b) > 1 + 1e-9;
    if (((short && !cut) || limit) && b.heating > t.ignition + step - 1e-9) { setTokamakHeating(b, b.heating - step); cut = true; }
    else if (b.confinement < want - 1e-9) setTokamakConfinement(b, b.confinement + step);
    else if (b.confinement > want + 1e-9) setTokamakConfinement(b, b.confinement - step);
    else { b.controlClock = Math.min(b.controlClock, c.interval); break; }
  }
  const want = Math.min(1, Math.ceil(controlNeed(b) / step - 1e-9) * step), limit = controlNeed(b) > 1 + 1e-9;
  b.controlStatus = short ? 'Reducing heating: short of electricity' : limit ? 'Reducing heating: magnets at their limit' :
    Math.abs(b.confinement - want) > 1e-9 ? 'Adjusting confinement' : 'Holding the plasma';
}
/* Confinement the commercial controller wants for a heating, given its margin. */
function controlConfinement(b, heating, margin) {
  const p = plasmaSpec(b);
  return Math.min(1, Math.ceil(((confinementNeed(heating, p) + margin) / confinementFactor(b)) / p.step - 1e-9) * p.step);
}
/* The commercial plasma controller (2.8). Its priority sets the heating it
   works towards and the margin of confinement it keeps. Every interval it
   makes one move, in this order: raise confinement if the plasma needs
   more; ease heating off a step when the floor could not supply it or the
   fuel would run out within fuelWarnHours at the priority's heating (to the
   Economy heating, no lower, for fuel); raise heating a step towards the
   priority once nothing has been short, and fuel has been good for twice
   fuelWarnHours, for calmSeconds; lower confinement it no longer needs. Deterministic, and it never shuts a plasma down. */
function controlFusionPlant(state, b, dt) {
  const p = plasmaSpec(b), c = p.priorities[b.priority] || p.priorities.balanced, step = p.step;
  // Fuel is judged by how long it would last at the priority's own heating,
  // so easing off does not make it look plentiful again: below
  // fuelWarnHours it stretches the fuel, and it climbs back only above twice that.
  const fuelHours = tokamakFuelHours(state, b, burnRate(c.heating, p), c.heating);
  const short = (b.supply ?? 1) < .95, fuelLow = fuelHours < p.fuelWarnHours, fuelOk = fuelHours >= 2 * p.fuelWarnHours;
  b.calmFor = short || !fuelOk ? 0 : (b.calmFor || 0) + dt;
  b.controlClock = (b.controlClock || 0) + dt;
  while (b.controlClock >= p.interval) {
    b.controlClock -= p.interval;
    const want = controlConfinement(b, Math.max(b.heating, b.plasma), c.margin);
    if (b.confinement < want - 1e-9) { setTokamakConfinement(b, b.confinement + step); b.controlStatus = 'Raising confinement'; }
    else if (short && b.heating > p.lowest + 1e-9) { setTokamakHeating(b, b.heating - step); b.controlStatus = 'Easing heating: short of electricity'; }
    else if (fuelLow && b.heating > p.priorities.economy.heating + 1e-9) { setTokamakHeating(b, b.heating - step); b.controlStatus = 'Stretching fuel: running low'; }
    else if (b.heating > c.heating + 1e-9) { setTokamakHeating(b, b.heating - step); b.controlStatus = 'Lowering heating to the priority'; }
    else if (b.heating < c.heating - 1e-9 && b.calmFor >= p.calmSeconds) { setTokamakHeating(b, b.heating + step); b.controlStatus = 'Raising heating to the priority'; }
    else if (b.confinement > controlConfinement(b, b.heating, c.margin) + 1e-9 && b.plasma <= b.heating + .01) {
      setTokamakConfinement(b, b.confinement - step); b.controlStatus = 'Trimming confinement';
    } else {
      b.controlStatus = short ? 'Short of electricity at its lowest heating' : !fuelOk ? 'Fuel running low' :
        b.heating < c.heating - 1e-9 ? 'Waiting for supply to settle' : 'Holding the plasma';
      b.controlClock = Math.min(b.controlClock, p.interval);
      break;
    }
  }
}
/* True when a commercial reactor its controller had to let go (out of fuel
   or electricity, never the operator's own shutdown, nor an unstable or
   cold plasma, which want a person's look) can start again: the old plasma
   gone; fuel for restartFuelHours at Economy; and the floor able to carry a
   start at Economy, from what its other machines make now plus what
   storage holds spread over restartSeconds. After a restart that fails
   again it waits restartDelay longer each time (to at most maxDelay), so it
   never flaps; ten minutes running clears that. */
const AUTO_RESTART = ['fuel-deuterium', 'fuel-tritium', 'electricity'];
function fusionRecovered(state, b) {
  const p = plasmaSpec(b);
  if (!AUTO_RESTART.includes(b.reason) || b.plasma >= p.restartBelow) return false;
  if ((b.waited || 0) < Math.min(p.maxDelay, p.restartDelay * (b.retries || 0))) return false;
  const eco = p.priorities.economy.heating, burn = burnRate(eco, p);
  if (tokamakFuelHours(state, b, burn, eco) < p.restartFuelHours) return false;
  const draw = heatingDrawAt(b, eco) + magnetDrawAt(b, controlConfinement(b, eco, p.priorities.economy.margin)) + p.auxiliary;
  return netOutput(state) + state.energy / p.restartSeconds >= draw * p.restartShare;
}
function setFusionPriority(b, key) {
  const p = isFusion(b) ? plasmaSpec(b) : null;
  if (!p?.priorities || !Object.hasOwn(p.priorities, key) || b.priority === key) return false;
  b.priority = key; b.calmFor = 0;
  return true;
}
/* Components named in a parts list that the plant is short of, as words,
   or ''. */
function partsShort(state, parts) {
  for (const key in parts) if (state.components[key] < parts[key]) return componentShort(key, parts[key] - state.components[key]);
  return '';
}
const hasParts = (state, parts) => !partsShort(state, parts);
function takeParts(state, parts) { for (const key in parts) state.components[key] -= parts[key]; }
const partsText = parts => Object.entries(parts).map(([key, n]) => n + ' ' + COMPONENTS[key].symbol).join(' + ');
function tokamakUpgradeBlocker(state, b, kind) {
  const up = isFusion(b) ? PLASMA_UPGRADES[b.type][kind] : null;
  if (!up) return 'Unknown upgrade';
  if (b.mods[kind]) return 'Already fitted';
  if (!done(state, up.tech)) return 'Requires ' + TECH[up.tech].name;
  const short = partsShort(state, up.parts);
  if (short) return 'Needs ' + short;
  if (state.bank.flux < up.flux) return 'Needs ' + Math.ceil(up.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function upgradeTokamak(state, b, kind) {
  if (tokamakUpgradeBlocker(state, b, kind)) return false;
  const up = PLASMA_UPGRADES[b.type][kind];
  takeParts(state, up.parts); state.bank.flux -= up.flux;
  b.mods[kind] = true;
  return true;
}
function plasmaControllerBlocker(state, b) {
  const c = TOKAMAK.controller;
  if (!isTokamak(b)) return 'Only for the experimental tokamak';
  if (b.controller) return 'Already fitted';
  if (!state.milestones?.sustained) return 'Unlocked by ' + FUSION_MILESTONES.sustained.name;
  const short = partsShort(state, c.parts);
  if (short) return 'Needs ' + short;
  if (state.bank.flux < c.flux) return 'Needs ' + Math.ceil(c.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
function buyPlasmaController(state, b) {
  if (plasmaControllerBlocker(state, b)) return false;
  takeParts(state, TOKAMAK.controller.parts); state.bank.flux -= TOKAMAK.controller.flux;
  b.controller = true; b.auto = true; b.controlClock = 0;
  return true;
}
function setTokamakAuto(b, on) {
  if (!isFusion(b) || !b.controller) return false;
  b.auto = !!on; b.controlClock = 0; b.calmFor = 0;
  return true;
}
/* What the panel calls the state: OFFLINE, STARTING, STABLE, UNSTABLE or SHUTDOWN. */
function tokamakState(b) {
  if (b.status === 'offline') return 'offline';
  if (b.status === 'shutdown') return 'shutdown';
  if (b.status === 'starting') return 'starting';
  return b.plasma >= plasmaSpec(b).ignition && b.stability >= plasmaSpec(b).stableAt && b.fuelShare >= .999 && (b.supply ?? 1) >= .999 ? 'stable' : 'unstable';
}
/* The plant's fusion net output now, all floors, in E/s. */
function fusionNetOutput(game) {
  let net = 0;
  for (const id in game.worlds) for (const b of game.worlds[id].buildings) if (isFusion(b) && tokamakLive(b)) net += tokamakNet(b);
  return net;
}
/* Fusion experiments (2.8.1). One programme for the plant, shared by every
   floor: the line being run, each line's level and its progress towards the
   next, in full-burn plasma seconds. FUSION_EXPERIMENTS in data.js. */
function freshFusionExperiments() {
  const levels = {}, progress = {};
  for (const key of FUSION_EXPERIMENT_KEYS) { levels[key] = 0; progress[key] = 0; }
  return {line: null, levels, progress};
}
/* The product of `per` to the power of each finished level, over the lines
   that act on `field`. 1 with no results. */
function experimentFactor(levels, field) {
  let factor = 1;
  if (!levels) return factor;
  for (const key in FUSION_EXPERIMENTS) if (levels[key] && FUSION_EXPERIMENTS[key].field === field) factor *= FUSION_EXPERIMENTS[key].per ** levels[key];
  return factor;
}
const fusionExperimentsOpen = state => !!state.milestones?.positive;
function fusionExperimentBlocker(state, key) {
  if (!Object.hasOwn(FUSION_EXPERIMENTS, key)) return 'Unknown experiment';
  if (!fusionExperimentsOpen(state)) return 'Unlocked by the ' + FUSION_MILESTONES.positive.name + ' milestone';
  if (state.fusionExperiments.levels[key] >= FUSION_EXPERIMENT_LEVELS) return 'Complete';
  return '';
}
/* Chosen once; it then runs by itself. Switching keeps every line's progress. */
function chooseFusionExperiment(state, key) {
  if (fusionExperimentBlocker(state, key) || state.fusionExperiments.line === key) return false;
  state.fusionExperiments.line = key;
  return true;
}
/* The least advanced unfinished line, the first in the list on a tie, or null. */
function nextFusionExperiment(ex) {
  let best = null;
  for (const key of FUSION_EXPERIMENT_KEYS) if (ex.levels[key] < FUSION_EXPERIMENT_LEVELS && (best === null || ex.levels[key] < ex.levels[best])) best = key;
  return best;
}
/* Seconds of a stable plasma at this burn to the next level of the line
   being run, or Infinity. */
function fusionExperimentSeconds(state, burn) {
  const ex = state.fusionExperiments;
  if (!ex?.line || !(burn > 0)) return Infinity;
  return (FUSION_EXPERIMENT_WORK - ex.progress[ex.line]) / burn;
}
/* Every stable experimental tokamak on the floor adds its burn times the
   seconds, at the step's share of electricity (a quarter while away). The
   commercial reactor gathers nothing. Allocates nothing. */
function fusionExperimentStep(state, dt, share = 1, ledger, callbacks = {}) {
  const ex = state.fusionExperiments;
  if (!ex?.line || !fusionExperimentsOpen(state)) return;
  for (const b of state.buildings) {
    if (!isTokamak(b) || tokamakState(b) !== 'stable') continue;
    ex.progress[ex.line] += b.burn * dt * share;
    while (ex.line && ex.progress[ex.line] >= FUSION_EXPERIMENT_WORK) {
      const key = ex.line;
      ex.progress[key] -= FUSION_EXPERIMENT_WORK; ex.levels[key]++;
      // A finished line hands what is left of the step to the next (2.8.2).
      if (ex.levels[key] >= FUSION_EXPERIMENT_LEVELS) {
        const extra = ex.progress[key];
        ex.progress[key] = 0; ex.line = nextFusionExperiment(ex);
        if (ex.line) ex.progress[ex.line] += extra;
      }
      if (ledger) (ledger.experiments || (ledger.experiments = [])).push(key);
      callbacks.fusionExperiment?.(key, ex.levels[key], b, state);
    }
  }
}
/* A saved programme, checked. A level outside 0 to the last is a bad save;
   progress is kept below one level's work; an unknown or finished line is
   dropped. */
function parseFusionExperiments(saved) {
  const ex = freshFusionExperiments();
  if (!saved || typeof saved !== 'object') badSave();
  for (const key of FUSION_EXPERIMENT_KEYS) {
    const level = saved.levels?.[key] ?? 0, progress = saved.progress?.[key] ?? 0;
    if (!Number.isInteger(level) || level < 0 || level > FUSION_EXPERIMENT_LEVELS || !validQuantity(progress)) badSave();
    ex.levels[key] = level;
    ex.progress[key] = level < FUSION_EXPERIMENT_LEVELS ? Math.min(progress, FUSION_EXPERIMENT_WORK * .999999) : 0;
  }
  if (Object.hasOwn(FUSION_EXPERIMENTS, saved.line) && ex.levels[saved.line] < FUSION_EXPERIMENT_LEVELS) ex.line = saved.line;
  return ex;
}
/* A saved fuel storage setting: AUTO-BALANCE on or off and the manual
   grams. Fuel itself is never touched here, so stock above a reservation
   is kept. */
function parseFuelStore(saved) {
  const store = freshFuelStore();
  if (!saved || typeof saved !== 'object' || typeof saved.auto !== 'boolean') badSave();
  store.auto = saved.auto;
  if (saved.reserve !== undefined && (!saved.reserve || typeof saved.reserve !== 'object')) badSave();
  for (const key of FUEL_KEYS) {
    const grams = saved.reserve && Object.hasOwn(saved.reserve, key) ? saved.reserve[key] : 0;
    if (!validQuantity(grams) || grams > 1e7) badSave();
    store.reserve[key] = Math.floor(grams);
  }
  return store;
}
/* The isotope market (2.4). Prices are a pure function of the save's market
   seed, the isotope and the minute of plant time, so they are the same after
   saving and loading, carry on while the game is closed (plant time runs on
   for up to 8 hours), and history is the same function at earlier minutes.
   d(m) = memory * d(m - 1) + shock(m), summed over the last `terms` minutes,
   which is the same walk to within a part in a thousand. */
function freshMarket(random = Math.random) { return {seed: Math.floor(random() * 4294967296) >>> 0}; }
function marketNoise(seed, index, draw) {
  let x = (seed + Math.imul(index + 1, 0x9e3779b1) + Math.imul(draw, 0x85ebca6b)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
/* The drift from list price in minute `minute`, before rounding. */
function marketDrift(seed, index, minute) {
  const {memory, shock, limit, terms} = ISOTOPE_MARKET;
  let drift = 0, weight = 1;
  for (let k = 0; k < terms; k++) {
    // Two uniform draws make a triangular shock with mean 0 and spread 1.
    const m = minute - k, step = (marketNoise(seed, index, 2 * m) + marketNoise(seed, index, 2 * m + 1) - 1) / .4082;
    drift += weight * shock * step; weight *= memory;
  }
  return limit * Math.tanh(drift / limit);
}
const priceMemo = {seed: new Float64Array(8).fill(-1), minute: new Float64Array(8), price: new Float64Array(8)};
/* What one unit sells for in minute `minute` of plant time, the same on every
   floor and fixed for the whole minute, so the price a button shows is the
   price the sale pays. */
function minutePrice(game, key, minute) {
  const index = ISOTOPE_KEYS.indexOf(key), seed = game.market.seed;
  if (priceMemo.seed[index] === seed && priceMemo.minute[index] === minute) return priceMemo.price[index];
  const price = Math.round(ISOTOPES[key].price * (1 + marketDrift(seed, index, minute)) * 100) / 100;
  priceMemo.seed[index] = seed; priceMemo.minute[index] = minute; priceMemo.price[index] = price;
  return price;
}
const marketMinute = time => Math.floor(time / ISOTOPE_MARKET.step);
const isotopePrice = (game, key, time = plantTime(game)) => minutePrice(game, key, marketMinute(time));
/* The last `out.length` minutes of prices, oldest first, into `out`. */
function isotopeHistory(game, key, out, time = plantTime(game)) {
  const now = marketMinute(time), index = ISOTOPE_KEYS.indexOf(key);
  for (let i = 0; i < out.length; i++) {
    const minute = now - out.length + 1 + i;
    out[i] = minute === now ? minutePrice(game, key, minute) : Math.round(ISOTOPES[key].price * (1 + marketDrift(game.market.seed, index, minute)) * 100) / 100;
  }
  return out;
}
const plantTime = game => game.worlds.mainland.time;
/* What selling `count` (or all, for Infinity) would pay now, and how many. */
function isotopeQuote(game, key, count) {
  if (!Object.hasOwn(ISOTOPES, key)) return {count: 0, proceeds: 0};
  const n = Math.max(0, Math.min(Math.floor(count), game.materials[key]));
  return {count: n, proceeds: n * isotopePrice(game, key)};
}
/* Sells from the shared stock. The Flux goes in the bank, once. It is not
   counted as an electricity sale: not in bank.earned, so not towards
   Scientific Legacy or any programme objective, like Experimental Ventures. */
function sellIsotopes(game, key, count) {
  const quote = isotopeQuote(game, key, count);
  if (!quote.count) return quote;
  game.materials[key] -= quote.count;
  game.bank.flux += quote.proceeds;
  return quote;
}
/* Automatic sell orders, one per isotope, for the whole plant. Each sells
   everything above its reserve whenever the price is at or above its
   minimum. They are not electricity standing orders and do not touch them. */
function freshOrder(key) { return {on: false, min: ISOTOPES[key].price, reserve: 0, sold: 0, earned: 0}; }
function freshIsotopeOrders() {
  const orders = {clock: 0, items: {}};
  for (const key of ISOTOPE_KEYS) orders.items[key] = freshOrder(key);
  return orders;
}
/* What an order may sell: the stock above its reserve and above what any
   materials processor waiting to begin a batch needs of it (2.6), so an
   automatic chain of laboratories, processors and orders works as it is. */
const orderEligible = (game, key) => Math.max(0, game.materials[key] - game.isotopeOrders.items[key].reserve - processorDemand(game, key));
/* 'disabled', 'price' (waiting for price), 'stock' (waiting for stock) or 'selling'. */
function orderStatus(game, key) {
  const order = game.isotopeOrders.items[key];
  if (!order.on) return 'disabled';
  if (isotopePrice(game, key) < order.min) return 'price';
  return orderEligible(game, key) > 0 ? 'selling' : 'stock';
}
/* Runs the orders when their interval is up, at the price of that minute of
   plant time. Each unit is taken from stock as it is paid for, so nothing is
   paid twice. Tallies go in `ledger` when given. Returns the Flux. */
function runIsotopeOrders(game, ledger) {
  const orders = game.isotopeOrders, now = plantTime(game);
  // Plant time starts again at nought after Scientific Legacy.
  if (now < orders.clock) orders.clock = now;
  if (now - orders.clock < ISOTOPE_ORDERS.interval) return 0;
  orders.clock = now;
  let flux = 0;
  for (const key of ISOTOPE_KEYS) {
    if (orderStatus(game, key) !== 'selling') continue;
    const sale = sellIsotopes(game, key, orderEligible(game, key)), order = orders.items[key];
    order.sold += sale.count; order.earned += sale.proceeds; flux += sale.proceeds;
    if (ledger) {
      const tally = ledger.orders || (ledger.orders = {});
      const line = tally[key] || (tally[key] = {count: 0, flux: 0});
      line.count += sale.count; line.flux += sale.proceeds;
    }
  }
  return flux;
}
/* Changes one order's setting from the panel. Returns false for nonsense. */
function setIsotopeOrder(game, key, change) {
  if (!Object.hasOwn(ISOTOPES, key)) return false;
  const order = game.isotopeOrders.items[key], base = ISOTOPES[key].price, rules = ISOTOPE_ORDERS;
  if (change === 'toggle') order.on = !order.on;
  else if (change === 'price-up' || change === 'price-down') {
    const steps = Math.round((order.min / base - 1) / rules.priceStep) + (change === 'price-up' ? 1 : -1);
    const fraction = clamp(1 + steps * rules.priceStep, rules.lowest, rules.highest);
    order.min = Math.round(base * fraction * 100) / 100;
  } else if (change === 'reserve-up' || change === 'reserve-down') {
    const next = order.reserve + (change === 'reserve-up' ? rules.reserveStep : -rules.reserveStep);
    order.reserve = clamp(Math.round(next / rules.reserveStep) * rules.reserveStep, 0, rules.reserveMost);
  } else return false;
  return true;
}
function parseIsotopeOrders(into, saved) {
  if (!saved || typeof saved !== 'object') return;
  if (validQuantity(saved.clock)) into.clock = saved.clock;
  for (const key of ISOTOPE_KEYS) {
    const order = saved.items?.[key], target = into.items[key], base = ISOTOPES[key].price;
    if (!order || typeof order !== 'object') continue;
    target.on = order.on === true;
    if (Number.isFinite(order.min) && order.min >= base * ISOTOPE_ORDERS.lowest - .01 && order.min <= base * ISOTOPE_ORDERS.highest + .01) target.min = order.min;
    if (Number.isSafeInteger(order.reserve) && order.reserve >= 0 && order.reserve <= ISOTOPE_ORDERS.reserveMost) target.reserve = order.reserve;
    if (Number.isSafeInteger(order.sold) && order.sold >= 0) target.sold = order.sold;
    if (validQuantity(order.earned)) target.earned = order.earned;
  }
}
function materialsValue(game) {
  return ISOTOPE_KEYS.reduce((sum, key) => sum + game.materials[key] * isotopePrice(game, key), 0);
}
/* What the same electricity would fetch sold on this floor now, per E. */
const electricityValue = state => marketPrice(state.time) * saleMultiplier(state);
/* True when the floor makes more than it can export and storage is full:
   electricity a laboratory takes then costs nothing. */
function floorSurplus(state) {
  return state.energy >= totalCapacity(state) * .95 && netOutput(state) > automaticSaleRate(state);
}
/* First steps. See FIRST_STEPS in data.js. */
function firstStepValue(game, step) {
  const floors = Object.values(game.worlds), p = game.programme;
  switch (step.kind) {
    case 'splits': return floors.reduce((sum, f) => sum + f.splitCount, 0);
    case 'perfect': return p.perfect || 0;
    case 'sold': return p.sold || 0;
    case 'upgrades': return floors.reduce((sum, f) => sum + f.buildings.filter(b => b.level > 0).length, 0);
    case 'own': return floors.reduce((sum, f) => sum + f.buildings.filter(b => b.type === step.type).length, 0);
  }
  return 0;
}
/* The steps not yet done, with progress, for the tracker. */
function firstStepsProgress(game) {
  return FIRST_STEPS.filter(step => !game.firstSteps.includes(step.key))
    .map(step => ({...step, value: Math.min(step.target, firstStepValue(game, step))}));
}
/* Pays every step that is done and not yet paid, once. Returns those paid. */
function firstStepsCheck(game) {
  const paid = [];
  for (const step of FIRST_STEPS) {
    if (game.firstSteps.includes(step.key) || firstStepValue(game, step) < step.target) continue;
    game.firstSteps.push(step.key);
    game.bank.flux += step.flux;
    paid.push(step);
  }
  return paid;
}
/* The Scientific Development Programme. See PROGRAMME in data.js. */
const PROGRAMME_PUSH = 1.25;
function freshProgramme(best = 0) {
  return {stage: 0, best, claimed: [], produced: 0, sustain: 0, perfect: 0, sold: 0, reached: {}, start: {produced: 0, techs: 0}};
}
/* The run's stage rewards for one stat, as a multiplier. Read from the
   list of claimed stages every time, so nothing can apply twice. */
function programmeFactor(programme, stat) {
  if (!programme) return 1;
  let factor = 1;
  for (const stage of PROGRAMME) if (stage.reward.stat === stat && programme.claimed.includes(stage.key)) factor *= stage.reward.factor;
  return factor;
}
/* Production now, all floors together, after cooling towers. */
function programmeRate(game) {
  let rate = 0;
  for (const floor of Object.values(game.worlds)) rate += Math.max(0, netOutput(floor));
  return rate;
}
function programmeValue(game, objective) {
  const p = game.programme, floors = Object.values(game.worlds);
  switch (objective.kind) {
    case 'splits': return floors.reduce((sum, f) => sum + f.splitCount, 0);
    case 'produced': return p.produced;
    case 'earned': return game.bank.earned;
    case 'own': return floors.reduce((sum, f) => sum + f.buildings.filter(b => b.type === objective.type).length, 0);
    case 'rate': return programmeRate(game);
    case 'techs': return game.done.length;
    case 'stageProduced': return p.produced - p.start.produced;
    case 'sustain': return p.sustain;
    case 'tower': return floors.reduce((sum, f) => sum + f.buildings.filter(b => isTower(b.type) && reactorsInRange(f, b) > 0 &&
      (f.coolingSupply ?? 1) > 0).length, 0);
    case 'floors': return floors.length;
    case 'lifetime': return game.legacy.past + game.bank.earned;
    case 'stageTechs': return game.done.length - p.start.techs;
  }
  return 0;
}
/* Find an actionable frontier of a technology's prerequisites. */
function programmeResearchStep(state, key, preferred) {
  const status = researchStatus(state, key);
  if (status === 'done') return null;
  if (status !== 'locked') return key;
  let fallback = null;
  for (const requirement of TECH[key].pre) {
    const next = programmeResearchStep(state, requirement, preferred);
    if (!next) continue;
    if (researchStatus(state, next) === preferred) return next;
    fallback ||= next;
  }
  return fallback;
}
function programmeResearchHint(state, target) {
  const slots = researchSlots(state);
  if (!slots) return 'Build a research laboratory in Construct.';
  const busy = state.projects.length >= slots;
  const key = programmeResearchStep(state, target, busy ? 'running' : 'available');
  if (!key) return '';
  const name = TECH[key].name;
  const project = runningProject(state, key);
  if (project) {
    const minutes = Math.max(1, Math.ceil(researchETA(state, key, project.remaining) / 60));
    return name + ' in progress · About ' + minutes + ' min left.';
  }
  if (busy) return 'Start ' + name + ' when a research slot frees up.';
  const short = researchPrice(state, key) - state.bank.flux;
  if (short > 0) return 'Save ' + fluxShort(Math.ceil(short)) + ' more for ' + name + '.';
  return 'Start ' + name + ' in the laboratory.';
}
function programmeHint(game, stage, objective) {
  const main = game.worlds.mainland;
  if (stage === 'commercial') {
    if (objective.kind === 'own') {
      const spec = MACHINES[objective.type];
      if (!done(main, spec.tech)) return programmeResearchHint(main, spec.tech);
      if (!main.buildings.some(b => b.type === spec.needs))
        return 'Build the ' + MACHINES[spec.needs].name.toLowerCase() + ' on ' + siteName(main.world) + ' first.';
      const short = constructionPrice(main, objective.type) - game.bank.flux;
      return short > 0 ? 'Save ' + fluxShort(Math.ceil(short)) + ' more for the reactor.' :
        'Build the ' + spec.name.toLowerCase() + ' on ' + siteName(main.world) + '.';
    }
    if (objective.kind === 'tower') {
      const tower = main.buildings.some(b => isTower(b.type));
      const inRange = main.buildings.some(b => isTower(b.type) && reactorsInRange(main, b));
      const radius = ECONOMY.reactorHeat.coolingRadius;
      if (inRange) return 'Supply electricity to run your cooling tower.';
      return (tower ? 'Move your cooling tower' : 'Place a cooling tower') + ' within ' + radius + ' tiles of a reactor.';
    }
    if (objective.kind === 'rate') {
      const towerObjective = PROGRAMME[game.programme.stage].objectives.find(o => o.kind === 'tower');
      if (programmeValue(game, towerObjective)) return 'Add generation or use cooling to run reactors at higher output.';
    }
  }
  if (stage === 'expansion') {
    if (objective.kind === 'floors') return programmeResearchHint(main, WORLDS.seren.tech);
    if (objective.kind === 'lifetime') {
      if (!main.autoSell) return 'Enable automatic sales in the Flux Exchange.';
      return 'Check the automatic sales estimate in Grid.';
    }
    if (objective.kind === 'stageTechs') {
      const slots = researchSlots(main);
      if (!slots) return 'Build a research laboratory in Construct.';
      if (main.projects.length >= slots) return programmeResearchHint(main, main.projects[0].key);
      return 'Choose any available technology in the laboratory.';
    }
  }
  return '';
}
/* The current stage's objectives with their progress. A peak, once
   reached, stays ticked for the rest of the stage. Live hints are for display. */
function programmeProgress(game, withHints = false) {
  const p = game.programme, stage = PROGRAMME[p.stage];
  if (!stage) return [];
  return stage.objectives.map((objective, i) => {
    const id = stage.key + i, value = programmeValue(game, objective);
    if (objective.scope === 'peak' && value >= objective.target) p.reached[id] = true;
    const done = value >= objective.target || !!p.reached[id];
    const progress = {...objective, value, done};
    if (withHints && !done) {
      const hint = programmeHint(game, stage.key, objective);
      if (hint) progress.hint = hint;
    }
    return progress;
  });
}
function programmeReady(game) {
  const progress = programmeProgress(game);
  return progress.length > 0 && progress.every(o => o.done);
}
/* Completes the current stage, once: the reward, then the next stage. */
function completeStage(game) {
  const p = game.programme, stage = PROGRAMME[p.stage];
  if (!stage || !programmeReady(game) || p.claimed.includes(stage.key)) return null;
  p.claimed.push(stage.key);
  if (stage.reward.flux) game.bank.flux += stage.reward.flux;
  p.stage++;
  p.best = Math.max(p.best, p.stage);
  p.start = {produced: p.produced, techs: game.done.length};
  p.reached = {};
  return stage;
}

/* Experimental ventures. See VENTURES in data.js for the odds and why. */
function freshVentures(random = Math.random) {
  return {seed: Math.floor(random() * 4294967296) >>> 0, counts: {basic: 0, advanced: 0, risky: 0}, active: null, cooldownUntil: 0};
}
/* Flux a second the plant earns from industry, at the average price. */
function ventureIncome(game) {
  let income = 0;
  for (const floor of Object.values(game.worlds)) income += Math.max(0, netOutput(floor)) * ECONOMY.price.base * saleMultiplier(floor);
  return income;
}
/* Flux an hour the plant is earning now from automatic sales (2.8.1): each
   floor's net output less what its production lines are drawing, up to its
   export limit, at the market's average price, less the Flux running fuel
   batches pay. An estimate for waiting times; the market's waves move the
   real figure a few per cent either way. With `at`, a site's id, the same
   as if you were there in person, the share logic unchanged. */
function siteIncome(floor, share, details, events) {
  let lines = 0, fuelFlux = 0;
  for (const b of floor.buildings) {
    if (b.status !== 'running' || b.hold) continue;
    lines += linePower(floor, b);
    if (b.type === 'fuelproc') fuelFlux += FUELS[b.recipe].flux / fuelTime(floor, b.recipe, b);
  }
  // Ring charging consumes spare production ahead of export. Standby
  // is already in netOutput for a ring that has finished energising.
  const ring = floor.buildings.find(isTransport);
  const filling = ring && (!transportCharged(ring) || (ring.ready || 0) < TRANSPORT.jump);
  const spare = netOutput(floor) - lines;
  const charging = filling ? Math.min(transportCharged(ring) ? MACHINES[ring.type].chargeRate :
    transportChargeRate(floor, ring), Math.max(0, spare)) : 0;
  const output = (spare - charging) * share;
  const limit = automaticSaleRate(floor);
  const discount = done(floor, 'selling') ? 1 : ECONOMY.standingOrderPrice;
  const price = ECONOMY.price.base * saleMultiplier(floor) * discount;
  const sold = floor.autoSell ? clamp(output, 0, limit) : 0;
  // A site can have one ring. After its initial charge it fills a small
  // jump reserve. Apply both changes to the sales rate in time order.
  if (events && charging && floor.autoSell) {
    const spec = MACHINES[ring.type];
    let time = 0, previous = sold;
    const change = power => {
      const next = clamp(power * share, 0, limit);
      if (next !== previous) events.push({time, delta: (next - previous) * price * 3600});
      previous = next;
    };
    let steady = spare;
    if (!transportCharged(ring)) {
      time = (spec.charge - ring.charge) / (charging * share);
      steady -= spec.standby;
    }
    const rate = Math.min(spec.chargeRate, Math.max(0, steady));
    change(steady - rate);
    if (rate) {
      time += (TRANSPORT.jump - (ring.ready || 0)) / (rate * share);
      change(steady);
    }
  }
  const fuel = fuelFlux * share, net = sold * price - fuel;
  if (details) Object.assign(details, {share, output, limit, price, sold, fuel: fuel * 3600, income: net * 3600});
  return net;
}
// A steady snapshot, before future sales from reserves or changes in
// weather, batch work or jump charging. All power here uses E per second.
function gridReading(floor) {
  const share = floorShare(floor), gross = totalOutput(floor) * share, flow = {};
  siteIncome(floor, share, flow);
  const capacity = totalCapacity(floor), spare = flow.output - flow.sold;
  const room = Math.max(0, capacity - floor.energy);
  const duration = spare > 0 ? room / spare : spare < 0 ? floor.energy / -spare : null;
  return {gross, use: gross - flow.output, sold: flow.sold, spare, capacity, full: room <= .0001, duration};
}
function fluxIncome(game, at, events) {
  let perSecond = 0;
  for (const id in game.worlds) {
    const floor = game.worlds[id];
    // Passing null means every site runs remotely during a journey.
    const share = at === undefined ? floorShare(floor) : !floor.network || id === at ? 1 : remoteEfficiency(floor.done, floor);
    perSecond += siteIncome(floor, share, null, events);
  }
  return perSecond * 3600;
}
/* "about 37 min at present sales" for a Flux shortfall, or '' when none or
   when sales would never cover it. */
function fluxWaitText(game, need) {
  const short = need - game.bank.flux;
  if (!(short > 0)) return '';
  const exact = fundingClock(game).wait(short) / 60, minutes = Math.ceil(exact);
  if (!Number.isFinite(exact)) return '';
  if (exact < 1) return 'under a minute at present sales';
  return 'about ' + (minutes < 120 ? minutes + ' min' : (minutes / 60).toFixed(1) + ' h') + ' at present sales';
}
/* The road to commercial fusion, in order (2.8.1). */
const FUSION_ROAD = [
  {kind: 'research', key: 'plasma'}, {kind: 'research', key: 'magneticConfinement'}, {kind: 'research', key: 'fusionFuel'},
  {kind: 'research', key: 'superconductors'}, {kind: 'research', key: 'tokamakDesign'}, {kind: 'build', key: 'tokamak'},
  {kind: 'milestone', key: 'sustained'}, {kind: 'milestone', key: 'positive'}, {kind: 'research', key: 'commercialFusion'},
  {kind: 'build', key: 'fusionplant'}];
const FUSION_ROAD_START = 'plasma';
/* Before it (beta): the two new sites and the large and advanced reactors
   that lead to Plasma physics. Shown only once the programme is complete,
   which until now left the tracker with no goal for about three hours. */
const OPENING_ROAD = [
  {kind: 'research', key: 'marine'}, {kind: 'research', key: 'largeReactors'}, {kind: 'research', key: 'highland'},
  {kind: 'research', key: 'advancedReactors'}];
/* After it (beta): teleportation, once a commercial fusion reactor stands,
   so there is still a next goal; a terminal only where its site is open. */
const TELEPORT_ROAD = [
  {kind: 'research', key: 'quantumTransport'}, {kind: 'research', key: 'teleportField'}, {kind: 'research', key: 'transportNetwork'},
  {kind: 'build', key: 'teleporter'}, {kind: 'build', key: 'terminal', at: 'seren'}, {kind: 'build', key: 'terminal', at: 'corran'}];
/* "A", "A and B", "A, B and C". */
const listText = items => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
function roadStepDone(game, step) {
  if (step.kind === 'research') return done(game.worlds.mainland, step.key);
  if (step.kind === 'milestone') return !!game.milestones[step.key];
  // A terminal for a site that is not open yet cannot be built, so it is not the next step.
  if (step.at) return !game.worlds[step.at] || game.worlds[step.at].buildings.some(b => b.type === step.key);
  // Milestones are kept through Legacy, so once both are in hand the tokamak is optional.
  if (step.key === 'tokamak' && game.milestones.sustained && game.milestones.positive) return true;
  return anyFloorHas(game, step.key);
}
/* A shopping list for the next unbuilt machine only. Getting its parts
   ready while researching is optional. No orders or batches are changed. */
function earlyPartsPlan(game) {
  const main = game.worlds.mainland;
  return !done(main, 'plasma') && !runningProject(main, 'plasma');
}
function nextPartsStep(game) {
  if (!done(game.worlds.mainland, 'materialProcessing')) return null;
  const road = anyFloorHas(game, 'fusionplant') ? TELEPORT_ROAD : FUSION_ROAD;
  for (const step of road) if (step.kind === 'build' && !roadStepDone(game, step)) return step;
  return null;
}
// Only include batches already drawing electricity. A processor has
// already taken its inputs when progress is positive, even on another site.
function partsPlan(game, step, bill = constructionParts(game, step.key)) {
  const started = {}, batches = {}, inputs = {}, missing = {}, labBatches = {}, atRisk = [];
  for (const id in game.worlds) for (const b of game.worlds[id].buildings) {
    if (b.status !== 'running' || !(b.progress > 0)) continue;
    if (b.type !== 'fabricator' && b.type !== 'isotope') continue;
    const units = b.type === 'fabricator' ? componentYield(game, b.recipe) : ISOTOPES[b.recipe].units;
    started[b.recipe] = (started[b.recipe] || 0) + units;
  }
  // Modules take precision components as well as isotopes. Work backwards
  // so each component already in stock can cover only one requirement.
  for (const key of ['modules', 'panels', 'precision']) {
    const demand = (bill[key] || 0) + (inputs[key] || 0);
    const short = Math.max(0, demand - game.components[key] - (started[key] || 0));
    const count = batches[key] = Math.ceil(short / componentYield(game, key));
    const recipe = componentInputs(game, key);
    for (const k in recipe) inputs[k] = (inputs[k] || 0) + recipe[k] * count;
  }
  for (const key of ISOTOPE_KEYS) {
    const required = inputs[key] || 0;
    missing[key] = Math.max(0, required - game.materials[key] - (started[key] || 0));
    labBatches[key] = Math.ceil(missing[key] / ISOTOPES[key].units);
    const order = game.isotopeOrders.items[key];
    if (order.on && order.reserve < required) atRisk.push(key);
  }
  return {bill, batches, missing, labBatches, atRisk, ready: hasParts(game.worlds.mainland, bill)};
}
/* Optional finite orders for the next build. An order is a fixed number
   of batches, not a reservation. The counter includes the batch in hand,
   even if a different recipe is scheduled after it. A paused machine,
   a single batch and an existing queue belong to the player. */
function partsOrders(game, step, plan, idleOnly = false) {
  const lines = [], orders = [], booked = freshComponents(), pending = new Set();
  for (const site in game.worlds) {
    const floor = game.worlds[site];
    for (const b of floor.buildings) {
      if (b.type !== 'fabricator') continue;
      if (b.status === 'paused') {
        if (b.batchesLeft) pending.add(b.next || b.recipe);
        continue;
      }
      if (b.status === 'running') {
        if (b.batchesLeft || !b.repeat) {
          // The bill already credits every started batch once.
          booked[b.batchesLeft && b.next || b.recipe] += (b.batchesLeft || 1) - (b.progress > 0 ? 1 : 0);
          continue;
        }
        if (b.next) { pending.add(b.next); continue; }
      }
      // Advance orders use idle processors only. Leave every repeating line alone.
      if (idleOnly && b.status !== 'idle') { pending.add(b.recipe); continue; }
      // A paid batch must finish before this line can start new work.
      const delay = b.progress > 0 ? (componentBatchEnergy(b.recipe) - b.progress) / productionRate(game, COMPONENTS[b.recipe]) : 0;
      lines.push({site, b, share: floorShare(floor), delay});
    }
  }
  const work = {};
  for (const key of COMPONENT_KEYS) work[key] = Math.max(0, plan.batches[key] - booked[key]);
  for (const key of COMPONENT_KEYS) {
    const count = work[key];
    const matching = lines.filter(({b}) => b.status === 'running' && b.recipe === key);
    // Unneeded modules can consume the precision required by the build.
    // Offer to finish the last ones even if the parts are already ready.
    if (!count && !(key === 'modules' && matching.length && plan.bill.precision)) continue;
    if (pending.has(key)) continue;
    // Never tie up the last available line waiting for precision that
    // nobody is making. The player can place the precision order first.
    if (count && key === 'modules' && work.precision) continue;
    const spare = lines.filter(({b}) => b.status === 'idle' || b.recipe !== key && !work[b.recipe]);
    // If every free line needs the very part it should be supplying,
    // let the player redirect one repeater. Finish any paid module first.
    if (key === 'precision' && !matching.length && !spare.length) {
      const modules = lines.filter(({b}) => b.recipe === 'modules');
      const source = modules.find(({b}) => !b.progress) || modules[0];
      if (source) spare.push(source);
    }
    const duration = productionTime(game, COMPONENTS[key]);
    const finish = (line, count) => (line.delay + count * duration) / line.share;
    spare.sort((a, b) => Number(a.b.status !== 'idle') - Number(b.b.status !== 'idle') || finish(a, 1) - finish(b, 1));
    // For an advance order, release the module slot while precision is
    // missing. Both idle lines can finish its inputs before modules start.
    const remaining = COMPONENT_KEYS.filter(k => work[k] && !(idleOnly && k === 'modules' && work.precision)).length;
    // Leave a line for each other missing component where possible.
    // Even one new batch can finish sooner on an idle line. Only redirect
    // another recipe when the order outnumbers its matching processors.
    const idle = matching.some(line => line.delay) ? spare.filter(({b}) => b.status === 'idle').length : 0;
    const room = Math.max(count - matching.length, Math.min(count, idle));
    const extras = room > 0 ? Math.min(room, Math.max(matching.length ? 0 : 1, spare.length - remaining + 1)) : 0;
    const chosen = matching.concat(spare.slice(0, extras));
    if (!chosen.length) continue;
    // Compare completion times including the rest of each paid recipe.
    const jobs = chosen.map(({site, b}) => ({site, id: b.id, recipe: b.recipe, active: b.status === 'running',
      begun: b.progress > 0, count: 0}));
    for (let n = 0; n < count; n++) {
      let best = 0;
      for (let i = 1; i < jobs.length; i++)
        if (finish(chosen[i], jobs[i].count + 1) < finish(chosen[best], jobs[best].count + 1)) best = i;
      jobs[best].count++;
    }
    const changes = jobs.filter(job => job.count || job.active && job.recipe === key);
    const token = [step.key, step.at || '', key, ...changes.map(j =>
      [j.site, j.id, j.recipe, +j.active, +j.begun, j.count].join('.'))].join('-');
    orders.push({key, count, jobs: changes, token});
  }
  return {booked, pending, orders, work};
}
// Use spare production time while saving or researching. Count both bills
// together so a component can never satisfy two buildings at once. No new
// stock is reserved. The orders are ordinary finite batches in the save.
function buildAhead(game, first = nextPartsStep(game)) {
  if (!first || earlyPartsPlan(game)) return null;
  const current = constructionParts(game, first.key);
  if (!hasParts(game.worlds.mainland, current)) return null;
  const road = FUSION_ROAD.concat(TELEPORT_ROAD);
  const second = road.slice(road.indexOf(first) + 1).find(s => s.kind === 'build' && !roadStepDone(game, s));
  if (!second) return null;
  const next = constructionParts(game, second.key), combined = {}, spare = {};
  for (const key of COMPONENT_KEYS) {
    const keep = current[key] || 0;
    spare[key] = game.components[key] - keep;
    if (keep || next[key]) combined[key] = keep + (next[key] || 0);
  }
  const plan = partsPlan(game, second, combined);
  const schedule = partsOrders(game, second, plan, true);
  // Queued precision is not on the shelf. Do not let an early module order
  // start with the precision the player needs for the first construction.
  const required = (next.precision || 0) + Math.max(plan.batches.modules, schedule.booked.modules) *
    componentInputs(game, 'modules').precision;
  const waiting = !!schedule.work.modules && spare.precision < required;
  const prefix = 'ahead-' + first.key + '-' + (first.at || '') + '-';
  schedule.orders = schedule.orders.filter(o => o.count && !(waiting && o.key === 'modules'));
  for (const o of schedule.orders) {
    o.token = prefix + o.token;
    // These lines are idle, so only the longest parallel assignment counts.
    const duration = productionTime(game, COMPONENTS[o.key]);
    o.seconds = Math.ceil(Math.max(...o.jobs.map(j => j.count * duration / floorShare(game.worlds[j.site]))));
  }
  return {second, next, spare, plan, schedule, waiting};
}
function placePartsOrder(game, token) {
  const step = nextPartsStep(game);
  if (!step || typeof token !== 'string') return false;
  const plan = token.startsWith('ahead-') ? buildAhead(game, step)?.schedule : partsOrders(game, step, partsPlan(game, step));
  const order = plan?.orders.find(item => item.token === token);
  if (!order || order.jobs.some(job => job.count + Number(job.begun) > COMPONENT_RUN_MAX)) return false;
  for (const job of order.jobs) {
    const floor = game.worlds[job.site], b = floor.buildings.find(item => item.id === job.id);
    if (!job.count && !job.begun) { stopComponent(floor, b); continue; }
    if (!job.active) startComponent(b, order.key);
    else if (job.count && b.recipe !== order.key) selectComponent(b, order.key);
    b.repeat = false;
    b.batchesLeft = job.count + Number(job.begun);
  }
  return true;
}
// Fixed orders use the same energy and stock whichever processor runs
// them. Only the batches after the one in hand can move to a free line.
// A quote assumes the present site shares and sustained power output.
function workshopPlan(game, trialSite = '') {
  const demand = {}, idle = [], runs = [], power = {};
  let labHold = null, lineHold = null;
  for (const site in game.worlds) {
    const floor = game.worlds[site], share = floorShare(floor);
    power[site] = netOutput(floor);
    // Quote a possible new, empty line without creating a machine or
    // reserving an ID. Only shareWork can commit a real assignment.
    if (site === trialSite) idle.push({site, id: floor.nextId, share});
    for (const b of floor.buildings) {
      if (b.type === 'fabricator' && b.status === 'idle') idle.push({site, id: b.id, share});
      if (b.status !== 'running') continue;
      let draw = linePower(floor, b);
      if (b.type === 'isotope' && !labHold) {
        const reason = isotopeHold(floor, b) || (b.supply === 0 && floor.energy <= 0 ? 'power' : '');
        if (reason) labHold = {site, id: b.id, key: b.recipe, reason};
      }
      if (b.type === 'fabricator') {
        const key = b.next || b.recipe, paid = b.progress > 0;
        const count = (b.batchesLeft || 1) - Number(paid);
        const recipe = COMPONENTS[key], inputs = componentInputs(game, key);
        for (const k in inputs) demand[k] = b.repeat ? Infinity : (demand[k] || 0) + count * inputs[k];
        if (b.next) draw = Math.max(draw, productionRate(floor, recipe));
        if (b.batchesLeft) {
          const first = (componentBatchEnergy(b.recipe) - b.progress) / productionRate(floor, COMPONENTS[b.recipe]);
          const duration = productionTime(floor, recipe);
          const seconds = (first + (b.batchesLeft - 1) * duration) / share;
          runs.push({site, id: b.id, key, b, seconds, duration, share});
        }
        const issue = processorIssue(floor, b);
        if (issue && !lineHold && (b.batchesLeft || paid)) lineHold = {site, id: b.id, key: b.recipe, reason: issue};
      }
      power[site] -= draw;
    }
  }
  // A held lab can itself be the reason a processor is short of inputs.
  // Do not promise a finish if the stock is still being made or sold.
  let offer = null, seconds = 0;
  for (const run of runs) {
    const {site, id, key, b, duration, share} = run;
    const inputs = componentInputs(game, key);
    const supplied = Object.keys(inputs).every(k => inputStock(game, k)[k] >= demand[k] &&
      (!game.isotopeOrders.items[k]?.on || game.isotopeOrders.items[k].reserve >= demand[k]));
    if (!supplied || power[site] < 0) { seconds = Infinity; continue; }
    seconds = Math.max(seconds, run.seconds);
    if (b.next || b.repeat || b.batchesLeft < 2 || !idle.length) continue;
    const free = {...power}, rate = productionRate(game, COMPONENTS[key]);
    const jobs = [];
    for (const line of idle) {
      if (free[line.site] < rate) continue;
      free[line.site] -= rate;
      jobs.push({...line, count: 0, seconds: 0});
    }
    // Keep one batch even if the order was placed between ticks. Put
    // each further batch on the line that could complete it soonest.
    let own = run.seconds - (b.batchesLeft - 1) * duration / share;
    for (let n = 1; n < b.batchesLeft; n++) {
      let next = own + duration / share, best;
      for (const job of jobs) {
        const end = (job.count + 1) * duration / job.share;
        if (end < next) { best = job; next = end; }
      }
      if (best) { best.count++; best.seconds = next; }
      else own = next;
    }
    const moved = jobs.filter(j => j.count);
    if (!moved.length) continue;
    const before = Math.ceil(run.seconds), after = Math.ceil(Math.max(own, ...moved.map(j => j.seconds)));
    if (before <= after || offer && before - after <= offer.before - offer.after) continue;
    const token = [site, id, key, b.batchesLeft, ...moved.map(j => [j.site, j.id, j.count].join('.'))].join('-');
    offer = {site, id, key, before, after, jobs: moved, token};
  }
  return {offer, hold: labHold || lineHold, seconds: Math.ceil(seconds)};
}
// A fully booked order can hide the comparison for new batches. Only
// suggest expansion when a new line can actually take unopened batches and
// the next purchase would still be funded before that order finishes.
// Estimates assume steady production, exports and the current site shares.
function workshopExpansion(game, plan = workshopPlan(game)) {
  if (plan.offer || plan.hold || !plan.seconds || !Number.isFinite(plan.seconds) || game.network.journey) return null;
  const target = fluxTarget(game);
  if (!target) return null;
  const clock = fundingClock(game);
  let best = null;
  for (const [site, floor] of Object.entries(game.worlds)) {
    const price = constructionPrice(floor, 'fabricator');
    if (price > game.bank.flux || constructionBlocker(floor, 'fabricator')) continue;
    const {offer} = workshopPlan(game, site);
    if (!offer || !offer.jobs.some(job => job.site === site && job.id === floor.nextId)) continue;
    const funded = clock.wait(target.cost + price - game.bank.flux);
    if (funded > offer.after || best && best.before - best.after >= offer.before - offer.after) continue;
    best = {site, price, key: offer.key, before: offer.before, after: offer.after,
      token: site + '-' + price + '-' + offer.token};
  }
  return best;
}
function shareWork(game, token) {
  // Recheck stock, output and line identities together before any edits.
  const offer = workshopPlan(game).offer;
  if (!offer || offer.token !== token) return false;
  const source = game.worlds[offer.site].buildings.find(b => b.id === offer.id);
  for (const job of offer.jobs) {
    const b = game.worlds[job.site].buildings.find(item => item.id === job.id);
    startComponent(b, offer.key);
    b.repeat = false;
    b.batchesLeft = job.count;
    source.batchesLeft -= job.count;
  }
  return true;
}
/* Compare the same new batches on the installed processors and with one
   more. Place longer jobs first on the line that would finish each soonest.
   This is a workload comparison at full power with inputs ready, not an ETA.
   No queue, stock, machine setting or order changes. */
function processorOptions(game, plan) {
  const jobs = COMPONENT_KEYS.filter(k => plan.batches[k]).map(k => ({
    count: plan.batches[k], seconds: productionTime(game, COMPONENTS[k])
  })).sort((a, b) => b.seconds - a.seconds);
  if (!jobs.length) return null;
  const shares = [];
  let spare = null, inspect = null;
  for (const id in game.worlds) {
    const floor = game.worlds[id], share = floorShare(floor);
    for (const b of floor.buildings) {
      if (b.type !== 'fabricator') continue;
      shares.push(share);
      const kind = processorIssue(floor, b);
      if (kind && (!inspect || kind === 'idle' && inspect.kind !== 'idle'))
        inspect = {kind, id: b.id, site: id};
    }
    if (!spare || share > spare.share) {
      const price = constructionPrice(floor, 'fabricator');
      if (price <= game.bank.flux && !constructionBlocker(floor, 'fabricator') && processorSupply(floor))
        spare = {kind: 'preview', price, share, site: id};
    }
  }
  function split() {
    if (!shares.length) return null;
    const times = shares.map(() => 0);
    for (const job of jobs) for (let n = 0; n < job.count; n++) {
      let first = 0, finish = Infinity;
      for (let i = 0; i < shares.length; i++) {
        const end = times[i] + job.seconds / shares[i];
        if (end < finish) { first = i; finish = end; }
      }
      times[first] = finish;
    }
    return Math.ceil(Math.max(...times));
  }
  const result = {count: shares.length, seconds: split(), kind: ''};
  if (inspect) return Object.assign(result, inspect);
  if (spare) {
    shares.push(spare.share);
    const withExtra = split();
    if (result.seconds === null || withExtra < result.seconds) Object.assign(result, spare, {withExtra});
  }
  return result;
}
function linePower(floor, b) {
  if (b.type === 'isotope') return productionRate(floor, ISOTOPES[b.recipe]);
  if (b.type === 'fabricator') return productionRate(floor, COMPONENTS[b.recipe]);
  return b.type === 'fuelproc' ? fuelRate(floor, b.recipe, b) : 0;
}
function processorSupply(floor) {
  if (floor.energy > 0) return true;
  // Existing lines draw before a newly placed processor can start.
  let used = 0;
  for (const b of floor.buildings) if (b.status === 'running' && !b.hold) used += linePower(floor, b);
  return netOutput(floor) > used;
}
function processorIssue(floor, b) {
  if (b.status !== 'running') return b.status;
  if (fabricatorHold(floor, b)) return 'inputs';
  return b.supply === 0 && (b.progress > 0 || floor.energy <= 0) ? 'power' : '';
}
// Use the same route as NEXT. An experiment or a project already running
// costs nothing more. Look ahead to the next unpaid step on that route.
function goalRoad(game) {
  const main = game.worlds.mainland;
  return anyFloorHas(game, 'fusionplant') ? TELEPORT_ROAD :
    TECH[FUSION_ROAD_START].pre.every(key => done(main, key)) ? FUSION_ROAD :
    game.programme.stage >= PROGRAMME.length ? OPENING_ROAD : null;
}
function fluxTarget(game) {
  const road = goalRoad(game);
  if (!road) return null;
  for (const step of road) {
    if (step.kind === 'milestone' || roadStepDone(game, step)) continue;
    const {key, kind, at} = step;
    if (kind === 'research' && runningProject(game.worlds.mainland, key)) continue;
    const cost = kind === 'research' ? researchPrice(game, key) : constructionPrice(game, key);
    const name = kind === 'research' ? TECH[key].name : MACHINES[key].name + (at ? ' on ' + siteName(at) : '');
    return {key, kind, at, name, cost};
  }
  return null;
}
// Time to cover just the bill, with a temporary rate for the journey.
// Reaching the goal during a trip does not require waiting for arrival.
function fundingSeconds(short, after, seconds = 0, during = 0) {
  if (short <= 0) return 0;
  if (during > 0 && short * 3600 <= seconds * during) return short * 3600 / during;
  return after > 0 ? seconds + (short * 3600 - seconds * during) / after : Infinity;
}
// Forecast sales at the current operating settings. A journey still
// uses its own rate, with any ring progress rechecked on arrival.
function fundingClock(game, at) {
  const events = [], rate = fluxIncome(game, at, events);
  events.sort((a, b) => a.time - b.time);
  function wait(short, extra = 0) {
    let current = rate + extra, elapsed = 0;
    for (const event of events) {
      const span = event.time - elapsed;
      const seconds = fundingSeconds(short, current);
      if (seconds <= span) return elapsed + seconds;
      short -= span * current / 3600;
      elapsed = event.time;
      current += event.delta;
    }
    return elapsed + fundingSeconds(short, current);
  }
  return {rate, wait};
}
function partsFunding(game) {
  const target = fluxTarget(game);
  if (!target) return null;
  const short = target.cost - game.bank.flux, trip = game.network.journey;
  const seconds = trip ? fundingSeconds(short, fluxIncome(game, trip.to), trip.left, fluxIncome(game, null)) :
    fundingClock(game).wait(short);
  return {target, seconds};
}
// A local search on the sheltered floor only. Outside, today's safe setting
// can overheat when a heatwave arrives. Use the actual heat and tower rules.
function coolingOpportunity(floor) {
  const h = ECONOMY.reactorHeat;
  if (floor.world !== 'mainland' || !floor.autoSell || !done(floor, 'selling') ||
      (floor.coolingSupply ?? 1) < 1 || !floor.buildings.some(b => isTower(b.type))) return null;
  const entry = {};
  siteIncome(floor, floorShare(floor), entry);
  if (entry.output <= 0 || entry.sold >= entry.limit) return null;
  const map = occupied(floor.buildings);
  const towers = floor.buildings.filter(b => isTower(b.type));
  const demand = coolingDemand(floor);
  let best = null;
  for (const b of floor.buildings) {
    if (!isReactor(b.type) || b.auto || b.shutdown || b.heat >= h.hot) continue;
    const original = reactorCooling(floor, b), oldHeat = reactorTargetHeat(floor, b);
    if (original >= h.maxCooling || oldHeat > h.hot) continue;
    const trial = {...b}, before = machineOutput(floor, b), settings = new Map();
    const layout = {...floor, buildings: floor.buildings.map(item => item === b ? trial : item)};
    const radius = h.coolingRadius;
    for (let dx = -radius; dx <= radius; dx++) for (let dy = -radius; dy <= radius; dy++) {
      trial.x = b.x + dx; trial.y = b.y + dy;
      if ((!dx && !dy) || validRelocation(b, trial.x, trial.y, map)) continue;
      const cooling = reactorCooling(floor, trial);
      if (cooling <= original) continue;
      // Different footprints can share the same thermal limit.
      if (!settings.has(cooling)) {
        let pick = null;
        for (const mode in ECONOMY.reactorModes) {
          setReactorMode(trial, mode);
          for (let p = h.maxPower; p >= h.minPower - 1e-9; p -= h.powerStep) {
            setReactorPower(trial, p);
            const heat = reactorTargetHeat(floor, trial);
            if (heat > h.hot) continue;
            const output = machineOutput(floor, trial);
            if (!pick || output > pick.output) pick = {mode, power: trial.power, heat, output};
            break;
          }
        }
        settings.set(cooling, pick);
      }
      const pick = settings.get(cooling);
      // If these settings already work, moving the reactor is unnecessary.
      if (!pick || reactorTargetHeat(floor, {...b, mode: pick.mode, power: pick.power}) <= h.hot) continue;
      const draw = coolingDemand(layout) - demand;
      const added = (pick.output - before - draw) * entry.share;
      const extra = Math.min(entry.limit - entry.sold, added) * entry.price * 3600;
      const distance = dx * dx + dy * dy;
      if (extra <= 0 || best && (extra < best.extra || extra === best.extra && distance >= best.distance)) continue;
      best = {...pick, extra, distance, cooling, original, oldHeat, id: b.id, type: b.type,
        x: trial.x, y: trial.y, fromX: b.x, fromY: b.y, oldMode: b.mode, oldPower: b.power,
        towers: towers.filter(t => towerReaches(t, trial)).map(t => t.id)};
    }
  }
  return best;
}
function sameCoolingPlan(a, b) {
  return !!a && !!b && a.id === b.id && a.type === b.type && a.fromX === b.fromX && a.fromY === b.fromY &&
    a.oldMode === b.oldMode && a.oldPower === b.oldPower && a.x === b.x && a.y === b.y &&
    a.mode === b.mode && a.power === b.power && a.cooling === b.cooling && a.heat === b.heat &&
    a.original === b.original && a.oldHeat === b.oldHeat && a.towers?.length === b.towers.length &&
    b.towers.every(id => a.towers.includes(id));
}
function applyCoolingPlan(floor, offer) {
  const plan = coolingOpportunity(floor);
  if (!sameCoolingPlan(offer, plan)) return false;
  const b = floor.buildings.find(item => item.id === plan.id);
  if (!relocateBuilding(b, plan.x, plan.y, occupied(floor.buildings))) return false;
  setReactorMode(b, plan.mode);
  setReactorPower(b, plan.power);
  return true;
}
// Isolate the effect of the grid contracts already included in each
// site's price. Only quote a further contract that research can reach now.
function gridContracts(state) {
  let factor = 1, next = null;
  for (const key of GRID_CONTRACTS) {
    const tech = TECH[key], status = researchStatus(state, key);
    if (status === 'done') factor *= tech.boost.sales;
    else if (status !== 'locked' && (!next || (status === 'running' && !next.running)))
      next = {key, running: status === 'running', cost: researchPrice(state, key), factor: tech.boost.sales};
  }
  return {factor, next};
}
// Estimate each choice independently at current output and average prices.
// Comparing a machine never changes its level, spends stock or starts travel.
function fluxPlan(game) {
  const target = fluxTarget(game), bank = game.bank.flux, n = game.network;
  const short = target ? Math.max(0, target.cost - bank) : 0;
  const clock = fundingClock(game), now = clock.rate, transit = fluxIncome(game, null), trip = n.journey;
  const eta = trip ? fundingSeconds(short, fluxIncome(game, trip.to), trip.left, transit) : clock.wait(short);
  const sites = [];
  for (const id in game.worlds) {
    const floor = game.worlds[id], entry = {id, here: presentAt(n, id), selling: floor.autoSell};
    siteIncome(floor, floorShare(floor), entry);
    sites.push(entry);
    if (!short || trip) continue;
    // The game decides if a jump is possible, including the departure ring's store.
    if (!entry.here) {
      const instant = !travelBlocker(game, id);
      const travelTime = instant ? 0 : journeySeconds(n.location, id);
      const route = fundingClock(game, id), rate = route.rate;
      const time = travelTime ? fundingSeconds(short, rate, travelTime, transit) : route.wait(short);
      entry.route = {instant, travelTime, rate, time, gain: time < eta ? eta - time : 0};
    }
    const offer = (b, upgrade, extra) => {
      const cost = upgrade?.cost || 0;
      if (!(extra > 0) || cost > bank) return;
      const time = clock.wait(short + cost, extra);
      if (time >= (entry.offer?.time ?? eta)) return;
      entry.offer = {id: b.id, type: b.type, level: b.level, name: upgrade?.name || 'Resume automatic sales',
        cost, extra, time, gain: eta - time};
    };
    for (const b of floor.buildings) {
      if (!floor.autoSell) {
        if (b.type === 'exchange') offer(b, null, clamp(entry.output, 0, entry.limit) * entry.price * 3600);
        continue;
      }
      const up = upgradeInfo(floor, b);
      if (!up || up.cost > bank || (up.tech && !done(floor, up.tech))) continue;
      if (up.sale) offer(b, up, entry.sold * entry.price * (up.sale - 1) * 3600);
      if (!up.rate || entry.sold >= entry.limit) continue;
      const gain = machineOutput(floor, {...b, level: b.level + 1}) - machineOutput(floor, b);
      const sold = clamp(entry.output + gain * entry.share, 0, entry.limit);
      offer(b, up, (sold - entry.sold) * entry.price * 3600);
    }
  }
  const cooling = short && !trip ? coolingOpportunity(game.worlds.mainland) : null;
  if (cooling) {
    cooling.time = clock.wait(short, cooling.extra);
    cooling.gain = cooling.time < eta ? eta - cooling.time : 0;
  }
  return {target, bank, short, now, eta, sites, cooling};
}
/* The next thing to work towards, as {name, need: [{text, ok}], meanwhile:
   [text]}: on the road to Plasma physics once the programme is complete,
   on the road to commercial fusion once Plasma physics can be researched,
   and on the road to teleportation once a commercial reactor stands. null
   before the programme is complete, and once every terminal stands. Read
   at most once a second by the interface. */
function fusionGoal(game) {
  const main = game.worlds.mainland;
  const road = goalRoad(game);
  if (!road) return null;
  for (let i = 0; i < road.length; i++) {
    const step = road[i];
    if (roadStepDone(game, step)) continue;
    const need = [];
    let flux = 0, name;
    if (step.kind === 'research') {
      const tech = TECH[step.key], project = runningProject(main, step.key);
      name = tech.name; flux = project ? 0 : researchPrice(main, step.key);
      // Up to two missing technologies a line each; more in one line, so a
      // step such as Advanced reactor design does not fill the screen.
      const missing = tech.pre.filter(key => !done(main, key)).map(key => TECH[key].name);
      if (missing.length > 2) need.push({text: 'Research first: ' + listText(missing), ok: false});
      else for (const text of missing) need.push({text: 'Research ' + text, ok: false});
      if (project) need.push({text: 'Researching, ' + Math.floor((1 - project.remaining / tech.time) * 100) + '% done, about ' +
        Math.max(1, Math.ceil(researchETA(main, step.key, project.remaining) / 60)) + ' min left', ok: false});
    } else if (step.kind === 'build') {
      const spec = MACHINES[step.key];
      name = spec.name + (step.at ? ' on ' + siteName(step.at) : ''); flux = constructionPrice(game, step.key);
      if (!done(main, spec.tech)) need.push({text: 'Research ' + TECH[spec.tech].name, ok: false});
      for (const key of spec.milestones || []) need.push({text: FUSION_MILESTONES[key].name + ' milestone', ok: !!game.milestones[key]});
      const parts = constructionParts(game, step.key);
      for (const key in parts || {}) need.push({text: Math.min(game.components[key], parts[key]) + ' of ' + parts[key] + ' ' + COMPONENTS[key].name.toLowerCase(), ok: game.components[key] >= parts[key]});
      // Where it can do what it is for, before the Flux and parts are spent.
      const advice = spec.fusion ? fusionSiteAdvice(game, step.key) : '';
      if (advice) need.push({text: advice, ok: false});
    } else {
      const m = FUSION_MILESTONES[step.key];
      name = m.name + ' milestone';
      need.push({text: (step.key === 'sustained' ? 'Hold a stable, fully fuelled plasma for ' : 'Run the tokamak above nought net for ') + formatSeconds(m.seconds), ok: false});
      // No setting can do it where the tokamak stands: say so, and what helps.
      if (step.key === 'positive') for (const id in game.worlds) {
        const b = game.worlds[id].buildings.find(isTokamak);
        const advice = b && netPositiveAdvice(game.worlds[id], b);
        if (advice) { need.push({text: advice, ok: false}); break; }
      }
    }
    partsAhead(game, road, i, need);
    if (flux) {
      const wait = fluxWaitText(game, flux);
      need.push({text: fluxShort(Math.min(game.bank.flux, flux)) + ' of ' + fluxShort(flux) + ' Flux' + (wait ? ', ' + wait : ''), ok: game.bank.flux >= flux});
    }
    return {name, need, meanwhile: fusionMeanwhile(game)};
  }
  return null;
}
/* The parts of the machines further along the road whose technology can
   already be researched, or waits only on research that is running, so they
   are made while the research runs rather than waited for after it (beta: the
   wait for a teleporter's parts was about two and a half hours of play). A
   step that builds a machine keeps its own parts out of the count. */
function partsAhead(game, road, from, need) {
  const own = road[from].kind === 'build' ? constructionParts(game, road[from].key) || {} : {};
  const total = {}, count = {};
  let any = false;
  for (let j = from + 1; j < road.length; j++) {
    const step = road[j], spec = MACHINES[step.key];
    if (step.kind !== 'build' || !spec.parts || roadStepDone(game, step) || !researchInSight(game.worlds.mainland, spec.tech)) continue;
    const parts = constructionParts(game, step.key);
    for (const key in parts) total[key] = (total[key] || 0) + parts[key];
    count[step.key] = (count[step.key] || 0) + 1; any = true;
  }
  if (!any) return;
  // By short name: "the fusion reactor", "the teleporter and two terminals".
  const label = listText(Object.keys(count).map(key => {
    const name = MACHINES[key].tag.toLowerCase();
    return count[key] > 1 ? (count[key] === 2 ? 'two ' : count[key] + ' ') + name + 's' : 'the ' + name;
  }));
  for (const key in total) {
    const have = Math.max(0, game.components[key] - (own[key] || 0));
    need.push({text: Math.min(have, total[key]) + ' of ' + total[key] + ' ' + COMPONENTS[key].name.toLowerCase() + ' for ' + label, ok: have >= total[key]});
  }
}
/* Whether every technology a technology needs is done or being researched. */
const researchInSight = (state, key) => TECH[key].pre.every(p => ['done', 'running'].includes(researchStatus(state, p)));
/* A fusion machine not yet built, to ask what it could do on each floor
   (beta): no upgrades, and the plant's fusion experiment results. */
const unbuiltScratch = {};
function unbuiltFusion(game, type) {
  const b = unbuiltScratch[type] || (unbuiltScratch[type] = {type, mods: {}});
  for (const key in PLASMA_UPGRADES[type]) b.mods[key] = false;
  b.science = game.fusionExperiments?.levels;
  return b;
}
/* Which floor to build a fusion machine on, said before it is paid for
   (beta). The experimental tokamak: the floors where, with no upgrades, a
   stable setting nets above nought, as the Net positive milestone needs, or
   if none can, the upgrade that would let one (until now netPositiveAdvice
   said so only once the tokamak stood, after its Flux and modules were
   spent). The commercial reactor: the floor where its best setting earns
   most, which on a finished plant is about twice the others. '' when there
   is nothing to choose. Worked out again only when what it reads changes. */
let siteAdviceKey = '', siteAdviceText = '';
function fusionSiteAdvice(game, type) {
  // Nuclear perks change commercial gross output independently of the floor.
  let key = type + '|' + nuclearFactor(game, type);
  // To three places, so a cooling loop's slow wear does not make it work everything out again every second.
  for (const id in game.worlds) key += '|' + id + ':' + technologyFactor(game.worlds[id], 'output').toFixed(3) + ':' + saleMultiplier(game.worlds[id]).toFixed(3);
  key += '|' + JSON.stringify(game.fusionExperiments?.levels || null);
  if (key !== siteAdviceKey) {
    siteAdviceKey = key;
    siteAdviceText = type === 'tokamak' ? tokamakSiteText(game) : fusionPlantSiteText(game);
  }
  return siteAdviceText;
}
function tokamakSiteText(game) {
  const b = unbuiltFusion(game, 'tokamak'), ids = Object.keys(game.worlds);
  const nets = fit => { if (fit) b.mods[fit] = true; const where = ids.filter(id => tokamakBestNet(game.worlds[id], b) > 0); if (fit) b.mods[fit] = false; return where; };
  const good = nets();
  if (good.length === ids.length) return '';
  if (good.length) return 'Build it on ' + listText(good.map(siteName)) + ': only there can it net above nought as built, which Net positive needs';
  const none = 'As built it cannot net above nought on any floor, which Net positive needs: ';
  const ups = Object.keys(PLASMA_UPGRADES.tokamak).filter(key => { const up = PLASMA_UPGRADES.tokamak[key]; return up.field !== 'fuel' && !up.fuel; });
  for (const key of ups) {
    const where = nets(key);
    if (where.length) return none + 'fit ' + PLASMA_UPGRADES.tokamak[key].name + ' once it stands' +
      (where.length < ids.length ? ', and build it on ' + listText(where.map(siteName)) : '');
  }
  return none + 'fit ' + listText(ups.map(key => PLASMA_UPGRADES.tokamak[key].name)) + ' once it stands' +
    (game.worlds.seren ? ', or build Dogger Park\'s seawater cooling loops and build it there' : '');
}
function fusionPlantSiteText(game) {
  const b = unbuiltFusion(game, 'fusionplant');
  let best = '', first = 0, second = 0;
  for (const id in game.worlds) {
    const floor = game.worlds[id], value = Math.max(0, tokamakBestNet(floor, b)) * ECONOMY.price.base * saleMultiplier(floor) * 3600;
    if (value > first) { second = first; first = value; best = id; } else if (value > second) second = value;
  }
  if (!best || Object.keys(game.worlds).length < 2) return '';
  return 'Earns most on ' + siteName(best) + (best === 'seren' && game.worlds.seren.buildings.some(x => x.type === 'intake') ? ', whose cooling loops lift fusion' : '') +
    ': about ' + fluxShort(first) + ' an hour at best, against ' + fluxShort(second) + ' elsewhere, before fuel';
}
/* ϟ12.3M, to a tenth of a million, or whole Flux below a million. */
const fluxShort = n => 'ϟ' + (n >= 1e6 ? (Math.floor(n / 1e5) / 10).toFixed(1).replace(/\.0$/, '') + 'M' : Math.floor(n).toLocaleString('en-US'));
const anyFloorHas = (game, type) => { for (const id in game.worlds) if (game.worlds[id].buildings.some(b => b.type === type)) return true; return false; };
const formatSeconds = seconds => seconds % 60 ? seconds + ' s' : seconds / 60 + ' min';
/* Up to two optional things worth doing while waiting, from the existing
   rules: the fusion experiment programme, Advanced tritium processing, and
   an Advanced reactor enhancement worth at least 50 E/s on a floor that can
   sell it. */
function fusionMeanwhile(game) {
  const also = [], ex = game.fusionExperiments, main = game.worlds.mainland;
  if (fusionExperimentsOpen(main) && nextFusionExperiment(ex) && anyFloorHas(game, 'tokamak')) also.push(ex.line ? 'Fusion experiment: ' + FUSION_EXPERIMENTS[ex.line].name + ', level ' +
    (ex.levels[ex.line] + 1) + ', ' + Math.floor(ex.progress[ex.line] / FUSION_EXPERIMENT_WORK * 100) + '%' : 'Choose a fusion experiment on the tokamak');
  // More tritium: another processor where a fission reactor runs and a slot
  // is free first, since it makes 15 g an hour for less Flux than Advanced
  // tritium processing adds 6 (2.8.2); the fitting once no slot is left.
  let more = '';
  if (anyFloorHas(game, 'fuelproc')) for (const id in game.worlds) {
    const floor = game.worlds[id];
    if (reactorRunning(floor) && constructionBlocker(floor, 'fuelproc') === '') {
      more = 'Another fuel processor on ' + WORLDS[id].name + ', +' + Math.round(FUELS.tritium.units * 36000 / fuelTime(floor, 'tritium')) / 10 +
        ' g an hour of tritium for ' + fluxShort(MACHINES.fuelproc.cost);
      break;
    }
  }
  if (!more) outer: for (const id in game.worlds) for (const b of game.worlds[id].buildings)
    if (b.type === 'fuelproc' && b.recipe === 'tritium' && !b.advanced && !/^Requires/.test(advancedTritiumBlocker(game.worlds[id], b))) { more = ADVANCED_TRITIUM.name + ' on ' + WORLDS[id].name; break outer; }
  if (more) also.push(more);
  for (const id in game.worlds) {
    const floor = game.worlds[id];
    for (const b of floor.buildings) {
      if (!isReactor(b.type) || b.enhanced || /^Requires/.test(fittingBlocker(floor, b, 'enhancement'))) continue;
      const gain = machineOutput(floor, b) * (FITTINGS.enhancement.output - 1);
      if (gain >= 50 && netOutput(floor) + gain <= automaticSaleRate(floor)) also.push('Enhance the ' + MACHINES[b.type].name.toLowerCase() + ' on ' + WORLDS[id].name + ', +' + powerText(gain) + ' sold');
    }
  }
  return also.slice(0, 2);
}
function roundStake(value) {
  if (!(value > 0)) return 0;
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step;
}
function ventureStake(game, kind) {
  const venture = VENTURES.kinds[kind];
  return clamp(roundStake(ventureIncome(game) * venture.minutes * 60), venture.min, venture.max);
}
/* The numbers for experiment number count of one kind: the same every time
   for the same save, so a result cannot be rerolled by reloading. */
function ventureDraws(seed, kind, count) {
  let h = (seed ^ Math.imul(count + 1, 0x9e3779b1)) >>> 0;
  for (const c of kind) h = Math.imul(h ^ c.charCodeAt(0), 0x85ebca6b) >>> 0;
  const draws = [];
  for (let i = 0; i < 4; i++) {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    draws.push(((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  return draws;
}
function ventureOutcome(kind, u) {
  const outcomes = VENTURES.kinds[kind].outcomes;
  let at = u;
  for (const outcome of outcomes) {
    at -= outcome[1];
    if (at < 0) return outcome;
  }
  return outcomes[outcomes.length - 1];
}
function ventureExpected(kind) {
  return VENTURES.kinds[kind].outcomes.reduce((sum, [, chance, multiple]) => sum + chance * multiple, 0);
}
/* idle, running, ready (a result waiting to be collected) or cooldown. */
function ventureStatus(game, now = Date.now()) {
  const v = game.ventures;
  if (v.active) return now >= v.active.endsAt ? 'ready' : 'running';
  return now < v.cooldownUntil ? 'cooldown' : 'idle';
}
function ventureBlocker(game, kind, now = Date.now()) {
  if (!Object.hasOwn(VENTURES.kinds, kind)) return 'Unknown experiment';
  if (!Object.values(game.worlds).some(floor => labCount(floor))) return 'Needs a research laboratory';
  const status = ventureStatus(game, now);
  if (status === 'running') return 'An experiment is already running';
  if (status === 'ready') return 'Collect the last result first';
  if (status === 'cooldown') return 'Next experiment in ' + Math.ceil((game.ventures.cooldownUntil - now) / 1000) + ' s';
  const stake = ventureStake(game, kind);
  if (game.bank.flux < stake) return 'Needs ' + Math.ceil(stake - game.bank.flux).toLocaleString('en-US') + ' more Flux';
  return '';
}
/* Pays the stake and fixes the result there and then. */
function startVenture(game, kind, now = Date.now()) {
  if (ventureBlocker(game, kind, now)) return null;
  const v = game.ventures, venture = VENTURES.kinds[kind];
  const stake = ventureStake(game, kind), count = v.counts[kind];
  const draws = ventureDraws(v.seed, kind, count);
  const [outcome, , multiple] = ventureOutcome(kind, draws[0]);
  game.bank.flux -= stake;
  v.counts[kind] = count + 1;
  v.active = {kind, stake, startedAt: now, endsAt: now + venture.seconds * 1000, count, outcome, payout: stake * multiple, draws: draws.slice(1)};
  return v.active;
}
function ventureProgress(game, now = Date.now()) {
  const a = game.ventures.active;
  return a ? clamp((now - a.startedAt) / (a.endsAt - a.startedAt), 0, 1) : 0;
}
/* The discovery an extraordinary result would bring, using the usual
   check with the numbers fixed at the start. find = false only looks. */
function ventureDiscovery(game, active, now = Date.now(), find = false) {
  if (!active || active.outcome !== 'extraordinary') return null;
  let i = 0;
  const next = () => active.draws[i++] ?? .5;
  const collection = find ? game.discoveries : {...game.discoveries};
  return rollDiscovery(collection, VENTURES.kinds[active.kind].discovery, next, now);
}
/* Collects a finished result, once. */
function claimVenture(game, now = Date.now()) {
  if (ventureStatus(game, now) !== 'ready') return null;
  const v = game.ventures, active = v.active;
  const discovery = ventureDiscovery(game, active, now, true);
  game.bank.flux += active.payout;
  v.active = null;
  v.cooldownUntil = now + VENTURES.cooldown * 1000;
  return {kind: active.kind, stake: active.stake, payout: active.payout, outcome: active.outcome, discovery};
}

/* Weather, hazards and wear (2.9). See ENVIRONMENT in data.js. A floor's
   weather record is {seed, index, from}: the spell it is in and the floor
   time that spell began. Everything else is worked out from those and the
   floor's clock, into floor.env, which is never saved. */
const weatherClimate = state => ENVIRONMENT.floors[state.world] || null;
function weatherSeed(game, id) {
  const index = Object.keys(WORLDS).indexOf(id);
  return Math.floor(marketNoise(game.market?.seed ?? 0, 1000 + index, game.legacy?.resets ?? 0) * 4294967296) >>> 0;
}
function freshWeather(seed = 0, time = 0) { return {seed: seed >>> 0, index: 0, from: time}; }
const freshProtection = () => ({});
/* Picks a key of `table` by its entries' weights with u from 0 up to 1. */
function pickByWeight(table, u) {
  let total = 0;
  for (const key in table) total += table[key].weight;
  let at = u * total;
  for (const key in table) { at -= table[key].weight; if (at < 0) return key; }
  return Object.keys(table).pop();
}
/* Spell `index` of a weather record: how long its calm lasts, which hazard
   follows, how severe and for how long. The same every time it is asked. */
function weatherSpell(state, w, index, out) {
  const e = ENVIRONMENT, climate = weatherClimate(state), u = draw => marketNoise(w.seed, 5000 + index, draw);
  const gap = lerp(e.gap[0], e.gap[1], u(0));
  out.index = index;
  out.gap = index === 0 ? Math.max(e.firstGap, gap) : gap;
  out.length = lerp(e.length[0], e.length[1], u(1));
  out.kind = pickByWeight(climate.hazards, u(2));
  let at = u(3) * e.severities.reduce((sum, s) => sum + s.weight, 0), severity = 0;
  while (severity < e.severities.length - 1 && (at -= e.severities[severity].weight) >= 0) severity++;
  out.severity = severity;
  return out;
}
/* A slow, smooth swing from -1 to 1 with its own phase for each seed. */
const weatherWave = (time, seed, k, period) => Math.sin(time * 2 * Math.PI / period + marketNoise(seed, 300 + k, 0) * 2 * Math.PI);
function freshEnv() {
  return {spell: {index: -1, gap: 0, length: 0, kind: '', severity: 0}, next: {index: -1, gap: 0, length: 0, kind: '', severity: 0},
    phase: '', kind: '', severity: 0, intensity: 0, start: 0, end: 0, forecast: '', forecastSeverity: 0, forecastAt: 0,
    wind: 0, waves: 0, temp: 0, windFactor: 1, solarFactor: 1, coldLoss: 0, heatOffset: 0, coolingFactor: 1,
    wear: 0, marineWear: 0, settle: 0};
}
const NEUTRAL_ENV = freshEnv();
const envOf = state => state.env || NEUTRAL_ENV;
const hasProtection = (state, key) => !!state.protect?.[key];
/* Works out the floor's weather at its own time, moving its record on to
   the spell it is in. Calls back when a hazard is forecast, begins or ends,
   unless `quiet`. Allocates nothing once the floor has its env. */
function weatherUpdate(state, callbacks, ledger) {
  const climate = weatherClimate(state);
  if (!climate || !state.weather) return;
  const env = state.env || (state.env = freshEnv()), w = state.weather, e = ENVIRONMENT, t = state.time;
  // The hazard that may be ending, before the record moves on past it.
  const endingKind = env.kind, endingSeverity = env.severity;
  if (env.spell.index !== w.index) weatherSpell(state, w, w.index, env.spell);
  while (t >= w.from + env.spell.gap + env.spell.length) {
    w.from += env.spell.gap + env.spell.length; w.index++;
    weatherSpell(state, w, w.index, env.spell);
  }
  const spell = env.spell, start = w.from + spell.gap, end = start + spell.length;
  const ramp = Math.min(e.ramp, spell.length / 4);
  const intensity = t >= start ? clamp(Math.min((t - start) / ramp, (end - t) / ramp), 0, 1) : 0;
  const phase = t >= start ? 'hazard' : t >= start - e.warn ? 'warning' : 'calm';
  env.kind = spell.kind; env.severity = spell.severity; env.intensity = intensity; env.start = start; env.end = end;
  // The next hazard: this spell's, until it has begun; then the one after.
  if (t < start) { env.forecast = spell.kind; env.forecastSeverity = spell.severity; env.forecastAt = start; }
  else {
    if (env.next.index !== w.index + 1) weatherSpell(state, w, w.index + 1, env.next);
    env.forecast = env.next.kind; env.forecastSeverity = env.next.severity; env.forecastAt = end + env.next.gap;
  }
  if (phase !== env.phase) {
    const before = env.phase;
    env.phase = phase;
    if (before && phase !== 'calm') {
      if (phase === 'hazard' && ledger) { ledger.hazards = ledger.hazards || {}; const key = state.world + ':' + spell.kind; ledger.hazards[key] = (ledger.hazards[key] || 0) + 1; }
      callbacks?.weather?.(state, phase, spell.kind, spell.severity);
    } else if (before === 'hazard') callbacks?.weather?.(state, 'clear', endingKind, endingSeverity);
  }
  // Conditions: the floor's ordinary weather, then the hazard on top.
  const base = climate.base, seed = w.seed, hazard = phase === 'hazard' ? climate.hazards[spell.kind] : null, s = spell.severity;
  env.wind = base.wind[0] + base.wind[1] * (.6 * weatherWave(t, seed, 0, 1900) + .4 * weatherWave(t, seed, 1, 730));
  env.waves = base.waves ? base.waves[0] + base.waves[1] * weatherWave(t, seed, 2, 1300) : 0;
  env.temp = state.world === 'corran' ? base.temp[0] + base.temp[1] * Math.sin(t * 2 * Math.PI / MACHINES.solar.cycle - .6) :
    base.temp[0] + base.temp[1] * weatherWave(t, seed, 3, 5000);
  if (hazard?.wind) env.wind = lerp(env.wind, hazard.wind[s], intensity);
  if (hazard?.waves) env.waves = lerp(env.waves, hazard.waves[s], intensity);
  if (hazard?.temp) env.temp += (spell.kind === 'cold' ? -1 : 1) * hazard.temp[s] * intensity;
  // What the conditions do.
  const P = climate.protections, wind = e.wind;
  const ride = (state.world === 'seren' && hasProtection(state, 'reinforcement')) || (state.world === 'corran' && hasProtection(state, 'machinery'));
  env.windFactor = env.wind >= wind.cutOut ? (ride ? wind.rideThrough : 0) : 1 + wind.strong * clamp((env.wind - wind.rated) / (wind.full - wind.rated), 0, 1);
  env.solarFactor = 1; env.coldLoss = 0; env.heatOffset = 0; env.coolingFactor = 1; env.marineWear = 0; env.settle = 0;
  if (state.world === 'seren') {
    const spray = clamp((env.wind - 12) / 10, 0, 1.5);
    env.wear = climate.corrosion * (hasProtection(state, 'anticorrosion') ? P.anticorrosion.corrosion : 1) +
      climate.spray * spray * (hasProtection(state, 'weatherproofing') ? P.weatherproofing.spray : 1);
    env.marineWear = climate.waves * Math.max(0, env.waves - climate.wavesFrom) * (hasProtection(state, 'reinforcement') ? P.reinforcement.waves : 1);
  } else {
    const dust = state.dust || 0, machinery = hasProtection(state, 'machinery'), filtered = hasProtection(state, 'filtration');
    const storm = spell.kind === 'dust' && hazard ? (s + 1) * intensity : 0;
    env.wear = climate.abrasion * (1 + 3 * dust) * (machinery ? P.machinery.abrasion : 1) + climate.dustStorm * storm * (filtered ? P.filtration.dustWear : 1);
    env.settle = (climate.dustBase + climate.dustSettles * storm) * (filtered ? P.filtration.settles : 1);
    env.solarFactor = (1 - (spell.kind === 'dust' && hazard ? hazard.solar[s] * intensity : 0)) * (1 - climate.dustDims * dust * (machinery ? P.machinery.dims : 1));
    if (hazard && spell.kind === 'cold') {
      env.coldLoss = hazard.loss[s] * intensity * (machinery ? P.machinery.cold : 1);
      env.heatOffset = hazard.heat[s] * intensity;
      env.coolingFactor = 1 + hazard.towers[s] * intensity;
    }
    if (hazard && spell.kind === 'heat') {
      const kept = hasProtection(state, 'insulation') ? P.insulation.heat : 1;
      env.heatOffset = hazard.heat[s] * intensity * kept;
      env.coolingFactor = 1 - hazard.towers[s] * intensity * kept;
    }
  }
}
const isWearable = type => ENVIRONMENT.wearable.includes(type);
/* What wear leaves of a machine's work: 1 new, 1 - effect at 100%. */
const wearFactor = b => 1 - ENVIRONMENT.wear.effect * (b.wear || 0);
/* What the weather and wear do to one machine's output on its floor. */
function weatherOutput(state, b) {
  const env = state.env;
  if (!env) return 1;
  let factor = isWearable(b.type) ? wearFactor(b) : 1;
  if (b.type === 'wind') factor *= env.windFactor;
  if (b.type === 'solar') factor *= env.solarFactor;
  if (ENVIRONMENT.exposed.includes(b.type)) factor *= 1 - env.coldLoss;
  // A cold start: a reactor warming up in a cold snap makes less (2.9).
  else if (env.coldLoss > 0 && isReactor(b.type) && !b.shutdown && warmingUp(state, b)) factor *= 1 - env.coldLoss;
  return factor;
}
/* Still short of its working heat, not merely well cooled: a reactor that
   settles below coldStartBelow has finished warming up when it gets there. */
function warmingUp(state, b) {
  const heat = b.heat ?? ECONOMY.reactorHeat.ambient;
  return heat < ENVIRONMENT.coldStartBelow && heat < reactorTargetHeat(state, b) - 1;
}
/* The lift a machine such as a cooling loop gives its floor, less its wear. */
function auraFactor(b, stat) {
  const aura = MACHINES[b.type].aura?.[stat];
  return aura === undefined ? 1 : 1 + (aura - 1) * wearFactor(b);
}
/* Degrees the weather adds to where every reactor on the floor settles. */
const weatherHeat = state => envOf(state).heatOffset;
/* One step of wear, settling dust and automatic maintenance. */
function environmentStep(state, dt, share = 1, ledger) {
  const env = state.env;
  if (!env || !state.weather) return;
  const hours = dt * share / 3600;
  for (const b of state.buildings) {
    if (!isWearable(b.type)) continue;
    const rate = env.wear + (ENVIRONMENT.marine.includes(b.type) ? env.marineWear : 0);
    b.wear = Math.min(1, (b.wear || 0) + rate * hours);
  }
  if (env.settle > 0) state.dust = Math.min(1, (state.dust || 0) + env.settle * hours);
  if (!state.autoService) return;
  state.serviceClock = (state.serviceClock || 0) + dt;
  if (state.serviceClock < ENVIRONMENT.wear.interval) return;
  state.serviceClock = 0;
  const climate = weatherClimate(state);
  let outdoors = false;
  for (const b of state.buildings) {
    if (!isWearable(b.type)) continue;
    outdoors = true;
    if ((b.wear || 0) >= ENVIRONMENT.wear.autoAt && autoAffordable(state, serviceCost(state, b))) {
      const cost = serviceMachine(state, b);
      if (ledger && cost > 0) ledger.maintenance = (ledger.maintenance || 0) + cost;
    }
  }
  if (outdoors && climate.cleanAt && (state.dust || 0) >= climate.cleanAt && autoAffordable(state, cleanCost(state))) {
    const cost = cleanSite(state);
    if (ledger && cost > 0) ledger.maintenance = (ledger.maintenance || 0) + cost;
  }
}
/* Servicing (2.9): in person costs ENVIRONMENT.wear.onSite of the price. */
const onSite = state => !!state.network && presentAt(state.network, state.world);
const siteDiscount = state => onSite(state) ? ENVIRONMENT.wear.onSite : 1;
// The band follows this run's sales. Saving up, buying a reactor and
// receiving a grant all leave the quote alone. Legacy starts at base rate.
function serviceRate(state) {
  const w = ENVIRONMENT.wear;
  return clamp(w.maxService * ((state.bank.earned || 0) / w.scaleSales), w.service, w.maxService);
}
const autoAffordable = (state, cost) => cost <= state.bank.flux * ENVIRONMENT.wear.autoShare;
function serviceCost(state, b, wear = b.wear || 0) {
  if (!isWearable(b.type) || !MACHINES[b.type].cost || !weatherClimate(state)) return 0;
  return Math.ceil(buildingInvestment(b) * serviceRate(state) * wear * siteDiscount(state));
}
/* Services one machine if there is Flux for it. Returns what it cost. */
function serviceMachine(state, b) {
  const cost = serviceCost(state, b);
  if (!cost || state.bank.flux < cost) return 0;
  state.bank.flux -= cost; b.wear = 0;
  state.maintenance = (state.maintenance || 0) + cost;
  return cost;
}
const cleanCost = state => Math.ceil((weatherClimate(state)?.clean || 0) * (state.dust || 0) * siteDiscount(state));
function cleanSite(state) {
  const cost = cleanCost(state);
  if (!(state.dust > 0) || state.bank.flux < cost) return 0;
  state.bank.flux -= cost; state.dust = 0;
  state.maintenance = (state.maintenance || 0) + cost;
  return cost;
}
/* A full service is one purchase. Never silently do a partial job. */
function serviceAllCost(state) {
  let cost = cleanCost(state);
  for (const b of state.buildings) cost += serviceCost(state, b);
  return cost;
}
function serviceAll(state) {
  const quote = serviceAllCost(state);
  if (!quote || state.bank.flux < quote) return 0;
  let cost = 0;
  for (const b of state.buildings) if (b.wear > 0) cost += serviceMachine(state, b);
  return cost + cleanSite(state);
}
function setAutoService(state, on) {
  if (!weatherClimate(state)) return false;
  state.autoService = !!on; state.serviceClock = 0;
  return true;
}
/* Protection upgrades (2.9): one of each per floor, for this run. */
function protectionSpec(state, key) {
  const table = weatherClimate(state)?.protections;
  return table && Object.hasOwn(table, key) ? table[key] : null;
}
function protectionBlocker(state, key) {
  const spec = protectionSpec(state, key);
  if (!spec) return 'Not on this floor';
  if (hasProtection(state, key)) return 'Installed';
  if (state.bank.flux < spec.flux) return 'Needs ' + Math.ceil(spec.flux - state.bank.flux).toLocaleString('en-US') + ' more Flux';
  if (!hasParts(state, spec.parts)) return 'Needs ' + partsShort(state, spec.parts);
  return '';
}
function installProtection(state, key) {
  if (protectionBlocker(state, key)) return false;
  const spec = protectionSpec(state, key);
  state.bank.flux -= spec.flux; takeParts(state, spec.parts);
  state.protect[key] = true;
  // Its effect applies from this moment, not from the next step.
  if (state.env) weatherUpdate(state);
  return true;
}
/* Machines on the floor that the weather wears, with their average wear. */
function wearSummary(state, out = {count: 0, average: 0, most: 0}) {
  out.count = 0; out.average = 0; out.most = 0;
  for (const b of state.buildings) {
    if (!isWearable(b.type)) continue;
    out.count++; out.average += b.wear || 0; out.most = Math.max(out.most, b.wear || 0);
  }
  if (out.count) out.average /= out.count;
  return out;
}

/* The terrestrial transport network (2.9). See TRANSPORT and the teleporter
   and terminal in data.js. */
const isTransport = b => !!MACHINES[b.type]?.transport;
function newTransportFields(b) {
  if (isTransport(b)) Object.assign(b, {charge: 0, supply: 1, ready: 0});
  return b;
}
const transportCharged = b => (b.charge || 0) >= MACHINES[b.type].charge - 1e-6;
const transportOnline = b => transportCharged(b) && (b.supply ?? 1) >= .999;
function freshNetwork(first = null, jumps = 0) { return {location: TRANSPORT.home, first, jumps, by: null, journey: null}; }
/* E/s the floor's energised transport machines hold their fields with. */
function transportDraw(state) {
  let draw = 0;
  for (const b of state.buildings) if (isTransport(b) && transportCharged(b)) draw += MACHINES[b.type].standby * (b.supply ?? 1);
  return draw;
}
/* The standby draw, taken from storage after the cooling towers and fusion,
   before any production line. Short of it, the field drops and the site is
   not connected until it is back; nothing is lost and nothing resets. */
function transportStep(state, dt, share = 1, ledger) {
  let need = 0;
  for (const b of state.buildings) if (isTransport(b) && transportCharged(b)) need += MACHINES[b.type].standby * dt * share;
  if (need <= 0) return;
  transportStandby(state, need, ledger);
  transportTopUp(state, dt, share, ledger);
}
function transportStandby(state, need, ledger) {
  const got = Math.min(1, Math.max(0, state.energy) / need);
  state.energy = Math.max(0, state.energy - need * got);
  if (ledger) ledger.transport = (ledger.transport || 0) + need * got;
  for (const b of state.buildings) if (isTransport(b) && transportCharged(b)) b.supply = got;
}
/* Then a jump's worth kept ready in each ring, at the charge rate, before
   any production line: 2 MWh is small, and travel should not wait on
   isotopes or fuel (review fix). */
function transportTopUp(state, dt, share, ledger) {
  for (const b of state.buildings) {
    if (!isTransport(b) || !transportCharged(b) || (b.ready || 0) >= TRANSPORT.jump) continue;
    const top = Math.min(MACHINES[b.type].chargeRate * dt * share, TRANSPORT.jump - (b.ready || 0), Math.max(0, state.energy));
    if (top > 0) { state.energy -= top; b.ready = (b.ready || 0) + top; if (ledger) ledger.transport = (ledger.transport || 0) + top; }
  }
}
// The licence raises only the initial draw limit. Standby and the
// small reserve for each jump keep their usual rates.
function transportChargeRate(state, b) {
  const base = MACHINES[b.type].chargeRate;
  return perkLevel(state, 'lNetwork') ? base * PERKS.lNetwork.chargeFactor : base;
}
function transportFieldPower(floor, b) {
  const rate = transportCharged(b) ? MACHINES[b.type].standby : transportChargeRate(floor, b);
  return rate * floorShare(floor) * (b.supply ?? 1);
}
// Only the initial field. With a charged field the departure reserve
// and destination readiness still have their own checks.
function transportChargeSeconds(floor, b) {
  if (transportCharged(b)) return 0;
  const rate = transportFieldPower(floor, b);
  return rate > 0 ? Math.ceil((MACHINES[b.type].charge - (b.charge || 0)) / rate) : Infinity;
}
/* Energising: last of all, from what every other machine has left. */
function transportChargeStep(state, dt, share = 1, ledger) {
  for (const b of state.buildings) {
    if (!isTransport(b) || transportCharged(b)) continue;
    const spec = MACHINES[b.type], wanted = transportChargeRate(state, b) * dt * share;
    const take = Math.min(wanted, spec.charge - (b.charge || 0), Math.max(0, state.energy));
    state.energy -= take; b.charge = (b.charge || 0) + take;
    b.supply = wanted > 0 ? take / wanted : 1;
    if (ledger) ledger.transport = (ledger.transport || 0) + take;
    if (transportCharged(b)) { b.charge = spec.charge; b.supply = 1; }
  }
}
const hubOf = game => game.worlds[TRANSPORT.home]?.buildings.find(b => b.type === 'teleporter') || null;
const terminalOf = (game, id) => game.worlds[id]?.buildings.find(b => b.type === 'terminal') || null;
/* The ring a jump from this site leaves through. */
const ringAt = (game, id) => id === TRANSPORT.home ? hubOf(game) : terminalOf(game, id);
/* A site is on the network while the hub, and away from the Mainland its
   terminal, are energised and holding their fields. */
function siteConnected(game, id) {
  const hub = hubOf(game);
  if (!game.worlds[id] || !hub || !transportOnline(hub)) return false;
  if (id === TRANSPORT.home) return true;
  const terminal = terminalOf(game, id);
  return !!terminal && transportOnline(terminal);
}
/* Why a jump to `to` cannot be made, apart from the energy for it; '' if it can. */
function routeBlocker(game, to) {
  const from = game.network.location;
  if (!Object.hasOwn(WORLDS, to) || !game.worlds[to]) return 'That site is not open';
  if (to === from && !game.network.journey) return 'You are here';
  if (game.network.journey) return 'You are on your way to ' + siteName(game.network.journey.to);
  if (!siteConnected(game, from)) return from === TRANSPORT.home ? 'The Central Teleporter is not online' : cap(siteName(from)) + ' is not connected';
  if (!siteConnected(game, to)) return cap(siteName(to)) + ' is not connected';
  return '';
}
/* The energy for a jump: the ring you leave from must hold all of it. */
function energyBlocker(game) {
  const from = game.network.location, ring = ringAt(game, from);
  if (!ring || (ring.ready || 0) >= TRANSPORT.jump - 1e-6) return '';
  return 'The ring at ' + siteName(from) + ' is storing ' + energyText(TRANSPORT.jump) + ' for the jump: ' +
    Math.floor((ring.ready || 0) / TRANSPORT.jump * 100) + '% ready';
}
function travelBlocker(game, to) { return routeBlocker(game, to) || energyBlocker(game); }
/* One jump. Instant; every floor keeps running exactly as it was. */
function travel(game, to, now = Date.now()) {
  if (travelBlocker(game, to)) return null;
  const n = game.network, from = n.location, ring = ringAt(game, from);
  ring.ready = Math.max(0, ring.ready - TRANSPORT.jump);
  n.location = to; n.jumps++; n.by = 'teleport';
  const first = !n.first;
  if (first) n.first = {at: now, from, to};
  return {from, to, energy: TRANSPORT.jump, first};
}
/* Back to the Mainland in an instant and for nothing, if you came by
   teleporter and the network cannot carry you home at this moment: never
   stranded by a terminal dismantled or out of power. Anyone who came the
   ordinary way goes back the same way (2.9.1). */
const canReturnHome = game => game.network.location !== TRANSPORT.home && !game.network.journey && game.network.by === 'teleport' &&
  travelBlocker(game, TRANSPORT.home) !== '';
function returnHome(game) {
  if (!canReturnHome(game)) return false;
  game.network.location = TRANSPORT.home; game.network.by = null;
  return true;
}

/* Physical presence and ordinary travel (2.9.1). See REMOTE and TRANSPORT. */
const presentAt = (network, id) => !network.journey && network.location === id;
/* The best Remote operations step researched, or the base. */
function remoteEfficiency(done, state) {
  let best = REMOTE.base;
  for (const key of done) { const r = TECH[key]?.remote; if (r > best) best = r; }
  const bonus = state ? PERKS.lLeases.step * perkLevel(state, 'lLeases') : 0;
  return Math.min(PERKS.lLeases.maximum, best + bonus);
}
/* The share of its production a floor makes with the game open. */
const floorShare = floor => !floor.network || presentAt(floor.network, floor.world) ? 1 : remoteEfficiency(floor.done, floor);
/* What a floor puts into storage a second with the game open, after its own draws. */
const effectiveOutput = floor => netOutput(floor) * floorShare(floor);
const journeyLeg = id => id === TRANSPORT.home ? 0 : TRANSPORT.journey[id];
const journeySeconds = (from, to) => from === to ? 0 : journeyLeg(from) + journeyLeg(to);
/* How you would go: by sea to Dogger Park, by air to the Gobi Desert, and
   home the way the far end of the journey is reached. */
const journeyWay = (from, to) => TRANSPORT.by[to === TRANSPORT.home ? from : to] || 'by road';
function journeyBlocker(game, to) {
  const n = game.network;
  if (!Object.hasOwn(WORLDS, to) || !game.worlds[to]) return 'That site is not open';
  if (n.journey) return 'You are on your way to ' + siteName(n.journey.to);
  if (to === n.location) return 'You are here';
  return '';
}
/* Sets off. Free; nothing changes but where you are, once you arrive. */
function startJourney(game, to) {
  if (journeyBlocker(game, to)) return null;
  const n = game.network, seconds = journeySeconds(n.location, to);
  n.journey = {from: n.location, to, left: seconds, total: seconds};
  return n.journey;
}
/* Time on the way: in play and away alike. The site arrived at, or ''. */
function journeyStep(game, dt) {
  const n = game.network, j = n.journey;
  if (!j) return '';
  j.left = Math.max(0, j.left - dt);
  if (j.left > 0) return '';
  if (!game.worlds[j.to]) { n.journey = null; return ''; }
  n.location = j.to; n.by = 'road'; n.journey = null;
  return n.location;
}
/* Shared cash and inventory must follow the same order whatever the
   camera shows. linkGame puts the other sites in world order. Capture
   that list before a research callback can open another site. */
function advancePlant(game, dt, here = {}, elsewhere = {}) {
  const arrived = journeyStep(game, dt);
  const main = game.worlds.mainland, peers = main.peers, shown = game.worlds[game.current];
  for (let i = 0; i <= peers.length; i++) {
    const floor = i ? peers[i - 1] : main;
    const callbacks = floor === shown ? here : elsewhere;
    callbacks.productionShare = floorShare(floor);
    callbacks.weatherShare = 1;
    advanceState(floor, dt, callbacks);
  }
  runIsotopeOrders(game);
  return arrived;
}
function parseNetwork(game, saved) {
  const n = freshNetwork();
  if (saved && typeof saved === 'object') {
    if (typeof saved.location === 'string' && Object.hasOwn(WORLDS, saved.location) && game.worlds[saved.location]) n.location = saved.location;
    const f = saved.first;
    if (f && validQuantity(f.at) && Object.hasOwn(WORLDS, f.from) && Object.hasOwn(WORLDS, f.to)) n.first = {at: f.at, from: f.from, to: f.to};
    if (Number.isSafeInteger(saved.jumps) && saved.jumps >= 0) n.jumps = saved.jumps;
    // How you got here (2.9.1). Away from the Mainland in a 2.9.0 save, by teleporter: the only way there was.
    if (n.location !== TRANSPORT.home) n.by = saved.by === 'road' ? 'road' : 'teleport';
    // A journey under way, if it still makes sense; otherwise you have not set off.
    const j = saved.journey;
    if (j && typeof j === 'object' && Object.hasOwn(WORLDS, j.to) && game.worlds[j.to] && j.from === n.location && j.to !== n.location &&
        validQuantity(j.left) && validQuantity(j.total) && j.total > 0) {
      // Never longer than the real trip (review fix): an edited save cannot keep you on the way for ever.
      const total = Math.min(j.total, journeySeconds(j.from, j.to));
      n.journey = {from: j.from, to: j.to, left: Math.min(j.left, total), total};
    }
  }
  return n;
}

/* Sales points use the same threshold in every run. At each reset past
   becomes all receipts to date and total becomes all points awarded, even
   those already spent. Their difference in points is the reward carried
   from previous networks. A historic save that earned points under a
   more expensive scale still gets the same catch-up as before. */
function salesPoints(receipts) {
  // Compare the actual bill. Near a large boundary the root can round
  // to the next integer before the last unit of Flux has been sold.
  const scale = ECONOMY.legacyScale, estimate = Math.floor(Math.sqrt(receipts / scale));
  if (estimate * estimate * scale > receipts) return estimate - 1;
  return (estimate + 1) * (estimate + 1) * scale <= receipts ? estimate + 1 : estimate;
}
// Older games allowed a small tolerance on the root. Honour a point
// already paid under that rule, without paying it again a moment later.
function oldSalesPoints(receipts) {
  return Math.floor(Math.sqrt(receipts / ECONOMY.legacyScale) + 1e-9);
}
function paidSalesPoints(legacy) {
  return Math.min(legacy.total, legacy.exactSales ? salesPoints(legacy.past) : oldSalesPoints(legacy.past));
}
function legacySalesPending(game) {
  const sales = salesPoints(game.legacy.past + game.bank.earned);
  return Math.max(0, sales - paidSalesPoints(game.legacy));
}
function networkRewardUnlocked(game) {
  return game.legacy.rank >= ECONOMY.networkReward.rank;
}
function legacyLinkReward(sales) {
  const rule = ECONOMY.networkReward;
  return Math.min(rule.limit, Math.floor(sales / rule.perPoint));
}
function legacyEntitlement(game) {
  const sales = legacySalesPending(game);
  return game.legacy.total + sales + (sales && networkRewardUnlocked(game) && networkLinked(game) ? legacyLinkReward(sales) : 0);
}
function legacyPending(game) { return legacyEntitlement(game) - game.legacy.total; }
/* Network rewards never increase the price of a sales point. */
function legacyNextIn(game) {
  const next = Math.max(paidSalesPoints(game.legacy), salesPoints(game.legacy.past + game.bank.earned)) + 1;
  return Math.max(0, next * next * ECONOMY.legacyScale - game.legacy.past - game.bank.earned);
}
function legacyBonus(game, extra = 0) { return ECONOMY.legacyPointBonus * (game.legacy.total + extra); }
/* The points worth beginning again for (beta): enough to raise income by
   about a fifth. Electricity and sale value both grow by the bonus, so
   income grows by ((1 + b(T + p)) / (1 + bT))^2, which reaches 1.2 at
   p = 0.0954 (1 / b + T). That is 5 points on a first run and 10 after a
   53-point one. Only the LEGACY button's colour reads it; a point is still
   a point. */
const legacyReadyAt = game => Math.ceil(.095 * (1 / ECONOMY.legacyPointBonus + game.legacy.total) - 1e-9);
/* Whether this run's teleport network has linked a second site: a ring keeps
   its charge once energised, so this stays true for the rest of the run. */
function networkLinked(game) {
  const hub = hubOf(game);
  if (!hub || !transportCharged(hub)) return false;
  for (const id in game.worlds) {
    const terminal = id === TRANSPORT.home ? null : terminalOf(game, id);
    if (terminal && transportCharged(terminal)) return true;
  }
  return false;
}
/* Whether the LEGACY button is gold. After a first Legacy the points above
   come within two hours, before commercial fusion, and runs that stopped there
   earned points more slowly than runs played on, so from the second run it
   also waits for the network (3.0 beta 3). Beginning again is never refused. */
function legacyReady(game) {
  const pending = legacyPending(game);
  return pending > 0 && pending >= legacyReadyAt(game) && (!game.legacy.resets || networkLinked(game));
}
function perkLevel(game, key) { return game.legacy.perks[key] || 0; }
function perkCost(game, key) { return PERKS[key].costs[perkLevel(game, key)] ?? null; }
function perkBlocker(game, key) {
  const perk = PERKS[key];
  const rank = perk.ranks?.[perkLevel(game, key)];
  if (rank && game.legacy.rank < rank) return 'Requires rank ' + rank;
  // A started batch owns its original inputs. Let it finish or refund
  // those exact inputs before the discounted recipe becomes available.
  if (key === 'rTheory' && game.worlds) {
    for (const id in game.worlds) for (const b of game.worlds[id].buildings) {
      if (b.type === 'fabricator' && b.recipe === 'modules' && b.progress > 0)
        return 'Finish the module batch or add this to your next run';
    }
  }
  if (perk.capstone) {
    for (const id in PERKS) {
      const other = PERKS[id];
      if (other.branch === perk.branch && !other.capstone && perkCost(game, id) !== null)
        return 'Complete ' + other.name + ' first';
    }
  }
  return '';
}
// A final perk can be affordable long before the income hint turns gold.
// Leave rank changes and unfinished module batches to the actual shop checks.
const finalPerks = Object.keys(PERKS).filter(key => PERKS[key].capstone);
function finalPerkChoices(game, preview, pending = legacyPending(game)) {
  const affordable = (shop, key, extra = 0) => {
    const cost = perkCost(shop, key);
    return cost !== null && cost <= shop.legacy.points + extra;
  };
  const choices = shop => finalPerks.filter(key => affordable(shop, key) && !perkBlocker(shop, key));
  if (preview) return {planned: choices(preview)};
  if (!finalPerks.some(key => affordable(game, key, pending))) return {now: []};
  const now = choices(game), next = pending ? legacyPreview(game) : null;
  return {now, next, later: next ? choices(next).filter(key => !now.includes(key)) : []};
}
function rankAfterReset(game) {
  return game.legacy.rank + Number(anyFloorHas(game, 'fusionplant'));
}
// After a jump the network can be ready well before a last perk. Show the
// first useful sales threshold, including the bonus that sale would earn.
// Only gross electricity receipts advance the counter. Buying fuel, spending
// Flux and cash in the bank do not change it. Do not promise a future link.
function finalPerkTarget(game) {
  if (!networkLinked(game)) return null;
  const shop = {legacy: {...game.legacy, rank: rankAfterReset(game)}};
  const keys = finalPerks.filter(key => perkCost(shop, key) !== null && !perkBlocker(shop, key));
  if (!keys.length) return null;
  const cost = Math.min(...keys.map(key => perkCost(shop, key)));
  const gap = cost - game.legacy.points - legacyPending(game);
  if (gap <= 0) return null;
  let sales = legacySalesPending(game);
  const bonus = networkRewardUnlocked(game);
  while (game.legacy.points + sales + (bonus ? legacyLinkReward(sales) : 0) < cost) sales++;
  const target = (paidSalesPoints(game.legacy) + sales) ** 2 * ECONOMY.legacyScale;
  const short = Math.max(0, target - (game.legacy.past + game.bank.earned));
  let gross = 0;
  const entry = {};
  for (const floor of Object.values(game.worlds)) {
    siteIncome(floor, floorShare(floor), entry);
    gross += entry.sold * entry.price;
  }
  return {keys: keys.filter(key => perkCost(shop, key) === cost), gap, short,
    seconds: gross > 0 ? short / gross : Infinity};
}
function buyPerk(game, key) {
  if (!Object.hasOwn(PERKS, key)) return false;
  const cost = perkCost(game, key);
  if (cost === null || game.legacy.points < cost || perkBlocker(game, key)) return false;
  game.legacy.points -= cost;
  game.legacy.perks[key] = perkLevel(game, key) + 1;
  return true;
}
/* The opening technologies: first in their branch, with nothing unfinished
   underneath them. The ones that open another floor are never kept. */
function archivedTech() {
  const kept = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const [key, tech] of Object.entries(TECH)) {
      if (tech.col === 0 && tech.branch < 8 && !kept.includes(key) && tech.pre.every(p => kept.includes(p))) {
        kept.push(key); grew = true;
      }
    }
  }
  return kept;
}
/* Rehearse the entire order against a separate balance. Only the final
   confirmation can award points, and only if every purchase is still valid. */
function legacyPreview(game, order = []) {
  const gained = legacyPending(game);
  if (!gained || !Array.isArray(order)) return null;
  const legacy = {...game.legacy, perks: {...game.legacy.perks}};
  legacy.past += game.bank.earned; legacy.points += gained; legacy.total += gained; legacy.resets++;
  // A new reset made inside the old rounding window can have network
  // points on top. Remember that the next sales point is still unpaid.
  if (oldSalesPoints(legacy.past) > salesPoints(legacy.past)) legacy.exactSales = true;
  legacy.rank = rankAfterReset(game);
  const draft = {legacy};
  for (const key of order) if (typeof key !== 'string' || !buyPerk(draft, key)) return null;
  const kept = perkLevel(draft, 'archive') ? archivedTech().filter(key => game.done.includes(key)) : [];
  const startParts = freshComponents();
  if (perkLevel(draft, 'mWorks')) {
    const bill = constructionParts(draft, 'fusionplant');
    for (const key in bill) startParts[key] = Math.floor(bill[key] * PERKS.mWorks.share);
  }
  return {legacy, gained, kept, startParts, startFlux: PERKS.seed.flux[perkLevel(draft, 'seed')]};
}
function beginAgain(game, order = []) {
  const result = legacyPreview(game, order);
  if (!result) return 0;
  const {gained, kept} = result;
  Object.assign(game.legacy, result.legacy);
  game.done.length = 0; game.done.push(...kept);
  game.bank.flux = result.startFlux; game.bank.earned = 0;
  game.worlds = {mainland: freshState()}; game.current = 'mainland';
  // Common and Uncommon go; Rare and rarer stay, with their dates.
  for (const id of Object.keys(game.discoveries)) if (!discoveryPermanent(id)) delete game.discoveries[id];
  // A running experiment or an uncollected result is lost, not refunded.
  // The sequence of results carries on, so nothing is rerolled.
  game.ventures.active = null; game.ventures.cooldownUntil = 0;
  // The programme starts again at Stage 1; only the record of the best stage stays.
  game.programme = freshProgramme(game.programme.best);
  game.projects = [];
  // Isotopes in stock are lost with the plant.
  game.materials = freshMaterials();
  // So are the automatic isotope sell orders. Electricity standing orders are untouched.
  game.isotopeOrders = freshIsotopeOrders();
  // Fusion fuel goes with them; the processors went with the plant.
  game.fuel = freshFuel();
  // Components and research precision too; reactor fittings went with the reactors.
  game.components = result.startParts;
  game.componentUpgrades = freshComponentUpgrades();
  // Fusion figures for the run start again; the lifetime total is kept.
  game.fusionStats = freshFusionStats(game.fusionStats.lifetime);
  // Fusion experiment results last for the run (2.8.1).
  game.fusionExperiments = freshFusionExperiments();
  // So do the fuel storage reservations (2.8.2): AUTO-BALANCE again.
  game.fuelStore = freshFuelStore();
  // Tokamaks and their upgrades went with the plant. Fusion milestones are
  // history and stay, and so does the plasma controller they unlock.
  // Teleporters, terminals, protections and wear went with the plant too
  // (2.9); you are back on the Mainland. The first teleportation is
  // history and stays, with the count of jumps.
  game.network = freshNetwork(game.network.first, game.network.jumps);
  linkGame(game);
  return gained;
}

/* Saving. A save is the shared things once and each floor's own things. */
function serializeGame(game, indent) {
  return JSON.stringify(saveObject(game), withoutLinks, indent);
}
/* Which layout a save has (beta). Raised whenever a release saves something
   an older release would drop without a word. An older copy of the game
   (the 2D and 3D pages are published apart, and a browser may keep a stale
   one) refuses a save with a higher number instead of loading it and
   autosaving it back without the newer parts. */
const SAVE_FORMAT = 3;
/* The release, as Settings and the website show it. powerworks-3d/publish.py
   refuses to build the site unless the changelog and the What's new page
   carry the same number. */
const GAME_VERSION = '3.0.0-beta.6';
function saveObject(game) {
  const worlds = {};
  for (const [id, floor] of Object.entries(game.worlds)) {
    const {energy, time, nextId, lastAutoSale, splitCount, buildings, discovered, autoSell} = floor;
    worlds[id] = {energy, time, nextId, lastAutoSale, splitCount, buildings, discovered, autoSell, fusionSpell: floor.fusionSpell || 0,
      // The Stage 3 spell at 125% or more, so a reload does not throw it away (2.9.2).
      pushedFor: floor.pushedFor || 0};
    // Weather and maintenance (2.9). floor.env is worked out again on loading.
    if (floor.weather) Object.assign(worlds[id], {weather: floor.weather, dust: floor.dust || 0, protect: floor.protect,
      autoService: floor.autoService, serviceClock: floor.serviceClock || 0, maintenance: floor.maintenance || 0});
  }
  return {
    version: 3, format: SAVE_FORMAT, balance: SAVE_BALANCE, current: game.current, flux: game.bank.flux, earned: game.bank.earned, done: game.done,
    legacy: game.legacy, library: game.library, settings: game.settings, discoveries: game.discoveries, ventures: game.ventures,
    programme: game.programme, research: game.projects, materials: game.materials, market: game.market, isotopeOrders: game.isotopeOrders, fuel: game.fuel,
    components: game.components, componentUpgrades: game.componentUpgrades, milestones: game.milestones, fusionStats: game.fusionStats,
    fusionExperiments: game.fusionExperiments, fuelStore: game.fuelStore, network: game.network, firstSteps: game.firstSteps, worlds, savedAt: Date.now()
  };
}
/* A fusion reactor's `science` is a link to the plant's experiment results,
   saved once with the plant, not with every reactor. */
function withoutLinks(key, value) {
  return key === 'science' || key === 'env' ? undefined : value;
}
/* JSON writes NaN and Infinity as null, which loads back as 0 Flux or 0
   energy, or gets the whole plant refused, so a save that has one is not
   written at all. */
function finiteOnly(key, value) {
  if (typeof value === 'number' && !Number.isFinite(value)) throw new RangeError('Not a finite number: ' + key);
  return withoutLinks(key, value);
}
/* The text to save, or null if it would not load back as this plant (beta):
   a number that is not finite anywhere in it, or Flux, earnings or a floor's
   electricity that do not read back the same. The good save already stored
   is then kept rather than written over. Writes nothing itself. */
function checkedSave(game) {
  try {
    const text = JSON.stringify(saveObject(game), finiteOnly), back = parseGame(text);
    if (back.bank.flux !== game.bank.flux || back.bank.earned !== game.bank.earned) return null;
    for (const id of Object.keys(game.worlds)) if (back.worlds[id]?.energy !== game.worlds[id].energy) return null;
    return text;
  } catch { return null; }
}
/* Backups in the same browser storage as the save. 'good' records a clean
   load and 'before' keeps the plant before a reset, import or restore.
   Original saves from before the Legacy tree and from before batch limits
   have separate slots so a second upgrade cannot overwrite the first.
   They undo a mistake. They do not
   survive the browser clearing the site's data, which takes the save too.
   Every function takes the storage as an argument, so the tests can hand
   them a pretend one and never touch a real save. */
const BACKUP_KEYS = {
  good: SAVE_KEY + '.good', before: SAVE_KEY + '.before',
  upgrade: SAVE_KEY + '.preUpgrade', upgrade2: SAVE_KEY + '.preUpgrade2'
};
function requiresUpgradeCopy(raw) {
  return (JSON.parse(raw).format ?? 0) < SAVE_FORMAT;
}
// Called only for a recognised older save. Do not rely on Last good load,
// which deliberately skips recent sessions and rotates with normal play.
function keepUpgradeCopy(store, raw) {
  try {
    if (store.getItem(SAVE_KEY) !== raw) return false;
    const key = JSON.parse(raw).format >= 2 ? BACKUP_KEYS.upgrade2 : BACKUP_KEYS.upgrade;
    if (store.getItem(key) !== raw) store.setItem(key, raw);
    return store.getItem(key) === raw && store.getItem(SAVE_KEY) === raw;
  } catch { return false; }
}
/* The last-good copy is replaced only by a save at least this much newer,
   so it is the start of an earlier session, not the minute before. */
const GOOD_BACKUP_AGE = 20 * 60 * 1000;
/* Only skip a blank start. A first split, discovery or grant is progress
   even before the player makes their first sale. */
function untouchedPlant(game) {
  return !game.bank.earned && !game.done.length && !game.legacy.total &&
    !game.worlds.mainland.splitCount && !game.firstSteps.length && !game.bank.flux &&
    !Object.keys(game.discoveries).length;
}
/* What Settings says about a plant: when it was saved, its machines, Flux,
   programme stage and Legacy. */
function plantSummary(game) {
  return {savedAt: game.savedAt || 0, flux: game.bank.flux, stage: game.programme.stage, legacy: game.legacy.total,
    machines: Object.values(game.worlds).reduce((n, floor) => n + floor.buildings.length, 0)};
}
/* The same for a stored save, or null if it cannot be read. */
function saveSummary(raw) {
  try { return plantSummary(parseGame(raw)); } catch { return null; }
}
/* After a save has loaded and its time away has been worked out. */
function keepGood(store, raw) {
  try {
    const kept = store.getItem(BACKUP_KEYS.good), keptAt = kept ? saveSummary(kept)?.savedAt : null;
    const loadedAt = JSON.parse(raw).savedAt || 0;
    if (keptAt != null && loadedAt - keptAt < GOOD_BACKUP_AGE) return false;
    store.setItem(BACKUP_KEYS.good, raw);
    return true;
  } catch { return false; }
}
/* Just before something replaces the plant. If the live plant cannot be
   saved (see checkedSave), the last save of it that was written is kept
   instead, as long as it reads. */
function keepBefore(store, game) {
  if (untouchedPlant(game)) return false;
  try {
    let text = checkedSave(game);
    if (!text) {
      const saved = store.getItem(SAVE_KEY);
      text = saved && saveSummary(saved) ? saved : null;
    }
    if (!text) return false;
    store.setItem(BACKUP_KEYS.before, text);
    return store.getItem(BACKUP_KEYS.before) === text;
  } catch { return false; }
}
/* A save that cannot be read is copied aside (2.8.2). The first copy is
   never written over, so a second refusal after a new plant cannot destroy
   the original; the latest goes beside it. */
function keepRejected(store, raw) {
  try {
    const first = store.getItem(SAVE_KEY + '.rejected');
    const key = first === null || first === raw ? SAVE_KEY + '.rejected' : SAVE_KEY + '.rejected.last';
    store.setItem(key, raw);
    return store.getItem(key) === raw;
  } catch { return false; }
}
const LEGACY_RESEARCH_TIME = {
  atomic: 16, efficiency: 33, physics: 85, reactor2: 180, optimization: 380,
  batteries: 22, industry: 47, labEfficiency: 69, advancedStorage: 115, computation: 265,
  analysis: 20, selling: 38, distribution: 100, economics: 190
};
/* Research times shortened since saves were made, with the time they had
   before (1.9.1, and 2.2 for the first three). A project saved with more time left than its new duration
   loads with the new duration left, so it never takes longer than it would
   have; anything past the old duration is still a bad save. */
const SHORTENED_RESEARCH = {reactor2: 720, commercial: 900, coolant: 110, efficiency: 145, physics: 240};
/* Which balance rules a save was made under: 1 since 1.9.1. A save without
   it is older, made when High output's heat was ×1.25 instead of ×1.40. */
const SAVE_BALANCE = 1, OLD_HIGH_HEAT = 1.25;
/* A reactor left in High output in an older save at a power that now settles
   at the shutdown temperature would shut down while the time away is worked
   out. It is stepped down to the highest power that settles no hotter than
   it did before. Nothing else is changed, and newer saves are left alone. */
function easeOldHighOutput(game) {
  const heat = ECONOMY.reactorHeat;
  for (const floor of Object.values(game.worlds)) for (const r of floor.buildings) {
    if (!isReactor(r.type) || r.shutdown || reactorMode(r) !== ECONOMY.reactorModes.high) continue;
    if (reactorTargetHeat(floor, r) < heat.shutdown) continue;
    const cooling = reactorCooling(floor, r), factor = technologyFactor(floor, 'heat');
    const before = Math.max(heat.ambient, reactorRestingHeat(r.power ?? 1, factor * OLD_HIGH_HEAT) - cooling);
    while (r.power > heat.minPower + 1e-9 && reactorTargetHeat(floor, r) > Math.min(before, heat.shutdown - 1e-6)) {
      setReactorPower(r, r.power - heat.powerStep);
    }
  }
}
const savedResearchLimit = key => Math.max(TECH[key].time, SHORTENED_RESEARCH[key] ?? 0);
const validQuantity = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e16;
function badSave() { throw new Error('This file is not a valid Critical Mass save.'); }
/* A save from a newer release than this one (see SAVE_FORMAT). */
function newerSave() {
  const error = new Error('This plant was saved by a newer version of Critical Mass. Reload the page to get the newest version, then try again.');
  error.newer = true;
  throw error;
}
/* Reads a save of any version. Versions 1 and 2 were a single floor with its
   own Flux; they become the mainland of a version 3 game. */
function parseGame(raw) {
  const saved = JSON.parse(raw);
  if (!saved || ![1, 2, 3].includes(saved.version) || !Array.isArray(saved.done)) badSave();
  if (typeof saved.format === 'number' && saved.format > SAVE_FORMAT) newerSave();
  // Every version 3 save has always had its Flux and Legacy (they came in
  // together): one without either has lost them, and is refused and kept
  // aside rather than loaded as nothing (beta).
  if (saved.version === 3 && (saved.flux === undefined || !saved.legacy || typeof saved.legacy !== 'object')) badSave();
  const game = freshGame();
  const sources = saved.version === 3 ? saved.worlds : {mainland: saved};
  if (!sources || typeof sources !== 'object' || !sources.mainland) badSave();

  game.done.push(...new Set(saved.done.filter(key => key !== 'extraction')));
  for (const key of game.done) {
    if (!Object.hasOwn(TECH, key) || (!Object.hasOwn(LEGACY_RESEARCH_TIME, key) &&
        !TECH[key].pre.every(p => game.done.includes(p)))) badSave();
  }
  const flux = saved.flux ?? 0;
  if (!validQuantity(flux)) badSave();
  game.bank.flux = flux;
  if (validQuantity(saved.savedAt)) game.savedAt = saved.savedAt;
  if (validQuantity(saved.settings?.volume)) game.settings.volume = clamp(saved.settings.volume, 0, 1);
  game.settings.mute = saved.settings?.mute === true;
  if (typeof saved.settings?.tracker === 'boolean') game.settings.tracker = saved.settings.tracker;
  if (typeof saved.settings?.rendered === 'boolean') game.settings.rendered = saved.settings.rendered;
  // The floor selector folded, and whether Tab has been used to switch floors (2.9.2).
  if (typeof saved.settings?.floorsFolded === 'boolean') game.settings.floorsFolded = saved.settings.floorsFolded;
  if (saved.settings?.tabUsed === true) game.settings.tabUsed = true;

  game.worlds = {};
  for (const id of Object.keys(WORLDS)) {
    if (!worldOpen(game, id)) continue;
    game.worlds[id] = sources[id] ? parseWorld(sources[id], id, game.done, saved.version) : freshState(id);
    if (!sources[id] && game.worlds[id].weather) game.worlds[id].weather = null;
  }
  if (typeof saved.current === 'string' && game.worlds[saved.current]) game.current = saved.current;
  // Where you are in person (2.9). Older saves: on the Mainland.
  game.network = parseNetwork(game, saved.network);

  if (saved.version === 3) {
    if (!validQuantity(saved.earned)) badSave();
    game.bank.earned = saved.earned;
    const legacy = saved.legacy;
    if (legacy) {
      for (const key of ['points', 'total', 'resets', 'past']) {
        if (!validQuantity(legacy[key]) || (key !== 'past' && !Number.isInteger(legacy[key]))) badSave();
        game.legacy[key] = legacy[key];
      }
      if (game.legacy.points > game.legacy.total) badSave();
      if (legacy.exactSales === true) game.legacy.exactSales = true;
      // Earlier formats never recorded which completed runs had fusion.
      const rank = saved.format >= 2 ? legacy.rank : legacy.resets;
      if (!Number.isSafeInteger(rank) || rank < 0 || rank > legacy.resets) badSave();
      game.legacy.rank = rank;
      for (const [key, level] of Object.entries(legacy.perks || {})) {
        if (!Object.hasOwn(PERKS, key) || !Number.isInteger(level) || level < 0 || level > PERKS[key].costs.length) badSave();
        if (level) game.legacy.perks[key] = level;
      }
    }
    for (const [key, depth] of Object.entries(saved.library || {})) {
      if ([0, 1, 2].includes(depth) && key.length < 60) game.library[key] = depth;
    }
    // Saves from before discoveries have none: an empty collection.
    // Anything unrecognised is left out rather than refusing the save.
    const found = saved.discoveries;
    if (found && typeof found === 'object') {
      for (const id of DISCOVERY_IDS) {
        if (Object.hasOwn(found, id) && validQuantity(found[id]?.at)) game.discoveries[id] = {at: found[id].at};
      }
    }
    parseVentures(game.ventures, saved.ventures);
    // The isotope market's seed (2.4). Older saves get a new one, kept from then on.
    const seed = saved.market?.seed;
    if (Number.isInteger(seed) && seed >= 0 && seed < 4294967296) game.market.seed = seed;
    // Automatic isotope sell orders (2.4). Older saves have none: all off.
    parseIsotopeOrders(game.isotopeOrders, saved.isotopeOrders);
    // Manufactured components and research precision (2.6). Older saves have none.
    if (saved.components !== undefined) {
      if (!saved.components || typeof saved.components !== 'object') badSave();
      for (const key of COMPONENT_KEYS) {
        const n = saved.components[key] ?? 0;
        if (!Number.isSafeInteger(n) || n < 0) badSave();
        game.components[key] = n;
      }
    }
    if (saved.componentUpgrades !== undefined) {
      const level = saved.componentUpgrades?.precision ?? 0;
      if (!Number.isInteger(level) || level < 0 || level > RESEARCH_PRECISION.levels.length) badSave();
      game.componentUpgrades.precision = level;
    }
    // Fusion milestones (2.7). Older saves have none; anything odd is left out.
    for (const key of Object.keys(FUSION_MILESTONES)) {
      const at = saved.milestones?.[key]?.at;
      if (validQuantity(at)) game.milestones[key] = {at};
    }
    // Fusion fuel in stock (2.5). Older saves have none.
    if (saved.fuel !== undefined) {
      if (!saved.fuel || typeof saved.fuel !== 'object') badSave();
      // Whole grams until 2.8; to the fraction of a gram since.
      for (const key of FUEL_KEYS) {
        const n = saved.fuel[key] ?? 0;
        if (!validQuantity(n)) badSave();
        game.fuel[key] = n;
      }
    }
    // Fusion figures (2.8). Older saves have none: nothing recorded yet.
    const stats = saved.fusionStats;
    if (stats && typeof stats === 'object') {
      for (const key of ['made', 'drawn', 'lifetime', 'longest']) if (validQuantity(stats[key])) game.fusionStats[key] = stats[key];
      game.fusionStats.lifetime = Math.max(game.fusionStats.lifetime, game.fusionStats.made);
    }
    // Fusion experiments (2.8.1). Older saves have none: a fresh programme.
    if (saved.fusionExperiments !== undefined) game.fusionExperiments = parseFusionExperiments(saved.fusionExperiments);
    // Fuel storage reservations (2.8.2). Older saves have none: AUTO-BALANCE.
    if (saved.fuelStore !== undefined) game.fuelStore = parseFuelStore(saved.fuelStore);
    // Isotopes in stock (2.0). Older saves have none.
    if (saved.materials !== undefined) {
      if (!saved.materials || typeof saved.materials !== 'object') badSave();
      for (const key of ISOTOPE_KEYS) {
        const n = saved.materials[key] ?? 0;
        if (!Number.isSafeInteger(n) || n < 0) badSave();
        game.materials[key] = n;
      }
    }
  } else {
    // Older saves never counted what was earned. What was spent is a fair floor for it.
    const mainland = game.worlds.mainland;
    game.bank.earned = flux + game.done.reduce((sum, key) => sum + TECH[key].flux, 0) +
      mainland.buildings.reduce((sum, b) => sum + (MACHINES[b.type].cost ? buildingInvestment(b) : 0), 0);
  }
  // Research. A save from the network keeps its list. An older one had a
  // project per floor: they all join the network as they were, none lost,
  // reset or refunded, one copy of each, even beyond the slots (the limit
  // applies only to starting new ones).
  const projects = [];
  const add = project => {
    const same = projects.find(p => p.key === project.key);
    const remaining = Math.min(project.remaining, TECH[project.key].time);
    if (!same) projects.push({key: project.key, remaining});
    else same.remaining = Math.min(same.remaining, remaining);
  };
  if (Array.isArray(saved.research)) {
    for (const p of saved.research) {
      if (!p || !Object.hasOwn(TECH, p.key) || !validQuantity(p.remaining) || p.remaining <= 0 || p.remaining > savedResearchLimit(p.key) ||
        game.done.includes(p.key)) badSave();
      add(p);
    }
  }
  for (const floor of Object.values(game.worlds)) { floor.projects.forEach(add); floor.projects = []; }
  game.projects = projects.filter(p => !game.done.includes(p.key));
  // A floor with no weather record yet (a save from before 2.9, or one that
  // did not add up) starts one now, seeded from the plant, so loading the
  // same save twice gives the same weather.
  // A save from before the market (2.4) has no seed of its own: 0, not a random one.
  const seeded = Number.isInteger(saved.market?.seed) ? game : {market: {seed: 0}, legacy: game.legacy};
  for (const [id, floor] of Object.entries(game.worlds)) {
    if (ENVIRONMENT.floors[id] && !floor.weather) floor.weather = freshWeather(weatherSeed(seeded, id), floor.time);
  }
  // Fuel a 2.7 tokamak had drawn into its injectors goes back into the
  // store, so nothing owned is lost or doubled.
  for (const floor of Object.values(game.worlds)) for (const b of floor.buildings) {
    if (!b.loaded) continue;
    for (const key of TOKAMAK_FUELS) game.fuel[key] += b.loaded[key] || 0;
    delete b.loaded;
  }
  // Last, with every floor linked, so the bonuses it reads are the real ones.
  linkGame(game);
  if (saved.balance !== SAVE_BALANCE) easeOldHighOutput(game);
  parseProgramme(game, saved.version === 3 ? saved.programme : undefined);
  parseFirstSteps(game, saved);
  return linkGame(game);
}
/* First steps from a save. A save from before them that is already past
   the opening (beyond Stage 1, an automatic splitter built, or Legacy
   used) has them all marked done, unpaid; a newer one keeps its list. */
function parseFirstSteps(game, saved) {
  const keys = FIRST_STEPS.map(step => step.key);
  if (Array.isArray(saved.firstSteps)) {
    game.firstSteps = [...new Set(saved.firstSteps.filter(key => keys.includes(key)))];
    return;
  }
  const pastOpening = game.programme.stage > 0 || game.legacy.resets > 0 ||
    Object.values(game.worlds).some(f => f.buildings.some(b => b.type === 'auto'));
  game.firstSteps = pastOpening ? keys : [];
}
/* The programme from a save. A save from before it has none: the player
   starts at Stage 1 with every objective read from what the save shows,
   and electricity generated is counted from what was sold (a sale needs
   the electricity first, so this never claims more than really happened)
   plus what is in storage. A spell at 125% cannot be known and must be
   run again. Anything that does not add up starts the programme afresh. */
function parseProgramme(game, saved) {
  const p = freshProgramme();
  game.programme = p;
  if (!saved || typeof saved !== 'object') {
    const maxPrice = ECONOMY.price.base + ECONOMY.price.waves.reduce((sum, [amplitude]) => sum + amplitude, 0);
    p.produced = game.bank.earned / (maxPrice * saleMultiplier(game.worlds.mainland)) +
      Object.values(game.worlds).reduce((sum, f) => sum + f.energy, 0);
    return;
  }
  if (Number.isInteger(saved.best) && saved.best >= 0 && saved.best <= PROGRAMME.length) p.best = saved.best;
  if (!Number.isInteger(saved.stage) || saved.stage < 0 || saved.stage > PROGRAMME.length) return;
  const claimed = Array.isArray(saved.claimed) ? saved.claimed : [];
  // Exactly the stages before this one, in order, or the save is not trusted.
  if (claimed.length !== saved.stage || claimed.some((key, i) => key !== PROGRAMME[i].key)) return;
  p.stage = saved.stage; p.claimed = claimed.slice(); p.best = Math.max(p.best, p.stage);
  for (const key of ['produced', 'sustain', 'perfect', 'sold']) if (validQuantity(saved[key])) p[key] = saved[key];
  if (validQuantity(saved.start?.produced) && saved.start.produced <= p.produced) p.start.produced = saved.start.produced;
  if (Number.isInteger(saved.start?.techs) && saved.start.techs >= 0 && saved.start.techs <= game.done.length) p.start.techs = saved.start.techs;
  for (const [id, value] of Object.entries(saved.reached || {})) if (value === true && id.length < 40) p.reached[id] = true;
}
/* Saves from before ventures keep the fresh ones. Anything that does not
   add up is dropped rather than refusing the whole save. */
function parseVentures(into, saved) {
  if (!saved || typeof saved !== 'object') return;
  if (Number.isInteger(saved.seed) && saved.seed >= 0 && saved.seed < 4294967296) into.seed = saved.seed;
  for (const kind of Object.keys(VENTURES.kinds)) {
    const count = saved.counts?.[kind];
    if (Number.isInteger(count) && count >= 0 && count < 1e9) into.counts[kind] = count;
  }
  if (validQuantity(saved.cooldownUntil)) into.cooldownUntil = Math.min(saved.cooldownUntil, Date.now() + VENTURES.cooldown * 1000);
  const a = saved.active;
  if (!a || !Object.hasOwn(VENTURES.kinds, a.kind)) return;
  const venture = VENTURES.kinds[a.kind], outcome = venture.outcomes.find(o => o[0] === a.outcome);
  const sane = outcome && validQuantity(a.stake) && a.stake <= venture.max && validQuantity(a.startedAt) && validQuantity(a.endsAt) &&
    a.endsAt - a.startedAt === venture.seconds * 1000 && Math.abs(a.payout - a.stake * outcome[2]) < 1e-6 * Math.max(1, a.stake) &&
    Number.isInteger(a.count) && Array.isArray(a.draws) && a.draws.length === 3 && a.draws.every(d => typeof d === 'number' && d >= 0 && d < 1);
  if (sane) into.active = {kind: a.kind, stake: a.stake, startedAt: a.startedAt, endsAt: a.endsAt, count: a.count, outcome: a.outcome,
    payout: a.stake * outcome[2], draws: a.draws.slice()};
}
function parseWorld(saved, id, doneList, version) {
  const bad = badSave;
  if (!saved || !Array.isArray(saved.buildings) || saved.buildings.length < 3 || saved.buildings.length > 20001) bad();
  const result = freshState(id);
  result.done = doneList;
  for (const key of ['energy', 'time', 'lastAutoSale', 'splitCount']) {
    const value = saved[key] ?? result[key];
    if (!validQuantity(value)) bad();
    result[key] = value;
  }
  if (result.lastAutoSale > result.time) bad();
  const ids = new Set(), used = new Set();
  // The extraction release saved this retired building alongside the rest of the plant.
  result.buildings = saved.buildings.filter(b => b?.type !== 'extractor').map(b => {
    if (!b || !Object.hasOwn(MACHINES, b.type) || !Number.isSafeInteger(b.id) || b.id < 1 || b.id > 1e9 || ids.has(b.id)) bad();
    if (!inConstructionRange(b.x, b.y)) bad();
    const spec = MACHINES[b.type];
    if (!machineAllowed(spec, id)) bad();
    const levelLimit = machineUpgrades(spec).length;
    if (!Number.isInteger(b.level) || b.level < 0 || b.level > levelLimit) bad();
    ids.add(b.id);
    for (const [x, y] of tiles(b.x, b.y, spec.size)) {
      const key = tileKey(x, y);
      if (used.has(key)) bad();
      used.add(key);
    }
    const building = {id: b.id, type: b.type, x: b.x, y: b.y, level: b.level};
    if (spec.cost && validQuantity(b.purchasedAt) && b.purchasedAt <= result.time) building.purchasedAt = b.purchasedAt;
    if (spec.cost && validQuantity(b.paidFlux)) building.paidFlux = b.paidFlux;
    if (isReactor(b.type)) {
      // Saves from before reactor heat have none of these: a cold reactor at 100%.
      newReactorFields(building);
      if (b.power !== undefined && !setReactorPower(building, b.power)) bad();
      if (b.heat !== undefined) {
        if (typeof b.heat !== 'number' || !Number.isFinite(b.heat)) bad();
        building.heat = clamp(b.heat, 0, ECONOMY.reactorHeat.shutdown);
      }
      building.shutdown = b.shutdown === true || building.heat >= ECONOMY.reactorHeat.shutdown;
      // Saves from before operating modes run in Standard.
      if (typeof b.mode === 'string') setReactorMode(building, b.mode);
      // Saves from before automatic control have no controller.
      building.controller = b.controller === true;
      building.auto = building.controller && b.auto === true;
      if (b.target !== undefined) setReactorTarget(building, b.target);
      // Component fittings (2.6). Older saves have none.
      building.shielded = b.shielded === true;
      building.enhanced = b.enhanced === true;
    }
    if (b.type === 'isotope') {
      // Saves from before 2.0 have no laboratories; a bad field is a bad save.
      newIsotopeFields(building);
      if (b.recipe !== undefined && !Object.hasOwn(ISOTOPES, b.recipe)) bad();
      if (b.status !== undefined && !['idle', 'running', 'paused'].includes(b.status)) bad();
      if (b.recipe !== undefined) building.recipe = b.recipe;
      if (b.status !== undefined) building.status = b.status;
      if (b.progress !== undefined) {
        if (!validQuantity(b.progress) || b.progress >= isotopeBatchEnergy(building.recipe)) bad();
        building.progress = building.status === 'idle' ? 0 : b.progress;
      }
      if (b.repeat !== undefined) building.repeat = b.repeat === true;
      // The recipe chosen for after this batch (2.4). Older saves have none.
      if (b.next != null) {
        if (!Object.hasOwn(ISOTOPES, b.next)) bad();
        if (building.status !== 'idle' && b.next !== building.recipe) building.next = b.next;
      }
    }
    if (b.type === 'fabricator') {
      // Materials processors (2.6), checked like laboratories.
      newFabricatorFields(building);
      if (b.recipe !== undefined && !Object.hasOwn(COMPONENTS, b.recipe)) bad();
      if (b.status !== undefined && !['idle', 'running', 'paused'].includes(b.status)) bad();
      if (b.recipe !== undefined) building.recipe = b.recipe;
      if (b.status !== undefined) building.status = b.status;
      if (b.progress !== undefined) {
        if (!validQuantity(b.progress) || b.progress >= componentBatchEnergy(building.recipe)) bad();
        building.progress = building.status === 'idle' ? 0 : b.progress;
      }
      if (b.repeat !== undefined) building.repeat = b.repeat === true;
      if (b.next != null) {
        if (!Object.hasOwn(COMPONENTS, b.next)) bad();
        if (building.status !== 'idle' && b.next !== building.recipe) building.next = b.next;
      }
      if (b.batchesLeft != null) {
        if (!Number.isSafeInteger(b.batchesLeft) || b.batchesLeft < 0 || b.batchesLeft > COMPONENT_RUN_MAX) bad();
        if (b.batchesLeft && (building.repeat || building.status === 'idle' ||
          building.next && (building.progress <= 0 || b.batchesLeft < 2))) bad();
        building.batchesLeft = b.batchesLeft;
      }
    }
    if (isFusion(b)) {
      // Fusion reactors (2.7, 2.8). A bad setting or state is a bad save;
      // a missing one takes the default.
      newTokamakFields(building);
      if (b.status !== undefined && !['offline', 'starting', 'running', 'shutdown'].includes(b.status)) bad();
      if (b.status !== undefined) building.status = b.status;
      for (const key of ['heating', 'confinement', 'plasma', 'stability', 'supply']) {
        if (b[key] === undefined) continue;
        if (!validQuantity(b[key]) || b[key] > 1) bad();
        building[key] = b[key];
      }
      setTokamakHeating(building, building.heating); setTokamakConfinement(building, building.confinement);
      for (const key of ['quench', 'clock', 'stableFor', 'positiveFor', 'controlClock', 'calmFor', 'waited', 'retries']) if (validQuantity(b[key])) building[key] = b[key];
      // A 2.7 tokamak kept fuel in its injectors. It goes back into the
      // plant's store when the save is read (parseGame), every gram of it.
      for (const key of TOKAMAK_FUELS) {
        const grams = b.type === 'tokamak' ? b.loaded?.[key] : undefined;
        if (grams === undefined) continue;
        if (!validQuantity(grams) || grams > 1e6) bad();
        (building.loaded || (building.loaded = {}))[key] = grams;
      }
      if (typeof b.reason === 'string' && b.reason.length < 40) building.reason = b.reason;
      for (const key of Object.keys(PLASMA_UPGRADES[b.type])) building.mods[key] = b.mods?.[key] === true;
      if (plasmaSpec(building).priorities) {
        // The commercial controller is part of the reactor: always fitted.
        building.auto = b.auto !== false;
        if (Object.hasOwn(plasmaSpec(building).priorities, b.priority)) building.priority = b.priority;
      } else {
        building.controller = b.controller === true;
        building.auto = building.controller && b.auto === true;
      }
    }
    // Wear (2.9). Older saves have none: as good as new.
    if (isWearable(b.type) && validQuantity(b.wear)) building.wear = Math.min(1, b.wear);
    // Teleporter and terminal (2.9): energy in so far and the field's supply.
    if (isTransport(building)) {
      newTransportFields(building);
      if (validQuantity(b.charge)) building.charge = Math.min(b.charge, spec.charge);
      if (validQuantity(b.supply)) building.supply = Math.min(1, b.supply);
      if (validQuantity(b.ready)) building.ready = Math.min(b.ready, TRANSPORT.jump);
    }
    if (b.type === 'fuelproc') {
      // Fusion fuel processors (2.5), checked like laboratories. Progress is
      // checked against the largest a batch can be, before any technology
      // cuts it; a batch already past a smaller size finishes on the next step.
      newFuelFields(building);
      if (b.recipe !== undefined && !Object.hasOwn(FUELS, b.recipe)) bad();
      if (b.status !== undefined && !['idle', 'running', 'paused'].includes(b.status)) bad();
      if (b.recipe !== undefined) building.recipe = b.recipe;
      if (b.status !== undefined) building.status = b.status;
      if (b.progress !== undefined) {
        if (!validQuantity(b.progress) || b.progress >= FUELS[building.recipe].rate * FUELS[building.recipe].time) bad();
        building.progress = building.status === 'idle' ? 0 : b.progress;
      }
      if (b.repeat !== undefined) building.repeat = b.repeat === true;
      if (b.next != null) {
        if (!Object.hasOwn(FUELS, b.next)) bad();
        if (building.status !== 'idle' && b.next !== building.recipe) building.next = b.next;
      }
      // 2.8.1: a stock target and the Advanced tritium processing fitting.
      if (b.target != null) {
        if (!validQuantity(b.target) || b.target > 1e6) bad();
        building.target = b.target;
      }
      building.advanced = b.advanced === true;
    }
    return building;
  });
  for (const original of STARTERS) {
    const starters = result.buildings.filter(b => b.type === original.type);
    if (starters.length !== 1 || starters[0].id !== original.id) bad();
  }
  const nextId = Math.max(3, ...ids) + 1;
  result.nextId = Number.isSafeInteger(saved.nextId) && saved.nextId >= nextId && saved.nextId <= 1e9 ? saved.nextId : nextId;
  if (Array.isArray(saved.discovered)) {
    for (const key of saved.discovered) {
      if (typeof key === 'string' && Object.hasOwn(MACHINES, key) && MACHINES[key].cost &&
          !result.discovered.includes(key)) result.discovered.push(key);
    }
  }
  for (const {type} of result.buildings) {
    if (MACHINES[type].cost && !result.discovered.includes(type)) result.discovered.push(type);
  }
  if (saved.research != null && saved.research.key !== 'extraction') {
    const {key, remaining} = saved.research;
    const legacyTime = Object.hasOwn(LEGACY_RESEARCH_TIME, key) ? LEGACY_RESEARCH_TIME[key] : null;
    const tech = Object.hasOwn(TECH, key) ? TECH[key] : null;
    const duration = version === 1 && legacyTime ? legacyTime : tech?.time;
    const limit = tech && duration === tech.time ? savedResearchLimit(key) : duration;
    if (!tech || !validQuantity(remaining) || remaining <= 0 || remaining > limit || done(result, key) ||
      (!legacyTime && researchStatus(result, key) !== 'available')) bad();
    result.projects.push({key, remaining: duration === tech.time ? remaining : remaining / duration * tech.time});
  }
  result.autoSell = saved.autoSell !== false;
  // Weather and maintenance (2.9). Older saves have none: the weather
  // starts now, with a seed from the plant's (set in parseGame), and a long
  // calm first. Anything that does not add up starts it afresh, never
  // refusing the save.
  if (result.weather) {
    const w = saved.weather;
    if (w && Number.isInteger(w.seed) && w.seed >= 0 && w.seed < 4294967296 && Number.isSafeInteger(w.index) && w.index >= 0 &&
        validQuantity(w.from) && w.from <= result.time && result.time - w.from <= 2 * (ENVIRONMENT.gap[1] + ENVIRONMENT.length[1])) result.weather = {seed: w.seed, index: w.index, from: w.from};
    else result.weather = null;
    if (validQuantity(saved.dust)) result.dust = Math.min(1, saved.dust);
    for (const key of Object.keys(ENVIRONMENT.floors[id].protections)) if (saved.protect?.[key] === true) result.protect[key] = true;
    result.autoService = saved.autoService !== false;
    if (validQuantity(saved.serviceClock)) result.serviceClock = Math.min(saved.serviceClock, ENVIRONMENT.wear.interval);
    if (validQuantity(saved.maintenance)) result.maintenance = saved.maintenance;
  }
  // The spell of positive fusion net in hand (2.8). Older saves have none.
  if (validQuantity(saved.fusionSpell)) result.fusionSpell = saved.fusionSpell;
  if (validQuantity(saved.pushedFor)) result.pushedFor = saved.pushedFor;
  return result;
}
