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

export interface LogEventValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly timestamp: string;
	readonly severity: "info" | "warning" | "error";
	readonly detail: string;
}
export type LogEventRecord = AdminRecord<LogEventValues>;
export interface LogViewActions {
	readonly selectEvent: { readonly eventId: string };
}
export type LogViewAppearance = AdminAppearance;
export type LogViewProps = AdminBaseProps<LogEventRecord, LogViewActions>;

export function LogView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: LogViewProps) {
	const records = coreRecords(suppliedRecords);
	const selectEvent = actions?.custom?.selectEvent;
	const canSelect =
		permissions.actions?.selectEvent === true && selectEvent !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Events"}>
			<section
				data-view="LogView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ol
					data-semantic-section="bounded-event-log"
					aria-label={labels.collection ?? "Event log"}
					aria-live="polite"
					className={adminSlotClassName(appearance, "list", "grid gap-2")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-3",
							)}
						>
							<article>
								<header>
									<time>{record.values.timestamp}</time>{" "}
									<strong>{record.values.severity}</strong>
								</header>
								<h3>{record.values.title}</h3>
								<p>{record.values.detail}</p>
							</article>
							<div
								className={adminSlotClassName(
									appearance,
									"actions",
									"flex gap-2",
								)}
							>
								{canSelect ? (
									<Button
										type="button"
										variant="outline"
										data-action="selectEvent"
										onClick={() => selectEvent({ eventId: record.id })}
									>
										{labels.open ?? "Open event"}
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

export const logViewDescriptor = defineAdminDescriptor({
	name: "LogView",
	description: "Bounded host-provided event log.",
	capabilities: ["event-log", "event-identity", "event-selection"],
	useWhen: "A bounded event stream needs inspection.",
	avoidWhen: "The view would query or execute system logs.",
	actions: ["selectEvent"],
	baseComponents: ["Button"],
});
