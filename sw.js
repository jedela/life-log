importScripts('wish-watch.js');
const C='lifelog-v169',FILES=['./','index.html','wish-watch.js','manifest.webmanifest','icon-mermaid6-192.png','icon-mermaid6-512.png','icon-mermaid6-maskable-512.png'];
// The PDF reader's library is 1.7 MB and never changes, so it has its own cache that survives app updates.
const PC='pdfjs-4.10.38',PDFJS=[PC+'/pdf.min.js',PC+'/pdf.worker.min.js'];
self.addEventListener('install',e=>{e.waitUntil(Promise.all([caches.open(C).then(c=>c.addAll(FILES)),caches.open(PC).then(async c=>{for(const f of PDFJS)if(!await c.match(f))await c.add(f)}).catch(()=>{})]));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&(k.startsWith('lifelog')||k.startsWith('pdfjs-')&&k!==PC)).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request,u=new URL(r.url);
  // Android's share menu posts here (share_target in the manifest). It is answered on the phone, so the shared link never reaches the server.
  if(r.method==='POST'&&u.origin===location.origin&&u.pathname.endsWith('/share-wish')){
    e.respondWith(r.formData().then(f=>{const o={};for(const k of['title','text','url'])if(f.get(k))o[k]=String(f.get(k));return Response.redirect(new URL('./#wish='+encodeURIComponent(JSON.stringify(o)),u).href,303)}));return}
  if(r.method!=='GET')return;
  const same=u.origin===location.origin,font=/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);if(!same&&!font)return;
  if(same&&u.pathname.includes('/'+PC+'/')){e.respondWith(caches.open(PC).then(async c=>await c.match(r)||fetch(r).then(res=>{if(res.ok)c.put(r,res.clone());return res})));return}
  if(same&&(r.mode==='navigate'||u.pathname.endsWith('/')||u.pathname.endsWith('.html'))){
    // the app itself: newest from the network when online, cached copy offline
    e.respondWith(fetch(r).then(res=>{if(res.ok)caches.open(C).then(c=>c.put(r,res.clone()));return res}).catch(()=>caches.match(r).then(h=>h||caches.match('index.html'))));return}
  e.respondWith(caches.open(C).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res}).catch(()=>hit);return hit||net}))});
// Sale notifications: once a day at most, when Android allows it, look up the wishlist prices again (wish-watch.js).
self.addEventListener('periodicsync',e=>{if(e.tag==='wish-sale')e.waitUntil(wishSale())});
async function wishSale(){if(Notification.permission!=='granted')return;const L=await WW.check({max:8,budget:1e5});
  const show=(t,body,id)=>self.registration.showNotification(t,{body,tag:'sale-'+id,icon:'icon-mermaid6-192.png',badge:'icon-mermaid6-mono-192.png',data:{id}});
  if(L.length>3)return show(L.length+' things on your wishlist are on sale',L.map(x=>x.name).join(', '),L[0].id);
  for(const x of L)await show(x.name+' is on sale',WW.money(x.sale,x.c)+', was '+WW.money(x.base,x.c),x.id)}
self.addEventListener('notificationclick',e=>{e.notification.close();const id=(e.notification.data||{}).id;if(!id)return;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async L=>{const c=L.find(w=>new URL(w.url).pathname===new URL(self.registration.scope).pathname||w.url.startsWith(self.registration.scope+'index.html')||w.url.startsWith(self.registration.scope+'#'));
    if(c){try{await c.focus()}catch(err){}c.postMessage({sale:id});return}return self.clients.openWindow('./#sale='+id)}))});
