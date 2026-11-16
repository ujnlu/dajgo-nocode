import { readFileSync } from 'node:fs';
const s = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const avg = ids => ids.reduce((a, id) => a + s[id].score, 0) / ids.length;
const D1 = avg(['D1.1','D1.2','D1.3','D1.4','D1.5','D1.6']), D2 = avg(['D2.1','D2.2']), D3 = s['D3.1'].score, D4 = avg(['D4.1','D4.2']), D5 = s['D5.1'].score, D6 = avg(['D6.1','D6.2','D6.3']);
const w8 = { 'D8.1': .15, 'D8.2': .2, 'D8.3': .15, 'D8.4.1': .05, 'D8.4.2': .05, 'D8.4.3': .05, 'D8.4.4': .05, 'D8.5': .15, 'D8.6': .1, 'D8.7': .05 };
const D8 = Object.entries(w8).reduce((a, [id, w]) => a + w * s[id].score, 0);
const quality = 0.2 * D2 + 0.15 * D3 + 0.18 * D4 + 0.12 * D5 + 0.2 * D6 + 0.15 * D8;
const final = D1 * quality * s.D0.score; const r = v => Math.round(v * 1000) / 1000;
console.log(JSON.stringify({ dims: { D1: r(D1), D2: r(D2), D3: r(D3), D4: r(D4), D5: r(D5), D6: r(D6), D8: r(D8) }, quality: r(quality), d0: s.D0.score, final: r(final), tenPoint: r(final * 10) }));
