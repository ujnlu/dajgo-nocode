// round-31：在首轮（round-13j，Final ≈0.45）那份载荷上增补首轮扣分处的对象与页面。
// 首轮 D1=0.60 的 20 条里，0 分与 0.3 分的九条全部落在「渲染器画不出的形态」上：
// WBS 多层级范围、OL/SL 导入与差异预览、PL 保存回、时间线依赖/关键路径/进度滑块、
// Feed 卡片的快速操作、市场视觉搜索、三级联系人、租户守卫。手写页面通道全部接得住。
import { readFileSync, writeFileSync } from 'node:fs';

const base = JSON.parse(readFileSync(
  new URL('../../inputs/complex-saas-06-manerva/payload.json', import.meta.url), 'utf8'));
const app = base.app ?? base;

const rel = (name, entity, extra = {}) => ({ name, type: 'relation', relationEntity: entity, ...extra });

// —— 新对象 ——
app.entities.push(
  // WBS：范围树。`parentScope` 指向自己，层级由它连出来；成本是子树汇总，不是本行。
  {
    name: 'ScopeNode', label: 'Scope', primaryField: 'code',
    fields: [
      { name: 'code', type: 'text', label: 'Scope code', required: true },
      { name: 'name', type: 'text', label: 'Scope name', required: true },
      rel('project', 'Project', { label: 'Project' }),
      rel('parentScope', 'ScopeNode', { label: 'Parent scope' }),
      { name: 'level', type: 'number', label: 'Level' },
      { name: 'estimatedCost', type: 'currency', label: 'Estimated cost' },
      { name: 'sortOrder', type: 'number', label: 'Order' },
    ],
  },
  // 组织库（OL）与系统库（SL）—— 同一张表，`library` 分辨来源。
  {
    name: 'LibraryItem', label: 'Library item', primaryField: 'code',
    fields: [
      { name: 'code', type: 'text', label: 'Item code', required: true },
      { name: 'name', type: 'text', label: 'Item name', required: true },
      { name: 'library', type: 'text', label: 'Library', options: ['Organization library', 'System library'] },
      rel('organization', 'Organization', { label: 'Organization' }),
      { name: 'category', type: 'text', label: 'Category' },
      { name: 'unit', type: 'text', label: 'Unit' },
      { name: 'unitCost', type: 'currency', label: 'Unit cost' },
      { name: 'revision', type: 'text', label: 'Revision' },
    ],
  },
  // 项目库（PL）：从 OL/SL 导入的快照。差异的三项是 `oldCost`/`newCost`/`difference`,
  // 与 §6「变更遵循旧值、新值、差异」同一条规矩;`difference` 是算出来的,不入库。
  {
    name: 'ProjectLibraryItem', label: 'Project library item', primaryField: 'code',
    fields: [
      { name: 'code', type: 'text', label: 'PL code', required: true },
      { name: 'name', type: 'text', label: 'Item name', required: true },
      rel('project', 'Project', { label: 'Project' }),
      rel('sourceItem', 'LibraryItem', { label: 'Imported from' }),
      { name: 'unit', type: 'text', label: 'Unit' },
      { name: 'oldCost', type: 'currency', label: 'Snapshot cost' },
      { name: 'newCost', type: 'currency', label: 'Library cost now' },
      { name: 'difference', type: 'currency', label: 'Difference', derived: true, formula: 'newCost - oldCost' },
      { name: 'markup', type: 'percent', label: 'Markup' },
      { name: 'importedOn', type: 'date', label: 'Imported on' },
      { name: 'syncState', type: 'text', label: 'Sync state', options: ['In sync', 'Library changed', 'Saved back'] },
    ],
  },
  // 三级联系人：组织 → 项目 → 电话。`agentFor` 是「内部用户代理」那一句。
  {
    name: 'Contact', label: 'Contact', primaryField: 'code',
    fields: [
      { name: 'code', type: 'text', label: 'Contact code', required: true },
      { name: 'name', type: 'text', label: 'Name', required: true },
      rel('organization', 'Organization', { label: 'Organization' }),
      rel('project', 'Project', { label: 'Project' }),
      { name: 'phone', type: 'phone', label: 'Phone' },
      { name: 'kind', type: 'text', label: 'Kind', options: ['Internal user', 'External contact', 'Supplier agent'] },
      rel('agentFor', 'Supplier', { label: 'Agent for' }),
      { name: 'title', type: 'text', label: 'Title' },
    ],
  },
  // 审计：§6「审批仅记录，不执行」与「证据记录不可篡改」的落点。三项差异同 VO。
  {
    name: 'AuditEntry', label: 'Audit entry', primaryField: 'code',
    fields: [
      { name: 'code', type: 'text', label: 'Entry', required: true },
      { name: 'actorRole', type: 'text', label: 'Actor role' },
      { name: 'action', type: 'text', label: 'Action' },
      { name: 'subject', type: 'text', label: 'Subject' },
      { name: 'oldValue', type: 'text', label: 'Old value' },
      { name: 'newValue', type: 'text', label: 'New value' },
      { name: 'difference', type: 'text', label: 'Difference' },
      { name: 'at', type: 'datetime', label: 'Recorded at' },
    ],
  },
);

