/* TV Pro Playback 2 — format-aware media session, bounded failover, no credentials in status. */
(function(global) {
  'use strict';
  const START_TIMEOUT = 10000, BUFFER_TIMEOUT = 25000;
  function classify(raw, live) {
    let pathname;
    try { pathname = new URL(raw, 'https://tv-pro.app/').pathname.toLowerCase(); }
    catch (_) { pathname = String(raw).split(/[?#]/)[0].toLowerCase(); }
    if (/\.m3u8?$/.test(pathname)) return 'hls';
    if (/\.(ts|m2ts|mts)$/.test(pathname)) return 'mpegts';
    if (/\.(mp4|m4v|mov|webm|mkv|avi|mpg|mpeg|mp3|aac|m4a|ogg|ogv|wav)$/.test(pathname)) return 'native';
    return live ? 'mpegts' : 'native';
  }
  function buildCandidates(raw, live, routeUrls, base) {
    let source, baseUrl;
    try { source = new URL(raw, base); } catch (_) { return []; }
    try { baseUrl = new URL(base); } catch (_) { baseUrl = null; }
    if (!/^https?:$/.test(source.protocol)) return [];
    const kind = classify(source.href, live);
    const packaged = (baseUrl && (baseUrl.protocol === 'file:' || baseUrl.protocol === 'widget:')) || typeof global.tizen !== 'undefined' || !!global.TvProNative;
    const directAllowed = packaged || source.protocol === 'https:' || (baseUrl && source.origin === baseUrl.origin);
    // Local media never leaves its origin. Ordinary HTTPS VOD uses the browser first to
    // support byte-range seeking; for live/HLS retain the working gateway-first order.
    if (baseUrl && baseUrl.origin !== 'null' && source.origin === baseUrl.origin) return [{ url:source.href, kind }];
    const routes=(routeUrls||[]).filter(Boolean).map(r=>typeof r==='string'?{url:r,kind}:{url:r.url,kind:r.kind||kind});
    return directAllowed?[{url:source.href,kind},...routes]:routes;
  }
  function create(opts) {
    const {video,raw,live,onState=()=>{},onTracks=()=>{}} = opts;
    const base=opts.base||global.location.href;
    const primary=buildCandidates(raw,live,opts.routes,base);
    const alternatives=(opts.alternatives||[]).flatMap(a=>buildCandidates(a.raw,live,a.routes,base));
    // Prefer the original working route, then try another supported format before
    // exhausting every proxy for a format the device may not be able to decode.
    const merged=[];
    for(let i=0;i<Math.max(primary.length,alternatives.length);i++){
      if(primary[i])merged.push(primary[i]);if(alternatives[i])merged.push(alternatives[i]);
    }
    for(const url of (opts.transcodeUrls||[opts.transcodeUrl]).filter(Boolean)) merged.push({url,kind:'mpegts',converted:true});
    const candidates=merged.filter((v,i,a)=>a.findIndex(x=>x.url===v.url&&x.kind===v.kind)===i);
    let disposed=false, generation=0, timer=null, retryTimer=null, index=-1, attempt=null,
      engine=null, engineName='', state='idle', desired=true, switching=false, listener=null,
      resume=Number(opts.resume)||0, progress=-1, started=false, retryRound=0, failures=[];
    const events=[];
    const on=(target,name,fn)=>{target.addEventListener(name,fn);events.push([target,name,fn]);};
    function emit(phase,reason) {
      state=phase;
      onState({phase,reason:reason||'',attempt:Math.max(1,index+1),total:candidates.length,engine:engineName,
        position:video.currentTime||0,failures:failures.slice(),converting:!!attempt?.converted});
    }
    function clearTimer(){ if(timer!==null) clearTimeout(timer); timer=null; }
    function visible(){ return !global.document || !global.document.hidden; }
    function remember(){
      if(!live && Number.isFinite(video.currentTime) && video.currentTime>0.5) resume=video.currentTime;
    }
    function arm(phase) {
      if(disposed || switching || !desired || !visible() || timer!==null || state==='error' || state==='ended') return;
      emit(phase || (started?'buffering':'loading'));
      const g=generation;
      timer=setTimeout(()=>{timer=null;if(!disposed && g===generation && desired && visible()) fail(started?'stall':'timeout');},started?BUFFER_TIMEOUT:attempt?.converted?25000:START_TIMEOUT);
    }
    function resetMedia() {
      generation++; clearTimer();
      if(listener) video.removeEventListener('error',listener);
      listener=null;
      if(engine) { const old=engine; engine=null; for(const method of ['unload','detachMediaElement','destroy']) { try { if(typeof old[method]==='function') old[method](); } catch(_){} } }
      try {video.pause();video.removeAttribute('src');video.load();}catch(_){}
      onTracks(null);
    }
    function fail(reason) {
      if(disposed || switching || state==='error') return;
      failures.push(reason); remember(); switching=true; resetMedia();
      if(index+1>=candidates.length && (!live || !started || retryRound>=1)) {
        switching=false; desired=false; emit('error',reason); return;
      }
      emit('reconnecting',reason);
      retryTimer=setTimeout(()=>{ switching=false; next(); },350);
    }
    function play() {
      if(disposed || state==='error') return;
      desired=true;
      const gen=generation;
      try {
        const p=video.play();
        if(p && p.catch) p.catch(e=>{
          if(disposed || gen!==generation || switching) return;
          if(e && e.name==='NotAllowedError'){desired=false;clearTimer();emit('paused','gesture');}
          // NotSupportedError can precede the media error/metadata during asynchronous MSE
          // attachment. The engine fatal event or bounded timeout handles it.
        });
      } catch(_) {}
      if(video.readyState<3 || video.paused) arm(started?'buffering':'loading');
    }
    function next() {
      if(disposed) return;
      if(++index>=candidates.length) {
        if(live && retryRound++<1 && candidates.length) index=0;
        else {desired=false;emit('error',failures.at(-1)||'source');return;}
      }
      attempt=candidates[index]; const gen=++generation;
      engineName=attempt.kind; progress=-1; started=false; desired=true; switching=false;
      emit('loading');
      const failed=(reason)=>{if(!disposed && gen===generation)fail(reason||'media');};
      listener=()=>failed(video.error?.code===4?'unsupported':video.error?.code===3?'decode':'media');
      video.addEventListener('error',listener);
      try {
        if(attempt.kind==='hls' && video.canPlayType('application/vnd.apple.mpegurl')){
          engineName='native-hls';video.src=attempt.url;
        } else if(attempt.kind==='hls' && global.Hls?.isSupported()){
          engineName='hls.js';
          const hls=new global.Hls({lowLatencyMode:false,maxBufferLength:live?18:35,backBufferLength:live?15:30});
          engine=hls;
          const trackUpdate=()=>{if(!disposed && gen===generation)onTracks({hls});};
          hls.on(global.Hls.Events.MANIFEST_PARSED,()=>{trackUpdate();if(desired)play();});
          for(const key of ['AUDIO_TRACKS_UPDATED','SUBTITLE_TRACKS_UPDATED','LEVELS_UPDATED']) if(global.Hls.Events[key]) hls.on(global.Hls.Events[key],trackUpdate);
          hls.on(global.Hls.Events.ERROR,(_,data)=>{if(data?.fatal)failed(data.type==='mediaError'?'decode':'network');});
          hls.loadSource(attempt.url);hls.attachMedia(video);
        } else if(attempt.kind==='mpegts' && global.mpegts?.isSupported()){
          engineName=attempt.converted?'ffmpeg · mpegts.js':'mpegts.js';
          const ts=global.mpegts.createPlayer({type:'mpegts',isLive:live,url:attempt.url},{enableWorker:true,enableStashBuffer:true,stashInitialSize:128*1024,liveBufferLatencyChasing:false,autoCleanupSourceBuffer:true});
          engine=ts;ts.on(global.mpegts.Events.ERROR,()=>failed('transport'));
          ts.attachMediaElement(video);ts.load();
        } else {
          // Native files (including MP4/WEBM and other formats the browser can decode)
          // are NEVER passed to the MPEG-TS demuxer.
          engineName='native';video.src=attempt.url;
        }
        play();arm('loading');
      } catch(_){failed('engine');}
    }
    function restore(){
      if(live || resume<=0 || !Number.isFinite(video.duration) || video.duration<=0) return;
      const p=Math.min(resume,Math.max(0,video.duration-1));
      if(p>0 && Math.abs(video.currentTime-p)>1){try{video.currentTime=p;}catch(_){}}
      resume=0;
    }
    on(video,'loadedmetadata',()=>{if(!disposed&&!switching){restore();onTracks(engineName==='hls.js'?{hls:engine}:null);}});
    on(video,'playing',()=>{if(disposed||switching)return;started=true;desired=true;clearTimer();emit('playing');});
    on(video,'timeupdate',()=>{if(disposed||switching||video.paused||video.seeking)return;const p=video.currentTime;if(Math.abs(p-progress)>.08){progress=p;started=true;clearTimer();if(state!=='playing')emit('playing');}});
    on(video,'waiting',()=>{if(!video.seeking)arm();});
    on(video,'stalled',()=>{if(video.readyState<3 && !video.seeking)arm();});
    on(video,'seeking',()=>{clearTimer();if(desired)arm('buffering');});
    on(video,'seeked',()=>{clearTimer();if(desired&&video.readyState<3)arm('buffering');});
    on(video,'pause',()=>{if(!switching&&!disposed&&video.readyState>=2&&state!=='error'&&!video.ended){desired=false;clearTimer();emit('paused');}});
    on(video,'ended',()=>{if(!disposed&&!switching){desired=false;clearTimer();emit('ended');}});
    if(global.document)on(global.document,'visibilitychange',()=>{if(!visible())clearTimer();else if(desired&&(video.readyState<3||video.paused))arm();});
    function start(){if(!candidates.length){desired=false;emit('error',opts.gatewayRequired?'gateway':'source');return;}next();}
    function retry(){
      if(disposed)return;
      if(!candidates.length){desired=false;emit('error','source');return;}remember();switching=true;clearTimeout(retryTimer);resetMedia();
      index=-1;retryRound=0;failures=[];switching=false;desired=true;next();
    }
    function destroy(){
      disposed=true;switching=true;clearTimeout(retryTimer);resetMedia();
      events.forEach(([t,n,f])=>t.removeEventListener(n,f));
    }
    function pause(){desired=false;clearTimer();video.pause();emit('paused');}
    return {start,play,pause,retry,destroy,getState:()=>state,getEngine:()=>engineName};
  }
  global.TvproStream={classify,buildCandidates,create};
})(typeof window!=='undefined'?window:globalThis);

