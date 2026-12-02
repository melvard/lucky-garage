import { describe, expect, it } from "vitest";
import { AudioEngine } from "../src/audio/engine.js";
import { SOUNDS, soundForOutcome, soundLength } from "../src/audio/sounds.js";

describe("sounds", () => {
  it("are short, and their concurrent voices stay quiet enough not to clip", () => {
    for (const [id, voices] of Object.entries(SOUNDS)) {
      expect(voices.length, id).toBeGreaterThan(0);
      expect(soundLength(voices), id).toBeLessThanOrEqual(1.2);
      // Highest sum of gains of the voices sounding at the same time.
      const peak = Math.max(
        ...voices.map((at) =>
          voices
            .filter((v) => v.start <= at.start && at.start < v.start + v.dur)
            .reduce((sum, v) => sum + v.gain, 0),
        ),
      );
      expect(peak, id).toBeLessThanOrEqual(0.6);
    }
  });

  it("are silent for a loss and neutral (not a jingle) for a returned stake", () => {
    expect(soundForOutcome("none")).toBeNull();
    expect(soundForOutcome("returned")).toBe("returned");
    expect(SOUNDS.returned).toHaveLength(1);
    expect(soundForOutcome("win")).toBe("win");
    expect(soundForOutcome("big")).toBe("bigWin");
  });
});

describe("AudioEngine", () => {
  it("creates no AudioContext while muted or before unlock, and closes it on destroy", async () => {
    let created = 0;
    let closed = 0;
    class FakeContext {
      state = "running";
      currentTime = 0;
      constructor() {
        created += 1;
      }
      createGain() {
        const noop = (): undefined => undefined;
        return { gain: { value: 0, setValueAtTime: noop }, connect: noop };
      }
      get destination() {
        return {};
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        closed += 1;
        return Promise.resolve();
      }
    }
    const engine = new AudioEngine(true, FakeContext as unknown as new () => AudioContext);
    engine.play("win");
    engine.unlock();
    expect(created).toBe(0);
    engine.setMuted(false);
    engine.unlock();
    engine.unlock();
    expect(created).toBe(1);
    engine.destroy();
    await Promise.resolve();
    expect(closed).toBe(1);
    engine.unlock();
    expect(created).toBe(1);
  });
});
