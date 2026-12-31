/*
 * TV Pro v2 — TV guide (EPG), rebuilt as a TiviMate-style horizontal timeline grid:
 * a frozen channel column on the start side, a frozen header row of time ticks, and a
 * "now" line moving across live program blocks — instead of the earlier vertical list of
 * cards. The Xtream fetch logic itself (get_short_epg / get_simple_data_table, base64
 * title decoding) is unchanged, reused via js/xtream.js.
 */
(function (global) {
  'use strict';

  function decode(s,plain) { return plain?String(s||''):TvproXtream.b64(s); }
  function xmlTimestamp(value){const m=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?/.exec(value||'');if(!m)return NaN;const offset=m[7]?(m[7]==='+'?1:-1)*(Number(m[8])*60+Number(m[9])):0;return Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6])/1000-offset*60;}
  function nowNext(programs, now = Date.now() / 1000) {
    const ordered = (programs || []).filter((p) =>
      Number.isFinite(Number(p.start_timestamp)) && Number.isFinite(Number(p.stop_timestamp)) &&
      Number(p.stop_timestamp) > Number(p.start_timestamp))
      .sort((a, b) => Number(a.start_timestamp) - Number(b.start_timestamp));
    const current = ordered.find((p) => now >= Number(p.start_timestamp) && now < Number(p.stop_timestamp)) || null;
    const next = ordered.find((p) => Number(p.start_timestamp) >= (current ? Number(current.stop_timestamp) : now)) || null;
    return { current, next };
  }
  async function loadXml(url){
    if(!/^https?:\/\//i.test(url||''))return new Map();
    const r=await TvproGateway.fetchWithFallback(url,{},10000);
    const reader=r.body?.getReader();if(!reader)return new Map();
    let bytes=0,chunks=[],timer;
    try{const read=async()=>{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>16000000)throw Error('guide-too-large');chunks.push(value);}};await Promise.race([read(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error('timeout')),15000);})]);}finally{clearTimeout(timer);reader.cancel().catch(()=>{});}
    const data=await new Blob(chunks).text(),doc=new DOMParser().parseFromString(data,'application/xml');if(doc.querySelector('parsererror'))throw Error('invalid-guide');
    const map=new Map(),now=Date.now()/1000;
    for(const p of doc.querySelectorAll('programme')){const id=p.getAttribute('channel'),start=xmlTimestamp(p.getAttribute('start')),stop=xmlTimestamp(p.getAttribute('stop'));if(!id||!Number.isFinite(start)||!Number.isFinite(stop)||stop<=start||stop<now-86400||start>now+172800)continue;if(!map.has(id))map.set(id,[]);map.get(id).push({start_timestamp:start,stop_timestamp:stop,title:p.querySelector('title')?.textContent||'',plain:true});}
    return map;
  }

  const SLOT_MIN = 30;           // minutes per header tick
  const PX_PER_MIN = window.innerWidth < 640 ? 2.4 : 4; // timeline horizontal scale (narrower on phones)
  const WINDOW_HOURS = 4;        // visible window width
  const ROW_H = 60;              // px, must match --epg-row-h in CSS

  function makeLimiter(max) {
    let active = 0; const queue = [];
    const next = () => { if (active >= max || !queue.length) return; active++; const job = queue.shift(); job().finally(() => { active--; next(); }); };
    return (job) => new Promise((resolve) => { queue.push(() => job().then(resolve, resolve)); next(); });
  }
  const limiter = makeLimiter(4);

  function fmtTime(ts) { return new Date(ts * 1000).toLocaleTimeString(TvproI18n.currentLocale(), { hour: '2-digit', minute: '2-digit' }); }

  global.TvproGuide={xmlTimestamp,nowNext};
  document.addEventListener('DOMContentLoaded', async () => {
    const statusEl = document.getElementById('guideStatus');
    const sidebarEl = document.getElementById('epgSidebar');
    const sidebarMobileEl = document.getElementById('epgCategoriesMobile');
    const gridEl = document.getElementById('epgGrid');
    const searchEl = document.getElementById('guideSearch');
    const prevBtn = document.getElementById('epgPrev');
    const nextBtn = document.getElementById('epgNext');
    const nowBtn = document.getElementById('epgNowBtn');
    const previewEl = document.getElementById('epgPreview');
    const previewLogo = document.getElementById('epgPreviewLogo');
    const previewTitle = document.getElementById('epgPreviewTitle');
    const previewMeta = document.getElementById('epgPreviewMeta');
    const previewDesc = document.getElementById('epgPreviewDesc');
    const previewPlay = document.getElementById('epgPreviewPlay');

    const library = await TvproApp.getLibrary();
    TvproApp.renderDemoBanner(document.getElementById('main'), library.source);
    if (library.source === 'demo') { statusEl.textContent = TvproI18n.t('guide.unavailable'); return; }
    const ar=TvproI18n.currentLocale()==='ar',tr=(a,b)=>ar?a:b;
    const secret=library.xtream;
    const allChannels=(library.channels||[]).filter(c=>!library.hiddenChannels?.[c.id]).map(c=>({...c,epgRef:TvproCatalog.streamRef(c,secret)})).sort((a,b)=>(Number(a.number)||0)-(Number(b.number)||0));
    if(!allChannels.length){statusEl.textContent=TvproI18n.t('guide.unavailable');return;}
    const xmlPromise=library.epgUrl&&allChannels.some(c=>c.tvgId)
      ? loadXml(library.epgUrl).then((programs)=>({programs,failed:false}), (error)=>({programs:new Map(),failed:true,error}))
      : Promise.resolve({programs:new Map(),failed:false});
    if((!secret||!allChannels.some(c=>c.epgRef))&&!library.epgUrl){
      const notice=document.createElement('div');notice.className='demo-banner';
      const wording=document.createElement('span');wording.textContent=tr('لا توجد بيانات دليل برامج متوافقة مع هذا المصدر. يمكنك تصفح القنوات وتشغيلها، أو إضافة اشتراك Xtream من الإعدادات.','No compatible guide data from this source. You can browse and play channels or add an Xtream subscription in Settings.');
      const link=document.createElement('a');link.href='settings.html';link.textContent=tr('الإعدادات','Settings');notice.append(wording,link);document.getElementById('main').prepend(notice);
    }
    statusEl.textContent=allChannels.length+' '+TvproI18n.t('guide.channels_count');

    const programCache = new Map(); // channel id -> program list (raw epg_listings)
    let selectedChannel = null;
    let windowStart = Math.floor(Date.now() / 1000 / (SLOT_MIN * 60)) * (SLOT_MIN * 60) - SLOT_MIN * 60; // half a slot before "now", floored to the slot grid

    function windowSeconds() { return WINDOW_HOURS * 3600; }

    // ---- sidebar categories ----
    const categories = [...new Set(allChannels.map((c) => c.genre || c.group || ''))].sort((a, b) => {
      if (!a) return 1; if (!b) return -1; return a.localeCompare(b);
    });
    let activeCategory = '';
    function renderCategoryButtons(container, isMobile) {
      container.innerHTML = '';
      const allBtn = document.createElement('button');
      allBtn.type = 'button'; allBtn.textContent = TvproI18n.t('guide.all_categories');
      allBtn.setAttribute('aria-current', String(activeCategory === ''));
      allBtn.addEventListener('click', () => setCategory(''));
      container.appendChild(allBtn);
      categories.forEach((cat) => {
        if (!cat) return;
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = cat;
        b.setAttribute('aria-current', String(activeCategory === cat));
        b.addEventListener('click', () => setCategory(cat));
        container.appendChild(b);
      });
    }
    function setCategory(cat) {
      activeCategory = cat;
      renderCategoryButtons(sidebarEl, false);
      renderCategoryButtons(sidebarMobileEl, true);
      applyFilter();
    }

    // ---- preview panel ----
    function showPreview(channel, program) {
      selectedChannel = channel;
      previewEl.style.display = 'flex';
      previewPlay.style.display = '';
      previewLogo.innerHTML = '';
      if (channel.logo) {
        const img = document.createElement('img');
        img.alt = '';
        previewLogo.appendChild(img);
        TvproRows.loadImageWithFallback(img, channel.logo, () => { previewLogo.textContent=channel.name.slice(0,3); });
      } else {
        previewLogo.textContent=channel.name.slice(0,3);
      }
      previewTitle.textContent = channel.name + (channel.number != null ? ' · #' + channel.number : '');
      const { current, next } = nowNext(programCache.get(channel.id) || []);
      const selected = program || current;
      if (selected) {
        const start = Number(selected.start_timestamp), stop = Number(selected.stop_timestamp);
        previewMeta.textContent = fmtTime(start) + ' – ' + fmtTime(stop);
        const nowLabel = current ? TvproI18n.t('guide.now_label') + ': ' + decode(current.title, current.plain) : '';
        const nextLabel = next ? TvproI18n.t('guide.next_label') + ': ' + decode(next.title, next.plain) : '';
        previewDesc.textContent = [nowLabel, nextLabel].filter(Boolean).join('\n') || decode(selected.title, selected.plain) || TvproI18n.t('guide.no_program');
      } else {
        previewMeta.textContent = '';
        previewDesc.textContent = programCache.has(channel.id)
          ? TvproI18n.t('guide.unavailable')
          : TvproI18n.t('guide.loading');
      }
      previewPlay.onclick = () => TvproApp.openPlayer(channel, library);
    }

    // ---- timeline header ----
    function renderHeader() {
      const header = document.createElement('div');
      header.className = 'epg-grid__header';
      const spacer = document.createElement('div');
      spacer.className = 'epg-grid__channelspacer';
      header.appendChild(spacer);
      const ticks = document.createElement('div');
      ticks.className = 'epg-timeline__header';
      ticks.style.width = (windowSeconds() / 60 * PX_PER_MIN) + 'px';
      const slots = windowSeconds() / 60 / SLOT_MIN;
      for (let i = 0; i < slots; i++) {
        const t = windowStart + i * SLOT_MIN * 60;
        const span = document.createElement('span');
        span.style.width = (SLOT_MIN * PX_PER_MIN) + 'px';
        span.textContent = fmtTime(t);
        ticks.appendChild(span);
      }
      header.appendChild(ticks);
      return header;
    }

    function positionStyle(start, stop) {
      const winEnd = windowStart + windowSeconds();
      const clampedStart = Math.max(start, windowStart);
      const clampedStop = Math.min(stop, winEnd);
      const left = (clampedStart - windowStart) / 60 * PX_PER_MIN;
      const width = Math.max(((clampedStop - clampedStart) / 60 * PX_PER_MIN), 20);
      return 'left:' + left.toFixed(1) + 'px;width:' + width.toFixed(1) + 'px;';
    }

    function renderRow(ch) {
      const row = document.createElement('div');
      row.className = 'epg-grid__row';

      const chCell = document.createElement('button');
      chCell.type = 'button';
      chCell.className = 'epg-channel-cell';
      chCell.innerHTML='<span class="epg-channel-cell__logo"></span><span><span class="epg-channel-cell__name"></span><span class="epg-channel-cell__num"></span></span>';
      chCell.querySelector('.epg-channel-cell__name').textContent=ch.name;chCell.querySelector('.epg-channel-cell__num').textContent=ch.number!=null?' #'+ch.number:'';
      const logoSlot = chCell.querySelector('.epg-channel-cell__logo');
      if (ch.logo) {
        const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy';
        logoSlot.appendChild(img);
        TvproRows.loadImageWithFallback(img, ch.logo, () => { logoSlot.innerHTML = ''; });
      }
      chCell.addEventListener('click', () => {
        document.querySelectorAll('.epg-channel-cell[aria-current="true"]').forEach((el) => el.removeAttribute('aria-current'));
        chCell.setAttribute('aria-current', 'true');
        const cached = programCache.get(ch.id);
        const now = Date.now() / 1000;
        const current = cached && cached.find((p) => now >= Number(p.start_timestamp) && now < Number(p.stop_timestamp));
        showPreview(ch, current);
      });
      row.appendChild(chCell);

      const track = document.createElement('div');
      track.className = 'epg-timeline-cell';
      track.style.width = (windowSeconds() / 60 * PX_PER_MIN) + 'px';
      track.innerHTML = '<div class="eyebrow" style="padding:.5rem .75rem;">' + TvproI18n.t('title.loading') + '</div>';
      row.appendChild(track);

      row._channel = ch;
      row._track = track;
      row._load = () => limiter(async () => {
        setTrackState(track, TvproI18n.t('guide.loading'));
        try {
          let items=programCache.get(ch.id);
          if(!items){
            const xml=await xmlPromise;
            items=ch.tvgId ? xml.programs.get(ch.tvgId) : null;
            if(!items&&secret&&ch.epgRef){items=await TvproXtream.getSimpleDataTable(secret,ch.epgRef.id);if(!items.length)items=await TvproXtream.getShortEpg(secret,ch.epgRef.id,10);}
            if(!items&&xml.failed&&!secret)throw xml.error;
            items=items||[];
          }
          programCache.set(ch.id, items);
          renderProgramsInTrack(row);
          if (selectedChannel?.id === ch.id) showPreview(ch);
        } catch (_e) {
          setTrackState(track, TvproI18n.t('guide.error'), () => row._load());
        }
      });
      return row;
    }

    function setTrackState(track, message, retry) {
      track.replaceChildren();
      const label = document.createElement('span');
      label.className = 'eyebrow';
      label.textContent = message;
      track.appendChild(label);
      if (retry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'epg-track-retry';
        button.textContent = TvproI18n.t('guide.retry');
        button.addEventListener('click', retry);
        track.appendChild(button);
      }
    }

    function renderProgramsInTrack(row) {
      const ch = row._channel;
      const track = row._track;
      const items = programCache.get(ch.id) || [];
      const winEnd = windowStart + windowSeconds();
      const now = Date.now() / 1000;
      const visible = items.filter((it) => Number(it.stop_timestamp) > windowStart && Number(it.start_timestamp) < winEnd);
      track.innerHTML = '';
      if (!visible.length) { setTrackState(track, TvproI18n.t('guide.unavailable')); return; }
      visible.forEach((it) => {
        const start = Number(it.start_timestamp), stop = Number(it.stop_timestamp);
        const live = now >= start && now < stop;
        const block = document.createElement('button');
        block.type = 'button';
        block.className = 'epg-prog';
        block.style.cssText = positionStyle(start, stop);
        if (live) block.setAttribute('aria-current', 'true');
        block.innerHTML='<span class="epg-prog__title"></span><span class="epg-prog__time"></span>';block.firstChild.textContent=decode(it.title,it.plain)||'—';block.lastChild.textContent=fmtTime(start);
        block.addEventListener('click', (e) => { e.stopPropagation(); showPreview(ch, it); });
        track.appendChild(block);
      });
    }

    let observer;
    function observeRow(row) {
      if (!observer) {
        observer = new IntersectionObserver((entries) => {
          entries.forEach((e) => { if (e.isIntersecting) { observer.unobserve(e.target); e.target._load(); } });
        }, { root: document.querySelector('.epg-grid-wrap'), rootMargin: '400px' });
      }
      observer.observe(row);
    }

    let currentRows = [];
    function renderGrid(list) {
      observer?.disconnect();
      gridEl.innerHTML = '';
      gridEl.appendChild(renderHeader());
      currentRows = list.map((ch) => renderRow(ch));
      currentRows.forEach((row) => { gridEl.appendChild(row); observeRow(row); });
    }

    function applyFilter() {
      const q = searchEl.value.trim().toLowerCase();
      let list = allChannels;
      if (activeCategory) list = list.filter((c) => (c.genre || c.group || '') === activeCategory);
      if (q) list = list.filter((c) => String(c.number).includes(q) || (c.name || '').toLowerCase().includes(q));
      renderGrid(list);
    }

    function shiftWindow(hours) {
      windowStart += hours * 3600;
      // Re-render just the header + re-position already-cached programs; refetch is unnecessary
      // since get_simple_data_table already returns the channel's whole day.
      const header = gridEl.querySelector('.epg-grid__header');
      if (header) header.replaceWith(renderHeader());
      currentRows.forEach((row) => {
        row._track.style.width = (windowSeconds() / 60 * PX_PER_MIN) + 'px';
        if (programCache.has(row._channel.id)) renderProgramsInTrack(row);
      });
    }
    function resetToNow() {
      windowStart = Math.floor(Date.now() / 1000 / (SLOT_MIN * 60)) * (SLOT_MIN * 60) - SLOT_MIN * 60;
      const header = gridEl.querySelector('.epg-grid__header');
      if (header) header.replaceWith(renderHeader());
      currentRows.forEach((row) => { if (programCache.has(row._channel.id)) renderProgramsInTrack(row); });
    }

    renderCategoryButtons(sidebarEl, false);
    renderCategoryButtons(sidebarMobileEl, true);
    renderGrid(allChannels);
    previewTitle.textContent = '';
    previewDesc.textContent = TvproI18n.t('guide.select_channel');
    previewEl.style.display = 'flex';
    previewLogo.innerHTML = '';
    previewPlay.style.display = 'none';

    prevBtn.addEventListener('click', () => shiftWindow(-2));
    nextBtn.addEventListener('click', () => shiftWindow(2));
    nowBtn.addEventListener('click', resetToNow);

    let t;
    searchEl.addEventListener('input', () => { clearTimeout(t); t = setTimeout(applyFilter, 150); });

    document.addEventListener('tvpro:locale', () => {
      renderCategoryButtons(sidebarEl, false);
      renderCategoryButtons(sidebarMobileEl, true);
      searchEl.placeholder = TvproI18n.t('guide.search');
      searchEl.setAttribute('aria-label', TvproI18n.t('guide.search'));
      currentRows.forEach((row) => {
        if (programCache.has(row._channel.id)) renderProgramsInTrack(row);
      });
    });
    searchEl.placeholder = TvproI18n.t('guide.search');
    searchEl.setAttribute('aria-label', TvproI18n.t('guide.search'));
  });
})(window);
