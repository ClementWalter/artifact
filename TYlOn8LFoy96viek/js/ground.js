// Measured ground: LiDAR scan of the plot + drone relief around it.
// --- Measured ground: LiDAR scan of the plot + drone relief around it ---
// Scan: Scaniverse LiDAR (10/12/2026), metric, placed by fitting its walls on
// the surveyed boundary (terrace step 1.87 m vs 2.0 m).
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
const droneFull = new THREE.Group(), scanGroup = new THREE.Group();
scene.add(droneFull, scanGroup);
const ready = {drone: false, scan: false};
// The drone surface wears the photo it was measured on (drone_1), projected from that photo's camera.
// A white strip under the photo serves the vertices that keep a plain colour.
const DRAPE = PHOTOS.photos.find(p => p.id === 'drone_1'), DRAPE_W = 1280, DRAPE_H = 720, DRAPE_STRIP = 16;
const drapePhoto = new Promise(res => {
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas'); cv.width = DRAPE_W; cv.height = DRAPE_H + DRAPE_STRIP;
    const g = cv.getContext('2d', {willReadFrequently: true});
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, DRAPE_W, DRAPE_H);
    const map = new THREE.CanvasTexture(cv); map.encoding = THREE.sRGBEncoding; map.anisotropy = 8;
    // Softened copy: what a vertex colour should be if the vertex shows what the photo shows there.
    const sm = document.createElement('canvas'); sm.width = DRAPE_W / 8; sm.height = DRAPE_H / 8;
    const q = sm.getContext('2d'); q.drawImage(img, 0, 0, sm.width, sm.height);
    res({map, w: sm.width, h: sm.height, px: q.getImageData(0, 0, sm.width, sm.height).data});
  };
  img.onerror = () => res(null);
  img.src = DRAPE.src;
});
// Local metres -> photo pixel, as tools/photo_bundle.py's Camera does.
const drapeCam = (() => {
  const v = a => new THREE.Vector3(...a), c = v(DRAPE.pos), f = v(DRAPE.target).sub(c).normalize();
  const r0 = f.clone().cross(new THREE.Vector3(0, 0, 1)).normalize(), u0 = r0.clone().cross(f), a = (DRAPE.roll || 0) * Math.PI / 180;
  const right = r0.clone().multiplyScalar(Math.cos(a)).addScaledVector(u0, Math.sin(a)), up = u0.clone().multiplyScalar(Math.cos(a)).addScaledVector(r0, -Math.sin(a));
  const fl = DRAPE_H / 2 / Math.tan(DRAPE.fov * Math.PI / 360), d = new THREE.Vector3();
  return (x, y, z) => { d.set(x, y, z).sub(c); const w = d.dot(f); return [DRAPE_W / 2 + fl * d.dot(right) / w, DRAPE_H / 2 - fl * d.dot(up) / w, w]; };
})();
// Texture coordinates and vertex tints: white under the photo; the measured colour where the photo shows
// something else there (a removed tree, a trunk) or nothing.
function drapeDrone(g, photo) {
  const p = g.attributes.position, col = g.attributes.color.array, uv = new Float32Array(p.count * 2), H = DRAPE_H + DRAPE_STRIP;
  for (let i = 0; i < p.count; i++) {
    uv[2 * i] = .5; uv[2 * i + 1] = DRAPE_STRIP / 2 / H;
    if (!photo || i >= g.userData.measured) continue;
    const [u, v, w] = drapeCam(p.getX(i), -p.getZ(i), p.getY(i));
    if (w < 1 || u < 2 || v < 2 || u > DRAPE_W - 2 || v > DRAPE_H - 2) continue;
    const k = 4 * (Math.floor(v / 8) * photo.w + Math.floor(u / 8));
    const off = [0, 1, 2].reduce((t, c) => t + Math.abs(255 * Math.pow(col[3 * i + c], 1 / 2.2) - photo.px[k + c]), 0);
    if (off > 150) continue;
    uv[2 * i] = u / DRAPE_W; uv[2 * i + 1] = 1 - v / H;
    col[3 * i] = col[3 * i + 1] = col[3 * i + 2] = 1;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
// Triangles mixing photo and plain vertices would sweep across the whole photo: they turn plain.
function drapeSeams(g) {
  const uv = g.attributes.uv.array, idx = g.index.array, line = DRAPE_STRIP / (DRAPE_H + DRAPE_STRIP), plain = i => uv[2 * i + 1] < line;
  const n = g.attributes.position.count, extra = [], out = Array.from(idx);
  for (let t = 0; t < out.length; t += 3) {
    const tri = [out[t], out[t + 1], out[t + 2]], k = tri.filter(plain).length;
    if (k === 0 || k === 3) continue;
    for (let c = 0; c < 3; c++) if (!plain(tri[c])) { out[t + c] = n + extra.length; extra.push([tri[c], tri.find(plain)]); }
  }
  if (!extra.length) return;
  for (const [name, a] of Object.entries(g.attributes)) {
    const s = a.itemSize, arr = new Float32Array((n + extra.length) * s); arr.set(a.array);
    extra.forEach(([i, j], e) => { const from = name === 'position' ? i : j; for (let c = 0; c < s; c++) arr[(n + e) * s + c] = a.array[from * s + c]; });
    g.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(out), 1));
}
function loadDrone(file, group, key) {
  return Promise.all([fetchJSON(file), drapePhoto]).then(([J, photo]) => {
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
    drapeDrone(g, photo); drapeSeams(g);
    const m = new THREE.Mesh(g, photoMat({vertexColors: true, side: THREE.DoubleSide, map: photo && photo.map}));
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
  // Vertices beyond this one are the plain-coloured steep faces.
  g.userData.measured = nv;
  return g;
}
// The full drone surface only serves the 'Relief drone' mode: fetched once the scan
// is shown (large screens) or on first use of that mode (small screens).
let droneRequested = false;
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
    // From the scanner's frame to the survey's: a turn in plan and a shift.
    const place = SCAN_GROUND.place || {deg: 0, x: 0, y: 0};
    gltf.scene.rotation.y = place.deg * Math.PI / 180;
    gltf.scene.position.copy(V(place.x, place.y, 0));
    gltf.scene.updateMatrixWorld(true);
    const meshes = []; gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); });
    // Outside the plot the scan is torn (walls seen from one side, floating slabs):
    // it stops at the boundary, whose walls are modelled.
    meshes.forEach(clipToPlot);
    meshes.forEach(addShadowCatcher);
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
// The scan dates from December: over a drone photo, taken in leaf, it wears that photo projected from its camera.
const summer = {on: false, mat: null};
function scanSeason(on) {
  if (on === summer.on || !scanTex.mat) return;
  summer.on = on;
  drapePhoto.then(photo => {
    if (!photo) return;
    if (!summer.mat) summer.mat = photoMat({side: THREE.DoubleSide, map: photo.map});
    const w = new THREE.Vector3(), H = DRAPE_H + DRAPE_STRIP;
    scanGroup.traverse(m => {
      if (!m.isMesh || m.userData.kind !== 'scan') return;
      const g = m.geometry;
      if (!m.userData.uvWinter) {
        const p = g.attributes.position, uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          w.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
          const [u, v] = drapeCam(w.x, -w.z, w.y); uv[2 * i] = u / DRAPE_W; uv[2 * i + 1] = 1 - v / H;
        }
        m.userData.uvWinter = g.attributes.uv; m.userData.uvSummer = new THREE.BufferAttribute(uv, 2);
      }
      g.setAttribute('uv', summer.on ? m.userData.uvSummer : m.userData.uvWinter);
      m.material = summer.on ? summer.mat : scanTex.mat;
    });
  });
}
const PLOT_ZONE = grow(site.plot, .1);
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
// Outline pushed away from its centre by d.
function grow(poly, d) {
  const cx = poly.reduce((t, p) => t + p[0], 0) / poly.length, cy = poly.reduce((t, p) => t + p[1], 0) / poly.length;
  return poly.map(([x, y]) => { const l = Math.hypot(x - cx, y - cy) || 1; return [x + (x - cx) / l * d, y + (y - cy) / l * d]; });
}
// The scan has holes where the wreckage hid the ruin's walls and the oven's hearth: stone stands
// within the walls' thickness, and dark behind the oven's mouth.
const scanBacking = new THREE.Group(); scene.add(scanBacking);
(() => {
  const stone = VM.stone.clone(), dark = new THREE.MeshBasicMaterial({color: 0x0b0908, side: THREE.DoubleSide});
  stone.color = lin(0xe6e2dd);
  for (const [[ax, ay], [bx, by], z0, z1, m] of [
    [[12.14, 3.0], [12.14, 9.9], 2.3, 3.98, stone], [[9.0, 2.86], [12.2, 3.0], 2.3, 4.2, stone],
    [[10.72, .98], [10.82, 1.58], 2.7, 3.42, dark]]) {
    const g = new THREE.BoxGeometry(Math.hypot(bx - ax, by - ay), z1 - z0, .04), w = new THREE.Mesh(g, m);
    g.rotateY(Math.atan2(by - ay, bx - ax)); g.translate((ax + bx) / 2, (z0 + z1) / 2, -(ay + by) / 2);
    if (m === stone) wallUV(g);
    w.receiveShadow = m === stone; scanBacking.add(w);
  }
})();
function applyGround() {
  const sel = document.getElementById('ground').value;
  if (sel === 'drone' && !droneRequested) { droneRequested = true; loadDrone('drone_mesh.json', droneFull, 'drone'); }
  const scan = sel === 'scan' && ready.scan, drone = sel === 'drone' && ready.drone, measured = scan || drone;
  const projectState = document.getElementById('state').value !== 'now';
  // The scan shows the plot as it is; in the project the designed garden and modelled walls replace it.
  scanGroup.visible = scan && !projectState;
  gate.visible = projectState;
  scanBacking.visible = scan && !projectState;
  if (projectState) scanSeason(false);
  // The house's own floor replaces the fill ground in the project; as it is, the ground is whole.
  fillGroup.children.forEach(o => {
    if (!o.userData.geoBase) return;
    o.geometry = projectState ? o.userData.geoProject : o.userData.geoBase;
    if (o.userData.catcher) o.userData.catcher.geometry = o.geometry;
  });
  droneFull.visible = drone;
  // The wide satellite layer stays for the surroundings, pushed under the measured surfaces;
  // around the plot the fill ground and the paved lane take its place.
  groundLayers[0].position.y = measured ? -0.35 : 0;
  showFill(measured);
  if (groundLayers[0].userData.catcher) groundLayers[0].userData.catcher.position.y = groundLayers[0].position.y;
  groundLayers[1].visible = !measured;
  terraces.forEach(t => { t.visible = t.userData.catcher.visible = !measured; });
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
const coverage = {drone: null};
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
  if (mode === 'drone' && covered(coverage.drone, x, y)) return 'drone';
  return null;
}

