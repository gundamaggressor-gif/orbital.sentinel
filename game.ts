import * as THREE from 'three';
import { AudioSystem } from './audio';
import { InputController } from './input';
import { clearTouchControls, loadHighScore, saveHighScore, setTouchControlsPlaying } from './platform';
import { EnemyKind, GameHandle, GameScreen, GameStateSnapshot } from './types';
import { VfxSystem } from './vfx';
import { SpaceWorld } from './world';

interface EnemyUnit {
  id: number;
  kind: EnemyKind;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  hp: number;
  maxHp: number;
  radius: number;
  orbitAngle: number;
  orbitDir: number;
  verticalOffset: number;
  fireCooldown: number;
  hitFlash: number;
  // Heavy Charger dash state
  dashState: 'orbit' | 'telegraph' | 'dash' | 'recover';
  dashTimer: number;
  dashDir: THREE.Vector3;
  chargeMaterials: THREE.MeshStandardMaterial[];
}

export interface LoadedModels {
  sentinel: THREE.Group;
  scout: THREE.Group;
  commander: THREE.Group;
  derelictHulk: THREE.Group;
  asteroidA: THREE.Group;
  asteroidB: THREE.Group;
  earthTexture: THREE.Texture;
}

const ARENA_RADIUS = 155;
const PLAYER_MAX_HP = 100;
const PLAYER_RADIUS = 2.0;

export class OrbitalVanguardGame {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;
  private readonly audio: AudioSystem;
  private readonly input: InputController;
  private readonly world: SpaceWorld;
  private readonly vfx: VfxSystem;
  private readonly models: LoadedModels;

  // Player mecha
  private readonly playerRoot: THREE.Group;
  private readonly playerVisual: THREE.Group;
  private readonly playerThrusters: THREE.Object3D[] = [];
  private readonly playerPos = new THREE.Vector3(0, 0, 0);
  private readonly playerVel = new THREE.Vector3(0, 0, 0);
  private readonly playerQuat = new THREE.Quaternion();
  private aimYaw = 0;
  private aimPitch = -0.04;
  private playerHp = PLAYER_MAX_HP;
  private playerBoost = 100;
  private boostActiveTimer = 0;
  private boostCooldown = 0;
  private fireCooldown = 0;
  private invulnTimer = 0;
  private recoilOffset = 0;
  private hitmarkerTimer = 0;
  private damageFlash = 0;
  private cameraShake = 0;
  private readonly camCurrentPos = new THREE.Vector3(1.5, 3.2, 11);
  private readonly camLookTarget = new THREE.Vector3(0, 0, -30);

  // Enemies & Wave state
  private enemies: EnemyUnit[] = [];
  private nextEnemyId = 1;
  private screen: GameScreen = 'title';
  private paused = false;
  private score = 0;
  private highScore = 0;
  private wave = 1;
  private waveClearDelay = 0;
  private nextCommanderScore = 1000;
  private commandersDefeated = 0;
  private alertTimer = 0;
  private titleOrbitAngle = 0.35;
  private elapsed = 0;

  // DOM HUD elements
  private readonly elHudTop = document.getElementById('hud-top')!;
  private readonly elReticle = document.getElementById('reticle')!;
  private readonly elAimHint = document.getElementById('aim-hint')!;
  private readonly elTitleScreen = document.getElementById('title-screen')!;
  private readonly elGameoverScreen = document.getElementById('gameover-screen')!;
  private readonly elHpFill = document.getElementById('hp-fill')!;
  private readonly elHpText = document.getElementById('hp-text')!;
  private readonly elBoostFill = document.getElementById('boost-fill')!;
  private readonly elBoostText = document.getElementById('boost-text')!;
  private readonly elSpeedReadout = document.getElementById('speed-readout')!;
  private readonly elWavePill = document.getElementById('wave-pill')!;
  private readonly elAlertBanner = document.getElementById('alert-banner')!;
  private readonly elScoreVal = document.getElementById('score-val')!;
  private readonly elBestVal = document.getElementById('best-val')!;
  private readonly elDamageVignette = document.getElementById('damage-vignette')!;
  private readonly elFinalScore = document.getElementById('final-score')!;
  private readonly elFinalBest = document.getElementById('final-best')!;
  private readonly elFinalWave = document.getElementById('final-wave')!;
  private readonly elMuteBtn = document.getElementById('mute-btn')!;

