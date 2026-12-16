import {
  ServiceError,
  ZERO,
  addMinor,
  assertValidConfig,
  minor,
  scaleMinor,
  subMinor,
  validateConfig,
} from "@lucky-garage/domain";
import type {
  ConfigSnapshot,
  ConfigVersionSummary,
  GameConfig,
  LedgerKind,
  Minor,
  RequestOf,
  RequestType,
  ResponseBody,
  RoundEvent,
  RoundView,
  ServiceErrorCode,
  ServiceEvent,
  ServiceRequest,
  SpinRecord,
} from "@lucky-garage/domain";
import {
  Xoshiro128StarStar,
  applyFreeSpin,
  compileModel,
  drawStops,
  evaluateSpin,
  startFreeSpins,
} from "@lucky-garage/math";
import type {
  FreeSpinsState,
  Model,
  RetriggerOutcome,
  RngState,
  SpinResult,
} from "@lucky-garage/math";
import { cryptoEntropy, randomIds, systemClock } from "./deps.js";
import type { Clock, Entropy, IdGenerator } from "./deps.js";
import { FaultController } from "./faults.js";
import { canonicalJson, configHash } from "./hash.js";
import { META_ACTIVE_CONFIG, toRoundView, toSessionView } from "./records.js";
import type { ConfigRecord, RoundRecord, SessionRecord, StoredOutcome } from "./records.js";
import { applyRoundEvent } from "./round-machine.js";
import { StorageError } from "./store/types.js";
import type { ServiceStore, StoreTx } from "./store/types.js";

/**
 * The local game service: the only component that decides and settles
 * outcomes (docs/LOCAL_SERVICE_PROTOCOL.md).
 *
 * Every mutating request runs in one store transaction that covers the
 * idempotency record, the session, the round and the ledger. Business
 * failures (insufficient funds, wrong state, …) are returned as values and
 * committed together with any audit records they produce (a REJECTED round);
 * thrown errors abort the transaction, so a failure part-way never leaves a
 * debit without its round or a round without its debit.
 */

export interface GameServiceOptions {
  readonly store: ServiceStore;
  /** The bundled default configuration (seeded as the first active version). */
  readonly bundledConfig: GameConfig;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly entropy?: Entropy;
  /** Shared with the host and the store decorator. Defaults to disabled. */
  readonly faults?: FaultController;
  /** Credits granted to a new session and on refill. */
  readonly grantCredits?: number;
  /** Studio versions kept besides the bundled and the active one. */
  readonly keepVersions?: number;
}

export interface HandleResult {
  readonly outcome: StoredOutcome;
  /** True if the outcome was replayed from the idempotency store. */
  readonly replayed: boolean;
}

type Body<T extends RequestType> = ResponseBody<T>;
type Outcome<T extends RequestType> =
  | { readonly ok: true; readonly body: Body<T> }
  | {
      readonly ok: false;
      readonly error: { code: ServiceErrorCode; message: string; retryable: boolean };
    };

type Failure = Extract<Outcome<never>, { ok: false }>;
const fail = (code: ServiceErrorCode, message: string): Failure => ({
  ok: false,
  error: new ServiceError(code, message).toData(),
});
const success = <T extends RequestType>(body: Body<T>): Outcome<T> => ({ ok: true, body });

/** Per-request context: events are only published after the transaction commits. */
interface Ctx {
  readonly tx: StoreTx;
  readonly now: number;
  readonly events: ServiceEvent[];
  replayed: boolean;
}

export class GameService {
  private readonly store: ServiceStore;
  private readonly bundledConfig: GameConfig;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly entropy: Entropy;
  readonly faults: FaultController;
  private readonly grantCredits: number;
  private readonly keepVersions: number;
  private readonly models = new Map<string, Model>();
  private readonly listeners = new Set<(event: ServiceEvent) => void>();
  private initialised: Promise<void> | null = null;
  /** Armed by `debug.forceScatter`; consumed by the next round that is debited. */
  private scatterArmed = false;

  constructor(options: GameServiceOptions) {
    this.store = options.store;
    this.bundledConfig = options.bundledConfig;
    this.clock = options.clock ?? systemClock;
    this.ids = options.ids ?? randomIds;
    this.entropy = options.entropy ?? cryptoEntropy;
    this.faults = options.faults ?? new FaultController(false);
    this.grantCredits = options.grantCredits ?? 1000;
    this.keepVersions = options.keepVersions ?? 20;
  }

