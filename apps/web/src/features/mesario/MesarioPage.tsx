import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { doc, increment, updateDoc, writeBatch } from 'firebase/firestore';
import { ArrowLeft, Clock, Cloud, CloudOff, FileText, Lock, Minus, Plus, Timer, Undo2 } from 'lucide-react';
import {
  FUTSAL_FOUL_LIMIT,
  activeEvents,
  clockPause,
  isDirectFreeKick,
  matchClock,
  matchFouls,
  matchTimeouts,
  matchTiming,
  needsCorrection,
  periodFouls,
  periodTimeouts,
  type Correction,
  type CorrectionAction,
  type Match,
  type MatchEvent,
  type MatchEventType,
  type Player,
  type PlayerDisciplineStatus,
} from '@copa/shared';
import { useAuth } from '@/features/auth/AuthProvider';
import { useTournament } from '@/features/tournament/TournamentProvider';
import { cols, queries, refs } from '@/shared/lib/collections';
import { useCollection, useDocument, useNow, useOnlineStatus } from '@/shared/lib/data';
import { db } from '@/shared/lib/firebase';
import { api, errorMessage } from '@/shared/lib/api';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageLoader, TeamCrest, useToast } from '@/shared/ui';
import { cn } from '@/shared/utils/format';
import { Timeline, eventLabel, slotName } from '@/features/matches/components';
import { MatchSheetModal } from '@/features/matches/MatchSheetModal';
import { useTournamentDiscipline } from '@/features/matches/useTournamentDiscipline';
import { ClockPanel } from './ClockPanel';
import { CorrectionModal, type CorrectionRequest } from './CorrectionModal';

type Pending = { type: MatchEventType; side: 'home' | 'away' } | null;

