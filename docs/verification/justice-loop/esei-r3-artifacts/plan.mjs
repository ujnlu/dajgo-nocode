import fs from 'node:fs';
// `--apply --reviewed` 读 `industry/planning-response.json`（`fixture-plan.json` 是它的产物）。
const p = process.argv[2] || '/home/ubuntu/lhs/dajago/justice-apps/esei-r3/app/generated-app/industry/planning-response.json';
const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
const plan = doc.fixtures;
const E = n => plan.entities.find(x => x.entity === n);
const set = (n, records) => Object.assign(E(n), { mode: 'initial-data', records });
const rel = (key, pairs) => { const r = plan.relationships?.find(x => x.key === key); if (r) r.coverage = pairs; };

const TEACHERS = [
  ['Marta Solé', 'marta.sole@esei.es', 'MSc International Business'],
  ['Daniel Roca', 'daniel.roca@esei.es', 'BBA Business Administration'],
  ['Aisha Karim', 'aisha.karim@esei.es', 'MSc Digital Marketing'],
  ['Pau Vidal', 'pau.vidal@esei.es', 'BBA Business Administration'],
];
set('Teacher', TEACHERS.map(([fullName, schoolEmail, department]) => ({ fullName, schoolEmail, department })));

const CLASSES = [
  ['Global Strategy 2A', 'Marta Solé', '2026-09-07', 'Aula 204'],
  ['Consumer Behaviour 1B', 'Daniel Roca', '2026-09-07', 'Aula 108'],
  ['Digital Analytics 3C', 'Aisha Karim', '2026-09-08', 'Lab 3'],
  ['Corporate Finance 2D', 'Pau Vidal', '2026-09-09', 'Aula 211'],
];
set('ClassGroup', CLASSES.map(([className, teacher, classDate, room]) => ({ className, teacher, classDate, room })));
rel('ClassGroup-teacher-Teacher', CLASSES.map(([c, t]) => ({ sourceRecordId: c, targetRecordId: t })));

const NAMES = [
  'Lucía Ferrer', 'Noah Brennan', 'Ines Marchetti', 'Omar Haddad', 'Sofia Lindqvist', 'Mateo Duarte',
  'Chloé Bertrand', 'Ravi Menon', 'Emma Novak', 'Tomás Ibáñez', 'Yara Nasser', 'Jonas Weber',
  'Alba Requena', 'Ken Watanabe', 'Priya Nair', 'Lucas Moreau', 'Nadia Petrova', 'Diego Salas',
  'Hannah Fischer', 'Eitan Cohen', 'Marina Costa', 'Felix Andersson', 'Zoé Lambert', 'Karim Toure',
];
const PROGRAMMES = ['MSc International Business', 'BBA Business Administration', 'MSc Digital Marketing'];
const students = NAMES.map((fullName, i) => ({
  assignedNumber: `ESEI-${String(i + 1).padStart(4, '0')}`,
  fullName,
  classGroup: CLASSES[i % CLASSES.length][0],
  programme: PROGRAMMES[i % PROGRAMMES.length],
}));
set('Student', students);
rel('Student-classGroup-ClassGroup', students.map(s => ({ sourceRecordId: s.assignedNumber, targetRecordId: s.classGroup })));

const SESSIONS = [
  ['SESS-20260907-01', 'Global Strategy 2A', 'Marta Solé', '2026-09-07', 'open', '2026-09-07T08:02:00.000Z', null],
  ['SESS-20260907-02', 'Consumer Behaviour 1B', 'Daniel Roca', '2026-09-07', 'closed', '2026-09-07T10:01:00.000Z', '2026-09-07T10:09:00.000Z'],
  ['SESS-20260908-01', 'Digital Analytics 3C', 'Aisha Karim', '2026-09-08', 'prepared', null, null],
  ['SESS-20260909-01', 'Corporate Finance 2D', 'Pau Vidal', '2026-09-09', 'prepared', null, null],
];
set('AttendanceSession', SESSIONS.map(([sessionCode, classGroup, teacher, sessionDate, status, openedAt, closedAt]) => {
  const r = { sessionCode, classGroup, teacher, sessionDate, status };
  if (openedAt) r.openedAt = openedAt;
  if (closedAt) r.closedAt = closedAt;
  return r;
}));
rel('AttendanceSession-classGroup-ClassGroup', SESSIONS.map(s => ({ sourceRecordId: s[0], targetRecordId: s[1] })));
rel('AttendanceSession-teacher-Teacher', SESSIONS.map(s => ({ sourceRecordId: s[0], targetRecordId: s[2] })));

// 已签到的：第 1 节课（进行中）4 人，第 2 节课（已结束）6 人。
const checkIns = [];
const forClass = name => students.filter(s => s.classGroup === name);
const open1 = forClass('Global Strategy 2A').slice(0, 4);
const done2 = forClass('Consumer Behaviour 1B').slice(0, 6);
open1.forEach((s, i) => checkIns.push({ session: 'SESS-20260907-01', assignedNumber: s.assignedNumber, student: s.assignedNumber, confirmedAt: `2026-09-07T08:0${3 + i}:00.000Z` }));
done2.forEach((s, i) => checkIns.push({ session: 'SESS-20260907-02', assignedNumber: s.assignedNumber, student: s.assignedNumber, confirmedAt: `2026-09-07T10:0${2 + i}:00.000Z` }));
set('CheckIn', checkIns);
rel('CheckIn-session-AttendanceSession', checkIns.map(c => ({ sourceRecordId: c.assignedNumber, targetRecordId: c.session })));
rel('CheckIn-student-Student', checkIns.map(c => ({ sourceRecordId: c.assignedNumber, targetRecordId: c.student })));

set('AttendanceReport', [
  { reportCode: 'ATT-20260907-01', session: 'SESS-20260907-02', className: 'Consumer Behaviour 1B', classDate: '2026-09-07',
    presentCount: 6, rosterCount: 6, recipient: 'attendance@esei.es', sentAt: '2026-09-07T10:09:30.000Z' },
  { reportCode: 'ATT-20260904-01', session: 'SESS-20260907-02', className: 'Global Strategy 2A', classDate: '2026-09-04',
    presentCount: 5, rosterCount: 6, recipient: 'attendance@esei.es', sentAt: '2026-09-04T09:12:00.000Z' },
]);
rel('AttendanceReport-session-AttendanceSession', [
  { sourceRecordId: 'ATT-20260907-01', targetRecordId: 'SESS-20260907-02' },
  { sourceRecordId: 'ATT-20260904-01', targetRecordId: 'SESS-20260907-02' },
]);

doc.mode = 'initial-data';
plan.mode = 'initial-data';
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(doc, null, 2));
console.log('plan written', plan.entities.map(e => `${e.entity}:${e.records.length}`).join(' '));
