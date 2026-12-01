import * as THREE from 'three';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer } from '../core/Renderer';
import { createSeededRandom } from '../utils/random';
import { disposeObject3D } from '../utils/dispose';
import { Ocean, waveHeight } from './Ocean';
import { Lighthouse } from './Lighthouse';
import { Ship, setCurrent, type ShipKind } from './Ship';
import { buildRocks, buildShore, type RockCollider } from './Rocks';
import { Rain } from './Rain';
import { AudioSystem } from '../systems/AudioSystem';

type GameState = 'title' | 'playing' | 'gameover';

const BEAM_RANGE = 80;
const BEAM_HALF_ANGLE = 0.15;
const GATE = { x: 0, z: -14, half: 4.4 };
const DOCK = new THREE.Vector3(0, 0, 5);
const MAX_WRECKS = 3;
const MAX_ACTIVE_SHIPS = 10;

const FOG_COLOR = new THREE.Color('#0a1018');
const SKY_BASE = new THREE.Color('#070b12');
const FLASH_COLOR = new THREE.Color('#2c3d55');

export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(46, 1, 0.5, 300);
  private readonly camBase = new THREE.Vector3(1, 21, 40);
  private readonly loop = new Loop(
    (delta, elapsed) => this.update(delta, elapsed),
    () => this.render(),
  );

  private readonly ocean = new Ocean(FOG_COLOR);
  private readonly lighthouse = new Lighthouse();
  private readonly rain = new Rain(1400);
  private readonly audio = new AudioSystem();
  private ships: Ship[] = [];
  private rockColliders: RockCollider[] = [];
  private fx: Array<{ mesh: THREE.Mesh; age: number; life: number }> = [];

  private hemi!: THREE.HemisphereLight;
  private moonLight!: THREE.DirectionalLight;

  private rng = createSeededRandom(1);
  private state: GameState = 'title';
  private wave = 1;
  private saved = 0;
  private wrecks = 0;
  private shipsToSpawn = 0;
  private spawnTimer = 0;
  private intermission = 0;
  private elapsed = 0;
  private animTime = 0;
  private reducedMotion = false;
  private pausedForScreenshot = false;
  private frame = 0;

  private pointerX = 0.5;
  private beamYaw = 0;
  private beamTargetYaw = 0;
  private beamDir = new THREE.Vector3(0, 0, -1);
  private beamDirH = new THREE.Vector2(0, -1);

  private flashAge = 999;
  private nextFlash = 6;
  private pendingThunder = -1;
  private shake = 0;
  private current = new THREE.Vector2(-1, 0.4);

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.renderer.toneMappingExposure = 1.15;

    this.scene.background = SKY_BASE.clone();
    this.scene.fog = new THREE.Fog(FOG_COLOR.clone(), 30, 140);

    this.buildScene();

    window.addEventListener('pointermove', this.onPointerMove);
    document.querySelector('#start-button')?.addEventListener('click', this.onStart);
    document.querySelector('#restart-button')?.addEventListener('click', this.onRestart);
    window.addEventListener('keydown', this.onKeyDown);

    resizeRenderer(this.renderer, this.camera, 2);
    this.installTestHooks();
    this.publishDiagnostics();
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('keydown', this.onKeyDown);
    this.audio.dispose();
    for (const ship of this.ships) ship.dispose();
    this.rain.dispose();
    this.ocean.dispose();
    this.lighthouse.dispose();
    disposeObject3D(this.scene);
    this.renderer.dispose();
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
  }

  // ---------------------------------------------------------------- scene

  private buildScene(): void {
    this.camera.position.copy(this.camBase);
    this.camera.lookAt(-1, 2, -18);

    this.hemi = new THREE.HemisphereLight('#20303f', '#05070a', 0.5);
    this.scene.add(this.hemi);

    this.moonLight = new THREE.DirectionalLight('#93aacb', 0.55);
    this.moonLight.position.set(-40, 55, -55);
    this.scene.add(this.moonLight);

    // stars
    const starGeo = new THREE.BufferGeometry();
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const theta = this.rng() * Math.PI * 2;
      const phi = this.rng() * Math.PI * 0.42;
      const r = 210;
      starPos[i * 3] = Math.cos(theta) * Math.sin(phi + 0.25) * r;
      starPos[i * 3 + 1] = Math.cos(phi) * r * 0.5 + 40;
      starPos[i * 3 + 2] = Math.sin(theta) * Math.sin(phi + 0.25) * r - 40;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#c8d6ea', size: 1.1, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: false }),
    );
    stars.frustumCulled = false;
    this.scene.add(stars);

    this.scene.add(this.ocean.mesh);
    this.scene.add(this.lighthouse.group);

    const rocks = buildRocks(this.rng);
    this.rockColliders = rocks.colliders;
    this.scene.add(rocks.group);
    this.scene.add(buildShore(this.rng));

    // gate beacons
    const beaconMat = new THREE.MeshStandardMaterial({ color: '#1a1f24', roughness: 0.8 });
    const addBeacon = (x: number, color: string, lightColor: string) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.4, 6), beaconMat);
      post.position.set(x, 1.2, GATE.z);
      this.scene.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), new THREE.MeshBasicMaterial({ color }));
      cap.position.set(x, 3.1, GATE.z);
      this.scene.add(cap);
      const light = new THREE.PointLight(lightColor, 10, 14, 1.7);
      light.position.set(x, 3.1, GATE.z);
      this.scene.add(light);
    };
    addBeacon(-GATE.half - 0.6, '#6cf29a', '#57e08a');
    addBeacon(GATE.half + 0.6, '#f26d5c', '#e85f4e');

    this.scene.add(this.rain.group);
    this.rain.setIntensity(0.2);
  }

  // ---------------------------------------------------------------- control

  private readonly onPointerMove = (event: PointerEvent): void => {
    this.pointerX = Math.min(1, Math.max(0, event.clientX / this.canvas.clientWidth));
  };

  private readonly onStart = (): void => {
    this.audio.init();
    this.startRun();
  };

  private readonly onRestart = (): void => {
    this.audio.init();
    this.startRun();
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'KeyR' && this.state === 'gameover') {
      this.audio.init();
      this.startRun();
    }
  };

  private startRun(): void {
    for (const ship of this.ships) {
      this.scene.remove(ship.group);
      ship.dispose();
    }
    this.ships = [];
    for (const fx of this.fx) {
      this.scene.remove(fx.mesh);
      disposeObject3D(fx.mesh);
    }
    this.fx = [];
    this.state = 'playing';
    this.wave = 1;
    this.saved = 0;
    this.wrecks = 0;
    this.shipsToSpawn = 0;
    this.intermission = 0.8;
    this.spawnTimer = 0;
    this.hideOverlays();
    this.showHud(true);
    this.showBanner('storm wave 1');
  }

  private hideOverlays(): void {
    document.querySelector('#overlay-title')?.classList.add('hidden');
    document.querySelector('#overlay-gameover')?.classList.add('hidden');
  }

  private showHud(show: boolean): void {
    document.querySelector('#hud')?.classList.toggle('hidden', !show);
  }

  private showBanner(text: string): void {
    const banner = document.querySelector<HTMLElement>('#banner');
    if (!banner) return;
    banner.textContent = text;
    banner.classList.add('show');
    window.setTimeout(() => banner.classList.remove('show'), 2200);
  }

  // ---------------------------------------------------------------- update

  private update(delta: number, elapsed: number): void {
    void elapsed;
    this.frame += 1;
    if (this.pausedForScreenshot) {
      this.publishDiagnostics();
      return;
    }

    resizeRenderer(this.renderer, this.camera, 2);
    if (!this.reducedMotion) this.animTime += delta;
    if (this.state === 'playing') this.elapsed += delta;

    const storm = Math.min(1, (this.wave - 1) / 8);
    const amp = 0.55 + storm * 0.8;
    setCurrent(
      this.current.set(-(0.9 + storm * 1.8), 0.35).normalize().multiplyScalar(0.8 + storm * 1.1),
    );

    this.updateBeam(delta);
    this.updateLightning(delta);
    this.rain.update(this.reducedMotion ? 0 : delta);

    if (this.state === 'playing') {
      this.updateSpawning(delta, storm, amp);
      this.updateShips(delta);
      this.updateFx(delta);
      this.updateHud(storm);
    } else if (this.state === 'gameover') {
      this.updateShips(delta);
      this.updateFx(delta);
    }

    this.ocean.update(this.animTime, amp);
    this.ocean.uniforms.uLightPos.value.copy(this.lighthouse.lampPosition);
    this.ocean.uniforms.uLightDir.value.copy(this.beamDir).normalize();
    this.ocean.uniforms.uCosInner.value = Math.cos(BEAM_HALF_ANGLE * 0.6);
    this.ocean.uniforms.uCosOuter.value = Math.cos(BEAM_HALF_ANGLE * 1.35);
    this.ocean.uniforms.uBeamRange.value = BEAM_RANGE;
    this.ocean.uniforms.uFlash.value = this.flashEnvelope() * 0.85;

    this.lighthouse.update(this.animTime);

    // camera shake
    this.shake *= Math.exp(-delta * 2.6);
    const s = this.reducedMotion ? 0 : this.shake;
    this.camera.position.set(
      this.camBase.x + (Math.random() - 0.5) * s,
      this.camBase.y + (Math.random() - 0.5) * s,
      this.camBase.z + (Math.random() - 0.5) * s * 0.4,
    );
    this.camera.lookAt(-1, 2, -18);

    this.publishDiagnostics();
  }

  private updateBeam(delta: number): void {
    if (this.state === 'playing') {
      this.beamTargetYaw = THREE.MathUtils.lerp(-1.25, 1.15, this.pointerX);
    } else {
      // attract mode: slow sweep
      this.beamTargetYaw = Math.sin(this.animTime * 0.25) * 0.95;
    }
    this.beamYaw = THREE.MathUtils.lerp(this.beamYaw, this.beamTargetYaw, Math.min(1, delta * 7));
    const pitch = -0.16;
    this.beamDir.set(Math.sin(this.beamYaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(this.beamYaw) * Math.cos(pitch));
    this.beamDirH.set(this.beamDir.x, this.beamDir.z).normalize();
    this.lighthouse.setBeam(this.beamYaw, this.beamDir);
  }

  private isLit(x: number, z: number): boolean {
    const dx = x - this.lighthouse.lampPosition.x;
    const dz = z - this.lighthouse.lampPosition.z;
    const dist = Math.hypot(dx, dz);
    if (dist > BEAM_RANGE || z > this.lighthouse.lampPosition.z) return false;
    const cosA = (dx * this.beamDirH.x + dz * this.beamDirH.y) / dist;
    return cosA > Math.cos(BEAM_HALF_ANGLE * 0.85);
  }

  private updateSpawning(delta: number, storm: number, amp: number): void {
    void storm;
    void amp;
    const active = this.ships.filter((ship) => !ship.isResolved()).length;
    if (this.intermission > 0) {
      this.intermission -= delta;
      if (this.intermission <= 0) {
        this.shipsToSpawn = Math.min(9, 2 + this.wave);
        this.spawnTimer = 0;
      }
      return;
    }
    if (this.shipsToSpawn > 0 && active < MAX_ACTIVE_SHIPS) {
      this.spawnTimer -= delta;
      if (this.spawnTimer <= 0) {
        this.spawnShip();
        this.shipsToSpawn -= 1;
        this.spawnTimer = Math.max(1.8, 4.6 - this.wave * 0.3);
      }
    } else if (this.shipsToSpawn === 0 && active === 0) {
      // wave cleared
      this.wave += 1;
      this.intermission = 2.6;
      this.showBanner(`storm wave ${this.wave}`);
      this.rain.setIntensity(Math.min(1, (this.wave - 1) / 8));
    }
  }

  private spawnShip(): void {
    const side = this.rng() < 0.5 ? -1 : 1;
    const x = side * (10 + this.rng() * 22);
    const z = -68 - this.rng() * 14;
    const kinds: ShipKind[] = ['fishing', 'cargo', 'sloop'];
    const kind = kinds[Math.floor(this.rng() * kinds.length)];
    const ship = new Ship(kind, x, z, this.rng);
    this.ships.push(ship);
    this.scene.add(ship.group);
  }

  private updateShips(delta: number): void {
    const env = {
      time: this.animTime,
      amp: this.ocean.uniforms.uAmp.value,
      current: this.current,
      rockColliders: this.rockColliders,
      gate: GATE,
      dock: DOCK,
    };
    for (const ship of this.ships) {
      if (ship.state === 'sailing' && this.isLit(ship.position.x, ship.position.z)) {
        ship.markLit();
      }
      ship.update(delta, env);
      if (ship.state === 'wrecked' && ship.wreckTimerJustStarted()) {
        this.wrecks += 1;
        this.shake = Math.min(1.1, this.shake + 0.55);
        this.audio.wreck();
        this.spawnSplash(ship.position.x, ship.position.z);
        if (this.wrecks >= MAX_WRECKS) this.endRun();
      }
      if (ship.state === 'saved' && ship.saveTimerJustStarted()) {
        this.saved += 1;
        this.audio.chime();
      }
      if (ship.isGone()) {
        this.scene.remove(ship.group);
        ship.dispose();
      }
    }
    this.ships = this.ships.filter((ship) => !ship.isGone());
  }

  private updateFx(delta: number): void {
    for (const fx of this.fx) {
      fx.age += delta;
      const t = fx.age / fx.life;
      const mat = fx.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 0.7 * (1 - t));
      fx.mesh.scale.setScalar(1 + t * 5);
      fx.mesh.position.y = waveHeight(fx.mesh.position.x, fx.mesh.position.z, this.animTime, this.ocean.uniforms.uAmp.value) + 0.2;
    }
    this.fx = this.fx.filter((fx) => {
      if (fx.age >= fx.life) {
        this.scene.remove(fx.mesh);
        disposeObject3D(fx.mesh);
        return false;
      }
      return true;
    });
  }

  private spawnSplash(x: number, z: number): void {
    for (let i = 0; i < 3; i += 1) {
      const geo = new THREE.RingGeometry(0.6, 0.85, 24);
      const mat = new THREE.MeshBasicMaterial({
        color: '#cfe3f2',
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(x + (this.rng() - 0.5) * 2, 0.3, z + (this.rng() - 0.5) * 2);
      this.fx.push({ mesh: ring, age: -i * 0.12, life: 1.4 });
      this.scene.add(ring);
    }
  }

  private updateLightning(delta: number): void {
    this.flashAge += delta;
    if (this.flashAge > this.nextFlash) {
      this.flashAge = 0;
      this.nextFlash = 6 + this.rng() * 9;
      this.pendingThunder = 0.35 + this.rng() * 0.8;
    }
    const flash = this.flashEnvelope();
    this.hemi.intensity = 0.5 + flash * 2.4;
    this.moonLight.intensity = 0.55 + flash * 3.2;
    const bg = this.scene.background as THREE.Color;
    bg.copy(SKY_BASE).lerp(FLASH_COLOR, Math.min(1, flash * 0.8));

    if (this.pendingThunder > 0) {
      this.pendingThunder -= delta;
      if (this.pendingThunder <= 0) {
        this.pendingThunder = -1;
        if (this.audio.ready) this.audio.thunder();
        this.shake = Math.min(1.1, this.shake + 0.4);
      }
    }
  }

  private flashEnvelope(): number {
    const t = this.flashAge;
    if (t > 1.4) return 0;
    const spike1 = Math.exp(-t * 9) * (t < 0.1 ? 1 : 0.5);
    const spike2 = Math.exp(-Math.pow(t - 0.3, 2) * 260) * 0.7;
    return Math.min(1.2, spike1 + spike2);
  }

  private endRun(): void {
    this.state = 'gameover';
    this.showHud(false);
    const overlay = document.querySelector('#overlay-gameover');
    const line = document.querySelector('#final-line');
    if (line) line.textContent = `You brought ${this.saved} ship${this.saved === 1 ? '' : 's'} home through wave ${this.wave}.`;
    overlay?.classList.remove('hidden');
  }

  private updateHud(storm: number): void {
    const savedEl = document.querySelector<HTMLElement>('#stat-saved');
    const waveEl = document.querySelector<HTMLElement>('#stat-wave');
    const fill = document.querySelector<HTMLElement>('#storm-fill');
    const pips = document.querySelectorAll<HTMLElement>('#hull-pips .pip');
    if (savedEl) savedEl.textContent = String(this.saved);
    if (waveEl) waveEl.textContent = String(this.wave);
    if (fill) fill.style.width = `${8 + storm * 92}%`;
    pips.forEach((pip, i) => pip.classList.toggle('lost', i < this.wrecks));
  }

  // ---------------------------------------------------------------- render

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- hooks

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.rng = createSeededRandom(value);
      },
      setState: (name: string) => {
        if (name !== 'title' && name !== 'active-play' && name !== 'complete') {
          throw new Error(`Unknown test state: ${name}`);
        }
        if (name === 'active-play') {
          this.startRun();
        } else if (name === 'complete') {
          this.startRun();
          this.saved = 6;
          this.wrecks = 3;
          this.endRun();
        } else {
          this.state = 'title';
          this.showHud(false);
          document.querySelector('#overlay-title')?.classList.remove('hidden');
        }
        this.render();
        this.publishDiagnostics();
        return { state: name };
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.pausedForScreenshot = paused;
        if (paused) {
          this.loop.stop();
          this.render();
        } else {
          this.loop.start();
        }
      },
      setReducedMotion: (enabled: boolean) => {
        this.reducedMotion = enabled;
        this.rain.setFrozen(enabled);
        this.shake = 0;
        this.render();
        this.publishDiagnostics();
      },
      hideDebugUi: (hidden: boolean) => {
        document.querySelector('#stats')?.classList.toggle('hidden', hidden);
      },
    };
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      elapsed: this.elapsed,
      state: this.state,
      saved: this.saved,
      wrecks: this.wrecks,
      wave: this.wave,
      shipsActive: this.ships.filter((ship) => !ship.isResolved()).length,
      beamYaw: this.beamYaw,
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
      },
    };
  }
}