  /** Subscribes to committed service events. Returns an unsubscribe function. */
  onEvent(listener: (event: ServiceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Seeds the bundled configuration and selects an active version. Idempotent. */
  init(): Promise<void> {
    this.initialised ??= this.seed();
    return this.initialised;
  }

  private async seed(): Promise<void> {
    const config = assertValidConfig(this.bundledConfig);
    const hash = await configHash(config);
    const warnings = validateConfig(config).issues;
    await this.store.transact("readwrite", async (tx) => {
      if ((await tx.getConfig(hash)) === undefined) {
        await tx.putConfig({
          hash,
          config,
          summary: {
            hash,
            id: config.id,
            version: config.version,
            title: config.title,
            savedAt: this.clock.now(),
            source: "bundled",
            warnings,
          },
        });
      }
      const active = await tx.getMeta(META_ACTIVE_CONFIG);
      if (active === undefined || (await tx.getConfig(active.value)) === undefined) {
        await tx.putMeta({ key: META_ACTIVE_CONFIG, value: hash });
      }
    });
  }

  /** Handles one validated request. Never throws; failures are outcomes. */
  async handle(request: ServiceRequest): Promise<HandleResult> {
    try {
      await this.init();
      // Work that cannot run inside a storage transaction (hashing) happens first.
      const prepared = request.type === "config.save" ? await this.prepareSave(request) : null;
      if (prepared !== null && !prepared.ok) return { outcome: prepared, replayed: false };

      const mode = READ_ONLY.has(request.type) ? "readonly" : "readwrite";
      const events: ServiceEvent[] = [];
      const result = await this.store.transact(mode, async (tx) => {
        const ctx: Ctx = { tx, now: this.clock.now(), events, replayed: false };
        const outcome = await this.dispatch(
          ctx,
          request,
          prepared?.ok === true ? prepared.body : null,
        );
        return { outcome, replayed: ctx.replayed };
      });
      if (!result.replayed) for (const event of events) this.publish(event);
      return result;
    } catch (error) {
      return { outcome: { ok: false, error: toErrorData(error) }, replayed: false };
    }
  }

  /** Publishes an event that is not tied to a transaction (e.g. a fault trigger). */
  emit(event: ServiceEvent): void {
    this.publish(event);
  }

  private publish(event: ServiceEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // A failing observer must not affect the service.
      }
    }
  }

  private dispatch(
    ctx: Ctx,
    request: ServiceRequest,
    prepared: PreparedConfig | null,
  ): Promise<StoredOutcome> {
    switch (request.type) {
      case "session.open":
        return this.openSession(ctx, request);
      case "round.play":
        return this.idempotent(ctx, request, request.sessionId, request.idempotencyKey, (s) =>
          this.play(ctx, request, s),
        );
      case "round.freeSpin":
        return this.idempotent(ctx, request, request.sessionId, request.idempotencyKey, (s) =>
          this.freeSpin(ctx, request, s),
        );
      case "round.complete":
        return this.complete(ctx, request);
      case "wallet.refill":
        return this.idempotent(ctx, request, request.sessionId, request.idempotencyKey, (s) =>
          this.refill(ctx, s),
        );
      case "history.list":
        return this.history(ctx, request);
      case "ledger.list":
        return this.ledger(ctx, request);
      case "config.list":
        return this.configList(ctx);
      case "config.get":
        return this.configGet(ctx, request);
      case "config.save":
        if (prepared === null) throw new Error("config.save without prepared config");
        return this.configSave(ctx, prepared);
      case "config.activate":
        return this.configActivate(ctx, request);
      case "debug.fault":
        return Promise.resolve(this.debugFault(request));
      case "debug.clearFaults":
        this.faults.clear();
        return Promise.resolve(success<"debug.clearFaults">(this.faults.status()));
      case "debug.voidRound":
        return this.voidRound(ctx, request);
      case "debug.forceScatter":
        if (!this.faults.enabled) {
          return Promise.resolve(fail("DEBUG_DISABLED", "Testing aids are disabled"));
        }
        this.scatterArmed = true;
        return Promise.resolve(success<"debug.forceScatter">({ armed: true }));
    }
  }

  // ── Idempotency ──────────────────────────────────────────────────────────

