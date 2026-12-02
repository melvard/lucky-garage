/**
 * Render smoke tests of the laboratory views with react-dom/server (no DOM
 * needed), on a small configuration after the analytic pass, an exact run and
 * a short Monte Carlo run. Interaction is covered at the model level
 * (lab.test.ts); charts are checked for their table views and marks.
 */
import { createElement } from "react";
import type { FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CANONICAL_CONFIG } from "@lucky-garage/domain";
import type { ConfigSnapshot, ConfigVersionSummary, GameConfig } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { LabApp, LabModel, inProcessWorker } from "../src/index.js";
import type { LabService, LabState } from "../src/index.js";
import { ColumnChart, ConvergenceChart, HBarChart, niceTicks } from "../src/lab/ui/charts.js";
import {
  BreakdownSection,
  DistributionsSection,
  ExportSection,
  FeatureSection,
  FormulasSection,
  MonteCarloSection,
  OverviewSection,
  WindowSection,
} from "../src/lab/ui/sections.js";

function toyConfig(): GameConfig {
  const c = structuredClone(CANONICAL_CONFIG) as GameConfig;
  const rotate = <T>(xs: T[], k: number) => [...xs.slice(k), ...xs.slice(0, k)];
  const base = [
    "car",
    "plug",
    "nut",
    "wild",
    "tyre",
    "scatter",
    "gear",
    "oilcan",
    "wrench",
    "toolbox",
  ];
  const free = [
    "car",
    "wild",
    "piston",
    "scatter",
    "gear",
    "wild",
    "plug",
    "nut",
    "toolbox",
    "oilcan",
  ];
  c.id = "lucky-garage.toy";
  c.reelSets = {
    base: [0, 3, 7, 2, 5].map((k) => rotate(base, k)) as GameConfig["reelSets"]["base"],
    free: [0, 4, 1, 6, 3].map((k) => rotate(free, k)) as GameConfig["reelSets"]["free"],
  };
  return c;
}

const summary: ConfigVersionSummary = {
  hash: "e".repeat(64),
  id: "lucky-garage.toy",
  version: 1,
  title: "Toy",
  savedAt: 0,
  source: "bundled",
  warnings: [],
};

function service(): LabService {
  const snapshot = { summary, config: toyConfig() } as unknown as ConfigSnapshot;
  return {
    configList: () => Promise.resolve({ versions: [summary], activeHash: summary.hash }),
    configGet: () => Promise.resolve(snapshot),
  };
}

async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 2000 && !check(); i += 1) await new Promise((r) => setTimeout(r, 5));
  expect(check()).toBe(true);
}

async function fullLab(): Promise<LabModel> {
  const lab = new LabModel({ service: service(), createWorker: inProcessWorker, poolSize: 2 });
  await lab.load();
  await until(() => lab.state.analytic.status === "done");
  await lab.runExact();
  await lab.runMonteCarlo(40_000);
  expect(lab.state.exact.status).toBe("done");
  expect(lab.state.monteCarlo.status).toBe("done");
  return lab;
}

describe("laboratory views", () => {
  it("render the shell with the version picker and the exact cross-check", async () => {
    const lab = await fullLab();
    const html = renderToStaticMarkup(createElement(LabApp, { model: lab }));
    expect(html).toContain("Mathematical laboratory");
    expect(html).toContain("Toy v1");
    expect(html).toContain("(active)");
    expect(html).toContain("enumeration RTP equals the analytic RTP exactly");
    lab.dispose();
  });

  it("render every section with results", async () => {
    const lab = await fullLab();
    const props = { lab, state: lab.state };
    const sections: [FunctionComponent<{ lab: LabModel; state: LabState }>, string][] = [
      [OverviewSection, "Hit frequency"],
      [BreakdownSection, "RTP contribution by symbol"],
      [DistributionsSection, "Base spin win, exact"],
      [WindowSection, "Total win:"],
      [FeatureSection, "Distribution of spins played"],
      [MonteCarloSection, "z = (estimate − exact) / standard error"],
      [ExportSection, "Download JSON"],
    ];
    for (const [View, text] of sections) {
      const html = renderToStaticMarkup(createElement(View, props));
      expect(html, View.name).toContain(text);
    }
    expect(renderToStaticMarkup(createElement(FormulasSection))).toContain("Wald");
    // The simulated round-win distribution appears after Monte Carlo.
    expect(renderToStaticMarkup(createElement(DistributionsSection, props))).toContain(
      "Share of 40,000 simulated rounds",
    );
    lab.dispose();
  });

  it("render placeholders before results", async () => {
    const lab = new LabModel({ service: service(), createWorker: inProcessWorker, poolSize: 1 });
    const html = renderToStaticMarkup(createElement(LabApp, { model: lab }));
    expect(html).toContain("Loading configurations");
    await lab.load();
    await until(() => lab.state.analytic.status === "done");
    const props = { lab, state: lab.state };
    expect(renderToStaticMarkup(createElement(OverviewSection, props))).toContain(
      "needs exact run",
    );
    expect(renderToStaticMarkup(createElement(ExportSection, props))).toContain(
      "Run the exact enumeration first",
    );
    expect(renderToStaticMarkup(createElement(MonteCarloSection, props))).toContain(
      "No Monte Carlo points yet",
    );
    lab.dispose();
  });
});

describe("charts", () => {
  it("niceTicks covers the range with round steps", () => {
    expect(niceTicks(0, 1, 4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(niceTicks(0.955, 0.962, 5)).toEqual([0.956, 0.958, 0.96, 0.962]);
    expect(niceTicks(2, 2)).toEqual([2]);
  });

  it("every chart has a table view and one mark per datum", () => {
    const bars = renderToStaticMarkup(
      createElement(HBarChart, {
        title: "t",
        series: [
          { name: "A", color: "#257de0" },
          { name: "B", color: "#f47230" },
        ],
        rows: [
          { label: "x", values: [1, 2] },
          { label: "y", values: [3, 0] },
        ],
        format: String,
      }),
    );
    expect(bars).toContain("Table view");
    expect(bars.match(/<path /g)?.length).toBe(3); // the zero segment draws nothing
    expect(bars).toContain("<title>x: 3</title>");
    const cols = renderToStaticMarkup(
      createElement(ColumnChart, {
        title: "c",
        xLabel: "spins",
        data: [
          { label: "8", value: 0.9 },
          { label: "16", value: 0.1 },
        ],
        format: String,
      }),
    );
    expect(cols.match(/<path /g)?.length).toBe(2);
    expect(cols).toContain("Table view");
    const line = renderToStaticMarkup(
      createElement(ConvergenceChart, {
        title: "l",
        exact: 0.96,
        format: String,
        points: [
          { rounds: 1e6, rtp: 0.95, lo: 0.94, hi: 0.96 },
          { rounds: 1e7, rtp: 0.961, lo: 0.958, hi: 0.964 },
        ],
      }),
    );
    expect(line).toContain("Exact RTP");
    expect(line).toContain("10⁶");
    expect(line).toContain("Table view");
  });
});
