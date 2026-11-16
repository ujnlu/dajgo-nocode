// `records.ts` 跑起来,而不是被正则读一遍。
//
// 它带 react 和 `@/` 路径别名,测试运行器直接 import 不了。这里把它连同它 import 的同目录
// 文件复制到临时目录、只改写 specifier,于是断言打在产品跑的那个函数上。
//
// 这里不再有 SIBLINGS 名单。以前有一份,它就是本文件唯一的失效来源:`records.ts` 长出五个
// 新的同目录 import,名单一个都没长,于是六项测试红在「装载器该加一行」上,而不是红在它们
// 各自断言的东西上。同一类缺陷这个仓库付过不止一次学费(`compileField` 手抄 28 个键、漏掉
// `lookupField`)。改成顺着 import 递归收闭包 —— `domain-modules.mjs` 旁边那句注释同样适用:
// 三份装载器和三份规则一样会各自漂走 —— 递归那段逻辑因此抽到 `sibling-closure.mjs`,两边
// 共用一份。闭包是从源码算出来的,算出来的东西不会过期。
//
// 复制进来的都是真货而不是桩:每一个都是纯函数或纯数据,产品在每次保存/每次画命令时都调它们,
// 这里放桩会让两边悄悄分家。
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectSiblingClosure } from './sibling-closure.mjs';

const TEMPLATE = path.join(
  path.dirname(fileURLToPath(import.meta.url)), '../templates/web-db-user/client/src/business');

// 同目录 import 不写扩展名,产品那边由打包器解析。这里得自己决定读哪个文件。
const EXTENSIONS = ['.ts', '.tsx'];

// 这几个是 `.tsx`:里面有 JSX,node 的类型擦除不认 JSX(ERR_INVALID_TYPESCRIPT_SYNTAX),
// 而且它们还 import `@/components/ui/*` 那一堆组件。所以不进闭包,由下面写桩顶上 ——
// `records.ts` 只在真正提交变更的回调里用到它们,本文件的调用者一个都走不到。
const STUBBED = new Set(['sensitive-operation-security', 'transition-input']);

/**
 * @param contract 写进 `@/contract` 的那份 CONTRACT
 * @param options.permissions `usePermissions(entity)` 的返回值;不给就是「调到即抛」
 * @param options.actor `useActor()` 的返回值;不给就是「调到即抛」
 *
 * `actor` 和 `permissions` 完全对称。原来 `useActor` 只有「调到即抛」一种形态,依据是
 * 「本文件的调用者一个都走不到它」—— 那句话在 `useTransitions` 开始读 `useActor().role`
 * 之后就不成立了:一条边声明 `allowedRoles` 时要按角色滤掉按钮,而角色只能从这里拿。
 * 于是 `transition-wildcard-from` 两条用例撞在桩上,报的是
 * `useActor reached in a unit test` —— 一句在功能长出来之前写下的断言。
 */
export async function loadRecordsWith(contract, { permissions, actor } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-records-'));
  await mkdir(path.join(root, 'lib'), { recursive: true });
  // 仓库外没有 package.json,node 会把裸 `.ts` 当 CommonJS —— 而这份源码是 ESM。
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');

  // `actor` 也走桩(下面写),所以和 `.tsx` 那几个一样不进闭包。
  const stubs = new Set([...STUBBED, 'actor']);
  const existing = new Set(await readdir(TEMPLATE));
  const resolve = (name) => {
    // 桩自己写成 `.ts`,不去模板里找。
    if (stubs.has(name)) return `${name}.ts`;
    for (const extension of EXTENSIONS) {
      const file = `${name}${extension}`;
      if (existing.has(file)) return file;
    }
    // 认不出来的 specifier 不改写,留给下面那道检查点名,而不是在临时目录里炸成
    // ERR_MODULE_NOT_FOUND。
    return undefined;
  };

  // 别名改写对闭包里每一个文件都做,不是只对 `records.ts` 做:`localized-contract.ts` 自己
  // 也 import `@/contract`。以前只有入口需要改写,是因为以前闭包里只有不带别名的纯函数。
  const aliases = (text) => text
    .replaceAll("from 'react'", "from './react.ts'")
    .replaceAll("from '@/lib/trpc'", "from './lib/trpc.ts'")
    .replaceAll('from "@/contract"', "from './contract.ts'")
    .replaceAll("from '@/contract'", "from './contract.ts'");

  const closure = await collectSiblingClosure({
    dir: TEMPLATE, entry: 'records.ts', resolve, supplied: (name) => stubs.has(name),
  });
  for (const [name, text] of closure) {
    if (name === 'records.ts') continue;
    await writeFile(path.join(root, name), aliases(text));
  }

  await writeFile(path.join(root, 'contract.ts'),
    `export const CONTRACT = ${JSON.stringify(contract, null, 2)} as const;\n`);
  // `records.ts`(和它的闭包)import 而这里从不调用的东西。放着是为了模块能加载;一个本该
  // 被绕开却真被走到的桩会抛,不会返回一个看着像样的值。
  await writeFile(path.join(root, 'react.ts'),
    'export const useCallback = (fn) => fn;\nexport const useMemo = (fn) => fn();\n');
  await writeFile(path.join(root, 'lib/trpc.ts'),
    "export const trpc = new Proxy({}, { get() { throw new Error('trpc reached in a unit test'); } });\n");
  const unreached = (name) =>
    `export const ${name} = () => { throw new Error('${name} reached in a unit test'); };\n`;
  await writeFile(path.join(root, 'sensitive-operation-security.ts'),
    unreached('transitionNeedsPassword') + unreached('actionNeedsPassword')
    + unreached('useSensitiveMutation'));
  await writeFile(path.join(root, 'transition-input.ts'),
    unreached('requiredTransitionInputs') + unreached('useTransitionInput'));
  await writeFile(path.join(root, 'actor.ts'),
    (actor
      ? `export const useActor = () => (${JSON.stringify(actor)});\n`
      : "export const useActor = () => { throw new Error('useActor reached in a unit test'); };\n")
    + (permissions
      ? `export const usePermissions = () => (${JSON.stringify(permissions)});\n`
      : "export const usePermissions = () => { throw new Error('usePermissions reached in a unit test'); };\n"));

  const rewritten = aliases(closure.get('records.ts'));
  // 一个没被改写的同目录 specifier 会变成 ERR_MODULE_NOT_FOUND,而报错指的是临时目录,
  // 跟测的东西毫无关系。这里点名:是模板里少了这个文件,而不是名单少了一行。
  const missed = [...rewritten.matchAll(/from (['"])\.\/([A-Za-z0-9-]+)\1/gu)]
    .map(match => match[2]);
  if (missed.length > 0) {
    throw new Error(
      `records.ts imports ./${missed.join(', ./')}, which resolves to no file in ${TEMPLATE}`);
  }
  await writeFile(path.join(root, 'records.ts'), rewritten);
  return import(path.join(root, 'records.ts'));
}
