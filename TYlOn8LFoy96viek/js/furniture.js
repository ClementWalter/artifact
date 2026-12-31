// Outdoor furniture on the roof terraces of the shown variant: a long table and an outdoor
// kitchen on the terrace next to the kitchen, lounge sets under the other pergolas, sun
// loungers and a parasol on the largest open roof, a daybed, potted olives and lemons,
// lanterns. furnitureLayout() plans rectangles on a free-space grid; updateFurniture()
// turns the plan into a few instanced meshes per terrace, added to `house`.
const FURN = {
  teak: 0x9a7452, oak: 0xb08d66, linen: 0xeee8dc, linen2: 0xe2d9c8, lime: 0xfbf7ec,
  marble: 0xe8e3d8, iron: 0x2f2c28, terracotta: 0xb4694a, soil: 0x4a3a2c, bark: 0x6f6050,
  canvas: 0xf1ebdd, rug: 0xd6c8ad, stripe: 0xa98d66, sink: 0x8c8a84, rattan: 0xc39a62,
  accents: [0x3f5d74, 0xc99a4b, 0xb3623f, 0x7b8457, 0x46707a]
};
const FURN_CELL = .2;     // planning grid (m)
const FURN_PARAPET = .38; // clear distance from parapet-bearing roof edges
const FURN_WALL = .65;    // clear distance from walls rising above the terrace (doors)
const furnGeom = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(.5, .5, 1, SMALL ? 8 : 14),
  pot: new THREE.CylinderGeometry(.5, .37, 1, SMALL ? 8 : 14),
  cone: new THREE.ConeGeometry(.5, 1, SMALL ? 8 : 16, 1, true),
  ball: new THREE.IcosahedronGeometry(.5, 1)
};
const furnMaterial = new THREE.MeshLambertMaterial();
const furnCanvas = new THREE.MeshLambertMaterial({side: THREE.DoubleSide});
const furnPose = new THREE.Object3D();
furnPose.rotation.order = 'YXZ';
// Plan footprints of the terrace pieces of the drawn variant, for the walk collisions.
let terraceObstacles = [], terraceObstaclesKey = null;

// Instanced pieces of one geometry: centre (x, y, z), size along (u, height, v), plan angle,
// tilt about the width axis (raises the +v end).
function furnBatch(geometry, material, info) {
  const mats = [], colors = [];
  return {
    put(x, y, z, w, d, h, angle, color, tilt = 0) {
      terraceObstacles.push({x, y, z0: z - h / 2, z1: z + h / 2, hw: w / 2, hd: d / 2, angle});
      furnPose.position.copy(V(x, y, z));
      furnPose.rotation.set(tilt, angle, 0);
      furnPose.scale.set(w, h, d);
      furnPose.updateMatrix();
      mats.push(furnPose.matrix.clone()); colors.push(color);
    },
    add() {
      if (!mats.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, mats.length);
      mats.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, new THREE.Color(colors[i])); });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData = info; house.add(mesh);
    }
  };
}

// Terraces: roofs reachable as terraces (isTerrace) and the roofs flush with them,
// grouped into connected decks of one level.
function terraceDecks(v) {
  const roofs = v.blocks.filter(b => isTerrace(b, v));
  const top = b => b.z0 + b.h;
  const touches = (a, b) => Math.abs(top(a) - top(b)) < .05 &&
    (a.poly.some(p => nearFootprint(p[0], p[1], b.poly, .1)) || b.poly.some(p => nearFootprint(p[0], p[1], a.poly, .1)));
  for (let grew = true; grew;) {
    grew = false;
    for (const b of v.blocks) if (!roofs.includes(b) && roofs.some(r => touches(r, b))) { roofs.push(b); grew = true; }
  }
  const decks = [];
  for (const b of roofs) {
    const joined = decks.filter(d => d.some(r => touches(r, b)));
    const merged = [b, ...joined.flat()];
    for (const d of joined) decks.splice(decks.indexOf(d), 1);
    decks.push(merged);
  }
  return decks.map(blocks => ({blocks, z: top(blocks[0])}));
}

