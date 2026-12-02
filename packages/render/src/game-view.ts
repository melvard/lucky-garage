import {
  Application,
  Container,
  Graphics,
  NineSliceSprite,
  Sprite,
  Text,
  TilingSprite,
} from "pixi.js";
import type { Texture } from "pixi.js";
import { displayBalance } from "@lucky-garage/client";
import type { ControllerSnapshot, Presenter } from "@lucky-garage/client";
import { MANIFEST } from "@lucky-garage/art";
import type { GameConfig, GameMode, RoundView, SpinRecord, SymbolId } from "@lucky-garage/domain";
import { cellCentre, computeLayout } from "./layout.js";
import type { Layout, Rect } from "./layout.js";
import { DISPLAY_FONT, TEXT_FONT, chooseAtlasScale, ensureFonts, loadArt } from "./art-assets.js";
import type { ArtAssets } from "./art-assets.js";
import { INK, PAPER, drawSymbolTexture } from "./placeholder-art.js";
import {
  credits,
  describeRoundEnd,
  describeSpin,
  winLabel,
  winPresentation,
} from "./presentation-rules.js";
import {
  NORMAL_TIMING,
  REDUCED_MOTION_TIMING,
  mod,
  positionAt,
  spinDuration,
  travelDistance,
  visibleSymbols,
} from "./reel-motion.js";
import { Timeline, ease } from "./timeline.js";

/**
 * PixiJS game view (vertical slice). Implements the controller's
 * `Presenter`: it animates what the service decided and reports nothing
 * back except player input. All timing comes from the deterministic
 * `Timeline`, advanced by the Pixi ticker.
 */

export interface GameViewOptions {
  readonly container: HTMLElement;
  readonly reducedMotion: boolean;
  readonly onSpin: () => void;
  readonly onBet: (direction: -1 | 1) => void;
  /** Text for the screen-reader live region. */
  readonly onAnnounce?: (text: string) => void;
}

/** Size of the fallback tiles drawn for symbol ids without authored art. */
const TEXTURE_SIZE = { width: 250, height: 220 };
/** The nine-slice reel frame is drawn at this scale; its paper window (FRAME_WINDOW px into the art) lines up with the reels. */
const FRAME_SCALE = 0.75;
const FRAME_WINDOW = 46;
const GRAIN_ALPHA = 0.22;
const LINE_COLOURS = [0xe74c3c, 0x27ae60, 0x2980b9, 0x8e44ad, 0xd35400, 0x16a085, 0xc0392b];
const ROWS = 3;

interface Button {
  readonly root: Container;
  readonly bg: Graphics;
  readonly label: Text;
  enabled: boolean;
}

