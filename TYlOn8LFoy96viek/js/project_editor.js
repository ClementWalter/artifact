// Interactive 3D project editor: move/rotate/raise the whole house (procedural or planned)
// and select, move, reshape, resize, add, duplicate, stack or delete individual blocks.
const PROJ_STORE_KEY = 'maquette-project-edits-v1';
const cloneJson = x => JSON.parse(JSON.stringify(x));

// Immutable snapshots of every built-in variant before user edits.
const ORIGINAL_VARIANTS = Object.fromEntries(DATA.variants.map(v => [v.key, cloneJson(v)]));
const CUSTOM_KEYS = new Set();

let projectEditMode = false;
let projSubMode = 'whole'; // 'whole' | 'block'
let projSelectedId = null;
let projDrag = null;
let projDownAt = null;
let projLastTap = 0;
const projUndoStack = new Map(); // key -> array of snapshots
const projTransforms = new Map(); // key -> {dx, dy, dz, angle}

// 3D handles live in their own scene group so house.children stays purely block meshes.
const projHandles = new THREE.Group();
scene.add(projHandles);
const M_P_OUTLINE = new THREE.LineBasicMaterial({color: 0xffd34d});
const M_P_RING = new THREE.LineBasicMaterial({color: 0xf5b82e});
const M_P_HEIGHT = new THREE.MeshBasicMaterial({color: 0xf5b82e});
const M_P_ROT = new THREE.MeshBasicMaterial({color: 0xf5b82e});
const heightHandleGeo = new THREE.SphereGeometry(0.42, 14, 10);

function currentVariant() {
  return DATA.variants.find(x => x.key === currentKey);
}

function getTransform(key) {
  if (!projTransforms.has(key)) projTransforms.set(key, {dx: 0, dy: 0, dz: 0, angle: 0});
  return projTransforms.get(key);
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

function polyCentroid(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / (pts.length || 1), y / (pts.length || 1)];
}

function variantCentroid(v) {
  let wx = 0, wy = 0, w = 0;
  for (const b of v.blocks) {
    const a = Math.max(0.1, polyArea(b.poly)), [cx, cy] = polyCentroid(b.poly);
    wx += cx * a; wy += cy * a; w += a;
  }
  return w ? [wx / w, wy / w] : [CX, CY];
}

function variantBounds(v) {
  const pts = v.blocks.flatMap(b => b.poly);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: Math.min(...ys), maxY: Math.max(...ys),
    maxZ: Math.max(...v.blocks.map(b => b.z0 + b.h)),
  };
}

// Fast 0.20 m grid union for live coverage and constraint checks (accurate to ~0.3 m²).
function recomputeVariantMetrics(v) {
  let floor = 0;
  for (const b of v.blocks) {
    b.area = Math.round(polyArea(b.poly) * 10) / 10;
    floor += b.area;
  }
  v.floor = Math.round(floor * 10) / 10;
  if (!v.blocks.length) { v.coverage = 0; return; }
  const bnd = variantBounds(v), step = 0.2;
  let hits = 0;
  for (let x = bnd.minX + step / 2; x < bnd.maxX; x += step) {
    for (let y = bnd.minY + step / 2; y < bnd.maxY; y += step) {
      if (v.blocks.some(b => inPoly([x, y], b.poly))) hits++;
    }
  }
  v.coverage = Math.round(hits * step * step * 10) / 10;
}

function liveConstraints(v) {
  const outOfPlot = v.blocks.some(b => b.poly.some(p => !inPoly(p, site.plot)));
  const wellHit = v.blocks.some(b => !b.level && nearFootprint(site.well[0], site.well[1], b.poly, 0.78));
  let maxRelH = 0;
  for (const b of v.blocks) {
    const hs = b.poly.map(([x, y]) => typeof walkGround === 'function' ? walkGround(x, y) : hRaw(x, y));
    const topGround = Math.max(...hs);
    maxRelH = Math.max(maxRelH, b.z0 + b.h - topGround);
  }
  const coverCls = v.coverage <= 140.05 ? 'ok' : v.coverage <= site.maxCover ? 'warn' : 'bad';
  const coverTxt = v.coverage <= 140.05 ? t('peChkCoverOk', Math.round(v.coverage))
    : v.coverage <= site.maxCover ? t('peChkCoverWarn', Math.round(v.coverage))
    : t('peChkCoverBad', Math.round(v.coverage));
  return [
    {cls: coverCls, text: coverTxt},
    {cls: v.floor <= site.maxFloor ? 'ok' : 'bad', text: v.floor <= site.maxFloor ? t('peChkFloorOk', Math.round(v.floor)) : t('peChkFloorBad', Math.round(v.floor))},
    {cls: outOfPlot ? 'bad' : 'ok', text: outOfPlot ? t('peChkPlotBad') : t('peChkPlotOk')},
    {cls: wellHit ? 'bad' : 'ok', text: wellHit ? t('peChkWellBad') : t('peChkWellOk')},
    {cls: maxRelH <= 7.52 ? 'ok' : 'bad', text: maxRelH <= 7.52 ? t('peChkHeightOk', maxRelH.toFixed(2)) : t('peChkHeightBad', maxRelH.toFixed(2))},
  ];
}