  // Scratch vectors to avoid per-frame allocations
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpMat4 = new THREE.Matrix4();

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    hudCanvas: HTMLCanvasElement,
    models: LoadedModels
  ) {
    this.scene = scene;
    this.camera = camera;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext('2d')!;
    this.models = models;
    this.audio = new AudioSystem();
    this.world = new SpaceWorld();
    this.vfx = new VfxSystem(scene);

    this.input = new InputController(canvas, {
      onMuteToggle: () => this.toggleMute(),
      onPauseToggle: () => this.togglePause(),
      onFirstGesture: () => this.audio.unlock(),
    });

    // Build 3D space battlefield
    this.world.build(scene, {
      earthTexture: models.earthTexture,
      asteroidA: models.asteroidA,
      asteroidB: models.asteroidB,
      derelictHulk: models.derelictHulk,
    });

    // Build player mecha hierarchy
    this.playerRoot = new THREE.Group();
    this.playerVisual = new THREE.Group();
    const sentinelClone = models.sentinel.clone(true);
    sentinelClone.position.y = -1.8;
    sentinelClone.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
      if (child.name.includes('ThrusterGlow')) {
        this.playerThrusters.push(child);
      }
    });
    this.playerVisual.add(sentinelClone);
    this.playerRoot.add(this.playerVisual);
    this.scene.add(this.playerRoot);

    // Wire UI buttons
    document.getElementById('play-btn')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.play('ui_click', 0.5);
      this.startGame();
    });
    document.getElementById('retry-btn')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.play('ui_click', 0.5);
      this.startGame();
    });
    this.elMuteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.toggleMute();
    });

    // Hydrate high score asynchronously
    loadHighScore().then((hs) => {
      this.highScore = Math.max(this.highScore, hs);
      this.elBestVal.textContent = `BEST ${this.highScore}`;
    });

    // Initial title camera pose
    this.updateTitleCamera(0);
    this.syncHudDom();
  }

  public getHandle(): GameHandle {
    const self = this;
    return {
      get state(): GameStateSnapshot {
        return self.getSnapshot();
      },
      sim(seconds: number) {
        const steps = Math.max(1, Math.round(seconds * 60));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          self.step(dt);
        }
      },
      pause() {
        self.paused = true;
      },
      resume() {
        self.paused = false;
      },
      startGame() {
        self.startGame();
      },
      spawnCommander() {
        if (self.screen === 'playing') {
          self.spawnEnemy('commander');
        }
      },
    };
  }

  public getSnapshot(): GameStateSnapshot {
    return {
      screen: this.screen,
      score: this.score,
      highScore: this.highScore,
      lives: this.playerHp > 0 ? 1 : 0,
      wave: this.wave,
      enemiesRemaining: this.enemies.length,
      commandersDefeated: this.commandersDefeated,
      paused: this.paused,
      player: {
        x: Math.round(this.playerPos.x * 100) / 100,
        y: Math.round(this.playerPos.y * 100) / 100,
        z: Math.round(this.playerPos.z * 100) / 100,
        hp: Math.round(this.playerHp),
        maxHp: PLAYER_MAX_HP,
        boost: Math.round(this.playerBoost),
        yaw: Math.round(this.aimYaw * 1000) / 1000,
        pitch: Math.round(this.aimPitch * 1000) / 1000,
      },
    };
  }

  public startGame(): void {
    this.clearEnemies();
    this.vfx.clearAll();

    this.screen = 'playing';
    this.paused = false;
    this.score = 0;
    this.wave = 1;
    this.waveClearDelay = 0;
    this.nextCommanderScore = 1000;
    this.commandersDefeated = 0;
    this.alertTimer = 0;

    this.playerPos.set(0, 0, 0);
    this.playerVel.set(0, 0, 0);
    this.aimYaw = 0;
    this.aimPitch = -0.02;
    this.playerQuat.identity();
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.quaternion.copy(this.playerQuat);
    this.playerVisual.rotation.set(0, 0, 0);
    this.playerVisual.position.set(0, 0, 0);

    this.playerHp = PLAYER_MAX_HP;
    this.playerBoost = 100;
    this.boostActiveTimer = 0;
    this.boostCooldown = 0;
    this.fireCooldown = 0;
    this.invulnTimer = 1.0;
    this.damageFlash = 0;
    this.cameraShake = 0;

    this.camCurrentPos.set(1.5, 3.1, 10.6);
    this.camLookTarget.set(0, 0, -40);

    this.elTitleScreen.classList.add('hidden');
    this.elGameoverScreen.classList.add('hidden');
    this.elHudTop.classList.remove('hud-hidden');
    this.elReticle.classList.remove('hud-hidden');
    this.elAimHint.classList.remove('hud-hidden');
    this.elAlertBanner.classList.remove('visible');

    this.input.setEnabled(true);
    setTouchControlsPlaying((dx, dy) => this.input.addTouchLookDelta(dx, dy));

    this.spawnWave(1);
    this.updateCamera(1);
    this.syncHudDom();
  }

  private endGame(): void {
    this.screen = 'gameover';
    this.input.setEnabled(false);
    clearTouchControls();

    if (this.score > this.highScore) {
      this.highScore = this.score;
      saveHighScore(this.highScore);
    }

    this.elHudTop.classList.add('hud-hidden');
    this.elReticle.classList.add('hud-hidden');
    this.elAimHint.classList.add('hud-hidden');
    this.elAlertBanner.classList.remove('visible');
    this.elFinalScore.textContent = String(this.score);
    this.elFinalBest.textContent = String(this.highScore);
    this.elFinalWave.textContent = String(this.wave);
    this.elGameoverScreen.classList.remove('hidden');

    this.vfx.spawnExplosion(this.playerPos, true);
    this.audio.play('explosion', 0.85, 0.05);
  }

  private toggleMute(): void {
    const muted = this.audio.toggleMute();
    this.elMuteBtn.textContent = muted ? 'SFX OFF' : 'SFX ON';
  }

  private togglePause(): void {
    if (this.screen !== 'playing') return;
    this.paused = !this.paused;
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.mesh);
    }
    this.enemies = [];
  }

  private spawnWave(waveNum: number): void {
    const scoutCount = Math.min(9, 3 + waveNum);
    for (let i = 0; i < scoutCount; i++) {
      this.spawnEnemy('scout', i, scoutCount);
    }
    if (waveNum >= 3 && waveNum % 2 === 1) {
      this.spawnEnemy('commander');
    }
  }

  private spawnEnemy(kind: EnemyKind, index = 0, total = 1): void {
    const isCommander = kind === 'commander';
    const template = isCommander ? this.models.commander : this.models.scout;
    const root = new THREE.Group();
    const model = template.clone(true);
    model.position.y = isCommander ? -2.2 : -1.8;

    const chargeMaterials: THREE.MeshStandardMaterial[] = [];
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const origMat = mesh.material as THREE.MeshStandardMaterial;
        if (origMat) {
          const clonedMat = origMat.clone();
          mesh.material = clonedMat;
          if (isCommander && (clonedMat.name.includes('Visor') || clonedMat.name.includes('Thruster'))) {
            chargeMaterials.push(clonedMat);
          }
        }
      }
    });
    root.add(model);

    // Spawn ahead in an arc on Wave 1 so action is visible immediately; around player otherwise
    const baseAngle =
      this.wave === 1 && !isCommander
        ? -Math.PI / 2 + ((index / Math.max(1, total - 1)) - 0.5) * 1.45
        : Math.random() * Math.PI * 2;
    const dist = isCommander ? 68 : 46 + Math.random() * 24;
    const height = (Math.random() - 0.5) * 26;

    const spawnPos = new THREE.Vector3(
      this.playerPos.x + Math.cos(baseAngle) * dist,
      this.playerPos.y + height,
      this.playerPos.z + Math.sin(baseAngle) * dist
    );
    // Keep inside arena
    if (spawnPos.length() > ARENA_RADIUS - 18) {
      spawnPos.setLength(ARENA_RADIUS - 18);
    }

    root.position.copy(spawnPos);
    this.scene.add(root);

    const hp = isCommander ? 145 + (this.wave - 1) * 18 : 42 + (this.wave - 1) * 6;
    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      mesh: root,
      pos: spawnPos,
      vel: new THREE.Vector3(),
      hp,
      maxHp: hp,
      radius: isCommander ? 3.0 : 2.15,
      orbitAngle: Math.random() * Math.PI * 2,
      orbitDir: Math.random() > 0.5 ? 1 : -1,
      verticalOffset: (Math.random() - 0.5) * 14,
      fireCooldown: 0.9 + Math.random() * 1.1,
      hitFlash: 0,
      dashState: 'orbit',
      dashTimer: 3.2 + Math.random() * 2.0,
      dashDir: new THREE.Vector3(0, 0, -1),
      chargeMaterials,
    });

    if (isCommander) {
      this.alertTimer = 4.2;
      this.elAlertBanner.classList.add('visible');
      this.audio.play('commander_alert', 0.72, 0.02);
    }
  }

  public step(dt: number): void {
    if (this.paused) return;
    this.elapsed += dt;

    if (this.screen === 'title') {
      this.world.update(dt, this.playerPos);
      this.updateTitleCamera(dt);
      this.renderHudOverlay();
      return;
    }

    if (this.screen === 'gameover') {
      this.world.update(dt, this.playerPos);
      this.vfx.update(dt, this.camera.position);
      this.updateTitleCamera(dt * 0.5);
      this.renderHudOverlay();
      return;
    }

    // Active Gameplay Step
    const inp = this.input.sample(dt);

    // 1. Update separate aim rotation (yaw/pitch)
    this.aimYaw += inp.lookX;
    this.aimPitch = Math.max(-1.12, Math.min(1.12, this.aimPitch + inp.lookY));

    // Aim basis vectors
    this.tmpEuler.set(this.aimPitch, this.aimYaw, 0, 'YXZ');
    const aimQuat = this.tmpQuat.setFromEuler(this.tmpEuler);
    const aimForward = this.tmpVecA.set(0, 0, -1).applyQuaternion(aimQuat).normalize();
    const aimRight = this.tmpVecB.set(1, 0, 0).applyQuaternion(aimQuat).normalize();
    const worldUp = this.tmpVecC.set(0, 1, 0);

    // 2. Thruster Boost trigger
    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (this.boostActiveTimer > 0) this.boostActiveTimer = Math.max(0, this.boostActiveTimer - dt);

    if (inp.boostPressed && this.boostCooldown <= 0 && this.playerBoost >= 28) {
      this.playerBoost = Math.max(0, this.playerBoost - 30);
      this.boostActiveTimer = 0.34;
      this.boostCooldown = 0.45;
      this.invulnTimer = Math.max(this.invulnTimer, 0.28);

      const boostDir = new THREE.Vector3();
      boostDir.addScaledVector(aimForward, inp.forward);
      boostDir.addScaledVector(aimRight, inp.right);
      boostDir.addScaledVector(worldUp, inp.up);
      if (boostDir.lengthSq() < 0.01) {
        boostDir.copy(aimForward);
      } else {
        boostDir.normalize();
      }
      this.playerVel.copy(boostDir.multiplyScalar(64));
      this.audio.play('boost', 0.65, 0.08);
    } else if (this.boostActiveTimer <= 0) {
      this.playerBoost = Math.min(100, this.playerBoost + dt * 22);
    }

    // 3. 3D Space Movement Acceleration & Damping
    const accel = this.boostActiveTimer > 0 ? 48 : 88;
    const wishDir = new THREE.Vector3();
    wishDir.addScaledVector(aimForward, inp.forward);
    wishDir.addScaledVector(aimRight, inp.right);
    wishDir.addScaledVector(worldUp, inp.up);
    if (wishDir.lengthSq() > 1) wishDir.normalize();

    this.playerVel.addScaledVector(wishDir, accel * dt);
    const drag = this.boostActiveTimer > 0 ? 1.8 : 3.2;
    this.playerVel.multiplyScalar(Math.max(0, 1 - drag * dt));

    const maxSpeed = this.boostActiveTimer > 0 ? 70 : 34;
    if (this.playerVel.length() > maxSpeed) {
      this.playerVel.setLength(maxSpeed);
    }

    this.playerPos.addScaledVector(this.playerVel, dt);

    // Soft spherical orbital boundary
    const distFromOrigin = this.playerPos.length();
    if (distFromOrigin > ARENA_RADIUS) {
      this.playerPos.setLength(ARENA_RADIUS);
      const inward = this.playerPos.clone().normalize().negate();
      this.playerVel.addScaledVector(inward, 18 * dt);
    }

    // Obstacle push-out (asteroids & derelict hulks)
    for (const obs of this.world.obstacles) {
      const delta = this.playerPos.clone().sub(obs.center);
      const minDist = obs.radius + PLAYER_RADIUS;
      const dSq = delta.lengthSq();
      if (dSq < minDist * minDist && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        delta.divideScalar(d);
        this.playerPos.copy(obs.center).addScaledVector(delta, minDist);
        const vn = this.playerVel.dot(delta);
        if (vn < 0) {
          this.playerVel.addScaledVector(delta, -vn * 1.25);
        }
      }
    }

    // 4. Smoothly rotate mecha toward 3D aim direction + dynamic flight banking
    this.playerQuat.slerp(aimQuat, Math.min(1, dt * 11.5));
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.quaternion.copy(this.playerQuat);

    const targetBank = -inp.right * 0.28;
    const targetPitchTilt = -inp.forward * 0.16;
    this.playerVisual.rotation.z += (targetBank - this.playerVisual.rotation.z) * Math.min(1, dt * 8);
    this.playerVisual.rotation.x += (targetPitchTilt - this.playerVisual.rotation.x) * Math.min(1, dt * 8);
    this.recoilOffset *= Math.max(0, 1 - dt * 16);
    this.playerVisual.position.z = this.recoilOffset;

    // Thruster nozzle flare & boost particles
    const speedRatio = Math.min(1, this.playerVel.length() / 36);
    const thrusterScale = this.boostActiveTimer > 0 ? 2.4 : 0.85 + speedRatio * 0.9;
    for (const t of this.playerThrusters) {
      t.scale.set(1, thrusterScale, 1);
    }
    if (this.boostActiveTimer > 0) {
      const backWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(this.playerQuat);
      const exhaustPos = this.playerPos.clone().addScaledVector(backWorld, 1.4);
      this.vfx.spawnBoostTrail(exhaustPos, backWorld);
    }

    // 5. Update Third-Person Camera before firing so reticle ray is exact
    this.updateCamera(dt);

    // 6. Particle Spray Blaster Firing
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (inp.firing && this.fireCooldown <= 0) {
      this.firePlayerBlaster();
      this.fireCooldown = 0.135;
    }

    // 7. Update Enemies, VFX, Collisions, Waves
    this.updateEnemies(dt);
    this.vfx.update(dt, this.camera.position);
    this.checkCollisions();
    this.world.update(dt, this.playerPos);

    // Wave progression
    if (this.enemies.length === 0) {
      this.waveClearDelay += dt;
      if (this.waveClearDelay >= 1.6) {
        this.waveClearDelay = 0;
        this.wave += 1;
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 18);
        this.spawnWave(this.wave);
      }
    }

    // Timers & HUD feedback
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
      this.elReticle.classList.toggle('hit', this.hitmarkerTimer > 0);
    }
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
      this.elDamageVignette.style.opacity = String(this.damageFlash);
    }
    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 3.5);
    }
    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) {
        this.elAlertBanner.classList.remove('visible');
      }
    }

    this.elAimHint.style.opacity = inp.pointerLocked ? '0' : '0.9';
    this.syncHudDom();
    this.renderHudOverlay();
  }

  private firePlayerBlaster(): void {
    // Compute exact 3D aim point along center camera ray
    const camDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const aimPoint = this.camera.position.clone().addScaledVector(camDir, 150);

    // Soft aim-assist lock onto any enemy directly under center reticle cone
    let bestDot = 0.992;
    for (const e of this.enemies) {
      const toE = e.pos.clone().sub(this.camera.position);
      const dist = toE.length();
      if (dist < 4 || dist > 180) continue;
      const dot = toE.divideScalar(dist).dot(camDir);
      if (dot > bestDot) {
        bestDot = dot;
        aimPoint.copy(e.pos);
      }
    }

    // Muzzle position in world space (right hand blaster)
    const muzzleLocal = new THREE.Vector3(0.85, 0.25, -1.65);
    const muzzleWorld = muzzleLocal.applyQuaternion(this.playerQuat).add(this.playerPos);
    const shootDir = aimPoint.sub(muzzleWorld).normalize();

    // Subtle Particle Spray Blaster spread
    shootDir.x += (Math.random() - 0.5) * 0.016;
    shootDir.y += (Math.random() - 0.5) * 0.016;
    shootDir.z += (Math.random() - 0.5) * 0.016;
    shootDir.normalize();

    this.vfx.spawnProjectile({
      origin: muzzleWorld,
      direction: shootDir,
      speed: 145,
      fromPlayer: true,
      damage: 16,
      kind: 'player',
    });

    this.recoilOffset = 0.22;
    this.audio.play('blaster', 0.42, 0.08);
  }

  private updateEnemies(dt: number): void {
    for (const e of this.enemies) {
      const toPlayer = this.playerPos.clone().sub(e.pos);
      const dist = Math.max(0.01, toPlayer.length());
      const dirToPlayer = toPlayer.clone().divideScalar(dist);

      if (e.kind === 'commander') {
        this.updateCommanderAi(e, dt, dist, dirToPlayer);
      } else {
        this.updateScoutAi(e, dt, dist, dirToPlayer);
      }

      // Soft obstacle avoidance for enemies
      for (const obs of this.world.obstacles) {
        const diff = e.pos.clone().sub(obs.center);
        const minD = obs.radius + e.radius + 1.5;
        const dSq = diff.lengthSq();
        if (dSq < minD * minD && dSq > 0.001) {
          diff.normalize();
          e.pos.copy(obs.center).addScaledVector(diff, minD);
          e.vel.addScaledVector(diff, 14 * dt);
        }
      }

      e.pos.addScaledVector(e.vel, dt);
      if (e.pos.length() > ARENA_RADIUS + 8) {
        e.pos.setLength(ARENA_RADIUS + 8);
      }
      e.mesh.position.copy(e.pos);

      // Face player smoothly (or dash direction while charging)
      const lookDir = e.dashState === 'dash' ? e.dashDir : dirToPlayer;
      this.tmpMat4.lookAt(e.pos, e.pos.clone().add(lookDir), new THREE.Vector3(0, 1, 0));
      const targetQ = new THREE.Quaternion().setFromRotationMatrix(this.tmpMat4);
      e.mesh.quaternion.slerp(targetQ, Math.min(1, dt * 6.5));

      // Hit flash visual feedback
      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
        const s = 1 + e.hitFlash * 0.08;
        e.mesh.scale.setScalar(s);
      } else {
        e.mesh.scale.setScalar(1);
      }
    }
  }

  private updateScoutAi(e: EnemyUnit, dt: number, dist: number, dirToPlayer: THREE.Vector3): void {
    e.orbitAngle += dt * 0.72 * e.orbitDir;
    const idealDist = 34;
    const targetOffset = new THREE.Vector3(
      Math.cos(e.orbitAngle) * idealDist,
      e.verticalOffset + Math.sin(this.elapsed * 1.4 + e.id) * 6,
      Math.sin(e.orbitAngle) * idealDist
    );
    const desiredPos = this.playerPos.clone().add(targetOffset);
    const desiredVel = desiredPos.sub(e.pos).clampLength(0, 21);
    e.vel.lerp(desiredVel, Math.min(1, dt * 2.6));

    // Fire repeater bursts when within combat range
    e.fireCooldown -= dt;
    if (e.fireCooldown <= 0 && dist < 105) {
      const leadPos = this.playerPos.clone().addScaledVector(this.playerVel, Math.min(0.45, dist / 95));
      const aimDir = leadPos.sub(e.pos).normalize();
      aimDir.x += (Math.random() - 0.5) * 0.07;
      aimDir.y += (Math.random() - 0.5) * 0.07;
      aimDir.z += (Math.random() - 0.5) * 0.07;
      aimDir.normalize();

      this.vfx.spawnProjectile({
        origin: e.pos.clone().addScaledVector(dirToPlayer, 2.2),
        direction: aimDir,
        speed: 68,
        fromPlayer: false,
        damage: 9,
        kind: 'scout',
      });
      this.audio.play('enemy_fire', 0.28, 0.1);
      e.fireCooldown = 1.15 + Math.random() * 0.85;
    }
  }

  private updateCommanderAi(e: EnemyUnit, dt: number, dist: number, dirToPlayer: THREE.Vector3): void {
    e.dashTimer -= dt;

    if (e.dashState === 'orbit') {
      e.orbitAngle += dt * 0.55 * e.orbitDir;
      const idealDist = 42;
      const desiredPos = this.playerPos.clone().add(
        new THREE.Vector3(
          Math.cos(e.orbitAngle) * idealDist,
          Math.sin(this.elapsed * 1.1 + e.id) * 10,
          Math.sin(e.orbitAngle) * idealDist
        )
      );
      const desiredVel = desiredPos.sub(e.pos).clampLength(0, 22);
      e.vel.lerp(desiredVel, Math.min(1, dt * 2.4));

      // Heavy 3-bolt plasma spread volley
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && dist < 120) {
        const right = new THREE.Vector3().crossVectors(dirToPlayer, new THREE.Vector3(0, 1, 0)).normalize();
        for (const spread of [-0.08, 0, 0.08]) {
          const shotDir = dirToPlayer.clone().addScaledVector(right, spread).normalize();
          this.vfx.spawnProjectile({
            origin: e.pos.clone().addScaledVector(dirToPlayer, 3.0),
            direction: shotDir,
            speed: 78,
            fromPlayer: false,
            damage: 13,
            kind: 'commander',
          });
        }
        this.audio.play('enemy_fire', 0.42, 0.06);
        e.fireCooldown = 1.65;
      }

      // Trigger telegraphed charge dash!
      if (e.dashTimer <= 0 && dist < 95) {
        e.dashState = 'telegraph';
        e.dashTimer = 0.85;
        e.dashDir.copy(dirToPlayer);
        this.audio.play('commander_alert', 0.35, 0.15);
      }
    } else if (e.dashState === 'telegraph') {
      // Brake and glow bright magenta before surging forward
      e.vel.multiplyScalar(Math.max(0, 1 - dt * 5));
      e.dashDir.copy(dirToPlayer);
      for (const m of e.chargeMaterials) {
        m.emissiveIntensity = 9.0;
      }
      if (e.dashTimer <= 0) {
        e.dashState = 'dash';
        e.dashTimer = 0.68;
        e.vel.copy(e.dashDir).multiplyScalar(76);
        this.audio.play('boost', 0.55, 0.05);
      }
    } else if (e.dashState === 'dash') {
      this.vfx.spawnHitSparks(e.pos.clone().addScaledVector(e.dashDir, -2.2), 2);
      // Ramming check
      if (dist < e.radius + PLAYER_RADIUS + 1.2) {
        this.damagePlayer(20, e.dashDir);
        e.dashState = 'recover';
        e.dashTimer = 0.9;
        e.vel.multiplyScalar(0.25);
      } else if (e.dashTimer <= 0) {
        e.dashState = 'recover';
        e.dashTimer = 0.85;
      }
    } else {
      // Recover
      e.vel.multiplyScalar(Math.max(0, 1 - dt * 3.5));
      for (const m of e.chargeMaterials) {
        m.emissiveIntensity = 4.2;
      }
      if (e.dashTimer <= 0) {
        e.dashState = 'orbit';
        e.dashTimer = 3.8 + Math.random() * 1.8;
      }
    }
  }

  private checkCollisions(): void {
    // 1. Projectiles vs Obstacles, Enemies, Player
    for (let i = this.vfx.projectiles.length - 1; i >= 0; i--) {
      const p = this.vfx.projectiles[i];
      let hit = false;

      // Obstacles (asteroids & derelict hulks provide cover)
      for (const obs of this.world.obstacles) {
        const r = obs.radius + p.radius;
        if (p.pos.distanceToSquared(obs.center) < r * r) {
          this.vfx.spawnHitSparks(p.pos, 6);
          hit = true;
          break;
        }
      }
      if (hit) {
        this.vfx.removeProjectile(i);
        continue;
      }

      if (p.fromPlayer) {
        for (let j = this.enemies.length - 1; j >= 0; j--) {
          const e = this.enemies[j];
          const hitR = e.radius + p.radius + 0.45;
          if (p.pos.distanceToSquared(e.pos) < hitR * hitR) {
            e.hp -= p.damage;
            e.hitFlash = 1.0;
            this.hitmarkerTimer = 0.14;
            this.vfx.spawnHitSparks(p.pos, 15);
            this.audio.play('hit_spark', 0.45, 0.12);
            hit = true;

            if (e.hp <= 0) {
              this.destroyEnemy(j);
            }
            break;
          }
        }
      } else {
        const hitR = PLAYER_RADIUS + p.radius + 0.3;
        if (p.pos.distanceToSquared(this.playerPos) < hitR * hitR) {
          this.damagePlayer(p.damage, p.vel.clone().normalize());
          hit = true;
        }
      }

      if (hit) {
        this.vfx.removeProjectile(i);
      }
    }

    // 2. Repair pickups vs Player
    for (let i = this.vfx.pickups.length - 1; i >= 0; i--) {
      const pk = this.vfx.pickups[i];
      if (pk.pos.distanceToSquared(this.playerPos) < 4.5 * 4.5) {
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 32);
        this.vfx.removePickup(i);
        this.audio.play('pickup', 0.65, 0.04);
      }
    }
  }

  private destroyEnemy(index: number): void {
    const e = this.enemies[index];
    const isCommander = e.kind === 'commander';

    this.vfx.spawnExplosion(e.pos, isCommander);
    this.audio.play('explosion', isCommander ? 0.85 : 0.62, 0.08);
    this.scene.remove(e.mesh);
    this.enemies.splice(index, 1);

    const pts = isCommander ? 500 : 150;
    this.score += pts;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      saveHighScore(this.highScore);
    }

    if (isCommander) {
      this.commandersDefeated += 1;
      this.vfx.spawnRepairPickup(e.pos);
    }

    // Check 1000-point milestone for Elite Heavy Charger Commander!
    if (this.score >= this.nextCommanderScore) {
      this.nextCommanderScore += 1000;
      const alreadyHasCommander = this.enemies.some((u) => u.kind === 'commander');
      if (!alreadyHasCommander) {
        this.spawnEnemy('commander');
      }
    }
  }

  private damagePlayer(amount: number, knockDir: THREE.Vector3): void {
    if (this.invulnTimer > 0 || this.screen !== 'playing') return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.invulnTimer = 0.22;
    this.damageFlash = 0.85;
    this.cameraShake = 0.55;
    this.playerVel.addScaledVector(knockDir, 10);
    this.vfx.spawnHitSparks(this.playerPos, 16);
    this.audio.play('player_hit', 0.65, 0.08);

    if (this.playerHp <= 0) {
      this.endGame();
    }
  }

  private updateCamera(dt: number): void {
    this.tmpEuler.set(this.aimPitch, this.aimYaw, 0, 'YXZ');
    const aimQuat = this.tmpQuat.setFromEuler(this.tmpEuler);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(aimQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(aimQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(aimQuat);

    const desiredCamPos = this.playerPos
      .clone()
      .addScaledVector(forward, -10.8)
      .addScaledVector(up, 3.1)
      .addScaledVector(right, 1.55);

    const desiredLook = this.playerPos
      .clone()
      .addScaledVector(forward, 65)
      .addScaledVector(up, 1.4);

    const lerpFactor = Math.min(1, dt * 12);
    this.camCurrentPos.lerp(desiredCamPos, lerpFactor);
    this.camLookTarget.lerp(desiredLook, Math.min(1, dt * 18));

    this.camera.position.copy(this.camCurrentPos);
    if (this.cameraShake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake * 0.9;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.9;
    }
    this.camera.lookAt(this.camLookTarget);
  }

  private updateTitleCamera(dt: number): void {
    this.titleOrbitAngle += dt * 0.22;
    // Heroic 3/4 showcase of the Orbital Sentinel on the left with Earth & hulks framing the right
    const radius = 8.4;
    const camX = Math.sin(this.titleOrbitAngle) * radius + 2.4;
    const camY = 1.6 + Math.sin(this.titleOrbitAngle * 0.7) * 0.55;
    const camZ = Math.cos(this.titleOrbitAngle) * radius;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(1.6, 0.2, -1.8);

    // Subtle zero-G hover bob on the mecha
    this.playerRoot.position.set(-1.3, Math.sin(this.elapsed * 1.6) * 0.3, 0);
    this.playerRoot.rotation.set(0.05, 0.45 + Math.sin(this.elapsed * 0.45) * 0.22, 0);
  }

  private syncHudDom(): void {
    const hpPct = Math.max(0, Math.round((this.playerHp / PLAYER_MAX_HP) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.classList.toggle('low', hpPct <= 30);
    this.elHpText.textContent = `${hpPct}%`;

    const boostPct = Math.max(0, Math.round(this.playerBoost));
    this.elBoostFill.style.width = `${boostPct}%`;
    this.elBoostText.textContent = `${boostPct}%`;

    const speed = Math.round(this.playerVel.length() * 6);
    this.elSpeedReadout.textContent = `${String(speed).padStart(3, '0')} m/s`;

    this.elWavePill.textContent = `WAVE ${this.wave} • HOSTILES ${this.enemies.length}`;
    this.elScoreVal.textContent = String(this.score);
    this.elBestVal.textContent = `BEST ${this.highScore}`;
  }

  private renderHudOverlay(): void {
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    const ctx = this.hudCtx;
    ctx.clearRect(0, 0, w, h);

    if (this.screen !== 'playing') return;

    const proj = new THREE.Vector3();
    const cx = w * 0.5;
    const cy = h * 0.5;

    // Draw target brackets & off-screen directional chevrons for enemies
    for (const e of this.enemies) {
      proj.copy(e.pos).project(this.camera);
      const inFront = proj.z < 1.0;
      let sx = (proj.x * 0.5 + 0.5) * w;
      let sy = (-proj.y * 0.5 + 0.5) * h;

      const isCmd = e.kind === 'commander';
      const color = isCmd ? '#ff3878' : '#ffaa18';
      const dist = Math.round(e.pos.distanceTo(this.playerPos));

      const margin = 42;
      const onScreen = inFront && sx >= margin && sx <= w - margin && sy >= margin && sy <= h - margin;

      if (onScreen) {
        const box = isCmd ? 24 : 17;
        const corner = 7;
        ctx.strokeStyle = color;
        ctx.lineWidth = isCmd ? 2.2 : 1.6;

        // 4 corner target brackets
        ctx.beginPath();
        // TL
        ctx.moveTo(sx - box, sy - box + corner);
        ctx.lineTo(sx - box, sy - box);
        ctx.lineTo(sx - box + corner, sy - box);
        // TR
        ctx.moveTo(sx + box - corner, sy - box);
        ctx.lineTo(sx + box, sy - box);
        ctx.lineTo(sx + box, sy - box + corner);
        // BL
        ctx.moveTo(sx - box, sy + box - corner);
        ctx.lineTo(sx - box, sy + box);
        ctx.lineTo(sx - box + corner, sy + box);
        // BR
        ctx.moveTo(sx + box - corner, sy + box);
        ctx.lineTo(sx + box, sy + box);
        ctx.lineTo(sx + box, sy + box - corner);
        ctx.stroke();

        // Enemy HP bar above bracket
        const barW = isCmd ? 48 : 34;
        const barH = 4;
        const hpRatio = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
        ctx.fillRect(sx - barW / 2, sy - box - 10, barW, barH);
        ctx.fillStyle = color;
        ctx.fillRect(sx - barW / 2, sy - box - 10, barW * hpRatio, barH);

        // Label & distance
        ctx.font = '700 11px ChakraPetch, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.fillText(isCmd ? `CMDR ${dist}m` : `${dist}m`, sx, sy + box + 13);
      } else {
        // Off-screen edge directional arrow
        let dx = sx - cx;
        let dy = sy - cy;
        if (!inFront) {
          dx = -dx;
          dy = -dy;
        }
        const angle = Math.atan2(dy, dx);
        const rx = w * 0.43;
        const ry = h * 0.40;
        const ax = cx + Math.cos(angle) * rx;
        const ay = cy + Math.sin(angle) * ry;

        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(angle);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-6, -6);
        ctx.lineTo(-3, 0);
        ctx.lineTo(-6, 6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Draw green diamond indicator for repair pickups
    for (const pk of this.vfx.pickups) {
      proj.copy(pk.pos).project(this.camera);
      if (proj.z >= 1.0) continue;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      ctx.strokeStyle = '#35ff9a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sx, sy - 10);
      ctx.lineTo(sx + 10, sy);
      ctx.lineTo(sx, sy + 10);
      ctx.lineTo(sx - 10, sy);
      ctx.closePath();
      ctx.stroke();
    }
  }
}
