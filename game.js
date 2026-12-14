// =========================================================
// HAMMER DOWN: a pseudo-3D truck highway minigame.
// One file, no dependencies, 2D canvas only. Everything is drawn in code.
//
//   const game = HammerDown.mount(canvas, options)
//
// The same canvas idles as a backdrop ("attract": road only, no truck)
// and becomes the game on game.start(). The page owns HUD and menus
// through the onState / onHud / onEvent / onEnd callbacks.
// =========================================================
(function () {
  'use strict';

  // ---- Palette (matches the site) ----
  var C = {
    ink: '#111315', road: '#25282D', road2: '#212428', verge: '#0D0E10', verge2: '#121416',
    hi: '#FFC400', paper: '#F2F0EA', red: '#D62828', gray: '#5A5F66', gray2: '#A9ADB3',
    glow: '#3A2C00', ridge: '#08090A', tire: '#060607'
  };

  // ---- World constants ----
  var SEG = 200;             // length of one road segment (world units)
  var ROAD_W = 2000;         // half the road width
  var LANES = 3;
  var CAM_H = 1500;          // camera height above the road
  var DEPTH = 1 / Math.tan((100 / 2) * Math.PI / 180); // camera depth from a 100 degree field of view
  var PLAYER_Z = CAM_H * DEPTH * 1.1;                  // how far ahead of the camera the truck sits
  var DRAW = 170;            // segments drawn each frame
  var MILE_SEGS = 400;       // one "mile" of road
  var MAX_SPEED = SEG * 60;  // world units per second
  var STEP = 1 / 60;
  var LANE_X = [-2 / 3, 0, 2 / 3];   // lane centers, in road half-widths
  var TRUCK_HALF = 0.2;      // truck half-width, in road half-widths

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeIn(a, b, t) { return a + (b - a) * t * t; }
  function easeInOut(a, b, t) { return a + (b - a) * ((-Math.cos(t * Math.PI) / 2) + 0.5); }
  function rng(seed) { // mulberry32: small seeded generator so runs are repeatable
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mount(canvas, opts) {
    opts = opts || {};
    var ctx = canvas.getContext('2d');
    var fontDisplay = opts.fontDisplay || '"Arial Narrow", sans-serif';
    var billboards = opts.billboards && opts.billboards.length ? opts.billboards : ['HAMMER DOWN'];
    var trailerText = opts.trailerText || '';
    var fontTrailer = opts.fontTrailer || fontDisplay;
    var milesTotal = opts.milesTotal || 10;
    var strikesMax = opts.strikesMax || 3;
    var seed = opts.seed || 20261213;
    var reduced = !!opts.reducedMotion;
    var sunX = opts.sunX == null ? 0.5 : opts.sunX;
    var horizonAttract = opts.horizon == null ? 0.56 : opts.horizon;   // where the horizon sits while idling
    var horizonPlay = opts.horizonPlay == null ? 0.46 : opts.horizonPlay; // and while driving (more road)
    var horizonFrac = horizonAttract, view = 0;                          // view: 0 = idle framing, 1 = driving framing
    var noop = function () {};
    var onState = opts.onState || noop, onHud = opts.onHud || noop, onEvent = opts.onEvent || noop, onEnd = opts.onEnd || noop;

    // ---- Canvas metrics ----
    var W = 0, H = 0, dpr = 1, horizonY = 0, xScale = 1, yScale = 1, vpShift = 0;
    function resize() {
      var r = canvas.getBoundingClientRect();
      var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
      W = w; H = h;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      frameView();
      dirty = true;
    }
    // Framing: idle, the road runs off toward the sun and the horizon sits where the page asks;
    // driving, the camera squares up behind the truck and drops the horizon to show more road.
    function frameView() {
      var e = view * view * (3 - 2 * view);
      horizonFrac = lerp(horizonAttract, horizonPlay, e);
      horizonY = Math.round(H * horizonFrac);
      // Same road shape on any canvas: about 70% of a wide canvas, nearly all of a phone's
      xScale = Math.min(W * 0.42, H * 0.5);
      yScale = H - horizonY;
      vpShift = (sunX - 0.5) * W * 0.86 * (1 - e);
    }

    // ---- Track ----
    var segments = [], trackLen = 0, finishSeg = milesTotal * MILE_SEGS;
    function addSegment(curve, y) {
      var n = segments.length, lastY = n ? segments[n - 1].y2 : 0;
      segments.push({
        i: n, curve: curve, y1: lastY, y2: y, band: Math.floor(n / 3) % 2,
        props: [], dyn: [], clip: 0,
        p1: { sx: 0, sy: 0, sw: 0, s: 0, cz: 0 }, p2: { sx: 0, sy: 0, sw: 0, s: 0, cz: 0 }
      });
    }
    function addRoad(enter, hold, leave, curve, hill) {
      var startY = segments.length ? segments[segments.length - 1].y2 : 0;
      var endY = startY + hill * SEG, total = enter + hold + leave, n;
      for (n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
      for (n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
      for (n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
    }
    function buildTrack() {
      var r = rng(seed);
      segments.length = 0;
      addRoad(20, 30, 20, 0, 0);
      while (segments.length < finishSeg - 150) {
        var lastY = segments[segments.length - 1].y2 / SEG;
        var hill = clamp((r() * 2 - 1) * 10 - lastY * 0.35, -10, 10); // gentle rises that drift back to level
        if (r() < 0.36) addRoad(10, 20 + Math.floor(r() * 50), 10, 0, hill * 0.6);
        else {
          var curve = (1.1 + r() * 1.9) * (r() < 0.5 ? -1 : 1);
          addRoad(30, 25 + Math.floor(r() * 55), 30, curve, hill);
        }
      }
      // Flatten out and run straight through the finish, then leave a tail to draw past it
      addRoad(40, 40, 40, 0, -segments[segments.length - 1].y2 / SEG);
      while (segments.length < finishSeg + 320) addSegment(0, 0);
      trackLen = segments.length * SEG;

      // Roadside furniture
      var i, k = 0;
      for (i = 0; i < segments.length; i += 8) {
        segments[i].props.push({ kind: 'post', x: -1.16 }, { kind: 'post', x: 1.16 });
      }
      for (i = 150; i < segments.length - 60; i += 230) {
        if (Math.abs(i - finishSeg) < 120) continue;
        segments[i].props.push({ kind: 'board', x: (k % 2 ? -1 : 1) * 2.3, text: billboards[k % billboards.length] });
        k++;
      }
      for (i = MILE_SEGS; i < finishSeg; i += MILE_SEGS) {
        segments[i].props.push({ kind: 'mile', x: 1.42, n: Math.round(i / MILE_SEGS) });
      }
      segments[finishSeg].props.push({ kind: 'gantry', x: 0 });
    }

    // ---- Run state ----
    var state = 'attract';
    var position = 0;            // camera z along the track
    var speed = 0, playerX = 0, steerKey = 0, steerExt = 0, steerPtr = 0, steerSmooth = 0;
    var boost = false, brake = false;
    var ents = [];               // loads, cones, tokens, traffic
    var zones = [];              // coned-off lane stretches: {a, b, lane}
    var loads = 0, revenue = 0, strikes = 0, autobid = 0, invuln = 0, shake = 0, lastMile = 0;
    var countdown = 0, finishing = false, truckIn = 0, fade = 0, time = 0, spawnAt = 0;
    var pointerNx = 0, camSway = 0, sunShift = 0, ridgeOff = 0, brakeGlow = 0, hudClock = 0;
    var runRand = rng(seed + 1);
    var dirty = true;

    function setState(s) { if (s === state) return; state = s; onState(s); }
    function playerWorldZ() { return position + PLAYER_Z; }
    function miles() { return clamp(position / (MILE_SEGS * SEG), 0, milesTotal); }

    function zoneLaneAt(z, ahead) {     // which lane (if any) is coned off between z and z + ahead
      for (var i = 0; i < zones.length; i++) if (zones[i].b > z && zones[i].a < z + ahead) return zones[i].lane;
      return -1;
    }

    function layoutRun() {
      var r = rng(seed + 7), i, z;
      runRand = rng(seed + 1);
      ents.length = 0; zones.length = 0;
      // Cone zones: one outer lane closed for a stretch, announced by an arrow board
      for (i = 0; i < segments.length; i++) segments[i].props = segments[i].props.filter(function (p) { return p.kind !== 'arrow'; });
      var zs = Math.round(MILE_SEGS * 1.35);
      while (zs < finishSeg - 260) {
        var lane = r() < 0.5 ? 0 : 2, len = 78 + Math.floor(r() * 30), side = lane === 0 ? -1 : 1;
        zones.push({ a: zs * SEG, b: (zs + len) * SEG, lane: lane });
        for (i = 0; i <= len; i += 6) {
          var taper = Math.min(1, i / 30);   // cones walk in from the shoulder toward the lane line
          ents.push({ kind: 'cone', z: (zs + i) * SEG, x: side * lerp(1.0, 0.46, taper), w: 0.06, dead: false });
          if (i > 30 && i % 12 === 0) ents.push({ kind: 'cone', z: (zs + i) * SEG, x: side * 0.74, w: 0.06, dead: false });
        }
        segments[zs - 90].props.push({ kind: 'arrow', x: side * 1.5, dir: -side });
        segments[zs - 40].props.push({ kind: 'arrow', x: side * 1.5, dir: -side });
        zs += Math.round(MILE_SEGS * (1.15 + r() * 0.5));
      }
      // Loads: singles and short strings, never inside a closed lane
      z = 70;
      while (z < finishSeg - 120) {
        var closed = zoneLaneAt(z * SEG - 2000, 6000), ln;
        do { ln = Math.floor(r() * LANES); } while (ln === closed);
        var count = r() < 0.3 ? 3 : 1;
        for (i = 0; i < count; i++) ents.push({ kind: 'load', z: (z + i * 8) * SEG, x: LANE_X[ln], w: 0.2, phase: r() * 6.28, dead: false, fly: false });
        z += 34 + Math.floor(r() * 34);
      }
      // Auto-bid tokens about every two and a half miles
      for (var m = 2.2; m < milesTotal - 1; m += 2.5) {
        var tz = Math.round(m * MILE_SEGS) * SEG, tc = zoneLaneAt(tz - 2000, 6000), tl;
        do { tl = Math.floor(r() * LANES); } while (tl === tc);
        ents.push({ kind: 'token', z: tz, x: LANE_X[tl], w: 0.24, phase: 0, dead: false });
      }
    }

    function spawnTraffic() {
      var z = playerWorldZ() + (DRAW - 12) * SEG;
      if (z > (finishSeg - 60) * SEG) return;
      var near = 0, used = [false, false, false], i, e;
      for (i = 0; i < ents.length; i++) {
        e = ents[i];
        if (e.kind === 'car' && Math.abs(e.z - z) < 9000) { near++; used[e.lane] = true; }
      }
      if (near >= 2) return;
      var closed = zoneLaneAt(z - 4000, 84000), lane, tries = 0;
      if (closed >= 0) {
        // A lane is coned off somewhere this car could reach: it keeps to the far outer lane,
        // so the middle lane always stays open through the zone.
        lane = closed === 0 ? 2 : 0;
        if (used[lane] || near >= 1) return;
      } else {
        do { lane = Math.floor(runRand() * LANES); tries++; } while (used[lane] && tries < 8);
        if (used[lane]) return;
      }
      var big = runRand() < 0.3;
      ents.push({
        kind: 'car', big: big, lane: lane, z: z, x: LANE_X[lane], w: big ? 0.19 : 0.17, dead: false,
        v: MAX_SPEED * (0.36 + runRand() * 0.2), tone: Math.floor(runRand() * 3)
      });
    }

    function resetRun() {
      position = 0; speed = MAX_SPEED * 0.3; playerX = 0; steerSmooth = 0;
      loads = 0; revenue = 0; strikes = 0; autobid = 0; invuln = 0; shake = 0; lastMile = 0;
      finishing = false; spawnAt = 14000; brakeGlow = 0;
      layoutRun();
    }

    // ---- Simulation (fixed step) ----
    function hit(e) {
      e.dead = e.kind !== 'car';
      e.ghost = true;
      strikes++; invuln = 1.5; shake = 0.45; speed = Math.min(speed, MAX_SPEED * 0.3);
      onEvent({ type: 'strike', strikes: strikes });
      if (strikes >= strikesMax) endRun(false);
    }
    function collect(e) {
      e.dead = true;
      if (e.kind === 'load') {
        var v = Math.round((1400 + runRand() * 2400) / 50) * 50;
        loads++; revenue += v;
        onEvent({ type: 'load', revenue: v });
      } else {
        autobid = 6;
        onEvent({ type: 'autobid' });
      }
    }
    function endRun(delivered) {
      var bonus = delivered ? Math.round(5000 * (strikesMax - strikes) / strikesMax / 50) * 50 : 0;
      detachKeys();
      pushHud(true);
      setState('over');
      onEnd({ delivered: delivered, loads: loads, revenue: revenue, miles: Math.round(miles() * 10) / 10, strikes: strikes, bonus: bonus });
    }

    function update(dt) {
      time += dt;
      if (fade > 0) fade = Math.max(0, fade - dt * 2.6);
      var wantView = state === 'attract' ? 0 : 1;
      if (view !== wantView) { view = clamp(view + (wantView ? 1 : -1) * dt * 0.9, 0, 1); frameView(); }
      var seg = segments[Math.floor(playerWorldZ() / SEG) % segments.length];
      var sp = speed / MAX_SPEED;
      sunShift = lerp(sunShift, clamp(-seg.curve * 0.02, -0.06, 0.06), 0.02);
      ridgeOff += seg.curve * sp * dt * 46;

      if (state === 'attract') {
        truckIn = Math.max(0, truckIn - dt * 3);
        speed = lerp(speed, MAX_SPEED * 0.4, 0.03);
        position += speed * dt;
        if (position >= trackLen) position -= trackLen;
        camSway = lerp(camSway, pointerNx * 0.34, 0.04);
        playerX = camSway;
        return;
      }
      if (state === 'paused' || state === 'over') return;

      if (state === 'countdown') {
        countdown -= dt;
        truckIn = Math.min(1, truckIn + dt * 0.9);
        speed = lerp(speed, MAX_SPEED * 0.34, 0.05);
        position += speed * dt;
        playerX = lerp(playerX, 0, 0.08);
        if (countdown <= 0) { countdown = 0; setState('playing'); }
        pushHud(false);
        return;
      }

      // ---- playing ----
      truckIn = Math.min(1, truckIn + dt * 2);
      var progress = clamp(position / (finishSeg * SEG), 0, 1);
      var steer = clamp(steerKey + steerExt + steerPtr, -1, 1);
      if (finishing) steer = clamp(-playerX * 3, -1, 1);
      steerSmooth = lerp(steerSmooth, steer, 0.22);

      // Speed: the truck holds cruise by itself; up boosts, down brakes, the shoulder drags
      var target = MAX_SPEED * (0.74 + 0.13 * progress) * (boost ? 1.2 : 1);
      var off = Math.abs(playerX) > 0.82;
      if (off) target *= 0.55;
      if (finishing) speed = Math.max(0, speed - MAX_SPEED * 0.55 * dt);
      else if (brake) speed = Math.max(MAX_SPEED * 0.12, speed - MAX_SPEED * 0.8 * dt);
      else if (speed < target) speed = Math.min(target, speed + MAX_SPEED * 0.3 * dt);
      else speed = Math.max(target, speed - MAX_SPEED * (off ? 0.7 : 0.22) * dt);
      brakeGlow = lerp(brakeGlow, (brake || finishing || invuln > 1) ? 1 : 0, 0.2);
      sp = speed / MAX_SPEED;

      // Steering, with curves pushing the truck outward
      playerX += steerSmooth * 1.75 * sp * dt;
      playerX -= seg.curve * 0.115 * sp * sp * dt * 2;
      playerX = clamp(playerX, -0.97, 0.97);
      if (off && sp > 0.2) shake = Math.max(shake, 0.12);

      position += speed * dt;
      if (shake > 0) shake = Math.max(0, shake - dt);
      if (invuln > 0) invuln = Math.max(0, invuln - dt);
      if (autobid > 0) autobid = Math.max(0, autobid - dt);

      // Traffic appears ahead as the truck covers ground
      if (!finishing && position > spawnAt) {
        spawnTraffic();
        spawnAt = position + lerp(30000, 13000, progress) * (0.75 + runRand() * 0.5);
      }

      // Entities: move, magnetize, collide
      var pz = playerWorldZ(), i, e, j, o;
      for (i = ents.length - 1; i >= 0; i--) {
        e = ents[i];
        if (e.kind === 'car') {
          var v = e.v;
          for (j = 0; j < ents.length; j++) { // don't rear-end the car in front
            o = ents[j];
            if (o !== e && o.kind === 'car' && o.lane === e.lane && o.z > e.z && o.z - e.z < 1800) v = Math.min(v, o.v);
          }
          e.z += v * dt;
        } else if (e.kind === 'load' && !e.dead) {
          if (autobid > 0 && e.z > pz - 200 && e.z < pz + 6500) e.fly = true;
          if (e.fly) {           // auto-bid: the load comes to the truck
            e.x = lerp(e.x, playerX, 0.14);
            e.z = Math.max(pz + 150, e.z - (2600 + speed * 0.35) * dt);
          }
        }
        if (e.z < position - 400 || e.dead) { if (e.z < position - 400 || e.kind !== 'car') ents.splice(i, 1); continue; }
        var dz = e.z - pz;
        var reach = (e.w + TRUCK_HALF) * ((e.kind === 'load' || e.kind === 'token') ? 1.1 : 0.84);   // generous pickups, forgiving scrapes
        if (dz > -260 && dz < 620 && Math.abs(e.x - playerX) < reach) {
          if (e.kind === 'load' || e.kind === 'token') collect(e);
          else if (!e.ghost && invuln <= 0 && !finishing) { hit(e); if (state === 'over') return; }
        }
      }

      var m = Math.floor(miles());
      if (m > lastMile && m < milesTotal) { lastMile = m; onEvent({ type: 'mile', mile: m }); }
      if (!finishing && position >= finishSeg * SEG - PLAYER_Z) finishing = true;
      if (finishing && speed <= 40) { speed = 0; endRun(true); return; }
      pushHud(false);
    }

    function pushHud(force) {
      var now = time;
      if (!force && now - hudClock < 0.1) return;
      hudClock = now;
      onHud({
        miles: Math.round(miles() * 10) / 10, milesTotal: milesTotal, loads: loads, revenue: revenue,
        strikes: strikes, strikesMax: strikesMax, mph: Math.round(speed / MAX_SPEED * 80),
        autobid: autobid / 6, countdown: state === 'countdown' ? Math.ceil(countdown) : null
      });
    }

    // ---- Rendering ----
    // Project a road point: world (x offset from camera, height, distance) to screen
    function project(p, wx, wy, wz, camX, camY, camZ) {
      var cz = wz - camZ;
      p.cz = cz;
      p.s = DEPTH / cz;                                  // perspective scale at this distance
      p.sx = W / 2 + p.s * (wx - camX) * xScale;
      p.sy = horizonY - p.s * (wy - camY) * yScale;
      p.sx += vpShift * (1 - clamp((p.sy - horizonY) / yScale, 0, 1));   // lean the road toward the vanishing point
      p.sw = p.s * ROAD_W * xScale;
    }
    function quad(x1, y1, w1, x2, y2, w2, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1 - w1, y1); ctx.lineTo(x2 - w2, y2); ctx.lineTo(x2 + w2, y2); ctx.lineTo(x1 + w1, y1);
      ctx.closePath(); ctx.fill();
    }
    function drawSegment(s) {
      var p1 = s.p1, p2 = s.p2, y1 = p1.sy, y2 = p2.sy;
      ctx.fillStyle = s.band ? C.verge : C.verge2;
      ctx.fillRect(0, y2, W, y1 - y2 + 1);
      // Hazard-striped shoulders, then the road, then lane dashes
      var r1 = p1.sw * 1.07, r2 = p2.sw * 1.07;
      quad(p1.sx, y1, r1, p2.sx, y2, r2, s.band ? C.hi : C.ink);
      quad(p1.sx, y1, p1.sw, p2.sx, y2, p2.sw, s.band ? C.road : C.road2);
      if (s.band) {
        var l1 = p1.sw / 46, l2 = p2.sw / 46;
        for (var l = 1; l < LANES; l++) {
          var f = (l / LANES) * 2 - 1;
          quad(p1.sx + p1.sw * f, y1, l1, p2.sx + p2.sw * f, y2, l2, C.paper);
        }
      }
      // Distance haze so the road melts into the horizon
      var fog = clamp((p1.cz - 9000) / (DRAW * SEG - 9000), 0, 1);
      if (fog > 0.02) {
        ctx.globalAlpha = fog * fog * 0.92; ctx.fillStyle = C.ink;
        ctx.fillRect(0, y2, W, y1 - y2 + 1); ctx.globalAlpha = 1;
      }
    }

    var stars = (function () {
      var r = rng(99), out = [];
      for (var i = 0; i < 36; i++) out.push([r(), r() * 0.34, r() < 0.3 ? 2 : 1]);
      return out;
    })();
    var ridge = (function () {         // a repeating ridgeline profile, 0..1 heights
      var r = rng(7), pts = [], h = 0.5;
      for (var i = 0; i < 48; i++) { h = clamp(h + (r() - 0.5) * 0.5, 0.12, 1); pts.push(h); }
      return pts;
    })();

    function drawSky() {
      ctx.fillStyle = C.ink; ctx.fillRect(0, 0, W, H);
      var g = ctx.createLinearGradient(0, horizonY - H * 0.2, 0, horizonY);
      g.addColorStop(0, 'rgba(58,44,0,0)'); g.addColorStop(1, C.glow);
      ctx.fillStyle = g; ctx.fillRect(0, horizonY - H * 0.2, W, H * 0.2);
      ctx.fillStyle = C.paper; ctx.globalAlpha = 0.4;
      for (var i = 0; i < stars.length; i++) ctx.fillRect(Math.round(stars[i][0] * W), Math.round(stars[i][1] * H), stars[i][2], stars[i][2]);
      ctx.globalAlpha = 1;
      // Sun: a flat half disc sitting on the horizon
      var rad = Math.min(W * 0.1, H * 0.19);
      ctx.fillStyle = C.hi; ctx.beginPath();
      ctx.arc((sunX + sunShift) * W, horizonY + rad * 0.12, rad, Math.PI, 0); ctx.fill();
      // Ridgeline in front of it
      var step = Math.max(40, W / 22), n = ridge.length, base = ((ridgeOff % (step * n)) + step * n) % (step * n);
      var maxH = Math.min(H * 0.075, 64);
      ctx.fillStyle = C.ridge; ctx.beginPath(); ctx.moveTo(-step, horizonY + 2);
      for (var k = Math.floor(base / step) - 1; k * step - base <= W + step; k++) {
        ctx.lineTo(k * step - base, horizonY - ridge[((k % n) + n) % n] * maxH);
      }
      ctx.lineTo(W + step, horizonY + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.verge; ctx.fillRect(0, horizonY, W, H - horizonY);
    }

    function fitText(lines, maxW, px, weight, family) {   // shrink until the widest line fits
      family = family || fontDisplay;
      ctx.font = weight + ' ' + px + 'px ' + family;
      var widest = 0, i;
      for (i = 0; i < lines.length; i++) widest = Math.max(widest, ctx.measureText(lines[i]).width);
      if (widest > maxW) { px = px * maxW / widest; ctx.font = weight + ' ' + px + 'px ' + family; }
      return px;
    }
    function wrapWords(text, max) {
      var words = String(text).split(' '), lines = [], cur = '';
      for (var i = 0; i < words.length; i++) {
        if (cur && (cur + ' ' + words[i]).length > max) { lines.push(cur); cur = words[i]; }
        else cur = cur ? cur + ' ' + words[i] : words[i];
      }
      if (cur) lines.push(cur);
      return lines;
    }

    // Roadside props are drawn standing on the road edge of their segment's near line
    function drawProp(p, seg) {
      var s = seg.p1.s * xScale, x = seg.p1.sx + p.x * seg.p1.sw, y = seg.p1.sy, w, h, i;
      if (p.kind === 'post') {
        w = Math.max(1, 34 * s); h = 330 * s;
        ctx.fillStyle = C.gray; ctx.fillRect(x - w / 2, y - h, w, h);
        ctx.fillStyle = C.paper; ctx.fillRect(x - w / 2, y - h, w, Math.max(1, h * 0.22));
      } else if (p.kind === 'board') {
        w = 2500 * s; h = 1250 * s; var leg = 760 * s;
        if (w < 14) return;
        ctx.fillStyle = C.gray;
        ctx.fillRect(x - w * 0.32, y - leg, Math.max(1, w * 0.03), leg); ctx.fillRect(x + w * 0.29, y - leg, Math.max(1, w * 0.03), leg);
        var top = y - leg - h, bw = Math.max(1.5, w * 0.014);
        ctx.fillStyle = C.hi; ctx.fillRect(x - w / 2, top, w, h);
        ctx.fillStyle = C.ink; ctx.fillRect(x - w / 2 + bw, top + bw, w - bw * 2, h - bw * 2);
        if (h < 16) return;
        var lines = p.lines || (p.lines = wrapWords(p.text, 12));
        var px = fitText(lines, w * 0.84, (h * 0.78) / lines.length, 800);
        ctx.fillStyle = C.hi; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, top + h / 2 + (i - (lines.length - 1) / 2) * px * 1.02 + px * 0.04);
      } else if (p.kind === 'mile') {
        w = 300 * s; h = 420 * s; var mleg = 520 * s;
        if (w < 5) return;
        ctx.fillStyle = C.gray; ctx.fillRect(x - Math.max(1, w * 0.06), y - mleg, Math.max(1, w * 0.12), mleg);
        ctx.fillStyle = C.paper; ctx.fillRect(x - w / 2, y - mleg - h, w, h);
        if (w > 16) {
          ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = '700 ' + (h * 0.24) + 'px ' + fontDisplay; ctx.fillText('MILE', x, y - mleg - h * 0.74);
          ctx.font = '800 ' + (h * 0.52) + 'px ' + fontDisplay; ctx.fillText(String(p.n), x, y - mleg - h * 0.32);
        }
      } else if (p.kind === 'arrow') {
        w = 900 * s; h = 520 * s; var aleg = 520 * s;
        if (w < 8) return;
        ctx.fillStyle = C.gray; ctx.fillRect(x - w * 0.3, y - aleg, Math.max(1, w * 0.05), aleg); ctx.fillRect(x + w * 0.25, y - aleg, Math.max(1, w * 0.05), aleg);
        ctx.fillStyle = C.ink; ctx.fillRect(x - w / 2, y - aleg - h, w, h);
        ctx.strokeStyle = C.hi; ctx.lineWidth = Math.max(1.5, h * 0.13); ctx.lineJoin = 'miter'; ctx.beginPath();
        var lit = Math.floor(time * 3) % 4;      // chevrons light up in sequence
        for (i = 0; i < 3; i++) {
          if (i > lit - 1 && lit !== 3) continue;
          var cx = x + p.dir * (i - 1) * w * 0.26, cy = y - aleg - h / 2;
          ctx.moveTo(cx - p.dir * w * 0.07, cy - h * 0.26); ctx.lineTo(cx + p.dir * w * 0.07, cy); ctx.lineTo(cx - p.dir * w * 0.07, cy + h * 0.26);
        }
        ctx.stroke();
      } else if (p.kind === 'gantry') {
        if (state === 'attract') return;
        var rw = seg.p1.sw * 1.22, gh = 2500 * s, sh = 640 * s, pw = Math.max(2, 110 * s);
        ctx.fillStyle = C.gray; ctx.fillRect(seg.p1.sx - rw - pw / 2, y - gh, pw, gh); ctx.fillRect(seg.p1.sx + rw - pw / 2, y - gh, pw, gh);
        ctx.fillStyle = C.hi; ctx.fillRect(seg.p1.sx - rw, y - gh - sh * 0.1, rw * 2, sh);
        var b = Math.max(1.5, sh * 0.06);
        ctx.fillStyle = C.ink; ctx.fillRect(seg.p1.sx - rw + b, y - gh - sh * 0.1 + b, rw * 2 - b * 2, sh - b * 2);
        if (sh > 10) {
          ctx.fillStyle = C.hi; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          var gpx = fitText(['RECEIVING'], rw * 1.5, sh * 0.66, 800);
          ctx.fillText('RECEIVING', seg.p1.sx, y - gh - sh * 0.1 + sh / 2 + gpx * 0.04);
        }
      }
    }

    // Things on the road: position interpolated inside their segment
    function drawEnt(e, seg) {
      var t = clamp((e.z - seg.i * SEG) / SEG, 0, 1);
      var sc = lerp(seg.p1.s, seg.p2.s, t), s = sc * xScale;
      var x = lerp(seg.p1.sx, seg.p2.sx, t) + e.x * lerp(seg.p1.sw, seg.p2.sw, t);
      var y = lerp(seg.p1.sy, seg.p2.sy, t), w, h;
      if (e.kind === 'cone') {
        w = 250 * s; h = 400 * s;
        ctx.fillStyle = C.ink; ctx.fillRect(x - w * 0.62, y - h * 0.1, w * 1.24, h * 0.1);
        ctx.fillStyle = C.hi; ctx.beginPath(); ctx.moveTo(x - w * 0.42, y - h * 0.1); ctx.lineTo(x - w * 0.1, y - h); ctx.lineTo(x + w * 0.1, y - h); ctx.lineTo(x + w * 0.42, y - h * 0.1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = C.paper; ctx.fillRect(x - w * 0.27, y - h * 0.58, w * 0.54, h * 0.16);
      } else if (e.kind === 'load') {
        w = 600 * s; h = 520 * s; var lift = (Math.sin(time * 4 + e.phase) * 50 + 110) * s;
        ctx.globalAlpha = 0.2; ctx.fillStyle = C.hi; ctx.beginPath(); ctx.ellipse(x, y, w * 0.62, Math.max(1, w * 0.12), 0, 0, 6.3); ctx.fill(); ctx.globalAlpha = 1;
        var top = y - lift - h;
        ctx.fillStyle = C.gray; ctx.fillRect(x - w / 2, y - lift - h * 0.14, w, h * 0.14);            // pallet
        ctx.fillStyle = C.ink; ctx.fillRect(x - w * 0.3, y - lift - h * 0.09, w * 0.16, h * 0.09); ctx.fillRect(x + w * 0.14, y - lift - h * 0.09, w * 0.16, h * 0.09);
        ctx.fillStyle = C.hi; ctx.fillRect(x - w * 0.45, top, w * 0.9, h * 0.86);                      // wrapped crate
        ctx.fillStyle = C.ink; ctx.fillRect(x - w * 0.45, top + h * 0.26, w * 0.9, Math.max(1, h * 0.05)); ctx.fillRect(x - w * 0.45, top + h * 0.56, w * 0.9, Math.max(1, h * 0.05));
        ctx.fillRect(x - Math.max(0.5, w * 0.025), top, Math.max(1, w * 0.05), h * 0.86);
      } else if (e.kind === 'token') {
        w = 560 * s * (1 + Math.sin(time * 6) * 0.06); var cy = y - 520 * s;
        ctx.globalAlpha = 0.22; ctx.fillStyle = C.hi; ctx.beginPath(); ctx.arc(x, cy, w * 0.78, 0, 6.3); ctx.fill(); ctx.globalAlpha = 1;
        ctx.fillStyle = C.paper; ctx.beginPath(); ctx.arc(x, cy, w * 0.56, 0, 6.3); ctx.fill();
        ctx.fillStyle = C.hi; ctx.beginPath(); ctx.arc(x, cy, w * 0.47, 0, 6.3); ctx.fill();
        if (w > 12) { // a bolt
          ctx.fillStyle = C.ink; ctx.beginPath();
          ctx.moveTo(x + w * 0.08, cy - w * 0.34); ctx.lineTo(x - w * 0.2, cy + w * 0.05); ctx.lineTo(x - w * 0.02, cy + w * 0.05);
          ctx.lineTo(x - w * 0.1, cy + w * 0.34); ctx.lineTo(x + w * 0.2, cy - w * 0.07); ctx.lineTo(x + w * 0.02, cy - w * 0.07); ctx.closePath(); ctx.fill();
        }
      } else if (e.kind === 'car') {
        if (e.ghost && Math.floor(time * 14) % 2) return;
        if (e.big) {                         // box truck
          w = 760 * s; h = 900 * s;
          ctx.fillStyle = C.tire; ctx.fillRect(x - w * 0.46, y - h * 0.12, w * 0.2, h * 0.12); ctx.fillRect(x + w * 0.26, y - h * 0.12, w * 0.2, h * 0.12);
          ctx.fillStyle = C.gray2; ctx.fillRect(x - w / 2, y - h, w, h * 0.9);
          ctx.fillStyle = C.gray; for (var k = 1; k < 5; k++) ctx.fillRect(x - w * 0.44, y - h + h * 0.16 * k, w * 0.88, Math.max(1, h * 0.012));
          ctx.fillStyle = C.ink; ctx.fillRect(x - w / 2, y - h * 0.17, w, h * 0.07);
          ctx.fillStyle = C.red; ctx.fillRect(x - w * 0.47, y - h * 0.165, w * 0.16, h * 0.055); ctx.fillRect(x + w * 0.31, y - h * 0.165, w * 0.16, h * 0.055);
        } else {                             // car
          w = 680 * s; h = 470 * s;
          var body = e.tone === 0 ? C.gray : e.tone === 1 ? '#3C4046' : C.gray2;
          ctx.fillStyle = C.tire; ctx.fillRect(x - w * 0.48, y - h * 0.2, w * 0.2, h * 0.2); ctx.fillRect(x + w * 0.28, y - h * 0.2, w * 0.2, h * 0.2);
          ctx.fillStyle = body; ctx.fillRect(x - w / 2, y - h * 0.62, w, h * 0.5);
          ctx.beginPath(); ctx.moveTo(x - w * 0.4, y - h * 0.6); ctx.lineTo(x - w * 0.3, y - h); ctx.lineTo(x + w * 0.3, y - h); ctx.lineTo(x + w * 0.4, y - h * 0.6); ctx.closePath(); ctx.fill();
          ctx.fillStyle = C.ink; ctx.beginPath(); ctx.moveTo(x - w * 0.32, y - h * 0.64); ctx.lineTo(x - w * 0.25, y - h * 0.93); ctx.lineTo(x + w * 0.25, y - h * 0.93); ctx.lineTo(x + w * 0.32, y - h * 0.64); ctx.closePath(); ctx.fill();
          ctx.fillStyle = C.red; ctx.fillRect(x - w * 0.47, y - h * 0.52, w * 0.2, h * 0.12); ctx.fillRect(x + w * 0.27, y - h * 0.52, w * 0.2, h * 0.12);
          ctx.fillStyle = C.ink; ctx.fillRect(x - w * 0.5, y - h * 0.24, w, h * 0.08);
        }
      }
    }

    // The player's trailer, seen from behind and a little above
    function drawTruck() {
      if (truckIn <= 0) return;
      if (invuln > 0 && state === 'playing' && Math.floor(time * 12) % 2) return;
      var tw = TRUCK_HALF * 2 * ROAD_W * (DEPTH / PLAYER_Z) * xScale;   // true to its lane at the truck's distance
      var th = tw * 1.12, sp = speed / MAX_SPEED;
      var baseY = horizonY + (DEPTH / PLAYER_Z) * CAM_H * yScale;
      var slide = (1 - truckIn) * (1 - truckIn) * (th * 1.8);
      var bob = state === 'playing' ? Math.sin(time * 26) * 0.7 * sp : 0;
      var x = W / 2 + steerSmooth * tw * 0.05, y = baseY + slide + bob;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(steerSmooth * 0.014);
      // shadow
      ctx.globalAlpha = 0.5; ctx.fillStyle = '#000'; ctx.fillRect(-tw * 0.56, -tw * 0.05, tw * 1.12, tw * 0.1); ctx.globalAlpha = 1;
      // tires (duals), mudflaps
      ctx.fillStyle = C.tire;
      ctx.fillRect(-tw * 0.5, -tw * 0.2, tw * 0.13, tw * 0.2); ctx.fillRect(-tw * 0.355, -tw * 0.2, tw * 0.13, tw * 0.2);
      ctx.fillRect(tw * 0.225, -tw * 0.2, tw * 0.13, tw * 0.2); ctx.fillRect(tw * 0.37, -tw * 0.2, tw * 0.13, tw * 0.2);
      ctx.fillStyle = C.ink; ctx.fillRect(-tw * 0.5, -tw * 0.27, tw * 0.28, tw * 0.2); ctx.fillRect(tw * 0.22, -tw * 0.27, tw * 0.28, tw * 0.2);
      ctx.fillStyle = C.hi; ctx.fillRect(-tw * 0.43, -tw * 0.15, tw * 0.14, tw * 0.025); ctx.fillRect(tw * 0.29, -tw * 0.15, tw * 0.14, tw * 0.025);
      // underride bar
      ctx.fillStyle = C.gray2; ctx.fillRect(-tw * 0.43, -tw * 0.115, tw * 0.86, tw * 0.035);
      ctx.fillRect(-tw * 0.2, -tw * 0.27, tw * 0.03, tw * 0.17); ctx.fillRect(tw * 0.17, -tw * 0.27, tw * 0.03, tw * 0.17);
      var sill = -tw * 0.27, top = sill - th;
      // roof, receding
      ctx.fillStyle = C.gray2; ctx.beginPath();
      ctx.moveTo(-tw / 2, top); ctx.lineTo(-tw * 0.4, top - tw * 0.2); ctx.lineTo(tw * 0.4, top - tw * 0.2); ctx.lineTo(tw / 2, top); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.gray; ctx.fillRect(-tw * 0.44, top - tw * 0.11, tw * 0.88, Math.max(1, tw * 0.008));
      // rear frame and doors
      ctx.fillStyle = C.gray; ctx.fillRect(-tw / 2, top, tw, th);
      var f = tw * 0.028;
      ctx.fillStyle = C.paper; ctx.fillRect(-tw / 2 + f, top + f, tw - f * 2, th - f * 2 - tw * 0.07);
      ctx.fillStyle = C.gray; ctx.fillRect(-Math.max(0.5, tw * 0.006), top + f, Math.max(1, tw * 0.012), th - f * 2 - tw * 0.07);   // door seam
      ctx.fillStyle = C.gray2;                                                                         // lock rods
      var rods = [-0.3, -0.12, 0.12, 0.3], i;
      for (i = 0; i < 4; i++) {
        ctx.fillRect(tw * rods[i] - tw * 0.007, top + f, Math.max(1, tw * 0.014), th - f * 2 - tw * 0.07);
        ctx.fillStyle = C.gray; ctx.fillRect(tw * rods[i] - tw * 0.03, sill - th * 0.3, tw * 0.06, tw * 0.02); ctx.fillStyle = C.gray2;
      }
      ctx.fillStyle = C.gray;                                                                          // hinges
      for (i = 0; i < 4; i++) { var hy = top + th * (0.1 + i * 0.22); ctx.fillRect(-tw / 2, hy, tw * 0.05, tw * 0.022); ctx.fillRect(tw / 2 - tw * 0.05, hy, tw * 0.05, tw * 0.022); }
      // lettering
      if (trailerText && tw > 60) {
        ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        var px = fitText([trailerText], tw * 0.62, tw * 0.2, 900, fontTrailer);
        ctx.fillText(trailerText, 0, top + th * 0.3 + px * 0.04);
      }
      // conspicuity tape, sill with taillights
      var ty = sill - tw * 0.07 - tw * 0.055, bw = (tw - f * 2) / 8;
      for (i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? C.paper : C.red; ctx.fillRect(-tw / 2 + f + i * bw, ty, bw + 0.5, tw * 0.05); }
      ctx.fillStyle = C.ink; ctx.fillRect(-tw / 2, sill - tw * 0.07, tw, tw * 0.07);
      var glow = brakeGlow;
      if (glow > 0.05) { ctx.globalAlpha = 0.35 * glow; ctx.fillStyle = C.red; ctx.fillRect(-tw * 0.52, sill - tw * 0.1, tw * 0.3, tw * 0.13); ctx.fillRect(tw * 0.22, sill - tw * 0.1, tw * 0.3, tw * 0.13); ctx.globalAlpha = 1; }
      ctx.fillStyle = glow > 0.4 ? '#FF4B3A' : C.red;
      ctx.fillRect(-tw * 0.47, sill - tw * 0.055, tw * 0.2, tw * 0.04); ctx.fillRect(tw * 0.27, sill - tw * 0.055, tw * 0.2, tw * 0.04);
      // marker lights along the top edge
      ctx.fillStyle = C.red;
      for (i = -1; i <= 1; i++) ctx.fillRect(i * tw * 0.07 - tw * 0.012, top + f * 0.2, tw * 0.024, tw * 0.016);
      ctx.fillRect(-tw / 2 + f * 0.3, top + f * 0.2, tw * 0.024, tw * 0.016); ctx.fillRect(tw / 2 - f * 0.3 - tw * 0.024, top + f * 0.2, tw * 0.024, tw * 0.016);
      // auto-bid: pulsing corner brackets around the trailer
      if (autobid > 0) {
        var pad = tw * (0.12 + 0.03 * Math.sin(time * 9)), bl = tw * 0.2;
        var x0 = -tw / 2 - pad, x1 = tw / 2 + pad, y0 = top - tw * 0.2 - pad, y1 = pad * 0.4;
        ctx.strokeStyle = C.hi; ctx.lineWidth = Math.max(2, tw * 0.028); ctx.lineJoin = 'miter'; ctx.beginPath();
        ctx.moveTo(x0, y0 + bl); ctx.lineTo(x0, y0); ctx.lineTo(x0 + bl, y0);
        ctx.moveTo(x1 - bl, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + bl);
        ctx.moveTo(x1, y1 - bl); ctx.lineTo(x1, y1); ctx.lineTo(x1 - bl, y1);
        ctx.moveTo(x0 + bl, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - bl);
        ctx.stroke();
      }
      ctx.restore();
    }

    function render() {
      resize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var sx = 0, sy = 0;
      if (shake > 0) { sx = (Math.sin(time * 90) * 6) * shake * 2; sy = (Math.cos(time * 70) * 4) * shake * 2; }
      ctx.save(); ctx.translate(sx, sy);
      drawSky();

      var N = segments.length, loop = state === 'attract';
      var baseI = Math.floor(position / SEG) % N, base = segments[baseI];
      var basePct = (position % SEG) / SEG;
      var pSeg = segments[Math.floor(playerWorldZ() / SEG) % N], pPct = (playerWorldZ() % SEG) / SEG;
      var camY = lerp(pSeg.y1, pSeg.y2, pPct) + CAM_H, camX = playerX * ROAD_W;
      var maxy = H, x = 0, dx = -(base.curve * basePct), n, seg, i;

      // bucket moving things into the segments they stand on
      var used = [];
      for (i = 0; i < ents.length; i++) {
        var ei = Math.floor(ents[i].z / SEG);
        if (ei >= baseI && ei < baseI + DRAW && ei < N && !ents[i].dead) { segments[ei].dyn.push(ents[i]); used.push(ei); }
      }

      // Front to back: project and draw road, remembering how much each segment is hidden by nearer hills
      var count = 0;
      for (n = 0; n < DRAW; n++) {
        var idx = baseI + n;
        if (idx >= N) { if (!loop) break; idx -= N; }
        seg = segments[idx];
        var zoff = (loop && idx < baseI) ? trackLen : 0;
        project(seg.p1, x, seg.y1, seg.i * SEG + zoff, camX, camY, position);
        project(seg.p2, x + dx, seg.y2, (seg.i + 1) * SEG + zoff, camX, camY, position);
        x += dx; dx += seg.curve;
        seg.clip = maxy; count = n + 1;
        if (seg.p1.cz <= DEPTH * 40 || seg.p2.sy >= seg.p1.sy || seg.p2.sy >= maxy) continue;
        drawSegment(seg);
        maxy = seg.p2.sy;
      }
      // Back to front: roadside props, then things on the road
      for (n = count - 1; n >= 0; n--) {
        var j = baseI + n; if (j >= N) j -= N;
        seg = segments[j];
        if (seg.p1.cz <= DEPTH * 40) { seg.dyn.length = 0; continue; }
        var needClip = seg.clip < H - 1 && (seg.props.length || seg.dyn.length);
        if (needClip) { ctx.save(); ctx.beginPath(); ctx.rect(-20, -20, W + 40, seg.clip + 20); ctx.clip(); }
        for (i = 0; i < seg.props.length; i++) drawProp(seg.props[i], seg);
        if (seg.dyn.length) {
          seg.dyn.sort(function (a, b) { return b.z - a.z; });
          for (i = 0; i < seg.dyn.length; i++) drawEnt(seg.dyn[i], seg);
          seg.dyn.length = 0;
        }
        if (needClip) ctx.restore();
      }
      for (i = 0; i < used.length; i++) segments[used[i]].dyn.length = 0;

      drawTruck();
      ctx.restore();
      if (fade > 0) { ctx.globalAlpha = fade; ctx.fillStyle = C.ink; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
      dirty = false;
    }

    // ---- Loop ----
    var raf = 0, last = 0, acc = 0, visible = true, destroyed = false;
    function frame(now) {
      raf = 0;
      if (destroyed) return;
      var dt = Math.min(0.1, (now - last) / 1000); last = now;
      var frozen = reduced && state === 'attract';
      if (!frozen) { acc += dt; while (acc >= STEP) { update(STEP); acc -= STEP; } }
      if (!frozen || dirty) render();
      schedule();
    }
    function schedule() {
      if (raf || destroyed || !visible || document.hidden) return;
      if (reduced && state === 'attract' && !dirty) return;   // a still picture needs no loop
      raf = requestAnimationFrame(function (t) { if (!last) last = t; frame(t); });
    }
    function wake() { last = 0; acc = 0; schedule(); }

    // ---- Input ----
    var keysOn = false, held = {};
    var KEYS = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ArrowUp: 'u', w: 'u', W: 'u', ArrowDown: 'b', s: 'b', S: 'b', ' ': 'b' };
    function syncKeys() { steerKey = (held.r ? 1 : 0) - (held.l ? 1 : 0); boost = !!held.u; brake = !!held.b; }
    function onKeyDown(e) {
      if (e.key === 'Escape') { e.preventDefault(); api.quit(); return; }
      if (e.key === 'p' || e.key === 'P') { e.preventDefault(); if (!e.repeat) { if (state === 'paused') api.resume(); else api.pause(); } return; }
      var k = KEYS[e.key]; if (!k) return;
      e.preventDefault(); held[k] = true; syncKeys();
    }
    function onKeyUp(e) { var k = KEYS[e.key]; if (!k) return; e.preventDefault(); held[k] = false; syncKeys(); }
    function attachKeys() { if (keysOn) return; keysOn = true; held = {}; syncKeys(); window.addEventListener('keydown', onKeyDown); window.addEventListener('keyup', onKeyUp); }
    function detachKeys() { if (!keysOn) return; keysOn = false; held = {}; syncKeys(); window.removeEventListener('keydown', onKeyDown); window.removeEventListener('keyup', onKeyUp); }

    var ptrId = null;
    function ptrSteer(e) { var r = canvas.getBoundingClientRect(); steerPtr = (e.clientX - r.left) < r.width / 2 ? -1 : 1; }
    function onPtrDown(e) { if (state !== 'playing') return; ptrId = e.pointerId; ptrSteer(e); e.preventDefault(); }
    function onPtrMove(e) { if (e.pointerId === ptrId && state === 'playing') ptrSteer(e); }
    function onPtrUp(e) { if (e.pointerId === ptrId) { ptrId = null; steerPtr = 0; } }
    canvas.addEventListener('pointerdown', onPtrDown);
    canvas.addEventListener('pointermove', onPtrMove);
    window.addEventListener('pointerup', onPtrUp);
    window.addEventListener('pointercancel', onPtrUp);

    function onVis() { if (document.hidden) { if (state === 'playing') api.pause(); } else wake(); }
    document.addEventListener('visibilitychange', onVis);
    var ro = null;
    if (window.ResizeObserver) { ro = new ResizeObserver(function () { resize(); if (dirty) wake(); }); ro.observe(canvas); }
    window.addEventListener('resize', onResize);
    function onResize() { resize(); if (dirty) wake(); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { dirty = true; wake(); });

    // ---- Public API ----
    var api = {
      get state() { return state; },
      start: function () {
        resetRun();
        countdown = 3; truckIn = 0; fade = 1; steerExt = 0; steerPtr = 0;
        attachKeys();
        setState('countdown');
        pushHud(true);
        wake();
      },
      quit: function () {
        detachKeys();
        ents.length = 0; zones.length = 0; autobid = 0; invuln = 0; shake = 0; finishing = false; steerExt = 0; steerPtr = 0; steerSmooth = 0;
        for (var qi = 0; qi < segments.length; qi++) {          // take the run's arrow boards back off the roadside
          if (segments[qi].props.length) segments[qi].props = segments[qi].props.filter(function (p) { return p.kind !== 'arrow'; });
        }
        if (reduced) { view = 0; truckIn = 0; frameView(); }       // no loop to ease the camera back, so snap it
        if (position >= trackLen - DRAW * SEG) position = 0;
        fade = (state === 'attract' || reduced) ? 0 : 1; dirty = true;
        setState('attract');
        wake();
      },
      pause: function () { if (state === 'playing') { held = {}; syncKeys(); setState('paused'); } },
      resume: function () { if (state === 'paused') { setState('playing'); wake(); } },
      setSteer: function (v) { steerExt = clamp(Number(v) || 0, -1, 1); },
      setPointer: function (nx) { pointerNx = clamp(Number(nx) || 0, -1, 1); },
      setVisible: function (b) {
        visible = !!b;
        if (!visible) { if (state === 'playing') api.pause(); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
        else wake();
      },
      resize: function () { resize(); dirty = true; wake(); },
      setFraming: function (f) {            // { horizon, sunX } for the idle view
        if (f && f.horizon != null) horizonAttract = clamp(f.horizon, 0.3, 0.75);
        if (f && f.sunX != null) sunX = clamp(f.sunX, 0, 1);
        frameView(); dirty = true; wake();
      },
      destroy: function () {
        destroyed = true; if (raf) cancelAnimationFrame(raf);
        detachKeys();
        canvas.removeEventListener('pointerdown', onPtrDown); canvas.removeEventListener('pointermove', onPtrMove);
        window.removeEventListener('pointerup', onPtrUp); window.removeEventListener('pointercancel', onPtrUp);
        window.removeEventListener('resize', onResize); document.removeEventListener('visibilitychange', onVis);
        if (ro) ro.disconnect();
      },
      // Small hooks so behavior can be checked without playing a whole run
      _test: {
        setMiles: function (m) { position = clamp(m, 0, milesTotal) * MILE_SEGS * SEG; spawnAt = position + 8000; },
        addStrike: function () { hit({ kind: 'cone', dead: false }); },
        spawnAhead: function (kind, lane, dist) {
          var e = { kind: kind, lane: lane, z: playerWorldZ() + (dist || 3000), x: LANE_X[lane], w: kind === 'cone' ? 0.06 : kind === 'car' ? 0.17 : 0.22, dead: false, phase: 0, v: MAX_SPEED * 0.45, tone: 0 };
          ents.push(e); return e;
        },
        getPlayer: function () { return { x: playerX, speed: speed, position: position, truckIn: truckIn, strikes: strikes, loads: loads, autobid: autobid, ents: ents.length, keys: keysOn, raf: !!raf }; },
        step: function (seconds, quiet) { for (var t = 0; t < seconds; t += STEP) update(STEP); if (!quiet) render(); },
        peek: function () {
          var pz = playerWorldZ(), out = [];
          for (var i = 0; i < ents.length; i++) { var e = ents[i], dz = e.z - pz; if (dz > -300 && dz < 16000 && !e.dead) out.push({ k: e.kind, x: e.x, dz: dz, ghost: !!e.ghost }); }
          return { x: playerX, speed: speed, state: state, miles: miles(), loads: loads, revenue: revenue, strikes: strikes, time: time, ents: out };
        }
      }
    };

    buildTrack();
    resize();
    render();
    schedule();
    return api;
  }

  window.HammerDown = { mount: mount };
})();
