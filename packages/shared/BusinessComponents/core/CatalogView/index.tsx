import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { BusinessRecord, DeepReadonly } from '../../contracts';
import type { BatchBAppearance, BatchBContentProps } from '../shared/batchB';
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from '../shared/batchB';
import { coreRecords } from '../shared';
import { RecordVisual } from '../shared/RecordVisual';

const recipe = {
  name: 'CatalogView',
  role: 'discoverable-catalog',
  itemRole: 'catalog-offering',
  capability: 'offering-discovery',
  useWhen: 'People browse offerings before choosing one.',
  avoidWhen: 'Selected items are already in a transaction.',
  variants: ['default', 'compact', 'focused'],
  emptyLabel: 'Catalog',
} as const;

export type CatalogViewAppearance = BatchBAppearance;
export interface CatalogViewProps extends BatchBContentProps {
  readonly appearance?: CatalogViewAppearance;
  readonly selectedRecordId?: string;
  readonly onSelect?: (record: DeepReadonly<BusinessRecord>) => void;
  readonly fallbackImage?: string;
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

export function CatalogView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  selectedRecordId,
  onSelect,
  fallbackImage,
  optionLabels,
}: CatalogViewProps) {
  const records = coreRecords(suppliedRecords);
  // A record click has to leave something on the page. This list took the selected id as
  // a prop and held none of its own, so a slice that wired onSelect to nothing rendered
  // a click that changed nothing -- `missing-detail-outcome`, nine times in one recorded
  // run, and unfixable from inside the component. Controlled when the caller passes
  // selectedRecordId, and its own otherwise: clicking always marks the record, whatever
  // the surface around it chose to do with the callback.
  const [ownSelectedRecordId, setOwnSelectedRecordId] = useState<string | null>(null);
  const activeSelectedRecordId = selectedRecordId ?? ownSelectedRecordId ?? undefined;
  const items = records.map(record => {
    const rawValue = batchBValue(record, fields);
    const valueField = fields?.value;
    const value =
      valueField === undefined
        ? rawValue
        : (optionLabels?.[valueField]?.[String(rawValue)] ?? rawValue);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          onSelect ? (
            <Button
              type='button'
              variant='outline'
              data-action='select-catalog-record'
              data-result-selector-option={record.id}
              aria-pressed={record.id === activeSelectedRecordId}
              data-selected-record-id={record.id === activeSelectedRecordId ? record.id : undefined}
              onClick={() => { setOwnSelectedRecordId(record.id); onSelect(record); }}
              className='min-h-11'
            >
              {labels.open ?? 'Open offering'}
            </Button>
          ) : null
        }
      >
        <article data-content='catalog-offering'>
          {fields?.image ? (
            <RecordVisual
              image={String(record.values[fields.image] ?? fallbackImage ?? '')}
              recordId={record.id}
              alt={batchBTitle(record, fields)}
              className='aspect-video w-full rounded-lg object-cover'
            />
          ) : null}
          <p>{String(value)}</p>
        </article>
      </BatchBCard>
    );
  });
  return (
    <div data-result-selector-group='catalog-records'>
      <BatchBFrame
        recipe={recipe}
        state={state}
        labels={labels}
        appearance={appearance}
        summary={summary}
        items={items}
      />
    </div>
  );
}

export const catalogViewDescriptor = defineBatchBDescriptor(recipe);
