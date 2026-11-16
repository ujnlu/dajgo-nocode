import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import { resolveBatchBAppearanceClassName } from "../shared/batchB";
import { coreDataStates, defineCoreDescriptor } from "../shared/descriptor";

export interface ScheduleResource {
  readonly id: string;
  readonly label: string;
  readonly capacity?: number;
}

export interface ScheduleTimeSlot {
  readonly id: string;
  readonly label: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface ScheduleAllocation {
  readonly id: string;
  readonly resourceId: string;
  readonly slotId: string;
  readonly label: string;
  readonly units?: number;
}

export interface ResourceScheduleSelectionPayload {
  readonly resourceId: string;
  readonly slotId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly availability: "available" | "occupied" | "conflict";
  readonly allocationIds: readonly string[];
  readonly requestedUnits: number;
  readonly remainingCapacity: number;
}

export interface ResourceScheduleActionPayloads {
  readonly selectSlot: ResourceScheduleSelectionPayload;
}

export type ResourceScheduleWorkbenchViewSlot =
  | "root"
  | "matrix"
  | "resource"
  | "slot"
  | "legend";
export type ResourceScheduleWorkbenchViewAppearance = BusinessAppearance<
  "matrix" | "capacity" | "focus",
  ResourceScheduleWorkbenchViewSlot
>;

export interface ResourceScheduleWorkbenchViewProps {
  readonly resources: readonly ScheduleResource[];
  readonly slots: readonly ScheduleTimeSlot[];
  readonly allocations: readonly ScheduleAllocation[];
  readonly state: BusinessDataState;
  readonly permissions: BusinessPermissions<ResourceScheduleActionPayloads>;
  readonly actions?: BusinessActions<
    BusinessRecord,
    BusinessRecord["values"],
    {
      readonly recordId: string;
      readonly values: Partial<BusinessRecord["values"]>;
    },
    ResourceScheduleActionPayloads
  >;
  readonly labels: Readonly<Record<string, string | undefined>>;
  readonly selected?: {
    readonly resourceId: string;
    readonly slotId: string;
  };
  readonly appearance?: ResourceScheduleWorkbenchViewAppearance;
  readonly requestedUnits?: number;
}

interface CellCapacity {
  readonly availability: ResourceScheduleSelectionPayload["availability"];
  readonly used: number;
  readonly remaining: number;
  readonly canSelect: boolean;
}

function cellCapacity(
  resource: ScheduleResource,
  allocations: readonly ScheduleAllocation[],
  requestedUnits: number,
): CellCapacity {
  const capacity = resource.capacity ?? 1;
  const units = allocations.map((allocation) => allocation.units ?? 1);
  const invalid =
    !Number.isFinite(capacity) ||
    capacity <= 0 ||
    !Number.isFinite(requestedUnits) ||
    requestedUnits <= 0 ||
    units.some((value) => !Number.isFinite(value) || value <= 0);
  const used = units.reduce((total, value) => total + value, 0);
  const remaining = capacity - used;
  const canSelect = !invalid && used + requestedUnits <= capacity;
  return {
    availability:
      invalid || !canSelect
        ? "conflict"
        : used === 0
          ? "available"
          : "occupied",
    used,
    remaining,
    canSelect,
  };
}

export function ResourceScheduleWorkbenchView({
  resources,
  slots,
  allocations,
  state,
  permissions,
  actions,
  labels,
  selected,
  appearance,
  requestedUnits = 1,
}: ResourceScheduleWorkbenchViewProps) {
  const variant = appearance?.variant ?? "matrix";
  const selectedResource = resources.find(
    (resource) => resource.id === selected?.resourceId,
  );
  const selectedSlot = slots.find((slot) => slot.id === selected?.slotId);
  const matrixClassName = [
    variant === "focus"
      ? "grid w-full max-w-full min-w-0 gap-4 overflow-x-auto lg:grid-cols-[minmax(0,1fr)_18rem]"
      : variant === "capacity"
        ? "w-full max-w-full min-w-0 overflow-x-auto border rounded-md"
        : "w-full max-w-full min-w-0 overflow-x-auto",
    appearance?.mobilePresentation === "cards"
      ? "max-sm:grid max-sm:grid-cols-1"
      : appearance?.mobilePresentation === "drill-in"
        ? "max-sm:block"
        : "max-sm:flex max-sm:flex-col",
    appearance?.classNames?.matrix,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Resource schedule"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: {
          root: resolveBatchBAppearanceClassName(appearance),
        },
      }}
      footer={
        <div
          data-region="availability-legend"
          className={appearance?.classNames?.legend}
        >
          <Badge variant="outline">{labels.available ?? "Available"}</Badge>
          <Badge variant="secondary">{labels.occupied ?? "Occupied"}</Badge>
          <Badge variant="destructive">{labels.conflict ?? "Conflict"}</Badge>
        </div>
      }
    >
      <div
        data-view="ResourceScheduleWorkbenchView"
        data-semantic-role="resource-time-workbench"
        data-variant={variant}
        className={matrixClassName}
      >
        <Table data-region="resource-time-matrix">
          <TableHeader>
            <TableRow>
              <TableHead>{labels.resources ?? "Resources"}</TableHead>
              {slots.map((slot) => (
                <TableHead key={slot.id} data-slot-id={slot.id}>
                  <span>{slot.label}</span>
                  <small>{`${slot.startsAt} – ${slot.endsAt}`}</small>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {resources.map((resource) => (
              <TableRow
                key={resource.id}
                data-resource-id={resource.id}
                className={appearance?.classNames?.resource}
              >
                <TableHead>
                  {resource.label}
                  {variant === "capacity" ? (
                    <small>{`${labels.capacity ?? "Capacity"} ${
                      resource.capacity ?? 1
                    }`}</small>
                  ) : null}
                </TableHead>
                {slots.map((slot) => {
                  const cellAllocations = allocations.filter(
                    (allocation) =>
                      allocation.resourceId === resource.id &&
                      allocation.slotId === slot.id,
                  );
                  const capacity = cellCapacity(
                    resource,
                    cellAllocations,
                    requestedUnits,
                  );
                  const { availability } = capacity;
                  const isSelected =
                    selected?.resourceId === resource.id &&
                    selected.slotId === slot.id;
                  return (
                    <TableCell
                      key={slot.id}
                      data-slot-id={slot.id}
                      data-availability={availability}
                      data-selected={isSelected || undefined}
                      className={appearance?.classNames?.slot}
                    >
                      <strong>{labels[availability] ?? availability}</strong>
                      {variant === "capacity" ? (
                        <meter
                          min={0}
                          max={
                            Number.isFinite(resource.capacity) &&
                            (resource.capacity ?? 0) > 0
                              ? resource.capacity
                              : 1
                          }
                          value={Math.max(0, capacity.used)}
                        >
                          {capacity.used}
                        </meter>
                      ) : null}
                      {cellAllocations.map((allocation) => (
                        <span key={allocation.id}>{allocation.label}</span>
                      ))}
                      {capacity.canSelect &&
                      permissions.actions?.selectSlot &&
                      actions?.custom?.selectSlot ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={isSelected ? "default" : "outline"}
                          data-action="select-slot"
                          onClick={() =>
                            actions.custom?.selectSlot?.({
                              resourceId: resource.id,
                              slotId: slot.id,
                              startsAt: slot.startsAt,
                              endsAt: slot.endsAt,
                              availability,
                              allocationIds: cellAllocations.map(
                                (allocation) => allocation.id,
                              ),
                              requestedUnits,
                              remainingCapacity: capacity.remaining,
                            })
                          }
                        >
                          {labels.select ?? "Select"}
                        </Button>
                      ) : null}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {variant === "focus" ? (
          <aside data-region="focused-slot" aria-live="polite">
            <strong>{selectedResource?.label ?? labels.noSelection ?? "No selection"}</strong>
            {selectedSlot === undefined ? null : (
              <time>{`${selectedSlot.startsAt} – ${selectedSlot.endsAt}`}</time>
            )}
          </aside>
        ) : null}
      </div>
    </BusinessSurface>
  );
}

export const resourceScheduleWorkbenchViewDescriptor = defineCoreDescriptor({
  name: "ResourceScheduleWorkbenchView",
  category: "core",
  description:
    "Independent multi-resource by time workbench with capacity, occupancy, conflicts, selection, and authorized callbacks.",
  capabilities: [
    "resource-scheduling",
    "availability",
    "occupancy",
    "conflict-detection",
    "slot-selection",
  ],
  industryTags: ["cross-industry"],
  useWhen: ["Operators allocate multiple resources across shared time slots."],
  avoidWhen: ["A date list or project dependency timeline is sufficient."],
  variants: ["matrix", "capacity", "focus"],
  baseComponents: ["Table", "Button", "Badge"],
  sharedComponents: ["BusinessSurface"],
  actions: ["selectSlot"],
  states: coreDataStates,
  responsive: ["the resource-time matrix scrolls while preserving row meaning"],
  copyRoot: "core/ResourceScheduleWorkbenchView",
  example: "examples/core/ResourceScheduleWorkbenchView.tsx",
});
