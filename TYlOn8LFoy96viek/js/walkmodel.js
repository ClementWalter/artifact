// Walkable surfaces of a variant: the garden ground, the exterior roof stair, every room floor
// inside its plastered walls, the terrace decks, and the passages between them (doors, French
// doors, doorways, steps, stair wells). walkSurface() returns the floor height under a point
// nearest to the walker's height, or null where a wall, a parapet or furniture stands.
const eyeHeight = 1.65, walkRadius = .22;
// Steepest floor change accepted in one move, and the body height range that hits furniture.
// SHORE_STEP: the beach may end in a short drop at the water's edge, taken both ways.
const WALK_STEP = .45, SHORE_STEP = .8, WALK_BODY = [.12, 1.7];
// The bay lies south-west of the plot.
const SEA = [-.8, -.6];
// Altitude of the sea, and depth from which the walker swims (m).
const WATER = .12, SWIM_DEPTH = 1.3;
// Water depth at a point, from the distance to the shore; -1 on land and where the photo of the bay ends.
function waterDepth(x, y) {
  const d = inPoly([x, y], site.plot) ? 0 : shoreAt(x, y);
  return d ? Math.min(6, .1 + d * .14) : -1;
}
// Deck of a jetty under a point, or null.
function jettyTop(x, y) {
  const j = HARBOUR.jetties.find(j => distanceToSegment(x, y, j.a, j.b) < j.w / 2);
  return j ? j.top : null;
}
// Paving of the lane under a point, or null.
const laneRay = new THREE.Raycaster();
function laneHeight(x, y) {
  if (!laneMesh.geometry.boundingBox) laneMesh.geometry.computeBoundingBox();
  const b = laneMesh.geometry.boundingBox;
  if (x < b.min.x || x > b.max.x || -y < b.min.z || -y > b.max.z) return null;
  laneRay.set(V(x, y, 60), new THREE.Vector3(0, -1, 0));
  const hit = laneRay.intersectObject(laneMesh, false)[0];
  return hit ? hit.point.y : null;
}
// Boats and cars as plan boxes; a hull stops a swimmer, not someone on the jetty.
let shoreCellsGrid = null;
function shoreObstacle(x, y, z) {
  if (!shoreCellsGrid) shoreCellsGrid = obstacleGrid([
    ...HARBOUR.boats.map(b => ({x: b.x, y: b.y, hw: b.l / 2, hd: b.l * .15, angle: b.h, z0: -3, z1: b.float ? .45 : 1.5})),
    ...HARBOUR.jetties.map(j => ({x: (j.a[0] + j.b[0]) / 2, y: (j.a[1] + j.b[1]) / 2, hw: Math.hypot(j.b[0] - j.a[0], j.b[1] - j.a[1]) / 2, hd: j.w / 2,
      angle: Math.atan2(j.b[1] - j.a[1], j.b[0] - j.a[0]), z0: -4, z1: j.top - .55})),
    ...HARBOUR.cars.map(c => ({x: c.x, y: c.y, hw: c.l / 2, hd: .85, angle: c.h, z0: -1, z1: 30}))]);
  return obstacleHit(shoreCellsGrid, x, y, z);
}
// Places outside the plot offered by the picker.
const SHORE_PLACES = {beach: {label: 'La plage', at: [-11.5, -19]}, jetty: {label: 'Le ponton', at: [-26, -28.4]}, water: {label: 'Dans l’eau', at: [-34, -14]}};
function shorePlacement(key) {
  const [x, y] = SHORE_PLACES[key].at;
  return {x, y, z: walkGround(x, y), yaw: Math.atan2(SEA[0], SEA[1]), pitch: -.1};
}
let walkModels = new WeakMap();
function resetWalkModels() { walkModels = new WeakMap(); }

