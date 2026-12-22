/*
 * TV Pro v2 — storage layer.
 *
 * Reads the SAME IndexedDB/localStorage schema the shipped Next.js app already writes,
 * reverse-engineered read-only from the compiled bundle (_next/static/chunks/app/page-*.js)
 * and from the two existing hand-written pages that already depend on it (diag.html, epg.html):
 *
 *   indexedDB "tvpro" (v1)
 *     store "playlists"  keyPath "id"         -> { id, name, createdAt, counts:{channels,movies,series}, secret? }
 *     store "libraries"  keyPath "playlistId" -> { playlistId, channels:[...], movies:[...], series:[...] }
 *     store "kv"          (explicit keys)      -> "activePlaylist" (string id)
 *                                                  "vault:key"      (CryptoKey, AES-GCM, for decrypting playlist secrets)
 *                                                  "favorites:<playlistId>" (object: id -> true)
 *                                                  "history:<playlistId>"   (object: id -> {position, duration, updatedAt, ...})
 *   localStorage
 *     "tvpro:settings"  JSON  -> { proxyUrl?, ...user prefs } (app's own settings blob; we only READ proxyUrl)
 *     "tvpro:playdiag"  JSON array -> playback diagnostics log (read-only, used by diag.html)
 *
 * Every write this module makes (toggleFavorite/recordHistory/createPlaylist/setActivePlaylist/
 * deletePlaylist) targets the EXACT real shape above, field for field, reverse-engineered from
 * the bundle's own corresponding functions (ev/ey/ex/eb, the playlist-creation function, er/en,
 * eo) rather than invented — see each function's own comment for the specific confirmation.
 * Nothing here ever defines a competing shape, and every write operates on a real row by its
 * real id, so it can run side by side with the existing app without risking existing users'
 * saved playlists, favorites or watch history. When the schema is absent (no playlist saved on
 * this device, or a browser with IndexedDB blocked), the read paths resolve to an empty/null
 * result so callers fall back to the bundled demo dataset (see demo.js) instead of throwing.
 */
