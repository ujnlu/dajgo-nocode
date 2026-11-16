import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { unzipSync } from 'fflate';

type Position = number[];
export type GeographicGeometry = { type: 'Point' | 'LineString' | 'Polygon'; coordinates: Position | Position[] | Position[][] } | { type: 'GeometryCollection'; geometries: GeographicGeometry[] };
export type GeographicFeature = { type: 'Feature'; geometry: GeographicGeometry; properties: Record<string, string> };
type XmlNode = Record<string, unknown>;
const array = (value: unknown): unknown[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const node = (value: unknown): XmlNode => value && typeof value === 'object' && !Array.isArray(value) ? value as XmlNode : {};
const text = (value: unknown): string => typeof value === 'string' || typeof value === 'number' ? String(value) : text(node(value)['#text'] ?? '');
function positions(value: unknown): Position[] {
  const content = text(value).trim();
  if (!content) throw new Error('O mapa contém coordenadas vazias.');
  return content.split(/\s+/u).map(token => {
    const pieces = token.split(',');
    if (pieces.length < 2 || pieces.length > 3 || pieces.some(piece => piece.trim() === '')) throw new Error('Coordenada incompleta.');
    // XML/KML numbers are decimal, optionally with an exponent; Number also accepts
    // JavaScript-only 0x/0b/0o forms that would silently change a supplied location.
    if (pieces.some(piece => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/u.test(piece))) throw new Error('A coordenada deve usar notação decimal ou científica.');
    const coordinates = pieces.map(Number);
    if (coordinates.some(n => !Number.isFinite(n)) || Math.abs(coordinates[0]) > 180 || Math.abs(coordinates[1]) > 90) throw new Error('Coordenada fora do intervalo geográfico.');
    return coordinates;
  });
}
function ring(value: unknown): Position[] {
  const points = positions(node(node(value).LinearRing).coordinates);
  if (points.length < 4 || points[0].length !== points.at(-1)!.length || points[0].some((n, i) => n !== points.at(-1)![i])) throw new Error('O contorno do polígono deve estar fechado.');
  return points;
}
const supportedGeometryNames = ['Point', 'LineString', 'Polygon', 'MultiGeometry'];
const unsupportedGeometryNames = ['Model', 'LinearRing', 'Track', 'MultiTrack'];
function rejectUnsupportedGeometry(value: XmlNode) {
  const unsupported = unsupportedGeometryNames.find(key => value[key] !== undefined);
  if (unsupported) throw new Error(`Geometria não suportada: ${unsupported}. Nenhum elemento foi importado.`);
}
function geometry(value: XmlNode): GeographicGeometry | undefined {
  rejectUnsupportedGeometry(value);
  if (value.Point !== undefined) { const points = positions(node(value.Point).coordinates); if (points.length !== 1) throw new Error('Um ponto deve ter uma única coordenada.'); return { type: 'Point', coordinates: points[0] }; }
  if (value.LineString !== undefined) { const points = positions(node(value.LineString).coordinates); if (points.length < 2) throw new Error('Uma linha deve ter pelo menos dois pontos.'); return { type: 'LineString', coordinates: points }; }
  if (value.Polygon !== undefined) { const polygon = node(value.Polygon); return { type: 'Polygon', coordinates: [ring(polygon.outerBoundaryIs), ...array(polygon.innerBoundaryIs).map(ring)] }; }
  if (value.MultiGeometry !== undefined) {
    const group = node(value.MultiGeometry), geometries: GeographicGeometry[] = [];
    rejectUnsupportedGeometry(group);
    const unknown = Object.keys(group).find(key => !key.startsWith('@_') && !supportedGeometryNames.includes(key));
    if (unknown) throw new Error(`Geometria não suportada em MultiGeometry: ${unknown}. Nenhum elemento foi importado.`);
    for (const key of supportedGeometryNames) for (const item of array(group[key])) { const parsed = geometry({ [key]: item }); if (parsed) geometries.push(parsed); }
    return geometries.length ? { type: 'GeometryCollection', geometries } : undefined;
  }
  return undefined;
}
function parseKml(bytes: Uint8Array, remainingFeatures: number): GeographicFeature[] {
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  // KML does not require custom entity definitions. Refuse them before an XML parser sees them.
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error('Declarações de entidades externas não são permitidas.');
  if (XMLValidator.validate(xml) !== true) throw new Error('O arquivo KML contém XML inválido.');
  const parsed = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, trimValues: true }).parse(xml) as XmlNode;
  const roots = Object.keys(parsed).filter(key => !key.startsWith('?'));
  if (roots.length !== 1 || roots[0] !== 'kml' || Array.isArray(parsed.kml)) throw new Error('O arquivo deve conter uma única raiz KML.');
  const result: GeographicFeature[] = [], stack: Array<{ value: unknown; depth: number }> = [{ value: parsed.kml, depth: 0 }];
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (depth > 64) throw new Error('O mapa possui pastas excessivamente aninhadas.');
    if (Array.isArray(value)) { for (const child of value) stack.push({ value: child, depth }); continue; }
    const current = node(value);
    for (const placemark of array(current.Placemark)) {
      const entry = node(placemark), shape = geometry(entry);
      // A Placemark may be an annotation without a mapped location. Keep allowing
      // these and empty folders, but unsupported geometric objects above fail the
      // whole parse rather than masquerading as an annotation and losing data.
      if (!shape) continue;
      if (result.length >= remainingFeatures) throw new Error('O mapa excede o limite de elementos.');
      const properties: Record<string, string> = {};
      const extended = node(entry.ExtendedData);
      for (const data of array(extended.Data)) { const record = node(data); if (text(record['@_name'])) properties[text(record['@_name'])] = text(record.value); }
      for (const schema of array(extended.SchemaData)) for (const data of array(node(schema).SimpleData)) { const record = node(data); if (text(record['@_name'])) properties[text(record['@_name'])] = text(record['#text']); }
      properties.name = text(entry.name);
      properties.description = text(entry.description);
      result.push({ type: 'Feature', geometry: shape, properties });
    }
    // Reverse before pushing to preserve the KML's folder order in depth-first traversal.
    const children = Object.entries(current).filter(([key]) => ['Document', 'Folder'].includes(key)).flatMap(([, child]) => array(child));
    for (const child of children.reverse()) stack.push({ value: child, depth: depth + 1 });
  }
  return result;
}
export function parseGeographicFile(bytes: Uint8Array, _name: string, limits: { maxExpandedBytes?: number; maxFeatures?: number } = {}): { extension: 'kml' | 'kmz'; features: GeographicFeature[] } {
  const maxExpandedBytes = limits.maxExpandedBytes ?? 128 * 1024 * 1024, maxFeatures = limits.maxFeatures ?? 200_000;
  if (!Number.isSafeInteger(maxExpandedBytes) || maxExpandedBytes < 1 || !Number.isSafeInteger(maxFeatures) || maxFeatures < 1) throw new Error('Limites de importação inválidos.');
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  let documents: Uint8Array[];
  if (zipped) {
    let total = 0;
    const names = new Set<string>();
    const files = unzipSync(bytes, { filter(file) {
      if (!/\.kml$/iu.test(file.name)) return false;
      if (names.has(file.name)) throw new Error('O arquivo KMZ contém nomes KML duplicados.');
      names.add(file.name);
      total += file.originalSize;
      if (total > maxExpandedBytes) throw new Error('O mapa descompactado excede o limite de tamanho.');
      return true;
    } });
    documents = Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);
  } else documents = [bytes];
  if (!documents.length) throw new Error('Nenhum arquivo KML foi encontrado.');
  if (documents.reduce((n, item) => n + item.length, 0) > maxExpandedBytes) throw new Error('O mapa excede o limite de tamanho.');
  const features: GeographicFeature[] = [];
  for (const document of documents) for (const feature of parseKml(document, maxFeatures - features.length)) features.push(feature);
  if (!features.length) throw new Error('Nenhum elemento geográfico válido foi encontrado.');
  return { extension: zipped ? 'kmz' : 'kml', features };
}
