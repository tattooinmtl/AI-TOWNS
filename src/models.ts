import * as THREE from 'three';
import type { HouseStyle, UniqueResourceType } from './types';

// Shared palette materials to keep draw overhead and allocations low
const MAT_STONE_FOUNDATION = new THREE.MeshStandardMaterial({ color: 0x6b707b, roughness: 0.92 });
const MAT_DARK_TIMBER = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.88 });
const MAT_LIGHT_WOOD = new THREE.MeshStandardMaterial({ color: 0x9c744f, roughness: 0.85 });
const MAT_DOOR = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.82 });
const MAT_CHIMNEY = new THREE.MeshStandardMaterial({ color: 0x685a54, roughness: 0.94 });
const MAT_IRON = new THREE.MeshStandardMaterial({ color: 0x464d59, roughness: 0.45, metalness: 0.7 });
const MAT_GOLD = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.3, metalness: 0.8 });
const MAT_SOIL = new THREE.MeshStandardMaterial({ color: 0x4b3421, roughness: 1.0 });
const MAT_SKIN = new THREE.MeshStandardMaterial({ color: 0xf2d2b6, roughness: 0.78 });
const MAT_EMBER = new THREE.MeshStandardMaterial({
  color: 0xff6b1a,
  emissive: 0xff4500,
  emissiveIntensity: 1.5,
  roughness: 0.6,
});

/**
 * Builds a pitched gable roof prism with eaves overhang and ridge beam.
 */
function buildGableRoof(width: number, depth: number, height: number, roofColor: number): THREE.Group {
  const roofGroup = new THREE.Group();
  const halfW = width * 0.56;
  const shape = new THREE.Shape();
  shape.moveTo(-halfW, 0);
  shape.lineTo(0, height);
  shape.lineTo(halfW, 0);
  shape.closePath();

  const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: depth * 1.12,
    bevelEnabled: false,
  });
  extrudeGeo.translate(0, 0, -depth * 0.56);

  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.86, flatShading: true });
  const prism = new THREE.Mesh(extrudeGeo, roofMat);
  prism.castShadow = true;
  roofGroup.add(prism);

  // Timber ridge beam & bargeboards
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, depth * 1.16), MAT_DARK_TIMBER);
  ridge.position.set(0, height, 0);
  roofGroup.add(ridge);

  return roofGroup;
}

export interface BuiltHouseVisual {
  group: THREE.Group;
  windowMaterials: THREE.MeshStandardMaterial[];
}

/**
 * Remade procedural 3D House with 5 distinct architectural variants:
 * cottage, timber (half-timbered), stone (masonry homestead), loft (2-story L-plan), manor (Mayor's residence).
 */
