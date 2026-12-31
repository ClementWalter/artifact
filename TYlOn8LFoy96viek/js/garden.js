// Designed garden of the project state: inside the plot the raw scan (rubble, ruin, wreck,
// dead wood) gives way to paving, gravel, planted beds and dry-stone walls laid on the
// measured terrain.
const garden = new THREE.Group(); scene.add(garden);
const GARDEN_EDGE = .45; // scan kept within this distance of the survey line (boundary walls)
const gardenBox = (() => {
  const xs = site.plot.map(p => p[0]), ys = site.plot.map(p => p[1]);
  return {x0: Math.min(...xs) - 1, y0: Math.min(...ys) - 1, x1: Math.max(...xs) + 1, y1: Math.max(...ys) + 1};
})();
function edgeDistance(x, y, poly) {
  return Math.min(...poly.map((p, i) => distanceToSegment(x, y, p, poly[(i + 1) % poly.length])));
}
function gardenInside(x, y) {
  return inPoly([x, y], site.plot) && edgeDistance(x, y, site.plot) > GARDEN_EDGE;
}

// Fill ground without its triangles reaching into the ground-floor
// rooms of v, where the slope would rise through the floors of rooms dug into it. The cut
// geometries share their vertex buffers with the full ones.
function houseCutScan(v) {
  if (!v) return;
  const rooms = v.blocks.filter(b => !b.level).map(b => insetPolygon(b.poly, .1) || b.poly), w = new THREE.Vector3();
  const keepOf = (o, base) => {
    const p = base.attributes.position, src = base.index.array, keep = [], inside = new Uint8Array(p.count);
    for (let i = 0; i < p.count; i++) { w.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); inside[i] = rooms.some(r => inPoly([w.x, -w.z], r)) ? 1 : 0; }
    for (let t = 0; t < src.length; t += 3) if (!inside[src[t]] && !inside[src[t + 1]] && !inside[src[t + 2]]) keep.push(src[t], src[t + 1], src[t + 2]);
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(base.attributes)) g.setAttribute(name, attr);
    g.setIndex(keep); g.computeBoundingSphere();
    return g;
  };
  fillGroup.children.filter(o => o.userData.kind === 'fill').forEach(o => {
    if (!o.userData.geoBase) o.userData.geoBase = o.geometry; else o.userData.geoProject.dispose();
    o.updateMatrixWorld(true);
    const g = o.userData.geoProject = keepOf(o, o.userData.geoBase), pos = g.attributes.position.clone();
    // The fill's coarser grid stays under the garden's own ground.
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = -pos.getZ(i);
      if (inPoly([x, y], site.plot)) pos.setY(i, Math.min(pos.getY(i), gardenHeight(x, y) - .25));
    }
    g.setAttribute('position', pos);
  });
  if (typeof applyGround === 'function') applyGround();
}

// Ground height of the garden: the measured terrain, lightly smoothed so paving reads level.
function gardenHeight(x, y) {
  let s = 0, k = 0;
  for (const [dx, dy] of [[0, 0], [.25, 0], [-.25, 0], [0, .25], [0, -.25]]) {
    const h = gridHeight(SCAN_GROUND, x + dx, y + dy);
    if (h !== null && Number.isFinite(h)) { s += h; k++; }
  }
  return k ? s / k : hRaw(x, y);
}

