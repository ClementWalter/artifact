// Real neighbour houses built from their descriptions (data/neighbours.json, read on
// the drone photos, the walk-through video and the drone mesh heights): volumes,
// roofs, parapets, every opening at its place on its facade, pergolas, stairs,
// walls, roof equipment and climbers. Houses without a description keep the
// procedural village house of village.js.
//
// Blocks are the trace clipped by half-planes, so they follow footprint edits.
// An opening sits on a facade: the run of block edges facing a compass
// direction, at a fraction u of the run, read left to right from outside; or on the
// edge nearest its measured point `pos`.

const NB_DIRS = {e: 0, ne: 45, n: 90, nw: 135, w: 180, sw: -135, s: -90, se: -45};
const nbArea = poly => poly.reduce((s, [x, y], i) => { const [u, v] = poly[(i + 1) % poly.length]; return s + x * v - u * y; }, 0) / 2;
const nbCCW = poly => nbArea(poly) < 0 ? poly.slice().reverse() : poly;
// Keeps the part of a polygon left of the directed line a -> b.
function nbClip(poly, [ax, ay, bx, by]) {
  const side = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax), out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out.filter((p, i, a) => Math.hypot(p[0] - a[(i + 1) % a.length][0], p[1] - a[(i + 1) % a.length][1]) > 0.02);
}
// Edges of a counter-clockwise polygon with their outward normals.
function nbEdges(poly) {
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    const dx = (b[0] - a[0]) / len, dy = (b[1] - a[1]) / len;
    return {a, b, len, dx, dy, nx: dy, ny: -dx, ang: Math.atan2(dy, dx), out: Math.atan2(-dx, dy) * 180 / Math.PI, i};
  });
}
const angDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
// Facade: the longest run of consecutive edges facing `dir` (within 50 degrees), or the run nearest `at`.
function nbFacade(poly, dir, at) {
  const E = nbEdges(poly), n = E.length, ok = E.map(e => e.len > 0.05 && angDiff(e.out, NB_DIRS[dir]) <= 50);
  if (!ok.some(Boolean)) return null;
  const start = ok.every(Boolean) ? 0 : ok.findIndex((v, i) => v && !ok[(i + n - 1) % n]);
  const runs = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (!ok[i]) continue;
    if (k && ok[(i + n - 1) % n] && runs.length) runs[runs.length - 1].push(E[i]); else runs.push([E[i]]);
  }
  const length = r => r.reduce((s, e) => s + e.len, 0);
  const dist = r => Math.min(...r.map(e => segDist(at[0], at[1], e.a, e.b)));
  const run = runs.sort((p, q) => at ? dist(p) - dist(q) : length(q) - length(p))[0];
  return {edges: run, len: length(run)};
}
// Facade of an opening given by its measured point: the edge nearest `pos`, and the fraction of it there.
function nbFacadeAt(poly, pos) {
  const e = nbEdges(poly).sort((p, q) => segDist(pos[0], pos[1], p.a, p.b) - segDist(pos[0], pos[1], q.a, q.b))[0];
  return {edges: [e], len: e.len, u: ((pos[0] - e.a[0]) * e.dx + (pos[1] - e.a[1]) * e.dy) / e.len};
}
// Point at distance s along a facade run, with its edge.
function nbAlong(run, s) {
  let rest = Math.max(0, Math.min(run.len, s));
  for (const e of run.edges) {
    if (rest <= e.len || e === run.edges[run.edges.length - 1]) { const t = Math.min(rest, e.len); return {e, x: e.a[0] + e.dx * t, y: e.a[1] + e.dy * t}; }
    rest -= e.len;
  }
}
// Height reference of a description: absolute altitudes, or offsets from the trace's lowest ground.
function nbRef(desc, pts) { return desc.ref === 'base' ? Math.min(...pts.map(([x, y]) => hRaw(x, y))) : 0; }
// Blocks of a described house: polygons with their top altitude.
function nbBlocks(desc, pts) {
  const zr = nbRef(desc, pts), base = Math.min(...pts.map(([x, y]) => hRaw(x, y))), trace = nbCCW(pts);
  return (desc.blocks || []).map(b => {
    let poly = b.poly ? nbCCW(b.poly) : trace;
    for (const c of b.clip || []) poly = nbClip(poly, c);
    const top = b.top != null ? zr + b.top : base + (b.h != null ? b.h : 6);
    return {spec: b, id: b.id, poly: poly.length >= 3 ? nbCCW(poly) : [], top, open: !!b.open};
  }).filter(b => b.poly.length >= 3);
}
// Closed footprints of a house, for cutting the drone surface (null: the whole trace).
function nbSolids(id, s) {
  const d = NEIGHBOURS[id];
  if (!d || d.duplicateOf) return null;
  return nbBlocks(d, s.pts).filter(b => !b.open && b.spec.base == null).map(b => b.poly);
}

