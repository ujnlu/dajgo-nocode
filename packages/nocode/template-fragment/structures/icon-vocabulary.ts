// The entity-label vocabulary behind `icons.tsx`, and the rule that reads it.
//
// Split out of that file for one reason: this can be *run*. `icons.tsx` imports
// `lucide-react` and carries a `.tsx` extension, so neither node's type stripping nor
// this package's dependency tree can load it, and every check on the icon table was
// therefore a regular expression over its source text. A regex cannot answer the only
// question that matters here — which icon does this label actually get — so the table
// lives in a plain `.ts` module with no imports, resolving to icon *names*, and
// `icons.tsx` binds those names to components. `tests/entity-icon-vocabulary.test.mjs`
// imports this file directly and asserts on labels.

export type EntityIconName =
  | 'Bell' | 'BedDouble' | 'Boxes' | 'Building2' | 'CalendarDays' | 'ClipboardCheck'
  | 'ClipboardList' | 'Cpu' | 'CreditCard' | 'FileText' | 'GraduationCap' | 'Handshake'
  | 'ImageIcon' | 'LayoutGrid' | 'MapPin' | 'Pill' | 'Receipt' | 'Settings' | 'ShieldCheck'
  | 'Stethoscope' | 'TrendingUp' | 'Truck' | 'UtensilsCrossed' | 'Users' | 'Warehouse'
  | 'Wrench';

// Written from one hotel product and measured against another industry, which is how the
// gap showed up: on a customer-support console **zero of eight** destinations matched —
// 「客服队列」「SLA 里程碑管理」「工单分派管理」「运营概览」 hit nothing, because every key
// below came from 菜品/宴会/桌台/餐段. A vocabulary built from one domain matches one
// domain. The cross-industry rows added under each entry are the words that recur across
// operational products regardless of what they sell; the domain-specific ones stay because
// they are still the most precise match when they do hit.
export const ENTITY_ICON_ROWS: ReadonlyArray<{ keys: readonly string[]; icon: EntityIconName }> = [
  { keys: ['菜品', '餐品', '套餐', 'dish', 'menu'], icon: 'UtensilsCrossed' },
  { keys: ['宴会', '预订', '订单', '工单', '任务', '队列', '申请', '事项', '计划', '方案', 'order', 'booking', 'case', 'ticket', 'task', 'queue', 'request', 'plan'], icon: 'ClipboardList' },
  { keys: ['客户', '会员', '员工', '人员', '坐席', '团队', '互动', '协作', '联系人', '用户', '住户', '居民', '老人', '长者', '患者', '病人', '学员', '家属', '成员', 'customer', 'staff', 'agent', 'team', 'contact', 'people', 'user', 'member', 'resident', 'patient', 'student'], icon: 'Users' },
  { keys: ['桌台', '区域', '厅', 'table', 'area'], icon: 'LayoutGrid' },
  { keys: ['餐段', '日历', '档期', '排期', '日程', '时段', '里程碑', '进度', '排班', 'calendar', 'period', 'schedule', 'milestone', 'timeline', 'progress', 'shift'], icon: 'CalendarDays' },
  { keys: ['收款', '订金', '支付', '结算', '缴费', '押金', '预缴', '薪资', 'payment', 'settlement', 'payroll'], icon: 'CreditCard' },
  { keys: ['发票', '单据', '账单', '费用', '费项', '收费', '计费', '报价', '批价', 'receipt', 'invoice', 'billing', 'fee'], icon: 'Receipt' },
  { keys: ['报表', '分析', '统计', '业绩', '驾驶舱', '概览', '指标', '看板', '中心', '监控', 'report', 'analytics', 'overview', 'dashboard', 'metric', 'monitor'], icon: 'TrendingUp' },
  // Before `Settings`, because 权限设置 and 角色配置 end in the word the settings row reads
  // and are about authority rather than about preferences.
  { keys: ['角色', '权限', '授权', '合规', '风控', '安全', 'role', 'permission', 'authorization', 'compliance', 'security'], icon: 'ShieldCheck' },
  { keys: ['设置', '配置', '参数', '策略', '规则', '偏好', '字典', 'setting', 'config', 'policy', 'rule', 'preference', 'dictionary'], icon: 'Settings' },
  // The care family, ahead of the document row: 健康记录 and 护理记录 both end in 记录, and
  // a stethoscope says more about them than a sheet of paper does.
  { keys: ['病历', '医嘱', '诊疗', '就诊', '查房', '护理', '照护', '健康', '体征', '医生', '门诊', '住院', 'medical', 'clinical', 'health', 'care', 'nursing', 'vital'], icon: 'Stethoscope' },
  { keys: ['药品', '药物', '处方', '用药', '药房', '疫苗', 'drug', 'medicine', 'prescription', 'pharmacy'], icon: 'Pill' },
  { keys: ['床位', '房间', '客房', '房型', '铺位', '病床', 'bed', 'room'], icon: 'BedDouble' },
  { keys: ['部门', '机构', '组织', '科室', '院区', '门店', '分院', '公司', 'department', 'organization', 'branch', 'store', 'facility'], icon: 'Building2' },
  { keys: ['检查', '检测', '质检', '巡检', '验收', '评估', '量表', '问卷', '测评', '审核', '审批', 'inspection', 'check', 'assessment', 'survey', 'review', 'approval'], icon: 'ClipboardCheck' },
  { keys: ['通知', '消息', '提醒', '告警', '预警', '公告', 'notification', 'message', 'alert', 'announcement'], icon: 'Bell' },
  { keys: ['设备', '传感', '终端', '仪表', '网关', '硬件', 'device', 'sensor', 'gateway', 'hardware', 'terminal'], icon: 'Cpu' },
  { keys: ['维修', '维护', '保养', '故障', '检修', 'maintenance', 'repair', 'fault'], icon: 'Wrench' },
  { keys: ['批次', '出货', '发运', '配送', '物流', '运输', '车辆', '班车', 'shipment', 'delivery', 'logistics', 'vehicle', 'fleet'], icon: 'Truck' },
  { keys: ['供应商', '采购', '招标', '合作方', '厂商', 'supplier', 'vendor', 'procurement', 'partner'], icon: 'Handshake' },
  { keys: ['仓库', '库房', '仓位', '库区', 'warehouse', 'depot'], icon: 'Warehouse' },
  { keys: ['课程', '培训', '教学', '考试', '证书', 'course', 'training', 'lesson', 'exam', 'certificate'], icon: 'GraduationCap' },
  { keys: ['图片', '相册', '照片', '素材', '媒体', 'photo', 'image', 'gallery', 'media'], icon: 'ImageIcon' },
  { keys: ['场地', '站点', '网点', '地址', '线路', '路线', '位置', '地图', 'site', 'location', 'route', 'map', 'address'], icon: 'MapPin' },
  { keys: ['知识', '文档', '日志', '模板', '审计', '记录', '详情', '档案', '说明', '合同', '协议', 'knowledge', 'document', 'log', 'audit', 'detail', 'profile', 'note', 'contract', 'agreement'], icon: 'FileText' },
  { keys: ['库存', '资产', '物料', '耗材', '备件', '物资', 'inventory', 'asset', 'consumable', 'material'], icon: 'Boxes' },
];

