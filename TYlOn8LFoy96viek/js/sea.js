// Aegean sea: clear over the golden sand of the shore, turquoise then deep blue offshore, sun glints,
// sky reflection at grazing angles and a line of foam along the beach.
// Water colour follows the distance to the shore, stored in two textures: 1 m cells
// over the bay photo (shore read from the photo where the relief is low), 20 m cells
// over the 8 km horizon relief.
const seaUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
  tNear: {value: null}, tBay: {value: null}, tFar: {value: null},
  nearBox: {value: new THREE.Vector4()}, bayBox: {value: new THREE.Vector4()}, farBox: {value: new THREE.Vector4()},
  time: {value: 0}, daylight: {value: 1},
  sunDir: {value: new THREE.Vector3(0, 1, 0)}, sunColor: {value: new THREE.Color(1, 1, 1)},
  skyZenith: {value: new THREE.Color(0x2a64a8)}, skyHorizon: {value: new THREE.Color(0xc6d8e6)},
}]);
const seaMat = new THREE.ShaderMaterial({
  uniforms: seaUniforms, transparent: true, depthWrite: false, fog: true,
  extensions: {derivatives: true},
  vertexShader: `
    #include <common>
    #include <fog_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
      vec4 mvPosition = viewMatrix * w;
      gl_Position = projectionMatrix * mvPosition;
      #include <logdepthbuf_vertex>
      #include <fog_vertex>
    }`,
  fragmentShader: `
    #include <common>
    #include <fog_pars_fragment>
    #include <logdepthbuf_pars_fragment>
    uniform sampler2D tNear, tBay, tFar; uniform vec4 nearBox, bayBox, farBox;
    uniform float time, daylight; uniform vec3 sunDir, sunColor, skyZenith, skyHorizon;
    varying vec3 vW;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    // Shore distance in metres: sharp near the plot; the coarse one of the horizon knows no shallows.
    float shore(vec2 p) {
      vec2 un = (p - nearBox.xy) / nearBox.zw;
      vec2 uf = (p - farBox.xy) / farBox.zw;
      // Open sea past the horizon layer.
      float df = all(greaterThan(uf, vec2(0.0))) && all(lessThan(uf, vec2(1.0))) ? texture2D(tFar, uf).r * 4080.0 : 4080.0;
      float edge = min(min(un.x, 1.0 - un.x), min(un.y, 1.0 - un.y)) * nearBox.z;
      df = df < 4.0 ? 0.0 : max(df, 14.0);
      // The bay's own coastline, signed: 128 on the shore, one unit per metre.
      vec2 ub = (p - bayBox.xy) / bayBox.zw;
      float rim = min(min(ub.x, 1.0 - ub.x), min(ub.y, 1.0 - ub.y)) * bayBox.z;
      if (rim > 0.0) {
        float b = texture2D(tBay, ub).r * 255.0 - 128.0;
        df = mix(df, mix(max(b, 0.0), max(b, df), smoothstep(90.0, 125.0, b)), smoothstep(0.0, 120.0, rim));
      }
      if (edge <= 0.0) return df;
      float dn = texture2D(tNear, un).r * 255.0;
      return mix(df, dn, smoothstep(0.0, 25.0, edge));
    }
    // Slope of a few travelling swells and a finer chop; fades out where a pixel spans a wave.
    vec2 waves(vec2 p, float px) {
      vec2 g = vec2(0.0);
      vec3 W[5];
      W[0] = vec3(0.8, 0.6, 0.55); W[1] = vec3(-0.3, 0.95, 0.9); W[2] = vec3(0.95, -0.2, 1.6);
      W[3] = vec3(0.45, 0.9, 2.7); W[4] = vec3(-0.85, 0.5, 4.1);
      for (int i = 0; i < 5; i++) {
        vec2 d = normalize(W[i].xy); float k = W[i].z;
        float fade = 1.0 - smoothstep(0.12, 0.7, px * k);
        g += d * cos(dot(d, p) * k + time * sqrt(9.8 * k)) * (k < 2.0 ? 0.012 : 0.035) * fade;
      }
      // Irregular chop breaks the swells' regular crossing.
      float chop = 1.0 - smoothstep(0.1, 0.9, px);
      for (int i = 0; i < 2; i++) {
        float f = i == 0 ? 2.6 : 6.5; vec2 q = p * vec2(f, f * 0.6) + vec2(time * 0.4, -time * 0.3); float n0 = noise(q);
        g += vec2(noise(q + vec2(0.35, 0.0)) - n0, noise(q + vec2(0.0, 0.35)) - n0) * 0.16 * chop;
      }
      return g;
    }
    void main() {
      #include <logdepthbuf_fragment>
      vec2 p = vec2(vW.x, -vW.z);
      float d = shore(p);
      float px = length(fwidth(p));
      vec2 g = waves(p, px);
      vec3 N = normalize(vec3(-g.x, 1.0, g.y));
      vec3 V = normalize(cameraPosition - vW);
      vec3 R = reflect(-V, N);
      // Colour of the clear water by distance to the shore, after the drone photos: sand seen through the
      // first metres, green where it drops, turquoise, then blue. A little noise frays the bands.
      float s = d * (0.75 + 0.5 * noise(p * 0.11));
      vec3 water = mix(vec3(0.260, 0.165, 0.070), vec3(0.120, 0.105, 0.045), smoothstep(0.0, 4.5, s));
      water = mix(water, vec3(0.012, 0.100, 0.085), smoothstep(3.5, 9.5, s));
      water = mix(water, vec3(0.000, 0.052, 0.105), smoothstep(9.0, 21.0, s));
      water = mix(water, vec3(0.000, 0.060, 0.230), smoothstep(22.0, 60.0, d));
      water = mix(water, vec3(0.000, 0.135, 0.460), smoothstep(60.0, 260.0, d));
      // Bottom: dark seagrass meadows, and bright clearings of sand between them.
      float bed = noise(p * 0.06) * 0.6 + noise(p * 0.17) * 0.3 + noise(p * 0.6) * 0.1;
      water *= 1.0 - 0.28 * smoothstep(0.46, 0.72, bed) * smoothstep(7.0, 16.0, d);
      water = mix(water, vec3(0.004, 0.130, 0.200), 0.25 * (1.0 - smoothstep(0.20, 0.38, bed)) * smoothstep(10.0, 20.0, d) * (1.0 - smoothstep(90.0, 160.0, d)));
      // Ripples bend the light: fine bright and dark strokes, crisp from near, gone from far.
      water *= 1.0 + 0.7 * (noise(p * vec2(1.6, 3.4) + time * 0.35) - 0.5) * (1.0 - smoothstep(0.12, 0.6, px));
      float alpha = smoothstep(0.1, 1.6, d) * mix(0.7, 0.97, smoothstep(1.0, 6.0, d));
      // Light on the water: sky reflection by Fresnel, sun glints, sheen.
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 sky = mix(skyHorizon, skyZenith, clamp(R.y * 1.6, 0.0, 1.0));
      vec3 col = water * daylight * (0.55 + 0.45 * sunColor) + sky * vec3(0.45, 0.62, 0.85) * fres * 0.6;
      // Wavelets steeper than the drawn swell scatter the glints widely around the sun's image.
      vec3 sparkleN = normalize(vec3(-g.x * 2.6, 1.0, g.y * 2.6));
      float rs = max(dot(reflect(-V, sparkleN), sunDir), 0.0);
      float glint = pow(rs, 420.0) * 1.6 + pow(rs, 18.0) * 0.12;
      glint *= smoothstep(-0.02, 0.08, sunDir.y) * (0.6 + 0.4 * noise(p * 1.7 + time * 0.8));
      col += sunColor * glint;
      alpha = clamp(alpha + fres * 0.6 * smoothstep(0.3, 2.5, d) + glint, 0.0, 1.0);
      // Foam: a broken lapping line just off the sand.
      float lap = 0.5 + 0.5 * sin(d * 2.2 - time * 1.3 + noise(p * 0.35) * 4.0);
      float foam = (1.0 - smoothstep(0.4, 1.8, d)) * smoothstep(0.05, 0.6, d);
      foam *= smoothstep(0.35, 0.8, noise(p * 2.3 + vec2(time * 0.15, 0.0)) * 0.6 + lap * 0.6);
      foam *= 1.0 - smoothstep(0.5, 2.0, px);
      col = mix(col, vec3(0.93, 0.95, 0.95) * daylight, foam * 0.45);
      alpha = max(alpha, foam * 0.45);
      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <encodings_fragment>
      #include <fog_fragment>
    }`,
});
const seaGeo = new THREE.PlaneGeometry(60000, 60000); seaGeo.rotateX(-Math.PI / 2);
// Just above the photo's sea (height 0), so the water tints it.
const sea = new THREE.Mesh(seaGeo, seaMat); sea.position.y = 0.12; sea.renderOrder = 2; scene.add(sea);

