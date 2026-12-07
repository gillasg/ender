export type ControllerProfile = 'dualshock' | 'dualsense' | 'xbox' | 'radio' | 'generic';

export interface GamepadInfo {
  index: number;
  id: string;
  mapping: string;
  profile: ControllerProfile;
  connected: boolean;
  axes: number;
  buttons: number;
}

const RADIO_PATTERN = /radiomaster|tbs|opentx|edgetx|frsky|flysky|jumper|tx16|tx12|zorro|radio|sim ?controller|usb ?joystick/i;

export function detectProfile(id: string): ControllerProfile {
  const lower = id.toLowerCase();
  if (/dualshock|playstation 4|ps4|wireless controller/.test(lower)) return 'dualshock';
  if (/dualsense|playstation 5|ps5/.test(lower)) return 'dualsense';
  if (/xbox|xinput/.test(lower)) return 'xbox';
  if (RADIO_PATTERN.test(lower)) return 'radio';
  return 'generic';
}

export interface RawPadState {
  axes: number[];
  buttons: { pressed: boolean; value: number }[];
  connected: boolean;
  info: GamepadInfo | null;
}

/** Native Gamepad API reader with console/radio auto-detection. */
export class GamepadManager {
  private info: GamepadInfo | null = null;
  private previousButtons: boolean[] = [];
  private lastId = '';

  poll(): RawPadState {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const candidate of pads) {
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }
    if (!pad) {
      this.info = null;
      this.previousButtons = [];
      return { axes: [], buttons: [], connected: false, info: null };
    }
    if (pad.id !== this.lastId) {
      this.lastId = pad.id;
      this.info = {
        index: pad.index,
        id: pad.id,
        mapping: pad.mapping || 'non-standard',
        profile: detectProfile(pad.id),
        connected: true,
        axes: pad.axes.length,
        buttons: pad.buttons.length,
      };
    } else if (this.info) {
      this.info = { ...this.info, index: pad.index, axes: pad.axes.length, buttons: pad.buttons.length };
    }
    return {
      axes: Array.from(pad.axes),
      buttons: pad.buttons.map((b) => ({ pressed: b.pressed, value: b.value })),
      connected: true,
      info: this.info,
    };
  }

  /** Returns newly pressed buttons only. */
  justPressed(state: RawPadState): number[] {
    const pressed = state.buttons.map((b) => b.pressed || b.value > 0.5);
    const edges: number[] = [];
    for (let i = 0; i < pressed.length; i++) {
      if (pressed[i] && !this.previousButtons[i]) edges.push(i);
    }
    this.previousButtons = pressed;
    return edges;
  }

  list(): GamepadInfo[] {
    return this.info ? [this.info] : [];
  }
}

export interface ButtonMap {
  arm: number;
  mode: number;
  reset: number;
  video: number;
  uptiltDown: number;
  uptiltUp: number;
  record: number;
}

export function buttonMapFor(profile: ControllerProfile): ButtonMap {
  switch (profile) {
    case 'radio':
      return { arm: 0, mode: 1, reset: 2, video: 3, uptiltDown: 4, uptiltUp: 5, record: 8 };
    default:
      // PlayStation / Xbox standard layout share these indices.
      return { arm: 0, mode: 2, reset: 3, video: 1, uptiltDown: 4, uptiltUp: 5, record: 8 };
  }
}

export const CONTROLLER_CHEATSHEET = [
  ['Cross / A', 'Arm / disarm'],
  ['Square / X', 'Acro / Angle mode'],
  ['Triangle / Y', 'Instant reset'],
  ['Circle / B', 'Analog / Digital video'],
  ['L1 / LB', 'Camera uptilt down'],
  ['R1 / RB', 'Camera uptilt up'],
  ['Options / Start', 'Instant reset'],
  ['Touchpad / Share', 'Record telemetry'],
];
