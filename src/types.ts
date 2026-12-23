import * as THREE from 'three';

export type ProviderId = 'minimax' | 'nvidia' | 'reflection' | 'amd' | 'coarena';

export type UniqueResourceType = 'iron' | 'crystal' | 'herbs' | 'timber' | 'stone';

export type HouseStyle = 'cottage' | 'timber' | 'stone' | 'loft' | 'manor';

export type NpcRole = 'worker' | 'soldier';

export type TaskType =
  | 'idle'
  | 'eat'
  | 'sleep'
  | 'farm_food'
  | 'gather_food'
  | 'cook_food'
  | 'clean_up'
  | 'gather_unique'
  | 'build_house'
  | 'attend_summit'
  | 'patrol'
  | 'attack_town'
  | 'defend_town';

export interface ProviderOptionConfig {
  id: ProviderId;
  label: string;
  domain: string;
  defaultBaseUrl: string;
  selectedModel: string;
  modelOptions: string[];
  temperature: number;
  useLiveLlm: boolean;
  allowFallbackProvider: boolean;
  customBaseUrl: string;
  doctrine: 'balanced' | 'expansionist' | 'mercantile' | 'militarist' | 'agrarian';
  savedInVault: boolean;
  keyHint: string;
}

export interface AccountState {
  authenticated: boolean;
  userId: number | null;
  username: string | null;
  sqlEngine: 'postgres' | 'sqlite';
  persistentCloudSql: boolean;
}

export interface SavedSimulationSummary {
  id: number;
  title: string;
  end_reason: string;
  years_elapsed: number;
  weeks_elapsed: number;
  winner_town: string;
  winner_provider: string;
  surviving_count: number;
  wars_count: number;
  treaties_count: number;
  epilogue: string;
  created_at: string;
}

export interface SurvivalNeeds {
  hunger: number; // 0 (starving) -> 100 (full)
  energy: number; // 0 (exhausted) -> 100 (rested)
  health: number; // 0 (dead) -> 100 (healthy)
  morale: number; // 0 -> 100
}

export interface TodoItem {
  id: string;
  category: 'survival' | 'economy' | 'expansion' | 'diplomacy' | 'military';
  label: string;
  priority: number; // 1 (highest) - 5
  done: boolean;
}

export interface HouseInstance {
  id: string;
  ownerTownId: number;
  style: HouseStyle;
  position: THREE.Vector3;
  capacity: number;
  occupants: number;
  hp: number;
  maxHp: number;
  buildProgress: number; // 0..1
  encroachingOnTownId: number | null; // non-null if built inside another town's territory!
  mesh: THREE.Group;
  windowMaterials: THREE.MeshStandardMaterial[];
  disputeMarker?: THREE.Group;
}

export interface FarmPlotInstance {
  id: string;
  townId: number;
  position: THREE.Vector3;
  growth: number; // 0..1 (1 = ready to harvest)
  tended: boolean;
  mesh: THREE.Group;
  cropMeshes: THREE.Object3D[];
}

export interface WastePileInstance {
  id: string;
  townId: number;
  position: THREE.Vector3;
  amount: number; // 0..1
  mesh: THREE.Group;
}

export interface TownResources {
  rawFood: number;
  cookedMeals: number;
  unique: Record<UniqueResourceType, number>;
}

export interface Treaty {
  id: string;
  week: number;
  townA: number;
  townB: number;
  type: 'peace' | 'trade' | 'border_settlement' | 'alliance';
  summary: string;
  expiresWeek: number;
}

export interface TerritoryDispute {
  id: string;
  aggressorTownId: number;
  victimTownId: number;
  houseId: string;
  position: THREE.Vector3;
  severity: number;
  resolved: boolean;
}

export interface TownSpec {
  id: number;
  name: string;
  mayorName: string;
  providerId: ProviderId;
  uniqueResource: UniqueResourceType;
  uniqueResourceLabel: string;
  color: number;
  accentColor: number;
  hexColor: string;
  center: THREE.Vector3;
  territoryRadius: number;
}

export const PROVIDER_CATALOG: Record<
  ProviderId,
  Omit<ProviderOptionConfig, 'savedInVault' | 'keyHint'>