function wallBlocks(x,y,points,thickness) {
  return points.some((p,i) => i>0 && distanceToSegment(x,y,points[i-1],p) < thickness/2 + walkRadius);
}
// Obstacles as plan boxes {x, y, hw, hd, angle, z0, z1}, bucketed on a 1 m grid.
function obstacleGrid(list) {
  const cells = new Map();
  for (const o of list) {
    const R = Math.hypot(o.hw, o.hd) + walkRadius;
    for (let i = Math.floor(o.x - R); i <= Math.floor(o.x + R); i++) for (let j = Math.floor(o.y - R); j <= Math.floor(o.y + R); j++) {
      const k = i * 1000 + j;
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(o);
    }
  }
  return cells;
}
function obstacleHit(cells, x, y, z) {
  for (const o of cells.get(Math.floor(x) * 1000 + Math.floor(y)) || []) {
    if (o.z0 >= z + WALK_BODY[1] || o.z1 <= z + WALK_BODY[0]) continue;
    const c = Math.cos(o.angle), s = Math.sin(o.angle), px = x - o.x, py = y - o.y;
    const du = Math.max(0, Math.abs(px * c + py * s) - o.hw), dv = Math.max(0, Math.abs(px * s - py * c) - o.hd);
    if (du * du + dv * dv < walkRadius * walkRadius) return true;
  }
  return false;
}
function linkBox(k, t0, t1, d0, d1, z0, z1) {
  const [x, y] = linkPoint(k, (t0 + t1) / 2, (d0 + d1) / 2);
  return {x, y, hw: Math.abs(t1 - t0) / 2, hd: Math.abs(d1 - d0) / 2, angle: Math.atan2(k.u[1], k.u[0]), z0, z1};
}

function walkModel(v) {
  if (walkModels.has(v)) return walkModels.get(v);
  const blocks = v.blocks, neighbours = houseNeighbours(), stair = roofStairs[v.key] || null, r = walkRadius;
  const links = houseLinks(blocks).links, climb = suiteClimb(v);
  const rooms = v.plan ? planRooms(v) : blocks.map(b => ({b, inner: roomInner(b), wells: links.filter(k => k.kind === 'well' && k.H === b),
    climb: climb && (climb.L === b || climb.H === b) ? climb : null})).filter(room => room.inner);
  // Doors and French doors that open at floor level onto the garden or a terrace.
  const doors = [];
  if (!v.plan) for (const {b} of rooms) for (const edge of facadeEdges(b.poly))
    for (const o of facadeWindows(b, edge, blocks, neighbours, stair)) {
      if (!o.french && !o.door) continue;
      const access = o.access || openingAccess(b, edge, o.t, blocks);
      if (!access) continue;
      const p = edge.at(o.t, .45), deck = blocks.find(d => d !== b && Math.abs(d.z0 + d.h - b.z0) < .15 && inPoly(p, d.poly));
      doors.push({b, c: edge.at(o.t), u: [edge.dx, edge.dy], n: [edge.nx, edge.ny], half: o.width / 2 - .07 - r,
        access, outZ: access === 'terrace' ? deck.z0 + deck.h : null});
    }
  const decks = (typeof terraceDecks === 'function' ? terraceDecks(v) : []).map(d => ({
    z: d.z, blocks: d.blocks,
    rising: blocks.filter(o => o.z0 <= d.z + .1 && o.z0 + o.h > d.z + .1),
    parapets: d.blocks.flatMap(b => facadeEdges(b.poly).flatMap(edge =>
      parapetRuns(edge, b, v, stair && b.id === stair.id ? stair : null).map(([t0, t1]) => [edge.at(t0), edge.at(t1)])))
  }));
  const obstacles = [];
  if (walkObstaclesKey === v.key) obstacles.push(...walkObstacles);
  if (typeof terraceObstaclesKey !== 'undefined' && terraceObstaclesKey === v.key) obstacles.push(...terraceObstacles);
  for (const s of [].concat(v.pergolas || shadeTerraces[v.key] || [])) {
    const b = blocks.find(x => x.id === s.id);
    if (b) for (const dx of [-1, 1]) for (const dy of [-1, 1])
      obstacles.push({x: s.x + dx * (s.w / 2 - .07), y: s.y + dy * (s.d / 2 - .08), hw: .05, hd: .05, angle: 0, z0: b.z0 + b.h, z1: b.z0 + b.h + 2.2});
  }
  for (const k of links) if (k.kind === 'well') obstacles.push(...wellRails(k).map(q => linkBox(k, ...q)));
  if (climb) obstacles.push(...climbRails(climb).map(q => linkBox(climb, ...q)));
  const model = {rooms, doors, links, decks, stair, climb, cells: obstacleGrid(obstacles)};
  walkModels.set(v, model);
  return model;
}

