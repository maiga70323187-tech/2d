/* Pixanim – interface de l'éditeur : barres, panneaux, menus */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, clamp, toast, openSheet, closeSheet } = PA;
  const E = PA.E;
  const BLENDS = [['source-over', 'Normal'], ['multiply', 'Produit'], ['screen', 'Superposition claire'], ['overlay', 'Incrustation'], ['darken', 'Obscurcir'], ['lighten', 'Éclaircir'], ['color-dodge', 'Densité couleur −'], ['difference', 'Différence'], ['hue', 'Teinte'], ['color', 'Couleur']];

  const UI = PA.UI = {};
  let bound = false;

  UI.enterEditor = () => {
    $$('.screen').forEach(s => s.classList.remove('active')); $('#editor').classList.add('active');
    if (!bound) { bind(); bound = true; }
    UI.selectTool(E.tool, true); UI.showActionBar(null); UI.updateHeader(); $('#eRuler').classList.toggle('on', false); $('#eMoveCanvas').classList.toggle('on', E.moveMode);
  };
  UI.updateHeader = () => { if (!E.proj) return; $('#layerBadge').textContent = E.proj.layers.length; E.updateUndo(); PA.Char && PA.Char.sync(); const tl = PA.Timeline && PA.Timeline.isOpen; $('#eAudio').classList.toggle('on', !!tl); $('#eAudio').classList.toggle('dot', !tl && PA.Audio.hasAudio()); };
  UI.setPlaying = p => { $('#ePlay use').setAttribute('href', p ? '#i-pause' : '#i-play'); $('#ePlay').setAttribute('aria-label', p ? 'Pause' : 'Lecture'); };
  UI.markStrip = (idx = E.fi, playing) => {
    $$('#strip .fr[data-i]').forEach(b => b.classList.toggle('on', +b.dataset.i === idx));
    const on = $(`#strip .fr[data-i="${idx}"]`); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: playing ? 'auto' : 'smooth' });
    if (!playing && UI.bar === 'frame') UI.showActionBar('frame');
    PA.Timeline && PA.Timeline.sync();
  };

  /* ======================= Outils ======================= */
  UI.selectTool = async (t, silent) => {
    if (E.floating && t !== E.tool) await E.commitFloating();
    E.tool = t; E.mode = null; E.closePopover();
    $$('#toolPill .tb').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    if (!silent) UI.showOpts(true); else UI.showOpts(false);
    UI.sculptRow(); E.redraw();
  };
  UI.showOpts = show => { E.showOpts = show; $('#toolPill').hidden = show; $('#optPill').hidden = !show; if (show) UI.refreshOpts(); };
  UI.refreshOpts = () => {
    const p = $('#optPill'); if (p.hidden) return;
    const t = E.tool, ic = { brush: 'brush', eraser: 'eraser', sculpt: 'sculpt', skel: 'bone', shape: 'shapes', lasso: 'lasso', fill: 'fill', text: 'text' }[t];
    let h = `<button class="tb on" data-o="back" aria-label="Outils">${icon(ic)}</button>`;
    if (t === 'brush' || t === 'eraser') {
      const s = E.brushSet();
      h += `<button class="tb" data-o="type" aria-label="Type de pinceau" style="width:64px"><canvas id="optPrev" width="128" height="52"></canvas></button>
            <button class="tb" data-o="size" aria-label="Taille et opacité"><span class="val">${s.size}</span></button>`;
      if (t === 'brush') h += `<button class="tb" data-o="color" aria-label="Couleur"><span class="dot" style="background:${E.color}"></span></button>`;
    } else if (t === 'sculpt') {
      const SC = PA.Sculpt, O = SC.opts(), multi = O.all || O.frames;
      h += `<button class="tb" data-o="ssize" aria-label="Rayon et force"><span class="val">${O.r}</span></button>`;
      if (SC.hasInv(O.tool)) h += `<button class="tb ${O.inv ? 'on' : ''}" data-o="sinv" aria-label="Inverser l'effet">${icon(O.inv ? 'minus' : 'plus')}</button>`;
      h += `<button class="tb ${multi ? 'on' : ''}" data-o="sopt" aria-label="Options de sculpture">${icon('sliders')}</button>`;
    } else if (t === 'skel') {
      h += `<span class="tbl">Squelette</span><button class="tb" data-o="skopt" aria-label="Options du squelette">${icon('help')}</button>`;
    } else if (t === 'shape') {
      const O = E.opts.shape, s = E.brushSet();
      h += SHAPES.map(([k, n, i]) => `<button class="tb sm ${O.type === k ? 'on' : ''}" data-o="sh-${k}" aria-label="${n}">${icon(O.fill && k !== 'line' ? i + 'f' : i)}</button>`).join('') +
        `<button class="tb" data-o="size" aria-label="Taille et opacité"><span class="val">${s.size}</span></button>
         <button class="tb" data-o="color" aria-label="Couleur"><span class="dot" style="background:${E.color}"></span></button>
         <button class="tb ${O.fill || O.center || O.eq ? 'on' : ''}" data-o="shopt" aria-label="Options des formes">${icon('sliders')}</button>`;
    } else if (t === 'lasso') {
      h += `<button class="tb ${E.opts.lasso.mode === 'free' ? 'on' : ''}" data-o="lfree" aria-label="Lasso libre">${icon('lasso')}</button>
            <button class="tb ${E.opts.lasso.mode === 'rect' ? 'on' : ''}" data-o="lrect" aria-label="Sélection rectangulaire">${icon('selrect')}</button>`;
    } else if (t === 'fill') {
      h += `<button class="tb" data-o="tol" aria-label="Tolérance"><span class="val">${E.opts.fill.tol}%</span></button>
            <button class="tb ${E.opts.fill.all ? 'on' : ''}" data-o="all" aria-label="Tenir compte de tous les calques">${icon('layers')}</button>
            <button class="tb" data-o="color" aria-label="Couleur"><span class="dot" style="background:${E.color}"></span></button>`;
    } else if (t === 'text') {
      h += `<button class="tb" data-o="font" aria-label="Police" style="font-family:'${E.opts.text.font}';font-size:18px">Aa</button>
            <button class="tb" data-o="tsize" aria-label="Taille du texte"><span class="val">${E.opts.text.size}pt</span></button>
            <button class="tb" data-o="color" aria-label="Couleur"><span class="dot" style="background:${E.color}"></span></button>`;
    }
    p.innerHTML = h; UI.sculptRow();
    const pc = $('#optPrev'); if (pc) { pc.style.width = '56px'; pc.style.height = '26px'; PA.Brushes.preview(pc, E.brush(), t === 'eraser' ? '#ffffff' : (E.color === '#000000' || PA.hexToHsv(E.color).v < 0.25 ? '#ffffff' : E.color), 9); }
  };
  const SHAPES = [['line', 'Ligne', 'shline'], ['ellipse', 'Ellipse', 'shellipse'], ['rect', 'Rectangle', 'shrect'], ['diamond', 'Losange', 'shdiamond']];
  /* Brosses de sculpture toujours visibles sous la barre d'outils (comme dans l'atelier Personnages) */
  UI.sculptRow = () => {
    const r = $('#sculptRow'); if (!r) return;
    if (E.tool === 'skel' && E.proj && PA.Skel) { r.innerHTML = PA.Skel.row(); r.hidden = false; return; }
    const on = E.tool === 'sculpt' && !!E.proj && !(PA.Char && PA.Char.isChar(E.curLayer()));
    if (!on) { if (!r.hidden) { r.hidden = true; r.innerHTML = ''; } return; }
    const SC = PA.Sculpt, O = SC.opts();
    r.innerHTML = SC.TOOLS.map(([id, n, ic]) => `<button class="rtb ${id === O.tool ? 'on' : ''}" data-s="${id}" aria-label="${n}">${icon(ic)}<span>${n}</span></button>`).join('');
    r.hidden = false;
    const b = $('.rtb.on', r); if (b) b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  };
  function shapeSheet() {
    E.closePopover();
    const O = E.opts.shape, sw = v => `<i class="sw ${v ? 'on' : ''}"></i>`, b = E.brush();
    openSheet(`<h3>Formes</h3><p class="pnote">Ligne, ellipse, rectangle, losange : tracés avec le pinceau, la couleur et la taille choisis. Ce sont des traits : la sculpture peut les modeler ensuite.</p>
      <button class="mi" id="shF"><span>Plein<br><small style="color:var(--mute);font-weight:400">remplit l'intérieur de la couleur</small></span>${sw(O.fill)}</button>
      <button class="mi" id="shC"><span>Depuis le centre<br><small style="color:var(--mute);font-weight:400">le premier toucher est le centre de la forme</small></span>${sw(O.center)}</button>
      <button class="mi" id="shE"><span>Proportions égales<br><small style="color:var(--mute);font-weight:400">cercle, carré, losange régulier ; ligne : angles de 15°</small></span>${sw(O.eq)}</button>
      <button class="mi" id="shB">${icon('brush')}<span>Pinceau : ${esc(b.name)}</span>${icon('right')}</button>`, s => {
      const tog = (id, k) => { $('#' + id, s).onclick = () => { O[k] = !O[k]; $('#' + id + ' .sw', s).classList.toggle('on', O[k]); E.savePrefs(); UI.refreshOpts(); }; };
      tog('shF', 'fill'); tog('shC', 'center'); tog('shE', 'eq');
      $('#shB', s).onclick = () => { closeSheet(); setTimeout(brushSheet, 50); };
    });
  }
  function onOpt(o, btn) {
    const t = E.tool;
    if (o.startsWith('sh-')) { E.opts.shape.type = o.slice(3); E.savePrefs(); return UI.refreshOpts(); }
    if (o === 'shopt') return shapeSheet();
    if (o === 'skopt') { E.closePopover(); return PA.Skel.click('opt'); }
    if (o === 'back') { E.closePopover(); return UI.showOpts(false); }
    if (o === 'type') return brushSheet();
    if (o === 'size') return sizePopover();
    if (o === 'stype') { E.closePopover(); return PA.Sculpt.toolSheet(); }
    if (o === 'sopt') { E.closePopover(); return PA.Sculpt.optSheet(); }
    if (o === 'sinv') { const O = PA.Sculpt.opts(), T = PA.Sculpt.byId[O.tool]; O.inv = !O.inv; E.savePrefs(); toast(O.inv ? T[4] : T[3]); return UI.refreshOpts(); }
    if (o === 'ssize') {
      const O = PA.Sculpt.opts(), peek = () => { PA.Sculpt.peek = performance.now(); E.redraw(); clearTimeout(UI.peekT); UI.peekT = setTimeout(() => E.redraw(), 1600); };
      return popover(`<h4>Rayon <b id="sv">${O.r} px</b></h4><input type="range" id="sr" min="5" max="150" value="${O.r}">
        <h4>Force <b id="kv">${Math.round(O.k * 100)} %</b></h4><input type="range" id="kr" min="5" max="100" value="${Math.round(O.k * 100)}">
        <p style="font-size:11px;color:var(--mute);margin:6px 0 0">Rayon mesuré à l'écran : zoomez pour un travail fin.</p>`, p => {
        const sr = $('#sr', p), kr = $('#kr', p); [sr, kr].forEach(PA.paintRange);
        sr.oninput = () => { O.r = +sr.value; $('#sv', p).textContent = O.r + ' px'; E.savePrefs(); UI.refreshOpts(); peek(); };
        kr.oninput = () => { O.k = kr.value / 100; $('#kv', p).textContent = kr.value + ' %'; E.savePrefs(); };
      });
    }
    if (o === 'color') return openColor();
    if (o === 'lfree' || o === 'lrect') { E.opts.lasso.mode = o === 'lfree' ? 'free' : 'rect'; E.savePrefs(); return UI.refreshOpts(); }
    if (o === 'tol') return popover(`<h4>Tolérance <b id="pv">${E.opts.fill.tol} %</b></h4><input type="range" id="pr" min="0" max="100" value="${E.opts.fill.tol}">`, b => { const r = $('#pr', b); PA.paintRange(r); r.oninput = () => { E.opts.fill.tol = +r.value; $('#pv', b).textContent = r.value + ' %'; E.savePrefs(); UI.refreshOpts(); }; });
    if (o === 'all') { E.opts.fill.all = !E.opts.fill.all; E.savePrefs(); toast(E.opts.fill.all ? 'Remplissage : contours de tous les calques' : 'Remplissage : calque actif seulement'); return UI.refreshOpts(); }
    if (o === 'font') return fontSheet();
    if (o === 'tsize') return popover(`<h4>Taille du texte <b id="pv">${E.opts.text.size} pt</b></h4><input type="range" id="pr" min="8" max="400" value="${E.opts.text.size}">`, b => { const r = $('#pr', b); PA.paintRange(r); r.oninput = () => { $('#pv', b).textContent = r.value + ' pt'; PA.Tools.setText('size', +r.value); UI.refreshOpts(); }; });
  }
  function popover(html, bind) {
    const p = $('#popover'); if (!p.hidden && p.dataset.k === html.slice(0, 40)) { E.closePopover(); return; }
    p.innerHTML = html; p.hidden = false; p.dataset.k = html.slice(0, 40); bind && bind(p);
  }
  function sizePopover() {
    const s = E.brushSet(), b = E.brush();
    popover(`<div class="prevdot"><canvas id="pdot" width="140" height="140" style="width:70px;height:70px"></canvas></div>
      <h4>Taille <b id="sv">${s.size} px</b></h4><input type="range" id="sr" min="${b.size[0]}" max="${b.size[1]}" value="${s.size}">
      <h4>Opacité <b id="ov">${Math.round(s.op * 100)} %</b></h4><input type="range" id="or" min="5" max="100" value="${Math.round(s.op * 100)}">
      <h4>Lissage du trait <b id="lv">${Math.round(E.opts.stabilizer * 100)} %</b></h4><input type="range" id="lr" min="0" max="100" value="${Math.round(E.opts.stabilizer * 100)}">`, p => {
      const dot = () => { const c = $('#pdot', p).getContext('2d'); c.clearRect(0, 0, 140, 140); const r = Math.min(66, s.size * E.view.s); c.globalAlpha = s.op; c.fillStyle = E.tool === 'eraser' ? '#fff' : E.color; c.beginPath(); c.arc(70, 70, Math.max(1.5, r), 0, 7); c.fill(); c.globalAlpha = 1; c.strokeStyle = '#888'; c.stroke(); };
      const sr = $('#sr', p), or = $('#or', p), lr = $('#lr', p);[sr, or, lr].forEach(PA.paintRange);
      sr.oninput = () => { s.size = +sr.value; $('#sv', p).textContent = s.size + ' px'; dot(); UI.refreshOpts(); E.savePrefs(); };
      or.oninput = () => { s.op = or.value / 100; $('#ov', p).textContent = or.value + ' %'; dot(); E.savePrefs(); };
      lr.oninput = () => { E.opts.stabilizer = lr.value / 100; $('#lv', p).textContent = lr.value + ' %'; E.savePrefs(); };
      dot();
    });
  }
  function openColor() {
    E.closePopover();
    PA.ColorPicker.open(E.color, h => { E.color = h; if (E.floating && E.floating.kind === 'text') PA.Tools.setText('color', h); }, h => { E.setColor(h); }, () => { E.mode = 'picker'; toast('Touchez le dessin pour prélever une couleur'); });
  }
  function brushSheet() {
    E.closePopover();
    const list = E.tool === 'eraser' ? PA.Brushes.erasers : PA.Brushes.list, cur = E.tool === 'eraser' ? E.eraserId : E.brushId;
    openSheet(`<h3>${E.tool === 'eraser' ? 'Gommes' : 'Pinceaux'}<button class="ib" data-x aria-label="Fermer">${icon('close')}</button></h3><div class="blist">${list.map(b => `<button class="bitem ${b.id === cur ? 'on' : ''}" data-b="${b.id}"><span>${esc(b.name)}</span><canvas></canvas></button>`).join('')}</div>`, s => {
      requestAnimationFrame(() => $$('.bitem', s).forEach(el => PA.Brushes.preview($('canvas', el), PA.Brushes.byId[el.dataset.b], E.tool === 'eraser' ? '#dddddd' : '#ffffff')));
      s.onclick = e => { if (e.target.closest('[data-x]')) return closeSheet(); const b = e.target.closest('[data-b]'); if (!b) return; if (E.tool === 'eraser') E.eraserId = b.dataset.b; else E.brushId = b.dataset.b; E.savePrefs(); closeSheet(); UI.refreshOpts(); };
    });
  }
  function fontSheet() {
    openSheet(`<h3>Police</h3>${PA.Tools.FONTS.map(([f, n]) => `<button class="mi" data-f="${esc(f)}" style="font-family:'${esc(f)}';font-size:20px"><span>${esc(n)}</span>${f === E.opts.text.font ? icon('check') : ''}</button>`).join('')}`, s => {
      s.onclick = e => { const b = e.target.closest('[data-f]'); if (!b) return; PA.Tools.setText('font', b.dataset.f); closeSheet(); UI.refreshOpts(); };
    });
  }

  /* ======================= Barre d'actions contextuelle ======================= */
  UI.bar = null;
  UI.showActionBar = kind => {
    const b = $('#actionBar'); UI.bar = kind;
    if (!kind) { b.hidden = true; b.innerHTML = ''; return; }
    const btn = (a, i, l, cls = '') => `<button class="ib ${cls}" data-a="${a}" aria-label="${l}" title="${l}">${icon(i)}</button>`;
    let h = '';
    if (kind === 'floating') {
      const F = E.floating; if (!F) return UI.showActionBar(null);
      h = btn('ok', 'check', 'Valider', 'ok') + (F.kind === 'text' ? btn('tedit', 'edit', 'Modifier le texte') + btn('tfont', 'font', 'Police') : btn('fcopy', 'copy', 'Copier')) +
        btn('fh', 'fliph', 'Miroir horizontal') + btn('fv', 'flipv', 'Miroir vertical') + (F.kind !== 'text' && !F.vec ? btn('bg', 'wand', 'Retirer le fond uni') : '') + btn('fdel', 'trash', 'Supprimer') + `<span class="sep"></span>` + btn('fcancel', 'close', 'Annuler');
    } else if (kind === 'frame') {
      h = btn('dup', 'dup', 'Dupliquer l\'image') + btn('ins', 'insert', 'Insérer une image vide avant') + btn('cpf', 'copy', 'Copier l\'image') + btn('psf', 'paste', 'Coller l\'image après') +
        btn('ml', 'left', 'Déplacer à gauche') + btn('mr', 'right', 'Déplacer à droite') + btn('clr', 'eraser', 'Effacer le calque actif sur cette image') + btn('del', 'trash', 'Supprimer l\'image') + `<span class="sep"></span>` + btn('x', 'close', 'Fermer');
    } else if (kind === 'guide') {
      const g = E.guide;
      h = ['line', 'circle', 'rect', 'mirror'].map(t => btn('g-' + t, t, { line: 'Règle droite', circle: 'Règle cercle', rect: 'Règle rectangle', mirror: 'Symétrie' }[t], g && g.type === t ? 'on' : '')).join('') +
        btn('glock', g && g.locked ? 'lock' : 'unlock', 'Verrouiller le guide', g && g.locked ? 'on' : '') + `<span class="sep"></span>` + btn('gx', 'close', 'Retirer le guide');
    }
    b.innerHTML = h; b.hidden = false;
  };
  async function onAction(a) {
    const F = E.floating;
    switch (a) {
      case 'ok': return E.commitFloating();
      case 'fcopy': return E.copy();
      case 'fh': if (F) { F.fx = !F.fx; E.redraw(); } return;
      case 'fv': if (F) { F.fy = !F.fy; E.redraw(); } return;
      case 'bg': return PA.Tools.removeBackground();
      case 'fdel': return E.dropFloating(true);
      case 'fcancel': return E.dropFloating(false);
      case 'tedit': return PA.Tools.editText();
      case 'tfont': return fontSheet();
      case 'dup': return E.duplicateFrame();
      case 'ins': return E.insertBefore();
      case 'cpf': return E.copyFrame();
      case 'psf': return E.pasteFrame();
      case 'ml': return E.moveFrame(-1);
      case 'mr': return E.moveFrame(1);
      case 'clr': return E.clearFrameLayer();
      case 'del': return E.deleteFrame();
      case 'x': return UI.showActionBar(null);
      case 'glock': if (E.guide) { E.guide.locked = !E.guide.locked; UI.showActionBar('guide'); E.redraw(); } return;
      case 'gx': E.guide = null; $('#eRuler').classList.remove('on'); UI.showActionBar(null); E.redraw(); return;
    }
    if (a.startsWith('g-')) { const t = a.slice(2); E.guide = E.guide && E.guide.type === t ? null : PA.Guides.create(t); $('#eRuler').classList.toggle('on', !!E.guide); UI.showActionBar('guide'); E.redraw(); if (E.guide) toast(t === 'mirror' ? 'Symétrie active : dessinez d\'un côté' : 'Commencez un trait près du guide pour le suivre'); }
  }

  /* ======================= Menus et panneaux ======================= */
  const sw = on => `<i class="sw ${on ? 'on' : ''}"></i>`;
  function moreSheet() {
    const P = E.proj;
    openSheet(`
      <button class="mi" data-m="settings">${icon('edit')}<span>Paramètres du projet</span></button>
      <button class="mi" data-m="viewer">${icon('viewer')}<span>Visionneuse d'images</span></button>
      <div class="mi">${icon('onion')}<span>Pelure d'oignon</span><button data-m="onionEdit"><small>Modifier</small></button><button data-m="onion" aria-label="Activer la pelure d'oignon">${sw(P.onion.on)}</button></div>
      <div class="mi">${icon('grid')}<span>Grille</span><button data-m="gridEdit"><small>Modifier</small></button><button data-m="grid" aria-label="Afficher la grille">${sw(P.grid.on)}</button></div>
      <button class="mi" data-m="char">${icon('rig')}<span>Ajouter un personnage</span><small>à poser et animer</small></button>
      <button class="mi" data-m="conv">${icon('layers')}<span>Transformer mes calques en personnage</span><small>pour ajouter un squelette</small></button>
      <button class="mi" data-m="image">${icon('image')}<span>Ajouter une image</span></button>
      <button class="mi" data-m="photo">${icon('camera')}<span>Prendre une photo</span></button>
      <button class="mi" data-m="video">${icon('video')}<span>Ajouter une vidéo</span></button>
      <button class="mi" data-m="audio">${icon('timeline')}<span>Timeline et son</span>${PA.Audio.hasAudio() ? `<small>${P.clips.length} son${P.clips.length > 1 ? 's' : ''}</small>` : ''}</button>
      <button class="mi" data-m="png">${icon('download')}<span>Exporter l'image actuelle (PNG)</span></button>
      <button class="mi" data-m="draw">${icon('settings')}<span>Réglages de dessin</span></button>
      <button class="mi" data-m="help">${icon('help')}<span>Gestes et raccourcis</span></button>
      <button class="mi" data-m="mont">${icon('montage')}<span>Monter cette animation</span><small>texte, musique…</small></button>
      <button class="mi" data-m="ren">${icon('font')}<span>Renommer l'animation</span><small>${esc(P.name)}</small></button>
      <button class="mi" data-m="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer l'animation</span></button>
      <button class="cta" data-m="film" style="margin-top:10px">Créer le film</button>`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m;
        if (m === 'onion') { P.onion.on = !P.onion.on; b.firstElementChild.classList.toggle('on', P.onion.on); E.dirtyMeta = true; E.saveSoon(); E.redraw(); return; }
        if (m === 'grid') { P.grid.on = !P.grid.on; b.firstElementChild.classList.toggle('on', P.grid.on); E.dirtyMeta = true; E.saveSoon(); E.redraw(); return; }
        closeSheet();
        ({
          settings: settingsSheet, viewer: viewer, char: () => PA.Char.pick(), conv: () => PA.Char.fromLayers(), onionEdit: onionSheet, gridEdit: gridSheet, image: () => PA.Tools.addImage(), photo: () => PA.Tools.addImage(true),
          video: () => PA.Tools.addVideo(), audio: () => PA.Timeline.open(), png: exportPNG, draw: drawSheet, help: helpSheet, film: () => PA.Export.open(), mont: () => PA.AnimLink.toMontage(E.proj.id),
          ren: () => PA.App.renameProject(E.proj, async () => { E.dirtyMeta = true; await E.saveNow(); }),
          del: () => PA.App.deleteProject(E.proj, async () => { await E.close(); PA.App.home(); })
        })[m]();
      };
    });
  }
  function rangeRow(id, label, val, min, max, fmt, step = 1) { return `<div class="fld"><span>${label} <b id="${id}V">${fmt(val)}</b></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`; }
  function bindRange(s, id, fmt, set) { const r = $('#' + id, s); PA.paintRange(r); r.oninput = () => { $('#' + id + 'V', s).textContent = fmt(+r.value); set(+r.value); }; }
  function segRow(id, opts, cur) { return `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`; }
  function bindSeg(s, id, set) { $('#' + id, s).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; $$('#' + id + ' button', s).forEach(x => x.classList.toggle('on', x === b)); set(b.dataset.v); }; }
  const changed = () => { E.dirtyMeta = true; E.saveSoon(); E.redraw(); };

  function onionSheet() {
    const O = E.proj.onion;
    openSheet(`<h3>Pelure d'oignon</h3>
      <button class="mi" id="oOn"><span>Activer</span>${sw(O.on)}</button>
      <div class="fld"><span>Images précédentes</span>${segRow('oPrev', [0, 1, 2, 3, 4, 5].map(n => [n, n]), O.prev)}</div>
      <div class="fld"><span>Images suivantes</span>${segRow('oNext', [0, 1, 2, 3, 4, 5].map(n => [n, n]), O.next)}</div>
      ${rangeRow('oOp', 'Opacité', Math.round(O.opacity * 100), 5, 90, v => v + ' %')}
      <button class="mi" id="oTint"><span>Colorer (précédentes en rouge, suivantes en vert)</span>${sw(O.tint)}</button>`, s => {
      $('#oOn', s).onclick = () => { O.on = !O.on; $('#oOn .sw', s).classList.toggle('on', O.on); changed(); };
      $('#oTint', s).onclick = () => { O.tint = !O.tint; $('#oTint .sw', s).classList.toggle('on', O.tint); changed(); };
      bindSeg(s, 'oPrev', v => { O.prev = +v; O.on = true; changed(); }); bindSeg(s, 'oNext', v => { O.next = +v; O.on = true; changed(); });
      bindRange(s, 'oOp', v => v + ' %', v => { O.opacity = v / 100; changed(); });
    });
  }
  function gridSheet() {
    const G = E.proj.grid;
    openSheet(`<h3>Grille</h3><button class="mi" id="gOn"><span>Afficher</span>${sw(G.on)}</button>
      ${rangeRow('gSz', 'Taille des cases', G.size, 8, Math.round(Math.max(E.proj.w, E.proj.h) / 2), v => v + ' px')}
      ${rangeRow('gOp', 'Opacité', Math.round(G.opacity * 100), 5, 100, v => v + ' %')}
      <div class="fld"><span>Couleur</span>${segRow('gCol', [['#4D96FF', 'Bleu'], ['#888888', 'Gris'], ['#FF5277', 'Rose'], ['#000000', 'Noir']], G.color)}</div>`, s => {
      $('#gOn', s).onclick = () => { G.on = !G.on; $('#gOn .sw', s).classList.toggle('on', G.on); changed(); };
      bindRange(s, 'gSz', v => v + ' px', v => { G.size = v; G.on = true; changed(); });
      bindRange(s, 'gOp', v => v + ' %', v => { G.opacity = v / 100; changed(); });
      bindSeg(s, 'gCol', v => { G.color = v; changed(); });
    });
  }
  function drawSheet() {
    const O = E.opts;
    openSheet(`<h3>Réglages de dessin</h3>
      ${rangeRow('dSt', 'Lissage du trait (stabilisateur)', Math.round(O.stabilizer * 100), 0, 100, v => v + ' %')}
      <button class="mi" id="dSim"><span>Pression simulée par la vitesse (doigt, souris)</span>${sw(O.simPressure)}</button>
      <button class="mi" id="dSty"><span>Stylet uniquement : le doigt déplace le canevas</span>${sw(O.stylusOnly)}</button>`, s => {
      bindRange(s, 'dSt', v => v + ' %', v => { O.stabilizer = v / 100; E.savePrefs(); });
      $('#dSim', s).onclick = () => { O.simPressure = !O.simPressure; $('#dSim .sw', s).classList.toggle('on', O.simPressure); E.savePrefs(); };
      $('#dSty', s).onclick = () => { O.stylusOnly = !O.stylusOnly; $('#dSty .sw', s).classList.toggle('on', O.stylusOnly); E.savePrefs(); };
    });
  }
  function settingsSheet() {
    const P = E.proj;
    openSheet(`<h3>Paramètres du projet</h3>
      <div class="fld"><span>Nom du projet</span><input type="text" id="psName" value="${esc(P.name)}" maxlength="40"></div>
      ${rangeRow('psFps', 'Images par seconde', P.fps, 1, 60, v => v + ' i/s')}
      <div class="row"><span>Taille du canevas</span><b>${P.w} × ${P.h} px</b></div>
      <button class="row" id="psBg"><span>Arrière-plan</span><b>Changer</b></button>
      <button class="mi" id="psBgV"><span>Afficher l'arrière-plan</span>${sw(P.bgVisible !== false)}</button>
      <p style="font-size:12px;color:var(--mute)">${P.frames.length} images · ${PA.fmtDur(P.frames.length, P.fps)} · ${P.layers.length} calque(s)</p>`, s => {
      $('#psName', s).onchange = e => { P.name = e.target.value.trim() || P.name; changed(); };
      bindRange(s, 'psFps', v => v + ' i/s', v => { P.fps = v; changed(); });
      $('#psBg', s).onclick = async () => { closeSheet(); const bg = await PA.App.pickBackground(P.bg); if (bg) { P.bg = bg; await E.buildBackground(); changed(); } };
      $('#psBgV', s).onclick = () => { P.bgVisible = P.bgVisible === false; $('#psBgV .sw', s).classList.toggle('on', P.bgVisible !== false); changed(); };
    });
  }
  function helpSheet() {
    openSheet(`<h3>Gestes et raccourcis</h3><div class="article" style="padding:0">
      <h3>Au doigt</h3><ul>
      <li>Deux doigts : zoomer, tourner et déplacer le canevas.</li><li>Toucher à deux doigts : annuler. Toucher à trois doigts : rétablir.</li>
      <li>Toucher l'image active dans la bande du bas : actions sur l'image (dupliquer, déplacer, supprimer…).</li>
      <li>Bouton ⤢ en haut : un doigt déplace le canevas ; « Recentrer » remet la vue à zéro.</li></ul>
      <h3>Au clavier</h3><ul>
      <li>B pinceau · E gomme · S sculpture · K squelette · U formes · L lasso · G remplissage · T texte</li><li>← → image précédente / suivante · N nouvelle image · Entrée lecture</li>
      <li>Ctrl+Z / Ctrl+Y annuler / rétablir · Ctrl+C / Ctrl+V copier / coller</li><li>[ ] taille du pinceau · O pelure d'oignon · 0 recentrer · Espace + glisser : déplacer</li></ul></div>`);
  }
  async function exportPNG() {
    const P = E.proj, cv = await PA.Export.renderFrame(E.fi, 1, { transparent: P.bg.type === 'transparent' });
    const b = await PA.canvasToBlob(cv); PA.saveFile(b, `${P.name || 'image'}-${E.fi + 1}.png`);
  }


  /* ---------- Calques ---------- */
  function layersSheet() {
    const P = E.proj, fid = E.curFrame().id;
    const rows = P.layers.map((L, i) => ({ L, i })).reverse().map(({ L, i }) => `<div class="lyr ${i === E.li ? 'on' : ''}" data-l="${i}">
        <button class="ib lgrip" data-grip="${i}" aria-label="Glisser pour changer l'ordre">${icon('menu')}</button><canvas width="128" height="80"></canvas><button class="ln" data-act="sel">${esc(L.name)}<small>${L.rig ? 'Personnage · ' : ''}${Math.round(L.opacity * 100)} %${L.blend && L.blend !== 'source-over' ? ' · ' + (BLENDS.find(b => b[0] === L.blend) || [, ''])[1] : ''}</small></button>
        <button class="ib ${L.visible ? '' : 'off'}" data-act="vis" aria-label="Visibilité">${icon(L.visible ? 'eye' : 'eyeoff')}</button>
        <button class="ib ${L.locked ? 'on' : 'off'}" data-act="lock" aria-label="Verrouiller">${icon(L.locked ? 'lock' : 'unlock')}</button>
        <button class="ib" data-act="more" aria-label="Options du calque">${icon('more')}</button></div>`).join('');
    openSheet(`<h3>Calques <span style="display:flex;gap:6px"><button class="btn" id="lyChar" style="padding:8px 12px">+ Personnage</button><button class="btn acc" id="lyAdd" style="padding:8px 12px">+ Dessin</button></span></h3>${rows}
      <div class="lyr"><canvas width="128" height="80" id="lyBg"></canvas><button class="ln" id="lyBgBtn">Arrière-plan<small>Toucher pour changer</small></button>
      <button class="ib ${P.bgVisible === false ? 'off' : ''}" id="lyBgVis" aria-label="Visibilité de l'arrière-plan">${icon(P.bgVisible === false ? 'eyeoff' : 'eye')}</button></div>`, s => {
      $$('.lyr[data-l]', s).forEach(row => {
        const i = +row.dataset.l, L = P.layers[i], cv = $('canvas', row), c = cv.getContext('2d'), ce = E.cells.get(E.ckey(fid, L.id));
        if (L.rig && PA.Char) PA.Char.thumb(cv, P, L, fid);
        else if (ce && ce.cv) c.drawImage(ce.cv, 0, 0, 128, 80);
      });
      const bc = $('#lyBg', s).getContext('2d'); if (E.bgCanvas && P.bg.type !== 'transparent') bc.drawImage(E.bgCanvas, 0, 0, 128, 80);
      $('#lyAdd', s).onclick = () => { if (PA.Layers.add()) layersSheet(); };
      $('#lyChar', s).onclick = () => { closeSheet(); PA.Char.pick(); };
      $('#lyBgBtn', s).onclick = async () => { closeSheet(); const bg = await PA.App.pickBackground(P.bg); if (bg) { P.bg = bg; await E.buildBackground(); changed(); } };
      $('#lyBgVis', s).onclick = () => { P.bgVisible = P.bgVisible === false; changed(); E.drawStrip(); layersSheet(); };
      gripDrag(s);
      s.onclick = async e => {
        const b = e.target.closest('[data-act]'); if (!b) return; const i = +b.closest('[data-l]').dataset.l, L = P.layers[i];
        if (b.dataset.act === 'sel') { E.li = i; UI.updateHeader(); layersSheet(); return; }
        if (b.dataset.act === 'vis') { L.visible = !L.visible; PA.Layers.changed(); layersSheet(); return; }
        if (b.dataset.act === 'lock') { L.locked = !L.locked; E.dirtyMeta = true; E.saveSoon(); layersSheet(); return; }
        if (b.dataset.act === 'more') layerMenu(i);
      };
    });
  }
  UI.refreshLayers = () => { const s = $('#sheet'); if (s && !s.hidden && $('.lyr[data-l]', s)) layersSheet(); };
  /* Glisser la poignée d'un calque pour le monter ou le descendre dans la liste (en haut = devant) */
  function gripDrag(s) {
    if (s._grip) return; s._grip = true;
    s.addEventListener('pointerdown', e => {
      const g = e.target.closest('[data-grip]'); if (!g) return;
      e.preventDefault(); e.stopPropagation();
      const row = g.closest('.lyr'), rows = $$('.lyr[data-l]', s), from = +g.dataset.grip, y0 = e.clientY, r0 = rows.indexOf(row);
      const mids = rows.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }), h = row.getBoundingClientRect().height + 6;
      let pos = r0; row.classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (er) { }
      const move = ev => {
        const dy = ev.clientY - y0, my = mids[r0] + dy; row.style.transform = `translateY(${dy}px)`;
        let p = r0; for (let k = 0; k < mids.length; k++) { if (dy > 0 && k > r0 && my > mids[k]) p = k; if (dy < 0 && k < r0 && my < mids[k] && k < p) p = k; }
        pos = p;
        rows.forEach((r, k) => { if (r === row) return; r.style.transform = k > r0 && k <= pos ? `translateY(${-h}px)` : k < r0 && k >= pos ? `translateY(${h}px)` : ''; });
      };
      const up = () => {
        g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        rows.forEach(r => { r.style.transform = ''; }); row.classList.remove('drag');
        const n = E.proj.layers.length, to = n - 1 - pos; // la liste est affichée à l'envers (en haut = devant)
        if (to !== from && PA.Layers.reorder(from, to)) toast(`« ${E.proj.layers[to].name} » : ${to === n - 1 ? 'tout devant' : to === 0 ? 'tout derrière' : (n - to) + 'e en partant du haut'}`, 1500);
        layersSheet();
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
  }
  function layerMenu(i) {
    const P = E.proj, L = P.layers[i];
    openSheet(`<h3>${esc(L.name)}</h3>
      ${rangeRow('lOp', 'Opacité', Math.round(L.opacity * 100), 0, 100, v => v + ' %')}
      <div class="fld"><span>Mode de fusion</span><select id="lBl">${BLENDS.map(([v, n]) => `<option value="${v}" ${v === (L.blend || 'source-over') ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <button class="mi" data-m="ren">${icon('edit')}<span>Renommer</span></button>
      <button class="mi" data-m="top">${icon('up')}<span>Tout devant</span><small>au-dessus de tous les calques</small></button>
      <button class="mi" data-m="up">${icon('up')}<span>Monter d'un cran</span></button>
      <button class="mi" data-m="down">${icon('down')}<span>Descendre d'un cran</span></button>
      <button class="mi" data-m="bottom">${icon('down')}<span>Tout derrière</span><small>juste devant l'arrière-plan</small></button>
      <button class="mi" data-m="dup">${icon('dup')}<span>Dupliquer le calque</span></button>
      ${L.rig ? '' : `<button class="mi" data-m="conv">${icon('rig')}<span>Transformer en personnage</span><small>pour ajouter un squelette</small></button>`}
      ${L.rig ? `<button class="mi" data-m="bake">${icon('brush')}<span>Convertir en dessin</span><small>pour retoucher au pinceau</small></button>` : `<button class="mi" data-m="merge">${icon('layers')}<span>Fusionner avec le calque du dessous</span></button>`}
      <button class="mi" data-m="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer le calque</span></button>
      <button class="btn" data-m="back" style="width:100%;margin-top:8px">Retour aux calques</button>`, s => {
      bindRange(s, 'lOp', v => v + ' %', v => { L.opacity = v / 100; E.flats.clear(); E.redraw(); E.dirtyMeta = true; E.saveSoon(); });
      $('#lOp', s).onchange = () => E.drawStrip();
      $('#lBl', s).onchange = e => { L.blend = e.target.value; PA.Layers.changed(); };
      s.onclick = async e => {
        const b = e.target.closest('[data-m]'); if (!b) return;
        const m = b.dataset.m;
        if (m === 'ren') { const n = await PA.promptBox('Renommer le calque', L.name); if (n) { L.name = n.slice(0, 30); E.dirtyMeta = true; E.saveSoon(); } return layerMenu(i); }
        if (m === 'up') { PA.Layers.move(i, 1); return layersSheet(); }
        if (m === 'down') { PA.Layers.move(i, -1); return layersSheet(); }
        if (m === 'top') { PA.Layers.reorder(i, P.layers.length - 1); return layersSheet(); }
        if (m === 'bottom') { PA.Layers.reorder(i, 0); return layersSheet(); }
        if (m === 'dup') { await PA.Layers.duplicate(i); return layersSheet(); }
        if (m === 'merge') { closeSheet(); await PA.Layers.mergeDown(i); return layersSheet(); }
        if (m === 'bake') { closeSheet(); await PA.Char.bakeLayer(L); return layersSheet(); }
        if (m === 'conv') { closeSheet(); return PA.Char.fromLayers([L.id]); }
        if (m === 'del') { closeSheet(); await PA.Layers.remove(i); return layersSheet(); }
        if (m === 'back') return layersSheet();
      };
    });
  }

  /* ---------- Visionneuse ---------- */
  async function viewer() {
    const P = E.proj; await E.commitFloating();
    const prog = P.frames.length > 10 ? PA.progress('Préparation…') : null;
    await E.ensureFlats(f => prog && prog.set(f)); prog && prog.close();
    const v = $('#viewer'), cv = $('#viewerCanvas'); v.hidden = false;
    const r = cv.getBoundingClientRect(), dp = Math.min(2, devicePixelRatio || 1); cv.width = r.width * dp; cv.height = r.height * dp;
    const c = cv.getContext('2d'), s = Math.min(cv.width / P.w, cv.height / P.h), ox = (cv.width - P.w * s) / 2, oy = (cv.height - P.h * s) / 2;
    let playing = true, i = E.fi, t0 = performance.now(), base = i, raf;
    const draw = n => {
      c.fillStyle = '#000'; c.fillRect(0, 0, cv.width, cv.height);
      if (P.bg.type === 'transparent') { c.fillStyle = '#fff'; c.fillRect(ox, oy, P.w * s, P.h * s); }
      else if (P.bgVisible !== false) c.drawImage(E.bgCanvas, ox, oy, P.w * s, P.h * s); else { c.fillStyle = '#fff'; c.fillRect(ox, oy, P.w * s, P.h * s); }
      c.drawImage(E.flats.get(P.frames[n].id), ox, oy, P.w * s, P.h * s);
      $('#viewerInfo').textContent = `Image ${n + 1}/${P.frames.length} · ${P.fps} i/s`;
    };
    PA.Audio.start(i);
    const tick = () => { if (playing) { const k = Math.floor((performance.now() - t0) / 1000 * P.fps), n = (base + k) % P.frames.length; if (n !== i) { if (n < i) PA.Audio.start(0); i = n; draw(i); } } raf = requestAnimationFrame(tick); };
    draw(i); tick();
    const setP = p => { playing = p; $('#viewerPlay use').setAttribute('href', p ? '#i-pause' : '#i-play'); if (p) { base = i; t0 = performance.now(); PA.Audio.start(i); } else PA.Audio.stop(); };
    $('#viewerPlay').onclick = () => setP(!playing);
    cv.onclick = () => setP(!playing);
    $('#viewerClose').onclick = () => { cancelAnimationFrame(raf); PA.Audio.stop(); v.hidden = true; };
  }
  UI.viewer = viewer;

  /* ======================= Liaisons ======================= */
  function bind() {
    $('#toolPill').onclick = e => { const b = e.target.closest('[data-tool]'); if (b) UI.selectTool(b.dataset.tool); };
    $('#optPill').onclick = e => { const b = e.target.closest('[data-o]'); if (b) onOpt(b.dataset.o, b); };
    $('#sculptRow').onclick = e => {
      const kb = e.target.closest('[data-k]'); if (kb) { if (!kb.disabled) PA.Skel.click(kb.dataset.k); return; }
      const b = e.target.closest('[data-s]'); if (!b) return; const SC = PA.Sculpt, O = SC.opts();
      O.tool = b.dataset.s; E.savePrefs(); UI.refreshOpts(); UI.sculptRow();
      const T = SC.byId[O.tool];
      if (O.tool === 'clone') toast(SC.src ? 'Cloner : touchez pour recopier depuis la source (+)' : "Cloner : touchez d'abord l'endroit à recopier", 3000);
      else toast(T[3] + (T[4] ? ' · bouton − : ' + T[4].charAt(0).toLowerCase() + T[4].slice(1) : ''), 1800);
      E.redraw();
    };
    $('#actionBar').onclick = e => { const b = e.target.closest('[data-a]'); if (b) onAction(b.dataset.a); };
    $('#eBack').onclick = async () => { await E.close(); PA.App.home(); };
    $('#eRuler').onclick = () => { if (UI.bar === 'guide') UI.showActionBar(null); else { if (E.floating) E.commitFloating(); UI.showActionBar('guide'); } };
    $('#eCopy').onclick = () => (PA.Char && PA.Char.isChar(E.curLayer()) && !E.floating ? PA.Char.copyPose() : E.copy());
    $('#ePaste').onclick = () => (PA.Char && PA.Char.isChar(E.curLayer()) && !E.floating ? PA.Char.pastePose() : E.paste());
    $('#eUndo').onclick = () => E.undo();
    $('#eRedo').onclick = () => E.redo();
    $('#eMoveCanvas').onclick = () => { E.moveMode = !E.moveMode; $('#eMoveCanvas').classList.toggle('on', E.moveMode); toast(E.moveMode ? 'Un doigt déplace le canevas' : 'Mode dessin'); };
    $('#resetView').onclick = () => E.fitView();
    $('#eMore').onclick = () => { E.closePopover(); moreSheet(); };
    $('#eAudio').onclick = () => PA.Timeline.toggle();
    $('#eLayers').onclick = () => layersSheet();
    $('#ePlay').onclick = () => E.play();
    $('#eFirst').onclick = () => { E.stop(); E.gotoFrame(0); };
    $('#eLast').onclick = () => { E.stop(); E.gotoFrame(E.proj.frames.length - 1); };
    $('#strip').onclick = e => {
      if (E.playing) E.stop();
      if (e.target.closest('#addFrame')) { E.addFrame(); return; }
      const b = e.target.closest('.fr[data-i]'); if (!b) return; const i = +b.dataset.i;
      if (i === E.fi) UI.showActionBar(UI.bar === 'frame' ? null : 'frame'); else E.gotoFrame(i);
    };
  }
})(window.PA);
