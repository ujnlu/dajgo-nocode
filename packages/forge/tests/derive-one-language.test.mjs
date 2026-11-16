// 一份产品说一种语言，而请求点名的那一种是从右往左写的。
//
// 交付出去的两台控制台是同一份 PRD（`系统需支持阿拉伯语和英语双语界面`）跑出来的：一台
// `locale: "ar-SA"`，右左结构；一台被授权那一轮改成 `en-US`，左右结构。两台的每一道下游闸门
// 都是绿的——方向只跟着 `CONTRACT.locale` 走，而 `document-language` 门问的是「文档有没有按
// 合同来」，两次合同都自洽。两台的标签又都写成 `Patients · المرضى`，于是每个列头印两遍，
// 两种书写方向挤在一行里。
//
// 拦下来的是四件事：方向（拒绝，没有旁路）、并排双语标签、副标题里的第三种文字，以及
// 「声明了 ar-SA 却整份写英文标签」。`requestTerm` 是回声门的答案，一个字都到不了页面。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain, pairedLanguageLabels } from '../scripts/derive-domain.mjs';

const PRD = `# Pioneer 医疗实验室管理系统
搭建一个完整的医疗实验室运营管理系统，实现患者信息管理、测试目录与价格管理、支付与收据。
患者：阿拉伯语名、英语名、姓氏、出生日期、就诊日期。
测试：名称、供应者、价格。
- 系统需支持阿拉伯语和英语双语界面（至少患者姓名和收据）。
`;

async function root() {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'forge-one-language-'));
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(path.join(appRoot, 'forge/user-prompt.md'), PRD);
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'ar-SA', languageSource: 'named' } } }),
  );
  return appRoot;
}

// 标签用请求自己的词，回声门就不会先一步说话——这几个用例量的只有语言和方向。
// 产品说阿拉伯语，所以标签是阿拉伯语；请求是中文，所以回声门由 `requestTerm` 回答。
const AR = {
  患者: 'المرضى', 患者ID: 'رقم المريض', 阿拉伯语名: 'الاسم بالعربية', 就诊日期: 'تاريخ الزيارة',
  测试: 'الفحوصات', 名称: 'الاسم', 供应者: 'المزود',
};
const payload = (locale, label = word => AR[word]) => ({
  name: 'مختبر بايونير',
  ...(locale ? { locale } : {}),
  // 请求点名了阿语和英语，所以产品带两套标签和一个切换器。状态值和记录不翻——那是数据。
  translations: {
    'en-US': {
      subtitle: 'Patients, tests, payments and results in one console',
      entities: {
        Patient: { label: 'Patients', fields: { patientId: 'Patient ID', arabicFirstName: 'Arabic name', visitDate: 'Visit date' } },
        TestCatalog: { label: 'Lab tests', fields: { name: 'Name', provider: 'Provider' } },
      },
    },
  },
  entities: [
    {
      name: 'Patient',
      label: label('患者'),
      requestTerm: '患者',
      primaryField: 'patientId',
      fields: [
        { name: 'patientId', label: label('患者ID'), type: 'text', required: true },
        { name: 'arabicFirstName', label: label('阿拉伯语名'), type: 'text', required: true },
        { name: 'visitDate', label: label('就诊日期'), type: 'date' },
      ],
    },
    {
      name: 'TestCatalog',
      label: label('测试'),
      requestTerm: '测试',
      primaryField: 'name',
      fields: [
        { name: 'name', label: label('名称'), type: 'text', required: true },
        { name: 'provider', label: label('供应者'), type: 'text' },
      ],
    },
  ],
});

test('the request names a right-to-left interface and the payload ships left-to-right', async () => {
  const appRoot = await root();
  await assert.rejects(
    () => deriveDomain(appRoot, payload('en-US'), { prompt: PRD }),
    error => {
      assert.match(error.message, /DERIVE_INVALID/u);
      assert.match(error.message, /ar-SA/u);
      // 修法要说出口：声明那一种语言，并用 requestTerm 过回声门。
      assert.match(error.message, /requestTerm/u);
      // 旧版这里断言的是那个开关。它没了：这条路只有一个出口。
      assert.match(error.message, /no flag for the other answer/u);
      return true;
    },
  );
});

test('declaring the language the request named passes, and so does saying nothing', async () => {
  // `ar-SA`：`main.tsx` 会把 dir 设成 rtl，没什么可拦的。
  assert.ok(await deriveDomain(await root(), payload('ar-SA'), { prompt: PRD }));
  // locale 缺席也放行：brief 解析出的 ar-SA 会站住，方向照样是对的。这里拦的是
  // 「显式声明成了另一个方向」，不是「没声明」。
  assert.ok(await deriveDomain(await root(), payload(null), { prompt: PRD }));
});

test('there is no flag that ships the other language instead', async () => {
  const appRoot = await root();
  await assert.rejects(
    () => deriveDomain(appRoot, payload('en-US'), { prompt: PRD }),
    error => {
      // 开关存在过一天：一次运行用它交付了英文控制台 + 中文副标题 + 零个阿拉伯字母。
      assert.doesNotMatch(error.message, /--allow-ltr/u);
      assert.match(error.message, /no flag/u);
      return true;
    },
  );
});

