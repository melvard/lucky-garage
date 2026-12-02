import { ServiceError, validateConfig } from "@lucky-garage/domain";
import type {
  ConfigSnapshot,
  ConfigVersionSummary,
  GameConfig,
  ValidatedConfig,
  ValidationIssue,
  ValidationResult,
} from "@lucky-garage/domain";
import { studioIssues } from "./checks.js";
import { diffConfigs } from "./diff.js";
import type { DiffEntry } from "./diff.js";
import type { Draft } from "./draft.js";
import { exportConfig, importConfig } from "./io.js";
import type { StudioReport } from "./report.js";

/**
 * Headless studio state: the draft, its validation and math report, the
 * saved versions, and the save/activate workflow against the local service.
 * The React views only render this state and call its methods, so the whole
 * workflow is tested without a DOM.
 *
 * Draft vs active: the draft is local to the studio (persisted in the page's
 * storage) and never affects play. Saving stores an immutable, hash-identified
 * version in the service. Activation switches the game to a saved version;
 * the service refuses it while any round is open.
 */

/** The service operations the studio uses (a subset of `ServiceClient`). */
export interface StudioService {
  configList(): Promise<{
    readonly versions: readonly ConfigVersionSummary[];
    readonly activeHash: string;
  }>;
  configGet(hash: string): Promise<ConfigSnapshot>;
  configSave(config: unknown): Promise<{
    readonly summary: ConfigVersionSummary;
    readonly issues: readonly ValidationIssue[];
  }>;
  configActivate(hash: string): Promise<{ readonly config: ConfigSnapshot }>;
}

export interface DraftStorage {
  load(): string | null;
  save(text: string): void;
}

/** Whether the game has a round in progress (activation is refused then). */
export interface RoundStatus {
  readonly open: boolean;
  subscribe(listener: () => void): () => void;
}

export type ReportState =
  | { readonly status: "none" }
  | { readonly status: "pending" }
  | { readonly status: "ready"; readonly report: StudioReport }
  | { readonly status: "failed"; readonly message: string };

export interface Message {
  readonly tone: "info" | "success" | "error";
  readonly text: string;
}

export interface Gate {
  readonly enabled: boolean;
  /** Why it is disabled (or what it will do). */
  readonly reason: string;
}

export interface StudioState {
  readonly ready: boolean;
  readonly draft: Draft;
  /** The saved version the draft is based on. */
  readonly base: ConfigSnapshot | null;
  /** True when the draft differs from `base`. */
  readonly dirty: boolean;
  readonly validation: ValidationResult;
  /** Domain and studio issues of the draft. */
  readonly issues: readonly ValidationIssue[];
  readonly errorCount: number;
  readonly warningCount: number;
  readonly report: ReportState;
  readonly versions: readonly ConfigVersionSummary[];
  readonly activeHash: string;
  readonly roundOpen: boolean;
  readonly busy: "loading" | "saving" | "activating" | null;
  readonly message: Message | null;
}

export interface StudioModelOptions {
  readonly service: StudioService;
  /** Computes the math report (a worker in the browser, a direct call in tests). */
  readonly computeReport: (config: ValidatedConfig) => Promise<StudioReport>;
  readonly storage?: DraftStorage;
  readonly roundStatus?: RoundStatus;
  /** Symbol ids the game has artwork for; null disables the check. */
  readonly knownSymbolIds?: ReadonlySet<string> | null;
  /** Debounces report recomputation (default: 250 ms timer). */
  readonly schedule?: (run: () => void) => () => void;
}

