import { useMemo, useState } from 'react';
import { MapView as GoogleMapCanvas, type MapPoint } from '@/components/Map';
import type { BatchBAppearance, BatchBContentProps } from '../shared/batchB';
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from '../shared/batchB';
import { MapProviderFallback } from './MapProviderFallback';
import { normalizeFallbackPoints } from './map-projection';
import { coreRecords } from '../shared';

export * from './map-projection';
export { MapProviderFallback } from './MapProviderFallback';

const recipe = {
  name: 'MapView',
  role: 'geographic-map',
  itemRole: 'place',
  capability: 'interactive-geographic-map',
  useWhen: 'real geographic context',
  avoidWhen: 'resource or dependency topology',
  variants: ['default', 'compact', 'focused'],
  emptyLabel: 'Places',
} as const;

export type MapViewAppearance = BatchBAppearance;
export interface MapViewProps extends BatchBContentProps {
  readonly appearance?: MapViewAppearance;
}

export function MapView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: MapViewProps) {
  const records = coreRecords(suppliedRecords);
  const [providerState, setProviderState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [fallbackSelectionRevision, setFallbackSelectionRevision] = useState(0);
  const points = useMemo<readonly MapPoint[]>(
    () =>
      records.flatMap(record => {
        const latitude = fields?.latitude ? Number(record.values[fields.latitude]) : Number.NaN;
        const longitude = fields?.longitude ? Number(record.values[fields.longitude]) : Number.NaN;
        return Number.isFinite(latitude) && Number.isFinite(longitude)
          ? [
              {
                id: record.id,
                label: batchBTitle(record, fields),
                position: { lat: latitude, lng: longitude },
              },
            ]
          : [];
      }),
    [records, fields?.latitude, fields?.longitude, fields?.title],
  );
  const selectedRecord = records.find(record => record.id === selectedRecordId);
  const fallbackPoints = useMemo(() => normalizeFallbackPoints(points), [points]);
  const geographicMap =
    points.length > 0 ? (
      <div data-content='geographic-map' className='grid gap-3'>
        <div className='relative min-h-72 overflow-hidden rounded-2xl'>
          {providerState !== 'error' ? (
            <GoogleMapCanvas
              ariaLabel={labels.mapAriaLabel ?? labels.collection ?? labels.title ?? 'Location map'}
              className={
                providerState === 'ready'
                  ? 'h-72 min-h-72 sm:h-96'
                  : 'pointer-events-none absolute inset-0 h-full min-h-72 w-full opacity-0 sm:min-h-96'
              }
              points={points}
              onMapReady={() => setProviderState('ready')}
              onMapError={() => setProviderState('error')}
              onMarkerSelect={setSelectedRecordId}
            />
          ) : null}
          {providerState === 'loading' ? (
            <div
              data-content='map-loading'
              role='status'
              className='relative z-10 grid min-h-72 place-items-center rounded-2xl border bg-muted/30 text-sm text-muted-foreground sm:min-h-96'
            >
              {labels.loading ?? `${labels.title ?? labels.collection ?? 'Loading map'}…`}
            </div>
          ) : null}
          {providerState === 'error' ? (
            <MapProviderFallback
              points={fallbackPoints}
              selectionRevision={fallbackSelectionRevision}
              labels={labels}
              onSelect={recordId => {
                setSelectedRecordId(recordId);
                setFallbackSelectionRevision(revision => revision + 1);
              }}
            />
          ) : null}
        </div>
        {selectedRecord ? (
          <aside
            data-map-selection={selectedRecord.id}
            data-selected-record-id={selectedRecord.id}
            aria-live='polite'
            className='rounded-xl border bg-card p-4'
          >
            <strong>{batchBTitle(selectedRecord, fields)}</strong>
            <address className='mt-1 text-sm text-muted-foreground'>
              {String(batchBValue(selectedRecord, fields))}
            </address>
          </aside>
        ) : null}
      </div>
    ) : (
      summary
    );
  const items = records.map(record => (
    <BatchBCard
      key={record.id}
      record={record}
      fields={fields}
      itemRole={recipe.itemRole}
      appearance={appearance}
    >
      <address data-content='place-summary'>{String(batchBValue(record, fields))}</address>
    </BatchBCard>
  ));
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={geographicMap}
      items={items}
    />
  );
}

export const mapViewDescriptor = defineBatchBDescriptor(recipe);
