/*
 * TV Pro v2 — add/import a playlist (Xtream login or M3U URL), writing to the REAL
 * playlists/libraries/kv shape the shipped app itself uses.
 *
 * Confidence split, stated plainly because this writes real on-device data:
 *  - The WRITE SHAPE (playlists row, libraries row, kv["activePlaylist"], and the secret's
 *    AES-GCM encryption-at-rest via the vault key) is reproduced from the compiled bundle
 *    verbatim in storage.js's createPlaylist() — same field names, same
 *    crypto.subtle.encrypt({name:"AES-GCM"}, vaultKey, ...) call, same {iv, data} envelope.
 *    This is the part that could corrupt or desync real data if wrong, and it is not guessed.
 *  - The CONTENT MAPPING below for Xtream (get_live/vod/series_streams -> channel/movie/series
 *    items) mirrors the bundle's own field names closely (kind, id, group, logo, number,
 *    rating, xt, plot, genre, year, etc. — reverse-engineered from the same compiled bundle),
 *    but does NOT reproduce every edge case of its logo-backfill-from-channel-name or
 *    category-name-truncation helpers. It is a faithful but simplified reimplementation, not
 *    a byte-for-byte port, so a real import's channel groups/logos may differ slightly from
 *    what the shipped app itself would have produced for the same panel.
 *  - M3U import now classifies each entry as a channel, movie, or series episode using
 *    explicit, disclosed, conservative heuristics (see the comment above parseM3U below) —
 *    a plain M3U file carries no structured content-type flag the way Xtream's API does, so
 *    every classification here is an inference. The default on any ambiguity is "channel"
 *    (the least harmful misclassification), never an aggressive movie/series guess.
 * Because this always creates a NEW playlist (a fresh, separate row), nothing it does can
 * overwrite or corrupt an existing saved playlist/favorites/history — at worst, a user ends up
 * with an extra playlist they can delete from the existing app's own playlist manager.
 */
