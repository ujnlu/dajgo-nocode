// Business-plausible values for the field shapes that keep showing up, keyed off the
// field's own *label* rather than its type.
//
// The problem this closes: the deterministic generator's last resort is
// `${identity}·${label}` — structurally valid, unique, clears every gate, and visibly not
// data. Measured on one real 44-entity console: **54 fields** landed there, so the product
// shipped 手机号 = 员工1号·手机号, 助记码 = 菜品1号·助记码, 结束时间 = 餐段1号·结束时间.
// A page of those reads as a mock regardless of how well it is laid out.
//
// Why a vocabulary and not a model call per app: the same reason the photo library is
// resolved offline. A per-app round trip costs minutes of wall clock every run and has to
// be paid again for every product; a vocabulary is authored once and every generated app
// inherits it at zero runtime cost. What it cannot do is know the business — it produces
// a *plausible* 助记码, never *this* dish's 助记码 — which is the same honest limit stated
// throughout this file's neighbours.
//
// Matched on the label because that is what says what the field holds. `type` does not:
// every one of the 54 above is declared `text`, including the phone numbers and the times.
// The entity's own identity still seeds the index, so values stay stable per record and
// two records never collide.
//
// One rule holds the two tables below together, and it is the rule the first cut broke:
// **a value may be no more domain-specific than the key that selects it.** This
// vocabulary was authored while measuring one 餐饮 console, so its values were dishes,
// banquets and 门店 — and several of them sat behind keys every industry uses. Measured on
// a medical-laboratory product derived from a real PRD: `Patient` rendered 姓名 = 临江主厅,
// 母亲姓名 = 亲子欢聚宴, 配偶姓名 = 金牌佛跳墙, because `名称 / 标题 / name / title` is a key
// that matches every entity in the catalogue and its values were a banquet menu. A dull
// `${identity}·${label}` is a weak default; a hospital record holding a dish name is a
// wrong one, and it is wrong in the product's own voice, which is worse.
//
// So a domain-shaped value keeps only a domain-shaped key (`菜品`, `宴会`, `做法`, `包厢` —
// keys no other industry writes), and a key every industry writes (`名称`, `类型`, `备注`,
// `区域`, `模板`) either carries a value that is true in any of them or carries none at all.
// A pattern with no honest neutral value was deleted rather than neutralised into
// something vague: falling through to the identity-anchored fallback is the documented
// behaviour, and it says nothing false.
// Language-free by construction: a clock time, an opaque code, a hex colour and a queue
// number read the same in every language, so they are offered to every product rather
// than only to the two this file speaks. An `ar-SA` or `pt-BR` product gets these and
// nothing else, which is the honest answer — it is better than `<identity> code`, and it
// is not a sentence in a language nobody in that product reads.

// The declared types whose values are a moment on a calendar, so a wall-clock string is
// not one of them. Read by `patternFor`, which is where the reasoning is.
//
// Spelled the way the contract spells them, `createdTime` included — it is the type behind
// 381 of the 489 fields this fixes and the one no other `DATE_TYPES` set in the repository
// lists, because those sets are asked which *column* is a timeline and this one is asked
// what a *cell* may hold. `time` is absent on purpose: a `time` column holds a time of day.
const DECLARED_MOMENT = new Set(['date', 'datetime', 'createdtime', 'updatedtime', 'timestamp']);

const NEUTRAL_PATTERNS = [
  // `clock` — a wall-clock string, and the one family a declared type can veto. See
  // `DECLARED_MOMENT` and `patternFor`.
  { clock: true, keys: ['时间区间', '时段', 'time range', 'window'],
    values: ['11:00-14:00', '17:00-21:30', '06:30-10:00', '14:00-17:00'] },
  { clock: true, keys: ['时间', 'time'],
    values: ['07:00', '10:30', '11:30', '14:00', '17:30', '21:00'] },
  // 工号 is here rather than in the people table for the reason the `unless` clauses
  // state: 责任人工号 is a code about a person, not a person. Without this key it was
  // pushed off the name pattern and landed nowhere at all.
  // `unique`, because a code is the one kind of value a business guarantees does not
  // repeat. Every other pool here cycles and that is fine — two employees may share a job
  // title, two records a category. Two departments may not share a 部门编码.
  //
  // Measured on an HR console seeded with ten departments against these six values:
  // 行政部 and 采购部 both shipped `GBJD-021`, 财务部 and 运营部 both `XLRP-118`, and two
  // more pairs behind them — rows 7-10 recycling codes 1-4 by `index % length`. Nothing
  // caught it: the fixtures gate's same-value check is field-against-field *within* one
  // record, and this is one column repeating *across* records, which no rule reads. It is
  // also what leaves an entity unable to tell two rows apart when the code is the only
  // thing besides the identity that varies, which is the `repeats one record` refusal.
  { keys: ['助记码', '编码', '编号', '代码', '工号', 'code', 'sku'], unique: true,
    values: ['GBJD-021', 'XLRP-118', 'QZYP-347', 'MSTC-506', 'HXSC-274', 'LSGT-693'] },
  { keys: ['secret', 'appid', '密钥', '令牌', 'token', 'key'],
    values: ['ak_7f3c91b2', 'sk_5d82ae40', 'tk_1b96fe37', 'ak_c204d7a9'] },
  { keys: ['商户id', '门店id', '租户id', 'merchantid', 'storeid', 'tenantid'],
    values: ['M100248', 'M100371', 'S20486', 'S20913'] },
  // 租户,按**字段名**而不是标签匹配 —— 语料里这个字段一律叫 `tenant`,而标签写什么的都有:
  // 组织(540)、所属机构(138)、机构(110)、运营主体(68)、馆区(50)、团队(40)、院线、港区……
  // 40 种标签、1,530 个字段实例,`租户`/`组织` 这样的标签键要么漏掉绝大多数,要么(`组织`)
  // 泛到把「组织变更审批规则」也算进来。名字是准的:一个叫 `tenant` 的字段就是租户。
  //
  // 值只能是 id 形,因为标签跨行业:同一串值要同时读得通「港区」「院线」「馆区」。
  // 两个而不是四个,是为了让隔离**看得见** —— 服务端把演示身份绑到行最多的那个租户
  // (`personaTenantPlan`),两个值意味着一张按租户限定的列表大约显示一半的行,另一半
  // 属于另一个租户、当场演示了过滤在工作。之前这一列在语料里读作「待补充」,
  // 而租户口径的角色一行都读不到。
  { keys: ['tenant'], values: ['T-1042', 'T-2075'] },
  { keys: ['颜色', 'color', 'colour'], values: ['#1F2937', '#B45309', '#0F766E', '#7C2D12'] },
  { keys: ['排号', '序号', '号码', 'queue', 'ticket no', 'serial'],
    values: ['A012', 'A027', 'B105', 'B233', 'C048'] },
  // A count declared as text, which is what a repetition column is: 「8-12」 is not a
  // number and the contract cannot type it as one. Plain integers rather than ranges,
  // because this table's rule is that a value must read the same in every industry --
  // 「10-12」 is a rep range and a strange thing for 使用次数 to hold, and a bare 12 is
  // neither. A delivered fitness console printed 待补充 down the whole 次数 column of the
  // client's own training plan, which is the one column that tells them what to do.
  { keys: ['次数', '组次', 'reps', 'repetition'],
    values: ['12', '15', '10', '20', '8', '25'] },
];

// The English half, added because the language gate above left every non-Chinese product
// with no vocabulary at all: a delivered `en-US` medical laboratory fell all the way back
// to `Patients No. 1 Surname` on every text field, which is honest and unreadable. Same
// rule as the Chinese table — a generic key carries a value true in any industry.
const PATTERNS_EN = [
  // `555` numbers are the standard "this is not a real line" convention, which is the
  // point: see the note on email below for why inventing reachable contact details is
  // something this file must not do.
  { keys: ['phone', 'mobile', 'tel', 'whatsapp'],
    values: ['+1 555 0137', '+1 555 0182', '+1 555 0264', '+1 555 0319', '+1 555 0426'] },
  { keys: ['unit'], values: ['piece', 'set', 'box', 'case', 'pack', 'unit'] },
  { keys: ['spec', 'size', 'variant'],
    values: ['Standard', 'Large', 'Medium', 'Small', 'Kit', 'Single'] },
  { keys: ['background', 'banner', 'cover art', 'artwork'],
    values: ['Homepage hero', 'Campaign artwork', 'Location photo', 'Brand image'] },
  // `exact` — see `matchesPattern`. A handling note is the one value family whose keys are
  // also the *head noun* of unrelated compounds: `description` matched `Course description`
  // and `Product description`, so a sellable item's description read "Awaiting a second
  // review before it is closed." A back-office sentence about how a record was processed is
  // true of a `Note`, and false of anything that merely ends in the same word.
  { exact: true,
    keys: ['reason', 'note', 'notes', 'remark', 'remarks', 'comment', 'comments', 'memo',
      'description', 'summary'],
    values: ['Handled under the standard procedure, no exceptions.',
      'Confirmed by the owner and shared with the team.',
      'Awaiting a second review before it is closed.',
      'Entered at the front desk from the original form.',
      'Adjusted after the schedule changed; everyone affected was notified.'] },
  // The roles, not just the word `name`. Measured on a real product, `referringDoctor`,
  // `receivedBy` and `recordedBy` all fell through to `<identity> <label>` — a person's
  // field with no person in it — because only the literal word `name` was a key. A field
  // naming who did something holds a person in every industry.
  // `generic` — this is the one pattern whose keys include a word (`name`) that is the
  // *head-neutral* half of every compound, so it claims `Supplier name` and `Test name` on
  // a substring. It still answers them when nothing better does; it just stops outranking
  // the head noun. See `vocabularyValue`. Every other pattern keeps its precedence: a
  // label like `单位名称` has its own key here and must not be pre-empted by `单位`.
  { generic: true,
    keys: ['name', 'contact', 'owner', 'assignee', 'responsible', 'manager', 'doctor',
      'nurse', 'technician', 'physician', 'operator', 'received by', 'recorded by',
      'approved by', 'uploaded by', 'edited by', 'reviewer', 'editor'],
    values: ['Amelia Ross', 'Daniel Okafor', 'Priya Nair', 'Marcus Bell', 'Sofia Duarte', 'Jonah Weiss'] },
  { keys: ['address', 'location'],
    values: ['128 Harbour Road, Suite 3', '66 Cedar Avenue', '9 Riverside Way', '288 North Hill Street'] },
  // The English half of the 职位 pattern, on the same terms: generic because the key is,
  // and no bare `position` because that word is about geometry as often as about work —
  // see the note beside the Chinese entry.
  { keys: ['job title', 'jobtitle', 'job role', 'applied for'],
    unless: /number|code\b|id\b/u,
    values: ['Operations Specialist', 'Project Manager', 'Field Engineer', 'Support Lead',
      'Administrative Assistant', 'Sales Consultant'] },
];

// Shared by the two 单位 readings below and by `IDENTITIES_ZH`, so an employer named in a
// customer's file and one named as a record's own identity are drawn from one list rather
// than from two that drift.
const ORGANISATIONS_ZH = ['宏图科技', '锦程贸易', '海通置业', '云岭建材', '中远物流',
      '恒泰能源', '远大医疗', '立德教育', '新程电子', '三江食品', '金桥装饰', '安泰化工'];

