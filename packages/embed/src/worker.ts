/**
 * Web Worker entry. The only module in `embed` allowed to import the service
 * (tooling/architecture.mjs, ADR-0029): the game reaches the service solely
 * through messages to this worker.
 */
import { startServiceWorker } from "@lucky-garage/service";

startServiceWorker(self, { factory: indexedDB, keyRange: IDBKeyRange });
