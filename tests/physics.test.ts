import { describe, expect, it } from 'vitest';
import { actualRate } from '../src/sim/rates';
import {
  integrateQuat,
  qFromAxisAngle,
  qIdentity,
  qrotate,
  rad2deg,
  vlen,
} from '../src/sim/math';
import { defaultQuadConfig, flatWorld, type CollisionWorld } from '../src/sim/types';
import { QuadSim } from '../src/sim/quad';
import { Battery } from '../src/sim/battery';
import { dragForce, groundEffectFactor, propwash } from '../src/sim/aero';
import { dTermAlpha, RatePid } from '../src/sim/pid';
import { motorGeometry } from '../src/sim/motors';
import { shapeAxis, shapeThrottle, defaultShaping } from '../src/input/shaping';
import { TelemetryRecorder } from '../src/app/telemetry';

const flat = (): CollisionWorld => flatWorld();

describe('Betaflight Actual Rates', () => {
  it('hits centre sensitivity, max rate and stays monotonic', () => {
    const rates = defaultQuadConfig().rates;
    const axis = rates.roll;
    expect(actualRate(0, axis)).toBeCloseTo(0, 6);
    expect(actualRate(1, axis)).toBeCloseTo(axis.maxRate, 5);
    expect(actualRate(-1, axis)).toBeCloseTo(-axis.maxRate, 5);
    // Near centre the centre-sensitivity term dominates.
    expect(actualRate(0.00001, axis) / 0.00001).toBeCloseTo(axis.centerSensitivity, 0);
    let previous = -Infinity;
    for (let x = 0; x <= 1.0001; x += 0.01) {
      const rate = actualRate(x, axis);
      expect(rate).toBeGreaterThanOrEqual(previous - 1e-6);
      previous = rate;
    }
  });

  it('has symmetric expo behaviour and per-axis presets', () => {
    const cfg = defaultQuadConfig();
    for (const preset of Object.values(cfg.ratePresets)) {
      for (const axis of [preset.roll, preset.pitch, preset.yaw]) {
        expect(actualRate(-0.6, axis)).toBeCloseTo(-actualRate(0.6, axis), 8);
      }
    }
    const cinematic = cfg.ratePresets.cinematic.roll;
    const interceptor = cfg.ratePresets.interceptor.roll;
    expect(actualRate(1, cinematic)).toBe(380);
    expect(actualRate(1, interceptor)).toBe(1150);
  });
});

describe('quaternion integration', () => {
  it('keeps unit length while spinning for 60 seconds', () => {
    let q = qIdentity();
    const omega = { x: 3.1, y: -2.3, z: 4.7 };
    for (let i = 0; i < 30000; i++) {
      q = integrateQuat(q, omega, 1 / 500);
    }
    expect(Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1)).toBeLessThan(1e-9);
    const rotated = qrotate(q, { x: 0, y: 0, z: -1 });
    expect(Math.abs(vlen(rotated) - 1)).toBeLessThan(1e-9);
  });

  it('matches an analytic rotation about one axis', () => {
    let q = qIdentity();
    const omega = { x: 0, y: 0, z: 1 };
    for (let i = 0; i < 500; i++) q = integrateQuat(q, omega, 1 / 500);
    const up = qrotate(q, { x: 0, y: 1, z: 0 });
    // One second of +1 rad/s about +Z: up tilts to -X.
    expect(up.x).toBeCloseTo(-Math.sin(1), 3);
    expect(up.y).toBeCloseTo(Math.cos(1), 3);
  });
});

describe('hover equilibrium', () => {
  it('holds altitude at calibrated spring hover throttle', () => {
    const sim = new QuadSim(defaultQuadConfig(), flat());
    sim.pos.y = 20;
    sim.armed = true;
    const hover = sim.hoverThrottle();
    for (let i = 0; i < 1500; i++) {
      sim.step({ throttle: hover, roll: 0, pitch: 0, yaw: 0 }, 1 / 500);
    }
    expect(Math.abs(sim.vel.y)).toBeLessThan(1.1);
    expect(sim.altitude).toBeGreaterThan(18);
    expect(sim.crashed).toBe(false);
  });

  it('climbs on full throttle and descends on idle', () => {
    const sim = new QuadSim(defaultQuadConfig(), flat());
    sim.pos.y = 20;
    sim.armed = true;
    for (let i = 0; i < 300; i++) sim.step({ throttle: 1, roll: 0, pitch: 0, yaw: 0 }, 1 / 500);
    expect(sim.vel.y).toBeGreaterThan(8);
    const sim2 = new QuadSim(defaultQuadConfig(), flat());
    sim2.pos.y = 20;
    sim2.armed = true;
    for (let i = 0; i < 500; i++) sim2.step({ throttle: 0, roll: 0, pitch: 0, yaw: 0 }, 1 / 500);
    expect(sim2.vel.y).toBeLessThan(-5);
    expect(sim2.altitude).toBeLessThan(20);
  });
});

