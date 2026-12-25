// Dodecanese light and the frame pipeline: multisampled scene, ambient occlusion, composite.
const smooth = THREE.MathUtils.smoothstep;
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const LIGHT = {
  hemiSky: new THREE.Color(0xa9cbef), hemiSkyLow: new THREE.Color(0x9fb4e0), hemiGround: new THREE.Color(0xcbbcae),
  moon: new THREE.Color(0x6f86b8), fogDay: new THREE.Color(0xcddbe5), fogLow: new THREE.Color(0xe9cfae),
  fogNight: new THREE.Color(0x172030), zenith: lin(0x2a64a8), horizon: lin(0xc8dae6), horizonLow: lin(0xf0c99c),
};
const sunDir = new THREE.Vector3();
// Light from the true sun height (sky uniform set by placeSun): a warm, golden low sun,
// blue sky shade, haze on the horizon tone. Runs every frame after placeSun().
function aegeanLight() {
  sunDir.copy(sky.material.uniforms.sunPosition.value).normalize();
  const el = Math.asin(THREE.MathUtils.clamp(sunDir.y, -1, 1));
  const day = smooth(el, -0.08, 0.2), low = 1 - smooth(el, 0.02, 0.45);
  sky.material.uniforms.grade.value = smooth(el, 0.08, 0.28);
  if (el > 0) {
    sun.color.setRGB(1, 0.96 - 0.27 * low, 0.9 - 0.5 * low);
    sun.intensity = (1.2 + 1.5 * Math.pow(Math.sin(el), 0.75)) * smooth(el, 0, 0.05);
    hemi.color.copy(LIGHT.hemiSky).lerp(LIGHT.hemiSkyLow, low);
    hemi.groundColor.copy(LIGHT.hemiGround);
    hemi.intensity = 0.42 + 0.36 * Math.sin(el);
    scene.fog.color.copy(LIGHT.fogDay).lerp(LIGHT.fogLow, low * 0.8);
    renderer.toneMappingExposure = 0.8 + 0.08 * Math.min(1, el / 0.5);
  } else {
    sun.color.copy(LIGHT.moon); sun.intensity = 0.06;
    hemi.color.copy(LIGHT.moon); hemi.groundColor.setHex(0x2a2a30); hemi.intensity = 0.22;
    scene.fog.color.copy(LIGHT.fogNight).lerp(LIGHT.fogLow, smooth(el, -0.12, 0) * 0.6);
    renderer.toneMappingExposure = 0.62;
  }
  const u = seaUniforms;
  u.sunDir.value.copy(sunDir); u.sunColor.value.copy(sun.color).multiplyScalar(el > 0 ? 1 : 0.15);
  u.daylight.value = 0.08 + 0.92 * day;
  u.skyZenith.value.copy(LIGHT.zenith).multiplyScalar(0.05 + 0.95 * day);
  u.skyHorizon.value.copy(LIGHT.horizon).lerp(LIGHT.horizonLow, low * 0.7).multiplyScalar(0.04 + 0.96 * day);
}

