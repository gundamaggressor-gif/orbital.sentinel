export interface FlightInput {
  forward: number; // -1..1
  right: number; // -1..1
  up: number; // -1..1
  lookX: number; // radians delta this frame
  lookY: number; // radians delta this frame
  firing: boolean;
  boostPressed: boolean;
  pointerLocked: boolean;
}

export class InputController {
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private boostQueued = false;
  private lookAccumX = 0;
  private lookAccumY = 0;
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private pointerLocked = false;
  private enabled = false;

  private readonly canvas: HTMLCanvasElement;
  private readonly onMuteToggle: () => void;
  private readonly onPauseToggle: () => void;
  private readonly onFirstGesture: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks: {
      onMuteToggle: () => void;
      onPauseToggle: () => void;
      onFirstGesture: () => void;
    }
  ) {
    this.canvas = canvas;
    this.onMuteToggle = callbacks.onMuteToggle;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onFirstGesture = callbacks.onFirstGesture;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);

    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.boostQueued = false;
      this.isDragging = false;
      this.lookAccumX = 0;
      this.lookAccumY = 0;
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
    }
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public addTouchLookDelta(dx: number, dy: number): void {
    if (!this.enabled) return;
    this.lookAccumX -= dx * 0.0042;
    this.lookAccumY -= dy * 0.0036;
  }

  public requestLock(): void {
    if (!this.enabled) return;
    try {
      const p = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    } catch {
      // Fallback drag/aim still works cleanly
    }
  }

  public sample(dt: number): FlightInput {
    if (!this.enabled) {
      return {
        forward: 0,
        right: 0,
        up: 0,
        lookX: 0,
        lookY: 0,
        firing: false,
        boostPressed: false,
        pointerLocked: false,
      };
    }

    let forward = 0;
    if (this.keys.has('KeyW')) forward += 1;
    if (this.keys.has('KeyS')) forward -= 1;

    let right = 0;
    if (this.keys.has('KeyD')) right += 1;
    if (this.keys.has('KeyA')) right -= 1;

    let up = 0;
    if (this.keys.has('Space') || this.keys.has('KeyE')) up += 1;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyQ') || this.keys.has('KeyC')) {
      up -= 1;
    }

    // Keyboard arrow look fallback
    const keyTurnSpeed = 2.1 * dt;
    let lookX = this.lookAccumX;
    let lookY = this.lookAccumY;
    this.lookAccumX = 0;
    this.lookAccumY = 0;

    if (this.keys.has('ArrowLeft')) lookX += keyTurnSpeed;
    if (this.keys.has('ArrowRight')) lookX -= keyTurnSpeed;
    if (this.keys.has('ArrowUp')) lookY += keyTurnSpeed * 0.8;
    if (this.keys.has('ArrowDown')) lookY -= keyTurnSpeed * 0.8;

    let firing = this.mouseDownLeft || this.keys.has('KeyJ');
    let boostPressed = this.boostQueued || this.mouseDownRight || this.keys.has('KeyF');
    this.boostQueued = false;

    // Hardware gamepad support
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const dz = 0.16;
      const lx = Math.abs(pad.axes[0] ?? 0) > dz ? pad.axes[0] : 0;
      const ly = Math.abs(pad.axes[1] ?? 0) > dz ? pad.axes[1] : 0;
      const rx = Math.abs(pad.axes[2] ?? 0) > dz ? pad.axes[2] : 0;
      const ry = Math.abs(pad.axes[3] ?? 0) > dz ? pad.axes[3] : 0;

      right += lx;
      forward -= ly;
      lookX -= rx * 2.6 * dt;
      lookY -= ry * 2.0 * dt;

      if (pad.buttons[0]?.pressed) up += 1; // A
      if (pad.buttons[1]?.pressed) up -= 1; // B
      if (pad.buttons[7]?.pressed || pad.buttons[5]?.pressed) firing = true; // RT/RB
      if (pad.buttons[6]?.pressed || pad.buttons[4]?.pressed) boostPressed = true; // LT/LB
      break;
    }

    return {
      forward: Math.max(-1, Math.min(1, forward)),
      right: Math.max(-1, Math.min(1, right)),
      up: Math.max(-1, Math.min(1, up)),
      lookX,
      lookY,
      firing,
      boostPressed,
      pointerLocked: this.pointerLocked,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.onFirstGesture();
    if (e.code === 'KeyM') {
      this.onMuteToggle();
      return;
    }
    if (e.code === 'KeyP' && this.enabled) {
      this.onPauseToggle();
      return;
    }
    if (this.enabled && (e.code === 'Space' || e.code.startsWith('Arrow'))) {
      e.preventDefault();
    }
    if (e.code === 'KeyF' && !this.keys.has('KeyF')) {
      this.boostQueued = true;
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.isDragging = false;
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.onFirstGesture();
    if (!this.enabled) return;
    if (e.button === 0) {
      this.mouseDownLeft = true;
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (!this.pointerLocked) {
        this.requestLock();
      }
    } else if (e.button === 2) {
      this.mouseDownRight = true;
      this.boostQueued = true;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDownLeft = false;
      this.isDragging = false;
    } else if (e.button === 2) {
      this.mouseDownRight = false;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (this.pointerLocked) {
      const mx = Math.max(-80, Math.min(80, e.movementX));
      const my = Math.max(-80, Math.min(80, e.movementY));
      this.lookAccumX -= mx * 0.0024;
      this.lookAccumY -= my * 0.0021;
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.lookAccumX -= dx * 0.0036;
      this.lookAccumY -= dy * 0.0030;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
