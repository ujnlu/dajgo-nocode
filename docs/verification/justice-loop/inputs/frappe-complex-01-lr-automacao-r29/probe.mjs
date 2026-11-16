const U = process.env.U || 'http://127.0.0.1:4314';
const PASS = 'EvalOnly!2026';
const acct = { diretor:'eval.diretor@example.test', financeiro:'eval.financeiro@example.test',
  administrativo:'eval.administrativo@example.test', tecnico:'eval.tecnico@example.test', role1:'eval.role1@example.test' };
const tok = {};
async function signIn(role){
  const r = await fetch(`${U}/api/trpc/manusDomain.evalSignIn`,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({json:{identifier:acct[role],passcode:PASS}})});
  const j = await r.json();
  tok[role]=j?.result?.data?.json?.session;
  return { role, http:r.status, ok:Boolean(tok[role]), landing:j?.result?.data?.json?.landing ?? null };
}
const H = r => ({ 'content-type':'application/json', authorization:`Bearer ${tok[r]}` });
async function list(role, entity){
  const q = encodeURIComponent(JSON.stringify({json:{entity}}));
  const r = await fetch(`${U}/api/trpc/manusDomain.list?input=${q}`,{headers:H(role)});
  const j = await r.json().catch(()=>null);
  const rows = j?.result?.data?.json?.records ?? j?.result?.data?.json ?? null;
  return { http:r.status, n:Array.isArray(rows)?rows.length:null, err:j?.error?.json?.message ?? null, rows };
}
async function post(role, proc, payload){
  const r = await fetch(`${U}/api/trpc/manusDomain.${proc}`,{method:'POST',headers:H(role),body:JSON.stringify({json:payload})});
  const j = await r.json().catch(()=>null);
  return { http:r.status, err:j?.error?.json?.message ?? null, data:j?.result?.data?.json ?? null };
}
const uuid = () => crypto.randomUUID();
const out = [];
const say = (name, res, expect) => { out.push({name, expect, ...res}); console.log(JSON.stringify({name,expect,...res, rows:undefined}).slice(0,420)); };

for (const r of ['diretor','financeiro','administrativo','tecnico','role1']) say(`signIn:${r}`, await signIn(r), 'ok');

// —— 角色隔离：每个角色一次成功 + 一次被拒
say('tecnico reads Service', await list('tecnico','Service'), '200 rows');
say('tecnico reads Customer', await list('tecnico','Customer'), 'refused');
say('administrativo reads Employee', await list('administrativo','Employee'), '200 rows');
say('administrativo reads InternalPayment', await list('administrativo','InternalPayment'), 'refused');
say('administrativo reads PurchaseOrder', await list('administrativo','PurchaseOrder'), 'refused');
say('administrativo reads Quote', await list('administrativo','Quote'), 'refused');
say('financeiro reads Receivable', await list('financeiro','Receivable'), '200 rows');
say('financeiro reads Employee', await list('financeiro','Employee'), 'refused');
say('diretor reads Employee', await list('diretor','Employee'), '200 rows');

