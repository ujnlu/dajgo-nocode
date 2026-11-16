// 交付说明 —— 这个仓库反复要求、却从来没有命令产出过的那份文件。
//
// SKILL.md 里「Hand those over with the URL, or the product reads as empty」出现过不止一次,
// `nocode.mjs` 与 `commands.mjs` 的注释里也写着「say so in the handover」。而 `nocode --help`
// 的 26 个子命令里没有一个产出它:生成的 app 里那三份 README 是**模板自己的开发者文档**,
// 只字不提这个产品 —— 没有评测账号与口令、没有 URL、没有「哪些是真跑的哪些只是记录态」、
// 没有启动步骤。`forge/app-summary.md` 也不是它:那是写给下一个会话的内部摘要。
//
// 后果是每一份交付都在同一处丢分。按冻结 rubric 逐条实测一份招标聚合交付,D3
// 「Technical Quality」只有 0.53,五条里三条(工程实践与文档 / 交付可复现与配置分离 /
// 关键路径测试)丢的全是「交付物里没有这份说明」,而不是产品不行;D5.7「非生产测试账号与
// 角色落点可验收」也靠这份文件才指得出入口。D3 在 Quality 里占 0.15。
//
// 全部原料都已经在盘上,一次 AI 调用都不需要,读盘几毫秒:契约、evalAccess、能力计划、
// 四道门自己写下的报告、preview 的 URL。这个文件只是把它们排成一个读者能用的顺序。

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { evalAccessPins } from './lib/eval-access-pins.mjs';

// 这个 app 的源码真正读了哪些环境变量。
//
// grep 而不是维护一张表：模板长出新开关的那天，写死的表就开始说谎，而这份文件是交付物里
// 唯一讲配置的地方。读不到源码就返回空，`configSection` 于是整段不出现 —— 一个空的
// 「配置」小节比没有更坏。
async function environmentKeys(appRoot) {
  const { readdir } = await import('node:fs/promises');
  const found = new Set();
  const walk = async (dir, depth = 0) => {
    if (depth > 6) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { await walk(full, depth + 1); continue; }
      if (!/\.(?:ts|tsx|mjs|js)$/u.test(entry.name)) continue;
      const source = await readFile(full, 'utf8').catch(() => '');
      for (const match of source.matchAll(/process\.env\.([A-Z_][A-Z0-9_]*)/gu)) found.add(match[1]);
    }
  };
  await Promise.all([walk(path.join(appRoot, 'server')), walk(path.join(appRoot, 'client'))]);
  return [...found].sort();
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

// 「这支测试在不在」—— 读得到就算在。宁可少列一支,不可在交付说明里指向一个不存在的文件。
async function exists(file) {
  try { await readFile(file, 'utf8'); return true; } catch { return false; }
}

// `?? []` 挡不住一个写成对象的 `accounts` 或一串文本的 `entities`:两者都不 nullish,
// `.map` 当场抛。这份文件是交付的最后一步,它抛出去等于「产品好了但交不出去」。
const listOf = value => (Array.isArray(value) ? value : []);
const bullet = rows => listOf(rows).filter(Boolean).map(row => `- ${row}`).join('\n');

// 运行环境与依赖，从这个 app 自己的 `package.json` 读，不是背出来的。
//
// D3.1「交付可复现与配置分离」逐字要三样：**启动说明、依赖清单、配置示例**。上面那段
// `pnpm install` 只答了第一样;一个评审要在干净机器上复现,还得知道 Node 要多新、包管理器
// 是哪个版本、以及这堆依赖里哪几个是产品真正跑在上面的东西。
//
// 只列直接依赖的计数与几个决定运行形态的,不抄 66 行清单:锁文件才是清单,这里要的是
// 「装什么、装多久、装完能不能起」这一句话。
function runtimeSection(appPackage) {
  if (!appPackage) return null;
  const node = appPackage.engines?.node ?? null;
  // `pnpm@10.4.1+sha512.…` —— 哈希对读者没有意义,版本有。
  const manager = String(appPackage.packageManager ?? '').split('+')[0] || null;
  const deps = Object.keys(appPackage.dependencies ?? {});
  const dev = Object.keys(appPackage.devDependencies ?? {});
  // 决定「这是个什么栈」的那几个,按它们在 dependencies 里的实际版本报。
  const notable = ['react', 'vite', 'express', '@trpc/server', 'drizzle-orm', 'typescript']
    .map(name => (appPackage.dependencies?.[name] ?? appPackage.devDependencies?.[name])
      ? `${name}@${appPackage.dependencies?.[name] ?? appPackage.devDependencies?.[name]}` : null)
    .filter(Boolean);
  return [
    '## 运行环境与依赖',
    '',
    bullet([
      node ? `Node ${node}` : null,
      manager ? `包管理器 ${manager}（\`corepack enable\` 之后就是它）` : null,
      `直接依赖 ${deps.length} 个，开发依赖 ${dev.length} 个；两份锁文件都在仓库里，装出同一套直接依赖`,
      notable.length ? `主要构成：${notable.join('、')}` : null,
      '数据库是随 app 落地的本地 SQLite 文件，不需要外部数据库服务',
    ]),
  ].filter(row => row !== null).join('\n');
}

