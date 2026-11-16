// The two gates that would have caught the delivered restaurant app, and the two
// smaller checks around them. Every fixture here is the shape that actually shipped.

import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = path.dirname(new URL(import.meta.url).pathname);

async function appRoot(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-data-'));
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.join(root, path.dirname(file)), { recursive: true });
    await writeFile(path.join(root, file), typeof body === 'string' ? body : JSON.stringify(body, null, 2));
  }
  return root;
}

const CONTRACT = {
  app: {
    entities: [{
      name: 'MenuItem',
      fields: [
        { name: 'name', type: 'text' },
        { name: 'photo', type: 'image' },
        { name: 'category', type: 'select' },
        { name: 'price', type: 'currency' },
        { name: 'description', type: 'richText' },
      ],
    }],
    views: [{ id: 'menu-gallery', entity: 'MenuItem' }],
  },
};

test('the fixtures gate refuses the bootstrap seeds every other gate passed', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  // What the delivered ops app actually held after eight blocked `--apply` attempts.
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'MenuItem',
        identityField: 'name',
        mode: 'initial-data',
        records: [
          { name: '菜品名称演示1', photo: '', category: '前菜', price: 10 },
          { name: '菜品名称演示2', photo: '', category: '主菜', price: 20 },
          { name: '菜品名称演示3', photo: '', category: '甜点', price: 30 },
        ],
      }],
    },
  });
  const result = await fixtureIntegrityGate(root);
  assert.equal(result.status, 'fail');
  const said = JSON.stringify(result.problems);
  assert.match(said, /bootstrap seed value/u);
  assert.match(said, /media field with no value/u);
});

test('the fixtures gate refuses records authored and never applied', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    // `--apply` deletes the response on success, so one still here is a fixture set
    // the app never received -- the exact state the delivered run was left in.
    'industry/planning-response.json': { fixtures: { entities: [] } },
    'industry/fixture-plan.json': { entities: [{ entity: 'MenuItem', mode: 'pending', records: [] }] },
  });
  const result = await fixtureIntegrityGate(root);
  assert.equal(result.status, 'fail');
  assert.match(JSON.stringify(result.problems), /never applied/u);
  assert.match(JSON.stringify(result.problems), /never authored/u);
});

test('the fixtures gate reads image paths against client/public, and passes real data', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const plan = photos => ({
    entities: [{
      entity: 'MenuItem',
      identityField: 'name',
      mode: 'initial-data',
      records: photos.map((photo, index) => ({
        name: ['桂花烟熏鱼', '蟹粉豆腐煲', '红酒慢炖牛颊'][index],
        photo,
        category: '主菜',
        price: 88 + index,
      })),
    }],
  });
  // Four photographs were generated and copied into `client/public/dishes/` on the
  // delivered run, and no record ever referenced them.
  const missing = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan(['/dishes/a.jpg', '/dishes/b.jpg', '/dishes/c.jpg']),
  });
  assert.match(JSON.stringify((await fixtureIntegrityGate(missing)).problems), /names no file/u);

  const landed = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan(['/dishes/a.jpg', '/dishes/b.jpg', '/dishes/c.jpg']),
    'client/public/dishes/a.jpg': 'x',
    'client/public/dishes/b.jpg': 'y',
    'client/public/dishes/c.jpg': 'z',
  });
  assert.equal((await fixtureIntegrityGate(landed)).status, 'pass');

  // One photograph across a whole catalogue is the other half of the same defect.
  const repeated = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan(['/dishes/a.jpg', '/dishes/a.jpg', '/dishes/a.jpg']),
    'client/public/dishes/a.jpg': 'x',
  });
  assert.match(JSON.stringify((await fixtureIntegrityGate(repeated)).problems), /one image repeated/u);
});

// The other end of the same rule, which cost a run its whole afternoon.
//
// A 办公费用 console imported 2194 expense rows and 33 office assets off an attachment, both
// entities carrying an image field, and the generator dealt them from a seven-photograph
// pool because seven is what the pool holds. The gate failed `2194 records share 7 image(s)`,
// and there was no move left: the pool is the supply, the row count is the attachment's, and
// nobody is hand-writing two thousand URLs. A repeat under the smallest pool the generator
// can answer with is still a defect and still fails; a repeat that has exhausted that pool is
// arithmetic and is reported.
test('a repeat the run could have avoided fails; one that ran out of photographs is reported', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const shot = index => `https://images.unsplash.com/photo-000${index}?auto=format&fit=crop&w=800&q=60`;
  const imported = (records, pool) => ({
    entities: [{
      entity: 'MenuItem',
      identityField: 'name',
      mode: 'initial-data',
      source: 'imported',
      records: Array.from({ length: records }, (_, index) => ({
        name: `桂花烟熏鱼 ${index + 1}`,
        photo: shot(index % pool),
        category: '主菜',
        price: 88 + index,
      })),
    }],
  });

  // 33 records over the whole seven-photograph pool: nothing else was reachable.
  const exhausted = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': imported(33, 7),
  }));
  assert.equal(exhausted.status, 'warn', JSON.stringify(exhausted));
  assert.match(JSON.stringify(exhausted.notes), /more records than photographs/u);

  // The same 33 records over three photographs, with four more sitting unused in every
  // pool the library holds. That is a defect, and being an import does not excuse it.
  const short = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': imported(33, 3),
  }));
  assert.equal(short.status, 'fail');
  assert.match(JSON.stringify(short.problems), /one image repeated/u);

  // Below the floor the record count is what bounds it, not the constant: five records
  // over four photographs is the shape a real generator shipped, and it still fails.
  const preview = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': imported(5, 4),
  }));
  assert.equal(preview.status, 'fail');
  assert.match(JSON.stringify(preview.problems), /one image repeated/u);

  // And one picture per record still passes outright.
  const full = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': imported(5, 5),
  }));
  assert.equal(full.status, 'pass', JSON.stringify(full));
});

