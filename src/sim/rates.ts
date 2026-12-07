import { clamp } from './math';
import type { RateAxisConfig, RatesConfig } from './types';

/**
 * Betaflight "Actual Rates" curve. This is the same formula used by the
 * firmware's applyActualRates(): a centre-sensitivity term plus a quintic
 * expo-shaped term that spans the remaining travel up to max rate.
 *
 * @param stick -1..1 stick deflection
 * @returns rotation rate in degrees per second
 */
export function actualRate(stick: number, axis: RateAxisConfig): number {
  const x = clamp(stick, -1, 1);
  const abs = Math.abs(x);
  const expof = axis.expo / 100;
  const shaped = abs * (Math.pow(x, 5) * expof + x * (1 - expof));
  const centerSensitivity = axis.centerSensitivity;
  const stickMovement = Math.max(0, axis.maxRate - centerSensitivity);
  return x * centerSensitivity + stickMovement * shaped;
}

export interface RateSetpoint {
  roll: number;
  pitch: number;
  yaw: number;
}

export function stickToRates(roll: number, pitch: number, yaw: number, rates: RatesConfig): RateSetpoint {
  return {
    roll: actualRate(roll, rates.roll),
    pitch: actualRate(pitch, rates.pitch),
    yaw: actualRate(yaw, rates.yaw),
  };
}
