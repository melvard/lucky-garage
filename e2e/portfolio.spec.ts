import { PORTFOLIO_PORT } from "../playwright.config.js";
import { expect, test } from "./fixtures.js";

/**
 * The portfolio example (docs/PORTFOLIO_INTEGRATION.md): both embeds, 50
 * mount/destroy cycles without growth, and offline after the first load.
 * Served by scripts/serve.mjs with cross-origin isolation, so Chromium's
 * `measureUserAgentSpecificMemory` (which measures after a garbage
 * collection) is available.
 */
test.use({ baseURL: `http://localhost:${String(PORTFOLIO_PORT)}` });
test.skip(({ browserName }) => browserName !== "chromium", "Chromium-only memory API");

test("embeds the game as a Web Component and as an iframe", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#wc-events")).toContainText("ready");
  const frame = page.frameLocator("iframe");
  await page.locator("iframe").scrollIntoViewIfNeeded();
  await expect(frame.locator("lucky-garage-game")).toBeAttached();
  const iframeReady = await page.locator("iframe").evaluate(async (el) => {
    const doc = (el as HTMLIFrameElement).contentDocument;
    const game = doc?.querySelector("lucky-garage-game") as { ready?: Promise<unknown> } | null;
    return ((await game?.ready) ?? null) !== null;
  });
  expect(iframeReady).toBe(true);
});

test("50 mount/destroy cycles leave no WebGL context, worker or heap growth", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await expect(page.locator("#wc-events")).toContainText("ready");
  const result = await page.evaluate(async () => {
    document.getElementById("wc-game")?.remove();
    const contexts: WebGLRenderingContext[] = [];
    // eslint-disable-next-line @typescript-eslint/unbound-method -- re-bound with call(this)
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      const ctx = (getContext as (...a: unknown[]) => unknown).call(this, type, ...rest);
      if (
        ctx !== null &&
        type.startsWith("webgl") &&
        !contexts.includes(ctx as WebGLRenderingContext)
      )
        contexts.push(ctx as WebGLRenderingContext);
      return ctx;
    } as typeof getContext;
    let liveWorkers = 0;
    const Base = window.Worker;
    window.Worker = class extends Base {
      private alive = true;
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        liveWorkers += 1;
      }
      override terminate(): void {
        if (this.alive) liveWorkers -= 1;
        this.alive = false;
        super.terminate();
      }
    };
    const memory = performance as Performance & {
      measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    };
    // Chrome may refuse the measurement even when cross-origin isolated (e.g. headless on Linux CI):
    // then the heap check is skipped, as it is without isolation.
    const measure = async (): Promise<number | null> => {
      try {
        return (await memory.measureUserAgentSpecificMemory?.())?.bytes ?? null;
      } catch {
        return null;
      }
    };
    const sample = async () => {
      await new Promise((r) => setTimeout(r, 500));
      return {
        liveGL: contexts.filter((c) => !c.isContextLost()).length,
        liveWorkers,
        nodes: document.getElementsByTagName("*").length,
        bytes: crossOriginIsolated ? await measure() : null,
      };
    };
    const frame = document.getElementById("wc-frame");
    if (frame === null) throw new Error("no frame");
    const samples: Awaited<ReturnType<typeof sample>>[] = [];
    for (let i = 1; i <= 50; i += 1) {
      const el = document.createElement("lucky-garage-game") as HTMLElement & {
        ready: Promise<unknown>;
      };
      el.setAttribute("storage-namespace", "cycles");
      el.setAttribute("muted", "");
      frame.append(el);
      if (((await el.ready) ?? null) === null) throw new Error(`mount ${String(i)} failed`);
      el.remove();
      if (i === 10 || i === 50) samples.push(await sample());
    }
    return { created: contexts.length, samples };
  });
  expect(result.created).toBe(50);
  const [warm, last] = result.samples;
  expect(last?.liveGL).toBe(0);
  expect(last?.liveWorkers).toBe(0);
  expect(last?.nodes).toBe(warm?.nodes);
  if (typeof warm?.bytes === "number" && typeof last?.bytes === "number") {
    // 40 further cycles may not retain more than 8 MB (one instance is far larger).
    expect(last.bytes - warm.bytes).toBeLessThan(8 * 1024 * 1024);
  }
});

test("works offline after the first load", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.locator("#wc-events")).toContainText("ready");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise((r) => {
        navigator.serviceWorker.addEventListener("controllerchange", r);
      });
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#wc-events")).toContainText("ready");
  const played = await page.evaluate(async () => {
    const el = document.getElementById("wc-game") as HTMLElement & {
      ready: Promise<{ spin(): Promise<boolean>; snapshot: { state: string } } | null>;
    };
    const game = await el.ready;
    if (game === null || !(await game.spin())) return false;
    const until = Date.now() + 20_000;
    while (game.snapshot.state !== "IDLE" && Date.now() < until)
      await new Promise((r) => setTimeout(r, 100));
    return game.snapshot.state === "IDLE";
  });
  expect(played).toBe(true);
  await context.setOffline(false);
});
