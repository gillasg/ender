import { qrotate, vlen, vnorm, type Vec3 } from '../sim/math';
import type { QuadSim } from '../sim/quad';
import type { Arena } from '../world/arena';
import type { MissionMode } from './settings';

export interface MissionInfo {
  title: string;
  targetLabel: string;
  targetDistance: number;
  targetBearing: number;
  timer: number;
  score: number;
  gate: string;
  status: string;
}

export interface MissionStat {
  label: string;
  value: string;
}

export interface MissionResult {
  title: string;
  success: boolean;
  score: number;
  stats: MissionStat[];
  duration: number;
}

export class MissionController {
  mode: MissionMode = 'free';
  running = false;
  complete = false;
  score = 0;
  elapsed = 0;
  timeLimit = 0;
  result: MissionResult | null = null;
  toasts: string[] = [];
  bestSplit = 0;

  reset(mode: MissionMode): void {
    this.mode = mode;
    this.running = false;
    this.complete = false;
    this.score = 0;
    this.elapsed = 0;
    this.timeLimit = mode === 'intercept' ? 120 : mode === 'gates' ? 180 : 0;
    this.result = null;
    this.toasts = [];
    this.bestSplit = 0;
  }

  start(): void {
    if (this.running || this.complete) return;
    this.running = true;
  }

  private finish(success: boolean, sim: QuadSim, arena: Arena): void {
    this.running = false;
    this.complete = true;
    const stats: MissionStat[] = [];
    if (this.mode === 'intercept') {
      const hits = arena.convoy.vehicles.filter((v) => v.destroyed).length;
      stats.push({ label: 'CONVOY', value: `${hits} / ${arena.convoy.vehicles.length}` });
      stats.push({ label: 'TIME', value: `${this.elapsed.toFixed(1)}s` });
      stats.push({ label: 'BEST SPLIT', value: this.bestSplit > 0 ? `${this.bestSplit.toFixed(0)} pts` : '—' });
      if (success) this.score += Math.max(0, Math.round((this.timeLimit - this.elapsed) * 12));
    } else if (this.mode === 'gates') {
      stats.push({ label: 'GATES', value: `${arena.gates.passed.size} / ${arena.gates.gates.length}` });
      stats.push({ label: 'TIME', value: `${this.elapsed.toFixed(2)}s` });
      stats.push({ label: 'AVG SPEED', value: `${(arena.gates.gates.length * 30 / Math.max(this.elapsed, 1)).toFixed(0)} m/s` });
      if (success) this.score = Math.max(0, Math.round(12000 - this.elapsed * 42));
    } else {
      stats.push({ label: 'FLIGHT', value: `${this.elapsed.toFixed(0)}s` });
    }
    void sim;
    this.result = {
      title:
        this.mode === 'intercept'
          ? success
            ? 'CONVOY NEUTRALISED'
            : 'CONVOY ESCAPED'
          : this.mode === 'gates'
            ? success
              ? 'COURSE COMPLETE'
              : 'RUN EXPIRED'
            : 'FLIGHT LOGGED',
      success,
      score: Math.round(this.score),
      stats,
      duration: this.elapsed,
    };
  }

  abort(sim: QuadSim, arena: Arena): void {
    if (this.running) this.finish(false, sim, arena);
  }

  updateStep(dt: number, prevPos: Vec3, sim: QuadSim, arena: Arena): void {
    if (!this.running || this.complete) return;
    this.elapsed += dt;
    if (this.timeLimit > 0 && this.elapsed >= this.timeLimit) {
      this.finish(false, sim, arena);
      return;
    }
    if (this.mode === 'intercept') {
      for (const vehicle of arena.convoy.vehicles) {
        if (vehicle.destroyed) continue;
        const distance = Math.hypot(
          sim.pos.x - vehicle.position.x,
          sim.pos.y - vehicle.position.y,
          sim.pos.z - vehicle.position.z,
        );
        if (distance <= 4.6 && sim.armed && !sim.crashed) {
          arena.convoy.hit(vehicle, sim.time);
          const proximity = Math.round(250 * (1 - distance / 4.6));
          const speed = Math.round(200 * Math.min(1, vlen(sim.vel) / 24));
          const timeBonus = Math.round(150 * Math.max(0, 1 - this.elapsed / Math.max(this.timeLimit, 1)));
          const gained = 400 + proximity + speed + timeBonus;
          this.score += gained;
          this.bestSplit = Math.max(this.bestSplit, gained);
          this.toasts.push(`${vehicle.name} INTERCEPTED  +${gained}`);
          if (arena.convoy.remaining() === 0) {
            this.finish(true, sim, arena);
            return;
          }
        }
      }
    } else if (this.mode === 'gates') {
      if (sim.armed && !sim.crashed) {
        const passed = arena.gates.checkPass(prevPos, sim.pos);
        if (passed >= 0) {
          this.toasts.push(`GATE ${passed + 1} CLEARED`);
          if (arena.gates.complete) {
            this.finish(true, sim, arena);
            return;
          }
        }
      }
    }
  }

  missionInfo(sim: QuadSim, arena: Arena): MissionInfo {
    const timer = this.mode === 'intercept' ? Math.max(0, this.timeLimit - this.elapsed) : this.elapsed;
    let targetLabel = '';
    let targetDistance = 0;
    let targetBearing = 0;
    let gateText = '';
    if (this.mode === 'intercept') {
      const nearest = arena.convoy.nearest(sim.pos);
      if (nearest) {
        targetLabel = `${nearest.vehicle.name} · ${Math.round(nearest.distance)}M`;
        targetDistance = nearest.distance;
        targetBearing = this.relativeBearing(sim, nearest.vehicle.position);
      }
      const remaining = arena.convoy.remaining();
      gateText = `${remaining} TARGET${remaining === 1 ? '' : 'S'} REMAINING`;
    } else if (this.mode === 'gates') {
      const gate = arena.gates.gates[arena.gates.nextIndex];
      if (gate) {
        targetLabel = `GATE ${arena.gates.nextIndex + 1} / ${arena.gates.gates.length}`;
        targetDistance = Math.hypot(
          sim.pos.x - gate.center.x,
          sim.pos.y - gate.center.y,
          sim.pos.z - gate.center.z,
        );
        targetBearing = this.relativeBearing(sim, { x: gate.center.x, y: gate.center.y, z: gate.center.z });
        gateText = `${arena.gates.passed.size} CLEARED`;
      } else {
        targetLabel = 'COURSE COMPLETE';
      }
    }
    return {
      title:
        this.mode === 'intercept' ? 'TARGET INTERCEPT' : this.mode === 'gates' ? 'GATE RUN' : 'FREE FLIGHT',
      targetLabel,
      targetDistance,
      targetBearing,
      timer,
      score: this.score,
      gate: gateText,
      status: this.running ? 'LIVE' : this.complete ? 'COMPLETE' : 'READY',
    };
  }

  relativeBearing(sim: QuadSim, target: Vec3): number {
    const forward = qrotate(sim.quat, { x: 0, y: 0, z: -1 });
    const right = qrotate(sim.quat, { x: 1, y: 0, z: 0 });
    const dx = target.x - sim.pos.x;
    const dy = target.y - sim.pos.y;
    const dz = target.z - sim.pos.z;
    const direction = vnorm({ x: dx, y: dy, z: dz });
    return Math.atan2(direction.x * right.x + direction.y * right.y + direction.z * right.z,
      direction.x * forward.x + direction.y * forward.y + direction.z * forward.z);
  }
}
