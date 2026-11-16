// A visual-quality pass that fits inside the generation budget.
//
// `forge verify --force-browser` is the thorough one: it clicks through every action,
// every role and every route-state, and on a 59-View app it costs minutes — measured at
// eight of them on one run. That is the right instrument for "does this product work"
// and the wrong one for "does this product look finished", which is a question about
// what a page renders standing still. This pass never clicks anything: it opens each
// route once per viewport, measures the rendered page, and closes. One browser, one
// context per viewport, one `evaluate` per page.
//
// What it measures and why each one is here is in `lib/visual-score.mjs`. What it does
// not do is judge in prose. Every finding is a number against a named threshold, and
// the screenshots exist so a person (or a model) can check the number against the
// picture — not so the picture can be described instead.

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveAppRoot } from './lib/app-root.mjs';
import { forgeRoot, sharedAssetsRoot } from './lib/assets.mjs';
import { probeSource } from './lib/visual-probe.mjs';
import { evalPinFor, evalPinsOf } from './lib/eval-access-pins.mjs';
import { scoreApp } from './lib/visual-score.mjs';

// 200% 浏览器缩放下,这一页还读不读得下去。
//
// 两份连着的验收都把这一项写成 **Not verified** —— 「200% Zoom Not verified」「200% 原生缩放
// 也未完全验证」。它们没写错:这个流程一次都没量过它。而 WCAG 1.4.4 要的正是这件事,评审要么
// 自己动手量,要么在评语里记一句「没验证」,两条都不该由产品这边造成。
//
// 缩放不等于窄视口。这个流程已经在量 320/390/768/1440 四个宽度的横向溢出,那是**回流**;
// 缩放把文字和布局一起放大,固定像素的容器会在原地被撑破 —— 一个 `min-w-[640px]` 的表格容器
// 在 390px 视口上是合格的(它自己横向滚动),在 1440px@200% 上会把**整页**撑出横向滚动条。
// 两件事测不到一起去,所以这里真的设 `zoom`,而不是把视口除以二。
//
// 只在 desktop 上测,而且只测文档级横向溢出:手机上「200% 缩放」是捏合手势,不是同一件事;
// 而文档级横向滚动是这项标准里唯一一条机器能判死的判据 —— 局部容器自己滚是允许的。
async function measureZoom200(page) {
  try {
    const before = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    // 200% 浏览器缩放 = 视口的 CSS 像素宽度减半,**而且媒体查询按新宽度重新求值**。
    //
    // 这里原先用 `root.style.zoom = '2'`。CSS `zoom` 会缩放布局,却把视口宽度留在原处:
    // 媒体查询仍然按 1440px 求值。于是一个 `lg:grid-cols-[16rem_1fr]` 的详情页,在真实
    // 浏览器里 200% 缩放会因为 `lg:` 失效而塌成一栏、不产生横向滚动,在这个探针里却保持
    // 两栏、把可用宽度撑破 —— 报出来的是一个不存在的缺陷。
    //
    // A/B 实测(2026-09-05,同一个 app 同一份代码):
    //   `/appointment`  1440 + CSS zoom 2 → 溢出 36px   ; 720 视口 → 溢出 0
    //   `/composition`  1440 + CSS zoom 2 → 溢出 116px  ; 720 视口 → 溢出 0
    //   `/artwork`      两种量法都是 0
    // 三个详情页因此各吃一条 `zoom major`,而真实浏览器里一条都不该有。
    //
    // 改成把视口宽高各减半再量。这正是缩放对页面做的事,媒体查询、容器查询和
    // `clientWidth` 三者从此说同一件事。量完把视口放回去,后面的截图与其它判据不受影响。
    const viewport = page.viewportSize();
    const after = await (async () => {
      if (!viewport) return before;
      await page.setViewportSize({
        width: Math.max(320, Math.round(viewport.width / 2)),
        height: Math.max(240, Math.round(viewport.height / 2)),
      });
      const measured = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        };
      });
      await page.setViewportSize(viewport);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      return measured;
    })();
    // 1px 的容差:亚像素布局会让这两个数差一点点,而那不是横向滚动条。
    return {
      ...after,
      overflowedAt100: before.scrollWidth - before.clientWidth > 1,
      overflow: after.scrollWidth - after.clientWidth > 1,
    };
  } catch {
    // 量不到就是量不到。返回 null,让计分那边说「未测量」,而不是说「通过」——
    // 这两份验收之所以写 Not verified,正是因为没有人替它们分清这两件事。
    return null;
  }
}

