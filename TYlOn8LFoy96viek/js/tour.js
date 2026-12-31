// Hero viewpoints placed from the current variant's blocks, terraces and pergolas,
// and the "Visite": an eased camera tour through them while the sun crosses the day.

const TOUR_SEASON = '172';          // 21 June: long days, sunset over the bay.
const TOUR_MOVE = 3.2, TOUR_LENGTH = 60;  // seconds per transition, whole tour.
const tourRay = new THREE.Raycaster();
const tourCentroid = poly => [poly.reduce((t, p) => t + p[0], 0) / poly.length, poly.reduce((t, p) => t + p[1], 0) / poly.length];
const tourVariant = () => DATA.variants.find(v => v.key === currentKey);
const tourTop = v => Math.max(...v.blocks.map(b => b.z0 + b.h));
const tourFmt = z => '+' + z.toFixed(2).replace('.', ',');

// A point is free when no project block or traced neighbour house holds it (with a margin).
function tourFree(v, x, y, z, margin = .45) {
  if (v.blocks.some(b => z > b.z0 - .3 && z < b.z0 + b.h + .3 && nearFootprint(x, y, b.poly, margin))) return false;
  if (typeof shapes !== 'undefined') for (const s of shapes.values())
    if (s.type === 'house' && s.pts.length > 2 && z < walkGround(...s.pts[0]) + 3 * s.floors + 1.5 && nearFootprint(x, y, s.pts, .3)) return false;
  return true;
}
// Unobstructed sight line between two local points, tested against the project and the village
// (and the plants when asked). Rays run both ways: one-sided faces only stop rays from outside.
function tourSees(a, b, withHouse = true, plants = false) {
  const groups = [withHouse ? house : null, typeof neighGroup !== 'undefined' ? neighGroup : null,
    plants ? trees : null, plants && typeof garden !== 'undefined' ? garden : null,
    plants && typeof vegGroup !== 'undefined' ? vegGroup : null,
    plants && typeof scanGroup !== 'undefined' && scanGroup.visible ? scanGroup : null].filter(Boolean);
  return [[a, b], [b, a]].every(([p, q]) => {
    const pp = V(...p), d = V(...q).sub(pp), len = d.length();
    tourRay.set(pp, d.normalize()); tourRay.far = len * .97;
    return !tourRay.intersectObjects(groups, true).some(h => h.object.isMesh);
  });
}
// Whether every tree shown around the project leaves the lens at (x, y, z) clear.
function tourClear(v, x, y, z) {
  return treesAround.concat(keptPlotTrees(v)).every(t => z > t.z + t.h + .5 || Math.hypot(t.x - x, t.y - y) > Math.max(t.r, t.h / 2.8) + .5);
}
// Whether (x, y) lies inside poly at least `margin` away from every edge.
function tourInside(x, y, poly, margin) {
  return inPoly([x, y], poly) && !poly.some((p, i) => distanceToSegment(x, y, p, poly[(i + 1) % poly.length]) < margin);
}
// Pergolas of the variant (its own, or the lead's shade terraces), each with its roof height.
function tourPergolas(v) {
  return [].concat(v.pergolas || shadeTerraces[v.key] || []).map(s => {
    const b = v.blocks.find(x => x.id === s.id);
    return b && {...s, block: b, roof: b.z0 + b.h};
  }).filter(Boolean);
}
// The terrace a room opens onto: pergola whose roof meets the room's floor, nearest first.
function tourTerraceFor(v, room) {
  const near = s => Math.abs(s.roof - room.z0) + Math.min(...room.poly.map(p => Math.hypot(p[0] - s.x, p[1] - s.y))) / 4;
  return tourPergolas(v).sort((a, b) => near(a) - near(b))[0] || null;
}
// Highest roof of the variant and a standing point on it, held back from its parapets.
function tourRoofSpot(v) {
  const b = v.blocks.reduce((m, x) => (x.z0 + x.h > m.z0 + m.h ? x : m));
  const [cx, cy] = tourCentroid(b.poly), z = b.z0 + b.h;
  for (const back of [2, 1.5, 1, .5, 0]) {
    const x = cx + .6 * back, y = cy + .8 * back;
    if (tourInside(x, y, b.poly, .6) && tourFree(v, x, y, z + 1.65)) return {x, y, z};
  }
  return {x: cx, y: cy, z};
}