// --- Rigid 2D & Z transforms supporting both procedural and planned (v.plan) variants ---
const round3 = n => Math.round(n * 1000) / 1000;

function mapPt(p, fn) { const [x, y] = fn(p[0], p[1]); p[0] = round3(x); p[1] = round3(y); }
function mapRing(ring, fn) { for (const p of ring) mapPt(p, fn); }
function mapPolys(polys, fn) { for (const rings of polys) for (const r of rings) mapRing(r, fn); }

function ensureSlantedAperture(o) {
  if (o.at && o.poly) return;
  const f = apertureFrame(o);
  o.at = [round3(f.x), round3(f.y)];
  o.width = round3(f.width);
  if (!o.poly && o.rect) o.poly = rectCorners(o.rect).map(([x, y]) => [round3(x), round3(y)]);
  delete o.face; delete o.span;
}

function transformRect(r, fn, dAngle) {
  const cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, hw = (r[2] - r[0]) / 2, hd = (r[3] - r[1]) / 2;
  const [nx, ny] = fn(cx, cy);
  r[0] = round3(nx - hw); r[1] = round3(ny - hd); r[2] = round3(nx + hw); r[3] = round3(ny + hd);
  if (dAngle) r[4] = round3((r[4] || 0) + dAngle);
}

function transformVariantXY(v, fn, dAngle = 0) {
  const rad = dAngle * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
  const rotVec = vec => {
    const [ux, uy] = vec;
    vec[0] = Math.round((ux * ca - uy * sa) * 1e5) / 1e5;
    vec[1] = Math.round((ux * sa + uy * ca) * 1e5) / 1e5;
  };
  for (const b of v.blocks) {
    mapRing(b.poly, fn);
    if (b.roof) mapPolys(b.roof, fn);
    if (b.faces) for (const f of b.faces) {
      const [x0, y0] = fn(f[0], f[1]), [x1, y1] = fn(f[2], f[3]);
      f[0] = round3(x0); f[1] = round3(y0); f[2] = round3(x1); f[3] = round3(y1);
    }
    if (b.apertures) for (const o of b.apertures) {
      if (dAngle) ensureSlantedAperture(o);
      if (o.at) mapPt(o.at, fn);
      if (o.poly) {
        mapRing(o.poly, fn);
        const xs = o.poly.map(p => p[0]), ys = o.poly.map(p => p[1]);
        o.rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      } else if (o.rect) {
        transformRect(o.rect, fn, 0);
        if (o.face !== undefined) {
          const isY = !!o.n[1];
          const [nx, ny] = fn(isY ? o.span[0] : o.face, isY ? o.face : o.span[0]);
          const [nx1, ny1] = fn(isY ? o.span[1] : o.face, isY ? o.face : o.span[1]);
          o.face = round3(isY ? ny : nx);
          o.span = [round3(isY ? nx : ny), round3(isY ? nx1 : ny1)];
        }
      }
      if (dAngle && o.n) rotVec(o.n);
    }
  }
  if (v.pergolas) for (const s of v.pergolas) { const [x, y] = fn(s.x, s.y); s.x = round3(x); s.y = round3(y); }
  if (v.stair) { const [x, y] = fn(v.stair.x, v.stair.y); v.stair.x = round3(x); v.stair.y = round3(y); }
  if (v.plan) {
    const p = v.plan;
    for (const r of p.rooms) mapRing(r.poly, fn);
    for (const o of p.passages) transformRect(o.rect, fn, dAngle);
    for (const f of p.inside) {
      const [x0, y0] = fn(f[0], f[1]), [x1, y1] = fn(f[2], f[3]);
      f[0] = round3(x0); f[1] = round3(y0); f[2] = round3(x1); f[3] = round3(y1);
    }
    for (const t0 of p.tiles) mapPolys(t0.polys, fn);
    for (const c0 of p.caps) mapPolys(c0.polys, fn);
    for (const fl of p.floors) mapPolys(fl.polys, fn);
    for (const f of p.flights) { mapPt(f.foot, fn); if (dAngle) rotVec(f.u); }
    for (const l of p.landings) transformRect(l.rect, fn, dAngle);
    for (const g of p.guards) transformRect(g.rect, fn, dAngle);
    for (const g of p.gaps) transformRect(g.rect, fn, dAngle);
    for (const g of p.ledges) transformRect(g.rect, fn, dAngle);
    for (const q of p.furniture) { mapPt(q.at, fn); if (dAngle) q.angle = round3((q.angle || 0) + dAngle); }
    for (const o of p.outdoor) mapPt(o.at, fn);
    planRoomCache.delete(p);
  }
}

function translateWholeProject(v, dx, dy) {
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return;
  transformVariantXY(v, (x, y) => [x + dx, y + dy], 0);
  const tr = getTransform(v.key);
  tr.dx = round3(tr.dx + dx); tr.dy = round3(tr.dy + dy);
}