// Distance (cells) from every water cell to the nearest land cell, two-pass chamfer.
function shoreDistance(land, nx, ny) {
  const D = new Float32Array(nx * ny), BIG = 1e6;
  for (let k = 0; k < D.length; k++) D[k] = land[k] ? 0 : BIG;
  const relax = (k, j, c) => { if (D[j] + c < D[k]) D[k] = D[j] + c; };
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const k = y * nx + x;
    if (x > 0) relax(k, k - 1, 1);
    if (y > 0) { relax(k, k - nx, 1); if (x > 0) relax(k, k - nx - 1, 1.414); if (x < nx - 1) relax(k, k - nx + 1, 1.414); }
  }
  for (let y = ny - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--) {
    const k = y * nx + x;
    if (x < nx - 1) relax(k, k + 1, 1);
    if (y < ny - 1) { relax(k, k + nx, 1); if (x < nx - 1) relax(k, k + nx + 1, 1.414); if (x > 0) relax(k, k + nx - 1, 1.414); }
  }
  return D;
}
function distanceTexture(D, nx, ny, perUnit) {
  const data = new Uint8Array(nx * ny * 4);
  for (let k = 0; k < D.length; k++) data[4 * k] = Math.min(255, Math.round(D[k] / perUnit));
  const t = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
// Horizon: land where the 40 m relief rises above the sea, 20 m cells, 16 m per unit.
(function farShore() {
  const G = FAR_HG, step = 20, nx = Math.round((G.nx - 1) * G.step / step) + 1, ny = nx;
  const land = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const fx = Math.min(G.nx - 1.001, i * step / G.step), fy = Math.min(G.ny - 1.001, j * step / G.step);
    const a = Math.floor(fx), b = Math.floor(fy), u = fx - a, v = fy - b, H = (ii, jj) => G.h[jj * G.nx + ii];
    const h = (H(a, b) * (1 - u) + H(a + 1, b) * u) * (1 - v) + (H(a, b + 1) * (1 - u) + H(a + 1, b + 1) * u) * v;
    land[j * nx + i] = h > 0.5;
  }
  const D = shoreDistance(land, nx, ny).map(c => c * step);
  seaUniforms.tFar.value = distanceTexture(D, nx, ny, 16);
  const span = (nx - 1) * step;
  seaUniforms.farBox.value.set(G.x0 - step / 2, G.y0 - step / 2, span + step, span + step);
})();
// Coastline of the bay (tools/bay_layer.py), 10 m cells.
(function bayShore() {
  const data = new Uint8Array(BAY.nx * BAY.ny * 4), [x0, x1, y0, y1] = BAY.bounds, s = BAY.step;
  BAY.shore.forEach((d, k) => { data[4 * k] = Math.max(0, Math.min(255, 128 - d)); });
  const t = new THREE.DataTexture(data, BAY.nx, BAY.ny, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  seaUniforms.tBay.value = t; seaUniforms.bayBox.value.set(x0 - s / 2, y0 - s / 2, x1 - x0 + s, y1 - y0 + s);
})();
// Core: 1 m cells over the z19 photo. Land is high relief, or low relief whose photo
// pixel is sand, rock or plant rather than blue-green water.
let shoreCells = null;
(function nearShore() {
  const L = SAT[0], [x0, x1, y0, y1] = L.bounds, nx = x1 - x0, ny = y1 - y0;
  const [[a, b, c], [d, e, f]] = L.affine;
  seaUniforms.nearBox.value.set(x0, y0, nx, ny);
  // Until the photo is read, the relief alone gives a coarse shore.
  const fromRelief = pix => {
    const land = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i + 0.5, y = y0 + j + 0.5, h = hRaw(x, y);
      // The shore read on the drone photos settles the bay in front of the plot.
      if (inPoly([x, y], HARBOUR.sea)) continue;
      if (inPoly([x, y], HARBOUR.beach)) { land[j * nx + i] = 1; continue; }
      if (h > 0.8) { land[j * nx + i] = 1; continue; }
      if (!pix) { land[j * nx + i] = h > 0.05; continue; }
      const u = Math.round(a * x + b * y + c), v = Math.round(d * x + e * y + f);
      const k = 4 * (Math.max(0, Math.min(L.size[1] - 1, v)) * L.size[0] + Math.max(0, Math.min(L.size[0] - 1, u)));
      const R = pix[k], Gc = pix[k + 1], B = pix[k + 2];
      const water = B > R + 8 && Gc > R - 4;
      land[j * nx + i] = !water && R > B + 14;
    }
    shoreCells = {x0, y0, nx, ny, d: shoreDistance(land, nx, ny)};
    seaUniforms.tNear.value = distanceTexture(shoreCells.d, nx, ny, 1);
  };
  fromRelief(null);
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas'); cv.width = L.size[0]; cv.height = L.size[1];
    const ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, cv.width, cv.height);
    fromRelief(ctx.getImageData(0, 0, cv.width, cv.height).data);
  };
  img.src = L.file;
})();
// Distance to the shore (m) under a point of the bay; 0 on land, null beyond the sharp photo.
function shoreAt(x, y) {
  const c = shoreCells, i = Math.floor(x - c.x0), j = Math.floor(y - c.y0);
  if (i < 1 || j < 1 || i >= c.nx - 1 || j >= c.ny - 1) return null;
  const u = Math.max(0, Math.min(1, x - c.x0 - i)), v = Math.max(0, Math.min(1, y - c.y0 - j)), D = (a, b) => c.d[b * c.nx + a];
  // Cell values sit at cell centres.
  const a = u < .5 ? i - 1 : i, b = v < .5 ? j - 1 : j, fu = u < .5 ? u + .5 : u - .5, fv = v < .5 ? v + .5 : v - .5;
  return (D(a, b) * (1 - fu) + D(a + 1, b) * fu) * (1 - fv) + (D(a, b + 1) * (1 - fu) + D(a + 1, b + 1) * fu) * fv;
}
// Called every frame: waves move on.
function updateSea(dt) { seaUniforms.time.value += dt; }
