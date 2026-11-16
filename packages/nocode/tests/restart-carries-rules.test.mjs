// `--restart` 会把产品自己的服务端规则重置成空桩，而 forge 的 restore 名单不提它。
//
// `business-rules.ts` 在文档里是「server/manus-domain/ 下唯一一个编译器永不改写的文件」。
// 保护它的是 `adapterCopyFilter`：输出根已经有一份就跳过复制。`--restart` 把整个 app 挪到
// `generated-app.interrupted-N` 再往**新的**根里复制适配器——那个条件按构造为假，空桩就回来了。
//
// 一次真实运行实测：一趟 redomain 之后 `business-rules.ts` 从 146 行变回 69 行的桩，重复车牌
// 的拒绝规则和全部派生字段规则一起没了。那次只是因为运行方碰巧手动 `wc -l` 对了一下归档才发现，
// 输出里没有任何一句提到这件事，也没有门能提：规则对 `verify` 是刻意不可见的。
import assert from 'node:assert/strict';
import test from 'node:test';
import { BUSINESS_RULES, restartCost, restoreAuthoredFiles, restoreBusinessRules } from '../scripts/scaffold.mjs';
import { scratchDir } from './paths.mjs';

const STUB = `import { DomainRepositoryError } from './error';
export const businessRules: BusinessRules = {};
`;
const AUTHORED = `import { DomainRepositoryError } from './error';
export const businessRules: BusinessRules = {
  beforeCreate(input, context) { return input; },
};
`;

function harness(archived) {
  const written = new Map();
  return {
    written,
    readSource: async relative => (relative === BUSINESS_RULES ? archived : null),
    writeTarget: async (relative, contents) => { written.set(relative, contents); },
  };
}

test('归档里有真规则时，重启把它写回新脚手架', async () => {
  const { written, readSource, writeTarget } = harness(AUTHORED);
  const result = await restoreBusinessRules('/app', '/app.interrupted-1', { readSource, writeTarget });
  assert.equal(result.file, BUSINESS_RULES);
  assert.equal(written.get(BUSINESS_RULES), AUTHORED);
  assert.match(result.carried, /forge/u, '要说清为什么 restore 名单里没有它');
});

test('归档里只是空桩就什么都不做，也不报', async () => {
  const { written, readSource, writeTarget } = harness(STUB);
  assert.equal(await restoreBusinessRules('/app', '/x', { readSource, writeTarget }), null);
  assert.equal(written.size, 0, '在每次重建上报「带回了空桩」是噪音');
});

test('归档里根本没有这个文件也不炸', async () => {
  const { readSource, writeTarget } = harness(null);
  assert.equal(await restoreBusinessRules('/app', '/x', { readSource, writeTarget }), null);
});

test('不声明 businessRules 的东西不会被写到这个路径上', async () => {
  // 一个对任意路径都返回同一份内容的读取桩（既有测试里就有一个）会把页面源码当成规则文件
  // 复制过去，而 `repository.ts` 从这个路径 import `businessRules`——写错就是把那个 import 打断。
  const { written, readSource, writeTarget } = harness('export default function Page() { return null; }');
  assert.equal(await restoreBusinessRules('/app', '/x', { readSource, writeTarget }), null);
  assert.equal(written.size, 0);
});

test('restartCost 把它接进重启结果，和种子计划并排', async () => {
  const restarted = {
    movedTo: '/app.interrupted-2',
    restore: [{ path: 'client/src/index.css', what: 'the chosen design' }],
  };
  const result = await restartCost(restarted, {
    appRoot: '/app',
    readSource: async relative => (relative === BUSINESS_RULES ? AUTHORED : null),
    writeTarget: async () => {},
    contract: { app: { entities: [] } },
  });
  assert.ok(result.businessRulesRestored, '重启结果必须说它把规则带回来了');
  assert.equal(result.businessRulesRestored.file, BUSINESS_RULES);
  // 名单本身不动：index.css 仍然要人来判断是不是自己改过的。
  assert.deepEqual(result.restore.map(entry => entry.path), ['client/src/index.css']);
});

