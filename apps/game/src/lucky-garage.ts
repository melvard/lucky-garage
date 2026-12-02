/**
 * Embed bundle (`lucky-garage.js` in the build): the framework-neutral entry
 * for host pages. Importing it defines `<lucky-garage-game>`; `createGame`
 * mounts the game into any element without the custom element. The bundle
 * must be served from the host page's origin (the game's Web Worker is a
 * same-origin script). See docs/PORTFOLIO_INTEGRATION.md.
 */
import { defineGameElement } from "@lucky-garage/embed";

export { createGame, defineGameElement } from "@lucky-garage/embed";
export type {
  CreateGameOptions,
  GameEvents,
  GameHandle,
  GameMode,
  LuckyGarageGameElement,
} from "@lucky-garage/embed";

defineGameElement();
