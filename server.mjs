import http from 'node:http';

const port = Number(process.env.PORT || 3000);
const server = http.createServer(async (req,res)=>{
  try {
    const url = new URL(req.url, 'http://localhost');
    if(url.pathname === '/health' || url.pathname === '/') {
      res.writeHead(200, {'Content-Type':'application/json'});
      return res.end(JSON.stringify({status:'ok',service:'tvpro',runtime:'node',gatewayConfigured:false}));
    }
    // Fail closed until a trusted upstream and authentication are configured.
    // Redirect-safe outbound transport must be implemented before enabling proxy traffic.
    res.writeHead(503, {'Content-Type':'text/plain','Cache-Control':'no-store'});
    res.end('Gateway disabled pending secure upstream configuration');
  } catch {
    res.writeHead(500); res.end('Internal error');
  }
});
server.listen(port,'0.0.0.0',()=>console.log('TV Pro listening on port '+port));
