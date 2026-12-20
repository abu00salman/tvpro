import http from 'node:http';

const port = Number(process.env.PORT || 3000);
const origin = 'https://tv-pro.app';
let cached, pending;
async function mediaHealth() {
  if (cached && Date.now()-cached.at < 30000) return cached.value;
  if (pending) return pending;
  pending = (async () => {
    let value = 'unavailable';
    try {
      const r = await fetch('https://media.tv-pro.app/health', {signal:AbortSignal.timeout(4000),redirect:'error'});
      if (r.ok) { const data = await r.json(); if(data.status === 'online') value = 'online'; }
    } catch {}
    cached = {at:Date.now(),value};
    return value;
  })().finally(()=>{pending=null;});
  return pending;
}
const server = http.createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.headers.origin===origin) res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Vary','Origin');
  const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(req.method==='HEAD'?undefined:JSON.stringify(data));};
  try {
    const url = new URL(req.url,'http://localhost');
    if(!['GET','HEAD'].includes(req.method)) return json(405,{error:'method_not_allowed'});
    if(url.pathname==='/' || url.pathname==='/health') return json(200,{status:'ok',service:'tvpro',version:'1.3',gatewayConfigured:false});
    if(url.pathname==='/status') return json(200,{status:'ok',service:'tvpro',version:'1.3',media:await mediaHealth(),gatewayConfigured:false});
    if(url.pathname==='/proxy') return json(503,{error:'gateway_not_configured'});
    return json(404,{error:'not_found'});
  } catch { return json(500,{error:'internal_error'}); }
});
server.listen(port,'0.0.0.0',()=>console.log('TV Pro listening on port '+port));
