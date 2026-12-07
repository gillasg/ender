import * as THREE from 'three';
import { terrainHeight } from './terrain';
import type { AabbCollider } from '../sim/types';

export interface CompoundResult {
  group: THREE.Group;
  colliders: AabbCollider[];
  beacons: THREE.Mesh[];
  glows: THREE.PointLight[];
}

const box = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

const seededRandom = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

function facadeTexture(cols: number, rows: number, seed: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#171a1c';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#22272a';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = 10 + (x * 236) / cols;
      const py = 10 + (y * 236) / rows;
      const w = 236 / cols - 7;
      const h = 236 / rows - 9;
      ctx.fillStyle = '#101315';
      ctx.fillRect(px, py, w, h);
    }
  }
  const random = seededRandom(seed);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (random() > 0.42) {
        const px = 10 + (x * 236) / cols;
        const py = 10 + (y * 236) / rows;
        const w = 236 / cols - 7;
        const h = 236 / rows - 9;
        ctx.fillStyle = random() > 0.75 ? '#ffc46b' : '#8fc7d6';
        ctx.globalAlpha = 0.55 + random() * 0.4;
        ctx.fillRect(px + 1, py + 1, w - 2, h - 2);
      }
    }
  }
  ctx.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeTower(height: number, beacon: THREE.Mesh[]): THREE.Group {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: '#3c4144', roughness: 0.6, metalness: 0.7 });
  const red = new THREE.MeshBasicMaterial({ color: '#ff3b2f' });

  const legPositions: [number, number][] = [
    [-1.7, -1.7],
    [1.7, -1.7],
    [-1.7, 1.7],
    [1.7, 1.7],
  ];
  for (const [x, z] of legPositions) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, height, 5), metal);
    leg.position.set(x * 0.55, height / 2, z * 0.55);
    leg.rotation.z = -x * 0.022;
    leg.rotation.x = z * 0.022;
    leg.castShadow = true;
    group.add(leg);
  }

  const braceMaterial = new THREE.LineBasicMaterial({ color: '#565d60', transparent: true, opacity: 0.75 });
  for (let level = 1; level < 7; level++) {
    const y = (height / 7) * level;
    const r = 1.7 - (level / 7) * 0.9;
    const points: number[] = [];
    const corners: [number, number][] = [
      [-r, -r],
      [r, -r],
      [r, r],
      [-r, r],
      [-r, -r],
    ];
    for (const [x, z] of corners) points.push(x, y, z);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    group.add(new THREE.Line(geom, braceMaterial));

    if (level % 2 === 0) {
      const geom2 = new THREE.BufferGeometry();
      const cross: number[] = [];
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = corners[i];
        const [x2, z2] = corners[i + 1];
        cross.push(x1, y, z1, x2, y, z2);
        const y2 = y - height / 7;
        cross.push(x1, y2, z1, x2, y, z2);
        cross.push(x2, y2, z2, x1, y, z1);
      }
      geom2.setAttribute('position', new THREE.Float32BufferAttribute(cross, 3));
      group.add(new THREE.LineSegments(geom2, braceMaterial));
    }
  }

  const topBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), red.clone());
  topBeacon.position.set(0, height + 0.35, 0);
  group.add(topBeacon);
  beacon.push(topBeacon);

  const midBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), red.clone());
  midBeacon.position.set(0, height * 0.55, 0);
  group.add(midBeacon);
  beacon.push(midBeacon);

  return group;
}

function makePowerPole(): THREE.Group {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#3a2f26', roughness: 0.95 });
  const metal = new THREE.MeshStandardMaterial({ color: '#4b4d4c', roughness: 0.7, metalness: 0.5 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 9.5, 6), wood);
  pole.position.y = 4.75;
  pole.castShadow = true;
  group.add(pole);
  const arm = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.16, 0.18), wood);
  arm.position.y = 8.3;
  group.add(arm);
  const arm2 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.16), wood);
  arm2.position.y = 7.4;
  group.add(arm2);
  for (const x of [-1.8, 0, 1.8]) {
    const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.3, 6), metal);
    insulator.position.set(x, 8.55, 0);
    group.add(insulator);
  }
  return group;
}

