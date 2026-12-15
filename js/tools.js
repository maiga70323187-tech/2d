/* Pixanim – guides (règles), texte, import d'image / vidéo, calques, son */
'use strict';
(function (PA) {
  const { $, clamp, uid, makeCanvas, toast } = PA;
  const E = PA.E;

  /* ======================= Guides ======================= */
  const G = {
    create(type) {
      const P = E.proj, cx = P.w / 2, cy = P.h / 2, m = Math.min(P.w, P.h);
      if (type === 'line') return { type, a: { x: cx - m * 0.35, y: cy }, b: { x: cx + m * 0.35, y: cy } };
      if (type === 'circle') return { type, c: { x: cx, y: cy }, r: m * 0.3 };
      if (type === 'rect') return { type, c: { x: cx, y: cy }, w: m * 0.5, h: m * 0.4, rot: 0 };
      return { type: 'mirror', c: { x: cx, y: cy }, ang: Math.PI / 2 };
    },
    handles(g) {
      if (g.type === 'line') return [{ id: 'a', ...g.a }, { id: 'b', ...g.b }, { id: 'm', x: (g.a.x + g.b.x) / 2, y: (g.a.y + g.b.y) / 2 }];
      if (g.type === 'circle') return [{ id: 'c', ...g.c }, { id: 'e', x: g.c.x + g.r, y: g.c.y }, { id: 'e2', x: g.c.x, y: g.c.y - g.r }];
      if (g.type === 'rect') { const cs = Math.cos(g.rot), sn = Math.sin(g.rot), P = (lx, ly) => ({ x: g.c.x + lx * cs - ly * sn, y: g.c.y + lx * sn + ly * cs }); return [{ id: 'c', ...g.c }, { id: 'k', ...P(g.w / 2, g.h / 2) }, { id: 'r', ...P(0, -g.h / 2 - Math.min(g.w, g.h) * 0.25) }]; }
      const L = Math.min(E.proj.w, E.proj.h) * 0.42, u = { x: Math.cos(g.ang), y: Math.sin(g.ang) };
      return [{ id: 'c', ...g.c }, { id: 'e', x: g.c.x + u.x * L, y: g.c.y + u.y * L }, { id: 'e2', x: g.c.x - u.x * L, y: g.c.y - u.y * L }];
    },
    drag(g, id, d) {
      if (g.type === 'line') { if (id === 'm') { const mx = (g.a.x + g.b.x) / 2, my = (g.a.y + g.b.y) / 2, dx = d.x - mx, dy = d.y - my; g.a.x += dx; g.a.y += dy; g.b.x += dx; g.b.y += dy; } else g[id] = { x: d.x, y: d.y }; return; }
      if (g.type === 'circle') { if (id === 'c') g.c = { x: d.x, y: d.y }; else g.r = Math.max(4, Math.hypot(d.x - g.c.x, d.y - g.c.y)); return; }
      if (g.type === 'rect') {
        if (id === 'c') g.c = { x: d.x, y: d.y };
        else if (id === 'r') g.rot = Math.atan2(d.y - g.c.y, d.x - g.c.x) + Math.PI / 2;
        else { const cs = Math.cos(-g.rot), sn = Math.sin(-g.rot), dx = d.x - g.c.x, dy = d.y - g.c.y; g.w = Math.max(8, Math.abs(dx * cs - dy * sn) * 2); g.h = Math.max(8, Math.abs(dx * sn + dy * cs) * 2); }
        return;
      }
      if (id === 'c') g.c = { x: d.x, y: d.y };
      else { let a = Math.atan2(d.y - g.c.y, d.x - g.c.x); if (id === 'e2') a += Math.PI; const deg = a * 180 / Math.PI, sd = Math.round(deg / 45) * 45; if (Math.abs(deg - sd) < 3) a = sd * Math.PI / 180; g.ang = a; }
    },
    path(g, f) {
      const BIG = (E.proj.w + E.proj.h) * 2;
      if (g.type === 'line') { const dx = g.b.x - g.a.x, dy = g.b.y - g.a.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l; f(g.a.x - ux * BIG, g.a.y - uy * BIG, true); f(g.b.x + ux * BIG, g.b.y + uy * BIG); return; }
      if (g.type === 'circle') { for (let i = 0; i <= 72; i++) { const a = i / 72 * Math.PI * 2; f(g.c.x + Math.cos(a) * g.r, g.c.y + Math.sin(a) * g.r, i === 0); } return; }
      if (g.type === 'rect') { const cs = Math.cos(g.rot), sn = Math.sin(g.rot); [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([a, b], i) => { const lx = a * g.w / 2, ly = b * g.h / 2; f(g.c.x + lx * cs - ly * sn, g.c.y + lx * sn + ly * cs, i === 0); }); return; }
      const ux = Math.cos(g.ang), uy = Math.sin(g.ang); f(g.c.x - ux * BIG, g.c.y - uy * BIG, true); f(g.c.x + ux * BIG, g.c.y + uy * BIG);
    },
    snap(g, x, y) {
      if (g.type === 'line') { const dx = g.b.x - g.a.x, dy = g.b.y - g.a.y, l2 = dx * dx + dy * dy || 1, t = ((x - g.a.x) * dx + (y - g.a.y) * dy) / l2; return { x: g.a.x + dx * t, y: g.a.y + dy * t }; }
      if (g.type === 'circle') { const dx = x - g.c.x, dy = y - g.c.y, l = Math.hypot(dx, dy) || 1; return { x: g.c.x + dx / l * g.r, y: g.c.y + dy / l * g.r }; }
      if (g.type === 'rect') {
        const cs = Math.cos(-g.rot), sn = Math.sin(-g.rot), dx = x - g.c.x, dy = y - g.c.y; let lx = dx * cs - dy * sn, ly = dx * sn + dy * cs;
        const hw = g.w / 2, hh = g.h / 2;
        if (Math.abs(lx) < hw && Math.abs(ly) < hh) { if (hw - Math.abs(lx) < hh - Math.abs(ly)) lx = Math.sign(lx || 1) * hw; else ly = Math.sign(ly || 1) * hh; }
        else { lx = clamp(lx, -hw, hw); ly = clamp(ly, -hh, hh); }
        const c2 = Math.cos(g.rot), s2 = Math.sin(g.rot); return { x: g.c.x + lx * c2 - ly * s2, y: g.c.y + lx * s2 + ly * c2 };
      }
      return { x, y };
    },
    dist(g, p) { const s = G.snap(g, p.x, p.y); return Math.hypot(s.x - p.x, s.y - p.y); },
    snapFn(g) { return (x, y) => G.snap(g, x, y); },
    mirrorFn(g) {
      const ux = Math.cos(g.ang), uy = Math.sin(g.ang);
      return (x, y, angle) => { const dx = x - g.c.x, dy = y - g.c.y, d = dx * ux + dy * uy; return { x: g.c.x + 2 * d * ux - dx, y: g.c.y + 2 * d * uy - dy, angle: 2 * g.ang - angle }; };
    },
    info(g) {
      const deg = a => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360) + '°';
      if (g.type === 'line') return deg(Math.atan2(g.b.y - g.a.y, g.b.x - g.a.x));
      if (g.type === 'circle') return 'r:' + Math.round(g.r);
      if (g.type === 'rect') return `w:${Math.round(g.w)} h:${Math.round(g.h)} ${deg(g.rot)}`;
      return deg(g.ang);
    }
  };
  PA.Guides = G;

  /* ======================= Texte ======================= */
  const FONTS = [
    ['Patrick Hand', 'Manuscrite'], ['Poppins', 'Poppins'], ['Bangers', 'Bande dessinée'], ['Caveat', 'Plume'],
    ['Georgia', 'Classique'], ['Courier New', 'Machine à écrire'], ['Arial Black', 'Affiche']
  ];
  async function renderText(F) {
    const font = `${F.size}px "${F.font}"`;
    try { await document.fonts.load(font, F.text); } catch (e) { }
    const m = makeCanvas(4, 4).getContext('2d'); m.font = font;
    const lines = F.text.split('\n'), lh = F.size * 1.2, pad = Math.ceil(F.size * 0.25);
    const w = Math.ceil(Math.max(...lines.map(l => m.measureText(l).width), F.size * 0.5)) + pad * 2, h = Math.ceil(lines.length * lh) + pad * 2;
    const cv = makeCanvas(w, h), c = cv.getContext('2d');
    c.font = font; c.fillStyle = F.color; c.textBaseline = 'middle'; c.textAlign = 'center';
    lines.forEach((l, i) => c.fillText(l, w / 2, pad + lh * (i + 0.5)));
    F.cv = cv; F.w = w; F.h = h;
  }
  const Tools = {
    FONTS,
    async newText(d) {
      const t = await PA.promptBox('Tapez ce que vous voulez insérer', '', 'Votre texte', true);
      if (!t || !t.trim()) return;
      const o = E.opts.text, F = { kind: 'text', text: t, font: o.font, size: o.size, color: E.color, cx: d.x, cy: d.y };
      await renderText(F); E.setFloating(F);
    },
    async editText() {
      const F = E.floating; if (!F || F.kind !== 'text') return;
      const t = await PA.promptBox('Modifier le texte', F.text, '', true); if (t === null || !t.trim()) return;
      F.text = t; await renderText(F); E.redraw();
    },
    async setText(prop, v) {
      const F = E.floating;
      if (prop === 'font' || prop === 'size') E.opts.text[prop] = v;
      if (F && F.kind === 'text') { F[prop] = v; await renderText(F); E.redraw(); }
      E.savePrefs();
    },
    /* ---------- Image ---------- */
    async addImage(capture) {
      const f = await PA.pickFile('image/*', capture ? 'environment' : null); if (!f) return;
      let img; try { img = await PA.loadImage(await PA.readAsDataURL(f)); } catch (e) { return toast('Image illisible'); }
      await E.commitFloating(); await E.ensureFrame(E.curFrame().id);
      const P = E.proj, s = Math.min(1, P.w * 0.8 / img.width, P.h * 0.8 / img.height);
      const cv = makeCanvas(img.width * s, img.height * s); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      E.setFloating({ kind: 'image', cv, w: cv.width, h: cv.height, cx: P.w / 2, cy: P.h / 2 });
      toast('Déplacez, redimensionnez puis validez ✓');
    },
    /* Retire un fond uni (blanc ou autre) par diffusion depuis les bords */
    removeBackground(tol = 38) {
      const F = E.floating; if (!F) return;
      const cv = F.cv, w = cv.width, h = cv.height, c = cv.getContext('2d'), img = c.getImageData(0, 0, w, h), d = img.data;
      const corners = [0, w - 1, (h - 1) * w, h * w - 1].map(p => [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
      const ref = corners.sort((a, b) => (a[0] + a[1] + a[2]) - (b[0] + b[1] + b[2]))[3];
      const ok = p => { const i = p * 4; return d[i + 3] > 0 && Math.abs(d[i] - ref[0]) <= tol && Math.abs(d[i + 1] - ref[1]) <= tol && Math.abs(d[i + 2] - ref[2]) <= tol; };
      const seen = new Uint8Array(w * h), q = [];
      for (let x = 0; x < w; x++) { q.push(x, (h - 1) * w + x); } for (let y = 0; y < h; y++) { q.push(y * w, y * w + w - 1); }
      let n = 0;
      while (q.length) {
        const p = q.pop(); if (seen[p]) continue; seen[p] = 1; if (!ok(p)) continue;
        d[p * 4 + 3] = 0; n++;
        const x = p % w; if (x > 0) q.push(p - 1); if (x < w - 1) q.push(p + 1); if (p >= w) q.push(p - w); if (p < w * (h - 1)) q.push(p + w);
      }
      // adoucit le liseré
      for (let p = 0; p < w * h; p++) { if (!d[p * 4 + 3]) continue; const x = p % w; if ((x > 0 && !d[(p - 1) * 4 + 3]) || (x < w - 1 && !d[(p + 1) * 4 + 3]) || (p >= w && !d[(p - w) * 4 + 3]) || (p < w * (h - 1) && !d[(p + w) * 4 + 3])) d[p * 4 + 3] = Math.min(d[p * 4 + 3], 150); }
      c.putImageData(img, 0, 0); E.redraw();
      toast(n ? 'Fond retiré' : 'Aucun fond uni détecté');
    },
    /* ---------- Vidéo → images (rotoscopie) ---------- */
    async addVideo() {
      const f = await PA.pickFile('video/*'); if (!f) return;
      const url = URL.createObjectURL(f), v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      try { await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; setTimeout(rej, 15000); }); }
      catch (e) { URL.revokeObjectURL(url); return toast('Vidéo illisible dans ce navigateur'); }
      const P = E.proj, dur = v.duration || 1, maxN = Math.max(1, Math.min(240, Math.floor(dur * P.fps)));
      const opts = await PA.dialog({
        title: 'Ajouter une vidéo', ok: 'Importer',
        html: `<p>Chaque image de la vidéo sera placée sur un nouveau calque « Vidéo », à partir de l'image actuelle. Idéal pour décalquer un mouvement.</p>
        <div class="fld"><span>Début <b id="vsL">0,0 s</b></span><input type="range" id="vs" min="0" max="${Math.max(0, dur - 0.05).toFixed(2)}" step="0.05" value="0"></div>
        <div class="fld"><span>Nombre d'images <b id="vnL">${Math.min(maxN, 48)}</b></span><input type="range" id="vn" min="1" max="${maxN}" value="${Math.min(maxN, 48)}"></div>
        <div class="fld"><span>Opacité du calque <b id="voL">50 %</b></span><input type="range" id="vo" min="10" max="100" value="50"></div>
        <label class="chk"><input type="checkbox" id="vsnd" checked> Importer aussi le son dans la timeline</label>`,
        onOpen: (box, setVal) => {
          const s = $('#vs', box), n = $('#vn', box), o = $('#vo', box);
          const upd = () => { $('#vsL', box).textContent = (+s.value).toFixed(1).replace('.', ',') + ' s'; const mx = Math.max(1, Math.min(240, Math.floor((dur - s.value) * P.fps))); n.max = mx; if (+n.value > mx) n.value = mx; $('#vnL', box).textContent = n.value; $('#voL', box).textContent = o.value + ' %'; [s, n, o].forEach(PA.paintRange); };
          [s, n, o].forEach(i => (i.oninput = upd)); upd();
          setVal(() => ({ start: +s.value, n: +n.value, op: +o.value / 100, snd: $('#vsnd', box).checked }));
        }
      });
      if (!opts) { URL.revokeObjectURL(url); return; }
      await E.commitFloating();
      const startSec = E.fi / P.fps;
      const L = PA.Layers.add('Vidéo', true); L.opacity = opts.op;
      const prog = PA.progress('Import de la vidéo…');
      try {
        for (let i = 0; i < opts.n; i++) {
          const fi = E.fi + i; while (fi >= P.frames.length) P.frames.push({ id: uid() });
          const fid = P.frames[fi].id;
          v.currentTime = Math.min(dur - 0.01, opts.start + i / P.fps);
          await new Promise(r => { v.onseeked = r; setTimeout(r, 2000); });
          const cv = E.writable(fid, L.id), c = cv.getContext('2d'), s = Math.min(P.w / v.videoWidth, P.h / v.videoHeight);
          c.drawImage(v, (P.w - v.videoWidth * s) / 2, (P.h - v.videoHeight * s) / 2, v.videoWidth * s, v.videoHeight * s);
          E.touched(fid, L.id); prog.set((i + 1) / opts.n);
        }
      } finally { prog.close(); URL.revokeObjectURL(url); }
      E.clearHistory(); await E.afterFrames(); E.flats.clear(); E.drawStrip();
      let snd = null; if (opts.snd) snd = await PA.Audio.addFromBlob(f, f.name, startSec, opts.start, opts.n / P.fps, true);
      toast(`${opts.n} images importées sur le calque « Vidéo »${snd ? ' + son' : ''}`);
    }
  };
  PA.Tools = Tools;

  /* Petite fenêtre de progression */
  PA.progress = (title) => {
    const d = $('#dialog'); d.hidden = false; d.onclick = null;
    d.innerHTML = `<div class="dbox"><h3>${PA.esc(title)}</h3><div style="height:8px;background:var(--panel2);border-radius:4px;overflow:hidden;margin-top:10px"><div id="pbar" style="height:100%;width:0;background:var(--acc);transition:width .1s"></div></div><p id="ptxt" style="margin-top:8px;font-size:12px;color:var(--mute)">0 %</p></div>`;
    return { set(f) { const b = $('#pbar'); if (b) { b.style.width = (f * 100).toFixed(1) + '%'; $('#ptxt').textContent = Math.round(f * 100) + ' %'; } }, close() { d.hidden = true; d.innerHTML = ''; } };
  };

  /* ======================= Calques ======================= */
  const Layers = {
    add(name, silent) {
      const P = E.proj;
      const L = { id: uid(), name: name || 'Calque ' + (P.layers.length + 1), visible: true, opacity: 1, locked: false, blend: 'source-over' };
      P.layers.splice(E.li + 1, 0, L); E.li = E.li + 1;
      Layers.changed(); if (!silent) toast(`« ${L.name} » ajouté`); return L;
    },
    async remove(i) {
      const P = E.proj; if (P.layers.length < 2) return toast('Il faut garder au moins un calque');
      const L = P.layers[i];
      if (!await PA.confirmBox('Supprimer le calque', `Supprimer « ${L.name} » sur toutes les images ? Cette action vide l'historique d'annulation.`, 'Supprimer')) return false;
      await E.commitFloating();
      for (const f of P.frames) { const k = E.ckey(f.id, L.id); if (E.cells.has(k)) { E.cells.delete(k); E.pendingDel.add(k); } PA.Vec.drop(f.id, L.id); }
      P.layers.splice(i, 1); E.li = clamp(E.li >= i ? E.li - 1 : E.li, 0, P.layers.length - 1);
      if (PA.Char && L.rig) await PA.Char.removed(P, L);
      E.clearHistory(); Layers.changed(); return true;
    },
    async duplicate(i) {
      const P = E.proj;
      await E.commitFloating();
      const L = P.layers[i], N = { ...L, id: uid(), name: L.name + ' (copie)' };
      if (L.rig) N.rig = PA.Char.cloneRig(L.rig); // calque personnage : clés et réglages indépendants
      for (const f of P.frames) { const c = E.cells.get(E.ckey(f.id, L.id)); if (c) E.cells.set(E.ckey(f.id, N.id), { cv: c.cv ? E.cloneCanvas(c.cv) : null, blob: c.blob, dirty: true }); PA.Vec.copyLayer(f.id, L.id, N.id); }
      P.layers.splice(i + 1, 0, N); E.li = i + 1; Layers.changed(); E.saveSoon();
    },
    move(i, dir) { return Layers.reorder(i, i + dir); },
    /* change la place d'un calque dans la superposition (0 = tout derrière) ; le calque actif reste le même ; annulable */
    reorder(from, to) {
      const P = E.proj; to = clamp(to, 0, P.layers.length - 1); if (from === to || from < 0 || from >= P.layers.length) return false;
      const ids = () => P.layers.map(l => l.id), before = ids();
      const apply = order => { const cur = P.layers[E.li]; P.layers.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); E.li = Math.max(0, P.layers.indexOf(cur)); Layers.changed(); PA.UI && PA.UI.refreshLayers && PA.UI.refreshLayers(); };
      const cur = P.layers[E.li], [L] = P.layers.splice(from, 1); P.layers.splice(to, 0, L); E.li = Math.max(0, P.layers.indexOf(cur));
      const after = ids(); Layers.changed();
      E.push({ undo: async () => apply(before), redo: async () => apply(after) });
      return true;
    },
    async mergeDown(i) {
      const P = E.proj; if (i < 1) return toast('Aucun calque en dessous');
      const up = P.layers[i], lo = P.layers[i - 1];
      if ((up.rig || lo.rig) && PA.Char) return toast('Un calque personnage ne se fusionne pas. Utilisez « Convertir en dessin » d\'abord (menu Plus du personnage).');
      if (!await PA.confirmBox('Fusionner', `Fusionner « ${up.name} » avec « ${lo.name} » sur toutes les images ? L'historique d'annulation sera vidé.`, 'Fusionner', false)) return;
      await E.commitFloating();
      const prog = PA.progress('Fusion des calques…');
      for (let n = 0; n < P.frames.length; n++) {
        const f = P.frames[n]; const cu = E.cells.get(E.ckey(f.id, up.id)); if (!cu) continue;
        await E.ensureFrame(f.id); const src = cu.cv || (await createImageBitmap(cu.blob));
        const cv = E.writable(f.id, lo.id), c = cv.getContext('2d');
        c.globalAlpha = up.opacity; c.globalCompositeOperation = up.blend || 'source-over'; c.drawImage(src, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
        E.touched(f.id, lo.id); E.cells.delete(E.ckey(f.id, up.id)); E.pendingDel.add(E.ckey(f.id, up.id)); PA.Vec.drop(f.id, up.id);
        prog.set((n + 1) / P.frames.length);
      }
      prog.close(); P.layers.splice(i, 1); E.li = i - 1; E.clearHistory(); Layers.changed();
    },
    changed() { E.dirtyMeta = true; E.flats.clear(); E.ensureFrame(E.curFrame().id).then(E.redraw); E.drawStrip(); E.saveSoon(); PA.UI.updateHeader(); }
  };
  PA.Layers = Layers;

})(window.PA);