function rotateWholeProject(v, dAngle) {
  if (Math.abs(dAngle) < 1e-6) return;
  const [cx, cy] = variantCentroid(v), rad = dAngle * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
  transformVariantXY(v, (x, y) => [cx + (x - cx) * ca - (y - cy) * sa, cy + (x - cx) * sa + (y - cy) * ca], dAngle);
  const tr = getTransform(v.key);
  tr.angle = Math.round((tr.angle + dAngle) * 10) / 10;
}

function shiftWholeProjectZ(v, dz) {
  if (Math.abs(dz) < 1e-6) return;
  for (const b of v.blocks) {
    b.z0 = round3(b.z0 + dz);
    if (b.faces) for (const f of b.faces) { f[4] = round3(f[4] + dz); f[5] = round3(f[5] + dz); }
    if (b.apertures) for (const o of b.apertures) { o.z0 = round3(o.z0 + dz); o.z1 = round3(o.z1 + dz); }
  }
  if (v.plan) {
    const p = v.plan;
    for (const r of p.rooms) { r.z = round3(r.z + dz); r.ceil = round3(r.ceil + dz); }
    for (const o of p.passages) { o.z0 = round3(o.z0 + dz); o.z1 = round3(o.z1 + dz); }
    for (const f of p.inside) { f[4] = round3(f[4] + dz); f[5] = round3(f[5] + dz); }
    for (const t0 of p.tiles) t0.z = round3(t0.z + dz);
    for (const c0 of p.caps) c0.z = round3(c0.z + dz);
    for (const fl of p.floors) fl.z = round3(fl.z + dz);
    for (const f of p.flights) { f.z0 = round3(f.z0 + dz); f.z1 = round3(f.z1 + dz); if (f.base != null) f.base = round3(f.base + dz); }
    for (const l of p.landings) { l.z = round3(l.z + dz); l.under = round3(l.under + dz); }
    for (const g of p.guards) { g.z0 = round3(g.z0 + dz); g.z1 = round3(g.z1 + dz); }
    for (const o of p.outdoor) o.z = round3(o.z + dz);
    planRoomCache.delete(p);
  }
  const tr = getTransform(v.key);
  tr.dz = round3(tr.dz + dz);
}

// Individual block geometry edits convert a planned copy into live procedural blocks.
function detachPlanForBlockEdit(v) {
  if (!v.plan) return;
  delete v.plan;
  for (const b of v.blocks) { delete b.apertures; delete b.faces; delete b.roof; }
}

function rotateBlock(b, dAngle) {
  const [cx, cy] = polyCentroid(b.poly), rad = dAngle * Math.PI / 180, ca = Math.cos(rad), sa = Math.sin(rad);
  b.poly = b.poly.map(([x, y]) => [round3(cx + (x - cx) * ca - (y - cy) * sa), round3(cy + (x - cx) * sa + (y - cy) * ca)]);
}

function pushUndo(v) {
  const stack = projUndoStack.get(v.key) || [];
  stack.push({variant: cloneJson(v), tr: {...getTransform(v.key)}, sel: projSelectedId});
  if (stack.length > 40) stack.shift();
  projUndoStack.set(v.key, stack);
}

function undoProjectEdit() {
  const v = currentVariant(); if (!v) return;
  const stack = projUndoStack.get(v.key);
  if (!stack || !stack.length) return;
  const prev = stack.pop();
  const idx = DATA.variants.findIndex(x => x.key === v.key);
  DATA.variants[idx] = prev.variant;
  projTransforms.set(v.key, prev.tr);
  projSelectedId = prev.sel;
  saveProjectEdits();
  refreshAfterProjectEdit();
}

function isVariantModified(key) {
  if (CUSTOM_KEYS.has(key)) return true;
  const orig = ORIGINAL_VARIANTS[key], cur = DATA.variants.find(x => x.key === key);
  if (!orig || !cur) return false;
  return JSON.stringify(orig.blocks) !== JSON.stringify(cur.blocks) || !!orig.plan !== !!cur.plan;
}

function saveProjectEdits() {
  try {
    const payload = {edited: {}, custom: [], transforms: {}};
    for (const v of DATA.variants) {
      if (CUSTOM_KEYS.has(v.key)) payload.custom.push(v);
      else if (isVariantModified(v.key)) payload.edited[v.key] = v;
      const tr = projTransforms.get(v.key);
      if (tr && (tr.dx || tr.dy || tr.dz || tr.angle)) payload.transforms[v.key] = tr;
    }
    localStorage.setItem(PROJ_STORE_KEY, JSON.stringify(payload));
  } catch (e) {}
}

function loadProjectEdits() {
  try {
    const raw = localStorage.getItem(PROJ_STORE_KEY);
    if (!raw) return;
    const payload = JSON.parse(raw);
    if (payload.edited) {
      for (const [key, saved] of Object.entries(payload.edited)) {
        const idx = DATA.variants.findIndex(x => x.key === key);
        if (idx >= 0) DATA.variants[idx] = saved;
      }
    }
    if (Array.isArray(payload.custom)) {
      for (const cv of payload.custom) {
        if (!DATA.variants.some(x => x.key === cv.key)) {
          DATA.variants.push(cv);
          CUSTOM_KEYS.add(cv.key);
        }
      }
    }
    if (payload.transforms) {
      for (const [key, tr] of Object.entries(payload.transforms)) projTransforms.set(key, tr);
    }
  } catch (e) {}
}

