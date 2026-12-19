// Real trees (data/trees.json, tools/tree_inventory.py), modelled at their surveyed place and
// size. Around the plot they always stand: they are the neighbours'. On the plot the "Arbres
// de la parcelle" choice keeps or clears them in the project; a tree under a volume goes anyway.

const realTrees = {around: new THREE.Group(), plot: new THREE.Group(), key: ''};
realTrees.around.userData.kind = realTrees.plot.userData.kind = 'tree';
scene.add(realTrees.around, realTrees.plot);

// Template of each kind with its natural crown radius and height, to scale to the survey.
const realTreeKinds = {};
function realTreeTemplate(kind) {
  if (!realTreeKinds[kind]) {
    const g = treeTemplate(TREE_SPECS[kind] || TREE_SPECS.olive);
    g.computeBoundingBox();
    const s = g.boundingBox.getSize(new THREE.Vector3());
    realTreeKinds[kind] = {g, r: Math.max(s.x, s.z) / 2, h: g.boundingBox.max.y};
  }
  return realTreeKinds[kind];
}
// One instanced mesh per kind; trunks sink 0.3 m so they meet sloping ground.
function plantRealTrees(group, list) {
  group.children.forEach(m => m.dispose && m.dispose());
  group.clear();
  const byKind = {};
  list.forEach(t => (byKind[t.kind] = byKind[t.kind] || []).push(t));
  for (const kind in byKind) {
    const tpl = realTreeTemplate(kind), items = byKind[kind];
    const m = new THREE.InstancedMesh(tpl.g, VM.plant, items.length);
    items.forEach((t, i) => {
      const sr = t.r / tpl.r, sh = (t.h + .3) / tpl.h, ang = (t.x * 7.3 + t.y * 3.1) % (2 * Math.PI);
      m.setMatrixAt(i, vmat(t.x, t.y, t.z - .3, ang, sr, sh, sr));
      m.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    m.userData.kind = 'tree';
    group.add(m);
  }
}
plantRealTrees(realTrees.around, TREES.filter(t => !t.plot));

// Plot trees kept in the project: those whose trunk stands clear of every volume.
function keptPlotTrees(v) {
  return TREES.filter(t => t.plot && !(v && v.blocks.some(b => nearFootprint(t.x, t.y, b.poly, .8))));
}

const treeChip = document.createElement('div');
treeChip.className = 'chip';
treeChip.innerHTML = '<label for="plotTrees">Arbres de la parcelle</label><select class="ctl" id="plotTrees">' +
  '<option value="keep">Gardés</option><option value="clear">Rasés</option></select>';
document.getElementById('state').closest('.chip').after(treeChip);
document.getElementById('plotTrees').addEventListener('change', () => { realTrees.key = ''; updateRealTrees(); });

// Called every frame; does work only when the variant, state, ground or choice changes.
function updateRealTrees() {
  const edit = typeof editMode !== 'undefined' && editMode, project = document.getElementById('state').value !== 'now';
  const mode = typeof groundMode === 'function' ? groundMode() : 'sat', keep = document.getElementById('plotTrees').value === 'keep';
  realTrees.around.visible = !edit;
  // As it is, the scan and the drone surface show the plot's own trees; the satellite needs them modelled.
  const key = [currentKey, project, mode, keep, edit].join('|');
  if (key === realTrees.key) return;
  realTrees.key = key;
  const v = DATA.variants.find(x => x.key === currentKey);
  const list = edit ? [] : project ? (keep ? keptPlotTrees(v) : []) : (mode === 'sat' ? TREES.filter(t => t.plot) : []);
  plantRealTrees(realTrees.plot, list);
}
