const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const root=process.cwd();
const timers=new Map();let id=0;
const fakeDoc=new EventTarget();fakeDoc.hidden=false;
const env={console,URL,document:fakeDoc,location:{href:'https://tv-pro.app/index.html'},setTimeout:(f,ms)=>{timers.set(++id,{f,ms});return id},clearTimeout:i=>timers.delete(i)};
env.window=env;
vm.createContext(env);vm.runInContext(fs.readFileSync(root+'/js/stream-engine.js','utf8'),env);
vm.runInContext(fs.readFileSync(root+'/js/xtream.js','utf8'),env);
const S=env.TvproStream;
assert.equal(S.classify('https://x.test/a.mp4?token=1',false),'native');
assert.equal(S.classify('http://x.test/v.MKV',false),'native');
assert.equal(S.classify('https://x.test/a.ts?x=1',true),'mpegts');
assert.equal(S.classify('https://x.test/a.m3u8?x=1',true),'hls');
assert.equal(S.classify('https://x.test/live/user/123',true),'mpegts');
assert.equal(S.classify('https://x.test/movie/user/123',false),'native');
const urls=['https://proxy.test/a','https://proxy2.test/a'];
assert.equal(S.buildCandidates('https://x.test/demo.mp4',false,urls,env.location.href)[0].url,'https://x.test/demo.mp4');
assert.equal(S.buildCandidates('http://x.test/live.ts',true,urls,env.location.href)[0].url,urls[0]);
assert.equal(S.buildCandidates('https://tv-pro.app/tests/playback-sample.mp4',false,urls,env.location.href).length,1);
assert.equal(S.buildCandidates('javascript:foo',false,urls,env.location.href).length,0);
class Video extends EventTarget{
 constructor(){super();this.readyState=0;this.paused=true;this.duration=120;this.currentTime=0;this.error=null;this.src='';}
 play(){this.paused=false;return Promise.resolve()}
 pause(){this.paused=true;this.dispatchEvent(new Event('pause'))}
 load(){this.readyState=0;this.currentTime=0}
 removeAttribute(){this.src=''}
 canPlayType(){return ''}
 fire(name){this.dispatchEvent(new Event(name))}
}
let tsCalls=0;
env.mpegts={isSupported:()=>true,Events:{ERROR:'error'},createPlayer:()=>{tsCalls++;return{on(){},attachMediaElement(){},load(){},destroy(){}}}};
const video=new Video(),states=[];
const player=S.create({video,raw:'https://x.test/movie.mp4',routes:urls,live:false,resume:23,onState:s=>states.push(s)});
player.start();assert.equal(tsCalls,0);assert.equal(video.src,'https://x.test/movie.mp4');
video.readyState=2;video.fire('loadedmetadata');assert.equal(video.currentTime,23);
video.fire('playing');assert.equal(player.getState(),'playing');
video.currentTime=38;video.error={code:2};video.fire('error');assert.equal(player.getState(),'reconnecting');
const retry=[...timers.values()].find(t=>t.ms===350);retry.f();
assert.equal(video.src,urls[0]);assert.equal(tsCalls,0);
video.readyState=2;video.fire('loadedmetadata');assert.equal(video.currentTime,38);
video.fire('playing');player.pause();assert.equal(player.getState(),'paused');
player.destroy();assert.equal(video.src,'');
const v2=new Video();const s2=S.create({video:v2,raw:'http://x.test/live.ts',routes:urls,live:true});
s2.start();assert.equal(tsCalls,1);s2.destroy();
const v3=new Video();const s3=S.create({video:v3,raw:'https://tv-pro.app/tests/missing-sample.mp4',routes:[],live:false});
s3.start();v3.error={code:4};v3.fire('error');assert.equal(s3.getState(),'error');s3.retry();assert.equal(s3.getState(),'loading');s3.destroy();
const obj=env.TvproXtream.normalizeSeasons({episodes:{'2':[{id:81,episode_num:3,container_extension:'mkv'},{id:80,episode_num:2}],1:{a:{stream_id:'10',episode_num:1}}}});
assert.equal(obj.length,2);assert.equal(obj[0].episodes[0].id,'10');assert.equal(obj[1].episodes[0].id,'80');assert.equal(obj[1].episodes[1].xt.ext,'mkv');
const flat=env.TvproXtream.normalizeSeasons({episodes:[{id:'1',season:4,episode_num:2},{id:2,season:4,episode_num:1}]});
assert.equal(flat.length,1);assert.equal(flat[0].number,4);assert.equal(flat[0].episodes[0].id,'2');
console.log('PASS: native VOD, MPEG-TS live, HLS classification, direct/gateway order, retry, resume, pause, cleanup and series formats');