// Seeded noise keeps the hand-laid look identical between visits.
function gardenRand(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// Plan texture, 64 px per metre: gravel, planted beds along the walls, stone paving with
// whitewashed joints on the courtyard and the paths from the gate to each door.
function gardenTexture(v) {
  const ppm = 64, W = Math.ceil((gardenBox.x1 - gardenBox.x0) * ppm), H = Math.ceil((gardenBox.y1 - gardenBox.y0) * ppm);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), rnd = gardenRand(7);
  const X = x => (x - gardenBox.x0) * ppm, Y = y => (gardenBox.y1 - y) * ppm;
  // Gravel: warm limestone grit.
  g.fillStyle = '#cdbb9b'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < W * H / 18; i++) {
    const l = 62 + rnd() * 22;
    g.fillStyle = `hsl(${32 + rnd() * 10},${18 + rnd() * 14}%,${l}%)`;
    g.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 2.5, 1 + rnd() * 2.5);
  }
  // Planted beds: a 1.1 m band of dark earth along the boundary walls.
  const path = poly => { g.beginPath(); poly.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.closePath(); };
  g.save(); path(site.plot); g.clip();
  g.strokeStyle = '#6d5a43'; g.lineWidth = 2.2 * ppm; g.lineJoin = 'round';
  path(site.plot); g.stroke();
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rnd() < .5 ? 'rgba(86,70,52,.55)' : 'rgba(120,98,70,.45)';
    const a = rnd() * site.plot.length | 0, p = site.plot[a], q = site.plot[(a + 1) % site.plot.length], t = rnd();
    g.fillRect(X(p[0] + (q[0] - p[0]) * t) + (rnd() - .5) * 1.6 * ppm, Y(p[1] + (q[1] - p[1]) * t) + (rnd() - .5) * 1.6 * ppm, 3, 3);
  }
  // Paving: courtyard around the well and 1.3 m paths from the gate to the ground-floor rooms.
  const paved = [];
  g.lineCap = 'round'; g.lineJoin = 'round';
  const doors = v.blocks.filter(b => !b.level).map(b => {
    const cx = b.poly.reduce((s, p) => s + p[0], 0) / b.poly.length, cy = b.poly.reduce((s, p) => s + p[1], 0) / b.poly.length;
    return [cx, cy];
  });
  const gate = [site.gate[0] + .6, site.gate[1] + .6], well = site.well;
  g.strokeStyle = '#000'; g.lineWidth = 1.3 * ppm;
  const mask = document.createElement('canvas'); mask.width = W; mask.height = H;
  const m = mask.getContext('2d'); m.lineCap = 'round'; m.lineJoin = 'round'; m.lineWidth = 1.3 * ppm; m.strokeStyle = '#fff'; m.fillStyle = '#fff';
  m.beginPath(); m.arc(X(well[0]), Y(well[1]), 2.4 * ppm, 0, 2 * Math.PI); m.fill();
  for (const d of doors) { m.beginPath(); m.moveTo(X(gate[0]), Y(gate[1])); m.lineTo(X(well[0]), Y(well[1])); m.lineTo(X(d[0]), Y(d[1])); m.stroke(); }
  if (roofStairs[v.key]) { const s = roofStairs[v.key]; m.beginPath(); m.moveTo(X(well[0]), Y(well[1])); const [bx, by] = stairPoint(s, 0, s.run); m.lineTo(X(bx), Y(by)); m.stroke(); }
  // Irregular flagstones (style): jittered grid, each stone a slightly different grey-beige.
  const stones = document.createElement('canvas'); stones.width = W; stones.height = H;
  const s = stones.getContext('2d'), step = .55 * ppm;
  s.fillStyle = '#f2eee6'; s.fillRect(0, 0, W, H);
  for (let y = 0; y < H + step; y += step) for (let x = 0; x < W + step; x += step * (1 + rnd() * .6)) {
    const w = step * (.8 + rnd() * .7), h = step * (.75 + rnd() * .3), l = 66 + rnd() * 12;
    s.fillStyle = `hsl(${30 + rnd() * 12},${10 + rnd() * 9}%,${l}%)`;
    s.beginPath();
    s.moveTo(x + 3 + rnd() * 3, y + 3 + rnd() * 3); s.lineTo(x + w - 3 - rnd() * 3, y + 3 + rnd() * 3);
    s.lineTo(x + w - 3 - rnd() * 3, y + h - 3 - rnd() * 3); s.lineTo(x + 3 + rnd() * 3, y + h - 3 - rnd() * 3);
    s.closePath(); s.fill();
  }
  s.globalCompositeOperation = 'destination-in'; s.drawImage(mask, 0, 0);
  g.drawImage(stones, 0, 0);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  paved.length = 0;
  return {tex, mask: m.getImageData(0, 0, W, H).data, W, H, ppm};
}

