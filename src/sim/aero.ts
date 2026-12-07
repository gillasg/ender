import { clamp, v3, vlen, vnorm, vscale, type Vec3 } from './math';
import type { AeroConfig } from './types';

/** Deterministic wind field: steady vector plus two slow gust components. */
export function windAt(time: number, cfg: AeroConfig): Vec3 {
  const g = cfg.gustStrength;
  const f = cfg.gustFrequency;
  return {
    x: cfg.wind.x + Math.sin(time * f * 2.1) * g * 0.45 + Math.sin(time * f * 5.7 + 1.3) * g * 0.18,
    y: cfg.wind.y + Math.sin(time * f * 3.3 + 0.7) * g * 0.12,
    z: cfg.wind.z + Math.cos(time * f * 1.7 + 2.1) * g * 0.4 + Math.cos(time * f * 6.1) * g * 0.16,
  };
}

/**
 * Linear + quadratic drag against the air-relative velocity, returned as a
 * force in newtons. The coefficients are tuned so a 0.65 kg 5-inch quad tops
 * out around 32 m/s in level flight.
 */
export function dragForce(velocity: Vec3, wind: Vec3, cfg: AeroConfig): Vec3 {
  const rel = { x: velocity.x - wind.x, y: velocity.y - wind.y, z: velocity.z - wind.z };
  const speed = vlen(rel);
  if (speed < 1e-4) return v3();
  const magnitude = cfg.dragLinear * speed + cfg.dragQuadratic * speed * speed;
  return vscale(vnorm(rel), -magnitude);
}

/** Ground effect multiplies rotor thrust as the quad gets within a rotor diameter of the floor. */
export function groundEffectFactor(heightAboveGround: number, cfg: AeroConfig): number {
  if (heightAboveGround <= 0) return 1 + cfg.groundEffectStrength * 0.75;
  const h = Math.min(heightAboveGround, cfg.groundEffectHeight * 5);
  return 1 + cfg.groundEffectStrength * Math.exp(-h / cfg.groundEffectHeight);
}

export interface PropwashSample {
  forceY: number;
  torqueX: number;
  torqueZ: number;
  intensity: number;
}

/**
 * Descending fast through your own wake creates the characteristic propwash
 * shudder. Amplitude follows descent rate and fades with altitude.
 */
export function propwash(time: number, verticalSpeed: number, height: number, throttle: number, cfg: AeroConfig): PropwashSample {
  const descent = clamp((-verticalSpeed - 1.2) / 4.5, 0, 1);
  const proximity = clamp(1 - height / 9, 0, 1);
  const power = clamp((throttle - 0.25) / 0.75, 0, 1);
  const intensity = descent * proximity * power * cfg.propwashStrength;
  if (intensity <= 0.001) return { forceY: 0, torqueX: 0, torqueZ: 0, intensity: 0 };
  return {
    forceY: Math.sin(time * 41.3) * 0.32 * intensity + Math.sin(time * 27.7 + 1.9) * 0.16 * intensity,
    torqueX: (Math.sin(time * 33.1 + 0.4) * 0.035 + Math.sin(time * 61.7) * 0.018) * intensity,
    torqueZ: (Math.cos(time * 37.9 + 1.1) * 0.042 + Math.sin(time * 55.3 + 0.8) * 0.02) * intensity,
    intensity,
  };
}
