/* TV Pro — direct HTTPS, then authenticated Altare media gateway. */
(function(global){
  'use strict';
  const API='https://api.tv-pro.app', KEY='tvpro:gatewayAccess';
  // Preserve one existing Cloudflare route until the user activates Altare; never send to Deno.
  function legacy(raw){const u=new URL('https://gateway.tv-pro.app/proxy');u.searchParams.set('url',raw);return u.href;}
  const hasAccess=()=>!!readCode();
  function readCode(){try{return sessionStorage.getItem(KEY)||'';}catch{return '';}}
  function clearAccess(){try{sessionStorage.removeItem(KEY);}catch{}}
  async function post(path,body,code,signal){
    if(!code)throw new Error('gateway-access-required');
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),6000);
    const stop=()=>ctl.abort();if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
    try{
      const r=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+code},
        body:JSON.stringify(body),cache:'no-store',signal:ctl.signal,redirect:'error'});
      if(!r.ok)throw new Error(r.status===401?'gateway-access-required':r.status===503?'gateway-unavailable':'gateway-http-'+r.status);
      return await r.json();
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
  }
  async function activate(code){
    const value=String(code).trim();const result=await post('/access',{},value);
    sessionStorage.setItem(KEY,value);return result;
  }
  async function ticket(raw,kind='auto',signal){
    const src=new URL(raw,location.href);
    if(!/^https?:$/.test(src.protocol))throw new Error('invalid-source');
    const result=await post('/ticket',{url:src.href,kind},readCode(),signal);
    if(!/^\/stream\/[A-Za-z0-9_-]{32}$/.test(result.path))throw new Error('invalid-ticket');
    return API+result.path;
  }
  async function routesFor(raw,kind,signal){
    if(!hasAccess()){try{return [legacy(new URL(raw,location.href).href)];}catch{return [];}}
    try{return [await ticket(raw,kind,signal)];}catch{return [];}
  }
  async function fetchWithFallback(raw,opts={},timeoutMs=15000){
    const src=new URL(raw,location.href), candidates=[];
    if(src.protocol==='https:')candidates.push(src.href);
    if(hasAccess())candidates.push(null);else candidates.push(legacy(src.href));
    let last=new Error('gateway-access-required');
    for(const direct of candidates){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
      try{
        const url=direct||await ticket(src.href,'auto',ctl.signal);
        const r=await fetch(url,{...opts,signal:ctl.signal,cache:'no-store'});
        if(r.ok)return r;
        last=new Error('HTTP '+r.status);
      }catch(e){last=e;}finally{clearTimeout(timer);}
    }
    throw last;
  }
  global.TvproGateway={API,hasAccess,activate,clearAccess,ticket,routesFor,fetchWithFallback};
})(window);
