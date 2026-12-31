import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const chrome = ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
const execFileAsync = promisify(execFile);

test('real DOM restores TV focus and remote retry reloads only the failed pane', { skip: !chrome && 'headless Chromium is unavailable' }, async (t) => {
  const tmp = mkdtempSync(path.join(tmpdir(), 'tvpro-behavior-'));
  const file = path.join(tmp, 'behavior.html');
  const allowedAssets = new Set(['tv/tv.css', 'tv/tv-spatial.js', 'tv/tv-player.js']);
  const server = createServer((req, res) => {
    const requestPath = new URL(req.url, 'http://127.0.0.1').pathname.replace(/^\/+/, '');
    const requested = requestPath === 'behavior.html' ? file : allowedAssets.has(requestPath) ? path.join(root, requestPath) : null;
    if (!requested || !existsSync(requested)) { res.writeHead(404).end(); return; }
    const ext = path.extname(requested);
    res.setHeader('content-type', ext === '.css' ? 'text/css' : ext === '.js' ? 'application/javascript' : 'text/html');
    res.end(readFileSync(requested));
  });
  try {
    writeFileSync(file, `<!doctype html>
<html lang="en" dir="ltr"><head><meta charset="utf-8">
<link rel="stylesheet" href="/tv/tv.css">
<script src="/tv/tv-spatial.js"></script>
<script>
window.TvproGateway = { routesFor: async () => [], hasAccess: () => true };
window.TvproStream = {
  classify: () => 'hls',
  create({ raw, onState }) {
    window.__counts[raw] = (window.__counts[raw] || 0) + 1;
    return {
      start() { onState(raw.includes('recoverable') ? { phase: 'error', reason: 'source' } : { phase: 'playing' }); },
      destroy() {},
    };
  },
};
window.TvProTV = { toast() {} };
window.__counts = {};
</script>
<script src="/tv/tv-player.js"></script></head>
<body><div id="tvApp" class="tv-shell">
  <aside id="tvRail"><button data-focusable="true">Navigation</button></aside>
  <div class="tv-stage"><header class="tv-statusbar"></header><main id="tvMain" class="tv-main">
    <button data-focusable="true" data-focus-key="movie:1">Old card</button>
  </main></div>
</div><div id="tvPlayerLayer" class="tv-player-layer" hidden></div><pre id="result">pending</pre>
<script>
window.addEventListener('load', async () => {
  const result = {};
  const main = document.getElementById('tvMain');
  window.TvSpatial.focus(main.firstElementChild);
  main.innerHTML = '<button data-focusable="true" data-focus-key="movie:1">Restored card</button>';
  window.TvSpatial.ensureFocus();
  result.focusRestored = document.activeElement === main.firstElementChild;
  await window.TvPlayer.openDual(
    { kind: 'channel', id: 'healthy', name: 'Healthy', url: 'https://provider.test/healthy.m3u8' },
    { kind: 'channel', id: 'recoverable', name: 'Recoverable', url: 'https://provider.test/recoverable.m3u8' },
    { source: 'real', channels: [] },
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  const panes = [...document.querySelectorAll('.tv-dual-pane')];
  const retry = panes[1].querySelector('[data-el="st-retry"]');
  result.retryVisible = !retry.hidden && getComputedStyle(retry).display !== 'none';
  result.healthyPaneHasNoRetry = panes[0].querySelector('[data-el="st-retry"]').hidden;

  const scope = document.getElementById('tvPlayerLayer');
  const queue = [window.TvSpatial.getCurrent()];
  const visited = new Set();
  result.retryReachableByRemote = false;
  while (queue.length && visited.size < 100) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);
    window.TvSpatial.focus(current, { scroll: false });
    for (const key of ['up', 'down', 'left', 'right']) {
      window.TvSpatial.dispatchRemoteAction(key);
      const next = window.TvSpatial.getCurrent();
      if (next === retry) { result.retryReachableByRemote = true; break; }
      if (scope.contains(next) && !visited.has(next)) queue.push(next);
    }
    if (result.retryReachableByRemote) break;
  }
  retry.click();
  await new Promise((resolve) => setTimeout(resolve, 40));
  result.retryOnlyReloadedFailedPane =
    window.__counts['https://provider.test/healthy.m3u8'] === 1 &&
    window.__counts['https://provider.test/recoverable.m3u8'] === 2;
  window.TvPlayer.close();
  document.getElementById('result').textContent = JSON.stringify(result);
});
</script></body></html>`);

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}/behavior.html`;
    let output;
    try {
      ({ stdout: output } = await execFileAsync(chrome, [
        '--headless', `--user-data-dir=${path.join(tmp, 'profile')}`, '--dump-dom', url,
      ], { encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024 }));
    } catch (error) {
      const stderr = String(error.stderr || '');
      if (/Running as root without --no-sandbox|No usable sandbox|Failed to move to new namespace|Operation not permitted/i.test(stderr)) {
        t.skip('sandboxed Chromium cannot start with this environment’s permissions');
        return;
      }
      throw error;
    }
    const json = /<pre id="result">([^<]+)<\/pre>/.exec(output)?.[1];
    assert.ok(json && json !== 'pending', 'browser behavior script completed');
    const result = JSON.parse(json);
    assert.equal(result.focusRestored, true);
    assert.equal(result.retryVisible, true);
    assert.equal(result.healthyPaneHasNoRetry, true);
    assert.equal(result.retryReachableByRemote, true);
    assert.equal(result.retryOnlyReloadedFailedPane, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmp, { recursive: true, force: true });
  }
});
