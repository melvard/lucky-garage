import type { ControllerSnapshot, PresentationState, TraceEntry } from "@lucky-garage/client";
import type { FaultKind, RoundView } from "@lucky-garage/domain";
import { ServiceError } from "@lucky-garage/domain";
import { checkConsistency } from "./consistency.js";
import type { ConsistencyReport } from "./consistency.js";
import type { InspectorTarget } from "./target.js";

/**
 * Fault and recovery demonstrations. Each scenario arms one fault (or makes
 * one disruptive move), plays an ordinary round through the real game, and
 * then checks what must hold afterwards: its own expectations plus the
 * general wallet/round consistency (consistency.ts). Faults are cleared
 * before and after every run, so a scenario never leaves anything armed for
 * normal play.
 */

export interface Expectation {
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface ScenarioContext {
  readonly target: InspectorTarget;
  /** Records a step for the run log. */
  step(text: string): void;
  /** Trace entries observed since the scenario started. */
  readonly trace: readonly TraceEntry[];
  expect(label: string, ok: boolean, detail?: string): void;
  /** Spins and waits until the game is idle again; returns the last round. */
  spinRound(): Promise<RoundView | null>;
  waitFor(
    predicate: (s: ControllerSnapshot) => boolean,
    what: string,
    timeoutMs?: number,
  ): Promise<void>;
  /** Waits until a trace entry matches (already seen ones count). */
  waitForTrace(
    predicate: (e: TraceEntry) => boolean,
    what: string,
    timeoutMs?: number,
  ): Promise<void>;
  arm(kind: FaultKind, times?: number, delayMs?: number): Promise<void>;
}

export interface Scenario {
  readonly id: string;
  readonly title: string;
  /** What is injected. */
  readonly fault: string;
  /** What the architecture must do about it. */
  readonly expected: string;
  run(ctx: ScenarioContext): Promise<void>;
}

export interface ScenarioResult {
  readonly id: string;
  readonly ok: boolean;
  readonly steps: readonly string[];
  readonly expectations: readonly Expectation[];
  readonly consistency: ConsistencyReport | null;
  readonly error: string | null;
  readonly durationMs: number;
}

// ── trace predicates ─────────────────────────────────────────────────────────

const isTransport = (e: TraceEntry, type: string): boolean =>
  e.source === "transport" && e.diagnostic.type === type;
const handled = (e: TraceEntry) =>
  e.source === "service" && e.event.type === "request.handled" ? e.event : null;
const states = (trace: readonly TraceEntry[]): PresentationState[] =>
  trace.flatMap((e) => (e.source === "client" ? [e.transition.to] : []));
const count = (trace: readonly TraceEntry[], p: (e: TraceEntry) => boolean) =>
  trace.filter(p).length;

const IN_ROUND: ReadonlySet<PresentationState> = new Set([
  "PRESENTING",
  "FEATURE_INTRO",
  "FEATURE_PRESENTING",
  "FEATURE_REQUESTING",
]);

function expectPlayedOnce(ctx: ScenarioContext, round: RoundView | null): void {
  ctx.expect(
    "A round was played",
    round !== null && round.state === "CLOSED",
    round === null ? "no round" : `round ${round.id.slice(0, 10)} is ${round.state}`,
  );
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "interrupted-response",
    title: "Interrupted response",
    fault: "The service commits the round, but its response is lost (drop-response ×1).",
    expected:
      "The client times out, retries with the same idempotency key and receives the stored outcome (replayed). One debit, one round.",
    async run(ctx) {
      await ctx.arm("drop-response");
      const round = await ctx.spinRound();
      expectPlayedOnce(ctx, round);
      ctx.expect("Client timed out once", count(ctx.trace, (e) => isTransport(e, "timeout")) === 1);
      ctx.expect(
        "Retry was answered from the idempotency store",
        ctx.trace.some(
          (e) => handled(e)?.requestType === "round.play" && handled(e)?.replayed === true,
        ),
      );
    },
  },
  {
    id: "timeout",
    title: "Slow response (timeout)",
    fault: "The response is delayed past the client's timeout (delay-response ×1).",
    expected:
      "The client gives up, retries with the same key and gets the replayed outcome; the late original arrives afterwards and is ignored. One debit.",
    async run(ctx) {
      const delay = ctx.target.requestTimeoutMs + 800;
      await ctx.arm("delay-response", 1, delay);
      const round = await ctx.spinRound();
      expectPlayedOnce(ctx, round);
      ctx.step("Waiting for the late response…");
      await ctx.waitForTrace((e) => isTransport(e, "ignored"), "the late response", delay + 2000);
      ctx.expect("Client timed out once", count(ctx.trace, (e) => isTransport(e, "timeout")) === 1);
      ctx.expect(
        "Late response was ignored",
        count(ctx.trace, (e) => isTransport(e, "ignored")) >= 1,
      );
      ctx.expect(
        "Retry was replayed",
        ctx.trace.some(
          (e) => handled(e)?.requestType === "round.play" && handled(e)?.replayed === true,
        ),
      );
    },
  },
  {
    id: "duplicate-request",
    title: "Duplicate request",
    fault: "The client sends round.play twice with the same idempotency key (double submit).",
    expected:
      "The service plays one round and replays its outcome for the copy; the copy's response is ignored. One debit.",
    async run(ctx) {
      ctx.target.duplicateNextRequest();
      ctx.step("Armed: duplicate the next round request");
      const round = await ctx.spinRound();
      expectPlayedOnce(ctx, round);
      await ctx.waitForTrace((e) => isTransport(e, "ignored"), "the copy's response", 3000);
      const plays = ctx.trace.flatMap((e) => {
        const h = handled(e);
        return h?.requestType === "round.play" ? [h] : [];
      });
      ctx.expect(
        "Service handled two round.play requests",
        plays.length === 2,
        `${String(plays.length)} handled`,
      );
      ctx.expect("Exactly one was replayed", plays.filter((h) => h.replayed).length === 1);
      ctx.expect(
        "The copy's response was ignored",
        count(ctx.trace, (e) => isTransport(e, "ignored")) === 1,
      );
    },
  },
  {
    id: "duplicate-response",
    title: "Duplicate response",
    fault: "The service sends its response twice (duplicate-response ×1).",
    expected: "The client settles the request with the first copy and ignores the second.",
    async run(ctx) {
      await ctx.arm("duplicate-response");
      const round = await ctx.spinRound();
      expectPlayedOnce(ctx, round);
      await ctx.waitForTrace((e) => isTransport(e, "ignored"), "the second copy", 3000);
      ctx.expect("Second copy ignored", count(ctx.trace, (e) => isTransport(e, "ignored")) === 1);
    },
  },
  {
    id: "failed-transaction",
    title: "Failed transaction",
    fault: "The next storage transaction fails at commit (storage-failure ×1).",
    expected:
      "Nothing is written; the client retries (STORAGE_FAILURE is retryable) and the second attempt commits once.",
    async run(ctx) {
      await ctx.arm("storage-failure");
      const round = await ctx.spinRound();
      expectPlayedOnce(ctx, round);
      const plays = ctx.trace.flatMap((e) => {
        const h = handled(e);
        return h?.requestType === "round.play" ? [h] : [];
      });
      ctx.expect(
        "First attempt rolled back",
        plays[0]?.ok === false && plays[0].code === "STORAGE_FAILURE",
        plays[0] === undefined
          ? "no attempt"
          : `first: ${plays[0].ok ? "ok" : (plays[0].code ?? "")}`,
      );
      ctx.expect(
        "Second attempt committed (not a replay)",
        plays[1]?.ok === true && !plays[1].replayed,
      );
    },
  },
  {
    id: "wallet-refused",
    title: "Wallet refuses the debit",
    fault: "The wallet refuses the next debit (wallet-unavailable ×1).",
    expected:
      "The round is REJECTED before any debit; the balance is unchanged and the game returns to IDLE with a message.",
    async run(ctx) {
      const before = ctx.target.snapshot.balance;
      await ctx.arm("wallet-unavailable");
      const round = await ctx.spinRound();
      const snap = ctx.target.snapshot;
      ctx.expect(
        "Player sees WALLET_UNAVAILABLE",
        snap.lastError?.code === "WALLET_UNAVAILABLE",
        snap.lastError?.code ?? "no error",
      );
      ctx.expect(
        "Balance unchanged",
        snap.balance === before,
        `${String(before)} → ${String(snap.balance)}`,
      );
      ctx.expect("No new round was presented", round === null || round.state === "CLOSED");
      const sessionId = snap.session?.id ?? "";
      const latest = (await ctx.target.service.history(sessionId, 1)).rounds[0];
      ctx.expect(
        "Service recorded the round as REJECTED",
        latest?.state === "REJECTED" && latest.reason?.code === "WALLET_UNAVAILABLE",
        latest === undefined ? "no round" : `${latest.state} ${latest.reason?.code ?? ""}`,
      );
    },
  },
  {
    id: "refresh-mid-round",
    title: "Refresh mid-round",
    fault:
      "The page (game, client and service worker) is torn down while a round is being presented.",
    expected:
      "The new page resumes the same round from the service (RECOVERING), presents it and closes it. No second debit; the outcome is unchanged.",
    async run(ctx) {
      const t = ctx.target;
      ctx.step("Spinning; the game restarts as soon as the result is shown");
      void t.spin();
      await ctx.waitFor((s) => IN_ROUND.has(s.state), "the round to be presented", 10_000);
      const roundId = t.snapshot.round?.id ?? null;
      const win = t.snapshot.round?.winCoins ?? null;
      ctx.step(`Restarting during ${t.snapshot.state} of round ${roundId?.slice(0, 10) ?? "?"}`);
      await t.restart();
      await ctx.waitFor(
        (s) => s.state === "IDLE",
        "the restarted game to finish the round",
        60_000,
      );
      const after = t.snapshot.round;
      ctx.expect("Recovered through RECOVERING", states(ctx.trace).includes("RECOVERING"));
      ctx.expect(
        "Same round completed",
        after?.id === roundId && after.state === "CLOSED",
        `${after?.id.slice(0, 10) ?? "none"} ${after?.state ?? ""}`,
      );
      ctx.expect(
        "Same outcome",
        after?.winCoins === win,
        `${String(win)} → ${String(after?.winCoins)}`,
      );
    },
  },
  {
    id: "session-restore",
    title: "Session restore",
    fault: "The page is reloaded while idle.",
    expected:
      "The client presents its resume token and continues the same session with the same balance; nothing is recovered.",
    async run(ctx) {
      const t = ctx.target;
      const sessionId = t.snapshot.session?.id;
      const balance = t.snapshot.balance;
      await t.restart();
      await ctx.waitFor((s) => s.state === "IDLE", "the restarted game", 30_000);
      ctx.expect(
        "Same session",
        t.snapshot.session?.id === sessionId,
        `${sessionId?.slice(0, 10) ?? ""} → ${t.snapshot.session?.id.slice(0, 10) ?? ""}`,
      );
      ctx.expect("Same balance", t.snapshot.balance === balance);
      ctx.expect("No round to recover", !states(ctx.trace).includes("RECOVERING"));
    },
  },
  {
    id: "invalid-config",
    title: "Invalid configuration",
    fault:
      "A configuration with a reel strip of 2 stops and a payline outside the grid is submitted to the service.",
    expected:
      "The service rejects it with CONFIG_INVALID before storing anything; the version list and the active configuration are unchanged.",
    async run(ctx) {
      const t = ctx.target;
      const before = await t.service.configList();
      const active = await t.service.configGet(before.activeHash);
      const broken = structuredClone(active.config) as unknown as {
        reelSets: { base: string[][] };
        paylines: { rows: number[] }[];
      };
      broken.reelSets.base[0] = (broken.reelSets.base[0] ?? []).slice(0, 2);
      const line = broken.paylines[0];
      if (line !== undefined) line.rows = [0, 9, 0, 0, 0];
      let code = "accepted";
      try {
        await t.service.configSave(broken);
      } catch (error) {
        code = error instanceof ServiceError ? error.code : String(error);
      }
      ctx.step(`config.save → ${code}`);
      const after = await t.service.configList();
      ctx.expect("Rejected with CONFIG_INVALID", code === "CONFIG_INVALID", code);
      ctx.expect("No version stored", after.versions.length === before.versions.length);
      ctx.expect("Active configuration unchanged", after.activeHash === before.activeHash);
    },
  },
];