// 配置示例 —— D3.1 要的第三样,也是这份文件此前唯一完全没有的一样。
//
// 键是从这个 app 的源码里 grep 出来的（`process.env.X`），不是一张写死的表：写死的表会在
// 模板长出新开关的那天开始说谎，而这份文件是交付物里唯一讲配置的地方。
//
// 值一律是**示例**，不是真值：`JWT_SECRET` 这种必须由部署方自己生成，把一个具体串印在
// 交付说明里就是把它变成了公开密钥。
// 这个产品实际跑在哪个数据库上,以及要配哪几个环境变量。
//
// 交付说明里从来没有这一句,而在 `database-request.mjs` 之前它也不需要 —— 产物永远是
// SQLite,不管需求里写了什么。现在请求能选库了,那么「选了什么」「凭什么这么选」「不配这几个
// 变量会怎样」就必须在交付物里写着:一个按 MySQL 交付、部署时谁也没设 `DATABASE_URL` 的
// 产品,会安安静静地跑在一个空的本地 SQLite 上,而屏幕上看不出任何区别。
//
// 依据来自 run root 的 `database-target.json`(scaffold 写的,带请求原句与 digest);读不到
// 就退到产物自己的 `.manus/database-target.json`,那种情况只可能是这份记录之前的产物 ——
// 那时只有 SQLite 一档。
function databaseSection(record, target) {
  const provider = record?.provider ?? target?.provider ?? null;
  if (!provider) return null;
  const label = {
    'local-sqlite': '本地 SQLite（随 app 的一个文件）',
    mysql: 'MySQL',
    'supabase-postgres': 'Supabase / PostgreSQL',
  }[provider] ?? provider;
  const why = record?.evidence?.sentence
    ? `依据是需求里这句话：「${record.evidence.sentence}」`
    : record?.evidence?.flag
      ? `依据是构建时显式指定的 \`${record.evidence.flag}\``
      : '需求没有点名数据库，所以用的是默认的本地档。';
  const environment = record?.environment ?? null;
  const rows = [
    '## 这个产品的数据库',
    '',
    `- 用的是 **${label}**（\`${provider}\`）。${why}`,
  ];
  if (provider === 'local-sqlite') {
    rows.push('- 不需要配置：库是 `generated-app/.data/` 下的一个文件，随 app 一起走，'
      + '删掉它就回到空库。');
    rows.push('- 这一档在 `scaffold` 时就定死了。要换成 MySQL 或 Supabase，'
      + '得在需求里说明并重新 `scaffold`（同一个 root 上改是 `DATABASE_TARGET_CONFLICT`）。');
    return rows.join('\n');
  }
  if (environment) {
    rows.push('', '部署前必须设置：', '', '```bash');
    for (const entry of environment.required ?? []) rows.push(String(entry));
    for (const entry of environment.optional ?? []) rows.push(`# ${entry}`);
    rows.push('```');
    if (environment.detail) rows.push('', environment.detail);
  } else {
    rows.push('- 连接参数见 `generated-app/.manus/provider-manifest.json`。');
  }
  if (provider === 'supabase-postgres') {
    rows.push('', '授权在两端都拦：服务端照旧走仓储（审批、状态机、审计、行级范围都在那里），'
      + '库里另有一份从契约编译出来的 RLS 策略（`generated-app/.manus/platform-database.sql`，'
      + '可读版本在 `.manus/rls-policies.md`）。策略要先应用到库上才生效 —— 没应用的话，'
      + '用 supabase-js 直连的客户端就没有任何东西拦得住。');
  }
  rows.push('', '这一档在 `scaffold` 时定死，之后不能改（`DATABASE_TARGET_CONFLICT`）。');
  return rows.join('\n');
}

function configSection(envKeys, provider = 'local-sqlite') {
  if (!envKeys?.length) return null;
  // 部署方真正要填的那些键，连同「这个值从哪来」。
  //
  // 只把说得出用途的键放进主块：一个交付说明里印着 `VITEST=` 或 `NODE_ENV=`，读者不会因此
  // 学到任何东西，只会把真正要填的三四个键淹掉。剩下的按名字列一行，说清它们是框架自己读的。
  const described = {
    APP_DATA_DIR: ['', '数据目录（SQLite 文件与上传件落在这里）'],
    APP_PUBLIC_URL: ['https://your-host.example', '对外地址；二维码与分享链接按它拼，前后端分部署时两端填同一个'],
    // 目标不是 SQLite 时，「留空即用本地 SQLite」正好是这份交付里最贵的一句错话：照做的人
    // 会得到一个空的本地库，而屏幕上看不出区别。上面那一节说的是同一件事，这里不能反过来说。
    DATABASE_URL: provider === 'local-sqlite'
      ? ['', '留空即用随 app 的本地 SQLite']
      : ['', `这个产品的目标是 ${provider}，必填 —— 见上面的「这个产品的数据库」`],
    // 自己生成 vs 别处签发，是两件事。把飞书的应用密钥写成「自己生成一串随机值」，
    // 照做的人会得到一个永远登不上的飞书登录。
    JWT_SECRET: ['<自己生成一串随机值>', '会话签名密钥 —— 自己生成，不要用任何文档里的值'],
    MANUS_SESSION_SECRET: ['<自己生成一串随机值>', '同上，会话加密用'],
    FEISHU_APP_ID: ['<飞书开放平台的应用 ID>', '飞书登录；不用飞书就整段不填'],
    FEISHU_APP_SECRET: ['<飞书开放平台签发的应用密钥>', '由飞书签发，不是自己编的'],
    MANUS_INITIAL_DATA: ['1', '置 1 时启动自动写入演示数据'],
    MANUS_SCHEDULED_JOBS: ['', '定时任务开关；不开则调度类能力不运行'],
    MANUS_OUTBOX_SWEEP: ['', '外发消息重试扫描开关'],
  };
  const deployable = envKeys.filter(key => described[key]);
  if (deployable.length === 0) return null;
  const rest = envKeys.filter(key => !described[key]);
  return [
    '## 配置',
    '',
    '一个都不填也能起（本地开发全部有默认值）。要部署到别处时，这些是要填的：',
    '',
    '```bash',
    ...deployable.map(key => `${key}=${described[key][0]}${' '.repeat(Math.max(1, 34 - key.length - described[key][0].length))}# ${described[key][1]}`),
    '```',
    '',
    '**密钥类的值这份文件不给真值** —— 印在交付说明里的密钥等于没有密钥。',
    rest.length
      ? `\n其余 ${rest.length} 个键由框架自己读（构建模式、端口、测试开关这一类），部署时不用管：`
        + `\`${rest.join('` `')}\`。`
      : null,
  ].filter(row => row !== null).join('\n');
}