// --- Materials of described houses (cached by colour) ---
const nbMatCache = new Map();
function nbMat(key, make) { if (!nbMatCache.has(key)) nbMatCache.set(key, make()); return nbMatCache.get(key); }
// Colours are read on photos of sunlit walls: the paint itself is darker, except whites, which cannot be.
const nbColour = hex => nbMat('c' + hex, () => { const c = new THREE.Color(hex), l = (c.r + c.g + c.b) / 3; return vlam(c.multiplyScalar(l > .82 ? 1 : .72).getHex()); });
const nbTex = (size, draw, metres) => canvasTex(size, draw, metres);
// Painted louvres: a stile on each side, slats and their shadows between.
const louvreTex = canvasTex(64, (g, n) => {
  g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, n, n);
  for (let y = 5; y < n - 5; y += 5) { g.fillStyle = 'rgba(0,0,0,.42)'; g.fillRect(6, y, n / 2 - 8, 2); g.fillRect(n / 2 + 2, y, n / 2 - 8, 2); }
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(n / 2 - .5, 0, 1, n);
}, 1);
const nbShutter = hex => nbMat('s' + hex, () => vlam(new THREE.Color(hex).multiplyScalar(.95).getHex(), {map: louvreTex}));
// Roof coverings with their texture in metres (extrude caps carry metre UVs).
const NB_ROOF = {
  white: ROOF,
  membrane: vlam(0x665b50, {map: plasterTex}), slate: vlam(0x5f696c, {map: plasterTex}), sand: vlam(0xb09a78, {map: plasterTex}),
  terracotta: vlam(0x9c5836, {map: plasterTex}), dark: vlam(0x322e2f),
  // Grey sheet: a pale crest and its shadow every 0.9 m, along the longest side.
  metal: vlam(0xffffff, {map: nbTex(128, (g, n) => {
    g.fillStyle = '#7f7873'; g.fillRect(0, 0, n, n);
    g.fillStyle = '#d2cdc6'; g.fillRect(0, 0, n, 14); g.fillStyle = '#5f5a56'; g.fillRect(0, 14, n, 5);
  }, .9)}),
  // Grey-painted planks 0.2 m wide.
  slats: vlam(0xffffff, {map: nbTex(128, (g, n) => {
    const r = seeded('slats');
    for (let x = 0; x < n; x += n / 5) { const l = 104 + r() * 22; g.fillStyle = `rgb(${l},${l - 7},${l - 12})`; g.fillRect(x, 0, n / 5, n); g.fillStyle = 'rgba(40,40,40,0.55)'; g.fillRect(x, 0, 2, n); }
  }, 1)}),
  wood: vlam(0xffffff, {map: nbTex(128, (g, n) => {
    const r = seeded('deck');
    for (let x = 0; x < n; x += n / 8) { const l = 150 + r() * 30; g.fillStyle = `rgb(${l},${l * 0.72},${l * 0.48})`; g.fillRect(x, 0, n / 8, n); g.fillStyle = 'rgba(50,30,15,0.5)'; g.fillRect(x, 0, 2, n); }
  }, 1)}),
};
const NB = {
  recess: vlam(0x2e2925), sash: vlam(0xd9dee0), iron: vlam(0x57504c), reveal: vlam(0x7d766f), ochre: vlam(0xc8a46e), brick: vlam(0x9a5a3c), canvas: vlam(0xefece4),
  collector: vlam(0x2c3641), tank: vlam(0xb9bcc0),
  tile: vlam(0x9c5836), quoin: vlam(0x786a5e), patio: vlam(0x8c3a2c), dish: vlam(0xe9e9e6), surround: vlam(0x95857a), ac: vlam(0xd9d9d4),
};
const NB_FRAMES = {white: VM.frame, stone: NB.surround, ochre: NB.ochre};

