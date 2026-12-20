/*
 * TV Pro v2 — shell bootstrap: theme, active nav, library loading (real storage with a demo
 * fallback), and the shared player chrome + settings panel used from every page.
 */
(function (global) {
  'use strict';

  const THEME_KEY = 'tvpro-v2:theme';

  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (_e) {}
    document.documentElement.setAttribute('data-theme', saved === 'light' ? 'light' : 'dark');
    const btn = document.getElementById('themeToggle');
    if (btn) btn.addEventListener('click', toggleTheme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = saved === 'light' ? '#f2f6fb' : '#090d16';
  }
  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme')
      || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = next === 'light' ? '#f2f6fb' : '#090d16';
    try { localStorage.setItem(THEME_KEY, next); } catch (_e) {}
  }

  function initLangToggle() {
    const btn = document.getElementById('langToggle');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const next = (global.TvproI18n.currentLocale() === 'ar') ? 'en' : 'ar';
      global.TvproI18n.setLocale(next);
      // setLocale() only re-renders elements tagged [data-i18n]; a lot of this app's text
      // (filter capsules, hero/row headings, search tabs, settings playlist list…) is built
      // dynamically by each page's own script and isn't tagged. Reloading is the simplest way
      // to guarantee every string — tagged or not — comes back in the new language, rather
      // than leaving a half-translated page until the next navigation.
      location.reload();
    });
  }

  function markActiveNav() {
    const file = (location.pathname.split('/').pop() || 'index.html');
    document.querySelectorAll('[data-nav-link]').forEach((el) => {
      const target = el.getAttribute('data-nav-link');
      if (target === file) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }

  // Below 1024px the full nav (`.tvx-nav`) is hidden and only the mobile tab bar
  // (`.tvx-tabbar`, 4 fixed slots: Home/Live/Search/Movies) is shown — which left
  // series.html, anime.html, guide.html and settings.html completely unreachable on
  // phones/tablets: no link to them existed anywhere in the visible UI. Adds a 5th "More"
  // tab (built once here rather than duplicated across every page's tab-bar markup) that
  // opens a small sheet listing those four pages.
  const MORE_PAGES = [
    { file: 'search.html', labelKey: 'nav.search', icon: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>' },
    { file: 'anime.html', labelKey: 'nav.anime', icon: '<path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/>' },
    { file: 'guide.html', labelKey: 'nav.guide', icon: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>' },
    { file: 'settings.html', labelKey: 'nav.settings', icon: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' },
  ];
  function initMoreTab() {
    const tabs = document.querySelector('.tvx-tabbar .tvx-tabs');
    const bar = document.querySelector('.tvx-tabbar');
    if (!tabs || !bar) return;
    const file = (location.pathname.split('/').pop() || 'index.html');
    const strings = global.TvproI18n;
    // Keep the three primary viewing destinations directly accessible.
    const search = tabs.querySelector('[data-nav-link="search.html"]');
    if (search) {
      search.href = 'series.html'; search.setAttribute('data-nav-link', 'series.html');
      search.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 3h8M9 10l6 3-6 3z"/></svg><span data-i18n="nav.series">' + strings.t('nav.series') + '</span>';
      const movies = tabs.querySelector('[data-nav-link="movies.html"]');
      if (movies) tabs.insertBefore(movies, search);
    }
    const header = document.querySelector('.tvx-header-actions');
    if (header && !header.querySelector('.mobile-search')) {
      const searchLink = document.createElement('a');
      searchLink.className = 'icon-btn mobile-search'; searchLink.href = 'search.html';
      searchLink.setAttribute('aria-label', strings.t('nav.search')); searchLink.setAttribute('data-nav-link','search.html');
      searchLink.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>';
      header.prepend(searchLink);
    }
    const sheet = document.createElement('div');
    sheet.className = 'tvx-more-sheet';
    sheet.hidden = true;
    MORE_PAGES.forEach((p) => {
      const a = document.createElement('a');
      a.href = p.file;
      a.setAttribute('data-nav-link', p.file);
      a.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + p.icon + '</svg><span>' + (strings ? strings.t(p.labelKey) : p.labelKey) + '</span>';
      sheet.appendChild(a);
    });
    // Appended to <body>, NOT inside `bar`: the tab bar clips its own content with
    // `overflow: hidden` (so its rounded pill shape clips the tab icons/labels), which would
    // silently clip this sheet to nothing if it were a child positioned above the bar's own
    // box. Positioned in JS (not fixed CSS insets) so it tracks the bar's real on-screen rect
    // exactly, including the safe-area inset the bar's own `bottom` already accounts for.
    document.body.appendChild(sheet);
    function positionSheet() {
      const r = bar.getBoundingClientRect();
      sheet.style.left = r.left + 'px';
      sheet.style.width = r.width + 'px';
      sheet.style.bottom = (window.innerHeight - r.top + 10) + 'px';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'true');
    btn.setAttribute('aria-expanded', 'false');
    const isActive = MORE_PAGES.some((p) => p.file === file);
    if (isActive) btn.setAttribute('aria-current', 'page');
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg><span>' + (strings ? strings.t('nav.more') : 'More') + '</span>';
    function setOpen(open) {
      if (open) positionSheet();
      sheet.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    }
    btn.addEventListener('click', () => setOpen(sheet.hidden));
    document.addEventListener('click', (e) => { if (!sheet.hidden && !bar.contains(e.target) && !sheet.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
    window.addEventListener('resize', () => { if (!sheet.hidden) positionSheet(); });
    tabs.appendChild(btn);
    markActiveNav();
  }

  /** Real library when a playlist is saved on this device, otherwise the bundled demo set
   *  (clearly tagged source:'demo' so callers can show the demo banner honestly). */
  async function getLibrary() {
    try {
      const result = await global.TvproStorage.loadActiveLibrary();
      if (result.ok) {
        const playlistId = result.playlist && result.playlist.id;
        const hiddenChannels = playlistId ? await global.TvproStorage.getHiddenChannels(playlistId) : {};
        return {
          source: 'real',
          playlistId,
          secret: result.secret,
          channels: result.channels,
          movies: result.movies,
          series: result.series,
          anime: [], // the real schema has no separate anime bucket yet; items live inside movies/series groups
          favorites: result.favorites,
          history: result.history,
          hiddenChannels,
        };
      }
    } catch (_e) { /* fall through to demo */ }
    const d = global.TvproDemo;
    return { source: 'demo', playlistId: null, secret: null, channels: d.channels, movies: d.movies, series: d.series, anime: d.anime, favorites: {}, history: {}, hiddenChannels: {} };
  }

  function renderDemoBanner(root, source) {
    if (source !== 'demo') return;
    const banner = document.createElement('div');
    banner.className = 'demo-banner';
    banner.innerHTML = '<span>&#9432;</span><span data-i18n="demo.badge">' + global.TvproI18n.t('demo.badge') + '</span>';
    root.prepend(banner);
  }

  /** Finds an item by (kind, id) across every bucket of a loaded library — used by title.html
   *  and by the favorites/continue-watching rows to turn a stored key back into a real item. */
  function resolveItem(library, kind, id) {
    const pool = kind === 'channel' ? library.channels : kind === 'series' || kind === 'anime' ? [...library.series, ...(library.anime || [])] : library.movies;
    return (pool || []).find((it) => it.id === id) || null;
  }

  /** Card-click routing used everywhere: a channel opens the player directly (linear TV has
   *  no separate detail page, same as the shipped app); anything else goes to the detail page
   *  first, same as tapping a poster in the reference design opens a detail view before playback. */
  function openItem(item, library) {
    if (item.kind === 'channel') { openPlayer(item, library); return; }
    location.href = 'title.html?kind=' + encodeURIComponent(item.kind) + '&id=' + encodeURIComponent(item.id);
  }

  /** Toggles a favorite in memory AND persists it, in the exact real shape, when a real
   *  playlist is active. For demo data (no real playlist to write to) the toggle stays
   *  in-memory only for that page view — it is never written anywhere, and the caller should
   *  disclose that (see title.js). */
  async function toggleFavorite(item, library) {
    const kind = item.kind;
    if (library.source === 'real' && library.playlistId) {
      library.favorites = await global.TvproStorage.toggleFavorite(library.playlistId, kind, item.id, library.favorites);
    } else {
      const key = kind[0] + ':' + item.id;
      const next = { ...library.favorites };
      if (next[key]) delete next[key]; else next[key] = { key, kind, addedAt: Date.now() };
      library.favorites = next;
    }
    return library.favorites;
  }
  function isFavorite(item, library) { return !!(library.favorites && library.favorites[item.kind[0] + ':' + item.id]); }

  /** Hides/unhides one channel from the Live TV grid. Same real-vs-demo split as
   *  toggleFavorite(): persisted for a real playlist, in-memory only (never written anywhere)
   *  for demo data. */
  async function toggleHiddenChannel(item, library) {
    if (library.source === 'real' && library.playlistId) {
      library.hiddenChannels = await global.TvproStorage.toggleHiddenChannel(library.playlistId, item.id, library.hiddenChannels);
    } else {
      const next = { ...library.hiddenChannels };
      if (next[item.id]) delete next[item.id]; else next[item.id] = true;
      library.hiddenChannels = next;
    }
    return library.hiddenChannels;
  }
  function isHiddenChannel(item, library) { return !!(library.hiddenChannels && library.hiddenChannels[item.id]); }

  // ---- Player chrome + settings panel ----
  let playerEls = null;
  function ensurePlayerShell() {
    if (playerEls) return playerEls;
    const shell = document.createElement('div');
    shell.className = 'player-shell';
    shell.innerHTML =
      '<div class="player-topbar">' +
      '  <button type="button" data-action="close" aria-label="Close">&#10005;</button>' +
      '  <button type="button" class="player-chbtn" data-action="prevch" aria-label="Previous channel" style="display:none"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M15 5l-7 7 7 7z"/></svg></button>' +
      '  <h3 data-el="title"></h3>' +
      '  <button type="button" class="player-chbtn" data-action="nextch" aria-label="Next channel" style="display:none"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M9 5l7 7-7 7z"/></svg></button>' +
      '  <button type="button" data-action="pip" aria-label="Picture in Picture"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><rect x="3" y="4" width="18" height="14" rx="1.5"/><rect x="12" y="11" width="7" height="5" rx="1" fill="currentColor"/></svg></button>' +
      '  <button type="button" data-action="fullscreen" aria-label="Fullscreen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/></svg></button>' +
      '  <button type="button" data-action="settings" aria-label="Settings">&#9881;</button>' +
      '</div>' +
      '<video playsinline></video>' +
      '<div class="settings-panel" data-el="panel"></div>';
    document.body.appendChild(shell);
    const video = shell.querySelector('video');
    const panel = shell.querySelector('[data-el="panel"]');
    const titleEl = shell.querySelector('[data-el="title"]');
    const pipBtn = shell.querySelector('[data-action="pip"]');
    const fsBtn = shell.querySelector('[data-action="fullscreen"]');
    const prevChBtn = shell.querySelector('[data-action="prevch"]');
    const nextChBtn = shell.querySelector('[data-action="nextch"]');
    shell.querySelector('[data-action="close"]').addEventListener('click', () => closePlayer());
    shell.querySelector('[data-action="settings"]').addEventListener('click', () => panel.classList.toggle('open'));
    // Only shown when the browser actually supports it (Safari/iOS has pictureInPictureEnabled
    // but needs webkitSetPresentationMode on some versions; both are checked, never assumed).
    if (!(document.pictureInPictureEnabled || (video.webkitSupportsPresentationMode && video.webkitSetPresentationMode))) {
      pipBtn.remove();
    } else {
      pipBtn.addEventListener('click', async () => {
        try {
          if (document.pictureInPictureElement) { await document.exitPictureInPicture(); }
          else if (video.webkitSetPresentationMode) { video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture'); }
          else { await video.requestPictureInPicture(); }
        } catch (_e) { /* user gesture/availability races — no PiP is a no-op, not an error screen */ }
      });
    }
    fsBtn.addEventListener('click', () => {
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else if (shell.requestFullscreen) shell.requestFullscreen();
        else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); // iPhone Safari: only the <video> itself can go fullscreen
      } catch (_e) {}
    });
    playerEls = { shell, video, panel, titleEl, prevChBtn, nextChBtn };
    return playerEls;
  }

  function buildSettingsPanel(panel, item, ctx) {
    const t = global.TvproI18n.t;
    panel.innerHTML = '';
    function section(labelKey, rowsHtml) {
      const h = document.createElement('h4'); h.textContent = t(labelKey); panel.appendChild(h);
      const d = document.createElement('div'); d.innerHTML = rowsHtml; panel.appendChild(d);
    }
    // Quality: only populated once hls.js reports real manifest levels (ctx.levels). Never fabricated.
    if (ctx && ctx.levels && ctx.levels.length) {
      const opts = ['<option value="-1">' + t('player.auto') + '</option>']
        .concat(ctx.levels.map((lv, i) => '<option value="' + i + '">' + (lv.height ? lv.height + 'p' : lv.bitrate + 'bps') + '</option>'));
      section('player.quality', '<div class="settings-option"><span>' + t('player.quality') + '</span><select data-el="quality">' + opts.join('') + '</select></div>');
      panel.querySelector('[data-el="quality"]').addEventListener('change', (e) => { if (ctx.hls) ctx.hls.currentLevel = Number(e.target.value); });
    } else {
      section('player.quality', '<div class="settings-empty">' + t('player.auto') + '</div>');
    }
    // Subtitles / audio tracks: only shown when the source actually exposes them.
    if (ctx && ctx.subtitleTracks && ctx.subtitleTracks.length) {
      const opts = ['<option value="-1">' + t('player.off') + '</option>'].concat(ctx.subtitleTracks.map((tr, i) => '<option value="' + i + '">' + (tr.name || tr.lang || i) + '</option>'));
      section('player.subtitle', '<div class="settings-option"><span>' + t('player.subtitle') + '</span><select data-el="subs">' + opts.join('') + '</select></div>');
      panel.querySelector('[data-el="subs"]').addEventListener('change', (e) => { if (ctx.hls) ctx.hls.subtitleTrack = Number(e.target.value); });
    }
    if (ctx && ctx.audioTracks && ctx.audioTracks.length > 1) {
      const opts = ctx.audioTracks.map((tr, i) => '<option value="' + i + '">' + (tr.name || tr.lang || i) + '</option>');
      section('player.audio', '<div class="settings-option"><span>' + t('player.audio') + '</span><select data-el="audio">' + opts.join('') + '</select></div>');
      panel.querySelector('[data-el="audio"]').addEventListener('change', (e) => { if (ctx.hls) ctx.hls.audioTrack = Number(e.target.value); });
    }
    // Sleep timer: a local UI feature, always real regardless of source.
    section('player.sleep', '<div class="settings-option"><span>' + t('player.sleep') + '</span><select data-el="sleep">' +
      '<option value="0">' + t('player.off') + '</option><option value="15">15m</option><option value="30">30m</option><option value="60">60m</option></select></div>');
    panel.querySelector('[data-el="sleep"]').addEventListener('change', (e) => {
      clearTimeout(global.__tvproSleepTimer);
      const mins = Number(e.target.value);
      if (mins > 0) global.__tvproSleepTimer = setTimeout(() => closePlayer(), mins * 60000);
    });
  }

  /** Only a .m3u8 URL is an HLS playlist. Everything else (Xtream `.ts`, M3U direct links with
   *  no extension, a bare content-type) is the raw, continuous MPEG-TS this project's providers
   *  actually serve — same split diag.html uses when sniffing stream bytes. Live TV never carries
   *  a query string that could hide a different real extension, so this check stays simple. */
  function isHlsUrl(raw) { return /\.m3u8(\?|#|$)/i.test(raw); }

  function destroyEngine(ctx) {
    if (ctx.cancelStallWatch) { ctx.cancelStallWatch(); }
    if (ctx.hls) { try { ctx.hls.destroy(); } catch (_e) {} ctx.hls = null; }
    if (ctx.mpegts) { try { ctx.mpegts.destroy(); } catch (_e) {} ctx.mpegts = null; }
  }

  /** Attaches the right playback engine and walks the gateway fallback chain (TvproGateway.routes)
   *  on a fatal error, instead of hard-coding GATEWAYS[0] with no fallback at all. HLS keeps using
   *  hls.js (or native HLS on Safari); raw MPEG-TS — the format this project's M3U provider actually
   *  sends, and what iPhone/Safari has no native support for at all — goes through mpegts.js, which
   *  since 1.8.x also drives iOS 17.1+'s ManagedMediaSource. */
  const STALL_TIMEOUT_MS = 15000;

  function attachStream(els, item, ctx, raw) {
    const routes = global.TvproGateway.routes(raw);
    const useHls = isHlsUrl(raw), live = item.kind === 'channel';
    const video = els.video;
    let idx = 0, rounds = 0, generation = 0, timer, retryTimer, stopped = false;
    let nativeError = null, switching = false;
    const status = document.createElement('div');
    status.className = 'stream-status'; status.setAttribute('role','status');
    els.shell.appendChild(status);
    function message(t) { status.textContent = t; status.hidden = !t; }
    function clear() { clearTimeout(timer); }
    function arm() { if (stopped || video.paused && video.readyState >= 2) return; if (timer) return; timer = setTimeout(() => { timer = null; if (!video.paused || video.readyState < 2) retry(); }, STALL_TIMEOUT_MS); }
    function ready() { clear(); timer = null; message(''); }
    function cleanupEngine() {
      generation++;
      if (nativeError) video.removeEventListener('error',nativeError);
      nativeError = null;
      if (ctx.hls) { try { ctx.hls.destroy(); } catch(e) {} ctx.hls = null; }
      if (ctx.mpegts) { try { ctx.mpegts.destroy(); } catch(e) {} ctx.mpegts = null; }
      video.pause(); video.removeAttribute('src'); video.load();
    }
    function retry() {
      if (stopped || switching) return;
      switching = true; clear(); timer = null;
      message('Reconnecting… / إعادة الاتصال');
      cleanupEngine();
      retryTimer = setTimeout(() => { switching = false; next(); }, 650);
    }
    function next() {
      if (stopped) return;
      if (idx >= routes.length) {
        if (live && rounds++ < 1 && routes.length) idx = 0;
        else { message('تعذر تشغيل المصدر • أغلق المشغل وحاول مجدداً'); return; }
      }
      const url = routes[idx++], gen = ++generation;
      const failed = () => { if (!stopped && gen === generation) retry(); };
      message('Loading… / جاري التشغيل');
      ctx.levels = []; ctx.audioTracks = []; ctx.subtitleTracks = [];
      try {
        if (useHls && video.canPlayType('application/vnd.apple.mpegurl')) {
          nativeError = failed; video.addEventListener('error', nativeError);
          video.src = url;
        } else if (useHls && global.Hls && global.Hls.isSupported()) {
          const hls = new global.Hls({lowLatencyMode:false,maxBufferLength:30,backBufferLength:20});
          ctx.hls = hls;
          hls.on(global.Hls.Events.MANIFEST_PARSED, () => {
            if (gen !== generation || stopped) return;
            ctx.levels = hls.levels; ctx.audioTracks = hls.audioTracks; ctx.subtitleTracks = hls.subtitleTracks;
            buildSettingsPanel(els.panel,item,ctx); video.play().catch(()=>{});
          });
          hls.on(global.Hls.Events.ERROR, (_,data) => { if(data.fatal) failed(); });
          hls.loadSource(url); hls.attachMedia(video);
        } else if (!useHls && global.mpegts && global.mpegts.isSupported()) {
          const player = global.mpegts.createPlayer({type:'mpegts',isLive:live,url},{enableWorker:true,liveBufferLatencyChasing:false,enableStashBuffer:true});
          ctx.mpegts = player; player.on(global.mpegts.Events.ERROR,failed);
          player.attachMediaElement(video); player.load();
        } else {
          nativeError = failed; video.addEventListener('error',nativeError); video.src = url;
        }
        video.play().catch(()=>{}); arm();
      } catch(e) { failed(); }
    }
    video.addEventListener('waiting',arm);
    video.addEventListener('stalled',arm);
    video.addEventListener('playing',ready);
    video.addEventListener('timeupdate',ready);
    ctx.cancelStallWatch = () => {
      stopped = true; generation++; clear(); clearTimeout(retryTimer);
      if (nativeError) video.removeEventListener('error',nativeError);
      video.removeEventListener('waiting',arm); video.removeEventListener('stalled',arm);
      video.removeEventListener('playing',ready); video.removeEventListener('timeupdate',ready);
      status.remove();
    };
    next();
  }

  function buildStreamUrl(item, secret) {
    // M3U-sourced items carry their own direct URL (same convention as diag.html's
    // channelUrl()) — no credentials to assemble, the URL is already playable as-is.
    if (item.url) return item.url;
    if (!secret || secret.type !== 'xtream' || !item.xt) return null;
    const origin = (() => { try { const t = secret.server.trim(); return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : 'http://' + t).origin; } catch (_e) { return secret.server; } })();
    return origin + '/' + item.xt.kind + '/' + encodeURIComponent(secret.username) + '/' + encodeURIComponent(secret.password) + '/' + item.xt.id + '.' + item.xt.ext;
  }

  /** Previous/next channel controls (TiviMate-style channel surfing): only shown while the
   *  thing currently open is a live channel, cycling through the same number-sorted channel
   *  list the Live TV/EPG pages already use. Re-wired on every openPlayer() call (not once in
   *  ensurePlayerShell) since the "next" item depends on which channel is open now. */
  function wireChannelNav(els, item, library) {
    const list = item.kind === 'channel' && library && library.channels && library.channels.length
      ? library.channels.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0))
      : null;
    const index = list ? list.findIndex((c) => c.id === item.id) : -1;
    if (!list || index === -1 || list.length < 2) {
      els.prevChBtn.style.display = 'none';
      els.nextChBtn.style.display = 'none';
      els.prevChBtn.onclick = null;
      els.nextChBtn.onclick = null;
      return;
    }
    els.prevChBtn.style.display = '';
    els.nextChBtn.style.display = '';
    els.prevChBtn.onclick = () => openPlayer(list[(index - 1 + list.length) % list.length], library);
    els.nextChBtn.onclick = () => openPlayer(list[(index + 1) % list.length], library);
  }

  async function openPlayer(item, library) {
    const els = ensurePlayerShell();
    destroyEngine(els.ctx || {});
    if (els.ctx?.historyCleanup) els.ctx.historyCleanup();
    els.video.pause(); els.video.removeAttribute('src'); els.video.load();
    els.shell.classList.add('open');
    els.titleEl.textContent = item.kind === 'channel' && item.number != null ? '#' + item.number + ' ' + item.name : item.name;
    wireChannelNav(els, item, library);
    const ctx = {};
    buildSettingsPanel(els.panel, item, ctx);
    els.panel.classList.remove('open');

    const raw = buildStreamUrl(item, library && library.secret);
    if (!raw) {
      // Demo item or no decodable source: show chrome without pretending to stream real media.
      els.video.removeAttribute('src');
      return;
    }
    playerEls.ctx = ctx;
    attachStream(els, item, ctx, raw);
    els.video.play().catch(() => {});

    // Continue-watching: only recorded for a REAL playlist, in the exact shape the shipped
    // app itself writes (see storage.js recordHistory / TvproStorage.recordHistory), sampled
    // every 20s of playback rather than on every timeupdate tick.
    if (library && library.source === 'real' && library.playlistId && item.kind !== 'channel') {
      let last = 0;
      const onTick = () => {
        const pos = els.video.currentTime, dur = els.video.duration;
        if (!dur || pos - last < 20) return;
        last = pos;
        const key = global.TvproStorage.favoriteKey(item.kind, item.id);
        global.TvproStorage.recordHistory(library.playlistId, { key, kind: item.kind, itemId: item.id, title: item.name, logo: item.poster || item.logo, position: pos, duration: dur }, library.history)
          .then((next) => { library.history = next; });
      };
      els.video.addEventListener('timeupdate', onTick);
      els.video.addEventListener('pause', onTick);
      ctx.historyCleanup = () => { els.video.removeEventListener('timeupdate',onTick); els.video.removeEventListener('pause',onTick); };
    }
  }

  function closePlayer() {
    if (!playerEls) return;
    playerEls.shell.classList.remove('open');
    playerEls.panel.classList.remove('open');
    destroyEngine(playerEls.ctx || {});
    if (playerEls.ctx?.historyCleanup) playerEls.ctx.historyCleanup();
    try { playerEls.video.pause(); playerEls.video.removeAttribute('src'); playerEls.video.load(); } catch (_e) {}
    clearTimeout(global.__tvproSleepTimer);
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initLangToggle();
    initMoreTab();
    markActiveNav();
  });

  global.TvproApp = { getLibrary, renderDemoBanner, resolveItem, openItem, openPlayer, closePlayer, toggleFavorite, isFavorite, toggleHiddenChannel, isHiddenChannel };
})(window);
