// 请求写下的业务规则,和产品实现了几条 —— D1 是乘法里唯一有量级空间的一项。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {statedRules, businessRulesUnwritten, statedRulesReport, ruleKinds} from '../scripts/lib/stated-rules.mjs';

const PRD=['## 5. 功能模块','- 报价列表','## 6. 状态、规则、权限与异常',
 '- 已交付订单不可更改','- 序列号重复时给出警告','- 变体创建前检查库存 Lot',
 '本维度未由用户明确约束，由 Builder 自主设计','交付时必须预置账号与对应 mock 数据',
 '## 7. 页面与信息架构','- 首页'].join('\n');

test('抽取靠章节结构,不靠词法 —— 词法会被样板句淹掉',()=>{
 const rules=statedRules(PRD);
 assert.deepEqual(rules,['已交付订单不可更改','序列号重复时给出警告','变体创建前检查库存 Lot']);
 // 第 5 章与第 7 章的内容不许漏进来,两句评测模板固定文本要被滤掉。
 assert.ok(!rules.some(r=>/报价列表|首页|本维度|预置账号/.test(r)));
});

test('没有规则章节时不报 —— 沉默不是「没有规则」',()=>{
 assert.deepEqual(statedRules('## 1. 产品目标\n随便写点'),[]);
 assert.deepEqual(statedRules(''),[]);
 assert.equal(statedRulesReport('没有第六章','x','y').status,'skip');
});

test('判据读产品自己,不是「行数少」也不是「与模板比字节」—— 零误报',()=>{
 // 与模板比字节曾经把这道门锚在模板的某一个版本上:模板一改(哪怕只加注释),更早生成的
 // 产物就变得「与模板不同」,门便对它们报「写了规则」。20 份真实产物上实测旧判据报 0 份、
 // 新判据报 16 份。字节相等作为兜底保留,主判据是 businessRules 还是不是那个空对象。
 const tpl='export const rules = [];\n';
 assert.equal(businessRulesUnwritten(tpl,tpl),true);
 assert.equal(businessRulesUnwritten(tpl+'\n\n',tpl),true,'尾部空白不算写了规则');
 assert.equal(businessRulesUnwritten(tpl+'export const more=1;\n',tpl),false);
 assert.equal(businessRulesUnwritten(null,tpl),false);
 // 主判据:与模板字节不同,但产品自己仍是空对象。
 assert.equal(businessRulesUnwritten('export const businessRules: BusinessRules = {};',tpl),true);
});

test('报告把请求那一章逐条还给读者 —— 不要凭印象对照',()=>{
 const tpl='export const rules = [];\n';
 const r=statedRulesReport(PRD,tpl,tpl);
 assert.equal(r.status,'warn');
 assert.deepEqual(r.statedRules,['已交付订单不可更改','序列号重复时给出警告','变体创建前检查库存 Lot']);
 // 优先进契约:写进 business-rules.ts 的规则 verify 看不见,那正是这个洞的成因。
 assert.match(r.decide,/优先把能进契约的写进契约/);
 assert.match(r.why,/D1/);
 // 写了自己的规则、但一处都不拒时仍然报:这 3 条里「变体创建前检查库存 Lot」词法路由不到契约,
 // 只能手写,而一个桩里没有任何 `throw` —— 旧判据「与模板有一个字节不同」在这里报的是 pass。
 const stub=statedRulesReport(PRD,tpl+'export const mine=1;\n',tpl);
 assert.equal(stub.status,'warn');
 assert.equal(stub.unclassified,1);
 assert.equal(stub.refusals,0);
 // 真写了那一处拒绝才 pass。
 const written=statedRulesReport(PRD,tpl+'export const businessRules = {\n'
  +'  beforeCreate(input, context) {\n'
  +"    if (!input.lot) throw new DomainRepositoryError('BAD_REQUEST', '变体创建前必须选库存 Lot');\n"
  +'    return input;\n  },\n};\n',tpl);
 assert.equal(written.status,'pass');
 assert.match(written.detail,/拒绝了 1 处/u);
 assert.match(written.detail,/beforeCreate/u);
});

