// Two things a request can ask for that this skill will not deliver, said at `brief` — the
// one moment saying it is free.
//
// Both come from the same acceptance review, and neither is a defect in the product that
// shipped. They are a mismatch between what was asked for and what this flow builds, and the
// cost of not saying it is that nobody finds out until a reviewer scores it:
//
//   「当前技术形态是 React/Vite/Express/SQLite，并非需求指定的 Bootstrap 5、PHP 与
//     Netlify JAMstack」
//   「当前只有 3 个练习、2 个食物，距离 1323 个练习导入要求很远」
//
// The first is unfixable here and the second is unfixable anywhere: `scaffold` emits one
// template — React + Vite + Express + SQLite — and a generator that invented 1,323 exercise
// names would be inventing 1,320 facts about the business. What both need is a sentence
// before the twenty minutes, not after.
//
// The stack half is detected from the request's own vocabulary, and the vocabulary is the
// point: that review's request never writes the word "PHP" as a stack declaration. It writes
// `password_hash()`, `uniqid()` and 「上传目录需配置 .htaccess 阻止 PHP 执行」 — a document
// authored against PHP and Apache, in three places that read as implementation notes. Named
// runtimes are listed too, but the function names are what actually fire.

// Each entry is one runtime this template is not, and the words that only appear in a request
// written for it. Deliberately not listed: `MySQL` and `PostgreSQL` alone — a request naming a
// database is answered by `scaffold`'s own preflight and the handover note, and this file
// would only repeat it. What is here is a *rendering and hosting* stack, which nothing
// downstream mentions at all.
const STACKS = [
  { name: 'PHP', test: /\bphp\b|password_hash\s*\(|\buniqid\s*\(|\bmysqli_|\bhtaccess\b|\.htaccess|\bcomposer\.json\b|\blaravel\b|\bwordpress\b/iu },
  { name: 'Bootstrap', test: /\bbootstrap\s*[3-5]\b|\bbootstrap css\b|\bcol-md-\d|\bnavbar-toggler\b/iu },
  // Cloudflare 不在这一行里过了很久,而它是这份名单上最常被点名的托管平台。一份交付的验收
  // 把它和路由/表单/校验/动画栈一起记成同一条(0.48,权重 15%):「完成指定路由/表单/校验/
  // 动画栈与 Cloudflare 构建适配」。`wrangler` 和 `workers`/`pages` 的组合是这类文档的
  // 自有词汇 —— 和 PHP 那条同一个道理,一份对着 Cloudflare 写的需求会写 `wrangler.toml`,
  // 不一定写「用 Cloudflare」。
  { name: '静态托管 / JAMstack', test: /\bnetlify\b|\bjamstack\b|\bgithub pages\b|\bvercel\b|\bhugo\b|\bjekyll\b|\bgatsby\b|\bcloudflare\b|\bwrangler(?:\.toml)?\b|\bworkers?\.dev\b|\bcloudflare\s+(?:pages|workers|d1|kv)\b/iu },
  // 指定的前端库栈。上面几条问的是**哪个运行时**,这一条问的是**这个 React 应用里用哪几个库**
  // —— 而这个流程一个都不选:路由是 wouter,表单和校验是 `EntityForm` 自己那一套,动画没有栈。
  //
  // 和 Bootstrap 那条同一种代价,也同一种便宜:照建并在交付说明里讲清,读者看到的页面仍然是
  // 对的。不说的代价是评审按「指定技术栈未落实」扣一整项 —— 那是一份交付里 15% 权重的那一条,
  // 而它在十五分钟之前只值一句话。
  //
  // 只列名字够独特的库:`zod`、`framer-motion`、`react-hook-form` 在别的意思上不成词。
  // `router` / `form` / `motion` 这些裸词有意不列,它们在任何一份需求里都是普通名词。
  { name: '指定的前端库栈（路由 / 表单 / 校验 / 动画）', test: /react[- ]hook[- ]form|\bformik\b|\byup\b|\bzod\b|framer[- ]motion|\bgsap\b|react[- ]router(?:[- ]dom)?|\btanstack\s+(?:router|query|table)\b|\bredux(?:[- ]toolkit)?\b|\bzustand\b|\brecoil\b|\bmobx\b|\bant\s*design\b|\bantd\b|\bchakra\s*ui\b|\bmaterial[- ]ui\b|\bmui\b/iu },
  // Next.js —— 这张表里最贵的那个漏网的。
  //
  // 它是最常被点名的 React 元框架,而这一行原先只有 Nuxt(它的 Vue 对应物),Next 一个字都没有。
  // 于是一份写着「用 Next.js」的请求跑出一个 Vite + wouter 的应用,而交付说明**一句都不说** ——
  // 正是同一条 15% 权重的判语:「Align the implementation with the declared frontend stack」。
  //
  // 和这张表其余各条同一种便宜:照建,并在交付说明里讲清这个流程用的是什么。
  //
  // `\bnext\.js\b` 和 `\bnextjs\b`,不是裸的 `next`:后者在任何一份需求里都是「下一个」。
  // `app router` / `getServerSideProps` / `use client` 是它独有的说法,写了这些等于点了名。
  //
  // `remix` 试过,删掉了:在 416 个包的语料上标定,它命中 `toc-music-artist-showcase` —— 那是
  // 一首歌的**混音**,不是那个框架。一个在自己领域里是普通名词的词,不该出现在这张表里。
  //
  // Next.js 留着,尽管同一次标定里它命中 2 个包(`toc-resume`、`toc-freelancer`),而两处都是
  // 简历/作品集把它当**技能标签**列在内容里,不是在声明这个产品拿什么建。留着是因为代价不对称:
  // 这张表只出一句交付说明,误报的代价是多说一句「这个流程用的是 Vite + React」;漏报的代价是
  // 评审按「指定技术栈未落实」扣掉 15% 权重的一整项。这条判断和这张表其余各条同一个道理。
  { name: 'Next.js', test: /\bnext\.js\b|\bnextjs\b|\bapp\s+router\b|getServerSideProps|getStaticProps|['"]use client['"]/iu },
  { name: 'Vue / Angular / Svelte', test: /\bvue(?:\.js| 3| 2)\b|\bnuxt\b|\bangular\b|\bsvelte(?:kit)?\b/iu },
  { name: 'Django / Rails / Spring', test: /\bdjango\b|\bruby on rails\b|\bspring boot\b|\b\.net core\b|\basp\.net\b/iu },
  // A low-code platform, which is the most expensive miss of the lot and the one this file
  // was silent on. The others above are a *rendering* stack: a request naming Bootstrap
  // wants different CSS. A request naming Frappe wants a different product — its acceptance
  // criteria are that platform's own commands, and no amount of building the right domain
  // can satisfy them.
  //
  // Measured on a delivered HR console. The PRD's §6 asked for `bench --site mymoka.localhost
  // migrate` to pass, for every DocType/Workflow/Notification/Role to be declared as app
  // fixtures, and for the notifications to be visible in Email Queue. The product that
  // shipped was correct React + tRPC + SQLite, its own DESIGN.md said so, and the acceptance
  // review still filed 「交付技术形态不符合 PRD」 as a P0 and turned its strictness up for it —
  // the same product was scored 68 on page coverage alone and 52 once that P0 was counted.
  // Sixteen points that no defect fix can reach, decided twenty minutes before this flow
  // could have said one sentence.
  //
  // The vocabulary is the platform's own plumbing rather than its name, for the reason the
  // PHP entry gives: a document authored against Frappe writes `DocType` and `bench` in its
  // acceptance criteria whether or not it ever writes 「用 Frappe」. `bench` needs a
  // subcommand beside it — the word alone is a workbench, a seat and a database bench.
  // Calibrated over the 919 request strings in `evals.json` and `trigger-evals.json`: 0 hits,
  // so this is silent on everything shipped and speaks on the family that measured it.
  //
  // `kind: 'platform'` 是这张表上唯一带这个标记的一条,而标记本身就是上面那两段的结论:
  // 其余各条要的是**另一套渲染**(Bootstrap 要另一份 CSS,Next.js 要另一个路由器),照建
  // 加一句交付说明,读者看到的页面仍然是对的;这一条要的是**另一个产品**,它的验收项是那个
  // 平台自己的命令,建对领域也满足不了一条。两者此前共用同一句 `decide` —— 最贵的那一类和
  // 最便宜的那一类说同样的话,而这份文件自己把前者称作 "the most expensive miss of the lot"。
  //
  // 带这个标记的命中会在 `derive` 阶段**拦下来**(`NOCODE_PLATFORM_STACK_UNSUPPORTED`),与
  // 「请求要对外 REST 接口」那道门同构:一个逃生 flag,一句必须有人说出口的话。REST 那道是
  // block 而这一条只是 stderr 上的一段 JSON,这个不对称正是那份 HR 台账交付的来历 —— REST
  // 被显式放行过(有人做了决定),而技术形态这条从来没有「决定」这个动作。
  //
  // 原生移动端那条**有意**不标:它介于两者之间(发出去的是 web SPA 而请求要的是 app),而且
  // 是这张表唯一出过误报的一条(「小程序设置」是酒店后台的一个页面)。拦错的代价是拦下一份
  // 本来能交付的产品,比多说一句话贵得多。它留在 note 里。
  { name: '低代码平台（Frappe / Odoo / Salesforce 等）', kind: 'platform', test: /\bfrappe\b|\berpnext\b|\bbench\s+(?:--site|start|migrate|new-app|build)|\bdoctype\b|\bhooks\.py\b|\bsite_config\.json\b|\bemail\s+queue\b|\bodoo\b|\bapex\s+(?:class|trigger)\b|\bservicenow\b|\bpower\s*apps\b/iu },
  // Narrowed after the only false positive this file produced. A 785 KB hotel PRD names
  // 小程序 53 times and every one of them is the page 「小程序设置」 — a settings screen for a
  // mini-program integration, which is a feature of a web console and not a request to build
  // one. So the platform word has to sit next to a word about *building* it; the SDK names
  // below need no such company, because nothing else is called SwiftUI.
  //
  // Narrowed twice. The first attempt let 小程序 be followed by 端 within six characters,
  // which the same document satisfied with 「小程序设置端到端」 — 端到端 is the test-plan
  // phrase, not a client. A one-character alternative is not a word, and this is the third
  // time in this session that a short fragment matched something it is merely spelled
  // inside; the working rule is to match a phrase, never a character.
  { name: '原生移动端', test: /\bswiftui\b|\bandroid studio\b|\bflutter\b|\breact native\b|(?:开发|构建|交付|做一个|上架)[^。；\n]{0,8}(?:微信)?小程序|(?:微信)?小程序(?:开发|应用|版本|客户端)/iu },
];

// What this flow actually emits, said once so the finding can print it.
export const TEMPLATE_STACK = 'React + Vite + Express + SQLite（web-db-user 模板，唯一一份）';

// 「这一期不要后端」—— 请求划的交付边界,而不是它选的框架。
//
// 上面那张 `STACKS` 表建模的是**哪个**运行时:一份写着 PHP 或 Bootstrap 的请求要的是另一套
// Storage vocabulary is a review signal, never a delivery decision.
const LOCAL_DATA_LAYER =
  /\bindexed\s?db\b|\blocalstorage\b|\bsession\s?storage\b|\bdexie\b|\bpouchdb\b|本地\s*(?:存储|持久化|数据库)|存(?:在|到|入)\s*(?:浏览器|本地)|浏览器\s*(?:本地)?\s*(?:存储|持久化)|离线优先|offline[- ]first|local[- ]first/iu;

/** 请求里把数据层划在浏览器内的原话,最多四段。 */
export function localDataLayerAsked(request) {
  const found = String(request ?? '').match(new RegExp(LOCAL_DATA_LAYER.source, 'giu')) ?? [];
  return [...new Set(found.map(phrase => phrase.trim()))].slice(0, 4);
}

const DELIVERY_BOUNDARY =
  /(?:仅|只)(?:构建|开发|实现|做|需要)?前端|纯前端|不(?:包含|需要|涉及|实现|做|接|用|连)后端|(?:不|无需)(?:包含|需要|涉及|实现)[^。；\n]{0,24}(?:API\s*路由|服务器函数|数据库表)|front[- ]?end[- ]only|no\s+back[- ]?end|client[- ]side\s+only/iu;

/** Explicit exclusions only. Storage technology cannot infer authority or scope. */
export function deliveryBoundaryAsked(request) {
  const found = String(request ?? '').match(new RegExp(DELIVERY_BOUNDARY.source, 'giu')) ?? [];
  return [...new Set(found.map(phrase => phrase.trim()))];
}

/** `[{ stack, evidence }]` for every foreign stack the request's own words name. */
export function stackMismatches(request) {
  const text = String(request ?? '');
  return STACKS
    .map(({ name, kind, test }) => ({ stack: name, kind, evidence: text.match(new RegExp(test.source, 'giu')) }))
    .filter(entry => entry.evidence?.length)
    .map(entry => ({
      stack: entry.stack,
      ...(entry.kind ? { kind: entry.kind } : {}),
      evidence: [...new Set(entry.evidence.map(word => word.trim()))].slice(0, 5),
    }));
}

/**
 * 命中里「要的是另一个产品」的那些 —— 见 `STACKS` 里 `kind: 'platform'` 那段。
 * `derive` 的门读这一个,`brief` 的 note 读全部。
 */
export function platformMismatches(request) {
  return stackMismatches(request).filter(entry => entry.kind === 'platform');
}

export const PLATFORM_STACK_CODE = 'NOCODE_PLATFORM_STACK_UNSUPPORTED';
export const PLATFORM_STACK_ESCAPE_FLAG = '--allow-foreign-platform';

/**
 * `derive` 阶段的拦截,与 `externalApiFinding` 同构:请求点名的是一个低代码平台,而这个流程
 * 发的是 `TEMPLATE_STACK`。不实现那个平台,只是不再让这件事无声地走完二十分钟。
 */
export function platformStackFinding(request, { allowForeignPlatform = false } = {}) {
  const platforms = platformMismatches(request);
  if (platforms.length === 0 || allowForeignPlatform) return null;
  const [first] = platforms;
  return {
    severity: 'block',
    code: PLATFORM_STACK_CODE,
    detail: `请求是对着${first.stack}写的（原话里出现 `
      + `${first.evidence.map(word => `\`${word}\``).join('、')}），而这个流程只发一份模板：`
      + `${TEMPLATE_STACK}。`,
    why: '这不是渲染栈的差别 —— 换 CSS、换路由器都还是同一个产品，照建加一句交付说明就够了。'
      + '一份对着这类平台写的需求，它的验收项是那个平台自己的命令：`bench --site … migrate` 要通过，'
      + '每个 DocType / Workflow / Role 要作为 app fixtures 声明，通知要在 Email Queue 里看得见。'
      + '建对领域一条也满足不了。实测一份 HR 台账：交付出去的 React + tRPC + SQLite 本身是对的，'
      + '页面覆盖单独评 68 分，而验收把「交付技术形态不符合 PRD」记成 P0 之后是 52 分 —— '
      + '十六分，没有任何一次缺陷修复够得到，而它在这个流程开跑前二十分钟只值一句话。',
    fix: '三条路，都要有人说出口，而不是让它无声走完：'
      + '(1) 技术形态就是交付物 —— 那这是错的技能，现在说比二十分钟后说便宜；'
      + '(2) 它是需求作者顺手写下的实现笔记，真正要的是一个能用的产品 —— '
      + `用 \`${PLATFORM_STACK_ESCAPE_FLAG}\` 重跑，并在交付说明里把发出去的技术形态写明；`
      + '(3) 需求方能接受换形态但验收项要跟着改 —— 先改验收项，再跑。'
      + '不要把那个平台的命令写进交付说明充数：它们在这个产品上一条都执行不了。',
    requestNames: platforms,
  };
}

// A record count the request states as a volume to be *loaded*, not as a demo to be shown.
//
// The threshold is what separates the two readings. 「1323 个练习」 is an import; 「3 个套餐」
// is a product decision this generator already honours through `recordCountFor`, whose counts
// are bounded by real supply — the vocabulary has six names for a family, not a thousand. 200
// is well above anything an authored pack asks for and well below the volumes that mean a
// migration.
const BULK_FLOOR = 200;
const BULK = /(\d[\d,]{2,})\s*(?:个|条|项|名|种|款|份|道)?\s*([^\s，。；、,.;\n]{0,10}?)\s*(?:的)?\s*(?:导入|载入|批量|预置|初始化|入库|录入|迁移|\bimport|\bseed|\bmigrat|\bbulk)|(?:导入|载入|批量|预置|初始化|入库|录入|迁移|\bimport(?:ing)?|\bseed(?:ing)?|\bmigrat\w*|\bbulk)\s*(?:约|大约|超过|about|over|~)?\s*(\d[\d,]{2,})/giu;

/** `[{ count, phrase }]` for every stated bulk volume above the floor. */
export function bulkDataExpectations(request) {
  const found = [];
  for (const match of String(request ?? '').matchAll(BULK)) {
    const count = Number(String(match[1] ?? match[3] ?? '').replace(/,/gu, ''));
    if (!Number.isFinite(count) || count < BULK_FLOOR) continue;
    found.push({ count, phrase: match[0].trim().slice(0, 40) });
  }
  return found;
}

// A file the request hands over, as opposed to a file format the product should accept.
//
// The two read alike in prose and call for opposite actions. 「支持用户通过图片上传、cvs、excel
// 上传进行批量信息录入」 is a *feature*: the product needs an import surface. 「原始数据在
// 档案-原始备份.zip」 is an *attachment*: the product needs those rows in it, and
// `forge data` puts them there without one of them entering a prompt.
//
// A filename is what separates them, so that is what this matches — an extension preceded by
// a non-space run — and never the bare word `csv`/`excel`, which is how the feature half is
// always written. Extensions are limited to tabular and archive: `.json` would fire on
// `package.json` and `composer.json`, which requests name for reasons that have nothing to
// do with data, and `.html`/`.md` are documents rather than rows.
//
// What comes back is the *phrase* the filename sits in, not a path, and the key says so.
// Chinese prose puts no separator in front of a filename — 「请基于档案-原始备份.zip」 is one
// unbroken run — so a match carries whatever precedes it, and every rule tried for trimming
// that was a guess about which characters are verbs. Over-capturing three characters is
// cosmetic; missing the attachment is the twelve minutes this exists to prevent. The reader
// confirms the real path against the disk, which it has to do regardless.
//
// Why it is worth a check at all. A measured run was handed a 24-file archive in the first
// sentence of its request, found no step in this skill that mentioned attachments — there
// was none, `forge data` went unnamed here until this was written — hand-wrote a 550-line
// script to transcribe part of it, and learned the command existed twelve minutes later from
// a warning that only fires for files already copied under the run root. `brief` reads the
// request, the request names the file, and this is the moment saying so is free.
const ATTACHMENT = /[^\s，。；、,;:!?"'（）()[\]{}]+\.(?:zip|csv|tsv|xlsx|xls)\b/giu;

/** `[phrase]` for every data file the request names by filename, deduplicated. */
export function attachmentFiles(request) {
  const found = String(request ?? '').match(ATTACHMENT) ?? [];
  return [...new Set(found)].slice(0, 6);
}

// The third family: a *runtime capability* the request asks for that this flow has no way
// to build, whatever domain it is handed.
//
// The stack list above is about how the product is rendered and hosted. This is about what
// it can do once it runs, and the two fail differently: a Bootstrap request gets a working
// product with different CSS, while a request for 「VIP 车辆播放礼貌语音」 gets a `status`
// column holding the word 「礼貌语音」 and no sound. Every static gate passes — the field is
// declared, seeded, drawn and searchable — because a column is exactly what was built.
//
// Measured on a delivered 車輛 console. Its PRD names differentiated voice guidance in four
// separate sections and the acceptance review scored 「语音提示只是数据字段」 among the
// reasons it judged the product 不可验收. `brief` had listed 语音 in `REQUEST_GAP` at minute
// one, in a list of 160 terms of which 158 were incidental phrasing — which is why that list
// is not read and this one is: it names the family, says the flow does not build it, and
// says the one thing worth doing about it.
//
// Not a refusal and not a defect. Naming it costs nothing at `brief` and buys a handover
// sentence; not naming it costs the reviewer's own reading of what the product claims.
//
// Every entry is a phrase, never a character: 语音 alone is a 语音留言 column (a real field
// this flow does build), 支付 alone is 支付状态, and 打印 alone is 打印日期. The word has to
// name the *doing* of it. Calibrated over the request corpus in `evals/` — 0 hits, so this
// speaks only where a request actually asks for the capability.
const CAPABILITIES = [
  // 深色界面 —— 请求点名要，而这套栈做不出来。
  //
  // `compile-theme.mjs` 从头到尾是按**浅色底**解对比度的（它自己的注释:「on a light ground
  // darkening is what raises contrast」），而语料 417 个包里 `colorScheme` / `prefers-color-scheme`
  // 出现 **0** 次:没有一个键能声明它，也没有一条编译路径能兑现它。
  //
  // 一份土耳其经销商销售交付的 D2 判词是「把登录页和核心产品带进请求要的深色 BTA 视觉语言」——
  // 产品交出去的是浅色，而交接说明里一个字都没提。这和语音播报是同一类:请求点了名，产品做的是
  // 另一件事，**而这件事从屏幕上看不出是"没做"还是"做成了这样"**。所以它属于这张表。
  // 只认**祈使**的说法。请求语料里有大量**描述**一个已经是暗色的应用的散文
  // (「土耳其语暗色主题 dajgo-forge 生成应用」),按词命中会把它们全判成「要深色」——
  // 语料静默门第一次就把那一版打回来了。所以要求前面跟着一个动词。
  { name: '深色界面 / 深色主题',
    test: /(?:做成|改成|换成|切换成|使用|采用|需要|要求)\s*(?:深色|暗色|夜间)(?:模式|主题|界面|风格)|(?:做|建|开发|设计|生成)(?:一个|一套)?[^\n]{0,8}?(?:深色|暗色)(?:模式|主题|界面)|(?:深色|暗色)(?:模式|主题|界面)(?:的)?(?:设计|风格|视觉)|\b(?:want|need|use|make|build|switch to)\b[^\n]{0,20}\bdark[- ](?:mode|theme)\b/iu },
  { name: '语音播报 / 语音合成',
    test: /语音(?:播报|提示|播放|合成|导航|通知)|播报语音|语音朗读|朗读功能|\bTTS\b|text[- ]to[- ]speech|speech synthesis/iu },
  { name: '短信 / 邮件发送',
    // 「邮件+站内」「仅邮件 + 站内通知」「Email Queue」是 PRD 通知表的渠道栏写法 —— 一份 HR PRD
    // 六行通知需求全用这种形状,原词表一条都没响,交付时邮件触达就没人说它没做。
    // 请求语料 46 条零命中;101 份 PRD 命中 3 份,全是带通知表的。
    test: /短信(?:验证码|通知|提醒|发送|推送)|发送短信|\bSMS\b|邮件(?:通知|提醒|发送|推送|队列|触达)|发送邮件|邮件\s*[+＋/、和与]\s*站内|站内\s*[+＋/、和与]\s*邮件|(?:通知|提醒)(?:触达|队列|日志)|\bEmail\s*Queue\b|\bNotification\s*Log\b|send(?:s|ing)? (?:an )?email|email notification/iu },
  { name: '扫码 / 摄像头 / OCR',
    test: /扫码|扫一扫|条码扫描|二维码扫描|摄像头(?:识别|拍照|采集)|拍照(?:上传|识别|打卡)|barcode scan|\bOCR\b|车牌识别/iu },
  { name: '在线支付 / 收单',
    test: /微信支付|支付宝支付|在线支付|支付网关|收银台|发起支付|\bstripe\b|payment gateway|支付回调/iu },
  { name: '实时推送 / 长连接',
    test: /实时推送|消息推送|长连接|\bwebsocket\b|push notification|服务端推送|\bSSE\b/iu },
  { name: '打印 / 小票',
    test: /小票打印|标签打印|打印机|打印小票|条码打印|print receipt|热敏打印/iu },
  { name: '硬件 / 门禁 / 物联网',
    test: /读卡器|闸机|道闸|门禁(?:设备|硬件|控制)|蓝牙(?:连接|设备)|\bIoT\b|物联网设备|传感器采集/iu },
  { name: '离线可用',
    test: /离线可用|离线使用|断网(?:可用|使用)|offline[- ]first|离线模式/iu },
  // The three below were added after a delivered 行政成本 console, whose acceptance review
  // scored 「合同与审批自动化」 as a hard gate failure and 「批量录入能力与需求不符」 as P1.
  // Each names something the product *does* have — a boolean, a switch, an import dialog —
  // standing where the request asked for the doing of it, which is the exact shape the
  // paragraph above describes for 语音播报. The reviewer's own summary of it:
  //
  //   「标记飞书待办已推送」只把 feishuTodoSent 改成 true
  //   「启用周期审批」只把 enabled 改成 true
  //   到期提醒只是一个布尔字段
  //
  // None of that is a bug in the workflow engine: `update_record` did what it was asked. It
  // is a capability nothing downstream of `derive` can supply, and every static gate passes
  // because a field with a true in it is exactly what was built.
  { name: '飞书 / 企业微信 / 钉钉 集成',
    test: /飞书.{0,4}(?:推送|提醒|通知|待办|同步|机器人|消息|审批)|(?:推送|同步)(?:到|至)?飞书|企业微信.{0,4}(?:推送|通知|提醒|待办|审批|同步)|钉钉.{0,4}(?:推送|通知|提醒|待办|审批|同步)|\blark\b.{0,6}(?:push|notif|todo)|webhook\s*推送/iu },
  // A scheduler, which this stack has none of: nothing in the generated server runs when
  // nobody is looking at it. A workflow fires on a record command or on a create, and both
  // of those are somebody pressing something.
  { name: '定时 / 周期自动触发',
    // 「面试前 1 天提醒」「Days Before」:一个没有人按任何东西时要响的提醒,和「到期提醒」
    // 是同一件事,只是锚在一个相对日期上。请求语料 46 条零命中。
    test: /定时(?:任务|触发|执行|扫描|推送|提醒|轮询)|自动化(?:发起|触发|生成)|自动(?:发起|生成)(?:审批|工单|账单|单据)|周期.{0,6}自动化?(?:发起|触发|生成)|到期.{0,6}(?:提醒|预警|扫描|通知)|(?:提前|前)\s*[0-9一二三四五六七八九十]+\s*(?:天|日|小时|分钟)\s*(?:自动)?(?:提醒|通知|预警)|\bDays?\s*Before\b|每(?:日|周|月|天|季度)自动|\bcron\b|scheduled\s+job|按月自动/iu },
  // 操作级二次验证 —— 和这一行其余几条一样,产品会把它**记下来**,而不是执行它。
  //
  // 一份医疗实验室 PRD 写着「密码和 PIN 分离安全,PIN 不可被系统保存,2 分钟无操作重新输入
  // PIN」「所有编辑操作记录 PIN、日期和时间」。交付出来的产品有一个 `PIN verification` 的
  // 事件类型、几条播种的审计行,没有任何一处输入框、没有服务端校验、没有超时。验收判
  // 「业务 PIN 完全未实现」,并且专门写了一句:静态审计样例里的「PIN verification」不能算实现
  // —— 权限与安全 0/5。
  //
  // 这不是 `evalAccess` 能答的题:那把口令放在**门口**,一次,而这里问的是**每次危险操作前**
  // 再验一遍身份,登录之后。两者一个是谁进得来、一个是这一步谁能按,和 `RESTRICTED_ACCESS`
  // 与 roles 的分法是同一条线。
  //
  // 和 `CAPABILITIES` 其余各条同一批标定:36 条请求语料 0 命中,普通登录散文(「支持管理员
  // 登录后台」「手机号和验证码登录」「设置多角色分级权限」)一条都不碰。
  { name: '操作级二次验证 / PIN 复核',
    test: /\bPIN\s*码?[^。；\n]{0,6}(?:验证|校验|输入|保护|解锁|确认|登录|鉴权)|(?:验证|校验|输入|重新输入|二次|再次)\s*PIN|操作(?:密码|口令)(?:验证|校验|确认)|二次(?:验证|确认|鉴权|授权)|敏感操作[^。；\n]{0,8}(?:验证|确认|授权)|(?:超时|无操作)[^。；\n]{0,10}(?:重新|再次)(?:输入|验证|登录)/iu },
  // A generated eval persona is deliberately static. It proves the server owns a role;
  // it does not make a row created in Users/Customers into an identity the server can
  // authenticate. The scored failure was exactly that substitution: both customer and
  // staff records survived refresh, but neither account could sign in.
  { name: '动态账号 / 身份生命周期',
    test: /(?:创建|新增|开通|添加|邀请)[^。；\n]{0,12}(?:客户|员工|管理员|用户)?(?:账号|账户)|(?:客户|员工|管理员|用户)(?:账号|账户)[^。；\n]{0,12}(?:创建|新增|开通|添加|邀请)|新(?:建|增|创建)[^。；\n]{0,14}(?:账号|账户)[^。；\n]{0,20}(?:登录|认证)|(?:账号|账户)[^。；\n]{0,20}(?:创建时|初始|设置的)[^。；\n]{0,10}(?:凭据|密码)[^。；\n]{0,10}登录/iu },
  // The import surface is the one entry here that is *partly* built, and the wording of the
  // note says so: `RecordImportDialog` reads CSV/TSV and tells the reader to save an
  // Excel file as CSV first. An `.xlsx` is a zip of XML and nothing in this stack unpacks
  // one; a photograph of a receipt is a capability away again. Matched on the same sentence
  // saying 图片上传 and 批量录入 — which is how the feature half is always written, and is
  // the half `ATTACHMENT` above deliberately does not claim.
  // 票据/短信的**内容解析**,而不是发一条短信。
  //
  // 这条是从一份评分报告倒推出来的,而两条既有词表都够不着它:「短信 / 邮件发送」建模的是
  // *发出去*(`短信验证码`、`发送短信`),这份请求要的是把*收到的*银行短信粘进来解析;
  // 「扫码 / 摄像头 / OCR」列了票据、发票、单据,唯独没有「收据」。于是一份 PRD 把「收据解析、
  // 短信解析」写在核心流程里,brief 只因为文中恰好出现英文 `OCR` 和 `SMS` 才说了一句 ——
  // 换一份只写中文的同类请求,一个字都不会说。
  //
  // 代价是实测过的:那份产品的这一项被判 0.30,占 20% 权重,是全部加权失分里最大的一块。
  // 这个流程建得出「收据」这张表和它的状态,建不出「输入→提取→可编辑审阅→保存」这条链路里
  // 的提取那一步。
  { name: '票据 / 短信 内容解析录入',
    test: /收据(?:识别|解析|录入|提取)|识别(?:收据|小票)|(?:上传|拍照|粘贴)[^。；\n]{0,16}(?:收据|小票|票据|发票|短信)[^。；\n]{0,16}(?:识别|解析|提取|录入)|(?:解析|读取|导入|同步|抓取|提取)[^。；\n]{0,6}短信|短信(?:解析|导入|识别|提取|记账)|从短信[^。；\n]{0,6}(?:提取|识别|生成)|(?:收据|小票|票据|发票|短信)[^。；\n]{0,10}(?:自动)?(?:提取|识别|解析)(?![类型])/iu },
  // 渐进式 Web 应用。模板是一个 Vite + React 的 SPA:没有 manifest,没有 service worker,
  // 没有安装入口,也没有离线壳。既有的「离线可用」只认「离线可用/断网可用」这类说法,
  // 一份把要求写成 `PWA`、`service worker`、`添加到主屏` 的请求从它下面整个漏过去。
  { name: 'PWA / 离线壳（manifest、service worker）',
    test: /\bPWA\b|渐进式\s*Web\s*应用|service\s*worker|web\s*app\s*manifest|manifest\.json|添加到(?:主屏|桌面)|可安装到桌面|离线缓存/iu },
  { name: 'Excel 原生解析 / 图片识别录入',
    test: /excel\s*(?:上传|导入|录入|解析|模板)|(?:读取|导入|上传|解析)\s*excel|xlsx?\s*(?:上传|导入|解析)|图片(?:上传|导入)[^。；\n]{0,24}(?:批量|录入)|图片(?:识别|解析|录入)|照片(?:识别|解析|录入)|识别(?:图片|票据|发票|单据)|票据识别|发票识别/iu },
  // 下面四条是「AI 原生」那一类请求 —— 一份点名要造 ChatGPT / Claude.ai / Lovable 的产品。
  //
  // 实测一份这样的交付:请求写着「编程助手、研究型 AI 对话、语音交互、OTP 注册、积分用完强制
  // 登录、左侧代码 + 右侧实时预览」,而 `capabilityGaps` 对整份请求返回 `[]` —— **一个字都
  // 没说**。产品交出去是一个能用的运营控制台:实体、角色、状态机、积分账本全在,而上面那六件
  // 事一件都不在,每一件都以「一张表 + 一列状态」的形状躺在产品里(`Message` 表有 `sender`
  // 列写着「AI 助手」,却没有任何东西会生成那条回复)。这正是这张表存在的形状,而它当时的家族
  // 名单里:语音只有**播报/合成**没有**识别/转写**,`OTP` 一个词都没有,`大模型` 一个词都没有,
  // 「实时预览」一个词都没有。
  //
  // 按同一条纪律标定:46 条请求语料**零命中**;101 份 PRD 上「大模型」6 份、「语音识别」1 份、
  // 「OTP」0 份、「在线运行」1 份,逐条读过原句,全部是真命中(LLM 提供商配置与回退、AI 自动
  // 审批、调用 Groq / ChatGPT、AI 助手输出瓶颈建议、WhatsApp 语音消息转录、定制页实时预览)。
  //
  // 每一条都躲过了语料里同形不同义的那些句子,而这些句子正是标定的意义:
  //   「AI」裸词在 101 份里 101 命中 —— 全来自评分表样板 `BASE-AI-FREEFORM-001` 与
  //     「避免通用 AI 模板感」,所以 `AI` 后面必须跟着一个**动作**(回复/生成/审批/分析)。
  //   「沙箱」4 份全是**支付与邮件的沙箱凭证**(Stripe / Asaas / 邮件沙箱),不是代码沙箱。
  //   「可执行程序」「可执行代码」「搜索框可执行脚本」是交付形态与 XSS 检查,所以不认裸的
  //     `执行+代码/程序/脚本`,只认「在线/实时运行」与预览语境。
  //   「注册流程」在 101 份里命中 8 份 —— 普通 ToB 散文,所以这一族只认验证码与 OTP 本身,
  //     不认「注册」。
  //   「语音输入」那一条是评分档描述里的**变通方式**(输入区缺失时可以语音输入),不是需求,
  //     所以只认识别/转写/转录/交互。
  { name: '大模型对话 / AI 生成回复',
    test: /(?:类似|仿|对标|参考)[^\n]{0,14}(?:ChatGPT|Claude|Gemini|Copilot|Perplexity|Midjourney)|(?:接入|调用|集成|对接|配置|切换|触发)[^\n]{0,10}(?:大模型|大语言模型|\bLLM\b|\bGPT\b|ChatGPT|Claude|Gemini|OpenAI|Anthropic|Groq|文心|通义|豆包|DeepSeek|千问)|(?:大模型|大语言模型|\bLLM\b)\s*(?:提供商|供应商|配置|适配|回退|网关|接口|凭证|提示词)|\bAI\s*(?:回复|回答|应答|问答|生成候选|自动审批|分析|助手|客服|续写|润色|摘要|翻译)|AI\s*生成(?!的)|智能问答|多轮对话|上下文(?:理解|记忆)|流式(?:输出|回复|响应)/iu },
  { name: '语音识别 / 实时转写',
    test: /语音(?:交互|识别|转写|转录|转文字|转文本|听写)|录音(?:转写|转录|识别|转文字)|\bASR\b|speech[- ]to[- ]text|语音消息(?:转写|转录|识别)|实时字幕/iu },
  // 这个流程的门是一个身份选择器,声明了 `evalAccess` 之后是一张服务端校验的口令表。
  // 它发不出验证码,也校验不了验证码 —— 而「OTP 注册」「首次登录奖励」这类要求整条挂在
  // 一个自助注册 + 首登生命周期上,产品里只会剩下 `firstLoginRewardClaimed` 这个布尔列。
  { name: 'OTP / 验证码注册登录',
    test: /\bOTP\b|一次性(?:密码|验证码)|(?:短信|邮箱|邮件|手机号?)\s*验证码|验证码\s*(?:注册|登录|校验|验证|发送)|magic\s*link/iu },
  // 左边写代码、右边即时看到结果,是 Lovable / v0 那一类产品的**核心体验**,而这套栈里没有
  // 任何东西会运行用户交上来的代码:没有沙箱,没有构建,`ViewRenderer` 画的是记录。
  { name: '在线运行 / 实时预览沙箱',
    test: /(?:在线|实时|即时|浏览器内)(?:运行|执行|编译)|(?:代码|程序|脚本)\s*(?:在线)?(?:运行|预览|沙箱|沙盒)|代码\s*(?:运行|执行)环境|(?:左侧?)[^\n]{0,14}代码[^\n]{0,14}(?:右侧?)[^\n]{0,14}预览|\bWebIDE\b|在线\s*IDE|live\s*preview|code\s*sandbox|\bREPL\b|实时预览|即时预览/iu },
];

// A request that asks who may sign in at all, as opposed to who may do what once inside.
//
// The two are different questions and this flow answers them in different places. Roles and
// grants answer the second, and every product built here has them. The first is the door,
// and the door every scaffold routes is a persona chooser: anyone who opens the URL picks a
// role from a dropdown and gets that role's data. `verify` has always said so — see
// `signInReport` — in one sentence that reads the same whether the request asked for a
// restricted door or never mentioned access at all.
//
// Measured on a delivered 行政成本 console. Its request said 「仅开放指定人员账号登录权限，
// 暂不设置多角色分级权限，避免非相关人员接触合同等敏感数据」, and the acceptance review
// filed 「指定账号访问限制 失败」 as a hard gate with the note that the local runtime opens
// `/dashboard` straight into a demo administrator. Both halves of that are true and neither
// is news to this skill: the persona door is what it builds, and `evalAccess` is the payload
// key that puts an identifier and a passcode in front of it, server-checked. Nothing named
// that key at the moment it was the answer — `nocode payload derive` documents it, and a run
// reads that document to author entities.
//
// Calibrated on the same 46 requests as `CAPABILITIES`: **0 hits**, so this speaks only where
// a request actually restricts the door. It has to distinguish itself from ordinary login
// prose, which nearly every ToB request carries — 「支持管理员登录后台」, 「用户使用手机号和
// 验证码登录」, 「需要登录才能查看」 and 「设置多角色分级权限」 are all about roles or about
// a login existing, and none of them matches.
const RESTRICTED_ACCESS = /仅(?:开放|限|允许|对).{0,8}(?:指定|特定|授权|内部|白名单).{0,6}(?:人员|账号|用户|员工)|指定(?:人员|账号|用户)(?:账号)?(?:登录|访问|使用)|白名单(?:登录|访问|账号)|限制(?:登录|访问)(?:权限)?|不(?:开放|允许)(?:公开|对外)(?:注册|登录)|禁止(?:自助|公开)注册|账号(?:由|需)管理员(?:开通|分配|创建)|邀请制|仅内部(?:人员|员工)/iu;

/** The phrases in which this request restricts who may open the product at all, or `[]`. */
export function restrictedAccessAsked(request) {
  const found = String(request ?? '').match(new RegExp(RESTRICTED_ACCESS.source, 'giu')) ?? [];
  return [...new Set(found.map(phrase => phrase.trim()))].slice(0, 4);
}

/** `[{ capability, evidence }]` for every runtime capability the request asks this flow for. */
export function capabilityGaps(request) {
  const text = String(request ?? '');
  return CAPABILITIES
    .map(({ name, test }) => ({ capability: name, evidence: text.match(new RegExp(test.source, 'giu')) }))
    .filter(entry => entry.evidence?.length)
    .map(entry => ({
      capability: entry.capability,
      evidence: [...new Set(entry.evidence.map(word => word.trim()))].slice(0, 4),
    }));
}

/**
 * The `brief`-time note, or `null` when the request asks for neither. Shaped like the other
 * blocks `brief` prints: what was found, why it will not change, and what to do instead.
 */
export function requestStackNote(request) {
  const stacks = stackMismatches(request);
  const bulk = bulkDataExpectations(request);
  const attachments = attachmentFiles(request);
  const capabilities = capabilityGaps(request);
  const boundary = deliveryBoundaryAsked(request);
  const localStorage = localDataLayerAsked(request);
  if (stacks.length === 0 && bulk.length === 0 && attachments.length === 0
    && capabilities.length === 0 && boundary.length === 0 && localStorage.length === 0) return null;
  return {
    ...((boundary.length || localStorage.length) ? {
      deliveryBoundary: {
        status: 'needs-decision', requestNames: boundary, storageSignals: localStorage,
        modes: ['frontend-only', 'server'],
        detail: 'Storage names do not determine business authority. Explicit server exclusions remain binding.',
        decide: 'Run nocode delivery <root>; annotate exact request evidence and save a validated DeliveryDecision before derive/scaffold. Semantic judgments require independent review.',
      },
    } : {}),
    ...(stacks.length > 0 ? {
      stack: {
        builds: TEMPLATE_STACK,
        requestNames: stacks,
        // 带 `kind: 'platform'` 的命中要的是另一个产品,不是另一套 CSS,所以这里说的话也不同 ——
        // 两类共用一句 `decide` 时,最贵的那一类读起来和最便宜的那一类一样轻。
        ...(stacks.some(entry => entry.kind === 'platform') ? { status: 'needs-decision' } : {}),
        detail: 'The request is written against a stack this flow does not emit. `scaffold` '
          + 'has one template and no flag changes it, so this is a fact about the handover '
          + 'rather than something a later command can repair.'
          + (stacks.some(entry => entry.kind === 'platform')
            ? ' One of these is a low-code platform, which is a different case from a rendering '
              + "stack: its acceptance criteria are that platform's own commands, and building "
              + `the right domain satisfies none of them. \`derive\` refuses on this until `
              + `\`${PLATFORM_STACK_ESCAPE_FLAG}\` says someone decided.`
            : ''),
        decide: 'If the stack is the deliverable, this is the wrong skill and the answer is '
          + 'to say so now. If it is incidental — a PRD authored against whatever its writer '
          + 'had in mind, while the ask is a working product — carry on and put the shipped '
          + 'stack in the handover note in as many words.',
      },
    } : {}),
    ...(attachments.length > 0 ? {
      attachment: {
        namedIn: attachments,
        detail: 'The request names a data file — the phrase it appears in is above, so '
          + 'confirm the real path on disk. Seed records are otherwise generated, so a '
          + 'product built without reading it opens holding invented rows next to a real '
          + 'archive nobody loaded.',
        decide: 'After `scaffold`: `nocode data <root> <the file>` profiles it and asks for '
          + '`industry/data-mapping.json`, then `nocode data <root> --apply` compiles every '
          + 'row into the seed. **The rows never enter a prompt**, so the whole archive costs '
          + 'what three rows cost. Do not transcribe it by hand — that is the one thing this '
          + 'command exists to replace. Clean the source files before the first profile: '
          + '`--apply` checksums each one against the profile. If the file turns out to be a '
          + 'blank import template the product should *offer* rather than data it should '
          + 'hold, ignore this — nothing is blocked by it.',
      },
    } : {}),
    ...(capabilities.length > 0 ? {
      capabilityGap: {
        requestNames: capabilities,
        detail: 'The request asks for a runtime capability this flow does not build. What it '
          + 'will build instead is the *record* of it — a `status` column named after the '
          + 'thing, seeded, drawn and searchable — and every static gate passes, because a '
          + 'column is what was declared. A delivered vehicle console shipped 「语音提示」 as '
          + 'four option values and no sound, and its acceptance review read that as the '
          + 'product claiming a capability it does not have.',
        decide: 'Continue the fast path, but treat every named capability as an executable '
          + 'acceptance risk. Build the generic CRUD/state surface, verify any real adapter '
          + 'or identity path that exists, and say exactly what remains record-only. A status '
          + 'field, static row, boolean switch or success toast must never be presented as proof '
          + 'that an integration, scheduler, parser or account lifecycle actually ran.',
      },
    } : {}),
    ...(bulk.length > 0 ? {
      bulkData: {
        stated: bulk.slice(0, 4),
        detail: 'The request states a volume of records to be loaded. Seed records here are '
          + 'generated, and their counts are bounded by real supply — the vocabulary holds a '
          + 'few real names per family, not hundreds — so the product will open with a '
          + 'demo-sized table whatever this says.',
        decide: 'A volume like this is an import task against the shipped product, not a '
          + 'generation task: build the product, then `nocode data <root> <the file>` and '
          + '`nocode data <root> --apply`, which compiles every row into the seed without '
          + 'any of them entering a prompt. If no file was handed over, say in the handover '
          + 'that the product opens demo-sized rather than letting a reviewer count the rows '
          + 'and find three.',
      },
    } : {}),
  };
}