function accountsSection(plan) {
  const access = plan?.evalAccess;
  if (!access || access === false) {
    return '这份交付没有声明评测账号。产品的门是角色选择器（`demo-persona`），任何访客都可以'
      + '挑一个身份进入 —— 这不是认证，交付时要照这句话说。';
  }
  // 角色列印标签而不是 id:交出去的这张表是给人看的,`client` 不是一个人认得的角色名。
  const label = id => listOf(plan?.policies)
    .find(item => item?.kind === 'role' && item.id === id)?.definition?.label ?? id;
  // 一个账号可以带自己的口令。整张表都印共享口令,等于对那些账号印错 —— 而这张表就是
  // 照着输的那一份,印错和没印是同一次交付失败。
  const passcodeOf = account => (typeof account?.passcode === 'string' && account.passcode
    ? account.passcode
    : account?.passcodeHash ? '（该账号的口令另行交付：声明的是 passcodeHash）'
      : access.passcode ?? '（见 passcodeHash，口令另行交付）');
  // 第二个因子(U31)。账号自带 `pinHash` 的,PIN 是从 identifier 派生的那一个 —— `derive` 散列
  // 进域的正是 `evalAccessPins` 的输出,所以这里重算出来的就是能登录的那串,而且四个账号四串,
  // 审计留痕分得出是谁。只有共享 `pinHash` 的,明文不在盘上,照口令那一列的写法另行交付。
  const pinArmed = Boolean(access.pinHash) || listOf(access.accounts).some(account => account?.pinHash);
  const pins = pinArmed ? evalAccessPins(listOf(access.accounts).map(account => account?.identifier)) : null;
  const pinOf = account => (account?.pinHash
    ? pins.get(account.identifier) ?? '（该账号的 PIN 另行交付）'
    : '（PIN 另行交付：声明的是共享 pinHash）');
  const rows = listOf(access.accounts).map(account =>
    `| ${label(account.role)}（\`${account.role}\`） | \`${account.identifier}\` `
    + `| \`${passcodeOf(account)}\` |${pinArmed ? ` \`${pinOf(account)}\` |` : ''}`);
  return [
    `登录入口：\`${access.loginPath ?? '/sign-in'}\`（\`/sign-in\` \`/signin\` \`/login\` \`/log-in\` 都到同一扇门）`,
    '',
    pinArmed ? '| 角色 | 登录标识 | 口令 | PIN |' : '| 角色 | 登录标识 | 口令 |',
    pinArmed ? '|---|---|---|---|' : '|---|---|---|',
    ...rows,
    ...(pinArmed ? ['', `登录要口令和 PIN 两个因子；空闲 ${Math.round((Number(access.idleMs) || 120_000) / 60_000)} 分钟后要重新输入 PIN。`
      + (listOf(access.accounts).every(account => account?.pinHash)
        ? '每个账号一个自己的 PIN，审计留痕按账号分得开。' : '')] : []),
    '',
    '**没登录的访客不持有任何权限**，所以不把这张表交出去，产品读起来就是空的。',
    '口令由服务端校验并自己签发会话 —— 写进浏览器存储的角色绑不了任何东西。',
    '它回答的是「不是谁都能进」，不是「你是谁」：真实身份仍然是 OAuth。',
    ...(productAccountsNote(plan) ? ['', productAccountsNote(plan)] : []),
  ].join('\n');
}

// 产品自己创建的账号,也从同一扇门进来。
//
// 这份文件此前只印 `evalAccess` 那张静态表,而一个声明了 `subject` 的角色意味着「这个角色
// **就是**某个实体的一条记录」—— 那张表里的账号照样能登录,只是没有任何一句话说过它们存在。
// 实测一份号码生成产品:请求正文公布 `admin` / `Fmg12345`,验收第一条就是拿它登录,而交付
// 说明整页找不到这个标识 —— 门是好的,读的人不知道有这扇门。
const PASSCODE_HINTS = ['password', 'passcode', 'passwd', 'pwd', '密码', '密碼', '口令'];
function productAccountsNote(plan) {
  const backed = accountBackedEntities(plan);
  if (backed.length === 0) return null;
  return backed.map(row =>
    `产品自己的账号走同一扇门：\`${row.label}\`（\`${row.entity}\`）的每一条记录都是一个可登录的身份，`
    + `登录标识是 \`${row.identifier}\`，口令是 \`${row.passcode}\`（入库时散列，页面上读不到）。`
    + `本次交付预置的那几条见下面「演示数据」一节；新建一个账号，它立刻就能登录。`).join('\n');
}

function accountBackedEntities(plan) {
  const entities = new Map(listOf(plan?.entities).map(entity => [entity?.name, entity]));
  const backed = [];
  for (const policy of listOf(plan?.policies).filter(item => item?.kind === 'role')) {
    const subject = policy?.definition?.subject;
    const entity = subject?.entity ? entities.get(subject.entity) : null;
    if (!entity) continue;
    const fields = listOf(entity.fields);
    const identifier = fields.find(field => field?.sourceType === 'email' || field?.logicalType === 'email')?.name
      ?? fields.find(field => field?.sourceType === 'phone' || field?.logicalType === 'phone')?.name
      ?? entity.primaryField;
    const passcode = fields.find(field => PASSCODE_HINTS
      .some(hint => `${field?.name ?? ''} ${field?.label ?? ''}`.toLocaleLowerCase('en').includes(hint)))?.name;
    if (!identifier || !passcode) continue;
    if (!backed.some(row => row.entity === entity.name)) {
      backed.push({ entity: entity.name, label: entity.label ?? entity.name, identifier, passcode });
    }
  }
  return backed;
}

