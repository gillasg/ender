import * as THREE from 'three';
import { terrainHeight } from './terrain';
import type { Vec3 } from '../sim/math';
import { v3 } from '../sim/math';

export interface Gate {
  index: number;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  group: THREE.Group;
  ring: THREE.Mesh;
  ringMaterial: THREE.MeshBasicMaterial;
  glowMaterial: THREE.MeshBasicMaterial;
  sprite: THREE.Sprite;
}

const gateLayout: { x: number; z: number; altitude: number }[] = [
  { x: 0, z: -33, altitude: 5.5 },
  { x: -20, z: -61, altitude: 9 },
  { x: 16, z: -92, altitude: 7 },
  { x: -18, z: -124, altitude: 11 },
  { x: 10, z: -155, altitude: 8 },
  { x: -24, z: -186, altitude: 13 },
  { x: 20, z: -214, altitude: 10 },
  { x: 0, z: -242, altitude: 15 },
];

function labelSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.font = '700 72px ui-monospace, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#d8fbff';
  ctx.fillText(text, 128, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(3.2, 1.6, 1);
  return sprite;
}

export class GateCourse {
  gates: Gate[] = [];
  nextIndex = 0;
  passed = new Set<number>();
  private activeLight: THREE.PointLight;

  constructor(scene: THREE.Scene) {
    const centers = gateLayout.map((spec) =>
      new THREE.Vector3(spec.x, terrainHeight(spec.x, spec.z) + spec.altitude, spec.z),
    );
    this.activeLight = new THREE.PointLight('#4be6ff', 2.2, 22, 2);
    scene.add(this.activeLight);

    centers.forEach((center, index) => {
      const next = centers[Math.min(index + 1, centers.length - 1)];
      const previous = centers[Math.max(index - 1, 0)];
      const normal = next.clone().sub(previous).normalize();
      if (index === centers.length - 1) normal.copy(center.clone().sub(centers[index - 1]).normalize());

      const group = new THREE.Group();
      group.position.copy(center);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);

      const ringMaterial = new THREE.MeshBasicMaterial({ color: '#ff9d3d' });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3, 0.13, 8, 64), ringMaterial);
      group.add(ring);

      const glowMaterial = new THREE.MeshBasicMaterial({ color: '#ff9d3d', transparent: true, opacity: 0.25, side: THREE.DoubleSide });
      const glow = new THREE.Mesh(new THREE.TorusGeometry(3, 0.36, 8, 64), glowMaterial);
      group.add(glow);

      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 8, 6),
          new THREE.MeshBasicMaterial({ color: '#ffe0a8' }),
        );
        marker.position.set(Math.cos(angle) * 3, Math.sin(angle) * 3, 0);
        group.add(marker);
      }

      const sprite = labelSprite(`G${index + 1}`);
      sprite.position.set(0, 3.75, 0);
      group.add(sprite);

      scene.add(group);
      this.gates.push({
        index,
        center,
        normal,
        radius: 3,
        group,
        ring,
        ringMaterial,
        glowMaterial,
        sprite,
      });
    });
    this.reset();
  }

  reset(): void {
    this.nextIndex = 0;
    this.passed.clear();
    this.refreshColours();
  }

  markPassed(index: number): void {
    this.passed.add(index);
    this.nextIndex = Math.min(index + 1, this.gates.length);
    this.refreshColours();
  }

  get complete(): boolean {
    return this.nextIndex >= this.gates.length;
  }

  private refreshColours(): void {
    for (const gate of this.gates) {
      const passed = this.passed.has(gate.index);
      const next = gate.index === this.nextIndex;
      const color = passed ? '#4fe08b' : next ? '#4be6ff' : '#c9742d';
      gate.ringMaterial.color.set(color);
      gate.glowMaterial.color.set(color);
      gate.glowMaterial.opacity = passed ? 0.08 : next ? 0.42 : 0.16;
      gate.ring.scale.setScalar(next ? 1.04 : 1);
      gate.sprite.material.opacity = passed ? 0.28 : next ? 1 : 0.5;
    }
    const target = this.gates[Math.min(this.nextIndex, this.gates.length - 1)];
    this.activeLight.position.copy(target.center);
  }

  update(time: number): void {
    const next = this.gates[this.nextIndex];
    if (next) {
      const pulse = 1 + Math.sin(time * 4.2) * 0.035;
      next.ring.scale.setScalar(pulse);
      this.activeLight.intensity = 1.7 + Math.sin(time * 4.2) * 0.6;
      this.activeLight.color.set('#4be6ff');
    } else {
      this.activeLight.intensity = 0;
    }
  }

  /** Returns the index of a gate passed between two positions, or -1. */
  checkPass(previous: THREE.Vector3 | Vec3, current: THREE.Vector3 | Vec3): number {
    const gate = this.gates[this.nextIndex];
    if (!gate) return -1;
    const prev = v3(previous.x, previous.y, previous.z);
    const cur = v3(current.x, current.y, current.z);
    const prevSide = (prev.x - gate.center.x) * gate.normal.x + (prev.y - gate.center.y) * gate.normal.y + (prev.z - gate.center.z) * gate.normal.z;
    const curSide = (cur.x - gate.center.x) * gate.normal.x + (cur.y - gate.center.y) * gate.normal.y + (cur.z - gate.center.z) * gate.normal.z;
    if (prevSide <= 0 && curSide > 0) {
      const t = prevSide === curSide ? 1 : -prevSide / (curSide - prevSide);
      const px = prev.x + (cur.x - prev.x) * t;
      const py = prev.y + (cur.y - prev.y) * t;
      const pz = prev.z + (cur.z - prev.z) * t;
      const dx = px - gate.center.x;
      const dy = py - gate.center.y;
      const dz = pz - gate.center.z;
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= gate.radius * 0.94) {
        this.markPassed(gate.index);
        return gate.index;
      }
    }
    return -1;
  }

  distanceToNext(position: Vec3): number {
    const gate = this.gates[this.nextIndex];
    if (!gate) return 0;
    return Math.hypot(position.x - gate.center.x, position.y - gate.center.y, position.z - gate.center.z);
  }
}
