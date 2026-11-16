import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

// 「页面显示搜索框、商品列表（图片+购买按钮）」—— 锚点（列表…显示）命中，捕获到的是
// 「搜索框」。那是集合面自带的一只控件，不是字段；把它当字段短语去字段表里找，一条完整
// 兑现的需求就落成 needs-ai，`judge --business` 整份 disqualified。101 份请求标定：
// 以控件词收尾的短语 4 个，没有一个是字段。
const app = {
  app: {
    entities: [{
      name: 'Product',
      label: '商品',
      fields: [
        { name: 'name', label: '商品名称', type: 'text' },
        { name: 'image', label: '商品图片', type: 'image' },
        { name: 'affiliateUrl', label: '购买链接', type: 'url' },
      ],
    }],
    views: [{ id: 'plush', type: 'GalleryView', entity: 'Product', columns: ['image', 'name', 'affiliateUrl'] }],
  },
};

test('a UI widget word at the tail of a captured phrase is not an unmapped field', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-widget',
    source: 'user',
    text: '用户点击某个分类入口，进入该分类商品列表页，页面显示搜索框、商品列表（图片+购买按钮）',
    contractKeys: ['view:plush', 'entity:Product', 'field:Product.affiliateUrl', 'field:Product.image'],
  }], app, {});
  const [row] = ledger.requirements;
  assert.ok(!/explicit field phrase "搜索框"/u.test(row.reason ?? ''), row.reason);
});

test('a real column name captured by the same anchor is still checked against the fields', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-column',
    source: 'user',
    text: '商品列表页显示库存数量',
    contractKeys: ['view:plush', 'entity:Product'],
  }], app, {});
  assert.match(ledger.requirements[0].reason ?? '', /explicit field phrase "库存数量"/u);
});

// 「权限：无。」是授权的缺席声明,不是授权规则。authorization 族要 allow/deny 两侧的证据,
// 而一份明说「无角色区分」的请求永远给不出 denied 那一半 —— 这一句会把整份交付判成
// disqualified。101 份请求标定:授权族 457 行,这条命中 6 行,全是真缺席。
test('a sentence stating there is no authorization is not an authorization requirement', async () => {
  const { statesNoAuthorization } = await import('../scripts/lib/semantic-proof.mjs');
  for (const said of ['- 权限：无。', '- 权限：无特殊权限要求。', '- 权限：无用户登录或角色区分，所有内容公开。', '- 权限：无登录或角色权限要求。'])
    assert.equal(statesNoAuthorization(said), true, said);
  // 含否定但确有授权分化的,照旧是授权需求。
  for (const said of ['- 权限：公开页面无需登录；管理面板需密码访问。', '- **权限**：理发师需PIN登录，客户无需登录。', '- 角色权限生效：员工无法访问管理页面。'])
    assert.equal(statesNoAuthorization(said), false, said);
});

test('the family of such a sentence is not authorization, so it needs no allow/deny receipt', () => {
  const ledger = buildSemanticProofLedger([{ id: 'r-none', source: 'user', text: '权限：无。', contractKeys: ['entity:Product'] }], app, {});
  assert.notEqual(ledger.requirements[0].family, 'authorization');
});

// 「通知权限需用户授予。」命中 workflow 族的「通知」,而 workflow 要的是服务端可执行的动作
// 结果——一个由浏览器向本人索取的许可永远给不出,绑了收据也仍是 needs-ai,整份 disqualified。
// 101 份请求标定:workflow 族 504 行,命中 1 行,正是这一句;而「注册车辆时请求通知权限,
// 状态变为 Listo 时触发浏览器通知」既索取许可又声明了状态触发,是真工作流,必须留下。
test('a bare browser-permission request is not a workflow requirement', async () => {
  const { requestsBrowserPermissionOnly } = await import('../scripts/lib/semantic-proof.mjs');
  for (const said of ['- 通知权限需用户授予。', '相机权限需用户同意。', '麦克风权限需要用户允许。'])
    assert.equal(requestsBrowserPermissionOnly(said), true, said);
  // 同一句里还声明了动作的,照旧是工作流。
  for (const said of [
    '- **通知模块**：注册车辆时请求通知权限，状态变为 Listo 时触发浏览器通知。',
    '请求位置权限后开始记录轨迹。',
    '订单提交后通知管理员。',
  ]) assert.equal(requestsBrowserPermissionOnly(said), false, said);
});

test('the family of a bare permission sentence is not workflow, so it needs no action outcome', () => {
  const ledger = buildSemanticProofLedger(
    [{ id: 'r-perm', source: 'user', text: '通知权限需用户授予。', contractKeys: ['entity:Product'] }], app, {});
  assert.notEqual(ledger.requirements[0].family, 'workflow');
});