export function createHouseModel(
  style: HouseStyle,
  factionColor: number,
  seed = 0,
): BuiltHouseVisual {
  const group = new THREE.Group();
  group.userData = { modelType: 'house', style };
  const windowMaterials: THREE.MeshStandardMaterial[] = [];

  const wallPalettes: Record<HouseStyle, { wall: number; roof: number; w: number; d: number; h: number }> = {
    cottage: { wall: 0xe6dcc8, roof: 0x7c4333, w: 3.2, d: 3.0, h: 2.2 },
    timber: { wall: 0xefe6d5, roof: 0x5c382c, w: 3.6, d: 3.4, h: 2.6 },
    stone: { wall: 0x9aa2ad, roof: 0x3b4859, w: 3.7, d: 3.2, h: 2.5 },
    loft: { wall: 0xdccbb3, roof: 0x6b3e2e, w: 4.0, d: 3.6, h: 3.3 },
    manor: { wall: 0xf1eadc, roof: 0x2f384a, w: 5.0, d: 4.4, h: 3.8 },
  };

  const cfg = wallPalettes[style];
  const wallMat = new THREE.MeshStandardMaterial({ color: cfg.wall, roughness: 0.87 });
  const accentMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.6 });

  // 1. Raised stone foundation plinth + front porch step
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.35, 0.32, cfg.d + 0.35), MAT_STONE_FOUNDATION);
  plinth.position.y = 0.16;
  plinth.receiveShadow = true;
  group.add(plinth);

  const porchStep = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.22, 0.75), MAT_STONE_FOUNDATION);
  porchStep.position.set(0, 0.11, cfg.d / 2 + 0.42);
  group.add(porchStep);

  // 2. Main house body
  const body = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, cfg.h, cfg.d), wallMat);
  body.position.y = 0.32 + cfg.h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Corner timber posts / stone quoins
  const postMat = style === 'stone' ? MAT_STONE_FOUNDATION : MAT_DARK_TIMBER;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, cfg.h + 0.04, 0.2), postMat);
      post.position.set(sx * (cfg.w / 2 - 0.04), 0.32 + cfg.h / 2, sz * (cfg.d / 2 - 0.04));
      group.add(post);
    }
  }

  // Half-timber cross beams for timber, loft, and manor styles
  if (style === 'timber' || style === 'loft' || style === 'manor') {
    const midBelt = new THREE.Mesh(new THREE.BoxGeometry(cfg.w + 0.08, 0.15, cfg.d + 0.08), MAT_DARK_TIMBER);
    midBelt.position.y = 0.32 + cfg.h * 0.52;
    group.add(midBelt);
  }

  // Side wing / dormer for loft and manor
  if (style === 'loft' || style === 'manor') {
    const wingW = cfg.w * 0.52;
    const wingD = cfg.d * 0.58;
    const wingH = cfg.h * 0.72;
    const wingX = (seed % 2 === 0 ? 1 : -1) * (cfg.w * 0.46);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, wingD), wallMat);
    wing.position.set(wingX, 0.32 + wingH / 2, -0.2);
    wing.castShadow = true;
    group.add(wing);

    const wingRoof = buildGableRoof(wingW, wingD, 0.9, cfg.roof);
    wingRoof.position.set(wingX, 0.32 + wingH, -0.2);
    group.add(wingRoof);
  }

  // 3. Pitched Gable Roof + Faction trim
  const roofH = style === 'manor' ? 1.65 : 1.25;
  const roof = buildGableRoof(cfg.w, cfg.d, roofH, cfg.roof);
  roof.position.y = 0.32 + cfg.h;
  group.add(roof);

  // Faction color crest bar under front gable
  const crest = new THREE.Mesh(new THREE.BoxGeometry(cfg.w * 0.75, 0.14, 0.12), accentMat);
  crest.position.set(0, 0.32 + cfg.h + 0.06, cfg.d / 2 + 0.08);
  group.add(crest);

  // 4. Chimney
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.52, roofH + 0.85, 0.52), MAT_CHIMNEY);
  chimney.position.set(cfg.w * 0.28, 0.32 + cfg.h + roofH * 0.45, -cfg.d * 0.2);
  chimney.castShadow = true;
  group.add(chimney);

  const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.14, 0.66), MAT_STONE_FOUNDATION);
  chimneyCap.position.set(cfg.w * 0.28, 0.32 + cfg.h + roofH * 0.45 + (roofH + 0.85) / 2, -cfg.d * 0.2);
  group.add(chimneyCap);

  // 5. Front Door + Porch Canopy + Faction Banner
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.12), MAT_DARK_TIMBER);
  doorFrame.position.set(0, 0.32 + 0.78, cfg.d / 2 + 0.02);
  group.add(doorFrame);

  const door = new THREE.Mesh(new THREE.BoxGeometry(0.76, 1.42, 0.14), MAT_DOOR);
  door.position.set(0, 0.32 + 0.72, cfg.d / 2 + 0.04);
  group.add(door);

  const awning = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.65), MAT_LIGHT_WOOD);
  awning.position.set(0, 0.32 + 1.62, cfg.d / 2 + 0.3);
  awning.rotation.x = 0.18;
  group.add(awning);

  // Town Faction Banner next to door
  const bannerPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 6), MAT_DARK_TIMBER);
  bannerPole.position.set(0.82, 0.32 + 1.15, cfg.d / 2 + 0.15);
  group.add(bannerPole);

  const bannerCloth = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.68, 0.04), accentMat);
  bannerCloth.position.set(0.82, 0.32 + 1.2, cfg.d / 2 + 0.2);
  group.add(bannerCloth);

  // 6. Glowing Windows (front, back, sides)
  const makeWindow = (x: number, y: number, z: number, rotY = 0) => {
    const winGroup = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.74, 0.1), MAT_DARK_TIMBER);
    winGroup.add(frame);

    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a3,
      emissive: 0xffb347,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    windowMaterials.push(glassMat);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.58, 0.12), glassMat);
    winGroup.add(glass);

    // Window flowerbox sill
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.2), MAT_LIGHT_WOOD);
    sill.position.set(0, -0.36, 0.06);
    winGroup.add(sill);

    winGroup.position.set(x, y, z);
    winGroup.rotation.y = rotY;
    group.add(winGroup);
  };

  const winY = 0.32 + 1.15;
  makeWindow(-cfg.w * 0.3, winY, cfg.d / 2 + 0.02, 0);
  if (cfg.w >= 3.6) makeWindow(cfg.w * 0.32, winY, cfg.d / 2 + 0.02, 0);
  makeWindow(cfg.w / 2 + 0.02, winY, 0, Math.PI / 2);
  makeWindow(-cfg.w / 2 - 0.02, winY, 0, -Math.PI / 2);
  makeWindow(0, winY, -cfg.d / 2 - 0.02, Math.PI);

  if (style === 'loft' || style === 'manor') {
    makeWindow(0, 0.32 + 2.45, cfg.d / 2 + 0.02, 0);
  }

  // Manor has a golden cupola spire on top so the AI Mayor's HQ stands out clearly
  if (style === 'manor') {
    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.8, 6), MAT_LIGHT_WOOD);
    cupola.position.y = 0.32 + cfg.h + roofH + 0.3;
    group.add(cupola);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.75, 6), accentMat);
    spire.position.y = 0.32 + cfg.h + roofH + 1.0;
    group.add(spire);
  }

  return { group, windowMaterials };
}

