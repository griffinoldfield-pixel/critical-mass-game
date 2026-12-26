window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/data.js');
/* Fixed prices in Flux, power in E/s, and research durations in seconds. */

/* Units on screen (2.4). Inside, the game counts energy in E and power in
   E a second, as it always has. On screen one E is one kilowatt-hour, so one
   E a second is 3.6 megawatts. Watts are power, the rate; watt-hours are
   energy, the amount. Every electricity figure the player sees goes through
   these two, so the prefix always fits the size. */
const ENERGY_PREFIXES = [[1e12, 'TWh'], [1e9, 'GWh'], [1e6, 'MWh'], [1e3, 'kWh'], [1, 'Wh']];
const POWER_PREFIXES = [[1e12, 'TW'], [1e9, 'GW'], [1e6, 'MW'], [1e3, 'kW'], [1, 'W']];
const WATT_HOURS_PER_E = 1000, WATTS_PER_E_PER_SECOND = 3.6e6;
/* Three figures at most: 3.6, 36, 360. Trailing zeros go. */
function unitNumber(value) {
  const size = Math.abs(value), digits = size >= 100 ? 0 : size >= 10 ? 1 : 2;
  // A sliver either side of nought reads as 0, never as -0.
  if (size < .5 / 10 ** digits) return '0';
  return value.toLocaleString('en-GB', {minimumFractionDigits: 0, maximumFractionDigits: digits});
}
function scaledUnit(value, prefixes) {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) return '0 ' + prefixes[prefixes.length - 2][1];
  for (const [size, unit] of prefixes) {
    // 999.6 kWh would show as 1,000 kWh; it is 1 MWh.
    if (Math.abs(value) >= size * .9995 || size === 1) return unitNumber(value / size) + ' ' + unit;
  }
}
/* Energy in E as kWh, MWh and so on: 1 E = 1 kWh. */
const energyText = e => scaledUnit(e * WATT_HOURS_PER_E, ENERGY_PREFIXES);
/* Power in E a second as kW, MW and so on: 1 E/s = 3.6 MW. */
const powerText = rate => scaledUnit(rate * WATTS_PER_E_PER_SECOND, POWER_PREFIXES);

