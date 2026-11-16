import { sharedFile } from './paths.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {buildPeriodReport} = await import(await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/period-report.ts'));
const plan={entities:[{name:'Charge',fields:[{name:'amount'},{name:'date'},{name:'state'}]},{name:'Cost',fields:[{name:'amount'},{name:'date'}]}]};
const spec={id:'ledger',label:'Ledger',roles:['admin'],currency:'USD',sources:[{key:'revenue',entity:'Charge',field:'amount',dateField:'date',where:[{field:'state',operator:'!=',value:'canceled'}]},{key:'cost',entity:'Cost',field:'amount',dateField:'date'}],columns:[{key:'revenue',label:'Revenue'},{key:'cost',label:'Cost'},{key:'profit',label:'Profit',formula:'revenue - cost'}]};
const records={Charge:[{date:'2026-01-01',amount:.1,state:'active'},{date:'2026-01-31',amount:.2,state:'active'},{date:'2026-02-01',amount:30,state:'active'},{date:'2026-02-01',amount:999,state:'canceled'},{date:'2025-12-31',amount:200,state:'active'}],Cost:[{date:'2026-02-05',amount:10}]};
const reader={list:entity=>records[entity],get:()=>{throw new Error('unexpected relation');}};
test('month/year reports use business dates, cancellation exclusions, decimal sums and declared profit',()=>{
 const year=buildPeriodReport(plan,spec,2026,undefined,reader);
 assert.equal(year.rows.length,12);assert.equal(year.rows[0].values.revenue,.3);
 assert.equal(year.totals.revenue,30.3);assert.equal(year.totals.profit,20.3);
 const month=buildPeriodReport(plan,spec,2026,2,reader);
 assert.equal(month.rows.length,1);assert.equal(month.totals.profit,20);
 assert.throws(()=>buildPeriodReport(plan,spec,2026,13,reader),/period/);
});

test('aggregate: count counts the rows that land in the period; a source with neither field nor count is refused by name',()=>{
 const countSpec={id:'ops',label:'Ops',roles:['admin'],currency:'BRL',sources:[{key:'charges',entity:'Charge',aggregate:'count',dateField:'date',where:[{field:'state',operator:'!=',value:'canceled'}]},{key:'revenue',entity:'Charge',field:'amount',dateField:'date'}],columns:[{key:'charges',label:'Charges'},{key:'revenue',label:'Revenue'}]};
 const year=buildPeriodReport(plan,countSpec,2026,undefined,reader);
 assert.equal(year.rows[0].values.charges,2,'two January charges count as 2, not as their amounts');
 assert.equal(year.rows[1].values.charges,1,'the canceled February charge is excluded by where');
 assert.equal(year.totals.charges,3);
 assert.deepEqual(year.columns.map(column=>column.kind),['count','amount'],'the renderer formats a counted column as a number, so the server says which one it is');
 assert.equal(year.totals.revenue,1029.3,'a sum source beside a count source still sums');
 const broken={...countSpec,sources:[{key:'x',entity:'Charge',dateField:'date'}],columns:[{key:'x',label:'x'}]};
 assert.throws(()=>buildPeriodReport(plan,broken,2026,undefined,reader),/field or aggregate: count/);
});

test('a row without the business date lands in no period instead of failing the report; a malformed date still fails by name',()=>{
 const sparse={Charge:[{date:'2026-01-01',amount:10,state:'active'},{amount:5,state:'active'},{date:null,amount:7,state:'active'}],Cost:[]};
 const sparseReader={list:entity=>sparse[entity],get:()=>{throw new Error('unexpected relation');}};
 const year=buildPeriodReport(plan,spec,2026,undefined,sparseReader);
 assert.equal(year.totals.revenue,10,'rows without a date are skipped, not summed into a period and not fatal');
 const broken={Charge:[{date:'gestern',amount:10,state:'active'}],Cost:[]};
 assert.throws(()=>buildPeriodReport(plan,spec,2026,undefined,{list:entity=>broken[entity],get:()=>{throw new Error('x');}}),/business date/);
});

// 一列比率(违约率、毛利率、达成率 —— 报表里最常见的一类计算列)在任何分母为零的月份
// 会算出 Infinity,而 `calculate` 以前对此 `throw`,于是**整张年表**答 500:十一个月好的
// 数字被一个空月份带走。同一函数上面那条注释已经为「没有业务日期的一行」学过同一课
// (MPU OS round-31),`derived` 的 formula 也早就把除以零画成空单元格。这里对齐它们。
// 实测:一份微额信贷交付(LJS Microcrédito,`justice-apps/ljs-r2`)的季报
// `incumprimento / carteira * 100`,一月组合为零 → `Invalid report formula` 500,
// 而 `verify`、`smoke` 与 `judge --url 98` 全绿。出厂 417 个行业包一个 `reports` 都没有。
test('a zero denominator empties that one ratio cell instead of failing the whole report',()=>{
 const ratio={id:'risk',label:'Risk',roles:['admin'],currency:'MZN',
  sources:[{key:'book',entity:'Charge',field:'amount',dateField:'date',where:[{field:'state',operator:'!=',value:'canceled'}]},
           {key:'bad',entity:'Cost',field:'amount',dateField:'date'}],
  columns:[{key:'book',label:'Book'},{key:'bad',label:'Bad'},
           {key:'rate',label:'Rate %',formula:'bad / book * 100'}]};
 const year=buildPeriodReport(plan,ratio,2026,undefined,reader);
 assert.equal(year.rows.length,12);
 assert.equal(year.rows[1].values.rate,33.33,'February has a book, so the ratio is computed');
 assert.ok(!('rate' in year.rows[5].values),'June has no book: the ratio cell is absent, not 0 and not Infinity');
 assert.equal(year.rows[5].values.book,0,'the sourced columns of that month are untouched');
 // 分母为零的那个月不再带走另外十一个月。
 assert.equal(year.rows.filter(row=>'rate' in row.values).length,2);
});
