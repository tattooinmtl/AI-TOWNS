import * as THREE from 'three';
import type { SimulationHistoryLedger } from './history';
import { createCharacterModel, type CharacterRig } from './models';
import { TOWN_SPECS, type BuiltWorld, type TownFacilities } from './town';
import type {
  HouseInstance,
  HouseStyle,
  NpcRole,
  SurvivalNeeds,
  TaskType,
  TerritoryDispute,
  TodoItem,
  TownResources,
  UniqueResourceType,
} from './types';

const TASK_ICONS: Record<TaskType, string> = {
  idle: '⏳',
  eat: '🍖',
  sleep: '💤',
  farm_food: '🌱',
  gather_food: '🧺',
  cook_food: '🍲',
  clean_up: '🧹',
  gather_unique: '⚒️',
  build_house: '🏠',
  attend_summit: '🏛️',
  patrol: '🛡️',
  attack_town: '⚔️',
  defend_town: '🚨',
};

const WORKER_NAMES = [
  'Alden', 'Bram', 'Cora', 'Dax', 'Elia', 'Finn', 'Gwen', 'Hale', 'Iris', 'Jude',
  'Kara', 'Lyle', 'Mira', 'Nash', 'Orin', 'Pia', 'Quin', 'Rhea', 'Soren', 'Tess',
  'Uri', 'Vera', 'Wren', 'Xan', 'Yara', 'Zane',
];

let citizenSeq = 1;

function createBillboardSprite(width: number, height: number, scaleX: number, scaleY: number, yOffset: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(scaleX, scaleY, 1);
  sprite.position.y = yOffset;
  return { sprite, canvas, ctx, texture };
}

export class TownPerson {
  readonly id: string;
  readonly name: string;
  readonly townId: number;
  readonly isMayor: boolean;
  role: NpcRole;
  readonly rig: CharacterRig;

  needs: SurvivalNeeds;
  task: TaskType = 'idle';
  targetPos: THREE.Vector3 = new THREE.Vector3();
  actionTimer = 0;
  attackCooldown = 0;
  homeHouseId: string | null = null;
  targetTownId: number | null = null;
  lastDamagedByTownId: number | null = null;

  private bobPhase = Math.random() * Math.PI * 2;
  private workSwing = 0;
  private badge: ReturnType<typeof createBillboardSprite>;
  private lastBadgeKey = '';
  private speechText = '';
  private speechTimer = 0;

  constructor(
    scene: THREE.Scene,
    townId: number,
    name: string,
    color: number,
    spawnPos: THREE.Vector3,
    isMayor: boolean,
    role: NpcRole = 'worker',
  ) {
    this.id = `person_${citizenSeq++}`;
    this.townId = townId;
    this.name = name;
    this.isMayor = isMayor;
    this.role = role;

    this.needs = {
      hunger: 72 + Math.random() * 24,
      energy: 70 + Math.random() * 26,
      health: 100,
      morale: 82,
    };

    this.rig = createCharacterModel(color, isMayor);
    this.rig.group.position.copy(spawnPos);
    this.targetPos.copy(spawnPos);
    scene.add(this.rig.group);

    this.badge = createBillboardSprite(
      isMayor ? 340 : 210,
      isMayor ? 92 : 54,
      isMayor ? 3.5 : 2.1,
      isMayor ? 0.95 : 0.54,
      isMayor ? 2.45 : 2.15,
    );
    this.rig.group.add(this.badge.sprite);
    this.syncEquipment();
    this.refreshBadge();
  }

  say(text: string, duration = 7.5) {
    this.speechText = text.slice(0, 68);
    this.speechTimer = duration;
    this.lastBadgeKey = '';
    this.refreshBadge();
  }

  syncEquipment() {
    const t = this.rig.tools;
    const isSoldier = this.role === 'soldier';
    t.helmet.visible = isSoldier;
    t.sword.visible = isSoldier && (this.task === 'patrol' || this.task === 'attack_town' || this.task === 'defend_town');
    t.shield.visible = isSoldier && (this.task === 'patrol' || this.task === 'attack_town' || this.task === 'defend_town');

    t.hoe.visible = !isSoldier && (this.task === 'farm_food' || this.task === 'build_house');
    t.basket.visible = !isSoldier && (this.task === 'gather_food' || this.task === 'gather_unique');
    t.ladle.visible = !isSoldier && this.task === 'cook_food';
    t.broom.visible = !isSoldier && this.task === 'clean_up';
    t.plate.visible = this.task === 'eat';
  }

  refreshBadge() {
    const icon = TASK_ICONS[this.task] ?? '';
    const hpBar = Math.round(this.needs.health / 10);
    const speechKey = this.speechTimer > 0 ? this.speechText : '';
    const key = `${this.name}|${this.role}|${this.task}|${hpBar}|${speechKey}`;
    if (key === this.lastBadgeKey) return;
    this.lastBadgeKey = key;

    const { canvas, ctx, texture } = this.badge;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const hex = TOWN_SPECS[this.townId].hexColor;
    ctx.fillStyle = 'rgba(11, 14, 24, 0.84)';
    ctx.beginPath();
    ctx.roundRect(3, 3, canvas.width - 6, canvas.height - 6, 10);
    ctx.fill();

    ctx.strokeStyle = this.isMayor ? hex : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = this.isMayor ? 2.5 : 1.2;
    ctx.stroke();

    if (this.isMayor) {
      ctx.font = 'bold 19px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(`👑 ${this.name} ${icon}`, canvas.width / 2, 26);

      if (speechKey) {
        ctx.font = 'italic 15px system-ui, sans-serif';
        ctx.fillStyle = '#fde68a';
        ctx.fillText(`"${speechKey.slice(0, 34)}"`, canvas.width / 2, 50);
      } else {
        ctx.font = '600 14px system-ui, sans-serif';
        ctx.fillStyle = hex;
        ctx.fillText(`${TOWN_SPECS[this.townId].providerId.toUpperCase()} • ${this.task.replace('_', ' ')}`, canvas.width / 2, 50);
      }

      const drawMiniBar = (x: number, pct: number, color: string) => {
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x, 66, 82, 8);
        ctx.fillStyle = color;
        ctx.fillRect(x, 66, Math.max(4, (82 * Math.max(0, pct)) / 100), 8);
      };
      drawMiniBar(28, this.needs.health, '#ef4444');
      drawMiniBar(128, this.needs.hunger, '#f59e0b');
      drawMiniBar(228, this.needs.energy, '#38bdf8');
    } else {
      ctx.font = 'bold 16px system-ui, sans-serif';
      ctx.fillStyle = this.role === 'soldier' ? '#fca5a5' : '#e2e8f0';
      ctx.textAlign = 'center';
      const prefix = this.role === 'soldier' ? '⚔️ ' : '';
      ctx.fillText(`${prefix}${this.name} ${icon}`, canvas.width / 2, 23);

      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(24, 35, canvas.width - 48, 6);
      ctx.fillStyle = this.needs.health < 50 ? '#ef4444' : hex;
      ctx.fillRect(24, 35, ((canvas.width - 48) * Math.max(0, this.needs.health)) / 100, 6);
    }

