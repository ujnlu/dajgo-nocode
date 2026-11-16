// 运行时回执的确定性来源。这条 HTTP 路径是在一份真实产物上实测通的,
// 见 `scripts/lib/receipt-prober.mjs` 顶部记的三步与那次三方对比。
import test from 'node:test';
import assert from 'node:assert/strict';
import {trpcInput, readTrpcOutcome, authorizationReceipts, authorizationProved}
 from '../scripts/lib/receipt-prober.mjs';

const DENIED=JSON.stringify({error:{json:{data:{code:'UNAUTHORIZED',httpStatus:401}}}});
const ALLOWED=JSON.stringify({result:{data:{json:[{id:'a',name:'x',phone:'1'}]}}});

test('tRPC 输入编码 —— 判据靠它,所以它不内联',()=>{
 assert.equal(decodeURIComponent(trpcInput({entity:'Customer'})),'{"json":{"entity":"Customer"}}');
});

test('只读结构不猜键名 —— 今天已经两次因为预设键名得出错误结论',()=>{
 assert.deepEqual(readTrpcOutcome(DENIED),{outcome:'denied',code:'UNAUTHORIZED',httpStatus:401});
 const ok=readTrpcOutcome(ALLOWED);
 assert.equal(ok.outcome,'allowed');
 assert.equal(ok.rows,1);
 assert.deepEqual(ok.fields,['id','name','phone']);
 // 三种记录数组的拼法都认。
 assert.equal(readTrpcOutcome(JSON.stringify({result:{data:{json:{records:[1,2]}}}})).rows,2);
 assert.equal(readTrpcOutcome(JSON.stringify({result:{data:{json:{rows:[1]}}}})).rows,1);
 // 读不出来就说读不出来,不要报成通过。
 assert.equal(readTrpcOutcome('not json').outcome,'unreadable');
 assert.equal(readTrpcOutcome(JSON.stringify({result:{}})).outcome,'unreadable');
});

test('500 不是拒绝 —— 崩掉的服务端不证明授权在工作',()=>{
 const crash=readTrpcOutcome(JSON.stringify({error:{json:{data:{code:'INTERNAL_SERVER_ERROR',httpStatus:500}}}}));
 assert.equal(crash.outcome,'error');
 assert.equal(authorizationProved(authorizationReceipts({granted:readTrpcOutcome(ALLOWED),refused:crash})),false);
 // 403 与 401 同为拒绝。
 assert.equal(readTrpcOutcome(JSON.stringify({error:{json:{data:{code:'FORBIDDEN',httpStatus:403}}}})).outcome,'denied');
});

test('反验:两次都放行不算证明 —— 否则这个探针只是把 disqualified 换成假绿',()=>{
 const granted=readTrpcOutcome(ALLOWED);
 // 一个没有实现任何授权的 app 会让两次请求都 allowed。此时必须判不成立。
 assert.equal(authorizationProved(authorizationReceipts({granted,refused:granted})),false);
 // 一个正确限权的 app 两者都在场。
 assert.equal(authorizationProved(authorizationReceipts({granted,refused:readTrpcOutcome(DENIED)})),true);
 // 只有拒绝也不算 —— 那可能是服务根本没起来。
 assert.equal(authorizationProved(authorizationReceipts({granted:readTrpcOutcome(DENIED),refused:readTrpcOutcome(DENIED)})),false);
});

test('回执词表是封闭的 7 值,这里只产出其中三个',()=>{
 const CLOSED=new Set(['counterexample-refused','success-persisted','atomic','allowed','denied','masked','projected']);
 const out=authorizationReceipts({granted:{outcome:'allowed',maskedFields:['phone']},refused:readTrpcOutcome(DENIED)});
 assert.deepEqual(out,['allowed','denied','masked']);
 for(const r of out) assert.ok(CLOSED.has(r),`${r} 不在封闭词表里`);
});