  private async idempotent(
    ctx: Ctx,
    request: ServiceRequest,
    sessionId: string,
    key: string,
    run: (session: SessionRecord) => Promise<StoredOutcome>,
  ): Promise<StoredOutcome> {
    const storeKey = `${sessionId}:${key}`;
    const fingerprint = canonicalJson(request);
    const existing = await ctx.tx.getIdempotency(storeKey);
    if (existing !== undefined) {
      if (existing.fingerprint !== fingerprint) {
        return fail(
          "IDEMPOTENCY_CONFLICT",
          `Idempotency key "${key}" was already used for a different request`,
        );
      }
      ctx.replayed = true;
      return existing.outcome;
    }
    const session = await this.requireSession(ctx.tx, sessionId);
    const outcome = await run(session);
    await ctx.tx.putIdempotency({
      key: storeKey,
      sessionId,
      requestType: request.type,
      fingerprint,
      outcome,
      at: ctx.now,
    });
    return outcome;
  }

  private async requireSession(tx: StoreTx, id: string): Promise<SessionRecord> {
    const session = await tx.getSession(id);
    // Thrown, not returned: nothing is stored for an unknown session.
    if (session === undefined) throw new ServiceError("SESSION_NOT_FOUND", `Unknown session ${id}`);
    return session;
  }

  // ── Sessions and wallet ──────────────────────────────────────────────────

  private async openSession(
    ctx: Ctx,
    request: RequestOf<"session.open">,
  ): Promise<Outcome<"session.open">> {
    const { tx } = ctx;
    let session =
      request.resumeToken === undefined
        ? undefined
        : await tx.getSessionByToken(request.resumeToken);
    const resumed = session !== undefined;
    const active = await this.activeConfig(tx);
    if (session === undefined) {
      const created: SessionRecord = {
        id: this.ids.next("session"),
        resumeToken: this.ids.next("resume"),
        balance: ZERO,
        openRoundId: null,
        createdAt: ctx.now,
        ledgerSeq: 0,
      };
      session = await this.post(ctx, created, "grant", this.grantAmount(active.config), null);
    }
    const openRound = session.openRoundId === null ? null : await tx.getRound(session.openRoundId);
    return success<"session.open">({
      session: toSessionView(session),
      config: snapshot(active),
      openRound: openRound === undefined || openRound === null ? null : toRoundView(openRound),
      resumed,
    });
  }

  /** Appends a ledger entry, updates and stores the session. Returns the new session. */
  private async post(
    ctx: Ctx,
    session: SessionRecord,
    kind: LedgerKind,
    amount: Minor,
    roundId: string | null,
  ): Promise<SessionRecord> {
    const balance = addMinor(session.balance, amount);
    if (balance < 0n) throw new Error("Ledger invariant violated: negative balance");
    const seq = session.ledgerSeq + 1;
    const entry = {
      id: `${session.id}:${seq}`,
      sessionId: session.id,
      seq,
      kind,
      amount,
      balanceAfter: balance,
      roundId,
      at: ctx.now,
    };
    await ctx.tx.addLedger(entry);
    const next: SessionRecord = { ...session, balance, ledgerSeq: seq };
    await ctx.tx.putSession(next);
    ctx.events.push({ type: "ledger.entry", entry });
    return next;
  }

  private grantAmount(config: GameConfig): Minor {
    return scaleMinor(minor(this.grantCredits), 10n ** BigInt(config.stake.creditDecimals));
  }

  private async refill(ctx: Ctx, session: SessionRecord): Promise<Outcome<"wallet.refill">> {
    if (session.openRoundId !== null) {
      return fail("ROUND_IN_PROGRESS", "Finish the open round before refilling");
    }
    const active = await this.activeConfig(ctx.tx);
    const model = this.model(active);
    const minimumBet = scaleMinor(
      minor(Math.min(...active.config.stake.coinValues)),
      model.lineCount,
    );
    if (session.balance >= minimumBet) {
      return fail(
        "REFILL_NOT_ALLOWED",
        "Refill is available only when the balance cannot cover the minimum bet",
      );
    }
    const amount = this.grantAmount(active.config);
    const updated = await this.post(ctx, session, "grant", amount, null);
    const entries = await ctx.tx.listLedger(session.id, 1);
    const entry = entries[0];
    if (entry === undefined) throw new Error("Ledger entry missing after refill");
    return success<"wallet.refill">({ balance: updated.balance, entry });
  }

