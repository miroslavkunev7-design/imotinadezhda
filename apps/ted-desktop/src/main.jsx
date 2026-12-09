import { PRODUCT } from "./lib/os.js"; // first: sets html.os-mac before anything is drawn
import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/style.css";
import "./styles/desktop.css";
import "./styles/layout.css";
import "./styles/agent.css";
import "./styles/premium.css"; // 0.1.5: premium palette, menus, settings, typography and speed
import "./styles/mac.css"; // 0.1.8: white with red elements, only under html.os-mac – after everything else
import "./styles/web.css";
import "./styles/dot.css"; // 0.1.13.4: долната лента, Дот и облачният компютър
import "./styles/gx.css"; // 0.1.13.5: новата подредба като ChatGPT (артефактът „Тед – нова подредба“)
import "./styles/plan.css"; // 0.1.13.5: карти на плана (PlanCards.jsx) – напредък, етапи, обобщение с числа
import "./styles/light.css"; // 0.1.13.7: „Светла“ тема (Настройки › Тема) – генерирана от scripts/gen-light.mjs, само извън Mac
import { initBridge } from "./bridge.js";
import App from "./App.jsx";

// Last line of defence: a rendering error shows a plain message instead of a blank window.
class Guard extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Frame>
        <p className="no-bridge">Възникна грешка в интерфейса на програмата. Запазените чатове не са засегнати.</p>
        <button className="b wine" onClick={() => window.location.reload()}>Зареди отново</button>
      </Frame>
    );
  }
}

function Frame({ children }) {
  return (
    <div className="shell">
      <div className="winbar"><b>Тед</b><span className="wb-sub">Имоти Надежда · {PRODUCT}</span></div>
      <div className="login">{children}</div>
    </div>
  );
}

const root = createRoot(document.getElementById("root"));
initBridge().then(
  (bridge) => root.render(bridge
    ? <Guard><App /></Guard>
    : <Frame><p className="no-bridge">Този екран работи само вътре в програмата „{PRODUCT}“.</p></Frame>),
  () => root.render(<Frame><p className="no-bridge">Програмата не успя да стартира интерфейса.</p></Frame>),
);
