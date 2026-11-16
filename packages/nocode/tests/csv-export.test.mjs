// The list export, tested by running it rather than by reading it.
//
// Every other assertion about the shared fragment is a regular expression over source text,
// because the fragment is `.tsx` that only compiles inside a generated app. `csv-export.ts`
// was written to be the exception: no `@/` imports, no DOM in the pure half, so Node's own
// type stripping loads it directly and the escaping rules are checked against real strings.
// That matters more here than elsewhere -- a quoting bug in a CSV writer produces a file
// that opens, looks plausible, and has the wrong number of columns on one row in fifty.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildCsv, csvCell, csvDelimiter, csvFilename,
} from '../template-fragment/structures/csv-export.ts';

test('the delimiter is the one the reader\'s Excel will actually split on', () => {
  // Excel does not sniff the file; it uses the system list separator, which is `;` in every
  // locale whose decimal mark is a comma. Getting this wrong does not fail loudly -- the
  // file opens with every row in column A.
  assert.equal(csvDelimiter('tr-TR'), ';');
  assert.equal(csvDelimiter('de-DE'), ';');
  assert.equal(csvDelimiter('zh-CN'), ',');
  assert.equal(csvDelimiter('en-US'), ',');
  // Regional variants resolve like their base language rather than falling through.
  assert.equal(csvDelimiter('en-GB'), ',');
  // An absent or unusable tag is a comma, not a crash: the export still produces a file.
  assert.equal(csvDelimiter(''), ',');
  assert.equal(csvDelimiter('not-a-locale-!!'), ',');
});

test('a cell is quoted when it has to be and left alone when it does not', () => {
  assert.equal(csvCell('BTA-310', ','), 'BTA-310');
  assert.equal(csvCell(58990, ','), '58990', 'a number must not arrive in Excel as text');
  assert.equal(csvCell(null, ','), '');
  assert.equal(csvCell(undefined, ','), '');

  // Quoted for the delimiter in use, and *only* that one: a comma is ordinary text in a
  // semicolon file, and quoting it anyway would be valid but would make the common case
  // unreadable in a plain editor.
  assert.equal(csvCell('a,b', ','), '"a,b"');
  assert.equal(csvCell('a,b', ';'), 'a,b');
  assert.equal(csvCell('a;b', ';'), '"a;b"');

  // RFC 4180: an inner quote is doubled, inside a quoted field.
  assert.equal(csvCell('çift "tırnak"', ','), '"çift ""tırnak"""');
  // A line break inside a value is the one that silently shifts every later column when it
  // is not quoted -- a `longText` note is where this arrives from.
  assert.equal(csvCell('satır\nsonu', ','), '"satır\nsonu"');
  assert.equal(csvCell('a\r\nb', ','), '"a\r\nb"');
});

test('the file Excel receives is UTF-8 it can tell is UTF-8', () => {
  const csv = buildCsv(['Satış No', 'Not'], [['BTA-310', 'a,b']], ';');
  // Without the mark Excel decodes the bytes as the system code page, and a Turkish or
  // Chinese export opens as mojibake -- which reads as a corrupt download rather than as a
  // missing byte-order mark, so it is reported as "the export is broken".
  assert.equal(csv.charCodeAt(0), 0xFEFF, 'the byte-order mark is what makes it UTF-8 to Excel');
  assert.match(csv, /\r\n/u, 'CRLF is what RFC 4180 specifies');
  assert.equal(csv.slice(1).split('\r\n')[0], 'Satış No;Not');
  assert.equal(csv.slice(1).split('\r\n')[1], 'BTA-310;a,b');
  assert.ok(csv.endsWith('\r\n'));
});

test('every row has the same number of columns, whatever the values hold', () => {
  const delimiter = ',';
  const header = ['id', 'note', 'amount'];
  const rows = [
    ['BTA-310', 'plain', 1200],
    ['BTA-311', 'a,b', 2830],
    ['BTA-312', 'quote "x"', null],
    ['BTA-313', 'line\nbreak', undefined],
  ];
  const csv = buildCsv(header, rows, delimiter);
  // Parsed back with a real reader rather than by splitting on the delimiter, which is the
  // mistake the quoting exists to defeat.
  const parsed = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const body = csv.slice(1);
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\r' && body[i + 1] === '\n') { row.push(cell); parsed.push(row); row = []; cell = ''; i += 1; }
    else cell += ch;
  }
  assert.deepEqual(parsed[0], header);
  assert.equal(parsed.length, rows.length + 1);
  for (const [index, parsedRow] of parsed.entries()) {
    assert.equal(parsedRow.length, header.length, `row ${index} lost or gained a column`);
  }
  assert.deepEqual(parsed[2], ['BTA-311', 'a,b', '2830']);
  assert.deepEqual(parsed[3], ['BTA-312', 'quote "x"', '']);
  assert.deepEqual(parsed[4], ['BTA-313', 'line\nbreak', '']);
});

test('the file is named after the page, in the page\'s own script', () => {
  assert.equal(csvFilename('Satışlar', '2026-08-28'), 'Satışlar-2026-08-28.csv');
  assert.equal(csvFilename('销售', '2026-08-28'), '销售-2026-08-28.csv');
  // The characters a filesystem refuses, and only those: a title is the name the reader
  // knows the page by, so transliterating it would hand them a file they cannot recognise.
  assert.equal(csvFilename('a/b:c*?"<>|', '2026-08-28'), 'abc-2026-08-28.csv');
  assert.equal(csvFilename('Ödeme Planları', '2026-08-28'), 'Ödeme-Planları-2026-08-28.csv');
  assert.equal(csvFilename('', '2026-08-28'), 'export-2026-08-28.csv');
});
