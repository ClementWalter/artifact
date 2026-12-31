// The bay beyond the photographed core (data/bay.json, tools/bay_layer.py): 3 x 3 km of
// satellite photo on its relief and true coastline, the houses at their real footprints, the trees
// where the photo shows them, and Rock, the rock at the tip of the spit of Petra.
const bay = new THREE.Group(); bay.name = 'bay'; bay.userData.kind = 'bay'; scene.add(bay);
const inBay = (x, y) => x > BAY.bounds[0] && x < BAY.bounds[1] && y > BAY.bounds[2] && y < BAY.bounds[3];
const smooth01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// Bilinear height of the horizon's 40 m Copernicus grid (local metres, sea at 0).
function horizonH(x, y) {
  const G = FAR_HG;
  const fx = Math.max(0, Math.min(G.nx - 1.001, (x - G.x0) / G.step)), fy = Math.max(0, Math.min(G.ny - 1.001, (y - G.y0) / G.step));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, H = (a, b) => G.h[b * G.nx + a];
  return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
}
// Heights at the nodes: the core's relief along its border, the horizon's along the outer rim.
const bayH = (() => {
  const [cx0, cx1, cy0, cy1] = SAT[0].bounds, [x0, x1, y0, y1] = BAY.bounds, out = new Float32Array(BAY.nx * BAY.ny);
  for (let j = 0; j < BAY.ny; j++) for (let i = 0; i < BAY.nx; i++) {
    const k = j * BAY.nx + i, x = x0 + i * BAY.step, y = y0 + j * BAY.step;
    const cx = Math.max(cx0, Math.min(cx1, x)), cy = Math.max(cy0, Math.min(cy1, y)), away = Math.hypot(x - cx, y - cy);
    let z = BAY.h[k] / 10;
    // At sea the coastline rules, not the core's coarser relief.
    if (BAY.shore[k] > 0 || !away) z += (hAt(cx, cy) - z) * (1 - smooth01(away / 90));
    const rim = Math.min(x - x0, x1 - x, y - y0, y1 - y);
    if (rim < 200) { const far = horizonH(x, y); z += ((far > .5 ? far : -3) - z) * (1 - smooth01(rim / 200)); }
    out[k] = z;
  }
  return out;
})();
// Ground height of the bay at a point (m), negative under the sea; null outside.
function bayHeight(x, y) {
  if (!inBay(x, y)) return null;
  const fx = Math.min(BAY.nx - 1.001, (x - BAY.bounds[0]) / BAY.step), fy = Math.min(BAY.ny - 1.001, (y - BAY.bounds[2]) / BAY.step);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, k = j * BAY.nx + i;
  return (bayH[k] * (1 - u) + bayH[k + 1] * u) * (1 - v) + (bayH[k + BAY.nx] * (1 - u) + bayH[k + BAY.nx + 1] * u) * v;
}
// Height of the distant ground: the bay's own relief, else the horizon's.
const farH = (x, y) => bayHeight(x, y) ?? horizonH(x, y);

