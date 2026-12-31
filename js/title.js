/* Title details and episode browser. Render saved metadata first, then enrich asynchronously. */
(function(global) {
  'use strict';
  const fmtDuration=s=>Number(s)>0?(Math.floor(s/3600)?Math.floor(s/3600)+'h ':'')+Math.floor(s%3600/60)+'m':null;
  document.addEventListener('DOMContentLoaded',async()=>{
    const params=new URLSearchParams(location.search),kind=params.get('kind'),id=params.get('id');
    const t=TvproI18n.t,ar=TvproI18n.currentLocale()==='ar',tr=(a,e)=>ar?a:e;
    const root=document.getElementById('titleRoot');
    root.textContent=t('title.loading');root.setAttribute('aria-busy','true');
    const library=await TvproApp.getLibrary();
    TvproApp.renderDemoBanner(document.getElementById('main'),library.source);
    const item=kind&&id?TvproApp.resolveItem(library,kind,id):null;
    if(!item){root.textContent=t('title.not_found');root.removeAttribute('aria-busy');return;}
    document.title=item.name+' — TV Pro';
    const isSeries=kind==='series'||kind==='anime';
    const isXtream=library.source==='real'&&library.secret?.type==='xtream';
    let detail={plot:item.plot,genre:item.genre||item.group,duration:item.duration,backdrop:item.backdrop||item.logo,year:item.year};
    let seasons=Array.isArray(item.seasons)?item.seasons:[];
    const historyKey=TvproStorage.favoriteKey(item.kind,item.id);
    const watch=()=>library.history?.[historyKey]||{};
    const hero=document.createElement('div');hero.className='title-hero';hero.style.setProperty('--h',item.hue??215);
    const back=document.createElement('button');back.type='button';back.className='icon-btn title-back';back.setAttribute('aria-label',t('title.back'));back.textContent=ar?'→':'←';
    back.addEventListener('click',()=>history.length>1?history.back():location.assign('index.html'));hero.append(back);
    let media=null,paintRevision=0;
    function paintImage(){
      const revision=++paintRevision,urls=[...new Set((innerWidth<768?[item.logo,detail.poster,detail.backdrop]:[detail.backdrop,detail.poster,item.logo]).filter(Boolean))];
      if(media)media.remove();
      const fallback=()=>{const d=document.createElement('div');d.className='title-hero__media';d.setAttribute('data-fallback','1');if(media)media.replaceWith(d);else hero.append(d);media=d;};
      fallback();
      const seen=new Set();let enriched=false;
      async function next(){
        if(revision!==paintRevision)return;
        const url=urls.shift();
        if(!url){
          if(enriched)return;enriched=true;
          const candidates=await TvproCatalog.artworkCandidates(item).catch(()=>[]);
          if(revision!==paintRevision)return;
          urls.push(...candidates.filter(u=>!seen.has(u)));if(urls.length)next();return;
        }
        seen.add(url);
        const img=document.createElement('img');img.className='title-hero__media';img.alt='';media.replaceWith(img);media=img;
        TvproRows.loadImageWithFallback(img,url,()=>{if(revision===paintRevision&&media===img){fallback();next();}});
      }
      next();
    }
    paintImage();
    const body=document.createElement('div');body.className='title-hero__body';
    const h1=document.createElement('h1');h1.className='title-hero__title';h1.textContent=item.name;h1.dir='auto';
    const meta=document.createElement('div');meta.className='title-hero__meta';
    const plot=document.createElement('p');plot.className='title-hero__plot';plot.dir='auto';
    function paintMeta(){
      meta.replaceChildren();
      [Number(item.rating)>0?'★ '+item.rating:null,detail.year,detail.genre,fmtDuration(detail.duration)].filter(Boolean).forEach(v=>{const s=document.createElement('span');s.textContent=v;meta.append(s);});
      plot.textContent=detail.plot||t('title.loading');
    }
    paintMeta();body.append(h1,meta,plot);
    const actions=document.createElement('div');actions.className='title-hero__actions';
    const playBtn=document.createElement('button');playBtn.type='button';playBtn.className='hero-play';
    playBtn.textContent=t('title.play');
    if(!isSeries){playBtn.textContent=Number(watch().position)>5&&Number(watch().duration)-Number(watch().position)>15?tr('متابعة المشاهدة','Resume'):t('title.play');playBtn.addEventListener('click',()=>TvproApp.openPlayer(item,library));}
    else {playBtn.hidden=true;}
    actions.append(playBtn);
    const fav=document.createElement('button');fav.type='button';fav.className='title-fav';
    function paintFav(){const active=TvproApp.isFavorite(item,library);fav.setAttribute('aria-pressed',String(active));fav.textContent=(active?'♥ ':'♡ ')+t(active?'title.favorited':'title.favorite');}
    paintFav();document.addEventListener('tvpro:favoritechange',e=>{if(e.detail.library===library)paintFav();});fav.addEventListener('click',async()=>{fav.disabled=true;try{await TvproApp.toggleFavorite(item,library);}catch(_){global.alert(tr('تعذر حفظ المفضلة. حاول مجددًا.','Could not save favorite. Try again.'));}finally{fav.disabled=false;paintFav();}});actions.append(fav);body.append(actions);
    if(library.source==='demo'){const n=document.createElement('p');n.className='title-demo-note';n.textContent=t('title.demo_note');body.append(n);}
    hero.append(body);root.replaceChildren(hero);
    if(isSeries){
      const section=document.createElement('section');section.className='episode-browser';
      const head=document.createElement('h2');head.textContent=tr('الحلقات','Episodes');section.append(head);
      const ui=document.createElement('div');section.append(ui);root.append(section);
      let loading=false;
      function keyFor(ep,season){return String(ep.id??ep.xt?.id??(season.number+':'+ep.number));}
      function openEpisode(ep,season){
        TvproApp.openPlayer({...item,name:item.name+' — '+tr('موسم ','S')+season.number+' · '+tr('حلقة ','E')+ep.number,episodeId:keyFor(ep,season),xt:ep.xt,url:ep.url},library);
      }
      function showMessage(text,retryFn){
        ui.replaceChildren();const p=document.createElement('p');p.className='episode-state';p.textContent=text;ui.append(p);
        if(retryFn){const b=document.createElement('button');b.type='button';b.className='btn-primary';b.textContent=tr('إعادة المحاولة','Try again');b.addEventListener('click',retryFn);ui.append(b);}
      }
      function render(){
        ui.replaceChildren();
        const valid=seasons.filter(s=>Array.isArray(s.episodes)&&s.episodes.length);
        if(!valid.length){showMessage(tr('لا توجد حلقات متاحة من مصدر الاشتراك.','No episodes available from your provider.'),isXtream?loadSeasons:null);return;}
        const select=document.createElement('select');select.className='filter-select season-select';select.setAttribute('aria-label',t('title.seasons'));
        valid.forEach((s,i)=>select.add(new Option(t('title.season')+' '+s.number+' · '+s.episodes.length+' '+tr('حلقة','episodes'),String(i))));
        const rows=document.createElement('div');rows.className='episode-list';ui.append(select,rows);
        const recent=watch().episodeId;
        const recentSeason=valid.findIndex(s=>s.episodes.some(ep=>keyFor(ep,s)===String(recent)));
        if(recentSeason>=0)select.value=String(recentSeason);
        function draw(){
          const s=valid[Number(select.value)];rows.replaceChildren();
          s.episodes.forEach(ep=>{
            const b=document.createElement('button');b.type='button';b.className='episode-row';
            const thumb=document.createElement('span');thumb.className='episode-row__num';thumb.textContent=ep.number||'▶';
            const col=document.createElement('span');col.className='episode-copy';
            const label=document.createElement('span');label.className='episode-row__title';label.textContent=ep.title||t('title.episode')+' '+ep.number;
            const info=document.createElement('span');info.className='episode-row__meta';info.textContent=fmtDuration(ep.duration)||'';
            const h=watch().episodes?.[keyFor(ep,s)];
            if(h&&Number(h.duration)>0&&Number(h.position)>0){const progress=document.createElement('span');progress.className='episode-progress';const fill=document.createElement('span');fill.style.width=Math.min(100,Math.round(h.position/h.duration*100))+'%';progress.append(fill);col.append(label,info,progress);}else col.append(label,info);
            const play=document.createElement('span');play.className='episode-play';play.textContent='▶';play.setAttribute('aria-hidden','true');b.append(thumb,col,play);b.addEventListener('click',()=>openEpisode(ep,s));rows.append(b);
          });
        }
        select.addEventListener('change',draw);draw();
        const s=valid[recentSeason>=0?recentSeason:0],ep=s.episodes.find(e=>keyFor(e,s)===String(recent))||s.episodes[0];
        playBtn.hidden=false;playBtn.textContent=recentSeason>=0?tr('متابعة المشاهدة','Continue watching'):tr('شاهد الحلقة الأولى','Watch first episode');
        playBtn.onclick=()=>openEpisode(ep,s);
      }
      async function loadSeasons(){
        if(loading)return;loading=true;showMessage(tr('جارٍ تحميل المواسم والحلقات…','Loading seasons and episodes…'));
        try{
          const seriesId=item.xtSeriesId??item.xt?.id??(/^s:\d+$/.test(String(item.id))?String(item.id).slice(2):null);
          if(!seriesId||!isXtream)throw new Error('no-series-id');
          seasons=await TvproXtream.getSeriesInfo(library.secret,seriesId);render();
        }catch(_){showMessage(tr('تعذّر تحميل الحلقات من مصدر الاشتراك.','Could not load episodes from your provider.'),loadSeasons);}
        finally{loading=false;}
      }
      if(seasons.some(s=>s.episodes?.length))render();
      else if(isXtream)loadSeasons();
      else showMessage(tr('لا توجد حلقات في قائمة التشغيل لهذا المسلسل.','No episodes in the playlist for this series.'));
    }
    // Movie details must never block the play button or episode loading.
    const movieRef=global.TvproCatalog.streamRef(item,library.xtream);
    if(kind==='movie'&&movieRef?.kind==='movie'&&library.xtream){
      try{const d=await TvproXtream.getVodInfo(library.xtream,movieRef.id);detail={...detail,...Object.fromEntries(Object.entries(d).filter(([,v])=>v!==undefined&&v!==''))};if(!item.logo&&d.poster)item.logo=global.TvproCatalog.http(d.poster,library.xtream.server);paintMeta();if(d.poster||d.backdrop)paintImage();}catch(_){}
    }
    try{
      if(global.TvproTmdb&&await TvproTmdb.isConfigured()&&(!item.logo||!detail.plot||!detail.backdrop)){
        const extra=await TvproTmdb.enrich(kind,item.name,detail.year);
        if(extra){if(!detail.plot)detail.plot=extra.plot;if(!detail.year)detail.year=extra.year;if(!detail.backdrop)detail.backdrop=extra.backdrop;if(!item.logo&&extra.poster){item.logo=extra.poster;paintImage();}if(!Number(item.rating)&&extra.rating)item.rating=extra.rating;paintMeta();}
      }
    }catch(_){}
    if (!detail.plot) plot.textContent=t('title.synopsis_missing');
    root.removeAttribute('aria-busy');
  });
})(window);
