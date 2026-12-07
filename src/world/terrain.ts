import * as THREE from 'three';
import { clamp, smoothstep } from '../sim/math';

/**
 * Deterministic valley heightfield shared by physics, rendering and line of
 * sight checks. Origin is the launch pad; the valley runs north (-Z) with a
 * flattened industrial plateau to the east.
 */
export function terrainHeight(x: number, z: number): number {
  const raw =
    2.65 * Math.sin(x * 0.034) * Math.cos(z * 0.027) +
    1.4 * Math.sin((x + z) * 0.063 + 0.7) +
    0.72 * Math.sin(x * 0.11 - z * 0.09 + 2.1) +
    0.38 * Math.cos(x * 0.21 + z * 0.17);

  const ridge = 13 * smoothstep(75, 235, Math.abs(x)) + 9 * smoothstep(190, 330, -z);
  let h = raw + ridge;

  const baseRadius = Math.hypot(x, z);
  const baseMask = 1 - smoothstep(18, 58, baseRadius);
  h *= 1 - 0.94 * baseMask;

  const compoundMask =
    (1 - smoothstep(40, 62, Math.abs(x - 62))) * (1 - smoothstep(38, 58, Math.abs(z + 88)));
  h = h * (1 - 0.86 * compoundMask) + 1.15 * 0.86 * compoundMask;

  return h;
}

export function terrainNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.65;
  const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-dx, 2 * e, -dz).normalize();
}

export function isUnderwater(): boolean {
  return false;
}

/** Vertex-coloured terrain mesh. Built once at startup. */
export function buildTerrain(scene: THREE.Scene): THREE.Mesh {
  const size = 540;
  const segments = 220;
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);

  const positions = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    positions.setY(i, terrainHeight(x, z));
  }
  geometry.computeVertexNormals();

  const normals = geometry.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(positions.count * 3);
  const low = new THREE.Color('#3a3327');
  const mid = new THREE.Color('#4c4534');
  const rock = new THREE.Color('#635c4d');
  const moss = new THREE.Color('#38402f');

  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const z = positions.getZ(i);
    const height = positions.getY(i);
    const slope = clamp(1 - normals.getY(i), 0, 1);
    const noise = Math.sin(x * 0.31 + z * 0.23) * 0.5 + Math.cos(x * 0.07 - z * 0.11) * 0.5;
    const colour = low.clone().lerp(mid, clamp(height / 18 + 0.25 + noise * 0.12, 0, 1));
    if (slope > 0.28) colour.lerp(rock, clamp((slope - 0.28) * 2.8, 0, 1));
    if (height < 2 && noise > 0.15) colour.lerp(moss, 0.4);
    colors[i * 3] = colour.r;
    colors[i * 3 + 1] = colour.g;
    colors[i * 3 + 2] = colour.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
    metalness: 0.02,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  scene.add(mesh);

  buildRoads(scene);
  return mesh;
}

/** Dark service road looping around the compound plateau. */
function buildRoads(scene: THREE.Scene): void {
  const material = new THREE.MeshStandardMaterial({ color: '#141516', roughness: 0.92, metalness: 0.08 });
  const lineMaterial = new THREE.MeshBasicMaterial({ color: '#776b45' });
  const y = 1.17;
  const addStrip = (x: number, z: number, w: number, d: number) => {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, y, z);
    road.receiveShadow = true;
    scene.add(road);
  };
  addStrip(62, -47, 86, 7);
  addStrip(62, -129, 86, 7);
  addStrip(21, -88, 7, 86);
  addStrip(103, -88, 7, 86);
  addStrip(62, -88, 30, 5);

  for (let x = 24; x <= 100; x += 8) {
    for (const z of [-47, -129]) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.16), lineMaterial);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, y + 0.01, z);
      scene.add(dash);
    }
  }
  for (let z = -52; z >= -124; z -= 8) {
    for (const x of [21, 103]) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 3.2), lineMaterial);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, y + 0.01, z);
      scene.add(dash);
    }
  }
}
