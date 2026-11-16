// The request names the language its interface is written in; the payload declares a
// different one. Nothing compared the two.
//
// `localeMismatch` (scripts/derive-domain.mjs) returns on its first line whenever the
// payload declares a `locale`, because an explicit declaration is the author's own
// statement and sniffing the label script would only second-guess it. That reasoning
// holds against the tiers it was written for -- `script` and `default` are a guess about
// the writer. It does not hold against the `named` tier, which `generation-locale.mjs`'s
// own `languageFor` comment calls evidence about the reader and ranks above the script
// for exactly that reason.
//
// Shipped: a Chinese-language PRD for an Iraqi medical laboratory, stating
// `系统需支持中文和英语双语界面（至少患者姓名和收据）`. `brief` resolved `ar-SA` and printed it.
// The payload that followed declared `"locale": "zh-CN"`; every gate passed and the
// delivered console spoke neither Arabic nor English.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

const PRD = `# Pioneer 医疗实验室管理系统
搭建一个完整的医疗实验室运营管理系统，实现患者信息管理、测试目录与价格管理。
患者：阿拉伯语名、英语名、姓氏、出生日期、就诊日期。
- 系统需支持中文和英语双语界面（至少患者姓名和收据）。
`;

async function root(prompt) {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'forge-iface-lang-'));
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(path.join(appRoot, 'forge/user-prompt.md'), prompt);
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', languageSource: 'named' } } }),
  );
  return appRoot;
}

// The labels are the request's own words either way, so `domainEcho` stays satisfied and
// this test is measuring only the locale.
const payload = locale => ({
  name: 'Pioneer 医疗实验室管理系统',
  locale,
  // 请求点名了中文和英语两门界面语言，所以第二套标签是必须的（见 derive-one-language）。
  translations: {
    'en-US': {
      entities: {
        Patient: { label: 'Patients', fields: { patientId: 'Patient ID' } },
        TestCatalog: { label: 'Lab tests', fields: { name: 'Name' } },
      },
    },
    'zh-CN': { entities: { Patient: { label: '患者' }, TestCatalog: { label: '测试' } } },
  },
  entities: [
    {
      name: 'Patient',
      label: '患者',
      primaryField: 'patientId',
      fields: [
        { name: 'patientId', label: '患者ID', type: 'text', required: true },
        { name: 'arabicFirstName', label: '阿拉伯语名', type: 'text', required: true },
        { name: 'visitDate', label: '就诊日期', type: 'date' },
      ],
    },
    {
      name: 'TestCatalog',
      label: '测试',
      primaryField: 'name',
      fields: [{ name: 'name', label: '测试名称', type: 'text', required: true }],
    },
  ],
});

test('a payload declaring a locale the request never named is refused', async () => {
  const appRoot = await root(PRD);
  await assert.rejects(
    () => deriveDomain(appRoot, payload('ja-JP'), { prompt: PRD }),
    error => {
      assert.match(error.message, /DERIVE_INVALID/);
      assert.match(error.message, /zh-CN/, 'names what the request actually asked for');
      assert.match(error.message, /en-US/);
      assert.match(error.message, /"ja-JP"/, 'names what the payload declared');
      return true;
    },
    'ja-JP contradicts a request that names Chinese and English as its interface languages',
  );
});

// 这条门问的是「这个 locale 是不是请求点名过的语言之一」，两种都点名过就都通过它。方向是
// 另一条门在管（`derive-one-language.test.mjs`）：请求点名的那一种从右往左写时，英文那一种
// 要 `--allow-ltr-interface` 才出得去。这里把两条分开量，免得一条红了看不出是哪个原因。
test('either language the request named passes this check', async () => {
  // 标签是中文，所以只有 zh-CN 这一种同时满足这条门和「标签要写成产品自己的语言」。
  // 方向那条门在 `derive-one-language.test.mjs`，那里的请求点名的是从右往左的一种。
  const appRoot = await root(PRD);
  const result = await deriveDomain(appRoot, payload('zh-CN'), { prompt: PRD });
  assert.equal(result.locale, 'zh-CN', 'zh-CN is one of the two the request names');
});

// A regional variant of a named language is the same choice, not a contradiction.
test('a regional variant of a named language is not a contradiction', async () => {
  // `zh-TW` 和 `zh-CN` 是同一种语言的两个地区写法，这条门问的是语言。
  const appRoot = await root(PRD);
  const result = await deriveDomain(appRoot, payload('zh-TW'), { prompt: PRD });
  assert.equal(result.locale, 'zh-TW');
});

// The false positive the corpus pass found: a language named as the business's subject
// matter rather than as its interface. Measured over all 416 shipped packs, a
// bare-mention rule disagreed with the pack's own declared locale on 4 of the 8 packs
// that name a language at all -- two Italian restaurants, a language school and a
// curriculum grader. Requiring an interface word in the same clause takes that to 0.
test('a language the product is about, not written in, does not refuse the payload', async () => {
  const prompt = '为一家意大利餐厅做一个网站，主厨来自那不勒斯，菜单用意大利语标注菜名。';
  const appRoot = await root(prompt);
  const result = await deriveDomain(appRoot, {
    name: '意大利餐厅',
    locale: 'zh-CN',
    entities: [
      {
        name: 'MenuItem',
        label: '菜单',
        primaryField: 'name',
        fields: [{ name: 'name', label: '菜名', type: 'text', required: true }],
      },
      {
        name: 'Chef',
        label: '主厨',
        primaryField: 'name',
        fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
      },
    ],
  }, { prompt });
  assert.equal(result.locale, 'zh-CN', 'an Italian menu is not an Italian interface');
});

// A prohibition is not a choice -- the rule `namedLanguages` already held, now reached
// through the interface-scoped scan too.
test('a language named only to forbid it does not refuse the payload', async () => {
  const prompt = '内部工单系统。界面不得出现英文字段名，全部用中文。';
  const appRoot = await root(prompt);
  const result = await deriveDomain(appRoot, {
    name: '工单系统',
    locale: 'zh-CN',
    entities: [
      {
        name: 'Ticket',
        label: '工单',
        primaryField: 'code',
        fields: [{ name: 'code', label: '工单号', type: 'text', required: true }],
      },
      {
        name: 'FieldName',
        label: '字段',
        primaryField: 'name',
        fields: [{ name: 'name', label: '名称', type: 'text', required: true }],
      },
    ],
  }, { prompt });
  assert.equal(result.locale, 'zh-CN');
});
