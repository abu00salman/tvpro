import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');

test('preference startup has visible Arabic defaults when scripts or CSP block the bootstrap', () => {
  const pages = ['index.html', 'live.html', 'movies.html', 'series.html', 'anime.html', 'search.html', 'title.html', 'settings.html', 'guide.html', 'tv-apps.html'];
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<html lang="ar" dir="rtl"/, `${page} has a static language/direction fallback`);
    assert.doesNotMatch(html, /data-prefs-loading/, `${page} never depends on script to reveal its content`);
  }
  assert.doesNotMatch(read('css/app.css'), /data-prefs-loading[^}]*visibility\s*:\s*hidden/i);
});

test('preference bootstrap does not throw or change the visible fallback when storage is denied', () => {
  const html = read('index.html');
  const bootstrap = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(bootstrap, 'head bootstrap exists before stylesheets');
  const document = { documentElement: { lang: 'ar', dir: 'rtl', dataset: {} } };
  assert.doesNotThrow(() => vm.runInNewContext(bootstrap, {
    document,
    localStorage: { getItem() { throw new Error('storage disabled'); } },
  }));
  assert.equal(document.documentElement.lang, 'ar');
  assert.equal(document.documentElement.dir, 'rtl');
});

test('runtime i18n keeps its default locale and translations when storage throws', () => {
  const document = {
    documentElement: { lang: 'ar', dir: 'rtl' },
    addEventListener() {},
    querySelectorAll() { return []; },
    dispatchEvent() {},
  };
  const context = {
    document,
    localStorage: { getItem() { throw new Error('storage disabled'); }, setItem() { throw new Error('storage disabled'); } },
    CustomEvent: class {},
  };
  context.window = context;
  vm.createContext(context);
  assert.doesNotThrow(() => vm.runInContext(read('js/i18n.js'), context));
  assert.equal(context.TvproI18n.currentLocale(), 'ar');
  assert.equal(context.TvproI18n.t('filter.genre'), 'التصنيف');
  assert.doesNotThrow(() => context.TvproI18n.setLocale('en'));
  assert.equal(document.documentElement.lang, 'en');
  assert.equal(context.TvproI18n.t('filter.genre'), 'Genre');
});

test('guide now/next helper returns only real current and upcoming programme entries', () => {
  const document = { addEventListener() {} };
  const window = { innerWidth: 1024 };
  const context = { document, window, Date, Map, Set, URL, Blob, DOMParser: class {} };
  vm.createContext(context);
  vm.runInContext(read('js/guide.js'), context);

  const entries = [
    { start_timestamp: 100, stop_timestamp: 200, title: 'Earlier', plain: true },
    { start_timestamp: 200, stop_timestamp: 300, title: 'Now', plain: true },
    { start_timestamp: 300, stop_timestamp: 400, title: 'Next', plain: true },
    { start_timestamp: 400, stop_timestamp: 300, title: 'Invalid', plain: true },
  ];
  const result = context.window.TvproGuide.nowNext(entries, 250);
  assert.equal(result.current.title, 'Now');
  assert.equal(result.next.title, 'Next');
  assert.deepEqual(
    JSON.parse(JSON.stringify(context.window.TvproGuide.nowNext([], 250))),
    { current: null, next: null },
  );
});

test('dual-pane recoverable retry is focusable and reloads only its own slot', () => {
  const player = read('tv/tv-player.js');
  assert.match(player, /data-el="st-retry" data-focusable="true" hidden/);
  assert.match(player, /retryBtn\.hidden = !err \|\| s\.reason === 'demo'/);
  assert.doesNotMatch(player, /retryBtn\.hidden = !err \|\| s\.reason === 'demo' \|\| s\.reason === 'source'/);
  assert.match(player, /retryBtn\.onclick = \(event\) => \{ event\.stopPropagation\(\); loadSlot\(slot, ch\); \}/);
  assert.match(player, /if \(state\.sessions\[slot\]\)[\s\S]*?state\.sessions\[slot\]\.destroy\(\)/);
  assert.match(player, /state\.slotTokens\[slot\] = slotTok/);
  assert.match(read('tv/tv-spatial.js'), /const FOCUS_SELECTOR = '\[data-focusable="true"\]:not\(\[disabled\]\):not\(\[hidden\]\)'/);
});

test('remote Back navigation restores the previous TV view and its stable focus key', () => {
  const app = read('tv/tv-app.js');
  const spatial = read('tv/tv-spatial.js');
  assert.match(app, /viewHistory\.pop\(\)[\s\S]*?navigate\(previous, \{ fromHistory: true, focusKey: viewFocusKeys\.get\(previous\) \}\)/);
  assert.match(app, /viewFocusKeys\.set\(currentView, focusKey\)/);
  assert.match(app, /btn\.setAttribute\('data-focus-key', item\.kind \+ ':' \+ item\.id\)/);
  assert.match(spatial, /lastMainKey = el\.getAttribute\('data-focus-key'\) \|\| el\.id \|\| null/);
  assert.match(spatial, /const remembered = mainList\.find/);
});

test('genre and provider-group filters remain separate and keep unclassified items selectable', () => {
  const listing = read('js/listing.js');
  assert.match(listing, /all\.map\(i=>i\.genre\)/);
  assert.match(listing, /all\.map\(i=>i\.group\)/);
  assert.match(listing, /select\('fGenre', 'filter\.genre', genres, true\)/);
  assert.match(listing, /select\('fGroup', 'filter\.group', groups, true\)/);
  assert.match(listing, /__tvpro_unclassified__/);
});
