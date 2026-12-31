// M3U dedup/classification: node --test tests/playlist-import.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.window = globalThis;
const src = readFileSync(new URL('../js/playlist-import.js', import.meta.url), 'utf8');
(0, eval)(src);
const { parseM3U, titleDedupKey } = globalThis.TvproPlaylistImport;

test('titleDedupKey collapses quality/language tag variants of the same title', () => {
  assert.equal(titleDedupKey('Movie Name [HD]'), titleDedupKey('Movie Name [FHD]'));
  assert.equal(titleDedupKey('Movie Name (AR)'), titleDedupKey('Movie Name'));
  assert.equal(titleDedupKey('Movie Name - 4K'), titleDedupKey('movie   name'));
  assert.notEqual(titleDedupKey('Movie Name'), titleDedupKey('Another Movie'));
});

test('parseM3U preserves distinct playable editions and drops only an exact repeated entry', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-logo="logo1.png" group-title="Movies" tvg-language="English" tvg-country="US",Big Film [HD]',
    'http://p.test/big-film-hd.mp4',
    '#EXTINF:-1 tvg-logo="logo2.png" group-title="Movies",Big Film [FHD]',
    'http://p.test/big-film-fhd.mp4',
    '#EXTINF:-1 tvg-logo="logo2.png" group-title="Movies",Big Film [FHD]',
    'http://p.test/big-film-fhd.mp4',
    '#EXTINF:-1 group-title="Movies",Another Film',
    'http://p.test/another.mkv',
  ].join('\n');
  const { movies } = parseM3U(m3u);
  assert.equal(movies.length, 3);
  assert.equal(movies[0].name, 'Big Film [HD]');
  assert.equal(movies[0].url, 'http://p.test/big-film-hd.mp4');
  assert.equal(movies[0].quality, 'HD');
  assert.equal(movies[0].language, 'English');
  assert.equal(movies[0].region, 'US');
  assert.equal(movies[1].name, 'Big Film [FHD]');
  assert.equal(movies[1].quality, 'FHD');
  assert.equal(movies[1].url, 'http://p.test/big-film-fhd.mp4');
  assert.equal(movies[2].name, 'Another Film');
});

test('parseM3U drops an exact repeated channel (same name+url) but keeps distinct feeds of the same name', () => {
  const m3u = [
    '#EXTM3U',
    '#EXTINF:-1 group-title="News",Channel One',
    'http://p.test/c1.m3u8',
    '#EXTINF:-1 group-title="News",Channel One',
    'http://p.test/c1.m3u8',
    '#EXTINF:-1 group-title="News (Backup)",Channel One',
    'http://p.test/c1-backup.m3u8',
  ].join('\n');
  const { channels } = parseM3U(m3u);
  assert.equal(channels.length, 2);
  assert.equal(channels[0].url, 'http://p.test/c1.m3u8');
  assert.equal(channels[1].url, 'http://p.test/c1-backup.m3u8');
});
