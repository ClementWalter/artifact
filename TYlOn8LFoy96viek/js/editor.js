// Neighbour editor (houses and walls traced on the photo).
// --- Neighbour editor ---
// Shapes live in this page's database (collection "shapes", local metres)
// so edits made here are shared and readable by Claude. Without the
// database the traced set embedded at publish time is shown read-only.
const shapes = new Map();
TRACES.forEach((t, i) => shapes.set(t.id || 'trace' + i, normShape(t)));
function normShape(v) {
  return {type: v.type, name: v.name || '', floors: +v.floors || 2, height: +v.height || 2, onBoundary: !!v.onBoundary,
    finish: v.finish || '', tops: v.tops || null, note: v.note || '', pts: (v.pts || []).map(p => Array.isArray(p) ? p.slice(0, 2) : [p.x, p.y])};
}
const neighbourLime = mat(0xece9df);
const tracedWall = new THREE.MeshBasicMaterial({color: 0xff9f43});
const M_HANDLE = new THREE.MeshBasicMaterial({color: 0xffffff}), M_MID = new THREE.MeshBasicMaterial({color: 0x9cc3dc});
const handleGeo = new THREE.SphereGeometry(0.35, 12, 10), midGeo = new THREE.SphereGeometry(0.22, 10, 8);
const handles = new THREE.Group(); scene.add(handles);
const draftLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({color: 0xffd34d}));
scene.add(draftLine);
let editMode = false, selected = null, draft = null, drag = null, dbCol = null, dirty = new Set(), saveT = null;