  // ── Rounds ───────────────────────────────────────────────────────────────

  private async play(
    ctx: Ctx,
    request: RequestOf<"round.play">,
    initialSession: SessionRecord,
  ): Promise<Outcome<"round.play">> {
    let session = initialSession;
    if (session.openRoundId !== null) {
      return fail("ROUND_IN_PROGRESS", `Round ${session.openRoundId} is still open`);
    }
    const active = await this.activeConfig(ctx.tx);
    const model = this.model(active);
    const coinValue = minor(request.coinValue);
    const forced = this.scatterArmed ? this.triggeringSeed(model) : null;
    const seed = forced ?? this.entropy.words();
    let round: RoundRecord = {
      id: this.ids.next("round"),
      sessionId: session.id,
      configHash: active.hash,
      configVersion: active.config.version,
      state: "CREATED",
      history: [],
      coinValue,
      stake: scaleMinor(coinValue, model.lineCount),
      stakeCoins: model.lineCount,
      spins: [],
      feature: null,
      winCoins: 0,
      win: ZERO,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      rng: { seed, state: seed, draws: 0 },
      ...(forced === null ? {} : { forced: "scatter" as const }),
    };
    const step = (event: RoundEvent): void => {
      round = this.transition(ctx, round, event);
    };
    const reject = async (
      code: ServiceErrorCode,
      message: string,
    ): Promise<Outcome<"round.play">> => {
      step("reject");
      round = { ...round, reason: { code, message } };
      await ctx.tx.putRound(round);
      return fail(code, message);
    };

    if (!active.config.stake.coinValues.includes(request.coinValue)) {
      return reject("INVALID_STAKE", `Coin value ${request.coinValue} is not available`);
    }
    step("validate");
    if (session.balance < round.stake) {
      return reject("INSUFFICIENT_FUNDS", "The balance does not cover this bet");
    }
    if (this.faults.consume("wallet-unavailable") !== null) {
      return reject("WALLET_UNAVAILABLE", "The wallet did not authorise the debit");
    }

    session = await this.post(ctx, session, "debit", subMinor(ZERO, round.stake), round.id);
    step("debit");
    // A rejected round leaves a forced scatter armed for the next attempt.
    this.scatterArmed = false;

    const rng = new Xoshiro128StarStar(seed);
    const spin = evaluateSpin(model, "base", drawStops(model, "base", rng));
    round = {
      ...round,
      spins: [spinRecord(0, spin, coinValue, "none", 0)],
      winCoins: spin.totalWin,
      win: scaleMinor(coinValue, spin.totalWin),
      rng: { seed, state: rng.getState(), draws: rng.draws },
    };
    step("outcome");

    if (spin.scatter.freeSpinsAwarded > 0) {
      const feature = startFreeSpins(spin.scatter.freeSpinsAwarded);
      round = { ...round, feature: featureView(feature) };
      step("enterFeature");
    } else {
      session = await this.settle(ctx, round, session);
      round = this.transition(ctx, round, "settle");
    }
    session = { ...session, openRoundId: round.id };
    await ctx.tx.putSession(session);
    await ctx.tx.putRound(round);
    return success<"round.play">({ round: toRoundView(round), balance: session.balance });
  }

  private async freeSpin(
    ctx: Ctx,
    request: RequestOf<"round.freeSpin">,
    initialSession: SessionRecord,
  ): Promise<Outcome<"round.freeSpin">> {
    let session = initialSession;
    const found = await this.findRound(ctx.tx, session.id, request.roundId);
    if (!found.ok) return found;
    let round = found.round;
    if (round.state !== "FEATURE_ACTIVE" || round.feature === null) {
      return fail("ROUND_STATE", `Round ${round.id} has no free spins to play (${round.state})`);
    }
    const model = this.model(await this.configByHash(ctx.tx, round.configHash));
    const state: FreeSpinsState = {
      phase: "active",
      awarded: round.feature.awarded,
      played: round.feature.played,
      remaining: round.feature.remaining,
      retriggers: round.feature.retriggers,
      totalWin: round.feature.winCoins,
      sticky: round.feature.sticky ?? [],
    };
    const rng = new Xoshiro128StarStar(round.rng.state);
    const spin = evaluateSpin(model, "free", drawStops(model, "free", rng), state.sticky);
    const next = applyFreeSpin(model, state, spin);
    const baseWin = round.spins[0]?.winCoins ?? 0;
    const winCoins = baseWin + next.state.totalWin;
    round = {
      ...round,
      spins: [
        ...round.spins,
        spinRecord(round.spins.length, spin, round.coinValue, next.retrigger, next.added),
      ],
      feature: featureView(next.state),
      winCoins,
      win: scaleMinor(round.coinValue, winCoins),
      rng: { seed: round.rng.seed, state: rng.getState(), draws: round.rng.draws + rng.draws },
    };
    round = this.transition(ctx, round, "freeSpin");
    if (next.state.phase === "complete") {
      session = await this.settle(ctx, round, session);
      round = this.transition(ctx, round, "settle");
    }
    await ctx.tx.putRound(round);
    return success<"round.freeSpin">({ round: toRoundView(round), balance: session.balance });
  }