// Sprint 拿到依赖与关键路径 —— 时间线那三条判据（依赖、关键路径、里程碑确认）里的前两条。
const sprint = app.entities.find(e => e.name === 'Sprint');
sprint.fields.push(
  rel('dependsOn', 'Sprint', { label: 'Depends on' }),
  { name: 'onCriticalPath', type: 'boolean', label: 'On critical path' },
  { name: 'confirmedBy', type: 'text', label: 'Milestone confirmed by' },
);

// Feed 卡片：已读/未读要持久化，快速操作要有落点。
const feed = app.entities.find(e => e.name === 'FeedCard');
feed.fields.push(
  { name: 'readState', type: 'text', label: 'Read state', options: ['Unread', 'Read', 'Handled'] },
  { name: 'quickAction', type: 'text', label: 'Quick action' },
  { name: 'targetRoute', type: 'text', label: 'Opens' },
);

// 市场视觉搜索按标签走 —— 「以图搜图」在没有向量索引时的诚实形态：图片自己的视觉标签。
const market = app.entities.find(e => e.name === 'MarketItem');
market.fields.push(
  { name: 'visualTags', type: 'text', label: 'Visual tags' },
  { name: 'whatsapp', type: 'phone', label: 'WhatsApp' },
);

// BOQ 挂到范围树上（原来的 `scope` 是自由文本，留着不动，两者并存不冲突）。
app.entities.find(e => e.name === 'BoqItem').fields.push(rel('scopeNode', 'ScopeNode', { label: 'Scope node' }));

// —— 手写页 ——
const authored = [
  { id: 'wbs', title: 'Scope breakdown (WBS)',
    requestTerm: ['多层级范围', '范围（scope）独立数据', '成本计算', 'BOQ管理：多层级'],
    entities: ['ScopeNode', 'BoqItem', 'Project'] },
  { id: 'library-sync', title: 'Library import & diff',
    requestTerm: ['从组织库（OL）或系统库（SL）导入物料', '保存回退，差异预览', '项目库（PL）', '数据导入导出'],
    entities: ['LibraryItem', 'ProjectLibraryItem', 'Project'] },
  { id: 'progress-board', title: 'Timeline & progress',
    requestTerm: ['Sprint依赖，关键路径，里程碑确认，进度滑块', '进度跟踪', '移动端时间线为主'],
    entities: ['Sprint', 'BoqItem', 'Project'] },
  { id: 'card-feed', title: 'Feed',
    requestTerm: ['卡片替代通知面板，按角色过滤，快速操作按钮', '卡片状态：已读/未读，持久化直到用户处理'],
    entities: ['FeedCard', 'Project'] },
  { id: 'marketplace', title: 'Marketplace',
    requestTerm: ['市场：供应商展示物品，视觉搜索', '通过WhatsApp联系', '免费用户/访客：浏览市场'],
    entities: ['MarketItem', 'Supplier'] },
];
for (const v of authored) app.views.push({ ...v, type: 'Dashboard' });

// 新对象的普通列表页（除 ScopeNode / ProjectLibraryItem —— 它们的面就是上面两张手写页）。
app.views.push(
  { id: 'library', type: 'EntityList', entity: 'LibraryItem', title: 'Libraries',
    columns: ['code', 'name', 'library', 'category', 'unit', 'unitCost', 'revision'] },
  { id: 'contacts', type: 'EntityList', entity: 'Contact', title: 'Contacts',
    columns: ['code', 'name', 'organization', 'project', 'phone', 'kind', 'title'] },
  { id: 'audit', type: 'EntityList', entity: 'AuditEntry', title: 'Audit trail',
    columns: ['code', 'actorRole', 'action', 'subject', 'oldValue', 'newValue', 'difference', 'at'] },
);

app.navigation.push(
  { label: 'Scope breakdown', view: 'wbs', group: 'Project' },
  { label: 'Library sync', view: 'library-sync', group: 'Project' },
  { label: 'Libraries', view: 'library', group: 'Project' },
  { label: 'Progress board', view: 'progress-board', group: 'Delivery' },
  { label: 'Feed', view: 'card-feed', group: 'Delivery' },
  { label: 'Marketplace', view: 'marketplace', group: 'Marketplace' },
  { label: 'Contacts', view: 'contacts', group: 'Organisation' },
  { label: 'Audit trail', view: 'audit', group: 'Organisation' },
);

writeFileSync(new URL('./payload.json', import.meta.url), JSON.stringify(base, null, 1));
console.log('entities', app.entities.length, 'views', app.views.length, 'nav', app.navigation.length);

