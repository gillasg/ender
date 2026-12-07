import * as THREE from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uScene;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uAnalog;
  uniform float uLQ;
  uniform float uBarrel;
  uniform float uShake;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec2 uv = vUv;
    vec2 centered = uv - 0.5;
    float r2 = dot(centered, centered);
    vec2 duv = 0.5 + centered * (1.0 + uBarrel * r2 + uBarrel * 0.18 * r2 * r2);
    duv += vec2(sin(uTime * 91.0) * 0.0004, cos(uTime * 77.0) * 0.0003) * uShake;

    if (duv.x < 0.0 || duv.x > 1.0 || duv.y < 0.0 || duv.y > 1.0) {
      gl_FragColor = vec4(0.004, 0.006, 0.007, 1.0);
      return;
    }

    float lq = clamp(uLQ, 0.0, 1.0);
    float degradation = 1.0 - lq;
    float t = uTime;

    // Horizontal tearing follows noisy bands when the link is weak.
    float band = floor(duv.y * 64.0 + t * 6.0);
    float tearNoise = hash(vec2(band, floor(t * 15.0)));
    float tear = step(0.988 - degradation * 0.1, tearNoise) * degradation;
    duv.x += tear * (hash(vec2(band, 3.7)) - 0.5) * 0.09;

    float chroma = (0.0006 + degradation * 0.0055) * (0.25 + uAnalog * 0.75);
    vec3 col;
    col.r = texture2D(uScene, duv + vec2(chroma, 0.0)).r;
    col.g = texture2D(uScene, duv).g;
    col.b = texture2D(uScene, duv - vec2(chroma * 1.35, 0.0)).b;

    float noise = hash(duv * uResolution * 0.8 + t * 73.0);
    float snow = (0.006 + degradation * degradation * 0.5) * uAnalog;
    float scan = 0.955 + 0.045 * sin(duv.y * uResolution.y * 1.15);
    float lineJitter = 0.96 + 0.04 * hash(vec2(floor(duv.y * uResolution.y * 0.5), floor(t * 32.0)));
    vec3 analogGrain = col * scan * lineJitter + (noise - 0.5) * snow;
    analogGrain += (hash(duv * uResolution.yx + t) - 0.5) * degradation * degradation * 0.16 * uAnalog;
    col = mix(col, analogGrain, uAnalog);

    float staticBand = step(0.997 - degradation * 0.06, hash(vec2(floor(duv.y * 120.0), floor(t * 10.0))));
    col += staticBand * degradation * 0.14 * uAnalog;

    // Occasional sync dropout at very low link quality.
    float dropout = step(0.995 - degradation * degradation * 0.08, hash(vec2(floor(t * 9.0), 11.0)));
    col *= 1.0 - dropout * degradation * 0.55 * uAnalog;

    float vig = smoothstep(0.92, 0.18, length(centered * vec2(1.05, 1.0)));
    col *= mix(1.0, vig, 0.4);

    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    vec3 analogCol = mix(vec3(lum), col, 0.86) * vec3(0.93, 1.035, 0.97);
    col = mix(col, analogCol, uAnalog);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Full-screen analog VTX pass with barrel distortion, chroma bleed and RSSI noise. */
export class AnalogPost {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private target: THREE.WebGLRenderTarget;
  private material: THREE.ShaderMaterial;
  private width = 1;
  private height = 1;

  constructor(width: number, height: number) {
    this.target = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      samples: 2,
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uScene: { value: this.target.texture },
        uResolution: { value: new THREE.Vector2(width, height) },
        uTime: { value: 0 },
        uAnalog: { value: 1 },
        uLQ: { value: 1 },
        uBarrel: { value: 0.085 },
        uShake: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  setSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.target.setSize(width, height);
    (this.material.uniforms.uResolution.value as THREE.Vector2).set(width, height);
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    time: number,
    analog: number,
    lq: number,
    barrel: number,
    shake: number,
  ): void {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uAnalog.value = analog;
    this.material.uniforms.uLQ.value = lq;
    this.material.uniforms.uBarrel.value = barrel;
    this.material.uniforms.uShake.value = shake;

    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }
}
