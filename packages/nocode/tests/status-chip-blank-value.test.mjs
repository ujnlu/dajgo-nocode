// 状态列不该画空药丸。
//
//   D2.3 | 预算异常辨认 | score 0 | defect_key=budget.variance-status.missing
//     差异状态列对正结余和负超支全部为空胶囊,没有颜色语义、文字或图标,无法直观辨认。
//
// `StatusChip` 从来只问一件事:「这个状态该是什么颜色」。而 `statusTone` 对任何认不出的词都
// 落到 `neutral` —— 空字符串也一样。于是它拿到一个规规矩矩的灰底、圆角、内边距,里面一个字
// 都没有。那一列每一行都是这样一枚空药丸,读的人无从判断这是「没填」还是「有个状态但我看不懂」。
//
// 空值在这张表的别处早有写法(`field-render.tsx` 的 `'—'`)。状态列没有理由自成一套:落到同一
// 个记号,一眼就能和「填了值」区分开。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const SOURCE = new URL('../template-fragment/structures/status-tone.tsx', import.meta.url);

async function chipBody() {
  const source = await readFile(SOURCE, 'utf8');
  const at = source.indexOf('export function StatusChip');
  assert.ok(at > 0, 'StatusChip 不在了');
  return source.slice(at);
}

test('标签解析为空时不画药丸', async () => {
  const body = await chipBody();
  const blank = body.indexOf("text.trim() === ''");
  assert.ok(blank > 0, '要有一条空值分支 —— 判词说的是「全部为空胶囊」');
  const pill = body.indexOf('data-status={state}');
  assert.ok(pill > 0 && blank < pill,
    '空值分支必须在药丸之前返回,写在后面等于没写');
});

test('空值落到全表统一的记号,不自成一套', async () => {
  const body = await chipBody();
  const branch = body.slice(body.indexOf("text.trim() === ''"), body.indexOf('data-status={state}'));
  assert.match(branch, /'—'/u, "空值用的是 field-render.tsx 那个 '—',不是另造一个写法");
  assert.doesNotMatch(branch, /STATUS_CHIP|statusAppearance/u,
    '空值分支不能再套药丸的类或底色 —— 那就又是一枚空胶囊');
});

test('先解析标签再判空 —— 值非空但选项文案是空的也算空', async () => {
  const body = await chipBody();
  const resolve = body.indexOf('const text =');
  const blank = body.indexOf("text.trim() === ''");
  assert.ok(resolve > 0 && resolve < blank,
    '判的是解析后的文案,不是原始值:optionLabel 解析出空串时一样是空药丸');
  const line = body.slice(resolve, body.indexOf('\n', resolve));
  assert.match(line, /optionLabel\(entity, field, state\)/u, '有声明就读声明的文案');
  assert.match(line, /stateLabel\(state\)/u, '没声明就退回生命周期词');
});

test('计数仍然说得出来,只是不披状态的外衣', async () => {
  const body = await chipBody();
  const branch = body.slice(body.indexOf("text.trim() === ''"), body.indexOf('data-status={state}'));
  assert.match(branch, /count === undefined/u,
    '一个「无状态」的分组仍要说出它有几条 —— 直接吞掉计数是另一种少说话');
});
