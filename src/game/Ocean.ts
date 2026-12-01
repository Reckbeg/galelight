import * as THREE from 'three';

/**
 * Procedural night ocean. One shared wave function (TS + GLSL twins) drives the
 * vertex displacement, ship bobbing, and crest foam so everything agrees.
 */

export function waveHeight(x: number, z: number, t: number, amp: number): number {
  return (
    Math.sin(x * 0.16 + t * 0.9) * 0.45 * amp +
    Math.sin(z * 0.11 - t * 0.7) * 0.35 * amp +
    Math.sin((x + z) * 0.07 + t * 0.5) * 0.3 * amp +
    Math.sin((x * 0.5 - z) * 0.05 + t * 1.3) * 0.12 * amp
  );
}

export type OceanUniforms = {
  uTime: { value: number };
  uAmp: { value: number };
  uLightPos: { value: THREE.Vector3 };
  uLightDir: { value: THREE.Vector3 };
  uCosInner: { value: number };
  uCosOuter: { value: number };
  uBeamRange: { value: number };
  uBeamIntensity: { value: number };
  uFlash: { value: number };
  uMoonDir: { value: THREE.Vector3 };
  uFogColor: { value: THREE.Color };
  uFogNear: { value: number };
  uFogFar: { value: number };
};

const GLSL_WAVE = /* glsl */ `
float waveH(vec2 p, float t, float amp) {
  return sin(p.x * 0.16 + t * 0.9) * 0.45 * amp
       + sin(p.y * 0.11 - t * 0.7) * 0.35 * amp
       + sin((p.x + p.y) * 0.07 + t * 0.5) * 0.3 * amp
       + sin((p.x * 0.5 - p.y) * 0.05 + t * 1.3) * 0.12 * amp;
}
`;

export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly uniforms: OceanUniforms;

  constructor(fogColor: THREE.Color) {
    this.uniforms = {
      uTime: { value: 0 },
      uAmp: { value: 0.55 },
      uLightPos: { value: new THREE.Vector3() },
      uLightDir: { value: new THREE.Vector3(0, 0, -1) },
      uCosInner: { value: Math.cos(0.1) },
      uCosOuter: { value: Math.cos(0.2) },
      uBeamRange: { value: 80 },
      uBeamIntensity: { value: 1 },
      uFlash: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.42, 0.16, -0.89).normalize() },
      uFogColor: { value: fogColor.clone() },
      uFogNear: { value: 30 },
      uFogFar: { value: 140 },
    };

    const geometry = new THREE.PlaneGeometry(190, 150, 210, 150);
    geometry.rotateX(-Math.PI / 2);

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms as unknown as Record<string, THREE.IUniform>,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uAmp;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vHeight;
        ${GLSL_WAVE}
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float h = waveH(wp.xz, uTime, uAmp);
          wp.y += h;
          float e = 0.9;
          float hx = waveH(wp.xz + vec2(e, 0.0), uTime, uAmp) - h;
          float hz = waveH(wp.xz + vec2(0.0, e), uTime, uAmp) - h;
          vNormal = normalize(vec3(-hx / e, 1.0, -hz / e));
          vHeight = h;
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uLightPos;
        uniform vec3 uLightDir;
        uniform float uCosInner;
        uniform float uCosOuter;
        uniform float uBeamRange;
        uniform float uBeamIntensity;
        uniform float uFlash;
        uniform vec3 uMoonDir;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uAmp;
        uniform float uTime;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vHeight;
        ${GLSL_WAVE}
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        void main() {
          vec3 N = normalize(vNormal);
          // fine ripple detail for sparkle under the beam
          float r1 = noise(vWorld.xz * 1.7 + uTime * 1.2);
          float r2 = noise(vWorld.xz * 2.9 - uTime * 0.9);
          N = normalize(N + vec3(r1 - 0.5, 0.0, r2 - 0.5) * 0.22);

          vec3 V = normalize(cameraPosition - vWorld);
          float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

          vec3 deep = vec3(0.024, 0.048, 0.072);
          vec3 sky = vec3(0.11, 0.15, 0.20);
          vec3 col = mix(deep, sky, fres * 0.6 + 0.05);

          // moon glitter path
          vec3 Hm = normalize(uMoonDir + V);
          float moonSpec = pow(max(dot(N, Hm), 0.0), 240.0);
          col += vec3(0.42, 0.5, 0.62) * moonSpec * 0.95;

          // lighthouse beam on the water
          vec3 toLamp = uLightPos - vWorld;
          float dist = length(toLamp);
          vec3 Ld = toLamp / max(dist, 0.001);
          float spot = smoothstep(uCosOuter, uCosInner, dot(Ld, uLightDir));
          float atten = clamp(1.0 - dist / uBeamRange, 0.0, 1.0);
          atten *= atten;
          vec3 L = -Ld;
          vec3 Hb = normalize(L + V);
          float beamSpec = pow(max(dot(N, Hb), 0.0), 110.0);
          float beamDiff = max(dot(N, L), 0.0);
          col += vec3(1.0, 0.85, 0.58) * (beamDiff * 0.20 + beamSpec * 3.6) * spot * atten * uBeamIntensity;

          // lightning wash
          col += vec3(0.55, 0.62, 0.82) * uFlash * (0.3 + 0.7 * fres);

          // faint foam on crests
          float crest = smoothstep(uAmp * 0.42, uAmp * 0.85, vHeight);
          col += vec3(0.28, 0.34, 0.4) * crest * 0.14;

          float fd = distance(cameraPosition, vWorld);
          float fogF = smoothstep(uFogNear, uFogFar, fd);
          col = mix(col, uFogColor, fogF);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.position.set(0, 0, -30);
    this.mesh.frustumCulled = false;
  }

  update(time: number, amp: number): void {
    this.uniforms.uTime.value = time;
    this.uniforms.uAmp.value = amp;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