    texture.needsUpdate = true;
  }

  stepMovementAndAnim(dt: number, speed: number, arriveDist = 0.85): boolean {
    if (this.speechTimer > 0) {
      this.speechTimer -= dt;
      if (this.speechTimer <= 0) this.refreshBadge();
    }
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    const pos = this.rig.group.position;
    const to = this.targetPos.clone().sub(pos);
    to.y = 0;
    const dist = to.length();

    if (dist > arriveDist) {
      to.normalize();
      pos.addScaledVector(to, speed * dt);
      this.rig.group.rotation.y = Math.atan2(to.x, to.z);

      this.bobPhase += dt * 10;
      pos.y = Math.abs(Math.sin(this.bobPhase)) * 0.09;
      const swing = Math.sin(this.bobPhase) * 0.55;
      this.rig.leftArm.rotation.x = swing;
      this.rig.rightArm.rotation.x = -swing;
      return false;
    }

    pos.y = THREE.MathUtils.lerp(pos.y, 0, dt * 10);
    if (this.task === 'sleep') {
      this.rig.leftArm.rotation.x = 0;
      this.rig.rightArm.rotation.x = 0;
      pos.y = -0.25;
    } else if (
      this.task === 'farm_food' ||
      this.task === 'clean_up' ||
      this.task === 'cook_food' ||
      this.task === 'gather_unique' ||
      this.task === 'build_house' ||
      this.task === 'attack_town' ||
      this.task === 'defend_town'
    ) {
      this.workSwing += dt * 8;
      this.rig.rightArm.rotation.x = -0.6 + Math.sin(this.workSwing) * 0.65;
      this.rig.leftArm.rotation.x = -0.25;
    } else {
      this.rig.leftArm.rotation.x = THREE.MathUtils.lerp(this.rig.leftArm.rotation.x, 0, dt * 6);
      this.rig.rightArm.rotation.x = THREE.MathUtils.lerp(this.rig.rightArm.rotation.x, 0, dt * 6);
    }
    return true;
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.rig.group);
    this.badge.texture.dispose();
  }
}

export interface WorkforceWeights {
  food: number;
  unique: number;
  clean: number;
}

export interface TownSimState {
  id: number;
  eliminated: boolean;
  eliminatedYear: number | null;
  eliminatedByTownId: number | null;
  eliminationReason: string | null;
  facilities: TownFacilities;
  mayor: TownPerson;
  citizens: TownPerson[];
  resources: TownResources;
  cleanliness: number;
  workforceWeights: WorkforceWeights;
  warTargetTownId: number | null;
  mayorTodos: TodoItem[];
  lastAiReason: string;
  lastAiProviderUsed: string;
  expansionIndex: number;
  milestoneLoggedPop9: boolean;
}

export function getTownBedCapacity(town: TownSimState): number {
  if (town.eliminated) return 0;
  return town.facilities.houses
    .filter((h) => h.buildProgress >= 0.95)
    .reduce((sum, h) => sum + h.capacity, 0);
}

export function getTownPopulation(town: TownSimState): number {
  if (town.eliminated) return 0;
  return 1 + town.citizens.length;
}

export function assignHomesForTown(town: TownSimState) {
  for (const h of town.facilities.houses) h.occupants = 0;
  if (town.eliminated) return;
  const completedHouses = town.facilities.houses.filter((h) => h.buildProgress >= 0.95);
  const manor = completedHouses.find((h) => h.style === 'manor') ?? completedHouses[0];
  if (manor) {
    town.mayor.homeHouseId = manor.id;
    manor.occupants++;
  }
  for (const npc of town.citizens) {
    const existing = completedHouses.find((h) => h.id === npc.homeHouseId && h.occupants < h.capacity);
    if (existing) {
      existing.occupants++;
      continue;
    }
    const open = completedHouses.find((h) => h.occupants < h.capacity);
    if (open) {
      npc.homeHouseId = open.id;
      open.occupants++;
    } else {
      npc.homeHouseId = null;
    }
  }
}

export function createInitialTownStates(scene: THREE.Scene, world: BuiltWorld): TownSimState[] {
  const states: TownSimState[] = [];

  for (let i = 0; i < world.towns.length; i++) {
    const fac = world.towns[i];
    const spec = fac.spec;

    const mayor = new TownPerson(
      scene,
      i,
      spec.mayorName.replace('Mayor ', ''),
      spec.color,
      spec.center.clone().add(new THREE.Vector3(0, 0, 2.2)),
      true,
      'worker',
    );

    const citizens: TownPerson[] = [];
    for (let w = 0; w < 4; w++) {
      const wName = WORKER_NAMES[(i * 5 + w) % WORKER_NAMES.length];
      const offset = new THREE.Vector3(Math.cos(w * 1.5) * 4.2, 0, Math.sin(w * 1.5) * 4.2);
      const person = new TownPerson(scene, i, wName, spec.accentColor, spec.center.clone().add(offset), false, 'worker');
      citizens.push(person);
    }

    const uniqueInit: Record<UniqueResourceType, number> = {
      iron: 3,
      crystal: 3,
      herbs: 3,
      timber: 5,
      stone: 4,
    };
    uniqueInit[spec.uniqueResource] = 16;

    const townState: TownSimState = {
      id: i,
      eliminated: false,
      eliminatedYear: null,
      eliminatedByTownId: null,
      eliminationReason: null,
      facilities: fac,
      mayor,
      citizens,
      resources: {
        rawFood: 10,
        cookedMeals: 12,
        unique: uniqueInit,
      },
      cleanliness: 88,
      workforceWeights: { food: 1.3, unique: 1.0, clean: 1.0 },
      warTargetTownId: null,
      mayorTodos: [],
      lastAiReason: 'Surveying town survival reserves, farms, and housing.',
      lastAiProviderUsed: 'strategic-init',
      expansionIndex: 0,
      milestoneLoggedPop9: false,
    };

    assignHomesForTown(townState);
    states.push(townState);
  }

  return states;
}

/**
 * Eliminates a defeated or collapsed town, transfers remaining stockpiles to any conqueror,
 * and logs a landmark fall card in the history ledger!
 */
