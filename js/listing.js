/*
 * TV Pro v2 — listing page (movies/series/anime): capsule filters (genre/year/sort/platform)
 * driven by whatever fields actually exist on the loaded items. A real library's items don't
 * currently carry genre/year/platform (the Xtream API/M3U groups only give `group`), so those
 * filters quietly hide themselves when the field is absent instead of showing an empty/fake
 * control — the genre filter falls back to `group` when present.
 */
(function (global) {
  'use strict';

  function uniqueSorted(values) { return [...new Set(values.filter((v) => v !== undefined && v !== null && v !== ''))].sort(); }

  function initListing(type, titleKey) {
    document.addEventListener('DOMContentLoaded', async () => {
      TvproRows.skeletonGrid(document.getElementById('grid'), type === 'channels' ? 24 : 18);

      const library = await TvproApp.getLibrary();
      TvproApp.renderDemoBanner(document.getElementById('main'), library.source);
      const all = (library[type] || []).slice();

      const categoryFor=i=>i.group||i.genre||'';
      const genres=uniqueSorted(all.map(categoryFor));
      const years = uniqueSorted(all.map((i) => i.year)).sort((a, b) => b - a);
      const platforms = uniqueSorted(all.map((i) => i.platform));

      const bar = document.getElementById('filterBar');
      const ar = TvproI18n.currentLocale() === 'ar';
      function select(id, labelKey, options) {
        if (!options.length) return null;
        const wrap = document.createElement('select');
        wrap.className = 'filter-select'; wrap.id = id; wrap.setAttribute('aria-label', TvproI18n.t(labelKey));
        const t = TvproI18n.t;
        wrap.add(new Option(t(labelKey) + ': ' + t('filter.all'), ''));
        options.forEach(o => wrap.add(new Option(String(o), String(o))));
        bar.appendChild(wrap);
        return wrap;
      }
      const genreSel = select('fGenre', 'filter.genre', genres);
      const yearSel = select('fYear', 'filter.year', years);
      const platformSel = select('fPlatform', 'filter.platform', platforms);
      const sortSel = document.createElement('select');
      sortSel.className = 'filter-select'; sortSel.id = 'fSort'; sortSel.setAttribute('aria-label', TvproI18n.t('filter.sort'));
      sortSel.innerHTML = '<option value="newest">' + TvproI18n.t('filter.sort.newest') + '</option><option value="az">' + TvproI18n.t('filter.sort.az') + '</option>';
      bar.appendChild(sortSel);

      const gridEl = document.getElementById('grid');
      const count=document.createElement('p');count.className='eyebrow catalog-count';count.setAttribute('aria-live','polite');gridEl.before(count);
      const emptyEl = document.getElementById('emptyState');

      // Live TV only: lets the user hide dead/unwanted channels out of the grid, and switch
      // to a separate view listing only what's hidden to bring one back. Never applies to
      // movies/series/anime, which have no such concept.
      let favoritesOnly=new URLSearchParams(location.search).get('favorites')==='1';
      const favoriteFilter=document.createElement('button');
      favoriteFilter.type='button';favoriteFilter.className='filter-select favorite-filter';
      favoriteFilter.textContent=ar?'♥ المفضلة':'♥ Favorites';
      favoriteFilter.setAttribute('aria-pressed',String(favoritesOnly));
      favoriteFilter.addEventListener('click',()=>{favoritesOnly=!favoritesOnly;favoriteFilter.setAttribute('aria-pressed',String(favoritesOnly));apply();});
      bar.prepend(favoriteFilter);
      document.addEventListener('tvpro:favoritechange',e=>{if(favoritesOnly&&e.detail.library===library)apply();});
      let showingHidden = false;
      let hiddenToggleBtn = null;
      if (type === 'channels') {
        hiddenToggleBtn = document.createElement('button');
        hiddenToggleBtn.type = 'button';
        hiddenToggleBtn.className = 'filter-select';
        hiddenToggleBtn.addEventListener('click', () => { showingHidden = !showingHidden; apply(); });
        bar.appendChild(hiddenToggleBtn);
      }

      function updateHiddenToggleLabel() {
        if (!hiddenToggleBtn) return;
        const hiddenCount = Object.keys(library.hiddenChannels || {}).length;
        hiddenToggleBtn.textContent = showingHidden
          ? TvproI18n.t('live.back_to_channels')
          : TvproI18n.t('live.show_hidden') + (hiddenCount ? ' (' + hiddenCount + ')' : '');
        hiddenToggleBtn.style.display = showingHidden || hiddenCount ? '' : 'none';
      }

      let sportsFilter, channelSearch;
      const normalize = v => String(v || '').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0640]/g, '');
      if (type === 'channels') {
        sportsFilter = document.createElement('select');
        sportsFilter.className = 'filter-select';
        sportsFilter.setAttribute('aria-label', ar ? 'تصفية القنوات الرياضية' : 'Sports channels');
        [['',ar?'جميع القنوات':'All channels'],['sports',ar?'الرياضة':'Sports'],['bein','beIN SPORTS'],['thmanyah','ثمانية / Thmanyah']].forEach(([v,l]) => sportsFilter.add(new Option(l,v)));
        channelSearch = document.createElement('input');
        channelSearch.type = 'search';
        channelSearch.className = 'filter-select';
        channelSearch.placeholder = ar ? 'ابحث عن قناة' : 'Find channel';
        channelSearch.setAttribute('aria-label', 'Find channel');
        const requested = new URLSearchParams(location.search).get('sport');
        if (['sports','bein','thmanyah'].includes(requested)) sportsFilter.value = requested;
        bar.prepend(channelSearch, sportsFilter);
        sportsFilter.addEventListener('change', apply);
        let timer;
        channelSearch.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(apply, 180); });
      }
      function apply() {
        let items = favoritesOnly ? all.filter(i=>TvproApp.isFavorite(i,library)) : all;
        const bein = /be[\s._-]*in|بي[\s-]*إن|بي[\s-]*ان/i;
        const eight = /ثمانية|ثمانيه|thmanyah|thamania|thmany[a-z]*/i;
        if (sportsFilter?.value) items = items.filter(i => { const label = normalize(i.name + ' ' + (i.group || '')); return sportsFilter.value === 'bein' ? bein.test(label) && !/movie|cinema|drama|entertainment|أفلام/.test(label) : sportsFilter.value === 'thmanyah' ? eight.test(label) : bein.test(label) || eight.test(label) || /sport|رياض|كورة|football/.test(label); });
        if (channelSearch?.value.trim()) items = items.filter(i => normalize(i.name).includes(normalize(channelSearch.value.trim())));
        if (genreSel && genreSel.value) items = items.filter((i) => categoryFor(i) === genreSel.value);
        if (yearSel && yearSel.value) items = items.filter((i) => String(i.year) === yearSel.value);
        if (platformSel && platformSel.value) items = items.filter((i) => i.platform === platformSel.value);
        items = items.slice().sort((a, b) => sortSel.value === 'az' ? a.name.localeCompare(b.name) : (b.addedAt || 0) - (a.addedAt || 0) || (b.year || 0) - (a.year || 0));
        if (type === 'channels') {
          updateHiddenToggleLabel();
          const hidden = library.hiddenChannels || {};
          items = items.filter((i) => showingHidden ? !!hidden[i.id] : !hidden[i.id]);
        }
        count.textContent=items.length.toLocaleString(ar?'ar':'en')+' '+(ar?(type==='channels'?'قناة':'عنوان'):(type==='channels'?'channels':'titles'));
        if (!items.length) { gridEl.innerHTML = ''; emptyEl.style.display = ''; emptyEl.textContent = favoritesOnly ? (ar?'لا توجد مفضلة مطابقة':'No matching favorites') : (type === 'channels' && showingHidden) ? TvproI18n.t('live.no_hidden') : (type==='anime'&&!all.length?(ar?'لا توجد عناصر مصنّفة أنمي في اشتراكك. تحقق من تصنيفات المزود أو استورد نسخة Xtream.':'No titles classified as anime in this subscription. Check provider categories or import an Xtream copy.'):TvproI18n.t('search.empty')); return; }
        emptyEl.style.display = 'none';
        const open = (item) => TvproApp.openItem(item, library);
        const channelOpts = type === 'channels' ? {
          channel: true, hidden: showingHidden,
          onToggleHide: async (item) => { await TvproApp.toggleHiddenChannel(item, library); apply(); },
        } : undefined;
        TvproRows.grid(gridEl, items, open, channelOpts);
      }
      [genreSel, yearSel, platformSel, sortSel].forEach((el) => el && el.addEventListener('change', apply));
      apply();
    });
  }

  global.TvproListing = { initListing };
})(window);
