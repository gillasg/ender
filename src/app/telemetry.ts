import type { QuadSnapshot } from '../sim/quad';
import type { ControlInput, FlightMode } from '../sim/types';

export interface TelemetrySample {
  t_ms: number;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  vel: { x: number; y: number; z: number };
  angVel: { x: number; y: number; z: number };
  motorRpms: number[];
  sticks: { throttle: number; roll: number; pitch: number; yaw: number };
  mode: FlightMode;
}

/**
 * Episode recorder. Samples at 100 Hz and exports newline-delimited JSON so the
 * exact stick -> state sequence can drive behavioural cloning in Phase 2.
 */
export class TelemetryRecorder {
  recording = false;
  samples: TelemetrySample[] = [];
  private startTime = 0;
  private lastSampleTime = 0;
  startedAt = 0;
  private maxSamples = 240_000;

  start(timeSeconds: number): void {
    this.recording = true;
    this.samples = [];
    this.startTime = timeSeconds;
    this.startedAt = Date.now();
    this.lastSampleTime = -Infinity;
  }

  stop(): void {
    this.recording = false;
  }

  toggle(timeSeconds: number): boolean {
    if (this.recording) this.stop();
    else this.start(timeSeconds);
    return this.recording;
  }

  sample(timeSeconds: number, snapshot: QuadSnapshot, sticks: ControlInput, mode: FlightMode): void {
    if (!this.recording) return;
    if (timeSeconds - this.lastSampleTime < 0.0099) return;
    this.lastSampleTime = timeSeconds;
    this.samples.push({
      t_ms: Math.round((timeSeconds - this.startTime) * 1000),
      pos: { x: snapshot.pos.x, y: snapshot.pos.y, z: snapshot.pos.z },
      quat: { ...snapshot.quat },
      vel: { ...snapshot.vel },
      angVel: { ...snapshot.angVel },
      motorRpms: [...snapshot.motorRpms],
      sticks: { throttle: sticks.throttle, roll: sticks.roll, pitch: sticks.pitch, yaw: sticks.yaw },
      mode,
    });
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  get durationSeconds(): number {
    return this.samples.length ? this.samples[this.samples.length - 1].t_ms / 1000 : 0;
  }

  toJsonl(): string {
    return this.samples.map((s) => JSON.stringify(s)).join('\n');
  }

  download(): void {
    const blob = new Blob([this.toJsonl() + '\n'], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    anchor.href = url;
    anchor.download = `ender-flight-${stamp}.jsonl`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
}

export interface ReplayFrame {
  t: number;
  pos: { x: number; y: number; z: number };
  quat: { x: number; y: number; z: number; w: number };
  vel: { x: number; y: number; z: number };
}

/** Compact 60 Hz trace of the last run, used for the instant replay. */
export class RunTrace {
  frames: ReplayFrame[] = [];
  private last = -Infinity;
  private startedAt = 0;

  start(time: number): void {
    this.frames = [];
    this.startedAt = time;
    this.last = -Infinity;
  }

  sample(time: number, snapshot: QuadSnapshot): void {
    if (time - this.last < 1 / 60) return;
    if (this.frames.length > 30000) return;
    this.last = time;
    this.frames.push({
      t: time - this.startedAt,
      pos: { ...snapshot.pos },
      quat: { ...snapshot.quat },
      vel: { ...snapshot.vel },
    });
  }

  get duration(): number {
    return this.frames.length ? this.frames[this.frames.length - 1].t : 0;
  }
}
