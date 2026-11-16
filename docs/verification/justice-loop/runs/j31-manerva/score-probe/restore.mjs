import { signIn, q, m } from './trpc.mjs';
const pm = (await signIn('eval.role4@example.test')).token;
const get = async (e, id) => (await q('get', { entity: e, id }, pm)).data;
const s2 = await get('Sprint', 'initial-sprint-2');
console.log('sprint-2 before restore:', { confirmedBy: s2?.confirmedBy, status: s2?.status, actualQty: s2?.actualQty, version: s2?.version });
if (s2?.confirmedBy) { const r = await m('update', { entity: 'Sprint', id: 'initial-sprint-2', data: { confirmedBy: '' }, expectedVersion: s2.version }, pm); console.log('restore sprint-2 confirmedBy:', r.error ?? r.data?.confirmedBy); }
const s4 = await get('Sprint', 'initial-sprint-4'); console.log('sprint-4:', { confirmedBy: s4?.confirmedBy, actualQty: s4?.actualQty, status: s4?.status });
const c4 = await get('FeedCard', 'initial-feedcard-4'); console.log('feedcard-4 readState:', c4?.readState);