(function (global) {
  'use strict';

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in global)) return reject(new Error('no-indexeddb'));
      const req = indexedDB.open('tvpro', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb-open-failed'));
      // The real app owns schema creation. If we are first to open "tvpro" (fresh browser,
      // nothing saved yet) there is nothing to upgrade to — treat it as "no data" rather than
      // creating stores ourselves, so we never define a competing shape for the real app.
      req.onupgradeneeded = () => { try { req.transaction.abort(); } catch (_e) {} reject(new Error('no-data')); };
    });
  }

  function storeGet(db, store, key) {
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction(store, 'readonly'); } catch (e) { return reject(e); }
      const os = tx.objectStore(store);
      const req = key === undefined ? os.getAll() : os.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function decryptSecret(db, secret) {
    if (!secret) return undefined;
    if (secret.plain && secret.payload) return secret.payload;
    if (!global.crypto || !global.crypto.subtle) return undefined;
    const key = await storeGet(db, 'kv', 'vault:key');
    if (!key) return undefined;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: secret.iv }, key, secret.data);
    return JSON.parse(new TextDecoder().decode(plain));
  }

  /** Loads the active playlist's library (channels/movies/series) and decrypted secret, or null fields if none saved. */
  async function loadActiveLibrary() {
    let db;
    try { db = await openDb(); } catch (e) { return { ok: false, reason: e.message || 'no-data' }; }
    try {
      const [activeId, playlists] = await Promise.all([storeGet(db, 'kv', 'activePlaylist'), storeGet(db, 'playlists')]);
      const list = playlists || [];
      const pl = list.find((p) => p.id === activeId) || list[0];
      if (!pl) return { ok: false, reason: 'no-playlist' };
      const [lib, favorites, history] = await Promise.all([
        storeGet(db, 'libraries', pl.id),
        storeGet(db, 'kv', 'favorites:' + pl.id),
        storeGet(db, 'kv', 'history:' + pl.id),
      ]);
      let secret;
      try { secret = await decryptSecret(db, pl.secret); } catch (_e) { secret = undefined; }
      return {
        ok: true,
        playlist: pl,
        channels: (lib && lib.channels) || [],
        movies: (lib && lib.movies) || [],
        series: (lib && lib.series) || [],
        favorites: favorites || {},
        history: history || {},
        secret,
      };
    } catch (e) {
      return { ok: false, reason: e.message || 'storage-error' };
    }
  }

  function readSettings() {
    try { return JSON.parse(localStorage.getItem('tvpro:settings') || '{}'); } catch (_e) { return {}; }
  }

  function storePut(db, store, value, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const req = key === undefined ? tx.objectStore(store).put(value) : tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  }

  function storeDelete(db, store, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /** Every saved playlist's own row (id, name, type, counts, createdAt/updatedAt) — enough
   *  for a playlist-management list without loading each one's full library. */
  async function listPlaylists() {
    let db;
    try { db = await openDb(); } catch (_e) { return []; }
    try {
      const [all, activeId] = await Promise.all([storeGet(db, 'playlists'), storeGet(db, 'kv', 'activePlaylist')]);
      return (all || []).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((p) => ({ ...p, active: p.id === activeId }));
    } catch (_e) { return []; }
  }

  /** Switches the active playlist by writing kv["activePlaylist"] = id — this one write is
   *  the entire persisted effect of the bundle's own playlist-switch function (`en()`); the
   *  rest of what it does is in-memory React state this static page doesn't have, since
   *  every webapp-v2 page re-reads the active library fresh on load anyway. Only ever called
   *  with an id already present in the real "playlists" store. */
  async function setActivePlaylist(id) {
    const db = await openDb();
    await storePut(db, 'kv', id, 'activePlaylist');
  }

  /** Deletes one real playlist by its real id: its "playlists" row, its "libraries" row, and
   *  its stale "epg:<id>" cache entry if any — the exact same three deletes the bundle's own
   *  delete function (`eo()`) performs, no more and no less. Like the bundle itself, this does
   *  NOT delete that playlist's "favorites:<id>"/"history:<id>" kv entries (the shipped app
   *  leaves those as orphaned-but-harmless keys too), so this is not a partial/incomplete
   *  cleanup — it is the same behavior the real app already has. If the deleted playlist was
   *  active, switches to another remaining one (closer to the bundle's own eo(), which does
   *  the same); if none remain, leaves kv["activePlaylist"] pointing at the now-deleted id,
   *  which every read path here already treats as "no match -> fall back to the first
   *  remaining playlist, or demo data if none" (see loadActiveLibrary above). */
  async function deletePlaylist(id) {
    const db = await openDb();
    const activeId = await storeGet(db, 'kv', 'activePlaylist');
    await Promise.all([
      storeDelete(db, 'playlists', id),
      storeDelete(db, 'libraries', id),
      storeDelete(db, 'kv', 'epg:' + id),
    ]);
    if (activeId === id) {
      const remaining = await storeGet(db, 'playlists');
      if (remaining && remaining.length) await setActivePlaylist(remaining[0].id);
    }
  }

  /** The exact favorites-key convention the shipped app uses (reverse-engineered from the
   *  compiled bundle: `ap(kind, id) = kind[0] + ':' + id`, e.g. "m:<hash>" for a movie,
   *  "s:<hash>" for a series, "c:<hash>" for a channel). Getting this wrong would silently
   *  desync from the real app's own favorites, so it is reproduced verbatim rather than
   *  reinvented. */
  function favoriteKey(kind, id) { return kind[0] + ':' + id; }

  /** Toggles one favorite and writes it back to the REAL store/key the shipped app reads
   *  (kv["favorites:<playlistId>"]), in the exact shape the bundle itself writes:
   *  { [key]: { key, kind, addedAt } }, entry removed (not set to false) when un-favoriting.
   *  Confirmed against the bundle's own toggle function (`ev`) and its debounced persist
   *  call (`db.put("kv", state.favorites, "favorites:" + playlistId)`). */
  async function toggleFavorite(playlistId, kind, id, currentFavorites) {
    const key = favoriteKey(kind, id);
    const next = { ...currentFavorites };
    if (next[key]) delete next[key]; else next[key] = { key, kind, addedAt: Date.now() };
    const db = await openDb();
    await storePut(db, 'kv', next, 'favorites:' + playlistId);
    return next;
  }

  /** Records a watch-progress entry in the REAL history shape/key the shipped app uses
   *  (kv["history:<playlistId>"]): { [key]: { key, kind, itemId, title, logo, position,
   *  duration, updatedAt, episodes? } }, confirmed against the bundle's own `ey`/`ex`/`eb`
   *  helpers. `entry.key` must be `favoriteKey(kind, itemId)` for a movie/channel, or the
   *  series' own key (with a nested `episodes[episodeId]` map) for a series episode. */
  async function recordHistory(playlistId, entry, currentHistory) {
    const key = entry.key;
    const next = { ...currentHistory, [key]: { ...(currentHistory[key] || {}), ...entry, updatedAt: Date.now() } };
    const db = await openDb();
    await storePut(db, 'kv', next, 'history:' + playlistId);
    return next;
  }

  const VAULT_KEY = 'vault:key';
  let vaultKeyPromise = null;
  /** Mirrors the bundle's own `c()`: returns the existing non-extractable AES-GCM-256 vault
   *  key from kv["vault:key"], or creates one the first time (same algorithm/params/usages
   *  the shipped app itself uses), so a playlist added here decrypts correctly in the real
   *  app and vice versa. */
  function getOrCreateVaultKey() {
    if (vaultKeyPromise) return vaultKeyPromise;
    vaultKeyPromise = (async () => {
      const db = await openDb();
      const existing = await storeGet(db, 'kv', VAULT_KEY);
      if (existing) return existing;
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await storePut(db, 'kv', key, VAULT_KEY);
      return key;
    })();
    return vaultKeyPromise;
  }

  /** Mirrors the bundle's own secret-encryption function `d()` exactly: random 12-byte IV,
   *  AES-GCM encrypt of JSON.stringify(plain), returned as {iv, data} (both ArrayBuffers) —
   *  the same envelope decryptSecret() above already reads. */
  async function encryptSecret(plain) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await getOrCreateVaultKey(), new TextEncoder().encode(JSON.stringify(plain)));
    return { iv: iv.buffer, data };
  }

  /** Creates a new playlist, in the EXACT real shape (see module header): a "playlists" row
   *  {id, type, name, createdAt, updatedAt, epgUrl, counts, secret}, a "libraries" row
   *  {playlistId, channels, movies, series}, and sets kv["activePlaylist"] to the new id —
   *  reproduced from the bundle's own playlist-creation function, field for field. `secretPlain`
   *  is the not-yet-encrypted credential object ({type:'xtream', server, username, password} or
   *  {type:'m3u-url', url}), or undefined for a local file import (not supported by this UI).
   *  This always creates a NEW row: it can only add a playlist, never overwrite or corrupt an
   *  existing one. */
  /** Opens "tvpro", creating the schema if this is a fresh browser the real app has never
   *  opened yet — using the EXACT store definitions the bundle's own onupgradeneeded creates
   *  (playlists keyPath "id", libraries keyPath "playlistId", kv with no keyPath), so a
   *  playlist added here is structurally identical whether or not the real app opened the DB
   *  first. Only a write path (createPlaylist(), setTmdbApiKey()) uses this; every read path
   *  above stays conservative (openDb()) and treats a missing DB as "no data" rather than
   *  creating one. */
  function openDbForWrite() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('tvpro', 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('playlists')) d.createObjectStore('playlists', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('libraries')) d.createObjectStore('libraries', { keyPath: 'playlistId' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb-open-failed'));
    });
  }

  async function createPlaylist({ type, name, epgUrl, secretPlain, channels, movies, series }) {
    const db = await openDbForWrite();
    const id = ('randomUUID' in crypto) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2));
    const now = Date.now();
    const playlist = {
      id, type, name: (name || 'My playlist').slice(0, 60), createdAt: now, updatedAt: now,
      epgUrl: epgUrl || undefined,
      counts: { channels: channels.length, movies: movies.length, series: series.length },
      secret: secretPlain ? await encryptSecret(secretPlain) : undefined,
    };
    const library = { playlistId: id, channels, movies, series };
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['playlists','libraries','kv'],'readwrite');
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('storage-aborted'));
      tx.objectStore('playlists').put(playlist);
      tx.objectStore('libraries').put(library);
      tx.objectStore('kv').put(id,'activePlaylist');
    });
    return { playlist, library };
  }

  /** The user's own TMDB API key (v3 auth, "api_key" style), used only to enrich metadata
   *  that a real playlist's own provider didn't supply (see js/tmdb.js) — never required,
   *  never fabricated if absent. Stored in the same "kv" store as everything else here under
   *  a key of our own ("tmdb:*") that can't collide with the real app's own reverse-engineered
   *  keys, so this doesn't touch or redefine anything that store already means. Plaintext (not
   *  through the vault): a TMDB v3 key is a public, revocable client key, not a provider login. */
  async function getTmdbApiKey() {
    let db;
    try { db = await openDb(); } catch (_e) { return undefined; }
    try { return (await storeGet(db, 'kv', 'tmdb:apiKey')) || undefined; } catch (_e) { return undefined; }
  }
  async function setTmdbApiKey(key) {
    const db = await openDbForWrite();
    if (key) await storePut(db, 'kv', key, 'tmdb:apiKey');
    else await storeDelete(db, 'kv', 'tmdb:apiKey');
  }

  /** Per-playlist set of channel ids the user has hidden from the Live TV grid/categories
   *  (a large real channel list commonly has dead/unwanted feeds mixed in). Its own namespace
   *  key ("hiddenChannels:<playlistId>"), same convention as "tmdb:*" above — never touches
   *  the reverse-engineered favorites/history shape. { [channelId]: true }. */
  async function getHiddenChannels(playlistId) {
    let db;
    try { db = await openDb(); } catch (_e) { return {}; }
    try { return (await storeGet(db, 'kv', 'hiddenChannels:' + playlistId)) || {}; } catch (_e) { return {}; }
  }
  async function toggleHiddenChannel(playlistId, channelId, currentHidden) {
    const next = { ...currentHidden };
    if (next[channelId]) delete next[channelId]; else next[channelId] = true;
    const db = await openDbForWrite();
    await storePut(db, 'kv', next, 'hiddenChannels:' + playlistId);
    return next;
  }

  global.TvproStorage = {
    loadActiveLibrary, readSettings, favoriteKey, toggleFavorite, recordHistory,
    createPlaylist, getOrCreateVaultKey, listPlaylists, setActivePlaylist, deletePlaylist,
    getTmdbApiKey, setTmdbApiKey, getHiddenChannels, toggleHiddenChannel,
  };
})(window);
