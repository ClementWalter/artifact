// Surface textures: limewashed stonework, warm sand roof screed, photographed stone.
// Deterministic pseudo-random numbers so every load paints the same walls.
function seededRandom(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
function canvasTexture(canvas, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeatX, repeatY);
  t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  return t;
}
// Draws fn at x and at x +/- size so marks crossing the edge wrap around the tile.
function wrapped(size, x, y, fn) {
  for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) fn(x + dx, y + dy);
}

// Irregular stonework veiled under hand-brushed white limewash, matching the local
// vernacular (limedStone) of nearby houses. One tile covers LIME_TILE metres of wall.
const LIME_TILE = 2.0;
function limewashCanvas() {
  const n = 512, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d'), rnd = seededRandom(11);
  // Bright Aegean limewash over stonework: whisper-soft warm joints so walls stay luminous white.
  c.fillStyle = '#f2efe9'; c.fillRect(0, 0, n, n);
  const tones = ['#ffffff', '#fdfcf9', '#faf8f4', '#f7f5f0'];
  const low = 18, high = 34, gap = 2, round = 0.22, rows = [];
  for (let y = 0; y < n - low;) {
    const h = low + rnd() * (high - low);
    rows.push([y, Math.min(h, n - y)]);
    y += h;
  }
  rows[rows.length - 1][1] = n - rows[rows.length - 1][0];
  for (const [y, ch] of rows) {
    for (let x = rnd() * 30; x < n + 30;) {
      const w = ch * (0.9 + rnd() * 1.5), cx = x + w / 2, cy = y + ch / 2 + (rnd() - 0.5) * ch * 0.18;
      const k = 7 + Math.floor(rnd() * 3), pts = [];
      for (let a = 0; a < k; a++) {
        const t = a / k * Math.PI * 2 + rnd() * 0.4, cs = Math.cos(t), sn = Math.sin(t);
        const bx = 1 / Math.max(Math.abs(cs), Math.abs(sn));
        const q = (1 - round * 3) * Math.min(1.3, bx) + round * 3;
        pts.push([cs * q * (w / 2 - gap) * (0.88 + rnd() * 0.12), sn * q * (ch / 2 - gap) * (0.85 + rnd() * 0.15)]);
      }
      const tone = tones[Math.floor(rnd() * tones.length)];
      for (const off of [0, -n]) {
        const grd = c.createLinearGradient(0, cy - ch / 2, 0, cy + ch / 2);
        grd.addColorStop(0, 'rgba(255,255,255,0.18)');
        grd.addColorStop(1, 'rgba(180,172,160,0.06)');
        c.beginPath();
        pts.forEach(([px, py], i) => i ? c.lineTo(cx + off + px, cy + py) : c.moveTo(cx + off + px, cy + py));
        c.closePath();
        c.fillStyle = tone; c.fill();
        c.fillStyle = grd; c.fill();
      }
      x += w - 1;
    }
  }
  // Soft limewash veil unifying the masonry into bright white.
  for (let i = 0; i < 45; i++) {
    const x = rnd() * n, y = rnd() * n, r = 35 + rnd() * 100;
    wrapped(n, x, y, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rnd() < 0.7 ? 'rgba(255,254,250,0.24)' : 'rgba(235,230,222,0.04)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(px - r, py - r, 2 * r, 2 * r);
    });
  }
  // Fine lime-and-sand grain.
  const img = c.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (rnd() - 0.5) * 4;
    d[i] += k; d[i + 1] += k; d[i + 2] += k;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// Stone of the plot's own walls, from the video (tools/photo_stone.py): dry rubble of the garden
// walls, and the pointed masonry of the houses. `w` x `h` metres a tile.
function wallTexture(file, w, h) {
  const t = texLoader.load(file); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / w, 1 / h);
  return t;
}
// Side faces of a volume get UVs in metres measured along each wall, whatever its direction.
function wallUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(n.getY(i)) < .5) uv.setXY(i, p.getX(i) * n.getZ(i) - p.getZ(i) * n.getX(i), p.getY(i));
  }
  return g;
}
const stoneTex = wallTexture('stone_dry.jpg', 1.7, .82), masonryTex = wallTexture('stone_house.jpg', 1.45, 1.3);

// Warm sand-limestone roof and terrace screed; one tile covers 2.4 m.
const PAVE_TILE = 2.4;
function sandRoofCanvas() {
  const n = 256, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d'), rnd = seededRandom(5);
  c.fillStyle = '#b9a484'; c.fillRect(0, 0, n, n);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * n, y = rnd() * n, r = 14 + rnd() * 52, light = rnd() < 0.55;
    wrapped(n, x, y, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, light ? 'rgba(218,204,178,0.16)' : 'rgba(138,120,94,0.12)');
      g.addColorStop(1, 'rgba(185,164,132,0)');
      c.fillStyle = g; c.fillRect(px - r, py - r, 2 * r, 2 * r);
    });
  }
  const img = c.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (rnd() - 0.5) * 12;
    d[i] += k; d[i + 1] += k * 0.95; d[i + 2] += k * 0.85;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// Walls take their texture from world position, so limewashed stone stays seamless across facade
// cells; faces turned to the sky get the warm sand roof finish when paveOn is 1.
const paveMap = canvasTexture(sandRoofCanvas());
function worldMapped(material, paveOn) {
  material.onBeforeCompile = shader => {
    shader.uniforms.paveMap = {value: paveMap};
    shader.uniforms.paveOn = {value: paveOn};
    shader.vertexShader = 'varying vec3 vWPos;\nvarying vec3 vWN;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = 'uniform sampler2D paveMap;\nuniform float paveOn;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 an = abs(vWN);
        vec2 wuv = an.y > 0.7 ? vWPos.xz : (an.x > an.z ? vWPos.zy : vWPos.xy);
        vec4 texelColor = texture2D(map, wuv / ${LIME_TILE.toFixed(1)});
        float up = paveOn * smoothstep(0.6, 0.8, vWN.y);
        texelColor = mix(texelColor, texture2D(paveMap, vWPos.xz / ${PAVE_TILE.toFixed(1)}), up);
        diffuseColor *= mapTexelToLinear(texelColor);`);
  };
  material.customProgramCacheKey = () => 'worldMapped' + paveOn;
  return material;
}
