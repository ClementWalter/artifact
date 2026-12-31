// Variants drawn from a room-by-room plan (`plan` in variants.json):
// exact partitions, doors, windows, stairs and furniture, in place of the one-room-per-block
// interiors and procedural openings of the other variants. The blocks still give the masses
// (roofs, terraces, picking); their `apertures` replace the procedural windows.
const isPlanned = blocks => blocks.some(b => b.apertures);
// A rectangle may carry a fifth value: its angle about its centre, in degrees.
function inRect(x, y, [x0, y0, x1, y1, turn = 0], m = 0) {
  if (turn) {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, a = -turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    [x, y] = [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
  }
  return x > x0 - m && x < x1 + m && y > y0 - m && y < y1 + m;
}
// Floor height separating ground rooms (up to +5.15 m) from upper-floor rooms (from +6.10 m).
const UPPER_Z = 5.8;
const inRings = (x, y, rings) => inPoly([x, y], rings[0]) && !rings.slice(1).some(h => inPoly([x, y], h));

// Middle of an aperture on the plaster face, its width, and the angle of its wall. Openings of
// axis-aligned walls give `face` and `span`; those of a slanted wall give `at` and `width`.
function apertureFrame(o) {
  if (o.at) return {x: o.at[0], y: o.at[1], width: o.width, angle: Math.atan2(-o.n[0], o.n[1])};
  const mid = (o.span[0] + o.span[1]) / 2, [x, y] = o.n[1] ? [mid, o.face] : [o.face, mid];
  return {x, y, width: o.span[1] - o.span[0], angle: o.n[1] ? 0 : Math.PI / 2};
}
// Apertures of a block that lie on this facade, in the format of facadeWindows (project.js).
function planApertures(b, edge) {
  return b.apertures.flatMap(o => {
    if (edge.nx * o.n[0] + edge.ny * o.n[1] < .99) return [];
    const {x, y, width} = apertureFrame(o), [x0, y0] = edge.at(0);
    const t = (x - x0) * edge.dx + (y - y0) * edge.dy;
    if (Math.abs((x - x0) * edge.nx + (y - y0) * edge.ny) > .05 || t < 0 || t > edge.len) return [];
    return [{t, width, sill: o.z0 - b.z0, top: o.z1 - b.z0, door: o.kind === 'door', french: o.kind === 'open', access: o.access}];
  }).sort((p, q) => p.t - q.t);
}

// Rooms as blocks of their own, for the walk (targets, ceilings, map) and the camera.
const planRoomCache = new WeakMap();
function planRooms(v) {
  if (!planRoomCache.has(v.plan)) planRoomCache.set(v.plan, v.plan.rooms.map(r => ({
    inner: r.poly, wells: [], climb: null,
    b: {id: r.id, use: r.name, z0: r.z, h: r.ceil - r.z + .28, level: r.z > UPPER_Z ? 1 : 0, poly: r.poly, group: 'main',
      apertures: v.blocks.flatMap(b => b.apertures).filter(o => o.rooms[0] === r.id)}
  })));
  return planRoomCache.get(v.plan);
}

// --- Walk ---
// Local frame of a flight: t along the climb from the foot, d to the left of its axis.
function flightLocal(f, x, y) {
  const px = x - f.foot[0], py = y - f.foot[1];
  return [px * f.u[0] + py * f.u[1], py * f.u[0] - px * f.u[1]];
}
const flightPoint = (f, t, d) => [f.foot[0] + f.u[0] * t - f.u[1] * d, f.foot[1] + f.u[1] * t + f.u[0] * d];
const flightHeight = (f, t) => f.z0 + (f.z1 - f.z0) * Math.max(0, Math.min(1, t / f.run));
// Top of the outdoor masonry (steps, landings) within the walker's reach of a point, or null.
function planMasonry(v, x, y, m = walkRadius) {
  let top = null;
  for (const f of v.plan.flights) if (f.outdoor) {
    const [t, d] = flightLocal(f, x, y);
    if (t > -m && t < f.run + m && Math.abs(d) < f.w / 2 + m) top = Math.max(top ?? -9, flightHeight(f, t));
  }
  for (const l of v.plan.landings) if (l.outdoor && inRect(x, y, l.rect, m)) top = Math.max(top ?? -9, l.z);
  return top;
}
// Floors of the plan at a point: rooms, landings and doorways, then the flights as ramps that
// run past both ends so that they overlap the floors they join.
function planFloors(v, x, y) {
  const out = v.plan.floors.filter(f => f.polys.some(p => inRings(x, y, p))).map(f => f.z);
  for (const f of v.plan.flights) {
    const [t, d] = flightLocal(f, x, y), over = walkRadius + .08;
    if (t > -over && t < f.run + over && Math.abs(d) < f.w / 2 - walkRadius) out.push(flightHeight(f, t));
  }
  return out;
}

// --- Drawing ---
// Boxes in plan coordinates: along u from t0 to t1, across from d0 to d1.
function flightBox(builder, f, t0, t1, d0, d1, z0, z1, color) {
  const [x, y] = flightPoint(f, (t0 + t1) / 2, (d0 + d1) / 2);
  builder.add('box', x, y, (z0 + z1) / 2, t1 - t0, d1 - d0, z1 - z0, Math.atan2(f.u[1], f.u[0]), color);
}
// A guard that follows the slope of a flight, from z0+low to z0+high above the treads.
function flightGuard(builder, f, d0, d1, low, high) {
  const P = (t, d, z) => V(...flightPoint(f, t, d), z), zl = f.base ?? null;
  const bottom = t => zl !== null ? zl : flightHeight(f, t) + low, top = t => flightHeight(f, t) + high, a = 0, b = f.run;
  builder.quad(P(a, d0, bottom(a)), P(b, d0, bottom(b)), P(b, d0, top(b)), P(a, d0, top(a)));
  builder.quad(P(b, d1, bottom(b)), P(a, d1, bottom(a)), P(a, d1, top(a)), P(b, d1, top(b)));
  builder.quad(P(a, d0, top(a)), P(b, d0, top(b)), P(b, d1, top(b)), P(a, d1, top(a)));
  builder.quad(P(a, d1, bottom(a)), P(a, d0, bottom(a)), P(a, d0, top(a)), P(a, d1, top(a)));
  builder.quad(P(b, d0, bottom(b)), P(b, d1, bottom(b)), P(b, d1, top(b)), P(b, d0, top(b)));
}
// A rectangle may carry a fifth value: its angle about its centre, in degrees.
function rectBox(builder, [x0, y0, x1, y1, turn = 0], z0, z1, color) {
  builder.add('box', (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, turn * Math.PI / 180, color);
}
function rectCorners([x0, y0, x1, y1, turn = 0]) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, c = Math.cos(turn * Math.PI / 180), s = Math.sin(turn * Math.PI / 180);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
}
// Horizontal face from rings, UVs in metres divided by `tile`.
function planFace(polys, z, material, info, tile = 1.2) {
  return polys.map(([outer, ...holes]) => {
    const s = shape(outer);
    holes.forEach(h => s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(0, z, 0);
    const P = g.attributes.position, uv = [];
    for (let i = 0; i < P.count; i++) uv.push(P.getX(i) / tile, -P.getZ(i) / tile);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.userData = info; return m;
  });
}
const planInfo = (v, b) => ({kind: 'block', variant: v.key, id: b.id, use: b.use, level: b.level});

// Facades of a block: its masonry faces in small shaded panels, their air side on the right.
function planFacade(v, b, others) {
  const points = [], colors = [], uvs = [];
  for (const [x0, y0, x1, y1, z0, z1] of b.faces) {
    const len = Math.hypot(x1 - x0, y1 - y0), dx = (x1 - x0) / len, dy = (y1 - y0) / len, edge = {nx: dy, ny: -dx};
    const cols = Math.ceil(len / .8), rows = Math.ceil((z1 - z0) / .8);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const s = [i, i + 1].map(k => len * k / cols), z = [j, j + 1].map(k => z0 + (z1 - z0) * k / rows);
      const P = (a, c) => V(x0 + dx * s[a], y0 + dy * s[a], z[c]);
      for (const [a, c] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        const p = P(a, c), tint = plasterShade(p, edge, b, others);
        points.push(p.x, p.y, p.z); colors.push(tint, tint, tint * .99); uvs.push(s[a], z[c]);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, shadedWalls.main); m.castShadow = m.receiveShadow = true;
  return m;
}
// Guard rails below +6 m or outside every upper block belong to exterior stairs and balconies.
function isOutdoorGuard(v, g) {
  if (g.z0 < 6) return true;
  const cx = (g.rect[0] + g.rect[2]) / 2, cy = (g.rect[1] + g.rect[3]) / 2;
  return !v.blocks.some(b => b.level && inPoly([cx, cy], b.poly));
}

// Joinery of an aperture, in the frame of its facade: t along, d outward from the plaster face.
function planJoinery(o, b, fb, glass, ext) {
  const {x, y, width: w, angle} = apertureFrame(o), h = o.z1 - o.z0, mid = (o.z0 + o.z1) / 2, paint = finish.blue;
  const ux = Math.cos(angle), uy = Math.sin(angle), at = (t, d) => [x + ux * t + o.n[0] * d, y + uy * t + o.n[1] * d];
  const box = (t, d, z, ww, dd, hh, color, to = fb) => to.add('box', ...at(t, d), z, ww, dd, hh, angle, color);
  const extBox = (t, d, z, ww, dd, hh, color) => ext.box(...at(t, d), z, ww, dd, hh, angle, color);
  addStoneSurround(ext, x, y, ux, uy, o.n[0], o.n[1], angle, w, o.z0, o.z1, o.kind === 'window');
  const frame = () => {
    for (const s of [-1, 1]) box(s * (w / 2 - .03), -REVEAL, mid, .06, .08, h, paint);
    box(0, -REVEAL, o.z1 - .03, w, .08, .06, paint);
  };
  frame();
  if (o.kind === 'door') {
    // Leaf folded back against the inner reveal, on the side away from the room's middle.
    box(-(w / 2 - .06), -REVEAL - .03 - .1, mid - .02, .05, .2, h - .08, paint);
    extBox(0, .02, o.z0 - .03, w + .22, .3, .06, finish.surround);
  } else if (o.kind === 'open') {
    // Glazed panels slid behind one another at both ends: the facade stands open.
    const pw = Math.min(.95, w * .22);
    for (const s of [-1, 1]) for (const k of [0, 1]) {
      const t = s * (w / 2 - .06 - pw / 2), d = -REVEAL - .05 - k * .05;
      for (const e of [-1, 1]) box(t + e * (pw / 2 - .025), d, mid, .05, .04, h - .1, paint);
      for (const z of [o.z0 + .04, o.z1 - .08]) box(t, d, z, pw, .04, .07, paint);
      box(t, d, mid, pw - .1, .012, h - .2, 0xffffff, glass);
    }
    extBox(0, .0, o.z0 + .004, w + .18, .5, .012, finish.surround);
  } else {
    const lights = Math.max(1, Math.round(w / .8));
    box(0, -REVEAL, o.z0 + .03, w, .08, .06, paint);
    for (let i = 1; i < lights; i++) box(-w / 2 + w * i / lights, -REVEAL, mid, .05, .06, h, paint);
    box(0, -REVEAL, mid + .1, w - .1, .045, .04, paint);
    box(0, -REVEAL, mid, w - .1, .012, h - .1, 0xffffff, glass);
    // Louvered shutters folded back outside the stone surround, where the wall beside the window is free.
    const sw = Math.min(.5, w / 2), gap = .14;
    for (const s of [-1, 1]) {
      const end = at(s * (w / 2 + gap + sw), 0), taken = b.apertures.some(q => {
        const f = apertureFrame(q);
        return q !== o && Math.hypot(end[0] - f.x, end[1] - f.y) < f.width / 2 + .12 && Math.abs((f.x - x) * o.n[0] + (f.y - y) * o.n[1]) < .01;
      });
      if (taken || !inPoly(at(s * (w / 2 + gap + sw), -.05), b.poly) || inPoly(at(s * (w / 2 + gap + sw), .05), b.poly)) continue;
      const cx = s * (w / 2 + gap + sw / 2);
      extBox(cx, .045, mid, sw, .06, h, paint);
      for (const dz of [-.34, .34]) extBox(cx, .082, mid + dz * h / 1.3, sw - .05, .028, .065, paint);
      for (let slat = -2; slat <= 2; slat++) extBox(cx, .08, mid + slat * h * .14, sw - .09, .012, .018, finish.shadow);
    }
  }
}
// Masses, facades, roofs, joinery and outdoor stairs of a planned variant.
function drawPlan(v) {
  for (const b of v.blocks) {
    const info = planInfo(v, b), roof = b.z0 + b.h, facade = planFacade(v, b, v.blocks.filter(o => o !== b));
    facade.userData = info; house.add(facade);
    planFace(b.roof, roof, walls.main, info, 1).forEach(m => { m.castShadow = true; house.add(m); });
    if (!b.level) {
      const base = prism(b.poly, site.lowZ - 1.0, b.z0, foundationMaterial); wallUV(base.geometry);
      const sides = base.geometry.groups[1]; base.geometry.setDrawRange(sides.start, sides.count);
      base.userData = info; house.add(base);
    }
    const batch = detailBatch(info), fb = meshBuilder(), glass = meshBuilder();
    for (const edge of facadeEdges(b.poly)) roofParapet(edge, b, v, null, batch);
    addQuoins(b, v, batch);
    for (const s of v.pergolas) if (s.id === b.id) pergola(s, roof, batch);
    for (const o of b.apertures) planJoinery(o, b, fb, glass, batch);
    batch.add();
    for (const [builder, material, shadow] of [[fb, interiorMats.furniture, true], [glass, interiorMats.glass, false]]) {
      const m = builder.mesh(material, info, shadow); if (m) house.add(m);
    }
  }
  const info = planInfo(v, v.blocks.find(b => !b.level && b.z0 > 4) || v.blocks[0]), plaster = meshBuilder(), treads = detailBatch(info), body = detailBatch(info);
  for (const f of v.plan.flights.filter(f => f.outdoor)) {
    const go = f.run / f.count, angle = Math.atan2(f.u[1], f.u[0]);
    for (let i = 0; i < f.count; i++) {
      const z = f.z0 + (f.z1 - f.z0) * (i + 1) / f.count, [x, y] = flightPoint(f, (i + .5) * go, 0);
      body.box(x, y, (f.base + z - .04) / 2, go, f.w, z - .04 - f.base, angle, finish.lime);
      treads.box(x, y, z - .02, go + .02, f.w, .04, angle, finish.sill);
    }
    for (const s of f.rails) flightGuard(plaster, f, s * f.w / 2, s * (f.w / 2 + .15), 0, .8);
  }
  for (const l of v.plan.landings.filter(l => l.outdoor)) {
    const [x0, y0, x1, y1, turn = 0] = l.rect, x = (x0 + x1) / 2, y = (y0 + y1) / 2, a = turn * Math.PI / 180;
    const w = x1 - x0, d = y1 - y0;
    body.box(x, y, (l.under + l.z - .04) / 2, w, d, l.z - .04 - l.under, a, finish.lime);
    treads.box(x, y, l.z - .02, w, d, .04, a, finish.sill);
    if (l.railing === 'iron') {
      const ca = Math.cos(a), sa = Math.sin(a), iron = srgbHex(0x282726), h = .96;
      const pt = (lx, ly) => [x + lx * ca - ly * sa, y + lx * sa + ly * ca];
      for (const rz of [l.z + h, l.z + .10]) {
        body.box(...pt(0, -d / 2 + .03), rz, w, .035, .035, a, iron);
        for (const s of [-1, 1]) body.box(...pt(s * (w / 2 - .03), 0), rz, .035, d, .035, a, iron);
      }
      const nx = Math.max(4, Math.round(w / .17)), ny = Math.max(3, Math.round(d / .17));
      for (let i = 0; i <= nx; i++) body.box(...pt(-w / 2 + .03 + (w - .06) * i / nx, -d / 2 + .03), l.z + h / 2, .022, .022, h, a, iron);
      for (const s of [-1, 1]) for (let j = 1; j <= ny; j++) body.box(...pt(s * (w / 2 - .03), -d / 2 + .03 + (d - .06) * j / ny), l.z + h / 2, .022, .022, h, a, iron);
    }
  }
  for (const g of v.plan.guards.filter(g => isOutdoorGuard(v, g))) {
    const [x0, y0, x1, y1, turn = 0] = g.rect;
    body.box((x0 + x1) / 2, (y0 + y1) / 2, (g.z0 + g.z1) / 2, x1 - x0, y1 - y0, g.z1 - g.z0, turn * Math.PI / 180, finish.lime);
  }
  for (const o of v.plan.outdoor) if (o.kind === 'shower') {
    // Outdoor shower on the wall: a flagstone, a pipe and its rose.
    const [x, y] = o.at;
    treads.box(x, y - .45, o.z + .03, .9, .9, .06, 0, finish.sill);
    for (const [dy, z, d, h] of [[-.04, 1.1, .035, 2.2], [-.2, 2.2, .36, .035], [-.36, 2.17, .16, .03]])
      treads.box(x, y + dy, o.z + z, h === .03 ? .16 : .035, d, h, 0, finish.brass);
  }
  const m = plaster.mesh(walls.main, info); if (m) house.add(m);
  treads.add(); body.add();
}

// Furniture pieces against a wall frame (furnisher of interiors.js); `h` is the room's clear height.
const PLAN_PIECES = {
  bed(f, h, w) { f.bed(0, w, 1.95, w > 1.4 ? palette.sea : palette.ochre); },
  nightstand(f) { f.box(0, .22, .25, .36, .36, .5, palette.oak); f.lamp(0, .22, .5); },
  bunk(f, h, i) {
    f.bed(0, .9, 1.95, [palette.indigo, palette.ochre, palette.sea][i % 3]);
    f.box(0, 1.0, 1.6, 1.0, 1.95, .12, palette.plinth);
    f.box(0, 1.0, 1.74, .9, 1.9, .16, palette.linen);
    f.box(0, 1.4, 1.84, .94, .7, .05, [palette.clay, palette.olive, palette.indigo][i % 3]);
    for (const s of [-1, 1]) f.box(s * .47, 1.95, .8, .05, .05, 1.6, palette.oak);
  },
  sofa(f, h, w) { f.sofa(0, 0, w); },
  rug(f, h, w, d) { f.rug(0, 0, w, d, palette.indigo); },
  low(f) { f.box(0, 0, .2, 1.0, .55, .4, palette.walnut); f.box(.2, 0, .43, .3, .22, .06, bookColors[0]); },
  armchair(f) { f.armchair(0, .45, 0); },
  shelf(f, h, w) { f.shelf(0, w, 2.0); },
  store(f, h, w) {
    f.shelf(0, w, 1.8, 0, false);
    for (let i = 0; i < 4; i++) f.box(-w / 2 + (i + .5) * w / 4, .16, .6 + (i % 2) * .72, .34, .26, .24, [palette.rush, palette.linen][i % 2]);
  },
  wardrobe(f, h, w) {
    f.box(0, .28, 1.05, w, .56, 2.1, palette.plinth);
    for (let i = 0; i < Math.round(w / .5); i++) f.box(-w / 2 + (i + .5) * .5, .575, 1.05, .46, .02, 2.0, palette.linen);
  },
  desk(f, h, w) { f.box(0, .27, .73, w, .5, .04, palette.oak); for (const s of [-1, 1]) f.box(s * (w / 2 - .05), .27, .35, .05, .46, .71, palette.oak); f.box(0, .85, .24, .42, .42, .48, palette.rush); },
  fridge(f) { f.box(0, .33, .95, .6, .62, 1.9, 0xf2f2ee); f.box(.24, .65, 1.05, .03, .03, .7, 0x8a8f90); },
  washer(f) { f.box(0, .32, .43, .6, .6, .86, 0xf2f2ee); f.box(0, .63, .45, .32, .02, .32, 0x5a666a); },
  basin(f, h, w) { f.box(0, .24, .42, w, .46, .84, palette.oak); f.box(0, .24, .86, w + .02, .48, .05, palette.stone); f.box(0, .03, 1.5, w * .8, .03, .8, 0x8fa4a8); },
  toilet(f) { f.box(0, .1, .55, .4, .2, 1.1, palette.plinth); f.box(0, .42, .36, .36, .5, .1, 0xf7f6f1); f.box(0, .4, .18, .26, .4, .3, 0xf7f6f1); },
  // The tray is centred on its point and stepped over.
  shower(f) { f.box(0, 0, .03, .8, .8, .06, palette.stone); },
  table(f, h, w, d) { f.table(0, 0, w, d, true); },
  pendant(f, h) { f.pendant(0, 0, h); },
  lamp(f) { f.floorLamp(0, 0); },
  plant(f) { f.plant(0, 0); },
  counter(f, h, w) {
    f.box(0, .31, .43, w, .62, .86, 0xe9e3d6); f.box(0, .32, .885, w + .02, .65, .04, palette.stone);
    f.box(0, .15, 1.6, w * .8, .28, .04, palette.oak);
    if (w > 3) { f.box(-w / 4, .33, .91, .5, .4, .02, 0xb9b6ae); f.box(w / 6, .33, .92, .6, .5, .03, palette.iron); }
    for (let i = 0; i < 7; i++) f.cyl(-w * .34 + i * w * .11, .15, 1.69, .045, .14, [palette.clay, palette.linen, palette.olive][i % 3]);
  },
};
// Partitions, floors, ceilings, stair and furniture; furniture footprints go to walkObstacles.
function furnishPlan(v) {
  const {plan} = v, out = [], first = planInfo(v, v.blocks[0]), shell = meshBuilder(), stair = meshBuilder(), infoOf = id => {
    const r = plan.rooms.find(r => r.id === id); return {...first, id: r.id, use: r.name, level: r.z > UPPER_Z ? 1 : 0};
  };
  for (const [x0, y0, x1, y1, z0, z1] of plan.inside) shell.quad(V(x1, y1, z0), V(x0, y0, z0), V(x0, y0, z1), V(x1, y1, z1));
  out.push(shell.mesh(interiorMats.wall, first, false));
  for (const r of plan.rooms) {
    out.push(...planFace([[r.poly]], r.ceil, interiorMats.ceiling, infoOf(r.id)));
    // Beams every 0.7 m across the room's short side.
    const rect = roomRectangle(r.poly), fb = meshBuilder();
    if (rect && rect.wid > 1.2) for (let s = -rect.len / 2 + .35; s < rect.len / 2; s += .7)
      fb.add('box', rect.cx + rect.ax * s, rect.cy + rect.ay * s, r.ceil - .08, .12, rect.wid + .1, .16, Math.atan2(rect.ay, rect.ax), palette.walnut);
    out.push(fb.mesh(interiorMats.furniture, infoOf(r.id), false));
  }
  for (const t of plan.tiles) out.push(...planFace(t.polys, t.z + .008, interiorMats.floor, first));
  for (const c of plan.caps) out.push(...planFace(c.polys, c.z, interiorMats.wall, first));
  // Interior stair: masonry flight, then slabs with a sawtooth underside.
  for (const f of plan.flights.filter(f => !f.outdoor)) {
    const go = f.run / f.count;
    for (let i = 0; i < f.count; i++) {
      const z = f.z0 + (f.z1 - f.z0) * (i + 1) / f.count;
      flightBox(stair, f, i * go, (i + 1) * go, -f.w / 2, f.w / 2, f.base ?? z - .3, z - .03, palette.plinth);
      flightBox(stair, f, i * go - .02, (i + 1) * go, -f.w / 2, f.w / 2, z - .03, z, palette.stone);
    }
    for (const s of f.rails) flightGuard(stair, f, s * (f.w / 2), s * (f.w / 2 + .05), -.3, .9);
  }
  for (const l of plan.landings.filter(l => !l.outdoor)) { rectBox(stair, l.rect, l.under, l.z - .01, palette.plinth); rectBox(stair, l.rect, l.z - .01, l.z + .01, palette.stone); }
  for (const g of plan.guards.filter(g => !isOutdoorGuard(v, g))) rectBox(stair, g.rect, g.z0, g.z1, palette.plinth);
  out.push(stair.mesh(interiorMats.furniture, first, false));
  for (const r of plan.rooms) {
    const log = [], fb = meshBuilder(log), gb = meshBuilder(log);
    for (const q of plan.furniture.filter(q => q.room === r.id)) {
      const a = q.angle * Math.PI / 180, ax = Math.cos(a), ay = Math.sin(a);
      PLAN_PIECES[q.piece](furnisher(fb, gb, {ox: q.at[0], oy: q.at[1], ax, ay, nx: -ay, ny: ax, angle: a, len: 4, depth: 4}, r.z), r.ceil - r.z, ...q.args);
    }
    walkObstacles.push(...log);
    out.push(fb.mesh(interiorMats.furniture, infoOf(r.id), !SMALL), gb.mesh(interiorMats.glow, infoOf(r.id), false));
  }
  return out.filter(Boolean);
}
// The terrace table with its two benches, armchairs and loungers, as furniture of the deck (furniture.js pieces).
function planTerrace(v) {
  for (const o of v.plan.outdoor) if (o.kind !== 'shower') {
    const pieces = furnPieces(planInfo(v, v.blocks.find(b => Math.abs(b.z0 + b.h - o.z) < .05))), [x, y] = o.at, {len, wid, z} = o;
    // Pieces are described with their length along y; `along: 'x'` lays them the other way.
    const box = (dx, dy, h, w, d, t, c) => o.along === 'x' ? pieces.box.put(x + dy, y + dx, z + h, d, w, t, 0, c) : pieces.box.put(x + dx, y + dy, z + h, w, d, t, 0, c);
    if (o.kind === 'lounger') {
      box(0, 0, .3, .62, 1.85, .06, FURN.teak); box(0, -.25, .37, .56, 1.3, .08, FURN.oak); box(0, .7, .5, .56, .5, .08, FURN.oak);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(sx * .26, sy * .8, .14, .05, .05, .28, FURN.teak);
    }
    if (o.kind === 'armchair') {
      box(0, 0, .3, .72, .7, .14, FURN.oak); box(0, -.32, .56, .72, .08, .5, FURN.teak);
      for (const sx of [-1, 1]) box(sx * .34, 0, .3, .06, .7, .56, FURN.teak);
    }
    if (o.kind !== 'table') { pieces.add(); continue; }
    box(0, 0, .74, wid, len, .06, FURN.teak);
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) box(sx * (wid / 2 - .08), sy * (len / 2 - .12), .36, .08, .08, .7, FURN.teak);
      box(sx * (wid / 2 + .35), 0, .44, .34, len - .2, .05, FURN.oak);
      for (const sy of [-1, 1]) box(sx * (wid / 2 + .35), sy * (len / 2 - .35), .21, .28, .06, .42, FURN.oak);
    }
    pieces.add();
  }
}

// --- Map ---
// Rooms, openings and flights of the floor the walker stands on.
function drawPlanMap(g, v, P, path, s, dpr, z) {
  const low = Math.min(...v.plan.floors.map(f => f.z));
  const level = Math.max(...v.plan.floors.map(f => f.z).filter(h => h <= z + .6), low), upper = level > UPPER_Z;
  for (const b of v.blocks) if (upper || !b.level) {
    path(b.poly);
    const standing = b.z0 + b.h > level + .3;
    g.fillStyle = standing ? '#6b6b66' : '#efe6d6'; g.fill(); g.strokeStyle = '#8d8474'; g.lineWidth = 1 * dpr; g.stroke();
  }
  const here = o => (o.z0 > UPPER_Z) === upper || o.rooms.includes('escalier');
  g.fillStyle = '#fbf8f1';
  for (const r of v.plan.rooms) if (r.id === 'escalier' || (r.z > UPPER_Z) === upper) { path(r.poly); g.fill(); }
  for (const o of v.plan.passages) if (here(o)) { path(rectCorners(o.rect)); g.fill(); }
  for (const b of v.blocks) for (const o of b.apertures) if ((o.z0 > UPPER_Z) === upper) {
    path(o.poly || rectCorners(o.rect)); g.fillStyle = o.kind === 'window' ? '#8ab8e6' : '#fbf8f1'; g.fill();
  }
  g.strokeStyle = '#a07d4a'; g.lineWidth = 1 * dpr;
  for (const f of v.plan.flights) if (f.outdoor || (f.z0 > UPPER_Z) === upper || f.id === 'retour') for (let i = 0; i <= f.count; i++) {
    g.beginPath(); g.moveTo(...P(flightPoint(f, f.run * i / f.count, -f.w / 2))); g.lineTo(...P(flightPoint(f, f.run * i / f.count, f.w / 2))); g.stroke();
  }
}