> = {
  minimax: {
    id: 'minimax',
    label: 'MiniMax.io',
    domain: 'minimax.io',
    defaultBaseUrl: 'https://api.minimax.io/v1',
    selectedModel: 'MiniMax-M3.1-Flash',
    modelOptions: [
      'MiniMax-M3.1-Flash',
      'MiniMax-M2.5',
      'MiniMax-M2.5-highspeed',
      'MiniMax-Text-01',
    ],
    temperature: 0.75,
    useLiveLlm: true,
    allowFallbackProvider: false,
    customBaseUrl: '',
    doctrine: 'expansionist',
  },
  nvidia: {
    id: 'nvidia',
    label: 'NVIDIA NIM',
    domain: 'nvidia.com',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    selectedModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    modelOptions: [
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'nvidia/llama-3.3-nemotron-super-49b-v1',
      'meta/llama-3.3-70b-instruct',
      'deepseek-ai/deepseek-r1',
    ],
    temperature: 0.7,
    useLiveLlm: true,
    allowFallbackProvider: false,
    customBaseUrl: '',
    doctrine: 'mercantile',
  },
  reflection: {
    id: 'reflection',
    label: 'Reflection.ai',
    domain: 'reflection.ai',
    defaultBaseUrl: 'https://api.reflection.ai/v1',
    selectedModel: 'Beam-1.0-501B-A23B',
    modelOptions: [
      'Beam-1.0-501B-A23B',
      'Reflection-Llama-3.1-70B',
      'Reflection-Coder-70B',
    ],
    temperature: 0.65,
    useLiveLlm: true,
    allowFallbackProvider: false,
    customBaseUrl: '',
    doctrine: 'balanced',
  },
  amd: {
    id: 'amd',
    label: 'AMD AI',
    domain: 'amd.com',
    defaultBaseUrl: 'https://api.amd.com/v1',
    selectedModel: 'amd/Instella-3B-Instruct',
    modelOptions: [
      'amd/Instella-3B-Instruct',
      'amd/Instella-3B-Math',
      'amd/AMD-OLMo-1B-SFT-DPO',
      'meta-llama/Llama-3.3-70B-Instruct-ROCm',
    ],
    temperature: 0.75,
    useLiveLlm: true,
    allowFallbackProvider: false,
    customBaseUrl: '',
    doctrine: 'agrarian',
  },
  coarena: {
    id: 'coarena',
    label: 'CoArena.ai',
    domain: 'coarena.ai',
    defaultBaseUrl: 'https://api.coarena.ai/v1',
    selectedModel: 'coarena-auto',
    modelOptions: [
      'coarena-auto',
      'coarena-arena-router',
      'coarena-reasoning-pro',
      'coarena-fast',
    ],
    temperature: 0.8,
    useLiveLlm: true,
    allowFallbackProvider: false,
    customBaseUrl: '',
    doctrine: 'militarist',
  },
};

export const RESOURCE_META: Record<
  UniqueResourceType,
  { label: string; icon: string; color: number; hex: string; roleHint: string }
> = {
  iron: {
    label: 'Iron Ore',
    icon: '⛏️',
    color: 0xc95b4b,
    hex: '#e06c5a',
    roleHint: 'Needed for tools & army weapons',
  },
  crystal: {
    label: 'Silicon Crystal',
    icon: '💎',
    color: 0x76b900,
    hex: '#8cd91a',
    roleHint: 'Needed for civic lamps & tech',
  },
  herbs: {
    label: 'Elixir Herbs',
    icon: '🌿',
    color: 0x38bdf8,
    hex: '#38bdf8',
    roleHint: 'Needed for health & medicine',
  },
  timber: {
    label: 'Hardwood Timber',
    icon: '🪵',
    color: 0xf59e0b,
    hex: '#f59e0b',
    roleHint: 'Needed for building houses & cooking fires',
  },
  stone: {
    label: 'Carved Stone',
    icon: '🪨',
    color: 0xa855f7,
    hex: '#c084fc',
    roleHint: 'Needed for foundations & defenses',
  },
};