/**
 * Outdoor Cookhouse & Dining Hearth (Cooking raw food into meals + Eating station).
 */
export function createCookhouseModel(factionColor: number): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'cookhouse' };

  // Cobblestone patio base
  const patio = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.5, 0.16, 12), MAT_STONE_FOUNDATION);
  patio.position.y = 0.08;
  group.add(patio);

  // Stone hearth firepit
  const hearthRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.22, 8, 12), MAT_STONE_FOUNDATION);
  hearthRing.rotation.x = Math.PI / 2;
  hearthRing.position.set(-1.1, 0.26, -0.8);
  group.add(hearthRing);

  const embers = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.2, 8), MAT_EMBER);
  embers.position.set(-1.1, 0.24, -0.8);
  group.add(embers);

  // Iron tripod & bubbling cauldron
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.85, 6), MAT_IRON);
    leg.position.set(-1.1 + Math.cos(angle) * 0.42, 0.95, -0.8 + Math.sin(angle) * 0.42);
    leg.rotation.z = Math.cos(angle) * 0.26;
    leg.rotation.x = -Math.sin(angle) * 0.26;
    group.add(leg);
  }

  const cauldron = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), MAT_IRON);
  cauldron.position.set(-1.1, 0.78, -0.8);
  group.add(cauldron);

  const stew = new THREE.Mesh(
    new THREE.CylinderGeometry(0.38, 0.38, 0.12, 10),
    new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0x92400e, emissiveIntensity: 0.35 }),
  );
  stew.position.set(-1.1, 1.12, -0.8);
  group.add(stew);

  // Wooden canopy pergola over prep counter
  const canopyMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.7 });
  for (const [px, pz] of [
    [-2.4, -2.0],
    [0.2, -2.0],
    [-2.4, 0.4],
    [0.2, 0.4],
  ] as const) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.3, 6), MAT_DARK_TIMBER);
    post.position.set(px, 1.15, pz);
    group.add(post);
  }
  const awning = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 2.7), canopyMat);
  awning.position.set(-1.1, 2.32, -0.8);
  group.add(awning);

  // Dining Table & Benches with food plates (where Mayors & NPCs eat!)
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.0), MAT_LIGHT_WOOD);
  tableTop.position.set(1.35, 0.78, 0.85);
  group.add(tableTop);

  for (const lx of [0.35, 2.35]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.74, 0.85), MAT_DARK_TIMBER);
    leg.position.set(lx, 0.38, 0.85);
    group.add(leg);
  }

  for (const bz of [0.12, 1.58]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.34), MAT_LIGHT_WOOD);
    bench.position.set(1.35, 0.46, bz);
    group.add(bench);
  }

  // Plates and golden bread loaves on dining table
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4 });
  const breadMat = new THREE.MeshStandardMaterial({ color: 0xd99b43, roughness: 0.8 });
  for (const px of [0.75, 1.35, 1.95]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.05, 8), plateMat);
    plate.position.set(px, 0.87, 0.85);
    group.add(plate);

    const loaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), breadMat);
    loaf.scale.set(1.3, 0.75, 0.9);
    loaf.position.set(px, 0.93, 0.85);
    group.add(loaf);
  }

  return group;
}

