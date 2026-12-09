import { Battery, type BatteryState } from './battery';
import {
  axialAirspeed,
  dragForce,
  groundEffectFactor,
  propwash,
  thrustLossFactor,
  windAt,
} from './aero';
import {
  attitudeFromQuat,
  clamp,
  integrateQuat,
  qIdentity,
  qrotate,
  rad2deg,
  vadd,
  vcross,
  vdot,
  vlen,
  vscale,
  type Quat,
  type Vec3,
} from './math';
import { MotorBank, motorGeometry } from './motors';
import { dTermAlpha, RatePid } from './pid';
import { stickToRates, type RateSetpoint } from './rates';
import {
  defaultQuadConfig,
  ZERO_CONTROL,
  type CollisionWorld,
  type ControlInput,
  type FlightMode,
  type QuadConfig,
} from './types';

export interface QuadSnapshot {
  time: number;
  pos: Vec3;
  vel: Vec3;
  quat: Quat;
  angVel: Vec3;
  motorRpms: number[];
  motorCommands: number[];
  armed: boolean;
  crashed: boolean;
  landed: boolean;
  mode: FlightMode;
  battery: BatteryState;
  altitude: number;
  airspeed: number;
  attitude: { pitch: number; roll: number; yaw: number };
  propwash: number;
}

const GRAVITY = 9.80665;

/**
 * 6DOF quadrotor + flight controller. Pure TypeScript, no rendering types, so
 * the exact same equations can be ported to Python for Phase 2.
 */
export class QuadSim {
  config: QuadConfig;
  world: CollisionWorld;
  time = 0;
  pos: Vec3 = { x: 0, y: 1, z: 0 };
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  quat: Quat = qIdentity();
  angVel: Vec3 = { x: 0, y: 0, z: 0 };
  armed = false;
  crashed = false;
  landed = false;
  mode: FlightMode = 'ACRO';
  battery: Battery;
  motors: MotorBank;
  control: ControlInput = { ...ZERO_CONTROL };
  lastRateSetpoint: RateSetpoint = { roll: 0, pitch: 0, yaw: 0 };
  lastPropwash = 0;
  crashReason = '';
  impactSpeed = 0;

  private rollPid = new RatePid();
  private pitchPid = new RatePid();
  private yawPid = new RatePid();
  private geometry: { x: number; z: number; spin: number }[];

  constructor(config: QuadConfig = defaultQuadConfig(), world: CollisionWorld) {
    this.config = config;
    this.world = world;
    this.geometry = motorGeometry(config.armLength);
    this.motors = new MotorBank(config.motors);
    this.battery = new Battery(config.battery);
    this.reset();
  }

  get attitude(): { pitch: number; roll: number; yaw: number } {
    return attitudeFromQuat(this.quat);
  }

  get altitude(): number {
    return this.pos.y - this.world.terrainHeight(this.pos.x, this.pos.z);
  }

  get airspeed(): number {
    return vlen(this.vel) * 3.6;
  }

  get upVector(): Vec3 {
    return qrotate(this.quat, { x: 0, y: 1, z: 0 });
  }

  get forwardVector(): Vec3 {
    return qrotate(this.quat, { x: 0, y: 0, z: -1 });
  }

  /** Throttle command that balances weight with the current pack, for the spring throttle. */
  hoverThrottle(): number {
    const weight = this.config.mass * GRAVITY;
    const motor = this.config.motors;
    // Thrust is maxThrust * (command * voltageScale)^(2 * exponent), so invert
    // that curve instead of assuming a linear command-to-thrust relationship.
    const inverseExponent = 1 / (2 * motor.throttleExponent);
    const nominalFraction = Math.pow(weight / (4 * motor.maxThrustPerMotor), inverseExponent);
    const fullPack = 4.2 * this.config.battery.cells;
    let command = nominalFraction;
    for (let i = 0; i < 4; i++) {
      const current = this.battery.currentForCommand(command);
      const loaded = this.battery.openCircuitVoltage - current * this.config.battery.internalResistance;
      const scale = Math.max(0.7, loaded / fullPack);
      command = clamp(nominalFraction / scale, 0.12, 0.75);
    }
    return command;
  }