export function buildCompound(scene: THREE.Scene): CompoundResult {
  const group = new THREE.Group();
  group.name = 'compound';
  scene.add(group);
  const colliders: AabbCollider[] = [];
  const beacons: THREE.Mesh[] = [];
  const glows: THREE.PointLight[] = [];

  const wall = new THREE.MeshStandardMaterial({ color: '#4a5253', roughness: 0.86, metalness: 0.18 });
  const wallDark = new THREE.MeshStandardMaterial({ color: '#353c3d', roughness: 0.9, metalness: 0.1 });
  const roof = new THREE.MeshStandardMaterial({ color: '#252a2b', roughness: 0.75, metalness: 0.35 });
  const concrete = new THREE.MeshStandardMaterial({ color: '#5c5b52', roughness: 0.95 });
  const metal = new THREE.MeshStandardMaterial({ color: '#6a7274', roughness: 0.55, metalness: 0.75 });
  const orange = new THREE.MeshBasicMaterial({ color: '#ff9d3d' });
  const yellow = new THREE.MeshStandardMaterial({ color: '#b99a3c', roughness: 0.7, metalness: 0.2 });
  const windowMat = new THREE.MeshStandardMaterial({
    color: '#22272a',
    map: facadeTexture(5, 4, 91),
    emissiveMap: facadeTexture(5, 4, 91),
    emissive: new THREE.Color('#ffbe6b'),
    emissiveIntensity: 1.05,
    roughness: 0.6,
  });

  const addCollider = (x: number, z: number, w: number, h: number, d: number, y: number): void => {
    colliders.push({ center: { x, y, z }, half: { x: w / 2, y: h / 2, z: d / 2 } });
  };

  const warehouse = (x: number, z: number, w: number, h: number, d: number, windows: boolean): void => {
    const ground = terrainHeight(x, z);
    const body = box(w, h, d, wall, x, ground + h / 2, z);
    group.add(body);
    const roofSlab = box(w + 1.2, 0.6, d + 1.2, roof, x, ground + h + 0.3, z);
    group.add(roofSlab);
    const base = box(w + 0.4, 0.7, d + 0.4, concrete, x, ground + 0.35, z);
    group.add(base);

    for (const side of [-1, 1]) {
      const door = box(w * 0.26, h * 0.58, 0.25, wallDark, x + side * w * 0.22, ground + h * 0.29, z + d / 2 + 0.02);
      group.add(door);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w * 0.28, 0.16, 0.32), yellow);
      trim.position.set(x + side * w * 0.22, ground + h * 0.58, z + d / 2 + 0.03);
      group.add(trim);
    }
    if (windows) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, h * 0.18), windowMat);
      strip.position.set(x, ground + h * 0.78, z + d / 2 + 0.06);
      group.add(strip);
    }
    for (const vx of [-w * 0.3, 0, w * 0.3]) {
      const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.9, 8), metal);
      vent.position.set(x + vx, ground + h + 1, z - d * 0.2);
      group.add(vent);
    }
    addCollider(x, z, w, h, d, ground + h / 2);
  };

  warehouse(48, -72, 27, 9, 15, true);
  warehouse(86, -106, 24, 8, 16, true);
  warehouse(56, -114, 17, 6.5, 10, false);

  // Office block with lit window grid.
  {
    const x = 80;
    const z = -64;
    const ground = terrainHeight(x, z);
    group.add(box(13, 11, 11, wallDark, x, ground + 5.5, z));
    const windows = new THREE.Mesh(new THREE.PlaneGeometry(11, 9), windowMat);
    windows.position.set(x, ground + 5.6, z + 5.56);
    group.add(windows);
    group.add(box(13.4, 0.5, 11.4, roof, x, ground + 11.1, z));
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5, 5), metal);
    mast.position.set(x + 4, ground + 13.4, z - 3);
    group.add(mast);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), orange.clone());
    beacon.position.set(x + 4, ground + 16, z - 3);
    group.add(beacon);
    beacons.push(beacon);
    addCollider(x, z, 13, 11, 11, ground + 5.5);
  }

  // Silos.
  for (const sx of [32, 41]) {
    const z = -110;
    const ground = terrainHeight(sx, z);
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 13, 18), metal);
    silo.position.set(sx, ground + 6.5, z);
    silo.castShadow = true;
    silo.receiveShadow = true;
    group.add(silo);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.9, 2, 18), roof);
    cap.position.set(sx, ground + 14, z);
    group.add(cap);
    const band = new THREE.Mesh(new THREE.TorusGeometry(3.64, 0.09, 6, 24), yellow);
    band.rotation.x = Math.PI / 2;
    band.position.set(sx, ground + 10.6, z);
    group.add(band);
    addCollider(sx, z, 7.2, 13, 7.2, ground + 6.5);
  }

  // Shipping containers.
  const containerColours = ['#7d3b2f', '#37515c', '#6a6236', '#3f4a3b', '#5b4150'];
  const containerPositions: [number, number, number][] = [
    [67, -122, 0],
    [74, -122, 0],
    [81, -122, 0],
    [70, -116, 0.2],
    [88, -122, 0.1],
    [96, -86, 0],
    [96, -80, 0],
    [31, -60, 0],
    [38, -58, 0],
  ];
  containerPositions.forEach(([cx, cz, rot], index) => {
    const ground = terrainHeight(cx, cz);
    const mat = new THREE.MeshStandardMaterial({
      color: containerColours[index % containerColours.length],
      roughness: 0.8,
      metalness: 0.3,
    });
    const c = new THREE.Mesh(new THREE.BoxGeometry(6.1, 2.6, 2.5), mat);
    c.position.set(cx, ground + 1.3, cz);
    c.rotation.y = rot;
    c.castShadow = true;
    c.receiveShadow = true;
    group.add(c);
    addCollider(cx, cz, 6.1, 2.6, 2.5, ground + 1.3);
  });

  // Radio towers.
  const towerData: [number, number, number][] = [
    [18, -52, 34],
    [110, -78, 41],
    [38, -150, 37],
  ];
  for (const [tx, tz, th] of towerData) {
    const tower = makeTower(th, beacons);
    const ground = terrainHeight(tx, tz);
    tower.position.set(tx, ground, tz);
    group.add(tower);
    addCollider(tx, tz, 4, 2, 4, ground + 1);
    const warningLight = new THREE.PointLight('#ff3426', 0.7, 12, 2);
    warningLight.position.set(tx, ground + th + 1, tz);
    group.add(warningLight);
  }

  // Steel fly-through corridor.
  {
    const baseZ = -172;
    const ground = terrainHeight(13, baseZ);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#4b5052', roughness: 0.6, metalness: 0.7 });
    for (let i = 0; i < 7; i++) {
      const z = baseZ + i * 7;
      for (const x of [6, 20]) {
        const post = box(0.7, 6.4, 0.7, frameMat, x, ground + 3.2, z);
        group.add(post);
        addCollider(x, z, 0.7, 6.4, 0.7, ground + 3.2);
      }
      const beam = box(14.7, 0.7, 0.7, frameMat, 13, ground + 6.4, z);
      group.add(beam);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.08, 0.08), orange);
      accent.position.set(13, ground + 5.9, z + 0.4);
      group.add(accent);
    }
    const warn = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), new THREE.MeshBasicMaterial({ color: '#d8a13d', transparent: true, opacity: 0.75 }));
    warn.position.set(13, ground + 4.6, baseZ + 0.5);
    group.add(warn);
  }

  // Fence around the compound.
  const fenceMaterial = new THREE.LineBasicMaterial({ color: '#5a5d58', transparent: true, opacity: 0.5 });
  const fencePoints: THREE.Vector3[] = [];
  const postPositions: [number, number][] = [];
  const corners: [number, number][] = [
    [14, -42],
    [110, -42],
    [110, -136],
    [14, -136],
    [14, -42],
  ];
  for (let i = 0; i < corners.length - 1; i++) {
    const [x1, z1] = corners[i];
    const [x2, z2] = corners[i + 1];
    const length = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.ceil(length / 7);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      const y = terrainHeight(x, z);
      postPositions.push([x, z]);
      if (s > 0) {
        const prev = postPositions[postPositions.length - 2];
        fencePoints.push(new THREE.Vector3(prev[0], terrainHeight(prev[0], prev[1]) + 2, prev[1]));
      }
      fencePoints.push(new THREE.Vector3(x, y + 2, z));
    }
  }
  const fenceGeom = new THREE.BufferGeometry().setFromPoints(fencePoints);
  group.add(new THREE.Line(fenceGeom, fenceMaterial));
  const postGeom = new THREE.CylinderGeometry(0.05, 0.05, 2.1, 4);
  const postMesh = new THREE.InstancedMesh(postGeom, metal, postPositions.length);
  const dummy = new THREE.Object3D();
  postPositions.forEach(([x, z], i) => {
    dummy.position.set(x, terrainHeight(x, z) + 1.05, z);
    dummy.updateMatrix();
    postMesh.setMatrixAt(i, dummy.matrix);
  });
  group.add(postMesh);

  // utility poles and sagging power lines
  const polePositions: [number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const x = 122 + Math.sin(i * 0.7) * 2;
    const z = -18 - i * 22;
    polePositions.push([x, z]);
    const pole = makePowerPole();
    pole.position.set(x, terrainHeight(x, z), z);
    group.add(pole);
    addCollider(x, z, 0.5, 5, 0.5, terrainHeight(x, z) + 2.5);
  }
  const lineMat = new THREE.LineBasicMaterial({ color: '#24282a', transparent: true, opacity: 0.8 });
  for (let i = 0; i < polePositions.length - 1; i++) {
    const [x1, z1] = polePositions[i];
    const [x2, z2] = polePositions[i + 1];
    const y1 = terrainHeight(x1, z1) + 8.55;
    const y2 = terrainHeight(x2, z2) + 8.55;
    for (const offset of [-1.8, 0, 1.8]) {
      const points: THREE.Vector3[] = [];
      for (let s = 0; s <= 18; s++) {
        const t = s / 18;
        const x = x1 + (x2 - x1) * t + offset;
        const z = z1 + (z2 - z1) * t;
        const sag = Math.sin(t * Math.PI) * 2.1;
        points.push(new THREE.Vector3(x, y1 + (y2 - y1) * t - sag, z));
      }
      const geom = new THREE.BufferGeometry().setFromPoints(points);
      group.add(new THREE.Line(geom, lineMat));
    }
  }

  // warm work lights
  const lightData: [number, number, number, number][] = [
    [40, -68, 8, 26],
    [84, -100, 7, 24],
  ];
  for (const [x, z, y, distance] of lightData) {
    const light = new THREE.PointLight('#ffb066', 1.15, distance, 2);
    light.position.set(x, terrainHeight(x, z) + y, z);
    group.add(light);
    glows.push(light);
  }

  return { group, colliders, beacons, glows };
}

