import * as THREE from 'three';
import { TOWN_SPECS } from './town';

export const MAX_SIM_YEARS = 100;
export const WEEKS_PER_YEAR = 4; // 4 seasonal weeks per year (Spring, Summer, Autumn, Winter)
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;

export interface SimCalendar {
  year: number;
  week: number;
  weekOfYear: number;
  season: (typeof SEASONS)[number];
  dayOfWeek: number;
}

export function computeCalendar(totalDaysElapsed: number): SimCalendar {
  const dayOfWeek = (totalDaysElapsed % 7) + 1;
  const week = Math.floor(totalDaysElapsed / 7) + 1;
  const year = Math.floor((week - 1) / WEEKS_PER_YEAR) + 1;
  const seasonIdx = (week - 1) % WEEKS_PER_YEAR;
  return {
    year,
    week,
    weekOfYear: seasonIdx + 1,
    season: SEASONS[seasonIdx],
    dayOfWeek,
  };
}

export type EventCardCategory = 'war' | 'fall' | 'dispute' | 'treaty' | 'milestone' | 'crisis';

export interface MajorEventCard {
  id: string;
  year: number;
  week: number;
  season: string;
  category: EventCardCategory;
  icon: string;
  accentHex: string;
  badgeText: string;
  title: string;
  involvedTownIds: number[];
  why: string;
  whatHappened: string;
  impact: string;
  metrics: { label: string; value: string }[];
  mapPos?: { x: number; z: number };
}

export type WarCauseTag =
  | 'Border Encroachment'
  | 'Summit Breakdown'
  | 'Resource Scarcity'
  | 'Militarist Expansion'
  | 'Territorial Retaliation';

export interface WarDossier {
  id: string;
  warName: string;
  attackerTownId: number;
  defenderTownId: number;
  startYear: number;
  startWeek: number;
  startSeason: string;
  endYear: number | null;
  endWeek: number | null;
  causeTag: WarCauseTag;
  whyStarted: string;
  attackerCasualties: number;
  defenderCasualties: number;
  housesDestroyed: number;
  resourcesLooted: number;
  status: 'active' | 'peace_treaty' | 'conquest' | 'border_cleared' | 'recalled' | 'era_ended';
  outcomeSummary: string;
  battlefieldPos: { x: number; z: number };
}

export interface TownLifetimeStats {
  townId: number;
  peakPopulation: number;
  housesBuilt: number;
  encroachmentsMade: number;
  warsDeclared: number;
  warsDefended: number;
  treatiesSigned: number;
  tradesCompleted: number;
  resourcesTraded: number;
  soldiersTrained: number;
  enemiesSlain: number;
  citizensLost: number;
  survived: boolean;
  eliminatedYear: number | null;
  eliminatedByTownId: number | null;
  eliminationWhy: string | null;
}

export type SimEndReason = 'last_town_standing' | 'hundred_years_reached' | 'manual_conclude';

export class SimulationHistoryLedger {
  readonly majorEvents: MajorEventCard[] = [];
  readonly wars: WarDossier[] = [];
  readonly townStats: TownLifetimeStats[];

  currentYear = 1;
  currentWeek = 1;
  currentSeason = 'Spring';

  simEnded = false;
  endReason: SimEndReason | null = null;
  winnerTownId: number | null = null;
  aiHistorianEpilogue: string | null = null;

  private eventSeq = 1;
  private warSeq = 1;

  constructor() {
    this.townStats = TOWN_SPECS.map((s) => ({
      townId: s.id,
      peakPopulation: 5,
      housesBuilt: 3,
      encroachmentsMade: 0,
      warsDeclared: 0,
      warsDefended: 0,
      treatiesSigned: 0,
      tradesCompleted: 0,
      resourcesTraded: 0,
      soldiersTrained: 0,
      enemiesSlain: 0,
      citizensLost: 0,
      survived: true,
      eliminatedYear: null,
      eliminatedByTownId: null,
      eliminationWhy: null,
    }));
  }

  syncClock(cal: SimCalendar) {
    this.currentYear = cal.year;
    this.currentWeek = cal.week;
    this.currentSeason = cal.season;
  }

  recordEvent(card: Omit<MajorEventCard, 'id' | 'year' | 'week' | 'season'>) {
    this.majorEvents.unshift({
      ...card,
      id: `evt_${this.eventSeq++}`,
      year: this.currentYear,
      week: this.currentWeek,
      season: this.currentSeason,
    });
  }