const PATTERNS_ZH = [
  { keys: ['手机', '电话', '联系方式', 'phone', 'mobile', 'tel'],
    values: ['13801357924', '13905083716', '15810264839', '18621570934', '13716482095', '15026384719'] },
  // No email pattern, deliberately. forge's fixtures gate says what happens to one: "`email`
  // is typed `email`, and the local provider drops it from every seeded record — a demo does
  // not open holding invented contact details." So a generated address either vanishes, or,
  // when the field is merely typed `text`, survives as `…@example.com` — which the same gate
  // flags as "the bootstrap's fallback email domain", a placeholder signature. Both outcomes
  // are worse than leaving the field alone, and the platform's refusal to invent contact
  // details is a decision this vocabulary has no business overriding.
  // 单位 is two different words and the record it sits on decides which.
  //
  // On a 菜品 or an inventory line it is a unit of measure — 件 / 箱 / 份 — and that is
  // what this table answered for every field spelled 单位 anywhere. On a 客户档案 it is
  // where the customer works, and a delivered banquet console printed 「单位：件/次/箱」
  // down its customer list; the acceptance review filed it under 「数据语义存在明显生成
  // 痕迹」 beside two other leaks. The label alone cannot separate them — both entities
  // write the bare word — so the owning record answers, which is what `scope` is for.
  //
  // Ordered narrow-to-wide: the compound labels first, then the bare word on a record
  // about a person or an organisation, then the measure reading for everything else. The
  // last one is unchanged, so a 菜品 keeps 件 / 箱 / 份 exactly as before.
  // 法务的两列,键只有律所和法务部写,所以值可以是法务的。法院名是公共事实;当事人在诉讼里
  // 一半是自然人一半是单位,两边各取一半 —— 一列全是人名的「原告」和一列全是公司的「被告」
  // 都在说假话。实测一份律所控制台:客户 / 对方当事人 / 法院 三列 36 格全是 待补充,
  // 而 `客户` 有意不在此表(见下),这两列则本来就该有。
  { keys: ['法院', '仲裁委员会', '审理机关'],
    values: ['北京市朝阳区人民法院', '上海市浦东新区人民法院', '广州市天河区人民法院',
      '深圳市南山区人民法院', '杭州市西湖区人民法院', '成都市武侯区人民法院',
      '南京市鼓楼区人民法院', '武汉市江汉区人民法院'] },
  { keys: ['当事人', '原告', '被告', '被申请人', '相对方'],
    unless: /编号|编码|代码|数量|人数|类型|id\b/u,
    values: ['王丽华', '恒达置业有限公司', '陈志强', '启明科技有限公司', '刘晓敏',
      '云帆网络科技有限公司', '周建国', '鑫源汽车销售有限公司'] },
  { keys: ['客户单位', '工作单位', '所属单位', '单位名称', '往来单位'], values: ORGANISATIONS_ZH },
  { keys: ['单位'], values: ORGANISATIONS_ZH,
    scope: /客户|会员|顾客|人员|员工|联系人|档案|分配|排行|业绩/u },
  { keys: ['单位'], values: ['件', '个', '套', '箱', '次', '份'] },
  { keys: ['规格'], values: ['标准型', '大号', '中号', '小号', '套装', '单件'] },
  // `做法` is a key only a kitchen writes, so it keeps a kitchen's values.
  { keys: ['做法'], values: ['清蒸', '红烧', '爆炒', '白灼', '干煸', '慢炖'] },
  // No `分类 / 类别 / 类型` pattern. It is the most generic key in the table — every
  // industry has one — and a classifier has no value that is true outside its own domain,
  // so this used to answer 热菜 / 凉菜 / 汤羹 for a 检验项目类型 and a 设备类别 alike.
  // `区域` and `厅` went the same way and for the same reason (门诊区域, 候诊厅); what is
  // left is the words only a restaurant floor uses.
  { keys: ['包厢', '雅间', '宴会厅'],
    values: ['牡丹包厢', '兰亭包厢', '临窗雅座', '二楼宴会厅', '露台区'] },
  { keys: ['背景', '底图', '视频', '横幅', 'banner'],
    values: ['首页主视觉', '活动主题图', '实景照片', '品牌宣传图'] },
  // A note field says what happened to *this* record, so the only honest generic value is
  // one about handling rather than about the business: these used to read 客户临时调整用餐
  // 人数 and 等待财务复核订金 on every 备注 in the catalogue, medical records included.
  // `exact` — see `matchesPattern`. Measured on a delivered 自由潜 site: `课时说明` matched
  // the bare key `说明` by substring and its 考证套餐 cards sold courses whose 课时说明 read
  // 「由负责人确认后同步」/「等待复核确认」/「信息由前台补录」 — back-office process language on
  // a consumer price card. `说明`/`描述`/`摘要` are head nouns: 商品描述, 课时说明, 服务说明 and
  // 取消原因 are all descriptions *of something else*, and a sentence about how a record was
  // handled is false about every one of them. So these keys answer only the field that *is*
  // a note, and the compounds fall through — which says nothing, and nothing is what this
  // table honestly knows about a 课时.
  { exact: true,
    keys: ['原因', '备注', '说明', '描述', '摘要', 'note', 'remark', 'memo'],
    values: ['按既定流程处理，无异常', '由负责人确认后同步', '等待复核确认', '信息由前台补录', '临时调整，已通知相关人员'] },
  // The people keys. Widened against the corpus rather than by guessing which words a
  // domain writes: over the 416 packs' 2,634 fillable text fields, 责任人 (69 fields) and
  // 申请人 (53) were the two largest labels this table had nothing to say about, and what
  // it printed instead was 待补充 down a column whose whole job is naming a person.
  //
  // 客户 is deliberately absent. A 客户 is a company as often as a person — 「公司/机构」 is
  // its own label 53 times in the same corpus — and a person's name in an account column is
  // wrong in the product's own voice, which is the defect this table's opening note is
  // about. It keeps falling through.
  //
  // The compounds are safe by position, not by luck: 责任人电话 reaches the 手机/电话
  // pattern because that one is declared above this one, and `find` takes the first match.
  { keys: ['姓名', '联系人', '负责人', '客户名', '人姓名', '医生', '护士', '技师',
    '操作人', '经办人', '审批人', '录入人', '上传人', '编辑者', '接待人',
    '责任人', '申请人', '提交人', '处理人', '跟进人', '报修人'],
    unless: /编号|编码|代码|工号|id\b/u,
    // 与下面 `员工` 家族同一份名单，长度也相同。
    //
    // 两处本来是 6 和 12，而绝大多数人名列的标签是「姓名」不是「员工」——于是一张播了 12 行
    // 的员工表里 陈伟 出现两次、李娜 出现两次，交付回来的原话是「demo 数据很多都是一样的」。
    // 记录轴的取模碰撞：12 条记录配 6 长的池，后 6 行只有工号跟前 6 行不同。
    // 池是供给，行数是需求；把需求压回 6 会让十张列表继续在同一批人名上循环，所以补供给。
    values: ['陈伟', '李娜', '赵敏', '吴昊', '周慧', '孙磊',
      '黄志强', '徐婷', '梁俊杰', '蒋雨薇', '邓浩然', '曹欣怡'] },
  // What a person is hired, scheduled or rostered as.
  //
  // Generic on purpose, and the rule is this file's own: a value may be no more
  // domain-specific than the key that selects it. 职位 is a key every organisation writes —
  // recruitment, rostering, volunteering, field service — so 「高级前端工程师」 would be a
  // recruitment console's answer printed into a hospital's staff table. A 运营专员 reads
  // true in all of them.
  //
  // Measured on a generated HR console: `JobOpening` declares 职位编号 and 职位名称, the
  // seeder had a value for the first and none for the second, and every surface that names
  // a job — the application table's 职位 column included — fell back to printing `JO-0001`.
  //
  // No bare `position`. It is a word about geometry as often as about work, and the corpus
  // says so: the one field it wrongly claimed was a dental chart's 牙位 (`toothPosition`),
  // which would have printed 运营专员 into a column holding tooth numbers. The Chinese keys
  // carry no such ambiguity, and the English half of this table names the job explicitly.
  { keys: ['职位', '岗位', '职务', 'job title', 'jobtitle', 'job role'],
    unless: /编号|编码|代码|id\b/u,
    values: ['运营专员', '项目经理', '技术工程师', '客服主管', '行政助理', '销售顾问'] },
  // Deliberately NOT extended to 地点 (集合地点, 上课地点, 面试地点). Routing those here does
  // remove the 「出行团期3号·集合地点」 echo, but it removes it by printing 「解放大道 66 号」 —
  // a street address this business never gave, on a page a customer would drive to. An
  // invented meeting point is a worse defect than the echo it replaces, and the echo already
  // has an honest fix (absence, or the required-field marker). The values below are already
  // as far as this table goes; they are not a licence to widen the keys that reach them.
  { keys: ['地址', '位置', 'address'],
    values: ['和平路 128 号 3 层', '解放大道 66 号', '滨江东路 9 号裙楼', '中山北路 288 号'] },
  // No `名称 / 标题 / name / title` pattern, and it is the one this rule was written from.
  // It matched more fields than every other pattern combined — including, through the bare
  // English `name`, every `Surname` / `Mother name` / `Spouse name` in a bilingual medical
  // domain, since the person-name pattern above is keyed in Chinese only — and it answered
  // them with a banquet menu. There is no value a bare `名称` can carry that is true in two
  // industries; the entity's own identity (`IDENTITIES` below) is where a nameable record
  // gets a real name, and it is keyed on what the entity *is*.
  // ---------------------------------------------------------------------------
  // Appended, so every rule above still decides first. Measured over the catalogue's
  // 3,236 fillable text fields: the rules above answer 1,484 of them (46%), and the list
  // below is the largest misses in order — 事件 (77 fields) and 动态事项 (28) are the audit
  // trail every product ships, and 「审计日志」 rows were seeded with an empty 事件 column
  // on all of them.
  //
  // Same rule as the identity families: a value has to be true wherever its key matches.
  // Serial-shaped labels (任务号, 工单号, 批次号 — 90 fields between them) are deliberately
  // absent: a serial is `identityFor`'s branch and a fixed list of six would put the same
  // six strings on six different entities, which is what the cross-entity tuple check
  // refuses.
  { keys: ['事件', '动态事项', '操作记录', '操作项'],
    values: ['登录系统', '修改配置', '新增记录', '删除记录', '导出数据', '权限变更'] },
  { keys: ['下一步', '后续动作', '跟进动作'],
    values: ['电话回访', '安排复检', '提交审批', '等待对方确认', '转交负责人'] },
  // A person on a record that is not about them. The people lists above answer 责任人 and
  // 申请人 already; these are the same question asked by five more words.
  { keys: ['预约人', '捐赠人', '宾客', '来访人', '陪同人', '监护人'],
    values: ['吴桐', '许乐', '袁磊', '石岩', '贺鹏', '秦悦'] },
  { keys: ['长者', '老人', '住户', '院民'],
    values: ['张桂芬', '王秀英', '李国强', '刘凤兰', '陈志远', '周淑珍'] },
  { keys: ['供应商', '供货商', '合作方', '厂商'], values: ORGANISATIONS_ZH },
  // 等级 / 级别 is a rank and a rank is the same four words everywhere. Before the
  // domain-flavoured keys below, because 护理等级 and 床位等级 are both ranks first.
  { keys: ['等级', '级别', '星级'],
    values: ['一级', '二级', '三级', '特级'] },
  { keys: ['职责', '岗位职责', '工作内容'],
    values: ['统筹本部门日常事务与人员排班', '负责对外协调与合同审核',
      '负责日常巡检与异常上报', '负责物资申领与库存盘点'] },
  { keys: ['上级', '归属部门', '所属部门'],
    values: ['总经办', '运营中心', '管理委员会', '行政部'] },
  { keys: ['城市', '所在地', '城市名'],
    values: ['杭州', '成都', '武汉', '西安', '南京', '广州'] },
  { keys: ['目的地', '景点'],
    values: ['西湖风景区', '鼓浪屿', '黄山北海', '丽江古城', '敦煌莫高窟'] },
  { keys: ['药品', '药物', '用药'],
    values: ['阿莫西林胶囊', '布洛芬缓释片', '阿托伐他汀钙片', '二甲双胍片', '氯雷他定片'] },
  { keys: ['车牌'],
    values: ['粤A·8H29', '沪B·5T71', '京N·2QF6', '浙C·7K03', '川A·9WD2', '苏E·4R58'] },
  { keys: ['文件名', '附件名'],
    values: ['体检报告.pdf', '服务协议.pdf', '巡检记录.xlsx', '照片存档.zip', '结算清单.pdf'] },
  { keys: ['主题', '标题', '事项名称'],
    values: ['本周工作同步', '设备巡检安排', '服务质量回访', '费用结算确认', '排班调整说明'] },
  // 区域 as a *field*, which the header above deleted a restaurant's list for. Directions
  // are the reading that survives 门诊区域 and 候诊区 as readily as a floor plan.
  { keys: ['区域', '片区', '分区'],
    values: ['东区', '西区', '南区', '北区', '中心区'] },
  // No 客户 key here, and `vocabulary-people-and-jobs.test.mjs` is why: a B2B customer is
  // a company, and a person's name printed down an account column is the product saying
  // something false in its own voice. The 客户 *entity* keeps its identity family, which
  // is a different question — what one record is called, not what this column holds.
  // The serial family, which the note above says was left out and is now in — with one
  // prefix per kind rather than one shape for all of them, because two entities dealt the
  // same six strings is what the cross-entity tuple check refuses. A serial is arbitrary
  // by construction, so these assert nothing about the business; a blank column does.
  { keys: ['工单号', '任务号', '巡检号', '质检号', '缺陷号'],
    values: ['WO-20260031', 'WO-20260032', 'WO-20260033', 'WO-20260034', 'WO-20260035', 'WO-20260036'] },
  { keys: ['订单号', '预约号', '申请号', '复核号'],
    values: ['SO-20260114', 'SO-20260115', 'SO-20260116', 'SO-20260117', 'SO-20260118', 'SO-20260119'] },
  { keys: ['批次号', '轮次号', '班次号', '交班号'],
    values: ['B-20260807', 'B-20260808', 'B-20260809', 'B-20260810', 'B-20260811', 'B-20260812'] },
  { keys: ['档案号', '资产号', '计划号', '读数号', '告警号', '事件号'],
    values: ['R-2026-0071', 'R-2026-0072', 'R-2026-0073', 'R-2026-0074', 'R-2026-0075', 'R-2026-0076'] },
  // 公司, not 机构: 所属机构 is where the server stamps the tenant, and a tenant-scoped
  // role reads nothing when that column holds 宏图科技 instead of the tenant it was bound
  // to. The corpus label this covers is literally 「公司/机构」 (53 fields), which 公司
  // claims on its own.
  { keys: ['公司', '单位名称', '企业名称'], values: ORGANISATIONS_ZH },
  { keys: ['指标', '考核项', '度量'],
    values: ['出勤率', '完成率', '合格率', '满意度', '响应时长', '处理量'] },
  { keys: ['科目', '会计科目'],
    values: ['管理费用', '营业收入', '应收账款', '应付账款', '固定资产', '主营业务成本'] },
  { keys: ['库位', '货位', '仓位'],
    values: ['A区-01', 'A区-02', 'B区-01', 'B区-02', 'C区-01', 'C区-02'] },
  // The last of the frequent block, and where it stops: everything under these appears
  // once or twice in 416 packs, and a list written for one of them is false in the others.
  { keys: ['地点', '场地', '场所', '举办地'],
    values: ['一号活动室', '多功能厅', '培训教室', '户外庭院', '接待大厅'] },
  { keys: ['楼层'], values: ['1楼', '2楼', '3楼', '负一层', '顶层'] },
  { keys: ['国家', '国别'], values: ['中国', '新加坡', '马来西亚', '日本', '德国'] },
  { keys: ['库房', '仓库名'], values: ['中心仓', '分拣仓', '冷藏仓', '备件仓', '退货仓'] },
  { keys: ['周期', '频率', '频次'], values: ['每日', '每周', '每两周', '每月', '每季度'] },
  { keys: ['模板'], values: ['标准模板', '简版模板', '归档模板', '打印模板'] },
  { keys: ['文档', '资料名'], values: ['服务协议', '验收报告', '操作手册', '会议纪要', '巡检记录'] },
  { keys: ['中心名'], values: ['城东服务中心', '城西服务中心', '城北服务中心', '总部中心'] },
  // A vital sign is a reading with a unit, and the reading is the same shape in every
  // clinic there is.
  { keys: ['血压'], values: ['128/82 mmHg', '118/76 mmHg', '135/88 mmHg', '124/79 mmHg'] },
  { keys: ['生命体征'],
    values: ['体温 36.6℃ 脉搏 78 次/分', '体温 36.9℃ 脉搏 82 次/分',
      '体温 37.1℃ 脉搏 88 次/分', '体温 36.4℃ 脉搏 74 次/分'] },
  // The three facts a person's record carries that are not a name, and that this table
  // had nothing to say about. Measured on a delivered 养老 console: `Resident` shipped
  // 性别 = 「性别1」…「性别8」 and 疾病情况 = 「疾病情况1」…「疾病情况8」 — the field's own
  // label with the row number after it, on every row, which is what `echoesLabel` reports
  // and what blocked that run's `fixtures` gate.
  //
  // These clear the rule the header states rather than bending it. 性别 and 血型 are closed
  // sets: every industry that asks writes the same handful of answers, so the value is no
  // more specific than the key. 疾病 / 病情 / 诊断 / 病史 is a key only a health product
  // writes, which is exactly what licenses a health-shaped value — the same licence 血压
  // and 生命体征 above are already using, and the same reason a 菜品 key may carry a dish.
  //
  // 身份证号 is deliberately still absent, and `REGULATED_ID` below is where that decision
  // lives: a national id has a real shape, an invented one misstates it, and the honest
  // answer for that family is the empty column. The 养老 run's 身份证号 column is not a gap
  // in this table.
  { keys: ['性别'], unless: /比例|构成|分布/u, values: ['男', '女'] },
  { keys: ['血型'], values: ['A 型', 'B 型', 'O 型', 'AB 型'] },
  // `unless`, for the reason the 职位名称/职位编号 note above gives: 诊断编号 is a code and
  // the pattern that answers it correctly sits in the neutral table, which is searched
  // after this one.
  { keys: ['疾病', '病情', '诊断', '病史'],
    unless: /编号|编码|代码|id\b/u,
    values: ['高血压', '2 型糖尿病', '冠心病', '慢性阻塞性肺病', '骨质疏松', '脑梗死后遗症'] },
  // A version string is the same four characters in every industry, and 12 fields across
  // the two corpora carry one with nothing to fill it — 版本, 当前版本, SDS 版本,
  // 成本来源版本, 替代的版本, 清单版本号. No label containing 版本 is answered by any
  // pattern today, so this takes nothing from anything.
  { keys: ['版本'], values: ['v1.0', 'v1.2', 'v2.0', 'v2.1', 'v3.0'] },
  { keys: ['角色名', '角色'],
    values: ['系统管理员', '运营专员', '财务主管', '部门经理', '审核员'] },
];

// The label to match on, plus the field name as a fallback for a label that says nothing
// (`AppID` is a label; `appId` is the name and carries the same signal).
// `language` is the product's own, from `CONTRACT.locale` — not a preference. A value in a
// language the product does not speak is wrong however plausible it is in its own, which
// is the half of the 佛跳墙 defect that had nothing to do with the industry: the whole
// table was Chinese and nothing asked. Only the two languages this file actually holds
// are offered; every other locale gets `NEUTRAL_PATTERNS` and then the identity-anchored
// fallback, and that gap is closed by writing a table, not by pretending.
// 葡萄牙语。写这张表的理由就在上面那句「that gap is closed by writing a table, not by
// pretending」——在它存在之前,`BY_LANGUAGE` 只有两条,而已落盘的 68 份契约里
// **35 份(51%)** 用的是别的语言,其中 `pt` 占 14 份,是非中英里最大的一块。
// 那些产品的每一个自由文本列要么落到中性兜底(编码、日期),要么落到身份占位符,
// 于是 `fixture-quality` 报「seed values are not in the language this product speaks」
// 并把整轮 `fixtures` 判 blocked —— 种子只能人工写,实测两次都是这么过来的。
//
// 取值遵守这个文件既有的两条纪律:电话用文档保留段(`+55 11 5550-xxxx`),不发明打得通的
// 号码;每一条都是这门语言里自然的说法,而不是把中文表直译过去。
const PATTERNS_PT = [
  // 葡语的「谁」列。同 PATTERNS_EN 的 roles 条:一个标着 责任人/联系人/经办人 的列在任何行业里
  // 都装着一个人。`generic`,所以它不压过带头名词的复合标签(见 `vocabularyValue`)。
  // 不收裸 `nome`:它是产品、服务、分类的标识列的常用名,一个人名放进去就是 佛跳墙 那一类错。
  // `autor` 也不收 —— 它是 `autorização` 的前缀。
  { generic: true,
    keys: ['responsável', 'responsavel', 'contato', 'solicitante', 'atendente', 'representante',
      'aprovado por', 'registrado por', 'criado por', 'cadastrado por', 'atendido por'],
    values: ['Ana Beatriz Souza', 'Carlos Eduardo Lima', 'Mariana Ribeiro', 'João Pedro Alves',
      'Fernanda Castro', 'Rafael Nogueira'] },
  { keys: ['telefone', 'celular', 'whatsapp', 'phone', 'mobile', 'tel'],
    values: ['+55 11 5550-0137', '+55 11 5550-0182', '+55 21 5550-0264', '+55 31 5550-0319'] },
  { keys: ['unidade', 'unid', 'unit'],
    values: ['peça', 'conjunto', 'caixa', 'pacote', 'unidade', 'fardo'] },
  { keys: ['especificação', 'tamanho', 'variação', 'spec', 'size'],
    values: ['Padrão', 'Grande', 'Médio', 'Pequeno', 'Kit', 'Único'] },
  { exact: true,
    keys: ['observação', 'observações', 'descrição', 'motivo', 'resumo', 'nota'],
    values: [
      'Aguardando conferência da equipe responsável.',
      'Registrado durante a visita técnica desta semana.',
      'Cliente solicitou revisão do prazo combinado.',
      'Conferido e liberado sem pendências.',
    ] },
  { keys: ['cargo', 'função', 'job title', 'jobtitle'],
    values: ['Analista', 'Coordenadora', 'Supervisor', 'Gerente de operações', 'Assistente'] },
  { keys: ['endereço', 'logradouro', 'address'],
    values: ['Rua das Acácias, 120', 'Av. Paulista, 1578', 'Rua Sete de Setembro, 45',
      'Av. Beira-Mar, 302'] },
  { keys: ['cidade', 'município', 'city'],
    values: ['São Paulo', 'Belo Horizonte', 'Curitiba', 'Recife', 'Porto Alegre'] },
  { keys: ['fornecedor', 'fornecedores', 'parceiro', 'supplier'],
    values: ['Distribuidora Aurora', 'Comercial Ipê', 'Suprimentos Vale Verde', 'Atacado Bandeirantes'] },
  { keys: ['departamento', 'setor', 'área'],
    values: ['Operações', 'Financeiro', 'Comercial', 'Manutenção', 'Recursos Humanos'] },
  { keys: ['nível', 'categoria', 'classificação'],
    values: ['Básico', 'Intermediário', 'Avançado', 'Prioritário'] },
  { keys: ['próximo passo', 'ação', 'providência'],
    values: ['Confirmar com o responsável', 'Agendar visita de retorno',
      'Enviar orçamento revisado', 'Encerrar o atendimento'] },
];

