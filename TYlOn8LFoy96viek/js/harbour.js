// Bay: caïques and motor boats moored at the jetties or anchored, the concrete
// jetty and the small wooden one, tamarisks along the beach, taverna tables and beach
// parasols. Positions come from the satellite layer (sat_z19) and the drone photos.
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
    return [q, new THREE.Color(c)];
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
      const [x, y, z] = at(i / N, s.rings[r][0]), c = new THREE.Color(s.rings[r][1]);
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
      const u = 0.06 + 0.88 * i / N, b = half(u) * 0.82;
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
      rail: c.rail, floor: 0.35, hull: c.hull});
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
      rail: c.rail, floor: 0.12, hull: c.hull});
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
  blue: {hull: HB_WHITE, band: 0x2d6fb2, stripe: 0xc33b2b, rail: 0x2d6fb2, net: 0xd98c3a},
  red: {hull: HB_WHITE, band: 0xb73328, stripe: 0xe6b846, rail: 0x7a5236, net: 0x3f7fa8},
  green: {hull: HB_WHITE, band: 0x2f8a68, stripe: 0xd9a441, rail: 0x6c4a30, net: 0xd06b3a},
  azure: {hull: 0x3d86c4, band: HB_WHITE, stripe: 0xc33b2b, rail: HB_WHITE, net: 0xe0b04a},
  sky: {hull: 0x9fd0ea, band: HB_WHITE, stripe: 0x2d6fb2, rail: 0x2d6fb2, net: 0xd98c3a},
  navy: {hull: HB_WHITE, band: 0x22384f, stripe: 0x22384f, rail: 0xc9ccce, net: 0},
};

// Main concrete jetty, from the beach to the west-south-west, and the small wooden one north of it.
const HB_JETTY = {a: [-11.5, -20.7], b: [-34.5, -31.5], w: 3.1, top: 0.62};
const HB_WOODEN = {a: [-18.5, -10.2], b: [-28, -11.6], w: 1.5, top: 0.55};
const HB_NORTH = [{a: [-43.4, 20], b: [-44.4, 6], w: 2.4, top: 0.6}, {a: [-43.4, 6.8], b: [-49.5, 5.4], w: 2.4, top: 0.6}];
// Point at distance t along a jetty from its beach end, offset to the right of the jetty
// walked seaward (+ is the north side, the jetties run west-south-west).
function hbAlong(j, t, off) {
  const dx = j.b[0] - j.a[0], dy = j.b[1] - j.a[1], l = Math.hypot(dx, dy), ux = dx / l, uy = dy / l;
  return {x: j.a[0] + ux * t + uy * off, y: j.a[1] + uy * t - ux * off, dir: Math.atan2(uy, ux), len: l};
}
const hbDeg = d => d * Math.PI / 180;

