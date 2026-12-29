/* Watches wishlist prices. Used by the page (when the app opens) and by sw.js (background check), so there is no page or DOM in here.
   What it knows is kept apart from the wishes, in the record watch/main {items:{wishId:{u,base,c,sale,since,told,seen,pend,t,bad}}}:
   the page saves the wishes as one record, and a background check must never write over that. */
(self=>{
const HOUR=36e5,DAY=24*HOUR,
 MIN=.05,  // a drop smaller than 5% is not a sale
 BIG=.5,   // a drop over half has to be read twice
 ODD=.9;   // a drop over 90% is a misreading
const opened=new Promise((res,rej)=>{const r=indexedDB.open('lifelog',1);r.onupgradeneeded=()=>{r.result.createObjectStore('docs');r.result.createObjectStore('blobs')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const get=async k=>{const d=await opened;return new Promise((res,rej)=>{const r=d.transaction('docs').objectStore('docs').get(k);r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})};
/* read, change and write in one go, so the page and the background check can't lose each other's changes */
const edit=async fn=>{const d=await opened;return new Promise((res,rej)=>{const t=d.transaction('docs','readwrite'),o=t.objectStore('docs'),r=o.get('watch/main');let w;
  r.onsuccess=()=>{w=r.result||{k:'main',items:{}};fn(w.items);o.put(w,'watch/main')};t.oncomplete=()=>res(w.items);t.onerror=()=>rej(t.error)})};
const items=async()=>((await get('watch/main'))||{items:{}}).items;
const wurl=u=>{u=String(u||'').trim();if(!u)return'';if(!/^[a-z][a-z0-9+.-]*:/i.test(u))u='https://'+u;try{return/^https?:$/.test(new URL(u).protocol)?u:''}catch(e){return''}};
const watched=async()=>(((await get('prefs/main'))||{}).wish||[]).filter(x=>!x.got&&wurl(x.url)).map(x=>({id:x.id,name:x.name,u:wurl(x.url)}));

const num=v=>{let t=String(v??'').replace(/[^\d.,]/g,'').replace(/^[.,]+|[.,]+$/g,'');const c=t.lastIndexOf(','),d=t.lastIndexOf('.');
  if(c>d)t=/,\d{3}$/.test(t)&&d<0?t.replace(/,/g,''):t.replace(/\./g,'').replace(/,(?=\d+$)/,'.').replace(/,/g,'');else t=t.replace(/,/g,'');
  const n=parseFloat(t);return n>0?Math.round(n*100)/100:null};
const one=v=>Array.isArray(v)?v[0]:v,list=v=>[].concat(v||[]);
/* the price on a shop page: {n, c: currency} or null */
function price(html,url){html=String(html||'');const prods=[];
  const walk=(o,n)=>{if(!o||typeof o!=='object'||n>8)return;if(Array.isArray(o))return o.forEach(v=>walk(v,n+1));
    if(list(o['@type']).some(t=>/(^|\/)(Product|ProductGroup|IndividualProduct|Book)$/.test(t)))prods.push(o);
    else Object.entries(o).forEach(([k,v])=>{if(!/^(isRelatedTo|isSimilarTo|itemListElement|review)$/.test(k))walk(v,n+1)})};
  for(const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi))try{walk(JSON.parse(m[1].replace(/[\u0000-\u001f]+/g,' ')),0)}catch(e){}
  const offers=p=>[p,...list(p.hasVariant)].flatMap(v=>list(v&&v.offers).flatMap(o=>[o,...list(o&&o.offers)])).filter(o=>o&&typeof o==='object')
    .map(o=>{const sp=one(o.priceSpecification)||{};return{n:num(o.price??o.lowPrice??sp.price),c:o.priceCurrency||sp.priceCurrency||'',u:String(o.url||o['@id']||'')}}).filter(o=>o.n);
  const p=prods.find(z=>offers(z).length),L=p?offers(p):[],vid=new URL(url).searchParams.get('variant');let o=(vid&&L.find(z=>z.u.includes(vid)))||L[0];
  if(!o){const M={};for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const a=k=>(m[0].match(new RegExp('\\b'+k+'\\s*=\\s*("([^"]*)"|\'([^\']*)\')','i'))||[]).slice(2).find(v=>v!=null)||'',k=a('property')||a('name')||(a('itemprop')&&'itemprop:'+a('itemprop'));if(k&&!M[k])M[k]=a('content')}
    for(const[a,b]of[['product:price:amount','product:price:currency'],['og:price:amount','og:price:currency'],['product:sale_price:amount','product:sale_price:currency'],['itemprop:price','itemprop:priceCurrency']]){const n=num(M[a]);if(n){o={n,c:M[b]||''};break}}}
  if(!o){const m=html.match(/<(\w+)[^>]*\bitemprop\s*=\s*["']price["'][^>]*>([^<]*)/i),t=m&&((m[0].match(/\bcontent\s*=\s*["']([^"']+)/i)||[])[1]||m[2]),n=num(t);
    if(n){const c=html.match(/itemprop\s*=\s*["']priceCurrency["'][^>]*?content\s*=\s*["']([A-Za-z]{3})/i);o={n,c:/£/.test(t)?'GBP':/€/.test(t)?'EUR':c?c[1]:''}}}
  if(!o){const m=html.match(/id="(?:corePrice_feature_div|corePriceDisplay_desktop_feature_div|apex_desktop)"[\s\S]{0,4000}?class="a-offscreen"[^>]*>([^<]+)</),n=m&&num(m[1]);if(n)o={n,c:/£/.test(m[1])?'GBP':/€/.test(m[1])?'EUR':/\$/.test(m[1])?'USD':''}}
  return o?{n:o.n,c:String(o.c||'').toUpperCase()}:null}

/* one more reading for one wish. r is null when the shop gave no price */
function step(e,r,url,now){e=e&&e.u===url?{...e}:{u:url};e.t=now;if(!r||(e.base!=null&&(e.c||'')!==(r.c||''))){e.bad=(e.bad||0)+1;return e} // another currency can't be compared
  delete e.bad;if(e.base==null){e.base=r.n;e.c=r.c||'';return e}
  const near=v=>v!=null&&Math.abs(r.n-v)<=v*.05,drop=1-r.n/e.base,again=near(e.pend);
  if(drop<=-MIN){if(again){e.base=r.n;delete e.pend}else e.pend=r.n;['sale','since','told','seen'].forEach(k=>delete e[k]);return e} // a dearer price counts once it is read twice
  if(drop<MIN){['pend','sale','since','told','seen'].forEach(k=>delete e[k]);return e}
  if(drop>ODD)return e;
  if(drop>BIG&&!again&&!near(e.sale)){e.pend=r.n;return e}
  delete e.pend;e.sale=r.n;e.since=e.since||now;
  if(e.told!=null&&r.n<e.told*(1-MIN)){delete e.told;delete e.seen} // cheaper still is news again
  if(now-e.since>30*DAY){e.base=r.n;['sale','since','told','seen'].forEach(k=>delete e[k])} // a month on, it's just the price
  return e}
const due=(e,u,now)=>!e||e.u!==u||e.t==null||now-e.t>=(e.bad>=4?7*DAY:20*HOUR); // a shop that never gives a price is tried once a week

const LOOK='https://r.jina.ai/';
async function look(url){const r=await fetch(LOOK,{method:'POST',headers:{Accept:'application/json'},body:new URLSearchParams({url,respondWith:'html',doNotTrack:'1'}),credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(40000)});
  if(r.status===429||r.status===401||r.status===403){const e=new Error('lookup closed');e.stop=true;throw e}if(!r.ok)return null;const j=await r.json();return price(j&&j.data&&j.data.html,url)}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
/* checks the wishes that are due, longest ago first, one at a time. Returns the sales nobody has been told about, and marks them told */
async function check({max=10,budget=6e5,gap=4000}={}){const go=async()=>{const t0=Date.now(),L=await watched(),W=await edit(w=>{const ids=new Set(L.map(x=>x.id));Object.keys(w).forEach(k=>{if(!ids.has(k))delete w[k]})});
    const todo=L.filter(x=>due(W[x.id],x.u,t0)).sort((a,b)=>((W[a.id]||{}).t||0)-((W[b.id]||{}).t||0)).slice(0,max);let n=0;
    for(const x of todo){if(Date.now()-t0>budget)break;if(n++)await wait(gap);let r=null;try{r=await look(x.u)}catch(e){if(e.stop||(self.navigator&&navigator.onLine===false))break}
      await edit(w=>{w[x.id]=step(w[x.id],r,x.u,Date.now())})}
    const now=await watched(),news=[];await edit(w=>now.forEach(x=>{const e=w[x.id];if(e&&e.u===x.u&&e.sale!=null&&e.told==null){e.told=e.sale;news.push({...x,...e})}}));return news};
  return self.navigator&&navigator.locks?navigator.locks.request('wish-watch',{ifAvailable:true},l=>l?go():[]):go()}
const money=(n,c)=>{if(!c||c==='GBP')return n<1?Math.round(n*100)+'p':'£'+(n%1?n.toFixed(2):n);try{return new Intl.NumberFormat('en-GB',{style:'currency',currency:c}).format(n)}catch(e){return String(n)}};
/* the first price, straight from the lookup that adds the wish */
const seed=(id,url,html)=>{const r=price(html,url);return r?edit(w=>{if(!w[id]||w[id].u!==url)w[id]=step(null,r,url,Date.now())}):null};
self.WW={items,check,seed,step,due,price,money,see:id=>edit(w=>{if(w[id])w[id].seen=1})};
})(self);
