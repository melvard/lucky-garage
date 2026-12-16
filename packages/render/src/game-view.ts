import {
  Application,
  BlurFilterPass,
  Container,
  Graphics,
  NineSliceSprite,
  Sprite,
  Text,
  TilingSprite,
  UPDATE_PRIORITY,
  WebGLRenderer,
} from "pixi.js";
import type { Texture } from "pixi.js";
import { captureFrame } from "./frame-capture.js";
import type { FrameCapture } from "./frame-capture.js";
import { DrawCallMeter, instrumentDrawCalls } from "./render-stats.js";
import type { RenderStats } from "./render-stats.js";
import { displayBalance } from "@lucky-garage/client";
import type { ControllerSnapshot, Presenter } from "@lucky-garage/client";
import { MANIFEST } from "@lucky-garage/art";
import type {
  GameConfig,
  GameMode,
  Minor,
  Position,
  RoundView,
  SpinRecord,
  SymbolDef,
  SymbolId,
} from "@lucky-garage/domain";
import { cellCentre, computeLayout } from "./layout.js";
import type { Layout, Rect } from "./layout.js";
import { DISPLAY_FONT, TEXT_FONT, chooseAtlasScale, ensureFonts, loadArt } from "./art-assets.js";
import type { ArtAssets } from "./art-assets.js";
import { AudioEngine } from "./audio/engine.js";
import { soundForOutcome } from "./audio/sounds.js";
import type { SoundId } from "./audio/sounds.js";
import { burst, particleAlpha, seedFrom, stepParticles } from "./effects.js";
import type { Particle, ParticleKind } from "./effects.js";
import { PACES, paceFor } from "./pacing.js";
import type { PaceSettings } from "./pacing.js";
import { streakPoints, windStreaks, zoomAbout } from "./wind.js";
import type { WindArea, WindStreak } from "./wind.js";
import { INK, PAPER, drawSymbolTexture } from "./placeholder-art.js";
import {
  credits,
  describeRoundEnd,
  describeSpin,
  winLabel,
  winPresentation,
} from "./presentation-rules.js";
import {
  mod,
  motionBlurStrength,
  positionAt,
  reelSpeed,
  spinDuration,
  travelDistance,
  visibleSymbols,
} from "./reel-motion.js";
import { sampleClip } from "./rig/clip.js";
import { RigMascot } from "./mascot/rig-mascot.js";
import { RiveMascot } from "./mascot/rive-mascot.js";
import { placeMascot } from "./mascot/types.js";
import type { MascotAction, MascotBase, MascotChoice, MascotView } from "./mascot/types.js";
import type { ClipDef } from "./rig/types.js";
import { SYMBOL_CLIPS, isBlinking, symbolClipFor } from "./symbol-clips.js";
import { Timeline, ease } from "./timeline.js";

/**
 * PixiJS game view. Implements the controller's `Presenter`: it animates
 * what the service decided and reports nothing back except player input.
 * All timing comes from the deterministic `Timeline` and clip players,
 * advanced by the Pixi ticker; every duration comes from the pace
 * (normal, turbo, reduced), never from the outcome.
 */

export interface GameViewOptions {
  readonly container: HTMLElement;
  readonly reducedMotion: boolean;
  readonly muted?: boolean;
  /** `rive` (default): Sparky, falling back to the rig mascot if Rive cannot load; `rig`: Sprocket (ADR-0059). */
  readonly mascot?: MascotChoice;
  readonly onSpin: () => void;
  readonly onBet: (direction: -1 | 1) => void;
  readonly onAutoplay?: () => void;
  readonly onTurbo?: () => void;
  readonly onMute?: () => void;
  /** Text for the screen-reader live region. */
  readonly onAnnounce?: (text: string) => void;
  /** Count WebGL draw calls per frame for the inspector (ADR-0061). Default off. */
  readonly measureDrawCalls?: boolean;
}

/** Size of the fallback tiles drawn for symbol ids without authored art. */
const TEXTURE_SIZE = { width: 250, height: 220 };
/** The nine-slice reel frame is drawn at this scale; its paper window (FRAME_WINDOW px into the art) lines up with the reels. */
const FRAME_SCALE = 0.75;
const FRAME_WINDOW = 46;
const GRAIN_ALPHA = 0.22;
const LINE_COLOURS = [0xe74c3c, 0x27ae60, 0x2980b9, 0x8e44ad, 0xd35400, 0x16a085, 0xc0392b];
const ROWS = 3;
const REELS = 5;
/** Default autoplay run started by the AUTO button. */
export const AUTOPLAY_BUTTON_COUNT = 10;
const MAX_PARTICLES = 80;
/** Free-spin ("ultimate") mode, ADR-0064: dusk over the garage, gold light around the reels. */
const NIGHT = 0x2a1458;
const NIGHT_ALPHA = 0.45;
const GOLD = 0xf1c40f;
/** Push-in on the reels at the height of the intro gust. */
const INTRO_ZOOM = 0.14;
/** Breeze that keeps circling during free spins (a constant, whatever the spins show). */
const AMBIENT_WIND = 0.3;
const WIND_STREAKS = 16;
/** The breeze fades out over this long once a spin starts. */
const WIND_FADE_MS = 250;

interface Button {
  readonly root: Container;
  readonly bg: Graphics;
  readonly label: Text;
  readonly width: number;
  readonly height: number;
  readonly colour: number;
  enabled: boolean;
}

/** One reel cell: `body` takes the win clip transform, `fitted` scales the art into the cell. */
interface Cell {
  readonly root: Container;
  readonly body: Container;
  readonly fitted: Container;
  readonly sprite: Sprite;
  readonly lids: Graphics;
  symbolId: string | null;
  /** Row currently shown (-1…3), set when the reel is drawn. */
  row: number;
}

interface SymbolAnimation {
  readonly cell: Cell;
  readonly clip: ClipDef;
  readonly start: number;
}

interface LiveParticle {
  readonly particle: Particle;
  readonly sprite: Sprite;
}

interface Scene {
  readonly root: Container;
  readonly title: Text;
  readonly tagline: Text;
  /** Free-spin mode layers: dusk tint over the wall, gold frame light, wind streaks. */
  readonly night: Graphics;
  readonly glow: Graphics;
  readonly wind: Graphics;
  readonly cells: Cell[][];
  /** One container per reel, so each can carry its own motion blur. */
  readonly reelLayers: Container[];
  readonly reelBlurs: BlurFilterPass[];
  readonly lines: Graphics;
  /** Sticky wilds held in place over their cells (ADR-0060). */
  readonly held: Container;
  readonly fx: Container;
  readonly banner: Container;
  readonly bannerTitle: Text;
  readonly bannerText: Text;
  readonly balance: Text;
  readonly bet: Text;
  readonly win: Text;
  readonly feature: Text;
  readonly spin: Button;
  readonly betDown: Button;
  readonly betUp: Button;
  readonly turbo: Button;
  readonly auto: Button;
  readonly mute: Button;
}

const SYMBOL_EYES: Readonly<
  Record<string, { readonly eyes: readonly (readonly number[])[]; readonly lid: string }>
> = MANIFEST.symbolEyes;