// Every boat: kind, colourway, local position, heading (radians, 0 = east, counter-clockwise)
// and whether it floats or lies on the sand.
function hbBoats() {
  const out = [], J = HB_JETTY, W = HB_WOODEN, LEN = {kaiki: 9, small: 5.4, speed: 7, cruiser: 11.5};
  const moor = (j, t, side, kind, c, s = 1) => {
    // Stern-to on the jetty, bow out, as in the drone photos.
    const p = hbAlong(j, t, side * (j.w / 2 + 0.5 + s * LEN[kind] / 2));
    out.push({kind, c, s, x: p.x, y: p.y, h: p.dir - side * Math.PI / 2, float: true});
  };
  const alongside = (j, t, side, kind, c, beam, s = 1) => {
    const p = hbAlong(j, t, side * (j.w / 2 + 0.25 + s * beam / 2));
    out.push({kind, c, s, x: p.x, y: p.y, h: p.dir, float: true});
  };
  // North side of the main jetty, over the boats of the satellite photo.
  moor(J, 6.3, 1, 'small', 'blue');
  moor(J, 8.6, 1, 'small', 'red');
  moor(J, 11.3, 1, 'kaiki', 'blue', 0.85);
  moor(J, 14.4, 1, 'kaiki', 'azure', 0.85);
  moor(J, 18.2, 1, 'speed', 'navy', 1.2);
  moor(J, 22.2, 1, 'speed', 'navy', 1.25);
  // South side and the head of the jetty, as in the drone photos.
  moor(J, 10.0, -1, 'small', 'sky');
  moor(J, 13.0, -1, 'kaiki', 'red', 0.85);
  alongside(J, 19.5, -1, 'cruiser', 'navy', 3.7);
  // Alongside the wooden jetty.
  alongside(W, 5.2, 1, 'small', 'azure', 1.95);
  alongside(W, 6.0, -1, 'small', 'green', 1.95);
  // Off the north beach, bows to the sand; two hauled up on the beach.
  out.push({kind: 'small', c: 'green', x: -32.7, y: -2.9, h: hbDeg(230), float: true});
  out.push({kind: 'small', c: 'red', x: -28.7, y: -2.7, h: hbDeg(232), float: true});
  out.push({kind: 'small', c: 'sky', x: -38.8, y: 6.7, h: hbDeg(225), float: true});
  out.push({kind: 'small', c: 'red', x: -34.5, y: 19, h: hbDeg(95), float: false});
  out.push({kind: 'small', c: 'blue', x: -27, y: 15.5, h: hbDeg(60), float: false});
  // Anchored in the bay, swung to the meltemi (north).
  [[-62, -81, 98, 'kaiki', 'blue'], [15, -84, 92, 'speed', 'navy'], [35, -78, 102, 'small', 'blue'],
   [-36, -103, 95, 'cruiser', 'navy'], [-100, -50, 105, 'kaiki', 'green'], [-75, -138, 90, 'speed', 'navy'],
   [58, -118, 100, 'kaiki', 'red'], [-82, -12, 110, 'small', 'azure'], [-130, -95, 96, 'cruiser', 'navy']]
    .slice(0, SMALL ? 5 : 9)
    .forEach(([x, y, d, kind, c]) => out.push({kind, c, x, y, h: hbDeg(d), float: true}));
  return out;
}