// Floor of a well's flight at local t (clamped to the well), for the floor-edge test.
const wellFloor = (k, t) => linkHeight(k, Math.max(...[wellSpan(k)[0], Math.min(wellSpan(k)[1], t)]), WALL + .5);

function roomFloor(room, x, y) {
  const {b, inner} = room, r = walkRadius;
  if (!inPoly([x, y], inner) || inner.some((p, i) => distanceToSegment(x, y, p, inner[(i + 1) % inner.length]) < r)) return null;
  for (const k of room.wells) {
    const [t, d] = linkLocal(k, x, y), [s0, s1] = wellSpan(k);
    if (t > s0 - r && t < s1 + r && d < WALL + k.depth + r && wellFloor(k, t) < b.z0 - .3) return null;
    if (t > s0 && t < s1 && d < WALL + k.depth) return null;
  }
  if (room.climb && climbCuts(room.climb, b, x, y, r)) return null;
  return b.z0;
}
function deckFloor(deck, x, y, stairLane) {
  const r = walkRadius;
  if (!deck.blocks.some(b => inPoly([x, y], b.poly))) return null;
  if (deck.rising.some(o => nearFootprint(x, y, o.poly, r))) return null;
  if (!stairLane && deck.parapets.some(([a, b]) => distanceToSegment(x, y, a, b) < .30 + r)) return null;
  return deck.z;
}
// The exterior roof stair: 'wall' on its flank, a tread height in its lane, or null elsewhere.
function stairFloor(v, x, y, ground) {
  const stair = roofStairs[v.key];
  if (!stair) return null;
  const roofBlock = v.blocks.find(b => b.id === stair.id), roof = roofBlock.z0 + roofBlock.h;
  const [offset, along] = stairLocal(stair, x, y), progress = 1 - along / stair.run, r = walkRadius;
  const lane = offset >= stairSection.left + r && offset <= stairSection.innerRight - r;
  if (progress >= 0 && progress <= 1 && offset > stairSection.left - r && offset < stairSection.outerRight + r && !lane) return 'wall';
  // The top tread crosses the clearance radius at the parapet opening.
  if (!lane || progress < 0 || progress >= 1.12) return null;
  const foot = stairFoot(stair), count = Math.ceil((roof - foot) / stairSection.maxRise);
  const tread = Math.min(count, Math.floor(progress * count) + 1);
  return Math.max(ground, foot + (roof - foot) * tread / count);
}
function groundFree(v, x, y, z) {
  const r = walkRadius;
  if (shoreAt(x, y) === null || shoreObstacle(x, y, z)) return false;
  if (v.blocks.some(b => (b.level === 0 || b.z0 < z + eyeHeight + .12) && b.z0 + b.h > z + .12 && nearFootprint(x, y, b.poly, r))) return false;
  if (Math.hypot(x - site.well[0], y - site.well[1]) < .75 + r) return false;
  // A facade built on a retaining wall's line replaces it there.
  if (site.retaining.some(line => wallBlocks(x, y, line, .5)) && !v.blocks.some(b => !b.level && nearFootprint(x, y, b.poly, r + .3))) return false;
  for (const s of shapes.values()) if (s.type === 'wall' ? wallBlocks(x, y, s.pts, .45) : nearFootprint(x, y, s.pts, r)) return false;
  return true;
}
// Every floor height available at (x, y): garden, stair, rooms, decks, doors, links and the suite's stair.
function walkFloors(v, x, y) {
  const m = walkModel(v), out = [], r = walkRadius, ground = walkGround(x, y);
  const stairZ = stairFloor(v, x, y, ground);
  if (stairZ === 'wall') return out;
  if (stairZ !== null) out.push(stairZ);
  else {
    // Outdoor masonry of a plan stands on the garden and hides it.
    const top = v.plan ? planMasonry(v, x, y) : null;
    if ((top === null || top < ground + .15) && groundFree(v, x, y, ground)) out.push(ground);
  }
  if (v.plan) out.push(...planFloors(v, x, y));
  else for (const room of m.rooms) { const z = roomFloor(room, x, y); if (z !== null) out.push(z); }
  for (const deck of m.decks) { const z = deckFloor(deck, x, y, stairZ !== null); if (z !== null && !(v.plan && planMasonry(v, x, y) > z + .15)) out.push(z); }
  for (const door of m.doors) {
    const [t, d] = linkLocal(door, x, y);
    if (Math.abs(t) > door.half || d < -(WALL + r + .08) || d > r + .12) continue;
    out.push(d < 0 ? door.b.z0 : door.access === 'ground' ? ground : door.outZ);
  }
  if (m.climb) {
    const [t, d] = linkLocal(m.climb, x, y);
    if (t >= -.05 && t <= m.climb.run + .05 && d >= r + .02 && d <= m.climb.w - r - .04) out.push(climbHeight(m.climb, t));
  }
  for (const k of m.links) {
    const [t, d] = linkLocal(k, x, y), lane = Math.abs(t) <= k.w / 2 - .04 - r;
    if (lane && d >= -(WALL + r + .08) && d <= WALL + r + .08) { out.push(linkHeight(k, t, d)); continue; }
    if (k.kind !== 'well') continue;
    const [s0, s1] = wellSpan(k), s = t * k.dir - k.w / 2;
    if (t <= s0 || t >= s1 || d < WALL + r || d > WALL + k.depth - .1 - r * (s < k.run - .3 ? 1 : 0)) continue;
    out.push(linkHeight(k, t, d));
  }
  return out;
}
function walkSurface(x, y, fromZ, v) {
  if (!v) {
    if (wallBlocks(x,y,[...site.ruin,site.ruin[0]],.55) || nearFootprint(x,y,site.oven,walkRadius)) return null;
    const z = walkGround(x, y);
    return groundFree({blocks: []}, x, y, z) ? z : null;
  }
  const cells = walkModel(v).cells;
  let best = null;
  for (const z of walkFloors(v, x, y)) {
    if (Math.abs(z - fromZ) > (Math.min(z, fromZ) < WATER ? SHORE_STEP : WALK_STEP) || (best !== null && Math.abs(z - fromZ) >= Math.abs(best - fromZ))) continue;
    if (!obstacleHit(cells, x, y, z)) best = z;
  }
  return best;
}
// Ceiling above a walker standing at (x, y, z), for jumps; Infinity outdoors.
function walkCeiling(v, x, y, z) {
  if (!v) return Infinity;
  const room = walkModel(v).rooms.find(room => Math.abs(room.b.z0 - z) < .5 && inPoly([x, y], room.b.poly));
  return room ? ceilingOf(room.b) : Infinity;
}