// 土耳其语。`tr` 在已落盘的 68 份契约里占 9 份,是非中英里第二大的一块(pt 之后)。
//
// `birim` 是这门语言里最容易撞的键:它既是「单位(个/箱)」也是「部门」的常用说法。
// 两条都收会让一个部门列被填成「adet」。所以计量那一条只认 `adet`/`ölçü`/`unit`,
// 部门那一条只认 `departman`/`bölüm` —— 宁可少答一列,不能答错一列。
const PATTERNS_TR = [
  // 土耳其语的「谁」列,同上一条 pt 的理由。不收裸 `ad`/`isim`:「Ürün Adı」是产品名。
  { generic: true,
    keys: ['sorumlu', 'yetkili', 'ilgili kişi', 'kaydeden', 'onaylayan', 'temsilci', 'danışman'],
    values: ['Ayşe Yılmaz', 'Mehmet Kaya', 'Zeynep Demir', 'Emre Şahin', 'Elif Çelik', 'Burak Aydın'] },
  { keys: ['telefon', 'cep', 'gsm', 'phone', 'mobile', 'tel'],
    values: ['+90 555 000 0137', '+90 555 000 0182', '+90 532 000 0264', '+90 533 000 0319'] },
  { keys: ['adet', 'ölçü birimi', 'unit'],
    values: ['adet', 'takım', 'kutu', 'paket', 'koli'] },
  { keys: ['ebat', 'boyut', 'beden', 'varyant', 'size'],
    values: ['Standart', 'Büyük', 'Orta', 'Küçük', 'Set', 'Tekli'] },
  { exact: true,
    keys: ['açıklama', 'not', 'notlar', 'gerekçe', 'özet'],
    values: [
      'Sorumlu ekibin kontrolü bekleniyor.',
      'Bu haftaki saha ziyaretinde kaydedildi.',
      'Müşteri teslim tarihinin gözden geçirilmesini istedi.',
      'Kontrol edildi, eksik bulunmadı.',
    ] },
  { keys: ['unvan', 'görev', 'pozisyon', 'job title', 'jobtitle'],
    values: ['Analist', 'Koordinatör', 'Süpervizör', 'Operasyon Müdürü', 'Asistan'] },
  { keys: ['adres', 'address'],
    values: ['Atatürk Cad. No:120', 'İstiklal Sok. No:45', 'Cumhuriyet Mah. 7. Sokak No:12',
      'Sahil Yolu No:302'] },
  { keys: ['şehir', 'il', 'city'],
    values: ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya'] },
  { keys: ['tedarikçi', 'tedarikci', 'satıcı', 'supplier'],
    values: ['Aurora Dağıtım', 'Ipek Ticaret', 'Yeşil Vadi Tedarik', 'Bandırma Toptan'] },
  { keys: ['departman', 'bölüm'],
    values: ['Operasyon', 'Finans', 'Satış', 'Bakım', 'İnsan Kaynakları'] },
  { keys: ['seviye', 'kategori', 'sınıf'],
    values: ['Temel', 'Orta', 'İleri', 'Öncelikli'] },
  { keys: ['sonraki adım', 'aksiyon', 'yapılacak'],
    values: ['Sorumluyla teyit et', 'Yeni ziyaret planla', 'Güncel teklifi gönder',
      'Kaydı kapat'] },
];

const BY_LANGUAGE = { zh: PATTERNS_ZH, en: PATTERNS_EN, pt: PATTERNS_PT, tr: PATTERNS_TR };

// The languages this file holds a table for. Exported because `fixtures.mjs`'s
// `vocabularyLanguage` decides which locales get a vocabulary at all, and it used to spell
// the answer out as `zh` and `en` — so the pt/tr tables above compiled, passed their own
// tests, and were never reached by a single seeded record: a pt-BR product still shipped
// 「Membro No. 1」 on every row. One list, owned here, read there.
export const VOCABULARY_LANGUAGES = Object.freeze(Object.keys(BY_LANGUAGE));

// A label that names its own language, answered in a language this file does not hold.
//
// `Arabic name / الاسم بالعربية` matches the `name` key, and the English table answered it
// with `Daniel Okafor` — an English name in a column whose heading says the value is in
// Arabic. That is the 佛跳墙 defect one step smaller: confidently wrong, and wrong in the
// product's own voice. There is no Arabic table to answer it with, so it is refused and
// falls through to the identity-anchored placeholder, which reads as a placeholder. Same
// asymmetry the photo library states: an unmatched subject must degrade to something that
// asserts nothing.
const LANGUAGE_QUALIFIED = [
  { language: 'ar', keys: ['arabic', '阿拉伯'] },
  { language: 'zh', keys: ['chinese', 'mandarin', '中文', '汉语', '中英'] },
  { language: 'en', keys: ['english', '英文', '英语'] },
  { language: 'ja', keys: ['japanese', '日文', '日语'] },
  { language: 'ko', keys: ['korean', '韩文', '韩语'] },
  { language: 'fr', keys: ['french', '法文', '法语'] },
  { language: 'es', keys: ['spanish', '西班牙文', '西班牙语'] },
  { language: 'ru', keys: ['russian', '俄文', '俄语'] },
];

// Substring by default, whole-label for a pattern that says `exact`.
//
// Substring is the right default: `联系人手机` should reach the `手机` pattern, and a table
// keyed on head nouns would have to enumerate every qualifier any industry writes. The one
// family it is wrong for is the handling note, because there the key *is* the head noun and
// the qualifier changes what the field holds — `课时说明` is a description of the lesson
// hours, not a note about how the record was processed. `exact` says so for that family and
// leaves every other pattern matching the way it did.
//
// The label and the name are tested separately, and neither is tested against the joined
// haystack, or `exact` would never fire: `课时说明 lessonhours` contains neither key whole.
// Brackets and their contents are stripped first so that `备注（选填）` and `Notes (optional)`
// are still the note field they read as.
// 去掉括注与分隔符后的标签本体，`exact` 与 `tail` 两条匹配共用。
const bareLabel = text => text
  .replace(/[（(\[【][^）)\]】]*[）)\]】]/gu, '')
  .replace(/[\s:：*＊]/gu, '')
  .trim();

function matchesPattern(pattern, label, name, haystack) {
  // A head noun that a qualifier turns into an identifier. 职位名称 is a job title and
  // 职位编号 is a code, and substring matching cannot tell them apart: both contain 职位,
  // and the `编号` pattern that would answer the second correctly sits in the neutral table,
  // which is searched *after* this one. Without this, adding a key for any head noun that
  // also gets numbered fills its own code column with prose.
  //
  // Only the patterns that name it pay for it; `exact` families never needed it, and every
  // pattern written before this one behaves exactly as it did.
  if (pattern.unless && pattern.unless.test(haystack)) return false;
  // 整标签锚定的第三档，在 `exact`(整个标签就是这个词) 与子串(出现在任何位置)之间：这个词
  // 必须是标签或字段名的**结尾**，也就是它的中心词。
  //
  // 它是量出来的，不是谨慎写出来的。末尾那几族(类型/范围/结果/目标/说明)按子串匹配时，
  // 语料上把 `目标受众` 和 `目标平台` 答成了「按期完成交付」、把 `问题与决策范围` 答成了
  // 「平台级」——三处都是这个词做**定语**而不是中心词。改成词尾锚定后这三处退回标记，
  // 而 `服务类型` / `排放范围` / `活动目标` 这些真正以它结尾的一个不少。
  if (pattern.tail) {
    return pattern.keys.some(key => bareLabel(label).endsWith(key) || bareLabel(name).endsWith(key));
  }
  if (!pattern.exact) return pattern.keys.some(key => haystack.includes(key));
  return pattern.keys.some(key => bareLabel(label) === key || bareLabel(name) === key);
}

// Which pattern a field will draw from, and how many values that pattern holds.
//
// Both halves are the caller's business, and until this existed neither was askable. The
// index a caller passes is taken modulo `pattern.values.length`, so two fields drawing from
// one pattern read the identical value on every record whenever their offsets differ by a
// multiple of that length — and the offset `fixtures.mjs` was passing is a field's rank
// among its own *type family*, a number with no relation to any pool's size. Measured on a
// 44-entity console, all three from the same arithmetic:
//
//   SalesPerformanceView 客户姓名 / 销售姓名   slots 13, 7   diff 6   name pool 6
//   ReservationOrder     客户姓名/性别 / 接待人  slots 23, 11  diff 12  name pool 6
//   Tenant               内容字体颜色 / 类型颜色  slots 6, 34   diff 28  colour pool 4
//
// Each pair read one value on every one of its records, and the fixtures gate reported
// them as "one value copied into two fields" — correctly. The offset has to be counted
// within the pattern, which is what these let a caller do.
function patternFor(field, language) {
  const label = String(field?.label ?? '').toLowerCase();
  const name = String(field?.name ?? '').toLowerCase();
  const haystack = `${label} ${name}`;
  if (!haystack.trim()) return undefined;
  // The one question this table answers from the *declared type* rather than the label.
  //
  // The header above says types say nothing and the label is what says what a field holds,
  // and for 54 measured fields that is exactly right — every one of them, phone numbers and
  // times included, is declared `text`. But that rule has a boundary it never stated: the
  // label is the best evidence only when there is no declaration to read. A column declared
  // `date` / `datetime` / `createdTime` is not a guess about what it holds, it is a contract,
  // and `'07:00'` is not a value of that type. Measured on a delivered console, `submittedAt`
  // is declared `createdTime` and the whole column read `'07:00'`: the page renders, and
  // every update answers 400. That is not a value that reads like a mock, it is a broken form.
  //
  // And the distinction is already settled on the type side of this same repository —
  // `prd-draft.mjs`'s `DRAFT_DATETIME` types 提交时间 as `datetime` and names that example in
  // its own note, calibrated against the corpus's 11,073 self-declared labels. Nothing here
  // is undecidable; the two sides were reading one word out of two vocabularies. So this
  // reads the *conclusion* that side already reached and wrote into the contract, rather than
  // restating its label rules here — a second copy of a date word list is the drift that
  // produced the disagreement in the first place, and this file has no business owning one.
  //
  // Narrow on purpose, and both halves matter:
  //   - only the `clock` families yield. A 负责人 declared `date` still gets a person; this
  //     is not "skip the vocabulary on dated columns".
  //   - only a *declared* date family vetoes. A genuine wall-clock column — 营业时间 and
  //     出发时间 declared `text`, 预约时段 declared `select`, 开始时段 declared `time` — keeps
  //     its clock string, because the veto is keyed on the declaration and not on the word.
  //     `time` is deliberately absent below: a `time` column holds a time of day, which is
  //     what these pools hold.
  // Corpus (416 packs, 11,325 fields): 489 date-family fields stop reading as a clock
  // (`createdTime` 381, `date` 82, `datetime` 26) and the 65 that genuinely are clocks are
  // untouched. A yielded field falls through to the identity-anchored placeholder here and
  // to `fixtures.mjs`'s own date band when that generator has a branch for the type, which
  // is the documented behaviour for a pattern with nothing honest to say.
  const declared = String(field?.type ?? '').toLowerCase();
  const clockVetoed = DECLARED_MOMENT.has(declared);
  // What the record is, for the handful of keys whose meaning the field alone cannot fix.
  // Absent on a probe that carries no owner, and a pattern with no `scope` never reads it.
  const scope = `${field?.ownerLabel ?? ''} ${field?.ownerEntity ?? ''} ${haystack}`;
  for (const qualified of LANGUAGE_QUALIFIED) {
    if (qualified.language === language) continue;
    if (qualified.keys.some(key => haystack.includes(key))) return undefined;
  }
  return [...(BY_LANGUAGE[language] ?? []), ...NEUTRAL_PATTERNS]
    .find(pattern => !(pattern.clock && clockVetoed)
      && (!pattern.scope || pattern.scope.test(scope))
      && matchesPattern(pattern, label, name, haystack));
}

/**
 * A stable key for the pattern this field draws from, or `undefined` for a field that
 * draws from none. Two fields sharing a key share a pool and must not share an offset.
 */
export function vocabularyPattern(field, language = 'zh') {
  const label = String(field?.label ?? '').trim();
  const pattern = patternFor(field, language);
  // Mirrors `vocabularyValue`'s own order below, and must keep mirroring it: a route that
  // produces a value this cannot name is a pool `vocabularySlots` never numbers, and two
  // fields on it read the identical string on every record with every gate upstream green.
  if (!pattern || pattern.generic) {
    const headNoun = NAME_SUFFIX.exec(label);
    const head = headNoun ? (headNoun[1] ?? headNoun[2]) : null;
    const byHead = head ? identityFamilyKey(head, language) : undefined;
    if (byHead) return byHead;
  }
  if (pattern) return { key: pattern.keys.join('|'), size: pattern.values.length };
  if (/^(?:名称|名字|name)$/iu.test(label)) {
    return identityFamilyKey(String(field?.ownerLabel ?? ''), language);
  }
  // `serialFor` is keyed on the label's own hash, so two labels cannot deal one string —
  // it needs no slot and claims no pool.
  //
  // Last, mirroring `valueForField`'s own order: the required-field fallback families at the
  // end of this file are a pool like any other, and two fields standing on one of them have
  // to be numbered apart. See `requiredFallbackPattern`.
  return requiredFallbackPattern(field, language);
}

// `<noun>名称` is the noun's own name written as a field, and the noun is on the label.
//
// The single largest remaining class after the tables above: 项目名称, 服务名称, 产品名称,
// 备件名称, 产线名称, 酒店名称 — about 150 fields across the catalogue, every one of them
// asking for a name this file may already hold under `IDENTITY_FAMILIES`. A table would
// have to repeat every one of those lists under a second key; delegating reuses the same
// supply, so a family added for an entity answers the field on the next record over.
//
// Only after every pattern has declined: 供应商名称 is an organisation and already
// answered above, and this must not take it. And only with a head noun left over — a bare
// `名称` names the *entity*, which is `identityFor`'s question and not this one.
// `<head>名称` and `<head> name` — the same compound in both languages.
//
// The English half was missing, and the bare `name` key in the roles pattern above is a
// *substring* match, so it claimed every one of them and answered with a person: a
// delivered console filled `Supplier name`, `Test name` and `Template name` with
// `Amelia Ross`. The head noun is right there in the label and already has a family —
// `supplier` resolves to the supplier pool, `test` to a result id, `dish` to a dish — so
// this is not a new judgement, it is the Chinese rule minus its language.
//
// Corpus check before widening: 11 distinct `<head> name` labels across the 416 packs, and
// the head resolves for exactly one of them (`Client name`, a person either way). So this
// changes nothing that ships today and everything on the derived English domains that are
// the actual path — where `Patient name` also stops being the generic pool and starts
// being a patient.
const NAME_SUFFIX = /^(.{2,10}?)(?:名称|名字)$|^(.{2,20}?)\s+names?$/iu;

