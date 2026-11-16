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

export interface AgentMessageValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly content: string;
	readonly role: "agent" | "tool";
	readonly status: "running" | "completed" | "failed" | "cancelled";
	readonly toolName: string;
}
export type AgentMessageRecord = AdminRecord<AgentMessageValues>;
export interface AgentPanelActions {
	readonly retryMessage: { readonly messageId: string };
	readonly cancelMessage: { readonly messageId: string };
}
export type AgentPanelAppearance = AdminAppearance;
export type AgentPanelProps = AdminBaseProps<
	AgentMessageRecord,
	AgentPanelActions
>;

export function AgentPanel({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: AgentPanelProps) {
	const records = coreRecords(suppliedRecords);
	return (
		<BusinessSurface state={state} title={labels.title ?? "Agent activity"}>
			<section
				data-view="AgentPanel"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ol
					data-semantic-section="agent-tool-status"
					aria-label={labels.collection ?? "Agent and tool status"}
					aria-live="polite"
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => {
						const retryMessage = actions?.custom?.retryMessage;
						const cancelMessage = actions?.custom?.cancelMessage;
						const canRetry =
							permissions.actions?.retryMessage === true &&
							retryMessage !== undefined &&
							record.values.status === "failed";
						const canCancel =
							permissions.actions?.cancelMessage === true &&
							cancelMessage !== undefined &&
							record.values.status === "running";
						return (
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
										<strong>{record.values.role}</strong>
										{record.values.toolName
											? ` · ${record.values.toolName}`
											: null}
									</header>
									<p>{record.values.content}</p>
									<p>
										<span className="sr-only">
											{labels.status ?? "Status"}:{" "}
										</span>
										{record.values.status}
									</p>
								</article>
								<div
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex gap-2",
									)}
								>
									{canRetry ? (
										<Button
											type="button"
											variant="outline"
											data-action="retryMessage"
											onClick={() => retryMessage({ messageId: record.id })}
										>
											{labels.retry ?? "Retry"}
										</Button>
									) : null}
									{canCancel ? (
										<Button
											type="button"
											variant="outline"
											data-action="cancelMessage"
											onClick={() => cancelMessage({ messageId: record.id })}
										>
											{labels.cancel ?? "Cancel"}
										</Button>
									) : null}
								</div>
							</li>
						);
					})}
				</ol>
			</section>
		</BusinessSurface>
	);
}

export const agentPanelDescriptor = defineAdminDescriptor({
	name: "AgentPanel",
	description:
		"Read-only agent and tool status with explicit recovery intents.",
	capabilities: ["agent-status", "tool-status", "host-intents"],
	useWhen:
		"Host-provided agent progress needs bounded retry or cancel controls.",
	avoidWhen: "Tool output or recovered content would be executed.",
	actions: ["retryMessage", "cancelMessage"],
	baseComponents: ["Button"],
});