// The hero shots of variant v: name, caption, start and end pose (a slow drift), hour.
// Cached per variant and loaded scene, since sight lines are cast against the LiDAR mesh.
const heroCache = new Map();
function heroShots(v = tourVariant()) {
  const key = [v.key, typeof scanGroup !== 'undefined' && scanGroup.visible ? scanGroup.children.length : -1,
    typeof neighGroup !== 'undefined' ? neighGroup.children.length : 0, trees.children.length].join(':');
  if (!heroCache.has(key)) heroCache.set(key, computeHeroShots(v));
  return heroCache.get(key);
}
function computeHeroShots(v) {
  const top = tourTop(v), all = v.blocks.flatMap(b => b.poly);
  const [hx, hy] = [(Math.min(...all.map(p => p[0])) + Math.max(...all.map(p => p[0]))) / 2,
                    (Math.min(...all.map(p => p[1])) + Math.max(...all.map(p => p[1]))) / 2];
  const pose = (pos, target, fov) => ({pos, target, fov});
  const shots = [];

  // Aerial: from up the slope behind the house, the bay beyond it, slowly orbiting.
  const orbit = a => [hx + 42 * Math.sin(a), hy + 42 * Math.cos(a), top + 30];
  const aim = [hx - 9, hy - 12, site.lowZ];
  shots.push({id: 'aerien', name: 'Vue aérienne', note: 'La maison au-dessus de la baie', hour: 10,
    a: pose(orbit(.95), aim, 50), b: pose(orbit(.45), aim, 50)});

  // Lane: walking up from the beach to the gate.
  const g = site.gate, eye = (x, y) => [x, y, walkGround(x, y) + 1.65];
  const lookIn = [(g[0] + hx) / 2 + 1, (g[1] + hy) / 2, site.highZ + 1.2];
  const lane = [[-1.2, -4.5], [-.6, -3.6], [-2.2, -3.4], [-.2, -2.6], [-1.4, -2]].map(([dx, dy]) => [g[0] + dx, g[1] + dy])
    .find(([x, y]) => tourClear(v, x, y, walkGround(x, y) + 1.65) && tourFree(v, x, y, walkGround(x, y) + 1.65) && tourFree(v, x + .4, y + .9, walkGround(x, y) + 1.65)) || [g[0] - .4, g[1] - 2];
  shots.push({id: 'ruelle', name: 'Arrivée par la ruelle', note: 'Le portillon depuis le chemin de la plage', hour: 10.5,
    a: pose(eye(...lane), lookIn, 58), b: pose(eye(lane[0] + .4, lane[1] + .9), lookIn, 56)});

  // Courtyard: around the well, looking past it at the house.
  const w = site.well, wz = walkGround(...w);
  let court = null;
  // Half a metre past the well: seen too, unless a wall stands there.
  const behind = a => [w[0] - .5 * Math.cos(a), w[1] - .5 * Math.sin(a)];
  const olives = trees.children.map(o => [o.position.x, -o.position.z]);
  // Eye level first, then from a first-floor height over the plants.
  for (const lift of [1.75, 3.4]) for (const r of [7.5, 6.5, 5.5, 4.5, 3.5]) for (const deg of [-30, -20, -50, -10, 0, -70, 10, -90, 30]) {
    const a = deg * Math.PI / 180, x = w[0] + r * Math.cos(a), y = w[1] + r * Math.sin(a), z = walkGround(x, y) + lift;
    const t = [w[0] - 1.5 * Math.cos(a), w[1] - 1.5 * Math.sin(a), wz + 2.2];
    // Olive crowns (about 1.8 m wide) must not stand in front of the lens either.
    const crownFree = tourClear(v, x, y, z) && olives.every(o => Math.hypot(x - o[0], y - o[1]) > 2.6 && distanceToSegment(...o, [x, y], w) > 1.7);
    if (!court && crownFree && tourFree(v, x, y, z, .6) && tourSees([x, y, z], [w[0], w[1], wz + .9], true, true) &&
        (!tourFree(v, ...behind(a), wz + 1.8, .1) || tourSees([x, y, z], [...behind(a), wz + 1.8], true, true)))
      court = {x, y, z, a, t};
  }
  if (court) {
    const side = [-Math.sin(court.a) * .9, Math.cos(court.a) * .9];
    const end = tourFree(v, court.x + side[0], court.y + side[1], court.z, .6) ? side : [0, 0];
    shots.push({id: 'cour', name: 'La cour et le puits', note: 'Le puits blanchi à la chaux, au cœur du jardin', hour: 12,
      a: pose([court.x, court.y, court.z], court.t, 62),
      b: pose([court.x + end[0], court.y + end[1], walkGround(court.x + end[0], court.y + end[1]) + court.z - walkGround(court.x, court.y)], court.t, 62)});
  }

  // Dining terrace: standing at the back of the pergola, looking out to the bay.
  const kitchen = v.blocks.find(b => /cuisine|manger|repas|séjour/i.test(b.use));
  const table = kitchen ? tourTerraceFor(v, kitchen) : tourPergolas(v).sort((a, b) => b.w * b.d - a.w * a.d)[0];
  if (table) {
    const z = table.roof + 1.7, out = [-.6, -.8];
    const spot = [1.4, 1, .6, .2, 0].map(k => [table.x - out[0] * k * table.d / 2, table.y - out[1] * k * table.d / 2])
      .find(([x, y]) => tourInside(x, y, table.block.poly, .55) && tourFree(v, x, y, z, .5)) || [table.x, table.y];
    const t = [spot[0] + out[0] * 30, spot[1] + out[1] * 30, table.roof - 6];
    const fwd = [spot[0] + out[0] * .7, spot[1] + out[1] * .7];
    const end = tourInside(...fwd, table.block.poly, .55) && tourFree(v, ...fwd, z, .5) ? fwd : spot;
    // The tour glides in under the pergola from the open side, not through its reeds.
    const via = [spot[0] + out[0] * (table.d / 2 + 3), spot[1] + out[1] * (table.d / 2 + 3), z + .4];
    shots.push({id: 'table', name: 'Terrasse de la grande table', note: `Sous la pergola à ${tourFmt(table.roof)}, face à la mer`, hour: 13.5,
      a: pose([...spot, z], t, 66), b: pose([...end, z - .05], t, 64), via: tourFree(v, ...via, .8) ? pose(via, t, 66) : null});
  }

  // Living room: a three-quarter view from outside, the room and its pergola terrace together.
  const salon = v.blocks.find(b => /salon/i.test(b.use));
  const terrace = salon && tourTerraceFor(v, salon);
  if (salon && terrace && Math.abs(terrace.roof - salon.z0) < .3) {
    const [sx, sy] = tourCentroid(salon.poly), look = [(sx + terrace.x) / 2, (sy + terrace.y) / 2, salon.z0 + 1.2];
    const out = Math.atan2(terrace.x - sx, terrace.y - sy);
    let best = null;
    for (const r of [11, 9.5, 8, 6.5]) for (const da of [.5, -.5, .8, -.8, .2, -.2, 1.1, -1.1]) {
      const a = out + da, x = look[0] + r * Math.sin(a), y = look[1] + r * Math.cos(a), z = salon.z0 + 3.2;
      if (!best && tourFree(v, x, y, z, .6) && z > walkGround(x, y) + 1.2 && tourSees([x, y, z], [terrace.x, terrace.y, terrace.roof + 1]))
        best = {x, y, z, a, r};
    }
    if (best) {
      const end = [look[0] + best.r * Math.sin(best.a + .12), look[1] + best.r * Math.cos(best.a + .12)];
      const ok = tourFree(v, ...end, best.z, .6) && tourSees([...end, best.z], [terrace.x, terrace.y, terrace.roof + 1]);
      shots.push({id: 'salon', name: 'Le salon et sa terrasse', note: `Le salon s'ouvre à ${tourFmt(salon.z0)} sur sa terrasse sous pergola`, hour: 17,
        a: pose([best.x, best.y, best.z], look, 58), b: pose(ok ? [...end, best.z - .2] : [best.x, best.y, best.z - .2], look, 56)});
    }
  }

  // From the bay: a boat off the beach, the house up the slope.
  const look = [hx, hy, top - 1.5];
  let boat = null;
  for (const deg of [215, 200, 230, 185, 245, 170]) {
    const a = deg * Math.PI / 180;
    for (let r = 20; r < 160 && !boat; r += 4) {
      const x = hx + r * Math.sin(a), y = hy + r * Math.cos(a);
      // Sea level reads 0 in the relief grid; the boat waits 25 m past the shoreline.
      if (hRaw(x, y) < .05 && hRaw(x + 8 * Math.sin(a), y + 8 * Math.cos(a)) < .05) {
        const x2 = x + 25 * Math.sin(a), y2 = y + 25 * Math.cos(a);
        if (tourSees([x2, y2, 12], look, false)) boat = {x: x2, y: y2, a};
        break;
      }
    }
    if (boat) break;
  }
  if (boat) {
    const s = [Math.cos(boat.a) * 6, -Math.sin(boat.a) * 6];
    shots.push({id: 'mer', name: 'Depuis la mer', note: 'La maison au-dessus de la plage', hour: 18.75,
      a: pose([boat.x, boat.y, 12], look, 19), b: pose([boat.x + s[0], boat.y + s[1], 11], look, 17)});
  }

  // Sunset: on the highest roof, the bay below.
  const r = tourRoofSpot(v), rz = r.z + 1.65;
  const bay = a => [r.x + 60 * Math.sin(a), r.y + 60 * Math.cos(a), r.z - 3.5];
  shots.push({id: 'coucher', name: 'Vue sur la baie au coucher du soleil', note: `Le toit-terrasse à ${tourFmt(r.z)}`, hour: 20.45,
    a: pose([r.x, r.y, rz], bay(3.85), 62), b: pose([r.x, r.y, rz + .15], bay(4.3), 62)});
  return shots;
}
// Overall view: the whole house from the south-south-west, framed to its size.
function framePose(v = tourVariant()) {
  const all = v.blocks.flatMap(b => b.poly), xs = all.map(p => p[0]), ys = all.map(p => p[1]), top = tourTop(v);
  const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), top - site.lowZ);
  const t = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2, (site.lowZ + top) / 2];
  const d = 1.6 * span / 2 / Math.tan(20 * Math.PI / 180), el = 30 * Math.PI / 180, dir = [-.45, -.89];
  return {pos: V(t[0] + d * Math.cos(el) * dir[0], t[1] + d * Math.cos(el) * dir[1], t[2] + d * Math.sin(el)), target: V(...t), fov: 40};
}
// Pose for the Vue select: 'hero:<id>' opens that shot at its start; '3d' is the framed overall view.
function heroPose(k) {
  if (k === '3d') return framePose();
  if (!k.startsWith('hero:')) return null;
  const s = heroShots().find(x => x.id === k.slice(5));
  return s && {pos: V(...s.a.pos), target: V(...s.a.target), fov: s.a.fov};
}

