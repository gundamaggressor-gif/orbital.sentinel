import * as THREE from 'three';

export interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fromPlayer: boolean;
  damage: number;
  radius: number;
  life: number;
}

export interface RepairPickup {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  life: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  baseScale: number;
  spin: boolean;
}

interface ShockRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

export class VfxSystem {
  public readonly projectiles: Projectile[] = [];
  public readonly pickups: RepairPickup[] = [];
  private readonly particles: SparkParticle[] = [];
  private readonly rings: ShockRing[] = [];
  private readonly scene: THREE.Scene;

  private readonly boltGeo: THREE.CylinderGeometry;
  private readonly playerBoltMat: THREE.MeshBasicMaterial;
  private readonly scoutBoltMat: THREE.MeshBasicMaterial;
  private readonly commanderBoltMat: THREE.MeshBasicMaterial;

  private readonly sparkGeo: THREE.BoxGeometry;
  private readonly yellowSparkMat: THREE.MeshBasicMaterial;
  private readonly orangeSparkMat: THREE.MeshBasicMaterial;
  private readonly cyanTrailMat: THREE.MeshBasicMaterial;
  private readonly debrisGeo: THREE.TetrahedronGeometry;
  private readonly debrisMat: THREE.MeshStandardMaterial;
  private readonly ringGeo: THREE.RingGeometry;

  private readonly flashLight: THREE.PointLight;
  private flashTimer = 0;

