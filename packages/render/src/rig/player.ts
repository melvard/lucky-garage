import { sampleClip } from "./clip.js";
import type { ClipDef, Pose } from "./types.js";

/**
 * Deterministic clip player. Time advances only through `advance(dt)`, like
 * the Timeline. One base clip loops (idle, or the spin loop); `play()` runs a
 * one-shot clip over it and resolves when it ends, then the base resumes.
 *
 * Reduced motion: a clip's `poster` pose is held, without interpolation, for
 * the clip's duration (capped), and loops hold their poster indefinitely.
 */

export interface ClipPlayerOptions {
  readonly reducedMotion?: boolean;
  /** Longest hold of a one-shot poster with reduced motion. */
  readonly reducedHoldMs?: number;
}

interface Active {
  readonly clip: ClipDef;
  elapsed: number;
  readonly resolve?: () => void;
}

export class ClipPlayer {
  private base: Active;
  private shot: Active | null = null;
  private reduced: boolean;
  private readonly reducedHoldMs: number;

  constructor(
    private readonly clips: ReadonlyMap<string, ClipDef>,
    baseClip: string,
    options: ClipPlayerOptions = {},
  ) {
    this.base = { clip: this.get(baseClip), elapsed: 0 };
    this.reduced = options.reducedMotion ?? false;
    this.reducedHoldMs = options.reducedHoldMs ?? 600;
  }

  get current(): string {
    return (this.shot ?? this.base).clip.id;
  }

  setReducedMotion(reduced: boolean): void {
    this.reduced = reduced;
  }

  /** Switches the looping base clip (no-op when it is already playing). */
  setBase(id: string): void {
    if (this.base.clip.id === id) return;
    this.base = { clip: this.get(id), elapsed: 0 };
  }

  /** Plays a one-shot clip; resolves when it ends or is replaced. */
  play(id: string): Promise<void> {
    this.shot?.resolve?.();
    return new Promise((resolve) => {
      this.shot = { clip: this.get(id), elapsed: 0, resolve };
    });
  }

  /** Ends any one-shot clip at once (resolving it). */
  stop(): void {
    this.shot?.resolve?.();
    this.shot = null;
  }

  advance(dtMs: number): void {
    if (!(dtMs > 0)) return;
    this.base.elapsed += dtMs;
    const shot = this.shot;
    if (shot === null) return;
    shot.elapsed += dtMs;
    const length = this.reduced
      ? Math.min(shot.clip.duration, this.reducedHoldMs)
      : shot.clip.duration;
    if (shot.elapsed >= length) {
      this.shot = null;
      shot.resolve?.();
    }
  }

  pose(): Pose {
    const active = this.shot ?? this.base;
    const t = this.reduced ? active.clip.poster : active.elapsed;
    return sampleClip(active.clip, t);
  }

  private get(id: string): ClipDef {
    const clip = this.clips.get(id);
    if (clip === undefined) throw new Error(`Unknown clip ${id}`);
    return clip;
  }
}
