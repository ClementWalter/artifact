// "Photos": the real drone photos and video frames laid over the 3D, the camera on each photo's
// pose (data/photo_poses.json, tools/photo_poses.py), to compare photo and model from the same
// point of view. A fade or a curtain mixes the two; "Caler" adjusts a pose by hand and keeps it
// in this browser, ready to copy.

const PHOTO_STORE = 'maquette-photo-poses';
const photoState = {active: false, i: 0, mix: 'fade', amount: 50, adjust: false, prevState: null, prevPolar: null, roll: 0, fov: 40};

function photoEdits() {
  try { return JSON.parse(localStorage.getItem(PHOTO_STORE) || '{}'); } catch (e) { return {}; }
}
function photoPose(p) { return {...p, ...(photoEdits()[p.id] || {})}; }

const photoStyle = document.createElement('style');
photoStyle.textContent = `
.ph-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:1}
.ph-img[hidden],.ph-bar[hidden]{display:none}
.ph-cut{position:absolute;top:0;bottom:0;width:0;border-left:2px solid #fff;box-shadow:0 0 0 1px rgb(0 0 0 / .35);z-index:2;pointer-events:none}
.ph-bar{position:absolute;left:10px;right:10px;bottom:10px;z-index:4;display:grid;gap:4px;max-height:60%;overflow:auto;
  background:color-mix(in srgb,var(--panel) 92%,transparent);border:1px solid var(--line);border-radius:10px;padding:6px 8px}
.ph-strip{display:flex;gap:6px;overflow-x:auto;scrollbar-width:thin;padding-bottom:2px}
.ph-strip button{flex:0 0 auto;padding:0;border:2px solid transparent;border-radius:6px;background:none;cursor:pointer;line-height:0}
.ph-strip button[aria-current="true"]{border-color:var(--fg)}
.ph-strip img{height:40px;width:auto;border-radius:4px;display:block}
.ph-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:.82rem}
.ph-cap{flex:1 1 220px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.ph-cap.open{white-space:normal}
.ph-cap b{font-weight:600}.ph-cap span{color:var(--muted)}
.ph-row input[type=range]{width:120px}
.ph-adj{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:.8rem}
.ph-adj[hidden]{display:none}
.photo-mode .hud,.photo-mode .compass{display:none}`;
document.head.append(photoStyle);

const photoImg = document.createElement('img');
photoImg.className = 'ph-img'; photoImg.hidden = true; photoImg.alt = '';
const photoCut = document.createElement('div');
photoCut.className = 'ph-cut'; photoCut.hidden = true;
const photoBar = document.createElement('div');
photoBar.className = 'ph-bar'; photoBar.hidden = true;
photoBar.setAttribute('role', 'region'); photoBar.setAttribute('aria-label', 'Photos du site');
photoBar.innerHTML = '<div class="ph-strip" id="phStrip"></div>' +
  '<div class="ph-row">' +
  '<button class="ctl" id="phPrev" type="button" aria-label="Photo précédente">‹</button>' +
  '<div class="ph-cap" id="phCap" aria-live="polite" title="Cliquer pour lire la légende en entier"><b id="phName"></b> <span id="phNote"></span></div>' +
  '<button class="ctl" id="phNext" type="button" aria-label="Photo suivante">›</button>' +
  '<select class="ctl" id="phMix" aria-label="Mélange"><option value="fade">Fondu</option><option value="wipe">Rideau</option></select>' +
  '<input type="range" id="phAmount" min="0" max="100" value="50" aria-label="Part de la photo">' +
  '<button class="ctl" id="phProject" type="button" aria-pressed="false">Projet</button>' +
  '<button class="ctl" id="phAdjust" type="button" aria-pressed="false">Caler</button>' +
  '<button class="ctl" id="phClose" type="button">Quitter</button></div>' +
  '<div class="ph-adj" id="phAdj" hidden>' +
  '<span>La photo reste fixe : glisser tourne la caméra sur place, clic droit ou Maj + glisser la déplace, la molette avance ; ZQSD et A/E au clavier.</span>' +
  '<label>Focale <input type="range" id="phFov" min="15" max="100" step="0.5"></label>' +
  '<label>Roulis <input type="range" id="phRoll" min="-30" max="30" step="0.25"></label>' +
  '<button class="ctl" id="phReset" type="button">Revenir à la pose</button>' +
  '<button class="ctl" id="phSave" type="button">Garder ce calage</button>' +
  '<button class="ctl" id="phCopy" type="button">Copier les calages</button>' +
  '<span id="phMsg" class="note"></span></div>';
