/* Pixanim – « Créer le film » : MP4/WebM, GIF, séquence PNG */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, toast, makeCanvas } = PA;
  const E = PA.E;

  async function renderFrame(i, scale = 1, o = {}) {
    const P = E.proj, f = P.frames[i], W = Math.round(P.w * scale), H = Math.round(P.h * scale);
    const cv = o.canvas || makeCanvas(W, H), c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H);
    c.imageSmoothingQuality = 'high';
    if (!o.transparent) {
      if (P.bg.type !== 'transparent' && P.bgVisible !== false && E.bgCanvas) c.drawImage(E.bgCanvas, 0, 0, W, H);
      else { c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H); }
    }
    for (const L of P.layers) {
      if (!L.visible) continue;
      if (PA.Char && PA.Char.isChar(L)) { await PA.Char.ready(P, L); PA.Char.drawInto(c, P, L, f.id, [W / P.w, 0, 0, H / P.h, 0, 0]); continue; }
      const ce = E.cells.get(E.ckey(f.id, L.id)); if (!ce) continue;
      let src = ce.cv, tmp = null; if (!src && ce.blob) { tmp = await createImageBitmap(ce.blob); src = tmp; }
      if (!src) continue;
      c.globalAlpha = L.opacity; c.globalCompositeOperation = L.blend || 'source-over'; c.drawImage(src, 0, 0, W, H);
      if (tmp && tmp.close) tmp.close();
    }
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
    if (o.watermark) {
      const s = Math.max(12, Math.round(H * 0.035)); c.font = `600 ${s}px Poppins, sans-serif`; c.textBaseline = 'bottom';
      c.fillStyle = 'rgba(0,0,0,.35)'; c.fillText('Pixanim', s * 0.6 + 1, H - s * 0.5 + 1); c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText('Pixanim', s * 0.6, H - s * 0.5);
    }
    return cv;
  }

  const SIZES = P => {
    const out = [[1, `Originale (${P.w}×${P.h})`]];
    [[1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']].forEach(([h, n]) => { const s = h / Math.min(P.w, P.h); if (s < 0.999 || s > 1.001) if (s <= 2) out.push([s, `${n} (${Math.round(P.w * s)}×${Math.round(P.h * s)})`]); });
    return out;
  };

  function open() {
    const P = E.proj; if (!P) return;
    E.commitFloating();
    const vm = PA.Enc.videoMime();
    const st = { name: P.name, scale: 1, fmt: vm ? 'video' : 'gif', loops: 1, transparent: false, watermark: false };
    const sizes = SIZES(P);
    const foot = () => `${P.fps} images/s · ${(P.frames.length * st.loops / P.fps).toFixed(1).replace('.', ',')} secondes · ${P.frames.length * st.loops} images`;
    PA.openFull(`<div class="form">
      <div class="formtop"><button class="ib" id="xClose" aria-label="Fermer">${icon('close')}</button><span>Créer le film</span></div>
      <label class="lab" for="xName">Nom du film</label><input id="xName" class="bigin" maxlength="40" value="${esc(P.name)}">
      <div class="lab">Détails</div>
      <div class="fld"><span>Taille de sortie</span><select id="xSize">${sizes.map(([s, n]) => `<option value="${s}">${n}</option>`).join('')}</select></div>
      <div class="fld"><span>Format</span><div class="seg" id="xFmt">
        <button data-v="video" ${vm ? '' : 'disabled'}>${vm && vm.includes('mp4') ? 'MP4' : 'Vidéo WebM'}</button><button data-v="gif">GIF</button><button data-v="png">PNG (.zip)</button></div></div>
      <div class="fld" id="xLoopsF"><span>Répéter l'animation</span><div class="seg" id="xLoops">${[1, 2, 3, 5, 10].map(n => `<button data-v="${n}">${n}×</button>`).join('')}</div></div>
      <button class="mi" id="xTr"><span>Arrière-plan transparent</span><i class="sw"></i></button>
      <button class="mi" id="xWm"><span>Petit filigrane « Pixanim »</span><i class="sw"></i></button>
      <p style="font-size:12px;color:var(--mute);margin:4px 0" id="xNote"></p>
      <div class="grow"></div>
      <button class="cta" id="xGo">Créer le film</button>
      <p style="text-align:center;font-size:11px;color:var(--mute);letter-spacing:.5px;text-transform:uppercase;margin:10px 0 0" id="xFoot"></p></div>`, f => {
      const sync = () => {
        $$('#xFmt button', f).forEach(b => b.classList.toggle('on', b.dataset.v === st.fmt));
        $$('#xLoops button', f).forEach(b => b.classList.toggle('on', +b.dataset.v === st.loops));
        $('#xLoopsF', f).hidden = st.fmt !== 'video';
        $('#xTr', f).hidden = st.fmt === 'video';
        $('#xTr .sw', f).classList.toggle('on', st.transparent); $('#xWm .sw', f).classList.toggle('on', st.watermark);
        $('#xFoot', f).textContent = foot();
        $('#xNote', f).textContent = st.fmt === 'video' ? `L'enregistrement se fait en temps réel (${(P.frames.length * st.loops / P.fps).toFixed(1).replace('.', ',')} s). ${PA.Audio.hasAudio() ? 'La bande son de la timeline est incluse.' : ''}` : st.fmt === 'gif' ? 'GIF en boucle, 256 couleurs, sans son.' : 'Une image PNG par image d\'animation, dans une archive .zip.';
      };
      $('#xClose', f).onclick = PA.closeFull;
      $('#xSize', f).onchange = e => (st.scale = +e.target.value);
      $('#xFmt', f).onclick = e => { const b = e.target.closest('[data-v]'); if (b && !b.disabled) { st.fmt = b.dataset.v; if (st.fmt !== 'video') st.loops = 1; sync(); } };
      $('#xLoops', f).onclick = e => { const b = e.target.closest('[data-v]'); if (b) { st.loops = +b.dataset.v; sync(); } };
      $('#xTr', f).onclick = () => { st.transparent = !st.transparent; sync(); };
      $('#xWm', f).onclick = () => { st.watermark = !st.watermark; sync(); };
      $('#xGo', f).onclick = () => { st.name = $('#xName', f).value.trim() || P.name; make(st); };
      sync();
    });
  }

  async function make(st) {
    const P = E.proj, n = P.frames.length, W = Math.round(P.w * st.scale) & ~1, H = Math.round(P.h * st.scale) & ~1;
    const prog = PA.progress(st.fmt === 'video' ? 'Enregistrement du film…' : 'Création du fichier…');
    let blob, ext;
    try {
      await E.saveNow();
      if (st.fmt === 'gif') {
        const cv = makeCanvas(W, H);
        blob = await PA.Enc.encodeGIF({
          w: W, h: H, count: n, delayCs: Math.max(2, Math.round(100 / P.fps)), transparent: st.transparent,
          getFrame: async i => { await renderFrame(i, W / P.w, { canvas: cv, transparent: st.transparent, watermark: st.watermark }); return cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H); },
          onProgress: f => prog.set(f)
        });
        ext = 'gif';
      } else if (st.fmt === 'png') {
        const files = [];
        for (let i = 0; i < n; i++) {
          const cv = await renderFrame(i, W / P.w, { transparent: st.transparent, watermark: st.watermark });
          files.push({ name: `${safe(st.name)}_${String(i + 1).padStart(4, '0')}.png`, data: new Uint8Array(await (await PA.canvasToBlob(cv)).arrayBuffer()) });
          prog.set((i + 1) / n);
        }
        blob = PA.Enc.makeZip(files); ext = 'zip';
      } else {
        let mix = null; try { mix = PA.Audio.hasAudio() ? await PA.Audio.mixdown(st.loops) : null; } catch (e) { console.warn(e); }
        const total = n * st.loops, out = makeCanvas(W, H), oc = out.getContext('2d');
        const cache = new Map(); let next = 0, stop = false;
        const producer = (async () => { while (next < total && !stop) { if (cache.size >= 24) { await PA.sleep(4); continue; } const k = next++; cache.set(k, await renderFrame(k % n, W / P.w, { watermark: st.watermark })); } })();
        while (cache.size < Math.min(total, 24)) await PA.sleep(10);
        let last = null;
        blob = await PA.Enc.recordVideo({
          canvas: out, fps: P.fps, total,
          draw: k => { const fr = cache.get(k) || last; if (fr) { oc.drawImage(fr, 0, 0); last = fr; } cache.delete(k); },
          audio: mix ? { buffer: mix, startSec: 0, volume: 1 } : null,
          onProgress: f => prog.set(f)
        });
        stop = true; await producer;
        ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      }
    } catch (e) { prog.close(); console.error(e); return PA.dialog({ title: 'Impossible de créer le film', html: `<p>${esc(e.message || e)}</p>`, cancel: null }); }
    prog.close();
    const thumb = (await renderFrame(0, 160 / P.h)).toDataURL('image/jpeg', 0.8);
    const movie = { id: PA.uid(), name: st.name, blob, mime: blob.type, ext, created: Date.now(), w: W, h: H, frames: n * (st.loops || 1), fps: P.fps, thumb, size: blob.size };
    try { await PA.DB.put('movies', movie); } catch (e) { console.warn(e); }
    showMovie(movie);
  }
  const safe = s => (s || 'film').replace(/[^\w\-àâäéèêëîïôöùûüç ]+/gi, '').trim().replace(/\s+/g, '_') || 'film';

  function showMovie(m) {
    const url = URL.createObjectURL(m.blob);
    const media = m.ext === 'zip' ? `<div style="padding:40px;text-align:center;color:var(--mute)">${icon('film', 'style="width:64px;height:64px"')}<p>${m.frames} images PNG dans une archive .zip</p></div>`
      : m.ext === 'gif' ? `<img src="${url}" alt="" style="width:100%;border-radius:12px;background:#fff">`
        : `<video src="${url}" controls autoplay loop playsinline style="width:100%;border-radius:12px;background:#000"></video>`;
    PA.openFull(`<div class="form"><div class="formtop"><button class="ib" id="mClose" aria-label="Fermer">${icon('close')}</button><span>${esc(m.name)}</span></div>
      ${media}
      <p style="font-size:12px;color:var(--mute);text-align:center">${m.ext.toUpperCase()} · ${m.w}×${m.h} · ${(m.size / 1048576).toFixed(1).replace('.', ',')} Mo · ${m.fps} i/s</p>
      <div class="btnrow"><button class="btn acc" id="mDl">${'Télécharger'}</button><button class="btn" id="mSh">Partager</button></div>
      ${m.ext === 'mp4' || m.ext === 'webm' ? '<button class="btn" id="mMont" style="margin-top:10px">Monter ce film (texte, musique, découpe…)</button>' : ''}
      <button class="btn" id="mDel" style="margin-top:10px;color:#ff6b6b">Supprimer ce film</button>
      <p style="font-size:12px;color:var(--mute);text-align:center">Le film est aussi rangé dans l'onglet « Films » de l'accueil.</p></div>`, f => {
      $('#mClose', f).onclick = () => { URL.revokeObjectURL(url); PA.closeFull(); PA.App && PA.App.refresh && PA.App.refresh(); };
      $('#mDl', f).onclick = () => PA.saveFile(m.blob, `${safe(m.name)}.${m.ext}`);
      const mm = $('#mMont', f); if (mm) mm.onclick = () => { URL.revokeObjectURL(url); PA.Montage.fromMovie(m); };
      $('#mSh', f).onclick = () => PA.shareFile(m.blob, `${safe(m.name)}.${m.ext}`, m.name);
      $('#mDel', f).onclick = async () => { if (await PA.confirmBox('Supprimer le film', `Supprimer « ${m.name} » ?`, 'Supprimer')) { await PA.DB.del('movies', m.id); URL.revokeObjectURL(url); PA.closeFull(); PA.App.refresh(); } };
    });
  }

  PA.Export = { open, renderFrame, showMovie };
})(window.PA);
