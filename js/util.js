/* Pixanim – utilitaires communs */
'use strict';
window.PA = window.PA || {};
(function (PA) {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const icon = (id, extra = '') => `<svg ${extra}><use href="#i-${id}"/></svg>`;
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- Couleurs ---------- */
  function hexToRgb(h) {
    h = String(h || '').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    if (isNaN(n)) return { r: 0, g: 0, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  const rgbToHex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0;
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s: mx ? d / mx : 0, v: mx };
  }
  function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360;
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    let r, g, b;
    if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
    else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
  }
  const hsvToHex = (h, s, v) => { const c = hsvToRgb(h, s, v); return rgbToHex(c.r, c.g, c.b); };
  const hexToHsv = hex => { const c = hexToRgb(hex); return rgbToHsv(c.r, c.g, c.b); };

  /* ---------- Toast ---------- */
  let toastT;
  function toast(msg, ms = 2200) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), ms);
  }

  /* ---------- Dialogues (remplacent alert/confirm/prompt) ---------- */
  function dialog({ title = '', html = '', ok = 'OK', cancel = 'Annuler', danger = false, onOpen } = {}) {
    return new Promise(res => {
      const d = $('#dialog');
      d.innerHTML = `<div class="dbox" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${html}<div class="dact">${cancel ? `<button class="mute" data-r="0">${esc(cancel)}</button>` : ''}<button data-r="1" ${danger ? 'style="color:#ff6b6b"' : ''}>${esc(ok)}</button></div></div>`;
      d.hidden = false;
      const close = v => { d.hidden = true; d.innerHTML = ''; res(v); };
      d.onclick = e => {
        const b = e.target.closest('[data-r]');
        if (b) close(b.dataset.r === '1' ? (d._val ? d._val() : true) : null);
        else if (e.target === d) close(null);
      };
      d._val = null;
      if (onOpen) onOpen(d.firstElementChild, f => (d._val = f));
    });
  }
  const confirmBox = (title, text, ok = 'Confirmer', danger = true) => dialog({ title, html: `<p>${esc(text)}</p>`, ok, danger });
  function promptBox(title, value = '', placeholder = '', multiline = false) {
    return dialog({
      title, ok: 'Valider',
      html: `<div class="fld">${multiline ? `<textarea id="dlgIn" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input type="text" id="dlgIn" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="60">`}</div>`,
      onOpen: (box, setVal) => {
        const i = $('#dlgIn', box); setTimeout(() => { i.focus(); i.select && i.select(); }, 50);
        setVal(() => i.value);
        if (!multiline) i.onkeydown = e => { if (e.key === 'Enter') $('[data-r="1"]', box).click(); };
      }
    });
  }

  /* ---------- Feuille du bas ---------- */
  let sheetClose = null;
  function openSheet(html, onBind, onClose) {
    const s = $('#sheet'), sc = $('#scrim');
    s.innerHTML = html; s.hidden = false; sc.hidden = false;
    sc.onclick = closeSheet;
    sheetClose = onClose || null;
    if (onBind) onBind(s);
    return s;
  }
  function closeSheet() {
    const s = $('#sheet'); if (s.hidden) return;
    s.hidden = true; $('#scrim').hidden = true; s.innerHTML = '';
    const f = sheetClose; sheetClose = null; if (f) f();
  }

  /* ---------- Écran plein (sous-écran) ---------- */
  function openFull(html, onBind) {
    const f = $('#full'); f.innerHTML = html; f.classList.add('active');
    if (onBind) onBind(f);
    return f;
  }
  function closeFull() { const f = $('#full'); f.classList.remove('active'); f.innerHTML = ''; }

  /* ---------- Fichiers ---------- */
  function pickFile(accept, capture) {
    return new Promise(res => {
      const old = $('#fileIn');
      const inp = old.cloneNode(); old.replaceWith(inp);
      inp.accept = accept || ''; if (capture) inp.setAttribute('capture', capture); else inp.removeAttribute('capture');
      inp.onchange = () => res(inp.files && inp.files[0] || null);
      inp.click();
    });
  }
  const readAsDataURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  async function dataURLToBlob(u) { const r = await fetch(u); return r.blob(); }
  const canvasToBlob = (c, type = 'image/png', q) => new Promise(res => c.toBlob(res, type, q));

  /* Téléchargement : capacité « downloads » de l'hôte si présente, sinon lien classique */
  let dlCap;
  async function getDownloads() {
    if (dlCap !== undefined) return dlCap;
    dlCap = null;
    try {
      if (window.claude && typeof window.claude.use === 'function') {
        dlCap = await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 4000))]);
      }
    } catch (e) { dlCap = null; }
    return dlCap;
  }
  async function saveFile(blob, filename) {
    const cap = await getDownloads();
    if (cap) {
      try { await cap.save({ filename, data: blob }); return true; }
      catch (e) { toast('Téléchargement refusé ou impossible'); return false; }
    }
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      return true;
    } catch (e) { toast('Téléchargement impossible ici'); return false; }
  }
  async function shareFile(blob, filename, title) {
    try {
      const file = new File([blob], filename, { type: blob.type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return true; }
    } catch (e) { if (e && e.name === 'AbortError') return false; }
    toast('Partage non disponible : utilisez Télécharger');
    return false;
  }

  /* Curseurs : remplissage coloré */
  function paintRange(r) { const p = ((r.value - r.min) / (r.max - r.min)) * 100; r.style.setProperty('--p', p + '%'); }
  document.addEventListener('input', e => { if (e.target.type === 'range') paintRange(e.target); });

  const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); }; };
  const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function fmtDur(frames, fps) { const s = frames / fps; const m = Math.floor(s / 60); return m + ':' + String(Math.floor(s % 60)).padStart(2, '0'); }
  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

  Object.assign(PA, {
    $, $$, esc, clamp, uid, icon, lerp, hexToRgb, rgbToHex, rgbToHsv, hsvToRgb, hsvToHex, hexToHsv,
    toast, dialog, confirmBox, promptBox, openSheet, closeSheet, openFull, closeFull, pickFile, readAsDataURL,
    loadImage, dataURLToBlob, canvasToBlob, saveFile, shareFile, paintRange, debounce, nextFrame, sleep, fmtDur, makeCanvas
  });
})(window.PA);
