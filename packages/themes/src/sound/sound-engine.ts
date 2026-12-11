import { OFFICIAL_THEMES_BY_KEY } from "../registry/themes.js";
import type { AppearancePreferences, ThemeKey } from "../types.js";

export type SoundCueType = "click" | "notification" | "celebration" | "switch";

/**
 * Optional first-party Web Audio UI cue synthesizer.
 * Strictly DISABLED by default (`soundEffectsEnabled: false`).
 * Never makes external network requests and caps output gain safely.
 */
export function playOptionalThemeSound(
  themeKey: ThemeKey,
  cue: SoundCueType,
  preferences: Pick<AppearancePreferences, "soundEffectsEnabled" | "reducedMotionMode">,
): boolean {
  if (!preferences.soundEffectsEnabled) {
    return false;
  }
  if (typeof globalThis === "undefined") {
    return false;
  }
  interface MinimalAudioContext {
    currentTime: number;
    destination: unknown;
    createOscillator: () => {
      type: string;
      frequency: {
        setValueAtTime: (v: number, t: number) => void;
        exponentialRampToValueAtTime: (v: number, t: number) => void;
      };
      connect: (dest: unknown) => void;
      start: (t: number) => void;
      stop: (t: number) => void;
    };
    createGain: () => {
      gain: {
        setValueAtTime: (v: number, t: number) => void;
        exponentialRampToValueAtTime: (v: number, t: number) => void;
      };
      connect: (dest: unknown) => void;
    };
    close: () => Promise<void>;
  }
  const g = globalThis as unknown as {
    AudioContext?: new () => MinimalAudioContext;
    webkitAudioContext?: new () => MinimalAudioContext;
  };
  const AudioCtx = g.AudioContext ?? g.webkitAudioContext;
  if (!AudioCtx) {
    return false;
  }

  try {
    const theme = OFFICIAL_THEMES_BY_KEY[themeKey];
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = theme.soundPack.waveformHint;

    const base = theme.soundPack.baseFreqHz;
    if (cue === "click") {
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.15, now + 0.045);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    } else if (cue === "notification") {
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.setValueAtTime(base * 1.25, now + 0.08);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (cue === "celebration") {
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.setValueAtTime(base * 1.25, now + 0.09);
      osc.frequency.setValueAtTime(base * 1.5, now + 0.18);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    } else {
      osc.frequency.setValueAtTime(base * 0.9, now);
      osc.frequency.exponentialRampToValueAtTime(base * 1.1, now + 0.09);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
    return true;
  } catch {
    return false;
  }
}
