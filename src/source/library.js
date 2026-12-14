// Source library (browser only): the runtime side of uploaded artwork. Keeps decoded sources ready for
// render(), puts the original bytes in the asset store, restores files named by a document, and embeds or
// restores them for JSON export and import. The document itself only ever holds small metadata.

import { decodeFile, decodeSource, previewBlob } from './loader.js';
import { createAssetStore } from './store.js';

const EMBED_LIMIT = 8 * 1024 * 1024;
const KEEP_FILES = 40;

function toDataUrl(bytes, mime) {
  const u = new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}
function fromDataUrl(url) {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}

export function createSourceLibrary({ onChange } = {}) {
  const store = createAssetStore();
  const runtime = new Map();   // id -> decoded source, the Map render() reads
  const records = new Map();   // id -> { rec, decoded, url }
  const missing = new Set();
  const loading = new Set();
  const errors = new Map();
  let version = 0;
  const bump = () => { version += 1; onChange?.(); };

  function register(d, rec) {
    runtime.set(d.meta.id, d.source);
    missing.delete(d.meta.id);
    errors.delete(d.meta.id);
    if (!records.has(d.meta.id)) records.set(d.meta.id, { rec, decoded: d, url: null });
  }

  return {
    runtime,
    get version() { return version; },
    get persistent() { return store.persistent; },
    isMissing: (id) => missing.has(id),
    isLoading: (id) => loading.has(id),
    errorOf: (id) => errors.get(id) ?? null,

    /** Decode and keep an uploaded file. Returns { kind, meta, warnings }. Throws a readable Error on rejection. */
    async add(file) {
      const d = await decodeFile(file);
      const rec = { id: d.meta.id, name: d.meta.name, mime: d.meta.mime, bytes: d.bytes, created: Date.now() };
      await store.put(rec);
      register(d, rec);
      store.prune(KEEP_FILES, new Set(runtime.keys()));
      bump();
      return { kind: d.kind, meta: d.meta, warnings: d.warnings };
    },

    /** data: URL of the ORIGINAL bytes of a stored file, for embedding in an exported SVG or PNG render. */
    async dataUrl(id) {
      const rec = records.get(id)?.rec ?? await store.get(id);
      return rec ? toDataUrl(rec.bytes, rec.mime) : null;
    },

    /** Make sure every file the document names is decoded. Safe to call on every change. */
    async ensure(doc) {
      const wanted = Object.values(doc.source?.assets ?? {}).filter(Boolean);
      for (const a of wanted) {
        if (runtime.has(a.id) || loading.has(a.id) || missing.has(a.id)) continue;
        loading.add(a.id);
        bump();
        try {
          const rec = await store.get(a.id);
          if (!rec) missing.add(a.id);
          else register(await decodeSource(rec.bytes, rec.name), rec);
        } catch (e) { missing.add(a.id); errors.set(a.id, e.message); }
        loading.delete(a.id);
        bump();
      }
    },

    /** URL for a small preview, original image or sanitised SVG. Never the raw uploaded SVG. */
    previewUrl(id) {
      const r = records.get(id);
      if (!r) return null;
      r.url ??= URL.createObjectURL(previewBlob(r.rec, r.decoded));
      return r.url;
    },

    /** Copy of the document with original files embedded (for JSON export). */
    async embed(doc) {
      const skipped = [];
      const assets = {};
      for (const [k, a] of Object.entries(doc.source?.assets ?? {})) {
        if (!a) { assets[k] = null; continue; }
        const rec = await store.get(a.id);
        if (rec && rec.bytes.byteLength <= EMBED_LIMIT) assets[k] = { ...a, data: toDataUrl(rec.bytes, rec.mime) };
        else { assets[k] = a; skipped.push(a.name); }
      }
      return { doc: { ...doc, source: { ...doc.source, assets } }, skipped };
    },

    /** Take embedded files out of an imported document into the store. Returns the document without them. */
    async restore(doc) {
      const warnings = [];
      const assets = {};
      let kind = doc.source.kind;
      for (const [k, a] of Object.entries(doc.source.assets)) {
        if (!a) { assets[k] = null; continue; }
        if (!a.data) { assets[k] = a; continue; }
        try {
          const bytes = fromDataUrl(a.data);
          const d = await decodeSource(bytes, a.name);
          const rec = { id: d.meta.id, name: d.meta.name, mime: d.meta.mime, bytes, created: Date.now() };
          await store.put(rec);
          register(d, rec);
          assets[k] = d.meta;
        } catch (e) {
          assets[k] = null;
          warnings.push(`source: ${a.name} could not be restored (${e.message})`);
          if (kind === k) kind = 'procedural';
        }
      }
      bump();
      return { doc: { ...doc, source: { ...doc.source, kind, assets } }, warnings };
    },
  };
}
