import * as THREE from 'three';
import { disposeObject3D } from '../utils/dispose';
import { waveHeight } from './Ocean';

export type ShipKind = 'fishing' | 'cargo' | 'sloop';

function lanternGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 214, 150, 0.9)');
  grad.addColorStop(0.4, 'rgba(255, 190, 120, 0.28)');
  grad.addColorStop(1, 'rgba(255, 180, 100, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type ShipEnv = {
  time: number;
  amp: number;
  current: THREE.Vector2; // horizontal drift push, units/sec
  rockColliders: Array<{ x: number; z: number; r: number }>;
  gate: { x: number; z: number; half: number };
  dock: THREE.Vector3;
};

const GATE_MEMORY = 2.6; // seconds a lit ship remembers the course

export class Ship {
  readonly group = new THREE.Group();
  readonly kind: ShipKind;
  state: 'sailing' | 'entering' | 'wrecked' | 'saved' = 'sailing';

  private heading: number; // radians, 0 = +Z (toward shore)
  private speed = 3.2;
  private lantern: THREE.PointLight;
  private lanternMesh: THREE.Mesh;
  private hullMat: THREE.MeshStandardMaterial;
  private wanderPhase: number;
  private timeSinceLit = 999;
  private wreckTimer = 0;
  private saveTimer = 0;
  private wreckReported = false;
  private saveReported = false;
  private bobBase = 0.55;