// Entrances of a deck: the top of the roof stair and the terrace side of each French door.
function deckEntrances(v, deck) {
  const stair = roofStairs[v.key], out = [], neighbours = houseNeighbours();
  if (stair && deck.blocks.some(b => b.id === stair.id)) out.push(stairPoint(stair, -.07, -Math.sign(stair.run) * .7));
  for (const b of v.blocks) for (const edge of facadeEdges(b.poly))
    for (const o of facadeWindows(b, edge, v.blocks, neighbours, stair || null)) {
      const p = edge.at(o.t, .6);
      if (o.access === 'terrace' && deck.blocks.some(d => inPoly(p, d.poly))) out.push(p);
    }
  return out;
}
// Cells of the deck grid on the walking routes between its entrances: shortest paths over the
// walkable cells, cheaper near parapets and walls so the routes skirt the furniture area.
function deckRoutes(v, deck, grid, walkable) {
  const {x0, y0, nx, ny} = grid, at = (i, j) => [x0 + (i + .5) * FURN_CELL, y0 + (j + .5) * FURN_CELL];
  const cellOf = ([x, y]) => {
    let best = -1, dist = .5;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const [cx, cy] = at(i, j), d = Math.hypot(cx - x, cy - y);
      if (walkable[j * nx + i] && d < dist) { dist = d; best = j * nx + i; }
    }
    return best;
  };
  // Distance (cells) to the nearest unwalkable cell.
  const gap = new Float32Array(nx * ny).fill(1e9), queue = [];
  for (let c = 0; c < nx * ny; c++) if (!walkable[c]) { gap[c] = 0; queue.push(c); }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], i = c % nx, j = (c - i) / nx;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const n = b * nx + a;
      if (a >= 0 && b >= 0 && a < nx && b < ny && gap[n] > gap[c] + 1) { gap[n] = gap[c] + 1; queue.push(n); }
    }
  }
  const ends = deckEntrances(v, deck).map(cellOf).filter(c => c >= 0), route = new Uint8Array(nx * ny);
  const done = new Set();
  for (const root of ends) {
    if (done.has(root)) continue;
    const cost = new Float32Array(nx * ny).fill(Infinity), from = new Int32Array(nx * ny).fill(-1), open = [root];
    cost[root] = 0;
    while (open.length) {
      let k = 0;
      for (let m = 1; m < open.length; m++) if (cost[open[m]] < cost[open[k]]) k = m;
      const c = open.splice(k, 1)[0], i = c % nx, j = (c - i) / nx;
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        const n = b * nx + a;
        if (a < 0 || b < 0 || a >= nx || b >= ny || !walkable[n]) continue;
        const step = 1 + Math.max(0, gap[n] - 2) * .6;
        if (cost[c] + step < cost[n]) { if (cost[n] === Infinity) open.push(n); cost[n] = cost[c] + step; from[n] = c; }
      }
    }
    for (const e of ends) if (cost[e] < Infinity) {
      done.add(e);
      for (let c = e; c >= 0; c = from[c]) route[c] = 1;
    }
  }
  // A path cell is a walker's centre: furniture keeps a body radius and a margin off it.
  const widened = new Uint8Array(nx * ny), reach = (walkRadius + .1) / FURN_CELL;
  for (let c = 0; c < nx * ny; c++) if (route[c]) {
    const i = c % nx, j = (c - i) / nx;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++)
      if (i + a >= 0 && j + b >= 0 && i + a < nx && j + b < ny && Math.hypot(a, b) <= reach) widened[(j + b) * nx + i + a] = 1;
  }
  return widened;
}
// Free-space grid of a deck: on the roof, clear of parapets, rising walls, the stair and pergola posts.
function deckGrid(v, deck, shade) {
  const xs = deck.blocks.flatMap(b => b.poly.map(p => p[0])), ys = deck.blocks.flatMap(b => b.poly.map(p => p[1]));
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const nx = Math.ceil((Math.max(...xs) - x0) / FURN_CELL), ny = Math.ceil((Math.max(...ys) - y0) / FURN_CELL);
  const z = deck.z, rising = v.blocks.filter(o => o.z0 <= z + .1 && o.z0 + o.h > z + .1);
  const stair = roofStairs[v.key], hasStair = stair && deck.blocks.some(b => b.id === stair.id);
  const posts = shade.filter(s => deck.blocks.some(b => b.id === s.id)).flatMap(s =>
    [-1, 1].flatMap(dx => [-1, 1].map(dy => [s.x + dx * (s.w / 2 - .07), s.y + dy * (s.d / 2 - .08)])));
  const onDeck = (x, y) => deck.blocks.some(b => inPoly([x, y], b.poly));
  const doors = typeof terraceDoorZones === 'function' ? terraceDoorZones(v) : [];
  const ring = Array.from({length: 8}, (_, k) => [Math.cos(k * Math.PI / 4) * FURN_PARAPET, Math.sin(k * Math.PI / 4) * FURN_PARAPET]);
  // free: open floor; band: the strip along a rising wall, kept for a counter against it.
  const free = new Uint8Array(nx * ny), band = new Uint8Array(nx * ny), walkable = new Uint8Array(nx * ny);
  const parapets = deck.blocks.flatMap(b => facadeEdges(b.poly).flatMap(edge =>
    parapetRuns(edge, b, v, hasStair && b.id === stair.id ? stair : null).map(([t0, t1]) => [edge.at(t0), edge.at(t1)])));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + .5) * FURN_CELL, y = y0 + (j + .5) * FURN_CELL;
    walkable[j * nx + i] = onDeck(x, y) && !rising.some(o => nearFootprint(x, y, o.poly, walkRadius)) &&
      !parapets.some(([a, b]) => distanceToSegment(x, y, a, b) < .30 + walkRadius) &&
      !posts.some(p => Math.hypot(x - p[0], y - p[1]) < .05 + walkRadius) ? 1 : 0;
  }
  const routes = deckRoutes(v, deck, {x0, y0, nx, ny}, walkable);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + .5) * FURN_CELL, y = y0 + (j + .5) * FURN_CELL;
    const ok = onDeck(x, y) && ring.every(([dx, dy]) => onDeck(x + dx, y + dy)) &&
      !rising.some(o => nearFootprint(x, y, o.poly, FURN_CELL / 2 + .03)) &&
      !posts.some(p => Math.hypot(x - p[0], y - p[1]) < .22) &&
      !(hasStair && (distanceToSegment(x, y, [stair.x, stair.y], stairPoint(stair, 0, stair.run)) < .8 ||
        Math.hypot(x - stair.x, y - stair.y) < 1.15)) && !doors.some(p => inPoly([x, y], p));
    const wall = rising.some(o => nearFootprint(x, y, o.poly, FURN_WALL));
    free[j * nx + i] = ok && !wall && !routes[j * nx + i] ? 1 : 0;
    band[j * nx + i] = ok && wall && !routes[j * nx + i] ? 1 : 0;
  }
  return {x0, y0, nx, ny, free, band, used: new Uint8Array(nx * ny)};
}
const cellOk = (g, i, j, mask = g.free) => i >= 0 && j >= 0 && i < g.nx && j < g.ny && mask[j * g.nx + i] && !g.used[j * g.nx + i];

