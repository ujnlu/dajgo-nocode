import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
// 6 个 sector:5 个有效,1 个已软删除(active=false,带软删除时间)。
const sectors = [
  ['制造业', '制造', '机械、汽车、电子等生产制造企业。', 10, true],
  ['信息技术', '科技', '软件、互联网与 IT 服务。', 20, true],
  ['金融服务', '金融', '银行、保险、证券与支付。', 30, true],
  ['农业与食品', '农业', '种植、养殖与食品加工。', 40, true],
  ['零售与电商', '零售', '实体零售与线上电商。', 50, true],
  ['能源与公用事业', '公共事业', '电力、燃气、供水；已于 2026-08 软删除。', 60, false],
];
ed('Sector', (r, i) => { const s = sectors[i]; r.name = s[0]; r.category = s[1]; r.description = s[2]; r.sortOrder = s[3]; r.active = s[4]; if (s[4]) delete r.deactivatedAt; else r.deactivatedAt = '2026-08-28T09:15:00.000Z'; delete r.renamedFrom; });
console.log('settori seeds merged');