function shapeLevels(s) {
  const base = Math.min(...s.pts.map(([x, y]) => hRaw(x, y)));
  // While editing, shapes lie flat on the ground so the trace matches the photo.
  if (editMode) return [base - 0.2, Math.max(...s.pts.map(([x, y]) => hRaw(x, y))) + 0.25];
  return s.type === 'house' ? [base - 0.5, base + 3 * s.floors] : [base - 0.4, base + s.height];
}
const M_FLAT = new THREE.MeshBasicMaterial({color: 0x38d6e8, transparent: true, opacity: .28, depthWrite: false});
const M_FLAT_SEL = new THREE.MeshBasicMaterial({color: 0xffd34d, transparent: true, opacity: .4, depthWrite: false});
// Interior samples ignore duplicate vertices and handle concave roofs at the edge of the survey.
function measuredHouse(poly, coverage) {
  const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const dx = (x1-x0)/12, dy = (y1-y0)/12;
  let total = 0, covered = 0;
  for (let i=0; i<12; i++) for (let j=0; j<12; j++) {
    const x = x0+(i+.5)*dx, y = y0+(j+.5)*dy;
    if (!inPoly([x,y],poly)) continue;
    total++;
    if (coverage(x,y)) covered++;
  }
  return total > 0 && covered*2 >= total;
}
function uncoveredWall(a, b, coverage) {
  if (!coverage) return [[a,b]];
  const n = Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.45), spans = [];
  const point = t => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  let start = null;
  for (let i=0; i<=n; i++) {
    const visible = i<n && !coverage(...point((i+.5)/n));
    if (visible && start === null) start = point(i/n);
    if (!visible && start) { spans.push([start,point(i/n)]); start = null; }
  }
  return spans;
}
// Altitude of the top of a wall that keeps its own (`tops`, one a point) at (x, y).
function wallTopAt(s, x, y) {
  let best = [1e9, 0];
  for (let i = 1; i < s.pts.length; i++) {
    const a = s.pts[i - 1], b = s.pts[i], l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / l2));
    const d = Math.hypot(a[0] + (b[0] - a[0]) * t - x, a[1] + (b[1] - a[1]) * t - y);
    if (d < best[0]) best = [d, s.tops[i - 1] * (1 - t) + s.tops[i] * t];
  }
  return best[1];
}
// Ground at (x, y) as the page draws it: the plot's scan, then the fill once loaded.
function wallGround(x, y) {
  if (typeof scanGroundAt !== 'function') return hRaw(x, y);
  return (inPoly([x, y], site.plot) ? scanGroundAt(x, y) : null) ?? (fillOwns(x, y) ? fillHeight(x, y) : hRaw(x, y));
}
// Ground beside a wall: the lowest within half a metre, so its foot shows no gap on either side.
function wallFoot(x, y) {
  return Math.min(...[[0, 0], [.5, 0], [-.5, 0], [0, .5], [0, -.5]].map(([a, b]) => wallGround(x + a, y + b)));
}
// Wall along the points of a run, following the ground every 0.8 m.
function wallAlong(run, s, userData) {
  const pts = run.slice(1).flatMap((b, i) => {
    const a = run[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .8);
    return Array.from({length: n}, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }).concat([run[run.length - 1]]);
  const ground = pts.map(([x, y]) => wallGround(x, y));
  const level = i => { const near = ground.slice(Math.max(0, i - 2), i + 3); return near.reduce((a, b) => a + b) / near.length; };
  return villageWall(pts, pts.map(([x, y], i) => [wallFoot(x, y) - .4, s.tops ? wallTopAt(s, x, y) : level(i) + s.height]), userData, s.finish || (s.onBoundary ? 'dry' : 'limed'));
}
function shapeMeshes(id, s, coverage) {
  const [z0, z1] = shapeLevels(s), sel = id === selected, out = [];
  if (s.type === 'house' && s.pts.length >= 3) {
    // Outside edit mode a house is a modelled village house (village.js); the drone
    // surface is cut around it, its walls reaching down to the measured ground.
    if (!editMode) {
      const foot = coverage && droneFoot.has(id) ? droneFoot.get(id) - 0.4 : z0;
      out.push(villageHouse(id, s, z0, z1, {kind: 'neighbour', name: s.name, sid: id}, foot)); return out;
    }
    const m = prism(s.pts, z0, z1, editMode ? (sel ? M_FLAT_SEL : M_FLAT) : neighbourLime); m.userData = {kind: 'neighbour', name: s.name, sid: id}; out.push(m);
    if (editMode) {
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(s.pts.map(([x, y]) => V(x, y, z1 + 0.02))),
        new THREE.LineBasicMaterial({color: sel ? 0xffd34d : 0x38d6e8}));
      edge.userData = {sid: id, edge: true}; out.push(edge);
    }
  } else if (s.type === 'wall') {
    if (!editMode) {
      // A measured surface shows the walls it covers, except those on the plot line.
      const hides = s.onBoundary ? null : coverage, spans = s.pts.slice(1).flatMap((b, i) => uncoveredWall(s.pts[i], b, hides));
      const runs = [];
      for (const [a, b] of spans) {
        const last = runs[runs.length - 1], end = last && last[last.length - 1];
        if (end && Math.hypot(end[0] - a[0], end[1] - a[1]) < .01) last.push(b); else runs.push([a, b]);
      }
      runs.forEach(run => out.push(wallAlong(run, s, {kind: 'neighbour', name: s.name, sid: id})));
      return out;
    }
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, ay] = s.pts[i - 1], [bx, by] = s.pts[i], len = Math.hypot(bx - ax, by - ay);
      if (len < 0.05) continue;
      const zb = hRaw((ax + bx) / 2, (ay + by) / 2) - .4, h = .7;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, 0.45), sel ? M_FLAT_SEL : tracedWall);
      m.position.copy(V((ax + bx) / 2, (ay + by) / 2, zb + h / 2)); m.rotation.y = Math.atan2(by - ay, bx - ax);
      m.castShadow = true; m.userData = {kind: 'neighbour', name: s.name, sid: id}; out.push(m);
    }
  }
  return out;
}
function onGroundModeChange(mode) {
  trees.visible = mode === 'sat' && !editMode && document.getElementById('state').value !== 'now';
  drawNeighbours(false);
}
function drawNeighbours(refreshProject = true) {
  neighGroup.children.forEach(c => { c.geometry?.dispose(); if (c.userData.edge) c.material.dispose(); });
  neighGroup.clear();
  const measured = !editMode && typeof groundMode === 'function' && groundMode() !== 'sat';
  if (measured) cutDroneHouses();
  for (const [id, s] of shapes) shapeMeshes(id, s, measured && groundCoverage).forEach(m => neighGroup.add(m));
  updateVillage();
  if (refreshProject && currentKey && !editMode) drawVariant(DATA.variants.find(v => v.key === currentKey));
  drawHandles();
}
function drawHandles() {
  handles.clear();
  const s = editMode && selected && shapes.get(selected);
  if (!s) return;
  const top = shapeLevels(s)[1] + 0.05;
  s.pts.forEach((p, i) => { const h = new THREE.Mesh(handleGeo, M_HANDLE); h.position.copy(V(p[0], p[1], top)); h.userData = {vertex: i}; handles.add(h); });
  const n = s.pts.length, closed = s.type === 'house';
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p = s.pts[i], q = s.pts[(i + 1) % n];
    const h = new THREE.Mesh(midGeo, M_MID); h.position.copy(V((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, top)); h.userData = {mid: i}; handles.add(h);
  }
}
function drawDraft(hover) {
  if (!draft) { draftLine.visible = false; return; }
  const pts = hover ? [...draft.pts, hover] : draft.pts;
  draftLine.geometry.dispose();
  draftLine.geometry = new THREE.BufferGeometry().setFromPoints(pts.map(([x, y]) => V(x, y, hRaw(x, y) + 0.3)));
  draftLine.visible = true;
}

