import { Button } from "@/components/ui/button";
import type { BusinessValue } from "../../contracts";
import { BusinessSurface } from "../../shared";
import type {
	AdminAppearance,
	AdminBaseProps,
	AdminRecord,
} from "../shared/batchCModels";
import {
	adminSlotClassName,
	defineAdminDescriptor,
	resolveAdminAppearanceClassName,
} from "../shared/batchCModels";
import { coreRecords } from "../shared";

export interface NotificationValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly detail: string;
	readonly timestamp: string;
	readonly read: boolean;
}

export type NotificationRecord = AdminRecord<NotificationValues>;
export interface NotificationViewActions {
	readonly markRead: {
		readonly notificationId: string;
		readonly read: true;
	};
}
export type NotificationViewAppearance = AdminAppearance;
export type NotificationViewProps = AdminBaseProps<
	NotificationRecord,
	NotificationViewActions
>;

export function NotificationView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: NotificationViewProps) {
	const records = coreRecords(suppliedRecords);
	const markRead = actions?.custom?.markRead;
	const canMark =
		permissions.actions?.markRead === true && markRead !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Notifications"}>
			<section
				data-view="NotificationView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ol
					data-semantic-section="notification-inbox"
					aria-label={labels.collection ?? "Notification inbox"}
					aria-live="polite"
					className={adminSlotClassName(appearance, "list", "grid gap-2")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							data-read={record.values.read}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-3",
							)}
						>
							<article>
								<h3>{record.values.title}</h3>
								<p>{record.values.detail}</p>
								<time>{record.values.timestamp}</time>
							</article>
							<div
								className={adminSlotClassName(
									appearance,
									"actions",
									"flex gap-2",
								)}
							>
								{canMark && !record.values.read ? (
									<Button
										type="button"
										variant="outline"
										data-action="markRead"
										onClick={() =>
											markRead({ notificationId: record.id, read: true })
										}
									>
										{labels.markRead ?? "Mark read"}
									</Button>
								) : null}
							</div>
						</li>
					))}
				</ol>
			</section>
		</BusinessSurface>
	);
}

export const notificationViewDescriptor = defineAdminDescriptor({
	name: "NotificationView",
	description: "Identified notification inbox with read intents.",
	capabilities: ["notification-inbox", "item-identity", "read-intent"],
	useWhen: "Host-provided notifications need bounded item actions.",
	avoidWhen: "Notification authority would be inferred locally.",
	actions: ["markRead"],
	baseComponents: ["Button"],
});