export class GameView implements Presenter {
  readonly timeline = new Timeline();
  private layout: Layout;
  private scene: Scene | null = null;
  private config: GameConfig | null = null;
  private art: ArtAssets | null = null;
  private textures = new Map<SymbolId, Texture>();
  /** Fallback textures this view drew itself (atlas textures belong to `art`). */
  private ownTextures: Texture[] = [];
  private mode: GameMode = "base";
  private positions = [0, 0, 0, 0, 0];
  private snapshot: ControllerSnapshot | null = null;
  private winText = "";
  private highlighted: SpinRecord | null = null;
  /** Cells shown as held wilds; changed only once the reels have stopped. */
  private heldCells: readonly Position[] = [];
  private lineProgress = 1;
  private bannerVisible = false;
  private destroyed = false;
  /** Set by pause(); a mascot that arrives later (Sparky loads asynchronously) starts paused too. */
  private paused = false;
  private turbo = false;
  private spinning = false;
  /** Animation clock (ms), advanced with the timeline. */
  private animTime = 0;
  /** The rig mascot until (and unless) Sparky's Rive file has loaded. */
  private mascot: MascotView;
  private mascotBase: MascotBase = "idle";
  private symbolAnims: SymbolAnimation[] = [];
  private particles: LiveParticle[] = [];
  private readonly audio: AudioEngine;
  /** 0 = daylight garage, 1 = full free-spin look; tweened in and out, kept across scene rebuilds. */
  private ultimateLevel = 0;
  /** Strength of the wind streaks, 0…1. */
  private windLevel = 0;
  /** Camera push-in (1 = none). */
  private zoom = 1;
  /** The breeze is dying down because a spin has started. */
  private windFading = false;
  /** Free-spin intro started as the trigger landed; presentFeatureIntro waits for it. */
  private introRun: Promise<void> | null = null;
  private readonly streaks: readonly WindStreak[] = windStreaks(0x5eed_0064, WIND_STREAKS);
  /** Whether the title currently uses the free-spin colours (changed only when it flips). */
  private titleNight = false;

  private constructor(
    private readonly app: Application,
    private readonly options: GameViewOptions,
  ) {
    this.layout = computeLayout(options.container.clientWidth, options.container.clientHeight);
    this.mascot = new RigMascot(options.reducedMotion);
    this.audio = new AudioEngine(options.muted ?? false);
    app.ticker.add((ticker) => {
      this.tick(ticker.deltaMS);
    });
    if (options.measureDrawCalls === true) this.startDrawCallMeter();
  }

  private drawCalls: DrawCallMeter | null = null;
  private stopDrawCalls: (() => void) | null = null;

  /** Wraps the WebGL context's draw methods; a frame ends after Pixi renders it. */
  private startDrawCallMeter(): void {
    const renderer = this.app.renderer;
    if (!(renderer instanceof WebGLRenderer)) return;
    const meter = new DrawCallMeter();
    const uninstall = instrumentDrawCalls(renderer.gl, () => {
      meter.draw();
    });
    const endFrame = (): void => {
      meter.endFrame();
    };
    // Pixi renders at LOW priority; UTILITY runs after it in the same tick.
    this.app.ticker.add(endFrame, undefined, UPDATE_PRIORITY.UTILITY);
    this.drawCalls = meter;
    this.stopDrawCalls = () => {
      this.app.ticker.remove(endFrame);
      uninstall();
    };
  }

  /**
   * Renders one frame now and records every draw call with a preview after
   * each (ADR-0062). Null when destroyed or not on WebGL.
   */
  captureFrame(): FrameCapture | null {
    const renderer = this.app.renderer;
    if (this.destroyed || !(renderer instanceof WebGLRenderer)) return null;
    const capture = captureFrame(renderer.gl, () => {
      this.app.render();
    });
    // The capture's own render is not one of the game's frames.
    this.drawCalls?.discard();
    return capture;
  }

  /** Draw calls per frame, or null when not measured (demo mode, or not WebGL). */
  renderStats(): RenderStats | null {
    return this.drawCalls?.stats("webgl") ?? null;
  }

  static async create(options: GameViewOptions): Promise<GameView> {
    const app = new Application();
    await app.init({
      width: Math.max(1, options.container.clientWidth),
      height: Math.max(1, options.container.clientHeight),
      background: PAPER,
      antialias: true,
      resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
      autoDensity: true,
      preference: "webgl",
    });
    app.canvas.setAttribute("aria-hidden", "true");
    app.canvas.style.display = "block";
    options.container.appendChild(app.canvas);
    return new GameView(app, options);
  }

  get reducedMotion(): boolean {
    return this.options.reducedMotion;
  }

  get isTurbo(): boolean {
    return this.turbo;
  }

  get muted(): boolean {
    return this.audio.isMuted;
  }

  private get pace(): PaceSettings {
    return PACES[paceFor(this.options.reducedMotion, this.turbo)];
  }

  // ── Player-facing settings ───────────────────────────────────────────────

  setTurbo(on: boolean): void {
    this.turbo = on;
    this.refreshHud();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    if (!muted) this.audio.unlock();
    this.refreshHud();
  }

  /** Call from a user gesture so audio may start (browser autoplay policy). */
  unlockAudio(): void {
    this.audio.unlock();
  }

  // ── Presenter ────────────────────────────────────────────────────────────

  async loadAssets(): Promise<void> {
    if (this.art !== null) return;
    const scale = chooseAtlasScale(this.app.renderer.resolution * this.layout.scale);
    // Sparky loads alongside, but the game does not wait for him: the
    // mascot's slot stays empty until Rive is ready, or shows the rig
    // mascot if Rive cannot load (no flash of one mascot replacing the other).
    const sparky = this.loadSparky();
    const [art] = await Promise.all([loadArt(scale), ensureFonts()]);
    if (this.destroyed) {
      art.destroy();
      void sparky.then((mascot) => mascot?.destroy());
      return;
    }
    this.art = art;
    if (this.config !== null) this.setConfig(this.config);
    void sparky.then((mascot) => {
      if (this.destroyed) mascot?.destroy();
      else if (mascot !== null) this.replaceMascot(mascot);
      else if (this.mascot instanceof RigMascot) this.mascot.attachArt((id) => art.frame(id));
    });
  }

  async presentSpin(spin: SpinRecord, round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null || this.destroyed) return;
    const pace = this.pace;
    this.clearWinDisplay();
    this.setMode(spin.mode);
    // The wilds held for this spin stay in place while the reels move under them.
    this.setHeld(spin.mode === "free" ? (spin.sticky ?? []) : []);
    this.spinning = true;
    // The free-spin breeze stops while reels move (it never runs during a spin).
    if (this.windLevel > 0) this.windFading = true;
    this.setMascotBase("spin");
    this.sound("spinStart");
    const strips = config.reelSets[spin.mode];
    await Promise.all(
      strips.map(async (strip, reel) => {
        const from = this.positions[reel] ?? 0;
        const target = spin.stops[reel] ?? 0;
        const distance = travelDistance(from, target, strip.length, pace.reel.minSymbols);
        const duration = spinDuration(reel, pace.reel);
        const easing = pace.motion ? ease.outBack : ease.outCubic;
        await this.timeline.tween(
          duration,
          // Raw progress (linear timeline), eased here so the speed can be measured too.
          (t) => {
            this.positions[reel] = positionAt(from, distance, easing(t));
            this.drawReel(reel);
            // Motion blur from the reel's speed alone (ADR-0058); none with reduced motion.
            if (pace.motion) this.setReelBlur(reel, reelSpeed(easing, t, distance, duration), t);
          },
        );
        this.setReelBlur(reel, 0, 1);
        this.sound("reelStop");
      }),
    );
    // Land exactly on the authoritative stops.
    spin.stops.forEach((stop, reel) => {
      this.positions[reel] = stop;
    });
    this.drawAllReels();
    this.spinning = false;
    this.setMascotBase("idle");
    // Wilds that just landed join the held ones, now that the reels show them.
    if (spin.mode === "free") this.setHeld(round.feature?.sticky ?? spin.sticky ?? []);
    // A trigger has landed and every reel has stopped: the push-in and gust
    // start now, alongside the scatter highlight (ADR-0064).
    if (spin.mode === "base" && spin.scatter.count >= config.features.freeSpins.triggerCount) {
      const run = this.enterUltimate();
      run.catch(() => undefined); // awaited (and its cancellation seen) in presentFeatureIntro
      this.introRun = run;
    }

