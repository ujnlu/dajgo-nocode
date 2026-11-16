import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j19/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const day = offset => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); };
const habits = [
  ['Drink 2L of water', 'Health', 4, 'Hydration keeps energy and focus steady through the day.'],
  ['Morning stretch', 'Fitness', 4, 'Ten minutes of mobility before the day starts.'],
  ['Read 20 pages', 'Mind', 5, 'A chapter a day compounds into fifty books a year.'],
  ['Meditate 10 minutes', 'Mind', 5, 'Lower stress, better sleep, clearer decisions.'],
  ['Walk 8,000 steps', 'Fitness', 6, 'Daily movement without needing a gym.'],
  ['No phone after 22:00', 'Health', 5, 'Screens off an hour before bed protects deep sleep.'],
  ['Tidy the desk', 'Home', 3, 'A clear desk at the end of the day means a clear start.'],
  ['Plan tomorrow', 'Work', 4, 'Three priorities written down before closing the laptop.'],
];
// Completion pattern per habit: which of the last 30 days were done (offsets). Most consistent first.
const pattern = [
  [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],     // water: 24
  [0,1,2,4,5,6,8,9,11,12,13,15,16,18,19,20,22,23,25],                    // stretch: 19
  [0,2,3,5,6,8,9,11,12,14,15,17,18,20,21,23],                            // read: 16
  [1,3,4,6,7,10,11,13,14,17,19,21,24],                                   // meditate: 13
  [0,2,5,7,9,12,14,16,19,22],                                            // walk: 10
  [1,4,8,12,15,19,23],                                                   // no phone: 7
  [3,9,16,22],                                                           // tidy: 4
  [6,13,20],                                                             // plan: 3
];
const completions = []; const alexHabitXp = {};
habits.forEach(([name, , xp], index) => {
  for (const offset of pattern[index]) completions.push({ habit: name, player: 'Alex', completedOn: day(offset), xp, result: 'Done' });
});
// A few skipped days, so the completion-rate donut has a second slice.
for (const [name, offset] of [['Walk 8,000 steps', 1], ['Meditate 10 minutes', 2], ['Read 20 pages', 4], ['No phone after 22:00', 6], ['Tidy the desk', 11]]) completions.push({ habit: name, player: 'Alex', completedOn: day(offset), xp: 0, result: 'Skipped' });
completions.sort((a, b) => a.completedOn < b.completedOn ? -1 : 1);
completions.forEach((row, index) => { row.code = `CHK-${String(index + 1).padStart(4, '0')}`; });
const samDone = [['Drink 2L of water', 0], ['Drink 2L of water', 3], ['Morning stretch', 1]];
for (const [name, offset] of samDone) completions.push({ code: `CHK-${String(completions.length + 1).padStart(4, '0')}`, habit: name, player: 'Sam', completedOn: day(offset), xp: 4, result: 'Done' });
const countFor = name => completions.filter(row => row.habit === name && row.result === 'Done').length;
const xpFor = player => completions.filter(row => row.player === player).reduce((sum, row) => sum + row.xp, 0);
const XP_PER_LEVEL = 150;
const levelOf = xp => 1 + Math.floor(xp / XP_PER_LEVEL);
const playerRow = (name, xp) => ({ name, xp, level: levelOf(xp), nextLevelXp: levelOf(xp) * XP_PER_LEVEL, progress: Math.round(((xp - (levelOf(xp) - 1) * XP_PER_LEVEL) / XP_PER_LEVEL) * 100) });
const alex = playerRow('Alex', xpFor('Alex')); const sam = playerRow('Sam', xpFor('Sam'));
Object.assign(E('Player'), { identityField: 'name', stateField: null, expectedStates: [], mode: 'initial-data', records: [alex, sam] });
Object.assign(E('Habit'), { identityField: 'name', stateField: 'status', expectedStates: ['Active', 'Paused'], mode: 'initial-data',
  records: habits.map(([name, category, xpReward, description], index) => ({ name, player: 'Alex', category, xpReward, completionCount: countFor(name), description, status: index === 7 ? 'Paused' : 'Active' })) });
Object.assign(E('Completion'), { identityField: 'code', stateField: null, expectedStates: [], mode: 'initial-data', records: completions });
const rewards = [
  [2, 'Deep Sleep Guide & System', 'A 7-night wind-down protocol: light, temperature, caffeine cut-off and a two-minute breathing routine that gets you to deep sleep faster.'],
  [3, 'Home / Gym Combined Workout Plan', 'Four weeks of 30-minute sessions you can do with dumbbells at home or the same moves at the gym, with progression each week.'],
  [4, 'One-Week Balanced Diet Plan', 'Seven days of balanced meals with a shopping list, portion guide and three swaps for busy days.'],
  [5, 'Time Management Playbook', 'Time-blocking, a weekly review template and the two-minute rule, adapted to a habit-first day.'],
  [6, 'Distraction Elimination Guide', 'Phone, notification and workspace setups that remove the ten most common interruptions.'],
  [7, 'Morning Routine Blueprint', 'A 45-minute morning stack: hydrate, move, plan, focus — with a shorter 15-minute version.'],
];
Object.assign(E('Reward'), { identityField: 'title', stateField: 'status', expectedStates: ['Locked', 'Unlocked'], mode: 'initial-data',
  records: rewards.map(([level, title, summary]) => ({ title, level, summary, status: level <= alex.level ? 'Unlocked' : 'Locked' })) });
const moods = [4,3,4,5,4,3,2,4,4,5,3,4,4,3,5,4,4,3,4,5,4,3,4,4,5,4,3,4,4,5];
const sleep = [7.5,6.8,7.2,8.1,7.0,6.2,5.9,7.4,7.6,8.0,6.5,7.1,7.3,6.7,8.2,7.5,7.4,6.4,7.2,8.0,7.6,6.6,7.1,7.4,8.1,7.5,6.5,7.3,7.2,7.9];
const notes = ['Good focus', 'Tired afternoon', 'Long walk', 'Slept early', 'Busy day', 'Late night', 'Headache', 'Calm', 'Productive', 'Great run'];
Object.assign(E('HealthEntry'), { identityField: 'code', stateField: null, expectedStates: [], mode: 'initial-data',
  records: moods.map((mood, index) => ({ code: `HLT-${String(30 - index).padStart(4, '0')}`, date: day(index), mood, sleepHours: sleep[index], note: notes[index % notes.length] })) });
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '), 'alex', JSON.stringify(alex));
