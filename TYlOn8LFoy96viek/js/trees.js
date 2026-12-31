// Real trees (data/trees.json, tools/tree_inventory.py), modelled at their surveyed place and
// size. Around the plot they always stand: they are the neighbours'. On the plot the "Arbres
// de la parcelle" choice keeps or clears them in the project; a tree under a volume goes anyway.

const realTrees = {around: new THREE.Group(), plot: new THREE.Group(), key: '', eye: 'null'};
realTrees.around.userData.kind = realTrees.plot.userData.kind = 'tree';
scene.add(realTrees.around, realTrees.plot);

// Template of each kind with its natural crown radius and height, to scale to the survey.
const realTreeKinds = {};
function realTreeTemplate(kind) {
  if (!realTreeKinds[kind]) {
    const g = treeTemplate(TREE_SPECS[kind] || TREE_SPECS.olive);
    g.computeBoundingBox();
    const s = g.boundingBox.getSize(new THREE.Vector3());
    realTreeKinds[kind] = {g, r: Math.max(s.x, s.z) / 2 * .86, h: g.boundingBox.max.y};
  }
  return realTreeKinds[kind];
}
// Tint bringing a kind's foliage to the colour of this tree on the photos (sRGB bytes).
const TREE_GAIN = 4.4, LIGHT_LEAF = 112;
function treeTint(t, leaf) {
  // Bark and dry twigs seen between the leaves redden a photo's mean: foliage is brought back to olive.
  // A crown far redder than green is a bougainvillea in flower.
  // A small crown read against a wall or rock takes some of its pale grey: capped at the lightest leaves.
  const q = t.rgb || photoLeaf(72), bloom = q[0] > q[1] * 1.45, k = bloom ? 1 : Math.min(1, LIGHT_LEAF / q[1]);
  const red = bloom ? q[0] : Math.min(q[0], q[1] * 1.05), blue = bloom ? q[2] : Math.min(q[2], q[1] * .72);
  const c = new THREE.Color(k * red / 255, k * q[1] / 255, k * blue / 255).convertSRGBToLinear();
  return new THREE.Color(...['r', 'g', 'b'].map(k => Math.min(9, TREE_GAIN * c[k] / Math.max(.004, leaf[k]))));
}
// One instanced mesh per kind; trunks sink 0.3 m so they meet sloping ground.
function plantRealTrees(group, list) {
  group.children.forEach(m => m.dispose && m.dispose());
  group.clear();
  const byKind = {};
  list.forEach(t => (byKind[t.kind] = byKind[t.kind] || []).push(t));
  for (const kind in byKind) {
    const tpl = realTreeTemplate(kind), items = byKind[kind];
    const m = new THREE.InstancedMesh(tpl.g, TREE_MATS, items.length);
    // A crown read as narrow in a dense canopy keeps a tree's proportions rather than a column's.
    items.forEach((t, i) => {
      const sr = Math.max(t.r, t.h / 2.8) / tpl.r, sh = (t.h + .3) / tpl.h, ang = (t.x * 7.3 + t.y * 3.1) % (2 * Math.PI);
      m.setMatrixAt(i, vmat(t.x, t.y, t.z - .3, ang, sr, sh, sr));
      m.setColorAt(i, treeTint(t, tpl.g.userData.leaf));
    });
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    m.userData.kind = 'tree';
    group.add(m);
  }
}
// A crown marked over a house belongs to the ground beside it: none grows through a modelled roof.
const houseSolids = Object.values(NEIGHBOURS).flatMap(d => (d.blocks || []).map(b => b.poly));
// Plot crowns read on the photos (`leafy`) dress the plot over those photos only; elsewhere its trees are the surveyed ones.
const treesAround = TREES.filter(t => !t.plot && !houseSolids.some(p => inPoly([t.x, t.y], p)));
plantRealTrees(realTrees.around, treesAround);

