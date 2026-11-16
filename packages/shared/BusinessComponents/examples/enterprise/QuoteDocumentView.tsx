import { QuoteDocumentView } from "../../enterprise/QuoteDocumentView";

export function QuoteDocumentViewExample() {
  return (
    <QuoteDocumentView
      quote={{
        id: "quote-1",
        title: "Renewal quote",
        status: "draft",
        currency: "USD",
        lines: [{ id: "line-1", label: "Seat", quantity: 2, unitPrice: 12 }],
      }}
      state={{ status: "ready" }}
      labels={{ title: "Quote document" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
