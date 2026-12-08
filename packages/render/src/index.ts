/**
 * @packageDocumentation
 * PixiJS presentation of the game. Implements the client's `Presenter`;
 * never imports `math` or `service` and never decides an outcome.
 */
export { GameView } from "./game-view.js";
export type { MascotChoice } from "./mascot/types.js";
export type { GameViewOptions } from "./game-view.js";
export {
  DRAW_CALL_WINDOW,
  DrawCallMeter,
  GL_DRAW_METHODS,
  instrumentDrawCalls,
  wrapMethods,
} from "./render-stats.js";
export type { RenderStats } from "./render-stats.js";
export {
  CAPTURE_PREVIEW_WIDTH,
  blendName,
  captureFrame,
  changedRegion,
  modeName,
  primitiveCount,
  whyNewCall,
} from "./frame-capture.js";
export type { CapturedCall, DrawState, FrameCapture, Region } from "./frame-capture.js";
export { LOGICAL, cellCentre, computeLayout, orientationFor, toLogical } from "./layout.js";
export type { Layout, Orientation, Rect } from "./layout.js";
export {
  BIG_WIN_MULTIPLE,
  credits,
  describeRoundEnd,
  describeSpin,
  symbolName,
  winLabel,
  winPresentation,
} from "./presentation-rules.js";
export type { WinPresentation } from "./presentation-rules.js";
export {
  MOTION_BLUR,
  NORMAL_TIMING,
  REDUCED_MOTION_TIMING,
  TURBO_TIMING,
  mod,
  motionBlurStrength,
  positionAt,
  reelSpeed,
  spinDuration,
  travelDistance,
  visibleSymbols,
} from "./reel-motion.js";
export type { SpinTiming, VisibleSymbol } from "./reel-motion.js";
export { Timeline, TimelineCancelled, ease } from "./timeline.js";
export type { Ease } from "./timeline.js";
/** Symbol ids the game can draw (re-exported from the art manifest). */
export { SYMBOL_IDS as ART_SYMBOL_IDS } from "@lucky-garage/art";
