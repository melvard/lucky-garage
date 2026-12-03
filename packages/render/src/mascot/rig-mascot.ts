import { Container } from "pixi.js";
import type { Texture } from "pixi.js";
import { MASCOT_CLIPS, MASCOT_RIG } from "../rig/mascot.js";
import { RigView } from "../rig/pixi-rig.js";
import { ClipPlayer } from "../rig/player.js";
import type { MascotAction, MascotBase, MascotView } from "./types.js";

/**
 * Sprocket on the in-house rig (ADR-0037): the fallback mascot when Rive is
 * unavailable, or chosen with `?mascot=rig`. Wraps the existing ClipPlayer
 * and RigView unchanged; the player runs before the art has loaded, so the
 * base pose is right from the first frame the view is shown.
 */
export class RigMascot implements MascotView {
  readonly kind = "rig";
  readonly root = new Container();
  private readonly player: ClipPlayer;
  private view: RigView | null = null;

  constructor(reducedMotion: boolean) {
    this.player = new ClipPlayer(new Map(MASCOT_CLIPS.map((c) => [c.id, c])), "idle", {
      reducedMotion,
    });
  }

  /** Builds the drawing once the atlas is there; without it the mascot draws nothing. */
  attachArt(frame: (id: string) => Texture | undefined): void {
    if (this.view !== null) return;
    const hose = frame("rope/hose");
    if (hose === undefined) return;
    this.view = new RigView(MASCOT_RIG, frame, hose);
    this.view.update(this.player.pose());
    this.root.addChild(this.view.root);
  }

  setBase(base: MascotBase): void {
    this.player.setBase(base);
  }

  play(action: MascotAction): void {
    void this.player.play(action);
  }

  advance(dtMs: number): void {
    this.player.advance(dtMs);
    this.view?.update(this.player.pose());
  }

  pause(): void {
    // Driven only by advance(); the paused game ticker stops it.
  }

  resume(): void {
    // See pause().
  }

  destroy(): void {
    this.player.stop();
    this.view = null;
    this.root.destroy({ children: true });
  }
}