/**
 * Farm Plot with furrowed soil, wooden frame, and dynamic growing crop meshes.
 */
export function createFarmPlotModel(): { group: THREE.Group; cropMeshes: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.userData = { modelType: 'farm_plot' };

  const w = 3.4;
  const d = 2.8;

  // Soil bed
  const soil = new THREE.Mesh(new THREE.BoxGeometry(w, 0.18, d), MAT_SOIL);
  soil.position.y = 0.09;
  group.add(soil);

  // Timber frame borders
  const borderLong = new THREE.BoxGeometry(w + 0.2, 0.26, 0.14);
  const borderShort = new THREE.BoxGeometry(0.14, 0.26, d);
  for (const sz of [-1, 1]) {
    const b = new THREE.Mesh(borderLong, MAT_DARK_TIMBER);
    b.position.set(0, 0.13, sz * (d / 2));
    group.add(b);
  }
  for (const sx of [-1, 1]) {
    const b = new THREE.Mesh(borderShort, MAT_DARK_TIMBER);
    b.position.set(sx * (w / 2), 0.13, 0);
    group.add(b);
  }

  // Crop stalks + golden wheat / pumpkin fruits
  const stalkMat = new THREE.MeshStandardMaterial({ color: 0x65a30d, roughness: 0.85 });
  const grainMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.75 });
  const cropMeshes: THREE.Object3D[] = [];

  for (let row = -1; row <= 1; row++) {
    // Soil furrow ridge
    const furrow = new THREE.Mesh(new THREE.BoxGeometry(w - 0.3, 0.08, 0.42), MAT_SOIL);
    furrow.position.set(0, 0.2, row * 0.82);
    group.add(furrow);

    for (let col = -2; col <= 2; col++) {
      const plant = new THREE.Group();
      plant.position.set(col * 0.62, 0.22, row * 0.82);

      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.65, 5), stalkMat);
      stalk.position.y = 0.32;
      plant.add(stalk);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), grainMat);
      head.position.y = 0.68;
      plant.add(head);

      group.add(plant);
      cropMeshes.push(plant);
    }
  }

  return { group, cropMeshes };
}

/**
 * Wild Foraging Berry & Fruit Grove for gathering raw food.
 */
export function createForageGroveModel(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'forage_grove' };

  const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f7d44, roughness: 0.9, flatShading: true });
  const berryMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.5 });

  const offsets = [
    [-0.9, -0.5, 0.75],
    [0.85, -0.4, 0.68],
    [0.0, 0.8, 0.82],
  ] as const;

  for (const [bx, bz, r] of offsets) {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), bushMat);
    bush.position.set(bx, r * 0.75, bz);
    group.add(bush);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + bx;
      const berry = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), berryMat);
      berry.position.set(bx + Math.cos(a) * r * 0.78, r * 0.85 + (i % 2) * 0.2, bz + Math.sin(a) * r * 0.78);
      group.add(berry);
    }
  }

  // Woven harvest basket prop
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.36, 8), MAT_LIGHT_WOOD);
  basket.position.set(-0.1, 0.18, -0.15);
  group.add(basket);

  return group;
}

/**
 * Sanitation / Wash & Compost Station + Waste Debris Pile for "clean up" tasks.
 */
