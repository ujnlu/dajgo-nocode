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

export interface ProfileValues extends Readonly<Record<string, BusinessValue>> {
	readonly displayName: string;
	readonly headline: string;
	readonly locale: string;
	readonly timezone: string;
	readonly status: string;
}

export type ProfileRecord = AdminRecord<ProfileValues>;
export interface ProfileViewActions {
	readonly selectProfile: { readonly profileId: string };
}
export type ProfileViewAppearance = AdminAppearance;
export type ProfileViewProps = AdminBaseProps<
	ProfileRecord,
	ProfileViewActions
>;

export function ProfileView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: ProfileViewProps) {
	const records = coreRecords(suppliedRecords);
	const selectProfile = actions?.custom?.selectProfile;
	const canSelect =
		permissions.actions?.selectProfile === true && selectProfile !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Profiles"}>
			<section
				data-view="ProfileView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<ul
					data-semantic-section="profile-directory"
					aria-label={labels.collection ?? "Profile directory"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
				>
					{records.map((record) => (
						<li
							key={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-3 rounded-md border p-4",
							)}
						>
							<header>
								<h3>{record.values.displayName}</h3>
								<p>{record.values.headline}</p>
							</header>
							<dl className="grid grid-cols-3 gap-3">
								<div>
									<dt>{labels.locale ?? "Locale"}</dt>
									<dd>{record.values.locale}</dd>
								</div>
								<div>
									<dt>{labels.timezone ?? "Timezone"}</dt>
									<dd>{record.values.timezone}</dd>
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
									"flex gap-2",
								)}
							>
								{canSelect ? (
									<Button
										type="button"
										variant="outline"
										data-action="selectProfile"
										onClick={() => selectProfile({ profileId: record.id })}
									>
										{labels.select ?? "Open profile"}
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

export const profileViewDescriptor = defineAdminDescriptor({
	name: "ProfileView",
	description: "Structured host-provided profile semantics.",
	capabilities: ["profile", "structured-fields", "selection"],
	useWhen: "Known profile fields need structured presentation.",
	avoidWhen: "Private profile data would be invented.",
	actions: ["selectProfile"],
	baseComponents: ["Button"],
});
