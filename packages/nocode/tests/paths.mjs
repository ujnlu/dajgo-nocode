// 测试要读的那些文件在哪儿——按这个技能自己的解析层算，不按开发检出的相对路径拼。
//
// 这批测试原先写的是 `ROOT/../../new-sKills/templates/...` 和 `ROOT/../../assets/...`：
// 在仓库里对，在装好的技能里全错。第一份带上测试的安装包实测 706 条里红 33 条，全部是这一
// 类路径——而那些文件一个不少地在包里，只是在 `vendor/dajgo-forge/` 下面。一套在接收方那里
// 红三十几条的测试比没有测试更糟：它教会读者的第一件事是忽略它。
//
// `forgeRoot()` 与 `sharedAssetsRoot()` 是命令自己用的那两个解析器，两种形状都认得。
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { forgeRoot, sharedAssetsRoot } from '../scripts/lib/assets.mjs';
import { loadTypeScript } from '../scripts/lib/tsx-ast.mjs';

export async function forgeFile(...parts) {
  return path.join(await forgeRoot(), ...parts);
}

// 生成应用的基础模板。`client` 之下就是被复制进每个 run root 的那棵树。
export async function templateFile(...parts) {
  return path.join(await forgeRoot(), 'templates', 'web-db-user', ...parts);
}

// 共享语料那一侧：`sharedAssetsRoot()` 已经指到 `assets/manus-web-dev`。
export async function sharedFile(...parts) {
  return path.join(await sharedAssetsRoot(), ...parts);
}

// 一条**仓库相对**的路径，在装好的技能里也解析得出来。
//
// 这个文件的头注释记着一次实测：第一份带上测试的安装包 706 条里红 33 条，全部是
// `ROOT/../../new-sKills/...` 这类写法——在仓库里对，在装好的技能里全错。那一批修完之后，
// 新写的测试又照老样子写了回来：2026-09-06 的安装态自检 30 条红，13 个文件，同一个成因。
//
// 换根解决不了它：包里根本没有 `new-sKills/` 这个名字，forge 在 `vendor/dajgo-forge/`，
// 共享语料在 forge 之下。所以要换的是**前缀**，而不是前缀之上的那一段。这个函数就是那张
// 映射表，它认仓库里那几个真实存在的顶层名字，其余一律拒绝——一条它不认识的前缀说明有人
// 又在拼一条只在开发检出里成立的路径，静默地按仓库根拼回去只会把下一次安装包再染红一次。
export async function repoFile(relative) {
  const parts = String(relative).split('/').filter(Boolean);
  const [head, ...rest] = parts;
  if (head === 'new-sKills') {
    return rest[0] === 'templates' && rest[1] === 'web-db-user'
      ? templateFile(...rest.slice(2))
      : forgeFile(...rest);
  }
  if (head === 'assets' && rest[0] === 'manus-web-dev') return sharedFile(...rest.slice(1));
  // 本技能自己的树：装好之后它就是包根，源码树里则在 `no-code/dajgo-nocode/` 之下。
  if (head === 'no-code' && rest[0] === 'dajgo-nocode') {
    return path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), ...rest.slice(1));
  }
  throw new Error(`repoFile: 不认识的仓库前缀 ${head}/ —— `
    + '要么它不该被测试读取，要么这张映射表要加一条。别改回仓库相对路径。');
}

export async function packsDir() {
  return path.join(await forgeRoot(), 'precomputed', 'packs');
}

