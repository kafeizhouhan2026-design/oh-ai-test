// Run node tests/cache.mjs after any precached asset changes.
const RELEASE = 'a231198cb8386b534724';
const ASSETS = {
  './index.html': 'sha256-nBpZu3Dn7GJ6WjQQpDugrH9LoTyhdP5DXh3najHi0TY=',
  './manifest.json': 'sha256-zjbmk7jiD53XdhjzrzL78xGJCGYPhY6K7Zziu70HqIo=',
  './styles.css': 'sha256-eeA5KVzgIwgzUCf3/3CLcB7MBCnW7CbgnRBd/xwyHfA=',
  './app.mjs': 'sha256-ZS3wlqCQ0y6qowsY4lYE9AqESVR2dU0H6keIuX13hkM=',
  './fields.mjs': 'sha256-8yXdDXRjtLSrY2cfWCc/8qTNsVh+LnZnW2bBCfMJDv0=',
  './repository.mjs': 'sha256-RIz4MeNNQxbFVN4B+XEPXUp0Bz/BVO0PKOCIWYhd8TY=',
  './migration.mjs': 'sha256-yxqjIELm/4NZSYNbTZtge9T9dE983Gqf3ywRUFmITYY=',
  './validation.mjs': 'sha256-gU0dCZ/tAsqly0bWeyWyORlYxOzI2sKHQxtuZbkuHtE=',
  './schemas/clinical_data_schema_v1.2.json': 'sha256-zp/2quz1Hv6hNFSeVxBbu+W5DIagxgSp29u2ReHfHSE=',
  './fixtures/mock_cases_v1.2.json': 'sha256-57SgLX3UENSnMJKoDs1Pvxu3S+Jcitqq3/zhqrEIJIo=',
  './assets/icon-192.png': 'sha256-Hv4Zz3r1oCM7MdoYvU+nthxr81DEZs2iVX9oVD06inc=',
  './assets/icon-512.png': 'sha256-EfIiCJWjcnm67RlB3byTDt8rxk6djhwuJE8BunkAwnM=',
  './assets/MOCK_IMG_HANDOFF.png': 'sha256-gqsjURLa0qRPebLVvByJ+YVu/nH/WZJqN3bKAJo+Ln0=',
};
const scoped = path => new URL(path, self.registration.scope).href;
const prefix = 'oh-ai-test-pwa-scope:' + encodeURIComponent(self.registration.scope) + ':';
const version = prefix + RELEASE;
const assets = new Set(Object.keys(ASSETS).map(scoped));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(Object.entries(ASSETS).map(([path, integrity]) =>
      new Request(scoped(path), { cache: 'reload', integrity })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== version)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const isEntry = request.mode === 'navigate' &&
    [scoped('./'), scoped('./index.html')].includes(request.url.split('?')[0]);
  if (!isEntry && !assets.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    // A controlled page must use the same release for all app shell assets.
    return await cache.match(isEntry ? scoped('./index.html') : request) ??
      new Response('OH-AI offline asset unavailable', { status: 503 });
  })());
});