  findActiveWar(townA: number, townB: number): WarDossier | undefined {
    return this.wars.find(
      (w) =>
        w.status === 'active' &&
        ((w.attackerTownId === townA && w.defenderTownId === townB) ||
          (w.attackerTownId === townB && w.defenderTownId === townA)),
    );
  }

  startWar(
    attackerId: number,
    defenderId: number,
    causeTag: WarCauseTag,
    whyStarted: string,
    battlePos: THREE.Vector3,
  ): WarDossier {
    const existing = this.findActiveWar(attackerId, defenderId);
    if (existing) return existing;

    const att = TOWN_SPECS[attackerId];
    const def = TOWN_SPECS[defenderId];
    const warNum =
      this.wars.filter(
        (w) =>
          (w.attackerTownId === attackerId && w.defenderTownId === defenderId) ||
          (w.attackerTownId === defenderId && w.defenderTownId === attackerId),
      ).length + 1;

    const ordinal = warNum === 1 ? 'First' : warNum === 2 ? 'Second' : `${warNum}th`;
    const warName = `The ${ordinal} ${att.name}–${def.name} War`;

    const war: WarDossier = {
      id: `war_${this.warSeq++}`,
      warName,
      attackerTownId: attackerId,
      defenderTownId: defenderId,
      startYear: this.currentYear,
      startWeek: this.currentWeek,
      startSeason: this.currentSeason,
      endYear: null,
      endWeek: null,
      causeTag,
      whyStarted,
      attackerCasualties: 0,
      defenderCasualties: 0,
      housesDestroyed: 0,
      resourcesLooted: 0,
      status: 'active',
      outcomeSummary: 'Campaign currently raging across the frontier.',
      battlefieldPos: { x: battlePos.x, z: battlePos.z },
    };

    this.wars.unshift(war);
    this.townStats[attackerId].warsDeclared++;
    this.townStats[defenderId].warsDefended++;

    this.recordEvent({
      category: 'war',
      icon: '⚔️',
      accentHex: '#ef4444',
      badgeText: `WAR • ${causeTag.toUpperCase()}`,
      title: warName,
      involvedTownIds: [attackerId, defenderId],
      why: whyStarted,
      whatHappened: `${att.mayorName} (${att.providerId}) mobilized an expeditionary force to march against ${def.name} (${def.providerId}).`,
      impact: `Trade roads severed between ${att.name} and ${def.name}; armed regiments deployed.`,
      metrics: [
        { label: 'Aggressor', value: `${att.name} (${att.providerId})` },
        { label: 'Defender', value: `${def.name} (${def.providerId})` },
        { label: 'Casus Belli', value: causeTag },
      ],
      mapPos: { x: battlePos.x, z: battlePos.z },
    });

    return war;
  }

  recordCombatCasualty(victimTownId: number, killerTownId: number | null) {
    this.townStats[victimTownId].citizensLost++;
    if (killerTownId !== null) {
      this.townStats[killerTownId].enemiesSlain++;
      const war = this.findActiveWar(victimTownId, killerTownId);
      if (war) {
        if (victimTownId === war.attackerTownId) war.attackerCasualties++;
        else war.defenderCasualties++;
      }
    }
  }

  recordHouseDestroyed(ownerTownId: number, destroyerTownId: number) {
    const war = this.findActiveWar(ownerTownId, destroyerTownId);
    if (war) war.housesDestroyed++;
  }

  recordLoot(looterTownId: number, victimTownId: number, amount: number) {
    const war = this.findActiveWar(looterTownId, victimTownId);
    if (war) war.resourcesLooted += amount;
  }

  concludeWar(
    townA: number,
    townB: number,
    status: WarDossier['status'],
    outcomeSummary: string,
  ) {
    const war = this.findActiveWar(townA, townB);
    if (!war) return;
    war.status = status;
    war.endYear = this.currentYear;
    war.endWeek = this.currentWeek;
    war.outcomeSummary = outcomeSummary;
  }

  closeAllOngoingWarsAtSimEnd() {
    for (const war of this.wars) {
      if (war.status === 'active') {
        war.status = 'era_ended';
        war.endYear = this.currentYear;
        war.endWeek = this.currentWeek;
        war.outcomeSummary = 'Hostilities frozen when the 100-year chronicle concluded.';
      }
    }
  }
}