function resetCurrentVariant() {
  const v = currentVariant(); if (!v) return;
  if (CUSTOM_KEYS.has(v.key)) return;
  pushUndo(v);
  const idx = DATA.variants.findIndex(x => x.key === v.key);
  DATA.variants[idx] = cloneJson(ORIGINAL_VARIANTS[v.key]);
  projTransforms.set(v.key, {dx: 0, dy: 0, dz: 0, angle: 0});
  projSelectedId = null;
  saveProjectEdits();
  refreshAfterProjectEdit();
}

function forkCurrentVariant() {
  const v = currentVariant(); if (!v) return;
  let n = 1;
  while (DATA.variants.some(x => x.key === 'P' + n)) n++;
  const key = 'P' + n;
  const copy = cloneJson(v);
  copy.key = key;
  copy.name = `${v.name} (copie ${key})`;
  DATA.variants.push(copy);
  CUSTOM_KEYS.add(key);
  projTransforms.set(key, {dx: 0, dy: 0, dz: 0, angle: 0});
  saveProjectEdits();
  populateVariantPicker();
  showVariant(key);
  const msg = document.getElementById('peMsg');
  if (msg) msg.textContent = t('peForked', key);
}

// --- 3D handles for whole-house rotation and block vertex/height editing ---
function clearProjHandles() {
  projHandles.children.forEach(c => {
    if (c.geometry && c.geometry !== handleGeo && c.geometry !== midGeo && c.geometry !== heightHandleGeo) c.geometry.dispose();
  });
  projHandles.clear();
}

function drawProjHandles() {
  clearProjHandles();
  if (!projectEditMode) return;
  const v = currentVariant();
  if (!v || !v.blocks.length) return;
  if (projSubMode === 'whole') {
    const [cx, cy] = variantCentroid(v), bnd = variantBounds(v);
    const radius = Math.max(4.5, Math.hypot(bnd.maxX - bnd.minX, bnd.maxY - bnd.minY) / 2 + 1.0);
    const ringZ = bnd.maxZ + 0.35;
    const pts = Array.from({length: 65}, (_, i) => {
      const a = i / 64 * Math.PI * 2;
      return V(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, ringZ);
    });
    projHandles.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), M_P_RING));
    const tr = getTransform(v.key), rad = tr.angle * Math.PI / 180;
    const hx = cx + Math.cos(rad) * radius, hy = cy + Math.sin(rad) * radius;
    const knob = new THREE.Mesh(heightHandleGeo, M_P_ROT);
    knob.position.copy(V(hx, hy, ringZ));
    knob.userData = {projHandle: 'rotate', cx, cy, z: ringZ};
    projHandles.add(knob);
    return;
  }
  const b = v.blocks.find(x => x.id === projSelectedId);
  if (!b) return;
  const top = b.z0 + b.h + 0.05;
  const loop = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(b.poly.map(([x, y]) => V(x, y, top))),
    M_P_OUTLINE
  );
  projHandles.add(loop);
  b.poly.forEach((p, i) => {
    const h = new THREE.Mesh(handleGeo, M_HANDLE);
    h.position.copy(V(p[0], p[1], top));
    h.userData = {projHandle: 'vertex', i};
    projHandles.add(h);
  });
  for (let i = 0; i < b.poly.length; i++) {
    const p = b.poly[i], q = b.poly[(i + 1) % b.poly.length];
    const h = new THREE.Mesh(midGeo, M_MID);
    h.position.copy(V((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, top));
    h.userData = {projHandle: 'mid', i};
    projHandles.add(h);
  }
  const [cx, cy] = polyCentroid(b.poly);
  const stem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([V(cx, cy, top), V(cx, cy, top + 0.65)]),
    M_P_OUTLINE
  );
  projHandles.add(stem);
  const hh = new THREE.Mesh(heightHandleGeo, M_P_HEIGHT);
  hh.position.copy(V(cx, cy, top + 0.65));
  hh.userData = {projHandle: 'height', cx, cy};
  projHandles.add(hh);
}

function refreshAfterProjectEdit() {
  const v = currentVariant(); if (!v) return;
  recomputeVariantMetrics(v);
  showVariant(v.key);
  drawProjHandles();
  renderProjectEditor();
}