// --- Sun ---
const tourHourInput = document.getElementById('hour');
let sunTween = null;
function setTourSun(h) {
  // Fine steps while the tour runs so the shadows glide instead of jumping by 15 min.
  tourHourInput.step = 'any';
  tourHourInput.value = h;
  const season = document.getElementById('season');
  if (season.value !== TOUR_SEASON) season.value = TOUR_SEASON;
  placeSun();
}
function restoreHourStep() {
  tourHourInput.step = '0.25';
  tourHourInput.value = Math.round(+tourHourInput.value * 4) / 4;
  placeSun();
}

// --- Vue select: hero viewpoints in their own group ---
// Hero cameras may look up at the house; the free orbit stays above the horizon.
const ORBIT_POLAR = controls.maxPolarAngle, HERO_POLAR = Math.PI * .62;
const viewSelect = document.getElementById('view');
const heroGroup = document.createElement('optgroup');
heroGroup.label = 'Visite';
[['aerien', 'Vue aérienne'], ['ruelle', 'Arrivée par la ruelle'], ['cour', 'La cour et le puits'], ['table', 'Terrasse de la grande table'],
 ['salon', 'Le salon et sa terrasse'], ['mer', 'Depuis la mer'], ['coucher', 'Vue sur la baie au coucher du soleil']]
  .forEach(([id, name]) => heroGroup.append(new Option(name, 'hero:' + id)));
