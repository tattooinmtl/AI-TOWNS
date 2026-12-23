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
import type { ArchivedChronicleSnapshot } from './recap';
import { TOWN_SPECS, type BuiltWorld } from './town';
import {
  RESOURCE_META,
  type AccountState,
  type ProviderId,
  type ProviderOptionConfig,
  type SavedSimulationSummary,
  type UniqueResourceType,
} from './types';

export type ProfileModalTab = 'account' | 'keys' | 'history';

export interface HudCallbacks {
  onFocusTarget: (pos: THREE.Vector3, radius?: number) => void;
  onSetSpeed: (mult: number) => void;
  onTriggerSummitNow: () => void;
  onConcludeOrOpenRecap: () => void;
  onAuthSessionChanged: () => Promise<void>;
  onSaveSnapshotToProfile: () => Promise<void>;
  onOpenArchivedSimulation: (snapshot: ArchivedChronicleSnapshot, createdAt: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class SimulationHUD {
  selectedTownId = 0;
  private speedMult = 1;
  private clockEl: HTMLElement;
  private leftEl: HTMLElement;
  private rightEl: HTMLElement;
  private modalBackdrop: HTMLElement;
  private concludeBtn: HTMLButtonElement;
  private accountBtn: HTMLButtonElement;
  private focusBtns: HTMLButtonElement[] = [];
  private speedBtns: Map<number, HTMLButtonElement> = new Map();

  private profileTab: ProfileModalTab = 'account';
  private profileStatusMsg = '';
  private profileStatusIsError = false;
  private pastRuns: SavedSimulationSummary[] = [];

  constructor(
    private scene: THREE.Scene,
    private world: BuiltWorld,
    private towns: TownSimState[],
    private diplomacy: DiplomacyAndMayorEngine,
    private history: SimulationHistoryLedger,
    private providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    private account: AccountState,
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

    this.accountBtn = document.createElement('button');
    this.accountBtn.className = 'hud-btn ai-btn';
    this.accountBtn.textContent = '🔐 Sign In / Key Vault';
    this.accountBtn.onclick = () => this.openProfileModal(this.account.authenticated ? 'keys' : 'account');
    rightGroup.appendChild(this.accountBtn);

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
      'Drag: Orbit • Right-Drag / WASD: Pan • Scroll: Zoom • Sign In to store private encrypted AI keys & save past 100-year runs';
    document.body.appendChild(hint);

    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'ai-modal-backdrop';
    document.body.appendChild(this.modalBackdrop);

    this.renderPanels();
  }

  refreshAccountButton() {
    if (this.account.authenticated && this.account.username) {
      const vaultCount = Object.values(this.providerConfigs).filter((c) => c.savedInVault).length;
      this.accountBtn.textContent = `👤 @${this.account.username} (${vaultCount}/5 Keys)`;
    } else {
      this.accountBtn.textContent = '🔐 Sign In / Key Vault';
    }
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
    this.refreshAccountButton();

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
      : cfg.savedInVault
        ? `🔒 Your SQL Key (${cfg.keyHint})`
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
           ${escapeHtml(town.eliminationReason ?? 'Overrun during frontier warfare.')}
         </div>`
      : `<div class="decree-box">${escapeHtml(town.lastAiReason)}</div>`;

    const controlsDisabled =
      town.eliminated || this.history.simEnded ? 'disabled style="opacity:0.45; pointer-events:none;"' : '';

    this.leftEl.innerHTML = `
      <div style="display:flex; gap:4px; flex-wrap:wrap;">${selectorHtml}</div>
      <div class="mayor-header">
        <div class="mayor-title-row">
          <span class="mayor-name" style="color:${town.eliminated ? '#94a3b8' : spec.hexColor}">${spec.name}</span>
          <span class="provider-chip">${cfg.label}</span>
        </div>
        <div style="font-size:11.5px; color:#cbd5e1;">
          👑 <strong>${spec.mayorName}</strong> • <span style="color:#94a3b8">${escapeHtml(cfg.selectedModel)}</span>
        </div>
        <div style="font-size:11px; color:#94a3b8;">${escapeHtml(statusBadge)} • Last: ${escapeHtml(town.lastAiProviderUsed)}</div>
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
            .map((tr) => `<div class="log-entry"><strong>Wk ${tr.week} (${tr.type}):</strong> ${escapeHtml(tr.summary)}</div>`)
            .join('');

    const logsHtml = this.eventLogs
      .slice(0, 12)
      .map((l) => `<div class="log-entry">${escapeHtml(l)}</div>`)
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

  // ==========================================================================
  // Unified Account Login, Encrypted SQL Key Vault & Past Simulations Profile
  // ==========================================================================

  async openProfileModal(initialTab: ProfileModalTab = 'account') {
    this.profileTab = initialTab;
    this.profileStatusMsg = '';
    this.profileStatusIsError = false;
    this.modalBackdrop.classList.add('open');

    if (initialTab === 'history' && this.account.authenticated) {
      await this.fetchPastSimulations();
    }
    this.renderProfileModal();
  }

  private async fetchPastSimulations() {
    try {
      const res = await fetch('/api/simulations', { credentials: 'same-origin' });
      if (res.ok) {
        const data = (await res.json()) as { runs?: SavedSimulationSummary[] };
        this.pastRuns = data.runs ?? [];
      }
    } catch {
      this.pastRuns = [];
    }
  }

  private renderProfileModal() {
    if (!this.modalBackdrop.classList.contains('open')) return;

    const sqlBadge =
      this.account.sqlEngine === 'postgres'
        ? '🟢 Cloud PostgreSQL Connected'
        : this.account.persistentCloudSql
          ? '🟢 Local SQLite (.data/ai-towns.sqlite)'
          : '🟡 Ephemeral SQLite (/tmp) — Add Neon DATABASE_URL on Vercel for permanent cloud SQL';

    const statusBanner = this.profileStatusMsg
      ? `<div class="decree-box" style="border-left-color:${this.profileStatusIsError ? '#ef4444' : '#22c55e'}; background:${this.profileStatusIsError ? 'rgba(239,68,68,0.14)' : 'rgba(34,197,94,0.14)'}; color:${this.profileStatusIsError ? '#fecaca' : '#bbf7d0'};">
           ${escapeHtml(this.profileStatusMsg)}
         </div>`
      : '';

    let tabBodyHtml = '';
    if (this.profileTab === 'account') {
      tabBodyHtml = this.renderAccountTab(sqlBadge);
    } else if (this.profileTab === 'keys') {
      tabBodyHtml = this.renderKeysVaultTab();
    } else {
      tabBodyHtml = this.renderPastSimulationsTab();
    }

    this.modalBackdrop.innerHTML = `
      <div class="ai-modal">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
          <div>
            <h3 style="margin:0; font-size:18px;">
              ${this.account.authenticated ? `👤 @${escapeHtml(this.account.username ?? '')} — Profile, Encrypted Key Vault & History` : '🔐 Account Sign In, Private Key Vault & Simulation History'}
            </h3>
            <p style="margin:4px 0 0; font-size:12px; color:#94a3b8;">
              Zero public API keys: your personal provider keys are encrypted with AES-256-GCM in SQL and only usable by your logged-in session.
            </p>
          </div>
          <button class="hud-btn" id="close-profile-modal">✕ Close</button>
        </div>

        <div class="recap-tabs">
          <button class="recap-tab-btn ${this.profileTab === 'account' ? 'active' : ''}" data-ptab="account">
            👤 Account
          </button>
          <button class="recap-tab-btn ${this.profileTab === 'keys' ? 'active' : ''}" data-ptab="keys">
            🔐 Encrypted AI Keys (5)
          </button>
          <button class="recap-tab-btn ${this.profileTab === 'history' ? 'active' : ''}" data-ptab="history">
            📜 Past Simulations
          </button>
        </div>

        ${statusBanner}
        ${tabBodyHtml}
      </div>
    `;

    this.bindProfileModalEvents();
  }

  private renderAccountTab(sqlBadge: string): string {
    if (this.account.authenticated) {
      const vaultCount = Object.values(this.providerConfigs).filter((c) => c.savedInVault).length;
      return `
        <div class="recap-story-card" style="--card-accent: #22c55e;">
          <div class="story-card-meta">
            <span class="story-badge" style="color:#86efac;">● SIGNED IN</span>
            <span class="story-date">${escapeHtml(sqlBadge)}</span>
          </div>
          <h3 class="story-title">Welcome, @${escapeHtml(this.account.username ?? '')}</h3>
          <p class="story-body-text">
            You have <strong>${vaultCount} / 5</strong> encrypted AI provider keys stored in your private SQL vault.
            Completed 100-year or last-town-standing simulations are automatically archived to your profile.
          </p>
          <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:6px;">
            <button class="hud-btn ai-btn" data-ptab="keys">🔐 Manage My 5 AI Keys</button>
            <button class="hud-btn summit-btn" data-ptab="history">📜 View Saved Simulations</button>
            <button class="hud-btn" id="logout-account-btn" style="border-color:rgba(239,68,68,0.5); color:#fca5a5;">🚪 Sign Out</button>
          </div>
        </div>
      `;
    }

    return `
      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap:14px;">
        <div class="provider-card" style="border-top: 3px solid #38bdf8; padding:16px;">
          <strong style="font-size:15px; color:#f8fafc;">Sign In or Create Account</strong>
          <span style="font-size:11.5px; color:#94a3b8;">${escapeHtml(sqlBadge)}</span>

          <label style="margin-top:6px;">Username
            <input type="text" id="auth-username" placeholder="e.g. commander_erik" autocomplete="username" />
          </label>
          <label>Password (min 6 chars)
            <input type="password" id="auth-password" placeholder="••••••••" autocomplete="current-password" />
          </label>

          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="hud-btn active" id="btn-do-login" style="flex:1; padding:8px;">Sign In</button>
            <button class="hud-btn ai-btn" id="btn-do-register" style="flex:1; padding:8px;">Create Account</button>
          </div>
        </div>

        <div class="provider-card" style="border-top: 3px solid #a855f7; padding:16px;">
          <strong style="font-size:15px; color:#f8fafc;">Why Create an Account?</strong>
          <ul style="margin:6px 0 0; padding-left:18px; font-size:12.5px; color:#cbd5e1; line-height:1.55;">
            <li><strong>Private Encrypted Keys:</strong> Save your personal MiniMax.io, NVIDIA, Reflection.ai, AMD AI, and CoArena.ai keys encrypted with AES-256-GCM in SQL—never exposed publicly.</li>
            <li><strong>Simulation History Archive:</strong> Automatically save every 100-year or last-town-standing chronicle to your profile and replay the interactive War & Treaty cards anytime.</li>
            <li><strong>Free Guest Mode:</strong> Play anytime without signing in using the built-in Strategic AI Doctrines.</li>
          </ul>
        </div>
      </div>
    `;
  }

  private renderKeysVaultTab(): string {
    const authNotice = !this.account.authenticated
      ? `<div class="decree-box">
           🔒 <strong>Guest Mode:</strong> You can customize local Models & Strategic Doctrines below, or <a href="#" id="jump-login-link" style="color:#38bdf8;">Sign In / Create an Account</a> to save encrypted API keys in SQL.
         </div>`
      : '';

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
            <strong style="color:${spec.hexColor}; font-size:14px;">${escapeHtml(cfg.label)}</strong>
            <span style="font-size:11px; color:${cfg.savedInVault ? '#4ade80' : '#94a3b8'};">
              ${cfg.savedInVault ? `🔒 SQL (${escapeHtml(cfg.keyHint)})` : '○ No Key Saved'}
            </span>
          </div>
          <div style="font-size:11.5px; color:#cbd5e1;">Town: <strong>${spec.name}</strong> (${spec.mayorName})</div>

          <label>Model Preset
            <select data-p="${cfg.id}" data-field="modelPreset">${modelOpts}</select>
          </label>
          <label>Custom Model ID
            <input type="text" data-p="${cfg.id}" data-field="customModel" value="${escapeHtml(cfg.selectedModel)}" />
          </label>
          <label>Strategic AI Doctrine
            <select data-p="${cfg.id}" data-field="doctrine">${doctrines}</select>
          </label>
          ${
            this.account.authenticated
              ? `<label>Personal API Key (AES-256-GCM encrypted in SQL)
                   <input type="password" data-p="${cfg.id}" data-field="apiKey" placeholder="${cfg.savedInVault ? `Leave blank to keep ${escapeHtml(cfg.keyHint)}` : `Paste your ${cfg.id.toUpperCase()} key...`}" value="" />
                 </label>
                 ${
                   cfg.savedInVault
                     ? `<label style="flex-direction:row; align-items:center; gap:6px; color:#fca5a5; cursor:pointer;">
                          <input type="checkbox" data-p="${cfg.id}" data-field="clearKey" /> Remove saved key from SQL
                        </label>`
                     : ''
                 }`
              : ''
          }
          <label>Custom Base URL (optional)
            <input type="text" data-p="${cfg.id}" data-field="baseUrl" placeholder="${escapeHtml(cfg.defaultBaseUrl)}" value="${escapeHtml(cfg.customBaseUrl)}" />
          </label>
        </div>
      `;
    }).join('');

    return `
      ${authNotice}
      <div class="provider-cards">${cardsHtml}</div>
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        <button class="hud-btn active" id="save-vault-keys-btn" style="padding:8px 18px;">
          ${this.account.authenticated ? '💾 Encrypt & Save Keys to SQL Vault' : '💾 Apply Local Doctrine & Model Options'}
        </button>
      </div>
    `;
  }

  private renderPastSimulationsTab(): string {
    if (!this.account.authenticated) {
      return `
        <div class="recap-story-card" style="--card-accent: #a855f7;">
          <h3 class="story-title">Sign In to Track Your Past Simulations</h3>
          <p class="story-body-text">
            Logged-in commanders have every completed 100-year or last-town-standing run saved to SQL so you can revisit wars, causes, treaties, and civilization scorecards anytime.
          </p>
          <div><button class="hud-btn ai-btn" data-ptab="account">🔐 Go to Sign In / Register</button></div>
        </div>
      `;
    }

    const runsCards =
      this.pastRuns.length === 0
        ? `<div class="recap-story-card" style="--card-accent: #64748b;">
             <p class="story-body-text">No saved simulation chronicles yet. Finish a simulation (or click "Save Current Simulation Snapshot" below) to archive it to your SQL profile!</p>
           </div>`
        : this.pastRuns
            .map(
              (r) => `
              <div class="recap-story-card" style="--card-accent: #38bdf8;">
                <div class="story-card-meta">
                  <span class="story-badge">${r.end_reason === 'last_town_standing' ? '🏆 SOLE SURVIVOR' : r.end_reason === 'hundred_years_reached' ? '⏳ 100 YEARS' : '📜 SNAPSHOT'}</span>
                  <span class="story-date">${escapeHtml(r.created_at.slice(0, 16).replace('T', ' '))}</span>
                </div>
                <h3 class="story-title">${escapeHtml(r.title)}</h3>
                <p class="story-body-text">${escapeHtml(r.epilogue)}</p>
                <div class="story-metrics-row">
                  <span class="story-metric-pill">Winner: <strong>${escapeHtml(r.winner_town)} (${escapeHtml(r.winner_provider)})</strong></span>
                  <span class="story-metric-pill">Duration: <strong>${r.years_elapsed} Yrs (${r.weeks_elapsed} Wks)</strong></span>
                  <span class="story-metric-pill">Wars: <strong>${r.wars_count}</strong></span>
                  <span class="story-metric-pill">Treaties: <strong>${r.treaties_count}</strong></span>
                  <span class="story-metric-pill">Survivors: <strong>${r.surviving_count}/5</strong></span>
                </div>
                <div class="story-card-footer" style="gap:6px;">
                  <button class="hud-btn active" data-open-run="${r.id}">📖 Open Interactive Recap</button>
                  <button class="hud-btn" data-del-run="${r.id}" style="color:#fca5a5;">🗑️</button>
                </div>
              </div>
            `,
            )
            .join('');

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
        <span style="font-size:12.5px; color:#cbd5e1;">Saved Chronicles for <strong>@${escapeHtml(this.account.username ?? '')}</strong> (${this.pastRuns.length})</span>
        <button class="hud-btn summit-btn" id="save-current-run-btn">💾 Save Current Simulation Snapshot</button>
      </div>
      <div class="recap-cards-grid">${runsCards}</div>
    `;
  }

  private bindProfileModalEvents() {
    this.modalBackdrop.querySelector('#close-profile-modal')?.addEventListener('click', () => {
      this.modalBackdrop.classList.remove('open');
    });
    this.modalBackdrop.onclick = (ev) => {
      if (ev.target === this.modalBackdrop) this.modalBackdrop.classList.remove('open');
    };

    this.modalBackdrop.querySelectorAll<HTMLElement>('[data-ptab]').forEach((el) => {
      el.onclick = async (e) => {
        e.preventDefault();
        this.profileTab = el.dataset.ptab as ProfileModalTab;
        this.profileStatusMsg = '';
        if (this.profileTab === 'history' && this.account.authenticated) {
          await this.fetchPastSimulations();
        }
        this.renderProfileModal();
      };
    });

    this.modalBackdrop.querySelector('#jump-login-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      this.profileTab = 'account';
      this.renderProfileModal();
    });

    // Sign In / Register Handlers
    const submitAuth = async (action: 'login' | 'register') => {
      const uInp = this.modalBackdrop.querySelector<HTMLInputElement>('#auth-username');
      const pInp = this.modalBackdrop.querySelector<HTMLInputElement>('#auth-password');
      const username = uInp?.value.trim() ?? '';
      const password = pInp?.value ?? '';

      const res = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, username, password }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        this.profileStatusIsError = true;
        this.profileStatusMsg = data.error ?? 'Authentication failed.';
        this.renderProfileModal();
        return;
      }

      await this.cb.onAuthSessionChanged();
      this.profileStatusIsError = false;
      this.profileStatusMsg =
        action === 'register'
          ? 'Account created and signed in! Add your encrypted AI keys below.'
          : 'Signed in! Your encrypted key vault and past simulations are loaded.';
      this.profileTab = 'keys';
      this.renderPanels();
      this.renderProfileModal();
    };

    this.modalBackdrop.querySelector('#btn-do-login')?.addEventListener('click', () => void submitAuth('login'));
    this.modalBackdrop.querySelector('#btn-do-register')?.addEventListener('click', () => void submitAuth('register'));

    this.modalBackdrop.querySelector('#logout-account-btn')?.addEventListener('click', async () => {
      await fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
      await this.cb.onAuthSessionChanged();
      this.pastRuns = [];
      this.profileStatusIsError = false;
      this.profileStatusMsg = 'Signed out cleanly.';
      this.renderPanels();
      this.renderProfileModal();
    });

    // Preset -> Custom Model Sync
    this.modalBackdrop.querySelectorAll<HTMLSelectElement>('select[data-field="modelPreset"]').forEach((sel) => {
      sel.onchange = () => {
        const pid = sel.dataset.p!;
        const inp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${pid}"][data-field="customModel"]`,
        );
        if (inp) inp.value = sel.value;
      };
    });