// A field that holds a reference rather than a fact. 336 of the catalogue's 3,236 text
// fields are shaped this way — 工单号, 批次号, 事件号, 档案编号, Slug, code — across 197
// distinct labels, which is the single largest coverable block left after the tables
// above and the one no table can hold: every industry spells its own.
//
// A serial says nothing about the business, which is exactly why it can be generated
// where a name cannot: 「R-2026-0074」 asserts only that this record has an identifier,
// and a blank column asserts that the product failed to load one.
//
// The digits come from the label, so two entities carrying 工单号 and 批次号 do not deal
// the same strings — `validateFixturePlan` keys every record by its whole tuple and
// refuses two entities that collide.
const SERIAL_LABEL = /(?:号|编码|编号|序列|流水)$|\b(?:code|no|number|slug|ref)$/iu;
// …and the identifiers that have a real shape, which a made-up one would misstate. A
// national id is 18 characters, a bank card is 16-19, and a plate is answered above; the
// honest answer for the rest of this family is the empty column `valueForField` already
// gives, because these are also the fields a demo has no business inventing.
const REGULATED_ID =
  /(身份证|护照|社保|医保|银行卡|银行账|税号|统一社会信用|营业执照|驾驶证|军官证|港澳|台胞)/u;

// One lap further round a `unique` pool, written into the value's own trailing digits so
// the result still reads as the code it is. Zero-padded to the width the pool authored, so
// `021` becomes `022` and not `22`; a lap that overflows the width simply gets wider, which
// is a longer code rather than a wrong one.
function cycledSerial(value, lap) {
  if (lap <= 0) return value;
  const text = String(value);
  if (!/\d/u.test(text)) return text;
  return text.replace(/(\d+)(?!.*\d)/su, digits => String(Number(digits) + lap).padStart(digits.length, '0'));
}

function serialFor(label, index) {
  let hash = 0;
  for (const character of label) hash = (hash * 31 + character.codePointAt(0)) % 8999;
  const serial = 1000 + ((hash + index * 7) % 8999);
  return `${new Date().getFullYear()}-${serial}`;
}

// 一个**文本**列叫「邮箱」。类型是 `email` 的列平台无条件不入库(`demo-fixtures.ts` 的字段级
// 剥离),所以要在演示里看得见邮箱的作者会把它声明成 `text` —— 这是 `email-phone-seeds-stripped`
// 记下的正确做法。然后这一列落到 `待补充`:上面那条「刻意没有邮箱家族」的注释拒绝的是**发明
// 可达的联系方式**,而一个锚在记录自己身份上的 `candidate03@mail.test` 什么都没发明 ——
// `.test` 是 RFC 2606 保留域,一封信都发不出去,和 `555` 号码是同一种诚实。实测一份 HR 交付:
// 五个实体的邮箱列共 60 格 `待补充`,渲染在表格、详情和编辑表单里。
// 本地部分取字段名去掉 email 后的词(`candidateEmail` → `candidate`),没有就取所属实体名;
// `@example.com` 不用 —— forge 的 `fixture-integrity` 把它记作占位签名。
const EMAIL_LABEL = /邮箱|电子邮件|邮件地址|e-?mail/iu;
function emailValue(field, index) {
  const own = String(field?.name ?? '').replace(/e-?mail|address|addr/giu, '').replace(/[^A-Za-z]/gu, '').toLowerCase();
  const local = own || String(field?.ownerEntity ?? '').replace(/[^A-Za-z]/gu, '').toLowerCase() || 'contact';
  return `${local}${String(index + 1).padStart(2, '0')}@mail.test`;
}

export function vocabularyValue(field, index, language = 'zh') {
  const label = String(field?.label ?? '').trim();
  if (EMAIL_LABEL.test(`${label} ${field?.name ?? ''}`)
    && !/^(?:email|phone)$/iu.test(String(field?.type ?? ''))) {
    return emailValue(field, index);
  }
  const pattern = patternFor(field, language);
  // A `<head> name` compound outranks the *generic* pattern and nothing else.
  //
  // The roles pattern keys on the substring `name`, so it claimed `Supplier name` and
  // `Test name` before anything asked what a supplier or a test is, and answered both with
  // a person. The head noun is in the label and already has a family. But it must not
  // outrank a pattern that named the whole label: `单位名称` has its own key, and letting
  // its head `单位` win turns an employer column into a different employer column for no
  // reason -- which is what the first cut of this did, and what
  // `record-word-sense.test.mjs` caught.
  //
  // Guarded twice over, so this can only ever replace a generic answer with a specific one:
  // the pattern has to be the generic one, and the head has to resolve. `Printer name` and
  // `Full name` resolve to nothing and keep the person they had.
  if (!pattern || pattern.generic) {
    const headNoun = NAME_SUFFIX.exec(label);
    const compoundHead = headNoun ? (headNoun[1] ?? headNoun[2]) : null;
    const byHead = compoundHead
      ? identityValue(compoundHead, index, language,
        identityFamilyKey(compoundHead, language)?.key ?? compoundHead)
      : undefined;
    if (byHead !== undefined) return byHead;
  }
  if (pattern) {
    const value = pattern.values[index % pattern.values.length];
    // See the `unique` pool above. The lap count moves the value's own trailing number, so
    // the shape is the one the pool authored (`GBJD-021` -> `GBJD-022`) and the first lap
    // is byte-identical to what this returned before — a widened pool rather than a
    // different one.
    return pattern.unique ? cycledSerial(value, Math.floor(index / pattern.values.length)) : value;
  }
  // `<noun>名称` delegates to the noun's family; a bare 名称 delegates to the entity's own,
  // which is what the column is actually about — `ownerLabel` is on the probe already, for
  // the scoped patterns above.
  // The compound was already tried above; what is left here is the bare `名称` / `name`,
  // which delegates to the entity rather than to a head noun it does not have.
  const named = (/^(?:名称|名字|name)$/iu.test(label)
      ? identityValue(String(field?.ownerLabel ?? ''), index, language)
      : undefined);
  if (named !== undefined) return named;
  if (SERIAL_LABEL.test(label) && !REGULATED_ID.test(label)) return serialFor(label, index);
  return undefined;
}

