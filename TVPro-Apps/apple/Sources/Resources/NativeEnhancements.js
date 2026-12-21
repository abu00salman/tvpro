(function () {
  'use strict';
  if (location.origin !== 'https://tv-pro.app') return;
  // Use the site's Xtream catalogue API before fetching expanded episode playlists.
  function install() {
    const api = window.TvproPlaylistImport;
    if (!api || api.__nativeOptimized || typeof api.xtreamFromM3U !== 'function') return;
    const original = api.importM3UUrl;
    api.importM3UUrl = async function(url, onFallback = () => {}) {
      const secret = api.xtreamFromM3U(url);
      if (!secret) return original.call(api,url,onFallback);
      try {
        const lib = await api.fetchXtreamLibrary(secret);
        if (!(lib.channels.length || lib.movies.length || lib.series.length)) throw new Error('empty');
        return {type:'xtream',secretPlain:secret,...lib};
      } catch (e) {
        if (['source-not-allowed','provider-http-401','provider-http-403'].includes(e && e.message)) throw e;
        onFallback('m3u');
        return original.call(api,url,onFallback);
      }
    };
    api.__nativeOptimized = true;
  }
  install();
  document.addEventListener('DOMContentLoaded', install, {once:true});
  // iPhone WebKit may require remote playback disabled to expose ManagedMediaSource.
  function prepareVideo(v) {
    if (window.ManagedMediaSource && !window.MediaSource) v.disableRemotePlayback = true;
    v.setAttribute('playsinline','');
    v.setAttribute('webkit-playsinline','');
  }
  document.querySelectorAll('video').forEach(prepareVideo);
  const observer = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.matches('video')) prepareVideo(node);
      node.querySelectorAll('video').forEach(prepareVideo);
    }
  });
  observer.observe(document.documentElement,{childList:true,subtree:true});
})();
