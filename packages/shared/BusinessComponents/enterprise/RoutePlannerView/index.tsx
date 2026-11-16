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

export interface RouteStop {
  readonly id: string;
  readonly label: string;
  readonly address: string;
  readonly sequence: number;
}
export interface RoutePlannerViewActions {
  readonly selectStop: { readonly stopId: string; readonly sequence: number };
}
export type RoutePlannerViewVariant = "route" | "manifest";
export interface RoutePlannerViewProps
  extends EnterpriseWorkspaceBaseProps<
    RoutePlannerViewActions,
    RoutePlannerViewVariant
  > {
  readonly stops: readonly RouteStop[];
}
export function RoutePlannerView({
  stops,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RoutePlannerViewProps) {
  const safeStops = [
    ...snapshotReadyWorkspaceFacts(state, stops, []).filter((stop) =>
      isFiniteNonNegative(stop.sequence),
    ),
  ].sort((left, right) => left.sequence - right.sequence);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Route"}>
      <ol
        data-view="RoutePlannerView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "manifest"
            ? "grid divide-y"
            : "grid border-l-4",
        )}
      >
        {safeStops.map((stop) => (
          <li
            key={stop.id}
            data-stop-id={stop.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <strong>{`${stop.sequence}. ${stop.label}`}</strong>
            <address>{stop.address}</address>
            {permissions.actions?.selectStop &&
            actions?.custom?.selectStop ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.selectStop?.({
                    stopId: stop.id,
                    sequence: stop.sequence,
                  })
                }
              >
                {labels.select ?? "Select stop"}
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
    </BusinessSurface>
  );
}
export type RoutePlannerViewAppearance = RoutePlannerViewProps["appearance"];
export const routePlannerViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<RoutePlannerViewActions>({
    name: "RoutePlannerView",
    description: "Ordered supplied route stops without inferred geography.",
    capabilities: ["route-manifest"],
    actions: ["selectStop"],
    requiredInputs: ["stops"],
    variants: ["route", "manifest"],
    baseComponents: ["Button"],
    useWhen: "Route order and addresses are supplied.",
    avoidWhen: "Coordinates or route order need generation.",
  });
