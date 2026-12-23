import * as THREE from 'three';
import {
  createBarracksModel,
  createCentralCouncilModel,
  createCleanStationModel,
  createCookhouseModel,
  createDisputeMarkerModel,
  createFarmPlotModel,
  createForageGroveModel,
  createHouseModel,
  createUniqueResourceFacility,
  createWastePileModel,
} from './models';
import type {
  FarmPlotInstance,
  HouseInstance,
  HouseStyle,
  TownSpec,
  WastePileInstance,
} from './types';

export const WORLD_SIZE = 190;
export const PENTAGON_RADIUS = 37;
export const TERRITORY_RADIUS = 21.2;

export const TOWN_SPECS: TownSpec[] = [
  {
    id: 0,
    name: 'MiniMaxia',
    mayorName: 'Mayor MiniMax',
    providerId: 'minimax',
    uniqueResource: 'iron',
    uniqueResourceLabel: 'Iron Ore',
    color: 0xe11d48,
    accentColor: 0xfb7185,
    hexColor: '#fb7185',
    center: new THREE.Vector3(),
    territoryRadius: TERRITORY_RADIUS,
  },
  {
    id: 1,
    name: 'Nvidian Reach',
    mayorName: 'Mayor Nemotron',
    providerId: 'nvidia',
    uniqueResource: 'crystal',
    uniqueResourceLabel: 'Silicon Crystal',
    color: 0x76b900,
    accentColor: 0xa3e635,
    hexColor: '#84cc16',
    center: new THREE.Vector3(),
    territoryRadius: TERRITORY_RADIUS,
  },
  {
    id: 2,
    name: 'Reflectia',
    mayorName: 'Mayor Beam',
    providerId: 'reflection',
    uniqueResource: 'herbs',
    uniqueResourceLabel: 'Elixir Herbs',
    color: 0x0ea5e9,
    accentColor: 0x38bdf8,
    hexColor: '#38bdf8',
    center: new THREE.Vector3(),
    territoryRadius: TERRITORY_RADIUS,
  },
  {
    id: 3,
    name: 'Amdoria',
    mayorName: 'Mayor Instella',
    providerId: 'amd',
    uniqueResource: 'timber',
    uniqueResourceLabel: 'Hardwood Timber',
    color: 0xf97316,
    accentColor: 0xfb923c,
    hexColor: '#fb923c',
    center: new THREE.Vector3(),
    territoryRadius: TERRITORY_RADIUS,
  },
  {
    id: 4,
    name: 'CoArena Bastion',
    mayorName: 'Mayor Arena',
    providerId: 'coarena',
    uniqueResource: 'stone',
    uniqueResourceLabel: 'Carved Stone',
    color: 0xa855f7,
    accentColor: 0xc084fc,
    hexColor: '#c084fc',
    center: new THREE.Vector3(),
    territoryRadius: TERRITORY_RADIUS,
  },
];

// Populate pentagon coordinates
for (let i = 0; i < TOWN_SPECS.length; i++) {
  const angle = (i / TOWN_SPECS.length) * Math.PI * 2 - Math.PI / 2;
  TOWN_SPECS[i].center.set(Math.cos(angle) * PENTAGON_RADIUS, 0, Math.sin(angle) * PENTAGON_RADIUS);
}

export interface TownFacilities {
  spec: TownSpec;
  cookhousePos: THREE.Vector3;
  foragePos: THREE.Vector3;
  cleanStationPos: THREE.Vector3;
  uniqueFacilityPos: THREE.Vector3;
  barracksPos: THREE.Vector3;
  houses: HouseInstance[];
  farmPlots: FarmPlotInstance[];
  wastePiles: WastePileInstance[];
  borderRingMat: THREE.MeshStandardMaterial;
}

export interface BuiltWorld {
  towns: TownFacilities[];
  councilSeatPositions: THREE.Vector3[];
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  lampMaterials: THREE.MeshStandardMaterial[];
  spawnHouseInWorld: (
    ownerTownId: number,
    style: HouseStyle,
    position: THREE.Vector3,
    encroachingOnTownId: number | null,
  ) => HouseInstance;
  spawnWasteInWorld: (townId: number, position: THREE.Vector3) => WastePileInstance;
  removeHouseFromWorld: (house: HouseInstance) => void;
  removeWasteFromWorld: (townId: number, waste: WastePileInstance) => void;
}

