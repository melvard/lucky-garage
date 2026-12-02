/**
 * Render smoke tests of the studio views with react-dom/server (no DOM
 * needed). Interaction is covered at the model level (integration tests)
 * and by the e2e spec; these check that every view renders the draft and
 * its validation issues.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CANONICAL_CONFIG } from "@lucky-garage/domain";
import type { ConfigSnapshot, ConfigVersionSummary } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { StudioApp, StudioModel, setAward, studioReport } from "../src/index.js";
import type { StudioService } from "../src/index.js";
import {
  FreeSpinsEditor,
  GeneralEditor,
  PaylinesEditor,
  PaytableEditor,
  ReelsEditor,
  StakeEditor,
  SymbolsEditor,
} from "../src/studio/ui/editors.js";
import { ImportExportPanel, VersionsPanel } from "../src/studio/ui/versions.js";

const summary: ConfigVersionSummary = {
  hash: "a".repeat(64),
  id: CANONICAL_CONFIG.id,
  version: CANONICAL_CONFIG.version,
  title: CANONICAL_CONFIG.title,
  savedAt: 0,
  source: "bundled",
  warnings: [],
};
const snapshot: ConfigSnapshot = { summary, config: CANONICAL_CONFIG };
const service: StudioService = {
  configList: () => Promise.resolve({ versions: [summary], activeHash: summary.hash }),
  configGet: () => Promise.resolve(snapshot),
  configSave: () => Promise.reject(new Error("not used")),
  configActivate: () => Promise.reject(new Error("not used")),
};

async function loadedModel() {
  const model = new StudioModel(
    {
      service,
      computeReport: (c) => Promise.resolve(studioReport(c)),
      schedule: (run) => {
        run();
        return () => undefined;
      },
    },
    structuredClone(CANONICAL_CONFIG),
  );
  await model.load();
  await new Promise((r) => setTimeout(r, 0));
  return model;
}

describe("studio views", () => {
  it("render the app shell with gates and the math report", async () => {
    const model = await loadedModel();
    const html = renderToStaticMarkup(createElement(StudioApp, { model }));
    expect(html).toContain("Configuration studio");
    expect(html).toContain("This version is already active.");
    expect(html).toContain("Math report");
    expect(html).toMatch(/96\.\d{3}%/);
    expect(html).toContain("Reel 1: 36 positions");
  });

  it("render every editor without throwing", async () => {
    const model = await loadedModel();
    const props = { model, state: model.state };
    const views = [
      GeneralEditor,
      SymbolsEditor,
      ReelsEditor,
      PaylinesEditor,
      PaytableEditor,
      FreeSpinsEditor,
      StakeEditor,
      VersionsPanel,
      ImportExportPanel,
    ];
    for (const view of views) {
      expect(renderToStaticMarkup(createElement(view, props)).length).toBeGreaterThan(100);
    }
  });

  it("show validation issues next to the parameter", async () => {
    const model = await loadedModel();
    model.edit((d) => setAward(d, "3", null));
    const html = renderToStaticMarkup(
      createElement(FreeSpinsEditor, { model, state: model.state }),
    );
    expect(html).toContain("feature.award-missing");
    expect(html).toContain("lgs-invalid");
    const app = renderToStaticMarkup(createElement(StudioApp, { model }));
    expect(app).toContain("Fix 1 error(s) first.");
    model.dispose();
  });
});