    const hasWin = spin.lineWins.length > 0 || spin.scatter.count >= 3;
    if (spin.winCoins > 0) this.winText = `Spin win ${credits(spin.win, config)}`;
    this.refreshHud();
    this.options.onAnnounce?.(describeSpin(spin, round, config));
    if (hasWin) {
      this.highlighted = spin;
      this.animateWinningSymbols(spin, config);
      if (spin.mode === "free" && spin.winCoins > 0) this.sound("win");
      await this.timeline.tween(pace.lineDrawMs, (t) => {
        this.lineProgress = t;
        this.drawLines();
      });
    }
    await this.timeline.wait(hasWin ? pace.winHoldMs : pace.noWinHoldMs);
  }

  async presentFeatureIntro(round: RoundView, resumed: boolean): Promise<void> {
    const multiplier =
      round.spins[1]?.multiplier ?? this.config?.features.freeSpins.multiplier ?? 1;
    const awarded = round.feature?.awarded ?? 0;
    this.options.onAnnounce?.(
      `${resumed ? "Resuming free spins" : "Free spins"}: ${awarded} spins, all wins times ${multiplier}.`,
    );
    // The reels have stopped and the trigger is shown: the garage turns into
    // free-spin mode with a push-in and a gust of wind (ADR-0064).
    const early = this.introRun;
    this.introRun = null;
    await (early ?? this.enterUltimate());
    this.sound("featureIntro");
    this.mascot.play("featureIntro");
    // A resumed feature shows the wilds it was holding when it was interrupted.
    this.setHeld(resumed ? (round.feature?.sticky ?? []) : []);
    this.bannerBurst(seedFrom(`${round.id}:intro`));
    await this.showBanner(
      resumed ? "FREE SPINS RESUMED" : "FREE SPINS",
      `${awarded} spins · all wins ×${multiplier}`,
    );
  }

  async presentFeatureOutro(round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null) return;
    const featureWin = round.spins.slice(1).reduce((sum, s) => sum + s.win, 0n) as Minor;
    const text = (amount: Minor) => `Feature win ${credits(amount, config)}`;
    this.options.onAnnounce?.(`Free spins complete. ${text(featureWin)} credits.`);
    this.sound("featureOutro");
    this.mascot.play("featureOutro");
    this.setHeld([]);
    // Counts up to the exact amount; the last frame always shows the total.
    const countUp = (t: number) => {
      if (this.scene === null) return;
      const shown = t >= 1 ? featureWin : (BigInt(Math.floor(Number(featureWin) * t)) as Minor);
      this.scene.bannerText.text = text(shown);
    };
    await this.showBanner("FEATURE COMPLETE", text(0n as Minor), countUp);
    await this.leaveUltimate();
  }

  /** Free-spin intro: push in on the reels while a gust circles the screen, then dusk falls. */
  private async enterUltimate(): Promise<void> {
    const pace = this.pace;
    this.sound("featureWind");
    if (!pace.motion || pace.introMs <= 0) {
      this.ultimateLevel = 1;
      this.windLevel = 0;
      this.applyAtmosphere();
      return;
    }
    const startLevel = this.ultimateLevel;
    await this.timeline.tween(pace.introMs, (t) => {
      const bump = Math.sin(Math.PI * t);
      this.zoom = 1 + INTRO_ZOOM * ease.inOutSine(bump);
      this.windLevel = AMBIENT_WIND + (1 - AMBIENT_WIND) * Math.sqrt(bump);
      const fall = Math.min(1, Math.max(0, (t - 0.3) / 0.45));
      this.ultimateLevel = startLevel + (1 - startLevel) * ease.inOutSine(fall);
      this.applyAtmosphere();
    });
    this.zoom = 1;
    this.windLevel = AMBIENT_WIND;
    this.windFading = false;
    this.ultimateLevel = 1;
    this.applyAtmosphere();
  }

  /** After the feature total: the breeze dies down and daylight returns. */
  private async leaveUltimate(): Promise<void> {
    const pace = this.pace;
    if (!pace.motion) {
      this.ultimateLevel = 0;
      this.windLevel = 0;
      this.applyAtmosphere();
      return;
    }
    const level = this.ultimateLevel;
    const wind = this.windLevel;
    await this.timeline.tween(pace.fadeMs * 2.4, (t) => {
      this.ultimateLevel = level * (1 - t);
      this.windLevel = wind * (1 - t);
      this.applyAtmosphere();
    });
    this.ultimateLevel = 0;
    this.windLevel = 0;
    this.applyAtmosphere();
  }

  /** The whole canvas in logical coordinates, letterbox included. */
  private viewRect(): WindArea {
    const L = this.layout;
    return {
      x: -L.offsetX / L.scale,
      y: -L.offsetY / L.scale,
      width: this.app.screen.width / L.scale,
      height: this.app.screen.height / L.scale,
    };
  }

  /** Applies camera, dusk tint, frame light and title colours for the current levels. */
  private applyAtmosphere(): void {
    const scene = this.scene;
    if (scene === null) return;
    const L = this.layout;
    const camera = zoomAbout(
      { scale: L.scale, x: L.offsetX, y: L.offsetY },
      { x: L.reels.x + L.reels.width / 2, y: L.reels.y + L.reels.height / 2 },
      this.zoom,
    );
    scene.root.scale.set(camera.scale);
    scene.root.position.set(camera.x, camera.y);
    const level = this.ultimateLevel;
    scene.night.alpha = NIGHT_ALPHA * level;
    scene.night.visible = level > 0;
    const pulse = this.pace.motion ? 0.7 + 0.3 * Math.sin(this.animTime / 320) : 1;
    scene.glow.alpha = level * pulse;
    scene.glow.visible = level > 0;
    const night = level > 0.5;
    if (night !== this.titleNight) {
      this.titleNight = night;
      this.styleTitle(scene);
    }
    if (this.windLevel <= 0.01 || !this.pace.motion) {
      if (scene.wind.visible) scene.wind.clear();
      scene.wind.visible = false;
    } else {
      scene.wind.visible = true;
      this.drawWind(scene.wind);
    }
  }

  private styleTitle(scene: Scene): void {
    scene.title.style.fill = this.titleNight ? GOLD : INK;
    scene.title.style.stroke = this.titleNight ? { color: INK, width: 8 } : { width: 0 };
    scene.tagline.style.fill = this.titleNight ? PAPER : INK;
  }

  /** Cartoon wind: ink-edged cream strokes that taper from head to tail. */
  private drawWind(g: Graphics): void {
    g.clear();
    const area = this.viewRect();
    const level = this.windLevel;
    const visible = Math.max(5, Math.ceil(this.streaks.length * level));
    for (const streak of this.streaks.slice(0, visible)) {
      const points = streakPoints(streak, area, this.animTime);
      const third = Math.floor(points.length / 3);
      for (let part = 0; part < 3; part += 1) {
        const piece = points.slice(
          part * third,
          part === 2 ? points.length : (part + 1) * third + 1,
        );
        const first = piece[0];
        if (first === undefined) continue;
        const width = streak.width * (1 - part * 0.3);
        const alpha = level * (1 - part * 0.3);
        for (const [w, color, a] of [
          [width + 5, INK, alpha * 0.55],
          [width, PAPER, alpha],
        ] as const) {
          g.moveTo(first.x, first.y);
          for (const p of piece.slice(1)) g.lineTo(p.x, p.y);
          g.stroke({ width: w, color, alpha: a, cap: "round", join: "round" });
        }
      }
    }
  }

  async presentRoundEnd(round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null) return;
    const kind = winPresentation(round.winCoins, round.stakeCoins);
    this.winText = winLabel(kind, credits(round.win, config));
    this.refreshHud();
    this.options.onAnnounce?.(describeRoundEnd(round, config));
    const sound = soundForOutcome(kind);
    if (sound !== null) this.sound(sound);
    const reaction: Record<typeof kind, MascotAction | null> = {
      none: null,
      returned: "nod",
      win: "win",
      big: "bigWin",
    };
    const clip = reaction[kind];
    if (clip !== null) this.mascot.play(clip);
    const scene = this.scene;
    const pace = this.pace;
    if (kind === "big" && pace.motion) this.coinShower(seedFrom(round.id));
    if (kind === "big" && scene !== null && pace.motion) {
      await this.timeline.tween(
        700,
        (t) => scene.win.scale.set(1 + 0.25 * Math.sin(Math.PI * t)),
        ease.inOutSine,
      );
    }
    await this.timeline.wait(kind === "none" ? 0 : 250);
  }

  // ── State and input ──────────────────────────────────────────────────────

  update(snapshot: ControllerSnapshot): void {
    if (this.destroyed) return;
    const previous = this.snapshot;
    this.snapshot = snapshot;
    const config = snapshot.config?.config ?? null;
    if (config !== null && snapshot.config?.summary.hash !== previous?.config?.summary.hash) {
      this.setConfig(config);
    }
    if (snapshot.state === "REQUESTING") {
      this.winText = "";
      this.clearWinDisplay();
    }
    this.refreshHud();
  }

  resize(width: number, height: number): void {
    if (this.destroyed) return;
    this.app.renderer.resize(Math.max(1, width), Math.max(1, height));
    this.layout = computeLayout(width, height);
    this.buildScene();
  }

  pause(): void {
    this.paused = true;
    this.app.ticker.stop();
    this.mascot.pause();
  }

  resume(): void {
    this.paused = false;
    this.app.ticker.start();
    this.mascot.resume();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.timeline.cancelAll();
    this.mascot.destroy();
    this.audio.destroy();
    this.destroyScene();
    this.particles = [];
    this.symbolAnims = [];
    this.stopDrawCalls?.();
    this.stopDrawCalls = null;
    this.drawCalls = null;
    this.app.destroy({ removeView: true }, { children: true });
    this.destroyOwnTextures();
    this.textures.clear();
    this.art?.destroy();
    this.art = null;
  }

  // ── Frame update ─────────────────────────────────────────────────────────

  private tick(dt: number): void {
    this.timeline.advance(dt);
    if (!(dt > 0)) return;
    this.animTime += dt;
    this.mascot.advance(dt);
    const scene = this.scene;
    if (scene === null) return;
    this.updateSymbolAnimations();
    this.updateBlinks(scene);
    this.updateParticles(dt);
    if (this.windFading) {
      this.windLevel = Math.max(0, this.windLevel - dt / WIND_FADE_MS);
      if (this.windLevel === 0) this.windFading = false;
    }
    if (this.ultimateLevel > 0 || this.windLevel > 0 || this.windFading) this.applyAtmosphere();
  }

  private updateSymbolAnimations(): void {
    if (this.symbolAnims.length === 0) return;
    this.symbolAnims = this.symbolAnims.filter((a) => {
      const elapsed = this.animTime - a.start;
      const done = elapsed >= a.clip.duration;
      const pose = sampleClip(a.clip, Math.min(elapsed, a.clip.duration)).get("body") ?? {};
      a.cell.body.position.set(pose.x ?? 0, pose.y ?? 0);
      a.cell.body.rotation = pose.rotation ?? 0;
      a.cell.body.scale.set(pose.scaleX ?? 1, pose.scaleY ?? 1);
      return !done;
    });
  }

  private updateBlinks(scene: Scene): void {
    const blinking = this.pace.motion && !this.spinning;
    scene.cells.forEach((cells, reel) => {
      for (const cell of cells) {
        cell.lids.visible =
          blinking && cell.row >= 0 && cell.row < ROWS && isBlinking(reel, cell.row, this.animTime);
      }
    });
  }

  private updateParticles(dt: number): void {
    if (this.particles.length === 0) return;
    const alive = new Set(
      stepParticles(
        this.particles.map((p) => p.particle),
        dt,
      ),
    );
    this.particles = this.particles.filter(({ particle, sprite }) => {
      if (!alive.has(particle)) {
        sprite.destroy();
        return false;
      }
      sprite.position.set(particle.x, particle.y);
      sprite.rotation = particle.rotation;
      sprite.alpha = particleAlpha(particle);
      return true;
    });
  }

  // ── Effects ──────────────────────────────────────────────────────────────

  private sound(id: SoundId): void {
    this.audio.play(id);
  }

  private spawn(particles: Particle[]): void {
    const scene = this.scene;
    const art = this.art;
    if (scene === null || art === null || !this.pace.motion) return;
    const room = MAX_PARTICLES - this.particles.length;
    for (const particle of particles.slice(0, Math.max(0, room))) {
      const texture = art.frame(particle.kind === "coin" ? "fx/coin" : "fx/star");
      if (texture === undefined) continue;
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.scale.set(particle.scale);
      sprite.position.set(particle.x, particle.y);
      scene.fx.addChild(sprite);
      this.particles.push({ particle, sprite });
    }
  }

  private sparkle(
    seed: number,
    x: number,
    y: number,
    count: number,
    kind: ParticleKind = "star",
  ): void {
    this.spawn(
      burst(seed, { kind, count, x, y, speed: [180, 420], angle: [-Math.PI, 0], life: [450, 800] }),
    );
  }

  private coinShower(seed: number): void {
    const L = this.layout;
    const parts: Particle[] = [];
    for (let i = 0; i < 5; i += 1) {
      parts.push(
        ...burst(seed + i, {
          kind: "coin",
          count: 9,
          x: L.reels.x + (i + 0.5) * L.cell.width,
          y: L.reels.y + L.reels.height,
          speed: [700, 1100],
          angle: [-Math.PI * 0.62, -Math.PI * 0.38],
          life: [1100, 1500],
        }),
      );
    }
    this.spawn(parts);
  }

  private bannerBurst(seed: number): void {
    const b = this.layout.banner;
    this.sparkle(seed, b.x + b.width * 0.15, b.y + b.height / 2, 8);
    this.sparkle(seed + 1, b.x + b.width * 0.85, b.y + b.height / 2, 8);
  }

  private animateWinningSymbols(spin: SpinRecord, config: GameConfig): void {
    const scene = this.scene;
    if (scene === null) return;
    const positions = new Map<string, readonly [number, number]>();
    for (const w of spin.lineWins) for (const p of w.positions) positions.set(`${p[0]}:${p[1]}`, p);
    if (spin.scatter.count >= 3)
      for (const p of spin.scatter.positions) positions.set(`${p[0]}:${p[1]}`, p);
    const seed = seedFrom(`${spin.index}:${spin.stops.join(",")}`);
    let i = 0;
    for (const [reel, row] of positions.values()) {
      const cell = scene.cells[reel]?.find((c) => c.row === row);
      const id = spin.window[reel]?.[row];
      const symbol = config.symbols.find((s) => s.id === id);
      if (cell === undefined || symbol === undefined) continue;
      if (this.pace.motion) {
        this.symbolAnims = this.symbolAnims.filter((a) => a.cell !== cell);
        this.symbolAnims.push({
          cell,
          clip: SYMBOL_CLIPS[symbolClipFor(symbol.kind, symbol.tier)],
          start: this.animTime,
        });
      }
      const { x, y } = cellCentre(this.layout, reel, row);
      this.sparkle(seed + i, x, y - this.layout.cell.height * 0.2, 4);
      i += 1;
    }
  }

  private clearWinDisplay(): void {
    this.highlighted = null;
    this.lineProgress = 1;
    for (const a of this.symbolAnims) {
      a.cell.body.position.set(0, 0);
      a.cell.body.rotation = 0;
      a.cell.body.scale.set(1);
    }
    this.symbolAnims = [];
    this.drawLines();
  }

  // ── Scene ────────────────────────────────────────────────────────────────

  private destroyScene(): void {
    const scene = this.scene;
    if (scene === null) return;
    // The mascot outlives scenes (it is rebuilt on resize); only detach it.
    this.mascot.root.removeFromParent();
    scene.root.destroy({ children: true });
    // Filters are not owned by their containers.
    for (const blur of scene.reelBlurs) blur.destroy();
    this.scene = null;
  }

  private destroyOwnTextures(): void {
    for (const texture of this.ownTextures) texture.destroy(true);
    this.ownTextures = [];
  }

  private setConfig(config: GameConfig): void {
    this.config = config;
    this.destroyScene();
    this.destroyOwnTextures();
    this.textures = new Map(
      config.symbols.map((s) => {
        const authored = this.art?.symbol(s.id);
        if (authored !== undefined) return [s.id, authored];
        const fallback = drawSymbolTexture(this.app.renderer, s, TEXTURE_SIZE);
        this.ownTextures.push(fallback);
        return [s.id, fallback];
      }),
    );
    this.mode = "base";
    this.positions = [0, 0, 0, 0, 0];
    this.buildScene();
  }

  private setMode(mode: GameMode): void {
    if (mode === this.mode || this.config === null) return;
    this.mode = mode;
    const strips = this.config.reelSets[mode];
    this.positions = this.positions.map((p, reel) => mod(Math.round(p), strips[reel]?.length ?? 1));
    this.drawAllReels();
  }

  private buildScene(): void {
    this.destroyScene();
    for (const { sprite } of this.particles) sprite.destroy();
    this.particles = [];
    this.symbolAnims = [];
    if (this.config === null) return;
    const L = this.layout;
    const root = new Container();
    root.scale.set(L.scale);
    root.position.set(L.offsetX, L.offsetY);

    const background = this.buildBackground();
    const title = text(
      "LUCKY GARAGE",
      L.orientation === "landscape" ? 84 : 110,
      INK,
      "400",
      DISPLAY_FONT,
    );
    title.anchor.set(0.5, 0);
    title.position.set(L.title.x + L.title.width / 2, L.title.y);
    const tagline = text("Fictional credits · no monetary value", 30, INK, "700");
    tagline.anchor.set(0.5, 0);
    tagline.position.set(
      L.title.x + L.title.width / 2,
      L.title.y + (L.orientation === "landscape" ? 90 : 130),
    );

    const view = this.viewRect();
    const night = new Graphics().rect(view.x, view.y, view.width, view.height).fill(NIGHT);
    const pad = 10;
    const glow = new Graphics()
      .roundRect(
        L.reels.x - pad,
        L.reels.y - pad,
        L.reels.width + 2 * pad,
        L.reels.height + 2 * pad,
        34,
      )
      .stroke({ width: 30, color: GOLD, alpha: 0.25 })
      .roundRect(
        L.reels.x - pad,
        L.reels.y - pad,
        L.reels.width + 2 * pad,
        L.reels.height + 2 * pad,
        34,
      )
      .stroke({ width: 10, color: GOLD });
    const wind = new Graphics();

    const frame = this.buildFrame(L.reels);
    const reelsLayer = new Container();
    const mask = new Graphics()
      .rect(L.reels.x, L.reels.y, L.reels.width, L.reels.height)
      .fill(0xffffff);
    reelsLayer.mask = mask;
    const reelLayers = Array.from({ length: REELS }, () => reelsLayer.addChild(new Container()));
    // Vertical only, one pass set per reel; attached only while that reel moves fast.
    const reelBlurs = reelLayers.map(
      () =>
        new BlurFilterPass({ horizontal: false, strength: 0, quality: 4, resolution: "inherit" }),
    );
    const cells = reelLayers.map((layer) =>
      Array.from({ length: ROWS + 1 }, () => {
        const cell = makeCell();
        layer.addChild(cell.root);
        return cell;
      }),
    );
    const lines = new Graphics();
    const held = new Container();
    const fx = new Container();

    const banner = new Container();
    const bannerBg = new Graphics()
      .roundRect(-L.banner.width / 2, -L.banner.height / 2, L.banner.width, L.banner.height, 30)
      .fill({ color: INK, alpha: 0.9 })
      .stroke({ width: 8, color: 0xf1c40f });
    const bannerTitle = text("", 76, 0xf1c40f, "400", DISPLAY_FONT);
    bannerTitle.anchor.set(0.5);
    bannerTitle.position.set(0, -35);
    const bannerText = text("", 44, PAPER, "700");
    bannerText.anchor.set(0.5);
    bannerText.position.set(0, 50);
    banner.addChild(bannerBg, bannerTitle, bannerText);
    banner.position.set(L.banner.x + L.banner.width / 2, L.banner.y + L.banner.height / 2);
    banner.visible = this.bannerVisible;

    const hud = this.buildHud(L.hud);
    const mascot = this.buildMascot();
    // Portrait shrinks most on phones: 128 logical px stay ≥ 44 CSS px at 375 px wide.
    const muteSize = L.orientation === "landscape" ? 76 : 128;
    const mute = button("", muteSize, muteSize, 0x5d6d7e, () => {
      this.click();
      this.options.onMute?.();
    });
    // Landscape: top-right corner. Portrait: inside the HUD's top-right corner (the title fills the top).
    if (L.orientation === "landscape") mute.root.position.set(L.width - muteSize - 24, 24);
    else mute.root.position.set(L.hud.x + L.hud.width - muteSize - 24, L.hud.y + 24);
    root.addChild(
      background,
      night,
      title,
      tagline,
      frame.under,
      reelsLayer,
      mask,
      held,
      frame.over,
      glow,
      lines,
      hud.container,
      ...(mascot ? [mascot] : []),
      mute.root,
      wind,
      fx,
      banner,
    );
    this.app.stage.removeChildren();
    this.app.stage.addChild(root);
    this.scene = {
      root,
      title,
      tagline,
      night,
      glow,
      wind,
      cells,
      reelLayers,
      reelBlurs,
      lines,
      held,
      fx,
      banner,
      bannerTitle,
      bannerText,
      mute,
      ...hud.parts,
    };
    this.drawAllReels();
    this.drawHeld();
    this.drawLines();
    this.refreshHud();
    if (this.titleNight) this.styleTitle(this.scene);
    this.applyAtmosphere();
  }

  private buildBackground(): Container {
    const L = this.layout;
    const background = new Container();
    const art = this.art;
    if (art === null) {
      background.addChild(new Graphics().rect(0, 0, L.width, L.height).fill({ color: PAPER }));
      return background;
    }
    // Cover the whole canvas, including the letterbox around the logical stage.
    const view = {
      x: -L.offsetX / L.scale,
      y: -L.offsetY / L.scale,
      width: this.app.screen.width / L.scale,
      height: this.app.screen.height / L.scale,
    };
    const cover = Math.max(view.width / L.width, view.height / L.height);
    const wall = new Sprite(art.background[L.orientation]);
    wall.setSize(L.width * cover, L.height * cover);
    wall.position.set(
      view.x + (view.width - wall.width) / 2,
      view.y + (view.height - wall.height) / 2,
    );
    const grain = new TilingSprite({ texture: art.grain, ...view });
    grain.alpha = GRAIN_ALPHA;
    background.addChild(wall, grain);
    return background;
  }

  /** Sparky in Rive, or null (rig mascot) when chosen or when Rive cannot load. */
  private async loadSparky(): Promise<RiveMascot | null> {
    if (this.options.mascot === "rig") return null;
    try {
      return await RiveMascot.load({ reducedMotion: this.options.reducedMotion });
    } catch (error) {
      console.warn("Sparky (Rive) is unavailable; showing the rig mascot.", error);
      return null;
    }
  }

  private replaceMascot(next: MascotView): void {
    const previous = this.mascot;
    this.mascot = next;
    // Rive starts rendering on load; keep it still while the game is paused
    // (for example when the page opens on the platform's Lab or Studio).
    if (this.paused) next.pause();
    next.setBase(this.mascotBase);
    // Take the previous mascot's place in the current scene, if one is shown.
    const parent = previous.root.parent;
    if (parent !== null) {
      parent.addChildAt(next.root, parent.getChildIndex(previous.root));
      placeMascot(next, this.layout.mascot);
    }
    previous.destroy();
  }

  private setMascotBase(base: MascotBase): void {
    this.mascotBase = base;
    this.mascot.setBase(base);
  }

  /** The mascot's display object, placed for this layout; none before the art has loaded. */
  private buildMascot(): Container | null {
    if (this.art === null) return null;
    placeMascot(this.mascot, this.layout.mascot);
    return this.mascot.root;
  }

  /**
   * Reel frame: `under` (the reel backing) goes below the reels, `over` (the
   * nine-slice frame from the atlas) above them, so the frame's inner ink line
   * overlaps the reel edge. Before the art has loaded, a plain panel.
   */
  private buildFrame(reels: Rect): { under: Container; over: Container } {
    const art = this.art;
    if (art === null) {
      const panel = new Graphics()
        .roundRect(reels.x - 24, reels.y - 24, reels.width + 48, reels.height + 48, 36)
        .fill({ color: PAPER })
        .stroke({ width: 10, color: INK });
      return { under: panel, over: new Container() };
    }
    const backing = new Graphics()
      .rect(reels.x - 8, reels.y - 8, reels.width + 16, reels.height + 16)
      .fill({ color: PAPER });
    const { border } = MANIFEST.frame;
    const inset = FRAME_WINDOW * FRAME_SCALE;
    const frame = new NineSliceSprite({
      texture: art.reelFrame,
      leftWidth: border,
      rightWidth: border,
      topHeight: border,
      bottomHeight: border,
      width: (reels.width + 2 * inset) / FRAME_SCALE,
      height: (reels.height + 2 * inset) / FRAME_SCALE,
    });
    frame.scale.set(FRAME_SCALE);
    frame.position.set(reels.x - inset, reels.y - inset);
    return { under: backing, over: frame };
  }

  private buildHud(area: Rect) {
    const container = new Container();
    const landscape = this.layout.orientation === "landscape";
    const panel = new Graphics()
      .roundRect(area.x, area.y, area.width, area.height, 30)
      .fill({ color: 0xe8dcc0 })
      .stroke({ width: 6, color: INK });
    container.addChild(panel);

    const field = (label: string, x: number, y: number) => {
      const caption = text(label, 28, 0x6e5d48, "700");
      caption.position.set(x, y);
      const value = text("—", 48, INK, "700");
      value.position.set(x, y + 36);
      container.addChild(caption, value);
      return value;
    };
    const spin = button("SPIN", landscape ? 230 : 360, landscape ? 130 : 150, 0xc0392b, () => {
      this.options.onSpin();
    });
    // Portrait scales down most on phones: 132 logical px stay ≥ 44 CSS px at 360 px wide.
    const betSize = landscape ? 80 : 132;
    const betDown = button("−", betSize, betSize, 0x5d6d7e, () => {
      this.click();
      this.options.onBet(-1);
    });
    const betUp = button("+", betSize, betSize, 0x5d6d7e, () => {
      this.click();
      this.options.onBet(1);
    });
    const turbo = button("TURBO", landscape ? 120 : 240, landscape ? 80 : 128, 0x5d6d7e, () => {
      this.click();
      this.options.onTurbo?.();
    });
    const auto = button("AUTO", landscape ? 140 : 240, landscape ? 80 : 128, 0x3f8f86, () => {
      this.click();
      this.options.onAutoplay?.();
    });

    let balance: Text;
    let bet: Text;
    let win: Text;
    let feature: Text;
    if (landscape) {
      balance = field("BALANCE", area.x + 40, area.y + 40);
      bet = field("BET", area.x + 330, area.y + 40);
      betDown.root.position.set(area.x + 520, area.y + 50);
      betUp.root.position.set(area.x + 610, area.y + 50);
      win = field("WIN", area.x + 730, area.y + 40);
      feature = text("", 30, 0x8e44ad, "700");
      feature.position.set(area.x + 730, area.y + 132);
      turbo.root.position.set(area.x + 1050, area.y + 50);
      auto.root.position.set(area.x + 1185, area.y + 50);
      spin.root.position.set(area.x + 1345, area.y + 25);
    } else {
      // The left column below the balance is the mascot's (layout.mascot).
      balance = field("BALANCE", area.x + 50, area.y + 50);
      win = field("WIN", area.x + 560, area.y + 50);
      feature = text("", 34, 0x8e44ad, "700");
      feature.position.set(area.x + 560, area.y + 150);
      bet = field("BET", area.x + 470, area.y + 210);
      betDown.root.position.set(area.x + 690, area.y + 200);
      betUp.root.position.set(area.x + 840, area.y + 200);
      spin.root.position.set(area.x + (area.width - 360) / 2, area.y + 400);
      turbo.root.position.set(area.x + area.width - 270, area.y + 372);
      auto.root.position.set(area.x + area.width - 270, area.y + 508);
    }
    win.anchor.set(0, 0);
    container.addChild(feature, betDown.root, betUp.root, turbo.root, auto.root, spin.root);
    return {
      container,
      parts: { balance, bet, win, feature, spin, betDown, betUp, turbo, auto },
    };
  }

  private click(): void {
    this.audio.unlock();
    this.sound("click");
  }

  /** Attaches the reel's blur only while it is visible, so a resting reel costs nothing. */
  private setReelBlur(reel: number, symbolsPerSecond: number, progress: number): void {
    const layer = this.scene?.reelLayers[reel];
    const blur = this.scene?.reelBlurs[reel];
    if (layer === undefined || blur === undefined) return;
    // Strength in screen pixels: the cell height as drawn.
    const strength = motionBlurStrength(
      symbolsPerSecond,
      this.layout.cell.height * this.layout.scale,
      progress,
    );
    // Typed as an array, but undefined at run time until filters are first set.
    const current = layer.filters as readonly unknown[] | null | undefined;
    const attached = (current?.length ?? 0) > 0;
    if (strength < 0.5) {
      if (attached) layer.filters = null;
      return;
    }
    blur.strength = strength;
    if (!attached) layer.filters = [blur];
  }

  private drawAllReels(): void {
    for (let reel = 0; reel < REELS; reel += 1) this.drawReel(reel);
  }

  private drawReel(reel: number): void {
    const scene = this.scene;
    const config = this.config;
    if (scene === null || config === null) return;
    const strip = config.reelSets[this.mode][reel];
    const cells = scene.cells[reel];
    if (strip === undefined || cells === undefined) return;
    const L = this.layout;
    visibleSymbols(this.positions[reel] ?? 0, strip.length, ROWS).forEach((visible, i) => {
      const cell = cells[i];
      const id = strip[visible.index];
      if (cell === undefined || id === undefined) return;
      if (cell.symbolId !== id)
        this.setCellSymbol(
          cell,
          config.symbols.find((s) => s.id === id),
          id,
        );
      cell.row = Number.isInteger(visible.offset) ? visible.offset : -1;
      cell.root.position.set(
        L.reels.x + (reel + 0.5) * L.cell.width,
        L.reels.y + (visible.offset + 0.5) * L.cell.height,
      );
    });
  }

  private setCellSymbol(cell: Cell, symbol: SymbolDef | undefined, id: SymbolId): void {
    const texture = this.textures.get(id);
    cell.symbolId = id;
    if (texture !== undefined) cell.sprite.texture = texture;
    const L = this.layout;
    // Fit inside the cell keeping the art's aspect ratio (portrait cells are square).
    const fit = Math.min(
      L.cell.width / cell.sprite.texture.width,
      L.cell.height / cell.sprite.texture.height,
    );
    cell.fitted.scale.set(fit);
    // Eyelids in symbol-art coordinates (origin at the art's top-left).
    cell.lids.clear();
    const eyes = symbol === undefined || this.art === null ? undefined : SYMBOL_EYES[symbol.id];
    if (eyes !== undefined) {
      const w = cell.sprite.texture.width;
      const h = cell.sprite.texture.height;
      for (const [cx = 0, cy = 0, rx = 0, ry = 0] of eyes.eyes) {
        cell.lids
          .ellipse(cx - w / 2, cy - h / 2, rx + 2, ry + 2)
          .fill({ color: eyes.lid })
          .stroke({ width: 4, color: INK })
          .moveTo(cx - w / 2 - rx, cy - h / 2 + 2)
          .quadraticCurveTo(cx - w / 2, cy - h / 2 + ry * 0.7, cx - w / 2 + rx, cy - h / 2 + 2)
          .stroke({ width: 3, color: INK });
      }
    }
    cell.lids.visible = false;
  }

  private setHeld(cells: readonly Position[]): void {
    const same =
      cells.length === this.heldCells.length &&
      cells.every(([reel, row], i) => {
        const [heldReel, heldRow] = this.heldCells[i] ?? [-1, -1];
        return heldReel === reel && heldRow === row;
      });
    if (same) return;
    this.heldCells = cells.map(([reel, row]) => [reel, row] as const);
    this.drawHeld();
  }

  /** Draws each held wild on a paper tile with a gold rim, over the reel below it. */
  private drawHeld(): void {
    const scene = this.scene;
    const config = this.config;
    if (scene === null || config === null) return;
    for (const child of scene.held.removeChildren()) child.destroy({ children: true });
    const wild = config.symbols.find((s) => s.kind === "wild");
    const texture = wild === undefined ? undefined : this.textures.get(wild.id);
    if (texture === undefined) return;
    const L = this.layout;
    const inset = 3;
    for (const [reel, row] of this.heldCells) {
      const { x, y } = cellCentre(L, reel, row);
      const tile = new Container();
      tile.position.set(x, y);
      const w = L.cell.width - inset * 2;
      const h = L.cell.height - inset * 2;
      tile.addChild(
        new Graphics()
          .roundRect(-w / 2, -h / 2, w, h, 18)
          .fill({ color: PAPER })
          .stroke({ width: 7, color: 0xf1c40f }),
      );
      const sprite = new Sprite(texture);
      sprite.anchor.set(0.5);
      sprite.scale.set(Math.min(L.cell.width / texture.width, L.cell.height / texture.height));
      tile.addChild(sprite);
      scene.held.addChild(tile);
    }
  }

  private drawLines(): void {
    const scene = this.scene;
    if (scene === null) return;
    scene.lines.clear();
    const spin = this.highlighted;
    if (spin === null) return;
    const L = this.layout;
    const progress = this.lineProgress;
    spin.lineWins.forEach((w, i) => {
      const colour = LINE_COLOURS[i % LINE_COLOURS.length] ?? 0xe74c3c;
      const line = this.config?.paylines.find((p) => p.id === w.paylineId);
      if (line === undefined) return;
      const points = [
        { x: L.reels.x - 10, y: cellCentre(L, 0, line.rows[0] ?? 0).y },
        ...line.rows.map((row, reel) => cellCentre(L, reel, row)),
      ];
      drawPartialPolyline(scene.lines, points, progress);
      scene.lines.stroke({ width: 10, color: colour, alpha: 0.85, cap: "round", join: "round" });
      for (const [reel, row] of w.positions) {
        scene.lines
          .roundRect(
            L.reels.x + reel * L.cell.width + 6,
            L.reels.y + row * L.cell.height + 6,
            L.cell.width - 12,
            L.cell.height - 12,
            24,
          )
          .stroke({ width: 8, color: colour, alpha: progress });
      }
    });
    for (const [reel, row] of spin.scatter.count >= 3 ? spin.scatter.positions : []) {
      scene.lines
        .roundRect(
          L.reels.x + reel * L.cell.width + 6,
          L.reels.y + row * L.cell.height + 6,
          L.cell.width - 12,
          L.cell.height - 12,
          24,
        )
        .stroke({ width: 10, color: 0xf1c40f, alpha: progress });
    }
  }

  /** Shows the banner: pops in, holds, fades out. `during(t)` runs over the hold. */
  private async showBanner(
    title: string,
    body: string,
    during?: (t: number) => void,
  ): Promise<void> {
    const pace = this.pace;
    const scene = this.scene;
    this.bannerVisible = true;
    if (scene !== null) {
      scene.bannerTitle.text = title;
      scene.bannerText.text = body;
      scene.banner.visible = true;
      scene.banner.alpha = 0;
    }
    await this.timeline.tween(
      pace.fadeMs,
      (t) => {
        if (!this.scene) return;
        this.scene.banner.alpha = Math.min(1, t * 1.5);
        this.scene.banner.scale.set(pace.motion ? 0.6 + 0.4 * t : 1);
      },
      ease.outBack,
    );
    if (this.scene) this.scene.banner.scale.set(1);
    if (during !== undefined) {
      const count = Math.min(this.pace.countUpMs, pace.bannerMs);
      await this.timeline.tween(count, during, ease.outCubic);
      await this.timeline.wait(pace.bannerMs - count);
    } else {
      await this.timeline.wait(pace.bannerMs);
    }
    await this.timeline.tween(pace.fadeMs, (t) => {
      if (this.scene) this.scene.banner.alpha = 1 - t;
    });
    this.bannerVisible = false;
    if (this.scene) this.scene.banner.visible = false;
  }

  private refreshHud(): void {
    const scene = this.scene;
    const snapshot = this.snapshot;
    const config = this.config;
    if (scene === null || snapshot === null || config === null) return;
    const balance = displayBalance(snapshot);
    scene.balance.text = balance === null ? "—" : credits(balance, config);
    const coin = snapshot.coinValue ?? config.stake.defaultCoinValue;
    const lines = config.paylines.length;
    scene.bet.text = credits((BigInt(coin) * BigInt(lines)) as RoundView["stake"], config);
    scene.win.text = this.winText === "" ? "—" : this.winText;
    // Long amounts ("Big win 12345.67") shrink so they never reach the buttons.
    scene.win.style.fontSize = 48;
    const maxWidth = this.layout.orientation === "landscape" ? 300 : 260;
    const natural = scene.win.width / scene.win.scale.x; // unaffected by the big-win pulse
    if (natural > maxWidth) {
      scene.win.style.fontSize = Math.max(26, Math.floor((48 * maxWidth) / natural));
    }
    const feature = snapshot.round?.feature;
    scene.feature.text =
      feature !== null && feature !== undefined && snapshot.state.startsWith("FEATURE")
        ? `Free spins ${feature.played}/${feature.awarded} · ×${config.features.freeSpins.multiplier}`
        : "";
    const autoplay = snapshot.autoplay;
    const autoRunning = autoplay?.active === true;
    const idle = snapshot.state === "IDLE";
    const values = config.stake.coinValues;
    setEnabled(scene.spin, idle && !autoRunning);
    setEnabled(scene.betDown, idle && !autoRunning && coin > (values[0] ?? coin));
    setEnabled(scene.betUp, idle && !autoRunning && coin < (values.at(-1) ?? coin));
    setLabel(
      scene.auto,
      autoRunning ? `STOP ${autoplay.total - autoplay.played}` : `AUTO ${AUTOPLAY_BUTTON_COUNT}`,
    );
    setFill(scene.auto, autoRunning ? 0xc0392b : 0x3f8f86);
    setEnabled(scene.auto, autoRunning || idle);
    setFill(scene.turbo, this.turbo ? 0xe0892f : 0x5d6d7e);
    setLabel(scene.turbo, this.turbo ? "TURBO ✓" : "TURBO");
    setEnabled(scene.turbo, !this.options.reducedMotion);
    drawSpeaker(scene.mute, this.audio.isMuted);
  }
}

