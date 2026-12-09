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
  /** Setpoint feedforward weight, mixer units per deg/s^2 of filtered setpoint rate. */
  ff: number;
}

export interface PidConfig {
  roll: PidGains;
  pitch: PidGains;
  yaw: PidGains;
  /** Mixer authority: fraction of motor command per unit of PID output. */
  mixerGain: number;
  /**
   * First-order low-pass cutoff for the D term and setpoint feedforward, Hz.
   * Betaflight's dynamic D-term filter sits around 75-150 Hz.
   */
  dTermCutoffHz: number;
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
  /**
   * Command-to-RPM curve exponent. 1 is a linear ESC; values below 1 add the
   * low-throttle resolution real Betaflight "thrust linearization" provides,
   * which is why a high-TWR 5" quad hovers well below half stick.
   */
  throttleExponent: number;
}

export interface BatteryConfig {
  cells: 4 | 6;
  capacityAh: number;
  /** Pack internal resistance, ohms. */
  internalResistance: number;
  idleCurrent: number;
  maxCurrent: number;
}

export interface DragAxisConfig {
  /** Linear (viscous) drag coefficient, N per m/s. */
  linear: number;
  /** Quadratic (pressure) drag coefficient, N per (m/s)^2. */
  quadratic: number;
}

/**
 * Body-frame drag. Airframes are not spheres: the planform seen from above is
 * much larger than the edge-on frontal area, so vertical drag is higher than
 * forward drag and lateral drag sits between them.
 */
export interface BodyDragConfig {
  /** Along body +X (right/left). */
  lateral: DragAxisConfig;
  /** Along body +Y (up/down, top and bottom plates). */
  vertical: DragAxisConfig;
  /** Along body +/-Z (front/back). */
  forward: DragAxisConfig;
}

export interface AeroConfig {
  dragBody: BodyDragConfig;
  /**
   * Fraction of static thrust lost per m/s of axial (prop-disc normal)
   * airspeed. Props unload as the advance ratio rises, which caps level speed
   * the way a real 5" quad is capped.
   */
  thrustLossPerAirspeed: number;
  /** Lower bound for the advance-ratio thrust loss factor. */
  thrustLossFloor: number;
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
  // 5" 6S freestyle airframe: 650 g AUW, ~1.3 kgf per motor on a 5.1" prop,
  // giving a punchy but flyable 8:1 thrust-to-weight ratio.
  const mass = 0.65;
  const twr = 8.0;
  const maxThrustPerMotor = (twr * mass * 9.80665) / 4;
  return {
    mass,
    // Roll, yaw, pitch. Yaw has the largest inertia because all four motor and
    // prop masses sit out on the arms; roll and pitch stay light so the rate
    // loop snaps.
    inertia: { x: 0.003, y: 0.0044, z: 0.0034 },
    // Per-axis motor offset for a 5" frame: 2 * sqrt(2 * 0.0796^2) = 225 mm
    // motor-to-motor diagonal.
    armLength: 0.0796,
    collisionRadius: 0.22,
    ratePresets: RATE_PRESETS,
    rates: structuredClone(RATE_PRESETS.freestyle),
    pid: {
      roll: { kp: 0.0018, ki: 0.0009, kd: 0.00003, ff: 0.0000016 },
      pitch: { kp: 0.0019, ki: 0.00095, kd: 0.000032, ff: 0.0000016 },
      yaw: { kp: 0.003, ki: 0.0012, kd: 0.00002, ff: 0.000001 },
      mixerGain: 0.42,
      dTermCutoffHz: 100,
    },
    motors: {
      count: 4,
      maxRpm: 28000,
      spoolTau: 0.03,
      maxThrustPerMotor,
      torquePerThrust: 0.0115,
      throttleExponent: 0.79,
    },
    battery: {
      cells: 6,
      capacityAh: 1.3,
      internalResistance: 0.014,
      idleCurrent: 1.2,
      maxCurrent: 82,
    },
    aero: {
      // CdA ~0.012 m^2 forward, ~0.017 m^2 lateral, ~0.026 m^2 through the
      // top/bottom plates. The planform dominates once the quad pitches over.
      dragBody: {
        forward: { linear: 0.018, quadratic: 0.0075 },
        lateral: { linear: 0.024, quadratic: 0.0105 },
        vertical: { linear: 0.03, quadratic: 0.016 },
      },
      thrustLossPerAirspeed: 0.0035,
      thrustLossFloor: 0.55,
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
