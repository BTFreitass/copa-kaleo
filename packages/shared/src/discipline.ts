import { DEFAULT_DISCIPLINE_RULES } from './constants';
import type { DisciplineRules, Match, MatchEvent } from './types';
import { activeEvents } from './utils';

export interface PlayerDisciplineStatus {
  playerId: string;
  yellows: number;
  reds: number;
  suspendedForMatchId: string | null;
  pendingYellow: boolean;
}

export function computeSuspensions(
  matches: Pick<Match, 'id' | 'stage' | 'order' | 'status' | 'homeTeamId' | 'awayTeamId'>[],
  eventsByMatch: Record<string, MatchEvent[]>,
  rules: DisciplineRules = DEFAULT_DISCIPLINE_RULES,
): Record<string, PlayerDisciplineStatus> {
  const threshold = Math.max(1, rules.yellowsForSuspension);
  const ordered = [...matches].sort((a, b) => a.order - b.order);
  const yellowCycle = new Map<string, number>();
  const totalYellows = new Map<string, number>();
  const totalReds = new Map<string, number>();
  const pendingSuspension = new Map<string, boolean>();
  const suspendedMatch = new Map<string, string | null>();
  const playerTeam = new Map<string, string>();
  let knockoutStarted = false;

  for (const match of ordered) {
    if (rules.resetYellowsAtKnockout && !knockoutStarted && match.stage !== 'group') {
      knockoutStarted = true;
      yellowCycle.clear();
    }

    const matchTeams = new Set([match.homeTeamId, match.awayTeamId].filter((id): id is string => Boolean(id)));

    for (const [playerId, due] of pendingSuspension.entries()) {
      if (!due) continue;
      const teamId = playerTeam.get(playerId);
      if (!teamId || !matchTeams.has(teamId)) continue;
      if (match.status === 'finished') {
        pendingSuspension.set(playerId, false);
        if (suspendedMatch.get(playerId) === match.id) suspendedMatch.set(playerId, null);
      } else {
        suspendedMatch.set(playerId, match.id);
      }
    }

    if (match.status === 'scheduled') continue;

    const events = activeEvents(eventsByMatch[match.id] ?? []);
    const yellowsInMatch = new Map<string, number>();

    for (const event of events) {
      if (!event.playerId) continue;
      if (event.teamId) playerTeam.set(event.playerId, event.teamId);
      if (event.type === 'yellow') {
        totalYellows.set(event.playerId, (totalYellows.get(event.playerId) ?? 0) + 1);
        const inMatch = (yellowsInMatch.get(event.playerId) ?? 0) + 1;
        yellowsInMatch.set(event.playerId, inMatch);
        if (inMatch >= 2) {
          pendingSuspension.set(event.playerId, true);
          yellowCycle.set(event.playerId, 0);
        } else {
          const next = (yellowCycle.get(event.playerId) ?? 0) + 1;
          if (next >= threshold) {
            pendingSuspension.set(event.playerId, true);
            yellowCycle.set(event.playerId, 0);
          } else {
            yellowCycle.set(event.playerId, next);
          }
        }
      }
      if (event.type === 'red') {
        totalReds.set(event.playerId, (totalReds.get(event.playerId) ?? 0) + 1);
        pendingSuspension.set(event.playerId, true);
      }
    }
  }

  const allPlayers = new Set<string>([...totalYellows.keys(), ...totalReds.keys(), ...pendingSuspension.keys()]);
  const result: Record<string, PlayerDisciplineStatus> = {};
  for (const playerId of allPlayers) {
    const cycle = yellowCycle.get(playerId) ?? 0;
    result[playerId] = {
      playerId,
      yellows: totalYellows.get(playerId) ?? 0,
      reds: totalReds.get(playerId) ?? 0,
      suspendedForMatchId: suspendedMatch.get(playerId) ?? null,
      pendingYellow: threshold > 1 && cycle === threshold - 1 && !suspendedMatch.get(playerId),
    };
  }
  return result;
}