// 预置的那几个账号,连同它们的登录标识和口令。
//
// 「产品自己的账号也能登录」是一句话,而验收要的是能照着输的那几行。这里只印**这次交付
// 自己生成的演示记录**(`industry/fixture-plan.json`),不读运行库 —— 交付说明不该去翻一个
// 可能已经装着真实数据的库。同一份文件上面已经印了评测口令,这几行是同一类东西。
function seededAccountsSection(plan, fixturePlan) {
  const backed = accountBackedEntities(plan);
  if (backed.length === 0 || !fixturePlan) return null;
  const rows = [];
  for (const entry of listOf(fixturePlan.entities)) {
    const shape = backed.find(item => item.entity === entry?.entity);
    if (!shape) continue;
    for (const record of listOf(entry.records).slice(0, 8)) {
      const identifier = record?.[shape.identifier];
      const passcode = record?.[shape.passcode];
      if (identifier === undefined || passcode === undefined) continue;
      rows.push(`| \`${identifier}\` | \`${passcode}\` | ${record?.role ?? shape.label} |`);
    }
  }
  if (rows.length === 0) return null;
  return ['', '预置的可登录账号（产品自己的账号表，与上面那张评测表是两条路，都从 `/sign-in` 进）：',
    '', '| 登录标识 | 口令 | 角色 |', '|---|---|---|', ...rows].join('\n');
}

function rolesSection(plan) {
  const policies = listOf(plan?.policies).filter(item => item?.kind === 'role');
  if (policies.length === 0) return null;
  return policies.map(role => {
    // `access: '*'` 是「不受限」的拼法,`entities` 为空是它的常态 —— 原先这里把它印成
    // 「（无授权）」,交出去的说明书上管理员反而是权限最少的那个人。
    if (role.definition?.access === '*') {
      return `\`${role.id}\`「${role.definition?.label ?? role.id}」— 全部实体:全部`;
    }
    const entities = role.definition?.entities ?? {};
    const granted = Object.entries(entities).map(([name, grant]) => {
      if (grant === true || grant?.access === '*') return `${name}:全部`;
      const verbs = ['read', 'create', 'update', 'delete']
        .filter(verb => grant?.[verb]).map(verb => verb[0]).join('');
      return verbs ? `${name}:${verbs}` : null;
    }).filter(Boolean);
    return `\`${role.id}\`「${role.definition?.label ?? role.id}」— ${granted.join(' ') || '（无授权）'}`;
  });
}

// 「声明得出来、运行时不执行」的那些,逐条说出来。一个状态字段、一行静态记录、一个布尔、
// 一句成功提示,都不是「那件事真的发生了」的证据 —— 这是这份文件里最重要的一节。
function disclosureSection(plan, capabilityPlan) {
  const rows = [];
  for (const integration of listOf(plan?.integrations)) {
    const envs = Object.values(integration?.config ?? {}).filter(value => typeof value === 'string');
    rows.push(`集成 \`${integration.id}\`「${integration.label ?? integration.id}」：`
      + (envs.length
        ? `凭据取自环境变量 ${envs.map(name => `\`${name}\``).join('、')}；未设置时落到 mock 适配器，`
          + '消息进产品自己的发件箱并标为 mock，不会真的发出去。'
        : '没有声明任何凭据环境变量，因此**始终**是 mock：消息进发件箱，不出网。'));
  }
  const prose = [];
  for (const [group, rules] of Object.entries(plan?.authorization?.rules ?? plan?.rules ?? {})) {
    if (!rules || typeof rules !== 'object') continue;
    for (const [id, rule] of Object.entries(rules)) {
      const definition = rule?.definition ?? rule;
      if (definition?.effect) continue;
      prose.push(`\`${group}.${id}\`：${definition?.condition ?? '（无可执行的 effect）'}`);
    }
  }
  if (prose.length > 0) {
    rows.push(`下列规则**印在契约里但服务端不执行**，违反它们的写入会被接受：${prose.join('；')}。`);
  }
  const capabilities = capabilityPlan?.capabilities ?? capabilityPlan?.enabled ?? [];
  if (Array.isArray(capabilities) && capabilities.length > 0) {
    rows.push(`已编译进产品的能力：${capabilities.map(name => `\`${name}\``).join('、')}。`);
  }
  rows.push('没有出现在上面两项里的外部行为 —— 第三方 API 出站调用、定时任务、速率限制、'
    + '邮件/短信投递 —— 这份交付**没有实现**：相关实体是可增删改查的业务记录，'
    + '不是那件事发生过的证据。');
  return rows;
}

// `recordRunReport` 把每道门的原始返回放在 `verdict` 下,外层只有簿记字段。读外层会印出
// `[object Object]` —— 一份交付说明里印出这四个字,比不印这一节还糟。
// 接上真实外部服务的那几步，逐个集成写出来。
//
// `disclosureSection` 已经说了「现在是 mock，不出网」——那是免责，不是接入说明。验收判据
// 问的是另一件事：「适配层可替换、契约与状态映射正确、配置外置、mock 或 sandbox 可运行、
// 失败与降级路径完整、接入说明可照做」。一份行政系统的两条飞书就绪度各占 D6 的 0.2 权重
// （合计该维度 40%），而适配器、环境变量、发件箱、重试字段**全都已经在产品里**，只是这份
// 文件从没指向它们——评审照着交付说明走，走不到就是没有。
//
// 环境变量名从 `integrations.ts` 里现读，不在这里抄一份：抄的那份会和适配器漂移开，而
// 「照做」的人只会照着这份文件设。
function integrationHookupSection(plan, adapterSource) {
  const integrations = listOf(plan?.integrations);
  if (integrations.length === 0) return null;
  const defaultsFor = kind => {
    if (!adapterSource) return [];
    // 每个 kind 的**实现**是 `async <kind>(integration, message)` 那一支，不是文件顶上
    // 那行 `IntegrationKind` 类型联合——第一版按 `'<kind>'` 的首次出现取段，取到的是类型
    // 声明，于是「飞书没有凭据环境变量」被写进了交付说明，而适配器里明明读着
    // `FEISHU_APP_ID`。锚在实现的签名上，段落到下一个同缩进的方法为止。
    const at = adapterSource.search(new RegExp(`^\\s*async ${kind}\\(`, 'mu'));
    if (at < 0) return [];
    const rest = adapterSource.slice(at + 1);
    const next = rest.search(/^\s{2}async [a-z_]+\(/mu);
    const segment = next > 0 ? rest.slice(0, next) : rest.slice(0, 3000);
    return [...new Set([...segment.matchAll(/envValue\('([A-Z][A-Z0-9_]+)'\)/gu)].map(m => m[1]))];
  };
  const rows = [];
  for (const integration of integrations) {
    const kind = String(integration?.kind ?? '');
    const declared = Object.values(integration?.config ?? {}).filter(value => typeof value === 'string');
    const envs = [...new Set([...declared, ...defaultsFor(kind)])];
    rows.push(`**\`${integration.id}\`「${integration.label ?? integration.id}」（\`kind: "${kind}"\`）**`);
    rows.push(`适配器：\`server/manus-domain/integrations.ts\` 里按 \`kind\` 分发的那一支。`
      + `换一家服务商就是换这一支的实现，或者把 \`kind\` 改成另一个已实现的值——`
      + `调用方（业务规则、到期扫描）一个字都不用动。`);
    rows.push(envs.length
      ? `  配置：设 ${envs.map(name => `\`${name}\``).join('、')}。`
        + `契约里不存任何凭据，\`.env.example\` 列出了名字。`
      : '  配置：这一支的实现没有读任何凭据环境变量，因此它**只有** mock 一条路。');
    rows.push('  现在就能跑：不设这些变量时，消息进产品自己的发件箱并标为 `adapter: "mock"`，'
      + '内容、收件人与去重键都可以在界面上逐条读——这就是 sandbox 演示。');
    rows.push('  失败与降级：发件箱每行带 `status`（pending/sent/failed）、`attempts`/`maxAttempts`、'
      + '`nextAttemptAt` 与 `lastError`。真实适配器抛错时行落到 `failed` 并保留原因，'
      + '业务写入本身不回滚——通知失败不该把已经批完的合同退回去。');
    rows.push('  **不接真实服务也能看见这条路**：设 `MANUS_INTEGRATION_MOCK_FAILURE="*:2"` 重启，'
      + '再触发一次同样的流程——发件箱那一行会先失败两次（`lastError` 写着注入的原因、'
      + '`nextAttemptAt` 压着退避），第三次才 `sent`。设成 `"*"` 则一路走到 `failed`。'
      + `点名单条集成就把 \`*\` 换成 \`${integration.id}\` 或 \`${kind}\`。`);
  }
  rows.push('**去线上的顺序**：先在发件箱里确认 mock 行的内容与时机对，再设环境变量重启，'
    + '同一条流程会走真实适配器并把 `adapter` 记成那个 kind。两次的发件箱行放在一起，'
    + '就是「契约与状态映射正确」的证据。');
  return rows;
}