stage.append(photoImg, photoCut, photoBar);

const photosChip = document.createElement('div');
photosChip.className = 'chip';
photosChip.innerHTML = '<button class="ctl tour-go" id="photosBtn" type="button">📷 Photos</button>';
document.getElementById('walkBtn').closest('.chip').after(photosChip);

const photoList = PHOTOS.photos;
document.getElementById('phStrip').innerHTML = photoList.map((p, i) =>
  `<button type="button" data-i="${i}" aria-label="${p.name}"><img src="${p.src}" alt="" loading="lazy"></button>`).join('');

// Vertical field of view of the stage camera so the photo's frame, fitted inside the stage,
// spans the photo's own field of view.
function photoCamFov(fov) {
  const w = stage.clientWidth, h = stage.clientHeight, aspect = (photoImg.naturalWidth / photoImg.naturalHeight) || 16 / 9;
  const frameH = Math.min(h, w / aspect);
  return 2 * Math.atan(Math.tan(fov * Math.PI / 360) * h / frameH) * 180 / Math.PI;
}
function photoTarget(p) {
  return {pos: V(...p.pos), target: V(...p.target), fov: photoCamFov(p.fov)};
}
// Instant pose (tools/photo_poses.py renders through it).
function setPhotoPose(p) {
  flight = null; photoState.roll = p.roll || 0; photoState.fov = p.fov; photoState.id = p.id; photoSun(p);
  const t = photoTarget(p);
  camera.position.copy(t.pos); controls.target.copy(t.target); camera.fov = t.fov; camera.updateProjectionMatrix();
  controls.update(); photoTick();
}
// The orbit controls aim the camera every frame; the photo's roll turns it about its axis after that.
function photoTick() {
  if ((photoState.active || photoState.tool) && photoState.roll) camera.rotateZ(photoState.roll * Math.PI / 180);
}

// Sun of the photo's date and hour while it is compared; the reader's own setting comes back after.
function photoSun(p) {
  const hour = document.getElementById('hour'), season = document.getElementById('season');
  if (p && p.sun) {
    if (!photoState.prevSun) photoState.prevSun = [hour.value, season.value];
    placeSun(p.sun);
  } else if (photoState.prevSun) { [hour.value, season.value] = photoState.prevSun; photoState.prevSun = null; placeSun(); }
}
function photoMixApply() {
  const a = photoState.amount;
  if (photoState.mix === 'fade') {
    photoImg.style.opacity = a / 100; photoImg.style.clipPath = ''; photoCut.hidden = true;
  } else {
    // Curtain: the photo on the left of the cut, the model on the right, inside the photo's frame.
    photoImg.style.opacity = 1;
    const w = stage.clientWidth, h = stage.clientHeight, aspect = (photoImg.naturalWidth / photoImg.naturalHeight) || 16 / 9;
    const fw = Math.min(w, h * aspect), x0 = (w - fw) / 2, x = x0 + fw * a / 100;
    photoImg.style.clipPath = `inset(0 ${w - x}px 0 0)`;
    photoCut.hidden = false; photoCut.style.left = `${x}px`;
  }
}
function showPhoto(i, fly = true) {
  photoState.i = (i + photoList.length) % photoList.length;
  const p = photoPose(photoList[photoState.i]);
  photoState.id = p.id; photoSun(p);
  photoImg.src = p.src; photoImg.alt = p.name;
  document.getElementById('phName').textContent = `${photoState.i + 1}/${photoList.length} · ${p.name}`;
  document.getElementById('phNote').textContent = p.note + (photoEdits()[p.id] ? ' · calage modifié ici' : p.approx ? ' · pose approchée, à caler' : '');
  document.querySelectorAll('#phStrip button').forEach(b => {
    const on = +b.dataset.i === photoState.i;
    b.setAttribute('aria-current', on); if (on) b.scrollIntoView({block: 'nearest', inline: 'nearest'});
  });
  document.getElementById('phFov').value = p.fov; document.getElementById('phRoll').value = p.roll || 0;
  photoState.fov = p.fov;
  if (fly) { photoState.roll = p.roll || 0; flyTo(photoTarget(p), 1.1); }
  photoMixApply();
}
function openPhotos(i = 0) {
  if (typeof stopTour === 'function') stopTour();
  if (typeof walkActive === 'function' && walkActive()) { document.getElementById('view').value = '3d'; exitWalk('3d'); }
  photoState.active = true;
  const st = document.getElementById('state');
  photoState.prevState = st.value; photoState.prevPolar = controls.maxPolarAngle;
  // Photos show the site as it is; ground-level frames look slightly upwards.
  if (st.value !== 'now') { st.value = 'now'; st.dispatchEvent(new Event('change')); }
  controls.maxPolarAngle = Math.PI;
  stage.classList.add('photo-mode'); photoImg.hidden = false; photoBar.hidden = false;
  document.getElementById('phProject').setAttribute('aria-pressed', 'false');
  showPhoto(i);
}
function closePhotos() {
  if (!photoState.active) return;
  photoState.active = false; photoState.roll = 0; photoState.id = null; photoSun(null);
  stage.classList.remove('photo-mode'); photoImg.hidden = true; photoCut.hidden = true; photoBar.hidden = true;
  setPhotoAdjust(false);
  controls.maxPolarAngle = photoState.prevPolar;
  const st = document.getElementById('state');
  if (st.value !== photoState.prevState) { st.value = photoState.prevState; st.dispatchEvent(new Event('change')); }
  flyTo(viewPose(document.getElementById('view').value));
  document.getElementById('photosBtn').focus({preventScroll: true});
}
function setPhotoAdjust(on) {
  photoState.adjust = on;
  // Calibration moves the camera itself; the orbit about the house would fight it.
  controls.enabled = !on;
  document.getElementById('phAdjust').setAttribute('aria-pressed', on);
  document.getElementById('phAdj').hidden = !on;
  document.getElementById('phMsg').textContent = '';
}
// Pose of the current view in local metres, as data/photo_poses.json stores it.
function currentPhotoPose() {
  const r = v => [+v.x.toFixed(3), +(-v.z).toFixed(3), +v.y.toFixed(3)];
  return {pos: r(camera.position), target: r(controls.target), fov: +photoState.fov, roll: +photoState.roll};
}

