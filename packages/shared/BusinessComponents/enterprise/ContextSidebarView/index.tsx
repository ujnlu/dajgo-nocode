import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isOptionalWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface ContextSidebarItem {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
}
export interface ContextSidebarViewActions {
  readonly selectContext: {
    readonly contextId: string;
    readonly expectedSelectedId?: string;
  };
}
export type ContextSidebarViewVariant = "rail" | "drawer";
export interface ContextSidebarViewProps
  extends EnterpriseWorkspaceBaseProps<
    ContextSidebarViewActions,
    ContextSidebarViewVariant
  > {
  readonly contexts: readonly ContextSidebarItem[];
  readonly selectedId?: string;
}
export function ContextSidebarView({
  contexts,
  selectedId,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ContextSidebarViewProps) {
  const safeContexts = snapshotReadyWorkspaceFacts(state, contexts, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Context"}>
      <aside
        data-view="ContextSidebarView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "drawer"
            ? "grid min-w-72 shadow-xl"
            : "grid w-56 border-r",
        )}
      >
        {safeContexts.map((context) => (
          <Button
            key={context.id}
            type="button"
            data-context-id={context.id}
            data-item
            aria-current={context.id === selectedId ? "page" : undefined}
            variant={context.id === selectedId ? "default" : "ghost"}
            className={resolveWorkspaceSlotClassName(
              appearance,
              "actions",
              resolveWorkspaceSlotClassName(appearance, "item", ""),
            )}
            disabled={
              !isOptionalWorkspaceString(selectedId) ||
              !permissions.actions?.selectContext ||
              !actions?.custom?.selectContext
            }
            onClick={() =>
              actions?.custom?.selectContext?.({
                contextId: context.id,
                expectedSelectedId: selectedId,
              })
            }
          >
            {context.label}
            {context.detail ? <small>{context.detail}</small> : null}
          </Button>
        ))}
      </aside>
    </BusinessSurface>
  );
}
export type ContextSidebarViewAppearance =
  ContextSidebarViewProps["appearance"];
export const contextSidebarViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<ContextSidebarViewActions>({
    name: "ContextSidebarView",
    description: "Controlled contextual navigation in a rail or drawer.",
    capabilities: ["context-navigation"],
    actions: ["selectContext"],
    requiredInputs: ["contexts", "selectedId"],
    variants: ["rail", "drawer"],
    baseComponents: ["Button"],
    useWhen: "The current workspace exposes supplied contextual destinations.",
    avoidWhen: "Context must be inferred from hidden runtime state.",
  });
