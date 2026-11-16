import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { compileFontLinks, compileThemeCss } from '../packages/shared/scripts/compile-theme.mjs';
import {
  applyVisualDirectives,
  extractVisualDirectives,
  hasVisualDirectives,
  parseProposeVisualArgs,
  proposeVisualDelta,
} from '../packages/shared/scripts/visual-directives.mjs';

const recommendation = {
  visualSystem: {
    colorTokens: [
      { token: 'canvas', value: '#f5f3ee' },
      { token: 'surface', value: '#ffffff' },
      { token: 'text', value: '#1f2a24' },
      { token: 'accent', value: '#0f766e' },
      { token: 'border', value: '#d8d3c8' },
    ],
    typography: [
      { role: 'display', family: '"IBM Plex Sans", "Segoe UI", sans-serif' },
      { role: 'body', family: 'sans' },
      { role: 'utility', family: 'mono' },
    ],
    density: 'compact',
    radius: 'small',
  },
};

test('extracts explicit style directives in Chinese and English', () => {
  assert.equal(extractVisualDirectives('主色调用深蓝，整体走杂志感排版').accent, '#1e3a8a');
  assert.equal(extractVisualDirectives('品牌色是 #0ea5e9，暗色模式').accent, '#0ea5e9');
  assert.equal(extractVisualDirectives('use a teal accent color for the dashboard').accent, '#0d9488');
  assert.equal(extractVisualDirectives('做一个深色主题的运维后台').dark, true);
  assert.equal(extractVisualDirectives('信息密度高一些，直角硬朗风格').density, 'compact');
  assert.equal(extractVisualDirectives('信息密度高一些，直角硬朗风格').radius, 'sharp');
  assert.equal(extractVisualDirectives('圆润亲和风的儿童教育站').radius, 'soft');
  assert.equal(extractVisualDirectives('标题用衬线体，人文感').displaySerif, true);
});

test('business names containing color words do not restyle the app', () => {
  const directives = extractVisualDirectives('蓝天旅行社的预约管理系统，需要客户管理和订单模块');
  assert.equal(directives.accent, undefined);
  assert.equal(hasVisualDirectives(directives), false);
  assert.equal(extractVisualDirectives('a sans-serif dashboard for Red River Logistics').displaySerif, undefined);
});

test('directives override the pack recommendation field by field', () => {
  const directives = extractVisualDirectives('主色调用深蓝，标题用衬线体，留白多一点');
  const { recommendation: merged, applied } = applyVisualDirectives(recommendation, directives);
  assert.deepEqual(applied.sort(), ['accent', 'density', 'display-serif']);
  const accent = merged.visualSystem.colorTokens.find(item => item.token === 'accent');
  assert.equal(accent.value, '#1e3a8a');
  assert.equal(merged.visualSystem.density, 'spacious');
  assert.match(merged.visualSystem.typography[0].family, /Source Serif 4/u);
  assert.equal(recommendation.visualSystem.density, 'compact', 'input recommendation must not be mutated');
});

test('dark directive transforms the full palette before compilation', () => {
  const { recommendation: merged, applied } = applyVisualDirectives(
    recommendation,
    extractVisualDirectives('做一个暗色风格的监控台'),
  );
  assert.deepEqual(applied, ['dark']);
  const canvas = merged.visualSystem.colorTokens.find(item => item.token === 'canvas');
  assert.notEqual(canvas.value, '#f5f3ee');
  const css = compileThemeCss(merged);
  assert.match(css, new RegExp(`--business-color-canvas: ${canvas.value};`, 'u'));
});

test('merged recommendation flows through theme compilation and font links', () => {
  const { recommendation: merged } = applyVisualDirectives(
    recommendation,
    extractVisualDirectives('品牌色 #7c3aed，标题用衬线体'),
  );
  const css = compileThemeCss(merged);
  assert.match(css, /--business-color-accent: #7c3aed;/u);
  assert.match(css, /--chart-1: #7c3aed;/u);
  const links = compileFontLinks(merged);
  assert.match(links[2], /family=Source\+Serif\+4:wght@/u);
  assert.match(links[2], /family=Noto\+Serif\+SC:wght@/u);
});

test('no directives means the recommendation passes through untouched', () => {
  const { recommendation: merged, applied } = applyVisualDirectives(
    recommendation,
    extractVisualDirectives('图书馆座位预约系统，含管理员和读者两种角色'),
  );
  assert.equal(applied.length, 0);
  assert.equal(merged, recommendation);
});

test('parseProposeVisualArgs parses bounded flags and rejects unknown ones', () => {
  const parsed = parseProposeVisualArgs([
    '--reason', 'palette clashes with requested mood', '--accent', '#7C3AED', '--dark',
  ]);
  assert.equal(parsed.reason, 'palette clashes with requested mood');
  assert.deepEqual(parsed.delta, { accent: '#7c3aed', dark: true });
  assert.throws(() => parseProposeVisualArgs(['--css', 'body{}']), /Unknown propose-visual flag/u);
});

async function scaffoldFakeApp({ userApplied = [] } = {}) {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'dajgo-propose-'));
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await mkdir(path.join(appRoot, 'client/src'), { recursive: true });
  await writeFile(
    path.join(appRoot, 'industry/visual-directives.json'),
    `${JSON.stringify({
      schemaVersion: 2,
      effectiveRecommendation: recommendation,
      decisions: userApplied.length > 0
        ? [{ provenance: 'user', source: 'user-prompt', applied: userApplied, evidence: {} }]
        : [],
    })}\n`,
  );
  await writeFile(path.join(appRoot, 'client/src/business-theme.css'), 'placeholder');
  await writeFile(
    path.join(appRoot, 'client/index.html'),
    '<html><head>\n    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap" rel="stylesheet" />\n  </head><body></body></html>',
  );
  return appRoot;
}