const MACHINES = {
  manual: {
    name: 'Manual atom splitter', tag: 'Atom Splitter', category: 'Experimental assembly', color: '#c66442',
    description: 'Split atoms to make electricity. Storage holds it until you sell it at the exchange for Flux (ϟ), and Flux buys machines that make electricity for you.',
    size: 1, height: 91, upgrades: [
      {name: 'Fit precision optics', cost: 60, manual: 1.55, stage: 'Precision optics'},
      {name: 'Install a faster servo', cost: 310, period: .8, target: 1.2, stage: 'Servo drive'},
      {name: 'Fit a tuned chamber', cost: 1200, tech: 'fieldTuning', manual: 1.22, stage: 'Tuned chamber'}
    ]
  },
  battery: {
    name: 'Electricity storage', tag: 'Energy Storage', category: 'Storage unit', color: '#83a745',
    description: 'Stores generated electricity until it is sold or consumed by other machinery.',
    size: 1, capacity: 60, height: 72
  },
  exchange: {
    name: 'Electricity exchange', tag: 'Flux Exchange', category: 'Market terminal', color: '#4d9487',
    description: 'Sells stored electricity for Flux. Standing orders handle small shipments once you automate production.',
    size: 1, height: 79, upgrades: [
      {name: 'Install better meters', cost: 150, sale: 1.08, stage: 'Metered'},
      {name: 'Add a trading terminal', cost: 2100, tech: 'analysis', sale: 1.08, stage: 'Trading terminal'},
      {name: 'Fit a bulk terminal', cost: 28500, tech: 'distribution', sale: 1.08, stage: 'Bulk terminal'}
    ]
  },
  auto: {
    name: 'Automatic atom splitter', tag: 'Auto Splitter', category: 'Production machinery', color: '#d08743',
    description: 'Runs atomic experiments continuously. Upgrades lift its output without taking another control slot.',
    short: 'Generates electricity while you idle.', size: 1, cost: 250, rate: 1.55, height: 86,
    limit: 2, extraSlots: {industry: 2, metallurgy: 2, plantTelemetry: 2},
    upgrades: [
      {name: 'Fit precision drive', cost: 280, rate: 2.85, stage: 'Improved'},
      {name: 'Install advanced splitter', cost: 450, tech: 'efficiency', rate: 5.6, stage: 'Advanced'}
    ]
  },
  storage: {
    name: 'Additional storage', tag: 'Energy Storage', category: 'Storage unit', color: '#83a745',
    description: 'Adds a bank to the plant’s shared electricity storage.',
    short: 'Adds another storage bank.', size: 1, cost: 610, capacity: 105, height: 82,
    limit: 3, extraSlots: {advancedStorage: 3, gridScaleStorage: 5}
  },
  lab: {
    name: 'Research laboratory', tag: 'Research Lab', category: 'Research facility', color: '#9a71bb',
    description: 'Research projects cost Flux. More labs make research faster; on each floor only the best-equipped lab\'s equipment counts.',
    short: 'Opens the technology tree.', size: 1, cost: 600, height: 93,
    limit: 2, extraSlots: {industry: 1, computation: 2},
    upgrades: [
      {name: 'Fit precision instruments', cost: 3550, tech: 'labEfficiency', stage: 'Precision instruments'},
      {name: 'Add a computing rack', cost: 45000, tech: 'computation', stage: 'Computing rack'}
    ]
  },
  reactor: {
    name: 'Experimental reactor', tag: 'Experimental Reactor', category: 'Generation facility', world: 'mainland', color: '#4b9baf',
    description: 'The first nuclear stage. A Mark II upgrade increases its output while you develop a commercial plant.',
    short: 'First nuclear generation stage.', size: 2, cost: 1800, rate: 12, height: 117, reactorTier: 0,
    tech: 'physics', limit: 1, extraSlots: {reactor2: 1},
    upgrades: [{name: 'Install experimental MK-II', cost: 7200, tech: 'reactor2', rate: 19, stage: 'MK-II'}]
  },
  tower: {
    name: 'Cooling tower', tag: 'Cooling Tower', category: 'Thermal plant', color: '#6f9ea6',
    description: 'Removes excess heat from nearby reactors, allowing greater and more stable electricity production.',
    short: 'Cools reactors within three tiles.', size: 1, cost: 500, height: 112, baseStage: 'MK-I',
    needsReactor: true, limit: 6, cooling: 15, draw: 1,
    upgrades: [
      {name: 'Upgrade to MK-II', cost: 2000, cooling: 25, draw: 2, stage: 'MK-II'},
      {name: 'Upgrade to MK-III', cost: 8000, cooling: 40, draw: 4, stage: 'MK-III'}
    ]
  },
  commercial: {
    name: 'Small commercial reactor', tag: 'Commercial Reactor', category: 'Generation facility', world: 'mainland', color: '#529c88',
    description: 'A commercial plant with a larger core and independent cooling units.',
    short: 'Supplies a commercial power grid.', size: 2, cost: 35500, rate: 53, height: 124, reactorTier: 1,
    tech: 'commercial', needs: 'reactor', limit: 1, extraSlots: {substations: 1},
    upgrades: [{name: 'Improve commercial cooling', cost: 58000, tech: 'coolingTowers', rate: 70, stage: 'High-flow'}]
  },
  large: {
    name: 'Large commercial reactor', tag: 'Large Reactor', category: 'Generation facility', world: 'mainland', color: '#7095c3',
    description: 'A nine-tile power station with four cooling stacks.',
    short: 'Large-scale nuclear production.', size: 3, cost: 570000, rate: 185, height: 177, reactorTier: 2,
    tech: 'largeReactors', needs: 'commercial', limit: 1,
    upgrades: [{name: 'Install closed-loop cooling', cost: 360000, tech: 'thermalRecirc', rate: 245, stage: 'Closed-loop'}]
  },
  advanced: {
    name: 'Advanced nuclear reactor', tag: 'Advanced Reactor', category: 'Generation facility', world: 'mainland', color: '#9d7cba',
    description: 'A high-output station with reinforced cooling and a grid-synchronised core.',
    short: 'The highest-capacity nuclear station.', size: 3, cost: 4320000, rate: 610, height: 190, reactorTier: 3,
    tech: 'advancedReactors', needs: 'large', limit: 1
  },
  tidal: {
    name: 'Tidal turbine', tag: 'Tidal Turbine', category: 'Generation facility', world: 'seren', kind: 'renewable', color: '#3f93a8',
    description: 'A turbine anchored on the sea bed. The tide turns it twice a day whether or not anyone is watching, and the weather does not.',
    short: 'Steady output from the tide.', size: 1, cost: 60000, rate: 32, height: 84,
    tech: 'marine', limit: 3, extraSlots: {tidalArrays: 2},
    upgrades: [{name: 'Fit variable-pitch blades', cost: 75000, tech: 'tidalArrays', rate: 46, stage: 'Variable pitch'}]
  },
  intake: {
    name: 'Seawater cooling loop', tag: 'Cooling Loop', category: 'Thermal plant', world: 'seren', color: '#5a9fc0',
    description: 'Pumps cold North Sea water past every condenser on the platform. Colder condensers mean more of the heat becomes electricity.',
    short: '+10% output from everything on this floor, fusion included.', size: 1, cost: 140000, height: 70,
    tech: 'marine', limit: 2, aura: {output: 1.10}
  },
  floating: {
    name: 'Floating reactor', tag: 'Floating Reactor', category: 'Generation facility', world: 'seren', kind: 'reactor', color: '#4d86b8',
    description: 'A reactor built on a hull and moored on the bank, cooled by the sea it sits in.',
    short: 'A reactor on a barge.', size: 2, cost: 850000, rate: 215, height: 118,
    tech: 'floatingPlants', limit: 1,
    upgrades: [{name: 'Add a second steam loop', cost: 1250000, rate: 300, stage: 'Twin loop'}]
  },
  wind: {
    name: 'Wind turbine', tag: 'Wind Turbine', category: 'Generation facility', worlds: ['corran', 'seren'], kind: 'renewable', color: '#8aa0a8',
    description: 'Three blades on a tall tower. Out at sea or on open desert there is nothing to slow the wind down, until a storm is too strong and it stops to protect itself.',
    short: 'More in strong wind; stops in a violent storm.', size: 1, cost: 320000, rate: 78, height: 168,
    tech: 'highland', limit: 4,
    upgrades: [{name: 'Fit longer blades', cost: 240000, rate: 112, stage: 'Long blade'}]
  },
  solar: {
    name: 'Solar field', tag: 'Solar Field', category: 'Generation facility', world: 'corran', kind: 'renewable', color: '#c9963c',
    description: 'Four tiles of panels. Output rises and falls with the sun, so storage matters more here.',
    short: 'Strong by day, weak by night.', size: 2, cost: 1300000, rate: 250, cycle: 240, height: 58,
    tech: 'highland', limit: 2,
    upgrades: [{name: 'Fit sun trackers', cost: 450000, rate: 340, stage: 'Tracking'}]
  },
  observatory: {
    name: 'Desert observatory', tag: 'Observatory', category: 'Research facility', world: 'corran', color: '#8d74b5',
    description: 'A dome under the clear, dry desert sky. Clean measurements shorten every project run from this floor.',
    short: '+18% research speed on this floor.', size: 1, cost: 950000, height: 92,
    tech: 'highland', limit: 2, aura: {research: 1.18}
  },
  gas: {
    name: 'Gas-cooled reactor', tag: 'Gas-Cooled Reactor', category: 'Generation facility', world: 'corran', kind: 'reactor', color: '#b0704f',
    description: 'A graphite core cooled by helium instead of water, so it runs far hotter and needs no river: the right reactor for a desert.',
    short: 'The largest station there is.', size: 3, cost: 9500000, rate: 1150, height: 176,
    tech: 'gasCooling', limit: 1,
    upgrades: [{name: 'Raise the outlet temperature', cost: 6500000, rate: 1500, stage: 'High temperature'}]
  },
  isotope: {
    name: 'Isotope laboratory', tag: 'Isotope Lab', category: 'Materials facility', color: '#6f8f94',
    description: 'Shielded equipment that uses a steady supply of electricity to make small batches of radioactive isotopes for medicine and industry. It draws from this floor\'s storage.',
    short: 'Spends electricity on isotopes to sell or keep.', size: 1, cost: 25000, height: 98,
    tech: 'isotopes', limit: 2
  },
  /* Isotope storage (2.4). Every facility on every floor adds to one store
     for the whole plant, shared by all four isotopes. `store` is the units
     one facility holds at each stage. Prices set against the stock: the
     MK-I holds about ϟ3,000 of Carbon-14 and ϟ30,000 of Cobalt-60. */
  isostore: {
    name: 'Isotope storage facility', tag: 'Isotope Store', category: 'Materials facility', color: '#7f948a',
    description: 'Shielded compartments that keep finished isotopes until they are sold. Every facility adds to one store shared by the whole plant.',
    short: 'Holds the plant\'s isotopes.', size: 1, cost: 15000, height: 70, store: 100, baseStage: 'MK-I',
    tech: 'isotopes', limit: 2, upgrades: [
      {name: 'Fit MK-II compartments', cost: 45000, store: 300, stage: 'MK-II'},
      {name: 'Fit MK-III compartments', cost: 140000, store: 750, stage: 'MK-III'},
      {name: 'Fit MK-IV compartments', cost: 450000, store: 2000, stage: 'MK-IV'}
    ]
  },
  /* Fusion fuel processor (2.5). Makes deuterium or tritium, one batch at a
     time, and its own shielded tanks hold fuel for the whole plant: `store`
     grams at each stage, added to every other processor's and FUEL_BASE.
     Priced among the late machines, below an advanced reactor. */
  /* Materials processor (2.6). Two to a floor, like the laboratory, priced
     a little above it. */
  fabricator: {
    name: 'Materials processor', tag: 'Materials Processor', category: 'Manufacturing facility', color: '#a3845a',
    description: 'A small production line that turns isotopes into shielding panels, precision components and advanced reactor modules. It takes its isotopes from the plant\'s stock as each batch begins and draws electricity from this floor\'s storage.',
    short: 'Makes components from isotopes.', size: 1, cost: 45000, height: 80,
    tech: 'materialProcessing', limit: 2
  },
  fuelproc: {
    name: 'Fusion fuel processor', tag: 'Fuel Processor', category: 'Fusion facility', color: '#5f86a8',
    description: 'A compact plant that separates deuterium from water and breeds tritium from lithium, then keeps both in shielded tanks for the coming fusion reactor. It draws from this floor\'s storage.',
    short: 'Makes and stores deuterium and tritium.', size: 1, cost: 3500000, height: 92, store: 200, baseStage: 'MK-I tanks',
    tech: 'fusionFuel', limit: 2, upgrades: [
      {name: 'Fit MK-II tanks', cost: 1200000, store: 600, stage: 'MK-II tanks'},
      {name: 'Fit MK-III tanks', cost: 4000000, store: 1500, stage: 'MK-III tanks'},
      {name: 'Fit MK-IV tanks', cost: 12000000, store: 4000, stage: 'MK-IV tanks'}
    ]
  },
  /* Experimental tokamak (2.7). The first fusion reactor: one to a floor,
     paid for in Flux and 20 advanced reactor modules, both taken once when it
     is built. It has no fixed rate: what it makes and draws is worked out
     from its plasma every step. See TOKAMAK below. Priced at about half an
     hour of a finished plant's income, a little above the research for it. */
  tokamak: {
    name: 'Experimental tokamak', tag: 'Tokamak', category: 'Fusion facility', color: '#7a6cc0', kind: 'fusion', fusion: true,
    description: 'A ring of superconducting magnets around a vacuum chamber, built to hold deuterium and tritium plasma hot enough to fuse. Its own output pays what it can of its heating and magnets, and this floor\'s storage the rest, so it draws heavily on storage to start; it makes electricity only while the plasma burns.',
    short: 'Fusion power, if you can hold the plasma.', size: 3, cost: 30000000, parts: {modules: 20}, height: 150, baseStage: 'Experimental',
    tech: 'tokamakDesign', limit: 1
  },
  /* Commercial fusion reactor (2.8). The first fusion machine built to earn:
     one to a floor, after Commercial fusion systems and both fusion
     milestones, paid for in Flux, 30 advanced reactor modules and 20
     precision components, taken once. Sixteen tiles. Priced a little above
     the research that unlocks it, about an hour and a half of a finished
     plant's income, and at the Balanced priority it pays for itself in
     about eight hours. See FUSION_PLANT below. */
  fusionplant: {
    name: 'Commercial fusion reactor', tag: 'Fusion Reactor', category: 'Fusion power station', color: '#5f58b8', kind: 'fusion', fusion: true,
    description: 'An industrial tokamak: a large superconducting ring in a containment hall, with its own cooling, heavy switchgear and a plasma controller fitted as standard. It draws heavily on this floor\'s storage to start, then pays its own heating and magnets from its output, and burns deuterium and tritium from the plant\'s store. Dogger Park\'s seawater cooling loops lift its output and that site\'s electricity sells for more, so it earns most there.',
    short: 'Fusion power at industrial scale.', size: 4, cost: 75000000, parts: {modules: 30, precision: 20}, milestones: ['sustained', 'positive'],
    height: 196, baseStage: 'Commercial', tech: 'commercialFusion', limit: 1
  },
  /* Terrestrial teleportation (2.9). Deliberately fictional. The Central
     Teleporter is the hub, on the Mainland only; a Teleportation Terminal
     connects Dogger Park or the Gobi Desert to it. Each is paid for in Flux
     and components, taken once, and then has to be energised: it draws up
     to `chargeRate` E/s (twice that with Network licence) from what every
     other machine leaves in storage, until `charge` E have gone in. After that it
     holds its field with a steady `standby` draw. See TRANSPORT below. */
  teleporter: {
    name: 'Central Teleporter', tag: 'Teleporter', category: 'Transport hub', world: 'mainland', color: '#4f86c6', transport: 'hub',
    description: 'A ring of field coils taller than the reactor halls, on an industrial frame, fed by heavy conduits. The hub of the terrestrial transport network: it carries people to the plant\'s other sites and back. It holds nothing and moves no electricity. It saves the minutes of a journey; it does not raise any site\'s output.',
    short: 'The hub of the transport network.', size: 3, cost: 100000000, parts: {modules: 20, precision: 26, panels: 40}, height: 176,
    baseStage: 'Hub', tech: 'transportNetwork', limit: 1, charge: 1000000, chargeRate: 1500, standby: 25
  },
  terminal: {
    name: 'Teleportation Terminal', tag: 'Terminal', category: 'Transport terminal', worlds: ['seren', 'corran'], color: '#4f86c6', transport: 'terminal',
    description: 'A smaller ring that locks on to the Central Teleporter on the Mainland. Once both are energised this site is connected, and people can travel here and back in an instant.',
    short: 'Connects this site to the network.', size: 2, cost: 20000000, parts: {modules: 5, precision: 10, panels: 20}, height: 118,
    baseStage: 'Terminal', tech: 'transportNetwork', limit: 1, charge: 250000, chargeRate: 600, standby: 10
  }
};
const ECONOMY = {
  manualYields: [1, 4, 8], timingPeriod: 2.15, goodWidth: .31, perfectWidth: .13, splitCooldown: .5,
  batteryUpgrades: [
    {name: 'Expand this storage bank', cost: 520, capacity: 78, stage: 'Expanded'},
    {name: 'Fit balanced cells', cost: 1650, capacity: 180, tech: 'batteries', stage: 'Balanced cells'},
    {name: 'Install industrial racks', cost: 7900, capacity: 510, tech: 'industry', stage: 'Industrial racks'},
    {name: 'Install grid-scale racks', cost: 38000, capacity: 1450, tech: 'gridScaleStorage', stage: 'Grid-scale racks'}
  ],
  price: {base: .70, waves: [[.09, 48], [.055, 14], [.025, 4.8]]},
  /* Standing orders sell from storage before Automated selling: 3 E/s, or
     5 once any automatic splitter has its precision drive (2.1; were 1.55
     and 2.85, which left the opening plant selling most of its output by
     hand). Since 2.2 they also keep up with the plant's machines, up to
     standingOrderCap: before that a typical player lost almost half of what
     the splitters made to full storage between the lab and the reactor.
     Automated selling still pays the full price and exports 30 E/s. */
  autoSaleInterval: 4, standingOrderRate: 3, meteredOrderRate: 5, standingOrderCap: 15, standingOrderPrice: .88,
  labSpeedExtra: .50, labSpeedDecay: .7, equipmentSpeedPerLevel: .12,
  constructionRevealFraction: .5, minimumRefund: .30, refundDepreciationSeconds: 3600,
  idleLimitHours: 8,
  /* Time away counts for less than time at the controls: electricity at a
     quarter (everything into and out of storage, production and cooling
     tower draw alike), research at half. Temperatures, power levels,
     shutdowns and cooling strength run in full. */
  offlineProduction: .25, offlineResearch: .5,
  /* The research network: every lab on every floor works on the same list
     of projects. How many can run at once, by labs in total. */
  researchSlots: [[1, 1], [3, 2], [6, 3]],
  /* Each other floor that is open lifts output on every floor by this much. */
  worldLinkBonus: .10,
  /* Legacy points owed are the square root of everything ever earned over this. */
  legacyScale: 200000, legacyPointBonus: .02,
  networkReward: {rank: 5, perPoint: 3, limit: 6},
  /* Reactor heat. Fictional and deliberately simple: a reactor drifts towards
     a resting temperature set by its power level, rest + rise × power²,
     over about warmSeconds. At 100% that is 60, safely Stable. At 150% it
     is 110, so the core reaches 100 and shuts down. A shut-down reactor
     cools towards ambient and can be restarted below restartBelow. */
  reactorHeat: {ambient: 20, rest: 20, rise: 40, warmSeconds: 40, coolSeconds: 40,
    hot: 70, overheating: 85, shutdown: 100, restartBelow: 60, minPower: .25, maxPower: 1.5, powerStep: .05,
    /* Cooling towers lower that resting temperature for every reactor within
       coolingRadius tiles. The strongest tower counts in full, the next for
       half, the next a quarter and so on, the total never passes maxCooling,
       and nothing settles below ambient. */
    coolingRadius: 3, coolingFalloff: .5, maxCooling: 60,
    /* Production efficiency by core temperature, as [temperature, share]
       points joined by straight lines: full up to 70, 95% from 84 to 85,
       65% at 99. At 100 the reactor shuts down. */
    efficiency: [[70, 1], [84, .95], [85, .95], [99, .65]]},
  /* Operating modes, chosen per reactor. output multiplies its electricity
     alongside the power level; heat multiplies only the part of the
     temperature the reactor makes (rise × power²), never the 20 it rests
     at, before discoveries and cooling as usual. */
  /* Automatic reactor control, fitted per reactor once High-flow cooling
     is researched: it moves the power level, one 5% step at a time and no
     faster than one step every two seconds, towards the setting that rests
     at the chosen temperature. It steers by where the temperature will
     settle, not where it is, so a core still cooling after the target is
     lowered does not make it overshoot; only overheating (85 or more)
     makes it step down regardless. It never restarts a reactor that has
     shut down. */
  reactorControl: {tech: 'coolingTowers', costShare: .20, minCost: 1000, minTarget: 40, maxTarget: 75, defaultTarget: 65,
    interval: 2},
  reactorModes: {
    economy: {name: 'Economy', output: .85, heat: .70,
      text: 'Reduces electricity production and heat generation, allowing more stable operation with less cooling infrastructure.'},
    standard: {name: 'Standard', output: 1, heat: 1,
      text: 'Balanced operation with standard electricity output and thermal performance.'},
    high: {name: 'High output', output: 1.15, heat: 1.40,
      text: 'Increases electricity generation at the cost of substantially higher heat production.'}
  }
};
/* What the three Remote operations steps cost and take (2.9.1). Cheaper
   since 3.0 beta 2: at 2.5M, 6M and 15M few strategies ever took II or III. */
