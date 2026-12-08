// src/main.ts
import * as THREE4 from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// src/game.ts
import * as THREE3 from "three";

// src/audio.ts
var SFX_URLS = {
  blaster: "assets/audio/sfx_blaster.wav",
  enemy_fire: "assets/audio/sfx_enemy_fire.wav",
  hit_spark: "assets/audio/sfx_hit_spark.wav",
  boost: "assets/audio/sfx_boost.wav",
  explosion: "assets/audio/sfx_explosion.wav",
  commander_alert: "assets/audio/sfx_commander_alert.wav",
  player_hit: "assets/audio/sfx_player_hit.wav",
  pickup: "assets/audio/sfx_pickup.wav",
  ui_click: "assets/audio/sfx_ui_click.wav"
};
var AudioSystem = class {
  ctx = null;
  buffers = /* @__PURE__ */ new Map();
  bgmEl = null;
  muted = false;
  unlocked = false;
  loadingPromise = null;
  lastPlayTime = /* @__PURE__ */ new Map();
  isMuted() {
    return this.muted;
  }
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        this.ctx = new Ctx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {
      });
    }
    if (!this.loadingPromise && this.ctx) {
      this.loadingPromise = this.preloadSfx(this.ctx);
    }
    if (!this.bgmEl) {
      this.bgmEl = new Audio("assets/audio/bgm_orbital.mp3");
      this.bgmEl.loop = true;
      this.bgmEl.volume = 0.34;
    }
    this.unlocked = true;
    if (!this.muted && this.bgmEl.paused) {
      this.bgmEl.play().catch(() => {
      });
    }
  }
  async preloadSfx(ctx) {
    const entries = Object.entries(SFX_URLS);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
        }
      })
    );
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.bgmEl) {
      if (this.muted) {
        this.bgmEl.pause();
      } else if (this.unlocked) {
        this.bgmEl.play().catch(() => {
        });
      }
    }
    return this.muted;
  }
  play(key, volume = 0.55, pitchJitter = 0.06) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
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
};

// src/input.ts
var InputController = class {
  keys = /* @__PURE__ */ new Set();
  mouseDownLeft = false;
  mouseDownRight = false;
  boostQueued = false;
  lookAccumX = 0;
  lookAccumY = 0;
  isDragging = false;
  lastMouseX = 0;
  lastMouseY = 0;
  pointerLocked = false;
  enabled = false;
  canvas;
  onMuteToggle;
  onPauseToggle;
  onFirstGesture;
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.onMuteToggle = callbacks.onMuteToggle;
    this.onPauseToggle = callbacks.onPauseToggle;
    this.onFirstGesture = callbacks.onFirstGesture;
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleBlur);
    document.addEventListener("pointerlockchange", this.handlePointerLockChange);
    this.canvas.addEventListener("mousedown", this.handleMouseDown);
    window.addEventListener("mouseup", this.handleMouseUp);
    window.addEventListener("mousemove", this.handleMouseMove);
    this.canvas.addEventListener("contextmenu", this.handleContextMenu);
  }
  setEnabled(enabled) {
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
  isPointerLocked() {
    return this.pointerLocked;
  }
  addTouchLookDelta(dx, dy) {
    if (!this.enabled) return;
    this.lookAccumX -= dx * 42e-4;
    this.lookAccumY -= dy * 36e-4;
  }
  requestLock() {
    if (!this.enabled) return;
    try {
      const p = this.canvas.requestPointerLock?.();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
        });
      }
    } catch {
    }
  }
  sample(dt) {
    if (!this.enabled) {
      return {
        forward: 0,
        right: 0,
        up: 0,
        lookX: 0,
        lookY: 0,
        firing: false,
        boostPressed: false,
        pointerLocked: false
      };
    }
    let forward = 0;
    if (this.keys.has("KeyW")) forward += 1;
    if (this.keys.has("KeyS")) forward -= 1;
    let right = 0;
    if (this.keys.has("KeyD")) right += 1;
    if (this.keys.has("KeyA")) right -= 1;
    let up = 0;
    if (this.keys.has("Space") || this.keys.has("KeyE")) up += 1;
    if (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.keys.has("KeyQ") || this.keys.has("KeyC")) {
      up -= 1;
    }
    const keyTurnSpeed = 2.1 * dt;
    let lookX = this.lookAccumX;
    let lookY = this.lookAccumY;
    this.lookAccumX = 0;
    this.lookAccumY = 0;
    if (this.keys.has("ArrowLeft")) lookX += keyTurnSpeed;
    if (this.keys.has("ArrowRight")) lookX -= keyTurnSpeed;
    if (this.keys.has("ArrowUp")) lookY += keyTurnSpeed * 0.8;
    if (this.keys.has("ArrowDown")) lookY -= keyTurnSpeed * 0.8;
    let firing = this.mouseDownLeft || this.keys.has("KeyJ");
    let boostPressed = this.boostQueued || this.mouseDownRight || this.keys.has("KeyF");
    this.boostQueued = false;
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
      lookY -= ry * 2 * dt;
      if (pad.buttons[0]?.pressed) up += 1;
      if (pad.buttons[1]?.pressed) up -= 1;
      if (pad.buttons[7]?.pressed || pad.buttons[5]?.pressed) firing = true;
      if (pad.buttons[6]?.pressed || pad.buttons[4]?.pressed) boostPressed = true;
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
      pointerLocked: this.pointerLocked
    };
  }
  handleKeyDown = (e) => {
    this.onFirstGesture();
    if (e.code === "KeyM") {
      this.onMuteToggle();
      return;
    }
    if (e.code === "KeyP" && this.enabled) {
      this.onPauseToggle();
      return;
    }
    if (this.enabled && (e.code === "Space" || e.code.startsWith("Arrow"))) {
      e.preventDefault();
    }
    if (e.code === "KeyF" && !this.keys.has("KeyF")) {
      this.boostQueued = true;
    }
    this.keys.add(e.code);
  };
  handleKeyUp = (e) => {
    this.keys.delete(e.code);
  };
  handleBlur = () => {
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.isDragging = false;
  };
  handlePointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.canvas;
  };
  handleMouseDown = (e) => {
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
  handleMouseUp = (e) => {
    if (e.button === 0) {
      this.mouseDownLeft = false;
      this.isDragging = false;
    } else if (e.button === 2) {
      this.mouseDownRight = false;
    }
  };
  handleMouseMove = (e) => {
    if (!this.enabled) return;
    if (this.pointerLocked) {
      const mx = Math.max(-80, Math.min(80, e.movementX));
      const my = Math.max(-80, Math.min(80, e.movementY));
      this.lookAccumX -= mx * 24e-4;
      this.lookAccumY -= my * 21e-4;
    } else if (this.isDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.lookAccumX -= dx * 36e-4;
      this.lookAccumY -= dy * 3e-3;
    }
  };
  handleContextMenu = (e) => {
    e.preventDefault();
  };
  dispose() {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleBlur);
    document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
    this.canvas.removeEventListener("mousedown", this.handleMouseDown);
    window.removeEventListener("mouseup", this.handleMouseUp);
    window.removeEventListener("mousemove", this.handleMouseMove);
    this.canvas.removeEventListener("contextmenu", this.handleContextMenu);
  }
};

// src/platform.ts
var memStore = /* @__PURE__ */ new Map();
function readLocalFallback(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      return JSON.parse(raw);
    }
  } catch {
  }
  return memStore.has(key) ? memStore.get(key) : fallback;
}
function writeLocalFallback(key, value) {
  memStore.set(key, value);
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
  }
}
async function loadHighScore() {
  const storage = window.pillowfort?.storage;
  if (storage) {
    try {
      const val = await Promise.race([
        storage.get("high_score", 0),
        new Promise((resolve) => setTimeout(() => resolve(0), 600))
      ]);
      return typeof val === "number" && Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  }
  const local = readLocalFallback("ovm_high_score", 0);
  return typeof local === "number" && Number.isFinite(local) ? local : 0;
}
function saveHighScore(score) {
  const clean = Math.max(0, Math.floor(score));
  const storage = window.pillowfort?.storage;
  if (storage) {
    storage.set("high_score", clean).catch(() => {
    });
  } else {
    writeLocalFallback("ovm_high_score", clean);
  }
}
function setTouchControlsPlaying(onLook) {
  window.pillowfort?.gamepad?.setControls({
    dpad: "wasd",
    a: { label: "Fire", key: "KeyJ" },
    b: { label: "Boost", key: "KeyF" },
    x: { label: "Up", key: "Space" },
    y: { label: "Down", key: "ShiftLeft" },
    look: onLook
  });
}
function clearTouchControls() {
  window.pillowfort?.gamepad?.setControls(null);
}

// src/vfx.ts
import * as THREE from "three";
var VfxSystem = class {
  projectiles = [];
  pickups = [];
  particles = [];
  rings = [];
  scene;
  boltGeo;
  playerBoltMat;
  scoutBoltMat;
  commanderBoltMat;
  sparkGeo;
  yellowSparkMat;
  orangeSparkMat;
  cyanTrailMat;
  debrisGeo;
  debrisMat;
  ringGeo;
  flashLight;
  flashTimer = 0;
  upVec = new THREE.Vector3(0, 1, 0);
  constructor(scene) {
    this.scene = scene;
    this.boltGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.5, 6);
    this.playerBoltMat = new THREE.MeshBasicMaterial({ color: 4127984 });
    this.scoutBoltMat = new THREE.MeshBasicMaterial({ color: 16755234 });
    this.commanderBoltMat = new THREE.MeshBasicMaterial({ color: 16726925 });
    this.sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.55);
    this.yellowSparkMat = new THREE.MeshBasicMaterial({ color: 16771149 });
    this.orangeSparkMat = new THREE.MeshBasicMaterial({ color: 16747546 });
    this.cyanTrailMat = new THREE.MeshBasicMaterial({ color: 5175039, transparent: true, opacity: 0.85 });
    this.debrisGeo = new THREE.TetrahedronGeometry(0.38, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({
      color: 5660008,
      emissive: 16734740,
      emissiveIntensity: 1.4,
      roughness: 0.6,
      flatShading: true
    });
    this.ringGeo = new THREE.RingGeometry(0.65, 1, 20);
    this.flashLight = new THREE.PointLight(16764757, 0, 48, 2);
    this.scene.add(this.flashLight);
  }
  spawnProjectile(opts) {
    const mat = opts.kind === "player" ? this.playerBoltMat : opts.kind === "commander" ? this.commanderBoltMat : this.scoutBoltMat;
    const mesh = new THREE.Mesh(this.boltGeo, mat);
    mesh.position.copy(opts.origin);
    const dir = opts.direction.clone().normalize();
    mesh.quaternion.setFromUnitVectors(this.upVec, dir);
    if (opts.kind === "commander") {
      mesh.scale.set(1.75, 1.4, 1.75);
    } else if (opts.kind === "player") {
      mesh.scale.set(1.15, 1.25, 1.15);
    }
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      pos: opts.origin.clone(),
      vel: dir.multiplyScalar(opts.speed),
      fromPlayer: opts.fromPlayer,
      damage: opts.damage,
      radius: opts.kind === "commander" ? 0.85 : 0.55,
      life: 2.3
    });
  }
  spawnHitSparks(pos, count = 14) {
    for (let i = 0; i < count; i++) {
      const mat = i % 3 === 0 ? this.orangeSparkMat : this.yellowSparkMat;
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1
      ).normalize().multiplyScalar(10 + Math.random() * 18);
      mesh.lookAt(pos.clone().add(vel));
      this.scene.add(mesh);
      const maxLife = 0.22 + Math.random() * 0.24;
      this.particles.push({
        mesh,
        vel,
        life: maxLife,
        maxLife,
        baseScale: 0.7 + Math.random() * 0.8,
        spin: false
      });
    }
  }
  spawnBoostTrail(pos, backDir) {
    const mesh = new THREE.Mesh(this.sparkGeo, this.cyanTrailMat);
    mesh.position.copy(pos);
    const vel = backDir.clone().multiplyScalar(8 + Math.random() * 6).add(
      new THREE.Vector3(
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3
      )
    );
    mesh.lookAt(pos.clone().add(vel));
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel,
      life: 0.24,
      maxLife: 0.24,
      baseScale: 1.35,
      spin: false
    });
  }
  spawnExplosion(pos, isBig = false) {
    const sparkCount = isBig ? 34 : 22;
    this.spawnHitSparks(pos, sparkCount);
    const chunkCount = isBig ? 14 : 8;
    for (let i = 0; i < chunkCount; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1
      ).normalize().multiplyScalar(6 + Math.random() * (isBig ? 22 : 15));
      this.scene.add(mesh);
      const maxLife = 0.65 + Math.random() * 0.55;
      this.particles.push({
        mesh,
        vel,
        life: maxLife,
        maxLife,
        baseScale: isBig ? 1.45 : 1,
        spin: true
      });
    }
    const ringMat = new THREE.MeshBasicMaterial({
      color: isBig ? 16731814 : 16770125,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.copy(pos);
    ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    this.scene.add(ring);
    this.rings.push({
      mesh: ring,
      life: 0.48,
      maxLife: 0.48,
      maxScale: isBig ? 14 : 8.5
    });
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = isBig ? 240 : 140;
    this.flashTimer = 0.24;
  }
  spawnRepairPickup(pos) {
    const group = new THREE.Group();
    group.position.copy(pos);
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshBasicMaterial({ color: 3538842 })
    );
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(1.05, 1.32, 16),
      new THREE.MeshBasicMaterial({ color: 9306058, side: THREE.DoubleSide })
    );
    group.add(core);
    group.add(halo);
    this.scene.add(group);
    this.pickups.push({ mesh: group, pos: pos.clone(), life: 18 });
  }
  removeProjectile(index) {
    const p = this.projectiles[index];
    this.scene.remove(p.mesh);
    this.projectiles.splice(index, 1);
  }
  removePickup(index) {
    const pk = this.pickups[index];
    this.scene.remove(pk.mesh);
    this.pickups.splice(index, 1);
  }
  update(dt, cameraPos) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.removeProjectile(i);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.vel.multiplyScalar(1 - dt * 1.6);
      const t = pt.life / pt.maxLife;
      pt.mesh.scale.setScalar(pt.baseScale * t);
      if (pt.spin) {
        pt.mesh.rotation.x += dt * 5.2;
        pt.mesh.rotation.y += dt * 4.1;
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.5 + progress * r.maxScale);
      r.mesh.lookAt(cameraPos);
      r.mesh.material.opacity = (1 - progress) * 0.85;
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.life -= dt;
      if (pk.life <= 0) {
        this.removePickup(i);
        continue;
      }
      pk.mesh.rotation.y += dt * 2.4;
      pk.mesh.rotation.x += dt * 1.1;
    }
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.flashLight.intensity *= Math.max(0, 1 - dt * 12);
    } else if (this.flashLight.intensity > 0) {
      this.flashLight.intensity = 0;
    }
  }
  clearAll() {
    while (this.projectiles.length > 0) this.removeProjectile(0);
    while (this.pickups.length > 0) this.removePickup(0);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles.length = 0;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.material.dispose();
    }
    this.rings.length = 0;
    this.flashLight.intensity = 0;
    this.flashTimer = 0;
  }
};

