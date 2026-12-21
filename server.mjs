import http from 'node:http';
import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {randomBytes,createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Readable} from 'node:stream';
import {createGunzip,createInflate,createBrotliDecompress} from 'node:zlib';
import {spawn,spawnSync} from 'node:child_process';

const port = Number(process.env.PORT || 3000);
const origin = 'https://tv-pro.app';
const access = process.env.TVPRO_ACCESS_CODE || '';
const configured = access.length >= 24;
const ffmpegProbe = process.env.TVPRO_ENABLE_TRANSCODE === '1' ?
  spawnSync('ffmpeg',['-hide_banner','-encoders'],{encoding:'utf8',timeout:3000,maxBuffer:1024*1024}) : null;
const ffmpeg = !!(ffmpegProbe?.status===0 && /\blibx264\b/.test(ffmpegProbe.stdout||'') && /\baac\b/.test(ffmpegProbe.stdout||''));
const maxRequests = 80, maxTickets = 24000, ttl = 6*60*60*1000;
const ports = new Set(['80','443','8000','8080','8443','25461',...(process.env.TVPRO_SOURCE_PORTS||'').split(',').filter(x=>/^\d{1,5}$/.test(x))]);
const tickets = new Map(), reverse = new Map(), attempts = new Map();
let active=0, conversions=0, cached, pending;
const publicSessions=new Map(), publicTTL=12*60*60*1000;
const publicLimits=new Map();
function rateLimit(key,limit){
  const now=Date.now();let entry=publicLimits.get(key);
  if(!entry||entry.until<=now){entry={count:0,until:now+60000};publicLimits.set(key,entry);}
  if(++entry.count>limit)throw fault(429,'rate_limited');
}
function publicSession(token){
  const session=publicSessions.get(token);
  return session&&session.expires>Date.now()?session:null;
}
const fault = (status,code) => Object.assign(new Error(code),{status,code});
const hash = value => createHash('sha256').update(value).digest();
const isAdmin = value => configured && typeof value==='string' && value.length<=256 && timingSafeEqual(hash(value),hash(access));
const invitationTTL=24*60*60, deviceTTL=30*24*60*60;
const redeemed=new Map(), issuedInvites=new Map();
function signToken(scope,seconds,id=randomBytes(18).toString('base64url')){
  const payload=scope+'.'+(Math.floor(Date.now()/1000)+seconds)+'.'+id;
  return payload+'.'+createHmac('sha256',access).update('tvpro-v1:'+payload).digest('base64url');
}
function tokenInfo(value,scope){
  if(!configured||typeof value!=='string'||value.length>256)return null;
  const m=value.match(/^(invite|device)\.(\d{10,11})\.([A-Za-z0-9_-]{24})\.([A-Za-z0-9_-]{43})$/);
  if(!m||m[1]!==scope||Number(m[2])<=Math.floor(Date.now()/1000))return null;
  const sig=createHmac('sha256',access).update('tvpro-v1:'+m.slice(1,4).join('.')).digest('base64url');
  return timingSafeEqual(hash(sig),hash(m[4]))?{id:m[3],exp:Number(m[2])}:null;
}
const authorized=value=>isAdmin(value)||!!tokenInfo(value,'device');