// The identity of a record — the value in the primary column, on every page, in every
// card title. `identityFor` produces `${label}${n}号` (菜品1号, 员工1号), which is unique,
// clears every gate, and is the single most visible piece of generated text in the
// product: a 54-page console reads as a mock from the first column alone, whatever the
// other fields say.
//
// Keyed on the *entity's* label, not a field's, and deliberately short lists: an entity
// with more records than its list has values falls back to the counter form rather than
// repeating an identity, because two records sharing an identity is a defect
// (`fixture-integrity`'s own repeat check) where a dull identity is only dull.
const IDENTITIES_ZH = [
  // 一件卖的东西。这一族到今天为止是**空的** —— 于是每个零售、电商、进销存、POS 领域的主实体
  // 都拿到 `产品1号`，而它的 `产品名称` 一列拿到「待补充」：`NAME_SUFFIX` 把 `<head>名称` 委派给
  // head 自己的族，head 是 `产品`，族不存在，委派落空，而一个 `required` 的自由文本没有别的
  // 答案可给。实测一台产品管理台账：8 张卡片的标题全是「待补充」，详情页的产品名称也是，
  // 列表第一列因此对读者不说任何事。
  //
  // 整标签匹配，不是 `keys` 的子串匹配 —— 这一条是标定出来的，不是谨慎写出来的。子串版本在
  // 1,157 个语料实体标签上认到 23 个、改投 4 个，而那 23 个里有 `产品服务申请`、`商品购买请求`、
  // `物料领用`、`Item Grant`、`金融产品等待名单`：它们都不是货，给它们发一个商品名比留着
  // `产品服务申请1号` 更糟 —— 后者只是无趣，前者是错的。改投的 4 个（`产品报价与订单任务` 从
  // 任务族被抢走）同理。整标签版本在语料上认 2 个、改投 0 个，而它真正服务的是 `derive` 那条路：
  // 一个作者写下的货品实体，标签就叫「产品」或「商品」。
  //
  // 值刻意跨行业：一个 SKU 可以是五金、日用、服饰或电子，写成任何一个行业的目录都会让另外三个
  // 行业的产品读起来像串了台 —— `套餐` 那一条上面写的是同一个理由。名字带规格，因为一个商品的
  // 名字在真实目录里就是「品类 + 规格」，而不是一个光秃秃的词。
  { test: /^(?:产品|商品|货品|物料|单品|库存商品|商品档案|产品档案|products?|items?|goods|merchandise|skus?|inventory items?)$/iu,
    values: ['素色棉质圆领衫 M', '不锈钢保温杯 500ml', '桌面收纳盒 三层', '无线蓝牙鼠标 静音款',
      '亚麻抱枕套 45cm', '陶瓷马克杯 对装', '便携折叠伞 八骨', '硅胶厨房铲 耐热',
      '棉柔抽纸 三层 12包', '铝合金笔记本支架', '玻璃密封罐 1L', '记事本 A5 方格'] },
  { keys: ['菜品', '餐品', 'dish', 'menuitem'],
    values: ['金牌佛跳墙', '蟹粉狮子头', '荷香糯米鸡', '古法葱烧参', '菌汤浸时蔬', '陈皮红豆沙',
      '松茸炖乌鸡', '话梅小番茄', '黑椒和牛粒', '桂花酒酿圆子', '酥皮虾多士', '清蒸东星斑'] },
  // `套餐` is written by a clinic (体检套餐) and a carrier (流量套餐) as readily as by a
  // banquet hall, so the values are the shape of a package rather than one industry's.
  { keys: ['套餐', '套系', 'package', 'combo'],
    values: ['基础套餐', '标准套餐', '尊享套餐', '家庭套餐',
      '双人套餐', '商务套餐', '轻享套餐', '季度套餐', '年度套餐', '升级套餐', '入门套餐', '旗舰套餐'] },
  { keys: ['员工', '职员', '人员', 'staff', 'employee'],
    values: ['陈伟', '李娜', '赵敏', '吴昊', '周慧', '孙磊',
      '黄志强', '徐婷', '梁俊杰', '蒋雨薇', '邓浩然', '曹欣怡'] },
  // An organisation only where the words say organisation. Checked before the customer
  // family below, which would otherwise take 客户单位 on its first key.
  { keys: ['单位', '公司', '企业', '商户', '集团'], values: ORGANISATIONS_ZH },
  // People, not a mix of people and companies.
  //
  // The list used to alternate the two -- 宏图科技, 徐女士, 锦程贸易, 王先生 -- so that a
  // B2B account list and a consumer one would each find something plausible in it. What
  // it actually guarantees is that *both* get something implausible, on every other row:
  // a delivered fitness studio's six 客户 came out as 宏图科技 / 徐女士 / 锦程贸易 /
  // 王先生 / 海通置业 / 刘女士, and an acceptance review filed the company names as
  // 「演示数据严重污染」. The mix was the defect, not either half of it.
  //
  // People is the safe default because the two readings are not symmetric: a sole trader
  // is a plausible customer of a wholesaler, and 宏图科技 is not a plausible client of a
  // personal trainer. Measured over the 416-pack corpus, 33 entities reach this family
  // through an identity field whose own label already says person -- 预约人, 家长称呼,
  // Nom de contact, Contact name -- and every one of them was a coin flip away from a
  // company name standing in for somebody who booked an appointment.
  { keys: ['客户', '会员', '顾客', 'customer', 'client'],
    values: ['徐雅琴', '王建国', '刘晓萌', '陈志远', '林淑华', '周立诚',
      '钱昱杰', '孙梦琪', '韩志明', '许静怡', '邹天成', '贾丽华'] },
  // `时段` and `period` dropped: an accounting 期间 and a duty 时段 are not meal services.
  { keys: ['餐段'], values: ['早餐', '午市', '下午茶', '晚市', '夜宵',
      '早市', '午茶', '傍晚场', '宵夜场', '全日供应', '节庆特供', '周末早午餐'] },
  // `区域` / `厅` / `area` dropped for the same reason as the field-level pattern above.
  { keys: ['桌台', '包厢', '餐区', 'table'],
    values: ['大堂东区 A12', '二楼宴会厅', '牡丹包厢', '临窗雅座 B03', '露台区 C07',
      '一楼散台 D05', '兰亭包厢', '紫竹包厢', '三楼多功能厅', '吧台区 E01', '半开放卡座 F09', '户外草坪区'] },
  { keys: ['宴会', 'banquet'],
    values: ['林陈婚宴', '宏图年会', '周岁答谢宴', '谢师宴', '乔迁喜宴',
      '张李订婚宴', '百日宴', '金婚纪念宴', '商会答谢宴', '新品发布晚宴', '校友返校宴', '开业庆典宴'] },
  // A topic line, and it has to sit above the settlement family below.
  //
  // `identityFor` matches the identity field's own label *and* its identifier, and in a
  // Chinese product the identifier is English -- so `主题 / subject` was tested against a
  // table in which the bare English word `subject` meant an accounting 科目. A delivered
  // fitness console's 客户留言与咨询 shipped its six message titles as 现金结算, 对公转账,
  // 会员储值, 第三方支付, and then -- the settlement list being four long -- fell through
  // to the entity label and titled the last two 王先生 and 海通置业. Eight corpus entities
  // reach the same key the same way (SupportCase, Activity, Outreach, CustomerInquiry,
  // all with a `主题 / subject` primary field).
  //
  // Removing the key alone would leave the fall-through, which is how a person's name
  // becomes a message title: the entity label 客户留言与咨询 matches 客户. So the topic
  // gets a family of its own instead, and the values stay deliberately domain-free --
  // a gym, a clinic and a booking platform all ask these six things.
  // Keys the *field* can carry, not the entity. `留言` and `咨询` were in this list for
  // one round and measured as a regression on the corpus: `MemorialComment` is labelled
  // 悼念留言 and its identity field is 留言人姓名, so the entity-label fall-through handed
  // a commenter's name slot the value 「资料补充说明」 -- the same defect this family was
  // added to fix, pointing the other way. A topic word is 主题, and that is all.
  { keys: ['主题', 'subject', 'topic'],
    values: ['预约时间调整', '服务内容咨询', '收费标准询问', '账户信息变更', '服务体验反馈', '资料补充说明',
      '优惠活动咨询', '退款进度查询', '发票开具申请', '服务时间确认', '投诉处理跟进', '会员权益说明'] },
  // 「科目」从这一族里摘掉了。它是一个会计词(预算科目、费用科目),不是一种结算方式,而语料上
  // 它**唯一**匹配到的实体正是 `预算科目` —— 于是那张表的第一列被发成了「现金结算」「对公转账」。
  // 摘掉不影响这一族的其余部分:语料里 5 个含「结算」的实体(医保结算、房东结算、费用结算、
  // 结算单、结算批次)全部经由「结算」这个键命中,一个都不靠「科目」。
  { keys: ['结算', 'settlement'],
    values: ['现金结算', '对公转账', '会员储值', '第三方支付',
      '微信支付', '支付宝', '银行卡结算', '挂账结算', '预付款抵扣', '积分抵扣', '混合支付', '月结结算'] },
  // Measured, then narrowed twice. 训练 was never in this list -- it reaches 员工训练 in a
  // corpus that also writes 培训 -- and both 动作 and `movement` were, until the corpus
  // answered: 动作 matched `处置动作` on an IT incident runbook and `movement` is what an
  // `InventoryMovement` is called. A generic word for "a thing that was done" is not a key
  // for this domain, whatever it means in a gym.
  //
  // What is left names the domain and only it. A delivered fitness console titled every row
  // of the client's own plan 「练习1号」 / 「每日训练项1号」 -- the counter fallback saying it
  // had no key for the one noun the product is about.
  { keys: ['练习', '训练项', 'exercise', 'workout'],
    values: ['杠铃深蹲', '平板卧推', '硬拉', '引体向上', '哑铃肩推', '俯身划船',
      '高位下拉', '腿举', '臂屈伸', '农夫行走', '壶铃摆动', '箭步蹲'] },
  { keys: ['任务', '工单', 'task', 'ticket'],
    values: ['流程节点确认', '单据复核', '客户回访确认', '设备巡检', '资料归档',
      '现场勘查', '材料准备', '进度同步', '质量抽检', '安全检查', '交付验收', '异常复盘'] },
  { keys: ['活动', '方案', 'campaign'],
    values: ['中秋预售专案', '会员唤醒计划', '季度主推方案', '企业客户招商',
      '双十一大促', '新客首单礼', '老客回馈周', '门店开业推广', '年终答谢会', '异业合作专场', '社群裂变计划', '品牌联名活动'] },
  // The second pass over this table, added after measuring: 16 of 43 entities still fell
  // through to `${label}${n}号`, and they were not obscure ones — 预订订单 and 经营驾驶舱
  // are on the home page. What they have in common is that the first pass was written
  // from the *domain* (dishes, staff, banquets) and these are the operational records
  // around it: orders, receipts, configurations, reports. A vocabulary written from what
  // a business sells will always miss what it runs on.
  { keys: ['订单', '预订', '单据', 'order', 'booking'],
    values: ['OD-20260812-014', 'OD-20260815-027', 'OD-20260819-006', 'OD-20260823-031', 'OD-20260826-018', 'OD-20260827-042',
      'OD-20260901-009', 'OD-20260903-022', 'OD-20260905-035', 'OD-20260908-011', 'OD-20260911-047', 'OD-20260914-003'] },
  // Who the money went to. Measured over the 416-pack corpus before it was added: seven
  // entities are keyed by a 供应商 / 供应商名称 identity field and **six of them fell
  // through to 「供应商1号」** — the seventh resolves through 商户 in the organisation
  // family above and is left there, which is why 商户 is deliberately not a key here.
  //
  // The household-expense console that prompted this fell through three times over: its
  // 支出, its 收据 and its 供应商映射 are all keyed by a 供应商-labelled field, and the
  // acceptance review read the result off the screen as 「大量『支出1号』…等脱域模拟数据」
  // and asked for 「真实商户…例如盒马、山姆、滴滴」 by name. `identityFor` reads the
  // identity *field*'s label before the entity's, so this key also rescues an entity whose
  // own label is claimed by a wrong family — 收据与解析任务 was matching 任务 below and
  // shipping 设备巡检 / 资料归档 as the names of scanned receipts.
  //
  // The names read as a shop to a household and as a supplier to a business, which is the
  // bar every family in this table has to clear: a 供应商合同 and a 家庭支出 both name one.
  { keys: ['供应商', '供货商', 'vendor', 'supplier'],
    values: ['盒马鲜生', '山姆会员店', '京东超市', '顺丰速运', '中石化加油站', '美团买菜',
      '中粮集团', '伊利乳业', '双汇食品', '蒙牛乳业', '德邦物流', '国药控股'] },
  { keys: ['门店', '租户', '分店', 'store', 'tenant'],
    values: ['和平路旗舰店', '滨江路店', '解放大道店', '中山北路店',
      '南京东路店', '天河城店', '春熙路店', '观音桥店', '五四广场店', '万象城店', '高铁南站店', '大学城店'] },
  { keys: ['策略', '配置', '参数', '开关', '设置', 'policy', 'config', 'setting'],
    values: ['默认策略', '节假日策略', '会员专属策略', '试运行策略', '高峰期策略',
      '新客专享策略', '清仓策略', '限时折扣策略', '库存预警策略', '退款审核策略', '分级定价策略', '夜间值守策略'] },
  { keys: ['对接', '集成', '线路', 'integration', 'channel'],
    values: ['支付通道对接', '微信支付通道', '企业微信通道', '短信线路对接',
      '支付宝通道对接', '钉钉通道', '邮件通知对接', 'ERP 系统对接', '财务系统对接', '物流接口对接', '开放 API 对接', '单点登录对接'] },
  // `模板` / `template` reaches a lab's result template and a contract's clause template;
  // only the version that says nothing about the business survives here.
  { keys: ['样式', '模板', '版式', 'template', 'style'],
    values: ['标准版式', '打印版式', '归档版式', '主题版式',
      '简约版式', '双栏版式', '对账单版式', '合同版式', '报表版式', '邮件版式', '海报版式', '凭证版式'] },
  { keys: ['收款', '订金', '充值', '开票', '支付', 'payment', 'deposit', 'invoice'],
    values: ['SK-20260812-003', 'SK-20260818-011', 'SK-20260821-007', 'SK-20260825-019', 'SK-20260827-024',
      'SK-20260901-006', 'SK-20260904-014', 'SK-20260908-002', 'SK-20260912-021', 'SK-20260915-030', 'SK-20260918-008', 'SK-20260922-017'] },
  { keys: ['分析', '报表', '驾驶舱', '统计', '业绩', 'report', 'analytics', 'dashboard'],
    values: ['2026年8月 经营周报', '2026年8月 渠道分析', '2026年Q3 销售业绩', '2026年8月 客户消费排名',
      '2026年8月 门店对比', '2026年Q3 复购分析', '2026年8月 成本结构', '2026年上半年 经营总结', '2026年8月 库存周转', '2026年Q3 渠道贡献', '2026年8月 客单价趋势', '2026年8月 履约时效'] },
  // `分类` dropped here too: it selects a taxonomy entity in every industry, and a taxonomy
  // has no industry-neutral member. What is left are the document kinds any operation keeps.
  { keys: ['知识', '标签', '资产', 'knowledge', 'taxonomy', 'asset'],
    values: ['接待话术', '客户异议应答', '作业流程手册', '营销素材', '服务规范',
      '售后处理指引', '新人入职手册', '安全操作规范', '常见问题汇编', '品牌视觉规范', '报价模板说明', '客户分级标准'] },
  // Last, and keyed on the identity *field* rather than on any industry: a column headed
  // 姓名 holds a person's name, and no more specific family above wanted it.
  //
  // Everything above this line answers 「what kind of thing is this entity」. This one
  // answers a narrower question the entity label cannot: `identityFor` offers the identity
  // field's own label before the entity's, and a field literally labelled 姓名 has already
  // told us its value is a person. 技师, 教练, 技术员, 开方医生, 候选人, 监考员, 传承人 —
  // none of those words can be tabled by industry, and all of them declare 姓名.
  //
  // Measured over the 416-pack corpus: 116 entities have an identity field whose label
  // contains 姓名 or 名字, **107 of them fall through every family above** and ship
  // 「技师1号」「候选人1号」「项目线索1号」 in the first column of every list page. Read all
  // 116 rather than sampled, because a last-resort key is exactly where a false positive
  // would be invisible: every one is a person. The nine that already resolve do so through
  // 员工 / 客户 / 用户 above and are unaffected — this sits at the end so every more
  // specific family keeps first refusal.
  //
  // Its own six names rather than a reference to the 员工 list: an app declaring both 员工
  // and 教练 would otherwise be a `seedFor` collision away from staffing both with 陈伟.
  //
  // `显示名` / `昵称` / `displayname` join it on the same argument and the same evidence.
  // They name a person as plainly as 姓名 does, and the two corpus entities keyed by one
  // (创作者|昵称, Player|Display Name) both fell through to 「创作者1号」. Two is a small
  // number here and a misleading one: the corpus is 416 *authored* packs, and a `derive`
  // payload written from a request reaches for `displayName` far more often than a pack
  // author reaches for 姓名 — the household console that prompted this named its member
  // entity's identity field exactly that. `用户名` / `username` are deliberately not here:
  // an account login is not a person's name, and 郑家怡 in that column reads wrong.
  // `全名` / `fullname` / `full name` / `legal name` join them on the same argument, and the
  // hole they close was measured rather than guessed. The family matches by substring, so
  // 姓名 covers 逝者姓名 / 教练姓名 / 留言人姓名 — but 全名 does not *contain* 姓名, so it
  // reached nothing. A delivered 数字纪念馆 declared
  // `MemorialDeceased.primaryField = "fullName"`, label 逝者全名, and shipped all six records
  // as 逝者纪念档案1号 … 逝者纪念档案6号 in the column the product's own acceptance scenario
  // searches by (「访客在首页搜索逝者姓名」). A counter there does not read as merely
  // unfinished: it makes the golden path meaningless, and it poisons every value derived
  // from it — that pack computes `slug: "{{ $record.fullName | slug }}"`, so a counter
  // identity yields a counter slug however correctly the slug filter works.
  //
  // The English spellings are here where bare `name` is deliberately not (see the trade
  // family below): a Service, a Product and a Category all have a `name`, and none of them
  // has a *full* or a *legal* name. The qualifier is what carries the person, which is why
  // it can be read off the field instead of guessed from the entity's industry.
  { keys: ['姓名', '名字', '全名', '显示名', '昵称',
    'fullname', 'full name', 'full_name', 'legalname', 'legal name', 'legal_name',
    'displayname', 'nickname'],
    values: ['郑家怡', '何思远', '马若彤', '高振宇', '唐佩瑶', '冯文杰',
      '傅晨曦', '严子涵', '柳承宇', '聂雨桐', '葛明轩', '翟悦宁'] },
  // ---------------------------------------------------------------------------
  // Appended below the families above, and appended rather than merged on purpose: an
  // earlier family wins, so nothing here can take a label one of them already answers.
  //
  // Why there are this many. `identityCapacity` is a *supply*, and `recordCountFor` seeds
  // an entity up to whichever supply is smaller — so an entity no family answers is
  // floored at its state count and its page is 3 or 4 rows above two thirds of an empty
  // screen. Measured over the catalogue's 1,137 distinct entity labels, the families above
  // answered **222 of them (20%)**, and the largest unanswered label was 审计日志 — 75
  // entities, every one of them seeded 「审计日志1号」 three times over.
  //
  // Each list is names, not categories, and each one has to be true wherever its key
  // matches. Four candidates were cut for failing exactly that: a bare `log` key (it is
  // inside Catalog, Dialog and Technology), `课程` (an education product's courses are
  // subjects, not corporate trainings), `巡检` (agriculture writes it as often as a
  // factory) and `线路` (a power line as often as a tour). An unanswered label is a
  // correct answer — 「养殖池塘」 has no names this file can honestly deal.
  // ---- 人 -------------------------------------------------------------------
  // Distinct name pools per family on purpose: 员工 and 用户 both exist in plenty of
  // products, and two entities dealt the same six names read as one table copied twice.
  { keys: ['老人', '长者', '居民', '住户', '院民'],
    values: ['张桂芬', '王秀英', '李国强', '刘凤兰', '陈志远', '周淑珍',
      '孙德海', '马素琴', '钱建业', '许玉英', '郭连生', '章美云'] },
  { keys: ['患者', '病人', '就诊人'],
    values: ['何佳明', '邹雅雯', '葛志明', '汪素华', '范文博', '戴雪梅',
      '谭立群', '尹春燕', '安宏伟', '柯文静'] },
  { keys: ['医生', '医师', '主治'],
    values: ['王建国', '李慧敏', '张志刚', '陈晓芸', '刘振华', '杨敏',
      '罗建平', '施雅琴'] },
  { keys: ['护士', '护工', '照护员', '护理员'],
    values: ['邓小燕', '傅海燕', '苏丽娟', '崔文倩', '龚志强', '唐雅琴'] },
  // ---- 记账 -----------------------------------------------------------------
  // 语料答不上的那一类,而它不是被漏掉的,是**不在语料里**。
  //
  // 上面 `分类` 那一条写着「a taxonomy has no industry-neutral member」,那句话对**一般的**
  // 分类是对的:一个诊所的分类和一个车队的分类没有共同成员。但**记账的**分类有 —— 餐饮、
  // 交通、住房、医疗,任何一份账本里都是这几样,不分行业也不分国别。所以键写得比 `分类` 窄
  // 得多:必须是「支出/费用/消费/开支/收支/账目 + 类别/分类/科目」这个连续片段,或者整个标签
  // 就是「类别」。裸的 `分类` 一个字都不碰。
  //
  // 为什么它必须在这里而不是等语料补:416 个包是**授权写出来的 ToB 产品**,家庭账本一个都
  // 不是,所以这一族在语料上的命中是 1(`预算科目`)。`姓名` 那一条已经把这个论证写过一遍
  // —— 「a derive payload written from a request reaches for `displayName` far more often
  // than a pack author reaches for 姓名」。一份验收把结果读成了:
  //
  //   类别1号、预算1号、家庭1号等模板化占位命名和中英文混排削弱数据可信度。
  //
  // 那一项被判 0.50。而 `预算科目` 的成员正是差旅费、办公费这类,和下面这张表是同一件东西,
  // 所以语料上唯一那个命中也是对的。
  { keys: ['支出类别', '费用类别', '消费类别', '开支类别', '收支类别', '账目类别',
    '支出分类', '费用分类', '消费分类'],
    values: ['餐饮美食', '交通出行', '居住房贷', '日用百货', '医疗健康', '教育培训',
      '休闲娱乐', '通讯网络', '水电燃气', '服饰美容', '人情往来', '保险理财'] },
  // 同一族的另一半,分开是因为成员真的不同:一个家庭的账本按 餐饮/交通/日用 分,一家公司的
  // 预算按 差旅费/办公费/招待费 分。用一张表答两边,两边都会有一半读起来是别人的账本。
  { keys: ['预算科目', '费用科目', '支出科目', '会计科目', '记账科目', '成本科目'],
    values: ['差旅费', '办公费', '业务招待费', '员工培训费', '水电费', '通讯费',
      '房屋租赁费', '广告宣传费', '车辆使用费', '设备维护费', '劳务费', '会议费'] },
  // 一个预算的标识是「哪一段时间的哪一摊钱」,而不是一个名字。这在任何做预算的产品里都一样
  // —— 家庭账本、部门费用、项目成本 —— 所以这张表按「期间 + 科目」出,而不是按行业出。
  // 一笔支出的标识是**这笔钱花在哪儿**,而这在任何一份账本里都是同一批事:买菜、通勤、缴费。
  // 上面 `供应商` 那一条的注释已经记过同一份产品的同一个症状 ——「大量『支出1号』…等脱域模拟
  // 数据」—— 它救的是按供应商命名的那张表,而按摘要命名的这一张仍然掉在计数回退上,这次的
  // 验收原话是「类别1号、预算1号、家庭1号等模板化占位命名」。
  //
  // `账单` / `收据` 有意不在这里:一张账单的标识通常是一个单号(`SK-2026…`,上面 `收款` 那族
  // 已经答了),而不是一句摘要。
  { keys: ['支出', '开支', '花费', '消费记录', 'expense', 'spending'],
    values: ['超市采买', '地铁通勤', '电费缴纳', '燃气费', '家庭聚餐', '孩子学费',
      '药品购买', '手机话费', '衣物换季', '水果生鲜', '打车出行', '物业管理费'] },
  { keys: ['预算', 'budget'],
    values: ['2026年9月 餐饮预算', '2026年9月 交通预算', '2026年Q3 教育预算',
      '2026年9月 日用预算', '2026年Q3 医疗预算', '2026年9月 娱乐预算',
      '2026年下半年 保险预算', '2026年9月 通讯预算', '2026年Q4 服饰预算',
      '2026年9月 水电预算', '2026年Q3 人情预算', '2026年度 旅行预算'] },
  { keys: ['用户', '账号', 'account'],
    values: ['林静', '高远', '曹雪', '程宇', '韩雪', '钱峰', '汤敏', '谢岚', '毛晨', '雷宇'] },
  { keys: ['访客', '游客', '来访'],
    values: ['吴桐', '许乐', '袁磊', '石岩', '贺鹏', '秦悦', '万思', '常宁'] },
  // ---- 组织与人事 -------------------------------------------------------------
  // 科室 before 部门: a hospital writes both and only one of them is 财务部.
  { keys: ['科室', '诊室'],
    values: ['内科', '外科', '急诊科', '儿科', '骨科', '康复科', '药剂科', '检验科'] },
  { keys: ['部门', '处室', '组织架构'],
    values: ['行政部', '财务部', '人力资源部', '市场部', '技术部', '客服部',
      '采购部', '运营部', '法务部', '质控部'] },
  { keys: ['岗位', '职位'],
    values: ['前台接待', '客服专员', '运营主管', '财务会计', '系统管理员',
      '仓库管理员', '技术工程师', '值班主管'] },
  { keys: ['角色'],
    values: ['系统管理员', '运营专员', '财务主管', '部门经理', '审核员', '只读访客'] },
  { keys: ['权限'],
    values: ['查看记录', '新增记录', '编辑记录', '删除记录', '导出数据', '审批流程'] },
  { keys: ['班次', '排班'],
    values: ['早班', '中班', '晚班', '夜班', '大夜班', '轮休班'] },
  // ---- 记录与流程 -------------------------------------------------------------
  // 审计日志 is the single most common label in the catalogue (75 entities) and had no
  // supply at all, so every one of them seeded 「审计日志1号」.
  { keys: ['日志', '审计', 'audit log'],
    values: ['登录系统', '修改配置', '新增记录', '删除记录', '导出数据',
      '权限变更', '重置密码', '同步数据'] },
  { keys: ['公告', '通知', '消息'],
    values: ['系统维护通知', '节假日安排', '新版本上线', '收费标准调整',
      '安全演练通知', '排班调整通知'] },
  { keys: ['培训', '演练'],
    values: ['入职培训', '安全生产培训', '服务礼仪培训', '应急演练',
      '技能提升课', '消防培训', '急救常识培训', '信息安全培训'] },
  { keys: ['年度计划', '工作计划', '专项计划'],
    values: ['年度计划', '季度计划', '月度计划', '专项计划', '应急预案', '试点方案'] },
  { keys: ['护理计划', '照护计划', '服务计划'],
    values: ['基础照护计划', '强化照护计划', '康复训练计划', '营养改善计划',
      '慢病随访计划', '安宁疗护计划'] },
  { keys: ['检验', '质检', '检查项'],
    values: ['外观检验', '尺寸检验', '功能测试', '老化测试', '安全检查', '包装检查'] },
  // ---- 场所与资产 -------------------------------------------------------------
  { keys: ['床位', '病床', '铺位'],
    values: ['A101-1床', 'A101-2床', 'A102-1床', 'B201-1床', 'B201-2床',
      'B202-1床', 'C301-1床', 'C302-1床'] },
  { keys: ['房型'],
    values: ['标准大床房', '高级双床房', '行政套房', '家庭房', '观景大床房', '商务套房'] },
  { keys: ['客房', '房间'],
    values: ['1201 房', '1202 房', '1503 房', '2008 房', '2101 房', '3006 房'] },
  { keys: ['楼栋', '楼宇', '楼层'],
    values: ['1号楼', '2号楼', '3号楼', 'A座', 'B座', 'C座'] },
  { keys: ['场地', '场馆', '活动室'],
    values: ['一号活动室', '二号活动室', '多功能厅', '阅览室', '康复训练区', '户外庭院'] },
  { keys: ['仓库', '库房'],
    values: ['中心仓', '分拣仓', '冷藏仓', '备件仓', '退货仓', '中转仓'] },
  { keys: ['货位', '库位', '仓位'],
    values: ['A区-01', 'A区-02', 'B区-01', 'B区-02', 'C区-01', 'C区-02'] },
  { keys: ['固定资产', '资产'],
    values: ['办公电脑', '打印机', '空调机组', '会议投影仪', '公务车辆', '服务器机柜'] },
  { keys: ['耗材', '易耗品'],
    values: ['一次性手套', '医用口罩', '消毒湿巾', '洗手液', '清洁剂', '垃圾袋'] },
  { keys: ['备件', '零件'],
    values: ['轴承', '密封圈', '滤芯', '联轴器', '传动带', '液压泵'] },
  { keys: ['药品', '药物', '处方药'],
    values: ['阿莫西林胶囊', '布洛芬缓释片', '阿托伐他汀钙片', '二甲双胍片',
      '氯雷他定片', '奥美拉唑肠溶胶囊', '复方甘草片', '维生素D滴剂'] },
  // No 设备 / 仪器 / 终端 family, tried and cut for the reason the header states: the word
  // is a monitor in a hospital, a lathe in a factory and a gateway in an IoT console, and
  // the list written for it (A区主机 / 网关 GW-01) is false in two of those three. 设备台账
  // keeps 「设备台账1号」, which says nothing rather than something wrong.
  { keys: ['产线', '生产线', '工位'],
    values: ['一号产线', '二号产线', '三号产线', '包装线', '组装线', '检测线'] },
  { keys: ['工序'],
    values: ['下料', '焊接', '喷涂', '组装', '检测', '包装'] },
  // 区域 is here and not in `PATTERNS_ZH` above, where it was deleted: as a *field* it is
  // 门诊区域 / 候诊厅 and no list is true for both, and as an *entity's own name* 东区 /
  // 西区 is true wherever a product divides space at all.
  { keys: ['区域', '片区', '网格'],
    values: ['东区', '西区', '南区', '北区', '中心区', '扩展区'] },
  // ---- 出行 -------------------------------------------------------------------
  { keys: ['车型'],
    values: ['经济型轿车', '舒适型轿车', '七座商务车', '城市SUV', '新能源轿车', '中型客车'] },
  { keys: ['航班'],
    values: ['CA1501', 'MU5102', 'CZ3208', 'HU7801', 'ZH9821', '9C8905'] },
  { keys: ['酒店', '民宿'],
    values: ['云舍精品酒店', '江畔观景酒店', '中山路商务酒店', '古城民宿',
      '机场快捷酒店', '湖畔度假酒店'] },
  { keys: ['目的地', '景点'],
    values: ['西湖风景区', '鼓浪屿', '黄山北海', '丽江古城', '敦煌莫高窟', '长白山天池'] },
  { keys: ['宠物'],
    values: ['豆豆', '奶昔', '可乐', '布丁', '团团', '煤球'] },
];

