import { Button } from "@/components/ui/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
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

export type PermissionEffect = "grant" | "deny" | "unset";
export interface PermissionGrantValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly subjectId: string;
	readonly resource: string;
	readonly effect: PermissionEffect;
	readonly revision: string;
}

export type PermissionGrantRecord = AdminRecord<PermissionGrantValues>;

export interface PermissionViewActions {
	readonly changeGrant: {
		readonly grantId: string;
		readonly subjectId: string;
		readonly resource: string;
		readonly fromEffect: PermissionEffect;
		readonly effect: PermissionEffect;
		readonly expectedRevision: string;
	};
}

export type PermissionViewAppearance = AdminAppearance;
export type PermissionViewProps = AdminBaseProps<
	PermissionGrantRecord,
	PermissionViewActions
>;

export function PermissionView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: PermissionViewProps) {
	const records = coreRecords(suppliedRecords);
	const changeGrant = actions?.custom?.changeGrant;
	const canChange =
		permissions.actions?.changeGrant === true && changeGrant !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Permissions"}>
			<section
				data-view="PermissionView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<Table
					data-semantic-section="permission-scope-matrix"
					aria-label={labels.collection ?? "Permission scope matrix"}
					className={adminSlotClassName(appearance, "list", "w-full text-left")}
				>
					<TableHeader>
						<TableRow>
							<TableHead scope="col">{labels.permission ?? "Permission"}</TableHead>
							<TableHead scope="col">{labels.subject ?? "Subject"}</TableHead>
							<TableHead scope="col">{labels.resource ?? "Resource"}</TableHead>
							<TableHead scope="col">{labels.effect ?? "Effect"}</TableHead>
							<TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{records.map((record) => (
							<TableRow
								key={record.id}
								className={adminSlotClassName(appearance, "item", "border-t")}
							>
								<TableHead scope="row">{record.values.title}</TableHead>
								<TableCell>{record.values.subjectId}</TableCell>
								<TableCell>{record.values.resource}</TableCell>
								<TableCell>{record.values.effect}</TableCell>
								<TableCell
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex gap-2",
									)}
								>
									{(["grant", "deny"] as const).map((effect) =>
										canChange && effect !== record.values.effect ? (
											<Button
												key={effect}
												type="button"
												variant="outline"
												data-action={`${effect}Permission`}
												onClick={() =>
													changeGrant({
														grantId: record.id,
														subjectId: record.values.subjectId,
														resource: record.values.resource,
														fromEffect: record.values.effect,
														effect,
														expectedRevision: record.values.revision,
													})
												}
											>
												{labels[effect] ?? effect}
											</Button>
										) : null,
									)}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</section>
		</BusinessSurface>
	);
}

export const permissionViewDescriptor = defineAdminDescriptor({
	name: "PermissionView",
	description: "Permission scope matrix with authority-gated changes.",
	capabilities: ["permission-matrix", "scope-display", "grant-intent"],
	useWhen: "Roles and scopes need structured inspection.",
	avoidWhen: "Display state would be treated as permission authority.",
	actions: ["changeGrant"],
	baseComponents: ["Button", "Table"],
});
