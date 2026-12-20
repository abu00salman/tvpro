import {test} from 'node:test';
import assert from 'node:assert/strict';
process.env.TVPRO_TEST='1';
const {publicIPv4,sourceUrl,rewriteHls}=await import('../server.mjs');
test('rejects non-public IP addresses and non-HTTP protocols',()=>{
 for(const ip of ['127.0.0.1','192.168.1.1','10.0.0.1','169.254.169.254','100.64.0.1','172.16.0.1','224.0.0.1','::1','198.18.0.1'])assert.equal(publicIPv4(ip),false);
 assert.equal(publicIPv4('8.8.8.8'),true);
 for(const url of ['file:///etc/passwd','http://localhost','http://127.1','http://0x7f000001','http://169.254.169.254','http://api.tv-pro.app','http://example.com:22','https://[::1]','https://user:pass@example.com'])assert.throws(()=>sourceUrl(url));
});
test('rewrites HLS keys and segments relative to the final source, blocks internal hosts',()=>{
 const base=sourceUrl('https://example.com/a/index.m3u8');
 assert.equal(rewriteHls('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXTINF:2,\nsegment.ts',base,u=>'/stream/'+u.pathname.split('/').at(-1)),'#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="/stream/key"\n#EXTINF:2,\n/stream/segment.ts');
 assert.throws(()=>rewriteHls('#EXTM3U\nhttp://127.0.0.1/x',base,u=>u.href));
});
test('playback routes keep direct HTTPS first and HTTP uses the gateway only',async()=>{
 await import('../js/stream-engine.js');
 const {buildCandidates}=globalThis.TvproStream;
 const base='https://tv-pro.app/live.html',proxy='https://api.tv-pro.app/stream/test';
 assert.deepEqual(buildCandidates('https://example.com/live.m3u8',true,[proxy],base),[{url:'https://example.com/live.m3u8',kind:'hls'},{url:proxy,kind:'hls'}]);
 assert.deepEqual(buildCandidates('http://example.com/live.ts',true,[proxy],base),[{url:proxy,kind:'mpegts'}]);
});
