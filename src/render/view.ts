import * as THREE from 'three';
import { Arena } from '../world/arena';
import { DroneModel } from './drone-model';
import { AnalogPost } from './post';
import type { Quat, Vec3 } from '../sim/math';
import type { QuadSim } from '../sim/quad';
import { clamp, deg2rad } from '../sim/math';

export type CameraMode = 'orbit' | 'fpv';

export interface RenderOptions {
  mode: CameraMode;
  uptilt: number;
  horizontalFov: number;
  analog: boolean;
  lq: number;
  time: number;
  propwash: number;
  replay?: { pos: Vec3; quat: Quat } | null;
}

export function horizontalToVerticalFov(horizontalDeg: number, aspect: number): number {
  const h = deg2rad(horizontalDeg);
  const v = 2 * Math.atan(Math.tan(h / 2) / Math.max(aspect, 0.4));
  return Math.min(135, (v * 180) / Math.PI);
}

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly arena: Arena;
  readonly drone: DroneModel;
  private post: AnalogPost;
  private sky: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private width = 1;
  private height = 1;
  private renderScale = 1;
  private shakeQuat = new THREE.Quaternion();
  private tiltQuat = new THREE.Quaternion();
  private baseQuat = new THREE.Quaternion();

  constructor(mount: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'view-canvas';
    mount.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.FogExp2('#0c151a', 0.0036);
    this.scene.background = new THREE.Color('#070c10');

    this.camera = new THREE.PerspectiveCamera(92, 1, 0.02, 1400);
    this.camera.rotation.order = 'YXZ';

    this.arena = new Arena(this.scene);
    this.drone = new DroneModel();
    this.scene.add(this.drone.group);

    this.sky = this.createSky();
    this.scene.add(this.sky);

    const hemisphere = new THREE.HemisphereLight('#a4bfce', '#33271b', 1.35);
    this.scene.add(hemisphere);

    const ambient = new THREE.AmbientLight('#33424a', 0.35);
    this.scene.add(ambient);

    this.sun = new THREE.DirectionalLight('#ffbd86', 3.1);
    this.sun.position.set(-130, 72, -110);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = -130;
    this.sun.shadow.camera.right = 130;
    this.sun.shadow.camera.top = 130;
    this.sun.shadow.camera.bottom = -130;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 380;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    const rim = new THREE.DirectionalLight('#5b7f9c', 0.75);
    rim.position.set(90, 45, 100);
    this.scene.add(rim);

    this.post = new AnalogPost(2, 2);
    this.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  }

  private createSky(): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(900, 32, 20);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSun: { value: new THREE.Vector3(-0.74, 0.24, -0.63).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform vec3 uSun;
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        void main() {
          float h = clamp(vDir.y, -0.15, 1.0);
          vec3 zenith = vec3(0.015, 0.027, 0.047);
          vec3 middle = vec3(0.045, 0.078, 0.105);
          vec3 horizon = vec3(0.22, 0.145, 0.105);
          vec3 col = mix(horizon, middle, smoothstep(-0.02, 0.24, h));
          col = mix(col, zenith, smoothstep(0.2, 0.72, h));
          float sunDot = max(dot(normalize(vDir), uSun), 0.0);
          col += vec3(1.0, 0.46, 0.18) * pow(sunDot, 220.0) * 1.2;
          col += vec3(0.9, 0.38, 0.12) * pow(sunDot, 12.0) * 0.16;
          vec3 starDir = floor(normalize(vDir) * 340.0);
          float star = step(0.9985, hash(starDir.xz + starDir.y)) * smoothstep(0.16, 0.5, h);
          col += vec3(0.65, 0.78, 0.95) * star * 0.9;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    const ratio = Math.min(dpr, 1.5) * this.renderScale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(height, 1);
    this.camera.updateProjectionMatrix();
    const pixelWidth = Math.max(1, Math.floor(width * ratio));
    const pixelHeight = Math.max(1, Math.floor(height * ratio));
    this.post.setSize(pixelWidth, pixelHeight);
  }

  /** Drops shadow cost and render resolution on software or weak GPUs. */
  setQuality(low: boolean): void {
    this.renderScale = low ? 0.5 : 1;
    this.renderer.shadowMap.enabled = !low;
    this.resize(this.width, this.height, window.devicePixelRatio || 1);
  }

  setShadows(enabled: boolean): void {
    this.renderer.shadowMap.enabled = enabled;
  }

  get verticalFov(): number {
    return this.camera.fov;
  }

  get rendererName(): string {
    const gl = this.renderer.getContext();
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    if (!extension) return '';
    return String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL));
  }

  updateDrone(sim: QuadSim, replay: { pos: Vec3; quat: Quat } | null | undefined, dt: number): void {
    const pos = replay?.pos ?? sim.pos;
    const quat = replay?.quat ?? sim.quat;
    this.drone.group.position.set(pos.x, pos.y, pos.z);
    this.drone.group.quaternion.set(quat.x, quat.y, quat.z, quat.w);
    this.drone.update(sim.motors.rpmNorm, dt, replay ? false : sim.armed);
  }

  render(sim: QuadSim, options: RenderOptions, dt: number): void {
    const aspect = this.width / Math.max(this.height, 1);
    this.updateDrone(sim, options.replay, dt);
    this.sky.position.copy(this.camera.position);

    if (options.mode === 'fpv') {
      const transform = options.replay;
      const pos = transform?.pos ?? sim.pos;
      const quat = transform?.quat ?? sim.quat;
      this.camera.fov = horizontalToVerticalFov(options.horizontalFov, aspect);
      this.camera.updateProjectionMatrix();

      this.baseQuat.set(quat.x, quat.y, quat.z, quat.w);
      this.tiltQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), deg2rad(options.uptilt));
      this.baseQuat.multiply(this.tiltQuat);

      if (!options.replay && sim.armed) {
        const amp = 0.00055 + sim.lastPropwash * 0.0045;
        const t = options.time;
        this.shakeQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.sin(t * 47.0) * amp);
        const shakeZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(t * 61.0 + 1.3) * amp * 0.8);
        this.baseQuat.multiply(this.shakeQuat).multiply(shakeZ);
      }
      this.camera.quaternion.copy(this.baseQuat);

      const up = new THREE.Vector3(0, 0.045, -0.075).applyQuaternion(this.camera.quaternion);
      this.camera.position.set(pos.x + up.x, pos.y + up.y, pos.z + up.z);
      this.drone.group.visible = false;
    } else {
      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
      const t = options.time * 0.22;
      const radius = 1.55;
      const target = new THREE.Vector3(sim.pos.x, sim.pos.y + 0.03, sim.pos.z);
      this.camera.position.set(
        target.x + Math.cos(t) * radius,
        target.y + 0.55 + Math.sin(t * 0.7) * 0.15,
        target.z + Math.sin(t) * radius,
      );
      this.camera.lookAt(target);
      this.drone.group.visible = true;
    }

    const flicker = options.lq < 55 ? Math.sin(options.time * 43.0) * (55 - options.lq) * 0.15 : 0;
    this.post.render(
      this.renderer,
      this.scene,
      this.camera,
      options.time,
      options.analog ? 1 : 0,
      clamp((options.lq + flicker) / 100, 0, 1),
      0.05,
      sim.lastPropwash,
    );
  }

  get renderSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }
}