// ——（derive 回合二）它自己点名的五件事 ——
// 1. `no-actions`：没有 actions，每一条 action-workflow 需求叶子都无处可绑，scaffold 直接
//    `REQUIREMENT_INTERACTION_GAP`。写这份产品真正在做的动词，不写占位。
app.actions = (app.actions ?? []).concat([
  { id: 'approveQuotation', label: 'Approve quotation', entity: 'Quotation', type: 'update_record',
    updateFields: ['status'], roles: ['pm', 'admin'] },
  { id: 'confirmPurchaseOrder', label: 'Confirm order', entity: 'PurchaseOrder', type: 'update_record',
    updateFields: ['status'], roles: ['contractor', 'admin'] },
  { id: 'recordPayment', label: 'Record payment', entity: 'Payment', type: 'create_record',
    roles: ['accountant', 'admin'] },
  { id: 'confirmMilestone', label: 'Confirm milestone', entity: 'Sprint', type: 'update_record',
    updateFields: ['confirmedBy', 'percentComplete'], roles: ['pm', 'foreman', 'admin'] },
  { id: 'saveBackToLibrary', label: 'Save back to library', entity: 'ProjectLibraryItem', type: 'update_record',
    updateFields: ['syncState', 'oldCost'], roles: ['contractor', 'admin'] },
]);

// 2. `entity-seeds-nothing`：`Supplier.email` 是 email 型，播种阶段无条件剥离 —— 声明成列
//    必然在每一行上空着。演示要显示它就写 `text`（这一列在这个产品里是展示用的联络地址，
//    不是登录标识）。
{
  const supplier = app.entities.find(e => e.name === 'Supplier');
  const email = supplier.fields.find(f => f.name === 'email');
  if (email) email.type = 'text';
  // 3. `WARNING_HANDWRITTEN_RELATIONS`：`contactName` 用文本点名了 Contact，两条记录之间
  //    没有产品跟得住的东西。改成真关系，详情页的 RelatedRecords 才有东西画。
  const contact = supplier.fields.find(f => f.name === 'contactName');
  if (contact) { contact.type = 'relation'; contact.relationEntity = 'Contact'; contact.label = 'Contact person'; }
}

// 4. `isolatedEntities`：审计条目谁都不指、也没人指它。它记的是项目里发生的事。
app.entities.find(e => e.name === 'AuditEntry').fields.push(
  { name: 'project', type: 'relation', relationEntity: 'Project', label: 'Project' });

// 5. `WARNING_DEFAULT_ROLE_UNREACHABLE`：访客对 suppliers 有 read，而那条导航把自己限给了
//    别的角色 —— 页面在契约里、在产品外。去掉名单，让每个角色自己的授权说话
//    （[[nav-entry-roles-always-redundant]]：名单永远压过授权且会被 derive 的二次放宽写旧）。
for (const entry of app.navigation) if (entry.view === 'suppliers') delete entry.roles;

// 6. `unpresentedEntities`：18 张表没有一张告诉页面它的记录想被怎样呈现。
const PRESENTATION = {
  Organization: 'table', Project: 'card', BoqItem: 'table', Quotation: 'table', ChangeOrder: 'table',
  Supplier: 'card', MarketItem: 'gallery', PurchaseOrder: 'table', Delivery: 'card', Invoice: 'table',
  Payment: 'table', Sprint: 'timeline', FeedCard: 'card', ScopeNode: 'table', LibraryItem: 'table',
  ProjectLibraryItem: 'table', Contact: 'card', AuditEntry: 'table',
};
app.entityPresentation = Object.entries(PRESENTATION).map(([entityName, preferredPattern]) => ({
  entityName, preferredPattern,
  rationale: preferredPattern === 'gallery' ? 'Buyers browse the marketplace by the photograph first.'
    : preferredPattern === 'timeline' ? 'Sprints are read against the calendar, not as rows.'
    : preferredPattern === 'card' ? 'Each record is read on its own, a few fields at a time.'
    : 'Rows are compared against each other column by column.',
}));

writeFileSync(new URL('./payload.json', import.meta.url), JSON.stringify(base, null, 1));
console.log('actions', app.actions.length, 'presentation', app.entityPresentation.length);

// ——（回合三）`phone` 型的种子被无条件剥离，声明成列必然空 ——
// `--apply` 的 surfaceProjection 把 contacts 的 phone 列整根摘掉了。而「联系人管理：组织→
// 项目联动，电话匹配」与「通过WhatsApp联系」两条需求都要这一列在页面上有值。展示用的联络
// 号码写 `text`（[[email-phone-seeds-stripped]]）。
for (const entity of app.entities) {
  for (const field of entity.fields) {
    if (field.type === 'phone') field.type = 'text';
  }
}

writeFileSync(new URL('./payload.json', import.meta.url), JSON.stringify(base, null, 1));
console.log('phone fields now text');

// ——（回合四）「项目代码格式：最多4位数字」——
// derive 给 `Project.code` 配的自动编号是 `P-0001`；请求写的是「最多 4 位数字」，前缀不在里面。
{
  const code = app.entities.find(entity => entity.name === 'Project').fields.find(field => field.name === 'code');
  code.sourceType = 'autonumber';
  code.autonumberFormat = { prefix: '', padding: 4 };
}

writeFileSync(new URL('./payload.json', import.meta.url), JSON.stringify(base, null, 1));
console.log('project code format pinned');