// 语料在装好的包里没有目录。
//
// `package-tree.mjs` 的 `bundlePackShards()` 打包时把 416 个分片合成一条
// `precomputed/packs.jsonl.gz` 并**删掉** `precomputed/packs/`。于是每一个自己
// `readdir(packsDir())` 的测试在接收方那里都是错的，而且是两种错法：三条直接 ENOENT 报红，
// 一条写了 `.catch(() => [])` —— 零个包、零个反例、绿。第二种更糟，它把「语料读不到」印成
// 「语料上没问题」。
//
// forge 自己的读取端（`scripts/precompute.mjs` 的 `packBundle`）早就两种形状都认，这里是
// 同一个判据，只是测试要的是「全都给我」而不是按名字取一个。
export async function allPacks() {
  const bundle = path.join(await forgeRoot(), 'precomputed', 'packs.jsonl.gz');
  try {
    return gunzipSync(await readFile(bundle)).toString('utf8').split('\n')
      .filter(line => line !== '').map(line => JSON.parse(line));
  } catch (error) {
    // 源码树里没有这个文件，分片还在目录里——回落到逐文件那条路。其它错误照抛：读不出语料
    // 必须报红，不能变成一次空扫描。
    if (error?.code !== 'ENOENT') throw error;
  }
  const dir = await packsDir();
  const files = (await readdir(dir)).filter(name => name.endsWith('.json') || name.endsWith('.json.gz'));
  // 读到的分片少得不合理时报错,而不是把半个语料当成整个语料交出去。
  //
  // 上面那条注释已经写着「读不出语料必须报红,不能变成一次空扫描」——这是同一条规矩漏掉的
  // 那一半:目录**在**,只是里面暂时没几个文件。两个 build 都会重写这个目录
  // (`forge.mjs precompute` 和 `nocode.mjs precompute` 开头都是 `rm -rf` 再逐个写回),而
  // 仓库自己的 `npm test` 是并行跑的,同伴会话跑一次 build 就正好落在窗口里。
  //
  // 不报错时的样子是**假的标定漂移**:`语料没读全:只看到 0 个带数字字段的实体`、
  // `语料里声明多个金额列的实体数——变了就重新标定`。这些话把「读的时候目录正在重建」说成
  // 「你的判据不对了」,而最顺手的回应是去调阈值——那些阈值是从 416 个包量出来的,照假红改
  // 等于把标定作废。所以这里必须自己认出来并说清楚是哪一种。
  //
  // 300 而不是 416:分片数会随语料增删变动,这个下限只用来分辨「完整」和「正在重建」,
  // 不是又一个需要维护的标定数字。
  if (files.length < 300) {
    throw new Error(
      `CORPUS_INCOMPLETE: ${dir} 里只有 ${files.length} 个分片。语料目录多半正在被一次 `
      + 'build 重写(`forge.mjs precompute` / `nocode.mjs precompute` 都会先 rm -rf 再写回)。'
      + '这不是判据漂移,不要据此调整任何标定阈值 —— 重跑即可,或用 --test-concurrency=1。',
    );
  }
  return Promise.all(files.sort().map(name => readPack(path.join(dir, name))));
}

// 语料分片在仓库里是 `.json`，在装好的技能里是 `.json.gz` —— 打包时压过。一条直接
// `JSON.parse` 的测试因此在包里报 `Unexpected token`，读起来像语料坏了，其实只是没解压。
// `industry-view-prior.mjs` 早就两种都认，这里是同一个判据。
export async function readPack(file) {
  const bytes = await readFile(file);
  return JSON.parse(file.endsWith('.gz') ? gunzipSync(bytes).toString('utf8') : bytes.toString('utf8'));
}

// 一个跑完就会自己消失的临时目录。
//
// 这批测试里到处是 `mkdtemp(path.join(tmpdir(), 'x-'))`，一个都不回收。实测：跑一次
// `npm test` 在 /tmp 里留下 **42 个目录**，而清理那天 /tmp 里堆着 **28,272 个、共 2.2G**，
// 全是这么攒起来的——每个目录只有几十 KB，所以谁都不会注意到，直到磁盘满了才会。
//
// 用 `process.on('exit')` 而不是 `after()` 钩子：`node --test` 让每个测试文件跑在自己的
// 进程里，所以进程退出就是这批目录生命的终点，而且这一个位置同时覆盖测试通过、断言失败和
// 中途抛错三种收场——`after()` 在最后一种上不一定跑得到。`rmSync` 是因为退出钩子里没有
// 等待异步的机会。
//
// 删不掉不算失败：临时目录本来就是可弃的，为清理不掉一个 /tmp 目录而让一整套测试变红，
// 是拿真信号换噪音。
const scratchDirs = [];
let sweeperArmed = false;

export async function scratchDir(prefix) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  scratchDirs.push(dir);
  if (!sweeperArmed) {
    sweeperArmed = true;
    process.on('exit', () => {
      for (const target of scratchDirs) {
        try {
          rmSync(target, { recursive: true, force: true });
        } catch {
          // 见上：可弃的东西删不掉，不该改变测试结论。
        }
      }
    });
  }
  return dir;
}

