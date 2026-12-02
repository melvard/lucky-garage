/**
 * Configuration studio workflow across the real service boundary:
 * edit → validate → report → save → activate, import/export, history, diff,
 * restore, and the rules that block activation (invalid draft, open round).
 * The game controller adopts an activated configuration for its next round.
 */
import { CANONICAL_CONFIG, ServiceError } from "@lucky-garage/domain";
import type { RoundView, SymbolId } from "@lucky-garage/domain";
import type { GameController } from "@lucky-garage/client";
import {
  StudioModel,
  exportConfig,
  importConfig,
  setAward,
  setFreeSpins,
  setGeneral,
  setLinePay,
  studioReport,
} from "@lucky-garage/tools";
import type { DraftStorage, RoundStatus } from "@lucky-garage/tools";
import { describe, expect, it } from "vitest";
import {
  BASE_SEED,
  FEATURE_SEED,
  IDBFactory,
  RecordingPresenter,
  connectPage,
  fixedEntropy,
  startService,
} from "./harness.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Round status from the controller, as the platform page derives it. */
function roundStatus(controller: GameController): RoundStatus {
  return {
    get open() {
      return controller.snapshot.state !== "IDLE";
    },
    subscribe: (listener) => controller.snapshots.subscribe(listener),
  };
}

const memoryStorage = (): DraftStorage & { text: string | null } => {
  const s = {
    text: null as string | null,
    load: () => s.text,
    save: (t: string) => {
      s.text = t;
    },
  };
  return s;
};

async function setup(
  options: {
    seeds?: Parameters<typeof fixedEntropy>;
    presenter?: RecordingPresenter;
    storage?: DraftStorage;
  } = {},
) {
  const service = await startService({
    factory: new IDBFactory(),
    entropy: fixedEntropy(...(options.seeds ?? [BASE_SEED])),
  });
  const page = connectPage(service, options.presenter ? { presenter: options.presenter } : {});
  // Same wiring as createGame: activation events reach the controller.
  page.transport.events.subscribe((event) => {
    if (event.type === "config.activated") page.controller.configActivated(event.summary.hash);
  });
  await page.controller.start();
  const studio = new StudioModel(
    {
      service: page.client,
      computeReport: (config) => Promise.resolve(studioReport(config)),
      storage: options.storage ?? memoryStorage(),
      roundStatus: roundStatus(page.controller),
      knownSymbolIds: new Set(CANONICAL_CONFIG.symbols.map((s) => s.id as string)),
      schedule: (run) => {
        run();
        return () => undefined;
      },
    },
    structuredClone(CANONICAL_CONFIG),
  );
  await studio.load();
  const done = () => {
    studio.dispose();
    page.close();
    service.store.close();
  };
  return { service, page, studio, done };
}

const reportReady = async (studio: StudioModel) => {
  for (let i = 0; i < 50 && studio.state.report.status !== "ready"; i += 1) await tick();
  expect(studio.state.report.status).toBe("ready");
};

