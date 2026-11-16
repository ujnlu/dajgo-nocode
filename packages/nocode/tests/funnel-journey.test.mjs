import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {funnelJourney, funnelGapFinding, FUNNEL_GAP_CODE} from '../scripts/lib/funnel-journey.mjs';
import {viewShape} from '../scripts/lib/journey-coverage.mjs';

const flat={views:[{type:'EntityList'},{type:'EntityForm'},{type:'EntityDetail'}]};
const booking='用户通过首页搜索框选择行程类型，系统展示结果列表，用户选定后进入预订漏斗：'
 +'选择房型→航班信息→附加服务→填写客户资料→支付→获取确认。';

test('漏斗型请求 + 扁平 CRUD payload → 阻断,并把步骤还给作者',()=>{
 const finding=funnelGapFinding(booking,flat,viewShape);
 assert.equal(finding.severity,'block');
 assert.equal(finding.code,FUNNEL_GAP_CODE);
 assert.ok(finding.requestedSteps.length>=3);
 // 出路必须写明「转 forge」,否则作者唯一想得到的动作就是改 type 骗过这道门。
 assert.match(finding.fix,/dajgo-forge/);
 assert.match(finding.fix,/不要为了过这道门去改视图的/);
});

test('状态机不是漏斗 —— 这条判据的全部难度都在这里',()=>{
 // 这批语料里的箭头链大多是状态、工序、甚至模型回退链。把它们拦下来会删掉整类
 // 本来就该用「实体 + 状态机 + CRUD」表达的正确产品。
 for(const line of [
  '状态从待处理→进行中→已完成→已交付，不同状态用不同颜色标识',
  '任务状态机：DORMANT→ACTIVE→OVERDUE→AWAITING_CONFIRMATION→COMPLETED',
  '时间表状态：draft→ready_to_sign→signed→sent→corrected→cancelled',
  'LLM回退：Gemini → Anthropic → OpenRouter → OpenAI，遇密钥用尽自动切换',
  '车间推进：切割→弯曲→组装顺序，其他零件可并行',
 ]) assert.equal(funnelJourney(line).funnel,false,line.slice(0,20));
});

test('动作链够长就认,不必出现「漏斗」这个词',()=>{
 const r=funnelJourney('搜索房源→选择日期→填写入住人→支付→确认订单');
 assert.equal(r.funnel,true);
 assert.equal(r.named,false);
});

test('降级可以是一个决定',()=>{
 assert.equal(funnelGapFinding(booking,flat,viewShape,{allowFlattenedJourney:true}),null);
});

test('payload 已经有非扁平形态时让路 —— 漏斗形态被建出来的那天这道门自动退场',()=>{
 const withFunnel={views:[{type:'EntityList'},{type:'CheckoutFunnelView'}]};
 assert.equal(funnelGapFinding(booking,withFunnel,viewShape),null);
});

test('标定:20 份 PRD 盲测段命中 1 题',async()=>{
 const dir=path.join(process.cwd(),'../../temp/justice');
 let files;
 try{files=(await readdir(dir)).filter(f=>/^complex-saas-(0[1-9]|1[0-9]|20)__.*\.txt$/.test(f));}
 catch{return;}
 if(files.length!==20)return;
 const hit=[];
 for(const file of files.sort()){
  const lines=(await readFile(path.join(dir,file),'utf8')).split(/\r?\n/),sep=[];
  lines.forEach((line,i)=>{if(/^={3,}$/.test(line.trim()))sep.push(i);});
  if(sep.length<6)continue;
  if(funnelJourney(lines.slice(sep[3]+1,sep[4]).join('\n')).funnel)hit.push(file.slice(13,15));
 }
 // 只有 09。命中少是判据准的结果,不是判据弱:其余 19 题的箭头链都是状态机或工序。
 assert.deepEqual(hit,['09']);
});

test('「招聘漏斗报表」里的漏斗是一张图,不是一条旅程', () => {
  const hr = '| 14 | 平台 | 招聘看板（按 Pipeline 阶段的 Kanban）、招聘漏斗报表 | 报表与 BI（简化） |\n'
    + '5. 招聘看板与漏斗报表可打开。';
  assert.equal(funnelJourney(hr).funnel, false);
  assert.equal(funnelGapFinding(hr, flat, viewShape), null);
  // 名词单独出现仍是旅程的信号。
  assert.equal(funnelJourney('购物车结算漏斗要在三步内完成').named, true);
});
