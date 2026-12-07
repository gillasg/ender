export type ThrottleMode = 'spring' | 'trigger' | 'radio';

export interface AxisShaping {
  deadzone: number;
  invert: boolean;
}

export interface ShapingConfig {
  roll: AxisShaping;
  pitch: AxisShaping;
  yaw: AxisShaping;
  /** Throttle at left-stick centre (spring) for a level hover. */
  springHover: number;
  throttleMode: ThrottleMode;
  /** Trigger throttle shape: response exponent. */
  triggerExpo: number;
}

export const defaultShaping = (springHover = 0.482): ShapingConfig => ({
  roll: { deadzone: 0.055, invert: false },
  pitch: { deadzone: 0.055, invert: false },
  yaw: { deadzone: 0.075, invert: false },
  springHover,
  throttleMode: 'spring',
  triggerExpo: 1,
});

/** Radial-ish deadzone with full travel retained beyond the deadzone edge. */
export function shapeAxis(raw: number, deadzone: number, invert: boolean): number {
  const v = invert ? -raw : raw;
  const dz = Math.min(Math.max(deadzone, 0), 0.45);
  const magnitude = Math.abs(v);
  if (magnitude <= dz) return 0;
  const shaped = Math.sign(v) * ((magnitude - dz) / (1 - dz));
  return Math.min(1, Math.max(-1, shaped));
}

/**
 * DualShock 4 and radio throttle curves.
 *
 * - spring: left stick centre is hover; up climbs, down descends to cutoff.
 * - trigger: analog R2 throttle, L2 airbrakes/cuts.
 * - radio: true Mode 2, bottom of the stick is 0% and top is 100%.
 */
export function shapeThrottle(
  rawLeftY: number,
  springHover: number,
  mode: ThrottleMode,
  trigger = 0,
  brake = 0,
): number {
  const y = Math.min(1, Math.max(-1, rawLeftY));
  const hover = Math.min(0.95, Math.max(0.05, springHover));
  if (mode === 'radio') {
    return Math.min(1, Math.max(0, (1 - y) / 2));
  }
  if (mode === 'trigger') {
    const cut = Math.min(1, Math.max(0, 1 - brake * 1.2));
    return Math.min(1, Math.max(0, trigger * cut));
  }
  if (y < 0) return hover + -y * (1 - hover);
  return hover * (1 - y);
}

/** Sensor noise helper used for stick visualisation and telemetry. */
export function snapDeadband(value: number, band = 0.02): number {
  return Math.abs(value) < band ? 0 : value;
}
