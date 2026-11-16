import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessFieldMap,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreRecipes,
  coreRecords,
  formatCoreValue,
  groupRecordsByField,
  resolveCoreAppearanceClassName,
} from "../shared";

export { kanbanBoardDescriptor } from "./descriptor";

export interface KanbanFields extends BusinessFieldMap {
  readonly status: string;
}
export interface KanbanTransitionPayload {
  readonly transitionId: string;
  readonly recordId: string;
  readonly from: string;
  readonly to: string;
}
export interface KanbanActionPayloads {
  readonly transition: KanbanTransitionPayload;
}
export interface KanbanColumn {
  readonly id: string;
  readonly label: string;
}
export interface KanbanTransition {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly requiredFields?: readonly string[];
}
export type KanbanBoardSlot = "root" | "board" | "lane" | "card" | "actions";
export type KanbanBoardAppearance = BusinessAppearance<
  "default" | "compact" | "swimlane",
  KanbanBoardSlot
>;
export interface KanbanBoardProps
  extends BusinessComponentProps<
    BusinessRecord,
    KanbanFields,
    "default" | "compact" | "swimlane",
    KanbanBoardSlot,
    KanbanActionPayloads
  > {
  readonly columns: readonly KanbanColumn[];
  readonly transitions: readonly KanbanTransition[];
  readonly cardFields?: readonly string[];
  readonly fieldLabels?: Readonly<Record<string, string>>;
  readonly optionLabels?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly appearance?: KanbanBoardAppearance;
}

export function kanbanLaneClassName(
  variant: NonNullable<KanbanBoardAppearance["variant"]>,
): string {
  return variant === "compact"
    ? "grid min-w-0 content-start gap-2"
    : coreRecipes.lane;
}

export function KanbanBoard({
  records: suppliedRecords,
  fields,
  actions,
  permissions,
  state,
  labels,
  columns,
  transitions,
  cardFields = [],
  fieldLabels = {},
  optionLabels = {},
  appearance,
}: KanbanBoardProps) {
  const records = coreRecords(suppliedRecords);
  const groups = groupRecordsByField(records, fields.status);
  const variant = appearance?.variant ?? "default";
  const boardClassName =
    variant === "compact"
      ? "grid min-w-0 grid-cols-1 gap-2 overflow-x-hidden sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5"
      : variant === "swimlane"
        ? "grid min-w-0 auto-cols-[minmax(20rem,1fr)] grid-flow-col gap-6 overflow-x-auto"
        : coreRecipes.board;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Board"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div
        data-view="KanbanBoard"
        data-variant={variant}
        data-layout={variant}
        role="region"
        aria-label={labels.collection ?? labels.title ?? "Board"}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End PageUp PageDown"
        tabIndex={0}
        onKeyDown={(event) => {
          const board = event.currentTarget;
          const maxScrollLeft = Math.max(0, board.scrollWidth - board.clientWidth);
          if (maxScrollLeft === 0) return;
          const step = Math.max(160, Math.round(board.clientWidth * 0.8));
          let nextScrollLeft: number | null = null;
          if (event.key === "Home") nextScrollLeft = 0;
          else if (event.key === "End") nextScrollLeft = maxScrollLeft;
          else if (event.key === "ArrowLeft" || event.key === "PageUp") {
            nextScrollLeft = Math.max(0, board.scrollLeft - step);
          } else if (event.key === "ArrowRight" || event.key === "PageDown") {
            nextScrollLeft = Math.min(maxScrollLeft, board.scrollLeft + step);
          }
          if (nextScrollLeft === null) return;
          event.preventDefault();
          board.scrollLeft = nextScrollLeft;
        }}
        className={[
          "min-w-0 max-w-full overflow-x-auto max-sm:auto-cols-auto max-sm:grid-flow-row",
          appearance?.classNames?.board ?? boardClassName,
        ].join(" ")}
      >
        {columns.map((column) => (
          <section
            key={column.id}
            aria-label={column.label}
            data-column-id={column.id}
            className={appearance?.classNames?.lane ?? kanbanLaneClassName(variant)}
          >
            {/* The status field, named where a board actually renders it. A board draws
                that field by position — the state a record is in is the column it sits in,
                and the card below deliberately drops it from `cardFields` rather than
                printing its own column heading on itself. So the field was on screen six
                times over and no node said which field it was, and every consumer reading
                structure rather than pixels reported the board as not rendering it.
                The term is the column, the value is the state's own label. */}
            <header className={coreRecipes.row}>
              <h3
                className={`${coreRecipes.heading} min-w-0 break-words`}
                {...(fields.status ? { "data-field-name": fields.status } : {})}
              >
                {column.label}
              </h3>
              <Badge className="shrink-0" variant="secondary">
                {groups.get(column.id)?.length ?? 0}
              </Badge>
            </header>
            {(groups.get(column.id) ?? []).map((record) => {
              const availableTransitions = transitions.filter(
                (transition) =>
                  transition.from === column.id &&
                  (transition.requiredFields ?? []).every((field) => {
                    const value = record.values[field];
                    return value !== null && value !== undefined && value !== "";
                  }),
              );
              return (
                <Card
                  key={record.id}
                  data-record-id={record.id}
                  data-state-field={fields.status}
                  data-field-value={String(record.values[fields.status] ?? "")}
                  className={appearance?.classNames?.card}
                >
                  <CardHeader>
                    <CardTitle>{formatCoreValue(record.values[fields.title])}</CardTitle>
                  </CardHeader>
                  {cardFields.length > 0 ? (
                    <CardContent className="grid gap-2 pb-3 pt-0 text-xs">
                      <dl className="grid gap-1.5">
                        {cardFields
                          .filter(field => field !== fields.title && field !== fields.status)
                          .slice(0, 3)
                          .map(field => (
                            <div key={field} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-2">
                              <dt className="text-muted-foreground">{fieldLabels[field] ?? field}</dt>
                              <dd className="truncate font-medium">
                                {optionLabels[field]?.[String(record.values[field] ?? '')]
                                  ?? formatCoreValue(record.values[field])}
                              </dd>
                            </div>
                          ))}
                      </dl>
                    </CardContent>
                  ) : null}
                  {availableTransitions.length > 0 ? (
                    <CardContent className={appearance?.classNames?.actions}>
                      {availableTransitions.map((transition) =>
                        permissions.actions?.transition &&
                        actions?.custom?.transition ? (
                          <Button
                            key={transition.id}
                            type="button"
                            size="sm"
                            variant="outline"
                            data-action="transition"
                            data-business-action="transition"
                            data-business-action-label={transition.label}
                            data-transition-to={transition.to}
                            onClick={() =>
                              actions.custom?.transition?.({
                                transitionId: transition.id,
                                recordId: record.id,
                                from: transition.from,
                                to: transition.to,
                              })
                            }
                          >
                            {transition.label}
                          </Button>
                        ) : null,
                      )}
                    </CardContent>
                  ) : null}
                </Card>
              );
            })}
          </section>
        ))}
      </div>
    </BusinessSurface>
  );
}