test('propose-visual applies an allowed delta, recompiles, and records the decision', async () => {
  const appRoot = await scaffoldFakeApp();
  try {
    const result = await proposeVisualDelta({
      appRoot,
      delta: { radius: 'soft', displaySerif: true },
      reason: 'the booking prompt asks for a warm editorial feel the pack radius fights',
    });
    assert.equal(result.status, 'applied');
    assert.deepEqual(result.applied.sort(), ['display-serif', 'radius']);
    const css = await readFile(path.join(appRoot, 'client/src/business-theme.css'), 'utf8');
    assert.match(css, /--business-radius-control: 0\.75rem;/u);
    const html = await readFile(path.join(appRoot, 'client/index.html'), 'utf8');
    assert.match(html, /Source\+Serif\+4/u);
    const record = JSON.parse(await readFile(path.join(appRoot, 'industry/visual-directives.json'), 'utf8'));
    assert.equal(record.decisions.at(-1).provenance, 'ai');
    assert.match(record.decisions.at(-1).reason, /editorial/u);
    assert.equal(record.effectiveRecommendation.visualSystem.radius, 'soft');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('propose-visual cannot override a user-locked field', async () => {
  const appRoot = await scaffoldFakeApp({ userApplied: ['accent'] });
  try {
    const rejectedOnly = await proposeVisualDelta({
      appRoot,
      delta: { accent: '#dc2626' },
      reason: 'accent feels off against the hero imagery',
    });
    assert.equal(rejectedOnly.status, 'rejected');
    assert.equal(rejectedOnly.rejected[0].field, 'accent');
    const partial = await proposeVisualDelta({
      appRoot,
      delta: { accent: '#dc2626', density: 'airy' },
      reason: 'accent feels off; density should breathe more for the gallery',
    });
    assert.equal(partial.status, 'partial');
    assert.deepEqual(partial.applied, ['density']);
    const css = await readFile(path.join(appRoot, 'client/src/business-theme.css'), 'utf8');
    assert.match(css, /--business-color-accent: #0f766e;/u, 'user accent must survive');
    assert.match(css, /--business-space-region: 2\.5rem;/u, 'airy density must apply');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('font injection into a legacy instructional comment block cannot nest comments', async () => {
  const appRoot = await scaffoldFakeApp();
  try {
    await writeFile(
      path.join(appRoot, 'client/index.html'),
      [
        '<html><head>',
        '    <title>t</title>',
        '    <!-- THIS IS THE START OF A COMMENT BLOCK, BLOCK TO BE DELETED: Google Fonts here, example:',
        '    <link rel="preconnect" href="https://fonts.googleapis.com" />',
        '    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap" rel="stylesheet" />',
        '    THIS IS THE END OF A COMMENT BLOCK, BLOCK TO BE DELETED -->',
        '  </head><body></body></html>',
        '',
      ].join('\n'),
    );
    const result = await proposeVisualDelta({
      appRoot,
      delta: { displaySerif: true },
      reason: 'serif display fits the memorial tone requested by the brief',
    });
    assert.equal(result.status, 'applied');
    const html = await readFile(path.join(appRoot, 'client/index.html'), 'utf8');
    assert.doesNotMatch(html, /THIS IS THE START OF A COMMENT BLOCK/u, 'legacy block must be stripped');
    assert.match(html, /data-business-fonts/u, 'marker block must be injected');
    const outsideComments = html.replaceAll(/<!--[\s\S]*?-->/gu, '');
    assert.doesNotMatch(outsideComments, /<!--|-->/u, 'no unbalanced or nested comment markers');
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});

test('propose-visual blocks a missing reason and an invalid delta', async () => {
  const appRoot = await scaffoldFakeApp();
  try {
    const noReason = await proposeVisualDelta({ appRoot, delta: { dark: true }, reason: ' ' });
    assert.equal(noReason.status, 'blocked');
    const badAccent = await proposeVisualDelta({
      appRoot,
      delta: { accent: 'blueish' },
      reason: 'a long enough reason for the gate',
    });
    assert.equal(badAccent.status, 'blocked');
    assert.match(badAccent.problems[0], /#rrggbb/u);
  } finally {
    await rm(appRoot, { force: true, recursive: true });
  }
});
