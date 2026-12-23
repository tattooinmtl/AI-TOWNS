import * as THREE from 'three';
import {
  findNearestSurvivingRival,
  getTownBedCapacity,
  getTownPopulation,
  tryBuildHouseForTown,
  tryRecruitCitizenForTown,
  tryTrainSoldierForTown,
  type TownSimState,
} from './agents';
import type { DiplomacyAndMayorEngine } from './diplomacy';
import { MAX_SIM_YEARS, type SimCalendar, type SimulationHistoryLedger } from './history';
import { TOWN_SPECS, type BuiltWorld } from './town';
import {
  RESOURCE_META,
  type ProviderId,
  type ProviderOptionConfig,
  type UniqueResourceType,
} from './types';

export interface HudCallbacks {
  onFocusTarget: (pos: THREE.Vector3, radius?: number) => void;
  onSetSpeed: (mult: number) => void;
  onTriggerSummitNow: () => void;
  onConcludeOrOpenRecap: () => void;
}

export class SimulationHUD {
  selectedTownId = 0;
  private speedMult = 1;
  private clockEl: HTMLElement;
  private leftEl: HTMLElement;
  private rightEl: HTMLElement;
  private modalBackdrop: HTMLElement;
  private concludeBtn: HTMLButtonElement;
  private focusBtns: HTMLButtonElement[] = [];
  private speedBtns: Map<number, HTMLButtonElement> = new Map();

  constructor(
    private scene: THREE.Scene,
    private world: BuiltWorld,
    private towns: TownSimState[],
    private diplomacy: DiplomacyAndMayorEngine,
    private history: SimulationHistoryLedger,
    private providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    private eventLogs: string[],
    private addLog: (msg: string) => void,
    private cb: HudCallbacks,
  ) {
    const topbar = document.createElement('div');
    topbar.className = 'hud-topbar';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'topbar-group';
    const title = document.createElement('span');
    title.className = 'brand-title';
    title.textContent = 'AI TOWNS • 100-YR CHRONICLE';
    leftGroup.appendChild(title);

    this.clockEl = document.createElement('span');
    this.clockEl.className = 'clock-pill';
    this.clockEl.textContent = `Year 1/${MAX_SIM_YEARS} • Spring (Wk 1 • Day 1/7)`;
    leftGroup.appendChild(this.clockEl);

    const addFocusBtn = (label: string, onClick: () => void, initialActive = false) => {
      const btn = document.createElement('button');
      btn.className = `hud-btn${initialActive ? ' active' : ''}`;
      btn.textContent = label;
      btn.onclick = () => {
        this.focusBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        onClick();
      };
      this.focusBtns.push(btn);
      leftGroup.appendChild(btn);
    };

    addFocusBtn('🌍 Map', () => this.cb.onFocusTarget(new THREE.Vector3(0, 0, 0), 74), true);
    addFocusBtn('🏛️ Council', () => this.cb.onFocusTarget(new THREE.Vector3(0, 0, 0), 22));

    for (const spec of TOWN_SPECS) {
      addFocusBtn(`${spec.name}`, () => {
        this.selectedTownId = spec.id;
        this.cb.onFocusTarget(spec.center, 27);
        this.renderPanels();
      });
    }

    const rightGroup = document.createElement('div');
    rightGroup.className = 'topbar-group';

    for (const spd of [0, 1, 4, 15, 60]) {
      const sBtn = document.createElement('button');
      sBtn.className = `hud-btn${spd === 1 ? ' active' : ''}`;
      sBtn.textContent = spd === 0 ? '⏸' : `${spd}x`;
      sBtn.onclick = () => {
        if (this.history.simEnded) return;
        this.setSpeedIndicator(spd);
        this.cb.onSetSpeed(spd);
      };
      this.speedBtns.set(spd, sBtn);
      rightGroup.appendChild(sBtn);
    }

    const summitBtn = document.createElement('button');
    summitBtn.className = 'hud-btn summit-btn';
    summitBtn.textContent = '🔔 Summit Now';
    summitBtn.onclick = () => {
      if (!this.history.simEnded) this.cb.onTriggerSummitNow();
    };
    rightGroup.appendChild(summitBtn);

    this.concludeBtn = document.createElement('button');
    this.concludeBtn.className = 'hud-btn';
    this.concludeBtn.style.borderColor = 'rgba(250, 204, 21, 0.55)';
    this.concludeBtn.style.color = '#fde047';
    this.concludeBtn.textContent = '🏁 End & Recap';
    this.concludeBtn.onclick = () => this.cb.onConcludeOrOpenRecap();
    rightGroup.appendChild(this.concludeBtn);

    const aiBtn = document.createElement('button');
    aiBtn.className = 'hud-btn ai-btn';
    aiBtn.textContent = '⚙️ AI Providers (5)';
    aiBtn.onclick = () => this.openProviderModal();
    rightGroup.appendChild(aiBtn);

    topbar.appendChild(leftGroup);
    topbar.appendChild(rightGroup);
    document.body.appendChild(topbar);

    this.leftEl = document.createElement('div');
    this.leftEl.className = 'hud-left';
    document.body.appendChild(this.leftEl);

    this.rightEl = document.createElement('div');
    this.rightEl.className = 'hud-right';
    document.body.appendChild(this.rightEl);

    const hint = document.createElement('div');
    hint.className = 'controls-hint';
    hint.textContent =
      'Drag: Orbit • Right-Drag / WASD: Pan • Scroll: Zoom • Sim ends automatically when 1 Town remains or 100 Years pass';
    document.body.appendChild(hint);

    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'ai-modal-backdrop';
    document.body.appendChild(this.modalBackdrop);

    this.renderPanels();
  }

