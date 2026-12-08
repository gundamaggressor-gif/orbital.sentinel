import * as THREE from 'three';

export interface ObstacleCollider {
  center: THREE.Vector3;
  radius: number;
  kind: 'asteroid' | 'hulk';
}

interface RotatingProp {
  mesh: THREE.Object3D;
  rotVel: THREE.Vector3;
}

export class SpaceWorld {
  public readonly obstacles: ObstacleCollider[] = [];
  private readonly rotatingProps: RotatingProp[] = [];
  private earthMesh: THREE.Mesh | null = null;
  private dustPoints: THREE.Points | null = null;
  private dustPositions: Float32Array | null = null;
  private readonly dustBoxHalf = 55;
  private beaconMaterials: THREE.MeshStandardMaterial[] = [];
  private beaconTime = 0;

  public build(
    scene: THREE.Scene,
    assets: {
      earthTexture: THREE.Texture;
      asteroidA: THREE.Group;
      asteroidB: THREE.Group;
      derelictHulk: THREE.Group;
    }
  ): void {
    this.buildSkyAndStars(scene);
    this.buildEarth(scene, assets.earthTexture);
    this.buildDerelictHulks(scene, assets.derelictHulk);
    this.buildAsteroids(scene, assets.asteroidA, assets.asteroidB);
    this.buildSpaceDust(scene);
  }

