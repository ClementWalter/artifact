// Scene, camera, lights, ground layers, plot terraces, existing structures.
const site = DATA.site;
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// Local metres: x east, y north, z up  ->  three: X east, Y up, Z south.
const V = (x, y, z) => new THREE.Vector3(x, z, -y);
const CX = 10, CY = 9.5;

const stage = document.getElementById('stage');
// Small screens: fewer pixels, a lighter shadow map and no post-processing keep phones fluid.
const SMALL = Math.min(innerWidth, innerHeight) < 700;
// Logarithmic depth keeps the sea and the far relief apart kilometres away. Large screens
// antialias in the multisampled target of post.js; small screens on the canvas itself.
const renderer = new THREE.WebGLRenderer({antialias: SMALL, logarithmicDepthBuffer: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, SMALL ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Photos are sRGB; lit volumes go through a filmic curve so whites keep detail.
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 9000);
const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.target.copy(V(CX, CY, 3.5));
controls.maxPolarAngle = Math.PI * 0.49;
controls.maxDistance = 900;
controls.enableDamping = true;
function setPerspective() { camera.position.copy(V(CX - 24, CY - 30, 26)); controls.update(); }
setPerspective();

// Blue shade from the sky above, warm light bounced off sand and stone below.
const hemi = new THREE.HemisphereLight(0xa9cbef, 0xd6b994, 0.6); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(SMALL ? 2048 : 4096, SMALL ? 2048 : 4096);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;
// The shadow box spans the plot and its near neighbours: about 2.5 cm per shadow texel.
Object.assign(sun.shadow.camera, {left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 200});
sun.target.position.copy(V(CX, CY, 0));
scene.add(sun, sun.target);

// Sky: physical atmosphere (examples Sky.js) driven by the sun position in placeSun().
// Clean Dodecanese air: low turbidity, strong Rayleigh blue, a tight sun halo.
const sky = new THREE.Sky(); sky.scale.setScalar(8000); scene.add(sky);
sky.material.uniforms.turbidity.value = 2.2; sky.material.uniforms.rayleigh.value = 1.6;
sky.material.uniforms.mieCoefficient.value = 0.003; sky.material.uniforms.mieDirectionalG.value = 0.86;
// The formula's sky is chalky by day: `grade` (1 in daylight, 0 from dusk) deepens it to the blue of the photos.
sky.material.uniforms.grade = {value: 0};
sky.material.fragmentShader = sky.material.fragmentShader.replace('void main() {', 'uniform float grade; void main() {')
  .replace(/gl_FragColor = vec4\( retColor, 1.0 \);/, `float grey = dot( retColor, vec3( 0.3333 ) );
    retColor = max( vec3( 0.0 ), mix( vec3( grey ), retColor, 1.0 + 1.3 * grade ) ) * mix( vec3( 1.0 ), vec3( 0.62, 0.55, 0.66 ), grade );
    gl_FragColor = vec4( retColor, 1.0 );`);
// Sea haze over the distance; aegeanLight() keeps it on the sky's horizon tone.
scene.fog = new THREE.Fog(0xc9d9e4, 500, 11000);

function shape(poly) {
  const s = new THREE.Shape();
  poly.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y));
  return s;
}
// Extrude a footprint polygon from z0 to z1.
function prism(poly, z0, z1, mat) {
  const g = new THREE.ExtrudeGeometry(shape(poly), {depth: z1 - z0, bevelEnabled: false});
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.y = z0;
  m.castShadow = m.receiveShadow = true;
  return m;
}
const mat = c => new THREE.MeshLambertMaterial({color: c});
const M = {
  ground: mat(0xd9c9a3), high: mat(0xcbb78c), beach: mat(0xe3d3ae), outer: mat(0xcdbf9f),
  wall: mat(0xb59a6a), lime: mat(0xfbfaf5), lime0: mat(0xefe9dc), guest: mat(0xe7eef3),
  band: new THREE.MeshBasicMaterial({color: 0x9cc3dc, transparent: true, opacity: .55}),
  sea: new THREE.MeshLambertMaterial({color: 0x2d6f8f}), well: mat(0xe9e4d6),
};

