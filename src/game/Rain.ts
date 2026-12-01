import * as THREE from 'three';
import { disposeObject3D } from '../utils/dispose';

/** Streaked rain as LineSegments, recycled in a box around the play area. */
export class Rain {
  readonly group: THREE.Group;

  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.LineBasicMaterial;
  private readonly lines: THREE.LineSegments;
  private readonly drops: Array<{ x: number; y: number; z: number; v: number }>;
  private readonly count: number;
  private readonly positions: Float32Array;
  private windX = -2.4;

  constructor(count = 1400) {
    this.count = count;
    this.drops = [];
    this.positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i += 1) {
      this.drops.push(this.spawn(true));
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({
      color: '#8ea6c0',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.lines = new THREE.LineSegments(this.geometry, this.material);
    this.lines.frustumCulled = false;
    this.group = new THREE.Group();
    this.group.add(this.lines);
    this.group.visible = true;
  }

  private spawn(initial: boolean) {
    return {
      x: -48 + Math.random() * 96,
      y: initial ? Math.random() * 42 : 34 + Math.random() * 10,
      z: -70 + Math.random() * 95,
      v: 26 + Math.random() * 12,
    };
  }

  setIntensity(storm: number): void {
    // 0..1 storm maps to how many drops are drawn
    const visible = Math.floor(this.count * (0.35 + 0.65 * Math.min(1, storm)));
    this.lines.geometry.setDrawRange(0, visible * 2);
    this.material.opacity = 0.16 + 0.16 * Math.min(1, storm);
    this.windX = -2.4 - storm * 3.2;
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; i += 1) {
      const d = this.drops[i];
      d.y -= d.v * dt;
      d.x += this.windX * dt;
      if (d.y < 0.2) {
        const fresh = this.spawn(false);
        d.x = fresh.x;
        d.y = fresh.y;
        d.z = fresh.z;
        d.v = fresh.v;
      }
      const o = i * 6;
      const streak = 0.5 + d.v * 0.035;
      this.positions[o] = d.x;
      this.positions[o + 1] = d.y;
      this.positions[o + 2] = d.z;
      this.positions[o + 3] = d.x - this.windX * 0.05;
      this.positions[o + 4] = d.y + streak;
      this.positions[o + 5] = d.z;
    }
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  setFrozen(frozen: boolean): void {
    this.group.visible = !frozen;
  }

  dispose(): void {
    disposeObject3D(this.group);
    this.geometry.dispose();
    this.material.dispose();
  }
}
