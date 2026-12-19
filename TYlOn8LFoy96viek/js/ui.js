// Sun, views, side panel, variant tabs.
// Sun position for latitude 37.30 N, solar time.
function placeSun() {
  const h = +document.getElementById('hour').value, N = +document.getElementById('season').value;
  const lat = 37.32 * Math.PI / 180, dec = 23.44 * Math.PI / 180 * Math.sin(2 * Math.PI * (284 + N) / 365);
  // The slider is Greek clock time: UTC+2, UTC+3 from late March to late October.
  // Solar time adds the longitude (26.55° E) and the equation of time.
  const B = 2 * Math.PI * (N - 81) / 364, eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
  const solar = h - (N >= 86 && N <= 299 ? 3 : 2) + 26.55 / 15 + eot / 60;
  const H = (solar - 12) * 15 * Math.PI / 180;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
  updateWindowLight(el);
  if (typeof updateNight === 'function') updateNight(el);
  let az = Math.acos((Math.sin(dec) - Math.sin(el) * Math.sin(lat)) / (Math.cos(el) * Math.cos(lat)));
  if (H > 0) az = 2 * Math.PI - az;
  // Local axes follow the EGSA87 grid, whose north is 1.55° east of true north here.
  az -= 1.55 * Math.PI / 180;
  const up = Math.max(el, 0.02);
  const d = V(Math.sin(az) * Math.cos(up), Math.cos(az) * Math.cos(up), Math.sin(up));
  sun.position.copy(sun.target.position).addScaledVector(d, 80);
  sun.intensity = el > 0 ? 0.5 + 1.3 * Math.sin(el) : 0.05;
  hemi.intensity = el > 0 ? 0.25 + 0.2 * Math.sin(el) : 0.22;
  // Moonlit blue at night, daylight sky colour otherwise.
  hemi.color.set(el > 0 ? 0xdfeefe : 0x6f86b8);
  // The sky uses the true sun height (below the horizon at night); lighting keeps a floor.
  sky.material.uniforms.sunPosition.value.copy(V(Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)));
  // Photo ground follows the daylight: full at noon, warmer and dimmer at dusk, dark at night.
  const day = Math.max(0, Math.min(1, (el + 0.08) / 0.35));
  // Haze follows the daylight too, from pale blue to night navy.
  scene.fog.color.setRGB(0.09 + 0.68 * day, 0.11 + 0.72 * day, 0.17 + 0.7 * day);
  setPhotoLight(0.3 + 0.7 * day, el > 0 ? Math.max(0, 1 - el / 0.35) : 0.6);
  // Warmer, lower light near sunrise and sunset.
  sun.color.setHSL(0.09, el > 0 ? 0.25 + 0.55 * (1 - Math.min(1, el / 0.6)) : 0.3, 0.9);
  renderer.toneMappingExposure = el > 0 ? 0.7 + 0.15 * Math.min(1, el / 0.5) : 0.6;
  const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
  document.getElementById('hourTxt').textContent = `${hh}h${String(mm).padStart(2, '0')}` + (el <= 0 ? ' (nuit)' : '');
}
document.getElementById('hour').addEventListener('input', placeSun);
document.getElementById('season').addEventListener('change', placeSun);