// 「到期就提醒谁」和「按周期自动跑什么」这两件事的接入说明。
//
// 与上一节同一个道理，只是族不同：判据问的是「按规则生成有负责人的提醒，并可验证发送与
// 升级结果」，而这条链路在产品里是**齐的**——`reminders.ts` 判定「现在这批记录里哪些该发」、
// `integrations.ts` 负责发和重试、`outbox-sweep` 把两者接起来、router 上有一个可以手动
// 触发的入口。差的还是那句「它在哪、怎么看见它、什么时候会响」。
//
// 声明为零时这一节照样写，而且这才是它最该写的时候：一个契约里 `reminders: []` 的产品，
// 交付说明如果什么都不说，读的人无从判断是「不需要」还是「忘了」。
function scheduleHookupSection(plan) {
  const reminders = listOf(plan?.reminders);
  const jobs = listOf(plan?.scheduledJobs);
  const rows = [];
  if (reminders.length > 0) {
    for (const reminder of reminders) {
      const offset = Number(reminder?.offsetDays);
      const when = Number.isFinite(offset)
        ? (offset < 0 ? `到期前 ${Math.abs(offset)} 天` : offset === 0 ? '到期当天' : `逾期 ${offset} 天后`)
        : '（未声明偏移）';
      rows.push(`**\`${reminder.id ?? '(未命名)'}\`**：盯 \`${reminder.entity ?? '?'}.${reminder.dateField ?? '?'}\`，`
        + `${when}发给 ${reminder.assignee ?? reminder.role ?? '声明的负责人'}。`);
    }
    rows.push('判定在 `server/manus-domain/reminders.ts`（纯函数，可单测直接跑）；'
      + '投递与重试在 `integrations.ts`；两者由 `outbox-sweep.ts` 接起来。');
    rows.push('**现在就能看见**：router 上的 `outboxSweep` 可以手动触发一次扫描，'
      + '发件箱里会出现该发的那几条，带 `status`/`attempts`/`nextAttemptAt`。'
      + '不设任何集成凭据时它们标 `adapter: "mock"`，不出网——这就是「可验证发送」的证据。');
  } else {
    rows.push('这份契约**没有声明 `reminders`**，所以没有任何到期提醒会响。'
      + '机制本身是齐的（`reminders.ts` 判定 + `outbox-sweep.ts` 投递 + router 的 `outboxSweep` 入口），'
      + '缺的只是声明：一条 `{ id, entity, dateField, offsetDays, role }` 就会让它开始工作。');
  }
  if (jobs.length > 0) {
    rows.push(`**周期任务**：${jobs.map(job => `\`${job.id ?? '(未命名)'}\`（${cadenceOf(job)}）`).join('、')}，`
      + '由 `business-rules.ts` 的 `scheduledJobs` 声明，`scheduled-jobs.ts` 执行。');
    rows.push('**它什么时候响**：到点跑一次，同一档内不重复；进程停过再起来，只把最近错过的那一档补跑一次。'
      + '账本在 `manus_scheduled_runs`，一档一行（`job_id` + `local_day`），'
      + '进程内存不记任何东西——两个进程同时起也只跑一次。'
      + '`where` 里的谓词在到点之后才选记录，所以「每月 1 日」和「只挑逾期未归档的」可以叠在同一条里。');
  } else {
    rows.push('**周期任务**：没有声明。`business-rules.ts` 的 `scheduledJobs` 是它的位置——'
      + '「每月 1 日自动清零」「每天扫一次逾期」这类要求就写在那里，'
      + '否则界面上那个按钮只是人工触发的同一件事。'
      + '一条长这样：`{ id, entity, schedule: { every: "month", dayOfMonth: 1, at: "00:00" }, '
      + 'timezone: "Asia/Shanghai", where: [{ field, operator: "dateBeforeToday" | "notIn", values? }], '
      + 'set: { <字段>: 值 | { clock: "iso" } }, auditAction }`；'
      + '`every` 取 `"day" | "week" | "month"`，按周配 `dayOfWeek`（0 = 周日），按月配 `dayOfMonth`（1–28），'
      + '`at` 缺省 `00:00`；旧写法 `dailyAt: "HH:mm"` 等于 `every: "day"`。'
      + '到点跑一次、错过的补一次、不重复，账本是 `manus_scheduled_runs`。');
  }
  return rows;
}

