// "Galerie": photoreal renders of variant V4 (Cycles, tools/render_cycles.py) in a full-screen
// lightbox, one per hero shot of the tour, then the flythrough film. Arrows, keys and swipes.

const GALLERY_KEY = 'V4';
const GALLERY_SHOTS = ['aerien', 'ruelle', 'cour', 'table', 'mer', 'coucher'];
const GALLERY_FILM = {src: `renders/${GALLERY_KEY}_flythrough.mp4`, poster: `renders/${GALLERY_KEY}_aerien.jpg`,
  name: 'Le film', note: 'De la vue aérienne au coucher de soleil sur la baie'};

// Slides: captions are the tour's own names and notes for the gallery's variant.
function gallerySlides() {
  const v = DATA.variants.find(x => x.key === GALLERY_KEY);
  const shots = v ? heroShots(v) : [];
  const slides = GALLERY_SHOTS.map(id => {
    const s = shots.find(x => x.id === id);
    return {id, src: `renders/${GALLERY_KEY}_${id}.jpg`, name: s ? s.name : id, note: s ? s.note : ''};
  });
  const film = RENDERS.includes(GALLERY_FILM.src.split('/').pop());
  return film ? [...slides, {id: 'film', video: true, ...GALLERY_FILM}] : slides;
}

const galleryStyle = document.createElement('style');
galleryStyle.textContent = `
.gal{position:fixed;inset:0;z-index:3000;background:#0d1113;color:#f3f0e8;display:grid;grid-template-rows:auto 1fr auto;
  padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)}
.gal[hidden]{display:none}
.gal-top{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;font-size:.85rem;color:#c9c4b8}
.gal-view{position:relative;min-height:0;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none}
.gal-view img,.gal-view video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}
.gal-view img{-webkit-user-drag:none}
.gal-nav{position:absolute;z-index:1;top:50%;transform:translateY(-50%);width:48px;height:48px;border-radius:50%;border:1px solid rgb(255 255 255 / .35);
  background:rgb(0 0 0 / .35);color:#fff;font-size:1.5rem;line-height:1;cursor:pointer}
.gal-nav:disabled{opacity:.25;cursor:default}
.gal-prev{left:12px}.gal-next{right:12px}
.gal-cap{text-align:center;padding:10px 16px 16px;display:grid;gap:2px}
.gal-cap b{font-size:1.1rem;letter-spacing:-.01em}
.gal-cap span{color:#b8b3a7;font-size:.85rem}
.gal .ctl{background:transparent;color:#f3f0e8;border-color:rgb(255 255 255 / .35)}
.gal button:focus-visible{outline:2px solid #8fb6dc;outline-offset:2px}
body.gal-lock{overflow:hidden}`;
document.head.append(galleryStyle);

const gallery = document.createElement('div');
gallery.className = 'gal'; gallery.hidden = true;
gallery.setAttribute('role', 'dialog'); gallery.setAttribute('aria-modal', 'true');
gallery.setAttribute('aria-label', 'Galerie de rendus');
gallery.innerHTML = '<div class="gal-top"><span id="galCount"></span><span>Rendus photoréalistes · variante ' + GALLERY_KEY + '</span>' +
  '<button class="ctl" id="galClose" type="button">Fermer <kbd>Échap</kbd></button></div>' +
  '<div class="gal-view" id="galView"><button class="gal-nav gal-prev" id="galPrev" type="button" aria-label="Image précédente">‹</button>' +
  '<button class="gal-nav gal-next" id="galNext" type="button" aria-label="Image suivante">›</button></div>' +
  '<div class="gal-cap" aria-live="polite"><b id="galName"></b><span id="galNote"></span></div>';
document.body.append(gallery);

const galleryChip = document.createElement('div');
galleryChip.className = 'chip';
galleryChip.innerHTML = '<button class="ctl tour-go" id="galleryBtn" type="button">🖼 Galerie</button>';
document.getElementById('walkBtn').closest('.chip').after(galleryChip);

let galleryIndex = 0, galleryList = [];
function showSlide(i) {
  galleryIndex = Math.max(0, Math.min(galleryList.length - 1, i));
  const s = galleryList[galleryIndex], view = document.getElementById('galView');
  view.querySelectorAll('img,video').forEach(e => e.remove());
  let media;
  if (s.video) {
    media = document.createElement('video');
    Object.assign(media, {src: s.src, poster: s.poster, controls: true, playsInline: true, preload: 'metadata'});
  } else {
    media = document.createElement('img');
    // Not draggable: a native image drag would cancel the swipe.
    Object.assign(media, {src: s.src, alt: s.name, decoding: 'async', draggable: false});
    // The next still loads ahead of the swipe.
    const n = galleryList[galleryIndex + 1];
    if (n && !n.video) new Image().src = n.src;
  }
  media.className = 'gal-media';
  view.prepend(media);
  document.getElementById('galName').textContent = s.name;
  document.getElementById('galNote').textContent = s.note;
  document.getElementById('galCount').textContent = `${galleryIndex + 1} / ${galleryList.length}`;
  document.getElementById('galPrev').disabled = galleryIndex === 0;
  document.getElementById('galNext').disabled = galleryIndex === galleryList.length - 1;
}
function openGallery(i = 0) {
  if (typeof stopTour === 'function') stopTour();
  if (typeof walkActive === 'function' && walkActive() && document.pointerLockElement) document.exitPointerLock();
  galleryList = gallerySlides();
  gallery.hidden = false; document.body.classList.add('gal-lock');
  showSlide(i);
  document.getElementById('galClose').focus({preventScroll: true});
}
function closeGallery() {
  if (gallery.hidden) return;
  gallery.querySelectorAll('video').forEach(v => v.pause());
  gallery.hidden = true; document.body.classList.remove('gal-lock');
  document.getElementById('galleryBtn').focus({preventScroll: true});
}
document.getElementById('galleryBtn').addEventListener('click', () => openGallery(0));
document.getElementById('galClose').addEventListener('click', closeGallery);
document.getElementById('galPrev').addEventListener('click', () => showSlide(galleryIndex - 1));
document.getElementById('galNext').addEventListener('click', () => showSlide(galleryIndex + 1));
addEventListener('keydown', e => {
  if (gallery.hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeGallery(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); showSlide(galleryIndex + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); showSlide(galleryIndex - 1); }
}, true);
// Horizontal swipe of more than 40 px turns the page; the film's own controls keep their gestures.
let gallerySwipe = null;
const galleryView = document.getElementById('galView');
galleryView.addEventListener('pointerdown', e => {
  if (e.target.tagName !== 'VIDEO' && e.target.tagName !== 'BUTTON') gallerySwipe = {x: e.clientX, y: e.clientY};
});
galleryView.addEventListener('pointerup', e => {
  if (!gallerySwipe) return;
  const dx = e.clientX - gallerySwipe.x, dy = e.clientY - gallerySwipe.y;
  gallerySwipe = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) showSlide(galleryIndex + (dx < 0 ? 1 : -1));
});
galleryView.addEventListener('pointercancel', () => { gallerySwipe = null; });
