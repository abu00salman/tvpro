const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const script=fs.readFileSync(require('node:path').join(__dirname,'../apple/Sources/Resources/NativeEnhancements.js'),'utf8');
function setup({recognized=true, failure=null, origin='https://tv-pro.app'}={}) {
 const calls=[]; const source={server:'https://example.test',username:'user',password:'secret'};
 const api={xtreamFromM3U:()=>recognized?source:null,fetchXtreamLibrary:async()=>{calls.push('xtream');if(failure)throw Error(failure);return {channels:[1],movies:[2],series:[3]};},importM3UUrl:async()=>{calls.push('m3u');return {type:'m3u-url'};}};
 const window={TvproPlaylistImport:api};
 const document={addEventListener(){},querySelectorAll(){return[]},documentElement:{}};
 vm.runInNewContext(script,{window,document,location:{origin},MutationObserver:class {observe(){}}});
 return {api,calls};
}
test('Xtream-compatible M3U imports structured catalogue first',async()=>{const {api,calls}=setup();const r=await api.importM3UUrl('fixture');assert.equal(r.type,'xtream');assert.deepEqual(calls,['xtream']);});
test('ordinary M3U uses original importer',async()=>{const {api,calls}=setup({recognized:false});assert.equal((await api.importM3UUrl('fixture')).type,'m3u-url');assert.deepEqual(calls,['m3u']);});
test('fallback only for non-auth errors',async()=>{const {api,calls}=setup({failure:'empty'});await api.importM3UUrl('fixture');assert.deepEqual(calls,['xtream','m3u']);const denied=setup({failure:'provider-http-403'});await assert.rejects(denied.api.importM3UUrl('fixture'),/403/);assert.deepEqual(denied.calls,['xtream']);});
test('different origin remains untouched',async()=>{const {api,calls}=setup({origin:'https://other.test'});await api.importM3UUrl('fixture');assert.deepEqual(calls,['m3u']);});
