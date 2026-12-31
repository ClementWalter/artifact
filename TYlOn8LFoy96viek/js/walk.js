// Walk in local metres, seen from behind the walker or through their eyes (avatar.js): keyboard and pointer-lock look on desktop, a virtual
// joystick and drag-to-look on touch screens; floors and collisions come from walkmodel.js.
const walkCanvas = renderer.domElement;
const walkTools = document.getElementById('walkTools');
const walkStickEl = document.getElementById('walkStick');
const walkKeys = new Set();
const walkDirections = {
  w:'forward', z:'forward', ArrowUp:'forward', s:'back', ArrowDown:'back',
  q:'left', a:'left', ArrowLeft:'left', d:'right', ArrowRight:'right'
};
// Walking pace (m/s), running factor, velocity response (1/s), look sensitivity (rad/px).
const WALK = {speed: 1.6, run: 2, swim: .62, accel: 9, look: .0024, pitch: 85 * Math.PI / 180, jump: 3.1, gravity: 9.8, fov: 75};
let walker = null, lookPointer = null, previousView = '3d', walkStick = null, walkMadeFull = false;
let walkBob = !matchMedia('(prefers-reduced-motion: reduce)').matches, walkUnlockedAt = 0;
function walkActive() { return walker !== null; }

function gridHeight(grid,x,y) {
  const gx = (x-grid.x0)/grid.res-.5, gy = (y-grid.y0)/grid.res-.5;
  const i = Math.floor(gx), j = Math.floor(gy);
  let value = 0, weight = 0;
  for (let dy=0; dy<=1; dy++) for (let dx=0; dx<=1; dx++) {
    const ix = i+dx, iy = j+dy;
    if (ix<0 || iy<0 || ix>=grid.nx || iy>=grid.ny) continue;
    const h = grid.h[iy*grid.nx+ix];
    if (!Number.isFinite(h)) continue;
    const w = (1-Math.abs(gx-ix))*(1-Math.abs(gy-iy));
    value += w*h; weight += w;
  }
  return weight > 0 ? value/weight : null;
}
function walkGround(x,y) {
  if (inPoly([x,y],site.plot)) {
    const measured = gridHeight(SCAN_GROUND,x,y);
    if (measured !== null) return measured;
  }
  const jetty = jettyTop(x,y);
  if (jetty !== null) return jetty;
  const depth = waterDepth(x,y);
  if (depth > 0) return WATER-Math.min(depth,SWIM_DEPTH);
  const lane = laneMesh.visible ? laneHeight(x,y) : null, fill = fillOwns(x,y) ? fillHeight(x,y) : null;
  return lane ?? fill ?? hRaw(x,y);
}