// —— 多级审批
const pos = (await list('financeiro','PurchaseOrder')).rows ?? [];
const pending = pos.find(p=>p.status==='待财务审批');
const approvedPo = pos.find(p=>p.status==='已批准');
say('tecnico approves PO (role gate)', await post('tecnico','action',{entity:'PurchaseOrder',id:pending?.id,actionId:'approve-purchase-order',expectedVersion:pending?.version,idempotencyKey:uuid()}), 'refused');
say('financeiro approves PO', await post('financeiro','action',{entity:'PurchaseOrder',id:pending?.id,actionId:'approve-purchase-order',expectedVersion:pending?.version,idempotencyKey:uuid()}), 'ok');
const after = (await list('financeiro','PurchaseOrder')).rows?.find(p=>p.id===pending?.id);
say('PO status after approval', {http:200, n:null, value:after?.status}, '已批准');
const poApproved = (await list('financeiro','PurchaseOrder')).rows?.find(p=>p.id===pending?.id);
say('financeiro generates payment', await post('financeiro','action',{entity:'PurchaseOrder',id:pending?.id,actionId:'generate-payment',expectedVersion:poApproved?.version,idempotencyKey:uuid()}), 'ok');
const pays = (await list('financeiro','InternalPayment')).rows ?? [];
const newPay = pays.filter(p=>p.status==='待总监审批' && p.purchaseOrder===pending?.id).pop();
say('payment created from PO', {http:200,n:pays.length,value:newPay?.code ?? null}, 'a 待总监审批 payment');
say('financeiro approves payment (role gate)', await post('financeiro','action',{entity:'InternalPayment',id:newPay?.id,actionId:'approve-payment',expectedVersion:newPay?.version,idempotencyKey:uuid()}), 'refused');
say('diretor approves payment', await post('diretor','action',{entity:'InternalPayment',id:newPay?.id,actionId:'approve-payment',expectedVersion:newPay?.version,idempotencyKey:uuid()}), 'ok');
const payAfter = (await list('diretor','InternalPayment')).rows?.find(p=>p.id===newPay?.id);
say('payment status after director', {http:200,n:null,value:payAfter?.status}, '已批准');
say('financeiro confirms payment paid', await post('financeiro','transition',{entity:'InternalPayment',id:newPay?.id,field:'status',to:'已支付',expectedVersion:payAfter?.version,idempotencyKey:uuid()}), 'ok');
const payPaid=(await list('financeiro','InternalPayment')).rows?.find(p=>p.id===newPay?.id);
say('payment paid readback', {http:200,n:null,value:`${payPaid?.status} paidOn=${payPaid?.paidOn}`}, '已支付 + 支付日期');

// —— 自审批被拒：财务自己建的采购订单，财务不能自己签
const mine = await post('financeiro','create',{entity:'PurchaseOrder',data:{title:'自审批探针订单',sourceType:'预算报价',department:'行政部',amount:100,supplier:'探针供应商',status:'待财务审批'}});
say('financeiro creates own PO', mine, 'ok');
say('financeiro approves own PO', await post('financeiro','action',{entity:'PurchaseOrder',id:mine.data?.id,actionId:'approve-purchase-order',expectedVersion:mine.data?.version,idempotencyKey:uuid()}), 'refused (self-approval)');
say('diretor approves that PO', await post('diretor','action',{entity:'PurchaseOrder',id:mine.data?.id,actionId:'approve-purchase-order',expectedVersion:mine.data?.version,idempotencyKey:uuid()}), 'ok');

// —— 生成付款前必须先审批（边不存在）
const stillPending = (await list('financeiro','PurchaseOrder')).rows?.find(p=>p.status==='待财务审批');
say('generate payment before approval', await post('financeiro','action',{entity:'PurchaseOrder',id:stillPending?.id,actionId:'generate-payment',expectedVersion:stillPending?.version,idempotencyKey:uuid()}), 'refused');

// —— 报价 → 采购订单
const quotes = (await list('financeiro','Quote')).rows ?? [];
const approvedQuote = quotes.find(q=>q.status==='已批准');
say('financeiro generates PO from quote', await post('financeiro','action',{entity:'Quote',id:approvedQuote?.id,actionId:'generate-purchase-order',expectedVersion:approvedQuote?.version,idempotencyKey:uuid()}), 'ok');
const posNow = (await list('financeiro','PurchaseOrder')).rows ?? [];
say('PO count after quote command', {http:200,n:posNow.length,value:posNow.filter(p=>p.quote===approvedQuote?.id).map(p=>p.code).join(',')}, 'new PO exists');

// —— 库存工单 → 采购请求
const wos = (await list('administrativo','WorkOrder')).rows ?? [];
const openWo = wos.find(w=>w.status==='待处理');
say('administrativo sends purchase request', await post('administrativo','action',{entity:'WorkOrder',id:openWo?.id,actionId:'send-purchase-request',expectedVersion:openWo?.version,idempotencyKey:uuid()}), 'ok');
const woAfter = (await list('administrativo','WorkOrder')).rows?.find(w=>w.id===openWo?.id);
say('work order status', {http:200,n:null,value:woAfter?.status}, '已发送采购请求');
const posWo = (await list('diretor','PurchaseOrder')).rows ?? [];
say('PO from work order visible to finance', {http:200,n:posWo.length,value:posWo.filter(p=>p.workOrder===openWo?.id).map(p=>p.code).join(',')}, 'new PO from 库存工单');

