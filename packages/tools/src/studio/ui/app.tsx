import { useState } from "react";
import type { StudioModel, StudioState } from "../model.js";
import { SECTIONS, paramForIssue, sectionForIssue } from "../params.js";
import type { Section } from "../params.js";
import { reportNotes } from "../report.js";
import {
  FreeSpinsEditor,
  GeneralEditor,
  PaylinesEditor,
  PaytableEditor,
  ReelsEditor,
  StakeEditor,
  SymbolsEditor,
} from "./editors.js";
import { useStudio } from "./hooks.js";
import { ImportExportPanel, VersionsPanel } from "./versions.js";

type Tab = Section | "versions" | "io";

const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  ...SECTIONS,
  { id: "versions", label: "Versions" },
  { id: "io", label: "Import / export" },
];

const pct = (x: number) => `${(x * 100).toFixed(3)}%`;

function ReportPanel({ state }: { readonly state: StudioState }) {
  const r = state.report;
  return (
    <section className="lgs-side-panel" aria-labelledby="lgs-report" aria-live="polite">
      <h2 id="lgs-report">Math report</h2>
      {r.status === "none" ? (
        <p className="lgs-note">Shown when the draft has no errors.</p>
      ) : r.status === "pending" ? (
        <p className="lgs-note">Computing…</p>
      ) : r.status === "failed" ? (
        <p className="lgs-error-text">Report failed: {r.message}</p>
      ) : (
        <>
          <dl className="lgs-stats">
            <dt>RTP</dt>
            <dd>
              <strong>
                {r.report.estimate !== undefined ? "≈ " : ""}
                {pct(r.report.rtp.value)}
              </strong>
              {r.report.estimate !== undefined ? (
                <>
                  {" "}
                  <small>
                    estimated, 95% CI {pct(r.report.estimate.ci95[0])}–
                    {pct(r.report.estimate.ci95[1])}
                  </small>
                </>
              ) : null}
            </dd>
            <dt>Base game</dt>
            <dd>{pct(r.report.rtpBase)}</dd>
            <dt>Free spins</dt>
            <dd>
              {r.report.estimate !== undefined ? "≈ " : ""}
              {pct(r.report.rtpFeature)}
            </dd>
            <dt>Feature</dt>
            <dd>
              {r.report.triggerEvery === null
                ? "never triggers"
                : `1 in ${r.report.triggerEvery.toFixed(1)} spins`}
            </dd>
            <dt>Free spins per feature</dt>
            <dd>{r.report.freeSpinsPerTrigger.toFixed(2)}</dd>
            <dt>Total bet</dt>
            <dd>{r.report.totalBetCoins} coins</dd>
          </dl>
          {r.report.estimate === undefined ? (
            <details className="lgs-help">
              <summary>Exact value and method</summary>
              <p>
                RTP = <code className="lgs-wrap">{r.report.rtp.exact}</code>
              </p>
              <p>
                Exact rational arithmetic: base and free spins analytically, the feature through its
                Markov chain (Wald's identity). Computed in {Math.round(r.report.computeMs)} ms.
                Variance and hit frequency need full enumeration (laboratory).
              </p>
            </details>
          ) : (
            <details className="lgs-help" open>
              <summary>Estimated: sticky wilds</summary>
              <p>
                Held wilds make each free spin depend on the ones before it, so the feature has no
                exact value here. The base game is exact; the feature is simulated from a fixed seed
                ({r.report.estimate.features.toLocaleString("en")} features, stratified by award).
                Computed in {Math.round(r.report.computeMs)} ms.
              </p>
            </details>
          )}
          {reportNotes(r.report).map((note) => (
            <p key={note} className="lgs-note lgs-advice">
              {note}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

function IssuesPanel({
  state,
  onGo,
}: {
  readonly state: StudioState;
  readonly onGo: (s: Section) => void;
}) {
  return (
    <section className="lgs-side-panel" aria-labelledby="lgs-all-issues">
      <h2 id="lgs-all-issues">
        Validation{" "}
        <small>
          {state.errorCount} error(s), {state.warningCount} warning(s)
        </small>
      </h2>
      {state.issues.length === 0 ? (
        <p className="lgs-note">No issues.</p>
      ) : (
        <ul className="lgs-issues">
          {state.issues.map((issue, i) => (
            <li key={`${issue.code}-${String(i)}`} className={`lgs-issue lgs-${issue.severity}`}>
              <button
                type="button"
                className="lgs-link"
                onClick={() => {
                  onGo(sectionForIssue(issue));
                }}
              >
                {paramForIssue(issue)?.label ?? issue.path.join(".")}
              </button>
              : {issue.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Header({ model, state }: { readonly model: StudioModel; readonly state: StudioState }) {
  const gates = model.gates();
  const status = state.dirty
    ? "Draft has unsaved changes"
    : state.base?.summary.hash === state.activeHash
      ? "Draft equals the active version"
      : "Draft equals a saved version (not active)";
  return (
    <header className="lgs-header">
      <div>
        <h1>Configuration studio</h1>
        <p className="lgs-status">
          {status}
          {state.base !== null ? (
            <>
              {" "}
              · based on <strong>{state.base.summary.title}</strong> v{state.base.summary.version}{" "}
              <code>{state.base.summary.hash.slice(0, 10)}</code>
            </>
          ) : null}
          {state.roundOpen ? (
            <>
              {" "}
              · <span className="lgs-badge lgs-warn">round in progress</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="lgs-actions">
        <button
          type="button"
          disabled={!state.dirty || state.base === null}
          onClick={() => {
            model.revert();
          }}
        >
          Discard changes
        </button>
        <span className="lgs-gate">
          <button
            type="button"
            className="lgs-primary"
            disabled={!gates.save.enabled}
            aria-describedby="lgs-save-why"
            onClick={() => void model.save()}
          >
            {state.busy === "saving" ? "Saving…" : "Save version"}
          </button>
          <small id="lgs-save-why">{gates.save.reason}</small>
        </span>
        <span className="lgs-gate">
          <button
            type="button"
            className="lgs-primary"
            disabled={!gates.activate.enabled}
            aria-describedby="lgs-activate-why"
            onClick={() => void model.activate()}
          >
            {state.busy === "activating" ? "Activating…" : "Activate"}
          </button>
          <small id="lgs-activate-why">{gates.activate.reason}</small>
        </span>
      </div>
    </header>
  );
}

export function StudioApp({ model }: { readonly model: StudioModel }) {
  const state = useStudio(model);
  const [tab, setTab] = useState<Tab>("reels");
  if (!state.ready) {
    return (
      <div className="lgs-root">
        <p className="lgs-note" role="status">
          {state.message?.text ?? "Loading configurations…"}
        </p>
      </div>
    );
  }
  const errorsIn = (t: Tab) =>
    state.issues.filter((i) => i.severity === "error" && sectionForIssue(i) === t).length;
  const props = { model, state };
  return (
    <div className="lgs-root">
      <Header model={model} state={state} />
      <p
        className={`lgs-message lgs-${state.message?.tone ?? "info"}`}
        role="status"
        aria-live="polite"
      >
        {state.message?.text ?? ""}
      </p>
      <div className="lgs-body">
        <nav className="lgs-nav" aria-label="Studio sections">
          {TABS.map((t) => {
            const n = errorsIn(t.id);
            return (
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
                {n > 0 ? (
                  <span className="lgs-count" aria-label={`${String(n)} errors`}>
                    {n}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
        <main className="lgs-main">
          {tab === "general" ? <GeneralEditor {...props} /> : null}
          {tab === "symbols" ? <SymbolsEditor {...props} /> : null}
          {tab === "reels" ? <ReelsEditor {...props} /> : null}
          {tab === "paylines" ? <PaylinesEditor {...props} /> : null}
          {tab === "paytable" ? <PaytableEditor {...props} /> : null}
          {tab === "freeSpins" ? <FreeSpinsEditor {...props} /> : null}
          {tab === "stake" ? <StakeEditor {...props} /> : null}
          {tab === "versions" ? <VersionsPanel {...props} /> : null}
          {tab === "io" ? <ImportExportPanel {...props} /> : null}
        </main>
        <aside className="lgs-side">
          <ReportPanel state={state} />
          <IssuesPanel
            state={state}
            onGo={(s) => {
              setTab(s);
            }}
          />
        </aside>
      </div>
    </div>
  );
}
