import { TestimonialWallView } from "../../presentation/TestimonialWallView";

export default function TestimonialWallViewExample() {
  return (
    <TestimonialWallView
      state={{ status: "ready" }}
      labels={{ title: "Customer stories" }}
      items={[
        {
          id: "one",
          quote: "The shared workflow gives our team a reliable daily rhythm.",
          attribution: "Alex Morgan",
          role: "Operations lead",
          trustLabel: "Verified customer",
        },
      ]}
    />
  );
}
