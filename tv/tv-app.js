/* ==========================================================================
   TV Pro Smart TV 3.0 — Flagship 10-Foot Controller
   RaM-grade 1920x1080 smoothness + Official TV Pro Identity:
   - 5 Themes (OLED Black, Night, Glass, Day, Auto)
   - 8 Accent Colors (TV Pro Teal default + 7 choices)
   - 3 Navigation Styles (Sidebar, Top Bar, Floating Dock)
   - 4 Interface Sizes (Small, Normal, Large, Extra Large)
   - Arabic RTL / English LTR / Device Language
   - Full Direct HTTP/HTTPS IPTV for packaged Samsung Tizen WGT & Android TV APK
   - Dual-Screen Multiview 2× (50/50, 70/30, PiP) + Remote Keyboard Search
   ========================================================================== */
(function (global) {
  'use strict';

  const K_RECENT = 'tvpro-tv:recentSearches';
  const K_PREVIEW = 'tvpro-tv:livePreview';
  const K_FIT = 'tvpro-tv:fit';
  const K_THEME = 'tvpro-tv:theme3';
  const K_ACCENT = 'tvpro-tv:accent3';
  const K_NAV = 'tvpro-tv:navStyle3';
  const K_SIZE = 'tvpro-tv:uiSize4';
  const K_CLOCK = 'tvpro-tv:clockFmt';
  const K_LANG = 'tvpro-tv:langMode';
  const K_VIEW = 'tvpro-tv:viewMode';
  const K_HOME = 'tvpro-tv:homeCfg';

  const ACCENTS = [
    { id: 'teal',   color: '#18b8b2', ar: 'فيروزي TV Pro', en: 'TV Pro Teal' },
    { id: 'blue',   color: '#2563eb', ar: 'أزرق', en: 'Blue' },
    { id: 'purple', color: '#7c3aed', ar: 'بنفسجي', en: 'Purple' },
    { id: 'green',  color: '#16a34a', ar: 'أخضر', en: 'Green' },
    { id: 'orange', color: '#ea580c', ar: 'برتقالي', en: 'Orange' },
    { id: 'red',    color: '#dc2626', ar: 'أحمر', en: 'Red' },
    { id: 'gold',   color: '#d97706', ar: 'ذهبي', en: 'Gold' },
    { id: 'cyan',   color: '#0891b2', ar: 'سماوي', en: 'Cyan' },
  ];

  let library = null;
  let currentView = 'home';
  const viewHistory = [];
  const viewFocusKeys = new Map();
  let myLibTab = 'favorites';
  let platform = 'web';
  let dualSlots = [null, null];
  let dualLayout = 'split';
  let livePreviewSession = null;
  let digitBuffer = '';
  let digitTimer = null;
  let toastTimer = null;

  const isPackaged = () => !!(global.TvproGateway && global.TvproGateway.isPackagedTv && global.TvproGateway.isPackagedTv());
  const isAr = () => document.documentElement.lang === 'ar';
  const tr = (a, e) => (isAr() ? a : e);
  const readPref = (k, def) => { try { return localStorage.getItem(k) || def; } catch (_) { return def; } };
  const writePref = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  function getClockFmt() {
    return readPref(K_CLOCK, '12') === '24' ? '24' : '12';
  }
  function fmtTimeParts(date) {
    const d = date instanceof Date ? date : new Date(date);
    const mins = String(d.getMinutes()).padStart(2, '0');
    const h24 = d.getHours();
    if (getClockFmt() === '24') {
      return { hm: String(h24).padStart(2, '0') + ':' + mins, period: '' };
    }
    const h12 = h24 % 12 || 12;
    const isPm = h24 >= 12;
    return { hm: h12 + ':' + mins, period: isAr() ? (isPm ? 'م' : 'ص') : (isPm ? 'PM' : 'AM') };
  }
  function fmtTimeText(date) {
    const p = fmtTimeParts(date);
    return p.period ? p.hm + ' ' + p.period : p.hm;
  }
  function updateClockNow() {
    const el = document.getElementById('tvClock');
    if (!el) return;
    const p = fmtTimeParts(new Date());
    el.innerHTML = p.period
      ? '<span>' + p.hm + '</span><small>' + p.period + '</small>'
      : '<span>' + p.hm + '</span>';
  }

  /* ---- Appearance Engines (Theme, Accent, Nav Style, UI Size, Language) ---- */
  function resolveTheme(pref) {
    if (['black', 'night', 'glass', 'day'].includes(pref)) return pref;
    try { return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'day' : 'black'; }
    catch (_) { return 'black'; }
  }
  function applyTheme(pref) {
    const mode = pref || readPref(K_THEME, 'black');
    writePref(K_THEME, mode);
    const eff = resolveTheme(mode);
    document.documentElement.setAttribute('data-theme', eff);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = eff === 'day' ? '#eef2f7' : eff === 'black' ? '#000000' : '#0a101d';
    const btn = document.getElementById('tvQuickTheme');
    if (btn) {
      btn.innerHTML = eff === 'day'
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    }
  }
  function applyAccent(pref) {
    const a = pref || readPref(K_ACCENT, 'teal');
    writePref(K_ACCENT, a);
    document.documentElement.setAttribute('data-accent', a);
  }
  function applyNavStyle(pref) {
    const n = pref || readPref(K_NAV, 'sidebar');
    writePref(K_NAV, n);
    document.documentElement.setAttribute('data-nav-style', n);
  }
  function applyUiSize(pref) {
    const s = pref || readPref(K_SIZE, 'lg');
    writePref(K_SIZE, s);
    document.documentElement.setAttribute('data-ui-size', s);
  }
  function applyClockFmt(pref) {
    const f = pref === '24' ? '24' : '12';
    writePref(K_CLOCK, f);
    updateClockNow();
  }
  function applyLanguage(pref, rerender) {
    const mode = pref || readPref(K_LANG, 'ar');
    writePref(K_LANG, mode);
    const loc = (mode === 'ar' || mode === 'en') ? mode : (String(navigator.language || 'ar').toLowerCase().indexOf('en') === 0 ? 'en' : 'ar');
    if (global.TvproI18n && global.TvproI18n.setLocale) global.TvproI18n.setLocale(loc);
    document.documentElement.lang = loc;
    document.documentElement.dir = loc === 'ar' ? 'rtl' : 'ltr';
    const lbtn = document.getElementById('tvQuickLang');
    if (lbtn) lbtn.textContent = loc === 'ar' ? 'EN' : 'عربي';
    applyNavLabels();
    syncAccountBadge();
    updateClockNow();
    if (rerender) navigate(currentView);
  }
  function getHomeConfig() {
    const def = { hero: true, continue: true, live: true, movies: true, series: true, anime: true };
    try { return { ...def, ...JSON.parse(localStorage.getItem(K_HOME) || '{}') }; } catch (_) { return def; }
  }
  function saveHomeConfig(cfg) { writePref(K_HOME, JSON.stringify(cfg)); }

  function detectQuality(name) {
    const s = String(name || '');
    if (/\b(4K|UHD|2160p)\b/i.test(s)) return '4K';
    if (/\b(HEVC|H\.?265)\b/i.test(s)) return 'HEVC';
    if (/\b(FHD|1080p)\b/i.test(s)) return 'FHD';
    if (/\b(HD|720p)\b/i.test(s)) return 'HD';
    return '';
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = String(sec % 60).padStart(2, '0');
    return h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
  }

  /* ---- Direct-First Image Loader ---- */
  const imgQueue = [];
  let imgActive = 0;
  const ticketCache = new Map();
  function drainImg() {
    while (imgActive < 6 && imgQueue.length) {
      const job = imgQueue.shift();
      imgActive++;
      Promise.resolve().then(job).catch(() => {}).finally(() => { imgActive--; drainImg(); });
    }
  }
  function artworkTicket(raw) {
    if (isPackaged()) return Promise.resolve(null);
    const gw = global.TvproGateway;
    if (!gw || !gw.hasAccess()) return Promise.resolve(null);
    const hit = ticketCache.get(raw);
    if (hit && hit.until > Date.now()) return hit.job;
    const job = gw.ticket(raw, 'auto').catch(() => null);
    if (ticketCache.size >= 400) ticketCache.delete(ticketCache.keys().next().value);
    ticketCache.set(raw, { job, until: Date.now() + 5 * 60 * 1000 });
    return job;
  }
  function loadImage(img, rawUrl, onFail, onLoad) {
    if (!rawUrl) { if (onFail) onFail(); return; }
    let src;
    try { src = new URL(rawUrl, location.href); if (!/^https?:$/.test(src.protocol) || src.username || src.password) throw new Error(); }
    catch (_) { if (onFail) onFail(); return; }
    img.referrerPolicy = 'no-referrer';
    const trySrc = (url) => new Promise((resolve) => {
      let done = false;
      const finish = (ok) => { if (done) return; done = true; clearTimeout(t); img.removeEventListener('load', onL); img.removeEventListener('error', onE); if (!ok) img.removeAttribute('src'); resolve(ok); };
      const onL = () => finish(img.naturalWidth > 0);
      const onE = () => finish(false);
      img.addEventListener('load', onL); img.addEventListener('error', onE);
      const t = setTimeout(onE, 9000);
      img.src = url;
      if (img.complete && img.naturalWidth > 0) onL();
    });
    imgQueue.push(async () => {
      if (!img.isConnected) return;
      if ((isPackaged() || src.protocol === 'https:' || src.origin === location.origin) && await trySrc(src.href)) { if (onLoad) onLoad(); return; }
      if (!img.isConnected) return;
      const proxied = await artworkTicket(src.href);
      if (proxied && img.isConnected && await trySrc(proxied)) { if (onLoad) onLoad(); return; }
      if (img.isConnected && onFail) onFail();
    });
    drainImg();
  }
  function paintLogo(container, url, name) {
    container.replaceChildren();
    const fb = document.createElement('span');
    fb.textContent = String(name || '').slice(0, 8);
    container.appendChild(fb);
    if (!url) return;
    const img = document.createElement('img');
    img.alt = ''; img.style.display = 'none';
    container.appendChild(img);
    loadImage(img, url, () => img.remove(), () => { fb.remove(); img.style.display = 'block'; });
  }

  function toast(msg) {
    const el = document.getElementById('tvToast');
    if (!el) return;
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3000);
  }

  function setHints(list) {
    const el = document.getElementById('tvHints');
    if (!el) return;
    el.replaceChildren();
    [...list, ['BACK', tr('رجوع', 'Back')]].forEach(([key, label, dot]) => {
      const span = document.createElement('span'); span.className = 'tv-hint-item';
      if (dot) { span.innerHTML = '<span class="tv-hint-dot tv-hint-dot--' + dot + '"></span><span></span>'; span.lastChild.textContent = label; }
      else { span.innerHTML = '<span class="tv-hint-key"></span><span></span>'; span.firstChild.textContent = key; span.lastChild.textContent = label; }
      el.appendChild(span);
    });
  }

  /* ---- Library & Subscription Sync ---- */
  async function loadLibrary() {
    try {
      const res = await global.TvproStorage.loadActiveLibrary();
      if (res.ok) {
        const playlistId = res.playlist && res.playlist.id;
        const hiddenChannels = playlistId ? await global.TvproStorage.getHiddenChannels(playlistId) : {};
        const cat = global.TvproCatalog.prepare(res);
        library = {
          source: 'real', playlistId, playlistName: res.playlist?.name || 'TV Pro', secret: res.secret,
          ...cat, favorites: res.favorites || {}, history: res.history || {}, hiddenChannels,
        };
        global.TvproCatalog.setContext(library);
        syncAccountBadge();
        initDefaultDualSlots();
        return library;
      }
    } catch (_) {}
    const d = global.TvproDemo;
    library = { source: 'demo', playlistId: null, playlistName: tr('تجريبي', 'Demo'), secret: null, channels: d.channels, movies: d.movies, series: d.series, anime: d.anime, favorites: {}, history: {}, hiddenChannels: {} };
    syncAccountBadge();
    initDefaultDualSlots();
    return library;
  }

  function initDefaultDualSlots() {
    const list = visibleChannels();
    if (!list.length) return;
    if (!dualSlots[0] || !list.some((c) => c.id === dualSlots[0].id)) dualSlots[0] = list[0];
    if (!dualSlots[1] || !list.some((c) => c.id === dualSlots[1].id) || (list.length > 1 && dualSlots[1].id === dualSlots[0].id)) {
      dualSlots[1] = list.find((c) => c.id !== dualSlots[0].id) || list[0];
    }
  }

  function syncAccountBadge() {
    const pill = document.getElementById('tvSourcePill');
    const av = document.getElementById('tvAccountAvatar');
    const lbl = document.getElementById('tvAccountLabel');
    if (!library) return;
    const connected = library.source === 'real';
    if (pill) {
      pill.className = 'tv-source-pill ' + (connected ? 'is-live' : 'is-demo');
      pill.textContent = connected
        ? '● ' + library.playlistName + ' · ' + library.channels.length.toLocaleString() + ' ' + tr('قناة', 'ch')
        : tr('وضع تجريبي — أضف اشتراكك من الإعدادات', 'Demo — Add Subscription in Settings');
    }
    if (av) {
      const ch = String(library.playlistName || 'T').trim().charAt(0).toUpperCase() || 'T';
      av.innerHTML = ch + '<i class="tv-account-dot' + (connected ? ' is-connected' : '') + '"></i>';
    }
    if (lbl) lbl.textContent = connected ? tr('متصل', 'Connected') : tr('إضافة اشتراك', 'Add Source');
  }

  async function refreshActivePlaylist() {
    if (!library || library.source !== 'real' || !library.secret) {
      toast(tr('أضف اشتراكك أولًا من الإعدادات', 'Add a subscription in Settings first'));
      navigate('settings');
      return;
    }
    toast(tr('جارٍ تحديث الاشتراك…', 'Refreshing subscription…'));
    try {
      const sec = library.secret, oldName = library.playlistName, oldId = library.playlistId;
      let imported;
      if (sec.type === 'xtream') imported = await global.TvproPlaylistImport.importXtream(sec);
      else if (sec.type === 'm3u-url' && sec.url) imported = await global.TvproPlaylistImport.importM3UUrl(sec.url);
      else throw new Error('unsupported');
      await global.TvproStorage.createPlaylist({ name: oldName, ...imported });
      if (oldId) { try { await global.TvproStorage.deletePlaylist(oldId); } catch (_) {} }
      await loadLibrary();
      toast(tr('تم تحديث الاشتراك بنجاح ✓', 'Subscription updated ✓'));
      navigate(currentView);
    } catch (_) { toast(tr('تعذّر تحديث الاشتراك', 'Refresh failed')); }
  }

  function visibleChannels() {
    return (library?.channels || []).filter((c) => !library?.hiddenChannels?.[c.id]).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  }
  function isFavorite(item) { return !!(library?.favorites?.[item.kind[0] + ':' + item.id]); }
  async function toggleFavorite(item) {
    if (!library || !item) return;
    if (library.source === 'real' && library.playlistId) {
      library.favorites = await global.TvproStorage.toggleFavorite(library.playlistId, item.kind, item.id, library.favorites);
    } else {
      const k = item.kind[0] + ':' + item.id;
      const next = { ...library.favorites };
      if (next[k]) delete next[k]; else next[k] = { key: k, kind: item.kind, addedAt: Date.now() };
      library.favorites = next;
    }
    toast(isFavorite(item) ? tr('تمت الإضافة إلى المفضلة ★', 'Added to Favorites ★') : tr('تمت الإزالة من المفضلة', 'Removed from Favorites'));
  }
  async function toggleHidden(ch) {
    if (!library || !ch) return;
    if (library.source === 'real' && library.playlistId) {
      library.hiddenChannels = await global.TvproStorage.toggleHiddenChannel(library.playlistId, ch.id, library.hiddenChannels);
    } else {
      const next = { ...library.hiddenChannels };
      if (next[ch.id]) delete next[ch.id]; else next[ch.id] = true;
      library.hiddenChannels = next;
    }
    toast(library.hiddenChannels[ch.id] ? tr('تم إخفاء القناة', 'Channel hidden') : tr('تم إظهار القناة', 'Channel restored'));
  }
  function resolveItem(kind, id) {
    if (!library) return null;
    const pool = kind === 'channel' ? library.channels : (kind === 'series' || kind === 'anime') ? [...library.series, ...(library.anime || [])] : library.movies;
    return (pool || []).find((x) => x.id === id) || null;
  }
  function stopLivePreview() { if (livePreviewSession) { try { livePreviewSession.destroy(); } catch (_) {} livePreviewSession = null; } }

  /* ---- Card Builder (Explicit dimensions — zero Tizen collapse!) ---- */
  function buildCard(item, opts) {
    const o = opts || {};
    const isCh = o.channel || item.kind === 'channel';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-focusable', 'true');
    btn.setAttribute('data-focus-key', item.kind + ':' + item.id);

    if (o.wide) {
      btn.className = 'tv-card tv-card--wide';
      const media = document.createElement('div'); media.className = 'tv-card__media';
      const fb = document.createElement('span'); fb.className = 'tv-card__fallback'; fb.textContent = item.name;
      media.appendChild(fb);
      const art = item.backdrop || item.logo;
      if (art) {
        const img = document.createElement('img'); img.alt = ''; img.style.display = 'none';
        media.appendChild(img);
        loadImage(img, art, () => img.remove(), () => { fb.remove(); img.style.display = 'block'; });
      }
      const ov = document.createElement('div'); ov.className = 'tv-card__overlay';
      ov.innerHTML = '<strong dir="auto"></strong><small></small>';
      ov.firstChild.textContent = item.name;
      ov.lastChild.textContent = o.timeLabel || (item.genre || item.group || '');
      media.appendChild(ov);
      if (o.progress > 0) {
        const p = document.createElement('div'); p.className = 'tv-card__progress';
        const f = document.createElement('span'); f.style.width = Math.min(100, Math.round(o.progress * 100)) + '%';
        p.appendChild(f); media.appendChild(p);
      }
      btn.appendChild(media);
    } else if (isCh) {
      btn.className = 'tv-card tv-card--channel';
      const qual = detectQuality(item.name);
      const fav = isFavorite(item);
      btn.innerHTML =
        '<div class="tv-ch-card-top">' +
        (qual ? '<span class="tv-quality-pill" aria-label="' + tr('وسم جودة المصدر: ', 'Source quality tag: ') + qual + '">' + tr('وسم ', 'Tag ') + qual + '</span>' : (item.number != null ? '<span class="tv-quality-pill">#' + item.number + '</span>' : '<span></span>')) +
        '<span class="tv-ch-card-star' + (fav ? ' is-fav' : '') + '">' + (fav ? '★' : '☆') + '</span>' +
        '</div>' +
        '<div class="tv-ch-logo-frame"></div>' +
        '<div class="tv-card__title" dir="auto"></div>' +
        '<div class="tv-card__sub"></div>';
      paintLogo(btn.querySelector('.tv-ch-logo-frame'), item.logo, item.name);
      btn.querySelector('.tv-card__title').textContent = item.name;
      btn.querySelector('.tv-card__sub').textContent = tr('مباشر', 'Live') + (item.genre || item.group ? ' · ' + (item.genre || item.group) : '');
    } else {
      btn.className = 'tv-card';
      const media = document.createElement('div'); media.className = 'tv-card__media';
      const fb = document.createElement('span'); fb.className = 'tv-card__fallback'; fb.textContent = item.name;
      media.appendChild(fb);
      if (item.logo) {
        const img = document.createElement('img'); img.alt = ''; img.style.display = 'none';
        media.appendChild(img);
        loadImage(img, item.logo, () => img.remove(), () => { fb.remove(); img.style.display = 'block'; });
      }
      if (Number(item.rating) > 0) { const b = document.createElement('span'); b.className = 'tv-card__badge'; b.textContent = '★ ' + item.rating; media.appendChild(b); }
      if (isFavorite(item)) { const f = document.createElement('span'); f.className = 'tv-card__badge tv-card__badge--fav'; f.textContent = '♥'; media.appendChild(f); }
      const title = document.createElement('div'); title.className = 'tv-card__title'; title.dir = 'auto'; title.textContent = item.name;
      const sub = document.createElement('div'); sub.className = 'tv-card__sub'; sub.textContent = [item.year, item.genre || item.group].filter(Boolean).join(' · ');
      btn.append(media, title, sub);
    }

    btn.addEventListener('tv:focus', () => { if (o.onFocus) o.onFocus(item); });
    btn.addEventListener('click', () => { if (o.onClick) o.onClick(item); else openItem(item); });
    return btn;
  }

  function openItem(item) {
    if (!item) return;
    stopLivePreview();
    if (item.kind === 'channel') { global.TvPlayer.openSingle(item, library); return; }
    openDetail(item);
  }

  /* ---- Cinematic Detail Overlay ---- */
  async function openDetail(item) {
    const overlay = document.getElementById('tvDetailOverlay');
    if (!overlay) return;
    const prevFocus = global.TvSpatial.getCurrent();
    const isSeries = item.kind === 'series' || item.kind === 'anime';
    const isXtream = library.source === 'real' && library.secret?.type === 'xtream';
    let detail = { plot: item.plot, genre: item.genre || item.group, duration: item.duration, backdrop: item.backdrop || item.logo, year: item.year, poster: item.logo };
    let seasons = Array.isArray(item.seasons) ? item.seasons : [];
    const hKey = global.TvproStorage ? global.TvproStorage.favoriteKey(item.kind, item.id) : (item.kind[0] + ':' + item.id);
    const watch = () => library.history?.[hKey] || {};

    overlay.replaceChildren();
    const card = document.createElement('div'); card.className = 'tv-detail-card';
    const top = document.createElement('div'); top.className = 'tv-detail-top';
    const poster = document.createElement('div'); poster.className = 'tv-detail-poster';
    paintLogo(poster, detail.poster, item.name);

    const copy = document.createElement('div');
    const title = document.createElement('h2'); title.className = 'tv-detail-title'; title.dir = 'auto'; title.textContent = item.name;
    const meta = document.createElement('div'); meta.className = 'tv-filter-row';
    const plot = document.createElement('p'); plot.className = 'tv-detail-plot'; plot.dir = 'auto';
    const actions = document.createElement('div'); actions.className = 'tv-detail-actions';

    const playBtn = document.createElement('button'); playBtn.type = 'button'; playBtn.className = 'tv-btn tv-btn--primary'; playBtn.setAttribute('data-focusable', 'true');
    const canResume = !isSeries && Number(watch().position) > 5 && Number(watch().duration) - Number(watch().position) > 15;
    playBtn.textContent = canResume ? '▶ ' + tr('متابعة المشاهدة', 'Resume') : '▶ ' + tr('شاهد الآن', 'Watch Now');
    playBtn.addEventListener('click', () => { if (!isSeries) global.TvPlayer.openSingle(item, library); });

    const favBtn = document.createElement('button'); favBtn.type = 'button'; favBtn.className = 'tv-btn'; favBtn.setAttribute('data-focusable', 'true');
    const syncFav = () => { const on = isFavorite(item); favBtn.textContent = (on ? '♥ ' : '♡ ') + (on ? tr('في المفضلة', 'Favorited') : tr('أضف للمفضلة', 'Favorite')); };
    syncFav();
    favBtn.addEventListener('click', async () => { await toggleFavorite(item); syncFav(); });

    const backBtn = document.createElement('button'); backBtn.type = 'button'; backBtn.className = 'tv-btn'; backBtn.setAttribute('data-focusable', 'true');
    backBtn.textContent = tr('رجوع', 'Back');
    backBtn.addEventListener('click', close);

    actions.append(playBtn, favBtn, backBtn);
    copy.append(title, meta, plot, actions);
    top.append(poster, copy);
    card.appendChild(top);
    const epSection = document.createElement('div');
    if (isSeries) card.appendChild(epSection);
    overlay.appendChild(card);
    overlay.hidden = false;

    function paintMeta() {
      meta.replaceChildren();
      [Number(item.rating) > 0 ? '★ ' + item.rating : null, detail.year, detail.genre, detail.duration ? Math.round(detail.duration / 60) + ' ' + tr('دقيقة', 'min') : null].filter(Boolean).forEach((v) => {
        const s = document.createElement('span'); s.className = 'tv-chip'; s.textContent = v; meta.appendChild(s);
      });
      plot.textContent = detail.plot || tr('لا يوجد وصف متاح من المصدر.', 'No synopsis available.');
    }
    paintMeta();

    function close() {
      overlay.hidden = true; overlay.replaceChildren(); unsub();
      if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus); else global.TvSpatial.ensureFocus();
    }
    const unsub = global.TvSpatial.onAction((a) => { if (!document.getElementById('tvPlayerLayer')?.hidden) return false; if (a === 'back') { close(); return true; } return false; });
    global.TvSpatial.focus(playBtn);

    if (isSeries) {
      let sIdx = 0;
      const keyFor = (ep, s) => String(ep.id ?? ep.xt?.id ?? (s.number + ':' + ep.number));
      function playEp(si, ei) {
        const valid = seasons.filter((s) => Array.isArray(s.episodes) && s.episodes.length);
        const s = valid[si], ep = s?.episodes?.[ei];
        if (!s || !ep) return;
        const nextFn = ei + 1 < s.episodes.length ? () => playEp(si, ei + 1) : si + 1 < valid.length ? () => playEp(si + 1, 0) : null;
        global.TvPlayer.openSingle({ ...item, name: item.name + ' — ' + tr('موسم ', 'S') + s.number + ' · ' + tr('حلقة ', 'E') + ep.number, episodeId: keyFor(ep, s), xt: ep.xt, url: ep.url }, library, { nextEpisode: nextFn });
      }
      function renderEps() {
        epSection.replaceChildren();
        const valid = seasons.filter((s) => Array.isArray(s.episodes) && s.episodes.length);
        if (!valid.length) { epSection.innerHTML = '<div class="tv-empty"><strong>' + tr('لا توجد حلقات متاحة', 'No episodes available') + '</strong></div>'; return; }
        const rec = watch().episodeId;
        if (rec) { const f = valid.findIndex((s) => s.episodes.some((e) => keyFor(e, s) === String(rec))); if (f >= 0) sIdx = f; }
        const sBar = document.createElement('div'); sBar.className = 'tv-filter-row';
        valid.forEach((s, i) => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (i === sIdx ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
          b.textContent = tr('الموسم ', 'Season ') + s.number + ' (' + s.episodes.length + ')';
          b.addEventListener('click', () => { sIdx = i; renderEps(); const first = epSection.querySelector('.tv-ep-card'); if (first) global.TvSpatial.focus(first); });
          sBar.appendChild(b);
        });
        const grid = document.createElement('div'); grid.className = 'tv-episodes-grid';
        const curS = valid[sIdx] || valid[0];
        curS.episodes.forEach((ep, ei) => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-ep-card'; b.setAttribute('data-focusable', 'true');
          const h = watch().episodes?.[keyFor(ep, curS)];
          const pct = h && h.duration > 0 ? Math.min(100, Math.round((h.position / h.duration) * 100)) : 0;
          b.innerHTML = '<span class="tv-ep-num">' + (ep.number || ei + 1) + '</span><span class="tv-ep-copy"><div class="tv-ep-title" dir="auto"></div><div class="tv-ep-meta"></div>' + (pct > 0 ? '<div class="tv-ep-bar"><span style="width:' + pct + '%"></span></div>' : '') + '</span>';
          b.querySelector('.tv-ep-title').textContent = ep.title || (tr('الحلقة ', 'Episode ') + (ep.number || ei + 1));
          b.querySelector('.tv-ep-meta').textContent = ep.duration ? Math.round(ep.duration / 60) + ' ' + tr('دقيقة', 'min') : tr('تشغيل', 'Play');
          b.addEventListener('click', () => playEp(sIdx, ei));
          grid.appendChild(b);
        });
        epSection.append(sBar, grid);
        const startEi = Math.max(0, curS.episodes.findIndex((e) => keyFor(e, curS) === String(rec)));
        playBtn.textContent = rec ? '▶ ' + tr('متابعة المشاهدة', 'Continue') : '▶ ' + tr('شاهد الحلقة 1', 'Watch Ep 1');
        playBtn.onclick = () => playEp(sIdx, startEi);
      }
      if (seasons.some((s) => s.episodes?.length)) renderEps();
      else if (isXtream) {
        epSection.innerHTML = '<div class="tv-empty"><span class="tv-spinner"></span><span>' + tr('جارٍ تحميل الحلقات…', 'Loading episodes…') + '</span></div>';
        try {
          const sid = item.xtSeriesId ?? item.xt?.id ?? (/^s:\d+$/.test(String(item.id)) ? String(item.id).slice(2) : null);
          if (sid) { seasons = await global.TvproXtream.getSeriesInfo(library.secret, sid); if (!overlay.hidden) renderEps(); }
        } catch (_) { if (!overlay.hidden) epSection.innerHTML = '<div class="tv-empty"><strong>' + tr('تعذّر جلب الحلقات', 'Could not load episodes') + '</strong></div>'; }
      }
    }

    try {
      const mRef = global.TvproCatalog?.streamRef(item, library.xtream);
      if (item.kind === 'movie' && mRef?.kind === 'movie' && library.xtream) {
        const d = await global.TvproXtream.getVodInfo(library.xtream, mRef.id);
        detail = { ...detail, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined && v !== '')) };
        if (!overlay.hidden) { paintMeta(); if (d.poster) paintLogo(poster, d.poster, item.name); }
      }
      if (global.TvproTmdb && await global.TvproTmdb.isConfigured() && (!detail.plot || !detail.poster)) {
        const ex = await global.TvproTmdb.enrich(item.kind, item.name, detail.year);
        if (ex && !overlay.hidden) {
          if (!detail.plot && ex.plot) detail.plot = ex.plot;
          if (!detail.year && ex.year) detail.year = ex.year;
          if (!detail.poster && ex.poster) { detail.poster = ex.poster; paintLogo(poster, ex.poster, item.name); }
          paintMeta();
        }
      }
    } catch (_) {}
  }

  /* ========================================================================
     VIEW 1: HOME (RaM TV Full-Bleed Hero + Continue Watching + Rails)
     ======================================================================== */
  function renderHome(root) {
    setHints([['▲▼◀▶', tr('تنقل', 'Navigate')], ['OK', tr('تشغيل / فتح', 'Play / Open')], ['', tr('قناتين معًا', 'Dual View'), 'yellow']]);
    const cfg = getHomeConfig();
    const latest = (arr) => (arr || []).slice().sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
    const channels = visibleChannels(), movies = latest(library.movies), series = latest(library.series), anime = latest(library.anime);
    const heroSeed = movies.find((m) => m.backdrop || m.logo) || series.find((s) => s.backdrop || s.logo) || movies[0] || channels[0];

    let updateHero = () => {};
    if (cfg.hero && heroSeed) {
      const hero = document.createElement('section'); hero.className = 'tv-hero';
      hero.innerHTML =
        '<div class="tv-hero__bg" id="tvHeroBg"></div>' +
        '<div class="tv-hero__content">' +
        '  <h2 class="tv-hero__title" id="tvHeroTitle" dir="auto"></h2>' +
        '  <p class="tv-hero__plot" id="tvHeroPlot" dir="auto"></p>' +
        '  <div class="tv-hero__meta" id="tvHeroMeta"></div>' +
        '  <div class="tv-hero__actions">' +
        '    <button type="button" class="tv-btn tv-btn--primary" id="tvHeroPlay" data-focusable="true">▶ ' + tr('شاهد الآن', 'Watch Now') + '</button>' +
        '    <button type="button" class="tv-btn" id="tvHeroMore" data-focusable="true">' + tr('التفاصيل', 'Details') + '</button>' +
        '    <button type="button" class="tv-btn" id="tvHeroDual" data-focusable="true">⊞ ' + tr('قناتين معًا', 'Dual 2×') + '</button>' +
        '  </div>' +
        '</div>';
      root.appendChild(hero);

      let heroItem = heroSeed;
      updateHero = (item) => {
        if (!item) return;
        heroItem = item;
        hero.querySelector('#tvHeroTitle').textContent = item.name;
        hero.querySelector('#tvHeroPlot').textContent = item.plot || (item.kind === 'channel'
          ? tr('بث مباشر فوري بدقة عالية مع إمكانية تشغيل قناتين معًا.', 'Instant live broadcast with Dual-Screen 2× support.')
          : tr('استمتع بالمشاهدة السينمائية السلسة على شاشتك الكبيرة.', 'Smooth cinema playback on your big screen.'));
        hero.querySelector('#tvHeroMeta').textContent = [item.year, item.genre || item.group, Number(item.rating) > 0 ? '★ ' + item.rating : null].filter(Boolean).join('  ·  ');
        const bg = hero.querySelector('#tvHeroBg');
        const bgUrl = item.backdrop || item.logo;
        if (bgUrl && (isPackaged() ? /^https?:\/\//i.test(bgUrl) : /^https:\/\//i.test(bgUrl))) {
          bg.style.backgroundImage = 'url("' + bgUrl.replace(/"/g, '%22') + '")';
          bg.style.opacity = '0.52';
        } else { bg.style.opacity = '0'; }
      };
      hero.querySelector('#tvHeroPlay').addEventListener('click', () => {
        if (!heroItem) return;
        if (heroItem.kind === 'movie' || heroItem.kind === 'channel') global.TvPlayer.openSingle(heroItem, library);
        else openDetail(heroItem);
      });
      hero.querySelector('#tvHeroMore').addEventListener('click', () => openItem(heroItem));
      hero.querySelector('#tvHeroDual').addEventListener('click', () => navigate('dual'));
      updateHero(heroSeed);
    }

    if (cfg.continue) {
      const hist = Object.values(library.history || {})
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((h) => ({ item: resolveItem(h.kind, h.itemId), progress: h.duration > 0 ? h.position / h.duration : 0, timeLabel: h.duration > 0 ? fmtDur(h.position) + ' / ' + fmtDur(h.duration) : '' }))
        .filter((x) => x.item).slice(0, 12);
      if (hist.length) {
        const sec = document.createElement('section'); sec.className = 'tv-section';
        sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title">' + tr('متابعة المشاهدة', 'Continue Watching') + '</h3></div><div class="tv-rail-row"></div>';
        const row = sec.querySelector('.tv-rail-row');
        hist.forEach(({ item, progress, timeLabel }) => row.appendChild(buildCard(item, { wide: true, progress, timeLabel, onFocus: updateHero })));
        root.appendChild(sec);
      }
    }

    function addRail(titleText, items, opts) {
      if (!items || !items.length) return;
      const sec = document.createElement('section'); sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title"></h3><span class="tv-section__count"></span></div><div class="tv-rail-row"></div>';
      sec.querySelector('.tv-section__title').textContent = titleText;
      sec.querySelector('.tv-section__count').textContent = items.length + ' ' + tr('عنصر', 'items');
      const row = sec.querySelector('.tv-rail-row');
      items.forEach((it) => row.appendChild(buildCard(it, { ...opts, onFocus: updateHero })));
      root.appendChild(sec);
    }

    const favCh = Object.values(library.favorites || {}).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).map((f) => resolveItem(f.kind, f.key.slice(2))).filter((x) => x && x.kind === 'channel');
    addRail(tr('القنوات المفضلة', 'Favorite Channels'), favCh.slice(0, 14), { channel: true });
    if (cfg.live) addRail(tr('مباشر الآن', 'Live Channels'), channels.slice(0, 16), { channel: true });
    if (cfg.movies) addRail(tr('أفلام أضيفت حديثًا', 'Recently Added Movies'), movies.slice(0, 16));
    if (cfg.series) addRail(tr('مسلسلات أضيفت حديثًا', 'Recently Added Series'), series.slice(0, 16));
    if (cfg.anime) addRail(tr('الأنمي', 'Anime'), anime.slice(0, 14));
  }

  /* ========================================================================
     VIEW 2: LIVE TV (Grid + 3-Column TiviMate Mode)
     ======================================================================== */
  function renderLive(root) {
    setHints([['▲▼◀▶', tr('التصنيفات والقنوات', 'Categories & Channels')], ['OK', tr('تشغيل', 'Play')], ['0-9', tr('رقم القناة', 'Channel #')], ['', tr('قناتين معًا', 'Dual 2×'), 'yellow']]);
    const allCh = visibleChannels();
    const hiddenList = (library.channels || []).filter((c) => library.hiddenChannels?.[c.id]);
    const catMap = new Map();
    allCh.forEach((c) => { const g = c.genre || c.group || tr('عام', 'General'); if (!catMap.has(g)) catMap.set(g, []); catMap.get(g).push(c); });
    const categories = [...catMap.keys()].sort((a, b) => a.localeCompare(b));

    let activeCat = '__ALL__', sortMode = 'default', mode = readPref(K_VIEW, 'grid'), selectedCh = allCh[0] || null, pTok = 0;

    const head = document.createElement('div'); head.className = 'tv-page-head';
    head.innerHTML = '<h1 class="tv-page-title">' + tr('القنوات المباشرة', 'Channels') + '</h1><div class="tv-filter-row" id="tvLiveTools" style="margin:0"></div>';
    const bodyHost = document.createElement('div');
    root.append(head, bodyHost);

    function currentList() {
      let arr = activeCat === '__FAV__' ? allCh.filter((c) => isFavorite(c)) : activeCat === '__HIDDEN__' ? hiddenList.slice() : activeCat === '__ALL__' ? allCh.slice() : (catMap.get(activeCat) || []).slice();
      if (sortMode === 'az') arr.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      return arr;
    }

    function drawTools() {
      const box = head.querySelector('#tvLiveTools'); box.replaceChildren();
      const mk = (l, act, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (act ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.textContent = l; b.addEventListener('click', fn); box.appendChild(b); };
      mk(tr('الكل', 'All') + ' (' + allCh.length.toLocaleString() + ')', activeCat === '__ALL__', () => { activeCat = '__ALL__'; drawTools(); drawBody(); });
      mk('★ ' + tr('المفضلة', 'Favorites'), activeCat === '__FAV__', () => { activeCat = '__FAV__'; drawTools(); drawBody(); });
      mk(mode === 'grid' ? '☰ ' + tr('عرض قائمة + معاينة', 'List + Preview') : '⊞ ' + tr('عرض شبكة', 'Grid View'), false, () => { mode = mode === 'grid' ? 'list' : 'grid'; writePref(K_VIEW, mode); stopLivePreview(); drawTools(); drawBody(); });
      mk('⊞ ' + tr('قناتين معًا', 'Dual 2×'), false, () => navigate('dual'));
    }

    function drawBody() {
      stopLivePreview();
      bodyHost.replaceChildren();
      if (mode === 'grid') {
        const catRow = document.createElement('div'); catRow.className = 'tv-filter-row';
        categories.slice(0, 18).forEach((g) => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (activeCat === g ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
          b.textContent = g + ' (' + catMap.get(g).length + ')';
          b.addEventListener('click', () => { activeCat = g; drawTools(); drawBody(); });
          catRow.appendChild(b);
        });
        const gridEl = document.createElement('div'); gridEl.className = 'tv-grid tv-grid--channels';
        const items = currentList();
        let rendered = 0;
        const append = (n) => { const end = Math.min(rendered + n, items.length); for (; rendered < end; rendered++) gridEl.appendChild(buildCard(items[rendered], { channel: true })); };
        if (!items.length) gridEl.innerHTML = '<div class="tv-empty" style="grid-column:1/-1"><strong>' + tr('لا توجد قنوات', 'No channels') + '</strong></div>';
        else {
          append(60);
          if (rendered < items.length) {
            const more = document.createElement('button'); more.type = 'button'; more.className = 'tv-btn'; more.style.gridColumn = '1/-1'; more.style.justifySelf = 'center'; more.setAttribute('data-focusable', 'true');
            more.textContent = tr('عرض المزيد', 'Load more') + ' (' + (items.length - rendered).toLocaleString() + ')';
            more.addEventListener('click', () => { more.remove(); append(60); if (rendered < items.length) gridEl.appendChild(more); });
            gridEl.appendChild(more);
          }
        }
        bodyHost.append(catRow, gridEl);
        return;
      }

      // 3-Column TiviMate Pro List + Preview
      const wrap = document.createElement('div'); wrap.className = 'tv-live-layout';
      const catPanel = document.createElement('div'); catPanel.className = 'tv-panel';
      catPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('التصنيفات', 'Categories') + '</h2><span>' + categories.length + '</span></div><div class="tv-panel__list" id="tvLC"></div>';
      const chPanel = document.createElement('div'); chPanel.className = 'tv-panel';
      chPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('القنوات', 'Channels') + '</h2><span id="tvLCnt">0</span></div><div class="tv-panel__list" id="tvLCh"></div>';
      const prevPanel = document.createElement('div'); prevPanel.className = 'tv-panel tv-live-preview';
      prevPanel.innerHTML =
        '<div class="tv-preview-box"><video id="tvMiniVideo" playsinline autoplay muted></video><div class="tv-preview-placeholder" id="tvMiniPh"><div class="tv-preview-logo" id="tvMiniLogo"></div><strong id="tvMiniHint"></strong></div><span class="tv-preview-status"><i></i><span id="tvMiniState">' + tr('جاهز', 'Ready') + '</span></span></div>' +
        '<div><h3 class="tv-preview-title" id="tvPTitle" dir="auto">—</h3><div class="tv-preview-meta" id="tvPMeta"></div></div>' +
        '<div class="tv-preview-actions"><button type="button" class="tv-btn tv-btn--primary" id="tvPPlay" data-focusable="true">▶ ' + tr('ملء الشاشة', 'Fullscreen') + '</button><button type="button" class="tv-btn" id="tvPDual" data-focusable="true">⊞ ' + tr('مع قناة ثانية', 'Dual 2×') + '</button><button type="button" class="tv-btn" id="tvPFav" data-focusable="true">☆ ' + tr('المفضلة', 'Favorite') + '</button><button type="button" class="tv-btn" id="tvPHide" data-focusable="true">' + tr('إخفاء', 'Hide') + '</button></div>' +
        '<div class="tv-preview-epg"><h3>' + tr('دليل البرامج', 'EPG Guide') + '</h3><div id="tvPEpg"></div></div>';
      wrap.append(catPanel, chPanel, prevPanel);
      bodyHost.appendChild(wrap);

      const catListEl = catPanel.querySelector('#tvLC'), chListEl = chPanel.querySelector('#tvLCh');
      [{ key: '__ALL__', label: tr('الكل', 'All'), count: allCh.length }, { key: '__FAV__', label: '★ ' + tr('المفضلة', 'Favorites'), count: allCh.filter((c) => isFavorite(c)).length }, ...categories.map((g) => ({ key: g, label: g, count: catMap.get(g).length }))].forEach((r) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-cat-row' + (activeCat === r.key ? ' is-selected' : ''); b.setAttribute('data-focusable', 'true');
        b.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span><span>' + r.count + '</span>'; b.firstChild.textContent = r.label;
        b.addEventListener('click', () => { activeCat = r.key; drawTools(); drawBody(); });
        catListEl.appendChild(b);
      });

      async function selectCh(ch, openNow) {
        if (!ch) return;
        if (openNow) { stopLivePreview(); global.TvPlayer.openSingle(ch, library); return; }
        selectedCh = ch;
        prevPanel.querySelector('#tvPTitle').textContent = (ch.number != null ? '#' + ch.number + ' · ' : '') + ch.name;
        prevPanel.querySelector('#tvPMeta').textContent = ch.genre || ch.group || tr('بث مباشر', 'Live');
        prevPanel.querySelector('#tvPFav').textContent = isFavorite(ch) ? '★ ' + tr('في المفضلة', 'Favorited') : '☆ ' + tr('المفضلة', 'Favorite');
        paintLogo(prevPanel.querySelector('#tvMiniLogo'), ch.logo, ch.name);
        prevPanel.querySelector('#tvMiniPh').hidden = false;
        prevPanel.querySelector('#tvMiniHint').textContent = tr('اضغط OK للتشغيل', 'Press OK to Play');
        stopLivePreview();
        const tok = ++pTok;
        if (localStorage.getItem(K_PREVIEW) !== '0' && library.source === 'real') {
          const raw = ch.url || (library.secret?.type === 'xtream' && ch.xt ? global.TvproCatalog.streamUrl(library.xtream, ch.xt, ch.xt.ext) : null);
          if (raw) {
            try {
              const routes = await global.TvproGateway.routesFor(raw, global.TvproStream.classify(raw, true) === 'hls' ? 'hls' : 'auto');
              if (tok !== pTok || currentView !== 'live') return;
              livePreviewSession = global.TvproStream.create({ video: prevPanel.querySelector('#tvMiniVideo'), raw, live: true, routes, onState: (s) => { if (tok === pTok && s.phase === 'playing') { prevPanel.querySelector('#tvMiniPh').hidden = true; prevPanel.querySelector('#tvMiniState').textContent = tr('بث مباشر', 'LIVE'); } } });
              livePreviewSession.start();
            } catch (_) {}
          }
        }
        const epgEl = prevPanel.querySelector('#tvPEpg');
        const ref = global.TvproCatalog?.streamRef(ch, library.xtream);
        if (library.xtream && ref?.id) {
          epgEl.textContent = tr('جارٍ التحميل…', 'Loading…');
          try {
            const list = await global.TvproXtream.getShortEpg(library.xtream, ref.id, 3);
            if (tok !== pTok) return;
            epgEl.replaceChildren();
            if (!list.length) epgEl.textContent = tr('لا توجد بيانات برامج', 'No EPG');
            else list.slice(0, 3).forEach((p) => { const r = document.createElement('div'); r.className = 'tv-epg-item'; r.innerHTML = '<time></time><span></span>'; r.firstChild.textContent = p.start_timestamp ? fmtTimeText(p.start_timestamp * 1000) : ''; r.lastChild.textContent = global.TvproXtream.b64(p.title); epgEl.appendChild(r); });
          } catch (_) { if (tok === pTok) epgEl.textContent = tr('غير متاح', 'Unavailable'); }
        } else { epgEl.textContent = tr('متاح مع اشتراكات Xtream', 'Available with Xtream'); }
      }

      const items = currentList();
      chPanel.querySelector('#tvLCnt').textContent = String(items.length);
      items.slice(0, 80).forEach((ch) => {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'tv-ch-row' + (selectedCh && selectedCh.id === ch.id ? ' is-selected' : ''); row.setAttribute('data-focusable', 'true');
        row.setAttribute('data-focus-key', 'channel:' + ch.id);
        row.innerHTML = '<span class="tv-ch-row__num">' + (ch.number != null ? '#' + ch.number : '') + '</span><span class="tv-ch-row__logo"></span><span class="tv-ch-row__info"><div class="tv-ch-row__name" dir="auto"></div><div class="tv-ch-row__epg"></div></span>' + (isFavorite(ch) ? '<span class="tv-ch-row__heart">★</span>' : '');
        row.querySelector('.tv-ch-row__name').textContent = ch.name; row.querySelector('.tv-ch-row__epg').textContent = ch.genre || ch.group || '';
        paintLogo(row.querySelector('.tv-ch-row__logo'), ch.logo, ch.name);
        row.addEventListener('tv:focus', () => { if (!selectedCh || selectedCh.id !== ch.id) { chListEl.querySelectorAll('.tv-ch-row.is-selected').forEach((x) => x.classList.remove('is-selected')); row.classList.add('is-selected'); selectCh(ch, false); } });
        row.addEventListener('click', () => selectCh(ch, true));
        chListEl.appendChild(row);
      });
      prevPanel.querySelector('#tvPPlay').addEventListener('click', () => { if (selectedCh) { stopLivePreview(); global.TvPlayer.openSingle(selectedCh, library); } });
      prevPanel.querySelector('#tvPDual').addEventListener('click', () => {
        if (!selectedCh) return;
        stopLivePreview(); dualSlots[0] = selectedCh;
        global.TvPlayer.openChannelPicker({ library, title: tr('اختر القناة الثانية', 'Pick 2nd Channel'), activeId: selectedCh.id, onPick: (ch2) => { dualSlots[1] = ch2; global.TvPlayer.openDual(selectedCh, ch2, library, dualLayout); } });
      });
      prevPanel.querySelector('#tvPFav').addEventListener('click', async () => { if (selectedCh) { await toggleFavorite(selectedCh); drawBody(); } });
      prevPanel.querySelector('#tvPHide').addEventListener('click', async () => { if (selectedCh) { await toggleHidden(selectedCh); navigate('live'); } });
      if (selectedCh) selectCh(selectedCh, false);
    }

    drawTools(); drawBody();
  }

  /* ========================================================================
     VIEW 3: MOVIES / SERIES (RaM TV Big 5-Column Poster Wall — camera-photo-7.jpg!)
     ======================================================================== */
  function renderVodCatalog(root, kind) {
    setHints([['▲▼◀▶', tr('تصفح الملصقات', 'Browse Posters')], ['OK', tr('التفاصيل والتشغيل', 'Details & Play')]]);
    const list = kind === 'movies' ? library.movies : kind === 'series' ? [...library.series, ...(library.anime || [])] : library.anime;
    const catMap = new Map();
    list.forEach((it) => { const g = it.genre || it.group || tr('أخرى', 'Other'); if (!catMap.has(g)) catMap.set(g, []); catMap.get(g).push(it); });
    const categories = [...catMap.keys()].sort((a, b) => a.localeCompare(b));
    let activeCat = '__ALL__', sortMode = 'newest', favOnly = false;

    const head = document.createElement('div'); head.className = 'tv-page-head';
    head.innerHTML = '<h1 class="tv-page-title">' + (kind === 'movies' ? tr('الأفلام', 'Movies') : tr('المسلسلات والأنمي', 'Series')) + '</h1><div class="tv-filter-row" id="tvVodTools" style="margin:0"></div>';
    const catBar = document.createElement('div'); catBar.className = 'tv-filter-row';
    const gridEl = document.createElement('div'); gridEl.className = 'tv-grid';
    root.append(head, catBar, gridEl);

    function drawTools() {
      const box = head.querySelector('#tvVodTools'); box.replaceChildren();
      const mk = (l, act, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (act ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.textContent = l; b.addEventListener('click', fn); box.appendChild(b); };
      mk(tr('الأحدث', 'Newest'), sortMode === 'newest', () => { sortMode = 'newest'; drawTools(); drawGrid(); });
      mk('A–Z', sortMode === 'az', () => { sortMode = 'az'; drawTools(); drawGrid(); });
      mk('♥ ' + tr('المفضلة', 'Favorites'), favOnly, () => { favOnly = !favOnly; drawTools(); drawGrid(); });
    }
    function drawCats() {
      catBar.replaceChildren();
      [{ k: '__ALL__', l: tr('الكل', 'All') + ' (' + list.length.toLocaleString() + ')' }, ...categories.slice(0, 16).map((g) => ({ k: g, l: g }))].forEach((c) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (activeCat === c.k ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
        b.textContent = c.l;
        b.addEventListener('click', () => { activeCat = c.k; drawCats(); drawGrid(); });
        catBar.appendChild(b);
      });
    }
    function drawGrid() {
      gridEl.replaceChildren();
      let items = activeCat === '__ALL__' ? list.slice() : (catMap.get(activeCat) || []).slice();
      if (favOnly) items = items.filter((i) => isFavorite(i));
      if (sortMode === 'az') items.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      else items.sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
      if (!items.length) { gridEl.innerHTML = '<div class="tv-empty" style="grid-column:1/-1"><strong>' + tr('لا توجد نتائج', 'No items') + '</strong></div>'; return; }
      let rendered = 0;
      const append = (n) => { const end = Math.min(rendered + n, items.length); for (; rendered < end; rendered++) gridEl.appendChild(buildCard(items[rendered])); };
      append(50);
      if (rendered < items.length) {
        const more = document.createElement('button'); more.type = 'button'; more.className = 'tv-btn'; more.style.gridColumn = '1/-1'; more.style.justifySelf = 'center'; more.setAttribute('data-focusable', 'true');
        more.textContent = tr('عرض المزيد', 'Load more') + ' (' + (items.length - rendered).toLocaleString() + ')';
        more.addEventListener('click', () => { more.remove(); append(60); if (rendered < items.length) gridEl.appendChild(more); });
        gridEl.appendChild(more);
      }
    }
    drawTools(); drawCats(); drawGrid();
  }

  /* ========================================================================
     VIEW 4: DUAL-SCREEN MULTIVIEW HUB (Distinct Channel 1 & Channel 2!)
     ======================================================================== */
  function renderDualHub(root) {
    setHints([['▲▼◀▶', tr('اختر القناتين والتخطيط', 'Pick Channels & Layout')], ['OK', tr('تشغيل القناتين معًا', 'Launch Dual View')]]);
    initDefaultDualSlots();
    const channels = visibleChannels();

    const head = document.createElement('div'); head.className = 'tv-page-head';
    head.innerHTML = '<h1 class="tv-page-title">' + tr('تشغيل قناتين معًا (شاشة مقسمة 2×)', 'Dual-Screen Multiview 2×') + '</h1>';
    root.appendChild(head);

    const hub = document.createElement('div'); hub.className = 'tv-dual-hub';
    [0, 1].forEach((slot) => {
      const ch = dualSlots[slot];
      const card = document.createElement('div'); card.className = 'tv-dual-slot-card';
      card.innerHTML =
        '<span class="tv-dual-slot-badge">' + (slot === 0 ? tr('الشاشة الأولى ① (الصوت الرئيسي)', 'Screen 1 ① (Audio)') : tr('الشاشة الثانية ②', 'Screen 2 ②')) + '</span>' +
        '<div class="tv-dual-slot-preview"><div class="tv-dual-slot-logo" data-el="logo"></div><div><div class="tv-dual-slot-name" data-el="name" dir="auto"></div><div class="tv-dual-slot-group" data-el="grp"></div></div></div>' +
        '<button type="button" class="tv-btn" data-focusable="true">' + tr('اختر / غيّر القناة', 'Pick / Change Channel') + '</button>';
      card.querySelector('[data-el="name"]').textContent = ch ? ch.name : tr('لم يتم اختيار قناة', 'No channel');
      card.querySelector('[data-el="grp"]').textContent = ch ? (ch.genre || ch.group || tr('بث مباشر', 'Live')) : '';
      paintLogo(card.querySelector('[data-el="logo"]'), ch?.logo, ch?.name || ('#' + (slot + 1)));
      card.querySelector('button').addEventListener('click', () => {
        global.TvPlayer.openChannelPicker({ library, title: slot === 0 ? tr('اختر القناة الأولى', 'Select Channel 1') : tr('اختر القناة الثانية', 'Select Channel 2'), activeId: dualSlots[slot]?.id, onPick: (p) => { dualSlots[slot] = p; renderView('dual'); } });
      });
      hub.appendChild(card);
    });
    root.appendChild(hub);

    const layouts = document.createElement('div'); layouts.className = 'tv-dual-layouts';
    [
      { id: 'split', cls: 'tv-layout-diagram--split', title: tr('شاشة مقسمة 50 / 50', '50 / 50 Split'), sub: tr('قناتان متساويتان', 'Two equal screens') },
      { id: 'focus', cls: 'tv-layout-diagram--focus', title: tr('رئيسية + جانبية 70 / 30', '70 / 30 Focus'), sub: tr('رئيسية كبيرة + جانبية', 'Primary + companion') },
      { id: 'pip', cls: 'tv-layout-diagram--pip', title: tr('صورة داخل صورة (PiP)', 'Picture-in-Picture'), sub: tr('ملء الشاشة + زاوية عائمة', 'Fullscreen + corner') },
    ].forEach((l) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-layout-option' + (dualLayout === l.id ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
      b.innerHTML = '<div class="tv-layout-diagram ' + l.cls + '"><i></i><i></i></div><div><div style="font-size:1.1rem;font-weight:800">' + l.title + '</div><small style="color:var(--tv-muted);font-size:0.9rem">' + l.sub + '</small></div>';
      b.addEventListener('click', () => { dualLayout = l.id; renderView('dual'); });
      layouts.appendChild(b);
    });
    root.appendChild(layouts);

    const bar = document.createElement('div'); bar.style.display = 'flex'; bar.style.gap = '1rem'; bar.style.marginBottom = '1.8rem';
    const go = document.createElement('button'); go.type = 'button'; go.className = 'tv-btn tv-btn--primary'; go.setAttribute('data-focusable', 'true');
    go.textContent = '▶ ' + tr('تشغيل القناتين الآن معًا', 'Launch Both Channels');
    go.addEventListener('click', () => {
      const a = dualSlots[0] || channels[0], b = dualSlots[1] || channels[1] || channels[0];
      if (!a) { toast(tr('لا توجد قنوات', 'No channels')); return; }
      global.TvPlayer.openDual(a, b, library, dualLayout);
    });
    const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'tv-btn'; sw.setAttribute('data-focusable', 'true');
    sw.textContent = '⇄ ' + tr('تبديل القناتين', 'Swap');
    sw.addEventListener('click', () => { dualSlots = [dualSlots[1], dualSlots[0]]; renderView('dual'); });
    bar.append(go, sw);
    root.appendChild(bar);

    if (channels.length) {
      const sec = document.createElement('section'); sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title">' + tr('اختر بسرعة للشاشة الثانية', 'Quick Pick for Screen 2') + '</h3></div><div class="tv-rail-row"></div>';
      const row = sec.querySelector('.tv-rail-row');
      channels.slice(0, 14).forEach((ch) => row.appendChild(buildCard(ch, { channel: true, onClick: () => { dualSlots[1] = ch; global.TvPlayer.openDual(dualSlots[0] || channels[0], ch, library, dualLayout); } })));
      root.appendChild(sec);
    }
  }

  /* ========================================================================
     VIEW 5: FAVORITES & HISTORY (مكتبتي / المفضلة)
     ======================================================================== */
  function renderMyLibrary(root) {
    setHints([['▲▼◀▶', tr('تنقل', 'Navigate')], ['OK', tr('تشغيل', 'Play')]]);
    const head = document.createElement('div'); head.className = 'tv-page-head';
    head.innerHTML = '<h1 class="tv-page-title">' + tr('المفضلة ومكتبتي', 'Favorites') + '</h1><div class="tv-filter-row" id="tvFavTabs" style="margin:0"></div>';
    root.appendChild(head);
    const tabs = head.querySelector('#tvFavTabs');
    [['favorites', '♥ ' + tr('المفضلة', 'Favorites')], ['history', '↺ ' + tr('آخر المشاهدات', 'History')]].forEach(([id, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (myLibTab === id ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
      b.textContent = lbl; b.addEventListener('click', () => { myLibTab = id; renderView('mylibrary'); }); tabs.appendChild(b);
    });

    if (myLibTab === 'history') {
      const hist = Object.values(library.history || {}).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map((h) => ({ item: resolveItem(h.kind, h.itemId), progress: h.duration > 0 ? h.position / h.duration : 0 })).filter((x) => x.item);
      if (!hist.length) { const e = document.createElement('div'); e.className = 'tv-empty'; e.innerHTML = '<strong>' + tr('لا توجد مشاهدات سابقة', 'No Watch History') + '</strong>'; root.appendChild(e); return; }
      const g = document.createElement('div'); g.className = 'tv-grid';
      hist.forEach(({ item, progress }) => g.appendChild(buildCard(item, { progress })));
      root.appendChild(g);
      return;
    }

    const favItems = Object.values(library.favorites || {}).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).map((f) => resolveItem(f.kind, f.key.slice(2))).filter(Boolean);
    if (!favItems.length) {
      const e = document.createElement('div'); e.className = 'tv-empty';
      e.innerHTML = '<strong>' + tr('المفضلة فارغة حاليًا', 'No Favorites Yet') + '</strong>';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-btn tv-btn--primary'; b.setAttribute('data-focusable', 'true'); b.textContent = tr('تصفح القنوات', 'Browse Channels'); b.addEventListener('click', () => navigate('live'));
      e.appendChild(b); root.appendChild(e); return;
    }
    const addG = (t, l, isCh) => {
      if (!l.length) return;
      const s = document.createElement('section'); s.className = 'tv-section';
      s.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title">' + t + ' (' + l.length + ')</h3></div><div class="tv-grid' + (isCh ? ' tv-grid--channels' : '') + '"></div>';
      const g = s.querySelector('.tv-grid'); l.forEach((it) => g.appendChild(buildCard(it, { channel: isCh })));
      root.appendChild(s);
    };
    addG(tr('القنوات المفضلة', 'Favorite Channels'), favItems.filter((i) => i.kind === 'channel'), true);
    addG(tr('الأفلام المفضلة', 'Favorite Movies'), favItems.filter((i) => i.kind === 'movie'), false);
    addG(tr('المسلسلات والأنمي', 'Series & Anime'), favItems.filter((i) => i.kind === 'series' || i.kind === 'anime'), false);
  }

  /* ========================================================================
     VIEW 6: SEARCH WITH BUILT-IN REMOTE KEYBOARD
     ======================================================================== */
  function readRecent() { try { return JSON.parse(localStorage.getItem(K_RECENT) || '[]').slice(0, 6); } catch (_) { return []; } }
  function pushRecent(q) { const c = String(q || '').trim(); if (c.length < 2) return; writePref(K_RECENT, JSON.stringify([c, ...readRecent().filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 6))); }

  function renderSearch(root) {
    setHints([['▲▼◀▶', tr('اختر الحروف بالريموت', 'Pick Letters')], ['OK', tr('كتابة / تشغيل', 'Type / Open')]]);
    let query = '', activeTab = 'all';
    const layout = document.createElement('div'); layout.className = 'tv-search-layout';
    const left = document.createElement('div'); left.className = 'tv-search-left';
    left.innerHTML = '<div class="tv-search-display"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input type="text" id="tvSI" class="tv-search-input" placeholder="' + tr('ابحث في القنوات والأفلام والمسلسلات…', 'Search channels, movies, series…') + '"></div><div id="tvSK"></div><div class="tv-quick-chips" id="tvSC"></div>';
    const right = document.createElement('div'); right.className = 'tv-search-right';
    right.innerHTML = '<div class="tv-search-tabs" id="tvST"></div><div class="tv-search-results" id="tvSR"></div>';
    layout.append(left, right); root.appendChild(layout);

    const inputEl = left.querySelector('#tvSI'), chipsEl = left.querySelector('#tvSC'), tabsEl = right.querySelector('#tvST'), resEl = right.querySelector('#tvSR');
    const kbd = global.TvKeyboard.mount(left.querySelector('#tvSK'), {
      initialMode: isAr() ? 'ar' : 'en', value: '', submitLabel: tr('بحث ▶', 'Go ▶'),
      onChange: (v) => { query = v; inputEl.value = v; run(); },
      onSubmit: (v) => { query = v; pushRecent(v); drawChips(); run(); const f = resEl.querySelector('.tv-card'); if (f) global.TvSpatial.focus(f); },
    });
    inputEl.addEventListener('input', () => { query = inputEl.value; kbd.setValue(query); run(); });

    function drawChips() {
      chipsEl.replaceChildren();
      [...new Set([...readRecent(), 'beIN', 'MBC', 'SSC', '4K', '2025', tr('رياضة', 'Sport')])].slice(0, 8).forEach((w) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip'; b.setAttribute('data-focusable', 'true'); b.textContent = w;
        b.addEventListener('click', () => { query = w; inputEl.value = w; kbd.setValue(w); run(); }); chipsEl.appendChild(b);
      });
    }
    function run() {
      const q = query.trim().toLowerCase();
      const m = (it) => !q || String(it.name || '').toLowerCase().includes(q) || String(it.group || it.genre || '').toLowerCase().includes(q) || String(it.year || '').includes(q) || String(it.number || '') === q;
      const chs = visibleChannels().filter(m), movs = library.movies.filter(m), sers = library.series.filter(m);
      const seen = new Set(), all = [...chs, ...movs, ...sers].filter((x) => { const k = x.kind + ':' + x.id; if (seen.has(k)) return false; seen.add(k); return true; });
      const buckets = { all: all.slice(0, 50), ch: chs, mv: movs, sr: sers };
      tabsEl.replaceChildren();
      [['all', tr('الكل', 'All'), all.length], ['ch', tr('قنوات', 'Live'), chs.length], ['mv', tr('أفلام', 'Movies'), movs.length], ['sr', tr('مسلسلات', 'Series'), sers.length]].forEach(([id, lbl, cnt]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (activeTab === id ? ' is-active' : ''); b.setAttribute('data-focusable', 'true');
        b.textContent = lbl + ' (' + cnt + ')'; b.addEventListener('click', () => { activeTab = id; run(); }); tabsEl.appendChild(b);
      });
      resEl.replaceChildren();
      const list = (buckets[activeTab] || []).slice(0, 50);
      if (!list.length) { resEl.innerHTML = '<div class="tv-empty" style="grid-column:1/-1"><strong>' + tr('لا توجد نتائج', 'No results') + '</strong></div>'; return; }
      list.forEach((it) => resEl.appendChild(buildCard(it, { channel: it.kind === 'channel', onClick: () => { if (query.trim()) pushRecent(query); openItem(it); } })));
    }
    drawChips(); run();
  }

  /* ========================================================================
     VIEW 7: TV GUIDE (EPG)
     ======================================================================== */
  function renderGuide(root) {
    setHints([['▲▼◀▶', tr('تصفح دليل البرامج', 'Browse Guide')], ['OK', tr('تشغيل', 'Play')]]);
    const channels = visibleChannels();
    const cats = [...new Set(channels.map((c) => c.genre || c.group || '').filter(Boolean))].sort();
    let activeCat = '';
    const wrap = document.createElement('div'); wrap.className = 'tv-guide-layout';
    const cp = document.createElement('div'); cp.className = 'tv-panel'; cp.innerHTML = '<div class="tv-panel__head"><h2>' + tr('التصنيفات', 'Categories') + '</h2></div><div class="tv-panel__list" id="tvGC"></div>';
    const rp = document.createElement('div'); rp.className = 'tv-panel'; rp.innerHTML = '<div class="tv-panel__head"><h2>' + tr('البرامج الآن والتالي', 'Now & Next') + '</h2><span id="tvGN"></span></div><div class="tv-panel__list" id="tvGR"></div>';
    wrap.append(cp, rp); root.appendChild(wrap);
    const catEl = cp.querySelector('#tvGC'), listEl = rp.querySelector('#tvGR');
    function drawCats() {
      catEl.replaceChildren();
      [['', tr('الكل', 'All')], ...cats.map((c) => [c, c])].forEach(([v, l]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-cat-row' + (activeCat === v ? ' is-selected' : ''); b.setAttribute('data-focusable', 'true');
        b.textContent = l; b.addEventListener('click', () => { activeCat = v; drawCats(); drawRows(); }); catEl.appendChild(b);
      });
    }
    function drawRows() {
      listEl.replaceChildren();
      const filtered = activeCat ? channels.filter((c) => (c.genre || c.group || '') === activeCat) : channels;
      rp.querySelector('#tvGN').textContent = filtered.length + ' ' + tr('قناة', 'ch');
      filtered.slice(0, 40).forEach((ch) => {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'tv-guide-row'; row.setAttribute('data-focusable', 'true');
        row.innerHTML = '<div style="display:flex;align-items:center;gap:0.8rem;min-width:0"><span class="tv-ch-row__logo"></span><div style="min-width:0"><div class="tv-ch-row__name" dir="auto"></div><div class="tv-ch-row__epg"></div></div></div><div class="tv-guide-programs" data-el="p"><div class="tv-guide-prog"><strong>' + tr('بث مباشر متاح الآن', 'Live broadcast available') + '</strong><small>LIVE</small></div></div>';
        row.querySelector('.tv-ch-row__name').textContent = (ch.number != null ? '#' + ch.number + ' ' : '') + ch.name;
        row.querySelector('.tv-ch-row__epg').textContent = ch.genre || ch.group || '';
        paintLogo(row.querySelector('.tv-ch-row__logo'), ch.logo, ch.name);
        row.addEventListener('click', () => global.TvPlayer.openSingle(ch, library));
        listEl.appendChild(row);
        const ref = global.TvproCatalog?.streamRef(ch, library.xtream);
        if (library.xtream && ref?.id) {
          global.TvproXtream.getShortEpg(library.xtream, ref.id, 2).then((epg) => {
            if (!row.isConnected || !epg.length) return;
            const host = row.querySelector('[data-el="p"]'); host.replaceChildren();
            epg.slice(0, 2).forEach((p) => { const c = document.createElement('div'); c.className = 'tv-guide-prog'; c.innerHTML = '<strong></strong><small></small>'; c.firstChild.textContent = global.TvproXtream.b64(p.title); c.lastChild.textContent = p.start_timestamp ? fmtTimeText(p.start_timestamp * 1000) : ''; host.appendChild(c); });
          }).catch(() => {});
        }
      });
    }
    drawCats(); drawRows();
  }

  /* ========================================================================
     ADD SOURCE BY CODE / QR FROM PHONE (Zero Remote Typing!)
     ======================================================================== */
  async function importSourcePayload(src) {
    if (!src || typeof src !== 'object') throw new Error('missing');
    const name = String(src.name || '').trim() || 'TV Pro';
    let imp;
    if (src.type === 'm3u' || src.m3uUrl) {
      let u = String(src.m3uUrl || '').trim();
      if (!u) throw new Error('missing');
      if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
      imp = await global.TvproPlaylistImport.importM3UUrl(u);
    } else {
      const server = String(src.server || '').trim();
      const username = String(src.username || '').trim();
      const password = String(src.password || '').trim();
      if (!server || !username || !password) throw new Error('missing');
      imp = await global.TvproPlaylistImport.importXtream({ type: 'xtream', server, username, password });
    }
    const created = await global.TvproStorage.createPlaylist({ name, ...imp });
    await loadLibrary();
    return created;
  }

  function renderQrSvg(url) {
    if (typeof global.qrcode !== 'function') return '';
    try {
      const qr = global.qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      return qr.createSvgTag({ scalable: true, margin: 2 });
    } catch (_) {
      return '';
    }
  }

  function openPairModal() {
    const modal = document.getElementById('tvPairModal');
    if (!modal || !global.TvproLink) return;
    const prevFocus = global.TvSpatial.getCurrent();
    let listener = null;
    let importing = false;

    modal.replaceChildren();
    const box = document.createElement('div');
    box.className = 'tv-pair-box';
    box.innerHTML =
      '<div class="tv-pair-qr" id="tvPairQr"></div>' +
      '<div class="tv-pair-copy">' +
        '<h2>' + tr('إضافة الاشتراك بالكود من الجوال', 'Add Source by Code from Phone') + '</h2>' +
        '<ol class="tv-pair-steps">' +
          '<li>' + tr('امسح رمز QR بكاميرا الجوال، أو افتح الرابط التالي من متصفح الجوال:', 'Scan the QR code with your phone, or open this link:') + '</li>' +
          '<li><span class="tv-pair-url">tv-pro.app/link.html</span></li>' +
          '<li>' + tr('أدخل الكود الظاهر أدناه مع بيانات Xtream أو رابط M3U واضغط <b>إرسال</b>.', 'Enter the code below with your Xtream or M3U details and tap <b>Send</b>.') + '</li>' +
        '</ol>' +
        '<div class="tv-pair-code" id="tvPairCode">-----</div>' +
        '<div class="tv-pair-status" id="tvPairStatus"><span class="tv-pair-dot"></span><span>' + tr('بانتظار الإرسال من الجوال…', 'Waiting for phone…') + '</span></div>' +
        '<div class="tv-pair-actions">' +
          '<button type="button" class="tv-btn tv-btn--primary" id="tvPairNew" data-focusable="true">↻ ' + tr('كود جديد', 'New Code') + '</button>' +
          '<button type="button" class="tv-btn" id="tvPairClose" data-focusable="true">' + tr('إغلاق', 'Close') + '</button>' +
        '</div>' +
      '</div>';
    modal.appendChild(box);
    modal.hidden = false;

    const qrEl = box.querySelector('#tvPairQr');
    const codeEl = box.querySelector('#tvPairCode');
    const statusEl = box.querySelector('#tvPairStatus');

    function setStatus(text, cls) {
      statusEl.className = 'tv-pair-status' + (cls ? ' ' + cls : '');
      statusEl.innerHTML = cls ? '<span></span>' : '<span class="tv-pair-dot"></span><span></span>';
      statusEl.lastChild.textContent = text;
    }

    function close() {
      if (listener) { listener.stop(); listener = null; }
      modal.hidden = true;
      modal.replaceChildren();
      unsub();
      if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus, { scroll: false });
      else global.TvSpatial.ensureFocus();
    }

    function startSession() {
      if (listener) { listener.stop(); listener = null; }
      importing = false;
      const code = global.TvproLink.newCode();
      const url = global.TvproLink.linkUrl(code);
      codeEl.textContent = global.TvproLink.prettyCode(code);
      qrEl.innerHTML = renderQrSvg(url);
      setStatus(tr('بانتظار الإرسال من الجوال…', 'Waiting for phone…'), '');
      listener = global.TvproLink.listen(code, async (src) => {
        if (importing) return;
        importing = true;
        setStatus(tr('تم استلام الاشتراك! جارٍ الاستيراد والتفعيل…', 'Received! Importing & activating…'), '');
        try {
          const created = await importSourcePayload(src);
          setStatus(
            tr('✓ تم التفعيل بنجاح: ', '✓ Activated: ') +
              (created.playlist.counts?.channels || 0) + ' ' + tr('قناة', 'ch') + ' · ' +
              (created.playlist.counts?.movies || 0) + ' ' + tr('فيلم', 'movies'),
            'is-ok'
          );
          toast(tr('تم إضافة وتفعيل الاشتراك بنجاح ✓', 'Subscription added & activated ✓'));
          setTimeout(() => { close(); navigate('home'); }, 1100);
        } catch (err) {
          importing = false;
          setStatus(tr('وصل الاشتراك لكن تعذّر الاستيراد — تحقق من الرابط وأعد الإرسال.', 'Received, but import failed — check URL and resend.'), 'is-err');
        }
      });
    }

    box.querySelector('#tvPairNew').addEventListener('click', startSession);
    box.querySelector('#tvPairClose').addEventListener('click', close);
    const unsub = global.TvSpatial.onAction((a) => {
      if (a === 'back') { close(); return true; }
      return false;
    });

    startSession();
    global.TvSpatial.focus(box.querySelector('#tvPairClose'), { scroll: false });
  }

  /* ========================================================================
     VIEW 8: SETTINGS — RaM TV Spacious Stacked Cards + Phone Pairing Code
     ======================================================================== */
  async function renderSettings(root) {
    setHints([['▲▼◀▶', tr('تنقل في الإعدادات', 'Navigate Settings')], ['OK', tr('اختيار / تعديل', 'Select / Edit')]]);
    const formState = { type: 'xtream', name: '', server: '', username: '', password: '', m3uUrl: '' };
    const stack = document.createElement('div'); stack.className = 'tv-settings-stack';
    root.appendChild(stack);

    function makeCard(title) {
      const c = document.createElement('section'); c.className = 'tv-settings-card';
      const h = document.createElement('h2'); h.textContent = title;
      const pills = document.createElement('div'); pills.className = 'tv-settings-pills';
      c.append(h, pills); stack.appendChild(c);
      return { card: c, pills };
    }

    // 1. Sources & Subscriptions FIRST — with 1-click Phone Pairing Code / QR!
    const subCard = document.createElement('section'); subCard.className = 'tv-settings-card';
    stack.appendChild(subCard);
    async function drawSubCard(refocusKey) {
      subCard.replaceChildren();
      const h = document.createElement('h2'); h.textContent = tr('المصادر والاشتراكات (كود الجوال · Xtream · M3U)', 'Sources & Subscriptions (Phone Code · Xtream · M3U)');
      subCard.appendChild(h);

      // Prominent Phone Pairing Code CTA (zero remote typing!)
      const pairBtn = document.createElement('button');
      pairBtn.type = 'button';
      pairBtn.className = 'tv-pair-cta';
      pairBtn.setAttribute('data-focusable', 'true');
      pairBtn.setAttribute('data-setting-key', 'pair:open');
      pairBtn.innerHTML =
        '<span class="tv-pair-cta__icon">📱</span>' +
        '<span><strong>' + tr('إضافة الاشتراك بالكود أو QR من الجوال (الأسرع والأسهل)', 'Add Subscription by Code or QR from Phone (Fastest)') + '</strong>' +
        '<small>' + tr('بدون كتابة بالريموت — اعرض كود على الشاشة وأرسل اشتراكك من جوالك فورًا', 'No remote typing — show a code on TV and send your source from your phone') + '</small></span>';
      pairBtn.addEventListener('click', openPairModal);
      subCard.appendChild(pairBtn);

      const pls = await global.TvproStorage.listPlaylists();
      if (pls.length) {
        pls.forEach((pl) => {
          const r = document.createElement('div'); r.className = 'tv-playlist-item';
          const info = document.createElement('div');
          info.innerHTML = '<strong style="font-size:1.1rem"></strong><div style="font-size:0.9rem;color:var(--tv-muted)"></div>';
          info.firstChild.textContent = pl.name + (pl.active ? ' · ' + tr('نشط ●', 'Active ●') : '');
          info.lastChild.textContent = (pl.type || '').toUpperCase() + ' · ' + (pl.counts?.channels || 0) + ' ' + tr('قناة', 'ch') + ' · ' + (pl.counts?.movies || 0) + ' ' + tr('فيلم', 'movies') + ' · ' + (pl.counts?.series || 0) + ' ' + tr('مسلسل', 'series');
          const acts = document.createElement('div'); acts.style.display = 'flex'; acts.style.gap = '0.6rem';
          if (!pl.active) {
            const sw = document.createElement('button'); sw.type = 'button'; sw.className = 'tv-chip is-active'; sw.setAttribute('data-focusable', 'true'); sw.textContent = tr('تفعيل', 'Activate');
            sw.addEventListener('click', async () => { await global.TvproStorage.setActivePlaylist(pl.id); await loadLibrary(); renderView('settings', { focusKey: 'pair:open' }); });
            acts.appendChild(sw);
          }
          const del = document.createElement('button'); del.type = 'button'; del.className = 'tv-chip'; del.style.color = 'var(--tv-live)'; del.setAttribute('data-focusable', 'true'); del.textContent = tr('حذف', 'Delete');
          del.addEventListener('click', async () => { await global.TvproStorage.deletePlaylist(pl.id); await loadLibrary(); renderView('settings', { focusKey: 'pair:open' }); });
          acts.appendChild(del);
          r.append(info, acts); subCard.appendChild(r);
        });
      }

      const orRow = document.createElement('div');
      orRow.className = 'tv-settings-or';
      orRow.textContent = tr('أو أدخل البيانات يدويًا من الشاشة:', 'Or enter credentials manually on TV:');
      subCard.appendChild(orRow);

      const modeRow = document.createElement('div'); modeRow.className = 'tv-settings-pills';
      [['xtream', 'Xtream Codes'], ['m3u', tr('رابط M3U', 'M3U URL')]].forEach(([val, lbl]) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (formState.type === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'submode:' + val);
        b.textContent = lbl; b.addEventListener('click', () => { formState.type = val; drawSubCard('submode:' + val); }); modeRow.appendChild(b);
      });
      if (pls.length) {
        const ref = document.createElement('button'); ref.type = 'button'; ref.className = 'tv-chip'; ref.setAttribute('data-focusable', 'true');
        ref.textContent = '↻ ' + tr('تحديث الاشتراك النشط', 'Refresh Active'); ref.addEventListener('click', refreshActivePlaylist); modeRow.appendChild(ref);
      }
      subCard.appendChild(modeRow);

      const fg = document.createElement('div'); fg.className = 'tv-field-grid';
      const addF = (label, key, ph, opts) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-field-btn'; b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'field:' + key);
        const val = formState[key];
        b.innerHTML = '<small></small><strong dir="' + (opts?.dir || 'auto') + '"></strong>';
        b.firstChild.textContent = label;
        b.lastChild.textContent = val ? (opts?.secret ? '•'.repeat(Math.min(18, val.length)) : val) : ph;
        if (!val) b.lastChild.style.color = 'var(--tv-faint)';
        b.addEventListener('click', () => {
          global.TvKeyboard.openModal({ title: label, value: formState[key], placeholder: ph, dir: opts?.dir || 'auto', urlHelpers: !!opts?.urlHelpers, initialMode: opts?.dir === 'ltr' ? 'en' : isAr() ? 'ar' : 'en', onSubmit: (v) => { formState[key] = v.trim(); drawSubCard('field:' + key); } });
        });
        fg.appendChild(b);
      };
      addF(tr('اسم الاشتراك', 'Name'), 'name', tr('اشتراكي', 'My IPTV'));
      if (formState.type === 'xtream') {
        addF(tr('عنوان الخادم (Server URL)', 'Server URL'), 'server', 'http://panel.example.com:8080', { dir: 'ltr', urlHelpers: true });
        addF(tr('اسم المستخدم (Username)', 'Username'), 'username', 'username', { dir: 'ltr' });
        addF(tr('كلمة المرور (Password)', 'Password'), 'password', '••••••••', { dir: 'ltr', secret: true });
      } else {
        addF(tr('رابط M3U', 'M3U URL'), 'm3uUrl', 'http://example.com/get.php?...', { dir: 'ltr', urlHelpers: true });
      }
      subCard.appendChild(fg);

      const st = document.createElement('div'); st.style.fontSize = '0.95rem'; st.style.color = 'var(--tv-muted)';
      const saveBtn = document.createElement('button'); saveBtn.type = 'button'; saveBtn.className = 'tv-btn tv-btn--primary'; saveBtn.style.alignSelf = 'flex-start'; saveBtn.setAttribute('data-focusable', 'true');
      saveBtn.textContent = tr('حفظ واستيراد الاشتراك', 'Import & Save Subscription');
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true; st.style.color = 'var(--tv-accent-bright)'; st.textContent = tr('جارٍ الاستيراد…', 'Importing…');
        try {
          const created = await importSourcePayload(formState);
          st.textContent = tr('تم الاستيراد بنجاح: ', 'Imported: ') + created.playlist.counts.channels + ' ' + tr('قناة', 'ch') + ' · ' + created.playlist.counts.movies + ' ' + tr('فيلم', 'movies');
          toast(tr('تم تفعيل الاشتراك ✓', 'Subscription activated ✓'));
          setTimeout(() => navigate('home'), 900);
        } catch (err) {
          st.style.color = 'var(--tv-live)';
          st.textContent = err?.message === 'missing' ? tr('أكمل الحقول المطلوبة.', 'Fill required fields.') : tr('تعذّر الاستيراد — تحقق من الرابط والبيانات.', 'Import failed — check URL & credentials.');
        } finally { saveBtn.disabled = false; }
      });
      subCard.append(saveBtn, st);

      if (refocusKey) {
        const target = subCard.querySelector('[data-setting-key="' + refocusKey + '"]');
        if (target) global.TvSpatial.focus(target, { scroll: false });
      }
    }
    await drawSubCard();

    // 2. Theme (5 RaM-style themes!)
    const curTheme = readPref(K_THEME, 'black');
    const tCard = makeCard(tr('المظهر (Theme)', 'Theme'));
    [['night', tr('ليلي', 'Night')], ['black', tr('أسود OLED', 'Black')], ['glass', tr('زجاجي', 'Glass')], ['day', tr('نهاري', 'Day')], ['auto', tr('تلقائي (الجهاز)', 'Auto (device)')]].forEach(([val, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curTheme === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'theme:' + val);
      b.textContent = lbl + (curTheme === val ? ' ✓' : '');
      b.addEventListener('click', () => { applyTheme(val); renderView('settings', { focusKey: 'theme:' + val, preserveScroll: true }); });
      tCard.pills.appendChild(b);
    });

    // 3. Accent Color (8 swatches — TV Pro Teal default!)
    const curAccent = readPref(K_ACCENT, 'teal');
    const aCard = makeCard(tr('اللون المميز (Accent color)', 'Accent color'));
    ACCENTS.forEach((ac) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curAccent === ac.id ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'accent:' + ac.id);
      b.innerHTML = '<span class="tv-swatch" style="background:' + ac.color + '"></span><span>' + (isAr() ? ac.ar : ac.en) + (curAccent === ac.id ? ' ✓' : '') + '</span>';
      b.addEventListener('click', () => { applyAccent(ac.id); renderView('settings', { focusKey: 'accent:' + ac.id, preserveScroll: true }); });
      aCard.pills.appendChild(b);
    });

    // 4. Interface Size (Large default for crisp 10-foot sofa legibility!)
    const curSize = readPref(K_SIZE, 'lg');
    const sCard = makeCard(tr('حجم الواجهة والخط (Interface size)', 'Interface size'));
    [['sm', tr('صغير', 'Small')], ['md', tr('عادي', 'Normal')], ['lg', tr('كبير (موصى به)', 'Large (Recommended)')], ['xl', tr('كبير جدًا', 'Extra large')]].forEach(([val, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curSize === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'size:' + val);
      b.textContent = lbl + (curSize === val ? ' ✓' : '');
      b.addEventListener('click', () => { applyUiSize(val); renderView('settings', { focusKey: 'size:' + val, preserveScroll: true }); });
      sCard.pills.appendChild(b);
    });

    // 5. Clock Format (12-hour default!)
    const curClock = getClockFmt();
    const cCard = makeCard(tr('نظام الوقت (Clock format)', 'Clock format'));
    [['12', tr('12 ساعة (ص / م)', '12-hour (AM / PM)')], ['24', tr('24 ساعة', '24-hour')]].forEach(([val, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curClock === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'clock:' + val);
      b.textContent = lbl + (curClock === val ? ' ✓' : '');
      b.addEventListener('click', () => { applyClockFmt(val); renderView('settings', { focusKey: 'clock:' + val, preserveScroll: true }); });
      cCard.pills.appendChild(b);
    });

    // 6. Navigation Style (Sidebar / Top Bar / Floating Dock!)
    const curNav = readPref(K_NAV, 'sidebar');
    const nCard = makeCard(tr('نمط القوائم (Navigation style)', 'Navigation style'));
    [['sidebar', tr('الشريط الجانبي', 'Sidebar')], ['topbar', tr('الشريط العلوي', 'Top bar')], ['dock', tr('الشريط العائم', 'Floating dock')]].forEach(([val, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curNav === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'nav:' + val);
      b.textContent = lbl + (curNav === val ? ' ✓' : '');
      b.addEventListener('click', () => { applyNavStyle(val); renderView('settings', { focusKey: 'nav:' + val, preserveScroll: true }); });
      nCard.pills.appendChild(b);
    });

    // 7. Language
    const curLang = readPref(K_LANG, 'ar');
    const lCard = makeCard(tr('اللغة (Language)', 'Language'));
    [['ar', 'العربية'], ['en', 'English'], ['system', tr('لغة الجهاز', 'Device language')]].forEach(([val, lbl]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (curLang === val ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', 'lang:' + val);
      b.textContent = lbl + (curLang === val ? ' ✓' : '');
      b.addEventListener('click', () => applyLanguage(val, true));
      lCard.pills.appendChild(b);
    });

    // 8. Player, Home Customization & TMDB
    const pCard = makeCard(tr('المشغّل وتخصيص الرئيسية', 'Player & Home Customization'));
    const hCfg = getHomeConfig();
    const curFit = readPref(K_FIT, 'contain');
    const fits = ['contain', 'cover', 'fill'];
    const fitL = { contain: tr('ملاءمة', 'Fit'), cover: tr('ملء الشاشة', 'Fill'), fill: '16:9' };
    const mkP = (key, lbl, act, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'tv-chip' + (act ? ' is-active' : ''); b.setAttribute('data-focusable', 'true'); b.setAttribute('data-setting-key', key); b.textContent = lbl; b.addEventListener('click', fn); pCard.pills.appendChild(b); };
    mkP('player:fit', tr('أبعاد الصورة: ', 'Aspect: ') + fitL[curFit], false, () => { writePref(K_FIT, fits[(fits.indexOf(curFit) + 1) % fits.length]); renderView('settings', { focusKey: 'player:fit', preserveScroll: true }); });
    const pv = localStorage.getItem(K_PREVIEW) !== '0';
    mkP('player:pv', tr('المعاينة المباشرة: ', 'Live Preview: ') + (pv ? tr('نعم', 'ON') : tr('لا', 'OFF')), pv, () => { writePref(K_PREVIEW, pv ? '0' : '1'); renderView('settings', { focusKey: 'player:pv', preserveScroll: true }); });
    mkP('player:tmdb', tr('مفتاح TMDB', 'TMDB Key'), false, async () => {
      const cur = await global.TvproStorage.getTmdbApiKey();
      global.TvKeyboard.openModal({ title: 'TMDB API Key (v3)', value: cur || '', dir: 'ltr', onSubmit: async (v) => { await global.TvproStorage.setTmdbApiKey(v.trim() || null); toast(tr('تم حفظ مفتاح TMDB', 'TMDB key saved')); } });
    });
    [['hero', tr('البانر', 'Hero')], ['continue', tr('متابعة المشاهدة', 'Continue')], ['live', tr('مباشر الآن', 'Live')], ['movies', tr('الأفلام', 'Movies')], ['series', tr('المسلسلات', 'Series')], ['anime', tr('الأنمي', 'Anime')]].forEach(([k, lbl]) => {
      mkP('home:' + k, (hCfg[k] ? '✓ ' : '○ ') + lbl, !!hCfg[k], () => { hCfg[k] = !hCfg[k]; saveHomeConfig(hCfg); renderView('settings', { focusKey: 'home:' + k, preserveScroll: true }); });
    });

    const ver = document.createElement('div'); ver.style.fontSize = '0.9rem'; ver.style.color = 'var(--tv-faint)'; ver.style.padding = '0.4rem 0.5rem';
    ver.textContent = 'TV Pro Smart TV 3.1.1 · ' + (platform === 'tizen' ? 'Samsung Smart TV (Tizen)' : platform === 'androidtv' ? 'Android TV / Google TV' : 'Smart TV Web');
    stack.appendChild(ver);
  }

  /* ========================================================================
     NAVIGATION, EXIT, DIGITS & BOOTSTRAP
     ======================================================================== */
  function navigate(view, opts) {
    opts = opts || {};
    if (view === 'favorites') view = 'mylibrary';
    if (view === 'library') view = 'movies';
    const focused = global.TvSpatial?.getCurrent();
    const focusKey = focused && (focused.getAttribute('data-focus-key') || focused.id);
    if (focusKey) viewFocusKeys.set(currentView, focusKey);
    if (view !== currentView && !opts.fromHistory) viewHistory.push(currentView);
    stopLivePreview();
    currentView = view;
    document.querySelectorAll('#tvRail .tv-nav-item').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-nav') === view);
    });
    global.TvSpatial.clearMainMemory();
    renderView(view, { focusKey: opts.focusKey || viewFocusKeys.get(view) });
  }

  async function renderView(view, opts) {
    const main = document.getElementById('tvMain');
    if (!main) return;
    const savedScroll = opts && opts.preserveScroll ? main.scrollTop : 0;
    stopLivePreview();
    if (!opts || !opts.preserveScroll) main.scrollTop = 0;
    main.replaceChildren();
    if (view === 'home') renderHome(main);
    else if (view === 'live') renderLive(main);
    else if (view === 'dual') renderDualHub(main);
    else if (view === 'movies' || view === 'series' || view === 'anime') renderVodCatalog(main, view);
    else if (view === 'mylibrary') renderMyLibrary(main);
    else if (view === 'search') renderSearch(main);
    else if (view === 'guide') renderGuide(main);
    else if (view === 'settings') await renderSettings(main);

    if (opts && opts.preserveScroll) main.scrollTop = savedScroll;
    const preferred = opts && opts.focusKey
      ? Array.from(main.querySelectorAll('[data-focus-key], [id], [data-setting-key]')).find((el) =>
        (el.getAttribute('data-focus-key') || el.id || el.getAttribute('data-setting-key')) === opts.focusKey)
      : null;
    const first = preferred || main.querySelector('[data-focusable="true"]');
    if (first) global.TvSpatial.focus(first, { scroll: false });
    else global.TvSpatial.ensureFocus();
  }

  function openExitModal() {
    const modal = document.getElementById('tvExitModal');
    if (!modal || !modal.hidden) return;
    const prevFocus = global.TvSpatial.getCurrent();
    modal.replaceChildren();
    const box = document.createElement('div'); box.className = 'tv-exit-box';
    box.innerHTML = '<h2>' + tr('الخروج من TV Pro؟', 'Exit TV Pro?') + '</h2><p>' + tr('هل تريد إغلاق التطبيق؟', 'Close TV Pro and return to TV home?') + '</p><div class="tv-exit-actions"><button type="button" class="tv-btn tv-btn--primary" id="tvES" data-focusable="true">' + tr('البقاء', 'Stay') + '</button><button type="button" class="tv-btn tv-btn--danger" id="tvEX" data-focusable="true">' + tr('خروج', 'Exit') + '</button></div>';
    modal.appendChild(box); modal.hidden = false;
    const close = () => { modal.hidden = true; modal.replaceChildren(); unsub(); if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus); else global.TvSpatial.ensureFocus(); };
    box.querySelector('#tvES').addEventListener('click', close);
    box.querySelector('#tvEX').addEventListener('click', () => {
      try { if (global.TvProNative?.exitApp) { global.TvProNative.exitApp(); return; } if (typeof tizen !== 'undefined' && tizen.application) { tizen.application.getCurrentApplication().exit(); return; } } catch (_) {}
      if (location.protocol !== 'file:') location.href = '../index.html';
    });
    const unsub = global.TvSpatial.onAction((a) => { if (a === 'back') { close(); return true; } return false; });
    global.TvSpatial.focus(box.querySelector('#tvES'));
  }

  function handleDigit(d) {
    if (!library) return;
    digitBuffer = (digitBuffer + d).slice(-4);
    const osd = document.getElementById('tvDigitOSD');
    if (osd) { osd.textContent = '#' + digitBuffer; osd.hidden = false; }
    clearTimeout(digitTimer);
    digitTimer = setTimeout(() => {
      const num = Number(digitBuffer); digitBuffer = ''; if (osd) osd.hidden = true;
      if (!num) return;
      const found = visibleChannels().find((c) => Number(c.number) === num);
      if (found) { stopLivePreview(); global.TvPlayer.openSingle(found, library); }
      else toast(tr('لا توجد قناة بالرقم #', 'No channel #') + num);
    }, 1100);
  }

  function applyNavLabels() {
    const map = {
      'nav.home': tr('الرئيسية', 'Home'),
      'nav.live': tr('القنوات', 'Channels'),
      'nav.dual': tr('قناتين معًا', 'Dual 2×'),
      'nav.movies': tr('الأفلام', 'Movies'),
      'nav.series': tr('المسلسلات', 'Series'),
      'nav.favorites': tr('المفضلة', 'Favorites'),
      'nav.guide': tr('دليل البرامج', 'TV Guide'),
      'nav.settings': tr('الإعدادات', 'Settings'),
      'top.search': tr('بحث', 'Search'),
    };
    document.querySelectorAll('[data-tv-i18n]').forEach((el) => { const k = el.getAttribute('data-tv-i18n'); if (map[k]) el.textContent = map[k]; });
  }

  function startClock() {
    updateClockNow();
    setInterval(updateClockNow, 15000);
  }

  function detectPlatform() {
    const qp = new URLSearchParams(location.search).get('platform');
    if (qp === 'tizen' || typeof tizen !== 'undefined' || /Tizen/i.test(navigator.userAgent)) {
      platform = 'tizen';
      document.getElementById('tvPlatformBadge').textContent = 'SAMSUNG TV';
      const KEYS = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info', 'Search', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
      try {
        if (typeof tizen !== 'undefined' && tizen.tvinputdevice) {
          if (typeof tizen.tvinputdevice.registerKeyBatch === 'function') tizen.tvinputdevice.registerKeyBatch(KEYS);
          else KEYS.forEach((k) => { try { tizen.tvinputdevice.registerKey(k); } catch (_) {} });
        }
      } catch (_) {}
      document.addEventListener('tizenhwkey', (e) => { if (e.keyName === 'back') global.TvSpatial.dispatchRemoteAction('back'); });
    } else if (qp === 'androidtv' || global.TvProNative) {
      platform = 'androidtv';
      document.getElementById('tvPlatformBadge').textContent = 'ANDROID TV';
    } else {
      platform = 'web';
      document.getElementById('tvPlatformBadge').textContent = 'SMART TV';
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    applyTheme(readPref(K_THEME, 'black'));
    applyAccent(readPref(K_ACCENT, 'teal'));
    applyNavStyle(readPref(K_NAV, 'sidebar'));
    applyUiSize(readPref(K_SIZE, 'lg'));
    applyClockFmt(readPref(K_CLOCK, '12'));
    applyLanguage(readPref(K_LANG, 'ar'), false);
    detectPlatform();
    startClock();

    document.getElementById('tvTopSearchBtn')?.addEventListener('click', () => navigate('search'));
    document.getElementById('tvAccountStatus')?.addEventListener('click', () => {
      if (library && library.source !== 'real') openPairModal();
      else navigate('settings');
    });
    document.getElementById('tvQuickTheme')?.addEventListener('click', () => {
      const eff = resolveTheme(readPref(K_THEME, 'black'));
      const next = eff === 'day' ? 'black' : 'day';
      applyTheme(next);
      toast(next === 'day' ? tr('وضع النهار ☀', 'Day Mode ☀') : tr('وضع الأسود OLED 🌙', 'OLED Black Mode 🌙'));
    });
    document.getElementById('tvQuickLang')?.addEventListener('click', () => applyLanguage(isAr() ? 'en' : 'ar', true));
    document.getElementById('tvQuickRefresh')?.addEventListener('click', refreshActivePlaylist);
    document.querySelectorAll('#tvRail .tv-nav-item').forEach((btn) => btn.addEventListener('click', () => { const n = btn.getAttribute('data-nav'); if (n) navigate(n); }));

    global.TvSpatial.onAction((action) => {
      if (global.TvPlayer.isOpen()) return false;
      if (!document.getElementById('tvDetailOverlay')?.hidden) return false;
      if (!document.getElementById('tvPickerOverlay')?.hidden) return false;
      if (!document.getElementById('tvKeyboardModal')?.hidden) return false;
      if (!document.getElementById('tvPairModal')?.hidden) return false;
      if (!document.getElementById('tvExitModal')?.hidden) return false;
      if (action.startsWith('digit:') && currentView !== 'search' && currentView !== 'settings') { handleDigit(action.slice(6)); return true; }
      if (action === 'search') { navigate('search'); return true; }
      if (action === 'guide') { navigate('guide'); return true; }
      if (action === 'yellow') { navigate('dual'); return true; }
      if (action === 'back') {
        if (viewHistory.length) {
          const previous = viewHistory.pop();
          navigate(previous, { fromHistory: true, focusKey: viewFocusKeys.get(previous) });
          return true;
        }
        if (currentView !== 'home') { navigate('home', { fromHistory: true, focusKey: viewFocusKeys.get('home') }); return true; }
        openExitModal();
        return true;
      }
      return false;
    });

    await loadLibrary();
    navigate(new URLSearchParams(location.search).get('view') || 'home');
  });

  global.TvProTV = {
    navigate, openItem, openDetail, openPairModal, toggleFavorite, paintLogo, toast, applyTheme, applyAccent, applyNavStyle, applyUiSize, applyClockFmt, applyLanguage,
    getLibrary: () => library,
    handleRemoteKey: (a) => global.TvSpatial.dispatchRemoteAction(a),
  };
})(window);
