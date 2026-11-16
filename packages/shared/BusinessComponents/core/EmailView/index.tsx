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

export interface EmailMessageValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly subject: string;
	readonly sender: string;
	readonly preview: string;
	readonly status: "read" | "unread" | "archived";
}

export type EmailMessageRecord = AdminRecord<EmailMessageValues>;
export type EmailActionKind = "open" | "reply" | "archive";
export interface EmailViewActions {
	readonly emailAction: {
		readonly messageId: string;
		readonly kind: EmailActionKind;
	};
}
export type EmailViewAppearance = AdminAppearance;
export type EmailViewProps = AdminBaseProps<
	EmailMessageRecord,
	EmailViewActions
>;

export function EmailView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: EmailViewProps) {
	const records = coreRecords(suppliedRecords);
	const emailAction = actions?.custom?.emailAction;
	const canAct =
		permissions.actions?.emailAction === true && emailAction !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Email"}>
			<section
				data-view="EmailView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ol
					data-semantic-section="email-thread"
					aria-label={labels.collection ?? "Email thread"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							data-record-id={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-4",
							)}
						>
							<article aria-labelledby={`email-${record.id}`}>
								<header>
									<h3 id={`email-${record.id}`}>{record.values.subject}</h3>
									<p>
										{record.values.sender} · {record.values.status}
									</p>
								</header>
								<p>{record.values.preview}</p>
							</article>
							<div
								className={adminSlotClassName(
									appearance,
									"actions",
									"flex flex-wrap gap-2",
								)}
							>
								{(["open", "reply", "archive"] as const).map((kind) =>
									canAct ? (
										<Button
											key={kind}
											type="button"
											variant="outline"
											data-action={`${kind}Email`}
											onClick={() =>
												emailAction({ messageId: record.id, kind })
											}
										>
											{labels[kind] ?? kind}
										</Button>
									) : null,
								)}
							</div>
						</li>
					))}
				</ol>
			</section>
		</BusinessSurface>
	);
}

export const emailViewDescriptor = defineAdminDescriptor({
	name: "EmailView",
	description: "Structured email thread with explicit message actions.",
	capabilities: ["email-thread", "message-identity", "message-actions"],
	useWhen: "Host-provided messages need bounded actions.",
	avoidWhen: "Message content or recipients would be invented.",
	actions: ["emailAction"],
	baseComponents: ["Button"],
});