// Garden spot inside the gate (or the first open one), where every walk starts.
function walkStart(v) {
  const spots = [[site.gate[0]+3.2,site.gate[1]+1.4],[9.4,4.6],[7.2,3.2],[10.6,6.4],[6.4,1.8],[site.gate[0]+1.0,site.gate[1]+2.2],[6.8,9.5]];
  return spots.find(([x,y]) => Math.abs(walkSurface(x,y,walkGround(x,y),v)-walkGround(x,y)) < .01) || spots[0];
}
// Every position reachable on foot from the gate, on a 10 cm grid: [[x, y, z], ...].
function walkReach(v, step = .1) {
  const xs = site.plot.map(p => p[0]), ys = site.plot.map(p => p[1]);
  // The grid sits on whole multiples of the step, so door spans on round coordinates are sampled.
  const x0 = Math.floor((Math.min(...xs) - 1.5) / step) * step, y0 = Math.floor((Math.min(...ys) - 1.5) / step) * step;
  const nx = Math.ceil((Math.max(...xs) + 1.5 - x0) / step);
  const ny = Math.ceil((Math.max(...ys) + 1.5 - y0) / step);
  const [sx, sy] = walkStart(v), si = Math.round((sx - x0) / step), sj = Math.round((sy - y0) / step);
  const z0 = walkSurface(x0 + si * step, y0 + sj * step, walkGround(sx, sy), v);
  const seen = new Set(), out = [], queue = [];
  const visit = (i, j, z) => {
    const key = (i * 4096 + j) * 64 + Math.round(z * 4);
    if (seen.has(key)) return;
    seen.add(key); out.push([x0 + i * step, y0 + j * step, z]); queue.push([i, j, z]);
  };
  if (z0 !== null) visit(si, sj, z0);
  while (queue.length) {
    const [i, j, z] = queue.pop();
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const z2 = walkSurface(x0 + a * step, y0 + b * step, z, v);
      if (z2 !== null) visit(a, b, z2);
    }
  }
  return out;
}
// Which rooms and terrace decks the walker reaches from the gate.
function walkReachReport(v) {
  const reached = walkReach(v), m = walkModel(v);
  const on = (poly, z) => reached.some(([x, y, h]) => Math.abs(h - z) < .02 && inPoly([x, y], poly));
  return {
    rooms: Object.fromEntries(m.rooms.map(({b, inner}) => [b.id, on(inner, b.z0)])),
    decks: Object.fromEntries(m.decks.map(d => [d.blocks.map(b => b.id).join('+'), d.blocks.some(b => on(b.poly, d.z))]))
  };
}