/** Key-order-independent JSON, for comparing configurations. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export const sameConfig = (a: GameConfig, b: GameConfig): boolean =>
  stableJson(a) === stableJson(b);

const defaultSchedule = (run: () => void): (() => void) => {
  const timer = setTimeout(run, 250);
  return () => {
    clearTimeout(timer);
  };
};

const describe = (error: unknown): string =>
  error instanceof ServiceError
    ? `${error.message} (${error.code})`
    : error instanceof Error
      ? error.message
      : String(error);

export class StudioModel {
  private current: StudioState;
  private readonly listeners = new Set<() => void>();
  private readonly options: StudioModelOptions;
  private readonly schedule: (run: () => void) => () => void;
  private cancelReport: (() => void) | null = null;
  private reportSeq = 0;
  private unsubscribeRound: (() => void) | null = null;
  private disposed = false;

  constructor(options: StudioModelOptions, initialDraft: Draft) {
    this.options = options;
    this.schedule = options.schedule ?? defaultSchedule;
    const validation = validateConfig(initialDraft);
    this.current = {
      ready: false,
      draft: initialDraft,
      base: null,
      dirty: false,
      validation,
      issues: validation.issues,
      errorCount: 0,
      warningCount: 0,
      report: { status: "none" },
      versions: [],
      activeHash: "",
      roundOpen: options.roundStatus?.open ?? false,
      busy: null,
      message: null,
    };
    if (options.roundStatus !== undefined) {
      const status = options.roundStatus;
      this.unsubscribeRound = status.subscribe(() => {
        this.set({ roundOpen: status.open });
      });
    }
  }

  get state(): StudioState {
    return this.current;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposed = true;
    this.cancelReport?.();
    this.unsubscribeRound?.();
    this.listeners.clear();
  }

  /** Loads the version list and the active version; restores a stored draft if there is one. */
  async load(): Promise<void> {
    this.set({ busy: "loading" });
    try {
      const list = await this.options.service.configList();
      const active = await this.options.service.configGet(list.activeHash);
      this.set({ versions: list.versions, activeHash: list.activeHash, base: active });
      const stored = this.options.storage?.load() ?? null;
      const restored = stored === null ? null : importConfig(stored);
      if (restored?.ok === true) {
        this.setDraft(restored.config);
        if (this.current.dirty) this.info("Restored your unsaved draft.");
      } else {
        this.setDraft(active.config);
      }
      this.set({ ready: true, busy: null });
    } catch (error) {
      this.set({
        busy: null,
        message: { tone: "error", text: `Could not load: ${describe(error)}` },
      });
    }
  }

  /** Applies an edit to the draft. */
  edit(change: (draft: Draft) => Draft): void {
    const next = change(this.current.draft);
    if (next !== this.current.draft) this.setDraft(next);
  }

  /** Replaces the draft from imported JSON; on failure the draft is unchanged. */
  importText(text: string): readonly ValidationIssue[] {
    const result = importConfig(text);
    if (!result.ok) {
      this.set({
        message: { tone: "error", text: `Import refused: ${result.issues.length} problem(s).` },
      });
      return result.issues;
    }
    this.setDraft(result.config);
    const errors = this.current.errorCount;
    this.set({
      message:
        errors > 0
          ? { tone: "info", text: `Imported into the draft with ${errors} error(s) to fix.` }
          : { tone: "success", text: "Imported into the draft." },
    });
    return result.issues;
  }

  exportText(): string {
    return exportConfig(this.current.draft);
  }

  /** Discards draft changes, back to the version it is based on. */
  revert(): void {
    if (this.current.base !== null) this.setDraft(this.current.base.config);
  }

  /** Loads a saved version into the draft (restore). */
  async openVersion(hash: string): Promise<void> {
    try {
      const snapshot = await this.options.service.configGet(hash);
      this.set({ base: snapshot });
      this.setDraft(snapshot.config);
      this.info(`Loaded "${snapshot.summary.title}" v${snapshot.summary.version} into the draft.`);
    } catch (error) {
      this.error(`Could not load the version: ${describe(error)}`);
    }
  }

  /** Loads the bundled default configuration into the draft. */
  async restoreDefault(): Promise<void> {
    const bundled = this.current.versions.find((v) => v.source === "bundled");
    if (bundled !== undefined) await this.openVersion(bundled.hash);
  }

  gates(): { save: Gate; activate: Gate } {
    const s = this.current;
    const save: Gate =
      s.busy !== null
        ? { enabled: false, reason: "Busy." }
        : s.errorCount > 0
          ? { enabled: false, reason: `Fix ${s.errorCount} error(s) first.` }
          : !s.dirty
            ? { enabled: false, reason: "No changes to save." }
            : { enabled: true, reason: "Stores the draft as a new version. Does not activate it." };
    const activate: Gate =
      s.busy !== null
        ? { enabled: false, reason: "Busy." }
        : s.base === null
          ? { enabled: false, reason: "Nothing loaded." }
          : s.dirty
            ? {
                enabled: false,
                reason: "Save the draft first: only saved versions can be activated.",
              }
            : s.errorCount > 0
              ? { enabled: false, reason: `Fix ${s.errorCount} error(s) first.` }
              : s.base.summary.hash === s.activeHash
                ? { enabled: false, reason: "This version is already active." }
                : s.report.status !== "ready"
                  ? { enabled: false, reason: "Waiting for the math report." }
                  : s.roundOpen
                    ? { enabled: false, reason: "A round is in progress. Finish it first." }
                    : {
                        enabled: true,
                        reason: "Switches the game to this version for the next round.",
                      };
    return { save, activate };
  }

  async save(): Promise<void> {
    if (!this.gates().save.enabled) return;
    this.set({ busy: "saving" });
    try {
      const draft = this.current.draft;
      const saved = await this.options.service.configSave(draft);
      this.set({ base: { summary: saved.summary, config: draft } });
      this.setDraft(draft);
      await this.refreshVersions();
      this.set({
        busy: null,
        message: { tone: "success", text: `Saved as ${saved.summary.hash.slice(0, 12)}.` },
      });
    } catch (error) {
      this.set({ busy: null });
      this.error(`Save refused: ${describe(error)}`);
    }
  }

  async activate(): Promise<void> {
    const base = this.current.base;
    if (!this.gates().activate.enabled || base === null) return;
    this.set({ busy: "activating" });
    try {
      await this.options.service.configActivate(base.summary.hash);
      await this.refreshVersions();
      this.set({
        busy: null,
        message: {
          tone: "success",
          text: `Activated "${base.summary.title}" v${base.summary.version}. The next round uses it.`,
        },
      });
    } catch (error) {
      this.set({ busy: null });
      this.error(`Activation refused: ${describe(error)}`);
    }
  }

  /** Differences from version `from` to version `to` (hashes), or to the draft when `to` is null. */
  async diff(from: string, to: string | null): Promise<DiffEntry[]> {
    const a = await this.options.service.configGet(from);
    const b = to === null ? this.current.draft : (await this.options.service.configGet(to)).config;
    return diffConfigs(a.config, b);
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private async refreshVersions(): Promise<void> {
    const list = await this.options.service.configList();
    this.set({ versions: list.versions, activeHash: list.activeHash });
  }

  private setDraft(draft: Draft): void {
    const validation = validateConfig(draft);
    const issues = [
      ...validation.issues,
      ...studioIssues(draft, this.options.knownSymbolIds ?? null),
    ];
    const errorCount = issues.filter((i) => i.severity === "error").length;
    const base = this.current.base;
    this.set({
      draft,
      validation,
      issues,
      errorCount,
      warningCount: issues.length - errorCount,
      dirty: base === null ? true : !sameConfig(base.config, draft),
    });
    this.options.storage?.save(exportConfig(draft));
    this.requestReport(validation.ok && errorCount === 0 ? validation.config : null);
  }

  private requestReport(config: ValidatedConfig | null): void {
    this.cancelReport?.();
    this.cancelReport = null;
    const seq = ++this.reportSeq;
    if (config === null) {
      this.set({ report: { status: "none" } });
      return;
    }
    this.set({ report: { status: "pending" } });
    this.cancelReport = this.schedule(() => {
      this.options.computeReport(config).then(
        (report) => {
          if (seq === this.reportSeq) this.set({ report: { status: "ready", report } });
        },
        (error: unknown) => {
          if (seq === this.reportSeq)
            this.set({ report: { status: "failed", message: describe(error) } });
        },
      );
    });
  }

  private info(text: string): void {
    this.set({ message: { tone: "info", text } });
  }

  private error(text: string): void {
    this.set({ message: { tone: "error", text } });
  }

  private set(patch: Partial<StudioState>): void {
    if (this.disposed) return;
    this.current = { ...this.current, ...patch };
    for (const listener of this.listeners) listener();
  }
}