// A stable per-entity offset into the family's list. Two entities can legitimately match
// the same family — `SalesLead` and `SalesOpportunity` are both 宴会-shaped — and without
// an offset they both start at the list's first value, so a relation from one to the
// other puts the *same string* in two columns of one record. That is exactly the defect
// `fixture-integrity` reports as "one value copied into two fields", and it appeared on
// the first run after identities became real: `lead` and `title` both 林陈婚宴 on 3 of 3
// records. Same fix as the photo library's per-entity offset, for the same reason.
function seedFor(text) {
  let hash = 0;
  for (const char of String(text ?? '')) hash = (hash * 31 + char.codePointAt(0)) % 100003;
  return hash;
}

// The English identities, for the same reason as `PATTERNS_EN` and with more at stake: an
// identity is the first column of every list and the title of every card, so a product
// whose entities are all `Patients No. 1` reads as a mock before a reader gets to any
// other field. Keyed on the entity's own English label, same rule about key specificity.
const IDENTITIES_EN = [
  { keys: ['dish', 'menu item', 'meal', 'recipe'],
    values: ['Braised short rib', 'Seared sea bass', 'Wild mushroom risotto', 'Lemon tart', 'Charred aubergine',
      'Herb-crusted lamb rack', 'Pan-fried gnocchi', 'Miso-glazed cod', 'Beetroot carpaccio', 'Dark chocolate fondant', 'Roast pumpkin salad', 'Duck confit'] },
  { keys: ['package', 'combo', 'plan', 'bundle'],
    values: ['Basic package', 'Standard package', 'Premium package', 'Family package',
      'Duo package', 'Business package', 'Lite package', 'Quarterly package', 'Annual package', 'Upgrade package', 'Starter package', 'Flagship package'] },
  { keys: ['staff', 'employee', 'technician', 'personnel', 'doctor', 'nurse'],
    values: ['Amelia Ross', 'Daniel Okafor', 'Priya Nair', 'Marcus Bell', 'Sofia Duarte', 'Jonah Weiss',
      'Nina Kovac', 'Ethan Brooks', 'Aisha Rahman', 'Lukas Meyer', 'Chloe Tanaka', 'Samuel Adeyi'] },
  { keys: ['patient', 'resident', 'guest', 'visitor'],
    values: ['Layla Hassan', 'Omar Nasser', 'Yousif Karim', 'Mariam Saleh', 'Ibrahim Aziz', 'Noor Rashid',
      'Zainab Farouk', 'Hassan Jaber', 'Salma Darwish', 'Khalid Mansour', 'Rania Habib', 'Tariq Suleiman'] },
  // The English half of the same split -- see the note on the zh customer family for why
  // a list that alternates companies and people gives every product a wrong answer on
  // every other row.
  { keys: ['company', 'organisation', 'organization', 'corporate', 'enterprise'],
    values: ['Northwind Trading', 'Brightline Group', 'Harbour Estates', 'Cedarpoint Works',
      'Silverbrook Holdings', 'Ironbridge Systems', 'Larkspur Media', 'Vantage Foods', 'Redwood Energy', 'Sable & Crowe Partners', 'Meridian Health', 'Foxglove Labs'] },
  { keys: ['customer', 'client', 'member', 'account'],
    values: ['Ms. Carter', 'Mr. Alvarez', 'Ms. Whitfield', 'Mr. Donnelly', 'Ms. Ferreira', 'Mr. Haddad',
      'Ms. Nakamura', 'Mr. Bergstrom', 'Ms. Osei', 'Mr. Kowalski', 'Ms. Beaumont', 'Mr. Iqbal'] },
  { keys: ['exercise', 'workout'],
    values: ['Barbell squat', 'Bench press', 'Deadlift', 'Pull-up', 'Overhead press', 'Bent-over row',
      'Lat pulldown', 'Leg press', 'Triceps dip', 'Farmer carry', 'Kettlebell swing', 'Walking lunge'] },
  { keys: ['subject', 'topic'],
    values: ['Reschedule request', 'Service enquiry', 'Pricing question', 'Account details update',
      'Experience feedback', 'Document follow-up',
      'Discount enquiry', 'Refund status check', 'Invoice request',
      'Opening hours confirmation', 'Complaint follow-up', 'Membership benefits'] },
  // A supplier name must not claim a trade, because it cannot know which one is right.
  //
  // The `company` pool above deliberately spreads across trades: it answers 「客户公司」, and
  // a customer list whose customers are all in one industry is the wrong list. A *supplier*
  // is the opposite -- it is somebody **this** business buys from, so the trade has to match
  // the product, and a pool of twelve trades is eleven wrong answers whatever the product
  // is. A delivered medical-laboratory console seeded `Quarry Lane Metals` and
  // `Stonebridge Textiles` as its suppliers; the acceptance review listed them among the
  // things that 「降低产品可信度」.
  //
  // Corpus: 20 of the 416 packs key a field on 供应商/vendor/supplier, across 17 different
  // industries -- roughly one product per trade, so no fixed spread can be right for more
  // than one of them, and a derived domain (a lab, a clinic) is in none of them.
  //
  // So the names say they are a company and stop there. `Supply` / `Trading` / `& Co.` read
  // as a supplier in every industry, which is the one thing this column has to be. Blander
  // than a trade, and never wrong -- a seed value's job is to be believable, and a supplier
  // from the wrong industry is the one way this column stops being that.
  { keys: ['supplier', 'vendor', 'provider', 'partner'],
    values: ['Meridian Supply Co.', 'Kestrel Supply', 'Alder & Finch', 'Copperline Trading',
      'Northgate Supply Co.', 'Ashcroft & Co.', 'Bluewater Trading', 'Halden Supply', 'Vireo Trading Co.', 'Stonebridge Supply', 'Quarry Lane Trading', 'Ellis & Ward'] },
  { keys: ['order', 'booking', 'reservation', 'request'],
    values: ['OD-20260812-014', 'OD-20260815-027', 'OD-20260819-006', 'OD-20260823-031', 'OD-20260826-018',
      'OD-20260901-009', 'OD-20260903-022', 'OD-20260905-035', 'OD-20260908-011', 'OD-20260911-047', 'OD-20260914-003', 'OD-20260917-028'] },
  { keys: ['result', 'test', 'sample', 'specimen', 'lab'],
    values: ['LR-20260812-004', 'LR-20260815-011', 'LR-20260819-023', 'LR-20260823-035', 'LR-20260826-047',
      'LR-20260901-008', 'LR-20260904-016', 'LR-20260908-029', 'LR-20260912-041', 'LR-20260915-053', 'LR-20260919-062', 'LR-20260923-074'] },
  { keys: ['payment', 'invoice', 'receipt', 'deposit', 'settlement'],
    values: ['PMT-20260812-003', 'PMT-20260818-011', 'PMT-20260821-007', 'PMT-20260825-019',
      'PMT-20260901-006', 'PMT-20260904-014', 'PMT-20260908-002', 'PMT-20260912-021', 'PMT-20260915-030', 'PMT-20260918-008', 'PMT-20260922-017', 'PMT-20260926-033'] },
  { keys: ['store', 'branch', 'site', 'tenant', 'location'],
    values: ['Riverside branch', 'Harbour Road branch', 'North Hill branch', 'Cedar Avenue branch',
      'Market Street branch', 'Lakeside branch', 'Old Town branch', 'Airport branch', 'Westfield branch', 'Station Road branch', 'Kingsway branch', 'Southgate branch'] },
  { keys: ['task', 'ticket', 'job', 'work order'],
    values: ['Process step confirmation', 'Document review', 'Customer follow-up', 'Equipment inspection', 'Records filing',
      'Site survey', 'Materials preparation', 'Progress sync', 'Quality spot check', 'Safety check', 'Handover acceptance', 'Incident review'] },
  { keys: ['campaign', 'promotion', 'initiative'],
    values: ['Autumn pre-sale', 'Member re-engagement', 'Quarterly feature push', 'Enterprise outreach',
      'Black Friday push', 'First-order welcome', 'Lapsed-customer week', 'Store opening promotion', 'Year-end appreciation', 'Cross-brand partnership', 'Referral programme', 'Seasonal bundle launch'] },
  { keys: ['policy', 'config', 'setting', 'parameter', 'rule'],
    values: ['Default policy', 'Holiday policy', 'Member policy', 'Trial policy', 'Peak-hours policy',
      'New-customer policy', 'Clearance policy', 'Flash-sale policy', 'Stock alert policy', 'Refund review policy', 'Tiered pricing policy', 'Overnight cover policy'] },
  { keys: ['integration', 'channel', 'connector'],
    values: ['Payment gateway integration', 'Messaging channel', 'SMS route', 'Open API integration',
      'Accounting sync', 'CRM connector', 'Email notification channel', 'ERP integration', 'Warehouse connector', 'Single sign-on', 'Webhook channel', 'Analytics connector'] },
  { keys: ['template', 'layout', 'style', 'format'],
    values: ['Standard layout', 'Print layout', 'Archive layout', 'Themed layout',
      'Minimal layout', 'Two-column layout', 'Statement layout', 'Contract layout', 'Report layout', 'Email layout', 'Poster layout', 'Voucher layout'] },
  { keys: ['report', 'analytics', 'dashboard', 'statistic', 'summary'],
    values: ['August 2026 operations review', 'August 2026 channel analysis', 'Q3 2026 sales performance', 'August 2026 customer ranking',
      'August 2026 branch comparison', 'Q3 2026 repeat-purchase analysis', 'August 2026 cost breakdown', 'H1 2026 operating summary', 'August 2026 stock turnover', 'Q3 2026 channel contribution', 'August 2026 basket-size trend', 'August 2026 fulfilment times'] },
  { keys: ['knowledge', 'asset', 'document', 'material'],
    values: ['Reception script', 'Objection handling', 'Operating handbook', 'Marketing assets', 'Service standards',
      'After-sales guide', 'Onboarding handbook', 'Safety procedures', 'FAQ compendium', 'Brand guidelines', 'Quotation template notes', 'Customer tiering criteria'] },
  // The English half of the 全名 rule, and unlike bare `name` it *can* be read off the
  // field. The comment on the trade family below explains why `name` cannot: a Service, a
  // Product and a Category are each identified by one. None of them has a **full** or a
  // **legal** name — the qualifier is what carries the person, so this is the one English
  // spelling the field decides on its own, exactly as 姓名 does in Chinese.
  //
  // Placed above the trade family rather than below it because the two answer different
  // questions and cannot disagree: this one reads the identity field, that one reads the
  // entity label. A `Barber` entity keyed by `fullName` is a person either way, and every
  // more specific *industry* family above still keeps first refusal over both.
  //
  // `test` rather than `keys` for the same reason the trade family uses one: these have to
  // match a word rather than a fragment. `full name` / `fullName` / `full_name` all reach it
  // through `identityShape`'s camel-split haystack, and `surname` / `family name` join them
  // as the two other spellings that cannot be a thing's name.
  //
  // Its own twelve names rather than a reference to the trade list below, on the argument
  // that file already makes for 姓名: an app declaring both a `Barber` and a `Member` keyed
  // by `fullName` would otherwise be a `seedFor` collision away from dealing both the same
  // first name, and two entities dealt one pool read as one table copied twice.
  { test: /\b(?:full|legal|given|first|last|family|sur)[\s_-]?name\b|\bfullname\b|\bsurname\b/iu,
    values: ['Lucia Marchetti', 'Owen Kavanagh', 'Priya Raghavan', 'Jonas Bergstrom', 'Neve Donnelly', 'Andres Villalba',
      'Clara Hoffmann', 'Diego Salcedo', 'Miriam Okonkwo', 'Anton Pavlenko', 'Saoirse Brennan', 'Kenji Morimoto'] },
  // The English half of the 姓名 rule, and it cannot be written the same way: `name` is the
  // identity field of a Service, a Product and a Category as readily as of a person, so the
  // field's own label decides nothing here. What is left is the entity label naming a trade,
  // which is a closed enough list to write down — an acceptance review of a delivered
  // barbershop read 「理发师名称还是 Barber No. 1/2」 off the staff page.
  //
  // `test` rather than `keys` because every other family in this file matches by substring,
  // and these words are short enough that substring matching is measurably wrong. Run over
  // the corpus, three of the candidates matched only words they are spelled inside:
  //
  //     vet      -> Vel*vet*BookingRequest   美容预约
  //     agent    -> Re*agent*                试剂库存
  //     courier  -> SameDay*Courier*Offering 即时配送方案 (a package, not a person)
  //
  // A word boundary rejects all three and keeps the real 理发师 / Driver / Invigilator, so
  // the family carries its own matcher instead of dropping the words that need it. Left out
  // on purpose: `guide` (a style guide), `manager` / `assistant` / `worker` / `operator`
  // (a task manager, an AI assistant, a background worker, a machine operator) — each names
  // a thing at least as often as a person, and this is the last family in the list, so a
  // wrong match here has nothing after it to correct. `courier` / `rider` / `porter` /
  // `concierge` went the same way after this family read 「Same-day courier offering」 — a
  // service package — as a person: a delivery trade names the service as often as the human,
  // and `driver` covers the person half of it.
  { test: /\b(?:barber|stylist|hairdresser|beautician|therapist|trainer|coach|instructor|tutor|teacher|lecturer|mentor|dentist|dietitian|nutritionist|practitioner|groomer|masseur|masseuse|physician|surgeon|midwife|paramedic|mechanic|plumber|electrician|carpenter|chef|waiter|waitress|bartender|receptionist|invigilator|caregiver|caretaker|babysitter|nanny|counsell?or|veterinarian|pharmacist|optician|tailor|florist|baker|butcher|driver|artisan|craftsman|apprentice|trainee|cleaner|janitor)s?\b/iu,
    values: ['Nadia Petrova', 'Elias Moreau', 'Grace Adeyemi', 'Tom\u00e1s Ferreira', 'Hannah Lindqvist', 'Rafael Ortiz',
      'Ingrid Solberg', 'Mateo Ricci', 'Amara Nwosu', 'Sebastien Roy', 'Yuki Tanabe', 'Freya Lindgren'] },
];