document.getElementById('photosBtn').addEventListener('click', () => openPhotos(photoState.i));
document.getElementById('phClose').addEventListener('click', closePhotos);
document.getElementById('phPrev').addEventListener('click', () => showPhoto(photoState.i - 1));
document.getElementById('phNext').addEventListener('click', () => showPhoto(photoState.i + 1));
document.getElementById('phStrip').addEventListener('click', e => {
  const b = e.target.closest('button'); if (b) showPhoto(+b.dataset.i);
});
document.getElementById('phCap').addEventListener('click', e => e.currentTarget.classList.toggle('open'));
document.getElementById('phMix').addEventListener('change', e => { photoState.mix = e.target.value; photoMixApply(); });
document.getElementById('phAmount').addEventListener('input', e => { photoState.amount = +e.target.value; photoMixApply(); });
document.getElementById('phProject').addEventListener('click', e => {
  const st = document.getElementById('state'), on = st.value === 'now';
  st.value = on ? 'project' : 'now'; st.dispatchEvent(new Event('change'));
  e.currentTarget.setAttribute('aria-pressed', on);
});
document.getElementById('phAdjust').addEventListener('click', () => setPhotoAdjust(!photoState.adjust));
document.getElementById('phFov').addEventListener('input', e => {
  photoState.fov = +e.target.value; flight = null; camera.fov = photoCamFov(photoState.fov); camera.updateProjectionMatrix();
});
document.getElementById('phRoll').addEventListener('input', e => { photoState.roll = +e.target.value; });
document.getElementById('phReset').addEventListener('click', () => {
  const edits = photoEdits(); delete edits[photoList[photoState.i].id];
  try { localStorage.setItem(PHOTO_STORE, JSON.stringify(edits)); } catch (e) { /* private mode: nothing kept */ }
  showPhoto(photoState.i);
});
document.getElementById('phSave').addEventListener('click', () => {
  const edits = photoEdits(); edits[photoList[photoState.i].id] = currentPhotoPose();
  try { localStorage.setItem(PHOTO_STORE, JSON.stringify(edits)); } catch (e) { /* private mode: nothing kept */ }
  showPhoto(photoState.i, false);
  document.getElementById('phMsg').textContent = 'Calage gardé dans ce navigateur.';
});
document.getElementById('phCopy').addEventListener('click', async () => {
  const edits = photoEdits(), txt = JSON.stringify(Object.keys(edits).length ? edits : {[photoList[photoState.i].id]: currentPhotoPose()});
  const msg = document.getElementById('phMsg');
  try { await navigator.clipboard.writeText(txt); msg.textContent = 'Copié : à envoyer pour mettre à jour les poses.'; }
  catch (e) { msg.textContent = txt; }
});
addEventListener('keydown', e => {
  if (!photoState.active || e.target.matches('input,select,textarea')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closePhotos(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); showPhoto(photoState.i + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); showPhoto(photoState.i - 1); }
  else if (photoState.adjust && PHOTO_KEYS[e.key.toLowerCase()]) {
    e.preventDefault();
    const [f, r, u] = PHOTO_KEYS[e.key.toLowerCase()], step = (e.shiftKey ? 1 : .2) * Math.max(.2, camera.position.distanceTo(controls.target) / 20);
    photoMove(f * step, r * step, u * step, true);
  }
}, true);