// 一条周期任务的「多久一次」，照声明的字面写出来；形状不认识时说「未声明周期」而不是编一个。
function cadenceOf(job) {
  const schedule = job?.schedule;
  if (typeof job?.dailyAt === 'string') return `每天 ${job.dailyAt}`;
  if (!schedule || typeof schedule !== 'object') return '未声明周期';
  const at = typeof schedule.at === 'string' ? schedule.at : '00:00';
  if (schedule.every === 'day') return `每天 ${at}`;
  if (schedule.every === 'week') {
    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `每${names[schedule.dayOfWeek] ?? '周（dayOfWeek 未声明）'} ${at}`;
  }
  if (schedule.every === 'month') return `每月 ${Number.isInteger(schedule.dayOfMonth) ? schedule.dayOfMonth : '?'} 日 ${at}`;
  return '未声明周期';
}

// 一道没运行的发布门,和一道运行了但没过的门,在这份文档里过去长得几乎一样:四条并列的
// 项里有一条印着「未运行」。一次实测的运行交出的说明里三条都是「未运行」—— `smoke`、
// `judge --business`、`judge --url` 一次都没跑,因为修复轮的收尾把它送去重跑不在发布清单上的
// `verify --browser`(见 references/semantic-repair.md)。代价是可数的:5 个核心列表页的编辑
// 弹窗打不开,而 `smoke` 的 `control-absent` / `inert-control` / `update-form-absent` 三条判据
// 各自都会拦下它;外部评分把这一条同时计进「任务完成」「交互可用」和缺陷乘子,约 1.8 分。
//
// 所以缺席要走在最前面,而不是并列在中间。这里不拒绝生成 —— 交付说明在工作中途也要能出 ——
// 但它不许被读成那些门通过了。
function gatesSection(reports) {
  const at = report => (report?.recordedAt ? `（${String(report.recordedAt).slice(0, 16).replace('T', ' ')} UTC）` : '');
  const rows = [];
  const unrun = [];
  // `gate: false` 是两个 judge：它们是自评的报告，不在发布清单上（SKILL.md 的清单是
  // `verify` + `smoke`），所以没跑过只写一句「未运行」，不进上面那句「发布门没有运行」——
  // 否则这句话会逼着每一趟运行去为两份几分钟的报告付钱才敢交付。
  const say = (name, report, line, { gate = true } = {}) => {
    if (!report && gate) unrun.push(name);
    rows.push(report
      ? `\`${name}\`：${line}${at(report)}`
      : `\`${name}\`：未运行${gate ? '' : '（报告，不在发布清单上）'}`);
  };
  const verify = reports.verify?.verdict;
  const failed = (verify?.results ?? []).filter(row => row?.status === 'fail').map(row => row.gate);
  say('verify', reports.verify, `${verify?.status ?? '?'}`
    + `（typecheck、build、契约、路由、种子、导航授权等静态门${failed.length ? `；未过：${failed.join('、')}` : ''}）`);
  const smoke = reports.smoke?.verdict;
  say('smoke', reports.smoke, `${smoke?.status ?? '?'} · ${smoke?.coverage ?? '?'} · `
    + `${smoke?.ran ?? '?'} 项检查（真浏览器点击，每一步都断言「确实改变了什么」）`);
  const business = reports.business?.verdict;
  say('judge --business', reports.business, `${business?.score ?? '?'}/100 · ${business?.verdict ?? '?'}`
    + `${(business?.findings ?? []).length ? `（${business.findings.map(row => row.summary).join('；')}）` : ''}`,
  { gate: false });
  const url = reports.url?.verdict;
  say('judge --url', reports.url, `${url?.score ?? '?'}/100（最差视口）· 均值 ${url?.meanScore ?? '?'}`
    + `${url?.accessibility?.contrast ? ` · 对比度低于 AA 的文本 ${url.accessibility.contrast.belowAA} 处` : ''}`
    + `${url?.accessibility?.zoom200?.passed ? ' · 200% 缩放无横向滚动' : ''}`, { gate: false });
  rows.push('这些是结构门与抽样检查，**不是**完整的 PRD 验收，也不是任何官方评分。');
  if (unrun.length) {
    rows.unshift(`**${unrun.length} 道发布门没有运行：`
      + `${unrun.map(name => `\`${name}\``).join('、')}。**`
      + '这份说明不能当作它们通过的证据 —— 它们没有说过话。跑完再交付。');
  }
  return rows;
}

// 交付里自带的、需求自有的测试。`nocode evidence` 把它们的结果绑成收据,而收据只进
// `.manus/semantic-evidence.json` —— 一个打开交付物的人无从知道这里有一套能跑的东西。
// 「关键路径有自动化测试、测试真实断言、可运行通过」是被逐条打分的一项,而这一段是它
// 唯一的入口。列的是需求自有的那些(`evidence` 绑过的),不是模板自带的整套。
//
// 没跑过 `evidence` 时,这一段原来只说一句「这份交付没有需求自有的验收测试」——**而那句是
// 假的**,也是这个仓库里最贵的一句假话。编译器每次都写出 `domain.behaviour.test.ts`,里面的
// 断言打在业务结果上(CRUD 往返、越权 403、非法输入 422、汇总列等于明细之和、行级可见范围、
// 一步状态迁移),旁边还有一支 `contract.conformance.test.ts` 查契约漂移。十道题里
// `d3.2 关键路径测试` 全部拿 0.3、没有一题超过 0.6,而验收读到的就是交付自己写下的这句否认。
// 所以现在照实说:有哪几支、在哪、断言打在什么上,以及它们**不是**从需求逐条推出来的
// (那才是 `evidence` 补的那一半)。
const GENERATED_SUITES = [
  ['server/manus-domain/domain.behaviour.test.ts',
    '编译器按契约写出的业务断言 —— CRUD 往返、越权被服务端拒（403）、非法输入被拒且不落库'
    + '（422）、汇总列等于明细之和、行级可见范围、一步状态迁移。断言打在数据库读回的结果上。'],
  ['server/manus-domain/contract.conformance.test.ts',
    '契约漂移 —— 运行时读到的实体、字段、状态机与 `industry/final-app-definition.json` 逐项对齐。'],
];

async function suiteSection(appRoot, evidence) {
  const bound = new Set(Object.values(evidence?.tests ?? {})
    .flatMap(entry => (Array.isArray(entry) ? entry : [entry]))
    .map(entry => (typeof entry === 'string' ? entry : entry?.path))
    .filter(Boolean));
  const manifest = await readJson(path.join(appRoot, 'package.json'));
  const command = manifest?.scripts?.test ? `pnpm test  # 或：npm test（${manifest.scripts.test}）` : null;
  if (bound.size === 0) {
    // 实际写出来的那几支,逐个落地确认过再列 —— 宁可少说一支,不可说一支不存在的。
    const present = [];
    for (const [file, what] of GENERATED_SUITES) {
      if (await exists(path.join(appRoot, file))) present.push(`\`${file}\` —— ${what}`);
    }
    if (present.length === 0) {
      return command
        ? [`这份交付没有验收测试。模板自带的套件用 \`${command.split('#')[0].trim()}\` 运行。`]
        : ['这份交付没有验收测试，也没有声明测试命令。'];
    }
    return [
      ...present,
      command ? `全部跑一遍：\`${command}\`` : null,
      '这些断言打在业务结果上（记录真的落库了、越权真的被拒了、汇总真的等于明细之和），'
        + '不是「函数被调用过」；每一趟都包在 SAVEPOINT 里，跑完数据库和跑之前一样。',
      '**它们是按契约形状生成的，不是从需求逐条推出来的。**需求自有的那一半由 '
        + '`nocode evidence <root>` 补：它按 PRD 的验收句子生成断言并把结果绑成收据。'
        + '这份交付没有跑过它，所以上面这几支覆盖的是通用形状，不是这个产品特有的规则。',
    ].filter(Boolean);
  }
  return [
    ...[...bound].map(file => `\`${file}\` —— 需求自有的验收断言，evidence 已把它的结果绑成收据`),
    command ? `全部跑一遍：\`${command}\`` : null,
    '这些断言打在业务结果上（命令建出了记录、通知落到收件箱、越权被服务端拒），'
      + '不是「函数被调用过」；每一趟都包在 SAVEPOINT 里，跑完数据库和跑之前一样。',
  ].filter(Boolean);
}