function makeCell(): Cell {
  const root = new Container();
  const body = new Container();
  const fitted = new Container();
  const sprite = new Sprite();
  sprite.anchor.set(0.5);
  const lids = new Graphics();
  lids.visible = false;
  fitted.addChild(sprite, lids);
  body.addChild(fitted);
  root.addChild(body);
  return { root, body, fitted, sprite, lids, symbolId: null, row: -1 };
}

/** Draws the first `progress` (0…1) of a polyline's length. */
function drawPartialPolyline(
  g: Graphics,
  points: readonly { x: number; y: number }[],
  progress: number,
): void {
  const first = points[0];
  if (first === undefined) return;
  const lengths = points
    .slice(1)
    .map((p, i) => Math.hypot(p.x - (points[i]?.x ?? 0), p.y - (points[i]?.y ?? 0)));
  let remaining = lengths.reduce((a, b) => a + b, 0) * Math.max(0, Math.min(1, progress));
  g.moveTo(first.x, first.y);
  for (let i = 1; i < points.length && remaining > 0; i += 1) {
    const a = points[i - 1] ?? first;
    const b = points[i] ?? first;
    const len = lengths[i - 1] ?? 0;
    const f = len === 0 ? 1 : Math.min(1, remaining / len);
    g.lineTo(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f);
    remaining -= len;
  }
}

