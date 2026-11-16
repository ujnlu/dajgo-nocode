import fs from 'node:fs';
const dir = process.argv[2] || '/tmp/jt-budget/app/generated-app/industry/fixture-review';
const load = n => JSON.parse(fs.readFileSync(`${dir}/${n}.json`, 'utf8'));
const save = (n, j) => fs.writeFileSync(`${dir}/${n}.json`, JSON.stringify(j, null, 1));
const has = n => fs.existsSync(`${dir}/${n}.json`);
const cyc = (a, i) => a[i % a.length];
const clean = r => { for (const k of Object.keys(r)) if (r[k] === null || r[k] === undefined) delete r[k]; return r; };
const fill = (name, rows, map) => { if (!has(name)) return; const j = load(name); j.records = j.records.map((r, i) => clean({ ...r, ...map(cyc(rows, i), i, r) })); save(name, j); };
const d = n => new Date(Date.UTC(2026, 8, 6) + n * 86400000).toISOString().slice(0, 10);
fill('Category', [['Housing', 'Expense', 'Blue'], ['Utilities', 'Expense', 'Amber'], ['Groceries', 'Expense', 'Green'], ['Transport', 'Expense', 'Grey'], ['Subscriptions', 'Expense', 'Purple'], ['Salary', 'Income', 'Green']], ([name, kind, colour]) => ({ name, kind, colour, note: kind === 'Income' ? 'Monthly pay and bonuses' : `${name} spending` }));
fill('Account', [['Everyday Chequing', 'Checking', 'TD Bank', 3200, true], ['Emergency Savings', 'Savings', 'TD Bank', 12500, true], ['Cash Wallet', 'Cash', null, 180, true], ['Joint Chequing', 'Checking', 'RBC', 2400, true], ['Travel Savings', 'Savings', 'Tangerine', 4100, false], ['Digital Wallet', 'Wallet', 'PayPal', 260, true]], ([name, kind, institution, openingBalance, active]) => ({ name, kind, institution, openingBalance, active }));
fill('Liability', [['Visa Infinite', 'Credit card', 'TD Bank', 2840, 12000, 19.99, 18], ['Car Loan', 'Loan', 'Scotiabank', 14600, null, 6.45, 5], ['Home Line of Credit', 'Line of credit', 'RBC', 21000, 60000, 7.2, 28], ['Mastercard Cashback', 'Credit card', 'BMO', 640, 8000, 20.99, 12], ['Student Loan', 'Loan', 'NSLSC', 8300, null, 4.75, 20], ['Store Card', 'Credit card', 'Canadian Tire', 190, 3000, 25.99, 8]], ([name, kind, institution, balance, creditLimit, interestRate, dueDay]) => ({ name, kind, institution, balance, creditLimit, interestRate, dueDay }));
fill('IncomeSource', [['Monthly Salary', 'Salary', 5400, 'Monthly', d(9), 'Everyday Chequing'], ['Freelance Design', 'Freelance', 900, 'Bi-weekly', d(4), 'Everyday Chequing'], ['Basement Rental', 'Rental', 1200, 'Monthly', d(25), 'Joint Chequing'], ['Dividends', 'Investment', 210, 'Yearly', d(80), 'Emergency Savings'], ['Year-end Bonus', 'Salary', 3000, 'Yearly', d(110), 'Everyday Chequing'], ['Tutoring', 'Other', 320, 'Monthly', d(14), 'Cash Wallet']], ([name, kind, expectedAmount, frequency, nextDate, account]) => ({ name, kind, expectedAmount, frequency, nextDate, account }));
const BILLS = [
  ['Rent', 'Housing', 1850, d(-5), 'Monthly', 5, 'Everyday Chequing', null, true, 'planned', false],
  ['Hydro', 'Utilities', 145, d(2), 'Monthly', 3, 'Everyday Chequing', null, false, 'planned', true],
  ['Internet', 'Utilities', 89, d(4), 'Monthly', 3, 'Everyday Chequing', null, false, 'planned', true],
  ['Groceries budget', 'Groceries', 800, d(0), 'Monthly', 0, 'Everyday Chequing', null, false, 'overspent', false],
  ['Car payment', 'Transport', 420, d(-1), 'Monthly', 5, null, 'Car Loan', true, 'paid', false],
  ['Visa minimum', 'Housing', 260, d(12), 'Evry 2nd.Wed', 2, null, 'Visa Infinite', false, 'planned', true],
  ['Streaming bundle', 'Subscriptions', 46, d(8), 'Monthly', 1, 'Digital Wallet', null, false, 'planned', false],
  ['Gym membership', 'Subscriptions', 65, d(15), 'Bi-weekly', 2, 'Everyday Chequing', null, false, 'planned', false],
  ['Home insurance', 'Housing', 1320, d(60), 'Yearly', 14, 'Joint Chequing', null, false, 'planned', true],
  ['Transit pass', 'Transport', 156, d(20), 'Evry 2nd.Wed', 3, 'Cash Wallet', null, false, 'planned', false],
  ['Phone plan', 'Utilities', 72, null, 'Monthly', 3, 'Everyday Chequing', null, false, 'planned', false],
  ['Dentist (one-off)', 'Housing', 340, null, 'One-time', 7, 'Emergency Savings', null, false, 'planned', false]];