// The far end of the same console: the field that had no business being an image.
//
// `ExpenseRecord` carried 2194 imported expense lines and an `imageImport` field whose name
// still holds the sentence it came from — the request asked for 「图片上传…批量信息录入」,
// a way of *entering* records, and it arrived as a photograph slot on every record entered.
// Nothing in the attachment fills it. Told apart from a pre-seeded resource, which is blank
// for the opposite reason: its pictures exist and forge has no library to deal them from.
test('an image field no imported row fills is named as a field, not as missing data', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const plan = source => ({
    entities: [{
      entity: 'MenuItem',
      identityField: 'name',
      mode: 'initial-data',
      ...(source ? { source } : {}),
      records: [1, 2, 3, 4].map(index => ({
        name: `办公用品 ${index}`, photo: '', category: '耗材', price: index,
      })),
    }],
  });

  const invented = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan('imported'),
  }));
  assert.equal(invented.status, 'fail');
  const said = JSON.stringify(invented.problems);
  assert.match(said, /no column for/u);
  // The generic message would send the reader off to fill it, and there is nothing to
  // fill it from. Exactly one of the two fires.
  assert.doesNotMatch(said, /media field with no value/u);

  // A pre-seeded resource is the other blank, and it keeps the message that fits it.
  const preSeeded = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': plan(null),
  }));
  assert.equal(preSeeded.status, 'fail');
  assert.match(JSON.stringify(preSeeded.problems), /media field with no value/u);
  assert.doesNotMatch(JSON.stringify(preSeeded.problems), /no column for/u);
});

// A delivered banquet-ops app: `排序号` labelled field held the value `排序号1`/`排序号2`/…,
// and `日期` and `负责人` read the identical event name on every row. Neither is the
// bootstrap's own fallback signature — no `演示`, no `demo-` prefix — so `seededValue`
// alone would not have caught either one. Both are what an author writes when a field
// asks for a value and nothing tells it what a real one looks like.
const KNOWLEDGE_ASSET_CONTRACT = {
  app: {
    entities: [{
      name: 'KnowledgeAsset',
      fields: [
        { name: 'name', type: 'text', label: '业务记录' },
        { name: 'store', type: 'text', label: '所属门店' },
        { name: 'status', type: 'select', label: '状态' },
        { name: 'occurredAt', type: 'text', label: '日期' },
        { name: 'category', type: 'text', label: '排序号' },
        { name: 'owner', type: 'text', label: '负责人' },
      ],
    }],
    views: [{ id: 'knowledge-asset-list', entity: 'KnowledgeAsset' }],
  },
};

test('a field carrying its own label is caught even without the bootstrap\'s `演示` marker', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot({
    'industry/final-app-definition.json': KNOWLEDGE_ASSET_CONTRACT,
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'KnowledgeAsset',
        identityField: 'name',
        mode: 'initial-data',
        records: [
          { name: 'initial-knowledgeasset-1', store: '周启明', status: '草稿', occurredAt: '金秋答谢宴', category: '排序号1', owner: '金秋答谢宴' },
          { name: 'initial-knowledgeasset-2', store: '华为技术有限公司', status: '启用', occurredAt: '湖畔婚礼', category: '排序号2', owner: '湖畔婚礼' },
          { name: 'initial-knowledgeasset-3', store: '陈美玲', status: '停用', occurredAt: '企业年会', category: '排序号3', owner: '企业年会' },
          { name: 'initial-knowledgeasset-4', store: '刘宇航', status: '已归档', occurredAt: '会员品鉴会', category: '排序号4', owner: '会员品鉴会' },
        ],
      }],
    },
  });
  const result = await fixtureIntegrityGate(root);
  assert.equal(result.status, 'fail');
  const said = JSON.stringify(result.problems);
  assert.doesNotMatch(said, /bootstrap seed value/u, 'no `演示`/`demo-` signature here, so that check stays silent');
  assert.match(said, /value is its own field's label/u);
  assert.match(said, /`category` \(labelled.*排序号/u);
  assert.match(said, /排序号1/u);
  assert.match(said, /one value copied into two fields/u);
  assert.match(said, /`occurredAt` and `owner`|`owner` and `occurredAt`/u);
  assert.match(said, /4 of 4 records/u, 'flagged once for the entity, not once per record');
});

// The same-value rule asks whether a generator copied one business fact into two columns.
// About imported rows that is the wrong question: 价格 == 单价 on a quantity-of-one
// purchase is the ledger saying so. A measured 24-file import was failed on 21 such pairs,
// none of them a defect, and passed in the end by prefixing the values -- the gate
// satisfied by making the product worse.
test('two imported columns holding the same value are noted, not failed', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const records = [
    { name: '农夫山泉19L桶装水', store: '25.00', owner: '25.00' },
    { name: '梦龙香草', store: '35.00', owner: '35.00' },
    { name: '乐事原味', store: '8.50', owner: '8.50' },
  ];
  const plan = mode => ({
    entities: [{ entity: 'KnowledgeAsset', identityField: 'name', mode: 'initial-data', ...mode, records }],
  });

  const generated = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': KNOWLEDGE_ASSET_CONTRACT,
    'industry/fixture-plan.json': plan({}),
  }));
  assert.equal(generated.status, 'fail', 'unchanged for records a generator wrote');
  assert.match(JSON.stringify(generated.problems), /one value copied into two fields/u);

  const imported = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': KNOWLEDGE_ASSET_CONTRACT,
    'industry/fixture-plan.json': plan({ source: 'imported' }),
  }));
  assert.notEqual(imported.status, 'fail', 'the identical records, marked as coming off a ledger');
  assert.doesNotMatch(JSON.stringify(imported.problems ?? []), /one value copied into two fields/u);
  assert.match(JSON.stringify(imported.notes ?? []), /two imported columns hold the same value/u,
    'reported rather than dropped — a mapping pointing two fields at one column looks like this too');
});

