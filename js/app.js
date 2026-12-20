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
  let activeLibrary = null;
  async function getLibrary() {
    try {
      const result = await global.TvproStorage.loadActiveLibrary();
      if (result.ok) {
        const playlistId = result.playlist && result.playlist.id;
        const hiddenChannels = playlistId ? await global.TvproStorage.getHiddenChannels(playlistId) : {};
        const catalog=global.TvproCatalog.prepare(result);
        const library={
          source: 'real',
          playlistId,
          secret: result.secret,
          ...catalog,
          favorites: result.favorites,
          history: result.history,
          hiddenChannels,
        };
        global.TvproCatalog.setContext(library);activeLibrary=library;return library;
      }
    } catch (_e) { /* fall through to demo */ }
    const d = global.TvproDemo;
    return activeLibrary = { source: 'demo', playlistId: null, secret: null, channels: d.channels, movies: d.movies, series: d.series, anime: d.anime, favorites: {}, history: {}, hiddenChannels: {} };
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
  let favoriteQueue=Promise.resolve();
  function toggleFavorite(item, library) {
    const job=favoriteQueue.then(()=>writeFavorite(item,library));
    favoriteQueue=job.catch(()=>{});
    return job;
  }
  async function writeFavorite(item, library) {
    const kind = item.kind;
    if (library.source === 'real' && library.playlistId) {
      library.favorites = await global.TvproStorage.toggleFavorite(library.playlistId, kind, item.id, library.favorites);
    } else {
      const key = kind[0] + ':' + item.id;
      const next = { ...library.favorites };
      if (next[key]) delete next[key]; else next[key] = { key, kind, addedAt: Date.now() };
      library.favorites = next;
    }
    document.dispatchEvent(new CustomEvent('tvpro:favoritechange',{detail:{item,library}}));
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

  // ---- Unified playback interface ----
  let playerEls = null;
  let writeQueue=Promise.resolve();
  const ar = () => global.TvproI18n.currentLocale()==='ar';
  const tr = (a,e) => ar()?a:e;
  const icons = {
    close:'<path d="m6 6 12 12M18 6 6 18"/>', play:'<path fill="currentColor" stroke="none" d="M8 5v14l12-7z"/>',
    pause:'<path stroke-width="3" d="M9 5v14M15 5v14"/>', prev:'<path d="m15 5-7 7 7 7"/>', next:'<path d="m9 5 7 7-7 7"/>',
    sound:'<path d="M3 9v6h4l5 4V5L7 9zM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
    mute:'<path d="M3 9v6h4l5 4V5L7 9zM16 9l5 6m0-6-5 6"/>',
    pip:'<rect x="3" y="4" width="18" height="15" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1" fill="currentColor"/>',
    fullscreen:'<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/>',
    settings:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/><circle cx="12" cy="12" r="8"/>',
    heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    replay:'<path d="M4 11a8 8 0 1 1 2 6M4 4v7h7"/>'
  };
  function icon(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[name]+'</svg>';}
  const favoriteBindings=new WeakMap();
  function paintFavoriteButton(btn,item,library) {
    const on=isFavorite(item,library);
    const label=on?tr('إزالة من المفضلة','Remove from favorites'):tr('إضافة إلى المفضلة','Add to favorites');
    btn.setAttribute('aria-pressed',String(on));
    btn.setAttribute('aria-label',label);
    btn.title=label;
  }
  function bindFavoriteButton(btn,item,library) {
    favoriteBindings.set(btn,{item,library});
    paintFavoriteButton(btn,item,library);
  }
  async function pressFavorite(btn,item,library) {
    if(btn.disabled)return;
    btn.disabled=true;
    try { await toggleFavorite(item,library); }
    catch(_) { global.alert(tr('تعذر حفظ المفضلة. حاول مجددًا.','Could not save favorite. Try again.')); }
    finally { btn.disabled=false; const binding=favoriteBindings.get(btn); if(binding)paintFavoriteButton(btn,binding.item,binding.library); }
  }
  function favoriteButton(item,library=activeLibrary) {
    if(!library||!item||item.id==null)return null;
    const btn=document.createElement('button');
    btn.type='button';btn.className='card__favorite';btn.innerHTML=icon('heart');
    btn.setAttribute('data-favorite-control','');
    bindFavoriteButton(btn,item,library);
    btn.addEventListener('click',e=>{e.stopPropagation();pressFavorite(btn,item,library);});
    return btn;
  }
  document.addEventListener('tvpro:favoritechange',e=>{
    document.querySelectorAll('[data-favorite-control]').forEach(btn=>{
      const b=favoriteBindings.get(btn);
      if(b?.library===e.detail.library&&b.item.kind===e.detail.item.kind&&String(b.item.id)===String(e.detail.item.id))paintFavoriteButton(btn,b.item,b.library);
    });
  });
  function button(action, sym, label, cls='') {return '<button type="button" class="'+cls+'" data-action="'+action+'" aria-label="'+label+'">'+icon(sym)+'</button>';}
  function ensurePlayerShell() {
    if (playerEls) return playerEls;
    const shell=document.createElement('div');shell.className='player-shell';
    shell.tabIndex=-1;shell.setAttribute('role','dialog');shell.setAttribute('aria-modal','true');shell.setAttribute('aria-label',tr('مشغل TV Pro','TV Pro player'));
    shell.innerHTML='<video playsinline preload="metadata"></video>'+
      '<div class="player-topbar">'+button('close','close',tr('إغلاق','Close'))+
      '<div class="player-heading"><h3 data-el="title"></h3><span data-el="format"></span></div>'+
      button('pip','pip',tr('صورة داخل صورة','Picture in picture'))+
      button('fullscreen','fullscreen',tr('ملء الشاشة','Fullscreen'))+
      button('settings','settings',tr('إعدادات التشغيل','Playback settings'))+'</div>'+
      '<div class="player-center">'+
      button('prevch','prev',tr('القناة السابقة','Previous channel'),'player-chbtn')+
      '<button type="button" data-action="back10" class="player-skip" aria-label="'+tr('رجوع 10 ثوانٍ','Back 10 seconds')+'">↶<small>10</small></button>'+
      button('toggle','play',tr('تشغيل','Play'),'player-big-play')+
      '<button type="button" data-action="forward10" class="player-skip" aria-label="'+tr('تقديم 10 ثوانٍ','Forward 10 seconds')+'">↷<small>10</small></button>'+
      button('nextch','next',tr('القناة التالية','Next channel'),'player-chbtn')+'</div>'+
      '<div class="player-message" role="status" aria-live="polite" hidden><span class="player-spinner" aria-hidden="true"></span><strong data-el="status"></strong><small data-el="status-detail"></small><button type="button" data-action="retry" hidden>'+tr('إعادة المحاولة','Try again')+'</button></div>'+
      '<div class="player-bottom"><div class="player-timeline"><input type="range" data-el="seek" min="0" max="1000" value="0" aria-label="'+tr('موضع التشغيل','Playback position')+'" disabled><div class="player-times"><span data-el="time">0:00</span><span data-el="duration">0:00</span></div></div>'+
      '<div class="player-bottom-row"><span class="player-live" hidden><i></i>'+tr('بث مباشر','LIVE')+'</span><span data-el="metrics"></span><div class="player-bottom-actions">'+button('favorite','heart',tr('إضافة إلى المفضلة','Add to favorites'),'player-favorite')+button('mute','sound',tr('كتم الصوت','Mute'))+button('restart','replay',tr('إعادة التشغيل','Reconnect'))+'</div></div></div>'+
      '<div class="settings-panel" data-el="panel" hidden></div>';
    document.body.appendChild(shell);
    const q=(s)=>shell.querySelector(s), action=(a)=>q('[data-action="'+a+'"]'), el=(a)=>q('[data-el="'+a+'"]');
    const video=q('video'),panel=el('panel'), titleEl=el('title'), seek=el('seek');
    const els={shell,video,panel,titleEl,prevChBtn:action('prevch'),nextChBtn:action('nextch'),action,el,seek,ctx:null};
    let hideTimer=null, seeking=false;
    function showChrome(){shell.classList.remove('chrome-hidden');clearTimeout(hideTimer);if(els.ctx?.state==='playing' && panel.hidden && !shell.contains(document.activeElement)) hideTimer=setTimeout(()=>shell.classList.add('chrome-hidden'),3300);}
    function showForState(){shell.classList.remove('chrome-hidden');clearTimeout(hideTimer);if(els.ctx?.state==='playing'&&panel.hidden)hideTimer=setTimeout(()=>{if(panel.hidden&&els.ctx?.state==='playing')shell.classList.add('chrome-hidden');},3300);}
    els.showChrome=showForState;
    els.cancelHide=()=>clearTimeout(hideTimer);
    function clock(sec){sec=Math.max(0,Math.floor(Number(sec)||0));const mi=Math.floor(sec/60),ss=String(sec%60).padStart(2,'0');return mi>=60?Math.floor(mi/60)+':'+String(mi%60).padStart(2,'0')+':'+ss:mi+':'+ss;}
    function sync(){
      const ctx=els.ctx;if(!ctx)return;
      const finite=Number.isFinite(video.duration)&&video.duration>0;
      seek.disabled=ctx.live||!finite;
      if(!seeking)seek.value=finite?Math.round((video.currentTime/video.duration)*1000):0;
      seek.style.setProperty('--p',(Number(seek.value)/10)+'%');
      el('time').textContent=clock(video.currentTime);el('duration').textContent=finite?clock(video.duration):'—';
      const h=video.videoHeight,w=video.videoWidth;
      el('metrics').textContent=(h&&w ? w+' × '+h : '')+(ctx.engine?' · '+ctx.engine:'');
      const playing=!video.paused&&!video.ended&&ctx.state!=='error';
      action('toggle').innerHTML=icon(playing?'pause':'play');action('toggle').setAttribute('aria-label',playing?tr('إيقاف مؤقت','Pause'):tr('تشغيل','Play'));
      action('mute').innerHTML=icon(video.muted?'mute':'sound');action('mute').setAttribute('aria-label',video.muted?tr('إلغاء الكتم','Unmute'):tr('كتم الصوت','Mute'));
    }
    els.sync=sync;
    ['timeupdate','durationchange','loadedmetadata','play','pause','volumechange','resize','ended'].forEach(n=>video.addEventListener(n,sync));
    function toggle(){const c=els.ctx;if(!c?.session)return;if(c.state==='error'){c.session.retry();return;}if(c.state==='ended'){video.currentTime=0;c.session.play();}else if(video.paused)c.session.play();else c.session.pause();showForState();}
    action('toggle').addEventListener('click',toggle);
    action('retry').addEventListener('click',()=>{const c=els.ctx;if(c?.reopen)c.reopen();else c?.session?.retry();});
    action('restart').addEventListener('click',()=>els.ctx?.session?.retry());
    action('close').addEventListener('click',closePlayer);
    action('favorite').setAttribute('data-favorite-control','');
    action('favorite').addEventListener('click',()=>{const c=els.ctx;if(c?.library){pressFavorite(action('favorite'),c.item,c.library);showForState();}});
    action('mute').addEventListener('click',()=>{video.muted=!video.muted;showForState();});
    const jump=(n)=>{if(els.ctx&&!els.ctx.live&&Number.isFinite(video.duration)) video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+n));showForState();};
    action('back10').addEventListener('click',()=>jump(-10));action('forward10').addEventListener('click',()=>jump(10));
    seek.addEventListener('input',()=>{seeking=true;seek.style.setProperty('--p',(Number(seek.value)/10)+'%');if(Number.isFinite(video.duration))el('time').textContent=clock(video.duration*Number(seek.value)/1000);showChrome();});
    seek.addEventListener('change',()=>{if(Number.isFinite(video.duration)&&!seek.disabled)video.currentTime=video.duration*Number(seek.value)/1000;seeking=false;showForState();});
    action('settings').addEventListener('click',()=>{panel.hidden=!panel.hidden;panel.classList.toggle('open',!panel.hidden);action('settings').setAttribute('aria-expanded',String(!panel.hidden));showForState();});
    video.addEventListener('click',()=>{if(!panel.hidden){panel.hidden=true;panel.classList.remove('open');}else if(shell.classList.contains('chrome-hidden'))showForState();else if(els.ctx?.state==='playing'){shell.classList.add('chrome-hidden');clearTimeout(hideTimer);}else showForState();});
    shell.addEventListener('pointermove',e=>{if(e.pointerType==='mouse')showChrome();});
    shell.addEventListener('focusin',()=>{shell.classList.remove('chrome-hidden');clearTimeout(hideTimer);});
    shell.addEventListener('keydown',e=>{
      if(e.key==='Escape'){if(!panel.hidden){panel.hidden=true;panel.classList.remove('open');}else closePlayer();return;}
      if(e.target.matches('input,select,button'))return;
      if(e.key===' '){e.preventDefault();toggle();}else if(e.key==='ArrowLeft')jump(-10);else if(e.key==='ArrowRight')jump(10);
    });
    const pip=action('pip');
    if(!(document.pictureInPictureEnabled||(video.webkitSupportsPresentationMode&&video.webkitSetPresentationMode)))pip.hidden=true;
    pip.addEventListener('click',async()=>{try{
      if(document.pictureInPictureElement)await document.exitPictureInPicture();
      else if(video.webkitSetPresentationMode)video.webkitSetPresentationMode(video.webkitPresentationMode==='picture-in-picture'?'inline':'picture-in-picture');
      else if(video.requestPictureInPicture)await video.requestPictureInPicture();
    }catch(_){showForState();}});
    action('fullscreen').addEventListener('click',async()=>{
      try {
        if(document.fullscreenElement){await document.exitFullscreen();return;}
        if(shell.requestFullscreen){try{await shell.requestFullscreen();return;}catch(_){}}
        if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
      }catch(_){}
    });
    video.addEventListener('webkitbeginfullscreen',()=>{video.controls=true;});
    video.addEventListener('webkitendfullscreen',()=>{video.controls=false;showForState();});
    playerEls=els;return els;
  }

  function buildSettingsPanel(els,ctx,tracks) {
    const {panel,video}=els;
    panel.replaceChildren();
    const header=document.createElement('div');header.className='player-panel-header';
    const title=document.createElement('h3');title.textContent=tr('إعدادات التشغيل','Playback settings');
    const close=document.createElement('button');close.type='button';close.className='player-panel-close';close.innerHTML=icon('close');close.setAttribute('aria-label',tr('إغلاق الإعدادات','Close settings'));
    close.addEventListener('click',()=>{panel.hidden=true;panel.classList.remove('open');els.action('settings').setAttribute('aria-expanded','false');els.showChrome();});
    header.append(title,close);panel.append(header);
    function setting(name,options,value,onChange){
      const label=document.createElement('label');label.className='settings-option'; const span=document.createElement('span');span.textContent=name;
      if(!options.length){const empty=document.createElement('small');empty.textContent=tr('غير متاح للمصدر','Not available');label.append(span,empty);panel.append(label);return;}
      const select=document.createElement('select');options.forEach(([val,name])=>select.add(new Option(name,String(val))));select.value=String(value);select.addEventListener('change',()=>onChange(select.value));label.append(span,select);panel.append(label);
    }
    const hls=tracks?.hls;
    const quality=hls?.levels||[];
    setting(tr('الجودة','Quality'),quality.length?[[-1,tr('تلقائي','Auto')],...quality.map((lv,i)=>[i,lv.height?lv.height+'p':Math.round((lv.bitrate||0)/1000)+' kbps'])]:[['auto',tr('تلقائي حسب المصدر','Source / auto')]],hls?hls.currentLevel:'auto',v=>{if(hls)hls.currentLevel=Number(v);});
    const nativeText=Array.from(video.textTracks||[]).filter(t=>t.kind==='subtitles'||t.kind==='captions');
    const subtitles=hls?.subtitleTracks?.length?hls.subtitleTracks:nativeText;
    setting(tr('الترجمة','Subtitles'),subtitles.length?[[-1,tr('إيقاف','Off')],...subtitles.map((t,i)=>[i,t.name||t.label||t.lang||t.language||String(i+1)])]:[],hls?hls.subtitleTrack:nativeText.findIndex(t=>t.mode==='showing'),v=>{if(hls&&hls.subtitleTracks.length)hls.subtitleTrack=Number(v);else nativeText.forEach((t,i)=>t.mode=i===Number(v)?'showing':'disabled');});
    const nativeAudio=Array.from(video.audioTracks||[]),audio=hls?.audioTracks?.length?hls.audioTracks:nativeAudio;
    setting(tr('الصوت','Audio'),audio.map((t,i)=>[i,t.name||t.label||t.lang||t.language||String(i+1)]),hls?hls.audioTrack:nativeAudio.findIndex(t=>t.enabled),v=>{if(hls&&hls.audioTracks.length)hls.audioTrack=Number(v);else nativeAudio.forEach((t,i)=>t.enabled=i===Number(v));});
    setting(tr('حجم الصورة','Picture fit'),[['contain',tr('ملاءمة','Fit')],['cover',tr('ملء','Fill')]],ctx.fit||'contain',v=>{ctx.fit=v;video.style.objectFit=v;});
    if(!ctx.live)setting(tr('سرعة التشغيل','Playback speed'),[0.5,0.75,1,1.25,1.5,2].map(v=>[v,v+'×']),video.playbackRate,v=>video.playbackRate=Number(v));
    setting(tr('مؤقت النوم','Sleep timer'),[[0,tr('إيقاف','Off')],[15,'15m'],[30,'30m'],[60,'60m']],ctx.sleep||0,v=>{ctx.sleep=Number(v);clearTimeout(ctx.sleepTimer);if(ctx.sleep)ctx.sleepTimer=setTimeout(closePlayer,ctx.sleep*60000);});
  }

  function buildStreamUrl(item,secret) {
    if(item.url)return item.url;
    if(!secret||secret.type!=='xtream'||!item.xt)return null;
    try {
      const server=String(secret.server).trim();
      const origin=new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(server)?server:'http://'+server).origin;
      const ext=String(item.xt.ext||'mp4').replace(/^\./,'').toLowerCase();
      if(!['live','movie','series'].includes(item.xt.kind)||!item.xt.id||!/^[a-z0-9]{1,8}$/.test(ext))return null;
      return origin+'/'+item.xt.kind+'/'+encodeURIComponent(secret.username)+'/'+encodeURIComponent(secret.password)+'/'+encodeURIComponent(item.xt.id)+'.'+ext;
    }catch(_){return null;}
  }
  function wireChannelNav(els,item,library) {
    const list=item.kind==='channel'?(library?.channels||[]).filter(c=>!library?.hiddenChannels?.[c.id]).sort((a,b)=>(Number(a.number)||0)-(Number(b.number)||0)):[];
    const index=list.findIndex(c=>c.id===item.id);
    const show=index>=0&&list.length>1;
    els.prevChBtn.hidden=els.nextChBtn.hidden=!show;
    els.prevChBtn.onclick=show?()=>openPlayer(list[(index-1+list.length)%list.length],library):null;
    els.nextChBtn.onclick=show?()=>openPlayer(list[(index+1)%list.length],library):null;
  }
  function episodeKey(item){return item.episodeId!=null?String(item.episodeId):null;}
  function historyEntry(item,library){if(library?.source!=='real'||!library?.history||!global.TvproStorage)return null;const key=global.TvproStorage.favoriteKey(item.kind,item.id);const h=library.history[key];const ep=episodeKey(item);return ep?h?.episodes?.[ep]:h;}
  function stopSession(els){
    const old=els.ctx;if(!old)return;
    old.save?.(true);old.historyCleanup?.();clearTimeout(old.sleepTimer);
    old.session?.destroy();els.ctx=null;els.cancelHide();
  }
  async function openPlayer(item,library) {
    const els=ensurePlayerShell(),{shell,video,panel,titleEl,action,el}=els;
    const wasOpen=shell.classList.contains('open');
    if(!wasOpen)els.returnFocus=document.activeElement;
    stopSession(els);
    const live=item.kind==='channel';
    const ctx={item,library,live,state:'loading',engine:'',fit:'contain',sleep:0,reopen:()=>openPlayer(item,library)};
    els.ctx=ctx;action('favorite').hidden=!library;action('favorite').disabled=false;if(library)bindFavoriteButton(action('favorite'),item,library);video.controls=false;video.style.objectFit='contain';video.playbackRate=1;
    shell.classList.add('open');shell.classList.remove('chrome-hidden');document.body.classList.add('player-open');
    titleEl.textContent=(live&&item.number!=null?'#'+item.number+' ':'')+item.name;
    el('format').textContent=live?tr('بث مباشر','Live TV'):tr('فيديو حسب الطلب','On demand');
    el('metrics').textContent='';panel.hidden=true;panel.classList.remove('open');action('settings').setAttribute('aria-expanded','false');
    shell.querySelector('.player-timeline').hidden=live;shell.querySelector('.player-live').hidden=!live;
    action('back10').hidden=action('forward10').hidden=live;
    wireChannelNav(els,item,library);buildSettingsPanel(els,ctx,null);
    const msg=shell.querySelector('.player-message'),spinner=shell.querySelector('.player-spinner'),retry=action('retry');
    function state(s){
      if(els.ctx!==ctx)return;
      ctx.state=s.phase;ctx.engine=s.engine;els.sync();
      const busy=['loading','buffering','reconnecting'].includes(s.phase);
      const bad=s.phase==='error',blocked=s.phase==='paused'&&s.reason==='gesture';
      msg.hidden=!(busy||bad||blocked);spinner.hidden=!busy;retry.hidden=!bad;
      shell.classList.toggle('player-busy',busy);shell.classList.toggle('player-error',bad);
      const titles={
        loading:tr('جارٍ تشغيل الفيديو…','Starting playback…'),buffering:tr('جارٍ التخزين المؤقت…','Buffering…'),
        reconnecting:tr('إعادة الاتصال…','Reconnecting…'),error:tr('تعذّر تشغيل المصدر','Unable to play source'),paused:tr('اضغط تشغيل للمتابعة','Tap Play to continue')
      };
      el('status').textContent=titles[s.phase]||'';
      const details={gateway:tr('فعّل رمز بوابة Altare من الإعدادات ثم أعد المحاولة.','Activate the Altare gateway code in Settings, then try again.'),source:tr('لا يوجد رابط تشغيل لهذا العنصر.','No playable URL for this item.'),unsupported:tr('صيغة الفيديو أو الترميز غير مدعوم في المتصفح.','This format or codec may not be supported by your browser.'),decode:tr('تعذّر فك ترميز الفيديو من المصدر.','The browser could not decode this stream.'),network:tr('تحقق من اتصال الشبكة أو مصدر الاشتراك.','Check the connection or subscription source.'),timeout:tr('المصدر لم يستجب في الوقت المحدد.','The source did not respond in time.')};
      el('status-detail').textContent=bad?(!global.TvproGateway.hasAccess()&&s.reason!=='source'?details.gateway:details[s.reason]||tr('لم تستجب مسارات التشغيل المتاحة. تحقق من المصدر وحاول مجددًا.','Available playback routes failed. Check the source and retry.')):busy&&s.converting?tr('جارٍ تحويل البث إلى صيغة متوافقة…','Converting stream to a compatible format…'):busy&&s.total>1?tr('محاولة ','Attempt ')+s.attempt+' / '+s.total:'';
      if(bad&&s.reason==='source')retry.hidden=true;
      els.showChrome();
    }
    const raw=buildStreamUrl(item,library?.secret);
    if(!raw){state({phase:'error',reason:'source',total:0});return;}
    state({phase:'loading',total:1});
    const gateway=global.TvproGateway;
    const kind=global.TvproStream.classify(raw,live);
    const routesPromise=gateway.routesFor(raw,kind==='hls'?'hls':'auto');
    const h=historyEntry(item,library);
    const resume=!live&&h&&Number(h.position)>5&&Number(h.duration)-Number(h.position)>15 ? Number(h.position):0;
    const alternatives=[];
    if(live&&library?.xtream){
      const ref=global.TvproCatalog.streamRef(item,library.xtream);
      if(ref?.kind==='live'){
        const alt=global.TvproCatalog.streamUrl(library.xtream,ref,/\.m3u8(?:[?#]|$)/i.test(raw)?'ts':'m3u8');
        if(alt&&alt!==raw)alternatives.push({raw:alt,pending:gateway.routesFor(alt,global.TvproStream.classify(alt,live)==='hls'?'hls':'auto')});
      }
    }
    // Live TS may carry a codec/pixel format the browser cannot decode. Request a
    // compatibility ticket, but do not start conversion until the normal routes fail.
    const liveSources=live?[raw,...alternatives.map(a=>a.raw)]:[];
    const liveInput=liveSources.find(u=>/\.(?:ts|m2ts|mts)(?:[?#]|$)/i.test(u))||liveSources.find(u=>global.TvproStream.classify(u,true)==='mpegts');
    const conversion=liveInput&&gateway.hasAccess()
      ? Promise.all(['transcode-live-hd','transcode-live'].map(kind=>gateway.ticket(liveInput,kind).catch(()=>null)))
      : (!live&&/\.(?:mkv|avi|mov|mpg|mpeg|ts)(?:[?#]|$)/i.test(raw))?gateway.ticket(raw,'transcode').then(url=>[url]).catch(()=>[]):Promise.resolve([]);
    const [routes,transcodeUrls]=await Promise.all([routesPromise,conversion,...alternatives.map(async a=>{a.routes=await a.pending;})]);
    if(els.ctx!==ctx)return;
    ctx.session=global.TvproStream.create({video,raw,live,routes,alternatives,resume,transcodeUrls,gatewayRequired:!gateway.hasAccess(),onState:state,onTracks:tracks=>{if(els.ctx===ctx)buildSettingsPanel(els,ctx,tracks);}});
    // Save progress by playlist and episode, without storing source URLs or modifying subscriptions.
    if(library?.source==='real'&&library.playlistId&&!live){
      let lastTime=-1,lastWritten=0;
      const key=global.TvproStorage.favoriteKey(item.kind,item.id),ep=episodeKey(item);
      const save=(force=false)=>{
        const pos=video.currentTime,dur=video.duration;
        if(!Number.isFinite(dur)||dur<=0||!Number.isFinite(pos)||pos<=0)return;
        if(!force&&Date.now()-lastWritten<12000)return;
        if(Math.abs(pos-lastTime)<1)return;
        lastTime=pos;lastWritten=Date.now();
        const old=library.history?.[key]||{};
        const entry={key,kind:item.kind,itemId:item.id,title:item.name,logo:item.poster||item.logo,position:pos,duration:dur};
        if(ep){entry.episodes={...(old.episodes||{}),[ep]:{position:pos,duration:dur,updatedAt:Date.now()}};entry.episodeId=ep;}
        library.history={...(library.history||{}),[key]:{...old,...entry,updatedAt:Date.now()}};
        const snapshot=library.history;
        writeQueue=writeQueue.catch(()=>{}).then(()=>global.TvproStorage.recordHistory(library.playlistId,entry,snapshot)).catch(()=>{});
      };
      const tick=()=>save(false),flush=()=>save(true);
      video.addEventListener('timeupdate',tick);video.addEventListener('pause',flush);video.addEventListener('ended',flush);global.addEventListener('pagehide',flush);
      ctx.save=save;ctx.historyCleanup=()=>{video.removeEventListener('timeupdate',tick);video.removeEventListener('pause',flush);video.removeEventListener('ended',flush);global.removeEventListener('pagehide',flush);};
    }
    ctx.session.start();
    els.sync();
    if(!wasOpen)shell.focus({preventScroll:true});
  }
  function closePlayer() {
    if(!playerEls)return;
    const els=playerEls;stopSession(els);
    els.shell.classList.remove('open','chrome-hidden','player-error','player-busy');els.panel.hidden=true;els.panel.classList.remove('open');document.body.classList.remove('player-open');
    try{if(document.fullscreenElement===els.shell)document.exitFullscreen()?.catch(()=>{});if(document.pictureInPictureElement===els.video)document.exitPictureInPicture()?.catch(()=>{});}catch(_){}
    try{els.video.pause();els.video.removeAttribute('src');els.video.load();}catch(_){}
    if(els.returnFocus?.isConnected)els.returnFocus.focus({preventScroll:true});
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initLangToggle();
    initMoreTab();
    markActiveNav();
  });

  global.TvproApp = { getLibrary, renderDemoBanner, resolveItem, openItem, openPlayer, closePlayer, toggleFavorite, isFavorite, favoriteButton, toggleHiddenChannel, isHiddenChannel };
})(window);