// Site: outer ground, sea to the west, plot terraces, retaining wall, neighbours.
const siteGroup = new THREE.Group(); scene.add(siteGroup);
// Ground = Google satellite imagery, georeferenced by an affine fit from the
// surveyor's EGSA87 coordinates: a wide z19 layer for the bay, a sharp z21
// layer around the plot. The plot terraces carry the z21 image on their tops.
// Terrain: Copernicus GLO-30 surface model on a 5 m local grid, pulled to the
// surveyed ground level around the plot. Inside the plot the surveyed
// terraces take over, so the draped photo is pushed under them there.
function hRaw(x, y) {
  const fx = Math.max(0, Math.min(HG.nx - 1.001, (x - HG.x0) / HG.step));
  const fy = Math.max(0, Math.min(HG.ny - 1.001, (y - HG.y0) / HG.step));
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, H = (ii, jj) => HG.h[jj * HG.nx + ii];
  return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
}
function inPoly([x, y], poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// The bay read on the drone photos stays under water where the relief is too coarse to know it.
const hAt = (x, y) => inPoly([x, y], site.plot) ? Math.min(hRaw(x, y), 2.0) : inPoly([x, y], HARBOUR.sea) ? Math.min(hRaw(x, y), -.4) : hRaw(x, y);
const texLoader = new THREE.TextureLoader();
// Unlit photo materials (satellite, scan, drone): placeSun() dims them at dusk and night.
const photoMats = [];
const photoLight = {level: 1, warmth: 0};
// New photo materials start at the current daylight, whenever they finish loading.
const photoMat = params => { const m = new THREE.MeshBasicMaterial(Object.assign({toneMapped: false}, params)); photoMats.push(m); setPhotoLight(photoLight.level, photoLight.warmth); return m; };
function setPhotoLight(level, warmth) {
  photoLight.level = level; photoLight.warmth = warmth;
  // level is perceptual (0 black, 1 as photographed); colours are linear, hence the gamma.
  const l = Math.pow(level, 2.2);
  photoMats.forEach(m => m.color.setRGB(l, l * (1 - 0.12 * warmth), l * (1 - 0.3 * warmth)));
}
const layerMat = SAT.map(L => {
  const t = texLoader.load(L.file); t.anisotropy = 8;
  if ('encoding' in t) t.encoding = THREE.sRGBEncoding;
  return photoMat({map: t});
});
// UVs from local metres through each layer's affine (local x,y -> image px).
function drape(geom, L) {
  const [[a, b, c], [d, e, f]] = L.affine, [W, H] = L.size;
  const pos = geom.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = -pos.getZ(i);
    uv[2 * i] = (a * x + b * y + c) / W; uv[2 * i + 1] = 1 - (d * x + e * y + f) / H;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geom;
}
const groundLayers = [];
SAT.forEach((L, k) => {
  const [x0, x1, y0, y1] = L.bounds;
  const seg = k === 0 ? 1.25 : 1;
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0, Math.round((x1 - x0) / seg), Math.round((y1 - y0) / seg));
  g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, -(y0 + y1) / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, hAt(p.getX(i), -p.getZ(i)) + 0.05 * k);
  g.computeVertexNormals();
  const m = new THREE.Mesh(drape(g, L), layerMat[k]);
  m.receiveShadow = true; siteGroup.add(m); groundLayers.push(m);
});
function terrace(poly, z) {
  const g = new THREE.ExtrudeGeometry(shape(poly), {depth: z, bevelEnabled: false});
  g.rotateX(-Math.PI / 2); drape(g, SAT[1]);
  const m = new THREE.Mesh(g, [layerMat[1], M.wall]);
  m.receiveShadow = true; m.castShadow = true; return m;
}
const terraces = [terrace(site.plot, site.lowZ), terrace(site.highZone, site.highZ)];
terraces.forEach(t => siteGroup.add(t));
const retainingWalls = [];
// Plot boundary as a dark line.
const bl = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(site.plot.map(([x,y]) => {
  const inHigh = x > 11.5; return V(x, y, (inHigh ? site.highZ : site.lowZ) + 0.08); })),
  new THREE.LineBasicMaterial({color: 0x7a2b1d}));
