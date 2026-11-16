import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('record PDF registers fontkit and requests subset embedding (dependency contract)', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const calls = [];
  const document = {
    registerFontkit(value) { calls.push(['fontkit', value]); },
    async embedFont(bytes, options) {
      calls.push(['font', [...bytes], options]);
      return { widthOfTextAtSize: value => value.length * 6 };
    },
    addPage() {
      return { getSize: () => ({ width: 595, height: 842 }), drawText: () => {} };
    },
    async save() { return new TextEncoder().encode('%PDF-1.7\nrecord'); },
  };
  await recordPdf({
    title: '合同', fields: [['金额', '¥1,980']], fontBytes: new Uint8Array([1, 2, 3]),
  }, {
    pdfLib: { PDFDocument: { create: async () => document }, rgb: () => ({}) },
    fontkit: { name: 'fontkit' },
  });
  assert.deepEqual(calls[0], ['fontkit', { name: 'fontkit' }]);
  assert.deepEqual(calls[1], ['font', [1, 2, 3], { subset: true }]);
});

// Drawing sinks exercise production layout, not PDF serialization or font rendering.
function drawingSink(measure = (text, size) => [...text].length * size * 0.5) {
  const pages = [];
  const document = {
    registerFontkit() {},
    async embedFont() { return { widthOfTextAtSize: measure }; },
    async embedPng(bytes) { return bytes; },
    addPage([width, height]) {
      const page = { width, height, rows: [], images: [],
        getSize: () => ({ width, height }),
        drawText(text, options) { this.rows.push({ text, ...options }); },
        drawImage(image, options) { this.images.push({ image, ...options }); },
        drawRectangle() {},
      };
      pages.push(page);
      return page;
    },
    async save() { return new Uint8Array(); },
  };
  return { pages, measure, dependencies: {
    pdfLib: { PDFDocument: { create: async () => document }, StandardFonts: { Helvetica: 'Helvetica' }, rgb: () => ({}) },
    fontkit: {},
  } };
}

function assertReadableRows(sink) {
  for (const page of sink.pages) {
    assert.ok(page.rows.length > 0, 'no empty overflow pages');
    for (const [i, row] of page.rows.entries()) {
      assert.ok(row.y >= 54 && row.y + row.size <= page.height - 54, 'inside vertical margins');
      assert.ok(row.x >= 54 && row.x + sink.measure(row.text, row.size) <= page.width - 54 + 0.001, 'inside horizontal margins');
      assert.doesNotMatch(row.text, /[\r\n]/u, 'one measured row per draw');
      if (i > 0) assert.ok(page.rows[i - 1].y - row.y >= row.size + 3, 'rows do not overlap');
    }
  }
}

test('a compact specimen label fits all identity fields with a readable barcode', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  const fields = [['Name','Ahmad Ali'],['Born','2000-01-01'],['Collected','2026-09-03'],['PMP','PMP202609030001'],['Slide','S-01']];
  await recordPdf({title:'Tube',fields,pageMm:[65,35],barcode:'PMP202609030001'},sink.dependencies);
  assert.equal(sink.pages.length,1);
  const rows=sink.pages[0].rows;
  for (const [key,value] of fields) assert.ok(rows.some(row=>row.text===`${key}: ${value}`));
  assert.ok(rows.every(row=>row.size>=6 && row.y>=0));
});

test('embedded Arabic fonts shape dates and identifiers in separate left-to-right runs', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  await recordPdf({title:'Label',fields:[['الميلاد','2002-09-03'],['المريض','أحمد علي']],pageMm:[70,50],fontBytes:new Uint8Array([1])},sink.dependencies);
  const rows=sink.pages[0].rows;
  assert.ok(rows.some(row=>row.text==='2002-09-03'),'a date must not be encoded as part of an RTL shaping run');
  assert.ok(rows.some(row=>row.text.includes('أحمد علي')),'Arabic words retain connected shaping');
});

test('short record remains a single page with fields in input order', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  await recordPdf({ title: 'Record', fields: [['Name', 'Ada'], ['Total', '12']] }, sink.dependencies);
  assert.equal(sink.pages.length, 1);
  assert.deepEqual(sink.pages[0].rows.filter(row => row.text).map(row => row.text), ['Record', 'Name: Ada', 'Total: 12']);
  assertReadableRows(sink);
});

