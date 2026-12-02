import { cosmeticRandom } from "../effects.js";
import { SOUNDS } from "./sounds.js";
import type { SoundId, Voice } from "./sounds.js";

/**
 * Web Audio playback of the synthesised sounds. The AudioContext is created
 * lazily on the first sound after a user gesture (browsers block audio
 * before that), never while muted, and closed on `destroy()`.
 */

const MASTER_GAIN = 0.6;
const ATTACK = 0.005;

type AudioContextCtor = new () => AudioContext;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private destroyed = false;

  constructor(
    private muted: boolean,
    private readonly create: AudioContextCtor | undefined = (
      globalThis as { AudioContext?: AudioContextCtor }
    ).AudioContext,
  ) {}

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx)
      this.master.gain.setValueAtTime(muted ? 0 : MASTER_GAIN, this.ctx.currentTime);
  }

  /** Call from a user gesture (spin, button): creates or resumes the context. */
  unlock(): void {
    if (this.destroyed || this.muted || this.create === undefined) return;
    if (this.ctx === null) {
      this.ctx = new this.create();
      this.master = this.ctx.createGain();
      this.master.gain.value = MASTER_GAIN;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  play(id: SoundId): void {
    const ctx = this.ctx;
    const master = this.master;
    if (this.destroyed || this.muted || ctx === null || master === null || ctx.state !== "running")
      return;
    const t0 = ctx.currentTime + 0.01;
    for (const voice of SOUNDS[id]) this.voice(ctx, master, voice, t0);
  }

  destroy(): void {
    this.destroyed = true;
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx !== null) void ctx.close();
  }

  private voice(ctx: AudioContext, out: AudioNode, v: Voice, t0: number): void {
    const start = t0 + v.start;
    const end = start + v.dur;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(v.gain, start + ATTACK);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    let node: AudioNode = env;
    const filter = v.filter;
    if (filter !== undefined) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.frequency.setValueAtTime(filter.freq, start);
      if (filter.freqEnd !== undefined)
        f.frequency.exponentialRampToValueAtTime(filter.freqEnd, end);
      if (filter.q !== undefined) f.Q.value = filter.q;
      env.connect(f);
      node = f;
    }
    node.connect(out);
    let source: AudioScheduledSourceNode;
    if (v.kind === "osc") {
      const osc = ctx.createOscillator();
      osc.type = v.wave;
      osc.frequency.setValueAtTime(v.freq, start);
      if (v.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(v.freqEnd, end);
      source = osc;
    } else {
      const buffer = ctx.createBufferSource();
      buffer.buffer = this.noiseBuffer(ctx);
      source = buffer;
    }
    source.connect(env);
    source.start(start);
    source.stop(end + 0.02);
    source.onended = () => {
      source.disconnect();
      env.disconnect();
      if (node !== env) node.disconnect();
    };
  }

  /** One second of white noise, generated once from a fixed seed. */
  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const rand = cosmeticRandom(0x5eed);
    for (let i = 0; i < data.length; i += 1) data[i] = rand() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }
}
