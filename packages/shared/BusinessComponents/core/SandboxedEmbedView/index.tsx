import { Button } from "@/components/ui/button";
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

export type SandboxedEmbedRecord = AdminRecord<Readonly<Record<string, never>>>;

export interface SandboxedEmbedSource {
	readonly id: string;
	readonly kind: "trusted-reference";
	readonly title: string;
	readonly description?: string;
}

export interface SandboxedEmbedViewActions {
	readonly openSource: { readonly sourceId: string };
	readonly reloadSource: { readonly sourceId: string };
}
export type SandboxedEmbedViewAppearance = AdminAppearance;
export interface SandboxedEmbedViewProps
	extends AdminBaseProps<SandboxedEmbedRecord, SandboxedEmbedViewActions> {
	readonly sources: readonly SandboxedEmbedSource[];
}

const allowedSourceKeys = new Set(["id", "kind", "title", "description"]);

export function isTrustedEmbedSource(
	value: unknown,
): value is SandboxedEmbedSource {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const source = value as Record<string, unknown>;
	return (
		Object.keys(source).every((key) => allowedSourceKeys.has(key)) &&
		typeof source.id === "string" &&
		source.id.length > 0 &&
		source.kind === "trusted-reference" &&
		typeof source.title === "string" &&
		source.title.length > 0 &&
		(source.description === undefined || typeof source.description === "string")
	);
}

export function SandboxedEmbedView({
	state,
	labels,
	permissions,
	actions,
	appearance,
	sources,
}: SandboxedEmbedViewProps) {
	const validSources = sources.filter(isTrustedEmbedSource);
	const invalidCount = sources.length - validSources.length;
	const openSource = actions?.custom?.openSource;
	const reloadSource = actions?.custom?.reloadSource;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Trusted previews"}>
			<section
				data-view="SandboxedEmbedView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				{invalidCount > 0 ? (
					<p role="status">Invalid source descriptor</p>
				) : null}
				<ul
					data-semantic-section="trusted-source-descriptors"
					aria-label={labels.collection ?? "Trusted source descriptors"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{validSources.map((source) => {
						const canOpen =
							permissions.actions?.openSource === true &&
							openSource !== undefined;
						const canReload =
							permissions.actions?.reloadSource === true &&
							reloadSource !== undefined;
						return (
							<li
								key={source.id}
								data-source-id={source.id}
								className={adminSlotClassName(
									appearance,
									"item",
									"grid gap-2 rounded-md border p-4",
								)}
							>
								<article>
									<h3>{source.title}</h3>
									{source.description ? <p>{source.description}</p> : null}
								</article>
								<div
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex gap-2",
									)}
								>
									{canOpen ? (
										<Button
											type="button"
											variant="outline"
											data-action="openSource"
											onClick={() => openSource({ sourceId: source.id })}
										>
											{labels.open ?? "Open"}
										</Button>
									) : null}
									{canReload ? (
										<Button
											type="button"
											variant="outline"
											data-action="reloadSource"
											onClick={() => reloadSource({ sourceId: source.id })}
										>
											{labels.reload ?? "Reload"}
										</Button>
									) : null}
								</div>
							</li>
						);
					})}
				</ul>
			</section>
		</BusinessSurface>
	);
}

export const sandboxedEmbedViewDescriptor = defineAdminDescriptor({
	name: "SandboxedEmbedView",
	description: "Trusted source descriptors with host open and reload intents.",
	capabilities: ["trusted-source-descriptor", "open-intent", "reload-intent"],
	useWhen: "A host identifies a trusted preview source without embedding it.",
	avoidWhen:
		"Raw document content, scripts, secrets, or arbitrary URLs are required.",
	requiredInputs: ["records", "state", "labels", "permissions", "sources"],
	actions: ["openSource", "reloadSource"],
	baseComponents: ["Button"],
});
