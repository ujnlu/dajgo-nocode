import { barcode39 } from './barcode39.ts';

export type RecordPdfInput = {
  title: string;
  fields: readonly (readonly [string, string])[];
  filename?: string;
  fontBytes?: Uint8Array;
  pageMm?: readonly [number, number];
  barcode?: string;
  archiveProfileBytes?: Uint8Array;
  rasterize?: boolean;
};

type PdfDependencies = { pdfLib?: any; fontkit?: any };

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
type PageLayout = {
  width: number;
  height: number;
  margin: number;
  top: number;
  bottom: number;
  titleSize: number;
  bodySize: number;
  customPage: boolean;
  compact: boolean;
};
type PdfRow = { text: string; size: number; y: number };
type MeasureText = (text: string, size: number) => number;

function printableLines(input: RecordPdfInput): string[] {
  return [input.title, ...input.fields.map(([label, value]) => `${label}: ${value}`)];
}

function needsUnicode(lines: readonly string[]): boolean {
  return lines.some(line => /[^\u0000-\u00ff]/u.test(line));
}

// Fontkit shapes a single script run. Passing an Arabic label and an ISO date
// together reverses the date's digits in embedded-font PDFs. Keep Latin/numeric
// runs separate while retaining connected Arabic shaping within each run.
function embeddedTextRuns(text: string): string[] {
  if (!/\p{Script=Arabic}/u.test(text)) return [text];
  const strong = (char: string): 'rtl' | 'ltr' | null =>
    /\p{L}/u.test(char) && /\p{Script=Arabic}/u.test(char) ? 'rtl' : /[\p{L}\p{N}]/u.test(char) ? 'ltr' : null;
  const base = [...text].map(strong).find(Boolean) ?? 'ltr';
  const runs: { direction: 'rtl' | 'ltr'; text: string }[] = [];
  for (const char of text) {
    const previous = runs.at(-1);
    const direction = strong(char) ?? previous?.direction ?? base;
    if (previous?.direction === direction) previous.text += char;
    else runs.push({ direction, text: char });
  }
  return (base === 'rtl' ? runs.reverse() : runs).map(run => run.text);
}

function* wrappedLines(text: string, size: number, measure: MeasureText, segmenter: Intl.Segmenter, contentWidth: number) {
  // Match pdf-lib's drawing cleanup before measuring with its font encoder.
  const printable = text.replace(/\t|\u0085|\u2028|\u2029/gu, '    ').replace(/[\b\v]/gu, '');
  for (const paragraph of printable.split(/\r\n?|\n/u)) {
    let line = '';
    for (const token of paragraph.match(/\s+|\S+/gu) ?? []) {
      if (measure(line + token, size) <= contentWidth) {
        line += token;
        continue;
      }
      if (line) {
        yield line;
        line = '';
      }
      if (measure(token, size) <= contentWidth) {
        line = token;
        continue;
      }
      // Long URLs, CJK text and identifiers still wrap; never split a grapheme.
      for (const { segment } of segmenter.segment(token)) {
        if (measure(line + segment, size) > contentWidth) {
          if (line) yield line;
          if (measure(segment, size) > contentWidth) throw new Error('PDF_TEXT_TOO_WIDE');
          line = segment;
        } else {
          line += segment;
        }
      }
    }
    yield line;
  }
}

function* layoutPages(lines: readonly string[], measure: MeasureText, layout: PageLayout): Generator<PdfRow[]> {
  const { width, height, margin, bottom, titleSize, bodySize, customPage, compact } = layout;
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let rows: PdfRow[] = [];
  let top = layout.top;
  for (const [index, text] of lines.entries()) {
    const size = index === 0 ? titleSize : bodySize;
    const lineHeight = customPage ? size * (compact ? 1.2 : 1.45) : index === 0 ? 28 : 16;
    for (const line of wrappedLines(text, size, measure, segmenter, width - margin * 2)) {
      // Blank lines take space but do not create trailing empty pages.
      if (line) {
        if (top + lineHeight > height - bottom) {
          if (rows.length) yield rows;
          rows = [];
          top = layout.top;
        }
        rows.push({ text: line, size, y: height - top - size });
      }
      top += lineHeight;
    }
    top += customPage ? (compact ? 1 : 6) : index === 0 ? 12 : 6;
  }
  yield rows;
}

