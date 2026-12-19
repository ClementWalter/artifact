// Dusk and night: stars, a moon over the bay and its path on the water, halos at lit
// windows, lanterns by the doors, string lights under the pergolas, lamps along the garden
// paths, a few lit windows in the neighbours' houses and lamps on the lane walls.
// Lights are additive point sprites and decals; two real point lights at most.
const nightGroup = new THREE.Group(); scene.add(nightGroup);
const nightLevel = {lamps: 0, stars: 0, moon: 0};
const NIGHT_WARM = new THREE.Color(0xffb35c), NIGHT_BULB = new THREE.Color(0xffd08a);
// Moon over the bay (south-west), in local metres: azimuth from north, elevation.
const MOON_AZ = 222 * Math.PI / 180, MOON_EL = 16 * Math.PI / 180;
const moonDir = [Math.sin(MOON_AZ) * Math.cos(MOON_EL), Math.cos(MOON_AZ) * Math.cos(MOON_EL), Math.sin(MOON_EL)];

// Ramps from day (0) to night (1) over a sun elevation window (radians).
function nightRamp(el, dark, light) { return 1 - THREE.MathUtils.smoothstep(el, dark, light); }

// Point sprites sized in metres: a hot core and a soft halo, scaled by a shared level.
const glowUniforms = {level: {value: 0}, scale: {value: 500}};
const glowMat = new THREE.ShaderMaterial({
  uniforms: glowUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
attribute float size; attribute vec3 tint; varying vec3 vTint; uniform float scale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = max(size * scale / -mv.z, 2.0); vTint = tint;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`,
  fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform float level; varying vec3 vTint;
void main() {
  #include <logdepthbuf_fragment>
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = 0.55 * exp(-d * d * 7.0) + 0.9 * smoothstep(0.16, 0.0, d);
  gl_FragColor = vec4(vTint * a * level, 1.0);
}`
});
// Keeps glow sizes in metres whatever the field of view and canvas height.
function glowScale() {
  return renderer.domElement.height / 2 / Math.tan(camera.fov * Math.PI / 360);
}
function glowPoints(list) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap(s => [s.p.x, s.p.y, s.p.z]), 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(list.map(s => s.size), 1));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(list.flatMap(s => [s.c.r * s.k, s.c.g * s.k, s.c.b * s.k]), 3));
  const pts = new THREE.Points(g, glowMat);
  pts.frustumCulled = false; pts.renderOrder = 3;
  pts.onBeforeRender = () => { glowUniforms.scale.value = glowScale(); };
  return pts;
}

