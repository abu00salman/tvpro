#!/usr/bin/env python3
"""Drives the debug APK on a running emulator with a local fake provider, and fails on a crash."""
import functools, http.server, os, re, subprocess, sys, threading, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'dist')
os.makedirs(OUT, exist_ok=True)
PKG = 'app.tvpro.player'
seen = []

def adb(*a, **k): return subprocess.run(['adb', *a], capture_output=True, timeout=90, **k).stdout
def nodes():
    adb('shell', 'uiautomator', 'dump', '/sdcard/u.xml')
    return re.findall(r'text="([^"]*)"[^>]*?class="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', adb('shell', 'cat', '/sdcard/u.xml').decode('utf8', 'ignore'))
def find(text, wait=25):
    end = time.time() + wait
    while time.time() < end:
        for t, _, a, b, c, d in nodes():
            if t.lower() == text.lower(): return (int(a) + int(c)) // 2, (int(b) + int(d)) // 2
        time.sleep(1)
    shot('failure'); sys.exit(f'Not on screen: {text!r}; saw {[n[0] for n in nodes() if n[0]]}')
def tap(text): x, y = find(text); adb('shell', 'input', 'tap', str(x), str(y)); time.sleep(1)
def shot(name): open(f'{OUT}/{name}.png', 'wb').write(adb('exec-out', 'screencap', '-p'))
def back(): adb('shell', 'input', 'keyevent', '4'); time.sleep(2)
def start(): adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1'); time.sleep(4)

rows = ['#EXTM3U']
def add(name, group, path): rows.extend([f'#EXTINF:-1 tvg-logo="http://10.0.2.2:8099/logo.png" group-title="{group}",{name}', f'http://10.0.2.2:8099{path}'])
for i in range(1, 13): add(f'Channel {i}', 'News' if i % 2 else 'Sport', f'/live/u/p/{i}.ts')
for i in range(1, 9): add(f'Film {i} [HD]', 'Films', f'/movie/u/p/{i}.mp4'); add(f'Film {i} [4K]', 'Films', f'/movie/u/p/{i}k.mp4')
for e in range(1, 5): add(f'Show S01E0{e}', 'Shows', f'/series/u/p/{e}.mp4')

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        seen.append(self.path)
        if self.path.startswith('/get.php'):
            ok = 'username=u&password=secret' in self.path
            self.send_response(200 if ok else 401); self.end_headers()
            if ok: self.wfile.write('\n'.join(rows).encode())
        elif self.path == '/logo.png':
            self.send_response(200); self.send_header('Content-Type', 'image/png'); self.end_headers()
            self.wfile.write(open(os.path.join(os.path.dirname(ROOT), 'icons', 'icon-192.png'), 'rb').read())
        else: self.send_response(403); self.end_headers()

srv = http.server.ThreadingHTTPServer(('0.0.0.0', 8099), Provider)
threading.Thread(target=srv.serve_forever, daemon=True).start()

adb('install', '-r', f'{ROOT}/android/app/build/outputs/apk/debug/app-debug.apk')
adb('logcat', '-c')
adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
start(); find('Try the demo'); shot('1-welcome')
tap('Try the demo'); find('Big Buck Bunny'); shot('2-demo')
tap('Big Buck Bunny'); time.sleep(14); shot('3-demo-playing')
back(); find('Big Buck Bunny')

tap('Manage source'); tap('Add source')
def fill(password):
    for hint, value in (('M3U link or Xtream server address', '10.0.2.2:8099'), ('Username (Xtream only)', 'u'), ('Password (Xtream only)', password)):
        tap(hint); adb('shell', 'input', 'text', value); time.sleep(1)
fill('wrong'); shot('4-add'); tap('Import')
find('The provider refused the login. Check the username and password.'); shot('5-refused')
tap('Manage source'); tap('Add source'); fill('secret'); tap('Import')
find('Channel 1'); time.sleep(2); shot('6-live')
tap('Movies'); find('Film 1 [HD]'); time.sleep(1); shot('7-movies')
assert not any('4K' in n[0] for n in nodes()), 'quality copies are listed as separate cards'
tap('Film 1 [HD]'); find('Film 1 [4K]'); shot('7b-versions'); back(); find('Film 1 [HD]')
tap('Series'); tap('Show'); find('Show S01E01'); shot('8-episodes'); back(); find('Show')
tap('Live'); tap('Channel 1')
find('The provider refused this stream. The subscription may be in use on another device.'); shot('9-stream-refused')
tries = seen.count('/live/u/p/1.ts'); assert tries == 1, f'a refused stream was requested {tries} times'
back()

adb('shell', 'am', 'force-stop', PKG); requests = len([s for s in seen if s.startswith('/get.php')])
start(); find('Channel 1')
assert requests == len([s for s in seen if s.startswith('/get.php')]), 'the saved playlist was downloaded again'
leak = adb('shell', 'run-as', PKG, 'grep', '-rl', 'secret', '.').decode() + adb('shell', 'run-as', PKG, 'grep', '-rl', '/live/u/p/', '.').decode()
assert not leak.strip(), f'login found unencrypted in: {leak}'

adb('shell', 'cmd', 'locale', 'set-app-locales', PKG, '--locales', 'ar'); start(); find('مباشر'); time.sleep(2); shot('10-arabic')
tap('إدارة المصدر'); tap('حذف المصدر وبياناته'); time.sleep(1); tap('حذف المصدر وبياناته'); find('جرّب العرض'); shot('11-arabic-empty')

log = adb('logcat', '-d').decode('utf8', 'ignore')
open(f'{OUT}/log.txt', 'w').write('\n'.join(l for l in log.splitlines() if 'tvpro' in l.lower() or 'AndroidRuntime' in l or 'ExoPlayer' in l)[-60000:])
if 'FATAL EXCEPTION' in log: sys.exit('The app crashed; see log.txt')
print('All checks passed')
