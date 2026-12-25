// House circulation: interior doorways, steps and stair wells between adjacent rooms,
// French doors onto the garden and the terraces, and which rooms they connect to the garden.
// Links are described in the frame of the shared wall: c on the wall line, u along it,
// n from the lower room L into the higher room H; d < 0 is in L, d > 0 in H.
const LINK = {width: 1.0, steps: .9, well: 1.7, headroom: 1.9, rise: .18, going: .28, wellDepth: 1.0};
const ceilingOf = b => b.z0 + Math.max(2.4, b.h - .28);
const roomInner = b => insetPolygon(b.poly, WALL) || insetPolygon(b.poly, .05);
const linkPoint = (k, t, d) => [k.c[0] + k.u[0] * t + k.n[0] * d, k.c[1] + k.u[1] * t + k.n[1] * d];
const linkLocal = (k, x, y) => {
  const px = x - k.c[0], py = y - k.c[1];
  return [px * k.u[0] + py * k.u[1], px * k.n[0] + py * k.n[1]];
};
function houseNeighbours() {
  return [...site.neighbours.map(s => s.poly),
    ...Array.from(shapes.values()).filter(s => s.type === 'house').map(s => s.pts)];
}

// What lies outside an opening at the room's floor level: a terrace roof, the garden, or nothing.
function openingAccess(b, edge, t, blocks) {
  const samples = [-.4, 0, .4].map(k => edge.at(t + k, .45));
  const rising = p => blocks.some(o => o !== b && o.z0 < b.z0 + 2.2 && o.z0 + o.h > b.z0 + .15 &&
    nearFootprint(p[0], p[1], o.poly, .15));
  if (samples.some(rising)) return null;
  if (samples.every(p => blocks.some(o => o !== b && Math.abs(o.z0 + o.h - b.z0) < .15 && inPoly(p, o.poly)))) return 'terrace';
  const garden = p => inPoly(p, site.plot) && !blocks.some(o => nearFootprint(p[0], p[1], o.poly, .1)) &&
    walkGround(...p) <= b.z0 + GARDEN_STEP && walkGround(...p) >= b.z0 - .45;
  return samples.every(garden) ? 'ground' : null;
}

// Longest stretch of L's facade that H's facade shares: {e, t0, t1} along L's edge e.
function sharedSpan(L, H) {
  let best = null;
  for (const e of facadeEdges(L.poly)) H.poly.forEach((a, i) => {
    const b = H.poly[(i + 1) % H.poly.length];
    if (!sharesFacade(e, a, b)) return;
    const [x, y] = e.at(0), along = [a, b].map(p => (p[0] - x) * e.dx + (p[1] - y) * e.dy);
    const t0 = Math.max(0, Math.min(...along)), t1 = Math.min(e.len, Math.max(...along));
    if (!best || t1 - t0 > best.t1 - best.t0) best = {e, t0, t1};
  });
  return best;
}
function linkFrame(L, H, e, t, kind, w = LINK.width) {
  const k = {L, H, kind, c: e.at(t), u: [e.dx, e.dy], n: [e.nx, e.ny], w, zL: L.z0, zH: H.z0};
  k.top = Math.min((kind === 'well' ? L.z0 : H.z0) + 2.2, ceilingOf(L), ceilingOf(H));
  return k;
}
// Living rooms (séjour, cuisine, salle à manger, salon, bureau) open wide onto each other.
const livingRoom = b => /séjour|cuisine|salle à manger|salon|bureau/i.test(b.use || '');
const OPEN_PLAN = 3.2;
// A doorway (or steps) where both rooms have free floor on either side of the wall; between
// two living rooms, the widest opening up to OPEN_PLAN that the wall takes.
function passageBetween(L, H, span, kind) {
  const innerL = roomInner(L), innerH = roomInner(H), mid = (span.t0 + span.t1) / 2;
  const widths = livingRoom(L) && livingRoom(H) ? [OPEN_PLAN, 2.8, 2.4, 2.0, 1.6, LINK.width] : [LINK.width];
  for (const w of widths) {
    const fits = t => [-1, 1].every(s => inPoly(span.e.at(t + s * (w / 2 + .05), -(WALL + .35)), innerL) &&
      inPoly(span.e.at(t + s * (w / 2 + .05), WALL + .35), innerH));
    let best = null;
    for (let t = span.t0 + w / 2 + .1; t <= span.t1 - w / 2 - .1; t += .05)
      if (fits(t) && (best === null || Math.abs(t - mid) < Math.abs(best - mid))) best = t;
    if (best !== null) return linkFrame(L, H, span.e, best, kind, w);
  }
  return null;
}
// A straight flight sunk into H's floor along the shared wall, down to a doorway at L's floor.
function wellBetween(L, H, span) {
  const innerL = roomInner(L), innerH = roomInner(H), w = LINK.width, D = LINK.wellDepth;
  const count = Math.ceil((H.z0 - L.z0) / LINK.rise), run = count * LINK.going;
  for (const dir of [1, -1]) {
    const starts = [];
    for (let t = span.t0 + w / 2 + .1; t <= span.t1 - w / 2 - .1; t += .05) starts.push(t);
    if (dir < 0) starts.reverse();
    for (const t of starts) {
      const a = t - dir * (w / 2 + .12), b = t + dir * (w / 2 + run + .05), along = [];
      for (let s = 0; s <= 1.0001; s += .125) along.push(a + (b - a) * s);
      const inH = along.every(s => [WALL + .08, WALL + D + .08].every(d => inPoly(span.e.at(s, d), innerH)));
      const inL = [-1, 1].every(s => inPoly(span.e.at(t + s * (w / 2 + .05), -(WALL + .35)), innerL));
      if (inH && inL) return Object.assign(linkFrame(L, H, span.e, t, 'well'), {dir, count, run, depth: D});
    }
  }
  return null;
}