// Camera poses of the fixed views: position, target and field of view.
function viewPose(k) {
  if (typeof heroPose === 'function') { const p = heroPose(k); if (p) return p; }
  if (k === 'bay') return {pos: V(-20, -150, 110), target: V(-10, 5, 2), fov: 40};
  if (k === 'top') return {pos: V(CX, CY - 0.01, 55), target: V(CX, CY, 3), fov: 40};
  if (k === 'gate') {
    // Standing at the beach gate, looking north-east towards the white house; when a
    // variant builds over the gate, from the lane in front of its garden.
    const v = DATA.variants.find(x => x.key === currentKey);
    const spots = [[site.gate[0] + 0.3, site.gate[1] + 0.3], [6.6, 1.5], [9.6, 1.2]];
    const [x, y] = spots.find(([x, y]) => !v || !v.blocks.some(b => nearFootprint(x, y, b.poly, .5))) || spots[0];
    return {pos: V(x, y, walkGround(x, y) + 1.65), target: V(14, 14, site.highZ + 1.0), fov: 65};
  }
  if (k === 'roof') {
    // Standing on the highest roof terrace of the variant, looking at the bay (south-west).
    const v = DATA.variants.find(x => x.key === currentKey);
    const b = v.blocks.reduce((m, x) => (x.z0 + x.h > m.z0 + m.h ? x : m));
    const cx = b.poly.reduce((t, p) => t + p[0], 0) / b.poly.length, cy = b.poly.reduce((t, p) => t + p[1], 0) / b.poly.length;
    return {pos: V(cx, cy, b.z0 + b.h + 0.45 + 1.65), target: V(cx - 60, cy - 45, b.z0 + b.h - 2), fov: 65};
  }
  return {pos: V(CX - 24, CY - 30, 26), target: V(CX, CY, 3.5), fov: 40};
}
// Smooth flight between views (instant when the viewer prefers reduced motion).
let flight = null;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
function flyTo(p, secs = 0.9) {
  if (reduceMotion) { camera.position.copy(p.pos); controls.target.copy(p.target); camera.fov = p.fov; camera.updateProjectionMatrix(); controls.update(); return; }
  flight = {t: 0, secs, from: {pos: camera.position.clone(), target: controls.target.clone(), fov: camera.fov}, to: p};
}
// Called by the render loop before controls.update().
function updateFlight(dt) {
  if (!flight) return;
  flight.t = Math.min(1, flight.t + dt / flight.secs);
  const e = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
  camera.position.lerpVectors(flight.from.pos, flight.to.pos, e);
  controls.target.lerpVectors(flight.from.target, flight.to.target, e);
  camera.fov = flight.from.fov + (flight.to.fov - flight.from.fov) * e; camera.updateProjectionMatrix();
  if (flight.t >= 1) flight = null;
}
document.getElementById('view').addEventListener('change', e => {
  const k = e.target.value;
  if (k === 'walk') { flight = null; enterWalk(); return; }
  exitWalk(k);
  flyTo(viewPose(k));
});
document.getElementById('state').addEventListener('change', e => {
  const now = e.target.value === 'now';
  // The modelled ruin and oven only stand in for the real ones when no measured ground shows them.
  house.visible = !now && !editMode;
  applyGround();
  document.getElementById('variant').style.opacity = now ? .45 : 1;
});