/** Body text uses the bundled text face, which has 400 and 700 weights. */
function text(
  value: string,
  size: number,
  fill: number,
  weight: "400" | "700" = "400",
  family = TEXT_FONT,
): Text {
  return new Text({
    text: value,
    style: { fontFamily: family, fontSize: size, fill, fontWeight: weight },
  });
}

function button(
  label: string,
  width: number,
  height: number,
  colour: number,
  onTap: () => void,
): Button {
  const root = new Container();
  const bg = new Graphics();
  const size = Math.round(Math.min(height * 0.42, (width * 1.5) / Math.max(4, label.length)));
  const caption = text(label, size, PAPER, "400", DISPLAY_FONT);
  caption.anchor.set(0.5);
  caption.position.set(width / 2, height / 2);
  root.addChild(bg, caption);
  root.eventMode = "static";
  root.cursor = "pointer";
  const state: Button = { root, bg, label: caption, width, height, colour, enabled: true };
  setFill(state, colour);
  root.on("pointertap", () => {
    if (state.enabled) onTap();
  });
  return state;
}

function setFill(b: Button, colour: number): void {
  b.bg
    .clear()
    .roundRect(0, 0, b.width, b.height, Math.min(b.width, b.height) / 2)
    .fill({ color: colour })
    .stroke({ width: 6, color: INK });
}