// Ground mesh over the garden on a 0.25 m grid, skipping cells under ground-floor rooms.
function gardenGround(v, tex) {
  const step = .25, pos = [], uv = [], idx = [], id = new Map();
  const nx = Math.ceil((gardenBox.x1 - gardenBox.x0) / step), ny = Math.ceil((gardenBox.y1 - gardenBox.y0) / step);
  const under = (x, y) => v.blocks.some(b => !b.level && inPoly([x, y], b.poly));
  const cx = site.plot.reduce((s, p) => s + p[0], 0) / site.plot.length, cy = site.plot.reduce((s, p) => s + p[1], 0) / site.plot.length;
  const inward = (x, y) => { const l = Math.hypot(cx - x, cy - y) || 1; return [x + (cx - x) / l * .8, y + (cy - y) / l * .8]; };
  const vert = (i, j) => {
    const key = j * (nx + 1) + i;
    if (!id.has(key)) {
      const x = gardenBox.x0 + i * step, y = gardenBox.y0 + j * step;
      // Past the plot's edge the scan climbs its walls: the ground keeps the level found just inside.
      const z = edgeDistance(x, y, site.plot) < .45 || !inPoly([x, y], site.plot) ? Math.min(gardenHeight(x, y), gardenHeight(...inward(x, y)) + .12) : gardenHeight(x, y);
      const paved = laneHeight(x, y);
      const p = V(x, y, paved !== null && paved > z - .1 ? Math.min(z + .02, paved - .04) : z + .02);
      id.set(key, pos.length / 3); pos.push(p.x, p.y, p.z);
      uv.push((x - gardenBox.x0) / (gardenBox.x1 - gardenBox.x0), (y - gardenBox.y0) / (gardenBox.y1 - gardenBox.y0));
    }
    return id.get(key);
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = gardenBox.x0 + (i + .5) * step, y = gardenBox.y0 + (j + .5) * step;
    if (!inPoly([x, y], site.plot)) continue;
    if (under(x, y)) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
    idx.push(a, b, c, a, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({map: tex, roughness: .95, metalness: 0}));
  mesh.receiveShadow = true;
  return mesh;
}

// Dry-stone retaining wall along the terrace step, capped with a whitewashed coping.
const gardenStone = new THREE.MeshStandardMaterial({map: stoneTex, roughness: 1});
const gardenLime = new THREE.MeshStandardMaterial({color: 0xf6f1e6, roughness: .9});
function gardenWall(a, b, low, high, thick, group) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), h = high - low;
  if (len < .2 || h < .1) return;
  const geo = new THREE.BoxGeometry(len, h, thick);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * h);
  const wall = new THREE.Mesh(geo, gardenStone);
  wall.position.copy(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, low + h / 2));
  wall.rotation.y = Math.atan2(b[1] - a[1], b[0] - a[0]);
  wall.castShadow = wall.receiveShadow = true; group.add(wall);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(len + .04, .08, thick + .06), gardenLime);
  cap.position.copy(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, high + .04)); cap.rotation.y = wall.rotation.y;
  cap.castShadow = true; group.add(cap);
}

// Unit ball of loose petals or leaves: `count` small diamonds facing outwards, `size` long.
function petalBall(count, size) {
  const rnd = gardenRand(41), pos = [], nor = [], idx = [];
  const n = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  for (let k = 0; k < count; k++) {
    const y = 1 - 2 * (k + .5) / count, a = k * 2.39996, f = Math.sqrt(1 - y * y), d = .55 + .45 * rnd();
    n.set(Math.cos(a) * f, y, Math.sin(a) * f);
    u.set(rnd() - .5, rnd() - .5, rnd() - .5).cross(n).normalize(); w.crossVectors(n, u).lerp(n, .5 * rnd()).normalize();
    const at = pos.length / 3;
    for (const [i, j] of [[0, -1], [.6, 0], [0, 1], [-.6, 0]]) {
      pos.push(n.x * d + (u.x * i + w.x * j) * size, n.y * d + (u.y * i + w.y * j) * size, n.z * d + (u.z * i + w.z * j) * size);
      nor.push(n.x, n.y, n.z);
    }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx); return g;
}

