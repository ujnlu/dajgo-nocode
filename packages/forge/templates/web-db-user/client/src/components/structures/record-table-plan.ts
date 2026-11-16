// Which cells each of `RecordTable`'s two readings draws, and what marks them.
//
// Extracted from `record-table.tsx` for the reason the folder's other two plain-`.ts`
// files were (`date-control.ts`, `upload-signature.ts`): a `.tsx` importing react and a
// path alias cannot be loaded by a test runner, and the property worth pinning here is not
// how the markup looks.
//
// It is that the two readings say the same thing about the same record. A card that drew
// the fields and dropped `data-field-value` would pass every field-level browser check on
// a desktop viewport and fail all of them at 390px -- and the finding would read as a
// mobile layout defect rather than as a missing attribute. Deriving both readings from one
// function means they cannot enumerate different sets, or mark them differently, by
// accident.

export type RecordTableColumn = {
  readonly field: string;
  readonly label: string;
  readonly numeric?: boolean;
};

export type PlannedCell = {
  readonly field: string;
  readonly label: string;
  readonly numeric: boolean;
};

/**
 * The columns each reading draws — the same ones, in the same order.
 *
 * The narrow reading used to be the first three: the card was the table with the columns
 * that "do not earn 390px" taken off the end. That is the behaviour an acceptance review
 * filed as a defect on a delivered clinical console, in the words the fix has to answer:
 * 「the 390px patient table **silently** removes core name/date/doctor columns」 — at 390px
 * the row kept its identifier and its actions, and the patient's name, date of birth, visit
 * date and doctor were simply gone. Not truncated visibly, not behind a control. Gone.
 *
 * The renderer cannot pick which three, and that was the real argument: priority is a
 * business fact, `viewColumns` carries the contract's order and nothing more, and a
 * component that guesses gets it wrong on exactly the products whose fourth column is the
 * one people read. So it stops guessing and keeps them all. The card has vertical room —
 * that is what makes it a card rather than a row — and one 「label — value」 line per column
 * costs a phone nothing it does not already have, which is the same conclusion the
 * renderer's own `record-table.tsx` reached from two independent reviews.
 *
 * The two readings therefore enumerate one list. `wide` and `narrow` stay separate names
 * because the call sites read better for it, and because a reading that one day *does*
 * differ then has one place to differ rather than two.
 */
export function recordTableReadings(
  columns: readonly RecordTableColumn[],
): { readonly wide: readonly PlannedCell[]; readonly narrow: readonly PlannedCell[] } {
  const cells = columns.map(column => ({
    field: column.field,
    label: column.label,
    numeric: column.numeric === true,
  }));
  return { wide: cells, narrow: cells };
}

/**
 * What marks a value cell, in both readings.
 *
 * One function rather than two spreads, so "the card carries the same markers as the row"
 * is true by construction instead of by review.
 */
export function recordCellProps(field: string) {
  return { 'data-field-value': field } as const;
}

/**
 * What a cell shows when the record has no value for it.
 *
 * An em dash, not an empty cell: a column nobody filled in and a column the product failed
 * to bind look identical when both are blank, and only one of them is a defect. `0` and
 * `false` are values — a falsy check here would blank the two numbers an operations
 * console cares most about.
 */
export function recordCellFallback(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? '—' : null;
}
