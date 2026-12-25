// Plan of the walk: a north-up map centred on the walker (rooms of the floor they stand on,
// openings, the suite's stair, plot, neighbours, trees) with the place they are in.
const walkMap = document.getElementById('walkMap');
const walkMapPlace = document.getElementById('walkMapPlace');
const mapCtx = walkMap.getContext('2d');
// Half-width of the map in metres for each zoom; a click on the map cycles them.
const MAP_SPANS = [12, 30];
let mapSpan = 0, mapDrawnAt = 0;
walkMap.addEventListener('click', () => { mapSpan = (mapSpan + 1) % MAP_SPANS.length; mapDrawnAt = 0; drawWalkMap(); });

const roomName = b => (b.use || b.id).split(/,| avec /)[0];
// Where the walker stands: a room, a terrace roof, the garden or outside the plot.
function walkPlace(v, x, y, z) {
  const here = v ? v.blocks.filter(b => inPoly([x, y], b.poly)) : [];
  const planned = v && v.plan && v.plan.rooms.find(r => z > r.z - .3 && z < r.ceil - .5 && inPoly([x, y], r.poly));
  if (planned) return {name: tRoom(planned.name), level: planned.z};
  const room = here.find(b => z > b.z0 - .3 && z < b.z0 + b.h - .5);
  if (room) return {name: tRoom(roomName(room)), level: room.z0};
  if (here.some(b => Math.abs(b.z0 + b.h - z) < .35)) return {name: tRoom('Terrasse'), level: z};
  if (jettyTop(x, y) !== null) return {name: tRoom('Ponton'), level: z};
  if (waterDepth(x, y) > 0) return {name: tRoom(waterDepth(x, y) > SWIM_DEPTH - .25 ? 'À la nage' : 'Les pieds dans l’eau'), level: z};
  return {name: tRoom(inPoly([x, y], site.plot) ? 'Jardin' : inPoly([x, y], HARBOUR.beach) ? 'Plage' : 'Hors de la parcelle'), level: z};
}

// Blocks by their relation to the walker's floor: open on it, below it (roof) or above it.
function mapLevel(b, z) {
  if (b.z0 <= z + .3 && b.z0 + b.h > z + .3) return 'room';
  return b.z0 + b.h <= z + .3 ? 'roof' : 'above';
}

function drawWalkMap() {
  if (!walker) return;
  const box = walkMap.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if (!W || !H) return;
  if (walkMap.width !== W || walkMap.height !== H) { walkMap.width = W; walkMap.height = H; }
  const g = mapCtx, s = W / (2 * MAP_SPANS[mapSpan]), {x: wx, y: wy, z: wz} = walker;
  const P = ([x, y]) => [W / 2 + (x - wx) * s, H / 2 - (y - wy) * s];
  const path = pts => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.closePath(); };
  const v = walkVariant();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#e9e1cf'; g.fillRect(0, 0, W, H);
  g.lineJoin = 'round';
  // Neighbours and traced walls.
  g.fillStyle = '#c3bcb0'; g.strokeStyle = '#8f877a'; g.lineWidth = 1 * dpr;
  for (const poly of houseNeighbours()) if (poly.length > 2) { path(poly); g.fill(); g.stroke(); }
  g.strokeStyle = '#a0764a'; g.lineWidth = Math.max(1.5 * dpr, .4 * s);
  for (const t of shapes.values()) if (t.type === 'wall' && t.pts.length > 1) {
    g.beginPath(); t.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p))); g.stroke();
  }
  // Sea and jetties.
  g.fillStyle = '#9cc7d8'; path(HARBOUR.sea); g.fill();
  g.strokeStyle = '#d8d3c6';
  for (const j of HARBOUR.jetties) { g.lineWidth = Math.max(2 * dpr, j.w * s); g.beginPath(); g.moveTo(...P(j.a)); g.lineTo(...P(j.b)); g.stroke(); }
  // Plot boundary.
  g.setLineDash([5 * dpr, 4 * dpr]); g.strokeStyle = '#c98a00'; g.lineWidth = 1.6 * dpr;
  path(site.plot); g.stroke(); g.setLineDash([]);
  // Trees: around, and the plot's when the project keeps them.
  const project = document.getElementById('state').value !== 'now';
  const keep = document.getElementById('plotTrees')?.value !== 'clear';
  const trees = TREES.filter(t => !t.plot).concat(!project ? TREES.filter(t => t.plot && !t.leafy) : keep ? keptPlotTrees(v) : []);
  g.fillStyle = 'rgba(78,122,64,.55)';
  for (const t of trees) { const [px, py] = P([t.x, t.y]); g.beginPath(); g.arc(px, py, Math.max(2 * dpr, t.r * s), 0, 7); g.fill(); }
  if (v) drawMapHouse(g, v, P, path, s, dpr, wz);
  // Walker: view cone and arrow along the heading (x east = sin yaw, y north = cos yaw).
  const sx = Math.sin(walker.yaw), sy = -Math.cos(walker.yaw), half = camera.fov / 2 * Math.PI / 180 * camera.aspect;
  const cone = Math.min(W, H) * .32, a0 = Math.atan2(sy, sx);
  g.fillStyle = 'rgba(31,111,178,.18)';
  g.beginPath(); g.moveTo(W / 2, H / 2); g.arc(W / 2, H / 2, cone, a0 - Math.min(half, 1.2), a0 + Math.min(half, 1.2)); g.closePath(); g.fill();
  g.setTransform(dpr, 0, 0, dpr, W / 2, H / 2); g.rotate(a0 + Math.PI / 2);
  g.fillStyle = '#1f6fb2'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -8); g.lineTo(6, 6); g.lineTo(0, 3); g.lineTo(-6, 6); g.closePath(); g.fill(); g.stroke();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#1f2a2e'; g.font = '600 11px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('N', W / dpr - 12, 14);
  const place = walkPlace(v, wx, wy, wz);
  walkMapPlace.textContent = place.name;
}

