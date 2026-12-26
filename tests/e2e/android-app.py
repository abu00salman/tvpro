#!/usr/bin/env python3
"""Runs the debug APK on an emulator: adds a playlist through the real form, plays, and presses real keys."""
import http.server, json, os, re, subprocess, sys, threading, time, urllib.request
import websocket

KIND, PKG = sys.argv[1], 'app.tvpro.tv'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'out'); os.makedirs(OUT, exist_ok=True)
VIDEO = open(f'{ROOT}/tests/playback-sample.mp4', 'rb').read()
LOGO = open(f'{ROOT}/icons/icon-192.png', 'rb').read()
rows = ['#EXTM3U']
for i in range(1, 13): rows += [f'#EXTINF:-1 tvg-logo="http://10.0.2.2:8099/logo.png" group-title="{"News" if i % 2 else "Sport"}",Channel {i}', 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8']
for i in range(1, 9): rows += [f'#EXTINF:-1 tvg-logo="http://10.0.2.2:8099/logo.png" group-title="Films",Film {i}', f'http://10.0.2.2:8099/movie/u/p/{i}.mp4']
for i in range(1, 4): rows += [f'#EXTINF:-1 group-title="Shows",Show S01E0{i}', f'http://10.0.2.2:8099/series/u/p/{i}.mp4']

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        body, kind = (VIDEO, 'video/mp4') if self.path.endswith('.mp4') else (LOGO, 'image/png') if self.path == '/logo.png' else ('\n'.join(rows).encode(), 'audio/x-mpegurl')
        m = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
        start, end = (int(m[1]), int(m[2] or len(body) - 1)) if m else (0, len(body) - 1)
        self.send_response(206 if m else 200)
        self.send_header('Content-Type', kind); self.send_header('Accept-Ranges', 'bytes'); self.send_header('Content-Length', str(end - start + 1))
        if m: self.send_header('Content-Range', f'bytes {start}-{end}/{len(body)}')
        self.end_headers()
        try: self.wfile.write(body[start:end + 1])
        except OSError: pass
threading.Thread(target=http.server.ThreadingHTTPServer(('0.0.0.0', 8099), Provider).serve_forever, daemon=True).start()

def adb(*a): return subprocess.run(['adb', *a], capture_output=True, timeout=90).stdout
def key(k): adb('shell', 'input', 'keyevent', str(k)); time.sleep(1.2)
def shot(n): open(f'{OUT}/{KIND}-{n}.png', 'wb').write(adb('exec-out', 'screencap', '-p'))
def pid(): return adb('shell', 'pidof', PKG).decode().strip()
ws, n = None, 0
def connect():
    global ws
    for _ in range(40):
        try:
            adb('forward', 'tcp:9222', f'localabstract:webview_devtools_remote_{pid()}')
            t = json.load(urllib.request.urlopen('http://127.0.0.1:9222/json', timeout=5))
            ws = websocket.create_connection(t[0]['webSocketDebuggerUrl'], suppress_origin=True, timeout=120); return
        except Exception: time.sleep(1.5)
    shot('failure'); sys.exit('The app page never opened')
def js(code):
    global n
    n += 1; ws.send(json.dumps({'id': n, 'method': 'Runtime.evaluate', 'params': {'expression': code, 'awaitPromise': True, 'returnByValue': True, 'userGesture': True}}))
    while True:
        try: r = json.loads(ws.recv())
        except Exception as e:
            shot('failure'); log = adb('logcat', '-d').decode('utf8', 'ignore').splitlines()
            keep = [l for l in log if re.search(r'tvpro|chromium|lowmemory|lmkd|ANR|FATAL|died|crash', l, re.I)][-60:]
            print('foreground:', re.findall(r'topResumedActivity.*', adb('shell', 'dumpsys', 'activity', 'activities').decode())[:1], 'pid', pid())
            print('\n'.join(keep)); sys.exit(f'Failed: the page stopped answering ({type(e).__name__}) at {code[:70]}')
        if r.get('id') == n:
            if 'exceptionDetails' in r['result']: raise RuntimeError(str(r['result']['exceptionDetails'])[:400])
            return r['result']['result'].get('value')
def until(code, what, wait=40):
    end = time.time() + wait
    while time.time() < end:
        if js(code): return
        time.sleep(1)
    shot('failure'); sys.exit('Failed: ' + what)
def nav(v): js(f'TvProTV.navigate("{v}")'); time.sleep(2.5)
def open_app(): adb('shell', 'am', 'start', '-n', f'{PKG}/.MainActivity'); time.sleep(5); connect(); until('!!window.TvProTV && !!TvProTV.getLibrary()', 'the interface did not start')

adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed')
if KIND == 'tv':  # Play services updates itself after the first boot and kills every app that uses it
    for p in ('com.android.vending', 'com.google.android.gms'): adb('shell', 'pm', 'disable-user', '--user', '0', p)
    time.sleep(5)
adb('install', '-r', f'{ROOT}/android-tv/app/build/outputs/apk/debug/app-debug.apk'); adb('logcat', '-c')
open_app(); time.sleep(2); shot('1-first-run')
nav('settings')
js("[...document.querySelectorAll('button')].find(b=>/M3U/.test(b.textContent)&&b.textContent.length<14).click()"); time.sleep(1)
js("document.querySelector('[data-setting-key=\"field:m3uUrl\"]').click()"); time.sleep(1); shot('2-keyboard')
js("(()=>{const i=document.querySelector('#tvKeyboardModal input');i.value='http://10.0.2.2:8099/list.m3u';i.dispatchEvent(new Event('input'))})()")
js("[...document.querySelectorAll('#tvKeyboardModal button')].find(b=>/✓/.test(b.textContent)).click()"); time.sleep(1)
js("[...document.querySelectorAll('button')].find(b=>/حفظ واستيراد|Import & Save/.test(b.textContent)).click()")
until("TvProTV.getLibrary().source==='real'&&TvProTV.getLibrary().channels.length===12", 'the playlist was not imported'); time.sleep(3); shot('3-home')
for v in ('live', 'movies', 'series'): nav(v); shot('4-' + v)
over = js('document.documentElement.scrollWidth-innerWidth'); assert over <= 0, f'the page is {over}px too wide'

playing = "[...document.querySelectorAll('video')].some(v=>v.currentTime>1&&!v.paused&&v.videoWidth>0)"
nav('movies'); js('TvProTV.openItem(TvProTV.getLibrary().movies[0])'); time.sleep(3)
js("[...document.querySelectorAll('#tvDetailOverlay button')].find(b=>/شاهد الآن|Watch|Play/.test(b.textContent)).click()"); until(playing, 'the film did not play'); shot('5-film')
key(4); assert pid(), 'Back closed the app during playback'
until("![...document.querySelectorAll('video')].some(v=>!v.paused&&v.currentTime>0)", 'Back did not stop playback', 15)
key(4); assert js("document.getElementById('tvDetailOverlay').hidden || !document.getElementById('tvDetailOverlay').children.length"), 'Back did not close the film page'
nav('live'); js('TvProTV.openItem(TvProTV.getLibrary().channels[0])'); until(playing, 'the channel did not play'); shot('6-channel'); key(4)

nav('home')
if KIND == 'tv':
    js("TvSpatial.ensureFocus()"); js("window.__was=TvSpatial.getCurrent()"); print('focus:', js("__was&&__was.textContent.trim().slice(0,40)"))
    key(20); key(20); print('after down:', js("TvSpatial.getCurrent()&&TvSpatial.getCurrent().textContent.trim().slice(0,40)"))
    assert js("!!TvSpatial.getCurrent()&&TvSpatial.getCurrent()!==window.__was"), 'the remote does not move the focus'; shot('7-remote')
else:
    adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'); adb('shell', 'settings', 'put', 'system', 'user_rotation', '1'); time.sleep(4); shot('7-landscape')
    assert js('innerWidth>innerHeight'), 'the app does not rotate'; assert js("TvProTV.getLibrary().source==='real'"), 'rotation reloaded the app'
    adb('shell', 'settings', 'put', 'system', 'user_rotation', '0'); time.sleep(3)

ws.close(); adb('shell', 'am', 'force-stop', PKG); open_app()
until("TvProTV.getLibrary().source==='real'", 'the subscription was lost after a restart'); shot('8-restart')
log = adb('logcat', '-d').decode('utf8', 'ignore')
if 'FATAL EXCEPTION' in log and PKG in log.split('FATAL EXCEPTION', 1)[1][:600]: sys.exit('The app crashed')
print('All checks passed on', KIND)
