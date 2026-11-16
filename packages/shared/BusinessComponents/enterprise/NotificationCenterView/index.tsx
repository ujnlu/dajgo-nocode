import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isStrictWorkspaceTimestamp,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkspaceNotification {
  readonly id: string;
  readonly title: string;
  readonly occurredAt: string;
  readonly read: boolean;
}
export interface NotificationCenterViewActions {
  readonly markRead: {
    readonly notificationId: string;
    readonly expectedRead: boolean;
  };
}
export type NotificationCenterViewVariant = "inbox" | "timeline";
export interface NotificationCenterViewProps
  extends EnterpriseWorkspaceBaseProps<
    NotificationCenterViewActions,
    NotificationCenterViewVariant
  > {
  readonly notifications: readonly WorkspaceNotification[];
}
export function NotificationCenterView({
  notifications,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: NotificationCenterViewProps) {
  const safeNotifications = snapshotReadyWorkspaceFacts(
    state,
    notifications,
    [],
  );
  return (
    <BusinessSurface state={state} title={labels.title ?? "Notifications"}>
      <ol
        data-view="NotificationCenterView"
        aria-live="polite"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "timeline"
            ? "grid border-l"
            : "grid divide-y",
        )}
      >
        {safeNotifications.map((notification) => (
          <li
            key={notification.id}
            data-notification-id={notification.id}
            data-read={notification.read}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <strong>{notification.title}</strong>
            {isStrictWorkspaceTimestamp(notification.occurredAt) ? (
              <time dateTime={notification.occurredAt}>
                {notification.occurredAt}
              </time>
            ) : null}
            {Object.hasOwn(notification, "read") &&
            notification.read === false &&
            permissions.actions?.markRead &&
            actions?.custom?.markRead ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.markRead?.({
                    notificationId: notification.id,
                    expectedRead: false,
                  })
                }
              >
                {labels.markRead ?? "Mark read"}
              </Button>
            ) : null}
          </li>
        ))}
      </ol>
    </BusinessSurface>
  );
}
export type NotificationCenterViewAppearance =
  NotificationCenterViewProps["appearance"];
export const notificationCenterViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<NotificationCenterViewActions>({
    name: "NotificationCenterView",
    description: "Chronological supplied notifications with optimistic read intent.",
    capabilities: ["notification-inbox"],
    actions: ["markRead"],
    requiredInputs: ["notifications"],
    variants: ["inbox", "timeline"],
    baseComponents: ["Button"],
    useWhen: "Notifications and read facts are supplied.",
    avoidWhen: "Read state should mutate without host authority.",
  });