// --- Side panel UI ---
function renderProjectEditor() {
  const sec = document.getElementById('projEditor');
  if (!sec) return;
  sec.hidden = !projectEditMode;
  if (!projectEditMode) return;
  const v = currentVariant(); if (!v) return;
  const tr = getTransform(v.key);
  const $p = id => document.getElementById(id);
  $p('peTitle').textContent = t('peTitle');
  $p('peStatus').textContent = isVariantModified(v.key) ? t('peModified') : t('peOriginal');
  $p('peTabWhole').textContent = t('peModeWhole');
  $p('peTabBlock').textContent = t('peModeBlock');
  $p('peTabWhole').setAttribute('aria-pressed', projSubMode === 'whole');
  $p('peTabBlock').setAttribute('aria-pressed', projSubMode === 'block');
  $p('peHint').textContent = projSubMode === 'whole' ? t('peWholeHint') : t('peBlockHint');
  $p('peWholePane').hidden = projSubMode !== 'whole';
  $p('peBlockPane').hidden = projSubMode !== 'block';
  $p('pePlanNote').hidden = !(projSubMode === 'block' && v.plan);
  $p('pePlanNote').textContent = t('pePlanNotice');
  // Whole-project pane labels and values
  $p('peLblMove').textContent = t('peMove');
  $p('peLblRot').textContent = t('peRotate');
  $p('peLblZ').textContent = t('peShiftZ');
  $p('peMoveVal').textContent = `Δx ${tr.dx >= 0 ? '+' : ''}${tr.dx.toFixed(2)} · Δy ${tr.dy >= 0 ? '+' : ''}${tr.dy.toFixed(2)}`;
  const mUnit = currentLang() === 'el' ? 'μ.' : 'm';
  $p('peZVal').textContent = `Δz ${tr.dz >= 0 ? '+' : ''}${tr.dz.toFixed(2)} ${mUnit}`;
  if (document.activeElement !== $p('peRotNum')) $p('peRotNum').value = tr.angle.toFixed(1);
  $p('peRotRange').value = Math.max(-180, Math.min(180, tr.angle));
  // Action buttons
  $p('peUndo').textContent = t('peUndo');
  $p('peUndo').disabled = !(projUndoStack.get(v.key) || []).length;
  $p('peFork').textContent = t('peFork');
  $p('peCopy').textContent = t('peCopyJson');
  $p('peDownload').textContent = t('peDownloadJson');
  $p('peReset').textContent = t('peReset');
  $p('peReset').hidden = CUSTOM_KEYS.has(v.key);
  // Live checks
  $p('peChecks').innerHTML = liveConstraints(v).map(c =>
    `<li class="${c.cls}">${c.cls === 'ok' ? '✓' : c.cls === 'warn' ? '△' : '✕'} <span>${c.text}</span></li>`
  ).join('');
  // Block list & inspector
  $p('peLblBlocks').textContent = t('peBlocks');
  $p('peAddBlock').textContent = t('peAddBlock');
  const ul = $p('peBlockList'); ul.replaceChildren();
  for (const b of v.blocks) {
    const li = document.createElement('li'), btn = document.createElement('button'), sm = document.createElement('small');
    btn.type = 'button'; btn.setAttribute('aria-current', b.id === projSelectedId);
    btn.append(document.createTextNode(`${b.id} · ${tUse(b.use).slice(0, 26)}`));
    sm.textContent = `${b.level ? t('floorUpper') : t('floorGround')} · +${b.z0.toFixed(1)} · ${b.area.toFixed(0)} ${t('colArea')}`;
    btn.append(sm);
    btn.onclick = () => { projSelectedId = b.id; delete $p('peDelBlock').dataset.armed; drawProjHandles(); renderProjectEditor(); };
    li.append(btn); ul.append(li);
  }
  const b = v.blocks.find(x => x.id === projSelectedId);
  $p('peBlockForm').hidden = !b;
  if (b) {
    $p('peLblId').textContent = t('peBlockId');
    $p('peLblUse').textContent = t('peBlockUse');
    $p('peLblLevel').textContent = t('peBlockLevel');
    $p('peLblGroup').textContent = t('peBlockGroup');
    $p('peOptLvl0').textContent = t('legGround');
    $p('peOptLvl1').textContent = t('legUpper');
    $p('peOptGrpMain').textContent = t('peGroupMain');
    $p('peOptGrpGuest').textContent = t('peGroupGuest');
    $p('peLblZ0').textContent = t('peBlockZ0');
    $p('peLblH').textContent = t('peBlockH');
    $p('peLblBRot').textContent = t('peBlockRot');
    $p('peDupBlock').textContent = t('peDupBlock');
    $p('peStackBlock').textContent = t('peStackBlock');
    if (!$p('peDelBlock').dataset.armed) $p('peDelBlock').textContent = t('peDelBlock');
    if (!document.activeElement?.closest?.('#peBlockForm')) {
      $p('peBId').value = b.id;
      $p('peBUse').value = b.use;
      $p('peBLevel').value = String(b.level);
      $p('peBGroup').value = b.group || 'main';
      $p('peBZ0').value = b.z0.toFixed(2);
      $p('peBH').value = b.h.toFixed(2);
    }
    $p('peBZ0Range').value = b.z0;
    $p('peBHRange').value = b.h;
    $p('peBRoof').textContent = `${t('peBlockRoof', (b.z0 + b.h).toFixed(2))} · ${b.area.toFixed(1)} ${t('colArea')} · ${t('points', b.poly.length)}`;
  }
}