function addRoadSegment(scene: THREE.Scene, a: THREE.Vector3, b: THREE.Vector3, width: number, color = 0x333842) {
  const diff = b.clone().sub(a);
  diff.y = 0;
  const len = diff.length();
  const mid = a.clone().add(b).multiplyScalar(0.5);

  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(width, len),
    new THREE.MeshStandardMaterial({ color, roughness: 0.95 }),
  );
  road.rotation.order = 'YXZ';
  road.rotation.y = Math.atan2(diff.x, diff.z);
  road.rotation.x = -Math.PI / 2;
  road.position.set(mid.x, 0.025, mid.z);
  road.receiveShadow = true;
  scene.add(road);
}

function addTree(scene: THREE.Scene, x: number, z: number, scale = 1) {
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18 * scale, 0.26 * scale, 1.3 * scale, 6),
    new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 1 }),
  );
  trunk.position.y = 0.65 * scale;
  group.add(trunk);

  const foliageColor = scale > 1.05 ? 0x2e6f40 : 0x3d8450;
  const leaves = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.1 * scale, 0),
    new THREE.MeshStandardMaterial({ color: foliageColor, roughness: 0.92, flatShading: true }),
  );
  leaves.position.y = 1.95 * scale;
  leaves.castShadow = true;
  group.add(leaves);

  group.position.set(x, 0, z);
  scene.add(group);
}

function makeTownBannerSprite(spec: TownSpec): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 84;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 13, 22, 0.86)';
  ctx.beginPath();
  ctx.roundRect(4, 4, 312, 76, 14);
  ctx.fill();

  ctx.strokeStyle = spec.hexColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.fillText(spec.name, 160, 34);

  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = spec.hexColor;
  ctx.fillText(`${spec.providerId.toUpperCase()} • ${spec.uniqueResourceLabel}`, 160, 60);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(7.5, 1.95, 1);
  return sprite;
}

let houseCounter = 1;
let wasteCounter = 1;

