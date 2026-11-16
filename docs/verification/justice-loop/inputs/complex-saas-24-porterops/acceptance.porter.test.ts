import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

// 需求验收（运行时证据）：预订晚数 / 重叠 / 超员、预订自动生成清洁任务与取消联动、
// 清洁费按伙伴定价模型计算、资产损益汇总只计已退房与已完成、角色边界。VITEST 下使用 :memory:。

const manager: DomainActor = { id: 'acc-manager', role: 'manager' };
const investor: DomainActor = { id: 'acc-investor', role: 'investor' };
const cleaner: DomainActor = { id: 'acc-cleaner', role: 'cleaner' };

const newProperty = (name: string, bedrooms = 2, maxGuests = 4) =>
  domainRepository.create('Property', { name, address: `${name} 1 号`, city: '里斯本', bedrooms, maxGuests, status: '在营' }, manager);

describe('预订管理：晚数自动计算、日期与人数校验、同资产不重叠', () => {
  it('晚数由入住 / 退房日期算出；退房不晚于入住、超员、日期重叠都被拒绝', () => {
    const property = newProperty('阿尔法玛老城公寓', 2, 4);
    const booking = domainRepository.create('Booking', { property: property.id, guestName: '陈伟', channel: 'Airbnb', checkIn: '2026-10-01', checkOut: '2026-10-05', nights: 1, guests: 2, grossAmount: 580, netPayout: 493, status: '已确认' }, manager);
    expect(Number(booking.nights)).toBe(4);
    expect(Number(domainRepository.get('Booking', String(booking.id), manager).perNightPayout)).toBeCloseTo(123.25, 2);
    expect(() => domainRepository.create('Booking', { property: property.id, guestName: '李娜', channel: 'VRBO', checkIn: '2026-10-20', checkOut: '2026-10-20', nights: 1, guests: 2, netPayout: 100, status: '已确认' }, manager)).toThrow();
    expect(() => domainRepository.create('Booking', { property: property.id, guestName: '王芳', channel: 'VRBO', checkIn: '2026-10-20', checkOut: '2026-10-22', nights: 2, guests: 9, netPayout: 100, status: '已确认' }, manager)).toThrow(/上限/);
    expect(() => domainRepository.create('Booking', { property: property.id, guestName: '张磊', channel: 'Booking.com', checkIn: '2026-10-03', checkOut: '2026-10-07', nights: 4, guests: 2, netPayout: 400, status: '已确认' }, manager)).toThrow(/重叠/);
    const later = domainRepository.create('Booking', { property: property.id, guestName: '张磊', channel: 'Booking.com', checkIn: '2026-10-05', checkOut: '2026-10-07', nights: 2, guests: 2, netPayout: 400, status: '已确认' }, manager);
    expect(later.status).toBe('已确认');
  });

  it('办理入住 / 退房沿状态机推进并盖时间戳；已退房不能再取消', () => {
    const property = newProperty('河景顶层公寓', 3, 6);
    const booking = domainRepository.create('Booking', { property: property.id, guestName: 'Maria Silva', channel: 'Direct Booking', checkIn: '2026-09-01', checkOut: '2026-09-04', nights: 3, guests: 2, netPayout: 600, status: '已确认' }, manager);
    expect(() => domainRepository.transition('Booking', String(booking.id), '已退房', Number(booking.version), manager, {})).toThrow();
    const inHouse = domainRepository.transition('Booking', String(booking.id), '已入住', Number(booking.version), manager, {});
    expect(inHouse.status).toBe('已入住');
    expect(typeof inHouse.checkedInAt).toBe('string');
    const out = domainRepository.transition('Booking', String(booking.id), '已退房', Number(inHouse.version), manager, {});
    expect(out.status).toBe('已退房');
    expect(typeof out.checkedOutAt).toBe('string');
    expect(() => domainRepository.transition('Booking', String(booking.id), '已取消', Number(out.version), manager, { notes: '试图取消' })).toThrow();
  });
});

