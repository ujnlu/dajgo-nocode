import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryBoundaryAsked, requestStackNote } from '../scripts/request-stack.mjs';
import { frontendRoute } from '../scripts/frontend-pipeline.mjs';
import { draftDeliveryDecision, validateDeliveryDecision } from '../scripts/delivery-decision.mjs';
// Original two independently found regression rounds, unchanged request strings.
// mode is reviewed author input, never inferred from the presence of a storage name.
const cases=[
 ['仅构建前端；未来可将数据保存到 Firestore，当前数据在 IndexedDB。','frontend-only','仅构建前端'],
 ['维修记录保存到 PostgreSQL。IndexedDB 缓存最近查看的记录。','server','维修记录保存到 PostgreSQL。'],
 ['localStorage 保存语言偏好与主题。',null,null],
 ['全部订单保存在 IndexedDB，主题也保存在本地。','frontend-only','全部订单保存在 IndexedDB'],
 ['本期全部交易只保存在 IndexedDB；下一期才保存到 PostgreSQL。','frontend-only','本期全部交易只保存在 IndexedDB'],
 ['服务器使用 SQLite 保存库存数据。IndexedDB 仅作读取缓存。','server','服务器使用 SQLite 保存库存数据。'],
 ['工单保存到 MySQL，并提供状态列表。','server','工单保存到 MySQL'],
 ['所有主题配置都保存在 localStorage；病例记录提交后台API。','server','病例记录提交后台API。'],
 ['为加快页面响应使用 IndexedDB，缓存最近一次读取的服务器数据。',null,null],
 ['Orders persist in IndexedDB without caching; data never leaves the browser.','frontend-only','Orders persist in IndexedDB without caching; data never leaves the browser.'],
 ['订单数据保存在 IndexedDB 且主题也保存在同一浏览器。','frontend-only','订单数据保存在 IndexedDB'],
 ['仅构建前端。IndexedDB 缓存全部图谱内容。','frontend-only','仅构建前端。'],
 ['通过Redis持久化交易；localStorage仅保存筛选条件。','server','通过Redis持久化交易'],
 ['所有医疗随访记录存入浏览器 IndexedDB。','frontend-only','所有医疗随访记录存入浏览器 IndexedDB。'],
 // Previous public cache cases remain covered, including different backend products.
 ['文件元数据存储于Firestore。文件实体存储于Firebase Storage。离线数据存于IndexedDB，地图样式存于localStorage。','server','文件元数据存储于Firestore。文件实体存储于Firebase Storage。'],
 ['库存变更提交到服务器数据库。IndexedDB 缓存离线操作，联网后同步。','server','库存变更提交到服务器数据库。'],
 ['Invoices are persisted in PostgreSQL. Cache the last viewed invoice in localStorage for offline use.','server','Invoices are persisted in PostgreSQL.'],
 ['主题设置保存在localStorage。',null,null],['Remember the selected theme in localStorage.',null,null],['使用sessionStorage缓存筛选条件。',null,null],
 ['仅构建前端，不包含后端、Supabase，数据保存在IndexedDB。','frontend-only','仅构建前端'],
 ['Front-end-only invoice prototype. Simulate invoices persisted in PostgreSQL with localStorage.','frontend-only','Front-end-only invoice prototype.'],
 ['全部业务数据存 IndexedDB，不需要后端。','frontend-only','全部业务数据存 IndexedDB，不需要后端。'],
 ['本地JSON数据，不包含后端。','frontend-only','不包含后端。'],
 ['localStorage 持久化所有账本数据。','frontend-only','localStorage 持久化所有账本数据。'],
 ['采购订单持久化到SQLite数据库，服务端强制审批权限。','server','采购订单持久化到SQLite数据库，服务端强制审批权限。'],
 ['offline-first personal journal using IndexedDB','frontend-only','offline-first personal journal using IndexedDB'],
];
for(const [request,mode,support] of cases)test(request,()=>{
 assert.equal(frontendRoute(request),false,'undecided requests cannot choose a compiler');
 assert.equal(validateDeliveryDecision(request).code,'DELIVERY_DECISION_REQUIRED');
 if(!mode){const d=draftDeliveryDecision(request);d.mode='server';assert.equal(validateDeliveryDecision(request,d).code,'DELIVERY_CURRENT_EVIDENCE_REQUIRED');return;}
 const d=draftDeliveryDecision(request);d.mode=mode;
 const start=request.indexOf(support),end=start+support.length;
 d.evidence=[[0,start,null],[start,end,mode],[end,request.length,null]].filter(([a,b])=>a<b).map(([a,b,claim])=>({start:a,end:b,text:request.slice(a,b),scope:claim?'current':'context',purpose:claim?'business-authority':'other',mode:claim}));
 assert.equal(validateDeliveryDecision(request,d).delivery,mode);
 assert.equal(frontendRoute(request,d),mode==='frontend-only');
});
test('cache terminology is a needs-decision signal, not an exclusion',()=>{
 for(const text of ['localStorage保存全部主题','IndexedDB cache']){assert.deepEqual(deliveryBoundaryAsked(text),[]);assert.equal(requestStackNote(text).deliveryBoundary.status,'needs-decision');}
});
