/*
 * TV Pro v2 — optional TMDB metadata enrichment.
 *
 * Entirely inert unless the user has saved their own TMDB API key in Settings
 * (TvproStorage.getTmdbApiKey) — never required, never bundled, never fabricated. Used only to
 * fill in a movie/series' plot/backdrop/poster/rating when the playlist's own provider didn't
 * supply usable ones (see title.js), and only when the TMDB result's title is a close match to
 * the local item's own title — a correct "we don't have one" is preferred over a wrong result.
 * TMDB's API already answers CORS requests directly, so this calls api.themoviedb.org straight
 * from the browser rather than through TvproGateway (that gateway chain exists to deal with
 * IPTV panels' own hotlink/CORS restrictions, which don't apply here).
 */
(function (global) {
  'use strict';

  const API = 'https://api.themoviedb.org/3';
  const IMG = 'https://image.tmdb.org/t/p';

  let cachedKey;
  async function apiKey() {
    if (cachedKey !== undefined) return cachedKey;
    cachedKey = (await global.TvproStorage.getTmdbApiKey()) || null;
    return cachedKey;
  }

  async function isConfigured() { return !!(await apiKey()); }

  function posterUrl(path, size) { return path ? IMG + '/' + (size || 'w500') + path : undefined; }
  function backdropUrl(path, size) { return path ? IMG + '/' + (size || 'w1280') + path : undefined; }

  /** Strips the quality/provider noise playlist titles commonly carry (already the same job
   *  titleDedupKey() in playlist-import.js does for matching import duplicates) so the search
   *  query itself is clean, not just the comparison. */
  function normalizeTitle(name) {
    return String(name || '')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/(?:\((?:19|20)\d{2}\)|\s+(?:19|20)\d{2})\s*$/g,' ')
      .replace(/\b(4k|2160p|1080p|720p|hdr|hd|sd|fhd|uhd)\b/gi, ' ')
      .replace(/[._]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function similar(a, b) {
    const x = normalizeTitle(a).toLowerCase(), y = normalizeTitle(b).toLowerCase();
    if (!x || !y) return false;
    return x===y;
  }

  async function search(kind, title, year) {
    const key = await apiKey();
    if (!key) return null;
    const endpoint = kind === 'series' || kind === 'anime' ? 'tv' : 'movie';
    const q = normalizeTitle(title);
    if (!q) return null;
    const url = new URL(API + '/search/' + endpoint);
    url.searchParams.set('api_key', key);
    url.searchParams.set('query', q);
    url.searchParams.set('include_adult', 'false');
    if (year) url.searchParams.set(endpoint === 'tv' ? 'first_air_date_year' : 'year', String(year));
    let data;const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
    try {
      const res = await fetch(url.toString(), { cache: 'no-store',signal:ctl.signal,referrerPolicy:'no-referrer' });
      if (!res.ok) return null;
      data = await res.json();
    } catch (_e) { return null; } finally{clearTimeout(timer);}
    const results = (data && data.results) || [];
    const match = results.find(r=>(similar(r.title||r.name,title)||similar(r.original_title||r.original_name,title))&&(!year||String(r.release_date||r.first_air_date||'').slice(0,4)===String(year)));
    return match || null;
  }

  /** Returns only the fields TMDB actually filled in, never placeholders — callers merge this
   *  on top of whatever the item/provider already has, filling gaps rather than overwriting
   *  real provider data. Returns null when unconfigured, offline, or no confident match. */
  async function enrich(kind, title, year) {
    const match = await search(kind, title, year);
    if (!match) return null;
    const out = {};
    if (match.overview) out.plot = match.overview;
    if (match.poster_path) out.poster = posterUrl(match.poster_path);
    if (match.backdrop_path) out.backdrop = backdropUrl(match.backdrop_path);
    if (match.vote_average) out.rating = Math.round(match.vote_average * 10) / 10;
    const date = match.release_date || match.first_air_date;
    if (date) out.year = Number(String(date).slice(0, 4)) || undefined;
    return Object.keys(out).length ? out : null;
  }

  global.TvproTmdb = { isConfigured, enrich, posterUrl, backdropUrl, normalizeTitle };
})(window);