export function eliminateTown(
  scene: THREE.Scene,
  world: BuiltWorld,
  fallenTown: TownSimState,
  conquerorTown: TownSimState | null,
  allTowns: TownSimState[],
  disputes: TerritoryDispute[],
  history: SimulationHistoryLedger,
  reasonWhy: string,
  onLog: (msg: string) => void,
) {
  if (fallenTown.eliminated) return;
  fallenTown.eliminated = true;
  fallenTown.eliminatedYear = history.currentYear;
  fallenTown.eliminatedByTownId = conquerorTown ? conquerorTown.id : null;
  fallenTown.eliminationReason = reasonWhy;
  fallenTown.warTargetTownId = null;

  // Dim fallen territory boundary ring to ash-grey ruins
  fallenTown.facilities.borderRingMat.color.setHex(0x334155);
  fallenTown.facilities.borderRingMat.emissive.setHex(0x0f172a);
  fallenTown.facilities.borderRingMat.opacity = 0.22;

  // Remove remaining houses & characters
  for (const h of [...fallenTown.facilities.houses]) {
    world.removeHouseFromWorld(h);
  }
  for (const npc of fallenTown.citizens) {
    npc.dispose(scene);
  }
  fallenTown.citizens = [];
  fallenTown.mayor.dispose(scene);

  // Resolve any border disputes involving the fallen town
  for (const d of disputes) {
    if (d.aggressorTownId === fallenTown.id || d.victimTownId === fallenTown.id) {
      d.resolved = true;
    }
  }

  // Clear war targets pointing at the fallen town
  for (const other of allTowns) {
    if (other.warTargetTownId === fallenTown.id) {
      other.warTargetTownId = null;
    }
  }

  // Plunder spoils if conquered by an army
  let lootTotal = 0;
  if (conquerorTown) {
    const keys = Object.keys(fallenTown.resources.unique) as UniqueResourceType[];
    for (const k of keys) {
      const amt = Math.floor(fallenTown.resources.unique[k] * 0.75);
      lootTotal += amt;
      conquerorTown.resources.unique[k] += amt;
      fallenTown.resources.unique[k] = 0;
    }
    conquerorTown.resources.cookedMeals += Math.floor(fallenTown.resources.cookedMeals * 0.6);
    history.recordLoot(conquerorTown.id, fallenTown.id, lootTotal);
    history.concludeWar(
      conquerorTown.id,
      fallenTown.id,
      'conquest',
      `${conquerorTown.facilities.spec.name} conquered ${fallenTown.facilities.spec.name} and seized ${lootTotal} strategic resources.`,
    );
  }

  const tStat = history.townStats[fallenTown.id];
  tStat.survived = false;
  tStat.eliminatedYear = history.currentYear;
  tStat.eliminatedByTownId = conquerorTown ? conquerorTown.id : null;
  tStat.eliminationWhy = reasonWhy;

  const fallenSpec = fallenTown.facilities.spec;
  const survivorsLeft = allTowns.filter((t) => !t.eliminated).length;

  if (conquerorTown) {
    const conqSpec = conquerorTown.facilities.spec;
    const msg = `🏴 FALL OF ${fallenSpec.name.toUpperCase()}: Conquered by ${conqSpec.name} (${conqSpec.providerId}) in Year ${history.currentYear}! (${survivorsLeft} towns remain)`;
    onLog(msg);
    history.recordEvent({
      category: 'fall',
      icon: '🏴',
      accentHex: conqSpec.hexColor,
      badgeText: `TOWN CONQUERED • YEAR ${history.currentYear}`,
      title: `Fall of ${fallenSpec.name} to ${conqSpec.name}`,
      involvedTownIds: [conquerorTown.id, fallenTown.id],
      why: reasonWhy,
      whatHappened: `${conqSpec.mayorName}'s regiments breached ${fallenSpec.name}'s plaza, toppling ${fallenSpec.mayorName} (${fallenSpec.providerId}).`,
      impact: `${fallenSpec.name} was eliminated from the realm; ${lootTotal} units of strategic stockpiles seized. ${survivorsLeft} town(s) remain standing.`,
      metrics: [
        { label: 'Victor', value: `${conqSpec.name} (${conqSpec.providerId})` },
        { label: 'Fallen', value: `${fallenSpec.name} (${fallenSpec.providerId})` },
        { label: 'Spoils Seized', value: `${lootTotal} resources` },
      ],
      mapPos: { x: fallenSpec.center.x, z: fallenSpec.center.z },
    });
  } else {
    const msg = `💀 COLLAPSE OF ${fallenSpec.name.toUpperCase()}: Succumbed to famine and abandonment in Year ${history.currentYear}! (${survivorsLeft} towns remain)`;
    onLog(msg);
    history.recordEvent({
      category: 'crisis',
      icon: '💀',
      accentHex: '#94a3b8',
      badgeText: `FAMINE COLLAPSE • YEAR ${history.currentYear}`,
      title: `Collapse of ${fallenSpec.name}`,
      involvedTownIds: [fallenTown.id],
      why: reasonWhy,
      whatHappened: `With granaries empty and no workers left to harvest or cook, ${fallenSpec.name} (${fallenSpec.providerId}) collapsed.`,
      impact: `${fallenSpec.name} became abandoned ruins. ${survivorsLeft} town(s) remain standing.`,
      metrics: [
        { label: 'Fallen Town', value: fallenSpec.name },
        { label: 'Remaining Towns', value: `${survivorsLeft}` },
      ],
      mapPos: { x: fallenSpec.center.x, z: fallenSpec.center.z },
    });
  }

  fallenTown.mayorTodos = [
    {
      id: 'fallen',
      category: 'survival',
      label: `Town fell in Year ${history.currentYear}: ${reasonWhy}`,
      priority: 1,
      done: true,
    },
  ];
  fallenTown.lastAiReason = `Town eliminated in Year ${history.currentYear}.`;
}

