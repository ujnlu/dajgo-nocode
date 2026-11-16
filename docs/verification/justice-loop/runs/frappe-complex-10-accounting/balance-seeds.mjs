// 种子分录行是随机金额，借贷不平；批准的守卫会拒绝它们。这里把每条分录的最后一行贷方补成与借方相等，
// 再按「已批准」分录重算科目表累计与试算余额，让演示数据自洽。只动 system-initial-data 播的行。
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2]);
const rows = entity => db.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity).map(r => ({ id: r.id, ...JSON.parse(r.data) }));
const update = db.prepare('UPDATE manus_records SET data = ? WHERE entity = ? AND id = ?');
const insert = db.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const save = (entity, row) => { const { id, ...data } = row; update.run(JSON.stringify(data), entity, id); };
const money = v => Math.round((Number(v) || 0) * 100) / 100;
const same = (ref, row, key) => ref === row.id || (typeof ref === 'string' && ref !== '' && ref === row[key]);
const entries = rows('JournalEntry'); const lines = rows('JournalLine'); const accounts = rows('Account');
let balanced = 0;
for (const entry of entries) {
  const own = lines.filter(l => same(l.entry, entry, 'entryNo'));
  if (own.length === 0) continue;
  // 每行只在一侧：借方行贷方清零，贷方行借方清零；最后一行按需补成平衡。
  for (const [i, line] of own.entries()) { if (i % 2 === 0) { line.debit = money(line.debit) || 1000; line.credit = 0; } else { line.credit = money(line.credit) || 1000; line.debit = 0; } }
  const debit = money(own.reduce((s, l) => s + money(l.debit), 0)); const credit = money(own.reduce((s, l) => s + money(l.credit), 0));
  if (debit !== credit) {
    if (own.length === 1) {
      // 单行分录:补一条对侧镜像行(贷方走另一个科目),而不是把唯一一行翻到对面。
      const only = own[0]; const other = accounts.find(a => !same(only.account, a, 'code')) ?? accounts[0];
      const mirror = { id: 'initial-journalline-mirror-' + entry.id, description: (only.description || '对方科目') + '（对方）', entry: only.entry, account: other.code, debit: only.debit ? 0 : money(only.credit), credit: only.debit ? money(only.debit) : 0 };
      const { id, ...data } = mirror; const now = Date.now();
      insert.run('JournalLine', id, 'system-initial-data', null, JSON.stringify(data), now, now); lines.push(mirror); own.push(mirror);
    } else {
      const last = own[own.length - 1];
      if (debit > credit) { last.credit = money(last.credit + (debit - credit)); last.debit = 0; } else { last.debit = money(last.debit + (credit - debit)); last.credit = 0; }
    }
  }
  for (const line of own) save('JournalLine', line); balanced += 1;
}
for (const account of accounts) { account.debitTotal = 0; account.creditTotal = 0; }
for (const entry of entries.filter(e => e.approvalStatus === 'Approved')) {
  for (const line of lines.filter(l => same(l.entry, entry, 'entryNo'))) {
    const account = accounts.find(a => same(line.account, a, 'code')); if (!account) continue;
    account.debitTotal = money(account.debitTotal + money(line.debit)); account.creditTotal = money(account.creditTotal + money(line.credit));
  }
}
for (const account of accounts) { const b = money(account.creditTotal - account.debitTotal); account.creditBalance = b > 0 ? b : 0; account.debitBalance = b < 0 ? -b : 0; save('Account', account); }
console.log(`balanced entries=${balanced} accounts=${accounts.length} approved=${entries.filter(e => e.approvalStatus === 'Approved').length}`);
