import * as THREE from 'three';
import { getTownPopulation, type TownSimState } from './agents';
import type {
  MajorEventCard,
  SimEndReason,
  SimulationHistoryLedger,
  TownLifetimeStats,
  WarDossier,
} from './history';
import { TOWN_SPECS } from './town';
import type { AccountState, ProviderId, ProviderOptionConfig } from './types';

type RecapTab = 'overview' | 'wars' | 'conquests' | 'treaties' | 'civilizations';

export interface ArchivedChronicleSnapshot {
  currentYear: number;
  currentWeek: number;
  currentSeason: string;
  endReason: SimEndReason | null;
  winnerTownId: number | null;
  aiHistorianEpilogue: string | null;
  wars: WarDossier[];
  majorEvents: MajorEventCard[];
  townStats: TownLifetimeStats[];
}

export function serializeChronicleSnapshot(history: SimulationHistoryLedger): ArchivedChronicleSnapshot {
  return {
    currentYear: history.currentYear,
    currentWeek: history.currentWeek,
    currentSeason: history.currentSeason,
    endReason: history.endReason,
    winnerTownId: history.winnerTownId,
    aiHistorianEpilogue: history.aiHistorianEpilogue,
    wars: history.wars,
    majorEvents: history.majorEvents,
    townStats: history.townStats,
  };
}