siteGroup.add(bl);
// Neighbours (houses and walls) are drawn from editable shapes; see the
// editor section at the end of the script.
const neighGroup = new THREE.Group(); scene.add(neighGroup);
// Existing state: roofless ruin, oven, retaining walls, gate.
const existing = new THREE.Group(); scene.add(existing);
function wallRing(poly, z0, h, t, m) {
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const len = Math.hypot(bx - ax, by - ay);
    const w = new THREE.Mesh(new THREE.BoxGeometry(len, h, t), m);
    w.position.copy(V((ax + bx) / 2, (ay + by) / 2, z0 + h / 2));
    w.rotation.y = Math.atan2(by - ay, bx - ax);
    w.castShadow = w.receiveShadow = true; existing.add(w);
  }
}
wallRing(site.ruin, site.lowZ, 2.2, 0.55, M.wall);
existing.add(prism(site.oven, site.lowZ, site.lowZ + 1.6, M.wall));
site.retaining.forEach(line => {
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1], len = Math.hypot(bx - ax, by - ay);
    const w = new THREE.Mesh(new THREE.BoxGeometry(len, 2.3, 0.5), M.wall);
    w.position.copy(V((ax + bx) / 2, (ay + by) / 2, site.lowZ + 1.15)); w.rotation.y = Math.atan2(by - ay, bx - ax);
    w.castShadow = true; siteGroup.add(w); retainingWalls.push(w);
  }
});
existing.visible = false;
// Well and a few olive trees in the courtyard.
// Well: a stone kerb ring around a dark shaft.
const well = new THREE.Group();
const kerbShape = new THREE.Shape(); kerbShape.absarc(0, 0, 0.8, 0, Math.PI * 2);
const hole = new THREE.Path(); hole.absarc(0, 0, 0.55, 0, Math.PI * 2, true); kerbShape.holes.push(hole);
const kerbGeo = new THREE.ExtrudeGeometry(kerbShape, {depth: 0.75, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 28});
kerbGeo.rotateX(-Math.PI / 2);
const kerb = new THREE.Mesh(kerbGeo, M.well); kerb.castShadow = kerb.receiveShadow = true;
const shaft = new THREE.Mesh(new THREE.CircleGeometry(0.56, 28), new THREE.MeshBasicMaterial({color: 0x0d0f10}));
shaft.rotation.x = -Math.PI / 2; shaft.position.y = 0.12;
well.add(kerb, shaft); well.position.copy(V(site.well[0], site.well[1], site.lowZ)); siteGroup.add(well);
const trees = new THREE.Group(); scene.add(trees);


// Shadow catchers: a see-through copy of a photo surface that only darkens where
// something shades it, so project volumes cast shadows on unlit photo ground.
// Shadows on the photos take the blue of the sky.
const shadowMat = new THREE.ShadowMaterial({color: 0x0c1a33, opacity: 0.42, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2});
function addShadowCatcher(mesh) {
  const c = new THREE.Mesh(mesh.geometry, shadowMat);
  c.receiveShadow = true; c.renderOrder = 1; c.userData = {catcher: true};
  c.position.copy(mesh.position); c.quaternion.copy(mesh.quaternion); c.scale.copy(mesh.scale);
  mesh.parent.add(c); mesh.userData.catcher = c;
  return c;
}
groundLayers.forEach(addShadowCatcher);
terraces.forEach(addShadowCatcher);

// The sea is in sea.js.
// Called every frame: move the waves, set the light, turn the compass with the camera.
const cmpRose = document.getElementById('cmpRose');
function animateScene(dt) {
  updateSea(dt); aegeanLight();
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  // Heading of the view: 0 when looking north (three -Z).
  const head = Math.atan2(dir.x, -dir.z) * 180 / Math.PI;
  if (cmpRose) cmpRose.setAttribute('transform', `rotate(${-head})`);
}

// Horizon: a 8 x 8 km layer (Google z15 + Copernicus 40 m relief) for the bay,
// the hills and the town, with a hole where the bay's own layer (bay.js) lies.
(function farLayer() {
  const G = FAR_HG, L = FAR_SAT, nx = G.nx, ny = G.ny;
  const pos = new Float32Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, x = G.x0 + i * G.step, y = G.y0 + j * G.step;
    // Sea cells sit just under the water plane.
    pos[3 * k] = x; pos[3 * k + 1] = G.h[k] > 0 ? G.h[k] : -0.6; pos[3 * k + 2] = -y;
  }
  // The bay fades out over its last 200 m, above this layer.
  const [hx0, hx1, hy0, hy1] = BAY.bounds, rim = 240, idx = [];
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const x = G.x0 + (i + 0.5) * G.step, y = G.y0 + (j + 0.5) * G.step;
    if (x > hx0 + rim && x < hx1 - rim && y > hy0 + rim && y < hy1 - rim) continue;
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    // Counter-clockwise seen from above, so the faces point up.
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals(); drape(g, L);
  const t = texLoader.load(L.file); t.anisotropy = 8; t.encoding = THREE.sRGBEncoding;
  const m = new THREE.Mesh(g, photoMat({map: t}));
  m.position.y = -0.3; m.userData = {kind: 'far'}; scene.add(m);
})();
