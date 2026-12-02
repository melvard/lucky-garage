import { useState } from "react";
import type { GameMode, SymbolId } from "@lucky-garage/domain";
import {
  ROUND_WIN_BUCKETS,
  evaluateSpin,
  toFractionString,
  toNumber,
  volatilityBand,
} from "@lucky-garage/math";
import type { Model, Rational } from "@lucky-garage/math";
import type { LabModel, LabState } from "../model.js";
import { ColumnChart, ConvergenceChart, HBarChart, SERIES_COLORS, superscript } from "./charts.js";
import type { HBarRow } from "./charts.js";

export const pct = (x: number, digits = 3): string => `${(x * 100).toFixed(digits)}%`;
const pctAuto = (x: number): string =>
  x === 0 ? "0%" : x < 1e-4 ? `${(x * 100).toExponential(2)}%` : pct(x, x < 0.01 ? 4 : 2);
const int = (n: number): string => n.toLocaleString("en-US");
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const symbolName = (model: Model, i: number): string => model.symbols[i]?.name ?? `#${String(i)}`;
const symbolNameOf = (model: Model, id: SymbolId | undefined): string =>
  id === undefined ? "?" : symbolName(model, model.indexOf.get(id) ?? -1);

function Exact({ r, label }: { readonly r: Rational; readonly label: string }) {
  return (
    <details className="lgs-help">
      <summary>Exact {label}</summary>
      <code className="lgs-wrap">{toFractionString(r)}</code>
    </details>
  );
}

function Progress({
  done,
  total,
  label,
}: {
  readonly done: number;
  readonly total: number;
  readonly label: string;
}) {
  return (
    <div className="lgl-progress">
      <progress max={Math.max(1, total)} value={done} aria-label={label} />
      <span>
        {done} / {total}
      </span>
    </div>
  );
}

// ─── Overview ────────────────────────────────────────────────────────────────

export function OverviewSection({
  lab,
  state,
}: {
  readonly lab: LabModel;
  readonly state: LabState;
}) {
  const a = state.analytic.result?.round;
  const ex = state.exact;
  const s = ex.stats;
  return (
    <section className="lgs-panel" aria-labelledby="lgl-overview">
      <h2 id="lgl-overview">Overview</h2>
      <p className="lgs-note">
        Exact figures use rational arithmetic. The analytic pass (automatic) gives the RTP and its
        split; variance, hit frequency and the largest win need the exhaustive enumeration of every
        stop combination.
      </p>
      <div className="lgl-tiles">
        <Tile label="RTP" value={a ? pct(toNumber(a.rtp)) : "…"} note="analytic, exact" />
        <Tile label="Base game" value={a ? pct(toNumber(a.rtpBase)) : "…"} />
        <Tile label="Free spins" value={a ? pct(toNumber(a.rtpFeature)) : "…"} />
        <Tile
          label="Feature trigger"
          value={
            a
              ? toNumber(a.triggerProbability) > 0
                ? `1 in ${(1 / toNumber(a.triggerProbability)).toFixed(1)}`
                : "never"
              : "…"
          }
        />
        <Tile
          label="Hit frequency"
          value={s ? pct(toNumber(s.round.hitFrequency), 2) : "—"}
          note={s ? "rounds that pay" : "needs exact run"}
        />
        <Tile
          label="σ per round"
          value={s ? s.round.standardDeviation.toFixed(3) : "—"}
          note={
            s
              ? `${volatilityBand(s.round.standardDeviation)} volatility (× bet)`
              : "needs exact run"
          }
        />
        <Tile label="Max base win" value={s ? `${String(s.base.maxWin / s.totalBet)}× bet` : "—"} />
      </div>
      {a && <Exact r={a.rtp} label="RTP" />}
      <h3>Exhaustive enumeration</h3>
      <div className="lgs-row">
        <button
          type="button"
          className="lgs-primary"
          disabled={ex.status === "running" || state.model === null}
          onClick={() => void lab.runExact()}
        >
          {ex.status === "done" ? "Run again" : "Run exact enumeration"}
        </button>
        <button
          type="button"
          disabled={ex.status !== "running"}
          onClick={() => {
            lab.cancel("exact");
          }}
        >
          Cancel
        </button>
        {ex.status === "running" && (
          <Progress done={ex.done} total={ex.total} label="Enumeration progress" />
        )}
        <span className="lgs-note" role="status">
          {ex.status === "running"
            ? `Running · ${seconds(ex.elapsedMs)}`
            : ex.status === "done"
              ? `Done in ${seconds(ex.elapsedMs)}`
              : ex.status === "cancelled"
                ? "Cancelled"
                : ex.status === "failed"
                  ? `Failed: ${ex.error ?? ""}`
                  : ""}
        </span>
      </div>
      {s && a && (
        <p className="lgs-note">
          Cross-check: enumeration RTP{" "}
          {toFractionString(s.round.rtp) === toFractionString(a.rtp) ? "equals" : "DIFFERS FROM"}{" "}
          the analytic RTP exactly ({int(Number(s.base.combinations))} base and{" "}
          {int(Number(s.free.combinations))} free stop combinations).
        </p>
      )}
    </section>
  );
}