// Ambient occlusion from the depth of the scene (logarithmic depth: w = (far+1)^d - 1),
// at half resolution, multiplied into the multisampled colour. Off on small screens,
// without WebGL2, or with ?ao=0 in the address.
const post = (() => {
  if (SMALL || !renderer.capabilities.isWebGL2 || /[?&]ao=0\b/.test(location.search)) return null;
  const depth = new THREE.DepthTexture(); depth.type = THREE.FloatType;
  const target = new THREE.WebGLMultisampleRenderTarget(1, 1, {depthTexture: depth, generateMipmaps: false});
  target.texture.encoding = THREE.sRGBEncoding;
  const aoTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false, generateMipmaps: false});
  const quad = new THREE.PlaneGeometry(2, 2), ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const aoMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {tDepth: {value: depth}, res: {value: new THREE.Vector2()}, depthRes: {value: new THREE.Vector2()}, logFar: {value: 1},
      tanHalf: {value: new THREE.Vector2()}, projScale: {value: 1}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D tDepth; uniform vec2 res, depthRes, tanHalf; uniform float logFar, projScale;
      varying vec2 vUv;
      // Position of the depth texel under uv, taken at that texel's centre.
      vec3 viewPos(vec2 uv) {
        uv = (floor(uv * depthRes) + 0.5) / depthRes;
        float w = exp2(texture2D(tDepth, uv).x * logFar) - 1.0;
        return vec3((uv * 2.0 - 1.0) * tanHalf * w, -w);
      }
      void main() {
        if (texture2D(tDepth, vUv).x > 0.99999) { gl_FragColor = vec4(1.0); return; }
        vec3 P = viewPos(vUv);
        vec2 px = 1.0 / res;
        // Normal from the flatter side of each neighbour pair, so silhouettes stay clean.
        vec3 r = viewPos(vUv + vec2(px.x, 0.0)) - P, l = P - viewPos(vUv - vec2(px.x, 0.0));
        vec3 u = viewPos(vUv + vec2(0.0, px.y)) - P, d = P - viewPos(vUv - vec2(0.0, px.y));
        vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(d.z) ? u : d));
        float w = -P.z;
        // About 1 m around the eye, never under 6 or over 70 pixels on screen.
        float rPix = clamp(1.0 * projScale / w, 6.0, 70.0), R = rPix * w / projScale;
        float spin = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = (float(i) + 0.5) / 12.0, a = spin + float(i) * 2.3999632;
          vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * t * rPix * px) - P;
          float vv = dot(v, v);
          sum += max(0.0, dot(v, N) * inversesqrt(vv + 1e-6) - 0.1) * (1.0 - smoothstep(0.35 * R * R, R * R, vv));
        }
        float ao = clamp(1.0 - sum / 12.0 * 1.9, 0.0, 1.0);
        gl_FragColor = vec4(vec3(mix(1.0, ao, 1.0 - smoothstep(250.0, 900.0, w))), 1.0);
      }`,
  });
  const compMat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: {tColor: {value: target.texture}, tAO: {value: aoTarget.texture}, aoTexel: {value: new THREE.Vector2()}, aoOnly: {value: 0}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D tColor, tAO; uniform vec2 aoTexel; uniform float aoOnly;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tColor, vUv);
        // Nine bilinear taps 1.5 texels apart smooth the rotated sampling pattern.
        float ao = 0.0;
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++)
          ao += texture2D(tAO, vUv + aoTexel * vec2(float(i), float(j)) * 1.5).r;
        ao /= 9.0;
        c.rgb = mix(c.rgb * mix(1.0, ao, 0.85), vec3(ao), aoOnly);
        // Light vignette draws the eye to the middle of the frame.
        vec2 q = vUv - 0.5;
        c.rgb *= 1.0 - 0.22 * dot(q, q);
        gl_FragColor = vec4(c.rgb, 1.0);
      }`,
  });
  const aoScene = new THREE.Scene(), compScene = new THREE.Scene();
  aoScene.add(new THREE.Mesh(quad, aoMat)); compScene.add(new THREE.Mesh(quad, compMat));
  const size = new THREE.Vector2();
  return {
    // post.showAO(true) displays the occlusion alone.
    showAO(on) { compMat.uniforms.aoOnly.value = on ? 1 : 0; },
    render() {
      renderer.getDrawingBufferSize(size);
      if (size.x !== target.width || size.y !== target.height) {
        target.setSize(size.x, size.y);
        aoTarget.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2));
      }
      const a = aoMat.uniforms, ty = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
      a.res.value.set(aoTarget.width, aoTarget.height); a.depthRes.value.set(target.width, target.height);
      a.logFar.value = Math.log2(camera.far + 1);
      a.tanHalf.value.set(ty * camera.aspect, ty);
      a.projScale.value = aoTarget.height / (2 * ty);
      compMat.uniforms.aoTexel.value.set(1 / aoTarget.width, 1 / aoTarget.height);
      renderer.setRenderTarget(target); renderer.render(scene, camera);
      renderer.setRenderTarget(aoTarget); renderer.render(aoScene, ortho);
      renderer.setRenderTarget(null); renderer.render(compScene, ortho);
    },
  };
})();
// Draws one frame, through the post-processing when it is on.
function renderFrame() {
  if (post) post.render(); else renderer.render(scene, camera);
}
