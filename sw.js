const C='lifelog-v127',FILES=['./','index.html','manifest.webmanifest','icon-mermaid5-192.png','icon-mermaid5-512.png','icon-mermaid5-maskable-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k.startsWith('lifelog')).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);
  // Android's share menu posts here (share_target in the manifest). It is answered on the phone, so the shared link never reaches the server.
  if(r.method==='POST'&&u.origin===location.origin&&u.pathname.endsWith('/share-wish')){
    e.respondWith(r.formData().then(f=>{const o={};for(const k of['title','text','url'])if(f.get(k))o[k]=String(f.get(k));return Response.redirect(new URL('./#wish='+encodeURIComponent(JSON.stringify(o)),u).href,303)}));return}
  if(r.method!=='GET')return;
  const same=u.origin===location.origin,font=/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);if(!same&&!font)return;
  if(same&&(r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html'))){
    // the app itself: newest from the network when online, cached copy offline
    e.respondWith(fetch(r).then(res=>{if(res.ok)caches.open(C).then(c=>c.put(r,res.clone()));return res}).catch(()=>caches.match(r).then(h=>h||caches.match('index.html'))));return}
  e.respondWith(caches.open(C).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res}).catch(()=>hit);return hit||net}))});
