import * as THREE from 'three';
import { buildTerrain, terrainHeight } from './terrain';
import { buildCompound, buildLaunchPad, type LaunchPadResult } from './props';
import { GateCourse } from './gates';
import { Convoy } from './vehicles';
import type { AabbCollider, CollisionWorld } from '../sim/types';
import type { Vec3 } from '../sim/math';
import { clamp } from '../sim/math';

export interface LinkStatus {
  lq: number;
  distance: number;
  blocked: boolean;
}

export class Arena implements CollisionWorld {
  scene: THREE.Scene;
  colliders: AabbCollider[] = [];
  basePosition: Vec3;
  gates: GateCourse;
  convoy: Convoy;
  launchPad: LaunchPadResult;
  private beacons: THREE.Mesh[];
  private lastLink: LinkStatus = { lq: 100, distance: 0, blocked: false };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    buildTerrain(scene);
    const compound = buildCompound(scene);
    this.colliders = compound.colliders;
    this.beacons = compound.beacons;
    this.launchPad = buildLaunchPad(scene);
    this.gates = new GateCourse(scene);
    this.convoy = new Convoy(scene);
    const ground = terrainHeight(0, 0);
    this.basePosition = { x: 0, y: ground + 0.6, z: 0 };
  }

  terrainHeight(x: number, z: number): number {
    return terrainHeight(x, z);
  }

  update(dt: number, time: number): void {
    this.gates.update(time);
    this.convoy.update(dt, time);
    for (let i = 0; i < this.beacons.length; i++) {
      const pulse = 0.55 + 0.45 * Math.abs(Math.sin(time * (1.6 + i * 0.13) + i));
      this.beacons[i].scale.setScalar(0.7 + pulse * 0.9);
    }
    this.launchPad.ring.rotation.z += dt * 0.25;
    for (let i = 0; i < this.launchPad.lights.length; i++) {
      const pulse = 0.6 + 0.4 * Math.sin(time * 3.4 + i * 1.9);
      this.launchPad.lights[i].scale.setScalar(0.75 + pulse * 0.5);
    }
  }

  /** True if the segment is clear of terrain and buildings. */
  lineOfSight(from: Vec3, to: Vec3): boolean {
    const steps = 34;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t;
      const z = from.z + (to.z - from.z) * t;
      if (terrainHeight(x, z) > y - 0.25) return false;
      for (const box of this.colliders) {
        if (
          Math.abs(x - box.center.x) < box.half.x + 0.2 &&
          Math.abs(y - box.center.y) < box.half.y + 0.2 &&
          Math.abs(z - box.center.z) < box.half.z + 0.2
        ) {
          return false;
        }
      }
    }
    return true;
  }

  /** Analog link budget: distance falloff plus hard occlusion behind terrain/buildings. */
  linkStatus(position: Vec3): LinkStatus {
    const base = this.basePosition;
    const distance = Math.hypot(position.x - base.x, position.y - base.y, position.z - base.z);
    let lq = clamp(100 * Math.exp(-distance / 620), 3, 100);
    const blocked = !this.lineOfSight(position, { x: base.x, y: base.y + 1.4, z: base.z });
    if (blocked) lq *= 0.34;
    if (distance > 420) lq *= clamp(1 - (distance - 420) / 420, 0.12, 1);
    this.lastLink = { lq, distance, blocked };
    return this.lastLink;
  }

  get lastLinkStatus(): LinkStatus {
    return this.lastLink;
  }

  reset(): void {
    this.gates.reset();
    this.convoy.reset();
  }
}