// Ground height under a prop: the drone surface where it shows (low percentile of its
// vertices nearby, so tree crowns do not lift the prop), else the draped satellite relief.
function hbGround(x, y) {
  const cov = typeof groundCoverage === 'function' ? groundCoverage(x, y) : null;
  if (cov === 'drone') {
    const grp = groundMode() === 'drone' ? droneFull : droneHole, m = grp.children.find(o => o.isMesh);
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
  const items = [[-48, -60], [-20, -70], [5, -64], [-70, -100], [28, -98], [-55, -125]].map(([x, y]) => ({x, y, yaw: 0, float: true, amp: 1.6, period: 2.6, phase: x}));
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

// Tamarisk: two or three leaning stems and a wide, ragged grey-green crown of small
// drooping clumps, darker inside and underneath.
function hbTamarisk(seed) {
  const rnd = hbRand(seed), parts = [], det = SMALL ? 1 : 2;
  const stem = (a, b, r0, r1) => {
    const d = b.clone().sub(a), l = d.length(), g = hbCyl(r1, r0, l, 6);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push([g, 0x4e3f33]);
  };
  // Crown centre leans towards +x (the sea once placed).
  const crown = new THREE.Vector3(1.2 + rnd() * 0.8, 3.4 + rnd() * 0.6, 0), R = 2.6 + rnd() * 0.8;
  const fork = new THREE.Vector3(0.35, 1.3, 0.05);
  stem(new THREE.Vector3(0, -0.8, 0), fork, 0.2, 0.16);
  const tips = 2 + Math.floor(rnd() * 2);
  for (let k = 0; k < tips; k++) {
    const a = (k / tips) * Math.PI * 2 + rnd();
    const tip = new THREE.Vector3(crown.x + Math.cos(a) * R * 0.45, crown.y - 0.2, Math.sin(a) * R * 0.45);
    const mid = fork.clone().lerp(tip, 0.5).add(new THREE.Vector3((rnd() - 0.5) * 0.5, 0.15, (rnd() - 0.5) * 0.5));
    stem(fork, mid, 0.13, 0.09); stem(mid, tip, 0.09, 0.045);
  }
  const base = new THREE.Color(0x566b40), dark = new THREE.Color(0x2c3a22), light = new THREE.Color(0x8b9a68), leaf = new THREE.Color();
  const n = 14 + Math.floor(rnd() * 4);
  for (let i = 0; i < n; i++) {
    // Umbrella-shaped crown: higher in the middle, outer clumps hanging lower.
    const a = rnd() * Math.PI * 2, f = Math.sqrt(rnd()), r = f * R;
    const cx = crown.x + Math.cos(a) * r, cz = Math.sin(a) * r * 0.9;
    const cy = crown.y + 0.9 * (1 - f * f) - 0.6 * f * rnd() + (rnd() - 0.5) * 0.4;
    const size = 0.75 + rnd() * 0.55, g = new THREE.IcosahedronGeometry(size, det);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
    const tint = 0.9 + rnd() * 0.2;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k), l = Math.hypot(x, y, z);
      const bump = 1 + 0.22 * Math.sin(x * 5.3 + seed + i) * Math.sin(z * 4.7 + i) + 0.12 * Math.sin(y * 7.1 + i);
      const sag = y < 0 ? 1.15 : 0.7;
      p.setXYZ(k, x * bump, y * bump * sag, z * bump);
      // Smooth sphere normals keep the clumps soft instead of faceted.
      nor[3 * k] = x / l; nor[3 * k + 1] = y / l; nor[3 * k + 2] = z / l;
      const up = 0.5 + 0.5 * y / l, outer = Math.min(1, Math.hypot(cx - crown.x, cz) / R + 0.3);
      leaf.copy(dark).lerp(base, Math.min(1, up * outer * 1.4));
      if (up > 0.8 && rnd() < 0.35) leaf.lerp(light, 0.5);
      col[3 * k] = leaf.r * tint; col[3 * k + 1] = leaf.g * tint; col[3 * k + 2] = leaf.b * tint;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.translate(cx, cy, cz);
    parts.push([g, 0xffffff]);
  }
  return hbMerge(parts);
}

// Polyline helpers in local metres.
function hbPolyAt(poly, t) {
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[i + 1], l = Math.hypot(bx - ax, by - ay);
    if (t <= l || i === poly.length - 2) { const f = Math.min(1, t / l); return [ax + (bx - ax) * f, ay + (by - ay) * f, Math.atan2(by - ay, bx - ax)]; }
    t -= l;
  }
}
const hbPolyLen = poly => poly.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - poly[i][0], p[1] - poly[i][1]), 0);
// Back of the beach (foot of the gardens) and the waterline, traced on the satellite.
const HB_BACK = [[-40, 31], [-28, 25.5], [-20, 19], [-15, 10], [-12, 0], [-9.5, -10], [-5, -20], [0, -30], [12, -40], [30, -50], [45, -58]];
const HB_WATER = [[-48, 27], [-40, 13], [-30, -2], [-21, -12], [-14.5, -21], [-9, -30], [0, -40], [16, -50], [30, -60]];

// True when (x, y) is inside or within d metres of a traced neighbour house.
function hbNearHouse(x, y, d) {
  if (typeof shapes === 'undefined') return false;
  return [...shapes.values()].some(s => s.type === 'house' && s.pts.length > 2 &&
    (inPoly([x, y], s.pts) || edgeDistance(x, y, s.pts) < d));
}

// Tamarisks on the upper sand, along the back of the beach, leaning to the sea.
(function tamarisks() {
  const rnd = hbRand(23), L = hbPolyLen(HB_BACK), items = [];
  for (let t = 3; t < L; t += 7 + rnd() * 5) {
    const [x, y, d] = hbPolyAt(HB_BACK, t), off = 1.5 + rnd() * 1.5;
    // Seaward is to the right of the back line walked from north to south.
    const px = x + Math.sin(d) * off, py = y - Math.cos(d) * off;
    if (Math.hypot(px - HB_JETTY.a[0], py - HB_JETTY.a[1]) < 4 || Math.hypot(px - HB_WOODEN.a[0], py - HB_WOODEN.a[1]) < 3) continue;
    if (hbNearHouse(px, py, 1.5)) continue;
    items.push({x: px, y: py, yaw: d - Math.PI / 2 + (rnd() - 0.5) * 0.8, s: 0.85 + rnd() * 0.35, k: items.length % 3});
  }
  [0, 1, 2].forEach(k => {
    const its = items.filter(i => i.k === k);
    if (its.length) hbInstanced(hbTamarisk(100 + k * 17), its);
  });
})();

