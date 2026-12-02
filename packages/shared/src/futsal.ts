import { FUTSAL_FOUL_LIMIT } from './constants';
import type { Match, MatchFouls, MatchTimeouts } from './types';

export function matchFouls(match: Pick<Match, 'fouls'>): MatchFouls {
  return {
    p1: { home: match.fouls?.p1?.home ?? 0, away: match.fouls?.p1?.away ?? 0 },
    p2: { home: match.fouls?.p2?.home ?? 0, away: match.fouls?.p2?.away ?? 0 },
  };
}

export function periodFouls(match: Pick<Match, 'fouls' | 'period'>) {
  const all = matchFouls(match);
  return match.period === 2 ? all.p2 : all.p1;
}

export function isFoulLimitReached(count: number) {
  return count >= FUTSAL_FOUL_LIMIT;
}

export function isDirectFreeKick(count: number) {
  return count > FUTSAL_FOUL_LIMIT;
}

export function matchTimeouts(match: Pick<Match, 'timeouts'>): MatchTimeouts {
  return {
    p1: { home: Boolean(match.timeouts?.p1?.home), away: Boolean(match.timeouts?.p1?.away) },
    p2: { home: Boolean(match.timeouts?.p2?.home), away: Boolean(match.timeouts?.p2?.away) },
  };
}

export function periodTimeouts(match: Pick<Match, 'timeouts' | 'period'>) {
  const all = matchTimeouts(match);
  return match.period === 2 ? all.p2 : all.p1;
}
