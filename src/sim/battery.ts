import { clamp } from './math';
import type { BatteryConfig } from './types';

export interface BatteryState {
  cells: number;
  voltage: number;
  perCell: number;
  openCircuitVoltage: number;
  current: number;
  sag: number;
  soc: number;
  usedMah: number;
  low: boolean;
}

/**
 * LiPo pack model with a discharge curve, coulomb counting and live voltage
 * sag from internal resistance. Full charge is 4.2 V/cell, empty is 3.3 V/cell.
 */
export class Battery {
  readonly config: BatteryConfig;
  soc = 1;
  current = 0;
  usedMah = 0;
  voltage = 0;
  openCircuitVoltage = 0;

  constructor(config: BatteryConfig) {
    this.config = { ...config };
    this.reset();
  }

  reset(): void {
    this.soc = 1;
    this.current = 0;
    this.usedMah = 0;
    this.update(0, 0);
  }

  /** Pack current estimate for a mean normalized throttle/mixer command. */
  currentForCommand(meanCommand: number): number {
    const c = clamp(meanCommand, 0, 1);
    return this.config.idleCurrent + (this.config.maxCurrent - this.config.idleCurrent) * c * c;
  }

  openCircuitPerCell(): number {
    // Gentle S-curve: 4.20 V full, 3.30 V empty.
    return 3.3 + 0.9 * Math.pow(clamp(this.soc, 0, 1), 0.62);
  }

  update(current: number, dt: number): void {
    this.current = Math.max(0, current);
    if (dt > 0) {
      const consumedMah = (this.current * dt) / 3.6;
      this.usedMah += consumedMah;
      this.soc = clamp(this.soc - consumedMah / (this.config.capacityAh * 1000), 0, 1);
    }
    this.openCircuitVoltage = this.openCircuitPerCell() * this.config.cells;
    const sag = this.current * this.config.internalResistance;
    this.voltage = Math.max(3.0 * this.config.cells, this.openCircuitVoltage - sag);
  }

  private get minimumCell(): number {
    return this.openCircuitPerCell();
  }

  get sag(): number {
    return Math.max(0, this.openCircuitVoltage - this.voltage);
  }

  get perCell(): number {
    return this.voltage / this.config.cells;
  }

  get low(): boolean {
    return this.minimumCell <= 3.55;
  }

  snapshot(): BatteryState {
    return {
      cells: this.config.cells,
      voltage: this.voltage,
      perCell: this.perCell,
      openCircuitVoltage: this.openCircuitVoltage,
      current: this.current,
      sag: this.sag,
      soc: this.soc,
      usedMah: this.usedMah,
      low: this.low,
    };
  }
}