describe('清洁任务：预订自动生成、取消联动、按定价模型计费', () => {
  it('预订创建后自动生成一条退房日的「待分配」清洁任务；预订取消后未完成的清洁任务同步取消', () => {
    const property = newProperty('里贝拉河畔小屋', 1, 2);
    const booking = domainRepository.create('Booking', { property: property.id, guestName: 'John Carter', channel: 'Airbnb', checkIn: '2026-11-10', checkOut: '2026-11-13', nights: 3, guests: 2, netPayout: 300, status: '已确认' }, manager);
    const tasks = domainRepository.list('CleaningTask', manager).filter(task => task.booking === booking.id);
    expect(tasks).toHaveLength(1);
    expect(tasks[0].scheduledDate).toBe('2026-11-13');
    expect(tasks[0].status).toBe('待分配');
    const cancelled = domainRepository.transition('Booking', String(booking.id), '已取消', Number(booking.version), manager, { notes: '客人行程变更' });
    expect(cancelled.status).toBe('已取消');
    expect(domainRepository.get('CleaningTask', String(tasks[0].id), manager).status).toBe('已取消');
  });

  it('清洁费留空按伙伴定价模型算：每次固定 95、每卧室 38×2、每小时 22×3，议价金额以填写为准；分配给伙伴须先指定伙伴，自己执行可直接分配', () => {
    const property = newProperty('波希米亚阁楼', 2, 4);
    const booking = domainRepository.create('Booking', { property: property.id, guestName: 'Sophie Martin', channel: 'VRBO', checkIn: '2026-12-01', checkOut: '2026-12-04', nights: 3, guests: 2, netPayout: 360, status: '已确认' }, manager);
    const flat = domainRepository.create('CleaningPartner', { name: '晨光清洁服务', contactEmail: 'ops@morninglight-clean.pt', pricingModel: 'flat_fee_per_turnover', flatFee: 95, contractedAt: '2025-03-01', status: '合作中' }, manager);
    const perBedroom = domainRepository.create('CleaningPartner', { name: '洁美家政', contactEmail: 'hello@jiemei-lisboa.pt', pricingModel: 'per_bedroom', perBedroomRate: 38, contractedAt: '2025-06-15', status: '合作中' }, manager);
    const hourly = domainRepository.create('CleaningPartner', { name: 'Porto Sparkle', contactEmail: 'team@portosparkle.pt', pricingModel: 'hourly', hourlyRate: 22, contractedAt: '2025-09-01', status: '合作中' }, manager);
    const base = { booking: booking.id, property: property.id, scheduledDate: '2026-12-04', assignee: '清洁伙伴', status: '待分配' };
    const t1 = domainRepository.create('CleaningTask', { ...base, partner: flat.id }, manager);
    expect(Number(t1.amount)).toBe(95);
    const negotiated = domainRepository.create('CleaningTask', { ...base, partner: flat.id, amount: 80 }, manager);
    expect(Number(negotiated.amount)).toBe(80);
    const t2 = domainRepository.create('CleaningTask', { ...base, partner: perBedroom.id }, manager);
    expect(Number(t2.amount)).toBe(76);
    const t3 = domainRepository.create('CleaningTask', { ...base, partner: hourly.id, hours: 3 }, manager);
    expect(Number(t3.amount)).toBe(66);
    const bare = domainRepository.create('CleaningTask', { ...base }, manager);
    expect(() => domainRepository.transition('CleaningTask', String(bare.id), '已分配', Number(bare.version), manager, {})).toThrow(/伙伴/);
    const self = domainRepository.create('CleaningTask', { ...base, assignee: '自己' }, manager);
    const selfAssigned = domainRepository.transition('CleaningTask', String(self.id), '已分配', Number(self.version), manager, {});
    expect(selfAssigned.status).toBe('已分配');
    const assigned = domainRepository.transition('CleaningTask', String(t1.id), '已分配', Number(t1.version), manager, {});
    expect(assigned.status).toBe('已分配');
    expect(typeof assigned.assignedAt).toBe('string');
    // 伙伴换成按小时计费 4 小时后，费用随之重算
    const rehoured = domainRepository.update('CleaningTask', String(t3.id), { hours: 4 }, Number(t3.version), manager);
    expect(Number(rehoured.amount)).toBe(88);
  });
});

