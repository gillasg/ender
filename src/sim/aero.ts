import { clamp, qconj, qrotate, v3, vlen, type Quat, type Vec3 } from './math';
import type { AeroConfig, DragAxisConfig } from './types';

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

/** Drag along one body axis: linear plus quadratic, opposing the flow. */
function dragAxis(component: number, axis: DragAxisConfig): number {
  const speed = Math.abs(component);
  if (speed < 1e-6) return 0;
  return -Math.sign(component) * (axis.linear * speed + axis.quadratic * speed * speed);
}

/**
 * Body-frame linear + quadratic drag against the air-relative velocity,
 * returned as a force in newtons. A 5" quad is not a sphere: the planform
 * facing the airflow when pitched over is much larger than the edge-on frontal
 * area, so drag is anisotropic in the body frame.
 */
export function dragForce(velocity: Vec3, wind: Vec3, quat: Quat, cfg: AeroConfig): Vec3 {
  const rel = { x: velocity.x - wind.x, y: velocity.y - wind.y, z: velocity.z - wind.z };
  if (vlen(rel) < 1e-4) return v3();
  const inverse = qconj(quat);
  const body = qrotate(inverse, rel);
  const drag = {
    x: dragAxis(body.x, cfg.dragBody.lateral),
    y: dragAxis(body.y, cfg.dragBody.vertical),
    z: dragAxis(body.z, cfg.dragBody.forward),
  };
  return qrotate(quat, drag);
}

/** Body-frame axial (prop-disc normal) airspeed, positive moving along body +Y. */
export function axialAirspeed(velocity: Vec3, wind: Vec3, quat: Quat): number {
  const rel = { x: velocity.x - wind.x, y: velocity.y - wind.y, z: velocity.z - wind.z };
  return qrotate(qconj(quat), rel).y;
}

/**
 * Advance-ratio thrust loss: props unload as axial airspeed rises, which is
 * what caps a real 5" quad around 45-55 m/s instead of letting it run away on
 * its static thrust.
 */
export function thrustLossFactor(axialSpeed: number, cfg: AeroConfig): number {
  return clamp(1 - cfg.thrustLossPerAirspeed * Math.abs(axialSpeed), cfg.thrustLossFloor, 1);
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
