import type { ServiceEvent } from "@lucky-garage/domain";
import type { PresentationTransition } from "./presentation-machine.js";
import type { TransportDiagnostic } from "./transport.js";

/**
 * One observation for the architecture inspector: a client state transition,
 * a transport diagnostic (request sent, response received, timeout, ignored
 * message) or a service push event. `at` is the page clock (ms since epoch).
 */
export type TraceEntry =
  | { readonly source: "client"; readonly at: number; readonly transition: PresentationTransition }
  | { readonly source: "transport"; readonly at: number; readonly diagnostic: TransportDiagnostic }
  | { readonly source: "service"; readonly at: number; readonly event: ServiceEvent };