  setSpeedIndicator(spd: number) {
    this.speedMult = spd;
    this.speedBtns.forEach((b, k) => b.classList.toggle('active', k === spd));
  }

  updateClock(cal: SimCalendar, dayPhase: number) {
    const timeLabel =
      dayPhase < 0.25 ? 'Dawn' : dayPhase < 0.6 ? 'Day' : dayPhase < 0.8 ? 'Dusk' : 'Night';
    const livingCount = this.towns.filter((t) => !t.eliminated).length;
    const summitTag = this.diplomacy.isSummitActive ? ' • 🏛️ SUMMIT' : '';
    const endTag = this.history.simEnded
      ? ' • 🏁 ERA ENDED'
      : this.speedMult === 0
        ? ' [PAUSED]'
        : '';
    this.clockEl.textContent = `Year ${Math.min(MAX_SIM_YEARS, cal.year)}/${MAX_SIM_YEARS} • ${cal.season} (Wk ${cal.week} • Day ${cal.dayOfWeek}/7 • ${timeLabel}) • ${livingCount}/5 Alive${summitTag}${endTag}`;

    if (this.history.simEnded) {
      this.concludeBtn.textContent = '📜 Open Era Recap';
    }
  }

  renderPanels() {
    const town = this.towns[this.selectedTownId];
    const spec = town.facilities.spec;
    const cfg = this.providerConfigs[spec.providerId];
    const m = town.mayor;
    const pop = getTownPopulation(town);
    const beds = getTownBedCapacity(town);
    const workers = town.citizens.filter((c) => c.role === 'worker').length;
    const soldiers = town.citizens.filter((c) => c.role === 'soldier').length;
    const encroachingCount = town.facilities.houses.filter((h) => h.encroachingOnTownId !== null).length;

    const statusBadge = town.eliminated
      ? `🏴 Fallen in Year ${town.eliminatedYear}`
      : cfg.configuredOnServer || cfg.sessionApiKey.trim()
        ? '🟢 Live LLM Ready'
        : `🧠 Strategic AI (${cfg.doctrine})`;

    const selectorHtml = TOWN_SPECS.map((s) => {
      const isDead = this.towns[s.id].eliminated;
      return `<button class="hud-btn ${s.id === this.selectedTownId ? 'active' : ''}" data-select-town="${s.id}" style="border-bottom: 2px solid ${isDead ? '#475569' : s.hexColor}; padding:3px 7px; font-size:11px; opacity:${isDead ? 0.6 : 1};">${isDead ? '💀 ' : ''}${s.providerId}</button>`;
    }).join('');

    const uniquePills = (Object.keys(RESOURCE_META) as UniqueResourceType[])
      .map((rk) => {
        const meta = RESOURCE_META[rk];
        const isNative = rk === spec.uniqueResource;
        return `<div class="res-pill ${isNative ? 'native-export' : ''}" title="${meta.roleHint}">
          <span>${meta.icon} ${meta.label.split(' ')[1] ?? meta.label}${isNative ? ' ★' : ''}</span>
          <span class="res-val">${Math.floor(town.resources.unique[rk])}</span>
        </div>`;
      })
      .join('');

    const todoHtml = town.mayorTodos
      .map(
        (td) =>
          `<div class="todo-item ${td.done ? 'done' : td.priority === 1 ? 'urgent' : ''}">
            <span>${td.done ? '✅' : td.priority === 1 ? '🔥' : '⬜'}</span>
            <span>${td.label}</span>
          </div>`,
      )
      .join('');

    const fallenBanner = town.eliminated
      ? `<div class="decree-box" style="border-left-color:#ef4444; background:rgba(239,68,68,0.14); color:#fecaca;">
           <strong>🏴 FALLEN REALM (Year ${town.eliminatedYear})</strong><br/>
           ${town.eliminationReason ?? 'Overrun during frontier warfare.'}
         </div>`
      : `<div class="decree-box">${town.lastAiReason}</div>`;

    const controlsDisabled = town.eliminated || this.history.simEnded ? 'disabled style="opacity:0.45; pointer-events:none;"' : '';

    this.leftEl.innerHTML = `
      <div style="display:flex; gap:4px; flex-wrap:wrap;">${selectorHtml}</div>
      <div class="mayor-header">
        <div class="mayor-title-row">
          <span class="mayor-name" style="color:${town.eliminated ? '#94a3b8' : spec.hexColor}">${spec.name}</span>
          <span class="provider-chip">${cfg.label}</span>
        </div>
        <div style="font-size:11.5px; color:#cbd5e1;">
          👑 <strong>${spec.mayorName}</strong> • <span style="color:#94a3b8">${cfg.selectedModel}</span>
        </div>
        <div style="font-size:11px; color:#94a3b8;">${statusBadge} • Last: ${town.lastAiProviderUsed}</div>
      </div>

      ${fallenBanner}

      <div>
        <div class="section-title">Mayor Survival & Town Hygiene</div>
        <div class="meters-grid">
          <div class="meter-card">
            <div class="meter-label"><span>🍖 Hunger</span><span>${town.eliminated ? 0 : Math.round(m.needs.hunger)}%</span></div>
            <div class="meter-bar"><div class="meter-fill" style="width:${town.eliminated ? 0 : m.needs.hunger}%; background:#f59e0b;"></div></div>
          </div>
          <div class="meter-card">
            <div class="meter-label"><span>💤 Sleep/Energy</span><span>${town.eliminated ? 0 : Math.round(m.needs.energy)}%</span></div>
            <div class="meter-bar"><div class="meter-fill" style="width:${town.eliminated ? 0 : m.needs.energy}%; background:#38bdf8;"></div></div>
          </div>
          <div class="meter-card">
            <div class="meter-label"><span>❤️ Health</span><span>${town.eliminated ? 0 : Math.round(m.needs.health)}%</span></div>
            <div class="meter-bar"><div class="meter-fill" style="width:${town.eliminated ? 0 : m.needs.health}%; background:#ef4444;"></div></div>
          </div>
          <div class="meter-card">
            <div class="meter-label"><span>🧹 Hygiene</span><span>${Math.round(town.cleanliness)}%</span></div>
            <div class="meter-bar"><div class="meter-fill" style="width:${town.cleanliness}%; background:#22c55e;"></div></div>
          </div>
        </div>
      </div>

      <div>
        <div class="section-title">Population, Food & Unique Exports (★)</div>
        <div class="res-grid" style="margin-bottom:5px;">
          <div class="res-pill"><span>👥 Pop / Beds</span><span class="res-val">${pop} / ${beds}</span></div>
          <div class="res-pill"><span>🛠️ Work / ⚔️ Army</span><span class="res-val">${workers} / ${soldiers}</span></div>
          <div class="res-pill"><span>🍲 Meals / Raw</span><span class="res-val">${Math.floor(town.resources.cookedMeals)} / ${Math.floor(town.resources.rawFood)}</span></div>
        </div>
        <div class="res-grid">
          ${uniquePills}
          <div class="res-pill"><span>🏠 Houses</span><span class="res-val">${town.facilities.houses.length}${encroachingCount ? ` (${encroachingCount}⚠️)` : ''}</span></div>
        </div>
      </div>

      <div>
        <div class="section-title">AI Mayor Survival & Governance To-Do List</div>
        <div class="todo-list">${todoHtml}</div>
      </div>

      <div>
        <div class="section-title">Direct Mayor Orders (Sandbox Test)</div>
        <div class="action-grid">
          <button class="hud-btn" data-act="house" ${controlsDisabled}>+ Build House</button>
          <button class="hud-btn" data-act="encroach" ${controlsDisabled}>+ Border Encroach ⚠️</button>
          <button class="hud-btn" data-act="citizen" ${controlsDisabled}>+ Add Citizen</button>
          <button class="hud-btn" data-act="soldier" ${controlsDisabled}>+ Draft Soldier</button>
          <button class="hud-btn" data-act="attack" ${controlsDisabled} style="grid-column: span 2; border-color:rgba(239,68,68,0.5); color:#fca5a5;">
            ${town.warTargetTownId !== null ? `🏳️ Recall Army from ${TOWN_SPECS[town.warTargetTownId].name}` : `⚔️ Send Army to Attack Rival`}
          </button>
        </div>
      </div>
    `;

    this.leftEl.querySelectorAll<HTMLButtonElement>('[data-select-town]').forEach((btn) => {
      btn.onclick = () => {
        this.selectedTownId = Number(btn.dataset.selectTown);
        this.renderPanels();
      };
    });

    this.leftEl.querySelector<HTMLButtonElement>('[data-act="house"]')?.addEventListener('click', () => {
      if (town.eliminated || this.history.simEnded) return;
      town.resources.unique.timber = Math.max(town.resources.unique.timber, 3);
      town.resources.unique.stone = Math.max(town.resources.unique.stone, 2);
      tryBuildHouseForTown(
        town,
        this.towns,
        this.world,
        this.diplomacy.disputes,
        this.diplomacy.relations,
        this.history,
        this.addLog,
      );
      this.renderPanels();
    });

    this.leftEl.querySelector<HTMLButtonElement>('[data-act="encroach"]')?.addEventListener('click', () => {
      if (town.eliminated || this.history.simEnded) return;
      const rival = findNearestSurvivingRival(town.id, this.towns);
      if (!rival) return;
      town.resources.unique.timber = Math.max(town.resources.unique.timber, 3);
      town.resources.unique.stone = Math.max(town.resources.unique.stone, 2);
      const h = tryBuildHouseForTown(
        town,
        this.towns,
        this.world,
        this.diplomacy.disputes,
        this.diplomacy.relations,
        this.history,
        this.addLog,
        rival.id,
      );
      if (h) this.cb.onFocusTarget(h.position, 22);
      this.renderPanels();
    });

    this.leftEl.querySelector<HTMLButtonElement>('[data-act="citizen"]')?.addEventListener('click', () => {
      if (town.eliminated || this.history.simEnded) return;
      town.resources.cookedMeals = Math.max(town.resources.cookedMeals, getTownPopulation(town) * 2 + 2);
      if (!tryRecruitCitizenForTown(this.scene, town, this.history, this.addLog)) {
        this.addLog(`ℹ️ ${spec.name} needs another completed House before adding more people!`);
      }
      this.renderPanels();
    });

    this.leftEl.querySelector<HTMLButtonElement>('[data-act="soldier"]')?.addEventListener('click', () => {
      if (town.eliminated || this.history.simEnded) return;
      town.resources.unique.iron = Math.max(town.resources.unique.iron, 2);
      tryTrainSoldierForTown(town, this.history, this.addLog);
      this.renderPanels();
    });

    this.leftEl.querySelector<HTMLButtonElement>('[data-act="attack"]')?.addEventListener('click', () => {
      if (town.eliminated || this.history.simEnded) return;
      if (town.warTargetTownId !== null) {
        this.history.concludeWar(
          town.id,
          town.warTargetTownId,
          'recalled',
          `${spec.name} recalled its expeditionary soldiers.`,
        );
        this.addLog(`🏳️ ${spec.name} recalled its soldiers.`);
        town.warTargetTownId = null;
      } else {
        if (town.citizens.filter((c) => c.role === 'soldier').length === 0) {
          town.resources.unique.iron = Math.max(town.resources.unique.iron, 2);
          tryTrainSoldierForTown(town, this.history, this.addLog);
        }
        const disputeEnemyId = this.diplomacy.disputes.find(
          (d) => !d.resolved && d.victimTownId === town.id && !this.towns[d.aggressorTownId]?.eliminated,
        )?.aggressorTownId;
        const targetTown =
          disputeEnemyId !== undefined
            ? this.towns[disputeEnemyId]
            : findNearestSurvivingRival(town.id, this.towns);
        if (targetTown) {
          this.diplomacy.declareWarWithHistory(
            town,
            targetTown,
            cfg.doctrine,
            this.history,
            this.addLog,
            false,
          );
        }
      }
      this.renderPanels();
    });

    const activeDisputes = this.diplomacy.disputes.filter((d) => !d.resolved);
    const activeWars = this.towns.filter((t) => !t.eliminated && t.warTargetTownId !== null);

    const treatiesHtml =
      this.diplomacy.treaties.length === 0
        ? `<div class="log-entry" style="color:#94a3b8;">Weekly Summit convenes every Day 7 at the Central Rotunda (or click "Summit Now").</div>`
        : this.diplomacy.treaties
            .slice(0, 6)
            .map((tr) => `<div class="log-entry"><strong>Wk ${tr.week} (${tr.type}):</strong> ${tr.summary}</div>`)
            .join('');

    const logsHtml = this.eventLogs
      .slice(0, 12)
      .map((l) => `<div class="log-entry">${l}</div>`)
      .join('');

    this.rightEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span class="section-title" style="margin:0;">Realm Diplomacy & Wars</span>
        <span style="font-size:11px; color:${activeDisputes.length || activeWars.length ? '#fca5a5' : '#86efac'};">
          ${activeDisputes.length} Disputes • ${activeWars.length} Active Wars • ${this.history.wars.length} Total
        </span>
      </div>

      <div>
        <div class="section-title">Central Council Treaties & Trades</div>
        <div class="log-list">${treatiesHtml}</div>
      </div>

      <div>
        <div class="section-title">Live Realm & Summit Chronicle</div>
        <div class="log-list">${logsHtml}</div>
      </div>
    `;
  }

  openProviderModal() {
    const cardsHtml = TOWN_SPECS.map((spec) => {
      const cfg = this.providerConfigs[spec.providerId];
      const modelOpts = cfg.modelOptions
        .map((m) => `<option value="${m}" ${m === cfg.selectedModel ? 'selected' : ''}>${m}</option>`)
        .join('');
      const doctrines = ['expansionist', 'mercantile', 'balanced', 'agrarian', 'militarist']
        .map((d) => `<option value="${d}" ${d === cfg.doctrine ? 'selected' : ''}>${d}</option>`)
        .join('');

      return `
        <div class="provider-card" style="border-top: 3px solid ${spec.hexColor};">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="color:${spec.hexColor}; font-size:14px;">${cfg.label}</strong>
            <span style="font-size:11px; color:${cfg.configuredOnServer ? '#4ade80' : '#94a3b8'};">
              ${cfg.configuredOnServer ? '● Server .env Key Set' : '○ No .env Key'}
            </span>
          </div>
          <div style="font-size:11.5px; color:#cbd5e1;">Town: <strong>${spec.name}</strong> (${spec.mayorName})</div>

          <label>Model Preset
            <select data-p="${cfg.id}" data-field="modelPreset">${modelOpts}</select>
          </label>
          <label>Custom Model ID (optional override)
            <input type="text" data-p="${cfg.id}" data-field="customModel" value="${cfg.selectedModel}" />
          </label>
          <label>Strategic AI Doctrine
            <select data-p="${cfg.id}" data-field="doctrine">${doctrines}</select>
          </label>
          <label>Session API Key (optional, sent only to local /api/llm)
            <input type="password" data-p="${cfg.id}" data-field="apiKey" placeholder="Paste ${cfg.id.toUpperCase()}_API_KEY..." value="${cfg.sessionApiKey}" />
          </label>
          <label>Base URL
            <input type="text" data-p="${cfg.id}" data-field="baseUrl" placeholder="${cfg.defaultBaseUrl}" value="${cfg.customBaseUrl}" />
          </label>
        </div>
      `;
    }).join('');

    this.modalBackdrop.innerHTML = `
      <div class="ai-modal">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div>
            <h3 style="margin:0; font-size:18px;">5-Town AI Mayor Providers & Model Options</h3>
            <p style="margin:4px 0 0; font-size:12px; color:#94a3b8;">
              Configure MiniMax.io, NVIDIA, Reflection.ai, AMD AI, and CoArena.ai. Mayors seamlessly use live LLM calls when keys are set and fall back to their Strategic Doctrine otherwise.
            </p>
          </div>
          <button class="hud-btn" id="close-ai-modal">✕ Save & Close</button>
        </div>
        <div class="provider-cards">${cardsHtml}</div>
      </div>
    `;

    this.modalBackdrop.classList.add('open');

    this.modalBackdrop.querySelectorAll<HTMLSelectElement>('select[data-field="modelPreset"]').forEach((sel) => {
      sel.onchange = () => {
        const pid = sel.dataset.p!;
        const inp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${pid}"][data-field="customModel"]`,
        );
        if (inp) inp.value = sel.value;
      };
    });

    const saveAndClose = () => {
      for (const spec of TOWN_SPECS) {
        const cfg = this.providerConfigs[spec.providerId];
        const modelInp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${cfg.id}"][data-field="customModel"]`,
        );
        const docSel = this.modalBackdrop.querySelector<HTMLSelectElement>(
          `select[data-p="${cfg.id}"][data-field="doctrine"]`,
        );
        const keyInp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${cfg.id}"][data-field="apiKey"]`,
        );
        const urlInp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${cfg.id}"][data-field="baseUrl"]`,
        );

        if (modelInp?.value.trim()) cfg.selectedModel = modelInp.value.trim();
        if (docSel?.value) cfg.doctrine = docSel.value as ProviderOptionConfig['doctrine'];
        if (keyInp) cfg.sessionApiKey = keyInp.value.trim();
        if (urlInp) cfg.customBaseUrl = urlInp.value.trim();
      }
      this.modalBackdrop.classList.remove('open');
      this.renderPanels();
    };

    this.modalBackdrop.querySelector('#close-ai-modal')?.addEventListener('click', saveAndClose);
    this.modalBackdrop.onclick = (ev) => {
      if (ev.target === this.modalBackdrop) saveAndClose();
    };
  }
}
