import { useEffect, useState } from "react";
import { PRESENTATION_STATES } from "@lucky-garage/client";
import { FAULT_KINDS, ROUND_STATES } from "@lucky-garage/domain";
import type { FaultKind, RoundView } from "@lucky-garage/domain";
import type { TimelineSource } from "../log.js";
import type { InspectorModel, InspectorState } from "../model.js";
import type { DrawCallStats } from "../target.js";
import { DrawCallChart } from "./draw-call-chart.js";
import { clock, credits, decimalsOf, json, short } from "./format.js";

interface Props {
  readonly model: InspectorModel;
  readonly state: InspectorState;
}

// ─── Timeline ────────────────────────────────────────────────────────────────

const SOURCES: readonly TimelineSource[] = ["client", "transport", "service"];

export function TimelinePanel({ model }: Props) {
  const [shown, setShown] = useState<ReadonlySet<TimelineSource>>(new Set(SOURCES));
  const [frozen, setFrozen] = useState<number | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const items = model.log.timeline.filter(
    (i) => shown.has(i.source) && (frozen === null || i.seq <= frozen),
  );
  const visible = items.slice(-300).reverse();
  return (
    <section aria-labelledby="lgi-timeline">
      <h2 id="lgi-timeline">Event timeline</h2>
      <div className="lgs-toolbar">
        {SOURCES.map((s) => (
          <label key={s} className="lgs-inline">
            <input
              type="checkbox"
              checked={shown.has(s)}
              onChange={() => {
                const next = new Set(shown);
                if (next.has(s)) next.delete(s);
                else next.add(s);
                setShown(next);
              }}
            />
            <span className={`lgi-src lgi-src-${s}`}>{s}</span>
          </label>
        ))}
        <button
          type="button"
          aria-pressed={frozen !== null}
          onClick={() => {
            setFrozen(frozen === null ? (model.log.timeline.at(-1)?.seq ?? 0) : null);
          }}
        >
          {frozen === null ? "Pause" : "Resume"}
        </button>
        <button
          type="button"
          onClick={() => {
            model.clearLog();
          }}
        >
          Clear
        </button>
      </div>
      <p className="lgs-note">
        {model.log.timeline.length} entries kept (newest first, last 300 shown). Times are the page
        clock.
      </p>
      <ol className="lgi-timeline">
        {visible.map((i) => (
          <li key={i.seq} className={`lgi-${i.level}`}>
            <button
              type="button"
              className="lgi-row"
              aria-expanded={open === i.seq}
              onClick={() => {
                setOpen(open === i.seq ? null : i.seq);
              }}
            >
              <time>{clock(i.at)}</time>
              <span className={`lgi-src lgi-src-${i.source}`}>{i.source}</span>
              <span className="lgi-summary">{i.summary}</span>
            </button>
            {open === i.seq && <pre className="lgi-json">{json(i.entry)}</pre>}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ─── Requests ────────────────────────────────────────────────────────────────

export function RequestsPanel({ model }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const records = [...model.log.requests.values()].reverse().slice(0, 150);
  const selected = open === null ? undefined : model.log.requests.get(open);
  return (
    <section aria-labelledby="lgi-requests">
      <h2 id="lgi-requests">Requests and responses</h2>
      <p className="lgs-note">
        Client view (sent, response, round-trip latency) joined with the service view (handling
        time, replayed from the idempotency store). Duplicates sent by the inspector are marked
        “copy”.
      </p>
      <table className="lgs-table lgs-compact lgi-requests">
        <thead>
          <tr>
            <th scope="col">Request</th>
            <th scope="col">Status</th>
            <th scope="col">Round trip</th>
            <th scope="col">Service</th>
            <th scope="col">Notes</th>
          </tr>
        </thead>
        <tbody>
          {records.map((r) => (
            <tr
              key={r.reqId}
              className={open === r.reqId ? "lgi-selected" : undefined}
              onClick={() => {
                setOpen(open === r.reqId ? null : r.reqId);
              }}
            >
              <th scope="row">
                <button type="button" className="lgs-link">
                  {r.type}
                </button>
                <br />
                <small>{r.reqId}</small>
              </th>
              <td className={`lgi-status-${r.status}`}>{r.status}</td>
              <td>{r.latencyMs === null ? "" : `${String(Math.round(r.latencyMs))} ms`}</td>
              <td>
                {r.service === null
                  ? ""
                  : `${r.service.durationMs.toFixed(1)} ms ${r.service.ok ? "" : (r.service.code ?? "")}`}
              </td>
              <td>
                {[
                  r.copyOf !== null ? "copy" : "",
                  r.service?.replayed === true ? "replayed" : "",
                  r.ignoredResponses > 0 ? `${String(r.ignoredResponses)} ignored` : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {selected !== undefined && (
        <div className="lgi-detail">
          <h3>
            {selected.type} <small>{selected.reqId}</small>
          </h3>
          <h4>Request body</h4>
          <pre className="lgi-json">{json(selected.body)}</pre>
          <h4>{selected.error === null ? "Response body" : "Error"}</h4>
          <pre className="lgi-json">{json(selected.error ?? selected.response)}</pre>
        </div>
      )}
    </section>
  );
}

// ─── State ───────────────────────────────────────────────────────────────────

function Chips<T extends string>({
  states,
  current,
  label,
}: {
  readonly states: readonly T[];
  readonly current: T | null;
  readonly label: string;
}) {
  return (
    <ul className="lgi-chips" aria-label={label}>
      {states.map((s) => (
        <li
          key={s}
          className={s === current ? "lgi-current" : undefined}
          aria-current={s === current ? "step" : undefined}
        >
          {s}
        </li>
      ))}
    </ul>
  );
}

export function StatePanel({ model, state }: Props) {
  const snap = state.snapshot;
  const d = decimalsOf(state);
  const rounds = [...model.log.rounds.values()];
  const live = rounds.at(-1);
  const transitions = model.log.clientTransitions.slice(-12).reverse();
  return (
    <section aria-labelledby="lgi-state">
      <h2 id="lgi-state">Client and service state</h2>
      <h3>Client presentation machine</h3>
      <Chips states={PRESENTATION_STATES} current={snap.state} label="Presentation states" />
      <ol className="lgi-mini">
        {transitions.map((e, i) =>
          e.source === "client" ? (
            <li key={i}>
              <time>{clock(e.at)}</time> {e.transition.from} → <strong>{e.transition.to}</strong>{" "}
              <small>({e.transition.event})</small>
            </li>
          ) : null,
        )}
      </ol>
      <h3>
        Service round machine {live !== undefined && <small>round {short(live.roundId)}</small>}
      </h3>
      <Chips states={ROUND_STATES} current={live?.state ?? null} label="Round states" />
      {live !== undefined && (
        <ol className="lgi-mini">
          {live.transitions.map((t, i) => (
            <li key={i}>
              <time>{clock(t.at)}</time> {t.from} → <strong>{t.to}</strong>{" "}
              <small>({t.event})</small>
            </li>
          ))}
        </ol>
      )}
      <h3>Session</h3>
      <dl className="lgs-stats">
        <dt>Session</dt>
        <dd>
          <code>{short(snap.session?.id, 16)}</code>
        </dd>
        <dt>Resume token</dt>
        <dd>
          {snap.session === null
            ? "—"
            : `${snap.session.resumeToken.slice(0, 6)}… (stored by the page)`}
        </dd>
        <dt>Balance (client)</dt>
        <dd>{credits(snap.balance, d)}</dd>
        <dt>Balance (service)</dt>
        <dd>{credits(state.ledger?.balance, d)}</dd>
        <dt>Coin value</dt>
        <dd>{snap.coinValue === null ? "—" : credits(BigInt(snap.coinValue), d)}</dd>
        <dt>Last error</dt>
        <dd>{snap.lastError === null ? "none" : snap.lastError.code}</dd>
        <dt>Autoplay</dt>
        <dd>
          {snap.autoplay === null
            ? "—"
            : `${String(snap.autoplay.played)}/${String(snap.autoplay.total)} ${snap.autoplay.active ? "running" : (snap.autoplay.stopReason ?? "")}`}
        </dd>
      </dl>
    </section>
  );
}

// ─── Rounds ──────────────────────────────────────────────────────────────────

const VOIDABLE = new Set(["DEBIT_RECORDED", "OUTCOME_RECORDED", "FEATURE_ACTIVE"]);

function RoundDetail({ model, state, round }: Props & { readonly round: RoundView }) {
  const d = decimalsOf(state);
  const entries = (state.ledger?.entries ?? []).filter((e) => e.roundId === round.id);
  const canVoid = VOIDABLE.has(round.state) && state.snapshot.state === "ERROR";
  return (
    <div className="lgi-detail">
      <h3>
        Round <code>{short(round.id, 16)}</code> <span className="lgs-badge">{round.state}</span>
      </h3>
      <dl className="lgs-stats">
        <dt>Configuration</dt>
        <dd>
          v{round.configVersion} <code>{round.configHash.slice(0, 8)}</code>
        </dd>
        <dt>Stake</dt>
        <dd>
          {credits(round.stake, d)} ({round.stakeCoins} coins × {credits(round.coinValue, d)})
        </dd>
        <dt>Win</dt>
        <dd>
          {credits(round.win, d)} ({round.winCoins} coins)
        </dd>
        {round.feature !== null && (
          <>
            <dt>Feature</dt>
            <dd>
              {round.feature.played}/{round.feature.played + round.feature.remaining} spins,{" "}
              {round.feature.retriggers} retriggers
              {round.feature.sticky !== undefined && round.feature.sticky.length > 0
                ? `, ${String(round.feature.sticky.length)} wilds held`
                : ""}
            </dd>
          </>
        )}
        {round.reason !== undefined && (
          <>
            <dt>Reason</dt>
            <dd>{round.reason.code}</dd>
          </>
        )}
      </dl>
      <h4>Transitions</h4>
      <ol className="lgi-mini">
        {round.history.map((t, i) => (
          <li key={i}>
            <time>{clock(t.at)}</time> {t.from} → <strong>{t.to}</strong> <small>({t.event})</small>
          </li>
        ))}
      </ol>
      <h4>Spins</h4>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Mode</th>
            <th scope="col">Stops</th>
            <th scope="col">Lines</th>
            <th scope="col">Scatter</th>
            <th scope="col">Win (coins)</th>
          </tr>
        </thead>
        <tbody>
          {round.spins.map((s) => (
            <tr key={s.index}>
              <th scope="row">{s.index}</th>
              <td>{s.mode}</td>
              <td>{s.stops.join(" ")}</td>
              <td>{s.lineWins.length}</td>
              <td>
                {s.scatter.count}
                {s.scatter.freeSpinsAwarded > 0 ? ` (+${String(s.scatter.freeSpinsAwarded)})` : ""}
                {s.retrigger !== "none" ? ` ${s.retrigger}` : ""}
              </td>
              <td>{s.winCoins}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Ledger entries</h4>
      {entries.length === 0 ? (
        <p className="lgs-note">
          None{round.state === "REJECTED" ? " (rejected before any debit)" : ""}.
        </p>
      ) : (
        <ul>
          {entries.map((e) => (
            <li key={e.id}>
              #{e.seq} {e.kind} {credits(e.amount, d)} → {credits(e.balanceAfter, d)}
            </li>
          ))}
        </ul>
      )}
      {VOIDABLE.has(round.state) && (
        <p>
          <button
            type="button"
            disabled={!canVoid || state.busy}
            onClick={() => void model.voidRound(round.id)}
          >
            Void round (operator)
          </button>{" "}
          <small className="lgs-note">
            {canVoid
              ? "Refunds the stake."
              : "Only while the client is in ERROR, so play is never interrupted."}
          </small>
        </p>
      )}
    </div>
  );
}

export function RoundsPanel({ model, state }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const d = decimalsOf(state);
  const rounds = state.history ?? [];
  const round = rounds.find((r) => r.id === selected) ?? rounds[0];
  return (
    <section aria-labelledby="lgi-rounds">
      <h2 id="lgi-rounds">Round inspector</h2>
      {rounds.length === 0 ? (
        <p className="lgs-note">No rounds in this session yet.</p>
      ) : (
        <>
          <table className="lgs-table lgs-compact">
            <thead>
              <tr>
                <th scope="col">Round</th>
                <th scope="col">State</th>
                <th scope="col">Stake</th>
                <th scope="col">Win</th>
                <th scope="col">Time</th>
              </tr>
            </thead>
            <tbody>
              {rounds.slice(0, 20).map((r) => (
                <tr key={r.id} className={r.id === round?.id ? "lgi-selected" : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="lgs-link"
                      onClick={() => {
                        setSelected(r.id);
                      }}
                    >
                      {short(r.id)}
                    </button>
                  </th>
                  <td>
                    {r.state}
                    {r.forced === "scatter" && (
                      <>
                        {" "}
                        <span
                          className="lgs-badge lgs-warn"
                          title="Testing aid: the seed was picked so this spin triggers free spins"
                        >
                          forced scatter
                        </span>
                      </>
                    )}
                  </td>
                  <td>{credits(r.stake, d)}</td>
                  <td>{credits(r.win, d)}</td>
                  <td>{clock(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {round !== undefined && <RoundDetail model={model} state={state} round={round} />}
        </>
      )}
    </section>
  );
}

// ─── Wallet ──────────────────────────────────────────────────────────────────

export function ConsistencyView({ state }: { readonly state: InspectorState }) {
  const c = state.consistency;
  if (c === null) return <p className="lgs-note">Not checked yet.</p>;
  return (
    <div className={`lgi-verdict ${c.report.ok ? "lgi-ok" : "lgi-bad"}`} role="status">
      <strong>{c.report.ok ? "✓ Consistent" : "✗ Inconsistent"}</strong>{" "}
      <small>checked {clock(c.at)}</small>
      <ul>
        {c.report.checks.map((k) => (
          <li key={k.id}>
            {k.ok ? "✓" : "✗"} {k.label}: <small>{k.detail}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WalletPanel({ model, state }: Props) {
  const d = decimalsOf(state);
  const entries = [...(state.ledger?.entries ?? [])].reverse();
  return (
    <section aria-labelledby="lgi-wallet">
      <h2 id="lgi-wallet">Wallet transactions</h2>
      <p>
        Balance: <strong>{credits(state.ledger?.balance, d)}</strong> fictional credits ·{" "}
        <button type="button" disabled={state.busy} onClick={() => void model.checkConsistency()}>
          Check consistency
        </button>
      </p>
      <ConsistencyView state={state} />
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Kind</th>
            <th scope="col">Amount</th>
            <th scope="col">Balance after</th>
            <th scope="col">Round</th>
            <th scope="col">Time</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <th scope="row">{e.seq}</th>
              <td>{e.kind}</td>
              <td>{credits(e.amount, d)}</td>
              <td>{credits(e.balanceAfter, d)}</td>
              <td>{short(e.roundId)}</td>
              <td>{clock(e.at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lgs-note">
        Append-only ledger; every entry records the balance after it. Showing the latest{" "}
        {entries.length}.
      </p>
    </section>
  );
}

// ─── Configuration ───────────────────────────────────────────────────────────

export function ConfigPanel({ state }: Props) {
  const c = state.configs;
  const active = c?.versions.find((v) => v.hash === c.activeHash);
  const game = state.snapshot.config?.summary;
  return (
    <section aria-labelledby="lgi-config">
      <h2 id="lgi-config">Active configuration</h2>
      {active === undefined ? (
        <p className="lgs-note">Loading…</p>
      ) : (
        <dl className="lgs-stats">
          <dt>Title</dt>
          <dd>
            {active.title} v{active.version}
          </dd>
          <dt>Hash</dt>
          <dd>
            <code>{active.hash.slice(0, 16)}</code>
          </dd>
          <dt>Source</dt>
          <dd>{active.source}</dd>
          <dt>Saved</dt>
          <dd>{new Date(active.savedAt).toLocaleString()}</dd>
          <dt>Game is using</dt>
          <dd>
            {game === undefined ? "—" : <code>{game.hash.slice(0, 16)}</code>}
            {game !== undefined && game.hash !== active.hash ? " (switches at the next round)" : ""}
          </dd>
        </dl>
      )}
      <h3>Versions</h3>
      <ul>
        {(c?.versions ?? []).map((v) => (
          <li key={v.hash}>
            {v.title} v{v.version} <code>{v.hash.slice(0, 8)}</code> {v.source}
            {v.hash === c?.activeHash ? " — active" : ""}
          </li>
        ))}
      </ul>
      <p className="lgs-note">Versions are edited, saved and activated in the Studio tab.</p>
    </section>
  );
}

// ─── Performance ─────────────────────────────────────────────────────────────

function useFrameRate(): number | null {
  const [fps, setFps] = useState<number | null>(null);
  useEffect(() => {
    let frames = 0;
    let start = performance.now();
    let id = requestAnimationFrame(function tick(now) {
      frames += 1;
      if (now - start >= 1000) {
        setFps((frames * 1000) / (now - start));
        frames = 0;
        start = now;
      }
      id = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(id);
    };
  }, []);
  return fps;
}

/** Re-reads the game's draw-call stats twice a second while the panel is open. */
function useRenderStats(model: InspectorModel): DrawCallStats | null {
  const [stats, setStats] = useState<DrawCallStats | null>(() => model.renderStats());
  useEffect(() => {
    const id = setInterval(() => {
      setStats(model.renderStats());
    }, 500);
    return () => {
      clearInterval(id);
    };
  }, [model]);
  return stats;
}

export function PerformancePanel({ model }: Props) {
  const fps = useFrameRate();
  const render = useRenderStats(model);
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const rows = model.log.latencyStats();
  return (
    <section aria-labelledby="lgi-perf">
      <h2 id="lgi-perf">Performance</h2>
      <dl className="lgs-stats">
        <dt>Page frame rate</dt>
        <dd>{fps === null ? "measuring…" : `${fps.toFixed(0)} fps`}</dd>
        <dt>Draw calls per frame</dt>
        <dd>
          {render === null
            ? "not measured"
            : render.frames === 0
              ? "measuring…"
              : `${render.drawCalls.last} now · ${render.drawCalls.average.toFixed(1)} avg · ${render.drawCalls.max} peak`}
        </dd>
        {memory !== undefined && (
          <>
            <dt>JS heap (Chromium only)</dt>
            <dd>{(memory.usedJSHeapSize / 1048576).toFixed(1)} MB</dd>
          </>
        )}
        <dt>Timeouts</dt>
        <dd>{model.log.timeouts}</dd>
        <dt>Ignored responses</dt>
        <dd>{model.log.ignoredMessages}</dd>
        <dt>Faults fired</dt>
        <dd>{model.log.faultsTriggered}</dd>
      </dl>
      {render !== null && <DrawCallChart history={render.history} />}
      <h3>Latency by request type</h3>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col">Request</th>
            <th scope="col">n</th>
            <th scope="col">Round trip p50 / p95 / max</th>
            <th scope="col">Service p50 / max</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.type}>
              <th scope="row">{r.type}</th>
              <td>{r.roundTrip.count}</td>
              <td>
                {r.roundTrip.count === 0
                  ? "—"
                  : `${r.roundTrip.p50.toFixed(0)} / ${r.roundTrip.p95.toFixed(0)} / ${r.roundTrip.max.toFixed(0)} ms`}
              </td>
              <td>
                {r.service.count === 0
                  ? "—"
                  : `${r.service.p50.toFixed(1)} / ${r.service.max.toFixed(1)} ms`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lgs-note">
        Round trip: from the client's send to the response, measured on the page. Service: handling
        inside the worker, including the storage transaction. Last 200 samples per type.
      </p>
      <p className="lgs-note">
        Draw calls: WebGL draw calls the game's renderer issues per frame, over the last 1,000
        frames, updated twice a second. Sparky draws on his own 2D canvas, which reaches WebGL as
        one textured sprite. Measured in educational mode only.
      </p>
    </section>
  );
}

// ─── Faults and recovery ─────────────────────────────────────────────────────

export function FaultsPanel({ model, state }: Props) {
  const [kind, setKind] = useState<FaultKind>("drop-response");
  const [times, setTimes] = useState(1);
  const [delay, setDelay] = useState(6000);
  const sc = state.scenario;
  const idle = state.snapshot.state === "IDLE";
  return (
    <section aria-labelledby="lgi-faults">
      <h2 id="lgi-faults">Faults and recovery</h2>
      <p className="lgs-note">
        Educational mode only (the embeddable demo refuses debug requests). Each scenario plays one
        ordinary round with a fault armed, then checks its expectations and the wallet and round
        consistency. Faults are cleared before and after every scenario.
      </p>
      <ul className="lgi-scenarios">
        {model.scenarios.map((s) => {
          const result = sc.results[s.id];
          const running = sc.running === s.id;
          return (
            <li key={s.id} className="lgi-scenario">
              <div className="lgi-scenario-head">
                <strong>{s.title}</strong>
                {result !== undefined && !running && (
                  <span className={`lgs-badge ${result.ok ? "lgs-active" : "lgs-warn"}`}>
                    {result.ok ? "passed" : "failed"}
                  </span>
                )}
                <button
                  type="button"
                  className="lgs-primary"
                  disabled={sc.running !== null || !idle}
                  onClick={() => void model.runScenario(s.id)}
                >
                  {running ? "Running…" : "Run"}
                </button>
              </div>
              <p>
                <small>Fault:</small> {s.fault}
              </p>
              <p>
                <small>Expected:</small> {s.expected}
              </p>
              {(running || result !== undefined) && (
                <details open={running}>
                  <summary>
                    {running
                      ? "Progress"
                      : `Run log (${((result?.durationMs ?? 0) / 1000).toFixed(1)} s)`}
                  </summary>
                  <ol className="lgi-mini" aria-live="polite">
                    {(running ? sc.steps : (result?.steps ?? [])).map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                  {!running &&
                    result?.consistency !== null &&
                    result?.consistency !== undefined && (
                      <ul className="lgi-mini">
                        {result.consistency.checks.map((k) => (
                          <li key={k.id}>
                            {k.ok ? "✓" : "✗"} {k.label}: <small>{k.detail}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                </details>
              )}
            </li>
          );
        })}
      </ul>
      {!idle && sc.running === null && (
        <p className="lgs-note">Scenarios start when the game is idle.</p>
      )}
      <h3>Manual faults</h3>
      <div className="lgs-row">
        <label className="lgs-inline">
          Fault
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as FaultKind);
            }}
          >
            {FAULT_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label className="lgs-inline">
          Times
          <input
            className="lgs-number"
            type="number"
            min={1}
            max={10}
            value={times}
            onChange={(e) => {
              setTimes(Math.min(10, Math.max(1, Number(e.target.value) || 1)));
            }}
          />
        </label>
        {kind === "delay-response" && (
          <label className="lgs-inline">
            Delay (ms)
            <input
              className="lgs-number"
              type="number"
              min={0}
              max={30000}
              step={500}
              value={delay}
              onChange={(e) => {
                setDelay(Math.min(30000, Math.max(0, Number(e.target.value) || 0)));
              }}
            />
          </label>
        )}
        <button
          type="button"
          disabled={state.busy || sc.running !== null}
          onClick={() =>
            void model.armFault({
              kind,
              times,
              ...(kind === "delay-response" ? { delayMs: delay } : {}),
            })
          }
        >
          Arm
        </button>
        <button
          type="button"
          disabled={state.busy || sc.running !== null}
          onClick={() => {
            model.duplicateNextRequest();
          }}
        >
          Duplicate next request
        </button>
        <button
          type="button"
          disabled={state.busy || sc.running !== null}
          onClick={() => void model.clearFaults()}
        >
          Clear faults
        </button>
      </div>
      <p className="lgs-note">
        Armed:{" "}
        {state.faults.pending.length === 0
          ? "none"
          : state.faults.pending.map((f) => `${f.kind} ×${String(f.times)}`).join(", ")}
        . Armed faults apply to the next requests from any source, then expire.
      </p>
    </section>
  );
}