describe('battery sag and discharge', () => {
  it('sags more under high current and drains over time', () => {
    const cfg = defaultQuadConfig();
    const battery = new Battery(cfg.battery);
    battery.update(10, 1);
    const lowSag = battery.sag;
    battery.update(80, 1);
    const highSag = battery.sag;
    expect(highSag).toBeGreaterThan(lowSag + 0.5);
    const socBefore = battery.soc;
    for (let i = 0; i < 120; i++) battery.update(60, 1);
    expect(battery.soc).toBeLessThan(socBefore);
    expect(battery.usedMah).toBeGreaterThan(1500);
    expect(battery.voltage).toBeGreaterThan(0);
  });

  it('reports a low pack only after real discharge', () => {
    const battery = new Battery({ ...defaultQuadConfig().battery, capacityAh: 0.2 });
    expect(battery.low).toBe(false);
    for (let i = 0; i < 200; i++) battery.update(60, 1);
    expect(battery.low).toBe(true);
  });
});

describe('ground effect and propwash', () => {
  it('adds lift close to the floor and fades with altitude', () => {
    const cfg = defaultQuadConfig().aero;
    const close = groundEffectFactor(0.1, cfg);
    const far = groundEffectFactor(20, cfg);
    expect(close).toBeGreaterThan(1.15);
    expect(far).toBeCloseTo(1, 2);
    expect(close).toBeGreaterThan(far);
  });

  it('oscillates only while descending through the wake', () => {
    const cfg = defaultQuadConfig().aero;
    const calm = propwash(1.2, 0.3, 3, 0.6, cfg);
    const rough = propwash(1.2, -6, 3, 0.6, cfg);
    expect(calm.intensity).toBe(0);
    expect(rough.intensity).toBeGreaterThan(0.3);
    expect(Math.abs(rough.forceY)).toBeGreaterThan(0);
  });
});

describe('DualShock 4 throttle shaping', () => {
  const shaping = defaultShaping();

  it('centres the left stick on hover in spring mode', () => {
    expect(shapeThrottle(-1, shaping.springHover, 'spring')).toBeCloseTo(1, 5);
    expect(shapeThrottle(0, shaping.springHover, 'spring')).toBeCloseTo(shaping.springHover, 5);
    expect(shapeThrottle(1, shaping.springHover, 'spring')).toBeCloseTo(0, 5);
  });

  it('maps a non-centring radio stick bottom-to-top', () => {
    expect(shapeThrottle(1, shaping.springHover, 'radio')).toBeCloseTo(0, 5);
    expect(shapeThrottle(0, shaping.springHover, 'radio')).toBeCloseTo(0.5, 5);
    expect(shapeThrottle(-1, shaping.springHover, 'radio')).toBeCloseTo(1, 5);
  });

  it('uses analog R2 with L2 as an airbrake cut', () => {
    expect(shapeThrottle(0, shaping.springHover, 'trigger', 0.8, 0)).toBeCloseTo(0.8, 5);
    expect(shapeThrottle(0, shaping.springHover, 'trigger', 0.8, 0.5)).toBeLessThan(0.4);
    expect(shapeThrottle(0, shaping.springHover, 'trigger', 0, 0)).toBe(0);
  });

  it('applies deadzone and inversion around the correct centre', () => {
    expect(shapeAxis(0.04, 0.06, false)).toBe(0);
    expect(shapeAxis(0.12, 0.06, false)).toBeCloseTo(0.0638, 4);
    expect(shapeAxis(0.4, 0, true)).toBeCloseTo(-0.4, 5);
  });
});


