import { useState } from "react";
import type { LabModel } from "../model.js";
import { useLab } from "./hooks.js";
import {
  BreakdownSection,
  DistributionsSection,
  ExportSection,
  FeatureSection,
  FormulasSection,
  MonteCarloSection,
  OverviewSection,
  WindowSection,
} from "./sections.js";

type Tab =
  | "overview"
  | "breakdown"
  | "distributions"
  | "window"
  | "feature"
  | "monteCarlo"
  | "formulas"
  | "export";

const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "breakdown", label: "RTP breakdown" },
  { id: "distributions", label: "Distributions" },
  { id: "window", label: "Window inspector" },
  { id: "feature", label: "Free spins" },
  { id: "monteCarlo", label: "Monte Carlo" },
  { id: "formulas", label: "Formulas" },
  { id: "export", label: "Report" },
];

export function LabApp({
  model,
  initialTab = "overview",
}: {
  readonly model: LabModel;
  readonly initialTab?: Tab;
}) {
  const state = useLab(model);
  const [tab, setTab] = useState<Tab>(initialTab);
  if (!state.ready && state.snapshot === null) {
    return (
      <div className="lgs-root lgl-root">
        <p className="lgs-note" role="status">
          {state.error ?? "Loading configurations…"}
        </p>
      </div>
    );
  }
  const running = state.exact.status === "running" || state.monteCarlo.status === "running";
  return (
    <div className="lgs-root lgl-root">
      <header className="lgs-header">
        <div>
          <h1>Mathematical laboratory</h1>
          <p className="lgs-status">
            Read-only analysis of a saved configuration version. Heavy work runs in Web Workers.
          </p>
        </div>
        <label className="lgl-version">
          Version
          <select
            value={state.snapshot?.summary.hash ?? ""}
            onChange={(e) => void model.select(e.target.value)}
            aria-describedby={running ? "lgl-switch-note" : undefined}
          >
            {state.versions.map((v) => (
              <option key={v.hash} value={v.hash}>
                {v.title} v{v.version} · {v.hash.slice(0, 8)}
                {v.hash === state.activeHash ? " (active)" : ""}
              </option>
            ))}
          </select>
          {running && (
            <small id="lgl-switch-note" className="lgs-note">
              switching cancels running work
            </small>
          )}
        </label>
      </header>
      {state.error !== null && (
        <p className="lgs-message lgs-error" role="alert">
          {state.error}
        </p>
      )}
      {state.snapshot?.config.features.freeSpins.stickyWilds === true && (
        <p className="lgs-message lgs-warning" role="note">
          <strong>Sticky wilds are on.</strong> The exact figures here treat free spins as
          independent, which held wilds are not: base-game figures are exact, but every free-spins
          and round figure from the exact run does not apply to this version. Use Monte Carlo (which
          holds the wilds) for the round.
        </p>
      )}
      <div className="lgl-body" style={{ marginTop: 16 }}>
        <nav className="lgs-nav" aria-label="Laboratory sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="lgs-nav-item"
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => {
                setTab(t.id);
              }}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <main>
          {tab === "overview" && <OverviewSection lab={model} state={state} />}
          {tab === "breakdown" && <BreakdownSection state={state} />}
          {tab === "distributions" && <DistributionsSection state={state} />}
          {tab === "window" && <WindowSection state={state} />}
          {tab === "feature" && <FeatureSection state={state} />}
          {tab === "monteCarlo" && <MonteCarloSection lab={model} state={state} />}
          {tab === "formulas" && <FormulasSection />}
          {tab === "export" && <ExportSection lab={model} state={state} />}
        </main>
      </div>
    </div>
  );
}

export type LabTab = Tab;
