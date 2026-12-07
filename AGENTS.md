# Ender — Project Instructions

Ender is a browser-native FPV quadrotor flight arena. Phase 1 covers the playable simulator: 500 Hz flight physics, Betaflight Actual Rates, DualShock 4 / USB radio / keyboard input, analog VTX video, OSD, procedural valley arena, three mission modes, and a 100 Hz episode recorder.

## Layout

```
index.html            Vite entry
src/sim/              Pure simulation kernel. No Three.js or DOM imports.
src/input/            Gamepad API, keyboard fallback, deadzone/invert/throttle shaping.
src/world/            Terrain heightfield, compound props, gates, moving convoy.
src/render/           Scene view, drone model, analog post-process, OSD canvas.
src/audio/            WebAudio four-motor synth.
src/app/              Game loop, UI overlays, settings, missions, telemetry.
tests/physics.test.ts Physics, rates, battery, ground effect, throttle shaping.
```

## Commands

```bash
npm install
npm run dev          # 127.0.0.1:5173
npm run typecheck
npm test
npm run build
npm run preview      # 127.0.0.1:4173
```

## Engineering rules

- Keep `src/sim/` free of Three.js, DOM and browser APIs so it runs in Node and mirrors cleanly into a Python training environment.
- All flight dynamics run on the fixed 500 Hz step (`1/500`); do not tie physics to render rate.
- Any change to rates, PID, mixer signs, motor lag, battery sag, ground effect or propwash needs a corresponding assertion in `tests/physics.test.ts`.
- The renderer consumes simulation snapshots only. Never mutate flight state from render code.
- Preserve the four-motor layout signs and body frame: +X right, +Y up, +Z back (forward is −Z). Mixer signs assume that frame.
- The analog VTX pass is a presentation effect. LQ and LOS are computed from the world, not from visual distance alone.
- Keep telemetry keys stable: `t_ms, pos, quat, vel, angVel, motorRpms, sticks, mode`.
- Never commit `node_modules/`, `dist/`, local paths, personal data or generated secrets.
- Keep the keyboard fallback working whenever controller behavior changes.

## Runtime notes

- Desktop Chrome / Edge with WebGL2 and Gamepad API is the target.
- Audio must unlock on a user gesture; never create an AudioContext at module load.
- Software renderers are detected and put on the low-quality path. Hardware browsers degrade automatically below 40 FPS.
- Settings persist under the `ender.settings.v1` localStorage key.
