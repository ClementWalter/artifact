// Fill ground under the measured meshes, and the access path from the beach.
// FILL (tools/fill_ground.py): a 0.5 m height grid over a 90 m square that follows
// the scan and drone ground a little lower, bridges their gaps, and dips under the
// wide satellite layer on its outer band. Its texture carries the drone's ground
// colours feathered into procedural earth, gravel, phrygana and beach sand.
const FILL_SIZE = (FILL.n - 1) * FILL.step;
const fillH = new Int16Array(Uint8Array.from(atob(FILL.h), ch => ch.charCodeAt(0)).buffer);
const fillGroup = new THREE.Group(); fillGroup.visible = false; scene.add(fillGroup);
// Fill height at local (x, y), or null outside the square.
function fillHeight(x, y) {
  const fx = (x - FILL.x0) / FILL.step, fy = (y - FILL.y0) / FILL.step, n = FILL.n;
  if (fx < 0 || fy < 0 || fx > n - 1 || fy > n - 1) return null;
  const i = Math.min(n - 2, Math.floor(fx)), j = Math.min(n - 2, Math.floor(fy)), u = fx - i, v = fy - j, H = (a, b) => fillH[b * n + a] / 100;
  return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
}
// True inside the part of the square where the fill replaces the satellite layer.
function fillOwns(x, y) {
  const a = FILL.x0 + FILL.band, b = FILL.x0 + FILL_SIZE - FILL.band, c = FILL.y0 + FILL.band, d = FILL.y0 + FILL_SIZE - FILL.band;
  return x > a && x < b && y > c && y < d;
}
function photoTexture(file, repeat) {
  const t = texLoader.load(file); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
// Banks steeper than about 58 degrees, where a texture seen from above would streak: dry rubble, as on the photos.
const BANK = vlam(0xffffff, {map: stoneTex, side: THREE.DoubleSide});
// Against a described house the slope is the house's own wall: no bank there.
const BANK_FREE = Object.values(NEIGHBOURS).flatMap(d => (d.blocks || []).filter(b => b.base == null && b.poly).map(b => b.poly));
// Nor beside a modelled wall, which holds the step itself.
const WALLED = TRACES.filter(t => t.type === 'wall').flatMap(t => t.pts.slice(1).map((p, i) => [[t.pts[i].x, t.pts[i].y], [p.x, p.y]]));
function fillBanks(pos, all) {
  const steep = [];
  for (let t = 0; t < all.length; t += 3) {
    const tri = all.slice(t, t + 3), x = tri.reduce((s, k) => s + pos[3 * k], 0) / 3, y = -tri.reduce((s, k) => s + pos[3 * k + 2], 0) / 3;
    if (!BANK_FREE.some(q => inPoly([x, y], q) || polyDist(x, y, q) < .6) && !WALLED.some(([a, b]) => distanceToSegment(x, y, a, b) < 1)) steep.push(...tri);
  }
  if (!steep.length) return;
  const p = new Float32Array(steep.length * 3), uv = new Float32Array(steep.length * 2);
  steep.forEach((k, i) => p.set(pos.subarray(3 * k, 3 * k + 3), 3 * i));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setIndex(steep.map((_, i) => i)); g.computeVertexNormals();
  for (let i = 0; i < steep.length; i++) {
    const nx = g.attributes.normal.getX(i), nz = g.attributes.normal.getZ(i), along = Math.abs(nx) > Math.abs(nz) ? p[3 * i + 2] : p[3 * i];
    uv[2 * i] = along; uv[2 * i + 1] = p[3 * i + 1];
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const m = new THREE.Mesh(g, BANK);
  m.receiveShadow = true; m.userData = {kind: 'fill'}; fillGroup.add(m);
}
(function fillSurface() {
  const n = FILL.n, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [], steep = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = FILL.x0 + i * FILL.step, y = FILL.y0 + j * FILL.step;
    pos[3 * k] = x; pos[3 * k + 1] = inPoly([x, y], HARBOUR.sea) ? Math.min(fillH[k] / 100, -.4) : fillH[k] / 100; pos[3 * k + 2] = -y;
    uv[2 * k] = i / (n - 1); uv[2 * k + 1] = j / (n - 1);
  }
  const inPlot = k => inPoly([pos[3 * k], -pos[3 * k + 2]], site.plot), extra = [];
  const lowered = (k, z) => { extra.push([k, Math.min(z, pos[3 * k + 1])]); return n * n + extra.length - 1; };
  // Counter-clockwise seen from above, so the faces point up.
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    for (const t of [[a, b, c], [b, d, c]]) {
      const z = t.map(k => fillH[k] / 100), low = z.filter((_, k) => inPlot(t[k]));
      // Where the path runs above the plot the garden's level goes on under it: the wall stands in between.
      if (low.length && low.length < 3 && Math.max(...z) - Math.min(...z) > .5) {
        idx.push(...t.map(k => inPlot(k) ? k : lowered(k, Math.min(...low)))); continue;
      }
      (Math.max(...z) - Math.min(...z) > FILL.step * 1.6 ? steep : idx).push(...t);
    }
  }
  fillBanks(pos, steep);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...pos, ...extra.flatMap(([k, z]) => [pos[3 * k], z, pos[3 * k + 2]])], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([...uv, ...extra.flatMap(([k]) => [uv[2 * k], uv[2 * k + 1]])], 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, photoMat({map: photoTexture(SMALL ? 'fill_tex_1k.jpg' : 'fill_tex.jpg')}));
  m.receiveShadow = true; m.userData = {kind: 'fill'};
  fillGroup.add(m); addShadowCatcher(m);
})();
// Access path: rows of points across it, from the beach up to the house above the plot; rough flagstones,
// then concrete, whose risers are two rows at the same place. A skirt closes each side down to the ground.
const laneMesh = (function lane() {
  const L = FILL.lane, C = L.cols, W = C + 2, at = (r, c) => L.xyz.slice(3 * (r * C + c), 3 * (r * C + c) + 3);
  const pos = [], uv = [];
  let s = 0;
  for (let r = 0; r < L.rows; r++) {
    const a = at(r, 0), b = at(r, C - 1), mid = [0, 1, 2].map(k => (a[k] + b[k]) / 2);
    if (r) { const p = at(r - 1, 0), q = at(r - 1, C - 1); s += Math.hypot(...mid.map((v, k) => v - (p[k] + q[k]) / 2)); }
    const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let c = -1; c <= C; c++) {
      const side = c < 0 || c === C, [x, y, z] = at(r, Math.max(0, Math.min(C - 1, c)));
      pos.push(x, z - (side ? .7 : 0), -y);
      // Flagstones lie square to the map whatever the bends; the concrete follows the path.
      if (r <= L.concrete && !side) uv.push(x / 3, y / 3);
      else uv.push(s / 3, (Math.max(0, Math.min(1, c / (C - 1))) * w + (side ? Math.sign(c) * .7 : 0)) / 3);
    }
  }
  const idx = [], quads = (r0, r1) => {
    for (let r = r0; r < r1; r++) for (let c = 0; c < W - 1; c++) { const a = r * W + c; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
    return (r1 - r0) * (W - 1) * 6;
  };
  const stone = quads(0, L.concrete), cement = quads(L.concrete, L.rows - 1);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g = g.toNonIndexed();
  g.addGroup(0, stone, 0); g.addGroup(stone, cement, 1); g.computeVertexNormals();
  const m = new THREE.Mesh(g, [vlam(0x9a9a9a, {map: photoTexture('paving.jpg', true), side: THREE.DoubleSide}), vlam(0x968c80, {map: plasterTex, side: THREE.DoubleSide})]);
  m.receiveShadow = true; m.userData = {kind: 'lane'};
  fillGroup.add(m);
  return m;
})();
// The wide satellite layer drops its triangles where the fill takes over (measured modes).
const satIndex = (function () {
  const g = groundLayers[0].geometry, full = g.index, p = g.attributes.position, keep = [];
  for (let t = 0; t < full.count; t += 3) {
    let x = 0, y = 0;
    for (let k = 0; k < 3; k++) { const v = full.getX(t + k); x += p.getX(v) / 3; y -= p.getZ(v) / 3; }
    if (!fillOwns(x, y)) keep.push(full.getX(t), full.getX(t + 1), full.getX(t + 2));
  }
  return {full, holed: new THREE.BufferAttribute(new Uint32Array(keep), 1)};
})();
function showFill(on) {
  fillGroup.visible = on;
  groundLayers[0].geometry.setIndex(on ? satIndex.holed : satIndex.full);
}