export function publicIPv4(ip) {
  if(isIP(ip)!==4)return false;
  const [a,b,c] = ip.split('.').map(Number);
  return !(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||
    a===192&&(b===168||b===0||b===2||b===88&&c===99)||a===100&&b>=64&&b<=127||
    a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export function sourceUrl(value,base) {
  if(typeof value!=='string'||value.length>8192)throw fault(400,'invalid_source');
  let u;try{u=new URL(value,base);}catch{throw fault(400,'invalid_source');}
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!ports.has(u.port||(u.protocol==='https:'?'443':'80'))||
    u.hostname.endsWith('.')||!u.hostname.includes('.')||u.hostname.endsWith('.local')||
    u.hostname==='tv-pro.app'||u.hostname.endsWith('.tv-pro.app')||u.hostname==='tvpro.go.altare.global'||
    (isIP(u.hostname)&&!publicIPv4(u.hostname)))throw fault(400,'source_not_allowed');
  u.hash='';
  return u;
}
async function pinned(u) {
  const result=await lookup(u.hostname,{all:true,family:4});
  if(!result.length||result.some(x=>!publicIPv4(x.address)))throw fault(400,'source_not_allowed');
  return result[0].address;
}
async function upstream(u,method,range,signal,hops=0,catalog=false) {
  if(signal.aborted)throw fault(499,'cancelled');
  if(hops>4)throw fault(502,'too_many_redirects');
  const ip=await pinned(u);
  const r=await new Promise((resolve,reject)=>{
    const transport=u.protocol==='https:'?https:http;
    const req=transport.request(u,{method,signal,agent:false,family:4,
      lookup:(_h,opts,cb)=>opts.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),
      headers:{accept:'*/*','accept-encoding':catalog?'gzip, deflate, br':'identity',...(catalog?{'user-agent':'TVPro/1.4'}:{}),...(range?{range}:{})}},resolve);
    req.setTimeout(catalog?45000:18000,()=>req.destroy(fault(504,'upstream_timeout')));
    req.once('error',reject);req.end();
  });
  if([301,302,303,307,308].includes(r.statusCode)){
    const loc=r.headers.location;r.destroy();
    if(!loc)throw fault(502,'invalid_redirect');
    return upstream(sourceUrl(loc,u),method,range,signal,hops+1,catalog);
  }
  return {r,u};
}
function sweep(){
  const now=Date.now(); for(const [id,t] of tickets)if(t.expires<=now){tickets.delete(id);if(reverse.get(t.key)===id)reverse.delete(t.key);}
  for(const [id,a] of attempts)if(a.until<=now)attempts.delete(id);
  for(const [id,exp] of redeemed)if(exp*1000<=now)redeemed.delete(id);
  for(const [id,exp] of issuedInvites)if(exp*1000<=now)issuedInvites.delete(id);
  for(const [id,v] of publicSessions)if(v.expires<=now)publicSessions.delete(id);
  for(const [id,v] of publicLimits)if(v.until<=now)publicLimits.delete(id);
}
setInterval(sweep,60000).unref();
function issue(u,kind='auto',session=randomBytes(12).toString('hex'),expires=Date.now()+ttl){
  const key=session+'\0'+kind+'\0'+u.href;
  let id=reverse.get(key);if(id&&tickets.get(id)?.expires>Date.now())return id;
  if(tickets.size>=maxTickets){sweep();if(tickets.size>=maxTickets)throw fault(429,'ticket_limit');}
  id=randomBytes(24).toString('base64url');
  tickets.set(id,{url:u.href,kind,session,expires,key});reverse.set(key,id);return id;
}
const ticketPath=id=>'/stream/'+id;
export function rewriteHls(text,base,make){
  if(!/^\uFEFF?#EXTM3U\b/.test(text))throw fault(502,'invalid_manifest');
  if(/#EXT-X-(?:DEFINE|CONTENT-STEERING)\b/i.test(text))throw fault(415,'unsupported_manifest');
  const uri=s=>make(sourceUrl(s,base));
  return text.split(/\r?\n/).map(line=>{
    if(!line.trim())return line;
    if(line.startsWith('#'))return line.replace(/\bURI="([^"]+)"/g,(_m,s)=>'URI="'+uri(s)+'"');
    return uri(line.trim());
  }).join('\n');
}
async function readBody(stream,limit){
  const chunks=[];let bytes=0;
  for await(const chunk of stream){bytes+=chunk.length;if(bytes>limit)throw fault(413,'body_too_large');chunks.push(chunk);}
  return Buffer.concat(chunks);
}
async function mediaHealth(){
  if(cached&&Date.now()-cached.at<30000)return cached.value;
  if(pending)return pending;
  pending=(async()=>{let value='unavailable';try{const r=await fetch('https://media.tv-pro.app/health',{signal:AbortSignal.timeout(3500),redirect:'error'});if(r.ok&&(await r.json()).status==='online')value='online';}catch{}cached={at:Date.now(),value};return value;})().finally(()=>{pending=null;});
  return pending;
}
const concurrent=new Map();
function take(t){
  const n=concurrent.get(t.session)||0;
  if(active>=maxRequests||n>=12)throw fault(429,'busy');
  active++;concurrent.set(t.session,n+1);
  return ()=>{active--;const left=(concurrent.get(t.session)||1)-1;if(left)concurrent.set(t.session,left);else concurrent.delete(t.session);};
}
const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
  res.setHeader('Vary','Origin');
  if(req.headers.origin===origin)res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Expose-Headers','Content-Length, Content-Range, Accept-Ranges, Content-Type');
  const json=(status,data)=>{if(res.headersSent){res.destroy();return;}res.writeHead(status,{'Content-Type':'application/json'});res.end(req.method==='HEAD'?undefined:JSON.stringify(data));};
  const ctl=new AbortController();res.on('close',()=>ctl.abort());
  let release, upstreamResponse, child, convert=false, catalogTimer;
  try {
    const url=new URL(req.url,'http://localhost');
    if(req.method==='OPTIONS'){
      if(req.headers.origin!==origin)return json(403,{error:'origin_not_allowed'});
      res.writeHead(204,{'Access-Control-Allow-Methods':'GET, HEAD, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization, Range','Access-Control-Max-Age':'600'});return res.end();
    }
    if(['GET','HEAD'].includes(req.method)&&['/','/health','/status'].includes(url.pathname)){
      const info={status:'ok',service:'tvpro',version:'1.4',revision:'import21',publicAccess:true,invites:configured,gatewayConfigured:true,transcode:ffmpeg};
      if(url.pathname==='/status')info.media=await mediaHealth();
      return json(200,info);
    }
    if(req.method==='POST'&&url.pathname==='/session'){
      if(req.headers.origin!==origin)return json(403,{error:'origin_not_allowed'});
      rateLimit('new-sessions',60);sweep();
      if(publicSessions.size>=1000)return json(429,{error:'session_limit'});
      const token='public.'+randomBytes(24).toString('base64url');
      publicSessions.set(token,{id:token,expires:Date.now()+publicTTL});
      return json(200,{token,expiresIn:publicTTL/1000});
    }
    if(req.method==='POST'&&['/ticket','/access','/invite','/redeem'].includes(url.pathname)){
      if(req.headers.origin!==origin)return json(403,{error:'origin_not_allowed'});
      if(!configured&&url.pathname!=='/ticket')return json(503,{error:'gateway_not_configured'});
      // Bound guesses globally; the secret must be a randomly generated high-entropy code.
      const key='global';let a=attempts.get(key);if(!a||a.until<Date.now()){a={count:0,until:Date.now()+60000};attempts.set(key,a);}
      const bearer=(req.headers.authorization||'').replace(/^Bearer /,'');
      const viewer=url.pathname==='/ticket'?publicSession(bearer):null;
      const permitted=viewer|| (url.pathname==='/redeem'?!!tokenInfo(bearer,'invite'):url.pathname==='/invite'?isAdmin(bearer):authorized(bearer));
      if(!permitted){if(++a.count>40)return json(429,{error:'rate_limited'});return json(401,{error:'access_required'});}
      if(url.pathname==='/access')return json(200,{status:'ok',transcode:ffmpeg,admin:isAdmin(bearer)});
      if(url.pathname==='/invite'){
        sweep();if(issuedInvites.size>=20)return json(429,{error:'invite_limit'});
        const invitation=signToken('invite',invitationTTL), info=tokenInfo(invitation,'invite');
        issuedInvites.set(info.id,info.exp);
        return json(200,{invitation,expiresIn:invitationTTL});
      }
      if(url.pathname==='/redeem'){
        const info=tokenInfo(bearer,'invite');
        // Only one successful redemption per live server; restart clears redemption bookkeeping.
        sweep();if(redeemed.has(info.id))return json(409,{error:'invite_used'});
        if(redeemed.size>=2000)return json(429,{error:'invite_limit'});
        redeemed.set(info.id,info.exp);
        return json(200,{token:signToken('device',deviceTTL),expiresIn:deviceTTL});
      }
      if(viewer){rateLimit('public-tickets',900);rateLimit('t:'+viewer.id,180);}
      let body;try{body=JSON.parse((await readBody(req,12288)).toString());}catch{return json(400,{error:'invalid_request'});}
      const u=sourceUrl(body.url);
      await pinned(u);
      const kind=body.kind==='hls'?'hls':body.kind==='transcode-live-hd'?'transcode-live-hd':body.kind==='transcode-live'?'transcode-live':body.kind==='transcode'?'transcode':body.kind==='catalog'?'catalog':'auto';
      if(kind.startsWith('transcode')&&!ffmpeg)return json(503,{error:'transcode_unavailable'});
      const expires=viewer?Math.min(Date.now()+ttl,viewer.expires):Date.now()+ttl;
      return json(200,{path:ticketPath(issue(u,kind,viewer?.id,expires)),expiresIn:Math.floor((expires-Date.now())/1000)});
    }
    if(!['GET','HEAD'].includes(req.method))return json(405,{error:'method_not_allowed'});
    const match=url.pathname.match(/^\/stream\/([A-Za-z0-9_-]{32})$/);
    if(!match)return json(url.pathname==='/proxy'?401:404,{error:url.pathname==='/proxy'?'ticket_required':'not_found'});
    if(req.headers.origin&&req.headers.origin!==origin)return json(403,{error:'origin_not_allowed'});
    const t=tickets.get(match[1]);if(!t||t.expires<=Date.now())return json(404,{error:'ticket_expired'});
    const isPublic=t.session.startsWith('public.');
    if(isPublic){rateLimit('public-streams',1800);rateLimit('s:'+t.session,240);}
    release=take(t);
    if(t.kind==='catalog')catalogTimer=setTimeout(()=>ctl.abort(),120000);
    const range=req.headers.range;
    if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))return json(416,{error:'invalid_range'});
    const {r,u}=await upstream(sourceUrl(t.url),req.method,t.kind.startsWith('transcode')?undefined:range,ctl.signal,0,t.kind==='catalog');upstreamResponse=r;
    if(r.statusCode<200||r.statusCode>=300){r.destroy();return json(r.statusCode>=400&&r.statusCode<=599?r.statusCode:502,{error:'upstream_http',status:r.statusCode});}
    const type=String(r.headers['content-type']||'application/octet-stream').toLowerCase();
    if(/text\/html|application\/(?:javascript|xhtml)|image\/svg/.test(type)){r.destroy();return json(415,{error:'not_media'});}
    if(isPublic&&t.kind!=='catalog'&&!/^(?:video\/|audio\/|image\/(?!svg)|application\/(?:octet-stream|mp4|mpeg|[^;]*mpegurl)|binary\/octet-stream)/i.test(type)&&t.kind!=='hls'&&!/\.m3u8$/i.test(u.pathname)){r.destroy();return json(415,{error:'not_media'});}
    if(t.kind!=='catalog'&&r.headers['content-encoding']&&r.headers['content-encoding']!=='identity'){r.destroy();return json(502,{error:'unsupported_encoding'});}
    if(t.kind.startsWith('transcode')){
      if(conversions>=1){r.destroy();return json(429,{error:'transcode_busy'});}
      if(req.method==='HEAD'){r.destroy();return res.writeHead(200,{'Content-Type':'video/mp2t'}).end();}
      if(/mpegurl|m3u8/i.test(type+u.pathname)){r.destroy();return json(415,{error:'transcode_manifest_unsupported'});}
      conversions++;convert=true;
      // Only bytes from the checked HTTP response reach FFmpeg; no upstream URL, file or network protocol access.
      const liveConvert=t.kind.startsWith('transcode-live'), hd=t.kind==='transcode-live-hd';
      const scale=liveConvert
        ? (hd?'scale=w=min(1920\\,iw):h=min(1080\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2':'scale=w=min(1280\\,iw):h=min(720\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2')
        : 'scale=w=min(1920\\,iw):h=-2';
      child=spawn('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','pipe','-i','pipe:0',
        '-map','0:v:0','-map','0:a:0?','-vf',scale,'-c:v','libx264','-preset','ultrafast','-threads','2',
        ...(liveConvert?['-fpsmax',hd?'50':'30','-tune','zerolatency','-g',hd?'100':'60','-crf',hd?'19':'21','-maxrate',hd?'7000k':'3500k','-bufsize',hd?'7000k':'3500k']:[]),
        '-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-f','mpegts','pipe:1'],{stdio:['pipe','pipe','ignore']});
      child.on('error',()=>res.destroy());child.on('exit',()=>{if(!res.writableEnded)res.end();});
      ctl.signal.addEventListener('abort',()=>child.kill('SIGKILL'),{once:true});
      res.writeHead(200,{'Content-Type':'video/mp2t'});
      child.stdin.on('error',()=>{});r.pipe(child.stdin);await pipeline(child.stdout,res);return;
    }
    if(t.kind==='catalog'&&req.method==='GET'){
      const limit=64*1024*1024,len=Number(r.headers['content-length']);
      const encoding=String(r.headers['content-encoding']||'identity').toLowerCase().trim();
      if(len>limit){r.destroy();return json(413,{error:'body_too_large'});}
      const decoder=encoding==='gzip'||encoding==='x-gzip'?createGunzip():encoding==='deflate'?createInflate():encoding==='br'?createBrotliDecompress():null;
      if(encoding!=='identity'&&!decoder){r.destroy();return json(502,{error:'unsupported_encoding'});}
      const decoded=decoder||r;
      const decodeJob=decoder?pipeline(r,decoder).catch(err=>{decoder.destroy(err);}):null;
      const original=sourceUrl(t.url);
      const isXtream=[original,u].some(v=>/\/player_api\.php$/i.test(v.pathname)&&v.searchParams.has('username')&&v.searchParams.has('password'));
      const signature=buffer=>{const start=buffer.toString('utf8').replace(/^\uFEFF/,'').trimStart();return /^#EXT(?:M3U|INF)\b/i.test(start)?'m3u':isXtream&&/^[{\[]/.test(start)?'json':null;};
      let bytes=0,prefix=Buffer.alloc(0),format=null;
      const iterator=decoded[Symbol.asyncIterator]();
      const stop=()=>decoded.destroy();ctl.signal.addEventListener('abort',stop,{once:true});
      try{
        // Inspect the decoded prefix before committing HTTP 200. Return a useful JSON error instead of a broken connection.
        while(prefix.length<8192&&!format){
          const next=await iterator.next();if(next.done)break;
          bytes+=next.value.length;if(bytes>limit)throw fault(413,'body_too_large');
          prefix=Buffer.concat([prefix,next.value]);format=signature(prefix);
        }
        if(!format)return json(415,{error:'not_catalog'});
        res.writeHead(200,{'Content-Type':format==='json'?'application/json; charset=utf-8':'application/x-mpegURL; charset=utf-8',
          ...(encoding==='identity'&&Number.isFinite(len)&&len>=0?{'Content-Length':len}:{})});
        await pipeline(Readable.from((async function*(){
          yield prefix;
          for(;;){const next=await iterator.next();if(next.done)break;bytes+=next.value.length;if(bytes>limit)throw fault(413,'body_too_large');yield next.value;}
        })()),res);
      }finally{
        ctl.signal.removeEventListener('abort',stop);decoded.destroy();r.destroy();
        await decodeJob;
      }
      return;
    }
    const manifest=t.kind==='hls'||/mpegurl/.test(type)||/\.m3u8$/i.test(u.pathname);
    if(manifest&&req.method==='GET'){
      const text=(await readBody(r,24*1024*1024)).toString('utf8');
      if(/(?:^|\n)#EXT-X-/i.test(text)){
        const result=rewriteHls(text,u,v=>ticketPath(issue(v,'auto',t.session,t.expires)));
        res.writeHead(200,{'Content-Type':'application/vnd.apple.mpegurl'});return res.end(result);
      }
      // An ordinary M3U catalogue must keep its provider URLs for the local parser.
      if(!/^\uFEFF?#EXTM3U\b/.test(text))return json(502,{error:'invalid_manifest'});
      res.writeHead(200,{'Content-Type':'application/x-mpegURL'});return res.end(text);
    }
    const headers={'Content-Type':type};
    for(const name of ['content-length','content-range','accept-ranges'])if(r.headers[name])headers[name]=r.headers[name];
    res.writeHead(r.statusCode,headers);
    if(req.method==='HEAD'){r.destroy();return res.end();}
    await pipeline(r,res);
  }catch(e){if(!res.destroyed)json(e.status||502,{error:e.code&&e.status?e.code:'upstream_unavailable'});}
  finally{clearTimeout(catalogTimer);upstreamResponse?.destroy();if(child&&!child.killed)child.kill('SIGKILL');if(convert)conversions--;release?.();}
});
server.requestTimeout=15000;server.headersTimeout=10000;
if(process.env.TVPRO_TEST!=='1')server.listen(port,'0.0.0.0',()=>console.log('TV Pro 1.4 listening on port '+port));
