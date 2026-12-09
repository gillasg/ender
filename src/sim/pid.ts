import { clamp } from './math';
import type { PidGains } from './types';

/**
 * First-order low-pass blend factor for a given cutoff, matching the D-term
 * and feedforward filters of a modern Betaflight tune (75-150 Hz).
 */
export function dTermAlpha(dt: number, cutoffHz: number): number {
  const cutoff = Math.max(cutoffHz, 1);
  const tau = 1 / (2 * Math.PI * cutoff);
  return clamp(dt / (dt + tau), 0, 1);
}

/**
 * Single-axis PID operating on rate error in deg/s. The derivative term acts
 * on the measured gyro rate (not the error), which is how Betaflight avoids
 * derivative kicks when the setpoint steps. Setpoint feedforward adds the
 * filtered stick acceleration so flips and stops bite immediately.
 */
export class RatePid {
  private integral = 0;
  private previousMeasurement = 0;
  private previousSetpoint = 0;
  private filteredDerivative = 0;
  private filteredSetpointDerivative = 0;

  reset(): void {
    this.integral = 0;
    this.previousMeasurement = 0;
    this.previousSetpoint = 0;
    this.filteredDerivative = 0;
    this.filteredSetpointDerivative = 0;
  }

  /** Returns a normalized mixer demand in [-1, 1]. */
  update(setpoint: number, measurement: number, gains: PidGains, dt: number, filterAlpha: number): number {
    const error = setpoint - measurement;
    this.integral = clamp(this.integral + gains.ki * error * dt, -0.45, 0.45);

    const rawDerivative = (measurement - this.previousMeasurement) / Math.max(dt, 1e-5);
    this.previousMeasurement = measurement;
    this.filteredDerivative += (rawDerivative - this.filteredDerivative) * filterAlpha;

    const rawSetpointDerivative = (setpoint - this.previousSetpoint) / Math.max(dt, 1e-5);
    this.previousSetpoint = setpoint;
    this.filteredSetpointDerivative +=
      (rawSetpointDerivative - this.filteredSetpointDerivative) * filterAlpha;

    const output =
      gains.kp * error +
      this.integral -
      gains.kd * this.filteredDerivative +
      gains.ff * this.filteredSetpointDerivative;
    return clamp(output, -1, 1);
  }
}