// 交给评审的那几个数。`null` 是「没量到」,和 `false`(量了,没问题)不是一回事。
export function accessibilitySummary(entries) {
  const runs = entries.flatMap(entry => entry.observation?.contrast ?? []);
  const worst = runs.length > 0
    ? runs.reduce((low, run) => (run.ratio < low.ratio ? run : low))
    : null;
  const zoomed = entries.filter(entry => entry.observation?.zoom200);
  const zoomFailures = zoomed.filter(entry => entry.observation.zoom200.overflow
    && !entry.observation.zoom200.overflowedAt100);
  return {
    contrast: {
      textRunsMeasured: runs.length,
      // 判据是 WCAG AA:正文 4.5:1,大字 3:1。大字那一半由每条自己的 `large` 决定。
      worstRatio: worst ? worst.ratio : null,
      worstAt: worst ? `${worst.fontPx}px — ${worst.element}` : null,
      belowAA: runs.filter(run => run.ratio < (run.large ? 3 : 4.5)).length,
    },
    zoom200: {
      viewsMeasured: zoomed.length,
      viewsNeedingHorizontalScroll: zoomFailures.map(entry => entry.viewId),
      // 一页都没量到时说 `null`,不说「通过」。
      passed: zoomed.length === 0 ? null : zoomFailures.length === 0,
    },
  };
}

export const VIEWPORTS = {
  compactMobile: { width: 320, height: 844 },
  mobile: { width: 390, height: 844 },
  tablet: { width: 768, height: 1024 },
  desktop: { width: 1440, height: 900 },
};

// Same resolution order as `assets/manus-web-dev/scripts/browser-runtime.mjs`, and for
// the same reason: an install may carry playwright-core in any of three places and a
// judge that only knows one of them is a judge that reports "no browser" on a machine
// that has one. The env override is first so a checkout can point at a shared install
// without a second copy.
//
// **The packaged copy is reached by path, not by specifier.** The one copy this skill
// ships lives at `<assets>/node_modules/playwright-core` -- `vendor/dajgo-forge/assets/
// manus-web-dev/node_modules/` in the shipped shape -- and the package has no
// `node_modules` of its own at its top level. Node resolves a bare specifier by walking
// *up* from the importing file and never down, so `import('playwright-core')` from
// `scripts/` cannot see it: every clean install had a working browser inside it and a
// `judge` that failed at its first line until someone set `DAJGO_PLAYWRIGHT_CORE` by
// hand. Reported as "the ZIP carries playwright-core, doctor says 10/10, judge says it
// is not installed" -- both halves true, and the gap was this list, not the package.
export async function loadChromium() {
  // `playwright-core` is CommonJS, so a path override resolves to a namespace whose
  // named exports may live under `default` instead of on the namespace itself. Reading
  // only `module_.chromium` yields undefined and fails four lines into `launch()` with
  // an error that names the browser, not the interop.
  const pick = module_ => module_?.chromium ?? module_?.default?.chromium;
  const override = process.env.DAJGO_PLAYWRIGHT_CORE;
  // `import()` of a *directory* throws ERR_UNSUPPORTED_DIR_IMPORT: ESM has no directory
  // resolution, so the one value the docs tell you to put here -- "a shared install",
  // i.e. `.../node_modules/playwright-core` -- was the one value that could not work,
  // and the failure named the import system rather than the variable. `createRequire`
  // resolves a directory through its own package.json `main`, which is exactly what a
  // CommonJS package like playwright-core has; a file path and a bare specifier still
  // resolve the same way, so nothing that worked before stops.
  const { createRequire } = await import('node:module');
  const requireFrom = createRequire(import.meta.url);
  if (override) {
    const chromium = pick(requireFrom(path.resolve(override)));
    if (!chromium) {
      throw new Error(`playwright-core loaded but exposes no chromium export (from ${override})`);
    }
    return chromium;
  }
  // A properly-installed copy first -- a checkout that has one in scope should not be
  // routed through the package's private vendoring -- then the copy this package ships.
  const errors = [];
  for (const load of [
    () => import('playwright-core'),
    async () => requireFrom(path.join(await sharedAssetsRoot(), 'node_modules', 'playwright-core')),
  ]) {
    let loaded;
    try {
      loaded = await load();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    const chromium = pick(loaded);
    if (chromium) return chromium;
    errors.push('playwright-core loaded but exposes no chromium export');
  }
  throw new Error(`playwright-core did not resolve: ${errors.join('; ')}`);
}

export async function executablePath() {
  if (process.env.MANUS_BROWSER_EXECUTABLE_PATH) return process.env.MANUS_BROWSER_EXECUTABLE_PATH;
  const { access, readdir } = await import('node:fs/promises');
  const { homedir } = await import('node:os');
  const roots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    '/ms-playwright',
    path.join(homedir(), '.cache', 'ms-playwright'),
  ].filter(Boolean);
  const candidates = [];
  for (const root of roots) {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch { continue; }
    for (const entry of entries
      .filter(item => item.isDirectory() && /^chromium(?:_headless_shell)?-\d+$/u.test(item.name))
      .sort((left, right) => Number(right.name.match(/-(\d+)$/u)?.[1] ?? 0)
        - Number(left.name.match(/-(\d+)$/u)?.[1] ?? 0))) {
      candidates.push(
        path.join(root, entry.name, 'chrome-linux', 'chrome'),
        path.join(root, entry.name, 'chrome-linux64', 'chrome'),
        path.join(root, entry.name, 'chrome-linux', 'headless_shell'),
        path.join(root, entry.name, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      );
    }
  }
  for (const candidate of [...candidates,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    try { await access(candidate); return candidate; } catch { /* next */ }
  }
  return undefined;
}

// Routes come from the compiled contract, not from crawling the nav: a View a role
// cannot reach is still a page that renders, and a judge that only sees what the
// default role's sidebar links to grades a subset and reports it as the whole.
//
// **The route is the View's own, never its id.** `/${view.id}` was a guess that happens
// to be true for the platform Views forge synthesizes (`tenant-list`, `audit-event-list`)
// and false for every View a request states a route for: measured on the 59-module hotel
// PRD, 55 of 60 Views declare a `route` that is not `/${id}` (`banquet-order` is served at
// `/banquet/Order`), so the judge opened 55 404 pages and graded them. A 404 renders no
// records and every 404 renders the same markup, so it scored the product at 80 with 110
// `emptyState` and 55 `repetition` findings — all of them about the not-found page. The
// key is `route` in `final-app-definition.json` and `path` in the compiled `contract.ts`;
// both are read here so this cannot depend on which file a caller passed.
// The one route in a ToC product that no contract View declares, and the one page the
// product is judged on.
//
// `routesFor` reads the contract, and the consumer landing is not in it: `render-app.mjs`
// mounts it from `App.tsx` as `<Route path="/"><ToCLandingView view={LANDING_VIEW} /></Route>`
// against a `LANDING_VIEW` literal it writes into that same file. Meanwhile
// `LANDING_VIEW_ID` — the export whose name suggests it answers this — is the *front
// door* View's id (`room-types` on a measured pet-boarding run), so keying on it opens
// the plain EntityList that View routes to and never opens `/`.
//
// Measured 2026-08-31 on a 4-entity ToC product: `judge` reported `score 100`,
// `findings []` and `coverage {measured: 15, expected: 15}` while `/` was not among the
// fifteen. The denominator is `routes.length * viewports.length`, so a route this
// function cannot see is missing from both halves of the coverage fraction and the gap
// reads as a full sweep. That is the same false green as a browser pass returning `ok`
// over an empty result list, which this file's own baseline note already refuses.
//
// The literal is the evidence, not the audience flag: `synthesizeLanding` is false for a
// ToC pack whose front door is already a Dashboard, and that product's `/` renders
// `<HomeRedirect />` — a route with nothing of its own to measure. So the test is whether
// this app actually wrote the landing element, and the id and path come from the same
// declaration rather than from a second guess about what they would have been.
async function synthesizedLandingRoute(appRoot) {
  const source = await readFile(path.join(appRoot, 'client', 'src', 'App.tsx'), 'utf8')
    .catch(() => null);
  if (!source || !source.includes('<ToCLandingView')) return null;
  const literal = /const LANDING_VIEW = \{([\s\S]*?)\n\}/u.exec(source)?.[1];
  if (!literal) return null;
  const id = /\bid:\s*'([^']+)'/u.exec(literal)?.[1];
  const route = /\bpath:\s*'([^']+)'/u.exec(literal)?.[1];
  if (!id || !route) return null;
  return { viewId: id, route, viewType: null };
}