function Tile({
  label,
  value,
  note,
}: {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}) {
  return (
    <div className="lgl-tile">
      <div className="lgl-tile-label">{label}</div>
      <div className="lgl-tile-value">{value}</div>
      {note !== undefined && <div className="lgl-tile-note">{note}</div>}
    </div>
  );
}

// ─── RTP breakdown ───────────────────────────────────────────────────────────

export function BreakdownSection({ state }: { readonly state: LabState }) {
  const result = state.analytic.result;
  const model = state.model;
  if (result === null || model === null) return <Pending state={state} />;
  const comps = result.breakdown.components;
  const symbols = [...new Set(comps.filter((c) => c.kind === "line").map((c) => c.symbol ?? -1))];
  const rows: HBarRow[] = symbols.map((sym) => {
    const of = (mode: GameMode) =>
      comps
        .filter((c) => c.kind === "line" && c.symbol === sym && c.mode === mode)
        .reduce((t, c) => t + toNumber(c.rtp), 0);
    return {
      label: symbolName(model, sym),
      values: [of("base"), of("free")],
      detail: comps
        .filter((c) => c.kind === "line" && c.symbol === sym)
        .map((c) => `${c.mode} ×${String(c.count)}: ${pct(toNumber(c.rtp), 3)}`),
    };
  });
  const rowTotal = (r: HBarRow) => r.values.reduce((t, v) => t + v, 0);
  rows.sort((x, y) => rowTotal(y) - rowTotal(x));
  const scatterOf = (mode: GameMode) =>
    comps
      .filter((c) => c.kind === "scatter" && c.mode === mode)
      .reduce((t, c) => t + toNumber(c.rtp), 0);
  rows.push({ label: "Scatter pays", values: [scatterOf("base"), scatterOf("free")] });
  const counts = [...new Set(comps.map((c) => c.count))].sort((x, y) => x - y);
  return (
    <section className="lgs-panel" aria-labelledby="lgl-breakdown">
      <h2 id="lgl-breakdown">RTP breakdown</h2>
      <p className="lgs-note">
        Contribution of every pay to the round RTP. Free-spin pays are scaled by the expected free
        spins per round ({toNumber(result.breakdown.freeSpinsPerRound).toFixed(4)}) and the
        multiplier (Wald's identity). The parts sum exactly to {pct(toNumber(result.breakdown.rtp))}
        .
      </p>
      <HBarChart
        title="RTP contribution by symbol, base game vs free spins"
        series={[
          { name: "Base game", color: SERIES_COLORS[0] },
          { name: "Free spins", color: SERIES_COLORS[1] },
        ]}
        rows={rows}
        format={(v) => pct(v, 2)}
      />
      <h3>By symbol and match count</h3>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Pay
            </th>
            <th scope="col">Mode</th>
            {counts.map((c) => (
              <th key={c} scope="col">
                ×{c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(["base", "free"] as const).flatMap((mode) =>
            [...symbols, null].map((sym) => (
              <tr key={`${mode}-${String(sym)}`}>
                <th scope="row">{sym === null ? "Scatter" : symbolName(model, sym)}</th>
                <td>{mode}</td>
                {counts.map((n) => {
                  const c = comps.find(
                    (x) =>
                      x.mode === mode &&
                      x.count === n &&
                      (sym === null ? x.kind === "scatter" : x.kind === "line" && x.symbol === sym),
                  );
                  return <td key={n}>{c ? pct(toNumber(c.rtp), 4) : ""}</td>;
                })}
              </tr>
            )),
          )}
        </tbody>
      </table>
    </section>
  );
}

// ─── Distributions ───────────────────────────────────────────────────────────

export function DistributionsSection({ state }: { readonly state: LabState }) {
  const [mode, setMode] = useState<GameMode>("base");
  const model = state.model;
  if (model === null) return <Pending state={state} />;
  const strips = model.strips[mode];
  const stats = state.exact.stats;
  const mc = state.monteCarlo.accumulator;
  const bucketOf = (multiple: number): number => {
    let k = 0;
    ROUND_WIN_BUCKETS.forEach(([, from], i) => {
      if (multiple >= from) k = i;
    });
    return k;
  };
  let baseBuckets: number[] | null = null;
  if (stats !== null) {
    const total = Number(stats.base.combinations);
    baseBuckets = ROUND_WIN_BUCKETS.map(() => 0);
    for (const [win, count] of stats.baseDistribution) {
      const k = bucketOf(win / stats.totalBet);
      baseBuckets[k] = (baseBuckets[k] ?? 0) + count / total;
    }
  }
  return (
    <section className="lgs-panel" aria-labelledby="lgl-dist">
      <h2 id="lgl-dist">Distributions</h2>
      <h3>Symbol stops per reel</h3>
      <div className="lgs-toolbar" role="group" aria-label="Reel set">
        {(["base", "free"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="lgs-tab"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
            }}
          >
            {m === "base" ? "Base reels" : "Free-spin reels"}
          </button>
        ))}
      </div>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Symbol
            </th>
            {strips.map((s, r) => (
              <th key={r} scope="col">
                Reel {r + 1} <small>({s.length})</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {model.symbols.map((sym, i) => (
            <tr key={sym.id}>
              <th scope="row">{sym.name}</th>
              {strips.map((strip, r) => {
                const n = strip.reduce((t, x) => t + (x === i ? 1 : 0), 0);
                return (
                  <td key={r} title={`${pct(n / strip.length, 1)} of reel ${String(r + 1)}`}>
                    {n === 0 ? "·" : `${String(n)} (${pct(n / strip.length, 1)})`}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lgs-note">
        Stop combinations: {int(strips.reduce((t, s) => t * s.length, 1))}. Each stop is equally
        likely.
      </p>
      <h3>Base spin win, exact</h3>
      {baseBuckets === null ? (
        <p className="lgs-note">
          Run the exact enumeration (Overview) to see the exact base-spin payout distribution.
        </p>
      ) : (
        <HBarChart
          title="Probability of a base spin's win, by multiple of the total bet"
          series={[{ name: "Probability", color: SERIES_COLORS[0] }]}
          rows={ROUND_WIN_BUCKETS.map(([label], i) => ({
            label: `${label} × bet`,
            values: [baseBuckets[i] ?? 0],
          }))}
          format={pctAuto}
        />
      )}
      <h3>Round win (base spin + feature), simulated</h3>
      {mc === null || mc.rounds === 0 ? (
        <p className="lgs-note">
          Run a Monte Carlo simulation to see the round-win distribution. The exact round
          distribution is not computed: the feature makes it a convolution over every possible
          free-spin sequence; its mean and variance are exact.
        </p>
      ) : (
        <HBarChart
          title={`Share of ${int(mc.rounds)} simulated rounds, by round win (× total bet)`}
          series={[{ name: "Share", color: SERIES_COLORS[0] }]}
          rows={ROUND_WIN_BUCKETS.map(([label], i) => ({
            label: `${label} × bet`,
            values: [(mc.winBuckets[i] ?? 0) / mc.rounds],
            detail: [`${int(mc.winBuckets[i] ?? 0)} rounds`],
          }))}
          format={pctAuto}
        />
      )}
    </section>
  );
}

// ─── Window inspector ────────────────────────────────────────────────────────

export function WindowSection({ state }: { readonly state: LabState }) {
  const [mode, setMode] = useState<GameMode>("base");
  const [stops, setStops] = useState<number[]>([0, 0, 0, 0, 0]);
  const model = state.model;
  if (model === null) return <Pending state={state} />;
  const strips = model.strips[mode];
  const safe = strips.map((s, r) => {
    const v = stops[r] ?? 0;
    return ((v % s.length) + s.length) % s.length;
  });
  const result = evaluateSpin(model, mode, safe);
  const setStop = (r: number, v: number) => {
    const next = [...safe];
    next[r] = v;
    setStops(next);
  };
  const winningCells = new Set(
    [
      ...result.lineWins.flatMap((w) => w.positions),
      ...(result.scatter.pay > 0 || result.scatter.freeSpinsAwarded > 0
        ? result.scatter.positions
        : []),
    ].map(([reel, row]) => `${String(reel)}-${String(row)}`),
  );
  return (
    <section className="lgs-panel" aria-labelledby="lgl-window">
      <h2 id="lgl-window">Window inspector</h2>
      <p className="lgs-note">
        Pick a stop on every reel to see the visible window and its evaluation, exactly as the
        service computes it. Stop s shows strip positions s, s+1, s+2 (wrapping around).
      </p>
      <div className="lgs-toolbar" role="group" aria-label="Reel set">
        {(["base", "free"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="lgs-tab"
            aria-pressed={mode === m}
            onClick={() => {
              setMode(m);
            }}
          >
            {m === "base" ? "Base reels" : "Free-spin reels"}
          </button>
        ))}
      </div>
      <div className="lgs-row">
        {strips.map((s, r) => (
          <label key={r} className="lgs-inline">
            Reel {r + 1}
            <input
              className="lgs-number"
              type="number"
              min={0}
              max={s.length - 1}
              value={safe[r]}
              onChange={(e) => {
                setStop(r, Number(e.target.value) || 0);
              }}
            />
          </label>
        ))}
      </div>
      <table className="lgl-window" aria-label="Visible window">
        <tbody>
          {Array.from({ length: model.rows }, (_, row) => (
            <tr key={row}>
              {result.window.map((col, reel) => (
                <td
                  key={reel}
                  className={
                    winningCells.has(`${String(reel)}-${String(row)}`) ? "lgl-win" : undefined
                  }
                >
                  {symbolNameOf(model, col[row])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul>
        {result.lineWins.map((w) => (
          <li key={w.paylineId}>
            Line {w.paylineId}: {w.count} × {symbolNameOf(model, w.symbol)}
            {w.withWild ? " (with wild)" : ""} pays {w.pay}
          </li>
        ))}
        {result.scatter.count > 0 && (
          <li>
            {result.scatter.count} scatter(s): pays {result.scatter.pay}
            {result.scatter.freeSpinsAwarded > 0
              ? `, awards ${String(result.scatter.freeSpinsAwarded)} free spins`
              : ""}
          </li>
        )}
      </ul>
      <p>
        <strong>Total win: {result.totalWin} coins</strong> (
        {(result.totalWin / model.lineCount).toFixed(2)} × total bet
        {result.multiplier > 1 ? `, multiplier ×${String(result.multiplier)} applied` : ""})
      </p>
    </section>
  );
}

// ─── Free spins (Markov chain) ───────────────────────────────────────────────

export function FeatureSection({ state }: { readonly state: LabState }) {
  const result = state.analytic.result;
  const model = state.model;
  const [awardIndex, setAwardIndex] = useState(0);
  if (result === null || model === null) return <Pending state={state} />;
  const fs = model.freeSpins;
  const feature = result.features[Math.min(awardIndex, result.features.length - 1)];
  return (
    <section className="lgs-panel" aria-labelledby="lgl-feature">
      <h2 id="lgl-feature">Free spins as a Markov chain</h2>
      <p className="lgs-note">
        State (n, r) = (spins remaining, retriggers used). Each free spin falls into one outcome
        class j with probability p<sub>j</sub>; a retriggering class adds a<sub>j</sub> spins while
        r &lt; R = {fs.maxRetriggers}. Transition: (n, r) → (n − 1 + a<sub>j</sub>, r + 1) on an
        applied retrigger, else (n − 1, r). The chain ends at n = 0. Multiplier ×{fs.multiplier}.
      </p>
      <h3>Outcome classes of one free spin</h3>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Class
            </th>
            <th scope="col">Adds spins</th>
            <th scope="col">p_j</th>
            <th scope="col">E[w | j] (coins)</th>
          </tr>
        </thead>
        <tbody>
          {result.classes.map((c) => {
            const p = toNumber(c.probability);
            return (
              <tr key={c.award}>
                <th scope="row">{c.award === 0 ? "no retrigger" : "retrigger"}</th>
                <td>{c.award}</td>
                <td title={toFractionString(c.probability)}>{pctAuto(p)}</td>
                <td>{p > 0 ? (toNumber(c.winMoment1) / p).toFixed(3) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h3>Expected spins by initial award</h3>
      <table className="lgs-table lgs-compact">
        <thead>
          <tr>
            <th scope="col" style={{ textAlign: "left" }}>
              Initial award
            </th>
            <th scope="col">E[N] spins played</th>
            <th scope="col">E[F] feature win (× bet)</th>
          </tr>
        </thead>
        <tbody>
          {[...result.round.spinsByAward].map(([award, n]) => (
            <tr key={award}>
              <th scope="row">{award}</th>
              <td>{toNumber(n).toFixed(4)}</td>
              <td>
                {(
                  (toNumber(n) * toNumber(result.round.expectedFreeSpinWin)) /
                  model.lineCount
                ).toFixed(3)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="lgs-note">
        E[F] = E[N] · E[free spin win] (Wald's identity: the number of spins is a stopping time of
        independent spins). Per round: E[free spins] ={" "}
        {toNumber(result.round.expectedFreeSpinsPerRound).toFixed(5)}.
      </p>
      {feature !== undefined && (
        <>
          <h3>Distribution of spins played</h3>
          {result.features.length > 1 && (
            <div className="lgs-toolbar" role="group" aria-label="Initial award">
              {result.features.map((f, i) => (
                <button
                  key={f.award}
                  type="button"
                  className="lgs-tab"
                  aria-pressed={i === awardIndex}
                  onClick={() => {
                    setAwardIndex(i);
                  }}
                >
                  Award {f.award}
                </button>
              ))}
            </div>
          )}
          <ColumnChart
            title={`P(total free spins played = s), initial award ${String(feature.award)}`}
            xLabel="spins"
            data={feature.distribution.spins.map(([s, p]) => ({
              label: String(s),
              value: toNumber(p),
            }))}
            format={pctAuto}
          />
          <table className="lgs-table lgs-compact">
            <thead>
              <tr>
                <th scope="col" style={{ textAlign: "left" }}>
                  Retriggers used
                </th>
                {feature.distribution.retriggers.map((_, r) => (
                  <th key={r} scope="col">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Probability</th>
                {feature.distribution.retriggers.map((p, r) => (
                  <td key={r}>{pctAuto(toNumber(p))}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

// ─── Monte Carlo ─────────────────────────────────────────────────────────────

const MC_SIZES = [1e6, 1e7, 1e8] as const;

export function MonteCarloSection({
  lab,
  state,
}: {
  readonly lab: LabModel;
  readonly state: LabState;
}) {
  const [rounds, setRounds] = useState<number>(1e7);
  const mc = state.monteCarlo;
  const s = mc.summary;
  const exactRtp = state.analytic.result ? toNumber(state.analytic.result.round.rtp) : null;
  const z = s !== null && exactRtp !== null ? (s.rtp - exactRtp) / s.standardError : null;
  const hit = state.exact.stats ? toNumber(state.exact.stats.round.hitFrequency) : null;
  const sd = state.exact.stats?.round.standardDeviation ?? null;
  return (
    <section className="lgs-panel" aria-labelledby="lgl-mc">
      <h2 id="lgl-mc">Monte Carlo</h2>
      <p className="lgs-note">
        Plays complete rounds (base spin plus any feature) with {mc.streams || 40} independent
        seeded streams on a worker pool. Streams are merged in seed order, so the curve and the
        result are the same whatever the pool size, and a 10⁸ run reproduces the committed report.
      </p>
      <div className="lgs-row">
        <div className="lgs-toolbar" role="group" aria-label="Rounds">
          {MC_SIZES.map((n) => (
            <button
              key={n}
              type="button"
              className="lgs-tab"
              aria-pressed={rounds === n}
              disabled={mc.status === "running"}
              onClick={() => {
                setRounds(n);
              }}
            >
              10{superscript(Math.round(Math.log10(n)))}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="lgs-primary"
          disabled={mc.status === "running" || state.model === null}
          onClick={() => void lab.runMonteCarlo(rounds)}
        >
          Run {int(rounds)} rounds
        </button>
        <button
          type="button"
          disabled={mc.status !== "running"}
          onClick={() => {
            lab.cancel("monteCarlo");
          }}
        >
          Cancel
        </button>
        {mc.status === "running" && (
          <Progress done={mc.streamsDone} total={mc.streams} label="Streams merged" />
        )}
        <span className="lgs-note" role="status">
          {mc.status === "running"
            ? `Running · ${seconds(mc.elapsedMs)}`
            : mc.status === "done"
              ? `Done: ${int(mc.rounds)} rounds in ${seconds(mc.elapsedMs)}`
              : mc.status === "cancelled"
                ? "Cancelled"
                : mc.status === "failed"
                  ? `Failed: ${mc.error ?? ""}`
                  : ""}
        </span>
      </div>
      <ConvergenceChart
        title="RTP estimate as streams are merged"
        points={mc.points}
        exact={exactRtp}
        format={(v) => pct(v, 2)}
      />
      {s !== null && (
        <table className="lgs-table lgs-compact">
          <thead>
            <tr>
              <th scope="col" style={{ textAlign: "left" }}>
                Measure
              </th>
              <th scope="col">Simulated</th>
              <th scope="col">95% interval</th>
              <th scope="col">Exact</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">RTP</th>
              <td>{pct(s.rtp)}</td>
              <td>
                {pct(s.ci95[0])} – {pct(s.ci95[1])}
              </td>
              <td>{exactRtp === null ? "—" : pct(exactRtp)}</td>
            </tr>
            <tr>
              <th scope="row">Hit frequency</th>
              <td>{pct(s.hitFrequency, 2)}</td>
              <td>
                {pct(s.hitFrequencyCi95[0], 2)} – {pct(s.hitFrequencyCi95[1], 2)}
              </td>
              <td>{hit === null ? "needs exact run" : pct(hit, 2)}</td>
            </tr>
            <tr>
              <th scope="row">σ per round</th>
              <td>{s.standardDeviation.toFixed(3)}</td>
              <td />
              <td>{sd === null ? "needs exact run" : sd.toFixed(3)}</td>
            </tr>
            <tr>
              <th scope="row">Feature trigger rate</th>
              <td>{pctAuto(s.triggerFrequency)}</td>
              <td />
              <td>
                {state.analytic.result
                  ? pctAuto(toNumber(state.analytic.result.round.triggerProbability))
                  : "—"}
              </td>
            </tr>
            <tr>
              <th scope="row">Largest round win</th>
              <td>{s.maxWinMultiple.toFixed(1)} × bet</td>
              <td />
              <td />
            </tr>
          </tbody>
        </table>
      )}
      {z !== null && (
        <p>
          z = (estimate − exact) / standard error = <strong>{z.toFixed(2)}</strong>.{" "}
          {Math.abs(z) <= 1.96
            ? "The exact RTP lies inside the 95% interval."
            : Math.abs(z) <= 3.29
              ? "Outside the 95% interval but within ±3.29 (expected about 1 run in 20)."
              : "Beyond ±3.29: investigate (generator, model or simulator)."}
        </p>
      )}
    </section>
  );
}

// ─── Formulas ────────────────────────────────────────────────────────────────

export function FormulasSection() {
  return (
    <section className="lgs-panel lgl-formulas" aria-labelledby="lgl-formulas">
      <h2 id="lgl-formulas">Formulas</h2>
      <dl>
        <dt>Return to player</dt>
        <dd>
          RTP = E[W] / B, with W the round win and B the total bet. Every stop vector is equally
          likely, so for one spin E[w] = Σ<sub>stops</sub> win(stops) / Π<sub>reels</sub> |strip|.
        </dd>
        <dt>Round win</dt>
        <dd>
          W = W<sub>base</sub> + F, where F is the feature win when the base spin awards free spins
          and 0 otherwise. RTP<sub>base</sub> = E[W<sub>base</sub>] / B, RTP<sub>feature</sub> =
          E[F] / B.
        </dd>
        <dt>Feature (Wald's identity)</dt>
        <dd>
          E[F] = Σ<sub>a</sub> P(award a) · E[N<sub>a</sub>] · E[w<sub>free</sub>], where N
          <sub>a</sub> is the number of spins played from award a, computed on the Markov chain of
          (spins remaining, retriggers used).
        </dd>
        <dt>Variance and volatility</dt>
        <dd>
          Var(W/B) = E[(W/B)²] − RTP². Given the scatter count, the base win and the feature are
          independent, so E[W²] = Σ<sub>k</sub> E[W<sub>base</sub>² + 2 W<sub>base</sub>F + F² | k]
          P(k), with E[F²] from the chain. σ = √Var is reported per round, in multiples of the total
          bet.
        </dd>
        <dt>Hit frequency</dt>
        <dd>P(W &gt; 0 or the round awards free spins).</dd>
        <dt>Monte Carlo interval</dt>
        <dd>
          Estimate R̂ = mean of W/B over n rounds; standard error s/√n with s the sample standard
          deviation; 95% interval R̂ ± 1.96 · s/√n. z = (R̂ − RTP) / (s/√n); |z| ≤ 3.29 is the
          acceptance limit of the report.
        </dd>
        <dt>Hit-frequency interval</dt>
        <dd>Wilson score interval at 95%.</dd>
      </dl>
      <p className="lgs-note">
        The derivations and worked examples are in docs/MATHEMATICAL_MODEL.md.
      </p>
    </section>
  );
}

// ─── Export ──────────────────────────────────────────────────────────────────

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

export function ExportSection({
  lab,
  state,
}: {
  readonly lab: LabModel;
  readonly state: LabState;
}) {
  const [message, setMessage] = useState<string | null>(null);
  const ready = state.exact.status === "done";
  const save = async (format: "json" | "md") => {
    const out = await lab.report();
    if (out === null) return;
    const base = `${out.report.config.id}-v${String(out.report.config.version)}.validation`;
    if (format === "json") download(`${base}.json`, out.json, "application/json");
    else download(`${base}.md`, out.markdown, "text/markdown");
    setMessage(`Saved ${base}.${format}`);
  };
  return (
    <section className="lgs-panel" aria-labelledby="lgl-export">
      <h2 id="lgl-export">Validation report</h2>
      <p className="lgs-note">
        Same schema and exact figures as <code>pnpm math:report</code>. Needs the exact run;
        includes the Monte Carlo section when a simulation has finished (
        {state.monteCarlo.status === "done" ? `${int(state.monteCarlo.rounds)} rounds` : "none yet"}
        ).
      </p>
      <div className="lgs-row">
        <button type="button" disabled={!ready} onClick={() => void save("json")}>
          Download JSON
        </button>
        <button type="button" disabled={!ready} onClick={() => void save("md")}>
          Download Markdown
        </button>
        <span className="lgs-note" role="status">
          {ready ? message : "Run the exact enumeration first (Overview)."}
        </span>
      </div>
    </section>
  );
}

function Pending({ state }: { readonly state: LabState }) {
  return (
    <p className="lgs-note" role="status">
      {state.analytic.status === "failed"
        ? `Analysis failed: ${state.analytic.error ?? ""}`
        : "Analysing…"}
    </p>
  );
}
