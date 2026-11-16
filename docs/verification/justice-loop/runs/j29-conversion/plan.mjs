import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j29/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, stateField, expectedStates, records) => Object.assign(E(n), { identityField, stateField, expectedStates, mode: 'initial-data', records });
const at = (dayOffset, h, m) => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() - dayOffset); return `${d.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`; };
const day = off => at(off, 0, 0).slice(0, 10);
set('Variant', 'name', null, [], [
  { name: 'Enrollment (default)', slug: 'enrollment', headline: 'Final Expense Benefit Enrollment', subheadline: 'Check if you qualify for up to $25,000 in coverage. No medical exam. Rates locked for life.', ctaText: 'Check My Eligibility', layout: 'two-step', isDefault: true },
  { name: 'Gap coverage', slug: 'gap', headline: 'Cover the Gap Medicare Leaves Behind', subheadline: 'Most families face $9,000+ in final expenses Medicare will not pay. See what you qualify for.', ctaText: 'Check My Eligibility', layout: 'two-step', isDefault: false },
  { name: 'Plain form', slug: 'plain', headline: 'See Your Benefit Amount in 60 Seconds', subheadline: 'One short form. No phone tree, no medical exam.', ctaText: 'Check My Eligibility', layout: 'single-page', isDefault: false },
  { name: 'Typeform', slug: 'typeform', headline: 'A Few Questions and You Are Done', subheadline: 'One question at a time — takes about a minute.', ctaText: 'Check My Eligibility', layout: 'typeform', isDefault: false },
]);
// 50 州 + DC，不含 NY（请求原文）
const STATES = [['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['DC','District of Columbia'],['FL','Florida'],['GA','Georgia'],['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],['IN','Indiana'],['IA','Iowa'],['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],['ME','Maine'],['MD','Maryland'],['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],['MS','Mississippi'],['MO','Missouri'],['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],['NH','New Hampshire'],['NJ','New Jersey'],['NM','New Mexico'],['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],['OK','Oklahoma'],['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],['WY','Wyoming']];
set('StateContent', 'name', null, [], STATES.map(([code, name], i) => ({ name, code, headlineSuffix: `in ${name}`, phone: `(8${String(10 + (i % 80)).padStart(2, '0')}) 555-${String(1000 + i).slice(0, 4)}`, note: `${name} residents can enroll between ages 45 and 85 with no medical exam.` })));
const SOURCES = [['facebook', 'fe-q3-broad', 'AS-broad-45plus'], ['facebook', 'fe-q3-lookalike', 'AS-lookalike-1pct'], ['google', 'fe-search-brand', 'AG-brand-exact'], ['google', 'fe-search-generic', 'AG-generic-phrase'], ['bing', 'fe-bing-retarget', 'AS-retarget-30d']];
const NAMES = ['James Carter','Mary Whitfield','Robert Alvarez','Patricia Nguyen','John Okafor','Linda Petrov','Michael Brennan','Barbara Castillo','William Foster','Elizabeth Marsh','David Kowalski','Jennifer Boyd','Richard Nakamura','Susan Delgado','Joseph Whitaker','Karen Sutton','Thomas Ellison','Nancy Braithwaite','Charles Mwangi','Betty Sandoval'];
const RELATIONS = ['Spouse', 'Child', 'Parent', 'Sibling', 'Other'];
const VARIANT_NAMES = ['Enrollment (default)', 'Gap coverage', 'Plain form', 'Typeform'];
const leads = NAMES.map((fullName, i) => {
  const [utmSource, utmCampaign, adSet] = SOURCES[i % SOURCES.length];
  const state = STATES[(i * 7) % STATES.length];
  const variant = VARIANT_NAMES[i % VARIANT_NAMES.length];
  const status = i % 7 === 0 ? 'Callback booked' : i % 5 === 0 ? 'Contacted' : i % 11 === 0 ? 'Lost' : 'New';
  return { fullName, zip: String(10000 + i * 731).slice(0, 5), dob: `19${45 + (i % 30)}-0${(i % 9) + 1}-1${i % 10}`, phone: `(${200 + i}) 555-0${String(100 + i).slice(0, 3)}`,
    beneficiaryName: NAMES[(i + 5) % NAMES.length].split(' ')[0] + ' ' + fullName.split(' ')[1], beneficiaryRelation: RELATIONS[i % RELATIONS.length],
    safetyKeyword: ['bluebird', 'harbor', 'maple', 'granite', 'compass'][i % 5], variant, stateCode: state[0], utmSource, utmCampaign, adSet,
    submittedOn: at(20 - i, 9 + (i % 9), (i * 7) % 60), callbackAt: status === 'Callback booked' ? at(18 - i, 14, 0) : null, status };
});
set('Lead', 'fullName', 'status', ['New', 'Callback booked', 'Contacted', 'Lost'], leads);
// 漏斗：每个变体一条递减的步骤链，制造真实的流失率
const STEP_ORDER = [['landing_view', 1], ['step_name', 2], ['step_zip', 3], ['step_dob', 4], ['step_beneficiary', 5], ['step_keyword', 6], ['submitted', 7], ['thankyou_view', 8], ['cta_call', 9], ['cta_sms', 10], ['cta_callback', 11]];
// 每个变体一批会话；第 k 步只有前 counts[k] 个会话到达 —— 这样 distinct session 逐步递减，
// 漏斗页算出的相邻步骤比率就是真实的流失率，而不是常数。
const FUNNEL_BY_VARIANT = { 'Enrollment (default)': [40, 31, 26, 21, 17, 15, 13, 12, 4, 2, 2], 'Gap coverage': [32, 23, 19, 15, 12, 10, 9, 8, 3, 2, 1], 'Plain form': [24, 21, 18, 15, 13, 11, 10, 10, 3, 2, 1], Typeform: [30, 25, 22, 18, 15, 12, 10, 10, 3, 2, 1] };
const events = []; let n = 0;
for (const [variant, counts] of Object.entries(FUNNEL_BY_VARIANT)) {
  STEP_ORDER.forEach(([step, order], stepIndex) => {
    for (let session = 0; session < counts[stepIndex]; session++) {
      const [utmSource, utmCampaign, adSet] = SOURCES[(session + stepIndex) % SOURCES.length];
      const state = STATES[(session * 3 + stepIndex) % STATES.length];
      events.push({ code: `EV-${String(100001 + n).slice(1)}`, step, stepOrder: order, variant, stateCode: state[0], utmSource, utmCampaign, adSet,
        sessionId: `s-${variant.slice(0, 3).toLowerCase()}-${String(1000 + session)}`, occurredOn: at(15 - (session % 15), 8 + (session % 12), (n * 7) % 60) });
      n++;
    }
  });
}
set('FunnelEvent', 'code', null, [], events);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