// 「首页核心指标计算错误 ... 明细行、年度合计行和占比行被同时参与了汇总」—— 一份交付后的
// 行政运营控制台验收评审的第一条。两份月度费用台账，每份在十二个月下面自带 合计 和 占比 行；
// `forge data --apply` 把它们当明细行一起导进来，32 条记录落库，静态门全绿，`judge` 给这一页
// 打 100，而首页的 总花费 印的是 ¥435,990（真值 ¥217,895）、月均在职人数 24.56（真值 43.67）。
// 名字认不出来（那次的合计行标识是空的），能认的是它的性质：这一行的值正好是其余行之和。
const LEDGER_CONTRACT = {
  app: {
    entities: [{
      name: 'MonthlyExpense',
      fields: [
        { name: 'period', type: 'text', label: '月份' },
        { name: 'headcount', type: 'number', label: '在职人数' },
        { name: 'totalCost', type: 'currency', label: '总花费' },
        { name: 'share', type: 'percent', label: '占比' },
      ],
    }],
    views: [{ id: 'monthly-expenses', entity: 'MonthlyExpense' }],
  },
};

const ledgerPlan = records => ({
  entities: [{
    entity: 'MonthlyExpense',
    identityField: 'period',
    mode: 'initial-data',
    source: 'imported',
    records,
  }],
});

const MONTHS = [
  { period: '2026 · 1', headcount: '64', totalCost: '8,928.00', share: '20' },
  { period: '2026 · 2', headcount: '68', totalCost: '26,382.00', share: '30' },
  { period: '2026 · 3', headcount: '71', totalCost: '11,278.00', share: '25' },
  { period: '2026 · 4', headcount: '73', totalCost: '13,823.00', share: '25' },
];

test('把合计行当明细行导进来，会被点名（而不是判失败）', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const total = { period: '', headcount: '276', totalCost: '60,411.00', share: '100' };
  const report = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': LEDGER_CONTRACT,
    'industry/fixture-plan.json': ledgerPlan([...MONTHS, total]),
  }));
  // 附件里真有这一行，所以是 note 不是 fail —— 但它不能是隐形的。
  assert.notEqual(report.status, 'fail');
  const noted = JSON.stringify(report.notes ?? []);
  assert.match(noted, /an imported row sums the rows beside it/u);
  // 点到具体是第几条、哪几列，否则读的人还得自己把一列加一遍。
  assert.match(noted, /record 5/u);
  assert.match(noted, /headcount/u);
  assert.match(noted, /totalCost/u);
  // 占比列不参与：占比本来就加到 100，最大的那一份会被误判成合计。
  assert.doesNotMatch(noted, /`share`/u);
});

test('没有合计行的同一份台账，一句都不报', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const report = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': LEDGER_CONTRACT,
    'industry/fixture-plan.json': ledgerPlan(MONTHS),
  }));
  assert.doesNotMatch(JSON.stringify(report.notes ?? []), /sums the rows beside it/u);
});

test('只有一列凑巧成立不算合计行，两列一致才算', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  // 金额那一列正好是其余之和，人数那一列不是 —— 这就是一行金额大的真记录。
  const big = { period: '2026 · 5', headcount: '9', totalCost: '60,411.00', share: '10' };
  const report = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': LEDGER_CONTRACT,
    'industry/fixture-plan.json': ledgerPlan([...MONTHS, big]),
  }));
  assert.doesNotMatch(JSON.stringify(report.notes ?? []), /sums the rows beside it/u);
});

test('生成的记录不走这条检查：合计行只可能来自附件', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const total = { period: '合计', headcount: '276', totalCost: '60,411.00', share: '100' };
  const plan = ledgerPlan([...MONTHS, total]);
  delete plan.entities[0].source;
  const report = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': LEDGER_CONTRACT,
    'industry/fixture-plan.json': plan,
  }));
  assert.doesNotMatch(JSON.stringify(report.notes ?? []), /sums the rows beside it/u);
});

test('a hyphenated real name whose last word is the label is not an echo; a counter-headed one still is', async () => {
  const { echoesLabel } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  // 德语商号:`Bären-Apotheke` 里的 Apotheke 是词,不是生成器的尾巴。
  assert.equal(echoesLabel('Bären-Apotheke', 'Apotheke'), false);
  assert.equal(echoesLabel('Rosen-Apotheke', 'Apotheke'), false);
  // 生成器的形状头部带计数,照旧报。
  assert.equal(echoesLabel('Filiale 1 - Apotheke', 'Apotheke'), true);
  assert.equal(echoesLabel('出行团期3号·集合地点', '集合地点'), true);
  assert.equal(echoesLabel('基础套餐·对应证书等级', '对应证书等级'), true);
});

test('echoesLabel matches the label alone and label+digits, and nothing shorter', async () => {
  const { echoesLabel } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  assert.equal(echoesLabel('排序号', '排序号'), true);
  assert.equal(echoesLabel('排序号1', '排序号'), true);
  assert.equal(echoesLabel('排序号12', '排序号'), true);
  assert.equal(echoesLabel('排序号一', '排序号'), false, 'a real value can still start with the label');
  assert.equal(echoesLabel('第3排序号', '排序号'), false, 'the label has to lead, not just appear');
  assert.equal(echoesLabel('', '排序号'), false);
  assert.equal(echoesLabel(42, '排序号'), false, 'non-string values are not this check\'s job');
});

