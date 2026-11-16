export interface RecordVisualSeed {
  readonly primary: string;
  readonly secondary: string;
  readonly angle: number;
  readonly accentX: number;
  readonly accentY: number;
  readonly accentR: number;
}

// The five series colors every generated app already derives from its own accent
// (`deriveChartPalette` in compile-theme.mjs) -- reusing them keeps a record with no
// photo on-brand instead of introducing a fixed color nothing else in the product uses.
const CHART_TOKENS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

// FNV-1a: no dependency, and deterministic across renders and rebuilds. A record with
// no photo has to look the same every time it's screenshotted, or a browser QA visual
// diff would flag its own fallback as a regression.
function hash32(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Salting each property with its own label keeps them from moving in lockstep off one
// hash -- two records that happen to share an angle should not also share a color pair.
export function recordVisualSeed(recordId: string): RecordVisualSeed {
  const id = String(recordId ?? "");
  const primaryIndex = hash32(`${id}:primary`) % CHART_TOKENS.length;
  // Offset 1..4 guarantees secondary is never the same token as primary.
  const secondaryOffset = 1 + (hash32(`${id}:secondary`) % (CHART_TOKENS.length - 1));
  const secondaryIndex = (primaryIndex + secondaryOffset) % CHART_TOKENS.length;
  return {
    primary: CHART_TOKENS[primaryIndex],
    secondary: CHART_TOKENS[secondaryIndex],
    angle: hash32(`${id}:angle`) % 360,
    accentX: 20 + (hash32(`${id}:accentX`) % 60),
    accentY: 20 + (hash32(`${id}:accentY`) % 60),
    accentR: 16 + (hash32(`${id}:accentR`) % 16),
  };
}
