import { useState } from "react";
import { LIMITS, MatchCountSchema } from "@lucky-garage/domain";
import type { GameMode, MatchCount, SymbolId, SymbolTier } from "@lucky-garage/domain";
import {
  addCoinValue,
  addPayline,
  insertStripCell,
  removeCoinValue,
  removePayline,
  removeStripCell,
  setAward,
  setCoinValue,
  setFreeSpins,
  setGeneral,
  setLinePay,
  setPaylineRow,
  setScatterPay,
  setStake,
  setStripCell,
  setSymbol,
} from "../draft.js";
import type { StudioModel, StudioState } from "../model.js";
import { issuesAt } from "../params.js";
import { occurrences, scatterGap, windowAt, wrap } from "../strips.js";
import { Field, IssueList, NumberInput, ParamHelp, TextInput } from "./fields.js";

const COUNTS: readonly MatchCount[] = MatchCountSchema.options;

interface EditorProps {
  readonly model: StudioModel;
  readonly state: StudioState;
}

export function GeneralEditor({ model, state }: EditorProps) {
  const d = state.draft;
  return (
    <section className="lgs-panel" aria-labelledby="lgs-general">
      <h2 id="lgs-general">General</h2>
      <Field param="general.id" issues={state.issues}>
        {(id) => (
          <TextInput
            id={id}
            value={d.id}
            maxLength={64}
            onCommit={(v) => {
              model.edit((x) => setGeneral(x, { id: v }));
            }}
          />
        )}
      </Field>
      <Field param="general.version" issues={state.issues}>
        {(id) => (
          <NumberInput
            id={id}
            value={d.version}
            range={{ min: 1, max: 1_000_000 }}
            onCommit={(v) => {
              if (v !== null) model.edit((x) => setGeneral(x, { version: v }));
            }}
          />
        )}
      </Field>
      <Field param="general.title" issues={state.issues}>
        {(id) => (
          <TextInput
            id={id}
            value={d.title}
            maxLength={60}
            onCommit={(v) => {
              model.edit((x) => setGeneral(x, { title: v }));
            }}
          />
        )}
      </Field>
      <Field param="general.description" issues={state.issues}>
        {(id) => (
          <TextInput
            id={id}
            multiline
            value={d.description}
            maxLength={2000}
            onCommit={(v) => {
              model.edit((x) => setGeneral(x, { description: v }));
            }}
          />
        )}
      </Field>
    </section>
  );
}