const REMOTE_COST = [500000, 1200000, 3000000], REMOTE_TIME = [4200, 6000, 7800];
const BRANCHES = ['Atomic physics', 'Nuclear physics', 'Electrical engineering', 'Energy storage',
  'Thermal management', 'Industrial infrastructure', 'Commercial operations', 'Automation', 'Expansion',
  'Fusion physics', 'Fusion fuel', 'Teleportation', 'Exploration & remote operations'];
// Late grid contracts form a subset of the electricity price bonuses.
const GRID_CONTRACTS = ['superconductors', 'tokamakDesign', 'commercialFusion', 'teleportField'];
const TECH = {
  atomic: {branch: 0, col: 0, name: 'Improved atomic experimentation', flux: 320, time: 75, pre: [], boost: {manual: 1.20}, effect: '+20% electricity from timed experiments.'},
  fieldTuning: {branch: 0, col: 1, name: 'Field tuning', flux: 1820, time: 210, pre: ['atomic'], boost: {manual: 1.14}, effect: '+14% manual output. Unlocks the tuned chamber for the manual splitter.'},
  precisionTiming: {branch: 0, col: 2, name: 'Precision timing', flux: 7600, time: 390, pre: ['fieldTuning', 'loadBalancing'], boost: {target: 1.20}, effect: 'Widens the manual timing targets by 20%.'},
  isotopes: {branch: 0, col: 4, name: 'Applied isotope production', flux: 25000, time: 600, pre: ['commercial'], effect: 'Unlocks the isotope laboratory, which spends electricity on isotopes to sell or keep, and the isotope storage facility.'},
  /* Manufacturing (2.6). In the one free place on the Industrial row. Priced
     a little above the isotope laboratory, so it follows it closely. */
  materialProcessing: {branch: 5, col: 4, name: 'Advanced material processing', flux: 60000, time: 900, pre: ['isotopes'], effect: 'Unlocks the materials processor, which turns isotopes into shielding panels, precision components and advanced reactor modules, and the reactor and research fittings they pay for.'},
  optimization: {branch: 0, col: 3, name: 'Energy optimisation', flux: 310000, time: 2700, pre: ['reactor2', 'computation', 'gridSync'], boost: {output: 1.10}, effect: '+10% electricity from all generators and timed experiments.'},

  physics: {branch: 1, col: 0, name: 'Nuclear physics', flux: 1000, time: 180, pre: ['efficiency', 'coolant'], effect: 'Unlocks the four-tile experimental reactor.'},
  reactor2: {branch: 1, col: 1, name: 'Advanced reactor engineering', flux: 5700, time: 480, pre: ['physics', 'industry'], effect: 'Unlocks the experimental MK-II upgrade and a second experimental reactor slot.'},
  commercial: {branch: 1, col: 2, name: 'Commercial reactor design', flux: 12800, time: 600, pre: ['reactor2', 'containment', 'distribution'], effect: 'Unlocks the small commercial reactor after you install an experimental reactor.'},
  largeReactors: {branch: 1, col: 3, name: 'Large reactor design', flux: 155000, time: 1800, pre: ['commercial', 'coolingTowers', 'metallurgy', 'advancedStorage', 'gridSync'], effect: 'Unlocks the nine-tile large commercial reactor after you install a small commercial reactor.'},
  advancedReactors: {branch: 1, col: 4, name: 'Advanced reactor design', flux: 990000, time: 5400, pre: ['largeReactors', 'thermalRecirc', 'gridScaleStorage', 'optimization', 'plantTelemetry', 'interconnect'], effect: 'Unlocks the advanced nuclear reactor after you install a large commercial reactor.'},

  switchgear: {branch: 2, col: 0, name: 'Electrical switchgear', flux: 380, time: 70, pre: [], boost: {auto: 1.10}, effect: '+10% automatic splitter output. Opens the coolant controls branch.'},
  loadBalancing: {branch: 2, col: 1, name: 'Load balancing', flux: 2900, time: 330, pre: ['switchgear', 'efficiency'], boost: {auto: 1.08}, effect: '+8% automatic splitter output.'},
  gridSync: {branch: 2, col: 2, name: 'Grid synchronisation', flux: 145000, time: 1950, pre: ['loadBalancing', 'commercial'], exportRate: 260, effect: 'Raises automatic exports to 936 MW. Required for large reactor design and Energy optimisation.'},
  substations: {branch: 2, col: 3, name: 'Regional substations', flux: 210000, time: 2450, pre: ['gridSync', 'metallurgy'], boost: {reactor: 1.08}, effect: '+8% reactor output and a second small commercial reactor slot.'},
  interconnect: {branch: 2, col: 4, name: 'High-capacity interconnect', flux: 1120000, time: 2100, pre: ['bulkContracts', 'thermalRecirc'], exportRate: 1200, effect: 'Raises automatic exports to 4.32 GW. Required for the advanced nuclear reactor.'},

  batteries: {branch: 3, col: 0, name: 'Improved batteries', flux: 420, time: 100, pre: [], boost: {storage: 1.25}, effect: '+25% storage capacity. Unlocks balanced cells.'},
  cellBalancing: {branch: 3, col: 1, name: 'Cell balancing', flux: 2600, time: 320, pre: ['batteries'], boost: {storage: 1.22}, effect: '+22% storage capacity across all banks.'},
  advancedStorage: {branch: 3, col: 2, name: 'Advanced energy storage', flux: 14600, time: 730, pre: ['industry', 'cellBalancing'], boost: {storage: 1.38}, effect: '+38% storage capacity and three additional storage slots.'},
  gridScaleStorage: {branch: 3, col: 3, name: 'Grid-scale storage', flux: 380000, time: 3300, pre: ['advancedStorage', 'gridSync'], boost: {storage: 1.50}, effect: '+50% storage capacity, five extra storage slots, and grid-scale racks.'},

  coolant: {branch: 4, col: 0, name: 'Coolant controls', flux: 450, time: 90, pre: ['switchgear'], boost: {reactor: 1.08}, effect: '+8% reactor output. Required for Nuclear physics.'},
  containment: {branch: 4, col: 1, name: 'Industrial containment', flux: 7600, time: 600, pre: ['coolant', 'physics'], boost: {reactor: 1.06}, effect: '+6% reactor output. Required for commercial reactor design.'},
  coolingTowers: {branch: 4, col: 2, name: 'High-flow cooling', flux: 110000, time: 1400, pre: ['containment', 'commercial'], boost: {reactor: 1.08}, effect: '+8% reactor output. Unlocks improved commercial cooling.'},
  thermalRecirc: {branch: 4, col: 3, name: 'Thermal recirculation', flux: 320000, time: 3300, pre: ['coolingTowers', 'largeReactors'], boost: {reactor: 1.10}, effect: '+10% reactor output. Unlocks closed-loop cooling for large reactors.'},

  industry: {branch: 5, col: 0, name: 'Industrial infrastructure', flux: 2040, time: 275, pre: ['batteries'], effect: 'Adds two automatic splitter slots and a laboratory slot. Unlocks industrial storage racks.'},
  labEfficiency: {branch: 5, col: 1, name: 'Laboratory efficiency', flux: 3800, time: 410, pre: ['industry'], boost: {research: 1.20}, effect: '+20% research speed and access to precision lab instruments.'},
  metallurgy: {branch: 5, col: 2, name: 'Industrial metallurgy', flux: 85000, time: 1450, pre: ['industry', 'containment', 'commercial'], effect: 'Adds two automatic splitter slots. Required for large reactor design.'},
  computation: {branch: 5, col: 3, name: 'Advanced computation', flux: 124000, time: 1900, pre: ['labEfficiency', 'advancedStorage'], boost: {research: 1.25}, effect: '+25% research speed, two extra lab slots, and a computing rack upgrade.'},

  analysis: {branch: 6, col: 0, name: 'Market analysis', flux: 520, time: 90, pre: [], boost: {sales: 1.08}, effect: '+8% sale value. Unlocks trading terminals.'},
  distribution: {branch: 6, col: 1, name: 'Advanced distribution', flux: 9200, time: 610, pre: ['selling'], boost: {sales: 1.08}, exportRate: 160, effect: '+8% sale value and automatic exports up to 576 MW. Unlocks bulk terminals.'},
  economics: {branch: 6, col: 2, name: 'Industrial economics', flux: 64000, time: 1080, pre: ['distribution', 'commercial'], boost: {sales: 1.08}, effect: '+8% sale value from manual and automatic orders.'},
  bulkContracts: {branch: 6, col: 3, name: 'Bulk power contracts', flux: 240000, time: 2050, pre: ['economics', 'gridSync'], exportRate: 850, effect: 'Raises the automatic export limit to 3.06 GW.'},

  selling: {branch: 7, col: 0, name: 'Automated selling', flux: 880, time: 105, pre: ['analysis'], exportRate: 30, effect: 'Upgrades standing orders to full market price and exports up to 108 MW.'},
  efficiency: {branch: 7, col: 1, name: 'Automated efficiency', flux: 500, time: 110, pre: ['atomic'], boost: {auto: 1.10}, effect: '+10% automatic splitter output. Unlocks the advanced splitter upgrade. Required for Nuclear physics.'},
  dispatchControl: {branch: 7, col: 2, name: 'Dispatch control', flux: 4650, time: 350, pre: ['selling', 'loadBalancing'], exportRate: 75, effect: 'Raises the automatic export limit to 270 MW before commercial distribution.'},
  plantTelemetry: {branch: 7, col: 3, name: 'Plant telemetry', flux: 310000, time: 2700, pre: ['dispatchControl', 'metallurgy', 'computation'], boost: {auto: 1.10}, effect: '+10% automatic splitter output and two additional splitter slots. Required for the advanced reactor.'},

  tidalArrays: {branch: 8, col: 0, name: 'Tidal arrays', flux: 190000, time: 1600, pre: ['marine', 'gridSync'], boost: {renewable: 1.15}, effect: '+15% output from tidal, wind and solar machines. Two more tidal turbine slots and variable-pitch blades.'},
  floatingPlants: {branch: 8, col: 1, name: 'Floating plants', flux: 520000, time: 2600, pre: ['tidalArrays', 'largeReactors'], effect: 'Unlocks the floating reactor on Dogger Park.'},
  gasCooling: {branch: 8, col: 2, name: 'High-temperature gas cooling', flux: 6000000, time: 7200, pre: ['highland', 'advancedReactors'], exportRate: 6000, effect: 'Unlocks the gas-cooled reactor on the Gobi Desert. Raises automatic exports to 21.6 GW.'},
  /* Fusion (2.5). The road to the experimental tokamak, built since 2.7. Priced above everything in fission, between
     about 3 minutes and an hour of a finished plant's income each, and timed
     at 7 to 20 minutes alone on a finished plant's research network. None is
     needed by anything outside fusion, and none is kept by the Archive perk. */
  plasma: {branch: 9, col: 0, name: 'Plasma physics', flux: 2500000, time: 5400, pre: ['advancedReactors'], effect: 'The physics of gas so hot its atoms lose their electrons. Opens fusion research.'},
  magneticConfinement: {branch: 9, col: 1, name: 'Magnetic confinement', flux: 6000000, time: 7200, pre: ['plasma'], effect: 'Holds plasma away from every wall with magnetic fields. Needed for the tokamak.'},
  superconductors: {branch: 9, col: 2, name: 'Superconducting magnets', flux: 12000000, time: 9000, pre: ['magneticConfinement'], boost: {fuelDraw: .85, sales: 1.36}, effect: 'Superconducting coils cut fuel processor draw by 15%. A grid upgrade pays 36% more for electricity sold at every site.'},
  tokamakDesign: {branch: 9, col: 3, name: 'Experimental tokamak design', flux: 25000000, time: 10800, pre: ['magneticConfinement', 'superconductors', 'fusionFuel'], parts: {modules: 20},
    boost: {sales: 1.25}, effect: 'Unlocks the experimental tokamak, built with 20 advanced reactor modules. A new grid contract pays 25% more for electricity sold at every site.'},
  commercialFusion: {branch: 9, col: 4, name: 'Commercial fusion systems', flux: 60000000, time: 14400, pre: ['tokamakDesign'], boost: {fuelSpeed: 1.25, sales: 1.25}, exportRate: 10000,
    factorySpeed: 2, effect: 'Unlocks the commercial fusion reactor after both fusion milestones. Isotope labs and materials processors work twice as fast at twice the power. Fuel processors work 25% faster. Exports rise to 36 GW a floor. Electricity sells for 25% more.'},
  fusionFuel: {branch: 10, col: 1, name: 'Fusion fuel engineering', flux: 8000000, time: 7200, pre: ['plasma'], effect: 'Unlocks the fusion fuel processor, which makes and stores deuterium and tritium for the coming tokamak.'},
  /* Teleportation (2.9). Deliberately fictional science. After fusion and
     manufacturing; priced after Commercial fusion systems, 160M in all,
     about an hour and three quarters of a finished plant's income, and
     timed at about 9 to 13 minutes each on a finished plant's network. */
  quantumTransport: {branch: 11, col: 0, name: 'Quantum transport theory', flux: 30000000, time: 7200, pre: ['tokamakDesign', 'materialProcessing'],
    factorySpeed: 1.25, effect: 'Opens teleportation research. Prototype assembly lines speed up isotope labs and materials processors by a further 25%. Each batch uses the same energy.'},
  teleportField: {branch: 11, col: 1, name: 'Teleportation field engineering', flux: 50000000, time: 9000, pre: ['quantumTransport', 'superconductors'],
    boost: {sales: 1.2}, factorySpeed: 1.6, effect: 'Develops the teleporter coils. Parallel lines let isotope labs and materials processors run 60% faster by drawing 60% more power. Each batch uses the same energy and inputs. The grid pays a further 20% for electricity at all sites.'},
  transportNetwork: {branch: 11, col: 2, name: 'Terrestrial transport network', flux: 80000000, time: 10800, pre: ['teleportField', 'commercialFusion'],
    effect: 'Unlocks the Central Teleporter on the Mainland and a Teleportation Terminal on Dogger Park and the Gobi Desert. Linked, they let you travel between the sites in an instant. They save travel time; they do not raise output.'},
  /* Exploration and remote operations (2.9.1). The two technologies that
     open a floor, New Lands I and II, were Offshore engineering and
     High-altitude engineering until 2.9.0: same keys, costs, times and
     unlocks, so saves and pacing are unchanged and nothing is migrated.
     Each opens its floor where it always has, about half an hour and three
     hours into the mid-game road. Then three steps of remote efficiency
     (see REMOTE), none needing fusion or teleportation. */
  marine: {branch: 12, col: 0, name: 'New Lands I: Dogger Park', flux: 60000, time: 1100, pre: ['commercial'],
    effect: 'Expand operations into Dogger Park, an offshore industrial site in the North Sea. Harness marine energy and efficient cooling while managing storms, strong winds and saltwater corrosion. Opens Dogger Park as a plant floor, with the tidal turbine and the seawater cooling loop.'},
  highland: {branch: 12, col: 1, name: 'New Lands II: Gobi Desert', flux: 1500000, time: 3600, pre: ['marine', 'floatingPlants', 'thermalRecirc'], exportRate: 2600,
    effect: 'Establish an industrial facility in the Gobi Desert, where abundant solar potential and research opportunities come with extreme temperatures, dust storms and abrasive conditions. Opens the Gobi Desert as a plant floor, with the solar field and the observatory, and the wind turbine there and on Dogger Park. Raises automatic exports to 9.36 GW.'},
  remoteOps1: {branch: 12, col: 2, name: 'Remote operations I', flux: REMOTE_COST[0], time: REMOTE_TIME[0], pre: ['highland'], remote: .79,
    effect: 'Telemetry and remote control rooms. Every site you are not at in person runs at 79% instead of 75%.'},
  remoteOps2: {branch: 12, col: 3, name: 'Remote operations II', flux: REMOTE_COST[1], time: REMOTE_TIME[1], pre: ['remoteOps1'], remote: .83,
    effect: 'Automated inspection and supervisory control. Every site you are not at in person runs at 83%.'},
  remoteOps3: {branch: 12, col: 4, name: 'Remote operations III', flux: REMOTE_COST[2], time: REMOTE_TIME[2], pre: ['remoteOps2'], remote: .88,
    effect: 'A plant run as one from any control room. Every site you are not at in person runs at 88%.'},
};