export async function handover(root) {
  const appRoot = path.join(root, 'generated-app');
  const [plan, contract, capabilityPlan, preview, verify, smoke, business, url, trace] =
    await Promise.all([
      readJson(path.join(appRoot, 'industry/domain-plan.json')),
      readJson(path.join(appRoot, 'industry/final-app-definition.json')),
      readJson(path.join(appRoot, '.manus/capability-plan.json')),
      readJson(path.join(root, 'forge/preview.json')),
      readJson(path.join(appRoot, '.manus/verify-report.json')),
      readJson(path.join(appRoot, '.manus/smoke-report.json')),
      readJson(path.join(appRoot, '.manus/judge-business-report.json')),
      readJson(path.join(appRoot, '.manus/judge-url-report.json')),
      readJson(path.join(appRoot, '.manus/requirement-trace.json')),
    ]);
  const evidence = await readJson(path.join(appRoot, '.manus/semantic-evidence.json'));
  // 哪个数据库,以及凭什么。run root 的记录带请求原句;产物那份是权威的目标。
  const [databaseRecord, databaseTarget] = await Promise.all([
    readJson(path.join(root, 'database-target.json')),
    readJson(path.join(appRoot, '.manus/database-target.json')),
  ]);
  const appPackage = await readJson(path.join(appRoot, 'package.json'));
  // 适配器源码，用来把环境变量名从实现里读出来而不是在文档里抄一份。读不到就退化成
  // 「只列声明的那些」，不是报错——接入说明少一行好过交付说明生成不出来。
  const adapterSource = await readFile(
    path.join(appRoot, 'server/manus-domain/integrations.ts'), 'utf8').catch(() => null);
  const envKeys = await environmentKeys(appRoot);
  const fixturePlan = await readJson(path.join(appRoot, 'industry', 'fixture-plan.json'));
  const suite = await suiteSection(appRoot, evidence);
  if (!plan && !contract) {
    return {
      status: 'not-generated',
      detail: `No contract under ${appRoot}. \`nocode scaffold <root>\` writes it; this command reads it.`,
    };
  }
  const app = contract?.app ?? contract ?? {};
  const name = app.name ?? plan?.template ?? '这个产品';
  const seeded = listOf(app.entities).map(entity => entity?.label ?? entity?.name).filter(Boolean);

  const body = [
    `# ${name} — 交付说明`,
    '',
    app.subtitle ? `> ${app.subtitle}` : null,
    '',
    '## 打开它',
    '',
    preview?.url
      ? `本次运行的地址：${preview.url}（\`nocode preview <root>\` 起的开发服务器；端口不是常量，`
        + '服务端在第一行输出里announce它实际占到的那个）'
      : '还没有运行地址 —— `nocode preview <root>` 会返回一个。',
    '',
    '```bash',
    'corepack enable                  # 每台机器一次',
    'pnpm install --frozen-lockfile   # 或：npm ci（两份锁文件装出同样的直接依赖）',
    'pnpm dev                         # 或：npm run dev',
    '```',
    '',
    '数据库迁移在启动时自动执行，演示数据由 `nocode fixtures <root> --apply` 写入，'
      + '`preview` 起服务时会再核对一遍。',
    '',
    runtimeSection(appPackage),
    '',
    databaseSection(databaseRecord, databaseTarget),
    '',
    configSection(envKeys, databaseRecord?.provider ?? databaseTarget?.provider ?? 'local-sqlite'),
    envExampleFile(appRoot, plan)
      ? '\n配置示例：`generated-app/.env.example` —— 集成凭据的环境变量模板，复制为 `.env` 后填值；留空即 mock。'
      : null,
    '',
    '## 怎么登录',
    '',
    accountsSection(plan),
    '',
    '## 角色能做什么',
    '',
    bullet(rolesSection(plan) ?? ['（这份契约没有声明角色）']),
    '',
    '## 哪些是真跑的，哪些只是记录',
    '',
    bullet(disclosureSection(plan, capabilityPlan)),
    '',
    ...(integrationHookupSection(plan, adapterSource)
      ? ['## 接上真实的外部服务', '', bullet(integrationHookupSection(plan, adapterSource)), '']
      : []),
    '## 到期提醒与周期任务',
    '',
    bullet(scheduleHookupSection(plan)),
    '',
    // 录屏的位置。验收判据要「核心页面截图与关键操作录屏」，而证据放在 `.manus/` 下、
    // 没有任何一句话指向它时，等于没录 —— 这份文件是交付物里唯一会被读的索引。
    listOf(smoke?.verdict?.videos ?? smoke?.videos).length
      ? [
        '## 关键操作的录屏',
        '',
        bullet(listOf(smoke?.verdict?.videos ?? smoke?.videos).map(file => `\`${file}\``)),
        '',
        '每个文件是一条被真的点过的流程（动词-页面-角色）。`nocode smoke <root> --no-video` 可以关掉录制。',
        '',
      ].join('\n')
      : null,
    '## 交付时这些门的结果',
    '',
    bullet(gatesSection({ verify, smoke, business, url })),
    trace?.summary
      ? `\n需求逐条追溯：\`generated-app/.manus/requirement-trace.json\`（`
        + `${trace.summary.mapped ?? '?'}/${trace.summary.total ?? '?'} 条已映射到契约键）`
      : null,
    '',
    '## 交付自带的测试',
    '',
    bullet(suite),
    '',
    '## 演示数据',
    '',
    `${seeded.length} 个实体带预置演示数据：${seeded.join('、')}。`,
    '全部为验收用途生成，不含真实个人或生产数据；`nocode fixtures <root> --review` 可以逐条看到它们。',
    seededAccountsSection(plan, fixturePlan),
    '',
  ].filter(line => line !== null).join('\n');

  return {
    status: 'ok',
    path: path.join(root, 'HANDOVER.md'),
    body,
    accounts: (plan?.evalAccess?.accounts ?? []).length,
    disclosures: disclosureSection(plan, capabilityPlan).length,
    envExample: envExampleFile(appRoot, plan),
  };
}

