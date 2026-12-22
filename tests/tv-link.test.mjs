import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');
const ctx = { console, atob, btoa, unescape, escape, encodeURIComponent, decodeURIComponent, Uint8Array, JSON, Math, Date, crypto: globalThis.crypto };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/tv-link.js'), 'utf8'), ctx);
const L = ctx.TvproLink;

test('pure-JS SHA-256 matches node:crypto for many lengths', () => {
  for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'تلفزيون برو ' + 'x'.repeat(200)]) {
    assert.equal(L._sha256Hex(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'));
  }
});

test('codes are 10 unambiguous characters and round-trip seal/open', () => {
  const code = L.newCode();
  assert.equal(code.length, 10);
  assert.ok(L.isValidCode(code));
  assert.ok(L.isValidCode(L.prettyCode(code).toLowerCase()));
  assert.doesNotMatch(code, /[01OI]/);
  const src = { type: 'xtream', name: 'بيت', server: 'http://panel.example.com:8080', username: 'u', password: 'p@ss' };
  const sealed = L.seal(code, src);
  assert.doesNotMatch(sealed, /panel\.example|p@ss/);
  assert.deepEqual(JSON.parse(JSON.stringify(L.open(code, sealed))), src);
});

test('tampered or wrong-code envelopes are rejected', () => {
  const code = L.newCode();
  const sealed = JSON.parse(L.seal(code, { type: 'm3u', m3uUrl: 'http://x/y.m3u' }));
  assert.throws(() => L.open(L.newCode(), JSON.stringify(sealed)));
  const bytes = Buffer.from(sealed.c, 'base64'); bytes[0] ^= 1; sealed.c = bytes.toString('base64');
  assert.throws(() => L.open(code, JSON.stringify(sealed)));
});