// src/world.ts
import * as THREE2 from "three";
var SpaceWorld = class {
  obstacles = [];
  rotatingProps = [];
  earthMesh = null;
  dustPoints = null;
  dustPositions = null;
  dustBoxHalf = 55;
  beaconMaterials = [];
  beaconTime = 0;
  build(scene, assets) {
    this.buildSkyAndStars(scene);
    this.buildEarth(scene, assets.earthTexture);
    this.buildDerelictHulks(scene, assets.derelictHulk);
    this.buildAsteroids(scene, assets.asteroidA, assets.asteroidB);
    this.buildSpaceDust(scene);
  }
  buildSkyAndStars(scene) {
    scene.background = new THREE2.Color(198162);
    const skyGeo = new THREE2.SphereGeometry(920, 24, 16);
    const skyMat = new THREE2.ShaderMaterial({
      side: THREE2.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE2.Color(198420) },
        uMid: { value: new THREE2.Color(463657) },
        uBot: { value: new THREE2.Color(794172) }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uBot;
        varying vec3 vDir;
        void main() {
          float h = vDir.y * 0.5 + 0.5;
          vec3 col = mix(uBot, uMid, smoothstep(0.0, 0.48, h));
          col = mix(col, uTop, smoothstep(0.48, 1.0, h));
          // Subtle galactic band
          float band = exp(-pow((vDir.y + vDir.x * 0.45) * 4.5, 2.0));
          col += vec3(0.035, 0.055, 0.11) * band;
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    const skyDome = new THREE2.Mesh(skyGeo, skyMat);
    scene.add(skyDome);
    const starCount = 2600;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const palette = [
      new THREE2.Color(16777215),
      new THREE2.Color(13427967),
      new THREE2.Color(16770744),
      new THREE2.Color(10406655)
    ];
    let seed = 1337;
    const rand = () => {
      seed = seed * 16807 % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < starCount; i++) {
      const u = rand();
      const v = rand();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 640 + rand() * 220;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi);
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const c = palette[Math.floor(rand() * palette.length)];
      const bright = 0.55 + rand() * 0.45;
      colors[i * 3] = c.r * bright;
      colors[i * 3 + 1] = c.g * bright;
      colors[i * 3 + 2] = c.b * bright;
    }
    const starGeo = new THREE2.BufferGeometry();
    starGeo.setAttribute("position", new THREE2.BufferAttribute(positions, 3));
    starGeo.setAttribute("color", new THREE2.BufferAttribute(colors, 3));
    const starMat = new THREE2.PointsMaterial({
      size: 2.2,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false
    });
    scene.add(new THREE2.Points(starGeo, starMat));
  }
  buildEarth(scene, earthTex) {
    earthTex.colorSpace = THREE2.SRGBColorSpace;
    earthTex.wrapS = THREE2.RepeatWrapping;
    earthTex.wrapT = THREE2.ClampToEdgeWrapping;
    const earthGroup = new THREE2.Group();
    earthGroup.position.set(-140, -125, -360);
    const earthGeo = new THREE2.SphereGeometry(185, 42, 32);
    const earthMat = new THREE2.MeshStandardMaterial({
      map: earthTex,
      roughness: 0.9,
      metalness: 0.04,
      emissive: new THREE2.Color(662584),
      emissiveIntensity: 0.14
    });
    const earth = new THREE2.Mesh(earthGeo, earthMat);
    earth.rotation.z = 0.36;
    earth.rotation.y = 0.8;
    earthGroup.add(earth);
    this.earthMesh = earth;
    const atmoGeo = new THREE2.SphereGeometry(196, 36, 28);
    const atmoMat = new THREE2.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE2.AdditiveBlending,
      side: THREE2.FrontSide,
      uniforms: {
        uColor: { value: new THREE2.Color(3909887) },
        uSunDir: { value: new THREE2.Vector3(0.7, 0.5, 0.5).normalize() }
      },
      vertexShader: `
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormalWorld = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform vec3 uSunDir;
        varying vec3 vNormalWorld;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(0.0, dot(vNormalWorld, vViewDir)), 3.2);
          float sunSide = smoothstep(-0.35, 0.65, dot(vNormalWorld, uSunDir));
          float alpha = fresnel * (0.28 + 0.72 * sunSide) * 0.9;
          gl_FragColor = vec4(uColor * (1.1 + sunSide * 0.4), alpha);
        }
      `
    });
    earthGroup.add(new THREE2.Mesh(atmoGeo, atmoMat));
    scene.add(earthGroup);
  }
  buildDerelictHulks(scene, template) {
    const placements = [
      { pos: [-56, 14, -72], rot: [0.18, 0.62, -0.25], scale: 1.35 },
      { pos: [68, -18, -64], rot: [-0.22, -0.85, 0.31], scale: 1.25 },
      { pos: [22, 42, -118], rot: [0.35, 1.15, 0.14], scale: 1.45 },
      { pos: [-78, -28, 48], rot: [-0.14, 2.35, -0.2], scale: 1.3 },
      { pos: [74, 26, 66], rot: [0.25, -2.1, 0.18], scale: 1.2 }
    ];
    for (const p of placements) {
      const hulk = template.clone(true);
      hulk.position.set(p.pos[0], p.pos[1], p.pos[2]);
      hulk.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
      hulk.scale.setScalar(p.scale);
      hulk.traverse((child) => {
        if (child.isMesh) {
          const mesh = child;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = mesh.material;
          if (mat && mat.name && mat.name.includes("HulkBeacon")) {
            const clonedMat = mat.clone();
            mesh.material = clonedMat;
            this.beaconMaterials.push(clonedMat);
          }
        }
      });
      scene.add(hulk);
      const forward = new THREE2.Vector3(0, 0, -1).applyEuler(hulk.rotation);
      const center = hulk.position.clone();
      this.obstacles.push({
        center: center.clone().addScaledVector(forward, 7 * p.scale),
        radius: 9.5 * p.scale,
        kind: "hulk"
      });
      this.obstacles.push({
        center: center.clone().addScaledVector(forward, -7 * p.scale),
        radius: 9.5 * p.scale,
        kind: "hulk"
      });
    }
  }
  buildAsteroids(scene, astA, astB) {
    let seed = 7077;
    const rand = () => {
      seed = seed * 48271 % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const count = 38;
    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (let attempt = 0; attempt < 20; attempt++) {
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        const dist = 30 + rand() * 115;
        x = dist * Math.sin(phi) * Math.cos(theta);
        y = dist * Math.cos(phi) * 0.68;
        z = dist * Math.sin(phi) * Math.sin(theta);
        if (Math.hypot(x, y) < 18 && z < 16 && z > -65) continue;
        let tooClose = false;
        for (const obs of this.obstacles) {
          if (obs.center.distanceToSquared(new THREE2.Vector3(x, y, z)) < (obs.radius + 10) ** 2) {
            tooClose = true;
            break;
          }
        }
        if (!tooClose) break;
      }
      const template = i % 2 === 0 ? astA : astB;
      const rock = template.clone(true);
      const scale = 0.75 + rand() * 2.15;
      rock.position.set(x, y, z);
      rock.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      rock.scale.setScalar(scale);
      rock.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      scene.add(rock);
      this.obstacles.push({
        center: rock.position.clone(),
        radius: 3.1 * scale,
        kind: "asteroid"
      });
      this.rotatingProps.push({
        mesh: rock,
        rotVel: new THREE2.Vector3(
          (rand() - 0.5) * 0.22,
          (rand() - 0.5) * 0.22,
          (rand() - 0.5) * 0.16
        )
      });
    }
  }
  buildSpaceDust(scene) {
    const count = 280;
    const positions = new Float32Array(count * 3);
    const half = this.dustBoxHalf;
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * half;
      positions[i * 3 + 1] = (Math.random() * 2 - 1) * half;
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * half;
    }
    const geo = new THREE2.BufferGeometry();
    geo.setAttribute("position", new THREE2.BufferAttribute(positions, 3));
    const mat = new THREE2.PointsMaterial({
      color: 10279167,
      size: 0.32,
      transparent: true,
      opacity: 0.55,
      depthWrite: false
    });
    this.dustPositions = positions;
    this.dustPoints = new THREE2.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    scene.add(this.dustPoints);
  }
  update(dt, focusPos) {
    if (this.earthMesh) {
      this.earthMesh.rotation.y += dt * 8e-3;
    }
    for (const rp of this.rotatingProps) {
      rp.mesh.rotation.x += rp.rotVel.x * dt;
      rp.mesh.rotation.y += rp.rotVel.y * dt;
      rp.mesh.rotation.z += rp.rotVel.z * dt;
    }
    this.beaconTime += dt;
    const pulse = 1.2 + Math.sin(this.beaconTime * 4.2) * 1.1;
    for (const mat of this.beaconMaterials) {
      mat.emissiveIntensity = Math.max(0.2, pulse * 1.6);
    }
    if (this.dustPoints && this.dustPositions) {
      const half = this.dustBoxHalf;
      const span = half * 2;
      const arr = this.dustPositions;
      for (let i = 0; i < arr.length; i += 3) {
        let dx = arr[i] - focusPos.x;
        let dy = arr[i + 1] - focusPos.y;
        let dz = arr[i + 2] - focusPos.z;
        if (dx > half) arr[i] -= span;
        else if (dx < -half) arr[i] += span;
        if (dy > half) arr[i + 1] -= span;
        else if (dy < -half) arr[i + 1] += span;
        if (dz > half) arr[i + 2] -= span;
        else if (dz < -half) arr[i + 2] += span;
      }
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
};

// src/game.ts
var ARENA_RADIUS = 155;
var PLAYER_MAX_HP = 100;
var PLAYER_RADIUS = 2;
var OrbitalVanguardGame = class {
  scene;
  camera;
  hudCanvas;
  hudCtx;
  audio;
  input;
  world;
  vfx;
  models;
  // Player mecha
  playerRoot;
  playerVisual;
  playerThrusters = [];
  playerPos = new THREE3.Vector3(0, 0, 0);
  playerVel = new THREE3.Vector3(0, 0, 0);
  playerQuat = new THREE3.Quaternion();
  aimYaw = 0;
  aimPitch = -0.04;
  playerHp = PLAYER_MAX_HP;
  playerBoost = 100;
  boostActiveTimer = 0;
  boostCooldown = 0;
  fireCooldown = 0;
  invulnTimer = 0;
  recoilOffset = 0;
  hitmarkerTimer = 0;
  damageFlash = 0;
  cameraShake = 0;
  camCurrentPos = new THREE3.Vector3(1.5, 3.2, 11);
  camLookTarget = new THREE3.Vector3(0, 0, -30);
  // Enemies & Wave state
  enemies = [];
  nextEnemyId = 1;
  screen = "title";
  paused = false;
  score = 0;
  highScore = 0;
  wave = 1;
  waveClearDelay = 0;
  nextCommanderScore = 1e3;
  commandersDefeated = 0;
  alertTimer = 0;
  titleOrbitAngle = 0.35;
  elapsed = 0;
  // DOM HUD elements
  elHudTop = document.getElementById("hud-top");
  elReticle = document.getElementById("reticle");
  elAimHint = document.getElementById("aim-hint");
  elTitleScreen = document.getElementById("title-screen");
  elGameoverScreen = document.getElementById("gameover-screen");
  elHpFill = document.getElementById("hp-fill");
  elHpText = document.getElementById("hp-text");
  elBoostFill = document.getElementById("boost-fill");
  elBoostText = document.getElementById("boost-text");
  elSpeedReadout = document.getElementById("speed-readout");
  elWavePill = document.getElementById("wave-pill");
  elAlertBanner = document.getElementById("alert-banner");
  elScoreVal = document.getElementById("score-val");
  elBestVal = document.getElementById("best-val");
  elDamageVignette = document.getElementById("damage-vignette");
  elFinalScore = document.getElementById("final-score");
  elFinalBest = document.getElementById("final-best");
  elFinalWave = document.getElementById("final-wave");
  elMuteBtn = document.getElementById("mute-btn");
  // Scratch vectors to avoid per-frame allocations
  tmpVecA = new THREE3.Vector3();
  tmpVecB = new THREE3.Vector3();
  tmpVecC = new THREE3.Vector3();
  tmpQuat = new THREE3.Quaternion();
  tmpEuler = new THREE3.Euler(0, 0, 0, "YXZ");
  tmpMat4 = new THREE3.Matrix4();
  constructor(scene, camera, canvas, hudCanvas, models) {
    this.scene = scene;
    this.camera = camera;
    this.hudCanvas = hudCanvas;
    this.hudCtx = hudCanvas.getContext("2d");
    this.models = models;
    this.audio = new AudioSystem();
    this.world = new SpaceWorld();
    this.vfx = new VfxSystem(scene);
    this.input = new InputController(canvas, {
      onMuteToggle: () => this.toggleMute(),
      onPauseToggle: () => this.togglePause(),
      onFirstGesture: () => this.audio.unlock()
    });
    this.world.build(scene, {
      earthTexture: models.earthTexture,
      asteroidA: models.asteroidA,
      asteroidB: models.asteroidB,
      derelictHulk: models.derelictHulk
    });
    this.playerRoot = new THREE3.Group();
    this.playerVisual = new THREE3.Group();
    const sentinelClone = models.sentinel.clone(true);
    sentinelClone.position.y = -1.8;
    sentinelClone.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
      if (child.name.includes("ThrusterGlow")) {
        this.playerThrusters.push(child);
      }
    });
    this.playerVisual.add(sentinelClone);
    this.playerRoot.add(this.playerVisual);
    this.scene.add(this.playerRoot);
    document.getElementById("play-btn")?.addEventListener("click", () => {
      this.audio.unlock();
      this.audio.play("ui_click", 0.5);
      this.startGame();
    });
    document.getElementById("retry-btn")?.addEventListener("click", () => {
      this.audio.unlock();
      this.audio.play("ui_click", 0.5);
      this.startGame();
    });
    this.elMuteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.toggleMute();
    });
    loadHighScore().then((hs) => {
      this.highScore = Math.max(this.highScore, hs);
      this.elBestVal.textContent = `BEST ${this.highScore}`;
    });
    this.updateTitleCamera(0);
    this.syncHudDom();
  }
  getHandle() {
    const self = this;
    return {
      get state() {
        return self.getSnapshot();
      },
      sim(seconds) {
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
        if (self.screen === "playing") {
          self.spawnEnemy("commander");
        }
      }
    };
  }
  getSnapshot() {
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
        yaw: Math.round(this.aimYaw * 1e3) / 1e3,
        pitch: Math.round(this.aimPitch * 1e3) / 1e3
      }
    };
  }
  startGame() {
    this.clearEnemies();
    this.vfx.clearAll();
    this.screen = "playing";
    this.paused = false;
    this.score = 0;
    this.wave = 1;
    this.waveClearDelay = 0;
    this.nextCommanderScore = 1e3;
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
    this.invulnTimer = 1;
    this.damageFlash = 0;
    this.cameraShake = 0;
    this.camCurrentPos.set(1.5, 3.1, 10.6);
    this.camLookTarget.set(0, 0, -40);
    this.elTitleScreen.classList.add("hidden");
    this.elGameoverScreen.classList.add("hidden");
    this.elHudTop.classList.remove("hud-hidden");
    this.elReticle.classList.remove("hud-hidden");
    this.elAimHint.classList.remove("hud-hidden");
    this.elAlertBanner.classList.remove("visible");
    this.input.setEnabled(true);
    setTouchControlsPlaying((dx, dy) => this.input.addTouchLookDelta(dx, dy));
    this.spawnWave(1);
    this.updateCamera(1);
    this.syncHudDom();
  }
  endGame() {
    this.screen = "gameover";
    this.input.setEnabled(false);
    clearTouchControls();
    if (this.score > this.highScore) {
      this.highScore = this.score;
      saveHighScore(this.highScore);
    }
    this.elHudTop.classList.add("hud-hidden");
    this.elReticle.classList.add("hud-hidden");
    this.elAimHint.classList.add("hud-hidden");
    this.elAlertBanner.classList.remove("visible");
    this.elFinalScore.textContent = String(this.score);
    this.elFinalBest.textContent = String(this.highScore);
    this.elFinalWave.textContent = String(this.wave);
    this.elGameoverScreen.classList.remove("hidden");
    this.vfx.spawnExplosion(this.playerPos, true);
    this.audio.play("explosion", 0.85, 0.05);
  }
  toggleMute() {
    const muted = this.audio.toggleMute();
    this.elMuteBtn.textContent = muted ? "SFX OFF" : "SFX ON";
  }
  togglePause() {
    if (this.screen !== "playing") return;
    this.paused = !this.paused;
  }
  clearEnemies() {
    for (const e of this.enemies) {
      this.scene.remove(e.mesh);
    }
    this.enemies = [];
  }
  spawnWave(waveNum) {
    const scoutCount = Math.min(9, 3 + waveNum);
    for (let i = 0; i < scoutCount; i++) {
      this.spawnEnemy("scout", i, scoutCount);
    }
    if (waveNum >= 3 && waveNum % 2 === 1) {
      this.spawnEnemy("commander");
    }
  }
  spawnEnemy(kind, index = 0, total = 1) {
    const isCommander = kind === "commander";
    const template = isCommander ? this.models.commander : this.models.scout;
    const root = new THREE3.Group();
    const model = template.clone(true);
    model.position.y = isCommander ? -2.2 : -1.8;
    const chargeMaterials = [];
    model.traverse((child) => {
      if (child.isMesh) {
        const mesh = child;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const origMat = mesh.material;
        if (origMat) {
          const clonedMat = origMat.clone();
          mesh.material = clonedMat;
          if (isCommander && (clonedMat.name.includes("Visor") || clonedMat.name.includes("Thruster"))) {
            chargeMaterials.push(clonedMat);
          }
        }
      }
    });
    root.add(model);
    const baseAngle = this.wave === 1 && !isCommander ? -Math.PI / 2 + (index / Math.max(1, total - 1) - 0.5) * 1.45 : Math.random() * Math.PI * 2;
    const dist = isCommander ? 68 : 46 + Math.random() * 24;
    const height = (Math.random() - 0.5) * 26;
    const spawnPos = new THREE3.Vector3(
      this.playerPos.x + Math.cos(baseAngle) * dist,
      this.playerPos.y + height,
      this.playerPos.z + Math.sin(baseAngle) * dist
    );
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
      vel: new THREE3.Vector3(),
      hp,
      maxHp: hp,
      radius: isCommander ? 3 : 2.15,
      orbitAngle: Math.random() * Math.PI * 2,
      orbitDir: Math.random() > 0.5 ? 1 : -1,
      verticalOffset: (Math.random() - 0.5) * 14,
      fireCooldown: 0.9 + Math.random() * 1.1,
      hitFlash: 0,
      dashState: "orbit",
      dashTimer: 3.2 + Math.random() * 2,
      dashDir: new THREE3.Vector3(0, 0, -1),
      chargeMaterials
    });
    if (isCommander) {
      this.alertTimer = 4.2;
      this.elAlertBanner.classList.add("visible");
      this.audio.play("commander_alert", 0.72, 0.02);
    }
  }
  step(dt) {
    if (this.paused) return;
    this.elapsed += dt;
    if (this.screen === "title") {
      this.world.update(dt, this.playerPos);
      this.updateTitleCamera(dt);
      this.renderHudOverlay();
      return;
    }
    if (this.screen === "gameover") {
      this.world.update(dt, this.playerPos);
      this.vfx.update(dt, this.camera.position);
      this.updateTitleCamera(dt * 0.5);
      this.renderHudOverlay();
      return;
    }
    const inp = this.input.sample(dt);
    this.aimYaw += inp.lookX;
    this.aimPitch = Math.max(-1.12, Math.min(1.12, this.aimPitch + inp.lookY));
    this.tmpEuler.set(this.aimPitch, this.aimYaw, 0, "YXZ");
    const aimQuat = this.tmpQuat.setFromEuler(this.tmpEuler);
    const aimForward = this.tmpVecA.set(0, 0, -1).applyQuaternion(aimQuat).normalize();
    const aimRight = this.tmpVecB.set(1, 0, 0).applyQuaternion(aimQuat).normalize();
    const worldUp = this.tmpVecC.set(0, 1, 0);
    if (this.boostCooldown > 0) this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (this.boostActiveTimer > 0) this.boostActiveTimer = Math.max(0, this.boostActiveTimer - dt);
    if (inp.boostPressed && this.boostCooldown <= 0 && this.playerBoost >= 28) {
      this.playerBoost = Math.max(0, this.playerBoost - 30);
      this.boostActiveTimer = 0.34;
      this.boostCooldown = 0.45;
      this.invulnTimer = Math.max(this.invulnTimer, 0.28);
      const boostDir = new THREE3.Vector3();
      boostDir.addScaledVector(aimForward, inp.forward);
      boostDir.addScaledVector(aimRight, inp.right);
      boostDir.addScaledVector(worldUp, inp.up);
      if (boostDir.lengthSq() < 0.01) {
        boostDir.copy(aimForward);
      } else {
        boostDir.normalize();
      }
      this.playerVel.copy(boostDir.multiplyScalar(64));
      this.audio.play("boost", 0.65, 0.08);
    } else if (this.boostActiveTimer <= 0) {
      this.playerBoost = Math.min(100, this.playerBoost + dt * 22);
    }
    const accel = this.boostActiveTimer > 0 ? 48 : 88;
    const wishDir = new THREE3.Vector3();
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
    const distFromOrigin = this.playerPos.length();
    if (distFromOrigin > ARENA_RADIUS) {
      this.playerPos.setLength(ARENA_RADIUS);
      const inward = this.playerPos.clone().normalize().negate();
      this.playerVel.addScaledVector(inward, 18 * dt);
    }
    for (const obs of this.world.obstacles) {
      const delta = this.playerPos.clone().sub(obs.center);
      const minDist = obs.radius + PLAYER_RADIUS;
      const dSq = delta.lengthSq();
      if (dSq < minDist * minDist && dSq > 1e-4) {
        const d = Math.sqrt(dSq);
        delta.divideScalar(d);
        this.playerPos.copy(obs.center).addScaledVector(delta, minDist);
        const vn = this.playerVel.dot(delta);
        if (vn < 0) {
          this.playerVel.addScaledVector(delta, -vn * 1.25);
        }
      }
    }
    this.playerQuat.slerp(aimQuat, Math.min(1, dt * 11.5));
    this.playerRoot.position.copy(this.playerPos);
    this.playerRoot.quaternion.copy(this.playerQuat);
    const targetBank = -inp.right * 0.28;
    const targetPitchTilt = -inp.forward * 0.16;
    this.playerVisual.rotation.z += (targetBank - this.playerVisual.rotation.z) * Math.min(1, dt * 8);
    this.playerVisual.rotation.x += (targetPitchTilt - this.playerVisual.rotation.x) * Math.min(1, dt * 8);
    this.recoilOffset *= Math.max(0, 1 - dt * 16);
    this.playerVisual.position.z = this.recoilOffset;
    const speedRatio = Math.min(1, this.playerVel.length() / 36);
    const thrusterScale = this.boostActiveTimer > 0 ? 2.4 : 0.85 + speedRatio * 0.9;
    for (const t of this.playerThrusters) {
      t.scale.set(1, thrusterScale, 1);
    }
    if (this.boostActiveTimer > 0) {
      const backWorld = new THREE3.Vector3(0, 0, 1).applyQuaternion(this.playerQuat);
      const exhaustPos = this.playerPos.clone().addScaledVector(backWorld, 1.4);
      this.vfx.spawnBoostTrail(exhaustPos, backWorld);
    }
    this.updateCamera(dt);
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (inp.firing && this.fireCooldown <= 0) {
      this.firePlayerBlaster();
      this.fireCooldown = 0.135;
    }
    this.updateEnemies(dt);
    this.vfx.update(dt, this.camera.position);
    this.checkCollisions();
    this.world.update(dt, this.playerPos);
    if (this.enemies.length === 0) {
      this.waveClearDelay += dt;
      if (this.waveClearDelay >= 1.6) {
        this.waveClearDelay = 0;
        this.wave += 1;
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 18);
        this.spawnWave(this.wave);
      }
    }
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
      this.elReticle.classList.toggle("hit", this.hitmarkerTimer > 0);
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
        this.elAlertBanner.classList.remove("visible");
      }
    }
    this.elAimHint.style.opacity = inp.pointerLocked ? "0" : "0.9";
    this.syncHudDom();
    this.renderHudOverlay();
  }
  firePlayerBlaster() {
    const camDir = new THREE3.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const aimPoint = this.camera.position.clone().addScaledVector(camDir, 150);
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
    const muzzleLocal = new THREE3.Vector3(0.85, 0.25, -1.65);
    const muzzleWorld = muzzleLocal.applyQuaternion(this.playerQuat).add(this.playerPos);
    const shootDir = aimPoint.sub(muzzleWorld).normalize();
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
      kind: "player"
    });
    this.recoilOffset = 0.22;
    this.audio.play("blaster", 0.42, 0.08);
  }
  updateEnemies(dt) {
    for (const e of this.enemies) {
      const toPlayer = this.playerPos.clone().sub(e.pos);
      const dist = Math.max(0.01, toPlayer.length());
      const dirToPlayer = toPlayer.clone().divideScalar(dist);
      if (e.kind === "commander") {
        this.updateCommanderAi(e, dt, dist, dirToPlayer);
      } else {
        this.updateScoutAi(e, dt, dist, dirToPlayer);
      }
      for (const obs of this.world.obstacles) {
        const diff = e.pos.clone().sub(obs.center);
        const minD = obs.radius + e.radius + 1.5;
        const dSq = diff.lengthSq();
        if (dSq < minD * minD && dSq > 1e-3) {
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
      const lookDir = e.dashState === "dash" ? e.dashDir : dirToPlayer;
      this.tmpMat4.lookAt(e.pos, e.pos.clone().add(lookDir), new THREE3.Vector3(0, 1, 0));
      const targetQ = new THREE3.Quaternion().setFromRotationMatrix(this.tmpMat4);
      e.mesh.quaternion.slerp(targetQ, Math.min(1, dt * 6.5));
      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
        const s = 1 + e.hitFlash * 0.08;
        e.mesh.scale.setScalar(s);
      } else {
        e.mesh.scale.setScalar(1);
      }
    }
  }
  updateScoutAi(e, dt, dist, dirToPlayer) {
    e.orbitAngle += dt * 0.72 * e.orbitDir;
    const idealDist = 34;
    const targetOffset = new THREE3.Vector3(
      Math.cos(e.orbitAngle) * idealDist,
      e.verticalOffset + Math.sin(this.elapsed * 1.4 + e.id) * 6,
      Math.sin(e.orbitAngle) * idealDist
    );
    const desiredPos = this.playerPos.clone().add(targetOffset);
    const desiredVel = desiredPos.sub(e.pos).clampLength(0, 21);
    e.vel.lerp(desiredVel, Math.min(1, dt * 2.6));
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
        kind: "scout"
      });
      this.audio.play("enemy_fire", 0.28, 0.1);
      e.fireCooldown = 1.15 + Math.random() * 0.85;
    }
  }
  updateCommanderAi(e, dt, dist, dirToPlayer) {
    e.dashTimer -= dt;
    if (e.dashState === "orbit") {
      e.orbitAngle += dt * 0.55 * e.orbitDir;
      const idealDist = 42;
      const desiredPos = this.playerPos.clone().add(
        new THREE3.Vector3(
          Math.cos(e.orbitAngle) * idealDist,
          Math.sin(this.elapsed * 1.1 + e.id) * 10,
          Math.sin(e.orbitAngle) * idealDist
        )
      );
      const desiredVel = desiredPos.sub(e.pos).clampLength(0, 22);
      e.vel.lerp(desiredVel, Math.min(1, dt * 2.4));
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && dist < 120) {
        const right = new THREE3.Vector3().crossVectors(dirToPlayer, new THREE3.Vector3(0, 1, 0)).normalize();
        for (const spread of [-0.08, 0, 0.08]) {
          const shotDir = dirToPlayer.clone().addScaledVector(right, spread).normalize();
          this.vfx.spawnProjectile({
            origin: e.pos.clone().addScaledVector(dirToPlayer, 3),
            direction: shotDir,
            speed: 78,
            fromPlayer: false,
            damage: 13,
            kind: "commander"
          });
        }
        this.audio.play("enemy_fire", 0.42, 0.06);
        e.fireCooldown = 1.65;
      }
      if (e.dashTimer <= 0 && dist < 95) {
        e.dashState = "telegraph";
        e.dashTimer = 0.85;
        e.dashDir.copy(dirToPlayer);
        this.audio.play("commander_alert", 0.35, 0.15);
      }
    } else if (e.dashState === "telegraph") {
      e.vel.multiplyScalar(Math.max(0, 1 - dt * 5));
      e.dashDir.copy(dirToPlayer);
      for (const m of e.chargeMaterials) {
        m.emissiveIntensity = 9;
      }
      if (e.dashTimer <= 0) {
        e.dashState = "dash";
        e.dashTimer = 0.68;
        e.vel.copy(e.dashDir).multiplyScalar(76);
        this.audio.play("boost", 0.55, 0.05);
      }
    } else if (e.dashState === "dash") {
      this.vfx.spawnHitSparks(e.pos.clone().addScaledVector(e.dashDir, -2.2), 2);
      if (dist < e.radius + PLAYER_RADIUS + 1.2) {
        this.damagePlayer(20, e.dashDir);
        e.dashState = "recover";
        e.dashTimer = 0.9;
        e.vel.multiplyScalar(0.25);
      } else if (e.dashTimer <= 0) {
        e.dashState = "recover";
        e.dashTimer = 0.85;
      }
    } else {
      e.vel.multiplyScalar(Math.max(0, 1 - dt * 3.5));
      for (const m of e.chargeMaterials) {
        m.emissiveIntensity = 4.2;
      }
      if (e.dashTimer <= 0) {
        e.dashState = "orbit";
        e.dashTimer = 3.8 + Math.random() * 1.8;
      }
    }
  }
  checkCollisions() {
    for (let i = this.vfx.projectiles.length - 1; i >= 0; i--) {
      const p = this.vfx.projectiles[i];
      let hit = false;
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
            e.hitFlash = 1;
            this.hitmarkerTimer = 0.14;
            this.vfx.spawnHitSparks(p.pos, 15);
            this.audio.play("hit_spark", 0.45, 0.12);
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
    for (let i = this.vfx.pickups.length - 1; i >= 0; i--) {
      const pk = this.vfx.pickups[i];
      if (pk.pos.distanceToSquared(this.playerPos) < 4.5 * 4.5) {
        this.playerHp = Math.min(PLAYER_MAX_HP, this.playerHp + 32);
        this.vfx.removePickup(i);
        this.audio.play("pickup", 0.65, 0.04);
      }
    }
  }
  destroyEnemy(index) {
    const e = this.enemies[index];
    const isCommander = e.kind === "commander";
    this.vfx.spawnExplosion(e.pos, isCommander);
    this.audio.play("explosion", isCommander ? 0.85 : 0.62, 0.08);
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
    if (this.score >= this.nextCommanderScore) {
      this.nextCommanderScore += 1e3;
      const alreadyHasCommander = this.enemies.some((u) => u.kind === "commander");
      if (!alreadyHasCommander) {
        this.spawnEnemy("commander");
      }
    }
  }
  damagePlayer(amount, knockDir) {
    if (this.invulnTimer > 0 || this.screen !== "playing") return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.invulnTimer = 0.22;
    this.damageFlash = 0.85;
    this.cameraShake = 0.55;
    this.playerVel.addScaledVector(knockDir, 10);
    this.vfx.spawnHitSparks(this.playerPos, 16);
    this.audio.play("player_hit", 0.65, 0.08);
    if (this.playerHp <= 0) {
      this.endGame();
    }
  }
  updateCamera(dt) {
    this.tmpEuler.set(this.aimPitch, this.aimYaw, 0, "YXZ");
    const aimQuat = this.tmpQuat.setFromEuler(this.tmpEuler);
    const forward = new THREE3.Vector3(0, 0, -1).applyQuaternion(aimQuat);
    const right = new THREE3.Vector3(1, 0, 0).applyQuaternion(aimQuat);
    const up = new THREE3.Vector3(0, 1, 0).applyQuaternion(aimQuat);
    const desiredCamPos = this.playerPos.clone().addScaledVector(forward, -10.8).addScaledVector(up, 3.1).addScaledVector(right, 1.55);
    const desiredLook = this.playerPos.clone().addScaledVector(forward, 65).addScaledVector(up, 1.4);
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
  updateTitleCamera(dt) {
    this.titleOrbitAngle += dt * 0.22;
    const radius = 8.4;
    const camX = Math.sin(this.titleOrbitAngle) * radius + 2.4;
    const camY = 1.6 + Math.sin(this.titleOrbitAngle * 0.7) * 0.55;
    const camZ = Math.cos(this.titleOrbitAngle) * radius;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(1.6, 0.2, -1.8);
    this.playerRoot.position.set(-1.3, Math.sin(this.elapsed * 1.6) * 0.3, 0);
    this.playerRoot.rotation.set(0.05, 0.45 + Math.sin(this.elapsed * 0.45) * 0.22, 0);
  }
  syncHudDom() {
    const hpPct = Math.max(0, Math.round(this.playerHp / PLAYER_MAX_HP * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.classList.toggle("low", hpPct <= 30);
    this.elHpText.textContent = `${hpPct}%`;
    const boostPct = Math.max(0, Math.round(this.playerBoost));
    this.elBoostFill.style.width = `${boostPct}%`;
    this.elBoostText.textContent = `${boostPct}%`;
    const speed = Math.round(this.playerVel.length() * 6);
    this.elSpeedReadout.textContent = `${String(speed).padStart(3, "0")} m/s`;
    this.elWavePill.textContent = `WAVE ${this.wave} \u2022 HOSTILES ${this.enemies.length}`;
    this.elScoreVal.textContent = String(this.score);
    this.elBestVal.textContent = `BEST ${this.highScore}`;
  }
  renderHudOverlay() {
    const w = this.hudCanvas.width;
    const h = this.hudCanvas.height;
    const ctx = this.hudCtx;
    ctx.clearRect(0, 0, w, h);
    if (this.screen !== "playing") return;
    const proj = new THREE3.Vector3();
    const cx = w * 0.5;
    const cy = h * 0.5;
    for (const e of this.enemies) {
      proj.copy(e.pos).project(this.camera);
      const inFront = proj.z < 1;
      let sx = (proj.x * 0.5 + 0.5) * w;
      let sy = (-proj.y * 0.5 + 0.5) * h;
      const isCmd = e.kind === "commander";
      const color = isCmd ? "#ff3878" : "#ffaa18";
      const dist = Math.round(e.pos.distanceTo(this.playerPos));
      const margin = 42;
      const onScreen = inFront && sx >= margin && sx <= w - margin && sy >= margin && sy <= h - margin;
      if (onScreen) {
        const box = isCmd ? 24 : 17;
        const corner = 7;
        ctx.strokeStyle = color;
        ctx.lineWidth = isCmd ? 2.2 : 1.6;
        ctx.beginPath();
        ctx.moveTo(sx - box, sy - box + corner);
        ctx.lineTo(sx - box, sy - box);
        ctx.lineTo(sx - box + corner, sy - box);
        ctx.moveTo(sx + box - corner, sy - box);
        ctx.lineTo(sx + box, sy - box);
        ctx.lineTo(sx + box, sy - box + corner);
        ctx.moveTo(sx - box, sy + box - corner);
        ctx.lineTo(sx - box, sy + box);
        ctx.lineTo(sx - box + corner, sy + box);
        ctx.moveTo(sx + box - corner, sy + box);
        ctx.lineTo(sx + box, sy + box);
        ctx.lineTo(sx + box, sy + box - corner);
        ctx.stroke();
        const barW = isCmd ? 48 : 34;
        const barH = 4;
        const hpRatio = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
        ctx.fillRect(sx - barW / 2, sy - box - 10, barW, barH);
        ctx.fillStyle = color;
        ctx.fillRect(sx - barW / 2, sy - box - 10, barW * hpRatio, barH);
        ctx.font = "700 11px ChakraPetch, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = color;
        ctx.fillText(isCmd ? `CMDR ${dist}m` : `${dist}m`, sx, sy + box + 13);
      } else {
        let dx = sx - cx;
        let dy = sy - cy;
        if (!inFront) {
          dx = -dx;
          dy = -dy;
        }
        const angle = Math.atan2(dy, dx);
        const rx = w * 0.43;
        const ry = h * 0.4;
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
    for (const pk of this.vfx.pickups) {
      proj.copy(pk.pos).project(this.camera);
      if (proj.z >= 1) continue;
      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;
      ctx.strokeStyle = "#35ff9a";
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
};

// src/main.ts
async function bootstrap() {
  const glCanvas = document.getElementById("gl-canvas");
  const hudCanvas = document.getElementById("hud-canvas");
  const renderer = new THREE4.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    powerPreference: "high-performance"
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE4.SRGBColorSpace;
  renderer.toneMapping = THREE4.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE4.PCFShadowMap;
  const scene = new THREE4.Scene();
  const camera = new THREE4.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1600);
  const hemiLight = new THREE4.HemisphereLight(11064575, 2835821, 1.55);
  scene.add(hemiLight);
  const sunLight = new THREE4.DirectionalLight(16774628, 3.1);
  sunLight.position.set(120, 85, 90);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 360;
  const sBounds = 45;
  sunLight.shadow.camera.left = -sBounds;
  sunLight.shadow.camera.right = sBounds;
  sunLight.shadow.camera.top = sBounds;
  sunLight.shadow.camera.bottom = -sBounds;
  scene.add(sunLight);
  const earthBounceLight = new THREE4.DirectionalLight(5023487, 1.25);
  earthBounceLight.position.set(-90, -70, -140);
  scene.add(earthBounceLight);
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE4.Vector2(window.innerWidth, window.innerHeight),
    0.3,
    0.4,
    1.02
  );
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);
  const handleResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    hudCanvas.width = w;
    hudCanvas.height = h;
  };
  handleResize();
  window.addEventListener("resize", handleResize);
  glCanvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
  });
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE4.TextureLoader();
  const [sentinelGltf, scoutGltf, commanderGltf, hulkGltf, astAGltf, astBGltf, earthTexture] = await Promise.all([
    gltfLoader.loadAsync("assets/models/orbital_sentinel.glb"),
    gltfLoader.loadAsync("assets/models/scout_trooper.glb"),
    gltfLoader.loadAsync("assets/models/heavy_charger.glb"),
    gltfLoader.loadAsync("assets/models/derelict_hulk.glb"),
    gltfLoader.loadAsync("assets/models/asteroid_a.glb"),
    gltfLoader.loadAsync("assets/models/asteroid_b.glb"),
    texLoader.loadAsync("assets/textures/earth_surface.png")
  ]);
  const models = {
    sentinel: sentinelGltf.scene,
    scout: scoutGltf.scene,
    commander: commanderGltf.scene,
    derelictHulk: hulkGltf.scene,
    asteroidA: astAGltf.scene,
    asteroidB: astBGltf.scene,
    earthTexture
  };
  const game = new OrbitalVanguardGame(scene, camera, glCanvas, hudCanvas, models);
  window.game = game.getHandle();
  const timer = new THREE4.Timer();
  const animate = (now) => {
    requestAnimationFrame(animate);
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());
    game.step(dt);
    composer.render();
  };
  requestAnimationFrame(animate);
}
bootstrap().catch((err) => {
  console.error("Failed to bootstrap Orbital Vanguard Mecha:", err);
});
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vc3JjL21haW4udHMiLCAiLi4vc3JjL2dhbWUudHMiLCAiLi4vc3JjL2F1ZGlvLnRzIiwgIi4uL3NyYy9pbnB1dC50cyIsICIuLi9zcmMvcGxhdGZvcm0udHMiLCAiLi4vc3JjL3ZmeC50cyIsICIuLi9zcmMvd29ybGQudHMiXSwKICAic291cmNlc0NvbnRlbnQiOiBbImltcG9ydCAqIGFzIFRIUkVFIGZyb20gJ3RocmVlJztcbmltcG9ydCB7IEdMVEZMb2FkZXIgfSBmcm9tICd0aHJlZS9hZGRvbnMvbG9hZGVycy9HTFRGTG9hZGVyLmpzJztcbmltcG9ydCB7IEVmZmVjdENvbXBvc2VyIH0gZnJvbSAndGhyZWUvYWRkb25zL3Bvc3Rwcm9jZXNzaW5nL0VmZmVjdENvbXBvc2VyLmpzJztcbmltcG9ydCB7IFJlbmRlclBhc3MgfSBmcm9tICd0aHJlZS9hZGRvbnMvcG9zdHByb2Nlc3NpbmcvUmVuZGVyUGFzcy5qcyc7XG5pbXBvcnQgeyBVbnJlYWxCbG9vbVBhc3MgfSBmcm9tICd0aHJlZS9hZGRvbnMvcG9zdHByb2Nlc3NpbmcvVW5yZWFsQmxvb21QYXNzLmpzJztcbmltcG9ydCB7IE91dHB1dFBhc3MgfSBmcm9tICd0aHJlZS9hZGRvbnMvcG9zdHByb2Nlc3NpbmcvT3V0cHV0UGFzcy5qcyc7XG5pbXBvcnQgeyBMb2FkZWRNb2RlbHMsIE9yYml0YWxWYW5ndWFyZEdhbWUgfSBmcm9tICcuL2dhbWUnO1xuXG5hc3luYyBmdW5jdGlvbiBib290c3RyYXAoKTogUHJvbWlzZTx2b2lkPiB7XG4gIGNvbnN0IGdsQ2FudmFzID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dsLWNhbnZhcycpIGFzIEhUTUxDYW52YXNFbGVtZW50O1xuICBjb25zdCBodWRDYW52YXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLWNhbnZhcycpIGFzIEhUTUxDYW52YXNFbGVtZW50O1xuXG4gIGNvbnN0IHJlbmRlcmVyID0gbmV3IFRIUkVFLldlYkdMUmVuZGVyZXIoe1xuICAgIGNhbnZhczogZ2xDYW52YXMsXG4gICAgYW50aWFsaWFzOiB0cnVlLFxuICAgIHBvd2VyUHJlZmVyZW5jZTogJ2hpZ2gtcGVyZm9ybWFuY2UnLFxuICB9KTtcbiAgcmVuZGVyZXIuc2V0UGl4ZWxSYXRpbyhNYXRoLm1pbih3aW5kb3cuZGV2aWNlUGl4ZWxSYXRpbyB8fCAxLCAyKSk7XG4gIHJlbmRlcmVyLm91dHB1dENvbG9yU3BhY2UgPSBUSFJFRS5TUkdCQ29sb3JTcGFjZTtcbiAgcmVuZGVyZXIudG9uZU1hcHBpbmcgPSBUSFJFRS5BQ0VTRmlsbWljVG9uZU1hcHBpbmc7XG4gIHJlbmRlcmVyLnRvbmVNYXBwaW5nRXhwb3N1cmUgPSAxLjEyO1xuICByZW5kZXJlci5zaGFkb3dNYXAuZW5hYmxlZCA9IHRydWU7XG4gIHJlbmRlcmVyLnNoYWRvd01hcC50eXBlID0gVEhSRUUuUENGU2hhZG93TWFwO1xuXG4gIGNvbnN0IHNjZW5lID0gbmV3IFRIUkVFLlNjZW5lKCk7XG4gIGNvbnN0IGNhbWVyYSA9IG5ldyBUSFJFRS5QZXJzcGVjdGl2ZUNhbWVyYSg2Miwgd2luZG93LmlubmVyV2lkdGggLyB3aW5kb3cuaW5uZXJIZWlnaHQsIDAuMjUsIDE2MDApO1xuXG4gIC8vIEJhbGFuY2VkIG9yYml0YWwgbGlnaHRpbmcgKHN1biBrZXkgKyBicmlnaHQgRWFydGgtYm91bmNlIGhlbWlzcGhlcmUgZmlsbCArIHJpbSBsaWdodClcbiAgY29uc3QgaGVtaUxpZ2h0ID0gbmV3IFRIUkVFLkhlbWlzcGhlcmVMaWdodCgweGE4ZDRmZiwgMHgyYjQ1NmQsIDEuNTUpO1xuICBzY2VuZS5hZGQoaGVtaUxpZ2h0KTtcblxuICBjb25zdCBzdW5MaWdodCA9IG5ldyBUSFJFRS5EaXJlY3Rpb25hbExpZ2h0KDB4ZmZmNWU0LCAzLjEpO1xuICBzdW5MaWdodC5wb3NpdGlvbi5zZXQoMTIwLCA4NSwgOTApO1xuICBzdW5MaWdodC5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgc3VuTGlnaHQuc2hhZG93Lm1hcFNpemUuc2V0KDEwMjQsIDEwMjQpO1xuICBzdW5MaWdodC5zaGFkb3cuY2FtZXJhLm5lYXIgPSAxMDtcbiAgc3VuTGlnaHQuc2hhZG93LmNhbWVyYS5mYXIgPSAzNjA7XG4gIGNvbnN0IHNCb3VuZHMgPSA0NTtcbiAgc3VuTGlnaHQuc2hhZG93LmNhbWVyYS5sZWZ0ID0gLXNCb3VuZHM7XG4gIHN1bkxpZ2h0LnNoYWRvdy5jYW1lcmEucmlnaHQgPSBzQm91bmRzO1xuICBzdW5MaWdodC5zaGFkb3cuY2FtZXJhLnRvcCA9IHNCb3VuZHM7XG4gIHN1bkxpZ2h0LnNoYWRvdy5jYW1lcmEuYm90dG9tID0gLXNCb3VuZHM7XG4gIHNjZW5lLmFkZChzdW5MaWdodCk7XG5cbiAgY29uc3QgZWFydGhCb3VuY2VMaWdodCA9IG5ldyBUSFJFRS5EaXJlY3Rpb25hbExpZ2h0KDB4NGNhNmZmLCAxLjI1KTtcbiAgZWFydGhCb3VuY2VMaWdodC5wb3NpdGlvbi5zZXQoLTkwLCAtNzAsIC0xNDApO1xuICBzY2VuZS5hZGQoZWFydGhCb3VuY2VMaWdodCk7XG5cbiAgLy8gUG9zdC1wcm9jZXNzaW5nIHBpcGVsaW5lIChjcmlzcCBnbG93IGZvciB2aXNvcnMsIHRocnVzdGVycywgYmVhbXMsIGFuZCB5ZWxsb3cgaGl0IHNwYXJrcylcbiAgY29uc3QgY29tcG9zZXIgPSBuZXcgRWZmZWN0Q29tcG9zZXIocmVuZGVyZXIpO1xuICBjb25zdCByZW5kZXJQYXNzID0gbmV3IFJlbmRlclBhc3Moc2NlbmUsIGNhbWVyYSk7XG4gIGNvbnN0IGJsb29tUGFzcyA9IG5ldyBVbnJlYWxCbG9vbVBhc3MoXG4gICAgbmV3IFRIUkVFLlZlY3RvcjIod2luZG93LmlubmVyV2lkdGgsIHdpbmRvdy5pbm5lckhlaWdodCksXG4gICAgMC4zMCxcbiAgICAwLjQwLFxuICAgIDEuMDJcbiAgKTtcbiAgY29uc3Qgb3V0cHV0UGFzcyA9IG5ldyBPdXRwdXRQYXNzKCk7XG4gIGNvbXBvc2VyLmFkZFBhc3MocmVuZGVyUGFzcyk7XG4gIGNvbXBvc2VyLmFkZFBhc3MoYmxvb21QYXNzKTtcbiAgY29tcG9zZXIuYWRkUGFzcyhvdXRwdXRQYXNzKTtcblxuICBjb25zdCBoYW5kbGVSZXNpemUgPSAoKTogdm9pZCA9PiB7XG4gICAgY29uc3QgdyA9IHdpbmRvdy5pbm5lcldpZHRoO1xuICAgIGNvbnN0IGggPSB3aW5kb3cuaW5uZXJIZWlnaHQ7XG4gICAgY2FtZXJhLmFzcGVjdCA9IHcgLyBNYXRoLm1heCgxLCBoKTtcbiAgICBjYW1lcmEudXBkYXRlUHJvamVjdGlvbk1hdHJpeCgpO1xuICAgIHJlbmRlcmVyLnNldFNpemUodywgaCwgZmFsc2UpO1xuICAgIGNvbXBvc2VyLnNldFNpemUodywgaCk7XG4gICAgaHVkQ2FudmFzLndpZHRoID0gdztcbiAgICBodWRDYW52YXMuaGVpZ2h0ID0gaDtcbiAgfTtcbiAgaGFuZGxlUmVzaXplKCk7XG4gIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCBoYW5kbGVSZXNpemUpO1xuXG4gIGdsQ2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3dlYmdsY29udGV4dGxvc3QnLCAoZSkgPT4ge1xuICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgfSk7XG5cbiAgLy8gTG9hZCBHTEIgbW9kZWxzICYgRWFydGggc3VyZmFjZSB0ZXh0dXJlIGluIHBhcmFsbGVsXG4gIGNvbnN0IGdsdGZMb2FkZXIgPSBuZXcgR0xURkxvYWRlcigpO1xuICBjb25zdCB0ZXhMb2FkZXIgPSBuZXcgVEhSRUUuVGV4dHVyZUxvYWRlcigpO1xuXG4gIGNvbnN0IFtzZW50aW5lbEdsdGYsIHNjb3V0R2x0ZiwgY29tbWFuZGVyR2x0ZiwgaHVsa0dsdGYsIGFzdEFHbHRmLCBhc3RCR2x0ZiwgZWFydGhUZXh0dXJlXSA9XG4gICAgYXdhaXQgUHJvbWlzZS5hbGwoW1xuICAgICAgZ2x0ZkxvYWRlci5sb2FkQXN5bmMoJ2Fzc2V0cy9tb2RlbHMvb3JiaXRhbF9zZW50aW5lbC5nbGInKSxcbiAgICAgIGdsdGZMb2FkZXIubG9hZEFzeW5jKCdhc3NldHMvbW9kZWxzL3Njb3V0X3Ryb29wZXIuZ2xiJyksXG4gICAgICBnbHRmTG9hZGVyLmxvYWRBc3luYygnYXNzZXRzL21vZGVscy9oZWF2eV9jaGFyZ2VyLmdsYicpLFxuICAgICAgZ2x0ZkxvYWRlci5sb2FkQXN5bmMoJ2Fzc2V0cy9tb2RlbHMvZGVyZWxpY3RfaHVsay5nbGInKSxcbiAgICAgIGdsdGZMb2FkZXIubG9hZEFzeW5jKCdhc3NldHMvbW9kZWxzL2FzdGVyb2lkX2EuZ2xiJyksXG4gICAgICBnbHRmTG9hZGVyLmxvYWRBc3luYygnYXNzZXRzL21vZGVscy9hc3Rlcm9pZF9iLmdsYicpLFxuICAgICAgdGV4TG9hZGVyLmxvYWRBc3luYygnYXNzZXRzL3RleHR1cmVzL2VhcnRoX3N1cmZhY2UucG5nJyksXG4gICAgXSk7XG5cbiAgY29uc3QgbW9kZWxzOiBMb2FkZWRNb2RlbHMgPSB7XG4gICAgc2VudGluZWw6IHNlbnRpbmVsR2x0Zi5zY2VuZSxcbiAgICBzY291dDogc2NvdXRHbHRmLnNjZW5lLFxuICAgIGNvbW1hbmRlcjogY29tbWFuZGVyR2x0Zi5zY2VuZSxcbiAgICBkZXJlbGljdEh1bGs6IGh1bGtHbHRmLnNjZW5lLFxuICAgIGFzdGVyb2lkQTogYXN0QUdsdGYuc2NlbmUsXG4gICAgYXN0ZXJvaWRCOiBhc3RCR2x0Zi5zY2VuZSxcbiAgICBlYXJ0aFRleHR1cmUsXG4gIH07XG5cbiAgY29uc3QgZ2FtZSA9IG5ldyBPcmJpdGFsVmFuZ3VhcmRHYW1lKHNjZW5lLCBjYW1lcmEsIGdsQ2FudmFzLCBodWRDYW52YXMsIG1vZGVscyk7XG4gIHdpbmRvdy5nYW1lID0gZ2FtZS5nZXRIYW5kbGUoKTtcblxuICBjb25zdCB0aW1lciA9IG5ldyBUSFJFRS5UaW1lcigpO1xuICBjb25zdCBhbmltYXRlID0gKG5vdzogbnVtYmVyKTogdm9pZCA9PiB7XG4gICAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKGFuaW1hdGUpO1xuICAgIHRpbWVyLnVwZGF0ZShub3cpO1xuICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oMC4wNSwgdGltZXIuZ2V0RGVsdGEoKSk7XG4gICAgZ2FtZS5zdGVwKGR0KTtcbiAgICBjb21wb3Nlci5yZW5kZXIoKTtcbiAgfTtcbiAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKGFuaW1hdGUpO1xufVxuXG5ib290c3RyYXAoKS5jYXRjaCgoZXJyKSA9PiB7XG4gIGNvbnNvbGUuZXJyb3IoJ0ZhaWxlZCB0byBib290c3RyYXAgT3JiaXRhbCBWYW5ndWFyZCBNZWNoYTonLCBlcnIpO1xufSk7XG4iLCAiaW1wb3J0ICogYXMgVEhSRUUgZnJvbSAndGhyZWUnO1xuaW1wb3J0IHsgQXVkaW9TeXN0ZW0gfSBmcm9tICcuL2F1ZGlvJztcbmltcG9ydCB7IElucHV0Q29udHJvbGxlciB9IGZyb20gJy4vaW5wdXQnO1xuaW1wb3J0IHsgY2xlYXJUb3VjaENvbnRyb2xzLCBsb2FkSGlnaFNjb3JlLCBzYXZlSGlnaFNjb3JlLCBzZXRUb3VjaENvbnRyb2xzUGxheWluZyB9IGZyb20gJy4vcGxhdGZvcm0nO1xuaW1wb3J0IHsgRW5lbXlLaW5kLCBHYW1lSGFuZGxlLCBHYW1lU2NyZWVuLCBHYW1lU3RhdGVTbmFwc2hvdCB9IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHsgVmZ4U3lzdGVtIH0gZnJvbSAnLi92ZngnO1xuaW1wb3J0IHsgU3BhY2VXb3JsZCB9IGZyb20gJy4vd29ybGQnO1xuXG5pbnRlcmZhY2UgRW5lbXlVbml0IHtcbiAgaWQ6IG51bWJlcjtcbiAga2luZDogRW5lbXlLaW5kO1xuICBtZXNoOiBUSFJFRS5Hcm91cDtcbiAgcG9zOiBUSFJFRS5WZWN0b3IzO1xuICB2ZWw6IFRIUkVFLlZlY3RvcjM7XG4gIGhwOiBudW1iZXI7XG4gIG1heEhwOiBudW1iZXI7XG4gIHJhZGl1czogbnVtYmVyO1xuICBvcmJpdEFuZ2xlOiBudW1iZXI7XG4gIG9yYml0RGlyOiBudW1iZXI7XG4gIHZlcnRpY2FsT2Zmc2V0OiBudW1iZXI7XG4gIGZpcmVDb29sZG93bjogbnVtYmVyO1xuICBoaXRGbGFzaDogbnVtYmVyO1xuICAvLyBIZWF2eSBDaGFyZ2VyIGRhc2ggc3RhdGVcbiAgZGFzaFN0YXRlOiAnb3JiaXQnIHwgJ3RlbGVncmFwaCcgfCAnZGFzaCcgfCAncmVjb3Zlcic7XG4gIGRhc2hUaW1lcjogbnVtYmVyO1xuICBkYXNoRGlyOiBUSFJFRS5WZWN0b3IzO1xuICBjaGFyZ2VNYXRlcmlhbHM6IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsW107XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgTG9hZGVkTW9kZWxzIHtcbiAgc2VudGluZWw6IFRIUkVFLkdyb3VwO1xuICBzY291dDogVEhSRUUuR3JvdXA7XG4gIGNvbW1hbmRlcjogVEhSRUUuR3JvdXA7XG4gIGRlcmVsaWN0SHVsazogVEhSRUUuR3JvdXA7XG4gIGFzdGVyb2lkQTogVEhSRUUuR3JvdXA7XG4gIGFzdGVyb2lkQjogVEhSRUUuR3JvdXA7XG4gIGVhcnRoVGV4dHVyZTogVEhSRUUuVGV4dHVyZTtcbn1cblxuY29uc3QgQVJFTkFfUkFESVVTID0gMTU1O1xuY29uc3QgUExBWUVSX01BWF9IUCA9IDEwMDtcbmNvbnN0IFBMQVlFUl9SQURJVVMgPSAyLjA7XG5cbmV4cG9ydCBjbGFzcyBPcmJpdGFsVmFuZ3VhcmRHYW1lIHtcbiAgcHJpdmF0ZSByZWFkb25seSBzY2VuZTogVEhSRUUuU2NlbmU7XG4gIHByaXZhdGUgcmVhZG9ubHkgY2FtZXJhOiBUSFJFRS5QZXJzcGVjdGl2ZUNhbWVyYTtcbiAgcHJpdmF0ZSByZWFkb25seSBodWRDYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIHJlYWRvbmx5IGh1ZEN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJEO1xuICBwcml2YXRlIHJlYWRvbmx5IGF1ZGlvOiBBdWRpb1N5c3RlbTtcbiAgcHJpdmF0ZSByZWFkb25seSBpbnB1dDogSW5wdXRDb250cm9sbGVyO1xuICBwcml2YXRlIHJlYWRvbmx5IHdvcmxkOiBTcGFjZVdvcmxkO1xuICBwcml2YXRlIHJlYWRvbmx5IHZmeDogVmZ4U3lzdGVtO1xuICBwcml2YXRlIHJlYWRvbmx5IG1vZGVsczogTG9hZGVkTW9kZWxzO1xuXG4gIC8vIFBsYXllciBtZWNoYVxuICBwcml2YXRlIHJlYWRvbmx5IHBsYXllclJvb3Q6IFRIUkVFLkdyb3VwO1xuICBwcml2YXRlIHJlYWRvbmx5IHBsYXllclZpc3VhbDogVEhSRUUuR3JvdXA7XG4gIHByaXZhdGUgcmVhZG9ubHkgcGxheWVyVGhydXN0ZXJzOiBUSFJFRS5PYmplY3QzRFtdID0gW107XG4gIHByaXZhdGUgcmVhZG9ubHkgcGxheWVyUG9zID0gbmV3IFRIUkVFLlZlY3RvcjMoMCwgMCwgMCk7XG4gIHByaXZhdGUgcmVhZG9ubHkgcGxheWVyVmVsID0gbmV3IFRIUkVFLlZlY3RvcjMoMCwgMCwgMCk7XG4gIHByaXZhdGUgcmVhZG9ubHkgcGxheWVyUXVhdCA9IG5ldyBUSFJFRS5RdWF0ZXJuaW9uKCk7XG4gIHByaXZhdGUgYWltWWF3ID0gMDtcbiAgcHJpdmF0ZSBhaW1QaXRjaCA9IC0wLjA0O1xuICBwcml2YXRlIHBsYXllckhwID0gUExBWUVSX01BWF9IUDtcbiAgcHJpdmF0ZSBwbGF5ZXJCb29zdCA9IDEwMDtcbiAgcHJpdmF0ZSBib29zdEFjdGl2ZVRpbWVyID0gMDtcbiAgcHJpdmF0ZSBib29zdENvb2xkb3duID0gMDtcbiAgcHJpdmF0ZSBmaXJlQ29vbGRvd24gPSAwO1xuICBwcml2YXRlIGludnVsblRpbWVyID0gMDtcbiAgcHJpdmF0ZSByZWNvaWxPZmZzZXQgPSAwO1xuICBwcml2YXRlIGhpdG1hcmtlclRpbWVyID0gMDtcbiAgcHJpdmF0ZSBkYW1hZ2VGbGFzaCA9IDA7XG4gIHByaXZhdGUgY2FtZXJhU2hha2UgPSAwO1xuICBwcml2YXRlIHJlYWRvbmx5IGNhbUN1cnJlbnRQb3MgPSBuZXcgVEhSRUUuVmVjdG9yMygxLjUsIDMuMiwgMTEpO1xuICBwcml2YXRlIHJlYWRvbmx5IGNhbUxvb2tUYXJnZXQgPSBuZXcgVEhSRUUuVmVjdG9yMygwLCAwLCAtMzApO1xuXG4gIC8vIEVuZW1pZXMgJiBXYXZlIHN0YXRlXG4gIHByaXZhdGUgZW5lbWllczogRW5lbXlVbml0W10gPSBbXTtcbiAgcHJpdmF0ZSBuZXh0RW5lbXlJZCA9IDE7XG4gIHByaXZhdGUgc2NyZWVuOiBHYW1lU2NyZWVuID0gJ3RpdGxlJztcbiAgcHJpdmF0ZSBwYXVzZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBzY29yZSA9IDA7XG4gIHByaXZhdGUgaGlnaFNjb3JlID0gMDtcbiAgcHJpdmF0ZSB3YXZlID0gMTtcbiAgcHJpdmF0ZSB3YXZlQ2xlYXJEZWxheSA9IDA7XG4gIHByaXZhdGUgbmV4dENvbW1hbmRlclNjb3JlID0gMTAwMDtcbiAgcHJpdmF0ZSBjb21tYW5kZXJzRGVmZWF0ZWQgPSAwO1xuICBwcml2YXRlIGFsZXJ0VGltZXIgPSAwO1xuICBwcml2YXRlIHRpdGxlT3JiaXRBbmdsZSA9IDAuMzU7XG4gIHByaXZhdGUgZWxhcHNlZCA9IDA7XG5cbiAgLy8gRE9NIEhVRCBlbGVtZW50c1xuICBwcml2YXRlIHJlYWRvbmx5IGVsSHVkVG9wID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC10b3AnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxSZXRpY2xlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3JldGljbGUnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxBaW1IaW50ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FpbS1oaW50JykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsVGl0bGVTY3JlZW4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGl0bGUtc2NyZWVuJykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsR2FtZW92ZXJTY3JlZW4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZ2FtZW92ZXItc2NyZWVuJykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsSHBGaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2hwLWZpbGwnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxIcFRleHQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHAtdGV4dCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbEJvb3N0RmlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdib29zdC1maWxsJykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsQm9vc3RUZXh0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2Jvb3N0LXRleHQnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxTcGVlZFJlYWRvdXQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc3BlZWQtcmVhZG91dCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFdhdmVQaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3dhdmUtcGlsbCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbEFsZXJ0QmFubmVyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2FsZXJ0LWJhbm5lcicpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbFNjb3JlVmFsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Njb3JlLXZhbCcpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbEJlc3RWYWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYmVzdC12YWwnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxEYW1hZ2VWaWduZXR0ZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdkYW1hZ2UtdmlnbmV0dGUnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxGaW5hbFNjb3JlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZpbmFsLXNjb3JlJykhO1xuICBwcml2YXRlIHJlYWRvbmx5IGVsRmluYWxCZXN0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZpbmFsLWJlc3QnKSE7XG4gIHByaXZhdGUgcmVhZG9ubHkgZWxGaW5hbFdhdmUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmluYWwtd2F2ZScpITtcbiAgcHJpdmF0ZSByZWFkb25seSBlbE11dGVCdG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbXV0ZS1idG4nKSE7XG5cbiAgLy8gU2NyYXRjaCB2ZWN0b3JzIHRvIGF2b2lkIHBlci1mcmFtZSBhbGxvY2F0aW9uc1xuICBwcml2YXRlIHJlYWRvbmx5IHRtcFZlY0EgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuICBwcml2YXRlIHJlYWRvbmx5IHRtcFZlY0IgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuICBwcml2YXRlIHJlYWRvbmx5IHRtcFZlY0MgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuICBwcml2YXRlIHJlYWRvbmx5IHRtcFF1YXQgPSBuZXcgVEhSRUUuUXVhdGVybmlvbigpO1xuICBwcml2YXRlIHJlYWRvbmx5IHRtcEV1bGVyID0gbmV3IFRIUkVFLkV1bGVyKDAsIDAsIDAsICdZWFonKTtcbiAgcHJpdmF0ZSByZWFkb25seSB0bXBNYXQ0ID0gbmV3IFRIUkVFLk1hdHJpeDQoKTtcblxuICBjb25zdHJ1Y3RvcihcbiAgICBzY2VuZTogVEhSRUUuU2NlbmUsXG4gICAgY2FtZXJhOiBUSFJFRS5QZXJzcGVjdGl2ZUNhbWVyYSxcbiAgICBjYW52YXM6IEhUTUxDYW52YXNFbGVtZW50LFxuICAgIGh1ZENhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsXG4gICAgbW9kZWxzOiBMb2FkZWRNb2RlbHNcbiAgKSB7XG4gICAgdGhpcy5zY2VuZSA9IHNjZW5lO1xuICAgIHRoaXMuY2FtZXJhID0gY2FtZXJhO1xuICAgIHRoaXMuaHVkQ2FudmFzID0gaHVkQ2FudmFzO1xuICAgIHRoaXMuaHVkQ3R4ID0gaHVkQ2FudmFzLmdldENvbnRleHQoJzJkJykhO1xuICAgIHRoaXMubW9kZWxzID0gbW9kZWxzO1xuICAgIHRoaXMuYXVkaW8gPSBuZXcgQXVkaW9TeXN0ZW0oKTtcbiAgICB0aGlzLndvcmxkID0gbmV3IFNwYWNlV29ybGQoKTtcbiAgICB0aGlzLnZmeCA9IG5ldyBWZnhTeXN0ZW0oc2NlbmUpO1xuXG4gICAgdGhpcy5pbnB1dCA9IG5ldyBJbnB1dENvbnRyb2xsZXIoY2FudmFzLCB7XG4gICAgICBvbk11dGVUb2dnbGU6ICgpID0+IHRoaXMudG9nZ2xlTXV0ZSgpLFxuICAgICAgb25QYXVzZVRvZ2dsZTogKCkgPT4gdGhpcy50b2dnbGVQYXVzZSgpLFxuICAgICAgb25GaXJzdEdlc3R1cmU6ICgpID0+IHRoaXMuYXVkaW8udW5sb2NrKCksXG4gICAgfSk7XG5cbiAgICAvLyBCdWlsZCAzRCBzcGFjZSBiYXR0bGVmaWVsZFxuICAgIHRoaXMud29ybGQuYnVpbGQoc2NlbmUsIHtcbiAgICAgIGVhcnRoVGV4dHVyZTogbW9kZWxzLmVhcnRoVGV4dHVyZSxcbiAgICAgIGFzdGVyb2lkQTogbW9kZWxzLmFzdGVyb2lkQSxcbiAgICAgIGFzdGVyb2lkQjogbW9kZWxzLmFzdGVyb2lkQixcbiAgICAgIGRlcmVsaWN0SHVsazogbW9kZWxzLmRlcmVsaWN0SHVsayxcbiAgICB9KTtcblxuICAgIC8vIEJ1aWxkIHBsYXllciBtZWNoYSBoaWVyYXJjaHlcbiAgICB0aGlzLnBsYXllclJvb3QgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgICB0aGlzLnBsYXllclZpc3VhbCA9IG5ldyBUSFJFRS5Hcm91cCgpO1xuICAgIGNvbnN0IHNlbnRpbmVsQ2xvbmUgPSBtb2RlbHMuc2VudGluZWwuY2xvbmUodHJ1ZSk7XG4gICAgc2VudGluZWxDbG9uZS5wb3NpdGlvbi55ID0gLTEuODtcbiAgICBzZW50aW5lbENsb25lLnRyYXZlcnNlKChjaGlsZCkgPT4ge1xuICAgICAgaWYgKChjaGlsZCBhcyBUSFJFRS5NZXNoKS5pc01lc2gpIHtcbiAgICAgICAgY2hpbGQuY2FzdFNoYWRvdyA9IHRydWU7XG4gICAgICAgIGNoaWxkLnJlY2VpdmVTaGFkb3cgPSB0cnVlO1xuICAgICAgfVxuICAgICAgaWYgKGNoaWxkLm5hbWUuaW5jbHVkZXMoJ1RocnVzdGVyR2xvdycpKSB7XG4gICAgICAgIHRoaXMucGxheWVyVGhydXN0ZXJzLnB1c2goY2hpbGQpO1xuICAgICAgfVxuICAgIH0pO1xuICAgIHRoaXMucGxheWVyVmlzdWFsLmFkZChzZW50aW5lbENsb25lKTtcbiAgICB0aGlzLnBsYXllclJvb3QuYWRkKHRoaXMucGxheWVyVmlzdWFsKTtcbiAgICB0aGlzLnNjZW5lLmFkZCh0aGlzLnBsYXllclJvb3QpO1xuXG4gICAgLy8gV2lyZSBVSSBidXR0b25zXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3BsYXktYnRuJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2soKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheSgndWlfY2xpY2snLCAwLjUpO1xuICAgICAgdGhpcy5zdGFydEdhbWUoKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmV0cnktYnRuJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2soKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheSgndWlfY2xpY2snLCAwLjUpO1xuICAgICAgdGhpcy5zdGFydEdhbWUoKTtcbiAgICB9KTtcbiAgICB0aGlzLmVsTXV0ZUJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICBlLnN0b3BQcm9wYWdhdGlvbigpO1xuICAgICAgdGhpcy5hdWRpby51bmxvY2soKTtcbiAgICAgIHRoaXMudG9nZ2xlTXV0ZSgpO1xuICAgIH0pO1xuXG4gICAgLy8gSHlkcmF0ZSBoaWdoIHNjb3JlIGFzeW5jaHJvbm91c2x5XG4gICAgbG9hZEhpZ2hTY29yZSgpLnRoZW4oKGhzKSA9PiB7XG4gICAgICB0aGlzLmhpZ2hTY29yZSA9IE1hdGgubWF4KHRoaXMuaGlnaFNjb3JlLCBocyk7XG4gICAgICB0aGlzLmVsQmVzdFZhbC50ZXh0Q29udGVudCA9IGBCRVNUICR7dGhpcy5oaWdoU2NvcmV9YDtcbiAgICB9KTtcblxuICAgIC8vIEluaXRpYWwgdGl0bGUgY2FtZXJhIHBvc2VcbiAgICB0aGlzLnVwZGF0ZVRpdGxlQ2FtZXJhKDApO1xuICAgIHRoaXMuc3luY0h1ZERvbSgpO1xuICB9XG5cbiAgcHVibGljIGdldEhhbmRsZSgpOiBHYW1lSGFuZGxlIHtcbiAgICBjb25zdCBzZWxmID0gdGhpcztcbiAgICByZXR1cm4ge1xuICAgICAgZ2V0IHN0YXRlKCk6IEdhbWVTdGF0ZVNuYXBzaG90IHtcbiAgICAgICAgcmV0dXJuIHNlbGYuZ2V0U25hcHNob3QoKTtcbiAgICAgIH0sXG4gICAgICBzaW0oc2Vjb25kczogbnVtYmVyKSB7XG4gICAgICAgIGNvbnN0IHN0ZXBzID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChzZWNvbmRzICogNjApKTtcbiAgICAgICAgY29uc3QgZHQgPSBzZWNvbmRzIC8gc3RlcHM7XG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3RlcHM7IGkrKykge1xuICAgICAgICAgIHNlbGYuc3RlcChkdCk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgICBwYXVzZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSB0cnVlO1xuICAgICAgfSxcbiAgICAgIHJlc3VtZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSBmYWxzZTtcbiAgICAgIH0sXG4gICAgICBzdGFydEdhbWUoKSB7XG4gICAgICAgIHNlbGYuc3RhcnRHYW1lKCk7XG4gICAgICB9LFxuICAgICAgc3Bhd25Db21tYW5kZXIoKSB7XG4gICAgICAgIGlmIChzZWxmLnNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICAgICAgc2VsZi5zcGF3bkVuZW15KCdjb21tYW5kZXInKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICB9O1xuICB9XG5cbiAgcHVibGljIGdldFNuYXBzaG90KCk6IEdhbWVTdGF0ZVNuYXBzaG90IHtcbiAgICByZXR1cm4ge1xuICAgICAgc2NyZWVuOiB0aGlzLnNjcmVlbixcbiAgICAgIHNjb3JlOiB0aGlzLnNjb3JlLFxuICAgICAgaGlnaFNjb3JlOiB0aGlzLmhpZ2hTY29yZSxcbiAgICAgIGxpdmVzOiB0aGlzLnBsYXllckhwID4gMCA/IDEgOiAwLFxuICAgICAgd2F2ZTogdGhpcy53YXZlLFxuICAgICAgZW5lbWllc1JlbWFpbmluZzogdGhpcy5lbmVtaWVzLmxlbmd0aCxcbiAgICAgIGNvbW1hbmRlcnNEZWZlYXRlZDogdGhpcy5jb21tYW5kZXJzRGVmZWF0ZWQsXG4gICAgICBwYXVzZWQ6IHRoaXMucGF1c2VkLFxuICAgICAgcGxheWVyOiB7XG4gICAgICAgIHg6IE1hdGgucm91bmQodGhpcy5wbGF5ZXJQb3MueCAqIDEwMCkgLyAxMDAsXG4gICAgICAgIHk6IE1hdGgucm91bmQodGhpcy5wbGF5ZXJQb3MueSAqIDEwMCkgLyAxMDAsXG4gICAgICAgIHo6IE1hdGgucm91bmQodGhpcy5wbGF5ZXJQb3MueiAqIDEwMCkgLyAxMDAsXG4gICAgICAgIGhwOiBNYXRoLnJvdW5kKHRoaXMucGxheWVySHApLFxuICAgICAgICBtYXhIcDogUExBWUVSX01BWF9IUCxcbiAgICAgICAgYm9vc3Q6IE1hdGgucm91bmQodGhpcy5wbGF5ZXJCb29zdCksXG4gICAgICAgIHlhdzogTWF0aC5yb3VuZCh0aGlzLmFpbVlhdyAqIDEwMDApIC8gMTAwMCxcbiAgICAgICAgcGl0Y2g6IE1hdGgucm91bmQodGhpcy5haW1QaXRjaCAqIDEwMDApIC8gMTAwMCxcbiAgICAgIH0sXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBzdGFydEdhbWUoKTogdm9pZCB7XG4gICAgdGhpcy5jbGVhckVuZW1pZXMoKTtcbiAgICB0aGlzLnZmeC5jbGVhckFsbCgpO1xuXG4gICAgdGhpcy5zY3JlZW4gPSAncGxheWluZyc7XG4gICAgdGhpcy5wYXVzZWQgPSBmYWxzZTtcbiAgICB0aGlzLnNjb3JlID0gMDtcbiAgICB0aGlzLndhdmUgPSAxO1xuICAgIHRoaXMud2F2ZUNsZWFyRGVsYXkgPSAwO1xuICAgIHRoaXMubmV4dENvbW1hbmRlclNjb3JlID0gMTAwMDtcbiAgICB0aGlzLmNvbW1hbmRlcnNEZWZlYXRlZCA9IDA7XG4gICAgdGhpcy5hbGVydFRpbWVyID0gMDtcblxuICAgIHRoaXMucGxheWVyUG9zLnNldCgwLCAwLCAwKTtcbiAgICB0aGlzLnBsYXllclZlbC5zZXQoMCwgMCwgMCk7XG4gICAgdGhpcy5haW1ZYXcgPSAwO1xuICAgIHRoaXMuYWltUGl0Y2ggPSAtMC4wMjtcbiAgICB0aGlzLnBsYXllclF1YXQuaWRlbnRpdHkoKTtcbiAgICB0aGlzLnBsYXllclJvb3QucG9zaXRpb24uY29weSh0aGlzLnBsYXllclBvcyk7XG4gICAgdGhpcy5wbGF5ZXJSb290LnF1YXRlcm5pb24uY29weSh0aGlzLnBsYXllclF1YXQpO1xuICAgIHRoaXMucGxheWVyVmlzdWFsLnJvdGF0aW9uLnNldCgwLCAwLCAwKTtcbiAgICB0aGlzLnBsYXllclZpc3VhbC5wb3NpdGlvbi5zZXQoMCwgMCwgMCk7XG5cbiAgICB0aGlzLnBsYXllckhwID0gUExBWUVSX01BWF9IUDtcbiAgICB0aGlzLnBsYXllckJvb3N0ID0gMTAwO1xuICAgIHRoaXMuYm9vc3RBY3RpdmVUaW1lciA9IDA7XG4gICAgdGhpcy5ib29zdENvb2xkb3duID0gMDtcbiAgICB0aGlzLmZpcmVDb29sZG93biA9IDA7XG4gICAgdGhpcy5pbnZ1bG5UaW1lciA9IDEuMDtcbiAgICB0aGlzLmRhbWFnZUZsYXNoID0gMDtcbiAgICB0aGlzLmNhbWVyYVNoYWtlID0gMDtcblxuICAgIHRoaXMuY2FtQ3VycmVudFBvcy5zZXQoMS41LCAzLjEsIDEwLjYpO1xuICAgIHRoaXMuY2FtTG9va1RhcmdldC5zZXQoMCwgMCwgLTQwKTtcblxuICAgIHRoaXMuZWxUaXRsZVNjcmVlbi5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB0aGlzLmVsR2FtZW92ZXJTY3JlZW4uY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgdGhpcy5lbEh1ZFRvcC5jbGFzc0xpc3QucmVtb3ZlKCdodWQtaGlkZGVuJyk7XG4gICAgdGhpcy5lbFJldGljbGUuY2xhc3NMaXN0LnJlbW92ZSgnaHVkLWhpZGRlbicpO1xuICAgIHRoaXMuZWxBaW1IaW50LmNsYXNzTGlzdC5yZW1vdmUoJ2h1ZC1oaWRkZW4nKTtcbiAgICB0aGlzLmVsQWxlcnRCYW5uZXIuY2xhc3NMaXN0LnJlbW92ZSgndmlzaWJsZScpO1xuXG4gICAgdGhpcy5pbnB1dC5zZXRFbmFibGVkKHRydWUpO1xuICAgIHNldFRvdWNoQ29udHJvbHNQbGF5aW5nKChkeCwgZHkpID0+IHRoaXMuaW5wdXQuYWRkVG91Y2hMb29rRGVsdGEoZHgsIGR5KSk7XG5cbiAgICB0aGlzLnNwYXduV2F2ZSgxKTtcbiAgICB0aGlzLnVwZGF0ZUNhbWVyYSgxKTtcbiAgICB0aGlzLnN5bmNIdWREb20oKTtcbiAgfVxuXG4gIHByaXZhdGUgZW5kR2FtZSgpOiB2b2lkIHtcbiAgICB0aGlzLnNjcmVlbiA9ICdnYW1lb3Zlcic7XG4gICAgdGhpcy5pbnB1dC5zZXRFbmFibGVkKGZhbHNlKTtcbiAgICBjbGVhclRvdWNoQ29udHJvbHMoKTtcblxuICAgIGlmICh0aGlzLnNjb3JlID4gdGhpcy5oaWdoU2NvcmUpIHtcbiAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICAgIHNhdmVIaWdoU2NvcmUodGhpcy5oaWdoU2NvcmUpO1xuICAgIH1cblxuICAgIHRoaXMuZWxIdWRUb3AuY2xhc3NMaXN0LmFkZCgnaHVkLWhpZGRlbicpO1xuICAgIHRoaXMuZWxSZXRpY2xlLmNsYXNzTGlzdC5hZGQoJ2h1ZC1oaWRkZW4nKTtcbiAgICB0aGlzLmVsQWltSGludC5jbGFzc0xpc3QuYWRkKCdodWQtaGlkZGVuJyk7XG4gICAgdGhpcy5lbEFsZXJ0QmFubmVyLmNsYXNzTGlzdC5yZW1vdmUoJ3Zpc2libGUnKTtcbiAgICB0aGlzLmVsRmluYWxTY29yZS50ZXh0Q29udGVudCA9IFN0cmluZyh0aGlzLnNjb3JlKTtcbiAgICB0aGlzLmVsRmluYWxCZXN0LnRleHRDb250ZW50ID0gU3RyaW5nKHRoaXMuaGlnaFNjb3JlKTtcbiAgICB0aGlzLmVsRmluYWxXYXZlLnRleHRDb250ZW50ID0gU3RyaW5nKHRoaXMud2F2ZSk7XG4gICAgdGhpcy5lbEdhbWVvdmVyU2NyZWVuLmNsYXNzTGlzdC5yZW1vdmUoJ2hpZGRlbicpO1xuXG4gICAgdGhpcy52Znguc3Bhd25FeHBsb3Npb24odGhpcy5wbGF5ZXJQb3MsIHRydWUpO1xuICAgIHRoaXMuYXVkaW8ucGxheSgnZXhwbG9zaW9uJywgMC44NSwgMC4wNSk7XG4gIH1cblxuICBwcml2YXRlIHRvZ2dsZU11dGUoKTogdm9pZCB7XG4gICAgY29uc3QgbXV0ZWQgPSB0aGlzLmF1ZGlvLnRvZ2dsZU11dGUoKTtcbiAgICB0aGlzLmVsTXV0ZUJ0bi50ZXh0Q29udGVudCA9IG11dGVkID8gJ1NGWCBPRkYnIDogJ1NGWCBPTic7XG4gIH1cblxuICBwcml2YXRlIHRvZ2dsZVBhdXNlKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG4gICAgdGhpcy5wYXVzZWQgPSAhdGhpcy5wYXVzZWQ7XG4gIH1cblxuICBwcml2YXRlIGNsZWFyRW5lbWllcygpOiB2b2lkIHtcbiAgICBmb3IgKGNvbnN0IGUgb2YgdGhpcy5lbmVtaWVzKSB7XG4gICAgICB0aGlzLnNjZW5lLnJlbW92ZShlLm1lc2gpO1xuICAgIH1cbiAgICB0aGlzLmVuZW1pZXMgPSBbXTtcbiAgfVxuXG4gIHByaXZhdGUgc3Bhd25XYXZlKHdhdmVOdW06IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHNjb3V0Q291bnQgPSBNYXRoLm1pbig5LCAzICsgd2F2ZU51bSk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzY291dENvdW50OyBpKyspIHtcbiAgICAgIHRoaXMuc3Bhd25FbmVteSgnc2NvdXQnLCBpLCBzY291dENvdW50KTtcbiAgICB9XG4gICAgaWYgKHdhdmVOdW0gPj0gMyAmJiB3YXZlTnVtICUgMiA9PT0gMSkge1xuICAgICAgdGhpcy5zcGF3bkVuZW15KCdjb21tYW5kZXInKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHNwYXduRW5lbXkoa2luZDogRW5lbXlLaW5kLCBpbmRleCA9IDAsIHRvdGFsID0gMSk6IHZvaWQge1xuICAgIGNvbnN0IGlzQ29tbWFuZGVyID0ga2luZCA9PT0gJ2NvbW1hbmRlcic7XG4gICAgY29uc3QgdGVtcGxhdGUgPSBpc0NvbW1hbmRlciA/IHRoaXMubW9kZWxzLmNvbW1hbmRlciA6IHRoaXMubW9kZWxzLnNjb3V0O1xuICAgIGNvbnN0IHJvb3QgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgICBjb25zdCBtb2RlbCA9IHRlbXBsYXRlLmNsb25lKHRydWUpO1xuICAgIG1vZGVsLnBvc2l0aW9uLnkgPSBpc0NvbW1hbmRlciA/IC0yLjIgOiAtMS44O1xuXG4gICAgY29uc3QgY2hhcmdlTWF0ZXJpYWxzOiBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbFtdID0gW107XG4gICAgbW9kZWwudHJhdmVyc2UoKGNoaWxkKSA9PiB7XG4gICAgICBpZiAoKGNoaWxkIGFzIFRIUkVFLk1lc2gpLmlzTWVzaCkge1xuICAgICAgICBjb25zdCBtZXNoID0gY2hpbGQgYXMgVEhSRUUuTWVzaDtcbiAgICAgICAgbWVzaC5jYXN0U2hhZG93ID0gdHJ1ZTtcbiAgICAgICAgbWVzaC5yZWNlaXZlU2hhZG93ID0gdHJ1ZTtcbiAgICAgICAgY29uc3Qgb3JpZ01hdCA9IG1lc2gubWF0ZXJpYWwgYXMgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWw7XG4gICAgICAgIGlmIChvcmlnTWF0KSB7XG4gICAgICAgICAgY29uc3QgY2xvbmVkTWF0ID0gb3JpZ01hdC5jbG9uZSgpO1xuICAgICAgICAgIG1lc2gubWF0ZXJpYWwgPSBjbG9uZWRNYXQ7XG4gICAgICAgICAgaWYgKGlzQ29tbWFuZGVyICYmIChjbG9uZWRNYXQubmFtZS5pbmNsdWRlcygnVmlzb3InKSB8fCBjbG9uZWRNYXQubmFtZS5pbmNsdWRlcygnVGhydXN0ZXInKSkpIHtcbiAgICAgICAgICAgIGNoYXJnZU1hdGVyaWFscy5wdXNoKGNsb25lZE1hdCk7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfSk7XG4gICAgcm9vdC5hZGQobW9kZWwpO1xuXG4gICAgLy8gU3Bhd24gYWhlYWQgaW4gYW4gYXJjIG9uIFdhdmUgMSBzbyBhY3Rpb24gaXMgdmlzaWJsZSBpbW1lZGlhdGVseTsgYXJvdW5kIHBsYXllciBvdGhlcndpc2VcbiAgICBjb25zdCBiYXNlQW5nbGUgPVxuICAgICAgdGhpcy53YXZlID09PSAxICYmICFpc0NvbW1hbmRlclxuICAgICAgICA/IC1NYXRoLlBJIC8gMiArICgoaW5kZXggLyBNYXRoLm1heCgxLCB0b3RhbCAtIDEpKSAtIDAuNSkgKiAxLjQ1XG4gICAgICAgIDogTWF0aC5yYW5kb20oKSAqIE1hdGguUEkgKiAyO1xuICAgIGNvbnN0IGRpc3QgPSBpc0NvbW1hbmRlciA/IDY4IDogNDYgKyBNYXRoLnJhbmRvbSgpICogMjQ7XG4gICAgY29uc3QgaGVpZ2h0ID0gKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMjY7XG5cbiAgICBjb25zdCBzcGF3blBvcyA9IG5ldyBUSFJFRS5WZWN0b3IzKFxuICAgICAgdGhpcy5wbGF5ZXJQb3MueCArIE1hdGguY29zKGJhc2VBbmdsZSkgKiBkaXN0LFxuICAgICAgdGhpcy5wbGF5ZXJQb3MueSArIGhlaWdodCxcbiAgICAgIHRoaXMucGxheWVyUG9zLnogKyBNYXRoLnNpbihiYXNlQW5nbGUpICogZGlzdFxuICAgICk7XG4gICAgLy8gS2VlcCBpbnNpZGUgYXJlbmFcbiAgICBpZiAoc3Bhd25Qb3MubGVuZ3RoKCkgPiBBUkVOQV9SQURJVVMgLSAxOCkge1xuICAgICAgc3Bhd25Qb3Muc2V0TGVuZ3RoKEFSRU5BX1JBRElVUyAtIDE4KTtcbiAgICB9XG5cbiAgICByb290LnBvc2l0aW9uLmNvcHkoc3Bhd25Qb3MpO1xuICAgIHRoaXMuc2NlbmUuYWRkKHJvb3QpO1xuXG4gICAgY29uc3QgaHAgPSBpc0NvbW1hbmRlciA/IDE0NSArICh0aGlzLndhdmUgLSAxKSAqIDE4IDogNDIgKyAodGhpcy53YXZlIC0gMSkgKiA2O1xuICAgIHRoaXMuZW5lbWllcy5wdXNoKHtcbiAgICAgIGlkOiB0aGlzLm5leHRFbmVteUlkKyssXG4gICAgICBraW5kLFxuICAgICAgbWVzaDogcm9vdCxcbiAgICAgIHBvczogc3Bhd25Qb3MsXG4gICAgICB2ZWw6IG5ldyBUSFJFRS5WZWN0b3IzKCksXG4gICAgICBocCxcbiAgICAgIG1heEhwOiBocCxcbiAgICAgIHJhZGl1czogaXNDb21tYW5kZXIgPyAzLjAgOiAyLjE1LFxuICAgICAgb3JiaXRBbmdsZTogTWF0aC5yYW5kb20oKSAqIE1hdGguUEkgKiAyLFxuICAgICAgb3JiaXREaXI6IE1hdGgucmFuZG9tKCkgPiAwLjUgPyAxIDogLTEsXG4gICAgICB2ZXJ0aWNhbE9mZnNldDogKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMTQsXG4gICAgICBmaXJlQ29vbGRvd246IDAuOSArIE1hdGgucmFuZG9tKCkgKiAxLjEsXG4gICAgICBoaXRGbGFzaDogMCxcbiAgICAgIGRhc2hTdGF0ZTogJ29yYml0JyxcbiAgICAgIGRhc2hUaW1lcjogMy4yICsgTWF0aC5yYW5kb20oKSAqIDIuMCxcbiAgICAgIGRhc2hEaXI6IG5ldyBUSFJFRS5WZWN0b3IzKDAsIDAsIC0xKSxcbiAgICAgIGNoYXJnZU1hdGVyaWFscyxcbiAgICB9KTtcblxuICAgIGlmIChpc0NvbW1hbmRlcikge1xuICAgICAgdGhpcy5hbGVydFRpbWVyID0gNC4yO1xuICAgICAgdGhpcy5lbEFsZXJ0QmFubmVyLmNsYXNzTGlzdC5hZGQoJ3Zpc2libGUnKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheSgnY29tbWFuZGVyX2FsZXJ0JywgMC43MiwgMC4wMik7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHN0ZXAoZHQ6IG51bWJlcik6IHZvaWQge1xuICAgIGlmICh0aGlzLnBhdXNlZCkgcmV0dXJuO1xuICAgIHRoaXMuZWxhcHNlZCArPSBkdDtcblxuICAgIGlmICh0aGlzLnNjcmVlbiA9PT0gJ3RpdGxlJykge1xuICAgICAgdGhpcy53b3JsZC51cGRhdGUoZHQsIHRoaXMucGxheWVyUG9zKTtcbiAgICAgIHRoaXMudXBkYXRlVGl0bGVDYW1lcmEoZHQpO1xuICAgICAgdGhpcy5yZW5kZXJIdWRPdmVybGF5KCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuc2NyZWVuID09PSAnZ2FtZW92ZXInKSB7XG4gICAgICB0aGlzLndvcmxkLnVwZGF0ZShkdCwgdGhpcy5wbGF5ZXJQb3MpO1xuICAgICAgdGhpcy52ZngudXBkYXRlKGR0LCB0aGlzLmNhbWVyYS5wb3NpdGlvbik7XG4gICAgICB0aGlzLnVwZGF0ZVRpdGxlQ2FtZXJhKGR0ICogMC41KTtcbiAgICAgIHRoaXMucmVuZGVySHVkT3ZlcmxheSgpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIEFjdGl2ZSBHYW1lcGxheSBTdGVwXG4gICAgY29uc3QgaW5wID0gdGhpcy5pbnB1dC5zYW1wbGUoZHQpO1xuXG4gICAgLy8gMS4gVXBkYXRlIHNlcGFyYXRlIGFpbSByb3RhdGlvbiAoeWF3L3BpdGNoKVxuICAgIHRoaXMuYWltWWF3ICs9IGlucC5sb29rWDtcbiAgICB0aGlzLmFpbVBpdGNoID0gTWF0aC5tYXgoLTEuMTIsIE1hdGgubWluKDEuMTIsIHRoaXMuYWltUGl0Y2ggKyBpbnAubG9va1kpKTtcblxuICAgIC8vIEFpbSBiYXNpcyB2ZWN0b3JzXG4gICAgdGhpcy50bXBFdWxlci5zZXQodGhpcy5haW1QaXRjaCwgdGhpcy5haW1ZYXcsIDAsICdZWFonKTtcbiAgICBjb25zdCBhaW1RdWF0ID0gdGhpcy50bXBRdWF0LnNldEZyb21FdWxlcih0aGlzLnRtcEV1bGVyKTtcbiAgICBjb25zdCBhaW1Gb3J3YXJkID0gdGhpcy50bXBWZWNBLnNldCgwLCAwLCAtMSkuYXBwbHlRdWF0ZXJuaW9uKGFpbVF1YXQpLm5vcm1hbGl6ZSgpO1xuICAgIGNvbnN0IGFpbVJpZ2h0ID0gdGhpcy50bXBWZWNCLnNldCgxLCAwLCAwKS5hcHBseVF1YXRlcm5pb24oYWltUXVhdCkubm9ybWFsaXplKCk7XG4gICAgY29uc3Qgd29ybGRVcCA9IHRoaXMudG1wVmVjQy5zZXQoMCwgMSwgMCk7XG5cbiAgICAvLyAyLiBUaHJ1c3RlciBCb29zdCB0cmlnZ2VyXG4gICAgaWYgKHRoaXMuYm9vc3RDb29sZG93biA+IDApIHRoaXMuYm9vc3RDb29sZG93biA9IE1hdGgubWF4KDAsIHRoaXMuYm9vc3RDb29sZG93biAtIGR0KTtcbiAgICBpZiAodGhpcy5ib29zdEFjdGl2ZVRpbWVyID4gMCkgdGhpcy5ib29zdEFjdGl2ZVRpbWVyID0gTWF0aC5tYXgoMCwgdGhpcy5ib29zdEFjdGl2ZVRpbWVyIC0gZHQpO1xuXG4gICAgaWYgKGlucC5ib29zdFByZXNzZWQgJiYgdGhpcy5ib29zdENvb2xkb3duIDw9IDAgJiYgdGhpcy5wbGF5ZXJCb29zdCA+PSAyOCkge1xuICAgICAgdGhpcy5wbGF5ZXJCb29zdCA9IE1hdGgubWF4KDAsIHRoaXMucGxheWVyQm9vc3QgLSAzMCk7XG4gICAgICB0aGlzLmJvb3N0QWN0aXZlVGltZXIgPSAwLjM0O1xuICAgICAgdGhpcy5ib29zdENvb2xkb3duID0gMC40NTtcbiAgICAgIHRoaXMuaW52dWxuVGltZXIgPSBNYXRoLm1heCh0aGlzLmludnVsblRpbWVyLCAwLjI4KTtcblxuICAgICAgY29uc3QgYm9vc3REaXIgPSBuZXcgVEhSRUUuVmVjdG9yMygpO1xuICAgICAgYm9vc3REaXIuYWRkU2NhbGVkVmVjdG9yKGFpbUZvcndhcmQsIGlucC5mb3J3YXJkKTtcbiAgICAgIGJvb3N0RGlyLmFkZFNjYWxlZFZlY3RvcihhaW1SaWdodCwgaW5wLnJpZ2h0KTtcbiAgICAgIGJvb3N0RGlyLmFkZFNjYWxlZFZlY3Rvcih3b3JsZFVwLCBpbnAudXApO1xuICAgICAgaWYgKGJvb3N0RGlyLmxlbmd0aFNxKCkgPCAwLjAxKSB7XG4gICAgICAgIGJvb3N0RGlyLmNvcHkoYWltRm9yd2FyZCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBib29zdERpci5ub3JtYWxpemUoKTtcbiAgICAgIH1cbiAgICAgIHRoaXMucGxheWVyVmVsLmNvcHkoYm9vc3REaXIubXVsdGlwbHlTY2FsYXIoNjQpKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheSgnYm9vc3QnLCAwLjY1LCAwLjA4KTtcbiAgICB9IGVsc2UgaWYgKHRoaXMuYm9vc3RBY3RpdmVUaW1lciA8PSAwKSB7XG4gICAgICB0aGlzLnBsYXllckJvb3N0ID0gTWF0aC5taW4oMTAwLCB0aGlzLnBsYXllckJvb3N0ICsgZHQgKiAyMik7XG4gICAgfVxuXG4gICAgLy8gMy4gM0QgU3BhY2UgTW92ZW1lbnQgQWNjZWxlcmF0aW9uICYgRGFtcGluZ1xuICAgIGNvbnN0IGFjY2VsID0gdGhpcy5ib29zdEFjdGl2ZVRpbWVyID4gMCA/IDQ4IDogODg7XG4gICAgY29uc3Qgd2lzaERpciA9IG5ldyBUSFJFRS5WZWN0b3IzKCk7XG4gICAgd2lzaERpci5hZGRTY2FsZWRWZWN0b3IoYWltRm9yd2FyZCwgaW5wLmZvcndhcmQpO1xuICAgIHdpc2hEaXIuYWRkU2NhbGVkVmVjdG9yKGFpbVJpZ2h0LCBpbnAucmlnaHQpO1xuICAgIHdpc2hEaXIuYWRkU2NhbGVkVmVjdG9yKHdvcmxkVXAsIGlucC51cCk7XG4gICAgaWYgKHdpc2hEaXIubGVuZ3RoU3EoKSA+IDEpIHdpc2hEaXIubm9ybWFsaXplKCk7XG5cbiAgICB0aGlzLnBsYXllclZlbC5hZGRTY2FsZWRWZWN0b3Iod2lzaERpciwgYWNjZWwgKiBkdCk7XG4gICAgY29uc3QgZHJhZyA9IHRoaXMuYm9vc3RBY3RpdmVUaW1lciA+IDAgPyAxLjggOiAzLjI7XG4gICAgdGhpcy5wbGF5ZXJWZWwubXVsdGlwbHlTY2FsYXIoTWF0aC5tYXgoMCwgMSAtIGRyYWcgKiBkdCkpO1xuXG4gICAgY29uc3QgbWF4U3BlZWQgPSB0aGlzLmJvb3N0QWN0aXZlVGltZXIgPiAwID8gNzAgOiAzNDtcbiAgICBpZiAodGhpcy5wbGF5ZXJWZWwubGVuZ3RoKCkgPiBtYXhTcGVlZCkge1xuICAgICAgdGhpcy5wbGF5ZXJWZWwuc2V0TGVuZ3RoKG1heFNwZWVkKTtcbiAgICB9XG5cbiAgICB0aGlzLnBsYXllclBvcy5hZGRTY2FsZWRWZWN0b3IodGhpcy5wbGF5ZXJWZWwsIGR0KTtcblxuICAgIC8vIFNvZnQgc3BoZXJpY2FsIG9yYml0YWwgYm91bmRhcnlcbiAgICBjb25zdCBkaXN0RnJvbU9yaWdpbiA9IHRoaXMucGxheWVyUG9zLmxlbmd0aCgpO1xuICAgIGlmIChkaXN0RnJvbU9yaWdpbiA+IEFSRU5BX1JBRElVUykge1xuICAgICAgdGhpcy5wbGF5ZXJQb3Muc2V0TGVuZ3RoKEFSRU5BX1JBRElVUyk7XG4gICAgICBjb25zdCBpbndhcmQgPSB0aGlzLnBsYXllclBvcy5jbG9uZSgpLm5vcm1hbGl6ZSgpLm5lZ2F0ZSgpO1xuICAgICAgdGhpcy5wbGF5ZXJWZWwuYWRkU2NhbGVkVmVjdG9yKGlud2FyZCwgMTggKiBkdCk7XG4gICAgfVxuXG4gICAgLy8gT2JzdGFjbGUgcHVzaC1vdXQgKGFzdGVyb2lkcyAmIGRlcmVsaWN0IGh1bGtzKVxuICAgIGZvciAoY29uc3Qgb2JzIG9mIHRoaXMud29ybGQub2JzdGFjbGVzKSB7XG4gICAgICBjb25zdCBkZWx0YSA9IHRoaXMucGxheWVyUG9zLmNsb25lKCkuc3ViKG9icy5jZW50ZXIpO1xuICAgICAgY29uc3QgbWluRGlzdCA9IG9icy5yYWRpdXMgKyBQTEFZRVJfUkFESVVTO1xuICAgICAgY29uc3QgZFNxID0gZGVsdGEubGVuZ3RoU3EoKTtcbiAgICAgIGlmIChkU3EgPCBtaW5EaXN0ICogbWluRGlzdCAmJiBkU3EgPiAwLjAwMDEpIHtcbiAgICAgICAgY29uc3QgZCA9IE1hdGguc3FydChkU3EpO1xuICAgICAgICBkZWx0YS5kaXZpZGVTY2FsYXIoZCk7XG4gICAgICAgIHRoaXMucGxheWVyUG9zLmNvcHkob2JzLmNlbnRlcikuYWRkU2NhbGVkVmVjdG9yKGRlbHRhLCBtaW5EaXN0KTtcbiAgICAgICAgY29uc3Qgdm4gPSB0aGlzLnBsYXllclZlbC5kb3QoZGVsdGEpO1xuICAgICAgICBpZiAodm4gPCAwKSB7XG4gICAgICAgICAgdGhpcy5wbGF5ZXJWZWwuYWRkU2NhbGVkVmVjdG9yKGRlbHRhLCAtdm4gKiAxLjI1KTtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDQuIFNtb290aGx5IHJvdGF0ZSBtZWNoYSB0b3dhcmQgM0QgYWltIGRpcmVjdGlvbiArIGR5bmFtaWMgZmxpZ2h0IGJhbmtpbmdcbiAgICB0aGlzLnBsYXllclF1YXQuc2xlcnAoYWltUXVhdCwgTWF0aC5taW4oMSwgZHQgKiAxMS41KSk7XG4gICAgdGhpcy5wbGF5ZXJSb290LnBvc2l0aW9uLmNvcHkodGhpcy5wbGF5ZXJQb3MpO1xuICAgIHRoaXMucGxheWVyUm9vdC5xdWF0ZXJuaW9uLmNvcHkodGhpcy5wbGF5ZXJRdWF0KTtcblxuICAgIGNvbnN0IHRhcmdldEJhbmsgPSAtaW5wLnJpZ2h0ICogMC4yODtcbiAgICBjb25zdCB0YXJnZXRQaXRjaFRpbHQgPSAtaW5wLmZvcndhcmQgKiAwLjE2O1xuICAgIHRoaXMucGxheWVyVmlzdWFsLnJvdGF0aW9uLnogKz0gKHRhcmdldEJhbmsgLSB0aGlzLnBsYXllclZpc3VhbC5yb3RhdGlvbi56KSAqIE1hdGgubWluKDEsIGR0ICogOCk7XG4gICAgdGhpcy5wbGF5ZXJWaXN1YWwucm90YXRpb24ueCArPSAodGFyZ2V0UGl0Y2hUaWx0IC0gdGhpcy5wbGF5ZXJWaXN1YWwucm90YXRpb24ueCkgKiBNYXRoLm1pbigxLCBkdCAqIDgpO1xuICAgIHRoaXMucmVjb2lsT2Zmc2V0ICo9IE1hdGgubWF4KDAsIDEgLSBkdCAqIDE2KTtcbiAgICB0aGlzLnBsYXllclZpc3VhbC5wb3NpdGlvbi56ID0gdGhpcy5yZWNvaWxPZmZzZXQ7XG5cbiAgICAvLyBUaHJ1c3RlciBub3p6bGUgZmxhcmUgJiBib29zdCBwYXJ0aWNsZXNcbiAgICBjb25zdCBzcGVlZFJhdGlvID0gTWF0aC5taW4oMSwgdGhpcy5wbGF5ZXJWZWwubGVuZ3RoKCkgLyAzNik7XG4gICAgY29uc3QgdGhydXN0ZXJTY2FsZSA9IHRoaXMuYm9vc3RBY3RpdmVUaW1lciA+IDAgPyAyLjQgOiAwLjg1ICsgc3BlZWRSYXRpbyAqIDAuOTtcbiAgICBmb3IgKGNvbnN0IHQgb2YgdGhpcy5wbGF5ZXJUaHJ1c3RlcnMpIHtcbiAgICAgIHQuc2NhbGUuc2V0KDEsIHRocnVzdGVyU2NhbGUsIDEpO1xuICAgIH1cbiAgICBpZiAodGhpcy5ib29zdEFjdGl2ZVRpbWVyID4gMCkge1xuICAgICAgY29uc3QgYmFja1dvcmxkID0gbmV3IFRIUkVFLlZlY3RvcjMoMCwgMCwgMSkuYXBwbHlRdWF0ZXJuaW9uKHRoaXMucGxheWVyUXVhdCk7XG4gICAgICBjb25zdCBleGhhdXN0UG9zID0gdGhpcy5wbGF5ZXJQb3MuY2xvbmUoKS5hZGRTY2FsZWRWZWN0b3IoYmFja1dvcmxkLCAxLjQpO1xuICAgICAgdGhpcy52Znguc3Bhd25Cb29zdFRyYWlsKGV4aGF1c3RQb3MsIGJhY2tXb3JsZCk7XG4gICAgfVxuXG4gICAgLy8gNS4gVXBkYXRlIFRoaXJkLVBlcnNvbiBDYW1lcmEgYmVmb3JlIGZpcmluZyBzbyByZXRpY2xlIHJheSBpcyBleGFjdFxuICAgIHRoaXMudXBkYXRlQ2FtZXJhKGR0KTtcblxuICAgIC8vIDYuIFBhcnRpY2xlIFNwcmF5IEJsYXN0ZXIgRmlyaW5nXG4gICAgaWYgKHRoaXMuZmlyZUNvb2xkb3duID4gMCkgdGhpcy5maXJlQ29vbGRvd24gPSBNYXRoLm1heCgwLCB0aGlzLmZpcmVDb29sZG93biAtIGR0KTtcbiAgICBpZiAoaW5wLmZpcmluZyAmJiB0aGlzLmZpcmVDb29sZG93biA8PSAwKSB7XG4gICAgICB0aGlzLmZpcmVQbGF5ZXJCbGFzdGVyKCk7XG4gICAgICB0aGlzLmZpcmVDb29sZG93biA9IDAuMTM1O1xuICAgIH1cblxuICAgIC8vIDcuIFVwZGF0ZSBFbmVtaWVzLCBWRlgsIENvbGxpc2lvbnMsIFdhdmVzXG4gICAgdGhpcy51cGRhdGVFbmVtaWVzKGR0KTtcbiAgICB0aGlzLnZmeC51cGRhdGUoZHQsIHRoaXMuY2FtZXJhLnBvc2l0aW9uKTtcbiAgICB0aGlzLmNoZWNrQ29sbGlzaW9ucygpO1xuICAgIHRoaXMud29ybGQudXBkYXRlKGR0LCB0aGlzLnBsYXllclBvcyk7XG5cbiAgICAvLyBXYXZlIHByb2dyZXNzaW9uXG4gICAgaWYgKHRoaXMuZW5lbWllcy5sZW5ndGggPT09IDApIHtcbiAgICAgIHRoaXMud2F2ZUNsZWFyRGVsYXkgKz0gZHQ7XG4gICAgICBpZiAodGhpcy53YXZlQ2xlYXJEZWxheSA+PSAxLjYpIHtcbiAgICAgICAgdGhpcy53YXZlQ2xlYXJEZWxheSA9IDA7XG4gICAgICAgIHRoaXMud2F2ZSArPSAxO1xuICAgICAgICB0aGlzLnBsYXllckhwID0gTWF0aC5taW4oUExBWUVSX01BWF9IUCwgdGhpcy5wbGF5ZXJIcCArIDE4KTtcbiAgICAgICAgdGhpcy5zcGF3bldhdmUodGhpcy53YXZlKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyBUaW1lcnMgJiBIVUQgZmVlZGJhY2tcbiAgICBpZiAodGhpcy5pbnZ1bG5UaW1lciA+IDApIHRoaXMuaW52dWxuVGltZXIgPSBNYXRoLm1heCgwLCB0aGlzLmludnVsblRpbWVyIC0gZHQpO1xuICAgIGlmICh0aGlzLmhpdG1hcmtlclRpbWVyID4gMCkge1xuICAgICAgdGhpcy5oaXRtYXJrZXJUaW1lciA9IE1hdGgubWF4KDAsIHRoaXMuaGl0bWFya2VyVGltZXIgLSBkdCk7XG4gICAgICB0aGlzLmVsUmV0aWNsZS5jbGFzc0xpc3QudG9nZ2xlKCdoaXQnLCB0aGlzLmhpdG1hcmtlclRpbWVyID4gMCk7XG4gICAgfVxuICAgIGlmICh0aGlzLmRhbWFnZUZsYXNoID4gMCkge1xuICAgICAgdGhpcy5kYW1hZ2VGbGFzaCA9IE1hdGgubWF4KDAsIHRoaXMuZGFtYWdlRmxhc2ggLSBkdCAqIDIuNCk7XG4gICAgICB0aGlzLmVsRGFtYWdlVmlnbmV0dGUuc3R5bGUub3BhY2l0eSA9IFN0cmluZyh0aGlzLmRhbWFnZUZsYXNoKTtcbiAgICB9XG4gICAgaWYgKHRoaXMuY2FtZXJhU2hha2UgPiAwKSB7XG4gICAgICB0aGlzLmNhbWVyYVNoYWtlID0gTWF0aC5tYXgoMCwgdGhpcy5jYW1lcmFTaGFrZSAtIGR0ICogMy41KTtcbiAgICB9XG4gICAgaWYgKHRoaXMuYWxlcnRUaW1lciA+IDApIHtcbiAgICAgIHRoaXMuYWxlcnRUaW1lciAtPSBkdDtcbiAgICAgIGlmICh0aGlzLmFsZXJ0VGltZXIgPD0gMCkge1xuICAgICAgICB0aGlzLmVsQWxlcnRCYW5uZXIuY2xhc3NMaXN0LnJlbW92ZSgndmlzaWJsZScpO1xuICAgICAgfVxuICAgIH1cblxuICAgIHRoaXMuZWxBaW1IaW50LnN0eWxlLm9wYWNpdHkgPSBpbnAucG9pbnRlckxvY2tlZCA/ICcwJyA6ICcwLjknO1xuICAgIHRoaXMuc3luY0h1ZERvbSgpO1xuICAgIHRoaXMucmVuZGVySHVkT3ZlcmxheSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBmaXJlUGxheWVyQmxhc3RlcigpOiB2b2lkIHtcbiAgICAvLyBDb21wdXRlIGV4YWN0IDNEIGFpbSBwb2ludCBhbG9uZyBjZW50ZXIgY2FtZXJhIHJheVxuICAgIGNvbnN0IGNhbURpciA9IG5ldyBUSFJFRS5WZWN0b3IzKDAsIDAsIC0xKS5hcHBseVF1YXRlcm5pb24odGhpcy5jYW1lcmEucXVhdGVybmlvbikubm9ybWFsaXplKCk7XG4gICAgY29uc3QgYWltUG9pbnQgPSB0aGlzLmNhbWVyYS5wb3NpdGlvbi5jbG9uZSgpLmFkZFNjYWxlZFZlY3RvcihjYW1EaXIsIDE1MCk7XG5cbiAgICAvLyBTb2Z0IGFpbS1hc3Npc3QgbG9jayBvbnRvIGFueSBlbmVteSBkaXJlY3RseSB1bmRlciBjZW50ZXIgcmV0aWNsZSBjb25lXG4gICAgbGV0IGJlc3REb3QgPSAwLjk5MjtcbiAgICBmb3IgKGNvbnN0IGUgb2YgdGhpcy5lbmVtaWVzKSB7XG4gICAgICBjb25zdCB0b0UgPSBlLnBvcy5jbG9uZSgpLnN1Yih0aGlzLmNhbWVyYS5wb3NpdGlvbik7XG4gICAgICBjb25zdCBkaXN0ID0gdG9FLmxlbmd0aCgpO1xuICAgICAgaWYgKGRpc3QgPCA0IHx8IGRpc3QgPiAxODApIGNvbnRpbnVlO1xuICAgICAgY29uc3QgZG90ID0gdG9FLmRpdmlkZVNjYWxhcihkaXN0KS5kb3QoY2FtRGlyKTtcbiAgICAgIGlmIChkb3QgPiBiZXN0RG90KSB7XG4gICAgICAgIGJlc3REb3QgPSBkb3Q7XG4gICAgICAgIGFpbVBvaW50LmNvcHkoZS5wb3MpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIE11enpsZSBwb3NpdGlvbiBpbiB3b3JsZCBzcGFjZSAocmlnaHQgaGFuZCBibGFzdGVyKVxuICAgIGNvbnN0IG11enpsZUxvY2FsID0gbmV3IFRIUkVFLlZlY3RvcjMoMC44NSwgMC4yNSwgLTEuNjUpO1xuICAgIGNvbnN0IG11enpsZVdvcmxkID0gbXV6emxlTG9jYWwuYXBwbHlRdWF0ZXJuaW9uKHRoaXMucGxheWVyUXVhdCkuYWRkKHRoaXMucGxheWVyUG9zKTtcbiAgICBjb25zdCBzaG9vdERpciA9IGFpbVBvaW50LnN1YihtdXp6bGVXb3JsZCkubm9ybWFsaXplKCk7XG5cbiAgICAvLyBTdWJ0bGUgUGFydGljbGUgU3ByYXkgQmxhc3RlciBzcHJlYWRcbiAgICBzaG9vdERpci54ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDAuMDE2O1xuICAgIHNob290RGlyLnkgKz0gKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wMTY7XG4gICAgc2hvb3REaXIueiArPSAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxNjtcbiAgICBzaG9vdERpci5ub3JtYWxpemUoKTtcblxuICAgIHRoaXMudmZ4LnNwYXduUHJvamVjdGlsZSh7XG4gICAgICBvcmlnaW46IG11enpsZVdvcmxkLFxuICAgICAgZGlyZWN0aW9uOiBzaG9vdERpcixcbiAgICAgIHNwZWVkOiAxNDUsXG4gICAgICBmcm9tUGxheWVyOiB0cnVlLFxuICAgICAgZGFtYWdlOiAxNixcbiAgICAgIGtpbmQ6ICdwbGF5ZXInLFxuICAgIH0pO1xuXG4gICAgdGhpcy5yZWNvaWxPZmZzZXQgPSAwLjIyO1xuICAgIHRoaXMuYXVkaW8ucGxheSgnYmxhc3RlcicsIDAuNDIsIDAuMDgpO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVFbmVtaWVzKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICBmb3IgKGNvbnN0IGUgb2YgdGhpcy5lbmVtaWVzKSB7XG4gICAgICBjb25zdCB0b1BsYXllciA9IHRoaXMucGxheWVyUG9zLmNsb25lKCkuc3ViKGUucG9zKTtcbiAgICAgIGNvbnN0IGRpc3QgPSBNYXRoLm1heCgwLjAxLCB0b1BsYXllci5sZW5ndGgoKSk7XG4gICAgICBjb25zdCBkaXJUb1BsYXllciA9IHRvUGxheWVyLmNsb25lKCkuZGl2aWRlU2NhbGFyKGRpc3QpO1xuXG4gICAgICBpZiAoZS5raW5kID09PSAnY29tbWFuZGVyJykge1xuICAgICAgICB0aGlzLnVwZGF0ZUNvbW1hbmRlckFpKGUsIGR0LCBkaXN0LCBkaXJUb1BsYXllcik7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnVwZGF0ZVNjb3V0QWkoZSwgZHQsIGRpc3QsIGRpclRvUGxheWVyKTtcbiAgICAgIH1cblxuICAgICAgLy8gU29mdCBvYnN0YWNsZSBhdm9pZGFuY2UgZm9yIGVuZW1pZXNcbiAgICAgIGZvciAoY29uc3Qgb2JzIG9mIHRoaXMud29ybGQub2JzdGFjbGVzKSB7XG4gICAgICAgIGNvbnN0IGRpZmYgPSBlLnBvcy5jbG9uZSgpLnN1YihvYnMuY2VudGVyKTtcbiAgICAgICAgY29uc3QgbWluRCA9IG9icy5yYWRpdXMgKyBlLnJhZGl1cyArIDEuNTtcbiAgICAgICAgY29uc3QgZFNxID0gZGlmZi5sZW5ndGhTcSgpO1xuICAgICAgICBpZiAoZFNxIDwgbWluRCAqIG1pbkQgJiYgZFNxID4gMC4wMDEpIHtcbiAgICAgICAgICBkaWZmLm5vcm1hbGl6ZSgpO1xuICAgICAgICAgIGUucG9zLmNvcHkob2JzLmNlbnRlcikuYWRkU2NhbGVkVmVjdG9yKGRpZmYsIG1pbkQpO1xuICAgICAgICAgIGUudmVsLmFkZFNjYWxlZFZlY3RvcihkaWZmLCAxNCAqIGR0KTtcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICBlLnBvcy5hZGRTY2FsZWRWZWN0b3IoZS52ZWwsIGR0KTtcbiAgICAgIGlmIChlLnBvcy5sZW5ndGgoKSA+IEFSRU5BX1JBRElVUyArIDgpIHtcbiAgICAgICAgZS5wb3Muc2V0TGVuZ3RoKEFSRU5BX1JBRElVUyArIDgpO1xuICAgICAgfVxuICAgICAgZS5tZXNoLnBvc2l0aW9uLmNvcHkoZS5wb3MpO1xuXG4gICAgICAvLyBGYWNlIHBsYXllciBzbW9vdGhseSAob3IgZGFzaCBkaXJlY3Rpb24gd2hpbGUgY2hhcmdpbmcpXG4gICAgICBjb25zdCBsb29rRGlyID0gZS5kYXNoU3RhdGUgPT09ICdkYXNoJyA/IGUuZGFzaERpciA6IGRpclRvUGxheWVyO1xuICAgICAgdGhpcy50bXBNYXQ0Lmxvb2tBdChlLnBvcywgZS5wb3MuY2xvbmUoKS5hZGQobG9va0RpciksIG5ldyBUSFJFRS5WZWN0b3IzKDAsIDEsIDApKTtcbiAgICAgIGNvbnN0IHRhcmdldFEgPSBuZXcgVEhSRUUuUXVhdGVybmlvbigpLnNldEZyb21Sb3RhdGlvbk1hdHJpeCh0aGlzLnRtcE1hdDQpO1xuICAgICAgZS5tZXNoLnF1YXRlcm5pb24uc2xlcnAodGFyZ2V0USwgTWF0aC5taW4oMSwgZHQgKiA2LjUpKTtcblxuICAgICAgLy8gSGl0IGZsYXNoIHZpc3VhbCBmZWVkYmFja1xuICAgICAgaWYgKGUuaGl0Rmxhc2ggPiAwKSB7XG4gICAgICAgIGUuaGl0Rmxhc2ggPSBNYXRoLm1heCgwLCBlLmhpdEZsYXNoIC0gZHQgKiA2KTtcbiAgICAgICAgY29uc3QgcyA9IDEgKyBlLmhpdEZsYXNoICogMC4wODtcbiAgICAgICAgZS5tZXNoLnNjYWxlLnNldFNjYWxhcihzKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGUubWVzaC5zY2FsZS5zZXRTY2FsYXIoMSk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVTY291dEFpKGU6IEVuZW15VW5pdCwgZHQ6IG51bWJlciwgZGlzdDogbnVtYmVyLCBkaXJUb1BsYXllcjogVEhSRUUuVmVjdG9yMyk6IHZvaWQge1xuICAgIGUub3JiaXRBbmdsZSArPSBkdCAqIDAuNzIgKiBlLm9yYml0RGlyO1xuICAgIGNvbnN0IGlkZWFsRGlzdCA9IDM0O1xuICAgIGNvbnN0IHRhcmdldE9mZnNldCA9IG5ldyBUSFJFRS5WZWN0b3IzKFxuICAgICAgTWF0aC5jb3MoZS5vcmJpdEFuZ2xlKSAqIGlkZWFsRGlzdCxcbiAgICAgIGUudmVydGljYWxPZmZzZXQgKyBNYXRoLnNpbih0aGlzLmVsYXBzZWQgKiAxLjQgKyBlLmlkKSAqIDYsXG4gICAgICBNYXRoLnNpbihlLm9yYml0QW5nbGUpICogaWRlYWxEaXN0XG4gICAgKTtcbiAgICBjb25zdCBkZXNpcmVkUG9zID0gdGhpcy5wbGF5ZXJQb3MuY2xvbmUoKS5hZGQodGFyZ2V0T2Zmc2V0KTtcbiAgICBjb25zdCBkZXNpcmVkVmVsID0gZGVzaXJlZFBvcy5zdWIoZS5wb3MpLmNsYW1wTGVuZ3RoKDAsIDIxKTtcbiAgICBlLnZlbC5sZXJwKGRlc2lyZWRWZWwsIE1hdGgubWluKDEsIGR0ICogMi42KSk7XG5cbiAgICAvLyBGaXJlIHJlcGVhdGVyIGJ1cnN0cyB3aGVuIHdpdGhpbiBjb21iYXQgcmFuZ2VcbiAgICBlLmZpcmVDb29sZG93biAtPSBkdDtcbiAgICBpZiAoZS5maXJlQ29vbGRvd24gPD0gMCAmJiBkaXN0IDwgMTA1KSB7XG4gICAgICBjb25zdCBsZWFkUG9zID0gdGhpcy5wbGF5ZXJQb3MuY2xvbmUoKS5hZGRTY2FsZWRWZWN0b3IodGhpcy5wbGF5ZXJWZWwsIE1hdGgubWluKDAuNDUsIGRpc3QgLyA5NSkpO1xuICAgICAgY29uc3QgYWltRGlyID0gbGVhZFBvcy5zdWIoZS5wb3MpLm5vcm1hbGl6ZSgpO1xuICAgICAgYWltRGlyLnggKz0gKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wNztcbiAgICAgIGFpbURpci55ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDAuMDc7XG4gICAgICBhaW1EaXIueiArPSAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjA3O1xuICAgICAgYWltRGlyLm5vcm1hbGl6ZSgpO1xuXG4gICAgICB0aGlzLnZmeC5zcGF3blByb2plY3RpbGUoe1xuICAgICAgICBvcmlnaW46IGUucG9zLmNsb25lKCkuYWRkU2NhbGVkVmVjdG9yKGRpclRvUGxheWVyLCAyLjIpLFxuICAgICAgICBkaXJlY3Rpb246IGFpbURpcixcbiAgICAgICAgc3BlZWQ6IDY4LFxuICAgICAgICBmcm9tUGxheWVyOiBmYWxzZSxcbiAgICAgICAgZGFtYWdlOiA5LFxuICAgICAgICBraW5kOiAnc2NvdXQnLFxuICAgICAgfSk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXkoJ2VuZW15X2ZpcmUnLCAwLjI4LCAwLjEpO1xuICAgICAgZS5maXJlQ29vbGRvd24gPSAxLjE1ICsgTWF0aC5yYW5kb20oKSAqIDAuODU7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVDb21tYW5kZXJBaShlOiBFbmVteVVuaXQsIGR0OiBudW1iZXIsIGRpc3Q6IG51bWJlciwgZGlyVG9QbGF5ZXI6IFRIUkVFLlZlY3RvcjMpOiB2b2lkIHtcbiAgICBlLmRhc2hUaW1lciAtPSBkdDtcblxuICAgIGlmIChlLmRhc2hTdGF0ZSA9PT0gJ29yYml0Jykge1xuICAgICAgZS5vcmJpdEFuZ2xlICs9IGR0ICogMC41NSAqIGUub3JiaXREaXI7XG4gICAgICBjb25zdCBpZGVhbERpc3QgPSA0MjtcbiAgICAgIGNvbnN0IGRlc2lyZWRQb3MgPSB0aGlzLnBsYXllclBvcy5jbG9uZSgpLmFkZChcbiAgICAgICAgbmV3IFRIUkVFLlZlY3RvcjMoXG4gICAgICAgICAgTWF0aC5jb3MoZS5vcmJpdEFuZ2xlKSAqIGlkZWFsRGlzdCxcbiAgICAgICAgICBNYXRoLnNpbih0aGlzLmVsYXBzZWQgKiAxLjEgKyBlLmlkKSAqIDEwLFxuICAgICAgICAgIE1hdGguc2luKGUub3JiaXRBbmdsZSkgKiBpZGVhbERpc3RcbiAgICAgICAgKVxuICAgICAgKTtcbiAgICAgIGNvbnN0IGRlc2lyZWRWZWwgPSBkZXNpcmVkUG9zLnN1YihlLnBvcykuY2xhbXBMZW5ndGgoMCwgMjIpO1xuICAgICAgZS52ZWwubGVycChkZXNpcmVkVmVsLCBNYXRoLm1pbigxLCBkdCAqIDIuNCkpO1xuXG4gICAgICAvLyBIZWF2eSAzLWJvbHQgcGxhc21hIHNwcmVhZCB2b2xsZXlcbiAgICAgIGUuZmlyZUNvb2xkb3duIC09IGR0O1xuICAgICAgaWYgKGUuZmlyZUNvb2xkb3duIDw9IDAgJiYgZGlzdCA8IDEyMCkge1xuICAgICAgICBjb25zdCByaWdodCA9IG5ldyBUSFJFRS5WZWN0b3IzKCkuY3Jvc3NWZWN0b3JzKGRpclRvUGxheWVyLCBuZXcgVEhSRUUuVmVjdG9yMygwLCAxLCAwKSkubm9ybWFsaXplKCk7XG4gICAgICAgIGZvciAoY29uc3Qgc3ByZWFkIG9mIFstMC4wOCwgMCwgMC4wOF0pIHtcbiAgICAgICAgICBjb25zdCBzaG90RGlyID0gZGlyVG9QbGF5ZXIuY2xvbmUoKS5hZGRTY2FsZWRWZWN0b3IocmlnaHQsIHNwcmVhZCkubm9ybWFsaXplKCk7XG4gICAgICAgICAgdGhpcy52Znguc3Bhd25Qcm9qZWN0aWxlKHtcbiAgICAgICAgICAgIG9yaWdpbjogZS5wb3MuY2xvbmUoKS5hZGRTY2FsZWRWZWN0b3IoZGlyVG9QbGF5ZXIsIDMuMCksXG4gICAgICAgICAgICBkaXJlY3Rpb246IHNob3REaXIsXG4gICAgICAgICAgICBzcGVlZDogNzgsXG4gICAgICAgICAgICBmcm9tUGxheWVyOiBmYWxzZSxcbiAgICAgICAgICAgIGRhbWFnZTogMTMsXG4gICAgICAgICAgICBraW5kOiAnY29tbWFuZGVyJyxcbiAgICAgICAgICB9KTtcbiAgICAgICAgfVxuICAgICAgICB0aGlzLmF1ZGlvLnBsYXkoJ2VuZW15X2ZpcmUnLCAwLjQyLCAwLjA2KTtcbiAgICAgICAgZS5maXJlQ29vbGRvd24gPSAxLjY1O1xuICAgICAgfVxuXG4gICAgICAvLyBUcmlnZ2VyIHRlbGVncmFwaGVkIGNoYXJnZSBkYXNoIVxuICAgICAgaWYgKGUuZGFzaFRpbWVyIDw9IDAgJiYgZGlzdCA8IDk1KSB7XG4gICAgICAgIGUuZGFzaFN0YXRlID0gJ3RlbGVncmFwaCc7XG4gICAgICAgIGUuZGFzaFRpbWVyID0gMC44NTtcbiAgICAgICAgZS5kYXNoRGlyLmNvcHkoZGlyVG9QbGF5ZXIpO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXkoJ2NvbW1hbmRlcl9hbGVydCcsIDAuMzUsIDAuMTUpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoZS5kYXNoU3RhdGUgPT09ICd0ZWxlZ3JhcGgnKSB7XG4gICAgICAvLyBCcmFrZSBhbmQgZ2xvdyBicmlnaHQgbWFnZW50YSBiZWZvcmUgc3VyZ2luZyBmb3J3YXJkXG4gICAgICBlLnZlbC5tdWx0aXBseVNjYWxhcihNYXRoLm1heCgwLCAxIC0gZHQgKiA1KSk7XG4gICAgICBlLmRhc2hEaXIuY29weShkaXJUb1BsYXllcik7XG4gICAgICBmb3IgKGNvbnN0IG0gb2YgZS5jaGFyZ2VNYXRlcmlhbHMpIHtcbiAgICAgICAgbS5lbWlzc2l2ZUludGVuc2l0eSA9IDkuMDtcbiAgICAgIH1cbiAgICAgIGlmIChlLmRhc2hUaW1lciA8PSAwKSB7XG4gICAgICAgIGUuZGFzaFN0YXRlID0gJ2Rhc2gnO1xuICAgICAgICBlLmRhc2hUaW1lciA9IDAuNjg7XG4gICAgICAgIGUudmVsLmNvcHkoZS5kYXNoRGlyKS5tdWx0aXBseVNjYWxhcig3Nik7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheSgnYm9vc3QnLCAwLjU1LCAwLjA1KTtcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKGUuZGFzaFN0YXRlID09PSAnZGFzaCcpIHtcbiAgICAgIHRoaXMudmZ4LnNwYXduSGl0U3BhcmtzKGUucG9zLmNsb25lKCkuYWRkU2NhbGVkVmVjdG9yKGUuZGFzaERpciwgLTIuMiksIDIpO1xuICAgICAgLy8gUmFtbWluZyBjaGVja1xuICAgICAgaWYgKGRpc3QgPCBlLnJhZGl1cyArIFBMQVlFUl9SQURJVVMgKyAxLjIpIHtcbiAgICAgICAgdGhpcy5kYW1hZ2VQbGF5ZXIoMjAsIGUuZGFzaERpcik7XG4gICAgICAgIGUuZGFzaFN0YXRlID0gJ3JlY292ZXInO1xuICAgICAgICBlLmRhc2hUaW1lciA9IDAuOTtcbiAgICAgICAgZS52ZWwubXVsdGlwbHlTY2FsYXIoMC4yNSk7XG4gICAgICB9IGVsc2UgaWYgKGUuZGFzaFRpbWVyIDw9IDApIHtcbiAgICAgICAgZS5kYXNoU3RhdGUgPSAncmVjb3Zlcic7XG4gICAgICAgIGUuZGFzaFRpbWVyID0gMC44NTtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgLy8gUmVjb3ZlclxuICAgICAgZS52ZWwubXVsdGlwbHlTY2FsYXIoTWF0aC5tYXgoMCwgMSAtIGR0ICogMy41KSk7XG4gICAgICBmb3IgKGNvbnN0IG0gb2YgZS5jaGFyZ2VNYXRlcmlhbHMpIHtcbiAgICAgICAgbS5lbWlzc2l2ZUludGVuc2l0eSA9IDQuMjtcbiAgICAgIH1cbiAgICAgIGlmIChlLmRhc2hUaW1lciA8PSAwKSB7XG4gICAgICAgIGUuZGFzaFN0YXRlID0gJ29yYml0JztcbiAgICAgICAgZS5kYXNoVGltZXIgPSAzLjggKyBNYXRoLnJhbmRvbSgpICogMS44O1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgY2hlY2tDb2xsaXNpb25zKCk6IHZvaWQge1xuICAgIC8vIDEuIFByb2plY3RpbGVzIHZzIE9ic3RhY2xlcywgRW5lbWllcywgUGxheWVyXG4gICAgZm9yIChsZXQgaSA9IHRoaXMudmZ4LnByb2plY3RpbGVzLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCBwID0gdGhpcy52ZngucHJvamVjdGlsZXNbaV07XG4gICAgICBsZXQgaGl0ID0gZmFsc2U7XG5cbiAgICAgIC8vIE9ic3RhY2xlcyAoYXN0ZXJvaWRzICYgZGVyZWxpY3QgaHVsa3MgcHJvdmlkZSBjb3ZlcilcbiAgICAgIGZvciAoY29uc3Qgb2JzIG9mIHRoaXMud29ybGQub2JzdGFjbGVzKSB7XG4gICAgICAgIGNvbnN0IHIgPSBvYnMucmFkaXVzICsgcC5yYWRpdXM7XG4gICAgICAgIGlmIChwLnBvcy5kaXN0YW5jZVRvU3F1YXJlZChvYnMuY2VudGVyKSA8IHIgKiByKSB7XG4gICAgICAgICAgdGhpcy52Znguc3Bhd25IaXRTcGFya3MocC5wb3MsIDYpO1xuICAgICAgICAgIGhpdCA9IHRydWU7XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICAgIGlmIChoaXQpIHtcbiAgICAgICAgdGhpcy52ZngucmVtb3ZlUHJvamVjdGlsZShpKTtcbiAgICAgICAgY29udGludWU7XG4gICAgICB9XG5cbiAgICAgIGlmIChwLmZyb21QbGF5ZXIpIHtcbiAgICAgICAgZm9yIChsZXQgaiA9IHRoaXMuZW5lbWllcy5sZW5ndGggLSAxOyBqID49IDA7IGotLSkge1xuICAgICAgICAgIGNvbnN0IGUgPSB0aGlzLmVuZW1pZXNbal07XG4gICAgICAgICAgY29uc3QgaGl0UiA9IGUucmFkaXVzICsgcC5yYWRpdXMgKyAwLjQ1O1xuICAgICAgICAgIGlmIChwLnBvcy5kaXN0YW5jZVRvU3F1YXJlZChlLnBvcykgPCBoaXRSICogaGl0Uikge1xuICAgICAgICAgICAgZS5ocCAtPSBwLmRhbWFnZTtcbiAgICAgICAgICAgIGUuaGl0Rmxhc2ggPSAxLjA7XG4gICAgICAgICAgICB0aGlzLmhpdG1hcmtlclRpbWVyID0gMC4xNDtcbiAgICAgICAgICAgIHRoaXMudmZ4LnNwYXduSGl0U3BhcmtzKHAucG9zLCAxNSk7XG4gICAgICAgICAgICB0aGlzLmF1ZGlvLnBsYXkoJ2hpdF9zcGFyaycsIDAuNDUsIDAuMTIpO1xuICAgICAgICAgICAgaGl0ID0gdHJ1ZTtcblxuICAgICAgICAgICAgaWYgKGUuaHAgPD0gMCkge1xuICAgICAgICAgICAgICB0aGlzLmRlc3Ryb3lFbmVteShqKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIGJyZWFrO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfSBlbHNlIHtcbiAgICAgICAgY29uc3QgaGl0UiA9IFBMQVlFUl9SQURJVVMgKyBwLnJhZGl1cyArIDAuMztcbiAgICAgICAgaWYgKHAucG9zLmRpc3RhbmNlVG9TcXVhcmVkKHRoaXMucGxheWVyUG9zKSA8IGhpdFIgKiBoaXRSKSB7XG4gICAgICAgICAgdGhpcy5kYW1hZ2VQbGF5ZXIocC5kYW1hZ2UsIHAudmVsLmNsb25lKCkubm9ybWFsaXplKCkpO1xuICAgICAgICAgIGhpdCA9IHRydWU7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKGhpdCkge1xuICAgICAgICB0aGlzLnZmeC5yZW1vdmVQcm9qZWN0aWxlKGkpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIDIuIFJlcGFpciBwaWNrdXBzIHZzIFBsYXllclxuICAgIGZvciAobGV0IGkgPSB0aGlzLnZmeC5waWNrdXBzLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCBwayA9IHRoaXMudmZ4LnBpY2t1cHNbaV07XG4gICAgICBpZiAocGsucG9zLmRpc3RhbmNlVG9TcXVhcmVkKHRoaXMucGxheWVyUG9zKSA8IDQuNSAqIDQuNSkge1xuICAgICAgICB0aGlzLnBsYXllckhwID0gTWF0aC5taW4oUExBWUVSX01BWF9IUCwgdGhpcy5wbGF5ZXJIcCArIDMyKTtcbiAgICAgICAgdGhpcy52ZngucmVtb3ZlUGlja3VwKGkpO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXkoJ3BpY2t1cCcsIDAuNjUsIDAuMDQpO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZGVzdHJveUVuZW15KGluZGV4OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBlID0gdGhpcy5lbmVtaWVzW2luZGV4XTtcbiAgICBjb25zdCBpc0NvbW1hbmRlciA9IGUua2luZCA9PT0gJ2NvbW1hbmRlcic7XG5cbiAgICB0aGlzLnZmeC5zcGF3bkV4cGxvc2lvbihlLnBvcywgaXNDb21tYW5kZXIpO1xuICAgIHRoaXMuYXVkaW8ucGxheSgnZXhwbG9zaW9uJywgaXNDb21tYW5kZXIgPyAwLjg1IDogMC42MiwgMC4wOCk7XG4gICAgdGhpcy5zY2VuZS5yZW1vdmUoZS5tZXNoKTtcbiAgICB0aGlzLmVuZW1pZXMuc3BsaWNlKGluZGV4LCAxKTtcblxuICAgIGNvbnN0IHB0cyA9IGlzQ29tbWFuZGVyID8gNTAwIDogMTUwO1xuICAgIHRoaXMuc2NvcmUgKz0gcHRzO1xuICAgIGlmICh0aGlzLnNjb3JlID4gdGhpcy5oaWdoU2NvcmUpIHtcbiAgICAgIHRoaXMuaGlnaFNjb3JlID0gdGhpcy5zY29yZTtcbiAgICAgIHNhdmVIaWdoU2NvcmUodGhpcy5oaWdoU2NvcmUpO1xuICAgIH1cblxuICAgIGlmIChpc0NvbW1hbmRlcikge1xuICAgICAgdGhpcy5jb21tYW5kZXJzRGVmZWF0ZWQgKz0gMTtcbiAgICAgIHRoaXMudmZ4LnNwYXduUmVwYWlyUGlja3VwKGUucG9zKTtcbiAgICB9XG5cbiAgICAvLyBDaGVjayAxMDAwLXBvaW50IG1pbGVzdG9uZSBmb3IgRWxpdGUgSGVhdnkgQ2hhcmdlciBDb21tYW5kZXIhXG4gICAgaWYgKHRoaXMuc2NvcmUgPj0gdGhpcy5uZXh0Q29tbWFuZGVyU2NvcmUpIHtcbiAgICAgIHRoaXMubmV4dENvbW1hbmRlclNjb3JlICs9IDEwMDA7XG4gICAgICBjb25zdCBhbHJlYWR5SGFzQ29tbWFuZGVyID0gdGhpcy5lbmVtaWVzLnNvbWUoKHUpID0+IHUua2luZCA9PT0gJ2NvbW1hbmRlcicpO1xuICAgICAgaWYgKCFhbHJlYWR5SGFzQ29tbWFuZGVyKSB7XG4gICAgICAgIHRoaXMuc3Bhd25FbmVteSgnY29tbWFuZGVyJyk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBkYW1hZ2VQbGF5ZXIoYW1vdW50OiBudW1iZXIsIGtub2NrRGlyOiBUSFJFRS5WZWN0b3IzKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuaW52dWxuVGltZXIgPiAwIHx8IHRoaXMuc2NyZWVuICE9PSAncGxheWluZycpIHJldHVybjtcbiAgICB0aGlzLnBsYXllckhwID0gTWF0aC5tYXgoMCwgdGhpcy5wbGF5ZXJIcCAtIGFtb3VudCk7XG4gICAgdGhpcy5pbnZ1bG5UaW1lciA9IDAuMjI7XG4gICAgdGhpcy5kYW1hZ2VGbGFzaCA9IDAuODU7XG4gICAgdGhpcy5jYW1lcmFTaGFrZSA9IDAuNTU7XG4gICAgdGhpcy5wbGF5ZXJWZWwuYWRkU2NhbGVkVmVjdG9yKGtub2NrRGlyLCAxMCk7XG4gICAgdGhpcy52Znguc3Bhd25IaXRTcGFya3ModGhpcy5wbGF5ZXJQb3MsIDE2KTtcbiAgICB0aGlzLmF1ZGlvLnBsYXkoJ3BsYXllcl9oaXQnLCAwLjY1LCAwLjA4KTtcblxuICAgIGlmICh0aGlzLnBsYXllckhwIDw9IDApIHtcbiAgICAgIHRoaXMuZW5kR2FtZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlQ2FtZXJhKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICB0aGlzLnRtcEV1bGVyLnNldCh0aGlzLmFpbVBpdGNoLCB0aGlzLmFpbVlhdywgMCwgJ1lYWicpO1xuICAgIGNvbnN0IGFpbVF1YXQgPSB0aGlzLnRtcFF1YXQuc2V0RnJvbUV1bGVyKHRoaXMudG1wRXVsZXIpO1xuICAgIGNvbnN0IGZvcndhcmQgPSBuZXcgVEhSRUUuVmVjdG9yMygwLCAwLCAtMSkuYXBwbHlRdWF0ZXJuaW9uKGFpbVF1YXQpO1xuICAgIGNvbnN0IHJpZ2h0ID0gbmV3IFRIUkVFLlZlY3RvcjMoMSwgMCwgMCkuYXBwbHlRdWF0ZXJuaW9uKGFpbVF1YXQpO1xuICAgIGNvbnN0IHVwID0gbmV3IFRIUkVFLlZlY3RvcjMoMCwgMSwgMCkuYXBwbHlRdWF0ZXJuaW9uKGFpbVF1YXQpO1xuXG4gICAgY29uc3QgZGVzaXJlZENhbVBvcyA9IHRoaXMucGxheWVyUG9zXG4gICAgICAuY2xvbmUoKVxuICAgICAgLmFkZFNjYWxlZFZlY3Rvcihmb3J3YXJkLCAtMTAuOClcbiAgICAgIC5hZGRTY2FsZWRWZWN0b3IodXAsIDMuMSlcbiAgICAgIC5hZGRTY2FsZWRWZWN0b3IocmlnaHQsIDEuNTUpO1xuXG4gICAgY29uc3QgZGVzaXJlZExvb2sgPSB0aGlzLnBsYXllclBvc1xuICAgICAgLmNsb25lKClcbiAgICAgIC5hZGRTY2FsZWRWZWN0b3IoZm9yd2FyZCwgNjUpXG4gICAgICAuYWRkU2NhbGVkVmVjdG9yKHVwLCAxLjQpO1xuXG4gICAgY29uc3QgbGVycEZhY3RvciA9IE1hdGgubWluKDEsIGR0ICogMTIpO1xuICAgIHRoaXMuY2FtQ3VycmVudFBvcy5sZXJwKGRlc2lyZWRDYW1Qb3MsIGxlcnBGYWN0b3IpO1xuICAgIHRoaXMuY2FtTG9va1RhcmdldC5sZXJwKGRlc2lyZWRMb29rLCBNYXRoLm1pbigxLCBkdCAqIDE4KSk7XG5cbiAgICB0aGlzLmNhbWVyYS5wb3NpdGlvbi5jb3B5KHRoaXMuY2FtQ3VycmVudFBvcyk7XG4gICAgaWYgKHRoaXMuY2FtZXJhU2hha2UgPiAwKSB7XG4gICAgICB0aGlzLmNhbWVyYS5wb3NpdGlvbi54ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIHRoaXMuY2FtZXJhU2hha2UgKiAwLjk7XG4gICAgICB0aGlzLmNhbWVyYS5wb3NpdGlvbi55ICs9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIHRoaXMuY2FtZXJhU2hha2UgKiAwLjk7XG4gICAgfVxuICAgIHRoaXMuY2FtZXJhLmxvb2tBdCh0aGlzLmNhbUxvb2tUYXJnZXQpO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVUaXRsZUNhbWVyYShkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy50aXRsZU9yYml0QW5nbGUgKz0gZHQgKiAwLjIyO1xuICAgIC8vIEhlcm9pYyAzLzQgc2hvd2Nhc2Ugb2YgdGhlIE9yYml0YWwgU2VudGluZWwgb24gdGhlIGxlZnQgd2l0aCBFYXJ0aCAmIGh1bGtzIGZyYW1pbmcgdGhlIHJpZ2h0XG4gICAgY29uc3QgcmFkaXVzID0gOC40O1xuICAgIGNvbnN0IGNhbVggPSBNYXRoLnNpbih0aGlzLnRpdGxlT3JiaXRBbmdsZSkgKiByYWRpdXMgKyAyLjQ7XG4gICAgY29uc3QgY2FtWSA9IDEuNiArIE1hdGguc2luKHRoaXMudGl0bGVPcmJpdEFuZ2xlICogMC43KSAqIDAuNTU7XG4gICAgY29uc3QgY2FtWiA9IE1hdGguY29zKHRoaXMudGl0bGVPcmJpdEFuZ2xlKSAqIHJhZGl1cztcbiAgICB0aGlzLmNhbWVyYS5wb3NpdGlvbi5zZXQoY2FtWCwgY2FtWSwgY2FtWik7XG4gICAgdGhpcy5jYW1lcmEubG9va0F0KDEuNiwgMC4yLCAtMS44KTtcblxuICAgIC8vIFN1YnRsZSB6ZXJvLUcgaG92ZXIgYm9iIG9uIHRoZSBtZWNoYVxuICAgIHRoaXMucGxheWVyUm9vdC5wb3NpdGlvbi5zZXQoLTEuMywgTWF0aC5zaW4odGhpcy5lbGFwc2VkICogMS42KSAqIDAuMywgMCk7XG4gICAgdGhpcy5wbGF5ZXJSb290LnJvdGF0aW9uLnNldCgwLjA1LCAwLjQ1ICsgTWF0aC5zaW4odGhpcy5lbGFwc2VkICogMC40NSkgKiAwLjIyLCAwKTtcbiAgfVxuXG4gIHByaXZhdGUgc3luY0h1ZERvbSgpOiB2b2lkIHtcbiAgICBjb25zdCBocFBjdCA9IE1hdGgubWF4KDAsIE1hdGgucm91bmQoKHRoaXMucGxheWVySHAgLyBQTEFZRVJfTUFYX0hQKSAqIDEwMCkpO1xuICAgIHRoaXMuZWxIcEZpbGwuc3R5bGUud2lkdGggPSBgJHtocFBjdH0lYDtcbiAgICB0aGlzLmVsSHBGaWxsLmNsYXNzTGlzdC50b2dnbGUoJ2xvdycsIGhwUGN0IDw9IDMwKTtcbiAgICB0aGlzLmVsSHBUZXh0LnRleHRDb250ZW50ID0gYCR7aHBQY3R9JWA7XG5cbiAgICBjb25zdCBib29zdFBjdCA9IE1hdGgubWF4KDAsIE1hdGgucm91bmQodGhpcy5wbGF5ZXJCb29zdCkpO1xuICAgIHRoaXMuZWxCb29zdEZpbGwuc3R5bGUud2lkdGggPSBgJHtib29zdFBjdH0lYDtcbiAgICB0aGlzLmVsQm9vc3RUZXh0LnRleHRDb250ZW50ID0gYCR7Ym9vc3RQY3R9JWA7XG5cbiAgICBjb25zdCBzcGVlZCA9IE1hdGgucm91bmQodGhpcy5wbGF5ZXJWZWwubGVuZ3RoKCkgKiA2KTtcbiAgICB0aGlzLmVsU3BlZWRSZWFkb3V0LnRleHRDb250ZW50ID0gYCR7U3RyaW5nKHNwZWVkKS5wYWRTdGFydCgzLCAnMCcpfSBtL3NgO1xuXG4gICAgdGhpcy5lbFdhdmVQaWxsLnRleHRDb250ZW50ID0gYFdBVkUgJHt0aGlzLndhdmV9IFx1MjAyMiBIT1NUSUxFUyAke3RoaXMuZW5lbWllcy5sZW5ndGh9YDtcbiAgICB0aGlzLmVsU2NvcmVWYWwudGV4dENvbnRlbnQgPSBTdHJpbmcodGhpcy5zY29yZSk7XG4gICAgdGhpcy5lbEJlc3RWYWwudGV4dENvbnRlbnQgPSBgQkVTVCAke3RoaXMuaGlnaFNjb3JlfWA7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlckh1ZE92ZXJsYXkoKTogdm9pZCB7XG4gICAgY29uc3QgdyA9IHRoaXMuaHVkQ2FudmFzLndpZHRoO1xuICAgIGNvbnN0IGggPSB0aGlzLmh1ZENhbnZhcy5oZWlnaHQ7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5odWRDdHg7XG4gICAgY3R4LmNsZWFyUmVjdCgwLCAwLCB3LCBoKTtcblxuICAgIGlmICh0aGlzLnNjcmVlbiAhPT0gJ3BsYXlpbmcnKSByZXR1cm47XG5cbiAgICBjb25zdCBwcm9qID0gbmV3IFRIUkVFLlZlY3RvcjMoKTtcbiAgICBjb25zdCBjeCA9IHcgKiAwLjU7XG4gICAgY29uc3QgY3kgPSBoICogMC41O1xuXG4gICAgLy8gRHJhdyB0YXJnZXQgYnJhY2tldHMgJiBvZmYtc2NyZWVuIGRpcmVjdGlvbmFsIGNoZXZyb25zIGZvciBlbmVtaWVzXG4gICAgZm9yIChjb25zdCBlIG9mIHRoaXMuZW5lbWllcykge1xuICAgICAgcHJvai5jb3B5KGUucG9zKS5wcm9qZWN0KHRoaXMuY2FtZXJhKTtcbiAgICAgIGNvbnN0IGluRnJvbnQgPSBwcm9qLnogPCAxLjA7XG4gICAgICBsZXQgc3ggPSAocHJvai54ICogMC41ICsgMC41KSAqIHc7XG4gICAgICBsZXQgc3kgPSAoLXByb2oueSAqIDAuNSArIDAuNSkgKiBoO1xuXG4gICAgICBjb25zdCBpc0NtZCA9IGUua2luZCA9PT0gJ2NvbW1hbmRlcic7XG4gICAgICBjb25zdCBjb2xvciA9IGlzQ21kID8gJyNmZjM4NzgnIDogJyNmZmFhMTgnO1xuICAgICAgY29uc3QgZGlzdCA9IE1hdGgucm91bmQoZS5wb3MuZGlzdGFuY2VUbyh0aGlzLnBsYXllclBvcykpO1xuXG4gICAgICBjb25zdCBtYXJnaW4gPSA0MjtcbiAgICAgIGNvbnN0IG9uU2NyZWVuID0gaW5Gcm9udCAmJiBzeCA+PSBtYXJnaW4gJiYgc3ggPD0gdyAtIG1hcmdpbiAmJiBzeSA+PSBtYXJnaW4gJiYgc3kgPD0gaCAtIG1hcmdpbjtcblxuICAgICAgaWYgKG9uU2NyZWVuKSB7XG4gICAgICAgIGNvbnN0IGJveCA9IGlzQ21kID8gMjQgOiAxNztcbiAgICAgICAgY29uc3QgY29ybmVyID0gNztcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gY29sb3I7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBpc0NtZCA/IDIuMiA6IDEuNjtcblxuICAgICAgICAvLyA0IGNvcm5lciB0YXJnZXQgYnJhY2tldHNcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICAvLyBUTFxuICAgICAgICBjdHgubW92ZVRvKHN4IC0gYm94LCBzeSAtIGJveCArIGNvcm5lcik7XG4gICAgICAgIGN0eC5saW5lVG8oc3ggLSBib3gsIHN5IC0gYm94KTtcbiAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGJveCArIGNvcm5lciwgc3kgLSBib3gpO1xuICAgICAgICAvLyBUUlxuICAgICAgICBjdHgubW92ZVRvKHN4ICsgYm94IC0gY29ybmVyLCBzeSAtIGJveCk7XG4gICAgICAgIGN0eC5saW5lVG8oc3ggKyBib3gsIHN5IC0gYm94KTtcbiAgICAgICAgY3R4LmxpbmVUbyhzeCArIGJveCwgc3kgLSBib3ggKyBjb3JuZXIpO1xuICAgICAgICAvLyBCTFxuICAgICAgICBjdHgubW92ZVRvKHN4IC0gYm94LCBzeSArIGJveCAtIGNvcm5lcik7XG4gICAgICAgIGN0eC5saW5lVG8oc3ggLSBib3gsIHN5ICsgYm94KTtcbiAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGJveCArIGNvcm5lciwgc3kgKyBib3gpO1xuICAgICAgICAvLyBCUlxuICAgICAgICBjdHgubW92ZVRvKHN4ICsgYm94IC0gY29ybmVyLCBzeSArIGJveCk7XG4gICAgICAgIGN0eC5saW5lVG8oc3ggKyBib3gsIHN5ICsgYm94KTtcbiAgICAgICAgY3R4LmxpbmVUbyhzeCArIGJveCwgc3kgKyBib3ggLSBjb3JuZXIpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgLy8gRW5lbXkgSFAgYmFyIGFib3ZlIGJyYWNrZXRcbiAgICAgICAgY29uc3QgYmFyVyA9IGlzQ21kID8gNDggOiAzNDtcbiAgICAgICAgY29uc3QgYmFySCA9IDQ7XG4gICAgICAgIGNvbnN0IGhwUmF0aW8gPSBNYXRoLm1heCgwLCBlLmhwIC8gZS5tYXhIcCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgwLCAwLCAwLCAwLjY1KSc7XG4gICAgICAgIGN0eC5maWxsUmVjdChzeCAtIGJhclcgLyAyLCBzeSAtIGJveCAtIDEwLCBiYXJXLCBiYXJIKTtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9IGNvbG9yO1xuICAgICAgICBjdHguZmlsbFJlY3Qoc3ggLSBiYXJXIC8gMiwgc3kgLSBib3ggLSAxMCwgYmFyVyAqIGhwUmF0aW8sIGJhckgpO1xuXG4gICAgICAgIC8vIExhYmVsICYgZGlzdGFuY2VcbiAgICAgICAgY3R4LmZvbnQgPSAnNzAwIDExcHggQ2hha3JhUGV0Y2gsIHNhbnMtc2VyaWYnO1xuICAgICAgICBjdHgudGV4dEFsaWduID0gJ2NlbnRlcic7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjb2xvcjtcbiAgICAgICAgY3R4LmZpbGxUZXh0KGlzQ21kID8gYENNRFIgJHtkaXN0fW1gIDogYCR7ZGlzdH1tYCwgc3gsIHN5ICsgYm94ICsgMTMpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgLy8gT2ZmLXNjcmVlbiBlZGdlIGRpcmVjdGlvbmFsIGFycm93XG4gICAgICAgIGxldCBkeCA9IHN4IC0gY3g7XG4gICAgICAgIGxldCBkeSA9IHN5IC0gY3k7XG4gICAgICAgIGlmICghaW5Gcm9udCkge1xuICAgICAgICAgIGR4ID0gLWR4O1xuICAgICAgICAgIGR5ID0gLWR5O1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IGFuZ2xlID0gTWF0aC5hdGFuMihkeSwgZHgpO1xuICAgICAgICBjb25zdCByeCA9IHcgKiAwLjQzO1xuICAgICAgICBjb25zdCByeSA9IGggKiAwLjQwO1xuICAgICAgICBjb25zdCBheCA9IGN4ICsgTWF0aC5jb3MoYW5nbGUpICogcng7XG4gICAgICAgIGNvbnN0IGF5ID0gY3kgKyBNYXRoLnNpbihhbmdsZSkgKiByeTtcblxuICAgICAgICBjdHguc2F2ZSgpO1xuICAgICAgICBjdHgudHJhbnNsYXRlKGF4LCBheSk7XG4gICAgICAgIGN0eC5yb3RhdGUoYW5nbGUpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gY29sb3I7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4Lm1vdmVUbygxMCwgMCk7XG4gICAgICAgIGN0eC5saW5lVG8oLTYsIC02KTtcbiAgICAgICAgY3R4LmxpbmVUbygtMywgMCk7XG4gICAgICAgIGN0eC5saW5lVG8oLTYsIDYpO1xuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5yZXN0b3JlKCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gRHJhdyBncmVlbiBkaWFtb25kIGluZGljYXRvciBmb3IgcmVwYWlyIHBpY2t1cHNcbiAgICBmb3IgKGNvbnN0IHBrIG9mIHRoaXMudmZ4LnBpY2t1cHMpIHtcbiAgICAgIHByb2ouY29weShway5wb3MpLnByb2plY3QodGhpcy5jYW1lcmEpO1xuICAgICAgaWYgKHByb2oueiA+PSAxLjApIGNvbnRpbnVlO1xuICAgICAgY29uc3Qgc3ggPSAocHJvai54ICogMC41ICsgMC41KSAqIHc7XG4gICAgICBjb25zdCBzeSA9ICgtcHJvai55ICogMC41ICsgMC41KSAqIGg7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnIzM1ZmY5YSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gMjtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8oc3gsIHN5IC0gMTApO1xuICAgICAgY3R4LmxpbmVUbyhzeCArIDEwLCBzeSk7XG4gICAgICBjdHgubGluZVRvKHN4LCBzeSArIDEwKTtcbiAgICAgIGN0eC5saW5lVG8oc3ggLSAxMCwgc3kpO1xuICAgICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH1cbiAgfVxufVxuIiwgImV4cG9ydCB0eXBlIFNmeEtleSA9XG4gIHwgJ2JsYXN0ZXInXG4gIHwgJ2VuZW15X2ZpcmUnXG4gIHwgJ2hpdF9zcGFyaydcbiAgfCAnYm9vc3QnXG4gIHwgJ2V4cGxvc2lvbidcbiAgfCAnY29tbWFuZGVyX2FsZXJ0J1xuICB8ICdwbGF5ZXJfaGl0J1xuICB8ICdwaWNrdXAnXG4gIHwgJ3VpX2NsaWNrJztcblxuY29uc3QgU0ZYX1VSTFM6IFJlY29yZDxTZnhLZXksIHN0cmluZz4gPSB7XG4gIGJsYXN0ZXI6ICdhc3NldHMvYXVkaW8vc2Z4X2JsYXN0ZXIud2F2JyxcbiAgZW5lbXlfZmlyZTogJ2Fzc2V0cy9hdWRpby9zZnhfZW5lbXlfZmlyZS53YXYnLFxuICBoaXRfc3Bhcms6ICdhc3NldHMvYXVkaW8vc2Z4X2hpdF9zcGFyay53YXYnLFxuICBib29zdDogJ2Fzc2V0cy9hdWRpby9zZnhfYm9vc3Qud2F2JyxcbiAgZXhwbG9zaW9uOiAnYXNzZXRzL2F1ZGlvL3NmeF9leHBsb3Npb24ud2F2JyxcbiAgY29tbWFuZGVyX2FsZXJ0OiAnYXNzZXRzL2F1ZGlvL3NmeF9jb21tYW5kZXJfYWxlcnQud2F2JyxcbiAgcGxheWVyX2hpdDogJ2Fzc2V0cy9hdWRpby9zZnhfcGxheWVyX2hpdC53YXYnLFxuICBwaWNrdXA6ICdhc3NldHMvYXVkaW8vc2Z4X3BpY2t1cC53YXYnLFxuICB1aV9jbGljazogJ2Fzc2V0cy9hdWRpby9zZnhfdWlfY2xpY2sud2F2Jyxcbn07XG5cbmV4cG9ydCBjbGFzcyBBdWRpb1N5c3RlbSB7XG4gIHByaXZhdGUgY3R4OiBBdWRpb0NvbnRleHQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBidWZmZXJzID0gbmV3IE1hcDxTZnhLZXksIEF1ZGlvQnVmZmVyPigpO1xuICBwcml2YXRlIGJnbUVsOiBIVE1MQXVkaW9FbGVtZW50IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbXV0ZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSB1bmxvY2tlZCA9IGZhbHNlO1xuICBwcml2YXRlIGxvYWRpbmdQcm9taXNlOiBQcm9taXNlPHZvaWQ+IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbGFzdFBsYXlUaW1lID0gbmV3IE1hcDxTZnhLZXksIG51bWJlcj4oKTtcblxuICBwdWJsaWMgaXNNdXRlZCgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5tdXRlZDtcbiAgfVxuXG4gIHB1YmxpYyB1bmxvY2soKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmN0eCkge1xuICAgICAgY29uc3QgQ3R4ID0gd2luZG93LkF1ZGlvQ29udGV4dCB8fCAod2luZG93IGFzIHVua25vd24gYXMgeyB3ZWJraXRBdWRpb0NvbnRleHQ6IHR5cGVvZiBBdWRpb0NvbnRleHQgfSkud2Via2l0QXVkaW9Db250ZXh0O1xuICAgICAgaWYgKEN0eCkge1xuICAgICAgICB0aGlzLmN0eCA9IG5ldyBDdHgoKTtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKHRoaXMuY3R4ICYmIHRoaXMuY3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdGhpcy5jdHgucmVzdW1lKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgICBpZiAoIXRoaXMubG9hZGluZ1Byb21pc2UgJiYgdGhpcy5jdHgpIHtcbiAgICAgIHRoaXMubG9hZGluZ1Byb21pc2UgPSB0aGlzLnByZWxvYWRTZngodGhpcy5jdHgpO1xuICAgIH1cbiAgICBpZiAoIXRoaXMuYmdtRWwpIHtcbiAgICAgIHRoaXMuYmdtRWwgPSBuZXcgQXVkaW8oJ2Fzc2V0cy9hdWRpby9iZ21fb3JiaXRhbC5tcDMnKTtcbiAgICAgIHRoaXMuYmdtRWwubG9vcCA9IHRydWU7XG4gICAgICB0aGlzLmJnbUVsLnZvbHVtZSA9IDAuMzQ7XG4gICAgfVxuICAgIHRoaXMudW5sb2NrZWQgPSB0cnVlO1xuICAgIGlmICghdGhpcy5tdXRlZCAmJiB0aGlzLmJnbUVsLnBhdXNlZCkge1xuICAgICAgdGhpcy5iZ21FbC5wbGF5KCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgYXN5bmMgcHJlbG9hZFNmeChjdHg6IEF1ZGlvQ29udGV4dCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGNvbnN0IGVudHJpZXMgPSBPYmplY3QuZW50cmllcyhTRlhfVVJMUykgYXMgW1NmeEtleSwgc3RyaW5nXVtdO1xuICAgIGF3YWl0IFByb21pc2UuYWxsKFxuICAgICAgZW50cmllcy5tYXAoYXN5bmMgKFtrZXksIHVybF0pID0+IHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaCh1cmwpO1xuICAgICAgICAgIGlmICghcmVzLm9rKSByZXR1cm47XG4gICAgICAgICAgY29uc3QgYXJyID0gYXdhaXQgcmVzLmFycmF5QnVmZmVyKCk7XG4gICAgICAgICAgY29uc3QgZGVjb2RlZCA9IGF3YWl0IGN0eC5kZWNvZGVBdWRpb0RhdGEoYXJyKTtcbiAgICAgICAgICB0aGlzLmJ1ZmZlcnMuc2V0KGtleSwgZGVjb2RlZCk7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIElnbm9yZSBkZWNvZGUgZXJyb3JzIGluIGhlYWRsZXNzL29mZmxpbmUgZWRnZSBjYXNlc1xuICAgICAgICB9XG4gICAgICB9KVxuICAgICk7XG4gIH1cblxuICBwdWJsaWMgdG9nZ2xlTXV0ZSgpOiBib29sZWFuIHtcbiAgICB0aGlzLm11dGVkID0gIXRoaXMubXV0ZWQ7XG4gICAgaWYgKHRoaXMuYmdtRWwpIHtcbiAgICAgIGlmICh0aGlzLm11dGVkKSB7XG4gICAgICAgIHRoaXMuYmdtRWwucGF1c2UoKTtcbiAgICAgIH0gZWxzZSBpZiAodGhpcy51bmxvY2tlZCkge1xuICAgICAgICB0aGlzLmJnbUVsLnBsYXkoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICB9XG4gICAgfVxuICAgIHJldHVybiB0aGlzLm11dGVkO1xuICB9XG5cbiAgcHVibGljIHBsYXkoa2V5OiBTZnhLZXksIHZvbHVtZSA9IDAuNTUsIHBpdGNoSml0dGVyID0gMC4wNik6IHZvaWQge1xuICAgIGlmICh0aGlzLm11dGVkIHx8ICF0aGlzLmN0eCB8fCB0aGlzLmN0eC5zdGF0ZSAhPT0gJ3J1bm5pbmcnKSByZXR1cm47XG4gICAgY29uc3Qgbm93ID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gICAgY29uc3QgbGFzdCA9IHRoaXMubGFzdFBsYXlUaW1lLmdldChrZXkpID8/IDA7XG4gICAgaWYgKG5vdyAtIGxhc3QgPCAzOCkgcmV0dXJuO1xuICAgIHRoaXMubGFzdFBsYXlUaW1lLnNldChrZXksIG5vdyk7XG5cbiAgICBjb25zdCBidWYgPSB0aGlzLmJ1ZmZlcnMuZ2V0KGtleSk7XG4gICAgaWYgKCFidWYpIHJldHVybjtcblxuICAgIGNvbnN0IHNyYyA9IHRoaXMuY3R4LmNyZWF0ZUJ1ZmZlclNvdXJjZSgpO1xuICAgIHNyYy5idWZmZXIgPSBidWY7XG4gICAgaWYgKHBpdGNoSml0dGVyID4gMCkge1xuICAgICAgc3JjLnBsYXliYWNrUmF0ZS52YWx1ZSA9IDEgKyAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIHBpdGNoSml0dGVyO1xuICAgIH1cbiAgICBjb25zdCBnYWluID0gdGhpcy5jdHguY3JlYXRlR2FpbigpO1xuICAgIGdhaW4uZ2Fpbi52YWx1ZSA9IHZvbHVtZTtcbiAgICBzcmMuY29ubmVjdChnYWluKTtcbiAgICBnYWluLmNvbm5lY3QodGhpcy5jdHguZGVzdGluYXRpb24pO1xuICAgIHNyYy5zdGFydCgpO1xuICB9XG59XG4iLCAiZXhwb3J0IGludGVyZmFjZSBGbGlnaHRJbnB1dCB7XG4gIGZvcndhcmQ6IG51bWJlcjsgLy8gLTEuLjFcbiAgcmlnaHQ6IG51bWJlcjsgLy8gLTEuLjFcbiAgdXA6IG51bWJlcjsgLy8gLTEuLjFcbiAgbG9va1g6IG51bWJlcjsgLy8gcmFkaWFucyBkZWx0YSB0aGlzIGZyYW1lXG4gIGxvb2tZOiBudW1iZXI7IC8vIHJhZGlhbnMgZGVsdGEgdGhpcyBmcmFtZVxuICBmaXJpbmc6IGJvb2xlYW47XG4gIGJvb3N0UHJlc3NlZDogYm9vbGVhbjtcbiAgcG9pbnRlckxvY2tlZDogYm9vbGVhbjtcbn1cblxuZXhwb3J0IGNsYXNzIElucHV0Q29udHJvbGxlciB7XG4gIHByaXZhdGUga2V5cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBwcml2YXRlIG1vdXNlRG93bkxlZnQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBtb3VzZURvd25SaWdodCA9IGZhbHNlO1xuICBwcml2YXRlIGJvb3N0UXVldWVkID0gZmFsc2U7XG4gIHByaXZhdGUgbG9va0FjY3VtWCA9IDA7XG4gIHByaXZhdGUgbG9va0FjY3VtWSA9IDA7XG4gIHByaXZhdGUgaXNEcmFnZ2luZyA9IGZhbHNlO1xuICBwcml2YXRlIGxhc3RNb3VzZVggPSAwO1xuICBwcml2YXRlIGxhc3RNb3VzZVkgPSAwO1xuICBwcml2YXRlIHBvaW50ZXJMb2NrZWQgPSBmYWxzZTtcbiAgcHJpdmF0ZSBlbmFibGVkID0gZmFsc2U7XG5cbiAgcHJpdmF0ZSByZWFkb25seSBjYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIHJlYWRvbmx5IG9uTXV0ZVRvZ2dsZTogKCkgPT4gdm9pZDtcbiAgcHJpdmF0ZSByZWFkb25seSBvblBhdXNlVG9nZ2xlOiAoKSA9PiB2b2lkO1xuICBwcml2YXRlIHJlYWRvbmx5IG9uRmlyc3RHZXN0dXJlOiAoKSA9PiB2b2lkO1xuXG4gIGNvbnN0cnVjdG9yKFxuICAgIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsXG4gICAgY2FsbGJhY2tzOiB7XG4gICAgICBvbk11dGVUb2dnbGU6ICgpID0+IHZvaWQ7XG4gICAgICBvblBhdXNlVG9nZ2xlOiAoKSA9PiB2b2lkO1xuICAgICAgb25GaXJzdEdlc3R1cmU6ICgpID0+IHZvaWQ7XG4gICAgfVxuICApIHtcbiAgICB0aGlzLmNhbnZhcyA9IGNhbnZhcztcbiAgICB0aGlzLm9uTXV0ZVRvZ2dsZSA9IGNhbGxiYWNrcy5vbk11dGVUb2dnbGU7XG4gICAgdGhpcy5vblBhdXNlVG9nZ2xlID0gY2FsbGJhY2tzLm9uUGF1c2VUb2dnbGU7XG4gICAgdGhpcy5vbkZpcnN0R2VzdHVyZSA9IGNhbGxiYWNrcy5vbkZpcnN0R2VzdHVyZTtcblxuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgdGhpcy5oYW5kbGVLZXlEb3duKTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5dXAnLCB0aGlzLmhhbmRsZUtleVVwKTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignYmx1cicsIHRoaXMuaGFuZGxlQmx1cik7XG4gICAgZG9jdW1lbnQuYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmxvY2tjaGFuZ2UnLCB0aGlzLmhhbmRsZVBvaW50ZXJMb2NrQ2hhbmdlKTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ21vdXNlZG93bicsIHRoaXMuaGFuZGxlTW91c2VEb3duKTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignbW91c2V1cCcsIHRoaXMuaGFuZGxlTW91c2VVcCk7XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ21vdXNlbW92ZScsIHRoaXMuaGFuZGxlTW91c2VNb3ZlKTtcbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdjb250ZXh0bWVudScsIHRoaXMuaGFuZGxlQ29udGV4dE1lbnUpO1xuICB9XG5cbiAgcHVibGljIHNldEVuYWJsZWQoZW5hYmxlZDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMuZW5hYmxlZCA9IGVuYWJsZWQ7XG4gICAgaWYgKCFlbmFibGVkKSB7XG4gICAgICB0aGlzLmtleXMuY2xlYXIoKTtcbiAgICAgIHRoaXMubW91c2VEb3duTGVmdCA9IGZhbHNlO1xuICAgICAgdGhpcy5tb3VzZURvd25SaWdodCA9IGZhbHNlO1xuICAgICAgdGhpcy5ib29zdFF1ZXVlZCA9IGZhbHNlO1xuICAgICAgdGhpcy5pc0RyYWdnaW5nID0gZmFsc2U7XG4gICAgICB0aGlzLmxvb2tBY2N1bVggPSAwO1xuICAgICAgdGhpcy5sb29rQWNjdW1ZID0gMDtcbiAgICAgIGlmIChkb2N1bWVudC5wb2ludGVyTG9ja0VsZW1lbnQgPT09IHRoaXMuY2FudmFzKSB7XG4gICAgICAgIGRvY3VtZW50LmV4aXRQb2ludGVyTG9jaz8uKCk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGlzUG9pbnRlckxvY2tlZCgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gdGhpcy5wb2ludGVyTG9ja2VkO1xuICB9XG5cbiAgcHVibGljIGFkZFRvdWNoTG9va0RlbHRhKGR4OiBudW1iZXIsIGR5OiBudW1iZXIpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuZW5hYmxlZCkgcmV0dXJuO1xuICAgIHRoaXMubG9va0FjY3VtWCAtPSBkeCAqIDAuMDA0MjtcbiAgICB0aGlzLmxvb2tBY2N1bVkgLT0gZHkgKiAwLjAwMzY7XG4gIH1cblxuICBwdWJsaWMgcmVxdWVzdExvY2soKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmVuYWJsZWQpIHJldHVybjtcbiAgICB0cnkge1xuICAgICAgY29uc3QgcCA9IHRoaXMuY2FudmFzLnJlcXVlc3RQb2ludGVyTG9jaz8uKCkgYXMgdW5rbm93biBhcyBQcm9taXNlPHZvaWQ+IHwgdW5kZWZpbmVkO1xuICAgICAgaWYgKHAgJiYgdHlwZW9mIHAuY2F0Y2ggPT09ICdmdW5jdGlvbicpIHtcbiAgICAgICAgcC5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBGYWxsYmFjayBkcmFnL2FpbSBzdGlsbCB3b3JrcyBjbGVhbmx5XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHNhbXBsZShkdDogbnVtYmVyKTogRmxpZ2h0SW5wdXQge1xuICAgIGlmICghdGhpcy5lbmFibGVkKSB7XG4gICAgICByZXR1cm4ge1xuICAgICAgICBmb3J3YXJkOiAwLFxuICAgICAgICByaWdodDogMCxcbiAgICAgICAgdXA6IDAsXG4gICAgICAgIGxvb2tYOiAwLFxuICAgICAgICBsb29rWTogMCxcbiAgICAgICAgZmlyaW5nOiBmYWxzZSxcbiAgICAgICAgYm9vc3RQcmVzc2VkOiBmYWxzZSxcbiAgICAgICAgcG9pbnRlckxvY2tlZDogZmFsc2UsXG4gICAgICB9O1xuICAgIH1cblxuICAgIGxldCBmb3J3YXJkID0gMDtcbiAgICBpZiAodGhpcy5rZXlzLmhhcygnS2V5VycpKSBmb3J3YXJkICs9IDE7XG4gICAgaWYgKHRoaXMua2V5cy5oYXMoJ0tleVMnKSkgZm9yd2FyZCAtPSAxO1xuXG4gICAgbGV0IHJpZ2h0ID0gMDtcbiAgICBpZiAodGhpcy5rZXlzLmhhcygnS2V5RCcpKSByaWdodCArPSAxO1xuICAgIGlmICh0aGlzLmtleXMuaGFzKCdLZXlBJykpIHJpZ2h0IC09IDE7XG5cbiAgICBsZXQgdXAgPSAwO1xuICAgIGlmICh0aGlzLmtleXMuaGFzKCdTcGFjZScpIHx8IHRoaXMua2V5cy5oYXMoJ0tleUUnKSkgdXAgKz0gMTtcbiAgICBpZiAodGhpcy5rZXlzLmhhcygnU2hpZnRMZWZ0JykgfHwgdGhpcy5rZXlzLmhhcygnU2hpZnRSaWdodCcpIHx8IHRoaXMua2V5cy5oYXMoJ0tleVEnKSB8fCB0aGlzLmtleXMuaGFzKCdLZXlDJykpIHtcbiAgICAgIHVwIC09IDE7XG4gICAgfVxuXG4gICAgLy8gS2V5Ym9hcmQgYXJyb3cgbG9vayBmYWxsYmFja1xuICAgIGNvbnN0IGtleVR1cm5TcGVlZCA9IDIuMSAqIGR0O1xuICAgIGxldCBsb29rWCA9IHRoaXMubG9va0FjY3VtWDtcbiAgICBsZXQgbG9va1kgPSB0aGlzLmxvb2tBY2N1bVk7XG4gICAgdGhpcy5sb29rQWNjdW1YID0gMDtcbiAgICB0aGlzLmxvb2tBY2N1bVkgPSAwO1xuXG4gICAgaWYgKHRoaXMua2V5cy5oYXMoJ0Fycm93TGVmdCcpKSBsb29rWCArPSBrZXlUdXJuU3BlZWQ7XG4gICAgaWYgKHRoaXMua2V5cy5oYXMoJ0Fycm93UmlnaHQnKSkgbG9va1ggLT0ga2V5VHVyblNwZWVkO1xuICAgIGlmICh0aGlzLmtleXMuaGFzKCdBcnJvd1VwJykpIGxvb2tZICs9IGtleVR1cm5TcGVlZCAqIDAuODtcbiAgICBpZiAodGhpcy5rZXlzLmhhcygnQXJyb3dEb3duJykpIGxvb2tZIC09IGtleVR1cm5TcGVlZCAqIDAuODtcblxuICAgIGxldCBmaXJpbmcgPSB0aGlzLm1vdXNlRG93bkxlZnQgfHwgdGhpcy5rZXlzLmhhcygnS2V5SicpO1xuICAgIGxldCBib29zdFByZXNzZWQgPSB0aGlzLmJvb3N0UXVldWVkIHx8IHRoaXMubW91c2VEb3duUmlnaHQgfHwgdGhpcy5rZXlzLmhhcygnS2V5RicpO1xuICAgIHRoaXMuYm9vc3RRdWV1ZWQgPSBmYWxzZTtcblxuICAgIC8vIEhhcmR3YXJlIGdhbWVwYWQgc3VwcG9ydFxuICAgIGNvbnN0IHBhZHMgPSBuYXZpZ2F0b3IuZ2V0R2FtZXBhZHMgPyBuYXZpZ2F0b3IuZ2V0R2FtZXBhZHMoKSA6IFtdO1xuICAgIGZvciAoY29uc3QgcGFkIG9mIHBhZHMpIHtcbiAgICAgIGlmICghcGFkIHx8ICFwYWQuY29ubmVjdGVkKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGR6ID0gMC4xNjtcbiAgICAgIGNvbnN0IGx4ID0gTWF0aC5hYnMocGFkLmF4ZXNbMF0gPz8gMCkgPiBkeiA/IHBhZC5heGVzWzBdIDogMDtcbiAgICAgIGNvbnN0IGx5ID0gTWF0aC5hYnMocGFkLmF4ZXNbMV0gPz8gMCkgPiBkeiA/IHBhZC5heGVzWzFdIDogMDtcbiAgICAgIGNvbnN0IHJ4ID0gTWF0aC5hYnMocGFkLmF4ZXNbMl0gPz8gMCkgPiBkeiA/IHBhZC5heGVzWzJdIDogMDtcbiAgICAgIGNvbnN0IHJ5ID0gTWF0aC5hYnMocGFkLmF4ZXNbM10gPz8gMCkgPiBkeiA/IHBhZC5heGVzWzNdIDogMDtcblxuICAgICAgcmlnaHQgKz0gbHg7XG4gICAgICBmb3J3YXJkIC09IGx5O1xuICAgICAgbG9va1ggLT0gcnggKiAyLjYgKiBkdDtcbiAgICAgIGxvb2tZIC09IHJ5ICogMi4wICogZHQ7XG5cbiAgICAgIGlmIChwYWQuYnV0dG9uc1swXT8ucHJlc3NlZCkgdXAgKz0gMTsgLy8gQVxuICAgICAgaWYgKHBhZC5idXR0b25zWzFdPy5wcmVzc2VkKSB1cCAtPSAxOyAvLyBCXG4gICAgICBpZiAocGFkLmJ1dHRvbnNbN10/LnByZXNzZWQgfHwgcGFkLmJ1dHRvbnNbNV0/LnByZXNzZWQpIGZpcmluZyA9IHRydWU7IC8vIFJUL1JCXG4gICAgICBpZiAocGFkLmJ1dHRvbnNbNl0/LnByZXNzZWQgfHwgcGFkLmJ1dHRvbnNbNF0/LnByZXNzZWQpIGJvb3N0UHJlc3NlZCA9IHRydWU7IC8vIExUL0xCXG4gICAgICBicmVhaztcbiAgICB9XG5cbiAgICByZXR1cm4ge1xuICAgICAgZm9yd2FyZDogTWF0aC5tYXgoLTEsIE1hdGgubWluKDEsIGZvcndhcmQpKSxcbiAgICAgIHJpZ2h0OiBNYXRoLm1heCgtMSwgTWF0aC5taW4oMSwgcmlnaHQpKSxcbiAgICAgIHVwOiBNYXRoLm1heCgtMSwgTWF0aC5taW4oMSwgdXApKSxcbiAgICAgIGxvb2tYLFxuICAgICAgbG9va1ksXG4gICAgICBmaXJpbmcsXG4gICAgICBib29zdFByZXNzZWQsXG4gICAgICBwb2ludGVyTG9ja2VkOiB0aGlzLnBvaW50ZXJMb2NrZWQsXG4gICAgfTtcbiAgfVxuXG4gIHByaXZhdGUgaGFuZGxlS2V5RG93biA9IChlOiBLZXlib2FyZEV2ZW50KTogdm9pZCA9PiB7XG4gICAgdGhpcy5vbkZpcnN0R2VzdHVyZSgpO1xuICAgIGlmIChlLmNvZGUgPT09ICdLZXlNJykge1xuICAgICAgdGhpcy5vbk11dGVUb2dnbGUoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgaWYgKGUuY29kZSA9PT0gJ0tleVAnICYmIHRoaXMuZW5hYmxlZCkge1xuICAgICAgdGhpcy5vblBhdXNlVG9nZ2xlKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGlmICh0aGlzLmVuYWJsZWQgJiYgKGUuY29kZSA9PT0gJ1NwYWNlJyB8fCBlLmNvZGUuc3RhcnRzV2l0aCgnQXJyb3cnKSkpIHtcbiAgICAgIGUucHJldmVudERlZmF1bHQoKTtcbiAgICB9XG4gICAgaWYgKGUuY29kZSA9PT0gJ0tleUYnICYmICF0aGlzLmtleXMuaGFzKCdLZXlGJykpIHtcbiAgICAgIHRoaXMuYm9vc3RRdWV1ZWQgPSB0cnVlO1xuICAgIH1cbiAgICB0aGlzLmtleXMuYWRkKGUuY29kZSk7XG4gIH07XG5cbiAgcHJpdmF0ZSBoYW5kbGVLZXlVcCA9IChlOiBLZXlib2FyZEV2ZW50KTogdm9pZCA9PiB7XG4gICAgdGhpcy5rZXlzLmRlbGV0ZShlLmNvZGUpO1xuICB9O1xuXG4gIHByaXZhdGUgaGFuZGxlQmx1ciA9ICgpOiB2b2lkID0+IHtcbiAgICB0aGlzLmtleXMuY2xlYXIoKTtcbiAgICB0aGlzLm1vdXNlRG93bkxlZnQgPSBmYWxzZTtcbiAgICB0aGlzLm1vdXNlRG93blJpZ2h0ID0gZmFsc2U7XG4gICAgdGhpcy5pc0RyYWdnaW5nID0gZmFsc2U7XG4gIH07XG5cbiAgcHJpdmF0ZSBoYW5kbGVQb2ludGVyTG9ja0NoYW5nZSA9ICgpOiB2b2lkID0+IHtcbiAgICB0aGlzLnBvaW50ZXJMb2NrZWQgPSBkb2N1bWVudC5wb2ludGVyTG9ja0VsZW1lbnQgPT09IHRoaXMuY2FudmFzO1xuICB9O1xuXG4gIHByaXZhdGUgaGFuZGxlTW91c2VEb3duID0gKGU6IE1vdXNlRXZlbnQpOiB2b2lkID0+IHtcbiAgICB0aGlzLm9uRmlyc3RHZXN0dXJlKCk7XG4gICAgaWYgKCF0aGlzLmVuYWJsZWQpIHJldHVybjtcbiAgICBpZiAoZS5idXR0b24gPT09IDApIHtcbiAgICAgIHRoaXMubW91c2VEb3duTGVmdCA9IHRydWU7XG4gICAgICB0aGlzLmlzRHJhZ2dpbmcgPSB0cnVlO1xuICAgICAgdGhpcy5sYXN0TW91c2VYID0gZS5jbGllbnRYO1xuICAgICAgdGhpcy5sYXN0TW91c2VZID0gZS5jbGllbnRZO1xuICAgICAgaWYgKCF0aGlzLnBvaW50ZXJMb2NrZWQpIHtcbiAgICAgICAgdGhpcy5yZXF1ZXN0TG9jaygpO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoZS5idXR0b24gPT09IDIpIHtcbiAgICAgIHRoaXMubW91c2VEb3duUmlnaHQgPSB0cnVlO1xuICAgICAgdGhpcy5ib29zdFF1ZXVlZCA9IHRydWU7XG4gICAgfVxuICB9O1xuXG4gIHByaXZhdGUgaGFuZGxlTW91c2VVcCA9IChlOiBNb3VzZUV2ZW50KTogdm9pZCA9PiB7XG4gICAgaWYgKGUuYnV0dG9uID09PSAwKSB7XG4gICAgICB0aGlzLm1vdXNlRG93bkxlZnQgPSBmYWxzZTtcbiAgICAgIHRoaXMuaXNEcmFnZ2luZyA9IGZhbHNlO1xuICAgIH0gZWxzZSBpZiAoZS5idXR0b24gPT09IDIpIHtcbiAgICAgIHRoaXMubW91c2VEb3duUmlnaHQgPSBmYWxzZTtcbiAgICB9XG4gIH07XG5cbiAgcHJpdmF0ZSBoYW5kbGVNb3VzZU1vdmUgPSAoZTogTW91c2VFdmVudCk6IHZvaWQgPT4ge1xuICAgIGlmICghdGhpcy5lbmFibGVkKSByZXR1cm47XG4gICAgaWYgKHRoaXMucG9pbnRlckxvY2tlZCkge1xuICAgICAgY29uc3QgbXggPSBNYXRoLm1heCgtODAsIE1hdGgubWluKDgwLCBlLm1vdmVtZW50WCkpO1xuICAgICAgY29uc3QgbXkgPSBNYXRoLm1heCgtODAsIE1hdGgubWluKDgwLCBlLm1vdmVtZW50WSkpO1xuICAgICAgdGhpcy5sb29rQWNjdW1YIC09IG14ICogMC4wMDI0O1xuICAgICAgdGhpcy5sb29rQWNjdW1ZIC09IG15ICogMC4wMDIxO1xuICAgIH0gZWxzZSBpZiAodGhpcy5pc0RyYWdnaW5nKSB7XG4gICAgICBjb25zdCBkeCA9IGUuY2xpZW50WCAtIHRoaXMubGFzdE1vdXNlWDtcbiAgICAgIGNvbnN0IGR5ID0gZS5jbGllbnRZIC0gdGhpcy5sYXN0TW91c2VZO1xuICAgICAgdGhpcy5sYXN0TW91c2VYID0gZS5jbGllbnRYO1xuICAgICAgdGhpcy5sYXN0TW91c2VZID0gZS5jbGllbnRZO1xuICAgICAgdGhpcy5sb29rQWNjdW1YIC09IGR4ICogMC4wMDM2O1xuICAgICAgdGhpcy5sb29rQWNjdW1ZIC09IGR5ICogMC4wMDMwO1xuICAgIH1cbiAgfTtcblxuICBwcml2YXRlIGhhbmRsZUNvbnRleHRNZW51ID0gKGU6IE1vdXNlRXZlbnQpOiB2b2lkID0+IHtcbiAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gIH07XG5cbiAgcHVibGljIGRpc3Bvc2UoKTogdm9pZCB7XG4gICAgd2luZG93LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCB0aGlzLmhhbmRsZUtleURvd24pO1xuICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdrZXl1cCcsIHRoaXMuaGFuZGxlS2V5VXApO1xuICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdibHVyJywgdGhpcy5oYW5kbGVCbHVyKTtcbiAgICBkb2N1bWVudC5yZW1vdmVFdmVudExpc3RlbmVyKCdwb2ludGVybG9ja2NoYW5nZScsIHRoaXMuaGFuZGxlUG9pbnRlckxvY2tDaGFuZ2UpO1xuICAgIHRoaXMuY2FudmFzLnJlbW92ZUV2ZW50TGlzdGVuZXIoJ21vdXNlZG93bicsIHRoaXMuaGFuZGxlTW91c2VEb3duKTtcbiAgICB3aW5kb3cucmVtb3ZlRXZlbnRMaXN0ZW5lcignbW91c2V1cCcsIHRoaXMuaGFuZGxlTW91c2VVcCk7XG4gICAgd2luZG93LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ21vdXNlbW92ZScsIHRoaXMuaGFuZGxlTW91c2VNb3ZlKTtcbiAgICB0aGlzLmNhbnZhcy5yZW1vdmVFdmVudExpc3RlbmVyKCdjb250ZXh0bWVudScsIHRoaXMuaGFuZGxlQ29udGV4dE1lbnUpO1xuICB9XG59XG4iLCAiY29uc3QgbWVtU3RvcmUgPSBuZXcgTWFwPHN0cmluZywgdW5rbm93bj4oKTtcblxuZnVuY3Rpb24gcmVhZExvY2FsRmFsbGJhY2s8VD4oa2V5OiBzdHJpbmcsIGZhbGxiYWNrOiBUKTogVCB7XG4gIHRyeSB7XG4gICAgY29uc3QgcmF3ID0gd2luZG93LmxvY2FsU3RvcmFnZS5nZXRJdGVtKGtleSk7XG4gICAgaWYgKHJhdyAhPT0gbnVsbCkge1xuICAgICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KSBhcyBUO1xuICAgIH1cbiAgfSBjYXRjaCB7XG4gICAgLy8gU2FuZGJveGVkIGlmcmFtZSBcdTIwMTQgdXNlIGluLW1lbW9yeSBmYWxsYmFja1xuICB9XG4gIHJldHVybiBtZW1TdG9yZS5oYXMoa2V5KSA/IChtZW1TdG9yZS5nZXQoa2V5KSBhcyBUKSA6IGZhbGxiYWNrO1xufVxuXG5mdW5jdGlvbiB3cml0ZUxvY2FsRmFsbGJhY2soa2V5OiBzdHJpbmcsIHZhbHVlOiB1bmtub3duKTogdm9pZCB7XG4gIG1lbVN0b3JlLnNldChrZXksIHZhbHVlKTtcbiAgdHJ5IHtcbiAgICB3aW5kb3cubG9jYWxTdG9yYWdlLnNldEl0ZW0oa2V5LCBKU09OLnN0cmluZ2lmeSh2YWx1ZSkpO1xuICB9IGNhdGNoIHtcbiAgICAvLyBJZ25vcmUgU2VjdXJpdHlFcnJvciBpbiBzYW5kYm94ZWQgaWZyYW1lXG4gIH1cbn1cblxuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGxvYWRIaWdoU2NvcmUoKTogUHJvbWlzZTxudW1iZXI+IHtcbiAgY29uc3Qgc3RvcmFnZSA9IHdpbmRvdy5waWxsb3dmb3J0Py5zdG9yYWdlO1xuICBpZiAoc3RvcmFnZSkge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCB2YWwgPSBhd2FpdCBQcm9taXNlLnJhY2UoW1xuICAgICAgICBzdG9yYWdlLmdldDxudW1iZXI+KCdoaWdoX3Njb3JlJywgMCksXG4gICAgICAgIG5ldyBQcm9taXNlPG51bWJlcj4oKHJlc29sdmUpID0+IHNldFRpbWVvdXQoKCkgPT4gcmVzb2x2ZSgwKSwgNjAwKSksXG4gICAgICBdKTtcbiAgICAgIHJldHVybiB0eXBlb2YgdmFsID09PSAnbnVtYmVyJyAmJiBOdW1iZXIuaXNGaW5pdGUodmFsKSA/IHZhbCA6IDA7XG4gICAgfSBjYXRjaCB7XG4gICAgICByZXR1cm4gMDtcbiAgICB9XG4gIH1cbiAgY29uc3QgbG9jYWwgPSByZWFkTG9jYWxGYWxsYmFjazxudW1iZXI+KCdvdm1faGlnaF9zY29yZScsIDApO1xuICByZXR1cm4gdHlwZW9mIGxvY2FsID09PSAnbnVtYmVyJyAmJiBOdW1iZXIuaXNGaW5pdGUobG9jYWwpID8gbG9jYWwgOiAwO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gc2F2ZUhpZ2hTY29yZShzY29yZTogbnVtYmVyKTogdm9pZCB7XG4gIGNvbnN0IGNsZWFuID0gTWF0aC5tYXgoMCwgTWF0aC5mbG9vcihzY29yZSkpO1xuICBjb25zdCBzdG9yYWdlID0gd2luZG93LnBpbGxvd2ZvcnQ/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlKSB7XG4gICAgc3RvcmFnZS5zZXQoJ2hpZ2hfc2NvcmUnLCBjbGVhbikuY2F0Y2goKCkgPT4ge30pO1xuICB9IGVsc2Uge1xuICAgIHdyaXRlTG9jYWxGYWxsYmFjaygnb3ZtX2hpZ2hfc2NvcmUnLCBjbGVhbik7XG4gIH1cbn1cblxuZXhwb3J0IGZ1bmN0aW9uIHNldFRvdWNoQ29udHJvbHNQbGF5aW5nKG9uTG9vazogKGR4OiBudW1iZXIsIGR5OiBudW1iZXIpID0+IHZvaWQpOiB2b2lkIHtcbiAgd2luZG93LnBpbGxvd2ZvcnQ/LmdhbWVwYWQ/LnNldENvbnRyb2xzKHtcbiAgICBkcGFkOiAnd2FzZCcsXG4gICAgYTogeyBsYWJlbDogJ0ZpcmUnLCBrZXk6ICdLZXlKJyB9LFxuICAgIGI6IHsgbGFiZWw6ICdCb29zdCcsIGtleTogJ0tleUYnIH0sXG4gICAgeDogeyBsYWJlbDogJ1VwJywga2V5OiAnU3BhY2UnIH0sXG4gICAgeTogeyBsYWJlbDogJ0Rvd24nLCBrZXk6ICdTaGlmdExlZnQnIH0sXG4gICAgbG9vazogb25Mb29rLFxuICB9KTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNsZWFyVG91Y2hDb250cm9scygpOiB2b2lkIHtcbiAgd2luZG93LnBpbGxvd2ZvcnQ/LmdhbWVwYWQ/LnNldENvbnRyb2xzKG51bGwpO1xufVxuIiwgImltcG9ydCAqIGFzIFRIUkVFIGZyb20gJ3RocmVlJztcblxuZXhwb3J0IGludGVyZmFjZSBQcm9qZWN0aWxlIHtcbiAgbWVzaDogVEhSRUUuTWVzaDtcbiAgcG9zOiBUSFJFRS5WZWN0b3IzO1xuICB2ZWw6IFRIUkVFLlZlY3RvcjM7XG4gIGZyb21QbGF5ZXI6IGJvb2xlYW47XG4gIGRhbWFnZTogbnVtYmVyO1xuICByYWRpdXM6IG51bWJlcjtcbiAgbGlmZTogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFJlcGFpclBpY2t1cCB7XG4gIG1lc2g6IFRIUkVFLkdyb3VwO1xuICBwb3M6IFRIUkVFLlZlY3RvcjM7XG4gIGxpZmU6IG51bWJlcjtcbn1cblxuaW50ZXJmYWNlIFNwYXJrUGFydGljbGUge1xuICBtZXNoOiBUSFJFRS5NZXNoO1xuICB2ZWw6IFRIUkVFLlZlY3RvcjM7XG4gIGxpZmU6IG51bWJlcjtcbiAgbWF4TGlmZTogbnVtYmVyO1xuICBiYXNlU2NhbGU6IG51bWJlcjtcbiAgc3BpbjogYm9vbGVhbjtcbn1cblxuaW50ZXJmYWNlIFNob2NrUmluZyB7XG4gIG1lc2g6IFRIUkVFLk1lc2g7XG4gIGxpZmU6IG51bWJlcjtcbiAgbWF4TGlmZTogbnVtYmVyO1xuICBtYXhTY2FsZTogbnVtYmVyO1xufVxuXG5leHBvcnQgY2xhc3MgVmZ4U3lzdGVtIHtcbiAgcHVibGljIHJlYWRvbmx5IHByb2plY3RpbGVzOiBQcm9qZWN0aWxlW10gPSBbXTtcbiAgcHVibGljIHJlYWRvbmx5IHBpY2t1cHM6IFJlcGFpclBpY2t1cFtdID0gW107XG4gIHByaXZhdGUgcmVhZG9ubHkgcGFydGljbGVzOiBTcGFya1BhcnRpY2xlW10gPSBbXTtcbiAgcHJpdmF0ZSByZWFkb25seSByaW5nczogU2hvY2tSaW5nW10gPSBbXTtcbiAgcHJpdmF0ZSByZWFkb25seSBzY2VuZTogVEhSRUUuU2NlbmU7XG5cbiAgcHJpdmF0ZSByZWFkb25seSBib2x0R2VvOiBUSFJFRS5DeWxpbmRlckdlb21ldHJ5O1xuICBwcml2YXRlIHJlYWRvbmx5IHBsYXllckJvbHRNYXQ6IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsO1xuICBwcml2YXRlIHJlYWRvbmx5IHNjb3V0Qm9sdE1hdDogVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWw7XG4gIHByaXZhdGUgcmVhZG9ubHkgY29tbWFuZGVyQm9sdE1hdDogVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWw7XG5cbiAgcHJpdmF0ZSByZWFkb25seSBzcGFya0dlbzogVEhSRUUuQm94R2VvbWV0cnk7XG4gIHByaXZhdGUgcmVhZG9ubHkgeWVsbG93U3BhcmtNYXQ6IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsO1xuICBwcml2YXRlIHJlYWRvbmx5IG9yYW5nZVNwYXJrTWF0OiBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbDtcbiAgcHJpdmF0ZSByZWFkb25seSBjeWFuVHJhaWxNYXQ6IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsO1xuICBwcml2YXRlIHJlYWRvbmx5IGRlYnJpc0dlbzogVEhSRUUuVGV0cmFoZWRyb25HZW9tZXRyeTtcbiAgcHJpdmF0ZSByZWFkb25seSBkZWJyaXNNYXQ6IFRIUkVFLk1lc2hTdGFuZGFyZE1hdGVyaWFsO1xuICBwcml2YXRlIHJlYWRvbmx5IHJpbmdHZW86IFRIUkVFLlJpbmdHZW9tZXRyeTtcblxuICBwcml2YXRlIHJlYWRvbmx5IGZsYXNoTGlnaHQ6IFRIUkVFLlBvaW50TGlnaHQ7XG4gIHByaXZhdGUgZmxhc2hUaW1lciA9IDA7XG5cbiAgcHJpdmF0ZSByZWFkb25seSB1cFZlYyA9IG5ldyBUSFJFRS5WZWN0b3IzKDAsIDEsIDApO1xuXG4gIGNvbnN0cnVjdG9yKHNjZW5lOiBUSFJFRS5TY2VuZSkge1xuICAgIHRoaXMuc2NlbmUgPSBzY2VuZTtcblxuICAgIHRoaXMuYm9sdEdlbyA9IG5ldyBUSFJFRS5DeWxpbmRlckdlb21ldHJ5KDAuMTEsIDAuMTEsIDIuNSwgNik7XG4gICAgdGhpcy5wbGF5ZXJCb2x0TWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHsgY29sb3I6IDB4M2VmY2YwIH0pO1xuICAgIHRoaXMuc2NvdXRCb2x0TWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHsgY29sb3I6IDB4ZmZhYTIyIH0pO1xuICAgIHRoaXMuY29tbWFuZGVyQm9sdE1hdCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweGZmM2I4ZCB9KTtcblxuICAgIHRoaXMuc3BhcmtHZW8gPSBuZXcgVEhSRUUuQm94R2VvbWV0cnkoMC4xNCwgMC4xNCwgMC41NSk7XG4gICAgdGhpcy55ZWxsb3dTcGFya01hdCA9IG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweGZmZTg0ZCB9KTtcbiAgICB0aGlzLm9yYW5nZVNwYXJrTWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHsgY29sb3I6IDB4ZmY4YzFhIH0pO1xuICAgIHRoaXMuY3lhblRyYWlsTWF0ID0gbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHsgY29sb3I6IDB4NGVmNmZmLCB0cmFuc3BhcmVudDogdHJ1ZSwgb3BhY2l0eTogMC44NSB9KTtcblxuICAgIHRoaXMuZGVicmlzR2VvID0gbmV3IFRIUkVFLlRldHJhaGVkcm9uR2VvbWV0cnkoMC4zOCwgMCk7XG4gICAgdGhpcy5kZWJyaXNNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IDB4NTY1ZDY4LFxuICAgICAgZW1pc3NpdmU6IDB4ZmY1YTE0LFxuICAgICAgZW1pc3NpdmVJbnRlbnNpdHk6IDEuNCxcbiAgICAgIHJvdWdobmVzczogMC42LFxuICAgICAgZmxhdFNoYWRpbmc6IHRydWUsXG4gICAgfSk7XG5cbiAgICB0aGlzLnJpbmdHZW8gPSBuZXcgVEhSRUUuUmluZ0dlb21ldHJ5KDAuNjUsIDEuMCwgMjApO1xuXG4gICAgdGhpcy5mbGFzaExpZ2h0ID0gbmV3IFRIUkVFLlBvaW50TGlnaHQoMHhmZmNmNTUsIDAsIDQ4LCAyKTtcbiAgICB0aGlzLnNjZW5lLmFkZCh0aGlzLmZsYXNoTGlnaHQpO1xuICB9XG5cbiAgcHVibGljIHNwYXduUHJvamVjdGlsZShvcHRzOiB7XG4gICAgb3JpZ2luOiBUSFJFRS5WZWN0b3IzO1xuICAgIGRpcmVjdGlvbjogVEhSRUUuVmVjdG9yMztcbiAgICBzcGVlZDogbnVtYmVyO1xuICAgIGZyb21QbGF5ZXI6IGJvb2xlYW47XG4gICAgZGFtYWdlOiBudW1iZXI7XG4gICAga2luZDogJ3BsYXllcicgfCAnc2NvdXQnIHwgJ2NvbW1hbmRlcic7XG4gIH0pOiB2b2lkIHtcbiAgICBjb25zdCBtYXQgPVxuICAgICAgb3B0cy5raW5kID09PSAncGxheWVyJ1xuICAgICAgICA/IHRoaXMucGxheWVyQm9sdE1hdFxuICAgICAgICA6IG9wdHMua2luZCA9PT0gJ2NvbW1hbmRlcidcbiAgICAgICAgICA/IHRoaXMuY29tbWFuZGVyQm9sdE1hdFxuICAgICAgICAgIDogdGhpcy5zY291dEJvbHRNYXQ7XG5cbiAgICBjb25zdCBtZXNoID0gbmV3IFRIUkVFLk1lc2godGhpcy5ib2x0R2VvLCBtYXQpO1xuICAgIG1lc2gucG9zaXRpb24uY29weShvcHRzLm9yaWdpbik7XG4gICAgY29uc3QgZGlyID0gb3B0cy5kaXJlY3Rpb24uY2xvbmUoKS5ub3JtYWxpemUoKTtcbiAgICBtZXNoLnF1YXRlcm5pb24uc2V0RnJvbVVuaXRWZWN0b3JzKHRoaXMudXBWZWMsIGRpcik7XG4gICAgaWYgKG9wdHMua2luZCA9PT0gJ2NvbW1hbmRlcicpIHtcbiAgICAgIG1lc2guc2NhbGUuc2V0KDEuNzUsIDEuNCwgMS43NSk7XG4gICAgfSBlbHNlIGlmIChvcHRzLmtpbmQgPT09ICdwbGF5ZXInKSB7XG4gICAgICBtZXNoLnNjYWxlLnNldCgxLjE1LCAxLjI1LCAxLjE1KTtcbiAgICB9XG4gICAgdGhpcy5zY2VuZS5hZGQobWVzaCk7XG5cbiAgICB0aGlzLnByb2plY3RpbGVzLnB1c2goe1xuICAgICAgbWVzaCxcbiAgICAgIHBvczogb3B0cy5vcmlnaW4uY2xvbmUoKSxcbiAgICAgIHZlbDogZGlyLm11bHRpcGx5U2NhbGFyKG9wdHMuc3BlZWQpLFxuICAgICAgZnJvbVBsYXllcjogb3B0cy5mcm9tUGxheWVyLFxuICAgICAgZGFtYWdlOiBvcHRzLmRhbWFnZSxcbiAgICAgIHJhZGl1czogb3B0cy5raW5kID09PSAnY29tbWFuZGVyJyA/IDAuODUgOiAwLjU1LFxuICAgICAgbGlmZTogMi4zLFxuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIHNwYXduSGl0U3BhcmtzKHBvczogVEhSRUUuVmVjdG9yMywgY291bnQgPSAxNCk6IHZvaWQge1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgY291bnQ7IGkrKykge1xuICAgICAgY29uc3QgbWF0ID0gaSAlIDMgPT09IDAgPyB0aGlzLm9yYW5nZVNwYXJrTWF0IDogdGhpcy55ZWxsb3dTcGFya01hdDtcbiAgICAgIGNvbnN0IG1lc2ggPSBuZXcgVEhSRUUuTWVzaCh0aGlzLnNwYXJrR2VvLCBtYXQpO1xuICAgICAgbWVzaC5wb3NpdGlvbi5jb3B5KHBvcyk7XG4gICAgICBjb25zdCB2ZWwgPSBuZXcgVEhSRUUuVmVjdG9yMyhcbiAgICAgICAgTWF0aC5yYW5kb20oKSAqIDIgLSAxLFxuICAgICAgICBNYXRoLnJhbmRvbSgpICogMiAtIDEsXG4gICAgICAgIE1hdGgucmFuZG9tKCkgKiAyIC0gMVxuICAgICAgKVxuICAgICAgICAubm9ybWFsaXplKClcbiAgICAgICAgLm11bHRpcGx5U2NhbGFyKDEwICsgTWF0aC5yYW5kb20oKSAqIDE4KTtcbiAgICAgIG1lc2gubG9va0F0KHBvcy5jbG9uZSgpLmFkZCh2ZWwpKTtcbiAgICAgIHRoaXMuc2NlbmUuYWRkKG1lc2gpO1xuICAgICAgY29uc3QgbWF4TGlmZSA9IDAuMjIgKyBNYXRoLnJhbmRvbSgpICogMC4yNDtcbiAgICAgIHRoaXMucGFydGljbGVzLnB1c2goe1xuICAgICAgICBtZXNoLFxuICAgICAgICB2ZWwsXG4gICAgICAgIGxpZmU6IG1heExpZmUsXG4gICAgICAgIG1heExpZmUsXG4gICAgICAgIGJhc2VTY2FsZTogMC43ICsgTWF0aC5yYW5kb20oKSAqIDAuOCxcbiAgICAgICAgc3BpbjogZmFsc2UsXG4gICAgICB9KTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgc3Bhd25Cb29zdFRyYWlsKHBvczogVEhSRUUuVmVjdG9yMywgYmFja0RpcjogVEhSRUUuVmVjdG9yMyk6IHZvaWQge1xuICAgIGNvbnN0IG1lc2ggPSBuZXcgVEhSRUUuTWVzaCh0aGlzLnNwYXJrR2VvLCB0aGlzLmN5YW5UcmFpbE1hdCk7XG4gICAgbWVzaC5wb3NpdGlvbi5jb3B5KHBvcyk7XG4gICAgY29uc3QgdmVsID0gYmFja0RpclxuICAgICAgLmNsb25lKClcbiAgICAgIC5tdWx0aXBseVNjYWxhcig4ICsgTWF0aC5yYW5kb20oKSAqIDYpXG4gICAgICAuYWRkKFxuICAgICAgICBuZXcgVEhSRUUuVmVjdG9yMyhcbiAgICAgICAgICAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAzLFxuICAgICAgICAgIChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDMsXG4gICAgICAgICAgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogM1xuICAgICAgICApXG4gICAgICApO1xuICAgIG1lc2gubG9va0F0KHBvcy5jbG9uZSgpLmFkZCh2ZWwpKTtcbiAgICB0aGlzLnNjZW5lLmFkZChtZXNoKTtcbiAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgIG1lc2gsXG4gICAgICB2ZWwsXG4gICAgICBsaWZlOiAwLjI0LFxuICAgICAgbWF4TGlmZTogMC4yNCxcbiAgICAgIGJhc2VTY2FsZTogMS4zNSxcbiAgICAgIHNwaW46IGZhbHNlLFxuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIHNwYXduRXhwbG9zaW9uKHBvczogVEhSRUUuVmVjdG9yMywgaXNCaWcgPSBmYWxzZSk6IHZvaWQge1xuICAgIGNvbnN0IHNwYXJrQ291bnQgPSBpc0JpZyA/IDM0IDogMjI7XG4gICAgdGhpcy5zcGF3bkhpdFNwYXJrcyhwb3MsIHNwYXJrQ291bnQpO1xuXG4gICAgLy8gVHVtYmxpbmcgZmllcnkgZGVicmlzIGNodW5rc1xuICAgIGNvbnN0IGNodW5rQ291bnQgPSBpc0JpZyA/IDE0IDogODtcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGNodW5rQ291bnQ7IGkrKykge1xuICAgICAgY29uc3QgbWVzaCA9IG5ldyBUSFJFRS5NZXNoKHRoaXMuZGVicmlzR2VvLCB0aGlzLmRlYnJpc01hdCk7XG4gICAgICBtZXNoLnBvc2l0aW9uLmNvcHkocG9zKTtcbiAgICAgIGNvbnN0IHZlbCA9IG5ldyBUSFJFRS5WZWN0b3IzKFxuICAgICAgICBNYXRoLnJhbmRvbSgpICogMiAtIDEsXG4gICAgICAgIE1hdGgucmFuZG9tKCkgKiAyIC0gMSxcbiAgICAgICAgTWF0aC5yYW5kb20oKSAqIDIgLSAxXG4gICAgICApXG4gICAgICAgIC5ub3JtYWxpemUoKVxuICAgICAgICAubXVsdGlwbHlTY2FsYXIoNiArIE1hdGgucmFuZG9tKCkgKiAoaXNCaWcgPyAyMiA6IDE1KSk7XG4gICAgICB0aGlzLnNjZW5lLmFkZChtZXNoKTtcbiAgICAgIGNvbnN0IG1heExpZmUgPSAwLjY1ICsgTWF0aC5yYW5kb20oKSAqIDAuNTU7XG4gICAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgICAgbWVzaCxcbiAgICAgICAgdmVsLFxuICAgICAgICBsaWZlOiBtYXhMaWZlLFxuICAgICAgICBtYXhMaWZlLFxuICAgICAgICBiYXNlU2NhbGU6IGlzQmlnID8gMS40NSA6IDEuMCxcbiAgICAgICAgc3BpbjogdHJ1ZSxcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIC8vIEV4cGFuZGluZyBzaG9ja3dhdmUgcmluZ1xuICAgIGNvbnN0IHJpbmdNYXQgPSBuZXcgVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWwoe1xuICAgICAgY29sb3I6IGlzQmlnID8gMHhmZjRlYTYgOiAweGZmZTQ0ZCxcbiAgICAgIHNpZGU6IFRIUkVFLkRvdWJsZVNpZGUsXG4gICAgICB0cmFuc3BhcmVudDogdHJ1ZSxcbiAgICAgIG9wYWNpdHk6IDAuOSxcbiAgICAgIGRlcHRoV3JpdGU6IGZhbHNlLFxuICAgIH0pO1xuICAgIGNvbnN0IHJpbmcgPSBuZXcgVEhSRUUuTWVzaCh0aGlzLnJpbmdHZW8sIHJpbmdNYXQpO1xuICAgIHJpbmcucG9zaXRpb24uY29weShwb3MpO1xuICAgIHJpbmcucm90YXRpb24uc2V0KE1hdGgucmFuZG9tKCkgKiBNYXRoLlBJLCBNYXRoLnJhbmRvbSgpICogTWF0aC5QSSwgMCk7XG4gICAgdGhpcy5zY2VuZS5hZGQocmluZyk7XG4gICAgdGhpcy5yaW5ncy5wdXNoKHtcbiAgICAgIG1lc2g6IHJpbmcsXG4gICAgICBsaWZlOiAwLjQ4LFxuICAgICAgbWF4TGlmZTogMC40OCxcbiAgICAgIG1heFNjYWxlOiBpc0JpZyA/IDE0IDogOC41LFxuICAgIH0pO1xuXG4gICAgLy8gQnJpZWYgZHluYW1pYyBmbGFzaCBsaWdodFxuICAgIHRoaXMuZmxhc2hMaWdodC5wb3NpdGlvbi5jb3B5KHBvcyk7XG4gICAgdGhpcy5mbGFzaExpZ2h0LmludGVuc2l0eSA9IGlzQmlnID8gMjQwIDogMTQwO1xuICAgIHRoaXMuZmxhc2hUaW1lciA9IDAuMjQ7XG4gIH1cblxuICBwdWJsaWMgc3Bhd25SZXBhaXJQaWNrdXAocG9zOiBUSFJFRS5WZWN0b3IzKTogdm9pZCB7XG4gICAgY29uc3QgZ3JvdXAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgICBncm91cC5wb3NpdGlvbi5jb3B5KHBvcyk7XG5cbiAgICBjb25zdCBjb3JlID0gbmV3IFRIUkVFLk1lc2goXG4gICAgICBuZXcgVEhSRUUuT2N0YWhlZHJvbkdlb21ldHJ5KDAuODUsIDApLFxuICAgICAgbmV3IFRIUkVFLk1lc2hCYXNpY01hdGVyaWFsKHsgY29sb3I6IDB4MzVmZjlhIH0pXG4gICAgKTtcbiAgICBjb25zdCBoYWxvID0gbmV3IFRIUkVFLk1lc2goXG4gICAgICBuZXcgVEhSRUUuUmluZ0dlb21ldHJ5KDEuMDUsIDEuMzIsIDE2KSxcbiAgICAgIG5ldyBUSFJFRS5NZXNoQmFzaWNNYXRlcmlhbCh7IGNvbG9yOiAweDhkZmZjYSwgc2lkZTogVEhSRUUuRG91YmxlU2lkZSB9KVxuICAgICk7XG4gICAgZ3JvdXAuYWRkKGNvcmUpO1xuICAgIGdyb3VwLmFkZChoYWxvKTtcbiAgICB0aGlzLnNjZW5lLmFkZChncm91cCk7XG5cbiAgICB0aGlzLnBpY2t1cHMucHVzaCh7IG1lc2g6IGdyb3VwLCBwb3M6IHBvcy5jbG9uZSgpLCBsaWZlOiAxOCB9KTtcbiAgfVxuXG4gIHB1YmxpYyByZW1vdmVQcm9qZWN0aWxlKGluZGV4OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gdGhpcy5wcm9qZWN0aWxlc1tpbmRleF07XG4gICAgdGhpcy5zY2VuZS5yZW1vdmUocC5tZXNoKTtcbiAgICB0aGlzLnByb2plY3RpbGVzLnNwbGljZShpbmRleCwgMSk7XG4gIH1cblxuICBwdWJsaWMgcmVtb3ZlUGlja3VwKGluZGV4OiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBwayA9IHRoaXMucGlja3Vwc1tpbmRleF07XG4gICAgdGhpcy5zY2VuZS5yZW1vdmUocGsubWVzaCk7XG4gICAgdGhpcy5waWNrdXBzLnNwbGljZShpbmRleCwgMSk7XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlKGR0OiBudW1iZXIsIGNhbWVyYVBvczogVEhSRUUuVmVjdG9yMyk6IHZvaWQge1xuICAgIC8vIFVwZGF0ZSBwcm9qZWN0aWxlc1xuICAgIGZvciAobGV0IGkgPSB0aGlzLnByb2plY3RpbGVzLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCBwID0gdGhpcy5wcm9qZWN0aWxlc1tpXTtcbiAgICAgIHAubGlmZSAtPSBkdDtcbiAgICAgIGlmIChwLmxpZmUgPD0gMCkge1xuICAgICAgICB0aGlzLnJlbW92ZVByb2plY3RpbGUoaSk7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuICAgICAgcC5wb3MuYWRkU2NhbGVkVmVjdG9yKHAudmVsLCBkdCk7XG4gICAgICBwLm1lc2gucG9zaXRpb24uY29weShwLnBvcyk7XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIHNwYXJrcyAmIGRlYnJpc1xuICAgIGZvciAobGV0IGkgPSB0aGlzLnBhcnRpY2xlcy5sZW5ndGggLSAxOyBpID49IDA7IGktLSkge1xuICAgICAgY29uc3QgcHQgPSB0aGlzLnBhcnRpY2xlc1tpXTtcbiAgICAgIHB0LmxpZmUgLT0gZHQ7XG4gICAgICBpZiAocHQubGlmZSA8PSAwKSB7XG4gICAgICAgIHRoaXMuc2NlbmUucmVtb3ZlKHB0Lm1lc2gpO1xuICAgICAgICB0aGlzLnBhcnRpY2xlcy5zcGxpY2UoaSwgMSk7XG4gICAgICAgIGNvbnRpbnVlO1xuICAgICAgfVxuICAgICAgcHQubWVzaC5wb3NpdGlvbi5hZGRTY2FsZWRWZWN0b3IocHQudmVsLCBkdCk7XG4gICAgICBwdC52ZWwubXVsdGlwbHlTY2FsYXIoMSAtIGR0ICogMS42KTtcbiAgICAgIGNvbnN0IHQgPSBwdC5saWZlIC8gcHQubWF4TGlmZTtcbiAgICAgIHB0Lm1lc2guc2NhbGUuc2V0U2NhbGFyKHB0LmJhc2VTY2FsZSAqIHQpO1xuICAgICAgaWYgKHB0LnNwaW4pIHtcbiAgICAgICAgcHQubWVzaC5yb3RhdGlvbi54ICs9IGR0ICogNS4yO1xuICAgICAgICBwdC5tZXNoLnJvdGF0aW9uLnkgKz0gZHQgKiA0LjE7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIHNob2Nrd2F2ZSByaW5nc1xuICAgIGZvciAobGV0IGkgPSB0aGlzLnJpbmdzLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCByID0gdGhpcy5yaW5nc1tpXTtcbiAgICAgIHIubGlmZSAtPSBkdDtcbiAgICAgIGlmIChyLmxpZmUgPD0gMCkge1xuICAgICAgICB0aGlzLnNjZW5lLnJlbW92ZShyLm1lc2gpO1xuICAgICAgICAoci5tZXNoLm1hdGVyaWFsIGFzIFRIUkVFLk1hdGVyaWFsKS5kaXNwb3NlKCk7XG4gICAgICAgIHRoaXMucmluZ3Muc3BsaWNlKGksIDEpO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cbiAgICAgIGNvbnN0IHByb2dyZXNzID0gMSAtIHIubGlmZSAvIHIubWF4TGlmZTtcbiAgICAgIHIubWVzaC5zY2FsZS5zZXRTY2FsYXIoMC41ICsgcHJvZ3Jlc3MgKiByLm1heFNjYWxlKTtcbiAgICAgIHIubWVzaC5sb29rQXQoY2FtZXJhUG9zKTtcbiAgICAgIChyLm1lc2gubWF0ZXJpYWwgYXMgVEhSRUUuTWVzaEJhc2ljTWF0ZXJpYWwpLm9wYWNpdHkgPSAoMSAtIHByb2dyZXNzKSAqIDAuODU7XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIHJlcGFpciBwaWNrdXBzXG4gICAgZm9yIChsZXQgaSA9IHRoaXMucGlja3Vwcy5sZW5ndGggLSAxOyBpID49IDA7IGktLSkge1xuICAgICAgY29uc3QgcGsgPSB0aGlzLnBpY2t1cHNbaV07XG4gICAgICBway5saWZlIC09IGR0O1xuICAgICAgaWYgKHBrLmxpZmUgPD0gMCkge1xuICAgICAgICB0aGlzLnJlbW92ZVBpY2t1cChpKTtcbiAgICAgICAgY29udGludWU7XG4gICAgICB9XG4gICAgICBway5tZXNoLnJvdGF0aW9uLnkgKz0gZHQgKiAyLjQ7XG4gICAgICBway5tZXNoLnJvdGF0aW9uLnggKz0gZHQgKiAxLjE7XG4gICAgfVxuXG4gICAgLy8gRmxhc2ggbGlnaHQgZGVjYXlcbiAgICBpZiAodGhpcy5mbGFzaFRpbWVyID4gMCkge1xuICAgICAgdGhpcy5mbGFzaFRpbWVyID0gTWF0aC5tYXgoMCwgdGhpcy5mbGFzaFRpbWVyIC0gZHQpO1xuICAgICAgdGhpcy5mbGFzaExpZ2h0LmludGVuc2l0eSAqPSBNYXRoLm1heCgwLCAxIC0gZHQgKiAxMik7XG4gICAgfSBlbHNlIGlmICh0aGlzLmZsYXNoTGlnaHQuaW50ZW5zaXR5ID4gMCkge1xuICAgICAgdGhpcy5mbGFzaExpZ2h0LmludGVuc2l0eSA9IDA7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGNsZWFyQWxsKCk6IHZvaWQge1xuICAgIHdoaWxlICh0aGlzLnByb2plY3RpbGVzLmxlbmd0aCA+IDApIHRoaXMucmVtb3ZlUHJvamVjdGlsZSgwKTtcbiAgICB3aGlsZSAodGhpcy5waWNrdXBzLmxlbmd0aCA+IDApIHRoaXMucmVtb3ZlUGlja3VwKDApO1xuICAgIGZvciAoY29uc3QgcHQgb2YgdGhpcy5wYXJ0aWNsZXMpIHRoaXMuc2NlbmUucmVtb3ZlKHB0Lm1lc2gpO1xuICAgIHRoaXMucGFydGljbGVzLmxlbmd0aCA9IDA7XG4gICAgZm9yIChjb25zdCByIG9mIHRoaXMucmluZ3MpIHtcbiAgICAgIHRoaXMuc2NlbmUucmVtb3ZlKHIubWVzaCk7XG4gICAgICAoci5tZXNoLm1hdGVyaWFsIGFzIFRIUkVFLk1hdGVyaWFsKS5kaXNwb3NlKCk7XG4gICAgfVxuICAgIHRoaXMucmluZ3MubGVuZ3RoID0gMDtcbiAgICB0aGlzLmZsYXNoTGlnaHQuaW50ZW5zaXR5ID0gMDtcbiAgICB0aGlzLmZsYXNoVGltZXIgPSAwO1xuICB9XG59XG4iLCAiaW1wb3J0ICogYXMgVEhSRUUgZnJvbSAndGhyZWUnO1xuXG5leHBvcnQgaW50ZXJmYWNlIE9ic3RhY2xlQ29sbGlkZXIge1xuICBjZW50ZXI6IFRIUkVFLlZlY3RvcjM7XG4gIHJhZGl1czogbnVtYmVyO1xuICBraW5kOiAnYXN0ZXJvaWQnIHwgJ2h1bGsnO1xufVxuXG5pbnRlcmZhY2UgUm90YXRpbmdQcm9wIHtcbiAgbWVzaDogVEhSRUUuT2JqZWN0M0Q7XG4gIHJvdFZlbDogVEhSRUUuVmVjdG9yMztcbn1cblxuZXhwb3J0IGNsYXNzIFNwYWNlV29ybGQge1xuICBwdWJsaWMgcmVhZG9ubHkgb2JzdGFjbGVzOiBPYnN0YWNsZUNvbGxpZGVyW10gPSBbXTtcbiAgcHJpdmF0ZSByZWFkb25seSByb3RhdGluZ1Byb3BzOiBSb3RhdGluZ1Byb3BbXSA9IFtdO1xuICBwcml2YXRlIGVhcnRoTWVzaDogVEhSRUUuTWVzaCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGR1c3RQb2ludHM6IFRIUkVFLlBvaW50cyB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGR1c3RQb3NpdGlvbnM6IEZsb2F0MzJBcnJheSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlYWRvbmx5IGR1c3RCb3hIYWxmID0gNTU7XG4gIHByaXZhdGUgYmVhY29uTWF0ZXJpYWxzOiBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbFtdID0gW107XG4gIHByaXZhdGUgYmVhY29uVGltZSA9IDA7XG5cbiAgcHVibGljIGJ1aWxkKFxuICAgIHNjZW5lOiBUSFJFRS5TY2VuZSxcbiAgICBhc3NldHM6IHtcbiAgICAgIGVhcnRoVGV4dHVyZTogVEhSRUUuVGV4dHVyZTtcbiAgICAgIGFzdGVyb2lkQTogVEhSRUUuR3JvdXA7XG4gICAgICBhc3Rlcm9pZEI6IFRIUkVFLkdyb3VwO1xuICAgICAgZGVyZWxpY3RIdWxrOiBUSFJFRS5Hcm91cDtcbiAgICB9XG4gICk6IHZvaWQge1xuICAgIHRoaXMuYnVpbGRTa3lBbmRTdGFycyhzY2VuZSk7XG4gICAgdGhpcy5idWlsZEVhcnRoKHNjZW5lLCBhc3NldHMuZWFydGhUZXh0dXJlKTtcbiAgICB0aGlzLmJ1aWxkRGVyZWxpY3RIdWxrcyhzY2VuZSwgYXNzZXRzLmRlcmVsaWN0SHVsayk7XG4gICAgdGhpcy5idWlsZEFzdGVyb2lkcyhzY2VuZSwgYXNzZXRzLmFzdGVyb2lkQSwgYXNzZXRzLmFzdGVyb2lkQik7XG4gICAgdGhpcy5idWlsZFNwYWNlRHVzdChzY2VuZSk7XG4gIH1cblxuICBwcml2YXRlIGJ1aWxkU2t5QW5kU3RhcnMoc2NlbmU6IFRIUkVFLlNjZW5lKTogdm9pZCB7XG4gICAgc2NlbmUuYmFja2dyb3VuZCA9IG5ldyBUSFJFRS5Db2xvcigweDAzMDYxMik7XG5cbiAgICAvLyBTdWJ0bGUgZGVlcC1zcGFjZSBjb3NtaWMgbmVidWxhIGdyYWRpZW50IHNwaGVyZVxuICAgIGNvbnN0IHNreUdlbyA9IG5ldyBUSFJFRS5TcGhlcmVHZW9tZXRyeSg5MjAsIDI0LCAxNik7XG4gICAgY29uc3Qgc2t5TWF0ID0gbmV3IFRIUkVFLlNoYWRlck1hdGVyaWFsKHtcbiAgICAgIHNpZGU6IFRIUkVFLkJhY2tTaWRlLFxuICAgICAgZGVwdGhXcml0ZTogZmFsc2UsXG4gICAgICB1bmlmb3Jtczoge1xuICAgICAgICB1VG9wOiB7IHZhbHVlOiBuZXcgVEhSRUUuQ29sb3IoMHgwMzA3MTQpIH0sXG4gICAgICAgIHVNaWQ6IHsgdmFsdWU6IG5ldyBUSFJFRS5Db2xvcigweDA3MTMyOSkgfSxcbiAgICAgICAgdUJvdDogeyB2YWx1ZTogbmV3IFRIUkVFLkNvbG9yKDB4MGMxZTNjKSB9LFxuICAgICAgfSxcbiAgICAgIHZlcnRleFNoYWRlcjogYFxuICAgICAgICB2YXJ5aW5nIHZlYzMgdkRpcjtcbiAgICAgICAgdm9pZCBtYWluKCkge1xuICAgICAgICAgIHZEaXIgPSBub3JtYWxpemUocG9zaXRpb24pO1xuICAgICAgICAgIGdsX1Bvc2l0aW9uID0gcHJvamVjdGlvbk1hdHJpeCAqIG1vZGVsVmlld01hdHJpeCAqIHZlYzQocG9zaXRpb24sIDEuMCk7XG4gICAgICAgIH1cbiAgICAgIGAsXG4gICAgICBmcmFnbWVudFNoYWRlcjogYFxuICAgICAgICB1bmlmb3JtIHZlYzMgdVRvcDtcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVNaWQ7XG4gICAgICAgIHVuaWZvcm0gdmVjMyB1Qm90O1xuICAgICAgICB2YXJ5aW5nIHZlYzMgdkRpcjtcbiAgICAgICAgdm9pZCBtYWluKCkge1xuICAgICAgICAgIGZsb2F0IGggPSB2RGlyLnkgKiAwLjUgKyAwLjU7XG4gICAgICAgICAgdmVjMyBjb2wgPSBtaXgodUJvdCwgdU1pZCwgc21vb3Roc3RlcCgwLjAsIDAuNDgsIGgpKTtcbiAgICAgICAgICBjb2wgPSBtaXgoY29sLCB1VG9wLCBzbW9vdGhzdGVwKDAuNDgsIDEuMCwgaCkpO1xuICAgICAgICAgIC8vIFN1YnRsZSBnYWxhY3RpYyBiYW5kXG4gICAgICAgICAgZmxvYXQgYmFuZCA9IGV4cCgtcG93KCh2RGlyLnkgKyB2RGlyLnggKiAwLjQ1KSAqIDQuNSwgMi4wKSk7XG4gICAgICAgICAgY29sICs9IHZlYzMoMC4wMzUsIDAuMDU1LCAwLjExKSAqIGJhbmQ7XG4gICAgICAgICAgZ2xfRnJhZ0NvbG9yID0gdmVjNChjb2wsIDEuMCk7XG4gICAgICAgIH1cbiAgICAgIGAsXG4gICAgfSk7XG4gICAgY29uc3Qgc2t5RG9tZSA9IG5ldyBUSFJFRS5NZXNoKHNreUdlbywgc2t5TWF0KTtcbiAgICBzY2VuZS5hZGQoc2t5RG9tZSk7XG5cbiAgICAvLyBDcmlzcCBtdWx0aS10aW50ZWQgc3RhcmZpZWxkXG4gICAgY29uc3Qgc3RhckNvdW50ID0gMjYwMDtcbiAgICBjb25zdCBwb3NpdGlvbnMgPSBuZXcgRmxvYXQzMkFycmF5KHN0YXJDb3VudCAqIDMpO1xuICAgIGNvbnN0IGNvbG9ycyA9IG5ldyBGbG9hdDMyQXJyYXkoc3RhckNvdW50ICogMyk7XG4gICAgY29uc3QgcGFsZXR0ZSA9IFtcbiAgICAgIG5ldyBUSFJFRS5Db2xvcigweGZmZmZmZiksXG4gICAgICBuZXcgVEhSRUUuQ29sb3IoMHhjY2U0ZmYpLFxuICAgICAgbmV3IFRIUkVFLkNvbG9yKDB4ZmZlNmI4KSxcbiAgICAgIG5ldyBUSFJFRS5Db2xvcigweDllY2FmZiksXG4gICAgXTtcblxuICAgIGxldCBzZWVkID0gMTMzNztcbiAgICBjb25zdCByYW5kID0gKCkgPT4ge1xuICAgICAgc2VlZCA9IChzZWVkICogMTY4MDcpICUgMjE0NzQ4MzY0NztcbiAgICAgIHJldHVybiAoc2VlZCAtIDEpIC8gMjE0NzQ4MzY0NjtcbiAgICB9O1xuXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzdGFyQ291bnQ7IGkrKykge1xuICAgICAgY29uc3QgdSA9IHJhbmQoKTtcbiAgICAgIGNvbnN0IHYgPSByYW5kKCk7XG4gICAgICBjb25zdCB0aGV0YSA9IDIgKiBNYXRoLlBJICogdTtcbiAgICAgIGNvbnN0IHBoaSA9IE1hdGguYWNvcygyICogdiAtIDEpO1xuICAgICAgY29uc3QgciA9IDY0MCArIHJhbmQoKSAqIDIyMDtcbiAgICAgIHBvc2l0aW9uc1tpICogM10gPSByICogTWF0aC5zaW4ocGhpKSAqIE1hdGguY29zKHRoZXRhKTtcbiAgICAgIHBvc2l0aW9uc1tpICogMyArIDFdID0gciAqIE1hdGguY29zKHBoaSk7XG4gICAgICBwb3NpdGlvbnNbaSAqIDMgKyAyXSA9IHIgKiBNYXRoLnNpbihwaGkpICogTWF0aC5zaW4odGhldGEpO1xuXG4gICAgICBjb25zdCBjID0gcGFsZXR0ZVtNYXRoLmZsb29yKHJhbmQoKSAqIHBhbGV0dGUubGVuZ3RoKV07XG4gICAgICBjb25zdCBicmlnaHQgPSAwLjU1ICsgcmFuZCgpICogMC40NTtcbiAgICAgIGNvbG9yc1tpICogM10gPSBjLnIgKiBicmlnaHQ7XG4gICAgICBjb2xvcnNbaSAqIDMgKyAxXSA9IGMuZyAqIGJyaWdodDtcbiAgICAgIGNvbG9yc1tpICogMyArIDJdID0gYy5iICogYnJpZ2h0O1xuICAgIH1cblxuICAgIGNvbnN0IHN0YXJHZW8gPSBuZXcgVEhSRUUuQnVmZmVyR2VvbWV0cnkoKTtcbiAgICBzdGFyR2VvLnNldEF0dHJpYnV0ZSgncG9zaXRpb24nLCBuZXcgVEhSRUUuQnVmZmVyQXR0cmlidXRlKHBvc2l0aW9ucywgMykpO1xuICAgIHN0YXJHZW8uc2V0QXR0cmlidXRlKCdjb2xvcicsIG5ldyBUSFJFRS5CdWZmZXJBdHRyaWJ1dGUoY29sb3JzLCAzKSk7XG4gICAgY29uc3Qgc3Rhck1hdCA9IG5ldyBUSFJFRS5Qb2ludHNNYXRlcmlhbCh7XG4gICAgICBzaXplOiAyLjIsXG4gICAgICBzaXplQXR0ZW51YXRpb246IHRydWUsXG4gICAgICB2ZXJ0ZXhDb2xvcnM6IHRydWUsXG4gICAgICB0cmFuc3BhcmVudDogdHJ1ZSxcbiAgICAgIG9wYWNpdHk6IDAuOTUsXG4gICAgICBkZXB0aFdyaXRlOiBmYWxzZSxcbiAgICB9KTtcbiAgICBzY2VuZS5hZGQobmV3IFRIUkVFLlBvaW50cyhzdGFyR2VvLCBzdGFyTWF0KSk7XG4gIH1cblxuICBwcml2YXRlIGJ1aWxkRWFydGgoc2NlbmU6IFRIUkVFLlNjZW5lLCBlYXJ0aFRleDogVEhSRUUuVGV4dHVyZSk6IHZvaWQge1xuICAgIGVhcnRoVGV4LmNvbG9yU3BhY2UgPSBUSFJFRS5TUkdCQ29sb3JTcGFjZTtcbiAgICBlYXJ0aFRleC53cmFwUyA9IFRIUkVFLlJlcGVhdFdyYXBwaW5nO1xuICAgIGVhcnRoVGV4LndyYXBUID0gVEhSRUUuQ2xhbXBUb0VkZ2VXcmFwcGluZztcblxuICAgIGNvbnN0IGVhcnRoR3JvdXAgPSBuZXcgVEhSRUUuR3JvdXAoKTtcbiAgICAvLyBQcm9taW5lbnQgaW4gdGhlIGZvcndhcmQtbGVmdCBsb3dlciBob3Jpem9uIHNvIGl0IGZyYW1lcyB0aGUgb3BlbmluZyBzaWdodGxpbmUgZHJhbWF0aWNhbGx5XG4gICAgZWFydGhHcm91cC5wb3NpdGlvbi5zZXQoLTE0MCwgLTEyNSwgLTM2MCk7XG5cbiAgICBjb25zdCBlYXJ0aEdlbyA9IG5ldyBUSFJFRS5TcGhlcmVHZW9tZXRyeSgxODUsIDQyLCAzMik7XG4gICAgY29uc3QgZWFydGhNYXQgPSBuZXcgVEhSRUUuTWVzaFN0YW5kYXJkTWF0ZXJpYWwoe1xuICAgICAgbWFwOiBlYXJ0aFRleCxcbiAgICAgIHJvdWdobmVzczogMC45LFxuICAgICAgbWV0YWxuZXNzOiAwLjA0LFxuICAgICAgZW1pc3NpdmU6IG5ldyBUSFJFRS5Db2xvcigweDBhMWMzOCksXG4gICAgICBlbWlzc2l2ZUludGVuc2l0eTogMC4xNCxcbiAgICB9KTtcbiAgICBjb25zdCBlYXJ0aCA9IG5ldyBUSFJFRS5NZXNoKGVhcnRoR2VvLCBlYXJ0aE1hdCk7XG4gICAgZWFydGgucm90YXRpb24ueiA9IDAuMzY7XG4gICAgZWFydGgucm90YXRpb24ueSA9IDAuODtcbiAgICBlYXJ0aEdyb3VwLmFkZChlYXJ0aCk7XG4gICAgdGhpcy5lYXJ0aE1lc2ggPSBlYXJ0aDtcblxuICAgIC8vIEF0bW9zcGhlcmljIEZyZXNuZWwgZ2xvdyBzaGVsbFxuICAgIGNvbnN0IGF0bW9HZW8gPSBuZXcgVEhSRUUuU3BoZXJlR2VvbWV0cnkoMTk2LCAzNiwgMjgpO1xuICAgIGNvbnN0IGF0bW9NYXQgPSBuZXcgVEhSRUUuU2hhZGVyTWF0ZXJpYWwoe1xuICAgICAgdHJhbnNwYXJlbnQ6IHRydWUsXG4gICAgICBkZXB0aFdyaXRlOiBmYWxzZSxcbiAgICAgIGJsZW5kaW5nOiBUSFJFRS5BZGRpdGl2ZUJsZW5kaW5nLFxuICAgICAgc2lkZTogVEhSRUUuRnJvbnRTaWRlLFxuICAgICAgdW5pZm9ybXM6IHtcbiAgICAgICAgdUNvbG9yOiB7IHZhbHVlOiBuZXcgVEhSRUUuQ29sb3IoMHgzYmE4ZmYpIH0sXG4gICAgICAgIHVTdW5EaXI6IHsgdmFsdWU6IG5ldyBUSFJFRS5WZWN0b3IzKDAuNywgMC41LCAwLjUpLm5vcm1hbGl6ZSgpIH0sXG4gICAgICB9LFxuICAgICAgdmVydGV4U2hhZGVyOiBgXG4gICAgICAgIHZhcnlpbmcgdmVjMyB2Tm9ybWFsV29ybGQ7XG4gICAgICAgIHZhcnlpbmcgdmVjMyB2Vmlld0RpcjtcbiAgICAgICAgdm9pZCBtYWluKCkge1xuICAgICAgICAgIHZlYzQgd3AgPSBtb2RlbE1hdHJpeCAqIHZlYzQocG9zaXRpb24sIDEuMCk7XG4gICAgICAgICAgdk5vcm1hbFdvcmxkID0gbm9ybWFsaXplKG1hdDMobW9kZWxNYXRyaXgpICogbm9ybWFsKTtcbiAgICAgICAgICB2Vmlld0RpciA9IG5vcm1hbGl6ZShjYW1lcmFQb3NpdGlvbiAtIHdwLnh5eik7XG4gICAgICAgICAgZ2xfUG9zaXRpb24gPSBwcm9qZWN0aW9uTWF0cml4ICogdmlld01hdHJpeCAqIHdwO1xuICAgICAgICB9XG4gICAgICBgLFxuICAgICAgZnJhZ21lbnRTaGFkZXI6IGBcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVDb2xvcjtcbiAgICAgICAgdW5pZm9ybSB2ZWMzIHVTdW5EaXI7XG4gICAgICAgIHZhcnlpbmcgdmVjMyB2Tm9ybWFsV29ybGQ7XG4gICAgICAgIHZhcnlpbmcgdmVjMyB2Vmlld0RpcjtcbiAgICAgICAgdm9pZCBtYWluKCkge1xuICAgICAgICAgIGZsb2F0IGZyZXNuZWwgPSBwb3coMS4wIC0gbWF4KDAuMCwgZG90KHZOb3JtYWxXb3JsZCwgdlZpZXdEaXIpKSwgMy4yKTtcbiAgICAgICAgICBmbG9hdCBzdW5TaWRlID0gc21vb3Roc3RlcCgtMC4zNSwgMC42NSwgZG90KHZOb3JtYWxXb3JsZCwgdVN1bkRpcikpO1xuICAgICAgICAgIGZsb2F0IGFscGhhID0gZnJlc25lbCAqICgwLjI4ICsgMC43MiAqIHN1blNpZGUpICogMC45O1xuICAgICAgICAgIGdsX0ZyYWdDb2xvciA9IHZlYzQodUNvbG9yICogKDEuMSArIHN1blNpZGUgKiAwLjQpLCBhbHBoYSk7XG4gICAgICAgIH1cbiAgICAgIGAsXG4gICAgfSk7XG4gICAgZWFydGhHcm91cC5hZGQobmV3IFRIUkVFLk1lc2goYXRtb0dlbywgYXRtb01hdCkpO1xuICAgIHNjZW5lLmFkZChlYXJ0aEdyb3VwKTtcbiAgfVxuXG4gIHByaXZhdGUgYnVpbGREZXJlbGljdEh1bGtzKHNjZW5lOiBUSFJFRS5TY2VuZSwgdGVtcGxhdGU6IFRIUkVFLkdyb3VwKTogdm9pZCB7XG4gICAgY29uc3QgcGxhY2VtZW50czogQXJyYXk8eyBwb3M6IFtudW1iZXIsIG51bWJlciwgbnVtYmVyXTsgcm90OiBbbnVtYmVyLCBudW1iZXIsIG51bWJlcl07IHNjYWxlOiBudW1iZXIgfT4gPSBbXG4gICAgICB7IHBvczogWy01NiwgMTQsIC03Ml0sIHJvdDogWzAuMTgsIDAuNjIsIC0wLjI1XSwgc2NhbGU6IDEuMzUgfSxcbiAgICAgIHsgcG9zOiBbNjgsIC0xOCwgLTY0XSwgcm90OiBbLTAuMjIsIC0wLjg1LCAwLjMxXSwgc2NhbGU6IDEuMjUgfSxcbiAgICAgIHsgcG9zOiBbMjIsIDQyLCAtMTE4XSwgcm90OiBbMC4zNSwgMS4xNSwgMC4xNF0sIHNjYWxlOiAxLjQ1IH0sXG4gICAgICB7IHBvczogWy03OCwgLTI4LCA0OF0sIHJvdDogWy0wLjE0LCAyLjM1LCAtMC4yXSwgc2NhbGU6IDEuMyB9LFxuICAgICAgeyBwb3M6IFs3NCwgMjYsIDY2XSwgcm90OiBbMC4yNSwgLTIuMSwgMC4xOF0sIHNjYWxlOiAxLjIgfSxcbiAgICBdO1xuXG4gICAgZm9yIChjb25zdCBwIG9mIHBsYWNlbWVudHMpIHtcbiAgICAgIGNvbnN0IGh1bGsgPSB0ZW1wbGF0ZS5jbG9uZSh0cnVlKTtcbiAgICAgIGh1bGsucG9zaXRpb24uc2V0KHAucG9zWzBdLCBwLnBvc1sxXSwgcC5wb3NbMl0pO1xuICAgICAgaHVsay5yb3RhdGlvbi5zZXQocC5yb3RbMF0sIHAucm90WzFdLCBwLnJvdFsyXSk7XG4gICAgICBodWxrLnNjYWxlLnNldFNjYWxhcihwLnNjYWxlKTtcblxuICAgICAgaHVsay50cmF2ZXJzZSgoY2hpbGQpID0+IHtcbiAgICAgICAgaWYgKChjaGlsZCBhcyBUSFJFRS5NZXNoKS5pc01lc2gpIHtcbiAgICAgICAgICBjb25zdCBtZXNoID0gY2hpbGQgYXMgVEhSRUUuTWVzaDtcbiAgICAgICAgICBtZXNoLmNhc3RTaGFkb3cgPSB0cnVlO1xuICAgICAgICAgIG1lc2gucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgICAgICAgY29uc3QgbWF0ID0gbWVzaC5tYXRlcmlhbCBhcyBUSFJFRS5NZXNoU3RhbmRhcmRNYXRlcmlhbDtcbiAgICAgICAgICBpZiAobWF0ICYmIG1hdC5uYW1lICYmIG1hdC5uYW1lLmluY2x1ZGVzKCdIdWxrQmVhY29uJykpIHtcbiAgICAgICAgICAgIGNvbnN0IGNsb25lZE1hdCA9IG1hdC5jbG9uZSgpO1xuICAgICAgICAgICAgbWVzaC5tYXRlcmlhbCA9IGNsb25lZE1hdDtcbiAgICAgICAgICAgIHRoaXMuYmVhY29uTWF0ZXJpYWxzLnB1c2goY2xvbmVkTWF0KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0pO1xuXG4gICAgICBzY2VuZS5hZGQoaHVsayk7XG4gICAgICAvLyBBZGQgdHdvIG92ZXJsYXBwaW5nIGJvdW5kaW5nIHNwaGVyZXMgYWxvbmcgdGhlIGNydWlzZXIgaHVsbCBmb3IgZmFpciBjb3ZlciBjb2xsaXNpb25cbiAgICAgIGNvbnN0IGZvcndhcmQgPSBuZXcgVEhSRUUuVmVjdG9yMygwLCAwLCAtMSkuYXBwbHlFdWxlcihodWxrLnJvdGF0aW9uKTtcbiAgICAgIGNvbnN0IGNlbnRlciA9IGh1bGsucG9zaXRpb24uY2xvbmUoKTtcbiAgICAgIHRoaXMub2JzdGFjbGVzLnB1c2goe1xuICAgICAgICBjZW50ZXI6IGNlbnRlci5jbG9uZSgpLmFkZFNjYWxlZFZlY3Rvcihmb3J3YXJkLCA3ICogcC5zY2FsZSksXG4gICAgICAgIHJhZGl1czogOS41ICogcC5zY2FsZSxcbiAgICAgICAga2luZDogJ2h1bGsnLFxuICAgICAgfSk7XG4gICAgICB0aGlzLm9ic3RhY2xlcy5wdXNoKHtcbiAgICAgICAgY2VudGVyOiBjZW50ZXIuY2xvbmUoKS5hZGRTY2FsZWRWZWN0b3IoZm9yd2FyZCwgLTcgKiBwLnNjYWxlKSxcbiAgICAgICAgcmFkaXVzOiA5LjUgKiBwLnNjYWxlLFxuICAgICAgICBraW5kOiAnaHVsaycsXG4gICAgICB9KTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGJ1aWxkQXN0ZXJvaWRzKHNjZW5lOiBUSFJFRS5TY2VuZSwgYXN0QTogVEhSRUUuR3JvdXAsIGFzdEI6IFRIUkVFLkdyb3VwKTogdm9pZCB7XG4gICAgbGV0IHNlZWQgPSA3MDc3O1xuICAgIGNvbnN0IHJhbmQgPSAoKSA9PiB7XG4gICAgICBzZWVkID0gKHNlZWQgKiA0ODI3MSkgJSAyMTQ3NDgzNjQ3O1xuICAgICAgcmV0dXJuIChzZWVkIC0gMSkgLyAyMTQ3NDgzNjQ2O1xuICAgIH07XG5cbiAgICBjb25zdCBjb3VudCA9IDM4O1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgY291bnQ7IGkrKykge1xuICAgICAgLy8gRGlzdHJpYnV0ZSBpbiBzcGhlcmljYWwgc2hlbGwga2VlcGluZyBzcGF3biBjb3JyaWRvciAoLVogZnJvbSAwLDAsMCkgY2xlYXJcbiAgICAgIGxldCB4ID0gMDtcbiAgICAgIGxldCB5ID0gMDtcbiAgICAgIGxldCB6ID0gMDtcbiAgICAgIGZvciAobGV0IGF0dGVtcHQgPSAwOyBhdHRlbXB0IDwgMjA7IGF0dGVtcHQrKykge1xuICAgICAgICBjb25zdCB0aGV0YSA9IHJhbmQoKSAqIE1hdGguUEkgKiAyO1xuICAgICAgICBjb25zdCBwaGkgPSBNYXRoLmFjb3MoMiAqIHJhbmQoKSAtIDEpO1xuICAgICAgICBjb25zdCBkaXN0ID0gMzAgKyByYW5kKCkgKiAxMTU7XG4gICAgICAgIHggPSBkaXN0ICogTWF0aC5zaW4ocGhpKSAqIE1hdGguY29zKHRoZXRhKTtcbiAgICAgICAgeSA9IGRpc3QgKiBNYXRoLmNvcyhwaGkpICogMC42ODtcbiAgICAgICAgeiA9IGRpc3QgKiBNYXRoLnNpbihwaGkpICogTWF0aC5zaW4odGhldGEpO1xuXG4gICAgICAgIC8vIEtlZXAgY2VudGVyIHNwYXduIHNpZ2h0bGluZSBjbGVhclxuICAgICAgICBpZiAoTWF0aC5oeXBvdCh4LCB5KSA8IDE4ICYmIHogPCAxNiAmJiB6ID4gLTY1KSBjb250aW51ZTtcbiAgICAgICAgLy8gQXZvaWQgb3ZlcmxhcHBpbmcgZXhpc3Rpbmcgb2JzdGFjbGVzXG4gICAgICAgIGxldCB0b29DbG9zZSA9IGZhbHNlO1xuICAgICAgICBmb3IgKGNvbnN0IG9icyBvZiB0aGlzLm9ic3RhY2xlcykge1xuICAgICAgICAgIGlmIChvYnMuY2VudGVyLmRpc3RhbmNlVG9TcXVhcmVkKG5ldyBUSFJFRS5WZWN0b3IzKHgsIHksIHopKSA8IChvYnMucmFkaXVzICsgMTApICoqIDIpIHtcbiAgICAgICAgICAgIHRvb0Nsb3NlID0gdHJ1ZTtcbiAgICAgICAgICAgIGJyZWFrO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgICBpZiAoIXRvb0Nsb3NlKSBicmVhaztcbiAgICAgIH1cblxuICAgICAgY29uc3QgdGVtcGxhdGUgPSBpICUgMiA9PT0gMCA/IGFzdEEgOiBhc3RCO1xuICAgICAgY29uc3Qgcm9jayA9IHRlbXBsYXRlLmNsb25lKHRydWUpO1xuICAgICAgY29uc3Qgc2NhbGUgPSAwLjc1ICsgcmFuZCgpICogMi4xNTtcbiAgICAgIHJvY2sucG9zaXRpb24uc2V0KHgsIHksIHopO1xuICAgICAgcm9jay5yb3RhdGlvbi5zZXQocmFuZCgpICogTWF0aC5QSSwgcmFuZCgpICogTWF0aC5QSSwgcmFuZCgpICogTWF0aC5QSSk7XG4gICAgICByb2NrLnNjYWxlLnNldFNjYWxhcihzY2FsZSk7XG5cbiAgICAgIHJvY2sudHJhdmVyc2UoKGNoaWxkKSA9PiB7XG4gICAgICAgIGlmICgoY2hpbGQgYXMgVEhSRUUuTWVzaCkuaXNNZXNoKSB7XG4gICAgICAgICAgY2hpbGQuY2FzdFNoYWRvdyA9IHRydWU7XG4gICAgICAgICAgY2hpbGQucmVjZWl2ZVNoYWRvdyA9IHRydWU7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuXG4gICAgICBzY2VuZS5hZGQocm9jayk7XG4gICAgICB0aGlzLm9ic3RhY2xlcy5wdXNoKHtcbiAgICAgICAgY2VudGVyOiByb2NrLnBvc2l0aW9uLmNsb25lKCksXG4gICAgICAgIHJhZGl1czogMy4xICogc2NhbGUsXG4gICAgICAgIGtpbmQ6ICdhc3Rlcm9pZCcsXG4gICAgICB9KTtcbiAgICAgIHRoaXMucm90YXRpbmdQcm9wcy5wdXNoKHtcbiAgICAgICAgbWVzaDogcm9jayxcbiAgICAgICAgcm90VmVsOiBuZXcgVEhSRUUuVmVjdG9yMyhcbiAgICAgICAgICAocmFuZCgpIC0gMC41KSAqIDAuMjIsXG4gICAgICAgICAgKHJhbmQoKSAtIDAuNSkgKiAwLjIyLFxuICAgICAgICAgIChyYW5kKCkgLSAwLjUpICogMC4xNlxuICAgICAgICApLFxuICAgICAgfSk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBidWlsZFNwYWNlRHVzdChzY2VuZTogVEhSRUUuU2NlbmUpOiB2b2lkIHtcbiAgICBjb25zdCBjb3VudCA9IDI4MDtcbiAgICBjb25zdCBwb3NpdGlvbnMgPSBuZXcgRmxvYXQzMkFycmF5KGNvdW50ICogMyk7XG4gICAgY29uc3QgaGFsZiA9IHRoaXMuZHVzdEJveEhhbGY7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBjb3VudDsgaSsrKSB7XG4gICAgICBwb3NpdGlvbnNbaSAqIDNdID0gKE1hdGgucmFuZG9tKCkgKiAyIC0gMSkgKiBoYWxmO1xuICAgICAgcG9zaXRpb25zW2kgKiAzICsgMV0gPSAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIGhhbGY7XG4gICAgICBwb3NpdGlvbnNbaSAqIDMgKyAyXSA9IChNYXRoLnJhbmRvbSgpICogMiAtIDEpICogaGFsZjtcbiAgICB9XG4gICAgY29uc3QgZ2VvID0gbmV3IFRIUkVFLkJ1ZmZlckdlb21ldHJ5KCk7XG4gICAgZ2VvLnNldEF0dHJpYnV0ZSgncG9zaXRpb24nLCBuZXcgVEhSRUUuQnVmZmVyQXR0cmlidXRlKHBvc2l0aW9ucywgMykpO1xuICAgIGNvbnN0IG1hdCA9IG5ldyBUSFJFRS5Qb2ludHNNYXRlcmlhbCh7XG4gICAgICBjb2xvcjogMHg5Y2Q4ZmYsXG4gICAgICBzaXplOiAwLjMyLFxuICAgICAgdHJhbnNwYXJlbnQ6IHRydWUsXG4gICAgICBvcGFjaXR5OiAwLjU1LFxuICAgICAgZGVwdGhXcml0ZTogZmFsc2UsXG4gICAgfSk7XG4gICAgdGhpcy5kdXN0UG9zaXRpb25zID0gcG9zaXRpb25zO1xuICAgIHRoaXMuZHVzdFBvaW50cyA9IG5ldyBUSFJFRS5Qb2ludHMoZ2VvLCBtYXQpO1xuICAgIHRoaXMuZHVzdFBvaW50cy5mcnVzdHVtQ3VsbGVkID0gZmFsc2U7XG4gICAgc2NlbmUuYWRkKHRoaXMuZHVzdFBvaW50cyk7XG4gIH1cblxuICBwdWJsaWMgdXBkYXRlKGR0OiBudW1iZXIsIGZvY3VzUG9zOiBUSFJFRS5WZWN0b3IzKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuZWFydGhNZXNoKSB7XG4gICAgICB0aGlzLmVhcnRoTWVzaC5yb3RhdGlvbi55ICs9IGR0ICogMC4wMDg7XG4gICAgfVxuXG4gICAgZm9yIChjb25zdCBycCBvZiB0aGlzLnJvdGF0aW5nUHJvcHMpIHtcbiAgICAgIHJwLm1lc2gucm90YXRpb24ueCArPSBycC5yb3RWZWwueCAqIGR0O1xuICAgICAgcnAubWVzaC5yb3RhdGlvbi55ICs9IHJwLnJvdFZlbC55ICogZHQ7XG4gICAgICBycC5tZXNoLnJvdGF0aW9uLnogKz0gcnAucm90VmVsLnogKiBkdDtcbiAgICB9XG5cbiAgICAvLyBQdWxzZSBkZXJlbGljdCBoYXphcmQgYmVhY29uc1xuICAgIHRoaXMuYmVhY29uVGltZSArPSBkdDtcbiAgICBjb25zdCBwdWxzZSA9IDEuMiArIE1hdGguc2luKHRoaXMuYmVhY29uVGltZSAqIDQuMikgKiAxLjE7XG4gICAgZm9yIChjb25zdCBtYXQgb2YgdGhpcy5iZWFjb25NYXRlcmlhbHMpIHtcbiAgICAgIG1hdC5lbWlzc2l2ZUludGVuc2l0eSA9IE1hdGgubWF4KDAuMiwgcHVsc2UgKiAxLjYpO1xuICAgIH1cblxuICAgIC8vIFdyYXAgc3BhY2UgZHVzdCBwYXJ0aWNsZXMgc21vb3RobHkgYXJvdW5kIHRoZSBwbGF5ZXIgc28gM0QgbW90aW9uIGFsd2F5cyBwb3BzXG4gICAgaWYgKHRoaXMuZHVzdFBvaW50cyAmJiB0aGlzLmR1c3RQb3NpdGlvbnMpIHtcbiAgICAgIGNvbnN0IGhhbGYgPSB0aGlzLmR1c3RCb3hIYWxmO1xuICAgICAgY29uc3Qgc3BhbiA9IGhhbGYgKiAyO1xuICAgICAgY29uc3QgYXJyID0gdGhpcy5kdXN0UG9zaXRpb25zO1xuICAgICAgZm9yIChsZXQgaSA9IDA7IGkgPCBhcnIubGVuZ3RoOyBpICs9IDMpIHtcbiAgICAgICAgbGV0IGR4ID0gYXJyW2ldIC0gZm9jdXNQb3MueDtcbiAgICAgICAgbGV0IGR5ID0gYXJyW2kgKyAxXSAtIGZvY3VzUG9zLnk7XG4gICAgICAgIGxldCBkeiA9IGFycltpICsgMl0gLSBmb2N1c1Bvcy56O1xuICAgICAgICBpZiAoZHggPiBoYWxmKSBhcnJbaV0gLT0gc3BhbjtcbiAgICAgICAgZWxzZSBpZiAoZHggPCAtaGFsZikgYXJyW2ldICs9IHNwYW47XG4gICAgICAgIGlmIChkeSA+IGhhbGYpIGFycltpICsgMV0gLT0gc3BhbjtcbiAgICAgICAgZWxzZSBpZiAoZHkgPCAtaGFsZikgYXJyW2kgKyAxXSArPSBzcGFuO1xuICAgICAgICBpZiAoZHogPiBoYWxmKSBhcnJbaSArIDJdIC09IHNwYW47XG4gICAgICAgIGVsc2UgaWYgKGR6IDwgLWhhbGYpIGFycltpICsgMl0gKz0gc3BhbjtcbiAgICAgIH1cbiAgICAgIHRoaXMuZHVzdFBvaW50cy5nZW9tZXRyeS5hdHRyaWJ1dGVzLnBvc2l0aW9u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UyxRQUFRLEdBQUcsQ0FBQztBQUNyQixjQUFVLFFBQVE7QUFDbEIsY0FBVSxTQUFTO0FBQUEsRUFDckI7QUFDQSxlQUFhO0FBQ2IsU0FBTyxpQkFBaUIsVUFBVSxZQUFZO0FBRTlDLFdBQVMsaUJBQWlCLG9CQUFvQixDQUFDLE1BQU07QUFDbkQsTUFBRSxlQUFlO0FBQUEsRUFDbkIsQ0FBQztBQUdELFFBQU0sYUFBYSxJQUFJLFdBQVc7QUFDbEMsUUFBTSxZQUFZLElBQVUscUJBQWM7QUFFMUMsUUFBTSxDQUFDLGNBQWMsV0FBVyxlQUFlLFVBQVUsVUFBVSxVQUFVLFlBQVksSUFDdkYsTUFBTSxRQUFRLElBQUk7QUFBQSxJQUNoQixXQUFXLFVBQVUsb0NBQW9DO0FBQUEsSUFDekQsV0FBVyxVQUFVLGlDQUFpQztBQUFBLElBQ3RELFdBQVcsVUFBVSxpQ0FBaUM7QUFBQSxJQUN0RCxXQUFXLFVBQVUsaUNBQWlDO0FBQUEsSUFDdEQsV0FBVyxVQUFVLDhCQUE4QjtBQUFBLElBQ25ELFdBQVcsVUFBVSw4QkFBOEI7QUFBQSxJQUNuRCxVQUFVLFVBQVUsbUNBQW1DO0FBQUEsRUFDekQsQ0FBQztBQUVILFFBQU0sU0FBdUI7QUFBQSxJQUMzQixVQUFVLGFBQWE7QUFBQSxJQUN2QixPQUFPLFVBQVU7QUFBQSxJQUNqQixXQUFXLGNBQWM7QUFBQSxJQUN6QixjQUFjLFNBQVM7QUFBQSxJQUN2QixXQUFXLFNBQVM7QUFBQSxJQUNwQixXQUFXLFNBQVM7QUFBQSxJQUNwQjtBQUFBLEVBQ0Y7QUFFQSxRQUFNLE9BQU8sSUFBSSxvQkFBb0IsT0FBTyxRQUFRLFVBQVUsV0FBVyxNQUFNO0FBQy9FLFNBQU8sT0FBTyxLQUFLLFVBQVU7QUFFN0IsUUFBTSxRQUFRLElBQVUsYUFBTTtBQUM5QixRQUFNLFVBQVUsQ0FBQyxRQUFzQjtBQUNyQywwQkFBc0IsT0FBTztBQUM3QixVQUFNLE9BQU8sR0FBRztBQUNoQixVQUFNLEtBQUssS0FBSyxJQUFJLE1BQU0sTUFBTSxTQUFTLENBQUM7QUFDMUMsU0FBSyxLQUFLLEVBQUU7QUFDWixhQUFTLE9BQU87QUFBQSxFQUNsQjtBQUNBLHdCQUFzQixPQUFPO0FBQy9CO0FBRUEsVUFBVSxFQUFFLE1BQU0sQ0FBQyxRQUFRO0FBQ3pCLFVBQVEsTUFBTSwrQ0FBK0MsR0FBRztBQUNsRSxDQUFDOyIsCiAgIm5hbWVzIjogWyJUSFJFRSIsICJUSFJFRSIsICJUSFJFRSJdCn0K
