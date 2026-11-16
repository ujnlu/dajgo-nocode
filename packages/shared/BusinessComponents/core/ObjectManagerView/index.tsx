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

export interface ObjectDefinitionValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly apiName: string;
	readonly fieldCount: number;
	readonly relationCount: number;
	readonly status: "active" | "draft" | "archived";
}

export type ObjectDefinitionRecord = AdminRecord<ObjectDefinitionValues>;

export interface ObjectManagerViewActions {
	readonly changeObject: {
		readonly objectId: string;
		readonly action: "inspect" | "edit" | "archive";
	};
}

export type ObjectManagerViewAppearance = AdminAppearance;
export type ObjectManagerViewProps = AdminBaseProps<
	ObjectDefinitionRecord,
	ObjectManagerViewActions
>;

export function ObjectManagerView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: ObjectManagerViewProps) {
	const records = coreRecords(suppliedRecords);
	const changeObject = actions?.custom?.changeObject;
	const canChange =
		permissions.actions?.changeObject === true && changeObject !== undefined;

	return (
		<BusinessSurface
			state={state}
			title={labels.title ?? "Object definitions"}
			description={labels.description}
		>
			<section
				data-view="ObjectManagerView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ul
					data-semantic-section="schema-inventory"
					aria-label={labels.collection ?? "Object schema inventory"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							data-record-id={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-3 rounded-md border p-4",
							)}
						>
							<header>
								<h3>{record.values.title}</h3>
								<code>{record.values.apiName}</code>
							</header>
							<dl className="grid grid-cols-3 gap-3">
								<div>
									<dt>{labels.fields ?? "Fields"}</dt>
									<dd>{record.values.fieldCount}</dd>
								</div>
								<div>
									<dt>{labels.relations ?? "Relations"}</dt>
									<dd>{record.values.relationCount}</dd>
								</div>
								<div>
									<dt>{labels.status ?? "Status"}</dt>
									<dd>{record.values.status}</dd>
								</div>
							</dl>
							<div
								className={adminSlotClassName(
									appearance,
									"actions",
									"flex flex-wrap gap-2",
								)}
							>
								{(["inspect", "edit", "archive"] as const).map((action) =>
									canChange ? (
										<Button
											key={action}
											type="button"
											variant="outline"
											data-action={`${action}Object`}
											onClick={() =>
												changeObject({ objectId: record.id, action })
											}
										>
											{labels[action] ?? action}
										</Button>
									) : null,
								)}
							</div>
						</li>
					))}
				</ul>
			</section>
		</BusinessSurface>
	);
}

export const objectManagerViewDescriptor = defineAdminDescriptor({
	name: "ObjectManagerView",
	description:
		"Entity and schema inventory with host-authorized object actions.",
	capabilities: ["object-inventory", "schema-inspection", "object-actions"],
	useWhen: "Administrators inspect host-provided object definitions.",
	avoidWhen: "The UI would become schema or authorization authority.",
	actions: ["changeObject"],
	baseComponents: ["Button"],
});
