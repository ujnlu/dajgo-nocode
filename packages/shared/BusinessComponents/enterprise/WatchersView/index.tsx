import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  isNonEmptyWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface RecordWatcher {
  readonly id: string;
  readonly name: string;
  readonly recordId: string;
  readonly revision: number;
}
export interface WatchersViewActions {
  readonly removeWatcher: {
    readonly watcherId: string;
    readonly recordId: string;
    readonly expectedRevision: number;
  };
}
export type WatchersViewVariant = "avatars" | "list";
export interface WatchersViewProps
  extends EnterpriseWorkspaceBaseProps<
    WatchersViewActions,
    WatchersViewVariant
  > {
  readonly watchers: readonly RecordWatcher[];
}
export function WatchersView({
  watchers,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WatchersViewProps) {
  const safeWatchers = snapshotReadyWorkspaceFacts(state, watchers, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Watchers"}>
      <ul
        data-view="WatchersView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "avatars" ? "flex flex-wrap" : "grid divide-y",
        )}
      >
        {safeWatchers.map((watcher) => (
          <li
            key={watcher.id}
            data-watcher-id={watcher.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <span>{watcher.name}</span>
            {Number.isInteger(watcher.revision) &&
            isFiniteNonNegative(watcher.revision) &&
            isNonEmptyWorkspaceString(watcher.recordId) &&
            permissions.actions?.removeWatcher &&
            actions?.custom?.removeWatcher ? (
              <Button
                type="button"
                variant="ghost"
                aria-label={`${labels.remove ?? "Remove"} ${watcher.name}`}
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.removeWatcher?.({
                    watcherId: watcher.id,
                    recordId: watcher.recordId,
                    expectedRevision: watcher.revision,
                  })
                }
              >
                {labels.remove ?? "Remove"}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </BusinessSurface>
  );
}
export type WatchersViewAppearance = WatchersViewProps["appearance"];
export const watchersViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<WatchersViewActions>({
    name: "WatchersView",
    description: "Supplied record watchers with explicit removal intent.",
    capabilities: ["record-watchers"],
    actions: ["removeWatcher"],
    requiredInputs: ["watchers"],
    variants: ["avatars", "list"],
    baseComponents: ["Button"],
    useWhen: "Known record watchers need management.",
    avoidWhen: "Record scope is unavailable.",
  });
