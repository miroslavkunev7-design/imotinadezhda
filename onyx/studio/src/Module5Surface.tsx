import { lazy, Suspense } from "react";
import CalculatorCard from "./CalculatorCard";
import ChartCard from "./ChartCard";
import DynamicUIRenderer, { InteractiveCard, type SurfaceRecord } from "./DynamicUIRenderer";
import FormCard from "./FormCard";
import InteractiveTable from "./InteractiveTable";
import { Guard, Loading } from "./ui";
import WebAppSandbox from "./WebAppSandbox";

const MapCard = lazy(() => import("./MapCard"));
const BROKEN = <p className="hint mt-3">Този изглед не може да се покаже.</p>;

/** One broken surface must not take the conversation with it. */
export default function Module5Surface({ spec }: { spec: SurfaceRecord }) {
  return (
    <Guard fallback={BROKEN}>
      <Suspense fallback={<Loading label="Отварям…" />}>
        <Surface spec={spec} />
      </Suspense>
    </Guard>
  );
}

function Surface({ spec }: { spec: SurfaceRecord }) {
  switch (String(spec.type || "")) {
    case "dynamic_ui":
      return <DynamicUIRenderer spec={spec} />;
    case "interactive_card":
      return <InteractiveCard spec={spec} />;
    case "chart":
      return <ChartCard spec={spec} />;
    case "form":
      return <FormCard spec={spec} />;
    case "calculator":
      return <CalculatorCard spec={spec} />;
    case "interactive_table":
      return <InteractiveTable spec={spec} />;
    case "map":
      return <MapCard spec={spec} />;
    case "web_app":
      return <WebAppSandbox spec={spec} />;
    default:
      return null;
  }
}
