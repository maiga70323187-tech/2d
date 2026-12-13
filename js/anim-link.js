/* Pixanim – lien Animation → Montage.
   Une animation (image par image ou rig 2D) est rendue en vidéo sans ouvrir son éditeur, puis posée comme clip dans un montage.
   Le clip garde la référence de l'animation (cl.src) : « Actualiser » le recalcule après modification de l'animation. */
'use strict';
(function (PA) {
  const { esc, icon, toast, makeCanvas, openSheet, closeSheet } = PA;
  const AL = PA.AnimLink = {};
  const isAnim = p => p && p.type !== 'montage';
  const kindLabel = p => (p.type === 'rig' ? 'Rig 2D' : 'Image par image');

  /* Projet à jour : si l'animation est ouverte, on l'enregistre d'abord et on prend la version en mémoire */
  async function fresh(id) {
    if (PA.Rig && PA.Rig.P && PA.Rig.P.id === id) { PA.Rig.stop(); await PA.Rig.saveNow(true); return PA.Rig.P; }
    if (PA.E && PA.E.proj && PA.E.proj.id === id) { await PA.E.commitFloating(); await PA.E.saveNow(); return PA.E.proj; }
    return PA.DB.get('projects', id);
  }
  const fitScale = P => Math.min(1, 1920 / Math.max(P.w, P.h));

  /* ---------- bande son ---------- */
  async function decode(blob) { const ac = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 2, 44100); return ac.decodeAudioData(await blob.arrayBuffer()); }
  async function fbfAudio(P, len) {
    if (!P.clips || !P.clips.length || !P.sources) return null;
    const sr = 44100, oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.max(1, Math.ceil(len * sr)), sr); let any = false;
    for (const cl of P.clips) {
      if (cl.start >= len) continue; const b = await PA.DB.get('cells', `${P.id}/~audio/${cl.src}`); if (!b) continue;
      let buf; try { buf = await decode(b); } catch (e) { continue; }
      const t0 = Math.max(0, cl.start), d = Math.min(cl.dur, len - t0), g = oc.createGain(), v = cl.vol ?? 1; g.connect(oc.destination);
      g.gain.setValueAtTime(cl.fin ? 0 : v, t0); if (cl.fin) g.gain.linearRampToValueAtTime(v, t0 + Math.min(cl.fin, d));
      if (cl.fout && cl.fout < d) { g.gain.setValueAtTime(v, t0 + d - cl.fout); g.gain.linearRampToValueAtTime(0, t0 + d); }
      const s = oc.createBufferSource(); s.buffer = buf; s.connect(g); s.start(t0, cl.in || 0, d); any = true;
    }
    return any ? oc.startRendering() : null;
  }

  /* ---------- rendu image par image ---------- */
  async function fbfSource(P, scale) {
    const W = Math.round(P.w * scale) & ~1, H = Math.round(P.h * scale) & ~1, cells = await PA.DB.cellsByPrefix(P.id + '/');
    const bg = makeCanvas(W, H), bc = bg.getContext('2d');
    if (P.bg && P.bg.type !== 'transparent' && P.bgVisible !== false) { let img = null; if (P.bg.type === 'image' && P.bg.image) { try { img = await PA.loadImage(P.bg.image); } catch (e) { } } const full = makeCanvas(P.w, P.h); PA.paintBackground(full.getContext('2d'), P.w, P.h, P.bg, img); bc.drawImage(full, 0, 0, W, H); }
    else { bc.fillStyle = '#ffffff'; bc.fillRect(0, 0, W, H); }
    const frame = async (i, cv) => {
      const c = cv.getContext('2d'), f = P.frames[i]; c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.drawImage(bg, 0, 0);
      for (const L of P.layers) {
        if (!L.visible) continue;
        if (PA.Char && PA.Char.isChar(L)) { await PA.Char.ready(P, L); PA.Char.drawInto(c, P, L, f.id, [W / P.w, 0, 0, H / P.h, 0, 0]); continue; }
        const b = cells.get(`${P.id}/${f.id}/${L.id}`); if (!b) continue;
        let bm; try { bm = await createImageBitmap(b); } catch (e) { continue; }
        c.globalAlpha = L.opacity ?? 1; c.globalCompositeOperation = L.blend || 'source-over'; c.drawImage(bm, 0, 0, W, H); bm.close && bm.close();
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; return cv;
    };
    return { W, H, n: P.frames.length, fps: P.fps, frame, audio: () => fbfAudio(P, P.frames.length / P.fps), done: () => { } };
  }
  /* ---------- rendu d'un rig ---------- */
  async function rigSource(P, scale) {
    const RG = PA.RG; await RG.loadImages(P);
    const W = Math.round(P.w * scale) & ~1, H = Math.round(P.h * scale) & ~1, st0 = RG.poseState(P), sim = new Map(), V = [W / P.w, 0, 0, H / P.h, 0, 0];
    const frame = async (i, cv) => { const f = P.start + i, c = cv.getContext('2d'); RG.applyAction(P, f); const EV = RG.evaluate(P, f, { sim }); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); RG.drawScene(c, P, EV, V, {}); return cv; };
    const audio = async () => {
      if (!P.audio || !P.audio.key) return null; const b = await PA.DB.get('cells', P.audio.key); if (!b) return null;
      let buf; try { buf = await decode(b); } catch (e) { return null; }
      const len = (P.end - P.start + 1) / P.fps, sr = 44100, oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.ceil(len * sr), sr), s = oc.createBufferSource();
      const at = ((P.audio.off || 1) - P.start) / P.fps; s.buffer = buf; s.connect(oc.destination); s.start(Math.max(0, at), Math.max(0, -at)); return oc.startRendering();
    };
    return { W, H, n: P.end - P.start + 1, fps: P.fps, frame, audio, done: () => RG.restoreState(P, st0) };
  }

  /* Rendu vidéo (en temps réel, comme « Créer le film ») */
  AL.render = async (id, prog) => {
    const P = await fresh(id); if (!P) throw new Error('Animation introuvable');
    const vm = PA.Enc.videoMime(); if (!vm) throw new Error('Ce navigateur ne sait pas enregistrer de vidéo');
    const src = P.type === 'rig' ? await rigSource(P, fitScale(P)) : await fbfSource(P, fitScale(P));
    if (src.n < 1) throw new Error('Animation vide');
    let mix = null; try { mix = await src.audio(); } catch (e) { console.warn(e); }
    const out = makeCanvas(src.W, src.H), oc = out.getContext('2d'), cache = new Map(); let next = 0, stop = false, last = null, blob;
    const producer = (async () => { while (next < src.n && !stop) { if (cache.size >= 16) { await PA.sleep(4); continue; } const k = next++; cache.set(k, await src.frame(k, makeCanvas(src.W, src.H))); } })();
    try {
      while (cache.size < Math.min(src.n, 16) && next < src.n) await PA.sleep(8);
      blob = await PA.Enc.recordVideo({ canvas: out, fps: src.fps, total: src.n, draw: k => { const fr = cache.get(k) || last; if (fr) { oc.drawImage(fr, 0, 0); last = fr; } cache.delete(k); }, audio: mix ? { buffer: mix, startSec: 0, volume: 1 } : null, onProgress: x => prog && prog.set(x) });
    } finally { stop = true; await producer; src.done(); }
    return { blob, ext: blob.type.includes('mp4') ? 'mp4' : 'webm', name: P.name, w: src.W, h: src.H, dur: src.n / src.fps, src: { id: P.id, type: P.type || 'fbf', at: Date.now() } };
  };

  /* Liste des animations (image par image et rigs) */
  AL.pick = async (title, cb) => {
    let ps = []; try { ps = (await PA.DB.all('projects')).filter(p => isAnim(p) && p.type !== 'rig'); } catch (e) { } // les personnages s'animent dans un projet
    ps.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (!ps.length) return toast('Aucune animation : créez d\'abord un projet d\'animation');
    openSheet(`<h3>${esc(title)}</h3><p class="pnote">L'animation est enregistrée en vidéo (en temps réel), puis ajoutée au montage. Vous pourrez l'actualiser après l'avoir modifiée.</p><div class="mfilms">${ps.map(p => `<button data-id="${esc(p.id)}"><img src="${p.thumb || ''}" alt=""><span>${esc(p.name)}<br><small style="color:var(--mute)">${kindLabel(p)}</small></span></button>`).join('')}</div>`, s => {
      s.onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; closeSheet(); cb(b.dataset.id); };
    });
  };

  /* « Monter cette animation » : choisir le montage, rendre, ajouter le clip, ouvrir le montage */
  AL.toMontage = async id => {
    const P = await fresh(id); if (!P) return toast('Animation introuvable');
    let ms = []; try { ms = (await PA.DB.all('projects')).filter(p => p.type === 'montage').sort((a, b) => (b.updated || 0) - (a.updated || 0)); } catch (e) { }
    openSheet(`<h3>Monter « ${esc(P.name)} »</h3><p class="pnote">Le montage sert à finir l'animation : titres, musique, voix off, transitions, plusieurs scènes à la suite.</p>
      <button class="mi" data-m="new">${icon('plus')}<span>Nouveau montage<br><small style="color:var(--mute);font-weight:400">au format de l'animation (${P.w}×${P.h})</small></span></button>
      ${ms.map(m => `<button class="mi" data-m="${esc(m.id)}">${icon('montage')}<span>Ajouter à « ${esc(m.name)} »<br><small style="color:var(--mute);font-weight:400">${m.ratio} · ${PA.fmtDur(Math.round((m.dur || 0) * 10), 10)}</small></span></button>`).join('')}`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-m]'); if (!b) return; closeSheet();
        const prog = PA.progress('Enregistrement de l\'animation pour le montage…'); let r;
        try { r = await AL.render(id, prog); } catch (er) { prog.close(); console.error(er); return toast(er.message || 'Rendu impossible'); }
        prog.close();
        if (PA.Rig && PA.Rig.P && PA.Rig.P.id === id) await PA.Rig.close();
        if (PA.E && PA.E.proj && PA.E.proj.id === id) await PA.E.close();
        await PA.Montage.addAnimation(r, b.dataset.m === 'new' ? null : b.dataset.m);
      };
    });
  };
})(window.PA);
