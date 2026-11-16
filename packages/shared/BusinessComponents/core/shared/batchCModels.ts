import type {
	BusinessActions,
	BusinessAppearance,
	BusinessDataState,
	BusinessPermissions,
	BusinessRecord,
	BusinessValue,
} from "../../contracts";
import { resolveCoreAppearanceClassName } from "./coreAppearance";
import { coreDataStates, defineCoreDescriptor } from "./descriptor";

export type AdminAppearance = BusinessAppearance<
	"workspace" | "compact" | "focus",
	"root" | "list" | "item" | "actions"
>;

export type AdminRecord<
	TValues extends Readonly<Record<string, BusinessValue>>,
> = Readonly<{
	id: string;
	values: TValues;
}>;

export function resolveAdminAppearanceClassName(
	appearance: AdminAppearance | undefined,
): string {
	const variant = appearance?.variant ?? "workspace";
	const structure =
		variant === "compact"
			? "grid min-w-0 gap-2 text-sm"
			: variant === "focus"
				? "grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(14rem,1fr)]"
				: "grid min-w-0 gap-4";
	return [structure, resolveCoreAppearanceClassName(appearance)]
		.filter(Boolean)
		.join(" ");
}

export function adminSlotClassName(
	appearance: AdminAppearance | undefined,
	slot: "list" | "item" | "actions",
	structuralClassName: string,
): string {
	return [structuralClassName, appearance?.classNames?.[slot]]
		.filter(Boolean)
		.join(" ");
}

export interface AdminBaseProps<
	TRecord extends BusinessRecord,
	TActions extends object,
> {
	readonly records: readonly TRecord[];
	readonly state: BusinessDataState;
	readonly labels: Readonly<Record<string, string | undefined>>;
	readonly permissions: BusinessPermissions<TActions>;
	readonly actions?: BusinessActions<
		TRecord,
		TRecord["values"],
		{ readonly recordId: string; readonly values: Partial<TRecord["values"]> },
		TActions
	>;
	readonly appearance?: AdminAppearance;
}
export function defineAdminDescriptor(config: {
	readonly name: string;
	readonly description: string;
	readonly capabilities: readonly string[];
	readonly useWhen: string;
	readonly avoidWhen: string;
	readonly requiredInputs?: readonly string[];
	readonly actions: readonly string[];
	readonly baseComponents: readonly string[];
}) {
	return defineCoreDescriptor({
		...config,
		category: "core",
		industryTags: ["cross-industry"],
		useWhen: [config.useWhen],
		avoidWhen: [config.avoidWhen],
		variants: ["workspace", "compact", "focus"],
		sharedComponents: ["BusinessSurface"],
		requiredInputs: config.requiredInputs ?? [
			"records",
			"state",
			"labels",
			"permissions",
		],
		states: coreDataStates,
		responsive: ["semantic regions retain accessible order"],
		copyRoot: `core/${config.name}`,
		example: `examples/core/${config.name}.tsx`,
	});
}
