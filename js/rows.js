/*
 * TV Pro v2 — shared poster/channel card + horizontal row renderer.
 * Used by Home, listing pages and search results so every card looks and behaves the same.
 */
(function (global) {
  'use strict';

  /** Real posters/logos come from the IPTV panel's own storage, which the gateway's own
   *  comments note is often hotlink-protected (see tvpro-gateway-deno.ts: "many IPTV panels
   *  serve posters/logos... from storage that only answers requests carrying a same-origin
   *  Referer") — so, like video, a real item's image is routed through the same gateway
   *  rather than fetched directly from the browser. Demo items have no `logo` at all. */
  function posterUrl(item) {
    if (!item.logo || !/^https?:\/\//i.test(item.logo)) return item.logo || null;
    return global.TvproGateway ? global.TvproGateway.via(global.TvproGateway.GATEWAYS[0], item.logo) : item.logo;
  }

  /** Walks the SAME gateway fallback chain the player uses (TvproGateway.routes) before
   *  giving up on a poster/logo/backdrop — previously every image hit GATEWAYS[0] once and,
   *  on any failure (that gateway down, hotlink check failing for just that host), went
   *  straight to the placeholder even when a later gateway would have served it fine. A
   *  non-absolute/local `rawUrl` (demo items, or a value that isn't a URL at all) is tried
   *  as-is with no proxying, matching posterUrl()'s own behavior above. */
  function loadImageWithFallback(img, rawUrl, onFail) {
    if (!rawUrl) { onFail(); return; }
    const routes = /^https?:\/\//i.test(rawUrl) && global.TvproGateway ? global.TvproGateway.routes(rawUrl) : [rawUrl];
    let idx = 0;
    function tryNext() {
      if (idx >= routes.length) { onFail(); return; }
      img.src = routes[idx++];
    }
    img.addEventListener('error', tryNext);
    tryNext();
  }

  function card(item, onOpen, opts) {
    opts = opts || {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'card' + (opts.wide ? ' card--wide' : '');
    btn.addEventListener('click', () => onOpen(item));

    const poster = document.createElement('span');
    poster.className = 'card__poster';
    poster.style.setProperty('--h', item.hue != null ? item.hue : 215);
    function showFallback() {
      poster.innerHTML = '';
      poster.setAttribute('data-fallback', '1');
      const span = document.createElement('span');
      span.textContent = item.name;
      poster.appendChild(span);
    }
    if (item.logo) {
      const img = document.createElement('img');
      img.alt = ''; img.loading = 'lazy';
      poster.appendChild(img);
      loadImageWithFallback(img, item.logo, showFallback);
    } else {
      showFallback();
    }
    if (item.kind === 'channel') { const badge = document.createElement('span'); badge.className = 'card__live-badge'; badge.textContent = 'LIVE'; poster.appendChild(badge); }
    btn.appendChild(poster);

    const title = document.createElement('div');
    title.className = 'card__title';
    title.textContent = item.name;
    btn.appendChild(title);

    const metaParts = [];
    if (item.year) metaParts.push(item.year);
    if (item.genre || item.group) metaParts.push(item.genre || item.group);
    if (item.rating != null) metaParts.push('★ ' + item.rating);
    if (metaParts.length) {
      const meta = document.createElement('div');
      meta.className = 'card__meta';
      meta.textContent = metaParts.join(' · ');
      btn.appendChild(meta);
    }
    return btn;
  }

  function row(container, titleKey, items, onOpen, opts) {
    if (!items || !items.length) return;
    const section = document.createElement('section');
    const head = document.createElement('div');
    head.className = 'row-head';
    const h2 = document.createElement('h2');
    h2.setAttribute('data-i18n', titleKey);
    h2.textContent = global.TvproI18n ? global.TvproI18n.t(titleKey) : titleKey;
    head.appendChild(h2);
    section.appendChild(head);

    const scroll = document.createElement('div');
    scroll.className = 'row-scroll';
    items.forEach((item) => scroll.appendChild(card(item, onOpen, opts)));
    section.appendChild(scroll);
    container.appendChild(section);
  }

  function grid(container, items, onOpen) {
    container.innerHTML = '';
    container.className = 'grid-posters';
    items.forEach((item) => container.appendChild(card(item, onOpen)));
  }

  global.TvproRows = { card, row, grid, posterUrl, loadImageWithFallback };
})(window);
