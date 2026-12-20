/*
 * TV Pro v2 — shared Xtream Codes API helper.
 *
 * The request shape and gateway fallback loop here are ported directly from the existing,
 * already-working epg.html (its `xtreamApi`/`serverOrigin`/`b64` functions) rather than
 * rewritten from scratch, per the brief — only the gateway loop itself is swapped for
 * gateway.js's shared `routes()`/fetch so there's one fallback-chain implementation instead
 * of two copies drifting apart. Used by title.js (get_vod_info / get_series_info) and will be
 * used by guide.js (get_short_epg / get_simple_data_table) for the EPG restyle.
 */
(function (global) {
  'use strict';

  function serverOrigin(s) {
    const t = String(s).trim();
    try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : 'http://' + t).origin; } catch (_e) { return t.replace(/\/+$/, ''); }
  }

  async function api(secret, action, extraQuery, validate) {
    const base = new URL(serverOrigin(secret.server) + '/player_api.php');
    base.searchParams.set('username', secret.username);
    base.searchParams.set('password', secret.password);
    if (action) base.searchParams.set('action', action);
    const url = base.toString() + (extraQuery || '');
    // Respect the same custom gateway setting used for playback, and bound both the
    // response headers and JSON body. Never expose API credentials in error text.
    for (const route of [...(url.startsWith("https:")?[url]:[]), ...await global.TvproGateway.routesFor(url)]) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 9000);
      try {
        const res = await fetch(route, {signal:ctl.signal,cache:'no-store'});
        if (!res.ok) continue;
        const data = await res.json();
        if (data == null || (validate && !validate(data))) continue;
        return data;
      } catch (_) {} finally {clearTimeout(timer);}
    }
    throw new Error('xtream-unavailable');
  }

  function b64(s) {
    if (!s) return '';
    try { const bin = atob(s); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); return new TextDecoder('utf-8').decode(bytes); }
    catch (_e) { return s; }
  }

  async function getVodInfo(secret, vodId) {
    const data = await api(secret, 'get_vod_info', '&vod_id=' + encodeURIComponent(vodId),d=>!!(d?.info||d?.movie_data));
    const info = (data && data.info) || {};
    return {
      poster: info.movie_image || info.cover_big || info.cover || data?.movie_data?.stream_icon,
      plot: info.plot || info.description || undefined,
      genre: info.genre || undefined,
      duration: Number(info.duration_secs) || undefined,
      backdrop: Array.isArray(info.backdrop_path) ? info.backdrop_path[0] : info.backdrop_path,
      year: info.releasedate ? Number(String(info.releasedate).slice(0, 4)) : undefined,
    };
  }

  function normalizeSeasons(data) {
    const grouped = new Map();
    const add = (ep, seasonHint) => {
      if (!ep || typeof ep !== 'object') return;
      const id = ep.id ?? ep.stream_id ?? ep.episode_id;
      if (id == null || id === '') return;
      const season = Number(ep.season ?? ep.season_number ?? seasonHint) || 1;
      const number = Number(ep.episode_num ?? ep.episode_number ?? ep.number) || 0;
      const info=ep.info||{};
      const ext=String(ep.container_extension||'mp4').replace(/^\./,'');
      const item={id:String(id),season,number,title:ep.title||ep.name||'',thumbnail:info.movie_image,
        duration:Number(info.duration_secs)||undefined,xt:{kind:'series',id,ext}};
      if (!grouped.has(season)) grouped.set(season,[]);
      grouped.get(season).push(item);
    };
    const all=data?.episodes;
    if (!all || typeof all !== 'object') return [];
    const looksLikeEpisode=e=>e&&typeof e==='object'&&(e.id!=null||e.stream_id!=null||e.episode_id!=null);
    const visit=(value,season)=>{
      if(looksLikeEpisode(value)){add(value,season);return;}
      if(value&&typeof value==='object')Object.values(value).forEach(ep=>{if(looksLikeEpisode(ep))add(ep,season);});
    };
    if(Array.isArray(all)&&all.some(looksLikeEpisode)) all.forEach(ep=>add(ep,1));
    else for(const [season,episodes] of Object.entries(all)) visit(episodes,season);
    return [...grouped].sort(([a],[b])=>a-b).map(([number,episodes])=>({number,episodes:episodes.sort((a,b)=>a.number-b.number)}));
  }
  async function getSeriesInfo(secret, seriesId) {
    if(seriesId==null||seriesId==='')throw new Error('missing-series-id');
    const data = await api(secret,'get_series_info','&series_id='+encodeURIComponent(seriesId),d=>d&&typeof d==='object'&&d.episodes&&typeof d.episodes==='object');
    return normalizeSeasons(data);
  }

  async function getShortEpg(secret, streamId, limit) {
    const data = await api(secret, 'get_short_epg', '&stream_id=' + encodeURIComponent(streamId) + '&limit=' + (limit || 2));
    return (data && data.epg_listings) || [];
  }

  async function getSimpleDataTable(secret, streamId) {
    const data = await api(secret, 'get_simple_data_table', '&stream_id=' + encodeURIComponent(streamId));
    return (data && data.epg_listings) || [];
  }

  async function getAccountInfo(secret) {
    const data = await api(secret, undefined, '');
    return (data && data.user_info) || null;
  }

  global.TvproXtream = { serverOrigin, api, b64, getVodInfo, getSeriesInfo, normalizeSeasons, getShortEpg, getSimpleDataTable, getAccountInfo };
})(window);

