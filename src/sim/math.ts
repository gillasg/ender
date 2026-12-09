export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const deg2rad = (d: number): number => (d * Math.PI) / 180;
export const rad2deg = (r: number): number => (r * 180) / Math.PI;

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });

export const vadd = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const vsub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const vscale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const vdot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const vcross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const vlen = (a: Vec3): number => Math.sqrt(vdot(a, a));
export const vnorm = (a: Vec3): Vec3 => {
  const l = vlen(a);
  return l > 1e-9 ? vscale(a, 1 / l) : v3(0, 0, 0);
};

export const qIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

/** Inverse of a unit quaternion (world -> body when q is an orientation). */
export const qconj = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

export const qnormalize = (q: Quat): Quat => {
  const l = Math.hypot(q.x, q.y, q.z, q.w);
  if (l < 1e-9) return qIdentity();
  const inv = 1 / l;
  return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
};

/** Hamilton product a * b. Applies b first, then a. */
export const qmul = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export const qFromAxisAngle = (axis: Vec3, angle: number): Quat => {
  const n = vnorm(axis);
  const s = Math.sin(angle / 2);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(angle / 2) };
};

/** Rotate vector v by quaternion q (body -> world when q is an orientation). */
export const qrotate = (q: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
};

/**
 * Integrate a body-frame angular velocity into an orientation quaternion.
 * Uses the exact first-order quaternion derivative and renormalizes, which is
 * stable for the 500 Hz fixed step used by the simulator.
 */
export const integrateQuat = (q: Quat, omega: Vec3, dt: number): Quat => {
  const halfDt = 0.5 * dt;
  const nx = q.x + halfDt * (q.w * omega.x + q.y * omega.z - q.z * omega.y);
  const ny = q.y + halfDt * (q.w * omega.y + q.z * omega.x - q.x * omega.z);
  const nz = q.z + halfDt * (q.w * omega.z + q.x * omega.y - q.y * omega.x);
  const nw = q.w + halfDt * (-q.x * omega.x - q.y * omega.y - q.z * omega.z);
  return qnormalize({ x: nx, y: ny, z: nz, w: nw });
};

export const qslerp = (a: Quat, b: Quat, t: number): Quat => {
  let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let bx = b.x;
  let by = b.y;
  let bz = b.z;
  let bw = b.w;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  if (dot > 0.9995) {
    return qnormalize({
      x: a.x + (bx - a.x) * t,
      y: a.y + (by - a.y) * t,
      z: a.z + (bz - a.z) * t,
      w: a.w + (bw - a.w) * t,
    });
  }
  const theta0 = Math.acos(clamp(dot, -1, 1));
  const theta = theta0 * t;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
  const s1 = sinTheta / sinTheta0;
  return qnormalize({
    x: a.x * s0 + bx * s1,
    y: a.y * s0 + by * s1,
    z: a.z * s0 + bz * s1,
    w: a.w * s0 + bw * s1,
  });
};

/** Attitude expressed in degrees relative to the world horizon. */
export interface Attitude {
  pitch: number;
  roll: number;
  yaw: number;
}

export const attitudeFromQuat = (q: Quat): Attitude => {
  const up = qrotate(q, v3(0, 1, 0));
  const forward = qrotate(q, v3(0, 0, -1));
  const roll = rad2deg(Math.atan2(up.x, up.y));
  const pitch = rad2deg(Math.atan2(forward.y, Math.hypot(forward.x, forward.z)));
  const yaw = rad2deg(Math.atan2(-forward.x, -forward.z));
  return { pitch, roll, yaw };
};

/** Shortest signed angular difference in degrees, in [-180, 180]. */
export const angleDelta = (target: number, current: number): number =>
  ((((target - current) % 360) + 540) % 360) - 180;

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