// 葡语的实体身份。`pt` 是非中英里最大的一块(68 份契约里 14 份),而 `identityFor` 对没有
// 家族的语言只会写 「<标签> No. N」 —— 一份教会管理台的成员列表因此每一行都是 「Membro No. 1」,
// 而标签 Membro 明明白白说这是一个人。规则与 en 表相同:一个人的家族只认「人」的词,
// 公司只认公司的词,单号只认单号的词;不收裸 `nome`。
//
// 与英文一样,`cliente` 在 B2B 里可以是公司;这里按人答,因为已落盘的 pt 请求里
// (理发店、健身教练、教会、纪念馆、二手市集)客户几乎都是自然人。
const IDENTITIES_PT = [
  { keys: ['fornecedor', 'empresa', 'organização', 'organizacao', 'parceiro', 'patrocinador'],
    values: ['Distribuidora Aurora', 'Comercial Ipê', 'Suprimentos Vale Verde', 'Atacado Bandeirantes',
      'Grupo Horizonte', 'Serviços Andrade & Filhos', 'Casa Primavera Ltda.', 'Logística Serra Azul',
      'Oficina Central', 'Mercado Bom Preço', 'Construtora Pedra Alta', 'Editora Girassol'] },
  { keys: ['pedido', 'ordem de compra', 'solicitação', 'solicitacao', 'reserva', 'agendamento', 'orçamento', 'orcamento'],
    values: ['PED-20260812-014', 'PED-20260815-027', 'PED-20260819-006', 'PED-20260823-031', 'PED-20260826-018',
      'PED-20260901-009', 'PED-20260903-022', 'PED-20260905-035', 'PED-20260908-011', 'PED-20260911-047', 'PED-20260914-003', 'PED-20260917-028'] },
  { keys: ['tarefa', 'chamado', 'ordem de serviço', 'ordem de servico', 'atividade'],
    values: ['Confirmar etapa do processo', 'Revisar documentação', 'Retorno ao cliente', 'Inspeção de equipamento', 'Arquivar registros',
      'Vistoria no local', 'Preparar materiais', 'Alinhamento de andamento', 'Verificação de qualidade', 'Checagem de segurança', 'Aceite de entrega', 'Revisão de incidente'] },
  // 标识列自己说了「全名」时,不看实体标签:`nome completo` 只能是一个人。
  { test: /\bnome[\s_-]?completo\b|\bnomecompleto\b|\bsobrenome\b|\bnome[\s_-]?do[\s_-]?(?:membro|cliente|aluno|paciente|funcion[aá]rio|colaborador|morador)/iu,
    values: ['Ana Beatriz Souza', 'Carlos Eduardo Lima', 'Mariana Ribeiro', 'João Pedro Alves', 'Fernanda Castro', 'Rafael Nogueira',
      'Juliana Martins', 'Lucas Ferreira', 'Patrícia Gonçalves', 'Thiago Barbosa', 'Camila Rocha', 'Bruno Carvalho'] },
  { keys: ['membro', 'cliente', 'aluno', 'aluna', 'paciente', 'funcionário', 'funcionario', 'colaborador', 'usuário', 'usuario',
      'morador', 'motorista', 'professor', 'barbeiro', 'profissional', 'instrutor', 'treinador', 'atleta', 'dependente',
      'candidato', 'vendedor', 'técnico', 'tecnico', 'médico', 'medico', 'enfermeir', 'voluntário', 'voluntario',
      'visitante', 'participante', 'fiel', 'associado', 'sócio', 'socio', 'hóspede', 'hospede', 'passageiro',
      'beneficiário', 'beneficiario', 'segurado', 'corretor', 'agente', 'convertido', 'congregado', 'obreiro',
      'discípulo', 'discipulo', 'líder', 'lider', 'pastor', 'contato', 'pessoa física', 'pessoa fisica'],
    values: ['Maria Clara Santos', 'José Henrique Oliveira', 'Larissa Mendes', 'Pedro Augusto Costa', 'Beatriz Almeida', 'Gustavo Pereira',
      'Isabela Cardoso', 'Felipe Araújo', 'Letícia Moraes', 'Rodrigo Teixeira', 'Gabriela Freitas', 'Marcelo Dias'] },
];

// 土耳其语,同一规则。`bayi`(经销商)是公司;`personel`/`çalışan` 是人。
// JS 的 toLowerCase 把 `İ` 变成 `i̇`(带组合点),所以键一律用无点小写并同时收 ascii 变体。
const IDENTITIES_TR = [
  { keys: ['tedarikçi', 'tedarikci', 'firma', 'şirket', 'sirket', 'bayi', 'kurum', 'işletme', 'isletme'],
    values: ['Aurora Dağıtım', 'İpek Ticaret', 'Yeşil Vadi Tedarik', 'Bandırma Toptan', 'Kardeşler Lojistik', 'Marmara Yapı',
      'Anadolu Gıda', 'Ege Elektrik', 'Boğaz Turizm', 'Doğu Tekstil', 'Karadeniz Otomotiv', 'Akdeniz Mobilya'] },
  { keys: ['sipariş', 'siparis', 'rezervasyon', 'randevu', 'talep'],
    values: ['SIP-20260812-014', 'SIP-20260815-027', 'SIP-20260819-006', 'SIP-20260823-031', 'SIP-20260826-018',
      'SIP-20260901-009', 'SIP-20260903-022', 'SIP-20260905-035', 'SIP-20260908-011', 'SIP-20260911-047', 'SIP-20260914-003', 'SIP-20260917-028'] },
  { keys: ['görev', 'gorev', 'iş emri', 'is emri', 'çağrı', 'cagri', 'arıza', 'ariza'],
    values: ['Süreç adımı onayı', 'Belge incelemesi', 'Müşteri geri dönüşü', 'Ekipman kontrolü', 'Kayıt arşivleme',
      'Saha keşfi', 'Malzeme hazırlığı', 'İlerleme toplantısı', 'Kalite kontrolü', 'Güvenlik kontrolü', 'Teslim kabulü', 'Olay incelemesi'] },
  { test: /\bad[ıi]?[\s_-]?soyad[ıi]?\b|\badsoyad[ıi]?\b|\btam[\s_-]?ad[ıi]?\b|\bsoyad[ıi]?\b/iu,
    values: ['Ayşe Yılmaz', 'Mehmet Kaya', 'Zeynep Demir', 'Emre Şahin', 'Elif Çelik', 'Burak Aydın',
      'Selin Arslan', 'Can Doğan', 'Merve Koç', 'Oğuz Kurt', 'Deniz Özdemir', 'Ece Polat'] },
  { keys: ['müşteri', 'musteri', 'üye', 'uye', 'personel', 'çalışan', 'calisan', 'hasta', 'öğrenci', 'ogrenci', 'sürücü', 'surucu',
      'kullanıcı', 'kullanici', 'danışan', 'danisan', 'eğitmen', 'egitmen', 'antrenör', 'antrenor', 'doktor', 'hemşire', 'hemsire',
      'teknisyen', 'satıcı', 'satici', 'temsilci', 'aday', 'ziyaretçi', 'ziyaretci', 'katılımcı', 'katilimci', 'misafir', 'yolcu',
      'veli', 'öğretmen', 'ogretmen', 'berber', 'kuaför', 'kuafor', 'sporcu', 'abone', 'vatandaş', 'vatandas'],
    values: ['Fatma Yıldız', 'Ali Öztürk', 'Hülya Aksoy', 'Murat Erdoğan', 'Gizem Karaca', 'Kerem Bulut',
      'Esra Tekin', 'Serkan Güneş', 'Nur Aslan', 'Tolga Yavuz', 'Pınar Uçar', 'Volkan Sezer'] },
];

const IDENTITY_FAMILIES = { zh: IDENTITIES_ZH, en: IDENTITIES_EN, pt: IDENTITIES_PT, tr: IDENTITIES_TR };

// How many records this entity can be given a *real name* for, before `identityFor`
// falls back to 「菜品4号」. Zero when no family matches, which is most entities.
//
// Exported because it is a supply, and the fixture generator needs to know it before it
// decides how many records to ask for — see `recordCountFor`. The lists are deliberately
// short (see `identityValue`), so this is a small number by design: 3 to 6.
// How a family claims a haystack. Almost every one of them is a list of substrings; the
// last English family carries a `test` instead, for the reason written above it.
function familyMatches(family, haystack) {
  return family.test ? family.test.test(haystack) : family.keys.some(key => haystack.includes(key));
}

// The largest supply any identity family holds, over both languages.
//
// Exported because `fixtures.mjs` needs a bound for the *other* two identity branches --
// a serial (`INC-0001`) and a reporting period (`2026年8月`) are unbounded by
// construction, and "unbounded" is not a record count. This says: an entity keyed by a
// serial is never seeded richer than the richest entity keyed by a real name. Derived
// rather than written down, so it moves if the families do.
export const IDENTITY_CAPACITY_CEILING = Math.max(
  ...Object.values(IDENTITY_FAMILIES).flat().map(family => family.values.length),
);

export function identityCapacity(entityLabel, language = 'zh') {
  const haystack = String(entityLabel ?? '').toLowerCase();
  if (!haystack) return 0;
  for (const family of IDENTITY_FAMILIES[language] ?? []) {
    if (familyMatches(family, haystack)) return family.values.length;
  }
  return 0;
}

function identityFamilyFor(label, language) {
  const haystack = String(label ?? '').toLowerCase();
  if (!haystack) return undefined;
  return (IDENTITY_FAMILIES[language] ?? []).find(family => familyMatches(family, haystack));
}

/**
 * The identity family a label draws from, in the same shape `vocabularyPattern` returns.
 *
 * `vocabularyValue` reaches these families twice — once for a `<head>名称` compound and
 * once for a bare 名称 — and `vocabularyPattern` reported neither, so two fields sharing
 * one family were invisible to `vocabularySlots` and got no offset between them.
 */
export function identityFamilyKey(label, language = 'zh') {
  const family = identityFamilyFor(label, language);
  if (!family) return undefined;
  const key = family.keys ? family.keys.join('|') : String(family.test);
  return { key: `identity:${language}:${key}`, size: family.values.length };
}

/**
 * `seedSource` is what varies where this label *starts* in its family's list. It defaults
 * to the label itself, which is right for an entity's identity: two entities drawing from
 * one family should not open on the same name.
 *
 * A *field* delegating here through `<head>名称` needs the opposite. The offset that keeps
 * two such fields apart is `vocabularySlot`, folded into `index` by the caller, and that
 * only works if both fields start at the same place — otherwise the two offsets can cancel
 * out exactly, which is what 支付方式名称 / 订金类型名称 did: slots 7 and 8, seeds differing
 * by 11 of a 12-long pool, one value in both columns on every record.
 */
export function identityValue(entityLabel, index, language = 'zh', seedSource = entityLabel) {
  const family = identityFamilyFor(entityLabel, language);
  if (!family) return undefined;
  // Never cycle *within* an entity: a repeated identity is a defect, a counter is only
  // plain. The offset moves where this entity starts; the bound keeps it from wrapping
  // back onto its own earlier records.
  if (index >= family.values.length) return undefined;
  return family.values[(seedFor(seedSource) + index) % family.values.length];
}

// Whether an entity is the product's FAQ, and which side of a Q&A row a field holds.
//
// Detection only. The *content* of a generated FAQ is built in `fixtures.mjs` out of the
// contract the product actually declares, and it is built there rather than tabled here
// for a reason worth stating where somebody will next reach for a table:
//
// The first cut of this was a table — six plausible questions with six plausible answers,
// opening hours, a 24-hour free-cancellation window, accepted payment methods, equipment
// provided on arrival. Every one of those reads as generic and every one of them is a
// business commitment the contract never made. A fabricated 做法 is a wrong word on a menu;
// a fabricated cancellation policy is a promise printed on a consumer page in the
// business's own voice, and a visitor has no way to tell it from a real one. Whatever this
// generator writes into a FAQ has to be provable from the app that ships with it, which
// means it has to be derived from the app's own entities, fields, states and actions —
// never from a table of things businesses usually say.
const FAQ_ENTITY = /常见问题|常问问题|问答|帮助中心|疑问解答|\bfaqs?\b|frequently asked|help ?(?:center|centre)|q ?& ?a/iu;
const FAQ_QUESTION_FIELD = /问题|提问|question|query/iu;
const FAQ_ANSWER_FIELD = /解答|答案|回答|answer|reply|resolution/iu;

export function faqEntity(entityLabel, entityName = '') {
  return FAQ_ENTITY.test(`${entityLabel ?? ''} ${entityName ?? ''}`);
}

export function faqFieldSide(field) {
  const haystack = `${field?.label ?? ''} ${field?.name ?? ''}`;
  if (FAQ_ANSWER_FIELD.test(haystack)) return 'answer';
  if (FAQ_QUESTION_FIELD.test(haystack)) return 'question';
  return null;
}

export const VOCABULARY_PATTERNS = { zh: PATTERNS_ZH, en: PATTERNS_EN, neutral: NEUTRAL_PATTERNS };

// ---------------------------------------------------------------------------
// The last resort *before the marker*, and the only table in this file that runs after
// every other one has already declined.
//
// The defect it closes. `valueForField` withholds a value for a text field no pattern
// above names — and when that field is `required`, withholding is not an option (the plan
// validator refuses the record), so it writes 「待补充」/「To be provided」 instead. That
// string then renders verbatim: in the table, in the detail dialog, in the edit form. A
// measured NightPOS run shipped **30 required text/longText fields × 12 records** of it and
// paid a ~3-minute `redomain` to get rid of them, and `payload-lint` reports the same
// predicate firing on 388 fields across 151 of the 417 industry packs. An acceptance review
// reads a page of those as 数据可信度 (D0), not as an unfinished column.
//
// Why this table may say things the tables above deliberately refuse to say. Every family
// above answers a field whose alternative is **absence** — an honest empty column — and the
// rule there is that a wrong value is worse than nothing, which is why `分类 / 类别 / 类型`
// was deleted rather than neutralised. Here the alternative is not nothing: it is a
// placeholder printed on every row of a column the product cannot hide. Between 「服务类型:
// 待补充」 and 「服务类型: 常规」 the second is the better of two imperfect answers, and it is
// the *only* place in this file where that trade holds. So this table is reached only when:
//
//   * every pattern, identity family, `<head>名称` delegation and serial rule declined, and
//   * the field is `required` — an optional field keeps its honest absence.
//
// It stays inside this file's other disciplines: a value is no more domain-specific than
// the key that selects it, no value invents a business commitment (no prices, no windows,
// no promises a customer could act on — see the FAQ note below for why that line matters),
// and nothing here contains 待补充 / 示例 / 占位 / To be provided, which is the string this
// exists to stop printing.
//
// Slotted, not seeded. `vocabularyPattern` names these families too, so `vocabularySlots`
// numbers two fields drawing from one pool apart — without that, an entity carrying both
// 情况说明 and 材料说明 reads the identical sentence in both columns on every record, which
// `fixture-quality` reports as "one value copied into two fields" and which blocks the
// apply. That is the mirroring rule `vocabularyPattern`'s own note states.

/** The subject of a generated sentence when the field and its entity name none. */
const NEUTRAL_SUBJECT = { zh: '本记录', en: 'This record', pt: 'Este registro', tr: 'Bu kayıt' };

// 人名池，与上面几族刻意不同名：`审批人` 已由 `PATTERNS_ZH` 的人名族回答，这里收的是它漏掉的
// 那几个词（发起人、验收人、确认人，以及只写在字段名上的 `requestedBy` / `confirmedBy`）。
// 两个池发同一批名字，会让一张表里「审批人」和「验收人」在同一行上撞出同一个人。
const FALLBACK_PEOPLE_ZH = ['方志远', '毕晓岚', '路承安', '樊清扬', '虞可欣', '池明远'];
const FALLBACK_PEOPLE_EN = ['Iris Calloway', 'Noah Berkman', 'Talia Mensah', 'Owen Kristiansen',
  'Rhea Balakrishnan', 'Victor Amaral'];