  reset(): void {
    const spawn = this.spawnPoint();
    this.time = 0;
    this.pos = { ...spawn };
    this.vel = { x: 0, y: 0, z: 0 };
    this.quat = qIdentity();
    this.angVel = { x: 0, y: 0, z: 0 };
    this.armed = false;
    this.crashed = false;
    this.landed = false;
    this.crashReason = '';
    this.impactSpeed = 0;
    this.mode = 'ACRO';
    this.motors.reset();
    this.battery.reset();
    this.battery.update(this.config.battery.idleCurrent, 0);
    this.rollPid.reset();
    this.pitchPid.reset();
    this.yawPid.reset();
    this.lastRateSetpoint = { roll: 0, pitch: 0, yaw: 0 };
    this.control = { ...ZERO_CONTROL };
    this.lastPropwash = 0;
  }

  spawnPoint(): Vec3 {
    const base = this.world.basePosition;
    const x = base.x;
    const z = base.z;
    return { x, y: this.world.terrainHeight(x, z) + this.config.collisionRadius + 0.28, z };
  }

  arm(): boolean {
    if (this.crashed) return false;
    this.armed = true;
    this.landed = false;
    return true;
  }

  disarm(): void {
    this.armed = false;
  }

  toggleMode(): FlightMode {
    this.mode = this.mode === 'ACRO' ? 'ANGLE' : 'ACRO';
    return this.mode;
  }

  setMode(mode: FlightMode): void {
    this.mode = mode;
  }

  crash(reason: string): void {
    this.crashed = true;
    this.armed = false;
    this.vel = { x: 0, y: 0, z: 0 };
    this.angVel = { x: 0, y: 0, z: 0 };
    this.crashReason = reason;
  }

  private rateSetpoints(input: ControlInput): RateSetpoint {
    if (this.mode === 'ACRO') {
      return stickToRates(input.roll, input.pitch, input.yaw, this.config.rates);
    }

    const attitude = this.attitude;
    const maximum = this.config.maxAngleMode;
    const targetRoll = input.roll * maximum;
    const targetPitch = input.pitch * maximum;
    const up = this.upVector;
    const inverted = up.y < 0.15;
    if (inverted) {
      // Do not fight the pilot while inverted; hand back direct rates.
      return stickToRates(input.roll, input.pitch, input.yaw, this.config.rates);
    }
    const rollError = targetRoll - attitude.roll;
    const pitchError = targetPitch - attitude.pitch;
    const gain = this.config.levelGain;
    const limit = 260;
    return {
      roll: clamp(rollError * gain, -limit, limit),
      pitch: clamp(pitchError * gain, -limit, limit),
      yaw: stickToRates(0, 0, input.yaw, this.config.rates).yaw,
    };
  }

