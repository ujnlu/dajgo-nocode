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

export interface SocialPostValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly author: string;
	readonly content: string;
	readonly timestamp: string;
	readonly reactionCount: number;
}

export type SocialPostRecord = AdminRecord<SocialPostValues>;
export interface SocialFeedViewActions {
	readonly selectPost: { readonly postId: string };
	readonly composePost: { readonly content: string };
	readonly reactToPost: {
		readonly postId: string;
		readonly reaction: "like" | "celebrate";
	};
}
export type SocialFeedViewAppearance = AdminAppearance;
export interface SocialFeedViewProps
	extends AdminBaseProps<SocialPostRecord, SocialFeedViewActions> {
	readonly composerValue: string;
	readonly onComposerValueChange?: (value: string) => void;
}

export function SocialFeedView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	composerValue,
	onComposerValueChange,
}: SocialFeedViewProps) {
	const records = coreRecords(suppliedRecords);
	const callbacks = actions?.custom;
	const selectPost = callbacks?.selectPost;
	const reactToPost = callbacks?.reactToPost;
	const canCompose =
		permissions.actions?.composePost === true &&
		callbacks?.composePost !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Feed"}>
			<section
				data-view="SocialFeedView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<form
					data-semantic-section="post-composer"
					className="flex gap-2"
					onSubmit={(event) => {
						event.preventDefault();
						if (canCompose) {
							callbacks.composePost({ content: composerValue });
						}
					}}
				>
					<Input
						aria-label={labels.composer ?? "Post content"}
						disabled={!canCompose}
						value={composerValue}
						onChange={(event) =>
							onComposerValueChange?.(event.currentTarget.value)
						}
					/>
					{canCompose ? (
						<Button type="submit" data-action="composePost">
							{labels.post ?? "Post"}
						</Button>
					) : null}
				</form>
				<ol
					data-semantic-section="identified-social-feed"
					aria-label={labels.collection ?? "Social feed"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => {
						const canSelect =
							permissions.actions?.selectPost === true &&
							selectPost !== undefined;
						const canReact =
							permissions.actions?.reactToPost === true &&
							reactToPost !== undefined;
						return (
							<li
								key={record.id}
								className={adminSlotClassName(
									appearance,
									"item",
									"grid gap-2 rounded-md border p-4",
								)}
							>
								<article>
									<header>
										<strong>{record.values.author}</strong>{" "}
										<time>{record.values.timestamp}</time>
									</header>
									<p>{record.values.content}</p>
									<p>{record.values.reactionCount} reactions</p>
								</article>
								<div
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex flex-wrap gap-2",
									)}
								>
									{canSelect ? (
										<Button
											type="button"
											variant="outline"
											data-action="selectPost"
											onClick={() => selectPost({ postId: record.id })}
										>
											{labels.open ?? "Open"}
										</Button>
									) : null}
									{(["like", "celebrate"] as const).map((reaction) =>
										canReact ? (
											<Button
												key={reaction}
												type="button"
												variant="outline"
												data-action={`${reaction}Post`}
												onClick={() =>
													reactToPost({
														postId: record.id,
														reaction,
													})
												}
											>
												{labels[reaction] ?? reaction}
											</Button>
										) : null,
									)}
								</div>
							</li>
						);
					})}
				</ol>
			</section>
		</BusinessSurface>
	);
}

export const socialFeedViewDescriptor = defineAdminDescriptor({
	name: "SocialFeedView",
	description:
		"Identified social feed with explicit compose and reaction intents.",
	capabilities: ["social-feed", "item-identity", "selection"],
	useWhen: "Host-provided posts need a bounded activity feed.",
	avoidWhen: "Private social content would be fabricated.",
	requiredInputs: [
		"records",
		"state",
		"labels",
		"permissions",
		"composerValue",
	],
	actions: ["selectPost", "composePost", "reactToPost"],
	baseComponents: ["Input", "Button"],
});