  /** Credits the round win (if any). The caller applies the `settle` transition. */
  private async settle(
    ctx: Ctx,
    round: RoundRecord,
    session: SessionRecord,
  ): Promise<SessionRecord> {
    return round.win > 0n ? this.post(ctx, session, "credit", round.win, round.id) : session;
  }

  private async complete(
    ctx: Ctx,
    request: RequestOf<"round.complete">,
  ): Promise<Outcome<"round.complete">> {
    let session = await this.requireSession(ctx.tx, request.sessionId);
    const found = await this.findRound(ctx.tx, session.id, request.roundId);
    if (!found.ok) return found;
    let round = found.round;
    // Naturally idempotent: completing a closed round returns it unchanged.
    if (round.state === "CLOSED") {
      return success<"round.complete">({ round: toRoundView(round), balance: session.balance });
    }
    if (round.state !== "SETTLED") {
      return fail("ROUND_STATE", `Round ${round.id} cannot be completed in state ${round.state}`);
    }
    round = this.transition(ctx, round, "close");
    await ctx.tx.putRound(round);
    if (session.openRoundId === round.id) {
      session = { ...session, openRoundId: null };
      await ctx.tx.putSession(session);
    }
    return success<"round.complete">({ round: toRoundView(round), balance: session.balance });
  }

  private async voidRound(
    ctx: Ctx,
    request: RequestOf<"debug.voidRound">,
  ): Promise<Outcome<"debug.voidRound">> {
    if (!this.faults.enabled) return fail("DEBUG_DISABLED", "Operator actions are disabled");
    let session = await this.requireSession(ctx.tx, request.sessionId);
    const found = await this.findRound(ctx.tx, session.id, request.roundId);
    if (!found.ok) return found;
    let round = found.round;
    if (!["DEBIT_RECORDED", "OUTCOME_RECORDED", "FEATURE_ACTIVE"].includes(round.state)) {
      return fail("ROUND_STATE", `Round ${round.id} cannot be voided in state ${round.state}`);
    }
    // Wins are credited only at settlement, so a voidable round has paid nothing:
    // refunding the stake restores the balance exactly.
    session = await this.post(ctx, session, "refund", round.stake, round.id);
    round = this.transition(ctx, round, "void");
    round = { ...round, reason: { code: "VOIDED", message: "Voided by operator; stake refunded" } };
    await ctx.tx.putRound(round);
    if (session.openRoundId === round.id) {
      session = { ...session, openRoundId: null };
      await ctx.tx.putSession(session);
    }
    return success<"debug.voidRound">({ round: toRoundView(round), balance: session.balance });
  }

  private async findRound(
    tx: StoreTx,
    sessionId: string,
    roundId: string,
  ): Promise<{ ok: true; round: RoundRecord } | Failure> {
    const round = await tx.getRound(roundId);
    if (round?.sessionId !== sessionId) {
      return fail("ROUND_NOT_FOUND", `Unknown round ${roundId}`);
    }
    return { ok: true, round };
  }

  private transition(ctx: Ctx, round: RoundRecord, event: RoundEvent): RoundRecord {
    const { record, transition } = applyRoundEvent(round, event, ctx.now);
    ctx.events.push({
      type: "round.transition",
      sessionId: round.sessionId,
      roundId: round.id,
      ...transition,
    });
    return { ...record, updatedAt: ctx.now };
  }

  // ── Queries ──────────────────────────────────────────────────────────────

