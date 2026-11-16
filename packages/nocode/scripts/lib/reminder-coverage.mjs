// 「请求要按日期盯着一件事并到点通知谁,契约里有没有一句话说出来」。
//
// 平台这一侧早就齐了:`integrations` 声明往哪儿发(未配环境变量时落到 mock 适配器,
// 无凭证也能演示)、`reminders` 声明「哪张表的哪一列、提前/推后几天、发什么」、
// 工作流的 `notify` 步骤把状态变化写进同一个发件箱,而渲染器有一个提醒收件箱面。
// 缺的从来不是实现,是没人在 derive 时把它声明出来。
//
// 代价量得到:98 份语料的 180 份轮次文档里,扣分行提到「通知」26 次、「任务」13 次、
// 「提醒」8 次 —— 合计比任何其它主题都多,而其中绝大多数是「产品里根本没有这一族」。
// 一份清关系统的验收把「事件型提醒必须覆盖客户资料未提交、报价超时、审批超时、付款到期、
// 截关临近、认证临期、员工任务逾期」整条判 0,而那份 payload 只要 6 行 `reminders`。
//
// 触发面窄:98 份里 6 份点名了日期看守(到期/临期/超期/预警/催办/提前提醒),其余 31 份
// 只泛泛说「通知」——后者不进这道判据,因为「通知」可以是页面上的一句话,不必是发件箱。
// report-only:一个日期列没人看着是缺陷,而「这一期先不做提醒」是产品可以做的决定。
const DATE_WATCH = /(到期提醒|逾期提醒|超期提醒|临期|即将到期|到期前|提前提醒|自动提醒|催办|催收提醒|超时提醒|预警|到期通知|截止提醒|过期提醒|到期自动)/u;
// 请求自己说了不做的,不算。
const OUT_OF_SCOPE = /(不做|不实现|不提供|暂不|后续|二期|三期|不纳入|out of scope)/u;

export function reminderCoverage(request, payload) {
  const text = String(request ?? '');
  const asked = text.split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => DATE_WATCH.test(line) && !OUT_OF_SCOPE.test(line));
  if (asked.length === 0) return null;

  const app = payload?.app ?? payload ?? {};
  const reminders = Array.isArray(app.reminders) ? app.reminders : [];
  const integrations = Array.isArray(app.integrations) ? app.integrations : [];
  const notifySteps = (Array.isArray(app.workflows) ? app.workflows : [])
    .flatMap(workflow => (Array.isArray(workflow?.steps) ? workflow.steps : []))
    .filter(step => step?.type === 'notify');
  // 日期列是这道判据能指着说话的东西：没有日期列时,提醒无处可挂,不该在这里提。
  const dateFields = [];
  for (const entity of Array.isArray(app.entities) ? app.entities : []) {
    for (const field of Array.isArray(entity?.fields) ? entity.fields : []) {
      if (field?.derived === true) continue;
      if (field?.type === 'date' || field?.type === 'datetime') {
        dateFields.push(`${entity.name}.${field.name}`);
      }
    }
  }
  return { asked, reminders: reminders.length, integrations: integrations.length, notify: notifySteps.length, dateFields };
}

export function reminderGapFinding(request, payload) {
  const coverage = reminderCoverage(request, payload);
  if (!coverage) return null;
  if (coverage.reminders > 0) return null;
  if (coverage.notify > 0 && coverage.integrations > 0) return null;
  if (coverage.dateFields.length === 0) return null;
  return {
    severity: 'warn',
    code: 'NOCODE_REMINDER_UNDECLARED',
    detail: `请求有 ${coverage.asked.length} 句点名了「按日期到点提醒」，而这份 payload 的 `
      + `\`reminders\` 是空的${coverage.integrations === 0 ? '，也没有任何 `integrations`' : ''}。`
      + `契约里有 ${coverage.dateFields.length} 个日期列，没有一个有人看着 —— 一个没人看着的日期列是报表，不是提醒。`,
    asked: coverage.asked.slice(0, 6),
    ...(coverage.asked.length > 6 ? { andMore: coverage.asked.length - 6 } : {}),
    dateFields: coverage.dateFields.slice(0, 12),
    fix: '先写一条 `integrations`：`{ "id": "ops-outbox", "kind": "mock", "label": "内部消息中心" }` '
      + '—— 环境变量未配时它就是 mock，无凭证也能在验收时演示整条链。再按请求点名的每件事写一条 '
      + '`reminders`：`{ "id": "due-soon", "entity": "<实体>", "dateField": "<日期列>", "offsetDays": -3, '
      + '"integration": "ops-outbox", "title": "到期提醒：{{名称列}}", "unless": { "field": "status", '
      + '"values": ["已完成"] } }`。`title`/`body` 用**两个**花括号插值，单花括号会原样发出去。'
      + '状态变化要通知谁，用工作流的 `notify` 步骤，它和记录写入在同一个事务里。',
    doNot: '不要为了消掉这条提示去加一个没人读的 `dueDate` 列。请求真的不做提醒时（一期只出报表），'
      + '这条是 report-only，在交付说明里写清楚就是正确答案。',
    why: '渲染器有一个提醒收件箱面，声明了才画：实测一份清关系统，老板端读出「报价即将过期：'
      + 'QT-0005 有效期至 2026-09-09…已发送」，而同一份产品在声明之前那里什么都没有。',
  };
}