export function MesarioPage() {
  const { id = '' } = useParams();
  const { isMesario, user, profile } = useAuth();
  const match = useDocument(refs.match(id));
  const events = useCollection(queries.events(id));
  const { players, tournament } = useTournament();
  const now = useNow(1000);
  const toast = useToast();
  const [pending, setPending] = useState<Pending>(null);
  const [penalties, setPenalties] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [justify, setJustify] = useState<CorrectionRequest | null>(null);
  const online = useOnlineStatus();
  const discipline = useTournamentDiscipline();
  const pendingWrites = match.hasPendingWrites || events.hasPendingWrites;

  const timing = matchTiming(tournament?.format);
  const half = timing.halfMin;
  const m = match.data;
  const clock = m ? matchClock(m, half, now) : null;
  const minute = m?.status === 'halftime' ? half : clock?.minute ?? 1;
  const list = useMemo(() => activeEvents(events.data), [events.data]);

  if (!isMesario) return <EmptyState title="Acesso restrito a mesários" />;
  if (match.loading) return <PageLoader />;
  if (!m) return <EmptyState title="Jogo não encontrado" />;
  if (!m.homeTeamId || !m.awayTeamId) return <EmptyState title="Confronto ainda não definido" description="Os times entram aqui assim que a fase anterior terminar." />;

  const matchRef = refs.match(m.id);
  const update = (patch: Partial<Match>) => updateDoc(matchRef, patch).catch((e) => toast(errorMessage(e), 'error'));

  const finish = () => {
    const isKnockout = m.stage !== 'group';
    if (isKnockout && m.score.home === m.score.away && !m.penalties) {
      setPenalties(true);
      return;
    }
    update({ status: 'finished', finishedAt: Date.now() });
    toast('Jogo encerrado! Pontuação do bolão sendo calculada.');
  };

  const locked = needsCorrection(m);
  const correction = (action: CorrectionAction, reason: string): Correction => ({
    reason,
    action,
    by: user!.uid,
    byName: (profile?.displayName || user!.displayName || 'Mesário').slice(0, 60),
    at: Date.now(),
  });

  const register = async (type: MatchEventType, side: 'home' | 'away', player: Player | null, assist: Player | null, fix?: Correction, at?: { minute: number; period: 1 | 2 }) => {
    const teamId = side === 'home' ? m.homeTeamId! : m.awayTeamId!;
    const scoringSide = type === 'own_goal' ? (side === 'home' ? 'away' : 'home') : side;
    const event: MatchEvent = {
      id: '',
      type,
      minute: at?.minute ?? minute,
      period: at?.period ?? m.period,
      teamId,
      playerId: player?.id,
      playerName: player?.name,
      assistPlayerId: assist?.id,
      assistPlayerName: assist?.name,
      createdBy: user!.uid,
      createdAt: Date.now(),
      voided: false,
      ...(fix ? { correction: fix } : {}),
    };
    const isGoal = type === 'goal' || type === 'penalty_goal' || type === 'own_goal';
    const batch = writeBatch(db);
    batch.set(doc(cols.events(m.id)), event);
    if (isGoal || fix) batch.update(matchRef, { ...(isGoal ? { [`score.${scoringSide}`]: increment(1) } : {}), ...(fix ? { lastCorrection: fix } : {}) });
    const saved = batch.commit().catch((e) => toast(errorMessage(e), 'error'));
    if (fix) await saved;
    toast(`${type.includes('goal') ? '⚽ Gol' : type === 'yellow' ? '🟨 Amarelo' : type === 'red' ? '🟥 Vermelho' : 'Evento'} registrado ${minute}'`, 'info');
    setPending(null);
  };

  const undo = async (fix?: Correction) => {
    const last = list[list.length - 1];
    if (!last) return;
    const batch = writeBatch(db);
    batch.update(doc(cols.events(m.id), last.id), { voided: true, ...(fix ? { undoCorrection: fix } : {}) });
    const isGoal = last.type === 'goal' || last.type === 'penalty_goal' || last.type === 'own_goal';
    const side = last.teamId === m.homeTeamId ? 'home' : 'away';
    const scoringSide = last.type === 'own_goal' ? (side === 'home' ? 'away' : 'home') : side;
    if (isGoal || fix) batch.update(matchRef, { ...(isGoal ? { [`score.${scoringSide}`]: increment(-1) } : {}), ...(fix ? { lastCorrection: fix } : {}) });
    await batch.commit().catch((e) => toast(errorMessage(e), 'error'));
    toast('Último lance desfeito', 'info');
  };

  const confirmEvent = (type: MatchEventType, side: 'home' | 'away', player: Player | null, assist: Player | null) => {
    if (!locked) return register(type, side, player, assist);
    setPending(null);
    const what = type.includes('goal') ? 'este gol' : type === 'yellow' ? 'este amarelo' : type === 'red' ? 'este vermelho' : 'este lance';
    setJustify({
      title: 'Lançar depois do fim do jogo',
      description: `O jogo já foi encerrado. Para lançar ${what}${player ? ` (${player.name})` : ''}, explique por quê.`,
      confirmLabel: 'Lançar com justificativa',
      askMinute: { minute: Math.min(clock?.minute ?? half, half), period: m.period, max: half },
      run: (reason, at) => register(type, side, player, assist, correction('add', reason), at),
    });
  };

  const askUndo = () => {
    const last = list[list.length - 1];
    if (!last) return;
    if (!locked) return undo();
    setJustify({
      title: 'Desfazer lance de jogo encerrado',
      description: `Você vai desfazer "${eventLabel(last)}" (${last.minute}') de um jogo já encerrado.`,
      confirmLabel: 'Desfazer com justificativa',
      run: (reason) => undo(correction('undo', reason)),
    });
  };

  const askReopen = () =>
    setJustify({
      title: 'Reabrir jogo encerrado',
      description: 'O jogo volta para "ao vivo" com o cronômetro parado. O bolão é recalculado quando ele for encerrado de novo.',
      confirmLabel: 'Reabrir com justificativa',
      run: (reason) => update({ status: 'live', finishedAt: null, ...clockPause(m, Date.now()), lastCorrection: correction('reopen', reason) }),
    });

  const corrections = events.data
    .flatMap((e) => [e.correction, e.undoCorrection].filter((c): c is Correction => Boolean(c)).map((fix) => ({ event: e, fix })))
    .sort((a, b) => b.fix.at - a.fix.at);

  const shift = async (minutes: number) => {
    try {
      const r = await api.shiftSchedule({ tournamentId: m.tournamentId, minutes });
      toast(`${r.shifted} jogos reprogramados em ${minutes > 0 ? '+' : ''}${minutes} min`);
    } catch (error) {
      toast(errorMessage(error), 'error');
    }
  };

  const roster = (side: 'home' | 'away') => players.filter((p) => p.teamId === (side === 'home' ? m.homeTeamId : m.awayTeamId)).sort((a, b) => a.number - b.number);
  const fouls = periodFouls(m);
  const timeouts = periodTimeouts(m);

  const changeFoul = (side: 'home' | 'away', delta: number) => {
    const all = matchFouls(m);
    const key = m.period === 2 ? 'p2' : 'p1';
    const nextVal = Math.max(0, Math.min(30, all[key][side] + delta));
    const next = { ...all, [key]: { ...all[key], [side]: nextVal } };
    update({ fouls: next });
  };

  const toggleTimeout = (side: 'home' | 'away') => {
    const all = matchTimeouts(m);
    const key = m.period === 2 ? 'p2' : 'p1';
    const used = !all[key][side];
    const next = { ...all, [key]: { ...all[key], [side]: used } };
    const patch: Partial<Match> = { timeouts: next };
    if (used && m.status === 'live' && clock?.running) Object.assign(patch, clockPause(m, Date.now()));
    update(patch);
    toast(used ? `Pedido de tempo (${m[side]?.shortName ?? side}). Cronômetro pausado.` : 'Pedido de tempo restaurado.', 'info');
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to="/admin/jogos" className="flex items-center gap-1 text-sm text-gray-400"><ArrowLeft className="size-4" /> Jogos</Link>
        <span className="text-xs font-bold text-gray-500">{m.code} · Modo mesário</span>
        <div className="flex items-center gap-2">
          {!online ? (
            <span className="flex items-center gap-1 text-xs font-bold text-yellow-300"><CloudOff className="size-4" /> Offline · salvando local</span>
          ) : pendingWrites ? (
            <span className="flex items-center gap-1 text-xs font-bold text-blue-300"><Cloud className="size-4 animate-pulse" /> Sincronizando...</span>
          ) : (
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-400"><Cloud className="size-4" /> Sincronizado</span>
          )}
          <Button size="sm" variant="ghost" icon={<FileText className="size-4" />} onClick={() => setSheetOpen(true)}>
            Súmula
          </Button>
        </div>
      </div>

      <Card className="p-4">
        <div className="flex items-center justify-between">
          {(['home', 'away'] as const).map((side) => (
            <div key={side} className={cn('flex flex-1 flex-col items-center gap-1', side === 'away' && 'order-3')}>
              <TeamCrest team={m[side]} size="lg" />
              <span className="text-sm font-bold">{m[side]?.shortName}</span>
            </div>
          ))}
          <div className="order-2 flex flex-col items-center">
            <span className="text-6xl font-black tabular-nums">{m.score.home}:{m.score.away}</span>
            <span className={cn('flex items-center gap-1 text-sm font-bold', clock?.running ? 'text-red-300' : 'text-gray-400')}>
              <Clock className="size-4" />
              {m.status === 'scheduled' ? 'Não iniciado' : m.status === 'halftime' ? 'Intervalo' : m.status === 'finished' ? 'Encerrado' : `${m.period}º tempo · ${clock?.label}${clock?.running ? '' : ' · pausado'}`}
            </span>
            {m.penalties && <span className="text-xs text-gray-400">Pên. {m.penalties.home}x{m.penalties.away}</span>}
          </div>
        </div>
      </Card>

      <ClockPanel match={m} half={half} halftimeMin={timing.halftimeMin} update={update} onFinish={finish} onReopen={askReopen} />

      {locked && (
        <div className="flex gap-3 rounded-2xl border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-yellow-200">
          <Lock className="size-5 shrink-0" />
          <p><b>Jogo encerrado.</b> Para lançar gol, cartão ou desfazer um lance agora, é preciso escrever uma justificativa. Ela fica registrada com o seu nome.</p>
        </div>
      )}

      {m.status !== 'scheduled' && !locked && (
        <Card className="p-4">
          <p className="mb-3 text-xs font-bold uppercase text-gray-500">Futsal · Faltas e Tempo ({m.period}º tempo)</p>
          <div className="grid grid-cols-2 gap-3">
            {(['home', 'away'] as const).map((side) => {
              const count = fouls[side];
              const usedTimeout = timeouts[side];
              return (
                <div key={side} className="flex flex-col gap-2 rounded-xl border border-gray-800 bg-gray-950/60 p-3">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="truncate">{m[side]?.shortName}</span>
                    <span className={cn(count >= FUTSAL_FOUL_LIMIT ? 'text-red-400' : 'text-gray-400')}>{count} faltas</span>
                  </div>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: FUTSAL_FOUL_LIMIT }, (_, i) => (
                      <span
                        key={i}
                        className={cn(
                          'h-2 flex-1 rounded-full',
                          i < count ? (count >= FUTSAL_FOUL_LIMIT ? 'bg-red-500' : 'bg-yellow-400') : 'bg-gray-800',
                        )}
                      />
                    ))}
                  </div>
                  {isDirectFreeKick(count) && (
                    <span className="rounded-md bg-red-500/20 px-2 py-0.5 text-center text-[10px] font-black uppercase text-red-300">
                      6ª+ Tiro livre direto
                    </span>
                  )}
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="secondary" className="px-2.5" disabled={count === 0} onClick={() => changeFoul(side, -1)}>
                      <Minus className="size-4" />
                    </Button>
                    <Button size="sm" variant="secondary" className="flex-1" icon={<Plus className="size-4" />} onClick={() => changeFoul(side, 1)}>
                      Falta
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant={usedTimeout ? 'ghost' : 'secondary'}
                    icon={<Timer className="size-4" />}
                    onClick={() => toggleTimeout(side)}
                  >
                    {usedTimeout ? 'Tempo usado ✓' : 'Pedir tempo'}
                  </Button>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {m.status !== 'scheduled' && (
        <div className="grid grid-cols-2 gap-3">
          {(['home', 'away'] as const).map((side) => (
            <div key={side} className="flex flex-col gap-2">
              <Button size="xl" variant="success" className="text-2xl" style={{ background: m[side]?.primaryColor }} onClick={() => setPending({ type: 'goal', side })}>⚽ GOL</Button>
              <div className="grid grid-cols-2 gap-2">
                <Button size="lg" variant="secondary" onClick={() => setPending({ type: 'yellow', side })}>🟨</Button>
                <Button size="lg" variant="secondary" onClick={() => setPending({ type: 'red', side })}>🟥</Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button size="sm" variant="ghost" onClick={() => setPending({ type: 'penalty_goal', side })}>Pênalti</Button>
                <Button size="sm" variant="ghost" onClick={() => setPending({ type: 'own_goal', side })}>Contra</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Button variant="secondary" icon={<Undo2 className="size-4" />} onClick={askUndo} disabled={list.length === 0}>Desfazer último lance</Button>

      <Card className="p-4">
        <p className="mb-2 text-xs font-bold uppercase text-gray-500">Atraso no cronograma</p>
        <div className="flex gap-2">
          {[5, 10, 15].map((n) => <Button key={n} size="sm" variant="secondary" onClick={() => shift(n)}>+{n} min</Button>)}
          <Button size="sm" variant="ghost" onClick={() => shift(-5)}>−5 min</Button>
        </div>
      </Card>

      <Card className="p-4">
        <Timeline match={m} events={events.data} />
      </Card>

      {(corrections.length > 0 || m.lastCorrection?.action === 'reopen') && (
        <Card className="p-4">
          <p className="mb-3 text-xs font-bold uppercase text-gray-500">Correções depois do fim</p>
          <ul className="flex flex-col gap-2 text-sm">
            {m.lastCorrection?.action === 'reopen' && <CorrectionItem label="Reabriu o jogo" fix={m.lastCorrection} />}
            {corrections.map(({ event, fix }) => (
              <CorrectionItem key={`${event.id}-${fix.action}`} label={`${fix.action === 'undo' ? 'Desfez' : 'Lançou'} ${eventLabel(event)} (${event.period}º tempo, ${event.minute}')`} fix={fix} />
            ))}
          </ul>
        </Card>
      )}

      <CorrectionModal request={justify} onClose={() => setJustify(null)} />

      <PlayerPicker
        pending={pending}
        match={m}
        roster={pending ? roster(pending.type === 'own_goal' ? (pending.side === 'home' ? 'away' : 'home') : pending.side) : []}
        discipline={discipline}
        onClose={() => setPending(null)}
        onConfirm={(player, assist) => pending && confirmEvent(pending.type, pending.type === 'own_goal' ? (pending.side === 'home' ? 'away' : 'home') : pending.side, player, assist)}
      />

      <MatchSheetModal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        match={m}
        events={events.data}
        tournamentName={tournament?.name ?? 'Copa Kaleo'}
      />

      <PenaltiesModal open={penalties} match={m} onClose={() => setPenalties(false)} onSave={async (home, away) => {
        await update({ penalties: { home, away }, status: 'finished', finishedAt: Date.now() });
        setPenalties(false);
      }} />
    </div>
  );
}

function CorrectionItem({ label, fix }: { label: string; fix: Correction }) {
  return (
    <li className="rounded-xl bg-gray-900 p-3">
      <p className="font-semibold text-white">{label}</p>
      <p className="text-gray-300">“{fix.reason}”</p>
      <p className="mt-1 text-xs text-gray-500">{fix.byName} · {new Date(fix.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</p>
    </li>
  );
}

function PlayerPicker({
  pending,
  match,
  roster,
  discipline,
  onClose,
  onConfirm,
}: {
  pending: Pending;
  match: Match;
  roster: Player[];
  discipline: Record<string, PlayerDisciplineStatus>;
  onClose: () => void;
  onConfirm: (player: Player | null, assist: Player | null) => void;
}) {
  const [player, setPlayer] = useState<Player | null>(null);
  const isGoal = pending?.type === 'goal';
  const close = () => {
    setPlayer(null);
    onClose();
  };
  if (!pending) return null;
  const title = { goal: 'Quem fez o gol?', penalty_goal: 'Quem converteu?', own_goal: 'Quem fez contra?', yellow: 'Amarelo para', red: 'Vermelho para', sub: 'Substituição', note: 'Nota' }[pending.type];
  return (
    <Modal open onClose={close} title={player && isGoal ? 'Assistência de?' : title}>
      <p className="mb-3 text-sm text-gray-400">{slotName(match, pending.side)}</p>
      <div className="grid grid-cols-2 gap-2">
        {roster.filter((p) => p.id !== player?.id).map((p) => {
          const disc = discipline[p.id];
          const suspended = disc?.suspendedForMatchId === match.id;
          return (
            <Button
              key={p.id}
              size="lg"
              variant="secondary"
              className="justify-between"
              onClick={() => {
                if (isGoal && !player) return setPlayer(p);
                onConfirm(player ?? p, player ? p : null);
                setPlayer(null);
              }}
            >
              <span className="flex items-center gap-2 truncate">
                <span className="w-6 font-mono text-gray-400">{p.number}</span>
                <span className="truncate">{p.name}</span>
              </span>
              {suspended ? (
                <Badge tone="red">Susp.</Badge>
              ) : disc?.pendingYellow ? (
                <Badge tone="yellow">Pend.</Badge>
              ) : null}
            </Button>
          );
        })}
      </div>
      <Button
        variant="ghost"
        className="mt-3 w-full"
        onClick={() => {
          onConfirm(player, null);
          setPlayer(null);
        }}
      >
        {player ? 'Sem assistência' : 'Não identificado'}
      </Button>
    </Modal>
  );
}

function PenaltiesModal({ open, match, onClose, onSave }: { open: boolean; match: Match; onClose: () => void; onSave: (home: number, away: number) => void }) {
  const [home, setHome] = useState('');
  const [away, setAway] = useState('');
  return (
    <Modal open={open} onClose={onClose} title="Empate no mata-mata: pênaltis">
      <div className="grid grid-cols-2 gap-3">
        <Field label={match.home?.shortName ?? 'Mandante'}><Input type="number" min={0} value={home} onChange={(e) => setHome(e.target.value)} /></Field>
        <Field label={match.away?.shortName ?? 'Visitante'}><Input type="number" min={0} value={away} onChange={(e) => setAway(e.target.value)} /></Field>
      </div>
      <Button className="mt-4 w-full" disabled={home === '' || away === '' || home === away} onClick={() => onSave(Number(home), Number(away))}>Encerrar com pênaltis</Button>
    </Modal>
  );
}
