// Hand-drawn surface textures of the project: limewash, rubble stone, terracotta paving.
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

// Limewash brushed by hand: warm white, cloudy coats, crossing brush strokes, fine grain.
// One tile covers LIME_TILE metres of wall.
const LIME_TILE = 3;
function limewashCanvas() {
  const n = 512, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d'), rnd = seededRandom(11);
  c.fillStyle = '#fbf6ea'; c.fillRect(0, 0, n, n);
  // Cloudy coats: broad soft patches, some creamier, some greyer.
  for (let i = 0; i < 70; i++) {
    const x = rnd() * n, y = rnd() * n, r = 30 + rnd() * 110, warm = rnd() < 0.55;
    wrapped(n, x, y, (px, py) => {
      const g = c.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, warm ? 'rgba(240,226,200,0.14)' : 'rgba(205,203,196,0.06)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(px - r, py - r, 2 * r, 2 * r);
    });
  }
  // Brush strokes: short arcs in every direction, light and shadowed edges.
  c.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const x = rnd() * n, y = rnd() * n, a = rnd() * Math.PI, len = 18 + rnd() * 50, w = 4 + rnd() * 10;
    const light = rnd() < 0.5;
    c.lineWidth = w; c.strokeStyle = light ? 'rgba(255,253,246,0.30)' : 'rgba(196,186,166,0.05)';
    wrapped(n, x, y, (px, py) => {
      c.beginPath(); c.moveTo(px, py);
      c.quadraticCurveTo(px + Math.cos(a) * len * 0.5 + w, py + Math.sin(a) * len * 0.5 - w,
        px + Math.cos(a) * len, py + Math.sin(a) * len);
      c.stroke();
    });
  }
  // Grain of the lime and sand.
  const img = c.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (rnd() - 0.5) * 6;
    d[i] += k; d[i + 1] += k; d[i + 2] += k * 1.1;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// rubble masonry: coursed grey-brown local stone, irregular blocks, lime mortar joints.
// One tile covers 2 m x 1 m.
function rubbleCanvas() {
  const W = 512, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d'), rnd = seededRandom(23);
  c.fillStyle = '#c4b9a5'; c.fillRect(0, 0, W, H);
  // Mortar texture.
  for (let i = 0; i < 2500; i++) {
    c.fillStyle = rnd() < 0.5 ? 'rgba(120,108,90,0.18)' : 'rgba(235,228,214,0.25)';
    c.fillRect(rnd() * W, rnd() * H, 1.5, 1.5);
  }
  const tones = [[143, 133, 118], [155, 143, 125], [163, 149, 129], [133, 123, 110], [170, 158, 138], [125, 116, 102], [150, 128, 104]];
  let y = 2;
  const rows = [];
  while (y < H - 4) { const h = Math.min(H - 2 - y, 26 + Math.floor(rnd() * 22)); rows.push([y, h]); y += h + 4; }
  for (const [y0, h] of rows) {
    let x = -rnd() * 60;
    while (x < W) {
      const w = 34 + rnd() * 86, t = tones[Math.floor(rnd() * tones.length)], j = () => (rnd() - 0.5) * 6;
      const pts = [[x + 3 + j(), y0 + 2 + j()], [x + w * 0.5, y0 + j()], [x + w - 3 + j(), y0 + 3 + j()],
        [x + w + j(), y0 + h * 0.5], [x + w - 4 + j(), y0 + h - 1 + j()], [x + w * 0.45, y0 + h + 1 + j()],
        [x + 2 + j(), y0 + h - 2 + j()], [x - 1 + j(), y0 + h * 0.5]];
      wrapped(W, 0, 0, (ox, oy) => {
        if (oy) return;
        c.beginPath(); pts.forEach(([px, py], i) => i ? c.lineTo(px + ox, py) : c.moveTo(px + ox, py)); c.closePath();
        // Sunlit top, shadowed foot: each stone reads as a bulge out of the joint.
        const g = c.createLinearGradient(0, y0, 0, y0 + h);
        g.addColorStop(0, `rgb(${t[0] + 22},${t[1] + 20},${t[2] + 17})`);
        g.addColorStop(0.55, `rgb(${t[0]},${t[1]},${t[2]})`);
        g.addColorStop(1, `rgb(${t[0] - 30},${t[1] - 29},${t[2] - 26})`);
        c.fillStyle = g; c.fill();
        c.strokeStyle = 'rgba(70,62,52,0.45)'; c.lineWidth = 1.2; c.stroke();
      });
      x += w + 4 + rnd() * 4;
    }
  }
  // Lichen and weathering speckles on the stones.
  const img = c.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (rnd() - 0.5) * 22;
    d[i] += k; d[i + 1] += k; d[i + 2] += k * 0.9;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// Terracotta tiles 30 x 30 cm with pale grout; one tile of the canvas covers 1.2 m.
const PAVE_TILE = 1.2;
function terracottaCanvas() {
  const n = 256, cell = n / 4, cv = document.createElement('canvas'); cv.width = cv.height = n;
  const c = cv.getContext('2d'), rnd = seededRandom(5);
  c.fillStyle = '#d9cbb6'; c.fillRect(0, 0, n, n);
  const tones = [[212, 156, 124], [202, 146, 116], [218, 166, 134], [208, 152, 122], [222, 176, 144], [198, 142, 114]];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const t = tones[Math.floor(rnd() * tones.length)], x = i * cell + 2, y = j * cell + 2, s = cell - 4;
    const g = c.createLinearGradient(x, y, x + s, y + s);
    g.addColorStop(0, `rgb(${t[0] + 8},${t[1] + 8},${t[2] + 6})`);
    g.addColorStop(1, `rgb(${t[0] - 10},${t[1] - 8},${t[2] - 6})`);
    c.fillStyle = g; c.fillRect(x, y, s, s);
  }
  // Sun-faded, worn surface.
  const img = c.getImageData(0, 0, n, n), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (rnd() - 0.5) * 16;
    d[i] += k; d[i + 1] += k * 0.9; d[i + 2] += k * 0.8;
  }
  c.putImageData(img, 0, 0);
  return cv;
}

// Walls take their texture from world position, so plaster stays seamless across facade
// cells; faces turned to the sky get the terracotta paving when paveOn is 1.
const paveMap = canvasTexture(terracottaCanvas());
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