  step(input: ControlInput, dt: number): void {
    this.time += dt;
    this.control = {
      throttle: clamp(input.throttle, 0, 1),
      roll: clamp(input.roll, -1, 1),
      pitch: clamp(input.pitch, -1, 1),
      yaw: clamp(input.yaw, -1, 1),
    };

    const groundY = this.world.terrainHeight(this.pos.x, this.pos.z);
    const height = this.pos.y - groundY;

    if (this.crashed) {
      this.motors.update([0, 0, 0, 0], dt, 1);
      this.battery.update(this.config.battery.idleCurrent, dt);
      return;
    }

    if (!this.armed) {
      this.motors.update([0, 0, 0, 0], dt, 1);
      this.vel.y -= GRAVITY * dt;
      this.pos = vadd(this.pos, vscale(this.vel, dt));
      this.settleOnGround(groundY);
      this.battery.update(this.config.battery.idleCurrent, dt);
      return;
    }

    const setpoint = this.rateSetpoints(this.control);
    this.lastRateSetpoint = setpoint;

    const measuredPitch = rad2deg(this.angVel.x);
    const measuredYaw = -rad2deg(this.angVel.y);
    const measuredRoll = -rad2deg(this.angVel.z);

    const filterAlpha = dTermAlpha(dt, this.config.pid.dTermCutoffHz);
    const uPitch = this.pitchPid.update(
      setpoint.pitch,
      measuredPitch,
      this.config.pid.pitch,
      dt,
      filterAlpha,
    );
    const uYaw = this.yawPid.update(setpoint.yaw, measuredYaw, this.config.pid.yaw, dt, filterAlpha);
    const uRoll = this.rollPid.update(setpoint.roll, measuredRoll, this.config.pid.roll, dt, filterAlpha);

    const throttle = this.control.throttle;
    const mix = this.config.pid.mixerGain;
    const rollMix = uRoll * mix;
    const pitchMix = uPitch * mix;
    const yawMix = uYaw * mix;

    // X-configuration mixer. Positive roll = right, positive pitch = nose up,
    // positive yaw = nose right.
    const commands = [
      throttle - rollMix + pitchMix + yawMix, // FR
      throttle + rollMix + pitchMix - yawMix, // FL
      throttle + rollMix - pitchMix + yawMix, // RL
      throttle - rollMix - pitchMix - yawMix, // RR
    ].map((c) => clamp(c, 0, 1));

    const packFull = 4.2 * this.config.battery.cells;
    const voltageScale = clamp(this.battery.voltage / packFull, 0.55, 1.02);
    const avgCommand = (commands[0] + commands[1] + commands[2] + commands[3]) / 4;
    this.battery.update(this.battery.currentForCommand(avgCommand), dt);
    this.motors.update(commands, dt, voltageScale);

    const groundFactor = groundEffectFactor(height, this.config.aero);
    const densityFactor = clamp(1 - this.pos.y * 0.00005, 0.88, 1);
    const wind = windAt(this.time, this.config.aero);
    const airspeedFactor = thrustLossFactor(
      axialAirspeed(this.vel, wind, this.quat),
      this.config.aero,
    );

    let force = { x: 0, y: -this.config.mass * GRAVITY, z: 0 };
    let torque = { x: 0, y: 0, z: 0 };

    for (let i = 0; i < 4; i++) {
      const thrust =
        this.motors.thrust(i) * groundFactor * densityFactor * airspeedFactor;
      const g = this.geometry[i];
      // Thrust acts along body +Y; torque = r x F.
      torque.x += -g.z * thrust;
      torque.z += g.x * thrust;
      torque.y += -g.spin * this.config.motors.torquePerThrust * thrust;
    }

    const bodyUp = this.upVector;
    force = vadd(
      force,
      vscale(bodyUp, this.motors.totalThrust() * groundFactor * densityFactor * airspeedFactor),
    );

    force = vadd(force, dragForce(this.vel, wind, this.quat, this.config.aero));

    const prop = propwash(this.time, this.vel.y, Math.max(0, height), throttle, this.config.aero);
    force.y += prop.forceY;
    torque.x += prop.torqueX;
    torque.z += prop.torqueZ;
    this.lastPropwash = prop.intensity;

    torque = vsub2(torque, vscale(this.angVel, this.config.aero.angularDrag));

    const inertia = this.config.inertia;
    const omega = this.angVel;
    const angularMomentum = { x: inertia.x * omega.x, y: inertia.y * omega.y, z: inertia.z * omega.z };
    const gyroscopic = vcross(omega, angularMomentum);

    const angularAccel = {
      x: (torque.x - gyroscopic.x) / inertia.x,
      y: (torque.y - gyroscopic.y) / inertia.y,
      z: (torque.z - gyroscopic.z) / inertia.z,
    };

    this.angVel = vadd(this.angVel, vscale(angularAccel, dt));
    this.quat = integrateQuat(this.quat, this.angVel, dt);
    this.vel = vadd(this.vel, vscale(force, dt / this.config.mass));
    this.pos = vadd(this.pos, vscale(this.vel, dt));

    this.landed = false;
    this.handleCollisions(groundY);
  }