export interface RunOptions {
  /** Called after every step or expectation. */
  readonly onProgress?: (steps: readonly string[]) => void;
  readonly now?: () => number;
}

/** Runs one scenario on an idle game and checks consistency afterwards. */
export async function runScenario(
  target: InspectorTarget,
  scenario: Scenario,
  options: RunOptions = {},
): Promise<ScenarioResult> {
  const now = options.now ?? (() => Date.now());
  const started = now();
  const steps: string[] = [];
  const expectations: Expectation[] = [];
  const trace: TraceEntry[] = [];
  const step = (text: string) => {
    steps.push(text);
    options.onProgress?.(steps);
  };
  let live = false;
  const unsubscribe = target.onTrace((e) => {
    if (live) trace.push(e);
  });
  live = true;

  const waitFor = (
    predicate: (s: ControllerSnapshot) => boolean,
    what: string,
    timeoutMs = 30_000,
  ) =>
    new Promise<void>((resolve, reject) => {
      if (predicate(target.snapshot)) {
        resolve();
        return;
      }
      const off = target.onState((s) => {
        if (!predicate(s)) return;
        clearTimeout(timer);
        off();
        resolve();
      });
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for ${what}`));
      }, timeoutMs);
    });

  const waitForTrace = async (
    predicate: (e: TraceEntry) => boolean,
    what: string,
    timeoutMs = 10_000,
  ) => {
    const deadline = now() + timeoutMs;
    while (!trace.some(predicate)) {
      if (now() > deadline) throw new Error(`Timed out waiting for ${what}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  const ctx: ScenarioContext = {
    target,
    step,
    trace,
    expect: (label, ok, detail = "") => {
      expectations.push({ label, ok, detail });
      step(`${ok ? "✓" : "✗"} ${label}${detail === "" ? "" : `: ${detail}`}`);
    },
    spinRound: async () => {
      step("Spin");
      await target.spin();
      await waitFor(
        (s) => s.state === "IDLE" || s.state === "ERROR",
        "the round to finish",
        60_000,
      );
      return target.snapshot.round;
    },
    waitFor,
    waitForTrace,
    arm: async (kind, times = 1, delayMs) => {
      await target.service.injectFault({
        kind,
        times,
        ...(delayMs === undefined ? {} : { delayMs }),
      });
      step(
        `Armed ${kind} ×${String(times)}${delayMs === undefined ? "" : ` (${String(delayMs)} ms)`}`,
      );
    },
  };

  let error: string | null = null;
  let consistency: ConsistencyReport | null = null;
  try {
    const s = target.snapshot;
    if (s.state !== "IDLE") throw new Error(`The game must be idle (it is ${s.state})`);
    if (s.autoplay?.active === true) throw new Error("Stop autoplay first");
    const stake =
      s.coinValue === null || s.config === null
        ? null
        : BigInt(s.coinValue) * BigInt(s.config.config.paylines.length);
    if (stake !== null && s.balance !== null && s.balance < stake)
      throw new Error("Balance below the stake: refill first");
    await target.service.clearFaults();
    step(`Fault: ${scenario.fault}`);
    await scenario.run(ctx);
    consistency = await checkTarget(target);
    step(`${consistency.ok ? "✓" : "✗"} Wallet and rounds consistent`);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    step(`✗ ${error}`);
  } finally {
    live = false;
    unsubscribe();
    try {
      await target.service.clearFaults();
    } catch {
      // The game may be restarting; faults are not persisted across workers.
    }
  }
  return {
    id: scenario.id,
    ok: error === null && expectations.every((x) => x.ok) && consistency?.ok === true,
    steps,
    expectations,
    consistency,
    error,
    durationMs: now() - started,
  };
}

/** Consistency of the target's session, including the client's view. */
export async function checkTarget(target: InspectorTarget): Promise<ConsistencyReport> {
  const s = target.snapshot;
  const sessionId = s.session?.id;
  if (sessionId === undefined) throw new Error("No session");
  const [{ entries, balance }, { rounds }] = await Promise.all([
    target.service.ledger(sessionId, 500),
    target.service.history(sessionId, 200),
  ]);
  return checkConsistency({
    ledger: entries,
    balance,
    rounds,
    client: { state: target.snapshot.state, balance: target.snapshot.balance },
  });
}
