import { OPEN_ROUND_STATES } from "@lucky-garage/domain";
import type { LedgerEntry, Minor, RoundView } from "@lucky-garage/domain";
import type { PresentationState } from "@lucky-garage/client";

/**
 * Consistency of wallet and rounds, checked from the service's records (and
 * the client's view when given). Used after every fault scenario and on
 * demand in the inspector.
 *
 * The ledger is append-only and every entry records the balance after it, so
 * the chain can be verified on any window of consecutive entries. Each round
 * must have exactly the ledger effects its final state implies
 * (docs/STATE_MACHINES.md §1):
 *
 *   REJECTED                → nothing
 *   FEATURE_ACTIVE          → one debit of the stake
 *   SETTLED, CLOSED         → one debit of the stake, one credit of the win if > 0
 *   VOIDED                  → one debit and one refund of the stake
 */

export interface ConsistencyInput {
  /** Consecutive ledger entries of the session, ascending (`ledger.list`). */
  readonly ledger: readonly LedgerEntry[];
  /** Session balance reported by the service. */
  readonly balance: Minor;
  /** Recent rounds of the session (`history.list`), any order. */
  readonly rounds: readonly RoundView[];
  /** The client's view, when the check should include it. */
  readonly client?: { readonly state: PresentationState; readonly balance: Minor | null };
}