export function refreshMayorTodoList(
  town: TownSimState,
  allTowns: TownSimState[],
  disputes: TerritoryDispute[],
  isSummitActive: boolean,
) {
  if (town.eliminated) return;
  const todos: TodoItem[] = [];
  const m = town.mayor;
  const pop = getTownPopulation(town);
  const beds = getTownBedCapacity(town);
  const soldiers = town.citizens.filter((c) => c.role === 'soldier').length;

  todos.push({
    id: 'surv_eat',
    category: 'survival',
    label: `Eat cooked meal at Hearth (Hunger ${Math.round(m.needs.hunger)}%)`,
    priority: m.needs.hunger < 38 ? 1 : 4,
    done: m.needs.hunger >= 62,
  });
  todos.push({
    id: 'surv_sleep',
    category: 'survival',
    label: `Sleep at Mayor's Manor (Energy ${Math.round(m.needs.energy)}%)`,
    priority: m.needs.energy < 34 ? 1 : 4,
    done: m.needs.energy >= 60,
  });

  const targetMeals = pop * 2;
  todos.push({
    id: 'eco_food',
    category: 'economy',
    label: `Stockpile ${targetMeals} Cooked Meals (${Math.floor(town.resources.cookedMeals)} ready, ${Math.floor(town.resources.rawFood)} raw)`,
    priority: town.resources.cookedMeals < pop ? 1 : 3,
    done: town.resources.cookedMeals >= targetMeals,
  });

  todos.push({
    id: 'eco_clean',
    category: 'economy',
    label: `Keep streets & hearth clean (${town.facilities.wastePiles.length} waste piles, ${Math.round(town.cleanliness)}% hygiene)`,
    priority: town.facilities.wastePiles.length >= 3 ? 2 : 4,
    done: town.facilities.wastePiles.length === 0,
  });

  const missingImports = (Object.keys(town.resources.unique) as UniqueResourceType[]).filter(
    (r) => r !== town.facilities.spec.uniqueResource && town.resources.unique[r] < 3,
  );
  todos.push({
    id: 'dip_trade',
    category: 'diplomacy',
    label: isSummitActive
      ? 'Attend Central Summit: negotiate Peace & Resource Treaties!'
      : missingImports.length > 0
        ? `Export ${town.facilities.spec.uniqueResourceLabel} & trade for ${missingImports.join(', ')}`
        : `Stockpile ${town.facilities.spec.uniqueResourceLabel} surplus for Weekly Summit`,
    priority: isSummitActive ? 1 : 2,
    done: !isSummitActive && missingImports.length === 0,
  });

  if (pop >= beds) {
    todos.push({
      id: 'exp_house',
      category: 'expansion',
      label: `Build new House (${pop}/${beds} beds full — may cross neighbor border!)`,
      priority: 2,
      done: false,
    });
  } else {
    todos.push({
      id: 'exp_pop',
      category: 'expansion',
      label: `Recruit new Citizen (${pop}/${beds} beds used, need food surplus)`,
      priority: 3,
      done: pop >= 11,
    });
  }

  const encroachedAgainstUs = disputes.filter((d) => d.victimTownId === town.id && !d.resolved);
  if (encroachedAgainstUs.length > 0) {
    const aggName = allTowns[encroachedAgainstUs[0].aggressorTownId].facilities.spec.name;
    todos.push({
      id: 'mil_dispute',
      category: 'military',
      label: `Border Dispute! ${aggName} built on our land (${soldiers} soldiers ready)`,
      priority: 1,
      done: false,
    });
  } else if (town.warTargetTownId !== null && !allTowns[town.warTargetTownId]?.eliminated) {
    const targetName = allTowns[town.warTargetTownId].facilities.spec.name;
    todos.push({
      id: 'mil_war',
      category: 'military',
      label: `Army marching on ${targetName} (${soldiers} scripted soldiers)`,
      priority: 1,
      done: false,
    });
  } else {
    todos.push({
      id: 'mil_guard',
      category: 'military',
      label: `Maintain Town Guard (${soldiers} armed soldiers)`,
      priority: 4,
      done: soldiers >= 1,
    });
  }

  todos.sort((a, b) => Number(a.done) - Number(b.done) || a.priority - b.priority);
  town.mayorTodos = todos;
}

export function findNearestSurvivingRival(townId: number, allTowns: TownSimState[]): TownSimState | null {
  const origin = allTowns[townId].facilities.spec.center;
  let best: TownSimState | null = null;
  let bestDist = Infinity;
  for (const t of allTowns) {
    if (t.id === townId || t.eliminated) continue;
    const d = origin.distanceTo(t.facilities.spec.center);
    if (d < bestDist) {
      bestDist = d;
      best = t;
    }
  }
  return best;
}

export function tryBuildHouseForTown(
  town: TownSimState,
  allTowns: TownSimState[],
  world: BuiltWorld,
  disputes: TerritoryDispute[],
  relations: number[][],
  history: SimulationHistoryLedger,
  onLog: (msg: string) => void,
  aggressiveTargetTownId?: number,
): HouseInstance | null {
  if (town.eliminated || town.facilities.houses.length >= 9) return null;

  const u = town.resources.unique;
  const ownKey = town.facilities.spec.uniqueResource;
  if (u.timber >= 3 && u.stone >= 2) {
    u.timber -= 3;
    u.stone -= 2;
  } else if (u[ownKey] >= 6) {
    u[ownKey] -= 6;
  } else {
    return null;
  }

  const popBefore = getTownPopulation(town);
  const bedsBefore = getTownBedCapacity(town);
  const styles: HouseStyle[] = ['cottage', 'timber', 'stone', 'loft'];
  const style = styles[town.expansionIndex % styles.length];
  town.expansionIndex++;

  const c = town.facilities.spec.center;
  const fallbackRival = findNearestSurvivingRival(town.id, allTowns);
  const neighborId =
    aggressiveTargetTownId !== undefined &&
    aggressiveTargetTownId !== town.id &&
    !allTowns[aggressiveTargetTownId]?.eliminated
      ? aggressiveTargetTownId
      : fallbackRival?.id ?? (town.id + 1) % allTowns.length;
  const neighborCenter = allTowns[neighborId].facilities.spec.center;

  let chosenPos: THREE.Vector3;
  const pushAcrossBorder = aggressiveTargetTownId !== undefined || town.expansionIndex >= 2;
  if (pushAcrossBorder) {
    const dirToNeighbor = neighborCenter.clone().sub(c).normalize();
    const side = new THREE.Vector3(-dirToNeighbor.z, 0, dirToNeighbor.x);
    const distOut = 24.2 + (town.expansionIndex % 3) * 1.6;
    const lateral = ((town.expansionIndex % 3) - 1) * 3.8;
    chosenPos = c.clone().addScaledVector(dirToNeighbor, distOut).addScaledVector(side, lateral);
  } else {
    const angle = town.expansionIndex * 1.35;
    const radius = 12.2 + (town.expansionIndex % 2) * 3.0;
    chosenPos = new THREE.Vector3(c.x + Math.cos(angle) * radius, 0, c.z + Math.sin(angle) * radius);
  }

  for (const t of allTowns) {
    for (const h of t.facilities.houses) {
      if (h.position.distanceTo(chosenPos) < 4.2) {
        chosenPos.x += 4.4;
        chosenPos.z -= 2.5;
      }
    }
  }

  let encroachingOn: number | null = null;
  for (const other of allTowns) {
    if (other.id === town.id || other.eliminated) continue;
    if (chosenPos.distanceTo(other.facilities.spec.center) < other.facilities.spec.territoryRadius) {
      encroachingOn = other.id;
      break;
    }
  }

  const house = world.spawnHouseInWorld(town.id, style, chosenPos, encroachingOn);
  history.townStats[town.id].housesBuilt++;

  if (encroachingOn !== null) {
    history.townStats[town.id].encroachmentsMade++;
    const victim = allTowns[encroachingOn];
    disputes.push({
      id: `disp_${house.id}`,
      aggressorTownId: town.id,
      victimTownId: encroachingOn,
      houseId: house.id,
      position: chosenPos.clone(),
      severity: 1,
      resolved: false,
    });
    relations[town.id][encroachingOn] = Math.max(-100, relations[town.id][encroachingOn] - 35);
    relations[encroachingOn][town.id] = Math.max(-100, relations[encroachingOn][town.id] - 42);
    victim.mayor.say(`Hey! ${town.facilities.spec.name} built on our land!`, 8);

    const spec = town.facilities.spec;
    const vSpec = victim.facilities.spec;
    onLog(`⚠️ TERRITORY DISPUTE: ${spec.name} built a ${style} house inside ${vSpec.name}'s borders!`);

    history.recordEvent({
      category: 'dispute',
      icon: '⚠️',
      accentHex: '#f59e0b',
      badgeText: 'BORDER ENCROACHMENT',
      title: `${spec.name} Encroached on ${vSpec.name}`,
      involvedTownIds: [town.id, victim.id],
      why: `${spec.name} reached housing pressure (${popBefore}/${bedsBefore} beds filled) and ${spec.mayorName} (${spec.providerId}) ordered outward expansion across ${vSpec.name}'s border ring.`,
      whatHappened: `A new ${style} homestead was erected inside ${vSpec.name}'s sovereign territory radius.`,
      impact: `Relations plunged by -42; ${vSpec.name} lodged a formal territorial grievance for the Weekly Summit or military reprisal.`,
      metrics: [
        { label: 'Builder', value: spec.name },
        { label: 'Claimant', value: vSpec.name },
        { label: 'Structure', value: `${style} house` },
      ],
      mapPos: { x: chosenPos.x, z: chosenPos.z },
    });
  } else {
    onLog(`🏠 ${town.facilities.spec.name} started constructing a new ${style} house.`);
  }

  return house;
}