export interface LaunchPadResult {
  group: THREE.Group;
  ring: THREE.Mesh;
  lights: THREE.Mesh[];
}

export function buildLaunchPad(scene: THREE.Scene): LaunchPadResult {
  const group = new THREE.Group();
  const y = terrainHeight(0, 0);
  const padMaterial = new THREE.MeshStandardMaterial({ color: '#42464a', roughness: 0.9, metalness: 0.15 });
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(5.8, 6.1, 0.22, 48), padMaterial);
  pad.position.set(0, y + 0.11, 0);
  pad.receiveShadow = true;
  pad.castShadow = true;
  group.add(pad);

  const ringMat = new THREE.MeshBasicMaterial({ color: '#f0a43c' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.15, 0.08, 8, 64), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, y + 0.235, 0);
  group.add(ring);

  const chevronMat = new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.65 });
  for (let i = 0; i < 4; i++) {
    const mark = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.22), chevronMat);
    mark.rotation.x = -Math.PI / 2;
    mark.rotation.z = (i * Math.PI) / 2;
    mark.position.set(Math.cos((i * Math.PI) / 2) * 2.4, y + 0.23, Math.sin((i * Math.PI) / 2) * 2.4);
    group.add(mark);
  }

  const letter = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), chevronMat);
  letter.rotation.x = -Math.PI / 2;
  letter.position.set(0, y + 0.23, 0.8);
  group.add(letter);

  const lights: THREE.Mesh[] = [];
  const cornerMat = new THREE.MeshBasicMaterial({ color: '#ff592f' });
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4;
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), cornerMat.clone());
    light.position.set(Math.cos(angle) * 5.4, y + 0.32, Math.sin(angle) * 5.4);
    group.add(light);
    lights.push(light);
  }

  const light = new THREE.PointLight('#ff9d55', 1.4, 26, 2);
  light.position.set(0, y + 3.2, 0);
  group.add(light);

  scene.add(group);
  return { group, ring, lights };
}
