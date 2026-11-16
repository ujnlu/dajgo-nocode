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

export type RoleEffect = "grant" | "deny" | "unset";
export interface RoleGrantValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly scope: string;
	readonly effect: RoleEffect;
	readonly revision: string;
}

export type RoleGrantRecord = AdminRecord<RoleGrantValues>;

export interface RoleManagerViewActions {
	readonly changeRole: {
		readonly roleId: string;
		readonly scope: string;
		readonly from: RoleEffect;
		readonly to: RoleEffect;
		readonly expected: string;
	};
}

export type RoleManagerViewAppearance = AdminAppearance;
export type RoleManagerViewProps = AdminBaseProps<
	RoleGrantRecord,
	RoleManagerViewActions
>;

export function RoleManagerView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: RoleManagerViewProps) {
	const records = coreRecords(suppliedRecords);
	const changeRole = actions?.custom?.changeRole;
	const canChange =
		permissions.actions?.changeRole === true && changeRole !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Roles"}>
			<section
				data-view="RoleManagerView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<Table
					data-semantic-section="role-grant-matrix"
					aria-label={labels.collection ?? "Role grant matrix"}
					className={adminSlotClassName(appearance, "list", "w-full text-left")}
				>
					<TableHeader>
						<TableRow>
							<TableHead scope="col">{labels.role ?? "Role"}</TableHead>
							<TableHead scope="col">{labels.scope ?? "Scope"}</TableHead>
							<TableHead scope="col">{labels.effect ?? "Effect"}</TableHead>
							<TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{records.map((record) => (
							<TableRow
								key={record.id}
								data-record-id={record.id}
								className={adminSlotClassName(appearance, "item", "border-t")}
							>
								<TableHead scope="row">{record.values.title}</TableHead>
								<TableCell>{record.values.scope}</TableCell>
								<TableCell>{record.values.effect}</TableCell>
								<TableCell
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex gap-2",
									)}
								>
									{(["grant", "deny"] as const).map((to) =>
										canChange && to !== record.values.effect ? (
											<Button
												key={to}
												type="button"
												variant="outline"
												data-action={`${to}Role`}
												onClick={() =>
													changeRole({
														roleId: record.id,
														scope: record.values.scope,
														from: record.values.effect,
														to,
														expected: record.values.revision,
													})
												}
											>
												{labels[to] ?? to}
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

export const roleManagerViewDescriptor = defineAdminDescriptor({
	name: "RoleManagerView",
	description: "Role grant matrix with permission-gated host callbacks.",
	capabilities: ["role-matrix", "grant-display", "role-actions"],
	useWhen: "Administrators inspect or request role changes.",
	avoidWhen: "Display state would be treated as authorization.",
	actions: ["changeRole"],
	baseComponents: ["Button", "Table"],
});
