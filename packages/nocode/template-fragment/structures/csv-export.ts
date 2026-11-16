// The list's export, as the one format that needs no dependency and opens on a
// double-click.
//
// `.xlsx` would mean adding a spreadsheet writer to every app this renderer generates, for
// a file the reader opens in a spreadsheet anyway; CSV with a byte-order mark is what Excel
// treats as a native, UTF-8 spreadsheet. The BOM is not decoration -- without it Excel
// reads the bytes as the system code page, and a Turkish or Chinese product exports a file
// full of mojibake that looks like a corrupt download rather than a missing marker.
//
// Everything here except `downloadCsv` is pure and takes its inputs as arguments -- no
// `@/contract`, no DOM -- so the escaping and the delimiter are unit-tested against real
// values rather than asserted as source text.

// Which delimiter Excel will actually split on.
//
// This is the half of "CSV opens in Excel" that is usually missed, and it is exactly the
// half that a Turkish product needs. Excel does not read the file to find the separator; it
// uses the *system list separator*, which is `;` in every locale whose decimal mark is a
// comma. Hand `1,20;Ankara` to a tr-TR Excel and it lays out two columns; hand it
// `1.20,Ankara` and it puts the whole line in column A -- the export "works" and the
// spreadsheet is one column of text, which is the failure a reader reports as "导出打不开".
//
// The decimal mark is the tell, and `Intl` already knows it, so the rule is derived rather
// than kept as a list of locales somebody has to maintain. Measured: tr-TR and de-DE format
// 1.1 as `1,1` and take `;`; zh-CN and en-US format `1.1` and take `,`.
//
// The alternative in wide use is a leading `sep=,` line. Excel honours it and every other
// tool -- Sheets, Numbers, pandas, `csv.reader` -- shows it as a junk first row, so it fixes
// one reader by breaking the rest. Deriving the delimiter keeps the file a valid CSV that
// every one of them sniffs correctly.
export function csvDelimiter(locale: string): string {
  try {
    return new Intl.NumberFormat(locale || undefined).format(1.1).includes(',') ? ';' : ',';
  } catch {
    return ',';
  }
}

// RFC 4180 quoting: a field is quoted when it holds the delimiter, a quote or a line break,
// and an inner quote is doubled. Quoting unconditionally would also be valid and would make
// every numeric column arrive in Excel as text.
export function csvCell(value: unknown, delimiter: string): string {
  const text = value === null || value === undefined ? '' : String(value);
  if (!text.includes(delimiter) && !/["\n\r]/u.test(text)) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildCsv(
  header: readonly string[],
  rows: readonly (readonly unknown[])[],
  delimiter: string,
): string {
  const line = (cells: readonly unknown[]) => cells.map(cell => csvCell(cell, delimiter)).join(delimiter);
  // CRLF, which is what RFC 4180 specifies and what Excel is least surprised by. The BOM
  // rides the string rather than the Blob so a caller writing this to disk gets the same
  // bytes as one downloading it.
  return `﻿${[line(header), ...rows.map(line)].join('\r\n')}\r\n`;
}

// A file name a person can find again: the View's own title, the characters a filesystem
// refuses removed, and the date it was taken. Not transliterated -- `Satışlar` and `销售`
// are the names the reader knows these pages by, and every current OS stores them.
export function csvFilename(title: string, stamp: string): string {
  const base = String(title ?? '').replace(/[\\/:*?"<>|]/gu, '').trim().replace(/\s+/gu, '-');
  return `${base || 'export'}-${stamp}.csv`;
}

export function downloadCsv(filename: string, csv: string): void {
  // `text/csv` rather than `application/octet-stream`: the former is what makes a browser
  // hand the file to the spreadsheet the OS has registered for it.
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoked on the next tick rather than immediately: revoking inside the same task can
  // race the download the click just started, and a leaked object URL lives until the tab
  // closes anyway.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
