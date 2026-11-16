import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const admin: DomainActor = { id: 'rules-admin', role: 'admin' };
const png = 'data:image/png;name=probe.png;sha256=' + '0'.repeat(64) + ';base64,';
function seed() {
  const category = domainRepository.create('Category', { name: '测试分类' }, admin);
  const seller = domainRepository.create('User', { name: '测试卖家', role: 'user' }, admin);
  const buyer = domainRepository.create('User', { name: '测试买家', role: 'user' }, admin);
  const other = domainRepository.create('User', { name: '另一买家', role: 'user' }, admin);
  const product = domainRepository.create('Product', { title: '测试商品', description: 'x', price: 100, category: category.id, condition: '全新', seller: seller.id, listedOn: '2026-09-01', status: '在售', photo: 'https://images.unsplash.com/photo-1?auto=format' }, admin);
  const as = (row: { id: string }): DomainActor => ({ id: `rules-${row.id}`, role: 'user', subjectId: row.id } as DomainActor);
  return { category, seller, buyer, other, product, as };
}
const offer = (s: ReturnType<typeof seed>, buyer: { id: string }, amount = 80) =>
  domainRepository.create('Offer', { title: '', product: s.product.id, buyer: buyer.id, seller: s.seller.id, amount, offeredOn: '2026-09-05', status: '待处理' }, s.as(buyer));

describe('Ja Era 业务规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT jaera'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT jaera'); domainDatabase.exec('RELEASE SAVEPOINT jaera'); });

  it('只有卖家能接受或拒绝报价，买家不能对自己的商品报价', () => {
    const s = seed();
    const o = offer(s, s.buyer);
    expect(String(o.title)).toMatch(/测试买家/);
    expect(() => domainRepository.transition('Offer', o.id, '已接受', o.version, s.as(s.buyer))).toThrow(/卖家/);
    expect(() => domainRepository.create('Offer', { title: '', product: s.product.id, buyer: s.seller.id, seller: s.seller.id, amount: 50, offeredOn: '2026-09-05', status: '待处理' }, s.as(s.seller))).toThrow(/自己发布/);
  });

  it('接受一笔报价：商品已售出，其它待处理报价自动拒绝，已售出商品不能再报价', () => {
    const s = seed();
    const first = offer(s, s.buyer, 80);
    const second = offer(s, s.other, 90);
    domainRepository.transition('Offer', first.id, '已接受', first.version, s.as(s.seller));
    expect(domainRepository.get('Product', s.product.id, admin).status).toBe('已售出');
    expect(domainRepository.get('Offer', second.id, admin).status).toBe('已拒绝');
    expect(() => offer(s, s.other, 95)).toThrow(/不在售/);
  });

  it('只有买家本人能撤回；收藏同一商品只记一次；只能编辑自己的商品', () => {
    const s = seed();
    const o = offer(s, s.buyer);
    expect(() => domainRepository.transition('Offer', o.id, '已撤回', o.version, s.as(s.other))).toThrow(/买家本人/);
    domainRepository.transition('Offer', o.id, '已撤回', o.version, s.as(s.buyer));
    domainRepository.create('Favorite', { title: '', user: s.buyer.id, product: s.product.id, savedOn: '2026-09-05' }, s.as(s.buyer));
    expect(() => domainRepository.create('Favorite', { title: '', user: s.buyer.id, product: s.product.id, savedOn: '2026-09-05' }, s.as(s.buyer))).toThrow(/已经在收藏/);
    expect(() => domainRepository.update('Product', s.product.id, { description: '改' }, domainRepository.get('Product', s.product.id, admin).version, s.as(s.buyer))).toThrow(/自己发布/);
    expect(() => domainRepository.update('Product', s.product.id, { description: '改' }, domainRepository.get('Product', s.product.id, admin).version, s.as(s.seller))).not.toThrow();
  });
});