  private readonly upVec = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.boltGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.5, 6);
    this.playerBoltMat = new THREE.MeshBasicMaterial({ color: 0x3efcf0 });
    this.scoutBoltMat = new THREE.MeshBasicMaterial({ color: 0xffaa22 });
    this.commanderBoltMat = new THREE.MeshBasicMaterial({ color: 0xff3b8d });

    this.sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.55);
    this.yellowSparkMat = new THREE.MeshBasicMaterial({ color: 0xffe84d });
    this.orangeSparkMat = new THREE.MeshBasicMaterial({ color: 0xff8c1a });
    this.cyanTrailMat = new THREE.MeshBasicMaterial({ color: 0x4ef6ff, transparent: true, opacity: 0.85 });

    this.debrisGeo = new THREE.TetrahedronGeometry(0.38, 0);
    this.debrisMat = new THREE.MeshStandardMaterial({
      color: 0x565d68,
      emissive: 0xff5a14,
      emissiveIntensity: 1.4,
      roughness: 0.6,
      flatShading: true,
    });

    this.ringGeo = new THREE.RingGeometry(0.65, 1.0, 20);

    this.flashLight = new THREE.PointLight(0xffcf55, 0, 48, 2);
    this.scene.add(this.flashLight);
  }

  public spawnProjectile(opts: {
    origin: THREE.Vector3;
    direction: THREE.Vector3;
    speed: number;
    fromPlayer: boolean;
    damage: number;
    kind: 'player' | 'scout' | 'commander';
  }): void {
    const mat =
      opts.kind === 'player'
        ? this.playerBoltMat
        : opts.kind === 'commander'
          ? this.commanderBoltMat
          : this.scoutBoltMat;

    const mesh = new THREE.Mesh(this.boltGeo, mat);
    mesh.position.copy(opts.origin);
    const dir = opts.direction.clone().normalize();
    mesh.quaternion.setFromUnitVectors(this.upVec, dir);
    if (opts.kind === 'commander') {
      mesh.scale.set(1.75, 1.4, 1.75);
    } else if (opts.kind === 'player') {
      mesh.scale.set(1.15, 1.25, 1.15);
    }
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      pos: opts.origin.clone(),
      vel: dir.multiplyScalar(opts.speed),
      fromPlayer: opts.fromPlayer,
      damage: opts.damage,
      radius: opts.kind === 'commander' ? 0.85 : 0.55,
      life: 2.3,
    });
  }

  public spawnHitSparks(pos: THREE.Vector3, count = 14): void {
    for (let i = 0; i < count; i++) {
      const mat = i % 3 === 0 ? this.orangeSparkMat : this.yellowSparkMat;
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1
      )
        .normalize()
        .multiplyScalar(10 + Math.random() * 18);
      mesh.lookAt(pos.clone().add(vel));
      this.scene.add(mesh);
      const maxLife = 0.22 + Math.random() * 0.24;
      this.particles.push({
        mesh,
        vel,
        life: maxLife,
        maxLife,
        baseScale: 0.7 + Math.random() * 0.8,
        spin: false,
      });
    }
  }

  public spawnBoostTrail(pos: THREE.Vector3, backDir: THREE.Vector3): void {
    const mesh = new THREE.Mesh(this.sparkGeo, this.cyanTrailMat);
    mesh.position.copy(pos);
    const vel = backDir
      .clone()
      .multiplyScalar(8 + Math.random() * 6)
      .add(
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
      spin: false,
    });
  }

  public spawnExplosion(pos: THREE.Vector3, isBig = false): void {
    const sparkCount = isBig ? 34 : 22;
    this.spawnHitSparks(pos, sparkCount);

    // Tumbling fiery debris chunks
    const chunkCount = isBig ? 14 : 8;
    for (let i = 0; i < chunkCount; i++) {
      const mesh = new THREE.Mesh(this.debrisGeo, this.debrisMat);
      mesh.position.copy(pos);
      const vel = new THREE.Vector3(
        Math.random() * 2 - 1,
        Math.random() * 2 - 1,
        Math.random() * 2 - 1
      )
        .normalize()
        .multiplyScalar(6 + Math.random() * (isBig ? 22 : 15));
      this.scene.add(mesh);
      const maxLife = 0.65 + Math.random() * 0.55;
      this.particles.push({
        mesh,
        vel,
        life: maxLife,
        maxLife,
        baseScale: isBig ? 1.45 : 1.0,
        spin: true,
      });
    }

    // Expanding shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: isBig ? 0xff4ea6 : 0xffe44d,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.copy(pos);
    ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    this.scene.add(ring);
    this.rings.push({
      mesh: ring,
      life: 0.48,
      maxLife: 0.48,
      maxScale: isBig ? 14 : 8.5,
    });

    // Brief dynamic flash light
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = isBig ? 240 : 140;
    this.flashTimer = 0.24;
  }

  public spawnRepairPickup(pos: THREE.Vector3): void {
    const group = new THREE.Group();
    group.position.copy(pos);

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshBasicMaterial({ color: 0x35ff9a })
    );
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(1.05, 1.32, 16),
      new THREE.MeshBasicMaterial({ color: 0x8dffca, side: THREE.DoubleSide })
    );
    group.add(core);
    group.add(halo);
    this.scene.add(group);

    this.pickups.push({ mesh: group, pos: pos.clone(), life: 18 });
  }

  public removeProjectile(index: number): void {
    const p = this.projectiles[index];
    this.scene.remove(p.mesh);
    this.projectiles.splice(index, 1);
  }

  public removePickup(index: number): void {
    const pk = this.pickups[index];
    this.scene.remove(pk.mesh);
    this.pickups.splice(index, 1);
  }

  public update(dt: number, cameraPos: THREE.Vector3): void {
    // Update projectiles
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

    // Update sparks & debris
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

    // Update shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.Material).dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.mesh.scale.setScalar(0.5 + progress * r.maxScale);
      r.mesh.lookAt(cameraPos);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.85;
    }

    // Update repair pickups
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

    // Flash light decay
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      this.flashLight.intensity *= Math.max(0, 1 - dt * 12);
    } else if (this.flashLight.intensity > 0) {
      this.flashLight.intensity = 0;
    }
  }

  public clearAll(): void {
    while (this.projectiles.length > 0) this.removeProjectile(0);
    while (this.pickups.length > 0) this.removePickup(0);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles.length = 0;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      (r.mesh.material as THREE.Material).dispose();
    }
    this.rings.length = 0;
    this.flashLight.intensity = 0;
    this.flashTimer = 0;
  }
}