export interface RecapCallbacks {
  onInspectMapAt: (pos: THREE.Vector3, radius?: number) => void;
  onRestartSimulation: () => void;
  onOpenAuthProfile: (initialTab: 'account' | 'keys' | 'history') => void;
  onSaveRunToProfile: () => Promise<void>;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class EndOfSimRecapUI {
  private backdrop: HTMLElement;
  private minimizedBar: HTMLElement;
  private activeTab: RecapTab = 'overview';
  private filterTownId: number | null = null;
  private searchQuery = '';

  savedRunId: number | null = null;
  private archivedView: { snapshot: ArchivedChronicleSnapshot; savedAt: string } | null = null;

  constructor(
    private towns: TownSimState[],
    private liveHistory: SimulationHistoryLedger,
    private providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    private account: AccountState,
    private cb: RecapCallbacks,
  ) {
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'recap-backdrop';
    document.body.appendChild(this.backdrop);

    this.minimizedBar = document.createElement('div');
    this.minimizedBar.className = 'recap-minimized-pill';
    this.minimizedBar.innerHTML = `
      <span style="font-size:12.5px; font-weight:700; color:#fde68a;">🏁 Simulation Frozen — Inspecting Final 3D Map</span>
      <button class="hud-btn summit-btn" id="reopen-recap-btn">📜 Re-open Interactive Era Recap</button>
      <button class="hud-btn" id="restart-from-pill-btn">🔄 New 100-Yr Sim</button>
    `;
    document.body.appendChild(this.minimizedBar);

    this.minimizedBar.querySelector('#reopen-recap-btn')?.addEventListener('click', () => {
      this.minimizedBar.classList.remove('visible');
      this.backdrop.classList.add('open');
    });
    this.minimizedBar.querySelector('#restart-from-pill-btn')?.addEventListener('click', () => {
      this.cb.onRestartSimulation();
    });
  }

  openLiveRecap() {
    this.archivedView = null;
    this.minimizedBar.classList.remove('visible');
    this.backdrop.classList.add('open');
    this.render();
  }

  openArchivedChronicle(snapshot: ArchivedChronicleSnapshot, savedAt: string) {
    this.archivedView = { snapshot, savedAt };
    this.activeTab = 'overview';
    this.filterTownId = null;
    this.searchQuery = '';
    this.minimizedBar.classList.remove('visible');
    this.backdrop.classList.add('open');
    this.render();
  }

  close() {
    this.backdrop.classList.remove('open');
    this.minimizedBar.classList.remove('visible');
  }

  minimizeToPeekMap(targetPos?: THREE.Vector3, radius = 32) {
    this.backdrop.classList.remove('open');
    if (this.liveHistory.simEnded) {
      this.minimizedBar.classList.add('visible');
    }
    if (targetPos) {
      this.cb.onInspectMapAt(targetPos, radius);
    }
  }

  private getActiveChronicle(): ArchivedChronicleSnapshot {
    if (this.archivedView) return this.archivedView.snapshot;
    return serializeChronicleSnapshot(this.liveHistory);
  }

  render() {
    if (!this.backdrop.classList.contains('open')) return;

    const data = this.getActiveChronicle();
    const isArchived = this.archivedView !== null;

    const survivorsCount = data.townStats.filter((st) => st.survived).length;
    const winnerSpec =
      data.winnerTownId !== null
        ? TOWN_SPECS[data.winnerTownId]
        : TOWN_SPECS[data.townStats.find((s) => s.survived)?.townId ?? 0];
    const winnerProvider = winnerSpec ? this.providerConfigs[winnerSpec.providerId] : null;

    let badgeLabel = isArchived
      ? `📂 SAVED PROFILE ARCHIVE (${this.archivedView!.savedAt.slice(0, 10)})`
      : '📜 ERA CHRONICLE CONCLUDED';
    let heroTitle = 'Chronicle of the Five AI Realms';

    if (data.endReason === 'last_town_standing') {
      if (!isArchived) badgeLabel = '🏆 SOLE SURVIVOR VICTORY • SIMULATION COMPLETE';
      heroTitle =
        survivorsCount > 0 && winnerSpec
          ? `${winnerSpec.name} (${winnerProvider?.label}) Stands Alone!`
          : 'All Five Realms Have Fallen into Ruin';
    } else if (data.endReason === 'hundred_years_reached') {
      if (!isArchived) badgeLabel = '⏳ 100 YEARS ELAPSED • CENTURY COMPLETE';
      heroTitle = winnerSpec
        ? `100-Year Era Complete — ${winnerSpec.name} (${winnerProvider?.label}) Leads the Realm`
        : '100 Years of the Five AI Realms';
    } else {
      heroTitle = winnerSpec
        ? `Era Recap — ${survivorsCount} of 5 AI Towns Standing (Led by ${winnerSpec.name})`
        : 'Era Recap of the Five AI Realms';
    }

    const totalCasualties = data.townStats.reduce((s, t) => s + t.citizensLost, 0);
    const totalTreaties =
      Math.floor(data.townStats.reduce((s, t) => s + t.treatiesSigned, 0) / 2) +
      Math.floor(data.townStats.reduce((s, t) => s + t.tradesCompleted, 0) / 2);
    const totalResourceVolume = Math.floor(data.townStats.reduce((s, t) => s + t.resourcesTraded, 0) / 2);
    const totalEncroachments = data.townStats.reduce((s, t) => s + t.encroachmentsMade, 0);
    const peakRealmPop = data.townStats.reduce((s, t) => s + t.peakPopulation, 0);

    const defaultEpilogue =
      data.endReason === 'last_town_standing' && winnerSpec
        ? `After ${data.currentYear} years (${data.currentWeek} seasonal weeks) and ${data.wars.length} major wars, ${winnerSpec.mayorName} of ${winnerSpec.name} (${winnerProvider?.label}) outlasted every rival civilization to unify the pentagon realm.`
        : `Across ${Math.min(100, data.currentYear)} years (${data.currentWeek} seasonal weeks), the five AI Mayors fought ${data.wars.length} wars, contested ${totalEncroachments} cross-border housing encroachments, and exchanged ${totalResourceVolume} strategic resources at the Central Council Rotunda.`;

    const epilogueText = data.aiHistorianEpilogue || defaultEpilogue;

    const tabs: { id: RecapTab; label: string }[] = [
      { id: 'overview', label: `✨ Overview & Major Points (${data.majorEvents.length})` },
      { id: 'wars', label: `⚔️ Wars & Why (${data.wars.length})` },
      {
        id: 'conquests',
        label: `🏴 Conquests & Disputes (${data.majorEvents.filter((e) => e.category === 'fall' || e.category === 'dispute' || e.category === 'crisis').length})`,
      },
      {
        id: 'treaties',
        label: `🏛️ Treaties & Booms (${data.majorEvents.filter((e) => e.category === 'treaty' || e.category === 'milestone').length})`,
      },
      { id: 'civilizations', label: `👑 5 AI Towns Scorecard` },
    ];

    const tabsHtml = tabs
      .map(
        (t) =>
          `<button class="recap-tab-btn ${this.activeTab === t.id ? 'active' : ''}" data-recap-tab="${t.id}">${t.label}</button>`,
      )
      .join('');

    const townChipsHtml = [
      `<button class="recap-filter-chip ${this.filterTownId === null ? 'active' : ''}" data-filter-town="all">All 5 Realms</button>`,
      ...TOWN_SPECS.map(
        (s) =>
          `<button class="recap-filter-chip ${this.filterTownId === s.id ? 'active' : ''}" data-filter-town="${s.id}" style="border-left: 3px solid ${s.hexColor};">
            ${s.name} (${s.providerId})
          </button>`,
      ),
    ].join('');

    // Profile Save Action Button in Hero Bar
    let profileActionHtml = '';
    if (isArchived) {
      profileActionHtml = `<button class="hud-btn ai-btn" id="recap-back-profile-btn">⬅️ Back to Profile History</button>`;
    } else if (this.account.authenticated) {
      profileActionHtml =
        this.savedRunId !== null
          ? `<button class="hud-btn ai-btn" id="recap-open-history-btn">✅ Saved to @${escapeHtml(this.account.username ?? '')} (View Profile)</button>`
          : `<button class="hud-btn ai-btn" id="recap-save-now-btn">💾 Save Run to Profile</button>`;
    } else {
      profileActionHtml = `<button class="hud-btn ai-btn" id="recap-signin-save-btn">🔐 Sign In to Save Run to Profile</button>`;
    }

    const bodySectionsHtml = this.buildActiveTabContent(data, isArchived);

    this.backdrop.innerHTML = `
      <div class="recap-shell">
        <div class="recap-hero-card" style="${winnerSpec ? `border-top: 4px solid ${winnerSpec.hexColor};` : ''}">
          <div class="recap-hero-top">
            <div>
              <div class="recap-era-badge">${escapeHtml(badgeLabel)}</div>
              <h1 class="recap-hero-title">${escapeHtml(heroTitle)}</h1>
              <p class="recap-epilogue">${escapeHtml(epilogueText)}</p>
            </div>
            <div class="recap-hero-actions">
              ${profileActionHtml}
              <button class="hud-btn" id="recap-peek-map-btn">${isArchived ? '✕ Close Archive' : '🗺️ Peek 3D Map'}</button>
              <button class="hud-btn" id="recap-copy-md-btn">📋 Copy Chronicle</button>
              ${isArchived ? '' : '<button class="hud-btn summit-btn" id="recap-restart-btn">🔄 New 100-Year Sim</button>'}
            </div>
          </div>

          <div class="recap-kpi-grid">
            <div class="recap-kpi-card">
              <span class="recap-kpi-label">Duration Simulated</span>
              <span class="recap-kpi-val">Year ${Math.min(100, data.currentYear)} / 100</span>
              <span class="recap-kpi-sub">${data.currentWeek} seasonal weeks • ${escapeHtml(data.currentSeason)}</span>
            </div>
            <div class="recap-kpi-card">
              <span class="recap-kpi-label">Wars & Casualties</span>
              <span class="recap-kpi-val">${data.wars.length} Wars</span>
              <span class="recap-kpi-sub">${totalCasualties} fallen citizens • ${totalEncroachments} border encroachments</span>
            </div>
            <div class="recap-kpi-card">
              <span class="recap-kpi-label">Summit Diplomacy</span>
              <span class="recap-kpi-val">${totalTreaties} Pacts & Trades</span>
              <span class="recap-kpi-sub">${totalResourceVolume} unique resources exchanged at Center</span>
            </div>
            <div class="recap-kpi-card">
              <span class="recap-kpi-label">Surviving Realms</span>
              <span class="recap-kpi-val">${survivorsCount} / 5 Towns</span>
              <span class="recap-kpi-sub">Combined peak population: ${peakRealmPop}</span>
            </div>
          </div>
        </div>

        <div class="recap-toolbar-card">
          <div class="recap-tab-row">
            <div class="recap-tabs">${tabsHtml}</div>
            <input
              type="search"
              class="recap-search-input"
              id="recap-search-box"
              placeholder="Search wars, causes, towns..."
              value="${escapeHtml(this.searchQuery)}"
            />
          </div>
          <div class="recap-town-filters">${townChipsHtml}</div>
        </div>

        ${bodySectionsHtml}
      </div>
    `;

    this.bindEvents(data, isArchived);
  }

  private buildActiveTabContent(data: ArchivedChronicleSnapshot, isArchived: boolean): string {
    if (this.activeTab === 'civilizations') {
      return `
        <div class="recap-section-heading">Five AI Civilizations — Final Fate & Lifetime Scorecard</div>
        <div class="recap-civ-grid">
          ${data.townStats
            .filter((st) => this.filterTownId === null || st.townId === this.filterTownId)
            .map((st) => this.renderCivilizationCard(st, data, isArchived))
            .join('')}
        </div>
      `;
    }

    if (this.activeTab === 'wars') {
      const filteredWars = this.getFilteredWars(data);
      return `
        <div class="recap-section-heading">Wars of the Realm — Causes (Why They Happened), Casualties & Outcomes</div>
        ${
          filteredWars.length === 0
            ? this.renderEmptyCard('No wars matched your filter — peaceful diplomacy prevailed across these realms!')
            : `<div class="recap-cards-grid">${filteredWars.map((w) => this.renderWarDossierCard(w, isArchived)).join('')}</div>`
        }
      `;
    }

    if (this.activeTab === 'conquests') {
      const cards = this.getFilteredEvents(data, ['fall', 'dispute', 'crisis']);
      return `
        <div class="recap-section-heading">Conquests, Fallen Towns, Border Encroachments & Crises</div>
        ${
          cards.length === 0
            ? this.renderEmptyCard('No town collapses or territorial border disputes matched this filter.')
            : `<div class="recap-cards-grid">${cards.map((c) => this.renderMajorEventCard(c, isArchived)).join('')}</div>`
        }
      `;
    }

    if (this.activeTab === 'treaties') {
      const cards = this.getFilteredEvents(data, ['treaty', 'milestone']);
      return `
        <div class="recap-section-heading">Central Rotunda Peace Treaties, Resource Pacts & Golden Ages</div>
        ${
          cards.length === 0
            ? this.renderEmptyCard('No summit treaties or population boom milestones matched this filter.')
            : `<div class="recap-cards-grid">${cards.map((c) => this.renderMajorEventCard(c, isArchived)).join('')}</div>`
        }
      `;
    }

    const civHtml = data.townStats
      .filter((st) => this.filterTownId === null || st.townId === this.filterTownId)
      .map((st) => this.renderCivilizationCard(st, data, isArchived))
      .join('');

    const topWars = this.getFilteredWars(data);
    const allEvents = this.getFilteredEvents(data);

    return `
      <div class="recap-section-heading">Fate of the 5 AI Provider Towns</div>
      <div class="recap-civ-grid">${civHtml}</div>

      ${
        topWars.length > 0
          ? `<div class="recap-section-heading">Major Wars & Why They Were Fought (${topWars.length})</div>
             <div class="recap-cards-grid">${topWars.map((w) => this.renderWarDossierCard(w, isArchived)).join('')}</div>`
          : ''
      }

      <div class="recap-section-heading">Chronological Major Turning Points (${allEvents.length})</div>
      ${
        allEvents.length === 0
          ? this.renderEmptyCard('No major historical turning points recorded yet for this filter.')
          : `<div class="recap-cards-grid">${allEvents.map((c) => this.renderMajorEventCard(c, isArchived)).join('')}</div>`
      }
    `;
  }

  private getFilteredWars(data: ArchivedChronicleSnapshot): WarDossier[] {
    const q = this.searchQuery.trim().toLowerCase();
    return data.wars.filter((w) => {
      if (
        this.filterTownId !== null &&
        w.attackerTownId !== this.filterTownId &&
        w.defenderTownId !== this.filterTownId
      ) {
        return false;
      }
      if (!q) return true;
      const hay = `${w.warName} ${w.causeTag} ${w.whyStarted} ${w.outcomeSummary}`.toLowerCase();
      return hay.includes(q);
    });
  }

  private getFilteredEvents(
    data: ArchivedChronicleSnapshot,
    categories?: MajorEventCard['category'][],
  ): MajorEventCard[] {
    const q = this.searchQuery.trim().toLowerCase();
    return data.majorEvents.filter((ev) => {
      if (categories && !categories.includes(ev.category)) return false;
      if (this.filterTownId !== null && !ev.involvedTownIds.includes(this.filterTownId)) {
        return false;
      }
      if (!q) return true;
      const hay = `${ev.title} ${ev.badgeText} ${ev.why} ${ev.whatHappened} ${ev.impact}`.toLowerCase();
      return hay.includes(q);
    });
  }

  private renderCivilizationCard(
    st: TownLifetimeStats,
    data: ArchivedChronicleSnapshot,
    isArchived: boolean,
  ): string {
    const spec = TOWN_SPECS[st.townId];
    const town = this.towns[st.townId];
    const cfg = this.providerConfigs[spec.providerId];
    const isWinner = data.winnerTownId === st.townId;
    const livePop = isArchived ? st.peakPopulation : getTownPopulation(town);

    const fateBadge = isWinner
      ? '🏆 VICTOR'
      : st.survived
        ? '🌟 SURVIVED'
        : `💀 FELL YR ${st.eliminatedYear}`;

    const conquerorName =
      st.eliminatedByTownId !== null ? TOWN_SPECS[st.eliminatedByTownId].name : null;

    const fateDetail = st.survived
      ? isArchived
        ? `Endured through the era (Peak Pop ${st.peakPopulation}, ${st.housesBuilt} houses built).`
        : `Standing strong with ${livePop} citizens, ${town.facilities.houses.length} houses & ${Math.floor(town.resources.cookedMeals)} meals.`
      : conquerorName
        ? `Conquered by ${conquerorName} in Year ${st.eliminatedYear}.`
        : `Collapsed in Year ${st.eliminatedYear}.`;

    return `
      <div class="recap-story-card" style="--card-accent: ${spec.hexColor};">
        <div class="story-card-meta">
          <span class="story-badge" style="color:${spec.hexColor};">${escapeHtml(cfg.label)}</span>
          <span class="story-date">${fateBadge}</span>
        </div>
        <h3 class="story-title" style="color:${spec.hexColor};">${escapeHtml(spec.name)}</h3>
        <p class="story-body-text">
          <strong>${escapeHtml(spec.mayorName)}</strong> • Export: ${escapeHtml(spec.uniqueResourceLabel)}<br/>
          ${escapeHtml(fateDetail)}
        </p>
        ${
          !st.survived && st.eliminationWhy
            ? `<div class="story-why-box">
                 <span class="story-why-label">Why It Fell</span>
                 ${escapeHtml(st.eliminationWhy)}
               </div>`
            : ''
        }
        <div class="story-metrics-row">
          <span class="story-metric-pill">Peak Pop: <strong>${st.peakPopulation}</strong></span>
          <span class="story-metric-pill">Houses: <strong>${st.housesBuilt}</strong></span>
          <span class="story-metric-pill">Border Pushes: <strong>${st.encroachmentsMade}</strong></span>
          <span class="story-metric-pill">Wars: <strong>${st.warsDeclared + st.warsDefended}</strong></span>
          <span class="story-metric-pill">Trades: <strong>${st.tradesCompleted}</strong></span>
          <span class="story-metric-pill">Slain / Lost: <strong>${st.enemiesSlain} / ${st.citizensLost}</strong></span>
        </div>
        ${
          isArchived
            ? ''
            : `<div class="story-card-footer">
                 <button class="hud-btn" data-jump-x="${spec.center.x}" data-jump-z="${spec.center.z}">📍 View Town</button>
               </div>`
        }
      </div>
    `;
  }

  private renderWarDossierCard(w: WarDossier, isArchived: boolean): string {
    const att = TOWN_SPECS[w.attackerTownId];
    const def = TOWN_SPECS[w.defenderTownId];
    const durationLabel =
      w.endYear !== null
        ? `Yr ${w.startYear} (${w.startSeason}) → Yr ${w.endYear}`
        : `Started Yr ${w.startYear} (${w.startSeason})`;

    const statusBadgeMap: Record<WarDossier['status'], string> = {
      active: '🔥 ACTIVE',
      conquest: '🏴 DECISIVE CONQUEST',
      peace_treaty: '🕊️ PEACE TREATY',
      border_cleared: '🔥 BORDER RAZED',
      recalled: '🏳️ ARMY RECALLED',
      era_ended: '⏳ FROZEN AT ERA END',
    };

    return `
      <div class="recap-story-card" style="--card-accent: #ef4444;">
        <div class="story-card-meta">
          <span class="story-badge" style="background:rgba(239,68,68,0.2); color:#fca5a5;">
            ⚔️ ${escapeHtml(w.causeTag)}
          </span>
          <span class="story-date">${escapeHtml(durationLabel)}</span>
        </div>

        <h3 class="story-title">${escapeHtml(w.warName)}</h3>

        <div class="story-town-tags">
          <span class="story-town-pill" style="color:${att.hexColor}; border-color:${att.hexColor};">
            ⚔️ ${escapeHtml(att.name)} (${att.providerId})
          </span>
          <span class="story-town-pill" style="color:${def.hexColor}; border-color:${def.hexColor};">
            🛡️ ${escapeHtml(def.name)} (${def.providerId})
          </span>
          <span class="story-town-pill">${statusBadgeMap[w.status]}</span>
        </div>

        <div class="story-why-box">
          <span class="story-why-label">Why This War Happened (Casus Belli)</span>
          ${escapeHtml(w.whyStarted)}
        </div>

        <div class="story-impact-box">
          <span class="story-why-label" style="color:#38bdf8;">War Outcome & Aftermath</span>
          ${escapeHtml(w.outcomeSummary)}
        </div>

        <div class="story-metrics-row">
          <span class="story-metric-pill">${escapeHtml(att.name)} Losses: <strong>${w.attackerCasualties}</strong></span>
          <span class="story-metric-pill">${escapeHtml(def.name)} Losses: <strong>${w.defenderCasualties}</strong></span>
          <span class="story-metric-pill">Houses Razed: <strong>${w.housesDestroyed}</strong></span>
          <span class="story-metric-pill">Plundered: <strong>${Math.round(w.resourcesLooted)}</strong></span>
        </div>

        ${
          isArchived
            ? ''
            : `<div class="story-card-footer">
                 <button class="hud-btn" data-jump-x="${w.battlefieldPos.x}" data-jump-z="${w.battlefieldPos.z}">
                   📍 Inspect Battlefield
                 </button>
               </div>`
        }
      </div>
    `;
  }

  private renderMajorEventCard(c: MajorEventCard, isArchived: boolean): string {
    const townPills = c.involvedTownIds
      .map((tid) => {
        const s = TOWN_SPECS[tid];
        return `<span class="story-town-pill" style="color:${s.hexColor}; border-color:${s.hexColor};">${escapeHtml(s.name)} (${s.providerId})</span>`;
      })
      .join('');

    const metricPills = c.metrics
      .map(
        (m) =>
          `<span class="story-metric-pill">${escapeHtml(m.label)}: <strong>${escapeHtml(m.value)}</strong></span>`,
      )
      .join('');

    return `
      <div class="recap-story-card" style="--card-accent: ${c.accentHex};">
        <div class="story-card-meta">
          <span class="story-badge">${c.icon} ${escapeHtml(c.badgeText)}</span>
          <span class="story-date">Year ${c.year} • ${escapeHtml(c.season)} (Wk ${c.week})</span>
        </div>

        <h3 class="story-title">${escapeHtml(c.title)}</h3>
        <div class="story-town-tags">${townPills}</div>

        <div class="story-why-box">
          <span class="story-why-label">Why It Happened</span>
          ${escapeHtml(c.why)}
        </div>

        <p class="story-body-text">${escapeHtml(c.whatHappened)}</p>

        <div class="story-impact-box">
          <span class="story-why-label" style="color:#38bdf8;">Impact on the Realm</span>
          ${escapeHtml(c.impact)}
        </div>

        ${metricPills ? `<div class="story-metrics-row">${metricPills}</div>` : ''}

        ${
          !isArchived && c.mapPos
            ? `<div class="story-card-footer">
                 <button class="hud-btn" data-jump-x="${c.mapPos.x}" data-jump-z="${c.mapPos.z}">📍 Locate on 3D Map</button>
               </div>`
            : ''
        }
      </div>
    `;
  }

  private renderEmptyCard(msg: string): string {
    return `
      <div class="recap-story-card" style="--card-accent: #64748b;">
        <p class="story-body-text" style="text-align:center; padding: 18px 0;">${escapeHtml(msg)}</p>
      </div>
    `;
  }

  private exportMarkdownChronicle(data: ArchivedChronicleSnapshot): string {
    const lines: string[] = [
      `# AI Towns — Era Chronicle (Ended Year ${Math.min(100, data.currentYear)}, Week ${data.currentWeek})`,
      ``,
      `## Civilizations`,
    ];
    for (const st of data.townStats) {
      const s = TOWN_SPECS[st.townId];
      lines.push(
        `- **${s.name}** (${s.providerId}): ${st.survived ? 'Survived' : `Fell in Year ${st.eliminatedYear} (${st.eliminationWhy})`} | Peak Pop ${st.peakPopulation} | Wars ${st.warsDeclared + st.warsDefended} | Trades ${st.tradesCompleted}`,
      );
    }
    lines.push(``, `## Wars & Causes (${data.wars.length})`);
    for (const w of data.wars) {
      lines.push(
        `- **${w.warName}** (Yr ${w.startYear}–${w.endYear ?? 'End'}, *${w.causeTag}*): Why: ${w.whyStarted} | Outcome: ${w.outcomeSummary} | Casualties: ${w.attackerCasualties + w.defenderCasualties}`,
      );
    }
    lines.push(``, `## Major Historical Events (${data.majorEvents.length})`);
    for (const e of data.majorEvents) {
      lines.push(`- **[Yr ${e.year} ${e.season}] ${e.title}**: Why: ${e.why} -> ${e.impact}`);
    }
    return lines.join('\n');
  }

  private bindEvents(data: ArchivedChronicleSnapshot, isArchived: boolean) {
    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-recap-tab]').forEach((btn) => {
      btn.onclick = () => {
        this.activeTab = btn.dataset.recapTab as RecapTab;
        this.render();
      };
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-filter-town]').forEach((btn) => {
      btn.onclick = () => {
        const val = btn.dataset.filterTown!;
        this.filterTownId = val === 'all' ? null : Number(val);
        this.render();
      };
    });

    const searchInp = this.backdrop.querySelector<HTMLInputElement>('#recap-search-box');
    if (searchInp) {
      searchInp.oninput = () => {
        const pos = searchInp.selectionStart ?? searchInp.value.length;
        this.searchQuery = searchInp.value;
        this.render();
        const nextInp = this.backdrop.querySelector<HTMLInputElement>('#recap-search-box');
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(pos, pos);
        }
      };
    }

    this.backdrop.querySelector('#recap-peek-map-btn')?.addEventListener('click', () => {
      if (isArchived) {
        this.close();
      } else {
        this.minimizeToPeekMap(new THREE.Vector3(0, 0, 0), 74);
      }
    });

    this.backdrop.querySelector('#recap-back-profile-btn')?.addEventListener('click', () => {
      this.close();
      this.cb.onOpenAuthProfile('history');
    });

    this.backdrop.querySelector('#recap-open-history-btn')?.addEventListener('click', () => {
      this.close();
      this.cb.onOpenAuthProfile('history');
    });

    this.backdrop.querySelector('#recap-signin-save-btn')?.addEventListener('click', () => {
      this.close();
      this.cb.onOpenAuthProfile('account');
    });

    this.backdrop.querySelector('#recap-save-now-btn')?.addEventListener('click', async () => {
      await this.cb.onSaveRunToProfile();
      this.render();
    });

    this.backdrop.querySelector('#recap-restart-btn')?.addEventListener('click', () => {
      this.cb.onRestartSimulation();
    });

    const copyBtn = this.backdrop.querySelector<HTMLButtonElement>('#recap-copy-md-btn');
    copyBtn?.addEventListener('click', () => {
      const md = this.exportMarkdownChronicle(data);
      navigator.clipboard?.writeText(md).then(() => {
        copyBtn.textContent = '✅ Copied Chronicle!';
        setTimeout(() => {
          copyBtn.textContent = '📋 Copy Chronicle';
        }, 2000);
      });
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-jump-x]').forEach((btn) => {
      btn.onclick = () => {
        const x = Number(btn.dataset.jumpX);
        const z = Number(btn.dataset.jumpZ);
        this.minimizeToPeekMap(new THREE.Vector3(x, 0, z), 26);
      };
    });
  }
}