// `viewRoutePaths` 是 forge 里那个唯一的解析器,`scaffold` 用它决定 App.tsx 挂哪些
// `<Route>`。这里按 id 取回同一份答案。
async function declaredRoutePaths(views) {
  try {
    const forge = await forgeRoot();
    const { viewRoutePaths } = await import(
      pathToFileURL(path.join(forge, 'scripts', 'lib', 'contract-commands.mjs')).href);
    return viewRoutePaths(views).paths;
  } catch {
    return new Map((views ?? [])
      .filter(view => view?.id && typeof (view.route ?? view.path) === 'string')
      .map(view => [view.id, view.route ?? view.path]));
  }
}

export async function routesFor(appRoot) {
  const contractPath = path.join(appRoot, 'industry', 'final-app-definition.json');
  const contract = JSON.parse(await readFile(contractPath, 'utf8'));
  const views = contract?.app?.views ?? contract?.views ?? [];
  // forge 自己的路由解析:接受得了的 route 按声明走,接受不了的按它实际回落到的路径走。
  // 拿不到 forge(单独把一个 app 目录交给 judge 的场景)就退回旧读法 —— 少一层修正,
  // 不是多一层错误。
  const resolved = await declaredRoutePaths(views);
  const routes = [];
  // First, because it is the page a visitor opens first and `worst` reads in order.
  const landing = await synthesizedLandingRoute(appRoot);
  if (landing) routes.push(landing);
  const walk = list => {
    for (const view of list ?? []) {
      if (view?.id) {
        // 声明的 route,但只在编译器真的接受了它的时候。
        //
        // `final-app-definition.json` 存的是**声明**,不是**兑现**:`viewRoutePaths` 会
        // 拒绝一部分 route(带参数的、以 `/` 结尾的、非 ascii 段的、和别人撞了的),被拒的
        // 那一条回落到 `/<id>`,而定义文件里那个字段原样留着。于是这里读 `view.route`
        // 就等于按一个 App.tsx 从来没挂过的地址去开页面。
        //
        // 实测:一个 payload 写 `route: "/products/:id"` 的 EntityDetail —— routeRefusal
        // 判「is parameterised, which no gate can check as a destination」,App.tsx 挂的是
        // `/product-detail` 与 `/product-detail/:record`,产品本身完全正常;而 judge 去开
        // `/products/:id`,四个视口各报一条 `routing` blocker,`judge --url` 退出 1。
        // 页面没坏,坏的是这里读了一个被否决的声明。
        //
        // 用 forge 自己那个解析器,不再在这里抄一遍规则 —— `contract-commands.mjs` 的注释
        // 把理由写在那儿了:「Both keys resolve here, to the same string, so there is
        // nothing for a second copy of the rule to disagree with.」
        const route = resolved.get(view.id) ?? view.path ?? `/${view.id}`;
        // A contract View that already declares this id or this path is the page; the
        // synthesized entry would be a second measurement of one surface under two names,
        // which double-counts it in `expected` and in the app score's mean.
        if (!landing || (view.id !== landing.viewId && route !== landing.route)) {
          routes.push({
            viewId: view.id, route, viewType: view.type ?? view.archetype ?? null,
            systemResource: view.systemResource ?? null,
          });
        }
      }
      walk(view.views ?? view.children);
    }
  };
  walk(views);
  return routes;
}

