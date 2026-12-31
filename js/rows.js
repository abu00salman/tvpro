/*
 * TV Pro v2 — shared poster/channel card + horizontal row renderer.
 * Used by Home, listing pages and search results so every card looks and behaves the same.
 */
(function (global) {
  'use strict';

  // Direct HTTPS first, then a short-lived authenticated Altare ticket. Never send
  // subscription image URLs through the retired public gateway.
  function posterUrl(item){return item.logo||null;}
  const imageQueue=[];let imageActive=0;
  function drainImages(){while(imageActive<5&&imageQueue.length){const work=imageQueue.shift();imageActive++;Promise.resolve().then(work).catch(()=>{}).finally(()=>{imageActive--;drainImages();});}}
  const ticketCache=new Map();
  function artworkTicket(raw){
    const gateway=global.TvproGateway;if(!gateway?.hasAccess())return Promise.resolve(null);
    const existing=ticketCache.get(raw);if(existing&&existing.until>Date.now())return existing.job;
    const job=gateway.ticket(raw,'auto').catch(()=>null);
    if(ticketCache.size>=500)ticketCache.delete(ticketCache.keys().next().value);
    ticketCache.set(raw,{job,until:Date.now()+5*60*1000});
    job.then(url=>{if(!url&&ticketCache.get(raw)?.job===job)ticketCache.delete(raw);});return job;
  }
  function loadImageWithFallback(img,rawUrl,onFail=()=>{},onLoad=()=>{}){
    if(!rawUrl){onFail();return;}
    let source;try{source=new URL(rawUrl,location.href);if(!/^https?:$/.test(source.protocol)||source.username||source.password)throw Error();}catch{onFail();return;}
    img.referrerPolicy='no-referrer';
    const attempt=url=>new Promise(resolve=>{
      let done=false,timer;
      const finish=ok=>{if(done)return;done=true;clearTimeout(timer);img.removeEventListener('load',loaded);img.removeEventListener('error',failed);if(!ok)img.removeAttribute('src');resolve(ok);};
      const loaded=()=>finish(img.naturalWidth>0),failed=()=>finish(false);
      img.addEventListener('load',loaded);img.addEventListener('error',failed);
      timer=setTimeout(failed,10000);img.loading='eager';img.src=url;
      if(img.complete&&img.naturalWidth>0)loaded();
    });
    const work=async()=>{
      if(!img.isConnected)return;
      try{
        if((source.protocol==='https:'||source.origin===location.origin)&&await attempt(source.href)){onLoad();return;}
        if(!img.isConnected)return;
        if(source.origin!==location.origin){
          const proxy=await artworkTicket(source.href);
          if(proxy&&img.isConnected&&await attempt(proxy)){onLoad();return;}
        }
      }catch(_){}
      if(img.isConnected)onFail();
    };
    const enqueue=()=>{imageQueue.push(work);drainImages();};
    // Only load cards near the viewport; a bounded queue avoids hundreds of calls on scroll.
    if(typeof IntersectionObserver==='function'){
      const target=img.parentElement||img;
      const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer.disconnect();enqueue();}},{rootMargin:'250px'});
      observer.observe(target);
    }else enqueue();
  }

  function card(item, onOpen, opts) {
    opts = opts || {};
    // Channels are logo tiles (compact, 16:9, logo CONTAINed on a flat card), never
    // movie-style vertical posters — a real logo stretched/cropped into a 2:3 poster is
    // illegible, and that's the one thing the TiviMate-style reference design explicitly
    // rules out for live TV.
    const isChannel = opts.channel || item.kind === 'channel';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card' + (isChannel ? ' card--channel' : opts.wide ? ' card--wide' : '');
    btn.addEventListener('click', () => onOpen(item));

    const poster = document.createElement('span');
    poster.className = 'card__poster';
    poster.style.setProperty('--h', item.hue != null ? item.hue : 215);
    function showFallback() {
      poster.querySelector('.poster-fallback')?.remove();
      poster.setAttribute('data-fallback', '1');
      const span = document.createElement('span');
      span.className = 'poster-fallback';
      const name = String(item.name || '');
      if (isChannel && /be[\s._-]*in|بي[\s-]*ان|بي[\s-]*إن/i.test(name) && !/movie|cinema|drama/i.test(name)) { span.className = 'poster-fallback brand-fallback brand-bein'; span.textContent = 'beIN'; const sub = document.createElement('small'); sub.textContent = 'SPORTS'; span.appendChild(sub); }
      else if (isChannel && /ثمانية|ثمانيه|thmanyah|thamania/i.test(name)) { span.className = 'poster-fallback brand-fallback brand-eight'; span.textContent = 'ثمانية'; }
      else span.textContent = name;
      poster.prepend(span);
    }
    // The honest title/brand placeholder stays visible until an image actually loads.
    showFallback();
    function display(url,onFail){
      const img=document.createElement('img');img.alt='';img.decoding='async';img.className='poster-loading';
      poster.prepend(img);
      loadImageWithFallback(img,url,()=>{img.remove();onFail();},()=>{
        img.classList.remove('poster-loading');poster.querySelector('.poster-fallback')?.remove();poster.removeAttribute('data-fallback');
      });
    }
    let enriched=false;
    function enrichIfVisible(){
      if(enriched||isChannel||!global.TvproCatalog)return;
      enriched=true;
      const run=async()=>{
        if(!poster.isConnected)return;
        const known=global.TvproCatalog.knownArtwork(item),seen=new Set([item.logo]);
        const nextKnown=()=>{if(!poster.isConnected)return;const url=known.shift();if(url){seen.add(url);display(url,nextKnown);}else more();};
        async function more(){const urls=await global.TvproCatalog.artworkCandidates(item).catch(()=>[]);if(!poster.isConnected)return;
          const list=urls.filter(url=>url&&!seen.has(url));function next(){if(poster.isConnected&&list.length)display(list.shift(),next);}next();
        }
        nextKnown();
      };
      if(typeof IntersectionObserver==='function'){
        const obs=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){obs.disconnect();run();}},{rootMargin:'250px'});
        obs.observe(poster);
      }else Promise.resolve().then(run);
    }
    if(item.logo)display(item.logo,enrichIfVisible);else enrichIfVisible();
    if (item.kind === 'channel') {
      // The channel-tile layout already reads as "this is a live channel" on its own (logo
      // tile + number), so it shows only the number — a second "LIVE" badge in the same
      // corner only crowded a 16:9 tile. The red LIVE badge is kept for channels that
      // appear outside that layout (e.g. a plain poster card in search results).
      if (isChannel) {
        if (item.number != null && item.number !== '') { const num = document.createElement('span'); num.className = 'card__channel-num'; num.textContent = '#' + item.number; poster.appendChild(num); }
        if (opts.onToggleHide) {
          const hideBtn = document.createElement('span');
          hideBtn.className = 'card__hide-btn';
          hideBtn.setAttribute('role', 'button');
          hideBtn.setAttribute('tabindex', '0');
          hideBtn.setAttribute('aria-label', global.TvproI18n ? global.TvproI18n.t(opts.hidden ? 'live.unhide' : 'live.hide') : (opts.hidden ? 'Unhide' : 'Hide'));
          hideBtn.innerHTML = opts.hidden
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.3 5.3A10.6 10.6 0 0 1 12 5c7 0 11 7 11 7a13.3 13.3 0 0 1-3.2 3.8M6.4 6.4A13.5 13.5 0 0 0 1 12s4 7 11 7a10.6 10.6 0 0 0 3.6-.6"/></svg>';
          const fire = (e) => { e.preventDefault(); e.stopPropagation(); opts.onToggleHide(item); };
          hideBtn.addEventListener('click', fire);
          hideBtn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') fire(e); });
          poster.appendChild(hideBtn);
        }
      } else {
        const badge = document.createElement('span'); badge.className = 'card__live-badge'; badge.textContent = 'LIVE'; poster.appendChild(badge);
      }
    }
    btn.appendChild(poster);

    const title = document.createElement('div');
    title.className = 'card__title';
    title.textContent = item.name;
    btn.appendChild(title);

    const metaParts = [];
    if (!isChannel) {
      if (item.year) metaParts.push(item.year);
      if (item.genre || item.group) metaParts.push(item.genre || item.group);
      if (item.region || item.country) metaParts.push(item.region || item.country);
      if (item.language || item.audioLanguage) metaParts.push(item.language || item.audioLanguage);
      if (item.quality) metaParts.push((global.TvproI18n ? global.TvproI18n.t('filter.quality') : 'Source quality tag') + ': ' + item.quality);
      if (Number(item.rating) > 0) metaParts.push('★ ' + item.rating);
    }
    if (metaParts.length) {
      const meta = document.createElement('div');
      meta.className = 'card__meta';
      meta.textContent = metaParts.join(' · ');
      btn.appendChild(meta);
    }
    const favorite=global.TvproApp?.favoriteButton(item);
    if(!favorite)return btn;
    const wrapper=document.createElement('div');
    wrapper.className=btn.className+' card-with-favorite';
    btn.className='card__open';
    wrapper.append(btn,favorite);
    return wrapper;
  }

  function row(container, titleKey, items, onOpen, opts) {
    if (!items || !items.length) return;
    const section = document.createElement('section');
    const head = document.createElement('div');
    head.className = 'row-head';
    const h2 = document.createElement('h2');
    h2.setAttribute('data-i18n', titleKey);
    h2.textContent = global.TvproI18n ? global.TvproI18n.t(titleKey) : titleKey;
    head.appendChild(h2);
    if (opts && opts.href) {
      const link = document.createElement('a'); link.className = 'see-all';
      link.href = opts.href;
      link.textContent = (global.TvproI18n ? global.TvproI18n.t('home.see_all') : 'See all') + ' ';
      const arrow = document.createElement('span'); arrow.className = 'see-all-arrow'; arrow.textContent = '›';
      link.append(arrow); head.append(link);
    }
    section.appendChild(head);

    const scroll = document.createElement('div');
    scroll.className = 'row-scroll' + (opts && opts.channel ? ' row-scroll--channels' : '');
    items.forEach((item) => scroll.appendChild(card(item, onOpen, opts)));
    section.appendChild(scroll);
    container.appendChild(section);
  }

  const GRID_PAGE_SIZE = 24;
  const groupObservers = new WeakMap();
  const gridObservers = new WeakMap();

  /** Renders the first page of a grid immediately, then grows it a page at a time as the
   *  user scrolls near the bottom, instead of building every card (and proxying every
   *  poster through a gateway) up front — real IPTV libraries commonly run into the
   *  thousands of channels/movies, where that previously meant thousands of DOM nodes and
   *  network requests created in one shot before anything could even paint. If
   *  IntersectionObserver isn't available, falls back to rendering everything at once
   *  (the previous behavior) rather than silently hiding items past the first page. */
  function grid(container, items, onOpen, opts) {
    gridObservers.get(container)?.disconnect();
    container.innerHTML = '';
    container.className = 'grid-posters' + (opts && opts.channel ? ' grid-posters--channels' : '');
    if (typeof IntersectionObserver !== 'function') {
      items.forEach((item) => container.appendChild(card(item, onOpen, opts)));
      return;
    }
    let rendered = 0;
    const sentinel = document.createElement('div');
    sentinel.className = 'grid-posters__sentinel';
    sentinel.setAttribute('aria-hidden', 'true');
    function renderNextPage() {
      const end = Math.min(rendered + GRID_PAGE_SIZE, items.length);
      for (; rendered < end; rendered++) container.insertBefore(card(items[rendered], onOpen, opts), sentinel);
      if (rendered >= items.length) { observer.disconnect(); sentinel.remove(); }
    }
    const observer = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) renderNextPage(); });
    gridObservers.set(container, observer);
    container.appendChild(sentinel);
    observer.observe(sentinel);
    renderNextPage();
  }

  /** Groups channels by their category (genre/group field) into labeled sections, each its
   *  own compact tile grid — the TiviMate-style "browse by category" layout the live-TV
   *  reference design uses, instead of one flat alphabetical wall of channels. */
  function groupedChannelGrid(container, items, onOpen, opts) {
    groupObservers.get(container)?.disconnect();
    container.innerHTML = '';
    container.className = 'channel-groups';
    const pending = new WeakMap();
    const groupObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        groupObserver.unobserve(entry.target);
        const render = pending.get(entry.target); pending.delete(entry.target); if (render) render();
      }
    }, {rootMargin:'200px'}) : null;
    if (groupObserver) groupObservers.set(container, groupObserver);
    const byGroup = new Map();
    items.forEach((item) => {
      const key = item.genre || item.group || '';
      if (!byGroup.has(key)) byGroup.set(key, []);
      byGroup.get(key).push(item);
    });
    const keys = [...byGroup.keys()].sort((a, b) => {
      if (!a) return 1; if (!b) return -1; return a.localeCompare(b);
    });
    keys.forEach((key) => {
      const section = document.createElement('section');
      section.className = 'channel-group';
      const h = document.createElement('h3');
      h.className = 'channel-group__title';
      h.textContent = key || (global.TvproI18n ? global.TvproI18n.t('filter.all') : 'Other');
      section.appendChild(h);
      const gridEl = document.createElement('div');
      section.appendChild(gridEl);
      container.appendChild(section);
      const render = () => { gridEl.style.minHeight = ''; grid(gridEl, byGroup.get(key), onOpen, Object.assign({ channel: true }, opts)); };
      if (groupObserver) { gridEl.style.minHeight = '180px'; pending.set(gridEl, render); groupObserver.observe(gridEl); } else render();
    });
  }

  /** Placeholder cards/rows shown while the library is still loading (IndexedDB read, or a
   *  real provider's catalog fetch), so the page first paints a familiar layout instead of a
   *  blank main — replaced in place by the real grid()/row() call once data is ready. Pure
   *  markup, no data of its own, so there's nothing here to mistake for real content. */
  function skeletonCard(wide) {
    const card = document.createElement('div');
    card.className = 'card skeleton-card' + (wide ? ' card--wide' : '');
    const poster = document.createElement('span');
    poster.className = 'card__poster skeleton';
    card.appendChild(poster);
    return card;
  }

  function skeletonGrid(container, count) {
    container.innerHTML = '';
    container.className = 'grid-posters skeleton-grid';
    for (let i = 0; i < (count || 18); i++) container.appendChild(skeletonCard());
  }

  function skeletonRows(container, count) {
    container.innerHTML = '';
    for (let i = 0; i < (count || 4); i++) {
      const section = document.createElement('section');
      const head = document.createElement('div');
      head.className = 'row-head';
      const h2 = document.createElement('span');
      h2.className = 'skeleton skeleton-text';
      head.appendChild(h2);
      section.appendChild(head);
      const scroll = document.createElement('div');
      scroll.className = 'row-scroll';
      for (let c = 0; c < 6; c++) scroll.appendChild(skeletonCard(i === 0));
      section.appendChild(scroll);
      container.appendChild(section);
    }
  }

  global.TvproRows = { card, row, grid, groupedChannelGrid, posterUrl, loadImageWithFallback, skeletonGrid, skeletonRows };
})(window);
