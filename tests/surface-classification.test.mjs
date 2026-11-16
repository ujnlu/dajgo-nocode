import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { diagnoseRequirementCoverage } from '../packages/shared/scripts/requirement-coverage.mjs';
import { createSelectionDraft } from '../packages/shared/scripts/selection-draft.mjs';

// Surface classification (SOURCES.md): a PRD leaf that names its own page is a
// surface leaf. Constraint keywords — copy, sign-in, deployment — describe such
// a leaf; they do not replace it. The two kinds exempt from REQUIREMENT_VIEW_GAP
// lose the page in silence, so a prompt that maps no view at all is a gate
// failure rather than an empty build reported as a success.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MEMORIAL_PROMPT = [
  '做一个数字纪念馆：',
  '- 纪念馆首页展示逝者生平简介与纪念文案',
  '- 照片墙页面展示逝者照片，支持按年代筛选',
  '- 留言页面展示访客留言列表，登录访客可以提交新的留言',
  '- 追思献花页面展示献花与点烛记录',
  '- 所有页面采用暖色调配色与圆角卡片布局',
].join('\n');

async function memorialContract() {
  return JSON.parse(await readFile(
    path.join(repoRoot, 'packages/shared/IndustryPacks/toc/digital-memorial-portal/app-definition.json'),
    'utf8',
  ));
}

function requirementFor(requirements, fragment) {
  const requirement = requirements.find(item => item.text.includes(fragment));
  assert.ok(requirement, `no requirement extracted for ${fragment}`);
  return requirement;
}

test('a page-naming leaf keeps its surface kind and reaches a view', async () => {
  const selection = createSelectionDraft({
    prompt: MEMORIAL_PROMPT,
    requirementSource: 'requirements/user-prompt.md',
    resolution: {
      selectedIndustryPacks: { toc: 'toc/digital-memorial-portal' },
      generationLocale: { locale: 'zh-CN' },
    },
    audience: 'toc',
    projectName: 'memorial-app',
    contract: await memorialContract(),
  });

  // 纪念文案 would classify the home page as a visual constraint and 登录 would
  // classify the guestbook as infrastructure; both kinds skip view mapping.
  for (const fragment of ['纪念馆首页', '照片墙页面', '留言页面', '追思献花页面']) {
    const requirement = requirementFor(selection.requirements, fragment);
    assert.ok(
      ['surface-capability', 'action-workflow'].includes(requirement.kind),
      `${fragment} classified as ${requirement.kind}`,
    );
    assert.ok(
      (requirement.contractKeys ?? []).some(key => key.startsWith('view:')),
      `${fragment} mapped no view:*`,
    );
  }

  // A rule that scopes every surface at once declares no page of its own.
  assert.equal(requirementFor(selection.requirements, '所有页面').kind, 'visual-constraint');
});

test('a prompt whose leaves map no view fails coverage instead of building nothing', async () => {
  const contract = await memorialContract();
  const leaf = (text, kind, contractKeys = []) => ({
    id: `prompt-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`,
    text,
    kind,
    decision: 'accepted',
    contractKeys,
  });
  const coverage = {
    schemaVersion: 1,
    requirements: [
      leaf('纪念馆首页展示逝者生平简介与纪念文案', 'visual-constraint'),
      leaf('照片墙页面使用数据库存储访客上传的纪念照片', 'infrastructure'),
    ],
  };

  const diagnosis = diagnoseRequirementCoverage({ contract, coverage, template: 'web-static' });
  assert.equal(diagnosis.status, 'invalid');
  assert.deepEqual(diagnosis.issues.map(item => item.code), ['REQUIREMENT_SURFACE_GAP']);

  const mapped = {
    ...coverage,
    requirements: [
      ...coverage.requirements,
      leaf('照片墙页面展示逝者照片', 'surface-capability', [
        'view:digital-memorial-portal-photos',
        'entity:MemorialPhoto',
      ]),
    ],
  };
  assert.equal(diagnoseRequirementCoverage({ contract, coverage: mapped, template: 'web-static' }).status, 'valid');
});

// A rule about who may do what is answered by roles, not by a page. The mapper never
// gives `domain-rule` a `view:*` -- it is grouped with `infrastructure` there -- and
// coverage demanded one anyway, so `超级管理员完整权限` failed `REQUIREMENT_VIEW_GAP` on
// every scaffold with nothing that could close it. The recorded run closed it by
// inventing a `SuperAdminPermission` entity and a View to render it: a table nobody
// asked for, shipped to satisfy a gate about permissions.
test('a domain rule is not failed for lacking the view its mapper may not give it', async () => {
  const contract = await memorialContract();
  const leaf = (text, kind, contractKeys) => ({
    id: `prompt-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`,
    text,
    kind,
    decision: 'accepted',
    contractKeys,
  });
  const viewKey = `view:${contract.app.views[0].id}`;
  const entityKey = `entity:${contract.app.entities[0].name}`;
  const coverage = {
    schemaVersion: 1,
    requirements: [
      leaf('照片墙页面展示逝者照片', 'surface-capability', [viewKey, entityKey]),
      leaf('超级管理员拥有完整权限', 'domain-rule', ['role:admin']),
    ],
  };

  const diagnosis = diagnoseRequirementCoverage({ contract, coverage, template: 'web-static' });
  const gaps = diagnosis.issues.filter(item => item.code === 'REQUIREMENT_VIEW_GAP');
  assert.deepEqual(gaps, [], 'a domain rule owes the product no page');

  // It still owes a domain mapping: a rule that reaches nothing is a rule the product
  // does not carry, and `role:` counts because a rule about roles is about roles.
  const unmapped = diagnoseRequirementCoverage({
    contract,
    coverage: {
      ...coverage,
      requirements: [coverage.requirements[0], leaf('超级管理员拥有完整权限', 'domain-rule', [viewKey])],
    },
    template: 'web-static',
  });
  assert.ok(
    unmapped.issues.some(item => item.code === 'REQUIREMENT_DOMAIN_GAP'),
    'a domain rule mapped to a page and nothing else is still a gap',
  );
});
