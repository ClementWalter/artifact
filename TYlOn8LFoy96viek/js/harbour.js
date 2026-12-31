// Bay as the drone photos show it (data/harbour.json, tools/photo_harbour.py):
// caïques and motor boats moored, anchored or hauled up, the jetties, the parked cars.
const harbour = new THREE.Group(); harbour.name = 'harbour'; scene.add(harbour);
const hbMat = new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide});

// Seeded noise keeps the same boats and trees between visits.
function hbRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Merge parts [geometry, colour, matrix] into one non-indexed geometry with vertex colours.
// A part whose geometry already carries colours keeps them.
function hbMerge(parts) {
  const gs = parts.map(([g, c, m]) => {
    const q = g.index ? g.toNonIndexed() : g.clone();
    if (!q.attributes.normal) q.computeVertexNormals();
    if (m) q.applyMatrix4(m);
    return [q, new THREE.Color(c).convertSRGBToLinear()];
  });
  const n = gs.reduce((t, [q]) => t + q.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  gs.forEach(([q, c]) => {
    const k = q.attributes.position.count, cc = q.attributes.color;
    pos.set(q.attributes.position.array, o * 3); nor.set(q.attributes.normal.array, o * 3);
    for (let i = 0; i < k; i++) {
      col[3 * (o + i)] = cc ? cc.getX(i) : c.r; col[3 * (o + i) + 1] = cc ? cc.getY(i) : c.g; col[3 * (o + i) + 2] = cc ? cc.getZ(i) : c.b;
    }
    o += k;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}
// Matrix from position (three axes), Euler angles and scale.
function hbM(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YZX')), new THREE.Vector3(sx, sy, sz));
}
const hbBox = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const hbCyl = (r0, r1, h, n = 8) => new THREE.CylinderGeometry(r0, r1, h, n);

// Hull in boat axes (three units): +x forward, +y up from the waterline, +z starboard.
// rings: [v, colour] from keel (0) to gunwale (1); a repeated v makes a crisp colour seam.
function hbHull(s) {
  const N = 32, R = s.rings.length, L = s.L, pos = [], col = [], idx = [];
  const half = u => {
    if (s.transom) {
      return s.B / 2 * (u < 0.55 ? s.transom + (1 - s.transom) * Math.pow(Math.sin(Math.PI / 2 * u / 0.55), 0.5)
        : Math.pow(Math.cos(Math.PI / 2 * (u - 0.55) / 0.45), 0.75));
    }
    // Double-ended caïque: fuller aft, fine entry forward.
    const w = u < 0.45 ? u / 0.45 * 0.5 : 0.5 + (u - 0.45) / 0.55 * 0.5;
    return s.B / 2 * Math.pow(Math.sin(Math.PI * w), 0.6);
  };
  const keel = u => {
    const bow = Math.pow(Math.max(0, (u - 0.72) / 0.28), 1.6);
    const aft = s.transom ? 0.35 * Math.max(0, (0.1 - u) / 0.1) : Math.pow(Math.max(0, (0.22 - u) / 0.22), 1.6);
    return -s.T * (1 - Math.min(1, bow + aft));
  };
  const sheer = u => s.D + s.bow * Math.pow(Math.max(0, (u - 0.55) / 0.45), 2) + s.stern * Math.pow(Math.max(0, (0.45 - u) / 0.45), 2);
  const at = (u, v) => {
    const b = half(u), zk = keel(u), zs = sheer(u);
    return [(u - 0.5) * L, zk + (zs - zk) * (1 - Math.cos(v * Math.PI / 2)), b * Math.pow(Math.sin(v * Math.PI / 2), 0.8)];
  };
  [1, -1].forEach(side => {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) for (let r = 0; r < R; r++) {
      const [x, y, z] = at(i / N, s.rings[r][0]), c = new THREE.Color(s.rings[r][1]).convertSRGBToLinear();
      pos.push(x, y, side * z); col.push(c.r, c.g, c.b);
    }
    for (let i = 0; i < N; i++) for (let r = 0; r < R - 1; r++) {
      if (s.rings[r][0] === s.rings[r + 1][0]) continue;
      const a = base + i * R + r, b = a + R, c = a + 1, d = b + 1;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const parts = [[g, 0xffffff]];
  // Gunwale rail and, for decked boats, the deck; open boats get a floor.
  const strip = (inner, dy, colour, u0 = 0, u1 = 1) => {
    const p = [], ix = [];
    for (let i = 0; i <= N; i++) {
      const u = u0 + (u1 - u0) * i / N, x = (u - 0.5) * L, b = half(u), y = sheer(u) + dy;
      p.push(x, y, b, x, y, Math.max(0, b - inner), x, y, -Math.max(0, b - inner), x, y, -b);
    }
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) {
      if (inner < 10 && k === 1) continue;
      const a = 4 * i + k, b = a + 4;
      ix.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setIndex(ix); q.computeVertexNormals();
    parts.push([q, colour]);
  };
  strip(0.1, 0.03, s.rail);
  if (s.deck) strip(99, -0.04, s.deck, s.deckFrom || 0, 1);
  if (s.floor !== undefined) {
    const p = [], ix = [];
    for (let i = 0; i <= N; i++) {
      const u = 0.06 + 0.88 * i / N, b = half(u) * 0.93;
      p.push((u - 0.5) * L, s.floor, b, (u - 0.5) * L, s.floor, -b);
    }
    for (let i = 0; i < N; i++) { const a = 2 * i; ix.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setIndex(ix); q.computeVertexNormals();
    parts.push([q, s.floorColour || 0x9c7b58]);
  }
  if (s.transom) {
    // Flat transom closing the stern.
    const p = [], ix = [], [x0] = at(0, 0);
    for (let r = 0; r <= 12; r++) { const [, y, z] = at(0, r / 12); p.push(x0, y, z, x0, y, -z); }
    for (let r = 0; r < 12; r++) { const a = 2 * r; ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setIndex(ix); q.computeVertexNormals();
    parts.push([q, s.hull]);
  }
  return {parts, sheer, half, L};
}

// Boat kinds. Colourways follow the Dodecanese fishing boats: white hulls with a blue,
// red or green top strake, some blue or turquoise hulls.
const HB_WHITE = 0xf3f1ea, HB_BOTTOM = 0x5a2e26, HB_WOOD = 0x8a6747, HB_DARK = 0x1d262d;
const hbRings = (hull, band, stripe, bandFrom = 0.86) => [[0, HB_BOTTOM], [0.32, HB_BOTTOM], [0.32, hull], [0.6, hull],
  [bandFrom - 0.05, hull], [bandFrom - 0.05, stripe], [bandFrom, stripe], [bandFrom, band], [1, band]];
const HB_KINDS = {
  // Traditional caïque, about 9 m: wheelhouse aft, mast forward, raised stem.
  kaiki(c) {
    const h = hbHull({L: 9, B: 3, D: 0.95, T: 0.9, bow: 0.65, stern: 0.35, rings: hbRings(c.hull, c.band, c.stripe, 0.84),
      rail: c.rail, floor: 0.6, floorColour: c.floor, deck: c.floor, deckFrom: 0.62, hull: c.hull});
    const p = h.parts, top = h.sheer(1);
    p.push([hbBox(1.7, 1.55, 1.6), HB_WHITE, hbM(-2.0, 1.12, 0)]);
    p.push([hbBox(1.72, 0.34, 1.62), HB_DARK, hbM(-2.0, 1.5, 0)]);
    p.push([hbBox(2.1, 0.1, 2.0), c.band, hbM(-2.05, 1.95, 0)]);
    p.push([hbCyl(0.05, 0.07, 4.6), HB_WOOD, hbM(1.6, 2.6, 0)]);
    p.push([hbCyl(0.04, 0.04, 3.2), HB_WOOD, hbM(0.1, 1.85, 0, 0, 0, Math.PI / 2 - 0.12)]);
    p.push([hbBox(0.16, 0.75, 0.16), c.rail, hbM(4.45, top + 0.2, 0, 0, 0, -0.25)]);
    p.push([new THREE.SphereGeometry(0.55, 10, 6), c.net, hbM(-3.3, 0.55, 0, 0, 0, 0, 1.1, 0.45, 1)]);
    return p;
  },
  // Open boat, about 5.5 m, outboard motor and two thwarts.
  small(c) {
    const h = hbHull({L: 5.4, B: 1.95, D: 0.55, T: 0.35, bow: 0.3, stern: 0.18, rings: hbRings(c.hull, c.band, c.stripe, 0.8),
      rail: c.rail, floor: 0.3, floorColour: c.floor, hull: c.hull});
    const p = h.parts;
    [-0.7, 0.9].forEach(x => p.push([hbBox(0.26, 0.06, h.half(0.5 + x / 5.4) * 1.9), HB_WOOD, hbM(x, 0.48, 0)]));
    p.push([hbBox(0.32, 0.45, 0.3), 0x2a2d31, hbM(-2.55, 0.85, 0.35)]);
    p.push([hbBox(0.08, 0.6, 0.08), 0x2a2d31, hbM(-2.6, 0.4, 0.35)]);
    return p;
  },
  // Open motor boat, about 7 m, centre console.
  speed(c) {
    const h = hbHull({L: 7, B: 2.5, D: 0.8, T: 0.45, bow: 0.28, stern: 0, transom: 0.82, rings: hbRings(c.hull, c.band, c.stripe, 0.9),
      rail: 0xc9ccce, floor: 0.32, floorColour: 0xe6e1d6, deck: HB_WHITE, deckFrom: 0.68, hull: c.hull});
    const p = h.parts;
    p.push([hbBox(0.8, 0.85, 0.75), HB_WHITE, hbM(0.2, 0.75, 0)]);
    p.push([hbBox(0.06, 0.38, 0.85), 0x31424f, hbM(0.62, 1.3, 0, 0, 0, -0.5)]);
    p.push([hbBox(1.2, 0.45, 1.8), 0xe9e4d9, hbM(-1.9, 0.55, 0)]);
    p.push([hbBox(0.45, 0.75, 0.45), HB_WHITE, hbM(-3.65, 0.95, 0)]);
    return p;
  },
  // Motor cruiser, about 11.5 m: cabin and flybridge.
  cruiser(c) {
    const h = hbHull({L: 11.5, B: 3.7, D: 1.35, T: 0.8, bow: 0.4, stern: 0, transom: 0.9, rings: hbRings(c.hull, c.band, c.stripe, 0.88),
      rail: 0xc9ccce, deck: 0xe9e3d6, hull: c.hull});
    const p = h.parts;
    p.push([hbBox(5.2, 1.15, 3.0), HB_WHITE, hbM(-0.8, 1.9, 0)]);
    p.push([hbBox(5.24, 0.4, 3.04), 0x24303a, hbM(-0.8, 2.0, 0)]);
    p.push([hbBox(1.2, 0.9, 2.9), HB_WHITE, hbM(2.1, 1.7, 0, 0, 0, 0.55)]);
    p.push([hbBox(3.0, 0.9, 2.6), HB_WHITE, hbM(-1.4, 2.9, 0)]);
    p.push([hbBox(3.2, 0.06, 2.8), 0x2f3b45, hbM(-1.5, 3.55, 0)]);
    return p;
  },
};
const HB_COLOURS = {
  blue: {floor: 0x2f86c6, hull: HB_WHITE, band: 0x2f86c6, stripe: 0xc33b2b, rail: 0x2d6fb2, net: 0xd98c3a},
  red: {hull: HB_WHITE, band: 0xb73328, stripe: 0xe6b846, rail: 0x7a5236, net: 0x3f7fa8},
  green: {hull: HB_WHITE, band: 0x2f8a68, stripe: 0xd9a441, rail: 0x6c4a30, net: 0xd06b3a},
  azure: {floor: 0x1f6fbe, hull: 0x2a78c4, band: HB_WHITE, stripe: 0xc33b2b, rail: HB_WHITE, net: 0xe0b04a},
  sky: {floor: 0x2f9ccc, hull: 0x4fb2dd, band: HB_WHITE, stripe: 0x2d6fb2, rail: 0x2d6fb2, net: 0xd98c3a},
  white: {floor: 0xd9d6cc, hull: HB_WHITE, band: 0xe4e2dc, stripe: HB_WHITE, rail: 0xd8d6d0, net: 0},
  grey: {floor: 0x59636b, hull: 0xd5d5d1, band: 0xc4c4bf, stripe: 0x7d8a94, rail: 0x9aa0a4, net: 0},
  navy: {hull: HB_WHITE, band: 0x22384f, stripe: 0x22384f, rail: 0xc9ccce, net: 0},
};

// Jetties of data/harbour.json: the concrete one, the plank one on the north beach and the two arms of the north one.
const hbJetty = id => HARBOUR.jetties.find(j => j.id === id);
const HB_JETTY = hbJetty('main'), HB_WOODEN = hbJetty('wooden'), HB_NORTH = [hbJetty('north'), hbJetty('northHead')];
// Point at distance t along a jetty from its beach end, offset to the right of the jetty
// walked seaward (+ is the north side, the jetties run west-south-west).
function hbAlong(j, t, off) {
  const dx = j.b[0] - j.a[0], dy = j.b[1] - j.a[1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
  return {x: j.a[0] + ux * t + uy * off, y: j.a[1] + uy * t - ux * off, dir: Math.atan2(uy, ux), len: l};
}
const hbDeg = d => d * Math.PI / 180;

// Boats of the drone photos: kind, colourway, scale, local position, heading (radians, 0 = east,
// counter-clockwise) and whether it floats or lies on the sand.
const HB_LENGTH = {kaiki: 9, small: 5.4, speed: 7, cruiser: 11.5};
function hbBoats() {
  return HARBOUR.boats.map(b => ({kind: b.kind, c: b.c, s: b.l / HB_LENGTH[b.kind], x: b.x, y: b.y, h: b.h, float: b.float}));
}

// Ground height under a prop: the drone surface where it shows (low percentile of its
// vertices nearby, so tree crowns do not lift the prop), else the draped satellite relief.
function hbGround(x, y) {
  const cov = typeof groundCoverage === 'function' ? groundCoverage(x, y) : null;
  if (cov === 'drone') {
    const m = droneFull.children.find(o => o.isMesh);
    if (m) {
      const p = m.geometry.attributes.position.array, zs = [];
      for (let i = 0; i < p.length; i += 3) {
        const dx = p[i] - x, dy = -p[i + 2] - y;
        if (dx * dx + dy * dy < 1.0) zs.push(p[i + 1]);
      }
      if (zs.length) { zs.sort((a, b) => a - b); return zs[Math.floor(zs.length * 0.2)]; }
    }
  }
  return hAt(x, y) + groundLayers[0].position.y;
}

// Instanced props: one InstancedMesh per template, items {x, y, yaw, s, z?} seated on the ground.
const hbSets = [];
function hbInstanced(geom, items, opts = {}) {
  const m = new THREE.InstancedMesh(geom, hbMat, items.length);
  m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  m.userData = {kind: 'harbour', items, ground: opts.ground !== false};
  harbour.add(m); hbSets.push(m);
  return m;
}
const hbTmp = new THREE.Object3D();
function hbSeat(m) {
  m.userData.items.forEach((it, i) => {
    const z = it.float ? Math.max(0, hbGround(it.x, it.y) - 0.05) : hbGround(it.x, it.y) + (it.dz || 0);
    hbTmp.position.copy(V(it.x, it.y, z));
    hbTmp.rotation.set(it.roll || 0, it.yaw, it.pitch || 0, 'YZX');
    hbTmp.scale.setScalar(it.s || 1);
    hbTmp.updateMatrix(); m.setMatrixAt(i, hbTmp.matrix);
    it.z = z;
  });
  m.instanceMatrix.needsUpdate = true;
}

// Boats grouped by kind and colourway, one draw call each.
const hbBoatMeshes = [];
(function buildBoats() {
  const groups = new Map(), rnd = hbRand(11);
  hbBoats().forEach(b => {
    const k = b.kind + ':' + b.c;
    if (!groups.has(k)) groups.set(k, []);
    // Hauled-up boats lie on the keel, heeled over.
    const T = {kaiki: 0.9, small: 0.35, speed: 0.45, cruiser: 0.8}[b.kind];
    groups.get(k).push(Object.assign(b, {yaw: b.h, dz: b.float ? 0 : T * 0.85, roll: b.float ? 0 : 0.14,
      phase: rnd() * Math.PI * 2, period: 3.2 + rnd() * 2.2, amp: b.kind === 'small' ? 1.4 : b.kind === 'cruiser' ? 0.5 : 1}));
  });
  groups.forEach((items, k) => {
    const [kind, c] = k.split(':');
    const m = hbInstanced(hbMerge(HB_KINDS[kind](HB_COLOURS[c])), items);
    m.userData.boats = true; hbBoatMeshes.push(m);
  });
})();

// Gentle swell: heave, roll and pitch, each boat on its own phase.
function hbBob(t) {
  hbBoatMeshes.forEach(m => {
    let moved = false;
    m.userData.items.forEach((it, i) => {
      if (!it.float) return;
      const w = 2 * Math.PI / it.period, a = it.amp;
      hbTmp.position.copy(V(it.x, it.y, it.z + 0.045 * a * Math.sin(w * t + it.phase)));
      hbTmp.rotation.set(hbDeg(2.2) * a * Math.sin(w * 0.83 * t + it.phase * 1.7), it.yaw,
        hbDeg(0.9) * a * Math.sin(w * 1.1 * t + it.phase * 0.6), 'YZX');
      hbTmp.scale.setScalar(it.s || 1); hbTmp.updateMatrix(); m.setMatrixAt(i, hbTmp.matrix); moved = true;
    });
    if (moved) m.instanceMatrix.needsUpdate = true;
  });
}

// Mooring buoys in the bay.
(function buoys() {
  const g = hbMerge([[new THREE.SphereGeometry(0.28, 10, 6), 0xf2f0ea], [hbCyl(0.29, 0.29, 0.1, 10), 0xe0602d, hbM(0, 0.06, 0)]]);
  const items = HARBOUR.buoys.map(([x, y]) => ({x, y, yaw: 0, float: true, amp: 1.6, period: 2.6, phase: x}));
  const m = hbInstanced(g, items); m.castShadow = false; hbBoatMeshes.push(m);
})();

// Jetties: concrete with a dark weed band at the waterline and bollards; the wooden one on posts.
(function jetties() {
  const parts = [];
  const slab = j => {
    const p = hbAlong(j, 0, 0), L = p.len, cx = (j.a[0] + j.b[0]) / 2, cy = (j.a[1] + j.b[1]) / 2, c = V(cx, cy, 0);
    const ry = p.dir, top = j.top;
    parts.push([hbBox(L, top + 1.4, j.w), 0xa59e8e, hbM(c.x, (top - 1.4) / 2, c.z, 0, ry)]);
    parts.push([hbBox(L + 0.04, 0.09, j.w + 0.12), 0xb3ac9c, hbM(c.x, top, c.z, 0, ry)]);
    parts.push([hbBox(L + 0.02, 0.28, j.w + 0.03), 0x5d6347, hbM(c.x, 0.02, c.z, 0, ry)]);
    for (let t = 2; t < L - 1; t += 5) [1, -1].forEach(s => {
      const q = hbAlong(j, t, s * (j.w / 2 - 0.25)), v = V(q.x, q.y, 0);
      parts.push([hbCyl(0.11, 0.14, 0.38, 10), 0x34383a, hbM(v.x, top + 0.2, v.z)]);
    });
  };
  slab(HB_JETTY); HB_NORTH.forEach(slab);
  // Wooden jetty: planks with gaps on stringers and posts.
  const W = HB_WOODEN, p0 = hbAlong(W, 0, 0), rnd = hbRand(5);
  for (let t = 0.1; t < p0.len; t += 0.24) {
    const q = hbAlong(W, t, 0), v = V(q.x, q.y, 0), shade = 0.85 + rnd() * 0.25;
    parts.push([hbBox(0.2, 0.05, W.w), new THREE.Color(0x9a7a56).multiplyScalar(shade).getHex(), hbM(v.x, W.top, v.z, 0, p0.dir)]);
  }
  [1, -1].forEach(s => {
    const q = hbAlong(W, p0.len / 2, s * (W.w / 2 - 0.15)), v = V(q.x, q.y, 0);
    parts.push([hbBox(p0.len, 0.14, 0.1), 0x6e5639, hbM(v.x, W.top - 0.1, v.z, 0, p0.dir)]);
    for (let t = 0.3; t < p0.len; t += 2.2) {
      const r = hbAlong(W, t, s * (W.w / 2 - 0.05)), u = V(r.x, r.y, 0);
      parts.push([hbCyl(0.08, 0.09, 2.2, 8), 0x5c4a35, hbM(u.x, W.top - 1.0, u.z)]);
    }
  });
  const m = new THREE.Mesh(hbMerge(parts), hbMat);
  m.castShadow = m.receiveShadow = true; m.userData = {kind: 'harbour'}; harbour.add(m);
})();

// Cars parked on the sand and by the road: body, windows and wheels, 4.2 m long.
(function cars() {
  HARBOUR.cars.forEach(c => {
    const parts = [[hbBox(4.2, .62, 1.75), c.c, hbM(0, .62, 0)], [hbBox(2.5, .55, 1.55), 0x1c2329, hbM(-.2, 1.18, 0)], [hbBox(2.2, .06, 1.45), c.c, hbM(-.25, 1.48, 0)]];
    [-1.3, 1.3].forEach(x => [-.8, .8].forEach(z => parts.push([hbCyl(.33, .33, .22, 12), 0x141414, hbM(x, .33, z, Math.PI / 2)])));
    hbInstanced(hbMerge(parts), [{x: c.x, y: c.y, yaw: c.h, s: c.l / 4.2}]);
  });
})();

// Seat the props on the current ground, then keep them there when the ground mode changes.
let hbGroundKey = '';
function hbGroundState() { return typeof groundMode === 'function' ? groundMode() + groundLayers[0].position.y : 'sat'; }
function hbReseat() { hbGroundKey = hbGroundState(); hbSets.forEach(hbSeat); }
hbReseat();
// The boats' first mesh drives the animation, once per frame.
let hbFrame = -1;
hbBoatMeshes[0].onBeforeRender = r => {
  if (r.info.render.frame === hbFrame) return;
  hbFrame = r.info.render.frame;
  if (hbFrame % 30 === 0 && hbGroundState() !== hbGroundKey) hbReseat();
  hbBob(performance.now() / 1000);
};
