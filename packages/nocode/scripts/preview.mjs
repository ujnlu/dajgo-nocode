// The "open the site" step the user asked for explicitly: dajgo-nocode's 5-minute
// budget excludes browser QA, but not having a running preview at the end of it
// defeats the point. Delegates to forge's own preview lifecycle by direct import
// rather than a subprocess — this one piece of forge is generic dev-server plumbing
// (port announcement, collision handling, process-group teardown) for the one
// template both skills' apps are built from, not compiler logic, so importing it
// carries none of the re-derivation risk `scripts/lib/assets.mjs` documents for the
// scaffold/contract compiler.
import path from 'node:path';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolveAppRoot } from './lib/app-root.mjs';
import { forgeRoot } from './lib/assets.mjs';
import { openInBrowser } from './lib/open-browser.mjs';
import { evalAccessPins } from './lib/eval-access-pins.mjs';

/** Where the running dev server is recorded, relative to the run root. */
export const PREVIEW_RECORD_PATH = 'forge/preview.json';

// `dataDir` and `seed` are how a two-product request ends up with one backend. Both
// roots point at the same directory; exactly one of them seeds it. Without them the two
// halves are two databases that agree at t=0 and diverge on the first booking, which is
// what `two-products.mjs`'s `shared` used to promise away.
// `open` 是这条命令的最后一步：地址核实过是这个 app 的之后，交给用户的默认浏览器，
// 不等谁去点。它从不让 preview 失败，只在返回体的 `browser` 里说打开了没有。
export async function preview(root, {
  onProgress, dataDir = null, seed = true, preferredPort, open = 'host', openUrl = openInBrowser,
} = {}) {
  const appRoot = resolveAppRoot(root);
  const forge = await forgeRoot();
  const { startPreview } = await import(path.join(forge, 'scripts/preview.mjs'));
  // This root's own last server, before starting its next one.
  //
  // Two dev servers for one app is never the thing anybody asked for, and the record to
  // stop the old one has been sitting in `forge/preview.json` all along — it was only
  // ever read by `redomain`, where the app is about to move aside. So an ordinary
  // re-preview leaked a process every time, each holding a port out of the twenty that
  // `scanForPort` will try. Reported from a Mac after enough of them accumulated:
  // `PREVIEW_SERVER_EXITED ... No available port found starting from 4310`, on a machine
  // whose only fault was having previewed twenty times.
  //
  // The two-product split is not this case and is not disturbed: it is two *roots*
  // sharing one `--data-dir`, so each keeps its own record and its own server.
  const reclaimed = await stopRecordedPreview(root, {
    onProgress,
    why: 'it is being replaced by this one',
  }).catch(() => null);
  onProgress?.('starting the dev server');
  const started = await startPreview(appRoot, { dataDir, seed, preferredPort }).catch(async error => {
    throw await portExhaustionAdvice(error) ?? error;
  });
  // 交出这个地址之前，先确认它服务的是**这个** app。
  //
  // `startPreview` 交还的是它请求的端口，不是它守住的端口。一台跑着多个会话的机器上，进程
  // 起来、绑上、随后死掉，端口被别人接管——而记录里 `shifted: false`、URL 照旧写着那个端口。
  // 之后每一道浏览器判据都对着**别人的产品**打分，且没有任何一处会说话。
  //
  // 实测（2026-09-05）：`judge --url` 给出 55 分和 8 条 emptyState，查下来那个端口上跑的是
  // `/tmp/nocode-eval-run/` —— 一个并行会话的产品。换端口重启并核对身份后，真实分数是 100。
  // 两个数都「成功」，只有一个是关于这个产品的。
  //
  // 判据是端口上的监听进程：要么就是我们刚起的那个 pid，要么它的当前目录就是这个 appRoot。
  // 两条都不成立时这个地址不是我们的，硬失败——一个错的地址比没有地址更坏，因为它会一路
  // 绿着走完剩下的门。`lsof` 不在时说「没核实」，不说「核实过了」。
  const identity = await confirmServesThisApp(appRoot, started);
  if (identity.status === 'foreign') {
    throw new Error(
      `PREVIEW_URL_NOT_THIS_APP: ${started.url} is served by pid ${identity.pid} whose working `
      + `directory is ${identity.cwd ?? '(unreadable)'}, not ${appRoot}.\n\n`
      + 'The server this run started is gone and something else holds that port. Every browser gate '
      + 'pointed at this URL would grade that other product. Start again on a free port '
      + '(`preview <root> --port <n>`), or stop the process above.',
    );
  }
  // 一扇要口令的门，打开的地址就是门本身，账号已经填在里面。
  //
  // 原来打开的是根地址。声明了评测账号的产品在根地址上是一页空的登录框，口令和账号名只
  // 躺在这条命令的返回体里 —— 而返回体是给模型看的，用户看不到。一次实测里模型读完直接去跑
  // 下一步，用户看到的只有「现在启动预览服务」，然后是登录页和一个不知道该填什么的框。
  // 让页面自己带上凭据（`?identifier=&passcode=`，登录页读它来预填），就不再需要谁来转述。
  const door = await doorFor(appRoot);
  const signInUrl = signInUrlFor(started.url, door);
  const target = signInUrl ?? started.url;
  // `browserUrl` 记下来，`nocode open <root>` 兜底时读的就是它。
  await recordPreview(root, { appRoot, dataDir, ...started, servedBy: identity, browserUrl: target });
  const browser = await browserHandoff(target, open, openUrl);
  if (browser.opened) onProgress?.(`opened ${target} in the default browser via ${browser.via}`);
  return {
    status: 'ok', appRoot, dataDir: dataDir ?? null, seeded: seed,
    ...(reclaimed ? { reclaimed } : {}), ...started,
    // 交出去的地址核实过没有，以及为什么。`unverified` 不是 `ok` 的同义词。
    servedBy: identity,
    // 用户的浏览器里已经开着这个地址了吗。`opened: false` 带着原因——没有显示器的机器上
    // 这不是缺陷；此时若手头有浏览器工具，导航到 `browser.url` 是同一件事的另一条路。
    browser,
    staticGates: await staticGateState(root),
    records: await seedPlanState(appRoot),
    ...(door.signIn
      ? {
        signIn: {
          ...door.signIn,
          // 带着账号和口令的登录页地址：交给用户的那一个。其余账号共用同一个口令。
          url: signInUrl,
          note: `${door.signIn.note} \`signIn.url\` is the sign-in page with `
            + `\`${door.signIn.prefill ?? door.signIn.accounts[0].identifier}\`, the account this `
            + 'contract grants the most, and the passcode already filled in; every '
            + 'account above uses the same passcode. It is the link to open and to hand over.',
        },
      }
      : {}),
  };
}

