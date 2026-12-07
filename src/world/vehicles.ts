import * as THREE from 'three';
import { terrainHeight } from './terrain';
import type { Vec3 } from '../sim/math';

export interface Vehicle {
  id: number;
  name: string;
  group: THREE.Group;
  curveOffset: number;
  speed: number;
  position: THREE.Vector3;
  destroyed: boolean;
  destroyedAt: number;
  explosion: THREE.Mesh;
}

const route: [number, number][] = [
  [24, -50],
  [58, -44],
  [102, -52],
  [108, -88],
  [100, -128],
  [62, -133],
  [24, -126],
  [17, -88],
  [17, -60],
];

function buildTruck(colour: string, accent: string): { group: THREE.Group; wheels: THREE.Mesh[] } {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colour, roughness: 0.76, metalness: 0.25 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#171a1b', roughness: 0.9 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#203540', roughness: 0.25, metalness: 0.5 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.95 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.9, 4.8), bodyMat);
  body.position.y = 0.85;
  body.castShadow = true;
  group.add(body);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.6, 2.1), darkMat);
  bed.position.set(0, 1.4, 1.1);
  group.add(bed);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 1.8), bodyMat);
  cabin.position.set(0, 1.65, -1.25);
  cabin.castShadow = true;
  group.add(cabin);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.55, 0.08), glassMat);
  windshield.position.set(0, 1.78, -2.12);
  group.add(windshield);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.3), darkMat);
  bumper.position.set(0, 0.55, -2.45);
  group.add(bumper);

  const wheels: THREE.Mesh[] = [];
  for (const x of [-1.02, 1.02]) {
    for (const z of [-1.55, 1.5]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.32, 14), wheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.46, z);
      group.add(wheel);
      wheels.push(wheel);
    }
  }

  const headMat = new THREE.MeshBasicMaterial({ color: '#fff1c7' });
  for (const x of [-0.72, 0.72]) {
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), headMat);
    head.position.set(x, 1.0, -2.43);
    group.add(head);
  }
  const tailMat = new THREE.MeshBasicMaterial({ color: '#ff2d1f' });
  for (const x of [-0.75, 0.75]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), tailMat);
    tail.position.set(x, 1.0, 2.42);
    group.add(tail);
  }

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.12, 4.82), new THREE.MeshBasicMaterial({ color: accent }));
  stripe.position.y = 1.1;
  group.add(stripe);

  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.1, 4), new THREE.MeshStandardMaterial({ color: '#222' }));
  antenna.position.set(0.6, 2.7, 1.2);
  group.add(antenna);

  return { group, wheels };
}

export class Convoy {
  scene: THREE.Scene;
  vehicles: Vehicle[] = [];
  private curve: THREE.CatmullRomCurve3;
  private length: number;
  private wheelSets: THREE.Mesh[][] = [];

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const points = route.map(([x, z]) => new THREE.Vector3(x, terrainHeight(x, z) + 0.7, z));
    this.curve = new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.4);
    this.length = this.curve.getLength();

    const colours: [string, string, string][] = [
      ['#4a5242', '#8d7b39', 'ALPHA-1'],
      ['#374241', '#7a5c3c', 'BRAVO-2'],
      ['#463b3b', '#683b3b', 'CHARLIE-3'],
    ];
    colours.forEach(([colour, accent, name], index) => {
      const { group, wheels } = buildTruck(colour, accent);
      scene.add(group);
      this.wheelSets.push(wheels);
      const explosion = new THREE.Mesh(
        new THREE.SphereGeometry(1, 12, 8),
        new THREE.MeshBasicMaterial({ color: '#ff9b45', transparent: true, opacity: 0 }),
      );
      explosion.visible = false;
      scene.add(explosion);
      this.vehicles.push({
        id: index,
        name,
        group,
        curveOffset: index / 3,
        speed: 6.4 + index * 2.1,
        position: new THREE.Vector3(),
        destroyed: false,
        destroyedAt: 0,
        explosion,
      });
    });
    this.update(0, 0);
  }

  reset(): void {
    for (const vehicle of this.vehicles) {
      vehicle.destroyed = false;
      vehicle.destroyedAt = 0;
      vehicle.group.visible = true;
      vehicle.explosion.visible = false;
      vehicle.group.scale.setScalar(1);
    }
    this.update(0, 0);
  }

  hit(vehicle: Vehicle, time: number): void {
    if (vehicle.destroyed) return;
    vehicle.destroyed = true;
    vehicle.destroyedAt = time;
    vehicle.explosion.visible = true;
    vehicle.explosion.position.copy(vehicle.position);
    (vehicle.explosion.material as THREE.MeshBasicMaterial).opacity = 0.95;
    vehicle.explosion.scale.setScalar(0.6);
    vehicle.group.visible = false;
  }

  update(dt: number, time: number): void {
    for (const vehicle of this.vehicles) {
      if (vehicle.destroyed) {
        const age = time - vehicle.destroyedAt;
        vehicle.explosion.scale.setScalar(0.8 + age * 5.5);
        (vehicle.explosion.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - age * 0.65);
        vehicle.explosion.visible = age < 1.2;
        continue;
      }
      vehicle.curveOffset = (vehicle.curveOffset + (vehicle.speed * dt) / this.length) % 1;
      const point = this.curve.getPointAt(vehicle.curveOffset);
      const tangent = this.curve.getTangentAt(vehicle.curveOffset);
      const y = terrainHeight(point.x, point.z) + 0.55;
      vehicle.position.set(point.x, y + 0.9, point.z);
      vehicle.group.position.set(point.x, y, point.z);
      vehicle.group.rotation.y = Math.atan2(-tangent.x, -tangent.z);
      const wheelSet = this.wheelSets[vehicle.id];
      if (wheelSet) {
        for (const wheel of wheelSet) wheel.rotation.x += vehicle.speed * dt * 2.4;
      }
    }
  }

  nearest(position: Vec3): { vehicle: Vehicle; distance: number } | null {
    let best: { vehicle: Vehicle; distance: number } | null = null;
    for (const vehicle of this.vehicles) {
      if (vehicle.destroyed) continue;
      const distance = Math.hypot(
        position.x - vehicle.position.x,
        position.y - vehicle.position.y,
        position.z - vehicle.position.z,
      );
      if (!best || distance < best.distance) best = { vehicle, distance };
    }
    return best;
  }

  remaining(): number {
    return this.vehicles.filter((v) => !v.destroyed).length;
  }
}
