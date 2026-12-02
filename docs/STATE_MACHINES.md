# State Machines

The platform has three explicit state machines. Each is a typed transition table: any `(state, event)` pair not in the table throws, and every applied transition is recorded with its cause and time. Tests enumerate every pair of every table.

| Machine             | Owner   | Source                                        | Tests                                               |
| ------------------- | ------- | --------------------------------------------- | --------------------------------------------------- |
| Service round       | service | `packages/service/src/round-machine.ts`       | `packages/service/test/round-machine.test.ts`       |
| Client presentation | client  | `packages/client/src/presentation-machine.ts` | `packages/client/test/presentation-machine.test.ts` |
| Free-spins feature  | math    | `packages/math/src/feature.ts`                | `packages/math/test/feature.test.ts`                |

The service round is authoritative. The presentation machine only decides what is shown and which input is accepted; it follows the round and never changes it.

## 1. Service round

```text
CREATED ─validate→ VALIDATED ─debit→ DEBIT_RECORDED ─outcome→ OUTCOME_RECORDED ─settle→ SETTLED ─close→ CLOSED
   │                   │                  │                        │
   └─reject→ REJECTED ←┘                  │                        └─enterFeature→ FEATURE_ACTIVE ⟲ freeSpin
                                          │                                             │
                                          │                                             └─settle→ SETTLED
             DEBIT_RECORDED | OUTCOME_RECORDED | FEATURE_ACTIVE ─void→ VOIDED
```

| From               | Event          | To                 | Ledger effect                          |
| ------------------ | -------------- | ------------------ | -------------------------------------- |
| `CREATED`          | `validate`     | `VALIDATED`        | —                                      |
| `CREATED`          | `reject`       | `REJECTED`         | — (invalid stake)                      |
| `VALIDATED`        | `debit`        | `DEBIT_RECORDED`   | debit of the stake                     |
| `VALIDATED`        | `reject`       | `REJECTED`         | — (insufficient funds, wallet refused) |
| `DEBIT_RECORDED`   | `outcome`      | `OUTCOME_RECORDED` | —                                      |
| `DEBIT_RECORDED`   | `void`         | `VOIDED`           | refund of the stake                    |
| `OUTCOME_RECORDED` | `settle`       | `SETTLED`          | credit of the win, if any              |
| `OUTCOME_RECORDED` | `enterFeature` | `FEATURE_ACTIVE`   | —                                      |
| `OUTCOME_RECORDED` | `void`         | `VOIDED`           | refund of the stake                    |
| `FEATURE_ACTIVE`   | `freeSpin`     | `FEATURE_ACTIVE`   | —                                      |
| `FEATURE_ACTIVE`   | `settle`       | `SETTLED`          | credit of the total win, if any        |
| `FEATURE_ACTIVE`   | `void`         | `VOIDED`           | refund of the stake                    |
| `SETTLED`          | `close`        | `CLOSED`           | —                                      |

- **Terminal:** `CLOSED`, `REJECTED`, `VOIDED`. **Open** (blocks a new round and configuration activation): every other state.
- **REJECTED vs VOIDED.** `REJECTED` happens before any debit, so it needs no refund. `VOIDED` is an operator action on a debited round and always refunds the stake. Because wins are credited only at settlement, a voidable round has paid nothing, and the refund restores the balance exactly.
- **Persisted states.** `round.play` runs from `CREATED` to `FEATURE_ACTIVE` or `SETTLED` in one transaction, so `CREATED`, `VALIDATED`, `DEBIT_RECORDED` and `OUTCOME_RECORDED` are recorded in the round's history but never persist on their own. A crash part-way rolls back the whole transaction. The rows remain in the table because each names one step of the audit trail, and a remote implementation with separate wallet calls would persist them.
- **`SETTLED` but not `CLOSED`** means the client has not confirmed that it showed the result. On the next `session.open` the round is returned as `openRound` and the client presents it again before closing it.

## 2. Client presentation

```text
BOOT ─load→ LOADING_ASSETS ─assetsLoaded→ CONNECTING ─connected→ IDLE
                                              │
                                              └─recover→ RECOVERING ─resumeSettled→ PRESENTING
                                                                    └─resumeFeature→ FEATURE_INTRO

IDLE ─spin→ REQUESTING ─result→ PRESENTING ─presented→ AWAITING_ACK ─acked→ IDLE
                 │                   │
                 └─requestFailed→ IDLE (rejected bet: nothing changed)
                                     └─featureTriggered→ FEATURE_INTRO ─introDone→ FEATURE_REQUESTING
                                                                                     │ result
                                                                                     ▼
                                       FEATURE_REQUESTING ←presented─ FEATURE_PRESENTING
                                                                                     │ featureEnded
                                                                                     ▼
                                                 AWAITING_ACK ←outroDone─ FEATURE_OUTRO

any state except ERROR ─fail(recoverable | fatal)→ ERROR ─retry (recoverable only)→ CONNECTING
```

- **Spin input is accepted only in `IDLE`.** `GameController.spin()` returns `false` in any other state, so a double click or a held key cannot start a second round.
- `requestFailed` covers rejections that leave nothing to present (insufficient funds, invalid stake, wallet refused). The player sees a message and stays in `IDLE`.
- `fail(recoverable)` follows exhausted retries or a lost connection. `retry` goes back through `CONNECTING`, so recovery after an error uses the same path as recovery after a page refresh.
- `fail(fatal)` (asset loading failed, a round in an impossible state) accepts no `retry`.
- **Recovery** asks the service. A `FEATURE_ACTIVE` round resumes with the intro (marked as resumed) and continues with the next free spin. A `SETTLED` round shows its final spin, then completes. The client never reconstructs a round from local state.
- A presentation failure (an animation throwing) does not affect the round: the controller continues and the outcome stays as the service decided it.

## 3. Free-spins feature (math)

```text
startFreeSpins(awarded) → active ─applyFreeSpin→ active   (remaining > 0)
                                └─applyFreeSpin→ complete (remaining = 0, terminal)
retrigger: remaining += awards[count], only while retriggers < maxRetriggers (3); otherwise "capped"
```

The service stores this state in the round (`feature`) after every free spin, together with the generator state, so the feature continues exactly where it stopped after a restart.