function setLabel(b: Button, label: string): void {
  if (b.label.text === label) return;
  b.label.text = label;
  b.label.style.fontSize = Math.round(
    Math.min(b.height * 0.42, (b.width * 1.5) / Math.max(4, label.length)),
  );
}

function setEnabled(b: Button, enabled: boolean): void {
  b.enabled = enabled;
  b.root.alpha = enabled ? 1 : 0.4;
  b.root.cursor = enabled ? "pointer" : "default";
}

/** Speaker icon on the mute button; crossed out when muted. */
function drawSpeaker(b: Button, muted: boolean): void {
  setFill(b, muted ? 0x8a7f72 : 0x5d6d7e);
  const s = b.width / 76;
  b.bg
    .poly([
      18 * s,
      30 * s,
      28 * s,
      30 * s,
      40 * s,
      18 * s,
      40 * s,
      58 * s,
      28 * s,
      46 * s,
      18 * s,
      46 * s,
    ])
    .fill({ color: PAPER });
  if (muted) {
    b.bg
      .moveTo(48 * s, 28 * s)
      .lineTo(62 * s, 48 * s)
      .moveTo(62 * s, 28 * s)
      .lineTo(48 * s, 48 * s);
  } else {
    b.bg.moveTo(48 * s, 28 * s).quadraticCurveTo(56 * s, 38 * s, 48 * s, 48 * s);
    b.bg.moveTo(54 * s, 22 * s).quadraticCurveTo(66 * s, 38 * s, 54 * s, 54 * s);
  }
  b.bg.stroke({ width: 5 * s, color: PAPER, cap: "round" });
}
