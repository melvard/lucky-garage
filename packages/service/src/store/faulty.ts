import type { ServiceStore, StoreTx, TxMode } from "./types.js";
import { StorageError } from "./types.js";

/**
 * Decorator that makes a readwrite transaction fail at the last moment, after
 * the callback has staged all of its writes. The underlying store rolls back,
 * so the effect is exactly that of a failed commit. Read-only transactions are
 * never affected.
 */
export class FaultyStore implements ServiceStore {
  constructor(
    private readonly inner: ServiceStore,
    /** Returns true if this commit should fail (consumes one injected fault). */
    private readonly shouldFail: () => boolean,
  ) {}

  transact<T>(mode: TxMode, fn: (tx: StoreTx) => Promise<T>): Promise<T> {
    if (mode === "readonly") return this.inner.transact(mode, fn);
    return this.inner.transact(mode, async (tx) => {
      const result = await fn(tx);
      if (this.shouldFail()) throw new StorageError("Injected storage failure: commit aborted");
      return result;
    });
  }

  close(): void {
    this.inner.close();
  }
}
