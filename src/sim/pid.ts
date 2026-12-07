import { clamp } from './math';
import type { PidGains } from './types';

/**
 * Single-axis PID operating on rate error in deg/s. The derivative term acts
 * on the measured gyro rate (not the error), which is how Betaflight avoids
 * derivative kicks when the setpoint steps.
 */
export class RatePid {
  private integral = 0;
  private previousMeasurement = 0;
  private filteredDerivative = 0;

  reset(): void {
    this.integral = 0;
    this.previousMeasurement = 0;
    this.filteredDerivative = 0;
  }

  /** Returns a normalized mixer demand in [-1, 1]. */
  update(setpoint: number, measurement: number, gains: PidGains, dt: number): number {
    const error = setpoint - measurement;
    this.integral = clamp(this.integral + gains.ki * error * dt, -0.45, 0.45);

    const rawDerivative = (measurement - this.previousMeasurement) / Math.max(dt, 1e-5);
    this.previousMeasurement = measurement;
    const alpha = clamp(dt / (dt + 0.012), 0, 1);
    this.filteredDerivative += (rawDerivative - this.filteredDerivative) * alpha;

    const output = gains.kp * error + this.integral - gains.kd * this.filteredDerivative;
    return clamp(output, -1, 1);
  }
}
