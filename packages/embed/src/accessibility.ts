import type { ControlsState } from "./controls.js";

/** Rounds started by the autoplay button (the API accepts 1…50). */
export const AUTOPLAY_COUNT = 10;

/**
 * DOM control layer mirrored over the Pixi canvas (ADR-0013 / architecture
 * §7). Real buttons give keyboard and screen-reader access; they are visually
 * hidden until focused, so keyboard users see where focus is. A polite live
 * region announces results. The retry and refill controls are always visible
 * when available, since touch users need them too.
 */
export interface AccessibilityHandlers {
  readonly onSpin: () => void;
  readonly onBet: (direction: -1 | 1) => void;
  readonly onRefill: () => void;
  readonly onRetry: () => void;
  readonly onAutoplay: () => void;
  readonly onTurbo: () => void;
  readonly onMute: () => void;
}

export class AccessibilityLayer {
  readonly root: HTMLElement;
  private readonly spin: HTMLButtonElement;
  private readonly betDown: HTMLButtonElement;
  private readonly betUp: HTMLButtonElement;
  private readonly autoplay: HTMLButtonElement;
  private readonly turbo: HTMLButtonElement;
  private readonly mute: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly live: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly noticeText: HTMLElement;
  private readonly refill: HTMLButtonElement;
  private readonly retry: HTMLButtonElement;

  constructor(doc: Document, handlers: AccessibilityHandlers) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    this.root = el("div", "a11y");
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", "Lucky Garage game controls");

    const toolbar = el("div", "toolbar");
    this.spin = el("button", "sr-focusable", "Spin");
    this.betDown = el("button", "sr-focusable", "Decrease bet");
    this.betUp = el("button", "sr-focusable", "Increase bet");
    this.autoplay = el("button", "sr-focusable", "Autoplay");
    this.turbo = el("button", "sr-focusable", "Turbo");
    this.mute = el("button", "sr-focusable", "Mute sound");
    for (const b of [this.spin, this.betDown, this.betUp, this.autoplay, this.turbo, this.mute])
      b.type = "button";
    this.autoplay.addEventListener("click", handlers.onAutoplay);
    this.turbo.addEventListener("click", handlers.onTurbo);
    this.mute.addEventListener("click", handlers.onMute);
    this.spin.addEventListener("click", handlers.onSpin);
    this.betDown.addEventListener("click", () => {
      handlers.onBet(-1);
    });
    this.betUp.addEventListener("click", () => {
      handlers.onBet(1);
    });
    toolbar.append(this.spin, this.betDown, this.betUp, this.autoplay, this.turbo, this.mute);

    this.status = el("p", "sr-only");
    this.status.setAttribute("aria-live", "off");
    this.live = el("p", "sr-only");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("role", "status");

    this.notice = el("div", "notice");
    this.notice.hidden = true;
    this.noticeText = el("p", "notice-text");
    this.refill = el("button", "notice-button", "Top up 1,000 fictional credits");
    this.retry = el("button", "notice-button", "Try again");
    for (const b of [this.refill, this.retry]) b.type = "button";
    this.refill.addEventListener("click", handlers.onRefill);
    this.retry.addEventListener("click", handlers.onRetry);
    this.notice.append(this.noticeText, this.refill, this.retry);

    this.root.append(toolbar, this.status, this.live, this.notice);
  }

  update(state: ControlsState): void {
    this.spin.disabled = !state.spin;
    this.betDown.disabled = !state.betDown;
    this.betUp.disabled = !state.betUp;
    this.spin.setAttribute("aria-label", `Spin, bet ${state.bet} credits`);
    this.autoplay.disabled = !state.autoplay.enabled;
    this.autoplay.textContent = state.autoplay.running
      ? `Stop autoplay (${state.autoplay.remaining} left)`
      : `Start autoplay, ${AUTOPLAY_COUNT} spins`;
    this.turbo.disabled = !state.turbo.enabled;
    this.turbo.setAttribute("aria-pressed", String(state.turbo.on));
    this.mute.setAttribute("aria-pressed", String(state.muted));
    this.status.textContent = `${state.status}. Balance ${state.balance} credits. Bet ${state.bet} credits.`;
    this.refill.hidden = !state.refill;
    this.retry.hidden = !state.retry;
    const message = state.retry
      ? (state.error ?? "Connection problem.")
      : state.refill
        ? "Your balance cannot cover the minimum bet."
        : state.error;
    this.noticeText.textContent = message ?? "";
    this.notice.hidden = !(state.retry || state.refill || state.error !== null);
  }

  announce(text: string): void {
    this.live.textContent = text;
  }

  focusSpin(): void {
    this.spin.focus();
  }
}

export const STYLES = `
:host { display: block; width: 100%; height: 100%; contain: content; }
.game {
  position: relative; display: block; width: 100%; height: 100%;
  min-height: 320px; overflow: hidden; background: #f4ead5;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1d1a16;
  touch-action: manipulation; -webkit-tap-highlight-color: transparent;
}
.stage { position: absolute; inset: 0; }
.sr-only {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; border: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.toolbar { position: absolute; left: 8px; bottom: 8px; display: flex; gap: 6px; }
.sr-focusable {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%);
  border: 0; padding: 0; margin: -1px;
}
.sr-focusable:focus-visible {
  position: static; width: auto; height: auto; overflow: visible; clip-path: none; margin: 0;
  padding: 8px 14px; font: 700 16px/1 system-ui, sans-serif; border-radius: 8px;
  background: #1d1a16; color: #f4ead5; outline: 3px solid #f1c40f; outline-offset: 2px;
}
.notice {
  position: absolute; left: 50%; top: 12px; transform: translateX(-50%);
  max-width: min(92%, 520px); padding: 10px 14px; border-radius: 10px;
  background: #1d1a16; color: #f4ead5; box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;
}
.notice[hidden], .notice-button[hidden] { display: none; }
.notice-text { margin: 0; font: 500 15px/1.35 system-ui, sans-serif; }
.notice-button {
  font: 700 15px/1 system-ui, sans-serif; padding: 9px 14px; border-radius: 8px; border: 0;
  background: #f1c40f; color: #1d1a16; cursor: pointer; min-height: 40px;
}
.notice-button:focus-visible { outline: 3px solid #f4ead5; outline-offset: 2px; }
`;
