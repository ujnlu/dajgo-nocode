// The third state every one of these surfaces has and none of them drew.
//
// `useRecords` returns `{data, isPending}`, and `isPending` was read in exactly one place
// — to keep the empty state from flashing before data arrived. So while a request was in
// flight a list rendered its header over an empty body, a dashboard card showed a count of
// 0, and a detail page showed "pick a record" over a list with nothing in it. Every one of
// those is indistinguishable from the *loaded* empty result, which is the actual problem:
// a reader cannot tell "still coming" from "there is nothing", and the two call for
// opposite reactions.
//
// `Skeleton` has shipped in `@/components/ui` from the first scaffold and nothing had ever
// imported it.
//
// Deliberately textless. The inert-control gate reads leaf elements whose *text* looks
// like a command, and an empty pulsing div has none — a loading state that said 「加载中」
// would be one more string for that check to weigh, and one more thing to translate for
// every locale this template ships into. Shape carries this meaning better than words.
import { Skeleton } from '@/components/ui/skeleton';
import { TableCell, TableRow } from '@/components/ui/table';

// Widths vary per line so the block reads as text rather than as a progress bar. Fixed
// per index, not random: this renders during a request and must not reflow on re-render.
const WIDTHS = ['w-3/4', 'w-1/2', 'w-5/6', 'w-2/3', 'w-4/5', 'w-1/3'];

export function LoadingLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={className ?? 'space-y-3'} aria-busy="true">
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={`h-4 ${WIDTHS[index % WIDTHS.length]}`} />
      ))}
    </div>
  );
}

// A table's loading state has to be table rows, not a block over the table: a `<div>`
// between `<tbody>` and `<tr>` is invalid markup that browsers hoist out of the table,
// which drops the skeleton above the header instead of inside the body.
export function LoadingRows({ columns, rows = 3 }: { columns: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, row) => (
        <TableRow key={row} aria-busy="true">
          {Array.from({ length: Math.max(columns, 1) }, (_, column) => (
            <TableCell key={column}>
              <Skeleton className={`h-4 ${WIDTHS[(row + column) % WIDTHS.length]}`} />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}