test('declaring the language and then writing the labels in another is refused', async () => {
  // 交付出去的那一台的另一半：locale 被逼成 ar-SA，标签整份还是英文——一台英文控制台被
  // 镜像成从右往左。语料标定：158 个声明了 locale 的包，标签主导文字全都和它一致。
  const english = word => ({
    患者: 'Patients', 患者ID: 'Patient ID', 阿拉伯语名: 'Arabic name', 就诊日期: 'Visit date',
    测试: 'Lab tests', 名称: 'Name', 供应者: 'Provider',
  }[word]);
  const appRoot = await root();
  await assert.rejects(
    () => deriveDomain(appRoot, payload('ar-SA', english), { prompt: PRD }),
    error => {
      assert.match(error.message, /DERIVE_INVALID/u);
      assert.match(error.message, /read as Latin script/u);
      assert.match(error.message, /Arabic/u);
      return true;
    },
  );
});

test('a subtitle in a third language is refused: it prints under the brand on every page', async () => {
  const appRoot = await root();
  const withSubtitle = {
    ...payload('ar-SA'),
    subtitle: 'Pioneer 医疗实验室管理系统 — 患者建档、检验目录、支付收据、结果审批',
  };
  await assert.rejects(
    () => deriveDomain(appRoot, withSubtitle, { prompt: PRD }),
    error => {
      assert.match(error.message, /`subtitle`/u);
      assert.match(error.message, /Han/u);
      assert.match(error.message, /requestTerm/u);
      return true;
    },
  );
});

test('two languages inside one label is refused whichever direction it ships', async () => {
  // 交付出去的那台的形状：两种语言都是请求点名的，所以 `alienLabelScript` 放行——它拦的是
  // 「没人点名的少数派文字」，而这里两半都被点名过。拦下来的是这一条。
  const pairs = {
    患者: ['Patients', 'المرضى'],
    患者ID: ['Patient ID', 'رقم المريض'],
    阿拉伯语名: ['Arabic name', 'الاسم بالعربية'],
    就诊日期: ['Visit date', 'تاريخ الزيارة'],
    测试: ['Lab tests', 'الفحوصات'],
    名称: ['Name', 'الاسم'],
    供应者: ['Provider', 'المزود'],
  };
  const paired = word => pairs[word].join(' · ');
  {
    const locale = 'ar-SA';
    const appRoot = await root();
    await assert.rejects(
      () => deriveDomain(appRoot, payload(locale, paired), { prompt: PRD }),
      error => {
        assert.match(error.message, /DERIVE_INVALID/u);
        assert.match(error.message, /two languages side by side/u);
        assert.match(error.message, /requestTerm/u);
        return true;
      },
    );
  }
});

// 全 416 个包量过：29,961 个标签里 15 个把两种文字用分隔符并起来，单包最高 10.3%，而且那些是
// `OKR / 目标`、`车架号/VIN`、`起拍价（元/kg）` —— 缩写加注和单位。门槛 35% 把它们全放过。
test('a borrowed acronym or a unit is not a bilingual product', () => {
  const withLabels = labels => ({
    entities: [{
      name: 'Vehicle',
      label: labels[0],
      fields: labels.slice(1).map((label, index) => ({ name: `f${index}`, label, type: 'text' })),
    }],
  });
  assert.equal(pairedLanguageLabels(withLabels([
    '车辆', '车架号/VIN', 'OKR / 目标', '起拍价（元/kg）', '成交价（元/kg）',
    '车主', '登记日期', '保险到期', '车型', '颜色', '状态', '备注',
  ])), null, '4 个配对 / 12 个标签 = 33%，高于语料里的任何一包，仍在门槛之下');
  const all = pairedLanguageLabels(withLabels([
    'Vehicles · 车辆', 'VIN · 车架号', 'Owner · 车主', 'Colour · 颜色', 'Status · 状态',
  ]));
  assert.ok(all);
  assert.equal(all.labels.length, 5);
});

// 实体标签是导航条目和每一页的大标题，所以它们单独量一次：一份只把实体标签配对、字段留单语的
// payload 整份占比只有 17%，屏幕上却是每个导航项都印两遍。语料标定：168 个有实体标签的包里
// 只有一个出现过配对实体标签（1/3），所以「至少 3 个且过半」拦不到任何一个已发布的产品。
test('paired entity labels are the navigation printed twice, and are counted on their own', () => {
  const entities = labels => ({
    entities: labels.map((label, index) => ({
      name: `E${index}`,
      label,
      // 字段全是单语：整份占比会掉到门槛以下，拦下它的必须是实体那一层。
      fields: ['名称', '日期', '状态', '备注', '负责人'].map((field, at) => ({
        name: `f${at}`, label: field, type: 'text',
      })),
    })),
  });
  const paired = pairedLanguageLabels(entities([
    '患者 · المرضى', '测试 · الفحوصات', '支付 · المدفوعات', '结果 · النتائج',
  ]));
  assert.equal(paired?.scope, 'entity');
  assert.equal(paired.labels.length, 4);
  // 语料里那一包的形状：三个实体里一个带缩写注解，放行。
  assert.equal(pairedLanguageLabels(entities(['项目看板 / OKR', '客户', '交付物'])), null);
});
