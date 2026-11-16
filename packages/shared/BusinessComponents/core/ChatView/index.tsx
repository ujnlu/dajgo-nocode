import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

export interface ChatMessageValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly content: string;
	readonly sender: string;
	readonly status: "sending" | "sent" | "failed" | "cancelled";
	readonly timestamp: string;
}
export type ChatMessageRecord = AdminRecord<ChatMessageValues>;
export interface ChatViewActions {
	readonly sendMessage: {
		readonly messageId: string;
		readonly content: string;
	};
	readonly retryMessage: { readonly messageId: string };
	readonly cancelMessage: { readonly messageId: string };
}
export type ChatViewAppearance = AdminAppearance;
export interface ChatViewProps
	extends AdminBaseProps<ChatMessageRecord, ChatViewActions> {
	readonly value: string;
	readonly draftMessageId: string;
	readonly onValueChange?: (value: string) => void;
}

export function ChatView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	value,
	draftMessageId,
	onValueChange,
}: ChatViewProps) {
	const records = coreRecords(suppliedRecords);
	const callbacks = actions?.custom;
	const retryMessage = callbacks?.retryMessage;
	const cancelMessage = callbacks?.cancelMessage;
	const canSend =
		permissions.actions?.sendMessage === true &&
		callbacks?.sendMessage !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Messages"}>
			<section
				data-view="ChatView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ol
					data-semantic-section="message-thread"
					aria-label={labels.collection ?? "Message thread"}
					aria-live="polite"
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => {
						const canRetry =
							permissions.actions?.retryMessage === true &&
							retryMessage !== undefined &&
							record.values.status === "failed";
						const canCancel =
							permissions.actions?.cancelMessage === true &&
							cancelMessage !== undefined &&
							record.values.status === "sending";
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
										<strong>{record.values.sender}</strong>{" "}
										<time>{record.values.timestamp}</time>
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
				<form
					data-semantic-section="message-composer"
					aria-label={labels.composer ?? "Message composer"}
					className="flex gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						if (canSend) {
							callbacks.sendMessage({
								messageId: draftMessageId,
								content: value,
							});
						}
					}}
				>
					<Input
						aria-label={labels.message ?? "Message"}
						value={value}
						onChange={(event) => onValueChange?.(event.currentTarget.value)}
					/>
					{canSend ? (
						<Button type="submit" data-action="sendMessage">
							{labels.send ?? "Send"}
						</Button>
					) : null}
				</form>
			</section>
		</BusinessSurface>
	);
}

export const chatViewDescriptor = defineAdminDescriptor({
	name: "ChatView",
	description:
		"Controlled message thread and composer with typed host intents.",
	capabilities: ["message-thread", "controlled-composer", "tool-status"],
	useWhen: "Host-owned messages need send, retry, and cancel intents.",
	avoidWhen: "Recovered message content would be executed.",
	requiredInputs: [
		"records",
		"state",
		"labels",
		"permissions",
		"value",
		"draftMessageId",
	],
	actions: ["sendMessage", "retryMessage", "cancelMessage"],
	baseComponents: ["Input", "Button"],
});
