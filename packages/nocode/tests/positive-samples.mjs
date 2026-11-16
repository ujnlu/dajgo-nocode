// 每条判据的**阳性样本**:一份能让它真的响的最小输入。
//
// 判据函数被单测覆盖,不等于这条判据会响。中间还隔着一段没有断言的路:finding 怎么组装、
// 它读的键喂对了没有、它到底有没有被真实入口调用。这个仓库在这一段上翻过车 ——
// `stamped-pack-gate-read-wrong-key`:判据读 `brief.packs`,而真实的键是
// `domain.selectedPacks`,专为医养包写的那道门**从来没有响过**,而它的单测全绿。
//
// 所以样本走的是真实入口(`derivePrecheck`),不是判据函数。断言只有一句:这个 code 出现在
// 结果里。它证明的是「这条判据活着」,而不是它判得对 —— 后者是各自的单测在管的事。
//
// 加一条判据就在这里加一个样本。加不出来的那些进 `UNPROVEN`,并写上原因。
export const PRECHECK_SAMPLES = [
  {
    code: 'NOCODE_SUBJECT_READ_UNNARROWED_VIA_HOST',
    note: '两跳:RoutineItem → Routine → Client,编译器收窄不到',
    payload: {
      name: 'Coaching',
      entities: [
        { name: 'Client', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
        { name: 'Routine', fields: [{ name: 'title', type: 'text' },
          { name: 'client', type: 'relation', relationEntity: 'Client', required: true }] },
        { name: 'RoutineItem', primaryField: 'label', fields: [{ name: 'label', type: 'text' },
          { name: 'routine', type: 'relation', relationEntity: 'Routine', required: true }] },
      ],
      roles: { defaultRole: 'client', roles: { client: {
        subject: { entity: 'Client' },
        entities: { Routine: { read: true }, RoutineItem: { read: true } },
      } } },
    },
  },
  {
    code: 'NOCODE_SUBJECT_READ_NARROWED',
    note: '一跳:Anuncio 直接指向 Cliente,编译器会把 true 改写成「只看自己」',
    payload: {
      name: 'Marketplace',
      entities: [
        { name: 'Cliente', primaryField: 'nome', fields: [{ name: 'nome', type: 'text' }] },
        { name: 'Anuncio', primaryField: 'titulo', fields: [{ name: 'titulo', type: 'text' },
          { name: 'cliente', type: 'relation', relationEntity: 'Cliente' }] },
      ],
      roles: { defaultRole: 'cliente', roles: { cliente: {
        subject: { entity: 'Cliente' }, entities: { Anuncio: { read: true } },
      } } },
    },
  },
  {
    code: 'NOCODE_SUBJECT_SELF_READ_UNSCOPED',
    note: '角色**是** User 里的一行,却拿着整张表的 read: true',
    payload: {
      name: 'Community',
      entities: [{ name: 'User', primaryField: 'name', fields: [
        { name: 'name', type: 'text' }, { name: 'email', type: 'text', label: '邮箱' }] }],
      roles: { defaultRole: 'member', roles: { member: {
        subject: { entity: 'User' }, entities: { User: { read: true } },
      } } },
    },
  },
  {
    code: 'NOCODE_CHILD_CREATE_UNGRANTED',
    note: '能建 Sale,建不了挂在它下面的必填子行 SaleItem',
    payload: {
      name: 'Dealer',
      entities: [
        { name: 'Sale', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        { name: 'SaleItem', primaryField: 'label', fields: [{ name: 'label', type: 'text' },
          { name: 'sale', type: 'relation', relationEntity: 'Sale', required: true }] },
      ],
      roles: { defaultRole: 'staff', roles: { staff: { entities: {
        Sale: { read: true, create: true }, SaleItem: { read: true },
      } } } },
    },
  },
  {
    code: 'NOCODE_GRANT_NOT_EVALUABLE',
    note: "scope 只读 own/tenant,写别的值它被整条忽略 —— 角色照旧读到每一行",
    payload: {
      name: 'Ledger',
      entities: [{ name: 'Entry', primaryField: 'title', fields: [
        { name: 'title', type: 'text' }, { name: 'branch', type: 'text' }] }],
      roles: { defaultRole: 'clerk', roles: { clerk: {
        entities: { Entry: { read: true, scope: 'branch' } },
      } } },
    },
  },
  {
    code: 'NOCODE_WORKFLOW_RECORD_FIELD_UNKNOWN',
    note: 'workflow 往 $record.<不存在的列> 上取值',
    payload: {
      name: 'Support',
      entities: [{ name: 'Ticket', primaryField: 'title', fields: [
        { name: 'title', type: 'text' }, { name: 'status', type: 'text' }] }],
      roles: { defaultRole: 'agent', roles: { agent: { entities: { Ticket: { read: true } } } } },
      workflows: [{
        id: 'notify', trigger: { type: 'record_created', entity: 'Ticket' },
        steps: [{ type: 'update_record', values: { status: '{{$record.reporterEmail}}' } }],
      }],
    },
  },
  {
    code: 'NOCODE_SUBJECT_BINDING_MISSING',
    note: '按主体收窄了读授权,却没有任何一条路把登录身份绑到一条主体记录上 —— 表达式对每一行都为假',
    payload: {
      name: 'Orders',
      entities: [
        { name: 'Client', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
        { name: 'Order', primaryField: 'code', fields: [{ name: 'code', type: 'text' },
          { name: 'client', type: 'relation', relationEntity: 'Client' }] },
      ],
      roles: { defaultRole: 'client', roles: { client: {
        entities: { Order: { read: 'record.client == user.subjectId' } },
      } } },
    },
  },
  {
    code: 'NOCODE_COMPUTED_AMOUNT_MISSING',
    note: '请求要系统按单价自动算总额,而载荷里一个 formula/rollup/derived 列都没有',
    request: '系统按单价与数量自动计算订单总额，无需人工填写。',
    payload: {
      name: 'Shop',
      entities: [{ name: 'Order', primaryField: 'code', fields: [
        { name: 'code', type: 'text' }, { name: 'unitPrice', type: 'number' },
        { name: 'quantity', type: 'number' }, { name: 'total', type: 'number' }] }],
      roles: { defaultRole: 'staff', roles: { staff: { entities: { Order: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_CONFIGURATION_PHOTOGRAPH',
    note: '一张税率配置表声明了 image 列 —— 配置行不是给人看的东西,没有照片可播',
    payload: {
      name: 'Finance',
      entities: [{ name: 'TaxRateSetting', label: '税率设置', primaryField: 'name', fields: [
        { name: 'name', type: 'text' }, { name: 'rate', type: 'number' },
        { name: 'icon', type: 'image', label: '图标' }] }],
      roles: { defaultRole: 'admin', roles: { admin: { entities: { TaxRateSetting: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_WORKFLOW_RECIPIENTS_UNRESOLVABLE',
    note: 'create_record 的 recipients 只给了 role 没给 field —— 服务端拒掉触发它的那条迁移',
    payload: {
      name: 'Support',
      entities: [
        { name: 'Ticket', primaryField: 'title', fields: [{ name: 'title', type: 'text' },
          { name: 'status', type: 'status',
            options: [{ value: 'open', category: 'active' }, { value: 'closed', category: 'done' }],
            transitions: [{ from: 'open', to: 'closed', label: '关闭' }] }] },
        { name: 'Notice', primaryField: 'body', fields: [{ name: 'body', type: 'text' }] },
      ],
      roles: { defaultRole: 'agent', roles: { agent: { entities: {
        Ticket: { read: true }, Notice: { read: true } } } } },
      workflows: [{
        id: 'notify-on-close',
        trigger: { type: 'record_transitioned', entity: 'Ticket', field: 'status', to: 'closed' },
        steps: [{ type: 'create_record', id: 'notice', entity: 'Notice',
          values: { body: '工单已关闭' }, recipients: { role: 'agent' } }],
      }],
    },
  },
  {
    code: 'NOCODE_PRECHECK_CRASHED',
    note: 'transitions 写成对象而不是 [{from,to}] —— 判据读它时抛，整轮判据不许因此消失',
    payload: {
      name: 'Support',
      entities: [{ name: 'Ticket', primaryField: 'title', fields: [
        { name: 'title', type: 'text' },
        { name: 'status', type: 'text', transitions: { open: ['closed'] } }] }],
      roles: { defaultRole: 'agent', roles: { agent: { entities: { Ticket: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_ROLE_DENIAL_CONTRADICTED',
    note: '请求的角色表写着「不可删除 Offer」,载荷却把 delete 授给了它',
    request: 'hr_user（HR 专员）｜职位创建编辑；不可删除 Offer',
    payload: {
      name: 'HR',
      entities: [
        { name: 'Offer', label: 'Offer', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        { name: 'Job', label: '职位', primaryField: 'title', fields: [{ name: 'title', type: 'text' }] },
      ],
      roles: { defaultRole: 'hr_user', roles: { hr_user: { label: 'HR 专员', entities: {
        Job: { read: true, create: true }, Offer: { read: true, delete: true } } } } },
    },
  },
  {
    code: 'NOCODE_STRUCTURAL_VIEW_GAP',
    note: '请求点名一条要人依次走过的下单流程,而载荷交出来的每一个视图都只是记录的一种呈现',
    request: '下单流程：选择商品 → 填写收货地址 → 确认订单 → 提交支付',
    payload: {
      name: 'Shop',
      entities: [{ name: 'Order', primaryField: 'code', fields: [
        { name: 'code', type: 'text' }, { name: 'address', type: 'text' }] }],
      views: [{ id: 'orders', type: 'EntityList', entity: 'Order', label: '订单' }],
      roles: { defaultRole: 'buyer', roles: { buyer: { entities: { Order: { read: true, create: true } } } } },
    },
  },
  {
    code: 'NOCODE_CORE_JOURNEY_UNCOVERED',
    note: '请求的 §7 页面清单点了四个页面,载荷只交出一个列表视图',
    request: [
      '## 7. 页面与信息架构',
      '',
      '- 商品列表页（买家浏览全部在售商品）',
      '- 商品详情页（买家查看单个商品并下单）',
      '- 我的订单列表页（买家查看自己的历史订单）',
      '- 卖家发货管理页（卖家处理待发货订单）',
    ].join('\n'),
    payload: {
      name: 'Shop',
      entities: [{ name: 'Order', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] }],
      views: [{ id: 'orders', type: 'EntityList', entity: 'Order', label: '订单' }],
      roles: { defaultRole: 'buyer', roles: { buyer: { entities: { Order: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_PLATFORM_STACK_UNSUPPORTED',
    note: '请求是对着 Frappe 写的,而这个流程只发一份模板',
    request: '本系统基于 Frappe 框架开发，数据模型以 DocType 定义，部署后执行 bench migrate。',
    payload: {
      name: 'HR',
      entities: [{ name: 'Employee', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] }],
      roles: { defaultRole: 'staff', roles: { staff: { entities: { Employee: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_EXTERNAL_API_UNSUPPORTED',
    note: '请求点名要对外 HTTP 接口,而这个产品只有一个 tRPC 入口',
    request: '需提供完整的 REST API，包括 GET /api/employees 与 POST /api/leaves。',
    payload: {
      name: 'HR',
      entities: [{ name: 'Employee', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] }],
      roles: { defaultRole: 'staff', roles: { staff: { entities: { Employee: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY',
    note: '请求要审计,作者声明了一张业务表来装 —— 而真账本是 `view.activity`,没有一个视图开它',
    request: '需要操作日志，记录谁在什么时候改了哪条记录，管理员可查。',
    payload: {
      name: 'Ops',
      entities: [
        { name: 'Ticket', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        {
          name: 'AuditLog',
          label: '操作日志',
          primaryField: 'action',
          fields: [{ name: 'action', type: 'text' }, { name: 'operator', type: 'text' }],
        },
      ],
      views: [{ id: 'tickets', type: 'EntityList', entity: 'Ticket', label: '工单' }],
      roles: { defaultRole: 'admin', roles: { admin: { entities: { Ticket: { read: true }, AuditLog: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_AMOUNT_CEILING_UNSAID',
    note: '子行每笔收款都记钱,父单有个总额,天花板一个字没声明 —— 40000+100000+1 能盖过 140000',
    request: '销售可以分多次收款，收款合计不能超过该销售的总额。',
    payload: {
      name: 'Sales',
      entities: [
        {
          name: 'Sale',
          primaryField: 'code',
          fields: [
            { name: 'code', type: 'text' },
            { name: 'totalAmount', type: 'currency' },
            {
              name: 'status',
              type: 'text',
              transitions: [{ from: 'draft', to: 'settled', label: '结清' }],
            },
          ],
        },
        {
          name: 'Payment',
          primaryField: 'reference',
          fields: [
            { name: 'reference', type: 'text' },
            { name: 'amount', type: 'currency' },
            { name: 'sale', type: 'relation', relation: 'Sale' },
          ],
        },
      ],
      views: [
        { id: 'sales', type: 'EntityList', entity: 'Sale', label: '销售' },
        { id: 'payments', type: 'EntityList', entity: 'Payment', label: '收款' },
      ],
      roles: { defaultRole: 'clerk', roles: { clerk: { entities: { Sale: { read: true }, Payment: { read: true, create: true } } } } },
    },
  },
  {
    code: 'NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV',
    note: '三张明细子表各占一条导航,而它们只在父单里有意义 —— 导航被稀释成十几条平级入口',
    request: '订单、采购单、报价单都要有明细行，导航要能到各个主表。',
    payload: {
      name: 'Trade',
      entities: [
        { name: 'Order', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        { name: 'Purchase', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        { name: 'Quote', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] },
        {
          name: 'OrderLine',
          primaryField: 'sku',
          fields: [{ name: 'sku', type: 'text' }, { name: 'order', type: 'relation', relation: 'Order' }],
        },
        {
          name: 'PurchaseLine',
          primaryField: 'sku',
          fields: [{ name: 'sku', type: 'text' }, { name: 'purchase', type: 'relation', relation: 'Purchase' }],
        },
        {
          name: 'QuoteLine',
          primaryField: 'sku',
          fields: [{ name: 'sku', type: 'text' }, { name: 'quote', type: 'relation', relation: 'Quote' }],
        },
      ],
      views: [
        { id: 'home', type: 'Dashboard', label: '工作台' },
        { id: 'orders', type: 'EntityList', entity: 'Order', label: '订单' },
        { id: 'order-lines', type: 'EntityList', entity: 'OrderLine', label: '订单明细' },
        { id: 'purchases', type: 'EntityList', entity: 'Purchase', label: '采购单' },
        { id: 'purchase-lines', type: 'EntityList', entity: 'PurchaseLine', label: '采购明细' },
        { id: 'quotes', type: 'EntityList', entity: 'Quote', label: '报价单' },
        { id: 'quote-lines', type: 'EntityList', entity: 'QuoteLine', label: '报价明细' },
        { id: 'v8', type: 'EntityList', entity: 'Order', label: '待发货' },
        { id: 'v9', type: 'EntityList', entity: 'Order', label: '已完成' },
        { id: 'v10', type: 'EntityList', entity: 'Purchase', label: '待收货' },
        { id: 'v11', type: 'EntityList', entity: 'Purchase', label: '已入库' },
        { id: 'v12', type: 'EntityList', entity: 'Quote', label: '待确认' },
        { id: 'v13', type: 'EntityList', entity: 'Quote', label: '已失效' },
      ],
      roles: {
        defaultRole: 'staff',
        roles: {
          staff: {
            entities: {
              Order: { read: true }, Purchase: { read: true }, Quote: { read: true },
              OrderLine: { read: true }, PurchaseLine: { read: true }, QuoteLine: { read: true },
            },
          },
        },
      },
    },
  },
  {
    code: 'NOCODE_TRANSITION_CONDITION_NEVER_TRUE',
    note: '作者想说「报价必须客户确认后才能下单」，却把跨记录路径写成 '
      + '`condition.field: "quote.status"`；运行时只读本行的列，永远找不到这个字段',
    request: '报价必须经客户确认后，才能生成正式订单。',
    payload: {
      name: 'Comex',
      entities: [
        {
          name: 'Quote',
          primaryField: 'code',
          fields: [
            { name: 'code', type: 'text' },
            { name: 'status', type: 'status', options: ['草稿', '客户已确认'] },
          ],
        },
        {
          name: 'Order',
          primaryField: 'code',
          fields: [
            { name: 'code', type: 'text' },
            { name: 'quote', type: 'relation', relation: { entity: 'Quote' } },
            {
              name: 'status',
              type: 'status',
              options: ['草稿', '已确认'],
              transitions: [{
                from: '草稿',
                to: '已确认',
                condition: { field: 'quote.status', operator: '==', value: '客户已确认' },
              }],
            },
          ],
        },
      ],
      roles: { defaultRole: 'sales', roles: { sales: { access: '*' } } },
    },
  },
  {
    code: 'NOCODE_APPROVAL_DECIDER_UNNAMED',
    note: '请求写着老板复核后才能下单,状态机里也确实有「已复核」那条边 —— 但那条边一个字'
      + '没说只有老板能走,于是报价人员点下去就是 200',
    request: '报价必须经老板资料复核通过后，才能转为正式订单。',
    payload: {
      name: 'Comex',
      entities: [{
        name: 'Quote',
        primaryField: 'code',
        fields: [
          { name: 'code', type: 'text' },
          {
            name: 'status',
            type: 'status',
            options: ['待复核', '已复核'],
            transitions: [{ from: '待复核', to: '已复核', label: '老板资料复核通过' }],
          },
        ],
      }],
      roles: {
        defaultRole: 'quote',
        roles: { quote: { access: '*' }, owner: { access: '*' } },
      },
    },
  },
  {
    code: 'NOCODE_REQUESTED_ROUTE_UNANSWERED',
    note: '请求的「页面与信息架构」逐条点名了 /bills 和 /reminders,payload 里一个 View 都'
      + '答不出这两个地址 —— 评审照那一节逐个打开,拿到的是 404',
    request: [
      '# 个人记账',
      '',
      '## 7. 页面与信息架构',
      '- /bills：账单页面,列出待付账单与到期日。',
      '- /reminders：提醒页面,列出即将到期的提醒。',
    ].join('\n'),
    payload: {
      name: 'Ledger',
      entities: [
        { name: 'Bill', primaryField: 'title', fields: [{ name: 'title', type: 'text' }] },
      ],
      views: [
        { id: 'dashboard', type: 'Dashboard', label: '总览' },
        { id: 'bill-list', type: 'EntityList', entity: 'Bill', label: '账单' },
      ],
      roles: { defaultRole: 'owner', roles: { owner: { access: '*' } } },
    },
  },
  {
    code: 'NOCODE_ROLE_SCOPE_WIDER_THAN_REQUESTED',
    note: '请求的角色表写着服务员的数据范围是「本门店」,payload 给它 Order 的 read: true —— '
      + '既没 scope 也不是表达式,于是它读到所有商户所有门店的行',
    request: [
      '# NightPOS',
      '',
      '平台方以 SaaS 方式对多个商户提供服务,商户下辖多家门店。',
      '',
      '## 角色与职责',
      '',
      '| 角色 | 职责 | 数据范围 |',
      '| --- | --- | --- |',
      '| 平台运营 | 开通与停用商户 | 全平台 |',
      '| 服务员 | 开台、点单、提交结账 | 本门店 |',
    ].join('\n'),
    payload: {
      name: 'NightPOS',
      entities: [
        { name: 'Store', primaryField: 'name', fields: [{ name: 'name', type: 'text' }] },
        {
          name: 'Order',
          primaryField: 'code',
          fields: [
            { name: 'code', type: 'text' },
            { name: 'store', type: 'relation', relation: { entity: 'Store' } },
          ],
        },
      ],
      views: [
        { id: 'orders', type: 'EntityList', entity: 'Order', label: '订单' },
        { id: 'stores', type: 'EntityList', entity: 'Store', label: '门店' },
      ],
      roles: {
        defaultRole: 'waiter',
        roles: {
          ops: { label: '平台运营', access: '*' },
          waiter: {
            label: '服务员',
            entities: { Order: { read: true, create: true }, Store: { read: true } },
          },
        },
      },
    },
  },
  {
    code: 'NOCODE_ACCOUNT_ENTITY_CANNOT_AUTHENTICATE',
    note: '角色 `client` 声明 `subject.entity: Client`,教练又有 Client 的 create 权限 —— '
      + '但 Client 上没有口令列,建出来的「账号」是一行数据,登录页永远找不到它',
    request: '健身工作室:教练给客户开账号,客户自己登录看训练计划。',
    payload: {
      name: 'Studio',
      entities: [
        {
          name: 'Client',
          primaryField: 'name',
          fields: [
            { name: 'name', type: 'text' },
            { name: 'email', type: 'email' },
          ],
        },
        { name: 'Plan', primaryField: 'title', fields: [{ name: 'title', type: 'text' }] },
      ],
      views: [
        { id: 'clients', type: 'EntityList', entity: 'Client', label: '客户' },
        { id: 'plans', type: 'EntityList', entity: 'Plan', label: '训练计划' },
      ],
      roles: {
        defaultRole: 'coach',
        roles: {
          coach: {
            entities: {
              Client: { read: true, create: true, update: true },
              Plan: { read: true, create: true },
            },
          },
          client: {
            subject: { entity: 'Client' },
            entities: { Client: { read: true }, Plan: { read: true } },
          },
        },
      },
    },
  },
  {
    code: 'NOCODE_EVAL_ACCOUNT_NOT_SEEDED',
    note: '请求末尾的交付协议表点名了两个评测标识,载荷一个 `evalAccess` 都没写 —— '
      + '编译器会编出按角色命名的默认账号加随机口令,协议表上的标识在登录页全是 401',
    request: [
      '## 评测交付协议（非业务需求）',
      '',
      '登录入口：`/login`',
      '',
      '| 角色 | 登录标识 | 密码 | 预期落点 |',
      '|---|---|---|---|',
      '| 记账 | `eval.role1@example.test` | `EvalOnly!2026` | `/dashboard` |',
      '| 审批 | `eval.role2@example.test` | `EvalOnly!2026` | `/dashboard` |',
    ].join('\n'),
    payload: {
      name: 'Books',
      entities: [{ name: 'Entry', primaryField: 'code', fields: [{ name: 'code', type: 'text' }] }],
      views: [
        { id: 'dashboard', type: 'Dashboard', label: '总览', route: '/dashboard' },
        { id: 'entries', type: 'EntityList', entity: 'Entry', label: '分录' },
      ],
      roles: { defaultRole: 'clerk', roles: { clerk: { entities: { Entry: { read: true } } } } },
    },
  },
  {
    code: 'NOCODE_TRANSITION_CLAIMS_RESULT_WITHOUT_EFFECT',
    note: '「结账」这条边只挪状态列 —— 那笔款、那笔佣金、那几个金额一个都没落定。'
      + '而「开始处理」是纯粹的重新分类,它什么都不声明才是对的,所以判据不许碰它',
    request: '收银员结账后，这一单的支付要转已确认，服务费和应收总额要算出来。',
    payload: {
      name: 'Pos',
      entities: [
        {
          name: 'Order',
          primaryField: 'orderNo',
          fields: [
            { name: 'orderNo', type: 'text' },
            { name: 'totalDue', type: 'currency' },
            {
              name: 'orderState',
              type: 'status',
              options: [
                { value: '进行中', category: 'active' },
                { value: '已结账', category: 'done' },
              ],
              transitions: [
                // 名字许了一个状态列以外的诺,而边上什么都没挂:响。
                { from: '进行中', to: '已结账', label: '结账' },
                // 只做重新分类的边:不响。
                { from: '进行中', to: '进行中', label: '开始处理' },
              ],
            },
          ],
        },
        {
          name: 'Payment',
          primaryField: 'reference',
          fields: [
            { name: 'reference', type: 'text' },
            { name: 'order', type: 'relation', relation: 'Order' },
            { name: 'status', type: 'text' },
          ],
        },
      ],
      views: [
        { id: 'orders', type: 'EntityList', entity: 'Order', label: '订单' },
        { id: 'payments', type: 'EntityList', entity: 'Payment', label: '支付' },
      ],
      roles: {
        defaultRole: 'cashier',
        roles: { cashier: { entities: { Order: { read: true, write: true }, Payment: { read: true } } } },
      },
    },
  },
  {
    code: 'NOCODE_LIMIT_COLUMN_UNENFORCED',
    note: '`Merchant.storeLimit` 写着上限 10,而规则那一侧一次都没提过这一列 —— 第 11 家门店照样'
      + '建得出来。同一份里 `rateLimited` 是布尔标志、`headcount` 不带上限词尾,两个都不许碰',
    request: '每个商户能开的门店数有上限，超过就不许再开。',
    payload: {
      name: 'Chain',
      entities: [
        {
          name: 'Merchant',
          primaryField: 'merchantCode',
          fields: [
            { name: 'merchantCode', type: 'text' },
            // 数值上限列,规则那一侧没人读:响。
            { name: 'storeLimit', type: 'number' },
            // 布尔标志,只是名字里带 limit:不响。
            { name: 'rateLimited', type: 'boolean' },
            // 数值,但没有上限词尾:不响。
            { name: 'headcount', type: 'number' },
          ],
        },
        {
          name: 'Store',
          primaryField: 'storeCode',
          fields: [
            { name: 'storeCode', type: 'text' },
            { name: 'merchant', type: 'relation', relation: 'Merchant' },
          ],
        },
      ],
      views: [
        { id: 'merchants', type: 'EntityList', entity: 'Merchant', label: '商户' },
        { id: 'stores', type: 'EntityList', entity: 'Store', label: '门店' },
      ],
      roles: {
        defaultRole: 'ops',
        roles: { ops: { entities: { Merchant: { read: true, write: true }, Store: { read: true, write: true } } } },
      },
    },
  },
  {
    code: 'NOCODE_ADMINISTRATIVE_CASCADE_LOST',
    note: 'UF 是六选一的闭集,Município 是空文本框 —— 声明为联动的一对,交付成两个互不相干的框',
    payload: {
      name: 'Pecuária',
      entities: [
        {
          name: 'Produtor',
          primaryField: 'nome',
          fields: [
            { name: 'nome', label: 'Fazenda / produtor', type: 'text' },
            { name: 'city', label: 'Município', type: 'text' },
            {
              name: 'state',
              label: 'UF',
              type: 'status',
              options: [
                { value: 'MS' }, { value: 'MT' }, { value: 'GO' },
                { value: 'SP' }, { value: 'PR' }, { value: 'BA' },
              ],
            },
          ],
        },
      ],
      views: [{ id: 'produtores', type: 'EntityList', entity: 'Produtor', label: 'Produtores' }],
      roles: {
        defaultRole: 'ops',
        roles: { ops: { entities: { Produtor: { read: true, write: true } } } },
      },
    },
  },
  {
    code: 'NOCODE_CANCELLATION_REASON_UNCOLLECTED',
    note: '声明了 cancelReason,而走进 Cancelled 的那条边 requireFields 是空的 —— 对话框直接跳确认',
    payload: {
      name: 'Furniture',
      entities: [
        {
          name: 'CustomOrder',
          primaryField: 'ref',
          fields: [
            { name: 'ref', type: 'text' },
            { name: 'cancelReason', label: 'Cancellation reason', type: 'longText' },
            {
              name: 'state',
              type: 'status',
              options: [
                { value: 'Deposit pending' }, { value: 'In production' },
                { value: 'Delivered' }, { value: 'Cancelled' },
              ],
              transitions: [
                { from: 'Deposit pending', to: 'In production', label: 'Start production' },
                { from: 'In production', to: 'Delivered', label: 'Confirm delivery' },
                { from: 'Deposit pending', to: 'Cancelled', label: 'Cancel' },
              ],
            },
          ],
        },
      ],
      views: [{ id: 'orders', type: 'EntityList', entity: 'CustomOrder', label: 'Orders' }],
      roles: {
        defaultRole: 'ops',
        roles: { ops: { entities: { CustomOrder: { read: true, write: true } } } },
      },
    },
  },
];


// ── 第二半：不会执行的断言 ─────────────────────────────────────────────────────
//
// 上面那一半问「这条判据会不会响」。这一半问同一件事的另一端:「这条断言到底跑没跑」。
// 两者是同一条不变量 —— **一条不可能失败的断言不是证据** —— 只是失败的方式不同:判据
// 恒不响,或者测试恒被跳过。所以它们登记在同一个文件里。
//
// 这半张表替掉的是 `build.mjs` 里的一个聚合数字(`UNVERIFIED_BEHAVIOUR_CEILING`)。那个数字
// 拦得住回归,却说不出**哪些**:2026-09-10 它从 163 涨到 169,我花了很长一段去追那 50 条,
// 中途还归错过一次因。按原因记名之后,同一件事是一行 diff。
//
// **这些数字只在标准态下可比。** 这批 skip 几乎全是「typescript 解析不到」,而绝大多数测试用
// `createRequire(import.meta.url)` 探它 —— 那会沿目录树一路往上走,走到这个包并不拥有的
// `node_modules` 里去。实测:上游某一层出现 typescript 时,169 会变成 119,同一份代码、同一条
// 命令。所以 `build.mjs` 判定前先报一次这次运行处不处在标准态,不在就不拿这些数字下结论 ——
// 判据锚在会变的参照物上,给出的绿是假绿。
//
// 涨:拦下来,并点名是哪几个原因涨了。缩:只报告不拦 —— 缩可能来自环境(有人在上游装了
// typescript),把它判红会让每台机器的构建各说各话。真把测试救活的人,顺手把这里的数字改小。
export const SKIP_BUDGET = new Map([
  ["Sensitive UI runtime NOT VERIFIED: set NOCODE_TSX_RUNTIME.", 23],
  ["TSX behaviour not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript require", 20],
  ["TSX behavior not verified: set NOCODE_TSX_RUNTIME to an installed app (typescript required", 16],
  ["Sensitive-operation runtime NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app.", 12],
  ["NOT VERIFIED: TypeScript/tsx unavailable; set NOCODE_TSX_RUNTIME to an installed generated", 4],
  // 这 9 条原本分散在三种措辞里，现在共用 `TSX_RUNTIME_SKIP`——工具链探针收敛到
  // `paths.mjs` 一处的连带结果。总数没变：7 条来自 mutation-veto-runtime，2 条来自
  // reference-from-runtime。
  ["NOT VERIFIED: 未声明被测应用的工具链。设 NOCODE_TSX_RUNTIME=<已装好依赖的生成应用根目录> 再跑。", 9],
  ["Set NOCODE_TSX_RUNTIME to an installed app with TypeScript; component behavior not verifie", 11],
  ["Numeric form runtime needs NOCODE_TSX_RUNTIME", 9],
  ["没有可用的 typescript 宿主：AST 主路径未运行。设 NOCODE_TSX_RUNTIME=<一个已 npm/pnpm install 的生成应用根目录> 再跑一次。不", 9],
  ["Set NOCODE_TSX_RUNTIME to an installed app to execute TSX relation behavior.", 7],
  ["Password route integration NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app (esbui", 7],
  ["Set NOCODE_TSX_RUNTIME to execute document state behavior.", 7],
  ["Document entry runtime needs NOCODE_TSX_RUNTIME", 6],
  ["没有可用的 typescript 宿主：AST 路径未运行。设 NOCODE_TSX_RUNTIME=<已安装依赖的生成应用根目录> 再跑。", 4],
  ["Set NOCODE_TSX_RUNTIME to an installed app to verify TSX behavior.", 4],
  ["NOT VERIFIED: set NOCODE_TSX_RUNTIME to an installed app", 4],
  ["NOT VERIFIED: set NOCODE_TSX_RUNTIME to execute actual timeline selection.", 4],
  ["NOT VERIFIED: TypeScript is unavailable; set NOCODE_TSX_RUNTIME to an installed generated ", 4],
  ["no `typescript` resolvable from this repo; the extraction runs against the generated app, ", 3],
  ["set NOCODE_CONTRACT_FIXTURE to a generated client<path>", 1],
  ["仓库行为未验证：把 NOCODE_TSX_RUNTIME 指到一个装好的 app（需要 typescript 与 node:sqlite）。", 1],
  ["typescript 无法从 <path> 解析，AST 抽取未验证", 1],
  ["NOT VERIFIED: TypeScript runtime missing", 1],
  ["需要一个装好的 app:NOCODE_TSX_RUNTIME", 1],
  ["语料不在盘上: <path>", 1],
]);

/** 原因里会混进绝对路径和机器专有的临时目录,键要先归一化,否则换台机器就对不上。 */
export function normalizeSkipReason(reason) {
  return String(reason ?? '').replace(/\/[^\s:，。]{6,}/gu, '<path>').replace(/\s+/gu, ' ').trim().slice(0, 90);
}
