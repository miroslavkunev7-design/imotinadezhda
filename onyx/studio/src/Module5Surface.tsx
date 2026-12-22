import DynamicUIRenderer, { ChartCard, FormCard, InteractiveCard, type SurfaceRecord } from "./DynamicUIRenderer";
import InteractiveTable from "./InteractiveTable";
import MapCard from "./MapCard";
import WebAppSandbox from "./WebAppSandbox";

export default function Module5Surface({ spec }: { spec: SurfaceRecord }) {
  const type = String(spec.type || "");
  if (type === "dynamic_ui") return <DynamicUIRenderer spec={spec} />;
  if (type === "interactive_card") return <InteractiveCard spec={spec} />;
  if (type === "chart") return <ChartCard spec={spec} />;
  if (type === "form") return <FormCard spec={spec} />;
  if (type === "interactive_table") return <InteractiveTable spec={spec} />;
  if (type === "map") return <MapCard spec={spec} />;
  if (type === "web_app") return <WebAppSandbox spec={spec} />;
  return null;
}
