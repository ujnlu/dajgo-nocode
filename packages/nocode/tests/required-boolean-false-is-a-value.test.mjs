// 一个必填布尔列存着 `false` 的记录，必须还改得动。
//
// 原生 `required` 加在复选框上的意思不是「有值」，是「必须勾选」。而无条件必填的意思只是
// 「必须有值」—— 一个复选框永远有值，`false` 就是它的值。两者混成一个布尔送给控件时，一条
// 合法地持有 `false` 的已存在记录就锁死了：想改这条记录的任何别的字段，浏览器都会拦在那一格
// 上，而唯一能过的走法是把它写成 `true` —— 把数据改坏当成通过校验。
//
// 实测一份交付因此拿了 D0 major（乘数 0.8，D0 是乘数，一条 major 把整份的其余得分乘掉两成）：
// 「管理员编辑任何现有非 VIP 车辆时，VIP=false 被表单当成缺失必填值，保存被阻止，除非错误地
// 把车辆改为 VIP」。
//
// 两边必须说同一句话，而服务端那一边早就说对了，并且把它说成了**两条**规则：
//
//   无条件必填（`!field.nullable`）  只拒 `undefined` / `null` / 空串，`false` 一路放行。
//   条件必填（`requiredWhen`）        把未勾选也算缺 —— 注释原话：「确认没勾就是没确认，
//                                     不是『填了个否』」。
//
// 所以复选框上的原生 `required` 要跟的是后一条，不是两条并起来的那个布尔。跟并集会多拦一批
// 服务端本来会收的写（上面那个死结）；完全放开又会少拦一批服务端一定会拒的写（同意书没勾，
// 表单收下、保存按钮上才报错）。两个方向都错，中间那条线服务端已经画好了。
//
// 条件必填在 create 和 edit 上都留着：`requiredWhen` 的条件在编辑里同样会变成真（正文改长到
// 70 字以上），服务端那一支照样拒。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { sharedFile, templateFile } from './paths.mjs';

const form = await readFile(
  await templateFile('client/src/components/structures/entity-form.tsx'),
  'utf8',
);
const repository = await readFile(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'),
  'utf8',
);

// 布尔那一支的源码区间：从类型判断起，到下一支为止。断言要落在这段里面，不能被别的控件上同名
// 的属性写法蒙对。
function booleanBranch(source) {
  const start = source.indexOf("type === 'boolean' ?");
  assert.ok(start > 0, "entity-form.tsx 里找不到 `type === 'boolean'` 这一支");
  const end = source.indexOf('LONG_TEXT.has(type)', start);
  assert.ok(end > start, '布尔之后的下一支不见了，区间取不出来');
  return source.slice(start, end);
}

test('布尔控件的「必须勾选」只由条件必填给出', () => {
  const branch = booleanBranch(form);
  assert.match(
    branch,
    /required=\{requiredByCondition\}/u,
    '布尔复选框跟的不是条件必填那一半：编辑一条 false 的记录会被浏览器锁死，'
    + '唯一出路是把值改成 true',
  );
  assert.doesNotMatch(
    branch,
    /required=\{required\}/u,
    '布尔复选框上还留着两半并起来的那个 required',
  );
});

test('两半在源码里是两个名字,并集只留给星号', () => {
  assert.match(
    form,
    /const required = Boolean\(field\.required\) \|\| requiredByCondition;/u,
    '并集没了 —— 星号和提交摘要读的是它，无条件必填的字段仍该标星',
  );
  assert.match(
    form,
    /\{required && <span className="ms-0\.5 text-destructive">\*<\/span>\}/u,
    '星号改读了别的东西',
  );
});

test('别的控件不受影响,无条件必填照旧', () => {
  const others = form.replace(booleanBranch(form), '');
  // 文本、长文本、日期那几支：空串确实是缺值，浏览器拦得对。
  assert.ok(
    others.split(/required=\{required\}/u).length - 1 >= 3,
    '收窄泄漏到了别的控件上：文本/长文本/日期的必填不应该跟着条件走',
  );
});

test('服务端的无条件必填放行 false,只有 requiredWhen 把未勾选算缺', () => {
  const unconditional = repository.indexOf('if (!field.nullable && (value === undefined');
  assert.ok(unconditional > 0, '服务端的无条件必填分支找不到了');
  assert.doesNotMatch(
    repository.slice(unconditional, unconditional + 320),
    /value === false/u,
    '服务端把 false 也算成缺值了 —— 那客户端放行 false 就会换来一次服务端拒绝，'
    + '死结从表单挪到了保存按钮',
  );

  const conditional = repository.indexOf("typeof field.requiredWhen === 'string'");
  assert.ok(conditional > 0, '服务端的 requiredWhen 分支找不到了');
  assert.match(
    repository.slice(conditional, conditional + 420),
    /value === false/u,
    'requiredWhen 那一支不再把未勾选算成缺 —— 同意书闸门没了，'
    + '而客户端的复选框正是按它画的',
  );
});