export function tryRecruitCitizenForTown(
  scene: THREE.Scene,
  town: TownSimState,
  history: SimulationHistoryLedger,
  onLog: (msg: string) => void,
): TownPerson | null {
  if (town.eliminated) return null;
  const pop = getTownPopulation(town);
  const beds = getTownBedCapacity(town);
  const foodPool = town.resources.cookedMeals + town.resources.rawFood * 0.6;
  if (pop >= beds || foodPool < (pop + 1) * 1.4 || town.citizens.length >= 14) {
    return null;
  }

  town.resources.cookedMeals = Math.max(0, town.resources.cookedMeals - 2);
  const spec = town.facilities.spec;
  const wName = WORKER_NAMES[(town.id * 7 + citizenSeq) % WORKER_NAMES.length];
  const spawnPos = spec.center.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5));
  const person = new TownPerson(scene, town.id, wName, spec.accentColor, spawnPos, false, 'worker');
  town.citizens.push(person);
  assignHomesForTown(town);

  const newPop = pop + 1;
  const stats = history.townStats[town.id];
  if (newPop > stats.peakPopulation) stats.peakPopulation = newPop;

  if (newPop >= 9 && !town.milestoneLoggedPop9) {
    town.milestoneLoggedPop9 = true;
    history.recordEvent({
      category: 'milestone',
      icon: '🌟',
      accentHex: spec.hexColor,
      badgeText: 'GOLDEN AGE BOOM',
      title: `${spec.name} Reached Thriving Metropolis (${newPop} Pop)`,
      involvedTownIds: [town.id],
      why: `Sustained cooked-meal surpluses and expanded housing allowed ${spec.mayorName} (${spec.providerId}) to rapidly grow the town's population.`,
      whatHappened: `${spec.name} expanded to ${newPop} residents housed across ${town.facilities.houses.length} homes.`,
      impact: `Boosted resource output and military recruitment capacity.`,
      metrics: [
        { label: 'Population', value: `${newPop}` },
        { label: 'Houses', value: `${town.facilities.houses.length}` },
      ],
      mapPos: { x: spec.center.x, z: spec.center.z },
    });
  }

  onLog(`👤 ${spec.name} welcomed new citizen ${wName} (Pop ${newPop}/${beds} beds).`);
  return person;
}

export function tryTrainSoldierForTown(
  town: TownSimState,
  history: SimulationHistoryLedger,
  onLog: (msg: string) => void,
): boolean {
  if (town.eliminated) return false;
  const candidate = town.citizens.find((c) => c.role === 'worker');
  const workersLeft = town.citizens.filter((c) => c.role === 'worker').length;
  if (!candidate || workersLeft <= 1) return false;

  const u = town.resources.unique;
  const own = town.facilities.spec.uniqueResource;
  if (u.iron >= 2) {
    u.iron -= 2;
  } else if (u[own] >= 4) {
    u[own] -= 4;
  } else {
    return false;
  }

  candidate.role = 'soldier';
  candidate.task = town.warTargetTownId !== null ? 'attack_town' : 'patrol';
  candidate.targetPos.copy(town.facilities.barracksPos);
  candidate.syncEquipment();
  candidate.refreshBadge();
  history.townStats[town.id].soldiersTrained++;
  onLog(`🛡️ ${town.facilities.spec.name} armed ${candidate.name} at the Barracks!`);
  return true;
}

function consumeFoodForPerson(person: TownPerson, town: TownSimState): boolean {
  if (town.resources.cookedMeals >= 1) {
    town.resources.cookedMeals -= 1;
    person.needs.hunger = Math.min(100, person.needs.hunger + 58);
    person.needs.health = Math.min(100, person.needs.health + 8);
    person.needs.morale = Math.min(100, person.needs.morale + 5);
    return true;
  }
  if (town.resources.rawFood >= 1) {
    town.resources.rawFood -= 1;
    person.needs.hunger = Math.min(100, person.needs.hunger + 30);
    return true;
  }
  return false;
}

function getPersonHomePosition(person: TownPerson, town: TownSimState): THREE.Vector3 {
  const home = town.facilities.houses.find((h) => h.id === person.homeHouseId);
  return home ? home.position.clone() : town.facilities.spec.center.clone();
}

