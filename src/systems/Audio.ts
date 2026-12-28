/**
 * WebAudio 程序化音效。
 * 不依赖任何音频文件：用振荡器 + 噪声 + 包络合成。
 * 每种音效带节流，避免几十个敌人同时被击中时爆音。
 */

export type SoundName =
  | 'shoot'
  | 'hit'
  | 'kill'
  | 'pickup'
  | 'levelup'
  | 'hurt'
  | 'nova'
  | 'chest'
  | 'boss'
  | 'select'
  | 'death'
  | 'zap'
  | 'flame'
  | 'boom'
  | 'spit'
  | 'scream';

/** 每种音效的最小触发间隔（秒） */
const THROTTLE: Readonly<Record<SoundName, number>> = {
  shoot: 0.05,
  hit: 0.035,
  kill: 0.03,
  pickup: 0.025,
  levelup: 0.2,
  hurt: 0.15,
  nova: 0.1,
  chest: 0.2,
  boss: 1,
  select: 0.05,
  death: 1,
  zap: 0.06,
  flame: 0.09,
  boom: 0.08,
  spit: 0.12,
  // 尖叫者成群出现时只保留一声，避免叠成噪音墙
  scream: 0.5,
};

const MUTE_KEY = 'ember-swarm.muted';

interface ToneOptions {
  freq: number;
  freqEnd?: number;
  dur: number;
  type: OscillatorType;
  gain: number;
  delay?: number;
}

interface NoiseOptions {
  dur: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  delay?: number;
}

/** WebAudio 同时活跃发声上限：防止密集混战时节点堆积导致音频线程爆音/卡顿 */
const MAX_ACTIVE_VOICES = 14;