export function buildFiveTownsWorld(scene: THREE.Scene): BuiltWorld {
  // 1. Main Meadow Terrain + Outer Horizon Skirt
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x3e5c38, roughness: 0.98 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Subtle central stone plaza apron
  const centralApron = new THREE.Mesh(
    new THREE.CircleGeometry(14.5, 36),
    new THREE.MeshStandardMaterial({ color: 0x454b57, roughness: 0.92 }),
  );
  centralApron.rotation.x = -Math.PI / 2;
  centralApron.position.y = 0.03;
  scene.add(centralApron);

  // 2. Central Weekly Summit Council Rotunda at (0,0,0)
  const council = createCentralCouncilModel(TOWN_SPECS.map((t) => t.color));
  scene.add(council.group);

  // 3. Radial Roads from Center to all 5 Towns + Inter-Town Trade Ring Roads
  const lampMaterials: THREE.MeshStandardMaterial[] = [];
  for (let i = 0; i < TOWN_SPECS.length; i++) {
    const curr = TOWN_SPECS[i].center;
    const next = TOWN_SPECS[(i + 1) % TOWN_SPECS.length].center;
    addRoadSegment(scene, new THREE.Vector3(0, 0, 0), curr, 3.2, 0x363b46);
    addRoadSegment(scene, curr, next, 2.5, 0x433d36);

    // Lamp post halfway along radial avenue
    const mid = curr.clone().multiplyScalar(0.5);
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 2.8, 6),
      new THREE.MeshStandardMaterial({ color: 0x1e222b }),
    );
    post.position.set(mid.x + 2.1, 1.4, mid.z + 2.1);
    scene.add(post);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe099,
      emissive: 0xffb833,
      emissiveIntensity: 0.9,
    });
    lampMaterials.push(bulbMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), bulbMat);
    bulb.position.set(mid.x + 2.1, 2.9, mid.z + 2.1);
    scene.add(bulb);
  }

  const towns: TownFacilities[] = [];

  const spawnHouseInWorld = (
    ownerTownId: number,
    style: HouseStyle,
    position: THREE.Vector3,
    encroachingOnTownId: number | null,
  ): HouseInstance => {
    const spec = TOWN_SPECS[ownerTownId];
    const id = `house_${houseCounter++}`;
    const built = createHouseModel(style, spec.color, houseCounter);
    built.group.position.copy(position);
    // Face loosely toward owner town center or central road
    const lookTarget = spec.center.clone().lerp(new THREE.Vector3(0, 0, 0), 0.35);
    built.group.lookAt(lookTarget.x, position.y, lookTarget.z);
    scene.add(built.group);

    let disputeMarker: THREE.Group | undefined;
    if (encroachingOnTownId !== null) {
      disputeMarker = createDisputeMarkerModel(TOWN_SPECS[encroachingOnTownId].color);
      disputeMarker.position.copy(position);
      scene.add(disputeMarker);
    }

    const capacity = style === 'manor' ? 2 : style === 'loft' ? 4 : 3;
    const house: HouseInstance = {
      id,
      ownerTownId,
      style,
      position: position.clone(),
      capacity,
      occupants: 0,
      hp: 100,
      maxHp: 100,
      buildProgress: style === 'manor' ? 1 : 0.25,
      encroachingOnTownId,
      mesh: built.group,
      windowMaterials: built.windowMaterials,
      disputeMarker,
    };
    towns[ownerTownId]?.houses.push(house);
    return house;
  };

  const spawnWasteInWorld = (townId: number, position: THREE.Vector3): WastePileInstance => {
    const mesh = createWastePileModel();
    mesh.position.copy(position);
    scene.add(mesh);
    const waste: WastePileInstance = {
      id: `waste_${wasteCounter++}`,
      townId,
      position: position.clone(),
      amount: 1.0,
      mesh,
    };
    towns[townId]?.wastePiles.push(waste);
    return waste;
  };

  const removeHouseFromWorld = (house: HouseInstance) => {
    scene.remove(house.mesh);
    if (house.disputeMarker) scene.remove(house.disputeMarker);
    const list = towns[house.ownerTownId]?.houses;
    if (list) {
      const idx = list.indexOf(house);
      if (idx >= 0) list.splice(idx, 1);
    }
  };

  const removeWasteFromWorld = (townId: number, waste: WastePileInstance) => {
    scene.remove(waste.mesh);
    const list = towns[townId]?.wastePiles;
    if (list) {
      const idx = list.indexOf(waste);
      if (idx >= 0) list.splice(idx, 1);
    }
  };

  // 4. Construct Each of the 5 Towns
  for (let i = 0; i < TOWN_SPECS.length; i++) {
    const spec = TOWN_SPECS[i];
    const c = spec.center;

    // Local town plaza disc
    const townGround = new THREE.Mesh(
      new THREE.CircleGeometry(15.5, 28),
      new THREE.MeshStandardMaterial({ color: 0x4b6340, roughness: 0.96 }),
    );
    townGround.rotation.x = -Math.PI / 2;
    townGround.position.set(c.x, 0.015, c.z);
    townGround.receiveShadow = true;
    scene.add(townGround);

    // Territory boundary ring (radius = 21.2 so neighbors sit right at the border!)
    const borderRingMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      emissive: spec.color,
      emissiveIntensity: 0.35,
      roughness: 0.6,
      transparent: true,
      opacity: 0.65,
    });
    const borderRing = new THREE.Mesh(
      new THREE.RingGeometry(spec.territoryRadius - 0.22, spec.territoryRadius, 56),
      borderRingMat,
    );
    borderRing.rotation.x = -Math.PI / 2;
    borderRing.position.set(c.x, 0.04, c.z);
    scene.add(borderRing);

    // Local coordinate frame: radial outward vector & tangent vector
    const outward = c.clone().normalize();
    const tangent = new THREE.Vector3(-outward.z, 0, outward.x);
    const localPos = (fwd: number, side: number) =>
      c.clone().addScaledVector(outward, fwd).addScaledVector(tangent, side);

    // Facility coordinates around the town square
    const cookhousePos = localPos(-4.2, 4.8);
    const foragePos = localPos(10.5, -8.5);
    const cleanStationPos = localPos(-2.2, -5.8);
    const uniqueFacilityPos = localPos(10.8, 7.5);
    const barracksPos = localPos(-9.2, -2.8);

    const cookhouse = createCookhouseModel(spec.color);
    cookhouse.position.copy(cookhousePos);
    scene.add(cookhouse);

    const forage = createForageGroveModel();
    forage.position.copy(foragePos);
    scene.add(forage);

    const cleanStation = createCleanStationModel();
    cleanStation.position.copy(cleanStationPos);
    scene.add(cleanStation);

    const uniqueFacility = createUniqueResourceFacility(spec.uniqueResource, spec.color);
    uniqueFacility.position.copy(uniqueFacilityPos);
    scene.add(uniqueFacility);

    const barracks = createBarracksModel(spec.color);
    barracks.position.copy(barracksPos);
    scene.add(barracks);

    // 2 Farm Plots per town
    const farmPlots: FarmPlotInstance[] = [];
    for (let f = 0; f < 2; f++) {
      const fpPos = localPos(5.2 + f * 4.2, -1.2 - f * 2.1);
      const builtFarm = createFarmPlotModel();
      builtFarm.group.position.copy(fpPos);
      scene.add(builtFarm.group);
      farmPlots.push({
        id: `farm_${i}_${f}`,
        townId: i,
        position: fpPos,
        growth: 0.45 + f * 0.4,
        tended: true,
        mesh: builtFarm.group,
        cropMeshes: builtFarm.cropMeshes,
      });
    }

    // Floating Town Banner above town plaza
    const banner = makeTownBannerSprite(spec);
    banner.position.set(c.x, 8.6, c.z);
    scene.add(banner);

    const facility: TownFacilities = {
      spec,
      cookhousePos,
      foragePos,
      cleanStationPos,
      uniqueFacilityPos,
      barracksPos,
      houses: [],
      farmPlots,
      wastePiles: [],
      borderRingMat,
    };
    towns.push(facility);

    // Starter Houses: 1 Mayor's Manor + 2 Citizen Houses (capacity = 2 + 3 + 3 = 8 beds)
    const manor = spawnHouseInWorld(i, 'manor', localPos(1.5, 0), null);
    manor.buildProgress = 1;
    const h1 = spawnHouseInWorld(i, 'cottage', localPos(-4.8, -9.2), null);
    h1.buildProgress = 1;
    const h2 = spawnHouseInWorld(i, 'timber', localPos(3.5, 9.6), null);
    h2.buildProgress = 1;

    // One initial small waste pile so a cleaner worker gets busy right away
    spawnWasteInWorld(i, localPos(-3.0, 2.2));
  }

  // 5. Outer Forest Ring & Scenic Trees between territories
  for (let i = 0; i < 65; i++) {
    const angle = (i / 65) * Math.PI * 2 + (i % 3) * 0.04;
    const radius = 64 + (i % 5) * 4.5;
    addTree(scene, Math.cos(angle) * radius, Math.sin(angle) * radius, 0.9 + (i % 4) * 0.22);
  }
  for (let i = 0; i < 5; i++) {
    const midAngle = ((i + 0.5) / 5) * Math.PI * 2 - Math.PI / 2;
    addTree(scene, Math.cos(midAngle) * 19.5, Math.sin(midAngle) * 19.5, 1.05);
    addTree(scene, Math.cos(midAngle) * 55, Math.sin(midAngle) * 55, 1.2);
  }

  // 6. Scene Lighting (Dynamic Day/Dusk/Night cycle support)
  const hemiLight = new THREE.HemisphereLight(0x9cb4d8, 0x2d3a27, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff2d6, 1.75);
  sunLight.position.set(42, 56, 28);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 160;
  const d = 68;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  scene.add(sunLight);

  scene.fog = new THREE.FogExp2(0x0b0e17, 0.0042);

  return {
    towns,
    councilSeatPositions: council.seatPositions,
    sunLight,
    hemiLight,
    lampMaterials,
    spawnHouseInWorld,
    spawnWasteInWorld,
    removeHouseFromWorld,
    removeWasteFromWorld,
  };
}

