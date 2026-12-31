// Neighbour shapes kept in the page database.
(async () => {
  for (let i = 0; i < 40 && !window.claude?.use; i++) await new Promise(r => setTimeout(r, 250));
  const db = window.claude?.use ? await window.claude.use('db') : null;
  if (!db) { edStatus('Hors ligne : modifications non enregistrées'); return; }
  dbCol = db.collection('shapes');
  const timer = setTimeout(() => edStatus('Stockage injoignable pour l\'instant'), 10000);
  dbCol.onSnapshot(snap => {
    if (!snap.metadata.fromCache) { clearTimeout(timer); edStatus('Enregistré'); }
    // Rebuild from the full matched set: docChanges() is relative to the
    // previous (possibly cached) snapshot and omits unchanged documents.
    // Shapes being edited locally keep their local state.
    if (snap.empty && snap.metadata.fromCache) return;
    const keep = new Map([...shapes].filter(([id]) => dirty.has(id) || (drag && id === selected)));
    shapes.clear();
    for (const doc of snap.docs) shapes.set(doc.id, keep.get(doc.id) || normShape(doc.data()));
    for (const [id, s] of keep) if (!shapes.has(id)) shapes.set(id, s);
    if (selected && !shapes.has(selected)) selected = null;
    drawNeighbours(); renderEditor();
  }, err => { clearTimeout(timer); dbCol = null; edStatus('Stockage indisponible'); });
})();


