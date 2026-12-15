/* Critical Mass 3D: the bridge between Godot and the original game's rules.

   The page loads powerworks/src/data.js, sim.js, stages.js and library.js
   unchanged; this file is the only new JavaScript. It owns `game`, steps it
   the way the original's frame loop does (advancePlant), and gives Godot
   three things through window.CM, all as strings or numbers:
   - view(): what to draw, as JSON, asked for about ten times a second;
   - panel(kind, arg): the words and buttons of a panel, as JSON, built with
     the original's own functions so the wording matches;
   - act(json): something the player did, done with the same rule function
     the original's interface calls, in the same way.
   Saves use the original format under their own key, so the two versions
   never overwrite each other; a plant can be brought over from the original.
   Where it copies a few lines of glue from powerworks/src/ui.js (a split,
   a placement, a sale), it says so. */
(function () {
  'use strict';
  const SAVE_3D = 'critical-mass-3d.v1', SAVE_ORIGINAL = 'critical-mass-powerworks.v1';
  const notices = [];
  const say = text => { notices.push(String(text)); if (notices.length > 12) notices.shift(); };

  /* Number words, as in powerworks/src/ui.js. */
  function amount(value, precision = 0) {
    for (const [n, suffix] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e4, 'K']]) {
      if (Math.abs(value) >= n) return (value / (n === 1e4 ? 1e3 : n)).toFixed(1) + suffix;
    }
    return value.toLocaleString('en-US', {minimumFractionDigits: precision, maximumFractionDigits: precision});
  }
  const money = (n, precision = 2) => 'ϟ' + amount(n, precision);
  const machineName = b => b.type === 'reactor' && b.level ? 'Experimental reactor MK-II' : MACHINES[b.type].name;
  const machineStage = b => machineUpgrades(MACHINES[b.type])[b.level - 1]?.stage || MACHINES[b.type].baseStage || (b.type === 'reactor' ? 'MK-I' : 'Standard');
  /* ui.js timingPosition: where the marker is on the timing bar, 0 to 1. */
  function timingPosition(time, period) {
    const cycle = (time / period + .12) % 1;
    return 1 - Math.abs(cycle * 2 - 1);
  }
  function formatTime(seconds) {
    seconds = Math.floor(seconds);
    if (seconds < 60) return seconds + ' s';
    if (seconds >= 3600) return Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm';
    return Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
  }

  /* Which plant: a ready-made one (#stage-end), this version's save, or new. */
  const stageAsked = () => location.hash.startsWith('#stage-') ? location.hash.slice(7) : new URLSearchParams(location.search).get('stage');
  const viewing = STAGES.find(stage => stage === stageAsked()) || '';
  let game = freshGame(), saveBroken = false, awayText = '';
  if (viewing) game = buildStage(viewing);
  else {
    try {
      const raw = localStorage.getItem(SAVE_3D);
      if (raw) {
        game = parseGame(raw);
        if (Number.isFinite(game.savedAt)) {
          const away = (Date.now() - game.savedAt) / 1000;
          if (away > 60) awayText = awaySummary(offlineProgress(game, away));
        }
      }
    } catch { saveBroken = true; game = freshGame(); say('This version\'s save could not be read. It is kept, and autosave is off until you start again or bring a plant over.'); }
  }
  let state = game.worlds[game.current];
  const show = id => { if (game.worlds[id]) { game.current = id; state = game.worlds[id]; } };
  function awaySummary(s) {
    return 'While you were away (' + formatTime(s.counted) + ' counted): ' + energyText(s.produced) + ' made, ' + money(s.flux) + ' earned' +
      (s.arrived ? ', and you arrived at ' + siteName(s.arrived) : '') + '.';
  }
  function save() {
    if (viewing || saveBroken) return false;
    try { localStorage.setItem(SAVE_3D, serializeGame(game)); return true; } catch { return false; }
  }

  /* The frame loop's callbacks, as ui.js has them, reduced to notices. */
  const here = {
    complete: key => {
      const opened = Object.keys(WORLDS).find(id => WORLDS[id].tech === key);
      if (opened) linkGame(game);
      say(opened ? cap(siteName(opened)) + ' is open. Switch site at the top left.' : 'Research complete · ' + TECH[key].name);
      save();
    },
    sale: () => {},
    shutdown: (b, floor) => say(machineName(b) + (floor === state ? '' : ' on ' + siteName(floor.world)) + ' shut down at ' + ECONOMY.reactorHeat.shutdown + '. Restart it below ' + ECONOMY.reactorHeat.restartBelow + '.'),
    discovery: id => say('Scientific discovery: ' + (DISCOVERIES[id]?.name || id)),
    tokamak: (b, floor, what) => { if (what === 'shutdown') say(machineName(b) + ' shut down safely'); },
    milestone: key => say('Fusion milestone: ' + FUSION_MILESTONES[key].name),
    fusionExperiment: key => say('Experiment result: ' + FUSION_EXPERIMENTS[key].name),
    weather: (floor, phase, kind, severity) => {
      const name = ENVIRONMENT.severities[severity].name + ' ' + ENVIRONMENT.floors[floor.world].hazards[kind].name.toLowerCase(), where = siteName(floor.world);
      say(phase === 'warning' ? 'Forecast for ' + where + ': ' + name + ' soon.' : phase === 'hazard' ? cap(name) + ' at ' + where + '.' : 'The weather at ' + where + ' has cleared.');
    }
  };
  const elsewhere = Object.assign({}, here, {sale: undefined});
  let clock = 0, lastSave = 0, lastWall = Date.now(), lastSplit = -10, splitText = '';

  /* One frame. Long gaps (a tab asleep) count as time away, as in ui.js. */
  function step(dt) {
    const now = Date.now(), gap = (now - lastWall) / 1000;
    lastWall = now;
    if (gap > 60) { const s = offlineProgress(game, gap, {from: now - gap * 1000}); awayText = awaySummary(s); state = game.worlds[game.current] || game.worlds.mainland; return 0; }
    let pending = Math.min(Math.max(Number(dt) || 0, 0), 1);
    clock += pending;
    while (pending > 0) {
      const d = Math.min(.5, pending);
      const arrived = advancePlant(game, d, here, elsewhere);
      if (arrived) { say('Arrived at ' + siteName(arrived) + '. You are here in person: it runs in full.'); save(); }
      pending -= d;
    }
    if (clock - lastSave > 10) { lastSave = clock; save(); }
    stepCrew(Math.min(Math.max(Number(dt) || 0, 0), .1));
    return 0;
  }

  /* Ruben and Jimmy, moved by the original ruben.js and jimmy.js, on the
     mainland only, as in the original. Not saved, as in the original. */
  let ruben = null, jimmy = null;
  function stepCrew(dt) {
    if (game.current !== 'mainland' || typeof freshRuben !== 'function') return;
    const floor = game.worlds.mainland;
    if (!ruben) ruben = freshRuben(floor.buildings);
    stepRuben(ruben, floor.buildings, dt);
    if (typeof freshJimmy !== 'function') return;
    if (!jimmy) jimmy = freshJimmy();
    stepJimmy(jimmy, ruben, floor.buildings, dt);
  }
  function crewView() {
    if (game.current !== 'mainland' || !ruben) return null;
    const r = ruben, j = jimmy;
    return {ruben: {x: r.x, y: r.y, z: r.z || 0, heading: r.heading, mode: r.mode, phase: r.phase || 0, gallop: r.gallop || 0},
      jimmy: j && j.mode !== 'away' && !j.hidden ? {x: j.x, y: j.y, z: j.z || 0, heading: j.heading, mode: j.mode, phase: j.phase || 0, step: j.step || 0, fade: j.fade ?? 1, rope: j.rope || 0, ropeX: j.ropeX, ropeY: j.ropeY} : null};
  }

  /* What Godot draws. */
  function glowOf(b) {
    const spec = MACHINES[b.type];
    if (isReactor(b.type)) return b.shutdown ? 0 : Math.max(.15, Math.min(1, (b.heat ?? 20) / 100));
    if (isFusion(b)) return Math.min(1, (b.plasma || 0) * (b.burn || 0) * 1.4);
    if (isTransport(b)) return transportOnline(b) ? 1 : (b.charge || 0) / spec.charge * .5;
    if (b.status) return b.status === 'running' && !b.hold ? 1 : 0;
    if (b.type === 'manual') return Math.max(0, 1 - (clock - lastSplit) * 2.5);
    return spec.rate ? 1 : 0;
  }
  function heatColour(b) {
    if (!isReactor(b.type)) return '';
    if (b.shutdown) return 'off';
    const s = reactorStatus(b);
    return s === 'Stable' ? 'stable' : s === 'Hot' ? 'hot' : 'overheating';
  }
  function view() {
    state = game.worlds[game.current];
    const env = state.env || {};
    const fill = Math.min(1, state.energy / Math.max(1, totalCapacity(state)));
    const n = game.network;
    const out = {
      site: game.current, viewing, hud: {flux: money(state.bank.flux, 2), energy: energyText(Math.floor(state.energy * 10) / 10), capacity: energyText(totalCapacity(state)),
        fill, output: powerText(effectiveOutput(state))},
      sites: Object.keys(game.worlds).map(id => ({id, name: WORLDS[id].name, rate: powerText(effectiveOutput(game.worlds[id])), here: presentAt(n, id)})),
      presence: n.journey ? 'On the way to ' + siteName(n.journey.to) + ' ' + journeyWay(n.journey.from, n.journey.to) + ' · ' + Math.ceil(n.journey.left) + ' s' :
        presentAt(n, game.current) ? 'You are here in person · full output' : 'Remote view · you are at ' + siteName(n.location) + ' · running at ' + Math.round(remoteEfficiency(game.done) * 100) + '%',
      canTravelHere: !journeyBlocker(game, game.current), travelHere: journeyBlocker(game, game.current) ? '' : 'Travel here ' + journeyWay(n.location, game.current) + ' · ' + Math.round(journeySeconds(n.location, game.current) / 60) + ' min, free',
      weather: {phase: env.phase || 'calm', kind: env.kind || '', intensity: env.intensity || 0, wind: env.wind || 0, waves: env.waves || 0, temp: env.temp ?? 15, dust: state.dust || 0, solar: env.solarFactor ?? 1,
        line: weatherText(state)},
      buildings: state.buildings.map(b => {
        const spec = MACHINES[b.type];
        return {id: b.id, type: b.type, x: b.x, y: b.y, size: spec.size, level: b.level || 0, glow: glowOf(b), heat: heatColour(b),
          spin: (spec.rate || b.status === 'running' || isTransport(b)) && !b.shutdown ? (b.type === 'wind' ? (env.windFactor ?? 1) : 1) : 0,
          fill: spec.capacity ? fill : b.type === 'isostore' ? Math.min(1, isotopeStock(game.materials) / Math.max(1, isotopeCapacity(state))) : 0,
          wear: b.wear || 0, steam: isTower(b.type) && (state.coolingSupply ?? 1) > .05 ? 1 : 0};
      }),
      crew: crewView(),
      notices: notices.splice(0),
      away: awayText
    };
    awayText = '';
    return JSON.stringify(out);
  }
  function weatherText(floor) {
    const env = floor.env;
    if (!env || !weatherClimate(floor)) return 'Sheltered · no weather hazards';
    const name = k => ENVIRONMENT.floors[floor.world].hazards[k].name;
    if (env.phase === 'hazard') return ENVIRONMENT.severities[env.severity].name + ' ' + name(env.kind).toLowerCase() + ' · wind ' + Math.round(env.wind) + ' m/s';
    if (env.phase === 'warning') return 'Forecast: ' + ENVIRONMENT.severities[env.forecastSeverity].name.toLowerCase() + ' ' + name(env.forecast).toLowerCase() + ' soon';
    return (floor.world === 'seren' ? 'Calm seas' : 'Clear') + ' · wind ' + Math.round(env.wind) + ' m/s';
  }

  /* Panels: words, rows and buttons, made from the original's functions. */
  const btn = (act, label, opts = {}) => Object.assign({act, label, right: '', disabled: false, note: ''}, opts);
  function machinePanel(id) {
    const b = state.buildings.find(x => x.id === Number(id));
    if (!b) return {title: '', closed: true};
    const spec = MACHINES[b.type], rows = [], buttons = [];
    const p = {title: machineName(b), subtitle: machineStage(b) + ' · ' + WORLDS[state.world].name, text: spec.description || '', rows, buttons, accent: spec.color};
    const capacity = totalCapacity(state);
    if (b.type === 'manual') {
      const profile = manualProfile(state);
      p.timing = {pos: timingPosition(clock, profile.period), clock, period: profile.period, good: profile.good, perfect: profile.perfect};
      rows.push(['Normal', energyText(ECONOMY.manualYields[0] * profile.output)], ['Good', energyText(ECONOMY.manualYields[1] * profile.output)], ['Perfect', energyText(ECONOMY.manualYields[2] * profile.output)]);
      buttons.push(btn('split', 'Split atom', {disabled: state.energy >= capacity - .0001, right: 'Space'}));
      p.note = state.energy >= capacity - .0001 ? 'Storage full · Visit the Flux Exchange' : splitText || 'Split as the marker crosses the target.';
    } else if (spec.capacity) {
      rows.push(['Stored', energyText(Math.floor(state.energy * 10) / 10)], ['Capacity', energyText(capacity)], ['This bank', energyText(machineCapacity(b) * capacityMultiplier(state))]);
    } else if (b.type === 'exchange') {
      const price = marketPrice(state.time) * saleMultiplier(state), rate = automaticSaleRate(state);
      rows.push(['Price', money(price)], ['Stored', energyText(state.energy)], ['Value', money(state.energy * price)]);
      for (const f of [.25, .5, 1]) buttons.push(btn('sell:' + f, 'Sell ' + Math.round(f * 100) + '%', {disabled: state.energy < .001}));
      buttons.push(btn('autosell', state.autoSell ? 'Pause automatic orders' : 'Resume automatic orders', {disabled: !rate}));
      p.note = !rate ? 'Build an automatic splitter to start standing orders.' : !state.autoSell ? 'Automatic orders paused' :
        (done(state, 'selling') ? 'Auto-selling' : 'Standing orders at a discount') + ' · up to ' + powerText(rate);
    } else if (isReactor(b.type)) {
      rows.push(['Status', reactorStatus(b)], ['Temperature', String(Math.floor(b.heat ?? 20))], ['Power', Math.round((b.power ?? 1) * 100) + '%'], ['Output', powerText(machineOutput(state, b))],
        ['Settles at', b.shutdown ? 'Off' : String(Math.round(Math.min(ECONOMY.reactorHeat.shutdown, reactorTargetHeat(state, b))))]);
      buttons.push(btn('power:-1', 'Power −5%', {disabled: !!b.shutdown}), btn('power:1', 'Power +5%', {disabled: !!b.shutdown}));
      if (b.shutdown) buttons.push(btn('restart', 'Restart reactor', {disabled: !canRestartReactor(b), note: canRestartReactor(b) ? '' : 'Cool below ' + ECONOMY.reactorHeat.restartBelow}));
    } else if (spec.rate) {
      rows.push(['Output', powerText(machineOutput(state, b))]);
    } else if (isTower(b.type)) {
      rows.push(['Cooling', String(towerStats(b).cooling)], ['Draw', powerText(towerStats(b).draw)]);
    } else if (b.type === 'lab') {
      rows.push(['Research network', networkSpeed(state).toFixed(1) + '×'], ['Projects', state.projects.map(x => TECH[x.key].name).join(', ') || 'None']);
      buttons.push(btn('open:research', 'Open research', {right: 'R'}));
    } else if (isTransport(b)) {
      rows.push(['Status', !transportCharged(b) ? 'Energising ' + Math.floor((b.charge || 0) / spec.charge * 100) + '%' : !transportOnline(b) ? 'Low power' : 'Online'],
        ['Jump ready', Math.min(100, Math.floor((b.ready || 0) / TRANSPORT.jump * 100)) + '%']);
      if (transportOnline(b)) buttons.push(btn('open:jump:' + b.id, 'Teleport from here'));
    } else if (b.status !== undefined) {
      rows.push(['Status', b.status + (b.hold ? ' · waiting: ' + b.hold : '')], ['Making', b.recipe || 'nothing']);
      if (b.type === 'isotope') buttons.push(btn('line:' + (b.status === 'running' ? 'stop' : 'start'), b.status === 'running' ? 'Stop' : 'Start ' + (ISOTOPES[b.recipe]?.name || '')));
      if (b.type === 'fuelproc') buttons.push(btn('line:' + (b.status === 'running' ? 'stop' : 'start'), b.status === 'running' ? 'Stop' : 'Start ' + (FUELS[b.recipe]?.name || '')));
      if (b.type === 'fabricator') buttons.push(btn('line:' + (b.status === 'running' ? 'stop' : 'start'), b.status === 'running' ? 'Stop' : 'Start ' + (COMPONENTS[b.recipe]?.name || '')));
    }
    if (b.wear > 0) rows.push(['Wear', Math.round(b.wear * 100) + '%']);
    const up = upgradeInfo(state, b);
    if (up) {
      const blocker = up.tech && !done(state, up.tech) ? 'Requires ' + TECH[up.tech].name : '';
      buttons.push(btn('upgrade', up.name || 'Upgrade', {right: money(up.cost, 0), disabled: !!blocker || state.bank.flux < up.cost, note: blocker}));
    }
    if (spec.cost && b.type !== 'manual') {
      const quote = dismantleQuote(state, b);
      buttons.push(btn('dismantle', 'Dismantle', {right: '+' + money(quote.amount), danger: true}));
    }
    return p;
  }
  function buildPanel() {
    const rows = [];
    for (const [type, spec] of Object.entries(MACHINES)) {
      if (!spec.cost || !machineAllowed(spec, state.world) || !discoverConstruction(state, type)) continue;
      const blocker = constructionBlocker(state, type), short = state.bank.flux < spec.cost;
      rows.push({type, name: spec.name, cost: money(spec.cost, 0), size: spec.size, color: spec.color, disabled: !!blocker || short,
        note: blocker || (short ? 'Need ' + money(spec.cost - state.bank.flux) + ' more' : spec.short || '')});
    }
    return {title: 'Construction', items: rows};
  }
  function researchPanel() {
    const items = [];
    for (const [key, t] of Object.entries(TECH)) {
      const status = researchStatus(state, key);
      if (status === 'locked' && !t.pre.every(p => done(state, p) || runningProject(state, p))) continue;
      const project = runningProject(state, key);
      items.push({key, name: t.name, branch: BRANCHES[t.branch], status, cost: money(t.flux, 0), time: formatTime(t.time), effect: t.effect,
        progress: project ? 1 - project.remaining / t.time : status === 'done' ? 1 : 0, disabled: status !== 'available' || state.bank.flux < t.flux});
    }
    const order = {running: 0, available: 1, locked: 2, done: 3};
    items.sort((a, b) => order[a.status] - order[b.status] || TECH[a.key].branch - TECH[b.key].branch || TECH[a.key].col - TECH[b.key].col);
    return {title: 'Research', speed: networkSpeed(state).toFixed(1) + '× research network', items};
  }
  function travelPanel() {
    const n = game.network;
    return {title: 'Travel', presence: JSON.parse(view()).presence, items: Object.keys(WORLDS).map(id => ({id, name: WORLDS[id].name, open: !!game.worlds[id],
      here: presentAt(n, id), note: !game.worlds[id] ? 'Research ' + TECH[WORLDS[id].tech].name + ' to open it' : presentAt(n, id) ? 'You are here in person' : n.journey ? (n.journey.to === id ? 'On the way' : '') :
        'Travel ' + journeyWay(n.location, id) + ' · ' + Math.round(journeySeconds(n.location, id) / 60) + ' min, free', canGo: !journeyBlocker(game, id)}))};
  }
  function jumpPanel(id) {
    const b = state.buildings.find(x => x.id === Number(id)), n = game.network;
    if (!b || !isTransport(b)) return {closed: true};
    const site = state.world, here = presentAt(n, site);
    const items = Object.keys(WORLDS).filter(x => x !== site).map(x => ({id: x, name: WORLDS[x].name, reason: here ? routeBlocker(game, x) : 'You are at ' + siteName(n.location)}));
    return {title: b.type === 'teleporter' ? 'Central Teleporter' : 'Teleportation terminal', site: WORLDS[site].name, here,
      location: n.journey ? 'On the way to ' + WORLDS[n.journey.to].name : WORLDS[n.location].name + ', in person',
      energy: energyText(TRANSPORT.jump) + ' from this ring · ' + Math.min(100, Math.floor((b.ready || 0) / TRANSPORT.jump * 100)) + '% stored',
      energyBlocker: here ? energyBlocker(game) : '', items};
  }
  function panel(kind, arg) {
    state = game.worlds[game.current];
    const p = kind === 'machine' ? machinePanel(arg) : kind === 'build' ? buildPanel() : kind === 'research' ? researchPanel() :
      kind === 'travel' ? travelPanel() : kind === 'jump' ? jumpPanel(arg) : {title: ''};
    return JSON.stringify(p);
  }

  /* What the player does: the same rule functions as the original's buttons. */
  function act(raw) {
    const a = typeof raw === 'string' ? JSON.parse(raw) : raw;
    state = game.worlds[game.current];
    const b = a.id !== undefined ? state.buildings.find(x => x.id === Number(a.id)) : null;
    let ok = false;
    switch (a.do) {
      case 'split': { // ui.js splitAtom, without the sound and the pop
        if (!b || b.type !== 'manual' || clock - lastSplit < ECONOMY.splitCooldown) break;
        if (state.energy >= totalCapacity(state) - .0001) { splitText = 'Storage full. Sell electricity at the exchange.'; break; }
        const profile = manualProfile(state), offset = Math.abs(timingPosition(clock, profile.period) - .5);
        const tier = offset <= profile.perfect / 2 ? 2 : offset <= profile.good / 2 ? 1 : 0;
        const produced = gainEnergy(state, ECONOMY.manualYields[tier] * profile.output * floorShare(state));
        if (tier === 2) game.programme.perfect = (game.programme.perfect || 0) + 1;
        lastSplit = clock; state.splitCount++;
        splitText = ['Normal', 'Good', 'Perfect'][tier] + ' · +' + energyText(produced);
        const found = manualDiscovery(game, clock);
        if (found) here.discovery(found);
        ok = tier + 1; break;
      }
      case 'sell': { const r = sellEnergy(state, Number(a.fraction)); say('Sold ' + energyText(r.amount) + ' for ' + money(r.proceeds)); ok = true; break; }
      case 'autosell': state.autoSell = !state.autoSell; ok = true; break;
      case 'build': {
        const reason = validPlacement(state, a.type, Number(a.x), Number(a.y));
        if (reason) { say(reason); break; }
        const made = construct(state, a.type, Number(a.x), Number(a.y));
        if (made) { say(machineName(made) + ' online'); ok = made.id; }
        break;
      }
      case 'move': { // as world.js finishRelocation
        if (!b) break;
        const map = occupied(state.buildings);
        ok = relocateBuilding(b, Number(a.x), Number(a.y), map);
        if (!ok) say(validRelocation(b, Number(a.x), Number(a.y), map));
        break;
      }
      case 'upgrade': if (b && upgradeBuilding(state, b)) { say(machineName(b) + ' · ' + machineStage(b)); ok = true; } break;
      case 'dismantle': if (b) { const q = dismantleBuilding(state, b.id); if (q) { say('Dismantled for ' + money(q.amount ?? q)); ok = true; } } break;
      case 'power': if (b && isReactor(b.type)) ok = setReactorPower(b, (b.power ?? 1) + Number(a.by) * ECONOMY.reactorHeat.powerStep); break;
      case 'restart': if (b && restartReactor(b)) { say(machineName(b) + ' restarted'); ok = true; } break;
      case 'line': {
        if (!b) break;
        const start = a.what === 'start';
        if (b.type === 'isotope') ok = start ? startIsotope(b) : stopIsotope(b);
        if (b.type === 'fuelproc') ok = start ? startFuel(b) : stopFuel(b);
        if (b.type === 'fabricator') ok = start ? startComponent(b) : stopComponent(state, b);
        break;
      }
      case 'research': if (startResearch(state, a.key)) { say('Research started · ' + TECH[a.key].name); ok = true; } break;
      case 'site': show(a.site); ok = true; break;
      case 'travel': if (startJourney(game, a.site)) { say('Setting off ' + journeyWay(game.network.journey.from, a.site) + ' to ' + siteName(a.site)); ok = true; } else say(journeyBlocker(game, a.site)); break;
      case 'jump': {
        const why = travelBlocker(game, a.site);
        if (why) { say(why + '. Nothing has been taken.'); break; }
        const j = travel(game, a.site);
        if (j) { show(a.site); say((j.first ? 'First teleportation, recorded for good · ' : '') + 'Arrived at ' + siteName(a.site) + ' · ' + energyText(j.energy)); ok = true; }
        break;
      }
      case 'home': if (returnHome(game)) { show(TRANSPORT.home); say('Back on the Mainland'); ok = true; } break;
      case 'import': {
        try {
          const raw = localStorage.getItem(SAVE_ORIGINAL);
          if (!raw) { say('No plant from the original game in this browser.'); break; }
          game = parseGame(raw); state = game.worlds[game.current]; saveBroken = false; say('Your plant from the original game is here. The original keeps its own copy.'); ok = true;
        } catch (e) { say('The original game\'s save could not be read: ' + e.message); }
        break;
      }
      case 'new': game = freshGame(); state = game.worlds.mainland; saveBroken = false; say('New plant started'); ok = true; break;
    }
    if (ok && !viewing) save();
    return JSON.stringify({ok: !!ok, value: ok});
  }

  function canPlace(type, x, y) { state = game.worlds[game.current]; return validPlacement(state, type, Number(x), Number(y)) || ''; }

  /* For testing from the browser console: CM.lookAt(x, y, distance) points
     the camera at a tile, CM.crew() hands back the live Ruben and Jimmy. */
  let look = '';
  window.CM = {step, view, panel, act: raw => act(raw), canPlace, save: () => save(),
    lookAt: (x, y, d = 8) => { look = JSON.stringify({x, y, d}); }, look: () => { const l = look; look = ''; return l; },
    crew: () => ({ruben, jimmy}), hasOriginal: () => { try { return !!localStorage.getItem(SAVE_ORIGINAL); } catch { return false; } }};
})();
