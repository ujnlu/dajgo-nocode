import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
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

export interface SourceDocumentValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly language: string;
	readonly revision: string;
}
export type SourceDocumentRecord = AdminRecord<SourceDocumentValues>;
export interface CodeEditorViewActions {
	readonly saveSource: {
		readonly documentId: string;
		readonly value: string;
		readonly expectedRevision: string;
	};
}
export type CodeEditorViewAppearance = AdminAppearance;
export interface CodeEditorViewProps
	extends AdminBaseProps<SourceDocumentRecord, CodeEditorViewActions> {
	readonly value: string;
	readonly onValueChange?: (value: string) => void;
}

export function CodeEditorView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	value,
	onValueChange,
}: CodeEditorViewProps) {
	const records = coreRecords(suppliedRecords);
	const document = records[0];
	const saveSource = actions?.custom?.saveSource;
	const canSave =
		permissions.actions?.saveSource === true &&
		saveSource !== undefined &&
		document !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Source editor"}>
			<section
				data-view="CodeEditorView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<form
					data-semantic-section="source-document"
					aria-label={labels.form ?? "Source document editor"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
					onSubmit={(event) => {
						event.preventDefault();
						if (canSave) {
							saveSource({
								documentId: document.id,
								value,
								expectedRevision: document.values.revision,
							});
						}
					}}
				>
					{document ? (
						<header
							className={adminSlotClassName(appearance, "item", "grid gap-1")}
						>
							<h3>{document.values.title}</h3>
							<p>
								{document.values.language} · {document.values.revision}
							</p>
						</header>
					) : null}
					<Textarea
						aria-label={labels.content ?? "Source content"}
						value={value}
						spellCheck={false}
						onChange={(event) => onValueChange?.(event.currentTarget.value)}
					/>
					<div
						className={adminSlotClassName(appearance, "actions", "flex gap-2")}
					>
						{canSave ? (
							<Button type="submit" data-action="saveSource">
								{labels.save ?? "Save source"}
							</Button>
						) : null}
					</div>
				</form>
			</section>
		</BusinessSurface>
	);
}

export const codeEditorViewDescriptor = defineAdminDescriptor({
	name: "CodeEditorView",
	description:
		"Controlled source text with explicit change and save callbacks.",
	capabilities: ["source-text", "controlled-input", "save-intent"],
	useWhen: "Portable source text needs host-controlled editing.",
	avoidWhen: "Source would be evaluated or dynamically imported.",
	requiredInputs: ["records", "state", "labels", "permissions", "value"],
	actions: ["saveSource"],
	baseComponents: ["Textarea", "Button"],
});
