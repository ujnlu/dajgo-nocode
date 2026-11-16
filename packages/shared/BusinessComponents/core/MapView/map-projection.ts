import type { MapPoint } from '@/components/Map';

export interface MapFallbackPoint extends MapPoint {
  readonly x: number;
  readonly y: number;
}

export function projectWebMercator(position: MapPoint['position'], zoom: number) {
  const scale = 256 * 2 ** zoom;
  const latitude = Math.max(-85.05112878, Math.min(85.05112878, position.lat));
  const radians = (latitude * Math.PI) / 180;
  return {
    x: ((position.lng + 180) / 360) * scale,
    y: ((1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2) * scale,
  };
}

export function fallbackZoomForPoints(points: readonly MapPoint[]): number {
  if (points.length <= 1) return 10;
  for (let zoom = 12; zoom >= 1; zoom -= 1) {
    const projected = points.map(point => projectWebMercator(point.position, zoom));
    const xValues = projected.map(point => point.x);
    const yValues = projected.map(point => point.y);
    if (
      Math.max(...xValues) - Math.min(...xValues) <= 220 &&
      Math.max(...yValues) - Math.min(...yValues) <= 190
    )
      return zoom;
  }
  return 1;
}

export function resolveProjectedMarkerOffsets(
  points: readonly { readonly x: number; readonly y: number }[],
  minimumDistance = 48,
): readonly { readonly x: number; readonly y: number }[] {
  const resolved: Array<{ x: number; y: number }> = [];
  return points.map(point => {
    const candidates = [{ x: 0, y: 0 }];
    for (let ring = 1; ring <= points.length; ring += 1) {
      for (let y = -ring; y <= ring; y += 1) {
        for (let x = -ring; x <= ring; x += 1) {
          if (Math.max(Math.abs(x), Math.abs(y)) === ring) {
            candidates.push({ x: x * minimumDistance, y: y * minimumDistance });
          }
        }
      }
    }
    candidates.sort(
      (left, right) =>
        Math.hypot(left.x, left.y) - Math.hypot(right.x, right.y) ||
        left.y - right.y ||
        left.x - right.x,
    );
    const offset =
      candidates.find(candidate =>
        resolved.every(
          other =>
            Math.hypot(point.x + candidate.x - other.x, point.y + candidate.y - other.y) >=
            minimumDistance,
        ),
      ) ?? candidates.at(-1)!;
    resolved.push({ x: point.x + offset.x, y: point.y + offset.y });
    return offset;
  });
}

export function normalizeFallbackPoints(points: readonly MapPoint[]): readonly MapFallbackPoint[] {
  const latitudes = points.map(point => point.position.lat);
  const longitudes = points.map(point => point.position.lng);
  const minimumLatitude = Math.min(...latitudes);
  const maximumLatitude = Math.max(...latitudes);
  const minimumLongitude = Math.min(...longitudes);
  const maximumLongitude = Math.max(...longitudes);
  const latitudeSpan = maximumLatitude - minimumLatitude;
  const longitudeSpan = maximumLongitude - minimumLongitude;
  const normalized = points.map(point => ({
    ...point,
    x:
      longitudeSpan === 0
        ? 50
        : 10 + ((point.position.lng - minimumLongitude) / longitudeSpan) * 80,
    y: latitudeSpan === 0 ? 53 : 28 + ((maximumLatitude - point.position.lat) / latitudeSpan) * 50,
  }));
  const collisionCounts = new Map<string, number>();
  return normalized.map(point => {
    const coordinateKey = `${point.x.toFixed(4)}:${point.y.toFixed(4)}`;
    const occurrence = collisionCounts.get(coordinateKey) ?? 0;
    collisionCounts.set(coordinateKey, occurrence + 1);
    if (occurrence === 0) return point;
    const offsets: Array<{ x: number; y: number }> = [];
    for (let y = -36; y <= 36; y += 18) {
      for (let x = -72; x <= 72; x += 18) {
        if (x === 0 && y === 0) continue;
        const candidateX = point.x + x;
        const candidateY = point.y + y;
        if (candidateX >= 10 && candidateX <= 90 && candidateY >= 28 && candidateY <= 78) {
          offsets.push({ x, y });
        }
      }
    }
    offsets.sort(
      (left, right) =>
        Math.hypot(left.x, left.y) - Math.hypot(right.x, right.y) ||
        left.y - right.y ||
        left.x - right.x,
    );
    const offset = offsets[(occurrence - 1) % offsets.length] ?? { x: 0, y: 0 };
    return { ...point, x: point.x + offset.x, y: point.y + offset.y };
  });
}

export const OPENSTREETMAP_TILE_ORIGIN = 'https://tile.openstreetmap.de';

export function openStreetMapTileUrl(zoom: number, x: number, y: number): string {
  return `${OPENSTREETMAP_TILE_ORIGIN}/${zoom}/${x}/${y}.png`;
}