  private handleCollisions(groundY: number): void {
    const radius = this.config.collisionRadius;
    const bottom = this.pos.y - radius;

    for (const box of this.world.colliders) {
      const minX = box.center.x - box.half.x;
      const maxX = box.center.x + box.half.x;
      const minY = box.center.y - box.half.y;
      const maxY = box.center.y + box.half.y;
      const minZ = box.center.z - box.half.z;
      const maxZ = box.center.z + box.half.z;
      const cx = clamp(this.pos.x, minX, maxX);
      const cy = clamp(this.pos.y, minY, maxY);
      const cz = clamp(this.pos.z, minZ, maxZ);
      const dx = this.pos.x - cx;
      const dy = this.pos.y - cy;
      const dz = this.pos.z - cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq < radius * radius) {
        const normal = vlen({ x: dx, y: dy, z: dz }) > 1e-5 ? { x: dx, y: dy, z: dz } : { x: 0, y: 1, z: 0 };
        const length = Math.max(vlen(normal), 1e-5);
        const n = vscale(normal, 1 / length);
        const speed = vlen(this.vel);
        if (speed > 3.4) {
          this.impactSpeed = speed;
          this.crash(`IMPACT ${speed.toFixed(1)} m/s`);
          return;
        }
        // Low-speed bump: push out and shed the inward velocity.
        this.pos = vadd(this.pos, vscale(n, radius - Math.sqrt(distSq) + 0.01));
        const into = vdot(this.vel, n);
        if (into < 0) this.vel = vsub2(this.vel, vscale(n, into * 1.3));
        this.angVel = vscale(this.angVel, 0.78);
      }
    }

    if (this.crashed) return;

    if (bottom <= groundY) {
      const impact = -this.vel.y;
      const horizontal = Math.hypot(this.vel.x, this.vel.z);
      const tilt = Math.abs(this.attitude.roll) + Math.abs(this.attitude.pitch);
      if (impact > 4.2 || horizontal > 7 || tilt > 62) {
        this.impactSpeed = Math.max(impact, horizontal);
        this.crash(`TERRAIN ${Math.max(impact, horizontal).toFixed(1)} m/s`);
        return;
      }
      this.pos.y = groundY + radius;
      if (this.vel.y < 0) this.vel.y = 0;
      this.vel.x *= 0.86;
      this.vel.z *= 0.86;
      this.angVel = vscale(this.angVel, 0.7);
      this.landed = true;
    }

    const distance = Math.hypot(this.pos.x, this.pos.z);
    if (distance > 460 || this.pos.y > 380) {
      this.crash('LOST LINK');
    }
  }

  private settleOnGround(groundY: number): void {
    const radius = this.config.collisionRadius;
    if (this.pos.y - radius <= groundY) {
      this.pos.y = groundY + radius;
      if (this.vel.y < 0) this.vel.y = 0;
      this.vel.x *= 0.8;
      this.vel.z *= 0.8;
      this.angVel = vscale(this.angVel, 0.6);
      this.landed = true;
      this.quat = qIdentity();
    }
  }

  snapshot(): QuadSnapshot {
    return {
      time: this.time,
      pos: { ...this.pos },
      vel: { ...this.vel },
      quat: { ...this.quat },
      angVel: { ...this.angVel },
      motorRpms: [...this.motors.rpm],
      motorCommands: [...this.motors.command],
      armed: this.armed,
      crashed: this.crashed,
      landed: this.landed,
      mode: this.mode,
      battery: this.battery.snapshot(),
      altitude: this.altitude,
      airspeed: this.airspeed,
      attitude: this.attitude,
      propwash: this.lastPropwash,
    };
  }
}

/** Local subtraction kept separate to make the torque math above readable. */
function vsub2(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export { GRAVITY };
