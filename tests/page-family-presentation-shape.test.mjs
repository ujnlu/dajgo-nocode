import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isPageFamilyPresentationModule,
  pageFamilyPresentationDefects,
} from '../packages/shared/scripts/page-family-plan.mjs';

// The module identifies the family and nothing else: how its pages look is written in
// `surfaces` and in the family's chrome file, so there is no bounded recipe left to
// validate. What still has to hold is that the generated identity keys survive the
// edit — their type lives in a file no batch can write, so a dropped key used to
// surface as a TS2322 in views/families/index.ts two stages later.

function generatedModule(extra = {}) {
  return `/* family:contract-audit-1 */
export const pageFamily = ${JSON.stringify({
    id: 'contract-audit-1',
    name: '今晚菜单',
    pageJob: '循着开席时刻，浏览苔庭今晚的风味与菜品',
    topology: '以用餐时刻为线索，串联冷菜、热菜与餐末甜点',
    responsiveTransformation: '桌面呈现舒展的品味路径，移动端按开席顺序纵向阅读',
    industrySignature: '苔庭 · 今晚风味',
    viewIds: ['menu-tonight'],
    semanticVariants: [{ id: 'menu-tonight', primaryAction: '查看完整菜单' }],
    surfaces: { 'menu-tonight': {} },
    ...extra,
  }, null, 2)} as const;
`;
}

test('the generated module passes untouched', () => {
  assert.deepEqual(pageFamilyPresentationDefects(generatedModule()), []);
});

test('a family that wrote its surfaces passes', () => {
  const refined = generatedModule({
    surfaces: {
      'menu-tonight': {
        appearance: { variant: 'focused', width: 'wide', density: 'spacious' },
        labels: { title: '苔庭 · 今晚' },
        region: { className: 'mx-auto w-full max-w-6xl px-6 py-20' },
      },
    },
  });

  assert.deepEqual(pageFamilyPresentationDefects(refined), []);
});

test('a dropped contract key is named where the edit happened', () => {
  const source = generatedModule().replace(/\s*"topology": "[^"]*",\n/u, '\n');

  assert.deepEqual(pageFamilyPresentationDefects(source), ['pageFamily.topology is missing']);
});

test('a module the author rewrote in TypeScript still gets key presence checked', () => {
  const source = `export const pageFamily = {
  id: 'contract-audit-1',
  name: '今晚菜单',
  pageJob: 'x', responsiveTransformation: 'z', industrySignature: 's',
  viewIds: ['menu-tonight'] as const,
} as const;`;

  assert.deepEqual(pageFamilyPresentationDefects(source), ['pageFamily.topology is missing']);
});

// Nothing about how the page looks is judged here any more.
test('presentation is no longer a shape this gate knows', () => {
  const source = generatedModule({ presentation: undefined });

  assert.deepEqual(pageFamilyPresentationDefects(source), []);
});

test('chrome and other product files are not judged by this contract', () => {
  const chrome = 'export default function Chrome() { return <div hidden />; }';

  assert.equal(isPageFamilyPresentationModule(chrome), false);
  assert.deepEqual(pageFamilyPresentationDefects(chrome), []);
});
