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

    const label=(id,a,b)=>{document.getElementById(id).textContent=tr(a,b);};
    label('playlistHeading','اشتراكاتك','Your playlists');label('addHeading','إضافة اشتراك','Add a playlist');
    label('nameLabel','اسم الاشتراك','Name');label('typeLabel','نوع الاشتراك','Source type');
    label('serverLabel','عنوان الخادم','Server URL');label('userLabel','اسم المستخدم','Username');label('passLabel','كلمة المرور','Password');
    label('m3uLabel','رابط M3U','M3U URL');label('fileLabel','ملف M3U','M3U file');label('addSubmit','إضافة الاشتراك','Add playlist');

    const typeSel = document.getElementById('plType');
    const xtreamFields = document.getElementById('xtreamFields');
    const m3uFields = document.getElementById('m3uFields');
    function syncFields() {
      const isXtream = typeSel.value === 'xtream';
      xtreamFields.style.display = isXtream ? '' : 'none';
      m3uFields.style.display = typeSel.value==='m3u' ? '' : 'none';
      document.getElementById('fileFields').style.display=typeSel.value==='m3u-file'?'':'none';
    }
    typeSel.options[1].textContent=tr('رابط قائمة M3U','M3U playlist URL');typeSel.options[2].textContent=tr('ملف M3U من الجهاز','M3U file');
    typeSel.addEventListener('change', syncFields);
    syncFields();

    const form = document.getElementById('addPlaylistForm');
    const statusEl = document.getElementById('addStatus');
    const submitBtn = form.querySelector('[type="submit"]');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      submitBtn.disabled = true;
      statusBox(statusEl, 'info', tr('جارٍ استيراد الاشتراك… قد تستغرق القوائم الكبيرة نحو دقيقة.','Importing subscription… large lists may take about a minute.'));
      try {
        const name = document.getElementById('plName').value.trim() || 'My playlist';
        let result, unavailable=0;
        const fallback=kind=>statusBox(statusEl,'info',kind==='xtream'?tr('تعذرت قراءة القائمة؛ جارٍ تجربة بيانات Xtream من الرابط…','Playlist unavailable; trying Xtream details from the URL…'):tr('جارٍ تجربة قائمة M3U من المزود…','Trying provider M3U playlist…'));
        if (typeSel.value === 'xtream') {
          const secretPlain = {
            type: 'xtream',
            server: document.getElementById('xtServer').value.trim(),
            username: document.getElementById('xtUser').value.trim(),
            password: document.getElementById('xtPass').value,
          };
          if (!secretPlain.server || !secretPlain.username || !secretPlain.password) throw new Error('missing-fields');
          const lib=await TvproPlaylistImport.importXtream(secretPlain,fallback);unavailable=lib.unavailable||0;
          result=await TvproStorage.createPlaylist({name,...lib});
        } else {
          const fileMode=typeSel.value==='m3u-file';
          let url='',text;
          if(fileMode){
            const file=document.getElementById('m3uFile').files[0];if(!file)throw new Error('missing-fields');if(file.size>64*1024*1024)throw new Error('catalog-too-large');text=await file.text();
          }else{
            url=document.getElementById('m3uUrl').value.trim();if(!url)throw new Error('missing-fields');
            if(!/^https?:\/\//i.test(url))url='http://'+url;
          }
          const lib=fileMode?{type:'m3u-file',...TvproPlaylistImport.parsePlaylist(text)}:await TvproPlaylistImport.importM3UUrl(url,fallback);
          unavailable=lib.unavailable||0;
          result=await TvproStorage.createPlaylist({name,...lib});
        }
        statusBox(statusEl,'ok',tr('تمت إضافة الاشتراك: ','Subscription added: ')+fmtCounts(result.playlist.counts)+(unavailable?tr(' — بعض أقسام المزود لم تستجب.',' — Some provider categories did not respond.'):''));
        await renderPlaylists();
        setTimeout(() => { location.href = 'index.html'; }, unavailable?5000:1200);
      } catch (err) {
        const messages={
          'missing-fields':tr('أكمل الحقول المطلوبة.','Fill in the required fields.'),
          'empty':tr('لم يرجع المزود أي قنوات أو أفلام. تحقق من الاشتراك.','No titles returned. Check your subscription.'),
          'not-m3u':tr('هذا ليس رابط قائمة M3U صالحًا.','This is not a valid M3U playlist.'),
          'gateway-access-required':tr('تعذر الاتصال ببوابة التشغيل. أعد المحاولة.','Could not connect to the playback gateway. Retry.'),
          'gateway-unavailable':tr('بوابة Altare غير متاحة الآن.','Altare gateway is currently unavailable.'),
          'source-not-allowed':tr('عنوان المزود أو منفذه غير مسموح به في البوابة.','The provider address or port is not permitted by the gateway.'),
          'invalid-source':tr('عنوان الخادم غير صالح.','Invalid server address.'),
          'catalog-timeout':tr('انتهت مهلة استجابة المزود. حاول مجددًا أو استورد ملف M3U.','Provider timed out. Retry or import an M3U file.'),
          'catalog-too-large':tr('القائمة أكبر من الحد المدعوم (64 ميغابايت).','Playlist exceeds the supported 64 MB limit.'),
          'provider-http-401':tr('رفض المزود بيانات الاشتراك (401).','Provider rejected subscription credentials (401).'),
          'provider-http-403':tr('رفض المزود الاتصال (403). تحقق من المزود وصلاحية الاشتراك.','Provider denied access (403). Check the provider and subscription.'),
          'provider-http-404':tr('مسار الاشتراك غير موجود لدى المزود (404).','Subscription endpoint not found (404).'),
          'catalog-network':tr('انقطع الاتصال أثناء تنزيل القائمة. حاول مجددًا.','Connection interrupted while downloading the playlist. Retry.'),
          'gateway-busy':tr('بوابة التشغيل مشغولة مؤقتًا. حاول بعد قليل.','Gateway busy. Please retry shortly.'),
          'gateway-ticket-expired':tr('انتهت جلسة الاتصال. أعد المحاولة.','Connection session expired. Retry.'),
          'provider-http-502':tr('تعذر الاتصال بخادم المزود من الاستضافة (502).','Hosting could not reach provider (502).'),
          'provider-http-504':tr('تأخر رد خادم المزود (504).','Provider timed out (504).'),
          'invalid-catalog':tr('استجابة المزود ليست قائمة M3U أو بيانات Xtream صالحة.','Provider did not return a valid M3U or Xtream catalogue.')
        };
        const msg=messages[err?.message]||tr('تعذر الاستيراد. تحقق من اتصال المزود أو جرّب استيراد ملف M3U.','Import failed. Check the provider or try importing an M3U file.');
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

