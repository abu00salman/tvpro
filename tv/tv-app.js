/* ==========================================================================
   TV Pro Smart TV — Complete 10-Foot Application Controller
   Integrates real TV Pro storage, Altare gateway, Xtream/M3U import,
   artwork fallback, Live TV 3-column browser, Dual-Screen Multiview,
   Movies/Series/Anime details, Remote Keyboard Search, EPG Guide & Settings.
   ========================================================================== */
(function (global) {
  'use strict';

  const RECENT_SEARCH_KEY = 'tvpro-tv:recentSearches';
  const PREVIEW_KEY = 'tvpro-tv:livePreview';
  const FIT_KEY = 'tvpro-tv:fit';

  let library = null;
  let currentView = 'home';
  let platform = 'web';
  let dualSlots = [null, null];
  let dualLayout = 'split';
  let livePreviewSession = null;
  let digitBuffer = '';
  let digitTimer = null;
  let toastTimer = null;
  let detailCloseFn = null;

  const isAr = () => (global.TvproI18n ? global.TvproI18n.currentLocale() === 'ar' : document.documentElement.lang === 'ar');
  const tr = (a, e) => (isAr() ? a : e);

  /* ---- Image Loader with Direct HTTPS + Altare Ticket Fallback ---- */
  const imgQueue = [];
  let imgActive = 0;
  const ticketCache = new Map();

  function drainImg() {
    while (imgActive < 6 && imgQueue.length) {
      const job = imgQueue.shift();
      imgActive++;
      Promise.resolve().then(job).catch(() => {}).finally(() => {
        imgActive--;
        drainImg();
      });
    }
  }

  function artworkTicket(raw) {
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
    try {
      src = new URL(rawUrl, location.href);
      if (!/^https?:$/.test(src.protocol) || src.username || src.password) throw new Error();
    } catch (_) { if (onFail) onFail(); return; }

    img.referrerPolicy = 'no-referrer';
    const trySrc = (url) => new Promise((resolve) => {
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        img.removeEventListener('load', onL);
        img.removeEventListener('error', onE);
        if (!ok) img.removeAttribute('src');
        resolve(ok);
      };
      const onL = () => finish(img.naturalWidth > 0);
      const onE = () => finish(false);
      img.addEventListener('load', onL);
      img.addEventListener('error', onE);
      const t = setTimeout(onE, 9000);
      img.src = url;
      if (img.complete && img.naturalWidth > 0) onL();
    });

    imgQueue.push(async () => {
      if (!img.isConnected) return;
      if ((src.protocol === 'https:' || src.origin === location.origin) && await trySrc(src.href)) {
        if (onLoad) onLoad();
        return;
      }
      if (!img.isConnected) return;
      const proxied = await artworkTicket(src.href);
      if (proxied && img.isConnected && await trySrc(proxied)) {
        if (onLoad) onLoad();
        return;
      }
      if (img.isConnected && onFail) onFail();
    });
    drainImg();
  }

  function paintLogo(container, url, name) {
    container.replaceChildren();
    const fb = document.createElement('span');
    fb.textContent = String(name || '').slice(0, 4);
    container.appendChild(fb);
    if (!url) return;
    const img = document.createElement('img');
    img.alt = '';
    img.style.display = 'none';
    container.appendChild(img);
    loadImage(img, url, () => img.remove(), () => {
      fb.remove();
      img.style.display = 'block';
    });
  }

  /* ---- Toast & Ambient Backdrop ---- */
  function toast(msg) {
    const el = document.getElementById('tvToast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function setAmbient(url) {
    const el = document.getElementById('tvAmbientImg');
    if (!el) return;
    if (!url || !/^https:\/\//i.test(url)) {
      el.classList.remove('is-visible');
      return;
    }
    el.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
    el.classList.add('is-visible');
  }

  function setHints(list) {
    const el = document.getElementById('tvHints');
    if (!el) return;
    el.replaceChildren();
    list.forEach(([key, label, dot]) => {
      const span = document.createElement('span');
      span.className = 'tv-hint-item';
      if (dot) {
        span.innerHTML = '<span class="tv-hint-dot tv-hint-dot--' + dot + '"></span><span></span>';
        span.lastChild.textContent = label;
      } else {
        span.innerHTML = '<span class="tv-hint-key"></span><span></span>';
        span.firstChild.textContent = key;
        span.lastChild.textContent = label;
      }
      el.appendChild(span);
    });
  }

  /* ---- Library & Favorites ---- */
  async function loadLibrary() {
    try {
      const res = await global.TvproStorage.loadActiveLibrary();
      if (res.ok) {
        const playlistId = res.playlist && res.playlist.id;
        const hiddenChannels = playlistId ? await global.TvproStorage.getHiddenChannels(playlistId) : {};
        const cat = global.TvproCatalog.prepare(res);
        library = {
          source: 'real',
          playlistId,
          playlistName: res.playlist?.name || 'TV Pro',
          secret: res.secret,
          ...cat,
          favorites: res.favorites || {},
          history: res.history || {},
          hiddenChannels,
        };
        global.TvproCatalog.setContext(library);
        syncSourcePill();
        initDefaultDualSlots();
        return library;
      }
    } catch (_) {}

    const d = global.TvproDemo;
    library = {
      source: 'demo',
      playlistId: null,
      playlistName: tr('الوضع التجريبي', 'Demo Mode'),
      secret: null,
      channels: d.channels,
      movies: d.movies,
      series: d.series,
      anime: d.anime,
      favorites: {},
      history: {},
      hiddenChannels: {},
    };
    syncSourcePill();
    initDefaultDualSlots();
    return library;
  }

  function initDefaultDualSlots() {
    const visible = visibleChannels();
    if (!dualSlots[0] && visible[0]) dualSlots[0] = visible[0];
    if (!dualSlots[1] && visible[1]) dualSlots[1] = visible[1];
  }

  function visibleChannels() {
    return (library?.channels || [])
      .filter((c) => !library?.hiddenChannels?.[c.id])
      .sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  }

  function syncSourcePill() {
    const pill = document.getElementById('tvSourcePill');
    if (!pill || !library) return;
    if (library.source === 'real') {
      pill.className = 'tv-source-pill is-live';
      pill.textContent = library.playlistName + ' · ' + library.channels.length + ' ' + tr('قناة', 'ch');
    } else {
      pill.className = 'tv-source-pill is-demo';
      pill.textContent = tr('وضع تجريبي — أضف اشتراكك من الإعدادات', 'Demo Mode — Add Subscription in Settings');
    }
  }

  function isFavorite(item) {
    return !!(library?.favorites?.[item.kind[0] + ':' + item.id]);
  }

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
    toast(isFavorite(item) ? tr('تمت الإضافة إلى المفضلة ♥', 'Added to Favorites ♥') : tr('تمت الإزالة من المفضلة', 'Removed from Favorites'));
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
    const pool = kind === 'channel'
      ? library.channels
      : (kind === 'series' || kind === 'anime')
        ? [...library.series, ...(library.anime || [])]
        : library.movies;
    return (pool || []).find((x) => x.id === id) || null;
  }

  function stopLivePreview() {
    if (livePreviewSession) {
      try { livePreviewSession.destroy(); } catch (_) {}
      livePreviewSession = null;
    }
  }

  /* ---- Reusable 10-Foot Card Builder ---- */
  function buildCard(item, opts) {
    const o = opts || {};
    const isCh = o.channel || item.kind === 'channel';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tv-card' + (isCh ? ' tv-card--channel' : o.wide ? ' tv-card--wide' : '');
    btn.setAttribute('data-focusable', 'true');

    const media = document.createElement('div');
    media.className = 'tv-card__media';
    const fb = document.createElement('span');
    fb.className = 'tv-card__fallback';
    fb.textContent = item.name;
    media.appendChild(fb);

    const artUrl = o.wide ? (item.backdrop || item.logo) : item.logo;
    if (artUrl) {
      const img = document.createElement('img');
      img.alt = '';
      img.style.display = 'none';
      media.appendChild(img);
      loadImage(img, artUrl, () => img.remove(), () => {
        fb.remove();
        img.style.display = 'block';
      });
    }

    if (isCh) {
      const badge = document.createElement('span');
      badge.className = 'tv-card__badge' + (item.live !== false ? ' tv-card__badge--live' : '');
      badge.textContent = item.number != null ? '#' + item.number : 'LIVE';
      media.appendChild(badge);
    } else if (Number(item.rating) > 0) {
      const badge = document.createElement('span');
      badge.className = 'tv-card__badge';
      badge.textContent = '★ ' + item.rating;
      media.appendChild(badge);
    }

    if (isFavorite(item)) {
      const fav = document.createElement('span');
      fav.className = 'tv-card__badge tv-card__badge--fav';
      fav.textContent = '♥';
      media.appendChild(fav);
    }

    if (o.progress && o.progress > 0) {
      const p = document.createElement('div');
      p.className = 'tv-card__progress';
      const fill = document.createElement('span');
      fill.style.width = Math.min(100, Math.round(o.progress * 100)) + '%';
      p.appendChild(fill);
      media.appendChild(p);
    }

    const title = document.createElement('div');
    title.className = 'tv-card__title';
    title.textContent = item.name;

    const sub = document.createElement('div');
    sub.className = 'tv-card__sub';
    sub.textContent = isCh
      ? (item.genre || item.group || tr('بث مباشر', 'Live TV'))
      : [item.year, item.genre || item.group].filter(Boolean).join(' · ');

    btn.append(media, title, sub);

    btn.addEventListener('tv:focus', () => {
      if (o.onFocus) o.onFocus(item);
      setAmbient(item.backdrop || item.logo);
    });
    btn.addEventListener('click', () => {
      if (o.onClick) o.onClick(item);
      else openItem(item);
    });
    return btn;
  }

  function openItem(item) {
    if (!item) return;
    stopLivePreview();
    if (item.kind === 'channel') {
      global.TvPlayer.openSingle(item, library);
      return;
    }
    openDetail(item);
  }

  /* ========================================================================
     CINEMATIC DETAIL OVERLAY (Movies / Series / Anime)
     ======================================================================== */
  async function openDetail(item) {
    const overlay = document.getElementById('tvDetailOverlay');
    if (!overlay) return;
    const prevFocus = global.TvSpatial.getCurrent();
    const isSeries = item.kind === 'series' || item.kind === 'anime';
    const isXtream = library.source === 'real' && library.secret?.type === 'xtream';
    let detail = {
      plot: item.plot,
      genre: item.genre || item.group,
      duration: item.duration,
      backdrop: item.backdrop || item.logo,
      year: item.year,
      poster: item.logo,
    };
    let seasons = Array.isArray(item.seasons) ? item.seasons : [];
    const hKey = global.TvproStorage ? global.TvproStorage.favoriteKey(item.kind, item.id) : (item.kind[0] + ':' + item.id);
    const watch = () => library.history?.[hKey] || {};

    overlay.replaceChildren();
    const card = document.createElement('div');
    card.className = 'tv-detail-card';

    const top = document.createElement('div');
    top.className = 'tv-detail-top';

    const poster = document.createElement('div');
    poster.className = 'tv-detail-poster';
    paintLogo(poster, detail.poster, item.name);

    const copy = document.createElement('div');
    const title = document.createElement('h2');
    title.className = 'tv-detail-title';
    title.dir = 'auto';
    title.textContent = item.name;
    const meta = document.createElement('div');
    meta.className = 'tv-hero__meta';
    const plot = document.createElement('p');
    plot.className = 'tv-detail-plot';
    plot.dir = 'auto';
    const actions = document.createElement('div');
    actions.className = 'tv-detail-actions';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'tv-btn tv-btn--primary';
    playBtn.setAttribute('data-focusable', 'true');
    const canResume = !isSeries && Number(watch().position) > 5 && Number(watch().duration) - Number(watch().position) > 15;
    playBtn.textContent = canResume ? '▶ ' + tr('متابعة المشاهدة', 'Resume') : '▶ ' + tr('تشغيل الآن', 'Play Now');
    playBtn.addEventListener('click', () => {
      if (!isSeries) global.TvPlayer.openSingle(item, library);
    });

    const favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'tv-btn';
    favBtn.setAttribute('data-focusable', 'true');
    const syncFav = () => {
      const on = isFavorite(item);
      favBtn.textContent = (on ? '♥ ' : '♡ ') + (on ? tr('في المفضلة', 'In Favorites') : tr('أضف للمفضلة', 'Add to Favorites'));
    };
    syncFav();
    favBtn.addEventListener('click', async () => { await toggleFavorite(item); syncFav(); });

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'tv-btn';
    backBtn.setAttribute('data-focusable', 'true');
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
    setAmbient(detail.backdrop);

    function paintMeta() {
      meta.replaceChildren();
      const fmtDur = (s) => (Number(s) > 0 ? (Math.floor(s / 3600) ? Math.floor(s / 3600) + 'h ' : '') + Math.floor((s % 3600) / 60) + 'm' : null);
      [
        Number(item.rating) > 0 ? '★ ' + item.rating : null,
        detail.year,
        detail.genre,
        fmtDur(detail.duration),
      ].filter(Boolean).forEach((v) => {
        const s = document.createElement('span');
        s.className = 'tv-hero__chip';
        s.textContent = v;
        meta.appendChild(s);
      });
      plot.textContent = detail.plot || tr('لا يوجد وصف متاح لهذا العنوان من المصدر.', 'No synopsis available from provider.');
    }
    paintMeta();

    function close() {
      overlay.hidden = true;
      overlay.replaceChildren();
      unsub();
      detailCloseFn = null;
      if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus);
      else global.TvSpatial.ensureFocus();
    }
    detailCloseFn = close;

    const unsub = global.TvSpatial.onAction((action) => {
      if (!document.getElementById('tvPlayerLayer')?.hidden) return false;
      if (action === 'back') { close(); return true; }
      return false;
    });

    global.TvSpatial.focus(playBtn);

    // Series Seasons & Episodes
    if (isSeries) {
      let selectedSeasonIdx = 0;
      const keyFor = (ep, s) => String(ep.id ?? ep.xt?.id ?? (s.number + ':' + ep.number));

      function playEpisode(sIdx, eIdx) {
        const valid = seasons.filter((s) => Array.isArray(s.episodes) && s.episodes.length);
        const s = valid[sIdx];
        const ep = s?.episodes?.[eIdx];
        if (!s || !ep) return;
        const hasNextInSeason = eIdx + 1 < s.episodes.length;
        const hasNextSeason = !hasNextInSeason && sIdx + 1 < valid.length;
        const nextFn = hasNextInSeason
          ? () => playEpisode(sIdx, eIdx + 1)
          : hasNextSeason
            ? () => playEpisode(sIdx + 1, 0)
            : null;
        global.TvPlayer.openSingle(
          {
            ...item,
            name: item.name + ' — ' + tr('موسم ', 'S') + s.number + ' · ' + tr('حلقة ', 'E') + ep.number,
            episodeId: keyFor(ep, s),
            xt: ep.xt,
            url: ep.url,
          },
          library,
          { nextEpisode: nextFn }
        );
      }

      function renderEpisodes() {
        epSection.replaceChildren();
        const valid = seasons.filter((s) => Array.isArray(s.episodes) && s.episodes.length);
        if (!valid.length) {
          epSection.innerHTML = '<div class="tv-empty"><strong>' + tr('لا توجد حلقات متاحة حاليًا', 'No episodes available') + '</strong></div>';
          return;
        }
        const recentEp = watch().episodeId;
        if (recentEp) {
          const found = valid.findIndex((s) => s.episodes.some((e) => keyFor(e, s) === String(recentEp)));
          if (found >= 0) selectedSeasonIdx = found;
        }

        const seasonBar = document.createElement('div');
        seasonBar.className = 'tv-catalog-toolbar';
        valid.forEach((s, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'tv-chip' + (i === selectedSeasonIdx ? ' is-active' : '');
          b.setAttribute('data-focusable', 'true');
          b.textContent = tr('الموسم ', 'Season ') + s.number + ' (' + s.episodes.length + ')';
          b.addEventListener('click', () => {
            selectedSeasonIdx = i;
            renderEpisodes();
            const firstEp = epSection.querySelector('.tv-ep-card');
            if (firstEp) global.TvSpatial.focus(firstEp);
          });
          seasonBar.appendChild(b);
        });

        const grid = document.createElement('div');
        grid.className = 'tv-episodes-grid';
        const activeSeason = valid[selectedSeasonIdx] || valid[0];
        activeSeason.episodes.forEach((ep, eIdx) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'tv-ep-card';
          b.setAttribute('data-focusable', 'true');
          const hist = watch().episodes?.[keyFor(ep, activeSeason)];
          const pct = hist && hist.duration > 0 ? Math.min(100, Math.round((hist.position / hist.duration) * 100)) : 0;
          b.innerHTML =
            '<span class="tv-ep-num">' + (ep.number || eIdx + 1) + '</span>' +
            '<span class="tv-ep-copy"><div class="tv-ep-title"></div><div class="tv-ep-meta"></div>' +
            (pct > 0 ? '<div class="tv-ep-bar"><span style="width:' + pct + '%"></span></div>' : '') +
            '</span>';
          b.querySelector('.tv-ep-title').textContent = ep.title || (tr('الحلقة ', 'Episode ') + (ep.number || eIdx + 1));
          b.querySelector('.tv-ep-meta').textContent = ep.duration ? Math.round(ep.duration / 60) + ' ' + tr('دقيقة', 'min') : tr('تشغيل', 'Play');
          b.addEventListener('click', () => playEpisode(selectedSeasonIdx, eIdx));
          grid.appendChild(b);
        });

        epSection.append(seasonBar, grid);
        const startIdx = Math.max(0, activeSeason.episodes.findIndex((e) => keyFor(e, activeSeason) === String(recentEp)));
        playBtn.textContent = recentEp ? '▶ ' + tr('متابعة المشاهدة', 'Continue Watching') : '▶ ' + tr('شاهد الحلقة 1', 'Watch Episode 1');
        playBtn.onclick = () => playEpisode(selectedSeasonIdx, startIdx);
      }

      if (seasons.some((s) => s.episodes?.length)) {
        renderEpisodes();
      } else if (isXtream) {
        epSection.innerHTML = '<div class="tv-empty"><span class="tv-spinner"></span><span>' + tr('جارٍ جلب المواسم والحلقات…', 'Loading seasons & episodes…') + '</span></div>';
        try {
          const sid = item.xtSeriesId ?? item.xt?.id ?? (/^s:\d+$/.test(String(item.id)) ? String(item.id).slice(2) : null);
          if (sid) {
            seasons = await global.TvproXtream.getSeriesInfo(library.secret, sid);
            if (!overlay.hidden) renderEpisodes();
          }
        } catch (_) {
          if (!overlay.hidden) epSection.innerHTML = '<div class="tv-empty"><strong>' + tr('تعذّر جلب الحلقات من المزود', 'Could not load episodes') + '</strong></div>';
        }
      } else {
        epSection.innerHTML = '<div class="tv-empty"><strong>' + tr('لا توجد حلقات في هذه القائمة', 'No episodes in playlist') + '</strong></div>';
      }
    }

    // Async metadata enrichment (Xtream VOD info + optional TMDB)
    try {
      const movieRef = global.TvproCatalog?.streamRef(item, library.xtream);
      if (item.kind === 'movie' && movieRef?.kind === 'movie' && library.xtream) {
        const d = await global.TvproXtream.getVodInfo(library.xtream, movieRef.id);
        detail = { ...detail, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined && v !== '')) };
        if (!overlay.hidden) {
          paintMeta();
          if (d.poster) paintLogo(poster, d.poster, item.name);
        }
      }
      if (global.TvproTmdb && await global.TvproTmdb.isConfigured() && (!detail.plot || !detail.poster)) {
        const extra = await global.TvproTmdb.enrich(item.kind, item.name, detail.year);
        if (extra && !overlay.hidden) {
          if (!detail.plot && extra.plot) detail.plot = extra.plot;
          if (!detail.year && extra.year) detail.year = extra.year;
          if (!detail.poster && extra.poster) { detail.poster = extra.poster; paintLogo(poster, extra.poster, item.name); }
          paintMeta();
        }
      }
    } catch (_) {}
  }

  /* ========================================================================
     VIEW 1: HOME (Dynamic Cinema Hero + Quick Actions + Smart Rails)
     ======================================================================== */
  function renderHome(root) {
    setHints([
      ['▲▼◀▶', tr('تنقل', 'Navigate')],
      ['OK', tr('تشغيل / فتح', 'Play / Open')],
      ['/', tr('بحث سريع', 'Search')],
      ['', tr('وضع القناتين', 'Dual View'), 'yellow'],
    ]);

    const latest = (arr) => (arr || []).slice().sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
    const channels = visibleChannels();
    const movies = latest(library.movies);
    const series = latest(library.series);
    const anime = latest(library.anime);

    const heroSeed = movies.find((m) => m.logo) || series.find((s) => s.logo) || movies[0] || channels[0];

    // Hero Stage
    const hero = document.createElement('section');
    hero.className = 'tv-hero';
    hero.innerHTML =
      '<div class="tv-hero__bg" id="tvHeroBg"></div>' +
      '<div class="tv-hero__content">' +
      '  <div class="tv-hero__eyebrow" id="tvHeroEyebrow"></div>' +
      '  <h2 class="tv-hero__title" id="tvHeroTitle"></h2>' +
      '  <div class="tv-hero__meta" id="tvHeroMeta"></div>' +
      '  <p class="tv-hero__plot" id="tvHeroPlot"></p>' +
      '  <div class="tv-hero__actions">' +
      '    <button type="button" class="tv-btn tv-btn--primary" id="tvHeroPlay" data-focusable="true">▶ ' + tr('تشغيل الآن', 'Play Now') + '</button>' +
      '    <button type="button" class="tv-btn" id="tvHeroMore" data-focusable="true">' + tr('التفاصيل', 'Details') + '</button>' +
      '    <button type="button" class="tv-btn" id="tvHeroDual" data-focusable="true">⊞ ' + tr('قناتين معًا', 'Dual View') + '</button>' +
      '  </div>' +
      '</div>' +
      '<div class="tv-hero__art"><div class="tv-hero__poster" id="tvHeroPoster"></div></div>';
    root.appendChild(hero);

    let heroItem = heroSeed;
    function updateHero(item) {
      if (!item) return;
      heroItem = item;
      const isCh = item.kind === 'channel';
      hero.querySelector('#tvHeroEyebrow').textContent = isCh
        ? '● ' + tr('بث مباشر الآن', 'LIVE CHANNEL')
        : item.kind === 'movie'
          ? '✦ ' + tr('فيلم مميز من مكتبتك', 'FEATURED MOVIE')
          : '✦ ' + tr('مسلسل مميز من مكتبتك', 'FEATURED SERIES');
      hero.querySelector('#tvHeroTitle').textContent = item.name;
      const metaEl = hero.querySelector('#tvHeroMeta');
      metaEl.replaceChildren();
      [
        isCh && item.number != null ? '#' + item.number : null,
        Number(item.rating) > 0 ? '★ ' + item.rating : null,
        item.year,
        item.genre || item.group,
      ].filter(Boolean).forEach((v) => {
        const c = document.createElement('span');
        c.className = 'tv-hero__chip';
        c.textContent = v;
        metaEl.appendChild(c);
      });
      hero.querySelector('#tvHeroPlot').textContent = item.plot || (isCh
        ? tr('بث مباشر فوري عبر مشغل TV Pro الذكي مع دعم التبديل السريع والشاشة المقسمة.', 'Instant live streaming powered by TV Pro with fast channel zapping and Dual View.')
        : tr('استمتع بالمشاهدة بدقة عالية وتجربة سينمائية مصممة لشاشات التلفاز.', 'Cinema-grade streaming tailored for your big screen.'));

      const posterBox = hero.querySelector('#tvHeroPoster');
      posterBox.className = 'tv-hero__poster' + (isCh ? ' is-channel' : '');
      paintLogo(posterBox, item.logo, item.name);

      const bg = hero.querySelector('#tvHeroBg');
      const bgUrl = item.backdrop || item.logo;
      if (bgUrl && /^https:\/\//i.test(bgUrl)) {
        bg.style.backgroundImage = 'url("' + bgUrl.replace(/"/g, '%22') + '")';
        bg.style.opacity = '0.32';
      } else {
        bg.style.opacity = '0';
      }
      setAmbient(bgUrl);
    }

    hero.querySelector('#tvHeroPlay').addEventListener('click', () => {
      if (!heroItem) return;
      if (heroItem.kind === 'movie' || heroItem.kind === 'channel') global.TvPlayer.openSingle(heroItem, library);
      else openDetail(heroItem);
    });
    hero.querySelector('#tvHeroMore').addEventListener('click', () => openItem(heroItem));
    hero.querySelector('#tvHeroDual').addEventListener('click', () => navigate('dual'));

    if (heroSeed) updateHero(heroSeed);

    // Quick Action Strip
    const quick = document.createElement('div');
    quick.className = 'tv-quickbar';
    const quickItems = [
      { nav: 'live', title: tr('البث المباشر', 'Live TV'), sub: channels.length + ' ' + tr('قناة متاحة', 'channels'), icon: '<rect x="2.5" y="5" width="19" height="13" rx="2.5"/><path d="M8 21h8"/>' },
      { nav: 'dual', title: tr('تشغيل قناتين معًا', 'Dual-Screen TV'), sub: tr('شاشة مقسمة ومباراتين معًا', 'Watch 2 channels at once'), icon: '<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="M12 4.5v15"/>' },
      { nav: 'search', title: tr('بحث سريع بالريموت', 'Remote Search'), sub: tr('لوحة مفاتيح عربي وإنجليزي', 'Built-in AR / EN keyboard'), icon: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>' },
      { nav: 'settings', title: tr('إدارة الاشتراك', 'Subscription'), sub: library.source === 'real' ? library.playlistName : tr('أضف Xtream أو M3U', 'Add Xtream or M3U'), icon: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>' },
    ];
    quickItems.forEach((q) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tv-quick-card';
      b.setAttribute('data-focusable', 'true');
      b.innerHTML =
        '<span class="tv-quick-card__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + q.icon + '</svg></span>' +
        '<div><div class="tv-quick-card__title"></div><div class="tv-quick-card__sub"></div></div>';
      b.querySelector('.tv-quick-card__title').textContent = q.title;
      b.querySelector('.tv-quick-card__sub').textContent = q.sub;
      b.addEventListener('click', () => navigate(q.nav));
      quick.appendChild(b);
    });
    root.appendChild(quick);

    // Helper to add horizontal rail
    function addRail(titleText, items, opts) {
      if (!items || !items.length) return;
      const sec = document.createElement('section');
      sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title"></h3><span class="tv-section__count"></span></div><div class="tv-rail-row"></div>';
      sec.querySelector('.tv-section__title').textContent = titleText;
      sec.querySelector('.tv-section__count').textContent = items.length + ' ' + tr('عنصر', 'items');
      const row = sec.querySelector('.tv-rail-row');
      items.forEach((it) => {
        const card = buildCard(it, { ...opts, onFocus: updateHero });
        row.appendChild(card);
      });
      root.appendChild(sec);
    }

    // Continue watching
    const histEntries = Object.values(library.history || {})
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((h) => ({ item: resolveItem(h.kind, h.itemId), progress: h.duration > 0 ? h.position / h.duration : 0 }))
      .filter((x) => x.item)
      .slice(0, 14);
    if (histEntries.length) {
      const sec = document.createElement('section');
      sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title">' + tr('متابعة المشاهدة', 'Continue Watching') + '</h3></div><div class="tv-rail-row"></div>';
      const row = sec.querySelector('.tv-rail-row');
      histEntries.forEach(({ item, progress }) => row.appendChild(buildCard(item, { wide: true, progress, onFocus: updateHero })));
      root.appendChild(sec);
    }

    // Favorite channels
    const favItems = Object.values(library.favorites || {})
      .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
      .map((f) => resolveItem(f.kind, f.key.slice(2)))
      .filter(Boolean);
    addRail(tr('القنوات المفضلة', 'Favorite Channels'), favItems.filter((i) => i.kind === 'channel').slice(0, 18), { channel: true });
    addRail(tr('مباشر الآن', 'Live TV Now'), channels.slice(0, 20), { channel: true });
    addRail(tr('أفلام أضيفت حديثًا', 'Recently Added Movies'), movies.slice(0, 20));
    addRail(tr('مسلسلات أضيفت حديثًا', 'Recently Added Series'), series.slice(0, 20));
    addRail(tr('الأنمي', 'Anime'), anime.slice(0, 20));
    addRail(tr('مفضلتك', 'Your Favorites'), favItems.filter((i) => i.kind !== 'channel').slice(0, 20));
  }

  /* ========================================================================
     VIEW 2: LIVE TV (3-Column TiviMate Pro TV Workspace)
     ======================================================================== */
  function renderLive(root) {
    setHints([
      ['▲▼◀▶', tr('التصنيفات والقنوات', 'Categories & Channels')],
      ['OK', tr('معاينة / ملء الشاشة', 'Preview / Fullscreen')],
      ['0-9', tr('انتقال برقم القناة', 'Jump by Channel #')],
      ['', tr('قناتين معًا', 'Dual View'), 'yellow'],
    ]);

    const allCh = visibleChannels();
    const hiddenList = (library.channels || []).filter((c) => library.hiddenChannels?.[c.id]);
    const catMap = new Map();
    allCh.forEach((c) => {
      const g = c.genre || c.group || tr('عام', 'General');
      if (!catMap.has(g)) catMap.set(g, []);
      catMap.get(g).push(c);
    });
    const categories = [...catMap.keys()].sort((a, b) => a.localeCompare(b));

    let activeCat = '__ALL__';
    let selectedCh = allCh[0] || null;
    let previewToken = 0;

    const wrap = document.createElement('div');
    wrap.className = 'tv-live-layout';

    // Col 1: Categories
    const catPanel = document.createElement('div');
    catPanel.className = 'tv-panel';
    catPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('التصنيفات', 'Categories') + '</h2><span>' + categories.length + '</span></div><div class="tv-panel__list" id="tvLiveCats"></div>';

    // Col 2: Channels
    const chPanel = document.createElement('div');
    chPanel.className = 'tv-panel';
    chPanel.innerHTML = '<div class="tv-panel__head"><h2 id="tvLiveCatTitle">' + tr('كل القنوات', 'All Channels') + '</h2><span id="tvLiveChCount">0</span></div><div class="tv-panel__list" id="tvLiveChList"></div>';

    // Col 3: Preview + Actions + EPG
    const prevPanel = document.createElement('div');
    prevPanel.className = 'tv-panel tv-live-preview';
    prevPanel.innerHTML =
      '<div class="tv-preview-box">' +
      '  <video id="tvMiniVideo" playsinline autoplay muted></video>' +
      '  <div class="tv-preview-placeholder" id="tvMiniPlaceholder"><div class="tv-preview-logo" id="tvMiniLogo"></div><strong id="tvMiniHint"></strong></div>' +
      '  <span class="tv-preview-status"><i></i><span id="tvMiniState">' + tr('جاهز للتشغيل', 'Ready') + '</span></span>' +
      '</div>' +
      '<div><h3 class="tv-preview-title" id="tvPrevTitle">—</h3><div class="tv-preview-meta" id="tvPrevMeta"></div></div>' +
      '<div class="tv-preview-actions">' +
      '  <button type="button" class="tv-btn tv-btn--primary" id="tvPrevPlay" data-focusable="true">▶ ' + tr('ملء الشاشة', 'Fullscreen') + '</button>' +
      '  <button type="button" class="tv-btn" id="tvPrevDual" data-focusable="true">⊞ ' + tr('مع قناة ثانية', 'Dual View') + '</button>' +
      '  <button type="button" class="tv-btn" id="tvPrevFav" data-focusable="true">♡ ' + tr('المفضلة', 'Favorite') + '</button>' +
      '  <button type="button" class="tv-btn" id="tvPrevHide" data-focusable="true">' + tr('إخفاء القناة', 'Hide') + '</button>' +
      '</div>' +
      '<div class="tv-preview-epg"><h3>' + tr('دليل البرامج الحالي', 'On Now & Next') + '</h3><div id="tvPrevEpg">' + tr('اختر قناة لعرض جدول البرامج', 'Select a channel for EPG') + '</div></div>';

    wrap.append(catPanel, chPanel, prevPanel);
    root.appendChild(wrap);

    const catListEl = catPanel.querySelector('#tvLiveCats');
    const chListEl = chPanel.querySelector('#tvLiveChList');
    const chCountEl = chPanel.querySelector('#tvLiveChCount');
    const catTitleEl = chPanel.querySelector('#tvLiveCatTitle');
    const miniVideo = prevPanel.querySelector('#tvMiniVideo');
    const miniPh = prevPanel.querySelector('#tvMiniPlaceholder');
    const miniLogo = prevPanel.querySelector('#tvMiniLogo');
    const miniHint = prevPanel.querySelector('#tvMiniHint');
    const miniState = prevPanel.querySelector('#tvMiniState');

    function currentList() {
      if (activeCat === '__FAV__') return allCh.filter((c) => isFavorite(c));
      if (activeCat === '__HIDDEN__') return hiddenList;
      if (activeCat === '__ALL__') return allCh;
      return catMap.get(activeCat) || [];
    }

    function drawCats() {
      catListEl.replaceChildren();
      const rows = [
        { key: '__ALL__', label: tr('كل القنوات', 'All Channels'), count: allCh.length },
        { key: '__FAV__', label: '♥ ' + tr('المفضلة', 'Favorites'), count: allCh.filter((c) => isFavorite(c)).length },
        ...categories.map((g) => ({ key: g, label: g, count: catMap.get(g).length })),
      ];
      if (hiddenList.length) rows.push({ key: '__HIDDEN__', label: tr('القنوات المخفية', 'Hidden'), count: hiddenList.length });

      rows.forEach((r) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-cat-row' + (activeCat === r.key ? ' is-selected' : '');
        b.setAttribute('data-focusable', 'true');
        b.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span><span class="tv-cat-row__count">' + r.count + '</span>';
        b.firstChild.textContent = r.label;
        b.addEventListener('click', () => {
          activeCat = r.key;
          catTitleEl.textContent = r.label;
          drawCats();
          drawChannels();
          const firstCh = chListEl.querySelector('.tv-ch-row');
          if (firstCh) global.TvSpatial.focus(firstCh);
        });
        catListEl.appendChild(b);
      });
    }

    async function selectChannel(ch, openImmediately) {
      if (!ch) return;
      if (openImmediately) {
        stopLivePreview();
        global.TvPlayer.openSingle(ch, library);
        return;
      }
      selectedCh = ch;
      prevPanel.querySelector('#tvPrevTitle').textContent = (ch.number != null ? '#' + ch.number + ' · ' : '') + ch.name;
      prevPanel.querySelector('#tvPrevMeta').textContent = ch.genre || ch.group || tr('بث مباشر', 'Live TV');
      prevPanel.querySelector('#tvPrevFav').textContent = isFavorite(ch) ? '♥ ' + tr('في المفضلة', 'Favorited') : '♡ ' + tr('المفضلة', 'Favorite');
      prevPanel.querySelector('#tvPrevHide').textContent = library.hiddenChannels?.[ch.id] ? tr('إظهار القناة', 'Unhide') : tr('إخفاء القناة', 'Hide');

      paintLogo(miniLogo, ch.logo, ch.name);
      miniPh.hidden = false;
      miniHint.textContent = tr('اضغط OK للتشغيل بملء الشاشة', 'Press OK for Fullscreen');
      miniState.textContent = tr('جاهز', 'Ready');
      setAmbient(ch.logo);

      // Optional live mini-preview if enabled and real playlist
      stopLivePreview();
      const myToken = ++previewToken;
      const autoPrev = localStorage.getItem(PREVIEW_KEY) !== '0';
      if (autoPrev && library.source === 'real') {
        const raw = ch.url || (library.secret?.type === 'xtream' && ch.xt ? global.TvproCatalog.streamUrl(library.xtream, ch.xt, ch.xt.ext) : null);
        if (raw) {
          miniState.textContent = tr('معاينة…', 'Preview…');
          try {
            const routes = await global.TvproGateway.routesFor(raw, global.TvproStream.classify(raw, true) === 'hls' ? 'hls' : 'auto');
            if (myToken !== previewToken || currentView !== 'live') return;
            livePreviewSession = global.TvproStream.create({
              video: miniVideo,
              raw,
              live: true,
              routes,
              onState: (s) => {
                if (myToken !== previewToken) return;
                if (s.phase === 'playing') {
                  miniPh.hidden = true;
                  miniState.textContent = tr('بث مباشر', 'LIVE');
                } else if (s.phase === 'error') {
                  miniPh.hidden = false;
                  miniState.textContent = tr('اضغط ملء الشاشة', 'Open Fullscreen');
                }
              },
            });
            livePreviewSession.start();
          } catch (_) {}
        }
      }

      // Fetch Xtream Short EPG
      const epgEl = prevPanel.querySelector('#tvPrevEpg');
      epgEl.textContent = tr('جارٍ التحقق من البرامج…', 'Checking EPG…');
      const ref = global.TvproCatalog?.streamRef(ch, library.xtream);
      if (library.xtream && ref?.id) {
        try {
          const list = await global.TvproXtream.getShortEpg(library.xtream, ref.id, 4);
          if (myToken !== previewToken) return;
          if (!list.length) {
            epgEl.textContent = tr('لا تتوفر بيانات برامج لهذه القناة', 'No EPG data for this channel');
          } else {
            epgEl.replaceChildren();
            list.slice(0, 4).forEach((p) => {
              const row = document.createElement('div');
              row.className = 'tv-epg-item';
              const tm = p.start_timestamp ? new Date(p.start_timestamp * 1000).toLocaleTimeString(isAr() ? 'ar' : 'en', { hour: '2-digit', minute: '2-digit' }) : '';
              row.innerHTML = '<time></time><span></span>';
              row.firstChild.textContent = tm;
              row.lastChild.textContent = global.TvproXtream.b64(p.title);
              epgEl.appendChild(row);
            });
          }
        } catch (_) {
          if (myToken === previewToken) epgEl.textContent = tr('دليل البرامج غير متاح لهذا المصدر', 'Guide unavailable');
        }
      } else {
        epgEl.textContent = tr('دليل البرامج متاح لاشتراكات Xtream', 'EPG available with Xtream subscriptions');
      }
    }

    function drawChannels() {
      chListEl.replaceChildren();
      const items = currentList();
      chCountEl.textContent = String(items.length);
      if (!items.length) {
        chListEl.innerHTML = '<div class="tv-empty"><strong>' + tr('لا توجد قنوات في هذا القسم', 'No channels here') + '</strong></div>';
        return;
      }

      let rendered = 0;
      const appendBatch = (limit) => {
        const end = Math.min(rendered + limit, items.length);
        for (; rendered < end; rendered++) {
          const ch = items[rendered];
          const row = document.createElement('button');
          row.type = 'button';
          row.className = 'tv-ch-row' + (selectedCh && selectedCh.id === ch.id ? ' is-selected' : '');
          row.setAttribute('data-focusable', 'true');
          row.innerHTML =
            '<span class="tv-ch-row__num">' + (ch.number != null ? '#' + ch.number : '') + '</span>' +
            '<span class="tv-ch-row__logo"></span>' +
            '<span class="tv-ch-row__info"><div class="tv-ch-row__name"></div><div class="tv-ch-row__epg"></div></span>' +
            (isFavorite(ch) ? '<span class="tv-ch-row__heart">♥</span>' : '');
          row.querySelector('.tv-ch-row__name').textContent = ch.name;
          row.querySelector('.tv-ch-row__epg').textContent = ch.genre || ch.group || '';
          paintLogo(row.querySelector('.tv-ch-row__logo'), ch.logo, ch.name);

          row.addEventListener('tv:focus', () => {
            if (!selectedCh || selectedCh.id !== ch.id) {
              chListEl.querySelectorAll('.tv-ch-row.is-selected').forEach((n) => n.classList.remove('is-selected'));
              row.classList.add('is-selected');
              selectChannel(ch, false);
            }
          });
          row.addEventListener('click', () => selectChannel(ch, true));
          chListEl.appendChild(row);
        }
      };

      appendBatch(90);
      if (rendered < items.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'tv-btn';
        more.setAttribute('data-focusable', 'true');
        more.textContent = tr('عرض المزيد من القنوات', 'Load more channels') + ' (' + (items.length - rendered) + ')';
        more.addEventListener('click', () => {
          more.remove();
          appendBatch(120);
          if (rendered < items.length) chListEl.appendChild(more);
        });
        chListEl.appendChild(more);
      }
    }

    prevPanel.querySelector('#tvPrevPlay').addEventListener('click', () => {
      if (selectedCh) { stopLivePreview(); global.TvPlayer.openSingle(selectedCh, library); }
    });
    prevPanel.querySelector('#tvPrevDual').addEventListener('click', () => {
      if (!selectedCh) return;
      stopLivePreview();
      dualSlots[0] = selectedCh;
      global.TvPlayer.openChannelPicker({
        library,
        title: tr('اختر القناة الثانية للشاشة المقسمة', 'Pick 2nd Channel for Dual View'),
        activeId: selectedCh.id,
        onPick: (ch2) => {
          dualSlots[1] = ch2;
          global.TvPlayer.openDual(selectedCh, ch2, library, dualLayout);
        },
      });
    });
    prevPanel.querySelector('#tvPrevFav').addEventListener('click', async () => {
      if (!selectedCh) return;
      await toggleFavorite(selectedCh);
      drawCats();
      drawChannels();
      selectChannel(selectedCh, false);
    });
    prevPanel.querySelector('#tvPrevHide').addEventListener('click', async () => {
      if (!selectedCh) return;
      await toggleHidden(selectedCh);
      navigate('live');
    });

    drawCats();
    drawChannels();
    if (selectedCh) selectChannel(selectedCh, false);
  }

  /* ========================================================================
     VIEW 3: DUAL-SCREEN MULTIVIEW HUB (تشغيل قناتين معًا)
     ======================================================================== */
  function renderDualHub(root) {
    setHints([
      ['▲▼◀▶', tr('اختر القناتين والتخطيط', 'Pick Channels & Layout')],
      ['OK', tr('تشغيل القناتين معًا', 'Launch Dual View')],
    ]);

    initDefaultDualSlots();
    const channels = visibleChannels();

    const intro = document.createElement('div');
    intro.style.marginBottom = '18px';
    intro.innerHTML = '<p style="margin:0;color:var(--tv-muted);font-size:16px;line-height:1.6">' +
      tr('شاهد مباراتين أو قناتين مباشرتين في نفس اللحظة مع تحكم فوري بالصوت والتخطيط بالريموت — اضغط تشغيل للبدء فورًا.',
        'Watch two live channels or matches simultaneously with instant remote audio switching and layout control.') +
      '</p>';
    root.appendChild(intro);

    const hub = document.createElement('div');
    hub.className = 'tv-dual-hub';

    [0, 1].forEach((slot) => {
      const ch = dualSlots[slot];
      const card = document.createElement('div');
      card.className = 'tv-dual-slot-card';
      card.innerHTML =
        '<div class="tv-dual-slot-card__head">' +
        '  <span class="tv-dual-slot-badge">' + (slot === 0 ? tr('الشاشة الأولى ① (الصوت الرئيسي)', 'Screen 1 ① (Primary Audio)') : tr('الشاشة الثانية ②', 'Screen 2 ②')) + '</span>' +
        '</div>' +
        '<div class="tv-dual-slot-preview">' +
        '  <div class="tv-dual-slot-logo" data-el="logo"></div>' +
        '  <div><div class="tv-dual-slot-name" data-el="name"></div><div class="tv-dual-slot-group" data-el="grp"></div></div>' +
        '</div>' +
        '<button type="button" class="tv-btn" data-focusable="true">' + tr('اختر / غيّر القناة', 'Pick / Change Channel') + '</button>';
      card.querySelector('[data-el="name"]').textContent = ch ? ch.name : tr('لم يتم اختيار قناة', 'No channel selected');
      card.querySelector('[data-el="grp"]').textContent = ch ? (ch.genre || ch.group || tr('بث مباشر', 'Live TV')) : tr('اضغط لاختيار قناة', 'Press to select');
      paintLogo(card.querySelector('[data-el="logo"]'), ch?.logo, ch?.name || ('#' + (slot + 1)));
      card.querySelector('button').addEventListener('click', () => {
        global.TvPlayer.openChannelPicker({
          library,
          title: slot === 0 ? tr('اختر القناة الأولى', 'Select Channel 1') : tr('اختر القناة الثانية', 'Select Channel 2'),
          activeId: dualSlots[slot]?.id,
          onPick: (picked) => {
            dualSlots[slot] = picked;
            renderView('dual');
          },
        });
      });
      hub.appendChild(card);
    });
    root.appendChild(hub);

    // Layout selector
    const layouts = document.createElement('div');
    layouts.className = 'tv-dual-layouts';
    const layoutSpecs = [
      { id: 'split', cls: 'tv-layout-diagram--split', title: tr('شاشة مقسمة 50 / 50', '50 / 50 Side-by-Side'), sub: tr('قناتان متساويتان جنبًا إلى جنب', 'Two equal channels side by side') },
      { id: 'focus', cls: 'tv-layout-diagram--focus', title: tr('رئيسية + جانبية 70 / 30', '70 / 30 Focus Split'), sub: tr('شاشة كبيرة للحدث الأهم + شاشة جانبية', 'Large primary + side companion') },
      { id: 'pip', cls: 'tv-layout-diagram--pip', title: tr('صورة داخل صورة (PiP)', 'Picture-in-Picture'), sub: tr('قناة بملء الشاشة + قناة مصغّرة بالزاوية', 'Fullscreen + floating corner screen') },
    ];
    layoutSpecs.forEach((l) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tv-layout-option' + (dualLayout === l.id ? ' is-active' : '');
      b.setAttribute('data-focusable', 'true');
      b.innerHTML =
        '<div class="tv-layout-diagram ' + l.cls + '"><i></i><i></i></div>' +
        '<div><div style="font-size:16px;font-weight:800">' + l.title + '</div><small style="color:var(--tv-muted);font-size:13px">' + l.sub + '</small></div>';
      b.addEventListener('click', () => {
        dualLayout = l.id;
        renderView('dual');
      });
      layouts.appendChild(b);
    });
    root.appendChild(layouts);

    // Launch Button Row
    const launchBar = document.createElement('div');
    launchBar.style.display = 'flex'; launchBar.style.gap = '14px'; launchBar.style.marginBottom = '26px';
    const launchBtn = document.createElement('button');
    launchBtn.type = 'button';
    launchBtn.className = 'tv-btn tv-btn--primary';
    launchBtn.style.height = '56px'; launchBtn.style.padding = '0 34px'; launchBtn.style.fontSize = '18px';
    launchBtn.setAttribute('data-focusable', 'true');
    launchBtn.textContent = '▶ ' + tr('تشغيل القناتين الآن معًا', 'Launch Both Channels Now');
    launchBtn.addEventListener('click', () => {
      const a = dualSlots[0] || channels[0];
      const b = dualSlots[1] || channels[1] || channels[0];
      if (!a) { toast(tr('لا توجد قنوات متاحة', 'No channels available')); return; }
      global.TvPlayer.openDual(a, b, library, dualLayout);
    });

    const swapBtn = document.createElement('button');
    swapBtn.type = 'button';
    swapBtn.className = 'tv-btn';
    swapBtn.style.height = '56px';
    swapBtn.setAttribute('data-focusable', 'true');
    swapBtn.textContent = '⇄ ' + tr('تبديل القناتين', 'Swap Channels');
    swapBtn.addEventListener('click', () => {
      dualSlots = [dualSlots[1], dualSlots[0]];
      renderView('dual');
    });
    launchBar.append(launchBtn, swapBtn);
    root.appendChild(launchBar);

    // Quick Pick Channels Rail
    if (channels.length) {
      const sec = document.createElement('section');
      sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title">' + tr('اختر بسرعة للشاشة الثانية', 'Quick Pick for Screen 2') + '</h3></div><div class="tv-rail-row"></div>';
      const row = sec.querySelector('.tv-rail-row');
      channels.slice(0, 18).forEach((ch) => {
        row.appendChild(buildCard(ch, {
          channel: true,
          onClick: () => {
            dualSlots[1] = ch;
            global.TvPlayer.openDual(dualSlots[0] || channels[0], ch, library, dualLayout);
          },
        }));
      });
      root.appendChild(sec);
    }
  }

  /* ========================================================================
     VIEW 4: CATALOG GRID (Movies / Series / Anime)
     ======================================================================== */
  function renderCatalog(root, kind) {
    setHints([
      ['▲▼◀▶', tr('تصفح التصنيفات والملصقات', 'Browse Categories & Posters')],
      ['OK', tr('التفاصيل والتشغيل', 'Details & Play')],
    ]);

    const sourceList = kind === 'movies' ? library.movies : kind === 'series' ? library.series : library.anime;
    const catMap = new Map();
    sourceList.forEach((it) => {
      const g = it.genre || it.group || tr('أخرى', 'Other');
      if (!catMap.has(g)) catMap.set(g, []);
      catMap.get(g).push(it);
    });
    const categories = [...catMap.keys()].sort((a, b) => a.localeCompare(b));

    let activeCat = '__ALL__';
    let sortMode = 'newest';
    let favOnly = false;

    const shell = document.createElement('div');
    shell.className = 'tv-catalog-shell';

    const catPanel = document.createElement('div');
    catPanel.className = 'tv-panel';
    catPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('الأقسام', 'Categories') + '</h2><span>' + categories.length + '</span></div><div class="tv-panel__list" id="tvCatList"></div>';

    const mainCol = document.createElement('div');
    mainCol.className = 'tv-catalog-main';
    mainCol.innerHTML = '<div class="tv-catalog-toolbar" id="tvCatToolbar"></div><div class="tv-grid" id="tvCatGrid"></div>';

    shell.append(catPanel, mainCol);
    root.appendChild(shell);

    const catListEl = catPanel.querySelector('#tvCatList');
    const toolbarEl = mainCol.querySelector('#tvCatToolbar');
    const gridEl = mainCol.querySelector('#tvCatGrid');

    function filtered() {
      let arr = activeCat === '__ALL__' ? sourceList.slice() : (catMap.get(activeCat) || []).slice();
      if (favOnly) arr = arr.filter((i) => isFavorite(i));
      if (sortMode === 'az') arr.sort((a, b) => String(a.name).localeCompare(String(b.name)));
      else arr.sort((a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || (Number(b.year) || 0) - (Number(a.year) || 0));
      return arr;
    }

    function drawToolbar() {
      toolbarEl.replaceChildren();
      const addChip = (label, active, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-chip' + (active ? ' is-active' : '');
        b.setAttribute('data-focusable', 'true');
        b.textContent = label;
        b.addEventListener('click', fn);
        toolbarEl.appendChild(b);
      };
      addChip(tr('الأحدث', 'Newest'), sortMode === 'newest', () => { sortMode = 'newest'; drawToolbar(); drawGrid(); });
      addChip(tr('أبجديًا A-Z', 'A-Z'), sortMode === 'az', () => { sortMode = 'az'; drawToolbar(); drawGrid(); });
      addChip('♥ ' + tr('المفضلة فقط', 'Favorites Only'), favOnly, () => { favOnly = !favOnly; drawToolbar(); drawGrid(); });
      addChip('🔍 ' + tr('بحث بالريموت', 'Remote Search'), false, () => navigate('search'));
    }

    function drawCats() {
      catListEl.replaceChildren();
      const rows = [
        { key: '__ALL__', label: tr('الكل', 'All'), count: sourceList.length },
        ...categories.map((g) => ({ key: g, label: g, count: catMap.get(g).length })),
      ];
      rows.forEach((r) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-cat-row' + (activeCat === r.key ? ' is-selected' : '');
        b.setAttribute('data-focusable', 'true');
        b.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span><span class="tv-cat-row__count">' + r.count + '</span>';
        b.firstChild.textContent = r.label;
        b.addEventListener('click', () => {
          activeCat = r.key;
          drawCats();
          drawGrid();
          const first = gridEl.querySelector('.tv-card');
          if (first) global.TvSpatial.focus(first);
        });
        catListEl.appendChild(b);
      });
    }

    function drawGrid() {
      gridEl.replaceChildren();
      const items = filtered();
      if (!items.length) {
        gridEl.innerHTML = '<div class="tv-empty" style="grid-column:1/-1"><strong>' + tr('لا توجد نتائج في هذا القسم', 'No items found') + '</strong></div>';
        return;
      }
      let rendered = 0;
      const appendBatch = (limit) => {
        const end = Math.min(rendered + limit, items.length);
        for (; rendered < end; rendered++) gridEl.appendChild(buildCard(items[rendered]));
      };
      appendBatch(48);
      if (rendered < items.length) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'tv-btn';
        more.style.gridColumn = '1 / -1';
        more.style.justifySelf = 'center';
        more.setAttribute('data-focusable', 'true');
        more.textContent = tr('عرض المزيد', 'Load more') + ' (' + (items.length - rendered) + ')';
        more.addEventListener('click', () => {
          more.remove();
          appendBatch(60);
          if (rendered < items.length) gridEl.appendChild(more);
        });
        gridEl.appendChild(more);
      }
    }

    drawCats();
    drawToolbar();
    drawGrid();
  }

  /* ========================================================================
     VIEW 5: SEARCH WITH BUILT-IN REMOTE KEYBOARD
     ======================================================================== */
  function readRecentSearches() {
    try { return JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]').slice(0, 6); } catch (_) { return []; }
  }
  function pushRecentSearch(q) {
    const clean = String(q || '').trim();
    if (clean.length < 2) return;
    const list = [clean, ...readRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    try { localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function renderSearch(root) {
    setHints([
      ['▲▼◀▶', tr('اختر الحروف بالريموت', 'Pick Letters with Remote')],
      ['OK', tr('كتابة / تشغيل النتيجة', 'Type / Open Result')],
      ['↺', tr('رجوع للرئيسية', 'Back to Home')],
    ]);

    let query = '';
    let activeTab = 'all';

    const layout = document.createElement('div');
    layout.className = 'tv-search-layout';

    const left = document.createElement('div');
    left.className = 'tv-search-left';
    left.innerHTML =
      '<div class="tv-search-display">' +
      '  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>' +
      '  <input type="text" id="tvSearchInput" class="tv-search-input" placeholder="' + tr('ابحث عن قناة، فيلم، مسلسل…', 'Search channel, movie, series…') + '">' +
      '</div>' +
      '<div id="tvSearchKbdHost"></div>' +
      '<div class="tv-quick-chips" id="tvQuickSearchChips"></div>';

    const right = document.createElement('div');
    right.className = 'tv-search-right';
    right.innerHTML = '<div class="tv-search-tabs" id="tvSearchTabs"></div><div class="tv-search-results" id="tvSearchResults"></div>';

    layout.append(left, right);
    root.appendChild(layout);

    const inputEl = left.querySelector('#tvSearchInput');
    const kbdHost = left.querySelector('#tvSearchKbdHost');
    const chipsEl = left.querySelector('#tvQuickSearchChips');
    const tabsEl = right.querySelector('#tvSearchTabs');
    const resultsEl = right.querySelector('#tvSearchResults');

    const kbd = global.TvKeyboard.mount(kbdHost, {
      initialMode: isAr() ? 'ar' : 'en',
      value: '',
      submitLabel: tr('بحث ▶', 'Go ▶'),
      onChange: (val) => {
        query = val;
        inputEl.value = val;
        runSearch();
      },
      onSubmit: (val) => {
        query = val;
        pushRecentSearch(val);
        drawChips();
        runSearch();
        const firstResult = resultsEl.querySelector('.tv-card');
        if (firstResult) global.TvSpatial.focus(firstResult);
      },
    });

    inputEl.addEventListener('input', () => {
      query = inputEl.value;
      kbd.setValue(query);
      runSearch();
    });

    function drawChips() {
      chipsEl.replaceChildren();
      const recent = readRecentSearches();
      const quickSuggestions = ['beIN', 'MBC', 'SSC', '4K', '2025', tr('رياضة', 'Sport'), tr('أكشن', 'Action'), tr('أطفال', 'Kids')];
      const combined = [...new Set([...recent, ...quickSuggestions])].slice(0, 10);
      const lbl = document.createElement('div');
      lbl.className = 'tv-quick-chips__label';
      lbl.textContent = recent.length ? tr('عمليات بحث سريعة وأخيرة:', 'Recent & quick searches:') : tr('اقتراحات بحث سريعة:', 'Quick searches:');
      chipsEl.appendChild(lbl);

      combined.forEach((word) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-chip';
        b.setAttribute('data-focusable', 'true');
        b.textContent = word;
        b.addEventListener('click', () => {
          query = word;
          inputEl.value = word;
          kbd.setValue(word);
          runSearch();
        });
        chipsEl.appendChild(b);
      });
    }

    function runSearch() {
      const q = query.trim().toLowerCase();
      const match = (it) => !q
        || String(it.name || '').toLowerCase().includes(q)
        || String(it.group || it.genre || '').toLowerCase().includes(q)
        || String(it.year || '').includes(q)
        || String(it.number || '') === q;

      const chs = visibleChannels().filter(match);
      const movs = library.movies.filter(match);
      const sers = library.series.filter(match);
      const anis = library.anime.filter(match);
      const seen = new Set();
      const uniqueAll = [...chs, ...movs, ...sers, ...anis].filter((x) => {
        const k = x.kind + ':' + x.id;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const all = q ? uniqueAll.slice(0, 60) : [...chs.slice(0, 12), ...movs.slice(0, 12), ...sers.slice(0, 12)];

      const buckets = { all, channel: chs, movie: movs, series: sers, anime: anis };
      const tabDefs = [
        ['all', tr('الكل', 'All'), uniqueAll.length],
        ['channel', tr('قنوات', 'Live'), chs.length],
        ['movie', tr('أفلام', 'Movies'), movs.length],
        ['series', tr('مسلسلات', 'Series'), sers.length],
        ['anime', tr('أنمي', 'Anime'), anis.length],
      ];

      tabsEl.replaceChildren();
      tabDefs.forEach(([id, label, cnt]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-chip' + (activeTab === id ? ' is-active' : '');
        b.setAttribute('data-focusable', 'true');
        b.textContent = label + ' (' + cnt + ')';
        b.addEventListener('click', () => { activeTab = id; runSearch(); });
        tabsEl.appendChild(b);
      });

      resultsEl.replaceChildren();
      const list = (buckets[activeTab] || []).slice(0, 60);
      if (!list.length) {
        resultsEl.innerHTML = '<div class="tv-empty" style="grid-column:1/-1"><strong>' + tr('لا توجد نتائج مطابقة', 'No matching results') + '</strong><span>' + tr('جرّب كلمة أخرى أو بدّل اللغة في لوحة المفاتيح', 'Try another keyword or switch keyboard language') + '</span></div>';
        return;
      }

      list.forEach((it) => {
        const card = buildCard(it, {
          channel: it.kind === 'channel',
          onClick: () => {
            if (query.trim()) pushRecentSearch(query);
            openItem(it);
          },
        });
        resultsEl.appendChild(card);
      });
    }

    drawChips();
    runSearch();
  }

  /* ========================================================================
     VIEW 6: FAVORITES HUB
     ======================================================================== */
  function renderFavorites(root) {
    setHints([['▲▼◀▶', tr('تنقل', 'Navigate')], ['OK', tr('تشغيل', 'Play')]]);
    const favItems = Object.values(library.favorites || {})
      .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))
      .map((f) => resolveItem(f.kind, f.key.slice(2)))
      .filter(Boolean);

    if (!favItems.length) {
      root.innerHTML = '<div class="tv-empty"><strong>' + tr('المفضلة فارغة حاليًا', 'No Favorites Yet') + '</strong><span>' + tr('أضف قنواتك وأفلامك المفضلة للوصول إليها بسرعة من هنا.', 'Add favorite channels, movies, and series to access them quickly here.') + '</span></div>';
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'tv-btn tv-btn--primary'; btn.setAttribute('data-focusable', 'true');
      btn.textContent = tr('تصفح البث المباشر', 'Browse Live TV');
      btn.addEventListener('click', () => navigate('live'));
      root.firstChild.appendChild(btn);
      return;
    }

    const favCh = favItems.filter((i) => i.kind === 'channel');
    if (favCh.length >= 2) {
      const bar = document.createElement('div');
      bar.style.marginBottom = '18px';
      const dualBtn = document.createElement('button');
      dualBtn.type = 'button'; dualBtn.className = 'tv-btn tv-btn--primary'; dualBtn.setAttribute('data-focusable', 'true');
      dualBtn.textContent = '⊞ ' + tr('تشغيل أول قناتين مفضلتين معًا', 'Watch Top 2 Favorite Channels Together');
      dualBtn.addEventListener('click', () => global.TvPlayer.openDual(favCh[0], favCh[1], library, dualLayout));
      bar.appendChild(dualBtn);
      root.appendChild(bar);
    }

    const addGroup = (title, list, isCh) => {
      if (!list.length) return;
      const sec = document.createElement('section');
      sec.className = 'tv-section';
      sec.innerHTML = '<div class="tv-section__head"><h3 class="tv-section__title"></h3></div><div class="tv-grid' + (isCh ? ' tv-grid--channels' : '') + '"></div>';
      sec.querySelector('h3').textContent = title;
      const g = sec.querySelector('.tv-grid');
      list.forEach((it) => g.appendChild(buildCard(it, { channel: isCh })));
      root.appendChild(sec);
    };

    addGroup(tr('القنوات المفضلة', 'Favorite Channels'), favCh, true);
    addGroup(tr('الأفلام المفضلة', 'Favorite Movies'), favItems.filter((i) => i.kind === 'movie'), false);
    addGroup(tr('المسلسلات والأنمي المفضلة', 'Favorite Series & Anime'), favItems.filter((i) => i.kind === 'series' || i.kind === 'anime'), false);
  }

  /* ========================================================================
     VIEW 7: TV GUIDE (EPG)
     ======================================================================== */
  function renderGuide(root) {
    setHints([['▲▼◀▶', tr('تصفح دليل البرامج', 'Browse TV Guide')], ['OK', tr('تشغيل القناة', 'Watch Channel')]]);
    const channels = visibleChannels();
    const categories = [...new Set(channels.map((c) => c.genre || c.group || '').filter(Boolean))].sort();
    let activeCat = '';

    const wrap = document.createElement('div');
    wrap.className = 'tv-guide-layout';

    const catPanel = document.createElement('div');
    catPanel.className = 'tv-panel';
    catPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('التصنيفات', 'Categories') + '</h2></div><div class="tv-panel__list" id="tvGuideCats"></div>';

    const rowsPanel = document.createElement('div');
    rowsPanel.className = 'tv-panel';
    rowsPanel.innerHTML = '<div class="tv-panel__head"><h2>' + tr('البرامج الآن والتالي', 'On Now & Up Next') + '</h2><span id="tvGuideCount"></span></div><div class="tv-panel__list" id="tvGuideRows"></div>';

    wrap.append(catPanel, rowsPanel);
    root.appendChild(wrap);

    const catEl = catPanel.querySelector('#tvGuideCats');
    const listEl = rowsPanel.querySelector('#tvGuideRows');
    const countEl = rowsPanel.querySelector('#tvGuideCount');

    function drawCats() {
      catEl.replaceChildren();
      [['', tr('كل القنوات', 'All Channels')], ...categories.map((c) => [c, c])].forEach(([val, lbl]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tv-cat-row' + (activeCat === val ? ' is-selected' : '');
        b.setAttribute('data-focusable', 'true');
        b.textContent = lbl;
        b.addEventListener('click', () => { activeCat = val; drawCats(); drawRows(); });
        catEl.appendChild(b);
      });
    }

    function drawRows() {
      listEl.replaceChildren();
      const filtered = activeCat ? channels.filter((c) => (c.genre || c.group || '') === activeCat) : channels;
      countEl.textContent = filtered.length + ' ' + tr('قناة', 'ch');
      filtered.slice(0, 40).forEach((ch) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'tv-guide-row';
        row.setAttribute('data-focusable', 'true');
        row.innerHTML =
          '<div style="display:flex;align-items:center;gap:12px;min-width:0">' +
          '  <span class="tv-ch-row__logo"></span>' +
          '  <div style="min-width:0"><div class="tv-ch-row__name"></div><div class="tv-ch-row__epg"></div></div>' +
          '</div>' +
          '<div class="tv-guide-programs" data-el="progs"><div class="tv-guide-prog"><strong>' + tr('بث مباشر متاح الآن', 'Live broadcast available') + '</strong><small>LIVE</small></div></div>';
        row.querySelector('.tv-ch-row__name').textContent = (ch.number != null ? '#' + ch.number + ' ' : '') + ch.name;
        row.querySelector('.tv-ch-row__epg').textContent = ch.genre || ch.group || '';
        paintLogo(row.querySelector('.tv-ch-row__logo'), ch.logo, ch.name);
        row.addEventListener('click', () => global.TvPlayer.openSingle(ch, library));
        listEl.appendChild(row);

        // Hydrate Xtream EPG lazily
        const ref = global.TvproCatalog?.streamRef(ch, library.xtream);
        if (library.xtream && ref?.id) {
          global.TvproXtream.getShortEpg(library.xtream, ref.id, 2).then((epg) => {
            if (!row.isConnected || !epg.length) return;
            const host = row.querySelector('[data-el="progs"]');
            host.replaceChildren();
            epg.slice(0, 2).forEach((p) => {
              const card = document.createElement('div');
              card.className = 'tv-guide-prog';
              const tm = p.start_timestamp ? new Date(p.start_timestamp * 1000).toLocaleTimeString(isAr() ? 'ar' : 'en', { hour: '2-digit', minute: '2-digit' }) : '';
              card.innerHTML = '<strong></strong><small></small>';
              card.firstChild.textContent = global.TvproXtream.b64(p.title);
              card.lastChild.textContent = tm;
              host.appendChild(card);
            });
          }).catch(() => {});
        }
      });
    }

    drawCats();
    drawRows();
  }

  /* ========================================================================
     VIEW 8: SETTINGS & SUBSCRIPTIONS (With TV Remote Keyboard!)
     ======================================================================== */
  async function renderSettings(root) {
    setHints([
      ['▲▼◀▶', tr('تنقل في الإعدادات', 'Navigate Settings')],
      ['OK', tr('تعديل باستخدام لوحة الريموت', 'Edit with Remote Keyboard')],
    ]);

    const formState = {
      type: 'xtream',
      name: '',
      server: '',
      username: '',
      password: '',
      m3uUrl: '',
    };

    const grid = document.createElement('div');
    grid.className = 'tv-settings-grid';

    // Left Box: Add Subscription
    const addBox = document.createElement('div');
    addBox.className = 'tv-settings-box';

    function renderAddBox() {
      addBox.replaceChildren();
      const h2 = document.createElement('h2');
      h2.textContent = tr('إضافة اشتراك جديد (Xtream أو M3U)', 'Add Subscription (Xtream or M3U)');
      addBox.appendChild(h2);

      const typeRow = document.createElement('div');
      typeRow.className = 'tv-catalog-toolbar';
      [['xtream', 'Xtream Codes'], ['m3u', tr('رابط M3U', 'M3U URL')]].forEach(([val, lbl]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-chip' + (formState.type === val ? ' is-active' : '');
        b.setAttribute('data-focusable', 'true');
        b.textContent = lbl;
        b.addEventListener('click', () => { formState.type = val; renderAddBox(); global.TvSpatial.ensureFocus(); });
        typeRow.appendChild(b);
      });
      addBox.appendChild(typeRow);

      const addField = (label, key, placeholder, opts) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tv-field-btn';
        b.setAttribute('data-focusable', 'true');
        const val = formState[key];
        b.innerHTML = '<small></small><strong dir="' + (opts?.dir || 'auto') + '"></strong>';
        b.firstChild.textContent = label;
        b.lastChild.textContent = val ? (opts?.secret ? '•'.repeat(Math.min(18, val.length)) : val) : placeholder;
        if (!val) b.lastChild.style.color = 'var(--tv-faint)';
        b.addEventListener('click', () => {
          global.TvKeyboard.openModal({
            title: label,
            value: formState[key],
            placeholder,
            dir: opts?.dir || 'auto',
            urlHelpers: !!opts?.urlHelpers,
            initialMode: opts?.dir === 'ltr' ? 'en' : isAr() ? 'ar' : 'en',
            onSubmit: (v) => {
              formState[key] = v.trim();
              renderAddBox();
            },
          });
        });
        addBox.appendChild(b);
      };

      addField(tr('اسم الاشتراك', 'Subscription Name'), 'name', tr('مثال: اشتراكي المنزلي', 'e.g. Home IPTV'));
      if (formState.type === 'xtream') {
        addField(tr('عنوان الخادم (Server URL)', 'Server URL'), 'server', 'http://panel.example.com:8080', { dir: 'ltr', urlHelpers: true });
        addField(tr('اسم المستخدم (Username)', 'Username'), 'username', 'username', { dir: 'ltr' });
        addField(tr('كلمة المرور (Password)', 'Password'), 'password', '••••••••', { dir: 'ltr', secret: true });
      } else {
        addField(tr('رابط قائمة M3U', 'M3U Playlist URL'), 'm3uUrl', 'http://example.com/get.php?...', { dir: 'ltr', urlHelpers: true });
      }

      const status = document.createElement('div');
      status.style.fontSize = '14px'; status.style.color = 'var(--tv-muted)'; status.style.minHeight = '22px';

      const submit = document.createElement('button');
      submit.type = 'button';
      submit.className = 'tv-btn tv-btn--primary';
      submit.setAttribute('data-focusable', 'true');
      submit.textContent = tr('حفظ واستيراد الاشتراك', 'Import & Save Subscription');
      submit.addEventListener('click', async () => {
        submit.disabled = true;
        status.style.color = 'var(--tv-accent)';
        status.textContent = tr('جارٍ استيراد القنوات والأفلام والمسلسلات… قد يستغرق الأمر بضع ثوانٍ', 'Importing channels, movies & series… please wait');
        try {
          const name = formState.name || 'TV Pro Subscription';
          let imported;
          if (formState.type === 'xtream') {
            if (!formState.server || !formState.username || !formState.password) throw new Error('missing');
            imported = await global.TvproPlaylistImport.importXtream({
              type: 'xtream',
              server: formState.server,
              username: formState.username,
              password: formState.password,
            });
          } else {
            if (!formState.m3uUrl) throw new Error('missing');
            let u = formState.m3uUrl;
            if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
            imported = await global.TvproPlaylistImport.importM3UUrl(u);
          }
          const created = await global.TvproStorage.createPlaylist({ name, ...imported });
          status.textContent = tr('تم الاستيراد بنجاح: ', 'Imported: ') + created.playlist.counts.channels + ' ' + tr('قناة', 'ch') + ' · ' + created.playlist.counts.movies + ' ' + tr('فيلم', 'movies') + ' · ' + created.playlist.counts.series + ' ' + tr('مسلسل', 'series');
          toast(tr('تم تفعيل اشتراكك بنجاح!', 'Subscription activated!'));
          await loadLibrary();
          setTimeout(() => navigate('home'), 900);
        } catch (err) {
          status.style.color = 'var(--tv-live)';
          status.textContent = err?.message === 'missing'
            ? tr('يرجى إكمال الحقول المطلوبة أولًا.', 'Please fill in all required fields.')
            : tr('تعذّر الاستيراد: تأكد من صحة الرابط وبيانات الاشتراك.', 'Import failed: verify URL and credentials.');
        } finally {
          submit.disabled = false;
        }
      });

      addBox.append(submit, status);
    }
    renderAddBox();

    // Right Box: Saved Playlists & TV Preferences
    const rightBox = document.createElement('div');
    rightBox.className = 'tv-settings-box';

    const plHead = document.createElement('h2');
    plHead.textContent = tr('اشتراكاتك المحفوظة', 'Saved Subscriptions');
    rightBox.appendChild(plHead);

    const playlists = await global.TvproStorage.listPlaylists();
    if (!playlists.length) {
      const p = document.createElement('div');
      p.style.color = 'var(--tv-muted)'; p.style.fontSize = '14px';
      p.textContent = tr('لا يوجد اشتراك محفوظ حاليًا — التطبيق يعمل بالوضع التجريبي.', 'No saved subscription yet — running in Demo Mode.');
      rightBox.appendChild(p);
    } else {
      playlists.forEach((pl) => {
        const row = document.createElement('div');
        row.className = 'tv-playlist-item';
        const info = document.createElement('div');
        info.innerHTML = '<div style="font-weight:800;font-size:16px"></div><div class="tv-playlist-item__meta"></div>';
        info.firstChild.textContent = pl.name + (pl.active ? ' ●' : '');
        info.lastChild.textContent = (pl.counts?.channels || 0) + ' ' + tr('قناة', 'ch') + ' · ' + (pl.counts?.movies || 0) + ' ' + tr('فيلم', 'movies') + ' · ' + (pl.counts?.series || 0) + ' ' + tr('مسلسل', 'series');
        const acts = document.createElement('div');
        acts.style.display = 'flex'; acts.style.gap = '8px';
        if (!pl.active) {
          const sw = document.createElement('button');
          sw.type = 'button'; sw.className = 'tv-chip is-active'; sw.setAttribute('data-focusable', 'true');
          sw.textContent = tr('تفعيل', 'Activate');
          sw.addEventListener('click', async () => { await global.TvproStorage.setActivePlaylist(pl.id); await loadLibrary(); renderView('settings'); });
          acts.appendChild(sw);
        }
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'tv-chip'; del.style.color = 'var(--tv-live)'; del.setAttribute('data-focusable', 'true');
        del.textContent = tr('حذف', 'Delete');
        del.addEventListener('click', async () => { await global.TvproStorage.deletePlaylist(pl.id); await loadLibrary(); renderView('settings'); });
        acts.appendChild(del);
        row.append(info, acts);
        rightBox.appendChild(row);
      });
    }

    const prefHead = document.createElement('h2');
    prefHead.style.marginTop = '12px';
    prefHead.textContent = tr('تفضيلات شاشة التلفاز', 'TV Preferences');
    rightBox.appendChild(prefHead);

    const prefRow = document.createElement('div');
    prefRow.style.display = 'flex'; prefRow.style.flexWrap = 'wrap'; prefRow.style.gap = '10px';

    const langBtn = document.createElement('button');
    langBtn.type = 'button'; langBtn.className = 'tv-btn'; langBtn.setAttribute('data-focusable', 'true');
    langBtn.textContent = isAr() ? '🌐 Language: English' : '🌐 اللغة: العربية';
    langBtn.addEventListener('click', () => {
      global.TvproI18n.setLocale(isAr() ? 'en' : 'ar');
      location.reload();
    });

    const previewOn = localStorage.getItem(PREVIEW_KEY) !== '0';
    const prevBtn = document.createElement('button');
    prevBtn.type = 'button'; prevBtn.className = 'tv-btn'; prevBtn.setAttribute('data-focusable', 'true');
    prevBtn.textContent = tr('معاينة البث المصغّرة: ', 'Live Mini-Preview: ') + (previewOn ? tr('مفعّلة', 'ON') : tr('متوقفة', 'OFF'));
    prevBtn.addEventListener('click', () => {
      localStorage.setItem(PREVIEW_KEY, previewOn ? '0' : '1');
      renderView('settings');
    });

    const curFit = localStorage.getItem(FIT_KEY) || 'contain';
    const fits = ['contain', 'cover', 'fill'];
    const fitLabels = { contain: tr('ملاءمة', 'Fit'), cover: tr('ملء الشاشة', 'Fill'), fill: '16:9' };
    const fitBtn = document.createElement('button');
    fitBtn.type = 'button'; fitBtn.className = 'tv-btn'; fitBtn.setAttribute('data-focusable', 'true');
    fitBtn.textContent = tr('أبعاد الصورة الافتراضية: ', 'Default Aspect: ') + (fitLabels[curFit] || curFit);
    fitBtn.addEventListener('click', () => {
      const next = fits[(fits.indexOf(curFit) + 1) % fits.length];
      localStorage.setItem(FIT_KEY, next);
      renderView('settings');
    });

    const tmdbBtn = document.createElement('button');
    tmdbBtn.type = 'button'; tmdbBtn.className = 'tv-btn'; tmdbBtn.setAttribute('data-focusable', 'true');
    tmdbBtn.textContent = tr('مفتاح TMDB (اختياري)', 'TMDB API Key (Optional)');
    tmdbBtn.addEventListener('click', async () => {
      const cur = await global.TvproStorage.getTmdbApiKey();
      global.TvKeyboard.openModal({
        title: 'TMDB API Key (v3)',
        value: cur || '',
        dir: 'ltr',
        onSubmit: async (v) => {
          await global.TvproStorage.setTmdbApiKey(v.trim() || null);
          toast(tr('تم حفظ مفتاح TMDB', 'TMDB key saved'));
        },
      });
    });

    prefRow.append(langBtn, prevBtn, fitBtn, tmdbBtn);
    rightBox.appendChild(prefRow);

    const devInfo = document.createElement('div');
    devInfo.style.marginTop = '8px'; devInfo.style.fontSize = '13px'; devInfo.style.color = 'var(--tv-faint)';
    devInfo.textContent = 'TV Pro Smart TV 2.0 · ' + (platform === 'tizen' ? 'Samsung Smart TV (Tizen)' : platform === 'androidtv' ? 'Android TV / Google TV' : 'Smart TV Web Mode');
    rightBox.appendChild(devInfo);

    grid.append(addBox, rightBox);
    root.appendChild(grid);
  }

  /* ========================================================================
     NAVIGATION & EXIT CONFIRMATION
     ======================================================================== */
  const VIEW_TITLES = {
    home: () => tr('الرئيسية', 'Home'),
    live: () => tr('البث المباشر', 'Live TV'),
    dual: () => tr('تشغيل قناتين معًا', 'Dual-Screen TV'),
    movies: () => tr('الأفلام', 'Movies'),
    series: () => tr('المسلسلات', 'Series'),
    anime: () => tr('الأنمي', 'Anime'),
    search: () => tr('البحث السريع بالريموت', 'Remote Search'),
    favorites: () => tr('المفضلة', 'Favorites'),
    guide: () => tr('دليل البرامج (EPG)', 'TV Guide'),
    settings: () => tr('الإعدادات والاشتراك', 'Settings & Subscription'),
  };

  function navigate(view) {
    if (!VIEW_TITLES[view]) view = 'home';
    stopLivePreview();
    currentView = view;
    document.querySelectorAll('#tvRail .tv-nav-item').forEach((el) => {
      el.classList.toggle('is-active', el.getAttribute('data-nav') === view);
    });
    document.getElementById('tvViewTitle').textContent = VIEW_TITLES[view]();
    global.TvSpatial.clearMainMemory();
    renderView(view);
  }

  async function renderView(view) {
    const main = document.getElementById('tvMain');
    if (!main) return;
    stopLivePreview();
    main.scrollTop = 0;
    main.replaceChildren();

    if (view === 'home') renderHome(main);
    else if (view === 'live') renderLive(main);
    else if (view === 'dual') renderDualHub(main);
    else if (view === 'movies' || view === 'series' || view === 'anime') renderCatalog(main, view);
    else if (view === 'search') renderSearch(main);
    else if (view === 'favorites') renderFavorites(main);
    else if (view === 'guide') renderGuide(main);
    else if (view === 'settings') await renderSettings(main);

    const first = main.querySelector('[data-focusable="true"]');
    if (first) global.TvSpatial.focus(first, { scroll: false });
    else global.TvSpatial.ensureFocus();
  }

  function openExitModal() {
    const modal = document.getElementById('tvExitModal');
    if (!modal || !modal.hidden) return;
    const prevFocus = global.TvSpatial.getCurrent();
    modal.replaceChildren();
    const box = document.createElement('div');
    box.className = 'tv-exit-box';
    box.innerHTML =
      '<h2>' + tr('الخروج من TV Pro؟', 'Exit TV Pro?') + '</h2>' +
      '<p>' + tr('هل تريد إغلاق تطبيق TV Pro والعودة إلى شاشة التلفاز؟', 'Close TV Pro and return to your TV home screen?') + '</p>' +
      '<div class="tv-exit-actions">' +
      '  <button type="button" class="tv-btn tv-btn--primary" id="tvExitStay" data-focusable="true">' + tr('البقاء في التطبيق', 'Stay') + '</button>' +
      '  <button type="button" class="tv-btn tv-btn--danger" id="tvExitNow" data-focusable="true">' + tr('خروج', 'Exit') + '</button>' +
      '</div>';
    modal.appendChild(box);
    modal.hidden = false;

    const closeExit = () => {
      modal.hidden = true;
      modal.replaceChildren();
      unsub();
      if (prevFocus && prevFocus.isConnected) global.TvSpatial.focus(prevFocus);
      else global.TvSpatial.ensureFocus();
    };

    box.querySelector('#tvExitStay').addEventListener('click', closeExit);
    box.querySelector('#tvExitNow').addEventListener('click', () => {
      try {
        if (global.TvProNative?.exitApp) { global.TvProNative.exitApp(); return; }
        if (typeof tizen !== 'undefined' && tizen.application) { tizen.application.getCurrentApplication().exit(); return; }
      } catch (_) {}
      if (platform === 'tizen' && history.length > 1) { history.back(); return; }
      location.href = '../index.html';
    });

    const unsub = global.TvSpatial.onAction((a) => {
      if (a === 'back') { closeExit(); return true; }
      return false;
    });

    global.TvSpatial.focus(box.querySelector('#tvExitStay'));
  }

  /* ---- Numeric Channel Jump (0-9 on TV Remote) ---- */
  function handleDigit(d) {
    if (!library) return;
    digitBuffer = (digitBuffer + d).slice(-4);
    const osd = document.getElementById('tvDigitOSD');
    if (osd) { osd.textContent = '#' + digitBuffer; osd.hidden = false; }
    clearTimeout(digitTimer);
    digitTimer = setTimeout(() => {
      const num = Number(digitBuffer);
      digitBuffer = '';
      if (osd) osd.hidden = true;
      if (!num) return;
      const found = visibleChannels().find((c) => Number(c.number) === num);
      if (found) {
        stopLivePreview();
        global.TvPlayer.openSingle(found, library);
      } else {
        toast(tr('لا توجد قناة بالرقم #', 'No channel #') + num);
      }
    }, 1100);
  }

  /* ---- Translate static rail labels ---- */
  function applyNavLabels() {
    const map = {
      'nav.search': tr('البحث', 'Search'),
      'nav.home': tr('الرئيسية', 'Home'),
      'nav.live': tr('البث المباشر', 'Live TV'),
      'nav.dual': tr('قناتين معًا', 'Dual View'),
      'nav.movies': tr('الأفلام', 'Movies'),
      'nav.series': tr('المسلسلات', 'Series'),
      'nav.anime': tr('الأنمي', 'Anime'),
      'nav.favorites': tr('المفضلة', 'Favorites'),
      'nav.guide': tr('دليل البرامج', 'TV Guide'),
      'nav.settings': tr('الإعدادات والاشتراك', 'Settings'),
    };
    document.querySelectorAll('[data-tv-i18n]').forEach((el) => {
      const k = el.getAttribute('data-tv-i18n');
      if (map[k]) el.textContent = map[k];
    });
  }

  /* ---- Clock & Platform Detection ---- */
  function startClock() {
    const el = document.getElementById('tvClock');
    if (!el) return;
    const tick = () => {
      const now = new Date();
      el.textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    };
    tick();
    setInterval(tick, 15000);
  }

  function detectPlatform() {
    const qp = new URLSearchParams(location.search).get('platform');
    if (qp === 'tizen' || typeof tizen !== 'undefined' || /Tizen/i.test(navigator.userAgent)) {
      platform = 'tizen';
      document.getElementById('tvPlatformBadge').textContent = 'SAMSUNG TV';
      try {
        if (typeof tizen !== 'undefined' && tizen.tvinputdevice) {
          ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward',
            'ChannelUp', 'ChannelDown', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
            'Info', 'Search', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach((k) => {
            try { tizen.tvinputdevice.registerKey(k); } catch (_) {}
          });
        }
      } catch (_) {}
    } else if (qp === 'androidtv' || global.TvProNative) {
      platform = 'androidtv';
      document.getElementById('tvPlatformBadge').textContent = 'ANDROID TV';
    } else {
      platform = 'web';
      document.getElementById('tvPlatformBadge').textContent = 'SMART TV';
    }
  }

  /* ---- Global Base Remote Handlers ---- */
  function wireGlobalRemote() {
    global.TvSpatial.onAction((action) => {
      // Let overlays / player / modals handle their own keys first
      if (global.TvPlayer.isOpen()) return false;
      if (!document.getElementById('tvDetailOverlay')?.hidden) return false;
      if (!document.getElementById('tvPickerOverlay')?.hidden) return false;
      if (!document.getElementById('tvKeyboardModal')?.hidden) return false;
      if (!document.getElementById('tvExitModal')?.hidden) return false;

      if (action.startsWith('digit:') && currentView !== 'search' && currentView !== 'settings') {
        handleDigit(action.slice(6));
        return true;
      }
      if (action === 'search') { navigate('search'); return true; }
      if (action === 'guide') { navigate('guide'); return true; }
      if (action === 'yellow') { navigate('dual'); return true; }
      if (action === 'back') {
        if (currentView !== 'home') {
          navigate('home');
          return true;
        }
        openExitModal();
        return true;
      }
      return false;
    });
  }

  /* ---- Bootstrap ---- */
  document.addEventListener('DOMContentLoaded', async () => {
    const loc = global.TvproI18n ? global.TvproI18n.currentLocale() : 'ar';
    document.documentElement.lang = loc;
    document.documentElement.dir = loc === 'ar' ? 'rtl' : 'ltr';
    applyNavLabels();
    detectPlatform();
    startClock();

    // Wire sidebar rail navigation
    document.querySelectorAll('#tvRail .tv-nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nav = btn.getAttribute('data-nav');
        if (nav) navigate(nav);
      });
    });

    wireGlobalRemote();
    await loadLibrary();

    const initialView = new URLSearchParams(location.search).get('view') || 'home';
    navigate(initialView);
  });

  /* ---- Public Bridge for Android TV & Samsung Tizen ---- */
  global.TvProTV = {
    navigate,
    openItem,
    openDetail,
    toggleFavorite,
    paintLogo,
    toast,
    getLibrary: () => library,
    handleRemoteKey: (action) => global.TvSpatial.dispatchRemoteAction(action),
  };
})(window);
