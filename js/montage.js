/* Pixanim — Montage : interface (aperçu, timeline multipiste, outils, panneaux, export) */
(function (PA) {
  'use strict';
  const { $, $$, toast, clamp, uid, icon, esc } = PA; const MG = PA.MG;
  const scr = $('#montage'), view = $('#mgView'), vc = view.getContext('2d'), tlw = $('#mgTlWrap'), tl = $('#mgTl'), tc = tl.getContext('2d');
  let M = null, T = 0, sel = null, playing = false, pps = 60, hist = [], fut = [], raf = 0, dpr = 1, TW = 0, TH = 0, P0 = 0, T0 = 0, rec = null, guides = null;
  let panel = null, cropEd = null, picking = false, chromaUI = null;
  const RUL = 24, MAINH = 58, TRH = 40, HW = 46;
  const Mont = PA.Montage = {};
  const COLORS = ['#ffffff', '#000000', '#ff5277', '#ffcc00', '#ff7a00', '#2fc46b', '#4d96ff', '#b37bff', '#00c2c7', '#8b5a2b'];
  const EMOJI = '😀 😂 😍 🥰 😎 🤩 😮 😢 😡 🤔 👍 👏 🙌 🙏 💪 👀 ❤️ 💔 🔥 ⭐ ✨ 💯 ✅ ❌ ⚠️ ❓ ❗ 🎉 🎬 🎵 📢 💡 📌 🏆 🚀 ⏰ 📍 🇧🇫 ➡️ ⬅️ ⬆️ ⬇️ 👉 💬 🌍 ☀️ 🌧️'.split(' ');
  const fmt = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r.toFixed(1).padStart(4, '0')}`.replace('.', ','); };
  const fmtS = s => (Math.round(s * 10) / 10).toString().replace('.', ',') + ' s';
  const cur = () => M && M.clips.find(c => c.id === sel);

  /* ======================= Historique et sauvegarde ======================= */
  const snap = () => JSON.stringify({ c: M.clips, t: M.tracks, bg: M.bg, r: M.ratio, w: M.w, h: M.h });
  function restore(s) { const o = JSON.parse(s); M.clips = o.c; M.tracks = o.t; M.bg = o.bg; const rc = M.ratio !== o.r; M.ratio = o.r; M.w = o.w; M.h = o.h; if (!cur()) sel = null; if (rc) fitView(); changed(); }
  function commit(before) { if (before == null) return; const a = snap(); if (a === before) return; hist.push(before); if (hist.length > 60) hist.shift(); fut = []; changed(); }
  function undo() { if (!hist.length) return; stop(); fut.push(snap()); restore(hist.pop()); }
  function redo() { if (!fut.length) return; stop(); hist.push(snap()); restore(fut.pop()); }
  const saveSoon = PA.debounce(() => save(), 900);
  async function save(withThumb) {
    if (!M) return; M.updated = Date.now();
    if (withThumb) { try { const tot = MG.total(), s = 200 / Math.max(M.w, M.h), cv = PA.makeCanvas(Math.round(M.w * s), Math.round(M.h * s)); MG.render(cv.getContext('2d'), Math.min(tot * 0.3, 1.5), cv.width, cv.height, {}); M.thumb = cv.toDataURL('image/jpeg', 0.75); M.dur = tot; } catch (e) { } }
    try { await PA.DB.put('projects', M); } catch (e) { console.warn(e); }
  }
  function changed() { MG.layout(); T = clamp(T, 0, Math.max(0, MG.total())); saveSoon(); tools(); drawAll(); }

  /* ======================= Ouverture / fermeture ======================= */
  Mont.create = async () => {
    const r = await PA.dialog({
      title: 'Nouveau montage', ok: 'Créer',
      html: `<div class="fld"><span>Nom</span><input type="text" id="nmN" value="Montage ${new Date().toLocaleDateString('fr-FR')}" maxlength="40"></div>
      <div class="fld"><span>Format</span><div class="seg" id="nmR">${Object.keys(MG.RATIOS).map((k, i) => `<button data-ratio="${k}" class="${i ? '' : 'on'}">${k}</button>`).join('')}</div></div>
      <p class="hint">16:9 pour YouTube et l'écran large, 9:16 pour TikTok, Reels, Shorts et statuts WhatsApp, 1:1 ou 4:5 pour Facebook et Instagram.</p>`,
      onOpen: (box, setVal) => {
        let ratio = '16:9'; $('#nmR', box).onclick = e => { const b = e.target.closest('[data-ratio]'); if (!b) return; ratio = b.dataset.ratio; $$('#nmR button', box).forEach(x => x.classList.toggle('on', x === b)); };
        setVal(() => ({ name: $('#nmN', box).value.trim() || 'Montage', ratio }));
      }
    });
    if (!r) return; const m = blank(r.name, r.ratio); await PA.DB.put('projects', m); await Mont.open(m); mediaSheet('main');
  };
  function blank(name, ratio) {
    const [w, h] = MG.RATIOS[ratio];
    return { id: uid(), type: 'montage', name: name.slice(0, 40), ratio, w, h, fps: 30, bg: { mode: 'blur', color: '#000000' }, media: {}, tracks: [{ id: uid(), kind: 'main', muted: false }], clips: [], created: Date.now(), updated: Date.now() };
  }
  Mont.fromMovie = async mv => {
    const ar = mv.w / mv.h, ratio = Object.keys(MG.RATIOS).sort((a, b) => Math.abs(MG.RATIOS[a][0] / MG.RATIOS[a][1] - ar) - Math.abs(MG.RATIOS[b][0] / MG.RATIOS[b][1] - ar))[0];
    const m = blank(mv.name || 'Montage', ratio); await PA.DB.put('projects', m); PA.closeFull(); await Mont.open(m);
    await addBlobs([[mv.blob, mv.name + '.' + mv.ext]], 'main');
  };
  const ratioFor = (w, h) => { const ar = w / h; return Object.keys(MG.RATIOS).sort((a, b) => Math.abs(MG.RATIOS[a][0] / MG.RATIOS[a][1] - ar) - Math.abs(MG.RATIOS[b][0] / MG.RATIOS[b][1] - ar))[0]; };
  /* Animation Pixanim rendue en vidéo (PA.AnimLink) : nouveau montage ou montage existant */
  Mont.addAnimation = async (r, montageId) => {
    if (!M || M.id !== montageId) {
      let m = montageId ? await PA.DB.get('projects', montageId) : null;
      if (!m) { m = blank(r.name + ' · montage', ratioFor(r.w, r.h)); await PA.DB.put('projects', m); }
      await Mont.open(m); MG.layout(); T = MG.total();
    }
    await addBlobs([[r.blob, r.name + '.' + r.ext]], 'main', { src: r.src });
  };
  async function animSheet2(target) {
    PA.AnimLink.pick('Mes animations Pixanim', async id => {
      const prog = PA.progress('Enregistrement de l\'animation…'); let r;
      try { r = await PA.AnimLink.render(id, prog); } catch (e) { prog.close(); console.error(e); return toast(e.message || 'Rendu impossible'); }
      prog.close(); await addBlobs([[r.blob, r.name + '.' + r.ext]], target, { src: r.src });
    });
  }
  async function resync(cl) {
    if (!cl || !cl.src) return; const p = await PA.DB.get('projects', cl.src.id); if (!p) return toast('L\'animation d\'origine a été supprimée');
    const prog = PA.progress('Actualisation depuis « ' + p.name + ' »…'); let r, id;
    try { r = await PA.AnimLink.render(cl.src.id, prog); id = await MG.addMedia(r.blob, r.name + '.' + r.ext); } catch (e) { prog.close(); console.error(e); return toast(e.message || 'Actualisation impossible'); }
    prog.close(); const before = snap(), m = M.media[id];
    cl.media = id; cl.kind = m.kind; cl.in = 0; delete cl.rev; cl.src = r.src; cl.dur = m.dur / (cl.speed || 1); commit(before); toast('Clip actualisé depuis l\'animation');
  }
  Mont.open = async m => {
    if (MG.M) MG.unload();
    M = MG.M = m; M.bg = M.bg || { mode: 'blur', color: '#000000' }; M.media = M.media || {}; T = 0; sel = null; hist = []; fut = []; playing = false;
    $$('.screen').forEach(s => s.classList.remove('active')); scr.classList.add('active'); $('#mgName').textContent = M.name;
    const prog = M.clips.length ? PA.progress('Ouverture du montage…') : null;
    try { await MG.loadAll(); } finally { prog && prog.close(); }
    MG.layout(); pps = 60; fitView(); tools(); drawAll();
  };
  async function close() {
    if (panel) closePanel(false);
    stop(); if (rec) await rec.stop(); PA.closeSheet(); await save(true); MG.unload(); M = null;
    PA.App.home(); PA.App.showTab && PA.App.showTab('projects', 'montage');
  }

  /* ======================= Aperçu ======================= */
  function fitView() {
    if (!M) return; const st = $('#mgStage'), r = st.getBoundingClientRect(); if (!r.width) return;
    const s = Math.min((r.width - 16) / M.w, (r.height - 16) / M.h), cw = Math.max(20, Math.floor(M.w * s)), ch = Math.max(20, Math.floor(M.h * s));
    dpr = Math.min(2, devicePixelRatio || 1); view.width = Math.round(cw * dpr); view.height = Math.round(ch * dpr); view.style.width = cw + 'px'; view.style.height = ch + 'px';
    $('#mgRatio').textContent = M.ratio; drawAll();
  }
  new ResizeObserver(() => { if (M) { fitView(); sizeTl(); } }).observe($('#mgStage'));
  new ResizeObserver(() => M && sizeTl()).observe(tlw);
  function drawAll() { if (!M || raf) return; raf = requestAnimationFrame(() => { raf = 0; if (rows().H !== TH) sizeTl(); renderView(); drawTl(); timeLabel(); }); }
  MG.onSeeked = () => { if (M && !playing) drawAll(); };
  MG.onThumbs = () => M && drawAll();
  function renderView() {
    if (!M) return; const W = view.width, H = view.height;
    if (cropEd) return renderCrop();
    vc.setTransform(1, 0, 0, 1, 0, 0); MG.render(vc, T, W, H, { playing });
    $('#mgEmpty').hidden = M.clips.length > 0;
    const cl = cur();
    if (!playing && cl && MG.visual(cl) && T >= cl.start && T < cl.start + cl.dur) {
      const g = MG.geom(cl, T, W, H);
      vc.save(); vc.translate(g.cx, g.cy); vc.rotate(g.r); vc.strokeStyle = '#ff5277'; vc.lineWidth = 2 * dpr; vc.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h);
      vc.beginPath(); vc.arc(g.w / 2, g.h / 2, 11 * dpr, 0, 7); vc.fillStyle = '#ff5277'; vc.fill(); vc.strokeStyle = '#fff'; vc.lineWidth = 2 * dpr;
      vc.beginPath(); vc.arc(g.w / 2, g.h / 2, 5 * dpr, -2.4, 1.2); vc.stroke(); vc.restore();
    }
    if (guides) { vc.save(); vc.strokeStyle = 'rgba(255,204,0,.9)'; vc.lineWidth = dpr; vc.setLineDash([6 * dpr, 4 * dpr]); vc.beginPath(); if (guides.x) { vc.moveTo(W / 2, 0); vc.lineTo(W / 2, H); } if (guides.y) { vc.moveTo(0, H / 2); vc.lineTo(W, H / 2); } vc.stroke(); vc.restore(); }
  }
  function timeLabel() {
    if (!M) return; const tot = MG.total();
    $('#mgTime').innerHTML = `<b>${fmt(T)}</b> / ${fmt(tot)}`;
    $('#mgUndo').disabled = !hist.length; $('#mgRedo').disabled = !fut.length; $('#mgExport').disabled = !M.clips.length;
    const cl = cur(), kb = $('#mgKf'), can = cl && MG.visual(cl) && T >= cl.start && T <= cl.start + cl.dur;
    kb.disabled = !can; kb.classList.toggle('on', !!(can && cl.kf.some(k => Math.abs(k.t - (T - cl.start)) < 0.04)));
    $('#mgPlay use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  }

  /* ======================= Lecture ======================= */
  function play() {
    if (playing) return stop(); const tot = MG.total(); if (!tot) return;
    if (T >= tot - 0.05) T = 0; playing = true; T0 = T; P0 = performance.now() + 60; MG.playAudio(T); timeLabel(); loop();
  }
  function loop() {
    if (!playing || !M) return; T = T0 + Math.max(0, performance.now() - P0) / 1000;
    const tot = MG.total(); if (T >= tot) { T = tot; stop(); return; }
    renderView(); drawTl(); timeLabel(); requestAnimationFrame(loop);
  }
  function stop() { if (!playing) return; playing = false; MG.stopAudio(); for (const v of MG.vids.values()) v.pause(); drawAll(); }
  function setT(t, blip) { if (!isFinite(t)) return; const prev = T; T = clamp(t, 0, Math.max(0, MG.total())); if (blip && Math.abs(T - prev) > 0.02) MG.blip(T, 0.08); drawAll(); }

  /* ======================= Timeline ======================= */
  function rows() { const out = []; let y = RUL + 8; M.tracks.forEach((t, i) => { const h = i ? TRH : MAINH; out.push({ t, y, h, i }); y += h + 6; }); return { out, H: y + 4 }; }
  function sizeTl() { if (!M) return; TW = tlw.clientWidth || 360; TH = rows().H; dpr = Math.min(2, devicePixelRatio || 1); tl.width = Math.round(TW * dpr); tl.height = Math.round(TH * dpr); tl.style.height = TH + 'px'; drawTl(); }
  const PX = () => HW + Math.round((TW - HW) / 2);
  const xOf = t => PX() + (t - T) * pps, tOf = x => T + (x - PX()) / pps;
  const SPK = new Path2D('M4 9.5v5a1 1 0 001 1h3l4.5 3.8V4.7L8 8.5H5a1 1 0 00-1 1z'), WAVE = new Path2D('M16 9a4.5 4.5 0 010 6M18.6 6.4a8.2 8.2 0 010 11.2'), MUT = new Path2D('M16.5 9.5l5 5M21.5 9.5l-5 5');
  const IMG = new Path2D('M5.5 4.5h13a2 2 0 012 2v11a2 2 0 01-2 2h-13a2 2 0 01-2-2v-11a2 2 0 012-2zM3.5 16l5-5 4 4 3-3 5 5'), TXT = new Path2D('M6 7V5.5h12V7M12 5.5v13M9.5 18.5h5');
  function ic(path, x, y, s, col, fill) { tc.save(); tc.translate(x, y); tc.scale(s / 24, s / 24); tc.lineWidth = 2; tc.lineCap = tc.lineJoin = 'round'; tc.strokeStyle = tc.fillStyle = col; fill ? tc.fill(path) : tc.stroke(path); tc.restore(); }
  function rr(x, y, w, h, r) { tc.beginPath(); if (tc.roundRect) tc.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); else tc.rect(x, y, w, h); }
  const KCOL = { overlay: '#3d6fd6', text: '#7b5cf0', sticker: '#e08a1e', audio: '#1f9e6a', color: '#555' };
  let drag = null, inertia = 0; const ptrs = new Map();
  function drawTl() {
    if (!M || !TW) return; const c = tc, R = rows(); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#18181b'; c.fillRect(0, 0, TW, TH);
    c.save(); c.beginPath(); c.rect(HW, 0, TW - HW, TH); c.clip();
    // règle
    const t0 = Math.max(0, tOf(HW)), t1 = tOf(TW), steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120], st = steps.find(s => s * pps >= 64) || 300;
    c.font = '600 10px Poppins, system-ui, sans-serif'; c.textBaseline = 'middle'; c.fillStyle = '#8c8c95'; c.strokeStyle = '#4a4a52'; c.lineWidth = 1; c.beginPath();
    for (let s = Math.floor(t0 / st) * st; s <= t1; s += st) {
      const x = Math.round(xOf(s)) + 0.5; c.moveTo(x, RUL - 8); c.lineTo(x, RUL);
      const lbl = st < 1 ? fmtS(s) : fmt(s).replace(/,0$/, ''); c.fillText(lbl, x + 3, 9);
      const xm = Math.round(xOf(s + st / 2)) + 0.5; c.moveTo(xm, RUL - 4); c.lineTo(xm, RUL);
    }
    c.stroke();
    const ms = MG.mains();
    for (const r of R.out) {
      c.fillStyle = r.i % 2 ? '#1c1c20' : '#1f1f23'; if (r.i) c.fillRect(HW, r.y, TW, r.h);
      const list = M.clips.filter(cl => cl.track === r.t.id);
      for (const cl of list) if (!(drag && drag.kind === 'move' && drag.clip === cl)) drawClipTl(cl, r, 1);
    }
    // transitions + bouton d'ajout
    const mr = R.out[0];
    for (let i = 0; i < ms.length - 1; i++) {
      const A = ms[i], B = ms[i + 1], d = MG.transD(A, B), x = xOf(A.start + A.dur - d / 2), y = mr.y + mr.h / 2, on = A.trans.type !== 'none';
      rr(x - 11, y - 11, 22, 22, 6); c.fillStyle = on ? '#ff5277' : '#f2f2f5'; c.fill();
      c.fillStyle = on ? '#fff' : '#333'; c.beginPath(); c.moveTo(x - 6, y - 5); c.lineTo(x, y); c.lineTo(x - 6, y + 5); c.closePath(); c.moveTo(x + 6, y - 5); c.lineTo(x, y); c.lineTo(x + 6, y + 5); c.closePath(); c.fill();
    }
    { const x = Math.max(xOf(MG.mainEnd()) + 12, HW + 8), y = mr.y + (mr.h - 36) / 2; rr(x, y, 36, 36, 8); c.fillStyle = '#f2f2f5'; c.fill(); c.strokeStyle = '#222'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x + 18, y + 10); c.lineTo(x + 18, y + 26); c.moveTo(x + 10, y + 18); c.lineTo(x + 26, y + 18); c.stroke(); }
    if (drag && drag.kind === 'move') { const r = R.out.find(r => r.t.id === (drag.row || drag.clip.track)) || R.out[0]; c.globalAlpha = 0.85; drawClipTl(drag.clip, r, 1, drag.dx || 0); c.globalAlpha = 1; }
    c.restore();
    // en-têtes
    c.fillStyle = '#222226'; c.fillRect(0, 0, HW, TH); c.fillStyle = '#2e2e33'; c.fillRect(HW - 1, 0, 1, TH);
    for (const r of R.out) {
      const k = r.t.kind, y = r.y + r.h / 2, col = r.t.muted ? '#6d6d76' : '#cfcfd6';
      if (k === 'main' || k === 'audio') { ic(SPK, HW / 2 - 10, y - 10, 20, col, true); ic(r.t.muted ? MUT : WAVE, HW / 2 - 10, y - 10, 20, col); }
      else ic(k === 'text' ? TXT : IMG, HW / 2 - 10, y - 10, 20, '#9a9aa3');
    }
    // tête de lecture
    const px = PX(); c.fillStyle = '#fff'; c.fillRect(px - 1, 2, 2, TH - 2); c.beginPath(); c.arc(px, 6, 5, 0, 7); c.fill();
  }
  function drawClipTl(cl, r, a, dx = 0) {
    const c = tc, x0 = xOf(cl.start) + dx, x1 = xOf(cl.start + cl.dur) + dx, y = r.y, h = r.h, w = Math.max(3, x1 - x0 - (r.i ? 0 : 2));
    if (x1 < HW - 40 || x0 > TW + 40) return;
    const m = cl.media && M.media[cl.media], selc = cl.id === sel;
    c.save(); rr(x0, y, w, h, 6); c.fillStyle = cl.kind === 'color' ? cl.color : (KCOL[cl.kind === 'video' || cl.kind === 'image' ? (r.i ? 'overlay' : 'color') : cl.kind] || '#444'); c.fill(); c.clip();
    if (cl.kind === 'video' || cl.kind === 'image') {
      const th = cl.kind === 'video' ? MG.thumbs.get(cl.media) : null, img = cl.kind === 'image' ? MG.imgs.get(cl.media) : null, tw = Math.max(12, h * (m && m.w ? m.w / m.h : 1.6));
      const a0 = Math.max(x0, HW - tw), a1 = Math.min(x0 + w, TW);
      for (let xx = x0 + Math.floor((a0 - x0) / tw) * tw; xx < a1; xx += tw) {
        let src = img; if (th && th.arr.length) { const st = cl.in + ((xx + tw / 2 - x0) / pps) * cl.speed; src = th.arr[clamp(Math.round(st / th.step), 0, th.arr.length - 1)]; }
        if (src) c.drawImage(src, xx, y, tw, h);
      }
    }
    if (cl.kind === 'audio' || (cl.kind === 'video' && !r.i && m && m.hasAudio && !cl.audioOff)) {
      const pk = MG.peaks.get(cl.media);
      if (pk) {
        const audioRow = cl.kind === 'audio', top = audioRow ? y + 14 : y + h - 14, hh = audioRow ? h - 18 : 12, norm = 0.9 / Math.max(0.03, pk.max);
        c.fillStyle = audioRow ? 'rgba(170,255,210,.85)' : 'rgba(255,255,255,.55)'; c.beginPath();
        if (!audioRow) { c.fillStyle = 'rgba(0,0,0,.45)'; c.fillRect(x0, top, w, hh + 2); c.fillStyle = 'rgba(160,240,200,.85)'; }
        for (let xx = Math.max(x0, HW); xx < Math.min(x0 + w, TW); xx += 2) {
          const s = cl.in + ((xx - x0) / pps) * cl.speed, i0 = Math.floor(s * pk.rate), i1 = Math.max(i0 + 1, Math.floor((s + 2 * cl.speed / pps) * pk.rate)); let mx = 0;
          for (let i = Math.max(0, i0); i < Math.min(pk.length, i1); i++) if (pk[i] > mx) mx = pk[i];
          const v = Math.max(0.5, Math.min(1, mx * norm * cl.vol) * hh / (audioRow ? 2 : 1));
          audioRow ? c.rect(xx, top + hh / 2 - v, 1.3, v * 2) : c.rect(xx, top + hh - v, 1.3, v);
        }
        c.fill();
      }
    }
    // étiquettes
    c.font = '600 10px Poppins, system-ui, sans-serif'; c.textBaseline = 'middle'; const lx = Math.max(x0, HW) + 6;
    const lbl = cl.kind === 'text' ? (cl.text.str || '').split('\n')[0] : cl.kind === 'sticker' ? cl.text.str : cl.kind === 'audio' ? (m ? m.name : 'Son') : '';
    if (lbl) { c.fillStyle = '#fff'; c.fillText(lbl.slice(0, 40), lx, cl.kind === 'audio' ? y + 8 : y + h / 2); }
    const tags = [fmtS(cl.dur)]; if (cl.speed !== 1) tags.push(cl.speed + '×'); if ((cl.vol === 0 || cl.audioOff) && cl.kind === 'video') tags.push('muet'); if (cl.filter !== 'none') tags.push('filtre'); if (cl.fx !== 'none') tags.push('effet'); if (cl.rev) tags.push('inversé'); if (cl.crop) tags.push('recadré'); if (cl.ck && cl.ck.on) tags.push('fond vert');
    if (!r.i || cl.kind === 'video' || cl.kind === 'image') { const s = tags.join(' · '), tw2 = c.measureText(s).width + 8; c.fillStyle = 'rgba(0,0,0,.55)'; rr(lx - 2, y + 3, tw2, 14, 4); c.fill(); c.fillStyle = '#fff'; c.fillText(s, lx + 2, y + 10.5); }
    for (const k of cl.kf || []) { const kx = x0 + k.t * pps, ky = y + h - 7; c.fillStyle = '#ffcc00'; c.beginPath(); c.moveTo(kx, ky - 5); c.lineTo(kx + 5, ky); c.lineTo(kx, ky + 5); c.lineTo(kx - 5, ky); c.closePath(); c.fill(); }
    c.restore();
    rr(x0, y, w, h, 6); c.lineWidth = selc ? 2.5 : 1; c.strokeStyle = selc ? '#ff5277' : 'rgba(255,255,255,.18)'; c.stroke();
    if (selc) for (const hx of [x0, x0 + w]) { rr(hx - 7, y, 14, h, 4); c.fillStyle = '#ff5277'; c.fill(); c.fillStyle = '#fff'; c.fillRect(hx - 1, y + h / 2 - 7, 2, 14); }
  }
  function rowAt(y) { return rows().out.find(r => y >= r.y - 3 && y <= r.y + r.h + 3); }
  function clipAt(p) { const r = rowAt(p.y); if (!r) return null; const t = tOf(p.x), list = M.clips.filter(c => c.track === r.t.id && t >= c.start && t <= c.start + c.dur); return list.find(c => c.id === sel) || list[list.length - 1] || null; }
  const tpos = e => { const b = tl.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  function snapT(t, cl) {
    const lim = 10 / pps, cands = [0, T, MG.mainEnd()]; M.clips.forEach(o => { if (o !== cl) cands.push(o.start, o.start + o.dur); });
    let best = t, bd = lim; for (const k of cands) { const d = Math.abs(k - t); if (d < bd) { bd = d; best = k; } } return best;
  }
  tl.addEventListener('pointerdown', e => {
    if (!M) return; cancelAnimationFrame(inertia); inertia = 0; const p = tpos(e); ptrs.set(e.pointerId, p);
    try { tl.setPointerCapture(e.pointerId); } catch (er) { }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; clearTimeout(drag && drag.lp); drag = { kind: 'pinch', d0: Math.abs(a.x - b.x) || 1, pps0: pps }; return; }
    if (ptrs.size > 2) return;
    stop(); const base = { x0: p.x, y0: p.y, T0: T, moved: false, hist: [], t: performance.now() }, cl = cur();
    if (p.x < HW) { drag = { ...base, kind: 'head' }; return; }
    if (cl) {
      const r = rows().out.find(r => r.t.id === cl.track), x0 = xOf(cl.start), x1 = xOf(cl.start + cl.dur);
      if (r && p.y >= r.y && p.y <= r.y + r.h) {
        const o = JSON.parse(JSON.stringify(cl)), before = snap();
        if (Math.abs(p.x - x0) < 15) { drag = { ...base, kind: 'trimL', clip: cl, o, before }; return; }
        if (Math.abs(p.x - x1) < 15) { drag = { ...base, kind: 'trimR', clip: cl, o, before }; return; }
        if (p.x > x0 && p.x < x1) { drag = { ...base, kind: 'move', clip: cl, o, before, row: cl.track }; return; }
      }
    }
    drag = { ...base, kind: 'pan' }; const under = clipAt(p);
    if (under) drag.lp = setTimeout(() => { if (drag && drag.kind === 'pan' && !drag.moved) { sel = under.id; navigator.vibrate && navigator.vibrate(15); drag = { ...base, kind: 'move', clip: under, o: JSON.parse(JSON.stringify(under)), before: snap(), row: under.track, moved: true }; tools(); drawAll(); } }, 400);
  });
  tl.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId) || !drag) return; const p = tpos(e); ptrs.set(e.pointerId, p);
    if (drag.kind === 'pinch') { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()]; pps = clamp(drag.pps0 * (Math.abs(a.x - b.x) || 1) / drag.d0, 8, 600); drawAll(); return; }
    const dx = p.x - drag.x0; if (Math.abs(dx) > 6 || Math.abs(p.y - drag.y0) > 6) { if (!drag.moved) clearTimeout(drag.lp); drag.moved = true; }
    if (!drag.moved) return;
    const cl = drag.clip, o = drag.o, dt = dx / pps;
    if (drag.kind === 'pan') { drag.hist.push({ x: p.x, t: performance.now() }); if (drag.hist.length > 6) drag.hist.shift(); setT(drag.T0 - dt, true); return; }
    if (drag.kind === 'move') {
      const r = rowAt(p.y), kindOf = t => t.kind, want = cl.kind === 'audio' ? 'audio' : (cl.kind === 'text' || cl.kind === 'sticker') ? 'text' : null;
      if (cl.track === MG.mainId()) { drag.dx = dx; }
      else {
        cl.start = Math.max(0, snapT(o.start + dt, cl)); if (Math.abs((o.start + dt) - cl.start) < 1e-9 || true) { const e2 = snapT(cl.start + cl.dur, cl) - cl.dur; if (Math.abs(e2 - cl.start) < 10 / pps && e2 >= 0) cl.start = e2; }
        if (r && r.i && (want ? kindOf(r.t) === want : kindOf(r.t) === 'overlay')) drag.row = r.t.id;
        drag.dx = 0;
      }
      drawAll(); return;
    }
    const src = MG.srcLen(cl), main = cl.track === MG.mainId(), sp = cl.speed;
    if (drag.kind === 'trimL') {
      let d = dt; const tgt = snapT((main ? o.start : o.start) + d, cl); if (Math.abs(tgt - (o.start + d)) < 10 / pps) d = tgt - o.start;
      if (cl.kind === 'video' || cl.kind === 'audio') d = Math.max(d, -o.in / sp); if (!main) d = Math.max(d, -o.start); d = Math.min(d, o.dur - 0.1);
      cl.in = (cl.kind === 'video' || cl.kind === 'audio') ? o.in + d * sp : o.in; cl.dur = o.dur - d; if (!main) cl.start = o.start + d;
      cl.kf = (o.kf || []).map(k => ({ ...k, t: k.t - d })).filter(k => k.t >= -1e-6 && k.t <= cl.dur + 1e-6);
    } else if (drag.kind === 'trimR') {
      let e2 = o.start + o.dur + dt; const tgt = snapT(e2, cl); if (Math.abs(tgt - e2) < 10 / pps) e2 = tgt;
      cl.dur = clamp(e2 - o.start, 0.1, isFinite(src) ? (src - o.in) / sp : 3600); cl.kf = (o.kf || []).filter(k => k.t <= cl.dur + 1e-6);
    }
    MG.layout(); drawAll();
  });
  function tEnd(e) {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); const d = drag; if (!d) return;
    if (d.kind === 'pinch') { if (!ptrs.size) drag = null; return; } if (ptrs.size) return;
    clearTimeout(d.lp); drag = null;
    if (d.kind === 'head') { const r = rowAt(d.y0); if (r && (r.t.kind === 'main' || r.t.kind === 'audio')) { const b = snap(); r.t.muted = !r.t.muted; commit(b); toast(r.t.muted ? 'Piste muette' : 'Son de la piste activé'); } return; }
    if (d.kind === 'pan') {
      if (!d.moved) return tap({ x: d.x0, y: d.y0 });
      const hs = d.hist; let v = 0; if (hs.length > 1) { const a = hs[0], b = hs[hs.length - 1]; if (b.t - a.t > 0 && performance.now() - b.t < 80) v = (b.x - a.x) / (b.t - a.t); }
      let last = performance.now(); const step = () => { const now = performance.now(), dt = now - last; last = now; v *= Math.pow(0.994, dt); if (Math.abs(v) < 0.02) { inertia = 0; return; } setT(T - v * dt / pps); inertia = requestAnimationFrame(step); }; inertia = requestAnimationFrame(step);
      return;
    }
    if (d.kind === 'move') {
      const cl = d.clip;
      if (!d.moved) { drawAll(); return; }
      if (cl.track === MG.mainId()) {
        const td = d.o.start + d.o.dur / 2 + (d.dx || 0) / pps, others = MG.mains().filter(c => c !== cl);
        const idx = others.filter(c => c.start + c.dur / 2 < td).length;
        M.clips.splice(M.clips.indexOf(cl), 1);
        const ref = others[idx]; M.clips.splice(ref ? M.clips.indexOf(ref) : (others.length ? M.clips.indexOf(others[others.length - 1]) + 1 : M.clips.length), 0, cl);
      } else { cl.track = d.row; MG.prune(); }
      commit(d.before); return;
    }
    if (d.kind === 'trimL' || d.kind === 'trimR') commit(d.before);
  }
  tl.addEventListener('pointerup', tEnd); tl.addEventListener('pointercancel', e => { if (drag && drag.kind === 'move' && drag.before) { restore(drag.before); } ptrs.delete(e.pointerId); drag = null; });
  tl.addEventListener('wheel', e => {
    if (!M) return; e.preventDefault(); stop();
    if (e.ctrlKey || e.metaKey) pps = clamp(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 8, 600); else setT(T + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) / pps);
    drawAll();
  }, { passive: false });
  function tap(p) {
    const R = rows(), mr = R.out[0], ms = MG.mains();
    if (p.y >= mr.y && p.y <= mr.y + mr.h) {
      const ax = Math.max(xOf(MG.mainEnd()) + 12, HW + 8); if (p.x >= ax && p.x <= ax + 36) return mediaSheet('main');
      for (let i = 0; i < ms.length - 1; i++) { const A = ms[i], d = MG.transD(A, ms[i + 1]), x = xOf(A.start + A.dur - d / 2); if (Math.abs(p.x - x) < 14) return transSheet(A); }
    }
    if (p.y < RUL) { setT(tOf(p.x)); return; }
    const h = clipAt(p); sel = h ? h.id : null; tools(); drawAll();
  }

  /* ======================= Gestes sur l'aperçu ======================= */
  const vptrs = new Map(); let vd = null, lastTap = 0;
  const vpos = e => { const b = view.getBoundingClientRect(); return { x: (e.clientX - b.left) * dpr, y: (e.clientY - b.top) * dpr }; };
  function hitView(p) {
    const W = view.width, H = view.height, tracks = M.tracks.filter(t => t.kind !== 'audio').reverse();
    for (const tr of tracks) for (const cl of M.clips.filter(c => c.track === tr.id).reverse()) {
      if (T < cl.start || T >= cl.start + cl.dur) continue; const g = MG.geom(cl, T, W, H);
      const dx = p.x - g.cx, dy = p.y - g.cy, lx = dx * Math.cos(-g.r) - dy * Math.sin(-g.r), ly = dx * Math.sin(-g.r) + dy * Math.cos(-g.r);
      if (Math.abs(lx) <= g.w / 2 && Math.abs(ly) <= g.h / 2) return cl;
    }
    return null;
  }
  view.addEventListener('pointerdown', e => {
    if (!M) return; stop();
    if (cropEd) return cropDown(e);
    if (panel) { if (picking) pickAt(vpos(e)); return; }
    const p = vpos(e); vptrs.set(e.pointerId, p); try { view.setPointerCapture(e.pointerId); } catch (er) { }
    const cl = cur();
    if (vptrs.size === 2 && cl && MG.visual(cl)) { const [a, b] = [...vptrs.values()], f = MG.tfAt(cl, T - cl.start); vd = { kind: 'pinch', cl, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, a0: Math.atan2(b.y - a.y, b.x - a.x), f, before: vd && vd.before || snap() }; return; }
    if (vptrs.size > 1) return;
    if (cl && MG.visual(cl) && T >= cl.start && T < cl.start + cl.dur) {
      const g = MG.geom(cl, T, view.width, view.height), hx = g.cx + Math.cos(g.r) * g.w / 2 - Math.sin(g.r) * g.h / 2, hy = g.cy + Math.sin(g.r) * g.w / 2 + Math.cos(g.r) * g.h / 2;
      if (Math.hypot(p.x - hx, p.y - hy) < 22 * dpr) { vd = { kind: 'scale', cl, g, f: MG.tfAt(cl, T - cl.start), d0: Math.hypot(p.x - g.cx, p.y - g.cy) || 1, a0: Math.atan2(p.y - g.cy, p.x - g.cx), before: snap() }; return; }
    }
    const h = hitView(p), now = performance.now();
    if (h && h.id === sel && (h.kind === 'text') && now - lastTap < 320) { lastTap = 0; vd = null; return textSheet(h); }
    lastTap = now;
    if (h) { if (h.id !== sel) { sel = h.id; tools(); } vd = { kind: 'move', cl: h, p0: p, f: MG.tfAt(h, T - h.start), before: snap() }; }
    else { if (sel) { sel = null; tools(); } vd = null; }
    drawAll();
  });
  view.addEventListener('pointermove', e => {
    if (cropEd) return cropMove(e);
    if (!vptrs.has(e.pointerId) || !vd) return; const p = vpos(e); vptrs.set(e.pointerId, p);
    const W = view.width, H = view.height, cl = vd.cl, lt = T - cl.start;
    if (vd.kind === 'move' && vptrs.size === 1) {
      let x = vd.f.x + (p.x - vd.p0.x) / W, y = vd.f.y + (p.y - vd.p0.y) / H; guides = {};
      if (Math.abs(x - 0.5) * W < 8 * dpr) { x = 0.5; guides.x = 1; } if (Math.abs(y - 0.5) * H < 8 * dpr) { y = 0.5; guides.y = 1; }
      MG.setTf(cl, lt, { x, y });
    } else if (vd.kind === 'pinch' && vptrs.size === 2) {
      const [a, b] = [...vptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(b.y - a.y, b.x - a.x);
      let r = vd.f.r + (an - vd.a0) * 180 / Math.PI; const rs = Math.round(r / 90) * 90; if (Math.abs(r - rs) < 4) r = rs;
      MG.setTf(cl, lt, { s: clamp(vd.f.s * d / vd.d0, 0.05, 12), r });
    } else if (vd.kind === 'scale') {
      const g = vd.g, d = Math.hypot(p.x - g.cx, p.y - g.cy), an = Math.atan2(p.y - g.cy, p.x - g.cx);
      let r = vd.f.r + (an - vd.a0) * 180 / Math.PI; const rs = Math.round(r / 90) * 90; if (Math.abs(r - rs) < 4) r = rs;
      MG.setTf(cl, lt, { s: clamp(vd.f.s * d / vd.d0, 0.05, 12), r });
    }
    drawAll();
  });
  function vEnd(e) { if (cropEd) { vptrs.delete(e.pointerId); cropEd.drag = null; return; } if (!vptrs.has(e.pointerId)) return; vptrs.delete(e.pointerId); if (vptrs.size) { if (vd && vd.kind === 'pinch') vd = { kind: 'none', before: vd.before }; return; } guides = null; if (vd && vd.before) commit(vd.before); vd = null; drawAll(); }
  view.addEventListener('pointerup', vEnd); view.addEventListener('pointercancel', vEnd);
  view.addEventListener('wheel', e => { const cl = cur(); if (!M || panel || !cl || !MG.visual(cl) || T < cl.start || T >= cl.start + cl.dur) return; e.preventDefault(); const b = snap(), f = MG.tfAt(cl, T - cl.start); MG.setTf(cl, T - cl.start, { s: clamp(f.s * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 0.05, 12) }); commit(b); }, { passive: false });

  /* ======================= Ajouts ======================= */
  function pickFiles(accept, multiple = true) {
    return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.style.display = 'none'; document.body.appendChild(i); i.onchange = () => { res([...i.files]); i.remove(); }; i.click(); });
  }
  async function addBlobs(list, target, meta) {
    const before = snap(), prog = PA.progress('Import des médias…'); let n = 0, last = null;
    try {
      for (const [blob, name] of list) {
        let id; try { id = await MG.addMedia(blob, name); } catch (e) { toast(`« ${name} » : ${e.message || 'illisible'}`); continue; }
        const m = M.media[id], dur = m.kind === 'image' ? 3 : m.dur;
        if (m.kind === 'audio') last = addAudioClip(id, T, dur);
        else if (target === 'main') {
          MG.layout(); const ms = MG.mains(), at = ms.find(c => T >= c.start && T < c.start + c.dur);
          const cl = MG.newClip({ kind: m.kind, media: id, track: MG.mainId(), dur });
          M.clips.splice(at ? M.clips.indexOf(at) + 1 : (ms.length ? M.clips.indexOf(ms[ms.length - 1]) + 1 : M.clips.length), 0, cl); last = cl; MG.layout(); T = at ? cl.start : (n === 0 ? cl.start : T);
        } else {
          const cl = MG.newClip({ kind: m.kind, media: id, start: T, dur, tf: { x: 0.5, y: 0.5, s: 0.55, r: 0 } }); cl.track = MG.freeTrack('overlay', T, dur); M.clips.push(cl); last = cl;
        }
        prog.set(++n / list.length);
      }
    } finally { prog.close(); }
    if (last && meta && meta.src) last.src = meta.src;
    if (last) { sel = last.id; commit(before); toast(meta && meta.src ? 'Animation ajoutée au montage' : n > 1 ? `${n} médias ajoutés` : 'Média ajouté'); }
  }
  function addAudioClip(id, start, dur, name) { const cl = MG.newClip({ kind: 'audio', media: id, start, dur }); cl.track = MG.freeTrack('audio', start, dur); M.clips.push(cl); return cl; }
  async function addFiles(target, accept) { const fs = await pickFiles(accept || 'video/*,image/*'); if (fs.length) await addBlobs(fs.map(f => [f, f.name]), target); }
  function mediaSheet(target) {
    PA.openSheet(`<h3>${target === 'main' ? 'Ajouter à la piste principale' : 'Incrustation (image dans l\'image)'}</h3>
      <button class="mi" data-a="files">${icon('image')}<span>Vidéos et photos de l'appareil</span><small>plusieurs à la fois</small></button>
      <button class="mi" data-a="cam">${icon('camera')}<span>Filmer ou photographier</span></button>
      <button class="mi" data-a="anims">${icon('layers')}<span>Mes animations Pixanim</span><small>image par image et rigs</small></button>
      <button class="mi" data-a="films">${icon('film')}<span>Mes films Pixanim</span><small>films déjà créés</small></button>
      ${target === 'main' ? `<button class="mi" data-a="color">${icon('rect')}<span>Fond de couleur</span><small>pour un titre ou une transition</small></button>` : ''}`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a; PA.closeSheet();
        if (a === 'files') addFiles(target);
        if (a === 'cam') { const f = await PA.pickFile('video/*,image/*', 'environment'); if (f) addBlobs([[f, f.name]], target); }
        if (a === 'films') filmsSheet(target);
        if (a === 'anims') animSheet2(target);
        if (a === 'color') { const before = snap(); MG.layout(); const ms = MG.mains(), at = ms.find(c => T >= c.start && T < c.start + c.dur), cl = MG.newClip({ kind: 'color', color: '#111111', track: MG.mainId(), dur: 3 }); M.clips.splice(at ? M.clips.indexOf(at) + 1 : M.clips.length, 0, cl); sel = cl.id; commit(before); colorClipSheet(cl); }
      };
    });
  }
  async function filmsSheet(target) {
    const ms = (await PA.DB.all('movies')).filter(m => m.ext === 'mp4' || m.ext === 'webm').sort((a, b) => b.created - a.created);
    if (!ms.length) return toast('Aucun film vidéo : créez d\'abord un film MP4 depuis une animation');
    PA.openSheet(`<h3>Mes films Pixanim</h3><div class="mfilms">${ms.map(m => `<button data-id="${esc(m.id)}"><img src="${m.thumb || ''}" alt=""><span>${esc(m.name)}</span></button>`).join('')}</div>`, s => {
      s.onclick = async e => { const b = e.target.closest('[data-id]'); if (!b) return; PA.closeSheet(); const m = ms.find(x => x.id === b.dataset.id); await addBlobs([[m.blob, m.name + '.' + m.ext]], target); };
    });
  }
  function audioSheet() {
    PA.openSheet(`<h3>Audio</h3>
      <button class="mi" data-a="music">${icon('music')}<span>Musique ou fichier audio</span><small>MP3, WAV, M4A…</small></button>
      <button class="mi" data-a="extract">${icon('video')}<span>Son d'une vidéo</span><small>extrait la piste audio</small></button>
      <button class="mi" data-a="voice">${icon('mic')}<span>Voix off</span><small>enregistre pendant la lecture</small></button>
      <h4 class="msub">Effets sonores</h4><div class="chips">${Object.entries(MG.SFX).map(([k, n]) => `<button data-sfx="${k}">${n}</button>`).join('')}</div>`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-a],[data-sfx]'); if (!b) return; PA.closeSheet();
        if (b.dataset.sfx) { const blob = await MG.makeSfx(b.dataset.sfx); return addBlobs([[blob, MG.SFX[b.dataset.sfx] + '.wav']], 'audio'); }
        const a = b.dataset.a;
        if (a === 'music') { const fs = await pickFiles('audio/*', true); if (fs.length) addBlobs(fs.map(f => [f, f.name]), 'audio'); }
        if (a === 'extract') { const fs = await pickFiles('video/*', false); if (fs.length) { const f = fs[0], before = snap(); const prog = PA.progress('Extraction du son…'); let id; try { id = await MG.addMedia(f, f.name); } catch (er) { prog.close(); return toast(er.message); } prog.close(); if (!MG.bufs.get(id)) return toast('Cette vidéo n\'a pas de son lisible'); const cl = addAudioClip(id, T, M.media[id].dur); sel = cl.id; commit(before); toast('Son extrait'); } }
        if (a === 'voice') voiceOver();
      };
    });
  }
  async function voiceOver() {
    if (rec) return rec.stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast('Micro indisponible ici');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return toast('Accès au micro refusé'); }
    const r = new MediaRecorder(stream), chunks = [], start = T; r.ondataavailable = e => e.data.size && chunks.push(e.data); r.start(250);
    $('#mgRec').hidden = false; scr.classList.add('recording'); if (!playing && MG.total() > T + 0.1) play(); toast('Enregistrement… touchez ● pour arrêter', 2500);
    rec = { stop: () => new Promise(res => { r.onstop = async () => { stream.getTracks().forEach(t => t.stop()); rec = null; $('#mgRec').hidden = true; scr.classList.remove('recording'); stop(); const b = new Blob(chunks, { type: r.mimeType || 'audio/webm' }); const n = M.clips.filter(c => c.kind === 'audio').length + 1; await addBlobs([[b, 'Voix off ' + n]], 'audio'); res(); }; r.stop(); }) };
  }
  async function addText(sticker) {
    const before = snap(), base = { font: 'Poppins', size: 64, color: '#ffffff', bg: null, stroke: '#000000', shadow: true, bold: true, align: 'center' };
    const cl = MG.newClip({ kind: sticker ? 'sticker' : 'text', start: T, dur: 3, text: sticker ? { ...base, str: sticker, size: 150, stroke: null, shadow: false } : { ...base, str: 'Votre texte' }, tf: { x: 0.5, y: sticker ? 0.4 : 0.78, s: 1, r: 0 }, anim: { in: sticker ? 'bounce' : 'fade', out: 'fade', d: 0.4 } });
    cl.track = MG.freeTrack('text', T, 3); M.clips.push(cl); sel = cl.id; commit(before);
    if (!sticker) textSheet(cl);
  }

  /* ======================= Opérations sur les clips ======================= */
  function split(cl) {
    const lt = T - cl.start; if (lt < 0.05 || lt > cl.dur - 0.05) return toast('Placez la tête de lecture à l\'intérieur du clip');
    const before = snap(), b = JSON.parse(JSON.stringify(cl)); b.id = uid();
    b.in = cl.in + lt * cl.speed; b.dur = cl.dur - lt; b.start = cl.start + lt; b.kf = (cl.kf || []).map(k => ({ ...k, t: k.t - lt })).filter(k => k.t >= 0);
    b.anim = { ...cl.anim, in: 'none' }; b.fin = 0; cl.anim = { ...cl.anim, out: 'none' }; cl.fout = 0; b.trans = cl.trans; cl.trans = { type: 'none', d: 0.5 };
    if (cl.kf && cl.kf.length) { const k = { ...MG.tfAt(cl, lt), t: lt }; cl.kf = cl.kf.filter(x => x.t < lt); cl.kf.push(k); b.kf.unshift({ ...k, t: 0 }); }
    cl.dur = lt; M.clips.splice(M.clips.indexOf(cl) + 1, 0, b); sel = b.id; commit(before); toast('Clip divisé');
  }
  function duplicate(cl) {
    const before = snap(), b = JSON.parse(JSON.stringify(cl)); b.id = uid();
    if (cl.track === MG.mainId()) M.clips.splice(M.clips.indexOf(cl) + 1, 0, b);
    else { b.start = cl.start + cl.dur; b.track = MG.freeTrack(M.tracks.find(t => t.id === cl.track).kind, b.start, b.dur); M.clips.push(b); }
    sel = b.id; commit(before); toast('Clip dupliqué');
  }
  function remove(cl) { const before = snap(); M.clips.splice(M.clips.indexOf(cl), 1); sel = null; MG.prune(); commit(before); }
  async function freeze(cl) {
    if (T < cl.start || T >= cl.start + cl.dur) return toast('Placez la tête de lecture sur le clip');
    const prog = PA.progress('Capture de l\'image…'); let blob; try { blob = await MG.grabFrame(cl, T); } finally { prog.close(); }
    const before = snap(), id = await MG.addMedia(blob, 'Image figée.png'), lt = T - cl.start;
    const fr = MG.newClip({ ...JSON.parse(JSON.stringify(cl)), id: uid(), kind: 'image', media: id, in: 0, speed: 1, dur: 2, kf: [], anim: { in: 'none', out: 'none', d: 0.5 }, trans: { type: 'none', d: 0.5 }, tf: { ...MG.tfAt(cl, lt) } });
    delete fr.tf.o; delete fr.tf.t;
    if (cl.track === MG.mainId()) {
      if (lt > 0.05 && lt < cl.dur - 0.05) { const b = JSON.parse(JSON.stringify(cl)); b.id = uid(); b.in = cl.in + lt * cl.speed; b.dur = cl.dur - lt; b.kf = []; b.anim = { ...cl.anim, in: 'none' }; cl.anim = { ...cl.anim, out: 'none' }; b.trans = cl.trans; cl.trans = { type: 'none', d: 0.5 }; cl.dur = lt; M.clips.splice(M.clips.indexOf(cl) + 1, 0, fr, b); }
      else M.clips.splice(M.clips.indexOf(cl) + (lt <= 0.05 ? 0 : 1), 0, fr);
    } else { fr.start = T; fr.track = MG.freeTrack('overlay', T, 2); M.clips.push(fr); }
    sel = fr.id; commit(before); toast('Image figée ajoutée (2 s)');
  }
  function extractAudio(cl) {
    const m = M.media[cl.media]; if (!m || !MG.bufs.get(cl.media)) return toast('Ce clip n\'a pas de son');
    const before = snap(), a = MG.newClip({ kind: 'audio', media: cl.media, start: cl.start, in: cl.in, dur: cl.dur, speed: cl.speed, vol: cl.vol, fin: cl.fin, fout: cl.fout });
    a.track = MG.freeTrack('audio', a.start, a.dur); M.clips.push(a); cl.audioOff = true; sel = a.id; commit(before); toast('Son séparé sur une piste audio');
  }
  function switchLayer(cl) {
    const before = snap();
    if (cl.track === MG.mainId()) { MG.layout(); const st = cl.start; M.clips.splice(M.clips.indexOf(cl), 1); cl.start = st; cl.trans = { type: 'none', d: 0.5 }; cl.tf = { ...cl.tf, s: cl.tf.s * 0.55 }; cl.track = MG.freeTrack('overlay', st, cl.dur); M.clips.push(cl); toast('Clip placé en incrustation'); }
    else { M.clips.splice(M.clips.indexOf(cl), 1); MG.layout(); const ms = MG.mains(), at = ms.find(c => T >= c.start && T < c.start + c.dur); cl.track = MG.mainId(); cl.tf = { x: 0.5, y: 0.5, s: 1, r: 0 }; M.clips.splice(at ? M.clips.indexOf(at) + 1 : M.clips.length, 0, cl); MG.prune(); toast('Clip placé sur la piste principale'); }
    commit(before);
  }
  function fitFill(cl) {
    const before = snap(), [bw, bh] = MG.baseSize(cl), cover = Math.max(M.w / bw, M.h / bh), f = MG.tfAt(cl, T - cl.start);
    const fill = Math.abs(f.s - cover) > 0.01; MG.setTf(cl, T - cl.start, { s: fill ? cover : 1, x: 0.5, y: 0.5 }); commit(before); toast(fill ? 'Remplir le cadre' : 'Ajuster au cadre');
  }
  function toggleKf() {
    const cl = cur(); if (!cl || !MG.visual(cl)) return; const lt = T - cl.start; if (lt < 0 || lt > cl.dur) return;
    const before = snap(), i = cl.kf.findIndex(k => Math.abs(k.t - lt) < 0.04);
    if (i >= 0) { const k = cl.kf[i]; cl.kf.splice(i, 1); if (!cl.kf.length) { cl.tf = { x: k.x, y: k.y, s: k.s, r: k.r }; cl.op = k.o; } toast('Image clé supprimée'); }
    else { cl.kf.push({ ...MG.tfAt(cl, lt), t: lt }); cl.kf.sort((a, b) => a.t - b.t); toast(cl.kf.length === 1 ? 'Image clé ajoutée : déplacez la tête de lecture puis modifiez le clip' : 'Image clé ajoutée'); }
    commit(before);
  }

  /* ======================= Panneaux de réglage ======================= */
  function slider(id, label, min, max, step, val, f) { return `<div class="fld"><span>${label} <b id="${id}L">${f(val)}</b></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`; }
  function bindSl(s, id, f, set) { const r = $('#' + id, s); PA.paintRange(r); r.oninput = () => { $('#' + id + 'L', s).textContent = f(+r.value); PA.paintRange(r); set(+r.value); drawAll(); }; }
  const live = (html, bind) => { const before = snap(); PA.openSheet(html, bind, () => commit(before)); };
  const chips = (obj, on, attr = 'v') => `<div class="chips">${Object.entries(obj).map(([k, n]) => `<button data-${attr}="${k}" class="${k === on ? 'on' : ''}">${Array.isArray(n) ? n[0] : n}</button>`).join('')}</div>`;
  const pickChip = (s, sel2, fn, attr = 'v') => { s.querySelectorAll(`${sel2} [data-${attr}]`).forEach(b => b.onclick = () => { s.querySelectorAll(`${sel2} [data-${attr}]`).forEach(x => x.classList.toggle('on', x === b)); fn(b.dataset[attr]); drawAll(); }); };
  function speedSheet(cl) {
    const used = cl.dur * cl.speed;
    live(`<h3>Vitesse</h3><div class="chips" id="spP">${[0.25, 0.5, 1, 1.5, 2, 3, 5].map(v => `<button data-v="${v}" class="${v === cl.speed ? 'on' : ''}">${String(v).replace('.', ',')}×</button>`).join('')}</div>
      ${slider('spS', 'Vitesse', 10, 1000, 5, Math.round(cl.speed * 100), v => (v / 100).toFixed(2).replace('.', ',') + '×')}<p class="hint">Durée obtenue : <b id="spD">${fmtS(cl.dur)}</b>. Le son suit la vitesse.</p>`, s => {
      const set = v => { cl.speed = clamp(v, 0.1, 10); cl.dur = Math.max(0.1, used / cl.speed); cl.kf = []; MG.layout(); $('#spD', s).textContent = fmtS(cl.dur); };
      bindSl(s, 'spS', v => (v / 100).toFixed(2).replace('.', ',') + '×', v => set(v / 100));
      pickChip(s, '#spP', v => { set(+v); const r = $('#spS', s); r.value = Math.round(v * 100); r.oninput(); });
    });
  }
  function volumeSheet(cl) {
    live(`<h3>Volume</h3>${slider('vV', 'Volume', 0, 200, 5, Math.round(cl.vol * 100), v => v + ' %')}
      ${slider('vI', 'Fondu d\'entrée du son', 0, Math.min(5, cl.dur / 2).toFixed(1), 0.1, cl.fin || 0, v => fmtS(v))}${slider('vO', 'Fondu de sortie du son', 0, Math.min(5, cl.dur / 2).toFixed(1), 0.1, cl.fout || 0, v => fmtS(v))}
      ${cl.audioOff ? '<button class="mi" id="vOn">' + icon('volume') + '<span>Réactiver le son d\'origine de la vidéo</span></button>' : ''}`, s => {
      bindSl(s, 'vV', v => v + ' %', v => { cl.vol = v / 100; }); bindSl(s, 'vI', fmtS, v => { cl.fin = v; }); bindSl(s, 'vO', fmtS, v => { cl.fout = v; });
      const on = $('#vOn', s); if (on) on.onclick = () => { cl.audioOff = false; PA.closeSheet(); };
    });
  }
  function animSheet(cl) {
    const A = cl.anim, list = { ...MG.ANIMS }; if (cl.kind !== 'text') delete list.type; let side = 'in';
    live(`<h3>Animations</h3><div class="seg" id="anS"><button data-s="in" class="on">Entrée</button><button data-s="out">Sortie</button></div><div id="anL">${chips(list, A.in)}</div>
      ${slider('anD', 'Durée', 0.1, 3, 0.1, A.d, fmtS)}`, s => {
      const bindL = () => pickChip(s, '#anL', v => { A[side] = v; });
      $('#anS', s).onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; side = b.dataset.s; $$('#anS button', s).forEach(x => x.classList.toggle('on', x === b)); $('#anL', s).innerHTML = chips(list, A[side]); bindL(); };
      bindL(); bindSl(s, 'anD', fmtS, v => { A.d = v; });
    });
  }
  function fxSheet(cl) { live(`<h3>Effets</h3>${chips(MG.FX, cl.fx)}<p class="hint">Les effets s'appliquent pendant toute la durée du clip.</p>`, s => pickChip(s, '.chips', v => { cl.fx = v; })); }
  function filterSheet(cl) {
    live(`<h3>Filtres</h3>${chips(MG.FILTERS, cl.filter)}${slider('fiI', 'Intensité', 0, 100, 5, cl.fi ?? 100, v => v + ' %')}
      <button class="mi" id="fiAll">${icon('check')}<span>Appliquer à tous les clips de la piste principale</span></button>`, s => {
      pickChip(s, '.chips', v => { cl.filter = v; }); bindSl(s, 'fiI', v => v + ' %', v => { cl.fi = v; });
      $('#fiAll', s).onclick = () => { MG.mains().forEach(c => { c.filter = cl.filter; c.fi = cl.fi; }); toast('Filtre appliqué à toute la piste'); PA.closeSheet(); };
    });
  }
  function adjustSheet(cl) {
    const A = cl.adj, L = [['b', 'Luminosité', -100, 100], ['c', 'Contraste', -100, 100], ['s', 'Saturation', -100, 100], ['warm', 'Température', -100, 100], ['h', 'Teinte', -180, 180], ['vig', 'Vignette', 0, 100], ['blur', 'Flou', 0, 100]];
    live(`<h3>Ajuster <button class="lnk" id="adR">Réinitialiser</button></h3>${L.map(([k, n, a, b]) => slider('ad' + k, n, a, b, 1, A[k] || 0, v => (v > 0 && a < 0 ? '+' : '') + v)).join('')}`, s => {
      L.forEach(([k, , a]) => bindSl(s, 'ad' + k, v => (v > 0 && a < 0 ? '+' : '') + v, v => { A[k] = v; }));
      $('#adR', s).onclick = () => { L.forEach(([k]) => { A[k] = 0; const r = $('#ad' + k, s); r.value = 0; r.oninput(); }); };
    });
  }
  function opacitySheet(cl) {
    const lt = T - cl.start, f = MG.tfAt(cl, lt);
    live(`<h3>Opacité</h3>${slider('opV', 'Opacité', 0, 100, 1, Math.round(f.o * 100), v => v + ' %')}${cl.kf.length ? '<p class="hint">Ce clip a des images clés : la valeur est enregistrée à la position de la tête de lecture.</p>' : ''}`, s => bindSl(s, 'opV', v => v + ' %', v => MG.setTf(cl, lt, { o: v / 100 })));
  }
  function transSheet(A) {
    sel = null; tools();
    live(`<h3>Transition</h3>${chips(MG.TRANS, A.trans.type)}${slider('trD', 'Durée', 0.1, 2, 0.1, A.trans.d, fmtS)}
      <button class="mi" id="trAll">${icon('check')}<span>Appliquer à toutes les transitions</span></button>`, s => {
      const pv = () => { const ms = MG.mains(), B = ms[ms.indexOf(A) + 1]; MG.layout(); if (B) T = Math.max(0, B.start - 0.4); };
      pickChip(s, '.chips', v => { A.trans.type = v; pv(); }); bindSl(s, 'trD', fmtS, v => { A.trans.d = v; pv(); });
      $('#trAll', s).onclick = () => { MG.mains().forEach((c, i, a) => { if (i < a.length - 1) c.trans = { ...A.trans }; }); toast('Transition appliquée partout'); PA.closeSheet(); };
      pv();
    });
  }
  function textSheet(cl) {
    const X = cl.text, fonts = PA.Tools.FONTS;
    const sw = (id, val, none) => `<div class="swr" id="${id}">${none ? `<button data-c="" class="${!val ? 'on' : ''} none" aria-label="Aucun">${icon('close')}</button>` : ''}${COLORS.map(c => `<button data-c="${c}" class="${c === val ? 'on' : ''}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>`;
    live(`<h3>Texte</h3><textarea id="txS" class="mtxt" rows="2">${esc(X.str)}</textarea>
      <div class="chips" id="txF">${fonts.map(([f, n]) => `<button data-v="${esc(f)}" class="${f === X.font ? 'on' : ''}" style="font-family:'${f}'">${n}</button>`).join('')}</div>
      <h4 class="msub">Couleur</h4>${sw('txC', X.color)}<h4 class="msub">Fond</h4>${sw('txB', X.bg, true)}<h4 class="msub">Contour</h4>${sw('txK', X.stroke, true)}
      <div class="chips" id="txO"><button data-v="bold" class="${X.bold ? 'on' : ''}">Gras</button><button data-v="shadow" class="${X.shadow ? 'on' : ''}">Ombre</button></div>
      <div class="seg" id="txA">${[['left', 'Gauche'], ['center', 'Centre'], ['right', 'Droite']].map(([v, n]) => `<button data-v="${v}" class="${X.align === v ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${slider('txZ', 'Taille', 16, 240, 2, X.size, v => v + ' px')}`, s => {
      const ta = $('#txS', s); ta.oninput = () => { X.str = ta.value || ' '; drawAll(); }; setTimeout(() => { ta.focus(); ta.select(); }, 60);
      pickChip(s, '#txF', v => { X.font = v; });
      [['#txC', 'color'], ['#txB', 'bg'], ['#txK', 'stroke']].forEach(([q, k]) => $(q, s).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; X[k] = b.dataset.c || null; $$(q + ' button', s).forEach(x => x.classList.toggle('on', x === b)); drawAll(); });
      $('#txO', s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; X[b.dataset.v] = !X[b.dataset.v]; b.classList.toggle('on', X[b.dataset.v]); drawAll(); };
      $('#txA', s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; X.align = b.dataset.v; $$('#txA button', s).forEach(x => x.classList.toggle('on', x === b)); drawAll(); };
      bindSl(s, 'txZ', v => v + ' px', v => { X.size = v; });
    });
  }
  function colorClipSheet(cl) { live(`<h3>Couleur du fond</h3><div class="swr" id="ccS">${COLORS.map(c => `<button data-c="${c}" class="${c === cl.color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div>`, s => $('#ccS', s).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; cl.color = b.dataset.c; $$('#ccS button', s).forEach(x => x.classList.toggle('on', x === b)); drawAll(); }); }
  function stickerSheet() { PA.openSheet(`<h3>Autocollants</h3><div class="emo">${EMOJI.map(e => `<button data-e="${e}">${e}</button>`).join('')}</div>`, s => s.onclick = e => { const b = e.target.closest('[data-e]'); if (!b) return; PA.closeSheet(); addText(b.dataset.e); }); }
  function ratioSheet() {
    live(`<h3>Format</h3><div class="ratios">${Object.entries(MG.RATIOS).map(([k, [w, h]]) => `<button data-v="${k}" class="${k === M.ratio ? 'on' : ''}"><i style="width:${w > h ? 44 : Math.round(44 * w / h)}px;height:${w > h ? Math.round(44 * h / w) : 44}px"></i>${k}</button>`).join('')}</div>`, s => {
      s.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { $$('.ratios button', s).forEach(x => x.classList.toggle('on', x === b)); M.ratio = b.dataset.v; [M.w, M.h] = MG.RATIOS[M.ratio]; fitView(); });
    });
  }
  function bgSheet() {
    live(`<h3>Arrière-plan</h3><div class="seg" id="bgM"><button data-v="blur" class="${M.bg.mode === 'blur' ? 'on' : ''}">Flou de la vidéo</button><button data-v="color" class="${M.bg.mode === 'color' ? 'on' : ''}">Couleur unie</button></div>
      <h4 class="msub">Couleur</h4><div class="swr" id="bgC">${COLORS.map(c => `<button data-c="${c}" class="${c === M.bg.color ? 'on' : ''}" style="background:${c}"></button>`).join('')}</div><p class="hint">L'arrière-plan apparaît quand la vidéo ne remplit pas tout le cadre.</p>`, s => {
      $('#bgM', s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; M.bg.mode = b.dataset.v; $$('#bgM button', s).forEach(x => x.classList.toggle('on', x === b)); drawAll(); };
      $('#bgC', s).onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; M.bg.color = b.dataset.c; $$('#bgC button', s).forEach(x => x.classList.toggle('on', x === b)); drawAll(); };
    });
  }


  /* ======================= Panneau intégré (recadrage, fond vert) ======================= */
  /* Remplace la timeline et la barre d'outils : l'aperçu reste visible et utilisable. */
  function openPanel(title, html, bind, o = {}) {
    stop(); PA.closeSheet(); if (panel) closePanel(false);
    const p = $('#mgPanel');
    p.innerHTML = `<div class="mph"><button class="ib" data-p="x" aria-label="Annuler">${icon('close')}</button><b>${title}</b><button class="ib ok" data-p="ok" aria-label="Valider">${icon('check')}</button></div><div class="mpb">${html}</div>`;
    p.hidden = false; scr.classList.add('paneled'); if (o.cls) scr.classList.add(o.cls);
    panel = o; $('[data-p="x"]', p).onclick = () => closePanel(false); $('[data-p="ok"]', p).onclick = () => closePanel(true);
    if (bind) bind(p); drawAll();
  }
  function closePanel(ok) {
    if (!panel) return; const P = panel; panel = null; picking = false; chromaUI = null;
    const p = $('#mgPanel'); p.hidden = true; p.innerHTML = ''; scr.classList.remove('paneled', 'picking'); if (P.cls) scr.classList.remove(P.cls);
    if (ok) P.ok && P.ok(); else P.cancel && P.cancel();
    tools(); drawAll();
  }
  const showClip = cl => { if (T < cl.start || T >= cl.start + cl.dur) { T = clamp(cl.start + Math.min(0.05, cl.dur / 2), 0, MG.total()); } };

  /* ----- Recadrage ----- */
  function cropMode(cl) {
    if (!cl || (cl.kind !== 'video' && cl.kind !== 'image')) return; showClip(cl);
    cropEd = { cl, r: cl.crop ? { ...cl.crop } : { x: 0, y: 0, w: 1, h: 1 }, ratio: null };
    const R = [['free', 'Libre'], ['orig', 'Original'], ['proj', 'Format du projet'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5'], ['4:3', '4:3'], ['3:4', '3:4']];
    openPanel('Recadrer', `<div class="chips" id="crR">${R.map(([k, n]) => `<button data-v="${k}" class="${k === 'free' ? 'on' : ''}">${n}</button>`).join('')}</div>
      <button class="mi" id="crReset">${icon('undo')}<span>Réinitialiser le recadrage</span></button>
      <p class="hint">Faites glisser les coins ou les bords du cadre blanc, ou déplacez-le. Le recadrage s'applique à tout le clip.</p>`, p => {
      $('#crR', p).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('#crR button', p).forEach(x => x.classList.toggle('on', x === b)); cropRatio(b.dataset.v); };
      $('#crReset', p).onclick = () => { if (!cropEd) return; cropEd.r = { x: 0, y: 0, w: 1, h: 1 }; cropEd.ratio = null; $$('#crR button', p).forEach(x => x.classList.toggle('on', x.dataset.v === 'free')); drawAll(); };
    }, {
      cls: 'cropping',
      ok: () => {
        const r = cropEd.r, full = r.x < 0.002 && r.y < 0.002 && r.w > 0.996 && r.h > 0.996, before = snap(); cropEd = null;
        cl.crop = full ? null : { x: +r.x.toFixed(4), y: +r.y.toFixed(4), w: +r.w.toFixed(4), h: +r.h.toFixed(4) };
        commit(before); toast(full ? 'Clip sans recadrage' : 'Clip recadré');
      },
      cancel: () => { cropEd = null; }
    });
  }
  function cropRatio(key) {
    const E = cropEd; if (!E) return; const m = M.media[E.cl.media] || { w: 16, h: 9 };
    const ar = key === 'free' ? null : key === 'orig' ? m.w / m.h : key === 'proj' ? M.w / M.h : (([a, b]) => a / b)(key.split(':').map(Number));
    E.ratio = ar; if (!ar) return drawAll();
    const k = ar * m.h / m.w, cx = E.r.x + E.r.w / 2, cy = E.r.y + E.r.h / 2; let w = 1, h = 1 / k; if (h > 1) { h = 1; w = k; }
    E.r = { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h }; drawAll();
  }
  function renderCrop() {
    const W = view.width, H = view.height, E = cropEd, cl = E.cl;
    vc.setTransform(1, 0, 0, 1, 0, 0); vc.fillStyle = '#0c0c0e'; vc.fillRect(0, 0, W, H);
    const f = MG.frameSrc(cl, clamp(T, cl.start, cl.start + cl.dur - 1e-3)); if (!f) return;
    const mg = 16 * dpr, s = Math.min((W - 2 * mg) / f.iw, (H - 2 * mg) / f.ih), w = f.iw * s, h = f.ih * s, ox = (W - w) / 2, oy = (H - h) / 2;
    E.map = { ox, oy, w, h };
    vc.drawImage(f.src, ox, oy, w, h);
    const r = E.r, x = ox + r.x * w, y = oy + r.y * h, rw = r.w * w, rh = r.h * h;
    vc.save(); vc.fillStyle = 'rgba(0,0,0,.62)'; vc.beginPath(); vc.rect(ox, oy, w, h); vc.rect(x, y, rw, rh); vc.fill('evenodd');
    vc.strokeStyle = 'rgba(255,255,255,.45)'; vc.lineWidth = dpr; vc.beginPath();
    for (let i = 1; i < 3; i++) { vc.moveTo(x + rw * i / 3, y); vc.lineTo(x + rw * i / 3, y + rh); vc.moveTo(x, y + rh * i / 3); vc.lineTo(x + rw, y + rh * i / 3); }
    vc.stroke(); vc.strokeStyle = '#fff'; vc.lineWidth = 2 * dpr; vc.strokeRect(x, y, rw, rh);
    const L = Math.min(22 * dpr, rw / 3, rh / 3); vc.lineWidth = 4 * dpr; vc.lineCap = 'square'; vc.beginPath();
    for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + rw, y, -1, 1], [x, y + rh, 1, -1], [x + rw, y + rh, -1, -1]]) { vc.moveTo(cx, cy + sy * L); vc.lineTo(cx, cy); vc.lineTo(cx + sx * L, cy); }
    vc.stroke();
    const m = M.media[cl.media]; if (m && m.w) { vc.font = `600 ${11 * dpr}px Poppins, system-ui, sans-serif`; const lbl = `${Math.round(r.w * m.w)} × ${Math.round(r.h * m.h)}`, tw = vc.measureText(lbl).width + 12 * dpr; vc.fillStyle = 'rgba(0,0,0,.6)'; vc.fillRect(x + 4 * dpr, y + 4 * dpr, tw, 18 * dpr); vc.fillStyle = '#fff'; vc.textBaseline = 'middle'; vc.fillText(lbl, x + 10 * dpr, y + 13 * dpr); }
    vc.restore();
  }
  function cropDown(e) {
    const E = cropEd, mp = E.map; if (!mp) return; const p = vpos(e); vptrs.set(e.pointerId, p); try { view.setPointerCapture(e.pointerId); } catch (er) { }
    const r = E.r, x0 = mp.ox + r.x * mp.w, y0 = mp.oy + r.y * mp.h, x1 = x0 + r.w * mp.w, y1 = y0 + r.h * mp.h, tol = 22 * dpr;
    let h = '';
    if (p.x > x0 - tol && p.x < x1 + tol && p.y > y0 - tol && p.y < y1 + tol) {
      if (Math.abs(p.y - y0) < tol) h += 't'; else if (Math.abs(p.y - y1) < tol) h += 'b';
      if (Math.abs(p.x - x0) < tol) h += 'l'; else if (Math.abs(p.x - x1) < tol) h += 'r';
      if (!h) h = 'move';
    }
    E.drag = h ? { h, p0: p, r0: { ...r } } : null;
  }
  function cropMove(e) {
    const E = cropEd; if (!E.drag || !vptrs.has(e.pointerId)) return;
    const p = vpos(e), mp = E.map, d = E.drag, o = d.r0, dx = (p.x - d.p0.x) / mp.w, dy = (p.y - d.p0.y) / mp.h, MIN = 0.04;
    let { x, y, w, h } = o;
    if (d.h === 'move') { x = clamp(o.x + dx, 0, 1 - o.w); y = clamp(o.y + dy, 0, 1 - o.h); }
    else {
      const sx = d.h.includes('l') ? -1 : d.h.includes('r') ? 1 : 0, sy = d.h.includes('t') ? -1 : d.h.includes('b') ? 1 : 0;
      const Ax = sx === 1 ? o.x : sx === -1 ? o.x + o.w : o.x + o.w / 2, Ay = sy === 1 ? o.y : sy === -1 ? o.y + o.h : o.y + o.h / 2;
      const lim = (s2, A) => s2 === 1 ? 1 - A : s2 === -1 ? A : 2 * Math.min(A, 1 - A);
      w = sx ? Math.max(MIN, o.w + sx * dx) : o.w; h = sy ? Math.max(MIN, o.h + sy * dy) : o.h;
      if (E.ratio) {
        const m = M.media[E.cl.media], k = E.ratio * m.h / m.w;
        if (sx && !sy) h = w / k; else if (sy && !sx) w = h * k; else if (w / k > h) h = w / k; else w = h * k;
        const sc = Math.min(1, lim(sx, Ax) / w, lim(sy, Ay) / h); w *= sc; h *= sc;
      } else { if (sx) w = Math.min(w, lim(sx, Ax)); if (sy) h = Math.min(h, lim(sy, Ay)); }
      x = sx === 1 ? Ax : sx === -1 ? Ax - w : (E.ratio ? Ax - w / 2 : o.x);
      y = sy === 1 ? Ay : sy === -1 ? Ay - h : (E.ratio ? Ay - h / 2 : o.y);
    }
    E.r = { x, y, w, h }; drawAll();
  }

  /* ----- Fond vert ----- */
  function chromaPanel(cl) {
    if (!cl || (cl.kind !== 'video' && cl.kind !== 'image')) return; showClip(cl);
    const before = snap(), had = cl.ck ? { ...cl.ck } : null;
    if (!cl.ck) cl.ck = { ...MG.CK_DEF }; cl.ck.on = true;
    const K = cl.ck, pc = (v, mx) => Math.round(v / mx * 100);
    const PRE = [['#00ff00', 'Vert'], ['#00b140', 'Vert studio'], ['#0047bb', 'Bleu'], ['#0000ff', 'Bleu vif']];
    openPanel('Fond vert', `<div class="ckrow"><span class="ckcol" id="ckC" style="background:${K.color}"></span>
      <div class="chips" id="ckP">${PRE.map(([c, n]) => `<button data-c="${c}">${n}</button>`).join('')}<button data-pick="1" class="pick">${icon('picker')}<span>Pipette</span></button></div></div>
      ${slider('ckS', 'Tolérance', 0, 100, 1, pc(K.sim, 0.8), v => v + ' %')}${slider('ckM', 'Douceur des bords', 0, 100, 1, pc(K.sm, 0.4), v => v + ' %')}${slider('ckR', 'Anti-reflet vert', 0, 100, 1, pc(K.sp, 0.6), v => v + ' %')}
      <button class="mi" id="ckOff">${icon('trash')}<span>Retirer l'incrustation</span></button>
      <p class="hint">Placez la vidéo tournée sur fond vert en « Incrustation » au-dessus du décor. Touchez « Pipette » puis le fond dans l'aperçu pour choisir la couleur exacte.</p>`, p => {
      chromaUI = () => { const c = $('#ckC', p); if (c) c.style.background = K.color; $$('#ckP [data-pick]', p).forEach(b => b.classList.toggle('on', picking)); scr.classList.toggle('picking', picking); drawAll(); };
      $('#ckP', p).onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.pick) { picking = !picking; chromaUI(); if (picking) toast('Touchez la couleur du fond dans l\'aperçu'); return; }
        K.color = b.dataset.c; picking = false; chromaUI();
      };
      bindSl(p, 'ckS', v => v + ' %', v => { K.sim = v / 100 * 0.8; });
      bindSl(p, 'ckM', v => v + ' %', v => { K.sm = v / 100 * 0.4; });
      bindSl(p, 'ckR', v => v + ' %', v => { K.sp = v / 100 * 0.6; });
      $('#ckOff', p).onclick = () => { cl.ck = null; closePanel(true); };
    }, {
      ok: () => { commit(before); toast(cl.ck ? 'Fond retiré' : 'Incrustation retirée'); },
      cancel: () => { cl.ck = had; }
    });
  }
  function pickAt(p) {
    const cl = cur(); if (!cl || !cl.ck) return;
    const g = MG.geom(cl, T, view.width, view.height), dx = p.x - g.cx, dy = p.y - g.cy;
    let lx = dx * Math.cos(-g.r) - dy * Math.sin(-g.r); const ly = dx * Math.sin(-g.r) + dy * Math.cos(-g.r); if (cl.flip) lx = -lx;
    const nx = lx / g.w + 0.5, ny = ly / g.h + 0.5;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return toast('Touchez à l\'intérieur du clip');
    const col = MG.pickColor(cl, T, nx, ny); if (!col) return toast('Image pas encore prête, réessayez');
    cl.ck.color = col; picking = false; chromaUI && chromaUI(); toast('Couleur retirée : ' + col);
  }

  /* ----- Lecture inversée ----- */
  async function reverseClip(cl) {
    if (!cl || (cl.kind !== 'video' && cl.kind !== 'audio')) return;
    if (cl.rev && M.media[cl.rev.media]) {
      const before = snap(), r = cl.rev, m0 = M.media[r.media], usedLen = cl.dur * cl.speed;
      cl.in = clamp(r.in + r.len - ((cl.in - (r.lead || 0)) + usedLen), 0, Math.max(0, (m0.dur || 0) - 0.05)); cl.media = r.media; delete cl.rev;
      commit(before); return toast('Lecture normale rétablie');
    }
    if (cl.dur * cl.speed > 60.5) return toast('Inversion limitée à 60 s : divisez d\'abord le clip');
    const prog = PA.progress(cl.kind === 'audio' ? 'Inversion du son…' : 'Inversion du clip…'); let cancel = false;
    const box = $('#dialog .dbox');
    if (box && cl.kind === 'video') { box.insertAdjacentHTML('beforeend', '<p class="hint">Le clip est lu puis réécrit à l\'envers en temps réel : gardez cet onglet ouvert.</p><div class="dact"><button class="mute" id="rvC">Annuler</button></div>'); $('#rvC').onclick = () => { cancel = true; }; }
    let r; try { r = await MG.reverse(cl, { onProgress: f => prog.set(f), cancelled: () => cancel }); }
    catch (e) { prog.close(); console.error(e); return toast('Inversion impossible : ' + (e.message || e)); }
    prog.close(); if (!r) return toast('Inversion annulée');
    const before = snap(), nm = M.media[r.id];
    cl.rev = { media: cl.media, in: cl.in, len: r.len, lead: r.lead }; cl.media = r.id; cl.in = r.lead;
    if (nm && nm.dur && isFinite(nm.dur)) cl.dur = Math.max(0.1, Math.min(cl.dur, (nm.dur - cl.in) / cl.speed));
    commit(before); toast('Clip inversé : touchez « Inverser » de nouveau pour revenir');
  }
  /* ======================= Barre d'outils ======================= */
  const TOOL = {
    media: ['image', 'Médias', () => mediaSheet('main')], audio: ['music', 'Audio', audioSheet], text: ['text', 'Texte', () => addText()], sticker: ['sticker', 'Autocollants', stickerSheet],
    overlay: ['insert', 'Incrustation', () => mediaSheet('overlay')], fxm: ['wand', 'Effets', () => onMain(fxSheet)], film: ['filter', 'Filtres', () => onMain(filterSheet)],
    ratio: ['ratio', 'Format', ratioSheet], bg: ['palette', 'Arrière-plan', bgSheet],
    back: ['left', '', () => { sel = null; tools(); drawAll(); }],
    split: ['split', 'Diviser', c => split(c)], speed: ['speed', 'Vitesse', speedSheet], volume: ['volume', 'Volume', volumeSheet], anim: ['sparkle', 'Animations', animSheet],
    fx: ['wand', 'Effets', fxSheet], filter: ['filter', 'Filtres', filterSheet], adjust: ['sliders', 'Ajuster', adjustSheet], opacity: ['opacity', 'Opacité', opacitySheet],
    flip: ['fliph', 'Miroir', c => { const b = snap(); c.flip = !c.flip; commit(b); }], rotate: ['rotate', 'Rotation', c => { const b = snap(), f = MG.tfAt(c, T - c.start); MG.setTf(c, T - c.start, { r: (Math.round(f.r / 90) * 90 + 90) % 360 }); commit(b); }],
    fit: ['ratio', 'Remplir', fitFill], freeze: ['freeze', 'Figer', freeze], extract: ['extract', 'Extraire le son', extractAudio], layer: ['layers', 'Changer de piste', switchLayer],
    crop: ['crop', 'Recadrer', cropMode], chroma: ['chroma', 'Fond vert', chromaPanel], reverse: ['reverse', 'Inverser', reverseClip],
    edit: ['edit', 'Modifier', textSheet], color: ['palette', 'Couleur', colorClipSheet], replace: ['upload', 'Remplacer', replace], resync: ['redo', 'Actualiser', resync],
    dup: ['dup', 'Dupliquer', duplicate], del: ['trash', 'Supprimer', remove]
  };
  async function replace(cl) {
    const fs = await pickFiles(cl.kind === 'image' ? 'image/*,video/*' : 'video/*,image/*', false); if (!fs.length) return;
    const before = snap(), prog = PA.progress('Remplacement…'); let id; try { id = await MG.addMedia(fs[0], fs[0].name); } catch (e) { prog.close(); return toast(e.message); } prog.close();
    const m = M.media[id]; if (m.kind === 'audio') return toast('Choisissez une vidéo ou une photo');
    cl.media = id; cl.kind = m.kind; cl.in = 0; delete cl.rev; cl.crop = null; if (m.kind === 'video') cl.dur = Math.min(cl.dur * cl.speed, m.dur) / cl.speed; commit(before); toast('Média remplacé');
  }
  function onMain(fn) { MG.layout(); const ms = MG.mains(), c = ms.find(c => T >= c.start && T < c.start + c.dur) || ms[ms.length - 1]; if (!c) return toast('Ajoutez d\'abord une vidéo ou une photo'); sel = c.id; tools(); drawAll(); fn(c); }
  function tools() {
    const cl = cur(); let keys;
    if (!cl) keys = ['media', 'audio', 'text', 'sticker', 'overlay', 'fxm', 'film', 'ratio', 'bg'];
    else if (cl.kind === 'video') keys = ['back', ...(cl.src ? ['resync'] : []), 'split', 'speed', 'volume', 'crop', 'anim', 'fx', 'filter', 'adjust', 'chroma', 'reverse', 'opacity', 'fit', 'flip', 'rotate', 'freeze', 'extract', 'layer', 'replace', 'dup', 'del'];
    else if (cl.kind === 'image') keys = ['back', 'split', 'crop', 'anim', 'fx', 'filter', 'adjust', 'chroma', 'opacity', 'fit', 'flip', 'rotate', 'layer', 'replace', 'dup', 'del'];
    else if (cl.kind === 'color') keys = ['back', 'color', 'split', 'anim', 'fx', 'opacity', 'dup', 'del'];
    else if (cl.kind === 'text') keys = ['back', 'edit', 'anim', 'fx', 'opacity', 'rotate', 'split', 'dup', 'del'];
    else if (cl.kind === 'sticker') keys = ['back', 'anim', 'fx', 'opacity', 'flip', 'rotate', 'split', 'dup', 'del'];
    else keys = ['back', 'split', 'volume', 'speed', 'reverse', 'dup', 'del'];
    const isOn = k => cl && ((k === 'reverse' && cl.rev) || (k === 'crop' && cl.crop) || (k === 'chroma' && cl.ck && cl.ck.on));
    $('#mgTools').innerHTML = keys.map(k => `<button class="mtb${k === 'back' ? ' back' : ''}${k === 'del' ? ' danger' : ''}${isOn(k) ? ' on' : ''}" data-k="${k}">${icon(TOOL[k][0])}${TOOL[k][1] ? `<span>${TOOL[k][1]}</span>` : ''}</button>`).join('');
    scr.classList.toggle('hassel', !!cl);
    timeLabel();
  }
  $('#mgTools').onclick = e => { const b = e.target.closest('[data-k]'); if (!b || !M) return; stop(); const t = TOOL[b.dataset.k], cl = cur(); t[2](cl); };

  /* ======================= Export ======================= */
  async function exportSheet() {
    stop(); const tot = MG.total(); if (!tot) return toast('Le montage est vide');
    if (!PA.Enc.videoMime()) return toast('Votre navigateur ne sait pas enregistrer de vidéo');
    let res = 720, fps = 30;
    PA.openSheet(`<h3>Exporter la vidéo</h3>
      <div class="fld"><span>Résolution</span><div class="seg" id="exR">${[[480, '480p'], [720, '720p HD'], [1080, '1080p Full HD']].map(([v, n]) => `<button data-v="${v}" class="${v === res ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="fld"><span>Images par seconde</span><div class="seg" id="exF">${[24, 25, 30, 60].map(v => `<button data-v="${v}" class="${v === fps ? 'on' : ''}">${v}</button>`).join('')}</div></div>
      <p class="hint">Durée : <b>${fmt(tot)}</b>. La vidéo est calculée en temps réel : gardez cet onglet ouvert pendant l'export. Le film sera rangé dans l'onglet « Films ».</p>
      <button class="cta" id="exGo">${icon('upload')}<span>Exporter</span></button>`, s => {
      const seg = (q, f) => $(q, s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; f(+b.dataset.v); $$(q + ' button', s).forEach(x => x.classList.toggle('on', x === b)); };
      seg('#exR', v => (res = v)); seg('#exF', v => (fps = v));
      $('#exGo', s).onclick = () => { PA.closeSheet(); runExport(res, fps); };
    });
  }
  async function runExport(res, fps) {
    const prog = PA.progress('Export de la vidéo…'); let cancel = false;
    const box = $('#dialog .dbox'); box.insertAdjacentHTML('beforeend', '<div class="dact"><button class="mute" id="exC">Annuler</button></div>'); $('#exC').onclick = () => { cancel = true; };
    let out; try { out = await MG.exportVideo({ short: res, fps, onProgress: f => prog.set(f), cancelled: () => cancel }); }
    catch (e) { prog.close(); console.error(e); return PA.dialog({ title: 'Export impossible', html: `<p>${esc(e.message || e)}</p>`, cancel: null }); }
    prog.close(); drawAll(); if (!out) return toast('Export annulé');
    const ext = out.blob.type.includes('mp4') ? 'mp4' : 'webm', s = 160 / out.H, tcv = PA.makeCanvas(Math.round(out.W * s), 160);
    MG.render(tcv.getContext('2d'), Math.min(1, MG.total() / 3), tcv.width, tcv.height, {});
    const movie = { id: uid(), name: M.name, blob: out.blob, mime: out.blob.type, ext, created: Date.now(), w: out.W, h: out.H, frames: Math.round(MG.total() * fps), fps, thumb: tcv.toDataURL('image/jpeg', 0.8), size: out.blob.size };
    await PA.DB.put('movies', movie); save(true); PA.Export.showMovie(movie);
  }

  /* ======================= Liaisons ======================= */
  $('#mgBack').onclick = close;
  $('#mgPlay').onclick = play;
  $('#mgUndo').onclick = undo; $('#mgRedo').onclick = redo; $('#mgKf').onclick = toggleKf;
  $('#mgExport').onclick = exportSheet; $('#mgRatio').onclick = ratioSheet;
  $('#mgRec').onclick = () => rec && rec.stop();
  $('#mgEmptyBtn').onclick = () => mediaSheet('main');
  // Toucher le nom du montage : renommer ou supprimer
  $('#mgName').onclick = () => {
    if (!M) return; stop();
    PA.openSheet(`<h3 class="pmh">${esc(M.name)}<small>Montage vidéo</small></h3>
      <button class="mi" data-a="ren">${icon('font')}<span>Renommer le montage</span></button>
      <button class="mi" data-a="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer le montage</span></button>`, s => (s.onclick = async e => {
      const b = e.target.closest('[data-a]'); if (!b || !M) return; PA.closeSheet(); const m = M;
      if (b.dataset.a === 'ren') return PA.App.renameProject(m, async p => { $('#mgName').textContent = p.name; await save(); });
      PA.App.deleteProject(m, close);
    }));
  };
  $('#mgZoomIn').onclick = () => { pps = clamp(pps * 1.5, 8, 600); drawAll(); };
  $('#mgZoomOut').onclick = () => { pps = clamp(pps / 1.5, 8, 600); drawAll(); };
  window.addEventListener('keydown', e => {
    if (!M || !scr.classList.contains('active') || e.target.matches('input,textarea,select') || $('#full').classList.contains('active') || !$('#dialog').hidden || !$('#sheet').hidden) return;
    if (panel) { if (e.key === 'Escape') { e.preventDefault(); closePanel(false); } else if (e.key === 'Enter') { e.preventDefault(); closePanel(true); } return; }
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && k === 'y') { e.preventDefault(); redo(); }
    else if (k === ' ') { e.preventDefault(); play(); }
    else if ((k === 'delete' || k === 'backspace') && cur()) { e.preventDefault(); remove(cur()); }
    else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); stop(); setT(T + (k === 'arrowleft' ? -1 : 1) / 30 * (e.shiftKey ? 30 : 1)); }
    else if (k === 's' && cur()) { e.preventDefault(); split(cur()); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && M) { stop(); save(); } });
  Mont.state = () => ({ T, sel, pps, playing, hist: hist.length, fut: fut.length });
  Mont.setT = t => { stop(); setT(t); };
  Mont.select = id => { sel = id; tools(); drawAll(); };
})(window.PA);