export class SoundFx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly lastPlayed = new Map<SoundName, number>();
  /** 活跃声部的预期结束时间（AudioContext.currentTime）：防止 iOS 挂起时 onended 缺失导致永久静音 */
  private readonly voiceEnds: number[] = [];
  /** 连续拾取会逐步升调，增加爽感 */
  private pickupStreak = 0;
  private lastPickupAt = 0;
  private _muted = false;

  constructor() {
    try {
      this._muted = localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      this._muted = false;
    }
  }

  private pruneVoices(now: number): void {
    let w = 0;
    for (let i = 0; i < this.voiceEnds.length; i++) {
      if (this.voiceEnds[i]! > now) this.voiceEnds[w++] = this.voiceEnds[i]!;
    }
    this.voiceEnds.length = w;
  }

  get muted(): boolean {
    return this._muted;
  }

  /** 浏览器要求在用户手势之后才能创建/恢复 AudioContext */
  unlock(): void {
    if (!this.ctx) {
      try {
        const ctx = new AudioContext();
        const master = ctx.createGain();
        master.gain.value = 0.35;
        master.connect(ctx.destination);
        this.ctx = ctx;
        this.master = master;
        this.noiseBuffer = this.createNoise(ctx);
        ctx.onstatechange = () => {
          if (ctx.state !== 'running') this.voiceEnds.length = 0;
        };
      } catch {
        return; // 环境不支持 WebAudio 时静默降级
      }
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this._muted = !this._muted;
    try {
      localStorage.setItem(MUTE_KEY, this._muted ? '1' : '0');
    } catch {
      // 忽略存储失败
    }
    return this._muted;
  }

  play(name: SoundName): void {
    const ctx = this.ctx;
    if (!ctx || this._muted) return;
    if (ctx.state !== 'running') {
      this.voiceEnds.length = 0;
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
      return;
    }
    const now = ctx.currentTime;
    this.pruneVoices(now);
    if (now - (this.lastPlayed.get(name) ?? -Infinity) < THROTTLE[name]) return;
    this.lastPlayed.set(name, now);

    switch (name) {
      case 'shoot':
        this.tone({ freq: 900, freqEnd: 420, dur: 0.07, type: 'square', gain: 0.035 });
        break;
      case 'hit':
        this.noise({ dur: 0.05, gain: 0.1, filter: 'highpass', freq: 2200 });
        break;
      case 'kill':
        this.tone({ freq: 240, freqEnd: 55, dur: 0.12, type: 'triangle', gain: 0.14 });
        this.noise({ dur: 0.09, gain: 0.08, filter: 'lowpass', freq: 1800, freqEnd: 300 });
        break;
      case 'pickup': {
        this.pickupStreak = now - this.lastPickupAt < 0.35 ? Math.min(this.pickupStreak + 1, 16) : 0;
        this.lastPickupAt = now;
        const f = 880 * Math.pow(2, this.pickupStreak / 24);
        this.tone({ freq: f, freqEnd: f * 1.5, dur: 0.06, type: 'sine', gain: 0.06 });
        break;
      }
      case 'levelup':
        [523, 659, 784, 1047].forEach((freq, i) =>
          this.tone({ freq, dur: 0.16, type: 'triangle', gain: 0.12, delay: i * 0.07 }),
        );
        break;
      case 'hurt':
        this.tone({ freq: 220, freqEnd: 70, dur: 0.22, type: 'sawtooth', gain: 0.12 });
        this.noise({ dur: 0.12, gain: 0.1, filter: 'lowpass', freq: 1200 });
        break;
      case 'nova':
        this.tone({ freq: 140, freqEnd: 45, dur: 0.3, type: 'sine', gain: 0.22 });
        this.noise({ dur: 0.35, gain: 0.12, filter: 'lowpass', freq: 1400, freqEnd: 180 });
        break;
      case 'chest':
        [659, 880, 1175, 1568].forEach((freq, i) =>
          this.tone({ freq, dur: 0.2, type: 'sine', gain: 0.12, delay: i * 0.06 }),
        );
        break;
      case 'boss':
        this.tone({ freq: 75, freqEnd: 40, dur: 1.4, type: 'sawtooth', gain: 0.18 });
        this.noise({ dur: 1.2, gain: 0.1, filter: 'lowpass', freq: 500, freqEnd: 80 });
        break;
      case 'select':
        this.tone({ freq: 660, freqEnd: 990, dur: 0.08, type: 'sine', gain: 0.08 });
        break;
      case 'death':
        this.tone({ freq: 300, freqEnd: 30, dur: 1.2, type: 'sawtooth', gain: 0.16 });
        this.noise({ dur: 0.8, gain: 0.16, filter: 'lowpass', freq: 2000, freqEnd: 60 });
        break;
      case 'zap':
        this.tone({ freq: 1800, freqEnd: 600, dur: 0.06, type: 'sawtooth', gain: 0.04 });
        this.noise({ dur: 0.07, gain: 0.07, filter: 'bandpass', freq: 4200 });
        break;
      case 'flame':
        this.noise({ dur: 0.1, gain: 0.04, filter: 'lowpass', freq: 900, freqEnd: 400 });
        break;
      case 'boom':
        this.tone({ freq: 110, freqEnd: 38, dur: 0.25, type: 'sine', gain: 0.2 });
        this.noise({ dur: 0.28, gain: 0.14, filter: 'lowpass', freq: 1600, freqEnd: 120 });
        break;
      case 'spit':
        this.tone({ freq: 420, freqEnd: 760, dur: 0.07, type: 'triangle', gain: 0.05 });
        break;
      case 'scream':
        // 尖啸：贯穿整个 1.5s 蓄力的升调锯齿 + 高频带通嘶声，结尾越来越尖
        this.tone({ freq: 320, freqEnd: 1500, dur: 1.5, type: 'sawtooth', gain: 0.05 });
        this.tone({ freq: 480, freqEnd: 2100, dur: 1.5, type: 'square', gain: 0.02 });
        this.noise({ dur: 1.5, gain: 0.05, filter: 'bandpass', freq: 1800, freqEnd: 5200 });
        break;
    }
  }

  private tone(o: ToneOptions): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    this.pruneVoices(ctx.currentTime);
    if (this.voiceEnds.length >= MAX_ACTIVE_VOICES) return;
    const endAt = t0 + o.dur + 0.04;
    this.voiceEnds.push(endAt);
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.freq, t0);
    if (o.freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t0 + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.gain, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g).connect(master);
    let released = false;
    osc.onended = () => {
      if (!released) {
        released = true;
        const idx = this.voiceEnds.indexOf(endAt);
        if (idx >= 0) this.voiceEnds.splice(idx, 1);
      }
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + o.dur + 0.02);
  }

  private noise(o: NoiseOptions): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.noiseBuffer) return;
    const t0 = ctx.currentTime + (o.delay ?? 0);
    this.pruneVoices(ctx.currentTime);
    if (this.voiceEnds.length >= MAX_ACTIVE_VOICES) return;
    const endAt = t0 + o.dur + 0.04;
    this.voiceEnds.push(endAt);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter;
    filter.frequency.setValueAtTime(o.freq, t0);
    if (o.freqEnd !== undefined) filter.frequency.exponentialRampToValueAtTime(o.freqEnd, t0 + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(filter).connect(g).connect(master);
    let released = false;
    src.onended = () => {
      if (!released) {
        released = true;
        const idx = this.voiceEnds.indexOf(endAt);
        if (idx >= 0) this.voiceEnds.splice(idx, 1);
      }
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
    src.start(t0);
    src.stop(t0 + o.dur + 0.02);
  }

  /** 生成 1 秒白噪声缓冲，所有噪声类音效共用 */
  private createNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
