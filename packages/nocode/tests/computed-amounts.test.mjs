import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import path from 'node:path';
import {computedAmountSentences, isComputedField, computedAmountFinding, COMPUTED_AMOUNT_CODE}
 from '../scripts/lib/computed-amounts.mjs';

const parking='系统根据车型和停留时间计算费用';
const handEntered={entities:[{name:'Ticket',fields:[{name:'amountDue',type:'number'},{name:'plate',type:'text'}]}]};

test('要系统自己算的钱,而一条计算列都没有 → 阻断',()=>{
 const f=computedAmountFinding(parking,handEntered);
 assert.equal(f.severity,'block');
 assert.equal(f.code,COMPUTED_AMOUNT_CODE);
 assert.ok(f.requestedComputations.length>=1);
 // 出路要写明两种拼法,否则作者只会去给无关实体加一列汇总把门骗过去。
 assert.match(f.fix,/formula/);
 assert.match(f.fix,/rollup/);
 assert.match(f.fix,/不要为了过这道门/);
});

test('三种计算列拼法都认 —— 少认一种就会误报',()=>{
 // `derived-fields` 那一族有四个写入者,拼法各不相同。
 assert.equal(isComputedField({type:'formula'}),true);
 assert.equal(isComputedField({type:'rollup'}),true);
 assert.equal(isComputedField({derived:true}),true);
 assert.equal(isComputedField({formula:'rate * hours'}),true);
 assert.equal(isComputedField({formulaExpression:'a+b'}),true);
 assert.equal(isComputedField({rollup:{entity:'Line',via:'ticket',aggregate:'sum'}}),true);
 assert.equal(isComputedField({name:'amountDue',type:'number'}),false);
 assert.equal(isComputedField({formula:'   '}),false);
 assert.equal(isComputedField({rollup:null}),false);
});

test('三类词必须同句 —— 少一类都会毁掉这条判据',()=>{
 // 只有「金额」:每份 PRD 都有钱,会命中 20/20。
 assert.deepEqual(computedAmountSentences('订单包含金额与客户'),[]);
 // 只有「计算」:计算工期不是钱。
 assert.deepEqual(computedAmountSentences('系统自动计算工期天数'),[]);
 // 只有「自动」:与金额无关。
 assert.deepEqual(computedAmountSentences('自动发送邮件提醒'),[]);
 assert.equal(computedAmountSentences(parking).length,1);
});

test('声明了就放行,门不替作者选哪一列该算',()=>{
 assert.equal(computedAmountFinding(parking,{entities:[{name:'T',fields:[{name:'due',formula:'r*h'}]}]}),null);
 assert.equal(computedAmountFinding(parking,handEntered,{allowHandEnteredAmounts:true}),null);
 assert.equal(computedAmountFinding('没有这类需求',handEntered),null);
});

test('标定:20 份 PRD 盲测段命中 7 题',async()=>{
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
  if(computedAmountSentences(lines.slice(sep[3]+1,sep[4]).join('\n')).length)hit.push(file.slice(13,15));
 }
 // 01 剩余余额 / 04 毛利 / 08 佣金与 VAT / 10 利润率 / 12 折扣与到期日 /
 // 13 按车型与时长的停车费 / 16 绩效与奖金。逐条读过,7/7 真需求。
 assert.deepEqual(hit,['01','04','08','10','12','13','16']);
});