// --- Builder ---
const nbWindows = new Map(); // house id -> lit-able windows [{x, y, z, ang, w, h}]
function describedHouse(id, s, desc, foot) {
  const group = new THREE.Group();
  const pts = s.pts, zr = nbRef(desc, pts), rnd = seeded(id + 'nb');
  const blocks = nbBlocks(desc, pts), closed = blocks.filter(b => !b.open);
  const wallMat = desc.wall ? nbMat('w' + desc.wall, () => vlam(new THREE.Color(desc.wall).getHex(), {map: plasterTex})) : WHITES[0];
  const buckets = new Map();
  const bucket = m => { if (!buckets.has(m)) buckets.set(m, new GeoBucket()); return buckets.get(m); };
  // Nothing of a neighbour stands inside our plot: traces that overlap it are clipped there.
  const ours = (x, y) => inPoly([x, y], site.plot) && !site.plot.some((p, i) => distanceToSegment(x, y, p, site.plot[(i + 1) % site.plot.length]) < .3);
  const box = (m, x, y, z, ang, sx, sy, sz, tx = 0, tz = 0) => { if (!ours(x, y)) bucket(m).add(UNIT_BOX, vmat(x, y, z, ang, sx, sy, sz, tx, tz)); };
  const shutterOf = o => nbShutter(o.color || desc.shutter || '#6a4c32');
  const glass = nbColour(desc.glass || '#4d5c68');
  const blockAt = (x, y) => closed.filter(b => inPoly([x, y], b.poly)).sort((p, q) => q.top - p.top)[0];
  // A wall point is buried when another block of the house stands against it above height z.
  const buried = (b, e, x, y, z) => closed.some(o => o !== b && o.top > z + 0.05 && !(o.spec.base > z - zr) && inPoly([x + e.nx * 0.2, y + e.ny * 0.2], o.poly));
  // Two roofs meeting at the same height make one roof: no parapet between them.
  const level = (b, e, x, y) => closed.some(o => o !== b && Math.abs(o.top - b.top) < .05 && inPoly([x + e.nx * 0.2, y + e.ny * 0.2], o.poly));
  const windows = [];

  // Two glazed leaves with their small panes, in front of the glass.
  const casement = (m, at, e, z, w, h) => {
    const bar = (u, v, su, sv) => { const [x, y] = at(.1); box(m, x + e.dx * u, y + e.dy * u, z + v, e.ang, su, sv, .03); };
    for (const u of [-w / 2 + .03, w / 2 - .03]) bar(u, h / 2, .06, h);
    for (const v of [.03, h - .03]) bar(0, v, w, .06);
    bar(0, h / 2, .08, h);
    const rows = Math.max(2, Math.round(h / .42));
    for (let k = 1; k < rows; k++) bar(0, h * k / rows, w, .035);
  };

  // Volumes: walls down to the ground, roof covering on the cap, aligned with the longest edge.
  for (const b of closed) {
    const lo = b.spec.base != null ? zr + b.spec.base : Math.min(foot, b.top - 2.6), E = nbEdges(b.poly), main = E.slice().sort((p, q) => q.len - p.len)[0];
    const turn = b.spec.along != null ? b.spec.along * Math.PI / 180 : main.ang, c = Math.cos(-turn), sn = Math.sin(-turn);
    const local = b.poly.map(([x, y]) => [x * c - y * sn, x * sn + y * c]);
    const g = new THREE.ExtrudeGeometry(shape(local), {depth: b.top - lo, bevelEnabled: false});
    g.rotateX(-Math.PI / 2); g.rotateY(turn);
    if (/stone/i.test(b.spec.finish)) wallUV(g);
    // The lids are the underside, plastered like the walls, then the roof.
    const lids = g.groups[0], half = lids.count / 2; lids.count = half; lids.materialIndex = 1; g.addGroup(lids.start + half, half, 0);
    const roof = NB_ROOF[b.spec.roof || 'white'] || ROOF;
    const body = new THREE.Mesh(g, [roof, {stone: VM.masonry, limedStone: VM.limedStone}[b.spec.finish] || wallMat]);
    body.position.y = lo; body.castShadow = body.receiveShadow = true; group.add(body);
    // Parapet with its coping on the edges open to the sky.
    const ph = b.spec.parapet != null ? b.spec.parapet : 0.3;
    if (ph > 0) for (const e of E) {
      const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2;
      if (e.len < 0.2 || buried(b, e, mx, my, b.top + ph - 0.1) || level(b, e, mx, my)) continue;
      const [x, y] = [mx - e.nx * 0.09, my - e.ny * 0.09];
      box(wallMat, x, y, b.top + ph / 2, e.ang, e.len, ph, 0.18);
      if (b.spec.coping === 'terracotta') box(NB.tile, x, y, b.top + ph + 0.025, e.ang, e.len + 0.1, 0.05, 0.42);
      else bucket(wallMat).add(UNIT_CYL, vmat(x, y, b.top + ph, e.ang, 0.09, e.len, 0.09, 0, Math.PI / 2));
    }
    // Corner stones, long and short in turn, on the corners open to the air.
    if (b.spec.quoins) E.forEach((e, i) => {
      const f = E[(i + 1) % E.length]; if (e.len < 1.2 || f.len < 1.2 || e.dx * f.dy - e.dy * f.dx < .5) return;
      for (let z = lo, k = 0; z < b.top + ph; z += .34, k++) for (const [q, sg, x, y] of [[e, -1, ...e.b], [f, 1, ...f.a]]) {
        const l = (k % 2) === (q === e ? 0 : 1) ? .62 : .32, mx = x + sg * q.dx * l / 2, my = y + sg * q.dy * l / 2;
        if (!buried(b, q, mx, my, z)) box(NB.quoin, mx + q.nx * .01, my + q.ny * .01, z + .16, q.ang, l, .3, .06);
      }
    });
    for (const o of b.spec.openings || []) {
      const run = o.pos ? nbFacadeAt(b.poly, o.pos) : nbFacade(b.poly, o.face, o.at); if (!run) continue;
      const p = nbAlong(run, (run.u != null ? run.u : o.u != null ? o.u : 0.5) * run.len), e = p.e, z = zr + o.z, w = o.w || 0.8, h = o.h || 1.1;
      if (buried(b, e, p.x, p.y, z + 0.3)) continue;
      const at = d => [p.x + e.nx * d, p.y + e.ny * d];
      const frame = NB_FRAMES[o.frame || desc.frame || 'white'] || VM.frame;
      const kind = o.kind || 'window';
      if (kind === 'arch' || kind === 'loggia') {
        // Dark opening into the depth of the wall; arches get a round head, flattened when wider than tall.
        const head = kind === 'arch' ? Math.min(w, h) / 2 : 0, half = w / 2;
        const deep = o.color ? nbColour(o.color) : NB.recess;
        // A walled-up arch sits back in its opening: the reveal shows around its top.
        if (o.color && head) {
          bucket(NB.reveal).add(UNIT_CYL, vmat(...at(0.0), z + h - head, e.ang, half + .12, 0.06, head + .14, Math.PI / 2));
          box(NB.reveal, p.x - e.dx * .07 + e.nx * 0, p.y - e.dy * .07 + e.ny * 0, z + (h - head) / 2, e.ang, w + .1, h - head, 0.06);
        }
        box(deep, ...at(0.01), z + (h - head) / 2, e.ang, w, h - head, 0.06);
        if (head) bucket(deep).add(UNIT_CYL, vmat(...at(0.01), z + h - head, e.ang, half, 0.06, head, Math.PI / 2));
        if (kind === 'loggia' && !o.bare) box(o.rail === 'wood' ? VM.wood : wallMat, ...at(0.08), z + 0.5, e.ang, w, 1.0, 0.16);
        continue;
      }
      box(frame, ...at(0.05), z + h / 2, e.ang, w + 0.22, h + 0.22, 0.04);
      if (kind === 'door') {
        box(shutterOf(o), ...at(0.08), z + h / 2, e.ang, w, h, 0.05);
        box(VM.frame, ...at(0.3), z - 0.06, e.ang, w + 0.4, 0.12, 0.6);
      } else {
        box(o.glass ? nbColour(o.glass) : glass, ...at(0.075), z + h / 2, e.ang, w, h, 0.04);
        box(VM.frame, ...at(0.1), z - 0.05, e.ang, w + 0.34, 0.07, 0.16);
        if (o.shutters === 'open') for (const sg of [-1, 1]) box(shutterOf(o), p.x + e.dx * sg * (w / 2 + 0.25) + e.nx * 0.09, p.y + e.dy * sg * (w / 2 + 0.25) + e.ny * 0.09, z + h / 2, e.ang, w / 2, h, 0.035);
        if (o.shutters === 'closed') box(shutterOf(o), ...at(0.1), z + h / 2, e.ang, w, h, 0.035);
        else casement(o.sash || desc.sash ? nbColour(o.sash || desc.sash) : NB.sash, at, e, z, w, h);
      }
      windows.push({x: p.x + e.nx * 0.06, y: p.y + e.ny * 0.06, z: z + h / 2, ang: e.ang, w, h});
    }
    for (const c of b.spec.cladding || []) {
      const run = nbFacade(b.poly, c.face, c.at); if (!run) continue;
      const p0 = nbAlong(run, c.u0 * run.len), p1 = nbAlong(run, c.u1 * run.len), e = p0.e;
      const len = Math.hypot(p1.x - p0.x, p1.y - p0.y), hh = c.z1 - c.z0;
      const cg = new THREE.BoxGeometry(len, hh, 0.05), uv = cg.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * len, uv.getY(k) * hh);
      const m = new THREE.Mesh(cg, VM.masonry);
      m.position.copy(V((p0.x + p1.x) / 2 + e.nx * 0.03, (p0.y + p1.y) / 2 + e.ny * 0.03, zr + (c.z0 + c.z1) / 2)); m.rotation.y = e.ang;
      m.receiveShadow = true; group.add(m);
    }
    for (const a of b.spec.balconies || []) {
      const run = nbFacade(b.poly, a.face, a.at); if (!run) continue;
      const p = nbAlong(run, a.u * run.len), e = p.e, z = zr + a.z, d = a.d || 1.2, w = a.w || 2.4;
      const at = (u, k) => [p.x + e.dx * u + e.nx * k, p.y + e.dy * u + e.ny * k];
      box(wallMat, ...at(0, d / 2), z - 0.09, e.ang, w, 0.18, d);
      if (a.floor === 'wood') box(VM.wood, ...at(0, d / 2), z + 0.01, e.ang, w - 0.1, 0.03, d - 0.1);
      const rail = a.rail === 'wood' ? VM.wood : wallMat;
      box(rail, ...at(0, d - 0.07), z + 0.5, e.ang, w, 1.0, 0.14);
      for (const sg of [-1, 1]) box(rail, ...at(sg * (w / 2 - 0.07), d / 2), z + 0.5, e.ang, 0.14, 1.0, d);
    }
    for (const a of b.spec.awnings || []) {
      const run = nbFacade(b.poly, a.face, a.at); if (!run) continue;
      const p = nbAlong(run, a.u * run.len), e = p.e, d = a.d || 1.4;
      box(a.color ? nbColour(a.color) : NB.canvas, p.x + e.nx * d / 2, p.y + e.ny * d / 2, zr + a.z - d * 0.09, e.ang, a.w || 3, 0.03, d, -0.18);
    }
  }

  // Pergolas: posts, beams and a covering of planks, reed, stretched cloth or bare frame.
  for (const pg of desc.pergolas || []) {
    let poly = pg.poly ? nbCCW(pg.poly) : pg.block ? (blocks.find(b => b.id === pg.block) || {}).poly : nbCCW(pts);
    if (!poly) continue;
    for (const c of pg.clip || []) poly = nbClip(poly, c);
    if (pg.inset) poly = offsetPoly(nbCCW(poly), -pg.inset);
    if (poly.length < 3) continue;
    poly = nbCCW(poly);
    const mat = pg.kind === 'frame' ? nbColour(pg.color || '#f2f0ea') : pg.kind === 'reed' ? VM.reed : nbColour(pg.color || '#8c8b86');
    const fd = pg.toward ? NB_DIRS[pg.toward] * Math.PI / 180 : 0, fx = Math.cos(fd), fy = Math.sin(fd);
    const proj = poly.map(([x, y]) => x * fx + y * fy), p0 = Math.min(...proj), span = Math.max(...proj) - p0 || 1;
    const zAt = (x, y) => zr + pg.top - (pg.fall || 0) * ((x * fx + y * fy) - p0) / span;
    const E = nbEdges(poly);
    const postMat = pg.posts === 'pier' ? wallMat : pg.posts === 'white' ? VM.frame : pg.posts === 'iron' ? NB.iron : pg.kind === 'frame' ? mat : VM.wood;
    // Posts along the free edges; edges against the house rest on its walls.
    for (const e of E) {
      const n = Math.max(1, Math.ceil(e.len / 3.2)), pw = pg.posts === 'pier' ? .45 : pg.posts === 'iron' ? .07 : .12;
      for (let k = 0; k <= n; k++) {
        const x = e.a[0] + e.dx * e.len * k / n, y = e.a[1] + e.dy * e.len * k / n;
        if (closed.some(b => b.top > zAt(x, y) - .5 && polyDist(x, y, b.poly) < 0.45)) continue;
        const under = blockAt(x - e.nx * .35 + e.dx * (k ? k === n ? -.35 : 0 : .35), y - e.ny * .35 + e.dy * (k ? k === n ? -.35 : 0 : .35)), zb = under ? under.top : foot, zt = zAt(x, y);
        if (zt - zb < 0.5) continue;
        box(postMat, x - e.nx * pw * .65, y - e.ny * pw * .65, (zb + zt) / 2, e.ang, pw, zt - zb, pw);
      }
      if (pg.posts === 'pier') { const zm = zAt((e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2); box(wallMat, (e.a[0] + e.b[0]) / 2 - e.nx * .2, (e.a[1] + e.b[1]) / 2 - e.ny * .2, zm - .3, e.ang, e.len, .6, .4); }
      if (pg.kind === 'cloth') continue;
      const mx = (e.a[0] + e.b[0]) / 2 - e.nx * 0.08, my = (e.a[1] + e.b[1]) / 2 - e.ny * 0.08;
      const dz = zAt(e.b[0], e.b[1]) - zAt(e.a[0], e.a[1]);
      box(postMat, mx, my, zAt(mx, my) - 0.08, e.ang, Math.hypot(e.len, dz), 0.15, 0.12, 0, Math.atan2(dz, e.len));
    }
    if (pg.kind === 'cloth') {
      // One stretched sheet.
      const cg = new THREE.ExtrudeGeometry(shape(poly), {depth: .04, bevelEnabled: false}); cg.rotateX(-Math.PI / 2);
      const p = cg.attributes.position;
      for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + zAt(p.getX(k), -p.getZ(k)));
      cg.computeVertexNormals();
      const cm = new THREE.Mesh(cg, mat); cm.castShadow = cm.receiveShadow = true; group.add(cm);
      continue;
    }
    // Covering laid in strips across the slope direction (or across the longest edge).
    const main = E.slice().sort((p, q) => q.len - p.len)[0];
    const sa = pg.toward ? fd : main.ang + Math.PI / 2, sx = Math.cos(sa), sy = Math.sin(sa);
    const ox = -sy, oy = sx, offs = poly.map(([x, y]) => x * ox + y * oy), o0 = Math.min(...offs), o1 = Math.max(...offs);
    const step = pg.kind === 'frame' ? 0.9 : pg.kind === 'reed' ? 0.5 : 0.21;
    // Slats lie edge to edge under pale battens.
    const batten = pg.kind === 'slats' ? nbMat('b' + pg.color, () => vlam(new THREE.Color(pg.color || '#8c8b86').lerp(new THREE.Color(0xffffff), .3).getHex())) : null;
    let strip = 0;
    for (let o = o0 + step / 2; o < o1; o += step) {
      // Strip = line {p : p.o = o} inside the polygon.
      const hits = [];
      for (const e of E) {
        const da = e.a[0] * ox + e.a[1] * oy - o, db = e.b[0] * ox + e.b[1] * oy - o;
        if ((da > 0) === (db > 0)) continue;
        const t = da / (da - db), x = e.a[0] + (e.b[0] - e.a[0]) * t, y = e.a[1] + (e.b[1] - e.a[1]) * t;
        hits.push(x * sx + y * sy);
      }
      if (hits.length < 2) continue;
      const t0 = Math.min(...hits) + 0.05, t1 = Math.max(...hits) - 0.05;
      const ax = ox * o + sx * t0, ay = oy * o + sy * t0, bx = ox * o + sx * t1, by = oy * o + sy * t1;
      const za = zAt(ax, ay), zb = zAt(bx, by), len = Math.hypot(t1 - t0, zb - za);
      const th = pg.kind === 'frame' ? 0.12 : 0.04, wd = pg.kind === 'frame' ? 0.1 : pg.kind === 'reed' ? step - 0.02 : step + 0.02;
      if (batten && strip++ % 3 === 1) box(batten, (ax + bx) / 2, (ay + by) / 2, (za + zb) / 2 + 0.06, sa, len, .04, .06, 0, Math.atan2(zb - za, t1 - t0));
      box(pg.kind === 'reed' ? VM.reed : mat, (ax + bx) / 2, (ay + by) / 2, (za + zb) / 2 + 0.02, sa, len, th, wd, 0, Math.atan2(zb - za, t1 - t0));
    }
  }

  // Outdoor stairs: solid flight with treads, optional side wall and a landing.
  for (const st of desc.stairs || []) {
    const [x0, y0, z0] = st.from, [x1, y1, z1] = st.to, run = Math.hypot(x1 - x0, y1 - y0), w = st.w || 1;
    const n = Math.max(2, Math.round((zr + z1 - (zr + z0)) / 0.19)), ang = Math.atan2(y1 - y0, x1 - x0);
    const tread = st.tread === 'terracotta' ? NB.tile : st.tread === 'stone' ? VM.stone : st.color ? nbColour(st.color) : wallMat;
    const riser = st.color ? nbColour(st.riser || st.color) : wallMat;
    const sideK = st.wall === 'left' ? 1 : st.wall === 'right' ? -1 : 0, lx = -Math.sin(ang), ly = Math.cos(ang);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, zt = zr + z0 + (z1 - z0) * (k + 1) / n, lo = Math.min(foot, zr + z0 - 0.4);
      box(riser, x, y, (zt + lo) / 2, ang, run / n + 0.01, zt - lo, w);
      box(tread, x, y, zt + 0.015, ang, run / n + 0.03, 0.03, w + 0.04);
      if (sideK) box(wallMat, x + lx * sideK * (w / 2 + 0.08), y + ly * sideK * (w / 2 + 0.08), zt + 0.45, ang, run / n + 0.01, 0.9, 0.16);
    }
    if (st.landing) {
      const [x2, y2] = st.landing, l = Math.hypot(x2 - x1, y2 - y1), a2 = Math.atan2(y2 - y1, x2 - x1), zt = zr + z1, lo = Math.min(foot, zt - 2.5);
      box(wallMat, (x1 + x2) / 2, (y1 + y2) / 2, (zt + lo) / 2, a2, l + w / 2, zt - lo, w);
      box(tread, (x1 + x2) / 2, (y1 + y2) / 2, zt + 0.015, a2, l + w / 2, 0.03, w + 0.04);
    }
  }

  // Garden and courtyard walls, level or sloping from `top` to `topEnd`.
  for (const wl of desc.walls || []) {
    const lens = wl.pts.slice(1).map(([x, y], i) => Math.hypot(x - wl.pts[i][0], y - wl.pts[i][1])), total = lens.reduce((p, q) => p + q, 0), th = wl.w || .25;
    let run = 0;
    for (let i = 1; i < wl.pts.length; i++) {
      const [ax, ay] = wl.pts[i - 1], [bx, by] = wl.pts[i], len = lens[i - 1], ang = Math.atan2(by - ay, bx - ax);
      const topAt = d => zr + wl.top + ((wl.topEnd != null ? wl.topEnd : wl.top) - wl.top) * d / total;
      const za = topAt(run), zb = topAt(run + len), lo = Math.min(foot, za - 1.6, zb - 1.6), mx = (ax + bx) / 2, my = (ay + by) / 2;
      run += len;
      const m = {stone: VM.stone, masonry: VM.masonry}[wl.finish] || (wl.color ? nbColour(wl.color) : wallMat), l = len + th;
      // Upright outline seen from the side, thickened: stones keep their size along the wall.
      const wg = new THREE.ExtrudeGeometry(new THREE.Shape([[-l / 2, lo], [l / 2, lo], [l / 2, zb], [-l / 2, za]].map(p => new THREE.Vector2(...p))), {depth: th, bevelEnabled: false});
      wg.translate(0, 0, -th / 2); wg.rotateY(ang);
      const wm = new THREE.Mesh(wg, m); wm.position.copy(V(mx, my, 0)); wm.castShadow = wm.receiveShadow = true; group.add(wm);
      const slope = Math.atan2(zb - za, len), sl = Math.hypot(l, zb - za);
      if (wl.coping === 'terracotta') box(NB.tile, mx, my, (za + zb) / 2 + .03, ang, sl + .05, .06, th + .12, 0, slope);
      else if (!wl.color) bucket(wallMat).add(UNIT_CYL, vmat(mx, my, (za + zb) / 2, ang, th / 2, sl, th / 2, 0, Math.PI / 2 + slope));
    }
  }
  // Railings: thin iron, white balusters or a timber board, `h` high above `z`.
  for (const r of desc.rails || []) for (let i = 1; i < r.pts.length; i++) {
    const [ax, ay] = r.pts[i - 1], [bx, by] = r.pts[i], len = Math.hypot(bx - ax, by - ay), ang = Math.atan2(by - ay, bx - ax);
    const z = zr + r.z, h = r.h || .95, mx = (ax + bx) / 2, my = (ay + by) / 2, m = r.kind === 'iron' ? NB.iron : r.kind === 'wood' ? VM.wood : VM.frame;
    const [gap, thick] = r.kind === 'iron' ? [1.1, .035] : r.kind === 'wood' ? [9, .1] : [.24, .1];
    box(m, mx, my, z + h, ang, len, r.kind === 'iron' ? .04 : .1, r.kind === 'iron' ? .04 : .18);
    if (r.kind === 'iron') box(m, mx, my, z + h * .5, ang, len, .03, .03);
    if (r.kind === 'wood') { box(m, mx, my, z + h * .5, ang, len, h * .7, .05); continue; }
    for (let k = 0, n = Math.max(1, Math.round(len / gap)); k <= n; k++) box(m, ax + (bx - ax) * k / n, ay + (by - ay) * k / n, z + h / 2, ang, thick, h, thick);
  }
  // Doors and dark openings standing on their own, between two points.
  for (const q of desc.panels || []) {
    const [[ax, ay], [bx, by]] = q.pts;
    box(nbColour(q.color), (ax + bx) / 2, (ay + by) / 2, zr + (q.z0 + q.z1) / 2, Math.atan2(by - ay, bx - ax), Math.hypot(bx - ax, by - ay), q.z1 - q.z0, q.w || .1);
  }

  // Roof equipment, standing on the block under it.
  for (const it of desc.roof || []) {
    const [x, y] = it.at, under = blockAt(x, y), z = it.z != null ? zr + it.z : under ? under.top : zr;
    const ang = ((NB_DIRS[it.facing || 's'] + 90) * Math.PI) / 180, c = Math.cos(ang), sn = Math.sin(ang);
    const off = (u, v) => [x + u * c - v * sn, y + u * sn + v * c];
    if (it.kind === 'solar') {
      // Two collectors leaning on their frame, the tank along their top edge.
      for (const u of [-.55, .55]) box(NB.collector, ...off(u, 0), z + 0.72, ang, 1.04, 0.05, 2.0, 0.7);
      for (const u of [-.9, .9]) box(VM.metal, ...off(u, 0.72), z + 0.65, ang, 0.05, 1.3, 0.05);
      bucket(NB.tank).add(UNIT_CYL, vmat(...off(0, 0.98), z + 1.45, ang, 0.26, 1.7, 0.26, 0, Math.PI / 2));
    } else if (it.kind === 'pv') {
      box(VM.panel, x, y, z + 0.55, ang, 1.7, 0.04, 1.05, 0.45);
      box(VM.metal, ...off(0, 0.35), z + 0.3, ang, 1.6, 0.55, 0.05);
    } else if (it.kind === 'dish') {
      box(VM.metal, x, y, z + 0.45, 0, 0.05, 0.9, 0.05);
      bucket(NB.dish).add(UNIT_CYL, vmat(x, y, z + 0.95, ang, 0.38, 0.04, 0.38, -1.0));
    } else if (it.kind === 'chimney') {
      const m = it.finish === 'brick' ? NB.brick : wallMat, h = it.h || 1.1;
      box(m, x, y, z + h / 2, 0, 0.6, h, 0.6);
      box(m, x, y, z + h + 0.04, 0, 0.8, 0.08, 0.8);
      box(m, x, y, z + h + 0.2, 0, 0.3, 0.25, 0.3);
      box(m, x, y, z + h + 0.36, 0, 0.6, 0.07, 0.6);
    } else if (it.kind === 'ac') {
      box(NB.ac, x, y, z + 0.33, ang, 0.85, 0.62, 0.35);
    } else if (it.kind === 'patio') {
      // Opening onto a tiled court below: a white kerb around the red floor.
      const sx = it.size[0], sy = it.size[1], h = it.h || .3, a = (it.deg || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      box(NB.patio, x, y, z + .03, a, sx, .04, sy);
      for (const [u, v, w, d] of [[0, sy / 2, sx + .3, .2], [0, -sy / 2, sx + .3, .2], [sx / 2, 0, .2, sy], [-sx / 2, 0, .2, sy]]) box(wallMat, x + u * ca - v * sa, y + u * sa + v * ca, z + h / 2, a, w, h, d);
    }
  }

  // Vines lying over a pergola, `vines` leaves clusters per square metre.
  for (const pg of desc.pergolas || []) if (pg.vines) {
    const xs = pg.poly.map(p => p[0]), ys = pg.poly.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, d = Math.max(...ys) - y0;
    for (let k = 0; k < w * d * pg.vines; k++) {
      const x = x0 + rnd() * w, y = y0 + rnd() * d, r = .06 + rnd() * .1;
      if (!inPoly([x, y], pg.poly) || Math.sin(x * 1.1) + Math.cos(y * 1.3 + x * .5) < .25) continue;
      bucket(VM.plant).add(LUMP, vmat(x, y, zr + pg.top + .06 + rnd() * .16, rnd() * 6, r * 1.3, r * .6, r), vcol(pickOf(rnd, LEAF), .6));
    }
  }

  // Climbers spread against the nearest wall.
  for (const pl of desc.plants || []) {
    const [x, y] = pl.at, h = pl.h || 2.5;
    let best = null;
    for (const b of closed) for (const e of nbEdges(b.poly)) { const d = segDist(x, y, e.a, e.b); if (!best || d < best.d) best = {d, e}; }
    const ang = best ? best.e.ang : 0, gz = pl.z != null ? zr + pl.z : hRaw(x, y) - 0.2;
    const ux = Math.cos(ang), uy = Math.sin(ang), nx = uy, ny = -ux;
    for (let j = 0; j < 70; j++) {
      const t = Math.sqrt(j / 70), sp = (rnd() - 0.5) * (0.5 + t * 2.6), k = 0.12 + rnd() * 0.35, r = 0.1 + rnd() * 0.14;
      // Leaves inside, bracts on the outer, sunlit side.
      const c = rnd() < 0.5 + 0.3 * t ? pickOf(rnd, FLOWERS.bougainvillea) : pickOf(rnd, LEAF);
      if (ours(x + ux * sp + nx * k, y + uy * sp + ny * k)) continue;
      bucket(VM.plant).add(LUMP, vmat(x + ux * sp + nx * k, y + uy * sp + ny * k, gz + 0.3 + t * h, ang, r * 1.2, r * 0.85, r * 0.7), vcol(c));
    }
  }

  for (const [m, b] of buckets) {
    const geo = b.build(); if (!geo) continue;
    const mesh = new THREE.Mesh(geo, m); mesh.castShadow = m !== glass && m !== NB.recess; mesh.receiveShadow = true;
    group.add(mesh);
  }
  nbWindows.set(id, windows);
  return group;
}
// Windows of a described house that can be lit at night (null: not described).
function describedWindows(id) { return nbWindows.has(id) ? nbWindows.get(id) : null; }