function setProjectEditMode(on) {
  if (projectEditMode === on) return;
  projectEditMode = on;
  const btn = document.getElementById('projEditBtn');
  if (btn) btn.setAttribute('aria-pressed', on);
  if (on) {
    // Close neighbour editor or walk mode so pointer handlers never collide.
    if (typeof editMode !== 'undefined' && editMode) document.getElementById('editBtn').click();
    if (typeof walkActive === 'function' && walkActive()) leaveWalk();
    if (document.getElementById('state').value === 'now') {
      document.getElementById('state').value = 'project';
      document.getElementById('state').dispatchEvent(new Event('change'));
    }
  } else {
    projDrag = null;
    controls.enabled = true;
  }
  drawProjHandles();
  renderProjectEditor();
}

// --- Event wiring ---
(function wireProjectEditor() {
  const $p = id => document.getElementById(id);
  const btn = $p('projEditBtn');
  if (!btn) return;
  btn.addEventListener('click', () => setProjectEditMode(!projectEditMode));
  $p('peTabWhole').onclick = () => { projSubMode = 'whole'; drawProjHandles(); renderProjectEditor(); };
  $p('peTabBlock').onclick = () => {
    projSubMode = 'block';
    const v = currentVariant();
    if (v && !v.blocks.some(b => b.id === projSelectedId) && v.blocks[0]) projSelectedId = v.blocks[0].id;
    drawProjHandles(); renderProjectEditor();
  };

  // Whole-project nudge buttons
  document.querySelectorAll('[data-pe-move]').forEach(el => el.addEventListener('click', () => {
    const v = currentVariant(); if (!v) return;
    const [dx, dy] = el.dataset.peMove.split(',').map(Number);
    pushUndo(v); translateWholeProject(v, dx, dy); saveProjectEdits(); refreshAfterProjectEdit();
  }));
  document.querySelectorAll('[data-pe-rot]').forEach(el => el.addEventListener('click', () => {
    const v = currentVariant(); if (!v) return;
    pushUndo(v); rotateWholeProject(v, +el.dataset.peRot); saveProjectEdits(); refreshAfterProjectEdit();
  }));
  $p('peRotRange').addEventListener('pointerdown', () => { const v = currentVariant(); if (v) pushUndo(v); });
  $p('peRotRange').addEventListener('input', () => {
    const v = currentVariant(); if (!v) return;
    const target = +$p('peRotRange').value, delta = target - getTransform(v.key).angle;
    rotateWholeProject(v, delta); saveProjectEdits(); refreshAfterProjectEdit();
  });
  $p('peRotNum').addEventListener('change', () => {
    const v = currentVariant(); if (!v) return;
    const target = parseFloat($p('peRotNum').value); if (!isFinite(target)) return;
    pushUndo(v); rotateWholeProject(v, target - getTransform(v.key).angle); saveProjectEdits(); refreshAfterProjectEdit();
  });
  document.querySelectorAll('[data-pe-z]').forEach(el => el.addEventListener('click', () => {
    const v = currentVariant(); if (!v) return;
    pushUndo(v); shiftWholeProjectZ(v, +el.dataset.peZ); saveProjectEdits(); refreshAfterProjectEdit();
  }));

  // Block actions
  const editBlock = fn => {
    const v = currentVariant(); if (!v) return;
    const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
    pushUndo(v); detachPlanForBlockEdit(v); fn(b, v); saveProjectEdits(); refreshAfterProjectEdit();
  };
  $p('peBId').addEventListener('change', () => editBlock(b => {
    const id = $p('peBId').value.trim(); if (!id) return;
    b.id = id; projSelectedId = id;
  }));
  $p('peBUse').addEventListener('input', () => editBlock(b => { b.use = $p('peBUse').value; }));
  $p('peBLevel').addEventListener('change', () => editBlock(b => { b.level = +$p('peBLevel').value; }));
  $p('peBGroup').addEventListener('change', () => editBlock(b => { b.group = $p('peBGroup').value; }));
  $p('peBZ0').addEventListener('change', () => editBlock(b => { const z = parseFloat($p('peBZ0').value); if (isFinite(z)) b.z0 = round3(z); }));
  $p('peBH').addEventListener('change', () => editBlock(b => { const h = parseFloat($p('peBH').value); if (isFinite(h) && h >= 1.5) b.h = round3(h); }));
  $p('peBZ0Range').addEventListener('pointerdown', () => { const v = currentVariant(); if (v) pushUndo(v); });
  $p('peBZ0Range').addEventListener('input', () => {
    const v = currentVariant(), b = v && v.blocks.find(x => x.id === projSelectedId); if (!b) return;
    detachPlanForBlockEdit(v); b.z0 = round3(+$p('peBZ0Range').value); $p('peBZ0').value = b.z0.toFixed(2);
    saveProjectEdits(); refreshAfterProjectEdit();
  });
  $p('peBHRange').addEventListener('pointerdown', () => { const v = currentVariant(); if (v) pushUndo(v); });
  $p('peBHRange').addEventListener('input', () => {
    const v = currentVariant(), b = v && v.blocks.find(x => x.id === projSelectedId); if (!b) return;
    detachPlanForBlockEdit(v); b.h = round3(+$p('peBHRange').value); $p('peBH').value = b.h.toFixed(2);
    saveProjectEdits(); refreshAfterProjectEdit();
  });
  document.querySelectorAll('[data-pe-bz0]').forEach(el => el.addEventListener('click', () => editBlock(b => { b.z0 = round3(b.z0 + +el.dataset.peBz0); })));
  document.querySelectorAll('[data-pe-bh]').forEach(el => el.addEventListener('click', () => editBlock(b => { b.h = round3(Math.max(1.5, b.h + +el.dataset.peBh)); })));
  document.querySelectorAll('[data-pe-brot]').forEach(el => el.addEventListener('click', () => editBlock(b => rotateBlock(b, +el.dataset.peBrot))));

  const uniqueBlockId = (v, prefix) => {
    let n = 1;
    while (v.blocks.some(b => b.id === prefix + n)) n++;
    return prefix + n;
  };
  $p('peAddBlock').onclick = () => {
    const v = currentVariant(); if (!v) return;
    pushUndo(v); detachPlanForBlockEdit(v);
    const id = uniqueBlockId(v, 'B');
    const [cx, cy] = v.blocks.length ? variantCentroid(v) : [10, 9];
    const z0 = round3(typeof walkGround === 'function' ? walkGround(cx, cy) : site.lowZ);
    v.blocks.push({
      id, level: 0, use: 'Nouveau volume', group: 'main', z0, h: 3.0, area: 14.0,
      poly: [[round3(cx - 2), round3(cy - 1.75)], [round3(cx + 2), round3(cy - 1.75)], [round3(cx + 2), round3(cy + 1.75)], [round3(cx - 2), round3(cy + 1.75)]],
    });
    projSelectedId = id; projSubMode = 'block';
    saveProjectEdits(); refreshAfterProjectEdit();
  };
  $p('peDupBlock').onclick = () => editBlock((b, v) => {
    const copy = cloneJson(b);
    copy.id = uniqueBlockId(v, b.id.replace(/\d+$/, '') || 'B');
    copy.poly = copy.poly.map(([x, y]) => [round3(x + 1.0), round3(y - 1.0)]);
    v.blocks.push(copy); projSelectedId = copy.id;
  });
  $p('peStackBlock').onclick = () => editBlock((b, v) => {
    const copy = cloneJson(b);
    copy.id = uniqueBlockId(v, 'U');
    copy.level = 1;
    copy.z0 = round3(b.z0 + b.h);
    copy.h = 2.9;
    copy.use = 'Étage';
    v.blocks.push(copy); projSelectedId = copy.id;
  });
  $p('peDelBlock').onclick = () => {
    const btnDel = $p('peDelBlock');
    if (!btnDel.dataset.armed) { btnDel.dataset.armed = '1'; btnDel.textContent = t('confirmDelete'); return; }
    delete btnDel.dataset.armed;
    editBlock((b, v) => {
      v.blocks = v.blocks.filter(x => x.id !== b.id);
      projSelectedId = v.blocks[0]?.id || null;
    });
  };

  $p('peUndo').onclick = undoProjectEdit;
  $p('peFork').onclick = forkCurrentVariant;
  $p('peReset').onclick = resetCurrentVariant;
  $p('peCopy').onclick = async () => {
    const v = currentVariant(); if (!v) return;
    const out = JSON.stringify({key: v.key, name: v.name, coverage: v.coverage, floor: v.floor, transform: getTransform(v.key), blocks: v.blocks.map(({id, level, use, group, z0, h, area, poly}) => ({id, level, use, group, z0, h, area, poly}))}, null, 2);
    try { await navigator.clipboard.writeText(out); $p('peMsg').textContent = t('peCopied'); }
    catch (e) { $p('peMsg').textContent = out.slice(0, 120) + '…'; }
  };
  $p('peDownload').onclick = () => {
    const v = currentVariant(); if (!v) return;
    const out = JSON.stringify(v, null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], {type: 'application/json'}));
    a.download = `maquette_${v.key}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // --- 3D pointer interaction on the canvas ---
  const pray = new THREE.Raycaster(), pndc = new THREE.Vector2();
  const setPRay = ev => {
    const r = renderer.domElement.getBoundingClientRect();
    pndc.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
    pray.setFromCamera(pndc, camera);
  };
  const planeXY = y => {
    const t0 = (y - pray.ray.origin.y) / pray.ray.direction.y;
    if (!isFinite(t0) || t0 < 0) return null;
    const p = pray.ray.origin.clone().addScaledVector(pray.ray.direction, t0);
    return [p.x, -p.z];
  };
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', ev => {
    if (!projectEditMode) return;
    projDownAt = [ev.clientX, ev.clientY];
    setPRay(ev);
    const v = currentVariant(); if (!v) return;
    // 1. Check 3D handles first (rotation knob, vertex, edge midpoint, roof height)
    const h = pray.intersectObjects(projHandles.children.filter(c => c.isMesh), false)[0];
    if (h && h.object.userData.projHandle) {
      const d = h.object.userData;
      if (d.projHandle === 'rotate') {
        const pt = planeXY(d.z); if (!pt) return;
        pushUndo(v);
        projDrag = {kind: 'rotate', cx: d.cx, cy: d.cy, z: d.z, lastAng: Math.atan2(pt[1] - d.cy, pt[0] - d.cx) * 180 / Math.PI};
      } else if (d.projHandle === 'height') {
        const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
        pushUndo(v); detachPlanForBlockEdit(v);
        projDrag = {kind: 'height', startY: ev.clientY, startH: b.h};
      } else if (d.projHandle === 'mid') {
        const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
        pushUndo(v); detachPlanForBlockEdit(v);
        const p = b.poly[d.i], q = b.poly[(d.i + 1) % b.poly.length];
        b.poly.splice(d.i + 1, 0, [round3((p[0] + q[0]) / 2), round3((p[1] + q[1]) / 2)]);
        projDrag = {kind: 'vertex', i: d.i + 1, y: h.object.position.y};
      } else if (d.projHandle === 'vertex') {
        const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
        const now = Date.now();
        if (now - projLastTap < 350 && b.poly.length > 3) {
          pushUndo(v); detachPlanForBlockEdit(v); b.poly.splice(d.i, 1);
          saveProjectEdits(); refreshAfterProjectEdit(); projLastTap = 0; return;
        }
        projLastTap = now;
        pushUndo(v); detachPlanForBlockEdit(v);
        projDrag = {kind: 'vertex', i: d.i, y: h.object.position.y};
      }
      controls.enabled = false; canvas.setPointerCapture(ev.pointerId); return;
    }
    // 2. Check drag on house body (whole project in 'whole' mode, or selected block in 'block' mode)
    const hit = pray.intersectObjects(house.children, false).find(x => x.object.userData?.kind === 'block');
    if (hit) {
      if (projSubMode === 'whole') {
        const pt = planeXY(hit.point.y); if (!pt) return;
        pushUndo(v);
        projDrag = {kind: 'wholeMove', y: hit.point.y, last: pt};
        controls.enabled = false; canvas.setPointerCapture(ev.pointerId); return;
      }
      if (projSubMode === 'block' && hit.object.userData.id === projSelectedId) {
        const pt = planeXY(hit.point.y); if (!pt) return;
        pushUndo(v); detachPlanForBlockEdit(v);
        projDrag = {kind: 'blockMove', y: hit.point.y, last: pt};
        controls.enabled = false; canvas.setPointerCapture(ev.pointerId); return;
      }
    }
  });

  canvas.addEventListener('pointermove', ev => {
    if (!projectEditMode || !projDrag) return;
    const v = currentVariant(); if (!v) return;
    setPRay(ev);
    if (projDrag.kind === 'height') {
      const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
      b.h = round3(Math.max(1.5, Math.min(6.0, projDrag.startH + (projDrag.startY - ev.clientY) * 0.02)));
      refreshAfterProjectEdit(); return;
    }
    if (projDrag.kind === 'rotate') {
      const pt = planeXY(projDrag.z); if (!pt) return;
      const ang = Math.atan2(pt[1] - projDrag.cy, pt[0] - projDrag.cx) * 180 / Math.PI;
      let delta = ang - projDrag.lastAng;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      projDrag.lastAng = ang;
      rotateWholeProject(v, delta);
      refreshAfterProjectEdit(); return;
    }
    const pt = planeXY(projDrag.y); if (!pt) return;
    if (projDrag.kind === 'wholeMove') {
      translateWholeProject(v, pt[0] - projDrag.last[0], pt[1] - projDrag.last[1]);
      projDrag.last = pt;
      refreshAfterProjectEdit(); return;
    }
    const b = v.blocks.find(x => x.id === projSelectedId); if (!b) return;
    if (projDrag.kind === 'vertex') {
      b.poly[projDrag.i] = [round3(pt[0]), round3(pt[1])];
      refreshAfterProjectEdit();
    } else if (projDrag.kind === 'blockMove') {
      const dx = pt[0] - projDrag.last[0], dy = pt[1] - projDrag.last[1];
      b.poly = b.poly.map(([x, y]) => [round3(x + dx), round3(y + dy)]);
      projDrag.last = pt;
      refreshAfterProjectEdit();
    }
  });

  canvas.addEventListener('pointerup', ev => {
    if (!projectEditMode) return;
    const click = projDownAt && Math.hypot(ev.clientX - projDownAt[0], ev.clientY - projDownAt[1]) < 5;
    if (projDrag) {
      projDrag = null; controls.enabled = true;
      saveProjectEdits(); refreshAfterProjectEdit(); return;
    }
    if (!click || projSubMode !== 'block') return;
    setPRay(ev);
    const hit = pray.intersectObjects(house.children, false).find(x => x.object.userData?.kind === 'block');
    projSelectedId = hit ? hit.object.userData.id : null;
    delete $p('peDelBlock').dataset.armed;
    drawProjHandles(); renderProjectEditor();
  });

  addEventListener('keydown', ev => {
    if (!projectEditMode || ev.target.closest?.('input,textarea,select')) return;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { undoProjectEdit(); ev.preventDefault(); }
    if (ev.key === 'Escape') setProjectEditMode(false);
  });
})();

loadProjectEdits();
