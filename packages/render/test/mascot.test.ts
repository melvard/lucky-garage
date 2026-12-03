import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MASCOT_CLIPS } from "../src/rig/mascot.js";
import { SPARKY, sparkyBooleans, sparkyTrigger } from "../src/mascot/sparky.js";
import type { MascotAction } from "../src/mascot/types.js";

const ACTIONS: readonly MascotAction[] = ["win", "bigWin", "featureIntro", "featureOutro", "nod"];

describe("Sparky's state machine inputs", () => {
  it("spins only on the spin base, and passes reduced motion through", () => {
    expect(sparkyBooleans("idle", false)).toEqual({ spinning: false, reducedMotion: false });
    expect(sparkyBooleans("spin", false)).toEqual({ spinning: true, reducedMotion: false });
    expect(sparkyBooleans("spin", true)).toEqual({ spinning: true, reducedMotion: true });
    expect(sparkyBooleans("idle", true)).toEqual({ spinning: false, reducedMotion: true });
  });

  it("has one trigger per reaction, and no others", () => {
    const triggers = ACTIONS.map(sparkyTrigger);
    expect(new Set(triggers).size).toBe(ACTIONS.length);
    expect([...triggers].sort()).toEqual([...SPARKY.triggers].sort());
  });

  it("covers the same reactions as the rig mascot, so either can be the fallback", () => {
    const rigClips = MASCOT_CLIPS.map((c) => c.id).filter((id) => id !== "idle" && id !== "spin");
    expect([...rigClips].sort()).toEqual([...ACTIONS].sort());
  });

  it("has no trigger for a loss, a near miss or anticipation", () => {
    for (const name of SPARKY.triggers) {
      expect(name).not.toMatch(/lose|loss|miss|near|anticip|tease|worr|sad/i);
    }
  });
});

describe("sparky.riv", () => {
  const riv = readFileSync(fileURLToPath(new URL("../../art/rive/sparky.riv", import.meta.url)));

  it("is a Rive runtime file", () => {
    expect(riv.subarray(0, 4).toString("latin1")).toBe("RIVE");
  });

  it("contains the state machine and view-model names the game drives", () => {
    const text = riv.toString("latin1");
    for (const name of [
      SPARKY.artboard,
      SPARKY.stateMachine,
      SPARKY.viewModel,
      ...SPARKY.booleans,
      ...SPARKY.triggers,
    ]) {
      expect(text, name).toContain(name);
    }
  });

  it("embeds its images, so nothing is fetched from a CDN", () => {
    const text = riv.toString("latin1");
    expect(text.split("\x89PNG").length - 1).toBeGreaterThan(0);
    expect(text).not.toMatch(/https?:\/\//);
  });
});
