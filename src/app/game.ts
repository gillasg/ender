import { SceneView } from '../render/view';
import { Osd } from '../render/osd';
import { QuadSim, type QuadSnapshot } from '../sim/quad';
import {
  attitudeFromQuat,
  clamp,
  qslerp,
  vlen,
  type Quat,
  type Vec3,
} from '../sim/math';
import { defaultQuadConfig, type QuadConfig } from '../sim/types';
import { InputManager, type ActionName, type InputFrame } from '../input/input';
import { MotorSynth } from '../audio/motor-synth';
import { TelemetryRecorder, RunTrace, type ReplayFrame } from './telemetry';
import { MissionController, type MissionResult } from './missions';
import { loadSettings, saveSettings, type AppSettings, type MissionMode } from './settings';
import { UI } from './ui';
import type { Arena } from '../world/arena';

const FIXED_STEP = 1 / 500;

interface ReplayState {
  time: number;
  frames: ReplayFrame[];
  result: MissionResult;
  index: number;
}

export class Game {
  private settings: AppSettings;
  private view: SceneView;
  private arena: Arena;
  private sim: QuadSim;
  private input: InputManager;
  private audio = new MotorSynth();
  private osd: Osd;
  private ui: UI;
  private telemetry = new TelemetryRecorder();
  private runTrace = new RunTrace();
  private mission = new MissionController();
  private replay: ReplayState | null = null;
  private lastResult: MissionResult | null = null;
  private resultShown = false;
  private started = false;
  private lastTime = 0;
  private accumulator = 0;
  private flightSeconds = 0;
  private link = { lq: 100, distance: 0, blocked: false };
  private linkTimer = 0;
  private fps = 60;
  private fpsFrames = 0;
  private fpsSince = performance.now();
  private message: string | null = null;
  private messageUntil = 0;
  private audioPaused = false;
  private telemetryTimer = 0;
  private qualityLow = false;
  private perfWindow = performance.now();
  private perfFrames = 0;

  constructor() {
    this.settings = loadSettings();
    const config = this.buildConfig(this.settings);
    const viewLayer = document.getElementById('view-layer');
    const osdCanvas = document.getElementById('osd') as HTMLCanvasElement | null;
    const hud = {
      recPill: document.getElementById('rec-pill') as HTMLButtonElement,
      recLabel: document.getElementById('rec-label') as HTMLElement,
      toast: document.getElementById('toast') as HTMLElement,
    };
    if (!viewLayer || !osdCanvas) throw new Error('Stage elements missing');

    this.view = new SceneView(viewLayer);
    this.arena = this.view.arena;
    this.sim = new QuadSim(config, this.arena);
    this.input = new InputManager(this.sim.hoverThrottle());
    this.applyInputSettings();
    this.audio.setVolume(this.settings.volume);
    if (this.settings.muted) this.audio.toggleMute();
    this.input.shaping.throttleMode = this.settings.throttleMode;
    this.osd = new Osd(osdCanvas);
    if (/(swiftshader|llvmpipe|software|basic render)/i.test(this.view.rendererName)) {
      this.qualityLow = true;
      this.view.setQuality(true);
    }
    this.ui = new UI(document.getElementById('ui-root') as HTMLElement, hud, osdCanvas, this.settings, {
      onStart: () => this.startGame(),
      onModeSelect: (mode) => this.selectMode(mode),
      onOpenSettings: () => this.openSettings(),
      onCloseSettings: () => this.closeSettings(),
      onSettingsChange: (patch) => this.applySettings(patch),
      onRecordToggle: () => this.toggleRecording(),
      onExport: () => this.exportTelemetry(),
      onReplay: () => this.startReplay(),
      onNextRun: () => this.nextRun(),
      onFreeFlight: () => this.freeFlight(),
    });
    this.mission.reset(this.settings.mission);
    this.ui.refresh(this.settings);
    this.sim.reset();
    this.input.shaping.springHover = this.sim.hoverThrottle();

    if (import.meta.env.DEV) {
      (window as unknown as { __ender?: Game }).__ender = this;
    }

    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', () => this.audio.unlock());
    this.resize();
    requestAnimationFrame((time) => this.loop(time));
  }

