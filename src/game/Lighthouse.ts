import * as THREE from 'three';
import { disposeObject3D } from '../utils/dispose';

export type BeamState = {
  direction: THREE.Vector3;
  yaw: number;
};

const BEAM_RANGE = 80;
const BEAM_HALF_ANGLE = 0.15;

function glowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 236, 200, 0.9)');
  grad.addColorStop(0.35, 'rgba(255, 214, 150, 0.35)');
  grad.addColorStop(1, 'rgba(255, 200, 120, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function moonTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.42, size * 0.4, 4, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(226, 235, 248, 1)');
  grad.addColorStop(0.42, 'rgba(200, 214, 235, 0.9)');
  grad.addColorStop(0.5, 'rgba(160, 178, 205, 0.25)');
  grad.addColorStop(1, 'rgba(140, 160, 190, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function bandTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // weathered bone-white tower, two dark bands near the lamp
  ctx.fillStyle = '#c9c3b2';
  ctx.fillRect(0, 0, w, h);
  const band = (y: number, height: number) => {
    ctx.fillStyle = '#2a2e33';
    ctx.fillRect(0, y, w, height);
  };
  band(0, 26);
  band(64, 20);
  // grime streaks
  ctx.fillStyle = 'rgba(30, 34, 38, 0.22)';
  for (let i = 0; i < 26; i += 1) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const len = 14 + Math.random() * 40;
    ctx.fillRect(x, y, 1.5, len);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  return tex;
}

export class Lighthouse {
  readonly group = new THREE.Group();
  readonly lampPosition: THREE.Vector3;
  readonly beamHalfAngle = BEAM_HALF_ANGLE;
  readonly beamRange = BEAM_RANGE;

  private readonly yawGroup = new THREE.Group();
  private readonly pitchGroup = new THREE.Group();
  private readonly spot: THREE.SpotLight;
  private readonly spotTarget = new THREE.Object3D();
  private readonly cones: THREE.Mesh[] = [];
  private readonly halo: THREE.Sprite;

