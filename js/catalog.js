/* Shared catalogue compatibility: derived fields are in-memory only, never rewrite saved playlists. */
(function(g){
 'use strict';
 const yearOf=n=>Number(String(n||'').match(/\b(?:19|20)\d{2}\b(?=[\s)\]]*$)/)?.[0])||undefined;
 function http(value,base){
   if(Array.isArray(value))value=value[0];
   if(typeof value!=='string'||!value.trim()||/^(null|undefined|n\/a)$/i.test(value.trim()))return undefined;
   try{const u=new URL(value,base);return /^https?:$/.test(u.protocol)?u.href:undefined;}catch(_){return undefined;}
 }
 function xtreamSecret(secret){
   if(secret?.type==='xtream'&&secret.server&&secret.username&&secret.password)return secret;
   if(secret?.type!=='m3u-url')return null;
   try{const u=new URL(secret.url);if(!/^https?:$/.test(u.protocol)||!/\/get\.php$/i.test(u.pathname))return null;
     const username=u.searchParams.get('username'),password=u.searchParams.get('password');
     if(username&&password)return {type:'xtream',server:u.origin,username,password};
   }catch(_){}return null;
 }
 function streamRef(item,secret){
   if(!secret)return null;
   if(item.xt?.id!=null)return item.xt;
   if(!item.url)return null;
   try{
     const u=new URL(item.url), server=new URL(/^https?:\/\//i.test(secret.server)?secret.server:'http://'+secret.server);
     if(u.origin!==server.origin)return null;
     let p=u.pathname.split('/').filter(Boolean).map(decodeURIComponent),kind=p.length===4?p.shift():'live';
     if(p.length!==3||p[0]!==secret.username||p[1]!==secret.password||!['live','movie','series'].includes(kind))return null;
     const match=/^(\d+)(?:\.([a-zA-Z0-9]+))?$/.exec(p[2]);
     if(!match||((item.kind==='channel')!==(kind==='live')))return null;
     return {kind,id:match[1],ext:match[2]||(kind==='live'?'ts':'mp4')};
   }catch(_){return null;}
 }
 function streamUrl(secret,ref,ext){
   if(!secret||!ref||!['live','movie','series'].includes(ref.kind))return null;
   try{const server=new URL(/^https?:\/\//i.test(secret.server)?secret.server:'http://'+secret.server);
    if(!/^https?:$/.test(server.protocol)||!/^[a-z0-9]{1,8}$/i.test(ext||ref.ext||''))return null;
    return server.origin+'/'+ref.kind+'/'+encodeURIComponent(secret.username)+'/'+encodeURIComponent(secret.password)+'/'+encodeURIComponent(ref.id)+'.'+(ext||ref.ext);
   }catch(_){return null;}
 }
 function isAnime(i){return i.kind==='anime'||/(?:\banime\b|\banimation anime\b|\banimes\b|أنمي|انمي|أنيمي|انيمي|アニメ)/i.test([i.group,i.genre,i.category,i.name].join(' '));}
 function normalize(i,base){
   const logo=[i.logo,i.poster,i.cover,i.stream_icon,i.tvgLogo,i['tvg-logo'],i.movie_image,i.cover_big].map(v=>http(v,base)).find(Boolean);
   return {...i,logo,backdrop:http(i.backdrop||i.backdrop_path,base),year:i.year||yearOf(i.releaseDate||i.releasedate)||yearOf(i.name),tvgId:i.tvgId||i.epg_channel_id||i['tvg-id'],group:i.group||i.category||i.groupTitle||''};
 }
 function prepare(result){
   const secret=xtreamSecret(result.secret),base=secret?(/^https?:\/\//i.test(secret.server)?secret.server:'http://'+secret.server):result.secret?.url;
   const norm=items=>(Array.isArray(items)?items:[]).filter(i=>i&&typeof i==='object').map(i=>normalize(i,base));
   const movies=norm(result.movies),series=norm(result.series),channels=norm(result.channels);
   // Reuse the provider's real logo for the same channel across quality variants.
   const channelKey=i=>i.tvgId?'id:'+String(i.tvgId).toLowerCase():'name:'+String(i.name||'').toLowerCase().replace(/\b(?:hevc|h265|h264|fhd|uhd|hd|sd|(?:2160|1080|720|480)p?|4k)\b/gi,'').replace(/[()\[\]\s_-]+/g,' ').trim();
   const logos=new Map();for(const i of channels)if(i.logo&&channelKey(i)!=='name:')logos.set(channelKey(i),i.logo);
   for(const i of channels)if(!i.logo)i.logo=logos.get(channelKey(i));
   return {movies,series,channels,anime:[...series,...movies].filter(isAnime),xtream:secret,playlistType:result.playlist?.type||result.secret?.type,epgUrl:result.playlist?.epgUrl};
 }
 // Exact same title + kind + year can reuse the actual provider artwork across duplicates.
 const titleKey=i=>{const n=String(i.name||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();return n&&i.year?i.kind+'|'+i.year+'|'+n:null;};
 let context=null,active=0;const queue=[],pending=new Map(),duplicates=new Map();
 function setContext(library){
   context=library;pending.clear();duplicates.clear();
   for(const item of [...(library.movies||[]),...(library.series||[])]){
     const k=titleKey(item);if(!k||!item.logo)continue;
     const urls=duplicates.get(k)||[];if(!urls.includes(item.logo)&&urls.length<3)urls.push(item.logo);duplicates.set(k,urls);
   }
 }
 function drain(){while(active<3&&queue.length){active++;queue.shift()().finally(()=>{active--;drain();});}}
 function knownArtwork(item){return (duplicates.get(titleKey(item))||[]).filter(u=>u!==item.logo);}
 function artworkCandidates(item){
   if(item.kind==='channel')return Promise.resolve([]);
   const key=item.kind+':'+item.id;
   if(pending.has(key))return pending.get(key);
   if(pending.size>=750)pending.delete(pending.keys().next().value);
   const lib=context;
   const p=new Promise(resolve=>{queue.push(async()=>{
     const urls=knownArtwork(item).slice();
     const add=value=>{const url=http(value,lib?.xtream?.server||lib?.secret?.url);if(url&&url!==item.logo&&!urls.includes(url))urls.push(url);};
     // A failed provider lookup must not suppress the independent TMDB fallback.
     try{
       const ref=streamRef(item,lib?.xtream);
       if(item.kind==='movie'&&ref?.kind==='movie'&&g.TvproXtream){
         const info=await g.TvproXtream.getVodInfo(lib.xtream,ref.id,9000);add(info.poster);
       }else if((item.kind==='series'||item.kind==='anime')&&lib?.xtream&&g.TvproXtream){
         const id=item.xtSeriesId??item.xt?.id??(/^s:\d+$/.test(String(item.id))?String(item.id).slice(2):null);
         if(id){const data=await g.TvproXtream.api(lib.xtream,'get_series_info','&series_id='+encodeURIComponent(id),undefined,9000);add(data?.info?.cover||data?.info?.cover_big||data?.info?.movie_image);}
       }
     }catch(_){}
     try{if(g.TvproTmdb&&await g.TvproTmdb.isConfigured()){const extra=await g.TvproTmdb.enrich(item.kind,item.name,item.year);add(extra?.poster);}}catch(_){}
     resolve(urls);
   });drain();});
   pending.set(key,p);return p;
 }
 function artwork(item){return artworkCandidates(item).then(urls=>urls[0]||null);}
 g.TvproCatalog={http,xtreamSecret,streamRef,streamUrl,isAnime,normalize,prepare,artwork,knownArtwork,artworkCandidates,setContext};
})(window);
