/**
 * @packageDocumentation
 * Local game service (an RGS stand-in): sessions, wallet ledger, rounds,
 * idempotency, recovery and fault injection. Runs in a Web Worker in the app
 * (`src/worker.ts`) and in-process in tests. Local isolation demonstrates an
 * architectural boundary only; it is not a security boundary.
 */
export { createServiceHost } from "./create.js";
export type { CreateServiceOptions } from "./create.js";
export { ManualClock, cryptoEntropy, randomIds, sequentialIds, systemClock } from "./deps.js";
export type { Clock, Entropy, IdGenerator } from "./deps.js";
export { FaultController } from "./faults.js";
export { canonicalJson, configHash } from "./hash.js";
export { ServiceHost, serveOnPort } from "./host.js";
export type { HostOptions, PortLike } from "./host.js";
export { META_ACTIVE_CONFIG, toRoundView, toSessionView } from "./records.js";
export type {
  ConfigRecord,
  IdempotencyRecord,
  LedgerRecord,
  RoundRecord,
  SessionRecord,
  StoredOutcome,
} from "./records.js";
export {
  InvalidRoundTransition,
  ROUND_TRANSITIONS,
  applyRoundEvent,
  canTransition,
  nextRoundState,
} from "./round-machine.js";
export { GameService } from "./service.js";
export type { GameServiceOptions, HandleResult } from "./service.js";
export { FaultyStore } from "./store/faulty.js";
export { DB_VERSION, IndexedDbStore, openServiceDatabase } from "./store/indexeddb.js";
export type { IndexedDbEnv } from "./store/indexeddb.js";
export { MemoryStore } from "./store/memory.js";
export { StorageError } from "./store/types.js";
export type { ServiceStore, StoreTx, TxMode } from "./store/types.js";
export { startServiceWorker } from "./worker-runtime.js";
