const CACHE = 'jokyo-shell-ea1dc41db6e2741e';
const FILES = ["./activity-art.js","./activity-play.js","./app.js","./assets/01-base.webp","./assets/01-crust.webp","./assets/01-thumb.webp","./assets/02-base.webp","./assets/02-crust.webp","./assets/02-thumb.webp","./assets/03-base.webp","./assets/03-crust.webp","./assets/03-thumb.webp","./assets/04-base.webp","./assets/04-crust.webp","./assets/04-thumb.webp","./assets/05-base.webp","./assets/05-crust.webp","./assets/05-thumb.webp","./assets/06-base.webp","./assets/06-crust.webp","./assets/06-thumb.webp","./assets/07-base.webp","./assets/07-crust.webp","./assets/07-thumb.webp","./assets/08-base.webp","./assets/08-crust.webp","./assets/08-thumb.webp","./assets/09-base.webp","./assets/09-crust.webp","./assets/09-thumb.webp","./assets/10-base.webp","./assets/10-crust.webp","./assets/10-thumb.webp","./assets/ear-base.webp","./assets/ear-preview.webp","./assets/hair-base.webp","./assets/hair-preview.webp","./assets/nail-base.webp","./assets/nail-preview.webp","./assets/pimple-base.webp","./assets/pimple-index.webp","./assets/pimple-preview.webp","./assets/pimple-thumb.webp","./crust-relief.js","./crust-volume.js","./drawer.css","./drawer.js","./falling-chips.js","./healed-skin.js","./icon-180.png","./icon-192.png","./icon-512.png","./icon-maskable.png","./index.html","./manifest.webmanifest","./physics.js","./play.js","./stages.js","./storage.js","./style.css","./tweezers.js"];
const local = path => new URL(path,self.registration.scope).href;
const known = new Set(FILES.map(local));
const entry = local('./index.html');

function shellForCache(response) {
  if (!(response.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
    throw Error('Invalid application page');
  }
  if (!response.redirected) return response;
  const final = new URL(response.url);
  final.search = '';
  final.hash = '';
  if (final.href !== local('./') && final.href !== entry) {
    throw Error('Unexpected application page redirect');
  }
  // A navigation request cannot accept a previously followed redirect from
  // respondWith. Preserve the document's policy headers and decoded bytes.
  const page = new Response(response.body, response);
  page.headers.delete('content-encoding');
  page.headers.delete('content-length');
  return page;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      for (let start=0; start < FILES.length; start+=6) {
        await Promise.all(FILES.slice(start,start+6).map(async path => {
          const url=local(path);
          const response=await fetch(new Request(url,{cache:'reload', credentials:'same-origin'}));
          if (!response.ok || (path!=='./index.html' && (response.headers.get('content-type')||'').includes('text/html'))) {
            throw Error('Asset unavailable: '+path);
          }
          await cache.put(url,path==='./index.html' ? shellForCache(response) : response);
        }));
      }
    } catch (error) {
      await caches.delete(CACHE);
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for(const name of await caches.keys()) {
      if(name.startsWith('jokyo-shell-') && name!==CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if(event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if(url.origin!==self.location.origin) return;
  const navigate=event.request.mode==='navigate';
  if(!navigate && !known.has(url.href)) return;
  event.respondWith((async () => {
    try {
      const cache=await caches.open(CACHE);
      const hit=await cache.match(navigate?entry:url.href);
      if(hit) return hit;
    } catch {
      // A cache read failure should not block the normal online request.
    }
    return fetch(event.request);
  })());
});
