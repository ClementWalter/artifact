// Village around the plot: neighbour houses in the Dodecanese vernacular
// (whitewash, painted shutters, parapets, outdoor stairs, roof pergolas,
// bougainvillea, pots), dry-stone walls, and trees planted where the
// satellite photo shows vegetation.

// --- Helpers ---
// Deterministic random stream from a string, so a house looks the same at every load.
function seeded(str) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0; let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOf = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
// Colours given as photo (sRGB) hex, used in linear light like the photo layers.
const vcol = hex => new THREE.Color(hex).convertSRGBToLinear();
const vlam = (hex, extra) => new THREE.MeshLambertMaterial(Object.assign({color: vcol(hex)}, extra || {}));
function segDist(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
const polyDist = (x, y, poly) => Math.min(...poly.map((a, i) => segDist(x, y, a, poly[(i + 1) % poly.length])));
const signedArea = poly => poly.reduce((s, [x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; return s + x * v - u * y; }, 0) / 2;

// Merges transformed copies of small geometries into one buffer (one draw call per material).
class GeoBucket {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; this.count = 0; }
  // color: one THREE.Color, or a function of the untransformed vertex returning one.
  add(geo, m, color) {
    const P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k);
      if (color) { const c = typeof color === 'function' ? color(v) : color; this.c.push(c.r, c.g, c.b); }
      v.applyMatrix4(m); this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, k).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z);
      this.uv.push(U ? U.getX(k) : 0, U ? U.getY(k) : 0);
    }
    if (geo.index) for (let k = 0; k < geo.index.count; k++) this.i.push(this.count + geo.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(this.count + k);
    this.count += P.count;
  }
  build() {
    if (!this.count) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const UNIT_POT = new THREE.CylinderGeometry(1, 0.72, 1, 10);
const LUMP = new THREE.IcosahedronGeometry(1, 1), LUMP0 = new THREE.IcosahedronGeometry(1, 0);
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3();
// Matrix at local metres (x, y, z), turned by `ang` about the vertical, optional extra tilt.
function vmat(x, y, z, ang, sx, sy, sz, tiltX = 0, tiltZ = 0) {
  _e.set(tiltX, ang, tiltZ, 'YXZ'); _q.setFromEuler(_e); _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(V(x, y, z), _q, _s);
}

// --- Procedural textures ---
function canvasTex(size, draw, metres) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  draw(cv.getContext('2d'), size);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  if (metres) t.repeat.set(1 / metres, 1 / metres);
  return t;
}
// Whitewash: soft blotches of older coats, so large walls are not flat white.
const plasterTex = canvasTex(256, (g, n) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, n, n);
  const r = seeded('plaster');
  for (let k = 0; k < 140; k++) {
    const x = r() * n, y = r() * n, s = 6 + r() * 34, a = 0.01 + r() * 0.025;
    g.fillStyle = `rgba(${150 + r() * 40},${140 + r() * 40},${120 + r() * 30},${a})`;
    g.beginPath(); g.ellipse(x, y, s, s * (0.4 + r() * 0.6), r() * 3, 0, 7); g.fill();
  }
}, 3);
// Stonework: irregular stones laid in courses, 2 m tile. `tones` of the stones, `joint` between them,
// `gap` the width of the joint and `round` how far the corners of a stone are worn.
function stoneCanvas({seed, tones, joint, gap = 2, round = .1, low = 24, high = 46, light = .16, dark = .2}) {
  return (g, n) => {
    g.fillStyle = joint; g.fillRect(0, 0, n, n);
    const r = seeded(seed), rows = [];
    for (let y = 0; y < n - low;) { const h = low + r() * (high - low); rows.push([y, Math.min(h, n - y)]); y += h; }
    // The last course closes the tile so it repeats vertically.
    rows[rows.length - 1][1] = n - rows[rows.length - 1][0];
    for (const [y, ch] of rows) for (let x = r() * 30; x < n + 30;) {
      const w = ch * (.9 + r() * 1.5), cx = x + w / 2, cy = y + ch / 2 + (r() - .5) * ch * .18, k = 7 + Math.floor(r() * 3), pts = [];
      for (let a = 0; a < k; a++) {
        const t = a / k * Math.PI * 2 + r() * .4, c = Math.cos(t), s = Math.sin(t), box = 1 / Math.max(Math.abs(c), Math.abs(s));
        const q = (1 - round * 3) * Math.min(1.3, box) + round * 3;
        pts.push([c * q * (w / 2 - gap) * (.88 + r() * .12), s * q * (ch / 2 - gap) * (.85 + r() * .15)]);
      }
      const tone = pickOf(r, tones);
      // Each stone is drawn on both sides of the vertical seam.
      for (const off of [0, -n]) {
        const grd = g.createLinearGradient(0, cy - ch / 2, 0, cy + ch / 2);
        grd.addColorStop(0, `rgba(255,255,255,${light})`); grd.addColorStop(1, `rgba(0,0,0,${dark})`);
        g.beginPath(); pts.forEach(([px, py], i) => i ? g.lineTo(cx + off + px, cy + py) : g.moveTo(cx + off + px, cy + py)); g.closePath();
        g.fillStyle = tone; g.fill(); g.fillStyle = grd; g.fill();
      }
      x += w - 1;
    }
  };
}
// The same stone under old lime wash; and stones left bare in white joints.
const limedStoneTex = canvasTex(512, stoneCanvas({seed: 'limed', joint: '#c3c0c6', tones: ['#f6f4f0', '#efedea', '#faf8f4', '#e8e6e6'], low: 18, high: 34, round: .22, light: .3, dark: .13}), 1.9);
const stippledTex = canvasTex(512, stoneCanvas({seed: 'stippled', joint: '#f7f5ef', tones: ['#8f8273', '#9c8f80', '#7f7468', '#aa9d8e'], low: 26, high: 44, gap: 6, round: .3, light: .1, dark: .08}), 1.9);
// Reed mat of a pergola: straw stalks side by side.
const reedTex = canvasTex(256, (g, n) => {
  const r = seeded('reed');
  for (let x = 0; x < n; x += 4) {
    const l = 150 + r() * 60;
    g.fillStyle = `rgb(${l},${l * 0.86},${l * 0.58})`; g.fillRect(x, 0, 4, n);
    g.fillStyle = 'rgba(60,45,25,0.35)'; g.fillRect(x + 3, 0, 1, n);
  }
  g.fillStyle = 'rgba(70,50,30,0.5)'; for (let y = 20; y < n; y += 64) g.fillRect(0, y, n, 3);
});

