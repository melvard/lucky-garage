/**
 * Deterministic animation timeline. Time only advances through `advance`,
 * which the renderer calls from its ticker; tests call it directly. There is
 * no global clock, so every animation is reproducible frame by frame.
 */

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
  /** Overshoots slightly and settles: used for reel stops. */
  outBack: (t: number) => {
    const c1 = 1.2;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
} satisfies Record<string, Ease>;

interface Task {
  readonly start: number;
  readonly duration: number;
  readonly ease: Ease;
  readonly update: (value: number) => void;
  readonly resolve: () => void;
}

export class TimelineCancelled extends Error {
  override readonly name = "TimelineCancelled";
}

export class Timeline {
  private time = 0;
  private readonly tasks = new Set<Task>();
  private readonly rejecters = new Map<Task, (error: Error) => void>();

  get now(): number {
    return this.time;
  }

  get active(): number {
    return this.tasks.size;
  }

  /** Advances time by `dtMs` and updates every running tween. */
  advance(dtMs: number): void {
    if (!(dtMs > 0)) return;
    this.time += dtMs;
    for (const task of [...this.tasks]) {
      const t = task.duration <= 0 ? 1 : Math.min(1, (this.time - task.start) / task.duration);
      task.update(task.ease(t));
      if (t >= 1) {
        this.tasks.delete(task);
        this.rejecters.delete(task);
        task.resolve();
      }
    }
  }

  /**
   * Runs `update(eased progress)` for `durationMs`. The final call always
   * receives `ease(1)`. Zero duration completes on the next `advance`.
   */
  tween(
    durationMs: number,
    update: (value: number) => void,
    easing: Ease = ease.linear,
  ): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const task: Task = { start: this.time, duration: durationMs, ease: easing, update, resolve };
      this.tasks.add(task);
      this.rejecters.set(task, reject);
    });
  }

  wait(durationMs: number): Promise<void> {
    return this.tween(durationMs, () => undefined);
  }

  /** Stops every running tween; their promises reject with `TimelineCancelled`. */
  cancelAll(): void {
    for (const [task, reject] of this.rejecters) {
      this.tasks.delete(task);
      reject(new TimelineCancelled("Timeline cancelled"));
    }
    this.rejecters.clear();
  }
}
