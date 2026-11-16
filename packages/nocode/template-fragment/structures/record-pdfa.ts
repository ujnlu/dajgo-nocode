import { recordPdf, type RecordPdfInput } from './record-pdf';
import { FONT_BASE64, ICC_BASE64 } from './pdfa-assets';
const decode = (value: string) => Uint8Array.from(atob(value), char => char.charCodeAt(0));
/** Embedded local assets; never fetch fonts, colour profiles or document contents from a CDN. */
export async function archivalPdf(input: RecordPdfInput, dependencies: {pdfLib?: any; fontkit?: any} = {}) {
  const fontkit = dependencies.fontkit ?? (await import('@pdf-lib/fontkit')).default;
  const fontBytes = input.fontBytes ?? decode(FONT_BASE64);
  const face=fontkit.create(fontBytes);
  const lines=[input.title,...input.fields.flatMap(([label,value])=>[label,value])];
  // Preserve scripts not present in the bundled font through the existing canvas
  // path. The B conformance level permits raster text; it is not a searchable-text claim.
  const rasterize=lines.some(line=>[...line].some(char=>!/[\s\u0000-\u001f]/u.test(char)&&!face.hasGlyphForCodePoint(char.codePointAt(0)!)));
  return recordPdf({...input,fontBytes,rasterize,archiveProfileBytes:decode(ICC_BASE64)},{...dependencies,fontkit});
}