/* Plant floors. Flux and research are shared between them; storage, machines
   and the local price of electricity are not. A floor opens when its
   technology is researched. */
const WORLDS = {
  mainland: {
    name: 'Mainland', article: 'the ', floor: 'MAINLAND', boost: {},
    note: 'Where it started. The only floor the big water-cooled reactors can be built on.',
    look: {wash: ['#f2f4ef', '#e0e5df'], line: '#acb9ad50', major: '#a5b0a683', light: '#f9faf342', dark: '#aab6a414', mark: '#a3b0a590'}
  },
  seren: {
    name: 'Dogger Park', floor: 'DOGGER PARK', tech: 'marine', boost: {sales: 1.18, storage: .80},
    note: 'Offshore prices: electricity sells for 18% more. Salt air: storage holds 20% less.',
    look: {wash: ['#eff5f4', '#d6e6e6'], line: '#9dbcc050', major: '#8fb1b683', light: '#fbfdf942', dark: '#7fb2bd20', mark: '#8fb1b690'}
  },
  corran: {
    name: 'Gobi Desert', article: 'the ', floor: 'GOBI DESERT', tech: 'highland', boost: {research: 1.25, sales: .92},
    note: 'High, dry air: research runs 25% faster. A long line to the grid: electricity sells for 8% less.',
    look: {wash: ['#f6f3ea', '#e9e0cf'], line: '#c2b39a50', major: '#b9a88c83', light: '#fdfaf042', dark: '#c0a57a1c', mark: '#b9a88c90'}
  }
};

/* Weather, hazards and wear (2.9). Dogger Park and the Gobi Desert each have
   their own weather; the Mainland is sheltered and has none. A game model,
   not meteorology, and nothing in it is random at the moment it happens:
   every floor's weather is worked out from a seed saved with the floor and
   the floor's own clock, so reloading a save brings back the same weather.

   - Weather comes in spells: a calm stretch of gap[0] to gap[1] seconds of
     the floor's time, then one hazard of length[0] to length[1] seconds,
     then calm again. The first calm stretch of a weather record is at
     least firstGap. A hazard is forecast `warn` seconds before it starts,
     builds up over `ramp` seconds and dies down over the same at its end.
   - Each hazard is drawn by weight from its floor's list and has a
     severity, Moderate, Severe or Extreme, drawn by weight.
   - Machines that stand outside wear (wearable below). Wear runs from 0 to
     100% and takes effect.wear off what the machine does at 100%: output,
     cooling or the lift it gives its floor. It never stops a machine and
     never destroys one. Wear runs in full at the controls and at the
     production share while away, like electricity.
   - Multiply the paid investment by wear and the current service rate.
     This rises with gross electricity sales this run, not unspent Flux.
     A visit still halves the bill. The ceiling stays below the cost of
     replacing a fully depreciated machine. Automatic work is checked every
     interval and can spend at most autoShare of cash on an individual job.
   - Wind turbines make their usual rate in ordinary wind, up to `strong`
     more from `rated` to `full` m/s, and stop at cutOut or above, unless
     the floor's storm protection lets them ride through at rideThrough. */