viewSelect.append(heroGroup);
viewSelect.addEventListener('change', () => {
  if (tour && viewSelect.value !== tour.view) stopTour();
  controls.maxPolarAngle = viewSelect.value.startsWith('hero:') ? HERO_POLAR : ORBIT_POLAR;
  const s = viewSelect.value.startsWith('hero:') && heroShots().find(x => 'hero:' + x.id === viewSelect.value);
  if (s) sunTween = {from: +tourHourInput.value, to: s.hour, t: 0};
});
// Shots the current variant lacks (no salon, no pergola) are greyed out.
function syncHeroOptions() {
  const ids = new Set(heroShots().map(s => s.id));
  for (const o of heroGroup.children) o.disabled = !ids.has(o.value.slice(5));
}

// --- Tour ---
let tour = null;
const tourUi = document.createElement('div');
tourUi.className = 'tour-cap'; tourUi.hidden = true;
tourUi.innerHTML = '<div class="tour-txt"><b id="tourName"></b><span id="tourNote"></span></div>' +
  '<div class="tour-bar"><i id="tourBar"></i></div>' +
  '<div class="tour-btns"><button class="ctl" id="tourPause" type="button">Pause</button>' +
  '<button class="ctl" id="tourStop" type="button">Arrêter <kbd>Échap</kbd></button></div>';