// Rooms and terraces reachable on foot from the garden through doors, links and the roof stair.
function linkReach(v, links) {
  const blocks = v.blocks, neighbours = houseNeighbours(), stair = roofStairs[v.key] || null;
  const decks = typeof terraceDecks === 'function' ? terraceDecks(v) : [];
  const deckOf = id => 'deck' + decks.findIndex(d => d.blocks.some(b => b.id === id));
  const adj = new Map(), add = (a, b) => {
    for (const [p, q] of [[a, b], [b, a]]) { if (!adj.has(p)) adj.set(p, new Set()); adj.get(p).add(q); }
  };
  for (const b of blocks) if (roomInner(b)) for (const edge of facadeEdges(b.poly)) {
    for (const o of facadeWindows(b, edge, blocks, neighbours, stair)) {
      if (!o.french && !o.door) continue;
      const access = o.access || openingAccess(b, edge, o.t, blocks);
      if (access === 'ground') add(b.id, 'ground');
      if (access === 'terrace') {
        const p = edge.at(o.t, .45), deck = blocks.find(r => r !== b && Math.abs(r.z0 + r.h - b.z0) < .15 && inPoly(p, r.poly));
        add(b.id, deckOf(deck.id));
      }
    }
  }
  if (stair) add('ground', deckOf(stair.id));
  for (const k of links) add(k.L.id, k.H.id);
  const seen = new Set(['ground']), queue = ['ground'];
  while (queue.length) for (const n of adj.get(queue.shift()) || []) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  return seen;
}

