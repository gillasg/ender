# Ender — FPV Flight Arena

A playable, browser-native FPV quadrotor flight simulator. Fly a 5-inch quad through a tactical valley and industrial compound with a DualShock 4, a USB FPV radio, or the keyboard. Built for desktop Chrome with Vite, TypeScript, Three.js and WebAudio.

Phase 1 is self-contained: realistic flight physics, a flight controller, analog video, missions, and an episode recorder that writes imitation-learning-ready telemetry.

## Run it

```bash
cd ender
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in Chrome. Click once, connect a controller if you have one, and press **Enter the valley**.

Production build and preview:

```bash
npm run build
npm run preview     # http://127.0.0.1:4173
```

## Controls

### Keyboard fallback

| Key | Action |
| --- | --- |
| `W` / `S` | Pitch forward / back |
| `A` / `D` | Roll left / right |
| `↑` / `↓` | Raise / lower throttle (springs back to hover) |
| `←` / `→` | Yaw left / right |
| `Space` | Arm / disarm |
| `R` | Instant reset |
| `F` | Acro / Angle mode |
| `V` | Analog VTX / Digital HD |
| `[` / `]` | Camera uptilt down / up |
| `P` | Start / stop telemetry recording |
| `M` | Mute motors |
| `Tab` or `Esc` | Pause + flight config |

### PlayStation DualShock 4 / DualSense

The Gamepad API auto-detects PlayStation controllers. The default is **spring-hover throttle**: the left stick centre is calibrated to the quad's hover thrust, so small up/down movements climb and descend without a throttle ratchet.

| Control | Action |
| --- | --- |
| Left stick | Yaw + spring-hover throttle |
| Right stick | Roll + pitch |
| Cross | Arm / disarm |
| Square | Acro / Angle mode |
| Triangle or Options | Instant reset |
| Circle | Analog / Digital video |
| L1 / R1 | Camera uptilt down / up |
| Share | Telemetry record toggle |

Throttle modes are switchable in **Flight Config → Controller**:

- **Spring** — centre is hover; default for console pads.
- **Trigger** — R2 is analog throttle, L2 cuts / airbrakes, sticks stay on roll/pitch/yaw.
- **Mode 2** — bottom of the left stick is 0%, top is 100%; used for non-centring USB radios.

### USB FPV radios

Radiomaster, TBS, OpenTX / EdgeTX, FrSky and similar USB joysticks are detected automatically and switched to true Mode 2 throttle. Axes are shaped with per-axis deadzones and invert toggles in the settings drawer, with a live raw/shaped stick visualiser.

## Flight model

- **500 Hz fixed-timestep 6DOF integrator**, decoupled from rendering and unit tested.
- Quaternion rigid-body orientation, angular momentum and gyroscopic coupling.
- Betaflight **Actual Rates** per axis: centre sensitivity, max rate and expo, with Freestyle, Cinematic and Aggressive Interceptor presets.
- 3-axis PID rate controller with D-term filtering. Acro is the default; Angle mode self-levels.
- Four motors with quadratic thrust, reaction torque, prop direction pairs and a 30 ms first-order spool lag.
- 6S / 4S LiPo model with open-circuit discharge curve, coulomb counting and live internal-resistance sag.
- Linear + quadratic air drag, altitude density, ground effect, wind and gust field, and propwash torque/force when descending through your own wake.
- Sphere-vs-terrain and sphere-vs-AABB collision, crash state, instant disarm / re-arm / reset.
- Analog video link budget uses distance to the launch pad and a sampled line-of-sight check against terrain and buildings.

## Arena and missions

Three procedural modes share the same valley:

1. **Free Flight** — explore, tune rates, test controls.
2. **Target Intercept** — spot and intercept three moving convoy trucks. Score combines proximity, impact speed and time remaining. 120 second limit.
3. **Slalom Gates** — eight floating tactical gates through the valley. 180 second limit, time-based score.

Finishing a run opens a result card with **Replay**, **Next run** and **Free flight**. Replay plays the recorded 60 Hz FPV trace of the run.

## Analog video and OSD

The renderer draws the scene to an offscreen target, then runs a full-screen VTX pass:

- Barrel distortion and chromatic bleed.
- Multipath snow, scanline shimmer and horizontal tear bands.
- Link-driven degradation: as LQ falls, noise, tearing and sync dropouts increase.
- Analog / Digital toggle (`V` or Circle) keeps the lens and OSD but removes the analog degradation.

The Betaflight-style OSD shows pack voltage and sag, current, flight timer, throttle, flight mode, arm state, RSSI/LQ, altitude, airspeed, camera uptilt, an artificial horizon with pitch ladder, crosshair, telemetry record indicator, target arrow and mission state.

## Audio

A WebAudio synth derives four saw/square voices directly from the simulated motor RPMs, with stereo placement, a filter, compressor, propwash noise and airspeed wind. The audio context unlocks on the first click or arm and can be muted from the settings drawer or with `M`.

## Telemetry episodes

The **REC** pill (or `P`) records samples at 100 Hz. Each JSONL line has exactly:

```json
{
  "t_ms": 1240,
  "pos": {"x": 0, "y": 12, "z": -4},
  "quat": {"x": 0, "y": 0, "z": 0, "w": 1},
  "vel": {"x": 0, "y": 0, "z": 0},
  "angVel": {"x": 0, "y": 0, "z": 0},
  "motorRpms": [12000, 12000, 12000, 12000],
  "sticks": {"throttle": 0.48, "roll": 0, "pitch": 0, "yaw": 0},
  "mode": "ACRO"
}
```

Export from **Flight Config → Audio & telemetry → Export .jsonl**. The file name is timestamped and the recorder keeps a bounded 240,000-sample buffer. The same state/stick mapping lives in the pure TypeScript kernel, so the equations can be mirrored directly in a Phase 2 training environment.

## Architecture

```
src/
  sim/        pure 6DOF kernel, rates, PID, motors, battery, aero (no Three.js)
  input/      Gamepad API profiles, keyboard fallback, throttle/axis shaping
  world/      procedural terrain, compound, towers, gates, convoy vehicles
  render/     Three.js scene, FPV camera, analog post pass, OSD canvas
  audio/      four-motor WebAudio synth
  app/        game loop, missions, telemetry, settings, UI overlays
tests/
  physics.test.ts
```

The simulation kernel imports only its own math and types. Rendering reads a snapshot; input produces plain stick values. That separation is intentional: it keeps the physics unit-testable in Node and portable to Python/PyTorch.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5173` |
| `npm run build` | Typecheck + production bundle |
| `npm run preview` | Serve the production build on `127.0.0.1:4173` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest physics/input/telemetry suite |

## Notes

- Desktop Chrome or Edge is the primary target. WebGL2 and the Gamepad API are required; audio starts after a user gesture.
- Software-rendered browsers automatically drop to a low-cost quality tier (no shadows, reduced internal resolution). Hardware browsers stay full quality and fall back automatically if sustained FPS drops below 40.
- The simulator is deterministic for a fixed input sequence and fixed time steps, which is why telemetry is useful for training rather than only spectating.
- Settings persist in `localStorage` under `ender.settings.v1`.