describe('清洁费不回溯与预订删除联动', () => {
  it('签约日期之前的清洁任务不计费，之后的按模型计费', () => {
    const property = newProperty('圣克鲁斯庭院屋', 2, 5);
    const partner = domainRepository.create('CleaningPartner', { name: 'Madrid Hogar Fresco', contactEmail: 'contacto@hogarfresco.es', pricingModel: 'per_bedroom', perBedroomRate: 42, contractedAt: '2026-06-01', status: '合作中' }, manager);
    const early = domainRepository.create('Booking', { property: property.id, guestName: '冯玥', channel: 'Airbnb', checkIn: '2026-05-10', checkOut: '2026-05-13', nights: 3, guests: 2, netPayout: 300, status: '已确认' }, manager);
    const late = domainRepository.create('Booking', { property: property.id, guestName: '何思琪', channel: 'Airbnb', checkIn: '2026-07-10', checkOut: '2026-07-13', nights: 3, guests: 2, netPayout: 300, status: '已确认' }, manager);
    const before = domainRepository.create('CleaningTask', { booking: early.id, property: property.id, scheduledDate: '2026-05-13', assignee: '清洁伙伴', partner: partner.id, status: '待分配' }, manager);
    const after = domainRepository.create('CleaningTask', { booking: late.id, property: property.id, scheduledDate: '2026-07-13', assignee: '清洁伙伴', partner: partner.id, status: '待分配' }, manager);
    expect(Number(before.amount)).toBe(0);
    expect(Number(after.amount)).toBe(84);
  });

  it('删除预订时自动生成而未开始的清洁任务一并删除；已分配的任务仍挡住删除', () => {
    const property = newProperty('海滨公寓', 2, 4);
    const partner = domainRepository.create('CleaningPartner', { name: 'Iberia Turnover Co.', contactEmail: 'bookings@iberiaturnover.com', pricingModel: 'flat_fee_per_turnover', flatFee: 100, contractedAt: '2026-01-01', status: '合作中' }, manager);
    const b1 = domainRepository.create('Booking', { property: property.id, guestName: 'Ana Pereira', channel: 'VRBO', checkIn: '2027-02-01', checkOut: '2027-02-04', nights: 3, guests: 2, netPayout: 300, status: '已确认' }, manager);
    const spawned = domainRepository.list('CleaningTask', manager).filter(task => task.booking === b1.id);
    expect(spawned).toHaveLength(1);
    domainRepository.remove('Booking', String(b1.id), Number(b1.version), manager);
    expect(domainRepository.list('CleaningTask', manager).filter(task => task.booking === b1.id)).toHaveLength(0);
    const b2 = domainRepository.create('Booking', { property: property.id, guestName: 'Daniel Kim', channel: 'VRBO', checkIn: '2027-03-01', checkOut: '2027-03-04', nights: 3, guests: 2, netPayout: 300, status: '已确认' }, manager);
    const task = domainRepository.list('CleaningTask', manager).find(item => item.booking === b2.id)!;
    const withPartner = domainRepository.update('CleaningTask', String(task.id), { partner: partner.id }, Number(task.version), manager);
    domainRepository.transition('CleaningTask', String(task.id), '已分配', Number(withPartner.version), manager, {});
    expect(() => domainRepository.remove('Booking', String(b2.id), Number(b2.version), manager)).toThrow(/引用/);
  });
});

