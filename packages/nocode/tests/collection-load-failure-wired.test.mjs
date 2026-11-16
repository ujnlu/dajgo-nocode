// 一次失败的查询,不该画成「这里没有东西」。
//
// 每个集合面都把记录读成 `data ?? []`,所以**失败的请求以长度为零的数组到达**,和一个真正空
// 的实体走同一条分支。`load-failure.tsx` 就是为这件事写的,它开头引的那份交付记录是:
// 「查询失败会通过 data ?? [] 进入普通空状态，使系统故障看起来像『没有套餐』」。
//
// 组件写好了,接线没接全:六个自有查询的面里只有两个读过 `isError`。这条测试钉的是接线,不是
// 组件——一个从不被调用的失败态和没有失败态,在页面上是同一个东西。
//
// 只管**集合**查询。`useRecord`(单数)是另一套状态机:它自己算 `notFound`,并且把 NOT_FOUND
// 排除在重试之外,所以一个详情面的失败长得像「查无此记录」而不是像「空列表」。那是另一条,
// 不该混进来。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STRUCTURES = path.join(ROOT, 'template-fragment/structures');

// 只有拿这些记录去**画一个集合**的面才在这一类里。`month-scope.tsx` 也调 `useRecords`,但它
// 只拿来推算「打开时停在哪个月」——查询失败就退回当月,页面上什么都不会撒谎,所以它不算。
const DERIVES_ONLY = new Set(['month-scope.tsx']);

// 还没接上的,连同原因一起写在这里而不是从名单里悄悄漏掉。
// 当前没有豁免：详情页自己的记录列表与关联列表都必须区分失败和空数据。
const PENDING = new Map();

async function collectionSurfaces() {
  const files = (await readdir(STRUCTURES)).filter(name => name.endsWith('.tsx'));
  const owners = [];
  for (const name of files) {
    if (DERIVES_ONLY.has(name)) continue;
    const source = await readFile(path.join(STRUCTURES, name), 'utf8');
    if (!/\buseRecords\(|\buseDeclaredQuery\(/u.test(source)) continue;
    owners.push([name, source]);
  }
  return owners;
}

test('每个自有集合查询的面都读 isError,并给得出重试', async () => {
  const surfaces = await collectionSurfaces();
  assert.ok(surfaces.length >= 5, '集合面一个都没找到 —— 这条检查大概读错了目录');
  const silent = [];
  for (const [name, source] of surfaces) {
    if (PENDING.has(name)) continue;
    // 两件事都要:知道失败了(`isError`),以及给得出一条出路(`refetch`)。只读前者的面会
    // 画一句「没加载出来」然后把读者困在那儿。
    const knows = /\bisError\b/u.test(source);
    const offers = /\brefetch\b/u.test(source) || /\bonRetry\b/u.test(source);
    if (!knows || !offers) silent.push(`${name}${knows ? '（无重试）' : '（不读 isError）'}`);
  }
  assert.deepEqual(silent, [], '这些面会把一次失败的查询画成空状态');
});

test('详情页失败时画失败态,不再落进查无记录或选择提示', async () => {
  const source = await readFile(path.join(STRUCTURES, 'entity-detail-view.tsx'), 'utf8');
  assert.match(source, /import \{ LoadFailure \} from '\.\/load-failure';/u);
  assert.match(source, /isError:\s*failed,\s*refetch/u,
    '详情页必须保留这次集合查询的失败与重试句柄');
  assert.match(source, /failed\s*\?\s*\(\s*<LoadFailure\s+onRetry=/u,
    '失败分支必须先于查无记录、选中记录和选择提示');
  assert.match(source, /showRecordPicker\s*&&\s*!failed/u,
    '失败时不要在左栏再画一份空列表或重复失败提示');
});

// 待办名单本身也得是真的:一个已经接好的文件留在名单里,会让这条检查悄悄放过它。
test('待办名单里的文件确实还没接上', async () => {
  for (const [name, why] of PENDING) {
    const source = await readFile(path.join(STRUCTURES, name), 'utf8');
    assert.ok(why.length > 0, `${name} 得写明原因`);
    assert.equal(
      /\bisError\b/u.test(source),
      false,
      `${name} 已经接上了 —— 把它从 PENDING 里删掉，否则这条检查从此对它闭嘴`,
    );
  }
});
