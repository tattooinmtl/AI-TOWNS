import * as THREE from 'three';
import {
  createInitialTownStates,
  getTownPopulation,
  stepTownAgentsAndMechanics,
  type TownSimState,
} from './agents';
import { DiplomacyAndMayorEngine, queryMayorLlm } from './diplomacy';
import {
  computeCalendar,
  MAX_SIM_YEARS,
  SimulationHistoryLedger,
  type SimEndReason,
} from './history';
import { EndOfSimRecapUI, serializeChronicleSnapshot } from './recap';
import { buildFiveTownsWorld, TOWN_SPECS, updateWorldLighting } from './town';
import {
  PROVIDER_CATALOG,
  type AccountState,
  type ProviderId,
  type ProviderOptionConfig,
} from './types';
import { SimulationHUD } from './ui';

const app = document.getElementById('app')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.5, 340);

// Interactive Orbit + Pan + Zoom Camera Rig
const camTarget = new THREE.Vector3(0, 0, 0);
const desiredTarget = new THREE.Vector3(0, 0, 0);
let camYaw = 0.55;
let camPitch = 0.62;
let camRadius = 74;
let desiredRadius = 74;
let autoRotate = true;

let isDragging = false;
let dragButton = 0;
let lastPointerX = 0;
let lastPointerY = 0;
const keysDown = new Set<string>();

renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', (e) => {
  isDragging = true;
  dragButton = e.button;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  autoRotate = false;
});
window.addEventListener('pointerup', () => {
  isDragging = false;
});
window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;

  if (dragButton === 0 && !e.shiftKey) {
    camYaw -= dx * 0.0065;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0055, 0.22, 1.35);
  } else {
    const panScale = camRadius * 0.0016;
    const forward = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    desiredTarget.addScaledVector(right, -dx * panScale);
    desiredTarget.addScaledVector(forward, dy * panScale);
  }
});
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    desiredRadius = THREE.MathUtils.clamp(desiredRadius + e.deltaY * 0.045, 14, 125);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (document.activeElement?.tagName === 'INPUT') return;
  keysDown.add(e.key.toLowerCase());
});
window.addEventListener('keyup', (e) => keysDown.delete(e.key.toLowerCase()));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Build the 5-Town World, Agents, History Ledger, Account State, Providers & Diplomacy
const world = buildFiveTownsWorld(scene);
const towns = createInitialTownStates(scene, world);
const history = new SimulationHistoryLedger();
const diplomacy = new DiplomacyAndMayorEngine();

const accountState: AccountState = {
  authenticated: false,
  userId: null,
  username: null,
  sqlEngine: 'sqlite',
  persistentCloudSql: true,
};

const providerConfigs: Record<ProviderId, ProviderOptionConfig> = {
  minimax: { ...PROVIDER_CATALOG.minimax, savedInVault: false, keyHint: '' },
  nvidia: { ...PROVIDER_CATALOG.nvidia, savedInVault: false, keyHint: '' },
  reflection: { ...PROVIDER_CATALOG.reflection, savedInVault: false, keyHint: '' },
  amd: { ...PROVIDER_CATALOG.amd, savedInVault: false, keyHint: '' },
  coarena: { ...PROVIDER_CATALOG.coarena, savedInVault: false, keyHint: '' },
};

const eventLogs: string[] = [
  '🌍 Year 1, Spring: 5 AI Towns founded around the Central Council Rotunda (MiniMax.io, NVIDIA, Reflection.ai, AMD AI, CoArena.ai).',
  '🔒 Public keys disabled — Sign In to unlock your private SQL-encrypted AI keys & profile simulation history.',
];
const addLog = (msg: string) => {
  eventLogs.unshift(msg);
  if (eventLogs.length > 50) eventLogs.length = 50;
};

