// A payload built by scraping an existing product's screens rather than authoring one
// carries whatever text sat in a form field on those screens straight through as if it
// were the field's name. Reported live: a 38-entity payload for a hotel banquet system,
// each field's `定义` a circular "员工与业务角色的业务字段：请选择月份" restating the
// name back at itself, included fields named `一`/`二`/`三`/`四`/`五`/`六`/`日` (a
// settings table's day-of-week columns), a bare `操作` (an actions column), `圆点`/
// `方点` (bullet-style options) and, reaching a live column header exactly as scraped,
// `请选择月份` atop a column of months and `请输入企业ID` atop a column of ids. Nothing
// about the payload's shape is malformed -- every field has a `name`, a `label`, a
// `type` -- so nothing upstream of this catches it, and `forge verify`'s own gates
// check structure (markers, contract compliance, reachability), never whether a label
// reads as an instruction rather than a noun. This is the narrow slice of that problem
// with a reliable, low-false-positive signal: a field's own display label opening with
// an imperative asking the reader to do something.

import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';

const root = () => mkdtemp(path.join(tmpdir(), 'forge-derive-placeholder-'));

// The locale is a parameter because the brief has to agree with the request the test
// hands `deriveDomain`. It did not: the English case below passes an English prompt and
// English labels, and this wrote a `zh-CN` brief for it — a shape `resolveGenerationLocale`
// cannot produce, since an English request resolves `en-US`. `localeMismatch` refuses that
// disagreement now (it is the delivered-Brazilian-portal gate), and it was refusing this
// fixture for being inconsistent rather than the payload for being wrong.
async function withBrief(appRoot, locale = 'zh-CN') {
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({
      domain: {
        generationLocale: {
          locale,
          currency: locale === 'zh-CN' ? 'CNY' : 'USD',
          languageSource: 'script',
        },
      },
    }),
  );
}

test('a field labelled with a form placeholder is flagged, not shipped as a column header', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  const payload = {
    name: '宴策通',
    entities: [
      {
        name: 'StaffPerformance',
        label: '员工业绩',
        fields: [
          { name: 'month', label: '请选择月份', type: 'text' },
          { name: 'agentId', label: '请输入企业ID', type: 'text' },
          { name: 'staffName', label: '店员名称', type: 'text' },
        ],
      },
    ],
  };

  const result = await deriveDomain(appRoot, payload, { prompt: '做一个酒店宴会销售业绩系统' });

  assert.ok(result.WARNING_PLACEHOLDER_FIELD_LABELS, 'the scraped placeholders should be surfaced');
  const flagged = result.WARNING_PLACEHOLDER_FIELD_LABELS.fields;
  assert.equal(flagged.length, 2);
  assert.ok(flagged.some(entry => entry.field === 'month' && entry.label === '请选择月份'));
  assert.ok(flagged.some(entry => entry.field === 'agentId' && entry.label === '请输入企业ID'));
  // The real field, not a false positive on every short or plain label in the same entity.
  assert.ok(!flagged.some(entry => entry.field === 'staffName'));
});

test('an English "please select" placeholder is caught the same way', async () => {
  const appRoot = await root();
  await withBrief(appRoot, 'en-US');
  const payload = {
    name: 'Ops Console',
    entities: [
      {
        name: 'Shift',
        label: 'Shift',
        fields: [
          { name: 'region', label: 'Please select a region', type: 'text' },
          { name: 'notes', label: 'Notes', type: 'text' },
        ],
      },
    ],
  };

  const result = await deriveDomain(appRoot, payload, { prompt: 'build a shift scheduling console' });

  assert.ok(result.WARNING_PLACEHOLDER_FIELD_LABELS);
  assert.equal(result.WARNING_PLACEHOLDER_FIELD_LABELS.fields.length, 1);
  assert.equal(result.WARNING_PLACEHOLDER_FIELD_LABELS.fields[0].field, 'region');
});

test('ordinary short labels, including single characters, are not flagged', async () => {
  const appRoot = await root();
  await withBrief(appRoot);
  // The other half of the real incident: `一`..`日` as day-of-week columns and a bare
  // `操作` for an actions column are genuinely bad field names, but they do not open
  // with an instruction -- catching them needs a person's judgement, not this pattern,
  // and this check must not claim it caught something it did not.
  const payload = {
    name: 'Schedule',
    entities: [
      {
        name: 'WeeklyToggle',
        label: '周设置',
        fields: [
          { name: 'mon', label: '一', type: 'boolean' },
          { name: 'actions', label: '操作', type: 'text' },
          { name: 'select', label: '选择', type: 'text' },
        ],
      },
    ],
  };

  const result = await deriveDomain(appRoot, payload, { prompt: '做一个排班设置页面' });
  assert.equal(result.WARNING_PLACEHOLDER_FIELD_LABELS, undefined);
});
