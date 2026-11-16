import { ForecastTrendView } from "../../enterprise/ForecastTrendView";

export function ForecastTrendViewExample() {
  return (
    <ForecastTrendView
      points={[
        {
          id: "period-1",
          periodLabel: "Q3",
          suppliedForecast: 120,
          suppliedActual: 110,
        },
      ]}
      currency="USD"
      state={{ status: "ready" }}
      labels={{ title: "Forecast trend" }}
      permissions={{ canCreate: false, canUpdate: false, canDelete: false }}
    />
  );
}
