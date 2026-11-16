import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessValue,
} from "../contracts";

export type OperationalFamily =
  | "queue"
  | "timeline"
  | "graph"
  | "analytics"
  | "schedule"
  | "composite";

export type OperationalActionId =
  | "accept"
  | "acknowledge"
  | "advance"
  | "approve"
  | "assign"
  | "commit"
  | "escalate"
  | "move"
  | "open"
  | "pause"
  | "promote"
  | "publish"
  | "reject"
  | "renew"
  | "retry"
  | "route"
  | "select"
  | "select-scenario"
  | "update"
  | "update-quote";

interface OperationalBaseActionPayload<TAction extends OperationalActionId> {
  readonly actionId: TAction;
  readonly itemId: string;
  readonly expectedState?: string;
}

interface OperationalTargetActionPayload<
  TAction extends "assign" | "route",
> extends OperationalBaseActionPayload<TAction> {
  readonly targetId: string;
}

interface OperationalMoveActionPayload
  extends OperationalBaseActionPayload<"move"> {
  readonly expectedStart: string;
  readonly start: string;
  readonly end: string;
  readonly resourceId: string;
  readonly targetResourceId: string;
}

interface OperationalChangeActionPayload<
  TAction extends "update" | "update-quote",
> extends OperationalBaseActionPayload<TAction> {
  readonly changes: readonly OperationalCompositeField[];
}

export interface OperationalActionPayloadMap {
  readonly accept: OperationalBaseActionPayload<"accept">;
  readonly acknowledge: OperationalBaseActionPayload<"acknowledge">;
  readonly advance: OperationalBaseActionPayload<"advance">;
  readonly approve: OperationalBaseActionPayload<"approve">;
  readonly assign: OperationalTargetActionPayload<"assign">;
  readonly commit: OperationalBaseActionPayload<"commit">;
  readonly escalate: OperationalBaseActionPayload<"escalate">;
  readonly move: OperationalMoveActionPayload;
  readonly open: OperationalBaseActionPayload<"open">;
  readonly pause: OperationalBaseActionPayload<"pause">;
  readonly promote: OperationalBaseActionPayload<"promote">;
  readonly publish: OperationalBaseActionPayload<"publish">;
  readonly reject: OperationalBaseActionPayload<"reject">;
  readonly renew: OperationalBaseActionPayload<"renew">;
  readonly retry: OperationalBaseActionPayload<"retry">;
  readonly route: OperationalTargetActionPayload<"route">;
  readonly select: OperationalBaseActionPayload<"select">;
  readonly "select-scenario": OperationalBaseActionPayload<"select-scenario">;
  readonly update: OperationalChangeActionPayload<"update">;
  readonly "update-quote": OperationalChangeActionPayload<"update-quote">;
}

export type OperationalActionPayload<
  TAction extends OperationalActionId = OperationalActionId,
> = OperationalActionPayloadMap[TAction];

export type OperationalActionPayloads<
  TAction extends OperationalActionId = OperationalActionId,
> = Readonly<Pick<OperationalActionPayloadMap, TAction>>;

export interface OperationalPermissions<
  TAction extends OperationalActionId = OperationalActionId,
> {
  readonly canCreate: boolean;
  readonly canUpdate: boolean;
  readonly canDelete: boolean;
  readonly actions?: Readonly<Partial<Record<TAction, boolean>>>;
}

export interface OperationalActions<
  TAction extends OperationalActionId = OperationalActionId,
> {
  readonly custom?: Readonly<
    Partial<{
      [TKey in TAction]: (
        payload: OperationalActionPayloadMap[TKey],
      ) => void;
    }>
  >;
}

export interface OperationalActionFacts {
  readonly itemId: string;
  readonly expectedState?: string;
  readonly targetId?: string;
  readonly expectedStart?: string;
  readonly start?: string;
  readonly end?: string;
  readonly resourceId?: string;
  readonly targetResourceId?: string;
  readonly changes?: readonly OperationalCompositeField[];
}

type OperationalPayloadBuilder<TAction extends OperationalActionId> = (
  facts: OperationalActionFacts,
) => OperationalActionPayloadMap[TAction] | undefined;

function baseActionPayload<TAction extends OperationalActionId>(
  actionId: TAction,
  facts: OperationalActionFacts,
): OperationalBaseActionPayload<TAction> {
  return {
    actionId,
    itemId: facts.itemId,
    expectedState: facts.expectedState,
  };
}

const operationalPayloadBuilders: {
  readonly [TAction in OperationalActionId]: OperationalPayloadBuilder<TAction>;
} = {
  accept: (facts) => baseActionPayload("accept", facts),
  acknowledge: (facts) => baseActionPayload("acknowledge", facts),
  advance: (facts) => baseActionPayload("advance", facts),
  approve: (facts) => baseActionPayload("approve", facts),
  assign: (facts) =>
    facts.targetId === undefined
      ? undefined
      : { ...baseActionPayload("assign", facts), targetId: facts.targetId },
  commit: (facts) => baseActionPayload("commit", facts),
  escalate: (facts) => baseActionPayload("escalate", facts),
  move: (facts) =>
    facts.expectedStart === undefined ||
    facts.start === undefined ||
    facts.end === undefined ||
    facts.resourceId === undefined ||
    facts.targetResourceId === undefined
      ? undefined
      : {
          ...baseActionPayload("move", facts),
          expectedStart: facts.expectedStart,
          start: facts.start,
          end: facts.end,
          resourceId: facts.resourceId,
          targetResourceId: facts.targetResourceId,
        },
  open: (facts) => baseActionPayload("open", facts),
  pause: (facts) => baseActionPayload("pause", facts),
  promote: (facts) => baseActionPayload("promote", facts),
  publish: (facts) => baseActionPayload("publish", facts),
  reject: (facts) => baseActionPayload("reject", facts),
  renew: (facts) => baseActionPayload("renew", facts),
  retry: (facts) => baseActionPayload("retry", facts),
  route: (facts) =>
    facts.targetId === undefined
      ? undefined
      : { ...baseActionPayload("route", facts), targetId: facts.targetId },
  select: (facts) => baseActionPayload("select", facts),
  "select-scenario": (facts) =>
    baseActionPayload("select-scenario", facts),
  update: (facts) =>
    facts.changes === undefined || facts.changes.length === 0
      ? undefined
      : { ...baseActionPayload("update", facts), changes: facts.changes },
  "update-quote": (facts) =>
    facts.changes === undefined || facts.changes.length === 0
      ? undefined
      : {
          ...baseActionPayload("update-quote", facts),
          changes: facts.changes,
        },
};