// Beach parasol in woven reed with two sun loungers, and a taverna table under a canvas parasol
// with four blue chairs.
function hbParasol() {
  const parts = [], rnd = hbRand(3);
  parts.push([hbCyl(0.04, 0.05, 2.6, 6), 0x8b6a45, hbM(0, 1.3, 0)]);
  const cone = new THREE.ConeGeometry(1.45, 0.75, 18, 3, true), p = cone.attributes.position, col = new Float32Array(p.count * 3);
  for (let k = 0; k < p.count; k++) {
    const c = new THREE.Color(0xc6a56a).multiplyScalar(0.82 + rnd() * 0.3);
    col[3 * k] = c.r; col[3 * k + 1] = c.g; col[3 * k + 2] = c.b;
  }
  cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
  parts.push([cone, 0xffffff, hbM(0, 2.55, 0)]);
  parts.push([hbCyl(1.45, 1.47, 0.16, 18), 0xb08f58, hbM(0, 2.12, 0)]);
  [-0.75, 0.75].forEach(z => {
    parts.push([hbBox(1.4, 0.08, 0.65), 0xf4f1e8, hbM(-0.3, 0.32, z)]);
    parts.push([hbBox(0.62, 0.08, 0.65), 0xf4f1e8, hbM(0.62, 0.5, z, 0, 0, 0.6)]);
    [-0.85, 0.25].forEach(dx => parts.push([hbBox(0.05, 0.3, 0.6), 0x9c9c98, hbM(dx, 0.15, z)]));
  });
  return hbMerge(parts);
}
function hbTavernaTable() {
  const parts = [];
  parts.push([hbBox(0.85, 0.04, 0.85), 0xf6f3ec, hbM(0, 0.75, 0)]);
  parts.push([hbBox(0.9, 0.2, 0.9), 0x3a78b8, hbM(0, 0.66, 0)]);
  parts.push([hbCyl(0.04, 0.05, 0.75, 6), 0x5a4a3a, hbM(0, 0.37, 0)]);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2, cx = Math.cos(a) * 0.72, cz = Math.sin(a) * 0.72;
    parts.push([hbBox(0.42, 0.05, 0.42), 0xd9c28a, hbM(cx, 0.45, cz, 0, -a)]);
    parts.push([hbBox(0.04, 0.5, 0.42), 0x2f6fae, hbM(cx + Math.cos(a) * 0.2, 0.7, cz + Math.sin(a) * 0.2, 0, -a)]);
    [[-0.18, -0.18], [-0.18, 0.18], [0.18, -0.18], [0.18, 0.18]].forEach(([dx, dz]) =>
      parts.push([hbBox(0.04, 0.45, 0.04), 0x2f6fae, hbM(cx + dx, 0.22, cz + dz)]));
  }
  parts.push([hbCyl(0.035, 0.035, 2.5, 6), 0xe8e4da, hbM(0.02, 1.25, 0.02)]);
  parts.push([new THREE.ConeGeometry(1.75, 0.55, 4, 1, true), 0xf1ece0, hbM(0, 2.45, 0, 0, Math.PI / 4)]);
  return hbMerge(parts);
}
(function beachLife() {
  // Parasols on the beach south of the main jetty, between the waterline and the tamarisks.
  const rnd = hbRand(31), items = [];
  for (let k = 0; k < 7; k++) {
    const f = 0.12 + k * 0.12, [bx, by] = hbPolyAt(HB_BACK.slice(6), f * hbPolyLen(HB_BACK.slice(6)));
    const [wx, wy, d] = hbPolyAt(HB_WATER.slice(5), f * hbPolyLen(HB_WATER.slice(5)));
    items.push({x: wx + (bx - wx) * 0.55, y: wy + (by - wy) * 0.55, yaw: d + Math.PI / 2 + (rnd() - 0.5) * 0.3});
  }
  hbInstanced(hbParasol(), items);
  // Taverna tables on the sand of the north beach, under the tamarisks.
  const tables = [[-20, 3], [-17.5, 5.2], [-19.2, 8], [-22.3, 6], [-16.8, 1.2], [-21.5, 10.5]].map(([x, y], i) => ({x, y, yaw: i * 0.4}));
  hbInstanced(hbTavernaTable(), SMALL ? tables.slice(0, 4) : tables);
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