export function stepTownAgentsAndMechanics(
  dt: number,
  scene: THREE.Scene,
  world: BuiltWorld,
  allTowns: TownSimState[],
  disputes: TerritoryDispute[],
  history: SimulationHistoryLedger,
  isNight: boolean,
  isSummitActive: boolean,
  onLog: (msg: string) => void,
) {
  for (const town of allTowns) {
    if (town.eliminated) continue;

    // 1. Passive Farm Crop Growth
    for (const plot of town.facilities.farmPlots) {
      const rate = plot.tended ? 0.032 : 0.014;
      plot.growth = Math.min(1, plot.growth + dt * rate);
      const s = 0.2 + plot.growth * 0.85;
      for (const crop of plot.cropMeshes) {
        crop.scale.set(s, s, s);
      }
    }

    // 2. Cleanliness & waste piles
    const wasteCount = town.facilities.wastePiles.length;
    const targetClean = Math.max(20, 100 - wasteCount * 16);
    town.cleanliness = THREE.MathUtils.lerp(town.cleanliness, targetClean, dt * 0.5);

    if (wasteCount < 5 && Math.random() < dt * 0.025) {
      const c = town.facilities.spec.center;
      const pos = new THREE.Vector3(c.x + (Math.random() - 0.5) * 14, 0, c.z + (Math.random() - 0.5) * 14);
      world.spawnWasteInWorld(town.id, pos);
    }

    // 3. Detect incoming enemy soldiers inside our territory
    const incomingRaiders = allTowns
      .filter((other) => other.id !== town.id && !other.eliminated)
      .flatMap((other) => other.citizens)
      .filter(
        (c) =>
          c.role === 'soldier' &&
          c.needs.health > 0 &&
          c.rig.group.position.distanceTo(town.facilities.spec.center) < town.facilities.spec.territoryRadius + 2,
      );

    // 4. Update Mayor Survival & Check if Mayor/Town Fell!
    updateMayorCharacter(dt, town, world.councilSeatPositions[town.id], isNight, isSummitActive);

    if (town.mayor.needs.health <= 0) {
      const killerTown =
        town.mayor.lastDamagedByTownId !== null ? allTowns[town.mayor.lastDamagedByTownId] : null;
      const activeWar = killerTown ? history.findActiveWar(town.id, killerTown.id) : undefined;
      const whyFall = activeWar
        ? activeWar.whyStarted
        : killerTown
          ? `Overrun by ${killerTown.facilities.spec.name}'s besieging soldiers.`
          : `Severe famine exhausted all cooked meals and raw food reserves.`;
      eliminateTown(scene, world, town, killerTown, allTowns, disputes, history, whyFall, onLog);
      continue;
    }

    // 5. Update Scripted Workers & Soldiers
    const deadCitizens: TownPerson[] = [];
    for (const npc of town.citizens) {
      updateScriptedNpc(dt, scene, npc, town, allTowns, world, disputes, history, incomingRaiders, isNight, onLog);
      if (npc.needs.health <= 0) deadCitizens.push(npc);
    }

    for (const fallen of deadCitizens) {
      const idx = town.citizens.indexOf(fallen);
      if (idx >= 0) town.citizens.splice(idx, 1);
      history.recordCombatCasualty(town.id, fallen.lastDamagedByTownId);
      fallen.dispose(scene);
      assignHomesForTown(town);
      onLog(`💀 ${fallen.name} of ${town.facilities.spec.name} fell!`);
    }
  }
}

function drainPersonSurvival(dt: number, person: TownPerson, town: TownSimState, isNight: boolean) {
  const workMult = person.task === 'sleep' ? 0.35 : person.role === 'soldier' ? 1.15 : 1.0;
  person.needs.hunger = Math.max(0, person.needs.hunger - dt * 1.15 * workMult);
  if (person.task !== 'sleep') {
    person.needs.energy = Math.max(0, person.needs.energy - dt * (isNight ? 1.35 : 0.9));
  }

  if (person.needs.hunger <= 2) {
    // Mayor resists starvation while workers still live, but can perish if town completely collapses
    const minMayorHp = town.citizens.length > 0 ? 15 : 0;
    person.needs.health = Math.max(person.isMayor ? minMayorHp : 0, person.needs.health - dt * 1.8);
    if (person.needs.health <= 0) person.lastDamagedByTownId = null;
  } else if (person.needs.health < 100 && town.resources.unique.herbs > 0.2) {
    person.needs.health = Math.min(100, person.needs.health + dt * 2.2);
    town.resources.unique.herbs = Math.max(0, town.resources.unique.herbs - dt * 0.015);
  }

  if (town.cleanliness < 45) {
    person.needs.morale = Math.max(20, person.needs.morale - dt * 0.8);
  } else {
    person.needs.morale = Math.min(100, person.needs.morale + dt * 0.4);
  }
}

function updateMayorCharacter(
  dt: number,
  town: TownSimState,
  councilSeatPos: THREE.Vector3,
  isNight: boolean,
  isSummitActive: boolean,
) {
  const m = town.mayor;
  drainPersonSurvival(dt, m, town, isNight);

  if (isSummitActive) {
    if (m.task !== 'attend_summit') {
      m.task = 'attend_summit';
      m.targetPos.copy(councilSeatPos);
      m.syncEquipment();
    }
    const arrived = m.stepMovementAndAnim(dt, 5.2, 0.55);
    if (arrived) {
      m.rig.group.lookAt(0, m.rig.group.position.y, 0);
    }
    m.refreshBadge();
    return;
  }

  if (m.task === 'attend_summit') {
    m.task = 'idle';
    m.actionTimer = 0;
  }

  if (m.actionTimer <= 0) {
    if (m.needs.hunger < 40 && (town.resources.cookedMeals >= 1 || town.resources.rawFood >= 1)) {
      m.task = 'eat';
      m.targetPos.copy(town.facilities.cookhousePos).add(new THREE.Vector3(1.2, 0, 1.1));
      m.actionTimer = 3.2;
    } else if (m.needs.energy < 34 || (isNight && m.needs.energy < 65)) {
      m.task = 'sleep';
      m.targetPos.copy(getPersonHomePosition(m, town));
      m.actionTimer = 5.0;
    } else {
      const patrolPoints = [
        town.facilities.spec.center,
        town.facilities.cookhousePos,
        town.facilities.uniqueFacilityPos,
        town.facilities.farmPlots[0]?.position ?? town.facilities.spec.center,
        town.facilities.barracksPos,
      ];
      m.task = 'idle';
      m.targetPos
        .copy(patrolPoints[Math.floor(Math.random() * patrolPoints.length)])
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.5, 0, (Math.random() - 0.5) * 2.5));
      m.actionTimer = 3.5;
    }
    m.syncEquipment();
  }

  const arrived = m.stepMovementAndAnim(dt, 3.3);
  if (arrived) {
    m.actionTimer -= dt;
    if (m.task === 'eat' && m.actionTimer <= 0.2) {
      consumeFoodForPerson(m, town);
      m.actionTimer = 0;
    } else if (m.task === 'sleep') {
      m.needs.energy = Math.min(100, m.needs.energy + dt * 15);
      m.needs.health = Math.min(100, m.needs.health + dt * 4);
      if (m.needs.energy >= 95) m.actionTimer = 0;
    }
  }
  m.refreshBadge();
}

