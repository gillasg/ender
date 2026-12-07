import type { Vec3 } from './math';

export interface RateAxisConfig {
  /** Degrees per second of rotation at the centre of the stick. */
  centerSensitivity: number;
  /** Degrees per second at full stick. */
  maxRate: number;
  /** 0-100, blends a quintic curve around centre into the max rate. */
  expo: number;
}

export interface RatesConfig {
  roll: RateAxisConfig;
  pitch: RateAxisConfig;
  yaw: RateAxisConfig;
}

export type RatePresetName = 'freestyle' | 'cinematic' | 'interceptor';

export const RATE_PRESETS: Record<RatePresetName, RatesConfig> = {
  freestyle: {
    roll: { centerSensitivity: 180, maxRate: 820, expo: 20 },
    pitch: { centerSensitivity: 170, maxRate: 780, expo: 20 },
    yaw: { centerSensitivity: 120, maxRate: 600, expo: 5 },
  },
  cinematic: {
    roll: { centerSensitivity: 95, maxRate: 380, expo: 8 },
    pitch: { centerSensitivity: 90, maxRate: 360, expo: 8 },
    yaw: { centerSensitivity: 75, maxRate: 300, expo: 0 },
  },
  interceptor: {
    roll: { centerSensitivity: 260, maxRate: 1150, expo: 38 },
    pitch: { centerSensitivity: 250, maxRate: 1080, expo: 38 },
    yaw: { centerSensitivity: 170, maxRate: 800, expo: 22 },
  },
};

export interface PidGains {
  kp: number;
  ki: number;
  kd: number;
}

export interface PidConfig {
  roll: PidGains;
  pitch: PidGains;
  yaw: PidGains;
  /** Mixer authority: fraction of motor command per unit of PID output. */
  mixerGain: number;
}

export interface MotorConfig {
  count: 4;
  maxRpm: number;
  /** First-order spool-up time constant, seconds. */
  spoolTau: number;
  /** Thrust at max RPM for one motor, newtons. */
  maxThrustPerMotor: number;
  /** Prop reaction torque per newton of thrust, Nm/N. */
  torquePerThrust: number;
}

export interface BatteryConfig {
  cells: 4 | 6;
  capacityAh: number;
  /** Pack internal resistance, ohms. */
  internalResistance: number;
  idleCurrent: number;
  maxCurrent: number;
}

export interface AeroConfig {
  dragLinear: number;
  dragQuadratic: number;
  angularDrag: number;
  groundEffectStrength: number;
  groundEffectHeight: number;
  wind: Vec3;
  gustStrength: number;
  gustFrequency: number;
  propwashStrength: number;
}

export interface QuadConfig {
  mass: number;
  inertia: Vec3;
  armLength: number;
  collisionRadius: number;
  ratePresets: Record<RatePresetName, RatesConfig>;
  rates: RatesConfig;
  pid: PidConfig;
  motors: MotorConfig;
  battery: BatteryConfig;
  aero: AeroConfig;
  maxAngleMode: number;
  levelGain: number;
  horizonBlend: number;
}

export type FlightMode = 'ACRO' | 'ANGLE';
export type VideoMode = 'ANALOG' | 'DIGITAL';

export interface ControlInput {
  throttle: number;
  roll: number;
  pitch: number;
  yaw: number;
}

export interface StickFrame extends ControlInput {
  /** Raw unshaped axes for telemetry/debug. */
  rawThrottle: number;
  rawRoll: number;
  rawPitch: number;
  rawYaw: number;
}

export const ZERO_CONTROL: ControlInput = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

export const defaultQuadConfig = (): QuadConfig => {
  const mass = 0.65;
  const twr = 4.4;
  const maxThrustPerMotor = (twr * mass * 9.80665) / 4;
  return {
    mass,
    inertia: { x: 0.0036, y: 0.0042, z: 0.0028 },
    armLength: 0.118,
    collisionRadius: 0.22,
    ratePresets: RATE_PRESETS,
    rates: structuredClone(RATE_PRESETS.freestyle),
    pid: {
      roll: { kp: 0.0022, ki: 0.00085, kd: 0.000022 },
      pitch: { kp: 0.0024, ki: 0.0009, kd: 0.000024 },
      yaw: { kp: 0.0031, ki: 0.0011, kd: 0.000012 },
      mixerGain: 0.42,
    },
    motors: {
      count: 4,
      maxRpm: 28000,
      spoolTau: 0.03,
      maxThrustPerMotor,
      torquePerThrust: 0.0115,
    },
    battery: {
      cells: 6,
      capacityAh: 1.3,
      internalResistance: 0.014,
      idleCurrent: 1.2,
      maxCurrent: 82,
    },
    aero: {
      dragLinear: 0.055,
      dragQuadratic: 0.019,
      angularDrag: 0.0022,
      groundEffectStrength: 0.32,
      groundEffectHeight: 0.62,
      wind: { x: 1.8, y: 0, z: 0.9 },
      gustStrength: 1.9,
      gustFrequency: 0.23,
      propwashStrength: 1.15,
    },
    maxAngleMode: 48,
    levelGain: 8.5,
    horizonBlend: 0.72,
  };
};

export interface AabbCollider {
  center: Vec3;
  half: Vec3;
  /** Optional label used by missions/replays. */
  tag?: string;
}

export interface CollisionWorld {
  terrainHeight(x: number, z: number): number;
  colliders: AabbCollider[];
  basePosition: Vec3;
}

export const flatWorld = (): CollisionWorld => ({
  terrainHeight: () => 0,
  colliders: [],
  basePosition: { x: 0, y: 0.5, z: 0 },
});
