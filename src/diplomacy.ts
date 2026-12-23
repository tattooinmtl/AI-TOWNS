import * as THREE from 'three';
import {
  findNearestSurvivingRival,
  getTownBedCapacity,
  getTownPopulation,
  refreshMayorTodoList,
  tryBuildHouseForTown,
  tryRecruitCitizenForTown,
  tryTrainSoldierForTown,
  type TownSimState,
} from './agents';
import type { SimulationHistoryLedger, WarCauseTag } from './history';
import type { BuiltWorld } from './town';
import {
  RESOURCE_META,
  type ProviderId,
  type ProviderOptionConfig,
  type TerritoryDispute,
  type Treaty,
  type UniqueResourceType,
} from './types';

interface MayorDecisionPayload {
  action:
    | 'recruit_citizen'
    | 'build_house'
    | 'encroach_house'
    | 'train_soldier'
    | 'attack_town'
    | 'recall_army'
    | 'focus_food'
    | 'focus_export'
    | 'focus_clean';
  targetTownId?: number;
  speech: string;
}

let treatySeq = 1;

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function queryMayorLlm(
  cfg: ProviderOptionConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 160,
): Promise<{ text: string; providerLabel: string } | null> {
  if (!cfg.useLiveLlm) return null;
  const canTryServer = cfg.configuredOnServer || cfg.allowFallbackProvider || cfg.sessionApiKey.trim().length > 0;
  if (!canTryServer) return null;

  try {
    const res = await fetch('/api/llm', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: cfg.id.toUpperCase(),
        model: cfg.selectedModel,
        strictProvider: !cfg.allowFallbackProvider,
        apiKey: cfg.sessionApiKey.trim() || undefined,
        baseUrl: cfg.customBaseUrl.trim() || undefined,
        temperature: cfg.temperature,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { text?: string; provider?: string; model?: string };
    if (!data.text) return null;
    return {
      text: data.text,
      providerLabel: `${data.provider ?? cfg.id}:${data.model ?? cfg.selectedModel}`,
    };
  } catch {
    return null;
  }
}

/**
 * Deduces the exact historical root cause ("why") when Town A launches a war against Town B!
 */
export function diagnoseWarCause(
  attacker: TownSimState,
  defender: TownSimState,
  disputes: TerritoryDispute[],
  relations: number[][],
  doctrine: ProviderOptionConfig['doctrine'],
  fromSummitBreakdown = false,
): { causeTag: WarCauseTag; whyStarted: string } {
  const attSpec = attacker.facilities.spec;
  const defSpec = defender.facilities.spec;

  if (fromSummitBreakdown) {
    return {
      causeTag: 'Summit Breakdown',
      whyStarted: `Peace talks at the Central Council collapsed after ${defSpec.name} (${defSpec.providerId}) refused to pay resource tribute for encroaching inside ${attSpec.name}'s sovereign territory.`,
    };
  }

  const defEncroachedOnAtt = disputes.find(
    (d) => !d.resolved && d.aggressorTownId === defender.id && d.victimTownId === attacker.id,
  );
  if (defEncroachedOnAtt) {
    return {
      causeTag: 'Territorial Retaliation',
      whyStarted: `${defSpec.name} (${defSpec.providerId}) built housing across ${attSpec.name}'s border ring and ignored diplomatic warnings, prompting ${attSpec.mayorName} to retaliate by force.`,
    };
  }

  const attEncroachedOnDef = disputes.find(
    (d) => !d.resolved && d.aggressorTownId === attacker.id && d.victimTownId === defender.id,
  );
  if (attEncroachedOnDef) {
    return {
      causeTag: 'Border Encroachment',
      whyStarted: `After expanding houses into ${defSpec.name}'s borderland, ${attSpec.mayorName} (${attSpec.providerId}) launched an offensive to annex the contested frontier.`,
    };
  }

  const defExport = defSpec.uniqueResource;
  if (attacker.resources.unique[defExport] < 2) {
    return {
      causeTag: 'Resource Scarcity',
      whyStarted: `${attSpec.name} suffered a severe shortage of ${RESOURCE_META[defExport].label} (${Math.floor(attacker.resources.unique[defExport])} left) and marched on ${defSpec.name} to seize its stockpiles.`,
    };
  }

  return {
    causeTag: 'Militarist Expansion',
    whyStarted: `Driven by ${doctrine} ambitions and strained relations (${relations[attacker.id][defender.id]}), ${attSpec.mayorName} (${attSpec.providerId}) sought hegemony over ${defSpec.name}.`,
  };
}

function chooseHeuristicGovernanceDecision(
  town: TownSimState,
  allTowns: TownSimState[],
  cfg: ProviderOptionConfig,
  disputes: TerritoryDispute[],
  relations: number[][],
): MayorDecisionPayload {
  const pop = getTownPopulation(town);
  const beds = getTownBedCapacity(town);
  const meals = town.resources.cookedMeals;
  const raw = town.resources.rawFood;
  const soldiers = town.citizens.filter((c) => c.role === 'soldier').length;
  const ownRes = town.resources.unique[town.facilities.spec.uniqueResource];
  const rival = findNearestSurvivingRival(town.id, allTowns);

  if (meals + raw * 0.6 < pop * 1.15) {
    return {
      action: 'focus_food',
      speech: 'All hands to the farms and hearth — nobody starves on my watch!',
    };
  }

  const encroachmentOnUs = disputes.find(
    (d) => d.victimTownId === town.id && !d.resolved && !allTowns[d.aggressorTownId]?.eliminated,
  );
  if (encroachmentOnUs) {
    const aggId = encroachmentOnUs.aggressorTownId;
    const aggName = allTowns[aggId].facilities.spec.name;
    if (soldiers < 2) {
      return {
        action: 'train_soldier',
        speech: `${aggName} crossed our border! Arm the militia at the Barracks!`,
      };
    }
    if (town.warTargetTownId === null && (cfg.doctrine === 'militarist' || relations[town.id][aggId] <= -35)) {
      return {
        action: 'attack_town',
        targetTownId: aggId,
        speech: `March on ${aggName}! Reclaim our disputed borderland!`,
      };
    }
  }

  // Militarist or bitter-rival conquest push when strong
  if (
    town.warTargetTownId === null &&
    soldiers >= 3 &&
    rival &&
    (cfg.doctrine === 'militarist' || relations[town.id][rival.id] <= -48)
  ) {
    return {
      action: 'attack_town',
      targetTownId: rival.id,
      speech: `Our regiments are ready — march on ${rival.facilities.spec.name}!`,
    };
  }

  if (town.facilities.wastePiles.length >= 3) {
    return {
      action: 'focus_clean',
      speech: 'Grab the brooms and scrub the plaza clean!',
    };
  }

  if (pop < beds && meals + raw * 0.6 >= (pop + 1) * 1.45 && town.citizens.length < 13) {
    return {
      action: 'recruit_citizen',
      speech: 'Our granary is full and beds are warm — welcome a new townsfolk!',
    };
  }

  const canAffordHouse =
    (town.resources.unique.timber >= 3 && town.resources.unique.stone >= 2) || ownRes >= 6;
  if (pop >= beds && canAffordHouse && town.facilities.houses.length < 9 && rival) {
    const pushNeighbor = cfg.doctrine === 'expansionist' || town.expansionIndex >= 2;
    return {
      action: pushNeighbor ? 'encroach_house' : 'build_house',
      targetTownId: rival.id,
      speech: pushNeighbor
        ? `Expand our housing toward ${rival.facilities.spec.name}'s border!`
        : 'Raise a new timber-and-stone house for our growing town!',
    };
  }

  if (
    soldiers < (cfg.doctrine === 'militarist' ? 4 : 2) &&
    town.citizens.filter((c) => c.role === 'worker').length > 3 &&
    (town.resources.unique.iron >= 2 || ownRes >= 5)
  ) {
    return {
      action: 'train_soldier',
      speech: 'Train another guard at the Barracks to keep our borders secure.',
    };
  }

  if (town.warTargetTownId !== null && soldiers === 0) {
    return {
      action: 'recall_army',
      speech: 'Regroup inside our borders and rebuild strength.',
    };
  }

  return {
    action: 'focus_export',
    speech: `Produce more ${town.facilities.spec.uniqueResourceLabel} for the Weekly Council trades!`,
  };
}

export class DiplomacyAndMayorEngine {
  readonly relations: number[][];
  readonly disputes: TerritoryDispute[] = [];
  readonly treaties: Treaty[] = [];
  readonly summitTranscript: string[] = [];

  isSummitActive = false;
  private summitStage = 0;
  private summitTimer = 0;
  private mayorEvalTimers = [1.5, 3.2, 5.0, 6.8, 8.4];
  private mayorBusy = [false, false, false, false, false];

  constructor() {
    this.relations = Array.from({ length: 5 }, (_, i) =>
      Array.from({ length: 5 }, (__, j) => (i === j ? 100 : 18)),
    );
  }

  declareWarWithHistory(
    attacker: TownSimState,
    defender: TownSimState,
    doctrine: ProviderOptionConfig['doctrine'],
    history: SimulationHistoryLedger,
    onLog: (msg: string) => void,
    fromSummitBreakdown = false,
  ) {
    if (attacker.eliminated || defender.eliminated || attacker.id === defender.id) return;
    attacker.warTargetTownId = defender.id;
    this.relations[attacker.id][defender.id] = Math.max(-100, this.relations[attacker.id][defender.id] - 32);
    this.relations[defender.id][attacker.id] = Math.max(-100, this.relations[defender.id][attacker.id] - 36);

    const { causeTag, whyStarted } = diagnoseWarCause(
      attacker,
      defender,
      this.disputes,
      this.relations,
      doctrine,
      fromSummitBreakdown,
    );
    const battlePos = attacker.facilities.spec.center.clone().lerp(defender.facilities.spec.center, 0.55);
    history.startWar(attacker.id, defender.id, causeTag, whyStarted, battlePos);
    onLog(
      `⚔️ WAR (${causeTag}): ${attacker.facilities.spec.name} marched against ${defender.facilities.spec.name}!`,
    );
  }

  startWeeklySummit(week: number, year: number, season: string, allTowns: TownSimState[], onLog: (msg: string) => void) {
    if (this.isSummitActive) return;
    const living = allTowns.filter((t) => !t.eliminated);
    if (living.length <= 1) return;

    this.isSummitActive = true;
    this.summitStage = 0;
    this.summitTimer = 4.0;
    const banner = `🔔 YEAR ${year} (${season}, Wk ${week}) CENTRAL SUMMIT — ${living.length} surviving AI Mayors gathering at the Rotunda!`;
    this.summitTranscript.unshift(banner);
    if (this.summitTranscript.length > 40) this.summitTranscript.length = 40;
    onLog(banner);

    for (const t of living) {
      t.mayor.say('Heading to the Central Council Summit!', 5);
    }
  }

  update(
    dt: number,
    week: number,
    scene: THREE.Scene,
    world: BuiltWorld,
    allTowns: TownSimState[],
    providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    history: SimulationHistoryLedger,
    onLog: (msg: string) => void,
  ) {
    for (const town of allTowns) {
      if (!town.eliminated) {
        refreshMayorTodoList(town, allTowns, this.disputes, this.isSummitActive);
      }
    }

    if (this.isSummitActive) {
      this.summitTimer -= dt;
      if (this.summitTimer <= 0) {
        while (this.summitStage < allTowns.length && allTowns[this.summitStage].eliminated) {
          this.summitStage++;
        }
        if (this.summitStage < allTowns.length) {
          const speakerTown = allTowns[this.summitStage];
          this.summitStage++;
          this.summitTimer = 2.4;
          void this.runSummitFloorTurn(week, speakerTown, allTowns, world, providerConfigs, history, onLog);
        } else {
          this.isSummitActive = false;
          const closeMsg = `📜 Year ${history.currentYear} (${history.currentSeason}) Summit adjourned.`;
          this.summitTranscript.unshift(closeMsg);
          onLog(closeMsg);
        }
      }
      return;
    }

    for (let i = 0; i < allTowns.length; i++) {
      if (allTowns[i].eliminated) continue;
      this.mayorEvalTimers[i] -= dt;
      if (this.mayorEvalTimers[i] <= 0 && !this.mayorBusy[i]) {
        this.mayorEvalTimers[i] = 8.2 + (i % 3) * 1.1;
        void this.evaluateMayorGovernance(i, scene, world, allTowns, providerConfigs, history, onLog);
      }
    }
  }

  private async evaluateMayorGovernance(
    townIdx: number,
    scene: THREE.Scene,
    world: BuiltWorld,
    allTowns: TownSimState[],
    providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    history: SimulationHistoryLedger,
    onLog: (msg: string) => void,
  ) {
    const town = allTowns[townIdx];
    if (town.eliminated) return;
    const spec = town.facilities.spec;
    const cfg = providerConfigs[spec.providerId];
    this.mayorBusy[townIdx] = true;

    try {
      let decision: MayorDecisionPayload | null = null;
      let providerBadge = `doctrine:${cfg.doctrine}`;

      const pop = getTownPopulation(town);
      const beds = getTownBedCapacity(town);
      const soldiers = town.citizens.filter((c) => c.role === 'soldier').length;
      const unresolvedDisputes = this.disputes.filter(
        (d) => !d.resolved && (d.victimTownId === town.id || d.aggressorTownId === town.id),
      );
      const survivingRivals = allTowns.filter((t) => !t.eliminated && t.id !== town.id).map((t) => t.id);

      const sysPrompt =
        `You are ${spec.mayorName}, AI Mayor of ${spec.name} (powered by ${cfg.label}, doctrine: ${cfg.doctrine}). ` +
        `Surviving rival townIds: [${survivingRivals.join(',')}]. ` +
        `Reply ONLY with JSON: {"action":"recruit_citizen"|"build_house"|"encroach_house"|"train_soldier"|"attack_town"|"recall_army"|"focus_food"|"focus_export"|"focus_clean","targetTownId":number,"speech":"max 12 words"}`;

      const usrPrompt = JSON.stringify({
        year: history.currentYear,
        townId: town.id,
        uniqueExport: spec.uniqueResource,
        pop,
        beds,
        soldiers,
        meals: Math.round(town.resources.cookedMeals),
        rawFood: Math.round(town.resources.rawFood),
        resources: town.resources.unique,
        wastePiles: town.facilities.wastePiles.length,
        warTarget: town.warTargetTownId,
        disputes: unresolvedDisputes.map((d) => ({ aggressor: d.aggressorTownId, victim: d.victimTownId })),
      });

      const llmRes = await queryMayorLlm(cfg, sysPrompt, usrPrompt, 140);
      if (llmRes && !town.eliminated && !history.simEnded) {
        const parsed = extractJsonObject(llmRes.text);
        if (parsed && typeof parsed.action === 'string') {
          decision = {
            action: parsed.action as MayorDecisionPayload['action'],
            targetTownId: typeof parsed.targetTownId === 'number' ? parsed.targetTownId : undefined,
            speech: typeof parsed.speech === 'string' ? parsed.speech : 'For the prosperity of our town!',
          };
          providerBadge = llmRes.providerLabel;
        }
      }

      if (!decision) {
        decision = chooseHeuristicGovernanceDecision(town, allTowns, cfg, this.disputes, this.relations);
      }

      if (town.eliminated || history.simEnded) return;

      town.lastAiProviderUsed = providerBadge;
      town.lastAiReason = `[${decision.action}] ${decision.speech}`;
      town.mayor.say(decision.speech, 6.5);

      this.applyGovernanceDecision(decision, town, allTowns, cfg, scene, world, history, onLog);
    } finally {
      this.mayorBusy[townIdx] = false;
    }
  }

  private applyGovernanceDecision(
    d: MayorDecisionPayload,
    town: TownSimState,
    allTowns: TownSimState[],
    cfg: ProviderOptionConfig,
    scene: THREE.Scene,
    world: BuiltWorld,
    history: SimulationHistoryLedger,
    onLog: (msg: string) => void,
  ) {
    const fallbackRival = findNearestSurvivingRival(town.id, allTowns);

    switch (d.action) {
      case 'recruit_citizen':
        if (!tryRecruitCitizenForTown(scene, town, history, onLog)) {
          tryBuildHouseForTown(town, allTowns, world, this.disputes, this.relations, history, onLog);
        }
        break;
      case 'build_house':
        tryBuildHouseForTown(town, allTowns, world, this.disputes, this.relations, history, onLog);
        break;
      case 'encroach_house':
        tryBuildHouseForTown(
          town,
          allTowns,
          world,
          this.disputes,
          this.relations,
          history,
          onLog,
          d.targetTownId ?? fallbackRival?.id,
        );
        break;
      case 'train_soldier':
        tryTrainSoldierForTown(town, history, onLog);
        break;
      case 'attack_town': {
        const candidateTarget =
          d.targetTownId !== undefined &&
          d.targetTownId >= 0 &&
          d.targetTownId < allTowns.length &&
          d.targetTownId !== town.id &&
          !allTowns[d.targetTownId].eliminated
            ? allTowns[d.targetTownId]
            : fallbackRival;
        if (!candidateTarget) break;
        if (town.citizens.filter((c) => c.role === 'soldier').length === 0) {
          tryTrainSoldierForTown(town, history, onLog);
        }
        this.declareWarWithHistory(town, candidateTarget, cfg.doctrine, history, onLog, false);
        break;
      }
      case 'recall_army':
        if (town.warTargetTownId !== null) {
          const prevEnemy = allTowns[town.warTargetTownId];
          history.concludeWar(
            town.id,
            town.warTargetTownId,
            'recalled',
            `${town.facilities.spec.name} withdrew its forces from ${prevEnemy?.facilities.spec.name ?? 'the frontier'} to regroup.`,
          );
          onLog(`🏳️ ${town.facilities.spec.name} recalled its expeditionary soldiers.`);
          town.warTargetTownId = null;
        }
        break;
      case 'focus_food':
        town.workforceWeights = { food: 1.9, unique: 0.7, clean: 0.9 };
        break;
      case 'focus_clean':
        town.workforceWeights = { food: 1.1, unique: 0.8, clean: 2.0 };
        break;
      case 'focus_export':
      default:
        town.workforceWeights = { food: 1.1, unique: 1.7, clean: 1.0 };
        break;
    }
  }

  private async runSummitFloorTurn(
    week: number,
    speaker: TownSimState,
    allTowns: TownSimState[],
    world: BuiltWorld,
    providerConfigs: Record<ProviderId, ProviderOptionConfig>,
    history: SimulationHistoryLedger,
    onLog: (msg: string) => void,
  ) {
    if (speaker.eliminated || history.simEnded) return;
    const spec = speaker.facilities.spec;
    const cfg = providerConfigs[spec.providerId];
    const ownKey = spec.uniqueResource;

    let outcomeSummary = '';

    const warEnemyId =
      speaker.warTargetTownId ??
      allTowns.find((other) => !other.eliminated && other.warTargetTownId === speaker.id)?.id ??
      null;

    const borderDisputeAgainstSpeaker = this.disputes.find(
      (d) => !d.resolved && d.victimTownId === speaker.id && !allTowns[d.aggressorTownId]?.eliminated,
    );

    if (warEnemyId !== null && !allTowns[warEnemyId]?.eliminated) {
      const enemy = allTowns[warEnemyId];
      const eSpec = enemy.facilities.spec;
      if (cfg.doctrine !== 'militarist' || speaker.citizens.filter((c) => c.role === 'soldier').length <= 1) {
        speaker.warTargetTownId = null;
        if (enemy.warTargetTownId === speaker.id) enemy.warTargetTownId = null;
        this.relations[speaker.id][enemy.id] = Math.min(100, this.relations[speaker.id][enemy.id] + 35);
        this.relations[enemy.id][speaker.id] = Math.min(100, this.relations[enemy.id][speaker.id] + 35);

        const treaty: Treaty = {
          id: `treaty_${treatySeq++}`,
          week,
          townA: speaker.id,
          townB: enemy.id,
          type: 'peace',
          summary: `${spec.name} & ${eSpec.name} signed a Ceasefire & Peace Treaty.`,
          expiresWeek: week + 2,
        };
        this.treaties.unshift(treaty);
        history.townStats[speaker.id].treatiesSigned++;
        history.townStats[enemy.id].treatiesSigned++;

        history.concludeWar(
          speaker.id,
          enemy.id,
          'peace_treaty',
          `Ended by negotiated Ceasefire & Peace Treaty at the Year ${history.currentYear} (${history.currentSeason}) Central Council.`,
        );

        history.recordEvent({
          category: 'treaty',
          icon: '🕊️',
          accentHex: '#22c55e',
          badgeText: 'PEACE TREATY',
          title: `Peace of the Rotunda: ${spec.name} & ${eSpec.name}`,
          involvedTownIds: [speaker.id, enemy.id],
          why: `Mounting military strain and disrupted trade convinced ${spec.mayorName} and ${eSpec.mayorName} to lay down arms at the Weekly Summit.`,
          whatHappened: `Both AI Mayors signed a formal ceasefire pact at the Central Council table.`,
          impact: `Armies recalled home; bilateral diplomatic relations restored by +35.`,
          metrics: [
            { label: 'Signatories', value: `${spec.name} & ${eSpec.name}` },
            { label: 'Summit', value: `Yr ${history.currentYear} ${history.currentSeason}` },
          ],
          mapPos: { x: 0, z: 0 },
        });

        outcomeSummary = `🕊️ PEACE TREATY: ${treaty.summary}`;
      } else {
        outcomeSummary = `⚡ ${spec.mayorName} refused ceasefire terms with ${eSpec.name}!`;
      }
    } else if (borderDisputeAgainstSpeaker) {
      const aggressor = allTowns[borderDisputeAgainstSpeaker.aggressorTownId];
      const aggSpec = aggressor.facilities.spec;
      const aggExport = aggSpec.uniqueResource;
      if (aggressor.resources.unique[aggExport] >= 5 && cfg.doctrine !== 'militarist') {
        aggressor.resources.unique[aggExport] -= 5;
        speaker.resources.unique[aggExport] += 5;
        borderDisputeAgainstSpeaker.resolved = true;

        const house = aggressor.facilities.houses.find((h) => h.id === borderDisputeAgainstSpeaker.houseId);
        if (house && house.disputeMarker) {
          world.removeHouseFromWorld(house);
          const settled = world.spawnHouseInWorld(aggressor.id, house.style, house.position, null);
          settled.buildProgress = 1;
        }

        this.relations[speaker.id][aggressor.id] += 25;
        this.relations[aggressor.id][speaker.id] += 25;
        const treaty: Treaty = {
          id: `treaty_${treatySeq++}`,
          week,
          townA: speaker.id,
          townB: aggressor.id,
          type: 'border_settlement',
          summary: `${aggSpec.name} paid 5 ${RESOURCE_META[aggExport].label} to ${spec.name} to legalize border house.`,
          expiresWeek: week + 3,
        };
        this.treaties.unshift(treaty);
        history.townStats[speaker.id].treatiesSigned++;
        history.townStats[aggressor.id].treatiesSigned++;

        history.recordEvent({
          category: 'treaty',
          icon: '📜',
          accentHex: '#38bdf8',
          badgeText: 'BORDER SETTLEMENT',
          title: `${aggSpec.name} Purchased Border Charter from ${spec.name}`,
          involvedTownIds: [speaker.id, aggressor.id],
          why: `To avert war over ${aggSpec.name}'s encroaching border house, both Mayors negotiated resource compensation at the Central Council.`,
          whatHappened: `${aggSpec.name} transferred 5 ${RESOURCE_META[aggExport].label} to ${spec.name} in exchange for formal title to the plot.`,
          impact: `Dispute marker cleared peacefully; war averted.`,
          metrics: [
            { label: 'Compensation', value: `5 ${RESOURCE_META[aggExport].label}` },
            { label: 'Relation Shift', value: '+25' },
          ],
          mapPos: {
            x: borderDisputeAgainstSpeaker.position.x,
            z: borderDisputeAgainstSpeaker.position.z,
          },
        });

        outcomeSummary = `📜 BORDER TREATY: ${treaty.summary}`;
      } else {
        tryTrainSoldierForTown(speaker, history, onLog);
        this.declareWarWithHistory(speaker, aggressor, cfg.doctrine, history, onLog, true);
        outcomeSummary = `🚨 DISPUTE BREAKDOWN: ${spec.name} rejected ${aggSpec.name}'s border claim and declared war!`;
      }
    }

    if (!outcomeSummary) {
      const neededTypes = (Object.keys(speaker.resources.unique) as UniqueResourceType[])
        .filter((r) => r !== ownKey)
        .sort((a, b) => speaker.resources.unique[a] - speaker.resources.unique[b]);

      for (const wantRes of neededTypes) {
        const partner = allTowns.find(
          (t) =>
            !t.eliminated &&
            t.id !== speaker.id &&
            t.facilities.spec.uniqueResource === wantRes &&
            t.warTargetTownId !== speaker.id &&
            t.resources.unique[wantRes] >= 5 &&
            speaker.resources.unique[ownKey] >= 5,
        );
        if (partner) {
          const tradeAmt = 4;
          speaker.resources.unique[ownKey] -= tradeAmt;
          partner.resources.unique[ownKey] += tradeAmt;
          partner.resources.unique[wantRes] -= tradeAmt;
          speaker.resources.unique[wantRes] += tradeAmt;

          this.relations[speaker.id][partner.id] = Math.min(100, this.relations[speaker.id][partner.id] + 14);
          this.relations[partner.id][speaker.id] = Math.min(100, this.relations[partner.id][speaker.id] + 14);

          const treaty: Treaty = {
            id: `treaty_${treatySeq++}`,
            week,
            townA: speaker.id,
            townB: partner.id,
            type: 'trade',
            summary: `${spec.name} traded ${tradeAmt} ${RESOURCE_META[ownKey].label} ⇄ ${partner.facilities.spec.name} for ${tradeAmt} ${RESOURCE_META[wantRes].label}.`,
            expiresWeek: week + 1,
          };
          this.treaties.unshift(treaty);

          const sStat = history.townStats[speaker.id];
          const pStat = history.townStats[partner.id];
          sStat.tradesCompleted++;
          pStat.tradesCompleted++;
          sStat.resourcesTraded += tradeAmt * 2;
          pStat.resourcesTraded += tradeAmt * 2;

          // Record notable trade pact cards periodically so the recap highlights economic alliances without clutter
          if (sStat.tradesCompleted === 1 || sStat.tradesCompleted % 6 === 0) {
            history.recordEvent({
              category: 'treaty',
              icon: '🤝',
              accentHex: '#a855f7',
              badgeText: 'RESOURCE TRADE PACT',
              title: `${spec.name} ⇄ ${partner.facilities.spec.name} Strategic Exchange`,
              involvedTownIds: [speaker.id, partner.id],
              why: `${spec.name} needed ${RESOURCE_META[wantRes].label} while ${partner.facilities.spec.name} lacked ${RESOURCE_META[ownKey].label}.`,
              whatHappened: `Exchanged ${tradeAmt} ${RESOURCE_META[ownKey].label} for ${tradeAmt} ${RESOURCE_META[wantRes].label} at the Central Rotunda.`,
              impact: `Strengthened trade alliance (+14 relations) and fueled housing & survival upkeep.`,
              metrics: [
                { label: 'Exported', value: `${tradeAmt} ${RESOURCE_META[ownKey].label}` },
                { label: 'Imported', value: `${tradeAmt} ${RESOURCE_META[wantRes].label}` },
              ],
              mapPos: { x: 0, z: 0 },
            });
          }

          outcomeSummary = `🤝 TRADE DEAL: ${treaty.summary}`;
          break;
        }
      }
    }

    if (!outcomeSummary) {
      outcomeSummary = `🏛️ ${spec.mayorName} (${cfg.label}) pledged continued open trade roads across the realm.`;
    }

    if (this.treaties.length > 24) this.treaties.length = 24;

    let quote = outcomeSummary.replace(/^[^\s]+\s/, '').slice(0, 62);
    const llmQuote = await queryMayorLlm(
      cfg,
      `You are ${spec.mayorName} of ${spec.name} (${cfg.label}) speaking at the Weekly Council of AI Towns. Speak 1 short diplomatic sentence (max 15 words) matching this outcome.`,
      outcomeSummary,
      60,
    );
    if (llmQuote?.text && !speaker.eliminated && !history.simEnded) {
      quote = llmQuote.text.replace(/^["']|["']$/g, '').slice(0, 66);
      speaker.lastAiProviderUsed = llmQuote.providerLabel;
    }

    speaker.mayor.say(quote, 6.5);
    const line = `[Yr ${history.currentYear} • ${cfg.label}] ${spec.mayorName}: "${quote}" — ${outcomeSummary}`;
    this.summitTranscript.unshift(line);
    if (this.summitTranscript.length > 40) this.summitTranscript.length = 40;
    onLog(outcomeSummary);
  }
}