// Soft warm pools of light on the ground and on the walls next to the lanterns.
function radialTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  stops.forEach(([o, a]) => r.addColorStop(o, `rgba(255,255,255,${a})`));
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const poolTex = radialTexture([[0, .9], [.35, .45], [.7, .12], [1, 0]]);
const poolMat = new THREE.MeshBasicMaterial({map: poolTex, color: 0, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
const poolGeo = new THREE.PlaneGeometry(1, 1);
const poolPose = new THREE.Object3D();
// pools: {p: Vector3 centre, w, h, normal: three Vector3 facing the viewer side}.
function lightPools(pools) {
  const mesh = new THREE.InstancedMesh(poolGeo, poolMat, Math.max(1, pools.length));
  mesh.count = pools.length;
  pools.forEach((q, i) => {
    poolPose.position.copy(q.p);
    if (q.normal === UP) poolPose.rotation.set(-Math.PI / 2, 0, 0); else poolPose.lookAt(q.p.clone().add(q.normal));
    poolPose.scale.set(q.w, q.h, 1); poolPose.updateMatrix();
    mesh.setMatrixAt(i, poolPose.matrix);
  });
  mesh.renderOrder = 2;
  return mesh;
}
const UP = new THREE.Vector3(0, 1, 0);

// Small solid fittings (lantern bodies, bollards, lane lamp heads).
const fittingMat = new THREE.MeshLambertMaterial({color: 0x2f2a25});
const bollardMat = new THREE.MeshLambertMaterial({color: 0xf4efe4});
const lampGlass = new THREE.MeshBasicMaterial({color: 0});
function instanced(geo, material, poses) {
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(1, poses.length));
  mesh.count = poses.length;
  poses.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.castShadow = true;
  return mesh;
}
function poseAt(p, angle = 0, sx = 1, sy = 1, sz = 1) {
  poolPose.position.copy(p); poolPose.rotation.set(0, angle, 0); poolPose.scale.set(sx, sy, sz);
  poolPose.updateMatrix(); return poolPose.matrix.clone();
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const bollardGeo = new THREE.CylinderGeometry(.075, .09, 1, 10);

// Stars: fixed dome around the camera, a few bright ones and a dusting of faint ones.
const starDome = new THREE.Group(); nightGroup.add(starDome);
(function stars() {
  let seed = 1234;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const [count, size, peak] of [[SMALL ? 500 : 1400, 1.3, .75], [SMALL ? 60 : 140, 2.4, 1]]) {
    const pos = [], col = [];
    for (let i = 0; i < count; i++) {
      const z = .03 + .97 * Math.pow(rnd(), .8), a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
      const p = V(r * Math.sin(a), r * Math.cos(a), z).multiplyScalar(3500);
      pos.push(p.x, p.y, p.z);
      // Fainter towards the horizon haze, slightly blue or gold.
      const b = peak * (.35 + .65 * rnd()) * Math.min(1, z * 5), hue = rnd();
      col.push(b * (hue < .2 ? .85 : 1), b * .95, b * (hue > .8 ? .78 : 1));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({size, sizeAttenuation: false, vertexColors: true, transparent: true,
      opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending});
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -1;
    starDome.add(p);
  }
})();

// Moon disc with a soft halo, kept at infinity by following the camera.
const moonTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const disc = g.createRadialGradient(56, 56, 4, 64, 64, 40);
  disc.addColorStop(0, '#fffdf2'); disc.addColorStop(.85, '#e9e6da'); disc.addColorStop(1, '#d9d6c9');
  g.fillStyle = disc; g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2); g.fill();
  // Maria: a few grey patches.
  g.fillStyle = 'rgba(150,150,140,.35)';
  for (const [x, y, r] of [[52, 52, 11], [72, 60, 8], [60, 76, 9], [78, 78, 5], [48, 70, 5]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
  return new THREE.CanvasTexture(c);
})();
const moonMat = new THREE.SpriteMaterial({map: moonTex, transparent: true, opacity: 0, fog: false, depthWrite: false});
const moonHaloMat = new THREE.SpriteMaterial({map: radialTexture([[0, .5], [.2, .25], [.5, .07], [1, 0]]),
  color: 0xbcd0ff, transparent: true, opacity: 0, fog: false, depthWrite: false, blending: THREE.AdditiveBlending});
const moon = new THREE.Sprite(moonMat), moonHalo = new THREE.Sprite(moonHaloMat);
moon.scale.setScalar(3500 * .042); moonHalo.scale.setScalar(3500 * .42);
moonHalo.renderOrder = -1;
starDome.add(moonHalo, moon);
moon.position.copy(V(...moonDir).multiplyScalar(3480)); moonHalo.position.copy(moon.position);
// Cool moonlight from the same direction, no shadows.
const moonLight = new THREE.DirectionalLight(0x9db4e6, 0);
moonLight.position.copy(V(...moonDir).multiplyScalar(100).add(V(CX, CY, 0)));
moonLight.target.position.copy(V(CX, CY, 0));
scene.add(moonLight, moonLight.target);

// Moon path on the bay: a ribbon on the water from the viewer towards the moon,
// widening with distance, broken into shimmering streaks.
const moonPathUniforms = {level: {value: 0}, time: {value: 0}};
const moonPath = (() => {
  const near = 40, far = 6000, rows = 64, pos = [], uv = [], idx = [];
  for (let j = 0; j <= rows; j++) {
    const d = near * Math.pow(far / near, j / rows), half = 2 + .06 * d;
    for (const s of [-1, 1]) { pos.push(d, 0, s * half); uv.push(s, d); }
    if (j) idx.push(2 * j - 2, 2 * j - 1, 2 * j + 1, 2 * j - 2, 2 * j + 1, 2 * j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    uniforms: moonPathUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform float level, time; varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  #include <logdepthbuf_fragment>
  float s = log(vUv.y), u = vUv.x;
  float core = exp(-u * u * 5.0);
  // Streak cells grow with distance (log scale), flickering at their own pace.
  vec2 cell = vec2(floor(s * 70.0), floor(u * 9.0 + 0.5 * sin(s * 40.0 + time)));
  float flick = step(0.55, hash(cell + floor(time * 1.7 + hash(cell) * 7.0)));
  float streak = pow(max(0.0, sin(s * 440.0 + time * 1.2 + u * 3.0)), 6.0);
  float fade = smoothstep(3.7, 5.0, s) * (1.0 - smoothstep(7.8, 8.7, s));
  float glow = core * fade * (0.22 + 1.4 * streak * flick);
  gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * glow * level, 1.0);
}`
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = 3;
  return mesh;
})();
nightGroup.add(moonPath);
const moonHeading = Math.atan2(moonDir[1], moonDir[0]); // three-space yaw of the moon's bearing

// Lights of the house: window halos, door lanterns, pergola string lights, garden path lamps.
const houseLights = new THREE.Group(); nightGroup.add(houseLights);
const pathLights = new THREE.Group(); nightGroup.add(pathLights);
// Lantern bodies and bollards stand by day too.
const houseFittings = new THREE.Group(), pathFittings = new THREE.Group(); scene.add(houseFittings, pathFittings);
const realLights = SMALL ? [] : [0, 1].map(() => {
  const l = new THREE.PointLight(0xffb066, 0, 7, 2); scene.add(l); return l;
});
function clearGroup(g) {
  g.children.forEach(o => { if (o.geometry && o.geometry !== poolGeo && o.geometry !== unitBox && o.geometry !== bollardGeo) o.geometry.dispose(); });
  g.clear();
}
function blockOpenings(v) {
  const neighbours = [...site.neighbours.map(s => s.poly), ...Array.from(shapes.values()).filter(s => s.type === 'house').map(s => s.pts)];
  const stair = roofStairs[v.key] || null, out = [];
  for (const b of v.blocks) for (const edge of facadeEdges(b.poly))
    for (const o of facadeOpenings(b, edge, v.blocks, neighbours, stair)) out.push({b, edge, o});
  return out;
}
// Catenary between two points, bulbs every ~0.3 m; returns bulb positions and wire segments.
function swag(a, b, sag, bulbs, wire) {
  const n = Math.max(3, Math.round(a.distanceTo(b) / .3));
  let prev = a;
  for (let i = 1; i <= n; i++) {
    const t = i / n, p = a.clone().lerp(b, t); p.y -= sag * 4 * t * (1 - t);
    wire.push(prev.x, prev.y, prev.z, p.x, p.y, p.z); prev = p;
    if (i < n) bulbs.push(p);
  }
}
const wireMat = new THREE.LineBasicMaterial({color: 0x2a2520});
function buildHouseLights(v) {
  [houseLights, pathLights, houseFittings, pathFittings].forEach(clearGroup);
  const glows = [], pools = [], walls = [], lanterns = [], bulbs = [], wire = [];
  const lit = /séjour|chambre|suite|cuisine|salon/i;
  let door = null;
  const openings = blockOpenings(v).map(x => {
    const [ox, oy] = x.edge.at(x.o.t, 1.1), ground = walkGround(ox, oy);
    return Object.assign(x, {ground, floorOutside: ground > x.b.z0 - .9 && ground < x.b.z0 + .3,
      toWell: Math.hypot(ox - site.well[0], oy - site.well[1])});
  });
  // Each ground-floor room gets one lantern: at its door, else at its opening nearest the well.
  const lantern = new Set();
  for (const b of v.blocks.filter(b => !b.level)) {
    const own = openings.filter(x => x.b === b && x.floorOutside);
    const pick = own.find(x => x.o.door) || own.sort((p, q) => p.toWell - q.toWell)[0];
    if (pick) lantern.add(pick);
  }
  for (const x of openings) {
    const {b, edge, o, ground, floorOutside} = x;
    const mid = b.z0 + (o.sill + o.top) / 2;
    if (lantern.has(x)) {
      // Wall lantern beside the door, its wash on the plaster and its pool on the ground.
      // Clear of the door frame, or of the open shutters of a window.
      const off = o.door ? o.width / 2 + .32 : o.width * 1.05 + .2;
      const side = o.t + off < edge.len - .25 ? 1 : -1, t = o.t + side * off;
      const [lx, ly] = edge.at(t, .13), p = V(lx, ly, b.z0 + 2.05);
      lanterns.push(poseAt(p, edge.angle, .15, .24, .15), poseAt(V(...edge.at(t, .05), b.z0 + 2.2), edge.angle, .05, .05, .16));
      glows.push({p: V(...edge.at(t, .2), b.z0 + 2.03), size: .7, c: NIGHT_WARM, k: 1.1});
      walls.push({p: V(...edge.at(t, .015), b.z0 + 1.9), w: 2.2, h: 2.6, normal: V(edge.nx, edge.ny, 0)});
      pools.push({p: V(...edge.at(o.t, .9), ground + .04), w: 3, h: 3, normal: UP});
      if (!door || x.toWell < door.toWell) door = {p: V(...edge.at(t, .5), b.z0 + 2.1), toWell: x.toWell};
    }
    if (!o.door && lit.test(b.use)) {
      glows.push({p: V(...edge.at(o.t, .12), mid), size: 1.5, c: NIGHT_WARM, k: .32});
      if (floorOutside) pools.push({p: V(...edge.at(o.t, .8), ground + .04), w: 1.5, h: 1.8, normal: UP});
    }
  }
  // String lights: zig-zag swags under each pergola, between its two long beams.
  let pergolaLight = null;
  for (const s of [].concat(v.pergolas || shadeTerraces[v.key] || [])) {
    const blk = v.blocks.find(b => b.id === s.id);
    if (!blk) continue;
    const z = blk.z0 + blk.h + 2.04, y0 = s.y - s.d / 2 + .1, y1 = s.y + s.d / 2 - .1, n = Math.max(2, Math.round(s.w / .9));
    for (let i = 0; i < n; i++) {
      const xa = s.x - s.w / 2 + .1 + (s.w - .2) * i / n, xb = s.x - s.w / 2 + .1 + (s.w - .2) * (i + 1) / n;
      swag(V(xa, i % 2 ? y1 : y0, z), V(xb, i % 2 ? y0 : y1, z), .28, bulbs, wire);
    }
    swag(V(s.x - s.w / 2 + .1, y0, z), V(s.x + s.w / 2 - .1, y0, z), .18, bulbs, wire);
    swag(V(s.x - s.w / 2 + .1, y1, z), V(s.x + s.w / 2 - .1, y1, z), .18, bulbs, wire);
    pools.push({p: V(s.x, s.y, blk.z0 + blk.h + .03), w: s.w + 1.6, h: s.d + 1.6, normal: UP});
    if (!pergolaLight || z > pergolaLight.y) pergolaLight = V(s.x, s.y, z - .35);
  }
  bulbs.forEach(p => glows.push({p, size: .22, c: NIGHT_BULB, k: 1.3}));
  houseLights.add(glowPoints(glows), lightPools([...pools, ...walls]));
  if (lanterns.length) houseFittings.add(instanced(unitBox, fittingMat, lanterns));
  if (wire.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
    houseLights.add(new THREE.LineSegments(g, wireMat));
  }
  realLights.forEach((l, i) => { const p = i ? pergolaLight : door && door.p; l.userData.placed = !!p; if (p) l.position.copy(p); });
  buildPathLights(v);
}
// Bollards every ~2.6 m on alternate sides of the paths from the gate to the doors.
function buildPathLights(v) {
  if (typeof gardenInside !== 'function') return;
  const gate = [site.gate[0] + .6, site.gate[1] + .6], well = site.well, routes = [];
  for (const b of v.blocks.filter(b => !b.level)) {
    const c = [b.poly.reduce((s, p) => s + p[0], 0) / b.poly.length, b.poly.reduce((s, p) => s + p[1], 0) / b.poly.length];
    routes.push([well, c]);
  }
  routes.unshift([gate, well]);
  const stair = roofStairs[v.key];
  if (stair) routes.push([well, stairPoint(stair, 0, stair.run)]);
  const spots = [], height = (x, y) => typeof gardenHeight === 'function' ? gardenHeight(x, y) : walkGround(x, y);
  let side = 1;
  for (const [a, c] of routes) {
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]), dx = (c[0] - a[0]) / len, dy = (c[1] - a[1]) / len;
    for (let d = 1.4; d < len; d += 2.6) {
      const x = a[0] + dx * d - dy * .85 * side, y = a[1] + dy * d + dx * .85 * side;
      side = -side;
      if (!gardenInside(x, y) || v.blocks.some(b => nearFootprint(x, y, b.poly, .35)) ||
          Math.hypot(x - well[0], y - well[1]) < 1.2 || spots.some(p => Math.hypot(x - p[0], y - p[1]) < 1.3)) continue;
      spots.push([x, y, height(x, y)]);
    }
  }
  if (!spots.length) return;
  pathFittings.add(instanced(bollardGeo, bollardMat, spots.map(([x, y, z]) => poseAt(V(x, y, z + .25), 0, 1, .5, 1))),
    instanced(unitBox, lampGlass, spots.map(([x, y, z]) => poseAt(V(x, y, z + .45), 0, .13, .06, .13))));
  pathLights.add(glowPoints(spots.map(([x, y, z]) => ({p: V(x, y, z + .46), size: .45, c: NIGHT_WARM, k: 1}))));
  pathLights.add(lightPools(spots.map(([x, y, z]) => ({p: V(x, y, z + .05), w: 2.2, h: 2.2, normal: UP}))));
}

// Neighbours: a few lit windows on traced houses, lamps on the lane walls.
const villageLights = new THREE.Group(); nightGroup.add(villageLights);
// Additive panes: invisible by day, never dark squares where the scan shows the real house.
const villageWindowMat = new THREE.MeshBasicMaterial({color: 0, side: THREE.DoubleSide, transparent: true, depthWrite: false,
  blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2});
let villageKey = '';
function buildVillageLights() {
  clearGroup(villageLights);
  const houses = [...shapes.entries()].filter(([, s]) => s.type === 'house' && s.pts.length >= 3);
  const glows = [], panes = [], heads = [], posts = [];
  // Houses that a measured surface shows are not drawn: their windows would float.
  const measured = !editMode && groundMode() !== 'sat';
  for (const [id, s] of houses) {
    // Described houses light a few of their real windows.
    const real = typeof describedWindows === 'function' ? describedWindows(id) : null;
    if (real) {
      let seed = [...id].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
      const lit = real.filter(() => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) < 0.35);
      for (const w of lit) {
        const warm = NIGHT_WARM.clone().lerp(new THREE.Color(0xffe2b0), (seed % 100) / 160);
        panes.push({m: poseAt(V(w.x, w.y, w.z), w.ang, w.w, w.h, 1), c: warm});
        glows.push({p: V(w.x + Math.sin(w.ang) * 0.25, w.y - Math.cos(w.ang) * 0.25, w.z), size: 1.8, c: warm, k: .35});
      }
      continue;
    }
    if (measured && measuredHouse(s.pts, groundCoverage)) continue;
    let seed = [...id].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const base = Math.min(...s.pts.map(([x, y]) => hRaw(x, y))), edges = facadeEdges(s.pts).filter(e => e.len > 2.2);
    // Faces against another house or inside the plot stay dark.
    const open = edges.filter(e => {
      const [x, y] = e.at(e.len / 2, 1.2);
      return !inPoly([x, y], site.plot) && !houses.some(([oid, o]) => oid !== id && inPoly([x, y], o.pts));
    });
    const count = Math.min(open.length, 1 + Math.floor(rnd() * 3));
    for (let i = 0; i < count; i++) {
      const e = open[Math.floor(rnd() * open.length)], t = e.len * (.2 + .6 * rnd()), floor = Math.floor(rnd() * s.floors);
      const z = base + 1.55 + 3 * floor, warm = NIGHT_WARM.clone().lerp(new THREE.Color(0xffe2b0), rnd() * .6);
      panes.push({m: poseAt(V(...e.at(t, .06), z), e.angle, .75, 1.05, 1), c: warm});
      glows.push({p: V(...e.at(t, .3), z), size: 1.8, c: warm, k: .35});
    }
  }
  // Lane walls: a lamp on a short bracket every ~14 m.
  for (const [, s] of shapes) {
    if (s.type !== 'wall' || s.pts.length < 2) continue;
    let next = 5, run = 0;
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], b = s.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (; next < run + len; next += 14) {
        const d = next - run, x = a[0] + (b[0] - a[0]) * d / len, y = a[1] + (b[1] - a[1]) * d / len;
        if (inPoly([x, y], site.plot) || (measured && groundCoverage(x, y))) continue;
        const top = hRaw(x, y) - .4 + s.height + .4;
        posts.push(poseAt(V(x, y, top + .35), 0, .05, .7, .05));
        heads.push(poseAt(V(x, y, top + .78), 0, .2, .22, .2));
        glows.push({p: V(x, y, top + .78), size: 1.1, c: NIGHT_BULB, k: 1});
      }
      run += len;
    }
  }
  if (panes.length) {
    const m = new THREE.InstancedMesh(poolGeo, villageWindowMat, panes.length);
    panes.forEach((q, i) => { m.setMatrixAt(i, q.m); m.setColorAt(i, q.c); });
    villageLights.add(m);
  }
  if (posts.length) villageLights.add(instanced(unitBox, fittingMat, posts), instanced(unitBox, lampGlass, heads));
  if (glows.length) villageLights.add(glowPoints(glows));
}

// Village and town lights across the bay: warm points on the white roofs of the
// satellite photos (bright, unsaturated pixels), well away from the traced houses.
const bayLights = new THREE.Group(); nightGroup.add(bayLights);
const bayDone = new Set();
function photoLights(image, L, opts) {
  const scale = Math.min(1, opts.px / image.width), W = Math.round(image.width * scale), H = Math.round(image.height * scale);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage(image, 0, 0, W, H);
  const data = g.getImageData(0, 0, W, H).data;
  // Pixel -> local metres through the inverse of the layer's affine (local -> image px).
  const [[a, b, cc], [d, e, f]] = L.affine, det = a * e - b * d;
  const toLocal = (px, py) => { const u = px / scale - cc, v = py / scale - f; return [(e * u - b * v) / det, (a * v - d * u) / det]; };
  let seed = opts.seed;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const picked = [], cells = new Set(), out = [];
  for (let k = 0; k < W * H; k++) {
    const r = data[4 * k], gg = data[4 * k + 1], bb = data[4 * k + 2];
    if (r + gg + bb < opts.bright * 3 || Math.max(r, gg, bb) - Math.min(r, gg, bb) > 34) continue;
    picked.push(k);
  }
  for (let i = picked.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [picked[i], picked[j]] = [picked[j], picked[i]]; }
  for (const k of picked) {
    if (out.length >= opts.max) break;
    const [x, y] = toLocal(k % W + .5, Math.floor(k / W) + .5);
    const cell = `${Math.floor(x / opts.space)},${Math.floor(y / opts.space)}`;
    if (cells.has(cell) || !opts.keep(x, y)) continue;
    const z = opts.height(x, y);
    if (z === null || z < 2.5) continue;
    cells.add(cell);
    const tint = rnd() < .2 ? new THREE.Color(0xfff1d6) : NIGHT_WARM.clone().lerp(NIGHT_BULB, rnd());
    out.push({p: V(x, y, z + 2.5 + 3 * Math.floor(rnd() * 2)), size: opts.size, c: tint, k: .7 + .5 * rnd()});
  }
  if (out.length) bayLights.add(glowPoints(out));
}
function farHeight(x, y) {
  const G = FAR_HG, i = Math.round((x - G.x0) / G.step), j = Math.round((y - G.y0) / G.step);
  return i < 0 || j < 0 || i >= G.nx || j >= G.ny ? null : G.h[j * G.nx + i];
}
function buildBayLights() {
  const near = layerMat[0].map && layerMat[0].map.image;
  const farMat = photoMats.find(m => m.map && m.map.image && String(m.map.image.src || '').endsWith(FAR_SAT.file));
  const far = farMat && farMat.map.image;
  const [hx0, hx1, hy0, hy1] = SAT[0].bounds;
  if (!bayDone.has('near') && near && near.complete && near.naturalWidth) {
    bayDone.add('near');
    photoLights(near, SAT[0], {px: 700, bright: 165, space: 6, max: SMALL ? 120 : 300, size: 3, seed: 5,
      keep: (x, y) => Math.hypot(x - CX, y - CY) > 45, height: (x, y) => hRaw(x, y)});
  }
  if (!bayDone.has('far') && far && far.complete && far.naturalWidth) {
    bayDone.add('far');
    photoLights(far, FAR_SAT, {px: 2200, bright: 160, space: 22, max: SMALL ? 300 : 800, size: 10, seed: 9,
      keep: (x, y) => x < hx0 || x > hx1 || y < hy0 || y > hy1, height: farHeight});
  }
}

// Sun hook: sets the night levels and the brightness of every light.
function updateNight(el) {
  nightLevel.lamps = nightRamp(el, -.10, .04);
  nightLevel.stars = nightRamp(el, -.22, -.07);
  nightLevel.moon = nightRamp(el, -.14, .01);
  const lamps = nightLevel.lamps;
  glowUniforms.level.value = lamps;
  poolMat.color.copy(NIGHT_WARM).multiplyScalar(.55 * lamps);
  lampGlass.color.copy(NIGHT_BULB).multiplyScalar(lamps);
  villageWindowMat.color.setScalar(.9 * lamps);
  starDome.children.forEach(o => { if (o.isPoints) o.material.opacity = nightLevel.stars; });
  moonMat.opacity = nightLevel.moon; moonHaloMat.opacity = .55 * nightLevel.moon;
  moonLight.intensity = .35 * nightLevel.moon;
  moonPathUniforms.level.value = nightLevel.moon;
  realLights.forEach((l, i) => { l.intensity = (i ? .9 : .7) * lamps; });
  nightGroup.visible = lamps > 0 || nightLevel.moon > 0;
  syncNightVisibility();
}
// The house lights follow the project, the path lamps the garden, everything hides while editing.
function syncNightVisibility() {
  const project = house.visible && !editMode;
  houseLights.visible = houseFittings.visible = project;
  pathLights.visible = pathFittings.visible = project && typeof garden !== 'undefined' && garden.visible;
  villageLights.visible = !editMode;
  realLights.forEach(l => { l.visible = project && !!l.userData.placed; });
}
// Variant hook (drawVariant): rebuild the lights of the house and the garden.
function updateNightProps(v) {
  if (v) buildHouseLights(v);
  syncNightVisibility();
}
// Per frame: stars and moon follow the camera, the moon path points from the viewer to the moon.
moonPath.onBeforeRender = () => {
  moonPathUniforms.time.value = performance.now() / 1000;
};
(function nightFrame() {
  if (nightGroup.visible) {
    starDome.position.copy(camera.position);
    moonPath.position.set(camera.position.x, .15, camera.position.z);
    moonPath.rotation.y = moonHeading;
    const key = [...shapes.values()].reduce((s, x) => s + x.pts.length * 7 + x.floors, shapes.size) + groundMode() + ready.hole + editMode;
    if (key !== villageKey) { villageKey = key; buildVillageLights(); }
    if (bayDone.size < 2) buildBayLights();
  }
  syncNightVisibility();
  requestAnimationFrame(nightFrame);
})();

// Night sky: the Sky.js dome blends towards a deep blue gradient (indigo at the zenith,
// a paler band at the horizon) as the stars come out.
(() => {
  const m = sky.material;
  m.uniforms.nightMix = {value: 0};
  m.fragmentShader = m.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', `
    float up = clamp(normalize(vWorldPosition - cameraPos).y, 0.0, 1.0);
    vec3 night = mix(vec3(0.10, 0.14, 0.26), vec3(0.012, 0.022, 0.07), pow(up, 0.45));
    gl_FragColor = vec4(mix(retColor, night, nightMix), 1.0);`)
    .replace('void main() {', 'uniform float nightMix;\nvoid main() {');
  m.needsUpdate = true;
  const base = updateNight;
  updateNight = el => { base(el); m.uniforms.nightMix.value = nightRamp(el, -.16, -.02); };
})();