export function SymbolsEditor({ model, state }: EditorProps) {
  return (
    <section className="lgs-panel" aria-labelledby="lgs-symbols">
      <h2 id="lgs-symbols">Symbols</h2>
      <ParamHelp param="symbols.set" />
      <table className="lgs-table">
        <thead>
          <tr>
            <th scope="col">Id</th>
            <th scope="col">Kind</th>
            <th scope="col">Tier</th>
            <th scope="col">Name</th>
            <th scope="col">Description</th>
          </tr>
        </thead>
        <tbody>
          {state.draft.symbols.map((s, i) => (
            <tr key={s.id}>
              <th scope="row">
                <code>{s.id}</code>
              </th>
              <td>{s.kind}</td>
              <td>
                <select
                  aria-label={`Tier of ${s.id}`}
                  value={s.tier}
                  onChange={(e) => {
                    model.edit((x) => setSymbol(x, s.id, { tier: e.target.value as SymbolTier }));
                  }}
                >
                  <option value="high">high</option>
                  <option value="low">low</option>
                  <option value="special">special</option>
                </select>
              </td>
              <td>
                <TextInput
                  label={`Name of ${s.id}`}
                  value={s.name}
                  maxLength={40}
                  onCommit={(v) => {
                    model.edit((x) => setSymbol(x, s.id, { name: v }));
                  }}
                />
              </td>
              <td>
                <TextInput
                  label={`Description of ${s.id}`}
                  value={s.description}
                  maxLength={500}
                  onCommit={(v) => {
                    model.edit((x) => setSymbol(x, s.id, { description: v }));
                  }}
                />
                <IssueList issues={issuesAt(state.issues, ["symbols", i])} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function ReelsEditor({ model, state }: EditorProps) {
  const [mode, setMode] = useState<GameMode>("base");
  const [reel, setReel] = useState(0);
  const [stop, setStop] = useState(0);
  const d = state.draft;
  const strips = d.reelSets[mode];
  const strip = strips[reel] ?? [];
  const rows = d.grid.rows;
  const shown = new Set(Array.from({ length: rows }, (_, r) => wrap(stop + r, strip.length)));
  const symbolIds = d.symbols.map((s) => s.id);
  const gap = scatterGap(d, strip);
  return (
    <section className="lgs-panel" aria-labelledby="lgs-reels">
      <h2 id="lgs-reels">Reel strips</h2>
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
            {m === "base" ? "Base game" : "Free spins"}
          </button>
        ))}
        <span className="lgs-sep" />
        {strips.map((s, r) => (
          <button
            key={r}
            type="button"
            className="lgs-tab"
            aria-pressed={reel === r}
            onClick={() => {
              setReel(r);
            }}
          >
            Reel {r + 1} <small>({s.length})</small>
          </button>
        ))}
      </div>
      <ParamHelp param={mode === "base" ? "reels.base" : "reels.free"} />
      <IssueList issues={issuesAt(state.issues, ["reelSets", mode, reel])} />

      <div className="lgs-columns">
        <div>
          <h3>
            Reel {reel + 1}: {strip.length} positions{" "}
            <small>
              ({LIMITS.stripLength.min}–{LIMITS.stripLength.max}; circular, position 0 follows{" "}
              {strip.length - 1})
            </small>
          </h3>
          <ol className="lgs-strip" start={0}>
            {strip.map((id, pos) => (
              <li key={pos} className={shown.has(pos) ? "lgs-in-window" : undefined}>
                <span className="lgs-pos">{pos}</span>
                <select
                  aria-label={`Reel ${reel + 1} position ${pos}`}
                  value={id}
                  onChange={(e) => {
                    model.edit((x) => setStripCell(x, mode, reel, pos, e.target.value as SymbolId));
                  }}
                >
                  {symbolIds.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="lgs-icon"
                  title="Insert a copy before"
                  aria-label={`Insert before position ${pos}`}
                  disabled={strip.length >= LIMITS.stripLength.max}
                  onClick={() => {
                    model.edit((x) => insertStripCell(x, mode, reel, pos, id));
                  }}
                >
                  +
                </button>
                <button
                  type="button"
                  className="lgs-icon"
                  title="Remove"
                  aria-label={`Remove position ${pos}`}
                  disabled={strip.length <= LIMITS.stripLength.min}
                  onClick={() => {
                    model.edit((x) => removeStripCell(x, mode, reel, pos));
                  }}
                >
                  −
                </button>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>Window preview</h3>
          <label className="lgs-inline">
            Stop{" "}
            <input
              type="number"
              className="lgs-number"
              value={stop}
              onChange={(e) => {
                setStop(wrap(Math.round(Number(e.target.value) || 0), Math.max(1, strip.length)));
              }}
            />
          </label>
          <ol
            className="lgs-window"
            aria-label={`Rows shown when reel ${reel + 1} stops at ${stop}`}
          >
            {windowAt(strip, stop, rows).map((id, r) => (
              <li key={r}>
                <small>row {r}</small> <code>{id}</code>
              </li>
            ))}
          </ol>
          <p className="lgs-note">
            Scatter spacing:{" "}
            {gap === null ? "fewer than two scatters" : `${gap} positions (needs ≥ ${rows})`}
          </p>
          <h3>Occurrences ({mode === "base" ? "base game" : "free spins"})</h3>
          <table className="lgs-table lgs-compact">
            <thead>
              <tr>
                <th scope="col">Symbol</th>
                {strips.map((_, r) => (
                  <th key={r} scope="col">
                    R{r + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.symbols.map((sym) => (
                <tr key={sym.id}>
                  <th scope="row">
                    <code>{sym.id}</code>
                  </th>
                  {strips.map((s, r) => {
                    const o = occurrences(d, s).find((x) => x.id === sym.id);
                    return (
                      <td key={r} title={`${((o?.share ?? 0) * 100).toFixed(1)}% per row`}>
                        {o?.count ?? 0}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export function PaylinesEditor({ model, state }: EditorProps) {
  const d = state.draft;
  return (
    <section className="lgs-panel" aria-labelledby="lgs-paylines">
      <h2 id="lgs-paylines">Paylines ({d.paylines.length})</h2>
      <ParamHelp param="paylines.lines" />
      <div className="lgs-toolbar">
        <button
          type="button"
          disabled={d.paylines.length >= LIMITS.paylines.max}
          onClick={() => {
            model.edit(addPayline);
          }}
        >
          Add payline
        </button>
        <span className="lgs-note">
          Total bet: {d.paylines.length} coins ({LIMITS.paylines.min}–{LIMITS.paylines.max} lines)
        </span>
      </div>
      <IssueList
        issues={state.issues.filter((i) => i.path[0] === "paylines" && i.path.length === 1)}
      />
      <ul className="lgs-lines">
        {d.paylines.map((line, index) => (
          <li key={line.id} className="lgs-line">
            <div className="lgs-line-head">
              <strong>Line {line.id}</strong> <code>[{line.rows.join(", ")}]</code>
              <button
                type="button"
                className="lgs-icon"
                aria-label={`Remove payline ${line.id}`}
                disabled={d.paylines.length <= LIMITS.paylines.min}
                onClick={() => {
                  model.edit((x) => removePayline(x, index));
                }}
              >
                ×
              </button>
            </div>
            <div className="lgs-grid" role="grid" aria-label={`Payline ${line.id} pattern`}>
              {Array.from({ length: d.grid.rows }, (_, row) => (
                <div key={row} role="row" className="lgs-grid-row">
                  {line.rows.map((r, reel) => (
                    <button
                      key={reel}
                      type="button"
                      role="gridcell"
                      className={r === row ? "lgs-cell lgs-on" : "lgs-cell"}
                      aria-pressed={r === row}
                      aria-label={`Line ${line.id}: reel ${reel + 1} row ${row}`}
                      onClick={() => {
                        model.edit((x) => setPaylineRow(x, index, reel, row));
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
            <IssueList issues={issuesAt(state.issues, ["paylines", index])} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PaytableEditor({ model, state }: EditorProps) {
  const d = state.draft;
  const payers = d.symbols.filter((s) => s.kind !== "scatter");
  return (
    <section className="lgs-panel" aria-labelledby="lgs-paytable">
      <h2 id="lgs-paytable">Paytable</h2>
      <ParamHelp param="paytable.lines" />
      <table className="lgs-table">
        <thead>
          <tr>
            <th scope="col">Symbol</th>
            {COUNTS.map((n) => (
              <th key={n} scope="col">
                × {n}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {payers.map((s) => (
            <tr key={s.id}>
              <th scope="row">
                <code>{s.id}</code> <small>{s.kind === "wild" ? "wild" : s.tier}</small>
              </th>
              {COUNTS.map((n) => (
                <td key={n}>
                  <NumberInput
                    label={`${s.id} pays for ${n}`}
                    value={d.paytable.lines[s.id]?.[n]}
                    range={LIMITS.linePay}
                    allowEmpty
                    onCommit={(v) => {
                      model.edit((x) => setLinePay(x, s.id, n, v));
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <IssueList issues={issuesAt(state.issues, ["paytable", "lines"])} />
      <h3>
        Scatter pays <small>(× total bet)</small>
      </h3>
      <ParamHelp param="paytable.scatter" />
      <div className="lgs-row">
        {COUNTS.map((n) => (
          <label key={n} className="lgs-inline">
            {n}:{" "}
            <NumberInput
              label={`Scatter pays for ${n}`}
              value={d.paytable.scatter[n]}
              range={LIMITS.scatterPay}
              allowEmpty
              onCommit={(v) => {
                model.edit((x) => setScatterPay(x, n, v));
              }}
            />
          </label>
        ))}
      </div>
      <IssueList issues={issuesAt(state.issues, ["paytable", "scatter"])} />
    </section>
  );
}

export function FreeSpinsEditor({ model, state }: EditorProps) {
  const fs = state.draft.features.freeSpins;
  return (
    <section className="lgs-panel" aria-labelledby="lgs-free">
      <h2 id="lgs-free">Free spins</h2>
      <Field param="freeSpins.triggerCount" issues={state.issues}>
        {(id) => (
          <NumberInput
            id={id}
            value={fs.triggerCount}
            range={{ min: 2, max: LIMITS.reels }}
            onCommit={(v) => {
              if (v !== null) model.edit((x) => setFreeSpins(x, { triggerCount: v }));
            }}
          />
        )}
      </Field>
      <Field param="freeSpins.awards" issues={state.issues}>
        {() => (
          <div className="lgs-row">
            {COUNTS.map((n) => (
              <label key={n} className="lgs-inline">
                {n} scatters:{" "}
                <NumberInput
                  label={`Free spins for ${n} scatters`}
                  value={fs.awards[n]}
                  range={LIMITS.freeSpinsAward}
                  allowEmpty
                  onCommit={(v) => {
                    model.edit((x) => setAward(x, n, v));
                  }}
                />
              </label>
            ))}
          </div>
        )}
      </Field>
      <Field param="freeSpins.multiplier" issues={state.issues}>
        {(id) => (
          <NumberInput
            id={id}
            value={fs.multiplier}
            range={LIMITS.multiplier}
            onCommit={(v) => {
              if (v !== null) model.edit((x) => setFreeSpins(x, { multiplier: v }));
            }}
          />
        )}
      </Field>
      <Field param="freeSpins.maxRetriggers" issues={state.issues}>
        {(id) => (
          <NumberInput
            id={id}
            value={fs.maxRetriggers}
            range={LIMITS.maxRetriggers}
            onCommit={(v) => {
              if (v !== null) model.edit((x) => setFreeSpins(x, { maxRetriggers: v }));
            }}
          />
        )}
      </Field>
      <Field param="freeSpins.stickyWilds" issues={state.issues}>
        {(id) => (
          <label className="lgs-inline">
            <input
              id={id}
              type="checkbox"
              checked={fs.stickyWilds === true}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                model.edit((x) => setFreeSpins(x, { stickyWilds: on }));
              }}
            />{" "}
            Hold wilds until the feature ends
          </label>
        )}
      </Field>
    </section>
  );
}

export function StakeEditor({ model, state }: EditorProps) {
  const st = state.draft.stake;
  return (
    <section className="lgs-panel" aria-labelledby="lgs-stake">
      <h2 id="lgs-stake">Stake</h2>
      <Field param="stake.coinValues" issues={state.issues}>
        {() => (
          <div className="lgs-row">
            {st.coinValues.map((v, i) => (
              <span key={i} className="lgs-chip">
                <NumberInput
                  label={`Coin value ${i + 1}`}
                  value={v}
                  range={LIMITS.coinValue}
                  onCommit={(n) => {
                    if (n !== null) model.edit((x) => setCoinValue(x, i, n));
                  }}
                />
                <button
                  type="button"
                  className="lgs-icon"
                  aria-label={`Remove coin value ${v}`}
                  disabled={st.coinValues.length <= LIMITS.coinValues.min}
                  onClick={() => {
                    model.edit((x) => removeCoinValue(x, i));
                  }}
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              disabled={st.coinValues.length >= LIMITS.coinValues.max}
              onClick={() => {
                model.edit(addCoinValue);
              }}
            >
              Add
            </button>
          </div>
        )}
      </Field>
      <Field param="stake.defaultCoinValue" issues={state.issues}>
        {(id) => (
          <select
            id={id}
            value={st.defaultCoinValue}
            onChange={(e) => {
              model.edit((x) => setStake(x, { defaultCoinValue: Number(e.target.value) }));
            }}
          >
            {st.coinValues.includes(st.defaultCoinValue) ? null : (
              <option value={st.defaultCoinValue}>{st.defaultCoinValue} (not a coin value)</option>
            )}
            {st.coinValues.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field param="stake.creditDecimals" issues={state.issues}>
        {(id) => (
          <NumberInput
            id={id}
            value={st.creditDecimals}
            range={LIMITS.creditDecimals}
            onCommit={(v) => {
              if (v !== null) model.edit((x) => setStake(x, { creditDecimals: v }));
            }}
          />
        )}
      </Field>
    </section>
  );
}