// One plan per block list: doorways and steps between every pair of adjacent rooms that
// allow them, then stair wells, first for rooms that would otherwise stay out of reach.
const linkPlans = new WeakMap();
function houseLinks(blocks) {
  if (linkPlans.has(blocks)) return linkPlans.get(blocks);
  const plan = {links: [], unreachable: []};
  linkPlans.set(blocks, plan);
  // A planned variant has its own doors and stairs (plan.js).
  if (isPlanned(blocks)) return plan;
  const rooms = blocks.filter(b => roomInner(b)), wells = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const [L, H] = rooms[j].z0 < rooms[i].z0 ? [rooms[j], rooms[i]] : [rooms[i], rooms[j]], dz = H.z0 - L.z0;
    // Ground and upper floor meet only through the master suite's wooden stair, never through a link.
    if (dz > LINK.well || L.level !== H.level) continue;
    const span = sharedSpan(L, H);
    if (!span || span.t1 - span.t0 < LINK.width + .4) continue;
    const headroom = Math.min(ceilingOf(L), ceilingOf(H)) - H.z0;
    if (dz <= LINK.steps + .02 && headroom >= LINK.headroom) {
      const k = passageBetween(L, H, span, dz < .05 ? 'doorway' : 'steps');
      if (k) plan.links.push(k);
    } else if (dz >= .05) wells.push([L, H, span]);
  }
  const v = DATA.variants.find(x => x.blocks === blocks);
  if (!v) return plan;
  let reach = linkReach(v, plan.links);
  for (let grew = true; grew;) {
    grew = false;
    for (const [L, H, span] of wells) {
      if (reach.has(L.id) === reach.has(H.id)) continue;
      const k = wellBetween(L, H, span);
      if (!k) continue;
      plan.links.push(k); reach = linkReach(v, plan.links); grew = true;
    }
  }
  // Every other pair of adjacent rooms also gets its well, so no room is a needless dead end.
  for (const [L, H, span] of wells) {
    if (plan.links.some(k => k.L === L && k.H === H)) continue;
    const k = wellBetween(L, H, span);
    if (k) { plan.links.push(k); reach = linkReach(v, plan.links); }
  }
  plan.unreachable = rooms.filter(b => !reach.has(b.id)).map(b => b.id);
  return plan;
}

