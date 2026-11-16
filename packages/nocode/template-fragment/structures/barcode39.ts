// Character encodings from ZXing (Copyright 2008 ZXing authors, Apache-2.0).
// https://github.com/zxing/zxing/blob/master/core/src/main/java/com/google/zxing/oned/Code39Reader.java
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%';
const patterns = [0x034,0x121,0x061,0x160,0x031,0x130,0x070,0x025,0x124,0x064,
  0x109,0x049,0x148,0x019,0x118,0x058,0x00D,0x10C,0x04C,0x01C,
  0x103,0x043,0x142,0x013,0x112,0x052,0x007,0x106,0x046,0x016,
  0x181,0x0C1,0x1C0,0x091,0x190,0x0D0,0x085,0x184,0x0C4,0x0A8,0x0A2,0x08A,0x02A];

export function barcode39(value: string): { width: number; bars: [number, number][] } {
  if (!value || value.length > 80 || [...value].some(char => !alphabet.includes(char))) {
    throw new Error('Code 39 requires 1–80 uppercase letters, digits or supported symbols');
  }
  let position = 10;
  const bars: [number, number][] = [];
  for (const char of `*${value}*`) {
    const pattern = char === '*' ? 0x094 : patterns[alphabet.indexOf(char)];
    for (let i = 0; i < 9; i++) {
      const width = pattern & (1 << (8 - i)) ? 3 : 1;
      if (i % 2 === 0) bars.push([position, width]);
      position += width;
    }
    position += 1;
  }
  return { width: position + 9, bars };
}