/**
 * Who opens the URL, in order: the host app first, the system browser only as the fallback.
 *
 * 宿主（Verdent 这类带内置浏览器的 app）有自己的 `open_in_browser` 工具，能把页面开在 app
 * 里面；那是模型才能调的工具，脚本调不到。所以默认（`'host'`）这里**不开**，把地址和一句
 * 「先调宿主的 open_in_browser，不行再 `nocode open <root>`」交回去。`true`（`--open`）是
 * 没有宿主工具时直接开系统浏览器；`false`（`--no-open`）是批处理和二号根用的。
 *
 * @returns {Promise<{ opened: boolean, url: string, via?: string, deferredTo?: string, reason?: string }>}
 */
export async function browserHandoff(url, open, openUrl = openInBrowser) {
  if (open === false) return { opened: false, url, reason: '--no-open' };
  if (open === true) {
    const result = await openUrl(url).catch(error => ({ opened: false, reason: error.message }));
    return { ...result, url };
  }
  return {
    opened: false,
    url,
    deferredTo: 'host',
    reason: 'not opened here: open it inside the host app first — call the host\'s `open_in_browser` '
      + 'tool with this `url`. If the host has no such tool or it fails, `nocode open <root>` '
      + 'launches the system browser on the same address.',
  };
}

/**
 * The fallback: open the address the last `preview` recorded, in the system browser.
 * `--url` overrides it. Blocked, not thrown, when nothing is recorded or the launcher
 * could not start — the caller still holds the URL either way.
 */