// 159 而不是原来的 161:INFRASTRUCTURE 在这 20 份里剪掉 2 条运维句(「部署仅允许 Docker」
// 一类)。数字本身不是判据 —— 判据是下面那条 `empty === 0`:每一题都写了规则章节,
// 所以「抽不出来」永远不该是借口。
test('标定:20 份 PRD 的第 6 章共 159 条,每题都有',async()=>{
 const dir=path.join(process.cwd(),'../../temp/justice');
 let files;
 try{files=(await readdir(dir)).filter(f=>/^complex-saas-(0[1-9]|1[0-9]|20)__.*\.txt$/.test(f));}
 catch{return;}
 if(files.length!==20)return;
 let total=0,empty=0;
 for(const file of files){
  const lines=(await readFile(path.join(dir,file),'utf8')).split(/\r?\n/),sep=[];
  lines.forEach((line,i)=>{if(/^={3,}$/.test(line.trim()))sep.push(i);});
  if(sep.length<6)continue;
  const n=statedRules(lines.slice(sep[3]+1,sep[4]).join('\n')).length;
  total+=n; if(!n)empty+=1;
 }
 assert.equal(total,159);
 assert.equal(empty,0,'每一题都写了规则章节 —— 所以「抽不出来」永远不该是借口');
});

test('作者写下的规则要进 AI packet —— 在这之前模型在猜一件请求早说清楚的事',async()=>{
 const {buildAiRepairRequest}=await import('../scripts/lib/ai-repair.mjs');
 const ledger={requirements:[{id:'r1',state:'needs-ai',entity:'Order',text:'订单规则'}]};
 const definition={entities:[{name:'Order',fields:[{name:'status',type:'text'}]}],actions:[],views:[]};
 const rules=['已交付订单不可更改','序列号重复时给出警告'];
 const withRules=buildAiRepairRequest(ledger,definition,0,rules);
 assert.deepEqual(withRules.statedRules,rules);
 // 不传时不出现这个键 —— 老调用方的 packet 形状一字不变。
 const without=buildAiRepairRequest(ledger,definition,0);
 assert.equal('statedRules' in without,false);
 // 两个 packet 除了这一个键之外完全相同。
 delete withRules.statedRules;
 delete withRules.statedRulesNote;
 assert.deepEqual(withRules,without,'除了规则那两个键,packet 形状一字不变');
});

test('规则条目有上限 —— 一章再长也不许撑爆 16 KiB 的 packet 预算',async()=>{
 const {buildAiRepairRequest}=await import('../scripts/lib/ai-repair.mjs');
 const ledger={requirements:[{id:'r1',state:'needs-ai',entity:'Order',text:'x'}]};
 const definition={entities:[{name:'Order',fields:[]}],actions:[],views:[]};
 const many=Array.from({length:120},(_,i)=>`规则 ${i}`);
 assert.equal(buildAiRepairRequest(ledger,definition,0,many).statedRules.length,40);
});

test('分类到类别为止 —— 「认出类别」不等于「派生得出来」',async()=>{
 const {classifyRules,ruleKinds}=await import('../scripts/lib/stated-rules.mjs');
 assert.deepEqual(ruleKinds('已交付订单不可更改'),['terminalLock']);
 assert.deepEqual(ruleKinds('同一天只能提交一次支付，否则报错'),['unique']);
 // 一条规则沾多类是对的:分类是给 AI 的提示,不是替它做的决定。
 // 「自动生成」同时是编号规则和一次自动写入,落到哪由读懂句子的那一方判断。
 assert.deepEqual(ruleKinds('设备库存号：7 位字母数字，自动生成，唯一'),['unique','generatedOnCreate','workflow']);
 // 认出「这是唯一性规则」不等于知道哪两个字段组合唯一 —— 后者仍要读懂句子。
 // 沾不到类别不是失败,是「这条归 AI」:颜色映射、货币因子这些形状各异,加宽正则追不上。
 assert.deepEqual(ruleKinds('结果状态颜色：待处理（灰色）、进行中（蓝色）'),[]);
 assert.deepEqual(ruleKinds('货币转换：USD至IQD固定因子1480'),[]);
 const out=classifyRules(['已交付订单不可更改','货币转换：USD至IQD固定因子1480']);
 assert.deepEqual(out[0],{text:'已交付订单不可更改',kinds:['terminalLock']});
 assert.equal('kinds' in out[1],false,'读不出类别时不许编一个');
 assert.deepEqual(classifyRules(null),[]);
});