describe("configuration studio", () => {
  it("starts from the active version with nothing to save or activate", async () => {
    const { studio, done } = await setup();
    const s = studio.state;
    expect(s.ready).toBe(true);
    expect(s.dirty).toBe(false);
    expect(s.base?.summary.hash).toBe(s.activeHash);
    expect(s.versions.map((v) => v.source)).toEqual(["bundled"]);
    expect(studio.gates().save.enabled).toBe(false);
    expect(studio.gates().activate.reason).toContain("already active");
    done();
  });

  it("edit → save → activate; the game adopts the version for its next round", async () => {
    const { page, studio, done } = await setup();
    const before = page.controller.snapshot.config?.summary.hash;
    studio.edit((d) =>
      setFreeSpins(setGeneral(d, { title: "Triple free spins", version: 2 }), { multiplier: 3 }),
    );
    expect(studio.state.dirty).toBe(true);
    await reportReady(studio);
    expect(studio.gates().activate.enabled).toBe(false); // unsaved
    await studio.save();
    expect(studio.state.dirty).toBe(false);
    expect(studio.state.versions).toHaveLength(2);
    const saved = studio.state.base?.summary.hash ?? "";
    expect(saved).not.toBe(before);
    expect(studio.state.activeHash).toBe(before); // saving never activates
    expect(studio.gates().activate.enabled).toBe(true);

    await studio.activate();
    expect(studio.state.activeHash).toBe(saved);
    expect(studio.state.message?.tone).toBe("success");
    for (let i = 0; i < 20 && page.controller.snapshot.config?.summary.hash !== saved; i += 1)
      await tick();
    expect(page.controller.snapshot.config?.summary.hash).toBe(saved);
    expect(page.controller.snapshot.config?.config.features.freeSpins.multiplier).toBe(3);

    let played: RoundView | null = null;
    page.presenter.onSpin = (_spin, round) => {
      played = round;
    };
    expect(await page.controller.spin()).toBe(true);
    expect((played as RoundView | null)?.configHash).toBe(saved);
    done();
  });

  it("blocks saving and activation of an invalid draft, and the service refuses it too", async () => {
    const { page, studio, done } = await setup();
    studio.edit((d) => setAward(d, "3", null));
    expect(studio.state.errorCount).toBeGreaterThan(0);
    expect(studio.state.report.status).toBe("none");
    expect(studio.gates().save.enabled).toBe(false);
    expect(studio.gates().activate.enabled).toBe(false);
    await studio.save();
    expect(studio.state.versions).toHaveLength(1);
    await expect(page.client.configSave(studio.state.draft)).rejects.toMatchObject({
      code: "CONFIG_INVALID",
    });
    done();
  });

  it("refuses activation while a round is open, in the studio and in the service", async () => {
    // A feature round whose intro never finishes keeps the round open.
    const presenter = new RecordingPresenter();
    let release: () => void = () => undefined;
    presenter.presentFeatureIntro = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const { page, studio, done } = await setup({ seeds: [FEATURE_SEED], presenter });
    studio.edit((d) => setGeneral(d, { title: "Locked" }));
    await studio.save();
    await reportReady(studio);
    const spinning = page.controller.spin();
    for (let i = 0; i < 50 && page.controller.snapshot.state !== "FEATURE_INTRO"; i += 1)
      await tick();
    expect(page.controller.snapshot.state).toBe("FEATURE_INTRO");
    expect(studio.state.roundOpen).toBe(true);
    expect(studio.gates().activate).toMatchObject({ enabled: false });
    expect(studio.gates().activate.reason).toContain("round is in progress");

    const error = await page.client
      .configActivate(studio.state.base?.summary.hash ?? "")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).code).toBe("CONFIG_LOCKED");

    release();
    await spinning;
    expect(studio.state.roundOpen).toBe(false);
    done();
  });

  it("export → edit → import round-trips through the service", async () => {
    const { page, studio, done } = await setup();
    const exported = studio.exportText();
    const edited = JSON.parse(exported) as {
      title: string;
      paytable: { lines: Record<string, Record<string, number>> };
    };
    edited.title = "Imported";
    (edited.paytable.lines["car"] as Record<string, number>)["5"] = 450;
    const issues = studio.importText(JSON.stringify(edited));
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(studio.state.draft.title).toBe("Imported");
    await studio.save();
    const hash = studio.state.base?.summary.hash ?? "";
    const stored = await page.client.configGet(hash);
    expect(exportConfig(stored.config)).toBe(studio.exportText());
    const again = importConfig(exportConfig(stored.config));
    expect(again.ok && again.config).toEqual(stored.config);

    // A broken file leaves the draft alone.
    expect(studio.importText("{").map((i) => i.code)).toEqual(["import.json"]);
    expect(studio.state.draft.title).toBe("Imported");
    expect(studio.state.message?.tone).toBe("error");
    done();
  });

  it("keeps history, diffs versions and restores the default", async () => {
    const { studio, done } = await setup();
    const bundled = studio.state.activeHash;
    studio.edit((d) => setLinePay(d, "car" as SymbolId, "5", 999));
    await studio.save();
    const saved = studio.state.base?.summary.hash ?? "";
    const diff = await studio.diff(bundled, saved);
    expect(diff).toHaveLength(1);
    expect(diff[0]).toMatchObject({
      section: "paytable",
      where: "car × 5",
      kind: "changed",
      after: "999",
    });

    studio.edit((d) => setGeneral(d, { title: "Unsaved" }));
    expect((await studio.diff(saved, null)).map((e) => e.where)).toEqual(["Title"]);

    await studio.restoreDefault();
    expect(studio.state.base?.summary.hash).toBe(bundled);
    expect(studio.state.dirty).toBe(false);
    expect(studio.state.draft.paytable.lines["car" as SymbolId]?.["5"]).not.toBe(999);
    await studio.openVersion(saved);
    expect(studio.state.draft.paytable.lines["car" as SymbolId]?.["5"]).toBe(999);
    done();
  });

  it("restores an unsaved draft from storage", async () => {
    const storage = memoryStorage();
    const first = await setup({ storage });
    first.studio.edit((d) => setGeneral(d, { title: "Work in progress" }));
    first.done();
    const second = await setup({ storage });
    expect(second.studio.state.draft.title).toBe("Work in progress");
    expect(second.studio.state.dirty).toBe(true);
    second.done();
  });

  it("stops autoplay when another configuration is activated", async () => {
    const { page, studio, done } = await setup({ seeds: [BASE_SEED] });
    studio.edit((d) => setGeneral(d, { title: "Mid-autoplay" }));
    await studio.save();
    await reportReady(studio);
    const run = page.controller.startAutoplay(50);
    await tick();
    // Activate between rounds (the service refuses while one is open).
    for (let i = 0; i < 200; i += 1) {
      if (page.controller.snapshot.state === "IDLE") {
        const ok = await page.client.configActivate(studio.state.base?.summary.hash ?? "").then(
          () => true,
          () => false,
        );
        if (ok) break;
      }
      await tick();
    }
    expect(await run).toBe("config");
    done();
  });
});
