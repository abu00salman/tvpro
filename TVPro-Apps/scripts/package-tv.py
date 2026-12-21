from pathlib import Path
import shutil, struct, zlib, zipfile, sys
root=Path(__file__).resolve().parent.parent
dist=root/'dist';dist.mkdir(exist_ok=True)
def png(p):
    size=128
    def chunk(t,d):return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    rows=[]
    for y in range(size):
        row=bytearray([0])
        for x in range(size):
            inside=39<=x<=92 and abs(y-64)<=(92-x)*.65
            row.extend((16,40,50) if inside else (98,223,219))
        rows.append(row)
    p.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b''))
for platform in ('samsung','lg'):
    target=root/'build'/platform;target.mkdir(parents=True,exist_ok=True)
    for file in ('index.html','style.css','catalog.js','app.js','config.xml' if platform=='samsung' else 'appinfo.json'):
        shutil.copyfile(root/'tv'/file,target/file)
    png(target/'icon.png')
    if platform=='samsung':
        p=target/'index.html'
        p.write_text(p.read_text().replace('<script src="catalog.js">','<script src="$WEBAPIS/webapis/webapis.js"></script><script src="catalog.js">'))
        with zipfile.ZipFile(dist/'TVPro-Samsung-unsigned.wgt','w',zipfile.ZIP_DEFLATED) as z:
            for f in target.iterdir():z.write(f,f.name)
