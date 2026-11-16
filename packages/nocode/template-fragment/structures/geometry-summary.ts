// A GeoJSON geometry stored in a text column, read the way a person reads a place.
//
// A `Map` view needs the raw GeoJSON (`geometryField`), and a detail page printed that same
// string verbatim — `{"type":"Point","coordinates":[0.724,43.108]}` under 「地图位置」 on a
// flood-observation record. The reader wanted "43.108° N, 0.724° E"; the map wanted the JSON.
// This helper answers the reader; the map keeps reading the column.
//
// A pure predicate so a test can evaluate it without React: it returns `null` for anything
// that is not a GeoJSON geometry object, and the caller then renders the text as it always did.
type Locale = string | null | undefined;
type Geometry = { type: string; coordinates?: unknown };

const WORDS: Record<string, { point: string; polygon: string; line: string; multi: string; vertices: string }> = {
  zh: { point: '纬度 {lat}°, 经度 {lng}°', polygon: '多边形 · {n} 个顶点', line: '线 · {n} 个点', multi: '{kind} × {n}', vertices: '顶点' },
  'zh-TW': { point: '緯度 {lat}°, 經度 {lng}°', polygon: '多邊形 · {n} 個頂點', line: '線 · {n} 個點', multi: '{kind} × {n}', vertices: '頂點' },
  ja: { point: '緯度 {lat}°, 経度 {lng}°', polygon: 'ポリゴン · {n} 頂点', line: 'ライン · {n} 点', multi: '{kind} × {n}', vertices: '頂点' },
  ko: { point: '위도 {lat}°, 경도 {lng}°', polygon: '다각형 · 꼭짓점 {n}개', line: '선 · 점 {n}개', multi: '{kind} × {n}', vertices: '꼭짓점' },
  fr: { point: '{lat}° N, {lng}° E', polygon: 'Polygone · {n} sommets', line: 'Ligne · {n} points', multi: '{kind} × {n}', vertices: 'sommets' },
  es: { point: '{lat}° N, {lng}° E', polygon: 'Polígono · {n} vértices', line: 'Línea · {n} puntos', multi: '{kind} × {n}', vertices: 'vértices' },
  pt: { point: '{lat}° N, {lng}° E', polygon: 'Polígono · {n} vértices', line: 'Linha · {n} pontos', multi: '{kind} × {n}', vertices: 'vértices' },
  de: { point: '{lat}° N, {lng}° O', polygon: 'Polygon · {n} Eckpunkte', line: 'Linie · {n} Punkte', multi: '{kind} × {n}', vertices: 'Eckpunkte' },
  it: { point: '{lat}° N, {lng}° E', polygon: 'Poligono · {n} vertici', line: 'Linea · {n} punti', multi: '{kind} × {n}', vertices: 'vertici' },
  tr: { point: '{lat}° K, {lng}° D', polygon: 'Çokgen · {n} köşe', line: 'Çizgi · {n} nokta', multi: '{kind} × {n}', vertices: 'köşe' },
  ru: { point: '{lat}° с.ш., {lng}° в.д.', polygon: 'Полигон · вершин: {n}', line: 'Линия · точек: {n}', multi: '{kind} × {n}', vertices: 'вершин' },
  ar: { point: '{lat}° ش، {lng}° ق', polygon: 'مضلع · {n} رؤوس', line: 'خط · {n} نقاط', multi: '{kind} × {n}', vertices: 'رؤوس' },
  en: { point: '{lat}° N, {lng}° E', polygon: 'Polygon · {n} vertices', line: 'Line · {n} points', multi: '{kind} × {n}', vertices: 'vertices' },
};
const words = (locale: Locale) => {
  const tag = String(locale ?? 'en');
  return WORDS[tag] ?? WORDS[tag.split('-')[0]] ?? WORDS.en;
};
const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/gu, (_, key: string) => String(values[key] ?? ''));
const isPosition = (value: unknown): value is number[] => Array.isArray(value) && value.length >= 2 && value.slice(0, 3).every(n => typeof n === 'number' && Number.isFinite(n));
const degrees = (n: number) => String(Math.round(n * 1000) / 1000);

function parse(value: unknown): Geometry | null {
  let candidate: unknown = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text.startsWith('{') || !text.includes('"type"')) return null;
    try { candidate = JSON.parse(text); } catch { return null; }
  }
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const type = (candidate as Geometry).type;
  return typeof type === 'string' ? candidate as Geometry : null;
}

/** The reader's sentence for a GeoJSON geometry, or `null` when the value is not one. */
export function geometrySummary(value: unknown, locale: Locale = 'en'): string | null {
  const geometry = parse(value);
  if (!geometry) return null;
  const w = words(locale);
  const c = geometry.coordinates;
  switch (geometry.type) {
    case 'Point':
      return isPosition(c) ? fill(w.point, { lat: degrees(c[1]), lng: degrees(c[0]) }) : null;
    case 'LineString':
      return Array.isArray(c) && c.every(isPosition) ? fill(w.line, { n: c.length }) : null;
    case 'Polygon': {
      if (!Array.isArray(c) || c.length === 0 || !Array.isArray(c[0]) || !(c[0] as unknown[]).every(isPosition)) return null;
      const ring = c[0] as number[][];
      const closed = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
      return fill(w.polygon, { n: closed ? ring.length - 1 : ring.length });
    }
    case 'MultiPoint':
      return Array.isArray(c) ? fill(w.multi, { kind: fill(w.point, { lat: '…', lng: '…' }).split(',')[0].replace(/[…°\s]+$/u, '').trim() || 'Point', n: c.length }) : null;
    case 'MultiPolygon':
      return Array.isArray(c) ? fill(w.multi, { kind: fill(w.polygon, { n: '' }).split('·')[0].trim(), n: c.length }) : null;
    case 'MultiLineString':
      return Array.isArray(c) ? fill(w.multi, { kind: fill(w.line, { n: '' }).split('·')[0].trim(), n: c.length }) : null;
    default:
      return null;
  }
}