describe('angle mode self-levelling', () => {
  it('recovers from a 30 degree bank with centred sticks', () => {
    const sim = new QuadSim(defaultQuadConfig(), flatWorld());
    sim.pos.y = 25;
    sim.armed = true;
    sim.mode = 'ANGLE';
    sim.quat = qFromAxisAngle({ x: 0, y: 0, z: 1 }, (-30 * Math.PI) / 180);
    const hover = sim.hoverThrottle();
    for (let i = 0; i < 1250; i++) {
      sim.step({ throttle: hover, roll: 0, pitch: 0, yaw: 0 }, 1 / 500);
    }
    expect(Math.abs(sim.attitude.roll)).toBeLessThan(2.5);
    expect(Math.abs(rad2deg(sim.angVel.z))).toBeLessThan(4);
    expect(sim.crashed).toBe(false);
  });
});

describe('5-inch 6S airframe', () => {
  it('has an 8:1 thrust-to-weight ratio and a 225 mm motor diagonal', () => {
    const cfg = defaultQuadConfig();
    const g = 9.80665;
    const twr = (4 * cfg.motors.maxThrustPerMotor) / (cfg.mass * g);
    expect(twr).toBeGreaterThanOrEqual(7);
    expect(twr).toBeLessThanOrEqual(10);
    expect(twr).toBeCloseTo(8, 1);

    const geometry = motorGeometry(cfg.armLength);
    const diagonal = Math.hypot(geometry[0].x - geometry[2].x, geometry[0].z - geometry[2].z);
    expect(diagonal * 1000).toBeGreaterThan(210);
    expect(diagonal * 1000).toBeLessThan(240);
    expect(Math.abs(diagonal * 1000 - 225)).toBeLessThan(3);
  });

  it('hovers around a quarter stick instead of half stick', () => {
    const sim = new QuadSim(defaultQuadConfig(), flatWorld());
    const hover = sim.hoverThrottle();
    expect(hover).toBeGreaterThan(0.22);
    expect(hover).toBeLessThan(0.3);
  });

  it('puts the largest inertia on yaw and keeps roll/pitch light', () => {
    const cfg = defaultQuadConfig();
    expect(cfg.inertia.y).toBeGreaterThan(cfg.inertia.x);
    expect(cfg.inertia.y).toBeGreaterThan(cfg.inertia.z);
    expect(cfg.inertia.x).toBeLessThan(0.004);
    expect(cfg.inertia.z).toBeLessThan(0.004);
  });
});

describe('body-frame drag and top speed', () => {
  it('uses anisotropic drag that is lowest head-on and highest through the plates', () => {
    const cfg = defaultQuadConfig();
    const noWind = { x: 0, y: 0, z: 0 };
    const speed = 30;
    const forward = vlen(dragForce({ x: 0, y: 0, z: -speed }, noWind, qIdentity(), cfg.aero));
    const lateral = vlen(dragForce({ x: speed, y: 0, z: 0 }, noWind, qIdentity(), cfg.aero));
    const vertical = vlen(dragForce({ x: 0, y: -speed, z: 0 }, noWind, qIdentity(), cfg.aero));
    expect(lateral).toBeGreaterThan(forward);
    expect(vertical).toBeGreaterThan(lateral);
    // Frontal CdA = 2 * quadratic / rho, which must stay near a real 5" quad.
    const frontalCdA = (2 * cfg.aero.dragBody.forward.quadratic) / 1.225;
    expect(frontalCdA).toBeGreaterThan(0.006);
    expect(frontalCdA).toBeLessThan(0.02);
  });

  it('reaches a realistic 45-60 m/s top speed at full throttle', () => {
    const cfg = defaultQuadConfig();
    const sim = new QuadSim(cfg, flatWorld());
    sim.pos = { x: 0, y: 300, z: 0 };
    sim.vel = { x: 0, y: 0, z: 0 };
    sim.armed = true;
    const attitude = qFromAxisAngle({ x: 1, y: 0, z: 0 }, (-70 * Math.PI) / 180);
    let topSpeed = 0;
    for (let i = 0; i < 500 * 7; i++) {
      sim.quat = attitude;
      sim.angVel = { x: 0, y: 0, z: 0 };
      sim.step({ throttle: 1, roll: 0, pitch: 0, yaw: 0 }, 1 / 500);
      topSpeed = Math.max(topSpeed, Math.hypot(sim.vel.x, sim.vel.z));
    }
    expect(sim.crashed).toBe(false);
    expect(topSpeed).toBeGreaterThan(42);
    expect(topSpeed).toBeLessThan(60);
  });
});