(function (global) {
  'use strict';

  function truncate(s, n) { return (s || '').length > n ? s.slice(0, n) : (s || ''); }

  /** Dedup key for a movie title: strips the bracketed/parenthesized quality, language and
   *  source tags real M3U playlists commonly repeat a title under ("Movie Name [HD]", "Movie
   *  Name (FHD)", "Movie Name [AR]", "Movie Name - 4K") and collapses whitespace/case, so
   *  "Movie Name [HD]" and "Movie Name [FHD]" collide to the same key even though their raw
   *  names differ. The item's own displayed `name` is never rewritten by this — only used to
   *  decide which entries are the same title for dedup. */
  function titleDedupKey(name) {
    return (name || '')
      .replace(/[\[(][^\])]*[\])]/g, ' ')
      .replace(/[\s._-]+(hd|fhd|uhd|sd|4k|2k|1080p|720p|480p)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }
  function qualityFromName(name) {
    return /\b(4k|uhd|2160p|fhd|1080p|hd|720p|sd|480p|hevc|h\.?265)\b/i.exec(String(name || ''))?.[1]?.toUpperCase() || '';
  }
  function resolveUrl(u, origin) {
    if (!u) return undefined;
    try { return new URL(u, origin).toString(); } catch (_e) { return u; }
  }

  async function categoryMap(secret, action) {
    const list = await TvproXtream.api(secret, action, '', Array.isArray);
    const map = new Map();
    (Array.isArray(list) ? list : []).forEach((c) => map.set(String(c.category_id || ''), truncate(c.category_name || '', 80)));
    return map;
  }

  async function fetchXtreamLibrary(secret) {
    const origin = TvproXtream.serverOrigin(secret.server);
    const results = await Promise.allSettled([
      categoryMap(secret, 'get_live_categories'), TvproXtream.api(secret, 'get_live_streams', '', Array.isArray),
      categoryMap(secret, 'get_vod_categories'), TvproXtream.api(secret, 'get_vod_streams', '', Array.isArray),
      categoryMap(secret, 'get_series_categories'), TvproXtream.api(secret, 'get_series', '', Array.isArray),
    ]);
    const failed=results.filter((r,i)=>i%2===1&&r.status==='rejected');
    if(failed.length===3)throw failed[0].reason;
    const [liveCats,liveList,vodCats,vodList,seriesCats,seriesList]=results.map((r,i)=>r.status==='fulfilled'?r.value:i%2===0?new Map():[]);

    const channels = (Array.isArray(liveList) ? liveList : []).flatMap((e, n) => {
      const id = e.stream_id; if (!id) return [];
      return [{
        kind: 'channel', id: 'c:' + id, name: truncate(e.name || 'Channel ' + (n + 1), 100),
        group: liveCats.get(String(e.category_id || '')) || '', logo: resolveUrl(e.stream_icon, origin),
        number: Number(e.num) || n + 1, tvgId: e.epg_channel_id || undefined,
        xt: { kind: 'live', id, ext: 'ts' },
      }];
    });

    const movies = (Array.isArray(vodList) ? vodList : []).flatMap((e) => {
      const id = e.stream_id; if (!id) return [];
      return [{
        kind: 'movie', id: 'm:' + id, name: truncate(e.name || '', 100),
        group: vodCats.get(String(e.category_id || '')) || '', logo: resolveUrl(e.stream_icon || e.cover || e.movie_image, origin),
        language: e.language || e.audio_language || undefined, region: e.region || e.country || e.country_name || undefined,
        quality: qualityFromName(e.name),
        year: e.year || undefined, genre: e.genre || undefined, plot: e.plot || undefined,
        rating: e.rating != null && e.rating !== '' ? Number(e.rating) : null,
        addedAt: Number(e.added) ? Number(e.added) * 1000 : Date.now(),
        xt: { kind: 'movie', id, ext: e.container_extension || 'mp4' },
      }];
    });

    const series = (Array.isArray(seriesList) ? seriesList : []).flatMap((e) => {
      const id = e.series_id; if (!id) return [];
      const backdrop = Array.isArray(e.backdrop_path) ? e.backdrop_path[0] : e.backdrop_path;
      return [{
        kind: 'series', id: 's:' + id, xtSeriesId: id, seasons: [],
        name: truncate(e.name || '', 100), group: seriesCats.get(String(e.category_id || '')) || '',
        logo: resolveUrl(e.cover || e.cover_big || e.stream_icon, origin), plot: e.plot || undefined, genre: e.genre || undefined,
        rating: e.rating != null && e.rating !== '' ? Number(e.rating) : null,
        year: e.releaseDate ? Number(String(e.releaseDate).slice(0, 4)) : undefined,
        backdrop: resolveUrl(backdrop, origin), addedAt: Number(e.last_modified) ? Number(e.last_modified) * 1000 : Date.now(),
      }];
    });

    return { channels, movies, series, unavailable:failed.length };
  }

  // ---- M3U content-type heuristics (disclosed, conservative) ----
  // A plain M3U file carries no structured "this is a movie" flag the way Xtream's API does,
  // so every signal below is an inference, not a fact from the source data:
  //  - VOD_EXT: a direct file extension (mp4/mkv/avi/...) on the stream URL. Live channels in
  //    practice are served as .m3u8 or .ts (or no extension at all, via a token/path), so a
  //    file-style extension is a reasonably strong signal of on-demand content. HIGH confidence.
  //  - EPISODE_RE: a "S01E02" / "1x02" pattern in the title is a strong, common convention for
  //    a series episode. HIGH confidence for the pattern match itself; the series NAME it is
  //    grouped under (everything before the match) is a weaker inference — two differently-
  //    formatted titles for the same show will end up as two separate series rather than being
  //    merged, which is the conservative failure mode (more, smaller series) rather than the
  //    aggressive one (wrongly merging two different shows).
  //  - Anything that matches neither signal stays a CHANNEL, the conservative default, even if
  //    its group-title merely sounds VOD-ish (e.g. "Movies" as a live-channel category name is
  //    common on real panels) — a wrong "channel" costs the user one extra row in Live TV, a
  //    wrong "movie" would hide a live channel inside the wrong tab entirely.
  const VOD_EXT = /\.(mp4|mkv|avi|mov|m4v|flv|wmv|ts\.mp4)(\?.*)?$/i;
  const EPISODE_RE = /^(.*?)[\s._-]*[sS](\d{1,2})[\s._-]*[eE](\d{1,3})\b(.*)$/;
  const EPISODE_RE_X = /^(.*?)[\s._-]*(\d{1,2})x(\d{1,3})\b(.*)$/;

  function parseEpisode(name) {
    let m = EPISODE_RE.exec(name);
    if (m) return { series: m[1].trim().replace(/[\s._-]+$/, ''), season: Number(m[2]), episode: Number(m[3]), rest: m[4].trim() };
    m = EPISODE_RE_X.exec(name);
    if (m) return { series: m[1].trim().replace(/[\s._-]+$/, ''), season: Number(m[2]), episode: Number(m[3]), rest: m[4].trim() };
    return null;
  }

  /** M3U parser: every #EXTINF/url pair is classified as a channel (default), a movie (direct
   *  VOD file extension, no episode pattern), or a series episode (episode pattern in the
   *  title — grouped into one series per distinct inferred series name). See the heuristics
   *  comment above for exactly how and why. */
  function parseM3U(text,base) {
    const channels=[],movies=[],seriesMap=new Map(),seen=new Set();
    let pending=null,epgUrl;
    const attrsOf=line=>Object.fromEntries([...line.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s,]+))/g)].map(m=>[m[1].toLowerCase(),m[2]??m[3]??m[4]]));
    for(const raw of String(text).split(/\r?\n/)){
      const line=raw.trim();if(!line)continue;
      if(line.startsWith('#EXTM3U')){
        const a=attrsOf(line);epgUrl=resolveUrl(a['x-tvg-url']||a['url-tvg']||a['tvg-url'],base);continue;
      }
      if(line.startsWith('#EXTINF')){
        const a=attrsOf(line);
        // Commas in quoted attributes and movie titles must not truncate the name.
        const separator=line.match(/^#EXTINF:(?:[^,"']|"[^"]*"|'[^']*')*,/i);
        const name=(separator?line.slice(separator[0].length):a['tvg-name']||'').trim();
        pending={name:name||a['tvg-name']||'',logo:resolveUrl(a['tvg-logo']||a.logo,base),group:a['group-title']||'',number:Number(a['tvg-chno'])||undefined,tvgId:a['tvg-id']||undefined,language:a['tvg-language']||a.language||undefined,region:a['tvg-country']||a.country||undefined,quality:a.quality||qualityFromName(name)};
        continue;
      }
      if(line.startsWith('#EXTGRP:')&&pending){if(!pending.group)pending.group=line.slice(8).trim();continue;}
      if(line.startsWith('#')||!pending)continue;
      const url=resolveUrl(line,base),i=pending;pending=null;
      if(!url||!/^https?:/i.test(url))continue;
      const key=i.name+'|'+url;if(seen.has(key))continue;seen.add(key);
      let path;try{path=new URL(url).pathname;}catch{continue;}const seriesPath=/\/series\/[^/]+\/[^/]+\/[^/]+$/i.test(path),moviePath=/\/movie\/[^/]+\/[^/]+\/[^/]+$/i.test(path);
      const isVod=VOD_EXT.test(url)||seriesPath||moviePath;
      const ep=(isVod||/\bS\d{1,2}E\d{1,3}\b/i.test(i.name))?parseEpisode(i.name):null;
      if(ep&&ep.series){
        const k=ep.series.toLowerCase()+'|'+i.group;
        if(!seriesMap.has(k))seriesMap.set(k,{name:ep.series,group:i.group,logo:i.logo,seasonsMap:new Map()});
        const s=seriesMap.get(k);if(!s.logo&&i.logo)s.logo=i.logo;
        if(!s.seasonsMap.has(ep.season))s.seasonsMap.set(ep.season,[]);
        s.seasonsMap.get(ep.season).push({season:ep.season,number:ep.episode,title:ep.rest||'Episode '+ep.episode,url});
      }else if(isVod){
        movies.push({kind:'movie',id:'m3u:m:'+(movies.length+1),...i,name:i.name||'Movie '+(movies.length+1),quality:i.quality||qualityFromName(i.name),addedAt:Date.now()-movies.length,url});
      }else{
        channels.push({kind:'channel',id:'m3u:c:'+(channels.length+1),...i,name:i.name||'Channel '+(channels.length+1),number:i.number||channels.length+1,url});
      }
    }
    const series=[...seriesMap.values()].map((s,n)=>({kind:'series',id:'m3u:s:'+(n+1),name:s.name,group:s.group,logo:s.logo,addedAt:Date.now()-n,seasons:[...s.seasonsMap].sort(([a],[b])=>a-b).map(([number,episodes])=>({number,episodes:episodes.sort((a,b)=>a.number-b.number)}))}));
    return {channels,movies,series,epgUrl};
  }

  function xtreamFromM3U(raw){
    try{const u=new URL(raw),username=u.searchParams.get('username'),password=u.searchParams.get('password');
      if(!/^https?:$/.test(u.protocol)||!/^\/get\.php$/i.test(u.pathname)||!username||!password)return null;
      return {type:'xtream',server:u.origin,username,password};
    }catch{return null;}
  }
  function m3uFromXtream(secret){
    const u=new URL('/get.php',TvproXtream.serverOrigin(secret.server));
    u.searchParams.set('username',secret.username);u.searchParams.set('password',secret.password);
    u.searchParams.set('type','m3u_plus');u.searchParams.set('output','ts');return u.href;
  }
  function parsePlaylist(text,base){
    const start=String(text).slice(0,8192);
    if(!/#EXTM3U|#EXTINF/i.test(start)||/#EXT-X-(?:TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE)/i.test(start))throw new Error('not-m3u');
    const lib=parseM3U(text,base);
    if(!lib.channels.length&&!lib.movies.length&&!lib.series.length)throw new Error('empty');
    return lib;
  }
  async function importM3UUrl(url,onFallback=()=>{}){
    try{return {type:'m3u-url',secretPlain:{type:'m3u-url',url},...parsePlaylist(await TvproGateway.fetchCatalog(url),url)};}
    catch(error){
      const secret=xtreamFromM3U(url);if(!secret||['source-not-allowed','provider-http-401','provider-http-403'].includes(error.message))throw error;
      onFallback('xtream');
      const lib=await fetchXtreamLibrary(secret);
      if(!lib.channels.length&&!lib.movies.length&&!lib.series.length)throw error;
      return {type:'xtream',secretPlain:secret,...lib};
    }
  }
  async function importXtream(secret,onFallback=()=>{}){
    try{const lib=await fetchXtreamLibrary(secret);if(!lib.channels.length&&!lib.movies.length&&!lib.series.length)throw new Error('empty');return {type:'xtream',secretPlain:secret,...lib};}
    catch(error){
      if(['source-not-allowed','provider-http-401','provider-http-403'].includes(error.message))throw error;
      onFallback('m3u');const url=m3uFromXtream(secret);
      return {type:'m3u-url',secretPlain:{type:'m3u-url',url},...parsePlaylist(await TvproGateway.fetchCatalog(url),url)};
    }
  }
  global.TvproPlaylistImport = { fetchXtreamLibrary, parseM3U, parsePlaylist, importM3UUrl, importXtream, xtreamFromM3U, truncate, resolveUrl, titleDedupKey, qualityFromName };
})(window);