export async function openPreview(root, { url = null, openUrl = openInBrowser } = {}) {
  const record = await recordedPreview(root);
  const target = url ?? record?.browserUrl ?? record?.url ?? null;
  if (!target) {
    return {
      status: 'blocked',
      reason: 'no running preview is recorded for this root — `nocode preview <root>` starts one '
        + 'and records its address; `--url <address>` opens an address directly.',
    };
  }
  const result = await openUrl(target).catch(error => ({ opened: false, reason: error.message }));
  return { status: result.opened ? 'ok' : 'blocked', url: target, ...result };
}

/**
 * 这扇门后面授权最宽的那个账号 —— 预填进地址的就是它。
 *
 * 账号名单按标识排序,而排在最前面的那个和「打开就看得见这个产品」没有任何关系。实测于 38
 * 实体的宴秘书酒店台:名单首位是 `analyst`,它被授权 8 个实体、17 个动词,而同一扇门里的
 * `hotel-admin` 是 38 个实体、83 个动词。交出去的地址预填了前者,于是接手的人打开产品,
 * 62 个页面里有五十几个对他是空的或者进不去 —— 产品是对的,链接选错了人。
 *
 * 广度按契约自己的授权数,不按名字:`access: '*'` 排最前,其次是被授权的实体数,再次是动词数。
 * 并列时保持名单原序(稳定排序),所以每个角色一样宽的产品逐字符不变。
 * 不用 `defaultRole`:那是**未登录**访客的地板,而它恰恰不该是管理员(`derive` 为此报 block)。
 */
export function broadestAccount(accounts, policies) {
  const byRole = new Map((policies ?? [])
    .filter(policy => policy?.kind === 'role' && policy.id)
    .map(policy => [policy.id, policy.definition ?? {}]));
  const breadth = account => {
    const definition = byRole.get(account?.role);
    if (!definition) return [0, 0, 0];
    if (definition.access === '*') return [1, Infinity, Infinity];
    const grants = definition.entities && typeof definition.entities === 'object' ? definition.entities : {};
    let verbs = 0;
    for (const grant of Object.values(grants)) {
      if (!grant || typeof grant !== 'object') continue;
      for (const verb of ['read', 'create', 'update', 'delete']) if (grant[verb]) verbs += 1;
    }
    return [0, Object.keys(grants).length, verbs];
  };
  let best = null;
  let bestScore = null;
  for (const account of accounts ?? []) {
    if (!account?.identifier) continue;
    const score = breadth(account);
    // 严格大于才换人 —— 并列时先来的留着,名单原序就是这里的 tie-break。
    if (!bestScore || score[0] > bestScore[0]
      || (score[0] === bestScore[0] && score[1] > bestScore[1])
      || (score[0] === bestScore[0] && score[1] === bestScore[1] && score[2] > bestScore[2])) {
      best = account;
      bestScore = score;
    }
  }
  return best;
}

/**
 * The sign-in page with the broadest evaluation account filled in, or null when the product
 * has no such door. Pure; the page reads `identifier` and `passcode` off its query string.
 * `signIn.prefill` is what `doorFor` chose; a door assembled without one keeps the first
 * account, so a hand-built door answers exactly what it answered before.
 */
