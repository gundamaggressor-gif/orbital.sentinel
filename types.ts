export type GameScreen = 'title' | 'playing' | 'gameover';

export type EnemyKind = 'scout' | 'commander';

export interface PlayerStateSnapshot {
  x: number;
  y: number;
  z: number;
  hp: number;
  maxHp: number;
  boost: number;
  yaw: number;
  pitch: number;
}

export interface GameStateSnapshot {
  screen: GameScreen;
  score: number;
  highScore: number;
  lives: number;
  wave: number;
  enemiesRemaining: number;
  commandersDefeated: number;
  paused: boolean;
  player: PlayerStateSnapshot;
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startGame(): void;
  spawnCommander(): void;
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T | null>;
        set<T>(key: string, value: T): Promise<T>;
        delete(key: string): Promise<void>;
        onAutoSave?: (
          callback: (reason: string) => Record<string, unknown> | void,
          options?: { intervalMs?: number; key?: string }
        ) => () => void;
      };
      gamepad?: {
        setControls(
          controls: {
            dpad?: true | 'arrows' | 'wasd';
            a?: true | string | { label: string; key: string };
            b?: true | string | { label: string; key: string };
            x?: true | string | { label: string; key: string };
            y?: true | string | { label: string; key: string };
            look?: (dx: number, dy: number) => void;
            zoom?: true;
          } | null
        ): void;
      };
    };
  }
}