// The master suite's wooden stair: a straight flight along one of the suite's walls (or off
// it), from its floor up through a hole in the floor of the upper room above it. Frame: c at
// the foot, off from the wall's inner face, u up the flight, n into the suite; the flight takes
// t in [0, run], d in [0, w].
// Flights tried in turn: a comfortable one, then a steep compact one (a miller's stair).
const CLIMB = {width: .9, flights: [[.19, .25], [.21, .22]], headroom: 2.3, maxRise: 3.8};
const climbs = new WeakMap();
function climbHeight(k, t) { return k.zL + (k.zH - k.zL) * Math.max(0, Math.min(1, t / k.run)); }
// Floor of b that the climb takes away at (x, y), with the walker's clearance r: the flight in
// the suite once it rises, the hole and its edge in the room above.
function climbCuts(k, b, x, y, r) {
  const [t, d] = linkLocal(k, x, y);
  if (b === k.L) return t > k.t1 - r && t < k.run + r && d > -r && d < k.w + r;
  if (b === k.H) return t > k.th - r && t < k.run && d > -r && d < k.w + r;
  return false;
}
function suiteClimb(v) {
  if (climbs.has(v.blocks)) return climbs.get(v.blocks);
  climbs.set(v.blocks, null);
  if (v.plan) return null;
  const L = v.blocks.find(b => !b.level && /^suite/i.test(b.use || '')), innerL = L && roomInner(L);
  if (!innerL) return null;
  const nb = houseNeighbours(), stair = roofStairs[v.key] || null, links = houseLinks(v.blocks).links;
  const sample = poly => { let n = 0; for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) {
    const xs = innerL.map(p => p[0]), ys = innerL.map(p => p[1]);
    const x = Math.min(...xs) + (Math.max(...xs) - Math.min(...xs)) * (i + .5) / 40, y = Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * (j + .5) / 40;
    if (inPoly([x, y], innerL) && inPoly([x, y], poly)) n++; } return n; };
  const uppers = v.blocks.filter(b => b.level && roomInner(b)).map(H => [H, sample(roomInner(H))]).filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]).map(([H]) => H);
  const pits = b => links.filter(k => k.kind === 'well' && k.H === b).map(k => linkRect(k, wellSpan(k)[0] - .2, wellSpan(k)[1] + .2, 0, WALL + k.depth + .2));
  const ins = b => roomEntrances(b, v, nb, stair, false).map(e => e[0]);
  let best = null;
  for (const [rise, going] of CLIMB.flights) for (const H of uppers) {
    if (best) break;
    const innerH = roomInner(H), dz = H.z0 - L.z0;
    if (dz < 1 || dz > CLIMB.maxRise) continue;
    const count = Math.ceil(dz / rise), run = count * going, w = CLIMB.width;
    const th = Math.max(0, Math.min(run - 1.2, run * (dz - CLIMB.headroom) / dz)), t1 = run * .3 / dz;
    const avoidL = pits(L), avoidH = pits(H), doorsL = ins(L), doorsH = ins(H);
    const windowsL = facadeEdges(L.poly).flatMap(e => facadeWindows(L, e, v.blocks, nb, stair).map(o => e.at(o.t, -WALL)));
    for (let off = 0; off <= 2.0 && !(best && best.score < .5); off += .25)
    for (const e of facadeEdges(innerL)) for (const dir of [1, -1]) for (let t0 = 0; t0 <= e.len; t0 += .1) {
      const c = e.at(t0, -off), u = [e.dx * dir, e.dy * dir], n = [-e.nx, -e.ny];
      const k = {kind: 'climb', L, H, c, u, n, w, run, count, going, th, t1, off, zL: L.z0, zH: H.z0};
      const P = (t, d) => linkPoint(k, t, d), grid = (t0, t1, ds) => {
        const out = []; for (let t = t0; t <= t1 + 1e-6; t += .25) for (const d of ds) out.push(P(t, d)); return out; };
      // The foot is reached from the front or from the open side; the top lands forward.
      const inL = grid(0, run, [.04, w / 2, w + .04]), inH = grid(th, run + 1.0, [.04, w / 2, w - .04]);
      if (!inL.every(p => inPoly(p, innerL)) || !inH.every(p => inPoly(p, innerH))) continue;
      const front = grid(-.75, 0, [.2, w - .2]), side = grid(0, .75, [w + .3, w + .75]);
      if (![front, side].some(pts => pts.every(p => inPoly(p, innerL) && !avoidL.some(q => inPoly(p, q))))) continue;
      if (inL.some(p => avoidL.some(q => inPoly(p, q))) || inH.some(p => avoidH.some(q => inPoly(p, q)))) continue;
      const clear = (pts, a, b, dmax) => pts.every(p => { const [t, d] = linkLocal(k, ...p); return t < a || t > b || d > dmax || d < -.7; });
      if (!clear(doorsL, -.9, run + .3, w + .7) || !clear(doorsH, th - .4, run + 1.1, w + .7)) continue;
      // Against a blind wall first, then the fewest windows behind it, then away from where
      // people come into the upper room, then the nearest the wall.
      const hidden = windowsL.filter(p => { const [t, d] = linkLocal(k, ...p); return t > -.2 && t < run + .2 && Math.abs(d + off) < .4; }).length;
      const [a, b] = [P(th, w / 2), P(run, w / 2)];
      const crowd = doorsH.reduce((sum, p) => sum + Math.max(0, 2.5 - distanceToSegment(p[0], p[1], a, b)), 0);
      const score = (off > 0 ? 1 : 0) + hidden + crowd + off / 10;
      if (!best || score < best.score) best = {k, score};
    }
  }
  const k = best && best.k;
  climbs.set(v.blocks, k);
  return k;
}
// Hole of the climb in the upper room's floor, and in the suite's ceiling and roof.
function climbHole(k, pad = 0) { return linkRect(k, k.th - pad, k.run + pad, -pad, k.w + pad); }
// Balustrades as boxes [t0, t1, d0, d1, z0, z1]: the flight's open side from where it rises,
// the hole's far side and its end in the upper room.
function climbRails(k) {
  return [[k.t1, k.run, k.w, k.w + .1, k.zL + .3, k.zH + .9], [k.off > 0 ? k.t1 : k.th - .1, k.run, -.1, 0, k.off > 0 ? k.zL + .3 : k.zH - .3, k.zH + .9],
    [k.th - .1, k.th, -.1, k.w + .1, k.zH - .3, k.zH + .9]];
}
function climbMeshes(v) {
  const k = suiteClimb(v);
  if (!k) return [];
  const fb = meshBuilder(), angle = Math.atan2(k.u[1], k.u[0]), g = k.going;
  const box = (t0, t1, d0, d1, z0, z1, color) => fb.add('box', ...linkPoint(k, (t0 + t1) / 2, (d0 + d1) / 2), (z0 + z1) / 2,
    Math.abs(t1 - t0), Math.abs(d1 - d0), z1 - z0, angle, color);
  for (let i = 0; i < k.count; i++) {
    const top = k.zL + (k.zH - k.zL) * (i + 1) / k.count;
    box(i * g, (i + 1) * g + .03, 0, k.w, top - .05, top, palette.oak);
    for (const d of [0, k.w - .06]) box(i * g, (i + 1) * g, d, d + .06, top - .3, top - .05, palette.walnut);
    for (const d of k.off > 0 ? [k.w - .06, 0] : [k.w - .06]) if (i * g >= k.t1 && top < k.zH - .1) {
      if (i % 3 === 0) box(i * g + .1, i * g + .14, d + .01, d + .05, top, top + .9, palette.walnut);
      box(i * g, (i + 1) * g, d, d + .06, top + .88, top + .93, palette.oak);
    }
  }
  // Plastered parapets around the hole in the upper floor, and its lining through the slab.
  const [r1, r2, r3] = climbRails(k), lo = ceilingOf(k.L);
  box(Math.max(r1[0], k.th), r1[1], r1[2], r1[3], k.zH, k.zH + .9, 0xf1ebdf);
  for (const r of [r2, r3]) box(r[0], r[1], r[2], r[3], k.zH, k.zH + .9, 0xf1ebdf);
  for (const [t0, t1, d0, d1] of [[k.th, k.run, -.02, 0], [k.th, k.run, k.w, k.w + .02], [k.th - .02, k.th, 0, k.w], [k.run, k.run + .02, 0, k.w]])
    box(t0, t1, d0, d1, lo, k.zH, 0xf1ebdf);
  const info = {kind: 'block', variant: v.key, id: k.L.id, use: k.L.use, level: k.L.level};
  const m = fb.mesh(interiorMats.furniture, info, false);
  return m ? [m] : [];
}

