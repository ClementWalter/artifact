// Aegean sea: turquoise over the sand near the shore, deep blue offshore, sun glints,
// sky reflection at grazing angles and a line of foam along the beach.
// Water colour follows the distance to the shore, stored in two textures: 1 m cells
// over the bay photo (shore read from the photo where the relief is low), 20 m cells
// over the 8 km horizon relief.
const seaUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
  tNear: {value: null}, tFar: {value: null},
  nearBox: {value: new THREE.Vector4()}, farBox: {value: new THREE.Vector4()},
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
    uniform sampler2D tNear, tFar; uniform vec4 nearBox, farBox;
    uniform float time, daylight; uniform vec3 sunDir, sunColor, skyZenith, skyHorizon;
    varying vec3 vW;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    // Shore distance in metres: sharp near the plot, coarse out to the horizon.
    float shore(vec2 p) {
      vec2 un = (p - nearBox.xy) / nearBox.zw;
      float df = texture2D(tFar, (p - farBox.xy) / farBox.zw).r * 4080.0;
      float edge = min(min(un.x, 1.0 - un.x), min(un.y, 1.0 - un.y)) * nearBox.z;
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
        float fade = 1.0 - smoothstep(0.4, 1.6, px * k);
        g += d * cos(dot(d, p) * k + time * sqrt(9.8 * k)) * 0.12 * fade;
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
      // Water body: turquoise in the shallows, azure, then the deep Aegean blue.
      float shallow = 1.0 - smoothstep(2.0, 22.0, d);
      float deep = smoothstep(60.0, 500.0, d);
      vec3 turquoise = vec3(0.07, 0.45, 0.47), azure = vec3(0.015, 0.14, 0.34), abyss = vec3(0.006, 0.055, 0.19);
      vec3 water = mix(mix(azure, turquoise, shallow), abyss, deep);
      // Broad patches of seagrass and sand under the water.
      water *= 0.85 + 0.3 * noise(p * 0.03);
      float alpha = mix(mix(0.55, 0.2, shallow), 0.95, deep) * smoothstep(0.3, 2.5, d);
      // Light on the water: sky reflection by Fresnel, sun glints, sheen.
      float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
      vec3 sky = mix(skyHorizon, skyZenith, clamp(R.y * 1.6, 0.0, 1.0));
      vec3 col = water * daylight * (0.55 + 0.45 * sunColor) + sky * fres * 0.85;
      float rs = max(dot(R, sunDir), 0.0);
      float glint = pow(rs, 900.0) * 9.0 + pow(rs, 90.0) * 0.35;
      glint *= smoothstep(-0.02, 0.08, sunDir.y) * (0.6 + 0.4 * noise(p * 1.7 + time * 0.8));
      col += sunColor * glint;
      alpha = clamp(alpha + fres * 0.6 * smoothstep(0.3, 2.5, d) + glint, 0.0, 1.0);
      // Foam: a broken lapping line just off the sand.
      float lap = 0.5 + 0.5 * sin(d * 2.2 - time * 1.3 + noise(p * 0.35) * 4.0);
      float foam = (1.0 - smoothstep(0.6, 3.2, d)) * smoothstep(0.05, 0.6, d);
      foam *= smoothstep(0.35, 0.8, noise(p * 2.3 + vec2(time * 0.15, 0.0)) * 0.6 + lap * 0.6);
      foam *= 1.0 - smoothstep(0.5, 2.0, px);
      col = mix(col, vec3(0.93, 0.95, 0.95) * daylight, foam * 0.85);
      alpha = max(alpha, foam * 0.85);
      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <encodings_fragment>
      #include <fog_fragment>
    }`,
});
const seaGeo = new THREE.PlaneGeometry(16000, 16000); seaGeo.rotateX(-Math.PI / 2);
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
// Bay: 1 m cells over the z19 photo. Land is high relief, or low relief whose photo
// pixel is sand, rock or plant rather than blue-green water.
(function nearShore() {
  const L = SAT[0], [x0, x1, y0, y1] = L.bounds, nx = x1 - x0, ny = y1 - y0;
  const [[a, b, c], [d, e, f]] = L.affine;
  seaUniforms.nearBox.value.set(x0, y0, nx, ny);
  // Until the photo is read, the relief alone gives a coarse shore.
  const fromRelief = pix => {
    const land = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i + 0.5, y = y0 + j + 0.5, h = hRaw(x, y);
      if (h > 0.8) { land[j * nx + i] = 1; continue; }
      if (!pix) { land[j * nx + i] = h > 0.05; continue; }
      const u = Math.round(a * x + b * y + c), v = Math.round(d * x + e * y + f);
      const k = 4 * (Math.max(0, Math.min(L.size[1] - 1, v)) * L.size[0] + Math.max(0, Math.min(L.size[0] - 1, u)));
      const R = pix[k], Gc = pix[k + 1], B = pix[k + 2];
      const water = B > R + 8 && Gc > R - 4;
      land[j * nx + i] = !water && (h > 0.02 || R > B + 14);
    }
    seaUniforms.tNear.value = distanceTexture(shoreDistance(land, nx, ny), nx, ny, 1);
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
// Called every frame: waves move on.
function updateSea(dt) { seaUniforms.time.value += dt; }
