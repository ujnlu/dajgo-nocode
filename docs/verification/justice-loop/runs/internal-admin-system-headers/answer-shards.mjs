import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const D = '/home/ubuntu/lhs/dajago/justice-apps/jt-admin-hdr/app/generated-app/industry/fixture-review';
const vendors = ['恒盛物业管理有限公司', '明远办公用品供应商', '星辰云计算服务', '博思人力资源顾问', '嘉禾团建策划', '远航设备租赁', '新宇网络科技', '康泰保洁服务', '锐驰差旅服务', '盛世印刷厂', '汇通财务咨询', '天成安保服务'];
const names = ['恒盛物业年度房租合同', '明远办公用品采购框架', '星辰云服务年度订阅', '博思人力外包服务', '嘉禾年度团建策划', '远航设备租赁协议', '新宇官网维护服务', '康泰保洁月度服务', '锐驰差旅代理协议', '盛世宣传物料印刷', '汇通财税顾问服务', '天成前台安保服务'];
const people = ['行政部 李昀', '技术部 罗一鸣', '市场部 沈嘉禾', '财务部 邱慕白', '人事部 韩雪', '行政部 岑柏', '技术部 谭立', '市场部 卢鑫', '财务部 段清', '人事部 尹瑶', '行政部 樊野', '技术部 常青'];
const staff = ['林静雯', '赵启明', '孙昊然', '周雅琴', '吴子豪', '郑思远', '王佳颖', '冯泽楷', '何书瑶', '许致远', '陈以宁', '柳文倩'];
const purchases = ['农夫山泉 19L 桶装水', '松露梦龙雪糕', '乐事薯片家庭装', '雀巢速溶咖啡', 'A4 复印纸', '中性笔（黑）', '会议白板笔', '一次性纸杯', '苏打饼干', '鲜橙汁', '抽纸整箱', '文件收纳盒'];
const projects = ['季度团建·近郊徒步', '年中聚餐', '新人欢迎会', '部门桌游夜', '露营团建', '年度年会'];
const devices = ['戴尔 U2723QE 27 英寸 4K 显示器', '联想 ThinkPad X1 Carbon', '罗技 MX Keys 键鼠套装', '雷蛇雷电扩展坞', '索尼 WH-1000XM5 耳机', 'AOC 24 英寸办公显示器'];
const assets = ['前台接待沙发', '会议室投影幕布', '开放区绿植墙', '茶水间咖啡机', '机房恒温空调', '会议室长桌', '前台形象墙', '打印机柜', '休息区懒人沙发', '饮水机', '文件密集柜', '会议室白板'];
const fill = {
  Contract: (r, i) => ({ contractName: names[i % names.length], counterparty: vendors[i % vendors.length], submittedBy: people[i % people.length] }),
  TeamBuildingRecord: (r, i) => ({ project: projects[i % projects.length], paidBy: staff[i % staff.length] }),
  PurchaseRecord: (r, i) => ({ itemName: purchases[i % purchases.length] }),
  DeviceInventory: (r, i) => ({ model: devices[i % devices.length] }),
  EquipmentRoster: (r, i) => ({ employeeName: staff[i % staff.length] }),
  OfficeAsset: (r, i) => ({ assetName: assets[i % assets.length] }),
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