const ENVIRONMENT = {
  gap: [1500, 3300], length: [360, 1080], firstGap: 1200, warn: 180, ramp: 60,
  severities: [{name: 'Moderate', weight: 50}, {name: 'Severe', weight: 35}, {name: 'Extreme', weight: 15}],
  wear: {effect: .30, service: .06, maxService: .60, scaleSales: 300000000,
    autoAt: .20, autoShare: .25, interval: 10, onSite: .50},
  wind: {rated: 12, full: 20, strong: .40, cutOut: 25, rideThrough: .60},
  /* In a cold snap a reactor still below this temperature, warming up after
     a start or restart, loses the same share as exposed machines. One that is
     cooled well enough to settle below it loses nothing once it has settled. */
  coldStartBelow: 50,
  /* Which machines the weather touches. Everything else is indoors,
     sealed or shielded: storage, the exchange, laboratories, production
     lines, fusion machines and teleportation. */
  wearable: ['auto', 'tower', 'intake', 'tidal', 'floating', 'wind', 'solar', 'observatory', 'gas'],
  marine: ['tidal', 'floating', 'intake', 'wind'],
  exposed: ['auto', 'wind', 'solar'],
  floors: {
    seren: {
      climate: 'Offshore, in the North Sea',
      base: {wind: [9, 3], waves: [1.4, .5], temp: [9, 2]},
      /* Wear an hour on every outdoor machine: corrosion always, spray by
         sprayLevel = (wind - 12) / 10, at most 1.5; waves on marine
         structures only, for every metre above wavesFrom. */
      corrosion: .05, spray: .08, waves: .03, wavesFrom: 2,
      hazards: {
        storm: {name: 'Offshore storm', weight: 60, wind: [18, 22, 27], waves: [4.5, 6.5, 9],
          text: 'High winds and rough seas. Wind turbines make more until the wind passes 25 m/s, when they stop to protect themselves; spray and waves wear everything outside.'},
        swell: {name: 'Heavy swell', weight: 40, waves: [4, 5.5, 7.5],
          text: 'Large waves from a storm far away. The wind is ordinary, but the waves wear the tidal turbines, the floating reactor, the cooling loops and the wind turbines.'}
      },
      protections: {
        anticorrosion: {name: 'Anti-Corrosion Treatment', flux: 150000, parts: {}, corrosion: .35,
          text: 'Coatings and sacrificial anodes on everything that stands in the salt air. Corrosion wears machines 65% more slowly.'},
        weatherproofing: {name: 'Marine Weatherproofing', flux: 400000, parts: {panels: 10}, spray: .30,
          text: 'Sealed housings, drained cable runs and heaters against the damp. Sea spray wears machines 70% more slowly.'},
        reinforcement: {name: 'Storm Reinforcement', flux: 1200000, parts: {panels: 20, precision: 6}, waves: .35, rideThrough: true,
          text: 'Braced foundations, wave guards and storm control for the turbines. Waves wear marine structures 65% more slowly, and wind turbines keep running at 60% in an extreme storm instead of stopping.'}
      }
    },
    corran: {
      climate: 'High desert, in Mongolia',
      /* Temperature follows the solar fields' four-minute day. */
      base: {wind: [7, 2], temp: [12, 11]},
      /* Wear an hour on every outdoor machine: abrasion × (1 + 3 × settled
         dust) always, dustStorm × severity (1 to 3) in a dust storm. Dust
         settles at dustBase an hour, dustStorm × severity more in a storm,
         up to 100%; it dims the solar fields by up to dustDims. */
      abrasion: .02, dustStorm: .08, dustBase: .02, dustSettles: .15, dustDims: .40, clean: 150000, cleanAt: .25,
      hazards: {
        dust: {name: 'Dust storm', weight: 45, wind: [16, 21, 26], solar: [.25, .45, .65],
          text: 'Wind full of sand. It cuts the sunlight reaching the solar fields, wears every machine outside and leaves dust that has to be cleared.'},
        heat: {name: 'Heatwave', weight: 30, temp: [16, 22, 28], heat: [4, 7, 10], towers: [.15, .25, .35],
          text: 'Hot air carries heat away badly. Reactors settle hotter and cooling towers cool less, so a reactor near its limit may need its power turned down.'},
        cold: {name: 'Cold snap', weight: 25, temp: [24, 30, 36], heat: [-3, -5, -7], towers: [.15, .25, .35], loss: [.10, .18, .25],
          text: 'Severe cold. Stiff bearings and iced sensors: automatic splitters, wind turbines and solar fields make less, and so does a reactor while it warms up from a cold start, below 50. Cold air is good for cooling, though: towers cool more and reactors settle cooler.'}
      },
      protections: {
        filtration: {name: 'Dust Filtration', flux: 2000000, parts: {}, dustWear: .35, settles: .50,
          text: 'Filtered air intakes and sealed enclosures. Dust storms wear machines 65% more slowly, and dust settles half as fast.'},
        insulation: {name: 'Thermal Insulation', flux: 3500000, parts: {panels: 20}, heat: .35,
          text: 'Insulated pipework, shaded plant and chilled intakes. A heatwave raises reactor temperatures and weakens cooling towers 65% less.'},
        machinery: {name: 'Desert Machinery Protection', flux: 5000000, parts: {panels: 20, precision: 10}, cold: .30, abrasion: .40, dims: .50, rideThrough: true,
          text: 'Heated enclosures, cold-rated lubricants, sealed bearings and panel brushes. Cold costs 70% less output, settled dust wears machines 60% more slowly and dims the solar fields half as much, and wind turbines keep running at 60% in an extreme dust storm.'}
      }
    }
  }
};
/* The terrestrial transport network (2.9). Deliberately fictional. The
   Central Teleporter on the Mainland is the hub; a Teleportation Terminal
   connects another site. A site is connected while the hub and, away from
   the Mainland, its terminal are energised and getting their standby draw.
   A jump takes `jump` E (2 MWh) from the ring at the site you leave: each
   energised teleporter and terminal keeps that much ready, topped up at its
   charge rate from what its floor's other machines leave, so automatic
   selling cannot empty it. If the network cannot take you home at the
   moment, for any reason, ordinary transport can, free.
   Viewing and managing a floor from the floor selector needs none of this:
   travelling puts you there in person, and on the floor you are at
   servicing costs half (ENVIRONMENT.wear.onSite). */
const TRANSPORT = {jump: 2000, home: 'mainland',
  /* Ordinary travel (2.9.1): free, needs no research, and takes this many
     seconds of play from the Mainland; between two other sites, both legs.
     While under way you are at no site in person. */
  journey: {seren: 120, corran: 180}, by: {seren: 'by sea', corran: 'by air'}};

/* Physical presence (2.9.1). The site you are at in person runs in full;
   every other open site at `base`, or at the best Remote operations step
   researched (TECH remote). It scales the floor's production share with
   the game open: every flow of electricity into and out of its storage,
   and the fuel and inputs its machines use, together, so nothing is made
   for free. Temperatures, power levels, weather and research do not
   change. Time away is the offline share alone, on every site. */
const REMOTE = {base: .75};

/* Scientific discoveries. Eighteen, three to a rarity, collected at random
   while splitting atoms by hand, running reactors and finishing research.
   One collection for the whole plant. The events are invented; nothing
   here is a claim about real physics.

   The model, in full:
   - A check is one roll: with probability chance[source] something is
     found. Sources: a hand split (at most one eligible split every
     manualCooldown seconds of play), each reactorInterval seconds that a
     floor has at least one reactor running (each floor separately), and
     each finished research project.
   - If something is found, a rarity is drawn by weight (the weights sum
     to 100, so they read as percentages). Then one discovery of that
     rarity not yet collected is picked at random. If all three of that
     rarity are collected, nothing is found: a full rarity never makes the
     rarer ones come faster.
   - No checks run while the game is closed.

   Each discovery has a bonus, as a share added to one stat while it is
   collected. Within a stat, discoveries add up (two +5% make +10%); the
   total then multiplies with technologies, perks, legacy points and
   everything else, once. 'heat' scales only the heat a reactor makes from
   its power, never the ambient part. 'cooling' scales each tower's
   strength before the cap. Rare and rarer are permanent: they survive
   beginning again. Common and Uncommon do not. */
/* Isotopes (2.0). A laboratory draws `rate` E/s from its own floor's
   storage for `time` seconds and then adds `units` to the plant's shared
   stock, so a batch always costs rate × time E. Prices are Flux per unit
   and drift by at most `swing` either way, slowly. The numbers are set
   against the value of the same electricity sold (base ϟ0.70 × the plant's
   sale bonuses, about ×1.36 when the laboratory unlocks, ϟ0.95 per E at
   the average price). Each recipe has its own use (2.0.2, see
   docs/isotope-balance-review-2.0.1.md):
     Carbon-14     1.33 ϟ/E, small and safe: on the mainland it beats
                   exporting at every price, it needs no reactor, but it
                   draws only 4 E/s
     Cobalt-60     1.00 ϟ/E, about break-even; the best use of roughly 8 to
                   23 E/s that would otherwise be wasted
     Iodine-131    1.41 ϟ/E, the best with no electricity to spare, at every
                   price, but only while a reactor on the same floor runs
     Molybdenum-99 0.75 ϟ/E, loses against exporting; the biggest sink for
                   electricity that would otherwise be wasted
   Production is a fictional abstraction: electricity powers the equipment;
   it is not turned into matter. See docs/CHANGELOG.md, 2.0. */
const ISOTOPES = {
  c14: {name: 'Carbon-14', symbol: '¹⁴C', rate: 4, time: 30, units: 5, price: 32,
    text: 'A slowly decaying form of carbon, with a half-life of about 5,700 years. Living things take it in and stop when they die, which is how radiocarbon dating works, and it is used to trace carbon through chemistry and biology.'},
  co60: {name: 'Cobalt-60', symbol: '⁶⁰Co', rate: 12, time: 150, units: 6, price: 300,
    text: 'Gives off strong gamma rays and has a half-life of about 5.3 years. Used to sterilise medical equipment and food, in radiotherapy, and to inspect welds and castings.'},
  i131: {name: 'Iodine-131', symbol: '¹³¹I', rate: 6, time: 180, units: 4, price: 380, needsReactor: true,
    text: 'Has a half-life of about 8 days. The thyroid gathers iodine from the blood, so small amounts are used to diagnose and treat thyroid conditions.'},
  mo99: {name: 'Molybdenum-99', symbol: '⁹⁹Mo', rate: 50, time: 240, units: 10, price: 900,
    text: 'Has a half-life of about 66 hours and decays into technetium-99m, the most widely used isotope in medical imaging. Hospitals receive it in generators and draw off the technetium as needed.'}
};
/* The isotope market (2.4). Each price is the list price times 1 + d, where
   d wanders: every minute it keeps `memory` of itself and takes a random
   shock, so it is always drawn back towards list. A soft limit keeps it
   inside `limit` either way; most of the time it is within about 20%. */
const ISOTOPE_MARKET = {step: 60, memory: .92, shock: .042, limit: .25, terms: 64, history: 60};
/* Automatic isotope sell orders (2.4). They are checked every `interval`
   seconds of plant time. The minimum price moves in steps of `priceStep` of
   the base price, between `lowest` and `highest` of it; the reserve in steps
   of `reserveStep` units. A new order asks for the base price. */
