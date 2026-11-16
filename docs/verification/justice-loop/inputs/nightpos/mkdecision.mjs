import fs from 'node:fs';
const R='/tmp/jt-fable-nightpos';
const d=JSON.parse(fs.readFileSync(R+'/delivery.out','utf8')).draft; d.mode='server';
const DELIVERY=/(评测访问契约|登录入口|eval\.|文档目的|文档版本|本期不包含|待决策项|上线多门店前|网络中断|可用性|触屏)/;
const AUTH=/(商户|门店|人员|账号|任职|岗位|角色|授权|数据范围|经营设置|营业事实|快照|生命周期|FLOW-|开台|点单|结账|桌台|楼面|商品|推荐人|佣金|顾客|积分|寄存|库存|调拨|排班|勤怠|工资|提成|套餐|账单|合同|审计|通知|AC-|BR-|税|服务费|手续费|总额|营业日|报表|汇总|区域)/;
for(const s of d.evidence){ if(/^#/.test(s.text)){s.scope='current';s.purpose='other';s.mode=null;continue;} if(/^\|/.test(s.text)&&/eval\./.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';continue;} if(DELIVERY.test(s.text)){s.scope='current';s.purpose='delivery';s.mode='server';} else if(AUTH.test(s.text)){s.scope='current';s.purpose='business-authority';s.mode='server';} else {s.scope='current';s.purpose='other';s.mode=null;} }
fs.writeFileSync(R+'/decision.json',JSON.stringify(d,null,1)); console.log(d.evidence.filter(s=>s.mode).length,'server spans of',d.evidence.length);
