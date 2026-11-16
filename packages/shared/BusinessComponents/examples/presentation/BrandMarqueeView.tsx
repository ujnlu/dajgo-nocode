import { BrandMarqueeView } from "../../presentation/BrandMarqueeView";

export default function BrandMarqueeViewExample() {
  return (
    <BrandMarqueeView
      state={{ status: "ready" }}
      labels={{ title: "Partner network", activate: "Open profile" }}
      items={[
        { id: "one", name: "Northwind", mark: "N" },
        { id: "two", name: "Contoso", mark: "C" },
      ]}
      permissions={{
        canCreate: false,
        canUpdate: false,
        canDelete: false,
        actions: { activate: true },
      }}
      onActivate={() => undefined}
    />
  );
}