  private async history(
    ctx: Ctx,
    request: RequestOf<"history.list">,
  ): Promise<Outcome<"history.list">> {
    await this.requireSession(ctx.tx, request.sessionId);
    const rounds = await ctx.tx.listRounds(request.sessionId, request.limit ?? 50);
    return success<"history.list">({ rounds: rounds.map(toRoundView) });
  }

  private async ledger(
    ctx: Ctx,
    request: RequestOf<"ledger.list">,
  ): Promise<Outcome<"ledger.list">> {
    const session = await this.requireSession(ctx.tx, request.sessionId);
    const entries = await ctx.tx.listLedger(request.sessionId, request.limit ?? 100);
    return success<"ledger.list">({ entries, balance: session.balance });
  }

  // ── Configuration ────────────────────────────────────────────────────────

  private async activeConfig(tx: StoreTx): Promise<ConfigRecord> {
    const meta = await tx.getMeta(META_ACTIVE_CONFIG);
    if (meta === undefined) throw new Error("No active configuration (service not initialised)");
    return this.configByHash(tx, meta.value);
  }

  private async configByHash(tx: StoreTx, hash: string): Promise<ConfigRecord> {
    const record = await tx.getConfig(hash);
    if (record === undefined) throw new Error(`Configuration ${hash} is missing`);
    return record;
  }

  private model(record: ConfigRecord): Model {
    let model = this.models.get(record.hash);
    if (model === undefined) {
      model = compileModel(assertValidConfig(record.config));
      this.models.set(record.hash, model);
    }
    return model;
  }

  private async configList(ctx: Ctx): Promise<Outcome<"config.list">> {
    const [records, active] = await Promise.all([
      ctx.tx.listConfigs(),
      ctx.tx.getMeta(META_ACTIVE_CONFIG),
    ]);
    return success<"config.list">({
      versions: records.map((r) => r.summary),
      activeHash: active?.value ?? "",
    });
  }

  private async configGet(
    ctx: Ctx,
    request: RequestOf<"config.get">,
  ): Promise<Outcome<"config.get">> {
    const record = await ctx.tx.getConfig(request.hash);
    if (record === undefined)
      return fail("CONFIG_NOT_FOUND", `Unknown configuration ${request.hash}`);
    return success<"config.get">({ summary: record.summary, config: record.config });
  }

  private async prepareSave(
    request: RequestOf<"config.save">,
  ): Promise<{ ok: true; body: PreparedConfig } | Failure> {
    const result = validateConfig(request.config);
    if (!result.ok) {
      const errors = result.issues.filter((i) => i.severity === "error");
      const list = errors
        .slice(0, 5)
        .map((i) => `${i.code} at ${i.path.join(".") || "(root)"}`)
        .join("; ");
      const more = errors.length > 5 ? ` and ${errors.length - 5} more` : "";
      return fail("CONFIG_INVALID", `Configuration rejected: ${list}${more}`);
    }
    return {
      ok: true,
      body: { config: result.config, hash: await configHash(result.config), issues: result.issues },
    };
  }

  private async configSave(ctx: Ctx, prepared: PreparedConfig): Promise<Outcome<"config.save">> {
    const { tx } = ctx;
    const existing = await tx.getConfig(prepared.hash);
    if (existing !== undefined) {
      return success<"config.save">({ summary: existing.summary, issues: prepared.issues });
    }
    const summary: ConfigVersionSummary = {
      hash: prepared.hash,
      id: prepared.config.id,
      version: prepared.config.version,
      title: prepared.config.title,
      savedAt: ctx.now,
      source: "studio",
      warnings: prepared.issues.filter((i) => i.severity === "warning"),
    };
    await tx.putConfig({ hash: prepared.hash, summary, config: prepared.config });
    // Keep the newest studio versions; never prune the bundled or the active one.
    const active = await tx.getMeta(META_ACTIVE_CONFIG);
    const studio = (await tx.listConfigs()).filter(
      (r) => r.summary.source === "studio" && r.hash !== active?.value,
    );
    for (const old of studio.slice(this.keepVersions)) await tx.deleteConfig(old.hash);
    return success<"config.save">({ summary, issues: prepared.issues });
  }

