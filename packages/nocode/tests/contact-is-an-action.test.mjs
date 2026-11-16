// 一个联系方式列要能点，不能只能抄。
//
// `safe-href.ts` 的注释把 `mailto` / `tel` 说成「契约的 `email` 和 `phone` 类型也会产出的
// 那两个」，而渲染器里一个都没有 —— 联系方式列一路走到最后那个 `<span>` 被印成字。101 份
// 请求里 20 份点名 WhatsApp、19 份点名邮件、6 份点名短信，要的几乎是同一条动线：
// 「在客户记录上直接联系他」。
//
// 这几条**对判据求值**，不是 grep 渲染器里有没有那一行 —— 谓词单独一个文件、不 import
// React，就是为了能被直接加载（与 `safe-href.test.mjs` 同一条路子）。两端各留一条：读侧的
// 分支确实接上了，否则就是 `exemption-written-one-end-only` 那种只写了一端的改动。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contactLocator } from '../template-fragment/structures/contact-locator.ts';
// 语料的根与形状都由它解析：装好的技能里语料是一条 `.jsonl.gz`，不是一个可以 readdir 的
// 目录，而 `ROOT/../../new-sKills/…` 在包里根本不存在（`nocode-tests-now-ship` 那 33 条红）。
import { allPacks } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('邮箱形状自己就说明了自己，不需要标签作证', () => {
  assert.deepEqual(contactLocator({ label: '联系邮箱' }, 'ana@loja.test'),
    { href: 'mailto:ana@loja.test', kind: 'email' });
  // 一列叫「备注」而值是一个地址时，它仍然是一个地址。
  assert.equal(contactLocator({ label: '备注' }, 'contato@loja.test')?.kind, 'email');
});

test('电话要标签作证，否则一个单号会变成可拨的号码', () => {
  assert.deepEqual(contactLocator({ label: '联系电话' }, '13801350099'),
    { href: 'tel:13801350099', kind: 'phone' });
  // 同一串数字，换一个列名就不再是号码 —— 这一条是这道形状闸存在的全部理由。
  assert.equal(contactLocator({ label: '订单号' }, '13801350099'), null);
  assert.equal(contactLocator({ name: 'orderNo' }, '13801350099'), null);
});

test('判据读标签不读类型，因为两条路给出的类型不一样', () => {
  // 行业包声明 `phone`，derive 出来的产品声明 `text`；两边都要认。
  for (const field of [{ label: '联系电话', type: 'phone' }, { label: '联系电话', type: 'text' }]) {
    assert.equal(contactLocator(field, '+55 11 98765-4321')?.kind, 'phone', JSON.stringify(field));
  }
  // 号码里的空格、括号、连字符不进 `tel:` —— 拨号器收的是号码本身。
  assert.equal(contactLocator({ label: '电话' }, '+55 (11) 98765-4321')?.href, 'tel:+5511987654321');
});

test('wa.me 只在值自带国际区号时才发，否则退回 tel:', () => {
  // 没有区号就替它编一个国家：`13801350099` 会被 wa.me 读成 +1 380…
  assert.deepEqual(contactLocator({ label: 'WhatsApp' }, '+5511987654321'),
    { href: 'https://wa.me/5511987654321', kind: 'whatsapp' });
  assert.equal(contactLocator({ label: 'WhatsApp' }, '11987654321')?.kind, 'phone');
});

test('造不出来的目的地不被造出来', () => {
  for (const value of ['见备注', '', '   ', '12345', 'tel:12345', null, undefined, 42, ['13801350099']]) {
    assert.equal(contactLocator({ label: '联系电话' }, value), null, JSON.stringify(value));
  }
  // E.164 的上界：16 位以上不是一个号码。
  assert.equal(contactLocator({ label: '联系电话' }, '+1234567890123456'), null);
});

test('读侧真的接上了，且排在已有的链接分支之后', async () => {
  const render = await readFile(path.join(root, 'template-fragment/structures/field-render.tsx'), 'utf8');
  assert.match(render, /import \{ contactLocator \} from '\.\/contact-locator';/u, '渲染器没有引用谓词');
  const branch = render.indexOf('const contact = contactLocator(field, value);');
  assert.ok(branch > 0, 'FieldValue 里没有联系方式分支');
  // 被声明成 `url` / `file` 的列已经在上面拿到了自己的锚点，那条分支必须排在前面。
  assert.ok(render.indexOf('if (href !== null) {') < branch, '联系方式分支抢在了已有的链接分支之前');
  const body = render.slice(branch, branch + 900);
  assert.match(body, /data-contact-link=\{contact\.kind\}/u, '缺少可取证的标记');
  assert.match(body, /min-h-11/u, '触摸目标低于 44px 下限');
  // `tel:` / `mailto:` 交给系统处理器；开新标签只会留下一个空白页。
  assert.match(body, /contact\.kind === 'whatsapp' \? \{ target: '_blank'/u, '新标签开在了错误的那一类上');
});

test('这条谓词在语料上没有把不是电话的列扫进来', async () => {
  const packs = await allPacks();
  assert.ok(packs.length > 400, `语料只有 ${packs.length} 个包`);
  const labels = new Set();
  for (const pack of packs) {
    for (const entity of (pack.app ?? pack).entities ?? []) {
      for (const field of entity.fields ?? []) {
        // 用一个真号码去问：命中的就是这条谓词会认的那些列。
        // 记标签**和**字段名：谓词读的是两者，一列写着「联系方式」而 `name` 是 `phone`
        // 时，它命中的是后者，只看标签会把这条判据钉成一个更弱的东西。
        if (contactLocator(field, '+551198765432')) labels.add(`${field.label ?? ''} ${field.name ?? ''}`.trim());
      }
    }
  }
  // 标定当时是 13 种写法、全部是电话。放宽到 20 是给语料自己增补留的余量；
  // 真正钉住的是下面那条：命中的列名里不许出现一个不是联系渠道的词。
  assert.ok(labels.size <= 20, `命中写法涨到 ${labels.size} 种：${[...labels].join('、')}`);
  for (const label of labels) {
    assert.match(label, /电话|手机|whatsapp|telefone|tel[ée]fono|celular|m[oó]vil|phone|mobile|tel|contact number/iu,
      `${label} 不是一个联系渠道列`);
  }
});
