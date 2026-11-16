import { useMemo, useRef, useState } from 'react';
import type { MapPoint } from '@/components/Map';
import { Button } from '@/components/ui/button';
import {
  fallbackZoomForPoints,
  type MapFallbackPoint,
  openStreetMapTileUrl,
  projectWebMercator,
  resolveProjectedMarkerOffsets,
} from './map-projection';

export function MapProviderFallback({
  points,
  selectionRevision,
  onSelect,
  labels,
}: {
  readonly points: readonly MapFallbackPoint[];
  readonly selectionRevision: number;
  readonly onSelect: (recordId: string) => void;
  readonly labels?: Readonly<Record<string, string | undefined>>;
}) {
  const [zoom, setZoom] = useState(() => fallbackZoomForPoints(points));
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panRevision, setPanRevision] = useState(0);
  const [zoomRevision, setZoomRevision] = useState(0);
  const [localSelectionRevision, setLocalSelectionRevision] = useState(0);
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);
  const center = useMemo(
    () => ({
      lat: points.reduce((sum, point) => sum + point.position.lat, 0) / Math.max(points.length, 1),
      lng: points.reduce((sum, point) => sum + point.position.lng, 0) / Math.max(points.length, 1),
    }),
    [points],
  );
  const project = (position: MapPoint['position']) => projectWebMercator(position, zoom);
  const projectedCenter = project(center);
  const tileCenter = { x: projectedCenter.x - pan.x, y: projectedCenter.y - pan.y };
  const projectedPoints = points.map(point => project(point.position));
  const markerOffsets = resolveProjectedMarkerOffsets(projectedPoints);
  const tiles: Array<{ key: string; src: string; left: number; top: number }> = [];
  const centerTileX = Math.floor(tileCenter.x / 256);
  const centerTileY = Math.floor(tileCenter.y / 256);
  const tileCount = 2 ** zoom;
  for (let y = centerTileY - 2; y <= centerTileY + 2; y += 1) {
    for (let x = centerTileX - 3; x <= centerTileX + 3; x += 1) {
      if (y < 0 || y >= tileCount) continue;
      const wrappedX = ((x % tileCount) + tileCount) % tileCount;
      tiles.push({
        key: `${zoom}-${x}-${y}`,
        src: openStreetMapTileUrl(zoom, wrappedX, y),
        left: x * 256 - tileCenter.x,
        top: y * 256 - tileCenter.y,
      });
    }
  }
  const changeZoom = (nextZoom: number) => {
    setZoom(Math.max(2, Math.min(18, nextZoom)));
    setZoomRevision(revision => revision + 1);
  };
  const mapTitle = labels?.mapAriaLabel ?? labels?.collection ?? labels?.title ?? 'Location map';

  return (
    <div
      data-content='openstreetmap'
      data-map-provider='openstreetmap'
      data-map-status='ready'
      data-map-basemap='openstreetmap'
      data-map-geographic-grid='web-mercator'
      data-map-point-count={points.length}
      data-map-pan-revision={panRevision}
      data-map-zoom-revision={zoomRevision}
      data-map-selection-revision={selectionRevision + localSelectionRevision}
      data-map-first-marker-label={points[0] ? points[0].label || points[0].id : undefined}
      role='application'
      aria-label={`OpenStreetMap · ${mapTitle}`}
      className='relative min-h-72 touch-none overflow-hidden rounded-2xl border bg-slate-200 sm:min-h-96'
      style={{
        backgroundImage:
          'linear-gradient(rgb(71 85 105 / 0.14) 1px, transparent 1px), linear-gradient(90deg, rgb(71 85 105 / 0.14) 1px, transparent 1px)',
        backgroundSize: '64px 64px',
      }}
      onPointerDown={event => {
        if (event.target instanceof Element && event.target.closest('button, a')) return;
        pointer.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          panX: pan.x,
          panY: pan.y,
          moved: false,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={event => {
        if (pointer.current?.id !== event.pointerId) return;
        setPan({
          x: pointer.current.panX + event.clientX - pointer.current.x,
          y: pointer.current.panY + event.clientY - pointer.current.y,
        });
        if (
          !pointer.current.moved &&
          (event.clientX !== pointer.current.x || event.clientY !== pointer.current.y)
        ) {
          pointer.current.moved = true;
          setPanRevision(revision => revision + 1);
        }
      }}
      onPointerUp={event => {
        if (pointer.current?.id === event.pointerId) pointer.current = null;
      }}
      onWheel={event => changeZoom(zoom + (event.deltaY < 0 ? 1 : -1))}
    >
      {tiles.map(tile => (
        <div
          key={tile.key}
          data-map-tile='openstreetmap'
          data-map-tile-src={tile.src}
          aria-hidden='true'
          className='pointer-events-none absolute size-64 select-none bg-cover'
          style={{
            left: `calc(50% + ${tile.left}px)`,
            top: `calc(50% + ${tile.top}px)`,
            backgroundImage: `url(${tile.src})`,
          }}
        />
      ))}
      <div className='absolute right-3 top-3 z-20 grid overflow-hidden rounded-lg border bg-background shadow'>
        <Button
          type='button'
          variant='ghost'
          size='icon-lg'
          aria-label={labels?.zoomIn ?? `Zoom in · ${mapTitle}`}
          className='size-11 rounded-none text-lg'
          onClick={() => changeZoom(zoom + 1)}
        >
          +
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-lg'
          aria-label={labels?.zoomOut ?? `Zoom out · ${mapTitle}`}
          className='size-11 rounded-none border-t text-lg'
          onClick={() => changeZoom(zoom - 1)}
        >
          −
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-lg'
          aria-label={labels?.panRight ?? `Pan map right · ${mapTitle}`}
          className='size-11 rounded-none border-t text-lg'
          onClick={() => {
            setPan(current => ({ ...current, x: current.x + 64 }));
            setPanRevision(revision => revision + 1);
          }}
        >
          →
        </Button>
      </div>
      <a
        href='https://www.openstreetmap.org/copyright'
        target='_blank'
        rel='noreferrer'
        className='absolute bottom-1 right-1 z-20 rounded bg-white/90 px-1.5 py-1 text-[10px] text-slate-700'
      >
        © OpenStreetMap contributors
      </a>
      {points.map((point, index) => {
        const markerLabel = point.label || point.id;
        const markerOffset = markerOffsets[index] ?? { x: 0, y: 0 };
        return (
          <Button
            key={point.id}
            type='button'
            size='icon-lg'
            title={markerLabel}
            aria-label={`${labels?.selectLocation ?? mapTitle}: ${markerLabel}`}
            data-map-point={point.id}
            className='absolute z-10 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            style={{
              left: `calc(50% + ${projectedPoints[index].x - tileCenter.x + markerOffset.x}px)`,
              top: `calc(50% + ${projectedPoints[index].y - tileCenter.y + markerOffset.y}px)`,
            }}
            onClick={() => {
              setLocalSelectionRevision(revision => revision + 1);
              onSelect(point.id);
            }}
          >
            <span className='size-2 rounded-full bg-current' />
            <span className='sr-only'>{markerLabel}</span>
          </Button>
        );
      })}
    </div>
  );
}