  private async configActivate(
    ctx: Ctx,
    request: RequestOf<"config.activate">,
  ): Promise<Outcome<"config.activate">> {
    const record = await ctx.tx.getConfig(request.hash);
    if (record === undefined)
      return fail("CONFIG_NOT_FOUND", `Unknown configuration ${request.hash}`);
    const open = await ctx.tx.listSessionsWithOpenRound();
    if (open.length > 0) {
      return fail(
        "CONFIG_LOCKED",
        `A configuration cannot be activated while a round is open (${open.length} open)`,
      );
    }
    await ctx.tx.putMeta({ key: META_ACTIVE_CONFIG, value: record.hash });
    ctx.events.push({ type: "config.activated", summary: record.summary });
    return success<"config.activate">({ config: snapshot(record) });
  }

  /**
   * A seed whose base spin triggers free spins, drawn from entropy like any
   * other seed: candidate seeds are rejected until one lands enough scatters
   * (on the canonical reels about 1 in 196). The round is then an ordinary
   * spin of the configured reels and replays from its seed. Null if no seed
   * is found (a configuration whose base reels cannot trigger).
   */
  private triggeringSeed(model: Model): RngState | null {
    for (let attempt = 0; attempt < MAX_SCATTER_SEARCH; attempt += 1) {
      const seed = this.entropy.words();
      const spin = evaluateSpin(
        model,
        "base",
        drawStops(model, "base", new Xoshiro128StarStar(seed)),
      );
      if (spin.scatter.freeSpinsAwarded > 0) return seed;
    }
    return null;
  }

  private debugFault(request: RequestOf<"debug.fault">): Outcome<"debug.fault"> {
    if (!this.faults.enabled) return fail("DEBUG_DISABLED", "Fault injection is disabled");
    this.faults.arm(request.fault);
    return success<"debug.fault">(this.faults.status());
  }
}

interface PreparedConfig {
  readonly config: GameConfig;
  readonly hash: string;
  readonly issues: ResponseBody<"config.save">["issues"];
}

const READ_ONLY: ReadonlySet<RequestType> = new Set([
  "history.list",
  "ledger.list",
  "config.list",
  "config.get",
  "debug.fault",
  "debug.clearFaults",
  "debug.forceScatter",
]);

/** Seeds tried by `debug.forceScatter` before giving up. */
const MAX_SCATTER_SEARCH = 200_000;

function snapshot(record: ConfigRecord): ConfigSnapshot {
  return { summary: record.summary, config: record.config };
}

function featureView(state: FreeSpinsState): NonNullable<RoundView["feature"]> {
  return {
    awarded: state.awarded,
    played: state.played,
    remaining: state.remaining,
    retriggers: state.retriggers,
    winCoins: state.totalWin,
    ...(state.sticky.length > 0 ? { sticky: state.sticky.map(([r, w]) => [r, w] as const) } : {}),
  };
}

function spinRecord(
  index: number,
  spin: SpinResult,
  coinValue: Minor,
  retrigger: RetriggerOutcome,
  added: number,
): SpinRecord {
  return {
    index,
    mode: spin.mode,
    stops: [...spin.stops],
    window: spin.window.map((column) => [...column]),
    lineWins: spin.lineWins.map((w) => ({
      paylineId: w.paylineId,
      symbol: w.symbol,
      count: w.count,
      pay: w.pay,
      withWild: w.withWild,
      positions: w.positions.map(([reel, row]) => [reel, row] as const),
    })),
    scatter: {
      count: spin.scatter.count,
      positions: spin.scatter.positions.map(([reel, row]) => [reel, row] as const),
      pay: spin.scatter.pay,
      freeSpinsAwarded: spin.scatter.freeSpinsAwarded,
    },
    multiplier: spin.multiplier,
    winCoins: spin.totalWin,
    win: scaleMinor(coinValue, spin.totalWin),
    retrigger,
    added,
    ...(spin.sticky !== undefined && spin.sticky.length > 0
      ? { sticky: spin.sticky.map(([reel, row]) => [reel, row] as const) }
      : {}),
  };
}

function toErrorData(error: unknown): ReturnType<ServiceError["toData"]> {
  if (error instanceof ServiceError) return error.toData();
  if (error instanceof StorageError || isDomException(error)) {
    return new ServiceError(
      "STORAGE_FAILURE",
      `Storage transaction failed and was rolled back: ${errorMessage(error)}`,
    ).toData();
  }
  return new ServiceError("INTERNAL", errorMessage(error)).toData();
}

const isDomException = (error: unknown): boolean =>
  typeof DOMException !== "undefined" && error instanceof DOMException;

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
