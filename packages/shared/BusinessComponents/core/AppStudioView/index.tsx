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

export interface AppSectionValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly kind: "navigation" | "view" | "action";
	readonly parentId: string | null;
	readonly route: string;
	readonly order: number;
}

export type AppSectionRecord = AdminRecord<AppSectionValues>;
export interface AppStudioViewActions {
	readonly selectSection: { readonly sectionId: string };
}
export type AppStudioViewAppearance = AdminAppearance;
export type AppStudioViewProps = AdminBaseProps<
	AppSectionRecord,
	AppStudioViewActions
>;

export function AppStudioView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: AppStudioViewProps) {
	const records = coreRecords(suppliedRecords);
	const selectSection = actions?.custom?.selectSection;
	const canSelect =
		permissions.actions?.selectSection === true && selectSection !== undefined;
	const ordered = [...records].sort(
		(left, right) => left.values.order - right.values.order,
	);

	return (
		<BusinessSurface state={state} title={labels.title ?? "App composition"}>
			<section
				data-view="AppStudioView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ul
					data-semantic-section="composition-tree"
					aria-label={labels.collection ?? "App composition tree"}
					className={adminSlotClassName(appearance, "list", "grid gap-2")}
				>
					{ordered.map((record) => (
						<li
							key={record.id}
							data-parent-id={record.values.parentId ?? "root"}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-3",
							)}
							style={{
								marginInlineStart: record.values.parentId ? "1.5rem" : 0,
							}}
						>
							<span>
								<strong>{record.values.title}</strong>{" "}
								<small>{record.values.kind}</small>
							</span>
							<code>{record.values.route}</code>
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
										data-action="selectSection"
										onClick={() => selectSection({ sectionId: record.id })}
									>
										{labels.select ?? "Select"}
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

export const appStudioViewDescriptor = defineAdminDescriptor({
	name: "AppStudioView",
	description: "Portable app, navigation, and view composition metadata.",
	capabilities: ["app-composition", "navigation-metadata", "view-selection"],
	useWhen: "A portable app definition needs structured inspection.",
	avoidWhen: "Executable source or private Runtime context is required.",
	actions: ["selectSection"],
	baseComponents: ["Button"],
});
