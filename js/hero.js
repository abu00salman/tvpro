/* TV Pro Cinema: curated feature carousel. Only displays items from the loaded library. */
(function(global) {
  'use strict';
  function createHeroSlider(container, items, onPlay, onInfo) {
    if (!items || !items.length) { container.hidden = true; return null; }
    const ar = global.TvproI18n.currentLocale() === 'ar';
    const t = global.TvproI18n.t;
    container.hidden = false;
    let index = 0, touchX = null, touchY = null;
    container.replaceChildren();
    const frame = document.createElement('div'); frame.className = 'cinema-feature';
    const controls = document.createElement('div'); controls.className = 'cinema-feature-controls';
    const nav = document.createElement('div'); nav.className = 'cinema-feature-dots';
    const status = document.createElement('span'); status.className = 'cinema-feature-count';
    status.setAttribute('aria-live', 'polite');
    const prev = document.createElement('button'); prev.type='button'; prev.className='cinema-arrow'; prev.setAttribute('aria-label', ar?'السابق':'Previous'); prev.textContent = ar?'›':'‹';
    const next = document.createElement('button'); next.type='button'; next.className='cinema-arrow'; next.setAttribute('aria-label', ar?'التالي':'Next'); next.textContent = ar?'‹':'›';
    controls.append(prev, nav, status, next);
    container.append(frame, controls);
    const dots = items.map((item,i) => {
      const b = document.createElement('button'); b.type='button';
      b.setAttribute('aria-label', (ar?'عرض ':'Show ') + item.name);
      b.addEventListener('click', () => goTo(i)); nav.append(b); return b;
    });
    function goTo(i) {
      index = (i + items.length) % items.length;
      const item = items[index];
      frame.replaceChildren();
      frame.style.setProperty('--h', item.hue == null ? 204 : item.hue);
      const art = document.createElement('div'); art.className='cinema-feature-art';
      const poster = document.createElement('div'); poster.className = 'cinema-feature-poster';
      const fallback = () => {
        poster.replaceChildren(); const name = document.createElement('span'); name.textContent = item.name; poster.append(name);
      };
      const original=item.logo, tried=new Set();
      function show(url,fail){const img=document.createElement('img');img.alt='';img.decoding='async';img.draggable=false;poster.replaceChildren(img);global.TvproRows.loadImageWithFallback(img,url,()=>{if(poster.isConnected){fallback();fail();}});}
      async function enrich(){const urls=await global.TvproCatalog.artworkCandidates(item).catch(()=>[]);if(!poster.isConnected)return;const list=urls.filter(u=>!tried.has(u));function next(){if(poster.isConnected&&list.length)show(list.shift(),next);}next();}
      if(original){tried.add(original);show(original,enrich);}else{fallback();Promise.resolve().then(enrich);}
      art.append(poster);
      const body = document.createElement('div'); body.className='cinema-feature-body';
      const type = document.createElement('div'); type.className='cinema-feature-type';
      type.textContent = t(item.kind==='movie'?'nav.movies':'nav.series');
      const title = document.createElement('h1'); title.textContent=item.name;
      const meta = document.createElement('p'); meta.className='cinema-feature-meta';
      meta.textContent = [item.year, Number(item.rating)>0?'★ '+item.rating:'', item.genre || item.group].filter(Boolean).join(' · ');
      const actions = document.createElement('div'); actions.className='cinema-feature-actions';
      const primary = document.createElement('button'); primary.type='button'; primary.className='cinema-primary';
      const arrow = document.createElement('span'); arrow.setAttribute('aria-hidden','true'); arrow.textContent='▶';
      primary.append(arrow,document.createTextNode(item.kind==='movie'?t('home.play'):t('home.more_info')));
      primary.addEventListener('click', () => onPlay(item)); actions.append(primary);
      if (item.kind==='movie') {
        const info = document.createElement('button'); info.type='button'; info.className='cinema-info'; info.textContent='ⓘ';
        info.setAttribute('aria-label', t('home.more_info')); info.addEventListener('click',()=>onInfo(item)); actions.append(info);
      }
      body.append(type,title); if(meta.textContent) body.append(meta); body.append(actions);
      frame.append(body,art);
      dots.forEach((b,di) => b.setAttribute('aria-current',String(di===index)));
      status.textContent = (index+1)+' / '+items.length;
    }
    prev.addEventListener('click',()=>goTo(index-1));
    next.addEventListener('click',()=>goTo(index+1));
    frame.addEventListener('touchstart', e => {touchX=e.touches[0].clientX; touchY=e.touches[0].clientY;},{passive:true});
    frame.addEventListener('touchend', e=>{
      if(touchX===null) return;
      const dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;
      touchX=touchY=null;
      if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.4) goTo(index+(ar?Math.sign(dx):-Math.sign(dx)));
    },{passive:true});
    frame.addEventListener('touchcancel',()=>{touchX=touchY=null;},{passive:true});
    if(items.length===1) controls.hidden=true;
    goTo(0);
    return {goTo,destroy(){container.replaceChildren(); container.hidden=true;}};
  }
  global.TvproHero = { createHeroSlider };
})(window);
