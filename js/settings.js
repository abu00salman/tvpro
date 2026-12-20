/*
 * TV Pro v2 — Settings + add/import playlist.
 * See js/playlist-import.js for exactly what is and isn't reproduced faithfully here.
 */
(function (global) {
  'use strict';

  function statusBox(el, kind, text) {
    el.className = 'eyebrow' + (kind === 'error' ? ' settings-error' : '');
    el.textContent = text;
  }

  const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  function fmtCounts(counts) {
    return counts.channels + ' channels · ' + counts.movies + ' movies · ' + counts.series + ' series';
  }

  async function renderPlaylists() {
    const listEl = document.getElementById('playlistList');
    const playlists = await TvproStorage.listPlaylists();
    if (!playlists.length) {
      listEl.innerHTML = '<p class="eyebrow">' + TvproI18n.t('demo.badge') + '</p>';
      return;
    }
    listEl.innerHTML = '';
    playlists.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'settings-card';
      row.style.display = 'flex'; row.style.alignItems = 'center'; row.style.gap = '1rem'; row.style.marginBottom = '.75rem';
      row.innerHTML =
        '<div style="flex:1">' +
        '  <div style="font-weight:700">' + esc(p.name) + (p.active ? ' <span style="color:rgb(var(--accent));font-size:.8125rem;font-weight:600">● active</span>' : '') + '</div>' +
        '  <div class="eyebrow" style="padding:0">' + esc(p.type) + ' · ' + fmtCounts(p.counts || { channels: 0, movies: 0, series: 0 }) + '</div>' +
        '</div>' +
        (p.active ? '' : '<button type="button" class="filter-select" data-action="switch">Switch</button>') +
        '<button type="button" class="filter-select" data-action="delete" style="color:rgb(var(--live))">Delete</button>';
      const switchBtn = row.querySelector('[data-action="switch"]');
      if (switchBtn) switchBtn.addEventListener('click', async () => { await TvproStorage.setActivePlaylist(p.id); location.href = 'index.html'; });
      row.querySelector('[data-action="delete"]').addEventListener('click', async () => {
        if (!confirm('Delete "' + p.name + '"? This removes it from this device only.')) return;
        await TvproStorage.deletePlaylist(p.id);
        await renderPlaylists();
      });
      listEl.appendChild(row);
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const t = TvproI18n.t;
    const library = await TvproApp.getLibrary();

    const currentEl = document.getElementById('currentPlaylist');
    if (library.source === 'real' && library.playlistId) {
      currentEl.textContent = 'Active playlist: ' + (library.channels.length + library.movies.length + library.series.length) + ' items (' +
        library.channels.length + ' channels, ' + library.movies.length + ' movies, ' + library.series.length + ' series).';
    } else {
      currentEl.textContent = t('demo.badge');
    }
    await renderPlaylists();
    const ar=TvproI18n.currentLocale()==='ar',tr=(a,b)=>ar?a:b;
    if(library.playlistType==='m3u-url'&&library.xtream){
      const panel=document.createElement('div');panel.className='settings-card source-upgrade';
      const title=document.createElement('h3');title.textContent=tr('نسخة اشتراك محسّنة','Enhanced subscription');
      const note=document.createElement('p');note.textContent=tr('رابطك يدعم تسجيل Xtream المحتمل. جرّب استيراد نسخة جديدة للحصول على الصور والتصنيفات والحلقات ودليل البرامج من المزود. لن نحذف قائمتك القديمة أو المفضلة.','Your M3U URL appears to support Xtream. Import a separate copy to retrieve provider artwork, categories, episodes and guide. The existing playlist and favorites remain untouched.');
      const button=document.createElement('button');button.type='button';button.className='btn-primary';button.textContent=tr('استيراد كـ Xtream','Import as Xtream');
      const status=document.createElement('p');status.className='eyebrow';status.setAttribute('role','status');
      panel.append(title,note,button,status);document.getElementById('playlistList').after(panel);
      button.addEventListener('click',async()=>{
        button.disabled=true;status.textContent=tr('جارٍ جلب بيانات الاشتراك…','Fetching subscription catalogue…');
        try{const secretPlain=library.xtream,lib=await TvproPlaylistImport.fetchXtreamLibrary(secretPlain);
          if(!lib.channels.length&&!lib.movies.length&&!lib.series.length)throw new Error('empty');
          await TvproStorage.createPlaylist({type:'xtream',name:'Xtream • TV Pro',secretPlain,...lib});
          status.textContent=tr('تمت إضافة النسخة. جارٍ فتح الرئيسية…','Imported. Opening home…');location.href='index.html';
        }catch(_){status.textContent=tr('لم يستجب المزود لطلب Xtream. قائمتك الأصلية ما زالت محفوظة.','The provider did not accept the Xtream request. Your original playlist is unchanged.');button.disabled=false;}
      });
    }

    const gatewayForm=document.getElementById('gatewayForm');
    const gatewayStatus=document.getElementById('gatewayStatus');
    const gatewayCode=document.getElementById('gatewayCode');
    const gateway=window.TvproGateway;
    function showGateway(){gatewayStatus.textContent=gateway.hasAccess()?tr('البوابة مفعلة لهذه الجلسة.','Gateway active for this session.'):tr('أدخل رمز الوصول الذي يوفره مدير الموقع.','Enter the gateway access code from the site owner.');}
    showGateway();
    gatewayForm.addEventListener('submit',async e=>{
      e.preventDefault();const button=document.getElementById('gatewaySubmit');button.disabled=true;
      try{await gateway.activate(gatewayCode.value);gatewayCode.value='';showGateway();}
      catch{gatewayStatus.textContent=tr('لم يتم التفعيل. تأكد من الرمز وأن الخادم مفعّل.','Activation failed. Check the code and server.');}
      finally{button.disabled=false;}
    });
    document.getElementById('gatewayClear').onclick=()=>{gateway.clearAccess();gatewayCode.value='';showGateway();};

    const typeSel = document.getElementById('plType');
    const xtreamFields = document.getElementById('xtreamFields');
    const m3uFields = document.getElementById('m3uFields');
    function syncFields() {
      const isXtream = typeSel.value === 'xtream';
      xtreamFields.style.display = isXtream ? '' : 'none';
      m3uFields.style.display = isXtream ? 'none' : '';
    }
    typeSel.addEventListener('change', syncFields);
    syncFields();

    const form = document.getElementById('addPlaylistForm');
    const statusEl = document.getElementById('addStatus');
    const submitBtn = form.querySelector('[type="submit"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      statusBox(statusEl, 'info', t('title.loading'));
      try {
        const name = document.getElementById('plName').value.trim() || 'My playlist';
        let result;
        if (typeSel.value === 'xtream') {
          const secretPlain = {
            type: 'xtream',
            server: document.getElementById('xtServer').value.trim(),
            username: document.getElementById('xtUser').value.trim(),
            password: document.getElementById('xtPass').value,
          };
          if (!secretPlain.server || !secretPlain.username || !secretPlain.password) throw new Error('missing-fields');
          const lib = await TvproPlaylistImport.fetchXtreamLibrary(secretPlain);
          if (!lib.channels.length && !lib.movies.length && !lib.series.length) throw new Error('empty');
          result = await TvproStorage.createPlaylist({ type: 'xtream', name, secretPlain, ...lib });
        } else {
          const url = document.getElementById('m3uUrl').value.trim();
          if (!url) throw new Error('missing-fields');
          const res = await TvproGateway.fetchWithFallback(url, {}, 15000);
          const text = await res.text();
          if (!/#EXTM3U|#EXTINF/i.test(text.slice(0, 4096))) throw new Error('not-m3u');
          const lib = TvproPlaylistImport.parseM3U(text,url);
          if (!lib.channels.length && !lib.movies.length && !lib.series.length) throw new Error('empty');
          result = await TvproStorage.createPlaylist({ type: 'm3u-url', name, secretPlain: { type: 'm3u-url', url }, ...lib });
        }
        statusBox(statusEl, 'ok', 'Added "' + result.playlist.name + '" (' + result.playlist.counts.channels + ' channels, ' +
          result.playlist.counts.movies + ' movies, ' + result.playlist.counts.series + ' series). Reloading…');
        await renderPlaylists();
        setTimeout(() => { location.href = 'index.html'; }, 1200);
      } catch (err) {
        const msg = err && err.message === 'missing-fields' ? 'Please fill in every field.'
          : err && err.message === 'empty' ? 'No channels/movies/series were returned — check the login details.'
          : err && err.message === 'not-m3u' ? 'That URL did not return a valid M3U playlist.'
          : 'Could not reach the provider. Check the server address and subscription details.';
        statusBox(statusEl, 'error', msg);
      } finally {
        submitBtn.disabled = false;
      }
    });

    // ---- TMDB key (optional, see js/tmdb.js) ----
    const tmdbForm = document.getElementById('tmdbForm');
    const tmdbKeyInput = document.getElementById('tmdbKey');
    const tmdbStatus = document.getElementById('tmdbStatus');
    if (await TvproTmdb.isConfigured()) tmdbKeyInput.placeholder = '•••••••••••••••••••••••••••••••• (saved)';
    tmdbForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const key = tmdbKeyInput.value.trim();
      if (!key) { statusBox(tmdbStatus, 'error', 'Enter a key, or use "Remove key" to clear it.'); return; }
      try {
        await TvproStorage.setTmdbApiKey(key);
        tmdbKeyInput.value = '';
        tmdbKeyInput.placeholder = '•••••••••••••••••••••••••••••••• (saved)';
        statusBox(tmdbStatus, 'ok', 'Saved.');
      } catch (_e) {
        statusBox(tmdbStatus, 'error', 'Could not save — add a playlist first (the key is stored alongside it on this device).');
      }
    });
    document.getElementById('tmdbClear').addEventListener('click', async () => {
      try {
        await TvproStorage.setTmdbApiKey(null);
        tmdbKeyInput.value = ''; tmdbKeyInput.placeholder = '••••••••••••••••••••••••••••••••';
        statusBox(tmdbStatus, 'ok', 'Removed.');
      } catch (_e) { statusBox(tmdbStatus, 'error', 'Nothing to remove.'); }
    });
  });
})(window);

