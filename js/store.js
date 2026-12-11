/* Pixanim – stockage local (IndexedDB, repli en mémoire) */
'use strict';
(function (PA) {
  const STORES = { projects: 'id', cells: null, movies: 'id', kv: null };
  let dbp = null, mem = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(res => {
      let req;
      try { req = indexedDB.open('pixanim', 1); } catch (e) { mem = {}; return res(null); }
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [n, kp] of Object.entries(STORES)) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, kp ? { keyPath: kp } : undefined);
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => { mem = {}; res(null); };
      req.onblocked = () => { mem = {}; res(null); };
    });
    return dbp;
  }
  const memStore = n => { mem[n] = mem[n] || new Map(); return mem[n]; };

  async function tx(store, mode, fn) {
    const db = await open();
    if (!db) return fn(null, memStore(store));
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store);
      let out; const r = fn(s, null);
      if (r && 'onsuccess' in r) r.onsuccess = () => (out = r.result);
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  const get = (store, key) => tx(store, 'readonly', (s, m) => s ? s.get(key) : m.get(key));
  const put = (store, val, key) => tx(store, 'readwrite', (s, m) => {
    if (s) return STORES[store] ? s.put(val) : s.put(val, key);
    m.set(STORES[store] ? val[STORES[store]] : key, val);
  });
  const del = (store, key) => tx(store, 'readwrite', (s, m) => s ? s.delete(key) : m.delete(key));
  const all = store => tx(store, 'readonly', (s, m) => s ? s.getAll() : Array.from(m.values()));

  /* Cellules « projet/frame/calque » : lecture et suppression par préfixe */
  async function cellsByPrefix(prefix) {
    const db = await open(); const out = new Map();
    if (!db) { for (const [k, v] of memStore('cells')) if (k.startsWith(prefix)) out.set(k, v); return out; }
    return new Promise((res, rej) => {
      const t = db.transaction('cells', 'readonly');
      const range = IDBKeyRange.bound(prefix, prefix + '￿');
      const r = t.objectStore('cells').openCursor(range);
      r.onsuccess = () => { const c = r.result; if (c) { out.set(c.key, c.value); c.continue(); } };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
    });
  }
  async function delPrefix(prefix) {
    const db = await open();
    if (!db) { for (const k of [...memStore('cells').keys()]) if (k.startsWith(prefix)) memStore('cells').delete(k); return; }
    return new Promise((res, rej) => {
      const t = db.transaction('cells', 'readwrite');
      t.objectStore('cells').delete(IDBKeyRange.bound(prefix, prefix + '￿'));
      t.oncomplete = () => res(); t.onerror = () => rej(t.error);
    });
  }
  async function putMany(entries) { // [[key, blob|null]]
    const db = await open();
    if (!db) { const m = memStore('cells'); for (const [k, v] of entries) v ? m.set(k, v) : m.delete(k); return; }
    return new Promise((res, rej) => {
      const t = db.transaction('cells', 'readwrite'); const s = t.objectStore('cells');
      for (const [k, v] of entries) v ? s.put(v, k) : s.delete(k);
      t.oncomplete = () => res(); t.onerror = () => rej(t.error);
    });
  }
  async function persist() { try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch (e) { } }

  PA.DB = { open, get, put, del, all, cellsByPrefix, delPrefix, putMany, persist, isMemory: () => !!mem };
})(window.PA);
