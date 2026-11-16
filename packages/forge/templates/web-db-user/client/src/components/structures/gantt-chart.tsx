// Bars on a time axis, positioned by date.
//
// This is the one the old library most conspicuously did not have. `GanttView`
// rendered three native tags and no chart: a shared frame, one card per record, and a
// coloured div of fixed width. Nothing in it was a function of a date.
//
// What makes a Gantt a Gantt is the arithmetic, and the arithmetic has the failure
// modes. A single-day task in a single-day range divides by zero. A task that starts
// before the window or ends after it must clamp rather than overflow, or one outlier
// silently rescales every other bar to invisibility. Ticks have to land on real
// boundaries, not on `range / 7`. Presentation only: no permissions, no transitions.

import { useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type GanttTask = {
  readonly id: string;
  readonly label: string;
  readonly start: Date | number | string;
  readonly end: Date | number | string;
  /** Any Tailwind background class; defaults to the primary accent. */
  readonly barClassName?: string;
};

export type GanttChartProps = {
  readonly tasks: readonly GanttTask[];
  /** Window to draw. Defaults to the span the tasks themselves cover. */
  readonly from?: Date | number | string;
  readonly to?: Date | number | string;
  readonly ticks?: number;
  readonly formatTick?: (date: Date) => string;
  readonly renderLabel?: (task: GanttTask) => ReactNode;
  readonly onSelect?: (task: GanttTask) => void;
  readonly emptyLabel?: string;
  readonly className?: string;
};

const DAY = 86_400_000;

function time(value: Date | number | string): number {
  const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function GanttChart({
  tasks, from, to, ticks = 6, formatTick, renderLabel, onSelect,
  emptyLabel = 'No dated records to place on a timeline.', className,
}: GanttChartProps) {
  const rows = useMemo(() => tasks
    .map(task => ({ task, start: time(task.start), end: time(task.end) }))
    .filter(row => Number.isFinite(row.start) && Number.isFinite(row.end))
    .map(row => (row.end < row.start ? { ...row, end: row.start } : row)), [tasks]);

  const window = useMemo(() => {
    const explicitFrom = from === undefined ? Number.NaN : time(from);
    const explicitTo = to === undefined ? Number.NaN : time(to);
    const min = Number.isFinite(explicitFrom)
      ? explicitFrom
      : Math.min(...rows.map(row => row.start));
    const max = Number.isFinite(explicitTo) ? explicitTo : Math.max(...rows.map(row => row.end));
    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    // A window of zero width divides by zero and every bar becomes NaN% wide. One day
    // is the smallest span that still reads as a duration.
    return max - min < DAY ? { min, max: min + DAY } : { min, max };
  }, [rows, from, to]);

  if (rows.length === 0 || !window) {
    return <p className={cn('py-8 text-center text-sm text-muted-foreground', className)}>{emptyLabel}</p>;
  }

  const span = window.max - window.min;
  const format = formatTick ?? ((date: Date) => date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  const axis = Array.from({ length: Math.max(2, ticks) }, (_, index) => {
    const at = window.min + (span * index) / (Math.max(2, ticks) - 1);
    return { at, label: format(new Date(at)) };
  });

  return (
    <div className={cn('w-full overflow-x-auto', className)}>
      <div className="min-w-[36rem]">
        <div className="mb-2 flex justify-between border-b pb-1 text-xs text-muted-foreground">
          {axis.map(tick => <span key={tick.at} className="tabular-nums">{tick.label}</span>)}
        </div>
        <ul className="space-y-2">
          {rows.map(({ task, start, end }) => {
            // Clamped, not just scaled: a task reaching outside the window would
            // otherwise render a bar wider than its track and push the layout.
            //
            // Named for the *axis* rather than for a side of the screen: the window's own
            // start is the right-hand edge under `dir="rtl"`, so this pair is offset and
            // reach along the axis whichever way the page reads.
            const startAt = Math.min(100, Math.max(0, ((start - window.min) / span) * 100));
            const endAt = Math.min(100, Math.max(0, ((end - window.min) / span) * 100));
            // A percentage floor cannot guarantee a pixel minimum, and this one did not:
            // measured on a real timeline, a one-day booking inside a two-month window
            // came out 1.5% == 16px wide at 390, 768 and 1440 alike — a `<button>` below
            // the 24x24 CSS-pixel minimum WCAG 2.5.8 asks of a pointer target, and the
            // only handle the row offers. The floor belongs in the same unit as the
            // target size, so it is expressed in CSS below; this stays as the visual
            // floor for the ordinary case.
            const width = Math.max(1.5, endAt - startAt);
            return (
              <li
                key={task.id}
                data-record-id={task.id}
                className="grid grid-cols-[10rem_1fr] items-center gap-3"
              >
                <span className="truncate text-sm">{renderLabel ? renderLabel(task) : task.label}</span>
                <div className="relative h-6 rounded-md bg-muted">
                  <button
                    type="button"
                    disabled={!onSelect}
                    onClick={() => onSelect?.(task)}
                    title={task.label}
                    // The bar carries no text, so it carries its name here — otherwise a
                    // bar that is only a coloured rectangle is a button with no
                    // accessible name at all.
                    aria-label={task.label}
                    // `max()` floors the bar at 1.5rem == 24px whatever the window
                    // span; `min()` on the offset keeps a floored bar inside its track
                    // instead of hanging past the axis — which the bare offset did
                    // even before the floor, for any task ending on the window's own max.
                    //
                    // `insetInlineStart`, not `left`. `left` measures from the physical
                    // left edge while the axis above is a flex row that reverses under
                    // `dir="rtl"` — so an Arabic console drew its ticks newest-on-the-left
                    // and its bars newest-on-the-right, and every bar sat under the wrong
                    // date. Measured on a delivered 12-row audit timeline: the earliest
                    // record's bar rendered at the far left, under the window's *latest*
                    // tick. The logical property is the only thing here that follows the
                    // axis; the percentages themselves are direction-free.
                    style={{
                      insetInlineStart: `min(${startAt}%, calc(100% - max(${width}%, 1.5rem)))`,
                      width: `max(${width}%, 1.5rem)`,
                    }}
                    className={cn(
                      'absolute inset-y-0 rounded-md',
                      task.barClassName ?? 'bg-primary',
                      onSelect ? 'cursor-pointer hover:opacity-90' : 'cursor-default',
                    )}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