// Largest free axis-aligned rectangle (histogram method), optionally inside a window [x0,x1]×[y0,y1].
function freeRect(g, win, mask = g.free) {
  const h = new Array(g.nx).fill(0);
  let best = null;
  for (let j = 0; j < g.ny; j++) {
    for (let i = 0; i < g.nx; i++) {
      const x = g.x0 + (i + .5) * FURN_CELL, y = g.y0 + (j + .5) * FURN_CELL;
      const inside = !win || (x > win[0] && x < win[1] && y > win[2] && y < win[3]);
      h[i] = cellOk(g, i, j, mask) && inside ? h[i] + 1 : 0;
    }
    const stack = [];
    for (let i = 0; i <= g.nx; i++) {
      const cur = i < g.nx ? h[i] : 0;
      while (stack.length && h[stack[stack.length - 1]] >= cur) {
        const top = stack.pop(), height = h[top], left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const area = height * (i - left);
        if (height && (!best || area > best.area)) best = {area, i0: left, i1: i - 1, j0: j - height + 1, j1: j};
      }
      stack.push(i);
    }
  }
  if (!best) return null;
  return {x0: g.x0 + best.i0 * FURN_CELL, x1: g.x0 + (best.i1 + 1) * FURN_CELL,
    y0: g.y0 + best.j0 * FURN_CELL, y1: g.y0 + (best.j1 + 1) * FURN_CELL};
}
function markUsed(g, r) {
  for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
    const x = g.x0 + (i + .5) * FURN_CELL, y = g.y0 + (j + .5) * FURN_CELL;
    const h = FURN_CELL / 2 - .01; // any cell the rectangle reaches
    if (x + h > r.x0 && x - h < r.x1 && y + h > r.y0 && y - h < r.y1) g.used[j * g.nx + i] = 1;
  }
}
// Share of free cells just outside one side of a rectangle (0 = against a wall or parapet).
function openness(g, r, side) {
  let n = 0, k = 0;
  const step = FURN_CELL, out = .3;
  const pts = side === 'x0' || side === 'x1' ?
    Array.from({length: Math.max(1, Math.round((r.y1 - r.y0) / step))}, (_, t) => [side === 'x0' ? r.x0 - out : r.x1 + out, r.y0 + (t + .5) * step]) :
    Array.from({length: Math.max(1, Math.round((r.x1 - r.x0) / step))}, (_, t) => [r.x0 + (t + .5) * step, side === 'y0' ? r.y0 - out : r.y1 + out]);
  for (const [x, y] of pts) {
    const i = Math.floor((x - g.x0) / step), j = Math.floor((y - g.y0) / step);
    k++; if (i >= 0 && j >= 0 && i < g.nx && j < g.ny && (g.free[j * g.nx + i] || g.band[j * g.nx + i])) n++;
  }
  return n / k;
}
// Frame of a rectangle: u along its long side, the back (-v) on its most enclosed long side.
function rectFrame(g, r) {
  const w = r.x1 - r.x0, d = r.y1 - r.y0, cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  let angle, L, S;
  if (w >= d) { L = w; S = d; angle = openness(g, r, 'y0') <= openness(g, r, 'y1') ? 0 : Math.PI; }
  else { L = d; S = w; angle = openness(g, r, 'x1') <= openness(g, r, 'x0') ? Math.PI / 2 : -Math.PI / 2; }
  const c = Math.cos(angle), s = Math.sin(angle);
  // The short side (±u) that is the more enclosed one.
  const uSide = (side) => {
    const [px, py] = [cx + c * side * L / 2, cy + s * side * L / 2];
    return px < r.x0 + .01 ? 'x0' : px > r.x1 - .01 ? 'x1' : py < r.y0 + .01 ? 'y0' : 'y1';
  };
  const endSide = openness(g, r, uSide(-1)) <= openness(g, r, uSide(1)) ? -1 : 1;
  return {cx, cy, angle, L, S, endSide, at: (u, v) => [cx + c * u - s * v, cy + s * u + c * v]};
}
const rectArea = r => r ? (r.x1 - r.x0) * (r.y1 - r.y0) : 0;
const rectSides = r => r ? [Math.max(r.x1 - r.x0, r.y1 - r.y0), Math.min(r.x1 - r.x0, r.y1 - r.y0)] : [0, 0];