    // Save Encrypted Keys to SQL Vault
    this.modalBackdrop.querySelector('#save-vault-keys-btn')?.addEventListener('click', async () => {
      const entries: {
        provider: string;
        apiKey?: string;
        clearKey?: boolean;
        preferredModel?: string;
        baseUrl?: string;
      }[] = [];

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
        const clearChk = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${cfg.id}"][data-field="clearKey"]`,
        );
        const urlInp = this.modalBackdrop.querySelector<HTMLInputElement>(
          `input[data-p="${cfg.id}"][data-field="baseUrl"]`,
        );

        if (modelInp?.value.trim()) cfg.selectedModel = modelInp.value.trim();
        if (docSel?.value) cfg.doctrine = docSel.value as ProviderOptionConfig['doctrine'];
        if (urlInp) cfg.customBaseUrl = urlInp.value.trim();

        entries.push({
          provider: cfg.id,
          apiKey: keyInp?.value.trim() || undefined,
          clearKey: Boolean(clearChk?.checked),
          preferredModel: cfg.selectedModel,
          baseUrl: cfg.customBaseUrl,
        });
      }

      if (this.account.authenticated) {
        const res = await fetch('/api/keys', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ entries }),
        });
        if (!res.ok) {
          this.profileStatusIsError = true;
          this.profileStatusMsg = 'Failed to save encrypted keys to SQL.';
          this.renderProfileModal();
          return;
        }
        await this.cb.onAuthSessionChanged();
        this.profileStatusIsError = false;
        this.profileStatusMsg = 'Encrypted keys & model preferences saved to your private SQL vault!';
        this.renderPanels();
        this.renderProfileModal();
      } else {
        this.modalBackdrop.classList.remove('open');
        this.renderPanels();
      }
    });

    // Past Simulations History Actions
    this.modalBackdrop.querySelector('#save-current-run-btn')?.addEventListener('click', async () => {
      await this.cb.onSaveSnapshotToProfile();
      await this.fetchPastSimulations();
      this.profileStatusIsError = false;
      this.profileStatusMsg = 'Saved current simulation chronicle to your SQL profile!';
      this.renderProfileModal();
    });

    this.modalBackdrop.querySelectorAll<HTMLButtonElement>('[data-open-run]').forEach((btn) => {
      btn.onclick = async () => {
        const runId = Number(btn.dataset.openRun);
        const res = await fetch(`/api/simulations?id=${runId}`, { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          run?: { chronicle_json: string; created_at: string };
        };
        if (data.run?.chronicle_json) {
          const parsed = JSON.parse(data.run.chronicle_json) as ArchivedChronicleSnapshot;
          this.modalBackdrop.classList.remove('open');
          this.cb.onOpenArchivedSimulation(parsed, data.run.created_at);
        }
      };
    });

    this.modalBackdrop.querySelectorAll<HTMLButtonElement>('[data-del-run]').forEach((btn) => {
      btn.onclick = async () => {
        const runId = Number(btn.dataset.delRun);
        await fetch(`/api/simulations?id=${runId}`, {
          method: 'DELETE',
          credentials: 'same-origin',
        });
        await this.fetchPastSimulations();
        this.renderProfileModal();
      };
    });
  }
}