const $e = id => document.getElementById(id);
const edStatus = t => { $e('edStatus').textContent = t; };
function renderEditor() {
  const ul = $e('elist'); ul.replaceChildren();
  const items = [...shapes.entries()].sort((a, b) => (a[1].type > b[1].type ? 1 : a[1].type < b[1].type ? -1 : a[1].name.localeCompare(b[1].name)));
  for (const [id, s] of items) {
    const li = document.createElement('li'), b = document.createElement('button'), sm = document.createElement('small');
    b.type = 'button'; b.setAttribute('aria-current', id === selected);
    b.append(document.createTextNode(s.name || t('unnamed')));
    sm.textContent = s.type === 'house' ? t('floorsShort', s.floors) : t('wallShort', String(s.height).replace('.', ','));
    b.append(sm); b.onclick = () => select(id); li.append(b); ul.append(li);
  }
  const s = selected && shapes.get(selected);
  $e('eform').hidden = !s;
  if (s) {
    if (document.activeElement?.closest?.('#eform') == null) {
      $e('eName').value = s.name; $e('eType').value = s.type; $e('eFloors').value = String(s.floors);
      $e('eHeight').value = String(s.height); $e('eBoundary').checked = s.onBoundary; $e('eNote').value = s.note;
    }
    $e('eFloorsWrap').hidden = s.type !== 'house'; $e('eHeightWrap').hidden = s.type !== 'wall';
    $e('eInfo').textContent = t('points', s.pts.length);
  }
}
function select(id) {
  selected = id; $e('eDel').textContent = t('delete'); delete $e('eDel').dataset.armed;
  drawNeighbours(); renderEditor();
}
function hint() {
  $e('edHint').textContent = draft
    ? (draft.type === 'house' ? t('neighHintHouse') : t('neighHintWall'))
    : t('neighHintIdle');
  $e('finishDraft').hidden = !draft;
}
function save(id) { dirty.add(id); clearTimeout(saveT); saveT = setTimeout(flush, 400); }
async function flush() {
  if (!dbCol) { edStatus('Non enregistré'); return; }
  const ids = [...dirty]; dirty.clear();
  for (const id of ids) {
    const s = shapes.get(id);
    try {
      if (!s) await dbCol.doc(id).delete();
      else await dbCol.doc(id).set({type: s.type, name: s.name, floors: s.floors, height: s.height, onBoundary: s.onBoundary,
        note: s.note, pts: s.pts.map(([x, y]) => ({x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100})), updatedAt: new Date().toISOString()});
      edStatus('Enregistré');
    } catch (e) { edStatus(e?.code === 'invalid_argument' ? 'Lecture seule' : 'Échec de l\'enregistrement'); }
  }
}
['eName', 'eNote'].forEach(k => $e(k).addEventListener('input', () => {
  const s = shapes.get(selected); if (!s) return;
  s[k === 'eName' ? 'name' : 'note'] = $e(k).value; renderEditor(); save(selected);
}));
$e('eType').addEventListener('change', () => { const s = shapes.get(selected); if (!s) return;
  s.type = $e('eType').value; if (s.type === 'house' && s.pts.length < 3) s.type = 'wall'; drawNeighbours(); renderEditor(); save(selected); });
$e('eFloors').addEventListener('change', () => { const s = shapes.get(selected); if (!s) return; s.floors = +$e('eFloors').value; drawNeighbours(); renderEditor(); save(selected); });
$e('eHeight').addEventListener('change', () => { const s = shapes.get(selected); if (!s) return; s.height = +$e('eHeight').value; drawNeighbours(); renderEditor(); save(selected); });
$e('eBoundary').addEventListener('change', () => { const s = shapes.get(selected); if (!s) return; s.onBoundary = $e('eBoundary').checked; save(selected); });
$e('eform').addEventListener('submit', e => e.preventDefault());
$e('eDel').onclick = () => {
  const b = $e('eDel');
  if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = t('confirmDelete'); return; }
  const id = selected; shapes.delete(id); selected = null; save(id); drawNeighbours(); renderEditor();
};
function startDraft(type) { draft = {type, pts: []}; selected = null; drawNeighbours(); renderEditor(); hint(); }
$e('newHouse').onclick = () => startDraft('house');
$e('newWall').onclick = () => startDraft('wall');
$e('finishDraft').onclick = () => finishDraft();
function finishDraft() {
  if (!draft) return;
  const need = draft.type === 'house' ? 3 : 2;
  if (draft.pts.length >= need) {
    const id = 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const n = [...shapes.values()].filter(s => s.type === draft.type).length + 1;
    shapes.set(id, {type: draft.type, name: `${draft.type === 'house' ? 'Maison' : 'Mur'} ${n}`, floors: 2, height: 2, onBoundary: false, note: '', pts: draft.pts});
    save(id); selected = id;
  }
  draft = null; drawDraft(); drawNeighbours(); renderEditor(); hint();
}
$e('editBtn').addEventListener('click', () => {
  if (!editMode && typeof setProjectEditMode === 'function') setProjectEditMode(false);
  editMode = !editMode;
  $e('editBtn').setAttribute('aria-pressed', editMode);
  $e('editor').hidden = !editMode;
  if (!editMode) { draft = null; drawDraft(); }
  // Hide the project and trees while editing so nothing covers the photo,
  // and look straight down.
  const now = document.getElementById('state').value === 'now';
  house.visible = trees.visible = !editMode && !now;
  if (editMode) { const sel = document.getElementById('view'); sel.value = 'top'; sel.dispatchEvent(new Event('change')); }
  if (typeof applyGround === 'function') applyGround();
  if (editMode) neighGroup.visible = true;
  drawNeighbours(); renderEditor(); hint();
});

