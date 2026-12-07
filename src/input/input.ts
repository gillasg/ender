import type { StickFrame } from '../sim/types';
import { GamepadManager, buttonMapFor, type ControllerProfile, type GamepadInfo } from './gamepads';
import { KeyboardState } from './keyboard';
import { shapeAxis, shapeThrottle, defaultShaping, type ShapingConfig, type ThrottleMode } from './shaping';

export type ActionName =
  | 'arm'
  | 'reset'
  | 'mode'
  | 'video'
  | 'uptiltUp'
  | 'uptiltDown'
  | 'record'
  | 'mute'
  | 'pause'
  | 'start';

export interface InputFrame extends StickFrame {
  source: 'gamepad' | 'keyboard';
  profile: ControllerProfile;
  gamepadId: string;
  connected: boolean;
  throttleMode: ThrottleMode;
  trigger: number;
  brake: number;
  hover: number;
  pressedButtons: number[];
}

export interface InputDiagnostics {
  connected: boolean;
  info: GamepadInfo | null;
  source: 'gamepad' | 'keyboard';
}

/** Merges Gamepad API, keyboard fallback, axis shaping and discrete actions. */
export class InputManager {
  shaping: ShapingConfig;
  readonly gamepads = new GamepadManager();
  private keyboard = new KeyboardState();
  private actions: ActionName[] = [];
  private autoThrottleMode = true;
  private lastProfile: ControllerProfile | null = null;
  private lastFrame: InputFrame | null = null;
  private pressedButtons: number[] = [];

  constructor(springHover = 0.485) {
    this.shaping = defaultShaping(springHover);
  }

  setThrottleMode(mode: ThrottleMode, fromUser = true): void {
    this.shaping.throttleMode = mode;
    if (fromUser) this.autoThrottleMode = false;
  }

  poll(dt: number): InputFrame {
    const pad = this.gamepads.poll();
    const edges = this.gamepads.justPressed(pad);
    this.pressedButtons = pad.buttons.filter((b) => b.pressed).length
      ? pad.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0)
      : [];

    const profile = pad.info?.profile ?? 'generic';
    if (pad.connected && pad.info && this.lastProfile !== profile) {
      this.lastProfile = profile;
      if (this.autoThrottleMode) {
        this.shaping.throttleMode = profile === 'radio' ? 'radio' : 'spring';
      }
    }
    if (!pad.connected) this.lastProfile = null;

    const usablePad = pad.connected && pad.axes.length >= 4;
    const source: 'gamepad' | 'keyboard' = usablePad ? 'gamepad' : 'keyboard';
    const keyboard = this.keyboard.poll(dt, this.shaping.springHover);

    let rawRoll = keyboard.roll;
    let rawPitch = keyboard.pitch;
    let rawYaw = keyboard.yaw;
    let throttleInput = keyboard.throttle;
    let trigger = 0;
    let brake = 0;
    let rawLeftY = 0;

    if (usablePad) {
      rawYaw = pad.axes[0] ?? 0;
      rawLeftY = pad.axes[1] ?? 0;
      rawRoll = pad.axes[2] ?? 0;
      rawPitch = pad.axes[3] ?? 0;
      trigger = pad.buttons[7]?.value ?? 0;
      brake = pad.buttons[6]?.value ?? 0;
      throttleInput = shapeThrottle(
        rawLeftY,
        this.shaping.springHover,
        this.shaping.throttleMode,
        trigger,
        brake,
      );
    }

    const roll = shapeAxis(rawRoll, this.shaping.roll.deadzone, this.shaping.roll.invert);
    const pitch = shapeAxis(rawPitch, this.shaping.pitch.deadzone, this.shaping.pitch.invert);
    const yaw = shapeAxis(rawYaw, this.shaping.yaw.deadzone, this.shaping.yaw.invert);

    const map = buttonMapFor(profile);
    for (const button of edges) {
      if (button === map.arm) this.actions.push('arm');
      if (button === map.mode) this.actions.push('mode');
      if (button === map.reset || button === 9 || button === 13) this.actions.push('reset');
      if (button === map.video) this.actions.push('video');
      if (button === map.uptiltDown || button === 14) this.actions.push('uptiltDown');
      if (button === map.uptiltUp || button === 15) this.actions.push('uptiltUp');
      if (button === map.record) this.actions.push('record');
    }

    this.actions.push(...this.keyboard.consumeActions());

    const frame: InputFrame = {
      throttle: Math.min(1, Math.max(0, throttleInput)),
      roll,
      pitch,
      yaw,
      rawThrottle: usablePad ? (rawLeftY + 1) / 2 : throttleInput,
      rawRoll,
      rawPitch,
      rawYaw,
      source,
      profile,
      gamepadId: pad.info?.id ?? '',
      connected: pad.connected,
      throttleMode: this.shaping.throttleMode,
      trigger,
      brake,
      hover: this.shaping.springHover,
      pressedButtons: this.pressedButtons,
    };
    this.lastFrame = frame;
    return frame;
  }

  consumeActions(): ActionName[] {
    const actions = this.actions;
    this.actions = [];
    return actions;
  }

  diagnostics(): InputDiagnostics {
    const frame = this.lastFrame;
    return {
      connected: frame?.connected ?? false,
      info: this.gamepads.list()[0] ?? null,
      source: frame?.source ?? 'keyboard',
    };
  }

  get keyboardKeys(): string[] {
    return this.keyboard.keysDown;
  }
}
