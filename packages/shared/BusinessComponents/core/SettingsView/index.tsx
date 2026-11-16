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

export type SettingScalar = string | number | boolean;
export interface SettingSectionValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly description: string;
	readonly valueType: "text" | "number" | "boolean";
	readonly revision: string;
}
export type SettingSectionRecord = AdminRecord<SettingSectionValues>;
export interface SettingsViewActions {
	readonly saveSettings: {
		readonly sectionId: string;
		readonly value: SettingScalar;
		readonly expectedRevision: string;
	};
}
export type SettingsViewAppearance = AdminAppearance;
export interface SettingsViewProps
	extends AdminBaseProps<SettingSectionRecord, SettingsViewActions> {
	readonly values: Readonly<Record<string, SettingScalar>>;
	readonly onValueChange?: (sectionId: string, value: SettingScalar) => void;
}

function parseSettingValue(
	raw: string,
	type: SettingSectionValues["valueType"],
) {
	if (type === "number") {
		return Number(raw);
	}
	if (type === "boolean") {
		return raw === "true";
	}
	return raw;
}

export function SettingsView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	values,
	onValueChange,
}: SettingsViewProps) {
	const records = coreRecords(suppliedRecords);
	const saveSettings = actions?.custom?.saveSettings;
	const canSave =
		permissions.actions?.saveSettings === true && saveSettings !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Settings"}>
			<section
				data-view="SettingsView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<div
					data-semantic-section="typed-setting-sections"
					className={adminSlotClassName(appearance, "list", "grid gap-4")}
				>
					{records.map((record) => {
						const currentValue = values[record.id] ?? "";
						const inputType =
							record.values.valueType === "number" ? "number" : "text";
						return (
							<form
								key={record.id}
								className={adminSlotClassName(
									appearance,
									"item",
									"grid gap-2 rounded-md border p-4",
								)}
								onSubmit={(event) => {
									event.preventDefault();
									if (canSave) {
										saveSettings({
											sectionId: record.id,
											value: currentValue,
											expectedRevision: record.values.revision,
										});
									}
								}}
							>
								<label htmlFor={`setting-${record.id}`}>
									<strong>{record.values.title}</strong>
									<span>{record.values.description}</span>
								</label>
								<Input
									id={`setting-${record.id}`}
									type={inputType}
									disabled={!canSave}
									value={String(currentValue)}
									onChange={(event) =>
										onValueChange?.(
											record.id,
											parseSettingValue(
												event.currentTarget.value,
												record.values.valueType,
											),
										)
									}
								/>
								<div
									className={adminSlotClassName(
										appearance,
										"actions",
										"flex gap-2",
									)}
								>
									{canSave ? (
										<Button type="submit" data-action="saveSettings">
											{labels.save ?? "Save setting"}
										</Button>
									) : null}
								</div>
							</form>
						);
					})}
				</div>
			</section>
		</BusinessSurface>
	);
}

export const settingsViewDescriptor = defineAdminDescriptor({
	name: "SettingsView",
	description: "Controlled settings sections and typed values.",
	capabilities: ["settings-sections", "controlled-values", "save-intent"],
	useWhen: "Host-owned settings need explicit editing.",
	avoidWhen: "The component would persist configuration itself.",
	requiredInputs: ["records", "state", "labels", "permissions", "values"],
	actions: ["saveSettings"],
	baseComponents: ["Input", "Button"],
});
