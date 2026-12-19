// Fill ground under the measured meshes, and the paved lane south of the plot.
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
(function fillSurface() {
  const n = FILL.n, pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i, x = FILL.x0 + i * FILL.step, y = FILL.y0 + j * FILL.step;
    pos[3 * k] = x; pos[3 * k + 1] = fillH[k] / 100; pos[3 * k + 2] = -y;
    uv[2 * k] = i / (n - 1); uv[2 * k + 1] = j / (n - 1);
  }
  // Counter-clockwise seen from above, so the faces point up.
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, photoMat({map: photoTexture(SMALL ? 'fill_tex_1k.jpg' : 'fill_tex.jpg')}));
  m.receiveShadow = true; m.userData = {kind: 'fill'};
  fillGroup.add(m); addShadowCatcher(m);
})();
// Lane: rows of points across (lime border, paving, lime border), eased along its slope.
(function lane() {
  const L = FILL.lane, R = L.rows, C = L.cols, P = L.xyz, pos = new Float32Array(R * C * 3), uv = new Float32Array(R * C * 2);
  const pt = (r, c) => [P[3 * (r * C + c)], P[3 * (r * C + c) + 1], P[3 * (r * C + c) + 2]];
  let s = 0;
  for (let r = 0; r < R; r++) {
    const mid = q => { const a = pt(q, 0), b = pt(q, C - 1); return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    if (r) { const a = mid(r - 1), b = mid(r); s += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    const [mx, my] = mid(r), [ax, ay] = pt(r, 0), [bx, by] = pt(r, C - 1), w = Math.hypot(bx - ax, by - ay);
    for (let c = 0; c < C; c++) {
      const [x, y, z] = pt(r, c), k = r * C + c;
      pos[3 * k] = x; pos[3 * k + 1] = z; pos[3 * k + 2] = -y;
      // Paving tile: 3 m square, u along the lane, v across from its centre line.
      const across = ((x - mx) * (bx - ax) + (y - my) * (by - ay)) / (w || 1);
      uv[2 * k] = s / 3; uv[2 * k + 1] = across / 3;
    }
  }
  // Lime border strips use columns 0-1 and C-2..C-1; paving fills the middle.
  const lime = [], paving = [];
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const a = r * C + c, b = a + 1, d = a + C, e = d + 1;
    // Columns run from the north edge to the south edge, so this winding faces up.
    (c === 0 || c === C - 2 ? lime : paving).push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(paving.concat(lime)); g.addGroup(0, paving.length, 0); g.addGroup(paving.length, lime.length, 1);
  g.computeVertexNormals();
  // Lime wash: an off-white canvas with faint brush streaks.
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 64;
  const ctx = cv.getContext('2d'); ctx.fillStyle = '#efece4'; ctx.fillRect(0, 0, 64, 64);
  for (let k = 0; k < 140; k++) { ctx.fillStyle = `rgba(${150 + Math.random() * 60},${145 + Math.random() * 55},${130 + Math.random() * 50},0.12)`; ctx.fillRect(Math.random() * 64, Math.random() * 64, 1 + Math.random() * 10, 1 + Math.random() * 2); }
  const limeTex = new THREE.CanvasTexture(cv); limeTex.encoding = THREE.sRGBEncoding; limeTex.wrapS = limeTex.wrapT = THREE.RepeatWrapping;
  const m = new THREE.Mesh(g, [photoMat({map: photoTexture('paving.jpg', true)}), photoMat({map: limeTex})]);
  m.receiveShadow = true; m.userData = {kind: 'lane'};
  fillGroup.add(m); addShadowCatcher(m);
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
