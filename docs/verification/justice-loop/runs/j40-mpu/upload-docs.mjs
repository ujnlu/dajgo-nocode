import crypto from 'node:crypto';
const U = 'http://127.0.0.1:4317';
const sign = async (id, pass) => {
  const r = await fetch(`${U}/api/trpc/manusDomain.evalSignIn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { identifier: id, passcode: pass } }) });
  const j = await r.json(); return j.result.data.json.session;
};
const T = await sign('eval.role1@example.test', 'EvalOnly!2026');
const H = { 'content-type': 'application/json', authorization: `Bearer ${T}` };
const list = async entity => {
  const r = await fetch(`${U}/api/trpc/manusDomain.list?input=${encodeURIComponent(JSON.stringify({ json: { entity } }))}`, { headers: H });
  const j = await r.json(); return j.result.data.json;
};
// A small, real, valid PDF (one page, one line of text).
function pdf(lines) {
  const body = lines.map((line, i) => `BT /F1 11 Tf 56 ${740 - i * 18} Td (${line.replace(/[()\\]/gu, ' ')}) Tj ET`).join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const docs = await list('Document');
const customers = await list('Customer');
const nameOf = id => customers.find(c => c.id === id)?.name ?? 'Unbekannt';
let done = 0, failed = [];
for (const d of docs) {
  // re-upload: the stored name is what the library cell prints
  void 0;
  const bytes = pdf([
    `MPU OS — ${String(d.title ?? '')}`,
    `Dokumentart: ${String(d.docType ?? '')}   Version: ${String(d.docVersion ?? 1)}`,
    `Kunde: ${nameOf(d.customer)}`,
    `Sensitivitaet: ${String(d.sensitivity ?? '')}   Status: ${String(d.status ?? '')}`,
    `Hochgeladen am: ${String(d.uploadedOn ?? '')}`,
    '',
    'Dieses Dokument ist Demo-Inhalt fuer die Abnahme. Es enthaelt keine',
    'echten personenbezogenen Daten.',
  ]);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  // Short, because the file library's cell is the one string in a row with no bound the
  // renderer sets, and a long one pushes a 320px viewport sideways (measured: 360/320).
  const short = { Vollmacht: 'vollmacht', 'Führerscheinakte': 'akte', Gutachten: 'gutachten', Abstinenznachweis: 'abstinenz', Rechnung: 'rechnung', Einwilligung: 'einwilligung', Sonstiges: 'nachweis' };
  const name = `${short[String(d.docType ?? '')] ?? 'dokument'}-v${String(d.docVersion ?? 1)}.pdf`;
  const url = `data:application/pdf;name=${encodeURIComponent(name)};sha256=${digest};base64,${bytes.toString('base64')}`;
  const r = await fetch(`${U}/api/trpc/manusDomain.update`, { method: 'POST', headers: H, body: JSON.stringify({ json: { entity: 'Document', id: d.id, expectedVersion: d.version, data: { file: url } } }) });
  const j = await r.json();
  if (j.error) failed.push([d.title, JSON.stringify(j.error.json.message).slice(0, 140)]); else done += 1;
}
console.log('uploaded', done, 'failed', failed.length); failed.slice(0, 3).forEach(f => console.log(' ', f[0], f[1]));
