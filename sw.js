const V='mbkg-v38';
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(['./','index.html','firebase.bundle.js','books.json','logo.webp','icon-192.png'])));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==location.origin||/\/ps\/\d+\.m4a/.test(r.url))return;
  const net=fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res});
  const isShell=r.mode==='navigate'||/index\.html|firebase\.bundle\.js$/.test(r.url);
  e.respondWith(isShell?net.catch(()=>caches.match(r).then(m=>m||caches.match('./'))):caches.match(r).then(m=>m||net))});
/* إشعارات: الرسالة بتوصل بيانات فقط (title, body, link, tag) */
self.addEventListener('push',e=>{let p={};try{p=e.data?e.data.json():{}}catch(x){p={data:{body:e.data&&e.data.text()}}}
  const d=p.data||p.notification||p;const title=d.title||'MKG';
  e.waitUntil(self.registration.showNotification(title,{body:d.body||'',icon:'icon-192.png',badge:'icon-192.png',dir:d.lang==='en'?'ltr':'rtl',lang:d.lang==='en'?'en':'ar',tag:d.tag||undefined,renotify:!!d.tag,silent:false,vibrate:[200,100,200],data:{link:d.link||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=new URL((e.notification.data&&e.notification.data.link)||'./',self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if(c.url.startsWith(self.registration.scope)){c.navigate(url).catch(()=>{});return c.focus()}}return self.clients.openWindow(url)}))});