// Openings that the links cut through this facade of b (sill and top relative to b's floor).
function linkOpenings(b, edge, blocks) {
  const [x0, y0] = edge.at(0), out = [];
  for (const k of houseLinks(blocks).links) {
    if (k.L !== b && k.H !== b) continue;
    const along = (k.c[0] - x0) * edge.dx + (k.c[1] - y0) * edge.dy, off = (k.c[0] - x0) * edge.nx + (k.c[1] - y0) * edge.ny;
    if (Math.abs(off) > .4 || along <= 0 || along >= edge.len || Math.abs(edge.dx * k.u[0] + edge.dy * k.u[1]) < .99) continue;
    out.push({t: along, width: k.w, sill: k.zL - b.z0, top: k.top - b.z0, door: false, doorway: true, link: k});
  }
  return out;
}
// Terrace floor in front of every French door, kept free of terrace furniture.
function terraceDoorZones(v) {
  const neighbours = houseNeighbours(), stair = roofStairs[v.key] || null;
  return v.blocks.flatMap(b => facadeEdges(b.poly).flatMap(edge => facadeWindows(b, edge, v.blocks, neighbours, stair)
    .filter(o => o.access === 'terrace').map(o => [-1, 1, 1, -1].map((s, i) => edge.at(o.t + s * (o.width / 2 + .3), i < 2 ? 0 : .85)))));
}
function linkRect(k, t0, t1, d0, d1) {
  return [linkPoint(k, t0, d0), linkPoint(k, t1, d0), linkPoint(k, t1, d1), linkPoint(k, t0, d1)];
}
// The well's footprint in H: landing plus flight, between the wall face and the open side.
function wellSpan(k) {
  const a = -k.dir * k.w / 2, b = k.dir * (k.w / 2 + k.run);
  return [Math.min(a, b), Math.max(a, b)];
}
// Holes in b's bottom cap (world polygons) where a passage or a well drops below its floor.
function floorHoles(b, blocks) {
  const k = climbOf(blocks);
  return houseLinks(blocks).links.filter(k => k.H === b && k.kind !== 'doorway').map(k => k.kind === 'well' ?
    linkRect(k, ...wellSpan(k), .01, WALL + k.depth) : linkRect(k, -k.w / 2, k.w / 2, .01, WALL))
    .concat(k && k.H === b ? [climbHole(k)] : []);
}
// Holes in b's top cap: the climb rises through the suite's roof.
function roofHoles(b, blocks) {
  const k = climbOf(blocks);
  return k && k.L === b ? [climbHole(k)] : [];
}
function climbOf(blocks) {
  const v = DATA.variants.find(x => x.blocks === blocks);
  return v ? suiteClimb(v) : null;
}
// Holes in b's interior floor, inside its plastered walls.
function innerFloorHoles(b, blocks) {
  const k = climbOf(blocks);
  return houseLinks(blocks).links.filter(k => k.H === b && k.kind === 'well')
    .map(k => linkRect(k, ...wellSpan(k), WALL + .005, WALL + k.depth)).concat(k && k.H === b ? [climbHole(k)] : []);
}
// Floor kept free of furniture: the approach to every link of b.
function linkKeepOut(b, blocks) {
  const c = climbOf(blocks);
  return houseLinks(blocks).links.filter(k => k.L === b || k.H === b).map(k => {
    if (k.kind === 'well' && k.H === b) return linkRect(k, wellSpan(k)[0] - .3, wellSpan(k)[1] + .3, WALL - .1, WALL + k.depth + .6);
    const side = k.L === b ? -1 : 1;
    return linkRect(k, -k.w / 2 - .15, k.w / 2 + .15, side * (WALL - .1), side * (WALL + 1.1));
  }).concat(c && c.L === b ? [linkRect(c, -1.2, c.run + .2, -.1, c.w + .6)] : [],
    c && c.H === b ? [linkRect(c, c.th - .4, c.run + 1.2, -.4, c.w + .6)] : []);
}
// Where people come into b, as [threshold, a point 0.6 m further in]: doors, French doors,
// doorways, the top of a well's flight and the ends of the suite's stair.
function roomEntrances(b, v, neighbours, stair, withClimb = true) {
  const r = walkRadius + .03, c = withClimb ? suiteClimb(v) : null;
  const out = facadeEdges(b.poly).flatMap(edge => facadeWindows(b, edge, v.blocks, neighbours, stair)
    .filter(o => o.door || o.french).map(o => [edge.at(o.t, -(WALL + r)), edge.at(o.t, -(WALL + .6))]));
  for (const k of houseLinks(v.blocks).links) {
    if (k.L === b) out.push([linkPoint(k, 0, -(WALL + r)), linkPoint(k, 0, -(WALL + .6))]);
    if (k.H === b && k.kind !== 'well') out.push([linkPoint(k, 0, WALL + r), linkPoint(k, 0, WALL + .6)]);
    if (k.H === b && k.kind === 'well') {
      const t = k.dir * (k.w / 2 + k.run);
      out.push([linkPoint(k, t + k.dir * r, WALL + k.depth / 2), linkPoint(k, t + k.dir * .6, WALL + k.depth / 2)]);
    }
  }
  if (c && c.L === b) out.push([linkPoint(c, -r, c.w / 2), linkPoint(c, -.6, c.w / 2)]);
  if (c && c.H === b) out.push([linkPoint(c, c.run + r, c.w / 2), linkPoint(c, c.run + .6, c.w / 2)]);
  return out;
}
// A band 0.9 m wide along a segment, as a polygon.
function corridor(a, b, half = .45) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
  return [[a[0] - ux * half - uy * half, a[1] - uy * half + ux * half], [b[0] + ux * half - uy * half, b[1] + uy * half + ux * half],
    [b[0] + ux * half + uy * half, b[1] + uy * half - ux * half], [a[0] - ux * half + uy * half, a[1] - uy * half - ux * half]];
}
// Furniture-free floor options for b, tried in order: the link approaches and a clear circle
// at each entrance, then corridors joining the entrances (shortest spanning tree) bent along
// either axis, then straight.
function circulationOptions(b, v, entrances) {
  const base = linkKeepOut(b, v.blocks).concat(entrances.map(([a, c]) => corridor(a, c, .6))), ins = entrances.map(e => e[1]);
  const pairs = [], joined = [0];
  while (ins.length && joined.length < ins.length) {
    let best = null;
    for (const i of joined) ins.forEach((p, j) => {
      if (joined.includes(j)) return;
      const d = Math.hypot(p[0] - ins[i][0], p[1] - ins[i][1]);
      if (!best || d < best[2]) best = [i, j, d];
    });
    pairs.push([ins[best[0]], ins[best[1]]]); joined.push(best[1]);
  }
  const bent = first => pairs.flatMap(([a, c]) => {
    const knee = first ? [c[0], a[1]] : [a[0], c[1]];
    return [corridor(a, knee), corridor(knee, c)];
  });
  return [base, base.concat(bent(true)), base.concat(bent(false)), base.concat(pairs.map(([a, c]) => corridor(a, c)))];
}
// Floor height at local (t, d) inside a link, or null outside its walkable lane.
function linkHeight(k, t, d) {
  const dz = k.zH - k.zL;
  if (k.kind === 'well') {
    const s = t * k.dir - k.w / 2;
    if (d > WALL) return k.zL + dz * Math.max(0, Math.min(1, s / k.run));
    return k.zL;
  }
  if (k.kind === 'steps') return k.zL + dz * Math.max(0, Math.min(1, (d + WALL) / (2 * WALL)));
  return k.zL;
}

