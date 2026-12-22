window.CM_RELEASE && window.CM_RELEASE.check('51afc49fc0', 'src/stages.js');
/* Ready-made plants to look at: add #stage-start, #stage-mid or #stage-end
   to the address (the older ?stage=mid works too). Nothing in them is saved, and the player's own plant is
   left exactly as it was. */
const STAGES = ['start', 'mid', 'end'];
function stagePlant(floor, list) {
  for (const [type, x, y, level = 0] of list) {
    const spec = MACHINES[type];
    const paidFlux = machineUpgrades(spec).slice(0, level).reduce((sum, stage) => sum + stage.cost, spec.cost);
    const building = newReactorFields({id: floor.nextId++, type, x, y, level, purchasedAt: 0, paidFlux});
    // A ready-made plant has been running a while, so its reactors are warm.
    if (isReactor(type)) building.heat = reactorRestingHeat(building.power);
    floor.buildings.push(building);
    if (!floor.discovered.includes(type)) floor.discovered.push(type);
  }
}
function stageStarters(floor, manual, battery, exchange) {
  [manual, battery, exchange].forEach((level, index) => { floor.buildings[index].level = level; });
}
function row(type, x, y, count, level, step = 1) {
  return Array.from({length: count}, (_, i) => [type, x + i * step, y, level]);
}
function buildStage(stage) {
  const game = freshGame();
  if (stage === 'mid') {
    game.done.push('atomic', 'switchgear', 'batteries', 'analysis', 'selling', 'efficiency', 'coolant', 'physics', 'industry',
      'loadBalancing', 'fieldTuning', 'cellBalancing', 'reactor2', 'labEfficiency', 'containment', 'distribution');
    const floor = game.worlds.mainland;
    stageStarters(floor, 2, 2, 2);
    stagePlant(floor, [...row('auto', -2, 3, 4, 2), ...row('storage', -1, -3, 3, 2),
      ['lab', -3, 0, 1], ['lab', -3, 1, 1], ['reactor', 4, 0, 1]]);
    game.projects.push({key: 'commercial', remaining: 520});
    game.bank.flux = 9200; game.bank.earned = 61000;
  }
  if (stage === 'end') {
    game.done.push(...Object.keys(TECH));
    linkGame(game);
    const {mainland, seren, corran} = game.worlds;
    stageStarters(mainland, 3, 4, 3);
    stagePlant(mainland, [...row('storage', -4, -3, 11, 4), ...row('auto', -3, 3, 8, 2),
      ['lab', -3, -1, 2], ['lab', -3, 0, 2], ['lab', -3, 1, 2], ['lab', -5, -1, 2], ['lab', -5, 0, 2],
      ['reactor', 4, -1, 1], ['reactor', 4, 1, 1], ['commercial', 7, -1, 1], ['commercial', 7, 1, 1],
      ['large', 10, -1, 1], ['advanced', 10, 3, 0], ['isotope', -1, 1, 0], ['isotope', 1, 1, 0], ['isostore', 0, 2, 1],
      ['fabricator', -2, -1, 0], ['fabricator', -2, 0, 0]]);
    // Two materials processors (2.6): precision components batch after batch, and one batch of shielding panels.
    const [precision, panels] = mainland.buildings.filter(b => b.type === 'fabricator').map(newFabricatorFields);
    Object.assign(precision, {recipe: 'precision', status: 'running', progress: 900, repeat: true});
    Object.assign(panels, {recipe: 'panels', status: 'running', progress: 200, repeat: false});
    Object.assign(game.components, {panels: 14, precision: 9, modules: 2});
    game.componentUpgrades.precision = 1;
    for (const b of mainland.buildings) if (b.type === 'commercial') b.shielded = true;
    mainland.buildings.find(b => b.type === 'large').enhanced = true;
    // Two isotope laboratories at work, one making batch after batch.
    const [c14, co60] = mainland.buildings.filter(b => b.type === 'isotope').map(newIsotopeFields);
    Object.assign(c14, {recipe: 'c14', status: 'running', progress: 40, repeat: true});
    Object.assign(co60, {recipe: 'co60', status: 'running', progress: 900, repeat: false});
    Object.assign(game.materials, {c14: 35, co60: 12, i131: 8, mo99: 20});
    stageStarters(seren, 3, 4, 3);
    stagePlant(seren, [['auto', 0, 3, 2], ['auto', 1, 3, 2], ...row('storage', -2, -3, 3, 4), ['lab', -3, 1, 2],
      ['tidal', 4, -2, 1], ['tidal', 5, -2, 1], ['tidal', 6, -2, 1], ['tidal', 7, -2, 1], ['tidal', 8, -2, 1],
      ['intake', 4, 0, 0], ['intake', 4, 1, 0], ['floating', 6, 0, 1]]);
    stageStarters(corran, 3, 4, 3);
    stagePlant(corran, [['auto', 0, 3, 2], ['auto', 1, 3, 2], ...row('storage', -2, -3, 3, 4), ['lab', -3, 1, 2],
      ...row('wind', 4, -3, 4, 1), ['solar', 4, -1, 1], ['solar', 6, -1, 1],
      ['observatory', 2, 1, 0], ['observatory', 2, 2, 0], ['gas', 4, 2, 1], ['fuelproc', 3, 0, 2], ['fuelproc', 3, -1, 0]]);
    // Two fusion fuel processors (2.5) by the gas-cooled reactor, both on Continuous.
    const [tritium, deuterium] = corran.buildings.filter(b => b.type === 'fuelproc').map(newFuelFields);
    Object.assign(tritium, {recipe: 'tritium', status: 'running', progress: 40000, repeat: true});
    Object.assign(deuterium, {recipe: 'deuterium', status: 'running', progress: 6000, repeat: true});
    // An experimental tokamak (2.7) beside them, burning steadily near its
    // sweet spot with Improved plasma heating fitted, and the first
    // milestone already reached, so the plasma controller can be bought.
    stagePlant(corran, [['tokamak', 8, -1, 0]]);
    const tokamak = newTokamakFields(corran.buildings.find(b => b.type === 'tokamak'));
    Object.assign(tokamak, {status: 'running', heating: .65, confinement: .6, plasma: .65, stability: .97, stableFor: 900, positiveFor: 0});
    tokamak.mods.heating = true;
    game.milestones.sustained = {at: Date.UTC(2026, 11, 7, 16)};
    // A commercial fusion reactor (2.8) on Dogger Park, where the export
    // limit has room for it, running at the Balanced priority. Both fusion
    // milestones reached; fuel for some hours.
    game.milestones.positive = {at: Date.UTC(2026, 11, 8, 11)};
    stagePlant(seren, [['fusionplant', 9, 0, 0]]);
    const plant = newTokamakFields(seren.buildings.find(b => b.type === 'fusionplant'));
    Object.assign(plant, {status: 'running', heating: .8, confinement: .55, plasma: .8, stability: .958, stableFor: 3600, positiveFor: 3600});
    plant.mods.magnets = true;
    Object.assign(game.fuel, {deuterium: 900, tritium: 60});
    // Fusion experiments (2.8.1): one level of plasma diagnostics finished,
    // and magnetic calibration a few minutes from its first level.
    Object.assign(game.fusionExperiments, {line: 'calibration'});
    game.fusionExperiments.levels.diagnostics = 1;
    game.fusionExperiments.progress.calibration = FUSION_EXPERIMENT_WORK - 120;
    // Enough Flux and parts to try every fusion purchase: a second tokamak
    // and a commercial fusion reactor on other floors, every fusion upgrade
    // and Advanced tritium processing on both processors, so none of them
    // is greyed out or hidden.
    Object.assign(game.components, {modules: 90, precision: 160, panels: 150});
    game.bank.flux = 280000000; game.bank.earned = 360000000;
    Object.assign(game.legacy, {points: 4, total: 6, resets: 1, past: 7200000, perks: {notes: 1}});
    // The terrestrial transport network (2.9): the Central Teleporter on the
    // Mainland and a terminal on Dogger Park, both energised, so travel can
    // be tried at once. The Gobi Desert has no terminal yet, and there is
    // Flux and parts enough to build it.
    stagePlant(mainland, [['teleporter', 14, 0, 0]]);
    stagePlant(seren, [['terminal', 2, 1, 0]]);
    for (const floor of [mainland, seren]) for (const b of floor.buildings) if (isTransport(b)) { newTransportFields(b); b.charge = MACHINES[b.type].charge; b.ready = TRANSPORT.jump; }
    game.network.first = {at: Date.UTC(2026, 11, 14, 18), from: 'mainland', to: 'seren'};
    game.network.jumps = 3;
    // Weather (2.9): some wear on Dogger Park's machines, anti-corrosion
    // treatment fitted there, and dust settled in the Gobi Desert.
    seren.protect.anticorrosion = true;
    for (const b of seren.buildings) if (isWearable(b.type)) b.wear = .08 + (b.id % 5) * .04;
    for (const b of corran.buildings) if (isWearable(b.type)) b.wear = .05 + (b.id % 4) * .03;
    corran.dust = .18;
    // Every machine is known on every floor where it can stand, so the
    // construction list shows them all rather than "???".
    for (const [id, floor] of Object.entries(game.worlds)) {
      for (const [type, spec] of Object.entries(MACHINES)) {
        if (spec.cost && machineAllowed(spec, id) && !floor.discovered.includes(type)) floor.discovered.push(type);
      }
    }
  }
  // A few things found already, so the collection has something in it.
  const found = {mid: ['atomicResonance', 'improvedConductivity', 'neutronEfficiency'],
    end: ['atomicResonance', 'improvedConductivity', 'efficientStorage', 'neutronEfficiency', 'thermalStability',
      'researchCalibration', 'isotopeAnomaly', 'industrialBreakthrough', 'quantumResonance', 'exoticParticleDiscovery']}[stage] || [];
  found.forEach((id, i) => { game.discoveries[id] = {at: Date.UTC(2026, 10, 2 + i * 2, 10 + i)}; });
  for (const floor of Object.values(game.worlds)) {
    floor.time = 900; floor.lastAutoSale = 900;
    floor.energy = stage === 'start' ? 0 : totalCapacity(floor) * .4;
  }
  // A ready-made plant is past the opening: no First steps to pay.
  if (stage !== 'start') game.firstSteps = FIRST_STEPS.map(step => step.key);
  // And past the programme stages a plant like it would have claimed, with
  // their rewards (2.8.2): before, both showed Atomic foundations.
  const passed = {mid: 2, end: PROGRAMME.length}[stage] || 0;
  if (passed) {
    const p = game.programme;
    p.claimed = PROGRAMME.slice(0, passed).map(item => item.key);
    p.stage = p.best = passed;
    p.start = {produced: 0, techs: game.done.length};
    game.worlds.mainland.splitCount = 40;
  }
  // The weather on the finished plant (2.9): a severe offshore storm two and
  // a half minutes old on Dogger Park, and a severe dust storm forecast for
  // the Gobi Desert in two and a half minutes. Fixed seeds, so it is the
  // same every time.
  if (stage === 'end') {
    const {seren, corran} = game.worlds;
    for (const floor of [seren, corran]) { floor.time = 4000; floor.lastAutoSale = 4000; }
    seren.weather = {seed: 2, index: 1, from: 4000 - 150 - 1674.704283569008};
    corran.weather = {seed: 17, index: 1, from: 4000 + 150 - 2389.6605004090816};
    for (const floor of [seren, corran]) { floor.env = null; weatherUpdate(floor); }
  }
  // Links what stagePlant placed, such as a fusion reactor's experiment results.
  linkGame(game);
  // A running fusion machine starts at the output its settings settle at,
  // not none: before, the first frame showed Dogger Park losing electricity.
  for (const floor of Object.values(game.worlds)) for (const b of floor.buildings) {
    if (isFusion(b) && tokamakLive(b)) { const f = tokamakForecast(floor, b); b.gross = f.gross; b.burn = f.burn; }
  }
  return game;
}

/* The Gobi shortcut uses the end plant only. These are repeatable examples
   like the two fixed spells above. Let the simulation calculate the gap,
   wind, temperature, duration and effects, including the next forecast. */
const GOBI_SAMPLES = {dust: [4, 2, 6], heat: [10, 3, 9], cold: [7, 8, 1]};
function stageWeather(floor, kind, severity) {
  const seed = kind === 'clear' ? GOBI_SAMPLES.dust[1] : GOBI_SAMPLES[kind]?.[severity];
  if (!Number.isInteger(seed) || floor.world !== 'corran') return;
  const w = {seed, index: 1, from: floor.time};
  const spell = weatherSpell(floor, w, w.index, {});
  if (kind !== 'clear') w.from -= spell.gap + 150;
  floor.weather = w;
  floor.env = null;
  weatherUpdate(floor);
}
