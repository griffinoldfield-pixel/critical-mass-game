window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/ui.js');
/* DOM interface, synthesised sound and the main runtime. */
const $ = id => document.getElementById(id);
const ICONS = {
  energy: '<path d="M13 2 5 13h6l-1 9 9-12h-6z"/>',
  output: '<path d="M3 13h4l3-7 4 13 3-6h4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 2 4 0 .6 2.5 2.1 1.2 2.5-.7 2 3.4-1.9 1.8v2.5l1.9 1.8-2 3.4-2.6-.7-2 1.2-.6 2.5h-4l-.6-2.5-2-1.2-2.6.7-2-3.4 1.9-1.8v-2.5L2.8 8.4l2-3.4 2.5.7 2.1-1.2z" transform="translate(.1 .5) scale(.99)"/>',
  build: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 0 8 4.5-8 4.5-8-4.5m8 4.5v9"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  center: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>'
};
function icon(name) {
  return '<svg class="icon" role="presentation" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });
// The game's icon (powerworks/brand/icon.svg): a cooling tower on a paper plate.
$('brand-icon').innerHTML = '<svg class="icon" viewBox="0 0 64 64" role="presentation"><rect x="2" y="2" width="60" height="60" rx="12" fill="#f9faf7" stroke="#28342b" stroke-width="4"/><path d="M22.5 15h19c-3.2 10-3.4 19 4.5 33.5h-28C25.9 34 25.7 25 22.5 15Z" fill="#28342b"/><ellipse cx="32" cy="15" rx="9.5" ry="2.6" fill="#79bbc9"/><path d="M13 48.5h38" stroke="#28342b" stroke-width="4" stroke-linecap="round"/></svg>';
function amount(value, precision = 0) {
  // A value that would round up to 1000.0 of one unit is shown in the next:
  // ϟ999,950 is ϟ1.0M, not ϟ1000.0K (2.9.2).
  for (const [n, suffix] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e4, 'K']]) {
    if (Math.abs(value) >= (n === 1e4 ? n : n - n / 20000)) return (value / (n === 1e4 ? 1e3 : n)).toFixed(1) + suffix;
  }
  return value.toLocaleString('en-US', {minimumFractionDigits: precision, maximumFractionDigits: precision});
}
function compact(value) { return amount(value, Number(Math.abs(value % 1) > .015 && Math.abs(value) < 100)); }
const money = (n, precision = 2) => 'ϟ' + amount(n, precision);
const roundedEnergy = n => Math.floor(n * 10 + 1e-6) / 10;
const machineName = b => b.type === 'reactor' && b.level ? 'Experimental reactor MK-II' : MACHINES[b.type].name;
const machineStage = b => machineUpgrades(MACHINES[b.type])[b.level - 1]?.stage || MACHINES[b.type].baseStage || (b.type === 'reactor' ? 'MK-I' : 'Standard');
function setText(id, value) {
  const el = $(id);
  if (el && el.textContent !== String(value)) el.textContent = value;
}
function setWidth(id, percentage) {
  if ($(id)) $(id).style.width = clamp(percentage, 0, 100) + '%';
}
/* game is everything; state is the floor on screen. */
let game = freshGame(), localReady = true, awaySummary = null;
/* A save that is there but cannot be read (2.8.2) is never overwritten:
   it is copied aside and autosave stays off until the player imports a
   save or starts a new plant. Before, the next autosave replaced it with
   an empty plant. */
let saveBlocked = false;
// If the browser refuses a read we do not know which plant is stored or
// who owns it. Only a fresh load can establish that safely.
let storageReadFailed = false;
// Keep the exact last read or confirmed write. A page that does not use
// the tab marker can still replace the plant between two autosaves.
let storedPlant = null;
const storageReadNote = 'Cannot read browser storage. Saving is off in this tab. Reload to try again.';
/* Looking at a ready-made plant: nothing is loaded and nothing is saved. */
/* Asked for as #stage-mid (works everywhere, the web version included) or
   the older ?stage=mid. Changing the # reloads into the other plant. */
const stageAsked = () => location.hash.startsWith('#stage-') ? location.hash.slice(7) : new URLSearchParams(location.search).get('stage');
const viewing = STAGES.find(stage => stage === stageAsked()) || '';
addEventListener('hashchange', () => { if ((STAGES.find(stage => stage === stageAsked()) || '') !== viewing) location.reload(); });
/* The web version runs in a frame that cannot download files. */
const onWeb = window.CRITICAL_MASS_WEB === true;
const inlineScripts = !document.querySelector('script[src]');
const safariBrowser = /^((?!chrome|chromium|android|crios|fxios|edg|opr).)*safari/i.test(navigator.userAgent);
/* The copies built for the web sit beside a page on what is new; the plain file does not. */
const guideLink = typeof window.CRITICAL_MASS_GUIDE === 'string' ? window.CRITICAL_MASS_GUIDE : '';
const stageLink = stage => '#stage-' + stage;
const myPlantLink = () => location.search ? location.pathname + '#plant' : '#plant';
/* The 2D and 3D views of the same plant: one save, two pages. Which one a
   player prefers is kept apart from the save, so neither page can lose it.
   Only copies that have the other page beside them offer it: this project
   served locally, and the published site, where 3D is the game at the top
   and the classic 2D page sits in classic/ (3.0.0-beta.2;
   powerworks-3d/publish.py sets CRITICAL_MASS_SITE on both). */
const VIEW_KEY = 'critical-mass.view';
const thisView = window.CRITICAL_MASS_3D ? '3d' : '2d';
const onWebsite = () => !!window.CRITICAL_MASS_SITE;
function otherViewLink() {
  if (location.protocol === 'file:') return '';
  if (onWebsite()) return thisView === '3d' ? 'classic/' : '../';
  const path = location.pathname;
  if (thisView === '3d') return path.includes('/powerworks-3d/') ? '/powerworks/' : '';
  if (path.includes('/powerworks/')) return '/powerworks-3d/web/';
  return '';
}
function chosenView() { try { return localStorage.getItem(VIEW_KEY) || ''; } catch { return ''; } }
function chooseView(view) {
  try { localStorage.setItem(VIEW_KEY, view); } catch { /* this visit only */ }
  // A ready-made plant stays the same ready-made plant in the other view.
  if (view !== thisView && otherViewLink()) location.href = otherViewLink() + (viewing ? stageLink(viewing) : location.hash);
}
// A ready-made plant, a page in a frame (the tests) or a link with its own
// query string stays where it was asked for. Only the 2D page sends a player
// on: 3D is the main game, so its page always opens, whatever was chosen
// before (3.0.0-beta.2), and a player who chose 2D finds it in Settings.
const leavingForView = !viewing && !location.search && window.top === window && thisView === '2d' &&
  chosenView() === '3d' && otherViewLink() !== '';
if (leavingForView) location.replace(otherViewLink());
/* A page on its way to the player's chosen view neither loads, claims nor
   saves the plant (beta): the script runs on until the next page arrives,
   and a save from here would stamp the plant as saved just now, so the page
   the player lands on would find no time away and show no Offline progress. */
const keepsNoSave = !!viewing || leavingForView;
/* The save that could not be read, kept for its Export button, and what
   went wrong with it. A plant whose time away could not be worked out
   loads as it was saved instead of being set aside (beta). */
let unreadSave = null, unreadError = null, awayFailed = false, upgradeRaw = null;
if (viewing) game = buildStage(viewing);
else if (!leavingForView) {
  let raw = null;
  try { raw = storedPlant = localStorage.getItem(SAVE_KEY); }
  catch { storageReadFailed = saveBlocked = true; }
  if (raw !== null) {
    try { game = parseGame(raw); }
    catch (error) {
      game = freshGame();
      saveBlocked = true; unreadSave = raw; unreadError = error;
      // The original also stays under SAVE_KEY until something is saved over it.
      keepRejected(localStorage, raw);
    }
  }
  if (raw && !saveBlocked) {
    if (requiresUpgradeCopy(raw)) upgradeRaw = raw;
    try {
      if (game.savedAt) awaySummary = offlineProgress(game, (Date.now() - game.savedAt) / 1000);
      if (!untouchedPlant(game)) keepGood(localStorage, raw);
    } catch (error) {
      // The save itself read perfectly well: a fault in working out the time
      // away costs that time, not the plant.
      console.error(error);
      game = parseGame(raw); awaySummary = null; awayFailed = true;
    }
  }
  if (raw === null && !storageReadFailed) {
    try { localStorage.setItem(SAVE_KEY + '.probe', '1'); localStorage.removeItem(SAVE_KEY + '.probe'); }
    catch { localReady = false; }
  }
}
let state = game.worlds[game.current];
let occupancy = occupied(state.buildings);
let selectedId = null, placement = null, techSelected = 'atomic', techSignature = '', techDetailsKey = '';
/* Which side of the laboratory is showing, and whether the last result card is up. */
let labTab = 'tree', ventureSignature = '', ventureCardShown = false;
const toastLines = [];
let toastLast = -10;
let toastTimer = 0, saveTimer = 0, audio = null, masterGain = null, lastHum = 0;
let splitResult = '', perfectStreak = 0;
let pendingDismantle = null, dismantleAskedAt = -1e9;
const panel = $('panel'), buildMenu = $('build-menu'), techMenu = $('tech-menu'), settingsMenu = $('settings-menu');
const narrowScreen = matchMedia('(max-width: 680px)');
const legacyMenu = $('legacy-menu'), reader = $('reader'), discoveryMenu = $('discovery-menu'), programmeMenu = $('programme-menu');
const materialsMenu = $('materials-menu'), environmentMenu = $('environment-menu'), networkMenu = $('network-menu'), jumpMenu = $('jump-menu');
/* On a narrow screen the top bar is as tall as its buttons need; the
   stylesheet places the floor name and the panels below it from --hud. */
{
  const hud = document.querySelector('.hud'), root = document.documentElement;
  // The floor name and the floor list move with it, so tags measure them again.
  const measure = () => { hudHeight = hud.offsetHeight; hudStale = true; root.style.setProperty('--hud', hudHeight + 'px'); };
  if (window.ResizeObserver) new ResizeObserver(measure).observe(hud);
  measure();
}
const surfaces = [panel, buildMenu, techMenu, settingsMenu, legacyMenu, reader, discoveryMenu, programmeMenu, materialsMenu, environmentMenu, networkMenu, jumpMenu];
const uiNumbers = {flux: state.bank.flux, energy: state.energy, rate: effectiveOutput(state)};
let lastSave = 0, resetting = false;
/* A save read from a file and waiting for Replace my plant, and the backup
   waiting for Confirm restore (beta). */
let pendingImport = null, restoring = '';
function saveText(message, failed = false) {
  const node = $('save-status');
  node.classList.toggle('error', failed);
  node.lastElementChild.textContent = message;
  node.title = message;
}
/* One tab owns the save (2.9.2). Two open tabs used to save over each other,
   so what was played in one was lost when the other came back or closed.
   The tab that last loaded the plant, or was given one by an import or a new
   plant, owns it; any other stops saving and says so, and a reload there
   loads the newest plant and takes it over. */
const tabId = Math.random().toString(36).slice(2), OWNER_KEY = SAVE_KEY + '.tab';
let savedElsewhere = false;
const elsewhereNote = 'This plant is being played in another tab, so this one has stopped saving. Reload here to carry on in this tab.';
// A ready-made plant never saves, so it never takes the save from a real tab.
function claimSave() {
  if (keepsNoSave || storageReadFailed) return;
  try {
    if (localStorage.getItem(SAVE_KEY) !== storedPlant) { noteElsewhere(); return; }
    localStorage.setItem(OWNER_KEY, tabId);
  } catch { /* Check both keys again before saving. */ }
}
function ownsSave() {
  if (storageReadFailed) return false;
  try {
    const owner = localStorage.getItem(OWNER_KEY);
    return (owner === null || owner === tabId) && localStorage.getItem(SAVE_KEY) === storedPlant;
  } catch {
    storageReadFailed = saveBlocked = true;
    clearTimeout(saveTimer);
    noteUnread();
    return false;
  }
}
function noteElsewhere() {
  if (savedElsewhere || storageReadFailed) return;
  savedElsewhere = true;
  clearTimeout(saveTimer);
  saveText('Open in another tab · not saving', true);
  toast(elsewhereNote);
  // It stays on screen until a reload: the save pill is hidden on most
  // screens, and a message shown while the tab was in the background is
  // never seen.
  const note = $('stage-note');
  note.innerHTML = '<span>' + elsewhereNote + '</span><button type="button" id="reload-here">Reload here</button>';
  note.hidden = false; note.classList.add('elsewhere');
  $('reload-here').addEventListener('click', () => location.reload());
}
/* A save that could not be read, or was made by a newer version (beta): a
   note that stays on screen until the player chooses, where there used to
   be a toast that went after 12 seconds. */
function noteUnread() {
  saveText('Save not read · autosave off', true);
  const note = $('stage-note');
  if (storageReadFailed) {
    note.innerHTML = '<span>' + storageReadNote + '</span><button type="button" id="reload-here">Reload</button>';
    note.hidden = false; note.classList.add('elsewhere');
    $('reload-here').addEventListener('click', () => location.reload());
    return;
  }
  const newer = unreadError?.newer === true, good = saveSummary(backupText('good'));
  note.innerHTML = '<span>' + (newer ? 'Your plant was saved by a newer version of Critical Mass, so this page will not save over it. Reload to get the newest version.' :
    'Your saved plant could not be read. It is kept as it was, and nothing is saved over it until you choose.') + '</span>' +
    (newer ? '<button type="button" data-unread="reload">Reload</button>' : '') +
    (good ? '<button type="button" data-unread="good">Restore last good plant</button>' : '') +
    // The web version cannot download files.
    (onWeb ? '' : '<button type="button" data-unread="export">Export the unread save</button>') +
    '<button type="button" data-unread="new">Start a new plant</button>';
  note.hidden = false; note.classList.add('elsewhere');
  for (const b of note.querySelectorAll('[data-unread]')) b.addEventListener('click', () => {
    const what = b.dataset.unread;
    if (what === 'reload') location.reload();
    else if (what === 'export') exportUnread();
    else if (what === 'good') restoreBackup('good');
    else if (replacePlant(freshGame()) !== null) toast('New plant started · the save that could not be read is still kept in this browser');
  });
}
function exportUnread() {
  if (unreadSave !== null) download(new Blob([unreadSave], {type: 'application/json'}), 'critical-mass-unread-save.json');
}
function backupText(key) { try { return localStorage.getItem(BACKUP_KEYS[key]); } catch { return null; } }
function restoreBackup(key) {
  let next;
  try { next = parseGame(backupText(key)); }
  catch (error) { toast('This backup could not be read: ' + error.message); return; }
  const kept = replacePlant(next);
  if (kept === null) return;
  sound('research'); toast('Backup restored' + (kept ? ' · the plant it replaced is the before copy in Settings' : ''));
}
claimSave();
addEventListener('storage', e => {
  if (keepsNoSave || savedElsewhere || (e.key !== OWNER_KEY && e.key !== SAVE_KEY && e.key !== null)) return;
  if (!ownsSave()) noteElsewhere();
});
// Coming back to a tab that has stopped saving says so again.
document.addEventListener('visibilitychange', () => {
  if (document.hidden || keepsNoSave) return;
  if (savedElsewhere) toast(elsewhereNote);
  else if (!ownsSave()) noteElsewhere();
});
/* A plant that would not load back as itself (see checkedSave) is not
   saved: the last good save stays, a note says so and stays on screen, and
   Export still works, so the plant can be sent with a report (beta). */
let savePaused = false;
const pausedNote = 'Something in this plant has gone wrong, so saving has paused and your last good save is kept.';
function notePaused() {
  if (savePaused) return;
  savePaused = true;
  console.error('Save paused: the plant would not load back as itself.');
  const note = $('stage-note');
  note.innerHTML = '<span>' + pausedNote + (onWeb ? ' Reload to carry on from it.' : ' Export the plant to report it, or reload to carry on from that save.') + '</span>' +
    (onWeb ? '' : '<button type="button" id="paused-export">Export save</button>') + '<button type="button" id="paused-reload">Reload</button>';
  note.hidden = false; note.classList.add('elsewhere');
  $('paused-export')?.addEventListener('click', exportSave);
  $('paused-reload').addEventListener('click', () => location.reload());
}
/* Asked once, after the first save of a plant with something in it: the
   browser may then keep this site's storage when space runs short, or, in
   Safari, past seven days without a visit. It may also say no; nothing
   else depends on it. */
let persistAsked = false;
function askToKeepStorage() {
  if (persistAsked) return;
  persistAsked = true;
  try { navigator.storage?.persisted?.().then(kept => kept || navigator.storage.persist()).catch(() => {}); } catch { /* not offered here */ }
}
// Save status is hidden on smaller screens. Keep a retry and a way
// out visible if the browser refuses an ordinary save.
function noteWriteFailed() {
  localReady = false;
  lastSave = currentTime;
  clearTimeout(saveTimer);
  saveText(onWeb ? 'Not saving' : 'Export to save', true);
  const note = $('stage-note');
  if (!note.hidden && $('save-retry')) return;
  note.innerHTML = '<span>Could not save. Keep this tab open and check your browser storage.</span>' +
    (onWeb ? '' : '<button type="button" id="save-export">Export save</button>') +
    '<button type="button" id="save-retry">Try saving</button>';
  note.hidden = false; note.classList.add('elsewhere');
  $('save-export')?.addEventListener('click', exportSave);
  $('save-retry').addEventListener('click', () => saveGame(true));
}
function noteSaved(show) {
  if (!localReady || savePaused) { savePaused = false; $('stage-note').hidden = true; }
  localReady = true;
  lastSave = currentTime;
  clearTimeout(saveTimer);
  saveText('Saved');
  saveTimer = setTimeout(() => saveText('Autosave on'), 2600);
  if (show) toast('Plant progress saved');
  if (!persistAsked && !untouchedPlant(game)) askToKeepStorage();
}
function exportUpgrade(key) {
  // A pending save can differ from both copies already listed in Settings.
  const raw = key ? backupText(key) : upgradeRaw;
  if (!raw || onWeb) return;
  const name = key === 'upgrade2' ? 'critical-mass-before-batch-limits.json' : 'critical-mass-before-upgrade.json';
  download(new Blob([raw], {type: 'application/json'}), name);
}
function readyToUpgrade() {
  if (upgradeRaw === null || keepUpgradeCopy(localStorage, upgradeRaw)) return true;
  lastSave = currentTime;
  clearTimeout(saveTimer);
  saveText('Save paused · backup needed', true);
  const note = $('stage-note');
  note.innerHTML = '<span>Saving paused. Your older save is untouched. Check that this is the only game tab and that your browser has space, then try saving again.</span>' +
    (onWeb ? '' : '<button type="button" id="upgrade-export">Export old save</button>') +
    '<button type="button" id="upgrade-retry">Try saving</button>';
  note.hidden = false; note.classList.add('elsewhere');
  $('upgrade-export')?.addEventListener('click', () => exportUpgrade());
  $('upgrade-retry').addEventListener('click', () => saveGame(true));
  savePaused = true;
  return false;
}
// If the read after a write fails, we do not know which plant survived.
// Keep the before copy available until the player can reload and check.
function writePlant(text) {
  if (!ownsSave()) { noteElsewhere(); return false; }
  localStorage.setItem(SAVE_KEY, text);
  let actual;
  try { actual = localStorage.getItem(SAVE_KEY); }
  catch {
    storageReadFailed = saveBlocked = true;
    clearTimeout(saveTimer);
    noteUnread();
    return false;
  }
  if (actual !== text) {
    if (actual === storedPlant) throw new Error('Save write declined');
    noteElsewhere();
    return false;
  }
  storedPlant = text;
  upgradeRaw = null;
  return true;
}
function saveGame(show = false) {
  if (keepsNoSave) return true;
  if (!savedElsewhere && !ownsSave()) noteElsewhere();
  if (savedElsewhere) {
    lastSave = currentTime;
    saveText('Open in another tab · not saving', true);
    if (show) toast(elsewhereNote);
    return false;
  }
  if (saveBlocked) {
    lastSave = currentTime;
    saveText('Save not read · autosave off', true);
    if (show) toast(storageReadFailed ? storageReadNote : unreadError?.newer ? 'Your plant was saved by a newer version, so nothing is saved over it. Reload to get the newest version.' :
      'Your saved plant could not be read, so it is kept and nothing is saved over it. Import a save or start a new plant in Settings.');
    return false;
  }
  const text = checkedSave(game);
  if (!text) {
    lastSave = currentTime;
    clearTimeout(saveTimer);
    saveText('Save paused · plant state invalid', true);
    notePaused();
    if (show) toast(pausedNote);
    return false;
  }
  if (!readyToUpgrade()) return false;
  const upgrading = upgradeRaw !== null;
  try {
    if (!writePlant(text)) return false;
    noteSaved(show);
  } catch {
    noteWriteFailed();
    if (show) toast(onWeb ? 'Browser storage unavailable, so this plant cannot be saved here.' : 'Browser storage unavailable. Use Export save.');
    return false;
  }
  // The first save may happen while Settings is open. Leave its other controls in place.
  if (upgrading && !settingsMenu.hidden) $('settings-backups').innerHTML = backupsSection();
  return true;
}
/* Commit the replacement to storage before switching the visible plant.
   null means it was refused. false means no before copy was needed. */
function replacePlant(next) {
  if (keepsNoSave) { restore(next); return false; }
  if (savedElsewhere || !ownsSave()) {
    if (!storageReadFailed) noteElsewhere();
    toast(storageReadFailed ? storageReadNote : elsewhereNote);
    return null;
  }
  const text = checkedSave(next);
  if (!text) { toast('The replacement could not be saved. Your current plant is unchanged.'); return null; }
  if (!readyToUpgrade()) return null;
  let kept = false, previous;
  try {
    // A full store can refuse an extra backup but accept a smaller reset.
    // Never proceed on the assumption that the copy was written.
    if (saveBlocked && unreadSave !== null && !keepRejected(localStorage, unreadSave)) {
      toast('Cannot back up the unread save. It is still in place.');
      return null;
    }
    if (!untouchedPlant(game)) {
      previous = localStorage.getItem(BACKUP_KEYS.before);
      kept = keepBefore(localStorage, game);
      if (!kept) { toast('Cannot save a backup. Your current plant is unchanged.'); return null; }
    }
    if (!writePlant(text)) return null;
  } catch {
    // In particular, restoring the before copy must not consume it if the
    // larger plant does not fit. The original primary save is still intact.
    if (kept) {
      try {
        if (previous === null) localStorage.removeItem(BACKUP_KEYS.before);
        else localStorage.setItem(BACKUP_KEYS.before, previous);
      } catch { toast('The previous backup could not be put back.'); }
    }
    toast('Cannot save the replacement. Your current plant is unchanged.');
    return null;
  }
  restore(next);
  noteSaved(false);
  return kept;
}
function download(blob, filename) {
  const link = document.createElement('a'), url = URL.createObjectURL(blob);
  link.href = url; link.download = filename;
  document.body.append(link);
  link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function exportSave() {
  download(new Blob([serializeGame(game, 2)], {type: 'application/json'}), 'critical-mass-save.json');
  toast('Save exported');
}
function exportGame() {
  const copy = document.documentElement.cloneNode(true);
  for (const id of ['machine-labels', 'crew-name', 'panel', 'build-menu', 'tech-menu', 'settings-menu', 'legacy-menu', 'reader', 'hover-card', 'discovery-menu', 'discovery-note', 'world-switch']) copy.querySelector('#' + id).replaceChildren();
  for (const id of ['panel', 'build-menu', 'tech-menu', 'settings-menu', 'legacy-menu', 'reader', 'hover-card', 'discovery-menu', 'programme-menu', 'programme-tracker', 'discovery-note', 'offline-summary', 'venture-result', 'world-switch', 'legacy-button', 'materials-button', 'materials-menu', 'stage-note', 'crew-name', 'placement-note', 'move-note', 'toast',
    'environment-menu', 'network-menu', 'network-button', 'portal']) copy.querySelector('#' + id).hidden = true;
  for (const id of ['environment-menu', 'network-menu']) copy.querySelector('#' + id).replaceChildren();
  for (const id of ['world', 'zoom-value', 'coordinates', 'hud-energy', 'save-status', 'build-button']) copy.querySelector('#' + id).removeAttribute('style');
  copy.querySelector('#world').className = '';
  download(new Blob(['<!doctype html>\n' + copy.outerHTML], {type: 'text/html'}), 'critical-mass.html');
  toast('Standalone HTML exported');
}
/* A ready-made plant is bigger than the opening view, so it starts further out. */
function openingCamera() {
  resetCamera(true);
  if (!viewing || viewing === 'start') return;
  // Reserve the site list and objectives on the first visit to each floor.
  // The 3D offshore shortcut composes its own shot while Godot is loading.
  const sea = state.world === 'seren';
  const offshoreShortcut = sea && typeof viewReady !== 'undefined' && !viewReady;
  if (width > 680 && state.buildings.length && !offshoreShortcut) {
    // A border around all four sides projects to twice its width on each
    // diagonal. Include the piles below the sea decks in the lower bound.
    const border = 2 * (sea ? .23 : .55);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const b of state.buildings) {
      const {size, height} = MACHINES[b.type];
      const [x, y] = viewPoint(b.x + size / 2, b.y + size / 2);
      const edge = (size + border) * ISO_X;
      x0 = Math.min(x0, x - edge); x1 = Math.max(x1, x + edge);
      y0 = Math.min(y0, y - size * ISO_Y - height);
      y1 = Math.max(y1, y + (size + border) * ISO_Y + (sea ? 50 : 0));
    }
    // The tracker (23px inset, 250px wide) has yet to appear at launch.
    const left = 273 + 10, right = width - 10;
    // During a 3D site change the second line of the label briefly hides.
    const top = viewing === 'end' ? Math.max(142, document.querySelector('.site-label').getBoundingClientRect().bottom) + 4 : hudHeight + 12;
    const bottom = $('stage-note').getBoundingClientRect().top - 9;
    const fit = Math.min((right - left) / (x1 - x0), (bottom - top) / (y1 - y0));
    zoomBy(Math.min(.8, fit / scale()), ...center(), true);
    camera.targetX = (x0 + x1) / 2;
    camera.targetY = (y0 + y1) / 2;
    moveCamera(centreX() - (left + right) / 2, centreY() - (top + bottom) / 2);
    camera.x = camera.targetX; camera.y = camera.targetY;
    return;
  }
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const b of state.buildings) {
    const size = MACHINES[b.type].size;
    left = Math.min(left, b.x); right = Math.max(right, b.x + size);
    top = Math.min(top, b.y); bottom = Math.max(bottom, b.y + size);
  }
  [camera.targetX, camera.targetY] = viewPoint((left + right) / 2, (top + bottom) / 2, 30);
  camera.x = camera.targetX; camera.y = camera.targetY;
  zoomBy(viewing === 'end' ? .56 : .8, ...center(), true);
}
/* Each floor remembers where the camera was left. */
const cameras = {};
/* Puts a floor on screen. Everything that belongs to the old floor's
   picture goes: tags, sparks, the half-finished move. */
function showWorld(id) {
  settleRubenNow();
  game.current = id;
  state = game.worlds[id]; occupancy = occupied(state.buildings);
  constructionCatalog = catalogFor(id);
  updateVolume();
  Object.assign(uiNumbers, {flux: state.bank.flux, energy: state.energy, rate: effectiveOutput(state)});
  effects.length = 0; builtAt.clear(); resetWorldMotion(); lastSplit = -10; lastEnergyActivity = -10; splitResult = ''; tappedTechnician = null;
  for (const tag of tagButtons.values()) tag.remove();
  tagButtons.clear();
  techSignature = ''; techDetailsKey = '';
  cancelRelocation(); cancelPlacement(); closeAll();
  const kept = cameras[id];
  if (kept) Object.assign(camera, {targetX: kept.x, targetY: kept.y, targetZ: kept.z, x: kept.x, y: kept.y, z: kept.z});
  else openingCamera();
  renderSwitcher();
  updateDiscoveryButton();
}
function switchWorld(id) {
  if (!game.worlds[id] || id === game.current) return;
  cameras[game.current] = {x: camera.targetX, y: camera.targetY, z: camera.targetZ};
  showWorld(id);
  sound('ui'); toast(WORLDS[id].name + ' · ' + WORLDS[id].note);
  siteCard(id);
  saveGame();
}
function nextWorld() {
  const open = Object.keys(game.worlds);
  if (open.length < 2) return;
  game.settings.tabUsed = true;
  switchWorld(open[(open.indexOf(game.current) + 1) % open.length]);
}
function restore(next) {
  game = next;
  // The replacement is already saved, or this is a no-save preview.
  saveBlocked = false; unreadSave = null; unreadError = null;
  if (!viewing) $('stage-note').hidden = true;
  $('venture-result').hidden = true; ventureCardShown = false; ventureSignature = '';
  clearDiscoveryNotices();
  freshTech.clear(); justResearched = null; readyAnnounced = -1;
  for (const id of Object.keys(cameras)) delete cameras[id];
  techSelected = 'atomic'; resetting = false; pendingImport = null; restoring = '';
  showWorld(game.current);
  openMachine(1, false);
}
/* The row of floors under the site label. Hidden until there is a second one. */
/* Whether the floor list is folded: as the player last left it, or, before
   they have chosen, folded on a phone, where the open list covers the middle
   of the plant and the machines the camera centres on (2.9.2). */
function floorsFolded() {
  return game.settings.floorsFolded ?? matchMedia('(max-width: 680px)').matches;
}
function renderSwitcher() {
  const open = Object.keys(game.worlds), nav = $('world-switch');
  setText('site-name', WORLDS[game.current].floor);
  nav.hidden = open.length < 2;
  if (nav.hidden) return;
  // It folds to the floor chips alone, like the programme tracker, so it need
  // not cover the left of the plant for good (2.9.2).
  const folded = floorsFolded();
  nav.classList.toggle('folded', folded);
  nav.innerHTML = '<button class="world-fold" data-fold="1" aria-expanded="' + !folded + '" title="' + (folded ? 'Show the floor details' : 'Fold to the floor list') + '">' +
    (folded ? '+' : '−') + '</button>' + open.map(id => '<button class="world-chip' + (id === game.current ? ' active' : '') + '" data-world="' + id + '"' +
    ' title="' + WORLDS[id].note + '"><i></i><span>' + WORLDS[id].name + '</span><b id="world-rate-' + id + '"></b></button>').join('') +
    (folded ? '' : '<p>' + WORLDS[game.current].note + '</p>') + '<button class="weather-line" data-env="1" id="weather-line" title="Weather and maintenance"></button>' +
    '<em class="presence" id="site-presence" hidden></em><button class="travel-line" data-go="1" id="travel-line" hidden></button>' +
    // The keyboard hint goes once Tab has been used.
    (folded ? '' : '<small>' + (game.settings.tabUsed ? '' : 'TAB SWITCHES VIEW · ') + 'EVERY OTHER FLOOR +' + Math.round(ECONOMY.worldLinkBonus * 100) + '% OUTPUT</small>');
  updateSwitcher();
}
function updateSwitcher() {
  if ($('world-switch').hidden) { updatePresence(); return; }
  for (const [id, floor] of Object.entries(game.worlds)) {
    const full = floor.energy >= totalCapacity(floor) - .0001;
    setText('world-rate-' + id, full ? 'FULL' : powerText(effectiveOutput(floor)));
    const chip = $('world-rate-' + id)?.parentNode;
    if (chip) chip.classList.toggle('here', presentAt(game.network, id));
  }
  const line = $('weather-line');
  if (line) {
    setText('weather-line', weatherLine(state));
    const phase = envOf(state).phase;
    if (line.dataset.phase !== phase) { line.dataset.phase = phase; line.className = 'weather-line ' + phase; }
  }
  updatePresence();
}
$('world-switch').addEventListener('click', e => {
  const chip = e.target.closest('[data-world]');
  if (e.target.closest('[data-fold]')) {
    game.settings.floorsFolded = !floorsFolded();
    renderSwitcher(); sound('ui'); saveGame();
  } else if (chip) switchWorld(chip.dataset.world);
  else if (e.target.closest('[data-env]')) openEnvironment();
  else if (e.target.closest('[data-go]')) setOff(game.current);
});
$('save-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 8e6) throw new Error('This save file is too large.');
    offerImport(await file.text());
  } catch (error) {
    toast(error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message);
  }
});
/* Read first, then asked (beta): an import used to replace the plant at
   once, with no way back. Settings now shows what the file holds, with
   Replace my plant and Keep my plant. */
function offerImport(text) {
  pendingImport = parseGame(text);
  resetting = false; restoring = '';
  if (settingsMenu.hidden) openSettings(); else renderSettings();
}
/* Messages that arrive together stack, up to three, instead of the last one
   hiding the others: two First step grants paid at once, or a hand sale and
   the grant it earned (2.9.2). A longer message stays up a little longer. */
function toast(message) {
  const node = $('toast'), now = performance.now() / 1000;
  if (node.hidden || now - toastLast > 1.2) toastLines.length = 0;
  toastLast = now;
  if (toastLines.at(-1) !== message) toastLines.push(message);
  if (toastLines.length > 3) toastLines.shift();
  node.hidden = false;
  node.replaceChildren(...toastLines.map(line => {
    const row = document.createElement('span');
    row.textContent = line;
    return row;
  }));
  // On a phone a discovery notice sits under the message, however many lines it has.
  document.body.style.setProperty('--toast-height', node.offsetHeight + 'px');
  const letters = toastLines.reduce((n, line) => n + line.length, 0);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; toastLines.length = 0; }, 2950 + Math.min(3200, Math.max(0, letters - 70) * 28));
}
function updateVolume() {
  if (!masterGain) return;
  const gain = masterGain.gain, now = audio.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(state.settings.mute ? 0 : state.settings.volume, now + .02);
}
function sound(key) {
  if (state.settings.mute || state.settings.volume <= 0) return;
  try {
    if (!audio) {
      audio = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = audio.createGain();
      masterGain.gain.value = state.settings.volume;
      masterGain.connect(audio.destination);
    }
    if (audio.state === 'suspended') {
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      audio.resume().catch(() => {});
    }
    const tones = {
      tick: [[880, .052, .19, 'triangle']],
      ui: [[374, .046, .12]], split: [[114, .085, .44, 'triangle'], [490, .075, .18]], good: [[282, .12, .25, 'triangle'], [465, .12, .24]],
      perfect: [[392, .14, .32], [586, .19, .27], [784, .21, .25]],
      sell: [[440, .09, .22], [638, .13, .24]],
      buy: [[108, .13, .55, 'triangle'], [264, .12, .24], [373, .15, .2]],
      research: [[329, .15, .27], [494, .19, .26], [659, .24, .25]],
      discover: [[587, .18, .18], [784, .24, .2], [1175, .42, .13]],
      motor: [[59, .24, .040, 'triangle'], [119, .18, .031]],
      failure: [[196, .22, .13, 'triangle'], [147, .32, .10, 'triangle']],
      partial: [[294, .16, .16, 'triangle']],
      success: [[392, .12, .2], [523, .17, .2]],
      major: [[392, .14, .22], [523, .17, .22], [659, .26, .22]],
      extraordinary: [[523, .16, .22], [659, .2, .22], [784, .26, .2], [1047, .55, .14]]
    };
    tones[key].forEach(([frequency, duration, loudness, shape], i) => {
      const osc = audio.createOscillator(), level = audio.createGain(), t = audio.currentTime + i * .040;
      osc.type = shape || 'sine'; osc.frequency.setValueAtTime(frequency, t);
      level.gain.setValueAtTime(.0001, t);
      level.gain.exponentialRampToValueAtTime(Math.max(.0002, loudness * .31), t + .012);
      level.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(level); level.connect(masterGain);
      osc.start(t); osc.stop(t + duration + .01);
    });
  } catch { /* Sound remains optional on unsupported browsers. */ }
}
function heading(label, color = '') {
  return '<div class="panel-head"><span class="eyebrow"' + (color ? ' style="--accent:' + color + '"' : '') + '><i></i>' + label + '</span><button class="icon-button" data-action="close" aria-label="Close panel" title="Close (Esc)">' + icon('close') + '</button></div>';
}
function stats(items) {
  return '<div class="stat-row">' + items.map(([label, id, value]) =>
    '<div class="stat"><span class="section-label">' + label + '</span><span id="' + id + '">' + value + '</span></div>').join('') + '</div>';
}
function action(label, key, opts = {}) {
  const {right = '', type = '', full = false, id = '', disabled = false, leading = ''} = opts;
  return '<button class="action ' + type + (full ? ' full' : '') + '" data-action="' + key + '"' +
    (id ? ' id="' + id + '"' : '') + (disabled ? ' disabled' : '') + '><span>' + leading + label + '</span>' +
    (right ? '<span class="action-cost">' + right + '</span>' : '') + '</button>';
}
function closeAll(keep = null) {
  if (!$('grid-key').hidden) hideGrid();
  for (const surface of surfaces) if (surface !== keep) surface.hidden = true;
  if (keep !== panel && keep !== techMenu) selectedId = null;
  $('build-button').setAttribute('aria-expanded', String(keep === buildMenu));
  if (keep !== settingsMenu) { resetting = false; pendingImport = null; restoring = ''; }
  if (keep !== legacyMenu) { legacyConfirming = false; legacyOrder.length = 0; }
  pendingDismantle = null;
}
function openMachine(id, playSound = true, details = false) {
  const b = state.buildings.find(item => item.id === id);
  if (!b) return;
  // An operational teleporter or terminal opens the jump dialogue (2.9.1).
  if (!details && isTransport(b) && transportOnline(b)) { openJump(b, playSound); return; }
  cancelPlacement();
  selectedId = b.id;
  if (b.type === 'lab') {
    closeAll(techMenu);
    techMenu.hidden = false;
    techSignature = ''; techDetailsKey = '';
    renderTech();
  } else {
    closeAll(panel);
    panel.hidden = false;
    renderMachine(b);
    keepInView(b);
  }
  if (playSound) sound('ui');
}
/* On a phone the panel docks over the lower half of the screen, so the
   machine being adjusted moves into the band between the top bar and the
   panel, but only when it would be covered (2.9.2). */
function keepInView(b) {
  if (!narrowScreen.matches) return;
  const spec = MACHINES[b.type], s = camera.targetZ * baseScale(), [cx, cy] = center();
  // Judged in the view the camera is heading for, position and zoom, not the
  // one it shows now: a move already asked for (Locate on map, a zoom) is
  // not made twice (2.9.2, 2.9.3).
  const at = (x, y, z) => { const [px, py] = viewPoint(x, y, z); return [(px - camera.targetX) * s + cx, (py - camera.targetY) * s + cy]; };
  // From the corner of its footprint lowest on screen up to the top of the
  // machine: the front corner, wherever the view has been turned (3D).
  const n = spec.size, tall = machineTop(b);
  let x = 0, low = -Infinity, high = Infinity;
  for (const [cornerX, cornerY] of [[b.x, b.y], [b.x + n, b.y], [b.x, b.y + n], [b.x + n, b.y + n]]) {
    const foot = at(cornerX, cornerY, 0);
    if (foot[1] > low) { low = foot[1]; x = foot[0]; }
    high = Math.min(high, at(cornerX, cornerY, tall)[1]);
  }
  const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud')) || 102;
  const bottom = panel.getBoundingClientRect().top;
  if (!(bottom > top + 60)) return;
  if (low > bottom - 10 || high < top + 10) camera.targetY += ((low + high) / 2 - (top + bottom) / 2) / s;
  if (x < 24 || x > width - 24) camera.targetX += (x - width / 2) / s;
}
function renderMachine(b) {
  const spec = MACHINES[b.type];
  let inner = '';
  if (b.type === 'manual') {
    inner = '<div class="section-label">TIMING · PRESS IN THE CENTRE</div><div class="timing" aria-label="Press as the marker crosses the dark centre band">' +
      '<div class="good-zone" id="good-zone"></div><div class="perfect-zone" id="perfect-zone"></div><div class="timing-cursor" id="timing-cursor"></div></div>' +
      // A key, not a scale: the zones are centred, so the labels go from the
      // centre outwards with a swatch of each zone's colour (2.9.2).
      '<div class="timing-scale"><span><i class="swatch perfect"></i>PERFECT +<b id="manual-perfect">8 kWh</b></span>' +
      '<span><i class="swatch good"></i>GOOD +<b id="manual-good">4 kWh</b></span><span><i class="swatch normal"></i>NORMAL +<b id="manual-normal">1 kWh</b></span></div>' +
      '<label class="tick-option"><input type="checkbox" id="timing-tick"' + (timingTick ? ' checked' : '') +
      '> Tick when the marker crosses the centre' + (state.settings.mute || !state.settings.volume ? ' (muted)' : '') + '</label>' +
      action('Split atom', 'split', {full: true, leading: icon('energy'), right: '<kbd class="hint-fine">SPACE</kbd>', id: 'split-button'}) +
      // A nearly full store can be sold from here, without the trip to the exchange (2.9.2).
      action('Sell stored electricity', 'sell-1', {full: true, type: 'alt', id: 'split-sell', right: '<span id="split-sell-value"></span>'}) +
      '<div class="inline-status" id="split-result" aria-live="polite"></div>' + upgradeMarkup(b);
  } else if (spec.capacity) {
    inner = stats([['STORED', 'panel-stored', '0 kWh'], ['CAPACITY', 'panel-capacity', '50 kWh'], ['FILL', 'panel-fill', '0%']]) +
      '<div class="storage-meter"><i id="storage-meter"></i></div><p id="bank-size"></p>' + upgradeMarkup(b);
  } else if (b.type === 'exchange') {
    inner = stats([['PRICE / kWh', 'panel-price', 'ϟ1.00'], ['STORED', 'panel-stored', '0 kWh'], ['TOTAL VALUE', 'panel-value', 'ϟ0.00']]) +
      '<span class="section-label">RECENT PRICE</span><canvas class="history" id="market-chart" width="560" height="110" aria-label="Recent electricity prices"></canvas><div class="sale-row">' +
      [.25, .5, 1].map(f => action('Sell ' + f * 100 + '%', 'sell-' + f, {id: 'sale-' + f})).join('') +
      '</div><div class="inline-status" id="auto-sale-note"></div>' +
      (automaticSaleRate(state) ? action(state.autoSell ? 'Pause auto-selling' : 'Enable auto-selling', 'auto-sale', {full: true, type: 'alt'}) : '') +
      upgradeMarkup(b);
  } else if (isReactor(b.type)) {
    const limits = ECONOMY.reactorHeat;
    inner = '<span class="section-label">CORE TEMPERATURE</span><div class="heat-meter" aria-hidden="true"><i id="reactor-heat-bar"></i>' +
      '<b style="left:' + limits.hot + '%"></b><b style="left:' + limits.overheating + '%"></b></div>' +
      stats([['TEMPERATURE', 'reactor-heat', '0'], ['POWER', 'reactor-power-value', '100%'], ['OUTPUT', 'machine-output', '0 kW']]) +
      stats([['STATUS', 'machine-status', 'Stable'], ['STAGE', 'machine-level', machineStage(b)], ['COOLING', 'reactor-cooling', 'None']]) +
      '<span class="section-label">OPERATING MODE</span><div class="mode-switch" role="group" aria-label="Operating mode">' +
      Object.entries(ECONOMY.reactorModes).map(([key, mode]) => '<button data-action="reactor-mode-' + key + '" id="reactor-mode-' + key + '">' +
        mode.name.toUpperCase() + '</button>').join('') + '</div><p class="mode-text" id="reactor-mode-text"></p>' +
      // A first reactor's player chose High output and wondered why power stayed at 100% (beta).
      '<p class="mode-text">The mode trades output against heat. The power level below is separate: it sets how hard the reactor runs.</p>' +
      stats([['PRODUCTION', 'reactor-mode-output', '×1'], ['HEAT', 'reactor-mode-heat', '×1'], ['RESTING', 'reactor-resting', '20'], ['EFFICIENCY', 'reactor-efficiency', '100%']]) +
      '<span class="section-label">AUTOMATIC CONTROL</span><div id="control-box"></div>' +
      '<div id="fitting-box"></div>' +
      '<label class="power-control"><span class="section-label">POWER LEVEL</span><input id="reactor-power" type="range" min="' +
      limits.minPower * 100 + '" max="' + limits.maxPower * 100 + '" step="' + limits.powerStep * 100 + '" value="' +
      Math.round((b.power ?? 1) * 100) + '" aria-label="Reactor power level"></label>' +
      '<div class="power-scale"><span>25%</span><span style="left:' + (1 - limits.minPower) / (limits.maxPower - limits.minPower) * 100 +
      '%">100%</span><span>150%</span></div>' +
      action('Restart reactor', 'reactor-restart', {full: true, id: 'reactor-restart'}) +
      '<div class="inline-status" id="reactor-note"></div>' + upgradeMarkup(b);
  } else if (b.type === 'isotope') {
    inner = isotopePanel(b);
  } else if (b.type === 'fuelproc') {
    inner = fuelPanel(b) + upgradeMarkup(b);
  } else if (b.type === 'fabricator') {
    inner = fabricatorPanel(b);
  } else if (isFusion(b)) {
    inner = tokamakPanel(b);
  } else if (isTransport(b)) {
    inner = transportPanel(b);
  } else if (b.type === 'isostore') {
    inner = stats([['PLANT STORE', 'store-used', '0 / 50'], ['FREE', 'store-free', '50'], ['THIS FACILITY', 'store-own', '100']]) +
      '<div class="storage-meter"><i id="store-meter"></i></div><p id="store-note"></p>' + upgradeMarkup(b);
  } else if (isTower(b.type)) {
    inner = stats([['LEVEL', 'machine-level', machineStage(b)], ['COOLING', 'tower-cooling', '−0'], ['POWER USE', 'tower-draw', '0 kW']]) +
      '<span class="section-label">REACTORS IN RANGE</span><div class="tower-reactors" id="tower-reactors"></div>' +
      '<div class="inline-status" id="tower-note"></div>' + upgradeMarkup(b);
  } else {
    inner = stats([[spec.aura ? (spec.aura.research ? 'RESEARCH' : 'SITE OUTPUT') : 'OUTPUT', 'machine-output', ''],
      ['STATUS', 'machine-status', 'Operating'], ['STAGE', 'machine-level', machineStage(b)]]) +
      upgradeMarkup(b);
  }
  // On a phone the docked panel hides the tracker, so it carries the next goal itself (2.9.2).
  panel.innerHTML = heading(spec.category, spec.color) + '<button class="panel-goal" id="panel-goal" data-action="programme-open" hidden></button>' +
    '<div class="panel-body"><h1>' + machineName(b) + '</h1>' +
    (isFusion(b) ? '<div id="tok-delivery" hidden><div id="tok-delivery-text"></div>' +
      '<button data-action="tok-materials">View fuel in Materials</button></div>' : '') +
    '<p>' + spec.description + '</p>' +
    readLink(b.type) +
    inner + wearMarkup(b) + dismantleMarkup(b) + '</div>';
  updateMachine();
}
function upgradeMarkup(b, prefix = '') {
  const next = upgradeInfo(state, b);
  if (!next) return machineUpgrades(MACHINES[b.type]).length ? '<div class="inline-status">Fully upgraded</div>' : '';
  return action(next.name, 'upgrade', {full: true, id: prefix + 'upgrade-btn', right: money(next.cost, 0)}) +
    '<div class="inline-status" id="' + prefix + 'upgrade-note"></div>';
}
function updateUpgrade(b, prefix = '') {
  const button = $(prefix + 'upgrade-btn'), upgrade = upgradeInfo(state, b);
  if (!button || !upgrade) return;
  const locked = upgrade.tech && !done(state, upgrade.tech);
  button.disabled = locked || upgrade.cost > state.bank.flux;
  const missing = upgrade.cost - state.bank.flux;
  let effect = '';
  if (upgrade.manual) {
    const perfect = splitYield(state, ECONOMY.manualYields.length - 1);
    effect = 'After upgrade · Perfect ' + energyText(perfect) + ' → ' + energyText(perfect * upgrade.manual);
  }
  else if (upgrade.period) effect = 'Faster cycle · Wider timing targets';
  else if (upgrade.capacity) effect = '+' + energyText(upgrade.capacity) + ' base storage';
  else if (upgrade.sale) effect = '+' + Math.round((upgrade.sale - 1) * 100) + '% sale value';
  else if (upgrade.rate) effect = powerText(upgrade.rate) + ' base output' +
    (b.type === 'auto' && b.level === 0 && !done(state, 'selling') ? ' · Faster standing orders' : '');
  else if (upgrade.cooling) effect = '−' + upgrade.cooling + ' heat · ' + powerText(upgrade.draw);
  else if (upgrade.store) effect = b.type === 'fuelproc' ? 'Tanks hold ' + amount(upgrade.store) + ' g of fusion fuel' : 'Holds ' + amount(upgrade.store) + ' isotope units';
  else if (b.type === 'lab') {
    // Only a floor's best-equipped laboratory counts, so say when this one would add nothing (2.9.2).
    let best = 0;
    for (const other of state.buildings) if (other.type === 'lab' && other !== b) best = Math.max(best, other.level || 0);
    effect = best >= (b.level || 0) + 1 ? 'No effect: a lab on this floor already has this equipment' :
      'Faster research on this floor; only its best-equipped lab counts';
  }
  const wait = !locked && missing > 0 ? fluxWaitText(game, upgrade.cost) : '';
  setText(prefix + 'upgrade-note', locked ? 'Requires ' + TECH[upgrade.tech].name :
    (effect && missing > 0 ? effect + ' · ' : effect) + (missing > 0 ? money(missing) + ' more' + (wait ? ', ' + wait : '') : ''));
}
function dismantleMarkup(b, prefix = '') {
  return MACHINES[b.type].cost ? '<div class="dismantle-actions" id="' + prefix + 'dismantle-actions"></div>' : '';
}
const anyFitted = mods => { for (const key in mods) if (mods[key]) return true; return false; };
function updateDismantle(b, prefix = '') {
  const section = $(prefix + 'dismantle-actions');
  if (!section) return;
  const quote = dismantleQuote(state, b);
  const confirming = pendingDismantle === b.id;
  if (section.dataset.confirming !== String(confirming)) {
    const label = '<span id="' + prefix + 'refund-amount"></span> refund';
    // Cancel takes Dismantle's place and its focus, and Confirm sits below
    // it, so a double-click on Dismantle no longer confirms at once (2.9.2).
    section.innerHTML = (confirming ?
      action('Cancel', 'dismantle-cancel', {full: true, type: 'alt', id: prefix + 'dismantle-primary'}) +
      action('Confirm dismantle', 'dismantle-confirm', {full: true, type: 'danger', right: label}) :
      action('Dismantle', 'dismantle', {full: true, type: 'danger', id: prefix + 'dismantle-primary', right: label})) +
      '<div class="inline-status" id="' + prefix + 'refund-note"></div>';
    section.dataset.confirming = String(confirming);
  }
  setText(prefix + 'refund-amount', 'ϟ' + quote.amount.toLocaleString('en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  }));
  const detail = quote.age === null ? 'Purchase date unavailable. Minimum refund applies.' :
    'Refund is ' + Math.round(quote.fraction * 100) + '% of total investment · Owned for ' + formatTime(Math.floor(quote.age));
  const pauses = confirming && b.type === 'lab' && networkLabs(state) === 1 && state.projects.length;
  const overheats = isTower(b.type) ? coolingLossNote(b) : '';
  // The refund is Flux only (beta): parts and fittings are never given back.
  const parts = !!MACHINES[b.type].parts, fitted = b.shielded || b.enhanced || b.advanced || (isTokamak(b) && b.controller) ||
    anyFitted(b.mods);
  const lost = parts || fitted ? ' · ' + (parts ? 'Its components' + (fitted ? ' and its fittings are' : ' are') : 'Its fittings are') + ' not returned' : '';
  setText(prefix + 'refund-note', detail + lost + (pauses ? ' · Research pauses until you build another lab' : '') + (overheats ? ' · Without it: ' + overheats : ''));
}
/* Any reactor that would overheat and shut down if this cooling tower moved
   to (x, y), or, with no place given, were taken away; '' when none (2.9.2).
   Said before dismantling and after moving, where nothing linked the two. */
function coolingLossNote(tower, x = null, y = null) {
  const limit = ECONOMY.reactorHeat.shutdown;
  const buildings = state.buildings.filter(b => b !== tower);
  if (x !== null) buildings.push({...tower, x, y});
  const after = {...state, buildings}, hurt = [];
  for (const b of state.buildings) {
    if (!isReactor(b.type) || b.shutdown) continue;
    const then = reactorTargetHeat(after, b);
    if (then >= limit && reactorTargetHeat(state, b) < limit) hurt.push(machineName(b) + ' would settle at ' + Math.round(then) + ' and shut down');
  }
  return hurt.join('; ');
}
// Optional centre tick. Follow the visual marker in both directions,
// and forget its last side whenever the panel is closed or storage fills.
let timingTick = false, tickSide = null;
function updateTiming() {
  const cursor = $('timing-cursor');
  if (!cursor || panel.hidden) { tickSide = null; return; }
  const position = timingPosition(currentTime);
  cursor.style.left = position * 100 + '%';
  if (!timingTick || document.hidden || $('split-button').disabled) { tickSide = null; return; }
  const right = position >= .5;
  if (tickSide !== null && right !== tickSide) sound('tick');
  tickSide = right;
}
panel.addEventListener('change', e => {
  if (e.target.id !== 'timing-tick') return;
  timingTick = e.target.checked;
  tickSide = null;
  if (timingTick) { sound('ui'); $('split-button').focus({preventScroll: true}); }
});
function timingPosition(time, period = manualProfile(state).period) {
  const cycle = (time / period + .12) % 1;
  return 1 - Math.abs(cycle * 2 - 1);
}
function splitAtom() {
  const b = state.buildings.find(item => item.id === selectedId);
  if (b?.type !== 'manual' || panel.hidden || currentTime - lastSplit < ECONOMY.splitCooldown) return;
  if (state.energy >= totalCapacity(state) - .0001) { updateMachine(); return; }
  const profile = manualProfile(state);
  const offset = Math.abs(timingPosition(currentTime, profile.period) - .5);
  const tier = offset <= profile.perfect / 2 ? 2 : offset <= profile.good / 2 ? 1 : 0;
  // A split on a site you are not at counts at its remote share, like everything else it makes (2.9.1).
  const produced = gainEnergy(state, splitYield(state, tier, profile));
  if (tier === 2) { perfectStreak++; game.programme.perfect = (game.programme.perfect || 0) + 1; } else perfectStreak = 0;
  const result = ['Normal', 'Good', 'Perfect'][tier] + (tier === 2 && perfectStreak > 1 ? ' ×' + perfectStreak + ' in a row' : '');
  lastSplit = lastEnergyActivity = currentTime; state.splitCount++;
  // Only the result is kept; what to do next is worked out live in
  // updateMachine, so it is never stale after a sale or a purchase (2.9.2).
  splitResult = result + ' · +' + energyText(produced);
  // The zone that was hit flashes; restarting the animation needs a reflow, once per split.
  const bar = document.querySelector('.timing');
  if (bar) { bar.classList.remove('hit-0', 'hit-1', 'hit-2'); void bar.offsetWidth; bar.classList.add('hit-' + tier); }
  pop(b, '+' + energyText(produced), ['#a15638', '#5f7f2e', '#47762d'][tier], [6, 12, 21 + Math.min(10, perfectStreak * 2)][tier]);
  sound(['split', 'good', 'perfect'][tier]);
  const found = manualDiscovery(game, currentTime);
  if (found) discoveryFound(found, state);
  updateMachine();
}
function updateMachine() {
  if (panel.hidden) return;
  const b = state.buildings.find(item => item.id === selectedId);
  if (!b) return;
  const spec = MACHINES[b.type];
  const capacity = totalCapacity(state), fill = state.energy / capacity;
  const stored = energyText(roundedEnergy(state.energy));
  if (b.type === 'manual') {
    const profile = manualProfile(state);
    $('timing-cursor').style.left = timingPosition(currentTime, profile.period) * 100 + '%';
    for (const key of ['good', 'perfect']) $(key + '-zone').style.cssText =
      'left:' + (50 - profile[key] * 50) + '%;width:' + profile[key] * 100 + '%';
    // At a site you are not at, a split delivers its remote share; the key says so too (2.9.2).
    ['normal', 'good', 'perfect'].forEach((k, i) => setText('manual-' + k, energyText(splitYield(state, i, profile))));
    const full = state.energy >= capacity - .0001;
    $('split-button').disabled = full;
    // Sell from here once the store is nine tenths full (2.9.2).
    const sellButton = $('split-sell');
    sellButton.hidden = fill < .9;
    if (!sellButton.hidden) setText('split-sell-value', money(state.energy * marketPrice(state.time) * saleMultiplier(state)));
    // The hint after the result is worked out now, not at the split.
    const splitterReady = !constructionBlocker(state, 'auto') && state.bank.flux >= MACHINES.auto.cost;
    // Until the first Perfect split, the line keeps saying where to aim.
    const first = !(game.programme.perfect > 0) && !game.firstSteps.includes('perfect');
    // Once the orders only match what the machines make, a full store stays full
    // until the player sells; the line says why (beta).
    setText('split-result', full ? (splitResult ? splitResult + ' · Storage full, sell above' :
      ordersOnlyKeepUp() ? 'Storage full · Standing orders only keep up with the machines: sell above or at the Flux Exchange' :
      'Storage full · Sell above or at the Flux Exchange') :
      splitResult ? splitResult + (splitterReady ? ' · Splitter affordable in Construct' : first ? ' · Aim for the dark centre band' : '') :
      first ? 'Tap Split atom as the marker crosses the dark centre band for a Perfect split.' : 'Activate as the marker crosses the target.');
  } else if (spec.capacity) {
    setText('panel-stored', stored);
    setText('panel-capacity', energyText(capacity));
    setText('panel-fill', amount(Math.min(1, fill) * 100, 0) + '%');
    setWidth('storage-meter', fill * 100);
    setText('bank-size', 'This bank · ' + energyText(machineCapacity(b) * capacityMultiplier(state)) + ' of shared capacity' +
      (fill > 1 ? ' · Sell surplus to resume generation' : ''));
  } else if (b.type === 'exchange') {
    const price = marketPrice(state.time) * saleMultiplier(state);
    setText('panel-price', money(price));
    setText('panel-stored', stored);
    setText('panel-value', money(state.energy * price));
    for (const f of [.25, .5, 1]) $('sale-' + f).disabled = state.energy < .001;
    const rate = automaticSaleRate(state);
    setText('auto-sale-note', !rate ? 'Build an automatic splitter to start standing orders.' :
      !state.autoSell ? 'Automatic orders paused' :
      (done(state, 'selling') ? 'Auto-selling' : 'Standing orders at a discount') + ' · Up to ' + powerText(rate) +
      (ordersOnlyKeepUp() ? ' · The machines fill them, so sell what you split by hand yourself' : ''));
  } else if (b.type === 'isotope') {
    updateIsotopePanel(b);
  } else if (b.type === 'fabricator') {
    updateFabricatorPanel(b);
  } else if (isFusion(b)) {
    updateTokamakPanel(b);
  } else if (isTransport(b)) {
    updateTransportPanel(b);
  } else if (b.type === 'fuelproc') {
    updateFuelPanel(b);
    updateUpgrade(b);
  } else if (b.type === 'isostore') {
    const capacity = isotopeCapacity(state), used = isotopeStock(game.materials);
    setText('store-used', amount(used) + ' / ' + amount(capacity));
    setText('store-free', amount(Math.max(0, capacity - used)) + ' units');
    setText('store-own', storeCapacity(b) + ' units');
    setWidth('store-meter', used / capacity * 100);
    setText('store-note', used >= capacity ? 'The store is full. Laboratories wait, drawing nothing, until isotopes are sold or more storage is built.' :
      'One store for the whole plant: ' + ISOTOPE_SHELF + ' units on the laboratories\' racks plus every storage facility on every floor.');
    updateUpgrade(b);
  } else if (isReactor(b.type)) {
    const limits = ECONOMY.reactorHeat, heat = b.heat ?? limits.ambient;
    const status = reactorStatus(b);
    // Rounded down, so 99.6 never reads as the shutdown temperature.
    setText('reactor-heat', b.shutdown ? Math.round(heat) : Math.floor(heat));
    setText('reactor-power-value', Math.round((b.power ?? 1) * 100) + '%');
    setText('machine-output', powerText(machineOutput(state, b) * floorShare(state)));
    setText('machine-status', status.split(' · ')[0]);
    const bar = $('reactor-heat-bar');
    bar.style.width = clamp(heat, 0, 100) + '%';
    bar.className = b.shutdown ? 'shutdown' : status.toLowerCase();
    $('reactor-restart').hidden = !b.shutdown;
    $('reactor-restart').disabled = !canRestartReactor(b);
    const mode = reactorMode(b);
    for (const key of Object.keys(ECONOMY.reactorModes)) {
      const button = $('reactor-mode-' + key), on = ECONOMY.reactorModes[key] === mode;
      button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on));
    }
    setText('reactor-mode-text', mode.text);
    setText('reactor-mode-output', '×' + mode.output.toFixed(2));
    setText('reactor-mode-heat', '×' + mode.heat.toFixed(2));
    setText('reactor-resting', b.shutdown ? 'Off' : Math.round(Math.min(limits.shutdown, reactorTargetHeat(state, b))));
    setText('reactor-efficiency', b.shutdown ? '0%' : Math.round(reactorEfficiency(heat) * 100) + '%');
    updateControl(b);
    updateFittings(b);
    const cooling = reactorCooling(state, b), towers = towersCooling(state, b);
    setText('reactor-cooling', cooling > 0 ? '−' + Math.round(cooling) : 'None');
    const coolingNote = towers ? ', with ' + towers + ' cooling tower' + (towers === 1 ? '' : 's') + ' taking ' + Math.round(cooling) + ' off' :
      '. No cooling tower in range';
    setText('reactor-note', b.shutdown ?
      (canRestartReactor(b) ? 'Cool enough to restart.' : 'Automatic shutdown. No electricity until it cools below ' + limits.restartBelow + ' and is restarted.') :
      (fill >= .9999 ? 'Storage full · ' : '') + (heat >= limits.overheating && reactorTargetHeat(state, b) >= limits.shutdown ?
        'Shuts down automatically at ' + limits.shutdown + '. Lower the power or add cooling.' :
        'Settles near ' + Math.round(Math.min(limits.shutdown, reactorTargetHeat(state, b))) + ' at this power level' + coolingNote + '.') +
      (b.shutdown ? '' : ' Running at ' + Math.round(reactorEfficiency(heat) * 100) + '% efficiency' +
        (reactorEfficiency(heat) < 1 ? ': above ' + limits.efficiency[0][0] + ' a reactor delivers less.' : '.')));
  } else if (isTower(b.type)) {
    const level = towerStats(b), reactors = reactorsInRange(state, b), supply = state.coolingSupply ?? 1;
    setText('machine-level', machineStage(b));
    setText('tower-cooling', '−' + level.cooling);
    setText('tower-draw', reactors ? powerText(level.draw * supply) : 'Idle');
    let list = '';
    for (const r of state.buildings) {
      if (!isReactor(r.type) || !towerReaches(b, r)) continue;
      list += '<div><span>' + machineName(r) + '</span><b>' + (r.shutdown ? 'Shut down' :
        Math.floor(r.heat ?? 0) + ' → ' + Math.round(Math.min(ECONOMY.reactorHeat.shutdown, reactorTargetHeat(state, r)))) + '</b></div>';
    }
    const reactorList = $('tower-reactors');
    if (reactorList.dataset.shown !== list) { reactorList.innerHTML = list || '<div><span>None within ' + ECONOMY.reactorHeat.coolingRadius + ' tiles</span></div>'; reactorList.dataset.shown = list; }
    setText('tower-note', !reactors ? 'Idle: draws nothing until a reactor is within ' + ECONOMY.reactorHeat.coolingRadius + ' tiles.' :
      supply < .999 ? 'Short of electricity: cooling at ' + Math.round(supply * 100) + '%.' :
      'Lowers where each reactor in range settles. More towers help, each a little less.');
  } else if (spec.aura) {
    setText('machine-output', siteBonus(b));
    setText('machine-status', spec.aura.research && !state.buildings.some(item => item.type === 'lab') ? 'No local lab' : 'Operating');
  } else {
    setText('machine-output', powerText(machineOutput(state, b) * floorShare(state)));
    setText('machine-status', fill >= .9999 ? 'Storage full' : b.type === 'wind' && envOf(state).windFactor === 0 ? 'Stopped: storm' : 'Operating');
  }
  updateUpgrade(b);
  updateWear(b);
  updateDismantle(b);
}
function drawMarket() {
  const graph = $('market-chart');
  if (!graph || panel.hidden) return;
  const g = graph.getContext('2d'), w = graph.width, h = graph.height, bonus = saleMultiplier(state);
  const spread = ECONOMY.price.waves.reduce((sum, [amplitude]) => sum + amplitude, 0) + .02;
  const min = (ECONOMY.price.base - spread) * bonus, max = (ECONOMY.price.base + spread) * bonus;
  g.clearRect(0, 0, w, h);
  for (const y of [22, 55, 88]) polyline(g, [[0, y], [w, y]], '#dbe4d8', 1.3);
  const points = Array.from({length: 65}, (_, i) => {
    const time = Math.max(0, state.time - 64 + i);
    const price = marketPrice(time) * bonus;
    return [i * (w - 12) / 64 + 6, h - 8 - (price - min) / (max - min) * (h - 16)];
  });
  polygon(g, [...points, [w - 6, h], [6, h]], '#b7d2b26a');
  polyline(g, points, '#447c64', 3.3);
  oval(g, ...points.at(-1), 4.5, 4.5, '#446f54');
}
function sell(fraction, automatic = false, result = null) {
  if (state.energy < .001 && !result) return;
  const {amount: sold, proceeds} = result || sellEnergy(state, fraction);
  const b = state.buildings.find(item => item.type === 'exchange');
  pop(b, '+' + money(proceeds), '#4b806b', automatic ? 2 : 11);
  if (!automatic) {
    sound('sell');
    toast('Sold ' + energyText(sold) + ' for ' + money(proceeds));
    saveGame();
  }
}
/* What can be built on a floor: the common machines and that floor's own. */
function catalogFor(id) {
  return Object.entries(MACHINES).filter(([, spec]) => spec.cost && machineAllowed(spec, id));
}
let constructionCatalog = catalogFor(game.current);
const buildScroll = {floor: null, top: 0};
buildMenu.addEventListener('scroll', () => { if (!buildMenu.hidden) Object.assign(buildScroll, {floor: game.current, top: buildMenu.scrollTop}); });
function openBuild() {
  cancelRelocation();
  if (!buildMenu.hidden) { closeAll(); return; }
  cancelPlacement();
  closeAll(buildMenu); buildMenu.hidden = false;
  buildMenu.innerHTML = heading('Plant expansion') + '<div class="panel-body"><h2>Construction</h2><div class="build-list" id="construction-list"></div></div>';
  updateBuild();
  // It reopens where it was left on this floor, for the next copy (2.9.2).
  buildMenu.scrollTop = buildScroll.floor === game.current ? buildScroll.top : 0;
  sound('ui');
}
/* Machines the goals on show ask for are never hidden behind ???: the three
   first steps in the tracker and the stage's own objectives (2.9.2). Only the
   list shows them; what the plant has discovered is unchanged. */
function namedMachines() {
  const named = new Set();
  for (const step of firstStepsProgress(game).slice(0, 3)) if (step.type) named.add(step.type);
  for (const o of programmeProgress(game)) if (o.kind === 'own' && o.type) named.add(o.type);
  return named;
}
/* Why a ??? row is still hidden, without giving away what it is (2.9.2). */
function hiddenReason(spec, type) {
  if (spec.tech && !done(state, spec.tech)) return 'Needs research';
  // Only while that machine is missing, as discoverConstruction waits for it.
  if ((spec.needs && !state.buildings.some(b => b.type === spec.needs)) ||
    (spec.needsReactor && !state.buildings.some(b => isReactor(b.type)))) return 'Needs another machine first';
  return 'Shown at ' + money(Math.ceil(constructionPrice(state, type) * ECONOMY.constructionRevealFraction), 0);
}
/* Each machine's picture in Construct is drawn once and copied after that,
   since it never changes; opening Construct cost a few milliseconds (2.9.2). */
const previewCache = new Map();
function drawPreview(canvas, type) {
  let picture = previewCache.get(type);
  if (!picture) { picture = document.createElement('canvas'); miniature(picture, type); previewCache.set(type, picture); }
  canvas.width = picture.width; canvas.height = picture.height;
  canvas.getContext('2d').drawImage(picture, 0, 0);
}
function updateBuild() {
  if (buildMenu.hidden) return;
  const named = namedMachines();
  const revealed = constructionCatalog.map(([type]) => discoverConstruction(state, type) || named.has(type));
  const signature = state.world + ':' + perkLevel(state, 'mStandard') + ':' + perkLevel(state, 'nHeritage') + ':' + perkLevel(state, 'lNetwork') + ':' + revealed.join(',') + ':' + constructionCatalog.map(([type, spec], i) => revealed[i] ? '' : hiddenReason(spec, type)).join();
  const list = $('construction-list');
  if (list.dataset.revealed !== signature) {
    list.innerHTML = constructionCatalog.map(([type, spec], index) => {
      const preview = '<canvas aria-hidden="true"></canvas>';
      if (!revealed[index]) return '<button class="build-item undiscovered" disabled aria-label="Undiscovered building">' +
        preview + '<span><strong aria-hidden="true">???</strong><small class="build-rule">' + hiddenReason(spec, type) + '</small></span></button>';
      const effect = spec.rate ? '+' + powerText(spec.rate) : spec.capacity ? '+' + energyText(spec.capacity) + ' storage' :
        spec.cooling ? '−' + spec.cooling + ' heat · ' + powerText(spec.draw) : spec.store ? '+' + spec.store + (type === 'fuelproc' ? ' g fuel tanks' : ' isotope units') :
        spec.aura ? Object.entries(spec.aura).map(([stat, by]) => '+' + Math.round((by - 1) * 100) + '% ' + stat).join(' ') :
        spec.fusion || spec.transport ? '+ ' + partsText(constructionParts(state, type)) : 'Technology tree';
      return '<button class="build-item" data-action="place-' + type + '" id="build-' + type + '">' + preview + '<span><strong>' +
        spec.name + '</strong><small>' + spec.short + '</small><small class="build-rule" id="rule-' + type + '"></small></span><span class="build-price">' + money(constructionPrice(state, type), 0) +
        '<small>' + effect + '</small></span></button>';
    }).join('');
    list.querySelectorAll('canvas').forEach((preview, index) => drawPreview(preview, constructionCatalog[index][0]));
    list.dataset.revealed = signature;
  }
  for (const [index, [type, spec]] of constructionCatalog.entries()) {
    if (!revealed[index]) continue;
    const blocker = constructionBlocker(state, type);
    const btn = $('build-' + type), affordable = state.bank.flux >= constructionPrice(state, type);
    btn.disabled = Boolean(blocker || !affordable);
    // Any shortfall also says how long present sales take to cover it (2.8.1;
    // for every price since 2.9.2, not only the big ones).
    const wait = !blocker && !affordable ? fluxWaitText(game, constructionPrice(state, type)) : '';
    if (type === 'lab') {
      const count = labCount(state), limit = unlockedSlots(state, type);
      const gain = researchSpeed(state, 1) - researchSpeed(state);
      const bonus = count < limit ? ' · Research ×' + networkSpeed(state).toFixed(2) + ' → ×' + (networkSpeed(state) + gain).toFixed(2) : '';
      btn.querySelector('strong + small').textContent = count + '/' + limit + ' on this site' + bonus;
    }
    setText('rule-' + type, blocker || (!affordable ? 'Need ' + money(constructionPrice(state, type) - state.bank.flux) + ' more' + (wait ? ', ' + wait : '') :
      spec.size > 1 ? spec.size + ' × ' + spec.size + ' tiles' : '1 tile'));
  }
}
/* Placing several copies (2.9.2): hold Shift while placing, or switch REPEAT
   on in the placement note, which suits touch screens. */
let repeatPlacement = false, shiftHeld = false;
addEventListener('keydown', e => { shiftHeld = e.shiftKey; });
addEventListener('keyup', e => { shiftHeld = e.shiftKey; });
addEventListener('pointerdown', e => { shiftHeld = e.shiftKey; }, true);
addEventListener('blur', () => { shiftHeld = false; });
$('repeat-placement').addEventListener('click', () => {
  repeatPlacement = !repeatPlacement;
  $('repeat-placement').setAttribute('aria-pressed', String(repeatPlacement));
  sound('ui');
});
let planningProcessor = false;
function beginPlacement(type) {
  planningProcessor = false;
  const spec = MACHINES[type];
  if (constructionBlocker(state, type) || state.bank.flux < constructionPrice(state, type)) return;
  repeatPlacement = false; $('repeat-placement').setAttribute('aria-pressed', 'false');
  closeAll(); placement = type;
  const [cx, cy] = center();
  placementTile = world(cx, cy).map(Math.floor);
  pointer.inside = false;
  $('placement-note').hidden = false; canvas.classList.add('placing');
  sound('ui');
}
function cancelPlacement() {
  planningProcessor = false;
  placement = null; placementTile = null;
  $('placement-note').hidden = true; canvas.classList.remove('placing');
}
function finishPlacement() {
  if (!placement || !placementTile) return;
  const [x, y] = placementTile;
  const reason = validPlacement(state, placement, x, y, occupancy);
  if (reason) { toast(reason); return; }
  const type = placement, before = game.bank.flux;
  const building = construct(state, placement, x, y, occupancy);
  if (!building) return;
  fluxChanged(game.bank.flux - before);
  occupancy = occupied(state.buildings);
  builtAt.set(building.id, currentTime);
  pop(building, 'ONLINE', '#537152', 15);
  sound('buy');
  toast(machineName(building) + ' online');
  // Another copy when asked for, if one is still allowed and affordable.
  const again = (shiftHeld || repeatPlacement) && !constructionBlocker(state, type) && state.bank.flux >= constructionPrice(state, type);
  const showOrder = planningProcessor && type === 'fabricator' && !again;
  if (!again) cancelPlacement();
  saveGame();
  // The first laboratory opens its research window at once, since research
  // is what it is for and nothing else says where to start (2.9.2).
  if (showOrder) openMaterials();
  if (!again && type === 'lab' && networkLabs(state) === 1) openMachine(building.id, false);
}
/* The remote efficiency now, under the branch that sets it (2.9.1). */
function techEffectText(key) {
  const tech = TECH[key];
  if (key === 'tokamakDesign' && perkLevel(game, 'mStandard')) {
    return 'Unlocks the experimental tokamak. With Standard parts it needs ' + constructionParts(game, 'tokamak').modules + ' advanced reactor modules.';
  }
  if (tech.remote && perkLevel(game, 'lLeases')) {
    return 'With Site leases this level supports ' + Math.round(remoteEfficiency([key], game) * 100) + '% output at remote sites.';
  }
  if (tech.exportRate && perkLevel(game, 'lPermits')) {
    return tech.effect + ' With Export permits the limit from this technology is ' + powerText(exportLimit(game, key)) + '.';
  }
  return tech.effect;
}
function remoteNote(key) {
  if (!TECH[key].remote && key !== 'marine' && key !== 'highland') return '';
  const now = Math.round(remoteEfficiency(game.done, game) * 100), n = game.network;
  return ' <b>Now: sites you are not at run at ' + now + '%; you are ' + (n.journey ? 'on the way to ' + siteName(n.journey.to) : 'at ' + siteName(n.location)) + '.</b>';
}
function techStatusLabel(status) {
  return {done: 'COMPLETE', available: 'AVAILABLE', running: 'RESEARCHING', elsewhere: 'ON ANOTHER FLOOR', locked: 'LOCKED'}[status];
}
const techRowHeight = 82;
const techBoardHeight = BRANCHES.length * techRowHeight;
const techLayout = t => ({x: 12 + t.col * 17.4, y: (t.branch + .5) * techRowHeight});
/* What opens the next research slot, in numbers (beta 3.0): a second lab
   only speeds research, so "more labs" alone sent players building one and
   finding the slot still full. */
function nextSlotText() {
  const labs = networkLabs(state), next = ECONOMY.researchSlots.find(([need]) => need > labs);
  if (!next) return 'wait for one to finish';
  return next[0] + ' labs open ' + next[1] + ' slots (you have ' + labs + '); each lab also speeds research';
}
function labTabs() {
  return '<div class="lab-tabs" role="tablist">' + [['tree', 'Technology tree'], ['ventures', 'Experimental ventures']].map(([key, label]) =>
    '<button role="tab" aria-selected="' + (labTab === key) + '" class="' + (labTab === key ? 'active' : '') + '" data-action="lab-tab-' + key + '">' + label + '</button>').join('') + '</div>';
}
/* The automatic controller in a reactor's panel. */
function updateControl(b) {
  const box = $('control-box');
  if (!box) return;
  const c = ECONOMY.reactorControl, mode = b.controller ? (b.auto ? 'on' : 'off') : 'none';
  if (box.dataset.mode !== mode) {
    box.dataset.mode = mode;
    box.innerHTML = mode === 'none' ?
      action('Fit automatic controller', 'reactor-controller', {full: true, id: 'controller-buy', right: money(controllerCost(b), 0)}) +
        '<div class="inline-status" id="controller-note"></div>' :
      action(b.auto ? 'Disable automatic control' : 'Enable automatic control', 'reactor-auto', {full: true, type: b.auto ? 'alt' : ''}) +
        '<label class="power-control"><span class="section-label">TARGET TEMPERATURE · <b id="control-target-value"></b></span>' +
        '<input id="control-target" type="range" min="' + c.minTarget + '" max="' + c.maxTarget + '" step="1" value="' + b.target +
        '" aria-label="Target temperature"></label><div class="power-scale"><span>' + c.minTarget + '</span><span></span><span>' + c.maxTarget + '</span></div>' +
        stats([['TARGET', 'control-target-stat', ''], ['POWER', 'control-power', ''], ['TEMPERATURE', 'control-heat', ''], ['STATUS', 'control-status', '']]);
  }
  if (mode === 'none') {
    const blocker = controllerBlocker(state, b);
    $('controller-buy').disabled = !!blocker;
    setText('controller-note', blocker || 'Holds this reactor near a temperature you choose by moving its power level for you.');
    return;
  }
  setText('control-target-value', b.target);
  setText('control-target-stat', b.target);
  setText('control-power', Math.round((b.power ?? 1) * 100) + '%');
  setText('control-heat', Math.floor(b.heat ?? 20));
  setText('control-status', !b.auto ? 'Manual' : b.shutdown ? 'Cooling after shutdown' : b.controlStatus || 'Holding temperature');
  const slider = $('reactor-power');
  if (slider && document.activeElement !== slider && Number(slider.value) !== Math.round((b.power ?? 1) * 100)) slider.value = Math.round((b.power ?? 1) * 100);
}
/* The research network, as the lab panel shows it. */
function networkText() {
  const labs = networkLabs(state), slots = researchSlots(state);
  return labs + ' LAB' + (labs === 1 ? '' : 'S') + ' · ' + state.projects.length + '/' + slots + ' PROJECTS · ' + networkSpeed(state).toFixed(2) + '× SPEED';
}
function projectRows() {
  const slots = researchSlots(state), next = ECONOMY.researchSlots.find(([need]) => need > networkLabs(state));
  const rows = state.projects.map((project, i) => '<div class="project-row"><span>' + TECH[project.key].name + '</span><b id="project-time-' + i +
    '"></b><div class="storage-meter"><i id="project-bar-' + i + '"></i></div></div>').join('');
  const floors = networkFloors(state).filter(floor => labCount(floor)).map(floor => WORLDS[floor.world].name + ' ' + labCount(floor) + ' × ' +
    researchSpeed(floor).toFixed(2)).join(' · ');
  // A fusion experiment line runs on the tokamak, not the network, and takes no slot (2.8.1).
  const ex = game.fusionExperiments, experiment = ex.line && fusionExperimentsOpen(state) ? '<p class="network-note">Also running on the experimental tokamak: ' +
    FUSION_EXPERIMENTS[ex.line].name + ', level ' + (ex.levels[ex.line] + 1) + ' of ' + FUSION_EXPERIMENT_LEVELS + '. It takes no research slot.</p>' : '';
  return '<span class="section-label">RESEARCH NETWORK</span>' + (rows || '<p>No project running. Pick a technology in the tree above.</p>') + experiment +
    '<p class="network-note">' + (floors ? 'Labs: ' + floors + '. ' : '') + 'Every lab on every floor works on these together; ' +
    'two or three projects share the speed. ' + slots + ' slot' + (slots === 1 ? '' : 's') +
    (next ? ', ' + next[1] + ' with ' + next[0] + ' labs.' : '.') + '</p>';
}
function renderTech() {
  if (techMenu.hidden) return;
  const lab = state.buildings.find(b => b.id === selectedId);
  if (labTab === 'ventures') { renderVentures(lab); return; }
  const shown = Object.keys(TECH).filter(key => visibleTech(state, key));
  if (!shown.includes(techSelected)) techSelected = shown[0];
  const signature = ['tree', lab.id, lab.level, state.projects.length, ...shown.map(k => k + researchStatus(state, k))].join('|');
  if (signature !== techSignature) {
    const prev = techMenu.querySelector('.tech-scroll');
    const equipmentOpen = techMenu.querySelector('.lab-equipment')?.open;
    // A technology a finished project has just opened glows until it is looked
    // at, and the one that finished flashes once (2.9.2).
    const flash = justResearched && currentTime - justResearched.at < 2.4 ? justResearched.key : '';
    const nodes = shown.map(k => {
      const t = TECH[k], p = techLayout(t), status = researchStatus(state, k);
      const extra = (freshTech.has(k) && status === 'available' ? ' fresh' : '') + (k === flash ? ' just-done' : '');
      return '<button class="tech-node ' + status + extra + '" style="--col:' + p.x + '%;--row:' + p.y + 'px" data-action="tech-' + k + '" id="tech-' + k + '">' +
        '<strong>' + t.name + '</strong><small>' + (extra.includes('fresh') ? 'NEW · ' : '') + techStatusLabel(status) + '</small></button>';
    }).join('');
    const lines = shown.flatMap(k => TECH[k].pre.filter(p => shown.includes(p)).map(p => {
      const s = techLayout(TECH[p]), e = techLayout(TECH[k]);
      const x1 = (s.x + (s.x <= e.x ? 15.1 : 0)) * 10, x2 = (e.x + (e.x <= s.x ? 15.1 : 0)) * 10;
      const mid = x1 === x2 ? x1 + 10 : (x1 + x2) / 2;
      return '<path d="M' + x1 + ',' + s.y + ' H' + mid + ' V' + e.y + ' H' + x2 + '" fill="none" stroke="' + (done(state, p) ? '#88a168' : '#aebaae') + '" stroke-width="1.4" vector-effect="non-scaling-stroke"/>';
    })).join('');
    techMenu.innerHTML = heading('Research laboratory', '#a886bb') + '<div class="panel-body"><div class="tech-header">' + labTabs() + '<span id="lab-stats"></span></div><p style="margin:3px 0 6px">Spend Flux to start a project. Follow links to the right. <span id="lab-slots"></span></p><div class="tech-scroll" tabindex="0" aria-label="Technology branches"><div class="tech-board" style="height:' + techBoardHeight + 'px">' +
      BRANCHES.map((branch, i) => '<div class="tech-branch" style="--row:' + ((i + .5) * techRowHeight) + 'px">' + branch + '</div>').join('') +
      '<svg class="tech-links" viewBox="0 0 1000 ' + techBoardHeight + '" preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>' + nodes +
      // The chosen technology and its Start research button sit right under the
      // tree, so on a laptop a click on a node shows its card without scrolling (2.9.2).
      '</div></div><div class="tech-detail" id="tech-detail"></div>' +
      '<div class="research-network" id="research-network">' + projectRows() + '</div><div class="research-network" id="precision-box"></div>' +
      '<details class="lab-equipment"' + (equipmentOpen ? ' open' : '') +
      '><summary>Laboratory equipment · ' + machineStage(lab) + '</summary><div>' + upgradeMarkup(lab, 'lab-') + '</div></details>' +
      dismantleMarkup(lab, 'lab-') + '</div>';
    const scroll = techMenu.querySelector('.tech-scroll');
    if (prev) {
      scroll.scrollLeft = prev.scrollLeft;
      scroll.scrollTop = prev.scrollTop;
    }
    techSignature = signature;
    techDetailsKey = '';
  }
  setText('lab-stats', networkText());
  const next = ECONOMY.researchSlots.find(([need]) => need > networkLabs(state));
  setText('lab-slots', 'Labs across all sites share the work. ' + (next ?
    next[0] + ' labs unlock ' + next[1] + ' parallel projects.' : 'Extra labs now add speed only.'));
  for (const [i, project] of state.projects.entries()) {
    setWidth('project-bar-' + i, (1 - project.remaining / TECH[project.key].time) * 100);
    setText('project-time-' + i, Math.floor((1 - project.remaining / TECH[project.key].time) * 100) + '% · ' +
      formatTime(Math.ceil(researchETA(state, project.key, project.remaining))) + ' left');
  }
  updatePrecision();
  updateUpgrade(lab, 'lab-');
  updateDismantle(lab, 'lab-');
  const key = techSelected, t = TECH[key], price = researchPrice(state, key), status = researchStatus(state, key);
  const blocking = t.pre.filter(k => !done(state, k)).map(k => TECH[k].name);
  for (const k of shown) {
    $('tech-' + k).classList.toggle('active', k === key);
    $('tech-' + k).setAttribute('aria-pressed', String(k === key));
  }
  const free = state.projects.length < researchSlots(state);
  // No research speed here: an observatory's wear moves it every tick, which
  // rebuilt Start research under the pointer; the estimate is written below (2.9.2).
  const sig = key + status + state.projects.map(p => p.key).join() + free +
    // Where you are, for the remote efficiency note (review fix).
    game.network.location + (game.network.journey ? game.network.journey.to : '') + remoteEfficiency(game.done, game);
  if (techDetailsKey !== sig) {
    const eta = Math.ceil(researchETA(state, key, t.time, state.projects.length + 1));
    $('tech-detail').innerHTML = '<div style="flex:1"><h3>' + t.name + '</h3><p>' + techEffectText(key) + remoteNote(key) + '</p>' + readLink(key) + '<span class="section-label" id="tech-summary">' +
      (status === 'locked' ? 'Requires ' + blocking.join(' + ') : status === 'done' ? 'RESEARCH COMPLETE' : status === 'running' ? '' :
        money(price, 0) + ' · ' + formatTime(eta)) + '</span>' +
      (status === 'running' ? '<div class="storage-meter tech-progress"><i id="tech-progress"></i></div>' : '') +
      '</div>' + (status === 'available' ? action('Start research', 'start-research', {id: 'start-research'}) : '');
    techDetailsKey = sig;
  }
  if ($('start-research')) {
    $('start-research').disabled = !free || state.bank.flux < price;
    // A project also says how long present sales take to pay for it (2.8.1, every price since 2.9.2).
    const eta = formatTime(Math.ceil(researchETA(state, key, t.time, state.projects.length + 1)));
    const wait = free && state.bank.flux < price ? fluxWaitText(game, price) : '';
    setText('tech-summary', !free ? 'All ' + researchSlots(state) + ' project slot' + (researchSlots(state) === 1 ? '' : 's') + ' in use · ' + nextSlotText() :
      // Short of Flux, it says by how much, as Construct and upgrades do (2.9.2).
      money(price, 0) + ' · ' + eta + (free && state.bank.flux < price ? ' · ' + money(price - state.bank.flux) + ' more' + (wait ? ', ' + wait : '') : ''));
  }
  if (status === 'running') {
    const project = runningProject(state, key);
    const progress = clamp((1 - project.remaining / t.time) * 100, 0, 100);
    setText('tech-summary', Math.floor(progress) + '% · ' + formatTime(Math.ceil(researchETA(state, project.key, project.remaining))) + ' remaining');
    setWidth('tech-progress', progress);
  }
}
/* Experimental ventures: the second tab of every laboratory. */
const ventureMultiple = m => '×' + (Math.round(m * 100) / 100);
function renderVentures(lab) {
  const now = Date.now(), status = ventureStatus(game, now), active = game.ventures.active;
  const kinds = Object.keys(VENTURES.kinds), stakes = kinds.map(kind => ventureStake(game, kind));
  const signature = ['ventures', lab.id, status, active?.kind, ...stakes, ...stakes.map(s => game.bank.flux >= s)].join('|');
  if (signature !== ventureSignature || techSignature !== 'ventures') {
    ventureSignature = signature; techSignature = 'ventures';
    const cards = kinds.map((kind, i) => {
      const v = VENTURES.kinds[kind], stake = stakes[i], expected = ventureExpected(kind);
      const extraordinary = v.outcomes.find(o => o[0] === 'extraordinary')[1];
      const rows = v.outcomes.map(([key, chance, multiple]) =>
        '<tr><td><i style="background:' + VENTURES.results[key].colour + '"></i>' + VENTURES.results[key].name + '</td><td>' +
        (Math.round(chance * 1000) / 10) + '%</td><td class="venture-multiple">' + ventureMultiple(multiple) + '</td><td>' + money(stake * multiple, 0) + '</td></tr>').join('');
      const best = v.outcomes[v.outcomes.length - 1][2];
      const profit = v.outcomes.reduce((sum, [, chance, multiple]) => sum + (multiple > 1 ? chance : 0), 0);
      return '<div class="venture-card"><h3>' + v.name + '</h3><p>' + v.risk + '</p>' +
        '<div class="venture-headline"><span>Best result <b>' + ventureMultiple(best) + '</b></span><span>Profit <b>' + Math.round(profit * 100) + '%</b> of the time</span></div>' +
        stats([['INVESTMENT', 'venture-stake-' + kind, money(stake, 0)], ['DURATION', 'venture-time-' + kind, formatTime(v.seconds)]]) +
        '<table class="venture-odds"><thead><tr><th>Result</th><th>Chance</th><th>Pays</th><th>Payout</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<p class="venture-small">Expected return ' + (Math.round(expected * 1000) / 10) + '% of the investment. An Extraordinary breakthrough has a ' +
        Math.round(v.discovery * 100) + '% chance of a Scientific Discovery: ' + (Math.round(extraordinary * v.discovery * 10000) / 100) +
        '% an experiment, at the usual rarity odds, when that rarity still has one to find.</p>' +
        action('Start', 'venture-' + kind, {full: true, id: 'venture-start-' + kind, right: money(stake, 0)}) +
        '<div class="inline-status" id="venture-note-' + kind + '"></div></div>';
    }).join('');
    techMenu.innerHTML = heading('Research laboratory', '#a886bb') + '<div class="panel-body"><div class="tech-header">' + labTabs() +
      '<span id="lab-stats"></span></div><p style="margin:3px 0 8px">Put Flux into an experiment and see what comes back. The stake is minutes of your plant\'s ' +
      'industrial income, so it grows with the plant. One experiment at a time; the result is fixed the moment it starts.</p>' +
      '<p class="venture-levels">The results have the same names at every level but pay different amounts: the <b>Pays</b> column is the ' +
      'multiple of the investment you get back. An Extraordinary breakthrough pays ' + kinds.map(kind =>
        '<b>' + ventureMultiple(VENTURES.kinds[kind].outcomes[4][2]) + '</b> on ' + VENTURES.kinds[kind].name.replace(' Experiment', '')).join(', ') + '.</p>' +
      '<div class="venture-status" id="venture-status"></div><div class="venture-grid">' + cards + '</div>' +
      '<p class="venture-small">Every experiment returns less than it costs on average: they are a gamble beside the plant, not a better way to earn. ' +
      'Played with Flux from the game only. Payouts are not sales and do not count towards Legacy. Experiments cannot be cancelled.</p></div>';
  }
  setText('lab-stats', ventureCountText());
  const strip = $('venture-status');
  if (status === 'running' || status === 'ready') {
    const v = VENTURES.kinds[active.kind], left = Math.max(0, Math.ceil((active.endsAt - now) / 1000));
    const html = '<div><strong>' + v.name + '</strong><span id="venture-left"></span></div><div class="storage-meter venture-progress"><i id="venture-progress"></i></div>' +
      (status === 'ready' ? action('See result', 'venture-result', {full: true}) : '');
    if (strip.dataset.mode !== status) { strip.innerHTML = html; strip.dataset.mode = status; }
    setText('venture-left', status === 'ready' ? 'Result ready · ' + money(active.stake, 0) + ' invested' : money(active.stake, 0) + ' invested · ' + formatTime(left) + ' left');
    setWidth('venture-progress', ventureProgress(game, now) * 100);
  } else {
    const html = '<div><strong>No experiment running</strong><span id="venture-left"></span></div>';
    if (strip.dataset.mode !== 'idle') { strip.innerHTML = html; strip.dataset.mode = 'idle'; }
    setText('venture-left', status === 'cooldown' ? 'Next experiment in ' + Math.ceil((game.ventures.cooldownUntil - now) / 1000) + ' s' : 'Choose one below');
  }
  for (const kind of kinds) {
    const blocker = ventureBlocker(game, kind, now), button = $('venture-start-' + kind);
    if (button) button.disabled = !!blocker;
    setText('venture-note-' + kind, blocker);
  }
}
function ventureCountText() {
  const run = Object.values(game.ventures.counts).reduce((a, b) => a + b, 0);
  return run + ' EXPERIMENT' + (run === 1 ? '' : 'S') + ' RUN';
}
/* The result card: what came of it, and a button to collect. */
function showVentureResult() {
  const active = game.ventures.active;
  if (!active || ventureStatus(game) !== 'ready') return;
  const v = VENTURES.kinds[active.kind], result = VENTURES.results[active.outcome];
  const net = active.payout - active.stake;
  const node = $('venture-result');
  node.style.setProperty('--result', result.colour);
  node.className = 'venture-result ' + active.outcome;
  const multiple = v.outcomes.find(o => o[0] === active.outcome)[2];
  node.innerHTML = '<small>EXPERIMENTAL VENTURE</small><strong>' + v.name + '</strong><b>' + result.name.toUpperCase() + ' · ' + ventureMultiple(multiple) + '</b>' +
    '<dl><dt>Flux invested</dt><dd>' + money(active.stake, 0) + '</dd><dt>Flux returned</dt><dd>' + money(active.payout, 0) + '</dd>' +
    '<dt>Net</dt><dd class="' + (net >= 0 ? 'gain' : 'loss') + '">' + (net >= 0 ? '+' : '−') + money(Math.abs(net), 0) + '</dd>' +
    (active.outcome === 'extraordinary' ? '<dt>Scientific Discovery</dt><dd id="venture-discovery"></dd>' : '') + '</dl>' +
    action(active.payout > 0 ? 'Collect ' + money(active.payout, 0) : 'Dismiss', 'venture-collect', {full: true, type: active.payout > 0 ? '' : 'alt'});
  node.hidden = false;
  ventureCardShown = true;
  updateVentureReward();
  sound(active.outcome);
}
function updateVentureReward() {
  // Another find can change which discovery these fixed draws will award.
  // Keep the Collect button in place and play the result sound only once.
  const active = game.ventures.active;
  if (!ventureCardShown || !active) return;
  if (active.outcome === 'extraordinary') {
    const found = ventureDiscovery(game, active);
    setText('venture-discovery', found ? DISCOVERIES[found].name : 'None this time');
  }
  // A discovery found while the card waits sits above it, not under it (2.9.2).
  document.body.style.setProperty('--card-height', $('venture-result').offsetHeight + 'px');
}
function collectVenture() {
  const result = claimVenture(game);
  $('venture-result').hidden = true;
  ventureCardShown = false;
  if (!result) return;
  if (result.payout > 0) { sound('sell'); toast('Collected ' + money(result.payout, 0) + ' from the ' + VENTURES.kinds[result.kind].name.toLowerCase()); }
  if (result.discovery) discoveryFound(result.discovery);
  ventureSignature = '';
  saveGame();
}
/* The Scientific Development Programme: a panel from the HUD and a small
   tracker above the Construct button that folds away. */
const SCOPE_WORDS = {run: 'THIS RUN', stage: 'THIS STAGE', now: 'NOW', peak: 'AT ANY MOMENT', lifetime: 'ALL RUNS'};
/* Whether Scientific Legacy has been met: the LEGACY button shows from a
   quarter of its scale. Until then words such as THIS RUN name something the
   player cannot see yet, so the programme says SO FAR instead (2.9.2). */
function legacyKnown() {
  return game.legacy.total > 0 || game.legacy.past + game.bank.earned >= ECONOMY.legacyScale * .25;
}
const scopeWord = scope => scope === 'run' && !legacyKnown() ? 'SO FAR' : SCOPE_WORDS[scope];
let programmeSignature = '', trackerSignature = '', readyAnnounced = -1;
function objectiveAmount(objective, value) {
  const v = Math.min(value, objective.target);
  if (objective.kind === 'rate') return powerText(v) + ' / ' + powerText(objective.target);
  if (objective.kind === 'earned' || objective.kind === 'lifetime') return money(v, 0) + ' / ' + money(objective.target, 0);
  if (objective.kind === 'produced' || objective.kind === 'stageProduced') return energyText(Math.floor(v)) + ' / ' + energyText(objective.target);
  if (objective.kind === 'sustain') return Math.floor(v) + ' / ' + objective.target + ' s';
  return Math.floor(v) + ' / ' + objective.target;
}
function openProgramme() {
  cancelRelocation();
  if (!programmeMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(programmeMenu); programmeMenu.hidden = false;
  programmeSignature = ''; renderProgramme(); sound('ui');
}
function renderProgramme() {
  if (programmeMenu.hidden) return;
  const p = game.programme, stage = PROGRAMME[p.stage], progress = programmeProgress(game, true), ready = programmeReady(game);
  const steps = firstStepsProgress(game), known = legacyKnown();
  // Rebuilt only when what it lists changes; the counts are written in place
  // below, so the close and Complete buttons are not replaced under a click (2.9.2).
  const signature = [p.stage, ready, known, ...progress.map(o => o.done ? 2 : Number(!!o.hint)), ...steps.map(s => s.key)].join('|');
  if (signature !== programmeSignature) {
    programmeSignature = signature;
    const strip = PROGRAMME.map((s, i) => '<div class="' + (i < p.stage ? 'done' : i === p.stage ? 'current' : '') + '"><b>' + (i + 1) + '</b><span>' + s.title + '</span></div>').join('');
    const rows = progress.map((o, i) => '<li class="' + (o.done ? 'done' : '') + '"><i aria-hidden="true">' + (o.done ? '✓' : '') + '</i><div><span>' + o.text +
      '</span><small>' + scopeWord(o.scope) + '</small>' + (o.hint && !o.done ? '<small class="objective-hint" id="objective-hint-' + i + '"></small>' : '') +
      '<div class="storage-meter"><i id="objective-bar-' + i + '"></i></div></div><b id="objective-amount-' + i + '"></b></li>').join('');
    const next = PROGRAMME[p.stage + 1];
    const active = PROGRAMME.filter(s => s.reward.stat && p.claimed.includes(s.key));
    programmeMenu.innerHTML = heading('Development programme', '#6f8f4a') + '<div class="panel-body">' +
      '<h2>' + (stage ? 'Stage ' + (p.stage + 1) + ' of ' + PROGRAMME.length + ' · ' + stage.title : 'Programme complete') + '</h2>' +
      '<div class="programme-strip">' + strip + '</div>' + firstStepsMarkup(FIRST_STEPS.length, 'programme-step-') +
      (stage ? '<span class="section-label">OBJECTIVES</span><ul class="objectives">' + rows + '</ul>' +
        '<div class="programme-reward" id="programme-reward"><span class="section-label">' + (known ? 'REWARD FOR THIS RUN' : 'REWARD') + '</span><strong>' + stage.reward.text + '</strong></div>' +
        action(ready ? 'Complete stage ' + (p.stage + 1) : 'Complete the objectives first', 'programme-complete', {full: true, disabled: !ready, id: 'programme-complete'}) +
        (next ? '<p class="programme-next">Next · Stage ' + (p.stage + 2) + ' · ' + next.title + ' · ' + next.reward.text + '</p>' : '') :
        '<p>Every stage is complete for this run.</p>') +
      (active.length ? '<span class="section-label">' + (known ? 'ACTIVE THIS RUN' : 'ACTIVE') + '</span><div class="programme-active">' + active.map(s => '<span>' + s.reward.text + '</span>').join('') + '</div>' : '') +
      '<p class="programme-note">' + (known ? 'Rewards last until Scientific Legacy, which starts the programme again at Stage 1. Best stage completed in any run: ' :
        'Rewards stay with this plant. Best stage completed: ') + p.best + ' of ' + PROGRAMME.length + '.</p></div>';
  }
  writeStepCounts(steps, 'programme-step-');
  progress.forEach((o, i) => {
    setWidth('objective-bar-' + i, Math.min(1, o.done ? 1 : o.value / o.target) * 100);
    setText('objective-amount-' + i, o.done && o.scope === 'peak' && o.value < o.target ? 'Reached' : objectiveAmount(o, o.value));
    if (o.hint && !o.done) setText('objective-hint-' + i, o.hint);
  });
}
function updateProgramme() {
  const p = game.programme, stage = PROGRAMME[p.stage];
  const ready = stage && programmeReady(game);
  // Said once when a stage's objectives are all met, wherever the player is
  // looking; not on loading a plant that was already ready (2.9.2).
  if (ready && readyAnnounced !== p.stage) {
    if (readyAnnounced !== -1 || currentTime > 2) {
      sound('good');
      toast('Stage ' + (p.stage + 1) + ' ready · Claim the ' + stage.reward.text + ' in the programme tracker');
    }
    readyAnnounced = p.stage;
  } else if (!ready && readyAnnounced === p.stage) readyAnnounced = p.stage - .5;
  renderProgramme();
  const tracker = $('programme-tracker');
  // On a narrow screen a machine panel docks at the bottom over the tracker;
  // between about 360 and 610 px it covered only part of it and cut the text off.
  tracker.hidden = !buildMenu.hidden || (narrowScreen.matches && !panel.hidden);
  const goalLine = $('panel-goal');
  if (goalLine) {
    const text = narrowScreen.matches && !panel.hidden ? nextGoalText(ready) : '';
    goalLine.hidden = !text;
    if (text) { setText('panel-goal', text); goalLine.dataset.action = ready ? 'programme-complete' : 'programme-open'; }
  }
  if (tracker.hidden) return;
  const open = game.settings.tracker !== false;
  const progress = programmeProgress(game, open);
  const hinted = hintedObjective(progress);
  const steps = firstStepsProgress(game);
  // The next fusion goal (2.8.1), worked out at most once a second.
  if (currentTime - goalAt >= 1 || goalAt < 0) { goalAt = currentTime; goal = open ? fusionGoal(game) : null; goalParts = goal && nextPartsStep(game); goalFunding = goal && fluxTarget(game); }
  // Rebuilt only when what it lists changes. While an objective counts, the
  // figures are written in place, so its buttons are never replaced between
  // press and release, which used to swallow clicks ten times a second (2.9.2).
  const idle = researchIdle();
  const showFunding = goalFunding && goalFunding.cost > game.bank.flux;
  const signature = [p.stage, open, ready, idle, hinted, !!goalParts, !!showFunding, ...progress.map(o => o.done), ...steps.slice(0, 3).map(s => s.key),
    goal ? goal.name + ':' + goal.need.map(n => n.ok).join() + ':' + goal.meanwhile.length : ''].join('|');
  if (signature !== trackerSignature) {
    trackerSignature = signature;
    tracker.classList.toggle('ready', !!ready);
    tracker.innerHTML = '<div class="tracker-head"><button data-action="programme-open" title="Open the Scientific Development Programme">' +
      (stage ? 'STAGE ' + (p.stage + 1) + '/' + PROGRAMME.length + ' · ' + (ready && !open ? 'READY TO CLAIM' : stage.title.toUpperCase()) : 'PROGRAMME COMPLETE') +
      '</button><button data-action="programme-tracker" aria-expanded="' + open + '" aria-label="' + (open ? 'Fold' : 'Unfold') + ' the objectives">' +
      (open ? '−' : '+') + '</button></div>' +
      // A free research slot with something to start says so until it is used (2.9.2).
      (open && idle ? '<button class="tracker-idle" data-action="open-lab">RESEARCH IDLE · OPEN A LABORATORY</button>' : '') +
      (open ? firstStepsMarkup(3, 'tracker-step-') : '') +
      (open && stage ? '<ul>' + progress.map((o, i) => '<li class="' + (o.done ? 'done' : '') + '"><i>' + (o.done ? '✓' : '') + '</i><span>' + o.text +
        ' <small id="tracker-amount-' + i + '"></small>' +
        // One hint, so the tracker stays short: the first open objective that has one (beta).
        (i === hinted ? '<small class="objective-hint" id="tracker-hint"></small>' : '') + '</span></li>').join('') + '</ul>' +
        // A ready stage is claimed straight from the tracker, in one click.
        (ready ? '<button class="tracker-open tracker-claim" data-action="programme-complete">Complete stage ' + (p.stage + 1) + ' · ' + stage.reward.text + '</button>' :
          '<button class="tracker-open" data-action="programme-open">Open programme</button>') : '') +
      (open && goal ? '<div class="tracker-goal"><b>NEXT · ' + goal.name.toUpperCase() + '</b><ul>' + goal.need.map((n, i) => '<li class="' + (n.ok ? 'done' : '') + '"><i>' +
        (n.ok ? '✓' : '') + '</i><span id="tracker-need-' + i + '"></span></li>').join('') + '</ul>' +
        (goal.meanwhile.length ? '<p id="tracker-meanwhile"></p>' : '') +
        (showFunding ? '<button class="tracker-open" data-action="fund-open">Compare ways to earn Flux</button>' : '') +
        (goalParts ? '<button class="tracker-open" data-action="parts-plan">View parts plan in Materials</button>' : '') + '</div>' : '');
  }
  if (!open) return;
  writeStepCounts(steps.slice(0, 3), 'tracker-step-');
  progress.forEach((o, i) => setText('tracker-amount-' + i, o.done ? '' : objectiveAmount(o, o.value)));
  if (hinted >= 0) setText('tracker-hint', progress[hinted].hint);
  if (goal) {
    goal.need.forEach((n, i) => setText('tracker-need-' + i, n.text));
    if (goal.meanwhile.length) setText('tracker-meanwhile', 'Meanwhile: ' + goal.meanwhile.join('; ') + '.');
  }
}
let goalAt = -1, goal = null, goalParts = null, goalFunding = null;
/* The next thing to do, in one line, for a phone's docked panel (2.9.2). */
function nextGoalText(ready) {
  const p = game.programme, stage = PROGRAMME[p.stage];
  if (ready) return 'STAGE ' + (p.stage + 1) + ' READY · TAP TO CLAIM ' + stage.reward.text.toUpperCase();
  // An optional opening task may still be unfinished after experimental fission.
  const liveHint = stage?.key === 'commercial' || stage?.key === 'expansion';
  const step = firstStepsProgress(game)[0];
  if (step && !liveHint) return 'NEXT · ' + step.text + (step.target > 1 ? ' ' + fmtCount(step.value) + '/' + fmtCount(step.target) : '') + ' · +' + money(step.flux, 0);
  // The objective the tracker gives a hint for, with that hint, since a docked panel hides the tracker (beta).
  const progress = programmeProgress(game, true), hinted = hintedObjective(progress);
  const o = hinted >= 0 ? progress[hinted] : progress.find(item => !item.done);
  if (liveHint && o?.hint) return 'STAGE ' + (p.stage + 1) + ' · ' + o.hint;
  return o ? 'STAGE ' + (p.stage + 1) + ' · ' + o.text + ' · ' + objectiveAmount(o, o.value) + (o.hint ? ' · ' + o.hint : '') : '';
}
/* Which objective's hint the tracker and the phone's goal line show: the
   first unfinished one that has a hint, or -1. Not simply the first
   unfinished: Stage 1's splits have none, and its sales hint is what helps. */
function hintedObjective(progress) {
  return progress.findIndex(o => !o.done && !!o.hint);
}
/* Before Automated selling, from two automatic splitters on, the standing
   orders take exactly what the machines make, so electricity split by hand
   is never sold for the player. True while that is so and the orders run. */
function ordersOnlyKeepUp() {
  if (!state.autoSell || done(state, 'selling')) return false;
  const rate = automaticSaleRate(state);
  return rate > 0 && rate <= netOutput(state) + 1e-9;
}
/* A laboratory stands, a research slot is free and something can be started. */
function researchIdle() {
  if (!networkLabs(state) || state.projects.length >= researchSlots(state)) return false;
  for (const key in TECH) if (researchStatus(state, key) === 'available') return true;
  return false;
}
/* The laboratory on this floor, or the first floor that has one. */
function openALab() {
  let lab = state.buildings.find(b => b.type === 'lab');
  if (!lab) {
    const floor = Object.keys(game.worlds).find(id => game.worlds[id].buildings.some(b => b.type === 'lab'));
    if (!floor) return;
    switchWorld(floor);
    lab = state.buildings.find(b => b.type === 'lab');
  }
  if (lab) { labTab = 'tree'; openMachine(lab.id); }
}
/* First steps pay as soon as they are done (see FIRST_STEPS). */
function checkFirstSteps() {
  const paid = firstStepsCheck(game);
  if (!paid.length) return;
  for (const step of paid) toast('First step · ' + step.text + ' · +' + money(step.flux, 0));
  fluxChanged(paid.reduce((sum, step) => sum + step.flux, 0));
  // A grant has its own chime, not the Good split's tone (2.9.2).
  sound('success'); trackerSignature = ''; programmeSignature = ''; saveGame();
}
/* The steps still to do, for the tracker and the programme panel. Their counts
   are written in place by writeStepCounts, so counting rebuilds nothing. */
function firstStepsMarkup(limit, prefix) {
  const steps = firstStepsProgress(game);
  if (!steps.length) return '';
  return '<div class="first-steps"><span class="section-label">FIRST STEPS · EACH PAYS A FLUX GRANT</span><ul>' +
    steps.slice(0, limit).map((s, i) => '<li><i></i><span>' + s.text + (s.target > 1 ? ' <small id="' + prefix + i + '"></small>' : '') +
      '</span><b>+' + money(s.flux, 0) + '</b></li>').join('') + '</ul></div>';
}
function writeStepCounts(steps, prefix) {
  steps.forEach((s, i) => { if (s.target > 1) setText(prefix + i, fmtCount(s.value) + '/' + fmtCount(s.target)); });
}
const fmtCount = n => Math.floor(n).toLocaleString('en-GB');
function completeProgrammeStage() {
  const stage = completeStage(game);
  if (!stage) return;
  sound('research');
  toast('Stage complete · ' + stage.title + ' · ' + stage.reward.text);
  programmeSignature = ''; trackerSignature = '';
  renderProgramme();
  programmeMenu.querySelectorAll('.programme-strip div')[game.programme.stage - 1]?.classList.add('just-done');
  programmeMenu.querySelector('.programme-reward')?.classList.add('just-done');
  saveGame();
}
function formatTime(seconds) {
  if (seconds < 60) return seconds + ' s';
  if (seconds >= 3600) return Math.floor(seconds / 3600) + 'h ' + Math.floor(seconds % 3600 / 60) + 'm';
  return Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
}
/* What happened while the game was shut or the tab asleep. Shown once,
   for at least a minute away, and closed with a click. */
function stillShutDown() {
  const down = [];
  for (const [id, floor] of Object.entries(game.worlds)) {
    for (const b of floor.buildings) if (isReactor(b.type) && b.shutdown) down.push(machineName(b) + ' at ' + siteName(id));
  }
  return down;
}
function offlineOrderRows(orders) {
  if (!orders?.length) return '';
  const rows = orders.map(({site, key, done, left, pending}) => {
    const progress = (left ? done + ' of ' : '') + batchCount(done + left) + ' finished';
    const waiting = pending.map(({status, first, missing, left}) => {
      const reason = status === 'paused' ? 'paused' : status === 'power' ? 'waiting for electricity' :
        status === 'inputs' ? 'waiting for ' + missing.map(k => inputName(k).toLowerCase()).join(' and ') :
        status === 'queued' ? 'queued' : 'in progress';
      return '<br>' + batchCount(left) + ' ' + reason + (first ? ' · ' + COMPONENTS[first].name.toLowerCase() + ' first' : '');
    }).join('');
    return '<li><span><strong>' + COMPONENTS[key].name + ' · ' + WORLDS[site].name + '</strong><br>' +
      progress + waiting + '</span><b>' + (left ? left + ' left' : 'Complete') + '</b></li>';
  }).join('');
  return '<p><small>FIXED ORDERS</small></p><ul>' + rows + '</ul>';
}
function showAway(summary) {
  if (!summary || summary.away < 60) return;
  const rows = summary.research.map(project => '<li><span>' + TECH[project.key].name + '</span><b>' +
    (project.done ? 'Complete' : Math.floor(project.before * 100) + '% → ' + Math.floor(project.after * 100) + '%') + '</b></li>').join('');
  const node = $('offline-summary');
  node.scrollTop = 0;
  node.innerHTML = '<small>OFFLINE PROGRESS</small>' +
    '<dl><dt>Time away</dt><dd>' + formatTime(Math.floor(summary.away)) + (summary.away > summary.counted ? ' (' + ECONOMY.idleLimitHours + 'h counted)' : '') + '</dd>' +
    '<dt>Offline efficiency</dt><dd>' + Math.round(summary.efficiency * 100) + '%</dd>' +
    '<dt class="offline-net">Bank change</dt><dd class="offline-net">' + (summary.netFlux > 0 ? '+' : '') + money(summary.netFlux) + '</dd>' +
    '<dt>Usable electricity</dt><dd>' + energyText(summary.produced) + '</dd>' +
    '<dt>Electricity sold</dt><dd>' + energyText(summary.sold) + ' · ' + money(summary.flux) + '</dd>' +
    (summary.drawn ? '<dt>Cooling towers</dt><dd>' + energyText(summary.drawn) + ' used</dd>' : '') +
    (Object.keys(summary.isotopes || {}).length ? '<dt>Isotopes made</dt><dd>' + Object.entries(summary.isotopes).map(([key, n]) =>
      n + ' ' + ISOTOPES[key].symbol).join(', ') + ' · ' + energyText(summary.isotopeEnergy) + ' used</dd>' : '') +
    (Object.keys(summary.orders || {}).length ? '<dt>Isotopes sold by order</dt><dd>' + Object.entries(summary.orders).map(([key, line]) =>
      line.count + ' ' + ISOTOPES[key].symbol).join(', ') + ' · ' + money(summary.orderFlux, 0) + '</dd>' : '') +
    (Object.keys(summary.components || {}).length ? '<dt>Components made</dt><dd>' + Object.entries(summary.components).map(([key, n]) =>
      n + ' ' + COMPONENTS[key].symbol).join(', ') + ' · ' + energyText(summary.componentEnergy) + ' used</dd>' : '') +
    (Object.keys(summary.fuel || {}).length ? '<dt>Fusion fuel made</dt><dd>' + Object.entries(summary.fuel).map(([key, n]) =>
      n + ' g ' + FUELS[key].symbol).join(', ') + ' · ' + energyText(summary.fuelEnergy) + ' and ' + money(summary.fuelFlux, 0) + ' used</dd>' : '') +
    (summary.fusion > 0 || summary.fusionDrawn > 0 ? '<dt>Fusion electricity</dt><dd>' + energyText(summary.fusion) + ' made · ' + energyText(summary.fusionDrawn) +
      ' used' + (summary.fusionStorage > 0 ? ' including ' + energyText(summary.fusionStorage) + ' from storage' : '') +
      (Object.keys(summary.fusionFuel).length ? ' · ' + Object.entries(summary.fusionFuel).map(([key, g]) => gramsText(g) + ' ' + FUELS[key].symbol).join(', ') + ' burnt' : '') + '</dd>' : '') +
    ((summary.milestones || []).length ? '<dt>Fusion milestones</dt><dd>' + summary.milestones.map(key => FUSION_MILESTONES[key].name).join(', ') + '</dd>' : '') +
    ((summary.experiments || []).length ? '<dt>Fusion experiment levels</dt><dd>' + summary.experiments.map(key => FUSION_EXPERIMENTS[key].name).join(', ') + '</dd>' : '') +
    (Object.keys(summary.hazards || {}).length ? '<dt>Weather</dt><dd>' + Object.entries(summary.hazards).map(([key, n]) => {
      const [floor, kind] = key.split(':');
      return n + ' × ' + ENVIRONMENT.floors[floor].hazards[kind].name.toLowerCase() + ' at ' + siteName(floor);
    }).join(', ') + '</dd>' : '') +
    (summary.maintenance > 0 ? '<dt>Automatic maintenance</dt><dd>' + money(summary.maintenance, 0) + '</dd>' : '') +
    (summary.transport > 0 ? '<dt>Teleportation fields</dt><dd>' + energyText(summary.transport) + ' drawn</dd>' : '') +
    (summary.arrived ? '<dt>Travel</dt><dd>You arrived at ' + siteName(summary.arrived) + ' while away</dd>' : '') +
    // A reactor that overheated stays off until restarted, so the card says
    // so, wherever it is and whenever it stopped (2.9.2).
    (stillShutDown().length ? '<dt>Shut down</dt><dd>' + stillShutDown().join(', ') + ' · restart from its panel</dd>' : '') +
    '<dt>Research progress</dt><dd>' + (rows ? Math.round(summary.researchEfficiency * 100) + '% speed' : 'Nothing running') + '</dd></dl>' +
    (rows ? '<ul>' + rows + '</ul>' : '') +
    offlineOrderRows(summary.batchOrders) +
    '<p>Away, the plant runs at ' + Math.round(summary.efficiency * 100) + '% of its electricity and research at ' + Math.round(summary.researchEfficiency * 100) +
    '% of its speed, for up to ' + ECONOMY.idleLimitHours + ' hours. Flux comes only from sales already set to run on their own.</p>' +
    '<button class="hud-button" id="close-offline">CARRY ON</button>';
  node.hidden = false;
}
/* What a finished technology opens: technologies that can now be started and
   machines that can now be built somewhere (2.9.2). Upgrades are left to the
   technology's own card, which already names them. */
function openedBy(key) {
  const techs = Object.keys(TECH).filter(k => TECH[k].pre.includes(key) && researchStatus(state, k) === 'available');
  const machines = Object.entries(MACHINES).filter(([, spec]) => spec.tech === key && spec.cost).map(([, spec]) => spec.name);
  return {techs, names: [...machines, ...techs.map(k => TECH[k].name)]};
}
const freshTech = new Set();
let justResearched = null;
function researchCompleted(key) {
  const opened = Object.keys(WORLDS).find(id => WORLDS[id].tech === key);
  if (opened) { linkGame(game); renderSwitcher(); }
  const next = openedBy(key);
  for (const k of next.techs) freshTech.add(k);
  justResearched = {key, at: currentTime};
  const list = next.names.length > 3 ? next.names.slice(0, 2).join(', ') + ' and ' + (next.names.length - 2) + ' more' : next.names.join(', ');
  toast(opened ? cap(siteName(opened)) + ' is open · Switch floor at the top left or press Tab' :
    'Research complete · ' + TECH[key].name + (list ? ' · Now open: ' + list : ''));
  techSignature = '';
  pop(state.buildings.find(b => b.id === selectedId && b.type === 'lab') || state.buildings.find(b => b.type === 'lab'), 'RESEARCH COMPLETE', '#795992', 16);
  sound('research'); saveGame();
  if (!panel.hidden) {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && (b.type === 'exchange' || TECH[key]?.factorySpeed && ['fabricator', 'isotope'].includes(b.type) ||
        key === 'commercialFusion' && b.type === 'fuelproc')) {
      const scroll = panel.scrollTop;
      renderMachine(b);
      panel.scrollTop = scroll;
    }
  }
  if (TECH[key]?.boost?.sales || TECH[key]?.factorySpeed) {
    fundingAt = -1; fundingSignature = ''; goalAt = -1; materialsSignature = '';
  }
}
/* The Library: one page at a time, as deep as the reader asks for. It opens
   on a single line. Nothing deeper is shown without being asked for, and
   asking costs one click and no time. */
let readerKey = '', readerDepth = 0;
function readLink(key) {
  return libraryEntry(key) ? '<button class="read-link" data-action="read-' + key + '">How it really works</button>' : '';
}
/* Pages worth listing: the basics, and anything the player has met. */
function knownPages() {
  const seen = new Set(['real', 'power', 'steam', 'balance', 'radiation', 'manual', 'battery', 'exchange']);
  for (const floor of Object.values(game.worlds)) {
    for (const type of floor.discovered) seen.add(libraryKey(type));
    for (const b of floor.buildings) seen.add(libraryKey(b.type));
  }
  for (const key of Object.keys(TECH)) if (visibleTech(state, key)) seen.add(libraryKey(key));
  for (const key of Object.keys(game.library)) seen.add(key);
  return seen;
}
function openLibrary() {
  cancelRelocation();
  if (!reader.hidden && !readerKey) { closeAll(); return; }
  // Opened afresh from the top bar, its pages lead back to no panel.
  if (reader.hidden) readerFrom = null;
  cancelPlacement(); closeAll(reader); reader.hidden = false; readerKey = '';
  const known = knownPages();
  reader.innerHTML = heading('Library', '#6f8f9c') + '<div class="panel-body"><h2>Library</h2>' +
    '<p>Explore at three depths. Find new pages by discovering machines and revealing technologies.</p>' +
    LIBRARY_GROUPS.map(group => {
      const all = Object.entries(LIBRARY).filter(([, page]) => page.group === group);
      const pages = all.filter(([key]) => known.has(key));
      return '<span class="section-label">' + group.toUpperCase() + '</span><div class="library-list">' + pages.map(([key, page]) => {
        const depth = game.library[key] ?? -1;
        return '<button class="library-item" data-action="read-' + key + '"><span>' + page.title + '</span><i class="read-' + depth +
          '" title="' + ['Not opened', 'Opened', 'Read how it works', 'Read in full'][depth + 1] + '"></i></button>';
      }).join('') + (pages.length < all.length ? '<small>' + (all.length - pages.length) + ' more to find</small>' : '') + '</div>';
    }).join('') + '</div>';
  sound('ui');
}
function noteRead(key, depth) {
  if ((game.library[key] ?? -1) >= depth) return;
  game.library[key] = depth;
  saveGame();
}
/* Where a page was opened from, so it can lead back there (2.9.2): the
   machine panel or laboratory, with the lab's technology and tab. */
let readerFrom = null;
function openPage(key) {
  const page = libraryKey(key);
  if (!page) return;
  if (reader.hidden) readerFrom = selectedId !== null && (!panel.hidden || !techMenu.hidden) ?
    {id: selectedId, floor: game.current, lab: !techMenu.hidden, tech: techSelected, tab: labTab} : null;
  cancelRelocation(); cancelPlacement(); closeAll(reader); reader.hidden = false;
  readerKey = page; readerDepth = 0;
  noteRead(page, 0);
  renderPage(); sound('ui');
}
function renderPage() {
  const page = LIBRARY[readerKey];
  reader.innerHTML = heading('Library · ' + page.group, '#6f8f9c') + '<div class="panel-body page"><h2>' + page.title + '</h2>' +
    '<p class="page-short">' + page.short + '</p>' +
    (readerDepth >= 1 ? '<span class="section-label">HOW IT WORKS</span><p>' + page.how + '</p>' + libraryDiagram(readerKey) : action('How it works', 'deeper')) +
    (readerDepth >= 2 ? '<span class="section-label">THE FULL DETAIL</span><p>' + page.deep + '</p>' :
      readerDepth === 1 ? action('The full detail', 'deeper') : '') +
    '<div class="settings-row page-foot">' + (readerFromBuilding() ? action('Back to ' + machineName(readerFromBuilding()).toLowerCase(), 'reader-back', {type: 'alt'}) : '') +
    action('All pages', 'library', {type: 'alt'}) + '</div></div>';
}
function readerFromBuilding() {
  return readerFrom && readerFrom.floor === game.current ? state.buildings.find(b => b.id === readerFrom.id) || null : null;
}
function readerBack() {
  const from = readerFrom, b = readerFromBuilding();
  readerFrom = null;
  if (!b) { closeAll(); return; }
  if (from.lab) { techSelected = from.tech; labTab = from.tab; }
  // The machine's own panel, also for a ring, which would open its jump dialogue.
  openMachine(b.id, true, true);
}
$('library-button').addEventListener('click', openLibrary);

/* The card that follows the pointer over a machine: what it is, what it
   does, and what it is doing now. */
const hoverCard = $('hover-card');
let hoverShown = null, hoverSince = 0, hoverWritten = 0;
function siteBonus(b) {
  return '+' + ((auraFactor(b, MACHINES[b.type].aura.research ? 'research' : 'output') - 1) * 100).toFixed(2) + '%';
}
function machineNow(b) {
  const spec = MACHINES[b.type];
  if (spec.aura) return siteBonus(b) + (spec.aura.research ? ' research from local labs' : ' output on this floor');
  if (spec.rate) return powerText(machineOutput(state, b) * floorShare(state)) + ' now' + (floorShare(state) < 1 ? ' · ' + Math.round(floorShare(state) * 100) + '% from afar' : '');
  if (spec.capacity) return energyText(machineCapacity(b) * capacityMultiplier(state)) + ' of storage';
  if (b.type === 'exchange') return money(marketPrice(state.time) * saleMultiplier(state)) + ' per kWh now';
  if (b.type === 'lab') return state.projects.length ? 'Network researching ' + state.projects.map(p => TECH[p.key].name).join(', ') : 'No project running';
  if (b.type === 'manual') return 'Click, then Space on the mark';
  if (b.type === 'isostore') return storeCapacity(b) + ' isotope units · plant store ' + amount(isotopeStock(game.materials)) + ' / ' + amount(isotopeCapacity(state));
  if (isFusion(b)) return tokamakStatusText(b) + (tokamakLive(b) ? ' · ' + powerText(b.gross) + ' gross · ' + signedPower(tokamakNet(b)) + ' net' : '');
  if (b.type === 'fabricator') return fabricatorStatus(b) + (b.status === 'idle' ? '' : ' · ' + COMPONENTS[b.recipe].name + ' ' +
    Math.floor(Math.min(1, b.progress / componentBatchEnergy(b.recipe)) * 100) + '%');
  if (b.type === 'fuelproc') return fuelStatus(b) + (b.status === 'idle' ? '' : ' · ' + FUELS[b.recipe].name + ' ' +
    Math.floor(Math.min(1, b.progress / fuelBatchEnergy(state, b.recipe)) * 100) + '%') + ' · tanks ' + amount(storeCapacity(b)) + ' g';
  if (b.type === 'isotope') return isotopeStatus(b) + (b.status === 'idle' ? '' : ' · ' + ISOTOPES[b.recipe].name + ' ' +
    Math.floor(b.progress / isotopeBatchEnergy(b.recipe) * 100) + '%');
  if (isTower(b.type)) {
    const reactors = reactorsInRange(state, b);
    return reactors ? 'Cooling ' + reactors + ' reactor' + (reactors === 1 ? '' : 's') + ' · ' + powerText(towerStats(b).draw) : 'No reactor in range · idle';
  }
  return spec.short;
}
function updateHoverCard() {
  const b = hoverId !== null && hoverId !== selectedId && !relocation && !placement && !down.size && pointer.type !== 'touch' ?
    state.buildings.find(item => item.id === hoverId) : null;
  if (!b || rubenHovered) { hoverCard.hidden = true; hoverShown = null; return; }
  if (hoverShown !== b.id) { hoverShown = b.id; hoverSince = currentTime; hoverCard.hidden = true; }
  if (currentTime - hoverSince < .28) return;
  if (hoverCard.hidden || currentTime - hoverWritten > .25) {
    hoverWritten = currentTime;
    const spec = MACHINES[b.type], page = libraryEntry(b.type);
    hoverCard.innerHTML = '<strong>' + machineName(b) + '</strong><span>' + (page ? page.short : spec.short || spec.description) +
      '</span><small>' + machineNow(b) + ' · ' + machineStage(b).toUpperCase() + '</small>';
    hoverCard.hidden = false;
  }
  hoverCard.style.left = clamp(pointer.x + 18, 8, width - 262) + 'px';
  hoverCard.style.top = clamp(pointer.y + 22, 76, height - 120) + 'px';
}

/* Scientific discoveries: the collection panel and the notice. */
/* Small original instrument drawings, built once for both renderers. Everything
   is local to the SVG so a notice and its card can be on screen together.
   The two plain fusion marks are separate from the undiscovered pictures. */
const DISCOVERY_PLATES = (() => {
  const ink = '#273f50', steel = '#7191a1', pale = '#c5d9de', white = '#f9fffc';
  const copper = '#d87237', gold = '#ffbd44', teal = '#159c9d', mint = '#75ead0';
  const blue = '#246bc1', ice = '#74d6ff', purple = '#8357c6', pink = '#f979ae', red = '#dd4644';
  const path = (d, fill = 'none', stroke = ink, width = 1.6) =>
    '<path d="' + d + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + width + '"/>';
  const line = (d, colour, width) => path(d, 'none', colour, width);
  const oval = (x, y, rx, ry, fill, stroke = 'none', width = 1.6) =>
    '<ellipse cx="' + x + '" cy="' + y + '" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + width + '"/>';
  const dot = (x, y, r, fill, stroke, w) => oval(x, y, r, r, fill, stroke, w);
  const group = (transform, shapes) => '<g transform="' + transform + '">' + shapes + '</g>';
  const around = (n, draw) => Array.from({length: n}, (_, i) => draw(i)).join('');
  const ray = (n, shapes, x = 56, y = 42) => around(n, i => group('rotate(' + 360 * i / n + ' ' + x + ' ' + y + ')', shapes));
  const ball = (x, y, r, shade, light) => dot(x, y, r, shade, ink, 1.4) +
    dot(x - r * .14, y - r * .2, r * .73, light) + dot(x - r * .36, y - r * .45, r * .24, white);
  const spark = (x, y, r, colour) => group('translate(' + x + ' ' + y + ') scale(' + r / 6 + ')',
    path('M0 -7 Q1 -1 5 0 Q1 1 0 7 Q-1 1 -5 0 Q-1 -1 0 -7Z', colour, 'none'));
  const shadow = oval(56, 76, 33, 5, '#193b4b19') + oval(56, 75, 24, 3, '#14394624');
  const frame = (x, y, w, h, colour, side) => group('translate(' + x + ' ' + y + ')',
    path('M0 0l6 -4h' + w + 'v' + h + 'l-6 4z', side) +
    path('M0 0h' + w + 'l6 -4h-' + w + 'z', white) + path('M0 0h' + w + 'v' + h + 'H0z', colour));
  const vessel = (x, y, r, h, colour, cap) => group('translate(' + x + ' ' + y + ')',
    path('M-' + r + ' 0v' + h + 'a' + r + ' 5 0 0 0 ' + 2*r + ' 0V0Z', colour) +
    line('M' + (4-r) + ' 2v' + (h-1), '#ffffff8c', 2.5) +
    line('M' + (r-3) + ' 2v' + (h-1), '#132e4840', 3) + oval(0, 0, r, 5, cap, ink));
  const dial = (x, y, face, turn) => group('translate(' + x + ' ' + y + ')',
    dot(0, 0, 20, steel, ink) + dot(0, -1, 17.5, white, ink) +
    line('M-13 2A13 13 0 0 1 13 2', face, 4) +
    around(7, i => group('rotate(' + (i * 30 - 90) + ')', line('M0 -15v3', ink, 1.4))) +
    group('rotate(' + turn + ')', path('M-2 3L0 -13 2 3Z', red, red, 1)) +
    dot(0, 0, 3, ink) + line('M-6 9h12', steel, 2));
  const gear = (x, y, scale, tint) => group('translate(' + x + ' ' + y + ') scale(' + scale + ')',
    ray(10, path('M-4 -18L-3 -25H3L4 -18', tint), 0, 0) + dot(0, 0, 20, tint, ink) +
    dot(0, 0, 14, pale, ink) + ray(5, dot(0, -10, 2.5, ink), 0, 0) + ball(0, 0, 6, steel, white));
  const centre = ball(56, 42, 12, copper, gold);
  const coil = (x, y, angle) => group('translate(' + x + ' ' + y + ') rotate(' + angle + ')',
    vessel(0, -12, 12, 24, ink, pale) + around(4, i =>
      line('M-13 ' + (i * 5-7) + 'q13 7 26 0', copper, 4) + line('M-11 ' + (i * 5-8) + 'q5 3 12 3', gold, 1.6)) +
    oval(0, -12, 7, 2.6, ink) + oval(0, -12, 4, 1.5, ice));
  return {
    atom: shadow + around(3, i => group('rotate(' + (60*i+16) + ' 56 41)',
      oval(56, 41, 37, 14, 'none', ink, 3.5) + oval(56, 41, 37, 14, 'none', mint, 1.45) +
      ball(i === 1 ? 19 : 93, 41, 4.6, blue, ice))) + centre + spark(88, 14, 5, copper),
    wire: shadow + line('M12 63C28 86 25 3 64 29S84 59 99 42', ink, 13) +
      line('M12 63C28 86 25 3 64 29S84 59 99 42', teal, 9) +
      line('M13 61C26 76 28 3 64 27S84 56 98 40', mint, 2) +
      group('rotate(51 55 41)',coil(56, 42, 0)) +
      line('M9 60l8 5M94 49l9 -9', ink, 10) + line('M9 60l8 5M94 49l9 -9', gold, 6) +
      spark(83, 19, 8, blue) + spark(92, 25, 4, teal),
    cell: shadow + frame(33, 18, 48, 50, pale, steel) + frame(39, 11, 9, 6, steel, ink) +
      frame(62, 11, 9, 6, copper, ink) + frame(27, 26, 47, 47, white, steel) +
      path('M33 32h35v35H33z', ink) + around(4, i => path('M37 ' + (36+7*i) + 'h27v5H37z', i ? '#b2dc59' : mint, 'none')) +
      path('M61 28L47 50h8l-3 14 16 -23h-9z', gold),
    neutron: shadow + line('M11 42H52M58 41L88 19M58 42L90 61M57 45L55 68', ink, 3) +
      line('M12 37H29M12 47H22M72 44L91 54M71 25L82 17', teal, 2) +
      ball(18, 42, 5, teal, mint) + ball(45, 34, 9, blue, ice) + ball(58, 31, 8, steel, pale) +
      ball(47, 50, 9, teal, mint) + ball(63, 46, 10, blue, ice) + ball(53, 40, 8, copper, gold) +
      ball(87, 19, 6, teal, mint) + ball(91, 61, 6, teal, mint) + ball(55, 68, 5, teal, mint) + spark(73, 34, 7, copper),
    thermo: shadow + frame(36, 15, 37, 55, pale, steel) + path('M43 20H67V64H43z', ink) +
      line('M50 44H61', mint, 4) + around(6, i => line('M58 ' + (25+i*6) + 'h' + (i%2 ? 4 : 7), white, 1.6)) +
      path('M30 50V20a6 6 0 1 1 12 0v30a13 13 0 1 1 -12 0Z', white) +
      line('M36 59V33', red, 5) + ball(36, 61, 8, red, '#ff9660') +
      path('M78 25h11v29H78z', teal) + line('M80 33h7M80 40h7M80 47h7', white, 2),
    dial: shadow + frame(24, 25, 57, 44, steel, ink) +
      frame(30, 18, 10, 6, gold, copper) + frame(62, 18, 9, 6, pale, ink) +
      dial(47, 45, '#8ad392', 31) + ball(74, 35, 4, teal, mint) +
      line('M71 47h6M71 53h6M71 59h6', ink, 2) + spark(83, 14, 6, copper),
    isotope: shadow + vessel(68, 26, 16, 37, blue, ice) + vessel(68, 18, 17, 9, steel, white) +
      vessel(39, 34, 17, 34, teal, mint) + vessel(39, 24, 18, 10, steel, white) +
      oval(39, 24, 10, 2.5, mint, teal) + oval(68, 18, 10, 2.5, ice, blue) +
      line('M24 49q15 7 30 0M58 43q12 3 24 -3', white, 9) +
      line('M30 51l2 1M37 53h2M45 52h2M61 44h7M75 43h2', ink, 3) + spark(90, 36, 6, blue),
    flake: shadow + coil(55, 58, 0) + dot(55, 32, 22, '#d8f6ff', blue) +
      ray(6, line('M55 31V6M47 12l8 8 8 -8', ink, 5) + line('M55 31V6M47 12l8 8 8 -8', ice, 2.5),55,32) +
      ball(55, 32, 7, blue, ice) + spark(20, 42, 6, blue) + spark(87, 26, 8, teal),
    gear: shadow + frame(23, 55, 65, 13, pale, steel) +
      around(6, i => dot(30+i*10, 61, 3, steel, ink, 1)) +
      gear(40, 37, 1.03, blue) + gear(77, 26, .63, gold) + gear(75, 51, .54, teal),
    pair: shadow + frame(14, 23, 17, 42, pale, steel) + frame(77, 23, 17, 42, pale, steel) +
      line('M20 32v24M89 32v24', ink, 7) + line('M20 33v22M89 33v22', mint, 3.3) +
      line('M32 42C43 -10 66 94 79 42M32 42C43 94 66 -10 79 42', ink, 5) +
      line('M32 42C43 -10 66 94 79 42', pink, 2.8) + line('M32 42C43 94 66 -10 79 42', ice, 2.8) +
      ball(33, 42, 7, purple, pink) + ball(78, 42, 7, purple, pink) + spark(56, 42, 6, white),
    cycle: shadow + ray(2, path('M24 48A33 33 0 0 1 82 21l5 -5 2 20 -20 -3 6 -6A23 23 0 0 0 34 48Z', teal)) +
      path('M55 62C27 54 57 38 51 24C61 27 64 38 62 42L69 35Q82 56 55 62Z', copper) +
      path('M55 60Q43 54 58 40Q58 47 63 50Q62 59 55 60Z', gold, 'none') + spark(91, 51, 6, purple),
    lattice: shadow + line('M26 28L56 12 86 28V58L56 74 26 58ZM56 12V44M26 58L56 44 86 58', ink, 4) +
      line('M26 28L56 44 86 28M56 44V74', purple, 5) +
      [[56,12],[26,28],[86,28],[26,58],[86,58],[56,74],[56,44]].map(([x,y],i) =>
        ball(x, y, i===6?10:7, i%2 ? teal : purple, i%2 ? mint : '#c8a1fc')).join('') + spark(71, 14, 5, copper),
    track: shadow + frame(21, 16, 64, 55, ink, copper) + path('M26 21H80V65H26Z', '#163c54', gold) +
      around(4, i => line('M27 '+(29+i*10)+'h52M'+(36+i*12)+' 22v41', '#386078', 1)) +
      line('M29 61Q45 50 46 39C48 17 77 24 68 37S52 25 63 32M46 39Q76 37 74 60M46 39Q31 36 32 25', mint, 2.4) +
      line('M30 61L76 25', pink, 1.5) + spark(46, 39, 9, gold) + spark(78, 21, 6, white) +
      around(4, i=>dot(33+i*13,68,1.6,gold)),
    balance: shadow + frame(19, 53, 66, 16, pale, steel) +
      line('M29 47V21H75V47', ink, 8) + line('M29 47V21H53', ice, 4) + line('M53 21H75V47', '#ff8956', 4) +
      dial(52, 37, gold, 0) + ball(28, 50, 7, blue, ice) + ball(77, 50, 7, copper, gold) +
      line('M38 61H67', ink, 5) + line('M42 61H63', mint, 2) + spark(89, 27, 6, copper),
    star: shadow + path('M18 54L54 43 92 54V69L55 77 18 69Z', steel) +
      path('M18 54Q36 46 55 57Q69 47 92 54V65Q73 59 55 72Q39 61 18 65Z', white) +
      line('M55 57v14M23 58q14 -4 25 2M84 58q-12 -2 -21 3', steel, 1.4) +
      path('M55 6L62 25 82 27 67 39 70 56 55 47 40 56 43 39 28 27 48 25Z', gold) +
      path('M55 6V34L28 27 48 25ZM55 34L70 56 67 39 82 27Z', '#ffedaa', 'none') +
      ball(55, 34, 6, copper, white) + spark(26, 16, 6, teal) + spark(85, 40, 7, copper),
    surplus: shadow + vessel(56, 64, 28, 7, steel, white) + oval(56, 64, 22, 4, ink) +
      ray(10, line('M56 8v5', copper, 2.4),56,36) + dot(56, 37, 24, ink, ink) +
      dot(56, 37, 21, '#593257', gold, 2) + dot(56, 37, 16, red) + dot(56, 37, 12, gold) +
      path('M60 16L43 39H54L50 58 72 33H60Z', white, ink, 1.4) +
      line('M27 42H19V56L30 63M85 42H93V56L82 63', ink, 4) + spark(87, 15, 8, red),
    loop: shadow + frame(30, 57, 47, 14, steel, ink) + line('M41 63h24', mint, 3) +
      line('M55 40C36 8 15 20 15 39S34 73 55 40 96 9 96 39 75 71 55 40', ink, 13) +
      line('M55 40C36 8 15 20 15 39S34 73 55 40 96 9 96 39 75 71 55 40', red, 9) +
      line('M55 40C36 8 15 20 15 39S34 73 55 40 96 9 96 39 75 71 55 40', gold, 3) +
      line('M46 51L64 29', ink, 13) + line('M46 51L64 29', ice, 8) +
      ball(29, 21, 6, teal, mint) + ball(82, 58, 6, purple, pink) + spark(57, 39, 7, white),
    unknown: shadow + dot(56, 42, 32, '#293854', ink) + dot(56, 42, 27, '#352b50', pink) +
      ray(8, path('M51 8l5 -5 5 5 -1 9 -4 4 -4 -4Z', gold) + line('M56 9v5', red, 2)) +
      ray(3, oval(56,42,22,10,'none',mint,2)) + dot(56,42,12,purple,white) +
      spark(56,42,10,white) + ball(39,31,4,red,gold) + ball(73,51,4,red,gold) + spark(96,19,6,red)
  };
})();
function discoveryIcon(key, milestone = false) {
  if (milestone) return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' +
    (key === 'loop' ? '<path d="M8 8.5a4 4 0 1 0 0 7c2.5 0 5.5-7 8-7a4 4 0 1 1 0 7c-2.5 0-5.5-7-8-7z"/>' :
      '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="9"/>') + '</svg>';
  return '<svg viewBox="0 0 112 88" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    DISCOVERY_PLATES[key] + '</svg>';
}
const discoveryDate = at => new Date(at).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
let discoveryFilter = 'all';
function updateDiscoveryButton() {
  const {found, total} = discoveryProgress(game.discoveries);
  setText('discovery-count', found + '/' + total);
}
function openDiscoveries(target = '') {
  cancelRelocation();
  if (!target && !discoveryMenu.hidden) { closeAll(); return; }
  if (target) discoveryFilter = DISCOVERIES[target]?.rarity || 'all';
  cancelPlacement(); closeAll(discoveryMenu); discoveryMenu.hidden = false;
  renderDiscoveries(); sound('ui');
  if (target) {
    const selector = target.startsWith('milestone:') ? '.milestone-heading' : '[data-discovery="' + target + '"]';
    const card = discoveryMenu.querySelector(selector);
    if (card) {
      card.dataset.revealed = 'true';
      card.scrollIntoView({block: 'center'});
    }
  }
}
function discoveryCard(id) {
  const item = DISCOVERIES[id], rarity = RARITIES[item.rarity], found = game.discoveries[id];
  const number = String(DISCOVERY_IDS.indexOf(id) + 1).padStart(2, '0');
  const rank = RARITY_ORDER.indexOf(item.rarity) + 1;
  const identity = found ? ' data-discovery="' + id + '"' : '';
  return '<div class="discovery-card ' + (found ? 'found' : 'unknown') + '"' + identity + ' style="--rarity:' + rarity.colour + '">' +
    '<div class="discovery-plate" aria-hidden="true"><span>' + number + '</span>' +
    (found ? discoveryIcon(item.icon) : '<b class="discovery-lock"></b>') +
    '<span class="discovery-rank">' + '<i></i>'.repeat(rank) + '</span></div>' +
    '<div class="discovery-title"><strong>' + (found ? item.name : '???') + '</strong><small>' + rarity.name.toUpperCase() + '</small></div>' +
    '<p>' + (found ? item.text : 'Not yet discovered.') + '</p>' +
    (found ? '<b class="discovery-bonus">' + discoveryBonusText(id) + '</b>' : '') +
    '<div class="discovery-tags"><span class="keep-tag' + (discoveryPermanent(id) ? ' permanent" title="Survives Scientific Legacy">PERMANENT' :
      '" title="Resets with Scientific Legacy">TEMPORARY') + '</span>' + (found ? '<span class="active-tag">BONUS ACTIVE</span>' : '') + '</div>' +
    (found ? '<small class="discovery-date">Discovered ' + discoveryDate(found.at) + '</small>' : '') + '</div>';
}
function renderDiscoveries() {
  if (discoveryMenu.hidden) return;
  const {found, total} = discoveryProgress(game.discoveries);
  const filters = ['all', ...RARITY_ORDER].map(key => {
    const ids = DISCOVERY_IDS.filter(id => key === 'all' || DISCOVERIES[id].rarity === key);
    const have = ids.filter(id => game.discoveries[id]).length;
    return '<button class="rarity-chip' + (discoveryFilter === key ? ' active' : '') + '" data-action="filter-' + key + '" aria-pressed="' + (discoveryFilter === key) + '"' +
      (key === 'all' ? '' : ' style="--rarity:' + RARITIES[key].colour + '"') + '>' +
      (key === 'all' ? 'ALL' : RARITIES[key].name.toUpperCase()) + ' ' + have + '/' + ids.length + '</button>';
  }).join('');
  const shown = DISCOVERY_IDS.filter(id => discoveryFilter === 'all' || DISCOVERIES[id].rarity === discoveryFilter);
  discoveryMenu.innerHTML = heading('Scientific discoveries', RARITIES.epic.colour) + '<div class="panel-body">' +
    '<div class="tech-header"><h2>Discoveries</h2><span>DISCOVERIES: ' + found + ' / ' + total + '</span></div>' +
    '<p>Split atoms by hand, run reactors or finish research for a chance to make a discovery. ' +
    (Object.values(game.worlds).some(floor => labCount(floor)) ? 'Extraordinary experiments can also reveal one. ' : '') +
    'Bonuses apply immediately.</p>' +
    '<p class="keep-legend"><span class="keep-tag">TEMPORARY</span> Resets with Scientific Legacy' + (legacyKnown() ? '' : ', a fresh start for a lasting bonus that opens later') +
    '. <span class="keep-tag permanent">PERMANENT</span> Survives Scientific Legacy.</p>' +
    '<div class="rarity-filter">' + filters + '</div><div class="discovery-grid">' + shown.map(discoveryCard).join('') + '</div>' + milestoneStrip() + '</div>';
}
/* Fusion milestones (2.7), under the discoveries once fusion research has begun or one is reached. */
function milestoneStrip() {
  const first = game.network.first;
  const teleport = first || done(state, 'quantumTransport') ? '<h2 class="milestone-heading">Teleportation</h2><div class="tok-milestones"><div class="tok-milestone' +
    (first ? ' reached' : '') + '"><span>First teleportation<small>' + (first ? 'From ' + siteName(first.from) + ' to ' + siteName(first.to) +
    '. Kept for good, through Scientific Legacy.' : 'Travel by the transport network for the first time. Kept for good, through Scientific Legacy.') +
    '</small></span><b>' + (first ? 'Reached ' + discoveryDate(first.at) : 'Not yet') + '</b></div></div>' : '';
  return fusionStrip() + teleport;
}
function fusionStrip() {
  if (!done(state, 'plasma') && !Object.values(game.milestones).some(Boolean)) return '';
  return '<h2 class="milestone-heading">Fusion milestones</h2><div class="tok-milestones">' + Object.entries(FUSION_MILESTONES).map(([key, m]) =>
    '<div class="tok-milestone' + (game.milestones[key] ? ' reached' : '') + '"><span>' + m.name + '<small>' + m.text + '</small></span><b>' +
    (game.milestones[key] ? 'Reached ' + discoveryDate(game.milestones[key].at) : 'Not yet') + '</b></div>').join('') + '</div>';
}
/* The notice: one at a time, small, at the bottom right, in the rarity's
   colour. Several found together wait their turn. */
const discoveryQueue = [];
let discoveryShowing = null, discoveryTimer = null;
// A different plant has a different collection. Changing floors keeps it.
function clearDiscoveryNotices() {
  clearTimeout(discoveryTimer);
  discoveryTimer = discoveryShowing = null;
  discoveryQueue.length = 0;
  discoveryFilter = 'all';
  discoveryMenu.replaceChildren();
  const note = $('discovery-note');
  note.hidden = true;
  note.replaceChildren();
}
function discoveryFound(id, floor) {
  discoveryQueue.push(id);
  updateVentureReward();
  updateDiscoveryButton();
  renderDiscoveries();
  saveGame();
  if (!discoveryShowing) showNextDiscovery();
}
function showNextDiscovery() {
  const id = discoveryQueue.shift(), note = $('discovery-note');
  discoveryShowing = id || null;
  if (!id) { discoveryTimer = null; note.hidden = true; return; }
  // A fusion milestone (2.7) uses the same notice, in the tokamak's violet.
  const milestone = id.startsWith('milestone:') ? id.slice(10) : '';
  const words = milestone ? {heading: 'FUSION MILESTONE', name: FUSION_MILESTONES[milestone].name, rarity: 'SCIENTIFIC FIRST', colour: MACHINES.tokamak.color,
    line: FUSION_MILESTONES[milestone].text + ' ' + FUSION_MILESTONES[milestone].reward, keep: 'Kept for good, through Scientific Legacy.'} : discoveryNotice(id);
  note.style.setProperty('--rarity', words.colour);
  note.classList.toggle('milestone', !!milestone);
  note.innerHTML = '<span class="discovery-icon">' + discoveryIcon(milestone ? (milestone === 'sustained' ? 'loop' : 'surplus') : DISCOVERIES[id].icon, !!milestone) + '</span><div><small>' + words.heading +
    '</small><strong>' + words.name + '</strong><b>' + words.rarity + '</b><span>' + words.line + '</span>' +
    // Scientific Legacy goes unnamed until the player has met it (2.9.2).
    (milestone || legacyKnown() ? '<em>' + words.keep + '</em>' : '') + '</div>';
  note.hidden = false;
  note.classList.remove('arrive'); void note.offsetWidth; note.classList.add('arrive');
  sound(milestone ? 'research' : 'discover');
  discoveryTimer = setTimeout(showNextDiscovery, milestone ? 8000 : 5600);
}
$('discovery-button').addEventListener('click', () => openDiscoveries());
$('discovery-note').addEventListener('click', () => {
  // Clear the view of the new card. Keep the timer for any queued finds.
  if (!discoveryShowing || $('discovery-note').hidden) return;
  $('discovery-note').hidden = true;
  openDiscoveries(discoveryShowing);
});

/* Fusion reactors (2.7, 2.8): one control panel for the experimental
   tokamak and the commercial fusion reactor. */
const TOKAMAK_STATES = {offline: 'Offline', starting: 'Starting', stable: 'Stable', unstable: 'Unstable', shutdown: 'Shutdown'};
const SHUTDOWN_REASONS = {
  operator: 'Shut down by the operator.',
  ignition: 'The plasma never reached ignition: heating must be above ' + Math.round(TOKAMAK.ignition * 100) + '% to start.',
  cold: 'The plasma fell below ignition temperature and went out. Keep heating above ' + Math.round(TOKAMAK.ignition * 100) + '%.',
  unstable: 'The plasma was too unstable for too long and was released safely. Raise confinement or lower heating before restarting.',
  electricity: 'Not enough electricity in this floor\'s storage to heat and hold the plasma, so it was released safely.',
  'fuel-deuterium': 'The plasma shut down safely when deuterium ran out.',
  'fuel-tritium': 'The plasma shut down safely when tritium ran out.'
};
const pct = fraction => Math.round(fraction * 100) + '%';
const signedPower = rate => (rate < 0 ? '−' : '+') + powerText(Math.abs(rate));
const gramsText = g => (g >= 100 ? amount(g, 0) : g >= 10 ? amount(g, 1) : amount(g, 2)) + ' g';
const forecast = {};
function tokamakStatusText(b) {
  return TOKAMAK_STATES[tokamakState(b)];
}
/* Why the plasma is not stable, in words, or ''. */
function tokamakProblem(b) {
  const t = plasmaSpec(b), s = tokamakState(b);
  if (s === 'starting') return b.heating < t.ignition ? 'Heating is below the ' + pct(t.ignition) + ' needed to ignite the plasma. Raise it, or the start is abandoned.' :
    (b.supply ?? 1) < .999 ? 'Short of electricity: the plasma is heating slowly.' :
    'Heating the plasma towards ' + pct(b.heating) + '. Fusion begins past ' + pct(t.ignition) + '.';
  if (s !== 'unstable') return '';
  if ((b.supply ?? 1) < .999) return 'Short of electricity: heating and magnets are getting ' + pct(b.supply) + ' of what they need. Lower the settings or store more.';
  if (b.fuelShare < .999) return 'Running out of fuel: output is falling with it.';
  if (b.plasma < t.ignition) return 'The plasma is below ignition and not fusing. Raise heating above ' + pct(t.ignition) + '.';
  const need = confinementNeed(Math.max(b.plasma, b.heating), t) / confinementFactor(b);
  if (effectiveConfinement(b) < confinementNeed(b.plasma, t)) return 'Confinement is too weak for this heating: about ' +
    pct(Math.min(1, Math.ceil(need / t.step) * t.step)) + ' would hold it. Raise confinement or lower heating.';
  return 'The plasma is settling.';
}
/* Shared wording for the reactor panel and the two Materials cards. */
function fuelDeliveryText(key, f) {
  const name = FUELS[key].name;
  const next = f.nextBatch == null ? 'No batch is on the way.' :
    'Next batch in about ' + formatTime(Math.ceil(f.nextBatch)) + ' at current power.';
  return (f.stock ? name + ' may run out in ' + formatTime(Math.ceil(f.runsOut)) + ' at this burn.' : name + ' tank empty.') + ' ' + next;
}
function tokamakPanel(b) {
  const t = plasmaSpec(b);
  const slider = (id, label, value) => '<label class="power-control"><span class="section-label">' + label + ' · <b id="' + id + '-value"></b></span>' +
    '<input id="' + id + '" type="range" min="0" max="100" step="' + t.step * 100 + '" value="' + Math.round(value * 100) + '" aria-label="' + label.toLowerCase() + '"></label>';
  return stats([['STATUS', 'tok-status', 'Offline'], ['PLASMA', 'tok-plasma', '0%'], ['STABILITY', 'tok-stability', '0%']]) +
    '<span class="section-label">PLASMA STABILITY</span><div class="heat-meter plasma-meter" aria-hidden="true"><i id="tok-stability-bar"></i>' +
    '<b style="left:' + t.disruptBelow * 100 + '%"></b><b style="left:' + t.stableAt * 100 + '%"></b></div>' +
    '<div class="inline-status" id="tok-note" aria-live="polite"></div>' +
    '<div class="settings-row iso-controls">' + action('Start plasma', 'tok-start', {id: 'tok-start'}) +
    action('Shut down', 'tok-stop', {id: 'tok-stop', type: 'alt'}) + '</div>' +
    '<span class="section-label">ELECTRICITY</span>' +
    stats([['GROSS OUTPUT', 'tok-gross', '0 W'], ['TOTAL INPUT', 'tok-input', '0 W'], ['NET OUTPUT', 'tok-net', '0 W']]) +
    stats([['HEATING', 'tok-heat-draw', '0 W'], ['MAGNETS', 'tok-magnet-draw', '0 W'], ['AUXILIARY', 'tok-aux-draw', '0 W']]) +
    '<div class="inline-status" id="tok-fuel-cost"></div>' +
    slider('tok-heating', 'PLASMA HEATING', b.heating) + '<div class="power-scale"><span>0%</span><span style="left:' + t.ignition * 100 + '%">IGNITION</span><span>100%</span></div>' +
    slider('tok-confinement', 'MAGNETIC CONFINEMENT', b.confinement) + '<div class="power-scale"><span>0%</span><span></span><span>100%</span></div>' +
    '<p class="mode-text" id="tok-forecast"></p>' +
    '<span class="section-label">FUSION FUEL</span>' +
    stats([['DEUTERIUM', 'tok-d', '0 g'], ['TRITIUM', 'tok-t', '0 g'], ['TIME LEFT', 'tok-time', 'None']]) +
    '<div class="inline-status" id="tok-burn"></div>' +
    '<span class="section-label">' + (t.priorities ? 'COMMERCIAL PLASMA CONTROLLER' : 'PLASMA CONTROLLER') + '</span><div id="tok-control-box"></div>' +
    (isTokamak(b) ? '<div id="tok-experiment-box"></div>' : '') + '<div id="tok-upgrade-box"></div><div id="tok-milestone-box"></div>';
}
/* What a line's finished levels do, as "+1.5% stability". */
function experimentResultText(key, level) {
  const x = FUSION_EXPERIMENTS[key], change = (x.per ** level - 1) * 100;
  return (change > 0 ? '+' : '−') + Math.abs(change).toFixed(1) + '% ' + {stability: 'plasma stability', magnetDraw: 'magnet draw', fuel: 'fuel burnt'}[x.field];
}
/* Fusion experiments (2.8.1), on the experimental tokamak only. The rows
   are rebuilt when the line or a level changes; the bar and the note are
   set every tick. */
function updateFusionExperiments(b) {
  const box = $('tok-experiment-box');
  if (!box) return;
  const ex = game.fusionExperiments, open = fusionExperimentsOpen(state);
  const signature = open + (ex.line || '') + FUSION_EXPERIMENT_KEYS.map(key => ex.levels[key]).join('');
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    box.innerHTML = '<span class="section-label">FUSION EXPERIMENTS</span>' + (!open ?
      '<p class="mode-text">Opens with the ' + FUSION_MILESTONES.positive.name + ' milestone. A stable plasma then gathers data on its own, using only this tokamak\'s electricity and fuel, ' +
        'for small results that every fusion reactor in the plant keeps for the rest of this run.</p>' :
      FUSION_EXPERIMENT_KEYS.map(key => {
        const x = FUSION_EXPERIMENTS[key], level = ex.levels[key], complete = level >= FUSION_EXPERIMENT_LEVELS, running = ex.line === key;
        return '<div class="fitting">' + (complete || running ?
          '<p><b>' + x.name + (complete ? ' complete.' : ' running, level ' + (level + 1) + ' of ' + FUSION_EXPERIMENT_LEVELS + '.') + '</b> ' + x.effect + '</p>' :
          action('Run ' + x.name.toLowerCase(), 'tok-exp-' + key, {full: true, right: 'Level ' + (level + 1) + ' of ' + FUSION_EXPERIMENT_LEVELS}) +
          '<p class="fitting-note">' + x.effect + '</p>') +
          (level ? '<p class="fitting-note">So far: ' + experimentResultText(key, level) + '.</p>' : '') + '</div>';
      }).join('') + (ex.line ? '<div class="storage-meter"><i id="tok-exp-progress"></i></div>' : '') + '<div class="inline-status" id="tok-exp-note"></div>');
  }
  if (!open) return;
  if (ex.line) setWidth('tok-exp-progress', ex.progress[ex.line] / FUSION_EXPERIMENT_WORK * 100);
  const stable = tokamakState(b) === 'stable';
  const grams = ex.line ? (FUSION_EXPERIMENT_WORK - ex.progress[ex.line]) * TOKAMAK.fuel.tritium * upgradeEffect(b, 'fuel') / 3600 : 0;
  setText('tok-exp-note', !nextFusionExperiment(ex) ? 'Programme complete: every result is in, kept for this run. The tokamak can be shut down.' :
    !ex.line ? 'Choose a line. After each level it goes on by itself, and when a line is finished the least advanced one follows.' :
    stable ? 'Gathering data: the plasma is stable. Next level in about ' + Math.max(1, Math.ceil(fusionExperimentSeconds(state, b.burn) / 60)) + ' min, using about ' +
      gramsText(grams) + ' of tritium. A hotter plasma is quicker, for more electricity.' :
    tokamakLive(b) ? 'Paused: the plasma must be stable for the data to count.' :
    'Paused: start the plasma. The experimental tokamak\'s controller never restarts it by itself.');
}
/* netPositiveAdvice scans every setting, so it is worked out again only
   when something it depends on changes. */
let netAdviceKey = '', netAdviceText = '';
function netAdvice(b) {
  const key = b.id + state.world + JSON.stringify(b.mods) + technologyFactor(state, 'output') + JSON.stringify(game.fusionExperiments.levels);
  if (key !== netAdviceKey) { netAdviceKey = key; netAdviceText = netPositiveAdvice(state, b); }
  return netAdviceText ? ' ' + netAdviceText : '';
}
function updateTokamakPanel(b) {
  const t = plasmaSpec(b), s = tokamakState(b), live = tokamakLive(b);
  setText('tok-status', TOKAMAK_STATES[s]);
  setText('tok-plasma', pct(b.plasma));
  setText('tok-stability', live ? pct(b.stability) : '0%');
  const bar = $('tok-stability-bar');
  bar.style.width = (live ? b.stability : 0) * 100 + '%';
  bar.className = s;
  const input = tokamakInput(b), net = tokamakNet(b);
  setText('tok-gross', powerText(b.gross));
  setText('tok-input', powerText(input));
  setText('tok-net', live ? signedPower(net) : powerText(0));
  $('tok-net').className = live && net > 0 ? 'positive' : live && net < 0 ? 'negative' : '';
  setText('tok-heat-draw', powerText(tokamakHeatingDraw(b)));
  setText('tok-magnet-draw', powerText(tokamakMagnetDraw(b)));
  setText('tok-aux-draw', powerText(tokamakAuxiliaryDraw(b)));
  setText('tok-heating-value', pct(b.heating) + (t.priorities && b.auto ? ' · AUTOMATIC' : ''));
  setText('tok-confinement-value', pct(b.confinement) + (b.controller && b.auto ? ' · AUTOMATIC' : ''));
  for (const key of ['heating', 'confinement']) {
    const slider = $('tok-' + key);
    if (slider && document.activeElement !== slider && Number(slider.value) !== Math.round(b[key] * 100)) slider.value = Math.round(b[key] * 100);
  }
  tokamakForecast(state, b, forecast);
  setText('tok-forecast', forecast.burn <= 0 ? 'At this heating the plasma cannot ignite: it needs more than ' + pct(t.ignition) + '.' :
    'With full electricity these settings settle at ' + pct(forecast.stability) + ' stability: ' + powerText(forecast.gross) + ' gross, ' +
    powerText(forecast.input) + ' in, ' + signedPower(forecast.net) + ' net.' + (forecast.stability < t.stableAt ? ' Not stable: confinement is too weak for this heating.' : '') +
    (isTokamak(b) && !game.milestones.positive ? netAdvice(b) : ''));
  const blocker = tokamakStartBlocker(state, b);
  setText('tok-note', s === 'offline' ? (blocker ? blocker + '.' : 'Set heating above ' + pct(t.ignition) + ' and enough confinement to hold it, then start the plasma.') :
    s === 'shutdown' ? (SHUTDOWN_REASONS[b.reason] || 'Shut down.') + ' ' + (blocker ? blocker + '.' : 'Ready for manual restart.') :
    s === 'stable' ? 'Plasma confined and burning.' : tokamakProblem(b));
  const missing = live ? null : missingTokamakFuel(state);
  const st = live || missing ? fuelStats(game) : null;
  const first = live ? st.firstShortage : missing;
  const fuel = first && st.fuels[first];
  const warn = !!fuel && (!!missing || fuel.gap || fuel.nextBatch == null);
  $('tok-delivery').hidden = !warn;
  if (warn) {
    $('tok-delivery').dataset.fuel = first;
    setText('tok-delivery-text', fuelDeliveryText(first, fuel));
  } else setText('tok-delivery-text', '');
  $('tok-start').hidden = live;
  $('tok-start').disabled = !!blocker;
  $('tok-start').firstElementChild.textContent = b.status === 'shutdown' ? 'Restart plasma' : 'Start plasma';
  $('tok-stop').disabled = !live;
  setText('tok-d', gramsText(state.fuel.deuterium));
  setText('tok-t', gramsText(state.fuel.tritium));
  // At the burn it has now, or, offline, at the one these settings would give.
  const burn = live ? b.burn : burnRate(b.heating, t), plasma = live ? b.plasma : b.heating, hours = tokamakFuelHours(state, b, burn, plasma);
  // The fuel's cost on its own line (beta): the net above is electricity,
  // which can be green while its fuel costs more than that electricity earns.
  const fuelCost = burn > 0 ? tokamakFuelCost(state, b, burn, plasma) : 0;
  setText('tok-fuel-cost', fuelCost > 0 ? 'Fuel costs about ' + money(fuelCost, 0) + ' an hour to make' + (live ? '' : ' at this heating') +
    ' (Flux per batch plus its electricity at this floor\'s price).' + (live ? ' The net electricity is worth about ' + money(Math.max(0, net) * ECONOMY.price.base * saleMultiplier(state) * 3600, 0) + ' an hour.' : '') :
    'No fuel is burning, so none is being paid for.');
  // Live, the time left is the plant's (2.8.2): every reactor's burn against
  // what the processors make, as MATERIALS shows it, not the stock alone.
  setText('tok-time', live ? (fuel ? formatTime(Math.ceil(fuel.runsOut)) : burn > 0 ? 'Kept up' : 'None burning') :
    !Number.isFinite(hours) ? 'None burning' : formatTime(Math.floor(hours * 3600)));
  setText('tok-burn', burn <= 0 ? (blocker && !live ? blocker + '.' : 'No fuel burns until the plasma passes ignition.') :
    (live ? 'Burning ' : 'Would burn ') + gramsText(tokamakFuelRate(b, 'deuterium', burn, plasma)) + ' of deuterium and ' + gramsText(tokamakFuelRate(b, 'tritium', burn, plasma)) +
    ' of tritium an hour' + (live ? '' : ' at this heating') + ', from the plant\'s fuel store.' +
    (live ? ' Repeating processors can supply ' + gramsText(st.fuels.deuterium.steady) + ' of deuterium and ' + gramsText(st.fuels.tritium.steady) + ' of tritium an hour.' +
      (fuel ? ' At this burn, ' + FUELS[first].name.toLowerCase() + ' is expected to run out first.' : '') : ''));
  updateTokamakControl(b);
  updateFusionExperiments(b);
  updateTokamakUpgrades(b);
  updateTokamakMilestones(b);
}
function updateTokamakControl(b) {
  const box = $('tok-control-box');
  if (!box) return;
  const t = plasmaSpec(b);
  if (t.priorities) { updateFusionControl(b, box, t); return; }
  const mode = b.controller ? (b.auto ? 'on' : 'off') : 'none';
  if (box.dataset.mode !== mode) {
    box.dataset.mode = mode;
    const c = TOKAMAK.controller;
    box.innerHTML = mode === 'none' ?
      action('Fit basic plasma controller', 'tok-controller', {full: true, id: 'tok-controller-buy', right: partsText(c.parts) + ' + ' + money(c.flux, 0)}) +
        '<div class="inline-status" id="tok-controller-note"></div>' :
      action(b.auto ? 'Disable plasma controller' : 'Enable plasma controller', 'tok-auto', {full: true, type: b.auto ? 'alt' : ''}) +
        '<div class="inline-status" id="tok-controller-note"></div>';
  }
  if (mode === 'none') {
    const blocker = plasmaControllerBlocker(state, b);
    $('tok-controller-buy').disabled = !!blocker;
    setText('tok-controller-note', (blocker ? blocker + '. ' : '') + 'Holds confinement a safe margin above what your heating needs, and eases heating off when electricity runs short. It does not look for the best output.');
    return;
  }
  setText('tok-controller-note', !b.auto ? 'Manual: you set both.' : !tokamakLive(b) ? 'Waiting: it never starts a plasma itself.' :
    (b.controlStatus || 'Holding the plasma') + '. Heating is your set point; moving confinement by hand switches it off.');
}
/* The commercial reactor's controller: automatic or manual, and a priority. */
function updateFusionControl(b, box, t) {
  const mode = b.auto ? 'on' : 'off';
  if (box.dataset.mode !== mode) {
    box.dataset.mode = mode;
    box.innerHTML = action(b.auto ? 'Switch to manual control' : 'Switch to automatic control', 'tok-auto', {full: true, type: b.auto ? 'alt' : ''}) +
      '<span class="section-label">OPERATING PRIORITY</span><div class="mode-switch" role="group" aria-label="Operating priority">' +
      Object.entries(t.priorities).map(([key, pr]) => '<button data-action="tok-priority-' + key + '" id="tok-priority-' + key + '">' + pr.name.toUpperCase() + '</button>').join('') +
      '</div><p class="mode-text" id="tok-priority-text"></p>' + stats([['AT THIS PRIORITY', 'tok-priority-net', ''], ['TRITIUM', 'tok-priority-fuel', ''], ['HEATING', 'tok-priority-heat', '']]) +
      '<div class="inline-status" id="tok-priority-cost"></div><div class="inline-status" id="tok-controller-note"></div>';
  }
  const pr = t.priorities[b.priority] || t.priorities.balanced;
  for (const key in t.priorities) {
    const button = $('tok-priority-' + key), on = key === b.priority;
    button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on));
  }
  setText('tok-priority-text', pr.text);
  // Where the priority settles with full electricity and fuel.
  tokamakForecast(state, b, forecast, pr.heating, controlConfinement(b, pr.heating, pr.margin));
  setText('tok-priority-net', signedPower(forecast.net) + ' net');
  setText('tok-priority-fuel', gramsText(forecast.tritium) + ' an hour');
  setText('tok-priority-heat', pct(pr.heating));
  // The priority texts speak of income once fuel is paid for, so both are shown (beta).
  setText('tok-priority-cost', 'At this priority its net electricity is worth about ' + money(Math.max(0, forecast.net) * ECONOMY.price.base * saleMultiplier(state) * 3600, 0) +
    ' an hour on ' + siteName(state.world) + ', and its fuel costs about ' + money(tokamakFuelCost(state, b, forecast.burn, forecast.plasma), 0) + ' an hour to make.');
  setText('tok-controller-note', !b.auto ? 'Manual: you set heating and confinement; the priority waits until automatic control is on again.' :
    b.status === 'shutdown' && b.reason === 'operator' ? 'Shut down by you: it stays off until you start it.' :
    b.status === 'shutdown' && AUTO_RESTART.includes(b.reason) ? 'Waiting to restart by itself once there is fuel and the floor can carry a start' +
      ((b.retries || 0) > 0 ? ', after a longer wait each time a restart fails' : '') + '.' :
    b.status === 'shutdown' ? 'Released for ' + (b.reason === 'unstable' ? 'instability' : 'a cold plasma') + ': it waits for you to start it again.' :
    !tokamakLive(b) ? 'Start the plasma; the controller takes it from there.' :
    (b.controlStatus || 'Holding the plasma') + '. Moving a slider by hand switches to manual control.');
}
function updateTokamakUpgrades(b) {
  const box = $('tok-upgrade-box');
  if (!box) return;
  const ups = PLASMA_UPGRADES[b.type];
  const levels = game.fusionExperiments.levels;
  const signature = b.type + Object.keys(ups).map(kind => b.mods[kind] ? 'on' : blockerKind(tokamakUpgradeBlocker(state, b, kind))).join('|') + FUSION_EXPERIMENT_KEYS.map(key => levels[key]).join('');
  for (const kind in ups) if (!b.mods[kind]) setText('tok-why-' + kind, tokamakUpgradeBlocker(state, b, kind) + '.');
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  box.innerHTML = '<span class="section-label">' + (isTokamak(b) ? 'EXPERIMENTAL UPGRADES' : 'REACTOR UPGRADES') + '</span>' + Object.entries(ups).map(([kind, up]) => {
    const blocker = tokamakUpgradeBlocker(state, b, kind);
    return '<div class="fitting">' + (b.mods[kind] ? '<p><b>' + up.name + ' fitted.</b> ' + up.effect + '</p>' :
      action(up.name, 'tok-up-' + kind, {full: true, disabled: !!blocker, right: partsText(up.parts) + ' + ' + money(up.flux, 0)}) +
      '<p class="fitting-note">' + up.effect + (blocker ? ' <i id="tok-why-' + kind + '">' + blocker + '.</i>' : '') + '</p>') + '</div>';
  }).join('') + (FUSION_EXPERIMENT_KEYS.some(key => levels[key]) ? '<p class="fitting-note">Fusion experiment results, for every fusion reactor this run: ' +
    FUSION_EXPERIMENT_KEYS.filter(key => levels[key]).map(key => experimentResultText(key, levels[key])).join(', ') + '.</p>' : '');
}
function updateTokamakMilestones(b) {
  const box = $('tok-milestone-box');
  if (!box) return;
  let html = '<span class="section-label">FUSION MILESTONES</span><div class="tok-milestones">';
  for (const [key, m] of Object.entries(FUSION_MILESTONES)) {
    const got = game.milestones[key], counted = key === 'sustained' ? b.stableFor : b.positiveFor;
    html += '<div class="tok-milestone' + (got ? ' reached' : '') + '"><span>' + m.name + '</span><b>' + (got ? 'Reached ' + discoveryDate(got.at) :
      formatTime(Math.floor(Math.min(counted, m.seconds))) + ' of ' + formatTime(m.seconds)) + '</b></div>';
  }
  html += '</div>';
  if (box.dataset.shown !== html) { box.innerHTML = html; box.dataset.shown = html; }
}
function tokamakAction(what) {
  const b = state.buildings.find(item => item.id === selectedId);
  if (!b || !isFusion(b)) return;
  if (what === 'materials') {
    const key = $('tok-delivery').dataset.fuel;
    openMaterials();
    $('fuel-card-' + key)?.scrollIntoView({block: 'center'});
    return;
  }
  let changed = false, buy = false;
  if (what === 'start') { changed = startTokamak(state, b); if (changed) pop(b, 'PLASMA START', '#7a6cc0', 14); }
  else if (what === 'stop') { changed = stopTokamak(b); if (changed) pop(b, 'SHUTDOWN', '#6b6f86', 12); }
  else if (what === 'controller') changed = buy = buyPlasmaController(state, b);
  else if (what === 'auto') changed = setTokamakAuto(b, !b.auto);
  else if (what.startsWith('up-')) {
    changed = buy = upgradeTokamak(state, b, what.slice(3));
    if (changed) toast(PLASMA_UPGRADES[b.type][what.slice(3)].name + ' fitted');
  } else if (what.startsWith('priority-')) changed = setFusionPriority(b, what.slice(9));
  else if (what.startsWith('exp-')) changed = chooseFusionExperiment(state, what.slice(4));
  if (!changed) return;
  // Something fitted settles into place (2.9.2).
  if (buy) machineLanded(b.id, 5);
  sound(buy ? 'buy' : 'ui'); updateMachine(); saveGame();
}
/* Something happened to a tokamak in the simulation, on any floor. */
function tokamakEvent(b, floor, what) {
  if (what !== 'shutdown') return;
  pop(floor === state ? b : null, 'PLASMA RELEASED', '#6b6f86', 12);
  toast(machineName(b) + (floor === state ? '' : ' on ' + siteName(floor.world)) + ' shut down safely · ' + (SHUTDOWN_REASONS[b.reason] || '') +
    (plasmaSpec(b).priorities && b.auto && AUTO_RESTART.includes(b.reason) ? ' It restarts by itself when it can.' : ''));
  sound('ui'); saveGame();
}
function milestoneReached(key, b, floor) {
  pop(floor === state ? b : null, FUSION_MILESTONES[key].name.toUpperCase(), '#7a6cc0', 20);
  discoveryQueue.push('milestone:' + key);
  saveGame();
  if (!discoveryShowing) showNextDiscovery();
}
/* A fusion experiment level finished (2.8.1), on any floor. */
function fusionExperimentDone(key, level, b, floor) {
  pop(floor === state ? b : null, 'EXPERIMENT RESULT', '#7a6cc0', 14);
  const ex = game.fusionExperiments, next = ex.line;
  toast(FUSION_EXPERIMENTS[key].name + ' level ' + level + ' · ' + experimentResultText(key, level) + ' for every fusion reactor' +
    (next ? (next === key ? '' : ' · now running ' + FUSION_EXPERIMENTS[next].name.toLowerCase()) : ' · programme complete'));
  sound('ui'); saveGame();
}
/* Materials processors (2.6): the production panel, like a laboratory's. */
const inputName = key => (ISOTOPES[key] || COMPONENTS[key]).name;
const inputsText = key => Object.entries(componentInputs(state, key)).map(([input, n]) => n + ' ' + inputName(input)).join(' + ');
const inputsHave = (key, input) => inputStock(state, input)[input];
/* The isotope taking the most of the plant's store, and whether any running
   laboratory on any floor is waiting for room. The waiting notes name it,
   with the cure that already works: AUTO SELL on it with a reserve keeps
   room for the rest (beta review LG1). Allocates nothing. */
function fullestIsotope() {
  let most = ISOTOPE_KEYS[0];
  for (const key of ISOTOPE_KEYS) if (game.materials[key] > game.materials[most]) most = key;
  return most;
}
function labsWaitingForRoom() {
  for (const id in game.worlds) for (const b of game.worlds[id].buildings) if (b.type === 'isotope' && b.hold === 'storage') return true;
  return false;
}
const storeCureText = () => ' To keep room, turn on AUTO SELL for ' + ISOTOPES[fullestIsotope()].name + ' in MATERIALS, with a reserve to KEEP.';
function fabricatorStatus(b) {
  if (b.status === 'idle') return 'Idle';
  if (b.status === 'paused') return 'Paused';
  if (b.hold === 'inputs') return 'Waiting for materials';
  return (b.supply ?? 1) < .999 ? 'Short of electricity' : 'Running';
}
function fabricatorPanel(b) {
  const recipes = COMPONENT_KEYS.map(key => {
    const r = COMPONENTS[key];
    return '<button class="recipe" data-action="fab-pick-' + key + '" id="fab-recipe-' + key + '"><span class="recipe-symbol">' + r.symbol + '</span>' +
      '<span class="recipe-name"><strong>' + r.name + '</strong><small>' + inputsText(key) + ' · ' + Math.ceil(productionTime(state, r)) + ' s · ' + powerText(productionRate(state, r)) + ' · ' +
      energyText(componentBatchEnergy(key)) + '</small></span><span class="recipe-value">×' + componentYield(state, key) + '</span></button>';
  }).join('');
  return stats([['STATUS', 'fab-status', 'Idle'], ['DRAWING', 'fab-draw', '0 kW'], ['IN STOCK', 'fab-stock', '0']]) +
    '<span class="section-label">CURRENT BATCH · <b id="fab-current">None</b></span><div class="storage-meter"><i id="fab-progress"></i></div>' +
    '<div class="inline-status" id="fab-progress-text"></div><div class="inline-status iso-next" id="fab-next" hidden></div>' +
    '<div id="fab-order" hidden></div>' +
    '<span class="section-label">PRODUCTION</span><div class="mode-switch two" role="group" aria-label="Production mode">' +
    '<button data-action="fab-mode-single" id="fab-mode-single">SINGLE BATCH</button><button data-action="fab-mode-continuous" id="fab-mode-continuous">CONTINUOUS</button></div>' +
    '<span class="section-label">COMPONENT</span><div class="recipe-list">' + recipes + '</div><p class="mode-text" id="fab-use"></p>' +
    '<span class="section-label">INPUTS FOR THE NEXT BATCH</span><div class="fab-inputs" id="fab-inputs"></div>' +
    '<div class="inline-status" id="fab-note"></div><div class="settings-row iso-controls">' +
    action('Start', 'fab-start', {id: 'fab-start'}) + action('Pause', 'fab-pause', {id: 'fab-pause', type: 'alt'}) +
    action('Stop', 'fab-stop', {id: 'fab-stop', type: 'alt'}) + '</div>';
}
function updateFabricatorPanel(b) {
  const r = COMPONENTS[b.recipe], batch = componentBatchEnergy(b.recipe), share = Math.min(1, b.progress / batch);
  const running = b.status === 'running', supply = b.supply ?? 1, idle = b.status === 'idle';
  setText('fab-status', fabricatorStatus(b));
  setText('fab-draw', powerText(running && !b.hold ? productionRate(state, r) * supply : 0));
  setText('fab-stock', amount(game.components[b.recipe]) + ' ' + r.symbol);
  setWidth('fab-progress', share * 100);
  setText('fab-current', idle ? 'None' : r.name.toUpperCase());
  setText('fab-progress-text', idle ? 'Choose a component and press Start.' : b.progress <= 0 ? 'Not begun: ' +
    (b.hold === 'inputs' ? 'waiting for its materials.' : b.status === 'paused' ? 'paused.' : supply <= .001 ? 'waiting for electricity.' : 'beginning.') :
    Math.floor(share * 100) + '% · ' + energyText(b.progress) + ' of ' + energyText(batch) + ' · ' +
    formatTime(Math.ceil(Math.max(0, batch - b.progress) / productionRate(state, r))) + ' left at full power');
  $('fab-order').hidden = !b.batchesLeft;
  if (b.batchesLeft) setText('fab-order', 'Fixed order · ' + batchCount(b.batchesLeft) + ' left including this one. ' +
    'Changing mode or recipe cancels the remaining order.');
  $('fab-next').hidden = idle || (!b.next && !b.repeat && b.batchesLeft <= 1);
  setText('fab-next', 'NEXT BATCH · ' + COMPONENTS[b.next || b.recipe].name + (b.next ? ' · chosen, after this batch' : ''));
  for (const [key, on] of [['single', !b.repeat && !b.batchesLeft], ['continuous', b.repeat]]) {
    $('fab-mode-' + key).classList.toggle('active', on); $('fab-mode-' + key).setAttribute('aria-pressed', String(on));
  }
  for (const key of COMPONENT_KEYS) {
    $('fab-recipe-' + key).classList.toggle('active', key === b.recipe);
    $('fab-recipe-' + key).classList.toggle('queued', key === b.next);
  }
  const after = b.progress > 0 ? b.next || b.recipe : b.recipe;
  setText('fab-use', COMPONENTS[after].use);
  setText('fab-inputs', Object.entries(componentInputs(state, after)).map(([input, n]) =>
    inputName(input) + ': ' + amount(inputsHave(after, input)) + ' of ' + n).join(' · '));
  setText('fab-note', b.hold === 'inputs' ? 'Waiting for ' + inputsText(b.recipe) + '. It begins by itself when they are in stock; sell orders keep them back for it.' +
      (labsWaitingForRoom() ? ' Isotope storage is full, ' + ISOTOPES[fullestIsotope()].name + ' taking the most room, so laboratories are waiting for it.' + storeCureText() : '') :
    running && supply <= .001 ? 'No electricity in this floor\'s storage, so it is waiting. It starts again by itself when there is some.' :
    running && supply < .999 ? 'Not enough electricity in storage: working at ' + Math.round(supply * 100) + '%. It speeds up by itself when there is more.' :
    'Takes its isotopes from the plant\'s stock as each batch begins. Stopping gives them back; the electricity is not refunded.');
  $('fab-start').disabled = b.status !== 'idle';
  $('fab-pause').disabled = b.status === 'idle';
  $('fab-pause').firstElementChild.textContent = b.status === 'paused' ? 'Resume' : 'Pause';
  $('fab-stop').disabled = b.status === 'idle';
}
function fabricatorAction(what) {
  const b = state.buildings.find(item => item.id === selectedId);
  if (b?.type !== 'fabricator') return;
  let changed = false;
  if (what.startsWith('pick-')) changed = selectComponent(b, what.slice(5));
  else if (what === 'start') changed = startComponent(b);
  else if (what === 'pause') changed = b.status === 'paused' ? resumeIsotope(b) : pauseIsotope(b);
  else if (what === 'stop') {
    const begun = b.progress > 0;
    changed = stopComponent(state, b);
    if (changed && begun) toast('Batch stopped · its materials are back in stock, its electricity is not refunded');
  } else if (what === 'mode-single' || what === 'mode-continuous') changed = (b.batchesLeft || b.repeat !== (what === 'mode-continuous')) && setComponentRepeat(b, what === 'mode-continuous');
  if (!changed) return;
  sound('ui'); updateMachine(); saveGame();
}
/* A reactor's component fittings, in its panel. Shown once manufacturing is
   researched or a fitting is on. */
/* A blocker's text as a signature keeps it: a Flux shortfall changes with
   every sale, so it counts only as 'flux' there and is written in place (2.9.2). */
const blockerKind = text => /more Flux$/.test(text) ? 'flux' : text;
function updateFittings(b) {
  const box = $('fitting-box');
  if (!box) return;
  const shown = done(state, 'materialProcessing') || b.shielded || b.enhanced;
  const signature = shown ? Object.keys(FITTINGS).map(kind => (b[FITTINGS[kind].field] ? 'on' : blockerKind(fittingBlocker(state, b, kind)))).join('|') : '';
  if (box.dataset.signature !== signature) {
    box.dataset.signature = signature;
    box.innerHTML = !shown ? '' : '<span class="section-label">COMPONENT FITTINGS</span>' + Object.entries(FITTINGS).map(([kind, fit]) => {
      const cost = fittingCost(b, kind), blocker = fittingBlocker(state, b, kind);
      return '<div class="fitting">' + (b[fit.field] ? '<p><b>' + fit.name + ' fitted.</b> ' + fit.effect + '</p>' :
        action('Fit ' + fit.name.toLowerCase(), 'fit-' + kind, {full: true, disabled: !!blocker,
          right: cost.count + ' ' + COMPONENTS[cost.component].symbol + ' + ' + money(cost.flux, 0)}) +
        '<p class="fitting-note">' + fit.effect + (blocker ? ' <i id="fit-why-' + kind + '">' + blocker + '.</i>' : '') + '</p>') + '</div>';
    }).join('');
  }
  if (shown) for (const kind in FITTINGS) if (!b[FITTINGS[kind].field]) setText('fit-why-' + kind, fittingBlocker(state, b, kind) + '.');
}
function fitAction(kind) {
  const b = state.buildings.find(item => item.id === selectedId);
  if (!b || !fitReactor(state, b, kind)) return;
  machineLanded(b.id, 5);
  sound('buy'); toast(FITTINGS[kind].name + ' fitted to the ' + MACHINES[b.type].name.toLowerCase());
  updateMachine(); saveGame();
}
/* Research precision, under the research network in the laboratory. */
function updatePrecision() {
  const box = $('precision-box');
  if (!box) return;
  const level = game.componentUpgrades.precision, shown = done(state, 'materialProcessing') || level > 0;
  const next = precisionNext(state), blocker = precisionBlocker(state);
  const signature = shown ? level + '|' + blocker : '';
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  box.hidden = !shown;
  if (!shown) { box.innerHTML = ''; return; }
  box.innerHTML = '<span class="section-label">RESEARCH PRECISION · LEVEL ' + level + ' OF ' + RESEARCH_PRECISION.levels.length +
    ' · +' + Math.round(level * RESEARCH_PRECISION.step * 100) + '% RESEARCH</span>' +
    (next ? action('Raise to level ' + (level + 1) + ': +' + Math.round(RESEARCH_PRECISION.step * 100) + '% research speed', 'precision-buy',
      {full: true, disabled: !!blocker, right: next.count + ' PC + ' + money(next.flux, 0)}) +
      '<p class="network-note">Precision components fitted across every laboratory on every floor. ' + (blocker ? blocker + '.' : '') + '</p>' :
      '<p class="network-note">Every level fitted: the whole network researches 15% faster.</p>');
}
function precisionAction() {
  if (!buyPrecision(state)) return;
  sound('buy'); toast('Research precision raised to level ' + game.componentUpgrades.precision);
  techSignature = ''; renderTech(); saveGame();
}
/* MATERIALS: manufactured components. */
const componentsShown = () => done(state, 'materialProcessing') || componentTotal() > 0;
function componentTotal() {
  let n = 0;
  for (const key of COMPONENT_KEYS) n += game.components[key];
  return n;
}
function componentRates() {
  const rates = {};
  for (const key of COMPONENT_KEYS) rates[key] = 0;
  for (const id in game.worlds) for (const b of game.worlds[id].buildings) {
    if (b.type === 'fabricator' && b.status === 'running' && !b.hold) {
      const floor = game.worlds[id];
      rates[b.recipe] += componentYield(floor, b.recipe) * 3600 * floorShare(floor) / productionTime(floor, COMPONENTS[b.recipe]);
    }
  }
  return rates;
}
function componentSignature() {
  if (!componentsShown()) return '';
  const rates = componentRates();
  return COMPONENT_KEYS.map(key => game.components[key] + ':' + rates[key]).join(',');
}
function componentMarkup() {
  if (!componentsShown()) return '';
  const rates = componentRates();
  let processors = 0, working = 0;
  for (const id in game.worlds) for (const b of game.worlds[id].buildings) if (b.type === 'fabricator') { processors++; if (b.status === 'running' && !b.hold) working++; }
  const rows = COMPONENT_KEYS.map(key => {
    const item = COMPONENTS[key];
    return '<div class="component-row"><span class="recipe-symbol">' + item.symbol + '</span><div class="material-name"><strong>' + item.name + '</strong><small>' +
      inputsText(key) + ' → ' + componentYield(state, key) + ' · ' + Math.ceil(productionTime(state, item)) + ' s · ' + powerText(productionRate(state, item)) + '</small><small>' + item.use +
      (key === 'modules' ? ' The experimental tokamak needs ' + constructionParts(game, 'tokamak').modules + '.' : '') + '</small></div>' +
      '<div class="material-figure"><b>' + amount(game.components[key]) + '</b><small>' + (rates[key] ? 'UP TO ' + amount(rates[key]) + ' AN HOUR' : 'IN STOCK') + '</small></div></div>';
  }).join('');
  return '<div class="fuel-section"><span class="section-label">MANUFACTURED COMPONENTS · ' + amount(componentTotal()) + ' IN STOCK</span>' +
    '<p>Made by materials processors on any floor from the plant\'s isotopes, kept in one stock for the whole plant with no limit, and spent on reactor fittings (in a reactor\'s panel) and research precision (in a laboratory). The recipes are a game\'s shorthand, not real industry. ' +
    working + ' of ' + processors + ' processor' + (processors === 1 ? '' : 's') + ' working.</p>' +
    '<p class="keep-legend"><span class="keep-tag">TEMPORARY</span> Lost if you begin again with Scientific Legacy, with research precision and every reactor fitting.</p>' +
    '<div class="material-list">' + rows + '</div></div>';
}
/* Fusion fuel processors (2.5): the production panel, like a laboratory's. */
function fuelStatus(b) {
  if (b.status === 'idle') return 'Idle';
  if (b.status === 'paused') return 'Paused';
  if (b.hold === 'reactor') return 'Waiting for a reactor';
  if (b.hold === 'target') return 'Stock target reached';
  if (b.hold === 'storage') return 'Fuel tanks full';
  if (b.hold === 'reserved') return 'Room left is reserved';
  if (b.hold === 'flux') return 'Waiting for Flux';
  return (b.supply ?? 1) < .999 ? 'Short of electricity' : 'Running';
}
function fuelPanel(b) {
  const recipes = FUEL_KEYS.map(key => {
    const r = FUELS[key];
    return '<button class="recipe" data-action="fuel-pick-' + key + '" id="fuel-recipe-' + key + '"><span class="recipe-symbol">' + r.symbol + '</span>' +
      '<span class="recipe-name"><strong>' + r.name + '</strong><small id="fuel-recipe-text-' + key + '"></small></span><span class="recipe-value">' + r.units + ' g</span></button>';
  }).join('');
  return stats([['STATUS', 'fuel-status', 'Idle'], ['DRAWING', 'fuel-draw', '0 kW'], ['IN STOCK', 'fuel-stock', '0 g']]) +
    '<span class="section-label">CURRENT BATCH · <b id="fuel-current">None</b></span><div class="storage-meter"><i id="fuel-progress"></i></div>' +
    '<div class="inline-status" id="fuel-progress-text"></div><div class="inline-status iso-next" id="fuel-next" hidden></div>' +
    '<span class="section-label">PRODUCTION</span><div class="mode-switch two" role="group" aria-label="Production mode">' +
    '<button data-action="fuel-mode-single" id="fuel-mode-single">SINGLE BATCH</button><button data-action="fuel-mode-continuous" id="fuel-mode-continuous">CONTINUOUS</button></div>' +
    '<span class="section-label">KEEP STOCK UP TO · <b id="fuel-target">Off</b></span><div class="settings-row iso-controls fuel-target-row">' +
    action('−', 'fuel-target-down', {id: 'fuel-target-down', type: 'alt'}) + action('+', 'fuel-target-up', {id: 'fuel-target-up', type: 'alt'}) +
    action('Off', 'fuel-target-off', {id: 'fuel-target-off', type: 'alt'}) + '</div>' +
    '<span class="section-label">FUEL</span><div class="recipe-list">' + recipes + '</div><p class="mode-text" id="fuel-text"></p>' +
    stats([['A BATCH NEEDS', 'fuel-energy', '0 kWh'], ['AND COSTS', 'fuel-flux', 'ϟ0'], ['PLANT TANKS', 'fuel-tanks', '0 / 0 g']]) +
    '<div class="inline-status" id="fuel-note"></div><div class="settings-row iso-controls">' +
    action('Start', 'fuel-start', {id: 'fuel-start'}) + action('Pause', 'fuel-pause', {id: 'fuel-pause', type: 'alt'}) +
    action('Stop', 'fuel-stop', {id: 'fuel-stop', type: 'alt'}) + '</div><div id="fuel-fit-box"></div>';
}
/* Grams a stock target moves by: ten of tritium, fifty of deuterium. */
const fuelTargetStep = key => key === 'tritium' ? 10 : 50;
/* The Advanced tritium processing fitting, rebuilt only when what it shows changes. */
function updateFuelFitting(b) {
  const box = $('fuel-fit-box');
  if (!box) return;
  const blocker = advancedTritiumBlocker(state, b), unlocked = !/^Requires/.test(blocker);
  const signature = (b.advanced ? 'on' : blocker) + (b.recipe === 'tritium');
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  const plain = FUELS.tritium.units * 3600 / fuelTime(state, 'tritium'), fitted = plain * ADVANCED_TRITIUM.speed;
  box.innerHTML = '<span class="section-label">PROCESSOR UPGRADE</span><div class="fitting">' + (b.advanced ?
    '<p><b>' + ADVANCED_TRITIUM.name + ' fitted.</b> Tritium ' + gramsText(fitted) + ' an hour, against ' + gramsText(plain) + ' without.' +
      (b.recipe === 'tritium' ? '' : ' It applies to tritium only.') + '</p>' :
    action(ADVANCED_TRITIUM.name, 'fuel-advanced', {full: true, disabled: !!blocker, right: partsText(ADVANCED_TRITIUM.parts) + ' + ' + money(ADVANCED_TRITIUM.flux, 0)}) +
      '<p class="fitting-note">' + ADVANCED_TRITIUM.effect + (unlocked ? ' Tritium ' + gramsText(plain) + ' an hour now, ' + gramsText(fitted) + ' fitted.' : '') +
      (blocker ? ' <i>' + blocker + (/Flux$/.test(blocker) ? ', ' + fluxWaitText(game, ADVANCED_TRITIUM.flux) : '') + '.</i>' : '') + '</p>') + '</div>';
}
function updateFuelPanel(b) {
  const r = FUELS[b.recipe], batch = fuelBatchEnergy(state, b.recipe), rate = fuelRate(state, b.recipe, b), share = Math.min(1, b.progress / batch);
  const running = b.status === 'running', supply = b.supply ?? 1, idle = b.status === 'idle';
  setText('fuel-status', fuelStatus(b));
  setText('fuel-draw', powerText(running && !b.hold ? rate * supply : 0));
  setText('fuel-stock', gramsText(game.fuel[b.recipe]) + ' ' + r.symbol);
  setWidth('fuel-progress', share * 100);
  setText('fuel-current', idle ? 'None' : r.name.toUpperCase());
  setText('fuel-progress-text', idle ? 'Choose a fuel and press Start.' :
    Math.floor(share * 100) + '% · ' + energyText(Math.min(b.progress, batch)) + ' of ' + energyText(batch) + ' · ' +
    formatTime(Math.ceil(Math.max(0, batch - b.progress) / rate)) + ' left at full power');
  $('fuel-next').hidden = idle || (!b.next && !b.repeat);
  setText('fuel-next', 'NEXT BATCH · ' + FUELS[b.next || b.recipe].name + (b.next ? ' · chosen, after this batch' : ''));
  for (const [key, on] of [['single', !b.repeat], ['continuous', b.repeat]]) {
    $('fuel-mode-' + key).classList.toggle('active', on); $('fuel-mode-' + key).setAttribute('aria-pressed', String(on));
  }
  for (const key of FUEL_KEYS) {
    const button = $('fuel-recipe-' + key), item = FUELS[key];
    button.classList.toggle('active', key === b.recipe);
    button.classList.toggle('queued', key === b.next);
    setText('fuel-recipe-text-' + key, formatTime(Math.ceil(fuelTime(state, key, b))) + ' · ' + powerText(fuelRate(state, key, b)) + ' · ' +
      energyText(fuelBatchEnergy(state, key)) + ' · ' + money(item.flux, 0) + (item.needsReactor ? ' · needs a running reactor' : ''));
  }
  setText('fuel-text', r.text);
  setText('fuel-energy', energyText(batch));
  setText('fuel-flux', money(r.flux, 0));
  setText('fuel-tanks', amount(Math.floor(fuelStock(game.fuel))) + ' / ' + amount(fuelCapacity(state)) + ' g');
  setText('fuel-target', b.target == null ? 'OFF' : amount(b.target) + ' g');
  $('fuel-target-down').disabled = b.target == null || b.target <= fuelTargetStep(b.recipe);
  $('fuel-target-off').disabled = b.target == null;
  updateFuelFitting(b);
  setText('fuel-note', b.hold === 'reactor' ? 'Tritium is bred by a running fission reactor\'s neutrons, so it needs one on this floor. It waits, and goes on by itself when one runs.' :
    b.hold === 'target' ? 'The plant holds ' + gramsText(game.fuel[b.recipe]) + ' of ' + r.name.toLowerCase() + ', at or above this processor\'s target of ' + amount(b.target) +
      ' g. It waits, drawing nothing and paying nothing, and starts again by itself below it.' :
    b.hold === 'storage' ? 'The plant\'s fuel tanks are full. It waits without drawing electricity or Flux, and starts the next batch by itself when there is room.' :
    b.hold === 'reserved' ? 'The room left in the plant\'s tanks is reserved for ' + FUELS[FUEL_KEYS.find(k => k !== b.recipe)].name.toLowerCase() +
      ' (see Fuel tanks in MATERIALS). It waits, drawing nothing, and goes on by itself when a reactor burns some ' + r.name.toLowerCase() + '.' :
    b.hold === 'flux' ? 'A ' + r.name.toLowerCase() + ' batch costs ' + money(r.flux, 0) + ' to begin. It waits, drawing nothing, and begins by itself when the bank has it.' :
    running && supply <= .001 ? 'No electricity in this floor\'s storage, so it is waiting. It starts again by itself when there is some.' :
    running && supply < .999 ? 'Not enough electricity in storage: working at ' + Math.round(supply * 100) + '%. It speeds up by itself when there is more.' :
    'Fuel for the fusion reactors, which burn it from this store. It is kept, not sold.' +
      (b.target == null ? ' On Continuous it fills the tanks up to the room reserved for the other fuel; a stock target keeps it to what you need.' : ''));
  $('fuel-start').disabled = b.status !== 'idle';
  $('fuel-pause').disabled = b.status === 'idle';
  $('fuel-pause').firstElementChild.textContent = b.status === 'paused' ? 'Resume' : 'Pause';
  $('fuel-stop').disabled = b.status === 'idle';
}
function fuelAction(what) {
  const b = state.buildings.find(item => item.id === selectedId);
  if (b?.type !== 'fuelproc') return;
  let changed = false;
  if (what.startsWith('pick-')) changed = selectFuel(b, what.slice(5));
  else if (what === 'start') changed = startFuel(b);
  else if (what === 'pause') changed = b.status === 'paused' ? resumeIsotope(b) : pauseIsotope(b);
  else if (what === 'stop') {
    const lost = b.progress;
    changed = stopFuel(b);
    if (changed && lost > 0) toast('Batch stopped · its electricity and Flux are not refunded');
  } else if (what === 'mode-single' || what === 'mode-continuous') changed = b.repeat !== (what === 'mode-continuous') && setFuelRepeat(b, what === 'mode-continuous');
  else if (what === 'target-up' || what === 'target-down') {
    const step = fuelTargetStep(b.recipe);
    const from = b.target ?? Math.max(0, Math.ceil(game.fuel[b.recipe] / step) * step - (what === 'target-up' ? step : 0));
    changed = setFuelTarget(b, Math.max(step, from + (what === 'target-up' ? step : -step)));
  } else if (what === 'target-off') changed = setFuelTarget(b, null);
  else if (what === 'advanced') {
    changed = fitAdvancedTritium(state, b);
    if (changed) { toast(ADVANCED_TRITIUM.name + ' fitted'); sound('buy'); updateMachine(); saveGame(); return; }
  }
  if (!changed) return;
  sound('ui'); updateMachine(); saveGame();
}
/* MATERIALS: which parts to show. */
const isotopesShown = () => done(state, 'isotopes') || ISOTOPE_KEYS.some(key => game.materials[key] > 0);
const fuelShown = () => done(state, 'fusionFuel') || fuelStock(game.fuel) > 0;
function fuelProcessors() {
  return Object.entries(game.worlds).flatMap(([world, floor]) => floor.buildings.filter(b => b.type === 'fuelproc').map(b => ({world, floor, b})));
}
/* The MATERIALS fuel section (2.8.2) is drawn from fuelStats, rebuilt only
   when a figure it shows changes at the precision it shows. */
const fuelPerHour = g => (Math.abs(g) >= 100 ? amount(Math.abs(g), 0) : amount(Math.round(Math.abs(g) * 10) / 10, 1)) + ' g/h';
const otherFuel = key => FUEL_KEYS.find(k => k !== key);
/* Grams a manual reservation moves by: a twentieth of the tanks, in tens. */
const fuelReserveStep = () => Math.max(10, Math.round(fuelCapacity(state) * FUEL_RESERVE.step / 10) * 10);
function fuelSignature() {
  if (!fuelShown()) return '';
  const st = fuelStats(game);
  // Built from the strings the cards print, so a tenth of a gram the panel
  // does not show no longer rebuilds its buttons under the pointer (2.9.2).
  return st.capacity + ':' + Math.floor(st.used) + ':' + Math.floor(st.free) + ':' + st.auto + ':' + st.active + ':' + FUEL_KEYS.map(key => {
    const f = st.fuels[key];
    return gramsText(f.stock) + ':' + f.reserved + ':' + fuelPerHour(f.made) + ':' + fuelPerHour(f.most) + ':' + (f.most > f.made + .05) + ':' +
      fuelPerHour(f.burnt) + ':' + fuelPerHour(f.burnt - f.steady) + ':' + (f.steady > 0) + ':' + f.short + ':' + f.processors + ':' +
      (f.net > .05 ? '+' : f.net < -.05 ? '-' : '') + fuelPerHour(f.net) + ':' +
      fuelSupplyNote(key, f) + ':' + f.targets.join('/') + ':' + JSON.stringify(f.holds);
  }).join(',') + ':' + fuelProcessors().map(({b}) => b.level + b.status + b.advanced + (upgradeInfo(state, b)?.cost <= game.bank.flux)).join(',');
}
/* What each reason holding a fuel's processors means, as a short note. */
function fuelHoldNotes(key, holds) {
  const n = count => count + ' processor' + (count === 1 ? '' : 's');
  const text = {target: c => n(c) + ' at a stock target', storage: c => n(c) + ' waiting: the tanks are full',
    reserved: c => n(c) + ' waiting: the room left is reserved for ' + FUELS[otherFuel(key)].name.toLowerCase(),
    flux: c => n(c) + ' waiting for Flux', reactor: c => n(c) + ' waiting for a running fission reactor on its floor', paused: c => n(c) + ' paused'};
  return Object.entries(holds).map(([why, c]) => ['', text[why] ? text[why](c) : n(c) + ' waiting']);
}
function fuelSupplyNote(key, f) {
  if (f.gap || (!f.stock && f.nextBatch != null)) return fuelDeliveryText(key, f);
  if (!f.short) return '';
  const seconds = f.runsOut < 60 ? Math.ceil(f.runsOut) : Math.round(f.runsOut / 60) * 60;
  return 'Burn exceeds repeat production by ' + fuelPerHour(f.burnt - f.steady) +
    '. Stock may run out in about ' + formatTime(seconds) + ' at this burn.';
}
function fuelCard(key, f) {
  const item = FUELS[key], notes = [], note = fuelSupplyNote(key, f);
  if (note) notes.push(['warn', note]);
  else if (f.burnt > 0) notes.push(['ok', f.net >= 0 ? 'Hourly production covers current use.' : 'Processors resume as stock falls.']);
  else if (!f.processors && !f.holds.paused) notes.push(['', 'Not being made.']);
  if (f.targets.length) notes.push(['', 'Stock target' + (f.targets.length === 1 ? ' ' : 's ') + f.targets.map(t => amount(t) + ' g').join(', ') + '.']);
  notes.push(...fuelHoldNotes(key, f.holds));
  return '<div class="fuel-card" id="fuel-card-' + key + '"><div class="fuel-row"><span class="recipe-symbol">' + item.symbol + '</span><div class="material-name"><strong>' + item.name + '</strong>' +
    '<small>' + amount(f.reserved) + ' G RESERVED</small></div><div class="material-figure"><b>' + gramsText(f.stock) + '</b><small>IN STOCK</small></div></div>' +
    '<div class="fuel-figures"><span><small>MADE NOW</small><b>' + fuelPerHour(f.made) + '</b><small>' + (f.most > f.made + .05 ? 'OF ' + fuelPerHour(f.most) + ' MAX' : f.most ? 'AT FULL POWER' : 'NO PROCESSOR') + '</small></span>' +
    '<span><small>BURNT</small><b>' + fuelPerHour(f.burnt) + '</b><small>' + (f.burnt ? 'BY FUSION' : 'NOTHING BURNING') + '</small></span>' +
    '<span class="' + (f.net > .05 ? 'gain' : f.net < -.05 ? 'loss' : '') + '"><small>NET</small><b>' + (f.net < -.05 ? '−' : f.net > .05 ? '+' : '') + fuelPerHour(f.net) + '</b><small>' +
    (f.net < -.05 && !f.short ? 'FOR NOW' : 'AN HOUR') + '</small></span></div>' +
    notes.map(([cls, text]) => '<p class="fuel-note' + (cls ? ' ' + cls : '') + '">' + text + '</p>').join('') + '</div>';
}
function fuelMarkup() {
  if (!fuelShown()) return '';
  const st = fuelStats(game), processors = fuelProcessors(), full = st.used >= st.capacity - 1e-9;
  const active = st.active;
  const step = fuelReserveStep();
  const tanks = processors.map(({world, floor, b}) => {
    const next = upgradeInfo(floor, b);
    return '<div class="store-row"><span>' + WORLDS[world].name + ' · ' + machineStage(b) + ' · ' + amount(storeCapacity(b)) + ' g</span>' +
      (next ? action(next.name.replace('Fit ', ''), 'materials-tank-' + world + '-' + b.id,
        {type: 'alt', disabled: next.cost > game.bank.flux, right: money(next.cost, 0)}) : '<small>MK-IV</small>') + '</div>';
  }).join('');
  const meter = FUEL_KEYS.map(key => '<i class="fuel-' + key + '" style="width:' + Math.min(100, st.fuels[key].stock / st.capacity * 100) + '%"></i>').join('');
  const reserveRows = st.auto ? '' : FUEL_KEYS.map(key => '<div class="store-row fuel-reserve-row"><span>Reserved for ' + FUELS[key].name.toLowerCase() + ' · <b>' + amount(st.fuels[key].reserved) + ' g</b></span>' +
    '<span class="fuel-reserve-buttons">' + action('−', 'materials-fuel-reserve-' + key + '-down', {type: 'alt', disabled: game.fuelStore.reserve[key] <= 0}) +
    action('+', 'materials-fuel-reserve-' + key + '-up', {type: 'alt', disabled: game.fuelStore.reserve[key] >= fuelReserveMost(state, key)}) + '</span></div>').join('');
  return '<div class="fuel-section"><span class="section-label">FUSION FUEL</span>' +
    '<p>Deuterium and tritium, burnt by fusion reactors. Made by fusion fuel processors on any floor, kept in one stock for the whole plant, apart from the isotopes. Fuel is kept, not sold.</p>' +
    '<p class="keep-legend"><span class="keep-tag">TEMPORARY</span> Lost if you begin again with Scientific Legacy, with the tanks\' settings.</p>' +
    '<div class="store-box' + (full ? ' full' : '') + '"><div class="store-head"><span class="section-label">FUEL TANKS: ' + amount(Math.floor(st.used)) + ' / ' +
    amount(st.capacity) + ' G</span><span class="section-label">' + active + ' OF ' + processors.length + ' PROCESSORS MAKING FUEL</span></div>' +
    '<div class="storage-meter fuel-meter">' + meter + '</div>' +
    '<div class="fuel-reserve-figures"><span><small>FOR DEUTERIUM</small><b>' + amount(st.fuels.deuterium.reserved) + ' g</b></span><span><small>FOR TRITIUM</small><b>' +
    amount(st.fuels.tritium.reserved) + ' g</b></span><span><small>SHARED, FREE</small><b>' + amount(Math.floor(st.free)) + ' g</b></span></div>' +
    '<div class="mode-switch two" role="group" aria-label="Fuel tank reservations">' +
    '<button data-action="materials-fuel-auto" class="' + (st.auto ? 'active' : '') + '" aria-pressed="' + st.auto + '">AUTO-BALANCE</button>' +
    '<button data-action="materials-fuel-manual" class="' + (st.auto ? '' : 'active') + '" aria-pressed="' + !st.auto + '">SET BY HAND</button></div>' +
    '<p class="store-hint">' + (st.auto ? 'Half the tanks are reserved, split as your reactors burn the fuels, so neither can crowd the other out and each lasts about as long. The rest is shared.' :
      'Room reserved for one fuel is never filled by the other; the rest is shared. Set both to 0 to share the tanks freely; each fuel always keeps room for one batch of the other. Changing them never throws fuel away: a fuel above what it may hold keeps it all, and its processors wait.') +
    ' A processor\'s stock target, set in its own panel, is different: how much of its fuel it keeps, not where it goes.</p>' + reserveRows +
    (full ? '<p class="store-warning">The tanks are full. Processors wait, drawing nothing, until fuel is burnt, a bigger tank is fitted or another processor is built.</p>' : '') +
    (tanks || '<p class="store-hint">' + FUEL_BASE + ' g in sealed cylinders. Build a fusion fuel processor (' + money(MACHINES.fuelproc.cost, 0) +
      ', from Construct) to make fuel; its tanks add ' + MACHINES.fuelproc.store + ' g and can be enlarged to ' + amount(MACHINES.fuelproc.upgrades.at(-1).store) + ' g.</p>') +
    '</div><div class="material-list">' + FUEL_KEYS.map(key => fuelCard(key, st.fuels[key])).join('') + '</div>' +
    '<p class="store-hint">Rates are every floor together, now. Max is every processor on that fuel at full power, never waiting.</p></div>';
}
/* The fuel tanks' AUTO-BALANCE switch and manual reservation steps. */
function fuelStoreAction(what) {
  const main = game.worlds[game.current];
  let changed = false;
  if (what === 'auto' || what === 'manual') changed = setFuelAuto(main, what === 'auto');
  else {
    const [, key, way] = what.match(/^reserve-(\w+)-(up|down)$/) || [];
    if (key && Object.hasOwn(FUELS, key)) {
      const step = fuelReserveStep(), now = game.fuelStore.reserve[key];
      changed = setFuelReserve(main, key, way === 'up' ? (Math.floor(now / step) + 1) * step : Math.max(0, (Math.ceil(now / step) - 1) * step));
    }
  }
  if (!changed) return;
  sound('ui'); materialsSignature = ''; renderMaterials(); saveGame();
}
/* Isotope laboratories (2.0): the production panel. */
function isotopeStatus(b) {
  if (b.status === 'idle') return 'Idle';
  if (b.status === 'paused') return 'Paused';
  if (b.hold === 'reactor') return 'Waiting for a reactor';
  if (b.hold === 'storage') return 'Isotope storage full';
  return (b.supply ?? 1) < .999 ? 'Short of electricity' : 'Running';
}
function isotopePanel(b) {
  const recipes = ISOTOPE_KEYS.map(key => {
    const r = ISOTOPES[key];
    return '<button class="recipe" data-action="isotope-pick-' + key + '" id="recipe-' + key + '"><span class="recipe-symbol">' + r.symbol + '</span>' +
      '<span class="recipe-name"><strong>' + r.name + '</strong><small>' + Math.ceil(productionTime(state, r)) + ' s · ' + powerText(productionRate(state, r)) + ' · ' + energyText(isotopeBatchEnergy(key)) + ' · ' +
      r.units + ' units' + (r.needsReactor ? ' · needs a running reactor' : '') + '</small></span><span class="recipe-value" id="recipe-value-' + key + '"></span></button>';
  }).join('');
  return stats([['STATUS', 'iso-status', 'Idle'], ['DRAWING', 'iso-draw', '0 kW'], ['IN STOCK', 'iso-stock', '0']]) +
    '<span class="section-label">CURRENT BATCH · <b id="iso-current">None</b></span><div class="storage-meter"><i id="iso-progress"></i></div>' +
    '<div class="inline-status" id="iso-progress-text"></div><div class="inline-status iso-next" id="iso-next" hidden></div>' +
    '<span class="section-label">PRODUCTION</span><div class="mode-switch two" role="group" aria-label="Production mode">' +
    '<button data-action="isotope-mode-single" id="iso-mode-single">SINGLE BATCH</button><button data-action="isotope-mode-continuous" id="iso-mode-continuous">CONTINUOUS</button></div>' +
    '<p class="mode-text" id="iso-mode-text"></p>' +
    '<span class="section-label">ISOTOPE</span><div class="recipe-list">' + recipes + '</div><p class="mode-text" id="iso-text"></p>' +
    stats([['A BATCH SELLS FOR', 'iso-value', 'ϟ0'], ['ITS ELECTRICITY SOLD', 'iso-cost', 'ϟ0'], ['DIFFERENCE', 'iso-net', 'ϟ0']]) +
    '<div class="inline-status" id="iso-note"></div><div class="settings-row iso-controls">' +
    action('Start', 'isotope-start', {id: 'iso-start'}) + action('Pause', 'isotope-pause', {id: 'iso-pause', type: 'alt'}) +
    action('Stop', 'isotope-stop', {id: 'iso-stop', type: 'alt'}) + '</div>';
}
const signed = value => (value >= 0 ? '+' : '−') + money(Math.abs(value), 0);
function updateIsotopePanel(b) {
  const r = ISOTOPES[b.recipe], batch = isotopeBatchEnergy(b.recipe), share = b.progress / batch;
  const running = b.status === 'running', supply = b.supply ?? 1;
  setText('iso-status', isotopeStatus(b));
  setText('iso-draw', powerText(running && !b.hold ? productionRate(state, r) * supply : 0));
  setText('iso-stock', compact(game.materials[b.recipe]) + ' ' + r.symbol);
  setWidth('iso-progress', share * 100);
  const left = (batch - b.progress) / productionRate(state, r), idle = b.status === 'idle';
  setText('iso-current', idle ? 'None' : r.name.toUpperCase());
  setText('iso-progress-text', idle ? 'Choose an isotope and press Start.' :
    Math.floor(share * 100) + '% · ' + energyText(b.progress) + ' of ' + energyText(batch) + ' · ' + formatTime(Math.ceil(left)) + ' left at full power');
  const after = isotopeNext(b);
  $('iso-next').hidden = idle || (!b.next && !b.repeat);
  setText('iso-next', 'NEXT BATCH · ' + ISOTOPES[after].name + (b.repeat ? '' : ' (when you start it)') + (b.next ? ' · chosen, after this batch' : ''));
  for (const [key, on] of [['single', !b.repeat], ['continuous', b.repeat]]) {
    $('iso-mode-' + key).classList.toggle('active', on); $('iso-mode-' + key).setAttribute('aria-pressed', String(on));
  }
  setText('iso-mode-text', b.repeat ? 'Makes batch after batch on its own, pausing when there is no electricity or no room in isotope storage and going on by itself.' :
    'Makes one batch, stores it and stops. Press Start for another.');
  const time = plantTime(game), value = r.units * isotopePrice(game, b.recipe, time);
  const surplus = floorSurplus(state), cost = surplus ? 0 : batch * electricityValue(state);
  for (const key of ISOTOPE_KEYS) {
    const button = $('recipe-' + key), item = ISOTOPES[key];
    button.classList.toggle('active', key === b.recipe);
    button.classList.toggle('queued', key === b.next);
    setText('recipe-value-' + key, money(item.units * isotopePrice(game, key, time), 0));
  }
  setText('iso-text', r.text);
  setText('iso-value', money(value, 0));
  setText('iso-cost', surplus ? 'ϟ0 · surplus' : money(cost, 0));
  setText('iso-net', signed(value - cost));
  $('iso-net').className = value >= cost ? 'gain' : 'loss';
  setText('iso-note', b.hold === 'reactor' ? r.name + ' needs a running reactor on this floor. It waits, and goes on by itself when one runs.' +
      (b.progress > 0 ? (b.next ? ' ' + ISOTOPES[b.next].name + ' follows once this batch is done; Stop to drop this batch (its electricity is not refunded) and switch now.' :
        ' To make something else now, pick it, then Stop and Start; this batch\'s electricity is not refunded.') : ' Pick an isotope that needs no reactor to make that instead.') :
    b.hold === 'storage' ? 'Isotope storage is full (' + amount(isotopeStock(game.materials)) + ' / ' + amount(isotopeCapacity(state)) +
      ' units, ' + ISOTOPES[fullestIsotope()].name + ' the most at ' + amount(game.materials[fullestIsotope()]) + '). It waits without drawing electricity, and begins by itself when there is room or a materials processor is waiting for ' +
      r.name + '.' + storeCureText() :
    running && supply <= .001 ? 'No electricity in this floor\'s storage, so it is waiting. It starts again by itself when there is some.' :
    running && supply < .999 ? 'Not enough electricity in storage: working at ' + Math.round(supply * 100) + '%. It speeds up by itself when there is more.' :
    surplus ? 'This floor makes more than it can export, so electricity used here would otherwise be wasted.' :
    'Electricity on this floor sells for ' + money(electricityValue(state)) + ' per kWh now; ' + r.name + ' pays ' + money(value / batch) + ' per kWh.');
  $('iso-start').disabled = b.status !== 'idle';
  $('iso-pause').disabled = b.status === 'idle';
  $('iso-pause').firstElementChild.textContent = b.status === 'paused' ? 'Resume' : 'Pause';
  $('iso-stop').disabled = b.status === 'idle';
}
function isotopeAction(what) {
  const b = state.buildings.find(item => item.id === selectedId);
  if (b?.type !== 'isotope') return;
  let changed = false;
  if (what.startsWith('pick-')) changed = selectIsotope(b, what.slice(5));
  else if (what === 'start') changed = startIsotope(b);
  else if (what === 'pause') changed = b.status === 'paused' ? resumeIsotope(b) : pauseIsotope(b);
  else if (what === 'stop') {
    const lost = b.progress;
    changed = stopIsotope(b);
    if (changed && lost > 0) toast('Batch stopped · the ' + energyText(lost) + ' it used is not refunded');
  } else if (what === 'mode-single' || what === 'mode-continuous') changed = b.repeat !== (what === 'mode-continuous') && setIsotopeRepeat(b, what === 'mode-continuous');
  if (!changed) return;
  sound('ui'); updateMachine(); saveGame();
}
/* MATERIALS: the plant's isotopes, one stock for every floor. */
let materialsSignature = '';
function updateMaterials() {
  $('materials-button').hidden = !(isotopesShown() || fuelShown() || componentsShown());
  renderMaterials();
}
function openMaterials() {
  cancelRelocation();
  if (!materialsMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(materialsMenu); materialsMenu.hidden = false;
  materialsSignature = ''; renderMaterials(); sound('ui');
}
function lineOptionKey(option) {
  return 'line-option-' + option.kind + '-' + option.site + (option.id == null ? '' : '-' + option.id);
}
function processorMarkup(plan) {
  const option = processorOptions(game, plan);
  if (!option) return '';
  const {kind, site, seconds, count} = option;
  const name = site && WORLDS[site].name;
  const line = (label, time) => '<div class="line-time"><span>' + label + '</span><b>' + formatTime(time) + '</b></div>';
  let content = seconds === null ? '<p>No materials processors built.</p>' :
    line(count + (count === 1 ? ' processor' : ' processors'), seconds);
  let button = '';
  if (kind === 'preview') {
    content += line((count ? 'With one more on ' : 'With one on ') + siteName(site) + ' (' + Math.round(option.share * 100) + '% speed)', option.withExtra);
    button = action('Preview processor · ' + name, lineOptionKey(option), {right: money(option.price, 0), type: 'alt', full: true});
  } else if (kind) {
    const reason = {idle: 'idle', paused: 'paused', inputs: 'waiting for inputs', power: 'waiting for electricity'};
    content += '<p>A processor on ' + siteName(site) + ' is ' + reason[kind] + '.</p>';
    button = action('Open processor · ' + name, lineOptionKey(option), {type: 'alt', full: true});
  }
  return '<div class="line-plan"><b>Processor time for new batches</b>' + content +
    '<small>Estimated with all processors free, powered and supplied. Parts are shared across sites.</small>' + button + '</div>';
}
function openLineOption(key) {
  if (materialsMenu.hidden) return;
  const step = nextPartsStep(game);
  const option = step && processorOptions(game, {batches: partsOrders(game, step, partsPlan(game, step)).work});
  if (!option?.kind || key !== lineOptionKey(option)) {
    materialsSignature = ''; renderMaterials(); toast('The parts plan has changed. Check the new figures.'); return;
  }
  switchWorld(option.site);
  if (option.kind === 'preview') beginPlacement('fabricator');
  else openMachine(option.id);
}
// Three original cutaways for the parts list. Draw them only when it changes.
const PART_SYMBOLS = {
  panels: [19, 13, 7].map(y => '<g transform="translate(0 ' + y + ')"><path fill="#649c9b" d="M4 5l13 5 13-5v4l-13 5L4 9Z"/><path fill="#b5e7db" d="M4 5l13-5 13 5-13 5Z"/><path d="M17 10v4M11 3l12 4"/></g>').join(''),
  precision: '<path stroke-width="3" d="M7 4v26M13 4v26M20 4v26M26 4v26M4 8h26M4 14h26M4 20h26M4 26h26"/><rect fill="#84b5d5" x="6" y="6" width="22" height="22" rx="4"/><rect fill="#f5fbff" x="10" y="10" width="14" height="14" rx="2"/><path fill="#ffc35b" d="m17 12 5 5-5 5-5-5Z"/>',
  modules: '<path fill="#63849d" d="M5 9l12-5 12 5v17l-12 5-12-5Z"/><path fill="#a9cae0" d="M5 9l12 5v17L5 26Z"/><path fill="#f5fbff" d="M5 9l12 5 12-5-12-5Z"/><path stroke="#274356" stroke-width="5" d="M10 15v8M15 17v8M22 17v8M26 15v8"/><path stroke="#fa9845" stroke-width="2.4" d="M10 15v8M15 17v8M22 17v8M26 15v8"/><ellipse fill="#ffcd58" cx="17" cy="9" rx="5" ry="2.2"/>'
};
const batchCount = n => n + (n === 1 ? ' batch' : ' batches');
// Refresh the meters in place. The order buttons must stay underneath
// a pointer while the current batches draw electricity.
const planMeters = [];
let partWaitCost = 0, partWaitAt = -1;
let workQuote = null, workAt = -1;
function quoteForMaterials(step) {
  const plan = partsPlan(game, step), schedule = partsOrders(game, step, plan);
  const fixed = workshopPlan(game);
  const {offer, hold, seconds} = fixed;
  const expansion = !plan.ready && !Object.values(schedule.work).some(Boolean) && workshopExpansion(game, fixed);
  const funding = !plan.ready ? partsFunding(game) : null;
  // A paid batch can overtake a remote one between stock changes. Change
  // the buttons only when the resulting assignment or warning changes.
  const key = [schedule.orders.map(o => o.token).join('/'), offer?.token, expansion?.token, funding?.target.key,
    hold?.site, hold?.id, hold?.key, hold?.reason, !!seconds, Number.isFinite(seconds)].join('|');
  return {plan, schedule, offer, hold, seconds, funding, expansion, key};
}
function workMarkup({offer, hold, seconds, funding, expansion}) {
  const rows = [];
  if (funding) {
    const {target} = funding;
    const what = target.kind === 'research' ? 'Research' : 'Build';
    rows.push('<button class="work-funds" data-action="fund-open"><span><b>' + what + ' · ' + target.name +
      '</b><small>Flux at current sales</small></span><span><b id="work-funding"></b><small>Flux plan ›</small></span></button>');
  }
  if (hold) {
    const name = (ISOTOPES[hold.key] || COMPONENTS[hold.key]).name;
    const reason = {reactor: 'needs a running reactor', power: 'needs power', inputs: 'needs inputs', storage: 'needs storage'}[hold.reason];
    rows.push('<button class="work-hold" data-action="work-hold-' + hold.site + '-' + hold.id + '">' +
      name + ' on ' + siteName(hold.site) + ' ' + reason + '. <b>Inspect ›</b></button>');
  }
  if (expansion) {
    rows.push('<section class="work-share work-expand" aria-label="Extra processor"><b>' +
      COMPONENTS[expansion.key].name + ' · ' + siteName(expansion.site) + '</b>' +
      '<small>Build here, then choose Share work. Times assume full power.</small>' +
      '<div class="work-times"><span>Now</span><i><i></i></i><b id="work-current"></b>' +
      '<span>With one more</span><i><i id="work-extra-bar"></i></i><b id="work-extra"></b></div>' +
      action('Preview processor', 'work-expand-' + expansion.token, {right: money(expansion.price, 0), full: true}) +
      '<small>Only placement costs Flux. Both lines draw power while running.</small></section>');
  }
  if (!offer && seconds) rows.push('<p class="work-total">Fixed orders · ' +
    (Number.isFinite(seconds) ? '<b id="work-finish"></b> at full power' : 'Check inputs, auto sell and power for a finish time.') + '</p>');
  if (offer) {
    const {site, key, jobs, token} = offer;
    const destinations = jobs.map(j => batchCount(j.count) + ' to ' + siteName(j.site));
    const move = jobs.length === 1 && jobs[0].site === site ? batchCount(jobs[0].count) + ' to an idle processor on ' +
      siteName(site) : listText(destinations);
    rows.push('<section class="work-share" aria-label="Share order"><b>' + COMPONENTS[key].name +
      '</b><small>Move ' + move + '. The current batch stays put.</small>' +
      '<div class="work-times"><span>Current order</span><i><i></i></i><b id="work-before"></b>' +
      '<span>Shared</span><i><i id="work-bar"></i></i><b id="work-after"></b></div>' +
      action('Share work', 'share-work-' + token, {right: '<b id="work-saving"></b>', full: true}) +
      '<small>At full power. Same inputs and energy, drawn sooner.</small></section>');
  }
  return rows.join('');
}
function updateWorkQuote() {
  if (!workQuote) return;
  const {offer, seconds, funding, expansion} = workQuote;
  if (expansion) {
    setText('work-current', formatTime(expansion.before));
    setText('work-extra', formatTime(expansion.after));
    setWidth('work-extra-bar', 100 * expansion.after / expansion.before);
  }
  if (funding) setText('work-funding', waitLabel(funding.seconds));
  if (offer) {
    setText('work-before', formatTime(offer.before));
    setText('work-after', formatTime(offer.after));
    setWidth('work-bar', 100 * offer.after / offer.before);
    setText('work-saving', 'Save ' + formatTime(offer.before - offer.after));
  } else if (seconds && Number.isFinite(seconds)) setText('work-finish', formatTime(seconds));
}
function previewWorkLine(key) {
  if (materialsMenu.hidden) return;
  const step = nextPartsStep(game);
  const expansion = step && quoteForMaterials(step).expansion;
  if (!expansion || key !== 'work-expand-' + expansion.token) {
    materialsSignature = ''; renderMaterials(); toast('The order has changed. Check the figures.'); return;
  }
  switchWorld(expansion.site);
  beginPlacement('fabricator');
  if (placement === 'fabricator') { planningProcessor = true; suggestPlanTile(); }
}
function inspectWork(key) {
  if (materialsMenu.hidden) return;
  const {hold} = workshopPlan(game);
  if (!hold || key !== 'work-hold-' + hold.site + '-' + hold.id) {
    materialsSignature = ''; renderMaterials(); return;
  }
  switchWorld(hold.site); openMachine(hold.id);
}
function runLinesMarkup() {
  const rows = [];
  planMeters.length = 0;
  for (const site in game.worlds) {
    const floor = game.worlds[site];
    for (const b of floor.buildings) {
      if (b.type !== 'fabricator' || (!b.batchesLeft && !(b.status === 'running' && b.recipe === 'modules'))) continue;
      const id = 'order-line-' + site + '-' + b.id;
      const mode = b.batchesLeft ? batchCount(b.batchesLeft) + ' left' : b.repeat ? 'Continuous' : 'Single batch';
      const next = b.next && (b.repeat || b.batchesLeft) ? ' · then ' + COMPONENTS[b.next].name.toLowerCase() : '';
      rows.push('<button class="order-line" data-action="' + id + '"><span><b>' + COMPONENTS[b.recipe].name +
        '</b> · ' + WORLDS[site].name + '<small>' + mode + next + '</small></span><span id="' + id +
        '-state"></span><i aria-hidden="true"><i id="' + id + '-meter"></i></i></button>');
      planMeters.push({floor, b, meter: id + '-meter', label: id + '-state'});
    }
  }
  return rows.length ? '<div class="order-lines">' + rows.join('') + '</div>' : '';
}
function updatePlanMeters() {
  if (partWaitCost && (partWaitAt < 0 || currentTime - partWaitAt >= 1)) {
    const wait = fluxWaitText(game, partWaitCost);
    setText('plan-wait', money(partWaitCost - game.bank.flux, 0) + ' to go · ' + (wait || 'No net income'));
    partWaitAt = currentTime;
  }
  for (const {floor, b, meter, label} of planMeters) {
    const full = componentBatchEnergy(b.recipe);
    const draw = productionRate(floor, COMPONENTS[b.recipe]) * floorShare(floor) * (b.supply ?? 1);
    const remaining = Math.ceil((full - b.progress) / draw);
    setWidth(meter, 100 * b.progress / full);
    setText(label, b.status === 'paused' ? 'Paused' : fabricatorHold(floor, b) ? 'Needs inputs' :
      draw > 0 ? formatTime(remaining) + ' this batch' : 'Needs power');
  }
}
function openOrderLine(key) {
  if (materialsMenu.hidden) return;
  for (const {floor, b} of planMeters) {
    if (key !== 'order-line-' + floor.world + '-' + b.id || !floor.buildings.includes(b)) continue;
    switchWorld(floor.world);
    openMachine(b.id);
    return;
  }
}
function partStock(bill, stock) {
  const marks = Object.keys(bill).map(key => {
    const have = stock[key], want = bill[key], ready = have >= want;
    return '<div class="part-tally' + (ready ? ' complete' : '') + '"><svg viewBox="0 0 34 34" stroke="#284559" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">' +
      PART_SYMBOLS[key] + '</svg><span>' + COMPONENTS[key].name + '<b>' + have + ' / ' + want + (ready ? ' ✓' : '') +
      '</b></span><i aria-hidden="true"><i style="width:' + Math.min(100, have * 100 / want) + '%"></i></i></div>';
  }).join('');
  return '<div class="part-stock">' + marks + '</div>';
}
function batchButtons(orders) {
  const actions = orders.map(({key, count, jobs, token, seconds}) => {
    const sites = [...new Set(jobs.map(j => WORLDS[j.site].name))];
    const places = jobs.length + (jobs.length === 1 ? ' processor' : ' processors') + ' · ' + sites.join(', ');
    const changing = [...new Set(jobs.filter(j => j.active && j.recipe !== key).map(j => COMPONENTS[j.recipe].name.toLowerCase()))];
    const detail = seconds ? 'At full power with all inputs available.' : !count ? 'Keep precision components for construction. No further modules will start.' :
      (changing.length ? 'Switch from ' + listText(changing) + ' after any current batch.' : 'Stops when the order is complete.');
    const label = count ? 'Order ' + batchCount(count) : jobs.some(j => j.begun) ? 'Finish and stop' : 'Stop repeating';
    return '<div class="batch-row"><div><b>' + COMPONENTS[key].name + '</b>' +
      '<small>' + places + '</small><small>' + detail + '</small></div>' +
      action(label, 'run-parts-' + token, seconds ? {right: formatTime(seconds)} : {}) + '</div>';
  });
  return actions.length ? '<div class="batch-orders">' + actions.join('') + '</div>' : '';
}
function aheadMarkup(first) {
  const ahead = buildAhead(game, first);
  if (!ahead) return '';
  const {second, next, spare, plan, schedule, waiting} = ahead;
  const name = MACHINES[second.key].name + (second.at ? ' on ' + siteName(second.at) : '');
  const missing = ISOTOPE_KEYS.filter(key => plan.missing[key]).map(key => plan.missing[key] + ' ' + ISOTOPES[key].name);
  const job = schedule.orders.length > 0;
  const needsLine = !job && !waiting && COMPONENT_KEYS.some(key => schedule.work[key]);
  const icon = done(state, MACHINES[second.key].tech) ? second.key : 'fabricator';
  const note = plan.ready ? 'Both buildings have all their parts.' :
    'Spare stock after the current build. Only idle processors take these orders.';
  return '<section class="ahead-plan" aria-label="Build ahead"><div class="ahead-title"><canvas aria-hidden="true" data-machine="' +
    icon + '"></canvas><div><span class="section-label">BUILD AHEAD</span><strong>' + name + '</strong><small>' + note +
    '</small></div></div>' + (plan.ready ? '' : partStock(next, spare) +
    (waiting ? '<p>Finish the extra precision components before ordering modules.</p>' : '') +
    (missing.length ? '<p>Still needed from isotope labs · ' + missing.join(' · ') + '</p>' : '') +
    (plan.atRisk.length ? '<p class="plan-warning">Check KEEP for ' + listText(plan.atRisk.map(key => ISOTOPES[key].name)) + ' before auto sell uses these inputs.</p>' : '') +
    batchButtons(schedule.orders) +
    (needsLine ? '<p>Free a processor or check the orders above.</p>' : '') +
    (job ? '<small>Orders use shared stock as each batch starts. Parts are counted here but are not locked.</small>' : '')) + '</section>';
}
function partsOrderMarkup(plan, {orders, booked, pending}) {
  const assigned = [];
  for (const key of COMPONENT_KEYS) {
    if (booked[key]) assigned.push(batchCount(booked[key]) + ' of ' + COMPONENTS[key].name.toLowerCase());
    if (pending.has(key)) assigned.push(COMPONENTS[key].name + ' paused or queued');
  }
  return partStock(plan.bill, game.components) + workMarkup(workQuote) + batchButtons(orders) + runLinesMarkup() +
    (assigned.length ? '<p><b>Queued after current batches</b> · ' + assigned.join(' · ') + '</p>' : '') +
    (orders.length ? '<small>Orders finish any batch under way first. Each new batch waits for its inputs and electricity. Change the mode on a processor to end its order.</small>' : '');
}
function runPartsOrder(token, sharing = false) {
  if (materialsMenu.hidden) return;
  const accepted = sharing ? shareWork(game, token) : placePartsOrder(game, token);
  materialsSignature = '';
  renderMaterials();
  if (!accepted) { toast('The parts plan changed. Check the updated order.'); return; }
  sound('ui'); toast(sharing ? 'Order shared · processors stop when finished' : 'Order set · the selected processors will stop automatically');
  saveGame();
}
function planBuildSite(step) {
  // Leave the location of a fusion investment to the player.
  return step.at || MACHINES[step.key].world || game.current;
}
function previewPlanBuild(key) {
  if (materialsMenu.hidden) return;
  const step = nextPartsStep(game), site = step && planBuildSite(step);
  if (!step || key !== step.key + '-' + site || constructionBlocker(game.worlds[site], step.key) ||
      game.bank.flux < constructionPrice(game, step.key)) {
    materialsSignature = ''; renderMaterials(); toast('The parts plan changed. Check the current build.'); return;
  }
  switchWorld(site);
  beginPlacement(step.key);
  if (placement) suggestPlanTile();
}
// A site usually opens over the reactor in the middle of the plant.
// Look around the visible centre for a free footprint, favouring a spot
// in front of the machines. The normal pointer and arrow keys take over.
function suggestPlanTile() {
  const half = MACHINES[placement].size / 2;
  const cx = width * .5, cy = hudHeight + (height - hudHeight) * .55;
  const [wx, wy] = world(cx, cy).map(v => Math.round(v - half));
  let distance = Infinity;
  for (let x = wx - 10; x <= wx + 10; x++) for (let y = wy - 10; y <= wy + 10; y++) {
    const [px, py] = screen(x + half, y + half);
    const d = (px - cx) ** 2 + (py - cy) ** 2;
    if (d >= distance || validPlacement(state, placement, x, y, occupancy)) continue;
    distance = d;
    placementTile = [x, y];
  }
}
function partsPlanMarkup(step) {
  if (!step) return '';
  const {plan, schedule, hold} = workQuote;
  const title = MACHINES[step.key].name + (step.at ? ' on ' + siteName(step.at) : '');
  const early = earlyPartsPlan(game);
  const lines = [partsOrderMarkup(plan, schedule)];
  if (plan.ready) {
    const site = planBuildSite(step), cost = constructionPrice(game, step.key);
    const reason = constructionBlocker(game.worlds[site], step.key);
    lines.push('<p>All parts are in stock.</p>');
    if (reason) lines.push('<small>' + reason + '</small>');
    else if (game.bank.flux >= cost) lines.push(action('Preview on ' + siteName(site), 'plan-build-' + step.key + '-' + site,
      {right: money(cost, 0), type: 'alt', full: true}));
    else {
      partWaitCost = cost;
      lines.push('<small id="plan-wait"></small>' +
        action('View Flux plan', 'fund-open', {right: 'Build cost · ' + money(cost, 0), type: 'alt', full: true}));
    }
    lines.push(aheadMarkup(step));
  } else {
    const jobs = COMPONENT_KEYS.filter(key => schedule.work[key]).map(key =>
      schedule.work[key] + ' × ' + COMPONENTS[key].name.toLowerCase());
    const feed = ISOTOPE_KEYS.filter(key => plan.missing[key]).map(key =>
      plan.missing[key] + ' ' + ISOTOPES[key].name + ' (' + plan.labBatches[key] + ' ' + (plan.labBatches[key] === 1 ? 'batch' : 'batches') + ')');
    if (jobs.length) lines.push('<p><b>New processor batches</b><br>' + jobs.join(' · ') + '</p>');
    if (feed.length) {
      lines.push('<p><b>Extra isotopes</b><br>' + feed.join(' · ') + '</p>');
      if (early) lines.push('<small>These are totals. Make a few batches at a time and feed them into processors to free up storage.' +
        (plan.missing.i131 ? ' Iodine-131 needs a running reactor on the same site as its lab.' : '') + '</small>');
    }
    else if (!hold && jobs.length) lines.push('<p>Enough isotope supply for these batches.</p>');
    else if (!hold && !workQuote.seconds) lines.push('<p>Remaining parts are in production.</p>');
    if (plan.atRisk.length) lines.push('<p class="plan-warning">Check KEEP for ' +
      listText(plan.atRisk.map(key => ISOTOPES[key].name)) + '. Auto sell could use these inputs.</p>');
    lines.push('<small>Includes inputs for modules. Counts stock and batches already running on all sites. Nothing is reserved.</small>');
    if (jobs.length) lines.push(processorMarkup({batches: schedule.work}));
  }
  if (early) {
    const open = $('early-parts')?.open ? ' open' : '';
    return '<details id="early-parts" class="parts-plan"' + open + '><summary>Plan ahead for the ' + title.toLowerCase() +
      '</summary><p>Prepare parts while you research. Each order covers one recipe. Precision components go into modules.</p>' + lines.join('') + '</details>';
  }
  return '<section class="parts-plan" aria-label="Parts plan"><span class="section-label">NEXT BUILD · PARTS PLAN</span>' +
    '<strong>' + title + '</strong>' + lines.join('') + '</section>';
}
function planSignature(step) {
  if (!step) return '';
  const site = planBuildSite(step);
  let key = step.key + '/' + earlyPartsPlan(game) + '/' + site + '/' + (game.bank.flux >= constructionPrice(game, 'fabricator')) +
    '/' + (game.bank.flux >= constructionPrice(game, step.key)) + '/' + game.done.length + '/' + !!game.milestones.positive;
  for (const id in game.worlds) {
    const floor = game.worlds[id];
    key += '/' + id + '/' + floorShare(floor) + '/' + processorSupply(floor);
    for (const b of floor.buildings) {
      if (b.type === 'fabricator') key += '/' + b.id + ':' + processorIssue(floor, b) +
        ':' + b.recipe + ':' + b.next + ':' + b.repeat + ':' + b.batchesLeft;
      if ((b.type === 'fabricator' || b.type === 'isotope') && b.status === 'running' && b.progress > 0) key += '/' + b.recipe;
    }
  }
  return key;
}
function factoryNotice() {
  const speed = productionSpeed(state);
  if (speed === 1) return '';
  const module = COMPONENTS.modules;
  const timing = formatTime(Math.ceil(productionTime(state, module)));
  const detail = done(state, 'teleportField') ?
    'One module takes ' + timing + ' at ' + powerText(productionRate(state, module)) +
      ' on a full-speed site. The shorter batch still uses ' + energyText(componentBatchEnergy('modules')) + '.' :
    'Energy per batch stays the same.' + (done(state, 'quantumTransport') ?
      ' Research ' + TECH.teleportField.name + ' for faster production.' : '');
  return '<div class="factory-boost"><b>Production ×' + Number(speed.toFixed(4)) +
    '</b><span>Isotope labs and materials processors need enough power. ' + detail + '</span></div>';
}
function renderMaterials() {
  if (materialsMenu.hidden) return;
  const time = plantTime(game);
  const stores = storageFacilities();
  const step = nextPartsStep(game);
  const signature = planSignature(step) + '|' + componentSignature() + '|' + fuelSignature() + '|' + marketMinute(time) + '|' + ISOTOPE_KEYS.map(key => game.materials[key] + ':' + orderSignature(key)).join('|') + '|' + isotopeCapacity(state) + '|' +
    stores.map(({b}) => b.level + ':' + (upgradeInfo(state, b)?.cost <= game.bank.flux)).join(',');
  const refresh = signature !== materialsSignature || workAt < 0 || currentTime - workAt >= 1;
  const lastKey = workQuote?.key;
  if (refresh) {
    workQuote = step ? quoteForMaterials(step) : null;
    workAt = currentTime;
  }
  if (signature === materialsSignature && lastKey === workQuote?.key) {
    if (refresh) updateWorkQuote();
    updatePlanMeters(); return;
  }
  planMeters.length = 0;
  materialsSignature = signature;
  partWaitCost = 0; partWaitAt = -1;
  const rows = ISOTOPE_KEYS.map(key => {
    const item = ISOTOPES[key], owned = game.materials[key], price = isotopePrice(game, key, time);
    const sell = [[1, '1'], [10, '10'], [Infinity, 'all']].map(([count, label]) => {
      const quote = isotopeQuote(game, key, count), allowed = owned > 0 && (count === Infinity || owned >= count);
      return action('Sell ' + (label === 'all' ? 'all' : label), 'materials-sell-' + key + '-' + label,
        {type: 'alt', disabled: !allowed, right: allowed ? money(quote.proceeds, 0) : ''});
    }).join('');
    const change = price / item.price - 1, trend = change > .005 ? 'up' : change < -.005 ? 'down' : '';
    return '<div class="material-row"><span class="recipe-symbol">' + item.symbol + '</span><div class="material-name"><strong>' + item.name + '</strong>' +
      '<small>' + money(price) + ' per unit</small></div><div class="material-figure"><b>' + compact(owned) + '</b><small>IN STOCK</small></div>' +
      '<div class="material-figure"><b>' + money(owned * price, 0) + '</b><small>VALUE</small></div><div class="material-sell">' + sell + '</div>' +
      '<div class="material-market"><canvas class="history material-chart" id="material-chart-' + key + '" width="520" height="64" aria-label="' + item.name +
      ' price over the last hour"></canvas><div class="material-quote"><span><small>NOW</small><b>' + money(price) + '</b></span><span><small>BASE</small><b>' +
      money(item.price) + '</b></span><span class="' + trend + '"><small>VS BASE</small><b>' + (change >= 0 ? '+' : '') + (change * 100).toFixed(1) + '%</b></span></div></div>' +
      orderMarkup(key) + '</div>';
  }).join('');
  const isotopes = isotopesShown();
  materialsMenu.innerHTML = heading('Materials', MACHINES.isotope.color) + '<div class="panel-body">' +
    '<div class="tech-header"><h2>Materials</h2><span>' + (isotopes ? 'COLLECTION VALUE ' + money(materialsValue(game), 0) : fuelShown() ? 'FUSION FUEL' : 'COMPONENTS') + '</span></div>' +
    factoryNotice() +
    partsPlanMarkup(step) +
    (isotopes ? '<p>Isotopes made by isotope laboratories on every floor, kept in one stock for the whole plant. Keep them, or sell them for Flux at the price shown on each button. Prices change once a minute, wandering up to a quarter either side of the base price and always drifting back towards it. The charts show the last hour. An automatic sell order sells everything above its reserve whenever the price is at or above its minimum, checked every ' + ISOTOPE_ORDERS.interval + ' seconds, on every floor and while the game is closed.</p>' +
    // Late on, an isotope laboratory's sales are a fraction of a per cent of
    // the plant's income (beta), so say what isotopes are for by then.
    (done(state, 'materialProcessing') ? '<p>Now that materials processors can be built, isotopes matter mainly as their inputs for components: a laboratory\'s sales are small beside a large plant\'s electricity.</p>' : '') +
    '<p class="keep-legend"><span class="keep-tag">TEMPORARY</span> Lost if you begin again with Scientific Legacy. Isotope sales are not electricity sales: they do not count towards Legacy or programme objectives.</p>' +
    storageMarkup(stores) + '<div class="material-list">' + rows + '</div>' : '') + componentMarkup() + fuelMarkup() + '</div>';
  for (const canvas of materialsMenu.querySelectorAll('.ahead-title canvas')) drawPreview(canvas, canvas.dataset.machine);
  updateWorkQuote();
  updatePlanMeters();
  if (isotopes) for (const key of ISOTOPE_KEYS) drawMaterialChart(key, time);
}
/* An isotope's automatic sell order: on or off, the lowest price it takes,
   how many to keep back, how many it would sell now, and what it is doing. */
const ORDER_STATUS = {disabled: 'DISABLED', price: 'WAITING FOR PRICE', stock: 'WAITING FOR STOCK', selling: 'SELLING'};
function orderSignature(key) {
  const order = game.isotopeOrders.items[key];
  return order.on + ':' + order.min + ':' + order.reserve + ':' + order.sold + ':' + orderStatus(game, key);
}
function orderMarkup(key) {
  const order = game.isotopeOrders.items[key], base = ISOTOPES[key].price, status = orderStatus(game, key);
  const share = Math.round((order.min / base - 1) * 100), rules = ISOTOPE_ORDERS;
  const step = (label, change, disabled, name) => '<button class="order-step" data-action="materials-order-' + key + '-' + change + '"' +
    (disabled ? ' disabled' : '') + ' aria-label="' + name + '">' + label + '</button>';
  return '<div class="material-order ' + status + '"><span class="order-label">AUTO SELL</span>' +
    '<button class="order-toggle' + (order.on ? ' on' : '') + '" data-action="materials-order-' + key + '-toggle" aria-pressed="' + order.on + '">' + (order.on ? 'ON' : 'OFF') + '</button>' +
    '<span class="order-field"><small>MIN PRICE</small><span class="order-stepper">' + step('−', 'price-down', order.min <= base * rules.lowest + .005, 'Lower the minimum price') +
      '<b>' + money(order.min) + '</b>' + step('+', 'price-up', order.min >= base * rules.highest - .005, 'Raise the minimum price') + '</span><em>' + (share >= 0 ? '+' : '') + share + '% of base</em></span>' +
    '<span class="order-field"><small>KEEP</small><span class="order-stepper">' + step('−', 'reserve-down', order.reserve <= 0, 'Keep fewer back') +
      '<b>' + amount(order.reserve) + '</b>' + step('+', 'reserve-up', order.reserve >= rules.reserveMost, 'Keep more back') + '</span><em>units in reserve</em></span>' +
    '<span class="order-field"><small>ELIGIBLE</small><b>' + amount(orderEligible(game, key)) + '</b><em>' + (order.sold ? amount(order.sold) + ' sold · ' + money(order.earned, 0) : 'none sold yet') + '</em></span>' +
    '<span class="order-status">' + ORDER_STATUS[status] + '</span></div>';
}
function changeOrder(spec) {
  const key = ISOTOPE_KEYS.find(name => spec.startsWith(name + '-'));
  if (!key || !setIsotopeOrder(game, key, spec.slice(key.length + 1))) return;
  sound('ui'); materialsSignature = ''; renderMaterials(); saveGame();
}
/* One isotope's price over the last hour, on a fixed scale of a quarter
   either side of base, with base as a dashed line through the middle. */
const materialHistory = new Float64Array(ISOTOPE_MARKET.history);
function drawMaterialChart(key, time) {
  const graph = $('material-chart-' + key);
  if (!graph) return;
  const g = graph.getContext('2d'), w = graph.width, h = graph.height, base = ISOTOPES[key].price, limit = ISOTOPE_MARKET.limit;
  const n = isotopeHistory(game, key, materialHistory, time).length;
  const x = i => 6 + i * (w - 12) / (n - 1), y = price => h / 2 - (price / base - 1) / limit * (h / 2 - 6);
  g.clearRect(0, 0, w, h);
  g.setLineDash([5, 5]); g.strokeStyle = '#9aa99c'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(x(0), h);
  for (let i = 0; i < n; i++) g.lineTo(x(i), y(materialHistory[i]));
  g.lineTo(x(n - 1), h); g.closePath(); g.fillStyle = '#b7d2b25a'; g.fill();
  g.beginPath();
  for (let i = 0; i < n; i++) g[i ? 'lineTo' : 'moveTo'](x(i), y(materialHistory[i]));
  g.strokeStyle = '#447c64'; g.lineWidth = 2.6; g.stroke();
  g.beginPath(); g.arc(x(n - 1), y(materialHistory[n - 1]), 4, 0, Math.PI * 2); g.fillStyle = '#446f54'; g.fill();
}
/* Every isotope storage facility on every floor, for the Materials panel. */
function storageFacilities() {
  return Object.entries(game.worlds).flatMap(([world, floor]) => floor.buildings.filter(b => b.type === 'isostore').map(b => ({world, floor, b})));
}
function storageMarkup(stores) {
  const capacity = isotopeCapacity(state), used = isotopeStock(game.materials), full = used >= capacity;
  const list = stores.map(({world, floor, b}) => {
    const next = upgradeInfo(floor, b);
    return '<div class="store-row"><span>' + WORLDS[world].name + ' · ' + machineStage(b) + ' · ' + amount(storeCapacity(b)) + ' units</span>' +
      (next ? action(next.name.replace('Fit ', '').replace(' compartments', ''), 'materials-upgrade-' + world + '-' + b.id,
        {type: 'alt', disabled: next.cost > game.bank.flux, right: money(next.cost, 0)}) : '<small>MK-IV</small>') + '</div>';
  }).join('');
  return '<div class="store-box' + (full ? ' full' : '') + '"><div class="store-head"><span class="section-label">ISOTOPE STORAGE: ' +
    amount(used) + ' / ' + amount(capacity) + ' UNITS</span><span class="section-label">' + amount(Math.max(0, capacity - used)) + ' FREE</span></div>' +
    '<div class="storage-meter"><i style="width:' + Math.min(100, used / capacity * 100) + '%"></i></div>' +
    (full ? '<p class="store-warning">Storage is full. Laboratories wait, drawing nothing, until isotopes are sold or more storage is built.</p>' : '') +
    (list || '<p class="store-hint">' + ISOTOPE_SHELF + ' units on the laboratories\' racks. Build an isotope storage facility (' + money(MACHINES.isostore.cost, 0) +
      ', from Construct) for 100 more; each can be upgraded to 2,000.</p>') + '</div>';
}
function upgradeStore(spec) {
  const [world, id] = spec.split('-'), floor = game.worlds[world], b = floor?.buildings.find(item => item.id === Number(id));
  if (!b || (b.type !== 'isostore' && b.type !== 'fuelproc') || !upgradeBuilding(floor, b)) return;
  if (floor === state) machineLanded(b.id, 8);
  sound('buy'); toast(WORLDS[world].name + (b.type === 'fuelproc' ? ' fuel processor tanks upgraded to ' : ' isotope store upgraded to ') + machineStage(b));
  materialsSignature = ''; renderMaterials(); saveGame();
}
function sellMaterial(spec) {
  const cut = spec.lastIndexOf('-'), key = spec.slice(0, cut), label = spec.slice(cut + 1);
  const sale = sellIsotopes(game, key, label === 'all' ? Infinity : Number(label));
  if (!sale.count) return;
  sound('sell'); toast('Sold ' + sale.count + ' ' + ISOTOPES[key].name + ' for ' + money(sale.proceeds, 0));
  materialsSignature = ''; renderMaterials(); saveGame();
}
$('materials-button').addEventListener('click', openMaterials);

/* Legacy. The button appears once the first point is in sight. */
let legacyConfirming = false, legacySignature = '';
const legacyOrder = [];
let legacyBranch = 'core';
const percent = fraction => '+' + Math.round(fraction * 100) + '%';
function updateLegacy() {
  const pending = legacyPending(game), button = $('legacy-button');
  const known = legacyKnown();
  button.hidden = !known;
  // Gold only once beginning again would raise income by about a fifth
  // (beta): the first point is worth 4% and turned it gold about an hour in.
  // On later runs it waits for the teleport network too (3.0 beta 3).
  button.classList.toggle('ready', legacyReady(game));
  if (known) setText('legacy-button', pending ? 'LEGACY +' + pending : 'LEGACY');
  if (!legacyMenu.hidden) renderLegacy();
}
function openLegacy() {
  cancelRelocation();
  if (!legacyMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(legacyMenu); legacyMenu.hidden = false;
  legacyConfirming = false; legacySignature = ''; legacyOrder.length = 0; legacyBranch = 'core'; legacyMenu.scrollTop = 0;
  renderLegacy(); sound('ui');
}
// Keep the two sources separate. A disconnected network can show a
// potential reward, but only a live link contributes to the reset offer.
function legacyReceipt(sales, pending, linked) {
  const rule = ECONOMY.networkReward, bonus = pending - sales, available = legacyLinkReward(sales);
  if (!networkRewardUnlocked(game)) return '<div class="legacy-receipt"><div><span>Electricity sales</span><b>+' +
    sales + ' PT</b></div><small>From rank ' + rule.rank + ', a linked teleport network adds up to ' + rule.limit +
    ' points when you begin again.</small></div>';
  const label = linked ? 'Network linked' : 'Network offline';
  const hint = linked ? 'Keep the link until you begin again.' :
    (available ? 'Charge the hub and a terminal to add ' + available + ' more.' : 'Charge the hub and a terminal to qualify.');
  const markers = Array.from({length: rule.limit}, (_, i) =>
    '<i class="' + (i < bonus ? 'paid' : i < available ? 'potential' : '') + '"></i>').join('');
  return '<div class="legacy-receipt' + (linked ? ' linked' : '') + '">' +
    '<div><span>Electricity sales</span><b>+' + sales + ' PT</b></div>' +
    '<div><span>' + label + '</span><b>+' + bonus + ' PT</b></div>' +
    '<div class="legacy-meter" aria-hidden="true">' + markers + '</div>' +
    '<small>Earn 1 extra point for every ' + rule.perPoint + ' sales points this run, up to ' + rule.limit + '. ' + hint + '</small></div>';
}
function finalPerkHints(preview, pending) {
  const line = (label, shop, keys) => {
    if (!keys.length) return '';
    const price = perkCost(shop, keys[0]);
    const same = keys.every(key => perkCost(shop, key) === price);
    const cost = same ? ' · ' + price + ' PT' + (keys.length > 1 ? ' each' : '') : '';
    const names = keys.map(key => PERKS[key].name + (same ? '' : ' (' + perkCost(shop, key) + ' PT)'));
    return '<div class="legacy-finals"><b>' + label + cost + '</b><br>' + names.join(' · ') + '</div>';
  };
  const {planned, now, next, later} = finalPerkChoices(game, preview, pending);
  if (preview) return line('Add to this plan', preview, planned);
  return line('Buy now', game, now) + (next ? line('Plan for next run', next, later) : '');
}
function renderLegacy() {
  const legacy = game.legacy, pending = legacyPending(game), sales = legacySalesPending(game), linked = networkLinked(game);
  const target = !legacyConfirming && linked && finalPerkTarget(game);
  // The figures as the panel prints them (2.9.2), not to the unit.
  const signature = [pending, sales, linked, !legacyConfirming && perkBlocker(game, 'rTheory'), legacyBranch, legacy.rank, legacy.points, legacy.total, legacyOrder.join(), legacyConfirming, game.done.length, JSON.stringify(legacy.perks), money(materialsValue(game), 0),
    gramsText(game.fuel.deuterium), gramsText(game.fuel.tritium), amount(componentTotal()), Object.keys(game.worlds).length, anyFloorHas(game, 'fusionplant'), !!hubOf(game),
    !!game.milestones.sustained, !!game.milestones.positive, FUSION_EXPERIMENT_KEYS.some(key => game.fusionExperiments.levels[key]), legacyReady(game)].join('|');
  if (signature !== legacySignature) {
    legacySignature = signature;
    const readyAt = legacyReadyAt(game), later = legacy.resets > 0;
    const goldText = legacyReady(game) ? '' : '. Gold at +' + readyAt + ' points' +
      (later && !linked ? ' with two linked sites' : '') + '.';
    const offer = pending ?
      '<strong>+' + pending + ' point' + (pending === 1 ? '' : 's') + '</strong> · bonus rises from ' + percent(legacyBonus(game)) +
        ' to ' + percent(legacyBonus(game, pending)) + goldText : 'Nothing yet.';
    const receipt = linked || later || done(state, 'tokamakDesign') ? legacyReceipt(sales, pending, linked) : '';
    const ahead = [!game.worlds.seren && 'Dogger Park', !game.worlds.corran && 'the Gobi Desert', !anyFloorHas(game, 'fusionplant') && 'commercial fusion',
      !hubOf(game) && 'teleportation'].filter(Boolean);
    const aheadText = ahead.length ? '<p class="legacy-worth">Still ahead this run · ' + listText(ahead) +
      '. Your sales count across all runs.</p>' : '';
    const kept = Object.keys(FUSION_MILESTONES).filter(key => game.milestones[key]);
    const preview = legacyConfirming ? legacyPreview(game, legacyOrder) : null;
    const finals = finalPerkHints(preview, pending);
    const forecast = target ? '<div class="legacy-target"><b>' + target.gap +
      ' PT short of ' + (target.keys.length === 1 ? PERKS[target.keys[0]].name : 'a final perk') +
      ' on reset</b><br><span id="legacy-target-time"></span></div>' : '';
    const shop = preview || game;
    const available = shop.legacy.points;
    const changes = legacyOrder.length && preview ? Object.entries(PERKS).filter(([id]) => legacyOrder.includes(id))
      .map(([id, perk]) => perk.name + ' ' + perkLevel(shop, id)).join(' · ') : '';
    const branches = Object.entries(LEGACY_BRANCHES).map(([id, name]) => {
      let levels = 0, owned = 0;
      for (const key in PERKS) if ((PERKS[key].branch || 'core') === id) {
        levels += PERKS[key].costs.length;
        owned += perkLevel(shop, key);
      }
      return '<button data-action="branch-' + id + '" aria-pressed="' + (legacyBranch === id) + '">' +
        name + ' <small>' + owned + '/' + levels + '</small></button>';
    }).join('');
    const perks = Object.entries(PERKS).map(([key, perk]) => {
      if ((perk.branch || 'core') !== legacyBranch) return '';
      const level = perkLevel(shop, key), cost = perkCost(shop, key);
      // The preview has already applied the chosen levels. Show just the
      // newly selected costs separately from the price of the next one.
      const owned = perkLevel(game, key), planned = level > owned;
      const selected = planned ? perk.costs.slice(owned, level).reduce((sum, price) => sum + price, 0) : 0;
      const blocker = cost === null ? '' : perkBlocker(shop, key);
      const missing = cost - available;
      const reason = blocker || (missing > 0 ? missing + ' more point' + (missing === 1 ? '' : 's') + ' needed' : '');
      const price = cost === null ? 'DONE' : (planned ? 'NEXT ' : '') + cost + ' PT';
      return '<button class="perk' + (planned ? ' planned' : '') + '" data-action="' + (preview ? 'plan-' : 'perk-') + key + '"' +
        (cost === null || reason ? ' disabled' : '') + '>' +
        '<span><strong>' + perk.name + '</strong><small>' + perk.text + '</small><small class="build-rule">LEVEL ' + level + ' OF ' +
        perk.costs.length + (planned ? ' · ' + selected + ' PT PLANNED' : '') + (perk.capstone ? ' · FULL BRANCH' : '') +
        (key === 'seed' ? ' · ' + (cost !== null ? 'NEXT ' + money(perk.flux[level + 1], 0) : money(perk.flux[level], 0)) : '') + '</small>' +
        (reason ? '<small class="perk-reason">' + (planned ? 'Next level · ' : '') + reason + '</small>' : '') + '</span>' +
        '<span class="build-price">' + price + '</span></button>';
    }).join('');
    const focused = document.activeElement?.dataset?.action;
    const scroll = legacyMenu.scrollTop;
    const rankNote = anyFloorHas(game, 'fusionplant') ? (preview ? 'Includes this run’s commercial fusion reactor.' : 'Begin again now to gain one rank.') :
      'Have a commercial fusion reactor on any floor when you begin again to gain one rank.';
    const shopList = '<p class="legacy-rank"><b>RANK ' + shop.legacy.rank + '</b> · ' + rankNote + '</p>' +
      '<div class="legacy-branches" role="group" aria-label="Perk branches">' + branches + '</div>' +
      '<div class="build-list perk-list">' + perks + '</div>';
    const balance = available + (preview ? ' PT LEFT' : ' PT SAVED');
    const title = heading('Legacy <b class="legacy-balance" aria-live="polite">' + balance + '</b>', '#b08a3c');
    if (preview) {
      legacyMenu.innerHTML = title + '<div class="panel-body"><h2>Plan your next run</h2>' +
        '<p>Choose perks to start with. Nothing is spent until you confirm. Unspent points carry over.</p>' +
        '<div class="legacy-plan"><strong>' + (legacy.points + pending - available) + ' PT PLANNED</strong><span>' +
        legacy.points + ' saved + ' + pending + ' earned</span>' +
        (networkRewardUnlocked(game) ? '<small>' + sales + ' from sales · ' + (pending - sales) + ' from the network</small>' : '') + '<p>' + money(preview.startFlux, 0) + ' starting Flux · ' +
        preview.kept.length + ' technologies kept' + (perkLevel(shop, 'mWorks') ? ' · ' + partsText(preview.startParts) : '') + '</p>' + (changes ? '<small>' + changes + '</small>' : '') + '</div>' +
        '<div class="settings-row">' + action('Undo last', 'legacy-undo', {type: 'alt', disabled: !legacyOrder.length}) +
        action('Clear plan', 'legacy-clear', {type: 'alt', disabled: !legacyOrder.length}) + '</div>' + finals + shopList +
        '<p class="legacy-worth">Beginning again clears all floors, stock, projects and Common and Uncommon discoveries. On a saved plant you can undo this in Backups.</p>' +
        '<div class="settings-row legacy-actions">' + action('Keep this plant', 'legacy-cancel', {type: 'alt'}) +
        action('Yes, begin again', 'legacy-confirm', {type: 'danger'}) + '</div></div>';
    } else legacyMenu.innerHTML = title + '<div class="panel-body"><h2>Begin again</h2>' +
      '<p>Plan your perks before starting a new plant.</p>' +
      stats([['POINTS EARNED', 'legacy-total', legacy.total], ['BONUS NOW', 'legacy-bonus', percent(legacyBonus(game))], ['RUNS', 'legacy-runs', legacy.resets + 1]]) +
      '<p class="legacy-worth">Every point is worth +' + Math.round(ECONOMY.legacyPointBonus * 100) +
      '% electricity, +' + Math.round(ECONOMY.legacyPointBonus * 100) + '% sale value and +' + Math.round(ECONOMY.legacyPointBonus * 100) + '% research speed, on every floor, for good.</p>' +
      '<span class="section-label">IF YOU BEGAN AGAIN NOW</span><p>' + offer + '</p>' + receipt +
      '<div class="inline-status" id="legacy-next"></div>' + aheadText + finals + forecast +
      '<div class="settings-row">' + action('Plan next run', 'legacy-begin', {full: true, disabled: !pending, right: pending ? '+' + pending + ' PT' : ''}) + '</div>' +
      '<div class="legacy-lists"><div><span class="section-label">YOU LOSE</span><ul><li>Every machine on every floor</li><li>Technologies outside your archive</li><li>Common and Uncommon discoveries</li><li>The other floors, until researched again</li><li>Flux in the bank</li><li>A running experiment or uncollected result, not refunded</li>' +
      '<li>Programme rewards. You return to Stage 1</li>' +
      (FUSION_EXPERIMENT_KEYS.some(key => game.fusionExperiments.levels[key]) ? '<li>Fusion experiment results</li>' : '') +
      (done(state, 'isotopes') || materialsValue(game) > 0 ? '<li>Isotopes in stock, worth ' + money(materialsValue(game), 0) + ' now, and any batch being made</li>' : '') +
      (componentsShown() ? '<li>Manufactured components in stock (' + amount(componentTotal()) + '), research precision and every reactor fitting</li>' : '') +
      (fuelShown() ? '<li>Fusion fuel in stock, ' + gramsText(game.fuel.deuterium) + ' of deuterium and ' + gramsText(game.fuel.tritium) + ' of tritium, and every processor with its tanks</li>' : '') +
      (game.worlds.seren ? '<li>Weather protection on every floor, and the Central Teleporter and terminals with them</li>' : '') + '</ul></div>' +
      '<div><span class="section-label">YOU KEEP</span><ul><li>Legacy points and perks</li><li>Anything read in the Library</li><li>Rare and rarer discoveries</li>' +
      (kept.length ? '<li>' + (kept.length > 1 ? 'Both fusion milestones: the commercial reactor needs no tokamak next time' : FUSION_MILESTONES[kept[0]].name + ' milestone') + '</li>' : '') +
      (game.network.first ? '<li>The record of your first teleportation</li>' : '') + '<li>Settings</li></ul></div></div>' +
      '<hr><span class="section-label">BUY NOW · ' + legacy.points + ' POINT' + (legacy.points === 1 ? '' : 'S') + ' TO SPEND</span>' +
      shopList + '</div>';
    legacyMenu.scrollTop = scroll;
    if (focused && /^[a-zA-Z0-9-]+$/.test(focused)) {
      const target = legacyMenu.querySelector('[data-action="' + focused + '"]');
      if (target && !target.disabled) target.focus({preventScroll: true});
    }
  }
  if (target) setText('legacy-target-time', 'Sell another ' + money(Math.ceil(target.short), 0) +
    ' of electricity' + (Number.isFinite(target.seconds) ? ' · about ' + formatTime(Math.ceil(target.seconds)) +
      ' at current sales.' : '. No automatic sales at the moment.'));
  if (!legacyConfirming) setText('legacy-next', 'Next sales point after ' + money(legacyNextIn(game), 0) + ' more in sales');
}
$('legacy-button').addEventListener('click', openLegacy);
function openSettings() {
  cancelRelocation();
  if (!settingsMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(settingsMenu); settingsMenu.hidden = false;
  renderSettings(); sound('ui');
}
function renderSettings() {
  const buttons = state.buildings.reduce((list, b) => {
    if (!list.has(b.type)) list.set(b.type, b);
    return list;
  }, new Map());
  settingsMenu.innerHTML = heading('Plant controls') + '<div class="panel-body"><h2>Settings</h2><label>Volume <input id="volume" aria-label="Volume" type="range" min="0" max="1" step=".01" value="' +
    state.settings.volume + '"></label><label>Mute <input id="mute" type="checkbox"' + (state.settings.mute ? ' checked' : '') + '></label>' +
    '<hr><span class="section-label">PROGRESS</span><p>' + (onWeb ? 'Progress stays in this browser.' : 'Progress stays in this browser. Export a save to move it to another device or the offline version.') + '</p>' +
    '<div class="settings-row">' + action('Save now', 'save') + (onWeb ? '' : action('Export save', 'export', {type: 'alt'})) + action('Import save', 'import', {type: 'alt'}) + '</div>' +
    (pendingImport ? '<p>The save you chose: ' + summaryText(plantSummary(pendingImport)) + '.' + (keepsNoSave ? '' : ' Replacing your plant with it keeps the plant you have now under Backups.') + '</p>' +
      '<div class="settings-row">' + action('Replace my plant', 'import-confirm', {type: 'danger'}) + action('Keep my plant', 'import-cancel', {type: 'alt'}) + '</div>' : '') +
    // Safari clears a site's stored data after seven days without a visit (2.9.2).
    (safariBrowser && !onWeb ? '<p class="settings-note">On Safari a saved plant is cleared after seven days without a visit. Export a save now and then, or add the game to your Home Screen.</p>' : '') +
    // Only a page with its scripts inline can be copied whole (2.9.2): the
    // multi-file version served locally would export a page with no game in it.
    (onWeb || !inlineScripts ? '' : '<div class="settings-row">' + action('Download game HTML', 'download-game', {type: 'alt'}) + '</div>') + '<div class="settings-row">' + (resetting ?
      action('Confirm reset', 'reset-confirm', {type: 'danger'}) + action('Keep progress', 'reset-cancel', {type: 'alt'}) :
      action('Reset progress', 'reset', {type: 'danger'})) + '</div>' +
    // Scientific Legacy goes too, which the old wording never said (beta).
    (resetting ? '<p>Confirming starts again from nothing, Scientific Legacy included.' + (keepsNoSave ? '' : ' The plant you have now is kept under Backups, below.') + '</p>' : '') +
    '<div id="settings-backups">' + backupsSection() + '</div>' +
    (otherViewLink() ? '<hr><span class="section-label">VIEW</span><p>' + (thisView === '3d' ?
      'Critical Mass is played in 3D. The classic 2D version draws the same plant flat and loads at once, for a computer that struggles with 3D: same plant, same save.' :
      'This is the classic 2D version: the same plant, drawn flat. The main game is in 3D, with the same save.') + '</p>' +
      '<div class="settings-row view-row">' + [['2d', 'Classic 2D'], ['3d', '3D']].map(([key, name]) =>
        '<button class="action ' + (key === thisView ? '' : 'alt') + '" data-view="' + key + '" aria-pressed="' + (key === thisView) + '">' + name + '</button>').join('') + '</div>' : '') +
    (typeof worldSettings === 'function' ? worldSettings() : '') +
    '<hr><span class="section-label">LOOK AT A PLANT</span><p>A ready-made plant at three points in the game. Your own is not touched.</p>' +
    '<div class="settings-row">' + STAGES.map(stage => '<a class="action alt" href="' + stageLink(stage) + '">' + stage[0].toUpperCase() + stage.slice(1) + '</a>').join('') + '</div>' +
    (window.CRITICAL_MASS_3D ? '' : '<hr><span class="section-label">2.5D TRIAL</span><p>Draws the atom splitter, storage, exchange and experimental reactor from Blender renders of the same machines, to compare with the drawings.</p>' +
    '<label>Rendered machines <input id="rendered" type="checkbox"' + (SPRITE_TRIAL.on ? ' checked' : '') + '></label>' +
    (SPRITE_TRIAL.failed ? '<p>The rendered pictures could not be loaded here. They need the game opened from the web, not from a saved file.</p>' : '')) +
    (guideLink ? '<hr><span class="section-label">WHAT’S NEW</span><p>What each version added, explained.</p>' +
      '<div class="settings-row"><a class="action alt" href="' + guideLink + '">What’s new</a></div>' : '') +
    '<hr><span class="section-label">LOCATE ON MAP</span><div class="map-index">' +
    [...buttons.values()].map(b => action(MACHINES[b.type].tag, 'find-' + b.id, {type: 'alt'})).join('') + '</div>' +
    // Which release this is, and on the website which build of it (3.0.0-beta.2).
    '<p class="settings-note version-line">Version ' + GAME_VERSION + (window.CM_RELEASE ? ' · build ' + window.CM_RELEASE.build : '') + '</p></div>';
  $('volume').addEventListener('input', e => { state.settings.volume = Number(e.target.value); updateVolume(); });
  $('volume').addEventListener('change', () => { sound('ui'); saveGame(); });
  $('mute').addEventListener('change', e => { state.settings.mute = e.target.checked; updateVolume(); sound('ui'); saveGame(); });
  $('rendered')?.addEventListener('change', e => {
    game.settings.rendered = e.target.checked;
    previewCache.clear();
    setSpriteTrial(e.target.checked, () => { previewCache.clear(); if (!settingsMenu.hidden) renderSettings(); });
    sound('ui'); saveGame();
  });
  // Never leave an unsaved plant behind when opening another view,
  // a stage example or the guide. The player can retry or export here.
  for (const link of settingsMenu.querySelectorAll('a[href]')) link.addEventListener('click', e => {
    if (!keepsNoSave && !saveGame()) e.preventDefault();
  });
  for (const b of settingsMenu.querySelectorAll('[data-view]')) b.addEventListener('click', () => {
    sound('ui');
    if (b.dataset.view !== thisView && !saveGame()) return;
    chooseView(b.dataset.view);
  });
  if (typeof worldSettingsBound === 'function') worldSettingsBound();
}
/* Backups in Settings (beta): the last-good and before copies, each with a
   Restore that asks twice, and the unread save while one is kept aside. */
function summaryText(summary) {
  const when = summary.savedAt ? 'saved ' + new Date(summary.savedAt).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}) + ' · ' : '';
  return when + summary.machines + ' machines · ' + money(summary.flux, 0) + ' · ' +
    (summary.stage < PROGRAMME.length ? 'Stage ' + (summary.stage + 1) : 'programme complete') +
    (summary.legacy ? ' · ' + summary.legacy + ' Legacy point' + (summary.legacy === 1 ? '' : 's') : '');
}
function backupsSection() {
  if (keepsNoSave) return '';
  const rows = [
    ['good', 'Last good load'], ['before', 'Before the last replacement'],
    ['upgrade2', 'Before batch limits (format 2)'], ['upgrade', 'Before the save upgrade (original format)']
  ].map(([key, name]) => {
    const summary = saveSummary(backupText(key));
    if (!summary) return '';
    return '<p class="settings-note">' + name + ': ' + summaryText(summary) + '</p><div class="settings-row">' + (restoring === key ?
      action('Confirm restore', 'backup-confirm', {type: 'danger'}) + action('Keep this plant', 'backup-cancel', {type: 'alt'}) :
      action('Restore', 'backup-' + key, {type: 'alt'}) +
      (key.startsWith('upgrade') && !onWeb ? action('Export old save', 'export-' + key, {type: 'alt'}) : '')) + '</div>' +
      (restoring === key ? '<p>Confirming replaces the plant you have now with this copy. The plant you have now becomes the before copy, so this can be undone.</p>' : '');
  }).join('');
  return '<hr><span class="section-label">BACKUPS</span><p>Copies of your plant kept beside the save, in the same browser storage. They undo a reset, an import or a bad save, ' +
    'but go with the save if the browser clears this site’s data.' + (onWeb ? '' : ' Export a save to keep a copy somewhere else.') + '</p>' +
    (rows || '<p class="settings-note">None yet. A copy is kept when a saved plant loads, and before anything replaces your plant.</p>') +
    (saveBlocked && unreadSave !== null && !onWeb ? '<div class="settings-row">' + action('Export the unread save', 'export-unread', {type: 'alt'}) + '</div>' : '');
}
/* Every panel button. The Flux a click moves is shown beside the counter
   (2.9.2): a sale, a grant, a purchase or a refund says what it did to the
   bank. Beginning again and a new plant empty it on purpose, so they do not. */
function buttonAction(e) {
  const key = e.target.closest('button[data-action]')?.dataset.action, before = game.bank.flux;
  runButtonAction(e);
  if (!['legacy-confirm', 'reset-confirm', 'import-confirm', 'backup-confirm'].includes(key)) fluxChanged(game.bank.flux - before);
}
let fluxFloatTimer = 0;
function fluxChanged(change) {
  if (!(Math.abs(change) >= .005)) return;
  const node = $('flux-float'), value = $('flux-value');
  node.textContent = (change > 0 ? '+' : '−') + money(Math.abs(change), Math.abs(change) < 100 ? 2 : 0);
  node.className = 'flux-float'; void node.offsetWidth; node.className = 'flux-float ' + (change > 0 ? 'gain' : 'loss');
  value.classList.remove('bump-gain', 'bump-loss'); void value.offsetWidth; value.classList.add(change > 0 ? 'bump-gain' : 'bump-loss');
  clearTimeout(fluxFloatTimer);
  fluxFloatTimer = setTimeout(() => { node.className = 'flux-float'; value.classList.remove('bump-gain', 'bump-loss'); }, 1400);
}
/* The site on screen, named once when the floor changes or you arrive (2.9.2). */
let siteCardTimer = 0;
function siteCard(id) {
  if (!WORLDS[id]) return;
  const node = $('site-card');
  setText('site-card-name', WORLDS[id].name.toUpperCase());
  setText('site-card-note', presenceText());
  node.hidden = false; node.classList.remove('on'); void node.offsetWidth; node.classList.add('on');
  clearTimeout(siteCardTimer);
  siteCardTimer = setTimeout(() => { node.hidden = true; node.classList.remove('on'); }, 2150);
}
function runButtonAction(e) {
  const button = e.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const key = button.dataset.action;
  if (key === 'close') { closeAll(); sound('ui'); }
  // Split already on the press, unless this click came from the keyboard (2.9.2).
  // A pointer split on the press (below), so only a keyboard's click splits
  // here; one press is one split however long it is held (2.9.2).
  else if (key === 'split') { if (e.detail > 0 && pointerSplitDone) pointerSplitDone = false; else splitAtom(); }
  else if (key === 'programme-complete') completeProgrammeStage();
  else if (key.startsWith('isotope-')) isotopeAction(key.slice(8));
  else if (key.startsWith('fuel-')) fuelAction(key.slice(5));
  else if (key.startsWith('fab-')) fabricatorAction(key.slice(4));
  else if (key.startsWith('tok-')) tokamakAction(key.slice(4));
  else if (key.startsWith('fit-')) fitAction(key.slice(4));
  else if (key === 'precision-buy') precisionAction();
  else if (key.startsWith('materials-tank-')) upgradeStore(key.slice(15));
  else if (key.startsWith('materials-fuel-')) fuelStoreAction(key.slice(15));
  else if (key.startsWith('materials-sell-')) sellMaterial(key.slice(15));
  else if (key.startsWith('materials-upgrade-')) upgradeStore(key.slice(18));
  else if (key.startsWith('materials-order-')) changeOrder(key.slice(16));
  else if (key === 'programme-open') openProgramme();
  else if (key.startsWith('order-line-')) openOrderLine(key);
  else if (key.startsWith('share-work-')) runPartsOrder(key.slice(11), true);
  else if (key.startsWith('work-expand-')) previewWorkLine(key);
  else if (key.startsWith('work-hold-')) inspectWork(key);
  else if (key.startsWith('run-parts-')) runPartsOrder(key.slice(10));
  else if (key.startsWith('plan-build-')) previewPlanBuild(key.slice(11));
  else if (key.startsWith('line-option-')) openLineOption(key);
  else if (key === 'parts-plan') {
    if (materialsMenu.hidden) openMaterials();
    else renderMaterials();
    if ($('early-parts')) $('early-parts').open = true;
    materialsMenu.scrollTop = 0;
  }
  else if (key.startsWith('env-')) environmentAction(key.slice(4));
  else if (key.startsWith('fund-')) fundingAction(key);
  else if (key.startsWith('net-')) networkAction(key.slice(4));
  else if (key.startsWith('jump-')) jumpAction(key.slice(5));
  else if (key === 'service') {
    const b = state.buildings.find(item => item.id === selectedId);
    const cost = b ? serviceMachine(state, b) : 0;
    if (cost > 0) { sound('buy'); toast(machineName(b) + ' serviced · ' + servicePrice(cost)); updateMachine(); saveGame(); }
    else if (b && b.wear && state.bank.flux < serviceCost(state, b)) toast('Service needs more Flux. Nothing was charged.');
  }
  else if (key === 'programme-tracker') { game.settings.tracker = game.settings.tracker === false; trackerSignature = ''; updateProgramme(); saveGame(); }
  else if (key === 'reactor-controller' || key === 'reactor-auto') {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && (key === 'reactor-controller' ? buyController(state, b) : setReactorAuto(b, !b.auto))) {
      sound(key === 'reactor-controller' ? 'buy' : 'ui'); updateMachine(); saveGame();
    }
  } else if (key.startsWith('reactor-mode-')) {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && setReactorMode(b, key.slice(13))) { sound('ui'); updateMachine(); saveGame(); }
  }
  else if (key === 'lab-tab-tree' || key === 'lab-tab-ventures') {
    labTab = key.slice(8); techSignature = ''; ventureSignature = ''; renderTech(); sound('ui');
  } else if (key === 'venture-result') showVentureResult();
  else if (key === 'venture-collect') collectVenture();
  else if (key.startsWith('venture-') && Object.hasOwn(VENTURES.kinds, key.slice(8))) {
    if (startVenture(game, key.slice(8))) { sound('buy'); ventureSignature = ''; renderTech(); saveGame(); }
  }
  else if (key.startsWith('sell-')) sell(Number(key.slice(5)));
  else if (key.startsWith('place-')) beginPlacement(key.slice(6));
  else if (key === 'auto-sale') {
    state.autoSell = !state.autoSell; sound('ui'); saveGame();
    openMachine(selectedId, false, true);
  } else if (key === 'reactor-restart') {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && restartReactor(b)) {
      pop(b, 'RESTARTED', '#548044', 10);
      sound('ui'); updateMachine(); saveGame();
    }
  } else if (key === 'upgrade') {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && upgradeBuilding(state, b)) {
      machineLanded(b.id, 8);
      pop(b, b.type === 'reactor' ? 'MK-II ONLINE' : 'UPGRADED', '#548044', 16);
      sound('buy');
      if (b.type === 'lab') renderTech();
      else renderMachine(b);
      saveGame();
    }
  } else if (key === 'dismantle' || key === 'dismantle-cancel') {
    const b = state.buildings.find(item => item.id === selectedId);
    if (b && MACHINES[b.type].cost) {
      pendingDismantle = key === 'dismantle' ? b.id : null;
      dismantleAskedAt = performance.now();
      const prefix = b.type === 'lab' ? 'lab-' : '';
      updateDismantle(b, prefix);
      $(prefix + 'dismantle-primary').focus();
    }
  } else if (key === 'dismantle-confirm' && pendingDismantle !== null && pendingDismantle === selectedId && performance.now() - dismantleAskedAt > 400) {
    const b = state.buildings.find(item => item.id === selectedId);
    const refund = dismantleBuilding(state, selectedId);
    if (refund) {
      occupancy = occupied(state.buildings);
      builtAt.delete(b.id);
      machineLeaving(b);
      tagButtons.get(b.id)?.remove();
      tagButtons.delete(b.id);
      closeAll();
      toast('Dismantled ' + machineName(b) + ' · ' + money(refund.amount) + ' refunded');
      saveGame();
    }
  } else if (key.startsWith('tech-')) {
    techSelected = key.slice(5);
    // Looked at, so no longer new; the card under the tree is brought into view.
    if (freshTech.delete(techSelected)) techSignature = '';
    renderTech(); sound('ui');
    $('tech-detail')?.scrollIntoView({block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth'});
  } else if (key === 'start-research') {
    if (startResearch(state, techSelected)) { renderTech(); sound('ui'); saveGame(); }
  } else if (key === 'save') saveGame(true);
  else if (key === 'export') exportSave();
  else if (key === 'import') $('save-input').click();
  else if (key === 'download-game') exportGame();
  else if (key.startsWith('read-')) openPage(key.slice(5));
  else if (key.startsWith('filter-')) {
    discoveryFilter = key.slice(7);
    renderDiscoveries();
    discoveryMenu.querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
    sound('ui');
  }
  else if (key === 'library') openLibrary();
  else if (key === 'reader-back') readerBack();
  else if (key === 'open-lab') openALab();
  else if (key === 'deeper') {
    readerDepth++; noteRead(readerKey, readerDepth); renderPage(); sound('ui');
  }
  else if (key.startsWith('branch-') && Object.hasOwn(LEGACY_BRANCHES, key.slice(7))) {
    legacyBranch = key.slice(7);
    renderLegacy();
  }
  else if (key === 'legacy-begin' || key === 'legacy-cancel') {
    legacyOrder.length = 0;
    legacyConfirming = key === 'legacy-begin' && legacyPending(game) > 0;
    legacyMenu.scrollTop = 0;
    renderLegacy();
  } else if (legacyConfirming && (key.startsWith('plan-') || key === 'legacy-undo' || key === 'legacy-clear')) {
    if (key === 'legacy-undo') legacyOrder.pop();
    else if (key === 'legacy-clear') legacyOrder.length = 0;
    else if (legacyPreview(game, [...legacyOrder, key.slice(5)])) legacyOrder.push(key.slice(5));
    renderLegacy();
  }
  else if (key === 'legacy-confirm') {
    if (saveBlocked) { saveGame(true); return; }
    // Apply the reset to a checked copy so a failed backup or write cannot
    // clear the live plant or award points for a run that never started.
    const current = checkedSave(game);
    if (!current) { toast('Cannot start a new run. The current plant could not be saved.'); return; }
    const next = parseGame(current);
    const gained = beginAgain(next, legacyOrder);
    if (!gained) { toast('Review your Legacy plan before beginning again.'); return; }
    if (gained && replacePlant(next) !== null) {
      sound('research'); toast('Began again · +' + gained + ' legacy point' + (gained === 1 ? '' : 's') + ' · ' + percent(legacyBonus(game)) + ' for good');
    }
  } else if (key.startsWith('perk-')) {
    if (legacyConfirming) return;
    const prior = {...game.legacy.perks}, points = game.legacy.points;
    if (buyPerk(game, key.slice(5))) {
      if (saveGame()) sound('buy');
      else {
        game.legacy.perks = prior; game.legacy.points = points;
        toast('Could not save this perk. Your points are unchanged.');
      }
      renderLegacy();
    }
  }
  else if (key === 'reset') { resetting = true; pendingImport = null; restoring = ''; renderSettings(); }
  else if (key === 'reset-cancel') { resetting = false; renderSettings(); }
  else if (key === 'reset-confirm') {
    const kept = replacePlant(freshGame());
    if (kept === null) return;
    toast('New plant started' + (kept ? ' · the old one is kept under Backups in Settings' : ''));
  }
  else if (key === 'import-confirm' && pendingImport) {
    const kept = replacePlant(pendingImport);
    if (kept === null) return;
    pendingImport = null;
    sound('research'); toast('Saved plant restored' + (kept ? ' · the one it replaced is kept under Backups in Settings' : ''));
  }
  else if (key === 'import-cancel') { pendingImport = null; renderSettings(); }
  else if (key === 'export-upgrade' || key === 'export-upgrade2') exportUpgrade(key.slice(7));
  else if (key.startsWith('backup-') && Object.hasOwn(BACKUP_KEYS, key.slice(7))) {
    restoring = key.slice(7); resetting = false; pendingImport = null; renderSettings();
  }
  else if (key === 'backup-cancel') { restoring = ''; renderSettings(); }
  else if (key === 'backup-confirm' && restoring) { const which = restoring; restoring = ''; restoreBackup(which); }
  else if (key === 'export-unread') exportUnread();
  else if (key.startsWith('find-')) {
    const b = state.buildings.find(item => item.id === Number(key.slice(5)));
    if (b) {
      const half = MACHINES[b.type].size / 2;
      [camera.targetX, camera.targetY] = viewPoint(b.x + half, b.y + half, 22);
      openMachine(b.id);
    }
  }
}
surfaces.forEach(surface => surface.addEventListener('click', buttonAction));
/* A split is judged when Split atom goes down, as Space is, not when the
   button is released (2.9.2). An ordinary click or tap lasts 80 to 120 ms,
   enough to turn a Perfect into a Good while the marker was dead centre at
   the press. The click that follows the press is then ignored. */
// Set when a pointer press has split, so the click that follows does not
// split again; a click with no press before it (assistive technology) still does.
let pointerSplitDone = false;
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#split-button')) pointerSplitDone = false; }, true);
panel.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary) return;
  const button = e.target.closest('#split-button');
  if (!button || button.disabled) return;
  pointerSplitDone = true;
  splitAtom();
});
$('venture-result').addEventListener('click', buttonAction);
$('programme-tracker').addEventListener('click', buttonAction);
/* The reactor power slider. Dragging changes the power at once; the
   temperature follows over the next minute. */
panel.addEventListener('input', e => {
  const b = state.buildings.find(item => item.id === selectedId);
  if (!b) return;
  if (e.target.id === 'control-target') { if (setReactorTarget(b, Number(e.target.value))) updateMachine(); return; }
  if (e.target.id === 'tok-heating') {
    // A commercial controller sets heating too, so moving it by hand takes over.
    if (b.auto && plasmaSpec(b)?.priorities) setTokamakAuto(b, false);
    if (setTokamakHeating(b, Number(e.target.value) / 100)) updateMachine();
    return;
  }
  if (e.target.id === 'tok-confinement') {
    // Moving confinement by hand takes it back from the plasma controller.
    if (b.auto) setTokamakAuto(b, false);
    if (setTokamakConfinement(b, Number(e.target.value) / 100)) updateMachine();
    return;
  }
  if (e.target.id !== 'reactor-power') return;
  // Moving the power by hand takes it back from the controller.
  if (b.auto) setReactorAuto(b, false);
  if (setReactorPower(b, Number(e.target.value) / 100)) updateMachine();
});
panel.addEventListener('change', e => {
  if (['reactor-power', 'control-target', 'tok-heating', 'tok-confinement'].includes(e.target.id)) { sound('ui'); saveGame(); }
});
/* Weather, wear and maintenance (2.9). */
const hazardName = (floor, kind) => ENVIRONMENT.floors[floor].hazards[kind].name;
const severityName = severity => ENVIRONMENT.severities[severity].name;
const windText = v => Math.round(v) + ' m/s';
// The sign comes from the rounded figure, so nothing reads −0 (2.9.2).
const degrees = c => { const r = Math.round(c); return (r < 0 ? '−' : '') + Math.abs(r) + ' °C'; };
const minutesText = seconds => seconds >= 90 ? Math.round(seconds / 60) + ' min' : Math.max(0, Math.round(seconds)) + ' s';
const signedPercent = f => { const r = Math.round(f * 100); return (r < 0 ? '−' : '+') + Math.abs(r) + '%'; };
/* One line for the floor's weather, under the floor selector. */
function weatherLine(floor) {
  const env = floor.env;
  if (!env || !weatherClimate(floor)) return 'SHELTERED · NO WEATHER HAZARDS';
  const t = floor.time;
  const reading = floor.world === 'seren' ? windText(env.wind) + ' · ' + env.waves.toFixed(1) + ' m waves' :
    degrees(env.temp) + ' · ' + windText(env.wind) + (floor.dust > .005 ? ' · dust ' + Math.round(floor.dust * 100) + '%' : '');
  if (env.phase === 'hazard') return (severityName(env.severity) + ' ' + hazardName(floor.world, env.kind)).toUpperCase() + ' · ' + reading + ' · ' + minutesText(env.end - t) + ' left';
  if (env.phase === 'warning') return 'FORECAST: ' + (severityName(env.forecastSeverity) + ' ' + hazardName(floor.world, env.forecast)).toUpperCase() + ' IN ' + minutesText(env.forecastAt - t).toUpperCase();
  return (floor.world === 'seren' ? 'CALM SEAS' : 'CLEAR') + ' · ' + reading;
}
/* Told once each: a hazard forecast, beginning and passing, on any floor. */
function weatherNotice(floor, phase, kind, severity) {
  const name = severityName(severity) + ' ' + hazardName(floor.world, kind).toLowerCase(), where = siteName(floor.world);
  toast(phase === 'warning' ? 'Forecast for ' + where + ': ' + name + ' in ' + minutesText(ENVIRONMENT.warn) + '.' :
    phase === 'hazard' ? name[0].toUpperCase() + name.slice(1) + ' at ' + where + '. See the weather line for what it does.' :
    'The ' + hazardName(floor.world, kind).toLowerCase() + ' at ' + where + ' has passed.');
  if (floor === state) envSignature = '';
}
/* In person or looking from afar (2.9). Since 2.9.1 it matters: the site
   you are at runs in full, the others at the remote efficiency. Shown
   whenever there is more than one site. */
function presenceText() {
  const n = game.network, remote = Math.round(remoteEfficiency(game.done, game) * 100);
  if (n.journey) return 'ON THE WAY TO ' + WORLDS[n.journey.to].floor + ' ' + journeyWay(n.journey.from, n.journey.to).toUpperCase() + ' · ' +
    clockText(n.journey.left) + ' · EVERY SITE AT ' + remote + '%';
  if (n.location === game.current) return 'YOU ARE HERE IN PERSON · FULL OUTPUT';
  return 'REMOTE VIEW · YOU ARE AT ' + WORLDS[n.location].floor + ' · RUNNING AT ' + remote + '%';
}
const clockText = seconds => Math.floor(Math.ceil(seconds) / 60) + ':' + String(Math.ceil(seconds) % 60).padStart(2, '0');
function updatePresence() {
  const node = $('site-presence'), n = game.network, several = Object.keys(game.worlds).length > 1;
  const shown = several || !!hubOf(game) || n.jumps > 0 || n.location !== TRANSPORT.home;
  // From the moment there is somewhere to go, or teleportation research can begin (review fix).
  $('network-button').hidden = !(shown || researchStatus(state, 'quantumTransport') !== 'locked');
  if (!node) return;
  node.hidden = !shown;
  if (shown) setText('site-presence', presenceText());
  node.classList.toggle('away', !presentAt(n, game.current));
  const go = $('travel-line');
  if (!go) return;
  const can = !journeyBlocker(game, game.current);
  go.hidden = !can;
  if (can) setText('travel-line', 'TRAVEL HERE ' + journeyWay(n.location, game.current).toUpperCase() + ' · ' + minutesText(journeySeconds(n.location, game.current)).toUpperCase() + ', FREE');
}
/* Ordinary travel (2.9.1): free, no research, a few minutes on the way. */
function setOff(id) {
  const blocker = journeyBlocker(game, id);
  if (blocker) { toast(blocker); return; }
  const from = game.network.location, j = startJourney(game, id);
  sound('ui'); saveGame();
  toast('Setting off ' + journeyWay(from, id) + ' to ' + siteName(id) + ': ' + minutesText(j.total) + '. Every site runs at ' +
    Math.round(remoteEfficiency(game.done, game) * 100) + '% until you arrive.');
  netSignature = ''; jumpSignature = ''; updateSwitcher();
}
function journeyArrived(id) {
  sound('success');
  toast('Arrived at ' + siteName(id) + '. You are here in person: it runs in full.');
  if (game.current === id) siteCard(id);
  netSignature = ''; jumpSignature = ''; updateSwitcher();
  saveGame();
}
let envSignature = '';
function openEnvironment() {
  cancelRelocation();
  if (!environmentMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(environmentMenu); environmentMenu.hidden = false;
  envSignature = ''; renderEnvironment(); sound('ui');
}
function effectLines(floor) {
  const env = floor.env, climate = weatherClimate(floor), lines = [];
  const perHour = rate => Math.round(rate * 1000) / 10 + '% an hour';
  if (floor.world === 'seren') {
    lines.push(['Salt air', 'Outdoor machines wear ' + perHour(env.wear) + ', corrosion and spray together' + (hasProtection(floor, 'anticorrosion') ? ' (treated)' : '')]);
    if (env.marineWear > .0005) lines.push(['Waves', 'Tidal turbines, the floating reactor, cooling loops and wind turbines wear ' + perHour(env.marineWear) + ' more']);
  } else {
    lines.push(['Abrasion', 'Outdoor machines wear ' + perHour(env.wear) + (floor.dust > .01 ? ', more with dust settled' : '')]);
    lines.push(['Dust', Math.round((floor.dust || 0) * 100) + '% settled, ' + perHour(env.settle) + ' more' + (floor.autoService ? '; cleared at ' + Math.round(climate.cleanAt * 100) + '%' : '')]);
    if (env.solarFactor < .999) lines.push(['Solar fields', signedPercent(env.solarFactor - 1) + ' from dust in the air and on the panels']);
    if (env.coldLoss > .001) lines.push(['Cold', 'Automatic splitters, wind turbines and solar fields ' + signedPercent(-env.coldLoss)]);
    if (Math.abs(env.heatOffset) > .05) lines.push(['Reactors', 'Settle ' + (env.heatOffset > 0 ? Math.round(env.heatOffset * 10) / 10 + ' hotter' : Math.round(-env.heatOffset * 10) / 10 + ' cooler')]);
    if (Math.abs(env.coolingFactor - 1) > .001) lines.push(['Cooling towers', signedPercent(env.coolingFactor - 1) + ' cooling']);
  }
  const winds = floor.buildings.some(b => b.type === 'wind');
  if (winds) lines.push(['Wind turbines', env.windFactor === 0 ? 'Stopped: the wind is above ' + ENVIRONMENT.wind.cutOut + ' m/s' :
    env.wind >= ENVIRONMENT.wind.cutOut ? 'Riding through the storm at ' + Math.round(env.windFactor * 100) + '%' :
    env.windFactor > 1.001 ? signedPercent(env.windFactor - 1) + ' in strong wind' : 'Usual output']);
  return lines;
}
/* The panel is built again only when something it is made of changes: the
   floor, the hazard, a protection, the maintenance switch. Readings, wear,
   prices and the other sites are written into it in place every tenth of a
   second, so a focused or half-pressed button is never replaced (review fix). */
function renderEnvironment() {
  if (environmentMenu.hidden) return;
  const floor = state, env = floor.env, climate = weatherClimate(floor);
  const wear = floor.buildings.filter(b => isWearable(b.type));
  const kinds = [...new Set(wear.map(b => b.type))];
  const signature = floor.world + '|' + (env ? [env.phase === 'hazard' ? env.kind + env.severity : env.phase === 'warning' ? 'w' + env.forecast + env.forecastSeverity : 'calm',
    floor.autoService, Object.keys(floor.protect).join(), kinds.join(), onSite(floor)].join('|') : '') + '|' + Object.keys(game.worlds).join();
  if (signature !== envSignature) {
    envSignature = signature;
    environmentMenu.innerHTML = heading('Environment', '#5f8fa8') + '<div class="panel-body">' + environmentMarkup(floor, env, climate, kinds) + '</div>';
  }
  updateEnvironment(floor, env, climate, wear, kinds);
}
function environmentMarkup(floor, env, climate, kinds) {
  let body = '<div class="tech-header"><h2>' + WORLDS[floor.world].name + '</h2><span>' + (climate ? climate.climate.toUpperCase() : 'SHELTERED') + '</span></div>';
  if (!climate) {
    body += '<p>The Mainland is sheltered. It has no weather hazards, and nothing here wears. Dogger Park and the Gobi Desert each have their own weather, worked out from their own clocks, whether you are looking at them or not, and while the game is closed.</p>';
  } else {
    const hazard = env.phase === 'hazard', sev = hazard ? env.severity : -1;
    body += '<div class="env-now ' + env.phase + '"><span class="section-label">CURRENT CONDITIONS</span><strong>' +
      (hazard ? severityName(env.severity) + ' ' + hazardName(floor.world, env.kind).toLowerCase() : floor.world === 'seren' ? 'Calm seas' : 'Clear') + '</strong>' +
      '<div class="env-severity" aria-label="Hazard severity">' + [0, 1, 2].map(i => '<i class="' + (i <= sev ? 'on' : '') + '"></i>').join('') + '</div>' +
      '<small id="env-desc"></small></div>' +
      stats([['TEMPERATURE', 'env-temp', ''], ['WIND', 'env-wind', ''], floor.world === 'seren' ? ['WAVES', 'env-waves', ''] : ['DUST SETTLED', 'env-dust', '']]) +
      stats([['SEVERITY', 'env-sev', hazard ? severityName(env.severity) : 'None'], ['REMAINING', 'env-left', ''], ['NEXT HAZARD', 'env-next', '']]) +
      '<span class="section-label">WHAT THE WEATHER IS DOING</span><dl class="env-effects" id="env-effects"></dl>' +
      '<span class="section-label">MACHINERY AFFECTED</span>' + (kinds.length ? '<div class="env-machines" id="env-machines"></div>' :
        '<p>No machine here stands outside yet. Storage, the exchange, laboratories, production lines, fusion and teleportation are sheltered.</p>');
    body += '<span class="section-label">MAINTENANCE</span><p id="env-rate"></p><div class="settings-row service-actions">' +
      action(floor.autoService ? 'Automatic maintenance: on' : 'Automatic maintenance: off', 'env-auto', {type: 'alt'}) +
      (climate.clean ? action('Clear dust', 'env-clean', {type: 'alt', id: 'env-clean-btn', right: '<span id="env-clean-cost"></span>'}) : '') +
      action('Service everything', 'env-service', {id: 'env-service-btn', right: '<span id="env-service-cost"></span>'}) + '</div>' +
      '<div class="inline-status" id="env-spent"></div>';
    body += '<span class="section-label">PROTECTION</span><div class="env-protect">' + Object.entries(climate.protections).map(([key, spec]) => {
      const installed = hasProtection(floor, key);
      return '<div class="' + (installed ? 'installed' : '') + '"><span><strong>' + spec.name + '</strong><small>' + spec.text + '</small></span>' +
        (installed ? '<b>INSTALLED</b>' : action('Install', 'env-protect-' + key, {id: 'env-protect-btn-' + key,
          right: money(spec.flux, 0) + (Object.keys(spec.parts).length ? ' + ' + partsText(spec.parts) : '')}) +
          '<small class="build-rule" id="env-protect-why-' + key + '"></small>') + '</div>';
    }).join('') + '</div><p class="keep-legend"><span class="keep-tag">TEMPORARY</span> Protection, wear and the weather record go with the floor if you begin again with Scientific Legacy.</p>';
  }
  const others = Object.values(game.worlds).filter(f => f !== floor);
  if (others.length) body += '<span class="section-label">OTHER SITES</span><div class="env-others">' + others.map(f =>
    '<button data-action="env-floor-' + f.world + '"><span>' + WORLDS[f.world].name + '</span><small id="env-other-' + f.world + '"></small></button>').join('') + '</div>';
  return body;
}
function setHtml(id, html) {
  const el = $(id);
  if (el && el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}
function updateEnvironment(floor, env, climate, wear, kinds) {
  for (const f of Object.values(game.worlds)) if (f !== floor) setText('env-other-' + f.world, weatherLine(f));
  if (!climate) return;
  const t = floor.time, hazard = env.phase === 'hazard', soon = env.forecastAt - t <= ENVIRONMENT.warn;
  setText('env-desc', hazard ? climate.hazards[env.kind].text : env.phase === 'warning' ? 'Forecast: ' + severityName(env.forecastSeverity).toLowerCase() + ' ' +
    hazardName(floor.world, env.forecast).toLowerCase() + ' in ' + minutesText(env.forecastAt - t) + '. ' + climate.hazards[env.forecast].text :
    'No hazard forecast for the next ' + minutesText(ENVIRONMENT.warn) + '. Forecasts come ' + minutesText(ENVIRONMENT.warn) + ' ahead.');
  setText('env-temp', degrees(env.temp)); setText('env-wind', windText(env.wind));
  setText('env-waves', env.waves.toFixed(1) + ' m'); setText('env-dust', Math.round((floor.dust || 0) * 100) + '%');
  setText('env-left', hazard ? minutesText(env.end - t) : '·');
  setText('env-next', soon ? minutesText(env.forecastAt - t) : 'Not yet forecast');
  setHtml('env-effects', effectLines(floor).map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join(''));
  setHtml('env-machines', kinds.map(type => {
    const list = wear.filter(b => b.type === type), average = list.reduce((sum, b) => sum + (b.wear || 0), 0) / list.length;
    const bill = list.reduce((sum, b) => sum + serviceCost(floor, b), 0);
    return '<div><span>' + MACHINES[type].name + (list.length > 1 ? ' × ' + list.length : '') + '</span><b>' + wearLabel(average) +
      ' worn</b><small>' + (bill ? money(bill, 0) : 'As new') + '</small></div>';
  }).join(''));
  const all = serviceAllCost(floor), dust = cleanCost(floor), w = ENVIRONMENT.wear;
  const short = all - floor.bank.flux;
  const deferred = floor.autoService && (wear.some(b => b.wear >= w.autoAt && !autoAffordable(floor, serviceCost(floor, b))) ||
    (wear.length && floor.dust >= climate.cleanAt && !autoAffordable(floor, dust)));
  setText('env-rate', 'Service restores the work lost to wear. The rate rises from ' + pct(w.service) + ' to ' + pct(w.maxService) +
    ' as electricity sales grow this run. Now ' + wearLabel(serviceRate(floor)) + ' of purchase and upgrade costs × wear. ' +
    (onSite(floor) ? 'Your visit halves the bill.' : 'Visit in person to pay half.') + (climate.clean ? ' Full service includes dust.' : ''));
  $('env-service-btn').disabled = !all || short > 0;
  setText('env-service-cost', all ? servicePrice(all) : 'Nothing to do');
  if (climate.clean) {
    $('env-clean-btn').disabled = !dust || dust > floor.bank.flux;
    setText('env-clean-cost', dust ? servicePrice(dust) : 'Clear');
  }
  setText('env-spent', (deferred ? 'Automatic work waiting for funds. ' : '') + (short > 0 ? 'Need ' + money(Math.ceil(short), 0) + ' more for full service. Select a machine to service it separately. ' : '') +
    (floor.autoService ? (wear.length ? 'Automatic work starts at ' + pct(w.autoAt) + ' wear' +
      (climate.clean ? ' or ' + pct(climate.cleanAt) + ' dust' : '') + '. Each job can use up to ' + pct(w.autoShare) + ' of the remaining Flux. ' :
      'Automatic work waits for outdoor equipment. ') : '') + 'Spent here this run ' + money(floor.maintenance || 0, 0) + '.');
  for (const key of Object.keys(climate.protections)) {
    const b = $('env-protect-btn-' + key);
    if (!b) continue;
    const blocker = protectionBlocker(floor, key);
    b.disabled = !!blocker; setText('env-protect-why-' + key, blocker);
  }
}
function environmentAction(what) {
  if (what === 'auto') { setAutoService(state, !state.autoService); sound('ui'); }
  else if (what === 'clean') {
    const cost = cleanSite(state);
    if (cost > 0) { sound('buy'); toast('Dust cleared · ' + money(cost, 0)); }
  } else if (what === 'service') {
    const cost = serviceAll(state);
    if (cost > 0) { sound('buy'); toast('Serviced · ' + servicePrice(cost)); }
    else if (serviceAllCost(state) > state.bank.flux) toast('Full service needs more Flux. Nothing was charged.');
  } else if (what.startsWith('protect-')) {
    const key = what.slice(8);
    if (installProtection(state, key)) { sound('buy'); toast(protectionSpec(state, key).name + ' installed on ' + siteName(state.world)); }
  } else if (what.startsWith('floor-')) { switchWorld(what.slice(6)); openEnvironment(); return; }
  envSignature = ''; renderEnvironment(); saveGame();
}
/* A machine's own wear, in its panel. */
function wearMarkup(b) {
  if (!isWearable(b.type) || !weatherClimate(state)) return '';
  return '<span class="section-label">WEATHER AND WEAR</span>' + stats([['WEAR', 'wear-value', '0%'], ['EFFECT', 'wear-effect', 'None'], ['WEATHER', 'wear-weather', 'Calm']]) +
    '<div class="storage-meter wear-meter"><i id="wear-bar"></i></div>' +
    action('Service', 'service', {full: true, id: 'service-btn', right: '<span id="service-cost"></span>'}) + '<div class="inline-status" id="wear-note"></div>';
}
const servicePrice = n => fmtCount(n) + ' Flux';
const wearLabel = v => v > 0 && v < .001 ? '<0.1%' : Number((v * 100).toFixed(1)) + '%';
function updateWear(b) {
  if (!$('wear-value')) return;
  const env = envOf(state), wear = b.wear || 0, cost = serviceCost(state, b);
  setText('wear-value', wearLabel(wear));
  setText('wear-effect', wear > 0 ? wearLabel(wearFactor(b)) + ' work' : 'None');
  // Output, or for a cooling tower its cooling (review fix).
  const factor = isTower(b.type) ? env.coolingFactor : weatherOutput(state, b) / wearFactor(b);
  setText('wear-weather', Math.abs(factor - 1) > .005 ? signedPercent(factor - 1) + (isTower(b.type) ? ' cooling' : '') : env.phase === 'hazard' ? 'No effect' : 'Calm');
  setWidth('wear-bar', wear * 100);
  setText('service-cost', cost > 0 ? servicePrice(cost) : 'As new');
  $('service-btn').disabled = !(wear > 0) || state.bank.flux < cost;
  const rate = env.wear + (ENVIRONMENT.marine.includes(b.type) ? env.marineWear : 0);
  const w = ENVIRONMENT.wear, aura = MACHINES[b.type].aura;
  const bonus = aura && (aura.research ? 'research' : 'output');
  const effect = bonus && wear ? 'Service restores the local ' + bonus + ' bonus to +' + pct(aura[bonus] - 1) + '. ' : '';
  const automatic = !state.autoService ? 'Automatic maintenance off' : wear < w.autoAt ?
    'Auto service at ' + pct(w.autoAt) + ' wear, about ' + servicePrice(serviceCost(state, b, w.autoAt)) + ' at this rate' :
    autoAffordable(state, cost) ? 'Automatic service due' : 'Automatic service waiting for funds';
  setText('wear-note', effect + wearLabel(rate) + ' wear per hour now. ' + automatic + '. ' +
    (onSite(state) ? 'Half price during your visit.' : 'Visit to pay half.'));
}
/* The transport network (2.9). */
function transportPanel(b) {
  const spec = MACHINES[b.type];
  return stats([['STATUS', 'tp-status', 'Energising'], ['ENERGISED', 'tp-charge', '0%'], ['<b id="tp-duty"></b>', 'tp-draw', '0 W']]) +
    '<div class="storage-meter"><i id="tp-meter"></i></div><p id="tp-note"></p>' +
    action('Open jump controls', 'jump-open-' + b.id, {id: 'tp-jump', full: true}) +
    action('Open the transport network', 'net-open', {full: true, type: 'alt'}) + '<p class="keep-legend">Needs ' + energyText(spec.charge) +
    ' to energise. Maximum local draw ' + powerText(transportChargeRate(state, b)) +
    (perkLevel(state, 'lNetwork') ? ' with Network licence' : '') + ', then ' + powerText(spec.standby) + ' on standby.</p>';
}
function transportStatus(b) {
  if (!transportCharged(b)) return 'Energising';
  if (!transportOnline(b)) return 'Low power';
  // This terminal is online. The viewed floor may be a different site.
  if (b.type === 'terminal') return siteConnected(game, TRANSPORT.home) ? 'Connected' : 'Not connected';
  return 'Online';
}
function updateTransportPanel(b) {
  const spec = MACHINES[b.type], charged = transportCharged(b), status = transportStatus(b);
  setText('tp-status', status);
  setText('tp-charge', Math.floor((b.charge || 0) / spec.charge * 100) + '%');
  setText('tp-duty', charged ? 'STANDBY' : 'DRAWING');
  setText('tp-draw', powerText(transportFieldPower(state, b)));
  $('tp-jump').hidden = !transportOnline(b);
  setWidth('tp-meter', (b.charge || 0) / spec.charge * 100);
  const hub = hubOf(game);
  const seconds = transportChargeSeconds(state, b);
  setText('tp-note', (!charged ? energyText(spec.charge - (b.charge || 0)) + ' left to energise. ' +
    (Number.isFinite(seconds) ? 'About ' + formatTime(seconds) + ' at this draw.' : 'Waiting for electricity.') +
    ' Other machines take priority over charging. Charging comes before exports.' :
    status === 'Low power' ? 'This floor\'s storage cannot hold the field. It comes back by itself once there is electricity; nothing is lost.' :
    b.type === 'terminal' ? (status === 'Connected' ? cap(siteName(state.world)) + ' is on the network. Click the terminal to teleport.' :
      !hub ? 'Build the Central Teleporter on the Mainland to connect this site.' : 'Waiting for the Central Teleporter on the Mainland to come online.') :
    'The hub is online. Every site with an energised terminal is connected. Click the ring to teleport.') +
    (charged && status !== 'Low power' ? ' ' + ((b.ready || 0) >= TRANSPORT.jump - 1e-6 ? 'A jump is ready.' : Math.floor((b.ready || 0) / TRANSPORT.jump * 100) + '% of the next jump stored.') : ''));
}
let netSignature = '';
/* A blocker without its moving percentage, so the panel is not rebuilt
   while a ring tops up for a few seconds after a jump. */
const steadyBlocker = (game, id) => travelBlocker(game, id).replace(/: \d+% ready$/, '');
// Three small landscapes drawn here for the site comparison.
const FLUX_SITES = {
  mainland: '<rect width="84" height="56" fill="#e0f0e7"/><path d="M0 36Q26 12 57 30T90 30v30H0Z" fill="#acc878"/><path d="M0 49Q25 38 84 40v16H0Z" fill="#699765"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"><path d="M30 14q-1-8 14-9M54 22q-2-7 13-10"/></g><g fill="#fcfbef" stroke="#466575" stroke-width="1.2"><path d="M14 45Q24 28 19 15h22q-4 16 6 30Z"/><path d="M41 46q8-13 5-23h16q-2 10 6 23Z"/></g><path d="M36 16q-4 13 2 28h8q-9-17-6-28M57 24q-2 11 4 21h6q-7-12-6-21" fill="#9fb6bd"/><path stroke="#d37c40" stroke-width="4" d="M21 22h19m7 7h15"/><path d="M17 15h26m1 8h20M11 46h59" stroke="#365563" stroke-width="2"/>',
  seren: '<path fill="#d8eef1" d="M0 0h84v56H0Z"/><path fill="#367b94" d="M0 35h84v21H0Z"/><path fill="#23979f" d="M0 43Q16 36 41 45t46-3v14H0Z"/><path stroke="#b9eef1" fill="none" d="M0 50l15-2 17 2m21 1h22M6 40h23m15 3h27"/><g fill="#fafbf6" stroke="#315d76" stroke-width="1.1"><path d="M18 44l2-21 2 21M46 41l2-27 2 27M67 39l1-16 2 16"/></g>' +
    [[20,23,1],[48,14,.94],[68,23,.72]].map(([x,y,s])=>'<g transform="translate('+x+' '+y+') scale('+s+')"><path stroke="#32627b" stroke-width="2" d="M0 0l-2-13M0 0l13 5M0 0l-11 8"/><circle r="3" fill="#f9f9ef" stroke="#365464"/><rect x="-3" y="15" width="6" height="5" fill="#fbb44f"/></g>').join(''),
  corran: '<rect width="84" height="56" fill="#faeacc"/><circle cx="60" cy="14" r="8" fill="#f0af43"/><path fill="#d79162" d="M0 31l19-14h11l5 7 6 1 12 9 23-13 8 1v33H0Z"/><path fill="#efbc7a" d="M0 29l84 5v22H0Z"/><path d="M16 49l50 1 10-5-54-4" fill="#b77e54"/><g transform="translate(20 31) skewX(-25)"><path fill="#345672" stroke="#284260" d="M0 0h51v14H0Z"/><path stroke="#94bed0" fill="none" d="M0 7h51M8 0v14m9 0V0m9 0v14m9 0V0m8 0v14"/></g>'
};
let fundingView = false, fundingAt = -1, fundingSignature = '', coolingReview = null;
const waitLabel = seconds => !Number.isFinite(seconds) ? 'No net income' :
  seconds <= 0 ? 'Funded' : seconds < 60 ? 'Under 1 min' : 'About ' + Math.ceil(seconds / 60) + ' min';
const gainLabel = gain => !Number.isFinite(gain) ? 'Restores income' :
  gain < 60 ? 'Under 1 min sooner' : Math.floor(gain/60) + ' min sooner';
function openFluxPlan() {
  cancelRelocation(); cancelPlacement(); closeAll(networkMenu); networkMenu.hidden = false;
  fundingView = true; fundingAt = -1; fundingSignature = ''; coolingReview = null;
  renderFluxPlan(); networkMenu.scrollTop = 0; sound('ui');
}
function fluxRow(site) {
  const {id, offer, route} = site;
  const link = route && route.gain > 0 ? action(route.instant ? 'Review jump' : 'View route', 'fund-route-' + id, {type:'alt'}) : '';
  return '<div class="income-row"><div class="income-site"><svg aria-hidden="true" viewBox="0 0 84 56">' + FLUX_SITES[id] +
    '</svg><div><b>' + WORLDS[id].name + '</b><small id="income-share-' + id + '"></small></div></div>' +
    '<div class="income-meter"><b id="income-rate-' + id + '"></b><i><i id="income-bar-' + id + '"></i></i>' +
    '<small id="income-cap-' + id + '"></small></div><div class="income-trip"><span id="income-route-' + id + '"></span>' + link + '</div>' +
    (offer ? '<div class="income-upgrade"><span><b>' + offer.name + '</b><small id="income-offer-' + id + '"></small></span>' +
      action('Open ' + MACHINES[offer.type].tag, 'fund-machine-' + id + '-' + offer.id + '-' + offer.level, {type:'alt'}) + '</div>' : '') + '</div>';
}
function gridNotice() {
  const {factor, next} = gridContracts(state);
  if (!next && factor === 1) return '';
  const active = factor === 1 ? '' : ' · ' + percent(factor - 1) + ' on electricity sales, already included';
  const detail = !next ? '' : '<br>' + TECH[next.key].name + ' · ' + percent(next.factor - 1) +
    ' more · ' + (next.running ? 'In research' : money(next.cost, 0));
  return '<p class="grid-contract"><b>Grid contracts</b>' + active + detail + '</p>';
}
function renderFluxPlan() {
  if (coolingReview || fundingAt >= 0 && currentTime - fundingAt < 1) return;
  fundingAt = currentTime;
  const plan = fluxPlan(game), {target,short,sites,cooling} = plan;
  const contracts = gridNotice();
  const signature = [target?.name,!!short,!!cooling,game.network.journey?.to,contracts,...sites.map(s=>
    [s.id,s.here,s.offer?.id,s.offer?.level,s.route?.instant,s.route?.gain>0].join('/'))].join('|');
  if (signature !== fundingSignature) {
    fundingSignature = signature;
    const scroll = networkMenu.scrollTop;
    networkMenu.innerHTML = heading('Flux plan', '#bd832d') + '<div class="panel-body cash-plan">' +
      '<div class="cash-goal"><div><span class="section-label">' + (target ? 'NEXT PURCHASE' : 'ALL SITES') + '</span><h2>' +
      (target?.name || 'Electricity income') + '</h2><div id="income-bank"></div></div><div class="cash-time"><b id="income-eta"></b><small id="income-net"></small></div>' +
      (target ? '<i><i id="income-progress"></i></i>' : '') + '</div>' +
      (cooling ? '<div class="cash-cooling"><div><b>Share nearby cooling towers</b><small id="income-cooling"></small></div>' +
        action('Preview move', 'fund-cooling') + '</div>' : '') +
      contracts +
      '<div class="income-labels"><span>Site</span><span>Net Flux per hour</span><span>Working here</span></div>' +
      sites.map(fluxRow).join('') +
      '<p class="cash-note">Each option is compared separately. Estimates use current output and average prices, less fuel costs. The bars show how much of each export limit is in use. Travel time and upgrade costs count. Parts and research can still take longer.</p>' +
      '<div class="settings-row">' + action('Travel and transport', 'fund-back', {type:'alt'}) +
      (nextPartsStep(game) ? action('View parts plan', 'parts-plan', {type:'alt'}) : '') +
      '</div></div>';
    networkMenu.scrollTop = scroll;
  }
  setText('income-bank', target ? money(plan.bank,0) + ' saved of ' + money(target.cost,0) + (short ? ' · ' + money(short,0) + ' to go' : '') : money(plan.bank,0) + ' available');
  if (target) setWidth('income-progress', plan.bank * 100 / target.cost);
  setText('income-eta', target ? waitLabel(plan.eta) : 'Across all sites');
  setText('income-net', signed(plan.now) + ' / hour');
  if (cooling) setText('income-cooling', 'Mainland · ' + MACHINES[cooling.type].tag + ' · ' + signed(cooling.extra) + '/h · ' + gainLabel(cooling.gain));
  for (const {id,here,share,limit,sold,income,selling,route,offer} of sites) {
    setText('income-share-'+id, here ? 'You are here' : 'Remote · ' + Math.round(share*100) + '%');
    setText('income-rate-'+id, signed(income) + '/h');
    setWidth('income-bar-'+id, limit ? 100*sold/limit : 0);
    setText('income-cap-'+id, !selling ? 'Sales paused' : !limit ? 'No export line' :
      sold >= limit ? 'At export limit' : powerText(sold) + ' of ' + powerText(limit));
    const trip = game.network.journey;
    setText('income-route-'+id, here ? 'Current site' : trip ? (trip.to === id ? 'Arriving in ' + formatTime(Math.ceil(trip.left)) : 'In transit') :
      !route ? 'Remote' : route.gain > 0 ? gainLabel(route.gain) :
      !Number.isFinite(route.time) ? 'No net income' : 'No time saved');
    if (offer) setText('income-offer-'+id, (offer.cost ? money(offer.cost,0) : 'Free') + ' · ' + signed(offer.extra) + '/h · ' + gainLabel(offer.gain));
  }
}
function fundingAction(key) {
  if (key === 'fund-open') { openFluxPlan(); return; }
  if (networkMenu.hidden || !fundingView) return;
  if (key === 'fund-back') { networkMenu.hidden = true; openNetwork(); return; }
  if (key === 'fund-cancel') { openFluxPlan(); return; }
  if (key === 'fund-apply') { confirmCoolingMove(); return; }
  const plan = fluxPlan(game);
  if (key === 'fund-cooling' && plan.cooling) { previewCoolingMove(plan); return; }
  for (const site of plan.sites) {
    const {id,offer,route} = site;
    if (offer && key === 'fund-machine-' + id + '-' + offer.id + '-' + offer.level) {
      switchWorld(id); openMachine(offer.id); return;
    }
    if (key === 'fund-route-' + id && route?.gain > 0) {
      if (route.instant) {
        const from = game.network.location;
        switchWorld(from); openJump(ringAt(game, from)); jumpAction('pick-' + id);
      } else {
        networkMenu.hidden = true; openNetwork();
        networkMenu.querySelector('[data-action="net-go-' + id + '"]')?.focus();
      }
      return;
    }
  }
  openFluxPlan(); toast('The plant has changed. Check the updated estimates.');
}
// Plan view of the real floor. Both drawings use the same bounds.
function coolingMap(floor, plan, after) {
  const size = MACHINES[plan.type].size;
  const current = floor.buildings.find(b => b.id === plan.id);
  const x = after ? plan.x : current.x, y = after ? plan.y : current.y;
  const towers = floor.buildings.filter(b => isTower(b.type) && (towerReaches(b,current) || plan.towers.includes(b.id)));
  const x0 = Math.min(plan.x,current.x,...towers.map(b=>b.x)) - 1;
  const y0 = Math.min(plan.y,current.y,...towers.map(b=>b.y)) - 1;
  const w = Math.max(plan.x+size,current.x+size,...towers.map(b=>b.x+1)) + 1 - x0;
  const h = Math.max(plan.y+size,current.y+size,...towers.map(b=>b.y+1)) + 1 - y0;
  const path = [];
  for (let i=0;i<=w;i++) path.push('M'+i+' 0v'+h);
  for (let i=0;i<=h;i++) path.push('M0 '+i+'h'+w);
  let map = '<svg viewBox="0 0 '+w+' '+h+'" aria-hidden="true"><path d="'+path.join('')+'" stroke="#cfdbd7" stroke-width=".025"/><svg width="'+w+'" height="'+h+'" overflow="hidden"><g transform="translate('+(-x0)+' '+(-y0)+')">';
  for (const b of floor.buildings) {
    const n = MACHINES[b.type].size;
    if (b.id===plan.id || b.x+n<=x0 || b.x>=x0+w || b.y+n<=y0 || b.y>=y0+h) continue;
    map += '<g transform="translate('+b.x+' '+b.y+')">';
    if (isTower(b.type)) {
      const on = after ? plan.towers.includes(b.id) : towerReaches(b,current);
      map += '<rect x=".04" y=".04" width=".92" height=".92" rx=".2" fill="'+(on?'#087f8a':'#7c8888')+'"/><circle cx=".5" cy=".5" r=".28" fill="none" stroke="white" stroke-width=".1"/>';
    } else map += '<rect x=".04" y=".04" width="'+(n-.08)+'" height="'+(n-.08)+'" fill="#c4cec9" rx=".09"/>';
    map += '</g>';
  }
  for (const tower of towers) if (after ? plan.towers.includes(tower.id) : towerReaches(tower,current)) {
    map += '<path d="M'+(tower.x+.5)+' '+(tower.y+.5)+'L'+(x+size/2)+' '+(y+size/2)+'" stroke="#087f8a" stroke-width=".11" stroke-dasharray=".2 .08"/>';
  }
  if (after) map += '<rect x="'+current.x+'" y="'+current.y+'" width="'+size+'" height="'+size+'" fill="none" stroke="#9b611b" stroke-dasharray=".2 .12" stroke-width=".08"/>';
  return map + '<g transform="translate('+x+' '+y+') scale('+ size +')"><rect x=".02" y=".02" width=".96" height=".96" rx=".12" fill="'+(after?'#197a7d':'#b66921')+
    '"/><circle cx=".5" cy=".5" r=".31" fill="none" stroke="#fff" stroke-width=".045"/><circle cx=".5" cy=".5" r=".18" fill="#ffffe9"/></g></g></svg></svg>';
}
function previewCoolingMove(plan) {
  const floor = game.worlds.mainland, move = plan.cooling;
  coolingReview = move;
  const diagram = after => {
    const x = after ? move.x : move.fromX, y = after ? move.y : move.fromY;
    const mode = after ? move.mode : move.oldMode, power = after ? move.power : move.oldPower;
    return '<div><b>'+(after ? 'Proposed' : 'Current')+' · ('+x+', '+y+')</b>'+coolingMap(floor,move,after)+
      '<strong>'+ECONOMY.reactorModes[mode].name+' · '+Math.round(power*100)+'%</strong><small>Cooling '+unitNumber(after ? move.cooling : move.original)+
      ' · Heat '+unitNumber(after ? move.heat : move.oldHeat)+'</small></div>';
  };
  networkMenu.innerHTML = heading('Review cooling', '#1f808b') + '<div class="panel-body cash-plan">' +
    '<h2>' + MACHINES[move.type].name + ' · Mainland</h2><p>Move this reactor into range of ' + move.towers.length +
    (move.towers.length===1?' cooling tower.':' cooling towers.') + ' The other reactors keep their cooling.</p>' +
    '<div class="cool-compare">' + diagram(false) + diagram(true) + '</div>' +
    '<p class="cash-note">The large ring is the reactor. Small rings are towers. The dotted outline marks the old position. Heat is the expected settled value with full tower power.</p>' +
    '<div class="cash-cooling"><b>Estimated net gain</b><b>' + signed(move.extra) + ' / hour</b></div>' +
    '<div class="cool-actions">' + action('Back', 'fund-cancel',{type:'alt'}) +
    action('Move and set ' + ECONOMY.reactorModes[move.mode].name + ' to ' + Math.round(move.power*100) + '%','fund-apply',{right:'Free'}) + '</div></div>';
  networkMenu.scrollTop = 0;
}
function confirmCoolingMove() {
  const floor = game.worlds.mainland, move = coolingReview;
  if (!move || !sameCoolingPlan(move,fluxPlan(game).cooling) || !applyCoolingPlan(floor,move)) {
    openFluxPlan(); toast('The plant has changed. Review the updated plan.'); return;
  }
  coolingReview = null; fundingView = false;
  switchWorld(floor.world); occupancy = occupied(floor.buildings);
  const half = MACHINES[move.type].size/2;
  [camera.targetX,camera.targetY] = viewPoint(move.x+half,move.y+half,22);
  machineLanded(move.id,12); openMachine(move.id); saveGame();
  goalAt = -1;
  toast('Reactor moved · ' + ECONOMY.reactorModes[move.mode].name + ' at ' + Math.round(move.power*100) + '%');
}
function openNetwork() {
  fundingView = false; coolingReview = null;
  cancelRelocation();
  if (!networkMenu.hidden) { closeAll(); return; }
  cancelPlacement(); closeAll(networkMenu); networkMenu.hidden = false;
  netSignature = ''; renderNetwork(); sound('ui');
}
function siteState(id) {
  if (!game.worlds[id]) return 'NOT OPEN';
  if (id === TRANSPORT.home) return siteConnected(game, id) ? 'ONLINE' : hubOf(game) ? 'OFFLINE' : 'NO TELEPORTER';
  return siteConnected(game, id) ? 'CONNECTED' : 'NOT CONNECTED';
}
/* About how much more or less the plant would earn an hour with you in
   person at each other open site, from fluxIncome with that site as where
   you stand, so the share rule is the game's own (beta: the Mainland, where
   players start and stay, is the worst late site by about 8%). An estimate,
   and labelled one; worked out once a second while TRAVEL is open. */
let netGainAt = -1;
function updateNetGains() {
  if (currentTime - netGainAt < 1 && netGainAt >= 0) return;
  netGainAt = currentTime;
  const n = game.network, now = fluxIncome(game);
  for (const id in game.worlds) {
    if (presentAt(n, id)) continue;
    const change = fluxIncome(game, id) - now;
    setText('net-gain-' + id, Math.abs(change) < Math.max(1, Math.abs(now)) * .005 ? 'About the same income with you there' :
      'With you there, about ' + money(Math.abs(change), 0) + ' an hour ' + (change > 0 ? 'more' : 'less') + ' (estimate)');
  }
}
function renderNetwork() {
  if (networkMenu.hidden) return;
  if (fundingView) { renderFluxPlan(); return; }
  drawNetwork();
  updateNetGains();
}
function drawNetwork() {
  const n = game.network, hub = hubOf(game);
  const machineSig = b => b ? transportStatus(b) + Math.floor((b.charge || 0) / MACHINES[b.type].charge * 100) : '-';
  const signature = [n.location, n.jumps, !!n.first, game.current, hub ? machineSig(hub) : '-', ...Object.keys(WORLDS).map(id => siteState(id) + machineSig(terminalOf(game, id)) + steadyBlocker(game, id)),
    ...['quantumTransport', 'teleportField', 'transportNetwork'].map(key => researchStatus(state, key) + Math.floor((runningProject(state, key)?.remaining || 0) / 60)),
    Math.floor(game.bank.flux / 1e7), canReturnHome(game), n.journey ? n.journey.to + minutesText(n.journey.left) : '-', remoteEfficiency(game.done, game)].join('|');
  if (signature === netSignature) return;
  netSignature = signature; netGainAt = -1;
  const sites = Object.keys(WORLDS).map(id => {
    const here = presentAt(n, id), open = !!game.worlds[id], blocker = steadyBlocker(game, id), status = siteState(id);
    const good = status === 'ONLINE' || status === 'CONNECTED';
    return '<div class="net-site' + (here ? ' here' : '') + '"><span><strong>' + WORLDS[id].name + '</strong><small>' +
      (!open ? 'Research ' + TECH[WORLDS[id].tech].name + ' to open it' : (here ? 'You are here in person · full output' : 'Running at ' + Math.round(remoteEfficiency(game.done, game) * 100) + '%') + ' · ' +
        (id === TRANSPORT.home ? (hub ? 'the hub' : 'no teleporter') : terminalOf(game, id) ? 'terminal installed' : 'no terminal') +
        (here ? '' : '<span id="net-gain-' + id + '"></span>')) +
      '</small></span><b class="' + (good ? 'on' : '') + '">' + status + '</b>' +
      (here ? '<em>YOU ARE HERE</em>' : n.journey ? (n.journey.to === id ? '<em>ON THE WAY</em>' : n.journey.from === id ? '<em>JUST LEFT</em>' : '') :
        open ? action('Travel ' + journeyWay(n.location, id), 'net-go-' + id, {disabled: !!journeyBlocker(game, id), right: minutesText(journeySeconds(n.location, id)) + ', free'}) : '') +
      (open && !here && !n.journey && siteConnected(game, id) && siteConnected(game, n.location) ? '<small class="build-rule">Or teleport in an instant: click the ' +
        (n.location === TRANSPORT.home ? 'Central Teleporter' : 'terminal') + ' at ' + siteName(n.location) + '.' + (blocker ? ' ' + blocker + '.' : '') + '</small>' : '') + '</div>';
  }).join('');
  const research = ['quantumTransport', 'teleportField', 'transportNetwork'].map(key => {
    const status = researchStatus(state, key), project = runningProject(state, key);
    return '<div><span>' + TECH[key].name + '</span><b>' + (status === 'done' ? 'Complete' : project ? 'Researching · ' + Math.floor(100 - project.remaining / TECH[key].time * 100) + '%' :
      status === 'available' ? 'Available · ' + money(researchPrice(state, key), 0) : 'Locked') + '</b></div>';
  }).join('');
  const hubSpec = MACHINES.teleporter, termSpec = MACHINES.terminal;
  const machineLine = (b, spec, where) => b ? transportStatus(b) + (transportCharged(b) ? ' · ' + powerText(spec.standby) + ' standby' : ' · ' + Math.floor((b.charge || 0) / spec.charge * 100) + '% energised') :
    'Not built · ' + money(constructionPrice(game, spec === hubSpec ? 'teleporter' : 'terminal'), 0) + ' + ' + partsText(constructionParts(game, spec === hubSpec ? 'teleporter' : 'terminal')) + ', then ' + energyText(spec.charge) + ' to energise' + (where ? ', ' + where : '');
  const terminals = Object.keys(WORLDS).filter(id => machineAllowed(termSpec, id)).map(id =>
    '<div><span>' + WORLDS[id].name + '</span><b>' + (game.worlds[id] ? machineLine(terminalOf(game, id), termSpec) : 'Site not open') + '</b></div>').join('');
  networkMenu.innerHTML = heading('Travel and transport', MACHINES.teleporter.color) + '<div class="panel-body">' +
    '<div class="tech-header"><h2>Where you are</h2><span>' + (hub && transportOnline(hub) ? 'HUB ONLINE' : 'HUB OFFLINE') + '</span></div>' +
    action('Flux plan', 'fund-open', {right: 'Compare sites', full: true, type: 'alt'}) +
    '<div class="net-sites">' + sites + '</div>' +
    (canReturnHome(game) ? '<div class="settings-row">' + action('Emergency return to the Mainland', 'net-home', {full: true, type: 'alt', right: 'Instant, free'}) + '</div>' +
      '<div class="inline-status">The network cannot take you home just now: ' + travelBlocker(game, TRANSPORT.home) + '.</div>' : '') +
    (n.journey ? '<div class="inline-status">On the way to ' + siteName(n.journey.to) + ' ' + journeyWay(n.journey.from, n.journey.to) + ' · ' + minutesText(n.journey.left) + ' left. Every site runs at ' +
      Math.round(remoteEfficiency(game.done, game) * 100) + '% until you arrive.</div>' : '') +
    '<p>The floor selector shows and runs any open site from wherever you are. Where you are in person matters: that site runs in full, every other at ' +
    Math.round(remoteEfficiency(game.done, game) * 100) + '%' + (!game.done.includes('remoteOps3') ? ', more with Remote operations research' : '') +
    ', and servicing there costs half. Ordinary travel is free and takes a few minutes; a jump through the network is instant.</p>' +
    stats([['ACTIVATION', 'net-jump', energyText(TRANSPORT.jump) + ' a jump'], ['JUMPS', 'net-jumps', fmtCount(n.jumps)], ['FIRST TELEPORTATION', 'net-first', n.first ? discoveryDate(n.first.at) : 'Not yet']]) +
    '<span class="section-label">RESEARCH</span><div class="net-list">' + research + '</div>' +
    '<span class="section-label">CENTRAL TELEPORTER · MAINLAND</span><div class="net-list"><div><span>Hub</span><b>' + machineLine(hub, hubSpec, 'on the Mainland') + '</b></div></div>' +
    '<span class="section-label">TERMINALS</span><div class="net-list">' + terminals + '</div>' +
    '<p class="keep-legend">A jump takes ' + energyText(TRANSPORT.jump) + ' from the ring at the site you leave, which keeps that much ready, topped up from what its floor has left over within a few seconds. Teleportation is fictional; the network moves people, not electricity or materials, which the plant already shares.</p></div>';
}
function networkAction(what) {
  if (what === 'open') { openNetwork(); return; }
  if (what === 'home') {
    if (returnHome(game)) { toast('Back on the Mainland, the ordinary way, at once and for nothing'); if (game.current !== TRANSPORT.home) switchWorld(TRANSPORT.home); saveGame(); }
  } else if (what.startsWith('go-')) setOff(what.slice(3));
  netSignature = ''; renderNetwork();
}
let portalTimer = 0;
/* A jump: the state changes at once and is saved; the light is only a
   picture over it, and is skipped for reduced motion. */
function travelTo(id) {
  const blocker = travelBlocker(game, id);
  if (blocker) { toast(blocker); return; }
  const jump = travel(game, id);
  saveGame();
  const node = $('portal'), quick = reduceMotion.matches;
  node.hidden = false; node.classList.remove('on'); void node.offsetWidth; node.classList.add('on');
  sound('research');
  clearTimeout(portalTimer);
  const arrive = () => {
    if (game.current !== id) { cameras[game.current] = {x: camera.targetX, y: camera.targetY, z: camera.targetZ}; showWorld(id); }
    siteCard(id);
    const hub = terminalOf(game, id) || (id === TRANSPORT.home ? hubOf(game) : null);
    if (hub) pop(hub, 'ARRIVED', '#4f86c6', 18);
    toast((jump.first ? 'First teleportation, recorded for good · ' : '') + 'Arrived at ' + siteName(id) + ' · ' + energyText(jump.energy) + ' from the ring at ' + siteName(jump.from));
    if (jump.first) sound('discover');
    portalTimer = setTimeout(() => { node.hidden = true; node.classList.remove('on'); }, quick ? 0 : 520);
  };
  if (quick) arrive(); else portalTimer = setTimeout(arrive, 430);
}
/* The jump dialogue (2.9.1): clicking an operational teleporter or
   terminal opens it. Where you are, where you can go, what it takes, and
   Cancel or Teleport. Built again only when something in it changes, so a
   click never lands on a button being replaced; the readiness of the ring
   is written in place. */
let jumpRing = null, jumpSite = '', jumpChoice = '', jumpPicked = '', jumpSignature = '';
function openJump(b, playSound = true) {
  cancelRelocation(); cancelPlacement(); closeAll(jumpMenu);
  jumpRing = b; jumpSite = state.world; jumpChoice = ''; jumpPicked = '';
  jumpMenu.hidden = false; jumpSignature = ''; renderJump();
  // Keyboard users start inside the dialogue (review fix).
  (jumpMenu.querySelector('.jump-option.chosen') || jumpMenu.querySelector('[data-action="close"]'))?.focus({preventScroll: true});
  if (playSound) sound('ui');
}
const jumpOptions = () => Object.keys(WORLDS).filter(id => id !== jumpSite);
/* Why a site cannot be chosen, in a few words, or ''. */
function jumpReason(id) {
  if (!game.worlds[id]) return 'Research ' + TECH[WORLDS[id].tech].name + ' first';
  if (id === TRANSPORT.home) return hubOf(game) ? (siteConnected(game, id) ? '' : 'The Central Teleporter is not online') : 'No Central Teleporter';
  const t = terminalOf(game, id);
  return !t ? 'No terminal built there' : !transportCharged(t) ? 'Its terminal is energising' : !siteConnected(game, id) ? 'Its terminal is not connected' : '';
}
function renderJump() {
  if (jumpMenu.hidden) return;
  const floor = game.worlds[jumpSite], n = game.network;
  // The ring was dismantled, or the plant began again: nothing to show.
  if (!floor || !floor.buildings.includes(jumpRing) || floor !== state) { jumpMenu.hidden = true; return; }
  const here = presentAt(n, jumpSite), online = transportOnline(jumpRing), options = jumpOptions();
  const reasons = options.map(jumpReason);
  // The player's own pick is kept while it is out of reach for a moment
  // (review fix); only with no pick is the first reachable site chosen.
  jumpChoice = jumpPicked || options.find((id, i) => !reasons[i]) || '';
  const route = jumpChoice ? routeBlocker(game, jumpChoice) : '';
  const homeRing = ringAt(game, n.location), homeOnline = !!homeRing && transportOnline(homeRing);
  const signature = [jumpSite, n.location, n.journey ? n.journey.to : '-', here, online, jumpChoice, route, homeOnline, ...reasons].join('|');
  if (signature !== jumpSignature) {
    jumpSignature = signature;
    const hub = jumpRing.type === 'teleporter', title = hub ? 'Central Teleporter' : 'Teleportation terminal';
    const where = n.journey ? 'On the way to ' + WORLDS[n.journey.to].name + ' ' + journeyWay(n.journey.from, n.journey.to) : WORLDS[n.location].name + ', in person';
    let body = '<div class="tech-header"><h2>' + title.toUpperCase() + '</h2><span>' + WORLDS[jumpSite].floor + '</span></div>' +
      '<dl class="jump-facts"><dt>Current location</dt><dd>' + where + '</dd><dt>Energy required</dt><dd>' + energyText(TRANSPORT.jump) +
      ', from this ring\'s store · <span id="jump-ready"></span></dd></dl>';
    if (!online) body += '<div class="inline-status">This ring is not online, so no jump can leave from it.</div>';
    else if (!here) {
      body += '<div class="inline-status">' + (n.journey ? 'You are on your way to ' + siteName(n.journey.to) + '.' : 'You are at ' + siteName(n.location) + ', not here. A jump leaves from the ring where you stand.') + '</div>' +
        '<div class="jump-buttons">' + (!n.journey && homeOnline ? action('Show the ring at ' + WORLDS[n.location].name, 'jump-ring', {type: 'alt'}) : '') +
        (!journeyBlocker(game, jumpSite) ? action('Travel here ' + journeyWay(n.location, jumpSite), 'jump-walk', {type: 'alt', right: minutesText(journeySeconds(n.location, jumpSite)) + ', free'}) : '') + '</div>';
    } else {
      body += '<span class="section-label">DESTINATION</span><div class="jump-options">' + options.map((id, i) =>
        '<button class="jump-option' + (id === jumpChoice ? ' chosen' : '') + '" data-action="jump-pick-' + id + '"' + (reasons[i] && id !== jumpChoice ? ' disabled' : '') + ' aria-pressed="' + (id === jumpChoice) + '">' +
        '<i></i><strong>' + WORLDS[id].name + '</strong><small>' + (reasons[i] || 'Connected') + '</small></button>').join('') + '</div>' +
        (jumpChoice ? '<p class="jump-question">Teleport to ' + siteName(jumpChoice) + '?</p>' : '<p class="jump-question">No site can be reached from here yet.</p>') +
        '<div id="jump-why" class="inline-status" hidden></div>' +
        '<div class="jump-buttons">' + action('Cancel', 'jump-cancel', {type: 'alt'}) + action('Teleport', 'jump-go', {id: 'jump-go', disabled: !jumpChoice || !!route}) + '</div>' +
        (route ? '<div class="inline-status">' + route + '.</div>' : '');
    }
    body += action('Machine details', 'jump-details', {full: true, type: 'alt'}) +
      '<p class="keep-legend">A jump is instant. It takes ' + energyText(TRANSPORT.jump) + ' from the ring you leave from, which keeps that much ready, and every site keeps running. Where you arrive runs in full.</p>';
    jumpMenu.innerHTML = heading(title, MACHINES[jumpRing.type].color) + '<div class="panel-body">' + body + '</div>';
  }
  // The energy, written in place every update.
  const energy = here && online ? energyBlocker(game) : '', ready = Math.min(1, (jumpRing.ready || 0) / TRANSPORT.jump);
  setText('jump-ready', ready >= 1 - 1e-9 ? 'ready' : Math.floor(ready * 100) + '% stored');
  const why = $('jump-why');
  if (why) { why.hidden = !energy; if (energy) setText('jump-why', energy + '. Nothing has been taken; it is ready within seconds while this floor has electricity to spare.'); }
  const go = $('jump-go');
  if (go) go.disabled = !jumpChoice || !!route || !!energy;
}
function jumpAction(what) {
  if (what.startsWith('open-')) {
    const b = state.buildings.find(item => item.id === Number(what.slice(5)));
    if (b) openJump(b);
  } else if (what.startsWith('pick-')) { jumpPicked = what.slice(5); jumpSignature = ''; renderJump(); jumpMenu.querySelector('.jump-option.chosen')?.focus({preventScroll: true}); sound('ui'); }
  else if (what === 'cancel') { closeAll(); sound('ui'); }
  else if (what === 'details') { const b = jumpRing; closeAll(); if (b && state.buildings.includes(b)) openMachine(b.id, true, true); }
  else if (what === 'walk') { setOff(jumpSite); renderJump(); }
  else if (what === 'ring') {
    const from = game.network.location, ring = ringAt(game, from);
    if (!ring) return;
    if (game.current !== from) switchWorld(from);
    openMachine(ring.id, false);
  } else if (what === 'go') {
    // Checked again at the click: nothing is taken unless the jump happens.
    const to = jumpChoice, blocker = presentAt(game.network, jumpSite) ? travelBlocker(game, to) : 'You are not at this ring';
    if (blocker) { const why = $('jump-why'); if (why) { why.hidden = false; setText('jump-why', blocker + '. Nothing has been taken.'); } sound('failure'); return; }
    closeAll();
    travelTo(to);
  }
}
$('network-button').addEventListener('click', openNetwork);
function reactorShutDown(b, floor) {
  pop(floor === state ? b : null, 'SHUTDOWN', '#a14a2c', 12);
  toast(machineName(b) + (floor === state ? '' : ' on ' + siteName(floor.world)) + ' shut down at ' +
    ECONOMY.reactorHeat.shutdown + '. Restart it below ' + ECONOMY.reactorHeat.restartBelow + '.');
  sound('ui'); saveGame();
}
$('build-button').addEventListener('click', openBuild);
$('settings-button').addEventListener('click', openSettings);
$('cancel-placement').addEventListener('click', cancelPlacement);
function zoomAtCenter(factor) { zoomBy(factor, ...center()); }
$('zoom-out').addEventListener('click', () => zoomAtCenter(1 / 1.22));
$('zoom-in').addEventListener('click', () => zoomAtCenter(1.22));
$('home-camera').addEventListener('click', () => resetCamera());
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (relocation) cancelRelocation();
    else if (placement) cancelPlacement();
    else closeAll();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, textarea')) return;
  const key = e.key.toLowerCase();
  const manualOpen = !panel.hidden && selectedId === 1;
  if ((e.code === 'Space' || key === 'enter') && manualOpen && (!e.target.closest('button') || e.target.id === 'split-button' || (e.code === 'Space' && e.target.closest('.machine-tag.active')))) {
    e.preventDefault(); if (!e.repeat) splitAtom();
  }
  if (!e.repeat && key === 'g' && (surfaces.every(s => s.hidden) || manualOpen)) { e.preventDefault(); toggleGrid(); }
  if (!e.repeat && key === 'b') { e.preventDefault(); openBuild(); }
  // Tab cycles sites from the playfield. Keep normal focus travel in the
  // toolbar and panels, and leave Shift+Tab available from the playfield.
  if (!e.repeat && !e.shiftKey && key === 'tab' && Object.keys(game.worlds).length > 1 &&
      (e.target === document.body || e.target === canvas) && $('grid-key').hidden) { e.preventDefault(); nextWorld(); }
  if (key === 'h') { e.preventDefault(); resetCamera(); }
  if (key === '+' || key === '=') { e.preventDefault(); zoomAtCenter(1.12); }
  if (key === '-') { e.preventDefault(); zoomAtCenter(1 / 1.12); }
  const direction = {arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1]}[key];
  if (direction && (placement || surfaces.every(s => s.hidden) || e.target === document.body)) {
    e.preventDefault();
    if (placement) {
      pointer.inside = false;
      // In a turned 3D view the arrow still moves the ghost the same way on screen.
      const step = typeof turnedStep === 'function' ? turnedStep(direction) : direction;
      placementTile = [placementTile[0] + step[0], placementTile[1] + step[1]];
    } else moveCamera(direction[0] * 49, direction[1] * 49);
  }
  if (placement && key === 'enter' && !e.repeat) { e.preventDefault(); finishPlacement(); }
});
addEventListener('pagehide', () => saveGame());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });
/* The schematic shows membership of a shared site supply. There is no
   per-wire simulation. Reuse the income forecast for the export estimate. */
let gridPlan = null;
function hideGrid() {
  $('grid-key').hidden = $('grid-map').hidden = true;
  $('grid-toggle').setAttribute('aria-pressed', 'false');
  gridPlan = null;
}
function toggleGrid() {
  if (!$('grid-key').hidden) hideGrid();
  else {
    cancelRelocation(); cancelPlacement(); closeAll();
    $('grid-key').hidden = $('grid-map').hidden = false;
    $('grid-toggle').setAttribute('aria-pressed', 'true');
    drawGridMap(true);
  }
  sound('ui');
}
$('grid-toggle').addEventListener('click', toggleGrid);
$('grid-close').addEventListener('click', () => { toggleGrid(); $('grid-toggle').focus(); });
$('grid-learn').addEventListener('click', () => openPage('power'));
function updateGridKey() {
  const {gross, use, sold, spare, capacity, full, duration} = gridReading(state);
  const banks = state.buildings.filter(b => MACHINES[b.type].capacity).length;
  setText('grid-site', WORLDS[state.world].name + ' · Grid');
  setText('grid-gross', powerText(gross));
  setText('grid-use', powerText(use));
  setText('grid-order', !state.autoSell ? 'Off' : '≈ ' + powerText(sold));
  setText('grid-banks', banks + (banks === 1 ? ' bank' : ' banks'));
  const stored = energyText(roundedEnergy(state.energy));
  setText('grid-fill', stored + ' / ' + energyText(capacity));
  setText('energy-value', stored);
  setWidth('grid-meter-fill', state.energy / capacity * 100);
  let balance = full ? 'Storage full' : 'No steady change in storage';
  if (spare > 0) balance = full ? 'Full · surplus ' + powerText(spare) : 'Charging · full in about ' + formatTime(Math.ceil(duration));
  if (spare < 0) balance = state.energy > 0 ? 'Drawing from storage · about ' + formatTime(Math.ceil(duration)) + ' left' :
    'Storage empty · shortfall ' + powerText(-spare);
  setText('grid-balance', balance);
  const note = gross > 0 ? 'At this rate, one second of generation makes ' + energyText(gross) + '.' :
    'Splits add energy in bursts. Generators supply continuous power.';
  setText('grid-note', 'White lines show one shared supply. ' + note);
}
function drawGridMap(refresh) {
  const map = $('grid-map');
  if (map.width !== canvas.width || map.height !== canvas.height) {
    map.width = canvas.width; map.height = canvas.height;
  }
  if (refresh || !gridPlan) {
    updateGridKey();
    const key = state.world + ':' + state.buildings.map(b => [b.id,b.type,b.x,b.y].join()).join('|');
    if (key !== gridPlan?.key) {
      const bs = state.buildings.filter(gridMember);
      gridPlan = {key, runs: cableNetwork(bs, true), nodes: bs.map(b => {
        const h = MACHINES[b.type].size / 2;
        const type = MACHINES[b.type].capacity ? 'bank' : b.type === 'exchange' ? 'order' : cableSource(b.type) ? 'source' : 'load';
        return {x: b.x + h, y: b.y + h, type};
      })};
    }
  }
  const g = map.getContext('2d');
  g.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  g.clearRect(0, 0, width, height);
  g.fillStyle = '#0b2031a6'; g.fillRect(0, 0, width, height);
  const yAt = (x, y) => screenY(x, y, 32);
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  for (const run of gridPlan.runs) {
    for (let i = 0; i < run.length; i++) {
      const [x, y] = run[i];
      if (i === 0) g.moveTo(screenX(x,y), yAt(x,y));
      else g.lineTo(screenX(x,y), yAt(x,y));
    }
  }
  g.lineWidth = 5; g.strokeStyle = '#122933'; g.stroke();
  g.lineWidth = 2; g.strokeStyle = '#e4f7ed'; g.stroke();
  const r = clamp(viewS * 19, 6, 11);
  const colours = {bank:'#c7ef79', load:'#ffbd83', source:'#7cf2e1', order:'#ffe685'};
  const fill = clamp(state.energy/totalCapacity(state), 0, 1);
  for (const node of gridPlan.nodes) {
    const x = screenX(node.x,node.y), y = yAt(node.x,node.y);
    if (x < -r || x > width+r || y < -r || y > height+r) continue;
    g.fillStyle = colours[node.type]; g.strokeStyle = '#102b35'; g.lineWidth = 2;
    g.beginPath();
    if (node.type === 'bank') {
      g.rect(x-r*.8, y-r, r*1.6, r*2);
      g.rect(x-r*.35, y-r*1.28, r*.70, r*.28);
    }
    else g.arc(x, y, r, 0, Math.PI * 2);
    g.fill(); g.stroke();
    const d = r * .46;
    g.beginPath();
    if (node.type === 'order') {
      g.moveTo(x-d,y+d); g.lineTo(x+d,y-d); g.lineTo(x-d*.55,y-d);
      g.moveTo(x+d,y-d); g.lineTo(x+d,y+d*.55);
    } else if (node.type === 'bank') {
      g.fillStyle = '#325a36';
      g.fillRect(x-d, y+r*.68, 2*d, -1.36*r*fill);
    } else {
      g.moveTo(x-d,y); g.lineTo(x+d,y);
      if (node.type === 'source') { g.moveTo(x,y-d); g.lineTo(x,y+d); }
    }
    g.stroke();
  }
}

function updateResources(dt) {
  const actual = {flux: state.bank.flux, energy: state.energy, rate: effectiveOutput(state)};
  const speed = 1 - Math.exp(-dt * 20);
  for (const key of Object.keys(actual)) {
    uiNumbers[key] = Math.abs(actual[key] - uiNumbers[key]) < .023 ? actual[key] : lerp(uiNumbers[key], actual[key], speed);
  }
  setText('flux-value', amount(uiNumbers.flux, 2));
  setText('energy-value', energyText(roundedEnergy($('grid-key').hidden ? uiNumbers.energy : state.energy)));
  const cap = totalCapacity(state);
  setText('capacity-value', ' / ' + energyText(cap));
  setText('rate-value', powerText(uiNumbers.rate));
  setWidth('hud-energy', state.energy / cap * 100);
  setText('zoom-value', Math.round(camera.z * 100) + '%');
  const [x, y] = world(...center()).map(Math.round);
  const signed = n => (n < 0 ? '−' : '+') + String(Math.abs(n)).padStart(3, '0');
  setText('coordinates', 'X ' + signed(x) + '  Y ' + signed(y));
  setText('asset-count', String(state.buildings.length).padStart(2, '0') + ' MACHINES');
}
// The wall clock beside the frame clock (2.9.2). Set here, after the catch-up
// that ran on loading, so that time is not counted twice.
let previousFrame = null, lastInterface = -1, lastWall = Date.now();
/* Something on screen that must move at the screen's full rate: a drag, a
   pinch, a placement, the camera easing, or the splitter's timing cursor. */
function drawingBusy() {
  return down.size > 0 || !!placement || !!relocation || (!panel.hidden && selectedId === 1) ||
    Math.abs(camera.x - camera.targetX) > .05 || Math.abs(camera.y - camera.targetY) > .05 || Math.abs(camera.z - camera.targetZ) > .0005;
}
const here = {complete: researchCompleted, sale: result => sell(1, true, result), shutdown: reactorShutDown, discovery: discoveryFound,
  tokamak: tokamakEvent, milestone: milestoneReached, fusionExperiment: fusionExperimentDone, weather: weatherNotice};
const elsewhere = {complete: researchCompleted, shutdown: reactorShutDown, discovery: discoveryFound, tokamak: tokamakEvent, milestone: milestoneReached,
  fusionExperiment: fusionExperimentDone, weather: weatherNotice};
function frame(ms) {
  // Every other frame is skipped on a 120 or 144 Hz screen, unless something
  // moves under the player's hand (2.9.2): about 60 drawings a second where
  // nobody sees more. 9.5 ms leaves 90 and 100 Hz screens untouched. The
  // skipped time is not lost: the next frame's step covers it.
  if (previousFrame !== null && ms - previousFrame < 9.5 && !drawingBusy()) {
    requestAnimationFrame(frame);
    return;
  }
  // The frame clock stops while a tab waits in the background or a Mac sleeps
  // with the game open; the wall clock does not (2.9.2). It counts only when
  // the frame clock has clearly missed time: Date.now() is too coarse to take
  // every frame, and would run the game a little fast.
  const now = Date.now();
  const frameSeconds = previousFrame === null ? 0 : Math.max(0, (ms - previousFrame) / 1000);
  const wallSeconds = Math.max(0, (now - lastWall) / 1000);
  const elapsed = wallSeconds > frameSeconds + 2 ? wallSeconds : frameSeconds;
  const firstFrame = previousFrame === null;
  previousFrame = ms; lastWall = now;
  currentTime = ms / 1000;
  if (elapsed > 60) {
    const opened = Object.keys(game.worlds).length;
    const summary = offlineProgress(game, elapsed, {from: Date.now() - elapsed * 1000});
    // A tab opened in the background draws its first frame late: the card
    // from loading, not yet seen, is kept rather than replaced by minutes.
    if (!firstFrame || elapsed > 900 || $('offline-summary').hidden) showAway(summary);
    if (Object.keys(game.worlds).length !== opened) renderSwitcher();
    techSignature = '';
  }
  let pending = elapsed > 60 ? 0 : elapsed;
  while (pending > 0) {
    const dt = Math.min(.5, pending);
    const arrived = advancePlant(game, dt, here, elsewhere);
    if (arrived) journeyArrived(arrived);
    pending -= dt;
  }
  const dt = Math.min(.1, elapsed);
  renderWorld(currentTime, dt);
  if (!$('grid-key').hidden) drawGridMap(currentTime - lastInterface > .10);
  updateHoverCard();
  updateTiming();
  if (currentTime - lastInterface > .10) {
    lastInterface = currentTime;
    updateResources(.10); updateMachine(); drawMarket(); renderTech(); updateBuild(); updateSwitcher(); updateLegacy(); updateDiscoveryButton();
    updateMaterials(); renderEnvironment(); renderNetwork(); renderJump();
    if (!ventureCardShown && ventureStatus(game) === 'ready') showVentureResult();
    checkFirstSteps();
    updateProgramme();
  }
  if (currentTime - lastSave > 10) saveGame();
  if (audio && !document.hidden && totalOutput(state) > 0 && state.energy < totalCapacity(state) - .01 && currentTime - lastHum > 3.6) {
    lastHum = currentTime; sound('motor');
  }
  requestAnimationFrame(frame);
}
resize();
renderSwitcher();
updateDiscoveryButton();
if (viewing) {
  const note = $('stage-note');
  note.hidden = false;
  note.innerHTML = '<span>Looking at ' + {start: 'a new plant', mid: 'a plant in mid-game', end: 'a late-game plant'}[viewing] +
    '. Nothing here is saved.</span>' + STAGES.filter(stage => stage !== viewing).map(stage =>
      '<a href="' + stageLink(stage) + '">' + stage[0].toUpperCase() + stage.slice(1) + '</a>').join('') +
    '<a href="' + myPlantLink() + '">Back to my plant</a>';
  saveText('Not saving');
  openingCamera();
}
if (!localReady && !savedElsewhere && !saveBlocked) noteWriteFailed();
if (saveBlocked) noteUnread();
if (awayFailed) toast('Your time away could not be worked out, so the plant is loaded as it was saved.');
showAway(awaySummary);
$('offline-summary').addEventListener('click', event => { if (event.target.id === 'close-offline') $('offline-summary').hidden = true; });
if (state.splitCount === 0 && state.buildings.length === 3) openMachine(1, false);
if (spriteTrialWanted() && !window.CRITICAL_MASS_3D) setSpriteTrial(true, () => previewCache.clear());
requestAnimationFrame(frame);