stage.append(tourUi);
const tourBtnChip = document.createElement('div');
tourBtnChip.className = 'chip';
tourBtnChip.innerHTML = '<button class="ctl tour-go" id="tourBtn" type="button">▶ Visite</button>';
viewSelect.closest('.chip').before(tourBtnChip);
// First-person walk, one click away (same as Vue → Promenade).
const walkBtnChip = document.createElement('div');
walkBtnChip.className = 'chip';
walkBtnChip.innerHTML = '<button class="ctl tour-go" id="walkBtn" type="button">🚶 Se promener</button>';
tourBtnChip.after(walkBtnChip);
walkBtnChip.querySelector('button').addEventListener('click', () => {
  viewSelect.value = 'walk'; viewSelect.dispatchEvent(new Event('change'));
});
const tourStyle = document.createElement('style');
tourStyle.textContent = `
.tour-go{font-weight:700;background:var(--fg);color:var(--bg);border-color:var(--fg)}
.tour-cap{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);width:min(560px,calc(100% - 24px));display:grid;gap:8px;
  padding:12px 16px;border-radius:10px;background:color-mix(in srgb,var(--panel) 86%,transparent);border:1px solid var(--line);
  box-shadow:0 6px 24px rgb(0 0 0 / .18);backdrop-filter:blur(6px)}
.tour-cap[hidden]{display:none}
.tour-txt{display:grid;gap:2px;text-align:center}
.tour-txt b{font-size:1.15rem;letter-spacing:-.01em}
.tour-txt span{color:var(--muted);font-size:.85rem}
.tour-bar{height:3px;background:var(--line);border-radius:2px;overflow:hidden}
.tour-bar i{display:block;height:100%;width:0;background:var(--stone)}
.tour-btns{display:flex;gap:8px;justify-content:center}
.tour-btns kbd{font:inherit;color:var(--muted);font-size:.75rem}
.touring .hud,.touring .walk-tools{display:none}`;
document.head.append(tourStyle);

