/* Pixanim – encodeurs : GIF animé, archive ZIP, vidéo (MediaRecorder) */
'use strict';
(function (PA) {
  /* ================= GIF ================= */
  class Bytes {
    constructor() { this.chunks = []; this.cur = new Uint8Array(65536); this.n = 0; }
    byte(b) { if (this.n === this.cur.length) { this.chunks.push(this.cur); this.cur = new Uint8Array(65536); this.n = 0; } this.cur[this.n++] = b; }
    word(w) { this.byte(w & 255); this.byte((w >> 8) & 255); }
    str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); }
    arr(a) { for (let i = 0; i < a.length; i++) this.byte(a[i]); }
    blob(type) { this.chunks.push(this.cur.slice(0, this.n)); return new Blob(this.chunks, { type }); }
  }

  // Quantification « median cut » sur un échantillon de pixels
  function medianCut(samples, maxColors) {
    let boxes = [samples];
    const range = (b) => {
      let mn = [255, 255, 255], mx = [0, 0, 0];
      for (let i = 0; i < b.length; i += 3) for (let k = 0; k < 3; k++) { const v = b[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
      const r = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]]; const ch = r.indexOf(Math.max(...r));
      return { ch, size: r[ch] };
    };
    while (boxes.length < maxColors) {
      let best = -1, bs = -1, bch = 0;
      boxes.forEach((b, i) => { if (b.length < 6) return; const r = range(b); const score = r.size * Math.sqrt(b.length / 3); if (score > bs) { bs = score; best = i; bch = r.ch; } });
      if (best < 0 || bs <= 0) break;
      const b = boxes[best], n = b.length / 3, idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      idx.sort((a, c) => b[a * 3 + bch] - b[c * 3 + bch]);
      const half = n >> 1, A = new Uint8Array(half * 3), Bx = new Uint8Array((n - half) * 3);
      for (let i = 0; i < n; i++) { const t = i < half ? A : Bx, j = i < half ? i : i - half, s = idx[i] * 3; t[j * 3] = b[s]; t[j * 3 + 1] = b[s + 1]; t[j * 3 + 2] = b[s + 2]; }
      boxes.splice(best, 1, A, Bx);
    }
    return boxes.filter(b => b.length).map(b => { let r = 0, g = 0, bl = 0; const n = b.length / 3; for (let i = 0; i < b.length; i += 3) { r += b[i]; g += b[i + 1]; bl += b[i + 2]; } return [Math.round(r / n), Math.round(g / n), Math.round(bl / n)]; });
  }

  function lzw(indices, minCode, out) {
    out.byte(minCode);
    const clear = 1 << minCode, eoi = clear + 1;
    let codeSize = minCode + 1, next = eoi + 1;
    let dict = new Map();
    let buf = 0, bits = 0; const block = [];
    const flushBlock = () => { if (block.length) { out.byte(block.length); out.arr(block); block.length = 0; } };
    const emit = code => { buf |= code << bits; bits += codeSize; while (bits >= 8) { block.push(buf & 255); if (block.length === 255) flushBlock(); buf >>= 8; bits -= 8; } };
    emit(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i], key = prefix * 4096 + k;
      const hit = dict.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix);
      if (next < 4096) { dict.set(key, next++); if (next > (1 << codeSize) && codeSize < 12) codeSize++; }
      else { emit(clear); dict = new Map(); codeSize = minCode + 1; next = eoi + 1; }
      prefix = k;
    }
    emit(prefix); emit(eoi);
    if (bits > 0) block.push(buf & 255);
    flushBlock(); out.byte(0);
  }

  /* o: { w, h, count, delayCs, transparent, getFrame: async i => ImageData, onProgress } */
  async function encodeGIF(o) {
    const { w, h, count } = o;
    // 1. Échantillonnage pour la palette
    const sampleFrames = Math.min(count, 10), per = Math.ceil(60000 / sampleFrames);
    // pas premier avec la largeur : sinon l'échantillon retombe toujours sur les mêmes colonnes et rate les petites zones
    const gcd = (a, b) => (b ? gcd(b, a % b) : a);
    let step = Math.max(1, Math.floor((w * h) / per)); while (step > 1 && gcd(step, w) !== 1) step++;
    const samples = [];
    for (let s = 0; s < sampleFrames; s++) {
      const fi = Math.floor(s * count / sampleFrames), d = (await o.getFrame(fi)).data;
      for (let p = s % step; p < w * h; p += step) { const i = p * 4; if (o.transparent && d[i + 3] < 128) continue; samples.push(d[i], d[i + 1], d[i + 2]); }
    }
    if (!samples.length) samples.push(0, 0, 0);
    const pal = medianCut(Uint8Array.from(samples), o.transparent ? 255 : 256);
    const off = o.transparent ? 1 : 0;
    const table = new Uint8Array(256 * 3);
    pal.forEach((c, i) => table.set(c, (i + off) * 3));
    const cache = new Int16Array(32768).fill(-1);
    const nearest = (r, g, b) => {
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let v = cache[key]; if (v >= 0) return v;
      let best = 0, bd = 1e9;
      for (let i = 0; i < pal.length; i++) { const c = pal[i], dr = c[0] - r, dg = c[1] - g, db = c[2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3; if (d < bd) { bd = d; best = i; } }
      v = best + off; cache[key] = v; return v;
    };
    // 2. En-tête
    const out = new Bytes();
    out.str('GIF89a'); out.word(w); out.word(h); out.byte(0xF7); out.byte(0); out.byte(0); out.arr(table);
    out.str('!\xFF\x0BNETSCAPE2.0'); out.byte(3); out.byte(1); out.word(0); out.byte(0); // boucle infinie
    // 3. Images
    const idx = new Uint8Array(w * h);
    for (let f = 0; f < count; f++) {
      const d = (await o.getFrame(f)).data;
      for (let p = 0, i = 0; p < w * h; p++, i += 4) idx[p] = (o.transparent && d[i + 3] < 128) ? 0 : nearest(d[i], d[i + 1], d[i + 2]);
      out.byte(0x21); out.byte(0xF9); out.byte(4); out.byte(o.transparent ? 0x09 : 0x04); out.word(o.delayCs); out.byte(0); out.byte(0);
      out.byte(0x2C); out.word(0); out.word(0); out.word(w); out.word(h); out.byte(0);
      lzw(idx, 8, out);
      if (o.onProgress) o.onProgress((f + 1) / count);
      if (f % 2) await PA.sleep(0);
    }
    out.byte(0x3B);
    return out.blob('image/gif');
  }

  /* ================= ZIP (sans compression) ================= */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(a) { let c = 0xFFFFFFFF; for (let i = 0; i < a.length; i++) c = CRC[(c ^ a[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function makeZip(files) { // [{name, data:Uint8Array}]
    const parts = [], central = []; let offset = 0;
    const enc = new TextEncoder();
    const le = (n, b) => { const a = new Uint8Array(b); for (let i = 0; i < b; i++) a[i] = (n >>> (8 * i)) & 255; return a; };
    for (const f of files) {
      const name = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
      const head = [le(0x04034b50, 4), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(sz, 4), le(sz, 4), le(name.length, 2), le(0, 2), name];
      const hl = head.reduce((s, a) => s + a.length, 0);
      parts.push(...head, f.data);
      central.push(le(0x02014b50, 4), le(20, 2), le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc, 4), le(sz, 4), le(sz, 4), le(name.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(offset, 4), name);
      offset += hl + sz;
    }
    const cl = central.reduce((s, a) => s + a.length, 0);
    const end = [le(0x06054b50, 4), le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cl, 4), le(offset, 4), le(0, 2)];
    return new Blob([...parts, ...central, ...end], { type: 'application/zip' });
  }

  /* ================= Vidéo (enregistrement en temps réel du canevas) ================= */
  function videoMime(pref) {
    if (!window.MediaRecorder) return null;
    const mp4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4'];
    const webm = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    const order = pref === 'webm' ? [...webm, ...mp4] : [...mp4, ...webm];
    return order.find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || null;
  }
  /* o: { canvas, fps, total, draw(i), audio: {buffer, startSec, volume} | null, mime, onProgress } */
  async function recordVideo(o) {
    const mime = o.mime || videoMime();
    if (!mime) throw new Error('Votre navigateur ne sait pas enregistrer de vidéo. Essayez le GIF.');
    const stream = o.canvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    let actx = null, src = null;
    if (o.audio && o.audio.buffer) {
      try {
        actx = new (window.AudioContext || window.webkitAudioContext)();
        const dest = actx.createMediaStreamDestination(); const gain = actx.createGain(); gain.gain.value = o.audio.volume ?? 1;
        gain.connect(dest); src = actx.createBufferSource(); src.buffer = o.audio.buffer; src.connect(gain);
        dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
      } catch (e) { actx = null; }
    }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 });
    const chunks = []; rec.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
    const done = new Promise(r => (rec.onstop = r));
    o.draw(0); if (track.requestFrame) track.requestFrame();
    rec.start(250);
    const t0 = performance.now(), dt = 1000 / o.fps;
    if (actx && src) { const st = o.audio.startSec || 0; if (st >= 0) src.start(actx.currentTime + st); else src.start(actx.currentTime, -st); }
    for (let i = 0; i < o.total; i++) {
      if (i) { o.draw(i); if (track.requestFrame) track.requestFrame(); }
      if (o.onProgress) o.onProgress((i + 1) / o.total);
      const wait = t0 + (i + 1) * dt - performance.now();
      if (wait > 0) await PA.sleep(wait);
    }
    if (track.requestFrame) track.requestFrame();
    await PA.sleep(Math.max(80, dt));
    rec.stop(); await done;
    stream.getTracks().forEach(t => t.stop());
    if (actx) { try { src.stop(); } catch (e) { } actx.close(); }
    return new Blob(chunks, { type: mime.split(';')[0] });
  }

  PA.Enc = { encodeGIF, makeZip, crc32, recordVideo, videoMime };
})(window.PA);