function pickScriptedWorkerTask(npc: TownPerson, town: TownSimState, isNight: boolean) {
  if (npc.needs.hunger < 36 && (town.resources.cookedMeals >= 1 || town.resources.rawFood >= 1)) {
    npc.task = 'eat';
    npc.targetPos.copy(town.facilities.cookhousePos).add(new THREE.Vector3(1.3 + (Math.random() - 0.5), 0, 0.9));
    npc.actionTimer = 2.8;
    return;
  }
  if (npc.needs.energy < 28 || (isNight && npc.needs.energy < 58)) {
    npc.task = 'sleep';
    npc.targetPos.copy(getPersonHomePosition(npc, town));
    npc.actionTimer = 5.5;
    return;
  }

  const unbuilt = town.facilities.houses.find((h) => h.buildProgress < 1);
  if (unbuilt) {
    npc.task = 'build_house';
    npc.targetPos.copy(unbuilt.position).add(new THREE.Vector3(1.4, 0, 1.4));
    npc.actionTimer = 3.2;
    return;
  }

  const pop = getTownPopulation(town);
  const ripePlot = town.facilities.farmPlots.find((p) => p.growth >= 0.88);
  const growingPlot = town.facilities.farmPlots.find((p) => p.growth < 0.88);
  const waste = town.facilities.wastePiles[0];

  const needMeals = town.resources.cookedMeals < pop * 2.2 && town.resources.rawFood >= 1.5;
  const needRawFood = town.resources.rawFood < pop * 2.0;

  if (needMeals && Math.random() < 0.72) {
    npc.task = 'cook_food';
    npc.targetPos.copy(town.facilities.cookhousePos).add(new THREE.Vector3(-1.0, 0, -0.5));
    npc.actionTimer = 3.2;
  } else if (waste && Math.random() < 0.45 * town.workforceWeights.clean) {
    npc.task = 'clean_up';
    npc.targetPos.copy(waste.position);
    npc.actionTimer = 2.8;
  } else if (ripePlot && (needRawFood || Math.random() < 0.65 * town.workforceWeights.food)) {
    npc.task = 'gather_food';
    npc.targetPos.copy(ripePlot.position);
    npc.actionTimer = 2.6;
  } else if (needRawFood && Math.random() < 0.55 * town.workforceWeights.food) {
    npc.task = 'gather_food';
    npc.targetPos.copy(town.facilities.foragePos);
    npc.actionTimer = 2.8;
  } else if (growingPlot && Math.random() < 0.5 * town.workforceWeights.food) {
    npc.task = 'farm_food';
    npc.targetPos.copy(growingPlot.position);
    npc.actionTimer = 3.0;
  } else {
    npc.task = 'gather_unique';
    npc.targetPos
      .copy(town.facilities.uniqueFacilityPos)
      .add(new THREE.Vector3((Math.random() - 0.5) * 1.8, 0, (Math.random() - 0.5) * 1.8));
    npc.actionTimer = 3.2;
  }
}

