/* ==========================================================================
   TV Pro Smart TV — Fullscreen Cinema Player & Dual-Screen Multiview Engine
   Powers single-channel / VOD playback AND simultaneous two-channel Multiview
   (50/50 Split, 70/30 Focus, PiP) using TV Pro's real TvproStream & Gateway.
   ========================================================================== */
(function (global) {
  'use strict';

  const ICONS = {
    play: '<path fill="currentColor" stroke="none" d="M8 5v14l12-7z"/>',
    pause: '<path stroke-width="3" d="M9 5v14M15 5v14"/>',
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    dual: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M12 4.5v15"/>',
    swap: '<path d="M7 16l-4-4 4-4M3 12h18M17 8l4 4-4 4"/>',
    sound: '<path d="M3 9v6h4l5 4V5L7 9zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
    mute: '<path d="M3 9v6h4l5 4V5L7 9zM16 9l5 6m0-6-5 6"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="8"/>',
    replay: '<path d="M4 11a8 8 0 1 1 2 6M4 4v7h7"/>',
    expand: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/>',
    layout: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/>',
    next: '<path d="M5 4l10 8-10 8V4zM19 5v14"/>',
    rew: '<path d="M11 19l-9-7 9-7v14zM22 19l-9-7 9-7v14z"/>',
    ff: '<path d="M13 19l9-7-9-7v14zM2 19l9-7-9-7v14z"/>',
  };

  function svg(name) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }

  function isAr() { return document.documentElement.lang === 'ar'; }
  function tr(a, e) { return isAr() ? a : e; }

  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h > 0 ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s;
  }

  function buildStreamUrl(item, secret) {
    if (!item) return null;
    if (item.url) return item.url;
    if (!secret || secret.type !== 'xtream' || !item.xt) return null;
    try {
      const server = String(secret.server).trim();
      const origin = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(server) ? server : 'http://' + server).origin;
      const ext = String(item.xt.ext || 'mp4').replace(/^\./, '').toLowerCase();
      if (!['live', 'movie', 'series'].includes(item.xt.kind) || !item.xt.id || !/^[a-z0-9]{1,8}$/.test(ext)) return null;
      return origin + '/' + item.xt.kind + '/' + encodeURIComponent(secret.username) + '/' + encodeURIComponent(secret.password) + '/' + encodeURIComponent(item.xt.id) + '.' + ext;
    } catch (_) { return null; }
  }

  async function createPlaybackSession({ video, item, library, live, resume = 0, onState, onTracks, tokenCheck }) {
    const raw = buildStreamUrl(item, library?.secret);
    if (!raw) {
      onState({ phase: 'error', reason: library?.source === 'demo' ? 'demo' : 'source', total: 0 });
      return null;
    }
    onState({ phase: 'loading', total: 1 });
    const gateway = global.TvproGateway;
    const kind = global.TvproStream.classify(raw, live);
    const routesPromise = gateway.routesFor(raw, kind === 'hls' ? 'hls' : 'auto');
    const alternatives = [];
    if (live && library?.xtream && global.TvproCatalog) {
      const ref = global.TvproCatalog.streamRef(item, library.xtream);
      if (ref?.kind === 'live') {
        const alt = global.TvproCatalog.streamUrl(library.xtream, ref, /\.m3u8(?:[?#]|$)/i.test(raw) ? 'ts' : 'm3u8');
        if (alt && alt !== raw) {
          alternatives.push({
            raw: alt,
            pending: gateway.routesFor(alt, global.TvproStream.classify(alt, live) === 'hls' ? 'hls' : 'auto'),
          });
        }
      }
    }
    const liveSources = live ? [raw, ...alternatives.map((a) => a.raw)] : [];
    const liveInput = liveSources.find((u) => /\.(?:ts|m2ts|mts)(?:[?#]|$)/i.test(u))
      || liveSources.find((u) => global.TvproStream.classify(u, true) === 'mpegts');
    const conversion = liveInput && gateway.hasAccess()
      ? Promise.all(['transcode-live-hd', 'transcode-live'].map((k) => gateway.ticket(liveInput, k).catch(() => null)))
      : (!live && /\.(?:mkv|avi|mov|mpg|mpeg|ts)(?:[?#]|$)/i.test(raw))
        ? gateway.ticket(raw, 'transcode').then((u) => [u]).catch(() => [])
        : Promise.resolve([]);

    const [routes, transcodeUrls] = await Promise.all([
      routesPromise,
      conversion,
      ...alternatives.map(async (a) => { a.routes = await a.pending; }),
    ]);

    if (tokenCheck && !tokenCheck()) return null;

    const session = global.TvproStream.create({
      video,
      raw,
      live,
      routes,
      alternatives,
      resume,
      transcodeUrls,
      gatewayRequired: !gateway.hasAccess(),
      onState,
      onTracks,
    });
    session.start();
    return session;
  }

  function errorCopy(reason) {
    const map = {
      demo: tr('الوضع التجريبي لا يحتوي على بث مباشر حقيقي — أضف اشتراكك (Xtream أو M3U) من الإعدادات لتشغيل القنوات فورًا.', 'Demo mode has no live stream — add your Xtream or M3U subscription in Settings to play immediately.'),
      source: tr('لا يوجد رابط تشغيل متاح لهذا العنصر.', 'No playable stream URL for this item.'),
      unsupported: tr('صيغة الفيديو غير مدعومة على هذا الجهاز.', 'This format/codec is not supported on this device.'),
      decode: tr('تعذّر فك ترميز البث من المصدر.', 'Could not decode stream from provider.'),
      network: tr('تحقق من اتصال الشبكة أو مصدر الاشتراك.', 'Check your network connection or provider.'),
      timeout: tr('لم يستجب المصدر في الوقت المحدد.', 'Source did not respond in time.'),
      gateway: tr('بوابة التشغيل غير متاحة حاليًا. أعد المحاولة.', 'Playback gateway unavailable. Please retry.'),
    };
    return map[reason] || tr('تعذّر تشغيل البث. أعد المحاولة أو اختر قناة أخرى.', 'Playback failed. Retry or choose another channel.');
  }

  /* ---- Reusable Channel Picker Drawer (for Live Quick Switch & Dual View) ---- */
  function openChannelPicker({ library, title, activeId, onPick }) {
    const overlay = document.getElementById('tvPickerOverlay');
    if (!overlay) return;
    const prevFocus = global.TvSpatial?.getCurrent();
    const channels = (library?.channels || []).filter((c) => !library?.hiddenChannels?.[c.id]);
    const categories = ['', ...new Set(channels.map((c) => c.genre || c.group || '').filter(Boolean))].sort((a, b) => (!a ? -1 : !b ? 1 : a.localeCompare(b)));
    let selectedCat = '';
    let filterFav = false;
    let renderedCount = 0;

    overlay.replaceChildren();
    const panel = document.createElement('div');
    panel.className = 'tv-picker-panel';

    const head = document.createElement('div');
    head.className = 'tv-panel__head';
    const h2 = document.createElement('h2');
    h2.textContent = title || tr('اختر قناة', 'Pick a channel');
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tv-chip';
    closeBtn.setAttribute('data-focusable', 'true');
    closeBtn.textContent = tr('إغلاق ✕', 'Close ✕');
    closeBtn.addEventListener('click', close);
    head.append(h2, closeBtn);

    const catRow = document.createElement('div');
    catRow.className = 'tv-picker-cats';

    const listEl = document.createElement('div');
    listEl.className = 'tv-panel__list';

    panel.append(head, catRow, listEl);
    overlay.appendChild(panel);
    overlay.hidden = false;

    function close() {
      overlay.hidden = true;
      overlay.replaceChildren();
      unsub();
      if (prevFocus && prevFocus.isConnected) global.TvSpatial?.focus(prevFocus);
      else global.TvSpatial?.ensureFocus();
    }

    function filteredChannels() {
      return channels.filter((c) => {
        if (filterFav && !library?.favorites?.['c:' + c.id]) return false;
        if (selectedCat && (c.genre || c.group || '') !== selectedCat) return false;
        return true;
      });
    }

    function drawCats() {
      catRow.replaceChildren();
      const addChip = (label, active, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-chip' + (active ? ' is-active' : '');
        b.setAttribute('data-focusable', 'true');
        b.textContent = label;
        b.addEventListener('click', fn);
        catRow.appendChild(b);
      };
      addChip(tr('الكل', 'All'), !filterFav && !selectedCat, () => { filterFav = false; selectedCat = ''; drawCats(); drawList(); });
      addChip('♥ ' + tr('المفضلة', 'Favorites'), filterFav, () => { filterFav = true; selectedCat = ''; drawCats(); drawList(); });
      categories.slice(1, 24).forEach((cat) => {
        addChip(cat, !filterFav && selectedCat === cat, () => { filterFav = false; selectedCat = cat; drawCats(); drawList(); });
      });
    }

    function drawList() {
      listEl.replaceChildren();
      const items = filteredChannels();
      renderedCount = 0;
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'tv-empty';
        empty.innerHTML = '<strong>' + tr('لا توجد قنوات', 'No channels') + '</strong>';
        listEl.appendChild(empty);
        return;
      }
      const appendBatch = (limit) => {
        const end = Math.min(renderedCount + limit, items.length);
        for (; renderedCount < end; renderedCount++) {
          const ch = items[renderedCount];
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'tv-ch-row' + (ch.id === activeId ? ' is-selected' : '');
          row.setAttribute('data-focusable', 'true');
          row.innerHTML =
            '<span class="tv-ch-row__num">' + (ch.number != null ? '#' + ch.number : '') + '</span>' +
            '<span class="tv-ch-row__logo"></span>' +
            '<span class="tv-ch-row__info"><div class="tv-ch-row__name"></div><div class="tv-ch-row__epg"></div></span>' +
            (library?.favorites?.['c:' + ch.id] ? '<span class="tv-ch-row__heart">♥</span>' : '');
          row.querySelector('.tv-ch-row__name').textContent = ch.name;
          row.querySelector('.tv-ch-row__epg').textContent = ch.genre || ch.group || '';
          const logoBox = row.querySelector('.tv-ch-row__logo');
          if (ch.logo && global.TvProTV?.paintLogo) global.TvProTV.paintLogo(logoBox, ch.logo, ch.name);
          else logoBox.textContent = String(ch.name || '').slice(0, 3);
          row.addEventListener('click', () => {
            close();
            if (onPick) onPick(ch);
          });
          listEl.appendChild(row);
        }
      };
      appendBatch(80);
      if (renderedCount < items.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'tv-btn';
        more.setAttribute('data-focusable', 'true');
        more.textContent = tr('تحميل المزيد…', 'Load more…') + ' (' + (items.length - renderedCount) + ')';
        more.addEventListener('click', () => {
          more.remove();
          appendBatch(120);
          if (renderedCount < items.length) listEl.appendChild(more);
        });
        listEl.appendChild(more);
      }
    }

    drawCats();
    drawList();

    const unsub = global.TvSpatial.onAction((action) => {
      if (action === 'back') { close(); return true; }
      return false;
    });

    const firstRow = listEl.querySelector('.tv-ch-row.is-selected') || listEl.querySelector('.tv-ch-row') || closeBtn;
    global.TvSpatial.focus(firstRow);
  }

  /* ---- Main Player Layer State ---- */
  let state = null; // { mode: 'single' | 'dual', ... }
  let osdTimer = null;
  let unsubKeys = null;
  let writeQueue = Promise.resolve();

  function layerEl() { return document.getElementById('tvPlayerLayer'); }

  function showOsd(keepOpen) {
    const layer = layerEl();
    if (!layer) return;
    layer.classList.remove('osd-hidden');
    clearTimeout(osdTimer);
    if (!keepOpen && state && !state.drawerOpen) {
      osdTimer = setTimeout(() => {
        if (state && !state.drawerOpen && document.getElementById('tvPickerOverlay')?.hidden) {
          layer.classList.add('osd-hidden');
        }
      }, 4500);
    }
  }

  function toggleOsd() {
    const layer = layerEl();
    if (!layer) return;
    if (layer.classList.contains('osd-hidden')) {
      showOsd(false);
      const primaryBtn = layer.querySelector('.tv-osd-btn[data-focusable="true"]');
      if (primaryBtn) global.TvSpatial.focus(primaryBtn, { scroll: false });
    } else {
      layer.classList.add('osd-hidden');
      clearTimeout(osdTimer);
    }
  }

  function destroyCurrent() {
    clearTimeout(osdTimer);
    if (unsubKeys) { unsubKeys(); unsubKeys = null; }
    if (!state) return;
    if (state.sleepTimer) clearTimeout(state.sleepTimer);
    if (state.saveHistory) state.saveHistory(true);
    if (state.cleanup) state.cleanup();
    if (state.sessions) {
      state.sessions.forEach((s) => { try { s?.destroy(); } catch (_) {} });
    }
    state = null;
  }

  function close() {
    const prevFocus = state?.prevFocus;
    destroyCurrent();
    const layer = layerEl();
    if (layer) {
      layer.hidden = true;
      layer.classList.remove('osd-hidden');
      layer.replaceChildren();
    }
    try { global.TvProNative?.keepScreenOn?.(false); } catch (_) {}
    if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus);
    else global.TvSpatial.ensureFocus();
  }

  /* ========================================================================
     SINGLE FULLSCREEN CINEMA PLAYER
     ======================================================================== */
  async function openSingle(item, library, opts) {
    const options = opts || {};
    const prevFocus = state ? state.prevFocus : global.TvSpatial?.getCurrent();
    destroyCurrent();

    const layer = layerEl();
    const live = item.kind === 'channel';
    const token = {};
    const fitDefault = localStorage.getItem('tvpro-tv:fit') || 'contain';

    state = {
      mode: 'single',
      token,
      item,
      library,
      live,
      fit: fitDefault,
      sleep: 0,
      sleepTimer: null,
      drawerOpen: false,
      tracks: null,
      sessions: [null],
      prevFocus,
      nextEpisode: options.nextEpisode || null,
    };

    try { global.TvProNative?.keepScreenOn?.(true); } catch (_) {}

    layer.replaceChildren();
    layer.classList.remove('osd-hidden');
    layer.hidden = false;

    const stage = document.createElement('div');
    stage.className = 'tv-single-stage';
    const video = document.createElement('video');
    video.playsInline = true;
    video.autoplay = true;
    video.style.objectFit = state.fit;

    const statusBox = document.createElement('div');
    statusBox.className = 'tv-dual-pane__status';
    statusBox.innerHTML = '<span class="tv-spinner"></span><strong data-el="st-title"></strong><small data-el="st-sub" style="color:var(--tv-muted);max-width:440px;line-height:1.5"></small><button type="button" class="tv-btn tv-btn--primary" data-el="st-retry" data-focusable="true" hidden>' + tr('إعادة المحاولة', 'Try again') + '</button>';

    const top = document.createElement('div');
    top.className = 'tv-osd-top';
    top.innerHTML =
      '<div>' +
      '  <h2 class="tv-osd-title" data-el="title"></h2>' +
      '  <div class="tv-osd-meta">' +
      (live ? '<span class="tv-live-dot">● ' + tr('بث مباشر', 'LIVE') + '</span>' : '') +
      '    <span data-el="meta"></span><span data-el="resolution" hidden></span>' +
      '  </div>' +
      '</div>' +
      '<div style="display:flex;gap:10px;align-items:center">' +
      '  <button type="button" class="tv-osd-btn" data-act="close" data-focusable="true">' + svg('back') + '<span>' + tr('رجوع', 'Back') + '</span></button>' +
      '</div>';

    const bottom = document.createElement('div');
    bottom.className = 'tv-osd-bottom';
    bottom.innerHTML =
      (!live
        ? '<div class="tv-osd-progress"><span class="tv-osd-time" data-el="cur">0:00</span><div class="tv-osd-bar"><span data-el="bar"></span></div><span class="tv-osd-time" data-el="dur">0:00</span></div>'
        : '') +
      '<div class="tv-osd-controls" data-el="controls"></div>';

    const drawer = document.createElement('div');
    drawer.className = 'tv-player-drawer';
    drawer.hidden = true;

    stage.append(video, statusBox, top, bottom, drawer);
    layer.appendChild(stage);

    const q = (sel) => stage.querySelector(sel);
    q('[data-el="title"]').textContent = (live && item.number != null ? '#' + item.number + ' · ' : '') + item.name;
    q('[data-el="meta"]').textContent = item.genre || item.group || (live ? tr('بث مباشر', 'Live TV') : tr('فيديو حسب الطلب', 'On Demand'));

    const controlsEl = q('[data-el="controls"]');
    function addCtrl(act, iconName, label, extraCls, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tv-osd-btn ' + (extraCls || '');
      b.setAttribute('data-act', act);
      b.setAttribute('data-focusable', 'true');
      b.innerHTML = svg(iconName) + '<span>' + label + '</span>';
      b.addEventListener('click', () => { showOsd(false); onClick(b); });
      controlsEl.appendChild(b);
      return b;
    }

    const playBtn = addCtrl('play', 'pause', tr('إيقاف مؤقت', 'Pause'), '', () => {
      if (!state?.sessions[0]) return;
      if (video.paused) state.sessions[0].play(); else state.sessions[0].pause();
    });

    if (!live) {
      addCtrl('rew', 'rew', '-15s', '', () => seekBy(-15));
      addCtrl('ff', 'ff', '+15s', '', () => seekBy(15));
      if (state.nextEpisode) {
        addCtrl('nextep', 'next', tr('الحلقة التالية', 'Next Episode'), 'tv-osd-btn--accent', () => {
          state.nextEpisode();
        });
      }
    } else {
      addCtrl('channels', 'list', tr('قائمة القنوات', 'Channels'), '', () => {
        openChannelPicker({
          library,
          title: tr('التبديل السريع للقنوات', 'Quick Channel Switch'),
          activeId: item.id,
          onPick: (ch) => openSingle(ch, library),
        });
      });
      addCtrl('dual', 'dual', tr('تشغيل قناة ثانية (شاشة مقسمة)', 'Add 2nd Channel (Dual View)'), 'tv-osd-btn--accent', () => {
        openChannelPicker({
          library,
          title: tr('اختر القناة الثانية للشاشة المقسمة', 'Pick 2nd Channel for Dual View'),
          activeId: item.id,
          onPick: (ch2) => openDual(item, ch2, library),
        });
      });
    }

    const isFavNow = () => !!(library?.favorites?.[item.kind[0] + ':' + item.id]);
    const favBtn = addCtrl('fav', 'heart', isFavNow() ? tr('في المفضلة ♥', 'Favorited ♥') : tr('المفضلة', 'Favorite'), '', async () => {
      if (global.TvProTV?.toggleFavorite) {
        await global.TvProTV.toggleFavorite(item);
        favBtn.querySelector('span').textContent = isFavNow() ? tr('في المفضلة ♥', 'Favorited ♥') : tr('المفضلة', 'Favorite');
      }
    });

    const muteBtn = addCtrl('mute', 'sound', tr('كتم', 'Mute'), '', () => {
      video.muted = !video.muted;
      muteBtn.innerHTML = svg(video.muted ? 'mute' : 'sound') + '<span>' + (video.muted ? tr('إلغاء الكتم', 'Unmute') : tr('كتم', 'Mute')) + '</span>';
    });

    addCtrl('settings', 'settings', tr('إعدادات', 'Settings'), '', () => openDrawer());
    addCtrl('retry', 'replay', tr('إعادة اتصال', 'Reconnect'), '', () => {
      if (state?.sessions[0]) state.sessions[0].retry(); else openSingle(item, library, options);
    });

    q('[data-act="close"]').addEventListener('click', close);
    q('[data-el="st-retry"]').addEventListener('click', () => {
      if (state?.sessions[0]) state.sessions[0].retry(); else openSingle(item, library, options);
    });

    function seekBy(sec) {
      if (live || !Number.isFinite(video.duration)) return;
      video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + sec));
      syncUi();
      showOsd(false);
    }

    function syncUi() {
      if (!state || state.token !== token) return;
      const playing = !video.paused && !video.ended;
      playBtn.innerHTML = svg(playing ? 'pause' : 'play') + '<span>' + (playing ? tr('إيقاف مؤقت', 'Pause') : tr('تشغيل', 'Play')) + '</span>';
      if (!live) {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
        q('[data-el="cur"]').textContent = fmtClock(video.currentTime);
        q('[data-el="dur"]').textContent = dur ? fmtClock(dur) : '—';
        q('[data-el="bar"]').style.width = dur ? Math.min(100, (video.currentTime / dur) * 100) + '%' : '0%';
      }
      const w = video.videoWidth, h = video.videoHeight;
      const resolution = q('[data-el="resolution"]');
      resolution.hidden = !(w && h);
      resolution.textContent = w && h
        ? tr('الدقة الفعلية: ', 'Decoded: ') + w + '×' + h + (state.engine ? ' · ' + state.engine : '')
        : '';
    }
    ['loadedmetadata', 'resize'].forEach((name) => video.addEventListener(name, syncUi));

    function openDrawer() {
      state.drawerOpen = true;
      drawer.hidden = false;
      showOsd(true);
      renderDrawer();
      const first = drawer.querySelector('[data-focusable="true"]');
      if (first) global.TvSpatial.focus(first);
    }

    function closeDrawer() {
      if (!state) return;
      state.drawerOpen = false;
      drawer.hidden = true;
      showOsd(false);
      global.TvSpatial.focus(playBtn);
    }

    function renderDrawer() {
      drawer.replaceChildren();
      const h = document.createElement('div');
      h.style.display = 'flex'; h.style.justifyContent = 'space-between'; h.style.alignItems = 'center';
      const title = document.createElement('h3'); title.textContent = tr('إعدادات المشغل', 'Player Settings');
      const closeD = document.createElement('button');
      closeD.type = 'button'; closeD.className = 'tv-chip'; closeD.setAttribute('data-focusable', 'true');
      closeD.textContent = tr('إغلاق ✕', 'Close ✕');
      closeD.addEventListener('click', closeDrawer);
      h.append(title, closeD);
      drawer.appendChild(h);

      const addGroup = (label, items) => {
        const g = document.createElement('div'); g.className = 'tv-drawer-group';
        const l = document.createElement('div'); l.className = 'tv-drawer-label'; l.textContent = label;
        const r = document.createElement('div'); r.className = 'tv-drawer-row';
        items.forEach(({ text, active, onClick }) => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'tv-chip' + (active ? ' is-active' : '');
          b.setAttribute('data-focusable', 'true');
          b.textContent = text;
          b.addEventListener('click', () => { onClick(); renderDrawer(); });
          r.appendChild(b);
        });
        g.append(l, r);
        drawer.appendChild(g);
      };

      // Aspect fit
      addGroup(tr('حجم الصورة', 'Picture Fit'), [
        { text: tr('ملاءمة (أصلي)', 'Fit'), active: state.fit === 'contain', onClick: () => { state.fit = 'contain'; video.style.objectFit = 'contain'; } },
        { text: tr('ملء الشاشة', 'Fill'), active: state.fit === 'cover', onClick: () => { state.fit = 'cover'; video.style.objectFit = 'cover'; } },
        { text: tr('تمديد 16:9', 'Stretch'), active: state.fit === 'fill', onClick: () => { state.fit = 'fill'; video.style.objectFit = 'fill'; } },
      ]);

      // Quality (HLS)
      const hls = state.tracks?.hls;
      if (hls?.levels?.length) {
        addGroup(tr('الجودة', 'Quality'), [
          { text: tr('تلقائي', 'Auto'), active: hls.currentLevel === -1, onClick: () => { hls.currentLevel = -1; } },
          ...hls.levels.map((lv, i) => ({
            text: lv.height ? lv.height + 'p' : Math.round((lv.bitrate || 0) / 1000) + 'k',
            active: hls.currentLevel === i,
            onClick: () => { hls.currentLevel = i; },
          })),
        ]);
      }

      // Subtitles
      const nativeText = Array.from(video.textTracks || []).filter((t) => t.kind === 'subtitles' || t.kind === 'captions');
      const subs = hls?.subtitleTracks?.length ? hls.subtitleTracks : nativeText;
      if (subs.length) {
        const curSub = hls ? hls.subtitleTrack : nativeText.findIndex((t) => t.mode === 'showing');
        addGroup(tr('الترجمة', 'Subtitles'), [
          { text: tr('إيقاف', 'Off'), active: curSub < 0, onClick: () => { if (hls && hls.subtitleTracks.length) hls.subtitleTrack = -1; else nativeText.forEach((t) => t.mode = 'disabled'); } },
          ...subs.map((t, i) => ({
            text: t.name || t.label || t.lang || t.language || ('#' + (i + 1)),
            active: curSub === i,
            onClick: () => { if (hls && hls.subtitleTracks.length) hls.subtitleTrack = i; else nativeText.forEach((x, xi) => x.mode = xi === i ? 'showing' : 'disabled'); },
          })),
        ]);
      }

      // Speed (VOD)
      if (!live) {
        addGroup(tr('سرعة التشغيل', 'Playback Speed'), [0.75, 1, 1.25, 1.5, 2].map((sp) => ({
          text: sp + '×',
          active: Math.abs(video.playbackRate - sp) < 0.01,
          onClick: () => { video.playbackRate = sp; },
        })));
      }

      // Sleep timer
      addGroup(tr('مؤقت النوم', 'Sleep Timer'), [0, 15, 30, 60].map((m) => ({
        text: m === 0 ? tr('إيقاف', 'Off') : m + ' ' + tr('دقيقة', 'min'),
        active: state.sleep === m,
        onClick: () => {
          state.sleep = m;
          clearTimeout(state.sleepTimer);
          if (m > 0) state.sleepTimer = setTimeout(close, m * 60000);
        },
      })));
    }

    ['timeupdate', 'play', 'pause', 'loadedmetadata', 'resize', 'ended'].forEach((ev) => video.addEventListener(ev, syncUi));
    video.addEventListener('click', toggleOsd);

    // Channel zapping helper
    function zapChannel(delta) {
      if (!live) return;
      const list = (library?.channels || []).filter((c) => !library?.hiddenChannels?.[c.id]).sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
      const idx = list.findIndex((c) => c.id === item.id);
      if (idx < 0 || list.length < 2) return;
      const next = list[(idx + delta + list.length) % list.length];
      openSingle(next, library);
    }

    // Remote key handling for Single Player
    unsubKeys = global.TvSpatial.onAction((action) => {
      if (!document.getElementById('tvPickerOverlay')?.hidden) return false;
      if (action === 'back' || action === 'stop') {
        if (state.drawerOpen) { closeDrawer(); return true; }
        close();
        return true;
      }
      if (action === 'ch_up') { zapChannel(1); return true; }
      if (action === 'ch_down') { zapChannel(-1); return true; }
      if (action === 'yellow' && live) {
        openChannelPicker({
          library,
          title: tr('اختر القناة الثانية للشاشة المقسمة', 'Pick 2nd Channel for Dual View'),
          activeId: item.id,
          onPick: (ch2) => openDual(item, ch2, library),
        });
        return true;
      }
      if (action === 'playpause' || action === 'play' || action === 'pause') {
        if (state.sessions[0]) {
          if (action === 'play' || (action === 'playpause' && video.paused)) state.sessions[0].play();
          else state.sessions[0].pause();
        }
        showOsd(false);
        return true;
      }
      if (action === 'rewind') { seekBy(-15); return true; }
      if (action === 'fastforward') { seekBy(15); return true; }
      if (action === 'info') { toggleOsd(); return true; }

      // When OSD is hidden: intuitive TV remote shortcuts!
      if (layer.classList.contains('osd-hidden')) {
        if (action === 'up') { if (live) zapChannel(1); else showOsd(false); return true; }
        if (action === 'down') { if (live) zapChannel(-1); else showOsd(false); return true; }
        if (action === 'left') { if (!live) seekBy(isAr() ? 15 : -15); else showOsd(false); return true; }
        if (action === 'right') { if (!live) seekBy(isAr() ? -15 : 15); else showOsd(false); return true; }
        if (action === 'ok') { toggleOsd(); return true; }
      }
      showOsd(false);
      return false;
    });

    // Resume position & Watch history persistence for VOD
    let resume = 0;
    if (!live && library?.source === 'real' && library.playlistId && global.TvproStorage) {
      const hKey = global.TvproStorage.favoriteKey(item.kind, item.id);
      const hObj = library.history?.[hKey];
      const epKey = item.episodeId != null ? String(item.episodeId) : null;
      const entry = epKey ? hObj?.episodes?.[epKey] : hObj;
      if (entry && Number(entry.position) > 5 && Number(entry.duration) - Number(entry.position) > 15) {
        resume = Number(entry.position);
      }
      let lastSaved = 0, lastPos = -1;
      const saveHistory = (force) => {
        const pos = video.currentTime, dur = video.duration;
        if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(pos) || pos <= 0) return;
        if (!force && Date.now() - lastSaved < 12000) return;
        if (Math.abs(pos - lastPos) < 1) return;
        lastPos = pos; lastSaved = Date.now();
        const old = library.history?.[hKey] || {};
        const rec = { key: hKey, kind: item.kind, itemId: item.id, title: item.name, logo: item.poster || item.logo, position: pos, duration: dur };
        if (epKey) {
          rec.episodes = { ...(old.episodes || {}), [epKey]: { position: pos, duration: dur, updatedAt: Date.now() } };
          rec.episodeId = epKey;
        }
        library.history = { ...(library.history || {}), [hKey]: { ...old, ...rec, updatedAt: Date.now() } };
        const snap = library.history;
        writeQueue = writeQueue.catch(() => {}).then(() => global.TvproStorage.recordHistory(library.playlistId, rec, snap)).catch(() => {});
      };
      const onTick = () => saveHistory(false);
      const onFlush = () => saveHistory(true);
      video.addEventListener('timeupdate', onTick);
      video.addEventListener('pause', onFlush);
      video.addEventListener('ended', onFlush);
      state.saveHistory = saveHistory;
      state.cleanup = () => {
        video.removeEventListener('timeupdate', onTick);
        video.removeEventListener('pause', onFlush);
        video.removeEventListener('ended', onFlush);
      };
    }

    global.TvSpatial.focus(playBtn);
    showOsd(false);

    const session = await createPlaybackSession({
      video,
      item,
      library,
      live,
      resume,
      tokenCheck: () => state && state.token === token,
      onTracks: (tracks) => {
        if (!state || state.token !== token) return;
        state.tracks = tracks;
        if (state.drawerOpen) renderDrawer();
      },
      onState: (s) => {
        if (!state || state.token !== token) return;
        state.engine = s.engine || '';
        const busy = ['loading', 'buffering', 'reconnecting'].includes(s.phase);
        const err = s.phase === 'error';
        statusBox.hidden = !(busy || err);
        q('.tv-spinner').hidden = !busy;
        q('[data-el="st-retry"]').hidden = !err || s.reason === 'demo';
        q('[data-el="st-title"]').textContent = err
          ? tr('تعذّر تشغيل البث', 'Unable to Play Stream')
          : s.phase === 'reconnecting'
            ? tr('جارٍ إعادة الاتصال…', 'Reconnecting…')
            : s.phase === 'buffering'
              ? tr('جارٍ التخزين المؤقت…', 'Buffering…')
              : tr('جارٍ تشغيل البث…', 'Starting Stream…');
        q('[data-el="st-sub"]').textContent = err
          ? errorCopy(s.reason)
          : s.converting
            ? tr('جارٍ التحويل لصيغة متوافقة عالية الوضوح…', 'Converting stream to HD compatible format…')
            : '';
        syncUi();
      },
    });
    if (state && state.token === token) state.sessions[0] = session;
  }

  /* ========================================================================
     DUAL-SCREEN MULTIVIEW PLAYER (تشغيل قناتين في نفس الوقت!)
     ======================================================================== */
  async function openDual(chA, chB, library, initialLayout) {
    const prevFocus = state ? state.prevFocus : global.TvSpatial?.getCurrent();
    destroyCurrent();

    const layer = layerEl();
    const token = {};
    const layoutOrder = ['split', 'focus', 'pip'];
    const layoutLabels = {
      split: tr('تخطيط 50/50 (جنبًا إلى جنب)', '50/50 Side-by-Side'),
      focus: tr('تخطيط 70/30 (رئيسية + جانبية)', '70/30 Focus Split'),
      pip: tr('صورة داخل صورة (PiP)', 'Picture-in-Picture'),
    };

    state = {
      mode: 'dual',
      token,
      library,
      channels: [chA, chB],
      activeSlot: 0,
      allMuted: false,
      layout: initialLayout && layoutOrder.includes(initialLayout) ? initialLayout : 'split',
      drawerOpen: false,
      sessions: [null, null],
      slotTokens: [{}, {}],
      prevFocus,
    };

    try { global.TvProNative?.keepScreenOn?.(true); } catch (_) {}

    layer.replaceChildren();
    layer.classList.remove('osd-hidden');
    layer.hidden = false;

    const stage = document.createElement('div');
    stage.className = 'tv-dual-stage layout-' + state.layout;

    const panes = [0, 1].map((slot) => {
      const pane = document.createElement('div');
      pane.className = 'tv-dual-pane' + (slot === 0 ? ' is-audio-active' : '');
      pane.setAttribute('data-slot', String(slot));
      pane.innerHTML =
        '<video playsinline autoplay></video>' +
        '<div class="tv-dual-pane__hud">' +
        '  <span class="tv-dual-pane__pill" data-el="name"></span>' +
        '  <span class="tv-dual-pane__audio" data-el="audio"></span>' +
        '  <span class="tv-dual-pane__resolution" data-el="resolution" hidden></span>' +
        '</div>' +
        '<div class="tv-dual-pane__status" data-el="status">' +
        '  <span class="tv-spinner"></span>' +
        '  <strong data-el="st-title"></strong>' +
        '  <small data-el="st-sub" style="color:var(--tv-muted);max-width:300px;line-height:1.4"></small>' +
        '  <button type="button" class="tv-btn tv-btn--primary" data-el="st-retry" data-focusable="true" hidden>' + tr('إعادة المحاولة', 'Try again') + '</button>' +
        '</div>';
      pane.addEventListener('click', () => {
        setActiveSlot(slot);
        showOsd(false);
      });
      const video = pane.querySelector('video');
      const updateResolution = () => {
        const resolution = pane.querySelector('[data-el="resolution"]');
        resolution.hidden = !(video.videoWidth && video.videoHeight);
        resolution.textContent = video.videoWidth && video.videoHeight
          ? tr('الدقة الفعلية: ', 'Decoded: ') + video.videoWidth + '×' + video.videoHeight
          : '';
      };
      video.addEventListener('loadedmetadata', updateResolution);
      video.addEventListener('resize', updateResolution);
      stage.appendChild(pane);
      return pane;
    });

    const bottom = document.createElement('div');
    bottom.className = 'tv-osd-bottom';
    bottom.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">' +
      '  <div><h2 class="tv-osd-title" style="font-size:20px">' + tr('وضع الشاشة المقسمة — قناتين معًا', 'Dual-Screen Multiview') + '</h2>' +
      '  <div class="tv-osd-meta" data-el="dual-meta"></div></div>' +
      '</div>' +
      '<div class="tv-osd-controls" data-el="controls"></div>';

    stage.appendChild(bottom);
    layer.appendChild(stage);

    const controlsEl = bottom.querySelector('[data-el="controls"]');
    const metaEl = bottom.querySelector('[data-el="dual-meta"]');

    function addBtn(iconName, label, cls, onClick) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tv-osd-btn ' + (cls || '');
      b.setAttribute('data-focusable', 'true');
      b.innerHTML = svg(iconName) + '<span>' + label + '</span>';
      b.addEventListener('click', () => { showOsd(false); onClick(b); });
      controlsEl.appendChild(b);
      return b;
    }

    function syncAudioAndHud() {
      if (!state || state.token !== token) return;
      panes.forEach((pane, idx) => {
        const active = idx === state.activeSlot;
        pane.classList.toggle('is-audio-active', active);
        const video = pane.querySelector('video');
        video.muted = state.allMuted || !active;
        const ch = state.channels[idx];
        pane.querySelector('[data-el="name"]').textContent = (idx === 0 ? '① ' : '② ') + (ch ? ch.name : tr('اختر قناة', 'Select channel'));
        pane.querySelector('[data-el="audio"]').textContent = state.allMuted
          ? tr('صامت', 'Muted')
          : active
            ? '🔊 ' + tr('الصوت نشط', 'Audio Active')
            : '🔇 ' + tr('صامت', 'Muted');
      });
      metaEl.textContent = layoutLabels[state.layout] + ' · ' + tr('الأسهم يمين/يسار لتبديل الصوت بين القناتين', 'Left/Right switches audio focus');
    }

    function setActiveSlot(slot) {
      if (!state || state.token !== token) return;
      state.activeSlot = slot === 1 ? 1 : 0;
      syncAudioAndHud();
    }

    async function loadSlot(slot, ch) {
      if (!state || state.token !== token) return;
      state.channels[slot] = ch;
      if (state.sessions[slot]) {
        try { state.sessions[slot].destroy(); } catch (_) {}
        state.sessions[slot] = null;
      }
      const slotTok = {};
      state.slotTokens[slot] = slotTok;
      const pane = panes[slot];
      const video = pane.querySelector('video');
      const statusBox = pane.querySelector('[data-el="status"]');
      const spinner = statusBox.querySelector('.tv-spinner');
      const stTitle = statusBox.querySelector('[data-el="st-title"]');
      const stSub = statusBox.querySelector('[data-el="st-sub"]');
      const retryBtn = statusBox.querySelector('[data-el="st-retry"]');
      retryBtn.onclick = (event) => { event.stopPropagation(); loadSlot(slot, ch); };
      syncAudioAndHud();

      if (!ch) {
        statusBox.hidden = false;
        spinner.hidden = true;
        stTitle.textContent = tr('لم يتم اختيار قناة', 'No channel selected');
        stSub.textContent = tr('اضغط على زر تغيير القناة لاختيار بث مباشر', 'Select a channel using the control bar below');
        return;
      }

      const session = await createPlaybackSession({
        video,
        item: ch,
        library,
        live: true,
        tokenCheck: () => state && state.token === token && state.slotTokens[slot] === slotTok,
        onTracks: () => {},
        onState: (s) => {
          if (!state || state.token !== token || state.slotTokens[slot] !== slotTok) return;
          const busy = ['loading', 'buffering', 'reconnecting'].includes(s.phase);
          const err = s.phase === 'error';
          statusBox.hidden = !(busy || err);
          spinner.hidden = !busy;
          retryBtn.hidden = !err || s.reason === 'demo';
          stTitle.textContent = err
            ? tr('تعذّر تشغيل القناة', 'Stream Error')
            : s.phase === 'reconnecting'
              ? tr('إعادة الاتصال…', 'Reconnecting…')
              : s.phase === 'buffering'
                ? tr('جارٍ التخزين المؤقت…', 'Buffering…')
                : tr('جارٍ التشغيل…', 'Loading…');
          stSub.textContent = err ? errorCopy(s.reason) : s.converting
            ? tr('جارٍ تحويل البث إلى صيغة متوافقة…', 'Converting to a compatible stream…')
            : '';
          syncAudioAndHud();
        },
      });
      if (state && state.token === token && state.slotTokens[slot] === slotTok) {
        state.sessions[slot] = session;
      }
    }

    const audioBtn = addBtn('sound', tr('تبديل الصوت (1 ↔ 2)', 'Switch Audio (1 ↔ 2)'), 'tv-osd-btn--accent', () => {
      setActiveSlot(state.activeSlot === 0 ? 1 : 0);
    });

    addBtn('layout', tr('تغيير التخطيط', 'Switch Layout'), '', () => {
      const nextIdx = (layoutOrder.indexOf(state.layout) + 1) % layoutOrder.length;
      state.layout = layoutOrder[nextIdx];
      stage.className = 'tv-dual-stage layout-' + state.layout;
      syncAudioAndHud();
      global.TvProTV?.toast(layoutLabels[state.layout]);
    });

    addBtn('swap', tr('تبديل الموقعين', 'Swap Screens'), '', () => {
      const [a, b] = state.channels;
      loadSlot(0, b);
      loadSlot(1, a);
    });

    addBtn('list', tr('تغيير القناة 1', 'Change Ch 1'), '', () => {
      openChannelPicker({
        library,
        title: tr('اختر القناة الأولى (شاشة 1)', 'Select Channel 1'),
        activeId: state.channels[0]?.id,
        onPick: (ch) => loadSlot(0, ch),
      });
    });

    addBtn('list', tr('تغيير القناة 2', 'Change Ch 2'), '', () => {
      openChannelPicker({
        library,
        title: tr('اختر القناة الثانية (شاشة 2)', 'Select Channel 2'),
        activeId: state.channels[1]?.id,
        onPick: (ch) => loadSlot(1, ch),
      });
    });

    addBtn('expand', tr('تكبير القناة النشطة', 'Expand Active'), '', () => {
      const target = state.channels[state.activeSlot] || state.channels[0] || state.channels[1];
      if (target) openSingle(target, library);
    });

    const muteAllBtn = addBtn('mute', tr('كتم الكل', 'Mute All'), '', () => {
      state.allMuted = !state.allMuted;
      muteAllBtn.querySelector('span').textContent = state.allMuted ? tr('تشغيل الصوت', 'Unmute') : tr('كتم الكل', 'Mute All');
      syncAudioAndHud();
    });

    addBtn('replay', tr('إعادة اتصال', 'Reconnect'), '', () => {
      loadSlot(0, state.channels[0]);
      loadSlot(1, state.channels[1]);
    });

    addBtn('back', tr('إغلاق', 'Exit Dual View'), '', close);

    unsubKeys = global.TvSpatial.onAction((action) => {
      if (!document.getElementById('tvPickerOverlay')?.hidden) return false;
      if (action === 'back' || action === 'stop') { close(); return true; }
      if (action === 'info') { toggleOsd(); return true; }
      if (action === 'yellow') {
        const nextIdx = (layoutOrder.indexOf(state.layout) + 1) % layoutOrder.length;
        state.layout = layoutOrder[nextIdx];
        stage.className = 'tv-dual-stage layout-' + state.layout;
        syncAudioAndHud();
        return true;
      }
      if (layer.classList.contains('osd-hidden')) {
        if (action === 'left') { setActiveSlot(0); showOsd(false); return true; }
        if (action === 'right') { setActiveSlot(1); showOsd(false); return true; }
        if (action === 'ok' || action === 'up' || action === 'down') { toggleOsd(); return true; }
      }
      showOsd(false);
      return false;
    });

    global.TvSpatial.focus(audioBtn);
    showOsd(false);

    // Launch both streams simultaneously!
    loadSlot(0, chA);
    loadSlot(1, chB);
  }

  global.TvPlayer = {
    openSingle,
    openDual,
    openChannelPicker,
    close,
    isOpen: () => !!state,
    getState: () => state,
  };
})(window);
