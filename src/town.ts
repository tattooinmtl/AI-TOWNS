import * as THREE from 'three';

export interface TownLocation {
  name: string;
  position: THREE.Vector3;
}

const GROUND_SIZE = 64;
const ROAD_WIDTH = 7;

function addRoad(scene: THREE.Scene, horizontal: boolean) {
  const geo = horizontal
    ? new THREE.PlaneGeometry(GROUND_SIZE, ROAD_WIDTH)
    : new THREE.PlaneGeometry(ROAD_WIDTH, GROUND_SIZE);
  const mat = new THREE.MeshStandardMaterial({ color: 0x2e3138, roughness: 0.95 });
  const road = new THREE.Mesh(geo, mat);
  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.02;
  scene.add(road);
}

function addBuilding(scene: THREE.Scene, x: number, z: number, w: number, d: number, h: number, color: number) {
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 }),
  );
  body.position.set(x, h / 2, z);
  scene.add(body);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(w, d) * 0.75, h * 0.35, 4),
    new THREE.MeshStandardMaterial({ color: 0x54332e, roughness: 0.9 }),
  );
  roof.position.set(x, h + (h * 0.35) / 2, z);
  roof.rotation.y = Math.PI / 4;
  scene.add(roof);
}

function addTree(scene: THREE.Scene, x: number, z: number) {
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.24, 1.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 1 }),
  );
  trunk.position.set(x, 0.6, z);
  scene.add(trunk);

  const leaves = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.05, 0),
    new THREE.MeshStandardMaterial({ color: 0x3e7d4f, roughness: 0.95, flatShading: true }),
  );
  leaves.position.set(x, 1.9, z);
  scene.add(leaves);
}

function addLamp(scene: THREE.Scene, x: number, z: number) {
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6),
    new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.8 }),
  );
  post.position.set(x, 1.3, z);
  scene.add(post);

  const bulb = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffc247, emissiveIntensity: 0.8 }),
  );
  bulb.position.set(x, 2.7, z);
  scene.add(bulb);

  const light = new THREE.PointLight(0xffc247, 6, 10, 2);
  light.position.set(x, 2.6, z);
  scene.add(light);
}

export function buildTown(scene: THREE.Scene): TownLocation[] {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({ color: 0x4f6b45, roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  addRoad(scene, true);
  addRoad(scene, false);

  const locations: TownLocation[] = [];

  const placeBuilding = (name: string, x: number, z: number, w: number, d: number, h: number, color: number) => {
    addBuilding(scene, x, z, w, d, h, color);
    locations.push({ name, position: new THREE.Vector3(x, 0, z) });
  };

  // Northeast quadrant — civic square
  placeBuilding('Town Hall', 7, -7, 5, 5, 4.2, 0xb8a98c);
  placeBuilding('Cafe', 14, -5, 3.4, 3.4, 2.8, 0xc98d6b);
  placeBuilding('Library', 5, -14, 4, 3.4, 3.2, 0x8f9fb8);

  // Northwest quadrant — market row
  placeBuilding('Bakery', -7, -6, 3.4, 3.4, 2.6, 0xd9b08c);
  placeBuilding('Market', -14, -10, 4.4, 4.4, 3, 0xa3b18a);
  placeBuilding('House A', -6, -14, 3, 3, 2.4, 0xcdd5c0);

  // Southwest quadrant — residential
  placeBuilding('House B', -7, 7, 3, 3, 2.4, 0xb0c2b6);
  placeBuilding('House C', -14, 12, 3, 3, 2.4, 0xd8cbb4);

  // Southeast quadrant — pond side
  placeBuilding('Workshop', 7, 14, 4, 3.4, 2.8, 0x9a8873);

  // Pond (southeast corner)
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 24),
    new THREE.MeshStandardMaterial({ color: 0x3a6ea5, roughness: 0.15, metalness: 0.3 }),
  );
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(16, 0.03, 16);
  scene.add(pond);
  locations.push({ name: 'Pond', position: new THREE.Vector3(16, 0, 10.5) });

  // Park — tree grove (northwest corner)
  const grove = [
    [-16, -4], [-18, -7], [-14, -3.5], [-17, -10], [-19, -2],
  ] as const;
  for (const [x, z] of grove) addTree(scene, x, z);
  locations.push({ name: 'Park', position: new THREE.Vector3(-16, 0, -6) });

  // Scattered trees along edges
  for (const [x, z] of [[-20, 2], [20, 4], [3, 20], [-3, -20], [22, -14], [-22, 16]] as const) {
    addTree(scene, x, z);
  }

  // Lamp posts at the crossroads
  for (const [x, z] of [[4.5, 4.5], [-4.5, -4.5], [4.5, -4.5], [-4.5, 4.5]] as const) {
    addLamp(scene, x, z);
  }

  return locations;
}

export function addTownLighting(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0x8fa3c7, 0x2c3524, 0.9));
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(18, 24, 12);
  scene.add(sun);
}
