/// <reference lib="webworker" />
import { CANONICAL_CONFIG, InitMessageSchema, PROTOCOL_VERSION } from "@lucky-garage/domain";
import { createServiceHost } from "./create.js";
import { serveOnPort } from "./host.js";
import { IndexedDbStore } from "./store/indexeddb.js";

/**
 * Web Worker entry point (not exported from the package index; bundled by the
 * app with `new Worker(new URL(…), { type: "module" })`). Waits for one `init`
 * message, opens IndexedDB and then serves requests on the worker scope.
 */
declare const self: DedicatedWorkerGlobalScope;

const onInit = (event: MessageEvent): void => {
  const init = InitMessageSchema.safeParse(event.data);
  if (!init.success || init.data.protocol !== PROTOCOL_VERSION) return;
  self.removeEventListener("message", onInit);
  void (async () => {
    const store = await IndexedDbStore.open(
      { factory: indexedDB, keyRange: IDBKeyRange },
      init.data.dbName,
    );
    const host = createServiceHost({
      store,
      bundledConfig: CANONICAL_CONFIG,
      allowFaults: init.data.allowFaults,
    });
    await host.service.init();
    serveOnPort(host, self);
    self.postMessage({ protocol: PROTOCOL_VERSION, kind: "ready" });
  })();
};

self.addEventListener("message", onInit);