// Mediterranean planting: lavender and rosemary in the beds, terracotta pots by the doors,
// bougainvillea over the pergolas, a whitewashed well-head.
function gardenPlants(v, mask) {
  const group = new THREE.Group(), rnd = gardenRand(23);
  const free = (x, y, r) => gardenInside(x, y) && !(v.plan && planMasonry(v, x, y, r) !== null) && !v.blocks.some(b => nearFootprint(x, y, b.poly, r)) &&
    Math.hypot(x - site.well[0], y - site.well[1]) > 1.3 && Math.hypot(x - site.gate[0], y - site.gate[1]) > 1.9;
  const paved = (x, y) => {
    const i = Math.floor((x - gardenBox.x0) * mask.ppm), j = Math.floor((gardenBox.y1 - y) * mask.ppm);
    return i >= 0 && j >= 0 && i < mask.W && j < mask.H && mask.mask[(j * mask.W + i) * 4 + 3] > 0;
  };
  const shrubs = [], leaf = petalBall(150, .2);
  const kinds = [
    {color: 0x7f86a8, tint: 0x9aa36f, r: .32, h: .55},  // lavender
    {color: 0x5e7350, tint: 0x6f8a5b, r: .42, h: .7},   // rosemary
    {color: 0x8b9273, tint: 0xa5a27a, r: .5, h: .45},   // santolina / phrygana
  ];
  for (let t = 0; t < 1400 && shrubs.length < 70; t++) {
    const x = gardenBox.x0 + rnd() * (gardenBox.x1 - gardenBox.x0), y = gardenBox.y0 + rnd() * (gardenBox.y1 - gardenBox.y0);
    if (!free(x, y, .45) || paved(x, y) || edgeDistance(x, y, site.plot) > 1.6) continue;
    if (shrubs.some(s => Math.hypot(s.x - x, s.y - y) < .7)) continue;
    shrubs.push({x, y, k: kinds[(rnd() * kinds.length) | 0], s: .8 + rnd() * .5});
  }
  for (const {x, y, k, s} of shrubs) {
    const z = gardenHeight(x, y);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(leaf, new THREE.MeshStandardMaterial({color: lin(i ? k.tint : k.color), roughness: 1, side: THREE.DoubleSide}));
      m.scale.set(k.r * s * (.7 + rnd() * .4), k.h * s * (.6 + rnd() * .4), k.r * s * (.7 + rnd() * .4));
      m.position.copy(V(x + (rnd() - .5) * k.r, y + (rnd() - .5) * k.r, z + k.h * s * .45));
      m.castShadow = true; group.add(m);
    }
  }
  // Terracotta pots with geraniums beside each ground-floor door side facing the garden.
  const pot = new THREE.CylinderGeometry(.2, .14, .36, 12), bloom = petalBall(70, .26).scale(.24, .24, .24);
  const potMat = new THREE.MeshStandardMaterial({color: 0xb5643c, roughness: .9});
  const red = new THREE.MeshStandardMaterial({color: lin(0xc8283c), roughness: .8, side: THREE.DoubleSide});
  const green = new THREE.MeshStandardMaterial({color: lin(0x4f6b3a), roughness: 1, side: THREE.DoubleSide});
  let pots = 0;
  for (const b of v.blocks.filter(b => !b.level)) for (const edge of facadeEdges(b.poly)) {
    if (pots > 14 || edge.len < 2.5) continue;
    const [x, y] = edge.at(.45, .45);
    if (!free(x, y, .3)) continue;
    const z = gardenHeight(x, y);
    const p = new THREE.Mesh(pot, potMat); p.position.copy(V(x, y, z + .18)); p.castShadow = true; group.add(p);
    const f = new THREE.Mesh(bloom, rnd() < .6 ? red : green); f.scale.set(1.1, .8, 1.1); f.position.copy(V(x, y, z + .45)); f.castShadow = true; group.add(f);
    pots++;
  }
  // Bougainvillea: a dense mass of small bracts along one side of each pergola, spilling
  // down its posts; one instanced mesh with per-cluster colour.
  const shade = [].concat(v.pergolas || shadeTerraces[v.key] || []);
  const bracts = [], tones = [0xa3166c, 0xb81f7c, 0x8e1259, 0xc23a8c, 0x3d5a2c, 0x4a6b35];
  for (const s of shade) {
    const b = v.blocks.find(o => o.id === s.id); if (!b) continue;
    const top = b.z0 + b.h + 2.2, side = rnd() < .5 ? -1 : 1;
    for (let i = 0; i < 260; i++) {
      const along = (rnd() - .5) * s.d, hang = rnd() < .35;
      const x = s.x + side * (s.w / 2 - rnd() * (hang ? .15 : .9));
      const z = hang ? top - rnd() * 1.6 * (1 - Math.abs(along) / s.d) : top + rnd() * .18;
      bracts.push({x, y: s.y + along, z, r: .1 + rnd() * .1, c: tones[(rnd() * tones.length) | 0]});
    }
  }
  if (bracts.length) {
    const inst = new THREE.InstancedMesh(petalBall(26, .42),
      new THREE.MeshStandardMaterial({roughness: .85, side: THREE.DoubleSide}), bracts.length);
    const o = new THREE.Object3D(), col = new THREE.Color();
    bracts.forEach((q, i) => {
      o.position.copy(V(q.x, q.y, q.z)); o.rotation.set(rnd() * 3, rnd() * 3, 0); o.scale.setScalar(q.r); o.updateMatrix();
      inst.setMatrixAt(i, o.matrix); inst.setColorAt(i, col.copy(lin(q.c)));
    });
    inst.castShadow = true; group.add(inst);
  }
  // Whitewashed well-head with a stone lid.
  const z = gardenHeight(...site.well);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(.62, .68, .72, 24), gardenLime);
  ring.position.copy(V(site.well[0], site.well[1], z + .36)); ring.castShadow = ring.receiveShadow = true; group.add(ring);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, .06, 24), gardenStone);
  lid.position.copy(V(site.well[0], site.well[1], z + .75)); group.add(lid);
  return group;
}

