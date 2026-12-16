/* Pixanim – accueil, création de projet, découvrir, films, sauvegardes */
'use strict';
(function (PA) {
  const { $, $$, esc, icon, uid, toast, openSheet, closeSheet, makeCanvas } = PA;
  const E = PA.E;
  const App = PA.App = {};

  const SIZES = [
    ['YouTube (1080p)', 1920, 1080], ['YouTube (720p)', 1280, 720], ['Instagram (16:9)', 1080, 608], ['Instagram (1:1)', 1080, 1080],
    ['Instagram portrait (4:5)', 1080, 1350], ['Reels / Stories (9:16)', 1080, 1920], ['TikTok (1080p)', 1080, 1920], ['TikTok (720p)', 720, 1280],
    ['Statut WhatsApp (9:16)', 720, 1280], ['Vimeo (1080p)', 1920, 1080], ['Facebook (720p)', 1280, 720], ['Tumblr (16:9)', 1280, 720],
    ['Tumblr (4:3)', 1024, 768], ['GIF carré', 480, 480], ['Carte postale (3:2)', 1200, 800]
  ];

  /* ======================= Accueil ======================= */
  let tab = 'projects', nav = 'anim', query = '', filt = 'all';
  App.home = () => { $$('.screen').forEach(s => s.classList.remove('active')); $('#home').classList.add('active'); App.refresh(); };
  App.refresh = async () => {
    const showDisc = nav === 'discover';
    $('#homeTabs').hidden = showDisc; $('#discover').hidden = !showDisc;
    $('#projGrid').hidden = showDisc || tab === 'movies'; $('#movieGrid').hidden = showDisc || tab !== 'movies';
    $('#projFilter').hidden = showDisc || tab !== 'projects'; $$('#projFilter button').forEach(b => b.classList.toggle('on', b.dataset.f === filt));
    $$('.navb').forEach(b => b.classList.toggle('on', b.dataset.nav === nav));
    $$('#homeTabs .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (showDisc) return renderDiscover();
    if (tab === 'projects' || tab === 'rigs') {
      let ps = []; try { ps = await PA.DB.all('projects'); } catch (e) { }
      ps = ps.filter(p => tab === 'rigs' ? p.type === 'rig' : p.type !== 'rig' && (filt === 'all' || (filt === 'montage') === (p.type === 'montage')));
      ps.sort((a, b) => (b.updated || 0) - (a.updated || 0));
      if (query) ps = ps.filter(p => (p.name || '').toLowerCase().includes(query));
      $('#projGrid').innerHTML = ps.length ? ps.map(p => `<div class="card" data-p="${esc(p.id)}"><button class="thumb" data-open aria-label="Ouvrir ${esc(p.name)}" style="aspect-ratio:${p.w}/${p.h}">${p.thumb ? `<img src="${p.thumb}" alt="">` : ''}
          <span class="tags">${p.type === 'montage' ? `<i class="mcard-tag">${esc(p.ratio)}</i><i>${PA.fmtDur(Math.round((p.dur || 0) * 10), 10)}</i>` : p.type === 'rig' ? `<i class="mcard-tag rcard-tag">Personnage</i>` : `<i>${PA.fmtDur(p.frames.length, p.fps)}</i><i>${p.fps} i/s</i>`}</span></button><div class="cfoot"><div class="nm">${esc(p.name)}</div><button class="more" data-menu aria-label="Options : renommer, supprimer…">${icon('more')}</button></div></div>`).join('')
        : tab === 'rigs' && !query ? `<div class="empty"><b>Aucun personnage pour l'instant</b>Touchez <b style="display:inline;color:var(--acc)">+</b> pour créer votre personnage pas à pas (dessin, articulations, pièces) ou ouvrir le personnage d'exemple Awa. Pour l'animer, ajoutez-le ensuite dans un projet.</div>` : filt === 'montage' && !query ? `<div class="empty"><b>Aucun montage pour l'instant</b>Touchez <b style="display:inline;color:var(--acc)">+</b> puis « Montage vidéo », ou dans une animation ⋮ → « Monter cette animation » : texte, musique, voix off, transitions, plusieurs scènes à la suite…</div>` : `<div class="empty"><b>${query ? 'Aucun projet trouvé' : 'Aucune animation pour l\'instant'}</b>${query ? '' : 'Touchez <b style="display:inline;color:var(--acc)">+</b> pour créer votre premier projet, ou ouvrez « Découvrir » pour un exemple.'}</div>`;
      $$('#projGrid .card').forEach(c => { c.style.position = 'relative'; });
    } else {
      let ms = []; try { ms = await PA.DB.all('movies'); } catch (e) { }
      ms.sort((a, b) => b.created - a.created);
      $('#movieGrid').innerHTML = ms.length ? ms.map(m => `<div class="card" data-m="${esc(m.id)}" style="position:relative"><button class="thumb" aria-label="Voir ${esc(m.name)}" style="aspect-ratio:${m.w}/${m.h}">${m.thumb ? `<img src="${m.thumb}" alt="">` : ''}<span class="tags"><i>${esc(m.ext.toUpperCase())}</i><i>${PA.fmtDur(m.frames, m.fps)}</i></span></button><div class="nm">${esc(m.name)}</div></div>`).join('')
        : `<div class="empty"><b>Aucun film</b>Dans un projet, ouvrez le menu ⋮ puis « Créer le film ».</div>`;
    }
  };

  $('#homeTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; App.refresh(); } };
  $('#projFilter').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { filt = b.dataset.f; App.refresh(); } };
  $$('.navb').forEach(b => (b.onclick = () => { nav = b.dataset.nav; App.refresh(); }));
  $('#homeSearchBtn').onclick = () => { const r = $('#searchRow'); r.hidden = !r.hidden; if (!r.hidden) $('#homeSearch').focus(); else { query = ''; $('#homeSearch').value = ''; App.refresh(); } };
  $('#homeSearch').oninput = e => { query = e.target.value.trim().toLowerCase(); App.refresh(); };
  $('#projGrid').onclick = async e => {
    const card = e.target.closest('[data-p]'); if (!card) return; const id = card.dataset.p;
    if (lpDone) { lpDone = false; return; } // l'appui long a déjà ouvert le menu
    if (e.target.closest('[data-menu]')) return projectMenu(id);
    openProject(id);
  };
  /* Appui long (ou clic droit) sur une carte : menu Renommer / Supprimer… */
  let lpT = 0, lpDone = false, lpXY = null;
  $('#projGrid').addEventListener('pointerdown', e => {
    const card = e.target.closest('[data-p]'); if (!card || e.button > 0) return; lpDone = false; lpXY = [e.clientX, e.clientY]; clearTimeout(lpT);
    lpT = setTimeout(() => { lpDone = true; navigator.vibrate && navigator.vibrate(20); projectMenu(card.dataset.p); }, 550);
  });
  const lpCancel = () => clearTimeout(lpT);
  $('#projGrid').addEventListener('pointermove', e => { if (lpXY && Math.hypot(e.clientX - lpXY[0], e.clientY - lpXY[1]) > 10) lpCancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => $('#projGrid').addEventListener(t, lpCancel));
  // clic droit, ou appui long géré par le système (Android) : un seul menu, et le relâchement n'ouvre pas le projet
  $('#projGrid').addEventListener('contextmenu', e => { const card = e.target.closest('[data-p]'); if (!card) return; e.preventDefault(); lpCancel(); if (lpDone) return; lpDone = true; projectMenu(card.dataset.p); });

  /* Renommer / supprimer : communs à l'accueil et aux éditeurs (rig, image par image, montage) */
  const KIND = p => p.type === 'rig' ? 'le personnage' : p.type === 'montage' ? 'le montage' : 'l\'animation';
  App.renameProject = async (p, onDone) => {
    const n = await PA.promptBox('Renommer ' + KIND(p), p.name, 'Nouveau nom'); const v = (n || '').trim();
    if (!v || v === p.name) return false; p.name = v.slice(0, 40);
    if (onDone) await onDone(p); else { await PA.DB.put('projects', p); App.refresh(); }
    toast('Renommé : ' + p.name); return true;
  };
  // closeFirst : ferme l'éditeur ouvert (avec sa sauvegarde) avant d'effacer les données
  App.deleteProject = async (p, closeFirst) => {
    const ok = await PA.confirmBox('Supprimer ' + KIND(p), `Supprimer définitivement « ${p.name} » ? Cette action est irréversible. Les films déjà créés sont conservés.`, 'Supprimer');
    if (!ok) return false;
    if (closeFirst) await closeFirst();
    await PA.DB.delPrefix(p.id + '/'); await PA.DB.del('projects', p.id);
    App.refresh(); toast((p.type === 'rig' ? 'Personnage' : p.type === 'montage' ? 'Montage' : 'Projet') + ' supprimé'); return true;
  };
  $('#movieGrid').onclick = async e => { const c = e.target.closest('[data-m]'); if (!c) return; const m = await PA.DB.get('movies', c.dataset.m); if (m) PA.Export.showMovie(m); };
  $('#newProjBtn').onclick = () => tab === 'rigs' ? newRig() : filt === 'montage' ? PA.Montage.create() : filt === 'anim' ? newProject() : newSheet();
  App.showTab = (t, f) => { if (t === 'montages') { t = 'projects'; f = 'montage'; } tab = t; if (f) filt = f; nav = 'anim'; App.refresh(); };
  /* « + » dans Projets : l'animation et le montage sont réunis */
  function newSheet() {
    openSheet(`<h3>Nouveau projet</h3>
      <button class="mi" data-k="anim">${icon('brush')}<span>Animation image par image<br><small style="color:var(--mute);font-weight:400">Dessiner chaque image, pelure d'oignon, calques, son</small></span></button>
      <button class="mi" data-k="rig">${icon('rig')}<span>Animation avec un personnage<br><small style="color:var(--mute);font-weight:400">Importer un personnage de l'atelier et le poser image par image</small></span></button>
      <button class="mi" data-k="mont">${icon('montage')}<span>Montage vidéo<br><small style="color:var(--mute);font-weight:400">Assembler vos animations, vidéos et photos : texte, musique, transitions</small></span></button>`, s => {
      s.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; closeSheet(); ({ anim: newProject, rig: () => newProject(true), mont: () => PA.Montage.create() })[b.dataset.k](); };
    });
  }
  $('#homeMenu').onclick = () => homeMenu();

  async function openProject(id) {
    const p = await PA.DB.get('projects', id); if (!p) return toast('Projet introuvable');
    if (p.type === 'montage') { try { await PA.Montage.open(p); } catch (err) { console.error(err); toast('Ouverture impossible'); App.home(); } return; }
    if (p.type === 'rig') { try { await PA.Rig.open(p); } catch (err) { console.error(err); toast('Ouverture impossible'); App.home(); } return; }
    try { await E.open(p); } catch (err) { console.error(err); toast('Ouverture impossible'); App.home(); }
  }
  App.openProject = openProject;

  async function projectMenu(id) {
    let p0 = null; try { p0 = await PA.DB.get('projects', id); } catch (e) { }
    if (!p0) return toast('Projet introuvable');
    openSheet(`<h3 class="pmh">${esc(p0.name)}<small>${p0.type === 'rig' ? 'Personnage' : p0.type === 'montage' ? 'Montage vidéo' : 'Animation image par image'}</small></h3>
      <button class="mi" data-a="open">${icon('edit')}<span>Ouvrir</span></button>
      ${p0.type === 'rig' ? `<button class="mi" data-a="anim">${icon('play')}<span>Animer dans un projet…</span><small>le poser image par image</small></button>` : ''}
      ${p0 && p0.type !== 'montage' && p0.type !== 'rig' ? `<button class="mi" data-a="mont">${icon('montage')}<span>Monter cette animation</span><small>texte, musique…</small></button>` : ''}
      <button class="mi" data-a="ren">${icon('font')}<span>Renommer</span></button>
      <button class="mi" data-a="dup">${icon('dup')}<span>Dupliquer</span></button>
      <button class="mi" data-a="bak">${icon('save')}<span>Exporter une sauvegarde (.json)</span></button>
      <button class="mi" data-a="del" style="color:#ff6b6b">${icon('trash')}<span>Supprimer ${p0.type === 'rig' ? 'le personnage' : p0.type === 'montage' ? 'le montage' : 'le projet'}</span></button>`, s => {
      s.onclick = async e => {
        const b = e.target.closest('[data-a]'); if (!b) return; closeSheet();
        const p = await PA.DB.get('projects', id); if (!p) return;
        const a = b.dataset.a;
        if (a === 'open') return openProject(id);
        if (a === 'mont') return PA.AnimLink.toMontage(id);
        if (a === 'anim') return PA.Char.animateIn(id);
        if (a === 'ren') return App.renameProject(p);
        if (a === 'dup') {
          const cells = await PA.DB.cellsByPrefix(p.id + '/'), nid = uid();
          await PA.DB.putMany([...cells].map(([k, v]) => [nid + k.slice(p.id.length), v]));
          const np2 = { ...p, id: nid, name: p.name + ' (copie)', created: Date.now(), updated: Date.now() }; if (p.type === 'rig') PA.RG.remapKeys(np2, p.id, nid); await PA.DB.put('projects', np2); App.refresh(); toast('Projet dupliqué'); return;
        }
        if (a === 'bak') return exportBackup(p);
        if (a === 'del') return App.deleteProject(p);
      };
    });
  }

  /* ---------- Sauvegardes (.json) ---------- */
  async function exportBackup(p) {
    const prog = PA.progress('Préparation de la sauvegarde…');
    const cells = await PA.DB.cellsByPrefix(p.id + '/'), out = {}; let i = 0;
    for (const [k, b] of cells) { out[k.slice(p.id.length + 1)] = await PA.readAsDataURL(b); prog.set(++i / cells.size); }
    prog.close();
    const blob = new Blob([JSON.stringify({ format: 'pixanim', version: 1, project: p, cells: out })], { type: 'application/json' });
    PA.saveFile(blob, `${(p.name || 'projet').replace(/[^\w\- ]+/g, '').trim() || 'projet'}.pixanim.json`);
  }
  async function importBackup() {
    const f = await PA.pickFile('.json,application/json'); if (!f) return;
    let data; try { data = JSON.parse(await f.text()); } catch (e) { return toast('Fichier illisible'); }
    if (!data || data.format !== 'pixanim' || !(data.project || Array.isArray(data.bundle))) return toast('Ce fichier n\'est pas une sauvegarde Pixanim');
    const r = await importData(data);
    tab = r.rigs && !r.anims ? 'rigs' : 'projects'; nav = 'anim'; App.refresh(); toast(r.n > 1 ? `${r.n} projets importés` : 'Projet importé');
  }
  // une sauvegarde (un projet) ou un lot { bundle: [{ project, cells }, …] } (ex. un personnage en plusieurs vues)
  async function importData(data, prog) {
    const list = Array.isArray(data.bundle) ? data.bundle : [data], r = { n: 0, rigs: 0, anims: 0 };
    for (const it of list) {
      if (!it || !it.project) continue;
      const nid = uid(), entries = [];
      for (const [k, u] of Object.entries(it.cells || {})) entries.push([nid + '/' + k, await PA.dataURLToBlob(u)]);
      await PA.DB.putMany(entries);
      const np3 = { ...it.project, id: nid, created: Date.now() - r.n, updated: Date.now() - r.n }; if (np3.type === 'rig') PA.RG.remapKeys(np3, it.project.id, nid); await PA.DB.put('projects', np3);
      r.n++; if (np3.type === 'rig') r.rigs++; else r.anims++; if (prog) prog.set(r.n / list.length);
    }
    return r;
  }
  // personnage fourni avec l'app : 8 vues (face, 3/4, profils, dos), pièces PNG d'origine, rig prêt
  async function boyExample() {
    const prog = PA.progress('Import du garçon cartoon (8 vues)…');
    try {
      // chargé comme script (et non par fetch) : fonctionne aussi là où les requêtes réseau sont bloquées
      if (!window.PA_EX_BOY) await new Promise((ok, ko) => { const sc = document.createElement('script'); sc.src = 'exemples/garcon-cartoon-8-vues.js'; sc.onload = ok; sc.onerror = () => ko(new Error('Exemple introuvable')); document.head.appendChild(sc); });
      if (!window.PA_EX_BOY) throw new Error('Exemple introuvable');
      const r = await importData(window.PA_EX_BOY, prog); prog.close(); window.PA_EX_BOY = null;
      tab = 'rigs'; nav = 'anim'; App.refresh(); toast(`${r.n} vues prêtes : ouvrez-en une, puis « Animer dans un projet »`, 3500);
    } catch (e) { prog.close(); console.error(e); toast(e.message || 'Import impossible'); }
  }

  function homeMenu() {
    openSheet(`<h3>Pixanim</h3>
      <button class="mi" data-a="imp">${icon('upload')}<span>Importer une sauvegarde</span></button>
      <button class="mi" data-a="demo">${icon('sparkle')}<span>Créer le projet d'exemple</span></button>
      <button class="mi" data-a="about">${icon('help')}<span>À propos et stockage</span></button>`, s => {
      s.onclick = async e => { const b = e.target.closest('[data-a]'); if (!b) return; closeSheet(); ({ imp: importBackup, demo: demoProject, about })[b.dataset.a](); };
    });
  }
  async function about() {
    let used = ''; try { const est = await navigator.storage.estimate(); used = `Espace utilisé : ${(est.usage / 1048576).toFixed(1).replace('.', ',')} Mo.`; } catch (e) { }
    PA.dialog({
      title: 'À propos', cancel: null, html: `<p>Pixanim est une application d'animation 2D image par image qui fonctionne dans le navigateur, même hors connexion une fois chargée.</p>
      <p>Vos projets sont enregistrés automatiquement <b>sur cet appareil uniquement</b> (stockage du navigateur). ${PA.DB.isMemory() ? '<b style="color:#ff6b6b">Le stockage local est indisponible ici : vos projets seront perdus à la fermeture.</b>' : ''} Pour les conserver ou les transférer, utilisez « Exporter une sauvegarde ».</p>
      <p>${used}</p><p style="font-size:12px;color:var(--mute)">Polices : Poppins, Patrick Hand, Caveat, Bangers (licence SIL Open Font).</p>`
    });
  }

  /* ======================= Nouveau projet ======================= */
  let np = null;
  async function newProject(withChar, charId) {
    let n = 1; try { n = (await PA.DB.all('projects')).length + 1; } catch (e) { }
    np = { name: '', placeholder: 'Projet ' + n, bg: { type: 'paper', paper: 'white' }, w: 1280, h: 720, size: 'YouTube (720p)', fps: 12, withChar: withChar === true, charId: charId || null };
    $('#npName').value = ''; $('#npName').placeholder = 'Nommez votre animation';
    showScreen('newproj'); syncNP();
  }
  function showScreen(id) { $(`#${id}`).classList.add('active'); }
  function hideScreen(id) { $(`#${id}`).classList.remove('active'); }
  $$('[data-close]').forEach(b => (b.onclick = () => { hideScreen(b.dataset.close); if (b.dataset.close === 'fpsScreen') stopDemo(); if (b.dataset.close === 'bgScreen' && bgResolve) { bgResolve(null); bgResolve = null; } syncNP(); }));
  function syncNP() {
    if (!np) return;
    $('#npSizeVal').textContent = np.size === 'custom' ? `Personnalisée (${np.w}×${np.h})` : np.size;
    $('#npFpsVal').textContent = np.fps + ' i/s';
    const prev = $('#npBg'); prev.style.aspectRatio = `${np.w}/${np.h}`;
    const c = makeCanvas(320, Math.round(320 * np.h / np.w));
    const draw = img => { PA.paintBackground(c.getContext('2d'), c.width, c.height, np.bg, img); prev.style.backgroundImage = np.bg.type === 'transparent' ? 'repeating-conic-gradient(#ddd 0 25%,#fff 0 50%)' : `url(${c.toDataURL()})`; prev.style.backgroundSize = np.bg.type === 'transparent' ? '20px 20px' : 'cover'; };
    if (np.bg.type === 'image') PA.loadImage(np.bg.image).then(draw); else draw();
  }
  $('#npSizeBtn').onclick = () => { showScreen('sizes'); renderSizes(); };
  $('#npFpsBtn').onclick = () => { showScreen('fpsScreen'); renderFps(); };
  $('#npPaper').onclick = async () => { const bg = await App.pickBackground(np.bg); if (bg) { np.bg = bg; syncNP(); } };
  $('#npColor').onclick = () => PA.ColorPicker.open(np.bg.type === 'color' ? np.bg.color : '#FFFFFF', null, h => { np.bg = { type: 'color', color: h }; syncNP(); });
  $('#npImage').onclick = async () => { const bg = await imageBackground(); if (bg) { np.bg = bg; syncNP(); } };
  $('#npCamera').onclick = async () => { const bg = await imageBackground(true); if (bg) { np.bg = bg; syncNP(); } };
  $('#npCreate').onclick = async () => {
    const name = $('#npName').value.trim() || np.placeholder;
    const P = {
      id: uid(), name, w: np.w, h: np.h, fps: np.fps, bg: np.bg, bgVisible: true,
      layers: [{ id: uid(), name: 'Calque 1', visible: true, opacity: 1, locked: false, blend: 'source-over' }],
      frames: Array.from({ length: np.withChar ? np.fps * 2 : 1 }, () => ({ id: uid() })), created: Date.now(), updated: Date.now()
    };
    const wc = np.withChar, cid = np.charId;
    await PA.DB.put('projects', P); hideScreen('newproj'); np = null;
    await E.open(P);
    // animation avec un personnage : 2 secondes d'images vides, puis choix (ou import direct) du personnage
    if (cid) await PA.Char.importInto(cid); else if (wc) PA.Char.pick();
  };
  App.newProject = newProject;

  /* ---------- Tailles ---------- */
  function renderSizes() {
    const W = $('#szW'), H = $('#szH'), link = $('#szLink');
    W.value = np.w; H.value = np.h;
    $('#sizeList').innerHTML = SIZES.map(([n, w, h]) => `<button class="row" data-s="${esc(n)}"><span>${esc(n)} <small style="color:var(--mute)">${w}×${h}</small></span><i class="tick ${np.size === n ? 'on' : ''}">${np.size === n ? icon('check') : ''}</i></button>`).join('');
    $('#sizeList').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const s = SIZES.find(x => x[0] === b.dataset.s); np.size = s[0]; np.w = s[1]; np.h = s[2]; renderSizes(); syncNP(); };
    const ratio = () => np.w / np.h;
    link.onclick = () => link.classList.toggle('on');
    const fix = v => PA.clamp(Math.round(+v || 16), 16, 4096);
    W.onchange = () => { const r = ratio(); np.w = fix(W.value); if (link.classList.contains('on')) np.h = fix(np.w / r); np.size = 'custom'; renderSizes(); syncNP(); };
    H.onchange = () => { const r = ratio(); np.h = fix(H.value); if (link.classList.contains('on')) np.w = fix(np.h * r); np.size = 'custom'; renderSizes(); syncNP(); };
  }

  /* ---------- Images par seconde (démo de la balle) ---------- */
  let demoRAF = 0;
  function renderFps() {
    const wh = $('#fpsWheel');
    wh.innerHTML = '<div class="pad"></div><div class="pad"></div>' + Array.from({ length: 60 }, (_, i) => `<div data-v="${i + 1}">${i + 1}</div>`).join('') + '<div class="pad"></div><div class="pad"></div>';
    const setOn = () => { $$('#fpsWheel [data-v]').forEach(d => d.classList.toggle('on', +d.dataset.v === np.fps)); $('#fpsInfo').textContent = `Vous devez dessiner ${np.fps} image${np.fps > 1 ? 's' : ''} pour créer une seconde d'animation.`; syncNP(); };
    requestAnimationFrame(() => { wh.scrollTop = (np.fps - 1) * 40; setOn(); });
    let t; wh.onscroll = () => { clearTimeout(t); t = setTimeout(() => { const v = PA.clamp(Math.round(wh.scrollTop / 40) + 1, 1, 60); if (v !== np.fps) { np.fps = v; setOn(); } }, 60); };
    wh.onclick = e => { const d = e.target.closest('[data-v]'); if (d) wh.scrollTo({ top: (+d.dataset.v - 1) * 40, behavior: 'smooth' }); };
    const cv = $('#fpsDemo'), c = cv.getContext('2d'); let last = -1; const t0 = performance.now();
    stopDemo();
    const loop = () => {
      const t = (performance.now() - t0) / 1000, fps = np ? np.fps : 12, f = Math.floor(t * fps);
      if (f !== last) {
        last = f; const ph = ((f / fps) % 1.2) / 1.2, h = 4 * ph * (1 - ph);
        c.clearRect(0, 0, 320, 260); c.strokeStyle = '#d8d8dc'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(20, 222); c.bezierCurveTo(100, 214, 220, 228, 300, 218); c.stroke();
        const y = 200 - h * 160, sq = h < 0.08 ? 1.25 : 1, st = h > 0.08 && h < 0.4 ? 1.12 : 1;
        c.beginPath(); c.ellipse(160, y + (sq > 1 ? 5 : 0), 20 * sq / st, 20 / sq * st, 0, 0, 7); c.lineWidth = 2.5; c.stroke();
      }
      demoRAF = requestAnimationFrame(loop);
    };
    loop();
  }
  function stopDemo() { cancelAnimationFrame(demoRAF); }

  /* ---------- Arrière-plans ---------- */
  let bgResolve = null;
  App.pickBackground = cur => new Promise(res => {
    bgResolve = res; showScreen('bgScreen');
    const P = PA.PAPERS, sec = (t, items) => `<div class="bgsec">${t}</div><div class="bgg">${items}</div>`;
    const btn = (bg, label) => `<button data-bg='${esc(JSON.stringify(bg))}' aria-label="${esc(label)}" title="${esc(label)}" class="${cur && JSON.stringify(cur) === JSON.stringify(bg) ? 'on' : ''}"></button>`;
    $('#bgList').innerHTML =
      sec('Couleurs', ['#FFFFFF', '#F7F1E3', '#E6E6E8', '#111111', '#FFE5EC', '#E3F2FD', '#E8F5E9', '#FFF3CD'].map(c => btn({ type: 'color', color: c }, c)).join('') + `<button id="bgOther" style="display:grid;place-items:center;background:var(--panel2);color:var(--ink)">${icon('palette')}</button>`) +
      sec('Papiers', ['cream', 'grey', 'kraft', 'sketch', 'lined', 'squared', 'dots', 'night'].map(k => btn({ type: 'paper', paper: k }, P[k].name)).join('')) +
      sec('Ciels', ['sky', 'sunset'].map(k => btn({ type: 'paper', paper: k }, P[k].name)).join('')) +
      sec('Autres', btn({ type: 'transparent' }, 'Transparent') + `<button id="bgImg" style="display:grid;place-items:center;background:var(--panel2);color:var(--ink)">${icon('image')}</button><button id="bgCam" style="display:grid;place-items:center;background:var(--panel2);color:var(--ink)">${icon('camera')}</button>`);
    $$('#bgList [data-bg]').forEach(b => {
      const bg = JSON.parse(b.dataset.bg), c = makeCanvas(200, 125);
      if (bg.type === 'transparent') { b.style.background = 'repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/16px 16px'; return; }
      PA.paintBackground(c.getContext('2d'), 200, 125, bg); b.style.backgroundImage = `url(${c.toDataURL()})`;
    });
    const done = bg => { hideScreen('bgScreen'); const r = bgResolve; bgResolve = null; r && r(bg); };
    $('#bgList').onclick = async e => {
      const b = e.target.closest('[data-bg]'); if (b) return done(JSON.parse(b.dataset.bg));
      if (e.target.closest('#bgOther')) PA.ColorPicker.open(cur && cur.color || '#FFFFFF', null, h => done({ type: 'color', color: h }));
      if (e.target.closest('#bgImg')) { const bg = await imageBackground(); if (bg) done(bg); }
      if (e.target.closest('#bgCam')) { const bg = await imageBackground(true); if (bg) done(bg); }
    };
  });
  async function imageBackground(capture) {
    const f = await PA.pickFile('image/*', capture ? 'environment' : null); if (!f) return null;
    try {
      const img = await PA.loadImage(await PA.readAsDataURL(f)); const s = Math.min(1, 1920 / Math.max(img.width, img.height));
      const c = makeCanvas(img.width * s, img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { type: 'image', image: c.toDataURL('image/jpeg', 0.88) };
    } catch (e) { toast('Image illisible'); return null; }
  }

  /* ======================= Découvrir ======================= */
  const ARTICLES = {
    start: ['Bien démarrer', `<p>Une animation, c'est une suite d'images légèrement différentes, montrées très vite. Voici le chemin le plus court vers votre premier film.</p>
      <h3>1. Créez un projet</h3><p>Touchez <b>+</b>, donnez un nom, choisissez un arrière-plan, la taille (par exemple « Statut WhatsApp » ou « YouTube 720p ») et le nombre d'images par seconde. 12 i/s est un bon départ.</p>
      <h3>2. Dessinez la première image</h3><p>Choisissez le pinceau, touchez-le à nouveau pour régler la taille, l'opacité et la couleur. Deux doigts pour zoomer ou tourner la feuille.</p>
      <h3>3. Ajoutez une image</h3><p>Touchez <b>+</b> dans la bande du bas. Le dessin précédent apparaît en transparence rouge : c'est la pelure d'oignon. Redessinez en décalant légèrement.</p>
      <h3>4. Lisez et corrigez</h3><p>Le bouton lecture joue l'animation en boucle. Touchez l'image active dans la bande pour la dupliquer, la déplacer ou la supprimer.</p>
      <h3>5. Créez le film</h3><p>Menu ⋮ puis « Créer le film » : MP4, GIF ou PNG. Le film est rangé dans l'onglet « Films ».</p>`],
    principles: ['Les 12 principes de l\'animation', `<p>Formulés par les animateurs Ollie Johnston et Frank Thomas dans <i>The Illusion of Life</i> (1981), ces principes restent la base du métier.</p><ol>
      <li><b>Écrasement et étirement</b> : un objet s'aplatit à l'impact et s'allonge dans la vitesse, sans changer de volume.</li><li><b>Anticipation</b> : un petit mouvement inverse prépare l'action (on plie les genoux avant de sauter).</li>
      <li><b>Mise en scène</b> : une idée à la fois, lisible en silhouette.</li><li><b>Toute l'action d'un coup / pose à pose</b> : dessiner en continu, ou d'abord les poses clés puis les intervalles.</li>
      <li><b>Continuité et chevauchement</b> : cheveux, vêtements et queues finissent leur mouvement après le corps.</li><li><b>Ralentissement en début et fin</b> : plus d'images près des poses clés, moins au milieu.</li>
      <li><b>Trajectoires en arc</b> : les mouvements naturels suivent des courbes.</li><li><b>Action secondaire</b> : un geste qui enrichit l'action principale.</li>
      <li><b>Timing</b> : le nombre d'images donne le poids et l'émotion.</li><li><b>Exagération</b> : pousser la pose pour qu'elle se lise.</li>
      <li><b>Dessin solide</b> : penser volumes et perspective.</li><li><b>Charme</b> : un personnage attachant et clair.</li></ol>`],
    onion: ['La pelure d\'oignon', `<p>La pelure d'oignon affiche en transparence les images voisines : les précédentes en rouge, les suivantes en vert. Elle permet de placer chaque dessin par rapport au précédent.</p>
      <h3>Réglages utiles</h3><ul><li>1 à 2 images précédentes pour un mouvement régulier.</li><li>Ajoutez des images suivantes quand vous dessinez des intervalles entre deux poses clés.</li><li>Baissez l'opacité si l'écran devient confus.</li></ul>
      <p>Menu ⋮ → Pelure d'oignon → Modifier.</p>`],
    roto: ['Décalquer une vidéo (rotoscopie)', `<p>Filmez un geste réel (une danse, un saut, un geste de la main), puis menu ⋮ → <b>Ajouter une vidéo</b>. Chaque image de la vidéo est placée sur un calque « Vidéo » semi-transparent.</p>
      <p>Ajoutez un calque au-dessus, dessinez par-dessus le mouvement, puis masquez ou supprimez le calque « Vidéo » avant de créer le film.</p><p>Astuce : à 12 i/s, une seconde de vidéo = 12 dessins.</p>`],
    fps: ['Combien d\'images par seconde ?', `<ul><li><b>8 à 12 i/s</b> : style dessin animé, idéal pour débuter. Beaucoup de séries animées dessinent « en deux », soit 12 dessins par seconde.</li>
      <li><b>24 i/s</b> : cadence du cinéma, mouvements très fluides, deux fois plus de dessins.</li><li><b>30 i/s</b> : cadence vidéo courante pour les réseaux sociaux.</li></ul>
      <p>Vous pouvez changer la cadence à tout moment dans Paramètres du projet : l'animation sera plus lente ou plus rapide.</p>`]
  };
  function renderDiscover() {
    const cards = [
      ['start', '#FF5277', 'Bien démarrer', 'Votre première animation en cinq étapes.'],
      ['demo', '#14A38B', 'Exemple : la balle qui rebondit', 'Ouvrez un projet prêt à lire et à modifier.'],
      ['rig', '#7C5CE0', 'Personnage d\'exemple : Awa', 'Un personnage prêt à animer : ajoutez-le dans un projet et posez-le image par image.'],
      ['principles', '#E58E1A', 'Les 12 principes de l\'animation', 'Les bases du métier, en bref.'],
      ['onion', '#3C7EDB', 'La pelure d\'oignon', 'Voir l\'image précédente pour dessiner la suivante.'],
      ['roto', '#2E2E33', 'Décalquer une vidéo', 'Animer un mouvement réel avec la rotoscopie.'],
      ['fps', '#8A5A44', 'Combien d\'images par seconde ?', 'Choisir la bonne cadence.']
    ];
    $('#discover').innerHTML = cards.map(([k, c, t, d]) => `<button class="dcard" data-k="${k}" style="background:${c}"><h3>${esc(t)}</h3><p>${esc(d)}</p><span class="go">${k === 'demo' || k === 'rig' ? 'Ouvrir l\'exemple' : 'Lire'}</span></button>`).join('');
    $('#discover').onclick = e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      if (b.dataset.k === 'demo') return demoProject();
      if (b.dataset.k === 'rig') return createRig('tpl');
      const [t, html] = ARTICLES[b.dataset.k];
      PA.openFull(`<div class="formtop"><button class="ib" id="artBack" aria-label="Retour">${icon('back')}</button></div><div class="article"><h2>${esc(t)}</h2>${html}</div>`, f => { $('#artBack', f).onclick = PA.closeFull; });
    };
  }

  /* ---------- Rig 2D : création ---------- */
  function newRig() {
    const sm = t => `<br><small style="color:var(--mute);font-weight:400">${t}</small>`;
    openSheet(`<h3>Nouveau personnage</h3>
      <button class="mi" data-k="guide">${icon('sparkle')}<span>Créer mon personnage pas à pas <b class="new">CONSEILLÉ</b>${sm('Importez votre dessin, touchez les articulations, reliez les pièces, testez : pensé pour le téléphone')}</span></button>
      <button class="mi" data-k="boy">${icon('rig')}<span>Garçon cartoon · 8 vues <b class="new">NOUVEAU</b>${sm('Face, trois-quarts, profils et dos : pièces assemblées et rig prêt')}</span></button>
      <button class="mi" data-k="tpl">${icon('rig')}<span>Personnage d'exemple « Awa »${sm('Prêt à animer : visage, paupières, bouche, bras et jambes')}</span></button>
      <button class="mi" data-k="auto">${icon('target')}<span>Rig automatique${sm('Placer des points de rig sur un SVG (version d\'essai)')}</span></button>
      <button class="mi" data-k="svg">${icon('upload')}<span>Atelier avancé depuis un SVG${sm('Chaque groupe devient un calque, squelette à construire soi-même')}</span></button>
      <button class="mi" data-k="blank">${icon('bone')}<span>Atelier avancé vierge${sm('Dessiner, construire le squelette, peindre les poids')}</span></button>`, s => {
      s.onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; closeSheet(); if (b.dataset.k === 'boy') return boyExample(); createRig(b.dataset.k); };
    });
  }
  async function createRig(kind) {
    const RG = PA.RG; let P;
    if (kind === 'tpl') { P = RG.template(); P.name = 'Awa (exemple)'; }
    else if (kind === 'guide') {
      let n = 1; try { n = (await PA.DB.all('projects')).filter(p => p.type === 'rig').length + 1; } catch (e) { }
      const name = await PA.promptBox('Nom du personnage', 'Personnage ' + n, 'Nom'); if (name === null || name === undefined) return;
      P = RG.project({ name: (name || '').trim().slice(0, 40) || 'Personnage ' + n, w: 1080, h: 1350, fps: 24 });
    } else {
      let n = 1; try { n = (await PA.DB.all('projects')).filter(p => p.type === 'rig').length + 1; } catch (e) { }
      const v = await PA.dialog({ title: kind === 'svg' ? 'Rig depuis un SVG' : kind === 'auto' ? 'Rig automatique' : 'Nouveau rig', ok: 'Créer', html: `<div class="fld"><span>Nom</span><input type="text" id="rgN" value="Personnage ${n}" maxlength="40"></div><div class="fld"><span>Format</span><select id="rgS">${SIZES.map(([t, w, h], i) => `<option value="${i}" ${w === 1080 && h === 1350 ? 'selected' : ''}>${esc(t)} · ${w}×${h}</option>`).join('')}</select></div><div class="fld"><span>Images par seconde</span><select id="rgF">${[12, 24, 25, 30].map(f => `<option ${f === 24 ? 'selected' : ''}>${f}</option>`).join('')}</select></div>`, onOpen: (d, setVal) => setVal(() => ({ name: $('#rgN', d).value.trim() || 'Rig ' + n, size: SIZES[+$('#rgS', d).value], fps: +$('#rgF', d).value })) });
      if (!v) return;
      P = RG.project({ name: v.name, w: v.size[1], h: v.size[2], fps: v.fps });
      if (kind === 'svg') {
        const f = await PA.pickFile('.svg,image/svg+xml'); if (!f) return;
        try { const o = RG.importSVG(await f.text(), P, (f.name || 'SVG').replace(/\.svg$/i, '').slice(0, 24)); if (!o.layers.length) return toast('Aucun tracé trouvé dans ce SVG'); o.z = 1; P.objs.push(o); P.active = o.id; } catch (e) { return toast(e.message || 'SVG illisible'); }
      } else if (kind === 'blank') { const o = RG.gp('Dessin', P.w / 2, P.h / 2); o.z = 1; P.objs.push(o); P.active = o.id; }
    }
    try { await PA.DB.put('projects', P); await PA.Rig.open(P); await PA.Rig.saveNow(true); } catch (e) { console.error(e); toast('Création impossible'); App.home(); }
    if (kind === 'tpl') toast('Awa est prête : touchez « Animer dans un projet » pour l\'animer', 3500);
    if (kind === 'auto' && PA.Rig.P === P) PA.Rig.autoRig();
    if (kind === 'guide' && PA.Rig.P === P) PA.Rig.builder();
  }
  App.createRig = createRig;

  /* ---------- Projet d'exemple : balle qui rebondit ---------- */
  async function demoProject() {
    const W = 1280, H = 720, N = 18, ground = 600, R = 46;
    const P = {
      id: uid(), name: 'Exemple – balle', w: W, h: H, fps: 12, bg: { type: 'paper', paper: 'cream' }, bgVisible: true,
      layers: [{ id: uid(), name: 'Sol', visible: true, opacity: 1, locked: true, blend: 'source-over' }, { id: uid(), name: 'Balle', visible: true, opacity: 1, locked: false, blend: 'source-over' }],
      frames: Array.from({ length: N }, () => ({ id: uid() })), created: Date.now(), updated: Date.now(), onion: { on: true, prev: 2, next: 0, opacity: 0.3, tint: true, prevColor: '#FF3B5C', nextColor: '#2FA84F' }
    };
    const entries = [];
    for (let i = 0; i < N; i++) {
      const fid = P.frames[i].id;
      const g = makeCanvas(W, H), gc = g.getContext('2d');
      gc.strokeStyle = '#2B2B2B'; gc.lineWidth = 6; gc.lineCap = 'round'; gc.beginPath(); gc.moveTo(80, ground); gc.bezierCurveTo(400, ground - 6, 880, ground + 8, 1200, ground - 2); gc.stroke();
      const t = (i % 6) / 6, hgt = 4 * t * (1 - t), A = [330, 230, 140][Math.floor(i / 6)];
      const x = 170 + i * 56, y = ground - R - hgt * A;
      // ombre
      gc.fillStyle = `rgba(0,0,0,${0.12 + (1 - hgt) * 0.12})`; gc.beginPath(); gc.ellipse(x, ground + 4, R * (1.3 - hgt * 0.5), 9, 0, 0, 7); gc.fill();
      entries.push([P.id + '/' + fid + '/' + P.layers[0].id, await PA.canvasToBlob(g)]);
      const b = makeCanvas(W, H), bc = b.getContext('2d');
      let sx = 1, sy = 1; if (t === 0) { sx = 1.32; sy = 0.72; } else if (t < 0.2 || t > 0.8) { sx = 0.86; sy = 1.18; }
      bc.save(); bc.translate(x, ground - R * sy - (t === 0 ? 0 : hgt * A)); bc.scale(sx, sy);
      bc.fillStyle = '#FF5277'; bc.strokeStyle = '#1B1B1B'; bc.lineWidth = 6 / Math.min(sx, sy);
      bc.beginPath(); bc.arc(0, 0, R, 0, 7); bc.fill(); bc.stroke();
      bc.fillStyle = 'rgba(255,255,255,.75)'; bc.beginPath(); bc.ellipse(-R * 0.35, -R * 0.38, R * 0.22, R * 0.13, -0.6, 0, 7); bc.fill();
      bc.restore();
      entries.push([P.id + '/' + fid + '/' + P.layers[1].id, await PA.canvasToBlob(b)]);
    }
    await PA.DB.putMany(entries); await PA.DB.put('projects', P);
    await E.open(P); toast('Touchez ▶ pour lire l\'exemple');
  }

  /* ======================= Démarrage ======================= */
  PA.DB.persist();
  App.home();
  if (PA.DB.isMemory()) setTimeout(() => toast('Stockage local indisponible : exportez vos sauvegardes', 4000), 800);
})(window.PA);
