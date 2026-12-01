/**
 * Desktop input for the 3D view: WASD (camera-relative), mouse look with
 * pointer lock, Shift sprint, Space jump, hold left mouse to wind up a throw,
 * right mouse / E pass, Q hide the ball, F catch, V switch TPP/FPP,
 * Tab watch the next teammate (when eliminated).
 * Touch controls feed the same state from React (joystick, look pad, buttons).
 */
export interface InputHandlers {
  throwDown(): void;
  throwUp(): void;
  pass(): void;
  hide(): void;
  jump(): void;
  catchBall(): void;
  toggleCamera(): void;
  nextSpectate(): void;
  look(dx: number, dy: number): void;
}

export class Input3D {
  keys = new Set<string>();
  joy = { x: 0, y: 0 };
  sprintTouch = false;
  sensitivity = 0.0024;
  invertY = false;
  enabled = true;
  private canvas: HTMLCanvasElement | null = null;

  constructor(private h: InputHandlers) {}

  /** camera-relative movement: forward/right in -1..1 */
  move() {
    if (this.joy.x || this.joy.y) return { f: -this.joy.y, r: this.joy.x };
    const k = (c: string) => this.keys.has(c);
    return {
      f: (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0),
      r: (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0),
    };
  }
  sprint() {
    return this.sprintTouch || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
  }

  private kd = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const handled = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyQ', 'KeyF', 'KeyV', 'Tab'];
    if (!handled.includes(e.code)) return;
    e.preventDefault();
    if (!this.enabled || this.keys.has(e.code)) return;
    this.keys.add(e.code);
    switch (e.code) {
      case 'Space':
        this.h.jump();
        break;
      case 'KeyE':
        this.h.pass();
        break;
      case 'KeyQ':
        this.h.hide();
        break;
      case 'KeyF':
        this.h.catchBall();
        break;
      case 'KeyV':
        this.h.toggleCamera();
        break;
      case 'Tab':
        this.h.nextSpectate();
        break;
    }
  };
  private ku = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private md = (e: MouseEvent) => {
    if (!this.enabled) return;
    if (document.pointerLockElement !== this.canvas) {
      this.canvas?.requestPointerLock?.()?.catch?.(() => {});
    }
    if (e.button === 0) this.h.throwDown();
    if (e.button === 2) this.h.pass();
  };
  private mu = (e: MouseEvent) => {
    if (e.button === 0) this.h.throwUp();
  };
  private mm = (e: MouseEvent) => {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    this.h.look(e.movementX * this.sensitivity, e.movementY * this.sensitivity * (this.invertY ? -1 : 1));
  };
  private blur = () => this.keys.clear();
  private ctx = (e: Event) => e.preventDefault();

  attach(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    window.addEventListener('keydown', this.kd);
    window.addEventListener('keyup', this.ku);
    window.addEventListener('blur', this.blur);
    canvas.addEventListener('mousedown', this.md);
    window.addEventListener('mouseup', this.mu);
    window.addEventListener('mousemove', this.mm);
    canvas.addEventListener('contextmenu', this.ctx);
  }
  detach() {
    window.removeEventListener('keydown', this.kd);
    window.removeEventListener('keyup', this.ku);
    window.removeEventListener('blur', this.blur);
    this.canvas?.removeEventListener('mousedown', this.md);
    window.removeEventListener('mouseup', this.mu);
    window.removeEventListener('mousemove', this.mm);
    this.canvas?.removeEventListener('contextmenu', this.ctx);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock?.();
  }
}
