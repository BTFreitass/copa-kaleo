import { useEffect, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { DEFAULT_DISCIPLINE_RULES, computeSuspensions, type MatchEvent, type PlayerDisciplineStatus } from '@copa/shared';
import { useTournament } from '@/features/tournament/TournamentProvider';
import { queries } from '@/shared/lib/collections';

export function useTournamentDiscipline() {
  const { matches, tournament } = useTournament();
  const [status, setStatus] = useState<Record<string, PlayerDisciplineStatus>>({});

  const signature = matches.map((m) => `${m.id}:${m.status}:${m.score.home}-${m.score.away}`).join('|');

  useEffect(() => {
    let cancelled = false;
    const played = matches.filter((m) => m.status !== 'scheduled');
    if (played.length === 0) {
      setStatus({});
      return;
    }
    Promise.all(
      played.map(async (m) => {
        const snap = await getDocs(queries.events(m.id));
        return [m.id, snap.docs.map((d) => d.data())] as const;
      }),
    )
      .then((entries) => {
        if (cancelled) return;
        const eventsByMatch: Record<string, MatchEvent[]> = Object.fromEntries(entries);
        setStatus(computeSuspensions(matches, eventsByMatch, tournament?.disciplineRules ?? DEFAULT_DISCIPLINE_RULES));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [signature, tournament?.disciplineRules?.yellowsForSuspension, tournament?.disciplineRules?.resetYellowsAtKnockout]);

  return status;
}
