import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface AppLauncherItem {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
}
export interface AppLauncherViewActions {
  readonly openApp: { readonly appId: string };
}
export type AppLauncherViewVariant = "grid" | "list";
export interface AppLauncherViewProps
  extends EnterpriseWorkspaceBaseProps<
    AppLauncherViewActions,
    AppLauncherViewVariant
  > {
  readonly apps: readonly AppLauncherItem[];
}
export function AppLauncherView({
  apps,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AppLauncherViewProps) {
  const safeApps = snapshotReadyWorkspaceFacts(state, apps, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Applications"}>
      <nav
        data-view="AppLauncherView"
        aria-label={labels.title ?? "Applications"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "list"
            ? "flex flex-col"
            : "grid sm:grid-cols-2 lg:grid-cols-4",
        )}
      >
        {safeApps.map((app) => (
          <article
            key={app.id}
            data-app-id={app.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <strong>{app.label}</strong>
            {app.description ? <p>{app.description}</p> : null}
            {permissions.actions?.openApp && actions?.custom?.openApp ? (
              <Button
                type="button"
                data-action="open-app"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() => actions.custom?.openApp?.({ appId: app.id })}
              >
                {labels.open ?? "Open"}
              </Button>
            ) : null}
          </article>
        ))}
      </nav>
    </BusinessSurface>
  );
}
export type AppLauncherViewAppearance = AppLauncherViewProps["appearance"];
export const appLauncherViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<AppLauncherViewActions>({
    name: "AppLauncherView",
    description: "Authorized launcher for supplied workspace applications.",
    capabilities: ["application-launching"],
    actions: ["openApp"],
    requiredInputs: ["apps"],
    variants: ["grid", "list"],
    baseComponents: ["Button"],
    useWhen: "People choose among supplied applications.",
    avoidWhen: "Destinations should be inferred from a role.",
  });