const easeInOut = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
const tourSmooth = t => t * t * (3 - 2 * t);
const lerp3 = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
// Path between two poses: straight, or lifted over the house when a wall stands between
// them or the straight line would graze a facade.
// Held drifts stay straight.
function tourLeg(from, to, v, straight = false) {
  let lift = null;
  const near = p => Math.min(Math.hypot(...p.map((x, i) => x - from.pos[i])), Math.hypot(...p.map((x, i) => x - to.pos[i]))) < 1.5;
  const grazes = Array.from({length: 19}, (_, i) => lerp3(from.pos, to.pos, (i + 1) / 20)).some(p => !near(p) && !tourFree(v, ...p, 1));
  if (!straight && (grazes || !tourSees(from.pos, to.pos))) {
    const peak = tourTop(v) + 5, mid = lerp3(from.pos, to.pos, .5);
    lift = [mid[0], mid[1], 2 * peak - (from.pos[2] + to.pos[2]) / 2];
  }
  return t => {
    const pos = lift ? from.pos.map((p, i) => (1 - t) ** 2 * p + 2 * t * (1 - t) * lift[i] + t * t * to.pos[i]) : lerp3(from.pos, to.pos, t);
    return {pos, target: lerp3(from.target, to.target, t), fov: from.fov + (to.fov - from.fov) * t};
  };
}
// Two legs joined: the first 65 % of the move reaches the waypoint, the rest glides in.
function tourVia(first, second) {
  return t => (t < .65 ? first(t / .65) : second((t - .65) / .35));
}
// Timeline: [move to shot 0, hold 0, move to shot 1, hold 1, ...].
function buildTour() {
  const v = tourVariant(), shots = heroShots(v), segs = [];
  const local = p => [p.x, -p.z, p.y];  // three.js back to local metres.
  let prev = {pos: local(camera.position), target: local(controls.target), fov: camera.fov}, hour = +tourHourInput.value;
  // Held shots share what the transitions leave of the minute.
  const move = reduceMotion ? 0 : TOUR_MOVE, hold = (TOUR_LENGTH - move * shots.length) / shots.length;
  for (const s of shots) {
    segs.push({shot: s, kind: 'move', secs: move, path: s.via ? tourVia(tourLeg(prev, s.via, v), tourLeg(s.via, s.a, v)) : tourLeg(prev, s.a, v), h0: hour, h1: s.hour});
    segs.push({shot: s, kind: 'hold', secs: hold, path: reduceMotion ? () => s.a : tourLeg(s.a, s.b, v, true), h0: s.hour, h1: s.hour + .15});
    prev = s.b; hour = s.hour + .15;
  }
  return {segs, shots, total: segs.reduce((t, s) => t + s.secs, 0)};
}
function startTour() {
  if (typeof walkActive === 'function' && walkActive()) { exitWalk('3d'); viewSelect.value = '3d'; }
  if (editMode) document.getElementById('editBtn').click();
  flight = null; sunTween = null;
  tour = {...buildTour(), t: 0, paused: false, view: viewSelect.value, key: currentKey, shown: null};
  controls.enabled = false; controls.maxPolarAngle = HERO_POLAR;
  stage.classList.add('touring'); tourUi.hidden = false;
  document.getElementById('tourPause').textContent = 'Pause';
  document.getElementById('tourPause').focus({preventScroll: true});
}
function stopTour() {
  if (!tour) return;
  tour = null;
  controls.enabled = true;
  stage.classList.remove('touring'); tourUi.hidden = true;
  restoreHourStep();
  document.getElementById('tourBtn').focus({preventScroll: true});
}
function pauseTour(p = !tour.paused) {
  if (!tour) return;
  tour.paused = p;
  document.getElementById('tourPause').textContent = p ? 'Reprendre' : 'Pause';
}
// Camera and sun at time t of the tour.
function tourFrame(t) {
  let acc = 0, seg = tour.segs[tour.segs.length - 1], u = 1;
  for (const s of tour.segs) { if (t < acc + s.secs) { seg = s; u = (t - acc) / s.secs; break; } acc += s.secs; }
  const e = seg.kind === 'move' ? easeInOut(u) : tourSmooth(u), p = seg.path(e);
  camera.position.copy(V(...p.pos)); controls.target.copy(V(...p.target));
  camera.fov = p.fov; camera.updateProjectionMatrix();
  setTourSun(seg.h0 + (seg.h1 - seg.h0) * e);
  // The caption changes halfway through each move.
  if (tour.shown !== seg.shot.id && (seg.kind === 'hold' || u > .5)) {
    tour.shown = seg.shot.id;
    document.getElementById('tourName').textContent = seg.shot.name;
    document.getElementById('tourNote').textContent = seg.shot.note;
  }
  document.getElementById('tourBar').style.width = `${100 * t / tour.total}%`;
}
// Called by the render loop before controls.update().
function updateTour(dt) {
  if (tour && tour.key !== currentKey) stopTour();
  if (tableKey !== currentKey) {
    // First frame: open on the framed overall view.
    if (tableKey === null) { const p = framePose(); camera.position.copy(p.pos); controls.target.copy(p.target); }
    placeDiningTable(); syncHeroOptions();
  }
  // furniture.js lays the full dining set; this simple table stands in only without it.
  diningTable.visible = house.visible && typeof updateFurniture !== 'function';
  if (sunTween) {
    sunTween.t = Math.min(1, sunTween.t + dt / (reduceMotion ? .01 : .9));
    tourHourInput.value = sunTween.from + (sunTween.to - sunTween.from) * easeInOut(sunTween.t);
    tourHourInput.step = 'any'; placeSun();
    if (sunTween.t >= 1) { sunTween = null; restoreHourStep(); }
  }
  if (!tour) return;
  if (!tour.paused) tour.t = Math.min(tour.total, tour.t + dt);
  tourFrame(tour.t);
  if (tour.t >= tour.total) stopTour();
}
document.getElementById('tourBtn').addEventListener('click', () => (tour ? stopTour() : startTour()));
document.getElementById('tourPause').addEventListener('click', () => pauseTour());
document.getElementById('tourStop').addEventListener('click', stopTour);
addEventListener('keydown', e => {
  if (!tour) return;
  if (e.key === 'Escape') { e.preventDefault(); stopTour(); }
  else if (e.key === ' ' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName)) { e.preventDefault(); pauseTour(); }
});
// Grabbing the scene pauses the tour.
renderer.domElement.addEventListener('pointerdown', () => { if (tour && !tour.paused) pauseTour(true); });

