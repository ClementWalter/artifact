// Furnished interiors seen through the windows and open doors: each block gets a
// terracotta floor, white plastered walls 0.50 m in from the facade, a beamed reed
// ceiling, clear glass and low-poly furniture chosen from its use text.
const WALL = .50;
const interiorTile = (() => {
  // 30 cm terracotta tiles, four per 1.2 m texture repeat.
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), tones = ['#c27e55', '#b9744d', '#c98a60', '#b06c47', '#c4825a', '#bd7a50'];
  g.fillStyle = '#d8c3a6'; g.fillRect(0, 0, 256, 256);
  let seed = 11;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    g.fillStyle = tones[(i * 5 + j * 3) % tones.length];
    g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60);
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(${rnd() < .5 ? '90,45,25' : '235,190,150'},${.05 + rnd() * .08})`;
      g.fillRect(i * 64 + 2 + rnd() * 56, j * 64 + 2 + rnd() * 56, 3 + rnd() * 8, 2 + rnd() * 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding;
  return t;
})();
const reedTile = (() => {
  // Cane ceiling (kalami) between the beams.
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 16; i++) { g.fillStyle = ['#cdb68c', '#c2a97c', '#d4be96', '#bea47a'][i % 4]; g.fillRect(0, i * 4, 64, 4); }
  g.fillStyle = 'rgba(80,60,30,.25)'; for (let i = 0; i < 16; i++) g.fillRect(0, i * 4 + 3, 64, 1);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding;
  return t;
})();
const interiorMats = {
  floor: new THREE.MeshLambertMaterial({color: 0xc4c4c4, map: interiorTile, emissive: 0x2a170c}),
  ceiling: new THREE.MeshLambertMaterial({color: 0xa8a8a8, map: reedTile, side: THREE.DoubleSide, emissive: 0x241a0e}),
  wall: new THREE.MeshLambertMaterial({color: 0xbcb2a2, map: typeof plasterMap !== 'undefined' ? plasterMap : null, emissive: 0x2b241b, side: THREE.DoubleSide}),
  furniture: new THREE.MeshLambertMaterial({color: 0xc8c8c8, vertexColors: true, emissive: 0x1a140d}),
  glow: new THREE.MeshLambertMaterial({color: 0xf3e6cc, emissive: 0xffc77e, emissiveIntensity: 0}),
  glass: new THREE.MeshPhongMaterial({color: 0x52686c, transparent: true, opacity: .12, specular: 0x404040,
    shininess: 160, depthWrite: false, side: THREE.DoubleSide}),
};
// Darker albedo stands for the sky light a room does not get; emissive adds
// daylight bounce, and warm lamplight after dusk.
const interiorBase = {floor: .3, ceiling: .3, wall: .25, furniture: .3};
function interiorLight(elevation) {
  const night = 1 - THREE.MathUtils.smoothstep(elevation, -.10, .055);
  for (const k in interiorBase) interiorMats[k].emissiveIntensity = interiorBase[k] * (1 + 7 * night);
  interiorMats.glow.emissiveIntensity = .15 + 2.6 * night;
}
if (typeof updateWindowLight === 'function') {
  const windowLight = updateWindowLight;
  updateWindowLight = function (elevation) { windowLight(elevation); interiorLight(elevation); };
}

// Unit templates, non-indexed so they merge into one buffer per block and material.
const interiorTemplates = {
  box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
  cyl: new THREE.CylinderGeometry(.5, .5, 1, 10).toNonIndexed(),
  ball: new THREE.IcosahedronGeometry(.5, 0),
};
// With a log, every piece also records its plan footprint and height range (walk collisions).
function meshBuilder(log = null) {
  const pos = [], nor = [], col = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3();
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), c = new THREE.Color();
  return {
    count: () => pos.length / 3,
    // Box/cylinder/ball centred at local (x, y, z), sized (w along angle, d across, h up).
    add(kind, x, y, z, w, d, h, angle, color) {
      if (log) log.push({x, y, z0: z - h / 2, z1: z + h / 2, hw: w / 2, hd: d / 2, angle});
      q.setFromAxisAngle(up, angle);
      m.compose(V(x, y, z), q, v.set(w, h, d)); nm.getNormalMatrix(m); c.set(color);
      const g = interiorTemplates[kind], P = g.attributes.position, N = g.attributes.normal;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.push(v.x, v.y, v.z);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z);
        col.push(c.r, c.g, c.b);
      }
    },
    quad(a, b, cc, d) {
      for (const p of [a, b, cc, a, cc, d]) pos.push(p.x, p.y, p.z);
      v.subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
      for (let i = 0; i < 6; i++) { nor.push(v.x, v.y, v.z); col.push(1, 1, 1); }
    },
    mesh(material, info, shadow = true) {
      if (!pos.length) return null;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      // World-space UVs keep the plaster grain at a constant scale.
      const uv = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] + pos[i + 2], pos[i + 1]);
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(g, material);
      mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.userData = info;
      return mesh;
    },
  };
}

// Inset of a footprint by the wall thickness (mitred corners); null if a corner folds over.
function insetPolygon(poly, d) {
  const edges = facadeEdges(poly), n = poly.length, out = [];
  for (let i = 0; i < n; i++) {
    const e0 = edges[(i - 1 + n) % n], e1 = edges[i];
    const [ax, ay] = e0.at(0, -d), [bx, by] = e1.at(0, -d);
    const cross = e0.dx * e1.dy - e0.dy * e1.dx;
    if (Math.abs(cross) < 1e-3) { out.push([bx, by]); continue; }
    const s = ((bx - ax) * e1.dy - (by - ay) * e1.dx) / cross;
    out.push([ax + e0.dx * s, ay + e0.dy * s]);
  }
  const ok = out.every((p, i) => {
    const q = out[(i + 1) % n], e = edges[i];
    return (q[0] - p[0]) * e.dx + (q[1] - p[1]) * e.dy > .02;
  });
  return ok ? out : null;
}

// Largest rectangle of free floor, aligned with the longest facade: {cx, cy, ax, ay, len, wid}.
function roomRectangle(inner, keepOut = []) {
  const edges = facadeEdges(inner), e = edges.reduce((a, b) => (b.len > a.len ? b : a));
  const ax = e.dx, ay = e.dy, bx = -ay, by = ax, step = .1;
  const us = inner.map(([x, y]) => x * ax + y * ay), ws = inner.map(([x, y]) => x * bx + y * by);
  const u0 = Math.min(...us), w0 = Math.min(...ws);
  const nu = Math.ceil((Math.max(...us) - u0) / step), nw = Math.ceil((Math.max(...ws) - w0) / step);
  const heights = new Array(nu).fill(0);
  let best = {area: 0};
  for (let j = 0; j < nw; j++) {
    const w = w0 + (j + .5) * step;
    for (let i = 0; i < nu; i++) {
      const u = u0 + (i + .5) * step, x = u * ax + w * bx, y = u * ay + w * by;
      const free = inPoly([x, y], inner) && inner.every((p, k) => distanceToSegment(x, y, p, inner[(k + 1) % inner.length]) > .06) &&
        !keepOut.some(poly => inPoly([x, y], poly));
      heights[i] = free ? heights[i] + 1 : 0;
    }
    // Largest rectangle in the histogram ending on row j.
    const stack = [];
    for (let i = 0; i <= nu; i++) {
      const hgt = i < nu ? heights[i] : 0;
      while (stack.length && heights[stack[stack.length - 1]] >= hgt) {
        const top = stack.pop(), hh = heights[top], left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const area = hh * (i - left);
        if (area > best.area) best = {area, i0: left, i1: i, j0: j - hh + 1, j1: j + 1};
        if (i === nu && !stack.length) break;
      }
      stack.push(i);
    }
  }
  if (!best.area) return null;
  const uc = u0 + (best.i0 + best.i1) / 2 * step, wc = w0 + (best.j0 + best.j1) / 2 * step;
  let len = (best.i1 - best.i0) * step, wid = (best.j1 - best.j0) * step, rx = ax, ry = ay;
  if (wid > len) { [len, wid] = [wid, len]; rx = bx; ry = by; }
  return {cx: uc * ax + wc * bx, cy: uc * ay + wc * by, ax: rx, ay: ry, len, wid};
}

// The four sides of the room rectangle as walls, quietest first (fewest openings, then longest).
function roomWalls(rect, openings) {
  const {cx, cy, ax, ay, len, wid} = rect, bx = -ay, by = ax;
  const sides = [
    {ox: cx - bx * wid / 2, oy: cy - by * wid / 2, ax, ay, len, depth: wid},
    {ox: cx + bx * wid / 2, oy: cy + by * wid / 2, ax: -ax, ay: -ay, len, depth: wid},
    {ox: cx - ax * len / 2, oy: cy - ay * len / 2, ax: -bx, ay: -by, len: wid, depth: len},
    {ox: cx + ax * len / 2, oy: cy + ay * len / 2, ax: bx, ay: by, len: wid, depth: len},
  ];
  for (const s of sides) {
    s.nx = -s.ay; s.ny = s.ax;
    s.angle = Math.atan2(s.ay, s.ax);
    s.openings = openings.filter(o => {
      const px = o.x - s.ox, py = o.y - s.oy, along = px * s.ax + py * s.ay, into = px * s.nx + py * s.ny;
      return into < .9 && Math.abs(along) < s.len / 2 + .4;
    }).length;
  }
  return sides.sort((a, b) => a.openings - b.openings || b.len - a.len);
}

// Room types from the block's use text, by priority; null leaves the room empty.
const roomKinds = [
  ['dortoir', /dortoir/i], ['jeux', /jeux/i], ['suite', /suite/i], ['cabines', /cabine/i],
  ['cuisine', /cuisine|kitchenette/i], ['salon', /salon|séjour/i], ['repas', /salle à manger|repas/i],
  ['chambre', /chambre/i], ['bureau', /bureau/i], ['entree', /entrée|escalier/i],
  ['service', /buanderie|technique|remise|garage/i], ['bain', /salle de bain|salle d'eau|dressing|wc/i],
];
function roomKind(block) {
  const use = block.use || '';
  const hit = roomKinds.find(([, re]) => re.test(use));
  if (hit) return hit[0];
  // The early sketches carry only a level: living below, bedrooms above.
  return block.level ? 'chambre' : 'salon';
}

const palette = {
  linen: 0xf3efe6, plinth: 0xf1ebdf, oak: 0x8a6a4a, walnut: 0x5e4636, rush: 0xc8ab78, sofa: 0xe4dacb,
  indigo: 0x3d5873, ochre: 0xc79a4a, clay: 0xb5694a, olive: 0x7d8457, sea: 0x5f8f9a, stone: 0xe6e0d4,
  leaf: 0x5d7a45, leaf2: 0x718c52, pot: 0xa8613f, brass: 0xb59a5c, iron: 0x2e2e2c, felt: 0x2f5d4a,
};
// Aegean seascapes: sky, sea and shore bands.
const paintings = [[0xd9e4e6, 0x2f6f8f, 0xd8c39a], [0xf0d9b5, 0x3d5873, 0xb5694a], [0xe6ecea, 0x5f8f9a, 0x7d8457]];
const bookColors = [0x8c3b2f, 0x2f4a63, 0xd9c9a3, 0x55663b, 0xb58a3c, 0x6b4a6b, 0xe8e2d4, 0x3b3b3b, 0xa65e3c];

// Furniture placed in a wall frame: p along the wall from its middle, q into the room.
function furnisher(fb, gb, wall, z0) {
  const at = (p, q) => [wall.ox + wall.ax * p + wall.nx * q, wall.oy + wall.ay * p + wall.ny * q];
  const box = (p, q, z, w, d, h, color, b = fb) => b.add('box', ...at(p, q), z0 + z, w, d, h, wall.angle, color);
  const cyl = (p, q, z, r, h, color, b = fb) => b.add('cyl', ...at(p, q), z0 + z, 2 * r, 2 * r, h, 0, color);
  const ball = (p, q, z, r, color) => fb.add('ball', ...at(p, q), z0 + z, 2 * r, 2 * r, 2 * r * .9, p * 3 + q, color);
  const f = {
    wall, box, cyl, ball,
    lamp(p, q, z) {
      cyl(p, q, z + .14, .055, .28, palette.clay);
      cyl(p, q, z + .38, .15, .22, 0, gb);
    },
    floorLamp(p, q) {
      cyl(p, q, .015, .15, .03, palette.iron); cyl(p, q, .75, .015, 1.45, palette.iron);
      cyl(p, q, 1.5, .2, .26, 0, gb);
    },
    pendant(p, q, h) {
      cyl(p, q, h - .4, .006, .8, palette.iron); cyl(p, q, h - .88, .2, .16, 0, gb);
    },
    plant(p, q, big = false) {
      const s = big ? 1.4 : 1;
      cyl(p, q, .2 * s, .18 * s, .4 * s, palette.pot);
      ball(p, q, .62 * s, .3 * s, palette.leaf);
      ball(p + .14 * s, q + .08 * s, .85 * s, .22 * s, palette.leaf2);
      ball(p - .12 * s, q - .05 * s, .95 * s, .18 * s, palette.leaf);
    },
    rug(p, q, w, d, color, border = palette.linen) {
      box(p, q, .006, w, d, .012, border);
      box(p, q, .009, w - .16, d - .16, .012, color);
    },
    bed(p, width, length, throwColor, q0 = 0) {
      const q = q0 + length / 2;
      box(p, q, .17, width + .1, length + .06, .34, palette.plinth);
      box(p, q + .02, .42, width, length - .02, .18, palette.linen);
      box(p, q + length * .27, .52, width + .04, length * .42, .05, throwColor);
      for (const s of [-1, 1]) box(p + s * width / 4, q0 + .28, .58, width / 2 - .1, .34, .13, palette.linen);
      box(p, q0 + .03, .6, width + .1, .06, .84, palette.oak);
    },
    nightstands(p, width, q0 = 0) {
      for (const s of [-1, 1]) {
        const x = p + s * (width / 2 + .34);
        box(x, q0 + .25, .25, .42, .4, .5, palette.oak);
        f.lamp(x, q0 + .25, .5);
      }
    },
    shelf(p, w, h, q0 = 0, books = !SMALL) {
      const d = .32, rows = Math.max(2, Math.round(h / .38));
      for (const s of [-1, 1]) box(p + s * (w / 2 - .02), q0 + d / 2, h / 2, .04, d, h, palette.oak);
      let seed = Math.round(Math.abs(p * 97 + w * 13)) + 3;
      const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      for (let r = 0; r <= rows; r++) {
        const z = r * (h - .04) / rows + .02;
        box(p, q0 + d / 2, z, w - .04, d, .035, palette.oak);
        if (!books || r === rows) continue;
        let x = p - w / 2 + .06;
        while (x < p + w / 2 - .14) {
          if (rnd() < .12) { x += .12; continue; }
          const bw = .025 + rnd() * .035, bh = .2 + rnd() * .1;
          box(x + bw / 2, q0 + d / 2 + .02, z + .02 + bh / 2, bw, .22, bh, bookColors[(rnd() * bookColors.length) | 0]);
          x += bw + .004;
        }
      }
    },
    chair(p, q, facing) {
      const c = Math.cos(facing), s = Math.sin(facing);
      const off = (u, v) => [p + u * c - v * s, q + u * s + v * c];
      box(p, q, .45, .44, .44, .04, palette.rush);
      box(...off(0, -.2), .68, .42, .04, .44, palette.walnut);
      for (const [u, v] of [[-.19, -.19], [.19, -.19], [-.19, .19], [.19, .19]]) box(...off(u, v), .22, .035, .035, .44, palette.walnut);
    },
    table(p, q, w, d, chairs) {
      box(p, q, .74, w, d, .05, palette.oak);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) box(p + sx * (w / 2 - .08), q + sy * (d / 2 - .08), .36, .07, .07, .72, palette.oak);
      const n = Math.max(1, Math.floor(w / .62));
      for (let i = 0; i < n && chairs; i++) {
        const x = p - w / 2 + (i + .5) * w / n;
        f.chair(x, q - d / 2 - .12, 0); f.chair(x, q + d / 2 + .12, Math.PI);
      }
    },
    sofa(p, q0, w) {
      const q = q0 + .45;
      box(p, q, .22, w, .9, .44, palette.sofa);
      box(p, q0 + .12, .62, w - .3, .22, .42, palette.sofa);
      for (const s of [-1, 1]) box(p + s * (w / 2 - .1), q, .5, .2, .9, .22, palette.sofa);
      const cushions = [palette.indigo, palette.ochre, palette.clay];
      for (let i = 0; i < 3; i++) box(p + (i - 1) * (w - .5) / 3, q0 + .3, .62, .42, .14, .38, cushions[i]);
    },
    armchair(p, q, facing) {
      const c = Math.cos(facing), s = Math.sin(facing);
      const off = (u, v) => [p + u * c - v * s, q + u * s + v * c];
      box(p, q, .22, .8, .8, .44, palette.rush);
      box(...off(0, -.32), .6, .8, .16, .4, palette.rush);
      box(p, q, .48, .62, .62, .1, palette.linen);
    },
  };
  return f;
}

// Layouts per room kind; each receives the furnisher of its quietest wall that fits.
function furnishRoom(kind, walls, fb, gb, z0, ceiling) {
  // A room too narrow for its main piece gets a console, a lamp and a plant.
  const fit = walls.find(w => w.depth >= (kind === 'jeux' ? 3.0 : 2.3) && w.len >= 1.45);
  if (!fit && !['entree', 'service', 'bain'].includes(kind)) kind = 'entree';
  const f = furnisher(fb, gb, fit || walls[0], z0), {len, depth} = f.wall;
  const across = furnisher(fb, gb, walls.find(w => Math.abs(w.ax * f.wall.ax + w.ay * f.wall.ay) < .5 && w !== f.wall) || walls[1], z0);
  const plantCorner = g => g.plant(g.wall.len / 2 - .35, .35);
  if (kind === 'suite' || kind === 'chambre') {
    const w = Math.min(kind === 'suite' && len > 3.4 ? 1.8 : 1.6, len - .1);
    f.bed(0, w, 2.05, kind === 'suite' ? palette.sea : palette.olive);
    if (len > w + 1.0) f.nightstands(0, w);
    if (depth > 3.2) f.rug(0, 2.4, Math.min(len - .4, w + 1), 1.2, palette.clay);
    if (kind === 'suite' && depth > 3.6) f.armchair(-len / 2 + .6, depth - .7, Math.PI * .8);
    plantCorner(across);
    if (across.wall.len > 2.4) across.shelf(-across.wall.len / 2 + .7, 1.0, 1.9);
  } else if (kind === 'dortoir' || kind === 'cabines') {
    // Built-in masonry bunks along the quiet wall.
    const n = Math.max(1, Math.min(kind === 'cabines' ? 2 : 3, Math.floor(len / 1.25)));
    for (let i = 0; i < n; i++) {
      const p = -len / 2 + (i + .5) * len / n;
      f.bed(p, .9, 1.95, [palette.indigo, palette.ochre, palette.sea][i % 3]);
      if (kind === 'dortoir' && ceiling - z0 > 2.4) {
        const top = 1.35;
        f.box(p, 1.0, top, 1.0, 1.95, .12, palette.plinth);
        f.box(p, 1.0, top + .14, .9, 1.9, .16, palette.linen);
        f.box(p, .3, top + .26, .6, .34, .12, palette.linen);
        f.box(p, 1.4, top + .24, .94, .7, .05, [palette.clay, palette.olive, palette.indigo][i % 3]);
        f.box(p + .47, 2.0, top / 2, .05, .05, top, palette.oak);
      }
    }
    if (depth > 3.0) f.rug(0, 2.6, Math.min(len - .4, 2.2), 1.0, palette.indigo);
    plantCorner(across);
    if (across.wall.len > 2.0) across.shelf(-across.wall.len / 2 + .6, .9, 1.6);
  } else if (kind === 'jeux') {
    // Table tennis in the middle, low sofa and shelves of games.
    const q = depth / 2;
    if (len > 5.4 && depth > 3.6) {
      f.box(0, q, .74, 2.74, 1.525, .04, palette.felt);
      f.box(0, q, .835, .02, 1.6, .15, palette.linen);
      for (const s of [-1, 1]) f.box(s * .9, q, .37, .1, 1.2, .72, palette.iron);
    } else f.table(0, q, 1.4, .9, true);
    f.sofa(-len / 2 + 1.3, 0, Math.min(2.2, len / 2 - .3));
    f.shelf(len / 2 - .9, 1.4, 1.8);
    f.rug(-len / 2 + 1.3, 1.4, 2.4, 1.4, palette.ochre);
    plantCorner(across);
  } else if (kind === 'salon') {
    const w = Math.min(2.6, len - .8);
    f.sofa(0, 0, w);
    f.rug(0, 1.6, w + .4, 1.9, palette.indigo);
    f.box(0, 1.6, .2, 1.1, .6, .4, palette.walnut);
    f.box(.2, 1.6, .43, .3, .22, .06, bookColors[0]);
    if (depth > 3.2) { f.armchair(-w / 2 + .3, 2.9, Math.PI * 1.15); f.armchair(w / 2 - .3, 2.9, Math.PI * .85); }
    if (len > w + 1.2) f.floorLamp(w / 2 + .35, .35);
    plantCorner(across);
    if (across.wall.len > 2.6) across.shelf(0, Math.min(2.2, across.wall.len - 1.4), 2.0);
  } else if (kind === 'cuisine' || kind === 'repas') {
    if (kind === 'cuisine') {
      const run = Math.min(len - .4, 3.6), p = -len / 2 + .2 + run / 2;
      f.box(p, .31, .43, run, .62, .86, 0xe9e3d6);
      f.box(p, .32, .885, run + .02, .65, .04, palette.stone);
      f.box(p - run / 4, .33, .9, .5, .4, .02, 0xb9b6ae);
      f.box(p, .15, 1.6, run * .85, .28, .04, palette.oak);
      if (!SMALL) for (let i = 0; i < 9; i++) f.cyl(p - run * .38 + i * run * .095, .15, 1.69, .045, .14, [palette.clay, palette.linen, palette.olive][i % 3]);
      f.box(p + run / 4, .32, .93, .55, .5, .04, palette.iron);
    } else f.box(0, .24, .45, Math.min(len - .6, 1.8), .45, .9, palette.walnut);
    const tl = Math.min(len - 1.6, 2.4), q = Math.max(1.9, Math.min(depth / 2 + .3, depth - 1.0));
    if (tl > .8 && depth > 2.6) {
      f.table(0, q, tl, .95, true);
      for (const s of [-1, 1]) if (tl > 1.6) f.pendant(s * tl / 4, q, ceiling - z0); else if (s > 0) f.pendant(0, q, ceiling - z0);
    }
    plantCorner(across);
  } else if (kind === 'bureau') {
    f.box(0, .4, .74, Math.min(1.6, len - .6), .75, .04, palette.oak);
    for (const s of [-1, 1]) f.box(s * (Math.min(1.6, len - .6) / 2 - .05), .4, .36, .05, .7, .72, palette.oak);
    f.chair(0, 1.0, Math.PI); f.lamp(.5, .3, .76);
    if (across.wall.len > 1.8) across.shelf(0, Math.min(2.0, across.wall.len - .6), 2.0);
    plantCorner(f);
  } else if (kind === 'entree') {
    f.box(0, .2, .4, Math.min(1.4, len - .6), .38, .8, palette.walnut);
    f.lamp(.4, .2, .8); f.plant(-len / 2 + .4, .4, true);
    f.box(0, .2, .82, .5, .26, .06, palette.clay);
  } else if (kind === 'service') {
    f.shelf(0, Math.min(2.0, len - .6), 1.8, 0, false);
    for (let i = 0; i < 4 && !SMALL; i++) f.box(-.7 + i * .45, .16, .54 + (i % 2) * .7, .36, .26, .24, [palette.rush, palette.linen][i % 2]);
  } else if (kind === 'bain') {
    f.box(0, .25, .4, Math.min(1.2, len - .6), .5, .8, palette.stone);
    f.box(0, .04, 1.45, .7, .03, .8, 0x8fa4a8);
    f.plant(len / 2 - .4, .35);
  }
}

// Whether the free floor of a furnished room joins all its entrances (10 cm flood fill).
function roomConnected(b, v, inner, pieces, entrances) {
  if (entrances.length < 2) return true;
  const cells = obstacleGrid(pieces), wells = houseLinks(v.blocks).links.filter(k => k.kind === 'well' && k.H === b), climb = suiteClimb(v);
  const xs = inner.map(p => p[0]), ys = inner.map(p => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), step = .1;
  const nx = Math.ceil((Math.max(...xs) - x0) / step), ny = Math.ceil((Math.max(...ys) - y0) / step);
  const free = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + .5) * step, y = y0 + (j + .5) * step;
    free[j * nx + i] = inPoly([x, y], inner) && inner.every((p, k) => distanceToSegment(x, y, p, inner[(k + 1) % inner.length]) >= walkRadius) &&
      !wells.some(k => { const [t, d] = linkLocal(k, x, y), [s0, s1] = wellSpan(k); return t > s0 - walkRadius && t < s1 && d < WALL + k.depth + walkRadius; }) &&
      !(climb && climbCuts(climb, b, x, y, walkRadius)) && !obstacleHit(cells, x, y, b.z0) ? 1 : 0;
  }
  const cellOf = ([x, y]) => {
    let best = -1, dist = .1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const d = Math.hypot(x0 + (i + .5) * step - x, y0 + (j + .5) * step - y);
      if (free[j * nx + i] && d < dist) { dist = d; best = j * nx + i; }
    }
    return best;
  };
  const targets = entrances.map(e => cellOf(e[0]));
  if (targets.some(c => c < 0)) return false;
  const seen = new Uint8Array(nx * ny), queue = [targets[0]];
  seen[targets[0]] = 1;
  while (queue.length) {
    const c = queue.pop(), i = c % nx, j = (c - i) / nx;
    for (const [a, d] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const n = d * nx + a;
      if (a >= 0 && d >= 0 && a < nx && d < ny && free[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
    }
  }
  return targets.every(c => seen[c]);
}

// Window and door replacements: hides the opaque infill and glass of every opening.
const _interiorMatrix = new THREE.Matrix4(), _interiorPos = new THREE.Vector3(), _interiorZero = new THREE.Matrix4().makeScale(0, 0, 0);
function clearOpenings(meshes, targets) {
  for (const mesh of meshes) {
    let changed = false;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, _interiorMatrix); _interiorPos.setFromMatrixPosition(_interiorMatrix);
      if (targets.some(t => t.distanceToSquared(_interiorPos) < 1e-6)) { mesh.setMatrixAt(i, _interiorZero); changed = true; }
    }
    if (changed) mesh.instanceMatrix.needsUpdate = true;
  }
}

function furnishBlock(b, v, neighbours, stair) {
  const info = {kind: 'block', variant: v.key, id: b.id, use: b.use, level: b.level};
  const inner = insetPolygon(b.poly, WALL) || insetPolygon(b.poly, .05);
  if (!inner) return [];
  const ceiling = ceilingOf(b), floor = b.z0 + .01, log = [];
  const shell = meshBuilder(), fb = meshBuilder(log), gb = meshBuilder(log), glass = meshBuilder(), hidden = [], openingsAt = [], views = [];
  const paint = b.group === 'guest' ? finish.sage : finish.blue;
  const outer = facadeEdges(b.poly), innerEdges = facadeEdges(inner);
  outer.forEach((edge, k) => {
    const ie = innerEdges[k], shift = (inner[k][0] - b.poly[k][0]) * edge.dx + (inner[k][1] - b.poly[k][1]) * edge.dy;
    const P = (t, z, d) => V(...edge.at(t, d), z);
    const W = (t, z) => V(...ie.at(t - shift), z);
    const strip = (l, r, lo, hi) => { if (r - l > .001 && hi - lo > .001) shell.quad(W(r, lo), W(l, lo), W(l, hi), W(r, hi)); };
    const ops = facadeOpenings(b, edge, v.blocks, neighbours, stair);
    let start = shift;
    const top0 = ceiling - b.z0;
    for (const o of ops) {
      const l = o.t - o.width / 2, r = o.t + o.width / 2, sill = b.z0 + o.sill, top = b.z0 + o.top, mid = (sill + top) / 2;
      strip(start, l, b.z0, ceiling); strip(l, r, b.z0, sill); strip(l, r, top, ceiling); start = r;
      if (o.doorway) {
        // Plastered jambs and soffit through the inner half of the wall; links.js draws the floor.
        shell.quad(P(l, sill, -REVEAL), P(l, top, -REVEAL), P(l, top, -WALL), P(l, sill, -WALL));
        shell.quad(P(r, top, -REVEAL), P(r, sill, -REVEAL), P(r, sill, -WALL), P(r, top, -WALL));
        shell.quad(P(l, top, -WALL), P(r, top, -WALL), P(r, top, -REVEAL), P(l, top, -REVEAL));
        openingsAt.push({x: edge.at(o.t, -WALL)[0], y: edge.at(o.t, -WALL)[1]});
        continue;
      }
      // Inner reveals from the frame to the plastered room face.
      shell.quad(P(l, sill, -REVEAL), P(l, top, -REVEAL), P(l, top, -WALL), P(l, sill, -WALL));
      shell.quad(P(r, top, -REVEAL), P(r, sill, -REVEAL), P(r, sill, -WALL), P(r, top, -WALL));
      shell.quad(P(l, top, -WALL), P(r, top, -WALL), P(r, top, -REVEAL), P(l, top, -REVEAL));
      openingsAt.push({x: edge.at(o.t, -WALL)[0], y: edge.at(o.t, -WALL)[1]});
      views.push({x: edge.at(o.t, -WALL)[0], y: edge.at(o.t, -WALL)[1], ux: -edge.nx, uy: -edge.ny});
      const frame = (t, d, z, w, dd, h, c) => fb.add('box', ...edge.at(t, d), z, w, dd, h, edge.angle, c);
      if (o.door) {
        hidden.push(P(o.t, mid, -REVEAL), P(o.t + o.width * .3, b.z0 + o.sill + .98, .08 - REVEAL));
        for (const dz of [-.47, .38]) hidden.push(P(o.t, mid + dz, .042 - REVEAL));
        // Leaf swung 75 degrees into the room on its left hinge.
        const a = 75 * Math.PI / 180, ux = edge.dx * Math.cos(a) - edge.nx * Math.sin(a), uy = edge.dy * Math.cos(a) - edge.ny * Math.sin(a);
        const [hx, hy] = edge.at(l + .03, -REVEAL - .03), lw = o.width - .06;
        fb.add('box', hx + ux * lw / 2, hy + uy * lw / 2, mid, lw, .05, top - sill, Math.atan2(uy, ux), paint);
        for (const dz of [-.47, .38]) fb.add('box', hx + ux * lw / 2 - edge.nx * .03, hy + uy * lw / 2 - edge.ny * .03, mid + dz, lw - .19, .02, .67, Math.atan2(uy, ux), b.group === 'guest' ? 0x4c6359 : 0x354e59);
        fb.add('box', hx + ux * lw * .85 - edge.nx * .05, hy + uy * lw * .85 - edge.ny * .05, sill + .98, .05, .05, .08, Math.atan2(uy, ux), finish.brass);
        shell.quad(P(r, sill, -REVEAL), P(l, sill, -REVEAL), P(l, sill, -WALL), P(r, sill, -WALL));
      } else if (o.french) {
        // French door: both glazed leaves swung just past square into the room, threshold in the reveal.
        hidden.push(P(o.t, mid, -REVEAL), P(o.t, mid, .042 - REVEAL), P(o.t, mid, .075 - REVEAL), P(o.t, mid + .12, .075 - REVEAL));
        for (const s of [-1, 1]) frame(o.t + s * (o.width / 2 - .03), -REVEAL, mid, .06, .06, top - sill, paint);
        frame(o.t, -REVEAL, top - .03, o.width, .06, .06, paint);
        const a = 95 * Math.PI / 180, lw = o.width / 2 - .06;
        for (const s of [-1, 1]) {
          const ux = s * edge.dx * Math.cos(a) - edge.nx * Math.sin(a), uy = s * edge.dy * Math.cos(a) - edge.ny * Math.sin(a);
          const [hx, hy] = edge.at(o.t - s * (o.width / 2 - .06), -REVEAL - .03), cx = hx + ux * lw / 2, cy = hy + uy * lw / 2;
          const ang = Math.atan2(uy, ux);
          for (const z of [sill + .06, top - .06]) fb.add('box', cx, cy, z, lw, .05, .08, ang, paint);
          for (const e of [-1, 1]) fb.add('box', hx + ux * (lw / 2 + e * (lw / 2 - .03)), hy + uy * (lw / 2 + e * (lw / 2 - .03)), mid, .05, .05, top - sill - .04, ang, paint);
          glass.add('box', cx, cy, mid, lw - .08, .01, top - sill - .16, ang, 0xffffff);
        }
        shell.quad(P(r, sill, -REVEAL), P(l, sill, -REVEAL), P(l, sill, -WALL), P(r, sill, -WALL));
      } else {
        hidden.push(P(o.t, mid, -REVEAL), P(o.t, mid, .042 - REVEAL));
        for (const s of [-1, 1]) frame(o.t + s * (o.width / 2 - .03), -REVEAL, mid, .06, .06, top - sill, paint);
        for (const z of [sill + .03, top - .03]) frame(o.t, -REVEAL, z, o.width, .06, .06, paint);
        glass.add('box', ...edge.at(o.t, -REVEAL), mid, o.width - .1, .012, top - sill - .1, edge.angle, 0xffffff);
        // Deep plastered window seat.
        frame(o.t, -(REVEAL + WALL) / 2 - .02, sill - .03, o.width + .02, WALL - REVEAL + .06, .06, 0xece4d2);
      }
    }
    strip(start, shift + ie.len, b.z0, ceiling);
  });
  // A painting on the wall facing each window, where the view through it lands.
  for (const w of views) {
    let best = Infinity;
    inner.forEach((p, k) => {
      const q = inner[(k + 1) % inner.length], ex = q[0] - p[0], ey = q[1] - p[1], den = w.ux * ey - w.uy * ex;
      if (Math.abs(den) < 1e-9) return;
      const tt = ((p[0] - w.x) * ey - (p[1] - w.y) * ex) / den, uu = ((p[0] - w.x) * w.uy - (p[1] - w.y) * w.ux) / den;
      if (uu > .15 && uu < .85 && tt > .2) best = Math.min(best, tt);
    });
    if (best < 1.8 || best > 12) continue;
    const x = w.x + w.ux * (best - .03), y = w.y + w.uy * (best - .03), angle = Math.atan2(-w.ux, w.uy);
    if (openingsAt.some(o => Math.hypot(x - o.x, y - o.y) < 1.0)) continue;
    const [sky, sea, sand] = paintings[Math.abs(Math.round(x * 7 + y * 3)) % paintings.length];
    fb.add('box', x, y, b.z0 + 1.6, .9, .03, .7, angle, palette.oak);
    fb.add('box', x - w.ux * .012, y - w.uy * .012, b.z0 + 1.72, .8, .03, .26, angle, sky);
    fb.add('box', x - w.ux * .012, y - w.uy * .012, b.z0 + 1.52, .8, .03, .14, angle, sea);
    fb.add('box', x - w.ux * .012, y - w.uy * .012, b.z0 + 1.39, .8, .03, .12, angle, sand);
  }
  // Floor and cane ceiling with timber beams across the short span.
  const plane = (z, mat, holes = []) => {
    const s = shape(inner);
    holes.forEach(h => s.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))));
    const g = new THREE.ShapeGeometry(s); g.rotateX(-Math.PI / 2); g.translate(0, z, 0);
    const P = g.attributes.position, uv = [];
    for (let i = 0; i < P.count; i++) uv.push(P.getX(i) / 1.2, -P.getZ(i) / 1.2);
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.userData = info; return m;
  };
  const out = [plane(floor, interiorMats.floor, innerFloorHoles(b, v.blocks)), plane(ceiling, interiorMats.ceiling, roofHoles(b, v.blocks))];
  // Beams follow the room's largest free rectangle; the furniture takes the first layout
  // that keeps every entrance reachable.
  const rect = roomRectangle(inner), kind = roomKind(b), ins = roomEntrances(b, v, neighbours, stair);
  let furnished = null;
  if (kind) for (const keep of circulationOptions(b, v, ins)) {
    const r = roomRectangle(inner, keep);
    if (!r || r.len <= 1.4 || r.wid <= 1.4) continue;
    const trial = log.slice(), probe = meshBuilder(trial);
    furnishRoom(kind, roomWalls(r, openingsAt), probe, meshBuilder(trial), floor - .01, ceiling);
    furnished = {kind, rect: r};
    if (roomConnected(b, v, inner, trial, ins)) break;
  }
  if (rect) {
    const bx = -rect.ay, by = rect.ax, climb = suiteClimb(v), cuts = climb && climb.L === b ? [climbHole(climb, .3)] : [];
    for (let s = -rect.len / 2 + .35; s < rect.len / 2; s += .7) {
      const x = rect.cx + rect.ax * s, y = rect.cy + rect.ay * s;
      // Beam spans wall to wall along the short axis.
      let lo = -20, hi = 20;
      inner.forEach((p, k) => {
        const q = inner[(k + 1) % inner.length], ex = q[0] - p[0], ey = q[1] - p[1], den = bx * ey - by * ex;
        if (Math.abs(den) < 1e-9) return;
        const tt = ((p[0] - x) * ey - (p[1] - y) * ex) / den, uu = ((p[0] - x) * by - (p[1] - y) * bx) / den;
        if (uu < 0 || uu > 1) return;
        if (tt < 0) lo = Math.max(lo, tt); else hi = Math.min(hi, tt);
      });
      if (hi - lo > 30) continue;
      // No beam over the stair hole: the stair climbs through it.
      const across = [];
      for (let q = lo; q <= hi; q += .1) across.push([x + bx * q, y + by * q]);
      if (across.some(p => cuts.some(h => inPoly(p, h)))) continue;
      fb.add('box', x + bx * (lo + hi) / 2, y + by * (lo + hi) / 2, ceiling - .08, .12, hi - lo, .16, Math.atan2(rect.ay, rect.ax), palette.walnut);
    }
  }
  if (furnished) furnishRoom(furnished.kind, roomWalls(furnished.rect, openingsAt), fb, gb, floor - .01, ceiling);
  for (const [builder, mat, shadow] of [[shell, interiorMats.wall, false], [fb, interiorMats.furniture, !SMALL], [gb, interiorMats.glow, false], [glass, interiorMats.glass, false]]) {
    const m = builder.mesh(mat, info, shadow);
    if (m) out.push(m);
  }
  clearOpenings(house.children.filter(m => m.isInstancedMesh && m.userData.id === b.id), hidden);
  walkObstacles.push(...log);
  return out;
}

// Called after drawVariant: one interior per block, added to the house group.
// Furniture footprints of the drawn variant, for the walk collisions.
let walkObstacles = [], walkObstaclesKey = null;
function furnishInteriors(v) {
  const neighbours = houseNeighbours();
  const stair = roofStairs[v.key] || null;
  walkObstacles = []; walkObstaclesKey = v.key;
  const meshes = v.plan ? furnishPlan(v) : v.blocks.flatMap(b => furnishBlock(b, v, neighbours, stair)).concat(linkMeshes(v), climbMeshes(v));
  meshes.forEach(m => house.add(m));
  return meshes.length;
}