function documentPages(lines: readonly string[], measure: MeasureText, layout: PageLayout): PdfRow[][] {
  let pages = [...layoutPages(lines, measure, layout)];
  if (!layout.customPage || pages.length <= 1) return pages;
  // A physically sized receipt or specimen label is one sheet. Fit using measured
  // wrapping; refuse unreadable content rather than dropping rows or adding labels.
  let fitted = { ...layout };
  while (pages.length > 1 && fitted.bodySize > 6) {
    const bodySize = Math.max(6, fitted.bodySize - 0.5);
    fitted = { ...fitted, bodySize, titleSize: Math.max(8, fitted.titleSize - 0.5) };
    pages = [...layoutPages(lines, measure, fitted)];
  }
  if (pages.length > 1) throw new Error('Document does not fit one page at readable size. Shorten its notes or choose a larger label.');
  return pages;
}

export async function recordPdf(input: RecordPdfInput, dependencies: PdfDependencies = {}): Promise<Uint8Array> {
  const dimensions = input.pageMm ?? [210, 297];
  if (dimensions.length !== 2 || dimensions.some(value => !Number.isFinite(value) || value < 20 || value > 500)
    || Math.max(...dimensions) / Math.min(...dimensions) > 10) throw new Error('Invalid document page size');
  const pdfLib = dependencies.pdfLib ?? await import('pdf-lib');
  const documentPdf = await pdfLib.PDFDocument.create();
  if (input.fontBytes) {
    const fontkit = dependencies.fontkit ?? (await import('@pdf-lib/fontkit')).default;
    documentPdf.registerFontkit(fontkit);
  }
  const save = async () => {
    if (input.archiveProfileBytes) {
      const { applyArchiveProfile } = await import('./pdfa-metadata');
      applyArchiveProfile(documentPdf, pdfLib, input.archiveProfileBytes, input.title);
    }
    return documentPdf.save();
  };
  // Keep the established A4 dimensions exactly; custom pages use physical millimetres.
  const [width, height] = input.pageMm ? dimensions.map(value => value * 72 / 25.4) : [PAGE_WIDTH, PAGE_HEIGHT];
  const customPage = Boolean(input.pageMm || input.barcode);
  const compact = height < 300;
  const margin = customPage ? (compact ? Math.min(6, width * 0.05, height * 0.05) : Math.min(36, width * 0.08, height * 0.08)) : 54;
  const top = customPage ? margin + (compact ? 10 : 16) : 72;
  const code = input.barcode ? barcode39(input.barcode) : null;
  const barHeight = code ? Math.min(42, height * (compact ? 0.18 : 0.24)) : 0;
  const reserved = code ? barHeight + 14 : 0;
  const contentWidth = width - margin * 2;
  const contentHeight = height - top - margin - reserved;
  if (contentHeight <= 0) throw new Error('Increase document height for its text and barcode');
  const titleSize = customPage ? Math.min(compact ? 10 : 16, contentHeight / 3) : 20;
  const bodySize = customPage ? Math.min(compact ? 9 : 11, contentHeight / 4) : 11;
  const barcodeScale = code ? contentWidth / code.width : 0;
  if (code && barcodeScale * 25.4 / 72 < 0.19) throw new Error('Increase label width so the barcode remains scannable');
  const barcodeFont = code ? await documentPdf.embedFont(input.fontBytes ?? pdfLib.StandardFonts.Helvetica, input.fontBytes ? { subset: true } : undefined) : null;
  const addPage = () => {
    const page = documentPdf.addPage([width, height]);
    if (code) {
      for (const [offset, barWidth] of code.bars) page.drawRectangle({
        x: margin + offset * barcodeScale, y: margin + 10,
        width: barWidth * barcodeScale, height: barHeight, color: pdfLib.rgb(0, 0, 0),
      });
      const size = Math.min(8, width / Math.max(input.barcode!.length, 1));
      const codeWidth = barcodeFont.widthOfTextAtSize(input.barcode, size);
      page.drawText(input.barcode, { x: (width - codeWidth) / 2, y: margin, size, font: barcodeFont });
    }
    return page;
  };
  const layout: PageLayout = {
    width, height, margin, bottom: margin + reserved,
    // Custom pages retain their first title baseline; A4 keeps the original top margin.
    top: customPage ? top - titleSize : margin,
    titleSize, bodySize, customPage, compact,
  };
  const lines = printableLines(input);

  if (input.rasterize || (!input.fontBytes && needsUnicode(lines))) {
    if (typeof document === 'undefined') throw new Error('PDF_UNICODE_FONT_REQUIRED');
    await document.fonts?.ready;
    const canvas = document.createElement('canvas');
    // On labels rasterize only the text area so its white background cannot cover bars.
    const imageBox = customPage
      ? { x: margin, y: layout.bottom, width: contentWidth, height: height - layout.top - layout.bottom }
      : { x: 0, y: 0, width, height };
    const scale = 1240 / imageBox.width;
    canvas.width = 1240;
    canvas.height = Math.max(1, Math.round(imageBox.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PDF_CANVAS_UNAVAILABLE');
    const setFont = (size: number) => {
      context.font = `${size === titleSize ? '600' : '400'} ${size * scale}px system-ui, sans-serif`;
    };
    const measure: MeasureText = (text, size) => {
      setFont(size);
      return context.measureText(text).width / scale;
    };
    for (const rows of documentPages(lines, measure, layout)) {
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#111827';
      context.textBaseline = 'alphabetic';
      for (const row of rows) {
        setFont(row.size);
        const rtl = /[\u0600-\u06ff]/u.test(row.text);
        context.direction = rtl ? 'rtl' : 'ltr';
        context.textAlign = rtl ? 'right' : 'left';
        context.fillText(row.text,
          ((rtl ? width - margin : margin) - imageBox.x) * scale,
          (imageBox.y + imageBox.height - row.y) * scale);
      }
      const response = await fetch(canvas.toDataURL('image/png'));
      const png = await documentPdf.embedPng(new Uint8Array(await response.arrayBuffer()));
      addPage().drawImage(png, imageBox);
    }
    return save();
  }
  let font;
  if (input.fontBytes) {
    font = await documentPdf.embedFont(input.fontBytes, { subset: true });
  } else {
    font = await documentPdf.embedFont(pdfLib.StandardFonts.Helvetica);
  }
  const color = pdfLib.rgb(0.07, 0.09, 0.13);
  const advances = new Map<string, number>();
  const measure: MeasureText = (text, size) => {
    if (input.fontBytes) return embeddedTextRuns(text).reduce((sum, run) => sum + font.widthOfTextAtSize(run, size), 0);
    // Standard-font widthOfTextAtSize includes kerning, but drawText emits
    // unkerned glyphs. Sum cached single-glyph advances to match the actual PDF.
    let width = 0;
    for (const character of text) {
      let advance = advances.get(character);
      if (advance === undefined) {
        advance = font.widthOfTextAtSize(character, 1) as number;
        advances.set(character, advance);
      }
      width += advance;
    }
    return width * size;
  };
  for (const rows of documentPages(lines, measure, layout)) {
    const page = addPage();
    for (const { text, size, y } of rows) {
      const runs = input.fontBytes ? embeddedTextRuns(text) : [text];
      const rtl = /^[^\p{L}\p{N}]*\p{Script=Arabic}/u.test(text);
      let x = rtl ? width - margin - measure(text, size) : margin;
      for (const run of runs) {
        page.drawText(run, { x, y, size, font, color });
        x += measure(run, size);
      }
    }
  }
  return save();
}

export async function downloadRecordPdf(input: RecordPdfInput): Promise<Uint8Array> {
  const { archivalPdf } = await import('./record-pdfa');
  const bytes = await archivalPdf(input);
  const owned = new Uint8Array(bytes.byteLength);
  owned.set(bytes);
  const blob = new Blob([owned.buffer], { type: 'application/pdf' });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const base = (input.filename ?? input.title ?? 'record')
    .replace(/[\\/:*?"<>|]+/gu, '-')
    .replace(/\.pdf$/iu, '')
    .trim() || 'record';
  anchor.href = href;
  anchor.download = `${base}.pdf`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 0);
  return bytes;
}
