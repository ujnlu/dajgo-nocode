// Screenshots at the three widths the acceptance rubric names: 390 (phone),
// 768 (tablet) and 1440 (desktop). forge's own browser QA collects 1280/390 and
// judges behaviour; this collects pictures and measures the two things a
// screenshot can be judged on without a model looking at it — horizontal
// overflow and above-the-fold emptiness — so a visual regression has a number
// beside it, not only an opinion.
//
// Runs against an already-running preview. It never starts one: `bench/run.mjs`
// owns that lifecycle, and two owners of the same dev server is how a run ends
// up measuring a port that something else killed.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COLLECTOR = path.resolve(HERE, '../packages/shared/scripts/browser-qa-collector.mjs');

const WIDTHS = [
  { name: 'phone', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'tablet', width: 768, height: 1024, isMobile: false, hasTouch: true },
  { name: 'desktop', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

let FOLD_WORK_SELECTOR, FOLD_PROSE_FLOOR, foldAudit;
let activateScreenshotRole, loadShotsContractExpectations, loadShotsEvalCredentials;
let waitForScreenshotRoleProjection;

const now = () => process.hrtime.bigint();
const msSince = start => Number(now() - start) / 1e6;

function arg(flag, fallback = null) {
  const index = process.argv.indexOf(flag);
  return index === -1 ? fallback : process.argv[index + 1];
}

// `playwright-core` is a dependency of packages/shared, not of the repo root,
// so a plain specifier resolves only for a module living under that directory.
// Try it anyway first — a packaged install may hoist it — then fall back to the
// one place this repo actually keeps it.
async function loadPlaywright() {
  try {
    return await import('playwright-core');
  } catch {
    // playwright-core is CommonJS. Importing its index.js by absolute path skips
    // package resolution, and node's named-export detection does not see through
    // it — `chromium` comes back undefined rather than throwing, which surfaces
    // three frames later as "Cannot read properties of undefined". require() is
    // the honest way to load a CJS package by path.
    const { createRequire } = await import('node:module');
    const require_ = createRequire(import.meta.url);
    const here = path.dirname(new URL(import.meta.url).pathname);
    return require_(path.resolve(here, '../packages/shared/node_modules/playwright-core'));
  }
}

async function launch() {
  const { chromium } = await loadPlaywright();
  return chromium.launch({
    // The same flags forge's own runtime uses. Without --no-sandbox this dies
    // as root in a container with a stack trace that says nothing about why.
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
}

// What a screenshot can be judged on numerically. Two are defects a picture
// shows and a static gate cannot: a page wider than its viewport, and a first
// screen that is mostly nothing.
//
// `foldFill` alone turned out not to be enough, and the run that showed it is worth
// keeping: on the toc-oos app, `/` measured foldFill 0.316 at 1440 with 407 characters
// of text and 10 images — comfortably above any emptiness floor — while forge's browser
// QA failed the same page for carrying no business surface on its first screen. Both
// numbers were right. foldFill counts *painted area*, and an 18-item navigation, a
// display title and one stock photograph paint a great deal of area without a single
// record on it.
//
// So the fold is measured twice. `foldFill` stays, because a genuinely blank page is a
// real defect and it is the only thing that catches one. Beside it now sits forge's own
// fold audit — the *same* `FOLD_WORK_SELECTOR` its collector uses, imported rather than
// restated — which is the mechanism rather than a proxy for it: a first screen with
// business content has a record, a bound field value, a form control or a declared empty
// state on it, and a marketing hero has none of those.
//
// Imported, and a first cut of this file is why. It listed `[data-record-id]`,
// `[data-empty-state]` and `[data-action]` from memory and flagged exactly the two routes
// forge flagged — which read as corroboration and was not. `ToCLandingView` emits
// `data-field-value` on its cards and no `data-record-id` at all, and forge's selector
// includes `data-field-value`: the two checks reached the same verdict through different
// mechanisms, one of which was wrong about why. Restating a predicate is how a
// measurement drifts from the thing it claims to measure; the import cannot.
async function measure(page, width) {
  return page.evaluate(vw => {
    const doc = document.documentElement;
    const scrollWidth = Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0);
    // Elements painting above the fold, ignoring the ones that only carry layout.
    const fold = Math.min(window.innerHeight, 900);
    let painted = 0;
    for (const el of document.querySelectorAll('body *')) {
      const rect = el.getBoundingClientRect();
      if (rect.top >= fold || rect.bottom <= 0 || rect.width <= 0 || rect.height <= 0) continue;
      if (el.children.length > 0) continue;  // leaves only, so a wrapper is not counted twice
      painted += Math.min(rect.width, vw) * Math.min(rect.height, fold - Math.max(0, rect.top));
    }
    return {
      scrollWidth,
      overflowPx: Math.max(0, scrollWidth - vw),
      foldFill: Number((painted / (vw * fold)).toFixed(3)),
      textNodes: document.body?.innerText?.trim().length ?? 0,
      images: document.querySelectorAll('img').length,
      brokenImages: [...document.querySelectorAll('img')]
        .filter(img => img.complete && img.naturalWidth === 0).length,
      consoleReady: true,
    };
  }, width);
}

function normalizedRoutePath(value) {
  const pathname = new URL(value, 'http://shots.local').pathname;
  return pathname.replace(/\/+$/u, '') || '/';
}

export function screenshotRoleForRoute(expectations, route) {
  const routePath = normalizedRoutePath(route);
  const destination = (expectations.navigation ?? []).find(item =>
    normalizedRoutePath(item.routePath ?? `/${item.viewId}`) === routePath);
  return destination?.auditRoles?.[0]
    ?? destination?.roles?.[0]
    ?? expectations.defaultRole
    ?? expectations.roles?.[0]
    ?? null;
}

async function main() {
  // The collector is a large module and this pulls two exports out of it. Loaded here
  // rather than at import time so `--help` and an argument error stay instant.
  ({
    FOLD_WORK_SELECTOR,
    FOLD_PROSE_FLOOR,
    activateRole: activateScreenshotRole,
    foldAudit,
    loadContractExpectations: loadShotsContractExpectations,
    loadEvalCredentials: loadShotsEvalCredentials,
    waitForRoleProjection: waitForScreenshotRoleProjection,
  } = await import(COLLECTOR));
  const base = arg('--url');
  const appRoot = arg('--app');
  const outDir = arg('--out');
  const routes = (arg('--routes') ?? '/').split(',').map(route => route.trim()).filter(Boolean);
  if (!base || !appRoot || !outDir) {
    console.error('usage: node bench/shots.mjs --url http://127.0.0.1:PORT --app APPDIR --out DIR [--routes /,/a,/b]');
    process.exit(2);
  }
  await loadShotsEvalCredentials(appRoot);
  const expectations = await loadShotsContractExpectations(appRoot);
  await mkdir(outDir, { recursive: true });
  const started = now();
  const browser = await launch();
  const report = { schemaVersion: 1, url: base, routes: [], widths: WIDTHS.map(w => w.width) };
  try {
    for (const viewport of WIDTHS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        isMobile: viewport.isMobile,
        hasTouch: viewport.hasTouch,
        deviceScaleFactor: 1,
      });
      for (const route of routes) {
        const page = await context.newPage();
        const consoleErrors = [];
        page.on('console', message => {
          if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
        });
        page.on('pageerror', error => consoleErrors.push(String(error?.message ?? error).slice(0, 300)));
        const target = new URL(route, base).toString();
        const role = screenshotRoleForRoute(expectations, route);
        const routeStart = now();
        let entry = { route, viewport: viewport.name, width: viewport.width, role };
        try {
          await page.goto(target, { waitUntil: 'networkidle', timeout: 30_000 });
          if (role) {
            const activated = await activateScreenshotRole(page, role);
            if (!activated) throw new Error(`could not activate screenshot role ${role}`);
            // A protected login enters at `/`; an open demo switch stays on the current
            // page. Navigate explicitly in both cases so the picture always names the
            // requested route rather than whichever screen performed authentication.
            await page.goto(target, { waitUntil: 'networkidle', timeout: 30_000 });
            await waitForScreenshotRoleProjection(page, role);
          }
          // The renderer fetches its records after mount; a shot taken at
          // networkidle alone catches skeletons on the slower routes.
          await page.waitForTimeout(600);
          const finalUrl = page.url();
          const activeRole = await page.locator('[data-active-role]').first()
            .getAttribute('data-active-role').catch(() => null);
          if (normalizedRoutePath(finalUrl) !== normalizedRoutePath(target)) {
            throw new Error(`screenshot route redirected to ${finalUrl}`);
          }
          if (role && activeRole !== role) {
            throw new Error(`screenshot role is ${activeRole ?? 'missing'}, expected ${role}`);
          }
          const metrics = await measure(page, viewport.width);
          // forge's own fold audit, on forge's own selector, at this width. `hasWork` is
          // the criterion; `proseCharacters` is what lets a legitimate reading page — a
          // help article, a story — clear the same bar without a record on it.
          const fold = await foldAudit(page, FOLD_WORK_SELECTOR);
          const slug = route.replace(/[^a-z0-9]+/giu, '-').replace(/^-|-$/gu, '') || 'root';
          const file = path.join(outDir, `${viewport.width}-${slug}.png`);
          await page.screenshot({ path: file, fullPage: false });
          entry = {
            ...entry, ...metrics,
            activeRole,
            finalUrl,
            foldWork: fold.hasWork,
            foldProse: fold.proseCharacters,
            foldFloor: FOLD_PROSE_FLOOR,
            shot: file,
            ms: Math.round(msSince(routeStart)),
          };
        } catch (error) {
          entry = { ...entry, error: String(error?.message ?? error).slice(0, 300) };
        }
        if (consoleErrors.length > 0) entry.consoleErrors = consoleErrors.slice(0, 5);
        report.routes.push(entry);
        await page.close();
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  report.totalMs = Math.round(msSince(started));
  await writeFile(path.join(outDir, 'shots.json'), `${JSON.stringify(report, null, 2)}\n`);
  const overflowing = report.routes.filter(r => (r.overflowPx ?? 0) > 0);
  const thin = report.routes.filter(r => r.foldFill !== undefined && r.foldFill < 0.12);
  const noSurface = report.routes.filter(r => r.foldWork === false
    && (r.foldProse ?? 0) < (r.foldFloor ?? FOLD_PROSE_FLOOR));
  const errored = report.routes.filter(r => r.error || r.consoleErrors);
  console.log(JSON.stringify({
    shots: report.routes.filter(r => r.shot).length,
    totalS: Number((report.totalMs / 1000).toFixed(1)),
    overflow: overflowing.map(r => `${r.width}${r.route}=${r.overflowPx}px`),
    thinFold: thin.map(r => `${r.width}${r.route}=${r.foldFill}`),
    noBusinessSurface: noSurface.map(r => `${r.width}${r.route}`),
    errors: errored.map(r => `${r.width}${r.route}`),
    out: outDir,
  }));
}

main().catch(error => {
  console.error(String(error?.stack ?? error));
  process.exit(1);
});