export async function settle(page) {
  // The surface marker, then a frame. `networkidle` is the reflex and the wrong wait
  // here: a dev server holds an HMR socket open, so idle never arrives and every page
  // pays the full timeout. The marker is the app saying it rendered.
  // The view root first, the shell only as a fallback. `main` is painted by the shell before
  // the view's own chunk has arrived, and a view that imports a heavy library (a map pulls
  // maplibre-gl) is still in flight when `main` resolves: measured on a flood map, the same
  // map view scored 65 (11% ink, largest text 16px — the shell's) on the first viewport and
  // 100 on the next, where the chunk was already cached. The race is the judge's, not the page's.
  // The sign-in door is the third page the app can answer with, and it carries none of the
  // markers above — no view, no empty state, not even `main`. Measured (2026-09-07, a
  // 38-entity hotel build): both D0 probes of `smoke` end on `/sign-in`, and each paid
  // 8s + 2s here waiting for a view that was never coming — 20s of a 72s run, 22 of the
  // door's 23s. `[data-eval-signin]` is that page saying it rendered (`ready`, or
  // `unavailable` when the accounts file is missing), the same way `[data-view-id]` is a view's.
  // The route-level refusal is the fourth: `ViewRenderer` answers a role that may not open a
  // route with `[data-route-denied]` and no view underneath it, and `smoke`'s refusal flow
  // paid the full 8s there (measured 9.6s for a flow whose real work is under 2s).
  await page.waitForSelector(
    '[data-view-id], [data-empty-state], [data-eval-signin], [data-route-denied]', { timeout: 8000 },
  )
    .catch(() => page.waitForSelector('main', { timeout: 2000 }).catch(() => {}));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Web fonts change every measurement on this page — type size, clipping, control
  // width. Measuring before they land grades the fallback font.
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  // Then the loading state. `[data-view-id]` and `main` are both present while a view is
  // still fetching -- the skeleton renders inside them -- so the marker wait above
  // returns on a page that has not drawn its content yet, and one measured there reports
  // an empty surface and 100% dead space. `aria-busy` is the app saying so itself, and
  // it is a standard attribute rather than a class name this pass would have to track.
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 6000 })
    .catch(() => {});
  // Remote images decode after first paint, and an image measured mid-flight reports
  // `complete === false` -- indistinguishable, to a naive probe, from a 404. Bounded
  // rather than unbounded: a genuinely hung image must not cost the whole budget, and
  // the probe reports whatever is still pending separately so nothing is guessed.
  await page.evaluate(() => {
    const pending = Array.from(document.images).filter(image => !image.complete);
    if (pending.length === 0) return undefined;
    return Promise.race([
      Promise.all(pending.map(image => new Promise(resolve => {
        image.addEventListener('load', resolve, { once: true });
        image.addEventListener('error', resolve, { once: true });
      }))),
      new Promise(resolve => { setTimeout(resolve, 2500); }),
    ]);
  }).catch(() => {});
}


// Which persona to browse each View as.
//
// The judge used to open every route as whatever persona the app lands on, and on a
// product whose request separates duties that is most of the product ungraded: measured
// on the 59-module hotel PRD, 酒店管理员 can open 23 of 60 pages, so 60 of 120
// view x viewport observations came back `access-denied` and the headline score described
// the 38% of the console one role happens to see.
//
// The grants are not re-derived here. The role shapes in a contract are a list *or* a map,
// with per-entity objects that carry their verbs at two different depths, and every reader
// that reimplemented that reading has had a bug in it. The app already answers the
// question — `useActor` computes `visibleViewIds` and the rail renders one
// `[data-view-target]` per entry — so this asks the running product instead: one page load
// per persona, then each View is graded as the first persona whose navigation lists it.
//
// A View no persona lists still comes back `access-denied` and is still reported. This
// widens what can be measured; it never hides what cannot.
export const PERSONA_KEY = 'manus-test-persona';
// The exact string `actor.tsx`'s own `switchTo` writes, and the exact string `main.tsx`
// forwards as `x-manus-test-persona`. The bare id looks right and is not: it binds
// nothing, the server keeps answering as the default role, and every page still renders —
// as the default role's projection, under another role's name. Caught here only because
// the write is verified against `[data-active-role]` afterwards.
export const personaValue = id => `persona-${id}:${id}`;