export function createCleanStationModel(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'clean_station' };

  // Wash tub with clean water
  const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.55, 0.55, 10), MAT_LIGHT_WOOD);
  tub.position.set(-0.65, 0.28, 0);
  group.add(tub);

  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(0.56, 0.56, 0.08, 10),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.2 }),
  );
  water.position.set(-0.65, 0.54, 0);
  group.add(water);

  // Compost & broom bin
  const bin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, 0.9), MAT_DARK_TIMBER);
  bin.position.set(0.65, 0.38, 0);
  group.add(bin);

  // Leaning broom prop
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 5), MAT_LIGHT_WOOD);
  handle.position.set(0.1, 0.68, 0.52);
  handle.rotation.z = 0.22;
  group.add(handle);

  const bristles = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.38, 6),
    new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.95 }),
  );
  bristles.position.set(0.22, 0.18, 0.52);
  group.add(bristles);

  return group;
}

export function createWastePileModel(): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'waste_pile' };

  const grimeMat = new THREE.MeshStandardMaterial({ color: 0x5c5346, roughness: 1, flatShading: true });
  const sackMat = new THREE.MeshStandardMaterial({ color: 0x85755e, roughness: 0.95 });

  const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), grimeMat);
  mound.scale.set(1.25, 0.55, 1.1);
  mound.position.y = 0.2;
  group.add(mound);

  const sack = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), sackMat);
  sack.position.set(0.28, 0.24, 0.15);
  group.add(sack);

  const scrap = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.22), MAT_DARK_TIMBER);
  scrap.position.set(-0.24, 0.18, -0.18);
  scrap.rotation.set(0.3, 0.5, 0.2);
  group.add(scrap);

  return group;
}

/**
 * Each of the 5 towns produces 1 Unique Strategic Resource that all other towns need!
 */
export function createUniqueResourceFacility(type: UniqueResourceType, factionColor: number): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'unique_facility', resourceType: type };

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 3.0, 0.2, 10), MAT_STONE_FOUNDATION);
  base.position.y = 0.1;
  group.add(base);

  if (type === 'iron') {
    // MiniMaxia: Iron Mine & Smelting Forge
    const furnace = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.1, 2.2, 8), MAT_CHIMNEY);
    furnace.position.set(-0.8, 1.2, -0.4);
    group.add(furnace);

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), MAT_EMBER);
    core.position.set(-0.8, 0.75, 0.35);
    group.add(core);

    const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.42), MAT_IRON);
    anvil.position.set(0.95, 0.45, 0.6);
    group.add(anvil);

    const oreMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.6, roughness: 0.5, flatShading: true });
    for (const [ox, oz] of [
      [1.1, -0.8],
      [1.6, -0.3],
      [0.6, -1.2],
    ] as const) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.48, 0), oreMat);
      rock.position.set(ox, 0.48, oz);
      group.add(rock);
    }
  } else if (type === 'crystal') {
    // Nvidian Reach: Luminescent Silicon Crystal Quarry
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x84cc16,
      emissive: 0x4d7c0f,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.3,
      flatShading: true,
    });
    const specs = [
      [0, 0, 0.55, 2.5, 0, 0],
      [-0.85, 0.4, 0.38, 1.75, 0.25, -0.2],
      [0.85, -0.35, 0.42, 1.9, -0.22, 0.18],
      [-0.4, -0.9, 0.34, 1.5, 0.18, 0.28],
      [0.55, 0.85, 0.32, 1.4, -0.26, -0.15],
    ] as const;
    for (const [cx, cz, r, h, rx, rz] of specs) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, r, h, 6), crystalMat);
      spire.position.set(cx, 0.2 + h * 0.45, cz);
      spire.rotation.set(rx, 0, rz);
      group.add(spire);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.08, 6, 18), MAT_IRON);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.05;
    group.add(ring);
  } else if (type === 'herbs') {
    // Reflectia: Botanical Greenhouse & Apothecary Still
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      roughness: 0.15,
      transparent: true,
      opacity: 0.72,
    });
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 1.7, 8), glassMat);
    dome.position.set(-0.4, 1.05, -0.2);
    group.add(dome);

    const domeCap = new THREE.Mesh(new THREE.ConeGeometry(1.45, 0.85, 8), glassMat);
    domeCap.position.set(-0.4, 2.32, -0.2);
    group.add(domeCap);

    const herbMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.75 });
    for (const [hx, hz] of [
      [1.3, 0.7],
      [1.5, -0.4],
      [0.7, 1.4],
    ] as const) {
      const planter = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.35, 0.65), MAT_LIGHT_WOOD);
      planter.position.set(hx, 0.35, hz);
      group.add(planter);
      const leaves = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), herbMat);
      leaves.position.set(hx, 0.7, hz);
      group.add(leaves);
    }
  } else if (type === 'timber') {
    // Amdoria: Hardwood Lumber Sawmill
    const shedRoof = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 0.16, 2.2),
      new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.8 }),
    );
    shedRoof.position.set(-0.3, 2.15, 0);
    shedRoof.rotation.z = 0.12;
    group.add(shedRoof);

    for (const [px, pz] of [
      [-1.5, -0.9],
      [0.9, -0.9],
      [-1.5, 0.9],
      [0.9, 0.9],
    ] as const) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2.0, 6), MAT_DARK_TIMBER);
      post.position.set(px, 1.1, pz);
      group.add(post);
    }

    // Sawblade bench
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.65, 0.85), MAT_LIGHT_WOOD);
    bench.position.set(-0.3, 0.52, 0);
    group.add(bench);

    const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 16), MAT_IRON);
    blade.rotation.x = Math.PI / 2;
    blade.position.set(-0.3, 0.92, 0);
    group.add(blade);

    // Stacked log pyramid
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.5, 8), MAT_DARK_TIMBER);
      log.rotation.x = Math.PI / 2;
      log.position.set(1.45 + (i % 2) * 0.22, 0.42 + Math.floor(i / 2) * 0.36, 0);
      group.add(log);
    }
  } else {
    // CoArena Bastion: Carved Stone Quarry & Masonry Crane
    const blockMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.88 });
    for (const [bx, by, bz] of [
      [-0.9, 0.55, -0.6],
      [-0.1, 0.55, -0.7],
      [-0.5, 1.2, -0.65],
      [1.1, 0.5, 0.7],
    ] as const) {
      const blk = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.65, 0.72), blockMat);
      blk.position.set(bx, by, bz);
      group.add(blk);
    }

    // Wooden A-frame quarry crane
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 2.7, 6), MAT_DARK_TIMBER);
    mast.position.set(0.6, 1.5, -0.2);
    group.add(mast);

    const boom = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.14, 0.14), MAT_LIGHT_WOOD);
    boom.position.set(0.0, 2.55, -0.2);
    boom.rotation.z = -0.28;
    group.add(boom);
  }

  return group;
}

