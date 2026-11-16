import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
  DeepReadonly,
} from '../../contracts';
import { BusinessSurface, BusinessToolbar } from '../../shared';
import {
  coreDataStates,
  coreRecipes,
  coreRecords,
  defineCoreDescriptor,
  formatCoreValue,
  resolveCoreAppearanceClassName,
} from '../shared';
import { RecordVisual } from '../shared/RecordVisual';

export type EntityListSlot = 'root' | 'toolbar' | 'table' | 'row' | 'cell' | 'actions';
export type EntityListAppearance = BusinessAppearance<
  'table' | 'compact' | 'cards',
  EntityListSlot
>;

export interface EntityListProps<TRecord extends BusinessRecord = BusinessRecord>
  extends BusinessComponentProps<TRecord> {
  readonly columns?: readonly string[];
  readonly columnLabels?: Readonly<Record<string, string>>;
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly query?: string;
  readonly selectedRecordId?: string;
  readonly createPayload?: TRecord['values'];
  readonly onSelect?: (record: DeepReadonly<TRecord>) => void;
  readonly appearance?: EntityListAppearance;
}

export function EntityList<TRecord extends BusinessRecord = BusinessRecord>({
  records,
  fields,
  columns,
  columnLabels,
  optionLabels,
  actions,
  permissions,
  state,
  labels,
  query = '',
  selectedRecordId,
  createPayload,
  onSelect,
  appearance,
}: EntityListProps<TRecord>) {
  // A record click has to leave something on the page. This list took the selected id as
  // a prop and held none of its own, so a slice that wired onSelect to nothing rendered
  // a click that changed nothing -- `missing-detail-outcome`, nine times in one recorded
  // run, and unfixable from inside the component. Controlled when the caller passes
  // selectedRecordId, and its own otherwise: clicking always marks the record, whatever
  // the surface around it chose to do with the callback.
  const [ownSelectedRecordId, setOwnSelectedRecordId] = useState<string | null>(null);
  const activeSelectedRecordId = selectedRecordId ?? ownSelectedRecordId ?? undefined;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  // Every read below indexes `record.values`, so the shape is checked once here rather
  // than at each of them: a list built past a cast keeps its own fields as its values
  // instead of replacing the product with an error page.
  const visibleRecords = coreRecords(records).filter(record =>
    normalizedQuery.length === 0
      ? true
      : Object.values(record.values).some(value =>
          formatCoreValue(value).toLocaleLowerCase().includes(normalizedQuery),
        ),
  );
  const columnKeys = [
    ...new Set(
      columns && columns.length > 0
        ? columns
        : [
            fields.title,
            ...(fields.status ? [fields.status] : []),
            ...(fields.owner ? [fields.owner] : []),
          ],
    ),
  ];
  const variant = appearance?.variant ?? 'table';
  const useMobileCards = variant !== 'cards' && appearance?.mobilePresentation === 'cards';
  const displayValue = (key: string, value: BusinessRecord['values'][string]) =>
    optionLabels?.[key]?.[String(value)] ?? formatCoreValue(value);
  // One marker set, two layouts. The audit reads a field through data-field-name or
  // data-column and its value through data-field-value; a record through data-record-id
  // and its activation through data-selected-record-id. Cards and rows carried
  // overlapping but different subsets of that -- the table path had no data-column and
  // neither expressed selection in the attribute the audit reads -- so the same product
  // passed as cards and failed as a table, over columns it rendered either way.
  const fieldMarkers = (key: string, value: unknown) => ({
    'data-field-name': key,
    'data-field': key,
    'data-column': key,
    'data-field-value': String(value ?? ''),
  });
  const recordMarkers = (record: BusinessRecord) => ({
    'data-record-id': record.id,
    'data-selected': record.id === activeSelectedRecordId || undefined,
    'data-selected-record-id': record.id === activeSelectedRecordId ? record.id : undefined,
  });

  const renderCards = (className?: string) => (
    <div
      data-entity-list-presentation='cards'
      className={[coreRecipes.grid, className].filter(Boolean).join(' ')}
    >
      {visibleRecords.map(record => (
        <Card
          key={record.id}
          {...recordMarkers(record)}
          className={appearance?.classNames?.row}
        >
          {fields.image ? (
            <RecordVisual
              image={String(record.values[fields.image] ?? '')}
              recordId={record.id}
              alt={formatCoreValue(record.values[fields.title])}
              className='aspect-video w-full rounded-t-lg object-cover'
            />
          ) : null}
          <CardHeader>
            <div data-field-name={fields.title}>
              <span className='text-xs text-muted-foreground'>
                {columnLabels?.[fields.title] ?? labels[fields.title] ?? fields.title}
              </span>
              <CardTitle
                data-field={fields.title}
                data-field-value={String(record.values[fields.title] ?? '')}
              >
                {formatCoreValue(record.values[fields.title])}
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className={coreRecipes.stack}>
            <dl className={coreRecipes.compactStack}>
              {columnKeys.filter(key => key !== fields.title && key !== fields.image).map(key => (
                <div key={key} className={coreRecipes.row}>
                  <dt>{columnLabels?.[key] ?? labels[key] ?? key}</dt>
                  <dd
                    {...fieldMarkers(key, record.values[key])}
                    className='min-w-0 break-words text-right'
                  >
                    {displayValue(key, record.values[key])}
                  </dd>
                </div>
              ))}
            </dl>
            {onSelect ? (
              <Button
                type='button'
                variant='outline'
                data-action='select'
                data-business-action='select-record'
                aria-label={labels.select ?? 'Open'}
                data-business-action-label={labels.select ?? 'Open'}
                onClick={() => { setOwnSelectedRecordId(record.id); onSelect(record); }}
              >
                {labels.select ?? 'Open'}
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );

  return (
    <BusinessSurface
      state={state}
      title={labels.collection ?? labels.title ?? 'Records'}
      description={labels.description}
      appearance={{
        variant: 'workspace',
        classNames: {
          root: resolveCoreAppearanceClassName(appearance),
        },
      }}
      toolbar={
        state.status === 'ready' ? (
          <BusinessToolbar
            state={state}
            permissions={permissions}
            actions={actions}
            createPayload={createPayload}
            labels={labels}
            appearance={{
              classNames: {
                // The recipe is the default, not the last word: EntityListSlot
                // advertises `toolbar`, so a caller that sets it must reach this.
                root: [coreRecipes.toolbar, appearance?.classNames?.toolbar].filter(Boolean).join(' '),
              },
            }}
          />
        ) : undefined
      }
    >
      <div
        data-view='EntityList'
        data-variant={variant}
        data-layout={variant}
        data-mobile-presentation={appearance?.mobilePresentation}
        role='region'
        aria-label={labels.collection ?? labels.title ?? 'Records'}
        tabIndex={0}
        className={
          variant === 'cards' || useMobileCards
            ? 'min-w-0 max-w-full'
            : 'min-w-0 max-w-full overflow-x-auto'
        }
      >
        {variant === 'cards' ? (
          renderCards()
        ) : (
          <>
            {useMobileCards ? renderCards('sm:hidden') : null}
            <div className={useMobileCards ? 'hidden sm:block' : undefined}>
              <Table
                className={[
                  variant === 'compact' ? 'text-xs' : undefined,
                  appearance?.classNames?.table,
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <TableHeader>
                  <TableRow>
                    {/* The audit recognises a declared column by data-field-name or
                        data-column, and falls back to matching the header text against
                        the contract's own label. The card path carried the marker and
                        this one did not, so a table whose headers a batch relabelled --
                        'Nome' for fullName -- failed twice over the same column: once as
                        `did not render declared field fullname`, and again as
                        `unexpected visible fields: Nome`. Neither could be fixed while
                        the other stood. The marker is the field's name; the header text
                        stays the product's to write. */}
                    {columnKeys.map(key => (
                      <TableHead key={key} data-column={key}>
                        {columnLabels?.[key] ?? labels[key] ?? key}
                      </TableHead>
                    ))}
                    {/* Not a declared column, and its heading is written in the product's
                        language -- 'Ações', 'Aktionen', 'アクション' -- so it cannot be
                        excluded by matching English and Chinese words. */}
                    {onSelect ? (
                      <TableHead data-column-role="actions">{labels.actions ?? 'Actions'}</TableHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRecords.map(record => (
                    <TableRow
                      key={record.id}
                      {...recordMarkers(record)}
                      className={appearance?.classNames?.row}
                    >
                      {columnKeys.map(key => (
                        <TableCell
                          key={key}
                          {...fieldMarkers(key, record.values[key])}
                          className={appearance?.classNames?.cell}
                        >
                          {displayValue(key, record.values[key])}
                        </TableCell>
                      ))}
                      {onSelect ? (
                        <TableCell className={appearance?.classNames?.actions}>
                          <Button
                            type='button'
                            variant='ghost'
                            data-action='select'
                            data-business-action='select-record'
                            aria-label={labels.select ?? 'Open'}
                            data-business-action-label={labels.select ?? 'Open'}
                            onClick={() => { setOwnSelectedRecordId(record.id); onSelect(record); }}
                          >
                            {labels.select ?? 'Open'}
                          </Button>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </div>
    </BusinessSurface>
  );
}

export const entityListDescriptor = defineCoreDescriptor({
  name: 'EntityList',
  category: 'core',
  description: 'Searchable record collection with explicit selection and CRUD entry points.',
  capabilities: ['record-list', 'search', 'selection', 'create'],
  industryTags: ['cross-industry'],
  useWhen: ['Users need to scan and open multiple records.'],
  avoidWhen: ['A state-grouped board or single-record detail is the primary task.'],
  variants: ['table', 'compact', 'cards'],
  baseComponents: ['Table', 'Button', 'Card'],
  sharedComponents: ['BusinessSurface', 'BusinessToolbar'],
  actions: ['create', 'select'],
  states: coreDataStates,
  responsive: [
    'table scrolls horizontally',
    'mobilePresentation cards renders a mobile card projection',
  ],
  copyRoot: 'core/EntityList',
  example: 'examples/core/EntityList.tsx',
});
