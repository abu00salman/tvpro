/* TV Pro — Cloudflare gateway chain. */
(function (global) {
  'use strict';

  const GATEWAYS = [
    'https://gateway.tv-pro.app',
    'https://tvpro-gateway.abu00salman-r.workers.dev',
  ];

  function via(gateway, url) {
    const u = new URL(gateway.replace(/\/?$/, '/proxy'));
    u.searchParams.set('url', url);
    return u.toString();
  }

  function routes(url) {
    const list = GATEWAYS;
    return list.map((g) => via(g, url));
  }

  async function fetchWithFallback(url, opts, timeoutMs) {
    let lastErr;
    for (const routeUrl of routes(url)) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs || 10000);
      try {
        const res = await fetch(routeUrl, { ...opts, signal: ctl.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (res.ok) return res;
        lastErr = new Error('HTTP ' + res.status);
      } catch (e) {
        clearTimeout(timer);
        lastErr = e;
      }
    }
    throw lastErr || new Error('all-gateways-failed');
  }

  global.TvproGateway = { GATEWAYS, via, routes, fetchWithFallback };
})(window);
