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

export interface PortableFileValues
	extends Readonly<Record<string, BusinessValue>> {
	readonly name: string;
	readonly mediaType: string;
	readonly size: number;
	readonly modifiedAt: string;
	readonly kind: "file" | "folder";
}
export type PortableFileRecord = AdminRecord<PortableFileValues>;
export interface FileManagerViewActions {
	readonly selectFile: { readonly fileId: string };
	readonly uploadFile: { readonly targetId: string };
	readonly downloadFile: { readonly fileId: string };
	readonly deleteFile: { readonly fileId: string };
}
export type FileManagerViewAppearance = AdminAppearance;
export type FileManagerViewProps = AdminBaseProps<
	PortableFileRecord,
	FileManagerViewActions
>;

export function FileManagerView({
	records: suppliedRecords,
	state,
	labels,
	permissions,
	actions,
	appearance,
}: FileManagerViewProps) {
	const records = coreRecords(suppliedRecords);
	const callbacks = actions?.custom;

	return (
		<BusinessSurface state={state} title={labels.title ?? "Files"}>
			<section
				data-view="FileManagerView"
				data-variant={appearance?.variant ?? "workspace"}
				className={resolveAdminAppearanceClassName(appearance)}
			>
				<Table
					data-semantic-section="portable-file-metadata"
					aria-label={labels.collection ?? "Portable files"}
					className={adminSlotClassName(appearance, "list", "w-full text-left")}
				>
					<TableHeader>
						<TableRow>
							<TableHead scope="col">{labels.file ?? "File"}</TableHead>
							<TableHead scope="col">{labels.type ?? "Type"}</TableHead>
							<TableHead scope="col">{labels.size ?? "Size"}</TableHead>
							<TableHead scope="col">{labels.modified ?? "Modified"}</TableHead>
							<TableHead scope="col">{labels.actions ?? "Actions"}</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{records.map((record) => {
							const selectFile = callbacks?.selectFile;
							const uploadFile = callbacks?.uploadFile;
							const downloadFile = callbacks?.downloadFile;
							const deleteFile = callbacks?.deleteFile;
							return (
								<TableRow
									key={record.id}
									className={adminSlotClassName(appearance, "item", "border-t")}
								>
									<TableHead scope="row">{record.values.name}</TableHead>
									<TableCell>{record.values.mediaType}</TableCell>
									<TableCell>{record.values.size}</TableCell>
									<TableCell>{record.values.modifiedAt}</TableCell>
									<TableCell
										className={adminSlotClassName(
											appearance,
											"actions",
											"flex flex-wrap gap-2",
										)}
									>
										{permissions.actions?.selectFile === true &&
										selectFile !== undefined ? (
											<Button
												type="button"
												variant="outline"
												data-action="selectFile"
												onClick={() => selectFile({ fileId: record.id })}
											>
												{labels.selectFile ?? "Select"}
											</Button>
										) : null}
										{permissions.actions?.uploadFile === true &&
										uploadFile !== undefined ? (
											<Button
												type="button"
												variant="outline"
												data-action="uploadFile"
												onClick={() => uploadFile({ targetId: record.id })}
											>
												{labels.uploadFile ?? "Upload"}
											</Button>
										) : null}
										{permissions.actions?.downloadFile === true &&
										downloadFile !== undefined ? (
											<Button
												type="button"
												variant="outline"
												data-action="downloadFile"
												onClick={() => downloadFile({ fileId: record.id })}
											>
												{labels.downloadFile ?? "Download"}
											</Button>
										) : null}
										{permissions.actions?.deleteFile === true &&
										deleteFile !== undefined ? (
											<Button
												type="button"
												variant="outline"
												data-action="deleteFile"
												onClick={() => deleteFile({ fileId: record.id })}
											>
												{labels.deleteFile ?? "Delete"}
											</Button>
										) : null}
									</TableCell>
								</TableRow>
							);
						})}
					</TableBody>
				</Table>
			</section>
		</BusinessSurface>
	);
}

export const fileManagerViewDescriptor = defineAdminDescriptor({
	name: "FileManagerView",
	description: "Portable file metadata with typed host transfer intents.",
	capabilities: ["file-metadata", "selection", "transfer-intents"],
	useWhen: "A host manages file records without exposing a local filesystem.",
	avoidWhen: "Repository or filesystem access is required.",
	actions: ["selectFile", "uploadFile", "downloadFile", "deleteFile"],
	baseComponents: ["Button", "Table"],
});
