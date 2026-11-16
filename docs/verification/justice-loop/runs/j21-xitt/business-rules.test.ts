import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-admin', role: 'admin' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, admin) as Record<string, unknown>;
const num = (value: unknown) => Number(value);

function seed() {
  const destination = domainRepository.create('Destination', { name: '测试目的地', country: '西班牙', region: '地中海' }, admin);
  const hotel = domainRepository.create('Hotel', { name: '测试酒店', destination: destination.id, stars: 4, pricePerNight: 100, status: '在售' }, admin);
  const room = domainRepository.create('RoomType', { name: '测试房型', hotel: hotel.id, capacity: 2, pricePerNight: 120, board: '含早餐' }, admin);
  const flight = domainRepository.create('Flight', { flightNo: 'TS999', airline: 'Test Air', origin: 'DUS', destination: destination.id, departAt: '2026-10-01T06:00:00.000Z', price: 150, seatsLeft: 10, status: '正常' }, admin);
  const pkg = domainRepository.create('TourPackage', { name: '测试套餐', tripType: '套餐', destination: destination.id, hotel: hotel.id, flight: flight.id, nights: 7, pricePerPerson: 700, status: '在售' }, admin);
  const customer = domainRepository.create('Customer', { name: '测试客户', segment: '家庭', country: '德国' }, admin);
  return { destination, hotel, room, flight, pkg, customer };
}

describe('XITT 业务规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT xitt'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT xitt'); domainDatabase.exec('RELEASE SAVEPOINT xitt'); });

  it('动态打包：套餐 × 人数得出总价，成本与计税方式缺省填上，目的地/酒店/航班从套餐带下来', () => {
    const s = seed();
    const booking = domainRepository.create('Booking', { tripType: '套餐', customer: s.customer.id, package: s.pkg.id, checkIn: '2026-10-01', checkOut: '2026-10-08', travelers: 2 }, admin);
    expect(num(booking.totalPrice)).toBe(1400);
    expect(num(booking.cost)).toBe(1050);
    expect(String(booking.vatScheme)).toContain('§25');
    expect(booking.destination).toBe(s.destination.id);
    expect(booking.hotel).toBe(s.hotel.id);
    expect(num(read('Booking', booking.id).grossMargin)).toBe(350);
    const hotelOnly = domainRepository.create('Booking', { tripType: '仅酒店', customer: s.customer.id, hotel: s.hotel.id, roomType: s.room.id, checkIn: '2026-10-01', checkOut: '2026-10-04', travelers: 2 }, admin);
    expect(num(hotelOnly.totalPrice)).toBe(360);
    expect(() => domainRepository.create('Booking', { tripType: '套餐', customer: s.customer.id, package: s.pkg.id, checkIn: '2026-10-08', checkOut: '2026-10-01', travelers: 1 }, admin)).toThrow(/不得早于/);
  });

  it('支付确认成功后预订进入已支付；退款后预订取消；发票带差別課税标注', () => {
    const s = seed();
    const booking = domainRepository.create('Booking', { tripType: '套餐', customer: s.customer.id, package: s.pkg.id, checkIn: '2026-10-01', travelers: 1, status: '待支付' }, admin);
    const payment = domainRepository.create('Payment', { booking: booking.id, method: 'Klarna', status: '待处理' }, admin);
    expect(num(payment.amount)).toBe(700);
    const paid = domainRepository.transition('Payment', payment.id, '成功', payment.version, admin);
    expect(paid.status).toBe('成功');
    expect(String(paid.paidAt ?? '')).not.toBe('');
    expect(read('Booking', booking.id).status).toBe('已支付');
    domainRepository.transition('Payment', payment.id, '已退款', paid.version, admin);
    expect(read('Booking', booking.id).status).toBe('已取消');
    const invoice = domainRepository.create('Invoice', { booking: booking.id, amount: 700, issuedOn: '2026-10-02', status: '已开具' }, admin);
    expect(String(invoice.vatNote)).toContain('Sonderregelung für Reiseleistungen');
  });

  it('航空服务：发送 EU261 变更通知把航班置为「变更」并在发件箱留下一封通知', () => {
    const s = seed();
    const before = (domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_outbox').get() as { n: number }).n;
    const result = domainRepository.runAction('Flight', s.flight.id, 'notify-change', s.flight.version, admin);
    expect(result.record.status).toBe('变更');
    expect(read('Flight', s.flight.id).status).toBe('变更');
    const after = (domainDatabase.prepare('SELECT COUNT(*) AS n FROM manus_outbox').get() as { n: number }).n;
    expect(after).toBe(before + 1);
    const latest = domainDatabase.prepare('SELECT title, body FROM manus_outbox ORDER BY rowid DESC LIMIT 1').get() as { title: string; body: string };
    expect(latest.title).toContain('EU261');
    expect(latest.body).toContain('TS999');
  });
});