interface Scene {
  readonly root: Container;
  readonly reelSprites: Sprite[][];
  readonly lines: Graphics;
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
}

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
  private bannerVisible = false;
  private destroyed = false;

  private constructor(
    private readonly app: Application,
    private readonly options: GameViewOptions,
  ) {
    this.layout = computeLayout(options.container.clientWidth, options.container.clientHeight);
    app.ticker.add((ticker) => {
      this.timeline.advance(ticker.deltaMS);
    });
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

  // ── Presenter ────────────────────────────────────────────────────────────

  async loadAssets(): Promise<void> {
    if (this.art !== null) return;
    const scale = chooseAtlasScale(this.app.renderer.resolution * this.layout.scale);
    const [art] = await Promise.all([loadArt(scale), ensureFonts()]);
    if (this.destroyed) {
      art.destroy();
      return;
    }
    this.art = art;
    if (this.config !== null) this.setConfig(this.config);
  }

  async presentSpin(spin: SpinRecord, round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null || this.destroyed) return;
    this.highlighted = null;
    this.drawLines();
    this.setMode(spin.mode);
    const timing = this.options.reducedMotion ? REDUCED_MOTION_TIMING : NORMAL_TIMING;
    const strips = config.reelSets[spin.mode];
    await Promise.all(
      strips.map((strip, reel) => {
        const from = this.positions[reel] ?? 0;
        const target = spin.stops[reel] ?? 0;
        const distance = travelDistance(from, target, strip.length, timing.minSymbols);
        return this.timeline.tween(
          spinDuration(reel, timing),
          (t) => {
            this.positions[reel] = positionAt(from, distance, t);
            this.drawReel(reel);
          },
          this.options.reducedMotion ? ease.outCubic : ease.outBack,
        );
      }),
    );
    // Land exactly on the authoritative stops.
    spin.stops.forEach((stop, reel) => {
      this.positions[reel] = stop;
    });
    this.drawAllReels();
    this.highlighted = spin;
    this.drawLines();
    if (spin.winCoins > 0) this.winText = `Spin win ${credits(spin.win, config)}`;
    this.refreshHud();
    this.options.onAnnounce?.(describeSpin(spin, round, config));
    const hasWin = spin.lineWins.length > 0 || spin.scatter.count >= 3;
    await this.timeline.wait(hasWin ? (this.options.reducedMotion ? 500 : 1100) : 150);
  }

  async presentFeatureIntro(round: RoundView, resumed: boolean): Promise<void> {
    const multiplier =
      round.spins[1]?.multiplier ?? this.config?.features.freeSpins.multiplier ?? 1;
    const awarded = round.feature?.awarded ?? 0;
    this.options.onAnnounce?.(
      `${resumed ? "Resuming free spins" : "Free spins"}: ${awarded} spins, all wins times ${multiplier}.`,
    );
    await this.showBanner(
      resumed ? "FREE SPINS RESUMED" : "FREE SPINS",
      `${awarded} spins · all wins ×${multiplier}`,
      this.options.reducedMotion ? 700 : 1600,
    );
  }

  async presentFeatureOutro(round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null) return;
    const featureWin = round.spins.slice(1).reduce((sum, s) => sum + s.win, 0n);
    const text = `Feature win ${credits(featureWin as typeof round.win, config)}`;
    this.options.onAnnounce?.(`Free spins complete. ${text} credits.`);
    await this.showBanner("FEATURE COMPLETE", text, this.options.reducedMotion ? 700 : 1600);
  }

  async presentRoundEnd(round: RoundView): Promise<void> {
    const config = this.config;
    if (config === null) return;
    const kind = winPresentation(round.winCoins, round.stakeCoins);
    this.winText = winLabel(kind, credits(round.win, config));
    this.refreshHud();
    this.options.onAnnounce?.(describeRoundEnd(round, config));
    const scene = this.scene;
    if (kind === "big" && scene !== null && !this.options.reducedMotion) {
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
      this.highlighted = null;
      this.drawLines();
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
    this.app.ticker.stop();
  }

  resume(): void {
    this.app.ticker.start();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.timeline.cancelAll();
    this.scene?.root.destroy({ children: true });
    this.scene = null;
    this.app.destroy({ removeView: true }, { children: true });
    this.destroyOwnTextures();
    this.textures.clear();
    this.art?.destroy();
    this.art = null;
  }

  // ── Scene ────────────────────────────────────────────────────────────────

  private setConfig(config: GameConfig): void {
    this.config = config;
    this.scene?.root.destroy({ children: true });
    this.scene = null;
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

  private destroyOwnTextures(): void {
    for (const texture of this.ownTextures) texture.destroy(true);
    this.ownTextures = [];
  }

  private setMode(mode: GameMode): void {
    if (mode === this.mode || this.config === null) return;
    this.mode = mode;
    const strips = this.config.reelSets[mode];
    this.positions = this.positions.map((p, reel) => mod(Math.round(p), strips[reel]?.length ?? 1));
    this.drawAllReels();
  }

  private buildScene(): void {
    this.scene?.root.destroy({ children: true });
    this.scene = null;
    if (this.config === null) return;
    const L = this.layout;
    const root = new Container();
    root.scale.set(L.scale);
    root.position.set(L.offsetX, L.offsetY);

    const background = new Container();
    const art = this.art;
    if (art === null) {
      background.addChild(new Graphics().rect(0, 0, L.width, L.height).fill({ color: PAPER }));
    } else {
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
    }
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

    const frame = this.buildFrame(L.reels);
    const reelsLayer = new Container();
    const mask = new Graphics()
      .rect(L.reels.x, L.reels.y, L.reels.width, L.reels.height)
      .fill(0xffffff);
    reelsLayer.mask = mask;
    const reelSprites = Array.from({ length: 5 }, () =>
      Array.from({ length: ROWS + 1 }, () => {
        const sprite = new Sprite();
        reelsLayer.addChild(sprite);
        return sprite;
      }),
    );
    const lines = new Graphics();

    const banner = new Container();
    const bannerBg = new Graphics()
      .roundRect(L.banner.x, L.banner.y, L.banner.width, L.banner.height, 30)
      .fill({ color: INK, alpha: 0.9 })
      .stroke({ width: 8, color: 0xf1c40f });
    const bannerTitle = text("", 76, 0xf1c40f, "400", DISPLAY_FONT);
    bannerTitle.anchor.set(0.5);
    bannerTitle.position.set(L.banner.x + L.banner.width / 2, L.banner.y + 85);
    const bannerText = text("", 44, PAPER, "700");
    bannerText.anchor.set(0.5);
    bannerText.position.set(L.banner.x + L.banner.width / 2, L.banner.y + 170);
    banner.addChild(bannerBg, bannerTitle, bannerText);
    banner.visible = this.bannerVisible;

    const hud = this.buildHud(L.hud);
    root.addChild(
      background,
      title,
      tagline,
      frame.under,
      reelsLayer,
      mask,
      frame.over,
      lines,
      hud.container,
      banner,
    );
    this.app.stage.removeChildren();
    this.app.stage.addChild(root);
    this.scene = { root, reelSprites, lines, banner, bannerTitle, bannerText, ...hud.parts };
    this.drawAllReels();
    this.drawLines();
    this.refreshHud();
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
    // Reel backing behind the frame's transparent window.
    const backing = new Graphics()
      .rect(reels.x - 8, reels.y - 8, reels.width + 16, reels.height + 16)
      .fill({ color: PAPER });
    const { border } = MANIFEST.frame;
    const inset = FRAME_WINDOW * FRAME_SCALE;
    const frame = new NineSliceSprite({
      texture: art.frame,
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
    const spin = button("SPIN", landscape ? 260 : 360, landscape ? 130 : 150, 0xc0392b, () => {
      this.options.onSpin();
    });
    // Portrait scales down most on phones: 132 logical px stay ≥ 44 CSS px at 360 px wide.
    const betSize = landscape ? 80 : 132;
    const betDown = button("−", betSize, betSize, 0x5d6d7e, () => {
      this.options.onBet(-1);
    });
    const betUp = button("+", betSize, betSize, 0x5d6d7e, () => {
      this.options.onBet(1);
    });

    let balance: Text;
    let bet: Text;
    let win: Text;
    let feature: Text;
    if (landscape) {
      balance = field("BALANCE", area.x + 40, area.y + 40);
      bet = field("BET", area.x + 400, area.y + 40);
      betDown.root.position.set(area.x + 620, area.y + 50);
      betUp.root.position.set(area.x + 720, area.y + 50);
      win = field("WIN", area.x + 860, area.y + 40);
      spin.root.position.set(area.x + area.width - 300, area.y + 25);
      feature = text("", 30, 0x8e44ad, "700");
      feature.position.set(area.x + 860, area.y + 132);
    } else {
      balance = field("BALANCE", area.x + 50, area.y + 50);
      win = field("WIN", area.x + 560, area.y + 50);
      bet = field("BET", area.x + 50, area.y + 210);
      betDown.root.position.set(area.x + 270, area.y + 200);
      betUp.root.position.set(area.x + 420, area.y + 200);
      feature = text("", 34, 0x8e44ad, "700");
      feature.position.set(area.x + 560, area.y + 240);
      spin.root.position.set(area.x + (area.width - 360) / 2, area.y + 400);
    }
    win.anchor.set(0, 0);
    container.addChild(feature, betDown.root, betUp.root, spin.root);
    return { container, parts: { balance, bet, win, feature, spin, betDown, betUp } };
  }

  private drawAllReels(): void {
    for (let reel = 0; reel < 5; reel += 1) this.drawReel(reel);
  }

  private drawReel(reel: number): void {
    const scene = this.scene;
    const config = this.config;
    if (scene === null || config === null) return;
    const strip = config.reelSets[this.mode][reel];
    const sprites = scene.reelSprites[reel];
    if (strip === undefined || sprites === undefined) return;
    const L = this.layout;
    visibleSymbols(this.positions[reel] ?? 0, strip.length, ROWS).forEach((visible, i) => {
      const sprite = sprites[i];
      const id = strip[visible.index];
      if (sprite === undefined || id === undefined) return;
      sprite.texture = this.textures.get(id) ?? sprite.texture;
      // Fit inside the cell keeping the art's aspect ratio (portrait cells are square).
      const fit = Math.min(
        L.cell.width / sprite.texture.width,
        L.cell.height / sprite.texture.height,
      );
      sprite.anchor.set(0.5);
      sprite.scale.set(fit);
      sprite.position.set(
        L.reels.x + (reel + 0.5) * L.cell.width,
        L.reels.y + (visible.offset + 0.5) * L.cell.height,
      );
      sprite.alpha = 1;
    });
  }

  private drawLines(): void {
    const scene = this.scene;
    if (scene === null) return;
    scene.lines.clear();
    const spin = this.highlighted;
    if (spin === null) return;
    const L = this.layout;
    spin.lineWins.forEach((w, i) => {
      const colour = LINE_COLOURS[i % LINE_COLOURS.length] ?? 0xe74c3c;
      const line = this.config?.paylines.find((p) => p.id === w.paylineId);
      if (line === undefined) return;
      line.rows.forEach((row, reel) => {
        const { x, y } = cellCentre(L, reel, row);
        if (reel === 0) scene.lines.moveTo(L.reels.x - 10, y);
        scene.lines.lineTo(x, y);
      });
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
          .stroke({ width: 8, color: colour });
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
        .stroke({ width: 10, color: 0xf1c40f });
    }
  }

  private async showBanner(title: string, body: string, holdMs: number): Promise<void> {
    const scene = this.scene;
    this.bannerVisible = true;
    if (scene !== null) {
      scene.bannerTitle.text = title;
      scene.bannerText.text = body;
      scene.banner.visible = true;
      scene.banner.alpha = 0;
    }
    await this.timeline.tween(this.options.reducedMotion ? 0 : 250, (t) => {
      if (this.scene) this.scene.banner.alpha = t;
    });
    await this.timeline.wait(holdMs);
    await this.timeline.tween(this.options.reducedMotion ? 0 : 250, (t) => {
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
    // Long amounts ("Big win 12345.67") shrink so they never reach the spin button.
    scene.win.style.fontSize = scene.win.text.length > 14 ? 38 : 48;
    const feature = snapshot.round?.feature;
    scene.feature.text =
      feature !== null && feature !== undefined && snapshot.state.startsWith("FEATURE")
        ? `Free spins ${feature.played}/${feature.awarded} · ×${config.features.freeSpins.multiplier}`
        : "";
    const idle = snapshot.state === "IDLE";
    const values = config.stake.coinValues;
    setEnabled(scene.spin, idle);
    setEnabled(scene.betDown, idle && coin > (values[0] ?? coin));
    setEnabled(scene.betUp, idle && coin < (values.at(-1) ?? coin));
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
  const bg = new Graphics()
    .roundRect(0, 0, width, height, Math.min(width, height) / 2)
    .fill({ color: colour })
    .stroke({ width: 6, color: INK });
  const caption = text(label, Math.round(height * 0.42), PAPER, "400", DISPLAY_FONT);
  caption.anchor.set(0.5);
  caption.position.set(width / 2, height / 2);
  root.addChild(bg, caption);
  root.eventMode = "static";
  root.cursor = "pointer";
  const state: Button = { root, bg, label: caption, enabled: true };
  root.on("pointertap", () => {
    if (state.enabled) onTap();
  });
  return state;
}

function setEnabled(b: Button, enabled: boolean): void {
  b.enabled = enabled;
  b.root.alpha = enabled ? 1 : 0.4;
  b.root.cursor = enabled ? "pointer" : "default";
}
