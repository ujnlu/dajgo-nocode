// 账户与交易是私人记录，播种器不预置；这里经仓库与业务规则写入，让日历、日详情与仪表盘有真实数据。
import { domainRepository } from './server/manus-domain/repository';
const owner = { id: 'persona-owner', role: 'owner' } as any;
type Row = { id: string } & Record<string, unknown>;
const rows = (e: string) => domainRepository.list(e, owner) as unknown as Row[];
const day = (n: number) => new Date(Date.UTC(2026, 8, 6) + n * 86400000).toISOString().slice(0, 10);
const ACCOUNTS = [['Everyday Chequing', 'Checking', 'TD Bank', 3200], ['Emergency Savings', 'Savings', 'TD Bank', 12500], ['Cash Wallet', 'Cash', null, 180], ['Joint Chequing', 'Checking', 'RBC', 2400], ['Digital Wallet', 'Wallet', 'PayPal', 260]];
let accounts = 0;
for (const [name, kind, institution, openingBalance] of ACCOUNTS) {
  if (rows('Account').some(a => a.name === name)) continue;
  try { domainRepository.create('Account', { name, kind, institution, openingBalance, active: true }, owner); accounts += 1; } catch (error) { /* seeded already */ }
}
const TX: Array<[string, string, number, number, string | null, string | null, string | null, string | null]> = [
  ['Rent — September', 'Expense', -5, 1850, 'Housing', 'Everyday Chequing', 'Rent', 'Maple Property Mgmt'],
  ['Grocery run — Loblaws', 'Expense', -4, 212.4, 'Groceries', 'Everyday Chequing', 'Groceries budget', 'Loblaws'],
  ['Grocery run — Costco', 'Expense', -2, 318.75, 'Groceries', 'Everyday Chequing', 'Groceries budget', 'Costco'],
  ['Grocery top-up', 'Expense', -1, 96.2, 'Groceries', 'Cash Wallet', 'Groceries budget', 'FreshCo'],
  ['Weekend market', 'Expense', 0, 214.9, 'Groceries', 'Cash Wallet', 'Groceries budget', 'Farmers Market'],
  ['Car loan payment', 'Payment', -1, 420, 'Transport', 'Everyday Chequing', 'Car payment', 'Scotiabank'],
  ['September salary', 'Income', -6, 5400, 'Salary', 'Everyday Chequing', null, 'Employer'],
  ['Freelance invoice #41', 'Income', -3, 900, 'Salary', 'Everyday Chequing', null, 'Design client'],
  ['Metro top-up', 'Expense', -3, 40, 'Transport', 'Cash Wallet', null, 'Transit'],
  ['Netflix', 'Expense', -2, 22.99, 'Subscriptions', 'Digital Wallet', 'Streaming bundle', 'Netflix'],
  ['Hydro pre-payment', 'Expense', -8, 60, 'Utilities', 'Everyday Chequing', 'Hydro', 'Hydro One'],
  ['Coffee & lunch', 'Expense', 0, 34.5, 'Groceries', 'Cash Wallet', null, 'Local café'],
];
let made = 0;
for (const [title, kind, offset, amount, category, account, plannedBill, payee] of TX) {
  if (rows('Transaction').some(t => t.title === title)) continue;
  try { domainRepository.create('Transaction', { title, kind, date: day(offset), amount, category, account, plannedBill, payee }, owner); made += 1; } catch (error) { console.log('skip', title, String(error).slice(0, 80)); }
}
const bills = rows('PlannedBill');
console.log(JSON.stringify({ accounts, transactions: made, bills: bills.length, overspent: bills.filter(b => b.status === 'overspent').map(b => `${b.name}:${b.actualAmount}/${b.expectedAmount}`), alerts: rows('AlertRecord').length }));
