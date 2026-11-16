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

export interface WizardStepValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly description: string;
	readonly order: number;
}
export type WizardStepRecord = AdminRecord<WizardStepValues>;
export interface WizardStepValidation {
	readonly valid: boolean;
	readonly message?: string;
}
export interface WizardViewActions {
	readonly nextStep: { readonly stepId: string };
	readonly backStep: { readonly stepId: string };
	readonly complete: { readonly stepId: string };
}
export type WizardViewAppearance = AdminAppearance;
export interface WizardViewProps
	extends AdminBaseProps<WizardStepRecord, WizardViewActions> {
	readonly currentStepId?: string;
	readonly validation?: Readonly<Record<string, WizardStepValidation>>;
}

export function WizardView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	currentStepId = suppliedRecords[0]?.id,
	validation = {},
}: WizardViewProps) {
	const records = coreRecords(suppliedRecords);
	const ordered = [...records].sort(
		(left, right) => left.values.order - right.values.order,
	);
	const currentStep =
		ordered.find((record) => record.id === currentStepId) ?? ordered[0];
	const currentValidation = currentStep
		? validation[currentStep.id]
		: undefined;
	const canProgress = currentValidation?.valid !== false;
	const callbacks = actions?.custom;
	const backStep = callbacks?.backStep;
	const nextStep = callbacks?.nextStep;
	const complete = callbacks?.complete;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Steps"}>
			<section
				data-view="WizardView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<nav
					data-semantic-section="ordered-wizard-steps"
					aria-label={labels.collection ?? "Wizard steps"}
				>
					<ol
						className={adminSlotClassName(
							appearance,
							"list",
							"grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]",
						)}
					>
						{ordered.map((record, index) => (
							<li
								key={record.id}
								aria-current={
									record.id === currentStep?.id ? "step" : undefined
								}
								className={adminSlotClassName(
									appearance,
									"item",
									"rounded-md border p-3",
								)}
							>
								<span aria-hidden="true">{index + 1}. </span>
								{record.values.title}
							</li>
						))}
					</ol>
				</nav>
				{currentStep ? (
					<article aria-labelledby={`wizard-${currentStep.id}`}>
						<h3 id={`wizard-${currentStep.id}`}>{currentStep.values.title}</h3>
						<p>{currentStep.values.description}</p>
						{currentValidation?.message ? (
							<p role="status">{currentValidation.message}</p>
						) : null}
						<div
							className={adminSlotClassName(
								appearance,
								"actions",
								"flex flex-wrap gap-2",
							)}
						>
							{permissions.actions?.backStep === true &&
							backStep !== undefined ? (
								<Button
									type="button"
									variant="outline"
									data-action="backStep"
									onClick={() => backStep({ stepId: currentStep.id })}
								>
									{labels.back ?? "Back"}
								</Button>
							) : null}
							{permissions.actions?.nextStep === true &&
							nextStep !== undefined ? (
								<Button
									type="button"
									data-action="nextStep"
									disabled={!canProgress}
									onClick={() => nextStep({ stepId: currentStep.id })}
								>
									{labels.next ?? "Next"}
								</Button>
							) : null}
							{permissions.actions?.complete === true &&
							complete !== undefined ? (
								<Button
									type="button"
									data-action="complete"
									disabled={!canProgress}
									onClick={() => complete({ stepId: currentStep.id })}
								>
									{labels.complete ?? "Complete"}
								</Button>
							) : null}
						</div>
					</article>
				) : null}
			</section>
		</BusinessSurface>
	);
}

export const wizardViewDescriptor = defineAdminDescriptor({
	name: "WizardView",
	description: "Ordered controlled steps with host-owned validation.",
	capabilities: ["ordered-steps", "validation-state", "navigation-intents"],
	useWhen: "A multi-step flow needs explicit progress and validation state.",
	avoidWhen: "The view would infer validation or completion authority.",
	actions: ["nextStep", "backStep", "complete"],
	baseComponents: ["Button"],
});