// --- Materials (shared by every house) ---
const WHITES = [0xf7f5ee, 0xf3efe4, 0xfaf8f3, 0xefeadf, 0xf5f1e8].map(c => vlam(c, {map: plasterTex}));
const ROOF = vlam(0xe2dccd, {map: plasterTex});
const VM = {
  stone: vlam(0xffffff, {map: stoneTex}), masonry: vlam(0xffffff, {map: masonryTex}), limedStone: vlam(0xffffff, {map: limedStoneTex}), stippled: vlam(0xffffff, {map: stippledTex}),
  cement: vlam(0x94887c, {map: plasterTex}),
  surround: vlam(0xcdbfa6),
  frame: vlam(0xfbfaf6),
  glass: vlam(0x27333b),
  wood: vlam(0x6a4c32),
  metal: vlam(0x8a9096),
  panel: vlam(0x1d2c44),
  reed: vlam(0xffffff, {map: reedTex}),
  terracotta: vlam(0xb0603a),
  plant: new THREE.MeshLambertMaterial({vertexColors: true}),
};
// Aegean blue, sky blue, teal, sage green, varnished wood.
const SHUTTERS = [0x2c5f8d, 0x6f9fc2, 0x2f7570, 0x667f4c, 0x734b2e].map(c => vlam(c));
const FLOWERS = {bougainvillea: [0xb3245f, 0xcf2f78, 0x9b1e58, 0xd9468a], geranium: [0xd2323a, 0xe0566b, 0xf2f0ea, 0xc92a5a]};
const LEAF = [0x4d6a2e, 0x5c7a37, 0x3f5a28];