  private buildSkyAndStars(scene: THREE.Scene): void {
    scene.background = new THREE.Color(0x030612);

    // Subtle deep-space cosmic nebula gradient sphere
    const skyGeo = new THREE.SphereGeometry(920, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x030714) },
        uMid: { value: new THREE.Color(0x071329) },
        uBot: { value: new THREE.Color(0x0c1e3c) },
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
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // Crisp multi-tinted starfield
    const starCount = 2600;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const palette = [
      new THREE.Color(0xffffff),
      new THREE.Color(0xcce4ff),
      new THREE.Color(0xffe6b8),
      new THREE.Color(0x9ecaff),
    ];

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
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

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 2.2,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    scene.add(new THREE.Points(starGeo, starMat));
  }

  private buildEarth(scene: THREE.Scene, earthTex: THREE.Texture): void {
    earthTex.colorSpace = THREE.SRGBColorSpace;
    earthTex.wrapS = THREE.RepeatWrapping;
    earthTex.wrapT = THREE.ClampToEdgeWrapping;

    const earthGroup = new THREE.Group();
    // Prominent in the forward-left lower horizon so it frames the opening sightline dramatically
    earthGroup.position.set(-140, -125, -360);

    const earthGeo = new THREE.SphereGeometry(185, 42, 32);
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTex,
      roughness: 0.9,
      metalness: 0.04,
      emissive: new THREE.Color(0x0a1c38),
      emissiveIntensity: 0.14,
    });
    const earth = new THREE.Mesh(earthGeo, earthMat);
    earth.rotation.z = 0.36;
    earth.rotation.y = 0.8;
    earthGroup.add(earth);
    this.earthMesh = earth;

    // Atmospheric Fresnel glow shell
    const atmoGeo = new THREE.SphereGeometry(196, 36, 28);
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      uniforms: {
        uColor: { value: new THREE.Color(0x3ba8ff) },
        uSunDir: { value: new THREE.Vector3(0.7, 0.5, 0.5).normalize() },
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
      `,
    });
    earthGroup.add(new THREE.Mesh(atmoGeo, atmoMat));
    scene.add(earthGroup);
  }

  private buildDerelictHulks(scene: THREE.Scene, template: THREE.Group): void {
    const placements: Array<{ pos: [number, number, number]; rot: [number, number, number]; scale: number }> = [
      { pos: [-56, 14, -72], rot: [0.18, 0.62, -0.25], scale: 1.35 },
      { pos: [68, -18, -64], rot: [-0.22, -0.85, 0.31], scale: 1.25 },
      { pos: [22, 42, -118], rot: [0.35, 1.15, 0.14], scale: 1.45 },
      { pos: [-78, -28, 48], rot: [-0.14, 2.35, -0.2], scale: 1.3 },
      { pos: [74, 26, 66], rot: [0.25, -2.1, 0.18], scale: 1.2 },
    ];

    for (const p of placements) {
      const hulk = template.clone(true);
      hulk.position.set(p.pos[0], p.pos[1], p.pos[2]);
      hulk.rotation.set(p.rot[0], p.rot[1], p.rot[2]);
      hulk.scale.setScalar(p.scale);

      hulk.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat && mat.name && mat.name.includes('HulkBeacon')) {
            const clonedMat = mat.clone();
            mesh.material = clonedMat;
            this.beaconMaterials.push(clonedMat);
          }
        }
      });

      scene.add(hulk);
      // Add two overlapping bounding spheres along the cruiser hull for fair cover collision
      const forward = new THREE.Vector3(0, 0, -1).applyEuler(hulk.rotation);
      const center = hulk.position.clone();
      this.obstacles.push({
        center: center.clone().addScaledVector(forward, 7 * p.scale),
        radius: 9.5 * p.scale,
        kind: 'hulk',
      });
      this.obstacles.push({
        center: center.clone().addScaledVector(forward, -7 * p.scale),
        radius: 9.5 * p.scale,
        kind: 'hulk',
      });
    }
  }

  private buildAsteroids(scene: THREE.Scene, astA: THREE.Group, astB: THREE.Group): void {
    let seed = 7077;
    const rand = () => {
      seed = (seed * 48271) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const count = 38;
    for (let i = 0; i < count; i++) {
      // Distribute in spherical shell keeping spawn corridor (-Z from 0,0,0) clear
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

        // Keep center spawn sightline clear
        if (Math.hypot(x, y) < 18 && z < 16 && z > -65) continue;
        // Avoid overlapping existing obstacles
        let tooClose = false;
        for (const obs of this.obstacles) {
          if (obs.center.distanceToSquared(new THREE.Vector3(x, y, z)) < (obs.radius + 10) ** 2) {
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
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      scene.add(rock);
      this.obstacles.push({
        center: rock.position.clone(),
        radius: 3.1 * scale,
        kind: 'asteroid',
      });
      this.rotatingProps.push({
        mesh: rock,
        rotVel: new THREE.Vector3(
          (rand() - 0.5) * 0.22,
          (rand() - 0.5) * 0.22,
          (rand() - 0.5) * 0.16
        ),
      });
    }
  }

  private buildSpaceDust(scene: THREE.Scene): void {
    const count = 280;
    const positions = new Float32Array(count * 3);
    const half = this.dustBoxHalf;
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() * 2 - 1) * half;
      positions[i * 3 + 1] = (Math.random() * 2 - 1) * half;
      positions[i * 3 + 2] = (Math.random() * 2 - 1) * half;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9cd8ff,
      size: 0.32,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.dustPositions = positions;
    this.dustPoints = new THREE.Points(geo, mat);
    this.dustPoints.frustumCulled = false;
    scene.add(this.dustPoints);
  }

  public update(dt: number, focusPos: THREE.Vector3): void {
    if (this.earthMesh) {
      this.earthMesh.rotation.y += dt * 0.008;
    }

    for (const rp of this.rotatingProps) {
      rp.mesh.rotation.x += rp.rotVel.x * dt;
      rp.mesh.rotation.y += rp.rotVel.y * dt;
      rp.mesh.rotation.z += rp.rotVel.z * dt;
    }

    // Pulse derelict hazard beacons
    this.beaconTime += dt;
    const pulse = 1.2 + Math.sin(this.beaconTime * 4.2) * 1.1;
    for (const mat of this.beaconMaterials) {
      mat.emissiveIntensity = Math.max(0.2, pulse * 1.6);
    }

    // Wrap space dust particles smoothly around the player so 3D motion always pops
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
}