const bayPhoto = texLoader.load(SMALL ? 'bay_2k.jpg' : 'bay.jpg');
bayPhoto.encoding = THREE.sRGBEncoding; bayPhoto.anisotropy = 16;
// Viewpoint for the ground shaders: r128 fills cameraPosition for lit and custom materials only.
const eyeUniform = {value: camera.position};
// The photo's 0.7 m pixels take a finer grain near the eye; the layer fades into the horizon at its rim.
const bayMat = photoMat({map: bayPhoto, transparent: true});
bayMat.onBeforeCompile = sh => {
  sh.uniforms.uEye = eyeUniform;
  sh.vertexShader = 'varying vec3 vBay;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBay = position;');
  sh.fragmentShader = `varying vec3 vBay;
uniform vec3 uEye;
float byHash(vec2 p) { vec3 r = fract(vec3(p.xyx) * 0.1031); r += dot(r, r.yzx + 33.33); return fract((r.x + r.y) * r.z); }
float byNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(byHash(i), byHash(i + vec2(1, 0)), f.x), mix(byHash(i + vec2(0, 1)), byHash(i + 1.0), f.x), f.y);
}
` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{
  vec2 q = vBay.xz;
  float d = distance(uEye, vBay), near = 1.0 - smoothstep(120.0, 700.0, d);
  // Each octave turns its grid, so no weave shows.
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8); vec2 q1 = turn * q, q2 = turn * q1, q3 = turn * q2;
  float n1 = byNoise(q1 * 1.1), n2 = byNoise(q2 * 2.9), n3 = byNoise(q3 * 8.0), g = n1 * 0.35 + n2 * 0.35 + n3 * 0.3;
  // Scrub on the open ground: soft dark clumps frayed by the fine grain; roads, paler, stay clean.
  float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), wild = 1.0 - smoothstep(0.16, 0.3, lum);
  float tuft = smoothstep(0.50, 0.62, byNoise(q2 * 0.7 + 31.0) * 0.45 + n2 * 0.25 + n3 * 0.3);
  diffuseColor.rgb *= mix(1.0, (0.35 + 1.3 * g) * (1.1 - 0.42 * tuft * wild), near);
  float rim = min(min(q.x - ${BAY.bounds[0]}.0, ${BAY.bounds[1]}.0 - q.x), min(-q.y - ${BAY.bounds[2]}.0, ${BAY.bounds[3]}.0 + q.y));
  diffuseColor.a = smoothstep(20.0, 190.0, rim);
}`);
};

// Under the bay the horizon layer stays a little lower, so its coarser hills never show through.
scene.children.filter(o => o.userData.kind === 'far').forEach(m => {
  const p = m.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) { const z = bayHeight(p.getX(i), -p.getZ(i)); if (z !== null) p.setY(i, Math.min(p.getY(i), z - 1)); }
});

(function bayGround() {
  const {nx, ny, step} = BAY, [x0, x1, y0, y1] = BAY.bounds, [cx0, cx1, cy0, cy1] = SAT[0].bounds;
  const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = x0 + i * step, y = y0 + j * step;
    // The ring of nodes inside the core dips under its finer ground.
    const core = x > cx0 && x < cx1 && y > cy0 && y < cy1;
    pos[3 * k] = x; pos[3 * k + 1] = bayH[k] - (core ? 1.5 : 0); pos[3 * k + 2] = -y;
    uv[2 * k] = (x - x0) / (x1 - x0); uv[2 * k + 1] = (y - y0) / (y1 - y0);
  }
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const x = x0 + (i + .5) * step, y = y0 + (j + .5) * step;
    if (x > cx0 + step && x < cx1 - step && y > cy0 + step && y < cy1 - step) continue;
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, bayMat); m.userData.kind = 'bayGround'; m.renderOrder = 1; bay.add(m);
})();

// One storey of whitewash, 32 m wide: windows with or without shutters, doors, arches and blank wall in no order.
function bayFacade() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d'), M = 32;
  g.fillStyle = '#f3efe6'; g.fillRect(0, 0, 1024, 128);
  // Rain and lime: faint vertical streaks.
  for (let k = 0; k < 260; k++) { g.fillStyle = `rgba(150,140,120,${.015 + .03 * (k * 7 % 5) / 5})`; g.fillRect(k * 397 % 1024, k * 53 % 90, 2 + k % 5, 20 + k * 31 % 60); }
  const hole = (x, w, sill, h, frame, shutter) => {
    const X = x * M, W = w * M, H = h / 3.1 * 128, Y = 128 - (sill + h) / 3.1 * 128;
    if (shutter) { g.fillStyle = frame; g.fillRect(X - W * .52, Y, W * 2.04, H); }
    g.fillStyle = frame; g.fillRect(X - 2, Y - 2, W + 4, H + 4); g.fillStyle = '#29333b'; g.fillRect(X, Y, W, H);
    g.fillStyle = frame; g.fillRect(X + W / 2 - 1, Y, 2, H); if (h < 1.6) g.fillRect(X, Y + H / 2 - 1, W, 2);
    g.fillStyle = 'rgba(120,110,95,.25)'; g.fillRect(X - 3, Y + H + 3, W + 6, 3);
  };
  const blue = '#4d7f9f', wood = '#7a6248', grey = '#8a8d86';
  hole(1.2, .8, .95, 1.15, blue, true); hole(5.1, 1, 0, 2.15, wood); hole(7, .75, .95, 1.15, wood); hole(13.2, .8, .95, 1.15, grey, true);
  hole(15.6, .8, .95, 1.15, grey, true); hole(19.4, 1.9, 0, 2.2, wood); hole(25.3, .5, 1.3, .6, blue); hole(27.5, 1, 0, 2.15, blue); hole(29.7, .8, .95, 1.15, blue);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// Houses: walls up from the lowest corner of the footprint, a parapet round a flat plastered roof.
const bayHouses = BAY.houses.map(([h, ...p]) => ({h, pts: nbCCW(p.reduce((a, v, i) => (i % 2 ? a[a.length - 1].push(v) : a.push([v]), a), []))}))
  .filter(({pts}) => {
    const x = pts.reduce((t, p) => t + p[0], 0) / pts.length, y = pts.reduce((t, p) => t + p[1], 0) / pts.length, [mx, my] = LANDSCAPE.landmarks.monastery;
    return Math.hypot(x - mx, y - my) > 55 && !Object.values(NEIGHBOURS).some(d => (d.blocks || []).some(b => inPoly([x, y], b.poly)));
  });
(function buildBayHouses() {
  const wall = {p: [], n: [], uv: [], i: [], c: []}, top = {p: [], n: [], uv: [], i: []}, rail = {p: [], n: [], uv: [], i: []};
  const [x0, x1, y0, y1] = BAY.bounds, PAR = .35;
  const quad = (B, pts, n, uvs, shade = 1) => {
    const at = B.p.length / 3;
    pts.forEach(([x, y, z], k) => { B.p.push(x, z, -y); B.n.push(n[0], n[2], -n[1]); B.uv.push(...uvs[k]); if (B.c) B.c.push(shade, shade * .985, shade * .95); });
    B.i.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  bayHouses.forEach(({h, pts}, s) => {
    const zs = pts.map(([x, y]) => farH(x, y)), low = Math.min(...zs), roof = Math.max(...zs) * .5 + low * .5 + h, storeys = h > 5.5 ? 2 : 1;
    pts.forEach((a, k) => {
      const b = pts[(k + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .3) return;
      const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L, 0], u = (s * 13 + k * 9) % 32 / 32, side = 1 - .06 * ((s * 7) % 4);
      // Short returns stay blank: a strip of plain plaster of the texture.
      const [u0, u1] = L < 2 ? [.30, .31] : [u, u + L / 32], floor = (roof - low) / storeys, vTop = Math.min(storeys + PAR / floor, storeys + .02);
      quad(wall, [[...a, low - 1], [...b, low - 1], [...b, roof + PAR], [...a, roof + PAR]], n, [[u0, -1 / floor], [u1, -1 / floor], [u1, vTop], [u0, vTop]], side);
      const inA = [a[0] - n[0] * .25, a[1] - n[1] * .25], inB = [b[0] - n[0] * .25, b[1] - n[1] * .25];
      quad(rail, [[...a, roof + PAR], [...b, roof + PAR], [...inB, roof + PAR], [...inA, roof + PAR]], [0, 0, 1], [[.27, 1], [.28, 1], [.28, 1], [.27, 1]]);
      quad(rail, [[...inB, roof], [...inA, roof], [...inA, roof + PAR], [...inB, roof + PAR]], [-n[0], -n[1], 0], [[.27, 1], [.28, 1], [.28, 1], [.27, 1]]);
    });
    const at = top.p.length / 3;
    pts.forEach(([x, y]) => { top.p.push(x, roof, -y); top.n.push(0, 1, 0); top.uv.push((x - x0) / (x1 - x0), (y - y0) / (y1 - y0)); });
    THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(...p)), []).forEach(t => top.i.push(...t.map(k => at + k)));
  });
  const mesh = (B, mat, kind) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2)); g.setIndex(B.i);
    if (B.c) g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
    const m = new THREE.Mesh(g, mat); m.userData.kind = kind; bay.add(m);
  };
  mesh(wall, new THREE.MeshLambertMaterial({map: bayFacade(), vertexColors: true}), 'bayHouses');
  mesh(rail, new THREE.MeshLambertMaterial({color: lin(0xf1eee6)}), 'bayHouses');
  mesh(top, new THREE.MeshLambertMaterial({color: lin(0xd9d2c4)}), 'bayRoofs');
})();

// Trees in the photo's own colour, as lumpy crowns; the smaller ones are left out on small screens.
// updateBayTrees() (trees.js) puts leaves on those around the viewer and hides their lump.
const bayTrees = BAY.trees.filter(([x, y, r]) => (!SMALL || r > 2.6) && !TREES.some(t => Math.abs(t.x - x) < 3 && Math.abs(t.y - y) < 3)).map(([x, y, r, ...rgb]) => ({x, y, z: farH(x, y), r, h: 1.55 * r, rgb})).filter(t => t.z > .2);
const bayLumps = (() => {
  const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, col = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const r = .86 + .3 * Math.sin(v.x * 5.1 + 1.7) * Math.sin(v.y * 4.3 + .4) * Math.sin(v.z * 4.7 + 2.2), shade = .55 + .45 * smooth01((v.y + 1) / 1.7);
    p.setXYZ(i, v.x * r, (v.y < 0 ? v.y * .7 : v.y) * r, v.z * r); col.set([shade, shade, shade], 3 * i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({vertexColors: true, flatShading: true}), bayTrees.length), o = new THREE.Object3D(), c = new THREE.Color();
  bayTrees.forEach(({x, y, z, r, rgb: [R, G, B]}, i) => {
    const k = Math.abs((x * 7.31 + y * 3.17) % 1), tall = r * (.75 + .35 * k);
    o.position.copy(V(x, y, z + tall * .75)); o.rotation.set(0, k * 6.28, 0); o.scale.set(r, tall, r * (.85 + .3 * k)); o.updateMatrix();
    // The photo shows a crown with its own shadow: lighter in full light.
    m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.setRGB(1.25 * R / 255, 1.25 * G / 255, 1.15 * B / 255).convertSRGBToLinear().multiplyScalar(1.5));
  });
  m.userData.kind = 'bayTrees'; m.userData.rest = m.instanceMatrix.array.slice(); m.frustumCulled = false; bay.add(m);
  return m;
})();

// Rock: an ochre cone of rubble under an overhanging block, after the photos from the beach of Petra.
(function buildRock() {
  const hash = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y, z) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = smooth01(x - i), g = smooth01(y - j), h = smooth01(z - k), mix = (a, b, t) => a + (b - a) * t;
    const face = l => mix(mix(hash(i, j, l), hash(i + 1, j, l), f), mix(hash(i, j + 1, l), hash(i + 1, j + 1, l), f), g);
    return mix(face(k), face(k + 1), h);
  };
  const rough = (x, y, z) => noise(x / 9, y / 9, z / 6) * .5 + noise(x / 4 + 7, y / 4, z / 3) * .28 + noise(x / 1.7, y / 1.7 + 3, z / 1.3) * .22;
  // Height and radius (m) up the rock; the block juts out above a hollow neck.
  const profile = [[-2, 28], [0, 26], [3, 22], [6, 18], [8.5, 14.5], [10.5, 11.6], [12.5, 13], [15, 13.8], [17.5, 12.4], [19.3, 9], [20.2, 4.5], [20.5, 0]];
  const at = z => { let k = 1; while (k < profile.length - 1 && profile[k][0] < z) k++; const [za, ra] = profile[k - 1], [zb, rb] = profile[k]; return ra + (rb - ra) * (z - za) / (zb - za); };
  const N = 110, M = 70, pos = [], col = [], idx = [], pale = lin(0xb79c78), ochre = lin(0x94744f), dark = lin(0x54473a), c = new THREE.Color();
  for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) {
    const a = (i % N) / N * 2 * Math.PI, z = -2 + 22.5 * j / M, base = at(z), X = base * Math.cos(a), Y = base * Math.sin(a), q = rough(X, Y, z);
    // The block leans out to the south-west, over the beach.
    const r = base * (.72 + .56 * q), lean = z > 9 ? (z - 9) * .22 : 0;
    pos.push(1.15 * r * Math.cos(a) - lean, z + 2.2 * (q - .5) * (j < M ? 1 : 0), -.9 * r * Math.sin(a) + lean * .6);
    const hollow = z > 9 && z < 12 ? .5 : 0, pit = smooth01((.42 - q) / .16) * .7;
    c.copy(ochre).lerp(pale, noise(X / 2 + 9, Y / 2, z / 2)).lerp(dark, Math.max(hollow, pit, z < .8 ? .6 : 0)); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, d = a + N + 1; idx.push(a, b, d, b, d + 1, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({vertexColors: true, side: THREE.DoubleSide}));
  const [x, y] = [-97, -664]; m.position.copy(V(x, y, 1)); m.rotation.y = .35; m.userData.kind = 'rock'; bay.add(m);
})();
