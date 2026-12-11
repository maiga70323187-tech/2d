/* Pixanim — Timeline : piste vidéo (images) + pistes audio éditables (import, micro, déplacement, découpe, volume, fondus) */
(function (PA) {
  'use strict';
  const { $, toast, clamp, uid, icon, esc } = PA; const E = PA.E;
  const MAX_TRACKS = 4, PEAK_RATE = 200, COLORS = ['#4D96FF', '#2FC46B', '#FFB020', '#B37BFF'];

  /* ======================= Moteur audio ======================= */
  let actx = null; const bufs = new Map(), peaks = new Map(); let live = [], blip = [];
  const ctx = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
  const model = () => { const P = E.proj; P.tracks = P.tracks || []; P.clips = P.clips || []; P.sources = P.sources || {}; if (!P.tracks.length) P.tracks.push({ id: uid(), name: 'Audio 1', muted: false }); return P; };
  const skey = sid => `${E.proj.id}/~audio/${sid}`;
  const animLen = () => E.proj.frames.length / E.proj.fps;

  function decode(blob) {
    return blob.arrayBuffer().then(ab => new Promise((res, rej) => { const p = ctx().decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }));
  }
  function computePeaks(buf) {
    const n = Math.max(1, Math.ceil(buf.duration * PEAK_RATE)), out = new Float32Array(n), step = buf.sampleRate / PEAK_RATE, chs = []; let mx = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    for (let i = 0; i < n; i++) {
      let m = 0; const a = Math.floor(i * step), b = Math.min(buf.length, Math.floor((i + 1) * step));
      for (const d of chs) for (let j = a; j < b; j += 3) { const v = d[j] < 0 ? -d[j] : d[j]; if (v > m) m = v; }
      out[i] = m; if (m > mx) mx = m;
    }
    out.max = mx; return out;
  }
  /* gain d'un clip au temps t (fondus + volume) */
  function env(cl, t) {
    let k = cl.vol ?? 1; const e = cl.start + cl.dur, fi = Math.min(cl.fin || 0, cl.dur), fo = Math.min(cl.fout || 0, cl.dur);
    if (fi > 0 && t < cl.start + fi) k *= clamp((t - cl.start) / fi, 0, 1);
    if (fo > 0 && t > e - fo) k *= clamp((e - t) / fo, 0, 1);
    return k;
  }
  /* Programme les clips sur un contexte : le temps t de la timeline joue à base + (t - t0), coupé à tEnd */
  function schedule(c, base, t0, tEnd, list) {
    const P = E.proj, muted = new Set(P.tracks.filter(t => t.muted).map(t => t.id));
    for (const cl of P.clips) {
      if (muted.has(cl.track)) continue; const buf = bufs.get(cl.src); if (!buf) continue;
      const s0 = Math.max(t0, cl.start), s1 = Math.min(tEnd, cl.start + cl.dur); if (s1 - s0 < 0.004) continue;
      const at = t => base + (t - t0), g = c.createGain(); g.connect(c.destination);
      const pts = [s0, s1, cl.start + (cl.fin || 0), cl.start + cl.dur - (cl.fout || 0)].filter(t => t >= s0 && t <= s1).sort((a, b) => a - b);
      g.gain.setValueAtTime(env(cl, pts[0]), at(pts[0]));
      for (const t of pts.slice(1)) g.gain.linearRampToValueAtTime(env(cl, t), at(t));
      const s = c.createBufferSource(); s.buffer = buf; s.connect(g);
      s.start(at(s0), cl.in + (s0 - cl.start), s1 - s0);
      list && list.push(s);
    }
  }
  const stopList = l => { l.forEach(s => { try { s.stop(); } catch (e) { } }); l.length = 0; };

  const Audio = {
    hasAudio: () => !!(E.proj && E.proj.clips && E.proj.clips.length),
    buffer: sid => bufs.get(sid),
    peaks: sid => peaks.get(sid),
    async loadProject(blobs) {
      Audio.stop(); bufs.clear(); peaks.clear();
      const P = model(); let changed = false;
      // Ancien format (une seule piste « proj.audio »)
      const legacy = blobs.get(P.id + '/~audio');
      if (P.audio && legacy) {
        const sid = uid(); P.sources[sid] = { name: P.audio.name || 'Son' };
        await PA.DB.putMany([[skey(sid), legacy], [P.id + '/~audio', null]]); blobs.set(skey(sid), legacy);
        P.clips.push({ id: uid(), src: sid, track: P.tracks[0].id, start: Math.max(0, (P.audio.offset || 0) / P.fps), in: 0, dur: 0, vol: P.audio.volume ?? 1, fin: 0, fout: 0, name: P.audio.name || 'Son' });
      }
      if ('audio' in P) { delete P.audio; changed = true; }
      for (const sid of Object.keys(P.sources)) {
        const b = blobs.get(skey(sid)); if (!b) { delete P.sources[sid]; continue; }
        try { const buf = await decode(b); bufs.set(sid, buf); P.sources[sid].dur = buf.duration; peaks.set(sid, computePeaks(buf)); }
        catch (e) { console.warn(e); }
      }
      const n0 = P.clips.length; P.clips = P.clips.filter(c => P.sources[c.src] && bufs.has(c.src)); if (P.clips.length !== n0) changed = true;
      P.clips.forEach(c => { if (!c.dur) { c.dur = Math.max(0.05, P.sources[c.src].dur - c.in); changed = true; } if (!P.tracks.some(t => t.id === c.track)) c.track = P.tracks[0].id; });
      // Sources inutilisées (supprimées lors d'une session précédente)
      const dead = Object.keys(P.sources).filter(sid => !P.clips.some(c => c.src === sid));
      if (dead.length) { dead.forEach(sid => { delete P.sources[sid]; bufs.delete(sid); peaks.delete(sid); }); await PA.DB.putMany(dead.map(sid => [skey(sid), null])); changed = true; }
      for (const k of blobs.keys()) if (k.includes('/~audio/') && !P.sources[k.split('/~audio/')[1]]) await PA.DB.putMany([[k, null]]);
      if (changed) E.dirtyMeta = true;
    },
    start(frame) {
      Audio.stop(); const P = E.proj; if (!Audio.hasAudio()) return;
      const c = ctx(); c.resume && c.resume();
      schedule(c, c.currentTime + 0.03, frame / P.fps, animLen(), live);
    },
    stop() { stopList(live); },
    /* courte écoute pendant le défilement de la timeline */
    blip(t, d) {
      stopList(blip); if (!Audio.hasAudio()) return;
      const c = ctx(); c.resume && c.resume(); schedule(c, c.currentTime + 0.005, t, t + d, blip);
    },
    async addFromBlob(blob, name, start = 0, inSec = 0, dur = null, quiet) {
      const P = model(); let buf;
      try { buf = await decode(blob); } catch (e) { if (!quiet) toast('Aucun son lisible dans ce fichier'); return null; }
      if (inSec >= buf.duration - 0.02) { if (!quiet) toast('Aucun son à cet endroit'); return null; }
      const before = TL.snap();
      const sid = uid(); await PA.DB.putMany([[skey(sid), blob]]);
      P.sources[sid] = { name, dur: buf.duration }; bufs.set(sid, buf); peaks.set(sid, computePeaks(buf));
      const d = Math.min(dur ?? Infinity, buf.duration - inSec);
      const clip = { id: uid(), src: sid, track: freeTrack(start, d), start, in: inSec, dur: d, vol: 1, fin: 0, fout: 0, name: (name || 'Son').replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, 40) };
      P.clips.push(clip); TL.sel = clip.id; TL.commit(before);
      return clip;
    },
    async importFile(video) {
      const f = await PA.pickFile(video ? 'video/*' : 'audio/*,video/*'); if (!f) return;
      const prog = PA.progress('Lecture du son…');
      let c; try { c = await Audio.addFromBlob(f, f.name, E.fi / E.proj.fps); } finally { prog.close(); }
      if (c) toast(`« ${c.name} » ajouté (${fmt(c.dur)})`);
    },
    rec: null,
    async record() {
      if (Audio.rec) return Audio.rec.stop();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return toast('Micro indisponible ici');
      let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch (e) { return toast('Accès au micro refusé'); }
      const r = new MediaRecorder(stream), chunks = [], start = E.fi / E.proj.fps, t0 = performance.now();
      r.ondataavailable = e => e.data.size && chunks.push(e.data);
      r.start(250); TL.recording(true);
      if (E.proj.frames.length > 1 && !E.playing) E.play();
      toast('Enregistrement… appuyez sur ● pour arrêter', 2500);
      Audio.rec = {
        t0, start,
        stop: () => new Promise(res => {
          r.onstop = async () => {
            stream.getTracks().forEach(t => t.stop()); Audio.rec = null; TL.recording(false); E.stop();
            const b = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
            const c = await Audio.addFromBlob(b, 'Voix ' + (E.proj.clips.filter(c => /^Voix/.test(c.name)).length + 1), start);
            if (c) toast('Enregistrement ajouté'); res();
          };
          r.stop();
        })
      };
    },
    /* Mixage complet (boucles comprises) pour l'export */
    async mixdown(loops = 1) {
      if (!Audio.hasAudio()) return null;
      const len = animLen(), total = len * loops, sr = 44100;
      const oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, Math.max(1, Math.ceil(total * sr)), sr);
      for (let k = 0; k < loops; k++) schedule(oc, k * len, 0, len);
      return await oc.startRendering();
    },
    async exportWAV() {
      if (!Audio.hasAudio()) return toast('Aucun son dans ce projet');
      const prog = PA.progress('Mixage de la bande son…');
      try { const buf = await Audio.mixdown(1); PA.saveFile(wav(buf), `${(E.proj.name || 'bande-son').replace(/[^\w\- ]+/g, '').replace(/\s+/g, ' ').trim() || 'bande-son'}.wav`); }
      catch (e) { console.warn(e); toast('Mixage impossible'); } finally { prog.close(); }
    }
  };
  function wav(buf) {
    const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, dv = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVE'); ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, ch, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = clamp(data[c][i], -1, 1); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
    return new Blob([dv], { type: 'audio/wav' });
  }
  function freeTrack(start, dur) {
    const P = E.proj, end = start + dur;
    for (const t of P.tracks) if (!P.clips.some(c => c.track === t.id && c.start < end - 0.001 && c.start + c.dur > start + 0.001)) return t.id;
    if (P.tracks.length < MAX_TRACKS) { const t = { id: uid(), name: 'Audio ' + (P.tracks.length + 1), muted: false }; P.tracks.push(t); return t.id; }
    return P.tracks[P.tracks.length - 1].id;
  }
  function fmt(s) { s = Math.max(0, s); const m = Math.floor(s / 60), r = s - m * 60; return (m ? `${m}:${r.toFixed(2).padStart(5, '0')}` : r.toFixed(2) + ' s').replace('.', ','); }
  PA.Audio = Audio;

  /* ======================= Interface de la timeline ======================= */
  const RULER = 22, VID = 48, TH = 46, HW = 46, GHOST = 24;
  const panel = $('#timeline'), cv = $('#tlCanvas'), c = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, T = 0, pps = 0, raf = 0, drag = null, inertia = 0;
  const pointers = new Map(); const thumbs = new Map();
  const TL = {
    isOpen: false, sel: null,
    snap() { const P = E.proj; return JSON.stringify({ t: P.tracks, c: P.clips }); },
    restore(s) { const o = JSON.parse(s), P = E.proj; P.tracks = o.t; P.clips = o.c; if (!P.clips.some(c => c.id === TL.sel)) TL.sel = null; changed(); },
    commit(before) {
      const after = TL.snap(); if (after === before) return;
      E.push({ undo: () => TL.restore(before), redo: () => TL.restore(after) }); changed();
    },
    open() {
      if (!E.proj) return; TL.isOpen = true; panel.hidden = false; $('#editor').classList.add('tl-open');
      if (!pps) pps = E.proj.fps * 40; T = E.fi / E.proj.fps; resize(); bar(); PA.UI.updateHeader();
    },
    close() { TL.isOpen = false; panel.hidden = true; TL.sel = null; $('#editor').classList.remove('tl-open'); PA.UI.updateHeader(); E.markStripScroll && setTimeout(E.markStripScroll, 50); },
    toggle() { TL.isOpen ? TL.close() : TL.open(); },
    reset() { TL.sel = null; pps = 0; thumbs.clear(); if (TL.isOpen) TL.close(); },
    /* suivi de la tête de lecture pendant la lecture (t en secondes) */
    follow(t) { if (!TL.isOpen || drag) return; T = t; draw(); timeLabel(); },
    sync() { if (!TL.isOpen || drag || inertia || E.playing) return; T = E.fi / E.proj.fps; draw(); timeLabel(); },
    redraw() { if (TL.isOpen) { resize(); bar(); } },
    redrawSoon: PA.debounce(() => TL.isOpen && !E.playing && draw(), 120),
    recording(on) { const b = $('#tlRec'); if (b) b.classList.toggle('recon', on); panel.classList.toggle('rec', on); },
    selected: () => E.proj && E.proj.clips.find(c => c.id === TL.sel)
  };
  PA.Timeline = TL;
  function changed() { E.dirtyMeta = true; E.saveSoon(); PA.UI.updateHeader(); if (TL.isOpen) { resize(); bar(); } }
  const total = () => animLen();
  const PX = () => HW + Math.round((W - HW) * 0.35);
  const xOf = t => PX() + (t - T) * pps, tOf = x => T + (x - PX()) / pps;
  const tracksTop = () => RULER + VID + 6;
  const hTotal = () => tracksTop() + E.proj.tracks.length * TH + (E.proj.tracks.length < MAX_TRACKS ? GHOST : 0) + 4;

  function resize() {
    if (!TL.isOpen || !E.proj) return;
    dpr = Math.min(2, devicePixelRatio || 1); W = panel.clientWidth || 360; H = hTotal();
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px';
    draw(); timeLabel();
  }
  new ResizeObserver(() => TL.isOpen && resize()).observe(panel);

  function timeLabel() { const el = $('#tlTime'); if (el && E.proj) el.innerHTML = `<b>${fmt(T)}</b><span> / ${fmt(total())}</span><i>img ${clamp(Math.floor(T * E.proj.fps + 1e-6) + 1, 1, E.proj.frames.length)}</i>`; }

  /* ---------- Barre d'outils ---------- */
  function bar() {
    const P = E.proj, cl = TL.selected();
    const b = (id, ic, l, cls = '') => `<button class="ib ${cls}" id="${id}" aria-label="${l}" title="${l}">${icon(ic)}</button>`;
    $('#tlBar').innerHTML = `<div class="tltime" id="tlTime"></div><div class="tlbtns">
      ${b('tlAdd', 'plus', 'Ajouter un son')}${b('tlRec', 'rec', 'Enregistrer au micro', Audio.rec ? 'recon' : '')}
      ${b('tlZo', 'zoomout', 'Dézoomer')}${b('tlZi', 'zoomin', 'Zoomer')}${b('tlMore', 'more', 'Plus')}${b('tlClose', 'down', 'Fermer la timeline')}</div>`;
    const cb = $('#tlClip');
    if (cl) {
      cb.hidden = false; $('#tlBar').hidden = true;
      cb.innerHTML = `<span class="tlname"><i style="background:${trackColor(cl.track)}"></i>${esc(cl.name)}<small>${fmt(cl.dur)}</small></span>
        ${b('tcVol', 'volume', 'Volume et fondus')}${b('tcSplit', 'split', 'Couper à la tête de lecture')}${b('tcDup', 'dup', 'Dupliquer')}${b('tcDel', 'trash', 'Supprimer')}${b('tcOff', 'close', 'Désélectionner')}`;
      $('#tcVol').onclick = () => clipSheet(cl);
      $('#tcSplit').onclick = () => split(cl);
      $('#tcDup').onclick = () => { const before = TL.snap(), n = { ...cl, id: uid(), start: cl.start + cl.dur }; n.track = freeTrack(n.start, n.dur); P.clips.push(n); TL.sel = n.id; TL.commit(before); toast('Son dupliqué'); };
      $('#tcDel').onclick = () => { const before = TL.snap(); P.clips = P.clips.filter(c => c !== cl); TL.sel = null; prune(); TL.commit(before); toast('Son supprimé'); };
      $('#tcOff').onclick = () => { TL.sel = null; bar(); draw(); };
    } else { cb.hidden = true; cb.innerHTML = ''; $('#tlBar').hidden = false; }
    $('#tlAdd').onclick = addSheet;
    $('#tlRec').onclick = () => Audio.record();
    $('#tlZi').onclick = () => zoom(1.5); $('#tlZo').onclick = () => zoom(1 / 1.5);
    $('#tlMore').onclick = moreSheet;
    $('#tlClose').onclick = TL.close;
    timeLabel();
  }
  function zoom(k) { const fps = E.proj.fps; pps = clamp(pps * k, fps * 5, fps * 140); draw(); }
  const trackColor = id => { const i = E.proj.tracks.findIndex(t => t.id === id); return COLORS[Math.max(0, i) % COLORS.length]; };
  function prune() { const P = E.proj; P.tracks = P.tracks.filter((t, i) => i === 0 || P.clips.some(c => c.track === t.id)); }

  function addSheet() {
    PA.openSheet(`<h3>Ajouter un son</h3>
      <button class="mi" data-a="file">${icon('music')}<span>Fichier audio</span><small>MP3, WAV, M4A, OGG…</small></button>
      <button class="mi" data-a="video">${icon('video')}<span>Son d'une vidéo</span><small>Extrait la piste audio</small></button>
      <button class="mi" data-a="rec">${icon('mic')}<span>Enregistrer ma voix</span><small>Joue l'animation pendant l'enregistrement</small></button>
      <p class="hint">Le son est placé à la tête de lecture (image ${E.fi + 1}).</p>`, s => {
      s.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const a = b.dataset.a; PA.closeSheet(); if (a === 'rec') Audio.record(); else Audio.importFile(a === 'video'); });
    });
  }
  function moreSheet() {
    const P = E.proj;
    PA.openSheet(`<h3>Timeline</h3>
      <button class="mi" data-a="wav">${icon('download')}<span>Exporter la bande son</span><small>WAV</small></button>
      <button class="mi" data-a="fit">${icon('zoomout')}<span>Tout afficher</span></button>
      <button class="mi" data-a="clear" ${P.clips.length ? '' : 'disabled'}>${icon('trash')}<span>Supprimer tous les sons</span></button>
      <p class="hint">Astuces : faites glisser la timeline pour vous déplacer. Touchez un son pour le sélectionner, puis faites-le glisser ou tirez ses poignées pour le raccourcir. Pincez pour zoomer.</p>`, s => {
      s.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
        const a = b.dataset.a; PA.closeSheet();
        if (a === 'wav') Audio.exportWAV();
        if (a === 'fit') { const end = Math.max(total(), ...P.clips.map(c => c.start + c.dur)); pps = clamp((W - HW - 30) / Math.max(0.5, end), P.fps * 5, P.fps * 140); T = 0; draw(); timeLabel(); }
        if (a === 'clear' && await PA.confirmBox('Supprimer les sons', 'Retirer tous les sons de la timeline ?', 'Supprimer')) { const before = TL.snap(); P.clips = []; TL.sel = null; prune(); TL.commit(before); }
      });
    });
  }
  function clipSheet(cl) {
    const before = TL.snap(), maxF = Math.max(0.05, cl.dur);
    PA.openSheet(`<h3>${esc(cl.name)}</h3>
      <div class="fld"><span><span>${icon('volume')}Volume</span><b id="cvL"></b></span><input type="range" id="cvV" min="0" max="200" step="5"></div>
      <div class="fld"><span><span>${icon('fadein')}Fondu d'entrée</span><b id="cvIL"></b></span><input type="range" id="cvI" min="0" max="${Math.min(5, maxF).toFixed(2)}" step="0.05"></div>
      <div class="fld"><span><span>${icon('fadeout')}Fondu de sortie</span><b id="cvOL"></b></span><input type="range" id="cvO" min="0" max="${Math.min(5, maxF).toFixed(2)}" step="0.05"></div>
      <div class="seg" id="cvTrack">${E.proj.tracks.map((t, i) => `<button data-t="${t.id}" class="${t.id === cl.track ? 'on' : ''}">Piste ${i + 1}</button>`).join('')}${E.proj.tracks.length < MAX_TRACKS ? '<button data-t="new">+ Nouvelle</button>' : ''}</div>
      <button class="mi" id="cvTest">${icon('play')}<span>Écouter ce son</span></button>`, s => {
      const v = $('#cvV', s), fi = $('#cvI', s), fo = $('#cvO', s);
      v.value = Math.round((cl.vol ?? 1) * 100); fi.value = cl.fin || 0; fo.value = cl.fout || 0;
      const upd = () => {
        cl.vol = +v.value / 100; cl.fin = +fi.value; cl.fout = Math.min(+fo.value, cl.dur - cl.fin); fo.value = cl.fout;
        $('#cvL', s).textContent = v.value + ' %'; $('#cvIL', s).textContent = (+fi.value).toFixed(2).replace('.', ',') + ' s'; $('#cvOL', s).textContent = (+cl.fout).toFixed(2).replace('.', ',') + ' s';
        [v, fi, fo].forEach(PA.paintRange); draw();
      };
      [v, fi, fo].forEach(i => (i.oninput = upd)); upd();
      s.querySelectorAll('#cvTrack button').forEach(b => b.onclick = () => {
        if (b.dataset.t === 'new') { const t = { id: uid(), name: 'Audio', muted: false }; E.proj.tracks.push(t); cl.track = t.id; } else cl.track = b.dataset.t;
        PA.closeSheet();
      });
      $('#cvTest', s).onclick = () => { const c0 = actx || ctx(); Audio.stop(); c0.resume && c0.resume(); schedule(c0, c0.currentTime + 0.02, cl.start, cl.start + cl.dur, live); };
    }, () => { Audio.stop(); prune(); TL.commit(before); });
  }
  function split(cl) {
    const fps = E.proj.fps, t = Math.round(T * fps) / fps;
    if (t <= cl.start + 0.02 || t >= cl.start + cl.dur - 0.02) return toast('Placez la tête de lecture sur le son à couper');
    const before = TL.snap(), off = t - cl.start;
    const n = { ...cl, id: uid(), start: t, in: cl.in + off, dur: cl.dur - off, fin: 0 };
    cl.dur = off; cl.fout = 0; E.proj.clips.push(n); TL.sel = n.id; TL.commit(before); toast('Son coupé en deux');
  }

  /* ---------- Dessin ---------- */
  const SPK = new Path2D('M4 9.5v5a1 1 0 001 1h3l4.5 3.8V4.7L8 8.5H5a1 1 0 00-1 1z'), WAV = new Path2D('M16 9a4.5 4.5 0 010 6M18.6 6.4a8.2 8.2 0 010 11.2'), MUT = new Path2D('M16.5 9.5l5 5M21.5 9.5l-5 5');
  const FILM = new Path2D('M3 5.5A2.5 2.5 0 015.5 3h13A2.5 2.5 0 0121 5.5v13a2.5 2.5 0 01-2.5 2.5h-13A2.5 2.5 0 013 18.5zM7.5 3v18M16.5 3v18M3 8h4.5M3 12h4.5M3 16h4.5M16.5 8H21M16.5 12H21M16.5 16H21');
  function rr(x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }
  function icn(path, x, y, s, col, fill) { c.save(); c.translate(x, y); c.scale(s / 24, s / 24); c.lineWidth = 1.9; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = c.fillStyle = col; fill ? c.fill(path) : c.stroke(path); c.restore(); }
  function thumbFor(fid, h) {
    const flat = E.flats.get(fid); let th = thumbs.get(fid);
    if (th && th.flat === flat && flat) return th.cv;
    if (!flat) { E.getFlat(fid).then(() => TL.redrawSoon()); return th ? th.cv : null; }
    const P = E.proj, ch = Math.round(h * dpr), cw = Math.round(ch * P.w / P.h), t = PA.makeCanvas(cw, ch), x = t.getContext('2d');
    const bg = E.bgCanvas;
    if (bg && P.bg.type !== 'transparent') x.drawImage(bg, 0, 0, cw, ch); else { x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch); }
    x.drawImage(flat, 0, 0, cw, ch); thumbs.set(fid, { flat, cv: t }); return t;
  }
  function draw() {
    if (!TL.isOpen || !E.proj || !W) return;
    const P = E.proj, fps = P.fps, n = P.frames.length, fw = pps / fps, px = PX(), cur = clamp(Math.floor(T * fps + 1e-6), 0, n - 1);
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    c.fillStyle = '#1b1b1e'; c.fillRect(0, 0, W, H);
    // zone hors animation
    const xe = xOf(total()); if (xe < W) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(Math.max(HW, xe), RULER, W, H); }
    c.save(); c.beginPath(); c.rect(HW, 0, W - HW, H); c.clip();
    // Règle
    c.fillStyle = '#232327'; c.fillRect(HW, 0, W, RULER);
    const t0 = Math.max(0, tOf(HW)), t1 = tOf(W);
    if (fw >= 7) { c.strokeStyle = '#3b3b42'; c.lineWidth = 1; c.beginPath(); for (let f = Math.floor(t0 * fps); f <= t1 * fps; f++) { const x = Math.round(xOf(f / fps)) + .5; c.moveTo(x, RULER - 5); c.lineTo(x, RULER); } c.stroke(); }
    const step = pps < 45 ? 2 : pps > 260 ? 0.5 : 1;
    c.fillStyle = '#9a9aa3'; c.font = '600 10px Poppins, system-ui, sans-serif'; c.textBaseline = 'middle'; c.strokeStyle = '#5a5a63'; c.beginPath();
    for (let s = Math.floor(t0 / step) * step; s <= t1; s += step) { const x = Math.round(xOf(s)) + .5; c.moveTo(x, RULER - 10); c.lineTo(x, RULER); c.fillText((Number.isInteger(s) ? s : s.toFixed(1).replace('.', ',')) + 's', x + 3, 8); }
    c.stroke();
    // Piste vidéo (images)
    const vy = RULER + 4, vh = VID - 8, f0 = Math.max(0, Math.floor(t0 * fps)), f1 = Math.min(n - 1, Math.ceil(t1 * fps));
    for (let f = f0; f <= f1; f++) {
      const x = xOf(f / fps), w = Math.max(1, fw - (fw > 10 ? 2 : 0));
      rr(x, vy, w, vh, Math.min(5, w / 3)); c.fillStyle = '#fff'; c.fill();
      if (fw >= 5) { const th = thumbFor(P.frames[f].id, vh); if (th) { c.save(); rr(x, vy, w, vh, Math.min(5, w / 3)); c.clip(); const tw = vh * P.w / P.h; c.drawImage(th, x + (w - tw) / 2, vy, tw, vh); c.restore(); } }
      if (f === cur) { rr(x - 1, vy - 1, w + 2, vh + 2, 6); c.strokeStyle = '#ff5277'; c.lineWidth = 2; c.stroke(); }
      if (fw >= 26) { c.fillStyle = f === cur ? '#ff5277' : 'rgba(30,30,32,.8)'; const lbl = String(f + 1), lw = c.measureText(lbl).width + 7; rr(x + w - lw - 2, vy + 2, lw, 13, 4); c.fill(); c.fillStyle = '#fff'; c.fillText(lbl, x + w - lw + 1.5, vy + 9); }
    }
    // Pistes audio
    const top = tracksTop();
    P.tracks.forEach((t, i) => { const y = top + i * TH; c.fillStyle = i % 2 ? '#1f1f23' : '#222226'; c.fillRect(HW, y, W, TH); });
    if (drag && drag.kind === 'move' && P.tracks.length < MAX_TRACKS) { const y = top + P.tracks.length * TH; c.setLineDash([4, 4]); c.strokeStyle = '#4a4a52'; c.strokeRect(HW + 4.5, y + 4.5, W - HW - 9, GHOST - 9); c.setLineDash([]); c.fillStyle = '#6d6d76'; c.fillText('Déposer ici : nouvelle piste', HW + 14, y + GHOST / 2); }
    const order = P.clips.slice().sort((a, b) => (a.id === TL.sel) - (b.id === TL.sel));
    for (const cl of order) drawClip(cl, top);
    c.restore();
    // En-têtes de pistes
    c.fillStyle = '#262629'; c.fillRect(0, 0, HW, H); c.fillStyle = '#2d2d31'; c.fillRect(HW - 1, 0, 1, H);
    icn(FILM, HW / 2 - 10, RULER + VID / 2 - 12, 20, '#9a9aa3');
    P.tracks.forEach((t, i) => {
      const y = top + i * TH + TH / 2, col = t.muted ? '#6d6d76' : trackColor(t.id);
      icn(SPK, HW / 2 - 11, y - 11, 22, col, true); icn(t.muted ? MUT : WAV, HW / 2 - 11, y - 11, 22, col);
    });
    // Tête de lecture
    c.fillStyle = '#ff5277'; c.fillRect(px - 1, 0, 2, H);
    c.beginPath(); c.moveTo(px - 6, 0); c.lineTo(px + 6, 0); c.lineTo(px + 6, 6); c.lineTo(px, 12); c.lineTo(px - 6, 6); c.closePath(); c.fill();
    if (Audio.rec) { const rt = Audio.rec.start, re = rt + (performance.now() - Audio.rec.t0) / 1000; const x0 = xOf(rt), x1 = xOf(Math.min(re, rt + 600)); c.fillStyle = 'rgba(255,82,119,.25)'; c.fillRect(x0, top, Math.max(2, x1 - x0), TH * P.tracks.length); }
  }
  function drawClip(cl, top) {
    const P = E.proj, ti = P.tracks.findIndex(t => t.id === cl.track), sel = cl.id === TL.sel;
    let row = ti, st = cl.start, du = cl.dur;
    if (drag && drag.clip === cl && drag.kind === 'move') row = drag.row;
    const y = top + row * TH + 4, h = (row >= P.tracks.length ? GHOST : TH) - 8, x0 = xOf(st), x1 = xOf(st + du);
    if (x1 < HW || x0 > W) return;
    const col = trackColor(cl.track), muted = P.tracks[ti] && P.tracks[ti].muted;
    c.save(); c.globalAlpha = muted ? 0.4 : 1;
    rr(x0, y, Math.max(2, x1 - x0), h, 7); c.fillStyle = col + '38'; c.fill();
    c.save(); c.clip();
    // forme d'onde
    const pk = peaks.get(cl.src); if (pk) {
      const mid = y + h / 2 + 5, amp = h / 2 - 7, a = Math.max(x0, HW), b = Math.min(x1, W), norm = 0.85 / Math.max(0.03, pk.max || 1);
      c.fillStyle = col; c.beginPath();
      for (let x = Math.floor(a); x < b; x += 2) {
        const t = tOf(x), s = cl.in + (t - cl.start), i0 = Math.floor(s * PEAK_RATE), i1 = Math.max(i0 + 1, Math.floor((s + 2 / pps) * PEAK_RATE));
        let m = 0; for (let i = Math.max(0, i0); i < Math.min(pk.length, i1); i++) if (pk[i] > m) m = pk[i];
        const v = Math.max(0.6, Math.min(1, m * norm * env(cl, t)) * amp); c.rect(x, mid - v, 1.4, v * 2);
      }
      c.fill();
    }
    // fondus
    c.fillStyle = 'rgba(0,0,0,.35)';
    if (cl.fin > 0) { c.beginPath(); c.moveTo(x0, y); c.lineTo(xOf(st + cl.fin), y); c.lineTo(x0, y + h); c.fill(); }
    if (cl.fout > 0) { c.beginPath(); c.moveTo(x1, y); c.lineTo(xOf(st + du - cl.fout), y); c.lineTo(x1, y + h); c.fill(); }
    c.fillStyle = '#fff'; c.font = '600 10px Poppins, system-ui, sans-serif'; c.textBaseline = 'middle';
    c.fillText(cl.name + ((cl.vol ?? 1) !== 1 ? `  ${Math.round(cl.vol * 100)} %` : ''), Math.max(x0, HW) + 8, y + 9);
    c.restore();
    rr(x0, y, Math.max(2, x1 - x0), h, 7); c.lineWidth = sel ? 2 : 1; c.strokeStyle = sel ? '#ff5277' : col; c.stroke();
    if (sel) for (const hx of [x0, x1]) { rr(hx - 5, y + h / 2 - 11, 10, 22, 4); c.fillStyle = '#ff5277'; c.fill(); c.fillStyle = '#fff'; c.fillRect(hx - 1, y + h / 2 - 5, 2, 10); }
    c.restore();
  }

  /* ---------- Interaction ---------- */
  function pos(e) { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function hitClip(p) {
    const P = E.proj, row = Math.floor((p.y - tracksTop()) / TH); if (row < 0 || row >= P.tracks.length) return null;
    const tid = P.tracks[row].id, t = tOf(p.x);
    const list = P.clips.filter(c => c.track === tid && t >= c.start && t <= c.start + c.dur);
    return list.find(c => c.id === TL.sel) || list[list.length - 1] || null;
  }
  function setT(t, blipOn) {
    const P = E.proj, prev = Math.floor(T * P.fps + 1e-6); T = clamp(t, 0, Math.max(0, total() - 1e-4));
    const f = clamp(Math.floor(T * P.fps + 1e-6), 0, P.frames.length - 1);
    if (f !== E.fi) { E.gotoFrame(f, true); }
    if (blipOn && f !== prev) Audio.blip(f / P.fps, Math.max(0.07, 1 / P.fps));
    draw(); timeLabel();
  }
  function snapStart(cl, s) {
    const P = E.proj, fps = P.fps, lim = 9 / pps; let best = Math.round(s * fps) / fps, bd = Infinity;
    const cands = [0, T, total()]; P.clips.forEach(o => { if (o !== cl) cands.push(o.start, o.start + o.dur); });
    for (const k of cands) for (const v of [k, k - cl.dur]) { const d = Math.abs(v - s); if (d < lim && d < bd) { bd = d; best = v; } }
    return Math.max(0, best);
  }
  cv.addEventListener('pointerdown', e => {
    if (!E.proj) return; e.preventDefault(); cancelAnimationFrame(inertia); inertia = 0;
    try { cv.setPointerCapture(e.pointerId); } catch (er) { }
    const p = pos(e); pointers.set(e.pointerId, p);
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; drag = { kind: 'pinch', d0: Math.abs(a.x - b.x) || 1, pps0: pps }; return; }
    if (pointers.size > 2) return;
    if (E.playing) E.stop();
    const P = E.proj, cl = TL.selected(), base = { x0: p.x, y0: p.y, t: performance.now(), T0: T, moved: false, hist: [] };
    // en-têtes de pistes : couper / rétablir le son
    if (p.x < HW) { drag = { ...base, kind: 'head' }; return; }
    if (cl) {
      const row = P.tracks.findIndex(t => t.id === cl.track), y = tracksTop() + row * TH, x0 = xOf(cl.start), x1 = xOf(cl.start + cl.dur);
      if (p.y >= y && p.y <= y + TH) {
        if (Math.abs(p.x - x0) < 16) { drag = { ...base, kind: 'trimL', clip: cl, before: TL.snap(), o: { ...cl } }; return; }
        if (Math.abs(p.x - x1) < 16) { drag = { ...base, kind: 'trimR', clip: cl, before: TL.snap(), o: { ...cl } }; return; }
        if (p.x > x0 && p.x < x1) { drag = { ...base, kind: 'move', clip: cl, before: TL.snap(), o: { ...cl }, row }; draw(); return; }
      }
    }
    drag = { ...base, kind: 'pan' };
    const under = hitClip(p);
    if (under) drag.lp = setTimeout(() => { if (drag && drag.kind === 'pan' && !drag.moved) { TL.sel = under.id; navigator.vibrate && navigator.vibrate(15); drag = { ...base, kind: 'move', clip: under, before: TL.snap(), o: { ...under }, row: P.tracks.findIndex(t => t.id === under.track) }; bar(); draw(); } }, 380);
  });
  cv.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId) || !drag) return; const p = pos(e); pointers.set(e.pointerId, p);
    const P = E.proj, fps = P.fps;
    if (drag.kind === 'pinch') { if (pointers.size < 2) return; const [a, b] = [...pointers.values()]; pps = clamp(drag.pps0 * (Math.abs(a.x - b.x) || 1) / drag.d0, fps * 5, fps * 140); draw(); return; }
    const dx = p.x - drag.x0; if (Math.abs(dx) > 5 || Math.abs(p.y - drag.y0) > 5) drag.moved = true;
    if (!drag.moved) return;
    const cl = drag.clip, o = drag.o, dt = dx / pps;
    if (drag.kind === 'pan') { drag.hist.push({ x: p.x, t: performance.now() }); if (drag.hist.length > 6) drag.hist.shift(); setT(drag.T0 - dt, true); }
    else if (drag.kind === 'move') {
      cl.start = snapStart(cl, o.start + dt);
      drag.row = clamp(Math.floor((p.y - tracksTop()) / TH), 0, Math.min(MAX_TRACKS - 1, P.tracks.length));
      draw();
    } else if (drag.kind === 'trimL') {
      let s = Math.round((o.start + dt) * fps) / fps; s = clamp(s, Math.max(0, o.start - o.in), o.start + o.dur - 1 / fps);
      cl.start = s; cl.in = o.in + (s - o.start); cl.dur = o.dur - (s - o.start); cl.fin = Math.min(cl.fin || 0, cl.dur); draw(); badgeClip(cl);
    } else if (drag.kind === 'trimR') {
      const srcDur = (P.sources[cl.src] && P.sources[cl.src].dur) || o.in + o.dur;
      let e2 = Math.round((o.start + o.dur + dt) * fps) / fps; e2 = clamp(e2, o.start + 1 / fps, o.start + srcDur - o.in);
      cl.dur = e2 - o.start; cl.fout = Math.min(cl.fout || 0, cl.dur); draw(); badgeClip(cl);
    }
  });
  function badgeClip(cl) { const el = $('#tlClip small'); if (el) el.textContent = fmt(cl.dur); }
  function end(e) {
    if (!pointers.has(e.pointerId)) return; pointers.delete(e.pointerId);
    const d = drag; if (!d) return;
    if (d.kind === 'pinch') { if (!pointers.size) drag = null; return; }
    if (pointers.size) return;
    clearTimeout(d.lp); drag = null;
    const P = E.proj;
    if (d.kind === 'head') {
      const row = Math.floor((d.y0 - tracksTop()) / TH);
      if (row >= 0 && row < P.tracks.length) { const before = TL.snap(); P.tracks[row].muted = !P.tracks[row].muted; TL.commit(before); toast(P.tracks[row].muted ? `Piste ${row + 1} coupée` : `Piste ${row + 1} active`); }
      return;
    }
    if (d.kind === 'pan') {
      if (!d.moved) { // tap
        const p = { x: d.x0, y: d.y0 };
        if (p.y < RULER + VID) { setT(Math.floor(tOf(p.x) * P.fps) / P.fps); }
        else { const h = hitClip(p); TL.sel = h ? h.id : null; bar(); draw(); }
        return;
      }
      // inertie
      const hs = d.hist; let v = 0; if (hs.length > 1) { const a = hs[0], b = hs[hs.length - 1]; if (b.t - a.t > 0 && performance.now() - b.t < 80) v = (b.x - a.x) / (b.t - a.t); }
      let last = performance.now();
      const step = () => {
        const now = performance.now(), dtm = now - last; last = now; v *= Math.pow(0.994, dtm);
        if (Math.abs(v) < 0.02) { inertia = 0; setT(Math.floor(T * P.fps + 1e-6) / P.fps); return; }
        setT(T - v * dtm / pps); inertia = requestAnimationFrame(step);
      };
      inertia = requestAnimationFrame(step);
      return;
    }
    if (d.kind === 'move' && d.moved) {
      const cl = d.clip; if (d.row >= P.tracks.length && P.tracks.length < MAX_TRACKS) { const t = { id: uid(), name: 'Audio ' + (P.tracks.length + 1), muted: false }; P.tracks.push(t); cl.track = t.id; }
      else if (P.tracks[d.row]) cl.track = P.tracks[d.row].id;
      prune();
    }
    if (d.clip) { if (d.moved) TL.commit(d.before); else draw(); timeLabel(); }
  }
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => {
    if (!E.proj) return; e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15);
    else { if (E.playing) E.stop(); setT(T + (e.deltaX || e.deltaY) / pps); clearTimeout(cv._w); cv._w = setTimeout(() => setT(Math.floor(T * E.proj.fps + 1e-6) / E.proj.fps), 160); }
  }, { passive: false });
  document.addEventListener('keydown', e => {
    if (!TL.isOpen || !TL.sel || e.target.closest('input,textarea,[contenteditable]') || !$('#dialog').hidden) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); $('#tcDel') && $('#tcDel').click(); }
  });
})(window.PA);