export function signInUrlFor(url, door) {
  const signIn = door?.signIn;
  const chosen = signIn?.accounts?.find(account => account?.identifier === signIn?.prefill)
    ?? signIn?.accounts?.[0];
  if (!signIn?.passcode || !chosen?.identifier || !/^https?:\/\//u.test(String(url ?? ''))) return null;
  const query = new URLSearchParams({ identifier: chosen.identifier, passcode: signIn.passcode });
  return `${String(url).replace(/\/+$/u, '')}${signIn.path ?? '/sign-in'}?${query.toString()}`;
}

// 这个地址背后的静态门跑过没有 —— 说在交出地址的这一刻，而不是每轮都进上下文的 SKILL.md 里。
//
// `preview` 现在排在 `fixtures` 之前，不只是 `verify` 之前。它读不到静态门写的任何东西，
// 也读不到种子计划 —— 排在这两个后面都是顺序不是依赖。排在 `verify` 后面实测让等的人多等
// 3m15s（162 次记录的中位数）；排在 `fixtures` 后面，一次交付里 `scaffold` 收工到 URL 交出
// 之间是 6m02s，全部是那一轮**可选的** fixture 审校。
//
// 代价有两条，两条都必须在交出地址时说出来：
//
//   1. 这个 URL 可以服务一个 `verify` 正要拒绝的页面 —— dev server 不做 typecheck。那正是
//      提前的意义：域模型错了，人五秒就看出来，静态门要几分钟才走到。
//   2. 这个 URL 先服务一个**没有行**的产品。种子计划由 `fixtures --apply` 写，写完它自己调
//      `seedState(apply)` 把差额补进 `.data/app.sqlite`，跑着的 dev server 不重启就服务到
//      （`smoke` 的 seedReplay 走的是同一条路）。所以行会到，只是晚几十秒。
//
// 少说第二句的代价和少说第一句一样具体：看页面的人会把满屏空列表读成产品坏了，而它只是
// 还没播种。`records` 就是第二句。
//
// 判据是这个根自己的 ledger：最后一次 `verify` 之后有没有再改过东西。拿不到 ledger 时说
// `unknown`，不说 `verified` —— 见 `confirmServesThisApp` 上面那段的同一条理由。
const MUTATING = new Set(['scaffold', 'redomain', 'derive', 'extend', 'render', 'fixtures', 'repair', 'guard-pages']);

export async function staticGateState(root) {
  const unverified = note => ({ verified: false, note });
  let stages;
  try {
    const { parseLedger, logPath } = await import('./flow-log.mjs');
    stages = parseLedger(await readFile(logPath(root), 'utf8'));
  } catch {
    return { verified: null, note: 'No ledger to read, so this URL is not known to be verified. Say so when you hand it over.' };
  }
  let lastVerify = -1;
  for (let index = 0; index < stages.length; index += 1) if (stages[index].command === 'verify') lastVerify = index;
  if (lastVerify < 0) {
    return unverified('The static gates have not run against this build. Hand the URL over saying so — `nocode verify <root>` is the typecheck, and a dev server is not.');
  }
  if (stages[lastVerify].status !== 'ok') {
    return unverified('The last `verify` on this root failed. This URL serves a build the static gates rejected; say that before anyone reads the page as finished.');
  }
  const changed = stages.slice(lastVerify + 1).filter(stage => MUTATING.has(stage.command)).map(stage => stage.command);
  if (changed.length > 0) {
    return unverified(`\`${[...new Set(changed)].join('`, `')}\` ran after the last green \`verify\`, so these pages are not the ones it passed. Rerun \`nocode verify <root>\`.`);
  }
  return { verified: true };
}

/**
 * 这个地址背后有没有行。
 *
 * `staticGates` 的同构问题。`preview` 排到 `fixtures` 前面之后，「每一页都是空状态」从意外
 * 变成了正常的第一分钟，而空状态和「查询挂了」在屏幕上长得一模一样 —— 交出地址的人不说，
 * 打开地址的人分不出来。
 *
 * 判据是计划文件，不是数据库。`reconcileSeeds` 才是准的那一个，但它要加载 app 自己的播种
 * 模块并逐行比对，把那个成本加在这条命令上，正好抵掉提前它换来的时间。这里两次文件读只答
 * 一个问题 —— 计划在不在；「有计划但没落库」是 `fixtures --apply` 自己的 `seedState` 报的，
 * 那条路已经在了，不必在这里再走一遍。
 *
 * 拿不到答案时说 `null`，不说 `true` —— 与 `staticGateState` 和 `confirmServesThisApp` 同一条
 * 理由：没核实不是核实过了。
 */
export async function seedPlanState(appRoot) {
  const read = async file => {
    try { return JSON.parse(await readFile(path.join(appRoot, file), 'utf8')); } catch { return null; }
  };
  // 平台 provider 从 `.manus/platform-database.sql` 播种，没有本地库可看。对它说「还没播种」
  // 会是第三句关于数据库的错话 —— 同一条判据、同一份 manifest，见 `reconcileSeeds`。
  const manifest = await read('.manus/provider-manifest.json');
  if (manifest?.provider === 'supabase-postgres') {
    return {
      seeded: null,
      note: 'The platform database provider seeds from `.manus/platform-database.sql`, which '
        + '`nocode fixtures <root> --apply` rewrites. Whether rows are behind this URL is not '
        + 'readable from here.',
    };
  }
  const plan = await read('industry/fixture-plan.json');
  const entries = Array.isArray(plan?.entities) ? plan.entities : null;
  const unseeded = note => ({ seeded: false, note });
  if (!entries || entries.length === 0) {
    return unseeded(
      'No seed plan on disk yet, so this URL serves a product with no records: every list is on '
      + 'its empty state and nothing on the page is broken. Say so when you hand it over. '
      + '`nocode fixtures <root> --apply` writes them, and the server already running here picks '
      + 'them up without a restart.',
    );
  }
  // `pending` 的计划不是计划：`buildDemoFixtures` 整份放弃它、回落到 bootstrap 种子，所以
  // 「有文件」在这一档上不等于「有行」。同一条判据见 `reconcileSeeds`。
  const pending = entries.filter(entry => entry?.mode === 'pending').map(entry => entry.entity);
  if (pending.length > 0) {
    return unseeded(
      `The seed plan still carries ${pending.length} \`pending\` entr${pending.length === 1 ? 'y' : 'ies'} `
      + `(${pending.slice(0, 6).join(', ')}${pending.length > 6 ? ', …' : ''}), which the app's seeder `
      + 'abandons wholesale — those pages are on their empty state. `nocode fixtures <root> --apply` '
      + 'settles them, and this server picks the rows up without a restart.',
    );
  }
  return { seeded: true };
}

/**
 * 端口上监听的到底是不是这个 app。
 *
 * `own` —— 监听 pid 就是刚起的那个，或者它的 cwd 就是这个 appRoot。dev server 会 fork
 * （npm → node → vite），所以父 pid 与监听 pid 不一定相等，两条判据是「或」不是「与」。
 * `foreign` —— 监听的是别人，调用方必须停下。
 * `unverified` —— 这台机器上没有 `lsof`，或者它一条都没匹配到。**不说「核实过了」**。
 */
export async function confirmServesThisApp(appRoot, started, lookup = listeningHolders) {
  // URL 解析要能失败而不抛。一个畸形的地址是「核实不了」，不是崩溃 —— 这条判据本身
  // 不该成为 preview 的新失败点。
  const fromUrl = () => { try { return new URL(String(started?.url ?? '')).port; } catch { return null; } };
  const port = Number(started?.port ?? fromUrl());
  if (!Number.isInteger(port) || port <= 0) return { status: 'unverified', why: 'no port to check' };
  const holders = await lookup(port, port).catch(() => null);
  if (holders === null) return { status: 'unverified', why: '`lsof` is not available here' };
  const holder = holders.find(entry => entry.port === port) ?? null;
  if (!holder) return { status: 'unverified', why: `nothing is listening on ${port} to identify` };
  if (started?.pid && holder.pid === Number(started.pid)) {
    return { status: 'own', pid: holder.pid, by: 'pid' };
  }
  // cwd 用真实路径比：`/tmp` 与 `/private/tmp` 在 macOS 上是同一处而字符串不同。
  const real = async value => {
    try { return await (await import('node:fs/promises')).realpath(value); } catch { return value; }
  };
  const [here, there] = await Promise.all([real(appRoot), holder.cwd ? real(holder.cwd) : null]);
  if (there && here === there) return { status: 'own', pid: holder.pid, by: 'cwd' };
  return { status: 'foreign', pid: holder.pid, cwd: holder.cwd };
}

/**
 * 这扇门的账号,印在交出 URL 的那一刻。
 *
 * 一个操作员产品现在恒有一扇要口令的门(`domain-plan.mjs` 的 `evalAccess`:请求没写就合成
 * 一份),而未登录的访客在服务端一条权限都没有 —— 这正是它要的。代价是:URL 单独交出去等于
 * 交出一个打不开的产品,而「指定评测账号无法按要求登录」本身就是一份交付被判过的原话。
 *
 * `verify` 的 `signIn` 段落已经印这张表,但它不是交接发生的地方 —— 交接发生在这里,在有人
 * 把这行 URL 复制给别人的时候。所以同一张表在这里再出现一次,和它旁边的地址在同一个返回体里。
 *
 * 口令不是秘密:它随交付公布,答的是「不是所有人都能进」,不是「你是谁」。它不进浏览器
 * (`projectContract` 是白名单),只活在服务端读的 `domain-plan.json` 和这一行输出里。
 */
export async function doorFor(appRoot) {
  const plan = await readFile(path.join(appRoot, 'industry/domain-plan.json'), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  const declared = plan?.evalAccess ?? plan?.app?.evalAccess ?? null;
  const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
  if (!declared?.passcode || accounts.length === 0) return {};
  // A per-account PIN is derived from the identifier by the same function `derive` hashed
  // it with, so the prefill can carry it; a shared `pinHash` has no plaintext on disk and is
  // handed over separately (`NOCODE_EVAL_PIN`), which the note below says.
  const pins = accounts.some(account => account?.pinHash) ? evalAccessPins(accounts.map(account => account?.identifier)) : null;
  const sharedPin = Boolean(declared.pinHash) && !pins;
  const listed = accounts.map(account => ({
    identifier: account.identifier, role: account.role,
    ...(pins && account?.pinHash && pins.has(account.identifier) ? { pin: pins.get(account.identifier) } : {}),
  }));
  // 名单的顺序是交付说明那张表的顺序,不动它;预填是另一件事,见 `broadestAccount`。
  const prefill = broadestAccount(listed, plan?.policies ?? plan?.app?.policies ?? []);
  return {
    signIn: {
      path: '/sign-in',
      passcode: declared.passcode,
      accounts: listed,
      ...(prefill?.identifier ? { prefill: prefill.identifier } : {}),
      ...(sharedPin ? { pinNote: 'The door also asks for a PIN; it is shared by every account and delivered with NOCODE_EVAL_PIN, not written here.' } : {}),
      // 两种门,两句不同的话。说错了,交接的人要么以为产品打不开(其实公开那一半是开的),
      // 要么以为角色随便挑(其实挑不动)。
      note: declared.scope === 'elevated'
        ? 'Hand these over with the URL. The product opens for a visitor who signs in to '
          + 'nothing — that half is meant to be public — and these accounts are the only way '
          + 'to hold a role above it; the persona menu will not hand one over. Without them a '
          + 'reviewer sees only the public half. The passcode is published with the delivery '
          + '— it answers "not everyone gets in", not "who are you".'
        : 'Hand these over with the URL. A visitor who has not signed in holds no '
          + 'permissions at all, so the product reads as empty without them. The passcode is '
          + 'published with the delivery — it answers "not everyone gets in", not "who are you".',
    },
  };
}

// `No available port found starting from N` is true and is a dead end: it names neither
// what is holding the twenty ports nor how to get one back. On the machine that reported
// it, every one of them was a dev server this same flow had started and never stopped.
//
// So the failure answers its own question. `lsof` is the one tool present on both macOS
// and Linux that maps a listening port to a pid and a pid to its working directory, and a
// preview of one of these apps is recognisable by that directory: it ends in
// `generated-app`. Anything else on those ports is somebody else's and is only counted.
const PORT_WINDOW = 20;

async function portExhaustionAdvice(error) {
  const start = /No available port found starting from (\d+)/u.exec(String(error?.message ?? ''))?.[1];
  if (!start) return null;
  const first = Number(start);
  const last = first + PORT_WINDOW - 1;
  const holders = await listeningHolders(first, last);
  if (holders === null) {
    return new Error(
      `${error.message}\n\nAll ${PORT_WINDOW} ports ${first}-${last} are taken and \`lsof\` is not `
      + 'available here to say by what. Stop the dev servers left over from earlier runs and try again.',
    );
  }
  const ours = holders.filter(holder => /generated-app\/?$/u.test(holder.cwd ?? ''));
  const lines = holders.map(holder =>
    `  ${holder.port}  pid ${holder.pid}  ${holder.cwd ?? '(directory unreadable)'}`);
  return new Error(
    `${error.message}\n\n`
    + `Every port in ${first}-${last} is listening:\n${lines.join('\n')}\n\n`
    + (ours.length > 0
      ? `${ours.length} of ${holders.length} are previews of generated apps from earlier runs. `
        + `They are not stopped by finishing a run — nothing owns them once the command returns — `
        + `so they accumulate until the window is full. Free them with:\n`
        + `  kill ${ours.map(holder => holder.pid).join(' ')}\n\n`
        + 'Then run `preview` again. A preview of *this* root is now stopped automatically before '
        + 'the next one starts; these are the ones from before that.'
      : 'None of them is a preview of a generated app, so this window belongs to something else '
        + 'on this machine. Point the run at a different port range or free one of these yourself.'),
  );
}

/** The pid and working directory listening on each port in the range, or null without `lsof`. */
async function listeningHolders(first, last) {
  const { execFile } = await import('node:child_process');
  const run = (file, args) => new Promise(resolve => {
    execFile(file, args, { timeout: 5000 }, (error, stdout) => {
      // `lsof` exits 1 when it simply matched nothing, which is not a failure to report.
      resolve(error && !stdout ? null : String(stdout ?? ''));
    });
  });
  // `-F` is lsof's stable machine format: one field per line, tagged by its first byte.
  const listing = await run('lsof', ['-nP', `-iTCP:${first}-${last}`, '-sTCP:LISTEN', '-F', 'pn']);
  if (listing === null) return null;
  const byPort = new Map();
  let pid = null;
  for (const line of listing.split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n')) {
      const port = Number(/:(\d+)$/u.exec(line)?.[1]);
      if (Number.isInteger(port) && Number.isInteger(pid) && !byPort.has(port)) byPort.set(port, pid);
    }
  }
  const holders = [];
  for (const [port, holder] of [...byPort.entries()].sort((left, right) => left[0] - right[0])) {
    const cwd = await run('lsof', ['-a', '-p', String(holder), '-d', 'cwd', '-F', 'n']);
    const found = cwd?.split('\n').find(line => line.startsWith('n'))?.slice(1) ?? null;
    holders.push({ port, pid: holder, cwd: found });
  }
  return holders;
}

// 谁在服务这个根，写在根里。
//
// forge 的 `startPreview` 把 pid 交还给调用方就完了 —— 打印在一份 JSON 里，然后没人再持有它。
// 于是 `scaffold --restart` 把 `generated-app` 改名成 `generated-app.interrupted-N` 的时候，
// 那个还活着的 dev server 什么都不知道，而它的**当前目录跟着 inode 走**：Vite 按绝对路径读
// 客户端文件，读到的是新的 `generated-app`；SQLite 按相对路径开 `.data/app.sqlite`，开的是
// 被挪走的那份。结果是新代码配旧数据库，而且两边都不报错。
//
// 实测（`lsof -p <pid>` 的 cwd 是 `generated-app.interrupted-3`）：redomain 之后的页面上是
// 新的品牌文案，底下却是上一版领域的 6 家门店 6 道菜，其中 3 条没有照片字段因而画成空块。
// 那次运行把这读成了渲染缺陷，去查照片池配额、改生成的源码、跑了两轮 `redomain` 实验，
// 十几分钟之后才用 `lsof` 看见 cwd。没有任何一道门能看见它：`verify` 读文件，`judge` 读的是
// 同一个被污染的服务器。
async function recordPreview(root, record) {
  try {
    await mkdir(path.join(root, path.dirname(PREVIEW_RECORD_PATH)), { recursive: true });
    await writeFile(
      path.join(root, PREVIEW_RECORD_PATH),
      `${JSON.stringify({ schemaVersion: 1, startedAt: new Date().toISOString(), ...record }, null, 2)}\n`,
    );
  } catch {
    // 记不下来就少一次自动收尾，不该让 preview 本身失败。
  }
}

/** 这个根上记着的 preview，若那个进程还活着。 */
export async function recordedPreview(root, { alive = pid => isAlive(pid) } = {}) {
  const record = await readFile(path.join(root, PREVIEW_RECORD_PATH), 'utf8')
    .then(raw => JSON.parse(raw))
    .catch(() => null);
  if (!Number.isInteger(record?.pid) || !alive(record.pid)) return null;
  return record;
}

// `kill(pid, 0)` 不发信号，只问「这个 pid 在不在、我能不能给它发信号」。EPERM 是「在，但不
// 是我的」—— 也算在，因为要判的是这个端口后面还有没有东西活着。
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

/**
 * 停掉这个根上记着的 preview，并把记录抹掉。
 *
 * 在**移动这个 app 之前**调用。返回 `null` 表示没有记录、或者那个进程已经不在了 —— 两种
 * 都不需要说话。pid 复用的窗口存在但极窄（同一次会话里 preview 起来到 redomain 之间），
 * 而不停它的代价是上面那整段。
 */
// `why` because there are now two reasons to stop one: the app is moving aside
// (`redomain`), or this root is about to start its next server. The consequence of not
// stopping differs — a stale database under an archived copy, versus one more process
// holding one of twenty ports — and the line the run prints should say which happened.
const MOVING_ASIDE = 'the app it served is being replaced';

export async function stopRecordedPreview(root, { onProgress, stop = null, why = MOVING_ASIDE } = {}) {
  const record = await recordedPreview(root);
  await rm(path.join(root, PREVIEW_RECORD_PATH), { force: true }).catch(() => {});
  if (!record) return null;
  const kill = stop ?? (pid => stopPreview(pid));
  await kill(record.pid);
  onProgress?.(
    why === MOVING_ASIDE
      ? `stopped the preview on ${record.url ?? `pid ${record.pid}`} — this app is about to move aside, `
        + 'and a server left running would keep serving the database under the archived copy'
      : `stopped this root's previous preview on ${record.url ?? `pid ${record.pid}`} — ${why}`,
  );
  return { pid: record.pid, url: record.url ?? null, why };
}

export async function stopPreview(pid) {
  const forge = await forgeRoot();
  const { stopPreview: stop } = await import(path.join(forge, 'scripts/preview.mjs'));
  return stop(pid);
}
