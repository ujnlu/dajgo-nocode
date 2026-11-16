// 应用外壳的离线副本。
//
// 一份交付被判「Implement an honest installable PWA shell with cached recent data and
// recovery UI」。「honest」是这份实现要守住的那个词:这个 worker **不**声称产品能离线工作,
// 它只保证两件做得到的事 —— 断网时外壳还画得出来(而不是浏览器的恐龙页),以及最近一次读到的
// 数据还在,并且明说它是旧的(恢复 UI 那半在 `offline-state.ts` 与 `OfflineBanner`)。
//
// 手写而不是 `vite-plugin-pwa`:这个模板的依赖是锁住的一张清单,而这个文件不需要构建 ——
// 它在 `client/public/` 里,`vite build` 原样搬到产物根目录。少一个插件,也就少一处构建期
// 的意外。
const SHELL_CACHE = 'shell-v1';
const DATA_CACHE = 'data-v1';

// 外壳本身。带指纹的 JS/CSS 不在这里列,它们由下面的 cache-first 在第一次访问时自己进缓存 ——
// 列一张构建产物清单意味着这个文件要知道构建的输出名,而那正是需要一个插件的原因。
const SHELL = ['/', '/index.html'];

self.addEventListener('install', event => {
  // `addAll` 里任一条失败会让整次安装失败,而 `/` 在某些托管下会 302 —— 一个装不上的
  // worker 比没有 worker 更难查,所以逐条来,失败的跳过。
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(url => cache.add(url).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  // 旧版本的缓存要删掉,否则一次发布之后使用者拿到的还是上一版的外壳,而且**永远**拿不到新的。
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, DATA_CACHE]);
    for (const name of await caches.keys()) {
      if (!keep.has(name)) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// 只有 GET 进缓存。写请求一次都不缓存,也一次都不重放 —— 一个被 worker 重放的
// 「删除记录」是这类实现里最贵的那个 bug,而它换来的好处(离线下单)这个产品并没有声称。
function isApiRequest(url) {
  return url.pathname.startsWith('/api') || url.pathname.startsWith('/trpc');
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (isApiRequest(url)) {
    // 数据:先网络,失败才回缓存。反过来(cache-first)会让在线的使用者读到旧记录,
    // 那不是离线支持,那是产品在说谎。
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(DATA_CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        const cached = await caches.match(request);
        if (cached) {
          // 让页面知道这一条是从缓存来的 —— `offline-state.ts` 读这个头来决定横幅说什么。
          const headers = new Headers(cached.headers);
          headers.set('x-served-from-cache', '1');
          return new Response(await cached.blob(), {
            status: cached.status, statusText: cached.statusText, headers,
          });
        }
        throw error;
      }
    })());
    return;
  }

  // 外壳与静态资源:先缓存。带指纹的文件名意味着内容一变名字就变,所以缓存永远不会陈旧。
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(SHELL_CACHE);
        await cache.put(request, response.clone());
      }
      return response;
    } catch (error) {
      // 导航请求断网时回落到外壳,这样使用者看到的是产品自己的离线横幅,不是浏览器的错误页。
      if (request.mode === 'navigate') {
        const shell = await caches.match('/index.html');
        if (shell) return shell;
      }
      throw error;
    }
  })());
});
