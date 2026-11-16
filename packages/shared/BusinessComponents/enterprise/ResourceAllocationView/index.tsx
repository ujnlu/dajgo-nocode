import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface ResourceAllocation {
  readonly id: string;
  readonly resourceLabel: string;
  readonly projectLabel: string;
  readonly units: number;
  readonly targetUnits?: number;
}
export interface ResourceAllocationViewActions {
  readonly adjustAllocation: {
    readonly allocationId: string;
    readonly expectedUnits: number;
    readonly targetUnits: number;
  };
}
export type ResourceAllocationViewVariant = "matrix" | "ledger";
export interface ResourceAllocationViewProps
  extends EnterpriseWorkspaceBaseProps<
    ResourceAllocationViewActions,
    ResourceAllocationViewVariant
  > {
  readonly allocations: readonly ResourceAllocation[];
}
export function ResourceAllocationView({
  allocations,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ResourceAllocationViewProps) {
  const safeAllocations = snapshotReadyWorkspaceFacts(state, allocations, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Allocations"}>
      <dl
        data-view="ResourceAllocationView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "matrix"
            ? "grid grid-cols-[1fr_1fr_auto]"
            : "grid divide-y",
        )}
      >
        {safeAllocations.map((allocation) => {
          const valid = isFiniteNonNegative(allocation.units);
          const targetUnits = allocation.targetUnits;
          const targetValid =
            targetUnits !== undefined && isFiniteNonNegative(targetUnits);
          return (
            <div
              key={allocation.id}
              data-allocation-id={allocation.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              <dt>{allocation.resourceLabel}</dt>
              <dd>{allocation.projectLabel}</dd>
              <output>{valid ? allocation.units : labels.invalid ?? "Invalid"}</output>
              {valid &&
              targetValid &&
              permissions.actions?.adjustAllocation &&
              actions?.custom?.adjustAllocation ? (
                <Button
                  type="button"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.adjustAllocation?.({
                      allocationId: allocation.id,
                      expectedUnits: allocation.units,
                      targetUnits,
                    })
                  }
                >
                  {labels.adjust ?? "Adjust"}
                </Button>
              ) : null}
            </div>
          );
        })}
      </dl>
    </BusinessSurface>
  );
}
export type ResourceAllocationViewAppearance =
  ResourceAllocationViewProps["appearance"];
export const resourceAllocationViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<ResourceAllocationViewActions>({
    name: "ResourceAllocationView",
    description: "Supplied project-resource allocation facts and targets.",
    capabilities: ["resource-allocation"],
    actions: ["adjustAllocation"],
    requiredInputs: ["allocations"],
    variants: ["matrix", "ledger"],
    baseComponents: ["Button"],
    useWhen: "Existing and target allocation units are supplied.",
    avoidWhen: "The component would need to optimize allocation.",
  });
