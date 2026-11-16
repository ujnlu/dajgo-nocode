import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface UtilityBarItem {
  readonly id: string;
  readonly label: string;
  readonly value?: string;
}
export interface UtilityBarViewActions {
  readonly invokeUtility: { readonly utilityId: string };
}
export type UtilityBarViewVariant = "bar" | "cluster";
export interface UtilityBarViewProps
  extends EnterpriseWorkspaceBaseProps<
    UtilityBarViewActions,
    UtilityBarViewVariant
  > {
  readonly utilities: readonly UtilityBarItem[];
}
export function UtilityBarView({
  utilities,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: UtilityBarViewProps) {
  const safeUtilities = snapshotReadyWorkspaceFacts(state, utilities, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Utilities"}>
      <menu
        data-view="UtilityBarView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "cluster"
            ? "grid grid-cols-2"
            : "flex items-center justify-between",
        )}
      >
        {safeUtilities.map((utility) => (
          <li
            key={utility.id}
            data-utility-id={utility.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <Button
              type="button"
              variant="ghost"
              className={resolveWorkspaceSlotClassName(
                appearance,
                "actions",
                "",
              )}
              disabled={
                !permissions.actions?.invokeUtility ||
                !actions?.custom?.invokeUtility
              }
              onClick={() =>
                actions?.custom?.invokeUtility?.({ utilityId: utility.id })
              }
            >
              {utility.label}
              {utility.value ? <output>{utility.value}</output> : null}
            </Button>
          </li>
        ))}
      </menu>
    </BusinessSurface>
  );
}
export type UtilityBarViewAppearance = UtilityBarViewProps["appearance"];
export const utilityBarViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<UtilityBarViewActions>({
    name: "UtilityBarView",
    description: "Compact host-authorized workspace utilities.",
    capabilities: ["utility-actions"],
    actions: ["invokeUtility"],
    requiredInputs: ["utilities"],
    variants: ["bar", "cluster"],
    baseComponents: ["Button"],
    useWhen: "Known utilities need a compact command surface.",
    avoidWhen: "Commands must be discovered by search.",
  });