// Trees of the bay near the viewer: LEAVES at most stand in leaf within NEAR_BAY metres, in place of their lump.
const NEAR_BAY = SMALL ? 180 : 420, LEAVES = SMALL ? 250 : 1600;
const bayLeaves = (() => {
  const m = new THREE.InstancedMesh(realTreeTemplate('bay').g, TREE_MATS, LEAVES);
  // Allocates the colours before the first frame compiles the material.
  m.setColorAt(0, new THREE.Color()); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; m.userData = {kind: 'tree', at: null}; bay.add(m); return m;
})();
// Called every frame; works only once the viewer has moved by a tenth of the range.
function updateBayTrees() {
  const x = camera.position.x, y = -camera.position.z, z = camera.position.y, at = bayLeaves.userData.at;
  if (at && Math.hypot(x - at[0], y - at[1], z - at[2]) < NEAR_BAY / 10) return;
  bayLeaves.userData.at = [x, y, z];
  const near = bayTrees.map((t, i) => [Math.hypot(t.x - x, t.y - y, t.z - z), i]).filter(q => q[0] < NEAR_BAY).sort((a, b) => a[0] - b[0]).slice(0, LEAVES);
  const tpl = realTreeTemplate('bay'), lumps = bayLumps.instanceMatrix.array; lumps.set(bayLumps.userData.rest);
  near.forEach(([, i], k) => {
    const t = bayTrees[i], sr = t.r / tpl.r, sh = (t.h + .3) / tpl.h;
    bayLeaves.setMatrixAt(k, vmat(t.x, t.y, t.z - .3, (t.x * 7.3 + t.y * 3.1) % (2 * Math.PI), sr, sh, sr)); bayLeaves.setColorAt(k, treeTint(t, tpl.g.userData.leaf));
    lumps.fill(0, 16 * i, 16 * i + 16);
  });
  bayLeaves.count = near.length; bayLeaves.instanceMatrix.needsUpdate = bayLeaves.instanceColor.needsUpdate = bayLumps.instanceMatrix.needsUpdate = true;
}

// Plot trees kept in the project: those whose trunk stands clear of every volume.
function keptPlotTrees(v) {
  return TREES.filter(t => t.plot && !t.leafy && !(v && v.blocks.some(b => nearFootprint(t.x, t.y, b.poly, .8))));
}

const treeChip = document.createElement('div');
treeChip.className = 'chip';
treeChip.innerHTML = '<label for="plotTrees">Arbres de la parcelle</label><select class="ctl" id="plotTrees">' +
  '<option value="keep">Gardés</option><option value="clear">Rasés</option></select>';
document.getElementById('state').closest('.chip').after(treeChip);
document.getElementById('plotTrees').addEventListener('change', () => { realTrees.key = ''; updateRealTrees(); });

// Called every frame; does work only when the variant, state, ground or choice changes.
function updateRealTrees() {
  updateBayTrees();
  const edit = typeof editMode !== 'undefined' && editMode, project = document.getElementById('state').value !== 'now';
  const mode = typeof groundMode === 'function' ? groundMode() : 'sat', keep = document.getElementById('plotTrees').value === 'keep';
  realTrees.around.visible = !edit;
  // As it is, the scan and the drone surface show the plot's own trees; the satellite needs them modelled.
  // The drone photos were taken in leaf, the scan in December: over a drone photo the plot's trees are modelled.
  const leafy = typeof photoState !== 'undefined' && !project && String(photoState.id || '').startsWith('drone_');
  scanSeason(leafy);
  // A video image is taken from under the trees: a rounded crown around its viewpoint would hide everything.
  const frame = photoList.find(p => p.id === photoState.id && p.id.startsWith('frame_')), eye = frame ? photoPose(frame).pos : null;
  if (String(eye) !== realTrees.eye) {
    realTrees.eye = String(eye);
    plantRealTrees(realTrees.around, eye ? treesAround.filter(t => Math.hypot(t.x - eye[0], t.y - eye[1]) > t.r + 1.5) : treesAround);
  }
  const key = [currentKey, project, mode, keep, edit, leafy].join('|');
  if (key === realTrees.key) return;
  realTrees.key = key;
  const v = DATA.variants.find(x => x.key === currentKey);
  const list = edit ? [] : project ? (keep ? keptPlotTrees(v) : []) : leafy || mode === 'sat' ? TREES.filter(t => t.plot && !!t.leafy === leafy) : [];
  plantRealTrees(realTrees.plot, list);
}
