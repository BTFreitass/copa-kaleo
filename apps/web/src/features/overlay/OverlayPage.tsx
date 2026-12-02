import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { FUTSAL_FOUL_LIMIT, activeEvents, isDirectFreeKick, matchClock, matchTiming, periodFouls, type MatchEvent } from '@copa/shared';
import { useTournament } from '@/features/tournament/TournamentProvider';
import { queries } from '@/shared/lib/collections';
import { useCollection, useNow } from '@/shared/lib/data';
import { TeamCrest } from '@/shared/ui';
import { cn } from '@/shared/utils/format';

export function OverlayPage() {
  const [params] = useSearchParams();
  const pos = params.get('pos') ?? 'top-left';
  const scale = Number(params.get('scale') ?? '1');
  const safeScale = Number.isFinite(scale) && scale >= 0.5 && scale <= 2 ? scale : 1;
  const { liveMatch, nextMatch, tournament } = useTournament();
  const focus = liveMatch ?? nextMatch;
  const events = useCollection(focus ? queries.events(focus.id) : null);
  const now = useNow(500);
  const [banner, setBanner] = useState<MatchEvent | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const ready = useRef(false);

  useEffect(() => {
    const prevHtmlBg = document.documentElement.style.background;
    const prevBodyBg = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return () => {
      document.documentElement.style.background = prevHtmlBg;
      document.body.style.background = prevBodyBg;
    };
  }, []);

  useEffect(() => {
    seen.current.clear();
    ready.current = false;
    setBanner(null);
  }, [focus?.id]);

  useEffect(() => {
    const active = activeEvents(events.data);
    if (!ready.current) {
      if (!events.loading) {
        active.forEach((e) => seen.current.add(e.id));
        ready.current = true;
      }
      return;
    }
    const fresh = active.find((e) => !seen.current.has(e.id) && (e.type === 'goal' || e.type === 'penalty_goal' || e.type === 'own_goal' || e.type === 'red'));
    active.forEach((e) => seen.current.add(e.id));
    if (!fresh) return;
    setBanner(fresh);
    const timer = window.setTimeout(() => setBanner((cur) => (cur?.id === fresh.id ? null : cur)), 6000);
    return () => window.clearTimeout(timer);
  }, [events.data, events.loading]);

  if (!focus) return null;

  const timing = matchTiming(tournament?.format);
  const clock = focus.status === 'live' ? matchClock(focus, timing.halfMin, now) : null;
  const fouls = periodFouls(focus);
  const posClass =
    pos === 'top-center'
      ? 'items-start justify-center'
      : pos === 'bottom-left'
        ? 'items-end justify-start'
        : 'items-start justify-start';

  return (
    <div className={cn('dark flex min-h-screen w-screen bg-transparent p-6 text-white', posClass)}>
      <div className="flex flex-col gap-3" style={{ transform: `scale(${safeScale})`, transformOrigin: pos.startsWith('bottom') ? 'bottom left' : 'top left' }}>
        <div className="flex items-center overflow-hidden rounded-2xl border border-white/15 bg-gray-950/90 shadow-2xl backdrop-blur">
          <div className="flex items-center gap-2.5 px-4 py-2.5" style={{ borderBottom: `3px solid ${focus.home?.primaryColor ?? '#1d4ed8'}` }}>
            <TeamCrest team={focus.home} size="sm" />
            <div className="flex flex-col">
              <span className="text-base font-black tracking-tight">{focus.home?.shortName ?? 'CASA'}</span>
              <OverlayFouls count={fouls.home} />
            </div>
          </div>
          <div className="flex items-center gap-2 bg-white/10 px-4 py-2.5 text-2xl font-black tabular-nums">
            <span>{focus.score.home}</span>
            <span className="text-white/40">:</span>
            <span>{focus.score.away}</span>
          </div>
          <div className="flex items-center gap-2.5 px-4 py-2.5" style={{ borderBottom: `3px solid ${focus.away?.primaryColor ?? '#dc2626'}` }}>
            <div className="flex flex-col items-end">
              <span className="text-base font-black tracking-tight">{focus.away?.shortName ?? 'FORA'}</span>
              <OverlayFouls count={fouls.away} />
            </div>
            <TeamCrest team={focus.away} size="sm" />
          </div>
          <div className="flex flex-col items-center justify-center border-l border-white/10 bg-black/50 px-4 py-2 text-center">
            <span className="text-[10px] font-bold uppercase tracking-widest text-white/60">
              {focus.status === 'halftime' ? 'INT' : focus.status === 'live' ? `${focus.period}ºT` : focus.code}
            </span>
            <span className={cn('font-mono text-base font-black tabular-nums', clock?.running ? 'text-red-400' : 'text-white')}>
              {clock ? clock.label : focus.status === 'halftime' ? 'INTERVALO' : 'EM BREVE'}
            </span>
          </div>
        </div>

        {banner && (
          <div
            key={banner.id}
            className={cn(
              'animate-pop flex items-center gap-3 rounded-2xl border px-5 py-3 shadow-2xl backdrop-blur',
              banner.type === 'red' ? 'border-red-400/50 bg-red-950/90' : 'border-emerald-400/50 bg-emerald-950/90',
            )}
          >
            <span className="text-3xl">{banner.type === 'red' ? '🟥' : '⚽'}</span>
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-white/70">
                {banner.type === 'red' ? 'Cartão vermelho' : banner.type === 'own_goal' ? 'Gol contra' : 'GOOOOL!'} · {banner.minute}&apos;
              </p>
              <p className="text-xl font-black text-white">
                {banner.playerName ?? (banner.teamId === focus.homeTeamId ? focus.home?.name : focus.away?.name)}
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function OverlayFouls({ count }: { count: number }) {
  return (
    <div className="mt-0.5 flex items-center gap-1">
      {Array.from({ length: FUTSAL_FOUL_LIMIT }, (_, i) => (
        <span
          key={i}
          className={cn('size-1.5 rounded-full', i < count ? (count >= FUTSAL_FOUL_LIMIT ? 'bg-red-500' : 'bg-yellow-400') : 'bg-white/20')}
        />
      ))}
      {isDirectFreeKick(count) && <span className="ml-1 text-[9px] font-black text-red-400">TL</span>}
    </div>
  );
}
