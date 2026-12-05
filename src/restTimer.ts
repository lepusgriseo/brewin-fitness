// The rest countdown between sets, plus the two ways it gets your attention. No Obsidian imports.
//
// The clock stores an end *time*, not a number of seconds left, so it stays right when the phone
// suspends the app: JavaScript timers freeze in the background, but the wall clock does not, and
// the remaining time is recomputed from it on return.

export class RestClock {
  private endsAt: number | null = null;
  private total = 0;
  private announced = false;

  start(seconds: number, now = Date.now()): void {
    this.total = Math.max(1, Math.round(seconds));
    this.endsAt = now + this.total * 1000;
    this.announced = false;
  }

  /** Lengthen or shorten a running rest. Shortening past zero just finishes it. */
  add(seconds: number, now = Date.now()): void {
    if (this.endsAt == null) return;
    this.endsAt = Math.max(now, this.endsAt + seconds * 1000);
    this.total = Math.max(1, this.total + seconds);
  }

  stop(): void {
    this.endsAt = null;
    this.announced = false;
  }

  get running(): boolean {
    return this.endsAt != null;
  }

  /** Whole seconds left, never negative. */
  remaining(now = Date.now()): number {
    return this.endsAt == null ? 0 : Math.max(0, Math.ceil((this.endsAt - now) / 1000));
  }

  /** 0 → just started, 1 → done. For the progress bar. */
  fraction(now = Date.now()): number {
    if (this.endsAt == null) return 0;
    return Math.min(1, Math.max(0, 1 - this.remaining(now) / this.total));
  }

  /**
   * True exactly once per rest, the first time it is asked after the countdown reaches zero — so
   * the chime fires once however many ticks observe the finish.
   */
  shouldAnnounce(now = Date.now()): boolean {
    if (this.endsAt == null || this.announced || now < this.endsAt) return false;
    this.announced = true;
    return true;
  }
}

/**
 * Sound and vibration. Audio must be *unlocked* inside a user gesture on iOS and Android alike, so
 * `prime()` is called from the tap that ticks a set, and the chime at the end of the rest — which
 * is not a gesture — plays through the context that tap created.
 */
export class Feedback {
  private ctx: AudioContext | null = null;

  prime(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /** Three short rising beeps — distinct from any system sound, and over before you reach the bar. */
  chime(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + 0.02;
      [660, 880, 990].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        const at = t0 + i * 0.18;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.25, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + 0.16);
      });
    } catch {
      /* audio is a nicety; never let it break logging */
    }
  }

  /** One short tone: a hold begins. Lower and quieter than the chime, so the two are told apart. */
  beep(freq = 520, seconds = 0.16): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const at = ctx.currentTime + 0.02;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + seconds + 0.02);
    } catch {
      /* audio is a nicety */
    }
  }

  vibrate(pattern: number | number[]): void {
    try {
      navigator.vibrate?.(pattern);
    } catch {
      /* unsupported (iOS) */
    }
  }

  dispose(): void {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}

/**
 * The cool-down's spoken cues, so the phone can lie on the floor. iOS speaks only once speech has
 * started inside a tap, so the first words are said from the Start button. Silent where the
 * platform has no speech, and never a reason for anything else to fail.
 */
/** What pickLocalVoice needs to know of a voice. */
export interface VoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/**
 * The voice to speak with: on-device voices only. Some voices (Chrome's "Google …" ones, for one) send
 * the text to a server to be spoken; a cue like "left side" is harmless, but the plugin promises no
 * network use, so a remote voice is never chosen. Prefers the device's language, then its default
 * voice. Null when the device has no local voice: the chime still marks each step.
 */
export function pickLocalVoice<T extends VoiceInfo>(voices: readonly T[], lang: string): T | null {
  const local = voices.filter((v) => v.localService);
  if (!local.length) return null;
  const base = lang.toLowerCase().split(/[-_]/)[0];
  const sameLang = (v: T) => v.lang.toLowerCase().replace("_", "-");
  return (
    local.find((v) => sameLang(v) === lang.toLowerCase() && v.default) ??
    local.find((v) => sameLang(v) === lang.toLowerCase()) ??
    local.find((v) => sameLang(v).split("-")[0] === base && v.default) ??
    local.find((v) => sameLang(v).split("-")[0] === base) ??
    local.find((v) => v.default) ??
    local[0]
  );
}

export class Voice {
  constructor() {
    // Some browsers load their voice list lazily and return none to the first call; asking now
    // means the list is there by the first cue.
    try {
      window.speechSynthesis?.getVoices();
    } catch {
      /* no speech here */
    }
  }

  say(text: string): void {
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
      const voice = pickLocalVoice(synth.getVoices(), navigator.language || "en");
      if (!voice) return;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      synth.speak(u);
    } catch {
      /* no speech here */
    }
  }

  stop(): void {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* no speech here */
    }
  }
}

/** Keeps the screen awake while a session is being logged, where the platform allows it. */
export class ScreenAwake {
  private sentinel: { release(): Promise<void> } | null = null;
  private wanted = false;

  async want(on: boolean): Promise<void> {
    this.wanted = on;
    if (on) await this.acquire();
    else await this.release();
  }

  /** The OS drops a wake lock whenever the app is hidden; take it back when it returns. */
  async onVisible(): Promise<void> {
    if (this.wanted && !this.sentinel) await this.acquire();
  }

  private async acquire(): Promise<void> {
    if (this.sentinel) return;
    try {
      const wl = (navigator as unknown as { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void>; addEventListener?: (t: string, f: () => void) => void }> } }).wakeLock;
      if (!wl) return;
      const s = await wl.request("screen");
      s.addEventListener?.("release", () => {
        if (this.sentinel === s) this.sentinel = null;
      });
      this.sentinel = s;
    } catch {
      this.sentinel = null; // denied, unsupported, or the page is hidden
    }
  }

  private async release(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = null;
    try {
      await s?.release();
    } catch {
      /* already released */
    }
  }
}
