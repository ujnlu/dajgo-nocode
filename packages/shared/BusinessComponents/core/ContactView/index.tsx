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

export interface ContactValues extends Readonly<Record<string, BusinessValue>> {
	readonly displayName: string;
	readonly organization: string;
	readonly role: string;
	readonly email: string;
	readonly phone: string;
}

export type ContactRecord = AdminRecord<ContactValues>;
export interface ContactViewActions {
	readonly selectContact: { readonly contactId: string };
}
export type ContactViewAppearance = AdminAppearance;
export type ContactViewProps = AdminBaseProps<
	ContactRecord,
	ContactViewActions
>;

export function ContactView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: ContactViewProps) {
	const records = coreRecords(suppliedRecords);
	const selectContact = actions?.custom?.selectContact;
	const canSelect =
		permissions.actions?.selectContact === true && selectContact !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Contacts"}>
			<section
				data-view="ContactView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<address
					data-semantic-section="structured-contacts"
					className={adminSlotClassName(
						appearance,
						"list",
						"grid gap-3 not-italic",
					)}
				>
					{records.map((record) => (
						<article
							key={record.id}
							data-record-id={record.id}
							className={adminSlotClassName(
								appearance,
								"item",
								"grid gap-2 rounded-md border p-4",
							)}
						>
							<header>
								<h3>{record.values.displayName}</h3>
								<p>
									{record.values.role} · {record.values.organization}
								</p>
							</header>
							<a href={`mailto:${record.values.email}`}>
								{record.values.email}
							</a>
							{record.values.phone ? (
								<a href={`tel:${record.values.phone}`}>{record.values.phone}</a>
							) : null}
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
										data-action="selectContact"
										onClick={() => selectContact({ contactId: record.id })}
									>
										{labels.select ?? "Open contact"}
									</Button>
								) : null}
							</div>
						</article>
					))}
				</address>
			</section>
		</BusinessSurface>
	);
}

export const contactViewDescriptor = defineAdminDescriptor({
	name: "ContactView",
	description: "Structured host-provided contact semantics.",
	capabilities: ["contact-profile", "structured-fields", "selection"],
	useWhen: "Known contact fields need structured presentation.",
	avoidWhen: "Private contact data would be invented.",
	actions: ["selectContact"],
	baseComponents: ["Button"],
});