test('all fields paginate in order without silently truncating long records', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  const fields = Array.from({ length: 100 }, (_, i) => [`Field ${i + 1}`, `Value ${i + 1}`]);
  await recordPdf({ title: 'Long record', fields }, sink.dependencies);
  assert.deepEqual(sink.pages.flatMap(page => page.rows).filter(row => row.text.startsWith('Field ')).map(row => row.text), fields.map(([label, value]) => `${label}: ${value}`));
  assert.ok(sink.pages.length > 1);
  assertReadableRows(sink);
});

test('wrapped fields consume their full height, including page-spanning paragraphs', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  const value = 'Every sentence must remain readable. '.repeat(200);
  await recordPdf({ title: 'Long notes', fields: [['Notes', value], ['Following', 'END OF RECORD']] }, sink.dependencies);
  const rows = sink.pages.flatMap(page => page.rows).filter(row => row.text);
  assert.equal(rows.slice(1, -1).map(row => row.text).join('').replace(/\s/gu, ''), `Notes: ${value}`.replace(/\s/gu, ''));
  assert.equal(rows.at(-1).text, 'Following: END OF RECORD');
  assert.ok(sink.pages.length > 1);
  assertReadableRows(sink);
});

test('explicit blank lines and long unbroken values wrap without losing characters', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink();
  const token = 'Ab09'.repeat(300);
  await recordPdf({ title: 'Record', fields: [['Code', `first\r\n\r\n${token}\nlast`], ['End', 'ok']] }, sink.dependencies);
  const rows = sink.pages.flatMap(page => page.rows);
  assert.equal(rows.map(row => row.text).join(''), `RecordCode: first${token}lastEnd: ok`);
  const first = rows.findIndex(row => row.text === 'Code: first');
  assert.ok(rows[first].y - rows[first + 1].y >= 32, 'explicit blank line occupies a full line');
  assertReadableRows(sink);
});

test('supplied Unicode font uses measured wrapping without splitting grapheme clusters', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const sink = drawingSink((text, size) => [...segmenter.segment(text)].length * size);
  const value = '中文e\u0301👩🏽‍💻'.repeat(200);
  await recordPdf({ title: '记录', fields: [['备注', value]], fontBytes: new Uint8Array([1]) }, sink.dependencies);
  const rows = sink.pages.flatMap(page => page.rows).slice(1);
  assert.equal(rows.map(row => row.text).join(''), `备注: ${value}`);
  for (const row of rows) {
    assert.doesNotMatch(row.text, /^(?:\p{Mark}|\u200d|🏽)/u);
    assert.ok(!row.text.endsWith('\u200d'));
  }
  assertReadableRows(sink);
});

test('measurement uses the same control-character cleanup as pdf-lib drawing', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink((text, size) => {
    assert.doesNotMatch(text, /[\u0008\u000b\u0085]/u, 'font measurement must not receive unsupported controls');
    return text.length * size * 0.5;
  });
  await recordPdf({ title: 'Imported text', fields: [['Value', 'first\u0085second\b\v']] }, sink.dependencies);
  assert.equal(sink.pages[0].rows.at(-1).text, 'Value: first    second');
});

test('standard-font wrapping uses drawn advances, not kerning that drawText does not apply', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const sink = drawingSink((text, size) => text.length * size * (text.length > 1 ? 0.3 : 0.5));
  await recordPdf({ title: 'Record', fields: [['Pairs', 'AV'.repeat(200)]] }, sink.dependencies);
  for (const page of sink.pages) for (const row of page.rows) {
    assert.ok(row.x + row.text.length * row.size * 0.5 <= page.width - 54 + 0.001, 'actual unkerned glyph advances stay inside margins');
  }
});