// 配置模板,和 HANDOVER.md 一起写。
//
// D3.1 要「配置示例」,D6.3 一类的集成条目要「提供配置模板」:凭据取自哪个环境变量,
// HANDOVER 的披露段说了,但一个评审在干净机器上要的是一份能 `cp .env.example .env` 的
// 文件。只列集成声明的键 —— 它们是这个产品**自己**的配置;框架自己读的十来个键
// (端口、构建模式)不是部署者要填的东西,列进去反而像要人填。
// 一个不声明任何集成的产品不写这份文件:空模板比没有更坏。
function envExampleFile(appRoot, plan) {
  const lines = [];
  for (const integration of listOf(plan?.integrations)) {
    const envs = Object.values(integration?.config ?? {}).filter(value => typeof value === 'string');
    if (envs.length === 0) continue;
    lines.push(`# ${integration.label ?? integration.id} (${integration.kind ?? 'mock'}): 未设置时落到 mock 适配器,消息进发件箱、不出网`);
    for (const name of envs) lines.push(`${name}=`);
    lines.push('');
  }
  if (lines.length === 0) return null;
  return {
    path: path.join(appRoot, '.env.example'),
    body: ['# 复制为 .env 后填入真实值;真实凭据不要提交到仓库。', '', ...lines].join('\n'),
  };
}