let furnDecks = [];
// Largest footprint each set needs (long side, short side), so big roofs keep room for more.
const FURN_SIZE = {dining: [4.6, 2.7], lounge: [3.4, 2.8], loungers: [3.4, 2.4], daybed: [2.7, 1.7], bistro: [2.2, 1.6]};
// Part of r of at most L×S, kept against its enclosed back and end.
function cropRect(g, r, L, S) {
  const f = rectFrame(g, r), l = Math.min(f.L, L), s = Math.min(f.S, S);
  const a = f.at(f.endSide * (f.L - l) / 2 - l / 2, -f.S / 2), b = f.at(f.endSide * (f.L - l) / 2 + l / 2, -f.S / 2 + s);
  return {x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1])};
}
// Layout plan of the variant: [{kind, deck, z, block, rect}] in survey metres.
function furnitureLayout(v) {
  const shade = [].concat(v.pergolas || shadeTerraces[v.key] || []);
  const decks = terraceDecks(v).map(d => Object.assign(d, {grid: deckGrid(v, d, shade)}));
  const plan = [];
  furnDecks = decks;
  const place = (kind, deck, rect, extra = {}) => {
    if (FURN_SIZE[kind]) rect = cropRect(deck.grid, rect, ...FURN_SIZE[kind]);
    markUsed(deck.grid, rect);
    const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
    const block = deck.blocks.find(b => inPoly([cx, cy], b.poly)) || deck.blocks[0];
    plan.push({kind, deck: decks.indexOf(deck), z: deck.z, block: block.id, rect, ...extra});
  };
  // Pergola terraces: the one next to (or named for) the kitchen gets the long table.
  const shaded = shade.map(s => ({s, deck: decks.find(d => d.blocks.some(b => b.id === s.id))})).filter(t => t.deck);
  const kitchenNear = t => v.blocks.some(b => /cuisine|grande table/i.test(b.use) && (b.id === t.s.id ||
    (Math.abs(b.z0 - t.deck.z) < .15 && b.poly.some(p => nearFootprint(p[0], p[1], t.deck.blocks.find(x => x.id === t.s.id).poly, .2)))));
  const bigTable = t => v.blocks.some(b => b.id === t.s.id && /grande table/i.test(b.use));
  shaded.sort((a, b) => (bigTable(b) - bigTable(a)) || (kitchenNear(b) - kitchenNear(a)) || (b.s.w * b.s.d - a.s.w * a.s.d));
  shaded.forEach((t, k) => {
    const {s, deck} = t, g = deck.grid;
    let rect = freeRect(g, [s.x - s.w / 2 - .4, s.x + s.w / 2 + .4, s.y - s.d / 2 - .4, s.y + s.d / 2 + .4]);
    let [L, S] = rectSides(rect);
    if (S < 1.0 || L < 1.8) return;
    if (k === 0) {
      // Outdoor kitchen: elsewhere on the deck if it fits, else a strip on the enclosed side.
      markUsed(g, rect);
      let counter = freeRect(g);
      g.used.fill(0); plan.filter(p => p.deck === decks.indexOf(deck)).forEach(p => markUsed(g, p.rect));
      const [cl, cs] = rectSides(counter);
      const near = counter && Math.hypot((counter.x0 + counter.x1 - rect.x0 - rect.x1) / 2, (counter.y0 + counter.y1 - rect.y0 - rect.y1) / 2) < 4;
      const along = freeRect(g, [rect.x0 - 1, rect.x1 + 1, rect.y0 - 1, rect.y1 + 1], g.band), [bl, bs] = rectSides(along);
      if (near && cl >= 1.7 && cs >= .7) counter = stripOf(g, counter, .7);
      else if (bl >= 1.6 && bs >= .55) counter = along;
      else if (S >= 2.1 + .72) { counter = stripOf(g, rect, .72); rect = shrinkBy(rect, counter); }
      else counter = null;
      [L, S] = rectSides(rect);
      place(S >= 2.1 ? 'dining' : 'bistro', deck, rect, {pergola: s});
      if (counter) place('kitchen', deck, counter);
    } else place(S >= 1.9 ? 'lounge' : 'bistro', deck, rect, {pergola: s});
  });
  // Sun deck on the largest open rectangle left, then a daybed.
  const open = () => decks.map(d => ({deck: d, rect: freeRect(d.grid)})).filter(o => o.rect)
    .sort((a, b) => rectArea(b.rect) - rectArea(a.rect));
  const sunny = open().find(o => { const [L, S] = rectSides(o.rect); return S >= 2.05 && L >= 1.9; });
  if (sunny) place('loungers', sunny.deck, sunny.rect);
  const nook = open().find(o => { const [L, S] = rectSides(o.rect); return S >= 1.55 && L >= 2.15; });
  if (nook) place('daybed', nook.deck, nook.rect);
  // Potted trees in the most enclosed free corners, a lantern beside each.
  decks.forEach((deck, n) => {
    const g = deck.grid, picks = [];
    const cand = [];
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      if (![-1, 0, 1].every(a => [-1, 0, 1].every(b => cellOk(g, i + a, j + b)))) continue;
      let walled = 0;
      for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (!cellOk(g, i + a, j + b)) walled++;
      cand.push({i, j, walled});
    }
    cand.sort((a, b) => b.walled - a.walled || a.j - b.j || a.i - b.i);
    for (const c of cand) {
      if (picks.length >= (SMALL ? 1 : 3)) break;
      if (c.walled < 30 || picks.some(p => Math.hypot(p.i - c.i, p.j - c.j) * FURN_CELL < 1.7)) continue;
      picks.push(c);
    }
    picks.forEach((c, k) => {
      const x = g.x0 + (c.i + .5) * FURN_CELL, y = g.y0 + (c.j + .5) * FURN_CELL;
      place(['lemon', 'olive', 'lavender'][(k + n) % 3], deck, {x0: x - .3, x1: x + .3, y0: y - .3, y1: y + .3});
    });
  });
  return plan;
}
// Strip of the given depth along the more enclosed long side of a rectangle.
function stripOf(g, r, depth) {
  const f = rectFrame(g, r), len = Math.min(f.L, 2.8);
  const [a, b] = [f.at(f.endSide * (f.L - len) / 2 - len / 2, -f.S / 2), f.at(f.endSide * (f.L - len) / 2 + len / 2, -f.S / 2 + depth)];
  return {x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1])};
}
// What is left of r beside a strip taken along one of its full sides.
function shrinkBy(r, s) {
  const out = {...r};
  if (Math.abs(s.y0 - r.y0) < .01 && s.x1 - s.x0 > s.y1 - s.y0) out.y0 = s.y1;
  else if (Math.abs(s.y1 - r.y1) < .01 && s.x1 - s.x0 > s.y1 - s.y0) out.y1 = s.y0;
  else if (Math.abs(s.x0 - r.x0) < .01) out.x0 = s.x1;
  else out.x1 = s.x0;
  return out;
}