// --- Calibration: the camera moves, the photo stays ---
// Keys: forward, right, up (AZERTY Z Q S D, A down, E up).
const PHOTO_KEYS = {z: [1, 0, 0], s: [-1, 0, 0], q: [0, -1, 0], d: [0, 1, 0], e: [0, 0, 1], a: [0, 0, -1]};
// Camera axes in three's frame: forward, screen right and screen up (well defined looking straight down).
function photoAxes() {
  return {f: controls.target.clone().sub(camera.position).normalize(),
    r: new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), u: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)};
}
// Moves the camera and its target together: forward, screen right, and up (the screen's, or the world's).
function photoMove(df, dr, du, worldUp = false) {
  flight = null;
  const {f, r, u} = photoAxes(), d = f.multiplyScalar(df).add(r.multiplyScalar(dr)).add((worldUp ? new THREE.Vector3(0, 1, 0) : u).multiplyScalar(du));
  camera.position.add(d); controls.target.add(d); controls.update();
}
// Turns the camera in place towards the ray through the screen offset (dx, dy), in tangent units,
// so the point under the cursor stays under it while dragging.
function photoTurn(dx, dy) {
  flight = null;
  const dist = camera.position.distanceTo(controls.target), {f, r, u} = photoAxes();
  const dir = f.add(r.multiplyScalar(dx)).add(u.multiplyScalar(dy)).normalize();
  if (Math.abs(dir.y) > .999) return;
  controls.target.copy(camera.position).addScaledVector(dir, dist); controls.update();
}
let photoDrag = null;
const photoCanvas = renderer.domElement;
photoCanvas.addEventListener('pointerdown', e => {
  if (!photoState.adjust) return;
  photoDrag = {x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, id: e.pointerId};
  photoCanvas.setPointerCapture(e.pointerId); e.preventDefault();
});
photoCanvas.addEventListener('pointermove', e => {
  if (!photoDrag || e.pointerId !== photoDrag.id) return;
  const dx = e.clientX - photoDrag.x, dy = e.clientY - photoDrag.y, h = stage.clientHeight;
  photoDrag.x = e.clientX; photoDrag.y = e.clientY;
  // One pixel of drag is one pixel of the view: the 3D follows the cursor.
  const perPx = 2 * Math.tan(camera.fov * Math.PI / 360) / h;
  if (photoDrag.pan) {
    const k = perPx * camera.position.distanceTo(controls.target);
    photoMove(0, -dx * k, dy * k);
  } else photoTurn(-dx * perPx, dy * perPx);
});
const photoDragEnd = () => { photoDrag = null; };
photoCanvas.addEventListener('pointerup', photoDragEnd);
photoCanvas.addEventListener('pointercancel', photoDragEnd);
photoCanvas.addEventListener('contextmenu', e => { if (photoState.adjust) e.preventDefault(); });
photoCanvas.addEventListener('wheel', e => {
  if (!photoState.adjust) return;
  e.preventDefault();
  photoMove(-e.deltaY * .002 * Math.max(2, camera.position.distanceTo(controls.target)), 0, 0);
}, {passive: false});
// The frame of the photo follows the stage size.
new ResizeObserver(() => {
  if (!photoState.active) return;
  if (!flight) { camera.fov = photoCamFov(photoState.fov); camera.updateProjectionMatrix(); }
  photoMixApply();
}).observe(stage);
photoImg.addEventListener('load', () => { if (photoState.active) photoMixApply(); });