test('没有规则可带时，重启结果里不出现这个键', async () => {
  const restarted = { movedTo: '/x', restore: [{ path: 'client/src/index.css' }] };
  const result = await restartCost(restarted, {
    appRoot: '/app',
    readSource: async () => null,
    writeTarget: async () => {},
    contract: { app: { entities: [] } },
  });
  assert.equal(result.businessRulesRestored, undefined);
});

// forge 的 restore 名单只列 forge 自己写的文件，运行方新建的组件不在上面。实测：
// `VehicleLookupPanel.tsx`（304 行，被那趟运行唯一手写的页面 import）在一次 redomain 后消失，
// 被从零重打了一遍——两次 redomain 就重打了两次。那次只靠手工对比归档才发现。
async function carry(archivedFiles) {
  const written = new Map();
  // `present` 走真实 readFile，而这些路径在 /app 下都不存在，等价于「新脚手架没有它们」。
  const result = await restoreAuthoredFiles('/app', '/app.interrupted-1', {
    list: archivedFiles,
    readSource: async relative => `// ${relative}`,
    writeTarget: async (relative, contents) => { written.set(relative, contents); },
  });
  return { written, result };
}

test('新脚手架没有的自建组件被带回来', async () => {
  const { written, result } = await carry([
    'client/src/components/VehicleLookupPanel.tsx',
    'client/src/lib/utils.ts',
  ]);
  assert.deepEqual(result.files.sort(), [
    'client/src/components/VehicleLookupPanel.tsx', 'client/src/lib/utils.ts',
  ]);
  assert.equal(written.size, 2);
});

test('pages/views 下缺失的页面不带回来——那是被重新推导的契约丢掉的 View', async () => {
  const { written, result } = await carry([
    'client/src/pages/views/dropped-view.tsx',
    'client/src/components/Kept.tsx',
  ]);
  assert.deepEqual(result.files, ['client/src/components/Kept.tsx'],
    '把它复制回去就是 `regenerated` 那段明令拒绝的「放回一条死路由」');
  assert.ok(!written.has('client/src/pages/views/dropped-view.tsx'));
});

test('没有可带的文件时不产生这个键', async () => {
  const result = await restoreAuthoredFiles('/app', '/x', {
    list: ['client/src/pages/views/a.tsx'],
    readSource: async () => 'x',
    writeTarget: async () => { throw new Error('不该写'); },
  });
  assert.equal(result, null);
});

// 上面几条把 `list` 和读写都换成了桩，于是 `filesUnder` 的目录遍历和「新脚手架已经有这个
// 文件」的判断一行都没跑到——而接线类修复正是死在那两处。这条走真实文件系统。
test('真实目录：遍历归档、跳过新脚手架已有的、写回缺的', async () => {
  const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = (await import('node:path')).default;
  const base = await scratchDir('nocode-restart-');
  const archive = path.join(base, 'generated-app.interrupted-1');
  const fresh = path.join(base, 'generated-app');
  const put = async (root, relative, body) => {
    await mkdir(path.join(root, path.dirname(relative)), { recursive: true });
    await writeFile(path.join(root, relative), body);
  };
  await put(archive, 'client/src/components/VehicleLookupPanel.tsx', 'authored');
  await put(archive, 'client/src/pages/views/dropped.tsx', 'dead route');
  await put(archive, 'client/src/App.tsx', 'the archive shell');
  await put(fresh, 'client/src/App.tsx', 'the fresh shell');

  const result = await restoreAuthoredFiles(fresh, archive);
  assert.deepEqual(result.files, ['client/src/components/VehicleLookupPanel.tsx']);
  assert.equal(
    await readFile(path.join(fresh, 'client/src/components/VehicleLookupPanel.tsx'), 'utf8'),
    'authored',
  );
  assert.equal(
    await readFile(path.join(fresh, 'client/src/App.tsx'), 'utf8'), 'the fresh shell',
    '这次 render 写出来的 App.tsx 不许被归档里的旧版盖掉',
  );
  await assert.rejects(readFile(path.join(fresh, 'client/src/pages/views/dropped.tsx')));
});
