// 请求写死的三条规则，逐条在真仓库上跑一遍：一条反例被拒、一条正例落库。
//
// 这些不是「渲染器画了按钮」的证据，是服务端确实执行的证据 —— 每个用例都绕过 UI 直接调
// `domainRepository`，也就是绕开了 transitions 只约束按钮的那一层。所有写入包在
// SAVEPOINT 里，跑完回滚，不留行。
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const actor = { id: 'rules-probe', role: 'admin' };
let counter = 0;
const suffix = () => `-r${Date.now().toString(36)}${(counter += 1).toString(36)}`;

const newContract = (over: Record<string, unknown> = {}) => domainRepository.create('Contract', {
  contractName: '规则探针合同' + suffix(),
  counterparty: '恒盛物业管理有限公司',
  department: '行政部',
  amount: 4800,
  submittedBy: '行政部 李昀',
  approvalStage: '业务方提交',
  startsOn: '2026-09-01',
  expiresOn: '2027-08-31',
  ...over,
}, actor);

describe('合同审批路径固定为 业务方提交 → 法务审核 → 业务确认 → 财务操作', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT admin_rules_probe'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT admin_rules_probe');
    domainDatabase.exec('RELEASE SAVEPOINT admin_rules_probe');
  });

  it('跳过法务直接到财务操作被拒，且库里一个字没改', () => {
    const contract = newContract();
    expect(() => domainRepository.update('Contract', contract.id,
      { approvalStage: '财务操作' }, contract.version, actor)).toThrow(/审批路径固定/u);
    expect(domainRepository.get('Contract', contract.id, actor).approvalStage).toBe('业务方提交');
  });

  it('按顺序推进逐级落库', () => {
    let contract = newContract();
    for (const stage of ['法务审核', '业务确认', '财务操作', '已归档']) {
      contract = domainRepository.update('Contract', contract.id,
        { approvalStage: stage }, contract.version, actor);
      expect(domainRepository.get('Contract', contract.id, actor).approvalStage).toBe(stage);
    }
  });

  it('新合同不能从中间节点开始', () => {
    expect(() => newContract({ approvalStage: '财务操作' })).toThrow(/只能从「业务方提交」开始/u);
  });

  it('法务可以退回，退回后能重新提交', () => {
    let contract = newContract();
    contract = domainRepository.update('Contract', contract.id,
      { approvalStage: '法务审核' }, contract.version, actor);
    contract = domainRepository.update('Contract', contract.id,
      { approvalStage: '已退回', returnReason: '付款条款需要重谈' }, contract.version, actor);
    expect(domainRepository.get('Contract', contract.id, actor).approvalStage).toBe('已退回');
    contract = domainRepository.update('Contract', contract.id,
      { approvalStage: '业务方提交' }, contract.version, actor);
    expect(domainRepository.get('Contract', contract.id, actor).approvalStage).toBe('业务方提交');
  });
});

describe('周期性自动发起只认「月度房租」和「固定服务费」', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT admin_rules_recurring'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT admin_rules_recurring');
    domainDatabase.exec('RELEASE SAVEPOINT admin_rules_recurring');
  });

  it('标成周期性却没有周期类型被拒', () => {
    expect(() => newContract({ isRecurring: true })).toThrow(/月度房租.*固定服务费/u);
  });

  it('月度房租可以标成周期性并落库', () => {
    const contract = newContract({ isRecurring: true, recurringKind: '月度房租' });
    const stored = domainRepository.get('Contract', contract.id, actor);
    expect(stored.isRecurring).toBe(true);
    expect(stored.recurringKind).toBe('月度房租');
  });

  it('没开周期性却填了周期类型被拒 —— 两个字段不许互相矛盾', () => {
    expect(() => newContract({ isRecurring: false, recurringKind: '固定服务费' }))
      .toThrow(/不应填写周期类型/u);
  });
});

describe('全流程留档：每个节点的合同原件各留一条版本', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT admin_rules_versions'); });
  afterEach(() => {
    domainDatabase.exec('ROLLBACK TO SAVEPOINT admin_rules_versions');
    domainDatabase.exec('RELEASE SAVEPOINT admin_rules_versions');
  });

  it('四个节点各归档一版，读回来时四条都在', () => {
    const contract = newContract();
    const stages = ['业务方提交', '法务审核', '业务确认', '财务操作'];
    for (const [index, stage] of stages.entries()) {
      domainRepository.create('ContractVersion', {
        versionLabel: `v${index + 1}${suffix()}`,
        contract: contract.id,
        stage,
        uploadedBy: '行政部 李昀',
        uploadedOn: '2026-09-02',
        changeNote: `${stage}节点上传的合同原件`,
      }, actor);
    }
    const archived = domainRepository.list('ContractVersion', actor)
      .filter(row => row.contract === contract.id);
    expect(archived).toHaveLength(4);
    expect(new Set(archived.map(row => row.stage))).toEqual(new Set(stages));
  });
});
