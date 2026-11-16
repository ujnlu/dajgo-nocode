import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const structure = name => readFile(path.join(ROOT, 'template-fragment/structures', name), 'utf8');

// 「新建第二条 11테 9090 后立即回到列表并出现两行;保存前后没有重复计数、确认对话框或撤销
// 入口」—— 一份交付的验收评审,同一份报告里还写着删除**有**确认框:「确认模式存在但未用于
// 重复车牌」。
//
// `primaryField` 是契约里产品说「这个字段标识一条记录」的地方,而这一层从来没有任何东西让
// 那句话成立。这一组钉的是那句话现在有人管了 —— 以及管的方式:问一句,不是拒绝,因为契约
// 分不出「两个同名客户」和「两块同号车牌」。

test('新建时按标识字段问一句,而且问的是服务端', async () => {
  const source = await structure('record-form-dialog.tsx');
  assert.match(source, /export function useDuplicateIdentityGate/u, '这道检查是可复用的,不是某一页的私事');
  assert.match(source, /const identityField = [^\n]*primaryFieldNameOf\(entity\)/u,
    '问的是契约声明的标识字段,不是猜的某个字段');
  assert.match(source, /if \(mode !== 'create'\) *return true;|if \(mode !== 'create' \|\| !identityField\) return true;/u,
    '只在新建时问 —— 编辑一条记录不改标识时问它是噪音');
  // 手上那一页记录答不了这道题:列表是分页和筛选过的。
  assert.match(source, /utils\.manusDomain\.list\.fetch\(/u, '要问服务端,不是问已经加载的那几行');
  // `list` 的 query 是包含匹配,所以精确比对必须留在本地,否则「11테 90901」也会算重复。
  assert.match(source, /toLocaleLowerCase\(\) === typed\.toLocaleLowerCase\(\)/u,
    '模糊匹配之后还要精确比一次');
  // 问一句,不是拒绝。
  assert.match(source, /requestConfirm\(repeats\s*\? COPY\.duplicateIdentityAllowed\([^)]*\)\s*: COPY\.duplicateIdentity\(/u,
    '和删除、和不可逆推进同一个形状 —— 一个产品不该有三种问法;允许重复的领域换一句说「允许重复」的话来问');
  // 「允许相同车牌存在多条登记 … 新增重复车牌时显示已有记录数并要求管理员确认」——
  // `primaryFieldRepeats` 说重复合法,不说登记的人不必被告知已有几条。原先这里 `if (repeats) return true`。
  assert.doesNotMatch(source, /if \(repeats\) return true;/u, '允许重复不等于不问');
  assert.match(source, /duplicateIdentityAllowed: \(label: string, value: string, count: number\)/u, '那句话要带已有条数');
  assert.doesNotMatch(source, /throw new Error\([^)]*duplicate/iu, '不拒绝:两个同名的客户是对的');
});

test('查不动就不挡写', async () => {
  const source = await structure('record-form-dialog.tsx');
  const gate = source.slice(source.indexOf('export function useDuplicateIdentityGate'));
  const body = gate.slice(0, gate.indexOf('\n}\n'));
  assert.match(body, /catch \{[\s\S]*?return true;/u,
    '一次读失败不该挡住一次写 —— 服务端仍然是决定写不写的那个');
});

test('两处新建表面都接了它,而不是只有对话框', async () => {
  // 渲染器里新建记录只有两个入口:对话框和整页表单。一个漏掉,那一半产品就回到旧行为,而
  // 静态门一条都不会红 —— 这个仓库已经为同一个形状付过三次:同一个 bug 复制进三个文件。
  const dialog = await structure('record-form-dialog.tsx');
  const adapters = await structure('entity-view-adapters.tsx');
  assert.match(dialog, /confirmedDespiteDuplicate = useDuplicateIdentityGate\(/u);
  assert.match(adapters, /confirmedDespiteDuplicate = useDuplicateIdentityGate\(/u);
  // 传进去了,不只是算出来放着。
  const handedOver = (source, what) => {
    const uses = [...source.matchAll(/confirmedDespiteDuplicate/gu)].map(match => match.index);
    assert.ok(uses.length >= 2, `${what}算了这个 gate 却没在任何地方用它`);
    const call = source.indexOf('submitRecordForm(');
    assert.ok(uses.some(at => at > call), `${what}用了这个 gate,但不是交给提交路径`);
  };
  handedOver(dialog, '对话框');
  handedOver(adapters, '整页表单');
  // 整页表单读的是这个组件自己解出来的实体名。`view.entity` 在契约上不存在,而 TypeScript
  // 之外没有任何东西会说这句话 —— 第一版就是这么写的,typecheck 报了 TS2339。
  assert.doesNotMatch(adapters, /useDuplicateIdentityGate\(view\.entity/u);
});

test('`beforeSubmit` 在必填检查之后、写之前,取消不算错误', async () => {
  const source = await structure('record-form-dialog.tsx');
  const submit = source.slice(source.indexOf('export async function submitRecordForm'));
  const required = submit.indexOf('missingRequiredChoices');
  const gate = submit.indexOf('beforeSubmit && !await beforeSubmit()');
  const write = submit.indexOf('await onSubmit();');
  assert.ok(required !== -1 && gate !== -1 && write !== -1);
  assert.ok(required < gate, '先把表单填完,再问要不要真的存 —— 反过来会为一份填不完的表单问一次');
  assert.ok(gate < write, '问在写之前,否则问了也是白问');
  // 取消返回 `null`,和成功一样:表单原样留着,不弹错误 —— 因为没有任何事情出错。
  assert.match(submit, /if \(beforeSubmit && !await beforeSubmit\(\)\) return null;/u);
});