history.recordEvent({
  category: 'milestone',
  icon: '🌍',
  accentHex: '#38bdf8',
  badgeText: 'FOUNDING OF THE FIVE REALMS',
  title: 'The Pentagon Covenant of Year 1',
  involvedTownIds: [0, 1, 2, 3, 4],
  why: 'Five rival AI Mayors established neighboring settlements around the Central Council Rotunda, each controlling one essential resource.',
  whatHappened:
    'MiniMaxia (Iron), Nvidian Reach (Crystal), Reflectia (Herbs), Amdoria (Timber), and CoArena Bastion (Stone) lit their hearths and began the 100-year era.',
  impact: 'Weekly Central Council Summits established every Day 7 to trade resources and arbitrate border disputes.',
  metrics: [
    { label: 'Towns Founded', value: '5 Realms' },
    { label: 'Era Horizon', value: '100 Years' },
  ],
  mapPos: { x: 0, z: 0 },
});

const SECONDS_PER_DAY = 16;
let simTimeSeconds = 3;
let lastDayNumber = 1;
let speedMultiplier = 1;
let hudRefreshAccum = 0;

function pickLeadingTown(allTowns: TownSimState[]): TownSimState | null {
  const living = allTowns.filter((t) => !t.eliminated);
  if (living.length === 0) return null;
  if (living.length === 1) return living[0];

  let best = living[0];
  let bestScore = -Infinity;
  for (const t of living) {
    const st = history.townStats[t.id];
    const score =
      getTownPopulation(t) * 14 +
      t.facilities.houses.length * 9 +
      st.tradesCompleted * 4 +
      st.treatiesSigned * 5 +
      st.enemiesSlain * 6;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

async function saveSimulationToUserProfile(): Promise<void> {
  if (!accountState.authenticated) return;
  const leader =
    history.winnerTownId !== null ? towns[history.winnerTownId] : pickLeadingTown(towns);
  const leaderSpec = leader?.facilities.spec;
  const survivorsCount = towns.filter((t) => !t.eliminated).length;
  const totalTreaties =
    Math.floor(history.townStats.reduce((s, t) => s + t.treatiesSigned, 0) / 2) +
    Math.floor(history.townStats.reduce((s, t) => s + t.tradesCompleted, 0) / 2);

  const title =
    history.endReason === 'last_town_standing' && leaderSpec
      ? `${leaderSpec.name} Sole Victory (Yr ${history.currentYear})`
      : history.endReason === 'hundred_years_reached' && leaderSpec
        ? `100-Year Era — Led by ${leaderSpec.name}`
        : `Year ${history.currentYear} Realm Chronicle`;

  const epilogue =
    history.aiHistorianEpilogue ||
    `Simulated ${Math.min(100, history.currentYear)} years (${history.currentWeek} weeks) with ${history.wars.length} wars and ${totalTreaties} pacts.`;

  try {
    const res = await fetch('/api/simulations', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title,
        endReason: history.endReason ?? 'manual_conclude',
        yearsElapsed: Math.min(100, history.currentYear),
        weeksElapsed: history.currentWeek,
        winnerTown: leaderSpec?.name ?? 'None',
        winnerProvider: leaderSpec?.providerId ?? 'none',
        survivingCount: survivorsCount,
        warsCount: history.wars.length,
        treatiesCount: totalTreaties,
        epilogue,
        chronicle: serializeChronicleSnapshot(history),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { id?: number };
      if (data.id) {
        recapUI.savedRunId = data.id;
        addLog(`💾 Simulation chronicle saved to @${accountState.username}'s SQL profile (#${data.id}).`);
      }
    }
  } catch {
    // Ignore transient network errors
  }
}

async function syncAccountAndVaultFromServer(): Promise<void> {
  try {
    const res = await fetch('/api/health', { credentials: 'same-origin' });
    if (!res.ok) return;
    const h = (await res.json()) as {
      authenticated?: boolean;
      user?: { userId: number; username: string } | null;
      sqlEngine?: 'postgres' | 'sqlite';
      persistentCloudSql?: boolean;
      configured?: Record<string, boolean>;
      keyHints?: Record<string, string>;
      models?: Record<string, string>;
      baseUrls?: Record<string, string>;
    };

    accountState.authenticated = Boolean(h.authenticated && h.user);
    accountState.userId = h.user?.userId ?? null;
    accountState.username = h.user?.username ?? null;
    accountState.sqlEngine = h.sqlEngine ?? 'sqlite';
    accountState.persistentCloudSql = Boolean(h.persistentCloudSql);

    for (const pid of Object.keys(providerConfigs) as ProviderId[]) {
      providerConfigs[pid].savedInVault = Boolean(h.configured?.[pid]);
      providerConfigs[pid].keyHint = h.keyHints?.[pid] ?? '';
      if (h.models?.[pid]) providerConfigs[pid].selectedModel = h.models[pid];
      if (h.baseUrls?.[pid] !== undefined) providerConfigs[pid].customBaseUrl = h.baseUrls[pid];
    }

    // If simulation already ended as a guest and user just logged in, auto-save the finished run!
    if (accountState.authenticated && history.simEnded && recapUI.savedRunId === null) {
      await saveSimulationToUserProfile();
    }
  } catch {
    // Local static mode fallback
  }
}

let hud!: SimulationHUD;

const recapUI = new EndOfSimRecapUI(towns, history, providerConfigs, accountState, {
  onInspectMapAt: (pos, radius = 28) => {
    desiredTarget.copy(pos);
    desiredRadius = radius;
    autoRotate = false;
  },
  onRestartSimulation: () => {
    window.location.reload();
  },
  onOpenAuthProfile: (tab) => {
    void hud.openProfileModal(tab);
  },
  onSaveRunToProfile: async () => {
    await saveSimulationToUserProfile();
  },
});

function concludeSimulation(reason: SimEndReason) {
  if (history.simEnded) {
    recapUI.openLiveRecap();
    return;
  }

  history.simEnded = true;
  history.endReason = reason;
  speedMultiplier = 0;
  diplomacy.isSummitActive = false;
  history.closeAllOngoingWarsAtSimEnd();

  const leader = pickLeadingTown(towns);
  history.winnerTownId = leader ? leader.id : null;

  const survivors = towns.filter((t) => !t.eliminated);
  const leaderSpec = leader?.facilities.spec;

  if (reason === 'last_town_standing') {
    const title = leaderSpec
      ? `${leaderSpec.name} (${leaderSpec.providerId}) Achieved Total Realm Victory!`
      : 'Twilight of the Five Realms';
    history.recordEvent({
      category: 'milestone',
      icon: '🏆',
      accentHex: '#fbbf24',
      badgeText: 'ERA FINALE • SOLE SURVIVOR',
      title,
      involvedTownIds: leader ? [leader.id] : [0, 1, 2, 3, 4],
      why: 'Every rival town either fell in siege warfare or collapsed under resource exhaustion, leaving a single sovereign town standing.',
      whatHappened: leaderSpec
        ? `${leaderSpec.mayorName} unified the map in Year ${history.currentYear} (${history.currentSeason}).`
        : 'No surviving settlements remained.',
      impact: 'Simulation halted automatically; era chronicle sealed.',
      metrics: [
        { label: 'Final Year', value: `Year ${history.currentYear}` },
        { label: 'Total Wars', value: `${history.wars.length}` },
      ],
      mapPos: leaderSpec ? { x: leaderSpec.center.x, z: leaderSpec.center.z } : { x: 0, z: 0 },
    });
    addLog(`🏆 SIMULATION OVER: ${title}`);
  } else if (reason === 'hundred_years_reached') {
    history.currentYear = MAX_SIM_YEARS;
    const title = leaderSpec
      ? `100 Years Completed — ${leaderSpec.name} Crowned Premier Civilization`
      : '100 Years Completed Across the Realm';
    history.recordEvent({
      category: 'milestone',
      icon: '⏳',
      accentHex: '#38bdf8',
      badgeText: 'ERA FINALE • 100 YEARS ELAPSED',
      title,
      involvedTownIds: survivors.map((s) => s.id),
      why: 'The full 100-year historical horizon (400 seasonal weeks) elapsed.',
      whatHappened: `${survivors.length} of the original 5 AI towns endured across a full century of harvests, summits, border disputes, and wars.`,
      impact: 'Simulation halted automatically at Year 100; interactive chronicle generated.',
      metrics: [
        { label: 'Surviving Towns', value: `${survivors.length} / 5` },
        { label: 'Total Wars', value: `${history.wars.length}` },
      ],
      mapPos: { x: 0, z: 0 },
    });
    addLog(`⏳ 100 YEARS ELAPSED: Simulation concluded! Opening interactive Era Recap.`);
  } else {
    addLog(`📜 Simulation concluded in Year ${history.currentYear} — opening interactive Era Recap.`);
  }

  hud.setSpeedIndicator(0);
  hud.updateClock(computeCalendar(Math.floor(simTimeSeconds / SECONDS_PER_DAY)), 0.35);
  hud.renderPanels();
  recapUI.openLiveRecap();

  // Auto-save to user's SQL profile if logged in!
  if (accountState.authenticated && recapUI.savedRunId === null) {
    void saveSimulationToUserProfile().then(() => recapUI.render());
  }

  // Optional live AI Historian synthesis ONLY using the logged-in user's own SQL key
  const activeCfg =
    (leaderSpec && providerConfigs[leaderSpec.providerId].savedInVault
      ? providerConfigs[leaderSpec.providerId]
      : null) ??
    Object.values(providerConfigs).find((c) => c.savedInVault) ??
    null;

  if (accountState.authenticated && activeCfg) {
    const summaryPayload = {
      endReason: reason,
      yearEnded: history.currentYear,
      winner: leaderSpec ? `${leaderSpec.name} (${leaderSpec.providerId})` : 'None',
      survivors: survivors.map((s) => TOWN_SPECS[s.id].name),
      fallen: history.townStats
        .filter((st) => !st.survived)
        .map((st) => ({
          town: TOWN_SPECS[st.townId].name,
          year: st.eliminatedYear,
          why: st.eliminationWhy,
        })),
      wars: history.wars.slice(0, 6).map((w) => ({
        name: w.warName,
        why: w.whyStarted,
        outcome: w.outcomeSummary,
      })),
    };
    void queryMayorLlm(
      activeCfg,
      'You are the Grand Chronicler of the Five AI Realms. Write a vivid 2-sentence historical epilogue (max 48 words) summarizing how the era ended, who won, and why the major wars happened.',
      JSON.stringify(summaryPayload),
      130,
    ).then((res) => {
      if (res?.text) {
        history.aiHistorianEpilogue = res.text.trim();
        recapUI.render();
      }
    });
  }
}

hud = new SimulationHUD(
  scene,
  world,
  towns,
  diplomacy,
  history,
  providerConfigs,
  accountState,
  eventLogs,
  addLog,
  {
    onFocusTarget: (pos, radius = 28) => {
      desiredTarget.copy(pos);
      desiredRadius = radius;
      autoRotate = radius > 60;
    },
    onSetSpeed: (mult) => {
      if (!history.simEnded) speedMultiplier = mult;
    },
    onTriggerSummitNow: () => {
      if (history.simEnded) return;
      const cal = computeCalendar(Math.floor(simTimeSeconds / SECONDS_PER_DAY));
      diplomacy.startWeeklySummit(cal.week, cal.year, cal.season, towns, addLog);
      desiredTarget.set(0, 0, 0);
      desiredRadius = 23;
      autoRotate = false;
      hud.renderPanels();
    },
    onConcludeOrOpenRecap: () => {
      concludeSimulation('manual_conclude');
    },
    onAuthSessionChanged: async () => {
      await syncAccountAndVaultFromServer();
      hud.renderPanels();
    },
    onSaveSnapshotToProfile: async () => {
      await saveSimulationToUserProfile();
    },
    onOpenArchivedSimulation: (snapshot, createdAt) => {
      recapUI.openArchivedChronicle(snapshot, createdAt);
    },
  },
);

void syncAccountAndVaultFromServer().then(() => {
  if (accountState.authenticated) {
    const keyCount = Object.values(providerConfigs).filter((c) => c.savedInVault).length;
    addLog(`👤 Welcome back @${accountState.username} — ${keyCount}/5 encrypted SQL AI keys active.`);
  }
  hud.renderPanels();
});

const clock = new THREE.Clock();
const MAX_SUBSTEP_DT = 0.12;

renderer.setAnimationLoop(() => {
  const rawDt = Math.min(clock.getDelta(), 0.1);

  if (keysDown.size > 0) {
    const panSpeed = camRadius * 0.65 * rawDt;
    const forward = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    const right = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw));
    if (keysDown.has('w') || keysDown.has('arrowup')) desiredTarget.addScaledVector(forward, panSpeed);
    if (keysDown.has('s') || keysDown.has('arrowdown')) desiredTarget.addScaledVector(forward, -panSpeed);
    if (keysDown.has('d') || keysDown.has('arrowright')) desiredTarget.addScaledVector(right, panSpeed);
    if (keysDown.has('a') || keysDown.has('arrowleft')) desiredTarget.addScaledVector(right, -panSpeed);
    desiredTarget.x = THREE.MathUtils.clamp(desiredTarget.x, -75, 75);
    desiredTarget.z = THREE.MathUtils.clamp(desiredTarget.z, -75, 75);
    autoRotate = false;
  }

  if (!history.simEnded && speedMultiplier > 0) {
    let remainingDt = rawDt * speedMultiplier;

    while (remainingDt > 0 && !history.simEnded) {
      const stepDt = Math.min(remainingDt, MAX_SUBSTEP_DT);
      remainingDt -= stepDt;

      simTimeSeconds += stepDt;
      const totalDaysElapsed = Math.floor(simTimeSeconds / SECONDS_PER_DAY);
      const cal = computeCalendar(totalDaysElapsed);
      history.syncClock(cal);

      if (cal.year > MAX_SIM_YEARS) {
        concludeSimulation('hundred_years_reached');
        break;
      }

      const dayPhase = (simTimeSeconds % SECONDS_PER_DAY) / SECONDS_PER_DAY;
      const isNight = dayPhase > 0.78 || dayPhase < 0.1;

      if (cal.dayOfWeek === 7 && lastDayNumber !== 7) {
        diplomacy.startWeeklySummit(cal.week, cal.year, cal.season, towns, addLog);
      }
      lastDayNumber = cal.dayOfWeek;

      stepTownAgentsAndMechanics(
        stepDt,
        scene,
        world,
        towns,
        diplomacy.disputes,
        history,
        isNight,
        diplomacy.isSummitActive,
        addLog,
      );
      diplomacy.update(stepDt, cal.week, scene, world, towns, providerConfigs, history, addLog);

      const survivingTowns = towns.filter((t) => !t.eliminated);
      if (survivingTowns.length <= 1) {
        concludeSimulation('last_town_standing');
        break;
      }
    }

    if (!history.simEnded) {
      const totalDaysElapsed = Math.floor(simTimeSeconds / SECONDS_PER_DAY);
      const cal = computeCalendar(totalDaysElapsed);
      const dayPhase = (simTimeSeconds % SECONDS_PER_DAY) / SECONDS_PER_DAY;
      updateWorldLighting(world, renderer, scene, dayPhase);
      hud.updateClock(cal, dayPhase);
    }
  }

  if (autoRotate && !history.simEnded) camYaw += rawDt * 0.045;
  camTarget.lerp(desiredTarget, 1 - Math.exp(-rawDt * 8));
  camRadius = THREE.MathUtils.lerp(camRadius, desiredRadius, 1 - Math.exp(-rawDt * 8));

  const horiz = Math.cos(camPitch) * camRadius;
  const vert = Math.sin(camPitch) * camRadius;
  camera.position.set(
    camTarget.x + Math.sin(camYaw) * horiz,
    camTarget.y + vert,
    camTarget.z + Math.cos(camYaw) * horiz,
  );
  camera.lookAt(camTarget);

  hudRefreshAccum += rawDt;
  if (hudRefreshAccum >= 0.45) {
    hudRefreshAccum = 0;
    hud.renderPanels();
  }

  renderer.render(scene, camera);
});