// The variant's blocks as seen from the walker's floor, its openings and the suite's stair.
function drawMapHouse(g, v, P, path, s, dpr, z) {
  if (v.plan) return drawPlanMap(g, v, P, path, s, dpr, z);
  const blocks = v.blocks.slice().sort((a, b) => a.z0 - b.z0), wall = Math.max(1.5 * dpr, WALL * s);
  for (const b of blocks) {
    const level = mapLevel(b, z);
    path(b.poly);
    if (level === 'roof') { g.fillStyle = '#efe6d6'; g.fill(); g.strokeStyle = '#b8ab95'; g.lineWidth = 1 * dpr; g.stroke(); }
    else if (level === 'room') { g.fillStyle = '#fbf8f1'; g.fill(); g.strokeStyle = '#4a4a46'; g.lineWidth = wall; g.stroke(); }
  }
  for (const b of blocks) if (mapLevel(b, z) === 'above') {
    path(b.poly); g.setLineDash([3 * dpr, 3 * dpr]); g.strokeStyle = 'rgba(74,74,70,.6)'; g.lineWidth = 1 * dpr; g.stroke(); g.setLineDash([]);
  }
  const model = walkModel(v), onFloor = b => mapLevel(b, z) === 'room';
  // Openings cut through the drawn walls in the floor colour.
  g.strokeStyle = '#fbf8f1'; g.lineWidth = wall * 1.6; g.lineCap = 'butt';
  const gap = (c, u, half) => { g.beginPath(); g.moveTo(...P([c[0] - u[0] * half, c[1] - u[1] * half])); g.lineTo(...P([c[0] + u[0] * half, c[1] + u[1] * half])); g.stroke(); };
  for (const d of model.doors) if (onFloor(d.b)) gap(d.c, d.u, d.half + walkRadius + .07);
  for (const k of model.links) if (onFloor(k.L) || onFloor(k.H)) gap(k.c, k.u, (k.w || LINK.width) / 2);
  if (model.climb && (onFloor(model.climb.L) || onFloor(model.climb.H))) {
    const k = model.climb;
    path(linkRect(k, 0, k.run, 0, k.w)); g.fillStyle = '#c9a070'; g.fill();
    g.strokeStyle = '#7a5a36'; g.lineWidth = 1 * dpr;
    for (let t = 0; t <= k.run + .01; t += k.going) gap(linkPoint(k, t, k.w / 2), k.n, k.w / 2);
  }
}

// Redrawn at most ~15 times a second while walking.
function walkMapTick(now = performance.now()) {
  if (now - mapDrawnAt < 66) return;
  mapDrawnAt = now;
  drawWalkMap();
}