fill('PlannedBill', BILLS, ([name, category, expectedAmount, dueDate, frequency, reminderDays, account, liability, checked, status, isReminder]) => ({ name, category, expectedAmount, dueDate, frequency, reminderDays, account, liability, checked, checkedAt: checked ? new Date(Date.UTC(2026, 8, 4, 13, 20)).toISOString() : null, status, isReminder, sortKey: `${frequency === 'Evry 2nd.Wed' ? '0' : '1'}|${dueDate ?? '9999-12-31'}|${name}`, note: status === 'overspent' ? 'Went past the plan this month' : null }));
const TX = [
  ['Rent — September', 'Expense', d(-5), 1850, 'Housing', 'Everyday Chequing', null, 'Rent', 'Maple Property Mgmt'],
  ['Grocery run — Loblaws', 'Expense', d(-4), 212.4, 'Groceries', 'Everyday Chequing', null, 'Groceries budget', 'Loblaws'],
  ['Grocery run — Costco', 'Expense', d(-2), 318.75, 'Groceries', 'Everyday Chequing', null, 'Groceries budget', 'Costco'],
  ['Grocery top-up', 'Expense', d(-1), 96.2, 'Groceries', 'Cash Wallet', null, 'Groceries budget', 'FreshCo'],
  ['Weekend market', 'Expense', d(0), 214.9, 'Groceries', 'Cash Wallet', null, 'Groceries budget', 'Farmers Market'],
  ['Car loan payment', 'Payment', d(-1), 420, 'Transport', 'Everyday Chequing', 'Car Loan', 'Car payment', 'Scotiabank'],
  ['September salary', 'Income', d(-6), 5400, 'Salary', 'Everyday Chequing', null, null, 'Employer'],
  ['Freelance invoice #41', 'Income', d(-3), 900, 'Salary', 'Everyday Chequing', null, null, 'Design client'],
  ['Metro top-up', 'Expense', d(-3), 40, 'Transport', 'Cash Wallet', null, null, 'Transit'],
  ['Netflix', 'Expense', d(-2), 22.99, 'Subscriptions', 'Digital Wallet', null, 'Streaming bundle', 'Netflix'],
  ['Visa payment', 'Payment', d(-7), 300, 'Housing', 'Everyday Chequing', 'Visa Infinite', null, 'TD Visa'],
  ['Hydro pre-payment', 'Expense', d(-8), 60, 'Utilities', 'Everyday Chequing', null, 'Hydro', 'Hydro One']];
fill('Transaction', TX, ([title, kind, date, amount, category, account, liability, plannedBill, payee]) => ({ title, kind, date, amount, category, account, liability, plannedBill, payee }));
fill('AlertRecord', [['Bill due: Hydro', 'Due soon', 'Hydro', 2, 'sent'], ['Overspent: Groceries budget', 'Overspent', 'Groceries budget', 0, 'sent'], ['Bill due: Internet', 'Due soon', 'Internet', 4, 'failed'], ['SMTP test from smtp.gmail.com', 'Test email', null, -2, 'sent'], ['Bill due: Visa minimum', 'Due soon', 'Visa minimum', 12, 'sent'], ['Bill due: Streaming bundle', 'Due soon', 'Streaming bundle', 8, 'sent'], ['Bill due: Gym membership', 'Due soon', 'Gym membership', 15, 'failed'], ['Bill due: Transit pass', 'Due soon', 'Transit pass', 20, 'sent']], ([subject, kind, plannedBill, offset, status], i) => { const forDate = d(offset); return { subject: kind === 'Due soon' ? `${subject} on ${forDate}` : subject, kind, plannedBill, recipient: 'owner@budget.example.test', forDate, status, dedupeKey: `${kind}|${plannedBill ?? 'none'}|${forDate}`, body: kind === 'Overspent' ? 'Expected 800.00, actual 842.25 — over the threshold.' : kind === 'Test email' ? 'If you can read this, SMTP works.' : `${plannedBill} is due on ${forDate}.`, sentAt: new Date(Date.UTC(2026, 8, 6 - Math.max(1, i), 7, 15)).toISOString() }; });
fill('Setting', [['Household budget', 'smtp.gmail.com', 587, 'budget.alerts@example.test', 'app-password-not-real', 'owner@budget.example.test', 3, 'Percent of expected', 5, 'America/Toronto']], ([name, smtpHost, smtpPort, smtpEmail, smtpPassword, alertRecipient, defaultReminderDays, overspendMode, overspendValue, timezone], i) => ({ name: i === 0 ? name : `${name} (profile ${i + 1})`, smtpHost, smtpPort: smtpPort + i, smtpEmail, smtpPassword, alertRecipient, defaultReminderDays: defaultReminderDays + i, overspendMode: i % 2 === 0 ? overspendMode : 'Fixed amount over', overspendValue: overspendValue + i * 5, timezone: ['America/Toronto', 'America/New_York', 'Europe/London', 'Asia/Shanghai', 'UTC'][i % 5], lastTestedAt: i === 0 ? new Date(Date.UTC(2026, 8, 4, 7, 15)).toISOString() : null, lastResetOn: i === 0 ? '2026-09-01' : null }));
console.log('reviewed');
