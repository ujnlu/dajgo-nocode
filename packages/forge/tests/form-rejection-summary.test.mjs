// 提交被拦住时，表单要说出被拦住的是哪几项。
//
// 一份家庭记账交付在「交互、状态与反馈」上被判：
//
//   Submitting an empty required form focused the first invalid control but did not
//   display a prominent validation summary.
//
// 聚焦第一个不合格控件是浏览器原生校验做的，而它只做这么多：一个气泡挨着那一个控件，别的
// 控件有没有问题、一共有几个，都不说。这个渲染器的表单常常长到要滚动，于是读的人看到的是
// 「点了保存，页面跳了一下」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formCopyFor } from '../templates/web-db-user/client/src/components/structures/entity-form-copy.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const form = readFileSync(
  path.join(here, '../templates/web-db-user/client/src/components/structures/entity-form.tsx'),
  'utf8',
);

test('表单自己接管校验失败，而不是把它留给浏览器气泡', () => {
  // `noValidate` 是前提：不关掉原生的交互式校验，提交事件根本不会触发，摘要就没有机会画。
  assert.match(form, /\bnoValidate\b/u, '原生校验会先拦住提交，自己的处理器跑不到');
  // 而 `checkValidity()` 照常工作 —— `noValidate` 关的是交互式校验，不是约束校验 API。
  // 浏览器 QA 那道探针读的正是它（browser-qa-collector.mjs），所以两边必须是同一个判据。
  assert.match(form, /!control\.checkValidity\(\)/u, '不合格的判据要用约束校验 API，不要自己重写一套');
  assert.match(form, /event\.preventDefault\(\)/u, '有不合格字段时必须拦下这次提交');
});

test('摘要是一份带标签的清单，不是一句「有错误」', () => {
  assert.match(form, /role="alert"[\s\S]{0,400}?data-form-rejected="true"|data-form-rejected="true"[\s\S]{0,400}?role="alert"/u,
    '摘要要以 alert 的身份出现，并带一个可被 QA 读到的标记');
  // 逐条列出，而不是只报个数：读的人要知道去改哪几个字段。
  assert.match(form, /rejected\.map\(entry =>/u, '摘要要逐字段列出来');
  assert.match(form, /label: fields\.find\(field => field\.name === name\)\?\.label \?\? name/u,
    '条目要显示契约里的字段标签，不是字段名');
  // 「必填」和「格式不正确」是两件事，读的人要做的动作也不同。
  assert.match(form, /control\.validity\.valueMissing/u, '缺值和格式错要分开说');
});

test('标签按 data-qa-field 回查，因为日期区间的两个 name 都不是字段名', () => {
  // 区间画的是 `x.from` / `x.to` 两个 name，而 `data-qa-field` 两个都写字段本名。按 name 查
  // 会得到两条查不到标签、于是把内部名字印在脸上的条目。顺序和浏览器 QA 那道探针一致。
  assert.match(form, /getAttribute\('data-qa-field'\) \?\? control\.getAttribute\('name'\)/u,
    'data-qa-field 在前，name 兜底 —— 和 browser-qa-collector 同一条顺序');
  assert.match(form, /seen\.has\(name\)/u, '同一个字段的两个控件只列一条');
});

test('原生校验唯一做对的那件事留着，并且改动之后旧结论收回去', () => {
  assert.match(form, /bad\[0\]\.focus\(\)/u, '焦点仍然交给第一个不合格的控件');
  assert.match(form, /onInput=\{\(\) => setRejected/u,
    '读的人已经填完之后，一份还挂着「必填」的清单说的是假话');
});

test('两句话都不借浏览器的语言', () => {
  // `validationMessage` 跟的是浏览器的语言而不是 CONTRACT.locale：一个中文产品会因此在
  // 自己的错误摘要里冒出英文。这是这个仓库反复出现过的那类 locale 泄漏。
  // 去掉注释再断:这个文件的注释里就写着「不印 validationMessage」和它的理由,连注释一起扫
  // 会让这条断言对着自己的说明红掉 —— 一个只认字不认代码的门。
  const code = form.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.doesNotMatch(code, /validationMessage/u, '不要把浏览器的本地化文案印进产品');
  assert.equal(formCopyFor('zh-CN').validation.missing, '必填');
  assert.equal(formCopyFor('en-US').validation.malformed, 'Check the format');
  assert.equal(formCopyFor(' PT_br ').validation.missing, 'Obrigatório');
  assert.equal(formCopyFor('zh-Hant-HK').validation.note('必填'), '（必填）');
  for (const locale of ['unknown', 'constructor', '__proto__']) {
    assert.equal(formCopyFor(locale).validation.note('Required'), ' — Required');
  }
  for (const locale of ['pt-BR', 'ar-SA', 'ko-KR', 'tr-TR', 'ja-JP', 'es-ES', 'fr-FR', 'de-DE', 'it-IT', 'id-ID']) {
    const copy = formCopyFor(locale);
    assert.notEqual(copy.validation.missing, formCopyFor('en').validation.missing, locale);
    assert.ok(copy.validation.heading(3).includes('3'), locale);
    assert.ok(copy.upload.limits(4).includes('4'), locale);
    assert.ok(!copy.upload.tooLarge(4).includes('{size}'), locale);
  }
  assert.doesNotMatch(formCopyFor('en').managed, /every save/u);
  assert.doesNotMatch(formCopyFor('en').upload.tooLarge(4), /paste|link/u);
});
