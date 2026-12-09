import * as THREE from 'three';
import { motorGeometry } from '../sim/motors';

/** Small visual quad built in the simulation body frame (x right, y up, z back). */
export class DroneModel {
  group = new THREE.Group();
  props: THREE.Group[] = [];
  private leds: THREE.Mesh[] = [];

  constructor() {
    const carbon = new THREE.MeshStandardMaterial({ color: '#1b1e20', roughness: 0.55, metalness: 0.45 });
    const carbonLight = new THREE.MeshStandardMaterial({ color: '#2a2f31', roughness: 0.5, metalness: 0.5 });
    const motorMat = new THREE.MeshStandardMaterial({ color: '#6a7072', roughness: 0.4, metalness: 0.85 });
    const propMat = new THREE.MeshStandardMaterial({
      color: '#9aa1a3',
      roughness: 0.45,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
    });
    const cameraMat = new THREE.MeshStandardMaterial({ color: '#0f1112', roughness: 0.4, metalness: 0.4 });

    const bottom = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.012, 0.22), carbon);
    bottom.position.y = -0.012;
    this.group.add(bottom);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.014, 0.16), carbon);
    top.position.y = 0.036;
    this.group.add(top);
    const stack = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.045, 0.07), carbonLight);
    stack.position.y = 0.012;
    this.group.add(stack);

    const arm = 0.0796;
    const geometry = motorGeometry(arm);
    for (const g of geometry) {
      const length = Math.hypot(g.x, g.z);
      const armMesh = new THREE.Mesh(new THREE.BoxGeometry(length, 0.009, 0.018), carbon);
      armMesh.position.set(g.x / 2, 0, g.z / 2);
      armMesh.rotation.y = -Math.atan2(g.z, g.x);
      this.group.add(armMesh);

      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.028, 10), motorMat);
      motor.position.set(g.x, 0.012, g.z);
      this.group.add(motor);

      const propGroup = new THREE.Group();
      propGroup.position.set(g.x, 0.035, g.z);
      for (const angle of [0, Math.PI / 2]) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.003, 0.014), propMat);
        blade.rotation.y = angle;
        propGroup.add(blade);
      }
      this.group.add(propGroup);
      this.props.push(propGroup);
    }

    // FPV camera pod, angled up.
    const camPod = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.045), cameraMat);
    camPod.position.set(0, 0.035, -0.075);
    camPod.rotation.x = -0.35;
    this.group.add(camPod);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.018, 10), new THREE.MeshStandardMaterial({ color: '#20506b', roughness: 0.1, metalness: 0.6 }));
    lens.rotation.x = Math.PI / 2 - 0.35;
    lens.position.set(0, 0.045, -0.1);
    this.group.add(lens);

    const battery = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.026, 0.13), new THREE.MeshStandardMaterial({ color: '#252b2d', roughness: 0.7 }));
    battery.position.set(0, 0.06, 0.005);
    this.group.add(battery);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.1, 4), carbon);
    antenna.position.set(-0.03, 0.09, 0.08);
    antenna.rotation.x = 0.45;
    this.group.add(antenna);

    const ledGreen = new THREE.MeshBasicMaterial({ color: '#57ff8a' });
    const ledRed = new THREE.MeshBasicMaterial({ color: '#ff4030' });
    for (const [x, z, mat] of [
      [0.05, 0.09, ledRed],
      [-0.05, 0.09, ledRed],
      [0.05, -0.09, ledGreen],
      [-0.05, -0.09, ledGreen],
    ] as [number, number, THREE.Material][]) {
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.004, 6, 4), mat);
      led.position.set(x, -0.012, z);
      this.group.add(led);
      this.leds.push(led);
    }

    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = true;
      }
    });
  }

  update(rpmNorm: number[], dt: number, armed: boolean): void {
    for (let i = 0; i < this.props.length; i++) {
      const speed = armed ? (rpmNorm[i] ?? 0) * 220 + 4 : 0;
      this.props[i].rotation.y += speed * dt;
    }
    for (const led of this.leds) led.visible = armed;
  }
}