// --- Pieces, drawn in the frame of their rectangle (u long side, v towards the open side) ---
function furnPieces(info) {
  const b = {
    box: furnBatch(furnGeom.box, furnMaterial, info), cyl: furnBatch(furnGeom.cyl, furnMaterial, info),
    pot: furnBatch(furnGeom.pot, furnMaterial, info), cone: furnBatch(furnGeom.cone, furnCanvas, info),
    ball: furnBatch(furnGeom.ball, furnMaterial, info), glow: furnBatch(furnGeom.box, litGlass, info)
  };
  b.add = () => Object.values(b).forEach(x => x.add && x.add());
  return b;
}
// Placer bound to a frame: box/cyl/... (u, v, bottom z, w, d, h, color, tilt).
function framed(b, f, z0) {
  const put = kind => (u, v, z, w, d, h, color, tilt = 0, turn = 0) =>
    b[kind].put(...f.at(u, v), z0 + z + h / 2, w, d, h, f.angle + turn, color, tilt);
  return {box: put('box'), cyl: put('cyl'), pot: put('pot'), cone: put('cone'), ball: put('ball'), glow: put('glow')};
}
function lantern(p, u, v, z, s = 1) {
  p.box(u, v, z, .2 * s, .2 * s, .025 * s, FURN.iron);
  for (const a of [-1, 1]) for (const c of [-1, 1]) p.box(u + a * .09 * s, v + c * .09 * s, z, .018 * s, .018 * s, .3 * s, FURN.iron);
  p.glow(u, v, z + .03 * s, .15 * s, .15 * s, .2 * s, 0xf3e2bd);
  p.box(u, v, z + .3 * s, .22 * s, .22 * s, .03 * s, FURN.iron);
  p.cyl(u, v, z + .33 * s, .03 * s, .03 * s, .07 * s, FURN.iron);
}
function chair(p, u, v, face) {
  // face: +1 sits looking towards +v, -1 towards -v; 0.45 m seat.
  for (const a of [-1, 1]) for (const c of [-1, 1]) p.box(u + a * .2, v + c * .19, 0, .04, .04, .43, FURN.teak);
  p.box(u, v, .41, .46, .44, .04, FURN.teak);
  if (!SMALL) p.box(u, v + face * .01, .45, .42, .40, .05, FURN.linen);
  const back = v - face * .2;
  for (const a of [-1, 1]) p.box(u + a * .2, back, .43, .04, .04, .45, FURN.teak);
  p.box(u, back, .62, .44, .03, .22, FURN.teak, -face * .12);
}
function dining(p, f, pergola) {
  const len = Math.min(f.L - 1.1, 3.2), n = Math.max(1, Math.floor(len / .62));
  const both = f.S >= 2.1, tv = both ? 0 : .3;
  p.box(0, tv, .72, len, .95, .05, FURN.oak);
  for (const a of [-1, 1]) for (const c of [-1, 1]) p.box(a * (len / 2 - .12), tv + c * .36, 0, .07, .07, .72, FURN.oak);
  for (let k = 0; k < n; k++) {
    const u = (k - (n - 1) / 2) * len / n;
    chair(p, u, tv - .7, 1);
    if (both) chair(p, u, tv + .7, -1);
  }
  if (f.L - len >= 1.05) for (const a of [-1, 1]) {
    const u = a * (len / 2 + .36);
    chairEnd(p, u, tv, a);
  }
  // Table setting: lanterns, a bowl of lemons, a linen runner.
  p.box(0, tv, .77, len * .8, .34, .004, FURN.linen2);
  for (const a of [-1, 1]) lantern(p, a * len / 4, tv, .775, .7);
  p.cyl(0, tv, .775, .3, .3, .07, 0xf4f0e8);
  for (let k = 0; k < 5; k++) p.ball(Math.cos(k * 1.3) * .07, tv + Math.sin(k * 1.3) * .07, .8, .08, .08, .07, 0xe7c447);
  // Rattan pendant under the pergola.
  if (pergola) {
    p.cyl(0, tv, 1.62, .012, .012, .5, FURN.iron);
    p.ball(0, tv, 1.42, .5, .5, .26, FURN.rattan);
    p.glow(0, tv, 1.40, .14, .14, .04, 0xf3e2bd);
  }
}
// Head-of-table chair, turned to face the table (along u).
function chairEnd(p, u, v, side) {
  for (const a of [-1, 1]) for (const c of [-1, 1]) p.box(u + a * .19, v + c * .2, 0, .04, .04, .43, FURN.teak);
  p.box(u, v, .41, .44, .46, .04, FURN.teak);
  if (!SMALL) p.box(u, v, .45, .40, .42, .05, FURN.linen);
  for (const a of [-1, 1]) p.box(u + side * .2, v + a * .2, .43, .04, .04, .45, FURN.teak);
  p.box(u + side * .2, v, .62, .03, .44, .22, FURN.teak);
}
function bistro(p, f) {
  p.cyl(0, 0, 0, .06, .06, .72, FURN.iron);
  p.cyl(0, 0, .72, .7, .7, .03, FURN.marble);
  p.cyl(0, 0, 0, .4, .4, .03, FURN.iron);
  chair(p, -.6, 0, 1); chairEnd(p, .62, 0, 1);
  lantern(p, 0, 0, .75, .6);
}
function lounge(p, f, color) {
  const depth = .66, h = .42, L = f.L - .1, S = f.S - .1, e = f.endSide;
  // L-shaped whitewashed bench: along the back (-v) and the enclosed end (e·u).
  p.box(0, -S / 2 + depth / 2, 0, L, depth, h, FURN.lime);
  p.box(e * (L / 2 - depth / 2), depth / 2, 0, depth, S - depth, h, FURN.lime);
  const seats = Math.max(1, Math.round((L - depth) / .8));
  for (let k = 0; k < seats; k++) {
    const uu = e < 0 ? L / 2 - (k + .5) * (L - depth) / seats : -L / 2 + (k + .5) * (L - depth) / seats;
    p.box(uu, -S / 2 + depth / 2 + .02, h, (L - depth) / seats - .03, depth - .04, .11, FURN.linen);
    p.box(uu, -S / 2 + .12, h + .11, (L - depth) / seats - .05, .16, .4, FURN.linen2, .18);
    if (!SMALL && k % 2 === 0) p.box(uu + .15, -S / 2 + .3, h + .11, .38, .14, .36, color[k % color.length], .3);
  }
  p.box(e * (L / 2 - depth / 2), -S / 2 + depth, h, depth - .04, .02, .11, FURN.linen);
  const side = Math.max(1, Math.round((S - depth) / .8));
  for (let k = 0; k < side; k++) {
    const vv = -S / 2 + depth + (k + .5) * (S - depth) / side;
    p.box(e * (L / 2 - depth / 2) - e * .02, vv, h, depth - .04, (S - depth) / side - .03, .11, FURN.linen);
    p.box(e * (L / 2 - .12), vv, h + .11, .16, (S - depth) / side - .05, .4, FURN.linen2);
  }
  if (!SMALL) p.box(e * (L / 2 - .3), -S / 2 + .3, h + .11, .38, .14, .36, color[1], .3, Math.PI / 4);
  // Rug, low table, pouf, lantern.
  const cu = -e * depth / 2, cv = depth / 2;
  p.box(cu, cv, 0, Math.min(2.2, L - depth - .2), Math.min(1.5, S - depth - .1), .012, FURN.rug);
  if (!SMALL) for (let k = -2; k <= 2; k++) p.box(cu + k * .38, cv, .012, .05, Math.min(1.5, S - depth - .1) - .1, .002, FURN.stripe);
  p.box(cu, cv, 0, .8, .55, .36, FURN.teak);
  p.box(cu, cv, .36, .86, .6, .03, FURN.oak);
  lantern(p, cu + .2, cv, .39, .8);
  p.cyl(cu - .25, cv - .05, .39, .22, .22, .03, 0xf4f0e8);
  if (S - depth > 1.3) p.cyl(cu - e * .2, cv + .7, 0, .48, .48, .38, color[2]);
}
function loungers(p, f) {
  const n = Math.max(1, Math.min(3, Math.floor((f.L + .2) / 1.05)));
  const len = 2.0, w = .72, gap = (f.L - n * w) / (n + 1);
  for (let k = 0; k < n; k++) {
    const u = -f.L / 2 + gap + w / 2 + k * (w + gap), v = -f.S / 2 + len / 2 + .05;
    // Teak frame, mattress, raised back at the enclosed (-v) end.
    for (const a of [-1, 1]) p.box(u + a * (w / 2 - .03), v, .2, .05, len, .06, FURN.teak);
    for (const a of [-1, 1]) for (const c of [-1, 1]) p.box(u + a * (w / 2 - .04), v + c * (len / 2 - .08), 0, .05, .05, .22, FURN.teak);
    p.box(u, v + .3, .26, w - .02, len - .62, .08, FURN.linen);
    p.box(u, v - len / 2 + .32, .45, w - .02, .7, .08, FURN.linen, -.62);
    p.box(u, v - len / 2 + .3, .38, w - .1, .5, .04, FURN.teak, -.62);
    if (!SMALL) p.box(u, v + .45, .34, w - .06, .5, .01, FURN.accents[k % FURN.accents.length]);
    if (k < n - 1) {
      // Side table between two loungers.
      const tu = u + w / 2 + gap / 2;
      if (gap > .42) { p.box(tu, v - .25, 0, .4, .4, .42, FURN.teak); p.cyl(tu + .08, v - .25, .42, .07, .07, .2, 0xcfe0e2); }
    }
  }
  // Parasol over the heads: pole, canvas cone, ribs, weighted base.
  const pu = n > 1 ? -f.L / 2 + gap + w + gap / 2 : -f.L / 2 + gap + w + .35, pv = -f.S / 2 + .6;
  p.box(pu, pv, 0, .45, .45, .08, FURN.marble);
  p.cyl(pu, pv, 0, .045, .045, 2.45, FURN.oak);
  p.cone(pu, pv, 2.0, 2.6, 2.6, .5, FURN.canvas);
  p.cyl(pu, pv, 2.45, .06, .06, .08, FURN.oak);
}
function daybed(p, f) {
  const L = Math.min(2.1, f.L - .05), S = Math.min(1.5, f.S - .05), v0 = -f.S / 2 + S / 2;
  p.box(0, v0, 0, L, S, .34, FURN.lime);
  p.box(0, v0, .34, L - .1, S - .1, .15, FURN.linen);
  p.box(0, v0 - S / 2 + .17, .49, L - .2, .2, .42, FURN.linen2, .2);
  for (const a of [-1, 1]) p.cyl(a * (L / 2 - .2), v0, .59 - (S - .4) / 2, .2, .2, S - .4, FURN.linen2, Math.PI / 2);
  if (!SMALL) {
    [[-.5, 0], [0, 1], [.5, 2]].forEach(([u, c]) => p.box(u, v0 - S / 2 + .38, .49, .42, .14, .38, FURN.accents[c], .35));
    p.box(.45, v0 + .2, .49, .7, .9, .02, FURN.stripe);
    p.box(L / 2 + .3, v0 - S / 2 + .3, 0, .4, .4, .4, FURN.teak);
    lantern(p, L / 2 + .3, v0 - S / 2 + .3, .4, .7);
  }
}
function kitchen(p, f) {
  const L = f.L - .05, D = Math.min(.68, f.S), v0 = -f.S / 2 + D / 2, H = .88;
  p.box(0, v0, 0, L, D, H, FURN.lime);
  p.box(0, v0 + .02, H, L + .04, D + .04, .05, FURN.marble);
  // Painted cupboard doors under the counter, a sink and a charcoal grill.
  const doors = Math.max(2, Math.round(L / .6));
  for (let k = 0; k < doors; k++) {
    const u = -L / 2 + (k + .5) * L / doors;
    p.box(u, v0 + D / 2 + .005, .1, L / doors - .06, .02, H - .2, finish.blue);
    if (!SMALL) p.box(u + .15 * (k % 2 ? -1 : 1), v0 + D / 2 + .025, H - .25, .03, .02, .1, finish.brass);
  }
  p.box(-L / 4, v0 + .02, H + .045, .55, .4, .012, FURN.sink);
  p.cyl(-L / 4, v0 - .2, H + .05, .03, .03, .28, FURN.sink);
  p.box(L / 4, v0, H + .05, .62, .44, .14, FURN.iron);
  if (!SMALL) for (let k = 0; k < 3; k++) {
    p.pot(-L / 2 + .15 + k * .2, v0 - .16, H + .05, .14, .14, .14, FURN.terracotta);
    p.ball(-L / 2 + .15 + k * .2, v0 - .16, H + .17, .17, .17, .14, [0x5d7a46, 0x6d8650, 0x587048][k]);
  }
}
// Potted trees and shrubs, seeded by position so they keep their shape between visits.
function pottedPlant(p, kind, seed) {
  const rnd = gardenRand(seed);
  if (kind === 'lavender') {
    p.pot(0, 0, 0, .55, .55, .42, FURN.terracotta);
    // Grey-green cushion of leaves under a haze of flower spikes.
    for (let k = 0; k < (SMALL ? 3 : 7); k++)
      p.ball((rnd() - .5) * .3, (rnd() - .5) * .3, .38 + rnd() * .06, .24, .24, .2, [0x7f8a6c, 0x8e9878][k % 2]);
    if (!SMALL) for (let k = 0; k < 26; k++)
      p.ball((rnd() - .5) * .5, (rnd() - .5) * .5, .55 + rnd() * .14, .05, .05, .13, [0x7d6fa8, 0x8f82b8, 0x6f6399][k % 3]);
    return;
  }
  const lemon = kind === 'lemon';
  p.pot(0, 0, 0, .62, .62, .58, FURN.terracotta);
  p.cyl(0, 0, .55, .5, .5, .03, FURN.soil);
  p.cyl(0, 0, .55, .07, .07, lemon ? .7 : .8, FURN.bark);
  const leaves = lemon ? [0x3f6b35, 0x4b7a3c, 0x365d2e] : [0x77815a, 0x899260, 0x99a17a];
  const top = lemon ? 1.45 : 1.6, r = lemon ? .48 : .55;
  // Crown: small leaf clumps on a dome, a few twigs from the trunk to the clumps.
  for (let k = 0; k < (SMALL ? 8 : 30); k++) {
    const a = rnd() * Math.PI * 2, q = Math.sqrt(rnd()) * r, s = .17 + rnd() * .14;
    const z = top - .3 + Math.sqrt(Math.max(0, 1 - (q / r) ** 2)) * .35 + (rnd() - .5) * .2;
    p.ball(Math.cos(a) * q, Math.sin(a) * q, z, s, s, s * .8, leaves[k % 3]);
  }
  if (!SMALL) for (let k = 0; k < 3; k++) {
    const a = k * 2.1 + rnd(), len = r * .6;
    p.cyl(Math.cos(a) * len / 2, Math.sin(a) * len / 2, top - .58, .03, .03, len * .9, FURN.bark, .85, -a + Math.PI / 2);
  }
  if (lemon && !SMALL) for (let k = 0; k < 12; k++) {
    const a = rnd() * Math.PI * 2, q = r * (.55 + rnd() * .35);
    p.ball(Math.cos(a) * q, Math.sin(a) * q, top - .4 + Math.sqrt(1 - (q / r) ** 2) * .3 + rnd() * .1, .06, .06, .075, 0xf0c93a);
  }
}