test('two fields sharing a value once is left alone; twice across records is not', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  // 创建人 and 负责人 landing on the same real person once, on one record, is an
  // ordinary business fact — the same two people, self-assigned. Nothing here says the
  // gate should refuse that.
  const contract = {
    app: {
      entities: [{
        name: 'Task',
        fields: [
          { name: 'title', type: 'text', label: '标题' },
          { name: 'creator', type: 'text', label: '创建人' },
          { name: 'owner', type: 'text', label: '负责人' },
        ],
      }],
      views: [{ id: 'task-list', entity: 'Task' }],
    },
  };
  const once = await appRoot({
    'industry/final-app-definition.json': contract,
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'Task',
        identityField: 'title',
        mode: 'initial-data',
        records: [
          { title: '场地布置确认', creator: '林晓雯', owner: '林晓雯' },
          { title: '菜单终稿签字', creator: '陈志强', owner: '黄美琪' },
          { title: '灯光彩排', creator: '赵子涵', owner: '周文博' },
        ],
      }],
    },
  });
  assert.equal((await fixtureIntegrityGate(once)).status, 'pass');

  const repeatedly = await appRoot({
    'industry/final-app-definition.json': contract,
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'Task',
        identityField: 'title',
        mode: 'initial-data',
        records: [
          { title: '场地布置确认', creator: '林晓雯', owner: '林晓雯' },
          { title: '菜单终稿签字', creator: '陈志强', owner: '陈志强' },
          { title: '灯光彩排', creator: '赵子涵', owner: '周文博' },
        ],
      }],
    },
  });
  const said = JSON.stringify((await fixtureIntegrityGate(repeatedly)).problems);
  assert.match(said, /one value copied into two fields/u);
  assert.match(said, /2 of 3 records/u);
});

test('the authorship gate refuses one renderer configured thirty times', async () => {
  const { pageAuthorshipGate } = await import(`${HERE}/../scripts/page-authorship.mjs`);
  const views = Object.fromEntries(
    ['menu-gallery', 'waitlist-desk', 'order-kanban', 'food-inventory', 'table-board', 'store-admin']
      .map(id => [
        `client/src/pages/views/${id}.tsx`,
        "import { OpsView } from '@/components/OpsView';\n"
        + `export default function View() {\n  return <OpsView viewId="${id}" entity="MenuItem" />;\n}\n`,
      ]),
  );
  const root = await appRoot({ 'industry/final-app-definition.json': CONTRACT, ...views });
  const result = await pageAuthorshipGate(root);
  assert.equal(result.status, 'fail');
  assert.match(JSON.stringify(result.problems), /one page wearing many names/u);
  assert.match(JSON.stringify(result.problems), /6 of 6 Views/u);
});

test('the authorship gate refuses records typed into the page, and leaves config alone', async () => {
  const { pageAuthorshipGate } = await import(`${HERE}/../scripts/page-authorship.mjs`);
  // Written when `useRecords('MenuItem')` came back empty and the browser pass was
  // waiting: four complete dishes, in the View.
  const faked = `import { ViewRoot, useRecords } from '@/business';
const fallbackDishes = [
  { id: 'dish-1', name: '桂花烟熏鱼', category: '冷前菜', description: 'a', price: 88, photo: '/dishes/a.jpg' },
  { id: 'dish-2', name: '蟹粉豆腐煲', category: '时令热菜', description: 'b', price: 128, photo: '/dishes/b.jpg' },
  { id: 'dish-3', name: '红酒慢炖牛颊', category: '主菜', description: 'c', price: 168, photo: '/dishes/c.jpg' },
];
export default function MenuGalleryView() {
  const { data: dishes = [] } = useRecords('MenuItem');
  const items = dishes.length > 0 ? dishes : fallbackDishes;
  return (<ViewRoot viewId="menu-gallery"><ul>{items.map(d => <li key={d.id}>{d.name}</li>)}</ul></ViewRoot>);
}
`;
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'client/src/pages/views/menu-gallery.tsx': faked,
  });
  const result = await pageAuthorshipGate(root);
  assert.equal(result.status, 'fail');
  assert.match(JSON.stringify(result.problems), /records typed into the page/u);

  // A form-field list is two keys per object and is not a data layer. A page that only
  // reads its records is what this gate is protecting.
  const honest = faked
    .replace(/const fallbackDishes = \[[\s\S]*?\];\n/u,
      "const formFields = [{ name: 'name', label: '菜品名称' }, { name: 'price', label: '价格' }, "
      + "{ name: 'category', label: '分类' }];\n")
    .replace('const items = dishes.length > 0 ? dishes : fallbackDishes;', 'const items = dishes;');
  const clean = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'client/src/pages/views/menu-gallery.tsx': honest,
  });
  assert.equal((await pageAuthorshipGate(clean)).status, 'pass');
});

test('a prompt that labels two products says so before anything is scaffolded', async () => {
  const { twoProducts } = await import(`${HERE}/../scripts/two-products.mjs`);
  // The delivered prompt. Four roots were scaffolded from it and two thrown away.
  const split = twoProducts(
    'toC：创建一个面向消费者的餐厅订座应用。应用名称：苔庭。\n'
    + 'toB：生成一套可运行的餐厅预约与门店运营 ToB 应用，并配套生成可发布的顾客订座前台。',
  );
  assert.ok(split);
  assert.ok(split.markers.includes('toC：') && split.markers.includes('toB：'));
  // What the split says about sharing has to be the mechanism, not a wish. The delivered
  // pair seeded the same records into both roots, which is what the old wording asked for,
  // and the toB console still confirmed none of the toC bookings. Both names below are
  // the template's, and the second is what keeps the sharing non-destructive.
  assert.match(split.shared, /APP_DATA_DIR/u);
  assert.match(split.shared, /--no-seed/u);
  // And which root seeds is not a coin toss: only the seeding plan produces rows, so
  // seeding from the consumer half opens the operations console on empty tables.
  assert.match(split.shared, /covers the shared entities/u);
  // And the reading `public-surface.mjs` deliberately protects: one product with an
  // authorized role is not two, however many audiences it mentions.
  assert.equal(twoProducts('做一个面向消费者的订座应用，管理员可以在后台查看订单'), null);
});