/**
 * Updates sun elevation, sky warmth, and glowing house windows across the day/night cycle.
 * @param dayPhase 0..1 (0.0 = dawn, 0.35 = noon, 0.72 = dusk, 0.85..1.0 = night)
 */
export function updateWorldLighting(
  world: BuiltWorld,
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  dayPhase: number,
) {
  const sunAngle = dayPhase * Math.PI * 2;
  const elevation = Math.sin(sunAngle); // >0 day, <0 night
  const daylight = THREE.MathUtils.clamp((elevation + 0.25) / 1.15, 0.14, 1.0);

  world.sunLight.position.set(Math.cos(sunAngle) * 55, Math.max(12, elevation * 58 + 16), Math.sin(sunAngle) * 40);
  world.sunLight.intensity = 0.25 + daylight * 1.6;
  world.hemiLight.intensity = 0.35 + daylight * 0.65;

  const skyNight = new THREE.Color(0x080b14);
  const skyDay = new THREE.Color(0x131b2e);
  const bg = skyNight.clone().lerp(skyDay, daylight);
  renderer.setClearColor(bg);
  if (scene.fog instanceof THREE.FogExp2) {
    scene.fog.color.copy(bg);
  }

  // Night glow on house windows and street lamps
  const nightGlow = THREE.MathUtils.clamp(1.15 - daylight, 0.25, 1.25);
  for (const lamp of world.lampMaterials) {
    lamp.emissiveIntensity = nightGlow * 1.2;
  }
  for (const t of world.towns) {
    for (const h of t.houses) {
      for (const wm of h.windowMaterials) {
        wm.emissiveIntensity = h.occupants > 0 ? nightGlow * 1.1 : nightGlow * 0.4;
      }
    }
  }
}