const ISOTOPE_ORDERS = {interval: 10, priceStep: .05, lowest: .75, highest: 1.25, reserveStep: 5, reserveMost: 2000};
/* Units the laboratories' own racks hold before any storage facility. */
const ISOTOPE_SHELF = 50;
/* Fusion fuel (2.5), counted in grams and kept in one stock for the whole
   plant, apart from the isotopes. A processor makes one at a time, like an
   isotope laboratory: `rate` E/s for `time` s, plus `flux` for chemicals and
   handling when a batch begins. Deuterium is separated from water: cheap in
   Flux and steady. Tritium is bred from lithium by the neutrons of a running
   fission reactor on the same floor: twelve times the electricity per batch,
   thirty times the Flux, a tenth of the grams. On a finished plant a
   processor makes about 300 g of deuterium or 12 g of tritium an hour. */
const FUELS = {
  deuterium: {name: 'Deuterium', symbol: 'D', rate: 120, time: 120, units: 10, flux: 2000,
    text: 'Hydrogen with a neutron in its nucleus as well as a proton. About one hydrogen atom in 6,400 in seawater is deuterium, so it is separated from ordinary water, a slow but well understood process.'},
  tritium: {name: 'Tritium', symbol: 'T', rate: 600, time: 300, units: 1, flux: 60000, needsReactor: true,
    text: 'Hydrogen with two neutrons. It is radioactive, with a half-life of about 12 years, so almost none exists naturally. It is bred by exposing lithium to the neutrons inside a running fission reactor.'}
};
/* Grams held before any processor's tanks: a few sealed cylinders. */
const FUEL_BASE = 50;
/* The experimental tokamak (2.7). A simplified game model, not engineering:
   - Heating (0 to 100%) sets where the plasma's temperature is heading; the
     plasma follows over about warmSeconds (coolSeconds when falling). Below
     `ignition` it does not fuse at all.
   - Fusion rises with temperature above ignition, steeply at first and then
     more slowly: burn = ((plasma - ignition) / (1 - ignition)) ^ burnPower,
     0 to 1.
   - Confinement (0 to 100%) holds the plasma. A hotter plasma needs more:
     need = need[0] + need[1] × plasma². Stability heads for
       over + overSlope × (confinement - need), at most 1, with confinement
       to spare, and
       over - underSlope × (need - confinement), at least 0, without,
     over about settleSeconds. A start becomes a running plasma once it is
     past ignition and within a tenth of where the heating is taking it. Advanced magnetic control multiplies the
     confinement a setting gives.
   - Gross electricity = gross × burn × stability × the floor's output bonus,
     in E/s. Fuel burns in proportion to burn, `fuel` grams an hour of each at
     a full burn; short of either, output falls in proportion, and with none
     the plasma goes out safely.
   - Electricity drawn = heating × heatingSetting + magnets × confinement +
     auxiliary, in E/s, whenever the plasma is starting or running, taken
     from the floor's storage after the generators fill it. What it could not
     get scales down the heating and confinement the plasma sees next step.
   - Net = gross - drawn. Gross takes the floor's output factor (Legacy,
     discoveries, programme rewards and Dogger Park's cooling loops) but the draw
     does not, so the margin grows with it. Without upgrades the best net
     at Legacy 0 is about -40 E/s on Mainland or the Gobi Desert, +81 on the finished
     plant and about +275 on Dogger Park with both cooling loops (measured 2.8.2); the
     panel and the NEXT card say when no setting can net above nought.
     All three upgrades make it a modest gain, well below an advanced
     fission reactor.
   - If the plasma stays below ignition, or stability stays below
     disruptBelow, for quenchSeconds, it is shut down safely. A start that
     has not reached ignition after startLimit seconds is abandoned. Restart
     once the old plasma has dispersed below restartBelow.
   Nothing is random, so the same settings always give the same result. */
const TOKAMAK = {
  gross: 750, heating: 700, magnets: 380, auxiliary: 60,
  ignition: .30, burnPower: .5, need: [.10, .85], over: .9, overSlope: .5, underSlope: 2.2,
  warmSeconds: 15, coolSeconds: 8, settleSeconds: 5, stableAt: .75, disruptBelow: .30, quenchSeconds: 15, startLimit: 90,
  restartBelow: .05, step: .05, defaultHeating: .50, defaultConfinement: .50,
  fuel: {deuterium: 30, tritium: 3}, waste: 0,
  /* The basic plasma controller: unlocked by First sustained fusion, fitted
     per tokamak. Every `interval` seconds it moves confinement one step
     towards what the heating set point needs plus `margin`, and steps the
     heating down when the floor cannot supply it or the magnets are at
     their limit. It never starts or restarts a plasma. */
  controller: {flux: 3000000, parts: {precision: 4}, interval: 2, margin: .10}
};
/* The commercial fusion reactor (2.8). The same model as the experimental
   tokamak with an industrial machine's numbers:
   - About five times the gross for about two and a half times the draw.
   - Broader stable range: a hotter plasma needs less confinement
     (0.05 + 0.60 × plasma², so 65% at full heating, against 95%), and
     stability falls more slowly short of it (1.4 a point, against 2.2).
   - More fuel, and more of it wasted the hotter it runs: per unit of
     fusion, fuel × (1 + waste × plasma²), four times as much at
     full heating as at none. That is what makes the priorities differ:
     Maximum output makes the most electricity; Balanced makes the most
     after what its fuel costs to make, and one tritium processor keeps up
     with it; Economy makes the most electricity from each gram, for when
     tritium is short.
   - A plasma controller is fitted as standard (`priorities`, below). */
const FUSION_PLANT = {
  gross: 4000, heating: 1800, magnets: 900, auxiliary: 250,
  ignition: .30, burnPower: .5, need: [.05, .60], over: .9, overSlope: .5, underSlope: 1.4,
  warmSeconds: 20, coolSeconds: 8, settleSeconds: 5, stableAt: .75, disruptBelow: .30, quenchSeconds: 20, startLimit: 120,
  restartBelow: .05, step: .05, defaultHeating: .80, defaultConfinement: .55,
  fuel: {deuterium: 45, tritium: 6}, waste: 3,
  /* The commercial controller: every `interval` seconds one move towards
     the priority's heating and margin of confinement. It eases heating off
     when electricity is short (no lower than `lowest`) or when fuel would
     run out within fuelWarnHours (no lower than Economy), raises it again
     after calmSeconds with nothing short, and restarts a plasma it lost to
     a shortage once there is restartFuelHours of fuel and the floor's other
     machines, plus storage spread over restartSeconds, could carry
     restartShare of an Economy start; after each restart that fails it
     waits restartDelay longer, up to maxDelay. It never restarts one the
     player shut down, nor one lost to instability or a cold plasma. */
  interval: 1, lowest: .40, fuelWarnHours: .25, calmSeconds: 10, restartFuelHours: 1 / 6,
  restartSeconds: 60, restartShare: .75, restartDelay: 60, maxDelay: 1800,
  priorities: {
    economy: {name: 'Economy', heating: .55, margin: .05,
      text: 'The most electricity from each gram of fuel. Less power and far less tritium: for stretching fuel that is not being made.'},
    balanced: {name: 'Balanced', heating: .80, margin: .08,
      text: 'The most income once its fuel is paid for on most floors, and on a first run. It burns about one tritium processor\'s worth, with almost nothing to spare: add a second, or fit Advanced tritium processing, if they are on different sites or the experimental tokamak is running.'},
    maximum: {name: 'Maximum output', heating: 1, margin: .10,
      text: 'The most electricity, and the most income on Dogger Park or once the reactor is well upgraded, if tritium keeps up: about two tritium processors\' worth.'}
  }
};
/* Upgrades fitted to one tokamak, paid for once in components and Flux.
   Each names the effect it multiplies: heating (heating draw), magnetDraw
   (magnet draw), confinement (how well a setting holds) or fuel. */
const TOKAMAK_UPGRADES = {
  heating: {name: 'Improved plasma heating', parts: {modules: 4}, flux: 6000000, tech: 'plasma', heating: .75,
    effect: 'Plasma heating draws 25% less electricity at every setting.'},
  magnets: {name: 'Advanced magnetic control', parts: {precision: 16}, flux: 10000000, tech: 'superconductors', confinement: 1.15,
    effect: 'Each per cent of confinement holds the plasma 15% better, so the same stability takes less magnet power.'},
  injection: {name: 'Fuel injection optimisation', parts: {precision: 8, panels: 20}, flux: 8000000, tech: 'commercialFusion', fuel: .75,
    effect: 'Burns 25% less deuterium and tritium for the same fusion output.'}
};
const FUSION_PLANT_UPGRADES = {
  magnets: {name: 'High-efficiency magnetic systems', parts: {precision: 20}, flux: 15000000, tech: 'superconductors', magnetDraw: .70,
    effect: 'The magnets draw 30% less electricity at every confinement setting.'},
  heating: {name: 'Advanced plasma heating', parts: {modules: 8}, flux: 20000000, tech: 'commercialFusion', heating: .75,
    effect: 'Plasma heating draws 25% less electricity at every setting.'},
  fuel: {name: 'Optimised fuel cycle', parts: {precision: 12, panels: 40}, flux: 12000000, tech: 'commercialFusion', fuel: .75,
    effect: 'Burns 25% less deuterium and tritium for the same fusion output.'}
};
/* Every fusion machine's model and upgrades, by machine type. */
const PLASMA = {tokamak: TOKAMAK, fusionplant: FUSION_PLANT};
const PLASMA_UPGRADES = {tokamak: TOKAMAK_UPGRADES, fusionplant: FUSION_PLANT_UPGRADES};
/* Fusion milestones (2.7), kept for good, through Scientific Legacy. Each is
   counted from real operation, one unbroken spell of plant time. */
const FUSION_MILESTONES = {
  sustained: {name: 'First sustained fusion', seconds: 120,
    text: 'A tokamak held a stable, fully fuelled plasma for two minutes without a break.', reward: 'Unlocks the basic plasma controller.'},
  positive: {name: 'Net positive', seconds: 300,
    text: 'A tokamak made more electricity than it drew, heating, magnets and all, for five minutes without a break.', reward: 'Fusion paid its own way. Opens fusion experiments on the experimental tokamak.'}
};
/* Fusion experiments (2.8.1). Once Net positive is reached, a stable
   experimental tokamak gathers data for one line at a time. Progress is
   counted in full-burn plasma seconds: each step adds the plasma's burn
   (0 to 1) times the seconds, so a level takes about 34 minutes at 65%
   heating and less hotter. Fuel burnt is in proportion to burn too, so a
   level costs about 1.2 g of tritium at any heating. No Flux and no
   components; only the tokamak's own electricity and fuel. A finished level
   multiplies the same field upgradeEffect already reads, for every fusion
   reactor in the plant, `per` to the power of the level, for the current
   run only. Each line at its last level is about half its commercial
   upgrade. After a level the line goes on to its next; after its last, the
   least advanced unfinished line follows by itself. */
