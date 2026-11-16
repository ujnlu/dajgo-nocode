import { copyFile, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

// 导出,因为它是一条**不变量**的一半:这些包是按能力条件安装的,所以任何**无条件发出**的源文件
// 都不得静态引用它们 —— 引用了,没选中这条能力的产品(多数产品)就在 typecheck 上背一条
// `TS2307`,而报的不是那个产品的问题。另一半是 `render-app.mjs` 的 `optionalCapabilityModules`:
// 被桩替换的文件可以引用,因为能力关掉时它们整体被换掉。测试在 `conditional-packages.test.mjs`。
//
// **出厂预置**(`TEMPLATE_SHIPPED_PACKAGES`)不改这条不变量的任何一半:预置的只是**依赖**,
// 发出源文件的那一侧一个字没动 —— `render-app.mjs` 照旧在能力关掉时把 `record-pdf.ts` /
// `record-pdfa.ts` 整体换成抛错的桩。所以「无条件发出的文件不得静态引用这张表里的包」
// 仍然是这批文件唯一被允许存在的形状,`conditional-packages.test.mjs` 照旧守着它。
export const PACKAGE_BY_CAPABILITY = Object.freeze({
  'document.pdf': ['pdf-lib@1.17.1', '@pdf-lib/fontkit@1.1.1'],
  'import.ocr': ['tesseract.js@7.0.0'],
  // Current SheetJS releases are distributed by its official CDN.
  'export.xlsx': ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz'],
  'import.xlsx': ['xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz'],
  'integration.smtp': ['nodemailer@9.1.1', '@types/nodemailer@8.0.1'],
});

// 模板出厂就带着的那几个 —— 于是它们的「安装」是**不需要**,不是**跳过**。
//
// 量出来的:一份声明了 `documents` 的产品(NightPOS,POS 小票),`scaffold` 现场
// `pnpm add pdf-lib @pdf-lib/fontkit`,这个文件自己记下的 `installMs: 53127` ——
// scaffold 全程 1m04s 的八成。而 `pnpm add` 慢不是因为这两个包大,是因为它要在应用根上
// 重解析整棵树:同一台机器上把这两个包**写进模板清单**之后,`forge scaffold` 那一次
// `pnpm install --prefer-offline` 的墙钟没有可测的变化(见下面「为什么只预置这一族」)。
//
// 为什么只预置这一族,而不是这张表上的五条:
//
//   document.pdf   **预置**。它是唯一由**契约声明**(`app.documents`)点名的能力,而
//                  derive 会在请求提到小票/单据/标签/打印时把 `documents` 写出来 ——
//                  仓内 16 份请求散文里 7 份带这类词(44%),其余四条能力各只命中 1 份(6%)。
//                  代价 30 MiB(pdf-lib 24 + @pdf-lib/fontkit 5.8),扁平 npm 安装量。
//   import.ocr     不预置。`tesseract.js` 连着 `tesseract.js-core` 是 51 MiB,而且它的
//                  语言包 `@tesseract.js-data/<lang>` 是**按产品 locale 选**的,预置一份
//                  解决不了下一个 locale —— 预置的必须是「装了就一定用得上」的那种。
//   export/import.xlsx  不预置。说明符是一条 CDN tarball URL
//                  (`xlsx@https://cdn.sheetjs.com/...`);写进模板等于让**每一个**交付
//                  应用的 `npm ci` 依赖 cdn.sheetjs.com 可达,而两份锁文件都要能表达它。
//   integration.smtp    不预置。1/16 命中,`nodemailer` 只有 804 KiB、装得也快;
//                  真要预置它是**同一行改动**(把 spec 加进这张表和模板 `dependencies`),
//                  但得先有一次实测说 smtp 产品也在付那 50 秒。
//
// 这里写的是**说明符**而不是包名:模板必须声明得起同一个版本,`shippedByApp` 才敢说
// 「这个包已经在了」。改这里必须同时改 `new-sKills/templates/web-db-user/package.json`
// 与它旁边的两份锁文件(`node new-sKills/scripts/npm-lockfile.mjs` 生成 npm 那份),
// `template-ships-capability-packages.test.mjs` 守着这三处不许漂开。
export const TEMPLATE_SHIPPED_PACKAGES = Object.freeze(['pdf-lib@1.17.1', '@pdf-lib/fontkit@1.1.1']);

// 一条能力被点名,是「同一个诉求里出现了这个东西和对它做的那件事」。
//
// 这些判据原先每条都写成 `名词[^。；\n]{0,N}动词`,而那个 `N` 是一个自由参数,每条各自取了
// 8/10/12/16/24。一趟实测的 PRD 写的是「重点支持用户通过图片上传、cvs、excel上传进行批量信息
// 录入」——从「图片」到「录入」隔着 20 个字符,而 `import.ocr` 那条只给了 16,于是整个 OCR 能力
// (tesseract.js 依赖、语言包、解析预览 UI)一个字节都没装;而**同一句里的 `excel` 命中了**,
// 因为 `excel上传` 恰好贴在一起,12 字的窗口够得着。一句话同时点名两样东西,只装了其中一样,
// 而两条判据说的是同一件事:这个诉求要批量录入。谁被装上,取决于作者把哪个词写得离动词近。
//
// 把 16 改成 20 只是把阈值挪四个字:下一份 PRD 多写一个修饰语就又碎了,而碎的方式一模一样。
// 所以距离这个自由参数被取消了,换成它本来想表达的那个边界——**子句**。
//
// 子句怎么切:句末标点和逗号(。！？；;，,\n)是边界,顿号 `、` **不是**。这条界线是判据自己划的,
// 不是挑出来的:原先七条里六条允许跨逗号,只有 `export.xlsx` 那条把 `，、,;` 一起排除掉了,而
// 它是对的——「导出、下载 PDF 报表,以及 Excel 风格的表格视图」里那个 `下载` 不是在说导出 Excel。
// 顿号必须留在子句内,因为它连的是一串并列的宾语,共用后面同一个动词:「图片上传、cvs、excel
// 上传进行批量信息录入」是**一个**诉求的三种上传方式加一个动词,把它切开就等于把动词从名词身上
// 摘掉——那正是原来 16 字窗口犯的错,只是换了个犯法。
//
// 于是真正需要挡住的那种形状本来就被挡住了:「一段字段清单里出现图片」和「另一句话里出现录入」
// 之间总有一个句末标点或逗号。
//
// 语料标定(仓内 5 份真实 PRD 散文,`requirements/user-prompt.md` +
// `new-sKills/forge/user-prompt.md` + `bench/prds/*.md`):29 行提到图片/照片/图像,1 行提到
// 识别/解析/录入/提取,**同一行同时出现的是 0 行**。所以在这些请求上按子句共现和按 16 字距离
// 判出来的结果完全相同——这次改动放宽的只有「同一子句里隔得远」这一种形状。
//
// ` / ` 也是边界,理由和逗号同一条:它连的是一串并列的**取值**,彼此之间没有动词关系。
// 语料里 `/` 只有这一种用法(同样那 5 份 PRD 的 36 行,全是 `状态（A / B / C）` 这个形状)。
// 不切开的话,「状态(空闲 / 占用 / 锁定 / 维修)」这一行里 `空闲` 与 `锁定` 落在同一个子句里,
// 于是一份**字段取值清单**被判成「要做空闲自动失效」。这是判据这一侧本来就有的一个误命中,
// 追溯端从前靠自己那张更窄的窗口表恰好躲开了;两端合成一份之后它会暴露成同一个答案,
// 所以在判据里把它修掉,而不是让两端各自躲——各自躲就是这次要消除的那种漂移。
const CLAUSE_BOUNDARY = /[。！？；;，,\n]|\s\/\s|\.(?=\s|$)/u;

// 每条能力两组词:这个东西(`subjects`),和对它做的那件事(`verbs`)。同一子句里各命中一个就算。
// `always` 是裸词判据——一个词自己就是完整的诉求(`OCR`、`SMTP`、`XLSX`),不需要动词作证。
// 从前它只长在某几条上,于是「判据强度不一致」本身就成了缺陷的来源;现在它是同一张表上的一列,
// 每条能力都明说自己有没有这样的词。
//
// 导出,因为「这段话要不要这条能力」在仓里有**两个**消费方,而它们必须给出同一个答案:
// 这里的 `capabilityPlan`(装哪些管线,要一个集合)和 `requirement-trace.mjs` 的
// `outcomeCapabilityOf`(这条需求归到哪条能力,是单选)。两边原先各自维护一张词表和一套阈值,
// 于是同一句 PRD 判出两个答案:plan 装了 OCR 管线,trace 却把这条需求算到 `import.xlsx` 上,
// 于是没有任何一行去问 OCR 到底跑不跑得起来——一条 false green。
// 共享的是**判据**(这张表 + `requestedCapabilities`),不是调用形式;单选那一端在判据之上
// 自己决定怎么从集合里挑一条。
export const CAPABILITY_CLAUSES = Object.freeze({
  'document.pdf': {
    subjects: [/\bPDF\b/iu],
    verbs: [/生成|导出|下载|保存|归档|打印/u],
  },
  'import.ocr': {
    always: [/\bOCR\b/iu],
    subjects: [/图片|照片|图像|票据|发票|收据|小票/u],
    verbs: [/识别|解析|录入|提取/u],
  },
  'export.xlsx': {
    subjects: [/\b(?:XLSX|Excel)\b/iu],
    verbs: [/导出|下载|\bexport\b|\bdownload\b/iu],
  },
  'import.xlsx': {
    // `XLSX` / `Excel` 是**格式**的名字,不是能力的名字:光写下它不说明要哪个方向。
    // 「导出 XLSX 报表」里 `XLSX` 是裸的,而这个诉求要的是 export 那一条,不是 import。
    // 所以这两条各自要自己的动词——这也是原判据的分工,只是原来靠字符距离维持。
    subjects: [/\b(?:XLSX|Excel)\b/iu],
    // 「读取 Excel 数据」是导入的另一种写法：数据从表格进产品。在 98 份盲测请求上标定，
    // 加它多收 1 份、零误报（已命中的 3 份不变）。
    verbs: [/上传|导入|录入|解析|读取|\bimport\b|\bupload\b/iu],
  },
  'integration.smtp': {
    always: [/\bSMTP\b/iu],
    subjects: [/邮件|\bemail\b/iu],
    verbs: [/发送|推送|通知/u],
  },
  'integration.sms': {
    subjects: [/短信|\bSMS\b/iu],
    verbs: [/发送|推送|通知|验证码/u],
  },
  'identity.idleExpiry': {
    subjects: [/无操作|空闲|闲置|\bidle\b|会话|\bsession\b/iu],
    verbs: [/失效|退出|锁定|重新|超时|过期/u],
  },
});

/**
 * 这段话切成子句 —— 边界的定义只有这一份。
 *
 * 导出,因为「同一子句内共现」这条判据现在有第三个消费方:`row-scope.mjs` 要判「请求有没有说
 * 每人只看自己的」,而那本来也是一条「这个东西(记录) × 对它做的那件事(只归某人看)」的
 * 共现判据。它原先自己带一对手写正则(`RESTRICTED` / `PERSONAL_AREA`),于是同一份 PRD 里
 * 「报价存档仅属于创建者」这一句在能力判据的口径下是一个完整子句,在它自己的口径下什么都不是。
 * 再手写第三份边界定义就是这个仓库已经翻过四次车的那件事,所以边界由这里说一次。
 */
export function clausesOf(text) {
  return String(text ?? '').split(CLAUSE_BOUNDARY).filter(clause => clause.trim() !== '');
}

/**
 * 一条 `{ always, subjects, verbs }` 判据在这些子句上成不成立。
 *
 * 与 `clausesOf` 同一个理由导出:`row-scope.mjs` 的归属判据和这里的能力判据是**同一种形状**的
 * 判断,共享的必须是这个求值器,不是各自照抄一遍 `subjects.some && verbs.some`。
 */
export function clauseCriterionHolds(clauses, { always = [], subjects = [], verbs = [] }) {
  for (const clause of clauses) {
    if (always.some(pattern => pattern.test(clause))) return true;
    if (subjects.some(pattern => pattern.test(clause))
      && verbs.some(pattern => pattern.test(clause))) return true;
  }
  return false;
}

const requestsCapability = clauseCriterionHolds;

/**
 * 这段话点名了哪些能力 —— 判据的**唯一**入口。
 *
 * 两个消费方读同一份答案:`capabilityPlan` 拿整个集合去装管线,`requirement-trace.mjs` 在这个
 * 集合上挑一条作为某条需求的 outcome。任何一端想「顺便多认一个词」都必须改这张表,
 * 于是两端不可能再漂开。返回顺序就是 `CAPABILITY_CLAUSES` 的声明顺序,单选那一端靠它取首条。
 */
export function requestedCapabilities(text) {
  const clauses = clausesOf(text);
  return Object.entries(CAPABILITY_CLAUSES)
    .filter(([, clause]) => requestsCapability(clauses, clause))
    .map(([capability]) => capability);
}

/**
 * 请求点名了一个 transport、而契约里 `integrations` 没有它的那些 kind。
 *
 * 这一条是**逐层量出来的**。frappe-light-c-only-02 的 §5/§8 写满了 SMTP:
 * 「设置页面：包含SMTP配置（主机、端口、邮箱、应用密码、测试按钮）」、
 * 「到期提醒：…生成包含账单名称和到期日的邮件」、「外部依赖：SMTP服务器」。逐层实测:
 *
 *   ① PRD 声明了 —— 而且不止一处
 *   ② `prd-payload --draft` 的 payload 里 `integrations` 键**根本不存在**
 *   ③④ 于是 `plan.ts` 是 `"integrations": []`,`manus_outbox` 永远 0 行
 *   ⑤ 消费端全在:`compileIntegrations` 逐键编译得完整、`integrations.ts` 有 smtp 适配器、
 *      `nodemailer` 真的被装上了、配置面板与 README 都在
 *
 * 断口在②:`prd-draft.mjs` / `prd-payload.mjs` 里 `integrations` 出现 **0 次**,从来没有
 * producer。这**不是** `lookupField` 那个形状 —— 那是白名单逐键抄漏了一个键,而
 * `INTEGRATION_CONFIG_KEYS` 一个都没漏;这里是整个键从来没被人写出来过。
 *
 * 于是同一个语义有了两个各自作答的权威:这张表读散文说「要 smtp」,把 `nodemailer` 装进
 * 产物;契约那一侧说「没有任何 transport」,于是 `no-credential / bad-credential /
 * timeout / success` 那个矩阵无法执行。两边谁都不问对方,也谁都不喊 —— 这正是这个仓库
 * 已经翻过四次的那个形状。
 *
 * 报出来而不是替作者写一条 `integrations` 进去:一条注入的 transport 要 `config` 里的环境
 * 变量**名**、要 `settingsEntity` 指向真实的设置实体、要 `receipt` 指向真实的收据实体和它
 * 的状态取值。这些没有一样是从「SMTP」四个字母里读得出来的,而一条半配的 transport 会让
 * 产品看起来声明了发送能力却在运行时永远失败 —— 比空数组更难查。
 *
 * 判据完全复用 `requestedCapabilities`,不新增词表:能力键 `integration.<kind>` 的后半段
 * 就是 `integrations[].kind`,两边本来就是同一个字。
 */
export function undeclaredIntegrations(text, integrations) {
  const declared = new Set((Array.isArray(integrations) ? integrations : [])
    .map(item => String(item?.kind ?? '')));
  return requestedCapabilities(text)
    .filter(capability => capability.startsWith('integration.'))
    .map(capability => capability.slice('integration.'.length))
    .filter(kind => kind && !declared.has(kind));
}

// 四个键:运行时有完整实现、契约里零声明。
//
// 这一族和 `CAPABILITY_CLAUSES` 上面那七条是**同一种缺口的第二半**。那七条问的是「要不要装
// 这条管线」,答对了就把 `nodemailer` / `pdf-lib` 装进产物;这四条问的是「契约有没有把它说
// 出来」——而这四个键的消费端全都已经就绪,一行都不缺:
//
//   reports     `period-report.ts` 的 `buildPeriodReport` 整个引擎在,`router.ts:868` 的
//               `manusDomain.report` 端点在,`domain-plan.mjs:1179` 把 `app.reports` 编译进
//               plan,`contract-layer-projections.mjs` 的 `DOMAIN_KEYS` 带着它。
//   deletion    `manus_trash` 表在(`database.ts:50`),`repository.ts` 的软删除写入点、
//               `trash` 列表、`restore`、`purge` 四处都在,`compileEntity` 读
//               `entity.deletion.mode === 'soft'`。
//   autonumber  `manus_autonumber_reservations` 表在(`database.ts:47`),
//               `formattedAutonumber` 在,`applyCreateGeneratedFields` 在。
//   pinHash     `credential-store.ts` 在,`eval-session.ts` 的空闲锁在,`router.ts` 的
//               `idleMs` / `retainOnIdle` / `pinLocked` / `canManageCredentials` 全在。
//
// 断口逐层量出来在**②**,和 `integrations` 同一个位置:`prd-draft.mjs` / `prd-payload.mjs`
// 里这四个键出现 **0 次**,从来没有 producer。417 个出厂包上量过同一件事 ——
// `reports` **0/417**、`deletion` **0/417**、`pinHash` **0/417**、`autonumber` 37/417。
// 前三个键在这份语料里**一次都没有被任何人写下来过**,所以也没有任何一道门会因为它缺席而喊。
//
// complex-saas-01 的实测(R17 Lane E 的探针):`manusDomain.report` 对四个 id 全部
// `DENY BAD_REQUEST`(plan 的 `reports` 是 `[]`),`manusDomain.trash` 对四个角色全部
// `DENY FORBIDDEN`,`manus_trash` / `manus_autonumber_reservations` 各 **0 行**,
// `evalAccess` 只有 `passcode/accounts/loginPath`。四张表、四个路由、四套权限全部在运行,
// 声明端一个字都没写。
//
// **报出来,不注入。** 每一个键的形状都带着只有作者知道的东西,而猜错的代价都是「看起来是
// 对的」那一类:
//
//   - `reports.sources[].field` 猜错一列,报表打出一个真的数字而它是错的那一列的合计。
//   - `deletion.managerRoles` 猜宽一格,回收站里的记录对不该看见的角色可见 —— 而 PRD 这一条
//     的原文正是「已删除文件**仅** Admin 可查看」。
//   - `autonumberFormat.prefix` 猜错,患者 ID 全体是一个格式正确、和 PRD 说的
//     `PMP+日期+唯一编号` 不同的串,而每一道门都绿。
//   - `pinHash` 根本猜不出来:它是 `scrypt-v1$salt$digest`,明文 PIN 在 PRD 的评测表里,
//     而把它编译进 `domain-plan.json` 就是把口令提交进仓库。
//
// 所以这里给的是**位置 + 运行时逐字节要求的形状**,让作者写那一句。判据复用 `clausesOf` /
// `clauseCriterionHolds`,不新增第三份子句边界定义 —— 那正是这个仓库已经翻过四次的形状。
//
// 判据的精确率量在仓内全部 10 份散文请求上(5 份 R13 冻结 case + 3 份 `bench/prds` +
// `requirements/user-prompt.md` + `new-sKills/forge/user-prompt.md`):
//
//   命中 5 处,对 5 处,误报 **0**
//     complex-saas-01     四条全中(§1 财务报告 / §2 查看已删除文件 / §3 患者ID唯一编号 /
//                         §6 2分钟无操作需重新输入PIN)
//     frappe-complex-03   `reports` 一条(「不能查看年度和月度营业额」)
//   其余 8 份请求 0 命中
//
// `reports` 那一条被收紧过一次,而收紧它的就是一个实测的假阳性:第一版判据用
// 「期间词 × 查看/统计」,`frappe-light-c-only-02` 的「查看**月度日历**」因此命中 ——
// 一个日历不是一张报表。所以 `verbs` 收成**金额语义**(总收入/营业额/利润/欠款/应收/应付),
// 期间词单独在场不算;而 `财务报告` / `营收报表` 这类词自己就是完整诉求,走 `always`。
export const DECLARATION_GAP_CLAUSES = Object.freeze({
  reports: {
    always: [/财务报[告表]|收入报[告表]|营收报[告表]|利润报[告表]|经营报[告表]|\bP&L\b/u],
    subjects: [/月度|年度|月报|年报|季度|按月|按年/u],
    verbs: [/总收入|营业额|营收|利润|欠款|应收|应付|收入报|财务报/u],
  },
  deletion: {
    subjects: [/已删除|回收站|删除记录|软删除|彻底删除|完全删除|\btrash\b|\brecycle bin\b/iu],
    verbs: [/查看|可见|恢复|还原|执行|仅|只有/u],
  },
  autonumber: {
    subjects: [/编号|单号|流水号/u],
    verbs: [/自动|唯一|递增|不重复|格式为|系统生成/u],
  },
  pinIdle: {
    subjects: [/无操作|空闲|闲置|\bidle\b/iu],
    verbs: [/重新输入|重新登录|锁定|失效|退出|超时/u],
  },
});

// 每个键要作者写的那一句,形状**逐字节取自运行时**,不取自文档也不取自我的猜测:
//
//   reports     `period-report.ts` 的 `PeriodReportSpec`(第 7-11 行)
//   deletion    `types.ts` 的 `DomainEntity.deletion`,`repository.ts:3732/3757/3774/3795`
//   autonumber  `autonumber-format.ts` 的 `AutonumberFormat` + `repository.ts:1948-1949`
//               (`sourceType==='autonumber'` **且** `autonumberFormat` 在,预留表才写)
//   pinIdle     `domain-plan.mjs:1269-1298` + `router.ts:276`(`idleMs` 只在 `pinHash`
//               在场时才被 `localSessionOptions` 读到 —— 这不是错误接线,PIN 空闲重锁问的就
//               是「第二个因子要不要重问」,而没有第二个因子就没有重问这回事)
const DECLARATION_GAP_SHAPE = Object.freeze({
  reports: 'app.reports[] = { id, label, roles: [<角色 id>], currency, '
    + 'sources: [{ key, entity, field, dateField, where? }], '
    + 'columns: [{ key, label, formula? }], snapshots?: [{ key, entity, field, label }] }'
    + ' —— 再给一个 View 声明 `systemResource: "report", reportId: "<id>"`。'
    + '`sources[].dateField` 必填(缺了 `buildPeriodReport` 抛 `Period source needs a business date`)，'
    + 'snapshot 源没有日期、是当期余额。金额按分求和，缺金额或缺业务日期显式失败。',
  deletion: 'entity.deletion = { mode: "soft", managerRoles: [<角色 id>] }'
    + ' —— 再给一个 View 声明 `systemResource: "trash"` 并限制到同一批 managerRoles。'
    + '普通 delete 授权决定谁能把记录移进回收站；只有 managerRoles 能列出、恢复、彻底删除。',
  autonumber: 'field = { type: "autonumber", autonumberFormat: '
    + '{ prefix?, date?: "YYYYMMDD"|"YYYYMM"|"YYYY", padding?: 1-12, scope?, separator? } }'
    + ' —— `autonumberFormat` 是**必需的那一半**：`repository.ts` 只在 '
    + '`sourceType === "autonumber"` 且这个键在场时才写 `manus_autonumber_reservations`，'
    + '少了它这一列仍然由人来填。',
  pinIdle: 'app.evalAccess.pin = "per-account"（每个评测账号一个自己的 PIN，`derive` 从登录标识派生并只把'
    + ' scrypt-v1 散列写进 `accounts[].pinHash`，明文印在交付说明里）；或共享一个 '
    + 'app.evalAccess.pinHash = "scrypt-v1$<salt>$<digest>"（`hashAccountPasscode` 的输出，所有账号同一串 PIN）'
    + '，加 `idleMs`（>= 60000）与 `credentialAdminRoles: [<角色 id>]`。'
    + '**明文 PIN 不进域** —— 它会被编译进 `domain-plan.json`。`idleMs` 只在 `pinHash` 在场时'
    + '被 `router.ts` 的 `localSessionOptions()` 读到，所以单独写 `idleMs` 不会 arm 这道闸门。',
});

/**
 * 请求点名了这四个键之一、而契约里它不存在的那些位置。
 *
 * 返回 `[{ key, where, shape }]`：`key` 是契约键名,`where` 是请求自己那一句的原文(子句,
 * 原样,截到 120 字),`shape` 是运行时要求的形状。顺序是 `DECLARATION_GAP_CLAUSES` 的声明序。
 *
 * `declared` 那一半读的是**契约自己**,所以已经写了的键不会被报第二次 —— 和
 * `undeclaredIntegrations` 同一个纪律:这条判据在声明已经在场时无话可说。
 */
export function undeclaredDeclarations(text, contract = {}) {
  const app = contract?.app ?? contract ?? {};
  const entities = Array.isArray(app.entities) ? app.entities : [];
  const declared = {
    reports: Array.isArray(app.reports) && app.reports.length > 0,
    deletion: entities.some(entity => entity?.deletion?.mode === 'soft'),
    autonumber: entities.some(entity => (entity?.fields ?? []).some(field =>
      (field?.type === 'autonumber' || field?.sourceType === 'autonumber') && field?.autonumberFormat)),
    pinIdle: (typeof app.evalAccess?.pinHash === 'string' && app.evalAccess.pinHash !== '')
      || app.evalAccess?.pin === 'per-account'
      || (Array.isArray(app.evalAccess?.accounts) && app.evalAccess.accounts.some(account =>
        typeof account?.pinHash === 'string' && account.pinHash !== '')),
  };
  const clauses = clausesOf(text);
  const gaps = [];
  for (const [key, criterion] of Object.entries(DECLARATION_GAP_CLAUSES)) {
    if (declared[key]) continue;
    if (!clauseCriterionHolds(clauses, criterion)) continue;
    // 请求自己的那一句,原样。报位置而不是报判据:作者要回去改的是那一句旁边的声明。
    const where = clauses.find(clause =>
      (criterion.always ?? []).some(pattern => pattern.test(clause))
      || ((criterion.subjects ?? []).some(pattern => pattern.test(clause))
        && (criterion.verbs ?? []).some(pattern => pattern.test(clause))));
    gaps.push({ key, where: String(where ?? '').trim().slice(0, 120), shape: DECLARATION_GAP_SHAPE[key] });
  }
  return gaps;
}

const OCR_LANGUAGE_BY_LOCALE = Object.freeze({
  zh: 'chi_sim',
  'zh-CN': 'chi_sim',
  'zh-TW': 'chi_tra',
  ja: 'jpn',
  ko: 'kor',
  de: 'deu',
  fr: 'fra',
  es: 'spa',
  it: 'ita',
  pt: 'por',
  tr: 'tur',
  ar: 'ara',
  in: 'ind',
  id: 'ind',
});

function localeOf(contract) {
  return String(contract?.locale ?? contract?.app?.locale ?? 'en').trim() || 'en';
}

function integrationKinds(contract) {
  const list = contract?.integrations ?? contract?.app?.integrations ?? [];
  return new Set(Array.isArray(list) ? list.map(item => String(item?.kind ?? '')) : []);
}

function explicitCapabilities(contract) {
  const declared = contract?.capabilities ?? contract?.app?.capabilities ?? [];
  if (Array.isArray(declared)) return declared.map(String);
  if (declared && typeof declared === 'object') {
    return Object.entries(declared).filter(([, enabled]) => enabled === true).map(([key]) => key);
  }
  return [];
}

export function capabilityPlan({ contract = {}, request = '' } = {}) {
  const text = String(request ?? '');
  const selected = new Set(explicitCapabilities(contract));
  const documents = contract?.documents ?? contract?.app?.documents;
  if (Array.isArray(documents) && documents.length > 0) selected.add('document.pdf');
  for (const capability of requestedCapabilities(text)) selected.add(capability);
  const kinds = integrationKinds(contract);
  if (kinds.has('smtp')) selected.add('integration.smtp');
  if (kinds.has('sms')) selected.add('integration.sms');
  const evalAccess = contract?.evalAccess ?? contract?.app?.evalAccess;
  if (Number(evalAccess?.idleMs) > 0) selected.add('identity.idleExpiry');

  const capabilities = [...selected].sort((left, right) => left.localeCompare(right, 'en'));
  const languagePacks = [];
  if (selected.has('import.ocr')) {
    const locale = localeOf(contract);
    const language = OCR_LANGUAGE_BY_LOCALE[locale]
      ?? OCR_LANGUAGE_BY_LOCALE[locale.split('-')[0]]
      ?? 'eng';
    languagePacks.push(language);
    if (language !== 'eng') languagePacks.push('eng');
  }
  const packages = capabilities
    .flatMap(capability => PACKAGE_BY_CAPABILITY[capability] ?? [])
    .concat(languagePacks.map(language => `@tesseract.js-data/${language}@1.0.0`))
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort((left, right) => left.localeCompare(right, 'en'));
  return { capabilities, packages, languagePacks: [...languagePacks].sort() };
}

async function stageOcrAssets(appRoot, languagePacks) {
  const nodeModules = path.join(appRoot, 'node_modules');
  const publicRoot = path.join(appRoot, 'client', 'public', 'ocr');
  const tesseractSource = await realpath(path.join(nodeModules, 'tesseract.js'));
  const coreSource = path.join(path.dirname(tesseractSource), 'tesseract.js-core');
  const coreTarget = path.join(publicRoot, 'core');
  await mkdir(coreTarget, { recursive: true });
  await copyFile(
    path.join(nodeModules, 'tesseract.js', 'dist', 'worker.min.js'),
    path.join(publicRoot, 'worker.min.js'),
  );
  const available = new Set(await readdir(coreSource));
  // `createWorker(..., OEM.LSTM_ONLY)` chooses one of these three after local SIMD
  // feature detection. The `.wasm.js` files embed their wasm bytes; copying the other
  // fifteen variants adds ~38 MiB that this execution path cannot load.
  const coreFiles = [
    'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-lstm.wasm.js',
  ];
  const missing = coreFiles.filter(name => !available.has(name));
  if (missing.length > 0) throw new Error(`tesseract.js-core is missing ${missing.join(', ')}`);
  await Promise.all(coreFiles.map(name => copyFile(
    path.join(coreSource, name),
    path.join(coreTarget, name),
  )));
  await Promise.all(languagePacks.map(language => copyFile(
    path.join(
      nodeModules, '@tesseract.js-data', language,
      '4.0.0_best_int', `${language}.traineddata.gz`,
    ),
    path.join(publicRoot, `${language}.traineddata.gz`),
  )));
}

/**
 * 一条 `name@version` 说明符拆成两半。作用域包的 `@` 在第 0 位,所以取**最后**一个。
 */
function splitSpec(spec) {
  const text = String(spec);
  const at = text.lastIndexOf('@');
  if (at <= 0) throw new Error(`Capability package must include a version: ${text}`);
  return { name: text.slice(0, at), version: text.slice(at + 1) };
}

/**
 * 这个应用的清单**已经**声明了的那些能力包。
 *
 * 判据读的是 `appRoot/package.json`,不是上面那张常量表:模板的清单才是这件事的权威,
 * 而一个用旧模板 scaffold 出来的 run root 里它就是没有 —— 那种应用必须照旧现装,
 * 不能因为这个仓库的模板后来预置了就当它已经在了(那正是「声明了却没装上」那一族缺陷)。
 *
 * 版本按**范围前缀**比:模板写 `1.17.1` 或 `^1.17.1` 都算数得上,写 `2.x` 不算 ——
 * 一个不同的大版本是另一个包,得让它自己装一次而不是静默地被当成同一个。
 */
async function shippedByApp(appRoot, packages) {
  const manifest = await readFile(path.join(appRoot, 'package.json'), 'utf8')
    .then(source => JSON.parse(source))
    .catch(error => { if (error.code === 'ENOENT') return {}; throw error; });
  const declared = { ...manifest.dependencies, ...manifest.devDependencies };
  return new Set(packages.filter(spec => {
    const { name, version } = splitSpec(spec);
    const present = declared[name];
    if (typeof present !== 'string') return false;
    return present.replace(/^[\^~=v]+/u, '') === version.replace(/^[\^~=v]+/u, '');
  }));
}

export async function applyCapabilityPlan(appRoot, plan, { runForge, skipInstall = false } = {}) {
  const normalized = {
    capabilities: [...new Set(plan?.capabilities ?? [])].sort(),
    packages: [...new Set(plan?.packages ?? [])].sort(),
    languagePacks: [...new Set(plan?.languagePacks ?? [])].sort(),
  };
  const reportPath = path.join(appRoot, '.manus', 'capability-plan.json');
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(normalized, null, 2)}\n`);

  if (normalized.packages.length === 0) {
    return { status: 'ok', ...normalized, reportPath, install: 'not-required', installMs: 0 };
  }

  // 模板已经带着的那些,不再装一次。
  //
  // 这一步是**减法**:`normalized.packages` 一个不删 —— 它是「这个产品需要哪些包」的
  // 声明,`scaffold` 拿它逐个 `stat` 到 `node_modules` 去核对(那道读盘判据是这个仓库
  // 付过一整轮诊断才换来的),报告文件里也照旧写全。少掉的只有**要现装的那一份**。
  const preinstalled = await shippedByApp(appRoot, normalized.packages);
  const pending = normalized.packages.filter(spec => !preinstalled.has(spec));
  const receipt = {
    ...normalized,
    reportPath,
    ...(preinstalled.size > 0 ? { preinstalled: [...preinstalled].sort() } : {}),
  };

  if (pending.length === 0) {
    // 一个包都不用装。OCR 素材仍要落到 `client/public/ocr`(那不是安装,是从
    // `node_modules` 里拷文件),所以它挂在能力上而不是挂在「装没装」上。
    if (normalized.capabilities.includes('import.ocr')) {
      try {
        await stageOcrAssets(appRoot, normalized.languagePacks);
      } catch (error) {
        return {
          status: 'blocked',
          code: 'OCR_ASSET_STAGE_FAILED',
          ...receipt,
          detail: String(error?.message ?? error).slice(0, 1000),
        };
      }
    }
    return { status: 'ok', ...receipt, install: 'not-required', installMs: 0 };
  }

  if (skipInstall) {
    // Offline generation still declares what a clean installation needs.
    const manifestPath = path.join(appRoot, 'package.json');
    const source = await readFile(manifestPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '{}';
      throw error;
    });
    const manifest = JSON.parse(source);
    // `pending` 而不是全部:模板已经声明的那一条要**原样留着**。照全部写会把模板的
    // `"pdf-lib": "1.17.1"` 重写一遍(同值时无害,值一变就是清单与两份锁文件对不上,
    // 而 `npm ci` 对这种分歧的答复是拒绝整个安装)。
    for (const dependency of pending) {
      const { name, version } = splitSpec(dependency);
      const bucket = name.startsWith('@types/') ? 'devDependencies' : 'dependencies';
      manifest[bucket] = { ...manifest[bucket], [name]: version };
    }
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    return { status: 'ok', ...receipt, install: 'skipped' };
  }
  if (typeof runForge !== 'function') {
    return {
      status: 'blocked',
      code: 'CAPABILITY_INSTALLER_MISSING',
      ...receipt,
    };
  }
  const startedAt = Date.now();
  const installed = await runForge([
    'install',
    appRoot,
    '--package',
    pending.join(','),
  ]);
  if (!installed || installed.code !== 0) {
    return {
      status: 'blocked',
      code: 'CAPABILITY_INSTALL_FAILED',
      ...receipt,
      detail: String(installed?.stderr ?? '').slice(0, 1000),
    };
  }
  if (normalized.capabilities.includes('import.ocr')) {
    try {
      await stageOcrAssets(appRoot, normalized.languagePacks);
    } catch (error) {
      return {
        status: 'blocked',
        code: 'OCR_ASSET_STAGE_FAILED',
        ...receipt,
        detail: String(error?.message ?? error).slice(0, 1000),
      };
    }
  }
  return {
    status: 'ok',
    ...receipt,
    install: 'completed',
    installed: pending,
    installMs: Date.now() - startedAt,
  };
}

// Documents are authorized at runtime and need not appear in the public client
// contract. Refresh their build dependency from the authoritative declaration.
export async function refreshDocumentCapabilities(appRoot) {
  const readJson = async (file, fallback) => {
    try { return JSON.parse(await readFile(path.join(appRoot, file), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
  };
  const existing = await readJson('.manus/capability-plan.json', { capabilities: [], packages: [], languagePacks: [] });
  const definition = await readJson('industry/final-app-definition.json', {});
  const declared = capabilityPlan({ contract: { documents: definition.documents ?? definition.app?.documents } });
  if (!declared.capabilities.length) return existing;
  return applyCapabilityPlan(appRoot, {
    capabilities: [...(existing.capabilities ?? []), ...declared.capabilities],
    packages: [...(existing.packages ?? []), ...declared.packages],
    languagePacks: existing.languagePacks ?? [],
  }, { skipInstall: true });
}
