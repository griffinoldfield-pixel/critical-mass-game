window.CM_RELEASE && window.CM_RELEASE.check('6ddb6a5da4', 'src/boot3d.js');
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
      'Bringing it over replaces the plant you have now, which is kept under Backups.</p><div class="settings-row">' +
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
        try { if (replacePlant(parseGame(oldPlant())) === null) return; toast('The first trial’s plant is here. Its old copy is kept as it was.'); }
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
  // The camera's controls, with what only the 3D view has: turning, and on a
  // touch screen the two-finger twist that does it.
  const hint = document.querySelector('.site-label .hint-fine');
  if (hint) hint.textContent = 'DRAG GROUND TO PAN · DRAG BUILDINGS TO MOVE · WHEEL ZOOMS · Q E TURN · H RECENTRES';
  const touchHint = document.querySelector('.site-label .hint-touch');
  if (touchHint) touchHint.textContent = 'DRAG TO PAN · PINCH TO ZOOM · TWIST TO TURN · HOLD A BUILDING TO MOVE IT';

  /* The engine. Progress is the engine's own count of bytes received.
     Every way the engine can fail ends on the card with a link to the
     original, never on 'Loading' for ever: a browser that cannot run it is
     told before anything downloads, a failure inside Godot's loader (which
     leaves its promises unhandled) is caught by the page's listeners, and a
     download or start that goes quiet is caught by a watchdog. */
  const box = document.querySelector('#world-loading'), bar = box?.querySelector('i'), line = box?.querySelector('small');
  const engineCanvas = document.getElementById('canvas');
  // The card's drawing (build.py's PLANT_INK): each line is inked in turn as
  // its share of the bytes arrives, so the drawing is the real progress. Set
  // only when the count changes, never per frame.
  const drawing = box?.querySelector('.plant-ink');
  const inks = drawing ? [...drawing.querySelectorAll('.ink')] : [];
  const lengths = inks.map(path => +path.dataset.len || 1), allLength = lengths.reduce((a, b) => a + b, 0);
  const pointer = drawing?.querySelector('.pointer'), totalLabel = drawing?.querySelector('.total');
  function ink(fraction) {
    let start = 0;
    inks.forEach((path, n) => {
      const share = lengths[n] / allLength, done = Math.max(0, Math.min(1, (fraction - start) / share));
      start += share;
      path.style.strokeDashoffset = 100 - 100 * done;
    });
    pointer?.setAttribute('transform', 'translate(' + (232 * Math.max(0, Math.min(1, fraction))).toFixed(1) + ' 0)');
  }
  // What the player sees: the stylesheet's offset until the first count.
  window.loadingInk = () => inks.map(path => parseFloat(getComputedStyle(path).strokeDashoffset));
  window.loadingBytes = () => bytes;
  const mb = n => (n / 1048576).toFixed(1);
  // Seconds of quiet allowed, counted only while the page is in view: Godot
  // downloads and starts from animation frames, which a hidden tab does not get.
  const STALLED = 30, SLOW_START = 60;
  let loading = false, downloaded = false, bytes = 0, quiet = 0, watchdog = 0, hiding = 0;
  // The page's own scripts live in src/; an error or rejection from them is
  // the page's business, not a sign that the engine failed.
  // Judged by where an error began, its top stack frame: boot3d.js is in src/
  // too and starts the engine, so a whole stack would name it for every
  // engine failure. A plain URL (an error event's filename) is its own place.
  const firstPlace = where => {
    const text = String(where || '');
    for (const frame of text.split('\n')) {
      if (!/^\s*at\s|@/.test(frame)) continue;
      const url = frame.match(/(?:https?|file|blob|about):[^\s)]+/);
      if (url) return url[0];
    }
    return text;
  };
  const fromPage = where => /\/src\/[^/:]+\.js/.test(firstPlace(where));
  // The engine's message as a sentence: Godot's own end with no full stop.
  const reason = error => String(error && error.message || error || 'an unknown error').trim().replace(/([^.!?])$/, '$1.');
  function onRejection(e) {
    if (!fromPage(e.reason && e.reason.stack)) failed('The 3D engine stopped: ' + reason(e.reason));
  }
  function onError(e) {
    if (!fromPage(e.filename) && !fromPage(e.error && e.error.stack)) failed('The 3D engine stopped: ' + reason(e.error || e.message));
  }
  function tick() {
    if (!loading || document.hidden) return;
    quiet++;
    if (!downloaded && quiet >= STALLED) failed('The 3D engine stopped arriving.');
    else if (downloaded && quiet >= SLOW_START) {
      failed('The 3D view is taking longer than it should to start, and may still appear here.', '3D view slow to start');
    }
  }
  function stopLoading() {
    loading = false;
    clearInterval(watchdog);
    removeEventListener('unhandledrejection', onRejection);
    removeEventListener('error', onError);
  }
  window.worldReady = () => {
    stopLoading();
    // Godot makes its canvas focusable to take keys, but the page handles every
    // key and the canvas is hidden from assistive technology: focus left on it
    // would be stuck on something nobody can see.
    if (engineCanvas) engineCanvas.tabIndex = -1;
    if (!box) return;
    // The plant can be drawn before the engine's last count arrives: the
    // card fades out whole, never half inked.
    ink(1);
    if (totalLabel && !totalLabel.textContent && bytes > 0) totalLabel.textContent = mb(bytes) + ' MB';
    // Also clears a 'slow to start' card: the plant came after all.
    box.classList.add('done');
    clearTimeout(hiding);
    hiding = setTimeout(() => { box.hidden = true; }, 400);
  };
  // The smallest module that uses WebAssembly SIMD, which the engine needs
  // (Safari 16.4, Firefox 89, Chrome 91 and later).
  const SIMD_PROBE = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
  function unsupported() {
    // The published engine comes gzipped in pieces and is unpacked by the
    // browser (publish.py), which needs DecompressionStream.
    if (window.CM3D_ENGINE_PARTS && typeof DecompressionStream === 'undefined') return 'it cannot unpack the engine (no DecompressionStream)';
    try { if (!WebAssembly.validate(new Uint8Array(SIMD_PROBE))) return 'no WebAssembly SIMD'; } catch { return 'no WebAssembly'; }
    return '';
  }
  window.startWorld = (config, threads) => {
    if (typeof Engine === 'undefined') { failed('The 3D engine did not load.'); return; }
    const cannot = unsupported();
    if (cannot) { failed('This browser cannot run the 3D view: ' + cannot + '.'); return; }
    const missing = Engine.getMissingFeatures({threads});
    if (missing.length) { failed('This browser cannot run the 3D view: ' + missing.join(', ') + '.'); return; }
    // Godot's own answer to a lost graphics context is a blocking alert and a
    // dead floor. This listener is added before Godot's, so it runs first and
    // stops it, and offers a reload or the original instead.
    engineCanvas?.addEventListener('webglcontextlost', e => {
      e.stopImmediatePropagation();
      e.preventDefault();
      failed('The 3D view lost its graphics.', '3D view stopped', true);
    });
    // Godot puts its own logo in the tab when it starts: it looks for this
    // id, makes a rel="icon" link if there is none, and fills in its href.
    // A link with the id and no rel takes that picture and shows nothing,
    // so the tab keeps the game's icon from brand/.
    if (!document.getElementById('-gd-engine-icon')) {
      const decoy = document.createElement('link');
      decoy.id = '-gd-engine-icon';
      document.head.appendChild(decoy);
    }
    loading = true;
    ink(0);
    addEventListener('unhandledrejection', onRejection);
    addEventListener('error', onError);
    watchdog = setInterval(tick, 1000);
    try {
      // Godot draws into its own buffer and copies the complete picture to
      // this canvas each frame. Keeping another copy on the browser side
      // makes WebKit reject that transfer after the first few frames.
      // The first getContext call fixes these flags for Godot as well.
      const gl = engineCanvas?.getContext('webgl2', {
        alpha: false, antialias: false, preserveDrawingBuffer: false
      });
      if (!gl) {
        failed('The browser could not open the 3D canvas. Close other 3D tabs and try again.', '3D view unavailable', true);
        return;
      }
      const engine = new Engine(config);
      engine.startGame({
        onProgress(current, total) {
          if (current > bytes) { bytes = current; quiet = 0; }
          if (!downloaded && total > 0 && current >= total) { downloaded = true; quiet = 0; }
          // The size goes on the drawing even if the plant came first.
          if (totalLabel && !totalLabel.textContent && total > 0) totalLabel.textContent = mb(total) + ' MB';
          if (!box || !loading) return;
          // The game runs while the engine arrives; the line says so.
          if (total > 0) {
            bar.style.width = Math.min(100, current / total * 100) + '%';
            ink(current / total);
            line.textContent = mb(current) + ' of ' + mb(total) + ' MB · you can play meanwhile';
          } else line.textContent = mb(current) + ' MB · you can play meanwhile';
        }
      }).then(() => {
        if (!downloaded) { downloaded = true; quiet = 0; }
        // With no total from the engine (a cached copy can come without one)
        // the label waited; now the size is known, even if the plant is
        // already drawn and the card gone.
        if (totalLabel && !totalLabel.textContent && bytes > 0) totalLabel.textContent = mb(bytes) + ' MB';
        if (line && loading) {
          line.textContent = 'Starting';
          // All of it is here: the drawing is finished and the tower's rim
          // fills while the engine starts, which has no count to show.
          ink(1);
          box.classList.add('starting');
        }
      }, error => failed(reason(error)));
    } catch (error) { failed(reason(error)); }
  };
  // The controls already work while the engine downloads. Keep changes
  // here if saving fails. An unread plant still needs its recovery links.
  function canLeave() {
    if (viewing || saveBlocked || savedElsewhere) return true;
    return saveGame() || (!document.body.classList.contains('world-ready') && untouchedPlant(game));
  }
  // On the website the classic 2D page is in classic/ (3.0.0-beta.2); served
  // from this project, it is /powerworks/. The query string keeps ui.js from
  // sending a player who chose 3D straight back here; a ready-made plant
  // stays the same plant.
  const originalLink = () => (window.CRITICAL_MASS_SITE ? 'classic/' : location.pathname.includes('/powerworks-3d/') ? '/powerworks/' : '../') +
    '?from=3d' + (viewing ? stageLink(viewing) : '');
  function failed(why, title = '3D view unavailable', reload = false) {
    stopLoading();
    if (!box) return;
    clearTimeout(hiding);
    box.hidden = false;
    box.classList.remove('done', 'starting');
    box.classList.add('failed');
    box.querySelector('strong').textContent = title;
    line.textContent = '';
    line.append(why + ' The game still runs: ');
    if (reload) {
      const again = document.createElement('a');
      again.href = location.href;
      again.textContent = 'reload';
      // A link to the page itself does not reload it when the address has a #.
      again.addEventListener('click', e => { e.preventDefault(); if (canLeave()) location.reload(); });
      line.append(again, ' or ');
    }
    const a = document.createElement('a');
    a.href = originalLink();
    a.textContent = 'play the original';
    a.addEventListener('click', e => {
      if (canLeave()) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // Keep the 3D preference on a refused switch.
    });
    // Following it is choosing the original, as the choice in Settings is: the
    // next plain visit then opens the original, not this page again.
    a.addEventListener('click', () => { try { localStorage.setItem(VIEW_KEY, '2d'); } catch { /* this visit only */ } });
    line.append(a, '.');
  }
})();
