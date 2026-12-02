import { CANONICAL_CONFIG, InitMessageSchema, PROTOCOL_VERSION } from "@lucky-garage/domain";
import { createServiceHost } from "./create.js";
import { serveOnPort } from "./host.js";
import type { PortLike } from "./host.js";
import { IndexedDbStore } from "./store/indexeddb.js";
import type { IndexedDbEnv } from "./store/indexeddb.js";

/**
 * Runs the service inside a Web Worker. Call it from the worker's entry
 * module with the worker scope (`self`). It waits for one `init` message,
 * opens the IndexedDB database named there, seeds the bundled configuration,
 * starts serving requests on the scope and answers `ready`.
 */
export function startServiceWorker(scope: PortLike, env: IndexedDbEnv): void {
  const onInit = (event: MessageEvent): void => {
    const init = InitMessageSchema.safeParse(event.data);
    if (!init.success || init.data.protocol !== PROTOCOL_VERSION) return;
    scope.removeEventListener("message", onInit);
    void (async () => {
      const store = await IndexedDbStore.open(env, init.data.dbName);
      const host = createServiceHost({
        store,
        bundledConfig: CANONICAL_CONFIG,
        allowFaults: init.data.allowFaults,
      });
      await host.service.init();
      serveOnPort(host, scope);
      scope.postMessage({ protocol: PROTOCOL_VERSION, kind: "ready" });
    })();
  };
  scope.addEventListener("message", onInit);
  scope.start?.();
}
