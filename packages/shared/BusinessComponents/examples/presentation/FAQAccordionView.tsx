import { FAQAccordionView } from "../../presentation/FAQAccordionView";

export default function FAQAccordionViewExample() {
  return (
    <FAQAccordionView
      state={{ status: "ready" }}
      labels={{ title: "Frequently asked questions" }}
      items={[
        {
          id: "timing",
          question: "When does access begin?",
          answer: "Access begins immediately after confirmation.",
        },
      ]}
    />
  );
}
