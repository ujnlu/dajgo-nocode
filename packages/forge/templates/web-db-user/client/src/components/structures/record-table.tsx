// A list of records that stops being a table where a table cannot fit.
//
// The brief has said this in prose since it was written -- 「Dense tables become
// prioritized rows or cards, secondary actions move into an overflow menu」 and 「In
// neither does a core field or action require horizontal scroll to reach」 -- and
// delivered products keep shipping the wide table anyway. An acceptance review of a
// contract console scored it 「移动端应将合同与资产宽表改为关键字段卡片或冻结操作列，
// 减少横向滚动」, and the same sentence has been written about enough products that
// prose is evidently not the instrument. A component is.
//
// So the decision is made once, here, rather than asked of every page:
//
//   - At `md` and up it is a real `<table>` of `th`/`td`. That is the right control for a
//     dense comparison, it is what the brief's own structure rule asks for, and browser QA
//     reads its header cells.
//   - Below `md` each record is a card: the identifying field as its heading, then every
//     column as its own 「label — value」 line, then the row's commands. No horizontal
//     scroll, because there is no row to scroll — and nothing dropped to achieve that.
//
// Both halves render the *same* markers, so a page does not change what QA can see by
// changing viewport: `data-record-id` and `recordEntryProps` on the entry control,
// `data-field-name`/`data-field-value` on every cell. A card that dropped them would make
// every field-level check pass on desktop and fail on a phone, which is the shape of
// finding this component exists to stop producing.
//
// What it does not do is decide *which* columns matter, and it no longer decides *how
// many* either. `columns` is the page's -- `viewColumns(viewId)` where the contract named
// them -- and both readings draw all of them. The narrow one used to keep the first three,
// which an acceptance review filed as a defect in the word that matters: 「the 390px patient
// table **silently** removes core name/date/doctor columns」. Ordering is a business fact the
// contract carries; *priority* is one it does not, and a renderer that invents it drops the
// column people came to read. See `record-table-plan.ts`.

import type { ReactNode } from 'react';
import { fieldProps, recordEntryProps } from '@/business';
import type { DomainRecord } from '@/business';
import { cn } from '@/lib/utils';
import {
  recordCellFallback, recordCellProps, recordTableReadings,
} from './record-table-plan';

export type RecordColumn = {
  /** The field name. Both readings mark their cell with it. */
  readonly field: string;
  /** The column heading, and the card's label for the same value. */
  readonly label: string;
  readonly render?: (record: DomainRecord) => ReactNode;
  /** Right-align a measure. Numbers read wrong against a left edge in a dense table. */
  readonly numeric?: boolean;
};

export type RecordTableProps = {
  readonly columns: readonly RecordColumn[];
  readonly records: readonly DomainRecord[];
  /** The heading of each card and the first cell of each row — usually the primary field. */
  readonly title: (record: DomainRecord) => ReactNode;
  readonly titleLabel?: string;
  /** The field name behind `title`, so its cell is marked like every other. */
  readonly titleField?: string;
  /** Opening the record. Attached to the entry control in both readings. */
  readonly onSelect?: (record: DomainRecord) => void;
  /** The row's commands. Rendered in a trailing cell wide, and under the card narrow. */
  readonly actions?: (record: DomainRecord) => ReactNode;
  readonly empty?: ReactNode;
  readonly className?: string;
};

function cellValue(column: RecordColumn, record: DomainRecord): ReactNode {
  if (column.render) return column.render(record);
  const value = record[column.field];
  return recordCellFallback(value) ?? String(value);
}

export function RecordTable({
  columns, records, title, titleLabel, titleField, onSelect, actions, empty, className,
}: RecordTableProps) {
  if (records.length === 0) return <>{empty ?? null}</>;
  // Both readings, from one function. See `record-table-plan.ts` for why that is the
  // property worth holding rather than the markup.
  const { wide, narrow } = recordTableReadings(columns);
  const byField = new Map(columns.map(column => [column.field, column]));
  const entry = (record: DomainRecord) => (onSelect
    ? (
      <button
        type="button"
        onClick={() => onSelect(record)}
        className="text-start font-medium underline-offset-4 hover:underline"
      >
        {title(record)}
      </button>
    )
    : <span className="font-medium">{title(record)}</span>);

  return (
    <div className={className}>
      {/* Wide: the dense comparison. `hidden md:block` rather than a media query in CSS so
          the two readings are one component and cannot drift apart. */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b">
              <th scope="col" className="px-3 py-2 text-start font-medium text-muted-foreground">
                {titleLabel ?? ''}
              </th>
              {wide.map(column => (
                <th
                  key={column.field}
                  scope="col"
                  className={cn('px-3 py-2 font-medium text-muted-foreground',
                    column.numeric ? 'text-end' : 'text-start')}
                >
                  {column.label}
                </th>
              ))}
              {actions ? <th scope="col" data-column-role="actions" className="px-3 py-2 text-end font-medium text-muted-foreground" /> : null}
            </tr>
          </thead>
          <tbody>
            {records.map(record => (
              <tr key={record.id} className="border-b last:border-b-0">
                <td className="px-3 py-2" {...recordEntryProps(record.id)}>
                  <span {...recordCellProps(titleField ?? '')}>{entry(record)}</span>
                </td>
                {wide.map(column => (
                  <td
                    key={column.field}
                    className={cn('px-3 py-2', column.numeric ? 'text-end tabular-nums' : '')}
                    {...recordCellProps(column.field)}
                  >
                    {cellValue(byField.get(column.field) ?? column, record)}
                  </td>
                ))}
                {actions ? <td className="px-3 py-2 text-end">{actions(record)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Narrow: one card per record. The identifying value, every declared column, and
          the commands — all reachable without a horizontal gesture. */}
      <ul className="space-y-2 md:hidden">
        {records.map(record => (
          <li key={record.id} className="rounded-lg border bg-card p-3">
            <div {...recordEntryProps(record.id)}>
              <span className="text-base" {...recordCellProps(titleField ?? '')}>{entry(record)}</span>
            </div>
            <dl className="mt-2 space-y-1 text-sm">
              {narrow.map(column => (
                <div key={column.field} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground" {...fieldProps(column.field)}>{column.label}</dt>
                  <dd
                    className={cn('text-end', column.numeric ? 'tabular-nums' : '')}
                    {...recordCellProps(column.field)}
                  >
                    {cellValue(byField.get(column.field) ?? column, record)}
                  </dd>
                </div>
              ))}
            </dl>
            {/* Under the card, not behind an overflow menu: the next authorized action is
                the one thing the brief asks to stay visible at 390px. */}
            {actions ? <div className="mt-3 flex flex-wrap gap-2">{actions(record)}</div> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