// --- Neighbour houses ---
const houseCache = new Map();
// A traced house as a detailed group: whitewashed body, openings on every
// facade, roof parapet, chimney, solar heater, pergola, plants. Cached by shape.
// A house described in data/neighbours.json is built from its description (neighbours.js);
// a duplicate trace of a drawn house stays empty.
function villageHouse(id, s, z0, z1, userData, foot = z0) {
  const desc = typeof NEIGHBOURS !== 'undefined' ? NEIGHBOURS[id] : null;
  const dup = !!desc?.duplicateOf && shapes.has(desc.duplicateOf);
  const key = JSON.stringify([s.pts, s.name, z0, z1, foot, desc || null, dup]);
  const old = houseCache.get(id);
  if (old && old.key === key) { old.group.userData = userData; return old.group; }
  if (old) old.group.traverse(o => o.geometry?.dispose());
  const group = dup ? new THREE.Group() : desc?.blocks ? describedHouse(id, s, desc, Math.min(z0, foot)) : buildHouse(id, s, z0, z1, Math.min(z0, foot));
  group.userData = userData;
  group.traverse(o => { if (o.isMesh) o.userData = userData; });
  houseCache.set(id, {key, group});
  return group;
}
// Traits read on the drone photos for named neighbours.
const HOUSE_STYLE = {'Maison 2': {stoneAll: true, stoneFrames: true}};
function buildHouse(id, s, z0, z1, foot) {
  const rnd = seeded(id + s.name);
  let poly = s.pts.filter((p, i, a) => i === 0 || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.05);
  if (signedArea(poly) < 0) poly = poly.slice().reverse();
  const base = z0 + 0.5, floors = Math.max(1, Math.round((z1 - base) / 3));
  const style = HOUSE_STYLE[s.name] || {};
  const wallMat = pickOf(rnd, WHITES), shutter = pickOf(rnd, SHUTTERS);
  const stoneFrames = rnd() < 0.35 || !!style.stoneFrames, stoneGround = rnd() < 0.25 || !!style.stoneAll;
  const B = {white: new GeoBucket(), frame: new GeoBucket(), surround: new GeoBucket(), glass: new GeoBucket(), shutter: new GeoBucket(),
    wood: new GeoBucket(), metal: new GeoBucket(), panel: new GeoBucket(), reed: new GeoBucket(), terracotta: new GeoBucket(), plant: new GeoBucket()};
  const group = new THREE.Group();
  // Body: extruded footprint, roof cap slightly greyer than the walls.
  const g = new THREE.ExtrudeGeometry(shape(poly), {depth: z1 - foot, bevelEnabled: false});
  g.rotateX(-Math.PI / 2);
  const body = new THREE.Mesh(g, [ROOF, wallMat]); body.position.y = foot;
  body.castShadow = body.receiveShadow = true; group.add(body);
  if (stoneGround) {
    const sg = new THREE.ExtrudeGeometry(shape(offsetPoly(poly, 0.03)), {depth: (style.stoneAll ? z1 - 0.02 : base + 2.9) - foot, bevelEnabled: false});
    sg.rotateX(-Math.PI / 2);
    // UVs in metres: the stone keeps its size on every facade.
    const st = new THREE.Mesh(wallUV(sg), [ROOF, VM.masonry]); st.position.y = foot; st.receiveShadow = true; group.add(st);
  }
  const edges = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
    return {a, b, len, dx, dy, nx: dy, ny: -dx, ang: Math.atan2(dy, dx), i};
  }).filter(e => e.len > 0.3);
  const at = (e, u, w) => [e.a[0] + e.dx * u + e.nx * w, e.a[1] + e.dy * u + e.ny * w];
  const ground = (e, u) => hRaw(...at(e, u, 0.6));
  const box = (bucket, e, u, w, z, su, sz, sw) => { const [x, y] = at(e, u, w); bucket.add(UNIT_BOX, vmat(x, y, z, e.ang, su, sz, sw)); };
  const W0 = 0.05; // details stand proud of the wall (and of the stone cladding)
  const frameB = stoneFrames ? B.surround : B.frame;
  function windowAt(e, u, zs, w = 0.78, h = 1.12, closed = false) {
    box(frameB, e, u, W0, zs + h / 2, w + 0.24, h + 0.24, 0.04);
    box(B.frame, e, u, W0 + 0.05, zs - 0.05, w + 0.36, 0.07, 0.16);
    if (closed) { box(B.shutter, e, u, W0 + 0.035, zs + h / 2, w, h, 0.04); return; }
    box(B.glass, e, u, W0 + 0.025, zs + h / 2, w, h, 0.04);
    box(B.shutter, e, u, W0 + 0.035, zs + h / 2, 0.04, h, 0.04);
    for (const sgn of [-1, 1]) box(B.shutter, e, u + sgn * (w / 2 + 0.26), W0 + 0.04, zs + h / 2, w / 2, h, 0.035);
  }
  function doorAt(e, u, zf) {
    const leaf = rnd() < 0.5 ? B.shutter : B.wood;
    box(frameB, e, u, W0, zf + 1.18, 1.32, 2.42, 0.04);
    box(leaf, e, u, W0 + 0.03, zf + 1.08, 1.0, 2.16, 0.05);
    box(B.glass, e, u, W0 + 0.035, zf + 2.0, 0.7, 0.28, 0.05);
    box(B.frame, e, u, 0.35, zf - 0.08, 1.5, 0.16, 0.7);
    // Two pots of geraniums either side of the door.
    for (const sgn of [-1, 1]) pot(...at(e, u + sgn * 0.95, 0.4), zf);
  }
  function pot(x, y, z, size = 1) {
    B.terracotta.add(UNIT_POT, vmat(x, y, z + 0.16 * size, 0, 0.19 * size, 0.32 * size, 0.19 * size));
    B.plant.add(LUMP, vmat(x, y, z + 0.42 * size, rnd() * 6, 0.24 * size, 0.18 * size, 0.24 * size), vcol(pickOf(rnd, LEAF)));
    const fl = vcol(pickOf(rnd, FLOWERS.geranium));
    for (let k = 0; k < 3; k++) B.plant.add(LUMP, vmat(x + (rnd() - 0.5) * 0.25, y + (rnd() - 0.5) * 0.25, z + 0.52 * size, 0, 0.09 * size, 0.08 * size, 0.09 * size), fl);
  }
  // Door on the lowest facade, outdoor stair along the longest other one.
  const usable = edges.filter(e => e.len >= 2.4);
  const lowEdge = usable.slice().sort((p, q) => ground(p, p.len / 2) - ground(q, q.len / 2))[0];
  const reserved = new Map(); // edge index -> [[u0,u1,floor]] kept free of windows
  const reserve = (e, u0, u1, fl) => { if (!reserved.has(e.i)) reserved.set(e.i, []); reserved.get(e.i).push([u0, u1, fl]); };
  const isFree = (e, u, fl) => !(reserved.get(e.i) || []).some(([u0, u1, f]) => (f === fl || f === -1) && u > u0 - 0.7 && u < u1 + 0.7);
  if (lowEdge) {
    const u = lowEdge.len * (0.3 + rnd() * 0.4), gz = ground(lowEdge, u);
    const fl = Math.max(0, Math.min(floors - 1, Math.round((gz - base) / 3)));
    if (Math.abs(base + 3 * fl - gz) < 0.9) { doorAt(lowEdge, u, base + 3 * fl); reserve(lowEdge, u - 0.7, u + 0.7, fl); }
  }
  if (floors >= 2) {
    const cand = edges.filter(e => e !== lowEdge && e.len >= 6.0 && ground(e, 0.6) - base < 1.0).sort((p, q) => q.len - p.len)[0];
    if (cand) {
      const n = 15, u0 = 0.4, gz = ground(cand, u0), top = base + 3, rise = (top - gz) / n, run = 0.3;
      for (let k = 0; k < n; k++) {
        const u = u0 + run * (k + 0.5), zt = gz + rise * (k + 1), h = zt - (gz - 0.4);
        box(B.white, cand, u, 0.55, zt - h / 2, run + 0.01, h, 1.0);
        box(B.white, cand, u, 1.1, zt + 0.3, run + 0.01, 0.6 + 0.01, 0.16);
      }
      const ul = u0 + run * n + 0.6;
      box(B.white, cand, ul, 0.6, top - 0.8, 1.2, 1.6 + 0.01, 1.1);
      box(B.white, cand, ul + 0.55, 1.1, top + 0.45, 0.16, 0.9, 1.1);
      doorAt(cand, ul, top);
      reserve(cand, 0, ul + 0.8, -1);
    }
  }
  // Windows: evenly spread on each floor of each facade, unless buried by the slope.
  for (const e of usable) {
    const n = Math.max(1, Math.floor((e.len - 0.6) / 2.9));
    for (let fl = 0; fl < floors; fl++) for (let k = 0; k < n; k++) {
      const u = e.len * (k + 0.5) / n, zs = base + 3 * fl + 0.95;
      if (!isFree(e, u, fl) || ground(e, u) > zs - 0.25 || rnd() < 0.18) continue;
      windowAt(e, u, zs, 0.78, 1.12, rnd() < 0.22);
    }
  }
  // Roof parapet with a rounded coping and a few spouts.
  for (const e of edges) {
    const [x, y] = at(e, e.len / 2, -0.11);
    B.white.add(UNIT_BOX, vmat(x, y, z1 + 0.2, e.ang, e.len + 0.2, 0.4, 0.22));
    B.white.add(UNIT_CYL, vmat(x, y, z1 + 0.4, e.ang, 0.11, e.len + 0.2, 0.11, 0, Math.PI / 2));
    if (e.len > 3 && rnd() < 0.6) box(B.white, e, e.len * (0.2 + rnd() * 0.6), 0.2, z1 - 0.05, 0.12, 0.1, 0.45);
  }
  const inside = (x, y, m) => inPoly([x, y], poly) && polyDist(x, y, poly) >= m;
  const spot = m => { for (let k = 0; k < 40; k++) { const e = pickOf(rnd, edges), p = at(e, e.len * rnd(), -m - rnd() * 2.5); if (inside(...p, m)) return p; } return null; };
  // Chimney: plastered stack under a slab cap.
  const ch = spot(0.6);
  if (ch) {
    B.white.add(UNIT_BOX, vmat(ch[0], ch[1], z1 + 0.55, 0, 0.55, 1.1, 0.55));
    B.white.add(UNIT_BOX, vmat(ch[0], ch[1], z1 + 1.14, 0, 0.78, 0.08, 0.78));
    B.white.add(UNIT_BOX, vmat(ch[0], ch[1], z1 + 1.32, 0, 0.32, 0.28, 0.32));
    B.white.add(UNIT_BOX, vmat(ch[0], ch[1], z1 + 1.5, 0, 0.6, 0.07, 0.6));
  }
  // Solar water heater facing south: tilted panel and white tank.
  const sh = rnd() < 0.7 && spot(1.4);
  if (sh) {
    B.panel.add(UNIT_BOX, vmat(sh[0], sh[1], z1 + 0.75, 0, 1.9, 0.05, 1.1, -0.75));
    B.metal.add(UNIT_BOX, vmat(sh[0], sh[1] - 0.25, z1 + 0.4, 0, 1.8, 0.8, 0.06));
    B.frame.add(UNIT_CYL, vmat(sh[0], sh[1] + 0.45, z1 + 1.25, 0, 0.27, 1.8, 0.27, 0, Math.PI / 2));
  }
  // Pergola with a reed mat over part of the roof.
  const pe = rnd() < 0.55 && edges.filter(e => e.len >= 3.8).sort(() => rnd() - 0.5)
    .find(e => { const u = e.len / 2; return [[-1.5, -0.4], [1.5, -0.4], [-1.5, -3.0], [1.5, -3.0]].every(([du, w]) => inside(...at(e, u + du, w), 0.15)); });
  if (pe) {
    const u = pe.len / 2, top = z1 + 2.35;
    for (const du of [-1.4, 1.4]) for (const w of [-0.55, -2.85]) box(B.wood, pe, u + du, w, (z1 + top) / 2, 0.11, top - z1, 0.11);
    for (const w of [-0.55, -2.85]) box(B.wood, pe, u, w, top, 3.1, 0.12, 0.1);
    for (let k = -1.4; k <= 1.41; k += 0.7) box(B.wood, pe, u + k, -1.7, top + 0.1, 0.07, 0.07, 2.7);
    box(B.reed, pe, u, -1.7, top + 0.16, 3.2, 0.03, 2.75);
    for (const du of [-1.2, 1.2]) pot(...at(pe, u + du, -0.5), z1, 1.3);
  }
  // Bougainvillea climbing a facade and shrubs at its foot.
  for (let k = 0; k < 2; k++) {
    const e = pickOf(rnd, usable.length ? usable : edges), u = e.len * (0.15 + rnd() * 0.7);
    if (!isFree(e, u, 0)) continue;
    const gz = ground(e, u), isBoug = k === 0 || rnd() < 0.5;
    const n = isBoug ? 26 : 4;
    for (let j = 0; j < n; j++) {
      // Bougainvillea fans out up the wall, flattened against it.
      const t = j / n, spread = isBoug ? 0.5 + t * 1.8 : 2.4, [x, y] = at(e, u + (rnd() - 0.5) * spread, isBoug ? 0.18 + rnd() * 0.25 : 0.4 + rnd() * 0.4);
      const r = isBoug ? 0.2 + rnd() * 0.2 : 0.5 + rnd() * 0.35;
      const c = isBoug && rnd() < 0.62 ? pickOf(rnd, FLOWERS.bougainvillea) : pickOf(rnd, LEAF);
      B.plant.add(LUMP, vmat(x, y, gz + (isBoug ? 0.25 + t * 2.7 : r * 0.6), e.ang, r * 1.2, r * 0.85, isBoug ? r * 0.6 : r), vcol(c));
    }
  }
  const mats = {white: wallMat, frame: VM.frame, surround: VM.surround, glass: VM.glass, shutter, wood: VM.wood, metal: VM.metal,
    panel: VM.panel, reed: VM.reed, terracotta: VM.terracotta, plant: VM.plant};
  for (const k in B) {
    const geo = B[k].build(); if (!geo) continue;
    const m = new THREE.Mesh(geo, mats[k]); m.castShadow = k === 'white' || k === 'wood' || k === 'plant'; m.receiveShadow = true;
    group.add(m);
  }
  return group;
}
// Outward offset of a counter-clockwise polygon by d metres (mitred corners).
function offsetPoly(poly, d) {
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n];
    const n1 = norm2([p[1] - a[1], a[0] - p[0]]), n2 = norm2([b[1] - p[1], p[0] - b[0]]);
    const m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), k = d / Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
}
function norm2([x, y]) { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; }