// --- Dining table under the dining pergola: a long wooden table and two benches ---
const diningTable = new THREE.Group(); scene.add(diningTable);
const tableWood = new THREE.MeshStandardMaterial({color: 0x8a6a4c, roughness: .8});
const tableBox = new THREE.BoxGeometry(1, 1, 1);
let tableKey = null;
function placeDiningTable() {
  tableKey = currentKey;
  diningTable.clear();
  const v = tourVariant(), kitchen = v && v.blocks.find(b => /cuisine|manger|repas/i.test(b.use));
  const s = kitchen && tourTerraceFor(v, kitchen);
  if (!s) return;
  const long = Math.max(s.w, s.d), short = Math.min(s.w, s.d), alongX = s.w >= s.d;
  if (long < 2.2 || short < 1.9) return;
  const L = Math.min(2.6, long - .7), add = (x, y, z, sx, sy, sz) => {
    const m = new THREE.Mesh(tableBox, tableWood);
    m.scale.set(alongX ? sx : sy, sz, alongX ? sy : sx);
    m.position.copy(V(s.x + (alongX ? x : y), s.y + (alongX ? y : x), s.roof + z));
    m.castShadow = m.receiveShadow = true; diningTable.add(m);
  };
  add(0, 0, .74, L, .9, .05);
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) add(dx * (L / 2 - .12), dy * .33, .36, .07, .07, .72);
  for (const dy of [-1, 1]) {
    add(0, dy * .78, .44, L - .2, .32, .045);
    for (const dx of [-1, 1]) add(dx * (L / 2 - .3), dy * .78, .21, .06, .26, .42);
  }
}