export async function personasFor(appRoot) {
  const contract = JSON.parse(await readFile(
    path.join(appRoot, 'industry', 'final-app-definition.json'), 'utf8'));
  // Three shapes reach this, and the wrong reading of the third is silent. A compiled
  // contract writes `roles: { defaultRole, roles: { <id>: {...} } }` — an *envelope*, not
  // a role map — so `Object.keys` on it returns `['defaultRole', 'roles']` and the judge
  // browses as two personas that do not exist. It was caught only because the binding is
  // asserted below rather than assumed; without that assert every page would have been
  // graded as the default role while the report claimed otherwise.
  const declared = contract?.app?.roles ?? contract?.roles ?? [];
  const map = !Array.isArray(declared) && declared?.roles && typeof declared.roles === 'object'
    ? declared.roles
    : declared;
  const ids = Array.isArray(map)
    ? map.map(role => role?.id ?? role?.name).filter(Boolean)
    : Object.keys(map ?? {});
  // The role the app actually lands on goes first, so a View open to everybody is graded
  // as the persona a reader would really be looking at it as.
  const fallback = !Array.isArray(declared) ? declared?.defaultRole ?? null : null;
  const unique = [...new Set(ids.map(String))];
  return fallback && unique.includes(fallback)
    ? [fallback, ...unique.filter(id => id !== fallback)]
    : unique;
}

// `sessionStorage` belongs to an origin, and a fresh tab is on `about:blank`, which has
// none — the write throws there and the persona silently stays whatever the app defaults
// to. So every page is landed on the app once before anything is written to it, and the
// write is followed by a real navigation, which is what re-reads the key.
export async function primeOrigin(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
}

/**
 * 这份构建的评测账号表,或 `null`。
 *
 * `evalAccess` 不在 `projectContract` 的白名单上,所以它只活在服务端读的 `domain-plan.json`
 * 里 —— 契约文件里找不到它。口令留在这台机器上:驱动和服务端在同一台机器上,读的是同一个
 * 运行根,而浏览器拿到的只有登录接口换回来的那张票。
 */
