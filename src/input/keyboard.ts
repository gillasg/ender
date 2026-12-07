import type { ActionName } from './input';

const AXIS_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

const ACTION_KEYS: Record<string, ActionName> = {
  Space: 'arm',
  KeyR: 'reset',
  KeyF: 'mode',
  KeyV: 'video',
  KeyP: 'record',
  KeyM: 'mute',
  Tab: 'pause',
  Escape: 'pause',
  Enter: 'start',
  BracketLeft: 'uptiltDown',
  BracketRight: 'uptiltUp',
};

export class KeyboardState {
  private down = new Set<string>();
  private queue: ActionName[] = [];
  private throttleOffset = 0;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      if (AXIS_KEYS.has(event.code) || event.code === 'Tab' || event.code === 'Space') {
        event.preventDefault();
      }
      this.down.add(event.code);
      const action = ACTION_KEYS[event.code];
      if (action) this.queue.push(action);
    });
    window.addEventListener('keyup', (event) => {
      this.down.delete(event.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.throttleOffset = 0;
    });
  }

  poll(dt: number, hover: number): { throttle: number; roll: number; pitch: number; yaw: number } {
    const up = this.down.has('ArrowUp');
    const down = this.down.has('ArrowDown');
    let targetOffset = 0;
    if (up && !down) targetOffset = 1 - hover;
    if (down && !up) targetOffset = -hover;
    const speed = 2.6;
    if (targetOffset === 0) {
      const spring = speed * dt * 1.8;
      this.throttleOffset = Math.abs(this.throttleOffset) <= spring ? 0 : this.throttleOffset - Math.sign(this.throttleOffset) * spring;
    } else {
      const delta = targetOffset - this.throttleOffset;
      const move = speed * dt;
      this.throttleOffset += Math.abs(delta) <= move ? delta : Math.sign(delta) * move;
    }
    const roll = (this.down.has('KeyD') ? 1 : 0) - (this.down.has('KeyA') ? 1 : 0);
    const pitch = (this.down.has('KeyS') ? 1 : 0) - (this.down.has('KeyW') ? 1 : 0);
    const yaw = (this.down.has('ArrowRight') ? 1 : 0) - (this.down.has('ArrowLeft') ? 1 : 0);
    return {
      throttle: Math.min(1, Math.max(0, hover + this.throttleOffset)),
      roll,
      pitch,
      yaw,
    };
  }

  consumeActions(): ActionName[] {
    const actions = this.queue;
    this.queue = [];
    return actions;
  }

  get keysDown(): string[] {
    return [...this.down];
  }
}
