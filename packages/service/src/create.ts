import type { FaultKind, GameConfig, ServiceEvent } from "@lucky-garage/domain";
import type { Clock, Entropy, IdGenerator } from "./deps.js";
import { FaultController } from "./faults.js";
import { ServiceHost } from "./host.js";
import { GameService } from "./service.js";
import { FaultyStore } from "./store/faulty.js";
import type { ServiceStore } from "./store/types.js";

export interface CreateServiceOptions {
  readonly store: ServiceStore;
  readonly bundledConfig: GameConfig;
  readonly allowFaults: boolean;
  readonly clock?: Clock;
  readonly ids?: IdGenerator;
  readonly entropy?: Entropy;
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * Wires a complete service: fault controller → faulty store decorator →
 * GameService → ServiceHost. Fault triggers are published as service events.
 */
export function createServiceHost(options: CreateServiceOptions): ServiceHost {
  let service: GameService | null = null;
  const faults = new FaultController(options.allowFaults, (kind: FaultKind) => {
    const event: ServiceEvent = {
      type: "fault.triggered",
      kind,
      at: (options.clock ?? Date).now(),
    };
    service?.emit(event);
  });
  const store = new FaultyStore(options.store, () => faults.consume("storage-failure") !== null);
  service = new GameService({
    store,
    bundledConfig: options.bundledConfig,
    faults,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.ids === undefined ? {} : { ids: options.ids }),
    ...(options.entropy === undefined ? {} : { entropy: options.entropy }),
  });
  return new ServiceHost(service, {
    allowDebug: options.allowFaults,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
  });
}