describe('D-term filtering and feedforward', () => {
  it('runs a Betaflight-class D-term cutoff instead of a 13 Hz lag', () => {
    const cfg = defaultQuadConfig();
    expect(cfg.pid.dTermCutoffHz).toBeGreaterThanOrEqual(75);
    expect(cfg.pid.dTermCutoffHz).toBeLessThanOrEqual(150);
    const alpha = dTermAlpha(1 / 500, cfg.pid.dTermCutoffHz);
    expect(alpha).toBeGreaterThan(0.45);
    expect(alpha).toBeLessThan(0.75);
    // The old 12 ms filter was roughly 13 Hz and far slower per step.
    expect(alpha).toBeGreaterThan(dTermAlpha(1 / 500, 13) * 3);
    expect(dTermAlpha(1 / 500, 13)).toBeLessThan(0.2);
  });

  it('adds a transient setpoint feedforward kick', () => {
    const gains = { kp: 0, ki: 0, kd: 0, ff: 0.000002 };
    const pid = new RatePid();
    const alpha = dTermAlpha(1 / 500, 100);
    const kick = pid.update(400, 0, gains, 1 / 500, alpha);
    expect(kick).toBeGreaterThan(0.1);
    expect(kick).toBeLessThanOrEqual(1);
    let settled = kick;
    for (let i = 0; i < 60; i++) settled = pid.update(400, 0, gains, 1 / 500, alpha);
    expect(Math.abs(settled)).toBeLessThan(kick * 0.2);
  });

  it('tracks a full-stick roll step crisply without ringing', () => {
    const cfg = defaultQuadConfig();
    const sim = new QuadSim(cfg, flatWorld());
    sim.pos.y = 100;
    sim.armed = true;
    const hover = sim.hoverThrottle();
    const target = cfg.rates.roll.maxRate;
    let peak = 0;
    let riseMs = -1;
    let settleMs = -1;
    for (let i = 0; i < 500 * 2; i++) {
      sim.step({ throttle: hover, roll: i > 50 ? 1 : 0, pitch: 0, yaw: 0 }, 1 / 500);
      const rate = Math.abs(rad2deg(-sim.angVel.z));
      peak = Math.max(peak, rate);
      const elapsed = (i - 50) * 2;
      if (riseMs < 0 && rate > target * 0.9) riseMs = elapsed;
      if (riseMs >= 0 && settleMs < 0 && Math.abs(rate - target) < target * 0.05) settleMs = elapsed;
    }
    expect(riseMs).toBeGreaterThan(0);
    expect(riseMs).toBeLessThan(150);
    expect(settleMs).toBeGreaterThan(0);
    expect(settleMs).toBeLessThan(300);
    expect(peak / target).toBeLessThan(1.25);
    expect(peak / target).toBeGreaterThan(0.95);
  });
});

describe('deterministic simulation', () => {
  it('reproduces identical state for identical inputs', () => {
    const run = () => {
      const sim = new QuadSim(defaultQuadConfig(), flatWorld());
      sim.pos.y = 300;
      sim.armed = true;
      for (let i = 0; i < 2000; i++) {
        const t = i / 500;
        sim.step(
          {
            throttle: 0.3 + 0.05 * Math.sin(t * 3.1),
            roll: 0.15 * Math.sin(t * 4.7),
            pitch: 0.1 * Math.cos(t * 3.3),
            yaw: 0.12 * Math.sin(t * 2.2),
          },
          1 / 500,
        );
      }
      return sim.snapshot();
    };
    const first = run();
    const second = run();
    expect(second).toEqual(first);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});

describe('telemetry recorder', () => {
  it('captures 100 Hz samples with the Phase 2 episode schema', () => {
    const sim = new QuadSim(defaultQuadConfig(), flatWorld());
    sim.pos.y = 12;
    const recorder = new TelemetryRecorder();
    recorder.start(10);
    for (let i = 0; i < 20; i++) {
      recorder.sample(10 + i * 0.01, sim.snapshot(), { throttle: 0.5, roll: 0.1, pitch: -0.2, yaw: 0.3 }, 'ACRO');
    }
    recorder.stop();
    expect(recorder.samples.length).toBeGreaterThanOrEqual(18);
    const line = recorder.toJsonl().split('\n')[0];
    const parsed = JSON.parse(line);
    expect(Object.keys(parsed).sort()).toEqual(
      ['angVel', 'mode', 'motorRpms', 'pos', 'quat', 'sticks', 't_ms', 'vel'].sort(),
    );
    expect(parsed.motorRpms).toHaveLength(4);
    expect(parsed.mode).toBe('ACRO');
    expect(parsed.sticks.throttle).toBe(0.5);
    expect(typeof parsed.t_ms).toBe('number');
  });
});