// A key that names this row's subject in one industry and something else entirely in
// another. Substring matching cannot tell those apart on its own, and `套餐` is the one
// that shipped: two characters that spell a restaurant's combo, a telecom plan, a course
// bundle and a travel package, all claimed by the food row.
//
// Measured over the 416 packs in `new-sKills/precomputed/packs`, **nine** entity labels
// contain 套餐 and **not one of them is food** — 积分套餐 (AI credits), 旅行套餐 (travel
// booking), 电价套餐 (EV charging tariffs), 保洁套餐 (home cleaning), 通信套餐 (telecom).
// Every one drew crossed cutlery. Off-corpus it is the same: a generated freediving
// school titled its certification-course page 考证套餐 共 3 条 and put a knife and fork
// beside it. This repo already knew the word was ambiguous in the other direction —
// `nocode.test.mjs` asserts the photo library must not answer 考证套餐 with a picture of
// a meal — and the icon table was making exactly that mistake with a mark instead.
//
// So the bare key is gone and the qualified one stays: 套餐 decides only when the rest of
// the label also speaks the row's domain, which is the 菜品套餐 / 午餐套餐 / 宴会套餐 case
// the key was added for. A label that qualifies it some other way (双人套餐 in a
// restaurant) resolves to nothing, and that is the intended answer rather than a
// shortfall — the header of `icons.tsx` says why an unmatched entity gets no icon at all.
//
// `needs` is tested against the label with the ambiguous key *removed*, and that is
// load-bearing rather than tidy: 套餐 contains 餐, so a corroboration list holding the
// food row's own vocabulary would be satisfied by the ambiguous key itself and the rule
// would pass every label it was written to stop.
const QUALIFIED_KEYS: ReadonlyMap<string, readonly string[]> = new Map([
  ['套餐', ['菜', '餐', '饭', '食', '厨', '宴', 'dish', 'menu', 'food']],
]);

export function keyMatchesLabel(haystack: string, key: string): boolean {
  if (!haystack.includes(key)) return false;
  const needs = QUALIFIED_KEYS.get(key);
  if (!needs) return true;
  const rest = haystack.split(key).join('');
  return needs.some(need => rest.includes(need));
}

export function entityIconName(label: string | undefined): EntityIconName | null {
  const haystack = String(label ?? '').toLowerCase();
  if (!haystack) return null;
  for (const row of ENTITY_ICON_ROWS) {
    if (row.keys.some(key => keyMatchesLabel(haystack, key))) return row.icon;
  }
  return null;
}
