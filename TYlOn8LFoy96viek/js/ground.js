// Measured ground: LiDAR scan of the plot + drone relief around it.
// --- Measured ground: LiDAR scan of the plot + drone relief around it ---
// Scan: Scaniverse LiDAR (10/12/2026), metric, placed by fitting its walls on
// the surveyed boundary (well 0.45 m off, terrace step 1.87 m vs 2.0 m).
// Drone: surface from Theologos's photo 1 (VGGT), placed from the 20 point
// pairs (about 0.9 m) and levelled on the surveyed terraces (about 1 m).
// Binary arrays travel as base64 in JSON (the viewer serves no raw binary).
const b64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
// Loading bar: bytes received over the known sizes of the measured-ground files.
const loadBar = document.createElement('div');
loadBar.className = 'loadbar'; loadBar.setAttribute('role', 'status');
stage.append(loadBar);
const got = {};
function showLoad() {
  const total = Object.keys(got).reduce((t, k) => t + (ASSET_SIZES[k] || 0), 0);
  const done = Object.values(got).reduce((t, v) => t + v, 0);
  const mb = v => (v / 1e6).toLocaleString('fr-FR', {maximumFractionDigits: 1});
  loadBar.hidden = done >= total;
  loadBar.textContent = `Chargement du terrain mesuré : ${mb(done)} / ${mb(total)} Mo`;
  loadBar.style.setProperty('--p', `${Math.min(100, 100 * done / (total || 1))}%`);
}
async function fetchJSON(file) {
  got[file] = 0; showLoad();
  const r = await fetch(file); if (!r.ok) throw r.status;
  const reader = r.body.getReader(), parts = [];
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    parts.push(value); got[file] += value.length; showLoad();
  }
  got[file] = ASSET_SIZES[file] || got[file]; showLoad();
  return JSON.parse(await new Blob(parts).text());
}
const droneFull = new THREE.Group(), droneHole = new THREE.Group(), scanGroup = new THREE.Group();
scene.add(droneFull, droneHole, scanGroup);
const ready = {drone: false, hole: false, scan: false};
function loadDrone(file, group, key) {
  return fetchJSON(file).then(J => {
    const nv = J.nv, xyz = new Float32Array(b64(J.xyz).buffer), rgb = b64(J.rgb), idx = new Uint32Array(b64(J.idx).buffer);
    const pos = new Float32Array(nv * 3);
    for (let i = 0; i < nv; i++) {
      const x = xyz[3 * i], y = xyz[3 * i + 1];
      let z = xyz[3 * i + 2];
      // Skirt walls and trunks end on the satellite layer height; they go on down to the fill ground.
      if (fillOwns(x, y) && Math.abs(z - (hRaw(x, y) - 0.35)) < 0.015) z = Math.min(z, fillHeight(x, y) - 0.02);
      pos[3 * i] = x; pos[3 * i + 1] = z; pos[3 * i + 2] = -y;
    }
    const g = cleanDrone(pos, rgb, idx);
    const m = new THREE.Mesh(g, photoMat({vertexColors: true, side: THREE.DoubleSide}));
    m.userData = {kind: 'drone'}; group.add(m); addShadowCatcher(m);
    coverage[key] = coverageMask(g); ready[key] = true; applyGround();
  }).catch(() => {});
}
// Traced neighbour houses grown by 1 m: steep drone faces inside are house walls.
const HOUSE_ZONES = TRACES.filter(s => s.type === 'house' && s.pts.length > 2).map(s => grow(s.pts.map(p => Array.isArray(p) ? p : [p.x, p.y]), 1.0));
// Drone surface as shown: stretched flat faces dropped; steep faces, whose photo colours
// smear down from the roof or bank edge, get their own vertices in clean colours:
// lime wash on house walls, dry stone on banks and terrace walls.
function cleanDrone(pos, rgb, idx) {
  const nv = pos.length / 3, P = i => [pos[3 * i], -pos[3 * i + 2], pos[3 * i + 1]];
  const keep = [], steep = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = P(idx[t]), b = P(idx[t + 1]), c = P(idx[t + 2]);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1;
    const edge = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    const flatness = Math.abs(nz) / nl;
    if (flatness >= 0.35 && edge > 1.5) continue;
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
    const house = HOUSE_ZONES.some(poly => inPoly([cx, cy], poly));
    if (flatness < (house ? 0.6 : 0.35)) {
      // Trunks (brown posts), green canopy sides and anything hanging clear of the ground keep their colours.
      const k = idx[t], r = rgb[3 * k], gg = rgb[3 * k + 1], bb = rgb[3 * k + 2];
      const trunk = (r === 92 && gg === 74 && bb === 52) || (r === 60 && gg === 48 && bb === 34);
      const gz = fillHeight(cx, cy), grounded = house || gz === null || Math.min(a[2], b[2], c[2]) < gz + FILL.under + 0.6;
      if (grounded && !trunk && !(gg > r * 1.02 && gg > bb * 1.1)) { steep.push(t); continue; }
    }
    keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const total = nv + 3 * steep.length, outPos = new Float32Array(total * 3), col = new Float32Array(total * 3);
  outPos.set(pos);
  // Vertex colours come as sRGB bytes; the renderer works in linear light.
  for (let i = 0; i < nv * 3; i++) col[i] = Math.pow(rgb[i] / 255, 2.2);
  const hash = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
  let v = nv;
  steep.forEach(t => {
    const pts = [0, 1, 2].map(k => P(idx[t + k]));
    const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3, cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
    const house = HOUSE_ZONES.some(poly => inPoly([cx, cy], poly));
    const zMin = Math.min(pts[0][2], pts[1][2], pts[2][2]);
    // One tone per 0.6 m patch of wall, so stones and lime read as courses, not noise.
    const tone = hash(Math.round(cx / 0.6), Math.round(cy / 0.6) + Math.round(zMin / 0.4) * 7);
    const base = house ? [236, 232, 222].map(c => c * (0.93 + 0.05 * tone)) : [164, 148, 122].map((c, k) => c * (0.72 + 0.32 * tone) * (k === 2 ? 0.96 : 1));
    for (let k = 0; k < 3; k++) {
      const s = idx[t + k], [x, y, z] = pts[k];
      // Feet of walls a little darker, as ground bounce and dust leave them.
      const foot = Math.min(1, Math.max(0, (z - zMin) / 0.8)), f = 0.86 + 0.14 * foot;
      outPos[3 * v] = pos[3 * s]; outPos[3 * v + 1] = pos[3 * s + 1]; outPos[3 * v + 2] = pos[3 * s + 2];
      for (let q = 0; q < 3; q++) col[3 * v + q] = Math.pow(Math.min(255, base[q] * f) / 255, 2.2);
      keep.push(v++);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1));
  return g;
}
// The full drone surface only serves the 'Relief drone' mode: fetched once the scan
// is shown (large screens) or on first use of that mode (small screens).
let droneRequested = false;
loadDrone('drone_mesh_hole.json', droneHole, 'hole');
// Scan geometry (GLB, no image) first, then its texture: 4K everywhere, 8K on large screens.
const scanTex = {mat: null};
function loadScanTexture(file) {
  return new Promise(res => texLoader.load(file, t => {
    t.encoding = THREE.sRGBEncoding; t.flipY = false; t.anisotropy = 8;
    res(t);
  }, undefined, () => res(null)));
}
fetchJSON('scan_geo.json').then(J => {
  new THREE.GLTFLoader().parse(b64(J.glb).buffer, '', gltf => {
    // The texture holds the real light: the scan is shown unlit, as photographed.
    scanTex.mat = photoMat({side: THREE.DoubleSide});
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      o.material = scanTex.mat;
      o.userData = {kind: 'scan'};
      // Real walls and trees of the scan also cast shadows for the sun study.
      o.castShadow = true;
    });
    if (typeof placeSun === 'function') placeSun();
    gltf.scene.updateMatrixWorld(true);
    const meshes = []; gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    // Outside the plot the scan is torn (walls seen from one side, floating slabs):
    // only its part within 0.8 m of the boundary stays; the drone and the fill take over.
    meshes.forEach(clipToPlot);
    meshes.forEach(addShadowCatcher);
    // Project state: the ruin and the oven are demolished. A copy of each scan mesh
    // has everything standing inside their footprints laid down on the measured ground.
    meshes.forEach(m => { m.userData.geoNow = m.geometry; m.userData.geoProject = m.userData.geoBase = gardenCut(clearedGeometry(m), m); });
    scanGroup.add(gltf.scene); ready.scan = true; applyGround();
    if (typeof houseCutScan === 'function' && garden.userData.key) houseCutScan(DATA.variants.find(x => x.key === garden.userData.key));
    loadScanTexture('scan_tex_4k.jpg').then(t => {
      if (t) { scanTex.mat.map = t; scanTex.mat.needsUpdate = true; }
      // On large screens the full drone surface follows in the background.
      if (!SMALL && !droneRequested) { droneRequested = true; loadDrone('drone_mesh.json', droneFull, 'drone'); }
      if (!SMALL) loadScanTexture('scan_tex_8k.jpg').then(t8 => { if (t8) { scanTex.mat.map = t8; scanTex.mat.needsUpdate = true; } });
    });
  }, () => {});
}).catch(() => {});
const PLOT_ZONE = grow(site.plot, 0.8);
function clipToPlot(mesh) {
  const g = mesh.geometry, p = g.attributes.position, w = new THREE.Vector3();
  if (!g.index) return;
  const inside = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) { w.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld); inside[i] = inPoly([w.x, -w.z], PLOT_ZONE) ? 1 : 0; }
  const src = g.index.array, keep = [];
  for (let t = 0; t < src.length; t += 3) if (inside[src[t]] + inside[src[t + 1]] + inside[src[t + 2]] >= 2) keep.push(src[t], src[t + 1], src[t + 2]);
  g.setIndex(keep);
}
// Measured ground height of the plot (scan, 0.25 m grid) at local (x, y), or null.
function scanGroundAt(x, y) {
  const g = SCAN_GROUND, i = Math.floor((x - g.x0) / g.res), j = Math.floor((y - g.y0) / g.res);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return null;
  return g.h[j * g.nx + i];
}
// Footprints cleared in the project state, widened by 0.6 m to take the rubble.
function grow(poly, d) {
  const cx = poly.reduce((t, p) => t + p[0], 0) / poly.length, cy = poly.reduce((t, p) => t + p[1], 0) / poly.length;
  return poly.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / l * d, y + (y - cy) / l * d]; });
}
const CLEARED = [grow(site.ruin, 0.6), grow(site.oven, 0.6)];
function clearedGeometry(mesh) {
  const g = mesh.geometry.clone(), p = g.attributes.position, w = new THREE.Vector3(), inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
  for (let i = 0; i < p.count; i++) {
    w.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld);
    const x = w.x, y = -w.z;
    if (!CLEARED.some(poly => inPoly([x, y], poly))) continue;
    const z = scanGroundAt(x, y);
    if (z !== null && w.y > z + 0.05) { w.y = z; w.applyMatrix4(inv); p.setXYZ(i, w.x, w.y, w.z); }
  }
  g.computeBoundingSphere();
  return g;
}
function applyGround() {
  const sel = document.getElementById('ground').value;
  if (sel === 'drone' && !droneRequested) { droneRequested = true; loadDrone('drone_mesh.json', droneFull, 'drone'); }
  const scan = sel === 'scan' && ready.scan, drone = sel === 'drone' && ready.drone, measured = scan || drone;
  scanGroup.visible = scan;
  const projectState = document.getElementById('state').value !== 'now';
  scanGroup.traverse(o => {
    if (!o.isMesh || !o.userData.geoNow) return;
    o.geometry = projectState ? o.userData.geoProject : o.userData.geoNow;
    if (o.userData.catcher) o.userData.catcher.geometry = o.geometry;
  });
  droneHole.visible = scan && ready.hole;
  droneFull.visible = drone;
  // The wide satellite layer stays for the surroundings, pushed under the measured surfaces;
  // around the plot the fill ground and the paved lane take its place.
  groundLayers[0].position.y = measured ? -0.35 : 0;
  showFill(measured);
  if (groundLayers[0].userData.catcher) groundLayers[0].userData.catcher.position.y = groundLayers[0].position.y;
  groundLayers[1].visible = !measured;
  terraces.forEach(t => t.visible = !measured);
  retainingWalls.forEach(w => w.visible = !measured);
  well.visible = !measured;
  existing.visible = !measured && document.getElementById('state').value === 'now';
  // Neighbours stay visible: editor.js hides those a measured surface already shows.
  neighGroup.visible = true;
  // Other modules (project trees, neighbours) react to the ground mode here.
  if (typeof onGroundModeChange === 'function') onGroundModeChange(groundMode());
  updateGarden();
  if (typeof hbReseat === 'function') hbReseat();
}
document.getElementById('ground').addEventListener('change', applyGround);
// Current ground mode: 'scan', 'drone' or 'sat' (falls back to 'sat' while meshes load).
function groundMode() {
  const sel = document.getElementById('ground').value;
  return (sel === 'scan' && ready.scan) ? 'scan' : (sel === 'drone' && ready.drone) ? 'drone' : 'sat';
}
// Which measured surface shows the real ground at local (x, y): 'scan', 'drone' or null.
// Coverage masks: 0.5 m cells actually under a loaded drone triangle.
const COV = {x0: -24, y0: -18, res: 0.5, nx: 160, ny: 130};
const coverage = {drone: null, hole: null};
function coverageMask(geom) {
  const m = new Uint8Array(COV.nx * COV.ny), p = geom.attributes.position.array, idx = geom.index.array;
  const cell = (x, y) => [Math.floor((x - COV.x0) / COV.res), Math.floor((y - COV.y0) / COV.res)];
  for (let t = 0; t < idx.length; t += 3) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let k = 0; k < 3; k++) { const v = idx[t + k], x = p[3 * v], y = -p[3 * v + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const [i0, j0] = cell(x0, y0), [i1, j1] = cell(x1, y1);
    for (let j = Math.max(0, j0); j <= Math.min(COV.ny - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(COV.nx - 1, i1); i++) m[j * COV.nx + i] = 1;
  }
  return m;
}
function covered(mask, x, y) {
  if (!mask) return false;
  const i = Math.floor((x - COV.x0) / COV.res), j = Math.floor((y - COV.y0) / COV.res);
  return i >= 0 && j >= 0 && i < COV.nx && j < COV.ny && mask[j * COV.nx + i] === 1;
}
// Which measured surface shows the real ground at local (x, y): 'scan', 'drone' or null.
function groundCoverage(x, y) {
  const mode = groundMode();
  if (mode === 'scan' && inPoly([x, y], site.plot)) return 'scan';
  if (mode === 'scan' && ready.hole && covered(coverage.hole, x, y)) return 'drone';
  if (mode === 'drone' && covered(coverage.drone, x, y)) return 'drone';
  return null;
}