// Side panel.
const fmt = n => n.toLocaleString('fr-FR', {maximumFractionDigits: 0});
let currentKey = null;
function showVariant(key) {
  currentKey = key;
  const v = DATA.variants.find(x => x.key === key);
  document.getElementById('variant').value = key;
  document.getElementById('vName').textContent = `${v.key} · ${v.name}`;
  document.getElementById('vPitch').textContent = v.pitch;
  document.getElementById('kCover').textContent = `${fmt(v.coverage)} m²`;
  // Coverage counts the house, garage, bread oven and stair; the architect caps it at 140 m².
  const coverCap = v.architect ? 140 : site.maxCover;
  document.getElementById('kCoverTxt').textContent = v.architect ?
    `emprise avec escalier et four, sur 140 m² (règlement : ${fmt(site.maxCover)} m²)` : `emprise sur ${fmt(site.maxCover)} m² (60 %)`;
  document.getElementById('bCover').style.width = `${Math.min(100, 100 * v.coverage / coverCap)}%`;
  document.getElementById('kFloor').textContent = `${fmt(v.floor)} m²`;
  document.getElementById('kFloorTxt').textContent = `plancher brut sur ${fmt(site.maxFloor)} m²`;
  document.getElementById('bFloor').style.width = `${Math.min(100, 100 * v.floor / site.maxFloor)}%`;
  // Zoning rules, then the architect's program (tools/architect_program.py) with its numbers.
  const program = (v.architect ? v.architect.checks : []);
  const zoning = v.issues.filter(t => !program.some(c => c.text === t));
  const checks = (zoning.length ? zoning.map(t => `<li class="bad">✕ <span>${t}</span></li>`).join('') :
    ['Emprise ≤ 60 %', 'Plancher ≤ 287 m²', 'Hauteur ≤ 7,50 m depuis le terrain le plus haut touché', 'Aucun point à plus de 10 m du terrain le plus bas',
     'Côtés nord et ouest : mur aveugle en limite ou recul de 2,50 m ou plus', 'Bâtiments accolés ou à 2,50 m ou plus', 'Puits dégagé']
      .map(t => `<li class="ok">✓ <span>${t}</span></li>`).join('')) +
    (program.length ? `<li class="head"><span>Programme de l'architecte (17/12/2026)</span></li>` : '') +
    program.map(c => `<li class="${c.ok ? 'ok' : 'bad'}">${c.ok ? '✓' : '✕'} <span>${c.text}</span></li>`).join('');
  document.getElementById('checks').innerHTML = checks;
  // Physical audit (tools/physics_audit.py): wall build-up, net area, structural notes.
  let phys = document.getElementById('physics');
  if (!phys) { phys = document.createElement('ul'); phys.id = 'physics'; phys.className = 'checks'; document.getElementById('checks').after(phys); }
  const ph = v.physics;
  phys.innerHTML = ph ? [`<li class="ok">▦ <span>Murs de ${fmt(100 * (ph.wall.stone + ph.wall.clay))} cm : ${fmt(100 * ph.wall.stone)} cm de pierre dehors, ${fmt(100 * ph.wall.clay)} cm de terre crue dedans. Surface utile ${fmt(ph.net)} m² pour ${fmt(v.floor)} m² bruts.</span></li>`,
    ...ph.findings.map(t => `<li class="warn">△ <span>${t}</span></li>`)].join('') : '';
  document.getElementById('rows').innerHTML = v.blocks.slice().sort((a, b) => a.level - b.level).map(b =>
    `<tr><td>${b.id}<br><small style="color:var(--muted)">${b.level ? 'étage' : 'rez'} · +${b.z0.toFixed(1)}</small></td><td>${b.use}</td><td class="n">${b.area.toFixed(0)}${b.net !== undefined ? `<br><small style="color:var(--muted)">utile ${b.net.toFixed(0)}</small>` : ''}</td></tr>`).join('');
  drawVariant(v);
  try { localStorage.setItem('maquette-variant-d', key); } catch (e) {}
  if (location.hash !== '#' + key) history.replaceState(null, '', '#' + key);
}
// Variant picker: The sketches (D, V*) and the study variants in two groups.
const variantSel = document.getElementById('variant');
[['Esquisses', v => /^(D|V\d+)$/.test(v.key)], ['Études', v => !/^(D|V\d+)$/.test(v.key)]].forEach(([label, keep]) => {
  const g = document.createElement('optgroup'); g.label = label;
  DATA.variants.filter(keep).forEach(v => g.append(new Option(`${v.key} · ${v.name}`, v.key)));
  variantSel.append(g);
});
variantSel.addEventListener('change', () => showVariant(variantSel.value));

// Full screen on the 3D stage, with a CSS fallback where the Fullscreen API is missing (iPhone).
const fsBtn = document.getElementById('fsBtn'), hudBtn = document.getElementById('hudBtn');
const vpick = document.getElementById('vpick'), vpickHome = vpick.parentNode;
function setFull(on) {
  if (stage.classList.contains('full') === on) return;
  stage.classList.toggle('full', on); document.body.classList.toggle('fs-lock', on);
  stage.classList.remove('hud-open'); hudBtn.setAttribute('aria-pressed', 'false');
  fsBtn.setAttribute('aria-pressed', on); fsBtn.textContent = on ? '✕ Quitter' : '⛶ Plein écran';
  // The variant picker follows the stage so it stays reachable in full screen.
  if (on) document.getElementById('fsVariant').append(vpick); else vpickHome.append(vpick);
  resize();
}
fsBtn.addEventListener('click', () => {
  const on = !stage.classList.contains('full');
  if (on && stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setFull(on);
});
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); });
hudBtn.addEventListener('click', () => {
  const open = stage.classList.toggle('hud-open'); hudBtn.setAttribute('aria-pressed', open);
});
addEventListener('keydown', e => {
  if (e.key === 'Escape' && stage.classList.contains('full') && !document.fullscreenElement &&
      (typeof tour === 'undefined' || !tour) && !document.querySelector('.walking')) setFull(false);
});
let start = location.hash.slice(1);
if (!DATA.variants.some(v => v.key === start)) { try { start = localStorage.getItem('maquette-variant-d') || 'D'; } catch (e) { start = 'D'; } }
addEventListener('hashchange', () => { const k = location.hash.slice(1); if (DATA.variants.some(v => v.key === k)) showVariant(k); });

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
