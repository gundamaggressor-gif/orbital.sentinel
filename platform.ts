const memStore = new Map<string, unknown>();

function readLocalFallback<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      return JSON.parse(raw) as T;
    }
  } catch {
    // Sandboxed iframe — use in-memory fallback
  }
  return memStore.has(key) ? (memStore.get(key) as T) : fallback;
}

function writeLocalFallback(key: string, value: unknown): void {
  memStore.set(key, value);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore SecurityError in sandboxed iframe
  }
}

export async function loadHighScore(): Promise<number> {
  const storage = window.pillowfort?.storage;
  if (storage) {
    try {
      const val = await Promise.race([
        storage.get<number>('high_score', 0),
        new Promise<number>((resolve) => setTimeout(() => resolve(0), 600)),
      ]);
      return typeof val === 'number' && Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  }
  const local = readLocalFallback<number>('ovm_high_score', 0);
  return typeof local === 'number' && Number.isFinite(local) ? local : 0;
}

export function saveHighScore(score: number): void {
  const clean = Math.max(0, Math.floor(score));
  const storage = window.pillowfort?.storage;
  if (storage) {
    storage.set('high_score', clean).catch(() => {});
  } else {
    writeLocalFallback('ovm_high_score', clean);
  }
}

export function setTouchControlsPlaying(onLook: (dx: number, dy: number) => void): void {
  window.pillowfort?.gamepad?.setControls({
    dpad: 'wasd',
    a: { label: 'Fire', key: 'KeyJ' },
    b: { label: 'Boost', key: 'KeyF' },
    x: { label: 'Up', key: 'Space' },
    y: { label: 'Down', key: 'ShiftLeft' },
    look: onLook,
  });
}

export function clearTouchControls(): void {
  window.pillowfort?.gamepad?.setControls(null);
}
