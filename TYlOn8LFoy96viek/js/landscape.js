// Distant the island: relief shading and ground detail on the far layer, the white
// houses and the town, the monastery, the town's windmills,
// the rock and hillside scrub. Placement data: LANDSCAPE (tools/landscape_data.py).
const landscape = new THREE.Group();
landscape.userData.kind = 'landscape';

// Bilinear height of the 40 m Copernicus grid (local metres, sea at 0).
function farH(x, y) {
  const G = FAR_HG;
  const fx = Math.max(0, Math.min(G.nx - 1.001, (x - G.x0) / G.step));
  const fy = Math.max(0, Math.min(G.ny - 1.001, (y - G.y0) / G.step));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, H = (a, b) => G.h[b * G.nx + a];
  return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
}
// Downhill direction (radians, local frame) of the far grid at (x, y).
const farAspect = (x, y) => Math.atan2(farH(x, y - 5) - farH(x, y + 5), farH(x - 5, y) - farH(x + 5, y));

// Far layer shader: sun-driven relief shading, phrygana speckle, limestone
// outcrops on steep ground and dry-stone terrace lines near the camera.
const landSun = {value: new THREE.Vector3(0, 1, 0)};
function patchFarLayer(m) {
  m.material.onBeforeCompile = sh => {
    sh.uniforms.uSun = landSun;
    sh.vertexShader = 'varying vec3 vLp;\nvarying vec3 vLn;\n' + sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvLp = position; vLn = normal;');
    sh.fragmentShader = `varying vec3 vLp;
varying vec3 vLn;
uniform vec3 uSun;
float lsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lsNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lsHash(i), lsHash(i + vec2(1, 0)), f.x), mix(lsHash(i + vec2(0, 1)), lsHash(i + 1.0), f.x), f.y);
}
` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 n = normalize(vLn);
  vec2 q = vLp.xz;
  float land = smoothstep(0.5, 4.0, vLp.y);
  float d = distance(cameraPosition, vLp);
  float nearD = 1.0 - smoothstep(500.0, 3500.0, d);
  float slope = 1.0 - n.y;
  vec3 c = diffuseColor.rgb;
  // Erase the photo's own small bright blobs (roofs, which stand as 3D boxes):
  // take the darkest of five taps 1.5 px apart where the centre is much brighter.
  vec2 px = 1.5 / vec2(${FAR_SAT.size[0]}.0, ${FAR_SAT.size[1]}.0);
  vec3 mn = min(min(texture2D(map, vUv + vec2(px.x, 0.0)).rgb, texture2D(map, vUv - vec2(px.x, 0.0)).rgb),
                min(texture2D(map, vUv + vec2(0.0, px.y)).rgb, texture2D(map, vUv - vec2(0.0, px.y)).rgb));
  mn = mapTexelToLinear(vec4(mn, 1.0)).rgb * diffuse;
  float lum0 = dot(c, vec3(0.299, 0.587, 0.114)), lumMin = dot(mn, vec3(0.299, 0.587, 0.114));
  c = mix(c, mn, smoothstep(0.1, 0.25, lum0 - lumMin) * smoothstep(0.5, 4.0, vLp.y) * 0.85);
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  // Natural ground only: whitewashed houses and roads stay as photographed.
  float wild = land * (1.0 - smoothstep(0.22, 0.42, lum));
  float scrub = smoothstep(0.52, 0.8, lsNoise(q / 3.2) * 0.6 + lsNoise(q / 1.2 + 17.0) * 0.4);
  c *= mix(1.0, 0.6, scrub * wild * nearD);
  // Phrygana clumps and bare ground alternate every 10-30 m, seen from kilometres.
  float clump = lsNoise(q / 16.0 + 9.0) * 0.65 + lsNoise(q / 6.0 + 2.0) * 0.35;
  float farD = 1.0 - smoothstep(2500.0, 7000.0, d);
  c *= mix(1.0, mix(1.22, 0.72, smoothstep(0.3, 0.7, clump)), wild * farD);
  // The z15 photo leans cyan; hillsides are olive and ochre.
  c *= mix(vec3(1.0), vec3(1.08, 1.0, 0.82), wild);
  float rk = lsNoise(q / 11.0 + 5.0) * 0.6 + lsNoise(q / 3.7) * 0.4;
  float rock = smoothstep(0.6, 0.74, rk) * smoothstep(0.12, 0.4, slope) * wild * nearD;
  c = mix(c, vec3(0.42, 0.39, 0.34) * (0.7 + 0.6 * lsNoise(q / 1.5)), rock * 0.75);
  // Terraces: thin dark contour bands every 2.4 m of height, in patches.
  float tz = fract(vLp.y / 2.4 + lsNoise(q / 35.0) * 0.8);
  float patchT = smoothstep(0.45, 0.62, lsNoise(q / 140.0 + 3.0)) * smoothstep(0.04, 0.12, slope) * (1.0 - smoothstep(0.35, 0.5, slope));
  float terr = (1.0 - smoothstep(0.0, 0.09, tz)) * patchT * wild * (1.0 - smoothstep(150.0, 900.0, d)) * smoothstep(4.0, 12.0, vLp.y);
  c *= 1.0 - 0.35 * terr;
  // Relief: the photo is lit as flat ground; add the sun on the true slopes.
  float k = clamp(uSun.y * 4.0, 0.0, 1.0) * land;
  float lam = (0.45 + 0.55 * max(dot(n, uSun), 0.0)) / (0.45 + 0.55 * max(uSun.y, 0.05));
  c *= mix(1.0, clamp(lam, 0.55, 1.35), k);
  diffuseColor.rgb = c;
}`);
  };
  m.material.needsUpdate = true;
  m.onBeforeRender = () => landSun.value.copy(sun.position).sub(sun.target.position).normalize();
}

// Facade texture: whitewash with deep windows and a blue door, 1 or 2 storeys.
function facadeTexture(storeys) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32 * storeys;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
  for (let s = 0; s < storeys; s++) {
    const y = s * 32;
    g.fillStyle = '#3b4650'; g.fillRect(10, y + 10, 9, 11); g.fillRect(44, y + 10, 9, 11);
    if (s === storeys - 1) { g.fillStyle = '#2f6f9a'; g.fillRect(27, y + 12, 9, 20); }
  }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return t;
}
const landMats = {
  roof: new THREE.MeshLambertMaterial({color: 0xffffff}),
  stone: new THREE.MeshLambertMaterial({color: 0x5f5850, flatShading: true}),
  stoneDark: new THREE.MeshLambertMaterial({color: 0x5a5248, flatShading: true}),
  lime: new THREE.MeshLambertMaterial({color: 0xf4f1ea}),
  dome: new THREE.MeshLambertMaterial({color: 0xe8e2d6}),
  wood: new THREE.MeshLambertMaterial({color: 0x6b5440}),
  sail: new THREE.MeshLambertMaterial({color: 0xf1ece0, side: THREE.DoubleSide}),
  rock: new THREE.MeshLambertMaterial({color: 0x9a8a72, flatShading: true}),
  scrub: new THREE.MeshLambertMaterial({color: 0xffffff, flatShading: true}),
};

// Houses: two instanced boxes (one and two storeys), base on the slope,
// long side along the contour, colours from lime white to pale ochre.
function buildHouses() {
  const list = LANDSCAPE.houses.filter((_, i) => !SMALL || i % 2 === 0);
  const tones = [0xf6f4ee, 0xefeadf, 0xf3efe6, 0xe6dcc8, 0xd8c8a8];
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  [1, 2].forEach(storeys => {
    const own = list.filter(h => (h[4] >= 5) === (storeys === 2));
    const side = new THREE.MeshLambertMaterial({map: facadeTexture(storeys)});
    // BoxGeometry faces: +x, -x, +y (roof), -y, +z, -z.
    const im = new THREE.InstancedMesh(box, [side, side, landMats.roof, landMats.roof, side, side], own.length);
    const o = new THREE.Object3D(), col = new THREE.Color();
    own.forEach(([x, y, w, d, h, , tone], i) => {
      const z = farH(x, y), sink = 2.5;
      o.position.copy(V(x, y, z - sink));
      o.rotation.set(0, farAspect(x, y), 0);
      o.scale.set(d, h + sink, w);
      o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      im.setColorAt(i, col.setHex(tones[tone > 0.93 ? 4 : tone > 0.85 ? 3 : Math.floor(tone * 3.5)]));
    });
    im.userData.kind = 'landHouses';
    landscape.add(im);
  });
}

// monastery: a fortified polygon of grey stone with buttress
// towers and battlements, white chapels, domes and a bell tower inside.
function buildMonastery([mx, my, mz]) {
  const g = new THREE.Group(); g.userData.kind = 'monastery';
  const base = mz - 4, wallH = 15;
  const poly = [[-38, -6], [-30, -24], [-6, -30], [20, -28], [36, -14], [38, 8], [24, 26], [-4, 30], [-28, 22]];
  const outer = shape(poly);
  const inner = new THREE.Path();
  poly.slice().reverse().forEach(([x, y], i) => { const p = [x * 0.82, y * 0.78]; i ? inner.lineTo(...p) : inner.moveTo(...p); });
  outer.holes.push(inner);
  const wall = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, {depth: wallH, bevelEnabled: false}), landMats.stone);
  wall.geometry.rotateX(-Math.PI / 2); g.add(wall);
  // Courtyard floor and the inner buildings rising behind the walls.
  const floor = new THREE.Mesh(new THREE.ExtrudeGeometry(shape(poly.map(([x, y]) => [x * 0.84, y * 0.8])), {depth: wallH - 6, bevelEnabled: false}), landMats.stoneDark);
  floor.geometry.rotateX(-Math.PI / 2); g.add(floor);
  [[-14, 4, 16, 12, wallH + 3], [8, -10, 14, 10, wallH + 2], [14, 12, 10, 9, wallH + 1], [-20, -12, 9, 8, wallH + 2]].forEach(([x, y, w, d, h]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), landMats.lime); b.position.set(x, h / 2, -y); g.add(b);
  });
  [[-14, 4, 4.5, wallH + 3], [8, -10, 3.2, wallH + 2], [-4, 10, 2.6, wallH]].forEach(([x, y, r, h]) => {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.9, r * 0.9, 2.2, 16), landMats.lime);
    drum.position.set(x, h + 1.1, -y); g.add(drum);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), landMats.dome);
    dome.position.set(x, h + 2.2, -y); g.add(dome);
  });
  // Bell tower on the west side, with arched openings suggested by a dark band.
  const tower = new THREE.Mesh(new THREE.BoxGeometry(6, wallH + 12, 6), landMats.lime);
  tower.position.set(-30, (wallH + 12) / 2, 2); g.add(tower);
  const arches = new THREE.Mesh(new THREE.BoxGeometry(6.2, 2.6, 4), landMats.stoneDark);
  arches.position.set(-30, wallH + 8, 2); g.add(arches);
  // Buttress towers at the corners and battlements along the top of the walls.
  const towerGeo = new THREE.BoxGeometry(7, wallH + 3, 7);
  poly.forEach(([x, y], i) => {
    if (i % 2) return;
    const t = new THREE.Mesh(towerGeo, landMats.stone); t.position.set(x, (wallH + 3) / 2, -y); g.add(t);
  });
  const crenel = [];
  poly.forEach(([x0, y0], i) => {
    const [x1, y1] = poly[(i + 1) % poly.length], L = Math.hypot(x1 - x0, y1 - y0);
    for (let s = 1.2; s < L; s += 2.6) crenel.push([x0 + (x1 - x0) * s / L, y0 + (y1 - y0) * s / L, Math.atan2(y1 - y0, x1 - x0)]);
  });
  const cm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.4, 1.3, 1.1), landMats.stone, crenel.length);
  const o = new THREE.Object3D();
  crenel.forEach(([x, y, a], i) => { o.position.set(x, wallH + 0.65, -y); o.rotation.set(0, a, 0); o.updateMatrix(); cm.setMatrixAt(i, o.matrix); });
  g.add(cm);
  g.traverse(m => { if (m.isMesh) m.castShadow = false; });
  // The long axis of the fortress runs roughly east-north-east.
  g.rotation.y = 0.2;
  g.position.copy(V(mx, my, base));
  landscape.add(g);
}

// the town's windmills: three white towers with conical caps and sails, on the ridge.
function buildWindmills([wx, wy]) {
  const towerGeo = new THREE.CylinderGeometry(3.2, 3.8, 8, 14);
  const capGeo = new THREE.ConeGeometry(3.6, 3, 14);
  const sailGeo = new THREE.PlaneGeometry(1.6, 7); sailGeo.translate(0, 4.2, 0);
  [-34, 0, 34].forEach((dy, k) => {
    const x = wx + dy * 0.3, y = wy + dy, z = farH(x, y);
    const g = new THREE.Group(); g.position.copy(V(x, y, z - 1));
    const t = new THREE.Mesh(towerGeo, landMats.lime); t.position.y = 4; g.add(t);
    const cap = new THREE.Mesh(capGeo, landMats.wood); cap.position.y = 9.5; g.add(cap);
    const hub = new THREE.Group(); hub.position.set(0, 8.2, -3.9); hub.rotation.z = k * 0.4;
    for (let s = 0; s < 6; s++) { const p = new THREE.Mesh(sailGeo, landMats.sail); p.rotation.z = s * Math.PI / 3; hub.add(p); }
    g.add(hub); g.rotation.y = 0.9;
    landscape.add(g);
  });
}

// Deterministic pseudo-random numbers so the landscape is the same on every visit.
function landRand(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296); }

// Rock: the limestone rock at the tip of the Petra beach spit.
function buildRock([kx, ky]) {
  const rnd = landRand(11);
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const r = 1 + 0.18 * Math.sin(v.x * 7 + 1) * Math.cos(v.z * 5) + 0.12 * (rnd() - 0.5);
    p.setXYZ(i, v.x * r, Math.max(v.y, -0.2) * r, v.z * r);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, landMats.rock);
  m.scale.set(26, 24, 16); m.rotation.y = 0.5;
  m.position.copy(V(kx, ky, 1));
  landscape.add(m);
}

// Scrub and boulders on the natural slopes around the bay (not on houses,
// roads or sea): read from the far satellite photo's colour at each spot.
function buildScrub() {
  const img = new Image();
  img.onload = () => {
    const L = FAR_SAT, [[a, b, c], [d, e, f]] = L.affine;
    const cv = document.createElement('canvas'); cv.width = L.size[0]; cv.height = L.size[1];
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, cv.width, cv.height).data;
    const rnd = landRand(5), n = SMALL ? 2000 : 6000, bushes = [], rocks = [];
    const [hx0, hx1, hy0, hy1] = SAT[0].bounds;
    for (let tries = 0; tries < n * 6 && bushes.length < n; tries++) {
      const r = 160 + 900 * Math.pow(rnd(), 1.4), t = rnd() * Math.PI * 2;
      const x = r * Math.cos(t), y = r * Math.sin(t);
      if (x > hx0 && x < hx1 && y > hy0 && y < hy1) continue;
      const z = farH(x, y); if (z < 4) continue;
      const i = Math.round(a * x + b * y + c), j = Math.round(d * x + e * y + f), k = 4 * (j * cv.width + i);
      const R = px[k], G = px[k + 1], B = px[k + 2], lum = (R + G + B) / 3;
      if (lum > 125 || B > G + 6) continue;
      const slope = Math.hypot(farH(x + 5, y) - farH(x - 5, y), farH(x, y + 5) - farH(x, y - 5)) / 10;
      (slope > 0.45 && rnd() < 0.15 ? rocks : bushes).push([x, y, z]);
    }
    const o = new THREE.Object3D(), col = new THREE.Color();
    const bm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), landMats.scrub, bushes.length);
    bushes.forEach(([x, y, z], i) => {
      const s = 0.4 + 0.7 * rnd();
      o.position.copy(V(x, y, z - 0.3)); o.rotation.set(0, rnd() * 3, 0); o.scale.set(s * 1.3, s * 0.7, s * 1.1);
      o.updateMatrix(); bm.setMatrixAt(i, o.matrix);
      bm.setColorAt(i, col.setHSL(0.2 + 0.07 * rnd(), 0.16 + 0.14 * rnd(), 0.2 + 0.1 * rnd()));
    });
    const rm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), landMats.rock, rocks.length);
    rocks.forEach(([x, y, z], i) => {
      const s = 0.8 + 1.4 * rnd();
      o.position.copy(V(x, y, z - 0.4 * s)); o.rotation.set(rnd(), rnd() * 3, rnd()); o.scale.set(s * 1.4, s, s * 1.1);
      o.updateMatrix(); rm.setMatrixAt(i, o.matrix);
    });
    bm.userData.kind = rm.userData.kind = 'landScrub';
    landscape.add(bm, rm);
  };
  img.src = FAR_SAT.file;
}

(function buildLandscape() {
  if (typeof LANDSCAPE === 'undefined') return;
  const far = scene.children.find(o => o.userData.kind === 'far');
  if (far) patchFarLayer(far);
  const lm = LANDSCAPE.landmarks;
  buildHouses();
  buildMonastery(lm.monastery);
  buildWindmills(lm.windmills);
  buildRock(lm.rock);
  buildScrub();
  scene.add(landscape);
})();
