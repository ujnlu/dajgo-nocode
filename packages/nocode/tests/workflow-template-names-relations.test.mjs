// 工作流文本模板里的关系值要印名字,不是 id。
//
// 实测一份招标平台:`record_created PdfReport → create_record Notification`,正文写
// `招标机会「{{ $record.tender }}」的 PDF 报告已生成`,而 `tender` 列存的是表单写进去的行 id,
// 于是每一条应用内通知都印着「招标机会「initial-tender-1」」—— 旁边的标题却是名字,因为种子
// 把名字存进了同一列。`readableWorkflowValue` 早就修过**纯**的那一种(一个值就是 `$record.<关系>`,
// 抄进文本列),带着字的模板从来没走到它。
//
// 修法是 `displaySource`:把源记录的每个关系列换成目标行的 primaryField,再喂给模板;关系目标列
// 仍拿原始 source(链接就是 id)。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const source = await readFile(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/repository.ts'), 'utf8');

function displaySourceHarness(entities, rows) {
  const fn = source.match(/^function displaySource\([\s\S]*?^\}/mu)?.[0];
  assert.ok(fn, '缺少 displaySource');
  return runInNewContext(`${stripTypeScriptTypes(fn)}\ndisplaySource`, {
    domainPlan: { entities },
    read: (entity, id) => rows[`${entity}:${id}`],
  });
}

const ENTITIES = [
  { name: 'PdfReport', primaryField: 'reportNo', fields: [{ name: 'reportNo' }, { name: 'tender', relation: 'Tender' }, { name: 'client', relation: 'Client' }, { name: 'fileName' }] },
  { name: 'Tender', primaryField: 'title', fields: [{ name: 'title' }] },
  { name: 'Client', primaryField: 'companyName', fields: [{ name: 'companyName' }] },
];
const ROWS = { 'Tender:initial-tender-1': { id: 'initial-tender-1', title: 'Pavimentação asfáltica — Lote 2' }, 'Client:initial-client-1': { id: 'initial-client-1', companyName: 'Construtora Horizonte' } };

test('关系列按目标行的 primaryField 印出来,别的列原样', () => {
  const displaySource = displaySourceHarness(ENTITIES, ROWS);
  const shown = displaySource('PdfReport', { reportNo: 'RPT-0013', tender: 'initial-tender-1', client: 'initial-client-1', fileName: 'x.pdf' });
  assert.equal(shown.tender, 'Pavimentação asfáltica — Lote 2');
  assert.equal(shown.client, 'Construtora Horizonte');
  assert.equal(shown.reportNo, 'RPT-0013');
  assert.equal(shown.fileName, 'x.pdf');
});

test('已经是名字的值(种子写法)、空值、查不到的 id 都原样保留;没有实体名就不动', () => {
  const displaySource = displaySourceHarness(ENTITIES, ROWS);
  const shown = displaySource('PdfReport', { tender: 'Pavimentação asfáltica — Lote 2', client: '', fileName: null });
  assert.equal(shown.tender, 'Pavimentação asfáltica — Lote 2', '种子把名字存进关系列时,read 查不到,保留原值');
  assert.equal(shown.client, '');
  assert.equal(shown.fileName, null);
  const untouched = { tender: 'initial-tender-1' };
  assert.equal(displaySource(undefined, untouched), untouched, '来源实体不明时返回同一个对象');
});

test('create_record 的文本列拿 displaySource,关系列拿原始 source;notify 的标题正文也走 displaySource', () => {
  const writer = source.slice(source.indexOf('function createFromWorkflow('), source.indexOf('function createWorkflowRecords('));
  assert.match(writer, /const linksElsewhere = typeof destination\?\.relation === 'string';/u);
  assert.match(writer, /workflowValue\(value, actor, linksElsewhere \? source : displaySource\(sourceEntityName, source\)\)/u,
    '关系目标列保留 id(链接就是 id),其余列读名字');
  const notify = source.slice(source.indexOf('function executeNotifyStep('), source.indexOf('function runCreatedRecordWorkflows('));
  assert.match(notify, /title: fillTemplate\(String\(step\.title \?\? actionId\), displaySource\(sourceEntity, stepRecord\)\)/u);
  assert.match(notify, /body: fillTemplate\(String\(step\.body \?\? ''\), displaySource\(sourceEntity, stepRecord\)\)/u);
});
