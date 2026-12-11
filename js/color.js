/* Pixanim – sélecteur de couleurs : roue, classique, harmonie, valeurs, nuancier */
'use strict';
(function (PA) {
  const { $, $$, esc, clamp, icon, hsvToHex, hexToHsv, hexToRgb, rgbToHex, rgbToHsv } = PA;
  const LS = 'pixanim.palettes', LSR = 'pixanim.recent';
  const DEFAULT_PALETTES = [
    { name: 'Basique', colors: ['#000000', '#FFFFFF', '#9E9E9E', '#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#00C7BE', '#007AFF', '#5856D6', '#AF52DE', '#FF2D55'] },
    { name: 'Croquis', colors: ['#2B2B2B', '#5C5C5C', '#8E8E8E', '#C7C7C7', '#E9E4D8', '#F6E7B4', '#B5D5E8'] },
    { name: 'Animation rétro', colors: ['#E63946', '#F1FAEE', '#A8DADC', '#457B9D', '#1D3557', '#FFB703', '#6D597A'] },
    { name: 'Peaux', colors: ['#FFE0BD', '#F1C27D', '#E0AC69', '#C68642', '#8D5524', '#6B3E26', '#3D2314'] },
    { name: 'Sahel', colors: ['#C8553D', '#E9A23B', '#F2D0A4', '#7A4419', '#3E7C59', '#2E86AB', '#F6F1E9'] },
    { name: 'Pastel', colors: ['#FFB5C2', '#FFDAC1', '#FFF5BA', '#C7F2C4', '#B5EAEA', '#C3C7F5', '#E2C2F2'] },
    { name: 'Pop', colors: ['#7CFC00', '#FFD300', '#FF2E93', '#B620E0', '#00E5FF', '#FF6B00', '#1B1B1B'] }
  ];
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v || d; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const palettes = () => load(LS, JSON.parse(JSON.stringify(DEFAULT_PALETTES)));
  const recent = () => load(LSR, ['#000000', '#FF5277', '#FFFFFF', '#9E9E9E', '#FF3B30', '#007AFF']);
  function pushRecent(hex) { const r = recent().filter(c => c !== hex); r.unshift(hex); save(LSR, r.slice(0, 12)); }

  let st = null; // état courant { h,s,v, prev, onChange, onDone, mode, harm }
  const hex = () => hsvToHex(st.h, st.s, st.v);

  function open(initial, onChange, onDone, eyedropper) {
    const hsv = hexToHsv(initial || '#000000');
    st = { h: hsv.h, s: hsv.s, v: hsv.v, prev: (initial || '#000000').toUpperCase(), onChange, onDone, eyedropper, mode: load('pixanim.cpmode', 'swatch'), harm: 'comp' };
    PA.openFull(`<div class="cp">
      <div class="cphead"><button class="ib" id="cpClose" aria-label="Fermer">${icon('close')}</button>
        <div class="mid">${eyedropper ? `<button class="ib" id="cpPick" aria-label="Pipette">${icon('picker')}</button>` : ''}</div>
        <div class="cmp" title="Couleur précédente / actuelle"><i id="cpPrev"></i><i id="cpCur"></i></div></div>
      <div class="cpbody" id="cpBody"></div>
      <nav class="cpmodes">${[['wheel', 'Roue', 'circle'], ['classic', 'Classique', 'selrect'], ['harmony', 'Harmonie', 'sparkle'], ['values', 'Valeurs', 'settings'], ['swatch', 'Nuancier', 'grid']]
        .map(([m, n, i]) => `<button data-m="${m}">${icon(i)}<span>${n}</span></button>`).join('')}</nav></div>`, f => {
      $('#cpClose', f).onclick = close;
      $('#cpPrev', f).style.background = st.prev;
      $('#cpPrev', f).onclick = () => setHex(st.prev);
      if (eyedropper) $('#cpPick', f).onclick = () => { const cb = st.eyedropper; close(); cb(); };
      $$('.cpmodes button', f).forEach(b => (b.onclick = () => { st.mode = b.dataset.m; save('pixanim.cpmode', st.mode); render(); }));
      render();
    });
  }
  function close() {
    if (!st) return;
    const h = hex(); pushRecent(h);
    const done = st.onDone; st = null; PA.closeFull(); if (done) done(h);
  }
  function emit() { const h = hex(); $('#cpCur').style.background = h; if (st.onChange) st.onChange(h); syncMarks(); }
  function setHex(h) { const v = hexToHsv(h); st.h = v.h; st.s = v.s; st.v = v.v; emit(); render(); }

  let syncMarks = () => { };
  function render() {
    $$('.cpmodes button').forEach(b => b.classList.toggle('on', b.dataset.m === st.mode));
    $('#cpCur').style.background = hex();
    const body = $('#cpBody'); body.innerHTML = ''; syncMarks = () => { };
    ({ wheel: renderWheel, classic: renderClassic, harmony: renderHarmony, values: renderValues, swatch: renderSwatches })[st.mode](body);
    if (st.mode !== 'swatch') body.insertAdjacentHTML('beforeend', palHTML('Récentes', recent(), -1, false));
    bindSwatches(body);
  }

  /* ---------- Roue : anneau de teinte + carré saturation/valeur ---------- */
  function wheelCanvas(body, withSquare = true) {
    const W = Math.min(300, body.clientWidth - 20 || 300);
    const cv = document.createElement('canvas'); cv.className = 'wheelc';
    const dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = W * dpr; cv.style.width = cv.style.height = W + 'px';
    body.appendChild(cv);
    const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const R = W / 2, ring = 26, inner = R - ring - 8, sq = inner * Math.SQRT2 * 0.98;
    const base = document.createElement('canvas'); base.width = W * dpr; base.height = W * dpr;
    const b = base.getContext('2d'); b.scale(dpr, dpr);
    for (let a = 0; a < 360; a += 1) {
      b.beginPath(); b.strokeStyle = `hsl(${a},100%,50%)`; b.lineWidth = ring;
      b.arc(R, R, R - ring / 2 - 2, (a - 90.6) * Math.PI / 180, (a - 89) * Math.PI / 180); b.stroke();
    }
    function draw() {
      c.clearRect(0, 0, W, W); c.drawImage(base, 0, 0, W, W);
      if (withSquare) {
        const x0 = R - sq / 2, y0 = R - sq / 2;
        c.fillStyle = hsvToHex(st.h, 1, 1); c.fillRect(x0, y0, sq, sq);
        let g = c.createLinearGradient(x0, 0, x0 + sq, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(x0, y0, sq, sq);
        g = c.createLinearGradient(0, y0, 0, y0 + sq); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(x0, y0, sq, sq);
        mark(c, x0 + st.s * sq, y0 + (1 - st.v) * sq, hex());
      }
      const a = (st.h - 90) * Math.PI / 180, rr = R - ring / 2 - 2;
      mark(c, R + Math.cos(a) * rr, R + Math.sin(a) * rr, hsvToHex(st.h, 1, 1));
      if (cv._extra) cv._extra(c, R, rr);
    }
    let zone = null;
    drag(cv, (x, y, start) => {
      const dx = x - R, dy = y - R, d = Math.hypot(dx, dy);
      if (start) zone = d > inner + 4 ? 'ring' : (withSquare ? 'sq' : null);
      if (zone === 'ring') st.h = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
      else if (zone === 'sq') { st.s = clamp((x - (R - sq / 2)) / sq, 0, 1); st.v = clamp(1 - (y - (R - sq / 2)) / sq, 0, 1); }
      emit(); draw();
    });
    draw(); return { cv, draw };
  }
  function mark(c, x, y, fill) { c.beginPath(); c.arc(x, y, 10, 0, Math.PI * 2); c.fillStyle = fill; c.fill(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke(); c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,.5)'; c.stroke(); }
  function drag(el, fn) {
    el.style.touchAction = 'none';
    el.onpointerdown = e => {
      el.setPointerCapture(e.pointerId);
      const r = el.getBoundingClientRect(); fn(e.clientX - r.left, e.clientY - r.top, true, r);
      el.onpointermove = ev => { const r2 = el.getBoundingClientRect(); fn(ev.clientX - r2.left, ev.clientY - r2.top, false, r2); };
      el.onpointerup = el.onpointercancel = () => (el.onpointermove = null);
    };
  }
  function renderWheel(body) { const w = wheelCanvas(body); syncMarks = w.draw; }

  /* ---------- Classique : grand rectangle S/V + barre de teinte ---------- */
  function renderClassic(body) {
    const W = Math.min(520, body.clientWidth - 4 || 320), H = 220;
    const cv = document.createElement('canvas'); const dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; cv.style.cssText = `width:${W}px;height:${H}px;display:block;margin:8px auto;border-radius:12px;touch-action:none`;
    body.appendChild(cv); const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const draw = () => {
      c.fillStyle = hsvToHex(st.h, 1, 1); c.fillRect(0, 0, W, H);
      let g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000'); c.fillStyle = g; c.fillRect(0, 0, W, H);
      mark(c, st.s * W, (1 - st.v) * H, hex());
    };
    drag(cv, (x, y) => { st.s = clamp(x / W, 0, 1); st.v = clamp(1 - y / H, 0, 1); emit(); draw(); });
    const hs = slider(body, 'H', () => st.h / 360, v => (st.h = v * 360), x => hsvToHex(x * 360, 1, 1), () => Math.round(st.h) + '°');
    syncMarks = () => { draw(); hs(); }; draw();
  }

  /* ---------- Curseur dégradé générique ---------- */
  function slider(body, label, get, set, colorAt, fmt) {
    const row = document.createElement('div'); row.className = 'slid';
    row.innerHTML = `<span>${label}</span><canvas></canvas><b></b>`; body.appendChild(row);
    const cv = row.children[1], out = row.children[2];
    const draw = () => {
      const w = cv.clientWidth || 240, h = 24, dpr = Math.min(2, devicePixelRatio || 1);
      if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
      const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = c.createLinearGradient(12, 0, w - 12, 0);
      for (let i = 0; i <= 12; i++) g.addColorStop(i / 12, colorAt(i / 12));
      c.clearRect(0, 0, w, h); c.fillStyle = g; c.beginPath(); c.roundRect ? c.roundRect(0, 0, w, h, 12) : c.rect(0, 0, w, h); c.fill();
      const x = 12 + get() * (w - 24); c.beginPath(); c.arc(x, h / 2, 9, 0, Math.PI * 2); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = 'rgba(0,0,0,.4)'; c.stroke();
      out.textContent = fmt();
    };
    drag(cv, (x) => { const w = cv.clientWidth; set(clamp((x - 12) / (w - 24), 0, 1)); emit(); });
    requestAnimationFrame(draw); return draw;
  }

  /* ---------- Valeurs : HSV + RVB + hexadécimal ---------- */
  function renderValues(body) {
    body.insertAdjacentHTML('beforeend', `<div class="hexrow"><span>Hexadécimal</span><input id="cpHex" maxlength="7" spellcheck="false" autocomplete="off"></div>`);
    const hx = $('#cpHex', body); hx.value = hex();
    hx.onchange = () => { const v = hx.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v) || /^#?[0-9a-f]{3}$/i.test(v)) setHex((v[0] === '#' ? v : '#' + v).toUpperCase()); else hx.value = hex(); };
    const rgb = () => hexToRgb(hex());
    const setRGB = (k, v) => { const c = rgb(); c[k] = v * 255; const n = rgbToHsv(c.r, c.g, c.b); st.h = n.s ? n.h : st.h; st.s = n.s; st.v = n.v; };
    const draws = [
      slider(body, 'T', () => st.h / 360, v => (st.h = v * 360), x => hsvToHex(x * 360, 1, 1), () => Math.round(st.h) + '°'),
      slider(body, 'S', () => st.s, v => (st.s = v), x => hsvToHex(st.h, x, st.v), () => Math.round(st.s * 100) + '%'),
      slider(body, 'L', () => st.v, v => (st.v = v), x => hsvToHex(st.h, st.s, x), () => Math.round(st.v * 100) + '%'),
      slider(body, 'R', () => rgb().r / 255, v => setRGB('r', v), x => { const c = rgb(); return rgbToHex(x * 255, c.g, c.b); }, () => Math.round(rgb().r)),
      slider(body, 'V', () => rgb().g / 255, v => setRGB('g', v), x => { const c = rgb(); return rgbToHex(c.r, x * 255, c.b); }, () => Math.round(rgb().g)),
      slider(body, 'B', () => rgb().b / 255, v => setRGB('b', v), x => { const c = rgb(); return rgbToHex(c.r, c.g, x * 255); }, () => Math.round(rgb().b))
    ];
    syncMarks = () => { draws.forEach(d => d()); if (document.activeElement !== hx) hx.value = hex(); };
  }

  /* ---------- Harmonie ---------- */
  const HARM = { comp: ['Complémentaire', [0, 180]], ana: ['Analogue', [0, -30, 30]], tri: ['Triade', [0, 120, 240]], tet: ['Tétrade', [0, 90, 180, 270]], split: ['Divisée', [0, 150, 210]] };
  function renderHarmony(body) {
    body.insertAdjacentHTML('beforeend', `<div class="seg" id="hSeg">${Object.entries(HARM).map(([k, [n]]) => `<button data-h="${k}" class="${k === st.harm ? 'on' : ''}">${n}</button>`).join('')}</div>`);
    const w = wheelCanvas(body, false);
    const row = document.createElement('div'); row.className = 'harm'; body.appendChild(row);
    const cols = () => HARM[st.harm][1].map(o => hsvToHex(st.h + o, Math.max(st.s, 0.35), Math.max(st.v, 0.45)));
    const drawRow = () => { row.innerHTML = cols().map(c => `<button style="background:${c}" data-c="${c}" aria-label="${c}"></button>`).join(''); };
    w.cv._extra = (c, R, rr) => { HARM[st.harm][1].slice(1).forEach(o => { const a = (st.h + o - 90) * Math.PI / 180; mark(c, R + Math.cos(a) * rr, R + Math.sin(a) * rr, hsvToHex(st.h + o, 1, 1)); }); };
    w.draw();
    row.onclick = e => { const b = e.target.closest('[data-c]'); if (b) setHex(b.dataset.c); };
    $$('#hSeg button', body).forEach(b => (b.onclick = () => { st.harm = b.dataset.h; render(); }));
    syncMarks = () => { w.draw(); drawRow(); }; drawRow();
  }

  /* ---------- Nuancier ---------- */
  function palHTML(name, colors, idx, editable) {
    return `<div class="pal" data-p="${idx}"><h5><span>${esc(name)}</span>${editable ? `<button class="ib" style="width:28px;height:24px" data-delpal="${idx}" aria-label="Supprimer la palette">${icon('trash', 'style="width:16px;height:16px"')}</button>` : ''}</h5><div class="sws">${colors.map((c, i) => `<button style="background:${c}" data-c="${c}" data-i="${i}" aria-label="${c}"></button>`).join('')}${editable ? `<button class="addc" data-add="${idx}" aria-label="Ajouter la couleur actuelle">${icon('plus')}</button>` : ''}</div></div>`;
  }
  function renderSwatches(body) {
    body.innerHTML = palHTML('Récentes', recent(), -1, false) + palettes().map((p, i) => palHTML(p.name, p.colors, i, true)).join('') +
      `<button class="btn" id="newPal" style="width:100%;margin:8px 0 16px">${'Nouvelle palette'}</button><p style="font-size:12px;color:var(--mute);text-align:center">Appui long sur une pastille pour la retirer.</p>`;
    $('#newPal', body).onclick = async () => {
      const n = await PA.promptBox('Nouvelle palette', 'Ma palette'); if (!n) return;
      const p = palettes(); p.push({ name: n.slice(0, 30), colors: [hex()] }); save(LS, p); render();
    };
  }
  function bindSwatches(body) {
    let lp = null, fired = false;
    body.onpointerdown = e => {
      const b = e.target.closest('[data-c]'); fired = false; if (!b) return;
      const p = +b.closest('.pal').dataset.p;
      if (p >= 0) lp = setTimeout(async () => {
        fired = true;
        if (await PA.confirmBox('Retirer la couleur', `Retirer ${b.dataset.c} de la palette ?`, 'Retirer')) {
          const ps = palettes(); ps[p].colors.splice(+b.dataset.i, 1); save(LS, ps); render();
        }
      }, 550);
    };
    body.onpointerup = body.onpointercancel = () => clearTimeout(lp);
    body.onclick = async e => {
      if (fired) return;
      const sw = e.target.closest('[data-c]'); if (sw) return setHex(sw.dataset.c);
      const add = e.target.closest('[data-add]');
      if (add) { const ps = palettes(); const pc = ps[+add.dataset.add]; if (!pc.colors.includes(hex())) pc.colors.push(hex()); save(LS, ps); render(); return; }
      const dp = e.target.closest('[data-delpal]');
      if (dp) { const ps = palettes(); if (await PA.confirmBox('Supprimer la palette', `Supprimer « ${ps[+dp.dataset.delpal].name} » ?`, 'Supprimer')) { ps.splice(+dp.dataset.delpal, 1); save(LS, ps); render(); } }
    };
  }

  PA.ColorPicker = { open, close, pushRecent, recent, isOpen: () => !!st };
})(window.PA);