/**
 * Barracks & Armory Tent (where AI Mayors muster armies to defend or attack Town X!).
 */
export function createBarracksModel(factionColor: number): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'barracks' };

  const tentMat = new THREE.MeshStandardMaterial({ color: factionColor, roughness: 0.78, flatShading: true });
  const tent = new THREE.Mesh(new THREE.ConeGeometry(1.75, 2.2, 6), tentMat);
  tent.position.set(-0.7, 1.1, -0.3);
  group.add(tent);

  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), MAT_GOLD);
  finial.position.set(-0.7, 2.28, -0.3);
  group.add(finial);

  // Weapon rack with spears & shields
  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.1, 0.25), MAT_DARK_TIMBER);
  rack.position.set(1.25, 0.55, -0.5);
  group.add(rack);

  for (let i = -1; i <= 1; i++) {
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8, 5), MAT_LIGHT_WOOD);
    spear.position.set(1.25 + i * 0.35, 0.95, -0.45);
    group.add(spear);

    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.25, 4), MAT_IRON);
    tip.position.set(1.25 + i * 0.35, 1.92, -0.45);
    group.add(tip);
  }

  // Training dummy
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 6), MAT_DARK_TIMBER);
  post.position.set(1.2, 0.75, 1.0);
  group.add(post);

  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.26, 0.68, 8),
    new THREE.MeshStandardMaterial({ color: 0xc29b61, roughness: 0.95 }),
  );
  torso.position.set(1.2, 1.05, 1.0);
  group.add(torso);

  return group;
}

/**
 * Territory Encroachment Dispute Marker (spawns on houses built over another town's border!).
 */
export function createDisputeMarkerModel(victimColor: number): THREE.Group {
  const group = new THREE.Group();
  group.userData = { modelType: 'dispute_marker' };

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 1.0,
    roughness: 0.4,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.85, 0.09, 6, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.14;
  group.add(ring);

  // Warning stake with victim town pennant
  const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6), MAT_IRON);
  stake.position.set(2.5, 1.6, 2.2);
  group.add(stake);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.45, 0.06),
    new THREE.MeshStandardMaterial({ color: victimColor, emissive: 0x991b1b, emissiveIntensity: 0.5 }),
  );
  flag.position.set(2.85, 2.85, 2.2);
  group.add(flag);

  return group;
}

