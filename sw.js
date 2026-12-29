/* Sokhna Hub offline shell */
var CACHE='sokhna-hub-v1';
var ASSETS=['./','./index.html','./manifest.webmanifest'];
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(ASSETS); }).then(function(){ return self.skipWaiting(); }));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){
    return Promise.all(ks.filter(function(k){return k!==CACHE;}).map(function(k){return caches.delete(k);}));
  }).then(function(){ return self.clients.claim(); }));
});
self.addEventListener('fetch',function(e){
  if(e.request.method!=='GET') return;
  var isDoc=e.request.mode==='navigate'||(e.request.headers.get('accept')||'').indexOf('text/html')>=0;
  if(isDoc){
    e.respondWith(fetch(e.request).then(function(res){
      var copy=res.clone();
      caches.open(CACHE).then(function(c){ try{c.put('./index.html',copy);}catch(err){} });
      return res;
    }).catch(function(){ return caches.match('./index.html').then(function(r){ return r||caches.match('./'); }); }));
    return;
  }
  e.respondWith(caches.match(e.request).then(function(hit){
    return hit||fetch(e.request).then(function(res){
      var copy=res.clone();
      caches.open(CACHE).then(function(c){ try{c.put(e.request,copy);}catch(err){} });
      return res;
    });
  }));
});
