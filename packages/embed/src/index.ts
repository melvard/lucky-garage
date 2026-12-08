/**
 * @packageDocumentation
 * Embeddable Lucky Garage game: `createGame()` and the
 * `<lucky-garage-game>` custom element. The composition root of the client:
 * it starts the service worker, the transport, the controller and the view.
 */
export { AccessibilityLayer } from "./accessibility.js";
export { controlsState, stepCoinValue } from "./controls.js";
export type { ControlsState } from "./controls.js";
export { REQUEST_TIMEOUT_MS, createGame, tokenStore } from "./create-game.js";
export type {
  CreateGameOptions,
  GameDebug,
  GameEvents,
  GameHandle,
  GameMode,
  TraceEntry,
} from "./create-game.js";
export { defineGameElement } from "./element.js";
export type { LuckyGarageGameElement } from "./element.js";
export { ART_SYMBOL_IDS } from "@lucky-garage/render";
export type { CapturedCall, FrameCapture, RenderStats } from "@lucky-garage/render";