/**
 * Grand Central Council Rotunda at (0, 0, 0) where all 5 AI Mayors gather weekly for peace & resource treaties.
 */
export function createCentralCouncilModel(townColors: number[]): {
  group: THREE.Group;
  seatPositions: THREE.Vector3[];
} {
  const group = new THREE.Group();
  group.userData = { modelType: 'central_council' };

  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xd6d3cb, roughness: 0.65 });
  const darkMarbleMat = new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.5 });

  // Stepped circular amphitheater dais
  const step1 = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 11.2, 0.35, 32), MAT_STONE_FOUNDATION);
  step1.position.y = 0.175;
  step1.receiveShadow = true;
  group.add(step1);

  const step2 = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 9.2, 0.35, 32), marbleMat);
  step2.position.y = 0.52;
  step2.receiveShadow = true;
  group.add(step2);

  // 10 Perimeter Pillars + Ceremonial Arch Ring
  const pillarCount = 10;
  for (let i = 0; i < pillarCount; i++) {
    const a = (i / pillarCount) * Math.PI * 2;
    const px = Math.cos(a) * 8.1;
    const pz = Math.sin(a) * 8.1;

    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 4.4, 10), marbleMat);
    col.position.set(px, 2.85, pz);
    col.castShadow = true;
    group.add(col);
  }

  const archRing = new THREE.Mesh(new THREE.TorusGeometry(8.1, 0.38, 8, 32), marbleMat);
  archRing.rotation.x = Math.PI / 2;
  archRing.position.y = 5.15;
  group.add(archRing);

  // Round Treaty Table & Central Peace Brazier
  const table = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 2.8, 0.35, 20), darkMarbleMat);
  table.position.y = 1.35;
  group.add(table);

  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 0.75, 12), marbleMat);
  pedestal.position.y = 0.95;
  group.add(pedestal);

  const brazierBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.35, 0.4, 10), MAT_GOLD);
  brazierBowl.position.y = 1.72;
  group.add(brazierBowl);

  const peaceFlame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), MAT_EMBER);
  peaceFlame.position.y = 2.15;
  group.add(peaceFlame);

  const councilLight = new THREE.PointLight(0xffb347, 14, 24, 1.6);
  councilLight.position.set(0, 3.8, 0);
  group.add(councilLight);

  // 5 Mayor Seats & Faction Emblems aligned with the 5 town directions
  const seatPositions: THREE.Vector3[] = [];
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
    const seatR = 4.65;
    const sx = Math.cos(angle) * seatR;
    const sz = Math.sin(angle) * seatR;
    seatPositions.push(new THREE.Vector3(sx, 0.7, sz));

    const factionMat = new THREE.MeshStandardMaterial({
      color: townColors[i] ?? 0xffffff,
      emissive: townColors[i] ?? 0x000000,
      emissiveIntensity: 0.25,
      roughness: 0.5,
    });

    // Throne seat + high back
    const chair = new THREE.Group();
    chair.position.set(sx, 0.7, sz);
    chair.lookAt(0, 0.7, 0);

    const seatBox = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.45, 0.85), marbleMat);
    seatBox.position.y = 0.22;
    chair.add(seatBox);

    const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.35, 0.18), factionMat);
    backRest.position.set(0, 0.85, -0.36);
    chair.add(backRest);

    group.add(chair);

    // Table inlay plaque in front of seat
    const plaque = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.08, 8), factionMat);
    plaque.position.set(Math.cos(angle) * 2.35, 1.55, Math.sin(angle) * 2.35);
    group.add(plaque);
  }

  return { group, seatPositions };
}

export interface CharacterRig {
  group: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  tools: {
    hoe: THREE.Object3D;
    basket: THREE.Object3D;
    ladle: THREE.Object3D;
    broom: THREE.Object3D;
    plate: THREE.Object3D;
    sword: THREE.Object3D;
    shield: THREE.Object3D;
    helmet: THREE.Object3D;
  };
}