export function createOperationalActionPayload<
  TAction extends OperationalActionId,
>(
  actionId: TAction,
  facts: OperationalActionFacts,
): OperationalActionPayload<TAction> | undefined {
  const builder: OperationalPayloadBuilder<TAction> =
    operationalPayloadBuilders[actionId];
  return builder(facts);
}

export function dispatchOperationalAction<
  TAction extends OperationalActionId,
>(
  actions: OperationalActions<TAction>,
  actionId: TAction,
  payload: OperationalActionPayload<TAction>,
): void {
  const callback = actions.custom?.[actionId];
  callback?.(payload);
}

export type OperationalSlot =
  | "root"
  | "collection"
  | "item"
  | "heading"
  | "status"
  | "metadata"
  | "actions";

export type OperationalQueueVariant = "inbox" | "board";
export type OperationalTimelineVariant = "stream" | "compact";
export type OperationalGraphVariant = "network" | "hierarchy";
export type OperationalAnalyticsVariant = "scorecards" | "comparison";
export type OperationalScheduleVariant = "timeline" | "matrix";
export type OperationalCompositeVariant = "summary" | "workspace";

export type OperationalQueueAppearance = BusinessAppearance<
  OperationalQueueVariant,
  OperationalSlot
>;
export type OperationalTimelineAppearance = BusinessAppearance<
  OperationalTimelineVariant,
  OperationalSlot
>;
export type OperationalGraphAppearance = BusinessAppearance<
  OperationalGraphVariant,
  OperationalSlot
>;
export type OperationalAnalyticsAppearance = BusinessAppearance<
  OperationalAnalyticsVariant,
  OperationalSlot
>;
export type OperationalScheduleAppearance = BusinessAppearance<
  OperationalScheduleVariant,
  OperationalSlot
>;
export type OperationalCompositeAppearance = BusinessAppearance<
  OperationalCompositeVariant,
  OperationalSlot
>;

export interface OperationalQueueItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly description?: string;
  readonly ownerId?: string;
  readonly teamId?: string;
  readonly actionTargetId?: string;
}

export interface OperationalTimelineEvent {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly occurredAt: string;
  readonly description?: string;
  readonly actorId?: string;
}

export interface OperationalGraphNode {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly description?: string;
}

export interface OperationalGraphEdge {
  readonly id: string;
  readonly sourceId: string;
  readonly targetId: string;
  readonly label?: string;
}

export interface OperationalMetric {
  readonly id: string;
  readonly label: string;
  readonly value: BusinessValue;
  readonly status?: string;
  readonly description?: string;
}

export interface OperationalScheduleEntry {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly start: string;
  readonly end: string;
  readonly resourceId?: string;
  readonly resourceLabel?: string;
  readonly proposedStart?: string;
  readonly proposedEnd?: string;
  readonly proposedResourceId?: string;
  readonly proposedResourceLabel?: string;
}

export interface OperationalCompositeField {
  readonly id: string;
  readonly label: string;
  readonly value: BusinessValue;
}

export interface OperationalCompositeRecord {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly description?: string;
  readonly ownerId?: string;
  readonly teamId?: string;
  readonly fields: readonly OperationalCompositeField[];
  readonly proposedFields?: readonly OperationalCompositeField[];
}

interface OperationalBaseProps<
  TAction extends OperationalActionId,
> {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly permissions: OperationalPermissions<TAction>;
  readonly actions?: OperationalActions<TAction>;
}

export interface OperationalQueueViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly items: readonly OperationalQueueItem[];
  readonly appearance?: OperationalQueueAppearance;
}

export interface OperationalTimelineViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly events: readonly OperationalTimelineEvent[];
  readonly appearance?: OperationalTimelineAppearance;
}

export interface OperationalGraphViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly nodes: readonly OperationalGraphNode[];
  readonly edges: readonly OperationalGraphEdge[];
  readonly appearance?: OperationalGraphAppearance;
}

export interface OperationalAnalyticsViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly metrics: readonly OperationalMetric[];
  readonly appearance?: OperationalAnalyticsAppearance;
}

export interface OperationalScheduleViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly entries: readonly OperationalScheduleEntry[];
  readonly appearance?: OperationalScheduleAppearance;
}

export interface OperationalCompositeViewProps<
  TAction extends OperationalActionId = OperationalActionId,
> extends OperationalBaseProps<TAction> {
  readonly record: OperationalCompositeRecord;
  readonly appearance?: OperationalCompositeAppearance;
}