let gardenVariant = null;
function updateGarden(v) {
  if (v) gardenVariant = v;
  v = gardenVariant;
  const project = document.getElementById('state').value !== 'now', mode = groundMode();
  // The full drone mesh covers the plot, so the garden goes with the LiDAR scan only.
  garden.visible = !!v && project && mode === 'scan';
  // The garden replaces the scanned vegetation, so the project's olive trees stand in it.
  if (garden.visible && !editMode) trees.visible = true;
  if (!v || garden.userData.key === v.key) return;
  garden.userData.key = v.key;
  houseCutScan(v);
  garden.traverse(o => { if (o.isMesh) { o.geometry.dispose(); if (o.material.map && o.material.map !== gardenStone.map) o.material.map.dispose(); } });
  garden.clear();
  const tex = gardenTexture(v);
  garden.add(gardenGround(v, tex.tex));
  // Terrace step: a dry-stone wall from the low garden to the high one.
  for (const line of site.retaining) for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.0));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], q = [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      if (!gardenInside(mx, my) || v.blocks.some(o => !o.level && nearFootprint(mx, my, o.poly, .2)) || (v.plan && planMasonry(v, mx, my) !== null)) continue;
      const nxv = -(q[1] - p[1]), nyv = q[0] - p[0], l = Math.hypot(nxv, nyv);
      const h1 = gardenHeight(mx + nxv / l * .6, my + nyv / l * .6), h2 = gardenHeight(mx - nxv / l * .6, my - nyv / l * .6);
      gardenWall(p, q, Math.min(h1, h2) - .1, Math.max(h1, h2) + .35, .5, garden);
    }
  }
  garden.add(gardenPlants(v, tex));
}
