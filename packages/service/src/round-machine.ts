import type { RoundEvent, RoundState, RoundTransition } from "@lucky-garage/domain";

/**
 * Service round state machine as a typed transition table.
 *
 *   CREATED ─validate─► VALIDATED ─debit─► DEBIT_RECORDED ─outcome─► OUTCOME_RECORDED
 *      │                    │                    │                     │      │
 *      └──reject──► REJECTED ◄──reject──┘        │                 settle  enterFeature
 *                                                │                     │      ▼
 *                                                │                     │  FEATURE_ACTIVE ⟲ freeSpin
 *                                                │                     ▼      │ settle
 *                                                │                  SETTLED ◄─┘
 *                                                │                     │ close
 *          DEBIT_RECORDED | OUTCOME_RECORDED | FEATURE_ACTIVE ─void─► VOIDED     CLOSED
 *
 * Terminal states: CLOSED, REJECTED, VOIDED. Anything not in the table throws.
 */
export const ROUND_TRANSITIONS: Readonly<
  Record<RoundState, Partial<Readonly<Record<RoundEvent, RoundState>>>>
> = {
  CREATED: { validate: "VALIDATED", reject: "REJECTED" },
  VALIDATED: { debit: "DEBIT_RECORDED", reject: "REJECTED" },
  DEBIT_RECORDED: { outcome: "OUTCOME_RECORDED", void: "VOIDED" },
  OUTCOME_RECORDED: { settle: "SETTLED", enterFeature: "FEATURE_ACTIVE", void: "VOIDED" },
  FEATURE_ACTIVE: { freeSpin: "FEATURE_ACTIVE", settle: "SETTLED", void: "VOIDED" },
  SETTLED: { close: "CLOSED" },
  CLOSED: {},
  REJECTED: {},
  VOIDED: {},
};

export class InvalidRoundTransition extends Error {
  override readonly name = "InvalidRoundTransition";
  constructor(
    readonly from: RoundState,
    readonly event: RoundEvent,
  ) {
    super(`Round event "${event}" is not allowed in state ${from}`);
  }
}

export function nextRoundState(from: RoundState, event: RoundEvent): RoundState {
  const to = ROUND_TRANSITIONS[from][event];
  if (to === undefined) throw new InvalidRoundTransition(from, event);
  return to;
}

export function canTransition(from: RoundState, event: RoundEvent): boolean {
  return ROUND_TRANSITIONS[from][event] !== undefined;
}

/** Applies an event to a record with `state` and `history`, returning a new record. */
export function applyRoundEvent<
  R extends { readonly state: RoundState; readonly history: readonly RoundTransition[] },
>(record: R, event: RoundEvent, at: number): { record: R; transition: RoundTransition } {
  const to = nextRoundState(record.state, event);
  const transition: RoundTransition = { from: record.state, to, event, at };
  return {
    record: { ...record, state: to, history: [...record.history, transition] },
    transition,
  };
}