  private buildConfig(settings: AppSettings): QuadConfig {
    const config = defaultQuadConfig();
    config.rates = structuredClone(settings.rates);
    config.battery.cells = settings.batteryCells;
    config.motors.maxRpm = 28000 * (6 / settings.batteryCells);
    const windRad = (settings.windDirection * Math.PI) / 180;
    const windSpeed = 2 * settings.windStrength;
    config.aero.wind = { x: Math.cos(windRad) * windSpeed, y: 0, z: Math.sin(windRad) * windSpeed };
    config.aero.gustStrength = 1.9 * settings.gustStrength;
    config.aero.propwashStrength = 1.15 * settings.propwash;
    return config;
  }

  private applyInputSettings(): void {
    this.input.shaping.roll.deadzone = this.settings.deadzoneRoll;
    this.input.shaping.pitch.deadzone = this.settings.deadzonePitch;
    this.input.shaping.yaw.deadzone = this.settings.deadzoneYaw;
    this.input.shaping.roll.invert = this.settings.invertRoll;
    this.input.shaping.pitch.invert = this.settings.invertPitch;
    this.input.shaping.yaw.invert = this.settings.invertYaw;
  }

  private applySettings(patch: Partial<AppSettings>): void {
    const previousCells = this.settings.batteryCells;
    this.settings = { ...this.settings, ...patch };
    if (patch.rates) this.settings.rates = structuredClone(patch.rates);
    saveSettings(this.settings);
    this.applyRuntimeSettings(previousCells);
    if (patch.throttleMode) this.input.setThrottleMode(patch.throttleMode, true);
    this.ui.refresh(this.settings);
  }

  private applyRuntimeSettings(previousCells?: number): void {
    const cellsChanged = previousCells !== undefined && previousCells !== this.settings.batteryCells;
    this.sim.config.rates = structuredClone(this.settings.rates);
    this.sim.config.battery.cells = this.settings.batteryCells;
    this.sim.battery.config.cells = this.settings.batteryCells;
    const maxRpm = 28000 * (6 / this.settings.batteryCells);
    this.sim.config.motors.maxRpm = maxRpm;
    this.sim.motors.config.maxRpm = maxRpm;
    const windRad = (this.settings.windDirection * Math.PI) / 180;
    const windSpeed = 2 * this.settings.windStrength;
    this.sim.config.aero.wind = {
      x: Math.cos(windRad) * windSpeed,
      y: 0,
      z: Math.sin(windRad) * windSpeed,
    };
    this.sim.config.aero.gustStrength = 1.9 * this.settings.gustStrength;
    this.sim.config.aero.propwashStrength = 1.15 * this.settings.propwash;
    if (cellsChanged) {
      this.sim.battery.reset();
      this.sim.motors.reset();
    }
    this.applyInputSettings();
    this.input.shaping.springHover = this.sim.hoverThrottle();
    this.audio.setVolume(this.settings.volume);
    if (this.settings.muted !== this.audio.muted) this.audio.toggleMute();
  }

