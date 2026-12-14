// Asset store (browser only). Original uploaded files live in IndexedDB, keyed by content hash, so a saved
// design can name its file by id without carrying the bytes. If IndexedDB is unavailable (private mode,
// blocked storage) a per-session Map takes over and the app keeps working.

const DB = 'jota-sources', STORE = 'assets', VERSION = 1;

export function createAssetStore() {
  const memory = new Map();
  let dbp = null;
  let persistent = typeof indexedDB !== 'undefined';

  function open() {
    if (!persistent) return Promise.resolve(null);
    dbp ??= new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(DB, VERSION); } catch { persistent = false; resolve(null); return; }
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => { persistent = false; resolve(null); };
    });
    return dbp;
  }

  async function tx(mode, fn) {
    const db = await open();
    if (!db) return undefined;
    return new Promise((resolve) => {
      try {
        const t = db.transaction(STORE, mode);
        const r = fn(t.objectStore(STORE));
        t.oncomplete = () => resolve(r?.result);
        t.onerror = t.onabort = () => resolve(undefined);
      } catch { resolve(undefined); }
    });
  }

  return {
    get persistent() { return persistent; },
    /** rec = { id, name, mime, bytes: ArrayBuffer } */
    async put(rec) {
      memory.set(rec.id, rec);
      await tx('readwrite', (s) => s.put(rec));
    },
    async get(id) {
      if (memory.has(id)) return memory.get(id);
      const rec = await tx('readonly', (s) => s.get(id));
      if (rec) memory.set(id, rec);
      return rec ?? null;
    },
    async remove(id) {
      memory.delete(id);
      await tx('readwrite', (s) => s.delete(id));
    },
    /** Keep the newest `max` files (plus any in `keep`). A removed source stays until then, so undo can bring it back. */
    async prune(max, keep = new Set()) {
      const all = (await tx('readonly', (s) => s.getAll())) ?? [];
      if (all.length <= max) return;
      all.sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
      for (const r of all.slice(max)) if (!keep.has(r.id)) await this.remove(r.id);
    },
  };
}
