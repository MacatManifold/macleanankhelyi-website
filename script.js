// =========================================================
// Maclean Ankhelyi: personal site, freight edition
// Page motion and the wiring for the Hammer Down minigame (game.js).
// Everything degrades to a plain, readable page: no script, no game
// file, or "reduce motion" each just switch pieces off.
// =========================================================

(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const root = document.documentElement;
  const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const money = (n) => '$' + Math.round(n).toLocaleString('en-US');

  // ---------- Small static bits ----------
  const yearEl = $('#year');
  if (yearEl) yearEl.textContent = new Date().getFullYear();

  // Time in current role, counted from its start month (data-since="YYYY-MM")
  $$('[data-since]').forEach((el) => {
    const m = /^(\d{4})-(\d{2})$/.exec(el.getAttribute('data-since'));
    if (!m) return;
    const now = new Date();
    const total = (now.getFullYear() - m[1]) * 12 + (now.getMonth() + 1 - m[2]);
    if (total < 1) return;
    const yrs = Math.floor(total / 12), mo = total % 12, parts = [];
    if (yrs) parts.push(yrs + (yrs === 1 ? ' yr' : ' yrs'));
    if (mo) parts.push(mo + ' mo');
    el.textContent = parts.join(' ');
  });

  // ---------- Bar height (sections and the pinned route sit under it) ----------
  const bar = $('#bar');
  const barH = () => (bar ? bar.offsetHeight : 0);
  const syncBar = () => root.style.setProperty('--bar-h', barH() + 'px');
  syncBar();

  // ---------- Stops: every section is a mile marker ----------
  const stops = {};
  const stopEls = $$('[data-stop]');
  stopEls.forEach((el) => {
    const parts = el.getAttribute('data-stop').split('|');
    stops[el.id] = { mile: parts[0], name: parts[1] };
  });
  const mileLabel = $('#mileLabel');
  const navLinks = $$('.nav .lk');
  function setActive(id) {
    const st = stops[id];
    if (st && mileLabel) {
      // "MILE 03" plus the section name; the name is dropped on narrow phones (CSS)
      mileLabel.textContent = st.mile;
      const nm = document.createElement('span');
      nm.textContent = ' \u00b7 ' + st.name.toUpperCase();
      mileLabel.appendChild(nm);
    }
    // The backhaul is part of Experience as far as the nav is concerned
    const navId = id === 'route' ? 'experience' : id;
    navLinks.forEach((a) => a.classList.toggle('on', a.getAttribute('data-go') === navId));
  }
  if ('IntersectionObserver' in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) setActive(e.target.id); });
    }, { rootMargin: '-45% 0px -50% 0px' });
    stopEls.forEach((el) => spy.observe(el));
  }

  // ---------- Dock door: opens on load, drops and lifts between sections ----------
  const door = $('#door');
  const doorMile = $('#doorMile'), doorName = $('#doorName'), doorPct = $('#doorPct');
  let doorBusy = false;

  function ready() { root.classList.add('is-ready'); }

  if (!door || still) {
    if (door) door.classList.add('is-up', 'is-off');
    ready();
  } else {
    let loaded = document.readyState === 'complete';
    const fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
    const onload = loaded ? Promise.resolve() : new Promise((r) => window.addEventListener('load', r, { once: true }));
    Promise.race([Promise.all([fonts, onload]), new Promise((r) => setTimeout(r, 2200))]).then(() => { loaded = true; });
    const t0 = performance.now();
    (function tick(now) {
      let pct = Math.min(1, (now - t0) / 900);
      if (!loaded) pct = Math.min(pct, 0.93);
      doorPct.textContent = 'Loading ' + String(Math.round(pct * 100)).padStart(3, '0') + '%';
      if (pct < 1) requestAnimationFrame(tick);
      else setTimeout(() => { door.classList.add('is-up'); ready(); }, 140);
    })(t0);
  }

  function jumpTo(id) {
    if (id === 'top') { window.scrollTo(0, 0); return; }
    const el = document.getElementById(id);
    if (!el) return;
    window.scrollTo(0, Math.round(el.getBoundingClientRect().top + window.scrollY - barH() + 1));
  }

  // Navigate behind the door: it drops with the destination on it, the page jumps, it lifts.
  function go(id, after) {
    if (!document.getElementById(id)) return;
    if (!door || still) { jumpTo(id); if (after) after(); return; }
    if (doorBusy) return;
    doorBusy = true;
    const st = stops[id] || { mile: '', name: '' };
    doorMile.textContent = st.mile;
    doorName.textContent = st.name;
    doorPct.textContent = '';
    door.classList.add('is-fast');
    door.classList.remove('is-up');
    setTimeout(() => {
      jumpTo(id);
      if (after) after();
      setActive(id);
      door.classList.add('is-up');
      setTimeout(() => { doorBusy = false; }, 460);
    }, 440);
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest ? e.target.closest('[data-go]') : null;
    if (!a) return;
    e.preventDefault();
    const id = a.getAttribute('data-go');
    if (gameOn()) go(id, quitGame); else go(id);
  });

  // ---------- Reveals ----------
  // Checked by position in the frame loop below. (An IntersectionObserver can't be used here:
  // the wipe starts from a zero-area clip-path, which Chromium reports as never intersecting.)
  let pendingRv = $$('[data-rv]');
  const board = $('#board');
  if (board) pendingRv.push(board);
  $$('.chips').forEach((ul) => $$('li', ul).forEach((li, i) => li.style.setProperty('--i', i)));
  function revealAll() { pendingRv.forEach((el) => el.classList.add('in')); pendingRv = []; }
  if (still) revealAll();

  // ---------- Odometers: digits roll up to their value ----------
  const odos = $$('.odo');
  odos.forEach((el) => {
    const val = el.getAttribute('data-odo') || el.textContent;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', val);
    el.textContent = '';
    let n = 0;
    val.split('').forEach((ch) => {
      if (/\d/.test(ch)) {
        const reel = document.createElement('span');
        reel.className = 'reel';
        reel.setAttribute('aria-hidden', 'true');
        const strip = document.createElement('span');
        strip.className = 'reel__strip';
        strip.style.setProperty('--d', ch);
        strip.style.setProperty('--i', n++);
        for (let k = 0; k < 20; k++) {
          const d = document.createElement('span');
          d.textContent = String(k % 10);
          strip.appendChild(d);
        }
        reel.appendChild(strip);
        el.appendChild(reel);
      } else {
        const s = document.createElement('span');
        s.className = 'odo__ch';
        s.setAttribute('aria-hidden', 'true');
        s.textContent = ch;
        el.appendChild(s);
      }
    });
  });
  const manifest = $('#manifest'), stamp = $('#stamp');
  function rollOdos() {
    odos.forEach((el) => el.classList.add('go'));
    if (stamp) setTimeout(() => stamp.classList.add('go'), still ? 0 : 2100);
  }
  if (manifest && !still && 'IntersectionObserver' in window) {
    const oio = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      oio.disconnect();
      rollOdos();
    }, { threshold: 0.45 });
    oio.observe(manifest);
  } else rollOdos();

  // ---------- Lede: words light up as you scroll through them ----------
  const lede = $('#lede');
  let words = [];
  if (lede && !still) {
    const text = lede.textContent.trim().split(/\s+/);
    lede.textContent = '';
    text.forEach((w, i) => {
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = w;
      lede.appendChild(s);
      if (i < text.length - 1) lede.appendChild(document.createTextNode(' '));
      words.push(s);
    });
  }

  // ---------- HOS log ticks ----------
  const hosTicks = $('#hosTicks'), hosLine = $('#hosLine'), hos = $('#hos');
  if (hosTicks) {
    const NS = 'http://www.w3.org/2000/svg';
    for (let h = 0; h <= 24; h++) {
      const x = 70 + (920 / 24) * h;
      const ln = document.createElementNS(NS, 'line');
      ln.setAttribute('x1', x); ln.setAttribute('x2', x);
      ln.setAttribute('y1', 10); ln.setAttribute('y2', 190);
      hosTicks.appendChild(ln);
    }
  }

  // ---------- The backhaul: vertical scroll drives a sideways route ----------
  const route = $('#route'), track = $('#routeTrack'), routeYear = $('#routeYear');
  const stopCards = track ? $$('.stop', track) : [];
  let travel = 0;
  function layoutRoute() {
    if (!route || !track) return;
    syncBar();
    // Pinning needs a real, scrolling viewport. An implausibly tall one means the page sits in a
    // frame that grows to fit it (nothing scrolls inside, and pinning would feed the frame's own
    // height back into the page), so there the route stays stacked.
    const pin = !still && window.innerWidth >= 900 && window.innerHeight >= 620 && window.innerHeight <= 1700;
    route.classList.toggle('is-pinned', pin);
    if (!pin) { route.style.height = ''; track.style.transform = ''; travel = 0; return; }
    travel = Math.max(0, track.scrollWidth - window.innerWidth);
    route.style.height = Math.round(window.innerHeight - barH() + travel) + 'px';
  }
  layoutRoute();
  window.addEventListener('resize', layoutRoute);
  window.addEventListener('load', layoutRoute);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutRoute);
  if (track && window.ResizeObserver) new ResizeObserver(layoutRoute).observe(track);

  // ---------- One frame loop for everything scroll-linked ----------
  const progress = $('#progress');
  const ticker = $('#ticker');
  let lastY = window.scrollY, vel = 0, tickX = 0, lastT = performance.now(), lastYear = '';

  function frame(now) {
    const dt = Math.min(50, now - lastT); lastT = now;
    const y = window.scrollY, dy = y - lastY; lastY = y;
    vel += (dy - vel) * 0.18;
    const vh = window.innerHeight;

    if (progress) {
      const max = document.documentElement.scrollHeight - vh;
      progress.style.transform = 'scaleX(' + (max > 0 ? clamp(y / max, 0, 1) : 0) + ')';
    }

    // Ticker: drifts left on its own; scrolling shoves it and leans it
    if (ticker && !still) {
      const half = ticker.scrollWidth / 2;
      tickX -= dt * 0.05 + dy * 0.9;
      if (half > 0) { while (tickX <= -half) tickX += half; while (tickX > 0) tickX -= half; }
      ticker.style.transform = 'translate3d(' + tickX.toFixed(1) + 'px,0,0) skewX(' + clamp(-vel * 0.5, -14, 14).toFixed(2) + 'deg)';
    }

    if (pendingRv.length) {
      const line = vh * 0.9;
      pendingRv = pendingRv.filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.top < line && r.bottom > -40) { el.classList.add('in'); return false; }
        return r.bottom > -40 ? true : (el.classList.add('in'), false);
      });
    }

    if (words.length) {
      const r = lede.getBoundingClientRect();
      const p = clamp((vh * 0.9 - r.top) / (vh * 0.42), 0, 1);     // all lit by the time it reaches mid-screen
      const lit = p * (words.length + 1);
      for (let i = 0; i < words.length; i++) words[i].classList.toggle('on', i < lit);
    }

    if (hosLine && hos && !still) {
      const r = hos.getBoundingClientRect();
      const p = clamp((vh * 0.9 - r.top) / (vh * 0.55), 0, 1);
      hosLine.style.strokeDashoffset = (1 - p).toFixed(4);
    }

    if (route && travel > 0) {
      const r = route.getBoundingClientRect();
      const p = clamp((barH() - r.top) / travel, 0, 1);
      const x = p * travel;
      track.style.transform = 'translate3d(' + (-x).toFixed(1) + 'px,0,0)';
      route.style.setProperty('--x', (-x * 0.9).toFixed(1) + 'px');
      route.style.setProperty('--p', (4 + p * 78).toFixed(2) + '%');
      // Which stop is under the marker
      let yr = lastYear;
      const mid = window.innerWidth * 0.4;
      for (let i = 0; i < stopCards.length; i++) {
        const sr = stopCards[i].getBoundingClientRect();
        if (sr.left <= mid) yr = stopCards[i].getAttribute('data-year');
      }
      if (yr && yr !== lastYear && routeYear) { routeYear.textContent = yr; lastYear = yr; }
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // =========================================================
  // Hammer Down: the hero highway is the game
  // =========================================================
  const hero = $('#top'), canvas = $('#road');
  const playBtns = [$('#playBtn'), $('#playBtn2')].filter(Boolean);
  const hud = {
    miles: $('#hudMiles'), total: $('#hudTotal'), bar: $('#hudBar'), loads: $('#hudLoads'), rev: $('#hudRev'),
    strikes: $('#hudStrikes'), auto: $('#hudAuto'), autoCell: $('#hudAutoCell')
  };
  const countEl = $('#countN'), toast = $('#toast'), pauseBox = $('#pause'), pod = $('#pod');
  const BEST_KEY = 'hammerdown.best';
  const MILES = 10, STRIKES = 3;
  let game = null, state = 'attract';

  function gameOn() { return state !== 'attract'; }

  function readBest() { try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch (e) { return 0; } }
  function saveBest(v) { try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) { /* storage unavailable: fine */ } }

  function flash(text, bad) {
    if (!toast) return;
    toast.textContent = text;
    toast.classList.toggle('is-bad', !!bad);
    if (toast.animate && !still) {
      toast.animate(
        [{ opacity: 0, transform: 'translateY(14px) scale(.9)' }, { opacity: 1, transform: 'none', offset: 0.18 }, { opacity: 1, transform: 'none', offset: 0.7 }, { opacity: 0, transform: 'translateY(-18px)' }],
        { duration: 900, easing: 'ease-out', fill: 'both' }
      );
    }
  }

  function drawStrikes(n, max) {
    if (!hud.strikes) return;
    if (hud.strikes.children.length !== max) {
      hud.strikes.textContent = '';
      for (let i = 0; i < max; i++) hud.strikes.appendChild(document.createElement('i'));
    }
    Array.from(hud.strikes.children).forEach((el, i) => el.classList.toggle('hit', i < n));
  }

  function onHud(h) {
    hud.miles.textContent = h.miles.toFixed(1);
    hud.total.textContent = h.milesTotal;
    hud.bar.style.transform = 'scaleX(' + clamp(h.miles / h.milesTotal, 0, 1) + ')';
    hud.loads.textContent = h.loads;
    hud.rev.textContent = money(h.revenue);
    drawStrikes(h.strikes, h.strikesMax);
    hud.auto.style.transform = 'scaleX(' + clamp(h.autobid || 0, 0, 1) + ')';
    hud.autoCell.classList.toggle('on', (h.autobid || 0) > 0);
    if (h.countdown != null && countEl) countEl.textContent = h.countdown > 0 ? h.countdown : 'Go';
  }

  function onEvent(evt) {
    if (evt.type === 'load') flash('+' + money(evt.revenue));
    else if (evt.type === 'strike') flash('Strike ' + evt.strikes, true);
    else if (evt.type === 'autobid') flash('Auto-bid on');
  }

  function onState(s) {
    state = s;
    const on = s !== 'attract';
    hero.classList.toggle('is-game', on);
    hero.classList.toggle('is-count', s === 'countdown');
    hero.classList.toggle('is-over', s === 'over');
    root.classList.toggle('is-gaming', s === 'countdown' || s === 'playing' || s === 'paused');
    if (pauseBox) pauseBox.hidden = s !== 'paused';
    if (s !== 'over' && pod) pod.hidden = true;
    $('#hud').setAttribute('aria-hidden', on ? 'false' : 'true');
  }

  function onEnd(res) {
    const total = res.revenue + (res.bonus || 0);
    const best = readBest();
    const isBest = total > best;
    if (isBest) saveBest(total);
    $('#podLoads').textContent = res.loads;
    $('#podMiles').textContent = (res.miles || 0).toFixed(1);
    $('#podStrikes').textContent = res.strikes + ' of ' + STRIKES;
    $('#podRev').textContent = money(res.revenue);
    $('#podBonus').textContent = money(res.bonus || 0);
    $('#podTotal').textContent = money(total);
    $('#podBest').textContent = money(Math.max(best, total));
    $('#podBestK').textContent = isBest && total > 0 ? 'New best run' : 'Best run';
    const st = $('#podStamp');
    st.textContent = res.delivered ? 'Delivered' : 'Out of service';
    st.classList.remove('go');
    pod.hidden = false;
    void st.offsetWidth; // restart the stamp animation
    st.classList.add('go');
    const again = $('#againBtn');
    if (again) again.focus({ preventScroll: true });
  }

  // Idle framing: horizon just under the name, sun to the right of it on wide screens
  function framing() {
    const name = $('.hero__name'), r = hero.getBoundingClientRect();
    const wide = window.innerWidth >= 900;
    let horizon = 0.56;
    if (name && r.height > 0) horizon = clamp((name.getBoundingClientRect().bottom - r.top + (wide ? 0 : 26)) / r.height, 0.36, 0.6);
    return { horizon: horizon, sunX: wide ? 0.82 : 0.5 };
  }

  function startGame() {
    if (!game) return;
    if (pod) pod.hidden = true;
    drawStrikes(0, STRIKES);
    // Park the hero exactly under the bar so the road fills the screen
    window.scrollTo(0, Math.max(0, Math.round(hero.getBoundingClientRect().top + window.scrollY - barH())));
    game.setVisible(true);
    game.start();
  }
  function quitGame() {
    if (!game) return;
    game.quit();
  }

  if (hero && canvas && window.HammerDown && canvas.getContext) {
    try {
      game = window.HammerDown.mount(canvas, {
        fontDisplay: '"Barlow Condensed", "Arial Narrow", sans-serif',
        fontMono: '"IBM Plex Mono", ui-monospace, monospace',
        billboards: ['1ST HIRE AT MANIFOLD', '30+ CUSTOMERS MANAGED', '500K+ AUTOMATED BIDS', '$90M+ CUSTOMER REVENUE', '163 PRS SHIPPED', 'HIRING? TAKE THE NEXT EXIT'],
        milesTotal: MILES,
        strikesMax: STRIKES,
        sunX: framing().sunX,
        horizon: framing().horizon,
        reducedMotion: still,
        onState: onState, onHud: onHud, onEvent: onEvent, onEnd: onEnd
      });
    } catch (err) {
      game = null;
    }
  }

  if (game) {
    playBtns.forEach((b) => b.addEventListener('click', () => {
      if (b.id === 'playBtn2') go('top', startGame); else startGame();
    }));
    $('#quitBtn').addEventListener('click', quitGame);
    $('#backBtn').addEventListener('click', quitGame);
    $('#againBtn').addEventListener('click', startGame);
    $('#resumeBtn').addEventListener('click', () => game.resume());

    // On-screen steering for touch
    [['#steerL', -1], ['#steerR', 1]].forEach((pair) => {
      const b = $(pair[0]);
      if (!b) return;
      const press = (e) => { e.preventDefault(); game.setSteer(pair[1]); };
      const release = () => game.setSteer(0);
      b.addEventListener('pointerdown', press);
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => b.addEventListener(t, release));
    });

    const reframe = () => { if (game.setFraming) game.setFraming(framing()); };
    window.addEventListener('resize', reframe);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(reframe);
    window.addEventListener('load', reframe);

    // Don't burn frames when the hero is off screen. If focus or a jump carries the page away
    // mid-run, park the truck so the page is never left scroll-locked behind a hidden game.
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting && gameOn()) quitGame();
          game.setVisible(e.isIntersecting);
        });
      }, { threshold: 0.02 }).observe(hero);
    }
    // The game drops its own key handling once a run is over, so Escape on the end card is ours
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state === 'over') quitGame(); });
  } else if (hero) {
    hero.classList.add('no-game');
    document.body.classList.add('no-game-page');
  }
})();
