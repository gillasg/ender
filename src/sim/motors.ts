import type { MotorConfig } from './types';

/** Motor layout: 0 front-right, 1 front-left, 2 rear-left, 3 rear-right. */
export const MOTOR_NAMES = ['FR', 'FL', 'RL', 'RR'] as const;

export interface MotorGeometry {
  x: number;
  z: number;
  /** +1 spins counter-clockwise seen from above, -1 clockwise. */
  spin: number;
}

export const motorGeometry = (arm: number): MotorGeometry[] => [
  { x: arm, z: -arm, spin: 1 },
  { x: -arm, z: -arm, spin: -1 },
  { x: -arm, z: arm, spin: 1 },
  { x: arm, z: arm, spin: -1 },
];

/**
 * Four independent brushless motors. Command maps to a target RPM through a
 * slightly convex curve (real ESCs/Betaflight thrust linearization give usable
 * resolution at low stick), and RPM approaches that target with a first-order
 * lag. Thrust rises with RPM squared.
 */
export class MotorBank {
  readonly config: MotorConfig;
  rpm: number[] = [0, 0, 0, 0];
  command: number[] = [0, 0, 0, 0];
  voltageScale = 1;

  constructor(config: MotorConfig) {
    this.config = { ...config };
  }

  reset(): void {
    this.rpm = [0, 0, 0, 0];
    this.command = [0, 0, 0, 0];
    this.voltageScale = 1;
  }

  /** Motor RPM fraction commanded by a stick/mixer value in [0, 1]. */
  rpmFractionForCommand(command: number): number {
    const cmd = Math.min(1, Math.max(0, command));
    return Math.pow(cmd, this.config.throttleExponent);
  }

  update(commands: number[], dt: number, voltageScale: number): void {
    this.voltageScale = voltageScale;
    const alpha = 1 - Math.exp(-dt / Math.max(this.config.spoolTau, 0.001));
    for (let i = 0; i < 4; i++) {
      const cmd = Math.min(1, Math.max(0, commands[i] ?? 0));
      this.command[i] = cmd;
      const target = this.rpmFractionForCommand(cmd) * this.config.maxRpm * voltageScale;
      this.rpm[i] += (target - this.rpm[i]) * alpha;
    }
  }

  get rpmNorm(): number[] {
    return this.rpm.map((r) => r / this.config.maxRpm);
  }

  thrust(i: number): number {
    const norm = this.rpm[i] / this.config.maxRpm;
    return this.config.maxThrustPerMotor * norm * norm;
  }

  totalThrust(): number {
    let total = 0;
    for (let i = 0; i < 4; i++) total += this.thrust(i);
    return total;
  }

  meanCommand(): number {
    return (this.command[0] + this.command[1] + this.command[2] + this.command[3]) / 4;
  }
}
