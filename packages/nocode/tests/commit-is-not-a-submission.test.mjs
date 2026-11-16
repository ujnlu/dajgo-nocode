import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

// 「提交」不是只有一种意思。`提交到代码仓库` 里的它是 git commit,不是把一张单子交上去。
// 归进 workflow 族之后这条需求**永远证不了**:那个族问的是「这次动作的结果发生了没有」,
// 而一条「凭据必须走环境变量」的安全声明根本没有动作 —— 证据是一个属性,不是一次执行。
// 语料标定:101 份请求里含「提交」的行 184 条,命中这个否定式的只有 1 条。
const definition = {
  app: {
    entities: [{
      name: 'ApiIntegration', label: '第三方集成',
      fields: [{ name: 'apiKeyEnv', label: '凭据环境变量名', type: 'text' },
        { name: 'baseUrl', label: '接口地址', type: 'url' }],
    }],
    views: [{ id: 'integrations', type: 'EntityList', entity: 'ApiIntegration', title: '第三方集成',
      columns: ['apiKeyEnv', 'baseUrl'] }],
  },
};
const requirement = text => [{
  id: 'r-secret', source: 'user', text,
  contractKeys: ['view:integrations', 'entity:ApiIntegration', 'field:ApiIntegration.apiKeyEnv'],
}];

test('a credentials policy is not a workflow just because it says 提交到代码仓库', () => {
  const row = buildSemanticProofLedger(
    requirement('所有敏感凭证（数据库密码、API密钥、Token）均通过环境变量注入，不得硬编码或提交到代码仓库'),
    definition, {},
  ).requirements[0];
  assert.notEqual(row.family, 'workflow', `归到了 ${row.family} 之外才对，实际 ${row.family}`);
});

// 反向:一句真的「提交」业务动作仍然是 workflow,这条规则收窄的是词义,不是这个族。
test('an ordinary business submission is still a workflow', () => {
  const row = buildSemanticProofLedger(
    requirement('同一天只能提交一次支付，否则报错'), definition, {},
  ).requirements[0];
  assert.equal(row.family, 'workflow');
});