const FUSION_EXPERIMENT_WORK = 1440, FUSION_EXPERIMENT_LEVELS = 3;
const FUSION_EXPERIMENTS = {
  diagnostics: {name: 'Plasma diagnostics', field: 'stability', per: 1.0075,
    effect: 'Every fusion reactor\'s plasma settles 0.75% more stable a level, never above 100%. It matters most to a hot commercial plasma.'},
  calibration: {name: 'Magnetic calibration', field: 'magnetDraw', per: .95,
    effect: 'Every fusion reactor\'s magnets draw 5% less electricity a level.'},
  fuelling: {name: 'Fuel injection research', field: 'fuel', per: .96,
    effect: 'Every fusion reactor burns 4% less deuterium and tritium a level, for the same output.'}
};
const FUSION_EXPERIMENT_KEYS = Object.keys(FUSION_EXPERIMENTS);
/* Advanced tritium processing (2.8.1): a fitting for one fusion fuel
   processor. Its tritium batches draw `speed` times the electricity a
   second and finish in 1/speed of the time, so each gram still costs the
   same electricity and the same Flux, made sooner. Deuterium is unchanged.
   Taken once, not given back by dismantling. */
const ADVANCED_TRITIUM = {name: 'Advanced tritium processing', tech: ['fusionFuel', 'commercialFusion'],
  parts: {modules: 4, precision: 12}, flux: 6000000, speed: 1.4,
  effect: 'Tritium batches draw 40% more electricity while they run and run 40% faster: the same electricity and Flux a gram, 40% more tritium an hour. Deuterium is unchanged.'};
/* Fuel storage reservations (2.8.2, in place of 2.8.1's fixed half each).
   Grams of the plant's fuel tanks can be reserved for one fuel: the other
   may never fill them. What is not reserved is shared, first come. With
   AUTO-BALANCE on (the default) the plant reserves `auto` of its tanks,
   split between the fuels in the proportion its fusion reactors burn them,
   so each fuel's protected stock lasts about as long as the other's. With
   no fusion reactor standing it uses the commercial reactor's own ratio.
   Manual settings move in steps of `step` of the tanks. */
const FUEL_RESERVE = {auto: .5, step: .05};
/* Manufactured components (2.6). A materials processor turns isotopes (and,
   for modules, precision components) into components, one recipe at a time
   like an isotope laboratory: `rate` E/s for `time` s, taking `inputs` when a
   batch begins and giving `units` when it ends. The recipes are a game's
   abstraction, not real metallurgy: no real shielding is made of carbon-14.
   Sized so a reactor's shielding takes about five minutes of one laboratory
   and one processor, and an enhancement about half an hour. Kept in one
   stock for the whole plant, with no limit. */
// Upper bound for one processor order including its current batch.
// The largest unmodified build needs 40 precision batches.
const COMPONENT_RUN_MAX = 100;
const COMPONENTS = {
  panels: {name: 'Shielding panels', one: 'shielding panel', symbol: 'SP', inputs: {c14: 5}, rate: 8, time: 60, units: 2,
    use: 'Fitted to a fission reactor as Reactor shielding: the reactor makes 10% less heat.'},
  precision: {name: 'Precision components', one: 'precision component', symbol: 'PC', inputs: {co60: 3, i131: 1}, rate: 25, time: 120, units: 2,
    use: 'Research precision, for the whole research network: +5% research speed a level, three levels. Also go into advanced reactor modules.'},
  modules: {name: 'Advanced reactor modules', one: 'advanced reactor module', symbol: 'RM', inputs: {mo99: 4, precision: 2}, rate: 80, time: 300, units: 1,
    use: 'Fitted to a fission reactor as an Advanced reactor enhancement: +8% electricity.'}
};
/* What the components buy. A fitting is fitted once to one fission reactor
   and goes with it; its Flux is a share of the reactor's price, so a big
   reactor's fitting costs more, as it gives more. Both multiply only the
   one reactor, after everything else. */
const FITTINGS = {
  shielding: {name: 'Reactor shielding', field: 'shielded', component: 'panels', count: 10, fluxShare: .05, minFlux: 2000, heat: .90,
    effect: 'The reactor makes 10% less heat at every power level, so it rests cooler or can run harder for the same temperature. It helps a reactor in High output mode, or one with less than 60 of cooling on its panel; with the full 60, a Standard reactor already reaches its highest power without it.'},
  enhancement: {name: 'Advanced reactor enhancement', field: 'enhanced', component: 'modules', count: 3, fluxShare: .10, minFlux: 5000, output: 1.08,
    effect: 'The reactor makes 8% more electricity at every power level. Its heat is unchanged.'}
};
/* Research precision: three levels for the whole research network, each
   adding 5% to research speed, added to one another (+15% at the top). */
const RESEARCH_PRECISION = {step: .05, levels: [{count: 6, flux: 40000}, {count: 15, flux: 150000}, {count: 30, flux: 500000}]};
const RARITIES = {
  common: {name: 'Common', colour: '#7f8781', weight: 55},
  uncommon: {name: 'Uncommon', colour: '#5b9446', weight: 28},
  rare: {name: 'Rare', permanent: true, colour: '#4479b3', weight: 11},
  epic: {name: 'Epic', permanent: true, colour: '#8659ad', weight: 4.5},
  legendary: {name: 'Legendary', permanent: true, colour: '#b98a26', weight: 1.3},
  mythical: {name: 'Mythical', permanent: true, colour: '#bd4434', weight: .2}
};
const DISCOVERY = {
  chance: {manual: .02, reactor: .05, research: .12},
  manualCooldown: 8, reactorInterval: 60
};
const DISCOVERIES = {
  atomicResonance: {name: 'Atomic Resonance', rarity: 'common', bonus: {manual: .02}, icon: 'atom',
    text: 'A faint periodic signal shows up in the splitter detectors whenever the timing is just right.'},
  improvedConductivity: {name: 'Improved Conductivity', rarity: 'common', bonus: {output: .02}, icon: 'wire',
    text: 'One supplier\'s cable loses noticeably less energy as heat than the rest. Nobody knows what they changed.'},
  efficientStorage: {name: 'Efficient Storage', rarity: 'common', bonus: {storage: .05}, icon: 'cell',
    text: 'One storage bank holds its charge a little longer than its neighbours. Small, but it repeats.'},
  neutronEfficiency: {name: 'Neutron Efficiency', rarity: 'uncommon', bonus: {reactor: .05}, icon: 'neutron',
    text: 'Careful logging shows more neutrons going on to cause further fissions than the design figures assumed.'},
  thermalStability: {name: 'Thermal Stability', rarity: 'uncommon', bonus: {heat: -.05}, icon: 'thermo',
    text: 'Core temperature holds steadier under changing load than any of the models predicted.'},
  researchCalibration: {name: 'Research Calibration', rarity: 'uncommon', bonus: {research: .05}, icon: 'dial',
    text: 'A recalibrated instrument set turns out to have been reading slightly off for months.'},
  isotopeAnomaly: {name: 'Isotope Anomaly', rarity: 'rare', bonus: {reactor: .10}, icon: 'isotope',
    text: 'A fuel sample shows an isotope ratio that does not match its certificate. The supplier cannot explain it either.'},
  superconductiveTrace: {name: 'Superconductive Trace', rarity: 'rare', bonus: {cooling: .10}, icon: 'flake',
    text: 'A cold sample from the cooling loop briefly shows almost no electrical resistance.'},
  industrialBreakthrough: {name: 'Industrial Breakthrough', rarity: 'rare', bonus: {sales: .10}, icon: 'gear',
    text: 'A rearranged production line does the same work in fewer steps, and nobody wants to go back.'},
  quantumResonance: {name: 'Quantum Resonance', rarity: 'epic', bonus: {research: .20}, icon: 'pair',
    text: 'Two detectors at opposite ends of the lab record matching fluctuations. The team keeps measuring.'},
  advancedEnergyRecovery: {name: 'Advanced Energy Recovery', rarity: 'epic', bonus: {output: .15}, icon: 'cycle',
    text: 'Heat that had always been written off as waste turns out to be worth catching.'},
  unusualMaterialStructure: {name: 'Unusual Material Structure', rarity: 'epic', bonus: {storage: .20}, icon: 'lattice',
    text: 'Under the microscope a cell plate shows a crystal pattern none of the reference tables list.'},
  exoticParticleDiscovery: {name: 'Exotic Particle Discovery', rarity: 'legendary', bonus: {reactor: .30}, icon: 'track',
    text: 'A detector track that fits no expected particle. It appears three times, then never again.'},
  perfectThermalEquilibrium: {name: 'Perfect Thermal Equilibrium', rarity: 'legendary', bonus: {heat: -.20}, icon: 'balance',
    text: 'For eleven minutes the whole core sat at one temperature, to the limit of every instrument.'},
  scientificRenaissance: {name: 'Scientific Renaissance', rarity: 'legendary', bonus: {research: .30}, icon: 'star',
    text: 'Results from three unrelated projects suddenly explain one another.'},
  fundamentalEnergyAnomaly: {name: 'Fundamental Energy Anomaly', rarity: 'mythical', bonus: {output: .50}, icon: 'surplus',
    text: 'The plant\'s energy accounts close with a small surplus that nobody can find the source of.'},
  quantumEfficiencyBreakthrough: {name: 'Quantum Efficiency Breakthrough', rarity: 'mythical', bonus: {research: .50}, icon: 'loop',
    text: 'A new way of reading the instruments cuts the time every experiment needs.'},
  unknownAtomicPhenomenon: {name: 'Unknown Atomic Phenomenon', rarity: 'mythical', bonus: {reactor: .40, cooling: .15}, icon: 'unknown',
    text: 'Something in the core behaves in a way no model predicts. It is harmless. It is also unexplained.'}
};

