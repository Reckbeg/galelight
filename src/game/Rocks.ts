import * as THREE from 'three';

export type RockCollider = { x: number; z: number; r: number };

export type RocksResult = {
  group: THREE.Group;
  colliders: RockCollider[];
};

/** Reef line with the harbor channel gap, plus the two shore headlands. */
export function buildRocks(rng: () => number): RocksResult {
  const group = new THREE.Group();
  const colliders: RockCollider[] = [];

  const rockMat = new THREE.MeshStandardMaterial({
    color: '#262e35',
    roughness: 0.95,
    metalness: 0.02,
    flatShading: true,
  });
  const wetRockMat = new THREE.MeshStandardMaterial({
    color: '#2e3840',
    roughness: 0.7,
    metalness: 0.05,
    flatShading: true,
  });

  const place = (x: number, z: number, r: number, wet: boolean) => {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), wet ? wetRockMat : rockMat);
    rock.scale.set(1 + rng() * 0.5, 0.55 + rng() * 0.4, 1 + rng() * 0.5);
    rock.position.set(x, r * 0.18, z);
    rock.rotation.set(rng() * 0.4, rng() * Math.PI * 2, rng() * 0.3);
    group.add(rock);
    colliders.push({ x, z, r: r * 0.9 });
  };

  // reef line, west of the gate
  for (let x = -34; x <= -7; x += 3.1 + rng() * 1.6) {
    place(x + (rng() - 0.5) * 2, -16.5 + (rng() - 0.5) * 5, 1.6 + rng() * 1.9, rng() > 0.4);
  }
  // reef line, east of the gate
  for (let x = 7; x <= 34; x += 3.1 + rng() * 1.6) {
    place(x + (rng() - 0.5) * 2, -16.5 + (rng() - 0.5) * 5, 1.6 + rng() * 1.9, rng() > 0.4);
  }
  // gate teeth
  place(-5.6, -15.5, 1.4, true);
  place(5.6, -15.5, 1.4, true);

  // shore headlands (west arm, east arm) framing the bay
  for (let x = -34; x <= -5; x += 3.4) {
    place(x + (rng() - 0.5) * 2.4, 12 + rng() * 8, 2.6 + rng() * 2.2, false);
  }
  for (let x = 6; x <= 36; x += 3.4) {
    place(x + (rng() - 0.5) * 2.4, 12 + rng() * 8, 2.6 + rng() * 2.2, false);
  }

  return { group, colliders };
}

/** Cliffs and harbor walls along the back of the bay. */
export function buildShore(rng: () => number): THREE.Group {
  const group = new THREE.Group();
  const cliffMat = new THREE.MeshStandardMaterial({ color: '#171c21', roughness: 0.95, flatShading: true });

  const westArm = new THREE.Mesh(new THREE.BoxGeometry(30, 9, 14), cliffMat);
  westArm.position.set(-21, 3.2, 19);
  westArm.rotation.y = 0.06;
  group.add(westArm);

  const eastArm = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 14), cliffMat);
  eastArm.position.set(21, 3.8, 19);
  eastArm.rotation.y = -0.05;
  group.add(eastArm);

  // harbor wall glow: warm dock lamps inside the bay
  const lampMat = new THREE.MeshBasicMaterial({ color: '#ffc47a' });
  for (const x of [-6.5, -3.5, 3.5, 6.5]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3, 5), cliffMat);
    post.position.set(x, 1.5, 10.5);
    group.add(post);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), lampMat);
    lamp.position.set(x, 3.1, 10.5);
    group.add(lamp);
    const light = new THREE.PointLight('#ffb46a', 14, 16, 1.7);
    light.position.set(x, 3.1, 10.5);
    group.add(light);
  }

  void rng;
  return group;
}
