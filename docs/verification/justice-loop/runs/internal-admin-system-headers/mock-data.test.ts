// 「所有数据必须使用 mock 数据，不得把附件中的真实数据行写入文案或交付物」——把它变成
// 可核对的断言。
//
// 核对的对象是 `industry/fixture-plan.json`：种子库就是从它写进去的，也就是交付物里唯一
// 存着演示数据的文件。（不读运行库：vitest 进程拿到的是一个独立的空库，`list()` 在那里
// 恒为 0 条——实测过，这不是权限问题。）
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const plan = JSON.parse(readFileSync(
  path.join(import.meta.dirname, '../../industry/fixture-plan.json'), 'utf8')) as {
    entities: { entity: string; records: Record<string, unknown>[] }[];
  };
const recordsOf = (entity: string) => plan.entities.find(row => row.entity === entity)?.records ?? [];

// 交付自己写下的演示名字。附件里的真实数据行不在这份表里，所以「全部命中」等价于
// 「没有一行来自附件」。
const SEEDED: Record<string, readonly string[]> = {
  Contract: ['恒盛物业年度房租合同', '明远办公用品采购框架', '星辰云服务年度订阅', '博思人力外包服务',
    '嘉禾年度团建策划', '远航设备租赁协议', '新宇官网维护服务', '康泰保洁月度服务',
    '锐驰差旅代理协议', '盛世宣传物料印刷', '汇通财税顾问服务', '天成前台安保服务'],
  PurchaseRecord: ['农夫山泉 19L 桶装水', '松露梦龙雪糕', '乐事薯片家庭装', '雀巢速溶咖啡',
    'A4 复印纸', '中性笔（黑）', '会议白板笔', '一次性纸杯', '苏打饼干', '鲜橙汁', '抽纸整箱', '文件收纳盒'],
  DeviceInventory: ['戴尔 U2723QE 27 英寸 4K 显示器', '联想 ThinkPad X1 Carbon', '罗技 MX Keys 键鼠套装',
    '雷蛇雷电扩展坞', '索尼 WH-1000XM5 耳机', 'AOC 24 英寸办公显示器'],
};
const IDENTITY: Record<string, string> = {
  Contract: 'contractName', PurchaseRecord: 'itemName', DeviceInventory: 'model',
};

describe('演示数据全部是 mock，没有一行来自附件', () => {
  for (const [entity, allowed] of Object.entries(SEEDED)) {
    it(`${entity} 的每一行都在这份交付自己的演示词表里`, () => {
      const records = recordsOf(entity);
      expect(records.length).toBeGreaterThan(0);
      for (const record of records) {
        expect(allowed).toContain(String(record[IDENTITY[entity]]));
      }
    });
  }

  it('整份种子计划里没有附件文件名或附件专有内容的痕迹', () => {
    const traces = /beverages\.csv|snacks\.csv|equipment-roster\.csv|office-assets\.csv|labubu|wishlist|cat-supplies|求和项/iu;
    expect(JSON.stringify(plan)).not.toMatch(traces);
  });

  it('每个实体都播了记录 —— 空表也是「演示数据不齐」', () => {
    for (const row of plan.entities) expect(row.records.length).toBeGreaterThan(0);
  });
});
