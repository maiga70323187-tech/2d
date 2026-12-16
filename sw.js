/* Pixanim – cache hors connexion */
const CACHE = 'pixanim-v18';
const FILES = ['./', './index.html', './css/app.css', './js/util.js', './js/store.js', './js/brushes.js', './js/color.js', './js/encoders.js', './js/editor.js', './js/vector.js', './js/skel.js', './js/tools.js', './js/timeline.js', './js/ui.js', './js/sculpt.js', './js/export.js', './js/montage-engine.js', './js/montage.js',
  './js/rig-core.js', './js/rig-io.js', './js/rig-char.js', './js/rig.js', './js/rig-ops.js', './js/rig-panels.js', './js/rig-menus.js', './js/rig-auto.js', './js/anim-link.js', './js/char-layer.js', './js/rig-guide.js', './js/app.js', './exemples/personnage-pieces-detachees.svg',
  './fonts/Poppins-Regular.ttf', './fonts/Poppins-Medium.ttf', './fonts/Poppins-SemiBold.ttf', './fonts/Poppins-Bold.ttf', './fonts/PatrickHand-Regular.ttf', './fonts/Caveat.ttf', './fonts/Bangers-Regular.ttf',
  './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