export interface ConsistencyCheck {
  readonly id: string;
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface ConsistencyReport {
  readonly ok: boolean;
  readonly checks: readonly ConsistencyCheck[];
}

const check = (
  id: string,
  label: string,
  problems: readonly string[],
  okDetail: string,
): ConsistencyCheck => ({
  id,
  label,
  ok: problems.length === 0,
  detail:
    problems.length === 0
      ? okDetail
      : problems.slice(0, 5).join("; ") +
        (problems.length > 5 ? ` (+${String(problems.length - 5)} more)` : ""),
});

const SIGN: Record<LedgerEntry["kind"], 1 | -1> = { grant: 1, credit: 1, refund: 1, debit: -1 };

export function checkConsistency(input: ConsistencyInput): ConsistencyReport {
  const { ledger, balance, rounds } = input;
  const checks: ConsistencyCheck[] = [];

  // 1. Ledger chain.
  const chain: string[] = [];
  ledger.forEach((e, i) => {
    if (e.amount === 0n || Math.sign(Number(e.amount)) !== SIGN[e.kind])
      chain.push(`#${String(e.seq)} ${e.kind} has amount ${String(e.amount)}`);
    const prev = ledger[i - 1];
    if (prev === undefined) {
      if (e.seq === 1 && e.balanceAfter !== e.amount)
        chain.push(`#1 balance ${String(e.balanceAfter)} ≠ amount ${String(e.amount)}`);
      return;
    }
    if (e.seq !== prev.seq + 1)
      chain.push(`gap between #${String(prev.seq)} and #${String(e.seq)}`);
    if (e.balanceAfter !== prev.balanceAfter + e.amount)
      chain.push(
        `#${String(e.seq)}: ${String(prev.balanceAfter)} + ${String(e.amount)} ≠ ${String(e.balanceAfter)}`,
      );
  });
  checks.push(
    check(
      "ledger-chain",
      "Ledger chain",
      chain,
      `${String(ledger.length)} consecutive entries add up`,
    ),
  );

  // 2. Balance equals the last entry.
  const last = ledger.at(-1);
  checks.push(
    check(
      "ledger-balance",
      "Balance matches ledger",
      last === undefined || last.balanceAfter === balance
        ? []
        : [`ledger ends at ${String(last.balanceAfter)}, session balance ${String(balance)}`],
      `balance ${String(balance)}`,
    ),
  );

  // 3. Each round has exactly the ledger effects of its state.
  const first = ledger[0];
  const windowStart = first === undefined || first.seq === 1 ? -Infinity : first.at;
  const byRound = new Map<string, LedgerEntry[]>();
  for (const e of ledger) {
    if (e.roundId === null) continue;
    const list = byRound.get(e.roundId) ?? [];
    list.push(e);
    byRound.set(e.roundId, list);
  }
  const effects: string[] = [];
  let checked = 0;
  for (const r of rounds) {
    if (r.createdAt < windowStart) continue; // older than the ledger window
    checked += 1;
    const entries = byRound.get(r.id) ?? [];
    const sum = (kind: LedgerEntry["kind"]) => entries.filter((e) => e.kind === kind);
    const debits = sum("debit");
    const credits = sum("credit");
    const refunds = sum("refund");
    const short = r.id.slice(0, 10);
    const expectDebit = () => {
      if (debits.length !== 1)
        effects.push(`${short} (${r.state}): ${String(debits.length)} debits`);
      else if (debits[0]?.amount !== -(r.stake as bigint))
        effects.push(`${short}: debit ${String(debits[0]?.amount)} ≠ −stake`);
    };
    switch (r.state) {
      case "REJECTED":
        if (entries.length > 0)
          effects.push(`${short} (REJECTED) has ${String(entries.length)} ledger entries`);
        break;
      case "FEATURE_ACTIVE":
      case "DEBIT_RECORDED":
      case "OUTCOME_RECORDED":
        expectDebit();
        if (credits.length + refunds.length > 0)
          effects.push(`${short} (${r.state}) was paid before settlement`);
        break;
      case "SETTLED":
      case "CLOSED": {
        expectDebit();
        const paid = credits.reduce((t, e) => t + e.amount, 0n);
        if (credits.length > 1) effects.push(`${short}: ${String(credits.length)} credits`);
        if (paid !== r.win)
          effects.push(`${short}: credited ${String(paid)} ≠ win ${String(r.win)}`);
        if (refunds.length > 0) effects.push(`${short}: refunded although settled`);
        break;
      }
      case "VOIDED":
        expectDebit();
        if (refunds.length !== 1 || refunds[0]?.amount !== r.stake)
          effects.push(`${short} (VOIDED): refund missing or wrong`);
        if (credits.length > 0) effects.push(`${short} (VOIDED) was credited`);
        break;
      case "CREATED":
      case "VALIDATED":
        if (entries.length > 0) effects.push(`${short} (${r.state}) has ledger entries`);
        break;
    }
  }
  const known = new Set(rounds.map((r) => r.id));
  const oldest = Math.min(...rounds.map((r) => r.createdAt));
  for (const [roundId, entries] of byRound) {
    // Entries of rounds older than the history window are not judged.
    if (!known.has(roundId) && (entries[0]?.at ?? 0) >= oldest)
      effects.push(`ledger entries for unknown round ${roundId.slice(0, 10)}`);
  }
  checks.push(
    check("round-ledger", "Rounds match ledger", effects, `${String(checked)} rounds checked`),
  );

  // 4. At most one open round.
  const open = rounds.filter((r) => OPEN_ROUND_STATES.has(r.state));
  checks.push(
    check(
      "single-open-round",
      "At most one open round",
      open.length > 1 ? [`${String(open.length)} open rounds`] : [],
      open.length === 1 ? `1 open round (${open[0]?.state ?? ""})` : "no open round",
    ),
  );

  // 5. The client agrees with the service when it is idle.
  const client = input.client;
  if (client !== undefined) {
    const problems: string[] = [];
    if (client.state !== "IDLE") problems.push(`client is ${client.state}, not IDLE`);
    else {
      if (client.balance !== balance)
        problems.push(`client shows ${String(client.balance)}, service ${String(balance)}`);
      if (open.length > 0)
        problems.push(
          `client is idle but round ${open[0]?.id.slice(0, 10) ?? ""} is ${open[0]?.state ?? ""}`,
        );
    }
    checks.push(
      check(
        "client-agrees",
        "Client agrees with service",
        problems,
        "client idle, same balance, no open round",
      ),
    );
  }

  return { ok: checks.every((c) => c.ok), checks };
}
