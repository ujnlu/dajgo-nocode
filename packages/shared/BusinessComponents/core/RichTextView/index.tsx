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

export interface TextDocumentValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly title: string;
	readonly format: "plain-text" | "markdown";
	readonly revision: string;
}
export type TextDocumentRecord = AdminRecord<TextDocumentValues>;
export interface RichTextViewActions {
	readonly saveDocument: {
		readonly documentId: string;
		readonly value: string;
		readonly expectedRevision: string;
	};
}
export type RichTextViewAppearance = AdminAppearance;
export interface RichTextViewProps
	extends AdminBaseProps<TextDocumentRecord, RichTextViewActions> {
	readonly value: string;
	readonly onValueChange?: (value: string) => void;
}

function ReadOnlyDocument({ value }: { readonly value: string }) {
	return (
		<article data-content="document-preview" className="grid gap-3">
			{value.split("\n").map((line, index) => {
				const text = line.trim();
				if (!text) return null;
				if (text.startsWith("## ")) return <h4 key={`${index}-${text}`}>{text.slice(3)}</h4>;
				return <p key={`${index}-${text}`}>{text}</p>;
			})}
		</article>
	);
}

export function RichTextView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
	value,
	onValueChange,
}: RichTextViewProps) {
	const records = coreRecords(suppliedRecords);
	const document = records[0];
	const saveDocument = actions?.custom?.saveDocument;
	const canSave =
		permissions.actions?.saveDocument === true &&
		saveDocument !== undefined &&
		document !== undefined;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Document"}>
			<section
				data-view="RichTextView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<form
					data-semantic-section="controlled-document-text"
					aria-label={labels.form ?? "Document text editor"}
					className={adminSlotClassName(appearance, "list", "grid gap-3")}
					onSubmit={(event) => {
						event.preventDefault();
						if (canSave) {
							saveDocument({
								documentId: document.id,
								value,
								expectedRevision: document.values.revision,
							});
						}
					}}
				>
					{canSave && document ? (
						<header
							className={adminSlotClassName(appearance, "item", "grid gap-1")}
						>
							<h3>{document.values.title}</h3>
							{canSave ? <p>{labels.format ?? document.values.format}</p> : null}
						</header>
					) : null}
					{canSave ? (
						<Textarea
							aria-label={labels.content ?? "Document content"}
							value={value}
							onChange={(event) => onValueChange?.(event.currentTarget.value)}
						/>
					) : (
						<ReadOnlyDocument value={value} />
					)}
					<div
						className={adminSlotClassName(appearance, "actions", "flex gap-2")}
					>
						{canSave ? (
							<Button type="submit" data-action="saveDocument">
								{labels.save ?? "Save document"}
							</Button>
						) : null}
					</div>
				</form>
			</section>
		</BusinessSurface>
	);
}

export const richTextViewDescriptor = defineAdminDescriptor({
	name: "RichTextView",
	description: "Controlled document text with change and save callbacks.",
	capabilities: ["document-text", "controlled-input", "save-intent"],
	useWhen: "Portable document text needs host-controlled editing.",
	avoidWhen: "HTML injection or dynamic execution is required.",
	requiredInputs: ["records", "state", "labels", "permissions", "value"],
	actions: ["saveDocument"],
	baseComponents: ["Textarea", "Button"],
});