  private resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.view.resize(width, height, window.devicePixelRatio || 1);
    this.osd.resize(width, height, window.devicePixelRatio || 1);
  }

  private startGame(): void {
    this.audio.unlock();
    if (this.started) return;
    this.started = true;
    this.ui.setStarted(true);
    this.ui.toast('ARM WITH X / SPACE  ·  TAB FOR FLIGHT CONFIG');
  }

  private openSettings(): void {
    this.audio.unlock();
    this.ui.openSettings();
  }

  private closeSettings(): void {
    this.ui.closeSettings();
  }

  private selectMode(mode: MissionMode): void {
    if (this.settings.mission === mode) {
      this.ui.refresh(this.settings);
      return;
    }
    this.settings.mission = mode;
    saveSettings(this.settings);
    this.resetFlight();
    this.ui.refresh(this.settings);
    this.ui.toast(mode === 'free' ? 'FREE FLIGHT' : mode === 'intercept' ? 'TARGET INTERCEPT' : 'SLALOM GATES');
  }

  private toggleRecording(): void {
    this.audio.unlock();
    if (this.telemetry.recording) {
      this.telemetry.stop();
      this.ui.toast(`EPISODE SAVED · ${this.telemetry.samples.length.toLocaleString('en-US')} SAMPLES`);
    } else {
      this.telemetry.start(this.sim.time);
      this.ui.toast('RECORDING EPISODE · 100 HZ');
    }
    this.ui.setRecording(this.telemetry.recording, this.telemetry.durationSeconds);
  }

  private exportTelemetry(): void {
    if (!this.telemetry.samples.length) {
      this.ui.toast('NO SAMPLES · ARM, RECORD, FLY');
      return;
    }
    this.telemetry.download();
    this.ui.toast('EPISODE EXPORTED · JSONL');
  }

  private resetFlight(): void {
    this.replay = null;
    this.sim.reset();
    this.arena.reset();
    this.mission.reset(this.settings.mission);
    this.runTrace = new RunTrace();
    this.lastResult = null;
    this.resultShown = false;
    this.flightSeconds = 0;
    this.message = null;
    this.ui.hideResult();
    this.input.shaping.springHover = this.sim.hoverThrottle();
    if (this.telemetry.recording) this.telemetry.start(this.sim.time);
  }

  private armSim(): void {
    if (!this.started) this.startGame();
    if (this.sim.crashed || this.mission.complete) this.resetFlight();
    const wasRunning = this.mission.running;
    this.sim.arm();
    this.input.shaping.springHover = this.sim.hoverThrottle();
    if (!wasRunning) {
      this.mission.start();
      this.runTrace.start(this.sim.time);
    }
    this.resultShown = false;
    if (this.telemetry.recording) this.telemetry.start(this.sim.time);
    this.ui.toast(this.sim.mode === 'ACRO' ? 'ARMED · ACRO' : 'ARMED · ANGLE');
  }

  private armOrDisarm(): void {
    this.audio.unlock();
    if (this.ui.settingsVisible || this.ui.resultVisible) return;
    if (this.ui.startupVisible) {
      this.startGame();
    }
    if (this.sim.armed) {
      this.sim.disarm();
      this.ui.toast('DISARMED');
      return;
    }
    this.armSim();
  }

  private nextRun(): void {
    this.ui.hideResult();
    this.resetFlight();
    this.armSim();
  }

  private freeFlight(): void {
    this.settings.mission = 'free';
    saveSettings(this.settings);
    this.ui.hideResult();
    this.resetFlight();
    this.ui.refresh(this.settings);
    this.armSim();
  }

  private startReplay(): void {
    if (!this.lastResult || this.runTrace.frames.length < 3) {
      this.ui.toast('NO REPLAY BUFFER');
      return;
    }
    this.ui.hideResult();
    this.replay = { time: -0.35, frames: this.runTrace.frames, result: this.lastResult, index: 0 };
  }

  private handleActions(actions: ActionName[]): void {
    for (const action of actions) {
      switch (action) {
        case 'start':
          if (this.ui.startupVisible) this.startGame();
          break;
        case 'arm':
          this.armOrDisarm();
          break;
        case 'pause':
          if (this.ui.resultVisible) break;
          if (this.ui.settingsVisible) this.closeSettings();
          else this.openSettings();
          break;
        case 'reset':
          if (this.ui.settingsVisible) break;
          this.resetFlight();
          this.ui.toast('RESET · READY TO ARM');
          break;
        case 'mode': {
          if (this.ui.settingsVisible) break;
          const mode = this.sim.toggleMode();
          this.ui.toast(mode === 'ACRO' ? 'ACRO MODE' : 'ANGLE MODE · SELF-LEVELLING');
          break;
        }
        case 'video':
          this.settings.video = this.settings.video === 'ANALOG' ? 'DIGITAL' : 'ANALOG';
          saveSettings(this.settings);
          this.ui.refresh(this.settings);
          this.ui.toast(this.settings.video === 'ANALOG' ? 'ANALOG VTX' : 'DIGITAL HD');
          break;
        case 'uptiltUp':
          this.settings.uptilt = clamp(this.settings.uptilt + 2.5, 15, 45);
          saveSettings(this.settings);
          this.ui.refresh(this.settings);
          break;
        case 'uptiltDown':
          this.settings.uptilt = clamp(this.settings.uptilt - 2.5, 15, 45);
          saveSettings(this.settings);
          this.ui.refresh(this.settings);
          break;
        case 'record':
          this.toggleRecording();
          break;
        case 'mute':
          this.settings.muted = this.audio.toggleMute();
          saveSettings(this.settings);
          this.ui.refresh(this.settings);
          this.ui.toast(this.settings.muted ? 'MOTORS MUTED' : 'MOTORS UNMUTED');
          break;
        default:
          break;
      }
    }
  }

  private loop(time: number): void {
    if (!this.lastTime) this.lastTime = time;
    const rawDt = Math.max(0.0001, (time - this.lastTime) / 1000);
    this.lastTime = time;
    const dt = Math.min(rawDt, 0.1);
    this.fpsFrames++;
    if (time - this.fpsSince >= 600) {
      this.fps = (this.fpsFrames * 1000) / (time - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = time;
    }

    if (document.hidden) {
      requestAnimationFrame((next) => this.loop(next));
      return;
    }

    const frame = this.input.poll(dt);
    this.ui.setInput(frame);
    this.handleActions(this.input.consumeActions());

    const paused = this.ui.blocking || this.replay !== null;
    if (!paused) {
      this.accumulator = Math.min(this.accumulator + dt, 0.25);
      let steps = 0;
      while (this.accumulator >= FIXED_STEP && steps < 42) {
        const previous = { x: this.sim.pos.x, y: this.sim.pos.y, z: this.sim.pos.z };
        this.sim.step(frame, FIXED_STEP);
        if (this.sim.armed && !this.mission.running && !this.mission.complete) this.mission.start();
        if (this.mission.running) this.mission.updateStep(FIXED_STEP, previous, this.sim, this.arena);
        if (this.sim.armed) {
          const snapshot = this.sim.snapshot();
          this.telemetry.sample(this.sim.time, snapshot, frame, this.sim.mode);
          this.runTrace.sample(this.sim.time, snapshot);
          this.flightSeconds += FIXED_STEP;
        }
        if (this.sim.crashed && this.mission.running && this.settings.mission !== 'free') {
          this.mission.abort(this.sim, this.arena);
        }
        this.accumulator -= FIXED_STEP;
        steps++;
        if (this.mission.complete) break;
      }
      this.arena.update(dt, this.sim.time);
    } else {
      this.accumulator = 0;
      if (this.ui.startupVisible) this.arena.update(0, this.sim.time);
    }

    if (this.replay && !this.ui.blocking) this.updateReplay(dt);

    if (this.mission.complete && this.mission.result && !this.resultShown) {
      this.resultShown = true;
      this.lastResult = this.mission.result;
      this.ui.showResult(this.mission.result, this.runTrace.frames.length > 3);
    }

    while (this.mission.toasts.length) {
      const toast = this.mission.toasts.shift();
      if (!toast) continue;
      this.ui.toast(toast);
      this.message = toast;
      this.messageUntil = performance.now() + 2200;
    }
    if (this.message && performance.now() > this.messageUntil) this.message = null;

    this.linkTimer -= dt;
    if (this.linkTimer <= 0) {
      this.linkTimer = 0.12;
      this.link = this.arena.linkStatus(this.sim.pos);
    }

    this.ui.setRecording(this.telemetry.recording, this.telemetry.durationSeconds);
    this.telemetryTimer += dt;
    if (this.ui.settingsVisible && this.telemetryTimer > 0.35) {
      this.telemetryTimer = 0;
      this.ui.setTelemetry(this.telemetry.samples.length, this.telemetry.durationSeconds);
    }

    if (this.started && !paused && !this.qualityLow) {
      this.perfFrames++;
      if (time - this.perfWindow > 5000) {
        const measured = (this.perfFrames * 1000) / (time - this.perfWindow);
        if (measured < 40) {
          this.qualityLow = true;
          this.view.setQuality(true);
          this.ui.toast('ADAPTIVE QUALITY · LOCKING 60 FPS');
        }
        this.perfWindow = time;
        this.perfFrames = 0;
      }
    } else {
      this.perfWindow = time;
      this.perfFrames = 0;
    }

    const shouldPauseAudio =
      this.ui.settingsVisible || this.ui.resultVisible || this.replay !== null || this.ui.startupVisible;
    if (shouldPauseAudio !== this.audioPaused) {
      this.audioPaused = shouldPauseAudio;
      this.audio.setPaused(shouldPauseAudio);
    }
    if (!shouldPauseAudio) {
      this.audio.update(this.sim.motors.rpmNorm, this.sim.lastPropwash, this.sim.airspeed, dt);
    }

    this.render(frame, dt, time / 1000);
    requestAnimationFrame((next) => this.loop(next));
  }

  private updateReplay(dt: number): void {
    const replay = this.replay;
    if (!replay) return;
    replay.time += dt;
    const last = replay.frames[replay.frames.length - 1];
    if (!last || replay.time > last.t + 0.55) {
      this.replay = null;
      this.ui.showResult(replay.result, true);
      return;
    }
  }

  private replayFrame(): { pos: Vec3; quat: Quat; vel: Vec3 } | null {
    const replay = this.replay;
    if (!replay || replay.frames.length === 0) return null;
    const time = clamp(replay.time, 0, replay.frames[replay.frames.length - 1].t);
    while (replay.index < replay.frames.length - 2 && (replay.frames[replay.index + 1]?.t ?? 0) <= time) {
      replay.index++;
    }
    const a = replay.frames[replay.index];
    const b = replay.frames[Math.min(replay.index + 1, replay.frames.length - 1)];
    if (!a || !b) return null;
    const span = Math.max(1e-4, b.t - a.t);
    const alpha = clamp((time - a.t) / span, 0, 1);
    return {
      pos: {
        x: a.pos.x + (b.pos.x - a.pos.x) * alpha,
        y: a.pos.y + (b.pos.y - a.pos.y) * alpha,
        z: a.pos.z + (b.pos.z - a.pos.z) * alpha,
      },
      quat: qslerp(a.quat, b.quat, alpha),
      vel: {
        x: a.vel.x + (b.vel.x - a.vel.x) * alpha,
        y: a.vel.y + (b.vel.y - a.vel.y) * alpha,
        z: a.vel.z + (b.vel.z - a.vel.z) * alpha,
      },
    };
  }

  private replaySnapshot(base: QuadSnapshot, frame: { pos: Vec3; quat: Quat; vel: Vec3 }): QuadSnapshot {
    return {
      ...base,
      pos: frame.pos,
      quat: frame.quat,
      vel: frame.vel,
      attitude: attitudeFromQuat(frame.quat),
      altitude: frame.pos.y - this.arena.terrainHeight(frame.pos.x, frame.pos.z),
      airspeed: vlen(frame.vel) * 3.6,
      armed: true,
      crashed: false,
      mode: this.sim.mode,
    };
  }

  private render(frame: InputFrame, dt: number, clock: number): void {
    const replayFrame = this.replayFrame();
    const mode = this.replay || this.sim.armed ? 'fpv' : 'orbit';
    this.view.render(
      this.sim,
      {
        mode,
        uptilt: this.settings.uptilt,
        horizontalFov: this.settings.hFov,
        analog: this.settings.video === 'ANALOG',
        lq: this.link.lq,
        time: clock,
        propwash: this.sim.lastPropwash,
        replay: replayFrame,
      },
      dt,
    );

    const baseSnapshot = this.sim.snapshot();
    const snapshot = replayFrame ? this.replaySnapshot(baseSnapshot, replayFrame) : baseSnapshot;
    const missionInfo = this.mission.missionInfo(this.sim, this.arena);
    if (this.replay) {
      missionInfo.title = 'INSTANT REPLAY';
      missionInfo.targetLabel = '';
      missionInfo.timer = this.replay.time;
      missionInfo.score = this.lastResult?.score ?? missionInfo.score;
    }
    this.osd.draw({
      snapshot,
      sticks: frame,
      lq: this.link.lq,
      videoMode: this.settings.video,
      uptilt: this.settings.uptilt,
      verticalFov: this.view.verticalFov,
      recording: this.telemetry.recording,
      recordSeconds: this.telemetry.durationSeconds,
      mission: missionInfo,
      flightTime: this.flightSeconds,
      message: this.message,
      replay: this.replay !== null,
      fps: this.fps,
    });
  }
}

export function bootGame(): void {
  new Game();
}
