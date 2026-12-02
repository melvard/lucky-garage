import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { CANONICAL_CONFIG, assertValidConfig } from "@lucky-garage/domain";
import type { RoundView, SpinRecord } from "@lucky-garage/domain";
import {
  GameController,
  PortTransport,
  ServiceClient,
  memoryTokenStore,
} from "@lucky-garage/client";
import type { MessagePortLike, Presenter, TokenStore } from "@lucky-garage/client";
import {
  Xoshiro128StarStar,
  compileModel,
  drawStops,
  evaluateSpin,
  playRound,
} from "@lucky-garage/math";
import type { RngState } from "@lucky-garage/math";
import { IndexedDbStore, createServiceHost, serveOnPort } from "@lucky-garage/service";
import type { Entropy, ServiceHost } from "@lucky-garage/service";

export const model = compileModel(assertValidConfig(CANONICAL_CONFIG));

export function findSeed(predicate: (win: number, awarded: number) => boolean): RngState {
  for (let i = 1; i < 1_000_000; i += 1) {
    const state: RngState = Xoshiro128StarStar.fromSeed(i).getState();
    const spin = evaluateSpin(
      model,
      "base",
      drawStops(model, "base", new Xoshiro128StarStar(state)),
    );
    if (predicate(spin.totalWin, spin.scatter.freeSpinsAwarded)) return state;
  }
  throw new Error("no seed");
}

export const BASE_SEED = findSeed((win, awarded) => win > 0 && awarded === 0);
export const FEATURE_SEED = findSeed((_w, awarded) => awarded > 0);
export const expectedWin = (seed: RngState): number =>
  playRound(model, new Xoshiro128StarStar(seed)).totalWin;

export const fixedEntropy = (...states: RngState[]): Entropy => {
  let i = 0;
  return {
    words: () => {
      const s = states[Math.min(i, states.length - 1)] ?? states[0];
      i += 1;
      if (s === undefined) throw new Error("no entropy");
      return [...s] as [number, number, number, number];
    },
  };
};

/** Records what the controller asked the renderer to show. */
export class RecordingPresenter implements Presenter {
  readonly log: string[] = [];
  onSpin: ((spin: SpinRecord, round: RoundView) => void) | null = null;

  loadAssets(): Promise<void> {
    this.log.push("load");
    return Promise.resolve();
  }
  presentSpin(spin: SpinRecord, round: RoundView): Promise<void> {
    this.log.push(`spin:${spin.mode}:${spin.index}`);
    this.onSpin?.(spin, round);
    return Promise.resolve();
  }
  presentFeatureIntro(_round: RoundView, resumed: boolean): Promise<void> {
    this.log.push(resumed ? "intro:resumed" : "intro");
    return Promise.resolve();
  }
  presentFeatureOutro(): Promise<void> {
    this.log.push("outro");
    return Promise.resolve();
  }
  presentRoundEnd(round: RoundView): Promise<void> {
    this.log.push(`end:${round.winCoins}`);
    return Promise.resolve();
  }
}

export interface ServiceSide {
  readonly host: ServiceHost;
  readonly store: IndexedDbStore;
}

/** A service on a (fake) IndexedDB database — the "worker". */
export async function startService(options: {
  factory: IDBFactory;
  dbName?: string;
  allowFaults?: boolean;
  entropy: Entropy;
}): Promise<ServiceSide> {
  const store = await IndexedDbStore.open(
    { factory: options.factory, keyRange: IDBKeyRange },
    options.dbName ?? "lucky-garage",
  );
  const host = createServiceHost({
    store,
    bundledConfig: CANONICAL_CONFIG,
    allowFaults: options.allowFaults ?? true,
    entropy: options.entropy,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  await host.service.init();
  return { host, store };
}

/** A client "page" connected to the service through a real MessageChannel. */
export function connectPage(
  service: ServiceSide,
  options: {
    tokens?: TokenStore;
    timeoutMs?: number;
    presenter?: RecordingPresenter;
    autoplayDelayMs?: number;
    /** Wraps the client's end of the channel (e.g. a request duplicator). */
    wrapPort?: (port: MessagePort) => MessagePortLike;
  } = {},
) {
  const channel = new MessageChannel();
  const stop = serveOnPort(service.host, channel.port1);
  const transport = new PortTransport(options.wrapPort?.(channel.port2) ?? channel.port2, {
    timeoutMs: options.timeoutMs ?? 1000,
  });
  const client = new ServiceClient(transport, {
    retry: { attempts: 3, baseDelayMs: 1 },
  });
  const presenter = options.presenter ?? new RecordingPresenter();
  const controller = new GameController({
    client,
    presenter,
    tokens: options.tokens ?? memoryTokenStore(),
    autoplayDelayMs: options.autoplayDelayMs ?? 0,
  });
  const close = (): void => {
    controller.destroy();
    transport.close();
    stop();
    channel.port1.close();
    channel.port2.close();
  };
  return { channel, transport, client, presenter, controller, close };
}

export { IDBFactory };