export async function evalCredentialsFor(appRoot) {
  const plan = await readFile(path.join(appRoot, 'industry', 'domain-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
  const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
  // 一个账号可以带自己的口令(`evalAccess.accounts[].passcode`),没带的落回共享口令。
  // 只认共享口令时,凡首个账号带私有口令的角色(请求正文公布的业务凭据,如 admin/Fmg12345)
  // 都会拿共享口令去登录,401 之后整轮按 persona-unbound 报 —— smoke 的三条变更、judge 的
  // 每一页都在未登录身份下量。所以逐角色记「有效口令」,共享口令仍是没带私有口令账号的答案。
  if (accounts.length === 0) return null;
  const byRole = new Map();
  const passcodeByRole = new Map();
  for (const account of accounts) {
    if (typeof account?.role !== 'string' || typeof account?.identifier !== 'string') continue;
    const own = typeof account.passcode === 'string' && account.passcode !== ''
      ? account.passcode : (typeof declared?.passcode === 'string' ? declared.passcode : '');
    // 首个账号私有口令而共享口令缺席时,换一个能登得进的同角色账号,而不是记一个空口令。
    if (!byRole.has(account.role) || (!passcodeByRole.get(account.role) && own)) {
      if (!own && byRole.has(account.role)) continue;
      byRole.set(account.role, account.identifier);
      passcodeByRole.set(account.role, own);
    }
  }
  for (const [role, code] of passcodeByRole) if (!code) { byRole.delete(role); passcodeByRole.delete(role); }
  // 第二个因子。共享 `pinHash` 的产品只有 `NOCODE_EVAL_PIN` 一条路(PIN 不在契约里);账号自带
  // `pinHash` 的产品(U31,每个账号一个 PIN)按 identifier 重算 —— `derive` 写散列时用的正是
  // 同一个确定性函数。每个换票点经 `evalPinFor(credentials, role)` 取,不再裸读 `credentials.pin`。
  return byRole.size > 0 ? { passcode: declared?.passcode ?? '', passcodeByRole, byRole, ...evalPinsOf(declared, byRole) } : null;
}

/**
 * 绑一个身份。
 *
 * 两条路,选哪条**由这份构建自己决定**而不是由这里方便决定:声明了评测账号的产品,服务端
 * 已经不认客户端自己拼的 persona 串了(`router.ts` 的 `actorFor`),所以这里必须真的去登录
 * 一次,拿服务端签发的票据。写死老式串在那种产品上的后果是静默的 —— 每个角色都绑不上,
 * 每一页都按未登录身份渲染,而报告照旧逐页给分。这一类「门关了没人告诉驱动」的失败,这个
 * 仓库已经吃过不止一次。
 *
 * 返回值仍然是「写进去了没有」,调用方原有的断言(读 `[data-active-role]` 核对)一个字不用改,
 * 于是接口格式写错会被那道断言当场抓住,而不是变成一份好看的报告。
 */
export async function setPersona(page, persona, credentials = null, report = null) {
  const identifier = credentials?.byRole.get(persona) ?? null;
  if (identifier) {
    // 为什么带一个 `report`:失败的两种原因在页面上长得一模一样,而它们该被读成完全不同的
    // 两件事。口令不对是产品的门有问题;**429 是这条流水线自己太快** —— 服务端有登录限流,
    // 一轮里连跑几次 `smoke`(或者先手工探一遍再跑)就会撞上它,之后每个角色都绑不上,
    // 而报告写的是 `persona-unbound`「signing in did not take effect」,读起来像产品坏了。
    // 实测撞到过一次,先怀疑了授权、种子和 subject 绑定三处,最后是 429。
    const outcome = await page.evaluate(async ([key, identifierValue, passcode, pin]) => {
      try {
        const response = await fetch('/api/trpc/manusDomain.evalSignIn', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          // superjson 的传输格式:输入包一层 `json`。答复同样包着,所以下面两种深度都读。
          body: JSON.stringify({ json: { identifier: identifierValue, passcode, ...(pin ? { pin } : {}) } }),
        });
        if (!response.ok) return { bound: false, status: response.status };
        const body = await response.json();
        const session = body?.result?.data?.json?.session ?? body?.result?.data?.session ?? null;
        if (typeof session !== 'string' || !session) return { bound: false, status: response.status };
        sessionStorage.setItem(key, session);
        return { bound: sessionStorage.getItem(key) === session, status: response.status };
      } catch (error) { return { bound: false, status: 0, why: String(error?.message ?? error) }; }
    }, [PERSONA_KEY, identifier, credentials.passcodeByRole?.get(persona) ?? credentials.passcode, evalPinFor(credentials, persona)])
      .catch(error => ({ bound: false, status: 0, why: String(error?.message ?? error) }));
    report?.(outcome);
    return outcome.bound === true;
  }
  return page.evaluate(([key, value]) => {
    try { sessionStorage.setItem(key, value); return sessionStorage.getItem(key) === value; }
    catch { return false; }
  }, [PERSONA_KEY, personaValue(persona)]).catch(() => false);
}

async function reachByPersona(context, url, personas, onProgress, credentials = null) {
  const reach = new Map();
  const page = await context.newPage();
  try {
    await primeOrigin(page, url);
    for (const persona of personas) {
      let signIn = null;
      const bound = await setPersona(page, persona, credentials, outcome => { signIn = outcome; });
      if (!bound && signIn?.status === 429) {
        onProgress?.(`persona ${persona} was rate-limited by the product's own sign-in throttle `
          + '(HTTP 429) — that is this pass arriving too fast, not a door that does not work');
      }
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => {});
      await settle(page);
      // Asserted, not assumed: an unwritable store would make every persona read as the
      // default one and quietly report the default role's reach as everybody's.
      const active = await page.evaluate(() => document.querySelector('[data-active-role]')
        ?.getAttribute('data-active-role') ?? null).catch(() => null);
      if (!bound || (active !== null && active !== persona)) {
        onProgress?.(`persona ${persona} did not bind (page reports ${active ?? 'nothing'})`);
        continue;
      }
      const ids = await page.evaluate(() => Array.from(
        document.querySelectorAll('[data-view-target]'),
        node => node.getAttribute('data-view-target'),
      ).filter(Boolean)).catch(() => []);
      for (const id of ids) if (!reach.has(id)) reach.set(id, persona);
      onProgress?.(`${persona} reaches ${ids.length} view(s)`);
    }
  } finally {
    await page.close().catch(() => {});
  }
  return reach;
}

// 打不开页面 vs 本来就不该打开。前者让这一轮的分数失去意义，后者不影响。
//
// 匹配的是 Playwright 与浏览器自己吐出来的导航失败字样，不是「skipped 里有东西」——
// 一个角色到不了的视图也会进 `skipped`，而那时的分数是成立的。
function navigationFailures(skipped = []) {
  const NAVIGATION_FAILURE = /net::ERR_|ERR_CONNECTION|page\.goto|Timeout .*exceeded|Target (?:page|closed)|browser has been closed|crashed/iu;
  return (skipped ?? []).filter(entry => NAVIGATION_FAILURE.test(String(entry?.why ?? '')));
}