/**
 * Articulated Character Model for the 5 AI Mayors, Scripted Workers, and Army Soldiers.
 * Includes toggleable tools/weapons for every task!
 */
export function createCharacterModel(color: number, isMayor: boolean): CharacterRig {
  const group = new THREE.Group();
  const scale = isMayor ? 1.18 : 0.96;
  group.scale.setScalar(scale);

  const tunicMat = new THREE.MeshStandardMaterial({ color, roughness: 0.68 });

  // Torso
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.55, 4, 8), tunicMat);
  torso.position.y = 0.82;
  torso.castShadow = true;
  group.add(torso);

  // Head + Eyes
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 10), MAT_SKIN);
  head.position.y = 1.58;
  group.add(head);

  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111827 });
  for (const ex of [-0.09, 0.09]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 6, 6), eyeMat);
    eye.position.set(ex, 1.61, 0.23);
    group.add(eye);
  }

  // Mayor Crown & Mantle Cape
  if (isMayor) {
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.18, 6), MAT_GOLD);
    crown.position.y = 1.86;
    group.add(crown);

    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.82, 0.1), tunicMat);
    cape.position.set(0, 0.88, -0.28);
    cape.rotation.x = 0.15;
    group.add(cape);
  }

  // Helmet (for army soldiers)
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), MAT_IRON);
  helmet.position.y = 1.61;
  helmet.visible = false;
  group.add(helmet);

  // Pivoting Arms
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.38, 1.15, 0);
  const leftLimb = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.36, 4, 6), tunicMat);
  leftLimb.position.y = -0.2;
  leftArm.add(leftLimb);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.38, 1.15, 0);
  const rightLimb = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.36, 4, 6), tunicMat);
  rightLimb.position.y = -0.2;
  rightArm.add(rightLimb);
  group.add(rightArm);

  // Task Tools attached to hands
  // 1. Farming Hoe
  const hoe = new THREE.Group();
  const hoeStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5), MAT_LIGHT_WOOD);
  hoeStaff.rotation.x = Math.PI / 2.4;
  hoeStaff.position.set(0, -0.35, 0.25);
  hoe.add(hoeStaff);
  const hoeBlade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.05), MAT_IRON);
  hoeBlade.position.set(0, -0.45, 0.62);
  hoe.add(hoeBlade);
  hoe.visible = false;
  rightArm.add(hoe);

  // 2. Gathering Basket
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.14, 0.24, 7), MAT_LIGHT_WOOD);
  basket.position.set(0.22, -0.36, 0.28);
  basket.visible = false;
  leftArm.add(basket);

  // 3. Cooking Ladle
  const ladle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.65, 5), MAT_IRON);
  ladle.rotation.x = Math.PI / 2.2;
  ladle.position.set(0, -0.35, 0.24);
  ladle.visible = false;
  rightArm.add(ladle);

  // 4. Cleaning Broom
  const broom = new THREE.Group();
  const bStick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 5), MAT_LIGHT_WOOD);
  bStick.position.set(0, -0.38, 0.18);
  bStick.rotation.x = 0.45;
  broom.add(bStick);
  const bHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.28, 6),
    new THREE.MeshStandardMaterial({ color: 0xd4a359, roughness: 0.9 }),
  );
  bHead.position.set(0, -0.78, 0.36);
  broom.add(bHead);
  broom.visible = false;
  rightArm.add(broom);

  // 5. Eating Plate / Loaf
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.14, 0.08, 8),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 }),
  );
  plate.position.set(0, -0.32, 0.28);
  plate.visible = false;
  rightArm.add(plate);

  // 6. Soldier Sword & Shield
  const sword = new THREE.Group();
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.78, 0.12), MAT_IRON);
  blade.position.set(0, -0.22, 0.42);
  blade.rotation.x = Math.PI / 2.5;
  sword.add(blade);
  sword.visible = false;
  rightArm.add(sword);

  const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.08, 8), tunicMat);
  shield.rotation.z = Math.PI / 2;
  shield.position.set(-0.12, -0.26, 0.18);
  shield.visible = false;
  leftArm.add(shield);

  return {
    group,
    leftArm,
    rightArm,
    tools: { hoe, basket, ladle, broom, plate, sword, shield, helmet },
  };
}