function updateFurniture(v) {
  if (v.plan) { terraceObstacles = []; terraceObstaclesKey = v.key; planTerrace(v); return; }
  const plan = furnitureLayout(v), decks = furnDecks;
  terraceObstacles = []; terraceObstaclesKey = v.key;
  for (const deck of new Set(plan.map(x => x.deck))) {
    const items = plan.filter(x => x.deck === deck), base = decks[deck].blocks[0];
    const pieces = furnPieces({kind: 'block', variant: v.key, id: base.id, use: base.use, level: base.level});
    const grid = decks[deck].grid;
    items.forEach((it, n) => {
      const f = rectFrame(grid, it.rect), p = framed(pieces, f, it.z);
      if (it.kind === 'dining') dining(p, f, it.pergola);
      else if (it.kind === 'bistro') bistro(p, f);
      else if (it.kind === 'lounge') lounge(p, f, [FURN.accents[n % 5], FURN.accents[(n + 1) % 5], FURN.accents[(n + 2) % 5]]);
      else if (it.kind === 'loungers') loungers(p, f);
      else if (it.kind === 'daybed') daybed(p, f);
      else if (it.kind === 'kitchen') kitchen(p, f);
      else {
        const c = [(it.rect.x0 + it.rect.x1) / 2, (it.rect.y0 + it.rect.y1) / 2];
        const q = framed(pieces, {angle: 0, at: (u, w) => [c[0] + u, c[1] + w]}, it.z);
        pottedPlant(q, it.kind, Math.round(c[0] * 100 + c[1] * 7));
        if (!SMALL) lantern(q, .5, -.1, 0, 1.1);
      }
    });
    pieces.add();
  }
}
