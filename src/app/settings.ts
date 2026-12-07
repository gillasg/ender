import { RATE_PRESETS, type RatePresetName, type RatesConfig } from '../sim/types';
import type { ThrottleMode } from '../input/shaping';
import type { VideoMode } from '../sim/types';

export type MissionMode = 'free' | 'intercept' | 'gates';

export interface AppSettings {
  preset: RatePresetName;
  rates: RatesConfig;
  uptilt: number;
  hFov: number;
  video: VideoMode;
  batteryCells: 4 | 6;
  windStrength: number;
  windDirection: number;
  gustStrength: number;
  propwash: number;
  throttleMode: ThrottleMode;
  deadzoneRoll: number;
  deadzonePitch: number;
  deadzoneYaw: number;
  invertRoll: boolean;
  invertPitch: boolean;
  invertYaw: boolean;
  volume: number;
  muted: boolean;
  mission: MissionMode;
}

const STORAGE_KEY = 'ender.settings.v1';

export const defaultSettings = (): AppSettings => ({
  preset: 'freestyle',
  rates: structuredClone(RATE_PRESETS.freestyle),
  uptilt: 30,
  hFov: 132,
  video: 'ANALOG',
  batteryCells: 6,
  windStrength: 1,
  windDirection: 27,
  gustStrength: 1,
  propwash: 1,
  throttleMode: 'spring',
  deadzoneRoll: 0.055,
  deadzonePitch: 0.055,
  deadzoneYaw: 0.075,
  invertRoll: false,
  invertPitch: false,
  invertYaw: false,
  volume: 0.32,
  muted: false,
  mission: 'free',
});

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function loadSettings(): AppSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const rates = (parsed.rates ?? base.rates) as RatesConfig;
    const mergeAxis = (source: RatesConfig['roll'] | undefined, fallback: RatesConfig['roll']) => ({
      centerSensitivity: clampNumber(source?.centerSensitivity, 20, 600, fallback.centerSensitivity),
      maxRate: clampNumber(source?.maxRate, 60, 2000, fallback.maxRate),
      expo: clampNumber(source?.expo, 0, 100, fallback.expo),
    });
    const preset = (parsed.preset && parsed.preset in RATE_PRESETS ? parsed.preset : base.preset) as RatePresetName;
    return {
      ...base,
      ...parsed,
      preset,
      rates: {
        roll: mergeAxis(rates.roll, base.rates.roll),
        pitch: mergeAxis(rates.pitch, base.rates.pitch),
        yaw: mergeAxis(rates.yaw, base.rates.yaw),
      },
      uptilt: clampNumber(parsed.uptilt, 15, 45, base.uptilt),
      hFov: clampNumber(parsed.hFov, 120, 150, base.hFov),
      batteryCells: parsed.batteryCells === 4 ? 4 : 6,
      windStrength: clampNumber(parsed.windStrength, 0, 3, base.windStrength),
      windDirection: clampNumber(parsed.windDirection, 0, 360, base.windDirection),
      gustStrength: clampNumber(parsed.gustStrength, 0, 3, base.gustStrength),
      propwash: clampNumber(parsed.propwash, 0, 2, base.propwash),
      deadzoneRoll: clampNumber(parsed.deadzoneRoll, 0, 0.3, base.deadzoneRoll),
      deadzonePitch: clampNumber(parsed.deadzonePitch, 0, 0.3, base.deadzonePitch),
      deadzoneYaw: clampNumber(parsed.deadzoneYaw, 0, 0.3, base.deadzoneYaw),
      volume: clampNumber(parsed.volume, 0, 1, base.volume),
      video: parsed.video === 'DIGITAL' ? 'DIGITAL' : 'ANALOG',
      throttleMode:
        parsed.throttleMode === 'trigger' || parsed.throttleMode === 'radio' || parsed.throttleMode === 'spring'
          ? parsed.throttleMode
          : base.throttleMode,
      mission: parsed.mission === 'intercept' || parsed.mission === 'gates' ? parsed.mission : 'free',
    };
  } catch {
    return base;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable in private windows; the session still works.
  }
}

export const RATE_PRESET_LABELS: Record<RatePresetName, string> = {
  freestyle: 'Freestyle',
  cinematic: 'Cinematic',
  interceptor: 'Aggressive Interceptor',
};
