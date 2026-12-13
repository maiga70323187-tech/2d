/* Pixanim — Montage : moteur (données, médias, rendu image, son, export) */
(function (PA) {
  'use strict';
  const { clamp, uid } = PA;
  const FULL = { x: 0, y: 0, w: 1, h: 1 };
  const MG = PA.MG = {
    M: null, urls: new Map(), imgs: new Map(), bufs: new Map(), peaks: new Map(), thumbs: new Map(), vids: new Map(),
    onSeeked: null, onThumbs: null
  };
  MG.RATIOS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720], '4:5': [720, 900], '4:3': [960, 720], '3:4': [720, 960], '21:9': [1680, 720] };
  MG.FILTERS = {
    none: ['Aucun', {}], vif: ['Vif', { s: 35, c: 15 }], pop: ['Pop', { s: 65, c: 25, b: 4 }], chaud: ['Chaud', { warm: 45, s: 10 }],
    froid: ['Froid', { warm: -45, b: 3 }], doux: ['Doux', { c: -18, b: 8, s: -12 }], cine: ['Ciné', { c: 22, s: -22, warm: -18, vig: 40 }],
    vintage: ['Vintage', { sep: 40, c: -10, b: 6, vig: 45 }], sepia: ['Sépia', { sep: 85 }], nb: ['Noir et blanc', { s: -100, c: 12 }],
    drame: ['Drame', { s: -100, c: 45, b: -6, vig: 50 }], nuit: ['Nuit', { b: -22, warm: -55, s: -20 }], ete: ['Été', { warm: 30, s: 30, b: 6 }]
  };
  MG.ANIMS = { none: 'Aucune', fade: 'Fondu', zoom: 'Zoom', zoomout: 'Zoom arrière', slideL: 'Glisser ←', slideR: 'Glisser →', slideU: 'Glisser ↑', slideD: 'Glisser ↓', spin: 'Tourner', bounce: 'Rebond', blur: 'Flou', type: 'Machine à écrire' };
  MG.FX = { none: 'Aucun', kenburns: 'Zoom lent', shake: 'Tremblement', pulse: 'Pulsation', swing: 'Balancement', flash: 'Flash', glitch: 'Glitch', vhs: 'Rétro VHS', strobe: 'Stroboscope' };
  MG.TRANS = { none: 'Aucune', fade: 'Fondu enchaîné', black: 'Fondu au noir', white: 'Fondu au blanc', slideL: 'Glisser ←', slideR: 'Glisser →', slideU: 'Glisser ↑', slideD: 'Glisser ↓', zoom: 'Zoom', spin: 'Rotation', wipe: 'Balayage', circle: 'Cercle', blur: 'Flou' };

  /* ======================= Modèle ======================= */
  MG.mkey = id => `${MG.M.id}/~media/${id}`;
  MG.track = id => MG.M.tracks.find(t => t.id === id);
  MG.mainId = () => MG.M.tracks[0].id;
  MG.mains = () => MG.M.clips.filter(c => c.track === MG.mainId());
  MG.transD = (a, b) => (!a || !b || !a.trans || a.trans.type === 'none') ? 0 : Math.min(a.trans.d, a.dur / 2, b.dur / 2);
  MG.layout = () => { const ms = MG.mains(); let t = 0; ms.forEach((c, i) => { c.start = t; t += c.dur - MG.transD(c, ms[i + 1]); }); return t; };
  MG.mainEnd = () => { const ms = MG.mains(); return ms.length ? ms[ms.length - 1].start + ms[ms.length - 1].dur : 0; };
  MG.total = () => { MG.layout(); let e = 0; for (const c of MG.M.clips) e = Math.max(e, c.start + c.dur); return e; };
  MG.visual = cl => cl && cl.kind !== 'audio';
  MG.newClip = o => Object.assign({
    id: uid(), start: 0, dur: 3, in: 0, speed: 1, vol: 1, fin: 0, fout: 0, tf: { x: 0.5, y: 0.5, s: 1, r: 0 }, op: 1, flip: false, kf: [],
    crop: null, ck: null, filter: 'none', fi: 100, adj: { b: 0, c: 0, s: 0, h: 0, warm: 0, blur: 0, vig: 0 }, anim: { in: 'none', out: 'none', d: 0.5 }, fx: 'none', trans: { type: 'none', d: 0.5 }
  }, o);
  MG.newTrack = kind => {
    const M = MG.M, n = M.tracks.filter(t => t.kind === kind).length;
    const t = { id: uid(), kind, muted: false }; const order = ['main', 'overlay', 'text', 'audio'];
    let at = M.tracks.length; for (let i = M.tracks.length - 1; i >= 0; i--) { if (order.indexOf(M.tracks[i].kind) <= order.indexOf(kind)) { at = i + 1; break; } }
    M.tracks.splice(at, 0, t); return n < 8 ? t : t;
  };
  MG.freeTrack = (kind, start, dur, except) => {
    const M = MG.M, end = start + dur;
    for (const t of M.tracks) if (t.kind === kind && !M.clips.some(c => c !== except && c.track === t.id && c.start < end - 0.001 && c.start + c.dur > start + 0.001)) return t.id;
    return MG.newTrack(kind).id;
  };
  MG.prune = () => { const M = MG.M; M.tracks = M.tracks.filter((t, i) => i === 0 || M.clips.some(c => c.track === t.id)); };
  MG.srcLen = cl => { const m = MG.M.media[cl.media]; return m && (m.kind === 'video' || m.kind === 'audio') ? m.dur : Infinity; };

  /* Images clés : interpolation de la position / taille / rotation / opacité */
  MG.tfAt = (cl, lt) => {
    const b = { x: cl.tf.x, y: cl.tf.y, s: cl.tf.s, r: cl.tf.r, o: cl.op };
    const k = cl.kf; if (!k || !k.length) return b;
    if (lt <= k[0].t) return { ...k[0] }; if (lt >= k[k.length - 1].t) return { ...k[k.length - 1] };
    for (let i = 0; i < k.length - 1; i++) {
      const a = k[i], c = k[i + 1]; if (lt >= a.t && lt <= c.t) {
        const p = (lt - a.t) / Math.max(1e-6, c.t - a.t), e = p * p * (3 - 2 * p);
        return { t: lt, x: a.x + (c.x - a.x) * e, y: a.y + (c.y - a.y) * e, s: a.s + (c.s - a.s) * e, r: a.r + (c.r - a.r) * e, o: a.o + (c.o - a.o) * e };
      }
    }
    return b;
  };
  /* Applique une modification de transformation (à l'image clé si le clip en a) */
  MG.setTf = (cl, lt, f) => {
    if (cl.kf && cl.kf.length) {
      let k = cl.kf.find(k => Math.abs(k.t - lt) < 0.02);
      if (!k) { k = { ...MG.tfAt(cl, lt), t: lt }; cl.kf.push(k); cl.kf.sort((a, b) => a.t - b.t); }
      Object.assign(k, f);
    } else { if ('o' in f) { cl.op = f.o; } const g = { ...f }; delete g.o; Object.assign(cl.tf, g); }
  };

  /* ======================= Médias ======================= */
  let actx = null;
  MG.ctx = () => (actx = actx || new (window.AudioContext || window.webkitAudioContext)());
  const decode = blob => blob.arrayBuffer().then(ab => new Promise((res, rej) => { const p = MG.ctx().decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); }));
  function peaksOf(buf) {
    const R = 100, n = Math.max(1, Math.ceil(buf.duration * R)), out = new Float32Array(n), step = buf.sampleRate / R, d = buf.getChannelData(0); let mx = 0;
    for (let i = 0; i < n; i++) { let m = 0; const a = Math.floor(i * step), b = Math.min(d.length, Math.floor((i + 1) * step)); for (let j = a; j < b; j += 4) { const v = d[j] < 0 ? -d[j] : d[j]; if (v > m) m = v; } out[i] = m; if (m > mx) mx = m; }
    out.max = mx; out.rate = R; return out;
  }
  const once = (el, ev, ms = 8000) => new Promise(res => { let done = false; const f = () => { if (!done) { done = true; el.removeEventListener(ev, f); res(); } }; el.addEventListener(ev, f); setTimeout(f, ms); });
  async function probeVideo(url) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = url;
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('Vidéo illisible dans ce navigateur')); setTimeout(() => rej(new Error('Vidéo illisible (délai dépassé)')), 20000); });
    let dur = v.duration;
    if (!isFinite(dur)) { v.currentTime = 1e7; await once(v, 'durationchange', 4000); await once(v, 'seeked', 3000); dur = isFinite(v.duration) ? v.duration : v.currentTime || 1; }
    const r = { dur, w: v.videoWidth, h: v.videoHeight }; v.removeAttribute('src'); v.load(); return r;
  }
  let thumbChain = Promise.resolve();
  function genThumbs(id) {
    thumbChain = thumbChain.then(async () => {
      const m = MG.M && MG.M.media[id]; if (!m || m.kind !== 'video' || !m.w) return;
      const u = MG.urls.get(id); if (!u) return; // média retiré entre-temps (annulation)
      const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
      await once(v, 'loadeddata', 10000);
      const step = Math.max(0.5, m.dur / 60), n = Math.max(1, Math.ceil(m.dur / step)), h = 80, w = Math.round(h * m.w / m.h), arr = [];
      MG.thumbs.set(id, { step, arr });
      for (let k = 0; k < n; k++) {
        if (!MG.M || !MG.M.media[id]) break;
        v.currentTime = Math.min(Math.max(0, m.dur - 0.05), k * step + 0.02); await once(v, 'seeked', 3000);
        const c = PA.makeCanvas(w, h); try { c.getContext('2d').drawImage(v, 0, 0, w, h); } catch (e) { } arr[k] = c;
        if (k % 5 === 0) MG.onThumbs && MG.onThumbs();
      }
      MG.onThumbs && MG.onThumbs(); v.removeAttribute('src'); v.load();
    }).catch(e => console.warn(e));
  }
  async function prepare(id, blob) {
    const m = MG.M.media[id], url = URL.createObjectURL(blob); MG.urls.set(id, url);
    if (m.kind === 'image') { try { MG.imgs.set(id, await createImageBitmap(blob)); } catch (e) { const im = await PA.loadImage(url); MG.imgs.set(id, im); } }
    if (m.kind === 'audio' || (m.kind === 'video' && m.hasAudio !== false)) {
      try { const b = await decode(blob); MG.bufs.set(id, b); MG.peaks.set(id, peaksOf(b)); m.hasAudio = true; if (m.kind === 'audio') m.dur = b.duration; }
      catch (e) { if (m.kind === 'video') m.hasAudio = false; else throw new Error('Son illisible dans ce navigateur'); }
    }
    if (m.kind === 'video') genThumbs(id);
  }
  MG.addMedia = async (blob, name) => {
    const type = blob.type || '', ext = (name || '').split('.').pop().toLowerCase();
    let kind = type.startsWith('image') ? 'image' : type.startsWith('audio') ? 'audio' : type.startsWith('video') ? 'video'
      : /^(png|jpe?g|gif|webp|bmp|avif)$/.test(ext) ? 'image' : /^(mp3|wav|m4a|aac|ogg|oga|flac|opus)$/.test(ext) ? 'audio' : 'video';
    const id = uid(), m = { kind, name: (name || 'Média').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 40) };
    if (kind === 'video') {
      const url = URL.createObjectURL(blob);
      try { Object.assign(m, await probeVideo(url)); } finally { URL.revokeObjectURL(url); }
      if (!m.w) { m.kind = 'audio'; }
    }
    if (kind === 'image') { m.dur = 0; }
    MG.M.media[id] = m;
    try { await prepare(id, blob); } catch (e) { delete MG.M.media[id]; throw e; }
    if (m.kind === 'image') { const im = MG.imgs.get(id); m.w = im.width; m.h = im.height; }
    await PA.DB.putMany([[MG.mkey(id), blob]]);
    return id;
  };
  MG.loadAll = async () => {
    const M = MG.M, blobs = await PA.DB.cellsByPrefix(M.id + '/~media/');
    for (const id of Object.keys(M.media)) {
      const b = blobs.get(MG.mkey(id)); if (!b) { delete M.media[id]; continue; }
      try { await prepare(id, b); } catch (e) { console.warn(e); }
    }
    M.clips = M.clips.filter(c => !c.media || M.media[c.media]);
    M.clips.forEach(c => { if (c.rev && !M.media[c.rev.media]) delete c.rev; });
    const used = new Set(M.clips.flatMap(c => [c.media, c.rev && c.rev.media]).filter(Boolean)), dead = [];
    for (const id of Object.keys(M.media)) if (!used.has(id)) { dead.push(MG.mkey(id)); delete M.media[id]; }
    for (const k of blobs.keys()) if (!dead.includes(k) && !M.media[k.split('/~media/')[1]]) dead.push(k);
    if (dead.length) await PA.DB.putMany(dead.map(k => [k, null]));
  };
  MG.unload = () => {
    MG.stopAudio(); for (const v of MG.vids.values()) { v.pause(); v.removeAttribute('src'); v.load(); }
    MG.vids.clear(); for (const u of MG.urls.values()) URL.revokeObjectURL(u);
    MG.urls.clear(); MG.imgs.clear(); MG.bufs.clear(); MG.peaks.clear(); MG.thumbs.clear(); tcache.clear(); MG.M = null;
  };

  /* ======================= Vidéo : synchronisation ======================= */
  function vidFor(cl) {
    let v = MG.vids.get(cl.id);
    if (!v || v._src !== cl.media) {
      if (v) { v.pause(); v.removeAttribute('src'); }
      const u = MG.urls.get(cl.media); v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v._src = u ? cl.media : null; if (u) v.src = u;
      v.addEventListener('seeked', () => { if (v._want != null && Math.abs(v.currentTime - v._want) > 0.03 && v.paused) { const w = v._want; v._want = null; v.currentTime = w; } else MG.onSeeked && MG.onSeeked(); });
      v.addEventListener('loadeddata', () => MG.onSeeked && MG.onSeeked());
      MG.vids.set(cl.id, v);
    }
    return v;
  }
  MG.vidFor = vidFor;
  function syncVideo(cl, t, playing) {
    const v = vidFor(cl), m = MG.M.media[cl.media], target = clamp(cl.in + (t - cl.start) * cl.speed, 0, Math.max(0, (m.dur || 1e9) - 0.04));
    if (playing) {
      const rate = clamp(cl.speed, 0.0625, 16); if (v.playbackRate !== rate) v.playbackRate = rate;
      if (v.paused) { if (Math.abs(v.currentTime - target) > 0.05) v.currentTime = target; v.play().catch(() => { }); }
      else if (Math.abs(v.currentTime - target) > 0.35) v.currentTime = target;
    } else {
      if (!v.paused) v.pause();
      if (v.seeking) v._want = target; else if (Math.abs(v.currentTime - target) > 0.03) v.currentTime = target;
    }
    return v;
  }

  /* ======================= Texte ======================= */
  const tcache = new Map();
  function textCanvas(cl, q) {
    const T = cl.text, key = JSON.stringify(T) + '|' + q, hit = tcache.get(cl.id); if (hit && hit.key === key) return hit.cv;
    const fs = Math.max(4, T.size * q), font = `${T.bold ? 700 : 400} ${fs}px "${T.font}", system-ui, sans-serif`;
    const lines = String(T.str || ' ').split('\n'), mc = PA.makeCanvas(2, 2).getContext('2d'); mc.font = font;
    const sw = T.stroke ? fs * 0.14 : 0, pad = T.bg ? fs * 0.38 : fs * 0.12 + sw, lh = fs * 1.22;
    const tw = Math.max(...lines.map(l => mc.measureText(l).width), fs * 0.3), w = Math.ceil(tw + pad * 2 + sw), h = Math.ceil(lines.length * lh + pad * 2 - (lh - fs) * 0.5);
    const cv = PA.makeCanvas(w + 8, h + 8), c = cv.getContext('2d'); c.translate(4, 4);
    if (T.bg) { c.fillStyle = T.bg; c.beginPath(); c.roundRect ? c.roundRect(0, 0, w, h, fs * 0.28) : c.rect(0, 0, w, h); c.fill(); }
    c.font = font; c.textBaseline = 'top'; c.textAlign = T.align || 'center'; c.lineJoin = 'round';
    const ax = T.align === 'left' ? pad : T.align === 'right' ? w - pad : w / 2;
    lines.forEach((l, i) => {
      const y = pad + i * lh + (lh - fs) * 0.1;
      if (T.shadow) { c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = fs * 0.12; c.shadowOffsetY = fs * 0.06; }
      if (sw) { c.strokeStyle = T.stroke; c.lineWidth = sw * 2; c.strokeText(l, ax, y); c.shadowColor = 'transparent'; }
      c.fillStyle = T.color || '#fff'; c.fillText(l, ax, y); c.shadowColor = 'transparent';
    });
    tcache.set(cl.id, { key, cv }); return cv;
  }

  /* ======================= Géométrie et rendu ======================= */
  /* Taille de base (en unités du projet) d'un clip visuel à l'échelle 1 */
  MG.baseSize = cl => {
    const M = MG.M;
    if (cl.kind === 'color') return [M.w, M.h];
    if (cl.kind === 'text' || cl.kind === 'sticker') { const cv = textCanvas(cl, 1); return [cv.width, cv.height]; }
    const m = M.media[cl.media]; if (!m || !m.w) return [M.w, M.h];
    const cr = cl.crop || FULL, sw = m.w * cr.w, sh = m.h * cr.h;
    const f = Math.min(M.w / sw, M.h / sh); return [sw * f, sh * f];
  };
  /* Géométrie à l'écran (sans animations) : centre, taille, rotation */
  MG.geom = (cl, t, W, H) => {
    const k = W / MG.M.w, f = MG.tfAt(cl, t - cl.start), [bw, bh] = MG.baseSize(cl);
    return { cx: f.x * W, cy: f.y * H, w: bw * f.s * k, h: bh * f.s * k, r: f.r * Math.PI / 180 };
  };
  const ease = p => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
  const backOut = p => { const s = 1.70158; p = clamp(p, 0, 1) - 1; return p * p * ((s + 1) * p + s) + 1; };
  const hash = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
  function filterStr(cl, k, extraBlur) {
    const pr = (MG.FILTERS[cl.filter] || MG.FILTERS.none)[1], f = (cl.fi ?? 100) / 100, a = cl.adj || {};
    const v = n => (a[n] || 0) + (pr[n] || 0) * f;
    const b = v('b'), c = v('c'), s = v('s'), h = v('h'), sep = v('sep'), bl = (a.blur || 0) / 10 + extraBlur;
    let out = '';
    if (b) out += `brightness(${(1 + b / 100).toFixed(3)}) `; if (c) out += `contrast(${(1 + c / 100).toFixed(3)}) `;
    if (s) out += `saturate(${Math.max(0, 1 + s / 100).toFixed(3)}) `; if (h) out += `hue-rotate(${h}deg) `;
    if (sep) out += `sepia(${(sep / 100).toFixed(3)}) `; if (cl.fx === 'vhs') out += 'sepia(.25) saturate(1.3) contrast(1.1) ';
    if (bl > 0.05) out += `blur(${(bl * k * 2).toFixed(2)}px) `;
    return { str: out.trim(), warm: v('warm'), vig: v('vig') };
  }
  const used = new Set();
  function drawClip(c, cl, t, W, H, tr, o) {
    const M = MG.M, k = W / M.w, lt = t - cl.start, f = MG.tfAt(cl, lt);
    let x = f.x, y = f.y, s = f.s, r = f.r, op = f.o, reveal = 1, blurX = 0;
    const A = cl.anim || {}, d = Math.min(A.d || 0.5, cl.dur / 2);
    const anim = (type, p) => {
      const e = ease(p);
      switch (type) {
        case 'fade': op *= p; break;
        case 'zoom': s *= 0.4 + 0.6 * e; op *= Math.min(1, p * 2); break;
        case 'zoomout': s *= 1.7 - 0.7 * e; op *= p; break;
        case 'slideL': x -= (1 - e) * 0.8; break; case 'slideR': x += (1 - e) * 0.8; break;
        case 'slideU': y += (1 - e) * 0.6; break; case 'slideD': y -= (1 - e) * 0.6; break;
        case 'spin': r -= (1 - e) * 180; s *= 0.3 + 0.7 * e; op *= p; break;
        case 'bounce': s *= backOut(p); break;
        case 'blur': blurX += (1 - p) * 4; op *= Math.min(1, p * 1.5); break;
        case 'type': reveal = Math.min(reveal, p); break;
      }
    };
    if (A.in && A.in !== 'none' && lt < d) anim(A.in, lt / d);
    if (A.out && A.out !== 'none' && lt > cl.dur - d) anim(A.out, (cl.dur - lt) / d);
    let flash = 0;
    switch (cl.fx) {
      case 'kenburns': s *= 1 + 0.18 * (lt / Math.max(0.1, cl.dur)); break;
      case 'shake': x += Math.sin(lt * 47) * 0.009; y += Math.cos(lt * 39) * 0.009; break;
      case 'pulse': s *= 1 + 0.06 * Math.sin(lt * 7); break;
      case 'swing': r += Math.sin(lt * 3) * 7; break;
      case 'flash': flash = Math.max(0, 1 - (lt % 1) / 0.25) * 0.7; break;
      case 'strobe': if (Math.floor(lt * 8) % 2) op *= 0.25; break;
      case 'glitch': { const g = Math.floor(lt * 14); if (hash(g) > 0.72) { x += (hash(g + 3) - 0.5) * 0.05; y += (hash(g + 7) - 0.5) * 0.02; } } break;
    }
    if (tr && tr.alpha != null) op *= tr.alpha;
    if (op <= 0.003) return;
    let src = null, bw, bh;
    if (cl.kind === 'video') {
      const m = M.media[cl.media]; if (!m) return; const v = syncVideo(cl, t, o.playing); used.add(cl.id);
      if (v.readyState < 2) { const th = MG.thumbs.get(cl.media); src = th && th.arr[clamp(Math.round((cl.in + lt * cl.speed) / th.step), 0, th.arr.length - 1)]; if (!src) return; }
      else src = v;
      [bw, bh] = MG.baseSize(cl);
    } else if (cl.kind === 'image') { src = MG.imgs.get(cl.media); if (!src) return; [bw, bh] = MG.baseSize(cl); }
    else if (cl.kind === 'text' || cl.kind === 'sticker') { const q = clamp(Math.round(k * s * 4) / 4, 0.25, 6); src = textCanvas(cl, q); bw = src.width / q; bh = src.height / q; }
    else { bw = M.w; bh = M.h; }
    const dw = bw * s * k, dh = bh * s * k;
    let sx = 0, sy = 0, sw = 0, sh = 0;
    if (src && (cl.kind === 'video' || cl.kind === 'image')) {
      const iw = src.videoWidth || src.width, ih = src.videoHeight || src.height, cr = cl.crop || FULL;
      sx = cr.x * iw; sy = cr.y * ih; sw = Math.max(1, cr.w * iw); sh = Math.max(1, cr.h * ih);
      if (cl.ck && cl.ck.on) {
        const q = Math.min(1, 1920 / Math.max(sw, sh)), kw = Math.max(2, Math.round(Math.min(sw * q, Math.abs(dw) * 1.25 + 2))), kh = Math.max(2, Math.round(Math.min(sh * q, Math.abs(dh) * 1.25 + 2)));
        const kc = MG.key(src, sx, sy, sw, sh, kw, kh, cl.ck); if (kc) { src = kc; sx = sy = 0; sw = kc.width; sh = kc.height; }
      }
    }
    const blit = () => sw ? c.drawImage(src, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh) : c.drawImage(src, -dw / 2, -dh / 2, dw, dh);
    c.save();
    if (tr) {
      if (tr.clip) { c.beginPath(); tr.clip(c); c.clip(); }
      c.translate(W / 2 + (tr.dx || 0), H / 2 + (tr.dy || 0)); c.rotate(tr.r || 0); c.scale(tr.s || 1, tr.s || 1); c.translate(-W / 2, -H / 2);
      blurX += tr.blur || 0;
    }
    c.translate(x * W, y * H); c.rotate(r * Math.PI / 180); if (cl.flip) c.scale(-1, 1);
    c.globalAlpha = clamp(op, 0, 1);
    const F = filterStr(cl, k, blurX); if (F.str) c.filter = F.str;
    if (cl.kind === 'color') { c.fillStyle = cl.color || '#000'; c.fillRect(-dw / 2, -dh / 2, dw, dh); }
    else if (reveal < 1) { c.beginPath(); c.rect(-dw / 2, -dh / 2, dw * reveal, dh); c.clip(); blit(); }
    else blit();
    c.filter = 'none';
    const solid = (cl.kind === 'video' || cl.kind === 'image' || cl.kind === 'color') && !(cl.ck && cl.ck.on);
    if (solid && F.warm) { c.globalCompositeOperation = 'soft-light'; c.fillStyle = F.warm > 0 ? `rgba(255,140,20,${Math.min(1, F.warm / 100) * 0.6})` : `rgba(30,120,255,${Math.min(1, -F.warm / 100) * 0.6})`; c.fillRect(-dw / 2, -dh / 2, dw, dh); c.globalCompositeOperation = 'source-over'; }
    if (solid && F.vig > 0) { const g = c.createRadialGradient(0, 0, Math.min(dw, dh) * 0.3, 0, 0, Math.hypot(dw, dh) / 2); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${Math.min(1, F.vig / 100) * 0.85})`); c.fillStyle = g; c.fillRect(-dw / 2, -dh / 2, dw, dh); }
    if (solid && cl.fx === 'vhs') { c.fillStyle = 'rgba(0,0,0,.16)'; for (let yy = -dh / 2; yy < dh / 2; yy += Math.max(2, 3 * k)) c.fillRect(-dw / 2, yy, dw, Math.max(1, k)); }
    if (flash) { c.fillStyle = `rgba(255,255,255,${flash})`; c.fillRect(-dw / 2, -dh / 2, dw, dh); }
    c.restore();
  }
  function transFx(type, p, W, H) {
    const e = p * p * (3 - 2 * p);
    switch (type) {
      case 'fade': return { a: {}, b: { alpha: e } };
      case 'black': return { pre: '#000', a: { alpha: clamp(1 - 2 * p, 0, 1) }, b: { alpha: clamp(2 * p - 1, 0, 1) } };
      case 'white': return { pre: '#fff', a: { alpha: clamp(1 - 2 * p, 0, 1) }, b: { alpha: clamp(2 * p - 1, 0, 1) } };
      case 'slideL': return { a: { dx: -e * W }, b: { dx: (1 - e) * W } };
      case 'slideR': return { a: { dx: e * W }, b: { dx: -(1 - e) * W } };
      case 'slideU': return { a: { dy: -e * H }, b: { dy: (1 - e) * H } };
      case 'slideD': return { a: { dy: e * H }, b: { dy: -(1 - e) * H } };
      case 'zoom': return { a: { s: 1 + e * 0.8, alpha: 1 - e }, b: { s: 0.6 + 0.4 * e, alpha: e } };
      case 'spin': return { a: { r: e * Math.PI / 2, s: 1 - e * 0.5, alpha: 1 - e }, b: { r: -(1 - e) * Math.PI / 2, s: 0.5 + 0.5 * e, alpha: e } };
      case 'wipe': return { a: {}, b: { clip: c => c.rect(0, 0, W * e, H) } };
      case 'circle': return { a: {}, b: { clip: c => c.arc(W / 2, H / 2, Math.max(0.1, e * Math.hypot(W, H) / 2), 0, Math.PI * 2) } };
      case 'blur': return { a: { blur: e * 3, alpha: 1 - e * 0.5 }, b: { blur: (1 - e) * 3, alpha: e } };
      default: return { a: {}, b: {} };
    }
  }
  /* Rendu complet d'une image du montage au temps t sur un contexte W×H */
  MG.render = (c, t, W, H, o = {}) => {
    const M = MG.M; used.clear();
    c.save(); c.globalAlpha = 1; c.fillStyle = M.bg.color || '#000'; c.fillRect(0, 0, W, H);
    const ms = MG.mains(); let A = null, B = null;
    for (const cl of ms) if (t >= cl.start && t < cl.start + cl.dur) { if (!A) A = cl; else if (!B) B = cl; }
    if (!A && ms.length && t >= MG.mainEnd() - 1e-6 && t <= MG.mainEnd() + 0.05) A = ms[ms.length - 1];
    const p = A && B ? clamp((t - B.start) / Math.max(0.01, A.start + A.dur - B.start), 0, 1) : 0;
    const bgClip = B && p >= 0.5 ? B : A;
    if (M.bg.mode === 'blur' && bgClip && bgClip.kind !== 'color' && !(bgClip.ck && bgClip.ck.on)) {
      const k = W / M.w, [bw, bh] = MG.baseSize(bgClip), cover = Math.max(M.w / bw, M.h / bh) * 1.08;
      const tmp = { ...bgClip, tf: { x: 0.5, y: 0.5, s: cover, r: 0 }, kf: [], anim: {}, fx: 'none', op: 1, adj: { ...bgClip.adj, blur: (bgClip.adj.blur || 0) + 30 / Math.max(0.3, k), b: (bgClip.adj.b || 0) - 18 } };
      drawClip(c, tmp, Math.min(t, bgClip.start + bgClip.dur - 1e-3), W, H, null, o);
    }
    for (const tr of M.tracks) {
      if (tr.kind === 'audio' || tr.hidden) continue;
      if (tr === M.tracks[0]) {
        if (A && B) { const T = transFx(A.trans.type, p, W, H); if (T.pre) { c.fillStyle = T.pre; c.fillRect(0, 0, W, H); } drawClip(c, A, t, W, H, T.a, o); drawClip(c, B, t, W, H, T.b, o); }
        else if (A) drawClip(c, A, Math.min(t, A.start + A.dur - 1e-3), W, H, null, o);
        continue;
      }
      for (const cl of M.clips) if (cl.track === tr.id && t >= cl.start && t < cl.start + cl.dur) drawClip(c, cl, t, W, H, null, o);
    }
    c.restore();
    for (const [id, v] of MG.vids) if (!used.has(id) && !v.paused) v.pause();
  };
  MG.isReady = () => { for (const id of used) { const v = MG.vids.get(id); if (v && (v.readyState < 2 || v.seeking)) return false; } return true; };

  /* ======================= Son ======================= */
  let live = [];
  function schedule(ac, dest, base, t0, tEnd, list) {
    const M = MG.M, muted = new Set(M.tracks.filter(t => t.muted).map(t => t.id));
    for (const cl of M.clips) {
      if (muted.has(cl.track) || (cl.kind !== 'video' && cl.kind !== 'audio') || cl.vol <= 0 || cl.audioOff) continue;
      const buf = MG.bufs.get(cl.media); if (!buf) continue;
      const s0 = Math.max(t0, cl.start), s1 = Math.min(tEnd, cl.start + cl.dur); if (s1 - s0 < 0.01) continue;
      const off = cl.in + (s0 - cl.start) * cl.speed; if (off >= buf.duration - 0.01) continue;
      const at = t => base + (t - t0), g = ac.createGain(); g.connect(dest);
      const fi = Math.min(cl.fin || 0, cl.dur), fo = Math.min(cl.fout || 0, cl.dur), e = cl.start + cl.dur;
      const env = t => { let v = cl.vol; if (fi > 0 && t < cl.start + fi) v *= clamp((t - cl.start) / fi, 0, 1); if (fo > 0 && t > e - fo) v *= clamp((e - t) / fo, 0, 1); return v; };
      const pts = [s0, s1, cl.start + fi, e - fo].filter(t => t >= s0 && t <= s1).sort((a, b) => a - b);
      g.gain.setValueAtTime(env(pts[0]), at(pts[0])); for (const t of pts.slice(1)) g.gain.linearRampToValueAtTime(env(t), at(t));
      const s = ac.createBufferSource(); s.buffer = buf; s.playbackRate.value = cl.speed; s.connect(g);
      s.start(at(s0), off, Math.min(buf.duration - off, (s1 - s0) * cl.speed));
      list && list.push(s);
    }
  }
  MG.playAudio = t => { MG.stopAudio(); const ac = MG.ctx(); ac.resume && ac.resume(); schedule(ac, ac.destination, ac.currentTime + 0.06, t, Infinity, live); };
  MG.stopAudio = () => { live.forEach(s => { try { s.stop(); } catch (e) { } }); live = []; };
  MG.blip = (t, d) => { MG.stopAudio(); const ac = MG.ctx(); ac.resume && ac.resume(); schedule(ac, ac.destination, ac.currentTime + 0.01, t, t + d, live); };

  /* Effets sonores générés (aucun fichier externe) */
  MG.SFX = { pop: 'Pop', whoosh: 'Whoosh', ding: 'Ding', bip: 'Bip', tambour: 'Tambour', applaus: 'Applaudissements', boing: 'Boing', clic: 'Clic' };
  MG.makeSfx = async name => {
    const sr = 44100, len = { whoosh: 0.9, applaus: 2.2, ding: 1.4, boing: 0.8, tambour: 0.6 }[name] || 0.35;
    const oc = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.ceil(sr * len), sr), now = 0;
    const noise = () => { const b = oc.createBuffer(1, Math.ceil(sr * len), sr), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = oc.createBufferSource(); s.buffer = b; return s; };
    const g = oc.createGain(); g.connect(oc.destination);
    if (name === 'pop') { const o = oc.createOscillator(); o.frequency.setValueAtTime(900, now); o.frequency.exponentialRampToValueAtTime(180, now + 0.12); g.gain.setValueAtTime(0.8, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.15); o.connect(g); o.start(); }
    if (name === 'bip') { const o = oc.createOscillator(); o.type = 'square'; o.frequency.value = 1000; g.gain.setValueAtTime(0.25, now); g.gain.setValueAtTime(0.25, now + 0.2); g.gain.linearRampToValueAtTime(0, now + 0.24); o.connect(g); o.start(); }
    if (name === 'clic') { const n = noise(); const f = oc.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2000; g.gain.setValueAtTime(0.9, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.03); n.connect(f); f.connect(g); n.start(); }
    if (name === 'ding') { [1, 2.76, 5.4].forEach((m, i) => { const o = oc.createOscillator(), gg = oc.createGain(); o.frequency.value = 880 * m; gg.gain.setValueAtTime(0.4 / (i + 1), now); gg.gain.exponentialRampToValueAtTime(0.001, now + len); o.connect(gg); gg.connect(oc.destination); o.start(); }); }
    if (name === 'boing') { const o = oc.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(120, now); o.frequency.exponentialRampToValueAtTime(420, now + 0.25); o.frequency.exponentialRampToValueAtTime(200, now + len); const l = oc.createOscillator(), lg = oc.createGain(); l.frequency.value = 18; lg.gain.value = 30; l.connect(lg); lg.connect(o.frequency); l.start(); g.gain.setValueAtTime(0.6, now); g.gain.exponentialRampToValueAtTime(0.001, now + len); o.connect(g); o.start(); }
    if (name === 'tambour') { const o = oc.createOscillator(); o.frequency.setValueAtTime(150, now); o.frequency.exponentialRampToValueAtTime(45, now + 0.4); g.gain.setValueAtTime(1, now); g.gain.exponentialRampToValueAtTime(0.001, now + len); o.connect(g); o.start(); }
    if (name === 'whoosh') { const n = noise(), f = oc.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(300, now); f.frequency.exponentialRampToValueAtTime(3000, now + len * 0.6); f.frequency.exponentialRampToValueAtTime(800, now + len); g.gain.setValueAtTime(0.001, now); g.gain.exponentialRampToValueAtTime(0.9, now + len * 0.5); g.gain.exponentialRampToValueAtTime(0.001, now + len); n.connect(f); f.connect(g); n.start(); }
    if (name === 'applaus') { for (let i = 0; i < 70; i++) { const n = noise(), f = oc.createBiquadFilter(), gg = oc.createGain(), t = Math.random() * (len - 0.3); f.type = 'bandpass'; f.frequency.value = 1200 + Math.random() * 1800; gg.gain.setValueAtTime(0, 0); gg.gain.setValueAtTime(0.5, t); gg.gain.exponentialRampToValueAtTime(0.001, t + 0.06); n.connect(f); f.connect(gg); gg.connect(oc.destination); n.start(); } }
    return MG.wav(await oc.startRendering());
  };
  MG.wav = buf => {
    const ch = buf.numberOfChannels, n = buf.length, sr = buf.sampleRate, dv = new DataView(new ArrayBuffer(44 + n * ch * 2));
    const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
    ws(0, 'RIFF'); dv.setUint32(4, 36 + n * ch * 2, true); ws(8, 'WAVE'); ws(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
    dv.setUint16(22, ch, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true);
    ws(36, 'data'); dv.setUint32(40, n * ch * 2, true);
    const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = clamp(data[c][i], -1, 1); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
    return new Blob([dv], { type: 'audio/wav' });
  };

  /* ======================= Export (rendu en temps réel) ======================= */
  MG.exportVideo = async ({ short, fps, onProgress, cancelled }) => {
    const M = MG.M, total = MG.total(); if (total <= 0) throw new Error('Le montage est vide.');
    const sc = short / Math.min(M.w, M.h), W = Math.round(M.w * sc / 2) * 2, H = Math.round(M.h * sc / 2) * 2;
    const mime = PA.Enc.videoMime(); if (!mime) throw new Error('Votre navigateur ne sait pas enregistrer de vidéo.');
    const cv = PA.makeCanvas(W, H), c = cv.getContext('2d'), stream = cv.captureStream(fps);
    const ac = new (window.AudioContext || window.webkitAudioContext)(), dest = ac.createMediaStreamDestination();
    dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    MG.render(c, 0, W, H, { playing: false });
    for (let i = 0; i < 60 && !MG.isReady(); i++) await PA.sleep(50);
    MG.render(c, 0, W, H, { playing: false });
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: clamp(W * H * fps * 0.15, 2e6, 16e6), audioBitsPerSecond: 160000 });
    const chunks = []; rec.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
    const done = new Promise(r => (rec.onstop = r));
    await ac.resume(); rec.start(250);
    const list = [], base = ac.currentTime + 0.15; schedule(ac, dest, base, 0, total, list);
    await new Promise(res => {
      const tick = () => {
        if (cancelled && cancelled()) return res();
        const t = ac.currentTime - base;
        MG.render(c, Math.max(0, Math.min(t, total - 1e-3)), W, H, { playing: t >= 0 });
        onProgress && onProgress(clamp(t / total, 0, 1));
        if (t >= total) return res();
        requestAnimationFrame(tick);
      };
      tick();
    });
    rec.stop(); await done; list.forEach(s => { try { s.stop(); } catch (e) { } }); ac.close();
    for (const v of MG.vids.values()) v.pause();
    if (cancelled && cancelled()) return null;
    return { blob: new Blob(chunks, { type: mime.split(';')[0] }), W, H };
  };

  /* ======================= Fond vert (incrustation par couleur) ======================= */
  /* Distance de chrominance (Cb, Cr) entre chaque pixel et la couleur clé, adoucissement des bords et
     réduction du reflet coloré (même principe que les filtres « chroma key » des logiciels de diffusion). */
  const uvOf = (r, g, b) => [r * -0.100644 + g * -0.338572 + b * 0.439216 + 0.501961, r * 0.439216 + g * -0.398942 + b * -0.040274 + 0.501961];
  let gl = null, glc = null, glOk = null, glU = null, glOut = null;
  function glInit() {
    glOk = false;
    try {
      glc = document.createElement('canvas'); gl = glc.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false, alpha: true });
      if (!gl) return false;
      const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;uniform vec4 cr;varying vec2 v;void main(){v=cr.xy+p*cr.zw;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}'));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float;varying vec2 v;uniform sampler2D t;uniform vec2 k,px;uniform float sim,sm,sp;
        vec2 uv(vec3 c){return vec2(c.r*-.100644+c.g*-.338572+c.b*.439216+.501961,c.r*.439216+c.g*-.398942+c.b*-.040274+.501961);}
        float d(vec2 o){return distance(uv(texture2D(t,v+o).rgb),k);}
        void main(){vec4 c=texture2D(t,v);
          float m=(d(vec2(0.))*2.+d(vec2(px.x,0.))+d(vec2(-px.x,0.))+d(vec2(0.,px.y))+d(vec2(0.,-px.y)))/6.;
          float b=m-sim;float a=pow(clamp(b/max(sm,.002),0.,1.),1.5);float s=pow(clamp(b/max(sp,.002),0.,1.),1.5);
          float l=dot(c.rgb,vec3(.2126,.7152,.0722));vec3 col=mix(vec3(l),c.rgb,s);a*=c.a;gl_FragColor=vec4(col*a,a);}`));
      gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      gl.useProgram(pr);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([a, b]) => gl.texParameteri(gl.TEXTURE_2D, a, b));
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      glU = {}; ['cr', 'k', 'px', 'sim', 'sm', 'sp'].forEach(n => (glU[n] = gl.getUniformLocation(pr, n)));
      glOut = document.createElement('canvas'); glOk = true;
    } catch (e) { console.warn('Incrustation WebGL indisponible', e); gl = null; glOk = false; }
    return glOk;
  }
  function keyCPU(src, sx, sy, sw, sh, w, h, ck, ku, kv) {
    const q = Math.min(1, 640 / Math.max(w, h)), W = Math.max(2, Math.round(w * q)), H = Math.max(2, Math.round(h * q));
    const cv = PA.makeCanvas(W, H), c = cv.getContext('2d', { willReadFrequently: true }); c.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    const id = c.getImageData(0, 0, W, H), d = id.data, sim = ck.sim, sm = Math.max(0.002, ck.sm), sp = Math.max(0.002, ck.sp);
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, [u, v] = uvOf(r, g, b), bm = Math.hypot(u - ku, v - kv) - sim;
      const a = Math.pow(clamp(bm / sm, 0, 1), 1.5), s = Math.pow(clamp(bm / sp, 0, 1), 1.5), l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      d[i] = (l + (r - l) * s) * 255; d[i + 1] = (l + (g - l) * s) * 255; d[i + 2] = (l + (b - l) * s) * 255; d[i + 3] *= a;
    }
    c.putImageData(id, 0, 0); return cv;
  }
  /* Renvoie un canevas w×h contenant la zone (sx, sy, sw, sh) de la source, couleur clé retirée */
  MG.key = (src, sx, sy, sw, sh, w, h, ck) => {
    const { r, g, b } = PA.hexToRgb(ck.color || '#00ff00'), [ku, kv] = uvOf(r / 255, g / 255, b / 255);
    if (glOk === null) glInit();
    if (glOk) {
      try {
        const iw = src.videoWidth || src.width, ih = src.videoHeight || src.height;
        if (glc.width !== w || glc.height !== h) { glc.width = w; glc.height = h; }
        gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.uniform4f(glU.cr, sx / iw, sy / ih, sw / iw, sh / ih); gl.uniform2f(glU.k, ku, kv); gl.uniform2f(glU.px, 1 / iw, 1 / ih);
        gl.uniform1f(glU.sim, ck.sim); gl.uniform1f(glU.sm, ck.sm); gl.uniform1f(glU.sp, ck.sp);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        /* copie dans un canevas 2D : plusieurs clips incrustés peuvent être dessinés dans la même image */
        if (glOut.width !== w || glOut.height !== h) { glOut.width = w; glOut.height = h; }
        const oc = glOut.getContext('2d'); oc.clearRect(0, 0, w, h); oc.drawImage(glc, 0, 0); return glOut;
      } catch (e) { console.warn(e); glOk = false; }
    }
    try { return keyCPU(src, sx, sy, sw, sh, w, h, ck, ku, kv); } catch (e) { return null; }
  };
  MG.CK_DEF = { on: true, color: '#00ff00', sim: 0.4, sm: 0.08, sp: 0.1 };

  /* Image source courante d'un clip (vidéo synchronisée, vignette de secours ou photo), sans recadrage */
  MG.frameSrc = (cl, t) => {
    if (cl.kind === 'image') { const im = MG.imgs.get(cl.media); return im ? { src: im, iw: im.width, ih: im.height } : null; }
    if (cl.kind !== 'video' || !MG.M.media[cl.media]) return null;
    const v = syncVideo(cl, t, false);
    if (v.readyState >= 2 && v.videoWidth) return { src: v, iw: v.videoWidth, ih: v.videoHeight };
    const th = MG.thumbs.get(cl.media), s = th && th.arr[clamp(Math.round((cl.in + (t - cl.start) * cl.speed) / th.step), 0, th.arr.length - 1)];
    return s ? { src: s, iw: s.width, ih: s.height } : null;
  };
  /* Couleur de la source (non incrustée) au point (nx, ny) de la zone affichée du clip, 0..1 */
  MG.pickColor = (cl, t, nx, ny) => {
    const f = MG.frameSrc(cl, t); if (!f) return null; const cr = cl.crop || FULL;
    const px = clamp((cr.x + nx * cr.w) * f.iw, 0, f.iw - 1), py = clamp((cr.y + ny * cr.h) * f.ih, 0, f.ih - 1);
    const cv = PA.makeCanvas(5, 5), c = cv.getContext('2d', { willReadFrequently: true });
    c.drawImage(f.src, Math.max(0, px - 2), Math.max(0, py - 2), 5, 5, 0, 0, 5, 5);
    const d = c.getImageData(0, 0, 5, 5).data; let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return n ? PA.rgbToHex(r / n, g / n, b / n) : null;
  };

  /* ======================= Lecture inversée ======================= */
  function reverseBuf(buf, a, len) {
    const sr = buf.sampleRate, s0 = Math.max(0, Math.floor(a * sr)), n = Math.max(1, Math.min(buf.length - s0, Math.round(len * sr)));
    const out = MG.ctx().createBuffer(buf.numberOfChannels, n, sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const src = buf.getChannelData(ch), dst = out.getChannelData(ch); for (let i = 0; i < n; i++) dst[i] = src[s0 + n - 1 - i]; }
    return out;
  }
  /* Phase 1 : lecture du passage et capture de chaque image (JPEG en mémoire) */
  async function grabFrames(mid, a, len, onP, cancelled) {
    const m = MG.M.media[mid], sc = Math.min(1, 1280 / Math.max(m.w, m.h)), W = Math.max(2, Math.round(m.w * sc / 2) * 2), H = Math.max(2, Math.round(m.h * sc / 2) * 2);
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = MG.urls.get(mid);
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1'; document.body.appendChild(v);
    const cv = PA.makeCanvas(W, H), c = cv.getContext('2d'), out = []; let pending = 0;
    const shoot = t => { c.drawImage(v, 0, 0, W, H); pending++; cv.toBlob(b => { pending--; if (b) out.push({ t, b }); }, 'image/jpeg', 0.9); };
    try {
      await once(v, 'loadeddata', 10000); v.currentTime = a; await once(v, 'seeked', 5000);
      shoot(v.currentTime);
      const end = Math.min(m.dur, a + len);
      await new Promise(res => {
        let fin = false, last = -1;
        const done = () => { if (fin) return; fin = true; v.pause(); clearTimeout(guard); res(); };
        const step = t => { if (fin) return; if (cancelled()) return done(); if (t > last + 0.001) { last = t; shoot(t); } onP(clamp((t - a) / len, 0, 1)); if (t >= end - 0.001) done(); };
        if ('requestVideoFrameCallback' in v) { const cb = (now, md) => { step(md.mediaTime); if (!fin) v.requestVideoFrameCallback(cb); }; v.requestVideoFrameCallback(cb); }
        else { const tick = () => { if (fin) return; step(v.currentTime); requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
        v.onended = done;
        const guard = setTimeout(done, (len + 8) * 1000);
        v.play().catch(done);
      });
      for (let i = 0; i < 100 && pending; i++) await PA.sleep(30);
    } finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); }
    out.sort((x, y) => x.t - y.t); return { frames: out, W, H };
  }
  /* Crée une copie inversée du passage utilisé par le clip (vidéo + son) et renvoie le nouveau média */
  MG.reverse = async (cl, { onProgress = () => { }, cancelled = () => false } = {}) => {
    const M = MG.M, m = M.media[cl.media]; if (!m) throw new Error('Média introuvable');
    const a = cl.in, len = Math.max(0.1, Math.min(cl.dur * cl.speed, (m.dur || 0) - cl.in));
    const name = m.name.replace(/ \(inversé\)$/, '') + ' (inversé)';
    if (cl.kind === 'audio') {
      const buf = MG.bufs.get(cl.media); if (!buf) throw new Error('Son illisible');
      onProgress(0.5); const id = await MG.addMedia(MG.wav(reverseBuf(buf, a, len)), name + '.wav'); onProgress(1);
      return { id, len, lead: 0 };
    }
    const mime = PA.Enc.videoMime(); if (!mime) throw new Error('Votre navigateur ne sait pas enregistrer de vidéo.');
    const { frames, W, H } = await grabFrames(cl.media, a, len, f => onProgress(f * 0.5), cancelled);
    if (cancelled()) return null; if (!frames.length) throw new Error('Impossible de lire les images de la vidéo');
    /* Phase 2 : relecture des images à l'envers, enregistrée en temps réel avec le son inversé */
    const fps = 30, cv = PA.makeCanvas(W, H), c = cv.getContext('2d'), stream = cv.captureStream(fps), buf = MG.bufs.get(cl.media) && m.hasAudio !== false ? MG.bufs.get(cl.media) : null;
    const ac = new (window.AudioContext || window.webkitAudioContext)(), lead = 0.05;
    let rsrc = null;
    if (buf) { const dest = ac.createMediaStreamDestination(); dest.stream.getAudioTracks().forEach(t => stream.addTrack(t)); rsrc = ac.createBufferSource(); rsrc.buffer = reverseBuf(buf, a, len); rsrc.connect(dest); }
    const bmp = new Map(), loading = new Set(), ts = frames.map(f => f.t);
    const near = st => { let lo = 0, hi = ts.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid] < st) lo = mid + 1; else hi = mid; } return lo > 0 && Math.abs(ts[lo - 1] - st) < Math.abs(ts[lo] - st) ? lo - 1 : lo; };
    const load = i => { if (i < 0 || i >= frames.length || bmp.has(i) || loading.has(i)) return; loading.add(i); createImageBitmap(frames[i].b).then(b => { bmp.set(i, b); loading.delete(i); }, () => loading.delete(i)); };
    const first = near(a + len); load(first); for (let i = 0; i < 40 && !bmp.has(first); i++) await PA.sleep(20);
    if (bmp.has(first)) c.drawImage(bmp.get(first), 0, 0, W, H);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: clamp(W * H * fps * 0.2, 2e6, 12e6), audioBitsPerSecond: 160000 });
    const chunks = []; rec.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
    const stopped = new Promise(r => (rec.onstop = r));
    await ac.resume(); rec.start(250); const base = ac.currentTime + lead; if (buf) rsrc.start(base);
    let shown = -1;
    await new Promise(res => {
      const tick = () => {
        if (cancelled()) return res();
        const t = ac.currentTime - base, i = near(a + len - clamp(t, 0, len));
        for (let j = 1; j <= 8; j++) load(i - j);
        if (i !== shown && bmp.has(i)) { c.drawImage(bmp.get(i), 0, 0, W, H); shown = i; for (const [k, b] of bmp) if (k > i + 2) { b.close && b.close(); bmp.delete(k); } }
        onProgress(0.5 + 0.5 * clamp(t / len, 0, 1));
        if (t >= len + 1 / fps) return res();
        requestAnimationFrame(tick);
      };
      tick();
    });
    rec.stop(); await stopped; try { rsrc && rsrc.stop(); } catch (e) { } ac.close(); bmp.forEach(b => b.close && b.close());
    if (cancelled()) return null;
    const id = await MG.addMedia(new Blob(chunks, { type: mime.split(';')[0] }), name);
    return { id, len, lead };
  };
  /* Capture de l'image d'un clip vidéo au temps t (pour « Figer ») */
  MG.grabFrame = async (cl, t) => {
    const v = syncVideo(cl, t, false); if (v.seeking) await once(v, 'seeked', 2000); if (v.readyState < 2) await once(v, 'loadeddata', 3000);
    const m = MG.M.media[cl.media], cv = PA.makeCanvas(m.w, m.h); cv.getContext('2d').drawImage(v, 0, 0, m.w, m.h);
    return PA.canvasToBlob(cv);
  };
})(window.PA);