test('two preview roots share one database only when exactly one of them seeds', async () => {
  const { previewEnv } = await import(`${HERE}/../scripts/preview.mjs`);
  const shared = '/tmp/taiting-shared';
  const consumer = previewEnv({ port: 4190, dataDir: shared, seed: true, baseEnv: {} });
  const operations = previewEnv({ port: 4191, dataDir: shared, seed: false, baseEnv: {} });
  // One directory, so `database.ts` opens one `app.sqlite` for both.
  assert.equal(consumer.APP_DATA_DIR, shared);
  assert.equal(operations.APP_DATA_DIR, shared);
  assert.notEqual(consumer.PORT, operations.PORT);
  // And one seeder. `initialDataReconciliation` deletes every seeded, unedited row the
  // booting plan does not list, so the second root seeding is the second root retiring
  // the first's entities -- the failure this pair exists to make untypable.
  assert.equal(consumer.MANUS_INITIAL_DATA, undefined);
  assert.equal(operations.MANUS_INITIAL_DATA, '0');
  // The ordinary case is one product with its own database, and it stays untouched.
  const alone = previewEnv({ port: 4190, baseEnv: {} });
  assert.equal(alone.APP_DATA_DIR, undefined);
  assert.equal(alone.MANUS_INITIAL_DATA, undefined);
  assert.equal(alone.MANUS_PORT_MAY_SHIFT, '1');
});

test('a third identical fixtures failure says so instead of repeating itself', async () => {
  const { applyFixtures } = await import(`${HERE}/../scripts/fixtures.mjs`);
  const root = await appRoot({
    'industry/final-app-definition.json': CONTRACT,
    'industry/fixture-plan.json': { entities: [{ entity: 'MenuItem', mode: 'pending', records: [] }] },
    // Outside its declared options on every record, so `--apply` blocks the same way
    // each time -- which is the condition, not the defect being tested.
    'industry/planning-response.json': {
      fixtures: {
        entities: [{
          entity: 'MenuItem',
          identityField: 'name',
          mode: 'initial-data',
          records: [{ name: '桂花烟熏鱼', category: '不存在的分类' }],
        }],
        relationships: [],
      },
    },
  });
  let last = null;
  for (let attempt = 0; attempt < 3; attempt += 1) last = await applyFixtures(root);
  assert.equal(last.status, 'blocked');
  assert.equal(last.attempt, 3);
  assert.match(last.stuck, /for the 3rd time/u);
  assert.match(last.doNotRouteAround, /not an optional stage/u);
});

test('a gate that was passing and is not now is named as a regression', async () => {
  const { recordBaseline, regressions } = await import(`${HERE}/../scripts/gate-baseline.mjs`);
  const root = await appRoot({ '.manus/keep': '' });
  const green = [
    { gate: 'markers', status: 'pass' },
    { gate: 'projection', status: 'pass' },
    { gate: 'authorship', status: 'skip' },
    { gate: 'routes', status: 'warn' },
  ];
  assert.ok(await recordBaseline(root, green));
  assert.equal(await regressions(root, green), null, 'unchanged is not a regression');

  // What a design pass over authored files does when it does not know which attributes
  // browser QA locates surfaces by.
  const after = [
    { gate: 'markers', status: 'fail' },
    { gate: 'projection', status: 'pass' },
    { gate: 'authorship', status: 'skip' },
    { gate: 'routes', status: 'warn' },
  ];
  const broken = await regressions(root, after);
  assert.deepEqual(broken.gates, ['markers: pass → fail']);
  assert.match(broken.decide, /revert the pass/u);

  // A baseline is only taken from a clean run: one recorded mid-repair would bless the
  // failures as the state worth preserving.
  assert.equal(await recordBaseline(root, after), null);
  assert.deepEqual((await regressions(root, after)).gates, ['markers: pass → fail']);

  // With no baseline at all there is nothing to regress against.
  assert.equal(await regressions(await appRoot({ '.manus/keep': '' }), after), null);
});

test('a pack that asked for a sidebar and got the default top bar is told so', async () => {
  const { shellTopologyGate, navigationTopology } = await import(`${HERE}/../scripts/shell-topology.mjs`);

  // Read off the pack rather than asserted from memory: half the catalogue asks for a
  // sidebar and half asks for a header, and the check exists to tell them apart.
  assert.equal((await navigationTopology('tob/restaurant-management'))?.asksForSidebar, true);
  assert.equal((await navigationTopology('toc/toc-restaurant'))?.asksForSidebar, false);

  const contract = { audience: 'tob', sourceName: 'restaurant-management', app: { entities: [], views: [] } };
  // What `open-shell.mjs` writes, and what a delivered product kept: restyled, and
  // still a bar across the top.
  const topBar = await appRoot({
    'industry/final-app-definition.json': contract,
    'client/src/App.tsx': `export default function App() {
  return (<div><header className="bg-[#2b1d17] px-8 py-4"><ViewNav /><RoleSwitcher /></header><Router /></div>);
}`,
  });
  const warned = await shellTopologyGate(topBar);
  assert.equal(warned.status, 'warn');
  assert.match(warned.detail, /persistent task-oriented sidebar/u);

  // An author who built the sidebar is not asked about it.
  const sidebar = await appRoot({
    'industry/final-app-definition.json': contract,
    'client/src/App.tsx': `export default function App() {
  return (<div className="flex-row"><aside className="w-64"><ViewNav /></aside><Router /></div>);
}`,
  });
  assert.equal((await shellTopologyGate(sidebar)).status, 'pass');

  // And the consumer half, whose pack asks for a header, is never asked at all.
  const consumer = await appRoot({
    'industry/final-app-definition.json': { audience: 'toc', sourceName: 'toc-restaurant', app: {} },
    'client/src/App.tsx': '<header><ViewNav /></header>',
  });
  assert.equal((await shellTopologyGate(consumer)).status, 'skip');
});

