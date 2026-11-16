import { PriceBookView } from "../../enterprise/PriceBookView";

export function PriceBookViewExample() {
  return (
    <PriceBookView
      entries={[
        {
          id: "price-1",
          productLabel: "Seat",
          price: 12,
          currency: "USD",
          status: "active",
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Price book" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
