const {test}=require('node:test'),assert=require('node:assert/strict'),{parse,xtream}=require('../tv/catalog');
test('M3U classifications and quoted comma',()=>{
  const x=parse('#EXTM3U\n#EXTINF:-1 group-title="News, Local",News\n/live/1.ts\n#EXTINF:-1,Movie\n/movie/2.mkv\n#EXTINF:-1,Show S01E02\n/series/3.mp4','https://example.org/list');
  assert.deepEqual(x.map(i=>[i.kind,i.group]),[['live','News, Local'],['movie',''],['series','']]);
  assert.equal(x[0].url,'https://example.org/live/1.ts');
});
test('reject invalid or HLS manifest',()=>{
  assert.throws(()=>parse('<html>bad','https://example.org'));
  assert.throws(()=>parse('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\n1.ts','https://example.org'));
});
test('Xtream encodes credentials',()=>{
  const u=new URL(xtream('https://example.org:8080','a&b','c+d'));
  assert.equal(u.searchParams.get('username'),'a&b');assert.equal(u.searchParams.get('password'),'c+d');
});

test('TV artwork accepts secure provider logos and rejects unsafe schemes',()=>{
  const list=parse('#EXTM3U\n#EXTINF:-1 tvg-logo="https://example.org/logo.png",Channel\n/live/1.ts\n#EXTINF:-1 tvg-logo="javascript:alert(1)",Bad logo\n/live/2.ts','https://example.org/list');
  assert.equal(list[0].logo,'https://example.org/logo.png');
  assert.equal(list[1].logo,'');
});