// Balustrades of a well as boxes [t0, t1, d0, d1, z0, z1]: the open side, then the landing end.
function wellRails(k) {
  const end = -k.dir * k.w / 2, top = k.dir * (k.w / 2 + k.run - .25), D = k.depth;
  return [[Math.min(end, top), Math.max(end, top), WALL + D - .1, WALL + D, k.zL, k.zH + .9],
    [end - .05, end + .05, WALL, WALL + D, k.zL, k.zH + .9]];
}
// Steps in the wall, and the well: treads, landing, pit wall and balustrades.
function linkMeshes(v) {
  const out = [];
  for (const k of houseLinks(v.blocks).links) {
    if (k.kind === 'doorway') continue;
    const fb = meshBuilder(), angle = Math.atan2(k.u[1], k.u[0]), dz = k.zH - k.zL;
    const box = (t0, t1, d0, d1, z0, z1, color) => fb.add('box', ...linkPoint(k, (t0 + t1) / 2, (d0 + d1) / 2), (z0 + z1) / 2,
      Math.abs(t1 - t0), Math.abs(d1 - d0), z1 - z0, angle, color);
    const info = {kind: 'block', variant: v.key, id: k.H.id, use: k.H.use, level: k.H.level};
    if (k.kind === 'steps') {
      const count = Math.max(2, Math.round(dz / .17)), go = 2 * WALL / count;
      for (let i = 0; i < count; i++)
        box(-k.w / 2, k.w / 2, -WALL + i * go, -WALL + (i + 1) * go, k.zL - .2, k.zL + dz * (i + 1) / count, palette.stone);
    } else {
      const D = k.depth, [s0, s1] = wellRails(k)[0];
      box(-k.w / 2, k.w / 2, -WALL, WALL + D, k.zL - .2, k.zL + .008, palette.clay);
      for (let i = 0; i < k.count; i++)
        box(k.dir * (k.w / 2 + i * LINK.going), k.dir * (k.w / 2 + (i + 1) * LINK.going), WALL, WALL + D,
          k.zL - .2, k.zL + dz * (i + 1) / k.count, palette.stone);
      box(k.dir * k.w / 2, k.dir * (k.w / 2 + k.run), WALL, WALL + .04, k.zL, k.zH, 0xeee6d8);
      for (const r of wellRails(k)) box(...r, 0xf1ebdf);
      box(s0, s1, WALL + D - .12, WALL + D + .02, k.zH + .88, k.zH + .93, palette.oak);
    }
    const m = fb.mesh(interiorMats.furniture, info, false);
    if (m) out.push(m);
  }
  return out;
}