test('Unicode canvas fallback uses bounded pages and measured lines without squeezing text', async t => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const snapshots = [];
  const context = { font: '', rows: [], fillRect() { this.rows = []; },
    measureText(text) { return { width: [...text].length * Number(this.font.match(/([\d.]+)px/u)[1]) * 0.5 }; },
    fillText(...args) { this.rows.push({ args, font: this.font }); },
    scale() {}, setTransform() {},
  };
  const canvas = { width: 0, height: 0, getContext: () => context,
    toDataURL() {
      snapshots.push({ width: this.width, height: this.height, rows: context.rows.map(row => ({ ...row })) });
      return 'data:image/png;base64,AA==';
    },
  };
  t.mock.method(globalThis, 'fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(1) }));
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const sink = drawingSink();
  const fields = Array.from({ length: 100 }, (_, i) => [`字段${i + 1}`, '中文内容'.repeat(30)]);
  await recordPdf({ title: '记录', fields }, sink.dependencies);
  assert.ok(sink.pages.length > 1);
  assert.equal(snapshots.length, sink.pages.length);
  assert.equal(snapshots.flatMap(page => page.rows.map(row => row.args[0])).join('').replace(/\s/gu, ''), `记录${fields.map(([k,v]) => `${k}: ${v}`).join('')}`.replace(/\s/gu, ''));
  for (const snapshot of snapshots) {
    assert.equal(snapshot.width, 1240);
    assert.ok(Math.abs(snapshot.height / snapshot.width - 841.89 / 595.28) < 0.001);
    const scale = snapshot.width / 595.28;
    for (const [i, row] of snapshot.rows.entries()) {
      assert.equal(row.args.length, 3, 'no fillText maxWidth squeezing');
      const [text, x, y] = row.args;
      const fontSize = Number(row.font.match(/([\d.]+)px/u)[1]);
      assert.ok(x + [...text].length * fontSize * 0.5 <= snapshot.width - 54 * scale + 0.001);
      assert.ok(y >= 54 * scale && y <= snapshot.height - 54 * scale);
      if (i) assert.ok(y - snapshot.rows[i - 1].args[2] >= fontSize + 3 * scale);
    }
  }
});

test('detail controls compile PDF downloads only behind the document capability', async () => {
  const dialog = await readFile(new URL('../template-fragment/structures/record-detail-dialog.tsx', import.meta.url), 'utf8');
  const detail = await readFile(new URL('../template-fragment/structures/entity-detail-view.tsx', import.meta.url), 'utf8');
  const render = await readFile(new URL('../scripts/render-app.mjs', import.meta.url), 'utf8');
  for (const source of [dialog, detail]) {
    assert.match(source, /document\.pdf/u);
    assert.match(source, /downloadRecordPdf/u);
  }
  assert.match(render, /record-pdf\.ts/u);
});

test('long PDF content wraps and continues onto later pages without losing the last record', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const pages = [];
  const document = {
    async embedFont() { return { widthOfTextAtSize: (text, size) => text.length * size / 2 }; },
    addPage() {
      const lines = [];
      pages.push(lines);
      return { getSize: () => ({ width: 595, height: 842 }), drawText: (text, options) => lines.push({ text, ...options }) };
    },
    async save() { return new TextEncoder().encode('%PDF-1.7'); },
  };
  const fields = Array.from({ length: 80 }, (_, i) => [`Day ${i+1}`, `Exercise ${i+1} ${'long note '.repeat(15)}`]);
  fields.push(['Last day', 'END_OF_COMPLETE_PLAN']);
  await recordPdf({ title: 'Complete plan', fields }, {
    pdfLib: { PDFDocument: { create: async () => document }, StandardFonts: { Helvetica: 'Helvetica' }, rgb: () => ({}) },
  });
  assert.ok(pages.length > 1);
  assert.match(pages.flat().map(line => line.text).join('\n'), /END_OF_COMPLETE_PLAN/u);
  for (const line of pages.flat()) {
    assert.ok(line.y >= 54 && line.y <= 788);
    assert.ok(line.text.length * line.size / 2 <= 487);
  }
});

test('a short physical sample label fits one page above its barcode', async () => {
  const { recordPdf } = await import('../template-fragment/structures/record-pdf.ts');
  const pages = [];
  const document = {
    async embedFont() { return { widthOfTextAtSize: (text, size) => text.length * size / 2 }; },
    addPage(dimensions) {
      const page = { dimensions, lines: [], bars: [] };
      pages.push(page);
      return { drawText: (text, options) => page.lines.push({ text, ...options }), drawRectangle: options => page.bars.push(options) };
    },
    async save() { return new TextEncoder().encode('%PDF-1.7'); },
  };
  await recordPdf({ title: 'Sample document', fields: [['Patient', 'Test patient'], ['PMP', 'PMP202609030001']], pageMm: [70, 50], barcode: 'PMP202609030001' }, {
    pdfLib: { PDFDocument: { create: async () => document }, StandardFonts: { Helvetica: 'Helvetica' }, rgb: () => ({}) },
  });
  assert.equal(pages.length, 1);
  assert.ok(pages[0].bars.length > 0);
  const barTop = Math.max(...pages[0].bars.map(bar => bar.y + bar.height));
  for (const line of pages[0].lines.filter(line => line.text !== 'PMP202609030001')) assert.ok(line.y > barTop);
  assert.ok(pages[0].lines.some(line => line.text === 'PMP: PMP202609030001'));
});
