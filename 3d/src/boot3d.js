/* Critical Mass 3D: starting Godot under the original interface.

   The game itself is running before this file is read: ui.js has loaded the
   plant and the interface works at once. This starts the Godot engine that
   draws the plant floor, shows how much of it has arrived (the engine's own
   byte count, never a guess), and adds the few things only the 3D version
   has: the graphics setting, the two turn buttons, and bringing over a
   plant from the first 3D trial. */
(function () {
  'use strict';
  const GRAPHICS_KEY = 'critical-mass-3d.graphics', OLD_3D_KEY = 'critical-mass-3d.v1';
  const LEVELS = {low: 'Low', medium: 'Medium', high: 'High'};
  /* The first guess: a phone or a small machine starts on Medium. */
  function guess() {
    const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;
    const small = (navigator.deviceMemory || 8) < 4 || (navigator.hardwareConcurrency || 8) <= 4;
    return phone || small ? 'medium' : 'high';
  }
  let level = guess();
  try { const kept = localStorage.getItem(GRAPHICS_KEY); if (LEVELS[kept]) level = kept; } catch { /* stays as guessed */ }
  window.graphicsLevel = () => level;
  function setGraphics(next) {
    if (!LEVELS[next] || next === level) return;
    level = next;
    try { localStorage.setItem(GRAPHICS_KEY, next); } catch { /* for this visit only */ }
    toast('Graphics: ' + LEVELS[next]);
  }

  /* Settings: the graphics level, and the first trial's plant. */
  let bringing = false;
  // An unanswered 'Replace my plant' never waits for the next visit to Settings.
  new MutationObserver(() => { if (settingsMenu.hidden) bringing = false; })
    .observe(settingsMenu, {attributes: true, attributeFilter: ['hidden']});
  const oldPlant = () => { try { return localStorage.getItem(OLD_3D_KEY); } catch { return null; } };
  window.worldSettings = () => '<hr><span class="section-label">3D GRAPHICS</span>' +
    '<p>Low draws fewer effects at a lower resolution, for an older laptop or a phone. High draws everything at the screen\u2019s full sharpness.</p>' +
    '<div class="settings-row graphics-row">' + Object.entries(LEVELS).map(([key, name]) =>
      '<button class="action ' + (key === level ? '' : 'alt') + '" data-graphics="' + key + '" aria-pressed="' + (key === level) + '">' + name + '</button>').join('') + '</div>' +
    (oldPlant() && !viewing ? '<hr><span class="section-label">FIRST 3D TRIAL</span><p>A plant saved by the first 3D trial is still in this browser. ' +
      'Bringing it over replaces the plant you have now, which you could export first.</p><div class="settings-row">' +
      (bringing ? '<button class="action danger" data-old3d="confirm">Replace my plant</button><button class="action alt" data-old3d="cancel">Keep my plant</button>' :
        '<button class="action alt" data-old3d="ask">Bring over the trial plant</button>') + '</div>' : '');
  window.worldSettingsBound = () => {
    for (const b of document.querySelectorAll('[data-graphics]')) b.addEventListener('click', () => { setGraphics(b.dataset.graphics); renderSettings(); });
    for (const b of document.querySelectorAll('[data-old3d]')) b.addEventListener('click', () => {
      const what = b.dataset.old3d;
      if (what === 'ask') bringing = true;
      else if (what === 'cancel') bringing = false;
      else {
        bringing = false;
        try { restore(parseGame(oldPlant())); saveGame(); toast('The first trial’s plant is here. Its old copy is kept as it was.'); }
        catch (error) { toast('The first trial’s plant could not be read: ' + error.message); }
      }
      renderSettings();
    });
  };

  /* The two turn buttons, beside the zoom. */
  const group = document.querySelector('.zoom-group');
  if (group) {
    const make = (dir, label, icon) => {
      const b = document.createElement('button');
      b.className = 'icon-button turn-button'; b.id = dir < 0 ? 'turn-left' : 'turn-right';
      b.setAttribute('aria-label', label); b.title = label + (dir < 0 ? ' (Q)' : ' (E)');
      b.textContent = icon;
      b.addEventListener('click', () => turnView(dir));
      return b;
    };
    group.prepend(make(-1, 'Turn the view left', '⟲'));
    group.append(make(1, 'Turn the view right', '⟳'));
  }
  const hint = document.querySelector('.site-label .hint-fine');
  if (hint) hint.textContent = 'DRAG GROUND TO PAN · DRAG BUILDINGS TO MOVE · Q E TURN';

  /* The engine. Progress is the engine's own count of bytes received. */
  const box = document.querySelector('#world-loading'), bar = box?.querySelector('i'), line = box?.querySelector('small');
  const mb = n => (n / 1048576).toFixed(1);
  window.worldReady = () => {
    if (!box) return;
    box.classList.add('done');
    setTimeout(() => { box.hidden = true; }, 400);
  };
  window.startWorld = (config, threads) => {
    if (typeof Engine === 'undefined') { failed('The 3D engine did not load.'); return; }
    const missing = Engine.getMissingFeatures({threads});
    if (missing.length) { failed('This browser cannot run the 3D view: ' + missing.join(', ') + '.'); return; }
    const engine = new Engine(config);
    engine.startGame({
      onProgress(current, total) {
        if (!box) return;
        if (total > 0) {
          bar.style.width = Math.min(100, current / total * 100) + '%';
          line.textContent = mb(current) + ' of ' + mb(total) + ' MB';
        } else line.textContent = mb(current) + ' MB';
      }
    }).then(() => {
      if (line) line.textContent = 'Starting';
      // The engine is running but the plant never arrived: a script error in
      // Godot. Say so rather than wait for ever.
      setTimeout(() => { if (!document.body.classList.contains('world-ready')) failed('The 3D view started but did not draw the plant.'); }, 30000);
    }, error => failed(String(error && error.message || error)));
  };
  function failed(why) {
    if (!box) return;
    box.classList.add('failed');
    box.querySelector('strong').textContent = '3D view unavailable';
    line.innerHTML = '';
    line.append(why + ' The game still runs: ');
    // Published, the 2D game is one folder up; served from this project, it is /powerworks/.
    const a = document.createElement('a'); a.href = location.pathname.includes('/powerworks-3d/') ? '/powerworks/' : '../';
    a.textContent = 'play the original';
    line.append(a, '.');
  }
})();
