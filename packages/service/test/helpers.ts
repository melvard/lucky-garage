import { CANONICAL_CONFIG, assertValidConfig } from "@lucky-garage/domain";
import type {
  GameConfig,
  LedgerEntry,
  RequestType,
  ResponseBody,
  ServiceErrorData,
  ServiceEvent,
  ServiceRequest,
} from "@lucky-garage/domain";
import {
  Xoshiro128StarStar,
  compileModel,
  drawStops,
  evaluateSpin,
  playRound,
} from "@lucky-garage/math";
import type { RngState } from "@lucky-garage/math";
import { expect } from "vitest";
import {
  FaultController,
  GameService,
  ManualClock,
  MemoryStore,
  sequentialIds,
} from "../src/index.js";
import type { Entropy, ServiceStore } from "../src/index.js";
import { FaultyStore } from "../src/store/faulty.js";

export const model = compileModel(assertValidConfig(CANONICAL_CONFIG));

const stateFor = (i: number): RngState => Xoshiro128StarStar.fromSeed(i).getState();

/** Finds generator states whose base spin has the wanted property. Deterministic. */
export function findSeed(predicate: (win: number, awarded: number) => boolean, skip = 0): RngState {
  let found = 0;
  for (let i = 1; i < 1_000_000; i += 1) {
    const rng = new Xoshiro128StarStar(stateFor(i));
    const spin = evaluateSpin(model, "base", drawStops(model, "base", rng));
    if (predicate(spin.totalWin, spin.scatter.freeSpinsAwarded)) {
      if (found === skip) return stateFor(i);
      found += 1;
    }
  }
  throw new Error("No seed found");
}

export const LOSING_SEED = findSeed((win, awarded) => win === 0 && awarded === 0);
export const WINNING_SEED = findSeed((win, awarded) => win > 0 && awarded === 0);
export const FEATURE_SEED = findSeed((_win, awarded) => awarded > 0);

/** Expected total win in coins of a round started from `seed` (math reference). */
export const expectedRoundWin = (seed: RngState): number =>
  playRound(model, new Xoshiro128StarStar(seed)).totalWin;

/** Entropy that returns the given states in order, then repeats the last. */
export function scriptedEntropy(...states: RngState[]): Entropy {
  let i = 0;
  return {
    words: () => {
      const state = states[Math.min(i, states.length - 1)];
      i += 1;
      if (state === undefined) throw new Error("No entropy scripted");
      return [...state] as [number, number, number, number];
    },
  };
}

export interface Harness {
  readonly service: GameService;
  readonly store: ServiceStore;
  readonly faults: FaultController;
  readonly clock: ManualClock;
  readonly events: ServiceEvent[];
  call<T extends RequestType>(
    request: Extract<ServiceRequest, { type: T }>,
  ): Promise<ResponseBody<T>>;
  callError(request: ServiceRequest): Promise<ServiceErrorData>;
  raw(request: ServiceRequest): ReturnType<GameService["handle"]>;
}

export async function harness(
  options: {
    store?: ServiceStore;
    entropy?: Entropy;
    allowFaults?: boolean;
    grantCredits?: number;
    config?: GameConfig;
  } = {},
): Promise<Harness> {
  const clock = new ManualClock();
  const events: ServiceEvent[] = [];
  const faults = new FaultController(options.allowFaults ?? true, (kind) => {
    events.push({ type: "fault.triggered", kind, at: clock.now() });
  });
  const store = new FaultyStore(
    options.store ?? new MemoryStore(),
    () => faults.consume("storage-failure") !== null,
  );
  const service = new GameService({
    store,
    bundledConfig: options.config ?? CANONICAL_CONFIG,
    clock,
    ids: sequentialIds(),
    entropy: options.entropy ?? scriptedEntropy(LOSING_SEED),
    faults,
    ...(options.grantCredits === undefined ? {} : { grantCredits: options.grantCredits }),
  });
  service.onEvent((e) => events.push(e));
  await service.init();
  const raw = (request: ServiceRequest) => {
    clock.advance(1);
    return service.handle(request);
  };
  return {
    service,
    store,
    faults,
    clock,
    events,
    raw,
    async call(request) {
      const { outcome } = await raw(request);
      if (!outcome.ok) {
        throw new Error(`${request.type} failed: ${outcome.error.code} ${outcome.error.message}`);
      }
      return outcome.body as never;
    },
    async callError(request) {
      const { outcome } = await raw(request);
      if (outcome.ok) throw new Error(`${request.type} unexpectedly succeeded`);
      return outcome.error;
    },
  };
}

/** Ledger invariants: contiguous sequence, running balance, final balance. */
export function expectLedgerBalanced(entries: readonly LedgerEntry[], balance: bigint): void {
  let running = 0n;
  entries.forEach((entry, i) => {
    expect(entry.seq).toBe(i + 1);
    running += entry.amount;
    expect(entry.balanceAfter).toBe(running);
    expect(entry.balanceAfter >= 0n).toBe(true);
  });
  expect(running).toBe(balance);
}