// --- Dry-stone walls with a whitewashed coping ---
const WALL_CAP = vlam(0xf1ede3, {map: plasterTex});
// A wall runs along `pts`, mitred at its corners, each point with its own foot and top [z0, z1].
// `finish`: 'stippled', stones left bare in white joints under a flat cement top; 'dry', bare rubble; 'limed' (a whitewashed coping) otherwise.
function villageWall(pts, levels, userData, finish = 'limed', thick = .5) {
  const n = pts.length, dir = i => { const [a, b] = [pts[i], pts[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const pos = [], uv = [], sides = [], tops = [];
  let s = 0;
  // Ring of a wall point: foot and top on each side, `w` from the axis; corners sharper than 60 degrees stay cut.
  const across = (i, w) => {
    const p = dir(Math.max(0, i - 1)), q = dir(Math.min(n - 2, i)), m = [-(p[1] + q[1]), p[0] + q[0]], l = Math.max(1, m[0] ** 2 + m[1] ** 2);
    return [m[0] * 2 * w / l, m[1] * 2 * w / l];
  };
  const add = (x, y, z, u, v) => { pos.push(x, z, -y); uv.push(u, v); return pos.length / 3 - 1; };
  const strip = (list, a, b) => list.push(a[0], b[0], a[1], b[0], b[1], a[1]);
  const run = (w, lo, hi, list, cover) => {
    let last = null; s = 0;
    for (let i = 0; i < n; i++) {
      const [x, y] = pts[i], [ox, oy] = across(i, w), z0 = lo(i), z1 = hi(i);
      if (i) s += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
      const L = [x + ox, y + oy], R = [x - ox, y - oy];
      const ring = {left: [add(...L, z1, s, z1), add(...L, z0, s, z0)], right: [add(...R, z0, s, z0), add(...R, z1, s, z1)], top: [add(...R, z1, s, 0), add(...L, z1, s, 2 * w)]};
      if (last) { strip(list, last.left, ring.left); strip(list, last.right, ring.right); strip(cover, last.top, ring.top); }
      if (!i || i === n - 1) {
        const q = [[...L, z0, 0], [...R, z0, 2 * w], [...R, z1, 2 * w], [...L, z1, 0]].map(([a, b, z, u]) => add(a, b, z, u, z));
        list.push(...(i ? [q[0], q[2], q[1], q[0], q[3], q[2]] : [q[0], q[1], q[2], q[0], q[2], q[3]]));
      }
      last = ring;
    }
  };
  run(thick / 2, i => levels[i][0], i => levels[i][1], sides, tops);
  if (finish === 'limed') run(thick / 2 + .04, i => levels[i][1] - .02, i => levels[i][1] + .1, tops, tops);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([...sides, ...tops]); g.addGroup(0, sides.length, 0); g.addGroup(sides.length, tops.length, 1); g.computeVertexNormals();
  const m = new THREE.Mesh(g, [finish === 'stippled' ? VM.stippled : VM.stone, {stippled: VM.cement, dry: VM.stone}[finish] || WALL_CAP]);
  m.castShadow = m.receiveShadow = true; m.userData = userData;
  return m;
}

// Plank gate at the plot's south-west corner, ajar between the garden wall and the south wall.
const gate = (() => {
  const g = new THREE.Group(), w = 1.15, h = 1.35, [a, b] = [site.plot[14], site.plot[13]], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const plank = (x, y, l, t, d) => { const m = new THREE.Mesh(UNIT_BOX, VM.wood); m.position.set(x, y, d); m.scale.set(l, t, .035); m.castShadow = true; g.add(m); };
  for (let k = 0; k < 7; k++) plank((k + .5) * w / 7, h / 2 + .06, w / 7 - .012, h, 0);
  for (const y of [.3, 1.15]) plank(w / 2, y, w - .04, .1, .035);
  g.position.copy(V(a[0] + .22 * Math.cos(ang), a[1] + .22 * Math.sin(ang), site.lowZ - .2)); g.rotation.y = ang + 1.2;
  scene.add(g); return g;
})();

// --- Trees and shrubs planted from the satellite photo ---
// Template crowns are a few noisy lumps with baked shade, merged with a trunk.
function noisyLump(seed, r, sy, base = LUMP) {
  const g = base.clone(), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Displacement from the position itself, so shared corners stay welded.
    const k = Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7 + seed) * 43758.5;
    const dir = v.clone().normalize();
    v.multiplyScalar(r * (0.82 + 0.3 * (k - Math.floor(k)))); v.y *= sy;
    p.setXYZ(i, v.x, v.y, v.z);
    // Normals of the round lump, not of its facets: soft foliage shading.
    g.attributes.normal.setXYZ(i, dir.x, dir.y / Math.max(0.5, sy) , dir.z);
  }
  g.normalizeNormals();
  return g;
}
// Sprays of foliage, white on clear: broad leaves on the left half, pine needles on the right.
const leafTex = canvasTex(512, (g, n) => {
  const r = seeded('sprays'), h = n / 2;
  for (const needle of [false, true]) for (const row of [0, 1]) {
    const cx = (needle ? 1.5 : .5) * h, cy = (row + .5) * h;
    for (let k = 0; k < (needle ? 420 : 210); k++) {
      const a = r() * 6.283, d = Math.pow(r(), .6) * h * .43, l = 135 + r() * 120, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      g.save(); g.translate(x, y); g.rotate(a + (r() - .5) * 1.8);
      g.fillStyle = `rgb(${l},${l},${l * .92})`;
      g.beginPath(); g.ellipse(0, 0, needle ? h * .05 : h * .042, needle ? 1.5 : h * .017, 0, 0, 7); g.fill();
      g.restore();
    }
  }
});
leafTex.wrapS = leafTex.wrapT = THREE.ClampToEdgeWrapping;
VM.leaf = new THREE.MeshLambertMaterial({vertexColors: true, map: leafTex, alphaTest: .4, side: THREE.DoubleSide});
// A spray is lit by the crown's own round normal, whichever side is seen; light through the leaves lifts their shade.
// In the walk, foliage nearer than `treeClear` metres dissolves, so that no branch hides the walker.
const treeClear = {value: 0};
function clearNear(sh) {
  sh.uniforms.uClear = treeClear;
  sh.fragmentShader = 'uniform float uClear;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  if (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) > smoothstep(uClear - 0.6, uClear, 1.0 / gl_FragCoord.w)) discard;`);
}
VM.plant.onBeforeCompile = clearNear;
VM.leaf.onBeforeCompile = sh => {
  clearNear(sh);
  sh.fragmentShader = sh.fragmentShader.replace(/\( gl_FrontFacing \)/g, '( true )').replace(/\? vIndirectFront/g, '? 1.7 * vIndirectFront');
};
// Bark keeps its own colour: a tree's tint is for its foliage.
VM.bark = new THREE.MeshLambertMaterial({vertexColors: true});
VM.bark.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', 'vColor = color;'); };
const TREE_MATS = [VM.bark, VM.plant, VM.leaf];
// Three groups: trunk (VM.bark), shaded heart of the crown (VM.plant), sprays of foliage around it (VM.leaf).
function treeTemplate(spec) {
  const b = new GeoBucket(), rnd = seeded(spec.name);
  const trunk = new THREE.CylinderGeometry(spec.trunk[0] * 0.6, spec.trunk[0], spec.trunk[1], 6, 1, true);
  b.add(trunk, vmat(0, 0, spec.trunk[1] / 2, 0, 1, 1, 1, spec.lean, 0), vcol(spec.bark).multiplyScalar(.5));
  const trunkEnd = b.i.length;
  const mean = spec.leaf.reduce((c, h) => c.add(vcol(h)), new THREE.Color(0, 0, 0)).multiplyScalar(1 / spec.leaf.length);
  spec.lumps.forEach(([x, y, z, r, sy]) => {
    b.add(noisyLump(rnd() * 100, r * (spec.core || .8), sy, LUMP), vmat(x, y, z, rnd() * 6, 1, 1, 1), mean.clone().multiplyScalar(.5));
  });
  const split = b.i.length, zs = spec.lumps.map(l => [l[2] - l[3] * l[4], l[2] + l[3] * l[4]]);
  const z0 = Math.min(...zs.map(q => q[0])), z1 = Math.max(...zs.map(q => q[1]));
  const n = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), out = new THREE.Color();
  spec.lumps.forEach(([x, y, z, r, sy]) => {
    const count = Math.round(16 + 13 * r * r * (.5 + .5 * Math.min(1.4, sy)));
    for (let k = 0; k < count; k++) {
      // Even spread over the crown, sparser underneath.
      const t = 1 - 1.75 * (k + .5) / count, a = k * 2.39996 + rnd() * .6, f = Math.sqrt(Math.max(0, 1 - t * t)), d = .78 + rnd() * .3;
      n.set(Math.cos(a) * f, t, Math.sin(a) * f);
      const c = V(x, y, z).add(new THREE.Vector3(n.x * r * d, n.y * r * sy * d, n.z * r * d)), size = (.34 + .2 * rnd()) * Math.min(1.5, .55 + .4 * r);
      n.y = n.y / Math.max(.5, sy) + .25; n.normalize();
      // The spray leans off the crown's surface so its edge breaks the outline.
      u.set(rnd() - .5, rnd() - .5, rnd() - .5).cross(n).normalize(); w.copy(n).cross(u).lerp(n, .35 + .4 * rnd()).normalize();
      const col = rnd() * .5, v = rnd() < .5 ? 0 : .5, u0 = spec.needles ? .5 : 0;
      // Darker under the crown, lighter on top, each spray its own shade.
      out.copy(vcol(pickOf(rnd, spec.leaf))).multiplyScalar((.62 + .55 * (c.y - z0) / (z1 - z0)) * (.95 + col));
      const at = b.count;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        b.p.push(c.x + (u.x * i + w.x * j) * size, c.y + (u.y * i + w.y * j) * size, c.z + (u.z * i + w.z * j) * size);
        b.n.push(n.x, n.y, n.z); b.uv.push(u0 + (i + 1) / 4, v + (j + 1) / 4); b.c.push(out.r, out.g, out.b);
      }
      b.i.push(at, at + 1, at + 2, at, at + 2, at + 3); b.count += 4;
    }
  });
  const g = b.build();
  g.addGroup(0, trunkEnd, 0); g.addGroup(trunkEnd, split - trunkEnd, 1); g.addGroup(split, b.i.length - split, 2);
  g.userData.leaf = mean;
  return g;
}
const TREE_SPECS = {
  pine: {name: 'pine', needles: true, bark: 0x5a4636, trunk: [0.22, 5.6], lean: 0.06, leaf: [0x2c4522, 0x34502a, 0x263d1e],
    lumps: [[0, 0, 3.9, 2.5, 0.8], [0.9, 0.6, 5.1, 1.7, 0.75], [-0.8, -0.5, 3.0, 1.9, 0.85]]},
  olive: {name: 'olive', bark: 0x6b5d4b, trunk: [0.2, 2.0], lean: 0.18, leaf: [0x5a6840, 0x65734a, 0x515f3a],
    lumps: [[0, 0, 2.3, 1.7, 0.95], [0.9, 0.4, 2.0, 1.2, 1.0], [-0.7, -0.6, 2.9, 1.1, 0.9]]},
  tamarisk: {name: 'tamarisk', bark: 0x5e5145, trunk: [0.2, 2.8], lean: 0.12, leaf: [0x66785a, 0x5b6d50, 0x71826a],
    lumps: [[0, 0, 3.0, 2.3, 0.95], [1.1, 0.3, 2.5, 1.5, 1.1], [-1.0, -0.4, 2.7, 1.4, 1.1]]},
  cypress: {name: 'cypress', needles: true, bark: 0x4a3c30, trunk: [0.15, 1.2], lean: 0, leaf: [0x22381f, 0x1e331c],
    lumps: [[0, 0, 2.6, 0.85, 2.0], [0, 0, 4.9, 0.6, 2.2], [0, 0, 6.6, 0.32, 2.4]]},
  fig: {name: 'fig', bark: 0x8a8174, trunk: [0.16, 1.5], lean: 0.1, leaf: [0x4a7426, 0x54802e],
    lumps: [[0, 0, 2.0, 1.6, 0.9], [1.0, 0.3, 1.7, 1.2, 0.95], [-0.9, 0.2, 1.8, 1.1, 0.95]]},
  // Light crown for the hundreds of trees around the bay.
  bay: {name: 'bay', bark: 0x5e5145, trunk: [0.14, 1.2], lean: 0.1, leaf: [0x56663c, 0x616f47, 0x4c5a36], core: .6, lumps: [[0, 0, 1.7, 1.15, 0.95], [0.7, 0.4, 1.4, 0.8, 1]]},
  shrub: {name: 'shrub', bark: 0x5a4a3a, trunk: [0.05, 0.3], lean: 0, leaf: [0x4a6230, 0x56693a, 0x445c2c],
    lumps: [[0, 0, 0.45, 0.8, 0.65], [0.5, 0.2, 0.35, 0.55, 0.7]]},
};
// Foliage as the drone photos show it, lighter or darker with the satellite's own brightness.
const photoLeaf = lum => { const k = Math.max(.75, Math.min(1.25, lum / 72)); return [80 * k, 78 * k, 34 * k]; };
const vegGroup = new THREE.Group(); scene.add(vegGroup);
const veg = {items: [], meshes: {}, key: ''};
// Plot centre; trees fade out towards the edge of the sharp satellite layer.
const VEG_RADIUS = 165, WHITE_TINT = new THREE.Color(1, 1, 1);
function plantVegetation(img) {
  const L = SAT[0], [[a, b, c], [d, e, f]] = L.affine, [W, H] = L.size;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0);
  let data;
  try { data = ctx.getImageData(0, 0, W, H).data; } catch (err) { return; }
  // Mean colour and contrast of a 9 x 9 pixel window (about 2 m on the ground).
  function sample(x, y) {
    const u = Math.round(a * x + b * y + c), v = Math.round(d * x + e * y + f);
    if (u < 5 || v < 5 || u >= W - 5 || v >= H - 5) return null;
    let r = 0, g = 0, bl = 0, s2 = 0;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) {
      const k = 4 * ((v + j) * W + u + i), R = data[k], G = data[k + 1], Bv = data[k + 2];
      r += R; g += G; bl += Bv; s2 += (R + G + Bv) * (R + G + Bv);
    }
    r /= 81; g /= 81; bl /= 81;
    const lum = r + g + bl;
    return {r, g, b: bl, lum, sd: Math.sqrt(Math.max(0, s2 / 81 - lum * lum))};
  }
  const houses = [...shapes.values()].filter(s => s.type === 'house' && s.pts.length >= 3).map(s => s.pts);
  const walls = [...shapes.values()].filter(s => s.type === 'wall').map(s => s.pts);
  const plotBig = site.plot;
  const rnd = seeded('village-trees'), cand = [];
  for (let y = -150; y <= 180; y += 2.5) for (let x = -170; x <= 170; x += 2.5) {
    const px = x + (rnd() - 0.5) * 2, py = y + (rnd() - 0.5) * 2, r0 = Math.hypot(px - CX, py - CY);
    // Where the drone photos show the ground, the trees are the ones they show (trees.js).
    if (inPoly([px, py], PHOTO_GROUND)) continue;
    if (r0 > VEG_RADIUS || rnd() < Math.max(0, (r0 - 110) / (VEG_RADIUS - 110)) * 0.8) continue;
    const gz = hRaw(px, py); if (gz < 0.6) continue;
    const s = sample(px, py); if (!s) continue;
    // Shallow water is green too, but bluer than any leaf.
    if (s.b > .9 * s.g) continue;
    const exg = 2 * s.g - s.r - s.b;
    const tree = s.sd > 20 && s.lum < 250 && exg > 14 && s.g > s.r;
    const shrub = !tree && exg > 10 && s.sd > 10 && s.lum < 420 && r0 < 120;
    if (!tree && !shrub) continue;
    if (inPoly([px, py], plotBig) || polyDist(px, py, plotBig) < 2.5) continue;
    if (houses.some(h => inPoly([px, py], h) || polyDist(px, py, h) < 1.6)) continue;
    if (walls.some(w => w.slice(1).some((q, i) => segDist(px, py, w[i], q) < 1.2))) continue;
    let kind = shrub ? 'shrub' : gz < 3.2 ? 'tamarisk' : s.lum < 262 ? 'pine' : 'olive';
    const pick = rnd();
    if (kind === 'olive' && pick < 0.03) kind = 'cypress'; else if (kind === 'olive' && pick < 0.12) kind = 'fig';
    cand.push({x: px, y: py, z: gz, kind, order: rnd(), rgb: photoLeaf(s.lum / 3)});
  }
  // Spacing by species: a grid hash keeps the nearest-neighbour test cheap.
  const gap = {pine: 5.2, olive: 4.4, tamarisk: 4.6, cypress: 2.6, fig: 4.2, shrub: 3.2}, cell = 6, grid = new Map(), keep = [];
  const hk = (i, j) => i * 10007 + j;
  cand.sort((p, q) => p.order - q.order);
  for (const t of cand) {
    const i = Math.floor(t.x / cell), j = Math.floor(t.y / cell);
    let ok = true;
    for (let di = -1; di <= 1 && ok; di++) for (let dj = -1; dj <= 1 && ok; dj++)
      for (const o of grid.get(hk(i + di, j + dj)) || []) if (Math.hypot(o.x - t.x, o.y - t.y) < Math.max(gap[t.kind], gap[o.kind])) { ok = false; break; }
    if (!ok) continue;
    keep.push(t); const k = hk(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t);
  }
  // Prickly pears along the traced walls.
  const pr = seeded('prickly');
  for (const w of walls) for (let i = 0; i < w.length - 1; i++) {
    const [ax, ay] = w[i], [bx, by] = w[i + 1], len = Math.hypot(bx - ax, by - ay);
    for (let t = 2; t < len - 1; t += 7 + pr() * 6) {
      const side = pr() < 0.5 ? -1 : 1, x = ax + (bx - ax) * t / len + side * (by - ay) / len * 0.9, y = ay + (by - ay) * t / len - side * (bx - ax) / len * 0.9;
      if (inPoly([x, y], PHOTO_GROUND) || inPoly([x, y], site.plot) || houses.some(h => inPoly([x, y], h))) continue;
      keep.push({x, y, z: hRaw(x, y), kind: 'prickly', order: pr()});
    }
  }
  veg.items = keep.map(t => {
    const r = seeded(t.x.toFixed(1) + t.y.toFixed(1)), sc = t.kind === 'shrub' ? 0.7 + r() * 0.7 : 0.78 + r() * 0.45;
    return Object.assign(t, {m: vmat(t.x, t.y, t.z - 0.3, r() * 6.3, sc, sc * (0.9 + r() * 0.2), sc),
      tint: WHITE_TINT, near: Math.hypot(t.x - CX, t.y - CY) < 45});
  });
  const geos = Object.fromEntries(Object.entries(TREE_SPECS).map(([k, sp]) => [k, treeTemplate(sp)]));
  geos.prickly = pricklyTemplate();
  for (const t of veg.items) if (geos[t.kind].userData.leaf) t.tint = treeTint(t, geos[t.kind].userData.leaf);
  for (const k in geos) for (const near of [true, false]) {
    const n = veg.items.filter(t => t.kind === k && t.near === near).length; if (!n) continue;
    const m = new THREE.InstancedMesh(geos[k], k === 'prickly' ? VM.plant : TREE_MATS, n);
    // Only trees close to the plot cast shadows (the sun's shadow box is about 70 m wide).
    m.castShadow = near; m.receiveShadow = true; m.frustumCulled = false;
    // Instance colours exist before the first draw so the shader is built with them.
    for (let i = 0; i < n; i++) m.setColorAt(i, WHITE_TINT);
    m.count = 0;
    m.userData = {kind: 'tree'};
    vegGroup.add(m); veg.meshes[k + (near ? ':near' : ':far')] = m;
  }
  veg.key = ''; updateVillage();
}
function pricklyTemplate() {
  const b = new GeoBucket(), r = seeded('opuntia'), pad = new THREE.SphereGeometry(1, 8, 6);
  const pads = [[0, 0, 0.45, 0, 0], [0.25, 0.1, 1.0, 0.4, 0.3], [-0.3, 0, 0.95, -0.5, 0.1], [0.05, 0.2, 1.45, 0.2, -0.3], [0.5, 0.1, 1.5, 0.8, 0.2], [-0.45, -0.1, 1.5, -0.7, 0.4]];
  for (const [x, y, z, rz, ry] of pads) b.add(pad, vmat(x, y, z, ry, 0.3, 0.42, 0.07, 0, rz), vcol(r() < 0.5 ? 0x6f8a4a : 0x7a9455));
  b.add(pad, vmat(0.08, 0.2, 1.78, 0, 0.06, 0.06, 0.06), vcol(0xd65a3a));
  return b.build();
}
// Shows the trees that no measured surface already shows (the drone mesh carries its own).
function updateVillage() {
  const edit = typeof editMode !== 'undefined' && editMode;
  vegGroup.visible = !edit;
  if (edit || !veg.items.length || typeof groundMode !== 'function') return;
  const mode = groundMode(), key = `${mode}|${!!coverage.drone}`;
  if (key === veg.key) return;
  veg.key = key;
  const counts = {};
  for (const t of veg.items) {
    if (mode !== 'sat' && [[0, 0], [2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]].some(([dx, dy]) => groundCoverage(t.x + dx, t.y + dy))) continue;
    // Surveyed trees (trees.js) stand in for the satellite guesses around them.
    if (TREES.some(q => Math.hypot(q.x - t.x, q.y - t.y) < q.r + 1.5)) continue;
    const id = t.kind + (t.near ? ':near' : ':far'), m = veg.meshes[id], i = counts[id] || 0;
    m.setMatrixAt(i, t.m); m.setColorAt(i, t.tint); counts[id] = i + 1;
  }
  for (const id in veg.meshes) {
    const m = veg.meshes[id]; m.count = counts[id] || 0;
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}
(function loadVegetation() {
  const img = new Image();
  // Planting needs the traced shapes (editor.js) and the crown colours (trees.js), loaded after this script.
  const plant = () => plantVegetation(img);
  img.onload = () => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', plant) : plant();
  img.src = SAT[0].file;
})();

// --- Drone mesh cut around traced houses ---
// The drone surface smears house walls into stretched skirts. Inside each closed
// volume every triangle goes; in the open parts of a described house (courts,
// pergolas) and within 2.5 m outside, steep ones and those above the ground go
// too. The modelled house stands in their place.
const droneFoot = new Map(); // shape id -> lowest drone ground around the house
let droneCutKey = '';
function cutDroneHouses() {
  if (typeof droneFull === 'undefined') return;
  const houses = [...shapes.entries()].filter(([, s]) => s.type === 'house' && s.pts.length >= 3);
  const meshes = [];
  droneFull.children.forEach(m => { if (m.userData.kind === 'drone') meshes.push(m); });
  const key = JSON.stringify([houses.map(([id, s]) => [id, s.pts]), meshes.length]);
  if (key === droneCutKey) return;
  droneCutKey = key; droneFoot.clear();
  const H = houses.map(([id, s]) => {
    const xs = s.pts.map(p => p[0]), ys = s.pts.map(p => p[1]);
    return {id, poly: s.pts, solids: typeof nbSolids === 'function' ? nbSolids(id, s) : null, base: Math.min(...s.pts.map(([x, y]) => hRaw(x, y))),
      x0: Math.min(...xs) - 2.5, x1: Math.max(...xs) + 2.5, y0: Math.min(...ys) - 2.5, y1: Math.max(...ys) + 2.5, foot: Infinity};
  });
  for (const m of meshes) {
    const g = m.geometry;
    if (!m.userData.fullIndex) m.userData.fullIndex = g.index;
    const idx = m.userData.fullIndex.array, p = g.attributes.position.array, keep = [];
    for (let t = 0; t < idx.length; t += 3) {
      const a = 3 * idx[t], b = 3 * idx[t + 1], c = 3 * idx[t + 2];
      const x = (p[a] + p[b] + p[c]) / 3, y = -(p[a + 2] + p[b + 2] + p[c + 2]) / 3, z = (p[a + 1] + p[b + 1] + p[c + 1]) / 3;
      let drop = false;
      for (const h of H) {
        if (x < h.x0 || x > h.x1 || y < h.y0 || y > h.y1) continue;
        const inside = inPoly([x, y], h.poly);
        if (inside && (!h.solids || h.solids.some(q => inPoly([x, y], q)))) { drop = true; break; }
        if (!inside && polyDist(x, y, h.poly) > 2.5) continue;
        // Upward normal component of the triangle (three Y is up).
        const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
        const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const up = Math.abs(ny) / (Math.hypot(nx, ny, nz) || 1);
        if (up < 0.55 || z > h.base + (inside ? 1.0 : 1.8)) { drop = true; break; }
        if (!inside) h.foot = Math.min(h.foot, z);
      }
      if (!drop) keep.push(idx[t], idx[t + 1], idx[t + 2]);
    }
    g.setIndex(keep);
  }
  H.forEach(h => { if (isFinite(h.foot)) droneFoot.set(h.id, h.foot); });
}