// —— 校验规则
say('payroll deductions > base', await post('administrativo','create',{entity:'PayrollRun',data:{employee:(await list('administrativo','Employee')).rows?.[0]?.id, period:'2026 年 9 月', baseAmount:1000, overtimeAmount:0, deductions:5000, status:'待审核'}}), 'refused');
say('payroll valid', await post('administrativo','create',{entity:'PayrollRun',data:{employee:(await list('administrativo','Employee')).rows?.[0]?.id, period:'2026 年 10 月', baseAmount:1000, overtimeAmount:100, deductions:200, status:'待审核'}}), 'ok');
const stockRows=(await list('administrativo','StockItem')).rows ?? [];
say('work order quantity 0', await post('administrativo','create',{entity:'WorkOrder',data:{title:'非法数量工单', item:stockRows[0]?.id, quantity:0, status:'待处理'}}), 'refused');
say('work order quantity 5', await post('administrativo','create',{entity:'WorkOrder',data:{title:'合法数量工单', item:stockRows[0]?.id, quantity:5, status:'待处理'}}), 'ok');

// —— 库存数量可更新（上一轮的失分点）
const s0 = stockRows.find(s=>s.sku==='SI-0003');
say('stock quantity update', await post('administrativo','update',{entity:'StockItem', id:s0?.id, expectedVersion:s0?.version, data:{...Object.fromEntries(Object.entries(s0??{}).filter(([k])=>!k.startsWith('_'))), quantity:150}}), 'ok');
const s1=(await list('administrativo','StockItem')).rows?.find(s=>s.id===s0?.id);
say('stock readback', {http:200,n:null,value:`quantity=${s1?.quantity} stockGap=${s1?.stockGap}`}, 'quantity=150');

// —— requiresChildren：没有进度更新的服务不能推进
const svcs=(await list('tecnico','Service')).rows ?? [];
const noChild = svcs.find(s=>s.code==='SRV-202609-0002');
say('service without update advances', await post('tecnico','transition',{entity:'Service',id:noChild?.id,field:'status',to:'执行中',expectedVersion:noChild?.version,idempotencyKey:uuid()}), 'refused (requiresChildren)');
const withChild = svcs.find(s=>s.code==='SRV-202609-0011');
say('service 11 without update advances', await post('tecnico','transition',{entity:'Service',id:withChild?.id,field:'status',to:'执行中',expectedVersion:withChild?.version,idempotencyKey:uuid()}), 'refused (requiresChildren)');
const s7 = svcs.find(s=>s.code==='SRV-202609-0007');
say('tecnico logs a progress update', await post('tecnico','create',{entity:'ServiceUpdate',data:{summary:'探针登记的进度更新', service:s7?.id, stage:'进展', hoursSpent:5, progressPercent:60, reportedAt:new Date().toISOString(), detail:'API 探针写入，用于核对时间报告三列。'}}), 'ok');
const s7after=(await list('tecnico','Service')).rows?.find(s=>s.id===s7?.id);
say('time report readback', {http:200,n:null,value:`est=${s7after?.estimatedHours} actual=${s7after?.actualHours} remaining=${s7after?.remainingHours}`}, 'actual rose by 5');

// —— 非法输入
say('service negative estimated hours', await post('financeiro','create',{entity:'Service',data:{title:'越界工时服务', customer:(await list('financeiro','Customer')).rows?.[0]?.id, instructions:'x', department:'维护部', estimatedHours:-5, status:'待开始'}}), 'refused');
say('receivable xss-ish note', await post('financeiro','create',{entity:'Receivable',data:{customer:(await list('financeiro','Customer')).rows?.[0]?.id, note:'<script>alert(1)</script>', amount:100, dueDate:'2026-10-01', status:'待收款', method:'PIX'}}), 'stored as text');

import fs from 'node:fs';
fs.writeFileSync('/home/ubuntu/lhs/dajago/justice-apps/lr01-r2/probe-results.json', JSON.stringify(out.map(o=>({...o,rows:undefined})),null,1));