test('a pack that asked for a top bar and got a rail is told so, not left to the direction default', async () => {
  const { shellTopologyGate, navigationTopology } = await import(`${HERE}/../scripts/shell-topology.mjs`);

  // The real incident: `toc/digital-memorial-portal` asks for a top bar in as many words,
  // the chosen direction ("dense") declares `rail` by construction (a property of the
  // direction's id, not of this pack), and the render-time shell measurement came back
  // `ambiguous` rather than a confident `topBar` — so the picture-wins escape hatch in
  // `design.mjs` never fired, `restore.whereNavigationLives` told the page author to build
  // the rail the pack had already ruled out, and the page author did.
  assert.equal((await navigationTopology('toc/digital-memorial-portal'))?.asksForTopBar, true);
  assert.equal((await navigationTopology('toc/digital-memorial-portal'))?.asksForSidebar, false);

  const contract = { audience: 'toc', sourceName: 'digital-memorial-portal', app: { entities: [], views: [] } };

  // What the page author built, following `restore` rather than the pack: a persistent
  // rail across the whole app, in the shape `HAS_SIDEBAR_SHAPE` already recognises.
  const rail = await appRoot({
    'industry/final-app-definition.json': contract,
    'client/src/App.tsx': `export default function App() {
  return (<div className="memorial-app"><aside className="memorial-rail"><ViewNav /></aside><Router /></div>);
}`,
  });
  const warned = await shellTopologyGate(rail);
  assert.equal(warned.status, 'warn');
  assert.match(warned.detail, /top bar/u);
  assert.match(warned.detail, /persistent sidebar/u);
  assert.match(warned.decide, /leftover default of a direction archetype/u);

  // An author who left forge's starting top bar alone — or built any other top bar — is
  // not asked about it.
  const topBar = await appRoot({
    'industry/final-app-definition.json': contract,
    'client/src/App.tsx': '<header><ViewNav /><RoleSwitcher /></header>',
  });
  assert.equal((await shellTopologyGate(topBar)).status, 'pass');
});

test('a churning loop produces a stalled verdict, which is what verify now reads first', async () => {
  const { repairPlan } = await import(`${HERE}/../scripts/repair.mjs`);
  const { writeFile: write, mkdir: make } = await import('node:fs/promises');
  const root = await appRoot({ 'industry/final-app-definition.json': { app: { views: [{ id: 'a' }] } } });
  await make(path.join(root, '.manus'), { recursive: true });

  // A measured run produced exactly this shape: two pairs of byte-identical verify
  // results across seven rounds, while all eleven of its browser passes returned
  // `{"status":"ok", ..., "browserQa":{"status":"failed"}}` and none ever passed.
  const failing = {
    desktop: {
      routeStateFailures: ['state-transition:a:missing-control'],
      formProjectionFailures: [],
      inertActionFailures: [],
    },
  };
  let verdict = null;
  for (const at of ['1', '2', '3', '4']) {
    // A new observation each round: edits were made, the pass reran, nothing moved.
    await write(path.join(root, '.manus/browser-observation.json'), JSON.stringify({ ...failing, at }));
    verdict = await repairPlan(root);
  }
  assert.ok(['stalled', 'not-converging'].includes(verdict.status), `verdict was ${verdict.status}`);
  assert.match(verdict.stop, /rounds/u);
  // `verify` reads this before starting the preview, so obeying it costs nothing.
  // Each further pass was ~54 seconds and ~1.5k tokens restating the previous one.
});

test('a gate saying the same thing again collapses to one line, and a failure never does', async () => {
  const { compactAgainst, recordRun, lastRun } = await import(`${HERE}/../scripts/gate-baseline.mjs`);
  const root = await appRoot({ '.manus/keep': '' });

  // `mutation-readiness: warn` was 2,358 characters naming the same three pending
  // entities, and a measured run read it in 18 of its 19 verify results.
  const results = [
    { gate: 'mutation-readiness', status: 'warn', detail: 'x'.repeat(2000) },
    { gate: 'projection', status: 'fail', detail: 'y'.repeat(2000) },
    { gate: 'build', status: 'pass' },
  ];
  assert.deepEqual(compactAgainst(null, results).collapsed, [], 'nothing to compare on the first run');
  await recordRun(root, results);

  const { results: second, collapsed } = compactAgainst(await lastRun(root), results);
  assert.deepEqual(collapsed, ['mutation-readiness', 'build']);
  assert.deepEqual(second[0], { gate: 'mutation-readiness', status: 'warn', unchanged: true });
  // A failure is what the next edit is aimed at. A run that lost the earlier copy
  // cannot act on `see above`, so it prints in full however often it repeats.
  assert.equal(second[1].detail.length, 2000);

  // And a gate whose message moved is not collapsed, however small the move.
  const moved = [{ ...results[0], detail: 'x'.repeat(1999) }, results[1], results[2]];
  assert.deepEqual(compactAgainst(await lastRun(root), moved).collapsed, ['build']);
});