test('packet 带上分类与落点说明,而不是一堆裸句子',async()=>{
 const {buildAiRepairRequest}=await import('../scripts/lib/ai-repair.mjs');
 const {classifyRules}=await import('../scripts/lib/stated-rules.mjs');
 const packet=buildAiRepairRequest(
  {requirements:[{id:'r1',state:'needs-ai',entity:'Order',text:'x'}]},
  {entities:[{name:'Order',fields:[]}],actions:[],views:[]},0,
  classifyRules(['已交付订单不可更改']));
 assert.deepEqual(packet.statedRules[0].kinds,['terminalLock']);
 // 落点优先级要写在 packet 里:能进契约的先进契约,那些 verify 看得见。
 assert.match(packet.statedRulesNote,/business-rules\.ts/);
 assert.match(packet.statedRulesNote,/verify`? 看得见/);
});

test('两值状态枚举也是状态机 —— 「状态：A 和 B」原先漏掉',()=>{
 // 原判据要求至少两个顿号,于是「计划状态：draft(草稿)和 published(已发布)」不被认出,
 // 而那是那份请求的**全部**状态机。101 份语料上这一条加宽新增 8 条真阳性。
 assert.deepEqual(ruleKinds('计划状态：draft（草稿）和 published（已发布）。'),['transitions']);
 assert.deepEqual(ruleKinds('状态：想法具有“未分析”和“已分析”两种状态。'),['transitions']);
 assert.ok(ruleKinds('创建计划时状态为 draft，发布操作将状态改为 published。').includes('transitions'));
 assert.ok(ruleKinds('所有服务器操作需通过教练角色检查。').includes('roles'));
});

test('交付约束不是业务规则 —— 「不得修改这些页面」说的是别动代码',()=>{
 // 它带着「不得」和「修改」,原判据把它认成「记录不可更改」。一条误报会让作者
 // 去给某个实体加终态锁定,而请求要的是别碰某几个文件。101 份上这是唯一的丢失项。
 assert.deepEqual(ruleKinds('不得修改认证页面、管理页面、团队页面（除了可能添加链接）、RLS 和布局结构。'),[]);
 assert.deepEqual(ruleKinds('不要改动现有的布局结构和目录。'),[]);
 // 真正的记录级不可更改仍然认得出。
 assert.deepEqual(ruleKinds('已交付订单不可更改'),['terminalLock']);
});

test('样板句带前缀时也要滤掉 —— 101 份里 6/10 是带前缀的',()=>{
 // 「本维度未由用户约束，由 Builder 自主设计」是每份 PRD 第 6 章的固定结尾,
 // 常带一个前缀(「异常处理：」「权限与异常：」)。只锚行首会漏掉 6 条,
 // 而 STATED_RULES 是给作者看的清单 —— 一条假规则会让人去实现一个不存在的需求。
 const section=['## 6. 状态、规则、权限与异常',
  '- 订单完成后不可修改',
  '- 异常处理：本维度未由用户约束，由 Builder 在不改变已确认目标的前提下自主设计。',
  '- 权限与异常：本维度未由用户约束。',
  '- 本维度未由用户约束，由 Builder 自主设计。',
  '## 7. 页面'].join('\n');
 assert.deepEqual(statedRules(section),['订单完成后不可修改'],'三种样板形状都该滤掉');
});
