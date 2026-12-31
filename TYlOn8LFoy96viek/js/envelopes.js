// Maximum legally authorised building envelopes and realistic residual build-outs
// of surrounding cadastral parcels (data/neighbour_envelopes.json, tools/neighbour_envelopes.py).
// Offers two risk overlays beside "Actuel":
//   - "residual": keeps existing houses untouched, places only remaining coverage (<= 60 %)
//     and FAR (SD <= 1.0, max 400 m2) at >= 2.50 m setback and <= 7.50 m stepped height.
//   - "zone": translucent 100 % parcel ceiling showing every legally buildable spot.

const neighbourEnvelopes = new THREE.Group();
neighbourEnvelopes.visible = false;
neighbourEnvelopes.userData.kind = 'neighbour-envelope';
scene.add(neighbourEnvelopes);

const envBoundsGroup = new THREE.Group();
const envResidualGroup = new THREE.Group();
const envZoneGroup = new THREE.Group();
neighbourEnvelopes.add(envBoundsGroup, envResidualGroup, envZoneGroup);

const ENV_MAT_ZONE = new THREE.MeshLambertMaterial({
  color: 0xd96b43, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide,
});
const ENV_MAT_RESIDUAL = new THREE.MeshLambertMaterial({color: 0xd48567});
const ENV_EDGE_MAT = new THREE.LineBasicMaterial({color: 0x8f2d17, transparent: true, opacity: 0.72});
const ENV_BOUND_MAT = new THREE.LineBasicMaterial({color: 0x38d6f5, transparent: true, opacity: 0.9});

const envZoneMeshes = [];
const envResidualMeshes = [];
const envState = {key: ''};

// Ground altitude for draping cadastral parcel boundaries cleanly over slopes.
function envGroundZ(x, y) {
  if (typeof fillHeight === 'function') {
    const fz = fillHeight(x, y);
    if (fz != null) return fz + (FILL.under || 0);
  }
  return hRaw(x, y);
}

// Subdivide a parcel boundary ring so the cyan cadastral line hugs sloping terrain.
function envBoundaryLine(outline) {
  const pts = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / 2.0));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      pts.push(V(x, y, envGroundZ(x, y) + 0.18));
    }
  }
  if (pts.length) pts.push(pts[0].clone());
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ENV_BOUND_MAT);
}

function addEnvelopeTiers(targetGroup, bucket, parcel, tiers, mat, solid) {
  for (const tier of tiers || []) {
    const h = tier.top - tier.z_base;
    if (!tier.poly || tier.poly.length < 3 || h <= 0.1) continue;
    const g = new THREE.ExtrudeGeometry(shape(tier.poly), {depth: h, bevelEnabled: false});
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.y = tier.z_base;
    m.castShadow = solid;
    m.receiveShadow = solid;
    m.renderOrder = solid ? 0 : 2;
    m.userData = {kind: 'neighbour-envelope', parcelId: parcel.id, top: tier.top};
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), ENV_EDGE_MAT);
    edges.position.y = tier.z_base;
    targetGroup.add(m, edges);
    bucket.push(m);
  }
}

(function buildNeighbourEnvelopes() {
  if (typeof NEIGHBOUR_ENVELOPES === 'undefined' || !NEIGHBOUR_ENVELOPES.parcels) return;
  for (const parcel of NEIGHBOUR_ENVELOPES.parcels) {
    if (parcel.outline && parcel.outline.length >= 3) {
      envBoundsGroup.add(envBoundaryLine(parcel.outline));
    }
    addEnvelopeTiers(envResidualGroup, envResidualMeshes, parcel, parcel.residual_tiers, ENV_MAT_RESIDUAL, true);
    addEnvelopeTiers(envZoneGroup, envZoneMeshes, parcel, parcel.tiers, ENV_MAT_ZONE, false);
  }
})();

const envChip = document.createElement('div');
envChip.className = 'chip';
envChip.innerHTML = '<label for="neighMax">Gabarit voisins</label><select class="ctl" id="neighMax">' +
  '<option value="off">Actuel</option>' +
  '<option value="residual">Droits restants (60 %, existant gardé)</option>' +
  '<option value="zone">Zone max 100 % (translucide)</option></select>';
const envAnchor = document.getElementById('plotTrees') || document.getElementById('state');
if (envAnchor) envAnchor.closest('.chip').after(envChip);

function updateNeighbourEnvelopes() {
  const sel = document.getElementById('neighMax');
  const mode = sel ? sel.value : 'off';
  const edit = typeof editMode !== 'undefined' && editMode;
  const key = mode + '|' + edit;
  if (key === envState.key) return;
  envState.key = key;
  const active = !edit && mode !== 'off';
  neighbourEnvelopes.visible = active;
  if (!active) return;
  envResidualGroup.visible = mode === 'residual';
  envZoneGroup.visible = mode === 'zone';
}

document.getElementById('neighMax').addEventListener('change', () => {
  envState.key = '';
  updateNeighbourEnvelopes();
});