// Pointer handling for the editor (ignored outside edit mode).
const eray = new THREE.Raycaster(), endc = new THREE.Vector2();
function setRay(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  endc.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  eray.setFromCamera(endc, camera);
}
function groundPoint(ev) {
  setRay(ev);
  const hit = eray.intersectObjects(siteGroup.children, false)[0];
  return hit ? [hit.point.x, -hit.point.z] : null;
}
function planePoint(y) {
  const t = (y - eray.ray.origin.y) / eray.ray.direction.y;
  if (!isFinite(t) || t < 0) return null;
  const p = eray.ray.origin.clone().addScaledVector(eray.ray.direction, t);
  return [p.x, -p.z];
}
const cvs = renderer.domElement;
let lastTap = 0, downAt = null;
cvs.addEventListener('pointerdown', ev => {
  if (!editMode) return;
  downAt = [ev.clientX, ev.clientY];
  setRay(ev);
  if (draft) return;
  const s = selected && shapes.get(selected);
  if (s) {
    const h = eray.intersectObjects(handles.children, false)[0];
    if (h) {
      const d = h.object.userData;
      if (d.mid !== undefined) { const p = s.pts[d.mid], q = s.pts[(d.mid + 1) % s.pts.length]; s.pts.splice(d.mid + 1, 0, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]); drag = {kind: 'vertex', i: d.mid + 1, y: h.object.position.y}; }
      else {
        const now = Date.now();
        if (now - lastTap < 350 && s.pts.length > (s.type === 'house' ? 3 : 2)) { s.pts.splice(d.vertex, 1); save(selected); drawNeighbours(); renderEditor(); lastTap = 0; return; }
        lastTap = now; drag = {kind: 'vertex', i: d.vertex, y: h.object.position.y};
      }
      controls.enabled = false; cvs.setPointerCapture(ev.pointerId); return;
    }
    const body = eray.intersectObjects(neighGroup.children.filter(c => c.isMesh), false)[0];
    if (body && body.object.userData.sid === selected) {
      drag = {kind: 'move', y: body.point.y, last: planePoint(body.point.y)};
      controls.enabled = false; cvs.setPointerCapture(ev.pointerId); return;
    }
  }
});
cvs.addEventListener('pointermove', ev => {
  if (!editMode) return;
  if (draft) { const g = groundPoint(ev); drawDraft(g); return; }
  if (!drag) return;
  setRay(ev);
  const p = planePoint(drag.y); if (!p) return;
  const s = shapes.get(selected); if (!s) return;
  if (drag.kind === 'vertex') s.pts[drag.i] = p;
  else if (drag.last) { const dx = p[0] - drag.last[0], dy = p[1] - drag.last[1]; s.pts = s.pts.map(([x, y]) => [x + dx, y + dy]); drag.last = p; }
  drawNeighbours();
});
cvs.addEventListener('pointerup', ev => {
  if (!editMode) return;
  const click = downAt && Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) < 5;
  if (drag) { save(selected); drag = null; controls.enabled = true; renderEditor(); return; }
  if (!click) return;
  if (draft) {
    const g = groundPoint(ev); if (!g) return;
    if (draft.type === 'house' && draft.pts.length >= 3) {
      const [fx, fy] = draft.pts[0];
      if (Math.hypot(g[0] - fx, g[1] - fy) < 1.0) return finishDraft();
    }
    draft.pts.push(g); drawDraft(); return;
  }
  setRay(ev);
  const hit = eray.intersectObjects(neighGroup.children.filter(c => c.isMesh), false)[0];
  select(hit ? hit.object.userData.sid : null);
});
addEventListener('keydown', ev => {
  if (!editMode || ev.target.closest?.('input,textarea,select')) return;
  if (ev.key === 'Escape') { draft = null; drawDraft(); hint(); }
  if (ev.key === 'Enter' && draft) finishDraft();
  if (ev.key === 'Backspace' && draft) { draft.pts.pop(); drawDraft(); ev.preventDefault(); }
});
drawNeighbours(); hint();


