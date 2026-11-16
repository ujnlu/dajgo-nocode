import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j27/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const at = (h, m) => `2026-09-06T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
const score = vars => { const sorted = [...vars].sort((a, b) => a - b); if (vars.every(v => v === 3)) return 100; return sorted.slice(1, 5).reduce((product, value) => product * value, 1); };
const rounds = [
  [1, 62, [3, 2, 3, 1, 2, 3]], [2, 84, [3, 3, 3, 3, 2, 3]], [3, 27, [1, 1, 2, 1, 3, 1]], [4, 95, [3, 3, 3, 3, 3, 3]],
  [1, 41, [2, 1, 2, 3, 2, 1]], [2, 73, [3, 2, 3, 3, 1, 2]], [3, 18, [1, 1, 1, 2, 1, 3]], [4, 56, [2, 3, 2, 1, 3, 2]],
];
Object.assign(E('Round'), { identityField: 'code', stateField: null, expectedStates: [], mode: 'initial-data',
  records: rounds.map(([turn, funIndexPct, variables], i) => ({ code: `R-${String(10001 + i).padStart(5, '0')}`, turn, funIndexPct, variables: variables.join(' · '), score: score(variables), allThrees: variables.every(v => v === 3), playedAt: at(9 + Math.floor(i / 4), (i % 4) * 7 + 3) })) });
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.find(e => e.entity === 'Round').records.map(r => r.score).join(','));
