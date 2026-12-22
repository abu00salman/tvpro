/* TV Pro — direct HTTPS, then automatic public Altare session. */
(function(global){
  'use strict';
  const API='https://api.tv-pro.app', KEY='tvpro:gatewayAccess', DEVICE='tvpro:gatewayDevice';
  const PUBLIC='tvpro:publicSession';
  let viewer=null, sessionJob=null;
  const hasAccess=()=>true; // No manual activation is required.
  function savedViewer(){try{return JSON.parse(sessionStorage.getItem(PUBLIC)||'null');}catch{return null;}}
  function dropViewer(){viewer=null;try{sessionStorage.removeItem(PUBLIC);}catch{}}
  async function ensureViewer(){
    viewer=viewer||savedViewer();
    if(viewer?.expires>Date.now()+60000)return viewer.token;
    if(!sessionJob)sessionJob=(async()=>{
      const r=await post('/session',{},null);
      if(!/^public\.[A-Za-z0-9_-]{32}$/.test(r.token))throw new Error('gateway-unavailable');
      viewer={token:r.token,expires:Date.now()+r.expiresIn*1000};
      try{sessionStorage.setItem(PUBLIC,JSON.stringify(viewer));}catch{}
      return viewer.token;
    })().finally(()=>{sessionJob=null;});
    return sessionJob;
  }
  function readCode(){try{const code=sessionStorage.getItem(KEY);if(code)return code;}catch{}try{const token=localStorage.getItem(DEVICE)||'';if(Number(token.split('.')[1])*1000>Date.now())return token;localStorage.removeItem(DEVICE);}catch{}return '';}
  function clearAccess(){try{sessionStorage.removeItem(KEY);}catch{}try{localStorage.removeItem(DEVICE);}catch{}}
  async function post(path,body,code,signal){
    if(!code&&path!=='/session')throw new Error('gateway-access-required');
    const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
    const stop=()=>ctl.abort();if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});
    try{
      const r=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json',...(code?{'Authorization':'Bearer '+code}:{})},
        body:JSON.stringify(body),cache:'no-store',signal:ctl.signal,redirect:'error'});
      if(!r.ok){let detail;try{detail=(await r.json()).error;}catch{}throw new Error(detail==='source_not_allowed'?'source-not-allowed':r.status===401?'gateway-access-required':r.status===503?'gateway-unavailable':r.status===409?'invite-used':'gateway-http-'+r.status);}
      return await r.json();
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',stop);}
  }
  async function activate(code){
    const value=String(code).trim();const result=await post('/access',{},value);
    sessionStorage.setItem(KEY,value);return result;
  }
  async function accessInfo(){return post('/access',{},readCode());}
  async function createInvite(){
    const result=await post('/invite',{},readCode());
    if(!/^invite\.[A-Za-z0-9_.-]+$/.test(result.invitation))throw new Error('bad-invite');
    return new URL('/activate.html#'+result.invitation,location.origin).href;
  }
  async function redeemInvite(invitation){
    const result=await post('/redeem',{},invitation);
    if(!/^device\.[A-Za-z0-9_.-]+$/.test(result.token))throw new Error('bad-invite');
    clearAccess();
    try{localStorage.setItem(DEVICE,result.token);}catch{sessionStorage.setItem(KEY,result.token);}
    return result;
  }
  async function ticket(raw,kind='auto',signal){
    const src=new URL(raw,location.href);
    if(!/^https?:$/.test(src.protocol))throw new Error('invalid-source');
    let token=await ensureViewer(),result;
    try{result=await post('/ticket',{url:src.href,kind},token,signal);}
    catch(e){if(e.message!=='gateway-access-required')throw e;
      if(viewer?.token===token)dropViewer();
      token=await ensureViewer();result=await post('/ticket',{url:src.href,kind},token,signal);
    }
    if(!/^\/stream\/[A-Za-z0-9_-]{32}$/.test(result.path))throw new Error('invalid-ticket');
    return API+result.path;
  }
  const isPackagedTv=()=>((typeof location!=='undefined'&&(location.protocol==='file:'||location.protocol==='widget:'))||typeof global.tizen!=='undefined'||!!global.TvProNative);
  async function routesFor(raw,kind,signal){
    if(isPackagedTv())return [];
    try{return [await ticket(raw,kind,signal)];}catch{return [];}
  }
  async function fetchWithFallback(raw,opts={},timeoutMs=15000){
    const src=new URL(raw,location.href), candidates=[];
    if(isPackagedTv()||src.protocol==='https:')candidates.push(src.href);
    if(!isPackagedTv())candidates.push(null);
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
  // Import requests must cover the response body, not merely the first headers.
  // Never forward a subscription URL/credentials to the legacy public proxy.
  async function fetchCatalog(raw,parse=x=>x,timeoutMs=120000){
    let src;try{src=new URL(raw);}catch{throw new Error('invalid-source');}
    if(!/^https?:$/.test(src.protocol)||src.username||src.password)throw new Error('invalid-source');
    const candidates=isPackagedTv()?[src.href]:[null,...(src.protocol==='https:'?[src.href]:[])];
    let last=new Error('gateway-access-required');
    for(const direct of candidates){
      const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),timeoutMs);
      try{
        const url=direct||await ticket(src.href,'catalog',ctl.signal);
        const r=await fetch(url,{signal:ctl.signal,cache:'no-store',referrerPolicy:'no-referrer'});
        if(!r.ok){let detail;try{detail=(await r.json()).error;}catch{}throw new Error(detail==='body_too_large'?'catalog-too-large':detail==='source_not_allowed'?'source-not-allowed':detail==='not_catalog'||detail==='not_media'?'invalid-catalog':detail==='upstream_timeout'?'catalog-timeout':detail==='ticket_expired'?'gateway-ticket-expired':detail==='rate_limited'||detail==='busy'?'gateway-busy':'provider-http-'+r.status);}
        const len=Number(r.headers.get('content-length'));if(len>64*1024*1024)throw new Error('catalog-too-large');
        const reader=r.body?.getReader();let text='',size=0;
        if(reader){const decoder=new TextDecoder();try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>64*1024*1024){await reader.cancel();throw new Error('catalog-too-large');}text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}}
        else{text=await r.text();if(text.length>64*1024*1024)throw new Error('catalog-too-large');}
        return parse(text);
      }catch(e){const error=ctl.signal.aborted?new Error('catalog-timeout'):e instanceof TypeError?new Error('catalog-network'):e;if(!direct||last.message==='gateway-access-required')last=error;
        if(['source-not-allowed','catalog-too-large','provider-http-401','provider-http-403','provider-http-404','gateway-access-required'].includes(error.message)&&!direct)throw error;
      }finally{clearTimeout(timer);}
    }
    throw last;
  }
  global.TvproGateway={API,hasAccess,isPackagedTv,activate,clearAccess,accessInfo,createInvite,redeemInvite,ticket,routesFor,fetchWithFallback,fetchCatalog};
})(window);