function updateScriptedNpc(
  dt: number,
  scene: THREE.Scene,
  npc: TownPerson,
  town: TownSimState,
  allTowns: TownSimState[],
  world: BuiltWorld,
  disputes: TerritoryDispute[],
  history: SimulationHistoryLedger,
  incomingRaiders: TownPerson[],
  isNight: boolean,
  onLog: (msg: string) => void,
) {
  drainPersonSurvival(dt, npc, town, isNight);

  if (npc.role === 'soldier') {
    if (npc.needs.hunger < 22 && town.resources.cookedMeals >= 1 && incomingRaiders.length === 0) {
      npc.task = 'eat';
      npc.targetPos.copy(town.facilities.cookhousePos);
      npc.syncEquipment();
      if (npc.stepMovementAndAnim(dt, 3.6)) {
        consumeFoodForPerson(npc, town);
        npc.task = 'patrol';
      }
      npc.refreshBadge();
      return;
    }

    if (incomingRaiders.length > 0) {
      const enemy = incomingRaiders[0];
      npc.task = 'defend_town';
      npc.targetPos.copy(enemy.rig.group.position);
      npc.syncEquipment();
      const inRange = npc.stepMovementAndAnim(dt, 4.1, 1.35);
      if (inRange && npc.attackCooldown <= 0) {
        enemy.needs.health -= 18;
        enemy.lastDamagedByTownId = town.id;
        npc.attackCooldown = 1.1;
      }
      npc.refreshBadge();
      return;
    }

    if (town.warTargetTownId !== null && town.warTargetTownId !== town.id) {
      const enemyTown = allTowns[town.warTargetTownId];
      if (!enemyTown || enemyTown.eliminated) {
        town.warTargetTownId = null;
        return;
      }

      npc.task = 'attack_town';
      npc.syncEquipment();

      // Priority 1: Enemy house encroaching inside OUR territory
      const encroachingHouse = enemyTown.facilities.houses.find((h) => h.encroachingOnTownId === town.id);
      // Priority 2: Enemy defending soldiers, then enemy workers
      const enemySoldiers = enemyTown.citizens.filter((c) => c.role === 'soldier' && c.needs.health > 0);
      const enemyWorkers = enemyTown.citizens.filter((c) => c.role === 'worker' && c.needs.health > 0);
      const targetPerson = enemySoldiers[0] ?? enemyWorkers[0] ?? null;
      // Priority 3: Total Siege — attack enemy houses and enemy Mayor to conquer the town!
      const enemyCoreHouse = enemyTown.facilities.houses[0] ?? null;

      if (encroachingHouse) {
        npc.targetPos.copy(encroachingHouse.position);
        const inRange = npc.stepMovementAndAnim(dt, 4.0, 2.2);
        if (inRange && npc.attackCooldown <= 0) {
          encroachingHouse.hp -= 26;
          npc.attackCooldown = 1.1;
          if (encroachingHouse.hp <= 0) {
            world.removeHouseFromWorld(encroachingHouse);
            history.recordHouseDestroyed(enemyTown.id, town.id);
            assignHomesForTown(enemyTown);
            for (const d of disputes) {
              if (d.houseId === encroachingHouse.id) d.resolved = true;
            }
            onLog(
              `🔥 ${town.facilities.spec.name}'s army demolished ${enemyTown.facilities.spec.name}'s encroaching border house!`,
            );
          }
        }
      } else if (targetPerson) {
        npc.targetPos.copy(targetPerson.rig.group.position);
        const inRange = npc.stepMovementAndAnim(dt, 4.0, 1.35);
        if (inRange && npc.attackCooldown <= 0) {
          const ironBonus = town.resources.unique.iron > 2 ? 4 : 0;
          targetPerson.needs.health -= 18 + ironBonus;
          targetPerson.lastDamagedByTownId = town.id;
          npc.attackCooldown = 1.05;

          const lootKey = enemyTown.facilities.spec.uniqueResource;
          if (enemyTown.resources.unique[lootKey] >= 1) {
            enemyTown.resources.unique[lootKey] -= 0.5;
            town.resources.unique[lootKey] += 0.5;
            history.recordLoot(town.id, enemyTown.id, 0.5);
          }
        }
      } else if (enemyCoreHouse) {
        // Raze remaining enemy structures during final siege
        npc.targetPos.copy(enemyCoreHouse.position);
        const inRange = npc.stepMovementAndAnim(dt, 4.0, 2.2);
        if (inRange && npc.attackCooldown <= 0) {
          enemyCoreHouse.hp -= 28;
          npc.attackCooldown = 1.05;
          if (enemyCoreHouse.hp <= 0) {
            world.removeHouseFromWorld(enemyCoreHouse);
            history.recordHouseDestroyed(enemyTown.id, town.id);
            assignHomesForTown(enemyTown);
          }
        }
      } else if (enemyTown.mayor.needs.health > 0) {
        // Final assault on the enemy Mayor's citadel plaza!
        npc.targetPos.copy(enemyTown.mayor.rig.group.position);
        const inRange = npc.stepMovementAndAnim(dt, 4.1, 1.4);
        if (inRange && npc.attackCooldown <= 0) {
          enemyTown.mayor.needs.health -= 24;
          enemyTown.mayor.lastDamagedByTownId = town.id;
          npc.attackCooldown = 1.0;
          if (enemyTown.mayor.needs.health <= 0) {
            const activeWar = history.findActiveWar(town.id, enemyTown.id);
            const whyFall = activeWar
              ? activeWar.whyStarted
              : `${town.facilities.spec.name} waged a decisive campaign of conquest.`;
            eliminateTown(scene, world, enemyTown, town, allTowns, disputes, history, whyFall, onLog);
          }
        }
      }

      npc.refreshBadge();
      return;
    }

    npc.task = 'patrol';
    npc.syncEquipment();
    if (npc.actionTimer <= 0) {
      const a = Math.random() * Math.PI * 2;
      npc.targetPos
        .copy(town.facilities.barracksPos)
        .add(new THREE.Vector3(Math.cos(a) * 4.5, 0, Math.sin(a) * 4.5));
      npc.actionTimer = 4.0;
    }
    if (npc.stepMovementAndAnim(dt, 2.9)) {
      npc.actionTimer -= dt;
    }
    npc.refreshBadge();
    return;
  }

  // WORKER SCRIPTING
  if (npc.actionTimer <= 0 || npc.task === 'idle') {
    pickScriptedWorkerTask(npc, town, isNight);
    npc.syncEquipment();
  }

  const arrived = npc.stepMovementAndAnim(dt, 3.1);
  if (arrived) {
    npc.actionTimer -= dt;

    if (npc.task === 'sleep') {
      const hasBed = npc.homeHouseId !== null;
      npc.needs.energy = Math.min(100, npc.needs.energy + dt * (hasBed ? 15 : 8));
      npc.needs.health = Math.min(100, npc.needs.health + dt * 3);
      if (npc.needs.energy >= 94) npc.actionTimer = 0;
    } else if (npc.actionTimer <= 0) {
      if (npc.task === 'eat') {
        consumeFoodForPerson(npc, town);
      } else if (npc.task === 'build_house') {
        const unbuilt = town.facilities.houses.find((h) => h.buildProgress < 1);
        if (unbuilt) {
          unbuilt.buildProgress = Math.min(1, unbuilt.buildProgress + 0.42);
          unbuilt.mesh.scale.setScalar(0.55 + 0.45 * unbuilt.buildProgress);
          if (unbuilt.buildProgress >= 1) {
            unbuilt.mesh.scale.setScalar(1);
            assignHomesForTown(town);
          }
        }
      } else if (npc.task === 'cook_food') {
        if (town.resources.rawFood >= 1.2) {
          town.resources.rawFood -= 1.2;
          const timberBonus = town.resources.unique.timber >= 1 ? 0.6 : 0;
          town.resources.cookedMeals += 2.6 + timberBonus;
          if (town.facilities.wastePiles.length < 4 && Math.random() < 0.28) {
            world.spawnWasteInWorld(
              town.id,
              town.facilities.cookhousePos.clone().add(new THREE.Vector3(-2.1, 0, 1.5)),
            );
          }
        }
      } else if (npc.task === 'clean_up') {
        const nearestWaste = town.facilities.wastePiles[0];
        if (nearestWaste) {
          world.removeWasteFromWorld(town.id, nearestWaste);
          town.cleanliness = Math.min(100, town.cleanliness + 14);
        }
      } else if (npc.task === 'gather_food') {
        const ripePlot = town.facilities.farmPlots.find(
          (p) => p.growth >= 0.8 && p.position.distanceTo(npc.rig.group.position) < 4.5,
        );
        if (ripePlot) {
          ripePlot.growth = 0.16;
          ripePlot.tended = false;
          town.resources.rawFood += 3.6;
        } else {
          town.resources.rawFood += 2.0;
        }
      } else if (npc.task === 'farm_food') {
        const plot = town.facilities.farmPlots.find((p) => p.position.distanceTo(npc.rig.group.position) < 4.5);
        if (plot) {
          plot.tended = true;
          plot.growth = Math.min(1, plot.growth + 0.28);
        }
      } else if (npc.task === 'gather_unique') {
        const key = town.facilities.spec.uniqueResource;
        const toolBonus = town.resources.unique.iron >= 2 ? 0.4 : 0;
        town.resources.unique[key] += 1.6 + toolBonus;
      }

      npc.task = 'idle';
    }
  }

  npc.refreshBadge();
}
