import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LoadedModels, OrbitalVanguardGame } from './game';

async function bootstrap(): Promise<void> {
  const glCanvas = document.getElementById('gl-canvas') as HTMLCanvasElement;
  const hudCanvas = document.getElementById('hud-canvas') as HTMLCanvasElement;

  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1600);

  // Balanced orbital lighting (sun key + bright Earth-bounce hemisphere fill + rim light)
  const hemiLight = new THREE.HemisphereLight(0xa8d4ff, 0x2b456d, 1.55);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff5e4, 3.1);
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

  const earthBounceLight = new THREE.DirectionalLight(0x4ca6ff, 1.25);
  earthBounceLight.position.set(-90, -70, -140);
  scene.add(earthBounceLight);

  // Post-processing pipeline (crisp glow for visors, thrusters, beams, and yellow hit sparks)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.30,
    0.40,
    1.02
  );
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  const handleResize = (): void => {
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
  window.addEventListener('resize', handleResize);

  glCanvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
  });

  // Load GLB models & Earth surface texture in parallel
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  const [sentinelGltf, scoutGltf, commanderGltf, hulkGltf, astAGltf, astBGltf, earthTexture] =
    await Promise.all([
      gltfLoader.loadAsync('assets/models/orbital_sentinel.glb'),
      gltfLoader.loadAsync('assets/models/scout_trooper.glb'),
      gltfLoader.loadAsync('assets/models/heavy_charger.glb'),
      gltfLoader.loadAsync('assets/models/derelict_hulk.glb'),
      gltfLoader.loadAsync('assets/models/asteroid_a.glb'),
      gltfLoader.loadAsync('assets/models/asteroid_b.glb'),
      texLoader.loadAsync('assets/textures/earth_surface.png'),
    ]);

  const models: LoadedModels = {
    sentinel: sentinelGltf.scene,
    scout: scoutGltf.scene,
    commander: commanderGltf.scene,
    derelictHulk: hulkGltf.scene,
    asteroidA: astAGltf.scene,
    asteroidB: astBGltf.scene,
    earthTexture,
  };

  const game = new OrbitalVanguardGame(scene, camera, glCanvas, hudCanvas, models);
  window.game = game.getHandle();

  const timer = new THREE.Timer();
  const animate = (now: number): void => {
    requestAnimationFrame(animate);
    timer.update(now);
    const dt = Math.min(0.05, timer.getDelta());
    game.step(dt);
    composer.render();
  };
  requestAnimationFrame(animate);
}

bootstrap().catch((err) => {
  console.error('Failed to bootstrap Orbital Vanguard Mecha:', err);
});