const FALLBACK_ZH = [
  // 人在前：`操作者` 里有「操作」,`确认人` 里有「确认」,而这两个词下面都有一族。
  { keys: ['操作者', '发起人', '发起方', '验收人', '确认人', '核对人', '登记人', '经手人',
      'requestedby', 'requested by', 'approvedby', 'approved by', 'receivedby', 'received by',
      'confirmedby', 'confirmed by', 'operator'],
    unless: /编号|编码|代码|工号|数量|人数|id\b/u,
    values: FALLBACK_PEOPLE_ZH },
  // 句子族。主语见 `fallbackSubject`：`货物说明` 说的是货物，不是这条记录的经办过程。
  { tail: true, keys: ['原因', '事由', '缘由', 'reason'],
    values: ['{subject}符合当期受理条件，按标准流程办理。',
      '{subject}材料齐备，经负责人复核通过。',
      '{subject}安排有调整，已与相关方重新确认。',
      '{subject}超出约定时限，转由负责人跟进处理。'] },
  { tail: true, keys: ['说明', '备注', '描述', '摘要', '注释', '批注', 'remark', 'note', 'memo', 'description', 'summary'],
    values: ['{subject}已由负责人复核，按当期规则处理。',
      '{subject}资料齐全，核对后无异常。',
      '{subject}按流程逐级确认，处理结果已同步相关人员。',
      '{subject}信息由前台录入，并与原始单据核对一致。',
      '{subject}在约定时限内完成，无遗留事项。'] },
  { tail: true, keys: ['内容', '正文', 'content', 'body'],
    values: ['{subject}的处理经过已逐条记录，相关人员均已知会。',
      '{subject}按既定流程推进，各环节责任人已确认。',
      '{subject}的关键节点与结论已整理，供后续查阅。',
      '{subject}涉及的事项已全部核对，无遗留问题。'] },
  // 规则/政策。句子只说流程,不说条件 —— 上面 `faqEntity` 那段写过为什么:一句编出来的
  // 「免费取消」是印在消费者页面上的商业承诺,读者无从分辨真假。`条款` 有意不收,同一理由。
  { tail: true, keys: ['规则', '政策', '守则', '规范', 'policy'],
    unless: /保单|投保|承保|险种|insurance|insured|premium|policyholder/iu,
    values: ['{subject}按当期公布的标准执行，特殊情况由负责人审批。',
      '{subject}的执行口径各部门一致，调整前一个工作日内公示。',
      '{subject}由负责人复核后生效，执行情况按月汇总。',
      '{subject}与上位规定冲突时，以上位规定为准。'] },
  // 闭集族。三到四个中性值轮换,值不比键更具体 —— 一个 `服务类型` 是常规还是临时,任何行业
  // 都读得通;而「热菜/凉菜」只有一个行业读得通,那是上面那张表删掉 `分类` 的原因。
  { tail: true, keys: ['结果', 'result', 'outcome'],
    unless: /编号|编码|代码|数量|人数|金额|得分|分数|id\b/u,
    values: ['成功', '拒绝', '待确认'] },
  { tail: true, keys: ['范围', 'scope'],
    // 「问题与决策范围」是一段自由文本，词尾锚定拦不住它 —— 中心词确实是「范围」。
    unless: /编号|编码|代码|问题|说明|描述|id\b/u,
    values: ['平台级', '商户级', '门店级'] },
  { tail: true, keys: ['操作', '动作', 'action'],
    unless: /编号|编码|代码|说明|id\b/u,
    values: ['新增', '修改', '导出', '删除'] },
  { tail: true, keys: ['目标', 'target', 'goal', 'objective'],
    unless: /编号|编码|代码|数量|人数|金额|值|id\b/u,
    values: ['按期完成交付', '提升处理效率', '控制差错率', '扩大覆盖范围'] },
  { tail: true, keys: ['类型', '分类', '类别', '种类', 'type', 'category', 'kind'],
    unless: /编号|编码|代码|数量|占比|比例|id\b/u,
    values: ['常规', '重点', '临时'] },
];

const FALLBACK_EN = [
  { keys: ['requestedby', 'requested by', 'approvedby', 'approved by', 'receivedby', 'received by',
      'confirmedby', 'confirmed by', 'raised by', 'checked by', 'operator', 'initiator'],
    unless: /number|code\b|id\b|count/iu,
    values: FALLBACK_PEOPLE_EN },
  { tail: true, keys: ['reason', 'justification'],
    values: ['{subject} met the conditions in force for this period and was handled as standard.',
      '{subject} came in complete and passed review by the owner.',
      '{subject} was rescheduled and re-confirmed with everyone involved.',
      '{subject} ran past the agreed window and was passed to the owner.'] },
  { tail: true, keys: ['description', 'remark', 'note', 'memo', 'summary', 'comment', 'annotation'],
    unless: /notebook|notice|notification/iu,
    values: ['{subject} was reviewed by the owner and handled under the standard procedure.',
      '{subject} is complete and matches the original paperwork.',
      '{subject} was confirmed at each step, and the outcome was shared with everyone involved.',
      '{subject} was entered at the front desk from the original form.',
      '{subject} closed within the agreed window, with nothing outstanding.'] },
  { tail: true, keys: ['content', 'body', 'message'],
    unless: /antibod|body weight|bodyweight|body fat|body mass/iu,
    values: ['{subject} is recorded step by step, and everyone involved has been notified.',
      '{subject} followed the agreed process, with each step confirmed by its owner.',
      '{subject} has its key points and outcome written up for later reference.',
      '{subject} was checked item by item, with nothing left open.'] },
  { tail: true, keys: ['policy', 'rule', 'guideline'],
    unless: /insurance|insured|premium|policyholder|policy no/iu,
    values: ['{subject} follows the standard published for the current period; exceptions are approved by the owner.',
      '{subject} is applied the same way across every team, and changes are posted a working day ahead.',
      '{subject} takes effect once the owner has reviewed it, and is reported on monthly.',
      '{subject} defers to the governing regulation wherever the two disagree.'] },
  { tail: true, keys: ['result', 'outcome'],
    unless: /number|code\b|id\b|score|count|amount/iu,
    values: ['Succeeded', 'Rejected', 'Pending confirmation'] },
  { tail: true, keys: ['scope'],
    unless: /telescope|microscope|endoscope|gyroscope|periscope|number|code\b|id\b/iu,
    values: ['Platform', 'Merchant', 'Store'] },
  { tail: true, keys: ['action'],
    unless: /transaction|satisfaction|interaction|reaction|fraction|attraction|extraction|number|code\b|id\b/iu,
    values: ['Create', 'Update', 'Export', 'Delete'] },
  { tail: true, keys: ['target', 'goal', 'objective'],
    unless: /number|code\b|id\b|count|amount|value/iu,
    values: ['Deliver on schedule', 'Improve turnaround', 'Reduce the error rate', 'Broaden coverage'] },
  { tail: true, keys: ['type', 'category', 'kind', 'classification'],
    unless: /prototype|stereotype|typing|kindergarten|number|code\b|id\b|share|ratio/iu,
    values: ['Standard', 'Priority', 'Ad hoc'] },
];

// 葡语与土耳其语只写这两门语言自己的说法,不做直译:句子用「Registro de X:」/「X kaydı:」这种
// 冒号结构,绕开性数与格的变化 —— 实体标签是什么词性这里事先不知道,而一句语法错的葡语比
// 一句英语更糟。土耳其语有意不收 `İşlem`:JS 的 toLowerCase 把 `İ` 变成 `i̇`(i 加组合点),
// 键写 `işlem` 永远匹配不上,写成组合形又没人看得懂 —— 少答一族好过写一个不会响的键。
const FALLBACK_PT = [
  { keys: ['solicitado por', 'aprovado por', 'recebido por', 'confirmado por', 'operador'],
    unless: /número|numero|código|codigo|id\b/iu,
    values: ['Renata Vasconcelos', 'Otávio Bittencourt', 'Cristina Palhares', 'Vinícius Lacerda',
      'Débora Sampaio', 'Henrique Vilela'] },
  { tail: true, keys: ['observação', 'observacao', 'descrição', 'descricao', 'motivo', 'justificativa',
      'resumo', 'nota', 'comentário', 'comentario', 'conteúdo', 'conteudo'],
    values: ['Registro de {subject}: conferido pelo responsável, sem pendências.',
      'Registro de {subject}: documentação completa e conferida com o original.',
      'Registro de {subject}: cada etapa foi confirmada e o resultado comunicado aos envolvidos.',
      'Registro de {subject}: concluído dentro do prazo combinado, sem pendências.'] },
  { tail: true, keys: ['regra', 'política', 'politica', 'diretriz'],
    unless: /seguro|apólice|apolice|prêmio|premio/iu,
    values: ['Regra de {subject}: segue o padrão publicado para o período; exceções passam pelo responsável.',
      'Regra de {subject}: aplicada da mesma forma em todas as equipes; mudanças são avisadas com um dia útil.',
      'Regra de {subject}: entra em vigor após a conferência do responsável, com balanço mensal.',
      'Regra de {subject}: prevalece a norma superior sempre que houver conflito.'] },
  { tail: true, keys: ['resultado'], unless: /número|numero|código|codigo|id\b/iu,
    values: ['Aprovado', 'Recusado', 'Em confirmação'] },
  { tail: true, keys: ['escopo', 'abrangência', 'abrangencia'],
    values: ['Plataforma', 'Estabelecimento', 'Unidade'] },
  { tail: true, keys: ['tipo', 'categoria', 'classificação', 'classificacao'],
    unless: /número|numero|código|codigo|id\b/iu,
    values: ['Padrão', 'Prioritário', 'Eventual'] },
];

const FALLBACK_TR = [
  { keys: ['talep eden', 'onaylayan', 'teslim alan', 'teyit eden', 'operatör', 'operator'],
    unless: /numara|kod\b|id\b/iu,
    values: ['Sibel Erdem', 'Kaan Toprak', 'Nihan Acar', 'Barış Yalçın', 'Melis Turan', 'Onur Bayram'] },
  { tail: true, keys: ['açıklama', 'aciklama', 'gerekçe', 'gerekce', 'neden', 'özet', 'ozet', 'not', 'yorum',
      'içerik', 'icerik'],
    values: ['{subject} kaydı: sorumlu tarafından kontrol edildi, eksik bulunmadı.',
      '{subject} kaydı: belgeler tam ve aslıyla karşılaştırıldı.',
      '{subject} kaydı: her adım teyit edildi, sonuç ilgililere iletildi.',
      '{subject} kaydı: kararlaştırılan sürede tamamlandı, açık iş kalmadı.'] },
  { tail: true, keys: ['kural', 'politika', 'yönerge', 'yonerge'],
    unless: /sigorta|poliçe|police|prim/iu,
    values: ['{subject} kuralı: dönem için yayımlanan standarda göre uygulanır, istisnaları sorumlu onaylar.',
      '{subject} kuralı: tüm ekiplerde aynı şekilde uygulanır, değişiklikler bir iş günü önce duyurulur.',
      '{subject} kuralı: sorumlunun kontrolünden sonra yürürlüğe girer, aylık olarak raporlanır.',
      '{subject} kuralı: üst düzenlemeyle çeliştiğinde üst düzenleme geçerlidir.'] },
  { tail: true, keys: ['sonuç', 'sonuc'], unless: /numara|kod\b|id\b|puan/iu,
    values: ['Başarılı', 'Reddedildi', 'Onay bekliyor'] },
  { tail: true, keys: ['kapsam'], values: ['Platform', 'İşletme', 'Şube'] },
  { tail: true, keys: ['tür', 'kategori', 'sınıf', 'sinif'],
    unless: /numara|kod\b|id\b/iu,
    values: ['Standart', 'Öncelikli', 'Geçici'] },
];

const FALLBACK_BY_LANGUAGE = { zh: FALLBACK_ZH, en: FALLBACK_EN, pt: FALLBACK_PT, tr: FALLBACK_TR };

// Same matcher as every table above (`matchesPattern`), so `unless` and the bracket
// stripping behave identically here. A language this file holds no table for gets nothing
// — the marker, not a sentence in a language the product does not speak.
function fallbackFamilyFor(field, language) {
  const label = String(field?.label ?? '').toLowerCase();
  const name = String(field?.name ?? '').toLowerCase();
  const haystack = `${label} ${name}`;
  if (!haystack.trim()) return undefined;
  for (const qualified of LANGUAGE_QUALIFIED) {
    if (qualified.language === language) continue;
    if (qualified.keys.some(key => haystack.includes(key))) return undefined;
  }
  return (FALLBACK_BY_LANGUAGE[language] ?? [])
    .find(pattern => matchesPattern(pattern, label, name, haystack));
}

// Who the sentence is about. `货物说明` is a note about the *cargo*, not about the record's
// own handling, and 「货物已由负责人复核」 says that; 「<实体标签>已由负责人复核」 printed in a
// column headed 货物说明 says something else. So a compound label hands its head noun over
// and everything else falls back to the entity, then to a neutral phrase.
//
// Never the record's identity: a value that opens with the identity and then contains the
// column's own label is exactly what `echoesIdentityAndLabel` refuses, and rightly.
function fallbackSubject(field, family, language) {
  const label = String(field?.label ?? '')
    .replace(/[（(\[【][^）)\]】]*[）)\]】]/gu, '')
    .trim();
  const lower = label.toLowerCase();
  for (const key of family.keys) {
    if (!lower.endsWith(key) || lower.length === key.length) continue;
    const head = label.slice(0, label.length - key.length);
    // 「X的Y」里的 X 不一定是个名词 —— 语料上的 `感兴趣的内容` 会给出主语「感兴趣」，
    // 而那读不成一句话。带 `的` 的定语交回实体标签，那一个一定是名词。
    if (/的$/u.test(head.trim())) break;
    const bare = head.replace(/[\s_\-:：]+$/u, '').trim();
    if (bare.length >= 2) return bare;
  }
  const owner = String(field?.ownerLabel ?? field?.ownerEntity ?? '').trim();
  return owner || NEUTRAL_SUBJECT[language] || NEUTRAL_SUBJECT.zh;
}

/**
 * The pool a required field falls back to, in `vocabularyPattern`'s shape — so two fields
 * on one entity drawing from it are numbered apart rather than reading the same string.
 */
export function requiredFallbackPattern(field, language = 'zh') {
  if (field?.required !== true) return undefined;
  const family = fallbackFamilyFor(field, language);
  if (!family) return undefined;
  return { key: `fallback:${language}:${family.keys.join('|')}`, size: family.values.length };
}

/**
 * A deterministic, business-shaped value for a *required* field every other rule in this
 * file declined — or `undefined`, which leaves the caller's unresolved marker standing.
 *
 * Never called for an optional field: see this section's header for why the trade only
 * holds where the alternative is a placeholder printed on every row.
 */
export function requiredFallbackValue(field, index, language = 'zh') {
  if (field?.required !== true) return undefined;
  const family = fallbackFamilyFor(field, language);
  if (!family) return undefined;
  const value = family.values[Math.abs(index) % family.values.length];
  if (!value.includes('{subject}')) return value;
  return value.replaceAll('{subject}', fallbackSubject(field, family, language));
}

// A column that carries a *copy* of another record's name, taken at the moment something
// happened: `storeNameSnapshot`, `productNameSnapshot`, 「门店名称快照」. Denormalised on
// purpose by the product — the price on the receipt is the price that was charged, and the
// store name on it is the name the store had then — and it is the one text family whose
// honest value is not in any table: it is on the row next to it.
//
// This side only reads the label. The copy itself is `fixtures.mjs`'s, because the record
// it copies from lives in the relation pool and this file has never seen one.
const SNAPSHOT_SUFFIX = /snapshot$/iu;

/**
 * The noun a snapshot column is a snapshot *of* (`storeNameSnapshot` → `store`,
 * 「门店名称快照」 → 「门店」), or `undefined` for a field that is not one.
 */
export function snapshotHead(field) {
  const name = String(field?.name ?? '').trim();
  const label = String(field?.label ?? '').trim();
  let head;
  if (SNAPSHOT_SUFFIX.test(name)) head = name.replace(SNAPSHOT_SUFFIX, '');
  else if (label.includes('快照')) head = label.replaceAll('快照', '');
  else if (name.includes('快照')) head = name.replaceAll('快照', '');
  else return undefined;
  head = head.replace(/[_\-\s·:：的]+$/u, '');
  // `<head>Name` / `<head>名称` — the compound says "the name of a <head>", and the head is
  // what a sibling relation points at. Only when something is left: a field simply called
  // `nameSnapshot` is a snapshot of this record's own name and has no head to resolve.
  const stripped = head.replace(/(?:名称|名字|名|_?name)$/iu, '').replace(/[_\-\s·:：的]+$/u, '');
  if (stripped.trim() !== '') head = stripped;
  return head.trim() === '' ? undefined : head.trim();
}