  constructor(kind: ShipKind, x: number, z: number, rng: () => number) {
    this.kind = kind;
    this.group.position.set(x, 0, z);
    this.heading = Math.PI; // face shore (+Z)
    this.wanderPhase = rng() * Math.PI * 2;

    const palette: Record<ShipKind, { hull: string; deck: string }> = {
      fishing: { hull: '#3d4a52', deck: '#22282e' },
      cargo: { hull: '#4a3f38', deck: '#1d2126' },
      sloop: { hull: '#35424e', deck: '#242a30' },
    };
    const p = palette[kind];

    this.hullMat = new THREE.MeshStandardMaterial({ color: p.hull, roughness: 0.85, metalness: 0.05, flatShading: true });
    const deckMat = new THREE.MeshStandardMaterial({ color: p.deck, roughness: 0.9, metalness: 0.03, flatShading: true });

    const scale = kind === 'cargo' ? 1.5 : kind === 'sloop' ? 0.8 : 1.0;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.5 * scale, 0.9 * scale, 4.4 * scale), this.hullMat);
    hull.position.y = 0.2 * scale;
    this.group.add(hull);

    // bow wedge
    const bow = new THREE.Mesh(new THREE.ConeGeometry(0.75 * scale, 1.6 * scale, 4), this.hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0.2 * scale, 3.0 * scale);
    this.group.add(bow);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.2 * scale, 0.8 * scale, 1.4 * scale), deckMat);
    cabin.position.set(0, 0.95 * scale, -1.1 * scale);
    this.group.add(cabin);

    if (kind === 'cargo') {
      const hold = new THREE.Mesh(new THREE.BoxGeometry(1.3 * scale, 0.7 * scale, 1.8 * scale), deckMat);
      hold.position.set(0, 0.9 * scale, 0.9 * scale);
      this.group.add(hold);
    }

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * scale, 0.08 * scale, 2.6 * scale, 6), deckMat);
    mast.position.set(0, 1.8 * scale, 0.4 * scale);
    this.group.add(mast);

    this.lanternMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16 * scale, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#ffca7a' }),
    );
    this.lanternMesh.position.set(0, 3.0 * scale, 0.4 * scale);
    this.group.add(this.lanternMesh);

    this.lantern = new THREE.PointLight('#ffbe82', 22, 18, 1.7);
    this.lantern.position.copy(this.lanternMesh.position);
    this.group.add(this.lantern);

    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: lanternGlowTexture(),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.75,
        fog: false,
      }),
    );
    halo.scale.set(3.2, 3.2, 1);
    halo.position.copy(this.lanternMesh.position);
    this.group.add(halo);
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  markLit(): void {
    this.timeSinceLit = 0;
  }

  wreckTimerJustStarted(): boolean {
    if (this.state === 'wrecked' && !this.wreckReported) {
      this.wreckReported = true;
      return true;
    }
    return false;
  }

  saveTimerJustStarted(): boolean {
    if (this.state === 'saved' && !this.saveReported) {
      this.saveReported = true;
      return true;
    }
    return false;
  }

  isResolved(): boolean {
    return this.state === 'wrecked' || this.state === 'saved';
  }

  isGone(): boolean {
    return this.state === 'wrecked' && this.wreckTimer > 2.4;
  }

  update(dt: number, env: ShipEnv): void {
    this.timeSinceLit += dt;

    if (this.state === 'wrecked') {
      this.wreckTimer += dt;
      this.group.position.y -= dt * 0.85;
      this.group.rotation.z += dt * 0.5;
      this.group.rotation.x += dt * 0.22;
      this.lantern.intensity = Math.max(0, 9 - this.wreckTimer * 5);
      (this.lanternMesh.material as THREE.MeshBasicMaterial).color.multiplyScalar(1 - dt * 0.9);
      return;
    }

    if (this.state === 'saved') {
      this.saveTimer += dt;
      const fade = Math.max(0, 1 - this.saveTimer / 1.6);
      this.group.position.y += dt * 0.35;
      this.hullMat.opacity = fade;
      this.hullMat.transparent = true;
      this.lantern.intensity = 9 * fade;
      return;
    }

    // steering
    const litRecently = this.timeSinceLit < GATE_MEMORY;
    const target = new THREE.Vector3();
    let desired: number;
    if (this.state === 'entering') {
      target.copy(env.dock);
    } else if (litRecently) {
      target.set(env.gate.x, 0, env.gate.z);
    } else {
      // storm current + a slow personal wander pull them off the safe bearing
      this.wanderPhase += dt * 0.5;
      const wind = env.current;
      const wander = Math.sin(this.wanderPhase) * 0.25;
      desired = Math.atan2(wind.x + wander * 2.2, wind.y + 1.6);
      this.heading = rotateTowards(this.heading, desired, 0.14 * dt);
      this.speed = THREE.MathUtils.lerp(this.speed, 2.4, dt * 0.8);
      this.advance(dt);
      this.bob(env);
      return;
    }

    desired = Math.atan2(target.x - this.group.position.x, target.z - this.group.position.z);
    const turn = this.state === 'entering' ? 0.55 : 0.5;
    this.heading = rotateTowards(this.heading, desired, turn * dt);
    this.speed = THREE.MathUtils.lerp(this.speed, this.state === 'entering' ? 3.4 : 4.6, dt * 1.2);
    this.advance(dt);
    this.bob(env);

    // gate check
    if (this.state === 'sailing' && Math.abs(this.group.position.x - env.gate.x) < env.gate.half && this.group.position.z > env.gate.z + 1.5) {
      this.state = 'entering';
    }
    if (this.state === 'entering' && this.group.position.distanceTo(env.dock) < 2.2) {
      this.state = 'saved';
    }

    // reef collision
    for (const rock of env.rockColliders) {
      const dx = this.group.position.x - rock.x;
      const dz = this.group.position.z - rock.z;
      if (dx * dx + dz * dz < (rock.r + 1.1) * (rock.r + 1.1)) {
        this.state = 'wrecked';
        this.wreckTimer = 0;
        break;
      }
    }
  }

  private advance(dt: number): void {
    const drift = 1 - Math.min(1, this.timeSinceLit / 6) * 0.25;
    this.group.position.x += Math.sin(this.heading) * this.speed * dt * drift + env_current.x * dt * 0.35;
    this.group.position.z += Math.cos(this.heading) * this.speed * dt;
    this.group.rotation.y = this.heading + Math.PI;
  }

  private bob(env: ShipEnv): void {
    const { x, z } = this.group.position;
    const h = waveHeight(x, z, env.time, env.amp);
    this.group.position.y = h * 0.75 + this.bobBase;
    const hx = waveHeight(x + 1.2, z, env.time, env.amp);
    const hz = waveHeight(x, z + 1.2, env.time, env.amp);
    this.group.rotation.x = THREE.MathUtils.lerp(this.group.rotation.x, (h - hz) * 0.55, 0.12);
    this.group.rotation.z = THREE.MathUtils.lerp(this.group.rotation.z, (hx - h) * 0.55, 0.12);
  }

  dispose(): void {
    disposeObject3D(this.group);
  }
}

// module-level current, set by Game each frame (avoids threading it through)
const env_current = new THREE.Vector2(0, 0);
export function setCurrent(current: THREE.Vector2): void {
  env_current.copy(current);
}

function rotateTowards(from: number, to: number, maxStep: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  if (Math.abs(diff) <= maxStep) return to;
  return from + Math.sign(diff) * maxStep;
}