// The other road to a column of dashes, and the one no gate was watching.
//
// `column the provider never fills` knows the *type*-driven half: `sensitive`, `email`,
// `phone`, the fields `buildPlannedFixtures` strips on the way in. A generated record can
// also simply arrive without a field -- `valueForField` returns `undefined` for any
// non-required field whose label matches no vocabulary pattern, deliberately, because
// absence is honest and `${identity}·${label}` is the column heading printed inside the
// column. Both halves reach the reader as the same thing: a heading and a dash on every
// row. Reproduced on a generated 物流仓储 console before this check existed -- 城市 and
// 仓库经理, three seeded warehouses, six dashes, `fixtures` reported `pass`.
const COLUMN_CONTRACT = {
  app: {
    entities: [{
      name: 'Warehouse',
      fields: [
        { name: 'name', label: '仓库名称', type: 'text' },
        { name: 'code', label: '仓库编码', type: 'text' },
        { name: 'city', label: '城市', type: 'text' },
        { name: 'manager', label: '仓库经理', type: 'user' },
      ],
    }],
    views: [{ id: 'warehouse-management', entity: 'Warehouse', columns: ['name', 'code', 'city', 'manager'] }],
  },
};

const warehouseRecords = records => ({
  'industry/final-app-definition.json': COLUMN_CONTRACT,
  'industry/fixture-plan.json': {
    entities: [{ entity: 'Warehouse', identityField: 'name', mode: 'initial-data', records }],
  },
});

// 产品决定 2026-09-01：「列上去，内容为空就为空」。这条从 fail 降为 report —— 空列是
// 「还没人写」的诚实画法，不是加载失败，而这两种读法只有看页面的人分得清。列本身留下,
// dajgo-nocode 的 `narrowEmptyColumns` 在同一轮里停止了把它收走。
test('a declared column no seeded record fills is reported, and the column stays', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot(warehouseRecords([
    { name: '中心仓', code: 'WH-0001' },
    { name: '南区仓', code: 'WH-0002' },
    { name: '北区仓', code: 'WH-0003' },
  ]));
  const result = await fixtureIntegrityGate(root);
  assert.equal(result.status, 'warn', '报告,不是失败');
  assert.deepEqual(result.problems, undefined, '没有别的缺陷时不留 problems 键');
  const reported = (result.notes ?? []).filter(note => note.what === 'column no record fills');
  // Both dead columns, and only those: `name` and `code` are filled on every row.
  assert.deepEqual(reported.map(note => note.detail.split('`')[1]).sort(), ['city', 'manager']);
  assert.match(reported[0].detail, /warehouse-management/u);
  // 说的是列留着,不是列该拿走 —— 两侧必须同一句话。
  assert.match(reported[0].detail, /the column stays/u);
});

// The check asks whether the column holds anything at all, not whether it holds
// everything. A record with one fact missing is a record; a column with no facts is a
// promise the surface cannot keep, and only the second is this gate's business.
test('one filled row is enough to keep a column off the report', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot(warehouseRecords([
    { name: '中心仓', code: 'WH-0001', city: '杭州', manager: '陈伟' },
    { name: '南区仓', code: 'WH-0002' },
    { name: '北区仓', code: 'WH-0003' },
  ]));
  const result = await fixtureIntegrityGate(root);
  assert.deepEqual((result.notes ?? []).filter(note => note.what === 'column no record fills'), []);
});

// An empty string and an empty array are what the renderer draws as `—`, so they are
// what this counts as unfilled. `formatFieldValue`'s own `emptyValue` decides this, not
// a separate opinion about emptiness held here.
test('a column of empty strings counts as a column no record fills', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot(warehouseRecords([
    { name: '中心仓', code: 'WH-0001', city: '  ', manager: [] },
    { name: '南区仓', code: 'WH-0002', city: '', manager: [] },
  ]));
  const result = await fixtureIntegrityGate(root);
  const reported = (result.notes ?? []).filter(note => note.what === 'column no record fills');
  assert.deepEqual(reported.map(note => note.detail.split('`')[1]).sort(), ['city', 'manager']);
});

// A stripped column is already reported, with the repair that fits it -- authoring a
// value cannot help when the provider throws it away. Reporting it twice under two names
// would send the reader to `fixtures --review` for a value that can never land.
test('a provider-stripped column is reported once, by the check that knows why', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot({
    'industry/final-app-definition.json': {
      app: {
        entities: [{
          name: 'Lead',
          fields: [
            { name: 'name', label: '姓名', type: 'text' },
            { name: 'phone', label: '联系电话', type: 'phone' },
          ],
        }],
        views: [{ id: 'lead-list', entity: 'Lead', columns: ['name', 'phone'] }],
      },
    },
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'Lead',
        identityField: 'name',
        mode: 'initial-data',
        records: [{ name: '陈伟' }, { name: '李娜' }],
      }],
    },
  });
  const result = await fixtureIntegrityGate(root);
  const about = (result.problems ?? []).filter(problem => problem.detail.includes('`phone`'));
  assert.deepEqual(about.map(problem => problem.what), ['column the provider never fills']);
});

// 表单不是表格。这道门自己的句子写着「it renders a heading with an empty cell on every row」——
// 那是对一张表说的话，而表单没有行：一个种子填不出来的列，正是这张表单存在的理由。实测一台
// 产品管理台账，`product-form` 声明了请求逐字列出的十一个字段，其中 产品描述 / Hepsiburada /
// Trendyol 是词表造不出来的自由文本，于是三条 note 被记在这张表单上，`judge --business` 把
// 它们合成一个 major —— 说的却是三个空着等人填的输入框。
test('a create form is not a table, so its unfilled columns are not a defect', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const formContract = {
    app: {
      ...COLUMN_CONTRACT.app,
      views: [
        { id: 'warehouse-form', type: 'EntityForm', entity: 'Warehouse', columns: ['name', 'code', 'city', 'manager'] },
      ],
    },
  };
  const root = await appRoot({
    'industry/final-app-definition.json': formContract,
    'industry/fixture-plan.json': {
      entities: [{
        entity: 'Warehouse', identityField: 'name', mode: 'initial-data',
        records: [{ name: '中心仓', code: 'WH-0001' }, { name: '南区仓', code: 'WH-0002' }],
      }],
    },
  });
  const result = await fixtureIntegrityGate(root);
  assert.deepEqual(
    (result.notes ?? []).filter(note => note.what === 'column no record fills'), [],
    'an empty control on a create form was reported as an empty table column',
  );
});