// Where the room picker puts the walker: inside, at its floor, facing its window most
// towards the sea; on a terrace, near its sea-side edge looking at the bay.
function freeSpots(v, polys, z, step = .1) {
  const xs = polys.flat().map(p => p[0]), ys = polys.flat().map(p => p[1]), out = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) for (let y = Math.min(...ys); y <= Math.max(...ys); y += step)
    if (polys.some(p => inPoly([x, y], p)) && walkSurface(x, y, z, v) === z) out.push([x, y]);
  return out;
}
function walkPlacement(v, target) {
  const seaYaw = Math.atan2(SEA[0], SEA[1]), m = walkModel(v);
  if (target.startsWith('deck:')) {
    const deck = m.decks[+target.slice(5)], spots = freeSpots(v, deck.blocks.map(b => b.poly), deck.z);
    if (!spots.length) return null;
    const far = Math.max(...spots.map(([x, y]) => x * SEA[0] + y * SEA[1]));
    const [x, y] = spots.reduce((a, p) => {
      const score = q => -Math.abs(q[0] * SEA[0] + q[1] * SEA[1] - (far - .7));
      return score(p) > score(a) ? p : a;
    });
    return {x, y, z: deck.z, yaw: seaYaw, pitch: -.06};
  }
  const room = m.rooms.find(room => room.b.id === target.slice(5));
  if (!room) return null;
  const {b, inner} = room, stair = roofStairs[v.key] || null;
  const opens = facadeEdges(b.poly).flatMap(edge => facadeWindows(b, edge, v.blocks, houseNeighbours(), stair)
    .map(o => ({edge, o, score: edge.nx * SEA[0] + edge.ny * SEA[1]}))).sort((p, q) => q.score - p.score);
  const spots = freeSpots(v, [inner], b.z0);
  if (!spots.length) return null;
  const view = opens[0], centre = inner.reduce((a, p) => [a[0] + p[0] / inner.length, a[1] + p[1] / inner.length], [0, 0]);
  const ideal = view ? view.edge.at(view.o.t, -(WALL + 1.2)) : centre;
  const [x, y] = spots.reduce((a, p) => Math.hypot(p[0] - ideal[0], p[1] - ideal[1]) < Math.hypot(a[0] - ideal[0], a[1] - ideal[1]) ? p : a);
  // A room without windows faces its farthest entrance.
  const ins = roomEntrances(b, v, houseNeighbours(), stair).map(e => e[0]);
  const door = ins.reduce((a, p) => !a || Math.hypot(p[0] - x, p[1] - y) > Math.hypot(a[0] - x, a[1] - y) ? p : a, null);
  const dir = view ? [view.edge.nx, view.edge.ny] : door ? [door[0] - x, door[1] - y] : SEA;
  return {x, y, z: b.z0, yaw: Math.atan2(dir[0], dir[1]), pitch: -.04};
}
// Picker entries: rooms by floor height, then the terraces.
function walkTargets(v) {
  const m = walkModel(v), height = z => '+' + z.toFixed(2).replace('.', ',');
  const short = use => use.split(/[,(]/)[0].trim();
  return [
    ...m.rooms.slice().sort((a, b) => a.b.z0 - b.b.z0).map(({b}) => ({key: 'room:' + b.id, label: `${b.id} · ${short(b.use)} (${height(b.z0)})`})),
    ...m.decks.map((d, i) => ({key: 'deck:' + i, label: `Terrasse ${height(d.z)} (${d.blocks.map(b => b.id).join(', ')})`}))
  ];
}
