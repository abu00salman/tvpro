import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..');

test('TV Pro Smart TV web assets exist and parse cleanly', () => {
  const files = ['tv/index.html', 'tv/tv.css', 'tv/tv-spatial.js', 'tv/tv-keyboard.js', 'tv/tv-player.js', 'tv/tv-app.js', 'tv-apps.html'];
  for (const rel of files) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `missing ${rel}`);
    const content = fs.readFileSync(full, 'utf8');
    assert.ok(content.length > 200, `${rel} is unexpectedly empty`);
    if (rel.endsWith('.js')) {
      assert.doesNotThrow(() => new vm.Script(content, { filename: rel }), `${rel} has syntax error`);
    }
  }
});

test('Samsung Tizen package config.xml & bundled self-contained index.html include full TV Pro app and local players', () => {
  const cfg = fs.readFileSync(path.join(ROOT, 'tizen/config.xml'), 'utf8');
  assert.match(cfg, /<tizen:profile name="tv"\/>/);
  assert.match(cfg, /http:\/\/tizen\.org\/privilege\/internet/);
  assert.match(cfg, /http:\/\/tizen\.org\/privilege\/tv\.inputdevice/);
  assert.match(cfg, /<access origin="\*" subdomains="true"\/>/);
  assert.match(cfg, /hwkey-event="enable"/);

  for (const rel of [
    'tizen/index.html', 'tizen/tv.css', 'tizen/tv-app.js', 'tizen/tv-player.js',
    'tizen/tv-keyboard.js', 'tizen/tv-polyfills.js',
    'tizen/js/vendor/hls.min.js', 'tizen/js/vendor/mpegts.min.js',
    'tizen/js/vendor/qrcode.js', 'tizen/js/tv-link.js',
    'tizen/fonts/plex-ar-400.woff2', 'tizen/fonts/plex-ar-700.woff2',
    'tizen/icon.png',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing bundled Tizen file ${rel}`);
  }
  const html = fs.readFileSync(path.join(ROOT, 'tizen/index.html'), 'utf8');
  assert.match(html, /js\/vendor\/hls\.min\.js/);
  assert.match(html, /js\/tv-link\.js/);
  assert.doesNotMatch(html, /cdnjs\.cloudflare\.com/);
});

test('Android TV Leanback project bundles self-contained www assets and exposes Leanback launcher, TV banner, and remote bridge', () => {
  const manifest = fs.readFileSync(path.join(ROOT, 'android-tv/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android\.intent\.category\.LEANBACK_LAUNCHER/);
  assert.match(manifest, /android:banner="@drawable\/tv_banner"/);
  assert.match(manifest, /android\.software\.leanback/);
  assert.match(manifest, /android\.hardware\.touchscreen/);

  const java = fs.readFileSync(path.join(ROOT, 'android-tv/app/src/main/java/app/tvpro/tv/MainActivity.java'), 'utf8');
  assert.match(java, /file:\/\/\/android_asset\/www\/index\.html\?platform=androidtv/);
  assert.match(java, /setAllowUniversalAccessFromFileURLs\(true\)/);
  assert.match(java, /KEYCODE_DPAD_CENTER/);
  assert.match(java, /KEYCODE_CHANNEL_UP/);
  assert.match(java, /TvProNative/);

  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/assets/www/index.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/assets/www/js/vendor/hls.min.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/assets/www/js/tv-link.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/assets/www/js/vendor/qrcode.js')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/assets/www/fonts/plex-ar-700.woff2')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/res/drawable-xhdpi/tv_banner.png')));
  assert.ok(fs.existsSync(path.join(ROOT, 'android-tv/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png')));
});
