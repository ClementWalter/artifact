// Boot: size the canvas, apply theme and sun, show the first variant, render loop.
new ResizeObserver(resize).observe(stage);
// The sky dome is the background; the page theme only colours the panels.
function applyTheme() {}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
new MutationObserver(applyTheme).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
applyTheme(); resize(); placeSun(); populateVariantPicker(); showVariant(start); applyLanguage();
// In the walk view walk.js moves the camera (updateWalk), otherwise the orbit controls do.
let lastT = performance.now();
(function loop(t) {
  const dt = Math.min(0.1, ((t || performance.now()) - lastT) / 1000); lastT = t || performance.now();
  if (typeof updateTour === 'function') updateTour(dt);
  if (typeof walkActive === 'function' && walkActive()) updateWalk(dt); else { updateFlight(dt); controls.update(); if (typeof photoTick === 'function') photoTick(); }
  if (typeof updateRealTrees === 'function') updateRealTrees();
  if (typeof updateNeighbourEnvelopes === 'function') updateNeighbourEnvelopes();
  animateScene(dt);
  renderFrame(); requestAnimationFrame(loop);
})();