// Plan direction of a move: yaw 0 faces north, positive yaw turns east.
function walkHeading(yaw, forward, side) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return [forward*sin + side*cos, forward*cos - side*sin];
}
// Head turn from a pointer movement in pixels; the pitch stops short of straight up or down.
function walkLook(yaw, pitch, dx, dy, scale = WALK.look) {
  return [yaw + dx*scale, Math.max(-WALK.pitch, Math.min(WALK.pitch, pitch - dy*scale))];
}
function walkVariant() { return house.visible ? DATA.variants.find(item => item.key === currentKey) : null; }
function positionWalkCamera() {
  const {x,y,yaw,pitch} = walker;
  if (!followAvatar(walker.dt || 0)) camera.position.copy(V(x,y,walker.eye+eyeHeight+walker.jump+walker.bobZ));
  camera.rotation.order = 'YXZ';
  camera.rotation.set(pitch,-yaw,0);
  camera.updateMatrixWorld();
  controls.dispatchEvent({type:'change'});
}
// Puts the walker at a floor point, the camera following at once.
function placeWalker(p) {
  Object.assign(walker,{x:p.x,y:p.y,z:p.z,eye:p.z,yaw:p.yaw,pitch:p.pitch,vx:0,vy:0,jump:0,vz:0,bob:0,bobZ:0,turn:null,swimming:waterDepth(p.x,p.y) >= SWIM_DEPTH});
  avatar.yaw = p.yaw; avatar.dist = 9; avatar.swim = Number(walker.swimming);
  positionWalkCamera();
}
function resetWalkPosition() {
  const v = walkVariant(), [x,y] = walkStart(v);
  placeWalker({x,y,z:walkGround(x,y),yaw:Math.atan2(CX-x,CY-y),pitch:.16});
}
function fillWalkPicker(v) {
  const select = document.getElementById('walkGoto');
  select.length = 1;
  for (const [key,place] of Object.entries(SHORE_PLACES)) select.append(new Option(place.label,key));
  if (v) for (const t of walkTargets(v)) select.append(new Option(t.label, t.key));
}
// Picker action: inside the chosen room or on the chosen terrace, facing the view.
function walkGo(target) {
  const v = walkVariant(), p = SHORE_PLACES[target] ? shorePlacement(target) : v && walkPlacement(v, target);
  if (!p) return false;
  placeWalker(p);
  return true;
}
// Turns the head towards the bay over a short glide.
function lookAtSea() {
  if (!walker) return;
  const target = Math.atan2(SEA[0],SEA[1]);
  const delta = Math.atan2(Math.sin(target-walker.yaw),Math.cos(target-walker.yaw));
  walker.turn = {t:0, yaw0:walker.yaw, yaw1:walker.yaw+delta, pitch0:walker.pitch, pitch1:-.06};
}
function resetWalkInputs() {
  walkKeys.clear(); walkStick = null; walkStickEl.firstElementChild.style.transform = '';
  if (lookPointer && walkCanvas.hasPointerCapture(lookPointer.id)) walkCanvas.releasePointerCapture(lookPointer.id);
  lookPointer = null;
}
function enterWalk() {
  if (walkActive()) return;
  if (editMode) document.getElementById('editBtn').click();
  controls.enabled = false;
  walker = {layout: walkVariant()?.key || 'now'};
  // Touch screens walk in full screen; desktops keep the page around the stage.
  if (matchMedia('(pointer:coarse)').matches && !stage.classList.contains('full')) {
    if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
    setFull(true); walkMadeFull = true;
  }
  stage.classList.add('walking'); walkTools.hidden = false;
  walkCanvas.tabIndex = 0; walkCanvas.focus({preventScroll:true});
  camera.fov = WALK_VIEWS[walkView].fov; camera.near = .05; camera.updateProjectionMatrix();
  fillWalkPicker(walkVariant()); resetWalkPosition();
}
function exitWalk(nextView) {
  previousView = nextView;
  if (!walkActive()) return;
  resetWalkInputs(); walker = null; avatar.root.visible = false; treeClear.value = 0; ripples.forEach(o => { o.visible = false; });
  if (document.pointerLockElement === walkCanvas) document.exitPointerLock();
  stage.classList.remove('walking'); walkTools.hidden = true;
  if (walkMadeFull) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setFull(false); walkMadeFull = false;
  }
  walkCanvas.removeAttribute('tabindex');
  camera.rotation.order = 'XYZ'; camera.near = .1; camera.updateProjectionMatrix();
  controls.enabled = true;
}
function leaveWalk() {
  const select = document.getElementById('view');
  select.value = previousView; select.dispatchEvent(new Event('change'));
  select.focus({preventScroll:true});
}
// Desired move from the keys and the joystick: [forward, side], each in [-1, 1].
function walkInput() {
  const active = new Set(Array.from(walkKeys,k => walkDirections[k]));
  let forward = Number(active.has('forward')) - Number(active.has('back'));
  let side = Number(active.has('right')) - Number(active.has('left'));
  const length = Math.hypot(forward,side);
  if (length > 1) { forward /= length; side /= length; }
  if (walkStick) { forward += walkStick.forward; side += walkStick.side; }
  return [Math.max(-1,Math.min(1,forward)), Math.max(-1,Math.min(1,side))];
}
function updateWalk(dt) {
  if (!walker) return;
  const v = walkVariant(), layout = v?.key || 'now';
  if (walker.layout !== layout) {
    walker.layout = layout; fillWalkPicker(v);
    if (walkSurface(walker.x,walker.y,walker.z,v) === null || walker.z-walkGround(walker.x,walker.y) > .7) resetWalkPosition();
  }
  dt = walker.dt = Math.min(dt,.1);
  if (walker.turn) {
    const turn = walker.turn; turn.t = Math.min(1,turn.t+dt/.7);
    const e = turn.t*turn.t*(3-2*turn.t);
    walker.yaw = turn.yaw0+(turn.yaw1-turn.yaw0)*e; walker.pitch = turn.pitch0+(turn.pitch1-turn.pitch0)*e;
    if (turn.t >= 1) walker.turn = null;
  }
  const [forward,side] = walkInput(), running = walkKeys.has('Shift') ? WALK.run : 1;
  // Afloat above chest depth, on foot again a little nearer the beach.
  const depth = waterDepth(walker.x,walker.y), afloat = depth > (walker.swimming ? SWIM_DEPTH-.25 : SWIM_DEPTH-.05);
  if (afloat && !walker.swimming) ripple(walker.x,walker.y,2.6);
  walker.swimming = afloat && jettyTop(walker.x,walker.y) === null;
  const pace = WALK.speed*(walker.swimming ? WALK.swim : 1-.45*Math.min(1,Math.max(0,depth)/SWIM_DEPTH));
  const [hx,hy] = walkHeading(walker.yaw,forward,side), k = 1-Math.exp(-WALK.accel*dt);
  walker.vx += (hx*pace*running-walker.vx)*k; walker.vy += (hy*pace*running-walker.vy)*k;
  if (Math.hypot(walker.vx,walker.vy) < .01 && !forward && !side) walker.vx = walker.vy = 0;
  // Axis sliding lets a diagonal move follow a wall.
  let moved = 0;
  for (const axis of ['x','y']) {
    const step = (axis === 'x' ? walker.vx : walker.vy)*dt;
    if (!step) continue;
    const x = walker.x+(axis === 'x' ? step : 0), y = walker.y+(axis === 'y' ? step : 0);
    const z = walkSurface(x,y,walker.z,v);
    if (z === null) { if (axis === 'x') walker.vx = 0; else walker.vy = 0; continue; }
    Object.assign(walker,{x,y,z}); moved += Math.abs(step);
  }
  // Jump within the room's height, then fall back onto the floor.
  if (walker.vz || walker.jump) {
    walker.vz -= WALK.gravity*dt; walker.jump += walker.vz*dt;
    const room = walkCeiling(v,walker.x,walker.y,walker.z)-walker.z-eyeHeight-.15;
    if (walker.jump > room) { walker.jump = room; walker.vz = Math.min(0,walker.vz); }
    if (walker.jump <= 0) walker.jump = walker.vz = 0;
  }
  // The eye glides over steps; a teleport-sized change snaps.
  const gap = walker.z-walker.eye;
  walker.eye = Math.abs(gap) > 1.2 ? walker.z : walker.eye+gap*(1-Math.exp(-14*dt));
  walker.bob += moved*Math.PI/.7;
  const sway = walkBob && moved > 0 && !walker.jump ? .022*Math.abs(Math.sin(walker.bob))-.011 : 0;
  walker.bobZ += (sway-walker.bobZ)*(1-Math.exp(-12*dt));
  positionWalkCamera();
  walkMapTick();
}
function walkKey(ev) { return ev.key.length === 1 ? ev.key.toLowerCase() : ev.key; }
addEventListener('keydown',ev => {
  if (!walker || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  if (ev.key === 'Escape') {
    // The Escape that releases the pointer lock must not also leave the walk.
    if (document.pointerLockElement === walkCanvas || performance.now()-walkUnlockedAt < 300) return;
    leaveWalk(); return;
  }
  if (ev.target.closest?.('input,select,textarea,[contenteditable="true"]')) return;
  const key = walkKey(ev);
  if (key === 'Shift') walkKeys.add('Shift');
  if (key === ' ') { if (!walker.jump && !walker.vz && !walker.swimming) walker.vz = WALK.jump; ev.preventDefault(); }
  if (Object.hasOwn(walkDirections,key)) { walkKeys.add(key); ev.preventDefault(); }
});
addEventListener('keyup',ev => walkKeys.delete(walkKey(ev)));
addEventListener('blur',resetWalkInputs);
document.addEventListener('visibilitychange',() => { if (document.hidden) resetWalkInputs(); });
document.addEventListener('pointerlockchange',() => { if (!document.pointerLockElement) walkUnlockedAt = performance.now(); });
// Mouse: pointer lock after a plain click, drag-to-look otherwise and on touch screens.
document.addEventListener('mousemove',ev => {
  if (!walker || document.pointerLockElement !== walkCanvas) return;
  [walker.yaw,walker.pitch] = walkLook(walker.yaw,walker.pitch,ev.movementX,ev.movementY);
  walker.turn = null;
});
walkCanvas.addEventListener('pointerdown',ev => {
  if (!walker || lookPointer || ev.button !== 0 || document.pointerLockElement === walkCanvas) return;
  walkCanvas.focus({preventScroll:true});
  lookPointer = {id:ev.pointerId,x:ev.clientX,y:ev.clientY,travel:0,type:ev.pointerType};
  walkCanvas.setPointerCapture(ev.pointerId);
});
walkCanvas.addEventListener('pointermove',ev => {
  if (!walker || ev.pointerId !== lookPointer?.id) return;
  const dx = ev.clientX-lookPointer.x, dy = ev.clientY-lookPointer.y;
  [walker.yaw,walker.pitch] = walkLook(walker.yaw,walker.pitch,dx,dy,lookPointer.type === 'mouse' ? .004 : .006);
  lookPointer.travel += Math.abs(dx)+Math.abs(dy); lookPointer.x = ev.clientX; lookPointer.y = ev.clientY;
  walker.turn = null; positionWalkCamera();
});
walkCanvas.addEventListener('pointerup',ev => {
  if (!walker || ev.pointerId !== lookPointer?.id) return;
  if (lookPointer.type === 'mouse' && lookPointer.travel < 4 && walkCanvas.requestPointerLock) {
    try { walkCanvas.requestPointerLock()?.catch?.(() => {}); } catch (e) { /* refused: drag-to-look stays */ }
  }
});
walkCanvas.addEventListener('lostpointercapture',ev => { if (ev.pointerId === lookPointer?.id) lookPointer = null; });
// Virtual joystick: the knob offset from the centre sets the walking direction and pace.
function stickMove(ev) {
  const r = walkStickEl.getBoundingClientRect(), reach = r.width*.36;
  let dx = ev.clientX-(r.left+r.width/2), dy = ev.clientY-(r.top+r.height/2);
  const length = Math.hypot(dx,dy);
  if (length > reach) { dx *= reach/length; dy *= reach/length; }
  walkStick = {id:ev.pointerId, forward:-dy/reach, side:dx/reach};
  walkStickEl.firstElementChild.style.transform = `translate(${dx}px,${dy}px)`;
}
walkStickEl.addEventListener('pointerdown',ev => {
  ev.preventDefault(); walkStickEl.setPointerCapture(ev.pointerId); stickMove(ev);
});
walkStickEl.addEventListener('pointermove',ev => { if (ev.pointerId === walkStick?.id) stickMove(ev); });
walkStickEl.addEventListener('lostpointercapture',ev => {
  if (ev.pointerId !== walkStick?.id) return;
  walkStick = null; walkStickEl.firstElementChild.style.transform = '';
});
document.getElementById('leaveWalk').addEventListener('click',leaveWalk);
document.getElementById('walkView').addEventListener('click',() => { lookAtSea(); walkCanvas.focus({preventScroll:true}); });
document.getElementById('walkBob').addEventListener('click',ev => {
  walkBob = !walkBob; ev.currentTarget.setAttribute('aria-pressed',walkBob);
});
document.getElementById('walkBob').setAttribute('aria-pressed',walkBob);
document.getElementById('walkGoto').addEventListener('change',ev => {
  if (ev.target.value) walkGo(ev.target.value);
  ev.target.value = ''; walkCanvas.focus({preventScroll:true});
});
