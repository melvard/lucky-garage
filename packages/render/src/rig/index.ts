export * from "./types.js";
export { clipTime, sampleClip, sampleTrack, validateClip } from "./clip.js";
export {
  AFFINE_IDENTITY,
  apply,
  hosePoints,
  limbPoints,
  localMatrix,
  multiply,
  solveRig,
  validateRig,
} from "./solve.js";
export type { Affine, Solved } from "./solve.js";
export { ClipPlayer } from "./player.js";
export type { ClipPlayerOptions } from "./player.js";
export { MASCOT_CLIPS, MASCOT_RIG } from "./mascot.js";
export type { MascotClip } from "./mascot.js";