  constructor() {
    this.lampPosition = new THREE.Vector3(13, 22.6, 16.2);

    // ---- rock headland the tower stands on
    const rockMat = new THREE.MeshStandardMaterial({ color: '#20262c', roughness: 0.95, metalness: 0.02, flatShading: true });
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    for (let i = 0; i < 14; i += 1) {
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const s = 2.4 + Math.random() * 3.2;
      rock.scale.set(s, s * 0.62, s * 1.2);
      rock.position.set(13 + (Math.random() - 0.5) * 9, s * 0.28, 16.5 + (Math.random() - 0.5) * 7);
      rock.rotation.set(Math.random(), Math.random() * 6, Math.random() * 0.4);
      rock.castShadow = false;
      this.group.add(rock);
    }
    // plinth
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.4, 2.6, 10), rockMat);
    plinth.position.set(13, 1.1, 16.2);
    this.group.add(plinth);

    // ---- tower
    const towerTex = bandTexture();
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 2.05, 13.5, 14, 1),
      new THREE.MeshStandardMaterial({ map: towerTex, roughness: 0.8, metalness: 0.04 }),
    );
    tower.position.set(13, 2.4 + 13.5 / 2, 16.2);
    this.group.add(tower);

    // gallery deck
    const galleryMat = new THREE.MeshStandardMaterial({ color: '#1c2126', roughness: 0.6, metalness: 0.3 });
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 0.5, 14), galleryMat);
    gallery.position.set(13, 16.3, 16.2);
    this.group.add(gallery);
    const railGeo = new THREE.TorusGeometry(2.42, 0.05, 6, 20);
    const rail = new THREE.Mesh(railGeo, galleryMat);
    rail.rotation.x = Math.PI / 2;
    rail.position.set(13, 17.1, 16.2);
    this.group.add(rail);
    for (let i = 0; i < 10; i += 1) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.75, 5), galleryMat);
      const a = (i / 10) * Math.PI * 2;
      post.position.set(13 + Math.cos(a) * 2.42, 16.85, 16.2 + Math.sin(a) * 2.42);
      this.group.add(post);
    }

    // lamp room
    const lampGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.15, 1.5, 12, 1, true),
      new THREE.MeshStandardMaterial({
        color: '#1a2129',
        emissive: '#ffd9a0',
        emissiveIntensity: 1.6,
        roughness: 0.25,
        metalness: 0.1,
        side: THREE.DoubleSide,
      }),
    );
    lampGlass.position.set(13, 17.35, 16.2);
    this.group.add(lampGlass);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(1.6, 1.2, 12),
      new THREE.MeshStandardMaterial({ color: '#262b30', roughness: 0.5, metalness: 0.4 }),
    );
    cap.position.set(13, 18.7, 16.2);
    this.group.add(cap);
    // lamp core + halo
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 10),
      new THREE.MeshBasicMaterial({ color: '#fff3d6' }),
    );
    core.position.copy(this.lampPosition);
    this.group.add(core);

    this.halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture(),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0.6,
        fog: false,
      }),
    );
    this.halo.scale.set(7, 7, 1);
    this.halo.position.copy(this.lampPosition);
    this.group.add(this.halo);

    // ---- lights
    const lampLight = new THREE.PointLight('#ffd9a0', 60, 60, 1.6);
    lampLight.position.copy(this.lampPosition);
    this.group.add(lampLight);

    this.spot = new THREE.SpotLight('#ffe3b0', 9000, BEAM_RANGE + 10, BEAM_HALF_ANGLE * 1.25, 0.45, 1.8);
    this.spot.position.copy(this.lampPosition);
    this.spotTarget.position.set(0, 0, -60);
    this.group.add(this.spot);
    this.group.add(this.spotTarget);
    this.spot.target = this.spotTarget;

    // ---- beam cones (visual)
    this.yawGroup.position.copy(this.lampPosition);
    this.pitchGroup.position.set(0, 0, 0);
    this.yawGroup.add(this.pitchGroup);
    this.group.add(this.yawGroup);

    const coneSpec: Array<{ rTop: number; spread: number; opacity: number }> = [
      { rTop: 0.35, spread: 1.0, opacity: 0.32 },
      { rTop: 0.7, spread: 1.55, opacity: 0.07 },
    ];
    for (const spec of coneSpec) {
      const rBottom = Math.tan(BEAM_HALF_ANGLE * spec.spread * 1.25) * BEAM_RANGE;
      const geo = new THREE.CylinderGeometry(spec.rTop, rBottom, BEAM_RANGE, 26, 1, true);
      geo.translate(0, -BEAM_RANGE / 2, 0);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uOpacity: { value: spec.opacity } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uOpacity;
          varying vec2 vUv;
          varying vec3 vWorld;
          void main() {
            float fade = pow(clamp(vUv.y, 0.0, 1.0), 1.15);
            float dist = length(cameraPosition - vWorld);
            float nearFade = smoothstep(1.5, 7.0, dist);
            gl_FragColor = vec4(vec3(1.0, 0.88, 0.66), fade * uOpacity * nearFade);
          }
        `,
      });
      const cone = new THREE.Mesh(geo, mat);
      cone.frustumCulled = false;
      this.cones.push(cone);
      this.pitchGroup.add(cone);
    }

    // ---- moon
    const moon = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: moonTexture(), transparent: true, depthWrite: false, opacity: 0.95, fog: false }),
    );
    moon.scale.set(20, 20, 1);
    moon.position.set(-60, 22, -140);
    this.group.add(moon);

  }

  /** yaw in radians, 0 = straight out to sea (-Z); pitch slight downward. */
  setBeam(yaw: number, direction: THREE.Vector3): void {
    this.yawGroup.rotation.y = -yaw;
    this.pitchGroup.rotation.x = -0.16;
    this.spotTarget.position.copy(this.lampPosition).addScaledVector(direction, BEAM_RANGE);
    this.spot.target.updateMatrixWorld();
  }

  update(time: number): void {
    // lamp flicker: a slow breath plus tiny noise
    const flicker = 0.92 + 0.08 * Math.sin(time * 1.7) + 0.04 * Math.sin(time * 13.1);
    this.halo.material.opacity = 0.5 * flicker;
    this.halo.scale.setScalar(4.2 + 0.3 * flicker);
  }

  dispose(): void {
    disposeObject3D(this.group);
  }
}
