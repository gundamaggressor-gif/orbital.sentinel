export type SfxKey =
  | 'blaster'
  | 'enemy_fire'
  | 'hit_spark'
  | 'boost'
  | 'explosion'
  | 'commander_alert'
  | 'player_hit'
  | 'pickup'
  | 'ui_click';

const SFX_URLS: Record<SfxKey, string> = {
  blaster: 'assets/audio/sfx_blaster.wav',
  enemy_fire: 'assets/audio/sfx_enemy_fire.wav',
  hit_spark: 'assets/audio/sfx_hit_spark.wav',
  boost: 'assets/audio/sfx_boost.wav',
  explosion: 'assets/audio/sfx_explosion.wav',
  commander_alert: 'assets/audio/sfx_commander_alert.wav',
  player_hit: 'assets/audio/sfx_player_hit.wav',
  pickup: 'assets/audio/sfx_pickup.wav',
  ui_click: 'assets/audio/sfx_ui_click.wav',
};

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private bgmEl: HTMLAudioElement | null = null;
  private muted = false;
  private unlocked = false;
  private loadingPromise: Promise<void> | null = null;
  private lastPlayTime = new Map<SfxKey, number>();

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        this.ctx = new Ctx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loadingPromise && this.ctx) {
      this.loadingPromise = this.preloadSfx(this.ctx);
    }
    if (!this.bgmEl) {
      this.bgmEl = new Audio('assets/audio/bgm_orbital.mp3');
      this.bgmEl.loop = true;
      this.bgmEl.volume = 0.34;
    }
    this.unlocked = true;
    if (!this.muted && this.bgmEl.paused) {
      this.bgmEl.play().catch(() => {});
    }
  }

  private async preloadSfx(ctx: AudioContext): Promise<void> {
    const entries = Object.entries(SFX_URLS) as [SfxKey, string][];
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // Ignore decode errors in headless/offline edge cases
        }
      })
    );
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.bgmEl) {
      if (this.muted) {
        this.bgmEl.pause();
      } else if (this.unlocked) {
        this.bgmEl.play().catch(() => {});
      }
    }
    return this.muted;
  }

  public play(key: SfxKey, volume = 0.55, pitchJitter = 0.06): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = performance.now();
    const last = this.lastPlayTime.get(key) ?? 0;
    if (now - last < 38) return;
    this.lastPlayTime.set(key, now);

    const buf = this.buffers.get(key);
    if (!buf) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (pitchJitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    }
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();
  }
}
