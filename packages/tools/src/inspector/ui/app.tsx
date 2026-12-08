import { useState } from "react";
import type { InspectorModel } from "../model.js";
import { useInspector } from "./hooks.js";
import {
  ConfigPanel,
  FaultsPanel,
  PerformancePanel,
  RequestsPanel,
  RoundsPanel,
  StatePanel,
  TimelinePanel,
  WalletPanel,
} from "./panels.js";
import { FramePanel } from "./frame-debugger.js";

export type InspectorTab =
  | "timeline"
  | "requests"
  | "state"
  | "rounds"
  | "wallet"
  | "config"
  | "performance"
  | "frame"
  | "faults";

const TABS: readonly { readonly id: InspectorTab; readonly label: string }[] = [
  { id: "faults", label: "Faults" },
  { id: "timeline", label: "Timeline" },
  { id: "requests", label: "Requests" },
  { id: "state", label: "State" },
  { id: "rounds", label: "Rounds" },
  { id: "wallet", label: "Wallet" },
  { id: "config", label: "Config" },
  { id: "performance", label: "Performance" },
  { id: "frame", label: "Draw calls" },
];

export function InspectorApp({
  model,
  initialTab = "faults",
}: {
  readonly model: InspectorModel;
  readonly initialTab?: InspectorTab;
}) {
  const state = useInspector(model);
  const [tab, setTab] = useState<InspectorTab>(initialTab);
  const props = { model, state };
  return (
    <div className="lgs-root lgi-root">
      <header className="lgi-header">
        <h1>Architecture inspector</h1>
        <p className="lgs-status">
          Client <strong>{state.snapshot.state}</strong> · round{" "}
          <strong>{state.snapshot.round?.state ?? "—"}</strong> · {model.log.timeline.length} events
          {state.scenario.running !== null && <> · scenario running</>}
        </p>
      </header>
      <nav className="lgi-tabs" aria-label="Inspector panels">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className="lgs-tab"
            aria-pressed={tab === t.id}
            onClick={() => {
              setTab(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {state.message !== null && (
        <p
          className={`lgs-message ${state.message.kind === "error" ? "lgs-error" : "lgs-success"}`}
          role={state.message.kind === "error" ? "alert" : "status"}
        >
          {state.message.text}
        </p>
      )}
      <div className="lgi-panel">
        {tab === "timeline" && <TimelinePanel {...props} />}
        {tab === "requests" && <RequestsPanel {...props} />}
        {tab === "state" && <StatePanel {...props} />}
        {tab === "rounds" && <RoundsPanel {...props} />}
        {tab === "wallet" && <WalletPanel {...props} />}
        {tab === "config" && <ConfigPanel {...props} />}
        {tab === "performance" && <PerformancePanel {...props} />}
        {tab === "frame" && <FramePanel {...props} />}
        {tab === "faults" && <FaultsPanel {...props} />}
      </div>
    </div>
  );
}
