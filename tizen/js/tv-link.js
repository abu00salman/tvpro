/* ==========================================================================
   TV Pro Link — add an IPTV source to the TV with a short code from a phone.

   Flow:
     1. The TV shows a 10-character code (and a QR code to tv-pro.app/link.html#CODE).
     2. The phone page encrypts the source (Xtream or M3U) with a key derived
        from that code and posts the ciphertext to a public relay topic that is
        also derived from the code.
     3. The TV polls that topic, verifies the HMAC and decrypts the source.

   The relay (ntfy.sh) only ever sees ciphertext. Pure-JS SHA-256 is used on
   purpose: crypto.subtle is unavailable on Samsung Tizen file:// packages.
   ========================================================================== */
(function (global) {
  'use strict';

  var RELAY = 'https://ppng.io';
  var ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O/1/I confusion
  var CODE_LEN = 10;
  var STRETCH_ROUNDS = 1500;

  /* ---- SHA-256 (bytes in, bytes out) ---- */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var W = new Array(64);

  function sha256(bytes) {
    var len = bytes.length;
    var withPad = ((len + 9 + 63) >> 6) << 6;
    var m = new Uint8Array(withPad);
    m.set(bytes);
    m[len] = 0x80;
    var bitLen = len * 8;
    m[withPad - 4] = (bitLen >>> 24) & 0xff;
    m[withPad - 3] = (bitLen >>> 16) & 0xff;
    m[withPad - 2] = (bitLen >>> 8) & 0xff;
    m[withPad - 1] = bitLen & 0xff;
    m[withPad - 5] = Math.floor(len / 0x20000000) & 0xff;

    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    var h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

    for (var off = 0; off < withPad; off += 64) {
      for (var i = 0; i < 16; i++) {
        var j = off + i * 4;
        W[i] = (m[j] << 24) | (m[j + 1] << 16) | (m[j + 2] << 8) | m[j + 3];
      }
      for (i = 16; i < 64; i++) {
        var x = W[i - 15], y = W[i - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var ch = (e & f) ^ (~e & g);
        var t1 = (h + S1 + ch + K[i] + W[i]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    var out = new Uint8Array(32);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach(function (v, k) {
      out[k * 4] = (v >>> 24) & 0xff; out[k * 4 + 1] = (v >>> 16) & 0xff;
      out[k * 4 + 2] = (v >>> 8) & 0xff; out[k * 4 + 3] = v & 0xff;
    });
    return out;
  }

  function concat() {
    var total = 0, i;
    for (i = 0; i < arguments.length; i++) total += arguments[i].length;
    var out = new Uint8Array(total), p = 0;
    for (i = 0; i < arguments.length; i++) { out.set(arguments[i], p); p += arguments[i].length; }
    return out;
  }

  function utf8(str) {
    var s = unescape(encodeURIComponent(String(str)));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function fromUtf8(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(s));
  }
  function toB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function fromB64(str) {
    var s = atob(String(str));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function toHex(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
    return s;
  }

  function hmac(key, msg) {
    if (key.length > 64) key = sha256(key);
    var k = new Uint8Array(64); k.set(key);
    var ip = new Uint8Array(64), op = new Uint8Array(64);
    for (var i = 0; i < 64; i++) { ip[i] = k[i] ^ 0x36; op[i] = k[i] ^ 0x5c; }
    return sha256(concat(op, sha256(concat(ip, msg))));
  }

  function randomBytes(n) {
    var out = new Uint8Array(n);
    var c = global.crypto || global.msCrypto;
    if (c && c.getRandomValues) c.getRandomValues(out);
    else for (var i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
    return out;
  }

  /* ---- Codes ---- */
  function normalizeCode(code) {
    return String(code || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  }
  function isValidCode(code) {
    var c = normalizeCode(code);
    if (c.length !== CODE_LEN) return false;
    for (var i = 0; i < c.length; i++) if (ALPHABET.indexOf(c[i]) < 0) return false;
    return true;
  }
  function newCode() {
    var r = randomBytes(CODE_LEN), s = '';
    for (var i = 0; i < CODE_LEN; i++) s += ALPHABET[r[i] & 31];
    return s;
  }
  function prettyCode(code) {
    var c = normalizeCode(code);
    return c.slice(0, 5) + '-' + c.slice(5);
  }

  var keyCache = {};
  function deriveKeys(code) {
    var c = normalizeCode(code);
    if (keyCache[c]) return keyCache[c];
    var s = sha256(utf8('tvpro-link-v1|' + c));
    for (var i = 0; i < STRETCH_ROUNDS; i++) s = sha256(s);
    var keys = {
      topic: 'tvpro_' + toHex(sha256(concat(utf8('topic|'), s))).slice(0, 32),
      enc: sha256(concat(utf8('enc|'), s)),
      mac: sha256(concat(utf8('mac|'), s)),
    };
    keyCache = {}; keyCache[c] = keys;
    return keys;
  }

  function xorStream(key, nonce, data) {
    var out = new Uint8Array(data.length);
    var ctr = new Uint8Array(4);
    for (var block = 0; block * 32 < data.length; block++) {
      ctr[0] = (block >>> 24) & 0xff; ctr[1] = (block >>> 16) & 0xff; ctr[2] = (block >>> 8) & 0xff; ctr[3] = block & 0xff;
      var ks = sha256(concat(key, nonce, ctr));
      for (var i = 0; i < 32 && block * 32 + i < data.length; i++) out[block * 32 + i] = data[block * 32 + i] ^ ks[i];
    }
    return out;
  }

  function seal(code, obj) {
    var k = deriveKeys(code);
    var nonce = randomBytes(16);
    var ct = xorStream(k.enc, nonce, utf8(JSON.stringify(obj)));
    var tag = hmac(k.mac, concat(nonce, ct)).subarray(0, 16);
    return JSON.stringify({ v: 1, n: toB64(nonce), c: toB64(ct), t: toB64(tag) });
  }

  function open(code, text) {
    var env = JSON.parse(text);
    if (!env || env.v !== 1) throw new Error('bad_envelope');
    var k = deriveKeys(code);
    var nonce = fromB64(env.n), ct = fromB64(env.c), tag = fromB64(env.t);
    var expect = hmac(k.mac, concat(nonce, ct));
    var diff = tag.length === 16 ? 0 : 1;
    for (var i = 0; i < 16; i++) diff |= (tag[i] ^ expect[i]);
    if (diff) throw new Error('bad_mac');
    return JSON.parse(fromUtf8(xorStream(k.enc, nonce, ct)));
  }

  /* ---- Relay transport (ppng.io: CORS-open, zero-storage, instant streaming) ---- */
  function send(code, source, opts) {
    opts = opts || {};
    var k = deriveKeys(code);
    var body = seal(code, source);
    var ac = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ac ? setTimeout(function () { try { ac.abort(); } catch (_) {} }, opts.timeout || 25000) : null;
    var fetchOpts = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: body,
    };
    if (ac) fetchOpts.signal = ac.signal;
    return fetch(RELAY + '/' + k.topic, fetchOpts)
      .then(function (r) {
        if (timer) clearTimeout(timer);
        if (!r.ok) throw new Error('relay_' + r.status);
        return true;
      }, function (err) {
        if (timer) clearTimeout(timer);
        if (err && err.name === 'AbortError') throw new Error('tv_not_waiting');
        throw err;
      });
  }

  // Opens a long-lived GET to ppng.io until a valid encrypted source arrives. Returns { stop }.
  function listen(code, onSource, opts) {
    opts = opts || {};
    var k = deriveKeys(code);
    var stopped = false, timer = null, ac = null;

    function connect() {
      if (stopped) return;
      ac = typeof AbortController === 'function' ? new AbortController() : null;
      var fetchOpts = { method: 'GET', cache: 'no-store' };
      if (ac) fetchOpts.signal = ac.signal;
      fetch(RELAY + '/' + k.topic, fetchOpts)
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (body) {
          if (stopped) return;
          if (body && body.trim()) {
            try {
              var src = open(code, body.trim());
              stopped = true;
              onSource(src);
              return;
            } catch (_) { /* tampered / non-envelope — keep listening */ }
          }
          if (!stopped) timer = setTimeout(connect, opts.retryDelay || 1200);
        })
        .catch(function () {
          if (stopped) return;
          if (opts.onError) opts.onError();
          timer = setTimeout(connect, opts.retryDelay || 2000);
        });
    }
    connect();
    return {
      stop: function () {
        stopped = true;
        clearTimeout(timer);
        if (ac) { try { ac.abort(); } catch (_) {} ac = null; }
      },
    };
  }

  global.TvproLink = {
    newCode: newCode,
    normalizeCode: normalizeCode,
    isValidCode: isValidCode,
    prettyCode: prettyCode,
    seal: seal,
    open: open,
    send: send,
    listen: listen,
    linkUrl: function (code) { return 'https://tv-pro.app/link.html#' + normalizeCode(code); },
    _sha256Hex: function (s) { return toHex(sha256(utf8(s))); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
