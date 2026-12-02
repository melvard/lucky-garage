/**
 * @packageDocumentation
 * Game client: transport to the local service, typed service client with
 * retry, the presentation state machine and the headless game controller.
 * Depends only on `domain`; it never imports `math` or `service`.
 */
export { GameController, MAX_AUTOPLAY, displayBalance, memoryTokenStore } from "./controller.js";
export type {
  AutoplayState,
  AutoplayStopReason,
  ControllerSnapshot,
  GameControllerOptions,
  Presenter,
  TokenStore,
} from "./controller.js";
export { EventChannel } from "./events.js";
export {
  InvalidPresentationTransition,
  PRESENTATION_EVENTS,
  PRESENTATION_STATES,
  PRESENTATION_TRANSITIONS,
  PresentationMachine,
  nextPresentationState,
} from "./presentation-machine.js";
export type {
  ErrorKind,
  PresentationEvent,
  PresentationState,
  PresentationTransition,
} from "./presentation-machine.js";
export { ServiceClient } from "./service-client.js";
export type { RetryEvent, RetryPolicy, ServiceClientOptions } from "./service-client.js";
export { PortTransport } from "./transport.js";
export type {
  MessagePortLike,
  PortTransportOptions,
  Transport,
  TransportDiagnostic,
} from "./transport.js";
export { RequestDuplicator } from "./request-duplicator.js";
export type { TraceEntry } from "./trace.js";