export async function judge(root, {
  url,
  viewports = ['desktop', 'mobile'],
  shotsDir,
  onProgress,
  routes: routeOverride,
  budgetMs = 240_000,
} = {}) {
  // 视口是名字,不是像素宽度。`--viewports 390,1440` 从前一个都匹配不上,于是每一页都被
  // 跳过,而结果是 `ok` —— 一份没打开过浏览器的绿判决。在启动 Chromium 之前就拒绝,一次
  // 用不了的请求什么都不花,并且把合法的名字说出来。(移植自 final-v4-opus5 9efa6eb9,
  // 那条车道其余部分早已被后来的实现吸收。)
  const unknownViewports = viewports.filter(name => !VIEWPORTS[name]);
  const knownViewports = viewports.filter(name => VIEWPORTS[name]);
  if (knownViewports.length === 0) {
    return {
      status: 'blocked',
      why: `no known viewport in [${viewports.join(', ')}] — expected names, not widths: `
        + `${Object.keys(VIEWPORTS).join(', ')}`,
      unknownViewports,
    };
  }
  const appRoot = resolveAppRoot(root);
  // 读一次。没有声明评测账号就是 `null`,下面每一处 `setPersona` 都退回老路。
  const credentials = await evalCredentialsFor(appRoot);
  const started = process.hrtime.bigint();
  const elapsed = () => Number(process.hrtime.bigint() - started) / 1e6;

  const chromium = await loadChromium();
  const routes = routeOverride ?? await routesFor(appRoot);
  if (routes.length === 0) return { status: 'blocked', why: 'no views in the compiled contract' };

  const browser = await chromium.launch({
    executablePath: await executablePath(),
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-color-profile=srgb'],
  });
  const probe = probeSource();
  const entries = [];
  const timings = [];
  const skipped = [];
  // Discovered once, on the first viewport's context, and reused: which persona each View
  // is open to does not change with the window width.
  let reach = null;
  try {
    for (const name of knownViewports) {
      const viewport = VIEWPORTS[name];
      const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
      if (reach === null) {
        reach = await reachByPersona(
          context, url, await personasFor(appRoot), onProgress, credentials);
      }
      const page = await context.newPage();
      await primeOrigin(page, url);
      // A page error is a finding, not a crash: a view that throws still has to be
      // reported as a view that throws rather than taking the pass down with it.
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(String(error?.message ?? error).slice(0, 200)));
      for (const { viewId, route, viewType, systemResource } of routes) {
        if (elapsed() > budgetMs) {
          // Silence about what was dropped is how a partial pass gets read as a clean
          // one. Named here and carried into the result.
          skipped.push({ viewId, viewport: name, why: 'budget' });
          continue;
        }
        const before = elapsed();
        try {
          const persona = reach?.get(viewId) ?? null;
          if (persona) await setPersona(page, persona, credentials);
          await page.goto(new URL(route, url).href, { waitUntil: 'domcontentloaded', timeout: 15_000 });
          await settle(page);
          const observation = await page.evaluate(probe);
          observation.pageErrors = pageErrors.splice(0);
          if (name === 'desktop') observation.zoom200 = await measureZoom200(page);
          entries.push({
            viewId, viewport: name, route, viewType, systemResource, observation,
            persona: reach?.get(viewId) ?? null,
          });
          if (shotsDir) {
            const file = path.join(shotsDir, `${viewId}.${name}.png`);
            await mkdir(path.dirname(file), { recursive: true });
            await page.screenshot({ path: file, animations: 'disabled', timeout: 15_000 })
              .catch(() => {});
          }
        } catch (error) {
          skipped.push({ viewId, viewport: name, why: String(error?.message ?? error).slice(0, 160) });
        }
        timings.push({ viewId, viewport: name, ms: Math.round(elapsed() - before) });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const verdict = scoreApp(entries);
  return {
    // 量到的数,不只是「有没有问题」。
    //
    // 对比度这个流程**一直在量**(`visual-probe.mjs` 的 `contrastRatio`,按 WCAG AA 判),
    // 而两份连着的验收都写着「未用对比度测量器取得精确比值」—— 因为通过的时候这些数一个都
    // 没出现在交出去的东西里,只有不通过时才变成一条 finding。评审于是自己没法确认,只能记
    // 「Not verified」,而那和「不合格」在分数上离得很近。
    //
    // 所以合格也要把数报出来:最差比值、量了多少段文字、200% 缩放在哪几页测过、结论是什么。
    accessibility: accessibilitySummary(entries),
    // 一次**打不开页面**的跳过，和一次「这个角色本来就到不了这个视图」的跳过，是两件事。
    //
    // 这一行原先只在一条都没测到时才判 blocked，于是一次中途掉线的运行照样报 `ok` 和一个分数：
    // 实测一份产品 `coverage {measured: 12, expected: 44}`，32 个组合全部是
    // `net::ERR_CONNECTION_REFUSED`（预览服务器被端口争抢挤掉），mobile 与 compactMobile
    // 一条观测都没有，而 `score` 是 **100**、`findings` 是空的。没被打开的那 32 页，正是最
    // 可能有问题的 32 页 —— 这就是 `absence-of-evidence-false-green` 那一族，只不过发生在
    // 打分层而不是采集层。`coverage.skipped` 一直把原因逐条写着，只是没有人读它。
    //
    // 只认导航失败。角色到不了的视图照旧是合法跳过，分数照旧成立 —— 那种跳过的 `why` 里
    // 不会出现下面这些字样。
    // 一页都没量到就是 `blocked`,不管怎么发生的。原先挂在 `skipped` 上:一轮把每一页都丢掉
    // 却没记下原因的运行会报 `ok`。
    status: navigationFailures(skipped).length > 0 ? 'incomplete'
      : entries.length === 0 ? 'blocked' : 'ok',
    ...(navigationFailures(skipped).length > 0 ? { incomplete: {
      measured: entries.length - verdict.unmeasured.length,
      expected: routes.length * knownViewports.length,
      why: '这一轮有页面打不开，分数是按打得开的那些算的。先确认 `preview` 还在服务，再重跑 —— '
        + '没被打开的页面正是最可能有问题的页面。',
      failures: navigationFailures(skipped).slice(0, 6),
    } } : {}),
    appRoot,
    url,
    score: verdict.score,
    // The old arithmetic mean, beside the number that replaced it and never instead of it.
    // Two runs recorded either side of that change are only comparable through this field;
    // `score` is the verdict, and a run whose `score` fell while `meanScore` held still is
    // a run whose worst pages got worse. See `scoreApp` for why the mean stopped being it.
    meanScore: verdict.meanScore,
    // Which pages the decile is speaking for. Reported, not a door — the calibration that
    // says why is on `weakViews` in `visual-score.mjs`.
    weakViews: verdict.weakViews,
    // Printed above `byDimension` because it outranks it: a run with anything here has
    // not passed, whatever the score beside it says. `nocode.mjs` reads this to set the
    // exit code; `scoreApp` decides what qualifies.
    disqualifying: verdict.disqualifying,
    byDimension: verdict.byDimension,
    worst: verdict.worst,
    views: verdict.views,
    findings: verdict.findings,
    // Which role's projection this run measured. A comparison between two runs is only
    // a comparison if this matches: different roles see different views and different
    // records, and the app-level number moves with the projection, not with the design.
    roles: verdict.roles,
    // Reported, never inferred, in both directions: a pass that measured 20 of 26 pages
    // is a pass over 20 pages, and the six it did not report are the six most likely to
    // be broken. Two ways to not report one: pages the pass never opened
    // (`skipped`) and pages it opened but caught mid-load (`unmeasured`). The second
    // kind used to be scored as an empty page, which is how a slow fetch became a
    // design finding.
    coverage: {
      measured: entries.length - verdict.unmeasured.length,
      expected: routes.length * knownViewports.length,
      skipped,
      unmeasured: verdict.unmeasured,
      ...(unknownViewports.length > 0 ? { unknownViewports } : {}),
    },
    timings: { totalMs: Math.round(elapsed()), perPage: timings },
  };
}

/**
 * The same verdict, minus what a reader has already been told.
 *
 * A tool result stays in the context of every turn after it, so an oversized one is paid
 * again by every remaining turn — the reason `brief` caps its own term list and `verify`
 * collapses an unchanged gate set. `judge` is the largest single result this flow prints:
 * measured across eight delivered runs, 27 invocations averaging 19,946 bytes, 538KB in
 * total, against 143KB for 34 `verify`s.
 *
 * 58% of it is `views`, and most of that is duplication rather than detail. Each entry
 * repeats its own findings, which `findings` already carries keyed by the same
 * `viewId` + `viewport`; and each carries the `metrics` behind its score, which explain a
 * finding when there is one and are a passing page's raw numbers when there is not.
 *
 * So: every view keeps its id, viewport and score — the coverage claim stays complete and a
 * page that scored is still visibly a page that scored — and the metrics ride along only
 * where something scored against them. Nothing is lost: `writeReport` writes the whole
 * verdict to `.manus/visual-judge.json` first, and `reportPath` names it in the same
 * document. Measured on a six-view run at three viewports: 15,084 bytes to 9,672.
 */
export function trimForPrinting(verdict) {
  if (!verdict || !Array.isArray(verdict.views)) return verdict;
  const flagged = new Set((verdict.findings ?? [])
    .map(finding => `${finding.viewId} ${finding.viewport}`));
  return {
    ...verdict,
    views: verdict.views.map(view => {
      const entry = { viewId: view.viewId, viewport: view.viewport, score: view.score };
      return flagged.has(`${view.viewId} ${view.viewport}`) && view.metrics
        ? { ...entry, metrics: view.metrics }
        : entry;
    }),
    // Said in the document rather than only in this comment: a reader who needs a passing
    // page's numbers has to know they exist and where.
    ...(verdict.reportPath
      ? {
        viewsNote: 'Per-view findings are in `findings` above, keyed by viewId+viewport; '
          + 'metrics are printed only for a view something scored against. Every view\'s full '
          + 'metrics are in `reportPath`.',
      }
      : {}),
  };
}

export async function writeReport(appRoot, verdict) {
  const file = path.join(appRoot, '.manus', 'visual-judge.json');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(verdict, null, 2)}\n`, 'utf8');
  return file;
}
