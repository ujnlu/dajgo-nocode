import { GoalProgressView } from "../../enterprise/GoalProgressView";

export function GoalProgressViewExample() {
  return (
    <GoalProgressView
      goals={[
        {
          id: "goal-1",
          label: "Quarter target",
          status: "on-track",
          suppliedCurrent: 82,
          suppliedTarget: 100,
          suppliedPercent: 82,
        },
      ]}
      state={{ status: "ready" }}
      labels={{ title: "Goal progress" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