describe('损益：资产汇总只计已入住/已退房收入与已确认清洁 / 已完成维护成本', () => {
  it('revenueTotal 只计已入住/已退房预订，cleaningCostTotal 从伙伴确认起计入，netProfit = 收入 − 清洁 − 运营 − 维护', () => {
    const property = newProperty('哥特区工作室', 1, 2);
    const done = domainRepository.create('Booking', { property: property.id, guestName: '周若楠', channel: 'Airbnb', checkIn: '2026-08-01', checkOut: '2026-08-05', nights: 4, guests: 2, netPayout: 1000, status: '已确认' }, manager);
    domainRepository.create('Booking', { property: property.id, guestName: '黄启明', channel: 'Airbnb', checkIn: '2026-08-20', checkOut: '2026-08-22', nights: 2, guests: 2, netPayout: 500, status: '已确认' }, manager);
    const inHouse = domainRepository.transition('Booking', String(done.id), '已入住', Number(done.version), manager, {});
    domainRepository.transition('Booking', String(done.id), '已退房', Number(inHouse.version), manager, {});
    let row = domainRepository.get('Property', String(property.id), manager);
    expect(Number(row.revenueTotal)).toBe(1000);
    expect(Number(row.bookingCount)).toBe(2);
    const partner = domainRepository.create('CleaningPartner', { name: 'Barcelona Limpieza Pro', contactEmail: 'servicio@bcnlimpieza.es', pricingModel: 'flat_fee_per_turnover', flatFee: 110, contractedAt: '2026-01-10', status: '合作中' }, manager);
    const task = domainRepository.list('CleaningTask', manager).find(item => item.booking === done.id)!;
    const withPartner = domainRepository.update('CleaningTask', String(task.id), { partner: partner.id }, Number(task.version), manager);
    expect(Number(withPartner.amount)).toBe(110);
    row = domainRepository.get('Property', String(property.id), manager);
    expect(Number(row.cleaningCostTotal ?? 0)).toBe(0);
    const assigned = domainRepository.transition('CleaningTask', String(task.id), '已分配', Number(withPartner.version), manager, {});
    const confirmed = domainRepository.transition('CleaningTask', String(task.id), '已确认', Number(assigned.version), manager, {});
    domainRepository.transition('CleaningTask', String(task.id), '已完成', Number(confirmed.version), manager, {});
    domainRepository.create('OperatingCost', { property: property.id, category: '互联网', costDate: '2026-08-03', amount: 40, recurring: true }, manager);
    const fix = domainRepository.create('MaintenanceTask', { property: property.id, title: '更换门锁电池', scheduledDate: '2026-08-10', cost: 25, status: '待处理' }, manager);
    const started = domainRepository.transition('MaintenanceTask', String(fix.id), '进行中', Number(fix.version), manager, {});
    domainRepository.transition('MaintenanceTask', String(fix.id), '已完成', Number(started.version), manager, {});
    row = domainRepository.get('Property', String(property.id), manager);
    expect(Number(row.cleaningCostTotal)).toBe(110);
    expect(Number(row.operatingCostTotal)).toBe(40);
    expect(Number(row.maintenanceCostTotal)).toBe(25);
    expect(Number(row.netProfit)).toBe(1000 - 110 - 40 - 25);
  });
});

describe('角色边界：投资者只读，清洁伙伴只看自己的任务', () => {
  it('投资者不能创建预订；清洁伙伴不能创建清洁任务，也读不到不属于自己的任务', () => {
    const property = newProperty('萨拉曼卡区公寓', 2, 4);
    expect(() => domainRepository.create('Booking', { property: property.id, guestName: 'Carlos Ruiz', channel: 'Airbnb', checkIn: '2027-01-01', checkOut: '2027-01-03', nights: 2, guests: 2, netPayout: 200, status: '已确认' }, investor)).toThrow();
    const booking = domainRepository.create('Booking', { property: property.id, guestName: 'Carlos Ruiz', channel: 'Airbnb', checkIn: '2027-01-01', checkOut: '2027-01-03', nights: 2, guests: 2, netPayout: 200, status: '已确认' }, manager);
    expect(() => domainRepository.create('CleaningTask', { booking: booking.id, property: property.id, scheduledDate: '2027-01-03', assignee: '清洁伙伴', status: '待分配' }, cleaner)).toThrow();
    const mine = domainRepository.list('CleaningTask', cleaner).filter(task => task.booking === booking.id);
    expect(mine).toHaveLength(0);
    expect(domainRepository.list('CleaningTask', manager).filter(task => task.booking === booking.id)).toHaveLength(1);
  });
});