/* Legacy perks, bought with points. Each level costs the next number in costs. */
const LEGACY_BRANCHES = {core: 'Foundations', works: 'Industry', science: 'Research', nuclear: 'Nuclear', sites: 'Logistics'};
const PERKS = {
  seed: {name: 'Seed capital', costs: [1, 3, 6], flux: [0, 600, 6000, 60000],
    text: 'Begin every run with Flux already in the bank.'},
  notes: {name: 'Lab notebooks', costs: [2, 4, 6], boost: {research: 1.15},
    text: '+15% research speed for each level.'},
  contacts: {name: 'Old contacts', costs: [2, 4, 6], boost: {sales: 1.05},
    text: '+5% sale value for each level.'},
  archive: {name: 'Sealed archive', costs: [5],
    text: 'The opening technologies you had researched survive beginning again.'},
  mTooling: {branch: 'works', name: 'Production tooling', costs: [6, 15, 30], ranks: [1, 2, 3], factors: [1, 1.15, 1.30, 1.40],
    text: 'Isotope labs and processors run 15%, 30% or 40% faster at full power. Energy per batch stays the same.'},
  mStandard: {branch: 'works', name: 'Standard parts', costs: [20, 25], ranks: [2, 5], percent: [100, 90, 80],
    text: 'Fusion and transport buildings need 10% or 20% fewer parts. Each quantity rounds up.'},
  mLine: {branch: 'works', name: 'Third production line', costs: [35], ranks: [4], extra: 1,
    text: 'Build a third isotope laboratory and a third materials processor on each floor.'},
  mWorks: {branch: 'works', name: 'Works manager', costs: [40], ranks: [8], capstone: true, share: .5,
    text: 'Start each new run with half the parts for a commercial fusion reactor, rounded down.'},
  rGrants: {branch: 'science', name: 'Research council grants', costs: [5, 12], ranks: [1, 3], minimum: 1000000, price: [1, .85, .7],
    text: 'Technologies priced from 1M Flux cost 15% or 30% less. Excludes site surveys.'},
  rMethods: {branch: 'science', name: 'Published methods', costs: [10], ranks: [2], duration: .85,
    text: 'Cut remaining research time by 15% on technologies priced from 1M Flux, excluding site surveys.'},
  rChemistry: {branch: 'science', name: 'Process chemistry', costs: [20], ranks: [5], units: 3,
    text: 'Each batch yields three precision components for the same materials and electricity.'},
  rTheory: {branch: 'science', name: 'Module theory', costs: [40], ranks: [8], capstone: true, precision: 1,
    text: 'Each advanced reactor module uses one precision component instead of two.'},
  nLicences: {branch: 'nuclear', name: 'Reactor licences', costs: [10, 15], ranks: [4, 7], factors: [1, 1.12, 1.24],
    text: 'Large and advanced fission reactors generate 12% or 24% more electricity.'},
  nDesign: {branch: 'nuclear', name: 'Fusion design office', costs: [15], ranks: [4], factor: 1.10,
    text: 'Commercial fusion generates 10% more electricity before heating and magnet costs.'},
  nHeritage: {branch: 'nuclear', name: 'Plasma heritage', costs: [20, 35], ranks: [5, 7], price: [1, .85, .7], parts: [6, 5, 4],
    text: 'Commercial fusion costs 15% or 30% less Flux. Save a sixth or a third of parts after Standard parts, rounding bills up.'},
  nChief: {branch: 'nuclear', name: 'Chief engineer', costs: [40], ranks: [8], capstone: true, factor: 1.15,
    text: 'Large, advanced and commercial fusion reactors produce a further 15% after other upgrades.'},
  lCharters: {branch: 'sites', name: 'Survey charters', costs: [8], ranks: [1], factor: .5,
    text: 'Dogger Park and Gobi Desert surveys cost half the Flux and take half the time.'},
  lLeases: {branch: 'sites', name: 'Site leases', costs: [5, 12], ranks: [1, 3], step: .04, maximum: .96,
    text: 'Add 4 or 8 percentage points to remote production, including research upgrades, up to 96%.'},
  lPermits: {branch: 'sites', name: 'Export permits', costs: [12, 18], ranks: [2, 6], factors: [1, 1.2, 1.4],
    text: 'Increase researched electricity export limits by 20% or 40%.'},
  lNetwork: {branch: 'sites', name: 'Network licence', costs: [35], ranks: [6], price: [1, .7], parts: [4, 3], chargeFactor: 2,
    text: 'Save 30% of Flux and a quarter of parts on teleporters and terminals after Standard parts, rounding bills up. Double their initial charging rate with enough power. Total energy stays the same.'},
  lHarbour: {branch: 'sites', name: 'Harbour master', costs: [40], ranks: [8], capstone: true, factor: 1.2,
    text: 'Tidal turbines, floating reactors, wind turbines and solar fields generate 20% more electricity.'}
};

/* Experimental ventures: put Flux into an experiment in a laboratory and
   see what comes back. Played with Flux earned in the game only; nothing
   here can be bought.

   The stake is minutes of the plant's industrial income: electricity
   leaving the plant (after cooling towers) at the average market price,
   with every sale bonus, on all floors. It is not the Flux in the bank, so
   spending or hoarding Flux does not move it, and it grows with the plant.
   It is rounded to two figures and kept between min and max.

   Each outcome pays its multiple of the stake, exactly. The odds follow
   the way risk levels work in games like Plinko and in slots of
   different volatility: every level returns the same on average, and
   only the spread changes. All three return 95% of the stake on average,
   so on average every experiment loses a little and is never a better
   way to earn than the plant, and a bigger stake is not punished with
   worse odds. Going up a level, the chance of any profit falls (60%,
   45%, 25%), Extraordinary gets rarer (4%, 2%, 1%) and pays far more
   (2.75, 7 and 27 times), and its chance of a discovery rises (5%, 20%,
   75%, so 0.2%, 0.4% and 0.75% an experiment). The result is fixed when the experiment starts, from a
   sequence seeded once per save, so reloading cannot change it; only
   accepting it moves on to the next. An Extraordinary breakthrough also
   has a chance of a Scientific Discovery, found the usual way (same
   rarity odds, nothing already collected). Payouts are not sales, so
   they do not count towards Legacy points. */
const VENTURES = {
  cooldown: 60,        // seconds after collecting a result before the next can start
  kinds: {
    basic: {name: 'Basic Experiment', risk: 'Low investment. Relatively low risk. Smaller rewards.',
      minutes: 1, min: 25, max: 2e6, seconds: 30, discovery: .05,
      outcomes: [['failure', .10, 0], ['partial', .30, .6], ['success', .45, 1.1], ['major', .11, 1.5], ['extraordinary', .04, 2.75]]},
    advanced: {name: 'Advanced Experiment', risk: 'Moderate investment. Bigger rewards, bigger losses.',
      minutes: 4, min: 100, max: 1e7, seconds: 90, discovery: .20,
      outcomes: [['failure', .30, 0], ['partial', .25, .4], ['success', .30, 1.5], ['major', .13, 2], ['extraordinary', .02, 7]]},
    risky: {name: 'High-Risk Experiment', risk: 'Large investment. Usually fails. Occasionally enormous.',
      minutes: 12, min: 400, max: 4e7, seconds: 180, discovery: .75,
      outcomes: [['failure', .55, 0], ['partial', .20, .3], ['success', .17, 2], ['major', .07, 4], ['extraordinary', .01, 27]]}
  },
  results: {
    failure: {name: 'Failure', colour: '#9a6a5c'},
    partial: {name: 'Partial recovery', colour: '#8a8466'},
    success: {name: 'Successful experiment', colour: '#5b8a4a'},
    major: {name: 'Major breakthrough', colour: '#4479b3'},
    extraordinary: {name: 'Extraordinary breakthrough', colour: '#b98a26'}
  }
};

/* The Scientific Development Programme: five stages, each a short list of
   objectives and a reward for this run. Objectives read what the game
   already counts. Each says what it is measured over:
     run      since the last Scientific Legacy (or the start)
     stage    since this stage began
     now      true at this moment (a machine owned, a tower working)
     peak     reached at any moment during this stage
     lifetime everything earned in every run
   Rewards multiply a stat for this run only, through technologyFactor, or
   pay Flux once; Scientific Legacy clears them and starts again at Stage 1.
   The highest stage ever completed is kept, as a record only. */
/* First steps (early game, 2.1). Short one-time tasks shown in the
   programme tracker during the opening minutes, each paying a small Flux
   grant the moment it is done. Once per save: Scientific Legacy does not
   offer them again, so they cannot be farmed. Grants are not sales, so they
   count for no programme objective and no Legacy points. */
const FIRST_STEPS = [
  {key: 'splits', kind: 'splits', target: 3, flux: 10, text: 'Complete 3 atom splits'},
  {key: 'perfect', kind: 'perfect', target: 3, flux: 25, text: 'Land 3 Perfect splits'},
  {key: 'sell', kind: 'sold', target: 50, flux: 25, text: 'Sell 50 kWh of electricity'},
  {key: 'upgrade', kind: 'upgrades', target: 1, flux: 30, text: 'Buy an upgrade'},
  {key: 'auto', kind: 'own', type: 'auto', target: 1, flux: 60, text: 'Build an automatic atom splitter'},
  {key: 'auto2', kind: 'own', type: 'auto', target: 2, flux: 75, text: 'Own two automatic atom splitters'},
  {key: 'lab', kind: 'own', type: 'lab', target: 1, flux: 200, text: 'Build a research laboratory'}
];
const PROGRAMME = [
  {key: 'foundations', title: 'Atomic foundations',
    objectives: [
      {kind: 'splits', target: 10, scope: 'run', text: 'Complete 10 manual atom splits'},
      {kind: 'produced', target: 100, scope: 'run', text: 'Generate 100 kWh'},
      {kind: 'earned', target: 100, scope: 'run', text: 'Earn ϟ100 from electricity sales',
        hint: 'Grants do not count. Sell electricity at the Flux Exchange.'}],
    reward: {flux: 100, text: 'ϟ100 development grant'}},
  {key: 'automation', title: 'Industrial automation',
    objectives: [
      {kind: 'own', type: 'auto', target: 1, scope: 'now', text: 'Own an automatic atom splitter'},
      {kind: 'rate', target: 10, scope: 'peak', text: 'Reach 36 MW of output',
        hint: 'Two splitters are the limit for now: fit precision drives, then research Automated efficiency for the advanced splitter.'},
      {kind: 'techs', target: 2, scope: 'run', text: 'Complete any two technologies',
        hint: 'Build a laboratory from Construct. Improved atomic experimentation and Electrical switchgear lead to Nuclear physics, which the reactor needs.'}],
    reward: {stat: 'output', factor: 1.05, text: '+5% electricity production'}},
  {key: 'fission', title: 'Experimental fission',
    objectives: [
      {kind: 'own', type: 'reactor', target: 1, scope: 'now', text: 'Own an experimental nuclear reactor',
        hint: 'Research Nuclear physics (after Automated efficiency and Coolant controls), then build the reactor from Construct.'},
      {kind: 'stageProduced', target: 5000, scope: 'stage', text: 'Generate 5 MWh during this stage'},
      {kind: 'sustain', target: 60, scope: 'run', text: 'Run a reactor at 125% power or more for 60 s without a shutdown',
        hint: 'Raise the power level in the reactor\'s panel. At 125% in Standard mode it settles near 82, below the shutdown at 100.'}],
    reward: {stat: 'reactor', factor: 1.10, text: '+10% reactor electricity'}},
  {key: 'commercial', title: 'Commercial nuclear power',
    objectives: [
      {kind: 'own', type: 'commercial', target: 1, scope: 'now', text: 'Own a commercial nuclear reactor'},
      {kind: 'rate', target: 100, scope: 'peak', text: 'Reach 360 MW of output'},
      {kind: 'tower', target: 1, scope: 'now', text: 'Run a cooling tower with a reactor in range'}],
    reward: {stat: 'research', factor: 1.10, text: '+10% research speed'}},
  {key: 'expansion', title: 'Industrial expansion',
    objectives: [
      {kind: 'floors', target: 2, scope: 'now', text: 'Open a second plant floor'},
      {kind: 'lifetime', target: 100000, scope: 'lifetime', text: 'Earn ϟ100,000 from sales, over all runs'},
      {kind: 'stageTechs', target: 5, scope: 'stage', text: 'Complete five more technologies during this stage'}],
    reward: {stat: 'sales', factor: 1.10, text: '+10% electricity sale value'}}
];