// …而同一份契约换成列表面时照旧报告，所以这条豁免收窄的是表面种类，不是这道门本身。
test('the same columns on a list surface are still reported', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const root = await appRoot(warehouseRecords([
    { name: '中心仓', code: 'WH-0001' }, { name: '南区仓', code: 'WH-0002' },
  ]));
  const result = await fixtureIntegrityGate(root);
  assert.deepEqual(
    (result.notes ?? []).filter(note => note.what === 'column no record fills')
      .map(note => note.detail.split('`')[1]).sort(),
    ['city', 'manager'],
  );
});

test('a before/after column pair reading the same value is "no change", not one value copied twice', async () => {
  const { comparisonPair } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  for (const [a, b] of [['previousStatus', 'newStatus'], ['旧状态', '新状态'], ['from', 'to'], ['statusBefore', 'statusAfter'], ['oldValue', 'newValue'], ['originalPrice', 'currentPrice']]) {
    assert.equal(comparisonPair(a, b), true, `${a}/${b}`);
    assert.equal(comparisonPair(b, a), true, `${b}/${a}`);
  }
  // 两个碰巧同值的普通列照旧是复制:标题抄了类别、单价抄了价格。
  for (const [a, b] of [['kind', 'title'], ['status', 'submissionState'], ['price', 'unitPrice'], ['name', 'newName'], ['summary', 'summary']]) {
    assert.equal(comparisonPair(a, b), false, `${a}/${b}`);
  }
});

test('a blank signature pad is not a missing photograph', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  // 签名 is typed image so the form draws a pad; nobody seeds a handwritten mark, and the
  // gate used to demand one on every row of a user directory.
  const root = await appRoot({
    'industry/final-app-definition.json': {
      app: {
        entities: [{
          name: 'Benutzer', label: '用户', primaryField: 'name',
          fields: [
            { name: 'name', label: '姓名', type: 'text' },
            { name: 'signature', label: '签名', type: 'image' },
          ],
        }],
        views: [],
      },
    },
    'industry/fixture-plan.json': {
      schemaVersion: 1,
      entities: [{
        entity: 'Benutzer', identityField: 'name', mode: 'initial-data',
        records: [{ name: '何思远' }, { name: '马若彤' }],
      }],
    },
  });
  const result = await fixtureIntegrityGate(root);
  assert.doesNotMatch(JSON.stringify(result.problems ?? []), /media field with no value/u);
});

// A relation holds the target's identity; a text key on the same row holding that identity
// is the foreign key written out, not one fact copied twice. Text-text pairs still fail.
test('a relation column matching a text key on the same row is not a copied value', async () => {
  const { fixtureIntegrityGate } = await import(`${HERE}/../scripts/fixture-integrity.mjs`);
  const contract = { app: { entities: [{
    name: 'ReconciliationResult',
    fields: [
      { name: 'resultNo', type: 'text', label: '结果编号' },
      { name: 'policeNo', type: 'text', label: '保单号' },
      { name: 'police', type: 'relation', relationEntity: 'Police', label: '内部保单' },
      { name: 'memo', type: 'text', label: '备注' },
    ],
  }], views: [{ id: 'results', entity: 'ReconciliationResult' }] } };
  const records = [
    { resultNo: 'MUT-0001', policeNo: 'AXA-2026-100231', police: 'AXA-2026-100231', memo: '按保单号匹配一致' },
    { resultNo: 'MUT-0002', policeNo: 'AXA-2026-100248', police: 'AXA-2026-100248', memo: '保费不一致待复核' },
    { resultNo: 'MUT-0003', policeNo: 'AXA-2026-100265', police: 'AXA-2026-100265', memo: '佣金不一致待复核' },
  ];
  const plan = rows => ({ entities: [{ entity: 'ReconciliationResult', identityField: 'resultNo', mode: 'initial-data', records: rows }] });
  const keyed = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': contract, 'industry/fixture-plan.json': plan(records),
  }));
  assert.doesNotMatch(JSON.stringify(keyed.problems ?? []), /one value copied into two fields/u,
    'a relation beside the text key it spells out is the foreign key, not a copy');
  const copied = await fixtureIntegrityGate(await appRoot({
    'industry/final-app-definition.json': contract,
    'industry/fixture-plan.json': plan(records.map(row => ({ ...row, memo: row.policeNo }))),
  }));
  assert.match(JSON.stringify(copied.problems ?? []), /one value copied into two fields/u,
    'two text columns holding one string are still reported');
});


// 读时算出来的图片列（valueTemplate：二维码）从不播种，空不是缺照片。
test('a valueTemplate image column is not a media slot the seed has to fill', async () => {
  const { mediaFieldsOf } = await import('../scripts/fixture-integrity.mjs');
  const media = mediaFieldsOf({ app: { views: [], entities: [{ name: 'Session', fields: [
    { name: 'qrCode', type: 'image', valueTemplate: 'https://api.qrserver.com/v1/create-qr-code/?data={{ $record.code }}' },
    { name: 'photo', type: 'image' },
  ] }] } });
  assert.deepEqual([...(media.get('Session') ?? [])], ['photo']);
});
