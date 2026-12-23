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
import { EndOfSimRecapUI } from './recap';
import { buildFiveTownsWorld, TOWN_SPECS, updateWorldLighting } from './town';
import { PROVIDER_CATALOG, type ProviderId, type ProviderOptionConfig } from './types';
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

// Build the 5-Town World, Agents, History Ledger, Providers & Diplomacy
const world = buildFiveTownsWorld(scene);
const towns = createInitialTownStates(scene, world);
const history = new SimulationHistoryLedger();
const diplomacy = new DiplomacyAndMayorEngine();

const providerConfigs: Record<ProviderId, ProviderOptionConfig> = {
  minimax: { ...PROVIDER_CATALOG.minimax, configuredOnServer: false },
  nvidia: { ...PROVIDER_CATALOG.nvidia, configuredOnServer: false },
  reflection: { ...PROVIDER_CATALOG.reflection, configuredOnServer: false },
  amd: { ...PROVIDER_CATALOG.amd, configuredOnServer: false },
  coarena: { ...PROVIDER_CATALOG.coarena, configuredOnServer: false },
};

const eventLogs: string[] = [
  '🌍 Year 1, Spring: 5 AI Towns founded around the Central Council Rotunda (MiniMax.io, NVIDIA, Reflection.ai, AMD AI, CoArena.ai).',
  '🌾 Scripted workers began farming, foraging, cooking meals, cleaning streets, and extracting unique resources.',
];
const addLog = (msg: string) => {
  eventLogs.unshift(msg);
  if (eventLogs.length > 50) eventLogs.length = 50;
};

// Record Founding Milestone Card so the Chronicle starts from Year 1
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

// Calendar State: 1 in-game Day = 16 real seconds at 1x speed; 4 seasonal weeks (28 days) = 1 Year; 100 Years max!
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

const recapUI = new EndOfSimRecapUI(towns, history, providerConfigs, {
  onInspectMapAt: (pos, radius = 28) => {
    desiredTarget.copy(pos);
    desiredRadius = radius;
    autoRotate = false;
  },
  onRestartSimulation: () => {
    window.location.reload();
  },
});

function concludeSimulation(reason: SimEndReason) {
  if (history.simEnded) {
    recapUI.open();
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
  recapUI.open();

  // Optional live AI Historian synthesis if any provider has an active API key
  const activeCfg =
    (leaderSpec &&
      (providerConfigs[leaderSpec.providerId].configuredOnServer ||
        providerConfigs[leaderSpec.providerId].sessionApiKey.trim())
      ? providerConfigs[leaderSpec.providerId]
      : null) ??
    Object.values(providerConfigs).find((c) => c.configuredOnServer || c.sessionApiKey.trim()) ??
    null;

  if (activeCfg) {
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

const hud = new SimulationHUD(scene, world, towns, diplomacy, history, providerConfigs, eventLogs, addLog, {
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
});

// Probe server /api/health to detect configured .env provider keys & model overrides
fetch('/api/health')
  .then((r) => r.json())
  .then((h: { configured?: Record<string, boolean>; models?: Record<string, string> }) => {
    if (h.configured) {
      for (const pid of Object.keys(providerConfigs) as ProviderId[]) {
        providerConfigs[pid].configuredOnServer = Boolean(h.configured[pid]);
        if (h.models?.[pid]) {
          providerConfigs[pid].selectedModel = h.models[pid];
        }
      }
    }
    const activeCount = Object.values(providerConfigs).filter((c) => c.configuredOnServer).length;
    addLog(
      activeCount > 0
        ? `🔑 /api/health: ${activeCount}/5 AI Mayor API keys active on server.`
        : `🧠 /api/health connected (no .env keys set — Mayors running autonomous Strategic AI until keys added).`,
    );
    hud.renderPanels();
  })
  .catch(() => {
    addLog('ℹ️ Running in local offline mode — Strategic AI Doctrines active for all 5 Mayors.');
  });

const clock = new THREE.Clock();
const MAX_SUBSTEP_DT = 0.12;

renderer.setAnimationLoop(() => {
  const rawDt = Math.min(clock.getDelta(), 0.1);

  // WASD / Arrow camera panning works even after sim ends so user can inspect the final 3D map!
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

      // End Condition 1: 100 Years Have Passed!
      if (cal.year > MAX_SIM_YEARS) {
        concludeSimulation('hundred_years_reached');
        break;
      }

      const dayPhase = (simTimeSeconds % SECONDS_PER_DAY) / SECONDS_PER_DAY;
      const isNight = dayPhase > 0.78 || dayPhase < 0.1;

      // Trigger Weekly Central Council Summit every Day 7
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

      // End Condition 2: Only One Town Remains (or all collapsed)!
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

  // Smooth camera interpolation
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
