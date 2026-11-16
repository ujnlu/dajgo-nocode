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

export interface CommandValues extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly description: string;
	readonly category: string;
	readonly status: "available" | "pending" | "disabled";
}
export type CommandRecord = AdminRecord<CommandValues>;
export interface CommandCenterViewActions {
	readonly requestIntent: {
		readonly commandId: string;
		readonly intent: "request";
	};
}
export type CommandCenterViewAppearance = AdminAppearance;
export type CommandCenterViewProps = AdminBaseProps<
	CommandRecord,
	CommandCenterViewActions
>;

export function CommandCenterView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: CommandCenterViewProps) {
	const records = coreRecords(suppliedRecords);
	const requestIntent = actions?.custom?.requestIntent;
	const canRequest =
		permissions.actions?.requestIntent === true && requestIntent !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Commands"}>
			<section
				data-view="CommandCenterView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ul
					data-semantic-section="declarative-command-inventory"
					aria-label={labels.collection ?? "Available commands"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-4",
							)}
						>
							<article>
								<h3>{record.values.title}</h3>
								<p>{record.values.description}</p>
								<p>
									{record.values.category} · {record.values.status}
								</p>
							</article>
							<div
								className={adminSlotClassName(
									appearance,
									"actions",
									"flex gap-2",
								)}
							>
								{canRequest ? (
									<Button
										type="button"
										variant="outline"
										data-action="requestIntent"
										disabled={record.values.status !== "available"}
										onClick={() =>
											requestIntent({ commandId: record.id, intent: "request" })
										}
									>
										{labels.request ?? "Request command"}
									</Button>
								) : null}
							</div>
						</li>
					))}
				</ul>
			</section>
		</BusinessSurface>
	);
}

export const commandCenterViewDescriptor = defineAdminDescriptor({
	name: "CommandCenterView",
	description: "Declarative command presentation that emits host intents.",
	capabilities: ["command-inventory", "intent-request", "status-display"],
	useWhen: "Declared commands need explicit host execution intents.",
	avoidWhen: "The UI would execute shell commands.",
	actions: ["requestIntent"],
	baseComponents: ["Button"],
});
