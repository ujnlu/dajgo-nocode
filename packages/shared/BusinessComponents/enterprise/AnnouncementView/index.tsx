import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isFiniteNonNegative,
  isStrictWorkspaceTimestamp,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkspaceAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly publishedAt: string;
  readonly revision: number;
  readonly acknowledged: boolean;
}
export interface AnnouncementViewActions {
  readonly acknowledge: {
    readonly announcementId: string;
    readonly publishedAt: string;
    readonly expectedRevision: number;
    readonly expectedAcknowledged: false;
  };
}
export type AnnouncementViewVariant = "banner" | "feed";
export interface AnnouncementViewProps
  extends EnterpriseWorkspaceBaseProps<
    AnnouncementViewActions,
    AnnouncementViewVariant
  > {
  readonly announcements: readonly WorkspaceAnnouncement[];
}
export function AnnouncementView({
  announcements,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AnnouncementViewProps) {
  const safeAnnouncements = snapshotReadyWorkspaceFacts(
    state,
    announcements,
    [],
  );
  return (
    <BusinessSurface state={state} title={labels.title ?? "Announcements"}>
      <section
        data-view="AnnouncementView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "banner"
            ? "flex overflow-x-auto"
            : "grid divide-y",
        )}
      >
        {safeAnnouncements.map((announcement) => (
          <article
            key={announcement.id}
            data-announcement-id={announcement.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{announcement.title}</h3>
            <p>{announcement.body}</p>
            {isStrictWorkspaceTimestamp(announcement.publishedAt) ? (
              <time dateTime={announcement.publishedAt}>
                {announcement.publishedAt}
              </time>
            ) : null}
            {isStrictWorkspaceTimestamp(announcement.publishedAt) &&
            Number.isInteger(announcement.revision) &&
            isFiniteNonNegative(announcement.revision) &&
            Object.hasOwn(announcement, "acknowledged") &&
            announcement.acknowledged === false &&
            permissions.actions?.acknowledge &&
            actions?.custom?.acknowledge ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.acknowledge?.({
                    announcementId: announcement.id,
                    publishedAt: announcement.publishedAt,
                    expectedRevision: announcement.revision,
                    expectedAcknowledged: false,
                  })
                }
              >
                {labels.acknowledge ?? "Acknowledge"}
              </Button>
            ) : null}
          </article>
        ))}
      </section>
    </BusinessSurface>
  );
}
export type AnnouncementViewAppearance =
  AnnouncementViewProps["appearance"];
export const announcementViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<AnnouncementViewActions>({
    name: "AnnouncementView",
    description: "Supplied announcements with explicit acknowledgement.",
    capabilities: ["workspace-announcements"],
    actions: ["acknowledge"],
    requiredInputs: ["announcements"],
    variants: ["banner", "feed"],
    baseComponents: ["Button"],
    useWhen: "Published announcements require acknowledgement.",
    avoidWhen: "Publication time or audience would need inference.",
  });
