// Comments anchored to the 3D model.
// --- Comments anchored to the 3D model ---
// In comment mode a click names what it hits (a volume of the current
// variant, a neighbour, or a ground point) and keeps the 3D point in the
// anchor, so the pin follows the model when the camera moves.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const fmtP = p => `${p.x.toFixed(2)},${(-p.z).toFixed(2)},${p.y.toFixed(2)}`;
function pick(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([house, siteGroup, existing], true).filter(h => h.object.visible !== false);
  if (!hits.length) return null;
  const h = hits[0], d = h.object.userData || {}, p = h.point, at = `@${fmtP(p)}`;
  const xy = `x=${p.x.toFixed(1)} m, y=${(-p.z).toFixed(1)} m, z=+${p.y.toFixed(1)} m (repère local du géomètre)`;
  if (d.kind === 'block') {
    const lvl = d.level ? 'étage' : 'rez';
    return {anchor: `variante ${d.variant} · ${d.id} ${at}`, label: `Variante ${d.variant} · ${d.id} (${d.use}, ${lvl})`, detail: xy};
  }
  if (d.kind === 'neighbour') return {anchor: `voisin · ${d.name} ${at}`, label: `Voisin : ${d.name}`, detail: xy};
  const inPlot = inPoly([p.x, -p.z], site.plot);
  return {anchor: `${inPlot ? 'parcelle' : 'terrain'} ${at}`, label: inPlot ? `Parcelle, x=${p.x.toFixed(1)} y=${(-p.z).toFixed(1)}` : 'Terrain autour', detail: xy};
}
function anchorPoint(anchor) {
  const m = /@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/.exec(anchor || '');
  return m ? new THREE.Vector3(+m[1], +m[3], -m[2]) : null;
}
(async () => {
  const comments = window.claude?.use ? await window.claude.use('comments') : null;
  if (!comments || !comments.customAnchors) return;
  let ca = null, on = false, list = [], down = null;
  const place = () => {
    if (!ca) return;
    const r = renderer.domElement.getBoundingClientRect(), map = {};
    for (const t of list) {
      const p = anchorPoint(t.anchor);
      const v = /^variante ([A-Z]) /.exec(t.anchor);
      if (!p || (v && v[1] !== currentKey)) { map[t.id] = null; continue; }
      const q = p.clone().project(camera);
      map[t.id] = q.z > 1 || Math.abs(q.x) > 1 || Math.abs(q.y) > 1 ? null :
        {x: r.left + scrollX + (q.x + 1) / 2 * r.width, y: r.top + scrollY + (1 - q.y) / 2 * r.height};
    }
    ca.placed(map);
  };
  ca = await comments.customAnchors({
    mode(v) { on = v; if (!v) list = []; },
    threads(l) { list = l; place(); },
    reveal(id) {
      const t = list.find(t => t.id === id); if (!t) return;
      const v = /^variante ([A-Z]) /.exec(t.anchor); if (v && v[1] !== currentKey) showVariant(v[1]);
      const p = anchorPoint(t.anchor); if (p) { controls.target.copy(p); controls.update(); }
      place();
    },
  });
  controls.addEventListener('change', place);
  new ResizeObserver(place).observe(stage);
  addEventListener('scroll', place, {passive: true});
  const cvs = renderer.domElement;
  cvs.addEventListener('pointerdown', ev => { down = [ev.clientX, ev.clientY]; });
  cvs.addEventListener('pointerup', ev => {
    if (!on || !down || Math.hypot(ev.clientX - down[0], ev.clientY - down[1]) > 5) return;
    const hit = pick(ev); if (!hit) return;
    ca.compose(hit.anchor, {x: ev.pageX, y: ev.pageY}, {label: hit.label, detail: hit.detail}).catch(() => {});
  });
  document.getElementById('tabs').addEventListener('click', () => setTimeout(place, 0));
})();