// 被测应用的工具链从哪儿来——只认 `NOCODE_TSX_RUNTIME`，别的一概不认。
//
// `loadTypeScript()` 的注释早把原则写死了：不 fallback 到本进程的 require，因为「悄悄换一个
// 版本的 parser」和「悄悄不检查」是同一类问题的两种表现。违反它的从来不是它自己，是调用方
// ——16 个测试文件各自绕了回去，绕法有三种：
//
//   1. 扫 `/tmp` 的每个子目录，谁那儿有 `node_modules/typescript` 就用谁的（10 个文件）；
//   2. `createRequire(import.meta.url)`，沿目录树往上走到本包并不拥有的 node_modules（3 个）；
//   3. `loadTypeScript(process.cwd())`，取决于你从哪个目录敲的 node（3 个）。
//
// 代价是实测出来的，不是推想：同一份代码、同一条命令，跳过数在 169 和 119 之间摆动，取决于
// 上游有没有一棵这个包并不拥有的 node_modules。那 50 条差额不是「有时候被验证了」——是**用别
// 人的工具链**验证的：版本未知、来源未知，可能是另一个会话三周前 scaffold 出来忘了删的残骸。
// 一道结论取决于 /tmp 里剩了什么的门，报绿时不能信，报红时也不能信；更糟的是它让「跳过数」
// 这个我们刚立起来的债务天花板变成随机数，量不准就管不住。
//
// 所以只留一条路：声明了就用声明的那棵树，没声明就跳过。跳过数因此上涨，涨的正是以前靠捡来
// 的工具链跑的那批——它们没有变得更不可靠，只是不再假装自己被验证过。
//
// 「声明了却装不全」仍然是配置错误而不是跳过：这一条是从原来的探针里留下来的，别人明确指了
// 一棵树却加载不出来，静默跳过等于把配置错误伪装成正常。
const TSX_RUNTIME_ROOT = process.env.NOCODE_TSX_RUNTIME
  ? path.resolve(process.env.NOCODE_TSX_RUNTIME)
  : null;

export const TSX_RUNTIME_SKIP =
  'NOT VERIFIED: 未声明被测应用的工具链。设 NOCODE_TSX_RUNTIME=<已装好依赖的生成应用根目录> 再跑。';

// 给 `test(name, options, fn)` 用的那个 options：有工具链就是空对象，没有就带 skip。
export const NEEDS_TSX_RUNTIME = TSX_RUNTIME_ROOT ? {} : { skip: TSX_RUNTIME_SKIP };

// 声明的那棵树的根。校验只在这一处：声明了却加载不出 typescript 就抛，见上。
export function tsxRuntimeRoot() {
  if (!TSX_RUNTIME_ROOT) return null;
  if (!loadTypeScript(TSX_RUNTIME_ROOT)) {
    throw new Error(
      `NOCODE_TSX_RUNTIME 指向 ${TSX_RUNTIME_ROOT}，但那里加载不出 typescript——`
      + '要么路径不是一个生成应用的根目录，要么依赖没装。这是配置错误，不按跳过处理。',
    );
  }
  return TSX_RUNTIME_ROOT;
}

// 从被测应用的依赖树里解析模块（esbuild / tsx / @trpc/server / zod 这些）。未声明时返回 null。
export function tsxRuntimeRequire() {
  if (!TSX_RUNTIME_ROOT) return null;
  return createRequire(path.join(TSX_RUNTIME_ROOT, 'package.json'));
}

// 被测应用自己的 typescript。未声明返回 null；声明了却取不到，由 `tsxRuntimeRoot()` 抛。
export function tsxRuntimeTypeScript() {
  const root = tsxRuntimeRoot();
  return root ? loadTypeScript(root) : null;
}

// 一个「一定取不到 typescript」的根，给「parser 缺席」那条路当输入。
//
// 原先那两条判据拿本仓库目录当替身，断言 `loadTypeScript(REPO) === null`。那不是在测机制，
// 是在测环境：`createRequire` 会沿目录树往上走，机器上任何一层多出一棵带 typescript 的
// node_modules，这两条就红——实测过，植入上游 typescript 后红的正是它们俩。
//
// 这里摆一个**坏掉的** `node_modules/typescript`：解析先命中它、加载即抛，于是永远走不到上
// 一层。结论只取决于这个目录里有什么，机器上有什么都不影响。
export async function parserlessRoot() {
  const dir = await scratchDir('nocode-parserless-');
  const shadow = path.join(dir, 'node_modules', 'typescript');
  await mkdir(shadow, { recursive: true });
  await writeFile(
    path.join(shadow, 'package.json'),
    JSON.stringify({ name: 'typescript', version: '0.0.0', main: './not-shipped.js' }),
  );
  return dir;
}
