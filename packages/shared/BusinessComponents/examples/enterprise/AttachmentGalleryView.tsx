import { AttachmentGalleryView } from "../../enterprise/AttachmentGalleryView";

export function AttachmentGalleryViewExample() {
  return (
    <AttachmentGalleryView
      attachments={[
        {
          id: "attachment-1",
          name: "Quote.pdf",
          mediaType: "application/pdf",
          sizeLabel: "12 KB",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Attachments" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
