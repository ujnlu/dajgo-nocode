import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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

export interface LoginProviderValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly kind: "password" | "token" | "sso";
	readonly hint: string;
}
export type LoginProviderRecord = AdminRecord<LoginProviderValues>;
export interface LoginViewActions {
	readonly submitIntent: {
		readonly providerId: string;
		readonly credential: string;
	};
}
export type LoginViewAppearance = AdminAppearance;
export interface LoginViewProps
	extends AdminBaseProps<LoginProviderRecord, LoginViewActions> {
	readonly selectedProviderId: string;
	readonly credential: string;
	readonly onProviderChange?: (providerId: string) => void;
	readonly onCredentialChange?: (credential: string) => void;
}

export function LoginView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	selectedProviderId,
	credential,
	onProviderChange,
	onCredentialChange,
}: LoginViewProps) {
	const records = coreRecords(suppliedRecords);
	const provider =
		records.find((record) => record.id === selectedProviderId) ?? records[0];
	const submitIntent = actions?.custom?.submitIntent;
	const canSubmit =
		permissions.actions?.submitIntent === true &&
		submitIntent !== undefined &&
		provider !== undefined &&
		credential.length > 0;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Sign in"}>
			<section
				data-view="LoginView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<form
					data-semantic-section="authentication-intent"
					aria-label={labels.form ?? "Authentication intent"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
					onSubmit={(event) => {
						event.preventDefault();
						if (canSubmit) {
							submitIntent({
								providerId: provider.id,
								credential,
							});
						}
					}}
				>
					<fieldset
						className={adminSlotClassName(appearance, "item", "grid gap-2")}
					>
						<legend>{labels.provider ?? "Provider"}</legend>
						<RadioGroup
							name="login-provider"
							value={provider?.id}
							onValueChange={(providerId) => onProviderChange?.(providerId)}
						>
							{records.map((record) => (
								<div key={record.id} className="flex items-center gap-2">
									<RadioGroupItem id={`login-provider-${record.id}`} value={record.id} />
									<Label htmlFor={`login-provider-${record.id}`}>
										{record.values.title} · {labels[record.values.kind] ?? record.values.kind}
									</Label>
								</div>
							))}
						</RadioGroup>
					</fieldset>
					<label htmlFor="login-credential">
						{labels.credential ?? "Credential"}
					</label>
					<Input
						id="login-credential"
						name="credential"
						type="password"
						autoComplete="current-password"
						value={credential}
						onChange={(event) =>
							onCredentialChange?.(event.currentTarget.value)
						}
					/>
					<div
						className={adminSlotClassName(appearance, "actions", "flex gap-2")}
					>
						{permissions.actions?.submitIntent === true &&
						submitIntent !== undefined ? (
							<Button
								type="submit"
								data-action="submitIntent"
								disabled={!canSubmit}
							>
								{labels.submit ?? "Continue"}
							</Button>
						) : null}
					</div>
				</form>
			</section>
		</BusinessSurface>
	);
}

export const loginViewDescriptor = defineAdminDescriptor({
	name: "LoginView",
	description: "Controlled credential or provider intent form.",
	capabilities: ["credential-intent", "provider-intent", "controlled-input"],
	useWhen: "A host needs authentication intent input.",
	avoidWhen: "Embedded authentication authority or test accounts are required.",
	requiredInputs: [
		"records",
		"state",
		"labels",
		"permissions",
		"selectedProviderId",
		"credential",
	],
	actions: ["submitIntent"],
	baseComponents: ["Input", "Button", "Label", "RadioGroup"],
});
