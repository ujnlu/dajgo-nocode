import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const D = '/home/ubuntu/lhs/dajago/justice-apps/jt-admin/app/generated-app/industry/fixture-review';
const people = ['林静雯', '赵启明', '孙昊然', '周雅琴', '吴子豪', '郑思远', '王佳颖', '冯泽楷', '何书瑶', '许致远', '陈以宁', '柳文倩'];
const vendors = ['恒盛物业管理有限公司', '明远办公用品供应商', '星辰云计算服务', '博思人力资源顾问', '嘉禾团建策划', '远航设备租赁', '新宇网络科技', '康泰保洁服务', '锐驰差旅服务', '盛世印刷厂', '汇通财务咨询', '天成安保服务'];
const names = ['恒盛物业年度房租合同', '明远办公用品采购框架', '星辰云服务年度订阅', '博思人力外包服务', '嘉禾年度团建策划', '远航设备租赁协议', '新宇官网维护服务', '康泰保洁月度服务', '锐驰差旅代理协议', '盛世宣传物料印刷', '汇通财税顾问服务', '天成前台安保服务'];
const submitters = ['行政部 李昀', '技术部 罗一鸣', '市场部 沈嘉禾', '财务部 邱慕白', '人事部 韩雪', '行政部 岑柏', '技术部 谭立', '市场部 卢鑫', '财务部 段清', '人事部 尹瑶', '行政部 樊野', '技术部 常青'];
const items = ['27 英寸显示器', '轻薄笔记本电脑', '人体工学椅', '升降办公桌', '无线键鼠套装', '会议投影仪', '降噪耳机', '打印一体机'];
const expenses = ['季度办公用品补货', '全员团建活动', '笔记本批量采购', '办公室房租', '差旅报销汇总', '固定服务费结算', '会议室设备维护', '前台绿植租摆'];
const fill = {
  EmployeeAsset: (r, i) => ({ employeeName: people[i % people.length] }),
  Contract: (r, i) => ({ contractName: names[i % names.length], counterparty: vendors[i % vendors.length], submittedBy: submitters[i % submitters.length] }),
  InventoryItem: (r, i) => ({ itemName: items[i % items.length] }),
  ExpenseRecord: (r, i) => ({ title: expenses[i % expenses.length] }),
};
for (const [entity, values] of Object.entries(fill)) {
  const path = `${D}/${entity}.json`;
  if (!existsSync(path)) { console.log('skip', entity); continue; }
  const shard = JSON.parse(readFileSync(path, 'utf8'));
  const declared = new Set(shard.fields.map(field => field.name));
  shard.records = shard.records.map((record, index) => {
    const patch = Object.fromEntries(Object.entries(values(record, index)).filter(([key]) => declared.has(key)));
    return { ...record, ...patch };
  });
  writeFileSync(path, JSON.stringify(shard, null, 2));
  console.log(entity, shard.records.length);
}
