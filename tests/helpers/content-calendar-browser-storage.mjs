import { createServer } from "node:http";

// Isolated R2 transport: immutable writes to content-calendar-creatives only. The real
// private-file route and checksum/access checks run unchanged in Next.js.
export async function contentCalendarBrowserStorage(objects) {
  let reads = 0, writes = 0;
  const bucket = "pp051-browser-fixture", account = "0".repeat(32);
  const server = createServer(async (request, response) => {
    let path;
    try { path = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname).replace(/^\//u, ""); }
    catch { response.writeHead(400); response.end(); return; }
    const key = path.startsWith(bucket + "/") ? path.slice(bucket.length + 1) : path;
    if (request.method === "PUT") {
      if (!key.startsWith("content-calendar-creatives/") || request.headers["if-none-match"] !== "*") { response.writeHead(403); response.end(); return; }
      if (objects.has(key)) { response.writeHead(412); response.end(); return; }
      let size = 0; const chunks = [];
      for await (const chunk of request) { size += chunk.length; if (size > 16 * 1024 * 1024) { response.writeHead(413); response.end(); return; } chunks.push(chunk); }
      if (objects.has(key)) { response.writeHead(412); response.end(); return; }
      objects.set(key, Buffer.concat(chunks)); writes++; response.writeHead(200, { etag: '"fixture-immutable-display"' }); response.end(); return;
    }
    if (!["GET", "HEAD"].includes(request.method)) { response.writeHead(405); response.end(); return; }
    const bytes = objects.get(key);
    if (!bytes) { response.writeHead(404, { "content-type": "application/xml" }); response.end("<Error><Code>NoSuchKey</Code></Error>"); return; }
    reads++;
    response.writeHead(200, { "content-type": bytes[0] === 0xff ? "image/jpeg" : "image/png", "content-length": bytes.length, "cache-control": "private, no-store" });
    response.end(request.method === "HEAD" ? undefined : bytes);
  });
  await new Promise((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
  const storagePort = server.address().port;
  return {
    environment: { R2_ACCOUNT_ID: account, R2_BUCKET_NAME: bucket, R2_ACCESS_KEY_ID: "fixture-access-key", R2_SECRET_ACCESS_KEY: "fixture-secret-key", R2_JURISDICTION: "" },
    reads: () => reads, writes: () => writes,
    close: () => new Promise((done, reject) => { server.close((error) => error ? reject(error) : done()); server.closeAllConnections(); }),
    preload: `import http from 'node:http';import https from 'node:https';import {syncBuiltinESMExports} from 'node:module';
const originalHttpRequest=http.request.bind(http), originalHttpGet=http.get.bind(http), originalHttpsRequest=https.request.bind(https), originalHttpsGet=https.get.bind(https);
function options(args){let value,callback;if(typeof args[0]==='string'||args[0] instanceof URL){const url=new URL(args[0]);value={protocol:url.protocol,hostname:url.hostname,port:url.port,path:url.pathname+url.search,...(args[1]&&typeof args[1]==='object'?args[1]:{})};callback=typeof args[1]==='function'?args[1]:args[2];}else{value={...args[0]};callback=args[1];}return {value,callback,host:String(value.hostname??value.host??'localhost').split(':')[0]};}
for(const [module,key,original] of [[http,'request',originalHttpRequest],[http,'get',originalHttpGet],[https,'request',originalHttpsRequest],[https,'get',originalHttpsGet]])module[key]=function(...args){const parsed=options(args);if(parsed.host==='${account}.r2.cloudflarestorage.com'||parsed.host==='${bucket}.${account}.r2.cloudflarestorage.com'){return (key==='get'?originalHttpGet:originalHttpRequest)({...parsed.value,protocol:'http:',hostname:'127.0.0.1',host:'127.0.0.1',port:${storagePort},agent:false},parsed.callback);}if(!['127.0.0.1','localhost'].includes(parsed.host))throw new Error('Live provider transport disabled');return original(...args);};
syncBuiltinESMExports();const originalFetch=globalThis.fetch;globalThis.fetch=function(input,init){const url=new URL(input instanceof Request?input.url:String(input));if(!['127.0.0.1','localhost'].includes(url.hostname))throw new Error('Live provider fetch disabled');return originalFetch(input,init);};`,
  };
}
